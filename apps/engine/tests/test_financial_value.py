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


def daily(kwh=50.0, soiling=0.0, heat=0.0, import_rate=0.5, export_rate=0.28, share=0.7):
    return compute_financial_module(
        expected_daily_kwh=kwh, soiling_loss=soiling, heat_loss=heat, opportunity_score=0,
        import_rate=import_rate, export_rate=export_rate, self_use_share=share,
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
    out = run(tariff={"currency": "ILS", "importRate": 0.6, "exportRate": 0.2, "selfUsePercent": 70}, maintenance={"daysSinceCleaning": 120})
    loss = out["soiling"]["estimatedLossPercent"] + out["heat"]["estimatedLossPercent"]
    lost_kwh = BASELINE["solar"]["expectedMonthlyKwh"] * loss / 100
    assert abs(out["optimization"]["estimatedValue"] - lost_kwh * (0.7 * 0.6 + 0.3 * 0.2)) < 0.01


def test_the_owners_share_sets_the_mix():
    tariff = {"currency": "ILS", "importRate": 0.6, "exportRate": 0.2}
    solar = {"expectedDailyKwh": 50, "expectedWeeklyKwh": 350, "expectedMonthlyKwh": 1500}
    weather = {"temperature": 20, "cloudCover": 0, "windSpeed": 0, "precipitation": 0}

    def at(**share):
        return run(tariff={**tariff, **share}, solar=solar, weather=weather)

    # No loss: 25 % of 50 kWh is 12.5 x 0.6, and 37.5 x 0.2 is sold.
    out = at(selfUsePercent=25)
    assert out["heat"]["estimatedLossPercent"] == 0
    assert out["financial"]["dailySelfConsumptionValue"] == 7.5
    assert out["financial"]["dailyExportValue"] == 7.5
    # The exported energy follows the same share.
    assert out["benchmark"]["expected_export_kwh"] == 37.5
    # Everything used at home: nothing is sold and nothing is left to shift.
    full = at(selfUsePercent=100)
    assert full["financial"]["dailyEstimatedSavings"] == 30
    assert full["benchmark"]["actual_export_kwh"] == 0
    assert full["self_consumption"]["estimated_savings_ils"] == 0
    # 0 is an answer; a missing share is 40 %: 20 x 0.6 + 30 x 0.2.
    assert at(selfUsePercent=0)["financial"]["dailyEstimatedSavings"] == 10
    assert at()["financial"]["dailyEstimatedSavings"] == 18
    # The modelled export never takes from what is used at home, however windy.
    windy = run(tariff={**tariff, "selfUsePercent": 40}, solar=solar, weather={**weather, "windSpeed": 60})
    assert windy["benchmark"]["actual_export_kwh"] == 30


def test_shifting_does_not_follow_the_current_clouds():
    tariff = {"currency": "ILS", "importRate": 0.6, "exportRate": 0.2, "selfUsePercent": 40}
    solar = {"expectedDailyKwh": 40, "expectedWeeklyKwh": 280, "expectedMonthlyKwh": 1200}
    for clouds in (0, 50, 100):
        weather = {"temperature": 20, "cloudCover": clouds, "windSpeed": 0, "precipitation": 0}
        out = run(tariff=tariff, solar=solar, weather=weather)["self_consumption"]
        # 30 % of 40 kWh x 0.40 between the prices x 0.85.
        assert out["estimated_savings_ils"] == 4.08


def test_benchmark_says_where_production_comes_from():
    assert run()["benchmark"]["production_source"] == "estimated"
    measured = {"expected_production_kwh": 20, "actual_production_kwh": 12, "expected_export_kwh": 4, "actual_export_kwh": 2}
    out = run(benchmark=measured)["benchmark"]
    assert out["production_source"] == "measured"
    assert out["performance_status"] == "underperforming"
    much_export = {**measured, "actual_production_kwh": 20, "actual_export_kwh": 5}
    assert run(benchmark=much_export)["benchmark"]["performance_status"] == "overexporting"


if __name__ == "__main__":
    test_each_kwh_is_valued_once()
    test_losses_reduce_exports_too()
    test_a_zero_tariff_is_a_price()
    test_lost_money_uses_the_same_prices()
    test_the_owners_share_sets_the_mix()
    test_shifting_does_not_follow_the_current_clouds()
    test_benchmark_says_where_production_comes_from()
    print("financial value tests: ok")
