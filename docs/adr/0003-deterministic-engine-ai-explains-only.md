# ADR-0003: Deterministic Python engine; AI only explains

**Status:** Accepted (back-filled)
**Date:** 2026-12-13
**Deciders:** Avraham

## Context
Users act on forecasts and money estimates (savings, losses, opportunities). These numbers must be
reproducible, testable and explainable. LLMs are useful for plain-language explanations but are not
reliable calculators and cost money per call.

## Decision
All scores, forecasts and financial values are computed by `apps/engine` (`POST /calculate/v1`), a
pure FastAPI service with no network access, verified by golden fixtures. The AI layer in
`apps/api/src/ai` receives only deterministic outputs, returns structured explanations, and has a
deterministic template fallback when no API key is configured or the call fails.

## Options Considered

### Option A: Deterministic engine + explaining AI (chosen)
| Dimension | Assessment |
| --- | --- |
| Complexity | Medium |
| Cost | AI cost bounded to explanations; works with AI off |
| Scalability | Engine is stateless and cheap to scale |
| Team familiarity | Good |

**Pros:** reproducible numbers, golden tests, product works without OpenAI.
**Cons:** two places to evolve (engine formulas and AI prompts); engine is one 624-line file today.

### Option B: LLM computes and explains
**Pros:** fast to prototype. **Cons:** non-deterministic, untestable, costly, can invent numbers.

### Option C: Calculations in the NestJS API
**Pros:** one less service. **Cons:** numeric work in TS, mixes I/O with pure logic.

## Consequences
- Easier: regression testing via fixtures; trust in numbers.
- Harder: every formula change must update fixtures.
- Rules: no network/clock/randomness in the engine; AI never produces numbers that are shown as facts.

## Action Items
1. [ ] Split `apps/engine/src/main.py` into modules and add pytest unit tests.
2. [ ] AI input built on the server from stored data, with timeout, per-user quota and caching (H5).
