import {
  corners,
  cylinder,
  haloOf,
  insetPlan,
  iso,
  knurl,
  onTop,
  pathOf,
  planOutline,
  radialTicks,
  ring,
  slabOf,
  type Flat,
  type Plan,
  type Point3,
  type SolidPaths,
} from "@/components/iso/iso-kit";
import { blockOf, lineOf, v3 } from "./poly";
import {
  BASE,
  BASE_H,
  CELL_COLS,
  CELL_ROWS,
  FOOT_H,
  FRAME_W,
  GLASS_N,
  HIGH_Y,
  HIGH_Z,
  INVERTER,
  INVERTER_H,
  LOW_Y,
  LOW_Z,
  METER_C,
  METER_FROM,
  METER_H,
  METER_R,
  METER_SPAN,
  P,
  PANEL_T,
  PANEL_X0,
  PANEL_X1,
  POST,
  POST_BACK_Y,
  POST_FRONT_Y,
  POST_XS,
  SLANT,
  THERMO_C,
  THERMO_R,
  THERMO_SCALE_Z0,
  THERMO_SCALE_Z1,
  THERMO_Z0,
  THERMO_Z1,
  at,
  onGlass,
  undersideZ,
} from "./view";
import { DUST_MAX } from "./model";

const RAD = Math.PI / 180;
const solid = (plan: Plan, z: number, h: number, steps = 6, bevel = 0) => slabOf(plan, z, h, P, steps, bevel);
const round = (cx: number, cy: number, r: number, z: number, h: number, steps = 32) => cylinder(cx, cy, r, z, h, P, steps);
const line = (a: Point3, b: Point3) => lineOf(a, b, P);
const join = (paths: string[]) => paths.filter(Boolean).join("");
const square = (cx: number, cy: number, size: number, r = 1): Plan => ({ x: cx - size / 2, y: cy - size / 2, w: size, d: size, r });

