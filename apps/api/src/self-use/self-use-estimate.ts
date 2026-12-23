/**
 * Automatic estimate of the share of the solar production used at home, for
 * sites without a grid meter (ADR-0016). Pure: same site, same answer.
 *
 * The share falls as the system grows against the home's yearly consumption.
 * The curve 1 / (1 + 2.045 r^0.818), r = yearly production / yearly
 * consumption, passes through two groups of metered homes without a battery:
 * - UK, 302 homes: r = 0.53, 45 % used at home (Oxford INET / Energy Policy 2018)
 * - Victoria, Australia: r = 1.41, 27 % used at home (Solar Victoria / C4NET)
 * and gives 33 % at r = 1, inside the 20-40 % JRC found for 144 German homes.
 */
const CURVE_FACTOR = 2.045;
const CURVE_POWER = 0.818;

/** Yearly household consumption, kWh. Sources and their quality are in ADR-0016. */
const HOME_CONSUMPTION_KWH: Record<string, number> = { IL: 9000, GB: 2700, US: 10500 };
const OTHER_HOME_CONSUMPTION_KWH = 3900;
const EV_KWH = 2700;
/** A larger system is not sized for one home, so the household figures say nothing about it. */
const MAX_HOME_SYSTEM_KW = 30;
/** Part of the usable capacity that carries solar into the evening on an average day. */
const BATTERY_DAILY_USE = 0.6;
/** Usable part of the nominal capacity when the owner did not give it. */
const USABLE_SHARE = 0.9;
/** Usable kWh of a battery the owner ticked in onboarding but did not describe. */
const TYPICAL_BATTERY_KWH = 10;
/** Where the time zone gives the country, for sites whose country is not resolved yet. */
const COUNTRY_BY_TIME_ZONE: Record<string, string> = {
  "Asia/Jerusalem": "IL",
  "Asia/Tel_Aviv": "IL",
  "Europe/London": "GB",
  "America/New_York": "US",
  "America/Detroit": "US",
  "America/Chicago": "US",
  "America/Denver": "US",
  "America/Boise": "US",
  "America/Phoenix": "US",
  "America/Los_Angeles": "US",
  "America/Anchorage": "US",
  "Pacific/Honolulu": "US"
};

export interface SelfUseSite {
  latitude: number;
  countryCode: string | null;
  timezone: string;
  /** All active systems together. */
  systemSizeKw: number;
  hasEv: boolean;
  hasBattery: boolean;
  batteries: { nominalCapacityKwh: number; usableCapacityKwh: number | null; stateOfHealthPercent: number | null }[];
}

/** Typical yearly kWh per installed kW: about 1,600 in Israel, 900 in northern Germany and England. */
export function yearlyYieldPerKw(latitude: number): number {
  return Math.min(1800, Math.max(800, 1600 - 35 * (Math.abs(latitude) - 32)));
}

function usableBatteryKwh({ batteries, hasBattery }: SelfUseSite): number {
  if (batteries.length === 0) return hasBattery ? TYPICAL_BATTERY_KWH : 0;
  return batteries.reduce(
    (sum, b) => sum + ((b.usableCapacityKwh ?? b.nominalCapacityKwh * USABLE_SHARE) * (b.stateOfHealthPercent ?? 100)) / 100,
    0
  );
}

/** Percent of the production used at home, or null when the site does not look like one home. */
export function estimateSelfUsePercent(site: SelfUseSite): number | null {
  if (!(site.systemSizeKw > 0) || site.systemSizeKw > MAX_HOME_SYSTEM_KW) return null;
  const produced = site.systemSizeKw * yearlyYieldPerKw(site.latitude);
  const country = site.countryCode ?? COUNTRY_BY_TIME_ZONE[site.timezone] ?? "";
  const consumed = (HOME_CONSUMPTION_KWH[country] ?? OTHER_HOME_CONSUMPTION_KWH) + (site.hasEv ? EV_KWH : 0);

  const direct = produced / (1 + CURVE_FACTOR * Math.pow(produced / consumed, CURVE_POWER));
  const usable = usableBatteryKwh(site);
  // A battery moves only energy that is left over, and only as much as the home still buys.
  const stored = Math.max(0, Math.min(usable * BATTERY_DAILY_USE * 365, produced - direct, consumed - direct));
  return Math.round(((direct + stored) / produced) * 100);
}
