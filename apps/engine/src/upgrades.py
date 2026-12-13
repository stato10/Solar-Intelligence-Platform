"""Stateless what-if comparisons. All money is in the caller's stated currency."""
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field, model_validator

router = APIRouter()


class UpgradeInput(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    systemSizeKw: float = Field(gt=0, le=1000)
    annualProductionKwh: float = Field(ge=0, le=2_000_000)
    annualConsumptionKwh: float = Field(ge=0, le=2_000_000)
    selfConsumptionPercent: float = Field(ge=0, le=100)
    importRate: float = Field(ge=0, le=1000)
    exportRate: float = Field(ge=0, le=1000)
    shiftableKwh: float = Field(ge=0, le=2_000_000)
    batteryKwh: float = Field(ge=0, le=1000)
    batteryEfficiencyPercent: float = Field(gt=0, le=100)
    batteryCyclesPercent: float = Field(ge=0, le=100)
    expansionKw: float = Field(ge=0, le=1000)
    expansionSelfUsePercent: float = Field(ge=0, le=100)
    optimizationCost: float | None = Field(default=None, ge=0, le=1_000_000_000)
    batteryCost: float | None = Field(default=None, ge=0, le=1_000_000_000)
    expansionCost: float | None = Field(default=None, ge=0, le=1_000_000_000)
    batteryReservePercent: float = Field(default=0, ge=0, le=100)
    batteryDegradationPercent: float = Field(default=0, ge=0, le=20)
    annualExportCapKwh: float | None = Field(default=None, ge=0, le=2_000_000)
    smallerBatteryKwh: float = Field(default=5, gt=0, le=1000)
    smallerBatteryCost: float | None = Field(default=None, ge=0, le=1_000_000_000)
    largerBatteryKwh: float = Field(default=15, gt=0, le=1000)
    largerBatteryCost: float | None = Field(default=None, ge=0, le=1_000_000_000)

    @model_validator(mode="after")
    def energy_balance(self):
        if self.annualProductionKwh * self.selfConsumptionPercent / 100 > self.annualConsumptionKwh + 0.001:
            raise ValueError("Solar used at home cannot exceed total home consumption. Check self-consumption or annual consumption.")
        return self


class UpgradeScenario(BaseModel):
    id: Literal["optimize", "battery", "expand"]
    annualBenefit: float
    upfrontCost: float | None
    paybackYears: float | None
    tenYearNet: float | None
    additionalSelfUseKwh: float
    additionalGenerationKwh: float
    forgoneExportKwh: float
    status: Literal["positive", "no-benefit", "needs-quote"]


class BatteryCandidate(BaseModel):
    capacityKwh: float
    cyclingCapacityKwh: float
    result: UpgradeScenario


class UpgradeComparison(BaseModel):
    version: Literal["upgrade-v2"] = "upgrade-v2"
    annualSolarValue: float
    annualGridImportKwh: float
    annualExportKwh: float
    scenarios: list[UpgradeScenario]
    bestFinancialScenario: Literal["keep", "optimize", "battery", "expand"]
    annualCurtailedKwh: float
    batteryCandidates: list[BatteryCandidate]
    bestQuotedBatteryKwh: float | None


def compare_upgrades(p: UpgradeInput) -> UpgradeComparison:
    own_use = p.annualProductionKwh * p.selfConsumptionPercent / 100
    surplus = max(0, p.annualProductionKwh - own_use)
    cap = p.annualExportCapKwh if p.annualExportCapKwh is not None else float("inf")
    exports = min(surplus, cap)
    grid = max(0, p.annualConsumptionKwh - own_use)
    shifted = min(surplus, grid, p.shiftableKwh)
    efficiency = p.batteryEfficiencyPercent / 100
    extra = p.annualProductionKwh / p.systemSizeKw * p.expansionKw
    extra_used = min(grid, extra * p.expansionSelfUsePercent / 100)

    def scenario(id, benefit, cost, self_use, generation=0, forgone=0, benefits=None):
        # Preserve negative returns; do not hide an unfavorable tariff spread.
        benefit = round(benefit, 2)
        return UpgradeScenario(
            id=id, annualBenefit=benefit, upfrontCost=cost,
            paybackYears=round(cost / benefit, 1) if cost is not None and benefit > 0 else None,
            tenYearNet=round(sum(benefits) - cost, 2) if benefits is not None and cost is not None else round(benefit * 10 - cost, 2) if cost is not None else None,
            additionalSelfUseKwh=round(self_use, 2),
            additionalGenerationKwh=round(generation, 2),
            forgoneExportKwh=round(forgone, 2),
            status="no-benefit" if benefit <= 0 else "needs-quote" if cost is None else "positive",
        )

    def battery(capacity, cost):
        cycling = capacity * (1 - p.batteryReservePercent / 100)
        benefits = []
        for year in range(10):
            charged = min(surplus, grid / efficiency, cycling * (1 - p.batteryDegradationPercent / 100) ** year * 365 * p.batteryCyclesPercent / 100)
            discharged = charged * efficiency
            forgone = exports - min(surplus - charged, cap)
            benefits.append(discharged * p.importRate - forgone * p.exportRate)
            if year == 0:
                first = (discharged, forgone)
        result = scenario("battery", benefits[0], cost, first[0], forgone=first[1], benefits=benefits)
        # Cumulative recovery reflects declining capacity; null if not recovered in 10 years.
        if cost is not None:
            cumulative = 0
            result.paybackYears = None
            for year, value in enumerate(benefits):
                if value > 0 and cumulative + value >= cost:
                    result.paybackYears = round(year + (cost - cumulative) / value, 1)
                    break
                cumulative += value
        return BatteryCandidate(capacityKwh=capacity, cyclingCapacityKwh=round(cycling, 3), result=result)

    candidates = [battery(p.smallerBatteryKwh, p.smallerBatteryCost), battery(p.batteryKwh, p.batteryCost), battery(p.largerBatteryKwh, p.largerBatteryCost)]
    eligible = [c for c in candidates if c.result.tenYearNet is not None and c.result.tenYearNet > 0]
    best_battery = max(eligible, key=lambda c: (c.result.tenYearNet, -c.capacityKwh)) if eligible else None
    shifted_exports = exports - min(surplus - shifted, cap)
    scenarios = [
        scenario("optimize", shifted * p.importRate - shifted_exports * p.exportRate, p.optimizationCost, shifted, forgone=shifted_exports),
        candidates[1].result,
        scenario("expand", extra_used * p.importRate + (min(surplus + extra - extra_used, cap) - exports) * p.exportRate, p.expansionCost, extra_used, extra),
    ]
    # Keeping the installed system is the zero-cost, zero-incremental-value baseline.
    best_id = "keep"
    best_net = 0
    for item in scenarios:
        if item.tenYearNet is not None and item.tenYearNet > best_net:
            best_id, best_net = item.id, item.tenYearNet
    return UpgradeComparison(
        annualSolarValue=round(own_use * p.importRate + exports * p.exportRate, 2),
        annualGridImportKwh=round(grid, 2), annualExportKwh=round(exports, 2),
        scenarios=scenarios, bestFinancialScenario=best_id,
        annualCurtailedKwh=round(surplus - exports, 2), batteryCandidates=candidates,
        bestQuotedBatteryKwh=best_battery.capacityKwh if best_battery else None,
    )


@router.post("/upgrades/compare", response_model=UpgradeComparison)
def compare(payload: UpgradeInput):
    return compare_upgrades(payload)
