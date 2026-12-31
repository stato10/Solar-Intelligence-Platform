"""Stand-in for the API behind the public demo (ADR-0019, docs/live-demo.md).

Stateless, with no database, keys or outside calls. Reads are answered from a
recorded sample site (data/site.json) with its dates moved to today. The upgrade
and battery calculators run the real engine on what the visitor types. Every
other write is refused.
"""
import json
import re
from datetime import date, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from src.battery_roi import BatteryRoiInput, NetworkCharges, calculate_battery_roi
from src.hourly_battery import HourlyInput, compare_hourly
from src.upgrades import UpgradeInput, compare as compare_upgrades

READ_ONLY_MESSAGE = "This is a read-only demo with sample data, so nothing is saved or sent."
CHECK_INPUTS_MESSAGE = "Check the values and try again."
RECORDING = json.loads((Path(__file__).parent / "data" / "site.json").read_text(encoding="utf-8"))
RECORDED_ON = date.fromisoformat(RECORDING["recordedOn"])
SITE_TIME_ZONE = ZoneInfo("Asia/Jerusalem")
# Dates of laws are facts, not sample data.
FIXED_DATE_ROUTES = {"GET /regulatory-rules"}
ISO_DATE = re.compile(r"(?<![\w-])\d{4}-\d{2}-\d{2}(?!\d)")
# Same as DEFAULT_* in apps/api/src/battery-roi/battery-roi-inputs.ts.
DEFAULT_DEGRADATION_PERCENT = 2
DEFAULT_CYCLES_PER_YEAR = 365

app = FastAPI(title="Solar Intelligence demo API", docs_url=None, redoc_url=None, openapi_url=None)


def shift_dates(value: object, days: int) -> object:
    """Move every ISO date inside the strings of a JSON value by whole days."""
    if isinstance(value, dict):
        return {k: shift_dates(v, days) for k, v in value.items()}
    if isinstance(value, list):
        return [shift_dates(v, days) for v in value]
    if isinstance(value, str):
        return ISO_DATE.sub(lambda m: (date.fromisoformat(m[0]) + timedelta(days=days)).isoformat(), value)
    return value


@lru_cache(maxsize=64)
def _replayed(route: str, days: int) -> bytes | None:
    body = RECORDING["responses"].get(route)
    if body is None:
        return None
    return json.dumps(body if route in FIXED_DATE_ROUTES else shift_dates(body, days)).encode()


def replay(route: str) -> dict | None:
    days = (datetime.now(SITE_TIME_ZONE).date() - RECORDED_ON).days
    body = _replayed(route, days)
    return None if body is None else json.loads(body)


def in_force(rule: dict) -> tuple[bool, str]:
    """Whether a rule applies today. Same as inForce() in apps/api/src/regulation/rule-binding.ts."""
    now = datetime.now(SITE_TIME_ZONE)
    if rule["status"] != "enacted":
        return False, "not_enacted"
    if not rule["effectiveDate"]:
        return False, "no_effective_date"
    if datetime.fromisoformat(rule["effectiveDate"]) > now:
        return False, "not_yet_effective"
    if rule["expiresAt"] and datetime.fromisoformat(rule["expiresAt"]) <= now:
        return False, "expired"
    return True, "in_force"


def failure(status: int, message: str) -> JSONResponse:
    return JSONResponse({"success": False, "message": message}, status_code=status)


@app.exception_handler(HTTPException)
def on_http_error(_: Request, error: HTTPException):
    # The API turns the engine's 422 into a 400 with the engine's own sentence.
    message = error.detail if isinstance(error.detail, str) else CHECK_INPUTS_MESSAGE
    return failure(400 if error.status_code == 422 else error.status_code, message)


def _readable(errors: list) -> str:
    """Only the engine's own validator sentences are written for users."""
    message = str(errors[0].get("msg", "")) if errors else ""
    prefix = "Value error, "
    return message[len(prefix):len(prefix) + 300] if message.startswith(prefix) else CHECK_INPUTS_MESSAGE


@app.exception_handler(RequestValidationError)
def on_invalid_request(_: Request, error: RequestValidationError):
    return failure(400, _readable(list(error.errors())))


@app.get("/api/v1/health")
def health():
    return {"service": "demo-api", "status": "ok"}


@app.get("/api/v1/regulatory-rules")
def regulatory_rules():
    body = replay("GET /regulatory-rules")
    for rule in body["data"]:
        rule["inForce"], rule["inForceReason"] = in_force(rule)
    return body


@app.post("/api/v1/upgrades/compare")
def upgrades_compare(payload: UpgradeInput):
    return {"success": True, "data": compare_upgrades(payload)}


