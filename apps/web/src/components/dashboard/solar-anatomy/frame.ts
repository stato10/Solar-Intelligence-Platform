import { iso, lineOnTop, type Flat, type Point3, type SolidPaths } from "@/components/iso/iso-kit";
import { ARCH_HALF, ARCH_R, ARCH_Y0, ARCH_Y1, METER_C, METER_FROM, METER_H, METER_R, METER_SPAN, P, THERMO_C, THERMO_R, THERMO_SCALE_Z0, THERMO_SCALE_Z1, THERMO_Z0, onArch } from "./view";
import { blockOf, v3, viewerOf } from "./poly";

const RAD = Math.PI / 180;
export const METER_DIAL = { cx: METER_C[0], cy: METER_C[1], z: METER_H + 1.2, r: METER_R - 5, from: METER_FROM * RAD, span: METER_SPAN * RAD };

const view = viewerOf(P);
const flatView = Math.hypot(view[0], view[1]);
const front: [number, number] = [THERMO_C[0] + (THERMO_R * view[0]) / flatView, THERMO_C[1] + (THERMO_R * view[1]) / flatView];
export const COLUMN = {
  from: [front[0], front[1], THERMO_Z0] as Point3,
  base: [front[0], front[1], THERMO_SCALE_Z0] as Point3,
  top: [front[0], front[1], THERMO_SCALE_Z1] as Point3,
};

/**
 * Paths for the parts that change shape or angle. Shared by the server (rest
 * pose) and the client loop, so the first paint and the first frame agree.
 */

export interface LampFrame {
  carriage: SolidPaths;
  head: SolidPaths;
  lens: SolidPaths;
  knob: Flat;
}

/** The lamp riding the arch at day fraction f, its lens aimed at the arch centre. */
export function lampAt(f: number): LampFrame {
  const a = Math.PI * f;
  const tangent: Point3 = [Math.sin(a), 0, Math.cos(a)];
  const inward: Point3 = [Math.cos(a), 0, -Math.sin(a)];
  const depth: Point3 = [0, 1, 0];
  const centre = onArch(f, ARCH_R, ARCH_Y0);
  const from = (along: number, radial: number, y: number) =>
    v3.add(v3.add(v3.add(centre, v3.mul(tangent, along)), v3.mul(inward, radial)), v3.mul(depth, y));

  const carriage = blockOf(from(-9, -(ARCH_HALF + 2.4), -2.6), v3.mul(tangent, 18), v3.mul(inward, ARCH_HALF * 2 + 4.8), v3.mul(depth, ARCH_Y1 - ARCH_Y0 + 5.2), P);
  const head = blockOf(from(-6.5, ARCH_HALF + 2.4, -1.2), v3.mul(tangent, 13), v3.mul(inward, 10), v3.mul(depth, ARCH_Y1 - ARCH_Y0 + 2.4), P);
  const lens = blockOf(from(-5.5, ARCH_HALF + 12.4, -0.6), v3.mul(tangent, 11), v3.mul(inward, 1.4), v3.mul(depth, ARCH_Y1 - ARCH_Y0 + 1.2), P);
  const knob = iso(from(0, 0, ARCH_Y1 - ARCH_Y0 + 2.6), P);
  return { carriage, head, lens, knob };
}

/** The meter needle at a share (0 → 1) of today's forecast. */
export function needleAt(share: number) {
  const { cx, cy, z, r, from, span } = METER_DIAL;
  const angle = from + span * Math.min(1, Math.max(0, share));
  const tip: [number, number] = [cx + Math.sin(angle) * r, cy - Math.cos(angle) * r];
  const tail: [number, number] = [cx - Math.sin(angle) * 3, cy + Math.cos(angle) * 3];
  return lineOnTop(tail, tip, z, P);
}

/** The thermometer column up to a share (0 → 1) of its scale. */
export function columnTo(share: number) {
  const s = Math.min(1, Math.max(0, share));
  const top: Point3 = [COLUMN.base[0], COLUMN.base[1], COLUMN.base[2] + (COLUMN.top[2] - COLUMN.base[2]) * s];
  return `M${iso(COLUMN.from, P).join(" ")}L${iso(top, P).join(" ")}`;
}
