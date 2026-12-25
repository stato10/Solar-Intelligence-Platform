/* The dashboard's state (preview, no inverter, waiting, paused, live): "live"
   needs a connected inverter with a recent reading (TECH_DEBT X61). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const load = (file, modules = {}) => {
  const code = ts.transpileModule(fs.readFileSync(path.join(src, file), 'utf8'),
    {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
  const exports = {};
  vm.runInNewContext(code, {exports, require: (id) => modules[id] ?? {}});
  return exports;
};
const {ONBOARDING_SUBSTATES, deriveOnboardingSubstate, hasOwnSite, isOnboardingSubstate, needsInverter,
  shouldReplaceHero, shouldTagAsEstimated} = load('lib/view-models/onboarding.ts');

const nowMs = Date.parse('2026-12-25T12:00:00Z');
const hoursAgo = (hours) => new Date(nowMs - hours * 3_600_000).toISOString();
const state = (telemetry, extra = {}) => deriveOnboardingSubstate(
  {isAuthenticated: true, activeSiteId: 'mine', dataSiteId: 'mine', telemetry, nowMs, ...extra});
const inverter = (lastReadingAt, status = 'active') => ({status, lastReadingAt});

// No inverter: never live, however fresh the calculation is.
assert.equal(state({status: null, lastReadingAt: null}), 'never-synced');
assert.equal(state(inverter(hoursAgo(1), 'disconnected')), 'never-synced');
assert.equal(state(undefined), 'connection-unknown', 'claimed neither live nor unconnected');

assert.equal(state(inverter(null)), 'awaiting-reading');
assert.equal(state(inverter(null, 'error')), 'connection-error', 'nothing will arrive by waiting');

assert.equal(state(inverter(hoursAgo(1))), 'live');
assert.equal(state(inverter(hoursAgo(15))), 'live', 'a winter night without uploads');
assert.equal(state(inverter(hoursAgo(3), 'error')), 'live', 'one failed sync after a recent reading');
assert.equal(state(inverter(hoursAgo(25))), 'stale-telemetry');

// Who is looking comes first.
assert.equal(state(inverter(hoursAgo(1)), {isAuthenticated: false}), 'anonymous');
assert.equal(state(inverter(hoursAgo(1)), {activeSiteId: undefined}), 'no-site');
// The preview's numbers under a cookie left by another account (X63).
assert.equal(state(undefined, {dataSiteId: 'site-demo-001'}), 'no-site');

const having = (rule) => ONBOARDING_SUBSTATES.filter(rule).join();
assert.equal(having(shouldReplaceHero), 'anonymous,no-site,never-synced,awaiting-reading,connection-error');
// An owner without an inverter keeps the losses and advice estimated for their own site.
assert.equal(having((s) => !hasOwnSite(s)), 'anonymous,no-site');
// Nobody who connected an inverter is asked to connect one.
assert.equal(having(needsInverter), 'anonymous,no-site,never-synced');
assert.equal(having((s) => !shouldTagAsEstimated(s)), 'live');
assert.ok(isOnboardingSubstate('live') && !isOnboardingSubstate('nonsense') && !isOnboardingSubstate(undefined));

// A session the API refuses shows the preview as signed out; another account's site does not.
class ApiHttpError extends Error {
  constructor(status) { super(); this.status = status; }
}
const sessionDashboard = (status) => load('lib/api/dashboard.ts', {
  './endpoints': {API_ENDPOINTS: {dashboard: {aggregate: '/dashboard/aggregate'}}},
  './client': {
    ApiHttpError,
    getJson: async () => { throw new ApiHttpError(status); },
    postJson: async () => ({success: true, data: {siteId: 'site-demo-001'}}),
  },
}).fetchDashboardForSession('mine', 'token');
assert.equal((await sessionDashboard(401)).sessionExpired, true);
assert.equal((await sessionDashboard(403)).sessionExpired, undefined);

console.log('onboarding substate tests: ok');
