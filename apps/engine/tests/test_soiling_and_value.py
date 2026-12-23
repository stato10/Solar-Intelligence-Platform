"""Soiling follows the last cleaning date (X22); loss values are money (X18)."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.append(str(ROOT))

from src.main import EngineCalculateV1Input, calculate_v1, compute_soiling_module  # noqa: E402

BASELINE = json.loads((ROOT / "tests/fixtures/engine/v1/input-baseline.json").read_text(encoding="utf-8"))


def run(**changes):
    payload = json.loads(json.dumps(BASELINE))
    for key, value in changes.items():
        payload[key] = value
    return calculate_v1(EngineCalculateV1Input.model_validate(payload)).model_dump()


def test_soiling_grows_with_days_since_cleaning():
    recent = compute_soiling_module(0, "2026-07-01T10:00:00Z", days_since_cleaning=7)
    overdue = compute_soiling_module(0, "2026-07-01T10:00:00Z", days_since_cleaning=120)
    assert recent["estimatedLossPercent"] < 1
    assert overdue["estimatedLossPercent"] > recent["estimatedLossPercent"]
    assert overdue["cleaningRecommended"] is True
    assert "120 days" in overdue["explanation"]
    assert overdue["basis"] == "cleaning_date"


def test_no_cleaning_advice_without_a_cleaning_date():
    # A dry, fully clouded moment says nothing about dirt on the panels (X46).
    for cloud in (0, 50, 100):
        out = run(weather={**BASELINE["weather"], "cloudCover": cloud, "precipitation": 0})
        assert out["soiling"]["basis"] == "unknown"
        assert out["soiling"]["estimatedLossPercent"] == 0
        assert out["soiling"]["cleaningRecommended"] is False
        assert all(r["source_module"] != "soiling" for r in out["optimization"]["recommendations"])
        assert all(a["riskType"] != "soiling" for a in out["risks"]["alerts"])


def test_cleaning_value_scales_with_production_and_tariff():
    overdue = {"daysSinceCleaning": 120}
    small = run(maintenance=overdue)
    solar = dict(BASELINE["solar"])
    big = run(maintenance=overdue, solar={k: v * 5 for k, v in solar.items()})
    rec = lambda out: next(r for r in out["optimization"]["recommendations"] if r["source_module"] == "soiling")  # noqa: E731
    assert rec(big)["estimated_value"] == round(rec(small)["estimated_value"] * 5, 2) or abs(
        rec(big)["estimated_value"] - rec(small)["estimated_value"] * 5
    ) < 0.05
    loss = small["soiling"]["estimatedLossPercent"]
    rate = 0.7 * 0.18 + 0.3 * 0.18 * 0.55  # no tariff in the baseline: default rates
    assert abs(rec(small)["estimated_value"] - BASELINE["solar"]["expectedMonthlyKwh"] * loss / 100 * rate) < 0.01


if __name__ == "__main__":
    test_soiling_grows_with_days_since_cleaning()
    test_no_cleaning_advice_without_a_cleaning_date()
    test_cleaning_value_scales_with_production_and_tariff()
    print("soiling and value tests: ok")
