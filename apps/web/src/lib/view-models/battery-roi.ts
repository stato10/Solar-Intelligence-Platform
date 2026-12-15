import type {
  BatteryRoiRequest,
  BatteryRoiResponse,
  BindingReason,
  RevenueStreamRequest,
  RoiCase,
  StreamKind,
} from "@/lib/contracts/batteries";

/**
 * Battery ROI calculator: owner-friendly stream templates -> API request, and
 * the API result -> what the page shows (ADR-0009). Pure.
 */

export type StreamTemplateId = "self_consumption" | "time_of_use" | "urban_premium" | "grid_service";

export interface StreamDraft {
  key: string;
  template: StreamTemplateId;
  /** kWh per year for energy streams, kW committed for the grid service. */
  amount: string;
  /** Value per kWh, or per kW per year for the grid service. */
  rate: string;
}

export interface RoiDraft {
  upfrontCost: string;
  horizonYears: string;
  discountRatePercent: string;
  streams: StreamDraft[];
}

export interface StreamTemplate {
  id: StreamTemplateId;
  title: string;
  description: string;
  kind: StreamKind;
  basis: "energy" | "power";
  amountLabel: string;
  rateLabel: string;
  ruleCode?: string;
  /**
   * Paid on solar production, not on energy the battery discharges: sent as a
   * fixed yearly amount so the double-counting check does not charge it to
   * the battery's capacity.
   */
  paidOnProduction?: true;
}

export const STREAM_TEMPLATES: Record<StreamTemplateId, StreamTemplate> = {
  self_consumption: {
    id: "self_consumption",
    title: "Use your own solar at night",
    description: "Store midday surplus instead of exporting it, and use it in the evening.",
    kind: "self_consumption",
    basis: "energy",
    amountLabel: "kWh shifted per year",
    rateLabel: "Saving per kWh (import price minus export price)",
  },
  time_of_use: {
    id: "time_of_use",
    title: "Charge cheap, use at peak",
    description: "Charge when power is cheap and discharge at the evening peak.",
    kind: "energy_arbitrage",
    basis: "energy",
    amountLabel: "kWh moved per year",
    rateLabel: "Price spread per kWh",
  },
  urban_premium: {
    id: "urban_premium",
    title: "Israeli urban premium",
    description: "Extra payment per kWh for urban solar with storage. Still a proposal: it only counts in the scenario until it is enacted.",
    kind: "premium",
    basis: "energy",
    amountLabel: "kWh your panels produce per year that earn the premium",
    rateLabel: "Premium per kWh",
    ruleCode: "IL-URBAN-PREMIUM-2026",
    paidOnProduction: true,
  },
  grid_service: {
    id: "grid_service",
    title: "Grid support service",
    description: "Keep power available for the grid operator at the evening peak, paid per kW per year.",
    kind: "ancillary_service",
    basis: "power",
    amountLabel: "kW committed",
    rateLabel: "Payment per kW per year",
  },
};

export function defaultRoiDraft(prefill: { importRate?: number | null; exportRate?: number | null; usableKwh: number }): RoiDraft {
  const spread =
    prefill.importRate != null && prefill.exportRate != null ? Math.max(0, prefill.importRate - prefill.exportRate) : 0.3;
  // About one full cycle a day, 300 days a year, of the usable capacity.
  const shifted = Math.round(prefill.usableKwh * 300);
  return {
    upfrontCost: "",
    horizonYears: "10",
    discountRatePercent: "4",
    streams: [{ key: "s1", template: "self_consumption", amount: String(shifted), rate: spread.toFixed(2) }],
  };
}

export function newStreamDraft(template: StreamTemplateId, key: string): StreamDraft {
  const defaults: Record<StreamTemplateId, [string, string]> = {
    self_consumption: ["3000", "0.30"],
    time_of_use: ["1500", "0.20"],
    urban_premium: ["3000", "0.06"],
    grid_service: ["3", "150"],
  };
  const [amount, rate] = defaults[template];
  return { key, template, amount, rate };
}

export interface ParsedRoiDraft {
  request: BatteryRoiRequest | null;
  errors: string[];
}

