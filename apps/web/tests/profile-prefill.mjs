/* Offline boundary tests: real page module with explicitly mocked session I/O. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import * as jsxRuntime from 'react/jsx-runtime';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function load(relative, dependencies = {}) {
  const source = fs.readFileSync(path.join(root, relative), 'utf8');
  const code = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX}}).outputText;
  const exports = {};
  vm.runInNewContext(code, {exports, require: name => {
    if (name === 'react/jsx-runtime') return jsxRuntime;
    if (!(name in dependencies)) throw new Error(`Unmocked I/O: ${name}`);
    return dependencies[name];
  }});
  return exports;
}

async function page(session, {failSystem = false, selfUsePercent = null} = {}) {
  const calls = [];
  const app = load('src/app/upgrades/page.tsx', {
    '@/lib/api/session-data': {
      getSessionCookies: async () => session,
      getSessionTariff: async () => {calls.push('tariff'); return {selfConsumptionRate: .6, exportRate: .2, currency: 'USD', selfUsePercent};},
    },
    '@/lib/api/settings-persist': {fetchSolarSystemBySite: async (site, token) => {
      calls.push({site, token}); if (failSystem) throw new Error('Unavailable');
      return {systemSizeKw: 8, inverterType: 'Test inverter'};
    }},
    '@/lib/view-models/upgrades': load('src/lib/view-models/upgrades.ts'),
    './_components/hourly-planner': {HourlyPlanner: 'HourlyPlanner'},
    './_components/upgrade-planner': {UpgradePlanner: 'UpgradePlanner'},
  });
  const element = await app.default();
  return {profile: element.props.children[0].props.profile, prefill: element.props.children[1].props.prefill, calls};
}

(async () => {
  for (const session of [{}, {activeSiteId:'site-a'}, {accessToken:'test-token'}]) {
    const result = await page(session);
    assert.equal(result.calls.length, 0);
    assert.equal(result.profile.systemSizeKw, null);
    assert.equal(result.profile.importRate, null);
  }
  const result = await page({activeSiteId:'site-a', accessToken:'test-token'});
  assert.deepEqual(result.calls[0], {site:'site-a', token:'test-token'});
  assert.equal(result.profile.systemSizeKw, 8);
  assert.equal(result.profile.inverter, 'Test inverter');
  assert.equal(result.profile.tariffCurrency, 'USD');
  assert.equal(JSON.stringify(result.profile).includes('test-token'), false);
  assert.equal(JSON.stringify(result.profile).includes('site-a'), false);
  const rates = load('src/lib/view-models/hourly-profile.ts').matchingSavedRates;
  assert.equal(rates(result.profile, 'USD').importRate, .6);
  assert.equal(rates(result.profile, 'ILS').importRate, null);
  assert.equal(rates({...result.profile, importRate:0}, 'USD').importRate, 0);
  // X50: the saved self-use share is prefilled, unless the example energy figures cannot hold it.
  const signedIn = {activeSiteId:'site-a', accessToken:'test-token'};
  assert.equal((await page(signedIn, {selfUsePercent: 25})).prefill.selfConsumptionPercent, '25');
  assert.equal((await page(signedIn, {selfUsePercent: 90})).prefill.selfConsumptionPercent, undefined);
  assert.equal(result.prefill.selfConsumptionPercent, undefined);
  const failed = await page({activeSiteId:'site-a', accessToken:'test-token'}, {failSystem:true});
  assert.equal(failed.profile.warning, true);
  assert.equal(failed.profile.systemSizeKw, null);
  assert.equal(failed.profile.importRate, .6);
  console.log('Profile boundary tests passed: absent session, authenticated forwarding, missing system, currency mismatch, zero rate, no credential serialization.');
})().catch(error => {console.error(error); process.exitCode=1;});
