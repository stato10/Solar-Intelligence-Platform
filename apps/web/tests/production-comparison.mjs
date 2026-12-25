/* Savings and dashboard production figures: a modelled value is never labelled
   as production, and a measured day replaces it (external review 4.1). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const load = (file) => {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const code = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
  const exports = {};
  const require = (id) => load(`${id.startsWith('@/') ? id.slice(2) : path.join(path.dirname(file), id)}.ts`);
  vm.runInNewContext(code, {exports, require, Intl});
  return exports;
};
const {productionComparison} = load('lib/view-models/production-comparison.ts');

const benchmark = {expectedProductionKwh: 20, actualProductionKwh: 19, productionDeviationPercent: -5,
  performanceStatus: 'good', insight: 'x'};
const soiling = {basis: 'cleaning_date'};
const estimated = productionComparison({benchmark, soiling});
assert.equal(estimated.measured, false);
assert.equal(estimated.productionLabel, 'Estimated after losses');
assert.equal(estimated.productionText, '19.0 kWh');
assert.equal(estimated.performanceStatus, 'estimated', 'no verdict without a measurement');
assert.match(estimated.insight, /Estimated from dirt and heat/);
assert.match(productionComparison({benchmark, soiling: {basis: 'unknown'}}).insight, /dirt is not estimated/);

const day = (actual, extra = {}) => ({benchmark, soiling, intelligence: {lossBreakdown: {mode: 'real', periodDate: '2026-12-22',
  attribution: {available: true, weatherAdjustedExpectedKwh: 19.9, weatherErrorKwh: 0.1, equipmentCorrectionKwh: 19.9 - actual,
    weatherErrorIls: 0, equipmentCorrectionIls: 0}, ...extra}}});
const low = productionComparison(day(4));
assert.equal(low.measured, true);
assert.equal(low.productionLabel, 'Measured on 22 Dec');
assert.equal(low.productionText, '4.0 kWh', 'the reading, not the 19 kWh estimate');
assert.equal(low.expectedProductionText, '19.9 kWh');
assert.equal(low.performanceStatus, 'underperforming');
assert.equal(productionComparison(day(18.9)).performanceStatus, 'good', 'within one day\'s noise');
// Same limit as the loss card: 13 % low is a finding on both.
assert.equal(productionComparison(day(17.3)).performanceStatus, 'underperforming');
const high = productionComparison(day(28));
assert.equal(high.performanceStatus, 'above');
assert.doesNotMatch(high.insight, /match/);

// No split, or a failed calculation: back to the labelled estimate.
assert.equal(productionComparison(day(4, {attribution: {available: false, reason: 'weather_unknown'}})).measured, false);
assert.equal(productionComparison({benchmark, soiling, intelligence: {lossBreakdown: {error: true, message: '', mode: 'forecast'}}}).measured, false);

// ADR-0020: a rough expected figure says so, CAMS is credited, PVGIS needs nothing.
const from = (solar, extra) => productionComparison({benchmark, soiling, providers: {solar}, ...extra}).insight;
assert.equal(from('PVGIS_V5_3'), estimated.insight);
for (const rough of ['PVGIS_MOCK', 'fallback']) assert.match(from(rough), /rough one for now/);
assert.match(from('CAMS_2023_2025'), /Copernicus Atmosphere Monitoring Service information 2023–2025\.$/);
// A measured day is compared with that day's own sun, whatever the typical day came from.
const measuredFrom = (solar, irradianceSource) => from(solar, {intelligence: day(4, {irradianceSource}).intelligence});
assert.doesNotMatch(measuredFrom('CAMS_2023_2025', 'open_meteo'), /Copernicus/);
assert.doesNotMatch(measuredFrom('PVGIS_MOCK', 'open_meteo'), /rough/);
assert.match(measuredFrom('PVGIS_V5_3', 'cams'), /Copernicus.* 2026\.$/);
assert.doesNotMatch(from('CAMS_2023_2025'), /rough/);

console.log('production comparison tests: ok');
