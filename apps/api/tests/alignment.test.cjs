require('ts-node').register({ project: require('node:path').join(__dirname, '../tsconfig.json'), transpileOnly: true });
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { formatSiteTime, parseSiteTime, resolveSiteTimeSeries } = require('../src/telemetry/connectors/site-time');
const { SolarEdgeConnector } = require('../src/telemetry/connectors/solaredge.connector');
const { LossEngine } = require('../src/engine/loss.engine');
const { IntelligenceEvaluatorService } = require('../src/intelligence/intelligence-evaluator.service');

test('site time handles winter, summer and fractional offsets independently of host timezone', () => {
  for (const [wall, zone, utc] of [
    ['2026-01-15 12:00:00', 'Asia/Jerusalem', '2026-01-15T10:00:00.000Z'],
    ['2026-07-15 12:00:00', 'Asia/Jerusalem', '2026-07-15T09:00:00.000Z'],
    ['2026-07-15 12:00:00', 'Asia/Kolkata', '2026-07-15T06:30:00.000Z'],
    ['2026-07-15 00:00:00', 'UTC', '2026-07-15T00:00:00.000Z']
  ]) {
    assert.equal(parseSiteTime(wall, zone).toISOString(), utc);
    assert.equal(formatSiteTime(new Date(utc), zone), wall);
  }
});

test('ambiguous, nonexistent and malformed vendor dates are rejected', () => {
  for (const value of ['2026-11-01 01:30:00', '2026-03-08 02:30:00', '2026-02-30 12:00:00', 'not a date']) {
    assert.throws(() => parseSiteTime(value, 'America/New_York'));
  }
  assert.throws(() => parseSiteTime('2026-01-01 12:00:00', 'invalid/zone'));
});

test('autumn repeated hour resolves by order and the skipped spring hour is dropped, not fatal', () => {
  const autumn = resolveSiteTimeSeries(
    ['2026-11-01 00:45:00', '2026-11-01 01:30:00', '2026-11-01 01:30:00', '2026-11-01 02:00:00'],
    'America/New_York'
  );
  assert.deepEqual(autumn.map((d) => d && d.toISOString()), [
    '2026-11-01T04:45:00.000Z', '2026-11-01T05:30:00.000Z', '2026-11-01T06:30:00.000Z', '2026-11-01T07:00:00.000Z'
  ]);
  const spring = resolveSiteTimeSeries(['2026-03-08 01:45:00', '2026-03-08 02:30:00', '2026-03-08 03:00:00'], 'America/New_York');
  assert.deepEqual(spring.map((d) => d && d.toISOString()), ['2026-03-08T06:45:00.000Z', null, '2026-03-08T07:00:00.000Z']);
  // A label that repeats more often than it can is dropped rather than guessed.
  assert.equal(resolveSiteTimeSeries(['2026-01-15 12:00:00', '2026-01-15 12:00:00'], 'Asia/Jerusalem')[1], null);
});

test('zero production remains a measured total loss; invalid values are not measured', () => {
  const input = { expectedKwh: 10, actualKwh: 0, mode: 'real', selfConsumptionRatio: 0.5,
    tariff: { currency: 'ILS', importRate: 0.6, exportRate: 0.2 },
    factors: { radiation: 1, temperature: 1, cloud: 1, dust: 1, soiling: 1 }, hasHistoricalData: false };
  const engine = new LossEngine();
  assert.equal(engine.calculateLoss(input).totalLossKwh, 10);
  assert.equal(engine.calculateLoss(input).totalMoneyLossIls, 4);
  for (const actualKwh of [undefined, null, NaN, Infinity, -1]) {
    assert.equal(engine.calculateLoss({ ...input, actualKwh }), null);
  }
  assert.equal(engine.calculateLoss({ ...input, mode: 'forecast' }), null);
});

test('intelligence keeps zero measured and uses estimation only for missing or invalid readings', () => {
  let received;
  const service = new IntelligenceEvaluatorService(
    { derive: () => ({}) }, { derive: () => ({ currentMonthlyIls: 0, headroomMonthlyIls: 0 }) },
    { derive: () => [] }, { derive: () => [] }, { derive: () => [] },
    { estimate: () => ({ estimatedKwh: 7, factors: {} }) },
    { calculateLoss: (input) => { received = input; return null; } },
    { simulate: () => [] }, { generateRecommendations: () => [] }
  );
  for (const actualKwh of [0, 5, undefined, null, NaN, Infinity, -1]) {
    service.evaluate({
      benchmark: { expectedProductionKwh: 10 }, engineContext: { actualKwh }, selfConsumption: {},
      soiling: { estimatedLossPercent: 0, cleaningRecommended: false }, heat: { estimatedLossPercent: 0 }
    });
    const measured = actualKwh === 0 || actualKwh === 5;
    assert.equal(received.mode, measured ? 'real' : 'estimated');
    assert.equal(received.actualKwh, measured ? actualKwh : 7);
  }
});

test('SolarEdge converts request and response time, validates units and never guesses a missing zone', async () => {
  const originalFetch = global.fetch;
  let zone = 'Asia/Jerusalem';
  let unit = 'Wh';
  const calls = [];
  global.fetch = async (url) => {
    calls.push(new URL(url));
    return { ok: true, json: async () => url.includes('/details')
      ? { details: { location: { timeZone: zone } } }
      : { energy: { unit, timeUnit: 'QUARTER_OF_AN_HOUR', values: [
        { date: '2026-07-15 12:00:00', value: 0 },
        { date: '2026-07-15 12:15:00', value: 100 },
        { date: '2026-07-15 12:30:00', value: -1 },
        { date: '2026-07-15 12:45:00', value: null }
      ] } } };
  };
  try {
    const connector = new SolarEdgeConnector();
    const args = [{ apiKey: 'test-only', externalSystemId: '1' }, new Date('2026-07-15T09:00:00Z'), new Date('2026-07-15T10:00:00Z')];
    const readings = await connector.fetchReadings(...args);
    assert.equal(calls[1].searchParams.get('startTime'), '2026-07-15 12:00:00');
    assert.equal(calls[1].searchParams.get('endTime'), '2026-07-15 13:00:00');
    assert.equal(readings.length, 2);
    assert.equal(readings[0].timestamp.toISOString(), '2026-07-15T09:00:00.000Z');
    assert.equal(readings[0].productionWh, 0);
    unit = 'kWh';
    await assert.rejects(connector.fetchReadings(...args), /unsupported energy unit/);
    zone = undefined;
    await assert.rejects(connector.fetchReadings(...args), /timezone is missing/);
  } finally { global.fetch = originalFetch; }
});
