/**
 * Where a stored value came from and how far to trust it (ADR-0009).
 *
 * Provenance is kept per field as a JSON map on the row:
 *   { stateOfHealthPercent: { source: "battery_passport", reliability: "verified", observedAt: "…" } }
 *
 * Clients may describe values they type in (their own data), but cannot claim
 * sources or reliability levels that only the server produces (telemetry,
 * engine estimates, defaults, measured values).
 */

export const DATA_SOURCES = [
  "user_input",
  "installer_report",
  "manufacturer_spec",
  "battery_passport",
  "inverter_telemetry",
  "bms_telemetry",
  "engine_estimate",
  "system_default"
] as const;
export type DataSource = (typeof DATA_SOURCES)[number];

/** Most to least trustworthy. */
export const RELIABILITY_LEVELS = ["measured", "verified", "reported", "estimated", "assumed"] as const;
export type Reliability = (typeof RELIABILITY_LEVELS)[number];

export const CLIENT_DATA_SOURCES: readonly DataSource[] = [
  "user_input",
  "installer_report",
  "manufacturer_spec",
  "battery_passport"
];
export const CLIENT_RELIABILITY_LEVELS: readonly Reliability[] = ["verified", "reported", "estimated"];

export interface FieldProvenance {
  source: DataSource;
  reliability: Reliability;
  /** ISO-8601 time the value was observed or issued. */
  observedAt?: string;
  note?: string;
}

export type ProvenanceMap = Record<string, FieldProvenance>;

export const NOTE_MAX_LENGTH = 200;

/** Provenance recorded when a client sets a field without describing it. */
export const DEFAULT_CLIENT_PROVENANCE: Omit<FieldProvenance, "observedAt"> = {
  source: "user_input",
  reliability: "reported"
};

/** Provenance of a value the calculation had to assume because none is stored. */
export const ASSUMED_DEFAULT: FieldProvenance = { source: "system_default", reliability: "assumed" };

export class ProvenanceError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function includes<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

function parseEntry(field: string, raw: unknown, now: Date): FieldProvenance {
  if (!isRecord(raw)) throw new ProvenanceError(`provenance.${field} must be an object`);
  const unknownKeys = Object.keys(raw).filter((k) => !["source", "reliability", "observedAt", "note"].includes(k));
  if (unknownKeys.length > 0) {
    throw new ProvenanceError(`provenance.${field} has unknown keys: ${unknownKeys.join(", ")}`);
  }
  if (!includes(CLIENT_DATA_SOURCES, raw.source)) {
    throw new ProvenanceError(`provenance.${field}.source must be one of ${CLIENT_DATA_SOURCES.join(", ")}`);
  }
  if (!includes(CLIENT_RELIABILITY_LEVELS, raw.reliability)) {
    throw new ProvenanceError(
      `provenance.${field}.reliability must be one of ${CLIENT_RELIABILITY_LEVELS.join(", ")}`
    );
  }
  const entry: FieldProvenance = { source: raw.source, reliability: raw.reliability };
  if (raw.observedAt !== undefined) {
    const observed = typeof raw.observedAt === "string" ? new Date(raw.observedAt) : null;
    if (!observed || Number.isNaN(observed.getTime())) {
      throw new ProvenanceError(`provenance.${field}.observedAt must be an ISO-8601 date`);
    }
    if (observed.getTime() > now.getTime()) {
      throw new ProvenanceError(`provenance.${field}.observedAt cannot be in the future`);
    }
    entry.observedAt = observed.toISOString();
  }
  if (raw.note !== undefined) {
    if (typeof raw.note !== "string" || raw.note.length > NOTE_MAX_LENGTH) {
      throw new ProvenanceError(`provenance.${field}.note must be a string of at most ${NOTE_MAX_LENGTH} characters`);
    }
    entry.note = raw.note;
  }
  return entry;
}

/** Validates a provenance map sent by a client. Throws ProvenanceError with a client-safe message. */
export function parseClientProvenance(value: unknown, allowedFields: readonly string[], now: Date): ProvenanceMap {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) throw new ProvenanceError("provenance must be an object keyed by field name");
  const result: ProvenanceMap = {};
  for (const [field, raw] of Object.entries(value)) {
    if (!allowedFields.includes(field)) {
      throw new ProvenanceError(`provenance has an unknown field: ${field.slice(0, 60)}`);
    }
    result[field] = parseEntry(field, raw, now);
  }
  return result;
}

/**
 * Reads a map stored in the database. Lenient: entries that no longer match
 * the enums (e.g. after a rename) are dropped instead of failing the read.
 */
export function readStoredProvenance(stored: unknown): ProvenanceMap {
  if (!isRecord(stored)) return {};
  const result: ProvenanceMap = {};
  for (const [field, raw] of Object.entries(stored)) {
    if (!isRecord(raw) || !includes(DATA_SOURCES, raw.source) || !includes(RELIABILITY_LEVELS, raw.reliability)) {
      continue;
    }
    const entry: FieldProvenance = { source: raw.source, reliability: raw.reliability };
    if (typeof raw.observedAt === "string") entry.observedAt = raw.observedAt;
    if (typeof raw.note === "string") entry.note = raw.note;
    result[field] = entry;
  }
  return result;
}

/**
 * Provenance after an update. Fields the client changed get the provenance it
 * sent, or `user_input / reported` observed now. Fields it cleared (set to
 * null) lose their provenance. Explicit entries for unchanged fields
 * re-describe the stored value.
 */
export function mergeProvenance(params: {
  existing: ProvenanceMap;
  explicit: ProvenanceMap;
  changedFields: readonly string[];
  clearedFields: readonly string[];
  now: Date;
}): ProvenanceMap {
  const merged: ProvenanceMap = { ...params.existing };
  for (const field of params.changedFields) {
    merged[field] = params.explicit[field] ?? { ...DEFAULT_CLIENT_PROVENANCE, observedAt: params.now.toISOString() };
  }
  for (const [field, entry] of Object.entries(params.explicit)) {
    if (!params.clearedFields.includes(field)) merged[field] = entry;
  }
  for (const field of params.clearedFields) delete merged[field];
  return merged;
}

/** Provenance of one input to a calculation. */
export function provenanceOf(map: ProvenanceMap, field: string, hasValue: boolean): FieldProvenance {
  if (!hasValue) return ASSUMED_DEFAULT;
  return map[field] ?? DEFAULT_CLIENT_PROVENANCE;
}
