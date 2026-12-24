/* Production alert view-model (ADR-0014): the brief's figures, honest wording
   for an early warning, no money without a tariff, and the monitoring note. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (file, require) => {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const code = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText;
  const exports = {};
  vm.runInNewContext(code, {exports, require, Intl});
  return exports;
};
const modules = {
  '@/lib/utils/formatters': load('src/lib/utils/formatters.ts'),
  './self-use': load('src/lib/view-models/self-use.ts'),
  './loss-card': load('src/lib/view-models/loss-card.ts'),
};
const {productionAlertView, productionMonitoringNote, withProductionAlert} = load('src/lib/view-models/production-alert.ts', (id) => modules[id]);
const {deriveNavBadgeCounts} = load('src/lib/view-models/nav-badges.ts');

const alert = {id: 'a', kind: 'single_day_drop', severity: 'moderate', since: '2026-12-20', lastDate: '2026-12-21',
  evidenceDays: 2, expectedKwh: 48.2, actualKwh: 39.4, dropPercent: 18.3, lostKwh: 8.8, affectedDaysPerMonth: 30,
  money: {currency: 'ILS', perDay: 4.4, perMonth: 132, selfUsePercent: 40, selfUseSource: 'default'}};

const view = productionAlertView(alert);
assert.deepEqual([...view.figures].map((f) => f.value), ['48.2 kWh', '39.4 kWh', '18.3%', '8.8 kWh a day', '₪4.40', '₪132.00']);
assert.equal(view.period, 'Since 20 Dec, average of 2 clear days');
assert.match(view.advice, /Suspected dirt or shade/);
assert.match(view.caveat, /early warning/);
assert.equal(view.tone, 'warning');

const lasting = productionAlertView({...alert, kind: 'persistent_underperformance', since: '2026-12-08', evidenceDays: 6});
assert.equal(lasting.period, 'Since 8 Dec, average of 6 clear days');
assert.equal(lasting.caveat, null);

// Nearly no production is downtime, not dirt.
assert.match(productionAlertView({...alert, dropPercent: 80, severity: 'high'}).advice, /inverter is running/);

const noTariff = productionAlertView({...alert, money: null});
assert.match(view.selfUseNote, /^Assumes 40%/, 'an assumed share is said next to the money');
assert.equal(noTariff.selfUseNote, null);
assert.equal(noTariff.figures.length, 4);
assert.match(noTariff.tariffNote, /Add your tariff/);

assert.equal(view.credit, null);
assert.match(productionAlertView({...alert, irradianceSource: 'cams'}).credit, /Copernicus.*2026/);

// The modelled hero must not say "stable" next to a measured drop; a worse state stays.
const hero = {systemState: 'optimization', status: 'good', headline: 'Fine'};
assert.equal(withProductionAlert(hero, alert).systemState, 'warning');
assert.equal(withProductionAlert(hero, alert).moneyImpact, '₪132.00');
assert.equal(withProductionAlert(hero, null), hero);
const critical = {...hero, systemState: 'critical'};
assert.equal(withProductionAlert(critical, alert), critical);

const monitoring = {siteId: 's', status: 'active', lastMeasuredDate: '2026-12-21', measuredDays: 5, alert: null};
assert.match(productionMonitoringNote(monitoring).text, /Last measured day: 21 Dec/);
assert.equal(productionMonitoringNote({...monitoring, status: 'not_connected'}).action.href, '/settings#integrations');
assert.equal(productionMonitoringNote({...monitoring, alert}), null);
for (const status of ['waiting_for_data', 'learning']) {
  const {text} = productionMonitoringNote({...monitoring, status});
  assert.match(text, /five clear days/);
  assert.doesNotMatch(text, /No unusual drop/, 'a site that is not judged yet is not called fine');
}
const checking = productionMonitoringNote({...monitoring, status: 'checking'}).text;
assert.match(checking, /lower than usual/);
assert.doesNotMatch(checking, /No unusual drop/);
assert.equal(productionMonitoringNote(undefined), null, 'the demo dashboard has no monitoring');

assert.equal(deriveNavBadgeCounts({productionMonitoring: {...monitoring, alert}}).alertCount, 1);
assert.equal(deriveNavBadgeCounts({productionMonitoring: monitoring}).alertCount, 0);

// The alert email (apps/api) gives the same advice and data credit as the card.
const email = load('../api/src/notifications/email/alert-wording.ts');
for (const kind of ['single_day_drop', 'persistent_underperformance', 'gradual_decline', 'repeated_outages']) {
  for (const dropPercent of [20, 49.9, 50, 90]) {
    for (const irradianceSource of ['open_meteo', 'cams']) {
      const sample = {...alert, kind, dropPercent, irradianceSource};
      const card = productionAlertView(sample);
      assert.equal(email.alertAdvice(sample), card.advice);
      assert.equal(email.alertCredit(sample), card.credit);
    }
  }
}
console.log('production-alert: ok');
