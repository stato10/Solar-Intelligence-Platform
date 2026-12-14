"""Run: python apps/engine/tests/test_battery_roi.py"""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pydantic import ValidationError
from src.battery_roi import BatteryRoiInput, calculate_battery_roi

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "battery-roi" / "v1"
BATTERY = dict(usableCapacityKwh=10, maxPowerKw=5, roundTripEfficiencyPercent=90, annualDegradationPercent=0)


def run(streams, **changes):
    return calculate_battery_roi(BatteryRoiInput.model_validate({"battery": BATTERY, "revenueStreams": streams, **changes}))


def energy(id, kwh, value, **extra):
    return dict(id=id, kind="self_consumption", basis="energy", annualEnergyKwh=kwh, valuePerKwh=value, **extra)


def power(id, kw, value, window="all_day", **extra):
    return dict(id=id, kind="ancillary_service", basis="power", committedPowerKw=kw, valuePerKwYear=value, window=window, **extra)


class GoldenTests(unittest.TestCase):
    def test_fixtures(self):
        inputs = sorted(FIXTURES.glob("input-*.json"))
        self.assertTrue(inputs)
        for path in inputs:
            expected = json.loads((FIXTURES / path.name.replace("input-", "expected-")).read_text())
            result = calculate_battery_roi(BatteryRoiInput.model_validate(json.loads(path.read_text()))).model_dump()
            self.assertEqual(result, expected, path.name)


