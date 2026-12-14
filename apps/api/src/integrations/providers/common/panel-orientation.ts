/**
 * Panel azimuth in the south-based convention PVGIS (`aspect`) and Open-Meteo
 * (`azimuth`) both use: 0 = south, -90 = east, 90 = west. Our domain stores
 * azimuth from north (180 = south). One helper so the typical-day expectation
 * and the period baseline always model the same plane.
 */
export function toSouthBasedAzimuth(azimuthFromNorth: number): number {
  return ((azimuthFromNorth - 180 + 540) % 360) - 180;
}

/** Tilt 0-90 and a finite azimuth. */
export function isValidPlane(tilt: unknown, azimuth: unknown): boolean {
  return typeof tilt === "number" && Number.isFinite(tilt) && tilt >= 0 && tilt <= 90 &&
    typeof azimuth === "number" && Number.isFinite(azimuth);
}
