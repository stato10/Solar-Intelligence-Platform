# ADR-0001: Record architecture decisions

**Status:** Accepted
**Date:** 2026-12-13
**Deciders:** Avraham

## Context
Decisions so far live in root planning docs (`ARCHITECTURE.md`, `PROJECT_BOOTSTRAP.md`,
`EXECUTION_PLAN.md`) mixed with phase plans and status. The reasons behind choices (why a separate
Python engine, why stateless JWT) are hard to find, and the 2026-12 audit showed decisions being
reversed silently (e.g. tables created with `db push` instead of migrations).

## Decision
Record each significant architectural decision as a short ADR in `docs/adr/`, numbered, using
`template.md`. Existing key decisions are back-filled as ADR-0002…0007.

## Options Considered

### Option A: ADRs in the repo (chosen)
| Dimension | Assessment |
| --- | --- |
| Complexity | Low |
| Cost | A few minutes per decision |
| Scalability | Scales with the team; reviewed in PRs like code |
| Team familiarity | Standard practice |

**Pros:** versioned with the code, reviewable, discoverable by humans and by Claude.
**Cons:** needs discipline to write before implementing.

### Option B: Keep updating `ARCHITECTURE.md` only
**Pros:** one file. **Cons:** describes the current state but not why, or what was rejected.

## Consequences
- Easier: onboarding, reviewing structural PRs, knowing what not to undo.
- Harder: structural changes need a short write-up first.
- `CLAUDE.md` requires an ADR for new services, datastores, auth changes and deploy targets.
