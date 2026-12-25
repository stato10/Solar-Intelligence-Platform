# ADR-0018: Browser tests run the whole stack

**Status:** Proposed
**Date:** 2026-12-25
**Deciders:** Avraham

## Context
The API has integration tests ([ADR-0008](0008-api-test-stack.md)) and the web app has checks of single
functions, but nothing in CI opened the product in a browser. Faults between the parts went unseen: the
"Create free account" button of the preview dashboard led to a page that does not exist.

## Decision
Test the critical journeys with `@playwright/test`, on every pull request, against production builds of
the web app and the API, the real engine and a real Postgres. Only the outside providers are replaced, by
a local HTTP server that the API's own adapters call.

## Options Considered

### Option A: whole stack, stand-in providers over HTTP (chosen)
**Pros:** covers cookies, the backend proxy, migrations, provider adapters and the engine together;
repeatable; needs no keys. **Cons:** needs four services and two builds, a few minutes of CI.

### Option B: web app only, with the API's answers faked in the browser
**Pros:** fast and simple. **Cons:** pages are rendered on the server, where a browser cannot fake the
answers, and a fake answer hides exactly the faults between services we want to find.

### Option C: whole stack with the API's built-in mock providers
**Pros:** no stand-in server. **Cons:** weather and air quality have no mock mode, so the tests would call
the internet, and the real adapters would stay untested.

## Consequences
- Easier: a broken path from sign-up to the dashboard blocks the pull request.
- Harder: a new outside provider needs an address in the API's configuration and an answer in
  `apps/web/e2e/support/provider-stub.mjs`. Air quality got its missing `OPEN_METEO_AIR_QUALITY_BASE_URL`.
- New development dependency: `@playwright/test`, pinned to an exact version because each version needs its
  own browser build. It is not part of any production image.
- Revisit when: the run takes over about ten minutes, or the sign-in limit (X62) gets in the way.
