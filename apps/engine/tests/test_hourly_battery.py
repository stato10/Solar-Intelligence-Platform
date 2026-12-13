import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from src.hourly_battery import HourlyInput, parse_hours, simulate


def data(pv=4, load=0):
    start = datetime(2020, 1, 1, tzinfo=timezone.utc)
    return "timestamp,pvKwh,loadKwh\n" + "\n".join(f"{(start+timedelta(hours=i)).isoformat()},{pv if i < 12 else 0},{load if i < 12 else 2}" for i in range(24))


def inputs(**changes):
    return HourlyInput(csvText=data(), dataKind="synthetic", capacitiesKwh=[0, 5, 10],
                       **{**dict(chargePowerKw=3, dischargePowerKw=2, reservePercent=20,
                                 efficiencyPercent=81, importRate=.6, exportRate=.2), **changes})


class HourlyTests(unittest.TestCase):
    def test_quality_and_marginal_results_follow_capacity_not_input_order(self):
        p = inputs(); p.capacitiesKwh = [10, 0, 5]
        r = simulate(p)
        self.assertEqual(r["dataQuality"]["completeHours"], 24)
        self.assertEqual(r["dataQuality"]["missingHours"], 0)
        self.assertEqual(r["dataQuality"]["zeroGenerationHours"], 12)
        self.assertIn("less-than-seven-days", r["dataQuality"]["warnings"])
        self.assertEqual([(s["fromCapacityKwh"], s["toCapacityKwh"]) for s in r["comparisonSteps"]], [(0,5),(5,10)])
        candidates = {c["capacityKwh"]: c for c in r["candidates"]}
        for step in r["comparisonSteps"]:
            self.assertAlmostEqual(step["additionalSavings"], candidates[step["toCapacityKwh"]]["periodSavings"] - candidates[step["fromCapacityKwh"]]["periodSavings"], places=5)
        p.capacitiesKwh = [5,5,5]
        self.assertEqual(simulate(p)["comparisonSteps"], [])

    def test_negative_marginal_benefit_and_zero_generation_warning(self):
        r = simulate(inputs(exportRate=1))
        self.assertLess(r["comparisonSteps"][0]["additionalSavings"], 0)
        p = inputs(); p.csvText = data(0,2)
        self.assertIn("no-generation", simulate(p)["dataQuality"]["warnings"])

    def test_import_bounds_and_retained_terminal_energy(self):
        with self.assertRaises(ValueError): parse_hours("x" * 80001)
        lines = data().splitlines()
        stamp = datetime(2020, 1, 1, tzinfo=timezone.utc)
        too_long = lines[0] + "\n" + "\n".join(f"{(stamp+timedelta(hours=i)).isoformat()},0,0" for i in range(1001))
        with self.assertRaises(ValueError): parse_hours(too_long)
        p = inputs(dischargePowerKw=0)
        result = simulate(p)["candidates"][1]
        self.assertEqual(result["endingCyclingEnergyKwh"], 4)
        self.assertEqual(result["deliveredKwh"], 0)
        self.assertLess(result["periodSavings"], 0)

    def test_known_dispatch_and_conservation(self):
        r = simulate(inputs(exportLimitKw=0))
        c = r["candidates"][1]
        self.assertAlmostEqual(c["deliveredKwh"], 3.6)
        self.assertAlmostEqual(c["periodSavings"], 2.16)
        self.assertAlmostEqual(c["chargedKwh"] - c["deliveredKwh"], c["lossKwh"] + c["endingCyclingEnergyKwh"], places=5)
        self.assertEqual(r["candidates"][0]["periodSavings"], 0)
        self.assertEqual(c["exportKwh"], 0)
        self.assertEqual(c["cyclingCapacityKwh"], 4)

    def test_full_reserve_and_zero_charge_prevent_savings(self):
        for changes in [dict(reservePercent=100), dict(chargePowerKw=0)]:
            r = simulate(inputs(**changes))
            self.assertTrue(all(c["periodSavings"] == 0 for c in r["candidates"]))

    def test_power_caps_and_no_free_initial_energy(self):
        r = simulate(inputs(chargePowerKw=.1, dischargePowerKw=.05))
        c = r["candidates"][2]
        self.assertLessEqual(c["chargedKwh"], 1.2)
        self.assertLessEqual(c["deliveredKwh"], .6)
        p = inputs(); p.csvText = data(0, 2)
        self.assertTrue(all(c["deliveredKwh"] == 0 for c in simulate(p)["candidates"]))

    def test_negative_savings_not_clamped(self):
        r = simulate(inputs(exportRate=1))
        self.assertLess(r["candidates"][1]["periodSavings"], 0)

    def test_gaps_duplicates_missing_energy_and_timezone_rejected(self):
        lines = data().splitlines()
        variants = ["\n".join(lines[:5]+lines[6:]), "\n".join(lines[:5]+[lines[4]]+lines[5:]),
                    data().replace(",4,0", ",,0", 1), data().replace("+00:00", ""),
                    data().replace(",4,0", ",nan,0", 1), data().replace("00:00:00", "00:30:00", 1),
                    data().replace("pvKwh", "powerW"), "\n".join(lines[:10])]
        for text in variants:
            with self.subTest(text=text[:60]), self.assertRaises(ValueError): parse_hours(text)

    def test_half_hour_offset_local_hours_accepted(self):
        start = datetime(2025, 1, 1, 8, tzinfo=timezone(timedelta(hours=5, minutes=30)))
        text = "timestamp,pvKwh,loadKwh\n" + "\n".join(f"{(start+timedelta(hours=i)).isoformat()},1,1" for i in range(24))
        rows = parse_hours(text)
        self.assertEqual(len(rows), 24)
        self.assertEqual(rows[0][0], datetime(2025, 1, 1, 2, 30, tzinfo=timezone.utc))
        with self.assertRaises(ValueError):
            parse_hours(text.replace("T08:00:00+05:30", "T08:15:00+05:30", 1))

    def test_export_and_storage_bounds_across_sizes(self):
        for reserve in (0, 50, 100):
            for efficiency in (60, 100):
                r = simulate(inputs(reservePercent=reserve, efficiencyPercent=efficiency, exportLimitKw=1))
                for c in r["candidates"]:
                    self.assertLessEqual(c["exportKwh"], 12)
                    self.assertLessEqual(c["endingCyclingEnergyKwh"], c["cyclingCapacityKwh"])
                    self.assertGreaterEqual(c["endingCyclingEnergyKwh"], 0)
                    # PV + import = load + exports + curtailment + battery losses + terminal storage.
                    self.assertAlmostEqual(r["pvKwh"] + c["importKwh"], r["loadKwh"] + c["exportKwh"] + c["curtailedKwh"] + c["lossKwh"] + c["endingCyclingEnergyKwh"], places=4)


if __name__ == "__main__": unittest.main()
