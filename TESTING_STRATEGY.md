# Testing Strategy

## Data alignment regressions
Run `node --test apps/api/tests/alignment.test.cjs` (also in API CI).
The suite covers measured-zero mode/loss arithmetic, invalid inputs, site-local
timestamps across winter/summer and DST ambiguity, and mocked SolarEdge requests,
response units and missing timezone rejection. No private credentials or network
are needed. Run API typecheck/build and web lint/build for the alignment changes.

Task 9.12: `node apps/web/tests/profile-prefill.mjs` executes the actual server-page
module with mocked session I/O, checking absent-session gating, forwarding the
active-site/token to the existing loader, currency-matched rates, zero rates,
partial profile failures and no credential fields serialized in the profile.
This is not a live authenticated account test. Hourly engine suite now has nine
tests including quality and sorted/duplicate/negative marginal comparisons;
HTTP smoke checks the new fields. Browser guest flow checks settings links,
synthetic declaration lock, reference default for imports and result explanations.

Task 9.11: `python apps/engine/tests/test_hourly_battery.py` tests chronological
dispatch, energy conservation, power/reserve/export bounds, terminal energy,
negative savings and CSV data rejection. `python apps/api/tests/run_hourly_battery_smoke.py`
tests the running API+engine on the synthetic template and six invalid payloads.
Archive tests also cover offline Ausgrid GG and GC+CL conversion. Browser:
load synthetic example, enter rates, compare; select the local measured CSV,
declare provenance, compare 744 hours; blank one measurement and verify an error.
No external network or credentials are needed for these verification flows.

Task 9.10 extends `python apps/engine/tests/test_upgrades.py` to 22 tests,
covering full reserve, zero/partial export allowances, degradation, cumulative
recovery and quote-aware candidate ranking. The upgrades HTTP smoke also verifies
new DTO fields, null rejection and the v2 response. Browser checks cover the
three-size table, missing quotes, cap/reserve/degradation input and exported brief.

## Forecast shadow experiment (Task 9.6)
Aligned-data extension (Task 9.9):
`python apps/engine/tests/test_ausgrid_normalization.py` verifies winter UTC
mapping, interval energy units, quality exclusions and past-only persistence.
The archive suite also checks offline ZIP preparation, fixed public GET privacy,
source hashes and missing-coordinate capture rejection. See
`docs/ausgrid-aligned-sample.md` for the actual local run and its limitations.

Public-data extension (Task 9.8):
`python apps/engine/tests/test_pvdaq_normalization.py` tests energy integration,
quality exclusions, explicit duplicate handling and interval alignment.
The archive suite below also checks the fixed GET-only public downloader.
Optional Parquet support is specified in
`scripts/forecast_shadow/requirements-pvdaq.txt`; ordinary CI tests do not download
public data or require that optional package.

Run from the repository root with the engine dependencies installed:
```text
python apps/engine/tests/test_forecast_evaluation.py
python -m unittest discover -s scripts/forecast_shadow/tests -v
python -m scripts.forecast_shadow.demo --output-dir tmp/forecast-shadow-demo
```
Use a fresh demo directory on repeats. Tests cover deterministic metrics,
anti-leakage capture, common cohorts, interval quality/coverage, immutable forecast
storage, observation revisions, source separation, raw Open-Meteo normalization,
and CLI import/report roundtrips. Live provider access and measured-site accuracy
are separate acceptance gates; synthetic tests are not a live benchmark.

> Phase gates and the current command list. The target strategy (test stack, coverage targets,
> first suites to write) is in [`docs/testing-strategy.md`](docs/testing-strategy.md).

## Purpose
Define a phase-aware testing system that keeps contracts stable, prevents regressions, and supports deterministic outputs for engine-driven modules.

## Execution Control Alignment
- This file is the executable verification source for task/phase closure.
- Use with: `WORKFLOW_RULES.md`, `SYNC_PROTOCOL.md`, `PHASE_GATE_CHECKLIST.md`.
- A task is not `done` without running the relevant checks listed here.

## Quality Gates by Layer

