# Database Schema

## Schema Freeze (Phase 0)
- Baseline status: **Frozen for Phase 1 scaffold**
- Change policy: schema changes require explicit approval and synchronized updates to `API_CONTRACTS.md`, `ARCHITECTURE.md`, and `PROJECT_BOOTSTRAP.md`
- Rule: no destructive schema changes in `v1` without staged migration plan

## Database Engine
- PostgreSQL (primary system of record)

## Runtime Truth (Current)
- Active runtime persistence is **PostgreSQL via Prisma**.
- The live schema source of truth is `apps/api/prisma/schema.prisma` (with migrations under `apps/api/prisma/migrations/`).
- This document summarizes the live model plus not-yet-implemented target tables; where they differ, the Prisma schema wins.

## Naming and Type Conventions (Strict)
- Table names: `snake_case` plural.
- Column names: `snake_case`.
- Primary keys: `id` (`uuid` preferred).
- Foreign keys: `<parent>_id` with explicit FK constraints.
- Timestamps: UTC, ISO-8601 semantics at API boundary.
- Monetary values: `numeric(12,4)` (not floating point).
- Percent and score values:
  - score fields constrained to `0..100`
  - percent fields constrained to `0..100`

## Entities and Tables (Live — Prisma models)

Prisma models use camelCase field names and PascalCase model names; the
canonical definitions live in `apps/api/prisma/schema.prisma`.

### `User` (unified auth + domain user)
- `id`, `email` (unique), `passwordHash` (bcrypt), `fullName`, `role` (`owner` | `admin`), `createdAt`, `updatedAt`

### `Site`
- `id`, `userId` (FK → User, cascade), `siteName`, `address`, `latitude`, `longitude`, `timezone`, `countryCode?` (ISO alpha-2, CHECK `^[A-Z]{2}$`; reverse-geocoded on the server, cleared when coordinates change), `createdAt`, `updatedAt`

### `SolarSystem`
- `id`, `siteId` (FK → Site, cascade), `systemSizeKw`, `tilt`, `azimuth`, `panelWattage`, `panelEfficiency` (percent 0–100), `panelCount?`, `panelType?`, `inverterType?`, `installationDate?`, `lastCleaningDate?` (optional, informational; not in the future), `isActive`, `createdAt`, `updatedAt`

### `SiteDeviceProfile` (one per site)
- `id`, `siteId` (unique FK → Site), `hasBoiler`, `hasEv`, `hasBattery`, `hasDishwasher`, `hasWashingMachine`, `hasAc`, `usageFlexibilityLevel` (1–5), `flexibleLoadShiftingPossible`, `openToUpgrades`, `homeOccupancyProfile` (`mostly_day` | `mostly_evening` | `mixed`), `createdAt`, `updatedAt`

