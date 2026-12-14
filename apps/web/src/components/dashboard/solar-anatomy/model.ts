/**
 * The model behind the solar anatomy figure. Pure: no DOM, no clock, no imports.
 *
 * Every number the figure shows comes from here, and every number here comes
 * from the dashboard aggregate (forecast, soiling, heat). The only shape this
 * module adds is the daylight curve that spreads the day's forecast over the
 * hours: an idealised clear-sky day, power ∝ sin(π·(h − sunrise)/daylight).
 * The figure's caption says so.
 */

export const SUNRISE = 6;
export const SUNSET = 18;
export const DAYLIGHT = SUNSET - SUNRISE;
/** The thermometer's scale tops out here; a larger heat loss pins at the top. */
export const HEAT_SCALE_PERCENT = 10;
/** Dust dots per percent of soiling loss, and the most the glass can show. */
export const DUST_PER_PERCENT = 14;
export const DUST_MAX = 140;

export interface SolarAnatomyInput {
  /** PVGIS forecast for today, kWh (system losses already applied). */
  dailyKwh: number;
  /** Site soiling estimate, percent of production lost to dust. */
  soilingLossPercent: number;
  /** Site heat estimate, percent of production lost to panel temperature. */
  heatLossPercent: number;
}

const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const finite = (value: number) => (Number.isFinite(value) ? value : 0);

/** Clean the input once so the art never sees NaN or a negative loss. */
export function normalise(input: SolarAnatomyInput): SolarAnatomyInput {
  return {
    dailyKwh: Math.max(0, finite(input.dailyKwh)),
    soilingLossPercent: clamp(finite(input.soilingLossPercent), 0, 100),
    heatLossPercent: clamp(finite(input.heatLossPercent), 0, 100),
  };
}

/** Where the sun is along its arch: 0 at sunrise, 1 at sunset. */
export const dayFraction = (hour: number) => clamp((hour - SUNRISE) / DAYLIGHT, 0, 1);

/** Share of the day's energy produced by `hour` (0 → 1), the integral of the sine day. */
export const energyShareBy = (hour: number) => (1 - Math.cos(Math.PI * dayFraction(hour))) / 2;

/** Instantaneous output relative to solar noon (0 → 1). */
export const powerShareAt = (hour: number) => Math.sin(Math.PI * dayFraction(hour));

export const producedBy = (input: SolarAnatomyInput, hour: number) => input.dailyKwh * energyShareBy(hour);

export const dustCount = (soilingLossPercent: number) =>
  Math.min(DUST_MAX, Math.round(clamp(soilingLossPercent, 0, 100) * DUST_PER_PERCENT));

/** Thermometer column height as a share of its scale (0 → 1). */
export const heatColumn = (heatLossPercent: number) => clamp(heatLossPercent / HEAT_SCALE_PERCENT, 0, 1);

const kwh = (value: number) => (value >= 100 ? value.toFixed(0) : value.toFixed(1));
const pct = (value: number) => value.toFixed(1);

export function clockOf(hour: number) {
  const whole = Math.floor(hour);
  const minutes = Math.floor((hour - whole) * 60);
  return `${String(whole).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** The resting readout, rendered on the server before any motion. */
export const restingReadout = (input: SolarAnatomyInput) => `${kwh(input.dailyKwh)} kWh forecast today`;

/** The live readout while the sun travels: time, then energy so far of the day's forecast. */
export const hourReadout = (input: SolarAnatomyInput, hour: number) =>
  `${clockOf(hour)} · ${kwh(producedBy(input, hour))} of ${kwh(input.dailyKwh)} kWh`;

export type AnatomyPart = "sun" | "dust" | "heat" | "meter";

/** The readout when the reader points at one part. */
export function partReadout(input: SolarAnatomyInput, part: AnatomyPart, hour: number) {
  switch (part) {
    case "dust":
      return `Dust on the glass · −${pct(input.soilingLossPercent)}%`;
    case "heat":
      return `Heat in the cells · −${pct(input.heatLossPercent)}%`;
    case "meter":
      return `Forecast · ${kwh(input.dailyKwh)} kWh today`;
    case "sun":
      return `${clockOf(hour)} · output ${Math.round(powerShareAt(hour) * 100)}% of noon`;
  }
}
