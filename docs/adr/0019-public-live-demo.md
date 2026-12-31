# ADR-0019: The public live demo replays a recorded sample site

**Status:** Proposed
**Date:** 2026-12-31
**Deciders:** Avraham (asked for a live demo with test data, and to be asked before anything that costs money)

## Context
The portfolio needs a demo that opens without sign-up. The full stack needs PostgreSQL, an always-on
API, provider keys and an OpenAI key. That costs money or falls asleep on free plans, and strangers
would spend the quotas and store personal details.

## Decision
Host two free Vercel projects: the normal web app with `DEMO_MODE=true`, and a small stateless FastAPI
app (`apps/engine/demo`) that takes the API's place. It replays responses recorded from the real stack
with an invented site, moves their dates to today, runs the real engine for the calculators, and
refuses every other write. The demo says on every page that it is partial and what the full version needs.

## Options Considered

### Option A: Recorded site plus the real engine (chosen)
**Pros:** free, nothing to leak or reset, the same pages and calculations as the product.
**Cons:** the recording goes stale when a response changes shape; settings and accounts cannot be tried.

### Option B: The whole stack on free plans
**Pros:** everything works. **Cons:** a database and API that sleep or expire, abuse of sign-up and
provider quotas, strangers' data to look after.

### Option C: Screenshots or a video
**Pros:** no upkeep. **Cons:** a visitor cannot try anything.

## Trade-off Analysis
Option A shows the interface and the calculations, which is what a visitor judges, without the cost
and data duties of Option B.

## Consequences
- Easier: the demo has no secrets and no stored data.
- Harder: a changed API response needs a new recording ([`docs/live-demo.md`](../live-demo.md)).
- `DEMO_MODE` skips sign-in for the sample session, so it must stay off in production (deploy checklist).
- Revisit when: the product itself is hosted.
