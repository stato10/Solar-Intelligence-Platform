# Testing Strategy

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
