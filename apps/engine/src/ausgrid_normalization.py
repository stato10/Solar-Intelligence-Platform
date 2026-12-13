"""Publisher-defined half-hour END labels; deliberately winter-only (NSW UTC+10)."""
from datetime import datetime, timedelta, timezone
from math import isfinite

from .forecast_evaluation import Observation, hourly_actuals, metrics

END_LABELS = [f"{i // 2}:{'30' if i % 2 else '00'}" for i in range(1, 48)] + ["0:00"]
AEST = timezone(timedelta(hours=10))


def normalize_winter_rows(rows: list[dict], customer: str, category: str = "GG"):
    if category not in ("GG", "GC", "CL"):
        raise ValueError("Unsupported meter category")
    observations = []
    days = set()
    capacity = None
    for row in rows:
        if row["Customer"] != customer or row["Consumption Category"] != category:
            raise ValueError("Only the selected customer's requested meter category is allowed")
        day = datetime.strptime(row["date"], "%d/%m/%Y")
        if day.month not in (7, 8):
            raise ValueError("Only July/August are supported; other months need verified DST handling")
        if day in days:
            raise ValueError("Duplicate generation day")
        days.add(day)
        row_capacity = float(row["Generator Capacity"])
        if not isfinite(row_capacity) or row_capacity <= 0 or (capacity is not None and row_capacity != capacity):
            raise ValueError("Missing, invalid or changing generator capacity")
        capacity = row_capacity
        row_quality = row.get("Row Quality", "").strip()
        if row_quality not in ("", "NA"):
            raise ValueError("Unrecognized source quality flag")
        for index, label in enumerate(END_LABELS):
            # 0:30 belongs to 00:00–00:30; final 0:00 belongs to 23:30–24:00.
            start = (day.replace(tzinfo=AEST) + timedelta(minutes=index * 30)).astimezone(timezone.utc)
            raw = row[label].strip()
            if not raw or raw.upper() in ("NA", "NAN"):
                energy, quality = None, "missing"
            else:
                energy = float(raw)
                if not isfinite(energy) or energy < 0:
                    raise ValueError("Invalid half-hour energy; no negative/nonfinite clamping")
                energy *= 1000  # Meter kWh per interval → Wh; do not multiply by 0.5 hours.
                quality = "valid" if row_quality == "" else "estimated"
            observations.append(Observation(timestamp=start, productionWh=energy, intervalMinutes=30,
                                            quality=quality, source="ausgrid-public-mirror"))
    if not observations:
        raise ValueError("No selected generation rows")
    observations.sort(key=lambda o: o.timestamp)
    return observations, capacity


def persistence_reference(observations, capacity_kw):
    """Offline previous-day baseline, never inserted as a historical captured forecast."""
    actuals = hourly_actuals(observations)
    paired = [(t, actuals[t-timedelta(days=1)], actuals[t]) for t in sorted(actuals)
              if t-timedelta(days=1) in actuals]
    return {
        "kind": "historical-previous-day-persistence",
        "predictionRule": "For each hour, use measured generation in the same UTC hour 24 hours earlier",
        "assumption": "Historical backtest assumes earlier readings were available after their intervals; no archived delivery times",
        "validActualHours": len(actuals), "pairedHours": len(paired),
        "metrics": metrics([(p, a) for _, p, a in paired], capacity_kw),
        "positiveProductionMetrics": metrics([(p, a) for _, p, a in paired if a > 0], capacity_kw),
        "limitations": ["This is not an Open-Meteo or WeatherNext accuracy result.",
                        "No artificial forecast captures were inserted into the operational archive.",
                        "One anonymous historical site/month does not establish performance in Israel."],
    }
