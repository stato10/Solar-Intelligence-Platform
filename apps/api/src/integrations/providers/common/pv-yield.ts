/**
 * Pure model of what a home system makes from the sun it gets (ADR-0020). The
 * same published steps as PVGIS, so a figure from here means the same as one
 * from there: reflection at the glass, panel temperature, then power at that
 * light level and temperature.
 */
import { planeOfArrayIrradiance, sunPosition, type HorizontalIrradiance } from "./solar-geometry";

const RAD = Math.PI / 180;

export interface PanelPlane {
  /** From horizontal, degrees. */
  tilt: number;
  /** From north, degrees (180 = south). */
  azimuth: number;
}

export interface HourWeather extends HorizontalIrradiance {
  temperatureC: number;
  /** At 10 m, m/s. */
  windMs: number;
}

/** Angular loss of ordinary glass, a little dusty (Martin & Ruiz 2001, a_r). */
const GLASS_AR = 0.16;
/** Panel cooling of free-standing crystalline silicon (Faiman model, Koehl et al. 2011), W/m²K. */
const U0 = 26.9;
const U1 = 6.2;
/** Crystalline silicon power at low light and heat (Huld et al. 2011, the PVGIS 5 values). */
const K = [-0.017237, -0.040465, -0.004702, 0.000149, 0.00017, 0.000005];

/** Share of a beam that enters the glass at this cosine of incidence. */
function beamTransmission(cosIncidence: number): number {
  if (cosIncidence <= 0) return 0;
  return (1 - Math.exp(-cosIncidence / GLASS_AR)) / (1 - Math.exp(-1 / GLASS_AR));
}

/** DC power per installed kW, in kW, before the owner's system losses. */
export function powerPerKw(weather: HourWeather, instant: Date, latitude: number, longitude: number, plane: PanelPlane): number {
  const sun = sunPosition(instant, latitude, longitude);
  const onPanel = planeOfArrayIrradiance(weather, sun, plane);
  if (onPanel <= 0) return 0;
  const diffuse = planeOfArrayIrradiance({ ...weather, bni: 0 }, sun, plane);
  const beam = onPanel - diffuse;
  const cosIncidence =
    Math.cos(sun.zenithDeg * RAD) * Math.cos(plane.tilt * RAD) +
    Math.sin(sun.zenithDeg * RAD) * Math.sin(plane.tilt * RAD) * Math.cos((sun.azimuthDeg - plane.azimuth) * RAD);
  // Diffuse light comes from every side; about 60° stands for its mean angle.
  const entering = (beam * beamTransmission(cosIncidence) + diffuse * beamTransmission(0.5)) / 1000;
  if (entering <= 0) return 0;

  const panelC = weather.temperatureC + onPanel / (U0 + U1 * Math.max(weather.windMs, 0));
  const t = panelC - 25;
  const ln = Math.log(entering);
  const efficiency = 1 + K[0] * ln + K[1] * ln * ln + t * (K[2] + K[3] * ln + K[4] * ln * ln) + K[5] * t * t;
  // The polynomial turns negative in very weak light, where nothing is produced.
  return Math.max(entering * efficiency, 0);
}
