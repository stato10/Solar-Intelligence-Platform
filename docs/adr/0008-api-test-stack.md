# ADR-0008: API tests with Jest + Supertest against a real PostgreSQL

**Status:** Proposed
**Date:** 2026-12-13
**Deciders:** Avraham

## Context
`apps/api` has no unit or integration test runner. Verification is ad-hoc Python/mjs smoke scripts
that need a running stack and are not in CI (debt M1). The worst audit findings (C1, H8) were
authorization bugs, which only integration tests through HTTP catch reliably.

## Decision
Use Jest (the NestJS default) with `ts-jest` for unit tests, and Supertest over a real
`INestApplication` for integration tests. Integration tests run against a real PostgreSQL 16:
a `services: postgres` container in GitHub Actions and the local Postgres/Docker in development,
with `prisma migrate deploy` before the run and per-test data isolation. External providers and
OpenAI are replaced with the existing mock adapters.

## Options Considered

### Option A: Jest + Supertest + real Postgres (chosen)
| Dimension | Assessment |
| --- | --- |
| Complexity | Low–Medium |
| Cost | Free; CI minutes |
| Team familiarity | NestJS default, widely documented |

**Pros:** tests the real guards, pipes, Prisma queries and migrations; catches IDOR bugs.
**Cons:** slower than pure unit tests; needs DB lifecycle handling.

### Option B: Vitest
**Pros:** faster, ESM-native. **Cons:** extra config with Nest decorators/metadata (SWC plugin);
less standard in Nest docs.

### Option C: Mocked Prisma only
**Pros:** fast. **Cons:** misses query, migration and constraint bugs, which is where the audit found problems.

## Consequences
- CI gets an `api-test` job with a Postgres service.
- The existing Python smoke scripts stay as contract/snapshot checks until replaced.

## Action Items
1. [ ] Add Jest config, `test` / `test:e2e` scripts and a test DB helper in `apps/api`.
2. [ ] First suite: ownership tests for sites, systems, tariffs, devices, leads, telemetry, dashboard.
3. [ ] Add the job to `.github/workflows/ci.yml` as a required check.
