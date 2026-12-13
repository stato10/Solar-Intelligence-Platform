# ADR-0006: Stateless JWT auth with per-resource ownership checks

**Status:** Accepted; the token storage part is to be superseded (see debt H1)
**Date:** 2026-12-13
**Deciders:** Avraham

## Context
The API needs to identify users and make sure each user only reaches their own sites, systems,
tariffs, devices, leads and telemetry. Most page loads come from Next.js Server Components calling
the API server-to-server.

## Decision
The API issues a signed HS256 JWT on login/register (`jsonwebtoken`, bcrypt for passwords).
`JwtAuthGuard` validates the bearer token on protected routes. Authorization is enforced per
resource in services: every lookup by id is scoped to the caller's `userId` (directly or through
`site.userId`). PR #3 makes the guard load the user from the DB on each request and adds
`User.tokenVersion`, so role changes and deletions take effect immediately.

## Options Considered

### Option A: Stateless JWT + ownership checks in services (chosen)
| Dimension | Assessment |
| --- | --- |
| Complexity | Low |
| Cost | None |
| Scalability | No session store needed |
| Team familiarity | High |

**Pros:** simple, works for server-to-server calls from Next.js.
**Cons:** revocation needs a DB check or token version; ownership checks are easy to forget on a
new route (that is how C1 and H8 happened).

### Option B: Server-side sessions (DB/Redis)
**Pros:** instant revocation. **Cons:** session store; more moving parts now.

### Option C: Managed auth provider (Clerk, Auth0, …)
**Pros:** MFA, email verification, password reset out of the box. **Cons:** vendor cost and lock-in,
migration of existing users.

## Consequences
- Every new route needs an ownership test (user A cannot read or change user B's data).
- Known gap: the web app stores the token in `localStorage` and a JS-written cookie (H1). A follow-up
  ADR will decide on HttpOnly cookie + short access token + refresh rotation, or a managed provider.

## Action Items
1. [ ] Ownership tests for every id-taking route (see testing strategy).
2. [ ] ADR for secure web session handling (H1).
3. [ ] A typed `@CurrentUser()` decorator instead of `@Request() req: any` (M3).
