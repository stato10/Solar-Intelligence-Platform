/**
 * Pure parts of the CAMS solar radiation time-series integration (ADR-0013):
 * the ADS request body, the CSV parser and the mapping of UTC hours to the
 * site's local hourly labels with plane-of-array irradiance.
 */
import { formatSiteTime, localDayOf, startOfLocalDay } from "../../../telemetry/connectors/site-time";
import { planeOfArrayIrradiance, sunPosition } from "../common/solar-geometry";

export const CAMS_DATASET = "cams-solar-radiation-timeseries";

/** One hour of CAMS all-sky irradiance, W/m² (Wh/m² over one hour). */
export interface CamsHour {
  /** Start and end of the hour, UTC. */
  start: Date;
  end: Date;
  /** Top-of-atmosphere irradiance: above 0 means the sun was up. */
  toa: number | null;
  ghi: number | null;
  dhi: number | null;
  bni: number | null;
}

/** Irradiance of one hour in the site's local labelling, as the Open-Meteo hours use. */
export interface CamsLocalHour {
  /** "YYYY-MM-DDTHH:00", site-local, labelled by the hour's end (Open-Meteo convention). */
  time: string;
  ghi: number;
  gti: number;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The UTC calendar dates that cover a site-local day (one or two). */
export function utcDatesForLocalDay(date: string, timeZone: string): { first: string; last: string } {
  if (!DATE.test(date)) throw new Error("CAMS date must be YYYY-MM-DD.");
  const start = startOfLocalDay(date, timeZone);
  const end = localDayOf(start, timeZone).end;
  return { first: start.toISOString().slice(0, 10), last: new Date(end.getTime() - 1).toISOString().slice(0, 10) };
}

/**
 * ADS request inputs, as the dataset's download form builds them:
 * all-sky ("observed_cloud"), hourly, universal time, CSV. Altitude -999 lets
 * the service take the terrain height itself.
 */
export function camsRequestInputs(input: { latitude: number; longitude: number; first: string; last: string }) {
  if (!Number.isFinite(input.latitude) || Math.abs(input.latitude) > 90) throw new Error("Invalid latitude.");
  if (!Number.isFinite(input.longitude) || Math.abs(input.longitude) > 180) throw new Error("Invalid longitude.");
  if (!DATE.test(input.first) || !DATE.test(input.last)) throw new Error("Invalid CAMS date range.");
  return {
    sky_type: "observed_cloud",
    location: { latitude: round4(input.latitude), longitude: round4(input.longitude) },
    altitude: ["-999."],
    date: [`${input.first}/${input.last}`],
    time_step: "1hour",
    time_reference: "universal_time",
    format: "csv"
  };
}

/** Whether a sunlit hour lacks a value (CAMS not processed yet, or a satellite gap). */
export function hasDaylightGap(hours: CamsHour[]): boolean {
  return hours.length === 0 || hours.some((h) => (h.toa ?? 0) > 0 && (h.ghi === null || h.dhi === null || h.bni === null));
}

/**
 * Roughly the Meteosat (MSG 0°) field of view where CAMS has all-sky values
 * (Europe, Africa, the Middle East, the Atlantic, eastern South America).
 * Outside it the request would fail, so it is never sent.
 */
export function insideCamsCoverage(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 65 && Math.abs(longitude) <= 65;
}

/**
 * Whether the zone's offset on that day is a whole number of hours. CAMS
 * hours are UTC hours, so in a :30 or :45 zone their local labels never
 * match the local hourly Open-Meteo labels; such sites keep Open-Meteo.
 */
export function wholeHourOffset(date: string, timeZone: string): boolean {
  if (!DATE.test(date)) return false;
  const start = startOfLocalDay(date, timeZone);
  return start.getUTCMinutes() === 0 && localDayOf(start, timeZone).end.getUTCMinutes() === 0;
}

export const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

const numberOrNull = (raw: string | undefined): number | null => {
  if (raw === undefined) return null;
  const value = Number(raw.trim());
  return Number.isFinite(value) ? value : null;
};

/**
 * Parse a CAMS Radiation CSV (hourly, universal time). Metadata lines start
 * with "#"; the last of them names the columns ("# Observation period;TOA;
 * Clear sky GHI;…;GHI;BHI;DHI;BNI;Reliability"). Each data line is
 * "start/end;value;…" with values in Wh/m² per hour, i.e. the hour's mean
 * W/m². NaN or a missing column stays null.
 */
export function parseCamsCsv(text: string): CamsHour[] {
  const lines = text.split(/\r?\n/);
  let columns: string[] | null = null;
  const hours: CamsHour[] = [];
  for (const line of lines) {
    if (line.startsWith("#")) {
      const header = line.replace(/^#\s*/, "");
      if (header.startsWith("Observation period")) columns = header.split(";").map((c) => c.trim());
      continue;
    }
    if (!columns || line.trim() === "") continue;
    const cells = line.split(";");
    const at = (name: string) => {
      const index = columns!.indexOf(name);
      return index < 0 ? undefined : cells[index];
    };
    const [startRaw, endRaw] = (cells[0] ?? "").split("/");
    const start = parseUtc(startRaw);
    const end = parseUtc(endRaw);
    if (!start || !end || end.getTime() - start.getTime() !== 3_600_000) continue;
    hours.push({
      start,
      end,
      toa: numberOrNull(at("TOA")),
      ghi: numberOrNull(at("GHI")),
      dhi: numberOrNull(at("DHI")),
      bni: numberOrNull(at("BNI"))
    });
  }
  if (!columns) throw new Error("CAMS response has no column header.");
  return hours;
}

function parseUtc(raw: string | undefined): Date | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(raw.trim())) return null;
  const ms = Date.parse(`${raw.trim()}Z`);
  return Number.isFinite(ms) ? new Date(ms) : null;
}

/**
 * The CAMS hours of one local day with plane irradiance, labelled like the
 * Open-Meteo hours (local wall clock of the hour's end, "YYYY-MM-DDTHH:00").
 * An hour with a missing value is left out, so a gap stays a gap. The sun
 * position is taken at the middle of the hour.
 */
export function toCamsLocalHours(
  hours: CamsHour[],
  site: { latitude: number; longitude: number; timezone: string; date: string },
  plane: { tilt: number; azimuth: number }
): CamsLocalHour[] {
  const start = startOfLocalDay(site.date, site.timezone);
  const end = localDayOf(start, site.timezone).end;
  const result: CamsLocalHour[] = [];
  for (const h of hours) {
    if (h.end <= start || h.end > end) continue;
    if (h.ghi === null || h.dhi === null || h.bni === null) continue;
    const mid = new Date((h.start.getTime() + h.end.getTime()) / 2);
    const sun = sunPosition(mid, site.latitude, site.longitude);
    const gti = h.ghi <= 0 ? 0 : planeOfArrayIrradiance({ ghi: h.ghi, dhi: h.dhi, bni: h.bni }, sun, plane);
    const local = formatSiteTime(h.end, site.timezone);
    result.push({ time: `${local.slice(0, 10)}T${local.slice(11, 16)}`, ghi: Math.max(h.ghi, 0), gti });
  }
  return result;
}