const positive = (raw: string, max: number, min = 0) => {
  const value = Number(raw.trim());
  return raw.trim() !== "" && Number.isFinite(value) && value >= min && value <= max ? value : null;
};

export function parseRoiDraft(draft: RoiDraft): ParsedRoiDraft {
  const errors: string[] = [];
  if (draft.streams.length === 0) errors.push("Add at least one way the battery earns or saves.");
  if (draft.streams.length > 12) errors.push("At most 12 income lines.");
  const streams: RevenueStreamRequest[] = draft.streams.map((stream, index) => {
    const template = STREAM_TEMPLATES[stream.template];
    // A committed power must be at least 0.001 kW (API bound); energy may be 0.
    const amount = template.basis === "power" ? positive(stream.amount, 1_000_000, 0.001) : positive(stream.amount, 100_000_000);
    const rate = positive(stream.rate, template.basis === "power" ? 1_000_000 : 1000);
    if (amount === null || rate === null) errors.push(`Line ${index + 1} (${template.title}): enter both numbers.`);
    const id = `${stream.template.replace(/_/g, "-")}-${index + 1}`;
    const base: RevenueStreamRequest = { id, kind: template.kind, basis: template.basis };
    if (template.ruleCode) base.regulatoryRuleCode = template.ruleCode;
    if (template.basis === "power") {
      return { ...base, committedPowerKw: amount ?? 0.001, valuePerKwYear: rate ?? 0, window: "evening_peak", expectedDispatchHoursPerYear: 100 };
    }
    if (template.paidOnProduction) {
      return { ...base, basis: "fixed", annualFixed: Math.round((amount ?? 0) * (rate ?? 0) * 100) / 100 };
    }
    return { ...base, annualEnergyKwh: amount ?? 0, valuePerKwh: rate ?? 0 };
  });
  const horizon = Number(draft.horizonYears);
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 30) errors.push("Years to compare: a whole number from 1 to 30.");
  const discount = positive(draft.discountRatePercent || "0", 30);
  if (discount === null) errors.push("Discount rate: a number from 0 to 30.");
  const cost = draft.upfrontCost.trim() === "" ? undefined : positive(draft.upfrontCost, 1_000_000_000);
  if (cost === null) errors.push("Battery price: a positive number, or leave it empty.");
  if (errors.length > 0) return { request: null, errors };
  return {
    request: {
      revenueStreams: streams,
      horizonYears: horizon,
      discountRatePercent: discount ?? 0,
      ...(cost !== undefined && cost !== null ? { upfrontCost: cost } : {}),
    },
    errors: [],
  };
}

const BINDING_REASONS: Record<BindingReason, string> = {
  in_force: "In force here",
  not_enacted: "Not enacted yet",
  no_effective_date: "No start date yet",
  not_yet_effective: "Starts later",
  expired: "Expired",
  not_applicable: "Does not apply to this system",
  applicability_unknown: "Can't tell if it applies (system details missing)",
  other_jurisdiction: "Another country's rule",
  jurisdiction_unknown: "Site country unknown",
};

export function bindingReasonText(reason: BindingReason): string {
  return BINDING_REASONS[reason] ?? reason;
}

/** Owner wording for why a stream is left out of a case. */
export function exclusionText(reason: string | null): string | null {
  if (reason === null) return null;
  if (reason === "non_binding_rule") return "Depends on a rule that does not bind yet";
  if (reason === "availability_below_requirement") return "Availability below what the service requires";
  if (reason.startsWith("mutually_exclusive_with:")) return `Can't be combined with ${reason.slice("mutually_exclusive_with:".length)}`;
  return reason.replace(/_/g, " ");
}

export interface RoiCaseView {
  available: boolean;
  /** Shown instead of numbers when the double-counting check failed. */
  issues: string[];
  annualNet: number | null;
  paybackYears: number | null;
  netPresentValue: number | null;
  horizonNet: number | null;
  warrantyExceededInYear: number | null;
}

const WINDOW_LABELS: Record<string, string> = {
  all_day: "all day",
  morning_peak: "the morning peak",
  midday: "midday",
  evening_peak: "the evening peak",
  night: "night",
};

