/* Onboarding can be retried after any failure without a second site (TECH_DEBT X48). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'src/lib/onboarding/save-setup.ts'), 'utf8');
const code = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
const exports = {};
vm.runInNewContext(code, {exports, Error});
const {saveSiteAndSystem, saveTariffAndDevices, setupErrorMessage} = exports;

const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), {status});

/** An API in memory with the real rules: one row per site (409), 404 for a missing row. */
function server() {
  const db = {sites: [], systems: [], tariffs: [], devices: []};
  const failures = {};
  let id = 0;
  // `failures.x = 'before'` fails without saving; 'after' saves and loses the answer.
  const run = async (name, action) => {
    const failure = failures[name];
    delete failures[name];
    if (failure === 'before') throw httpError(503);
    const result = action();
    if (failure === 'after') throw new TypeError('Failed to fetch');
    return result;
  };
  const insert = (table, row) => { const saved = {...row, id: `${table}-${++id}`}; db[table].push(saved); return saved; };
  const insertOnce = (table, row) => {
    if (db[table].some((r) => r.siteId === row.siteId)) throw httpError(409);
    return insert(table, row);
  };
  const patch = (table, rowId, change) => {
    const row = db[table].find((r) => r.id === rowId);
    if (!row) throw httpError(404);
    return Object.assign(row, change);
  };
  const find = async (table, siteId) => db[table].find((r) => r.siteId === siteId) ?? null;
  const api = {
    createSite: (p) => run('createSite', () => insert('sites', p)),
    patchSite: async (i, p) => patch('sites', i, p),
    findSitesByName: async (name) => db.sites.filter((s) => s.siteName.includes(name)),
    createSolarSystem: (p) => run('createSolarSystem', () => insertOnce('systems', p)),
    findSolarSystem: (s) => find('systems', s),
    patchSolarSystem: async (i, p) => patch('systems', i, p),
    createTariff: (p) => run('createTariff', () => insertOnce('tariffs', p)),
    findTariff: (s) => find('tariffs', s),
    patchTariff: async (i, p) => patch('tariffs', i, p),
    createDeviceProfile: (p) => run('createDeviceProfile', () => insertOnce('devices', p)),
    findDeviceProfile: (s) => find('devices', s),
    patchDeviceProfile: async (i, p) => patch('devices', i, p),
  };
  return {api, db, failures};
}

const site = {userId: 'u1', siteName: 'Home', address: 'Test street 1', latitude: 32.1, longitude: 34.9, timezone: 'Asia/Jerusalem'};
const system = {systemSizeKw: 8, tilt: 20, azimuth: 180, panelWattage: 400, panelEfficiency: 20, inverterType: 'string', lastCleaningDate: '2026-06-01T00:00:00.000Z'};
const tariff = {selfConsumptionRate: 0.6, exportRate: 0.3, selfUsePercent: null, currency: 'ILS', effectiveFrom: '2026-12-01T00:00:00.000Z'};
const devices = {hasBoiler: true, hasEv: false, hasDishwasher: false, hasWashingMachine: false, hasAc: false, usageFlexibilityLevel: 3};

/** One wizard page: remembers the saved site between tries, like the component's state. */
function wizard(api) {
  let knownSiteId = null;
  return (change = {}) => saveSiteAndSystem(api, {
    site: {...site, ...change.site}, system: change.system ?? system, knownSiteId,
    onSiteSaved: (id) => { knownSiteId = id; },
  });
}

/** One tariff page: remembers that it already tried. */
function tariffPage(api, siteId = 's1') {
  let isRetry = false;
  return (rates = tariff) => saveTariffAndDevices(api, {siteId, isRetry, onFirstSave: () => { isRetry = true; }, tariff: rates, devices});
}

