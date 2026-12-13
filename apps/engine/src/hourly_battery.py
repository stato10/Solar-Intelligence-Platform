"""Bounded hourly import and deterministic solar-only self-consumption dispatch."""
import csv
import io
from datetime import datetime, timedelta, timezone
from math import isfinite, sqrt
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

router = APIRouter()


class FlowResult(BaseModel):
    capacityKwh: float
    cyclingCapacityKwh: float
    endingCyclingEnergyKwh: float
    importKwh: float
    exportKwh: float
    curtailedKwh: float
    chargedKwh: float
    deliveredKwh: float
    lossKwh: float
    netEnergyCost: float


class CandidateResult(FlowResult):
    periodSavings: float


class DataQuality(BaseModel):
    completeHours: int
    missingHours: int
    zeroGenerationHours: int
    zeroConsumptionHours: int
    warnings: list[str]


class ComparisonStep(BaseModel):
    fromCapacityKwh: float
    toCapacityKwh: float
    additionalSavings: float
    additionalImportReductionKwh: float


class HourlyResult(BaseModel):
    version: Literal["hourly-battery-v1"]
    dataKind: Literal["measured", "synthetic"]
    hours: int
    start: str
    end: str
    pvKwh: float
    loadKwh: float
    baseline: FlowResult
    candidates: list[CandidateResult]
    dataQuality: DataQuality
    comparisonSteps: list[ComparisonStep]


class HourlyInput(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    csvText: str = Field(min_length=1, max_length=80000)
    dataKind: Literal["measured", "synthetic"]
    capacitiesKwh: list[float] = Field(min_length=3, max_length=3)
    chargePowerKw: float = Field(ge=0, le=1000)
    dischargePowerKw: float = Field(ge=0, le=1000)
    reservePercent: float = Field(ge=0, le=100)
    efficiencyPercent: float = Field(gt=0, le=100)
    exportLimitKw: float | None = Field(default=None, ge=0, le=1000)
    importRate: float = Field(ge=0, le=1000)
    exportRate: float = Field(ge=0, le=1000)


def parse_hours(text):
    if len(text.encode("utf-8")) > 80000:
        raise ValueError("CSV exceeds 80 KB")
    reader = csv.reader(io.StringIO(text.lstrip("\ufeff")), strict=True)
    if next(reader, None) != ["timestamp", "pvKwh", "loadKwh"]:
        raise ValueError("Header must be timestamp,pvKwh,loadKwh")
    rows = []
    for number, row in enumerate(reader, 2):
        if len(row) != 3:
            raise ValueError(f"Line {number}: expected three columns; blank rows are not readings")
        try:
            stamp = datetime.fromisoformat(row[0].replace("Z", "+00:00"))
            if stamp.tzinfo is None or stamp.utcoffset() is None:
                raise ValueError()
            local_stamp = stamp
            stamp = stamp.astimezone(timezone.utc)
            pv, load = float(row[1]), float(row[2])
        except ValueError:
            raise ValueError(f"Line {number}: explicit timezone and numeric PV/load kWh required") from None
        # Interval starts are checked in the stated local offset so that
        # half-hour zones (e.g. +05:30) can import local hourly data.
        if local_stamp.minute or local_stamp.second or local_stamp.microsecond:
            raise ValueError(f"Line {number}: timestamps must start on the hour in their stated offset")
        if not all(isfinite(v) and 0 <= v <= 1000 for v in (pv, load)):
            raise ValueError(f"Line {number}: energy must be finite and between 0 and 1000 kWh")
        if rows and stamp != rows[-1][0] + timedelta(hours=1):
            raise ValueError(f"Line {number}: missing, duplicate or out-of-order hour; no automatic filling")
        rows.append((stamp, pv, load))
        if len(rows) > 1000:
            raise ValueError("Import at most 1000 hours per comparison")
    if len(rows) < 24:
        raise ValueError("Import at least 24 consecutive hours")
    return rows


def dispatch(rows, p, capacity):
    eta = sqrt(p.efficiencyPercent / 100)
    available = capacity * (1 - p.reservePercent / 100)
    soc = 0.0  # No free initial cycling energy; locked backup reserve is excluded.
    totals = dict(importKwh=0.0, exportKwh=0.0, curtailedKwh=0.0, chargedKwh=0.0,
                  deliveredKwh=0.0, lossKwh=0.0)
    for _, pv, load in rows:
        surplus, deficit = max(pv-load, 0), max(load-pv, 0)
        charge = min(surplus, p.chargePowerKw, max(0, available-soc)/eta)
        soc += charge * eta
        delivered = min(deficit, p.dischargePowerKw, soc * eta)
        soc = max(0, soc - delivered / eta)
        exports = min(surplus-charge, p.exportLimitKw if p.exportLimitKw is not None else float("inf"))
        totals["importKwh"] += deficit-delivered
        totals["exportKwh"] += exports
        totals["curtailedKwh"] += surplus-charge-exports
        totals["chargedKwh"] += charge
        totals["deliveredKwh"] += delivered
        totals["lossKwh"] += charge * (1-eta) + delivered / eta * (1-eta)
    totals["netEnergyCost"] = totals["importKwh"] * p.importRate - totals["exportKwh"] * p.exportRate
    return {"capacityKwh": capacity, "cyclingCapacityKwh": available,
            "endingCyclingEnergyKwh": soc, **totals}


def simulate(p: HourlyInput):
    if any(not isfinite(c) or c < 0 or c > 1000 for c in p.capacitiesKwh):
        raise ValueError("Battery capacities must be between 0 and 1000 kWh")
    rows = parse_hours(p.csvText)
    baseline = dispatch(rows, p, 0)
    candidates = []
    for capacity in p.capacitiesKwh:
        result = dispatch(rows, p, capacity)
        result["periodSavings"] = baseline["netEnergyCost"] - result["netEnergyCost"]
        candidates.append({k: round(v, 6) for k, v in result.items()})
    ordered = sorted({c["capacityKwh"]: c for c in candidates}.values(), key=lambda c: c["capacityKwh"])
    steps = [dict(fromCapacityKwh=a["capacityKwh"], toCapacityKwh=b["capacityKwh"],
                  additionalSavings=round(b["periodSavings"]-a["periodSavings"], 6),
                  additionalImportReductionKwh=round(a["importKwh"]-b["importKwh"], 6))
             for a, b in zip(ordered, ordered[1:])]
    warnings = []
    if len(rows) < 168: warnings.append("less-than-seven-days")
    if all(r[1] == 0 for r in rows): warnings.append("no-generation")
    if all(r[2] == 0 for r in rows): warnings.append("no-consumption")
    return dict(version="hourly-battery-v1", dataKind=p.dataKind, hours=len(rows),
                start=rows[0][0].isoformat(), end=(rows[-1][0]+timedelta(hours=1)).isoformat(),
                pvKwh=round(sum(r[1] for r in rows), 6), loadKwh=round(sum(r[2] for r in rows), 6),
                baseline={k: round(v, 6) for k, v in baseline.items()}, candidates=candidates,
                dataQuality=dict(completeHours=len(rows), missingHours=0,
                                 zeroGenerationHours=sum(r[1] == 0 for r in rows),
                                 zeroConsumptionHours=sum(r[2] == 0 for r in rows), warnings=warnings),
                comparisonSteps=steps)


@router.post("/upgrades/hourly", response_model=HourlyResult)
def compare_hourly(payload: HourlyInput):
    try:
        return simulate(payload)
    except (ValueError, csv.Error) as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
