"""Provider-specific network/normalization boundary, outside the Python engine."""
from datetime import datetime, timedelta, timezone
from math import isfinite

from apps.engine.src.forecast_evaluation import Experiment, ForecastPayload


def normalize_open_meteo(raw: dict, config: Experiment, captured_at: datetime) -> ForecastPayload:
    if not isinstance(raw, dict):
        raise ValueError("Expected an Open-Meteo response object")
    if raw.get("utc_offset_seconds") != 0:
        raise ValueError("Open-Meteo response must use UTC")
    units = raw.get("hourly_units")
    if not isinstance(units, dict) or units.get("shortwave_radiation") != "W/m²":
        raise ValueError("Unexpected shortwave_radiation units")
    if units.get("time") != "unixtime":
        raise ValueError("Expected Unix time timestamps")
    hourly = raw.get("hourly", {})
    if not isinstance(hourly, dict):
        raise ValueError("Expected hourly arrays")
    times, radiation = hourly.get("time"), hourly.get("shortwave_radiation")
    if not isinstance(times, list) or not isinstance(radiation, list) or len(times) != len(radiation):
        raise ValueError("Missing or mismatched hourly radiation arrays")
    points = []
    for end, ghi in zip(times, radiation):
        if not isinstance(end, (int, float)) or isinstance(end, bool) or not isfinite(end) or not 0 <= end <= 253_402_300_799:
            raise ValueError("Invalid Unix timestamp")
        start = datetime.fromtimestamp(end, timezone.utc) - timedelta(hours=1)
        # Radiation is the PRECEDING-hour mean, not an instantaneous sample.
        if start >= captured_at and ghi is not None:
            points.append({"start": start, "ghiWm2": ghi})
    return ForecastPayload(siteId=config.siteId, provider="open-meteo", modelVersion="best-match",
                           issuedAt=None, points=points)
