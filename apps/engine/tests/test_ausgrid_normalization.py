"""Offline tests of publisher interval semantics and historical baseline."""
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from src.ausgrid_normalization import END_LABELS, normalize_winter_rows, persistence_reference
from src.forecast_evaluation import hourly_actuals


def row(day="01/07/2012", energy="0.1", **changes):
    return {"Customer": "1", "Consumption Category": "GG", "date": day,
            "Generator Capacity": "3.78", "Row Quality": "",
            **dict.fromkeys(END_LABELS, energy), **changes}


class AusgridTests(unittest.TestCase):
    def test_end_labels_and_energy_units(self):
        readings, capacity = normalize_winter_rows([row()], "1")
        self.assertEqual(len(readings), 48)
        self.assertEqual(capacity, 3.78)
        self.assertEqual(readings[0].timestamp, datetime(2012, 6, 30, 14, tzinfo=timezone.utc))
        self.assertEqual(readings[-1].timestamp, datetime(2012, 7, 1, 13, 30, tzinfo=timezone.utc))
        self.assertEqual(readings[0].productionWh, 100)
        self.assertEqual(set(hourly_actuals(readings).values()), {0.2})

    def test_zero_missing_and_estimated_are_distinct(self):
        readings, _ = normalize_winter_rows([row(energy="0", **{"1:00": ""})], "1")
        self.assertEqual(readings[0].quality, "valid")
        self.assertEqual(readings[0].productionWh, 0)
        self.assertEqual(readings[1].quality, "missing")
        self.assertIsNone(readings[1].productionWh)
        self.assertEqual(len(hourly_actuals(readings)), 23)
        estimates, _ = normalize_winter_rows([row(**{"Row Quality": "NA"})], "1")
        self.assertEqual(hourly_actuals(estimates), {})
        self.assertTrue(all(r.quality == "estimated" for r in estimates))

    def test_ambiguous_or_invalid_input_is_rejected(self):
        cases = [[row(day="01/10/2012")], [row(), row()],
                 [row(**{"Consumption Category": "GC"})], [row(Customer="2")],
                 [row(**{"Generator Capacity": "nan"})],
                 [row(), row(day="02/07/2012", **{"Generator Capacity": "4"})],
                 [row(**{"Row Quality": "unknown"})], [row(energy="-1")],
                 [row(energy="inf")], []]
        for rows in cases:
            with self.subTest(rows=rows[:1]), self.assertRaises(ValueError):
                normalize_winter_rows(rows, "1")

    def test_previous_day_baseline_uses_past_values_and_retains_zeros(self):
        readings, capacity = normalize_winter_rows([row(energy="0"), row("02/07/2012", "0.5")], "1")
        result = persistence_reference(readings, capacity)
        self.assertEqual(result["pairedHours"], 24)
        self.assertEqual(result["metrics"]["maeKwh"], 1)
        self.assertEqual(result["metrics"]["biasKwh"], -1)
        self.assertEqual(result["kind"], "historical-previous-day-persistence")
        readings[0].quality = "missing"
        self.assertEqual(persistence_reference(readings, capacity)["pairedHours"], 23)


if __name__ == "__main__":
    unittest.main()
