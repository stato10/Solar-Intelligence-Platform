import { fitProjection, iso, type Plan, type Point3 } from "@/components/iso/iso-kit";

/**
 * World layout for the solar anatomy figure, in units of about 1 px.
 * x runs along the bench, y toward the viewer, z up. The camera looks from +x +y.
 */

export const WIDTH = 600;
export const HEIGHT = 400;
export const AZIMUTH = 50;
const PAD = 26;

// Bench
export const BASE: Plan = { x: -172, y: -70, w: 334, d: 150, r: 9 };
export const BASE_H = 9;
export const FOOT_H = 5;

// Panel: a 140 × 72 module tilted 30° toward +y, 3 thick, on four posts.
export const PANEL_X0 = -100;
export const PANEL_X1 = 40;
export const TILT = 30;
export const SLANT = 72;
export const PANEL_T = 3;
export const LOW_Y = 28;
export const LOW_Z = 24;
const T = (TILT * Math.PI) / 180;
export const HIGH_Y = LOW_Y - SLANT * Math.cos(T);
export const HIGH_Z = LOW_Z + SLANT * Math.sin(T);
/** Unit normal of the glass, pointing up and toward the viewer. */
export const GLASS_N: Point3 = [0, Math.sin(T), Math.cos(T)];
export const FRAME_W = 3;
export const CELL_COLS = 10;
export const CELL_ROWS = 4;

export const POST = 5;
export const POST_XS = [-88, 28] as const;
export const POST_FRONT_Y = 23;
export const POST_BACK_Y = -29;

// The sun's track: a half-ring rail in the x–z plane in front of the panel.
export const ARCH_CX = -30;
export const ARCH_Y0 = 59.5;
export const ARCH_Y1 = 64.5;
export const ARCH_Z = 9;
export const ARCH_R = 125;
export const ARCH_HALF = 3;
export const PEDESTAL_W = 16;
export const PEDESTAL_D = 12;
export const PEDESTAL_H = 9;

// Inverter, meter, thermometer
export const INVERTER: Plan = { x: 62, y: -44, w: 38, d: 30, r: 2 };
export const INVERTER_H = 30;
export const METER_C: [number, number] = [128, 8];
export const METER_R = 17;
export const METER_H = 8;
export const METER_SPAN = 270;
export const METER_FROM = 135;
export const THERMO_C: [number, number] = [-140, 4];
export const THERMO_R = 3;
export const THERMO_Z0 = 12;
export const THERMO_Z1 = 74;
export const THERMO_SCALE_Z0 = 16;
export const THERMO_SCALE_Z1 = 68;

const box = ({ x, y, w, d }: Plan, z0: number, z1: number): Point3[] => {
  const out: Point3[] = [];
  for (const px of [x, x + w]) for (const py of [y, y + d]) for (const z of [z0, z1]) out.push([px, py, z]);
  return out;
};

export const P = fitProjection(
  [
    ...box(BASE, -BASE_H - FOOT_H, 0),
    [ARCH_CX, ARCH_Y1, ARCH_Z + ARCH_R + ARCH_HALF + 12],
    [ARCH_CX - ARCH_R - ARCH_HALF, ARCH_Y1, ARCH_Z + 30],
    [ARCH_CX + ARCH_R + ARCH_HALF, ARCH_Y1, ARCH_Z + 30],
    [THERMO_C[0], THERMO_C[1], THERMO_Z1 + 4],
  ],
  WIDTH,
  HEIGHT,
  { pad: PAD, azimuth: AZIMUTH },
);

export const at = (point: Point3) => iso(point, P);

/** A point on the glass: u along the panel (0 → 1), v up the slant (0 → 1). */
export function onGlass(u: number, v: number, lift = 0): Point3 {
  return [
    PANEL_X0 + (PANEL_X1 - PANEL_X0) * u,
    LOW_Y + (HIGH_Y - LOW_Y) * v + GLASS_N[1] * lift,
    LOW_Z + (HIGH_Z - LOW_Z) * v + GLASS_N[2] * lift,
  ];
}

/** Height of the panel's underside above the floor at a given y. */
export function undersideZ(y: number) {
  const plane = GLASS_N[1] * LOW_Y + GLASS_N[2] * LOW_Z - PANEL_T;
  return (plane - GLASS_N[1] * y) / GLASS_N[2];
}

/** A point on the sun's track at day fraction f (0 sunrise on the left, 1 sunset on the right). */
export function onArch(f: number, radius = ARCH_R, y = ARCH_Y1): Point3 {
  const a = Math.PI * f;
  return [ARCH_CX - radius * Math.cos(a), y, ARCH_Z + radius * Math.sin(a)];
}
