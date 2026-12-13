# Architecture

## Architecture Freeze (Phase 0)
- Baseline status: **Frozen for Phase 1 scaffold**
- Current runtime path: `Web App -> Node.js API -> Python Engine`; external provider calls belong to the API, not Python.
- Change policy: architecture changes require explicit approval and synchronized updates to `PROJECT_BOOTSTRAP.md` and `EXECUTION_PLAN.md`

## System Overview
Web-first, service-oriented monorepo:
- `apps/web` (Next.js): user-facing application.
- `apps/api` (NestJS): auth, business orchestration, persistence, AI summary service.
- `apps/engine` (FastAPI): deterministic scoring/calculation service.
- `packages/types` and `packages/config`: reserved workspace packages; currently placeholders, not the active shared contract implementation.

The API orchestrates provider data and engine results, persists outputs, then returns typed responses to the web app.

## Runtime Persistence Truth (Current)
- Active runtime persistence is **PostgreSQL via Prisma** (`apps/api/prisma/schema.prisma` is the schema source of truth).
- All domain CRUD (users, sites, solar systems, device profiles, tariffs), marketplace entities, lead intents, and dashboard snapshot caching are database-backed.
- The historical in-memory scaffold (Phase 4.9 note) has been fully replaced; `DB_SCHEMA.md` documents the live schema.

## Tech Stack
- Client: Next.js App Router (Server Components), React, TypeScript, Tailwind CSS, shadcn/ui-style components, Radix UI.
- Backend: Node.js, NestJS, REST, Prisma ORM.
- Engine: Python, FastAPI, Pydantic (deterministic, no network calls).
- Data: PostgreSQL (primary), optional Redis in compose (not yet consumed by app code).
- AI: direct OpenAI Chat Completions calls (`gpt-4o`, JSON mode), followed by application contract validation; explanations only, with deterministic fallback.
- Infra: Docker Compose, `.env`, local health checks.

## Components
- Web app: onboarding, dashboard, details pages, user interaction.
- API auth module: JWT issuance, password hashing, route guards.
- API domain modules: sites, systems, forecasts, scores, risks, opportunities, finance, insights.
- Decision layer (inside API):
  - Solar Orchestrator Agent: gathers context and coordinates forecast/score computation flow.
  - Recommendation Router: converts computed outputs into prioritized user actions.
- Provider adapters: solar/weather/air-quality provider interfaces + mock implementations.
- Engine calculators: forecast normalization, soiling, heat, risk, opportunity, financial estimators.
- AI insight service: summarize deterministic outputs with fallback template summaries.

## Runtime Flow
`Web App` -> `Node.js API` -> `Python Engine`

The API also calls external provider adapters and PostgreSQL. Its active
`IntelligenceEvaluatorService` invokes TypeScript production, loss, financial and
recommendation calculators after the Python dashboard calculation. These are
distinct calculation paths, not a single unified engine. The component names
below describe responsibilities; they do not imply autonomous LLM agents.

- Decision Layer includes:
  - Solar Orchestrator Agent
  - Recommendation Router
- Python Engine includes:
  - Forecast Calculator
  - Soiling Calculator
  - Heat Calculator
  - Risk Calculator
  - Financial Calculator
- External APIs include:
  - Solar
  - Weather
  - Air Quality

## Data Flow
1. Web app sends authenticated request to API (JWT bearer; domain CRUD routes are guarded and ownership-scoped to the token's user).
2. API loads site/system/device/tariff context from PostgreSQL via Prisma repositories.
3. Solar Orchestrator Agent triggers provider fetch and normalization flow.
4. API/provider layer fetches solar/weather/air-quality data from abstractions.
5. API calls engine calculators for deterministic scoring outputs.
6. Recommendation Router prioritizes actions from deterministic results.
7. API stores outputs and returns typed response.
8. API optionally generates AI summary from deterministic payload only.
9. Web app renders metrics, alerts, opportunities, and explanations.

## Existing-owner upgrade comparison (v2 and hourly)
The `/upgrades` web route reads the authenticated system and tariff for optional
prefills, then submits explicit scenario inputs through a server action to the
public, stateless `POST /api/v1/upgrades/compare` endpoint. NestJS validates and
proxies to Python `/upgrades/compare`; Python owns all financial arithmetic.
This path does not fetch providers, write to the database, or contact installers.
Drafts are stored on the owner's device, scoped by site and currency. See
`docs/owner-upgrade-planner.md` and `API_CONTRACTS.md` for assumptions and limits.

The hourly path (`POST /api/v1/upgrades/hourly` -> Python `/upgrades/hourly`)
compares battery sizes over uploaded hourly production/load intervals. It does
not extrapolate short-period savings into annual returns. See `docs/hourly-battery.md`.

## Calculation ownership and alignment baseline (2026-09-14)
- Python owns dashboard base calculations and explicit upgrade scenario arithmetic.
- API TypeScript intelligence remains an advisory extension with separate assumptions
  (including legacy fixed prices and self-consumption ratio); it must not be treated
  as equivalent to the detailed upgrade comparison or an installer quote.
- AI explains supplied results and must not become a competing financial calculator.
- Measured zero is a valid production value. Missing, negative and non-finite values
  cannot select measured mode. Measured input must match the benchmark period;
  a rolling telemetry total is not automatically a daily aligned observation.
- SolarEdge request times use the site's reported IANA timezone; stored readings
  are UTC. Missing zones and ambiguous/nonexistent local timestamps fail ingestion
  instead of guessing. DST ambiguity currently requires operator resolution.
- The automation screen offers recommendations/service requests; it has no device
  dispatch integration. Redis and production analytics transport remain inactive.
- Detailed remaining rollout gates and historical-data cautions:
  `docs/project-alignment.md`.

## Forecast shadow research path (v1)
`scripts/forecast_shadow` captures provider data or accepts normalized imports,
stores immutable forecasts and versioned observation batches in a separate local
SQLite file, and calls the pure `apps/engine/src/forecast_evaluation.py` evaluator.
The operator imports telemetry exported through the existing authenticated API.
This path does not call the production recommendation router, mutate Prisma
models, dispatch devices, or replace PVGIS. See `docs/forecast-shadow-experiment.md`
for schema, timestamp semantics, measurement provenance and rollout gates.

## Deployment
- Local: Docker Compose with API, engine, and PostgreSQL (plus optional Redis).
- Staging: containerized services with environment-separated secrets.
- Production baseline: API and engine independently scalable; DB managed service preferred.
- Operational baseline: readiness/liveness health endpoints and structured logging enabled.
