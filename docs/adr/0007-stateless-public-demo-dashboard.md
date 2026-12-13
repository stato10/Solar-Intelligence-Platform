# ADR-0007: Anonymous demo dashboard is stateless and flag-gated

**Status:** Accepted (implemented in PR #1)
**Date:** 2026-12-13
**Deciders:** Avraham (delegated the choice to the review)

## Context
Logged-out visitors see a demo dashboard (`fetchDashboardForSession` fallback in the web app), served
by the public `POST /dashboard/aggregate`. That route read and wrote the cached snapshot of any
`siteId` sent in the body, which let anyone read another user's data or poison it (C1). A separate
`POST /dashboard/demo/seed` created users with known passwords in every environment (C2).

## Decision
Keep the anonymous demo, but make `POST /dashboard/aggregate` stateless: it never reads or writes
stored site data. Only the ownership-checked `GET /dashboard/site/:siteId` persists snapshots.
`PUBLIC_DEMO_ENABLED` (default on) can turn the anonymous demo off. Demo seeding is a dev tool behind
`DEMO_SEED_ENABLED`, off by default in production, and seeded users cannot log in.

## Options Considered

### Option A: Stateless public demo (chosen)
| Dimension | Assessment |
| --- | --- |
| Complexity | Low |
| Cost | Engine/provider calls per anonymous view (bounded by rate limits in PR #3) |
| Scalability | Fine; could be cached by input hash later |

**Pros:** keeps the marketing/demo experience, closes the data leak.
**Cons:** anonymous traffic can still spend provider quota; needs rate limiting and monitoring.

### Option B: Remove the anonymous dashboard
**Pros:** smallest attack surface. **Cons:** logged-out visitors lose the product preview.

### Option C: Static pre-computed demo JSON
**Pros:** zero runtime cost. **Cons:** stale; diverges from real output. A good later optimization.

## Consequences
- Rule: public routes never take a resource id that maps to stored user data.
- Revisit: switch to Option C if anonymous traffic becomes costly.
