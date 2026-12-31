"use client";

import { useState } from "react";
import {
  canConnectInverter,
  INVERTER_VENDOR_FORMS,
  INVERTER_VENDOR_OPTIONS,
  type InverterVendorOption,
} from "@/lib/integrations/inverter-vendors";

export interface ConnectInverterInput {
  vendor: InverterVendorOption;
  apiKey: string;
  externalSystemId?: string;
}

/** Connect-inverter form: vendor, API key and the vendor's system id (Settings → Integrations). */
export function InverterConnectForm({
  onSubmit,
  onCancel,
}: {
  onSubmit: (input: ConnectInverterInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [vendor, setVendor] = useState<InverterVendorOption>("solaredge");
  const [apiKey, setApiKey] = useState("");
  const [externalSystemId, setExternalSystemId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const form = INVERTER_VENDOR_FORMS[vendor];
  const canSubmit = canConnectInverter(vendor, apiKey, externalSystemId);

  const submit = async () => {
    if (!canSubmit || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        vendor,
        apiKey: apiKey.trim(),
        externalSystemId: form.systemId ? externalSystemId.trim() : undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not connect the inverter.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
      <p className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        Connect inverter
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-xs">
          <span className="font-medium">Vendor</span>
          <select
            value={vendor}
            onChange={(e) => {
              // A system id typed for another vendor would be sent as this one's.
              setVendor(e.target.value as InverterVendorOption);
              setExternalSystemId("");
              setError(null);
            }}
            className="w-full rounded-lg border border-border/70 bg-background px-3 py-2 text-sm"
          >
            {INVERTER_VENDOR_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {INVERTER_VENDOR_FORMS[option].label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs">
          <span className="font-medium">
            API key{form.anyKey ? " (any value)" : ""}
          </span>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={form.keyPlaceholder}
            className="w-full rounded-lg border border-border/70 bg-background px-3 py-2 text-sm"
          />
        </label>
        {form.systemId ? (
          <label className="space-y-1 text-xs sm:col-span-2">
            <span className="font-medium">{form.systemId.label}</span>
            <input
              value={externalSystemId}
              onChange={(e) => setExternalSystemId(e.target.value)}
              inputMode="numeric"
              placeholder={form.systemId.placeholder}
              className="w-full rounded-lg border border-border/70 bg-background px-3 py-2 text-sm"
            />
          </label>
        ) : null}
      </div>
      {error ? <p className="text-sm text-rose-700 dark:text-rose-400">{error}</p> : null}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void submit()}
          disabled={!canSubmit || busy}
          className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity disabled:opacity-50"
        >
          {busy ? "Verifying…" : "Verify and connect"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="rounded-lg border border-border/70 px-4 py-2 text-xs font-medium"
        >
          Cancel
        </button>
      </div>
      <p className="text-sm text-muted-foreground">
        Read-only access. Your key is encrypted at rest and never shown again.
      </p>
    </div>
  );
}
