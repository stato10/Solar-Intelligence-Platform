"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCurrency } from "@/hooks/use-currency";
import { formatCurrency } from "@/lib/utils/formatters";
import type { HourlyResult } from "@/lib/contracts/hourly-battery";
import { compareHourly } from "../actions";
import { matchingSavedRates, type HourlyProfile } from "@/lib/view-models/hourly-profile";

const fields = [
  ["a", "Battery A capacity (kWh)", "5"], ["b", "Battery B capacity (kWh)", "10"], ["c", "Battery C capacity (kWh)", "15"],
  ["charge", "AC charge limit (kW)", "3"], ["discharge", "AC discharge limit (kW)", "3"],
  ["reserve", "Backup reserve (%)", "20"], ["efficiency", "Round-trip efficiency (%)", "90"],
  ["export", "Export power limit (kW; blank = unlimited)", ""],
  ["importRate", "Import price per kWh", ""], ["exportRate", "Export credit per kWh", ""],
] as const;

export function HourlyPlanner({profile}: {profile: HourlyProfile}) {
  const {currency} = useCurrency();
  return <HourlyPlannerForm key={currency} profile={profile} />;
}

function HourlyPlannerForm({profile}: {profile: HourlyProfile}) {
  const { currency, locale } = useCurrency();
  const matchingTariff = profile.tariffCurrency === currency;
  const savedRates = matchingSavedRates(profile, currency);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(([key, , value]) => [key, savedRates[key] != null ? String(savedRates[key]) : value])));
  const [csv, setCsv] = useState("");
  const [kind, setKind] = useState<"measured" | "synthetic">("measured");
  const [result, setResult] = useState<HourlyResult | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [attribution, setAttribution] = useState("reference");
  const [demoLoaded, setDemoLoaded] = useState(false);
  const money = (n: number) => formatCurrency(n, {currency, locale, decimals: 2});
  const energy = (n: number) => n.toLocaleString(locale, {maximumFractionDigits: 2});
  function invalidate() { setResult(null); setError(""); }

  async function loadFile(file?: File) {
    invalidate();
    if (!file) return;
    if (file.size > 80000) { setCsv(""); setError("Choose a UTF-8 CSV of at most 80 KB."); return; }
    setPending(true);
    try { setCsv(await file.text()); setDemoLoaded(false); setAttribution("reference"); } catch { setCsv(""); setError("The file could not be read."); }
    finally { setPending(false); }
  }
  async function demo() {
    invalidate(); setPending(true);
    try {
      const response = await fetch("/hourly-example.csv");
      if (!response.ok) throw new Error();
      setCsv(await response.text()); setKind("synthetic"); setAttribution("reference"); setDemoLoaded(true);
    } catch { setError("The example could not load."); }
    finally { setPending(false); }
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault(); invalidate();
    if (pending) return;
    for (const [key, label] of fields) {
      if (key === "export" && !values[key].trim()) continue;
      if (!values[key].trim() || !Number.isFinite(Number(values[key]))) { setError(`Enter a numeric ${label.toLowerCase()}.`); return; }
    }
    if (!csv.trim()) { setError("Import CSV data or load the synthetic example first."); return; }
    setPending(true);
    try {
      const response = await compareHourly({csvText: csv, dataKind: kind,
        capacitiesKwh: [Number(values.a), Number(values.b), Number(values.c)],
        chargePowerKw: Number(values.charge), dischargePowerKw: Number(values.discharge), reservePercent: Number(values.reserve),
        efficiencyPercent: Number(values.efficiency), exportLimitKw: values.export.trim() ? Number(values.export) : null,
        importRate: Number(values.importRate), exportRate: Number(values.exportRate)});
      if (response.data) setResult(response.data); else setError(response.error ?? "Comparison failed.");
    } catch { setError("Comparison failed. Your inputs have been kept."); }
    finally { setPending(false); }
  }
  return <section className="mb-8 space-y-5 rounded-3xl border bg-card p-5 sm:p-8" aria-labelledby="hourly-heading">
    <ol className="flex flex-wrap gap-3 text-xs text-muted-foreground" aria-label="Personal upgrade journey">{["1. Saved system", "2. Import and identify data", "3. Validate hourly coverage", "4. Compare added value"].map(step => <li key={step} className="rounded-full border px-3 py-2">{step}</li>)}</ol>
    <div className="rounded-2xl border bg-muted/20 p-4">
      <h3 className="font-semibold">{profile.systemSizeKw !== null ? "Your saved system" : "Start with your system"}</h3>
      <p className="mt-2 text-sm">{profile.systemSizeKw !== null ? `${profile.systemSizeKw} kW installed · Inverter: ${profile.inverter || "not specified"}` : "No saved solar system was loaded. You can still import data and enter assumptions manually."}</p>
      <p className="mt-2 text-xs leading-6 text-muted-foreground">Saved size and inverter are context, not a compatibility check or a source of measured consumption. Battery sizes, power, reserve and efficiency below are editable planning assumptions.</p>
      {profile.warning && <p role="status" className="mt-2 text-xs">Some profile details could not load. Missing values need manual entry.</p>}
      {profile.tariffCurrency && !matchingTariff && <p className="mt-2 text-xs">Saved rates use {profile.tariffCurrency}; this view uses {currency}. Rates were not copied or converted.</p>}
      <Link href="/settings#system-configuration" className="mt-3 inline-block text-sm text-primary underline">Review saved system and tariffs</Link>
    </div>
    <div><p className="text-xs font-medium text-primary">Use your interval data</p><h2 id="hourly-heading" className="mt-2 text-2xl font-semibold">Test a battery against your actual hours.</h2><p className="mt-3 text-sm leading-6 text-muted-foreground">Compare three sizes over the imported period. This form is independent of the annual planner below. No annual savings or investment payback is inferred from a short sample.</p></div>
    <form onSubmit={submit} className="space-y-5">
      <fieldset disabled={pending} className="space-y-5 disabled:opacity-60"><legend className="sr-only">Hourly data and battery assumptions</legend>
        <p className="text-xs leading-6 text-muted-foreground">CSV columns: timestamp,pvKwh,loadKwh. Supply 24–1000 consecutive hours, interval-start timestamps with timezone, and energy in kWh. PV is available generation before curtailment; load is total consumption, not grid imports. Missing readings are rejected. Files are read into this page and sent to this app’s calculation service only when you compare; they are not saved or sent to an external provider.</p>
        <div className="flex flex-wrap items-end gap-4"><div><label htmlFor="hourly-file" className="mb-2 block text-sm">Import hourly CSV (max 80 KB)</label><Input id="hourly-file" type="file" accept=".csv,text/csv" onChange={e => { void loadFile(e.target.files?.[0]); }} /></div><Button type="button" variant="outline" onClick={demo}>Load synthetic example</Button><a className="text-sm text-primary underline" href="/hourly-example.csv" download>Download CSV template</a></div>
        <div><label htmlFor="hourly-data" className="mb-2 block text-sm">Hourly CSV data</label><textarea id="hourly-data" value={csv} maxLength={80000} rows={5} onChange={e => { setCsv(e.target.value); invalidate(); }} className="w-full rounded-xl border bg-background p-3 font-mono text-xs" /></div>
        <div><label htmlFor="hourly-kind" className="mr-3 text-sm">Data source declaration</label><select id="hourly-kind" value={kind} disabled={demoLoaded} onChange={e => { setKind(e.target.value as typeof kind); setAttribution("reference"); invalidate(); }} className="max-w-full rounded-lg border bg-background p-2 text-sm"><option value="measured">Measured production and consumption (user-declared)</option><option value="synthetic">Synthetic / assumed data</option></select></div>
        {kind === "measured" ? <div><label htmlFor="hourly-attribution" className="mr-3 text-sm">Whose readings are these?</label><select id="hourly-attribution" value={attribution} onChange={e => { setAttribution(e.target.value); invalidate(); }} className="max-w-full rounded-lg border bg-background p-2 text-sm"><option value="reference">Reference data / another system</option><option value="personal">I confirm these readings belong to my system</option></select><p className="mt-2 text-xs text-muted-foreground">A file is not matched to your saved system automatically. Check its system identity and period before confirming.</p></div> : <p className="text-xs text-muted-foreground">Synthetic data is a demonstration and is never labelled as your system’s measurements. Import a real file to change this declaration.</p>}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{fields.map(([key, label]) => <div key={key}><label htmlFor={`hourly-${key}`} className="mb-2 block text-xs">{label}{key.endsWith("Rate") ? ` (${currency})` : ""}</label><Input id={`hourly-${key}`} value={values[key]} type="number" step="any" min={0} onChange={e => { setValues(v => ({...v, [key]: e.target.value})); invalidate(); }} />{savedRates[key] != null && <p className="mt-1 text-xs text-muted-foreground">{values[key] === String(savedRates[key]) ? "From saved tariff" : "Edited assumption"} · saved value {savedRates[key]} {currency}/kWh</p>}</div>)}</div>
      </fieldset>
      <Button disabled={pending} type="submit">{pending ? "Simulating hours…" : "Compare hourly batteries"}</Button>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </form>
    {result && <div className="space-y-4" aria-live="polite"><h3 className="font-semibold">{result.hours} hours · {result.dataKind === "synthetic" ? "Synthetic / assumed data" : "User-declared measured data"}</h3><p className="text-xs text-muted-foreground">{result.start} to {result.end} (exclusive). Generation: {energy(result.pvKwh)} kWh. Consumption: {energy(result.loadKwh)} kWh.</p>
      <div className="rounded-xl border bg-muted/20 p-4 text-sm"><p className="font-medium">{result.dataKind === "synthetic" ? "Demonstration — not personal measurements" : attribution === "personal" ? "Your system — confirmed by you, not independently verified" : "Reference dataset — not your saved system’s measurements"}</p><p className="mt-2">Data check: {result.dataQuality.completeHours} complete consecutive hours; {result.dataQuality.missingHours} missing hours within this accepted period. {result.dataQuality.zeroGenerationHours} zero-generation hours and {result.dataQuality.zeroConsumptionHours} zero-consumption hours were kept as zeros.</p><p className="mt-2 text-xs text-muted-foreground">This checks structure and coverage, not meter calibration, source identity or seasonal representativeness. Rates and battery behavior are assumptions.</p>{result.dataQuality.warnings.map(w => <p key={w} className="mt-2 text-xs">{w === "less-than-seven-days" ? "This file covers less than seven days. Use a longer representative period before making an investment decision." : w === "no-generation" ? "The file contains no solar generation. Verify the PV column." : w === "no-consumption" ? "The file contains no consumption. Verify the load column." : w}</p>)}</div>
      <p className="text-sm">Without a new battery: {energy(result.baseline.importKwh)} kWh imported, {energy(result.baseline.exportKwh)} kWh exported, {energy(result.baseline.curtailedKwh)} kWh curtailed. Net energy cost: {money(result.baseline.netEnergyCost)}.</p>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><caption className="sr-only">Hourly battery results for the imported period</caption><thead><tr>{["Size", "Grid import", "Curtailed", "Losses", "Energy left", "Period savings"].map(h => <th className="whitespace-nowrap border-b p-3" key={h} scope="col">{h}</th>)}</tr></thead><tbody>{result.candidates.map((c,i) => <tr key={i}><th className="p-3" scope="row">{c.capacityKwh} kWh</th><td className="p-3">{energy(c.importKwh)} kWh</td><td className="p-3">{energy(c.curtailedKwh)} kWh</td><td className="p-3">{energy(c.lossKwh)} kWh</td><td className="p-3">{energy(c.endingCyclingEnergyKwh)} kWh</td><td className="p-3">{money(c.periodSavings)}</td></tr>)}</tbody></table></div>
      <div className="rounded-xl border p-4"><h4 className="font-semibold">What does the next size add?</h4>{result.comparisonSteps.length ? result.comparisonSteps.map(s => <p key={s.toCapacityKwh} className="mt-3 text-sm leading-6">{s.fromCapacityKwh} → {s.toCapacityKwh} kWh: {energy(s.additionalImportReductionKwh)} kWh less grid import and {money(s.additionalSavings)} additional savings over this period.</p>) : <p className="mt-2 text-sm">Choose different capacities to compare the benefit of a larger battery.</p>}<p className="mt-3 text-xs text-muted-foreground">More capacity does not establish a better investment. Compare the extra installed cost, compatibility and longer-term evidence before buying. These differences are not annual savings.</p></div>
    </div>}
    <p className="text-xs leading-6 text-muted-foreground">Solar-only self-consumption strategy; it can lose money when export credits are high. Cycling energy starts empty; backup reserve is locked and gets no outage value. Remaining stored energy gets no financial credit. Power limits apply to hourly averages, not sub-hour peaks. Constant capacity over this sample; degradation, existing battery dispatch, equipment compatibility, purchase costs and dynamic tariffs are excluded.</p>
  </section>;
}
