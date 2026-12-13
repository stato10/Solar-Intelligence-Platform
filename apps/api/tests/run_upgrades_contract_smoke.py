"""Exercise the real NestJS validation boundary and Python comparison route."""
import json
import os
import urllib.error
import urllib.request

API_URL = os.environ.get("API_BASE_URL", "http://localhost:3002/api/v1") + "/upgrades/compare"
BASE = dict(
    systemSizeKw=8, annualProductionKwh=12000, annualConsumptionKwh=10000,
    selfConsumptionPercent=40, importRate=0.64, exportRate=0.20,
    shiftableKwh=1500, batteryKwh=10, batteryEfficiencyPercent=90,
    batteryCyclesPercent=80, expansionKw=3, expansionSelfUsePercent=35,
    optimizationCost=1200, batteryCost=26000, expansionCost=14000,
)


def request(payload):
    req = urllib.request.Request(API_URL, data=json.dumps(payload).encode(),
                                 headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        return error.code, json.load(error)


def main():
    status, result = request(BASE)
    assert status == 201 and result["success"] is True, (status, result)
    data = result["data"]
    assert data["version"] == "upgrade-v2"
    assert data["bestFinancialScenario"] == "optimize"
    assert [s["annualBenefit"] for s in data["scenarios"]] == [660, 1097.92, 1593]
    assert data["annualSolarValue"] == 4512
    for changes in [dict(systemSizeKw=0), dict(batteryEfficiencyPercent=0),
                    dict(annualConsumptionKwh=1), dict(batteryCost=-1),
                    dict(systemSizeKw="8"), dict(unknownField=True), dict(batteryReservePercent=None),
                    dict(batteryReservePercent=101), dict(annualExportCapKwh=-1)]:
        status, _ = request({**BASE, **changes})
        assert status == 400, (changes, status)
    status, no_costs = request({k: v for k, v in BASE.items() if not k.endswith("Cost")})
    assert status == 201
    assert all(s["upfrontCost"] is None and s["paybackYears"] is None
               for s in no_costs["data"]["scenarios"])
    status, negative = request({**BASE, "exportRate": 0.70})
    assert status == 201
    assert negative["data"]["scenarios"][1]["annualBenefit"] < 0
    status, capped = request({**BASE, "annualExportCapKwh": 0, "batteryReservePercent": 100, "smallerBatteryCost": 1000})
    assert status == 201, capped
    assert capped["data"]["annualCurtailedKwh"] == 7200
    assert all(c["result"]["annualBenefit"] == 0 for c in capped["data"]["batteryCandidates"])
    assert capped["data"]["bestQuotedBatteryKwh"] is None
    print("Upgrade HTTP contract smoke passed: v2 baseline, 9 invalid payloads, missing costs, negative spread, zero export and full reserve.")


if __name__ == "__main__":
    main()
