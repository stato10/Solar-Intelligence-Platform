/* The optional last-cleaning-date rules used by onboarding and Settings, and what cleaning is worth. */
// Pin a zone ahead of UTC so the local-date check below is meaningful.
process.env.TZ = 'Asia/Jerusalem';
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
const {validateLastCleaningDate, lastCleaningDatePayload, localDateValue} = load('src/lib/utils/cleaning-date.ts');
const {cleaningRecoverableMonthly} = load('src/lib/view-models/cleaning-value.ts');

const today = '2026-12-13';
assert.equal(validateLastCleaningDate('', today), null, 'empty means unknown, not an error');
assert.equal(validateLastCleaningDate('   ', today), null);
assert.equal(validateLastCleaningDate('2026-03-01', today), null);
assert.equal(validateLastCleaningDate(today, today), null, 'today is allowed');
assert.match(validateLastCleaningDate('2026-12-14', today), /future/);
assert.match(validateLastCleaningDate('not-a-date', today), /valid date/);
assert.match(validateLastCleaningDate('3/1/2026', today), /valid date/, 'non-ISO text is rejected, not compared as a string');
assert.match(validateLastCleaningDate('2026-13-45', today), /valid date/);

assert.deepEqual({...lastCleaningDatePayload('')}, {}, 'unknown date is not sent');
assert.deepEqual({...lastCleaningDatePayload('2026-03-01')}, {lastCleaningDate: '2026-03-01T00:00:00.000Z'});
assert.equal(localDateValue(new Date('2026-12-13T23:30:00Z')), '2026-12-14', 'uses the local day, not UTC');

// Cleaning wins back dirt's share of the leakage, never the heat part (X46).
const losses = (soiling, heat) => ({soiling: {estimatedLossPercent: soiling}, heat: {estimatedLossPercent: heat}});
assert.equal(cleaningRecoverableMonthly(losses(0, 6), 30), 0, 'dirt not estimated');
assert.equal(cleaningRecoverableMonthly(losses(4, 6), 30), 12);
assert.equal(cleaningRecoverableMonthly(losses(0, 0), 0), 0);

console.log('cleaning-date: all checks passed');
