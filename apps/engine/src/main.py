from datetime import datetime, timezone
from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field
from .upgrades import router as upgrades_router
from .hourly_battery import router as hourly_router
from .battery_roi import router as battery_roi_router

app = FastAPI(title="Solar Intelligence Engine", version="0.1.0")
app.include_router(upgrades_router)
app.include_router(hourly_router)
app.include_router(battery_roi_router)


@app.get("/health")
def health():
    return {
        "service": "engine",
        "status": "ok",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


def _round2(value: float) -> float:
    return round(float(value), 2)


def _clamp(value: float, minimum: float, maximum: float) -> float:
    return max(minimum, min(maximum, value))


def _safe_float(value: object, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _deviation_percent(expected: float, actual: float) -> float:
    safe_expected = max(0.0, _safe_float(expected, 0.0))
    safe_actual = max(0.0, _safe_float(actual, 0.0))
    if safe_expected <= 0.01:
        # Deterministic baseline when expected values are absent/near-zero.
        # Near-zero guard keeps large percentage spikes stable in fixtures.
        # 0 -> 0 stays 0, and 0 -> positive snaps to 100%.
        return 0.0 if safe_actual <= 0.01 else 100.0
    return ((safe_actual - safe_expected) / safe_expected) * 100.0


def _heat_peak_window(temperature: float) -> tuple[str, str]:
    if temperature >= 36:
        return "12:00", "16:00"
    if temperature >= 31:
        return "11:00", "15:00"
    if temperature >= 26:
        return "10:00", "14:00"
    return "12:00", "14:00"


def _date_from_iso(value: str) -> str:
    normalized = value.replace("Z", "+00:00")
    try:
        parsed = datetime.fromisoformat(normalized)
        return parsed.date().isoformat()
    except ValueError:
        # Fallback: keep deterministic baseline if upstream value is malformed.
        return "1970-01-01"


# Dust build-up per dry day on a tilted module, percent of output. Field studies
# in the Eastern Mediterranean report about 0.05-0.3 %/day in the dry season;
# 0.08 is a conservative coastal-plain value (TECH_DEBT X22).
SOILING_RATE_PERCENT_PER_DAY = 0.08


def compute_soiling_module(
    precipitation: float,
    generated_at: str,
    days_since_cleaning: int | None = None,
) -> dict:
    # Dust accumulates per day since the last cleaning; rain washes part of it off.
    # Without that date nothing says how dirty the panels are (today's clouds do
    # not), so no loss is claimed and no cleaning is recommended.
    if days_since_cleaning is None:
        return {
            "basis": "unknown",
            "score": 100.0,
            "estimatedLossPercent": 0.0,
            "cleaningRecommended": False,
            "recommendedCleaningDate": None,
            "explanation": "The last cleaning date is unknown, so dirt is not estimated",
        }

    days = max(days_since_cleaning, 0)
    estimated_loss = _round2(_clamp(days * SOILING_RATE_PERCENT_PER_DAY - precipitation * 0.7, 0.0, 14.0))
    cleaning_recommended = estimated_loss >= 4.5
    return {
        "basis": "cleaning_date",
        "score": _round2(_clamp(100.0 - estimated_loss * 6.5, 0.0, 100.0)),
        "estimatedLossPercent": estimated_loss,
        "cleaningRecommended": cleaning_recommended,
        "recommendedCleaningDate": _date_from_iso(generated_at) if cleaning_recommended else None,
        "explanation": (
            f"{days} days since the last cleaning; dust has likely built up"
            if cleaning_recommended
            else f"{days} days since the last cleaning; little dust expected"
        ),
    }


def compute_heat_module(temperature: float, wind_speed: float) -> dict:
    # Deterministic heuristic:
    # - temperature above nominal panel point increases thermal loss
    # - stronger wind reduces thermal accumulation
    temperature_component = max(0.0, (temperature - 25.0) * 0.7)
    ventilation_mitigation = wind_speed * 0.08
    estimated_loss = _round2(_clamp(temperature_component - ventilation_mitigation, 0.0, 22.0))
    score = _round2(_clamp(100.0 - estimated_loss * 4.2, 0.0, 100.0))
    peak_start, peak_end = _heat_peak_window(temperature)

    return {
        "score": score,
        "estimatedLossPercent": estimated_loss,
        "peakHeatWindowStart": peak_start,
        "peakHeatWindowEnd": peak_end,
    }


def _severity_from_loss(loss_percent: float) -> Literal["low", "moderate", "high"]:
    if loss_percent >= 9:
        return "high"
    if loss_percent >= 4:
        return "moderate"
    return "low"


def compute_risk_alerts(
    *,
    generated_at: str,
    soiling_loss: float,
    heat_loss: float,
    precipitation: float,
    wind_speed: float,
) -> list["RiskAlert"]:
    alerts: list["RiskAlert"] = []

    if soiling_loss >= 4:
        alerts.append(
            RiskAlert(
                riskType="soiling",
                severity=_severity_from_loss(soiling_loss),
                message="Estimated soiling loss is elevated",
                expectedStart=generated_at,
                expectedEnd=generated_at,
            )
        )

    if heat_loss >= 4:
        alerts.append(
            RiskAlert(
                riskType="heat",
                severity=_severity_from_loss(heat_loss),
                message="Estimated heat loss is elevated",
                expectedStart=generated_at,
                expectedEnd=generated_at,
            )
        )

    # Additional deterministic weather operational risk.
    if precipitation >= 2.0 or wind_speed >= 30.0:
        severe_weather_severity: Literal["low", "moderate", "high"]
        if precipitation >= 5.0 or wind_speed >= 45.0:
            severe_weather_severity = "high"
        else:
            severe_weather_severity = "moderate"

        alerts.append(
            RiskAlert(
                riskType="weather",
                severity=severe_weather_severity,
                message="Weather conditions may impact system performance and operations",
                expectedStart=generated_at,
                expectedEnd=generated_at,
            )
        )

    return alerts


# Percent of production used on site when the caller sends none. Homes without a
# battery measure about 20-45 % (ADR-0016). The API sends the value it used, so
# this only covers direct calls; keep it equal to DEFAULT_SELF_USE_PERCENT there.
DEFAULT_SELF_USE_PERCENT = 40.0


def split_energy_value(
    kwh: float, import_rate: float, export_rate: float, self_use_share: float
) -> tuple[float, float]:
    """Money of produced (or lost) energy: (used on site, exported).

    Each kWh counts once: it either replaces a bought kWh or is sold.
    """
    energy = max(kwh, 0.0)
    return (
        energy * self_use_share * max(import_rate, 0.0),
        energy * (1 - self_use_share) * max(export_rate, 0.0),
    )


def _monthly_loss_value(
    expected_monthly_kwh: float, loss_percent: float, import_rate: float, export_rate: float, self_use_share: float
) -> float:
    """Money a loss costs per month: the lost kWh at the site's tariffs (TECH_DEBT X18)."""
    lost_kwh = max(expected_monthly_kwh, 0.0) * max(loss_percent, 0.0) / 100.0
    return _round2(sum(split_energy_value(lost_kwh, import_rate, export_rate, self_use_share)))


def compute_opportunity_module(
    *,
    site_id: str,
    generated_at: str,
    soiling_loss: float,
    heat_loss: float,
    alerts: list["RiskAlert"],
    expected_monthly_kwh: float,
    import_rate: float,
    export_rate: float,
    self_use_share: float,
) -> dict:
    mitigation_potential = (soiling_loss * 0.55) + (heat_loss * 0.45)
    risk_pressure = len(alerts) * 8.5
    opportunity_score = _round2(_clamp((mitigation_potential * 2.8) + risk_pressure, 0.0, 100.0))

    recommendations: list["RecommendationItem"] = []
    if soiling_loss >= 4:
        recommendations.append(
            RecommendationItem(
                id=f"rec-soiling-{site_id}-{generated_at[:10]}",
                type="maintenance",
                title="Schedule panel cleaning",
                message="Moderate to high soiling impact is expected.",
                severity=_severity_from_loss(soiling_loss),
                priority=2 if soiling_loss >= 6 else 3,
                estimated_value=_monthly_loss_value(expected_monthly_kwh, soiling_loss, import_rate, export_rate, self_use_share),
                valid_from=generated_at,
                valid_until=generated_at,
                source_module="soiling",
            )
        )
    if heat_loss >= 4:
        recommendations.append(
            RecommendationItem(
                id=f"rec-heat-{site_id}-{generated_at[:10]}",
                type="optimization",
                title="Mitigate thermal loss",
                message="Panel thermal conditions indicate notable efficiency impact.",
                severity=_severity_from_loss(heat_loss),
                priority=2 if heat_loss >= 7 else 3,
                estimated_value=_monthly_loss_value(expected_monthly_kwh, heat_loss, import_rate, export_rate, self_use_share),
                valid_from=generated_at,
                valid_until=generated_at,
                source_module="heat",
            )
        )

    if any(alert.riskType == "weather" for alert in alerts):
        recommendations.append(
            RecommendationItem(
                id=f"rec-weather-{site_id}-{generated_at[:10]}",
                type="operational",
                title="Adjust dispatch for weather risk",
                message="Severe weather conditions can impact system operations.",
                severity="high" if any(a.severity == "high" for a in alerts) else "moderate",
                priority=1 if any(a.severity == "high" for a in alerts) else 2,
                estimated_value=0.0,
                valid_from=generated_at,
                valid_until=generated_at,
                source_module="risks",
            )
        )

    if not recommendations:
        recommendations.append(
            RecommendationItem(
                id=f"rec-maintain-{site_id}-{generated_at[:10]}",
                type="operational",
                title="Maintain current profile",
                message="No high-impact action required for current conditions.",
                severity="low",
                priority=5,
                estimated_value=0.0,
                valid_from=generated_at,
                valid_until=generated_at,
                source_module="opportunity",
            )
        )

    estimated_value = _monthly_loss_value(expected_monthly_kwh, soiling_loss + heat_loss, import_rate, export_rate, self_use_share)

    return {
        "opportunityScore": opportunity_score,
        "recommendations": [item.model_dump() for item in recommendations],
        "estimatedValue": estimated_value,
    }


def compute_financial_module(
    *,
    expected_daily_kwh: float,
    soiling_loss: float,
    heat_loss: float,
    opportunity_score: float,
    import_rate: float,
    export_rate: float,
    self_use_share: float,
) -> dict:
    retained_energy_ratio = _clamp(1 - (soiling_loss + heat_loss) / 100, 0.0, 1.0)
    self_use_value, export_value = split_energy_value(
        expected_daily_kwh * retained_energy_ratio, import_rate, export_rate, self_use_share
    )

    daily_self_consumption_value = _round2(self_use_value)
    daily_export_value = _round2(export_value)
    daily_estimated_savings = _round2(daily_self_consumption_value + daily_export_value)
    monthly_estimated_savings = _round2(daily_estimated_savings * 30)
    yearly_optimization_potential = _round2(
        monthly_estimated_savings * 12 * _clamp(opportunity_score / 100, 0.0, 1.0)
    )

    return {
        "dailyEstimatedSavings": daily_estimated_savings,
        "dailySelfConsumptionValue": daily_self_consumption_value,
        "dailyExportValue": daily_export_value,
        "monthlyEstimatedSavings": monthly_estimated_savings,
        "yearlyOptimizationPotential": yearly_optimization_potential,
    }


def _extract_rate(tariffs: dict[str, object], keys: tuple[str, ...], default: float) -> float:
    for key in keys:
        if key in tariffs:
            return max(0.0, _safe_float(tariffs.get(key), default))
    return default


def _extract_shiftable_actions(device_profile: dict[str, object]) -> list[str]:
    raw_actions = device_profile.get("actions")
    if isinstance(raw_actions, list):
        action_list = [str(item).strip() for item in raw_actions if str(item).strip()]
        if action_list:
            return action_list[:4]

    devices = device_profile.get("devices")
    if isinstance(devices, list):
        normalized: list[str] = []
        for device in devices:
            if not isinstance(device, dict):
                continue
            is_shiftable = bool(device.get("shiftable", True))
            if not is_shiftable:
                continue
            name = str(device.get("name", "")).strip()
            if name:
                normalized.append(f"Run {name}")
        if normalized:
            return normalized[:4]

    return ["Run boiler", "Run dishwasher"]


def compute_benchmark_module(
    payload: "BenchmarkInput",
    production_source: Literal["measured", "estimated"],
    dirt_estimated: bool,
) -> dict:
    expected_production = max(0.0, _safe_float(payload.expected_production_kwh, 0.0))
    actual_production = max(0.0, _safe_float(payload.actual_production_kwh, 0.0))
    expected_export = max(0.0, _safe_float(payload.expected_export_kwh, 0.0))
    actual_export = max(0.0, _safe_float(payload.actual_export_kwh, 0.0))

    production_deviation = _round2(
        _deviation_percent(
            expected=expected_production,
            actual=actual_production,
        )
    )
    export_deviation = _round2(
        _deviation_percent(
            expected=expected_export,
            actual=actual_export,
        )
    )

    status: Literal["good", "underperforming", "overexporting"]
    if production_deviation <= -10.0:
        status = "underperforming"
        insight = "Production is materially below expected baseline; inspect performance and maintenance drivers."
    elif export_deviation >= 15.0:
        status = "overexporting"
        insight = "Export is high versus plan; shift controllable loads into peak solar hours to improve self-consumption."
    else:
        status = "good"
        insight = "Production and export are within the expected operating range."
    if production_source == "estimated":
        causes = "dirt and heat losses" if dirt_estimated else "heat loss; dirt is not estimated"
        insight = f"Estimated from {causes}; no inverter readings are used here."

    return {
        "production_source": production_source,
        "expected_production_kwh": _round2(expected_production),
        "actual_production_kwh": _round2(actual_production),
        "expected_export_kwh": _round2(expected_export),
        "actual_export_kwh": _round2(actual_export),
        "production_deviation_percent": production_deviation,
        "export_deviation_percent": export_deviation,
        "performance_status": status,
        "insight": insight,
    }


def compute_self_consumption_module(payload: "SelfConsumptionInput", self_use_share: float) -> dict:
    actions = _extract_shiftable_actions(payload.device_profile)
    start = payload.peak_window.start
    end = payload.peak_window.end

    import_rate = _extract_rate(
        payload.tariffs,
        keys=("import_rate_ils", "import_rate", "grid_import_rate", "buy_rate"),
        default=0.62,
    )
    export_rate = _extract_rate(
        payload.tariffs,
        keys=("export_rate_ils", "export_rate", "feed_in_rate", "sell_rate"),
        default=0.24,
    )
    spread = _clamp(import_rate - export_rate, 0.0, 2.0)

    explicit_ratio = _safe_float(payload.device_profile.get("shiftable_load_ratio"), -1.0)
    if explicit_ratio >= 0:
        shiftable_ratio = _clamp(explicit_ratio, 0.0, 1.0)
    else:
        shiftable_ratio = _clamp(0.25 + (len(actions) * 0.1), 0.0, 0.8)

    self_consumption_score = _round2(
        _clamp(45.0 + (shiftable_ratio * 35.0) + (spread * 12.0), 0.0, 100.0)
    )
    estimated_savings = _round2(
        # Only energy that is exported today can still be moved to use on site.
        payload.expected_production_kwh * min(shiftable_ratio, 1 - self_use_share) * spread * 0.85
    )

    return {
        "recommended_usage_window": {"start": start, "end": end},
        "self_consumption_score": self_consumption_score,
        "estimated_savings_ils": estimated_savings,
        "actions": actions,
    }


class WeatherInput(BaseModel):
    temperature: float | None = None
    cloudCover: float | None = Field(default=None, ge=0, le=100)
    windSpeed: float | None = Field(default=None, ge=0)
    precipitation: float | None = Field(default=None, ge=0)


class SolarInput(BaseModel):
    expectedDailyKwh: float = Field(ge=0)
    expectedWeeklyKwh: float = Field(ge=0)
    expectedMonthlyKwh: float = Field(ge=0)


class TariffInput(BaseModel):
    currency: str | None = None
    importRate: float | None = Field(default=None, ge=0)
    exportRate: float | None = Field(default=None, ge=0)
    # Percent of the production used on site; the rest is exported.
    selfUsePercent: float | None = Field(default=None, ge=0, le=100)


class MaintenanceInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Whole days from the last panel cleaning to generatedAt; computed by the
    # API from the stored lastCleaningDate (the engine has no clock).
    daysSinceCleaning: int | None = Field(default=None, ge=0, le=36500)


class BenchmarkInput(BaseModel):
    """Measured production and export; leave the block out when nothing was measured."""

    model_config = ConfigDict(extra="forbid")

    expected_production_kwh: float = Field(ge=0)
    actual_production_kwh: float = Field(ge=0)
    expected_export_kwh: float = Field(ge=0)
    actual_export_kwh: float = Field(ge=0)


class PeakWindowInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    start: str
    end: str


class SelfConsumptionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_production_kwh: float = Field(ge=0)
    peak_window: PeakWindowInput
    device_profile: dict[str, object] = Field(default_factory=dict)
    tariffs: dict[str, object] = Field(default_factory=dict)


class EngineCalculateV1Input(BaseModel):
    model_config = ConfigDict(extra="forbid")

    siteId: str
    generatedAt: str
    weather: WeatherInput
    solar: SolarInput
    tariff: TariffInput | None = None
    maintenance: MaintenanceInput | None = None
    benchmark: BenchmarkInput | None = None
    self_consumption: SelfConsumptionInput | None = None


class RiskAlert(BaseModel):
    riskType: str
    severity: Literal["low", "moderate", "high"]
    message: str
    expectedStart: str
    expectedEnd: str


class RecommendationItem(BaseModel):
    id: str
    type: str
    title: str
    message: str
    severity: Literal["low", "moderate", "high"]
    priority: int
    estimated_value: float
    valid_from: str
    valid_until: str
    source_module: str


class BenchmarkOutput(BaseModel):
    # "estimated": actual_* are the expectation minus modelled losses, never a reading.
    production_source: Literal["measured", "estimated"]
    expected_production_kwh: float
    actual_production_kwh: float
    expected_export_kwh: float
    actual_export_kwh: float
    production_deviation_percent: float
    export_deviation_percent: float
    performance_status: Literal["good", "underperforming", "overexporting"]
    insight: str


class SelfConsumptionOutput(BaseModel):
    recommended_usage_window: PeakWindowInput
    self_consumption_score: float
    estimated_savings_ils: float
    actions: list[str]


class EngineCalculateV1Output(BaseModel):
    model_config = ConfigDict(extra="forbid")

    siteId: str
    generatedAt: str
    source: Literal["ENGINE_V1"]
    forecast: dict
    soiling: dict
    heat: dict
    risks: dict
    optimization: dict
    financial: dict
    benchmark: BenchmarkOutput
    self_consumption: SelfConsumptionOutput


@app.post("/calculate/v1")
def calculate_v1(payload: EngineCalculateV1Input) -> EngineCalculateV1Output:
    # Phase 4.2/4.3 deterministic normalization and scoring modules.
    daily = _round2(payload.solar.expectedDailyKwh)
    weekly = _round2(payload.solar.expectedWeeklyKwh)
    monthly = _round2(payload.solar.expectedMonthlyKwh)

    cloud_cover = payload.weather.cloudCover if payload.weather.cloudCover is not None else 0.0
    temperature = payload.weather.temperature if payload.weather.temperature is not None else 25.0
    precipitation = (
        payload.weather.precipitation if payload.weather.precipitation is not None else 0.0
    )
    wind_speed = payload.weather.windSpeed if payload.weather.windSpeed is not None else 0.0

    soiling = compute_soiling_module(
        precipitation=precipitation,
        generated_at=payload.generatedAt,
        days_since_cleaning=payload.maintenance.daysSinceCleaning if payload.maintenance else None,
    )
    heat = compute_heat_module(temperature=temperature, wind_speed=wind_speed)
    soiling_loss = soiling["estimatedLossPercent"]
    heat_loss = heat["estimatedLossPercent"]
    alerts = compute_risk_alerts(
        generated_at=payload.generatedAt,
        soiling_loss=soiling_loss,
        heat_loss=heat_loss,
        precipitation=precipitation,
        wind_speed=wind_speed,
    )
    # An explicit 0 is a real tariff (e.g. free import), not a missing one.
    import_rate = (
        payload.tariff.importRate if payload.tariff and payload.tariff.importRate is not None else 0.18
    )
    export_rate = (
        payload.tariff.exportRate
        if payload.tariff and payload.tariff.exportRate is not None
        else import_rate * 0.55
    )
    self_use_share = (
        payload.tariff.selfUsePercent
        if payload.tariff and payload.tariff.selfUsePercent is not None
        else DEFAULT_SELF_USE_PERCENT
    ) / 100
    opportunity = compute_opportunity_module(
        site_id=payload.siteId,
        generated_at=payload.generatedAt,
        soiling_loss=soiling_loss,
        heat_loss=heat_loss,
        alerts=alerts,
        expected_monthly_kwh=monthly,
        import_rate=import_rate,
        export_rate=export_rate,
        self_use_share=self_use_share,
    )
    financial = compute_financial_module(
        expected_daily_kwh=daily,
        soiling_loss=soiling_loss,
        heat_loss=heat_loss,
        opportunity_score=opportunity["opportunityScore"],
        import_rate=import_rate,
        export_rate=export_rate,
        self_use_share=self_use_share,
    )
    benchmark_input = payload.benchmark
    production_source = "measured" if benchmark_input is not None else "estimated"
    if benchmark_input is None:
        expected_export = _round2(daily * (1 - self_use_share))
        export_bias = _clamp(
            (wind_speed / 120.0) - (precipitation / 16.0) - (cloud_cover / 320.0),
            -0.6,
            0.7,
        )
        actual_production = _round2(daily * _clamp(1 - ((soiling_loss + heat_loss) / 100.0), 0.0, 1.2))
        benchmark_input = BenchmarkInput(
            expected_production_kwh=daily,
            actual_production_kwh=actual_production,
            expected_export_kwh=expected_export,
            actual_export_kwh=_round2(
                _clamp(
                    expected_export * (1 + export_bias),
                    0.0,
                    # Only what is not used on site can be sold.
                    actual_production * (1 - self_use_share),
                )
            ),
        )
    benchmark = BenchmarkOutput(**compute_benchmark_module(benchmark_input, production_source, soiling["basis"] != "unknown"))

    self_consumption_input = payload.self_consumption
    if self_consumption_input is None:
        self_consumption_input = SelfConsumptionInput(
            expected_production_kwh=daily,
            peak_window=PeakWindowInput(
                start=heat["peakHeatWindowStart"],
                end=heat["peakHeatWindowEnd"],
            ),
            device_profile={
                "actions": ["Run boiler", "Run dishwasher", "Run laundry"],
                # A habit of the home, so the current clouds must not change it.
                "shiftable_load_ratio": 0.3,
            },
            tariffs={
                "import_rate_ils": import_rate,
                "export_rate_ils": export_rate,
            },
        )
    self_consumption = SelfConsumptionOutput(
        **compute_self_consumption_module(self_consumption_input, self_use_share)
    )

    return EngineCalculateV1Output(
        siteId=payload.siteId,
        generatedAt=payload.generatedAt,
        source="ENGINE_V1",
        forecast={
            "expectedDailyKwh": daily,
            "expectedWeeklyKwh": weekly,
            "expectedMonthlyKwh": monthly,
        },
        soiling={
            **soiling,
        },
        heat={
            **heat,
        },
        risks={"alerts": [alert.model_dump() for alert in alerts]},
        optimization=opportunity,
        financial=financial,
        benchmark=benchmark,
        self_consumption=self_consumption,
    )