/** Owner wording for a double-counting issue code from the engine. */
export function issueText(code: string): string {
  if (code === "energy_overcommitted") {
    return "Together the lines need more energy from the battery in a year than it can deliver. Lower the kWh of a line.";
  }
  if (code.startsWith("power_overcommitted:")) {
    const window = code.slice("power_overcommitted:".length);
    return `More power is promised at ${WINDOW_LABELS[window] ?? window.replace(/_/g, " ")} than the battery can give.`;
  }
  return code.replace(/_/g, " ");
}

function caseView(c: RoiCase): RoiCaseView {
  const f = c.financials;
  return {
    available: c.doubleCountingCheck.passed && f !== null,
    issues: c.doubleCountingCheck.issues.map(issueText),
    annualNet: f?.annualNetYear1 ?? null,
    paybackYears: f?.paybackYears ?? null,
    netPresentValue: f?.netPresentValue ?? null,
    horizonNet: f?.horizonNet ?? null,
    warrantyExceededInYear: f?.warrantyExceededInYear ?? null,
  };
}

/** One income line: counted as certain, only if a pending rule passes, or not at all. */
export interface StreamRowView {
  id: string;
  title: string;
  annualValue: number;
  status: "certain" | "if_approved" | "not_counted";
  /** One short sentence, only when the status needs a reason. */
  reason: string | null;
}

export interface RoiResultView {
  binding: RoiCaseView;
  scenario: RoiCaseView;
  /** True when pending rules make the scenario differ from the binding case. */
  differs: boolean;
  streams: StreamRowView[];
  rules: { code: string; status: string; effect: string; binding: boolean; sourceUrl: string }[];
  /** Battery values the calculation had to assume (no stored value). */
  assumed: string[];
  countryUnknown: boolean;
}

const INPUT_LABELS: Record<string, string> = {
  usableCapacityKwh: "usable capacity",
  maxPowerKw: "power",
  roundTripEfficiencyPercent: "round-trip efficiency",
  stateOfHealthPercent: "state of health",
  annualDegradationPercent: "yearly degradation",
  maxCyclesPerYear: "cycles per year",
  warrantyThroughputMwh: "warranty throughput",
  throughputToDateMwh: "energy already cycled",
};

const titleOf = (id: string) => {
  const template = Object.values(STREAM_TEMPLATES).find((t) => id.startsWith(t.id.replace(/_/g, "-")));
  return template?.title ?? id;
};

export function roiResultView(response: BatteryRoiResponse): RoiResultView {
  const { result } = response;
  const binding = caseView(result.binding);
  const scenario = caseView(result.scenario);
  const ruleReason = new Map(response.rules.map((rule) => [rule.code, rule.reason]));
  const streams: StreamRowView[] = result.streams.map((s) => {
    const row = { id: s.id, title: titleOf(s.id), annualValue: s.annualValueYear1 };
    if (s.bindingCase.included) return { ...row, status: "certain", reason: null };
    if (s.scenarioCase.included) {
      const reason = s.regulatoryRuleCode ? ruleReason.get(s.regulatoryRuleCode) : undefined;
      return { ...row, status: "if_approved", reason: reason ? `The rule is not in force: ${bindingReasonText(reason).toLowerCase()}.` : null };
    }
    return { ...row, status: "not_counted", reason: exclusionText(s.scenarioCase.exclusionReason ?? s.bindingCase.exclusionReason) };
  });
  return {
    binding,
    scenario,
    differs:
      result.binding.includedStreamIds.length !== result.scenario.includedStreamIds.length ||
      binding.annualNet !== scenario.annualNet,
    streams,
    rules: response.rules.map((r) => ({
      code: r.code,
      status: r.status.replace(/_/g, " "),
      effect: bindingReasonText(r.reason),
      binding: r.binding,
      sourceUrl: r.sourceUrl,
    })),
    assumed: Object.entries(response.inputs)
      .filter(([, traced]) => traced.provenance.reliability === "assumed" || traced.provenance.source === "system_default")
      .map(([key]) => INPUT_LABELS[key] ?? key),
    countryUnknown: response.asset.country === null,
  };
}
