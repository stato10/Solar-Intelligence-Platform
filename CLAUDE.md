# CLAUDE.md

Guidance for Claude (and any engineer) working in this repository. Keep this file current: when a
rule, command or architectural fact here changes, update it in the same PR.

## What this is

Solar Intelligence Platform: a web app that turns solar, weather and tariff data into production
forecasts, scores and recommended actions for a solar site owner.

```
Browser ──► apps/web (Next.js 16, App Router) ──REST/JWT──► apps/api (NestJS 11)
                                                              │  ├─ PostgreSQL 16 via Prisma 7
                                                              │  ├─ External providers (PVGIS, Open-Meteo, CAMS, OpenWeather, OpenCage, SolarEdge, PVOutput)
                                                              │  └─ OpenAI (explanations only, deterministic fallback)
                                                              └──HTTP──► apps/engine (FastAPI, deterministic calculations, no network)
```

| Path | Role |
| --- | --- |
| `apps/web` | Next.js 16 + React 19 + Tailwind 4 + Radix. Server Components fetch the API; view-models in `src/lib/view-models`, API clients in `src/lib/api`, contracts in `src/lib/contracts` |
| `apps/api` | NestJS. Layers: controller → service → repository (`src/domain/*`). Providers behind interfaces + orchestrators (`src/integrations/providers`). Dashboard aggregation (`src/dashboard`), AI (`src/ai`), telemetry (`src/telemetry`), measured daily performance and production alerts (`src/performance`), alerts by email (`src/notifications`) |
| `apps/engine` | FastAPI `POST /calculate/v1`. Pure, deterministic. Golden fixtures in `tests/fixtures/engine/v1` |
| `packages/types`, `packages/config` | Shared packages (currently thin; contracts are still duplicated, see `docs/TECH_DEBT.md` M4) |
| `docs/adr/` | Architecture Decision Records. Read before changing anything structural |
| `docs/TECH_DEBT.md` | The single prioritized tech-debt backlog |

Key decisions and their reasons live in [`docs/adr/`](docs/adr/README.md). Older planning docs at the
repo root (`ARCHITECTURE.md`, `API_CONTRACTS.md`, `DB_SCHEMA.md`, …) are still the reference for
contracts and schema.

## Run and verify

Node 22 (`.nvmrc`), Python 3.12, Postgres 16.

```bash
cp .env.example .env
npm ci                                   # root workspaces
npm run engine:setup                     # engine Python deps
docker compose up -d postgres            # or a local Postgres 16
npm --workspace @sip/api run prisma:generate
npm --workspace @sip/api run prisma:migrate:deploy
npm run dev                              # web :3001, api :API_PORT, engine :8000
```

Checks (what CI runs, plus the smoke scripts):

```bash
npm run lint:web && npm run build:web && node apps/web/tests/card-grid.mjs && node apps/web/tests/inverter-vendors.mjs && node apps/web/tests/onboarding-retry.mjs && node apps/web/tests/site-selector.mjs && node apps/web/tests/loss-card.mjs && node apps/web/tests/shift-savings.mjs && node apps/web/tests/production-alert.mjs && node apps/web/tests/production-comparison.mjs && node apps/web/tests/batteries.mjs && node apps/web/tests/text-size.mjs
npm --workspace @sip/api run prisma:generate && npm run lint:api && node --test apps/api/tests/alignment.test.cjs && npm run build:api   # lint:api = tsc --noEmit
python -m py_compile apps/engine/src/main.py && python apps/engine/tests/run_golden.py
# Browser tests, sign-up to dashboard (need Postgres and both builds; own ports and database, ADR-0018):
npm run test:web:e2e
# Need a running API + engine:
python apps/api/tests/run_engine_contract_smoke.py
python apps/api/tests/run_dashboard_contract_smoke.py
python apps/api/tests/run_dashboard_snapshot.py
```

Schema drift check (must report no difference before merging a schema change). Run against an
empty database after applying the migrations:

```bash
cd apps/api
npx prisma migrate deploy
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code   # 0 = no drift
```

Test strategy and the target test stack: [`docs/testing-strategy.md`](docs/testing-strategy.md).

To exercise measured production and the loss split locally without an inverter, run the dev-only
PVOutput simulator (`npm run sim:pvoutput`, `PVOUTPUT_API_BASE_URL=http://127.0.0.1:8095`); see
[`docs/local-testing.md`](docs/local-testing.md).

## Coding rules

### Everywhere
- TypeScript strict. No new `any`; use `unknown` and narrow. No `as any` to bypass Prisma types.
- Keep business logic out of controllers and React components.
- Every fix comes with a test that fails without it (see testing strategy). If no harness exists yet for that layer, add the smallest one that works or record why in the PR.
- No secrets, tokens or real user data in code, fixtures, logs or commits. Placeholders in `.env.example` only.
- New dependency only when needed; say why in the PR.
- One lockfile: the root `package-lock.json` (npm workspaces). Never commit a `package-lock.json` under `apps/*` or `packages/*`; npm ignores it, but Dependabot still scans it. Fix a vulnerable transitive dependency in the root lockfile, with an `overrides` entry in the root `package.json` if a parent pins it. `npm install` does not apply a new override to a package that is already locked: run `npm update <package>` and confirm with `npm audit`.
- Conventional Commits (`feat(api): …`, `fix(web): …`, `docs: …`).

