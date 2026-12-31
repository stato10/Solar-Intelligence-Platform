"""The public demo's API stand-in: real maths, sample data, no writes."""
import json
import sys
import unittest
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from demo.app import RECORDING, SITE_TIME_ZONE, app, in_force, shift_dates  # noqa: E402

import asyncio  # noqa: E402


def call(method: str, path: str, body: object = None):
    """One ASGI request, so the test needs no extra HTTP client."""
    sent: list[dict] = []
    raw = b"" if body is None else json.dumps(body).encode()

    async def receive():
        return {"type": "http.request", "body": raw, "more_body": False}

    async def send(message):
        sent.append(message)

    scope = {
        "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": method, "scheme": "http",
        "path": f"/api/v1{path}", "raw_path": path.encode(), "query_string": b"", "root_path": "",
        "headers": [(b"content-type", b"application/json")], "client": ("127.0.0.1", 1), "server": ("test", 80),
    }
    asyncio.run(app(scope, receive, send))
    payload = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    return sent[0]["status"], json.loads(payload)


SITE = RECORDING["responses"]["GET /sites"]["data"][0]["id"]
BATTERY = RECORDING["responses"]["GET /batteries"]["data"][0]["id"]
UPGRADE = {
    "systemSizeKw": 10, "annualProductionKwh": 16000, "annualConsumptionKwh": 12000, "selfConsumptionPercent": 40,
    "importRate": 0.6, "exportRate": 0.3, "shiftableKwh": 500, "batteryKwh": 10, "batteryEfficiencyPercent": 90,
    "batteryCyclesPercent": 80, "expansionKw": 3, "expansionSelfUsePercent": 30,
}


class DemoApiTest(unittest.TestCase):
    def test_dates_move_but_ids_and_numbers_do_not(self):
        value = {"id": "rec-2026-12-31", "at": "2026-12-31T10:00:00Z", "text": "due 2026-12-31.", "n": 20261231}
        self.assertEqual(shift_dates(value, 1), {
            "id": "rec-2026-12-31", "at": "2027-01-01T10:00:00Z", "text": "due 2027-01-01.", "n": 20261231})

    def test_the_dashboard_is_always_from_today_and_says_it_is_a_sample(self):
        status, body = call("GET", f"/dashboard/site/{SITE}")
        self.assertEqual(status, 200)
        self.assertEqual(body["data"]["generatedAt"][:10], datetime.now(SITE_TIME_ZONE).date().isoformat())
        self.assertEqual(set(body["data"]["providers"].values()), {"DEMO_SAMPLE"})

    def test_dates_of_laws_are_not_moved(self):
        _, body = call("GET", "/regulatory-rules")
        passport = next(r for r in body["data"] if r["code"] == "EU-BATTERY-PASSPORT-2027")
        self.assertEqual(passport["effectiveDate"][:10], "2027-02-18")

    def test_a_law_starts_on_its_date_not_on_the_recording_day(self):
        rule = {"status": "enacted", "effectiveDate": "2020-01-01T00:00:00.000Z", "expiresAt": None}
        self.assertEqual(in_force(rule), (True, "in_force"))
        self.assertEqual(in_force({**rule, "effectiveDate": "2999-01-01T00:00:00.000Z"}), (False, "not_yet_effective"))
        self.assertEqual(in_force({**rule, "expiresAt": "2021-01-01T00:00:00.000Z"}), (False, "expired"))
        self.assertEqual(in_force({**rule, "effectiveDate": None}), (False, "no_effective_date"))

    def test_no_rule_can_bind_the_sample_site(self):
        # demo/app.py relies on this when it answers binding: false.
        for rule in RECORDING["responses"]["GET /regulatory-rules"]["data"]:
            if rule["jurisdiction"] == "IL":
                self.assertIsNone(rule["effectiveDate"], rule["code"])

    def test_no_real_host_or_address_was_recorded(self):
        text = json.dumps(RECORDING)
        self.assertNotIn("127.0.0.1", text)
        self.assertNotIn("accessToken", text)
        self.assertEqual({r["data"]["email"] for k, r in RECORDING["responses"].items() if k.startswith("GET /notif")},
                         {"demo@example.test"})

    def test_writes_are_refused(self):
        for method, path in [("POST", "/auth/register"), ("POST", "/leads"), ("PATCH", f"/sites/{SITE}"),
                             ("DELETE", f"/batteries/{BATTERY}")]:
            status, body = call(method, path, {})
            self.assertEqual((status, body["success"]), (403, False), f"{method} {path}")
        self.assertEqual(call("GET", "/users")[0], 404)

    def test_the_upgrade_calculator_follows_the_input(self):
        def battery_value(rate):
            status, body = call("POST", "/upgrades/compare", {**UPGRADE, "importRate": rate})
            self.assertEqual(status, 200, body)
            return json.dumps(body["data"], sort_keys=True)
        self.assertNotEqual(battery_value(0.6), battery_value(0.9))
        self.assertEqual(call("POST", "/upgrades/compare", {**UPGRADE, "importRate": -1})[0], 400)

    def test_battery_roi_uses_the_engine(self):
        stream = {"id": "home", "kind": "self_consumption", "basis": "energy", "annualEnergyKwh": 1000, "valuePerKwh": 0.5}
        status, body = call("POST", f"/batteries/{BATTERY}/roi", {"upfrontCost": 1000, "revenueStreams": [stream]})
        self.assertEqual(status, 200, body)
        # 1000 kWh x 0.5 = 500 a year, so 1000 is paid back after 2 years.
        self.assertEqual(body["data"]["result"]["binding"]["financials"]["annualNetYear1"], 500)
        self.assertEqual(body["data"]["result"]["binding"]["financials"]["paybackYears"], 2)
        status, body = call("POST", f"/batteries/{BATTERY}/roi", {"revenueStreams": [{**stream, "valuePerKwh": None}]})
        self.assertEqual((status, body["message"]), (400, "Stream home: valuePerKwh is required for basis energy"))

    def test_a_proposed_premium_counts_only_in_the_scenario(self):
        stream = {"id": "p", "kind": "premium", "basis": "fixed", "annualFixed": 180, "regulatoryRuleCode": "IL-URBAN-PREMIUM-2026"}
        status, body = call("POST", f"/batteries/{BATTERY}/roi", {"revenueStreams": [stream]})
        self.assertEqual(status, 200, body)
        result = body["data"]["result"]
        self.assertEqual((result["binding"]["includedStreamIds"], result["scenario"]["includedStreamIds"]), ([], ["p"]))
        self.assertEqual((body["data"]["rules"][0]["binding"], body["data"]["rules"][0]["reason"]), (False, "not_enacted"))


if __name__ == "__main__":
    unittest.main()
