"use client";

import { useState, useTransition } from "react";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { FormGroup, FormRow, NumberInput, Select, TextInput } from "@/app/settings/_components/form-row";
import { CLIENT_DATA_SOURCES, type Battery } from "@/lib/contracts/batteries";
import {
  CHEMISTRY_OPTIONS,
  SOURCE_LABELS,
  batteryToDraft,
  emptyBatteryDraft,
  parseBatteryDraft,
  type BatteryDraft,
  type DateField,
  type NumberField,
  type TextField,
} from "@/lib/view-models/battery-form";
import { createBattery, updateBattery } from "../actions";

type Props =
  | { mode: "create"; today: string; siteId: string; battery?: never }
  | { mode: "update"; today: string; battery: Battery; siteId?: never };

const NUMBER_ROWS: { group: "spec" | "health" | "warranty"; field: NumberField; label: string; hint: string; helper?: string }[] = [
  { group: "spec", field: "nominalCapacityKwh", label: "Nominal capacity", hint: "kWh", helper: "On the datasheet or the label." },
  { group: "spec", field: "usableCapacityKwh", label: "Usable capacity", hint: "kWh", helper: "What the battery lets you use." },
  { group: "spec", field: "maxChargeKw", label: "Max charge power", hint: "kW" },
  { group: "spec", field: "maxDischargeKw", label: "Max discharge power", hint: "kW" },
  { group: "spec", field: "roundTripEfficiencyPercent", label: "Round-trip efficiency", hint: "%" },
  { group: "health", field: "stateOfHealthPercent", label: "State of health", hint: "%", helper: "From the battery app or the installer." },
  { group: "health", field: "cycleCount", label: "Cycles so far", hint: "cycles" },
  { group: "warranty", field: "warrantyYears", label: "Warranty length", hint: "years" },
  { group: "warranty", field: "warrantyThroughputMwh", label: "Warranty energy limit", hint: "MWh" },
];

export function BatteryFormDialog(props: Props) {
  const initial = () => (props.mode === "update" ? batteryToDraft(props.battery) : emptyBatteryDraft());
  const [open, setOpen] = useState(false);
  const [original, setOriginal] = useState<BatteryDraft>(initial);
  const [draft, setDraft] = useState<BatteryDraft>(initial);
  const [errors, setErrors] = useState<Partial<Record<keyof BatteryDraft, string>>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const idPrefix = props.mode === "update" ? `battery-${props.battery.id}` : "battery-new";

  const onOpenChange = (next: boolean) => {
    if (next) {
      const start = initial();
      setOriginal(start);
      setDraft(start);
      setErrors({});
      setServerError(null);
    }
    setOpen(next);
  };
  const update = (field: keyof BatteryDraft, value: string) => setDraft((d) => ({ ...d, [field]: value }));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parseBatteryDraft(draft, props.mode, props.today, original);
    setErrors(parsed.errors);
    setServerError(null);
    if (!parsed.payload) return;
    const payload = parsed.payload;
    start(async () => {
      const result = props.mode === "update" ? await updateBattery(props.battery.id, payload) : await createBattery(props.siteId, payload);
      if (result.error !== undefined) setServerError(result.error);
      else setOpen(false);
    });
  };

  const numberRow = (row: (typeof NUMBER_ROWS)[number]) => (
    <FormRow key={row.field} label={row.label} htmlFor={`${idPrefix}-${row.field}`} hint={row.hint} helper={row.helper} error={errors[row.field]} required={row.field === "nominalCapacityKwh"}>
      <NumberInput id={`${idPrefix}-${row.field}`} step="any" min={0} value={draft[row.field]} onChange={(e) => update(row.field, e.target.value)} aria-invalid={Boolean(errors[row.field])} />
    </FormRow>
  );
  const textRow = (field: TextField, label: string, helper?: string) => (
    <FormRow label={label} htmlFor={`${idPrefix}-${field}`} helper={helper} error={errors[field]}>
      <TextInput id={`${idPrefix}-${field}`} value={draft[field]} onChange={(e) => update(field, e.target.value)} aria-invalid={Boolean(errors[field])} />
    </FormRow>
  );
  const dateRow = (field: DateField, label: string) => (
    <FormRow label={label} htmlFor={`${idPrefix}-${field}`} error={errors[field]}>
      <TextInput id={`${idPrefix}-${field}`} type="date" max={props.today} value={draft[field]} onChange={(e) => update(field, e.target.value)} aria-invalid={Boolean(errors[field])} />
    </FormRow>
  );
  const sourceRow = (field: "specSource" | "healthSource", label: string, helper: string) => (
    <FormRow label={label} htmlFor={`${idPrefix}-${field}`} helper={helper}>
      <Select id={`${idPrefix}-${field}`} value={draft[field]} onChange={(e) => update(field, e.target.value)}>
        {CLIENT_DATA_SOURCES.map((source) => (
          <option key={source} value={source}>{SOURCE_LABELS[source]}</option>
        ))}
      </Select>
    </FormRow>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        {props.mode === "create" ? (
          <Button className="h-10 rounded-xl"><Plus className="size-4" aria-hidden /> Add battery</Button>
        ) : (
          <Button variant="outline" className="h-10 rounded-xl"><Pencil className="size-4" aria-hidden /> Edit</Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{props.mode === "create" ? "Add a battery" : "Edit battery"}</DialogTitle>
          <DialogDescription>
            Only the capacity is required. Say where the numbers come from: a battery passport or datasheet counts for more than an estimate.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="space-y-2">
          <FormGroup title="Battery">
            {textRow("label", "Name", "For example “Garage battery”.")}
            {textRow("manufacturer", "Manufacturer")}
            {textRow("model", "Model")}
            <FormRow label="Chemistry" htmlFor={`${idPrefix}-chemistry`}>
              <Select id={`${idPrefix}-chemistry`} value={draft.chemistry} onChange={(e) => update("chemistry", e.target.value)}>
                <option value="">Not sure</option>
                {CHEMISTRY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </Select>
            </FormRow>
            {dateRow("installedAt", "Installed on")}
          </FormGroup>
          <FormGroup title="Capacity and power">
            {sourceRow("specSource", "Where these numbers come from", "Applies to capacity, power, chemistry and warranty.")}
            {NUMBER_ROWS.filter((r) => r.group === "spec").map(numberRow)}
          </FormGroup>
          <FormGroup title="Health">
            {sourceRow("healthSource", "Where the health reading comes from", "Applies to state of health and cycles.")}
            {NUMBER_ROWS.filter((r) => r.group === "health").map(numberRow)}
            {dateRow("stateOfHealthMeasuredAt", "Health measured on")}
          </FormGroup>
          <FormGroup title="Warranty and passport">
            {NUMBER_ROWS.filter((r) => r.group === "warranty").map(numberRow)}
            {textRow("passportUrl", "Battery passport link", "An https:// link to the digital passport, if the battery has one.")}
          </FormGroup>
          {serverError ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{serverError}</p> : null}
          {Object.keys(errors).length > 0 ? <p role="alert" className="text-sm text-destructive">Fix the highlighted fields.</p> : null}
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" className="h-10 rounded-xl" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
            <Button type="submit" className="h-10 rounded-xl" disabled={pending}>{pending ? "Saving…" : "Save battery"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
