"""Run: python apps/engine/tests/test_upgrades.py"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pydantic import ValidationError
from src.upgrades import UpgradeInput, compare_upgrades

BASE = dict(
    systemSizeKw=8, annualProductionKwh=12000, annualConsumptionKwh=10000,
    selfConsumptionPercent=40, importRate=0.64, exportRate=0.20,
    shiftableKwh=1500, batteryKwh=10, batteryEfficiencyPercent=90,
    batteryCyclesPercent=80, expansionKw=3, expansionSelfUsePercent=35,
    optimizationCost=1200, batteryCost=26000, expansionCost=14000,
)


def run_case(**changes):
    return compare_upgrades(UpgradeInput.model_validate({**BASE, **changes}))


class UpgradeTests(unittest.TestCase):
    def test_full_reserve_eliminates_routine_storage_value(self):
        r = run_case(batteryReservePercent=100)
        self.assertTrue(all(c.cyclingCapacityKwh == 0 and c.result.annualBenefit == 0 for c in r.batteryCandidates))
        self.assertIsNone(r.bestQuotedBatteryKwh)

    def test_zero_export_recovers_curtailed_energy_without_lost_revenue(self):
        r = run_case(annualExportCapKwh=0)
        self.assertEqual(r.annualExportKwh, 0)
        self.assertEqual(r.annualCurtailedKwh, 7200)
        self.assertEqual(r.annualSolarValue, 3072)
        self.assertEqual(r.scenarios[1].forgoneExportKwh, 0)
        self.assertEqual(r.scenarios[1].annualBenefit, 1681.92)
        self.assertEqual(r.scenarios[2].annualBenefit, 1008)

    def test_partial_allowance_charges_only_lost_saleable_exports(self):
        r = run_case(annualExportCapKwh=6000)
        self.assertEqual(r.scenarios[1].forgoneExportKwh, 1720)
        self.assertEqual(r.scenarios[1].annualBenefit, 1337.92)

    def test_degradation_changes_cumulative_return_and_recovery(self):
        r = run_case(batteryDegradationPercent=10, batteryCost=6000)
        baseline = run_case(batteryCost=6000)
        self.assertEqual(r.scenarios[1].annualBenefit, baseline.scenarios[1].annualBenefit)
        self.assertLess(r.scenarios[1].tenYearNet, baseline.scenarios[1].tenYearNet)
        self.assertGreater(r.scenarios[1].paybackYears, baseline.scenarios[1].paybackYears)
        expected = sum(1097.92 * .9 ** year for year in range(10)) - 6000
        self.assertAlmostEqual(r.scenarios[1].tenYearNet, expected, places=2)

    def test_candidate_ranking_uses_quotes_and_keep_baseline(self):
        r = run_case(smallerBatteryCost=1000, largerBatteryCost=1_000_000)
        self.assertEqual(r.bestQuotedBatteryKwh, 5)
        self.assertIsNone(run_case(batteryCost=None).bestQuotedBatteryKwh)
        self.assertIsNone(run_case(smallerBatteryCost=1_000_000, largerBatteryCost=1_000_000).bestQuotedBatteryKwh)

    def test_new_bounds_and_nulls_rejected(self):
        for change in [dict(batteryReservePercent=101), dict(batteryReservePercent=None),
                       dict(batteryDegradationPercent=21), dict(annualExportCapKwh=-1),
                       dict(smallerBatteryKwh=0), dict(largerBatteryCost=-1)]:
            with self.subTest(change=change), self.assertRaises(ValidationError):
                run_case(**change)

    def test_example_energy_and_value(self):
        result = run_case()
        self.assertEqual(result.annualGridImportKwh, 5200)
        self.assertEqual(result.annualExportKwh, 7200)
        self.assertEqual(result.annualSolarValue, 4512)
        optimize, battery, expand = result.scenarios
        self.assertEqual(optimize.annualBenefit, 660)
        # 2920 charged, 2628 delivered; 584 in export credits forfeited.
        self.assertEqual(battery.annualBenefit, 1097.92)
        self.assertEqual(battery.additionalSelfUseKwh, 2628)
        self.assertEqual(expand.annualBenefit, 1593)
        self.assertEqual(result.bestFinancialScenario, "optimize")

    def test_no_exports_means_no_shift_or_battery_value(self):
        r = run_case(annualConsumptionKwh=15000, selfConsumptionPercent=100)
        for s in r.scenarios[:2]:
            self.assertEqual(s.annualBenefit, 0)
            self.assertEqual(s.additionalSelfUseKwh, 0)
            self.assertIsNone(s.paybackYears)

    def test_no_grid_demand_means_no_displaced_imports(self):
        r = run_case(annualConsumptionKwh=4800)
        for s in r.scenarios:
            self.assertEqual(s.additionalSelfUseKwh, 0)
        self.assertEqual(r.scenarios[2].annualBenefit, 900)

    def test_battery_is_limited_by_available_export(self):
        r = run_case(annualProductionKwh=1000, selfConsumptionPercent=50)
        self.assertEqual(r.scenarios[1].forgoneExportKwh, 500)
        self.assertEqual(r.scenarios[1].additionalSelfUseKwh, 450)

    def test_battery_is_limited_by_grid_demand_after_losses(self):
        r = run_case(annualConsumptionKwh=4900)
        self.assertEqual(r.scenarios[1].additionalSelfUseKwh, 100)
        self.assertAlmostEqual(r.scenarios[1].forgoneExportKwh, 111.11)

    def test_high_export_credit_can_make_storage_lose_money(self):
        r = run_case(exportRate=0.70)
        self.assertLess(r.scenarios[0].annualBenefit, 0)
        self.assertLess(r.scenarios[1].annualBenefit, 0)
        self.assertIsNone(r.scenarios[1].paybackYears)
        self.assertEqual(r.scenarios[1].status, "no-benefit")

    def test_equal_rates_storage_still_has_conversion_losses(self):
        r = run_case(exportRate=0.64)
        self.assertEqual(r.scenarios[0].annualBenefit, 0)
        self.assertLess(r.scenarios[1].annualBenefit, 0)

    def test_missing_quotes_are_not_free(self):
        r = run_case(optimizationCost=None, batteryCost=None, expansionCost=None)
        for s in r.scenarios:
            self.assertIsNone(s.tenYearNet)
            self.assertIsNone(s.paybackYears)
            self.assertEqual(s.status, "needs-quote")
        self.assertEqual(r.bestFinancialScenario, "keep")

    def test_free_change_is_distinct_from_missing_quote(self):
        s = run_case(optimizationCost=0).scenarios[0]
        self.assertEqual(s.paybackYears, 0)
        self.assertEqual(s.tenYearNet, 6600)

    def test_keep_system_wins_when_every_investment_loses(self):
        r = run_case(optimizationCost=100000, batteryCost=100000, expansionCost=100000)
        self.assertEqual(r.bestFinancialScenario, "keep")

    def test_zero_production_has_no_incremental_benefit(self):
        r = run_case(annualProductionKwh=0)
        for s in r.scenarios:
            self.assertEqual(s.annualBenefit, 0)

    def test_zero_sizes_disable_their_scenarios(self):
        r = run_case(shiftableKwh=0, batteryKwh=0, expansionKw=0)
        self.assertTrue(all(s.annualBenefit == 0 for s in r.scenarios))

    def test_idle_battery_does_not_cycle(self):
        self.assertEqual(run_case(batteryCyclesPercent=0).scenarios[1].annualBenefit, 0)

    def test_energy_caps_hold_across_scenario_grid(self):
        for production in (0, 1000, 12000, 30000):
            for percentage in (0, 25, 100):
                for capacity in (0, 5, 1000):
                    r = run_case(annualProductionKwh=production, annualConsumptionKwh=50000,
                                 selfConsumptionPercent=percentage, batteryKwh=capacity)
                    for s in r.scenarios:
                        self.assertLessEqual(s.additionalSelfUseKwh, r.annualGridImportKwh + .01)
                        self.assertLessEqual(s.forgoneExportKwh, r.annualExportKwh + .01)
                        self.assertGreaterEqual(s.additionalSelfUseKwh, 0)

    def test_determinism(self):
        self.assertEqual(run_case().model_dump(), run_case().model_dump())

    def test_invalid_inputs_rejected(self):
        for change in (
            dict(systemSizeKw=0), dict(annualProductionKwh=-1),
            dict(batteryEfficiencyPercent=0), dict(batteryEfficiencyPercent=101),
            dict(selfConsumptionPercent=101), dict(batteryCyclesPercent=-1),
            dict(annualConsumptionKwh=100), dict(importRate=float("nan")),
            dict(exportRate=float("inf")), dict(batteryCost=-1), dict(unexpected=1),
        ):
            with self.subTest(change=change), self.assertRaises(ValidationError):
                run_case(**change)


if __name__ == "__main__":
    unittest.main(verbosity=2)
