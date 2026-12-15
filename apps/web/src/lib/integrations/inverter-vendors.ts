/** Inverter vendors the owner can connect from Settings, and what each one asks for. */
export type InverterVendorOption = "solaredge" | "pvoutput" | "mock";

export interface InverterVendorForm {
  label: string;
  keyPlaceholder: string;
  /** Any key is accepted (simulated vendor). */
  anyKey: boolean;
  /** The vendor's system id field, or null when the vendor needs none. */
  systemId: { label: string; placeholder: string; pattern: RegExp } | null;
}

export const INVERTER_VENDOR_FORMS: Record<InverterVendorOption, InverterVendorForm> = {
  solaredge: {
    label: "SolarEdge",
    keyPlaceholder: "From monitoring portal → Admin → API access",
    anyKey: false,
    systemId: { label: "SolarEdge site id", placeholder: "e.g. 1234567", pattern: /^\d{1,12}$/ },
  },
  pvoutput: {
    label: "PVOutput",
    keyPlaceholder: "pvoutput.org → Settings → API Key",
    anyKey: false,
    systemId: { label: "PVOutput system id", placeholder: "e.g. 114291", pattern: /^\d{1,10}$/ },
  },
  mock: {
    label: "Simulated (demo)",
    keyPlaceholder: "demo",
    anyKey: true,
    systemId: null,
  },
};

export const INVERTER_VENDOR_OPTIONS = Object.keys(INVERTER_VENDOR_FORMS) as InverterVendorOption[];

/** Whether the connect form has what the vendor needs. */
export function canConnectInverter(vendor: InverterVendorOption, apiKey: string, systemId: string): boolean {
  const form = INVERTER_VENDOR_FORMS[vendor];
  if (apiKey.trim().length === 0) return false;
  return form.systemId === null || form.systemId.pattern.test(systemId.trim());
}
