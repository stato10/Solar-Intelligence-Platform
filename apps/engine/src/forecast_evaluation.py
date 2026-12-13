"""Deterministic, offline forecast verification. No provider calls or clock reads."""
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from math import sqrt
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

HOUR = timedelta(hours=1)
LEAD_BANDS = (("0-6h", 0, 6), ("6-24h", 6, 24), ("24-48h", 24, 48),
              ("48-168h", 48, 168), ("168-360h", 168, 360))
PV_MODEL = "ghi-linear-v1"


def utc(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Timestamps require an explicit UTC offset")
    return value.astimezone(timezone.utc)


def hourly(value: datetime) -> datetime:
    value = utc(value)
    if value.minute or value.second or value.microsecond:
        raise ValueError("Hour boundaries must be aligned to UTC hours")
    return value


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Experiment(StrictModel):
    version: Literal["forecast-shadow-v1"] = "forecast-shadow-v1"
    siteId: str = Field(min_length=1, max_length=120)
    capacityKw: float = Field(strict=True, ge=0.001, le=1000)
    performanceRatio: float = Field(strict=True, gt=0, le=1)
    latitude: float | None = Field(default=None, strict=True, ge=-90, le=90)
    longitude: float | None = Field(default=None, strict=True, ge=-180, le=180)
    providers: dict[str, str] = Field(min_length=1, max_length=5)
    actualSource: str = Field(min_length=1, max_length=120)
    dataKind: Literal["operational", "synthetic"] = "operational"

    @model_validator(mode="after")
    def coordinates_together(self):
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("Provide both coordinates or neither for a historical-only archive")
        return self

    @field_validator("providers")
    @classmethod
    def provider_names(cls, value):
        if any(not k.strip() or not v.strip() or len(k) > 100 or len(v) > 100 for k, v in value.items()):
            raise ValueError("Provider names and model versions must be nonempty and bounded")
        return value


class ForecastPoint(StrictModel):
    start: datetime
    ghiWm2: float = Field(strict=True, ge=0, le=2000)

    _start = field_validator("start")(hourly)


class ForecastPayload(StrictModel):
    siteId: str
    provider: str
    modelVersion: str
    statistic: Literal["mean"] = "mean"
    issuedAt: datetime | None = None
    points: list[ForecastPoint] = Field(min_length=1, max_length=384)

    @field_validator("issuedAt")
    @classmethod
    def issue_time(cls, value):
        return utc(value) if value is not None else None

    @model_validator(mode="after")
    def unique_points(self):
        if len({p.start for p in self.points}) != len(self.points):
            raise ValueError("Duplicate forecast target hours")
        return self


class ForecastRun(ForecastPayload):
    capturedAt: datetime
    runId: str

    _capture = field_validator("capturedAt")(utc)

    @model_validator(mode="after")
    def available_before_target(self):
        if self.issuedAt is not None and self.issuedAt > self.capturedAt:
            raise ValueError("Provider issue time cannot be after local capture time")
        if any(p.start < self.capturedAt or p.start - self.capturedAt >= timedelta(days=15) for p in self.points):
            raise ValueError("Forecast targets must follow capture and be less than 15 days ahead")
        return self


class Observation(StrictModel):
    timestamp: datetime
    productionWh: float | None = Field(strict=True, ge=0, le=2_000_000)
    intervalMinutes: Literal[15, 30, 60]
    quality: Literal["valid", "missing", "offline", "curtailed", "estimated"] = "valid"
    source: str | None = Field(default=None, min_length=1, max_length=120)

    @field_validator("timestamp")
    @classmethod
    def timestamp_utc(cls, value):
        return utc(value)

    @model_validator(mode="after")
    def interval_alignment(self):
        if self.timestamp.second or self.timestamp.microsecond or self.timestamp.minute % self.intervalMinutes:
            raise ValueError("Observation must start on its UTC interval boundary")
        if self.quality == "valid" and self.productionWh is None:
            raise ValueError("Valid observations require measured energy")
        return self


def hourly_actuals(observations: list[Observation]) -> dict[datetime, float]:
    """Only complete hours; no prorating, overlap, or filling missing values."""
    buckets = defaultdict(list)
    last_end = None
    for item in sorted(observations, key=lambda o: o.timestamp):
        if last_end is not None and item.timestamp < last_end:
            raise ValueError("Overlapping or duplicate observations")
        last_end = item.timestamp + timedelta(minutes=item.intervalMinutes)
        buckets[item.timestamp.replace(minute=0)].append(item)
    return {
        start: sum(o.productionWh for o in items) / 1000
        for start, items in buckets.items()
        if sum(o.intervalMinutes for o in items) == 60
        and all(o.quality == "valid" and o.productionWh is not None for o in items)
    }


def pv_energy_kwh(ghi_wm2: float, config: Experiment) -> float:
    """One hour, same uncalibrated GHI-linear conversion for every provider."""
    return ghi_wm2 / 1000 * config.capacityKw * config.performanceRatio


def metrics(pairs: list[tuple[float, float]], capacity_kw: float) -> dict | None:
    if not pairs:
        return None
    errors = [predicted - actual for predicted, actual in pairs]
    rmse = sqrt(sum(e * e for e in errors) / len(errors))
    return {
        "hours": len(pairs), "maeKwh": round(sum(abs(e) for e in errors) / len(errors), 6),
        "rmseKwh": round(rmse, 6), "biasKwh": round(sum(errors) / len(errors), 6),
        "nrmseCapacityPercent": round(100 * rmse / capacity_kw, 6),
    }


def evaluate(config: Experiment, runs: list[ForecastRun], observations: list[Observation],
             start: datetime, end: datetime) -> dict:
    start, end = hourly(start), hourly(end)
    if end <= start or end - start > timedelta(days=366):
        raise ValueError("Evaluation window must be positive and at most 366 days")
    expected = int((end - start) / HOUR)
    actuals = {t: v for t, v in hourly_actuals(observations).items() if start <= t < end}
    selected = {label: {provider: {} for provider in config.providers} for label, _, _ in LEAD_BANDS}
    for run in runs:
        if run.siteId != config.siteId or config.providers.get(run.provider) != run.modelVersion:
            raise ValueError("Forecast does not match the frozen experiment configuration")
        for point in run.points:
            if not start <= point.start < end:
                continue
            lead = (point.start - run.capturedAt) / HOUR
            for label, low, high in LEAD_BANDS:
                if low <= lead < high:
                    targets = selected[label][run.provider]
                    previous = targets.get(point.start)
                    # One forecast per provider/target/band: latest locally available run.
                    if previous is None or (run.capturedAt, run.runId) > previous[:2]:
                        targets[point.start] = (run.capturedAt, run.runId, pv_energy_kwh(point.ghiWm2, config))
                    break
    bands = []
    for label, low, high in LEAD_BANDS:
        by_provider = selected[label]
        common = set(actuals)
        for targets in by_provider.values():
            common.intersection_update(targets)
        common_hours = sorted(common)
        days = defaultdict(list)
        for hour in common_hours:
            days[hour.date().isoformat()].append(hour)
        full_days = {day: hours for day, hours in days.items() if len(hours) == 24}
        providers = []
        for provider, targets in by_provider.items():
            pairs = [(targets[t][2], actuals[t]) for t in common_hours]
            daily = []
            for day, hours in sorted(full_days.items()):
                prediction, actual = sum(targets[t][2] for t in hours), sum(actuals[t] for t in hours)
                daily.append({"dateUtc": day, "predictedKwh": round(prediction, 6),
                              "actualKwh": round(actual, 6), "errorKwh": round(prediction - actual, 6),
                              "errorPercent": round(100 * (prediction - actual) / actual, 6) if actual > 0 else None})
            providers.append({
                "provider": provider, "modelVersion": config.providers[provider],
                "forecastHours": len(targets), "matchedActualHours": len(set(targets) & actuals.keys()),
                "metrics": metrics(pairs, config.capacityKw),
                "positiveProductionMetrics": metrics([(p, a) for p, a in pairs if a > 0], config.capacityKw),
                "dailyEnergy": daily,
            })
        bands.append({"leadBand": label, "minLeadHours": low, "maxLeadHoursExclusive": high,
                      "commonHours": len(common), "commonCoveragePercent": round(100 * len(common) / expected, 4),
                      "completeUtcDays": len(full_days), "providers": providers})
    return {
        "version": "forecast-shadow-report-v1", "siteId": config.siteId, "dataKind": config.dataKind,
        "decisionUse": "synthetic-test-only" if config.dataKind == "synthetic" else "research-only-no-auto-promotion",
        "windowStart": start.isoformat(), "windowEndExclusive": end.isoformat(), "dayTimezone": "UTC",
        "expectedHours": expected, "validActualHours": len(actuals),
        "missingOrExcludedActualHours": expected - len(actuals),
        "actualCoveragePercent": round(100 * len(actuals) / expected, 4),
        "pvModel": PV_MODEL, "capacityKw": config.capacityKw, "performanceRatio": config.performanceRatio,
        "actualSource": config.actualSource, "leadTimeBasis": "local capture to interval start",
        "bands": bands,
        "limitations": ["Measures the weather-to-PV pipeline, not irradiance accuracy alone.",
                        "GHI-linear conversion is uncalibrated; no tilt, shading, temperature or clipping model.",
                        "All-provider common cohorts only; no missing-data imputation.",
                        "Capacity-normalized RMSE uses capacity kW times one hour, not mean observed production.",
                        "Daily results require 24 common UTC hours; percentages are null for zero actual energy.",
                        "Positive-production metrics exclude measured zero hours; they are not a daylight classification."],
    }
