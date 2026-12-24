/* Loss card view-model: day label instead of "/mo" (X23) and the
   weather/equipment split (X11). */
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
const {lossCardView, shortDate} = load('src/lib/view-models/loss-card.ts');

const base = {mode: 'estimated', totalLossKwh: 2, totalMoneyLossIls: 1.2, selfConsumptionLossIls: 1,
  exportLossIls: 0.2, confidence: 'medium', confidenceScore: 60};

// X23: a typical day is labelled as a day, never a month.
const typical = lossCardView({...base, attribution: {available: false, reason: 'no_telemetry'}});
assert.equal(typical.periodLabel, '/ typical day');
assert.equal(typical.split, null);
assert.equal(typical.splitUnavailableNote, null, 'estimated mode needs no split note');

assert.equal(shortDate('2026-12-14'), '14 Dec');
assert.equal(shortDate('2026-13-01'), null);
assert.equal(shortDate(undefined), null);

// Site P on 14 Dec (local check): expected 18.15, baseline 18.15 - 2.72, actual 15.43.
const split = {available: true, method: 'weather-adjusted-baseline', weatherBasis: 'period',
  weatherAdjustedExpectedKwh: 18.15, gapKwh: 30.5, gapIls: 17.63, weatherErrorKwh: 27.78,
  equipmentCorrectionKwh: 2.72, weatherErrorIls: 16.06, equipmentCorrectionIls: 1.57};
const measured = lossCardView({...base, mode: 'real', periodDate: '2026-12-14', attribution: split});
assert.equal(measured.periodLabel, 'on 14 Dec', 'the date, not "yesterday" (cached snapshots)');
assert.match(measured.periodDescription, /14 Dec/);
assert.equal(measured.split.weather.kwh, 27.8);
assert.equal(measured.split.equipment.kwh, 2.7);
assert.equal(measured.split.equipment.money, 1.57);
assert.equal(measured.split.actualKwh, 15.4);
assert.equal(measured.split.weather.sharePercent + measured.split.equipment.sharePercent, 100);
assert.equal(measured.split.verdict, 'equipment_loss', '15 % below the weather baseline');

// Real mode without a measured day (telemetry total only): a day, not a typical day.
assert.equal(lossCardView({...base, mode: 'real', attribution: {available: false, reason: 'weather_defaulted'}}).periodLabel, '/ day');
// 6 % below the baseline is within one day's noise (ADR-0012), not a fault.
const sixPercent = lossCardView({...base, mode: 'real', periodDate: '2026-12-14',
  attribution: {...split, weatherAdjustedExpectedKwh: 20, equipmentCorrectionKwh: 1.2, equipmentCorrectionIls: 0.7}});
assert.equal(sixPercent.split.verdict, 'within_baseline');
// Shares always add up to 100.
const half = lossCardView({...base, mode: 'real', periodDate: '2026-12-14',
  attribution: {...split, weatherErrorKwh: 50.5, equipmentCorrectionKwh: 49.5}});
assert.equal(half.split.weather.sharePercent + half.split.equipment.sharePercent, 100);

// Within the one-day noise band → the gap is the weather.
const small = lossCardView({...base, mode: 'real', periodDate: '2026-12-14',
  attribution: {...split, equipmentCorrectionKwh: 0.4, equipmentCorrectionIls: 0.2}});
assert.equal(small.split.verdict, 'within_baseline');
// A sunnier-than-typical day: weather part negative, no shares.
const sunny = lossCardView({...base, mode: 'real', periodDate: '2026-12-14',
  attribution: {...split, weatherErrorKwh: -3, weatherErrorIls: -1.7, equipmentCorrectionKwh: -3, equipmentCorrectionIls: -1.5}});
assert.equal(sunny.split.weather.sharePercent, null);
assert.equal(sunny.split.verdict, 'above_baseline');

// Measured mode without a split explains why.
const noSplit = lossCardView({...base, mode: 'real', periodDate: '2026-12-14',
  attribution: {available: false, reason: 'weather_unknown'}});
assert.match(noSplit.splitUnavailableNote, /irradiance/);

