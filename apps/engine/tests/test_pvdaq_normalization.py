import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from src.pvdaq_normalization import deduplicate_identical, normalize_minute_power

T = datetime(2020, 6, 1, tzinfo=timezone.utc)


class NormalizationTests(unittest.TestCase):
    def samples(self, count=15, power=100):
        return [(T+timedelta(minutes=i), power) for i in range(count)]

    def test_watts_to_watt_hours(self):
        rows, report = normalize_minute_power(self.samples(), "test", "L")
        self.assertEqual(rows[0].productionWh, 25)
        self.assertEqual(rows[0].quality, "valid")
        self.assertEqual(report["validQuarterHours"], 1)

    def test_unknown_alignment_excluded_from_scoring(self):
        rows, report = normalize_minute_power(self.samples(), "test")
        self.assertEqual(rows[0].quality, "estimated")
        self.assertEqual(report["validQuarterHours"], 0)

    def test_missing_minute_not_filled(self):
        rows, _ = normalize_minute_power(self.samples()[:-1], "test", "L")
        self.assertIsNone(rows[0].productionWh)
        self.assertEqual(rows[0].quality, "missing")

    def test_missing_whole_quarter_explicit(self):
        samples = self.samples() + [(t+timedelta(minutes=30), p) for t, p in self.samples()]
        rows, _ = normalize_minute_power(samples, "test", "L")
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows[1].quality, "missing")

    def test_right_alignment(self):
        samples = [(t+timedelta(minutes=1), p) for t, p in self.samples()]
        rows, _ = normalize_minute_power(samples, "test", "R")
        self.assertEqual(rows[0].timestamp, T)
        self.assertEqual(rows[0].productionWh, 25)

    def test_negative_net_power_not_clamped_to_zero_production(self):
        rows, report = normalize_minute_power(self.samples(power=-1), "test", "L")
        self.assertIsNone(rows[0].productionWh)
        self.assertEqual(report["negativeNetPowerQuarterHours"], 1)

    def test_nonfinite_values_excluded(self):
        for value in (None, float("nan"), float("inf")):
            rows, _ = normalize_minute_power(self.samples(power=value), "test", "L")
            self.assertEqual(rows[0].quality, "missing")

    def test_duplicates_and_bad_alignment_rejected(self):
        with self.assertRaises(ValueError):
            normalize_minute_power(self.samples()+self.samples(), "test")
        with self.assertRaises(ValueError):
            normalize_minute_power(self.samples(), "test", "C")

    def test_explicit_exact_deduplication_and_conflicts(self):
        samples, duplicates = deduplicate_identical(self.samples()+self.samples())
        self.assertEqual(duplicates, 15)
        self.assertEqual(samples, self.samples())
        with self.assertRaises(ValueError):
            deduplicate_identical(self.samples()+self.samples(power=200))


if __name__ == "__main__":
    unittest.main(verbosity=2)
