"""Battery ROI with revenue stacking (ADR-0009).

Pure and deterministic. Money is in the caller's currency; no discounting
unless discountRatePercent is set.

Two results are computed from the same inputs:
- binding: only streams that do not depend on a non-binding regulatory rule
  (the API decides `binding` from rule status, effective date and threshold);
- scenario: every eligible stream, including pending rules.

Before a result reports any total, a double-counting check must pass:
- energy streams cannot commit more discharged energy per year than the
  battery can deliver (usable x SoH x cycles);
- power streams cannot commit more power in a time window than the battery has
  (an all-day commitment counts in every window);
- streams in the same mutual-exclusivity group cannot both count; the most
  valuable compatible set of streams is kept.
"""
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field, model_validator

router = APIRouter()

StreamKind = Literal[
    "self_consumption", "energy_arbitrage", "export_avoidance", "ancillary_service",
    "capacity_payment", "utility_contract", "backup_value", "premium", "feed_in_tariff",
]
Basis = Literal["energy", "power", "fixed"]
Window = Literal["all_day", "morning_peak", "midday", "evening_peak", "night"]
SPECIFIC_WINDOWS: tuple[Window, ...] = ("morning_peak", "midday", "evening_peak", "night")
BASIS_FIELDS = {
    "energy": ("annualEnergyKwh", "valuePerKwh"),
    "power": ("committedPowerKw", "valuePerKwYear"),
    "fixed": ("annualFixed",),
}
EPSILON = 1e-9


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class ServiceAvailability(_Strict):
    # Share of the year the battery is expected to deliver the service.
    expectedPercent: float = Field(ge=0, le=100)
    # Minimum the contract or market requires; below it the stream earns nothing.
    requiredPercent: float | None = Field(default=None, ge=0, le=100)


class RevenueStream(_Strict):
    id: str = Field(pattern=r"^[a-z0-9][a-z0-9_-]{0,39}$")
    kind: StreamKind
    basis: Basis
    annualEnergyKwh: float | None = Field(default=None, ge=0, le=100_000_000)
    valuePerKwh: float | None = Field(default=None, ge=0, le=1000)
    committedPowerKw: float | None = Field(default=None, gt=0, le=1_000_000)
    valuePerKwYear: float | None = Field(default=None, ge=0, le=1_000_000)
    annualFixed: float | None = Field(default=None, ge=0, le=1_000_000_000)
    window: Window = "all_day"
    # Power streams: expected hours of full-power dispatch per year. When set,
    # that energy counts toward the energy check, throughput and charges.
    expectedDispatchHoursPerYear: float | None = Field(default=None, ge=0, le=8760)
    serviceAvailability: ServiceAvailability | None = None
    # Decided by the caller from the stream's regulatory rule; True when none.
    binding: bool = True
    regulatoryRuleCode: str | None = Field(default=None, max_length=64)

    @model_validator(mode="after")
    def fields_match_basis(self):
        required = BASIS_FIELDS[self.basis]
        for basis, names in BASIS_FIELDS.items():
            for name in names:
                value = getattr(self, name)
                if name in required and value is None:
                    raise ValueError(f"Stream {self.id}: {name} is required for basis {self.basis}")
                if basis != self.basis and value is not None:
                    raise ValueError(f"Stream {self.id}: {name} does not apply to basis {self.basis}")
        if self.basis != "power" and self.window != "all_day":
            raise ValueError(f"Stream {self.id}: window only applies to power streams")
        if self.basis != "power" and self.expectedDispatchHoursPerYear is not None:
            raise ValueError(f"Stream {self.id}: expectedDispatchHoursPerYear only applies to power streams")
        return self


class NetworkCharges(_Strict):
    perKwhCharged: float = Field(default=0, ge=0, le=1000)
    perKwhDischarged: float = Field(default=0, ge=0, le=1000)
    fixedAnnual: float = Field(default=0, ge=0, le=1_000_000_000)
    # Share of charging energy drawn from the grid (the rest comes from on-site PV).
    gridChargingSharePercent: float = Field(default=0, ge=0, le=100)
    # Regulatory relief for energy used to charge storage (e.g. PH ERC rules).
    chargingEnergyExempt: bool = False