### `Tariff`
- `id`, `siteId` (FK → Site, cascade), `selfConsumptionRate` / `exportRate` (NUMERIC(12,4), money per kWh), `selfUsePercent?` (0-100, CHECK; the owner's own figure; null = metered or estimated, ADR-0016), `currency`, `isActive`, `effectiveFrom`, `effectiveUntil?`, `createdAt`, `updatedAt`

### `Battery` (N per site, ADR-0009)
- `id`, `siteId` (FK → Site, cascade), `label?`, Battery Passport fields (`manufacturer?`, `model?`, `serialNumber?`, `chemistry?` (`lfp`/`nmc`/`nca`/`lto`/`lead_acid`/`sodium_ion`/`other`), `manufacturedAt?`, `installedAt?`, `nominalCapacityKwh`, `usableCapacityKwh?`, `nominalVoltageV?`, `maxChargeKw?`, `maxDischargeKw?`, `roundTripEfficiencyPercent?`, `stateOfHealthPercent?`, `stateOfHealthMeasuredAt?`, `cycleCount?`, `firmwareVersion?`, `carbonFootprintKgCo2ePerKwh?`, `recycledContentPercent?`, `warrantyYears?`, `warrantyThroughputMwh?`, `passportUrl?`), `dataAccessLevel` (`public`/`restricted`/`private`, default `private`), `provenance` (JSONB map field → `{source, reliability, observedAt?, note?}`), `createdAt`, `updatedAt`.
- CHECK constraints: capacity > 0, usable ≤ nominal, percentages within 0–100, `cycleCount` ≥ 0, `provenance` is a JSON object.

### `RegulatoryRule` (reference data, ADR-0009)
- `id`, `code` (unique, e.g. `IL-URBAN-PREMIUM-2026`), `jurisdiction` (CHECK `^[A-Z]{2}(-[A-Z0-9]{1,3})?$`), `category`, `title`, `summary?`, `status` (`draft`/`consultation`/`pending_decision`/`enacted`/`superseded`/`withdrawn`), `publishedAt?`, `effectiveDate?`, `expiresAt?`, `applicabilityThreshold?` (JSONB), `parameters?` (JSONB), `sourceUrl`, `lastReviewedAt`. Indexed on `(jurisdiction, status)`. Seeded by migration `…_regulatory_rules`; status changes ship as data migrations.

### Marketplace: `Provider`, `Product`, `LeadIntent`, `RecommendationLink`
- `Provider`: `id`, `name`, `slug` (unique), `category` (cleaning/maintenance/installation/battery/ev_charging/automation), `description?`, `serviceAreas[]`, contact fields, `isActive`.
- `Product`: `id`, `name`, `slug` (unique), `category` (battery/ev_charger/switcher/cooling/automatic_cleaning), `brand?`, price range, `affiliateUrl?`, `isActive`.
- `LeadIntent`: `id`, `siteId?` (FK → Site, set null; null for demo-dashboard leads), `userId` (FK → User, cascade), `sourceType` (…_recommendation), `sourceReference?`, `title`, `message?`, `status` (new_lead/submitted/contacted/closed/cancelled), `estimatedValue?` (NUMERIC(12,2)), `metadataJson?`.
- `RecommendationLink`: `id`, `triggerType`, `providerId?`, `productId?`, `priority`, `countryCode?`, `isActive`.

### Snapshot & summary cache: `SiteCurrentSnapshot`, `SiteDailySummary`, `SiteMonthlySummary`
- `SiteCurrentSnapshot`: one per site — `fetchedAt`, `weatherJson?`, `solarJson?`, `aggregateJson?`, `aiContextJson?`.
- `SiteDailySummary`: unique per `(siteId, date)`, modelled values only (`actualKwh` is the expectation minus estimated losses, not a reading) — `expectedKwh`, `actualKwh`, `deviationPercent`, `soilingScore?`, `heatScore?`, `dailySavings?` (NUMERIC(12,2)).
- `SiteMonthlySummary`: unique per `(siteId, month)` — `totalExpected`, `totalActual`, `totalSavings?`, `avgDeviation`.

### Telemetry (Phase 9): `InverterConnection`, `TelemetryReading`
- `InverterConnection`: one per site (`siteId` unique FK → Site, cascade) — `vendor` (`solaredge` | `enphase` | `fronius` | `sma` | `pvoutput` | `mock`), `externalSystemId?`, `apiKeyEncrypted` (AES-256-GCM, never returned by the API), `status` (`pending` | `active` | `error` | `disconnected`), `lastSyncAt?`, `lastError?`, `exportCheckedAt?` (last daily export read).
- `TelemetryReading`: unique per `(siteId, source, timestamp)`, so readings of an earlier or simulated inverter stay beside the current one's; read them by the connected `vendor` — `productionWh` for the interval, `intervalMinutes` (default 15), `source` vendor enum. Indexed on `(siteId, timestamp DESC)`.
- `SiteDayExport`: energy produced and sold on one site-local day, from the site's meter (ADR-0016): `date`, `producedWh`, `exportedWh`. Unique per `(siteId, source, date)`; only days for which the vendor reports both.
- Migration: `20260901_telemetry_foundation`; exports: `20261223150000_site_day_export`.

### Measured performance (ADR-0014): `SiteDayPerformance`, `ProductionAlert`
- `SiteDayPerformance`: one measured local day per site: `actualKwh`, `weatherAdjustedKwh`, `cloudCoverPercent`, `irradianceSource`, `provisional`, `modelKey` (location, time zone, system and inverter source it was computed for). Unique on `(siteId, date)`. A missing row means the day was not measured.
- `ProductionAlert`: a drop in measured production. `openKey` = `siteId` while open and null once resolved (unique: one open alert per site). Energy only; money is computed on read.
- Migration: `20261222180000_production_alerts`.

### Alerts outside the app (ADR-0015): `NotificationSettings`, `AlertDelivery`
- `NotificationSettings`: one row per user: `emailAlerts`, `verifiedEmail` (emails go out only while it equals `User.email`), quiet hours, and the pending confirmation code (keyed hash, expiry, attempts, sending limits).
- `AlertDelivery`: one message per `(alertId, channel, stage)`: `status` (`pending`, `sent`, `failed`), `attempts`, `nextAttemptAt` (also the claim that keeps replicas from sending twice), `sentAt`.
- Migration: `20261222200000_alert_delivery`.

### Expected production (ADR-0020): `SiteExpectedProduction`, `SolarClimate`
- `SiteExpectedProduction`: PVGIS' last answer for a site (`siteId` primary key, cascade): `source`, `expectedDailyKwh`, `expectedMonthlyKwh`, `fetchedAt`. Valid only while `inputsKey` (location, size, losses, tilt, azimuth) is unchanged.
- `SolarClimate`: average sun, air temperature and wind per month and UTC hour (`slots`, 288 rows of 5 numbers) for one 0.05° map cell (`cell`), from CAMS and Open-Meteo. No site or owner in it.
- Migration: `20261225090000_expected_production`.

## Target Tables (Not Yet Implemented)

These remain design targets for future telemetry/history phases and do not
exist in the live schema yet:

- `weather_snapshots` — per-site weather time series.
- `air_quality_snapshots` — per-site air-quality time series (pm10/pm25/dust/aod).
- `forecast_runs` — historical forecast run log.
- `soiling_scores`, `heat_loss_scores` — score history tables.
- `risk_alerts`, `optimization_recommendations`, `insight_summaries` — currently derived on demand and cached in `SiteCurrentSnapshot.aggregateJson` rather than persisted as rows.

## Required Constraints (Live)
- `User.email` unique and not null.
- `User.role` enum-constrained (`owner`, `admin`).
- `Site.userId` not null FK → `User.id` with `onDelete: Cascade`.
- `SiteDeviceProfile.siteId` unique FK → `Site.id` (one device profile per site).
- `Tariff.siteId` not null FK → `Site.id` with `onDelete: Cascade`.
- `Provider.slug` / `Product.slug` unique.
- `SiteCurrentSnapshot.siteId` unique; `SiteDailySummary` unique on `(siteId, date)`; `SiteMonthlySummary` unique on `(siteId, month)`.
- All `createdAt` default `now()`; `updatedAt` maintained by Prisma `@updatedAt`.
- Note: one-solar-system-per-site is enforced at the service layer (Conflict on duplicate create), not by a DB unique constraint.

## Relationships (Live)
- `User (1) -> (N) Site`
- `Site (1) -> (N) SolarSystem` (service layer enforces 1 active per site)
- `Site (1) -> (1) SiteDeviceProfile`
- `Site (1) -> (N) Tariff`
- `Site (1) -> (1) SiteCurrentSnapshot`
- `Site (1) -> (N) SiteDailySummary`
- `Site (1) -> (N) SiteMonthlySummary`
- `Site (1) -> (N) SiteDayPerformance`
- `Site (1) -> (N) ProductionAlert`
- `User (1) -> (0..1) NotificationSettings`, `ProductionAlert (1) -> (N) AlertDelivery`
- `LeadIntent` has real FKs: deleting a user deletes their leads; deleting a site keeps its leads with `siteId = null`. Leads raised on the shared demo site (`site-demo-001`) are stored with `siteId = null`.
- Money is stored as NUMERIC (Prisma `Decimal`): tariff rates (12,4); product prices, lead values and daily/monthly savings (12,2). The API converts them to JSON numbers at the repository boundary.
- `RecommendationLink (N) -> (0..1) Provider / Product`

## Indexing Strategy (Live)
- Unique index on `User.email`, `Provider.slug`, `Product.slug`.
- FK/value indexes: `Site.userId`, `SolarSystem.siteId`, `SiteDeviceProfile.siteId`, `Tariff.siteId`, `LeadIntent.siteId`, `LeadIntent.userId`, `LeadIntent.status`, `RecommendationLink.triggerType`, snapshot/summary `siteId` indexes.

## Seed Data Baseline
- `POST /api/v1/dashboard/demo/seed` idempotently creates the demo owner, site, solar system, and tariff, then computes a dashboard aggregate (see `apps/api/src/dashboard/dashboard-demo-seed.service.ts`).

## Migration Notes
- Use migration files only (no schema drift by manual DB edits).
- Add backward-compatible migrations first; run destructive changes in controlled steps.
- Seed local dev with baseline user/site/system/sample snapshots.
- Version DB changes alongside API/engine contract updates.
- Migration checklist:
  - apply migration on clean DB
  - apply migration on non-empty DB
  - rollback path verified in staging
