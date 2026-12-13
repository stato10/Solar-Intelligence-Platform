# Project alignment — 2026-09-14

This is the current implementation baseline, not a claim of production readiness.

Task 9.13 scope: correct the identified zero/timezone defects, align capability
claims and documentation, and verify affected paths. Database migration, engine
consolidation and new commercial integrations are outside this maintenance pass.
Done criteria: offline regressions, typecheck/build, existing engine/dashboard
contracts and documentation audit pass; remaining work has explicit tracker entries.

## Changes in this alignment pass

- Preserve measured zero in both intelligence mode selection and loss arithmetic.
  Missing/negative/non-finite inputs cannot masquerade as measured production.
- Convert SolarEdge request/response timestamps with the timezone from site details.
  Validate Wh and quarter-hour response metadata. Preserve zero readings and exclude
  null/negative readings. Reject unknown zones and ambiguous/nonexistent wall times.
- Add offline regression tests for loss/mode behavior, winter/summer/half-hour zones,
  DST transitions and the actual connector with mocked HTTP responses; run in CI.
- Correct automation copy to describe recommendations and compatibility checks.
- Correct architecture documentation to distinguish the Python and TypeScript paths,
  JSON-mode AI validation, placeholder packages and inactive infrastructure.

## Calculation responsibilities

| Output | Current owner | Interpretation |
| --- | --- | --- |
| Dashboard base calculation | Python `main.py` via API engine client | Model output with provider/input assumptions |
| Intelligence losses and quick scenarios | API `src/engine` via intelligence evaluator | Separate advisory estimates; fixed assumptions remain |
| Annual upgrade scenarios | Python `upgrades.py` | Explicit scenario comparison; assumed prices are not quotes |
| Hourly battery comparison | Python `hourly_battery.py` | Uploaded period only; no inferred annual savings |
| AI explanation | API `ai` | Explains computed inputs, with validated fallback |
| Forecast accuracy research | Local forecast shadow scripts + Python evaluator | Separate evaluation; not evidence of live accuracy by itself |

Do not move arithmetic between engines without parity fixtures for periods, units,
tariffs and measured/estimated provenance. The legacy intelligence calculators have
not been migrated in this pass; preserving current contracts avoids silently changing
recommendations under existing screens.

## Gates before live customer recommendations

1. **Aligned measurements:** join production and consumption on identical UTC periods,
   assess coverage, and keep estimated and mock values distinct. The dashboard does
   not currently pass a period-aligned measured `actualKwh` into the intelligence
   evaluator; this pass fixes its behavior when such an input is supplied, not that join.
2. **Historical SolarEdge data:** older imports may have stored local wall time as UTC.
   No existing rows were rewritten. Inspect source/timezone and re-import a verified
   interval before comparing old and new data. Do not blindly shift all existing rows.
3. **DST ingestion:** ambiguous autumn intervals are rejected, not assigned an arbitrary
   UTC instant. Because a failed batch does not advance sync, operator intervention or
   an offset-aware upstream export may be needed to resume across that interval.
4. **Financial consistency:** replace legacy fixed prices/self-consumption assumptions
   with explicit, sourced inputs and parity-tested canonical arithmetic. Legacy loss
   confidence is heuristic, including its measured-mode override; it is not calibrated
   statistical confidence. Do not advertise it as proven accuracy.
5. **Telemetry persistence:** overlap imports currently skip duplicate timestamps;
   corrections from the provider do not overwrite prior rows. Define versioning/upsert
   behavior and migration tests before relying on corrected historical totals.
6. **Operational pilot:** validate authenticated ownership, database migrations,
   telemetry sync and saved-profile flows with a test account. Mocked connector tests
   do not certify a live SolarEdge account.
7. **Commercial readiness:** real compatible equipment/quotes, production analytics,
   device dispatch and additional inverter adapters are separate work, not already live.

## Privacy and provider boundary

This pass does not upload source code, configure credentials, mutate customer data,
publish the application or contact installers. Tests mock vendor calls. SolarEdge
runtime sync requires authenticated details and energy requests; obtaining the zone
adds one details request per sync. The optional OpenAI path is an external data flow
when enabled, not a local model.

Provider schema reference: [SolarEdge Monitoring API — Site Details and Energy](https://knowledge-center.solaredge.com/sites/kc/files/se_monitoring_api.pdf).

## Verification commands

```text
node --test apps/api/tests/alignment.test.cjs
npm run lint:api
npm run build:api
npm run lint:web
npm run build:web
```

The regression suite does not require a running database, private data or API keys.

## Verification result

- Five new regression tests passed (multiple input/timezone cases per test).
- API typecheck/build and web lint/build passed.
- Python compile check and all 13 engine golden scenarios passed.
- All 13 API-to-engine contract scenarios passed against the local services.
- Dashboard contract smoke passed with its anonymous demo fixture.
- Diff whitespace check passed. No API payload or database schema changed.

Created: `site-time.ts`, `alignment.test.cjs`, this report. Modified: intelligence
evaluator, loss engine, SolarEdge connector, scheduler request-count comment,
automation page copy, CI, README, architecture, testing strategy and TODO tracker.
The consolidated engine and historical telemetry follow-ups are tracked as 9.14
and 9.15. Live authenticated telemetry and a visual browser walkthrough were not
performed in this maintenance pass.
