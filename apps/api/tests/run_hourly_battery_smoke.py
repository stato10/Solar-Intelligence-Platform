"""Real API validation and dispatch check; no external requests."""
import json
import os
from pathlib import Path
import urllib.error
import urllib.request

BASE = dict(csvText=(Path(__file__).resolve().parents[2] / "web/public/hourly-example.csv").read_text(),
            dataKind="synthetic", capacitiesKwh=[0, 5, 10], chargePowerKw=3,
            dischargePowerKw=3, reservePercent=20, efficiencyPercent=90,
            exportLimitKw=0, importRate=.6, exportRate=.2)


def request(payload):
    url = os.environ.get("API_BASE_URL", "http://127.0.0.1:3002/api/v1") + "/upgrades/hourly"
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as response: return response.status, json.load(response)
    except urllib.error.HTTPError as error: return error.code, json.load(error)


if __name__ == "__main__":
    status, body = request(BASE)
    assert status == 201, body
    result = body["data"]
    assert result["version"] == "hourly-battery-v1" and result["hours"] == 24
    assert result["candidates"][0]["periodSavings"] == 0
    assert result["candidates"][1]["periodSavings"] > 0
    assert result["dataQuality"]["completeHours"] == 24
    assert len(result["comparisonSteps"]) == 2
    assert all(c["exportKwh"] == 0 for c in result["candidates"])
    for change in [dict(csvText=BASE["csvText"].replace("pvKwh", "watts")),
                   dict(csvText=BASE["csvText"].replace(",0,1", ",,1", 1)),
                   dict(capacitiesKwh=[-1, 2, 3]), dict(dataKind="verified"),
                   dict(chargePowerKw="3"), dict(extraField=True)]:
        status, _ = request({**BASE, **change})
        assert status == 400, (change, status)
    print("Hourly battery HTTP smoke passed: 24-hour comparison and six invalid input cases.")