// The system fails: the retry continues with the same site, even if the owner renamed it.
{
  const {api, db, failures} = server();
  const save = wizard(api);
  failures.createSolarSystem = 'before';
  await assert.rejects(save(), /503/);
  const result = await save({site: {siteName: 'Home 2'}});
  assert.equal(db.sites.length, 1, 'no duplicate site');
  assert.equal(db.sites[0].siteName, 'Home 2');
  assert.equal(result.siteId, db.sites[0].id);
  assert.equal(db.systems.length, 1);
}

// The answer is lost after the server saved: the retry finds the row and updates it.
for (const call of ['createSite', 'createSolarSystem']) {
  const {api, db, failures} = server();
  const save = wizard(api);
  failures[call] = 'after';
  await assert.rejects(save(), /fetch/);
  await save({system: {...system, systemSizeKw: 9}});
  assert.equal(db.sites.length, 1, `${call}: no duplicate site`);
  assert.equal(db.systems.length, 1, `${call}: no duplicate system`);
  assert.equal(db.systems[0].systemSizeKw, 9, `${call}: the last values win`);
}

// Going back and clearing optional fields clears the stored ones.
{
  const {api, db} = server();
  const save = wizard(api);
  await save();
  const required = {...system};
  delete required.inverterType;
  delete required.lastCleaningDate;
  await save({system: required});
  assert.equal(db.sites.length, 1);
  assert.equal(db.systems[0].lastCleaningDate, null);
  assert.equal(db.systems[0].inverterType, '');
}

// A page reload forgets the site id: an unfinished match is reused, a finished or different site is not.
{
  const {api, db} = server();
  const first = await wizard(api)();
  // The owner completed the system in Settings meanwhile: the form's values must not replace it.
  Object.assign(db.systems[0], {systemSizeKw: 11, lastCleaningDate: '2026-11-01T00:00:00.000Z'});
  const again = await wizard(api)();
  assert.equal(again.siteId, first.siteId, 'unfinished setup continues');
  assert.equal(again.keptExistingSystem, true);
  assert.equal(db.systems[0].systemSizeKw, 11);
  await tariffPage(api, first.siteId)();
  // Opening the tariff step again must not reset a finished site.
  await assert.rejects(tariffPage(api, first.siteId)({...tariff, exportRate: 0.1}), /already set up/);
  assert.equal(db.tariffs[0].exportRate, 0.3);
  await wizard(api)({system: {...system, systemSizeKw: 3}});
  assert.equal(db.sites.length, 2, 'a finished site is never overwritten');
  assert.equal(db.systems[0].systemSizeKw, 11);
  await wizard(api)({site: {address: 'Other street 2'}});
  assert.equal(db.sites.length, 3, 'another address is another site');
}

// The remembered site was deleted meanwhile: a new one is created.
{
  const {api, db} = server();
  const save = wizard(api);
  await save();
  db.sites.length = 0;
  await save();
  assert.equal(db.sites.length, 1);
}

// Tariff saved, devices failed: the retry updates the tariff instead of stopping at 409.
for (const [call, how] of [['createDeviceProfile', 'before'], ['createDeviceProfile', 'after'], ['createTariff', 'after']]) {
  const {api, db, failures} = server();
  failures[call] = how;
  const save = tariffPage(api);
  await assert.rejects(save());
  const saved = await save({...tariff, exportRate: 0});
  assert.equal(db.tariffs.length, 1);
  assert.equal(db.tariffs[0].exportRate, 0, 'a rate of 0 is a price');
  assert.equal(db.devices.length, 1);
  assert.equal(saved.tariffId, db.tariffs[0].id);
}

// Other errors are not hidden.
{
  const {api, failures} = server();
  failures.createTariff = 'before';
  await assert.rejects(tariffPage(api)(), /503/);
}

// The owner reads why it failed, not the browser's "Failed to fetch".
assert.match(setupErrorMessage(new TypeError('Failed to fetch')), /did not answer.*try again/);
assert.equal(setupErrorMessage(new Error('Tilt must be 0-90')), 'Tilt must be 0-90');

console.log('onboarding-retry: ok');
