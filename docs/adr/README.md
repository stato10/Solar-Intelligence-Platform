# Architecture Decision Records

Each ADR records one decision: the context, the options, what we chose and what it costs us.
ADRs are immutable once `Accepted`; to change a decision, write a new ADR that supersedes the old one
and update the old one's status.

Write a new ADR (copy [`template.md`](template.md), next number, status `Proposed`) before:
adding a service, datastore, queue or major dependency; changing auth/session handling; changing the
API ↔ engine or API ↔ web contract model; choosing or changing a deploy target.

| # | Title | Status |
| --- | --- | --- |
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions | Accepted |
| [0002](0002-monorepo-three-services.md) | npm-workspaces monorepo with web, api and engine services | Accepted |
| [0003](0003-deterministic-engine-ai-explains-only.md) | Deterministic Python engine; AI only explains | Accepted |
| [0004](0004-postgresql-prisma-migrations.md) | PostgreSQL + Prisma, schema changes only through migrations | Accepted |
| [0005](0005-provider-adapters-with-fallback.md) | External data behind provider adapters with fallback chains | Accepted |
| [0006](0006-stateless-jwt-with-ownership-checks.md) | Stateless JWT auth with per-resource ownership checks | Accepted (revisit: see H1) |
| [0007](0007-stateless-public-demo-dashboard.md) | Anonymous demo dashboard is stateless and flag-gated | Accepted |
| [0008](0008-api-test-stack.md) | API tests: Jest + Supertest against a real PostgreSQL | Proposed |
| [0009](0009-battery-assets-provenance-regulatory-rules.md) | Battery assets with passport data, per-field provenance, regulatory rules and a stacked Battery ROI | Proposed |
| [0010](0010-forecast-router-and-loss-attribution.md) | Weather error vs equipment correction now; forecast router and confidence bands next | Proposed |
| [0011](0011-period-weather-and-pvoutput-production.md) | Period weather from Open-Meteo and measured production from PVOutput for the loss split | Proposed |
| [0012](0012-recurring-fault-detection.md) | Recurring-fault detection on clear days with per-site calibration | Proposed |
| [0013](0013-cams-satellite-irradiance-second-source.md) | CAMS satellite irradiance as a second, commercially usable source for the loss split | Proposed |
| [0014](0014-measured-daily-performance-and-production-alert.md) | Stored daily performance and one production alert per site | Proposed |
| [0015](0015-production-alerts-by-email.md) | Production alerts by email first, browser push once hosted | Proposed |
| [0016](0016-automatic-self-use-share.md) | The self-use share is calculated: metered, else estimated | Proposed |
| [0017](0017-season-from-the-year-before.md) | A drop is judged against the same season a year earlier | Proposed |
| [0018](0018-browser-tests-whole-stack.md) | Browser tests run the whole stack, with stand-ins only for outside providers | Proposed |
| [0019](0019-one-loss-model-for-a-typical-day.md) | One loss model for a typical day, and no prices of our own | Proposed |
| [0020](0020-expected-production-when-pvgis-is-down.md) | Expected production from CAMS when PVGIS does not answer | Proposed |