Engine (`apps/engine`):
- Unit tests for deterministic computation modules (forecast normalization, soiling, heat, risks, opportunity, financial).
- Fixture-based golden tests for `POST /calculate/v1` output stability.
- Determinism check: same input fixture must produce same normalized JSON output across repeated runs.

API (`apps/api`):
- Contract tests for `POST /api/v1/integrations/engine/calculate/v1`.
- DTO validation tests for request payload acceptance/rejection.
- Provider integration smoke tests for OpenWeather, Open-Meteo, PVGIS (real and fallback paths).

Web (`apps/web`):
- Component-level rendering checks for loading/error/empty states.
- Snapshot/structure checks for dashboard response mapping.
- End-to-end flow smoke for auth -> onboarding -> dashboard.

## Test Pyramid

1. Unit (fastest, largest count):
- Engine pure functions and deterministic calculations.
- API mapping/validation helpers.

2. Contract (medium):
- API <-> engine request and response schema assertions.
- Provider adapter contract shape checks.

3. Integration (slower):
- Live provider smoke tests (rate-limited, low frequency).
- Dashboard aggregated endpoint checks.

4. End-to-End (smallest):
- Demo flow with seeded data.

## Phase-Aware Test Gates

Phase 4 gate:
- Engine fixtures exist for baseline, high-risk, low-risk, and tariff scenarios.
- Golden output checks pass.
- API contract endpoint returns schema-valid payload for all fixtures.

Phase 5 gate:
- Dashboard aggregation contract tests pass.
- Snapshot tests for dashboard payloads pass.

Phase 6 gate:
- UI state tests pass (loading/error/empty/success).
- End-to-end flow passes on demo seed.

Phase 7 gate:
- AI fallback tests pass without OpenAI key.
- Deterministic references always present in insight payloads.

## Fixtures and Golden Files

Engine fixture location:
- `apps/engine/tests/fixtures/engine/v1/input-*.json`
- `apps/engine/tests/fixtures/engine/v1/expected-*.json`

Fixture set (minimum):
- `input-baseline.json`
- `input-high-risk.json`
- `input-low-risk.json`
- `input-tariff-sensitive.json`
- `input-weather-severe.json`

Golden testing rules:
- Compare normalized JSON with sorted keys.
- Numeric precision fixed to 2 decimals where applicable.
- Fail tests on missing fields or additional undeclared keys in contract-critical sections.

## CI Hooks

Required checks before merge:
- API build succeeds.
- Engine syntax checks succeed.
- Fixture runner passes.
- API-engine contract smoke passes.
- Dashboard contract smoke passes when aggregate payload logic changes.
- Dashboard snapshot passes when dashboard data shape changes.

Recommended commands:
- `npm run lint`
- `npm --workspace @sip/api run build`
- `python -m py_compile apps/engine/src/main.py`
- `python apps/engine/tests/run_golden.py`
- `python apps/api/tests/run_engine_contract_smoke.py`
- `python apps/api/tests/run_dashboard_contract_smoke.py`
- `python apps/api/tests/run_dashboard_snapshot.py`

HTTP smoke prerequisites:
- API service must be running on the expected local URL configured in each runner script.
- Use seeded fixture data and baseline contracts before comparing shape snapshots.

## Runtime Smoke Policy

Provider live tests are constrained:
- Keep calls minimal.
- Use one canonical coordinate fixture.
- Run full live provider suite on demand and pre-release only.
# Upgrade Studio verification (task 9.1)

- `python apps/engine/tests/test_upgrades.py`: 16 deterministic unit tests,
  including a 36-combination energy-bound check.
- `python apps/api/tests/run_upgrades_contract_smoke.py`: running API + engine;
  validates the public DTO boundary, energy-balance errors, omitted prices,
  and negative incremental returns. Uses `API_BASE_URL` when supplied.
- `npm run lint:web`, `npm run build:web`, `npm run lint:api`, `npm run build:api`.
- Browser: home → Upgrade Studio, compare missing costs then supplied quotes,
  select a scenario, save/restore draft, invalid inputs, service unavailable,
  and download a brief. Confirm edits invalidate old results.
- Existing engine golden scenarios and API-engine/dashboard contract checks
  remain regression gates when their services are available.
