"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, BatteryCharging, Check, CheckCheck, ChevronDown, Download, FileCheck2, Layers3, LoaderCircle, RotateCcw, Save, SlidersHorizontal, SunMedium, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCurrency } from "@/hooks/use-currency";
import { formatCurrency } from "@/lib/utils/formatters";
import { track } from "@/lib/analytics/client";
import type { UpgradeComparison, UpgradeId } from "@/lib/contracts/upgrades";
import { ALL_UPGRADE_FIELDS, BASE_FIELDS, SCENARIO_FIELDS, UPGRADE_OPTIONS, exampleDraft, parseUpgradeDraft, type UpgradeDraft, type UpgradeField } from "@/lib/view-models/upgrades";
import { compareUpgradeDraft } from "../actions";

const ICONS = { optimize: Zap, battery: BatteryCharging, expand: Layers3 };

export function UpgradePlanner({ prefill: savedPrefill, prefillCurrency, storageScope, prefillWarning }: {
  prefill: Partial<UpgradeDraft>; prefillCurrency: string | null; storageScope: string; prefillWarning: boolean;
}) {
  const { currency, locale } = useCurrency();
  // Saved tariff rates are only meaningful in the currency they were saved in.
  const prefill = prefillCurrency === currency ? savedPrefill : withoutRates(savedPrefill);
  const initial = () => ({ ...exampleDraft(currency), ...prefill });
  const [draft, setDraft] = useState<UpgradeDraft>(initial);
  const [result, setResult] = useState<UpgradeComparison | null>(null);
  const [submitted, setSubmitted] = useState<UpgradeDraft | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [briefText, setBriefText] = useState("");
  const [selected, setSelected] = useState<UpgradeId>("optimize");
  const resultsRef = useRef<HTMLElement>(null);
  const money = (n: number) => formatCurrency(n, { currency, locale, decimals: 0 });
  const number = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(n);
  const storageKey = `sip.upgrade-draft.v1.${storageScope}.${currency}`;
  const knownFields = Object.keys(prefill).length;

  function invalidate() { setResult(null); setSubmitted(null); setError(""); setNotice(""); setBriefText(""); }

  async function compare(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const parsed = parseUpgradeDraft(draft);
    if (parsed.error) { setError(parsed.error); return; }
    setPending(true); setError(""); setNotice(""); setResult(null);
    try {
      const response = await compareUpgradeDraft(draft);
      if (response.error || !response.data) { setError(response.error ?? "Unable to compare. Please retry."); return; }
      setResult(response.data); setSubmitted({ ...draft });
      setSelected(response.data.bestFinancialScenario === "keep" ? "optimize" : response.data.bestFinancialScenario);
      track("upgrade_comparison_completed", { version: response.data.version }, { surface: "upgrade-studio" });
      requestAnimationFrame(() => resultsRef.current?.focus());
    } catch {
      setError("The comparison could not finish. Your inputs are still here. Please retry.");
    } finally { setPending(false); }
  }

  function saveDraft() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ version: 1, draft }));
      setNotice("Draft saved on this device. Use Restore draft to return to it.");
    } catch { setNotice("This browser could not save your draft. You can still compare and download a brief."); }
  }

  function restoreDraft() {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) { setNotice("No draft saved for this system and currency on this device yet."); return; }
      const saved: unknown = JSON.parse(raw);
      if (!saved || typeof saved !== "object" || !("version" in saved) || saved.version !== 1 || !("draft" in saved) || !saved.draft || typeof saved.draft !== "object") throw new Error("Invalid draft");
      const value = saved.draft as Record<string, unknown>;
      const next = initial();
      for (const { key } of ALL_UPGRADE_FIELDS) {
        if (value[key] === undefined && ["annualExportCapKwh", "batteryReservePercent", "batteryDegradationPercent", "smallerBatteryKwh", "smallerBatteryCost", "largerBatteryKwh", "largerBatteryCost"].includes(key)) continue;
        if (typeof value[key] !== "string" || value[key].length > 32) throw new Error("Invalid draft");
        next[key] = value[key];
      }
      invalidate(); setDraft(next); setNotice("Draft restored. Review the assumptions and compare again.");
    } catch { setNotice("The saved draft could not be read. Your current inputs have been kept."); }
  }

  function downloadBrief() {
    if (!result || !submitted) return;
    const lines = [
      "# Solar Intelligence — upgrade comparison", "", `Created: ${new Date().toISOString()}`, `Currency: ${currency}`, "Model: upgrade-v2 · 10-year undiscounted comparison", "",
      "Planning estimate from the inputs below. Example inputs may still be present. This is not a quote, measured performance, or a compatibility assessment.", "",
      "## Assumptions", ...ALL_UPGRADE_FIELDS.map(f => `- ${f.label}: ${submitted[f.key] || "Not provided"} ${f.unit === "currency" ? currency : f.unit}`), "",
      "## Keep current system", `Current annual solar value: ${money(result.annualSolarValue)}. Incremental cost and benefit: 0.`, "",
      ...result.scenarios.flatMap(s => [`## ${UPGRADE_OPTIONS[s.id].title}`, `- Additional annual value: ${money(s.annualBenefit)}`, `- Upfront cost: ${s.upfrontCost === null ? "Quote needed" : money(s.upfrontCost)}`, `- ${s.id === "battery" ? "Recovery within 10 years" : "Simple payback"}: ${s.paybackYears === null ? "Not established" : `${s.paybackYears} years`}`, `- Ten-year net value: ${s.tenYearNet === null ? "Quote needed" : money(s.tenYearNet)}`, `- Additional solar used at home: ${s.additionalSelfUseKwh} kWh/year`, `- Additional generation: ${s.additionalGenerationKwh} kWh/year`, `- Forgone exports: ${s.forgoneExportKwh} kWh/year`, ""]),
      `## Selected for investigation: ${UPGRADE_OPTIONS[selected].title}`, ...UPGRADE_OPTIONS[selected].checks.map(c => `- [ ] ${c}`), "",
      "## Battery size comparison", ...result.batteryCandidates.map(c => `- ${c.capacityKwh} kWh (${c.cyclingCapacityKwh} kWh after reserve): first-year value ${money(c.result.annualBenefit)}; installed cost ${c.result.upfrontCost === null ? "Quote needed" : money(c.result.upfrontCost)}; 10-year net ${c.result.tenYearNet === null ? "Quote needed" : money(c.result.tenYearNet)}`),
      `Best quoted battery size beating no purchase: ${result.bestQuotedBatteryKwh === null ? "None established" : `${result.bestQuotedBatteryKwh} kWh`}`,
      `Baseline curtailed energy: ${result.annualCurtailedKwh} kWh/year`,
      "## Method and limits", "Alternatives are independent. Battery capacity declines annually at the entered rate; reserve is excluded from routine cycling. Annual export allowance is energy in kWh, not an instantaneous power limit. Production must be potential generation before curtailment. Tariffs stay constant. Excludes financing, maintenance, replacements, tax, incentives, hourly dispatch and outage value. Battery recovery is cumulative within ten years; other paybacks use constant annual benefit.", "",
      "https://www.energy.gov/cmei/systems/articles/solar-plus-storage-101", "https://www.energy.gov.au/solar/financial-benefits-solar/how-solar-pays-itself-and-batteries-reduce-bills",
    ];
    const brief = lines.join("\n");
    setBriefText(brief);
    const url = URL.createObjectURL(new Blob([brief], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "solar-upgrade-brief.md";
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    track("upgrade_brief_downloaded", { scenario: selected }, { surface: "upgrade-studio" });
  }

  function fieldView(field: UpgradeField) {
    const unit = field.unit === "currency" ? currency : field.key === "importRate" || field.key === "exportRate" ? `${currency} / kWh` : field.unit;
    return <div key={field.key} className="space-y-2">
      <label htmlFor={`upgrade-${field.key}`} className="flex flex-wrap items-baseline justify-between gap-1 text-xs font-medium">
        <span>{field.label}</span><span className="text-[10px] font-normal text-muted-foreground">{unit}</span>
      </label>
      <Input id={`upgrade-${field.key}`} type="number" inputMode="decimal" step="any" min={field.min} max={field.max} value={draft[field.key]} placeholder={field.optional ? "Add estimate or quote" : "Enter value"}
        aria-required={!field.optional}
        onChange={event => { setDraft(d => ({ ...d, [field.key]: event.target.value })); invalidate(); }} />
      {field.key in prefill && <p className="text-[10px] text-muted-foreground">Saved system value: {prefill[field.key]} {unit}</p>}
    </div>;
  }

  const chosen = result?.scenarios.find(s => s.id === selected);

  return <div className="space-y-8 pb-12 text-foreground">
    <header className="relative overflow-hidden rounded-3xl border bg-card p-6 sm:p-9">
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-primary/10 via-transparent to-transparent" aria-hidden />
      <div className="relative flex flex-col justify-between gap-6 xl:flex-row xl:items-center">
        <div className="max-w-2xl">
          <div className="mb-4 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary"><SunMedium className="size-4" /> Built for the system you already own</div>
          <h1 className="text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">Your next upgrade.<br /><span className="text-primary">A clearer decision.</span></h1>
          <p className="mt-4 max-w-xl text-sm leading-7 text-muted-foreground">Your panels are just the beginning. Compare smarter consumption, storage, and expansion against keeping your current system.</p>
        </div>
        <ol className="flex flex-wrap gap-5 rounded-2xl border bg-background/70 p-5 text-xs xl:flex-col xl:gap-4 xl:pr-12">
          {["Start with your system", "Compare the alternatives", "Take a plan to your installer"].map((text, i) => <li key={text} className="flex items-center gap-3"><span className="flex size-6 items-center justify-center rounded-full border border-primary/20 bg-primary/10 font-mono text-[10px] text-primary">0{i + 1}</span>{text}</li>)}
        </ol>
      </div>
    </header>

    <form onSubmit={compare} noValidate className="rounded-3xl border bg-card p-5 sm:p-7">
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">01 / Your starting point</p><h2 className="mt-2 text-xl font-semibold">A good decision starts with your numbers.</h2><p className="mt-2 max-w-2xl text-xs leading-6 text-muted-foreground">{knownFields ? "Fields marked below come from your saved profile. Other prefilled values are examples." : exampleDraft(currency).importRate ? `Prefilled energy values and ${currency} rates are examples, not readings from your system.` : "Prefilled energy values are examples, not readings from your system. Enter your import and export rates."} Replace them with a full year from your inverter and electricity bills. All amounts are in {currency}.</p></div>
        <div className="flex shrink-0 gap-2"><Button type="button" variant="outline" size="sm" disabled={pending} onClick={saveDraft}><Save className="size-3.5" /> Save draft</Button><Button type="button" variant="ghost" size="sm" disabled={pending} onClick={restoreDraft}>Restore draft</Button></div>
      </div>
      {prefillWarning && <p className="mb-5 rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm">Some saved details could not load. Enter those fields manually to continue.</p>}
      <fieldset disabled={pending} className="space-y-6 disabled:opacity-60">
        <p className="text-xs leading-6 text-muted-foreground">With an export allowance, enter potential solar generation before curtailment. Annual kWh limits cannot represent an instantaneous kW connection limit. Reserve and annual capacity loss default to 0; enter your assumptions. Costs for each battery size are independent quotes.</p>
        <legend className="sr-only">System and scenario assumptions</legend>
        <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">{BASE_FIELDS.map(fieldView)}</div>
        <details className="group rounded-2xl border bg-muted/20" open>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 text-sm font-medium"><span className="flex items-center gap-2"><SlidersHorizontal className="size-4 text-primary" /> Upgrade sizes &amp; cost assumptions</span><ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" /></summary>
          <div className="border-t px-4 pb-5 pt-4"><p className="mb-5 text-xs leading-6 text-muted-foreground">Sizes and usage are editable examples. Enter an installed-cost estimate or quote for payback. Leave costs blank when unknown; enter 0 only for a genuinely free change. Scenarios are alternatives, so their savings are not added together.</p><div className="grid gap-x-6 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">{SCENARIO_FIELDS.map(fieldView)}</div></div>
        </details>
      </fieldset>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t pt-5">
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => { invalidate(); setDraft(initial()); setNotice("Reset to example energy assumptions and available saved system fields. Costs are blank."); }}><RotateCcw className="size-3.5" /> Reset inputs</Button>
        <Button type="submit" size="lg" disabled={pending}>{pending ? <LoaderCircle className="size-4 animate-spin" /> : <ArrowDown className="size-4" />}{pending ? "Comparing your scenarios…" : "Compare my upgrade options"}</Button>
      </div>
      {error && <p role="alert" className="mt-4 rounded-xl border border-danger/30 bg-danger/10 p-4 text-sm">{error}</p>}
      <p role="status" className="mt-3 text-xs text-muted-foreground">{notice}</p>
    </form>

    {result ? <section ref={resultsRef} tabIndex={-1} className="scroll-mt-20 space-y-6 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-labelledby="comparison-heading">
      <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">02 / The decision, side by side</p><h2 id="comparison-heading" className="mt-2 text-2xl font-semibold tracking-tight">What changes. What it could be worth.</h2></div><span className="rounded-full border bg-muted/40 px-3 py-1.5 text-[11px] text-muted-foreground">Planning estimate · annual model</span></div>
      <p className="text-xs leading-6 text-muted-foreground">Uses the inputs above, including any example values you have not replaced. Existing battery dispatch and hourly generation patterns are not modeled. Baseline energy curtailed by your annual export allowance: {number(result.annualCurtailedKwh)} kWh.</p>
      <article className="flex flex-wrap items-center justify-between gap-5 rounded-2xl border bg-card px-6 py-5">
        <div className="flex items-center gap-3"><SunMedium className="size-5 text-primary" /><div><h3 className="text-sm font-semibold">Keep your current system</h3><p className="mt-1 text-xs text-muted-foreground">The baseline. No new investment.</p></div></div>
        <div><p className="font-mono text-lg font-semibold">{money(result.annualSolarValue)}<span className="ml-1 font-sans text-xs font-normal text-muted-foreground">/ year</span></p><p className="text-[10px] text-muted-foreground">Current modeled solar value, including export credits</p></div>
        <div className="text-xs leading-6 text-muted-foreground"><p>{number(result.annualExportKwh)} kWh exported / year</p><p>{number(result.annualGridImportKwh)} kWh bought / year</p></div>
      </article>
      <fieldset className="grid gap-4 lg:grid-cols-3"><legend className="sr-only">Select an upgrade to investigate</legend>
        {result.scenarios.map(s => {
          const option = UPGRADE_OPTIONS[s.id]; const Icon = ICONS[s.id];
          return <label key={s.id} className={`relative flex cursor-pointer flex-col rounded-2xl border bg-card p-5 transition-colors hover:border-primary/60 sm:p-6 ${selected === s.id ? "border-primary ring-1 ring-primary" : "border-border"}`}>
            <div className="flex items-center justify-between"><span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="size-5" /></span><input type="radio" name="upgrade-option" value={s.id} checked={selected === s.id} onChange={() => { setSelected(s.id); setBriefText(""); }} className="size-4 accent-emerald-600" aria-label={`Investigate ${option.title.toLowerCase()}`} /></div>
            <h3 className="mt-5 text-base font-semibold">{option.title}</h3><p className="mt-2 min-h-10 text-xs leading-5 text-muted-foreground">{option.subtitle}</p>
            <div className="my-5"><p className="text-[10px] uppercase tracking-wider text-muted-foreground">Additional annual value</p><p className={`mt-2 font-mono text-3xl font-semibold tracking-tight ${s.annualBenefit > 0 ? "text-primary" : "text-foreground"}`}>{money(s.annualBenefit)}</p></div>
            <dl className="space-y-3 border-t pt-4 text-xs">
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Installed cost</dt><dd className="font-medium">{s.upfrontCost === null ? "Quote needed" : money(s.upfrontCost)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{s.id === "battery" ? "Recovery within 10 years" : "Simple payback"}</dt><dd className="font-medium">{s.paybackYears === null ? s.upfrontCost === null ? "Add a cost" : "Not reached" : s.upfrontCost === 0 ? "No upfront cost" : s.paybackYears === 0 ? "Under 0.1 year" : `${s.paybackYears} years`}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">10-year net value</dt><dd className="font-medium">{s.tenYearNet === null ? "Add a cost" : money(s.tenYearNet)}</dd></div>
            </dl>
            <div className="mt-5 border-t pt-4 text-[11px] leading-5 text-muted-foreground">{s.status === "no-benefit" ? "These assumptions show no positive annual financial benefit." : s.upfrontCost === null ? "Potential value shown; costs are needed to assess the investment." : s.tenYearNet !== null && s.tenYearNet <= 0 ? "Does not recover its cost within this 10-year model." : "Positive 10-year value under these assumptions."}</div>
            <span className="mt-4 flex items-center gap-2 text-xs font-medium text-primary">{selected === s.id ? <CheckCheck className="size-4" /> : <ArrowRight className="size-4" />}{selected === s.id ? "Selected for investigation" : "Explore this option"}</span>
          </label>;
        })}
      </fieldset>
      <article className="space-y-4 rounded-2xl border bg-card p-5" aria-labelledby="battery-sizes-heading">
        <h3 id="battery-sizes-heading" className="text-lg font-semibold">Which battery size is worth investigating?</h3>
        <p className="text-xs leading-6 text-muted-foreground">Three independent capacity and price assumptions. This ranking is separate from the three upgrade cards above, which use your main battery size. Blank prices cannot win a financial comparison. Backup capacity has no assigned outage value.</p>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><caption className="sr-only">Battery alternatives with backup reserve and annual capacity loss</caption><thead><tr className="border-b text-xs text-muted-foreground">{["Usable size", "After reserve", "Installed cost", "First-year value", "10-year net"].map(h => <th key={h} scope="col" className="whitespace-nowrap px-3 py-3">{h}</th>)}</tr></thead><tbody>{result.batteryCandidates.map((c, i) => <tr key={i} className="border-b last:border-0"><th scope="row" className="whitespace-nowrap px-3 py-4 font-medium">{c.capacityKwh} kWh {i === 1 ? "(main)" : ""}</th><td className="px-3 py-4">{c.cyclingCapacityKwh} kWh</td><td className="px-3 py-4">{c.result.upfrontCost === null ? "Quote needed" : money(c.result.upfrontCost)}</td><td className="px-3 py-4">{money(c.result.annualBenefit)}</td><td className="px-3 py-4">{c.result.tenYearNet === null ? "Quote needed" : money(c.result.tenYearNet)}</td></tr>)}</tbody></table></div>
        <p role="status" className="text-sm font-medium">{result.bestQuotedBatteryKwh === null ? "No priced battery beats keeping the system over 10 years. Unpriced sizes still need quotes." : `${result.bestQuotedBatteryKwh} kWh has the highest positive 10-year net value among the priced battery options.`}</p>
      </article>
      <p className="rounded-xl bg-muted/40 p-4 text-xs leading-6 text-muted-foreground">{result.bestFinancialScenario === "keep" ? "Among the three main upgrade cards, no priced option beats keeping your system over 10 years. See the separate battery-size ranking above; missing costs still need quotes." : `${UPGRADE_OPTIONS[result.bestFinancialScenario].title} has the highest 10-year net value among options with supplied costs.`} This comparison does not establish equipment compatibility or lifetime return.</p>
      {chosen && <article className="grid gap-6 rounded-3xl border bg-card p-6 sm:p-8 xl:grid-cols-[1.2fr_1fr]">
        <div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">03 / A plan you can act on</p><h2 className="mt-3 text-xl font-semibold">Investigate: {UPGRADE_OPTIONS[selected].title.toLowerCase()}</h2><ul className="mt-5 space-y-3">{UPGRADE_OPTIONS[selected].checks.map(check => <li key={check} className="flex items-start gap-3 text-xs leading-6 text-muted-foreground"><Check className="mt-1 size-4 shrink-0 text-primary" />{check}</li>)}</ul></div>
        <div className="rounded-2xl border bg-background/60 p-5"><FileCheck2 className="size-5 text-primary" /><h3 className="mt-3 text-sm font-semibold">Bring the assumptions to your installer.</h3><p className="mt-2 text-xs leading-6 text-muted-foreground">Download a brief with all three scenarios, your inputs, and the checks for this option. No details are sent to a supplier.</p><div className="mt-5 flex flex-wrap gap-2"><Button onClick={downloadBrief} size="sm"><Download className="size-3.5" /> Download brief</Button><Button asChild variant="outline" size="sm"><Link href="/opportunities">Browse providers <ArrowRight className="size-3.5" /></Link></Button></div></div>
      </article>}
      {briefText && <section className="rounded-2xl border bg-card p-5" aria-labelledby="brief-heading"><h3 id="brief-heading" className="text-sm font-semibold">Your installer brief is ready</h3><p role="status" className="my-3 text-xs leading-6 text-muted-foreground">A download was requested. If your browser blocks downloads, you can select and copy the complete brief below.</p><label htmlFor="installer-brief" className="sr-only">Complete installer brief</label><textarea id="installer-brief" readOnly value={briefText} rows={10} className="w-full rounded-xl border bg-background p-4 font-mono text-xs leading-6 outline-none focus-visible:ring-2 focus-visible:ring-primary" /></section>}
    </section> : !pending && <section className="grid gap-4 sm:grid-cols-3" aria-label="Available upgrade paths">{(Object.keys(UPGRADE_OPTIONS) as UpgradeId[]).map(id => { const Icon = ICONS[id]; return <article key={id} className="rounded-2xl border border-dashed bg-card/40 p-5"><Icon className="size-5 text-primary" /><h2 className="mt-3 text-sm font-semibold">{UPGRADE_OPTIONS[id].title}</h2><p className="mt-2 text-xs leading-6 text-muted-foreground">{UPGRADE_OPTIONS[id].subtitle}</p><p className="mt-4 text-[10px] uppercase tracking-wider text-muted-foreground">Ready to compare with your inputs</p></article>; })}</section>}

    <details className="rounded-2xl border bg-card px-5 py-4 text-xs text-muted-foreground"><summary className="cursor-pointer font-medium text-foreground">How the comparison works</summary><div className="mt-4 max-w-4xl space-y-3 leading-6"><p>We compare each upgrade independently against your existing system. Demand shifting and storage are limited by available exports and grid purchases. Battery value subtracts lost export credits and includes your round-trip efficiency. Expansion uses your current annual production per kW and your new-generation self-use assumption.</p><p>Battery ten-year value sums each year after the entered capacity loss, then subtracts installed cost. Backup reserve is excluded from routine cycling. Other upgrades use constant annual value. Export allowances are annual kWh, including zero export, not instantaneous kW limits. Tariffs remain constant. Financing, maintenance, replacements, taxes, incentives and outage value are excluded. Hourly demand matching and equipment compatibility require further assessment.</p><p>Learn more: <a className="text-primary underline underline-offset-4" href="https://www.energy.gov/cmei/systems/articles/solar-plus-storage-101" target="_blank" rel="noreferrer">Solar + storage basics</a> · <a className="text-primary underline underline-offset-4" href="https://www.energy.gov.au/solar/financial-benefits-solar/how-solar-pays-itself-and-batteries-reduce-bills" target="_blank" rel="noreferrer">Self-consumption and battery savings</a>. Example inputs are illustrative assumptions, not prices or tariffs sourced from these publications.</p></div></details>
    <footer className="flex flex-wrap items-center justify-between gap-3 border-t pt-5 text-[11px] text-muted-foreground"><span>Solar Intelligence / Upgrade Studio</span><span>Transparent inputs. Independent alternatives. Your decision.</span></footer>
  </div>;
}

function withoutRates(prefill: Partial<UpgradeDraft>): Partial<UpgradeDraft> {
  const rest = { ...prefill };
  delete rest.importRate;
  delete rest.exportRate;
  return rest;
}
