import { corners, insetPlan, iso, pathOf, planOutline, slabOf, type Flat, type Plan, type Point3 } from "@/components/iso/iso-kit";
import { lineOf, v3, viewerOf } from "./poly";
import { ARCH_HALF, ARCH_R, ARCH_Y0, ARCH_Y1, P, PEDESTAL_D, PEDESTAL_H, PEDESTAL_W, at, onArch } from "./view";

/** The sun's track: a half-ring rail on two pedestals, with an hour tick per hour of daylight. */

const RAD = Math.PI / 180;
const solid = (plan: Plan, z: number, h: number, steps = 6, bevel = 0) => slabOf(plan, z, h, P, steps, bevel);
const line = (a: Point3, b: Point3) => lineOf(a, b, P);
const join = (paths: string[]) => paths.filter(Boolean).join("");

const ARCH_STEPS = 72;
const R_IN = ARCH_R - ARCH_HALF;
const R_OUT = ARCH_R + ARCH_HALF;

function archArt() {
  const view = viewerOf(P);
  type Quad = { d: string; depth: number; shade: number; top: boolean };
  const quads: Quad[] = [];
  const outerBack: string[] = [];
  const innerBack: string[] = [];
  for (let i = 0; i < ARCH_STEPS; i++) {
    const f0 = i / ARCH_STEPS;
    const f1 = (i + 1) / ARCH_STEPS;
    const mid = (f0 + f1) / 2;
    const a = Math.PI * mid;
    const outward: Point3 = [-Math.cos(a), 0, Math.sin(a)];
    for (const side of ["outer", "inner"] as const) {
      const r = side === "outer" ? R_OUT : R_IN;
      const normal = side === "outer" ? outward : v3.mul(outward, -1);
      if (v3.dot(normal, view) <= 0) continue;
      const pts = [onArch(f0, r, ARCH_Y1), onArch(f1, r, ARCH_Y1), onArch(f1, r, ARCH_Y0), onArch(f0, r, ARCH_Y0)];
      const centre = onArch(mid, r, (ARCH_Y0 + ARCH_Y1) / 2);
      const depth = (centre[0] * view[0] + centre[1] * view[1]) + centre[2] * view[2];
      const top = normal[2] > 0.6;
      const lit = ((normal[0] * -Math.sin(50 * RAD) + 0) / (Math.abs(normal[0]) || 1) + 1) / 2;
      quads.push({ d: pathOf(pts.map((p) => iso(p, P)), true), depth, shade: Math.min(3, Math.max(0, Math.floor(lit * 4))), top });
      (side === "outer" ? outerBack : innerBack).push(line(onArch(f0, r, ARCH_Y0), onArch(f1, r, ARCH_Y0)));
    }
  }
  quads.sort((p, q) => p.depth - q.depth);
  const frontFace: Flat[] = [];
  for (let i = 0; i <= ARCH_STEPS; i++) frontFace.push(iso(onArch(i / ARCH_STEPS, R_OUT), P));
  for (let i = ARCH_STEPS; i >= 0; i--) frontFace.push(iso(onArch(i / ARCH_STEPS, R_IN), P));
  const arc = (r: number) => pathOf(Array.from({ length: ARCH_STEPS + 1 }, (_, i) => iso(onArch(i / ARCH_STEPS, r), P)));
  // Hour ticks on the front face, one per hour from 06:00 to 18:00, major every three.
  const minor: string[] = [];
  const major: string[] = [];
  for (let h = 0; h <= 12; h++) {
    const f = h / 12;
    const big = h % 3 === 0;
    (big ? major : minor).push(line(onArch(f, R_OUT, ARCH_Y1), onArch(f, R_OUT - (big ? 4.2 : 2.6), ARCH_Y1)));
  }
  const ends = [0, 1].map((f) => line(onArch(f, R_IN, ARCH_Y1), onArch(f, R_OUT, ARCH_Y1)));
  return {
    quads,
    front: pathOf(frontFace, true),
    outerFront: arc(R_OUT),
    innerFront: arc(R_IN),
    outerBack: join(outerBack),
    innerBack: join(innerBack),
    ends: join(ends),
    minor: join(minor),
    major: join(major),
  };
}

const ARCH_PEDESTALS: Plan[] = [0, 1].map((f) => {
  const [x] = onArch(f);
  return { x: x - PEDESTAL_W / 2, y: (ARCH_Y0 + ARCH_Y1) / 2 - PEDESTAL_D / 2, w: PEDESTAL_W, d: PEDESTAL_D, r: 1.5 };
});

export const ARCH = {
  ...archArt(),
  pedestals: ARCH_PEDESTALS.map((plan) => solid(plan, 0, PEDESTAL_H, 4, 0.8)),
  pedestalScrews: ARCH_PEDESTALS.flatMap((plan) => corners(plan, 2.4).map(([x, y]) => at([x, y, PEDESTAL_H]))),
  pedestalGrooves: join(ARCH_PEDESTALS.map((plan) => planOutline(insetPlan(plan, 4.5), PEDESTAL_H, P))),
};

