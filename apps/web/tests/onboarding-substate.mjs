/* The dashboard's state (preview, no inverter, waiting, paused, live): "live"
   needs a connected inverter with a recent reading (TECH_DEBT X61). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/lib/view-models/onboarding.ts');
const code = ts.transpileModule(fs.readFileSync(file, 'utf8'),
  {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
const exports = {};
vm.runInNewContext(code, {exports});
const {deriveOnboardingSubstate, shouldReplaceHero} = exports;

const nowMs = Date.parse('2026-12-25T12:00:00Z');
const hoursAgo = (hours) => new Date(nowMs - hours * 3_600_000).toISOString();
const state = (telemetry, extra = {}) => deriveOnboardingSubstate(
  {isAuthenticated: true, activeSiteId: 'mine', dataSiteId: 'mine', telemetry, nowMs, ...extra});
const inverter = (lastReadingAt, status = 'active') => ({status, lastReadingAt});

// No inverter: never live, however fresh the calculation is.
assert.equal(state({status: null, lastReadingAt: null}), 'never-synced');
assert.equal(state(inverter(hoursAgo(1), 'disconnected')), 'never-synced');
assert.equal(state(undefined), 'never-synced', 'an unknown connection is not claimed to be live');

assert.equal(state(inverter(null)), 'awaiting-reading');
assert.equal(state(inverter(null, 'error')), 'awaiting-reading');

assert.equal(state(inverter(hoursAgo(1))), 'live');
assert.equal(state(inverter(hoursAgo(15))), 'live', 'a winter night without uploads');
assert.equal(state(inverter(hoursAgo(3), 'error')), 'live', 'one failed sync after a recent reading');
assert.equal(state(inverter(hoursAgo(25))), 'stale-telemetry');

// Who is looking comes first.
assert.equal(state(inverter(hoursAgo(1)), {isAuthenticated: false}), 'anonymous');
assert.equal(state(inverter(hoursAgo(1)), {activeSiteId: undefined}), 'no-site');
// The preview's numbers under a cookie left by another account (X63).
assert.equal(state(undefined, {dataSiteId: 'site-demo-001'}), 'no-site');

// Only a site that has reported keeps its hero.
for (const s of ['anonymous', 'no-site', 'never-synced', 'awaiting-reading']) assert.equal(shouldReplaceHero(s), true, s);
for (const s of ['stale-telemetry', 'live']) assert.equal(shouldReplaceHero(s), false, s);

console.log('onboarding substate tests: ok');
