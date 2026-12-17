/**
 * Pure solar geometry for turning horizontal irradiance into plane-of-array
 * irradiance (ADR-0013). Deterministic: the instant is always an argument.
 */

const RAD = Math.PI / 180;

export interface SunPosition {
  /** Angle from the zenith, degrees (90 = on the horizon). */
  zenithDeg: number;
  /** Azimuth from north, clockwise, degrees (180 = south). */
  azimuthDeg: number;
}

/**
 * Sun position by the NOAA "general solar position" approximation
 * (declination and equation of time as Fourier series of the fractional
 * year). Accurate to about 0.5°, which is well inside the hourly averaging
 * error of the transposition.
 */
export function sunPosition(instant: Date, latitude: number, longitude: number): SunPosition {
  const start = Date.UTC(instant.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((instant.getTime() - start) / 86_400_000) + 1;
  const hour = instant.getUTCHours() + instant.getUTCMinutes() / 60 + instant.getUTCSeconds() / 3600;
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (hour - 12) / 24);

  const eqTimeMin =
    229.18 *
    (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);

  const trueSolarMin = hour * 60 + eqTimeMin + 4 * longitude;
  const hourAngle = (trueSolarMin / 4 - 180) * RAD;
  const lat = latitude * RAD;

  const cosZenith = Math.min(
    1,
    Math.max(-1, Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle))
  );
  const zenith = Math.acos(cosZenith);
  // Measured from south, positive west; +180 turns it into "from north, clockwise".
  const fromSouth = Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat));
  const azimuth = (fromSouth / RAD + 180 + 360) % 360;
  return { zenithDeg: zenith / RAD, azimuthDeg: azimuth };
}

/** Ground reflectance used when the site's albedo is unknown (grass/roofs). */
export const DEFAULT_ALBEDO = 0.2;

export interface HorizontalIrradiance {
  /** Global horizontal, W/m². */
  ghi: number;
  /** Diffuse horizontal, W/m². */
  dhi: number;
  /** Direct normal, W/m². */
  bni: number;
}

/**
 * Plane-of-array irradiance, W/m², with the isotropic sky model:
 * beam on the plane + sky diffuse seen by the tilted plane + ground reflection.
 * tilt from horizontal, azimuth from north (180 = south), both in degrees.
 */
export function planeOfArrayIrradiance(
  irradiance: HorizontalIrradiance,
  sun: SunPosition,
  plane: { tilt: number; azimuth: number },
  albedo = DEFAULT_ALBEDO
): number {
  const tilt = plane.tilt * RAD;
  const zenith = sun.zenithDeg * RAD;
  const cosIncidence =
    Math.cos(zenith) * Math.cos(tilt) + Math.sin(zenith) * Math.sin(tilt) * Math.cos((sun.azimuthDeg - plane.azimuth) * RAD);
  const beam = sun.zenithDeg < 90 ? Math.max(irradiance.bni, 0) * Math.max(cosIncidence, 0) : 0;
  const sky = Math.max(irradiance.dhi, 0) * ((1 + Math.cos(tilt)) / 2);
  const ground = Math.max(irradiance.ghi, 0) * albedo * ((1 - Math.cos(tilt)) / 2);
  return beam + sky + ground;
}
