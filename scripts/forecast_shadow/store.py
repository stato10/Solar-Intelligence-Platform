"""Separate local research archive. Never connects to the product database."""
import hashlib
import json
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path

from apps.engine.src.forecast_evaluation import (
    Experiment, ForecastPayload, ForecastRun, Observation, hourly_actuals, utc,
)


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


class Archive:
    def __init__(self, path: Path, config: Experiment | None = None):
        if config is None and not path.is_file():
            raise ValueError("Archive does not exist; initialize an experiment first")
        path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path)
        try:
            self._initialize(config)
        except Exception:
            self.db.close()
            raise

    def _initialize(self, config):
        self.db.execute("PRAGMA foreign_keys = ON")
        with self.db:
            self.db.executescript("""
                CREATE TABLE IF NOT EXISTS experiment (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS forecasts (id TEXT PRIMARY KEY, payload TEXT NOT NULL, raw TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS observation_batches (id TEXT PRIMARY KEY, captured_at TEXT NOT NULL, payload TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS observations (start TEXT PRIMARY KEY, payload TEXT NOT NULL);
                CREATE TRIGGER IF NOT EXISTS forecast_no_update BEFORE UPDATE ON forecasts
                    BEGIN SELECT RAISE(ABORT, 'Forecast archive is append-only'); END;
                CREATE TRIGGER IF NOT EXISTS forecast_no_delete BEFORE DELETE ON forecasts
                    BEGIN SELECT RAISE(ABORT, 'Forecast archive is append-only'); END;
            """)
            row = self.db.execute("SELECT payload FROM experiment WHERE id=1").fetchone()
            if row is None:
                if config is None:
                    raise ValueError("Archive has no experiment configuration")
                self.db.execute("INSERT INTO experiment VALUES (1, ?)", (config.model_dump_json(),))
                self.config = config
            else:
                self.config = Experiment.model_validate_json(row[0])
                if config is not None and config != self.config:
                    raise ValueError("Experiment configuration is frozen; use a new archive for changes")

    def close(self):
        self.db.close()

    def add_forecast(self, payload: ForecastPayload, raw: dict, captured_at: datetime) -> str:
        if payload.siteId != self.config.siteId or self.config.providers.get(payload.provider) != payload.modelVersion:
            raise ValueError("Site/provider/model does not match experiment configuration")
        data = {**payload.model_dump(mode="json"), "capturedAt": utc(captured_at).isoformat()}
        run_id = digest({"forecast": data, "raw": raw})
        run = ForecastRun.model_validate({**data, "runId": run_id})
        with self.db:
            self.db.execute("INSERT OR IGNORE INTO forecasts VALUES (?, ?, ?)",
                            (run_id, run.model_dump_json(), canonical(raw)))
        return run_id

    def add_observations(self, items: list[Observation], source: str, kind: str, captured_at: datetime):
        expected_kind = "synthetic" if self.config.dataKind == "synthetic" else "measured"
        if source != self.config.actualSource or kind != expected_kind:
            raise ValueError("Observation source/kind does not match experiment; do not mix mock and measured data")
        if any(o.source is not None and o.source != source for o in items):
            raise ValueError("Telemetry source does not match the declared source")
        if source.lower() == "mock" and kind != "synthetic":
            raise ValueError("Mock inverter readings cannot be labelled measured")
        captured_at = utc(captured_at)
        if any(o.timestamp + timedelta(minutes=o.intervalMinutes) > captured_at for o in items):
            raise ValueError("Actual intervals must have ended before import")
        hourly_actuals(items)  # Validate duplicates/overlaps before constructing a keyed merge.
        with self.db:
            existing = {o.timestamp: o for o in self.observations()}
            existing.update({o.timestamp: o for o in items})
            hourly_actuals(list(existing.values()))
            batch = {"source": source, "kind": kind, "items": [o.model_dump(mode="json") for o in items]}
            batch_id = digest(batch)
            self.db.execute("INSERT OR IGNORE INTO observation_batches VALUES (?, ?, ?)",
                            (batch_id, captured_at.isoformat(), canonical(batch)))
            self.db.executemany("INSERT INTO observations VALUES (?, ?) ON CONFLICT(start) DO UPDATE SET payload=excluded.payload",
                                [(o.timestamp.isoformat(), o.model_dump_json()) for o in items])
        return batch_id

    def forecasts(self):
        return [ForecastRun.model_validate_json(row[0]) for row in self.db.execute("SELECT payload FROM forecasts ORDER BY id")]

    def observations(self):
        return [Observation.model_validate_json(row[0]) for row in self.db.execute("SELECT payload FROM observations ORDER BY start")]

    def fingerprint(self):
        return digest({"config": self.config.model_dump(mode="json"),
                       "forecasts": [r.model_dump(mode="json") for r in self.forecasts()],
                       "observations": [o.model_dump(mode="json") for o in self.observations()]})