class BatteryLimits(_Strict):
    usableCapacityKwh: float = Field(gt=0, le=1_000_000)
    maxPowerKw: float = Field(gt=0, le=1_000_000)
    roundTripEfficiencyPercent: float = Field(gt=0, le=100)
    stateOfHealthPercent: float = Field(default=100, gt=0, le=100)
    annualDegradationPercent: float = Field(default=2, ge=0, le=20)
    maxCyclesPerYear: float = Field(default=365, gt=0, le=1000)
    warrantyThroughputMwh: float | None = Field(default=None, gt=0, le=1_000_000_000)
    throughputToDateMwh: float = Field(default=0, ge=0, le=1_000_000_000)


class BatteryRoiInput(_Strict):
    battery: BatteryLimits
    upfrontCost: float | None = Field(default=None, ge=0, le=1_000_000_000)
    connectionCapex: float = Field(default=0, ge=0, le=1_000_000_000)
    horizonYears: int = Field(default=10, ge=1, le=30)
    discountRatePercent: float = Field(default=0, ge=0, le=30)
    revenueStreams: list[RevenueStream] = Field(min_length=1, max_length=12)
    mutualExclusivity: list[list[str]] = Field(default_factory=list, max_length=12)
    networkCharges: NetworkCharges = Field(default_factory=NetworkCharges)

    @model_validator(mode="after")
    def references_are_valid(self):
        ids = [s.id for s in self.revenueStreams]
        if len(set(ids)) != len(ids):
            raise ValueError("Revenue stream ids must be unique")
        for group in self.mutualExclusivity:
            if len(group) < 2 or len(set(group)) != len(group):
                raise ValueError("Each mutual-exclusivity group needs at least two different stream ids")
            unknown = [g for g in group if g not in ids]
            if unknown:
                raise ValueError(f"Mutual-exclusivity group names unknown streams: {', '.join(unknown)}")
        return self


class StreamDecision(BaseModel):
    included: bool
    exclusionReason: str | None


class StreamResult(BaseModel):
    id: str
    kind: StreamKind
    basis: Basis
    binding: bool
    regulatoryRuleCode: str | None
    annualValueYear1: float
    bindingCase: StreamDecision
    scenarioCase: StreamDecision


class DoubleCountingCheck(BaseModel):
    passed: bool
    committedEnergyKwh: float
    deliverableEnergyKwh: float
    committedPowerKwByWindow: dict[str, float]
    maxPowerKw: float
    issues: list[str]
    # Power streams with no expected dispatch: their energy is not in the
    # energy check, throughput or network charges (an underestimate).
    energyNotCountedStreamIds: list[str]


class YearResult(BaseModel):
    year: int
    stateOfHealthPercent: float
    dischargedKwh: float
    revenue: float
    networkCharges: float
    net: float


class Financials(BaseModel):
    annualRevenueYear1: float
    annualNetworkChargesYear1: float
    annualNetYear1: float
    upfrontCost: float | None
    paybackYears: float | None
    horizonNet: float | None
    netPresentValue: float | None
    projectedThroughputMwh: float
    warrantyExceededInYear: int | None
    yearly: list[YearResult]


class CaseResult(BaseModel):
    includedStreamIds: list[str]
    doubleCountingCheck: DoubleCountingCheck
    # Null when the double-counting check fails: no total is reported then.
    financials: Financials | None


class BatteryRoiOutput(BaseModel):
    version: Literal["battery-roi-v1"] = "battery-roi-v1"
    streams: list[StreamResult]
    binding: CaseResult
    scenario: CaseResult


def _availability_factor(stream: RevenueStream) -> float:
    return 1.0 if stream.serviceAvailability is None else stream.serviceAvailability.expectedPercent / 100


