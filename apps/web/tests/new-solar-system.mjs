/* Settings creates a missing solar system instead of dropping the form (TECH_DEBT X20). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (file) => {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const code = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText;
  const exports = {};
  vm.runInNewContext(code, {exports});
  return exports;
};
const {newSolarSystemPayload, DEFAULT_PANEL_WATTAGE, DEFAULT_PANEL_EFFICIENCY} = load('src/lib/settings/new-solar-system.ts');

const base = {systemSizeKw: 10, tiltDegrees: 20, azimuthDegrees: 180, panelCount: '', panelType: '', inverterModel: '', installationDate: '', lastCleaningDate: ''};

const plain = newSolarSystemPayload('site-1', base);
assert.deepEqual({...plain.payload}, {
  siteId: 'site-1', systemSizeKw: 10, tilt: 20, azimuth: 180,
  panelWattage: DEFAULT_PANEL_WATTAGE, panelEfficiency: DEFAULT_PANEL_EFFICIENCY,
});

const detailed = newSolarSystemPayload('site-1', {...base, panelCount: 25, panelType: ' Mono ', inverterModel: 'SE10K', installationDate: '2024-05-01', lastCleaningDate: '2026-06-01'});
assert.equal(detailed.payload.panelWattage, 400, 'wattage from size / panel count');
assert.equal(detailed.payload.panelCount, 25);
assert.equal(detailed.payload.panelType, 'Mono');
assert.equal(detailed.payload.inverterType, 'SE10K');
assert.equal(detailed.payload.installationDate, '2024-05-01');
assert.equal(detailed.payload.lastCleaningDate, '2026-06-01');

for (const missing of [{panelCount: 1200}, {systemSizeKw: ''}, {tiltDegrees: ''}, {azimuthDegrees: ''}, {tiltDegrees: 95}, {systemSizeKw: 0}]) {
  const result = newSolarSystemPayload('site-1', {...base, ...missing});
  assert.ok('error' in result, `rejects ${JSON.stringify(missing)}`);
}

// The dashboard maps the API's 409 to the empty state, not to demo data.
const dashboard = fs.readFileSync(path.join(root, 'src/lib/api/dashboard.ts'), 'utf8');
assert.match(dashboard, /status === 409\) throw new SiteWithoutSystemError\(\)/);

console.log('new-solar-system: ok');

// A site without a tariff gets one from Settings too, instead of an error.
const {saveSiteTariff} = load('src/lib/settings/save-tariff.ts');
const tariffRun = async ({tariffId = null, conflict = false, values = {}} = {}) => {
  const calls = [];
  await saveSiteTariff({
    create: async (payload) => {
      calls.push(['create', payload.siteId, payload.selfConsumptionRate, payload.exportRate, payload.selfUsePercent, typeof payload.effectiveFrom]);
      if (conflict) throw Object.assign(new Error('exists'), {status: 409});
    },
    patch: async (id, patch) => { calls.push(['patch', id, patch.exportRate]); },
    find: async () => ({id: 'found'}),
  }, {siteId: 's1', tariffId, values: {selfConsumptionRate: 0.6, exportRate: 0, selfUsePercent: null, currency: 'ILS', ...values}});
  return calls;
};
assert.deepEqual(await tariffRun(), [['create', 's1', 0.6, 0, null, 'string']]);
assert.deepEqual(await tariffRun({tariffId: 't1'}), [['patch', 't1', 0]]);
assert.deepEqual((await tariffRun({conflict: true})).at(-1), ['patch', 'found', 0], 'saved again before the page refreshed');
await assert.rejects(() => tariffRun({values: {exportRate: undefined}}), /both the import rate and the export rate/);
console.log('new-tariff: ok');
