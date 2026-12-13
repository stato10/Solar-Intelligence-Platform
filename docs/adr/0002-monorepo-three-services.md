# ADR-0002: npm-workspaces monorepo with web, api and engine services

**Status:** Accepted (back-filled; decision made in Phase 0)
**Date:** 2026-12-13
**Deciders:** Avraham

## Context
The product needs a rich web UI, a backend that owns auth, persistence and third-party integrations,
and numeric calculations that must be reproducible. One developer, early stage, wants one place to
change contracts across all layers.

## Decision
One repository with npm workspaces: `apps/web` (Next.js), `apps/api` (NestJS), `apps/engine`
(FastAPI), and shared `packages/types` / `packages/config`. Each app ships as its own container.
Runtime path: Web → API → Engine; the web app never calls the engine or third parties directly.

## Options Considered

### Option A: Monorepo, three services (chosen)
| Dimension | Assessment |
| --- | --- |
| Complexity | Medium (two languages, three deployables) |
| Cost | Three runtimes to host |
| Scalability | API and engine scale independently |
| Team familiarity | TypeScript + Python |

**Pros:** atomic cross-layer changes; Python for numeric code; clear boundaries.
**Cons:** shared contracts must be kept in sync (currently duplicated, see debt M4); lockfile and
hoisting issues across workspaces (fixed in PR #2).

### Option B: Next.js full-stack only (route handlers + TS calculations)
**Pros:** one deployable, simplest hosting. **Cons:** calculations in TS, heavier coupling of UI and
backend, harder to run scheduled telemetry sync.

### Option C: Separate repositories
**Pros:** independent release cadence. **Cons:** cross-repo contract changes; overkill for one team.

## Consequences
- Easier: one PR changes contract + producer + consumer.
- Harder: three CI jobs, three Dockerfiles, two toolchains.
- Revisit when: teams split, or the engine needs its own release cycle.

## Action Items
1. [ ] Move duplicated contracts into `@sip/types` (debt M4).
2. [ ] Production-grade multi-stage Dockerfiles (debt M5).