def _year1_value(stream: RevenueStream) -> float:
    if stream.basis == "energy":
        base = stream.annualEnergyKwh * stream.valuePerKwh
    elif stream.basis == "power":
        base = stream.committedPowerKw * stream.valuePerKwYear
    else:
        base = stream.annualFixed
    return base * _availability_factor(stream)


def _resolve(streams: list[RevenueStream], groups: list[list[str]], values: dict[str, float],
             eligible: dict[str, str | None]) -> dict[str, str | None]:
    """Exclusion reason per stream (None = included).

    Picks the most valuable set of streams with no two from the same group,
    over all groups at once (at most 12 streams, so 4096 subsets). Ties keep
    more streams, then streams listed earlier, so the result is deterministic
    and independent of the order of the groups.
    """
    reasons = dict(eligible)
    order = [s.id for s in streams if reasons[s.id] is None and any(s.id in g for g in groups)]
    conflicts = {i: {j for g in groups if i in g for j in g if j != i and j in order} for i in order}
    best_key, best = None, set()
    for mask in range(1 << len(order)):
        chosen = {order[k] for k in range(len(order)) if mask >> k & 1}
        if any(conflicts[i] & chosen for i in chosen):
            continue
        key = (round(sum(values[i] for i in chosen), 9), len(chosen),
               tuple(i in chosen for i in order))
        if best_key is None or key > best_key:
            best_key, best = key, chosen
    for stream_id in order:
        if stream_id not in best:
            winner = next(i for i in order if i in best and i in conflicts[stream_id])
            reasons[stream_id] = f"mutually_exclusive_with:{winner}"
    return reasons


def _dispatch_kwh(stream: RevenueStream) -> float:
    """Estimated energy a power stream discharges per year."""
    if stream.basis != "power" or stream.expectedDispatchHoursPerYear is None:
        return 0.0
    return stream.committedPowerKw * stream.expectedDispatchHoursPerYear * _availability_factor(stream)


def _committed_energy(included: list[RevenueStream]) -> float:
    return sum(s.annualEnergyKwh for s in included if s.basis == "energy") + sum(_dispatch_kwh(s) for s in included)


def _check(p: BatteryRoiInput, included: list[RevenueStream]) -> DoubleCountingCheck:
    battery = p.battery
    committed = _committed_energy(included)
    deliverable = battery.usableCapacityKwh * battery.stateOfHealthPercent / 100 * battery.maxCyclesPerYear
    issues = []
    if committed > deliverable + EPSILON:
        issues.append("energy_overcommitted")
    power = [s for s in included if s.basis == "power"]
    all_day = sum(s.committedPowerKw for s in power if s.window == "all_day")
    by_window = {"all_day": round(all_day, 3)}
    for window in SPECIFIC_WINDOWS:
        in_window = [s for s in power if s.window == window]
        if in_window:
            by_window[window] = round(all_day + sum(s.committedPowerKw for s in in_window), 3)
    for window, load in by_window.items():
        if load > battery.maxPowerKw + EPSILON:
            issues.append(f"power_overcommitted:{window}")
    return DoubleCountingCheck(
        passed=not issues, committedEnergyKwh=round(committed, 3),
        deliverableEnergyKwh=round(deliverable, 3), committedPowerKwByWindow=by_window,
        maxPowerKw=battery.maxPowerKw, issues=issues,
        energyNotCountedStreamIds=[s.id for s in included if s.basis == "power" and s.expectedDispatchHoursPerYear is None],
    )


