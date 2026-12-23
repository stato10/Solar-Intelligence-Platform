"""Money follows the energy: every kWh is either used on site or exported, once.

Expected values are worked out by hand here, not read from golden fixtures.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.append(str(ROOT))

from src.main import EngineCalculateV1Input, calculate_v1, compute_financial_module  # noqa: E402

BASELINE = json.loads((ROOT / "tests/fixtures/engine/v1/input-baseline.json").read_text(encoding="utf-8"))


def daily(kwh=50.0, soiling=0.0, heat=0.0, import_rate=0.5, export_rate=0.28):
    return compute_financial_module(
        expected_daily_kwh=kwh, soiling_loss=soiling, heat_loss=heat, opportunity_score=0,
        import_rate=import_rate, export_rate=export_rate,
    )


def run(**changes):
    return calculate_v1(EngineCalculateV1Input.model_validate({**BASELINE, **changes})).model_dump()


def test_each_kwh_is_valued_once():
    # 50 kWh: 35 used on site x 0.50 = 17.50, 15 sold x 0.28 = 4.20.
    out = daily()
    assert out["dailySelfConsumptionValue"] == 17.5
    assert out["dailyExportValue"] == 4.2
    assert out["dailyEstimatedSavings"] == 21.7
    assert out["monthlyEstimatedSavings"] == 651.0
    # With one price for both, the split cannot matter: 50 x 0.50.
    assert daily(export_rate=0.5)["dailyEstimatedSavings"] == 25.0


def test_losses_reduce_exports_too():
    # 20 % lost leaves 40 kWh: 28 x 0.50 + 12 x 0.28.
    assert daily(soiling=12, heat=8)["dailyEstimatedSavings"] == 17.36
    assert daily(soiling=60, heat=60)["dailyEstimatedSavings"] == 0


def test_a_zero_tariff_is_a_price():
    assert daily(export_rate=0)["dailyEstimatedSavings"] == 17.5
    assert daily(import_rate=0)["dailyEstimatedSavings"] == 4.2
    out = run(tariff={"currency": "ILS", "importRate": 0.6, "exportRate": 0})
    assert out["financial"]["dailyExportValue"] == 0


def test_lost_money_uses_the_same_prices():
    out = run(tariff={"currency": "ILS", "importRate": 0.6, "exportRate": 0.2}, maintenance={"daysSinceCleaning": 120})
    loss = out["soiling"]["estimatedLossPercent"] + out["heat"]["estimatedLossPercent"]
    lost_kwh = BASELINE["solar"]["expectedMonthlyKwh"] * loss / 100
    assert abs(out["optimization"]["estimatedValue"] - lost_kwh * (0.7 * 0.6 + 0.3 * 0.2)) < 0.01


def test_benchmark_says_where_production_comes_from():
    assert run()["benchmark"]["production_source"] == "estimated"
    measured = {"expected_production_kwh": 20, "actual_production_kwh": 12, "expected_export_kwh": 4, "actual_export_kwh": 2}
    out = run(benchmark=measured)["benchmark"]
    assert out["production_source"] == "measured"
    assert out["performance_status"] == "underperforming"


if __name__ == "__main__":
    test_each_kwh_is_valued_once()
    test_losses_reduce_exports_too()
    test_a_zero_tariff_is_a_price()
    test_lost_money_uses_the_same_prices()
    test_benchmark_says_where_production_comes_from()
    print("financial value tests: ok")