class BatteryRoiTests(unittest.TestCase):
    def test_pending_rule_is_only_in_the_scenario(self):
        r = run([energy("self", 1000, 0.5), energy("premium", 200, 0.1, binding=False, regulatoryRuleCode="IL-URBAN-PREMIUM-2026")])
        self.assertEqual(r.binding.includedStreamIds, ["self"])
        self.assertEqual(r.scenario.includedStreamIds, ["self", "premium"])
        self.assertEqual(r.binding.financials.annualRevenueYear1, 500)
        self.assertEqual(r.scenario.financials.annualRevenueYear1, 520)
        premium = r.streams[1]
        self.assertEqual(premium.bindingCase.exclusionReason, "non_binding_rule")
        self.assertTrue(premium.scenarioCase.included)

    def test_mutual_exclusivity_keeps_the_most_valuable_stream(self):
        r = run([power("reserve", 2, 100), power("contract", 2, 120)], mutualExclusivity=[["reserve", "contract"]])
        self.assertEqual(r.binding.includedStreamIds, ["contract"])
        self.assertEqual(r.streams[0].bindingCase.exclusionReason, "mutually_exclusive_with:contract")

    def test_overlapping_groups_keep_the_best_compatible_set(self):
        # A conflicts with both; B + C (250) beats A alone (100) whatever the group order.
        streams = [power("a", 1, 100), power("b", 1, 200), power("c", 1, 50)]
        for groups in ([["a", "c"], ["a", "b"]], [["a", "b"], ["a", "c"]]):
            r = run(streams, mutualExclusivity=groups)
            self.assertEqual(r.binding.includedStreamIds, ["b", "c"])
            self.assertEqual(r.streams[0].bindingCase.exclusionReason, "mutually_exclusive_with:b")

    def test_exclusivity_ties_go_to_the_stream_listed_first(self):
        r = run([power("a", 1, 100), power("b", 1, 100)], mutualExclusivity=[["b", "a"]])
        self.assertEqual(r.binding.includedStreamIds, ["a"])

    def test_exclusivity_is_resolved_per_case(self):
        # A pending stream may win in the scenario without removing the binding stream from the binding case.
        r = run([power("reserve", 2, 100), power("pending", 2, 500, binding=False)], mutualExclusivity=[["reserve", "pending"]])
        self.assertEqual(r.binding.includedStreamIds, ["reserve"])
        self.assertEqual(r.scenario.includedStreamIds, ["pending"])

    def test_energy_double_counting_withholds_totals(self):
        # 10 kWh x 365 cycles = 3650 kWh deliverable; 2 x 2000 kWh claims the same energy twice.
        r = run([energy("self", 2000, 0.5), dict(energy("arb", 2000, 0.3), kind="energy_arbitrage")])
        self.assertFalse(r.binding.doubleCountingCheck.passed)
        self.assertEqual(r.binding.doubleCountingCheck.issues, ["energy_overcommitted"])
        self.assertIsNone(r.binding.financials)

    def test_power_commitments_add_up_per_window(self):
        ok = run([power("a", 3, 10, "all_day"), power("b", 2, 10, "evening_peak"), power("c", 2, 10, "midday")])
        self.assertTrue(ok.binding.doubleCountingCheck.passed)
        self.assertEqual(ok.binding.doubleCountingCheck.committedPowerKwByWindow, {"all_day": 3, "midday": 5, "evening_peak": 5})
        bad = run([power("a", 3, 10, "all_day"), power("b", 2.5, 10, "evening_peak")])
        self.assertEqual(bad.binding.doubleCountingCheck.issues, ["power_overcommitted:evening_peak"])

    def test_power_dispatch_energy_counts_toward_checks_and_charges(self):
        # 2 kW x 500 h x 90% availability = 900 kWh discharged for the reserve.
        stream = power("ffr", 2, 100, expectedDispatchHoursPerYear=500, serviceAvailability=dict(expectedPercent=90))
        r = run([stream], networkCharges=dict(perKwhDischarged=0.1))
        self.assertEqual(r.binding.doubleCountingCheck.committedEnergyKwh, 900)
        self.assertEqual(r.binding.doubleCountingCheck.energyNotCountedStreamIds, [])
        self.assertEqual(r.binding.financials.annualNetworkChargesYear1, 90)
        self.assertEqual(r.binding.financials.yearly[0].dischargedKwh, 900)
        # Together with a self-use stream it can now overcommit the battery's energy.
        bad = run([stream, energy("self", 3000, 0.5)])
        self.assertEqual(bad.binding.doubleCountingCheck.issues, ["energy_overcommitted"])

    def test_power_streams_without_dispatch_are_flagged(self):
        r = run([power("ffr", 2, 100)])
        self.assertEqual(r.binding.doubleCountingCheck.energyNotCountedStreamIds, ["ffr"])
        self.assertEqual(r.binding.doubleCountingCheck.committedEnergyKwh, 0)

    def test_availability_scales_and_gates_revenue(self):
        r = run([power("ffr", 2, 100, serviceAvailability=dict(expectedPercent=90)),
                 power("strict", 1, 100, serviceAvailability=dict(expectedPercent=80, requiredPercent=95))])
        self.assertEqual(r.streams[0].annualValueYear1, 180)
        self.assertEqual(r.streams[1].bindingCase.exclusionReason, "availability_below_requirement")
        self.assertEqual(r.binding.financials.annualRevenueYear1, 180)

    def test_network_charges_and_exemption(self):
        streams = [energy("self", 900, 0.5)]
        charges = dict(perKwhCharged=0.1, perKwhDischarged=0.02, fixedAnnual=10, gridChargingSharePercent=50)
        r = run(streams, networkCharges=charges)
        # 900/0.9 = 1000 kWh charged, half from the grid at 0.1 = 50; 900 x 0.02 = 18; + 10 fixed.
        self.assertEqual(r.binding.financials.annualNetworkChargesYear1, 78)
        exempt = run(streams, networkCharges=dict(charges, chargingEnergyExempt=True))
        self.assertEqual(exempt.binding.financials.annualNetworkChargesYear1, 28)

    def test_degradation_caps_energy_revenue_and_payback(self):
        battery = dict(BATTERY, annualDegradationPercent=10, maxCyclesPerYear=100)
        r = calculate_battery_roi(BatteryRoiInput.model_validate(dict(
            battery=battery, revenueStreams=[energy("self", 1000, 1)], upfrontCost=2000, connectionCapex=500, horizonYears=3)))
        f = r.binding.financials
        self.assertEqual([y.dischargedKwh for y in f.yearly], [1000, 900, 810])
        self.assertEqual(f.upfrontCost, 2500)
        self.assertEqual(f.paybackYears, 2.7)  # 1000 + 900, then 600 of 810
        self.assertEqual(f.horizonNet, 210)

    def test_no_payback_within_the_horizon(self):
        r = run([energy("self", 100, 1)], upfrontCost=5000, horizonYears=5)
        self.assertIsNone(r.binding.financials.paybackYears)
        self.assertEqual(r.binding.financials.horizonNet, -4500)

    def test_warranty_throughput(self):
        battery = dict(BATTERY, warrantyThroughputMwh=3, throughputToDateMwh=1)
        r = calculate_battery_roi(BatteryRoiInput.model_validate(dict(battery=battery, revenueStreams=[energy("self", 1000, 1)], horizonYears=4)))
        self.assertEqual(r.binding.financials.warrantyExceededInYear, 3)
        self.assertEqual(r.binding.financials.projectedThroughputMwh, 5)

    def test_validation(self):
        for streams, extra in [
            ([energy("a", 1, 1), energy("a", 1, 1)], {}),
            ([dict(energy("a", 1, 1), committedPowerKw=1)], {}),
            ([dict(id="a", kind="premium", basis="energy", annualEnergyKwh=1)], {}),
            ([dict(energy("a", 1, 1), window="midday")], {}),
            ([dict(energy("a", 1, 1), expectedDispatchHoursPerYear=10)], {}),
            ([energy("a", 1, 1)], dict(mutualExclusivity=[["a", "ghost"]])),
            ([energy("A b", 1, 1)], {}),
            ([dict(energy("a", 1, 1), surprise=1)], {}),
        ]:
            with self.assertRaises(ValidationError):
                run(streams, **extra)


if __name__ == "__main__":
    unittest.main()
