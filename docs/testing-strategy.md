# Testing Strategy

How we test the platform, what exists today, the gaps, and the order to close them.
`TESTING_STRATEGY.md` at the repo root keeps the phase gates and the current command list; this
document is the target strategy. Decided test stack for the API: [ADR-0008](adr/0008-api-test-stack.md).

## Principles

1. **Every fix ships with a test** that fails before the fix and passes after it.
2. **Test the risk, not the line count.** Priority: authorization boundaries → money and calculations
   → data integrity (migrations, constraints) → contracts between services → UI states.
3. **Real database for anything that touches Prisma.** Mocked Prisma hides the query and migration
   bugs the audit found (C3, D1).
4. **No network in tests.** External providers and OpenAI use the existing mock adapters. Live provider
   smoke tests run on demand only.
5. **Deterministic:** fixed clocks and seeds; no test depends on another's data or on run order.

## Pyramid by service

```
               /  E2E (Playwright)  \          ~5 journeys: demo, register → onboarding → dashboard, settings
             /  Contract + integration \       API over HTTP + real Postgres; API ↔ engine contract
           /      Unit (most tests)      \     engine calculators, API services/mappers, web view-models
```

| Area | Test type | Tool | Runs in CI | Today |
| --- | --- | --- | --- | --- |
| Engine calculators (soiling, heat, risk, financial, forecast) | Unit | pytest | yes | ✗ (none) |
| Engine `POST /calculate/v1` output stability | Golden fixtures | `run_golden.py` | yes | ✓ |
| API services, mappers (aggregate → AI input), freshness policy, crypto | Unit | Jest | yes | ✗ |
| API authorization (ownership) for every id-taking route | Integration (HTTP + DB) | Jest + Supertest + Postgres | yes | ✗ |
| API DTO validation (reject bad/extra fields, bounds) | Integration | Jest + Supertest | yes | ✗ |
| Migrations apply on an empty DB; no schema drift | Integration | `prisma migrate deploy` + `migrate diff` | yes | ✗ |
| API ↔ engine contract | Contract | `run_engine_contract_smoke.py` → Jest later | on demand | partial |
| Dashboard payload shape | Snapshot/contract | `run_dashboard_*.py` → Jest later | on demand | partial |
| Provider adapters (vendor JSON → normalized) | Contract with recorded fixtures | Jest | yes | ✗ |
| Web view-models and contract parsing (Zod) | Unit | Vitest | yes | ✗ |
| Web pages: loading / empty / error / success states | Component | Vitest + Testing Library | yes | ✗ |
| Critical journeys | E2E | Playwright against a seeded stack | nightly / pre-release | ✗ |
| Live providers (PVGIS, Open-Meteo, OpenWeather, OpenCage) | Smoke | scripts | manual, pre-release | partial |

## Coverage targets

Line coverage is a signal, not a goal. Targets for the new suites:

| Scope | Target |
| --- | --- |
| Engine calculators | ≥ 90% lines, every branch of each formula |
| API `auth`, `domain/*` services, `dashboard`, `leads`, `telemetry` | ≥ 80% lines |
| Authorization | **100% of routes that take a resource id** have a cross-user test |
| Web `lib/view-models`, `lib/contracts` | ≥ 80% lines |
| UI components | state coverage (loading/empty/error/success) for every page, not a % |

## Example test cases (first suites to write)

**Ownership (API, integration)** — for each of sites, solar systems, tariffs, devices, leads,
telemetry connections, `GET /dashboard/site/:siteId`:
- user A creates a resource; user B `GET`/`PATCH`/`DELETE` by id → 404, and the row is unchanged
- list endpoints for B never include A's rows
- anonymous request → 401
- `POST /dashboard/aggregate` with A's `siteId` → no stored data returned, no rows written (regression for C1)

**Auth (API, integration)**
- register normalizes email; duplicate register does not reveal existence (after M10b)
- password > 72 chars → 400; wrong password and unknown email → same 401
- token of a deleted user → 401; role change bumps `tokenVersion` → old token 401
- 11th login per minute → 429

**Pagination (API, after D1)**
- `limit` above max → 400 or clamped; `total` matches `count`; second page has no overlap

**Engine (pytest)**
- each calculator: nominal, zero production, extreme temperature, missing optional inputs
- financial: tariff edge cases (zero, negative export, time-of-use window), rounding to 2 decimals
- property: same input twice → byte-identical output

**Migrations (CI)**
- empty Postgres → `migrate deploy` succeeds → `migrate diff` against `schema.prisma` is empty

**Web**
- view-model maps a full aggregate, a partial one (missing weather), and an empty one
- dashboard page renders the error state when the API returns 500, and the empty state with no sites

## Gaps, in order

1. Jest + Supertest harness in `apps/api` with a Postgres service in CI, and the ownership suite (M1).
2. Migration/drift job in CI (X1).
3. pytest for the engine alongside the golden tests (L3).
4. Move the Python smoke scripts into Jest contract tests so they run in CI without a pre-started stack.
5. Vitest for web view-models and page states.
6. Playwright for 3–5 journeys, nightly.

## Conventions

- API unit tests next to the code: `*.spec.ts`. API integration tests: `apps/api/test/**/*.e2e-spec.ts`.
- Engine tests: `apps/engine/tests/test_*.py`; fixtures stay in `tests/fixtures/engine/v1`.
- Web tests next to the code: `*.test.ts(x)`.
- Test data via small factories (`createUser`, `createSite`), never shared seed rows.
- A flaky test is fixed or deleted within a week, never retried in CI.
