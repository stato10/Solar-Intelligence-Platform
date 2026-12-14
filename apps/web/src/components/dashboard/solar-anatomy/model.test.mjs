// Run: node --test apps/web/src/components/dashboard/solar-anatomy/model.test.mjs
// (Node 22 strips the types from model.ts; no test framework needed.)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DUST_MAX,
  dustCount,
  energyShareBy,
  heatColumn,
  hourReadout,
  normalise,
  partReadout,
  powerShareAt,
  producedBy,
  restingReadout,
} from "./model.ts";

const site = { dailyKwh: 42.6, soilingLossPercent: 4.2, heatLossPercent: 6.3 };

test("the day's energy adds up to the forecast", () => {
  assert.equal(producedBy(site, 6), 0);
  assert.equal(producedBy(site, 18), 42.6);
  assert.ok(Math.abs(energyShareBy(12) - 0.5) < 1e-12, "half the energy by solar noon");
  assert.equal(producedBy(site, 4), 0, "nothing before sunrise");
  assert.equal(producedBy(site, 21), 42.6, "nothing more after sunset");
});

test("output peaks at noon and is zero at the ends of the day", () => {
  assert.ok(Math.abs(powerShareAt(12) - 1) < 1e-12);
  assert.ok(powerShareAt(6) < 1e-12);
  assert.ok(powerShareAt(18) < 1e-12);
});

test("readouts carry the site's numbers", () => {
  assert.equal(restingReadout(site), "42.6 kWh forecast today");
  assert.equal(hourReadout(site, 15.5), "15:30 · 38.2 of 42.6 kWh");
  assert.equal(partReadout(site, "dust", 12), "Dust on the glass · −4.2%");
  assert.equal(partReadout(site, "heat", 12), "Heat in the cells · −6.3%");
});

test("dust and heat gauges stay inside their scales", () => {
  assert.equal(dustCount(0), 0);
  assert.equal(dustCount(4.2), 59);
  assert.equal(dustCount(500), DUST_MAX);
  assert.equal(heatColumn(6.3), 0.63);
  assert.equal(heatColumn(40), 1);
  assert.equal(heatColumn(-3), 0);
});

test("bad input never reaches the art", () => {
  const clean = normalise({ dailyKwh: Number.NaN, soilingLossPercent: -2, heatLossPercent: 250 });
  assert.deepEqual(clean, { dailyKwh: 0, soilingLossPercent: 0, heatLossPercent: 100 });
});