def _financials(p: BatteryRoiInput, included: list[RevenueStream], values: dict[str, float]) -> Financials:
    battery, charges = p.battery, p.networkCharges
    efficiency = battery.roundTripEfficiencyPercent / 100
    committed = _committed_energy(included)
    energy_value = sum(values[s.id] for s in included if s.basis == "energy")
    other_value = sum(values[s.id] for s in included if s.basis != "energy")
    grid_share = 0.0 if charges.chargingEnergyExempt else charges.gridChargingSharePercent / 100

    yearly, throughput = [], battery.throughputToDateMwh
    warranty_year = None
    for year in range(p.horizonYears):
        soh = battery.stateOfHealthPercent * (1 - battery.annualDegradationPercent / 100) ** year
        deliverable = battery.usableCapacityKwh * soh / 100 * battery.maxCyclesPerYear
        # A degraded battery delivers less of the committed energy, never more.
        factor = min(1.0, deliverable / committed) if committed > 0 else 1.0
        discharged = committed * factor
        revenue = energy_value * factor + other_value
        network = (discharged / efficiency * grid_share * charges.perKwhCharged
                   + discharged * charges.perKwhDischarged + charges.fixedAnnual)
        throughput += discharged / 1000
        if warranty_year is None and battery.warrantyThroughputMwh is not None and throughput > battery.warrantyThroughputMwh + EPSILON:
            warranty_year = year + 1
        yearly.append(YearResult(
            year=year + 1, stateOfHealthPercent=round(soh, 3), dischargedKwh=round(discharged, 3),
            revenue=round(revenue, 2), networkCharges=round(network, 2), net=round(revenue - network, 2),
        ))

    upfront = None if p.upfrontCost is None else round(p.upfrontCost + p.connectionCapex, 2)
    payback = horizon_net = npv = None
    if upfront is not None:
        cumulative = 0.0
        for item in yearly:
            if item.net > 0 and cumulative + item.net >= upfront:
                payback = round(item.year - 1 + (upfront - cumulative) / item.net, 1)
                break
            cumulative += item.net
        horizon_net = round(sum(y.net for y in yearly) - upfront, 2)
        rate = p.discountRatePercent / 100
        npv = round(sum(y.net / (1 + rate) ** y.year for y in yearly) - upfront, 2)
    first = yearly[0]
    return Financials(
        annualRevenueYear1=first.revenue, annualNetworkChargesYear1=first.networkCharges,
        annualNetYear1=first.net, upfrontCost=upfront, paybackYears=payback, horizonNet=horizon_net,
        netPresentValue=npv, projectedThroughputMwh=round(throughput, 3),
        warrantyExceededInYear=warranty_year, yearly=yearly,
    )


def _case(p: BatteryRoiInput, reasons: dict[str, str | None], values: dict[str, float]) -> CaseResult:
    included = [s for s in p.revenueStreams if reasons[s.id] is None]
    check = _check(p, included)
    return CaseResult(
        includedStreamIds=[s.id for s in included], doubleCountingCheck=check,
        financials=_financials(p, included, values) if check.passed else None,
    )


def calculate_battery_roi(p: BatteryRoiInput) -> BatteryRoiOutput:
    values = {s.id: _year1_value(s) for s in p.revenueStreams}
    eligible: dict[str, str | None] = {}
    for s in p.revenueStreams:
        a = s.serviceAvailability
        below = a is not None and a.requiredPercent is not None and a.expectedPercent < a.requiredPercent
        eligible[s.id] = "availability_below_requirement" if below else None
    scenario = _resolve(p.revenueStreams, p.mutualExclusivity, values, eligible)
    binding_eligible = dict(eligible)
    for s in p.revenueStreams:
        if not s.binding and binding_eligible[s.id] is None:
            binding_eligible[s.id] = "non_binding_rule"
    binding = _resolve(p.revenueStreams, p.mutualExclusivity, values, binding_eligible)
    streams = [
        StreamResult(
            id=s.id, kind=s.kind, basis=s.basis, binding=s.binding, regulatoryRuleCode=s.regulatoryRuleCode,
            annualValueYear1=round(values[s.id], 2),
            bindingCase=StreamDecision(included=binding[s.id] is None, exclusionReason=binding[s.id]),
            scenarioCase=StreamDecision(included=scenario[s.id] is None, exclusionReason=scenario[s.id]),
        )
        for s in p.revenueStreams
    ]
    return BatteryRoiOutput(streams=streams, binding=_case(p, binding, values), scenario=_case(p, scenario, values))


@router.post("/battery/roi/v1", response_model=BatteryRoiOutput)
def battery_roi(payload: BatteryRoiInput):
    return calculate_battery_roi(payload)