// The card and the dashboard no longer label a day's value as monthly.
const card = fs.readFileSync(path.join(root, 'src/components/dashboard/LossIntelligenceCard.tsx'), 'utf8');
assert.doesNotMatch(card, />\/mo</, 'loss card still says /mo');
const page = fs.readFileSync(path.join(root, 'src/app/dashboard/page.tsx'), 'utf8');
assert.doesNotMatch(page, /maintenanceLeakage = lossBreakdown\?\.totalMoneyLossIls/,
  'the monthly what-if must not use the one-day loss total');

console.log('loss-card: ok');

// X28: the loss card and its split use theme tokens, so they read in light
// and dark mode (white text on a light card hid the amount).
for (const file of ['src/components/dashboard/LossIntelligenceCard.tsx', 'src/components/dashboard/LossSplitBreakdown.tsx']) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  assert.doesNotMatch(source, /\b(?:text|bg|border)-slate-\d/, `${file} hardcodes a slate colour`);
  const whiteText = source.match(/text-white/g) ?? [];
  assert.ok(whiteText.length <= (file.endsWith('LossIntelligenceCard.tsx') ? 1 : 0),
    `${file} uses text-white outside the filled connect button`);
}
console.log('loss-card tokens: ok');

// ADR-0013: CAMS data is CC-BY, so a CAMS-based day credits Copernicus; Open-Meteo needs no line.
const cams = lossCardView({...base, mode: 'real', periodDate: '2026-12-14', irradianceSource: 'cams', attribution: split});
assert.equal(cams.irradianceCredit, 'Irradiance: contains modified Copernicus Atmosphere Monitoring Service information 2026.');
const openMeteo = lossCardView({...base, mode: 'real', periodDate: '2026-12-14', irradianceSource: 'open_meteo', attribution: split});
assert.equal(openMeteo.irradianceCredit, null);
assert.equal(typical.irradianceCredit, null);
console.log('loss-card irradiance credit ok');

// X50: the money says which self-use share it is based on, and when that share is a guess.
const {selfUseNote, moneyBasisNote, parseSelfUsePercent} = load('src/lib/view-models/self-use.ts');
assert.match(selfUseNote({selfUsePercent: 40, selfUseSource: 'default'}), /^Assumes 40%/);
assert.match(selfUseNote({selfUsePercent: 25, selfUseSource: 'measured'}), /^Based on 25%.*your meter/);
assert.match(selfUseNote({selfUsePercent: 23, selfUseSource: 'estimated'}), /^Based on about 23%.*estimate/);
assert.match(selfUseNote({selfUsePercent: 0, selfUseSource: 'owner'}), /^Based on 0%/);
assert.equal(selfUseNote({currency: 'ILS'}), null, 'older snapshots do not say');
assert.equal(selfUseNote(undefined), null);
// A site without a tariff: the default rates are said, never passed off as the owner's.
const defaults = {currency: 'ILS', importRate: 0.6, exportRate: 0.2, ratesSource: 'default', selfUsePercent: 39, selfUseSource: 'estimated'};
assert.match(moneyBasisNote(defaults), /^These amounts use default rates.*0\.60 ILS per kWh bought and 0\.20 ILS per kWh sold.*Settings\. Based on about 39%/);
assert.equal(moneyBasisNote({...defaults, ratesSource: 'owner'}), selfUseNote(defaults));
assert.equal(moneyBasisNote(undefined), null);
assert.equal(parseSelfUsePercent(' '), null);
for (const ok of ['0', '35', '100']) assert.equal(parseSelfUsePercent(ok), Number(ok));
// A typo is an error, never "empty": that would erase the saved share.
for (const bad of ['-', '3e', '-1', '101', '33.5']) assert.throws(() => parseSelfUsePercent(bad), /0 to 100/);
const {fitsExampleEnergy} = load('src/lib/view-models/upgrades.ts');
assert.equal(fitsExampleEnergy(80), true);
assert.equal(fitsExampleEnergy(90), false, 'the planner refuses more self-use than consumption');
console.log('loss-card self-use ok');
