# Tech-Debt Backlog

The single prioritized backlog of technical debt. Source: the senior audit of 2026-12-13
(commit `93f7d29`, [report](https://claude.ai/artifact/WA7FV62B2f2C7oqHEdcaW6)); IDs (C/H/D/M) match
the report, `L` = low-severity items, `X` = items added after the audit.

**How to use it**
- Pick work from the top of the open list. Reference the ID in the branch/PR (`fix(api): D1 …`).
- When a PR fixes an item, move it to *Done* with the PR link in the same PR.
- Anything you find but don't fix goes here (not in a `TODO` comment), scored the same way.
- Re-score when context changes (e.g. going to production raises the risk of H1/M5/M8).

**Scoring** (engineering:tech-debt): Impact 1–5 (how much it slows us), Risk 1–5 (what happens if we
don't fix it), Effort 1–5 (5 = hardest). **Priority = (Impact + Risk) × (6 − Effort).**

## In flight (open PRs)

| ID | Item | PR |
| --- | --- | --- |
| X2 (part) | `effect` ≤ 3.22.0 ReDoS ([GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw)) via `prisma` → `@prisma/config`: root `overrides` to 3.22.6; CI now runs `npm audit --omit=dev --audit-level=high` (part of X1) | (this PR) |
| X2 (part) | `mysql2` ≤ 3.24.6 SQL injection ([GHSA-f763-mv98-7rv9](https://github.com/advisories/GHSA-f763-mv98-7rv9), via the `prisma` CLI; not reachable, the app uses Postgres) and `glob`/`minimatch` moderates (via jest and `@nestjs/cli`): root `overrides`; `npm audit` is clean | (this PR) |
| C1 | Public `POST /dashboard/aggregate` read/wrote any site's snapshot (IDOR + data poisoning) | [#1](https://github.com/stato10/Solar-Intelligence-Platform/pull/1) |
| C2 | Known placeholder password hashes; demo seed open in production | [#1](https://github.com/stato10/Solar-Intelligence-Platform/pull/1) |
| C3 | Three tables in the schema with no migration | [#1](https://github.com/stato10/Solar-Intelligence-Platform/pull/1) |
| H4 | Public provider/engine proxy routes spending paid quota | [#1](https://github.com/stato10/Solar-Intelligence-Platform/pull/1) |
| H8 | Lead intents leaking across users via `site-demo-001` | [#1](https://github.com/stato10/Solar-Intelligence-Platform/pull/1) |
| — | Lockfile out of sync; API fails to start after root `npm ci` | [#2](https://github.com/stato10/Solar-Intelligence-Platform/pull/2) |
| H2, H3, H6, H7, H10, M9 | Role from DB + token version, rate limiting, CORS/helmet, required encryption key, dependency upgrades, shared OpenAI client with timeout | [#3](https://github.com/stato10/Solar-Intelligence-Platform/pull/3) |
| H5, M10, M11 (partial) | AI timeout/model config; email normalization, 72-char password cap, bcrypt cost 12; production env checks for new secrets | [#3](https://github.com/stato10/Solar-Intelligence-Platform/pull/3) |

## Open backlog (highest priority first)

| # | ID | Category | Item | Where | I | R | E | **P** | Fix |
| ---: | --- | --- | --- | --- | :-: | :-: | :-: | :-: | --- |
| 1 | X1 | Infra | CI does not gate on schema drift, `npm audit`, or dependency updates | `.github/workflows/ci.yml` | 3 | 4 | 1 | **35** | `prisma migrate diff` drift job, `npm audit --omit=dev --audit-level=high`, Dependabot for npm/pip/actions |
| 2 | M1 | Test | No API unit/integration tests; smoke scripts not in CI | `apps/api/tests`, CI | 5 | 5 | 3 | **30** | [ADR-0008](adr/0008-api-test-stack.md): Jest + Supertest + Postgres; ownership tests first |
| 3 | D1 | Code/Perf | `findAll()` loads whole tables, filters/paginates in JS; `getOwnedSiteIds` loads every user's sites; no max `limit` | `domain/*/repositories`, `sites.service.ts`, `common/pagination.ts` | 3 | 4 | 2 | **28** | `where`/`skip`/`take`/`orderBy`/`count` in Prisma; cap limit at 100 |
| 4 | H9 | Infra/Sec | docker-compose: Postgres `trust` auth + exposed port, Redis without password, `JWT_SECRET` default `replace_me` | `docker-compose.yml` | 1 | 4 | 1 | **25** | Remove `trust`, bind DB/Redis to 127.0.0.1, no defaults for secrets |
| 5 | M5 | Infra | Dockerfiles run dev servers as root, `npm install`, no multi-stage; engine deps unpinned | `apps/*/Dockerfile`, `requirements.txt` | 2 | 4 | 2 | **24** | Build + runtime stages, non-root user, `next build`/standalone, `node dist/main`, pinned requirements, `HEALTHCHECK` |
| 6 | H1 | Security | JWT in `localStorage` + JS-written cookie (no HttpOnly/Secure), 7-day lifetime, no logout/revocation from the web | `auth-form.tsx`, `auth-token-cookie-sync.tsx` | 2 | 5 | 3 | **21** | ADR first; HttpOnly+Secure+SameSite cookie set server-side, 15-min access + rotating refresh token |
| 7 | M2 | Code | API "lint" is only `tsc`; no ESLint/Prettier; 51 `any` | `apps/api/package.json` | 3 | 2 | 2 | **20** | typescript-eslint strict, `no-explicit-any`, one Prettier config for the monorepo |
| 8 | M3 | Code | Response envelope duplicated per controller; `@Request() req: any`; no global exception filter | `*.controller.ts` | 3 | 2 | 2 | **20** | Envelope interceptor, typed `@CurrentUser()`, error filter with correlation id |
| 9 | L8 | Security | No Next middleware; each protected page guards itself | `apps/web` | 2 | 3 | 2 | **20** | One `middleware.ts`/`proxy.ts` redirecting to `/auth` (do with H1) |
| 10 | M7 | Security | Internal details exposed: engine health returns `engineBaseUrl`; provider errors returned as 400 | `engine-client.service.ts`, `telemetry.service.ts` | 1 | 3 | 1 | **20** | Generic client errors (502 upstream), details in logs only |
| 11 | M10b | Security | Register reveals existing emails ("User already exists"); no email verification | `auth.service.ts` | 2 | 3 | 2 | **20** | Uniform register response; verification flow later |
| 12 | M11b | Config | Env validation is manual and partial; `postgres:postgres` default inside code | `config/*`, `prisma.service.ts` | 2 | 3 | 2 | **20** | One schema for all env vars; fail startup in production instead of defaulting |
| 13 | D3 | Data | `LeadIntent` has no FKs to Site/User; code uses `(this.prisma as any).leadIntent` | `schema.prisma`, `leads.service.ts` | 2 | 2 | 1 | **20** | `@relation` with `onDelete`; drop `as any` |
| 14 | L5 | Code | Prisma client imported from `node_modules/.prisma/client/default` | `prisma.service.ts:3` | 1 | 3 | 1 | **20** | Import from `@prisma/client` or a configured output path |
| 15 | D2 | Data | Money stored as `Float` (tariffs, savings, prices, estimatedValue) | `schema.prisma` | 2 | 4 | 3 | **18** | `Decimal @db.Decimal(12,4)` + migration + mapping |
| 16 | H5b | Security/Cost | AI input still comes from the client; no per-user quota or result cache | `ai/ai.service.ts` | 2 | 4 | 3 | **18** | Build input on the server from `siteId`; cache by input hash; daily quota; `json_schema` outputs |
| 17 | M8 | Ops | Health doesn't check DB; logs are JSON inside strings; correlation id unbounded; no metrics/tracing | `app.controller.ts`, `request-logging.middleware.ts` | 3 | 3 | 3 | **18** | `@nestjs/terminus`, `nestjs-pino`, validate correlation id, OpenTelemetry |
| 18 | M6 | Arch | Telemetry scheduler uses an in-memory `running` flag; duplicate syncs with >1 replica; serial | `telemetry-sync.scheduler.ts` | 2 | 3 | 3 | **15** | pg advisory lock (now) or BullMQ on Redis (later), bounded concurrency + backoff |
| 19 | D4 | Data | Free-text `currency`; no "one active tariff per site"; Tariff 1:N in schema but 1:1 in service | `schema.prisma`, `tariffs.service.ts` | 2 | 3 | 3 | **15** | ISO-4217 enum/CHAR(3), partial unique index, pick one model (history by `effectiveFrom`) |
| 20 | D6 | Data | No CHECK constraints on tilt, azimuth, latitude, `usageFlexibilityLevel` | `schema.prisma` | 1 | 2 | 1 | **15** | CHECK constraints in a migration |
| 21 | L1 | Hygiene | Scratch files committed (`apps/api/test*.js/ts`, `apps/web/ts-error*.log` with a local path) | repo | 1 | 2 | 1 | **15** | Delete + `.gitignore` |
| 22 | L3 | Test/Code | Engine is one 624-line `main.py`; golden tests only, no unit tests | `apps/engine/src/main.py` | 3 | 2 | 3 | **15** | Split into modules; pytest unit tests per calculator |
| 23 | M4 | Arch | Contracts duplicated by hand (`ai-insight-v3.ts` ×2, 696 lines); `packages/types` empty; no OpenAPI | `api/src/ai/contracts`, `web/src/lib/contracts` | 4 | 3 | 4 | **14** | Shared Zod schemas in `@sip/types` or a client generated from `@nestjs/swagger` (ADR first) |
| 24 | L4 | Code | Huge web components (`onboarding-wizard.tsx` 954 lines, `onboarding-step1-form.tsx` 552); cookie regex duplicated in 6 files | `apps/web` | 3 | 1 | 3 | **12** | Split into steps/hooks; one cookie helper in `lib` |
| 25 | L7 | Docs | 22 Markdown files at the root; `CONTRIBUTING.md` links files that don't exist (`docs/DEVELOPMENT.md`, `SECURITY.md`, `CODEOWNERS`, issue forms, `.prettierrc`, husky) | repo root | 2 | 1 | 2 | **12** | Move to `docs/` with one index; create or remove the missing references |
| 26 | D7 | Data | `TelemetryReading` grows ~35k rows/site/year with no retention | `schema.prisma` | 2 | 3 | 4 | **10** | Monthly partitioning or TimescaleDB + daily rollups |
| 27 | D5 | Data | Duplicate indexes (`@@index([siteId])` next to `siteId @unique`) | `schema.prisma` | 1 | 1 | 1 | **10** | Drop the extra `@@index` |
| 28 | L2 | Infra | Redis configured but unused | `docker-compose.yml` | 1 | 1 | 1 | **10** | Use it (rate limit store, queue, cache) or remove it |
| 29 | L6 | Deps | `jsonwebtoken` in the root `package.json` | `package.json` | 1 | 1 | 1 | **10** | Remove from root |
| 30 | D8 | Data | `RecommendationLink` has no timestamps; no audit log for sensitive changes | `schema.prisma` | 1 | 2 | 3 | **9** | Uniform timestamps; audit for User and InverterConnection |
| 31 | X2 | Deps | Root `overrides` for `effect`, `glob`, `mysql2` and `test-exclude > minimatch` hold patched versions that the parents (`prisma`, jest, `@nestjs/cli`) do not pin yet | `package.json` | 1 | 1 | 2 | **8** | Remove each override once its parent resolves to a patched version on its own (`effect` ≥ 3.22.1, `glob` ≥ 14.0.6, `mysql2` ≥ 3.25.0, `minimatch` ≥ 11.0.8) |
| 32 | X30 | Product/Licence | Period temperature and cloud cover still come only from Open-Meteo, whose free API is non-commercial; `PERIOD_IRRADIANCE_SOURCE=cams` moves only irradiance ([ADR-0013](adr/0013-cams-satellite-irradiance-second-source.md)) | `period-weather-orchestrator.service.ts` | 3 | 3 | 2 | **15** | Commercial temperature source (paid Open-Meteo, ERA5 via CDS, or NASA POWER as fallback) before charging customers |
| 33 | X31 | Arch | CAMS days are cached in memory per process: lost on restart, repeated per replica, ADS budget counted per process | `cams-irradiance.service.ts` | 2 | 2 | 2 | **12** | Persist per site and day in Postgres once more sites connect; shared budget counter |

## Product follow-ups (brief 1–7.12.2026)

Planned work from the Solar Intelligence brief. Design in [ADR-0009](adr/0009-battery-assets-provenance-regulatory-rules.md)
and [ADR-0010](adr/0010-forecast-router-and-loss-attribution.md). Scored like debt; the "Now" items are
in the PRs linked from those ADRs.

| # | ID | Category | Item | Where | I | R | E | **P** | Plan |
| ---: | --- | --- | --- | --- | :-: | :-: | :-: | :-: | --- |
| 1 | X7 | Engine | One forecast path for every horizon | `apps/engine` | 4 | 3 | 3 | **21** | Forecast router: persistence/nowcast 0–1 h, weather model 1–12 h, ensemble day-ahead; pure selection function + golden fixtures |
| 2 | X8 | Engine | Forecasts are a single number, no uncertainty | `apps/engine`, dashboard | 4 | 3 | 3 | **21** | P10/P50/P90 bands from per-site error history, fixed bands per route until 30 days of history |
| 3 | X11 | Code | Recommendations and the AI explanation still use the combined loss, not the equipment part | `recommendation.engine.ts`, `ai/` | 3 | 2 | 2 | **20** | The loss card shows the split (done, see Done). Next: a monthly figure only from a monthly sum of measured days (`SiteDayPerformance` stores them since ADR-0014); use `attribution.equipmentCorrectionKwh` when `available`, and feed both parts to the AI explanation input (ADR-0003: it explains, never computes) |
| 4 | X3 | Data | Regulatory rule statuses go stale; changes need a data migration | `RegulatoryRule` | 2 | 4 | 3 | **18** | Admin-only write routes + review reminder when `lastReviewedAt` is > 30 days old |
| 6 | X13 | Security | `dataAccessLevel` stored but no public/restricted passport views | `batteries` | 2 | 2 | 2 | **16** | Field-level views per access level when a share route is added |
| 7 | X9 | Data | No C&I/utility project model; grid connection cost/time ignored | `schema.prisma`, Battery ROI | 3 | 2 | 3 | **15** | `connectionVoltage`, `connectionDistance`, `overheadOrUnderground`, `environmentalSensitivity`, `estimatedGridCAPEX`, `connectionLeadTime`; feed `connectionCapex` + start delay into ROI |
| 8 | X22 | Engine | Soiling estimate uses days since the last cleaning, but not PM10 or days without significant rain; the dust rate is one fixed value | `apps/engine/src/main.py` `compute_soiling_module` | 2 | 2 | 3 | **12** | PM10 from the air-quality snapshot, rain history from period weather, per-site rate calibrated from the recurring-fault detector |
| 9 | X14 | Engine | Loss-split baseline uses one plane per site | `loss-period.service.ts`, `dashboard-query.service.ts` | 2 | 2 | 2 | **12** | The dashboard uses the first solar system's size and orientation for both the expectation and the period baseline. Sites with several orientations need one plane-irradiance request per orientation, summed by capacity |
| 10 | X15 | Product | One day's equipment part has about ±12 % noise from the weather data | loss split, X11 | 3 | 2 | 2 | **12** | Addressed by the recurring-fault detector (ADR-0012): clear days only, per-site calibration, patterns over days. Remaining: X60 |
| 11 | X19 | Data | A telemetry sync does not refresh the cached dashboard snapshot, so a newly imported day reaches the loss split up to 15 minutes later; the same for a changed solar system (e.g. a new last cleaning date) | `dashboard.service.ts` (weather_current freshness) | 2 | 1 | 2 | **12** | Mark the site's snapshot stale when a sync replaces yesterday or older days, or the solar system changes |
| 12 | X28 | Web | `HeroInsightCard` hardcodes a dark slate palette instead of design tokens, so it only looks right in dark mode (the loss card is done) | `components/dashboard/HeroInsightCard.tsx` | 2 | 2 | 2 | **12** | Move to the `globals.css` tokens (card, muted, border, primary/amber/sky tints) like the newer cards |
| 13 | X12 | Data | Battery SoH and cycle count are typed in, not measured; no history | `Battery` | 3 | 2 | 4 | **10** | Ingest BMS/inverter battery telemetry into a time-series table, provenance `bms_telemetry / measured` |
| 15 | X10 | Engine | No correction model on top of the PVGIS/weather baseline | `apps/engine` | 3 | 2 | 4 | **10** | Train on `equipmentCorrectionKwh` (module temperature, actual power, clear-sky index, clipping, recent error); shadow mode first |
| 16 | X29 | Web | Loss card: one-day headline and the self-consumption/export rows round to whole units ("₪0 / typical day" while the split shows ₪0.80), and the `> 50` action threshold was set for the old monthly figure | `LossIntelligenceCard.tsx` | 2 | 1 | 1 | **15** | Two decimals for one-day amounts; daily threshold (e.g. monthly leakage > 50) |
| 17 | X32 | Product | Battery ROI says "does not pay back" with no hint of what would change that; Israeli sites start from the flat import-export spread, the most conservative case | `battery-roi.ts`, `[id]/page.tsx` | 3 | 2 | 3 | **15** | Show the break-even battery price, spread or premium for the chosen period; for an `IL` site prefill a time-of-use (תעו"ז) line |
| 19 | X36 | Product | Production alerts leave the app by email only ([ADR-0015](adr/0015-production-alerts-by-email.md)) | `notifications/` | 3 | 1 | 3 | **12** | Browser push as a second `NotificationChannel`, once the web app has a public HTTPS address (a phone cannot subscribe without it) |
| 20 | X37 | Product | An owner cannot accept a permanent change (new building shade), so its alert stays open | `ProductionAlert` | 2 | 2 | 2 | **16** | "This is the new normal" action that resolves the alert and restarts the calibration from that date |
| 21 | X38 | Data | Connecting a different system of the same vendor keeps the old system's readings on days the new one has no data for, and they count for the new one | `telemetry.service.ts` | 2 | 3 | 2 | **20** | Store `externalSystemId` on `TelemetryReading`, or delete that vendor's readings when the id changes (`lastSyncAt` is already reset) |
| 22 | X40 | Product/Legal | Alert emails come from a personal mailbox and are turned off only inside the app | `notifications/email` | 3 | 3 | 2 | **24** | Before real customers: sender domain with SPF, DKIM and DMARC, a mail provider, a signed one-click unsubscribe link with the `List-Unsubscribe` headers |
| 23 | X41 | Web | "Automation preferences" in Settings says "Saved" but nothing is stored (the notification switches had the same fault, now fixed) | `settings-shell.tsx` `saveAutomation` | 3 | 3 | 2 | **24** | Store them on the server, or remove the section until automation exists |
| 24 | X42 | Engine | The "is this a measured day" rule weighs missing readings with a curve centred on noon, so on east- or west-facing roofs a hole counts for too little or too much | `production-gap.ts` | 1 | 2 | 2 | **12** | Weigh holes with the day's hourly plane irradiance |
| 28 | X49 | Data | "One solar system and one tariff per site" holds only for creates (a row lock on the site); the database itself does not enforce it, and pairs created before the lock may exist | `schema.prisma`, `domain/common/lock-site.ts` | 1 | 2 | 2 | **12** | Decide with X14: the battery calculation already sums several systems per site and tariffs have effective dates. Find old pairs with `SELECT "siteId", count(*) FROM "SolarSystem" GROUP BY 1 HAVING count(*) > 1` (same for `"Tariff"`); an owner must choose which row to keep |
| 30 | X51 | Tests | `run_engine_contract_smoke.py` sends no token, so every scenario answers 401 since the route needs a login | `apps/api/tests/run_engine_contract_smoke.py` | 2 | 2 | 1 | **20** | Register a throwaway user first, or replace it with a Jest contract test |
| 31 | X52 | Security | A failed manual sync answers 400 with the internal error text, and `lastError` stores it for the owner to read | `telemetry.service.ts` `syncSite` | 2 | 2 | 1 | **20** | Log the detail, answer a generic 502, and store a short reason code |
| 32 | X53 | Product | Opportunity confidence follows the size of the loss or the severity, not the evidence, so a big guess looks certain | `opportunity-engine.service.ts` `severityToConfidence`, web `confidenceFromLoss` | 3 | 2 | 2 | **20** | Use the loss `confidence`/`causeConfidence` and the soiling `basis` |
| 34 | X55 | Tests | `responsive-check.mjs` waits for network idle on the signed-out dashboard, where the `/login` prefetches stay pending, so it can time out before measuring | `apps/web/tests/responsive-check.mjs` | 1 | 2 | 1 | **15** | Wait for `load` and the page content. The dead `/login` links are gone and a production build now goes idle in about a second; check the development server too |
| 35 | X56 | Web | An empty latitude or longitude in onboarding counts as 0, so a site can be saved in the Atlantic | `onboarding-wizard.tsx` `toNum`, `onboarding-step1-form.tsx` `toNumber` | 3 | 2 | 1 | **25** | Treat an empty field as missing in the step validation |
| 36 | X57 | Tests | The metered self-use share was built from the vendors' documentation and stubbed answers; no live SolarEdge site with a meter or PVOutput system with exports was available | `solaredge.connector.ts`, `pvoutput.connector.ts` `fetchDailyExports` | 3 | 3 | 1 | **30** | Compare one real site's stored days with the vendor's own screen |
| 37 | X58 | Engine | The self-consumption score comes from the shiftable load and the price gap, not from the site's self-use share, so it can read 57 at a 100 % share | `main.py` `compute_self_consumption_module` | 2 | 2 | 2 | **16** | Base the score on `selfUsePercent` and rename what is left of the old one |
| 38 | X59 | Engine | The estimated self-use share rests on UK and Australian homes and an unofficial Israeli consumption figure; the battery part is an assumption, and a measured year reacts slowly to a new battery or more panels | `self-use-estimate.ts`, `measured-self-use.ts` | 3 | 3 | 3 | **18** | Calibrate on metered homes in a similar climate, and count only days since the last system change |
| 39 | X60 | Engine | The season comes from one earlier year, and changing the system's details drops that history, so alerts judge by the last 90 days again for a year. A fault repaired last year can also hide one in the same weeks this year ([ADR-0017](adr/0017-season-from-the-year-before.md)) | `recurring-fault.engine.ts`, `site-performance.service.ts` | 2 | 2 | 3 | **12** | Use the median of all earlier years; recompute older days when details change, within the weather budget |
| 40 | X61 | Product | A new site with no inverter reads "Live data", "All systems connected" and "Your system is running well", and the "connect your inverter" steps never show: the web treats the API's `estimated` mode as live, and the API sends `forecast` only when the calculation failed | web `view-models/onboarding.ts` `deriveOnboardingSubstate`, `intelligence-evaluator.service.ts` | 4 | 4 | 2 | **32** | Decide live / never synced from the inverter connection and its last reading, not from the calculation mode; then assert it in `e2e/sign-up-to-dashboard.spec.ts` |
| 41 | X62 | Security | The API sees every sign-in as coming from the web server, because the backend proxy drops the visitor's address. The limit of 10 sign-ins a minute is therefore shared by all visitors: one person can lock everybody out | web `api/backend/[...path]/route.ts`, `common/throttling.ts`, `TRUST_PROXY_HOPS` | 2 | 5 | 2 | **28** | Pass on a client address the web server can trust (from the host's proxy, never the visitor's own header), and count that hop in the API; must be done before going public |
| 42 | X63 | Web | The active-site cookie survives sign-out. A new account in the same browser that skips setup sees the demo numbers as "Your system is running well", with no preview label | `SidebarUtilityZone.tsx` `handleSignOut`, `app/dashboard/page.tsx` | 2 | 3 | 1 | **25** | Clear `sip.activeSiteId` on sign-out and sign-up, and mark the page as "no site" whenever the demo data was used |
| 43 | X64 | AI | Without an AI key the owner reads "Deterministic fallback cannot fully evaluate complex battery logic without OpenAI" | `ai-insights-fallback.service.ts` | 2 | 1 | 1 | **15** | Say it in the owner's words, or leave the card out |
| 46 | X67 | Engine | Heat still uses the current hour's wind and dirt the current hour's rain, so both move a little during the day | `dashboard.service.ts`, `main.py` | 2 | 2 | 2 | **16** | Send the day's daylight wind and rain sum as separate inputs; the storm warning keeps the current values |
| 47 | X68 | Engine | Heat loss is taken off a PVGIS expectation that already includes typical temperature losses, so part of it counts twice | `main.py` `compute_heat_module` | 3 | 3 | 3 | **18** | Count only heat above the month's typical temperature |
| 48 | X69 | API | Open-Meteo's site-local hours are read in the server's time zone, so on a UTC server "current" weather in Israel is 2 to 3 hours off | `open-meteo-weather.provider.ts` `findCurrentHourIndex` | 3 | 3 | 1 | **30** | Convert with the answer's `utc_offset_seconds` |
| 49 | X70 | Product | Marketplace demo items (some "placeholder") carry a "Verified" badge with fixed prices and gains | web `data/marketplace/*.json` | 4 | 5 | 2 | **36** | Label them as examples and drop the badge and gains until a real supplier is checked |
| 50 | X71 | Security | The web proxy has no timeout or body limit, sign-out reports success when the token was not revoked, and `?substate=` works in production | web `api/backend/[...path]/route.ts`, `app/dashboard/page.tsx` | 2 | 3 | 1 | **25** | Abort signal and 1 MB limit; tell the owner when revocation failed; ignore the override in production |
| 51 | X72 | Security | The password limit counts characters, but bcrypt reads 72 bytes, so in Hebrew only the first 36 letters count | `register.dto.ts` | 1 | 2 | 1 | **15** | Validate the UTF-8 byte length |
| 52 | X73 | Data | The expected production is not checked against real systems in Israel, nor the CAMS figure against PVGIS for the same roof (PVGIS was down), so no error margin can be shown ([ADR-0020](adr/0020-expected-production-when-pvgis-is-down.md)) | `pv-yield.ts` | 4 | 3 | 2 | **28** | Compare with PVGIS once it is back, and with PVOutput home systems in Israel |
| 53 | X74 | API | Sites share one CAMS budget of 400 requests a day, and each new location can use one, so many new or moved sites during a PVGIS outage could use it up | `expected-production.service.ts` | 1 | 2 | 2 | **12** | Limit the locations one user can request per day |

**Watch** (no work until something changes; re-check weekly):
- Final Israeli decision on the urban premium and on low-voltage PV regulation → update the
  `IL-URBAN-PREMIUM-2026` rule status/parameters in a data migration.
- Practical rollout of the 161 kV undergrounding policy and its effect on connection lead times → X9.
- A published standard schema/API for the Battery Passport → map our columns to it (ADR-0009).
- Validation of physics-informed forecasting on Israeli PV systems → X10.

## Remediation plan

Small PRs that can run alongside feature work, in this order once #1–#3 merge:

1. **Quality gates** (X1, M1 harness, L1, L6): CI drift check + `npm audit` + Dependabot; Jest/Supertest
   harness with ownership tests for every id-taking route. Makes every later PR safer.
2. **Local/infra hygiene** (H9, M5, L5): safe compose defaults, production Dockerfiles. Required
   before any real deployment.
3. **Secure web session** (H1, L8): ADR, then HttpOnly cookie + refresh rotation + middleware.
4. **Data access** (D1, D3, M11b, M7, M10b): real queries with pagination, FKs, env schema, generic errors.
5. **Schema correctness** (D2, D4, D6, D5): one migration PR with data conversion and tests.
6. **API consistency** (M2, M3, M8): ESLint, interceptor/filter/`@CurrentUser`, health + structured logs.
7. **Cost and scale** (H5b, M6, D7): AI quota/cache, scheduler lock, telemetry retention.
8. **Maintainability** (M4, L3, L4, L7, L2, D8): shared contracts, engine split, component split, docs.

## Done

| ID | Item | PR |
| --- | --- | --- |
| — | The estimated loss of a typical day followed the current hour (3.6 kWh at noon, all 36.1 kWh at night). It is now the engine's dirt and heat loss ([ADR-0019](adr/0019-one-loss-model-for-a-typical-day.md)) | (this PR) |
| — | The dashboard showed one day of shifting savings as a month (₪1 against ₪39 on Automation); three devices in a two-hour window got "14:00 – 14:00" | (this PR) |
| — | The what-if simulator held its own costs in any currency and valued a battery by dirt and heat; it now adds only calculated gains and links to Upgrade Studio for a battery | (this PR) |
| — | "Create free account" on the preview dashboard led to a page that does not exist (`/login`). It now opens the sign-up form; found by the first browser test (ADR-0018) | (this PR) |
| — | A sign-in form sent before the page's script was ready put the password in the address, and so in history and logs | (this PR) |
| X43 | A PVOutput answer that was cut short, or held only today, deleted stored readings; now each day is replaced only by an answer that covers it | (this PR) |
| X44 | SolarEdge readings were never corrected and late uploads after an hour were lost; each sync now reads yesterday and today again and updates what changed | (this PR) |
| X50 | Every money value assumed 70 % of production is used on site. The share now comes from the site's meter, or is estimated from the system size, with an optional figure of the owner's in Settings; the screens say which (ADR-0016) | (this PR) |
| X54 | New rates showed only after the cached dashboard expired; a changed rate or share now rebuilds it at once | (this PR) |
| — | Sites without a tariff showed money at the built-in 0.60 / 0.20 rates without saying so (and, until PR 31, the engine silently used 0.18); the dashboard and savings page now name the default rates, and Settings can add the missing tariff | (this PR) |
| X48 | Onboarding could not be retried after a partial failure (tariff 409, duplicate site). A retry, going back or a reload now continues the unfinished setup, and parallel creates cannot add a second system or tariff | (this PR) |
| X46 | Cleaning was recommended from momentary clouds or default weather. Dirt is now estimated only from the last cleaning date, which can be set in Settings; without it the app says it is not estimated | (this PR) |
| X47 | Loss confidence was always "high". It now follows the evidence: estimate = low, measured = medium, measured with that day's weather = high; `causeConfidence` covers the cause separately | (this PR) |
| X45 | After switching inverters the old or simulated readings blocked the new ones; readings are now unique per source, a switch starts a new backfill, and only the connected inverter's readings are shown | (this PR) |
| X36 (email) | Production alerts were visible only inside the app and the notification settings were not saved: owners now confirm their address, get one email per alert and one more if it lasts, and set quiet hours ([ADR-0015](adr/0015-production-alerts-by-email.md)) | (this PR) |
| X17 | The decline rule mixed the season with dirt: on 40 real systems only a third of its alerts had support. Drops are now compared with the same season a year earlier, and a site's first year has no decline alerts ([ADR-0017](adr/0017-season-from-the-year-before.md)) | (this PR) |
| X35 | The one-day drop rule was not backtested: on 40 real systems it opened 4 to 5 false alerts per site and year, so an early warning now needs two clear days in a row and a few days of the site's own history (0.3 to 0.9) ([ADR-0014](adr/0014-measured-daily-performance-and-production-alert.md)) | (this PR) |
| X16 | Recurring-fault findings were computed nowhere: measured days are now stored and backfilled, assessed every 15 minutes, and an unusual drop shows on the dashboard and Alerts with its energy and money ([ADR-0014](adr/0014-measured-daily-performance-and-production-alert.md)) | (this PR) |
| — | Savings counted 120 % of the energy (export added on top of the full self-use value, not reduced by losses) and replaced a 0 tariff with a default; each kWh is now valued once | (this PR) |
| X39 | Savings and the dashboard panel showed a modelled value as "Actual", and it could raise a "System is underperforming" alert; now labelled as an estimate, replaced by the reading when a day was measured. The dashboard's invented "Area Avg" row is gone | (this PR) |
| X11 (card) | The loss card shows a measured day's gap split into weather and equipment (kWh and money, shares, a one-line verdict with a noise band), or why it can't | (this PR) |
| X28 (loss card) | The loss card hardcoded a dark palette: on a light background its amount was white on white; now theme tokens, stacked layout, amounts never wrap | (this PR) |
| X34 | Small text across the site: 56 % of the text on the main pages was under 14 px and 179 items at 10–11 px; now sentences ≥ 14 px, labels ≥ 12 px, a CI source guard (`tests/text-size.mjs`) and a rendered check (`tests/readability-check.mjs`) | (this PR) |
| X33 | Battery copy: payback says "More than N years" (was "Not within the period"); source line reads "Specs: battery passport" | (this PR) |
| X2 (UI) | No screens for batteries, provenance or Battery ROI: now a Batteries page (list, add/edit with the source of each value, delete, rules we track) and a battery earnings page (income lines, certain vs "if pending rules pass", double-counting result, assumed inputs, unknown country) | [#21](https://github.com/stato10/Solar-Intelligence-Platform/pull/21) |
| X23 | The loss card labelled one day's gap "/mo"; it now says "/ typical day" or "yesterday, <date>" (API sends `periodDate`), and the monthly what-if (web and the API's simulations) uses the monthly leakage instead of the day's total | (this PR) |
| X24 | Site selector stayed empty after signing in until a page reload (site list loaded once, while signed out) | (this PR) |
| X25 | Site list did not close on Escape or on a click outside (overlay trapped inside the transformed sidebar); now a Radix popover | (this PR) |
| X26 | Switching site kept the previous site's numbers on screen for up to ~10 s with no loading state | (this PR) |
| X27 | Settings kept the previous site's form values after a site switch, so saving could write them onto the new site; forms now remount per site | (this PR) |
| X20 | A site without a solar system showed the anonymous demo dashboard as live data; now 409 → "Add your system" empty state, and Settings creates the missing system | (this PR) |
| X21 | The mock geocoder's fixed country was stored on sites; mock answers are now ignored and stored countries are re-resolved (data migration) | (this PR) |
| X18 | Cleaning/heat "₪ / month" values were loss % × 12; now lost monthly kWh × import tariff | (this PR) |
| X22 (part) | Soiling estimate ignored the last cleaning date; the API now sends days since cleaning to the engine | (this PR) |
| — | Stale `apps/api` and `apps/web` lockfiles (cross-spawn 7.0.6, CVE-2026-137197/-137198/-137199, plus ~80 other Dependabot alerts) removed; root lockfile already on cross-spawn 7.1.2 | (this PR) |
