"use client";

import { useRef, useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormRow, NumberInput, Select } from "@/app/settings/_components/form-row";
import type { BatteryRoiResponse } from "@/lib/contracts/batteries";
import {
  STREAM_TEMPLATES,
  newStreamDraft,
  parseRoiDraft,
  type RoiDraft,
  type StreamDraft,
  type StreamTemplateId,
} from "@/lib/view-models/battery-roi";
import { calculateBatteryRoi } from "../../actions";
import { RoiResults } from "./roi-results";

interface Props {
  batteryId: string;
  initial: RoiDraft;
  currency: string | null;
  tariffMissing: boolean;
}

const TEMPLATE_IDS = Object.keys(STREAM_TEMPLATES) as StreamTemplateId[];

export function RoiCalculator({ batteryId, initial, currency, tariffMissing }: Props) {
  const [draft, setDraft] = useState<RoiDraft>(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const [serverError, setServerError] = useState<string | null>(null);
  const [result, setResult] = useState<{ response: BatteryRoiResponse; years: number } | null>(null);
  const [pending, start] = useTransition();
  const nextKey = useRef(initial.streams.length + 1);
  // Bumped on every input change, so a slow answer for old inputs is dropped.
  const revision = useRef(0);

  const change = (next: Partial<RoiDraft>) => {
    revision.current += 1;
    setDraft((d) => ({ ...d, ...next }));
    setResult(null);
  };
  const changeStream = (key: string, next: Partial<StreamDraft>) =>
    change({ streams: draft.streams.map((s) => (s.key === key ? { ...s, ...next } : s)) });
  const addStream = (template: StreamTemplateId) => {
    nextKey.current += 1;
    change({ streams: [...draft.streams, newStreamDraft(template, `s${nextKey.current}`)] });
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parseRoiDraft(draft);
    setErrors(parsed.errors);
    setServerError(null);
    if (!parsed.request) return;
    const request = parsed.request;
    const sent = revision.current;
    start(async () => {
      const response = await calculateBatteryRoi(batteryId, request);
      if (sent !== revision.current) return;
      if (response.error !== undefined) setServerError(response.error);
      else setResult({ response: response.data, years: request.horizonYears ?? 10 });
    });
  };

  const unit = currency ?? "per currency unit";
  return (
    <div className="space-y-6">
      <form onSubmit={submit} noValidate className="glass-card space-y-4 rounded-2xl p-6 text-card-foreground" aria-labelledby="roi-form-heading">
        <div>
          <h2 id="roi-form-heading" className="text-base font-semibold">How the battery earns or saves</h2>
          <p className="text-sm text-muted-foreground">
            Start from your own use at night{tariffMissing ? "" : ", prefilled from your tariff"}. Add other income only if it applies to you.
          </p>
        </div>
        <ul className="space-y-3">
          {draft.streams.map((stream, index) => {
            const template = STREAM_TEMPLATES[stream.template];
            const id = `roi-${stream.key}`;
            return (
              <li key={stream.key} className="rounded-xl border border-border/60 p-4" data-testid="roi-stream">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor={`${id}-template`} className="sr-only">Income line {index + 1}</label>
                  <Select id={`${id}-template`} className="max-w-xs" value={stream.template} onChange={(e) => changeStream(stream.key, newStreamDraft(e.target.value as StreamTemplateId, stream.key))}>
                    {TEMPLATE_IDS.map((t) => (
                      <option key={t} value={t}>{STREAM_TEMPLATES[t].title}</option>
                    ))}
                  </Select>
                  <Button type="button" variant="ghost" size="sm" onClick={() => change({ streams: draft.streams.filter((s) => s.key !== stream.key) })} aria-label={`Remove ${template.title}`}>
                    <Trash2 className="size-4" aria-hidden /> Remove
                  </Button>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{template.description}</p>
                <div className="mt-2 grid gap-x-6 md:grid-cols-2">
                  <FormRow label={template.amountLabel} htmlFor={`${id}-amount`}>
                    <NumberInput id={`${id}-amount`} step="any" min={0} value={stream.amount} onChange={(e) => changeStream(stream.key, { amount: e.target.value })} />
                  </FormRow>
                  <FormRow label={template.rateLabel} htmlFor={`${id}-rate`} hint={unit}>
                    <NumberInput id={`${id}-rate`} step="any" min={0} value={stream.rate} onChange={(e) => changeStream(stream.key, { rate: e.target.value })} />
                  </FormRow>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap gap-2">
          {TEMPLATE_IDS.map((t) => (
            <Button key={t} type="button" variant="outline" size="sm" className="rounded-xl" onClick={() => addStream(t)} disabled={draft.streams.length >= 12}>
              <Plus className="size-4" aria-hidden /> {STREAM_TEMPLATES[t].title}
            </Button>
          ))}
        </div>
        <div className="grid gap-x-6 md:grid-cols-2">
          <FormRow label="Battery price" htmlFor="roi-cost" hint={currency ?? undefined} helper="Leave empty if it is already paid for.">
            <NumberInput id="roi-cost" step="any" min={0} value={draft.upfrontCost} onChange={(e) => change({ upfrontCost: e.target.value })} />
          </FormRow>
          <FormRow label="Years to compare" htmlFor="roi-years">
            <NumberInput id="roi-years" step={1} min={1} max={30} value={draft.horizonYears} onChange={(e) => change({ horizonYears: e.target.value })} />
          </FormRow>
        </div>
        <details className="text-sm">
          <summary className="w-fit cursor-pointer font-medium text-primary">Advanced</summary>
          <FormRow label="Discount rate" htmlFor="roi-discount" hint="%" helper="How much less money later is worth than money today. Used only for “Worth today”.">
            <NumberInput id="roi-discount" step="any" min={0} max={30} value={draft.discountRatePercent} onChange={(e) => change({ discountRatePercent: e.target.value })} />
          </FormRow>
        </details>
        {errors.length > 0 ? (
          <ul role="alert" className="list-disc space-y-1 pl-5 text-sm text-destructive">
            {errors.map((e) => <li key={e}>{e}</li>)}
          </ul>
        ) : null}
        {serverError ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{serverError}</p> : null}
        <Button type="submit" className="h-10 rounded-xl" disabled={pending}>{pending ? "Calculating…" : "Calculate"}</Button>
      </form>
      {result ? <RoiResults response={result.response} years={result.years} currency={currency} /> : null}
    </div>
  );
}
