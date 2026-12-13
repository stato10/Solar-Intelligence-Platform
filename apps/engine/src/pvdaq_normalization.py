"""Offline aggregation of explicitly minute-average AC power, never gap filling."""
from collections import defaultdict
from datetime import datetime, timedelta
from math import isfinite
from typing import Literal

from .forecast_evaluation import Observation, utc


def deduplicate_identical(samples):
    unique = {}
    duplicates = 0
    for timestamp, power in samples:
        timestamp = utc(timestamp)
        if timestamp in unique:
            if unique[timestamp] != power:
                raise ValueError("Conflicting power measurements at the same timestamp")
            duplicates += 1
        else:
            unique[timestamp] = power
    return sorted(unique.items()), duplicates


def normalize_minute_power(samples: list[tuple[datetime, float | None]], source: str,
                           alignment: Literal["L", "R", "unknown"] = "unknown"):
    if alignment not in ("L", "R", "unknown"):
        raise ValueError("Unsupported sample alignment")
    if not samples:
        raise ValueError("No power samples")
    if len(samples) > 44_640:
        raise ValueError("Limit each conversion to 31 days of minute samples")
    buckets = defaultdict(dict)
    seen = set()
    for timestamp, power in samples:
        timestamp = utc(timestamp)
        if timestamp.second or timestamp.microsecond:
            raise ValueError("Expected minute-aligned samples")
        if timestamp in seen:
            raise ValueError("Duplicate power timestamp")
        seen.add(timestamp)
        start = timestamp-timedelta(minutes=1) if alignment == "R" else timestamp
        quarter = start.replace(minute=start.minute // 15 * 15)
        buckets[quarter][start] = power
    if max(buckets) - min(buckets) >= timedelta(days=31):
        raise ValueError("Sample span must be less than 31 days")
    readings = []
    negative_quarters = 0
    missing_quarters = 0
    # Include fully absent quarters as missing, with null energy, not zero.
    quarter = min(buckets)
    while quarter <= max(buckets):
        values = buckets.get(quarter, {})
        valid = len(values) == 15 and all(
            isinstance(v, (float, int)) and not isinstance(v, bool) and isfinite(v)
            for v in values.values()
        )
        if not valid:
            quality, energy = "missing", None
            missing_quarters += 1
        else:
            energy = sum(values.values()) / 60  # W × 1/60 h → Wh per quarter hour.
            if energy < 0:
                # Negative net AC power is not positive production; do not silently clamp it.
                energy, quality = None, "estimated"
                negative_quarters += 1
            else:
                quality = "valid" if alignment in ("L", "R") else "estimated"
        readings.append(Observation(timestamp=quarter, productionWh=energy, intervalMinutes=15,
                                    quality=quality, source=source))
        quarter += timedelta(minutes=15)
    return readings, {
        "inputSamples": len(samples), "quarterHours": len(readings), "missingQuarterHours": missing_quarters,
        "negativeNetPowerQuarterHours": negative_quarters,
        "validQuarterHours": sum(o.quality == "valid" for o in readings),
        "estimatedQuarterHours": sum(o.quality == "estimated" for o in readings),
        "alignment": alignment, "unknownAlignmentPolicy": "left-positioned reference only; quality estimated",
        "referencePositiveEnergyKwh": round(sum(o.productionWh or 0 for o in readings) / 1000, 6),
        "referenceEnergyMeaning": "Sum of nonnegative complete quarter estimates; not verified daily yield",
    }
