/* Battery screens (X2, ADR-0009): form -> payload with per-field provenance,
   ROI draft -> request, and the ROI/rule views. Pure view-models, no browser. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cache = new Map();
const load = (file) => {
  if (cache.has(file)) return cache.get(file);
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const code = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText;
  const exports = {};
  cache.set(file, exports);
  const require = (spec) => load(path.join(path.dirname(file), `${spec}.ts`));
  vm.runInNewContext(code, {exports, require, Intl});
  return exports;
};
const form = load('src/lib/view-models/battery-form.ts');
const roi = load('src/lib/view-models/battery-roi.ts');
const display = load('src/lib/view-models/battery-display.ts');
const TODAY = '2026-12-15';

// --- Battery form -------------------------------------------------------
const draft = {...form.emptyBatteryDraft(), label: ' Garage ', nominalCapacityKwh: '10', usableCapacityKwh: '9.5',
  stateOfHealthPercent: '96', stateOfHealthMeasuredAt: '2026-12-01', chemistry: 'lfp',
  specSource: 'battery_passport', healthSource: 'user_input'};
const created = form.parseBatteryDraft(draft, 'create', TODAY);
assert.equal(Object.keys(created.errors).length, 0);
const p = created.payload;
assert.equal(p.label, 'Garage');
assert.equal(p.nominalCapacityKwh, 10);
assert.equal('maxChargeKw' in p, false, 'create leaves empty fields out');
assert.equal('label' in p.provenance, false, 'a name carries no provenance');
assert.deepEqual({...p.provenance.nominalCapacityKwh}, {source: 'battery_passport', reliability: 'verified'});
assert.deepEqual({...p.provenance.stateOfHealthPercent},
  {source: 'user_input', reliability: 'estimated', observedAt: '2026-12-01T00:00:00.000Z'});
assert.equal(p.provenance.chemistry.source, 'battery_passport');
for (const entry of Object.values(p.provenance)) {
  assert.ok(['user_input', 'installer_report', 'manufacturer_spec', 'battery_passport'].includes(entry.source));
  assert.ok(['verified', 'reported', 'estimated'].includes(entry.reliability), 'never claims "measured"');
}

const updated = form.parseBatteryDraft({...draft, usableCapacityKwh: ''}, 'update', TODAY).payload;
assert.equal(updated.usableCapacityKwh, null, 'update clears an emptied field');
assert.equal('usableCapacityKwh' in updated.provenance, false);

const bad = form.parseBatteryDraft({...draft, nominalCapacityKwh: '', cycleCount: '1.5', installedAt: '2027-01-01',
  passportUrl: 'http://x.test/p', stateOfHealthPercent: '101'}, 'create', TODAY);
assert.equal(bad.payload, null);
assert.ok(bad.errors.nominalCapacityKwh && bad.errors.cycleCount && bad.errors.installedAt && bad.errors.passportUrl && bad.errors.stateOfHealthPercent);
assert.ok(form.parseBatteryDraft({...draft, usableCapacityKwh: '12'}, 'create', TODAY).errors.usableCapacityKwh, 'usable <= nominal');
assert.ok(form.parseBatteryDraft({...draft, installedAt: '2026-02-30'}, 'create', TODAY).errors.installedAt, 'real calendar date');

const stored = {id: 'b1', siteId: 's1', label: null, manufacturer: 'Acme', model: 'X10', chemistry: 'lfp',
  nominalCapacityKwh: 10, usableCapacityKwh: 9.5, maxChargeKw: null, maxDischargeKw: 5, roundTripEfficiencyPercent: null,
  stateOfHealthPercent: null, stateOfHealthMeasuredAt: null, cycleCount: null, warrantyYears: null, warrantyThroughputMwh: 30,
  passportUrl: null, installedAt: '2025-05-01T00:00:00.000Z',
  provenance: {nominalCapacityKwh: {source: 'manufacturer_spec', reliability: 'reported'},
    warrantyThroughputMwh: {source: 'installer_report', reliability: 'reported'}}};
const back = form.batteryToDraft(stored);
assert.equal(back.nominalCapacityKwh, '10');
assert.equal(back.installedAt, '2025-05-01');
assert.equal(back.specSource, 'manufacturer_spec');
assert.equal(form.batteryTitle(stored), 'Acme X10');

// Review fix: an edit re-describes only what it changed (no silent downgrade).
const renamed = form.parseBatteryDraft({...back, label: 'Garage'}, 'update', TODAY, back).payload;
assert.equal(renamed.nominalCapacityKwh, 10, 'values are still sent; the API keeps unchanged ones');
assert.equal(Object.keys(renamed.provenance).length, 0, 'untouched fields keep their stored provenance');
const resized = form.parseBatteryDraft({...back, usableCapacityKwh: '9'}, 'update', TODAY, back).payload;
assert.deepEqual(Object.keys(resized.provenance), ['usableCapacityKwh']);
const resourced = form.parseBatteryDraft({...back, specSource: 'battery_passport'}, 'update', TODAY, back).payload;
assert.equal(resourced.provenance.nominalCapacityKwh.source, 'battery_passport', 'a changed group source applies to its values');
assert.equal('stateOfHealthPercent' in resourced.provenance, false);
assert.equal(form.batteryTitle({...stored, manufacturer: null, model: null}), '10 kWh battery');
// Owner feedback: three key values, one source line per group, the rest under "More details".
const key = form.batteryKeyFacts(stored);
assert.deepEqual([...key.map((f) => f.label)], ['Capacity', 'Power', 'Health']);
assert.equal(key[0].detail, '9.5 kWh usable');
assert.equal(key[1].value, '5 kW');
assert.equal(key[2].value, 'Not set');
assert.equal(key[2].detail, 'Add it with Edit');
const more = form.batteryMoreFacts(stored);
assert.equal(more.find((f) => f.label === 'Warranty').value, '30 MWh');
assert.equal(more.some((f) => f.value === '—'), false, 'only recorded values');
assert.deepEqual(JSON.parse(JSON.stringify(form.batterySources(stored))),
  [{label: 'Specs', text: 'manufacturer datasheet', tone: 'reported'}], 'no health line without a health value');
const withHealth = {...stored, stateOfHealthPercent: 96, provenance: {...stored.provenance,
  nominalCapacityKwh: {source: 'battery_passport', reliability: 'verified'}, stateOfHealthPercent: {source: 'user_input', reliability: 'estimated'}}};
assert.deepEqual([...form.batterySources(withHealth)].map((l) => `${l.label} ${l.text} ${l.tone}`),
  ['Specs battery passport trusted', 'Health your own estimate estimate']);
assert.equal(form.batterySources({...withHealth, provenance: {nominalCapacityKwh: {source: 'user_input', reliability: 'estimated'}}})[0].text, 'your own estimate', 'no "from the your"');

// --- ROI draft -> request ------------------------------------------------
const roiDraft = roi.defaultRoiDraft({importRate: 0.62, exportRate: 0.48, usableKwh: 9.5});
assert.equal(roiDraft.streams[0].rate, '0.14', 'saving = import - export');
assert.equal(roiDraft.streams[0].amount, '2850');
const withPremium = {...roiDraft, upfrontCost: '25000', streams: [...roiDraft.streams, roi.newStreamDraft('urban_premium', 's2'), roi.newStreamDraft('grid_service', 's3')]};
const {request, errors} = roi.parseRoiDraft(withPremium);
assert.equal(errors.length, 0);
assert.equal(request.upfrontCost, 25000);
assert.deepEqual([...request.revenueStreams.map((s) => s.id)], ['self-consumption-1', 'urban-premium-2', 'grid-service-3']);
assert.equal(request.revenueStreams[1].regulatoryRuleCode, 'IL-URBAN-PREMIUM-2026');
assert.equal(request.revenueStreams[1].kind, 'premium');
// Local check: the premium is paid on production, so it must not use battery capacity.
assert.equal(request.revenueStreams[1].basis, 'fixed');
assert.equal(request.revenueStreams[1].annualFixed, 180, '3000 kWh x 0.06');
assert.equal(request.revenueStreams[1].annualEnergyKwh, undefined);
assert.equal(request.revenueStreams[0].regulatoryRuleCode, undefined, 'self consumption cites no rule');
assert.equal(request.revenueStreams[2].basis, 'power');
assert.equal(request.revenueStreams[2].committedPowerKw, 3);
assert.equal(roi.parseRoiDraft({...roiDraft, upfrontCost: ''}).request.upfrontCost, undefined);
assert.ok(roi.parseRoiDraft({...roiDraft, streams: []}).errors.length > 0);
const zeroPower = {...roiDraft, streams: [{...roi.newStreamDraft('grid_service', 's9'), amount: '0'}]};
assert.ok(roi.parseRoiDraft(zeroPower).errors.length > 0, 'committed power must be at least 0.001 kW');
assert.ok(roi.parseRoiDraft({...roiDraft, horizonYears: '31'}).errors.length > 0);
assert.ok(roi.parseRoiDraft({...roiDraft, upfrontCost: '-1'}).errors.length > 0);
assert.ok(roi.parseRoiDraft({...roiDraft, streams: [{...roiDraft.streams[0], rate: 'x'}]}).errors.length > 0);

// --- ROI response -> view ------------------------------------------------
const fin = (net) => ({annualRevenueYear1: net, annualNetworkChargesYear1: 0, annualNetYear1: net, upfrontCost: 25000,
  paybackYears: 25000 / net, horizonNet: net * 10 - 25000, netPresentValue: 100, projectedThroughputMwh: 30, warrantyExceededInYear: null});
const response = {batteryId: 'b1', asOf: '2026-12-15T00:00:00Z',
  inputs: {usableCapacityKwh: {value: 9.5, provenance: {source: 'manufacturer_spec', reliability: 'reported'}},
    annualDegradationPercent: {value: 2, provenance: {source: 'system_default', reliability: 'assumed'}}},
  asset: {country: null, assetType: 'residential', pvCapacityKw: 10},
  rules: [{code: 'IL-URBAN-PREMIUM-2026', jurisdiction: 'IL', status: 'pending_decision', effectiveDate: null, binding: false, reason: 'not_enacted', sourceUrl: 'https://example.test'}],
  result: {streams: [
    {id: 'self-consumption-1', kind: 'self_consumption', basis: 'energy', binding: true, regulatoryRuleCode: null, annualValueYear1: 399,
      bindingCase: {included: true, exclusionReason: null}, scenarioCase: {included: true, exclusionReason: null}},
    {id: 'urban-premium-2', kind: 'premium', basis: 'energy', binding: false, regulatoryRuleCode: 'IL-URBAN-PREMIUM-2026', annualValueYear1: 180,
      bindingCase: {included: false, exclusionReason: 'non_binding_rule'}, scenarioCase: {included: true, exclusionReason: null}}],
  binding: {includedStreamIds: ['self-consumption-1'], doubleCountingCheck: {passed: true, committedEnergyKwh: 1, deliverableEnergyKwh: 2, maxPowerKw: 5, issues: []}, financials: fin(399)},
  scenario: {includedStreamIds: ['self-consumption-1', 'urban-premium-2'], doubleCountingCheck: {passed: true, committedEnergyKwh: 1, deliverableEnergyKwh: 2, maxPowerKw: 5, issues: []}, financials: fin(579)}}};
const view = roi.roiResultView(response);
assert.equal(view.differs, true);
assert.equal(view.binding.annualNet, 399);
assert.equal(view.scenario.annualNet, 579);
assert.equal(view.streams[1].title, 'Israeli urban premium');
assert.equal(view.streams[0].status, 'certain');
assert.equal(view.streams[0].reason, null);
assert.equal(view.streams[1].status, 'if_approved');
assert.equal(view.streams[1].reason, 'The rule is not in force: not enacted yet.');
const head = display.roiHeadline(view, 'ILS', 10);
assert.match(head.certain, /about ₪399 a year, but it does not pay for itself within 10 years/);
assert.match(head.scenario, /^If the pending rules pass/);
assert.equal(display.roiHeadline({...view, differs: false}, 'ILS', 10).scenario, null);
const cheap = {...view, binding: {...view.binding, paybackYears: 4.2, horizonNet: 1000}};
assert.match(display.roiHeadline(cheap, 'ILS', 10).certain, /pays for itself in about 4.2 years/);
const losing = {...view, binding: {...view.binding, annualNet: -120, paybackYears: null}};
assert.match(display.roiHeadline(losing, 'ILS', 10).certain, /costs about ₪120 a year more than it brings in/);
assert.equal(view.rules[0].effect, 'Not enacted yet');
assert.deepEqual([...view.assumed], ['yearly degradation']);
assert.equal(view.countryUnknown, true);
const failed = roi.roiResultView({...response, result: {...response.result,
  scenario: {...response.result.scenario, doubleCountingCheck: {passed: false, committedEnergyKwh: 9, deliverableEnergyKwh: 2, maxPowerKw: 5, issues: ['Energy committed twice']}}}});
assert.equal(failed.scenario.available, false, 'no numbers when the double-counting check fails');
assert.deepEqual([...failed.scenario.issues], ['Energy committed twice']);
assert.match(roi.issueText('energy_overcommitted'), /more energy/);
assert.match(roi.issueText('power_overcommitted:evening_peak'), /the evening peak/);
assert.equal(roi.exclusionText('mutually_exclusive_with:grid-service-3'), "Can't be combined with grid-service-3");

// --- Display helpers -----------------------------------------------------
assert.equal(display.formatMoney(399, 'ILS'), '₪399');
assert.equal(display.formatMoney(1.5, 'ILS'), '₪1.50');
assert.equal(display.formatMoney(1234, null), '1,234');
assert.equal(display.formatMoney(1234, 'bad'), '1,234');
assert.equal(display.formatMoney(null, 'ILS'), '—');
assert.equal(display.formatYears(null, 10), 'More than 10 years', 'X33');
assert.equal(display.formatYears(62.66, 10), '62.7 years');
assert.equal(display.formatYears(null, 10, -120), 'Does not pay back', 'a loss every year never pays back');
assert.equal(display.formatYears(null, 10, 399), 'More than 10 years');
const ruleBase = {code: 'X', jurisdiction: 'IL', category: 'premium', title: 't', summary: null, effectiveDate: null, expiresAt: null,
  sourceUrl: 'https://example.test', lastReviewedAt: '2026-12-15T00:00:00Z'};
const pending = display.ruleRowView({...ruleBase, status: 'pending_decision', inForce: false, inForceReason: 'not_enacted'});
assert.equal(pending.effect, 'Proposal, not in force');
assert.equal(pending.tone, 'pending');
assert.equal(pending.jurisdiction, 'Israel');
const later = display.ruleRowView({...ruleBase, jurisdiction: 'EU', status: 'enacted', effectiveDate: '2027-02-18T00:00:00Z', inForce: false, inForceReason: 'not_yet_effective'});
assert.equal(later.effect, 'Enacted, starts later');
assert.equal(later.effective, 'from 18 Feb 2027');
const live = display.ruleRowView({...ruleBase, status: 'enacted', effectiveDate: '2026-01-01T00:00:00Z', inForce: true, inForceReason: 'in_force'});
assert.equal(live.tone, 'binding');

console.log('batteries: ok');
