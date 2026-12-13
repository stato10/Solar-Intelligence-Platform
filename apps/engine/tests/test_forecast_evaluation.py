"""Run: python apps/engine/tests/test_forecast_evaluation.py"""
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pydantic import ValidationError
from src.forecast_evaluation import Experiment, ForecastRun, Observation, evaluate, hourly_actuals

T = datetime(2026, 9, 1, tzinfo=timezone.utc)
H = timedelta(hours=1)
CONFIG = dict(siteId="test", capacityKw=10, performanceRatio=1, latitude=32, longitude=34,
              providers={"a": "1", "b": "1"}, actualSource="meter", dataKind="synthetic")


def forecast(provider="a", hours=2, ghi=100, captured=None, run_id="r"):
    return ForecastRun(siteId="test", provider=provider, modelVersion="1", capturedAt=captured or T-H,
                       runId=run_id, points=[dict(start=T+i*H, ghiWm2=ghi) for i in range(hours)])


def observation(hour=0, minute=0, duration=60, wh=1000, **extra):
    return Observation(timestamp=T+hour*H+timedelta(minutes=minute), productionWh=wh,
                       intervalMinutes=duration, **extra)


def report(runs=None, observations=None, hours=2):
    return evaluate(Experiment(**CONFIG), runs if runs is not None else [forecast("a"), forecast("b", ghi=200)],
                    observations if observations is not None else [observation(0), observation(1)], T, T+hours*H)


class EvaluationTests(unittest.TestCase):
    def test_known_metrics_and_signed_bias(self):
        band = report()["bands"][0]
        self.assertEqual(band["commonHours"], 2)
        a, b = band["providers"]
        self.assertEqual(a["metrics"]["maeKwh"], 0)
        self.assertEqual(b["metrics"], dict(hours=2, maeKwh=1, rmseKwh=1, biasKwh=1, nrmseCapacityPercent=10))
        negative = report([forecast("a", ghi=0), forecast("b")])["bands"][0]["providers"][0]
        self.assertEqual(negative["metrics"]["biasKwh"], -1)

    def test_leakage_rejected(self):
        with self.assertRaises(ValidationError):
            forecast(captured=T+timedelta(seconds=1))

    def test_future_issue_time_rejected(self):
        with self.assertRaises(ValidationError):
            ForecastRun.model_validate({**forecast().model_dump(), "issuedAt": T})

    def test_forecast_duplicate_rejected(self):
        f = forecast().model_dump()
        f["points"].append(f["points"][0])
        with self.assertRaises(ValidationError):
            ForecastRun.model_validate(f)

    def test_naive_timestamps_rejected(self):
        with self.assertRaises(ValidationError):
            Observation(timestamp="2026-09-01T00:00:00", productionWh=1, intervalMinutes=60)

    def test_offset_normalized_and_alignment_enforced(self):
        item = Observation(timestamp="2026-09-01T03:00:00+03:00", productionWh=1000, intervalMinutes=60)
        self.assertEqual(item.timestamp, T)
        with self.assertRaises(ValidationError):
            observation(minute=7, duration=15)

    def test_quarter_hours_sum_and_missing_is_not_zero(self):
        quarters = [observation(minute=m, duration=15, wh=250) for m in (0, 15, 30, 45)]
        self.assertEqual(hourly_actuals(quarters), {T: 1})
        self.assertEqual(hourly_actuals(quarters[:3]), {})

    def test_quality_exclusions(self):
        for quality in ("missing", "offline", "curtailed", "estimated"):
            with self.subTest(quality=quality):
                result = report(observations=[observation(quality=quality)])
                self.assertEqual(result["validActualHours"], 0)
                self.assertIsNone(result["bands"][0]["providers"][0]["metrics"])

    def test_duplicates_and_overlap_rejected(self):
        for observations in ([observation(), observation()],
                             [observation(), observation(minute=15, duration=15)]):
            with self.assertRaises(ValueError):
                hourly_actuals(observations)

    def test_missing_provider_cannot_win_on_small_cohort(self):
        result = report(runs=[forecast("a")])["bands"][0]
        self.assertEqual(result["commonHours"], 0)
        self.assertEqual(result["providers"][0]["matchedActualHours"], 2)
        self.assertTrue(all(p["metrics"] is None for p in result["providers"]))

    def test_common_cohort_identical_for_providers(self):
        result = report([forecast("a"), forecast("b", hours=1)])["bands"][0]
        self.assertEqual(result["commonHours"], 1)
        self.assertEqual([p["metrics"]["hours"] for p in result["providers"]], [1, 1])

    def test_latest_capture_per_band_not_duplicate_samples(self):
        runs = [forecast("a", ghi=200, captured=T-2*H), forecast("a", ghi=100), forecast("b")]
        result = report(runs)["bands"][0]["providers"][0]["metrics"]
        self.assertEqual(result["hours"], 2)
        self.assertEqual(result["maeKwh"], 0)
        self.assertEqual(report(runs), report(list(reversed(runs))))

    def test_day_ahead_is_separate_from_short_lead(self):
        result = report([forecast("a", captured=T-24*H), forecast("b", captured=T-24*H)])
        self.assertEqual(result["bands"][0]["commonHours"], 0)
        self.assertEqual(result["bands"][2]["commonHours"], 2)

    def test_daily_energy_requires_complete_utc_day(self):
        runs = [forecast("a", hours=24, captured=T-24*H), forecast("b", hours=24, captured=T-24*H)]
        readings = [observation(i) for i in range(24)]
        daily = report(runs, readings, 24)["bands"][2]["providers"][0]["dailyEnergy"]
        self.assertEqual(daily, [dict(dateUtc="2026-09-01", predictedKwh=24, actualKwh=24, errorKwh=0, errorPercent=0)])
        self.assertEqual(report(runs, readings[:23], 24)["bands"][2]["completeUtcDays"], 0)

    def test_zero_day_metrics_and_percentage(self):
        runs = [forecast("a", hours=24, captured=T-24*H), forecast("b", hours=24, captured=T-24*H)]
        result = report(runs, [observation(i, wh=0) for i in range(24)], 24)["bands"][2]["providers"][0]
        self.assertIsNone(result["dailyEnergy"][0]["errorPercent"])
        self.assertIsNone(result["positiveProductionMetrics"])
        self.assertEqual(result["metrics"]["nrmseCapacityPercent"], 10)

    def test_site_and_model_mismatch_rejected(self):
        for change in ({"siteId": "other"}, {"modelVersion": "2"}, {"provider": "unknown"}):
            wrong = ForecastRun.model_validate({**forecast().model_dump(), **change})
            with self.assertRaises(ValueError):
                report([wrong])

    def test_invalid_energy_and_nonfinite_inputs(self):
        for wh in (-1, float("nan"), float("inf"), "1000", None):
            with self.subTest(wh=wh), self.assertRaises(ValidationError):
                observation(wh=wh)

    def test_window_validation(self):
        for end in (T, T-H, T+timedelta(days=367)):
            with self.assertRaises(ValueError):
                evaluate(Experiment(**CONFIG), [], [], T, end)


if __name__ == "__main__":
    unittest.main(verbosity=2)