/** Deterministic scatter (no Math.random: server and client must agree). */
function scatter(index: number, salt: number) {
  const s = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// ── Bench ────────────────────────────────────────────────────────────────
const FEET = corners(BASE, 20);
const BASE_SCREWS = corners(BASE, 8);
const LABEL: Plan = { x: BASE.x + 16, y: BASE.y + BASE.d - 22, w: 52, d: 12, r: 2 };

export const BENCH = {
  halo: haloOf(BASE, -BASE_H - FOOT_H, BASE_H, P),
  feet: FEET.map(([x, y]) => [round(x, y, 7, -BASE_H - FOOT_H, 1.6), round(x, y, 5.5, -BASE_H - FOOT_H + 1.6, FOOT_H - 1.6)]),
  slab: solid(BASE, -BASE_H, BASE_H, 8, 1.6),
  groove: planOutline(insetPlan(BASE, 4.5), 0, P),
  screws: BASE_SCREWS.map(([x, y]) => at([x, y, 0])),
  screwRings: join(BASE_SCREWS.map(([x, y]) => ring(x, y, 2.2, 0, P, 16))),
  label: solid(LABEL, 0, 0.8, 4),
  labelLine: planOutline(insetPlan(LABEL, 1.6), 0.8, P),
  labelRule: join([0, 1, 2].map((row) => onTop([[LABEL.x + 8, LABEL.y + 3.6 + row * 2.4], [LABEL.x + (row === 1 ? 30 : 42), LABEL.y + 3.6 + row * 2.4]], 0.8, P))),
  labelScrews: [at([LABEL.x + 3.5, LABEL.y + LABEL.d / 2, 0.8]), at([LABEL.x + LABEL.w - 3.5, LABEL.y + LABEL.d / 2, 0.8])],
};

// ── Mount: four posts, two side rails, a back rail ──────────────────────
const postTop = (y: number) => undersideZ(y + POST / 2) - 0.2;
const POSTS = POST_XS.flatMap((x) => [
  { x, y: POST_BACK_Y, top: postTop(POST_BACK_Y) },
  { x, y: POST_FRONT_Y, top: postTop(POST_FRONT_Y) },
]);

export const MOUNT = {
  pads: POSTS.map(({ x, y }) => solid(square(x, y, 10, 1.5), 0, 1.6, 4)),
  padScrews: POSTS.flatMap(({ x, y }) => [at([x - 3.4, y + 3.4, 1.6]), at([x + 3.4, y - 3.4, 1.6])]),
  posts: POSTS.map(({ x, y, top }) => ({ y, paths: solid(square(x, y, POST, 0.8), 1.6, top - 1.6, 4) })),
  sideRails: POST_XS.map((x) => solid({ x: x - 1.5, y: POST_BACK_Y, w: 3, d: POST_FRONT_Y - POST_BACK_Y, r: 0.6 }, 11, 3.5, 3)),
  backRail: solid({ x: POST_XS[0], y: POST_BACK_Y - 1.5, w: POST_XS[1] - POST_XS[0], d: 3, r: 0.6 }, 32, 3.5, 3),
  backRailScrews: POST_XS.map((x) => at([x + (x < 0 ? 4 : -4), POST_BACK_Y + 1.5, 35.5])),
};

// ── Panel ───────────────────────────────────────────────────────────────
const ALONG: Point3 = [PANEL_X1 - PANEL_X0, 0, 0];
const UP_SLANT: Point3 = [0, HIGH_Y - LOW_Y, HIGH_Z - LOW_Z];
const THICK: Point3 = v3.mul(GLASS_N, PANEL_T);
const PANEL_ORIGIN = v3.sub([PANEL_X0, LOW_Y, LOW_Z], THICK);

const FU = FRAME_W / (PANEL_X1 - PANEL_X0);
const FV = FRAME_W / SLANT;
const glassLine = (a: [number, number], b: [number, number]) => line(onGlass(a[0], a[1]), onGlass(b[0], b[1]));

function cells() {
  const gaps: string[] = [];
  const bars: string[] = [];
  for (let c = 1; c < CELL_COLS; c++) {
    const u = FU + ((1 - 2 * FU) * c) / CELL_COLS;
    gaps.push(glassLine([u, FV], [u, 1 - FV]));
  }
  for (let r = 1; r < CELL_ROWS; r++) {
    const v = FV + ((1 - 2 * FV) * r) / CELL_ROWS;
    gaps.push(glassLine([FU, v], [1 - FU, v]));
  }
  const cellW = (1 - 2 * FU) / CELL_COLS;
  for (let c = 0; c < CELL_COLS; c++) {
    for (const k of [1 / 3, 2 / 3]) {
      const u = FU + cellW * (c + k);
      bars.push(glassLine([u, FV], [u, 1 - FV]));
    }
  }
  return { gaps: join(gaps), bars: join(bars) };
}

const CELLS = cells();
const frameInner = [onGlass(FU, FV), onGlass(1 - FU, FV), onGlass(1 - FU, 1 - FV), onGlass(FU, 1 - FV)];

// Junction box on the panel's right end, and its gland.
const JB_V = 0.42;
const JB_AT = onGlass(1, JB_V, -PANEL_T / 2);
const JB_ORIGIN: Point3 = [PANEL_X1, JB_AT[1] - 5, JB_AT[2] - 4.5];

export const PANEL = {
  body: blockOf(PANEL_ORIGIN, ALONG, UP_SLANT, THICK, P),
  frameInner: pathOf(frameInner.map((p) => iso(p, P)), true),
  gaps: CELLS.gaps,
  bars: CELLS.bars,
  frameScrews: [onGlass(FU / 2, 0.5), onGlass(1 - FU / 2, 0.5), onGlass(0.5, 1 - FV / 2), onGlass(0.5, FV / 2)].map((p) => iso(p, P)),
  box: blockOf(JB_ORIGIN, [6, 0, 0], [0, 10, 0], [0, 0, 9], P),
  boxLine: line([PANEL_X1 + 6, JB_ORIGIN[1] + 2, JB_ORIGIN[2] + 9], [PANEL_X1 + 6, JB_ORIGIN[1] + 2, JB_ORIGIN[2]]),
  gland: round(PANEL_X1 + 3, JB_ORIGIN[1] + 6.5, 1.8, JB_ORIGIN[2] - 3, 3, 16),
  cableStart: [PANEL_X1 + 3, JB_ORIGIN[1] + 6.5, JB_ORIGIN[2] - 3] as Point3,
};

/** Dust positions on the glass, the first `dustCount` of them are shown. */
export const DUST: Flat[] = Array.from({ length: DUST_MAX }, (_, i) => {
  const u = FU + 0.01 + (1 - 2 * FU - 0.02) * scatter(i, 1);
  // Dust settles low on a tilted panel: bias toward the bottom edge.
  const v = FV + 0.01 + (1 - 2 * FV - 0.02) * Math.pow(scatter(i, 2), 1.8);
  return iso(onGlass(u, v, 0.05), P);
});

// ── Inverter ────────────────────────────────────────────────────────────
const INV_TOP = INVERTER_H;
function fins() {
  const out: string[] = [];
  for (let i = 1; i <= 7; i++) {
    const y = INVERTER.y + 4 + i * ((INVERTER.d - 8) / 8);
    out.push(onTop([[INVERTER.x + 4, y], [INVERTER.x + INVERTER.w - 4, y]], INV_TOP, P));
  }
  return join(out);
}
const INV_PLATE: Plan = { x: INVERTER.x + 4, y: INVERTER.y + 4, w: INVERTER.w - 8, d: INVERTER.d - 8, r: 1 };
const INV_FRONT = INVERTER.y + INVERTER.d;

export const INVERTER_ART = {
  halo: haloOf(insetPlan(INVERTER, -2), 0, 0.1, P),
  feet: solid(insetPlan(INVERTER, -2), 0, 2, 4),
  body: solid(INVERTER, 2, INV_TOP - 2, 4, 1),
  plateLine: planOutline(INV_PLATE, INV_TOP, P),
  fins: fins(),
  screws: corners(INVERTER, 2.2).map(([x, y]) => at([x, y, INV_TOP])),
  // Status window and two vents on the front face.
  window: pathOf([[INVERTER.x + 6, INV_FRONT, 22], [INVERTER.x + 20, INV_FRONT, 22], [INVERTER.x + 20, INV_FRONT, 15], [INVERTER.x + 6, INV_FRONT, 15]].map((p) => at(p as Point3)), true),
  led: at([INVERTER.x + 26, INV_FRONT, 19]),
  // Vents as closed slots, so every line ends on itself.
  vents: join([7.2, 10.4].map((z) => pathOf([[INVERTER.x + 6, INV_FRONT, z], [INVERTER.x + INVERTER.w - 6, INV_FRONT, z], [INVERTER.x + INVERTER.w - 6, INV_FRONT, z + 1.4], [INVERTER.x + 6, INV_FRONT, z + 1.4]].map((p) => at(p as Point3)), true))),
  cableIn: [INVERTER.x + 30, INV_FRONT, 5] as Point3,
  cableOut: [INVERTER.x + INVERTER.w, INVERTER.y + INVERTER.d - 7, 9] as Point3,
};

// ── kWh meter ───────────────────────────────────────────────────────────
const [MX, MY] = METER_C;
const METER_TOP = METER_H;
const DIAL_FROM = METER_FROM * RAD;
const DIAL_SPAN = METER_SPAN * RAD;
const TICKS = radialTicks(MX, MY, METER_R - 3.2, 20, 5, METER_TOP + 1.2, [1.4, 3], P, DIAL_FROM, DIAL_SPAN);

export const METER = {
  halo: haloOf(square(MX, MY, METER_R * 2 + 4, METER_R + 2), 0, 0.1, P),
  foot: round(MX, MY, METER_R + 2, 0, 2),
  body: round(MX, MY, METER_R, 2, METER_TOP - 2),
  bezel: round(MX, MY, METER_R - 1.4, METER_TOP, 1.2),
  knurl: knurl(MX, MY, METER_R, 2.4, METER_TOP - 0.4, 64, P),
  minor: TICKS.minor,
  major: TICKS.major,
  hub: round(MX, MY, 1.8, METER_TOP + 1.2, 1.2, 16),
  face: METER_TOP + 1.2,
  // Enters on the side the viewer sees, low on the body.
  cableIn: [MX - METER_R * 0.35, MY + METER_R * 0.94, 4] as Point3,
};


// ── Thermometer: heat loss gauge ────────────────────────────────────────
const [TX, TY] = THERMO_C;
const SCALE: Plan = { x: TX + THERMO_R + 0.4, y: TY - 3, w: 5, d: 6, r: 0.6 };
const scaleFront = SCALE.y + SCALE.d;
function thermoTicks() {
  const minor: string[] = [];
  const major: string[] = [];
  for (let i = 0; i <= 10; i++) {
    const z = THERMO_SCALE_Z0 + ((THERMO_SCALE_Z1 - THERMO_SCALE_Z0) * i) / 10;
    const big = i % 5 === 0;
    (big ? major : minor).push(line([SCALE.x, scaleFront, z], [SCALE.x + (big ? 3.4 : 2), scaleFront, z]));
  }
  return { minor: join(minor), major: join(major) };
}
const TT = thermoTicks();

export const THERMO = {
  halo: haloOf(square(TX, TY, 18, 9), 0, 0.1, P),
  foot: round(TX, TY, 8, 0, 2.4),
  footRing: ring(TX, TY, 6, 2.4, P, 32),
  bulb: round(TX, TY, 4.6, 2.4, THERMO_Z0 - 2.4),
  tube: round(TX, TY, THERMO_R, THERMO_Z0, THERMO_Z1 - THERMO_Z0, 24),
  cap: round(TX, TY, THERMO_R + 0.6, THERMO_Z1, 2.4, 24),
  scale: solid(SCALE, THERMO_Z0 + 2, THERMO_Z1 - THERMO_Z0 - 4, 3),
  minor: TT.minor,
  major: TT.major,
};

// ── Cables (wires whose ends land on parts) ─────────────────────────────
export const CABLES = {
  panelToInverter: {
    from: at(PANEL.cableStart),
    via: [at([PANEL.cableStart[0], PANEL.cableStart[1], 1.4]), at([INVERTER_ART.cableIn[0], PANEL.cableStart[1], 1.4]), at([INVERTER_ART.cableIn[0], INVERTER_ART.cableIn[1] + 4, 1.4])] as Flat[],
    to: at(INVERTER_ART.cableIn),
  },
  inverterToMeter: {
    from: at(INVERTER_ART.cableOut),
    via: [
      at([INVERTER_ART.cableOut[0] + 4, INVERTER_ART.cableOut[1], 1.4]),
      at([INVERTER_ART.cableOut[0] + 4, METER.cableIn[1], 1.4]),
      at([METER.cableIn[0] - 4, METER.cableIn[1], 1.4]),
    ] as Flat[],
    to: at(METER.cableIn),
  },
};

export type { SolidPaths };