@app.post("/api/v1/upgrades/hourly")
def upgrades_hourly(payload: HourlyInput):
    return {"success": True, "data": compare_hourly(payload)}


class RoiRequest(BaseModel):
    """What the web app sends; battery limits come from the recorded battery."""
    model_config = ConfigDict(extra="forbid")
    upfrontCost: float | None = None
    connectionCapex: float = 0
    horizonYears: int = 10
    discountRatePercent: float = 0
    annualDegradationPercent: float | None = None
    maxCyclesPerYear: float | None = None
    revenueStreams: list[dict] = Field(min_length=1, max_length=12)
    mutualExclusivity: list[list[str]] = Field(default_factory=list, max_length=12)
    networkCharges: NetworkCharges = Field(default_factory=NetworkCharges)


def _battery_limits(battery: dict, request: RoiRequest) -> dict:
    usable = battery["usableCapacityKwh"]
    return {
        "usableCapacityKwh": usable,
        "maxPowerKw": min(battery["maxChargeKw"], battery["maxDischargeKw"]),
        "roundTripEfficiencyPercent": battery["roundTripEfficiencyPercent"],
        "stateOfHealthPercent": battery["stateOfHealthPercent"],
        "annualDegradationPercent": DEFAULT_DEGRADATION_PERCENT if request.annualDegradationPercent is None else request.annualDegradationPercent,
        "maxCyclesPerYear": DEFAULT_CYCLES_PER_YEAR if request.maxCyclesPerYear is None else request.maxCyclesPerYear,
        "warrantyThroughputMwh": battery["warrantyThroughputMwh"],
        "throughputToDateMwh": battery["cycleCount"] * usable / 1000,
    }


def _cited_rules(streams: list[dict]) -> list[dict]:
    recorded = {rule["code"]: rule for rule in replay("GET /regulatory-rules")["data"]}
    codes = dict.fromkeys(str(s["regulatoryRuleCode"]) for s in streams if s.get("regulatoryRuleCode"))
    if unknown := [code for code in codes if code not in recorded]:
        raise HTTPException(400, f"Unknown regulatory rule: {unknown[0][:64]}")
    shown = ("code", "jurisdiction", "status", "effectiveDate", "sourceUrl")
    # No recorded rule can bind the Israeli sample site: its own rules have no start date.
    reasons = {code: in_force(recorded[code]) for code in codes}
    return [
        {**{key: recorded[code][key] for key in shown}, "binding": False,
         "reason": "other_jurisdiction" if reasons[code][0] else reasons[code][1]}
        for code in codes
    ]


@app.post("/api/v1/batteries/{battery_id}/roi")
def battery_roi(battery_id: str, request: RoiRequest):
    recorded = replay(f"GET /batteries/{battery_id}")
    if recorded is None:
        raise HTTPException(404, "Battery not found")
    rules = _cited_rules(request.revenueStreams)
    battery = recorded["data"]
    limits = _battery_limits(battery, request)
    try:
        payload = BatteryRoiInput(
            battery=limits,
            # See _cited_rules: a cited rule never binds.
            revenueStreams=[{**s, "binding": not s.get("regulatoryRuleCode")} for s in request.revenueStreams],
            **request.model_dump(include={
                "upfrontCost", "connectionCapex", "horizonYears", "discountRatePercent",
                "mutualExclusivity", "networkCharges",
            }),
        )
    except ValidationError as error:
        raise HTTPException(400, _readable(error.errors())) from None
    assumed = {"source": "system_default", "reliability": "assumed"}
    typed = {"source": "user_input", "reliability": "reported"}
    traces = {name: battery["provenance"].get(name, typed) for name in limits}
    traces["maxPowerKw"] = battery["provenance"].get("maxDischargeKw", typed)
    traces["throughputToDateMwh"] = {"source": "engine_estimate", "reliability": "estimated"}
    for name in ("annualDegradationPercent", "maxCyclesPerYear"):
        traces[name] = assumed if getattr(request, name) is None else typed
    system = replay("GET /solar-systems")
    return {"success": True, "data": {
        "batteryId": battery_id,
        "asOf": datetime.now(SITE_TIME_ZONE).isoformat(),
        "inputs": {name: {"value": value, "provenance": traces[name]} for name, value in limits.items()},
        "asset": {"country": "IL", "assetType": "pv_plus_storage", "pvCapacityKw": system["data"][0]["systemSizeKw"]},
        "rules": rules,
        "result": calculate_battery_roi(payload),
    }}


@app.api_route("/api/v1/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
def sample_site(path: str, request: Request):
    body = replay(f"{request.method} /{path}")
    if body is not None:
        return body
    return failure(404, "Not found") if request.method == "GET" else failure(403, READ_ONLY_MESSAGE)