### API (`apps/api`)
- **Authorization is per resource.** Every route that takes a `siteId`/resource id must be behind `JwtAuthGuard` and check that the resource belongs to the caller. Public routes are the exception and must be listed in `API_CONTRACTS.md` with a reason.
- Never trust identity, role, prices or coordinates from the request body when the server can load them.
- DTOs with `class-validator` for every input (the global `ValidationPipe` uses `whitelist` + `forbidNonWhitelisted`). Bound every list limit and string length.
- Filtering, pagination and ordering happen in the Prisma query (`where`/`skip`/`take`/`orderBy`), never in JS after loading a table.
- Every schema change ships with a migration from `prisma migrate dev`. Never `db push` against a shared DB. ([ADR-0004](docs/adr/0004-postgresql-prisma-migrations.md))
- External APIs only through a provider interface + orchestrator, with timeouts and a fallback. ([ADR-0005](docs/adr/0005-provider-adapters-with-fallback.md))
- Expected production goes through `SolarIngestionService` only: PVGIS, its stored answer, CAMS, then the rough size-based estimate, which screens must call rough. Pass `siteBacked` only after an ownership check. ([ADR-0020](docs/adr/0020-expected-production-when-pvgis-is-down.md))
- Errors returned to clients are generic (e.g. 502 for an upstream failure). Details go to logs only.
- Config comes from env through `src/config`. In production, a missing required secret must fail startup, never fall back to a default.
- Money: use `Decimal` for new money/tariff fields (existing `Float` fields are tracked as debt D2).

### Engine (`apps/engine`)
- Pure and deterministic: no network, no clock, no randomness. Same input → same output. ([ADR-0003](docs/adr/0003-deterministic-engine-ai-explains-only.md))
- Every produced or lost kWh is valued once, through `split_energy_value`: used on site at the import rate, or sold at the export rate. The share used on site comes from `SelfUseService` in the API (meter, else the owner's figure, else an estimate; ADR-0016); the engine's 40 % is only for calls without one. Never a second constant. A rate of 0 is a price. Goldens repeat whatever the code did, so check money with hand-worked tests (`tests/test_financial_value.py`).
- One model per number: a typical day's loss is the engine's dirt and heat loss (ADR-0019). Never derive a day's value from the current hour's weather, and never put a price, cost or gain factor of our own in the API or web.
- Any calculation change updates or adds golden fixtures (`input-*.json` / `expected-*.json`) in the same PR.

### AI
- AI explains deterministic results; it never calculates or invents numbers.
- Input is built on the server from stored data, output is structured and validated, and a deterministic fallback exists when the key is missing or the call fails.

### Web (`apps/web`)
- Data fetching in Server Components / `src/lib/api`; mapping in view-models; components stay presentational.
- Every page has loading, empty and error states.
- Never label a modelled value as actual or measured: `benchmark.productionSource` says which it is, and `productionComparison()` picks the reading when there is one.
- Use design tokens and existing `components/ui` primitives; no hardcoded colors/spacing in feature components.
- Never put tokens or secrets in `NEXT_PUBLIC_*` vars or in `localStorage` for new code (current storage is debt H1).
- Keep files under ~300 lines; split large components into steps/hooks.
- Layout is responsive by default: card collections use a CSS grid that fills every row
  (`cardGridColumns(count)` in `src/lib/layout/card-grid.ts`, `.fill-grid` to stretch cards to
  the row height) or `.fill-row` for lists of any length. No side column that leaves an empty
  area below the other one. Grid items and fieldsets already shrink (`globals.css` base layer);
  give a flex child that holds text `min-w-0`. Check with
  `BASE_URL=http://localhost:3001 node apps/web/tests/responsive-check.mjs` (needs Playwright and
  the running stack; fails on sideways scroll at 360-1920 px).
- Text is readable by default: any sentence an owner reads (explanation, note, warning, form helper,
  label of 5+ words) is at least `text-sm` (14 px); `text-xs` (12 px) only for short labels, badges and
  dates; nothing under 12 px (no `text-[10px]`/`text-[11px]`). Show a few key numbers and put the rest
  under a "More details" `<details>`. Technical metadata for support (site id, generated-at, providers)
  goes in a container with `data-readability="meta"`. `tests/text-size.mjs` (CI) guards the source;
  `node apps/web/tests/readability-check.mjs` (running stack, also with `WIDTH=360`) measures the
  rendered pages.
- Client state seeded from server props for the active site (`useState(initial)`) must be keyed by
  site (`settingsFormKey(siteId)`), because switching site refreshes the server props without
  remounting the component. Dropdowns and popovers use Radix (`radix-ui`), not a hand-made overlay.
  Site switching end to end: `node apps/web/tests/site-switcher-check.mjs` (running stack).

## Workflow

1. Branch from `main` (`feat/…`, `fix/…`, `docs/…`; Claude sessions use `claude/…`). One concern per PR.
2. Implement with tests. Update docs touched by the change (contracts, schema, this file, an ADR if a decision changed).
3. Run the checks above for every touched app.
4. **Before opening a PR, run `/code-review` and `/security-review` on the diff and fix the findings** (or explain in the PR why one is not fixed). `/simplify` is optional for cleanup.
5. Open the PR using `.github/pull_request_template.md`: summary, linked debt IDs (e.g. `D1`), test plan with what was actually run, deploy notes (env vars, migrations).
6. Anything you find but do not fix goes into `docs/TECH_DEBT.md`, not into a `TODO` comment.
7. New structural decision (new service, datastore, auth model, queue, deploy target) → write an ADR in `docs/adr/` first, status `Proposed`.
8. Before a production deploy, follow [`docs/deploy-checklist.md`](docs/deploy-checklist.md).
