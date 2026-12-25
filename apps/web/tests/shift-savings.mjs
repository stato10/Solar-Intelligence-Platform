/* Money and hours of shifted loads: one saving reads the same on every screen, and every window has a length. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cache = new Map();
/** Loads a source file with its own imports ("@/..." and "./..."). */
const load = (file) => {
  if (cache.has(file)) return cache.get(file);
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const code = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
  const exports = {};
  cache.set(file, exports);
  const require = (id) => load(`${id.startsWith('@/') ? `src/${id.slice(2)}` : path.posix.join(path.posix.dirname(file), id)}.ts`);
  vm.runInNewContext(code, {exports, require, Intl, process: {env: {}}, console});
  return exports;
};

const {shiftSavings} = load('src/lib/view-models/shift-savings.ts');
const {toAutomationPageViewModel, __internal: {deviceWindow}} = load('src/lib/view-models/automation.ts');
const {whatIfMonthlyGain} = load('src/lib/view-models/what-if.ts');

// The audit's case: 1.29 a day was shown as "1 / month" on the dashboard and 39 on Automation.
assert.equal(Math.round(shiftSavings(1.29).monthly), 39);
assert.equal(Math.round(shiftSavings(1.29).yearly), 464);
assert.equal(shiftSavings(-1).monthly, 0);

const page = (start, end) => toAutomationPageViewModel({
  siteId: 's', generatedAt: '2026-12-25T10:00:00Z', tariff: {currency: 'ILS'},
  selfConsumption: {selfConsumptionScore: 57, estimatedSavingsIls: 1.29, recommendedUsageWindow: {start, end},
    actions: ['Run boiler', 'Run dishwasher', 'Run laundry']},
});
const cool = page('12:00', '14:00');
assert.match(cool.energyShift.totalShiftValueMonth, /39/);
const total = cool.deviceRecommendations.reduce((sum, device) => sum + device.monthlyGainNis, 0);
assert.ok(Math.abs(total - 38.7) < 0.001, 'the devices share the page total');
for (const device of cool.deviceRecommendations) {
  assert.equal(`${device.windowStart}-${device.windowEnd}`, '12:00-14:00', 'three devices in two hours share the window');
}

// Every split of every window: a positive length, inside the window.
const hour = (label) => Number(label.split(':')[0]);
for (let start = 8; start < 16; start += 1) {
  for (let end = start + 1; end <= 18; end += 1) {
    for (let devices = 1; devices <= 6; devices += 1) {
      for (let i = 0; i < devices; i += 1) {
        const w = deviceWindow(i, devices, `${String(start).padStart(2, '0')}:00`, `${end}:00`);
        assert.ok(hour(w.end) > hour(w.start) && hour(w.start) >= start && hour(w.end) <= end,
          `${start}-${end}, device ${i + 1} of ${devices}: ${w.start}-${w.end}`);
      }
    }
  }
}

// The simulator adds the two gains it was given, and nothing of its own.
const gains = {cleaning: 12, automation: 39};
assert.equal(whatIfMonthlyGain(gains, {cleaning: false, automation: false}), 0);
assert.equal(whatIfMonthlyGain(gains, {cleaning: true, automation: true}), 51);
const simulator = fs.readFileSync(path.join(root, 'src/components/dashboard/WhatIfSimulator.tsx'), 'utf8');
assert.doesNotMatch(simulator, /cost(?!s\b)|roi/i, 'no built-in prices or payback');

// The dashboard card takes the number, never one read back out of its text.
const card = fs.readFileSync(path.join(root, 'src/components/dashboard/UsageWindowCard.tsx'), 'utf8');
assert.doesNotMatch(card, /parseFloat/);
console.log('shift-savings: ok');
