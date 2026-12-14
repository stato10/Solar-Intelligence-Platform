import { cameraOf, iso, pathOf, SHADES, type Flat, type Point3, type Projection, type SolidPaths } from "@/components/iso/iso-kit";

/**
 * Convex blocks at any angle (the tilted panel, the lamp on the arch), shaded
 * by the kit's rules: faces pointing up take the top tone, side faces take one
 * of the four shades by how they face the light.
 */

type Vec = Point3;
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec): Vec => mul(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));

export const v3 = { sub, add, mul, dot, cross, unit };

/** Direction toward the viewer, in world space. */
export function viewerOf(projection: Projection): Vec {
  const { sinA, cosA, sinE, cosE } = cameraOf(projection);
  return [cosA * cosE, sinA * cosE, sinE];
}

function hull(points: Flat[]): Flat[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: Flat, a: Flat, b: Flat) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Flat[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && turn(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Flat[] = [];
  for (const p of sorted.reverse()) {
    while (upper.length >= 2 && turn(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * A box from an origin and three edge vectors (any orientation).
 * Returns kit SolidPaths, so it paints with <Solid>.
 */
export function blockOf(origin: Vec, ex: Vec, ey: Vec, ez: Vec, projection: Projection): SolidPaths {
  const c = (i: number, j: number, k: number) => add(add(add(origin, mul(ex, i)), mul(ey, j)), mul(ez, k));
  const center = c(0.5, 0.5, 0.5);
  // Six faces as corner loops.
  const faces: Vec[][] = [
    [c(0, 0, 0), c(0, 1, 0), c(0, 1, 1), c(0, 0, 1)],
    [c(1, 0, 0), c(1, 0, 1), c(1, 1, 1), c(1, 1, 0)],
    [c(0, 0, 0), c(0, 0, 1), c(1, 0, 1), c(1, 0, 0)],
    [c(0, 1, 0), c(1, 1, 0), c(1, 1, 1), c(0, 1, 1)],
    [c(0, 0, 0), c(1, 0, 0), c(1, 1, 0), c(0, 1, 0)],
    [c(0, 0, 1), c(0, 1, 1), c(1, 1, 1), c(1, 0, 1)],
  ];
  const view = viewerOf(projection);
  const { sinA, cosA } = cameraOf(projection);
  const light: Vec = [-sinA, cosA, 0];
  const buckets: string[][] = Array.from({ length: SHADES }, () => []);
  const tops: string[] = [];
  const visibleEdges = new Map<string, number>();
  const key = (a: Vec, b: Vec) => {
    const s = (p: Vec) => p.map((n) => n.toFixed(3)).join(",");
    return [s(a), s(b)].sort().join("|");
  };
  const edgePoints = new Map<string, [Vec, Vec]>();
  for (const face of faces) {
    const mid = mul(face.reduce((sum, p) => add(sum, p), [0, 0, 0] as Vec), 1 / face.length);
    let normal = unit(cross(sub(face[1]!, face[0]!), sub(face[2]!, face[0]!)));
    if (dot(normal, sub(mid, center)) < 0) normal = mul(normal, -1);
    if (dot(normal, view) <= 1e-6) continue;
    const d = pathOf(face.map((p) => iso(p, projection)), true);
    if (normal[2] > 0.6) tops.push(d);
    else {
      const flat = Math.hypot(normal[0], normal[1]) || 1;
      const lit = ((normal[0] * light[0] + normal[1] * light[1]) / flat + 1) / 2;
      buckets[Math.min(SHADES - 1, Math.max(0, Math.floor(lit * SHADES)))]!.push(d);
    }
    for (let i = 0; i < face.length; i++) {
      const a = face[i]!;
      const b = face[(i + 1) % face.length]!;
      const k = key(a, b);
      visibleEdges.set(k, (visibleEdges.get(k) ?? 0) + 1);
      edgePoints.set(k, [a, b]);
    }
  }
  const all = faces.flat().map((p) => iso(p, projection));
  const outline = hull(all);
  const crease: string[] = [];
  for (const [k, count] of visibleEdges) {
    if (count < 2) continue;
    const [a, b] = edgePoints.get(k)!;
    crease.push(pathOf([iso(a, projection), iso(b, projection)]));
  }
  return {
    fill: pathOf(outline, true),
    outline: pathOf(outline, true),
    crease: crease.join(""),
    top: tops.join(""),
    shades: buckets.map((list) => list.join("")),
  };
}

/** A line on a plane, between two world points. */
export const lineOf = (a: Vec, b: Vec, projection: Projection) => pathOf([iso(a, projection), iso(b, projection)]);
