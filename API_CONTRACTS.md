# API Contracts

## Contract Freeze (Phase 0)
- Baseline status: **Frozen for Phase 1 scaffold**
- Change policy: contract changes require explicit approval and synchronized updates to `DB_SCHEMA.md`, `ARCHITECTURE.md`, and `PROJECT_BOOTSTRAP.md`
- Rule: no breaking response shape changes within the same API version

## Base Information
- Base URL (local): `http://localhost:${API_PORT}/api/v1` (default `3000`; local dev commonly uses `3002` — see `.env` / `NEXT_PUBLIC_API_BASE_URL`)
- Authentication: `Authorization: Bearer <jwt>` (JWT issued by `/auth/register` / `/auth/login`)
- Web app: the browser never holds the JWT. It calls `/api/backend/*` on the web origin; that Next.js route stores the JWT in an HttpOnly `sip.accessToken` cookie on login/register (removing it from the response body), forwards it as the bearer token, and clears it on logout or an upstream 401. Non-GET requests from other sites are refused (403).
- Versioning strategy: strict path versioning (`/api/v1/...`)
- Content type: `application/json`

## Versioning Rules (Strict)
- Every public endpoint MUST be prefixed with `/api/v1`.
- Backward-incompatible contract changes MUST use a new version (`/api/v2`).
- Optional fields may be added in `v1`; required fields may not be removed or renamed.
- Internal API-to-engine contracts must be versioned explicitly in DTO/schema names.

## Standard Response Envelope
- All successful responses must use:
  - `success` (boolean)
  - `data` (object | array | null)
  - `meta` (object, optional)
- `meta` should include:
  - `requestId` (string)
  - `timestamp` (ISO-8601)
  - `version` (`v1`)

## Endpoints

Auth legend: **[JWT]** = requires `Authorization: Bearer <jwt>`; ownership is
derived from the token (`sub` claim) — resources belonging to other users
return `404`.

### App
- `GET /api/v1/health`

### Auth
- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `GET /api/v1/auth/me` **[JWT]**
- `POST /api/v1/auth/logout` **[JWT]**: revokes every token issued to the user (bumps `tokenVersion`)

### Sites **[JWT, ownership-scoped]**
- `GET /api/v1/sites` — always filtered to the authenticated user
- `POST /api/v1/sites` — `userId` is taken from the JWT (body value ignored)
- `GET /api/v1/sites/:id`
- `PATCH /api/v1/sites/:id`

### Users **[JWT]**
- `GET /api/v1/users` — non-admins receive only their own record
- `POST /api/v1/users` — admin only (self-service accounts use `/auth/register`)
- `GET /api/v1/users/:id` — self or admin
- `PATCH /api/v1/users/:id` — self or admin; `role` changes admin-only

### Devices (site device profiles) **[JWT, ownership-scoped via site]**
- `GET /api/v1/devices`
- `POST /api/v1/devices`
- `GET /api/v1/devices/:id`
- `PATCH /api/v1/devices/:id`
- `hasBattery` (optional): the site has a battery, also when none is described under `batteries`; cleared when the last battery is deleted

### Tariffs **[JWT, ownership-scoped via site]**
- `GET /api/v1/tariffs`
- `POST /api/v1/tariffs`
- `GET /api/v1/tariffs/:id`
- `PATCH /api/v1/tariffs/:id`
- `selfUsePercent` (whole number 0-100 or null, optional on create and update) — the owner's own figure for the production used on site; null = calculated. The dashboard `tariff` block returns `ratesSource` (`owner`, or `default` for the built-in 0.60 / 0.20 when the site has no tariff) and the value used plus `selfUseSource`: `measured` (site meter; needs 300 days to replace an owner figure), `owner`, `estimated` (system size and a typical home) or `default` (40; ADR-0016)
- `GET /api/v1/self-use/sites/:siteId` **[JWT, site owner]** — `{ selfUsePercent, selfUseSource }`, the share every money value of the site uses

### Solar Systems **[JWT, ownership-scoped via site]**
- `GET /api/v1/solar-systems`
- `POST /api/v1/solar-systems`
- `GET /api/v1/solar-systems/:id`
- `PATCH /api/v1/solar-systems/:id`
- `lastCleaningDate` is optional: omit it on create when unknown, send `null` on PATCH to clear it. Responses return it as an ISO string or `null`. A date in the future is rejected with 400 (a day counts as the future only once it is later than today in every time zone, i.e. up to UTC+14).

### Batteries **[JWT, ownership-scoped via site]** (ADR-0009)
- `GET /api/v1/batteries?siteId=&page=&limit=` — the caller's batteries (404 for a site they do not own)
- `POST /api/v1/batteries` — `siteId`, `nominalCapacityKwh` required; optional Battery Passport fields
  (`serialNumber`, `chemistry`, `manufacturedAt`, `installedAt`, `usableCapacityKwh`, `nominalVoltageV`,
  `maxChargeKw`, `maxDischargeKw`, `roundTripEfficiencyPercent`, `stateOfHealthPercent`,
  `stateOfHealthMeasuredAt`, `cycleCount`, `firmwareVersion`, `carbonFootprintKgCo2ePerKwh`,
  `recycledContentPercent`, `warrantyYears`, `warrantyThroughputMwh`, `passportUrl` (https only, never
  fetched by the server), `dataAccessLevel` (`public` | `restricted` | `private`, default `private`))
  and `provenance`
- `GET /api/v1/batteries/:id`, `PATCH /api/v1/batteries/:id` (null clears a field), `DELETE /api/v1/batteries/:id`

`provenance` is a map `{ <field>: { source, reliability, observedAt?, note? } }`. Clients may send
`source` ∈ `user_input | installer_report | manufacturer_spec | battery_passport` and `reliability` ∈
`verified | reported | estimated`; `inverter_telemetry`, `bms_telemetry`, `engine_estimate`,
`system_default` and `measured` are server-only. A field set without provenance is recorded as
`user_input / reported` at the time of the write; clearing a field removes its provenance.

### Battery ROI **[JWT, ownership-scoped via the battery's site, 30/min]** (ADR-0009)
- `POST /api/v1/batteries/:id/roi` → engine `POST /battery/roi/v1`

Request: `revenueStreams[]` (1–12: `id`, `kind`, `basis` = `energy` (`annualEnergyKwh`, `valuePerKwh`) |
`power` (`committedPowerKw`, `valuePerKwYear`, `window`) | `fixed` (`annualFixed`),
`serviceAvailability {expectedPercent, requiredPercent?}`, `regulatoryRuleCode?`), `mutualExclusivity`
(groups of stream ids), `networkCharges {perKwhCharged, perKwhDischarged, fixedAnnual,
gridChargingSharePercent, chargingEnergyExempt}`, `upfrontCost?`, `connectionCapex?`, `horizonYears?`,
`discountRatePercent?`, `annualDegradationPercent?`, `maxCyclesPerYear?`.

The server loads capacity, power, efficiency, SoH, cycle count and warranty throughput from the stored
battery (defaults are marked `system_default / assumed` in `inputs`), and decides each stream's
`binding` from its rule (a client-sent `binding` is rejected). `premium` and `feed_in_tariff` streams
must cite a rule of their own category; market streams may cite only `revenue_stacking` rules,
`export_avoidance` only `export_limit`, and `self_consumption`/`backup_value` none. A rule binds only
in the site's country (`Site.countryCode`, reverse-geocoded on the server; unknown → not binding).
Power streams may give `expectedDispatchHoursPerYear` so their energy counts in the energy check,
throughput and charges; otherwise they are listed in `energyNotCountedStreamIds`. The response also
has `asset` (`country`, `assetType`, `pvCapacityKw` = DC sum of active systems). Response: `inputs` (value + provenance per
battery limit), `rules` (code, status, binding, reason, source), `result` = engine output with
`streams[]` (per-case inclusion and exclusion reason), `binding` and `scenario` cases, each with a
`doubleCountingCheck` and `financials` (null when the check fails).

### Regulatory rules **[JWT, read-only reference data]** (ADR-0009)
- `GET /api/v1/regulatory-rules?jurisdiction=IL&category=&status=&page=&limit=`
- `GET /api/v1/regulatory-rules/:code`

Each rule has `jurisdiction` (ISO 3166-1, `EU` allowed, optional subdivision), `category`, `status`
(`draft | consultation | pending_decision | enacted | superseded | withdrawn`), `publishedAt`,
`effectiveDate`, `expiresAt`, `applicabilityThreshold` (`minCapacityKw`, `maxCapacityKw`,
`storageKwhAbove`, `minVoltageKv`, `assetTypes`, `segments`), `parameters`, `sourceUrl`,
`lastReviewedAt`, and computed `inForce` / `inForceReason`. A rule binds a calculation only when it is
`enacted`, has an `effectiveDate` not in the future, has not expired, and its threshold is known to
match the asset (`applicability_unknown` never binds). `IL-URBAN-PREMIUM-2026` is `pending_decision`.

### Marketplace & Leads
- `POST /api/v1/marketplace/opportunities/derive` — derives marketplace opportunities from a dashboard aggregate (+ optional AI insights)
- `GET /api/v1/providers` — marketplace provider catalog
- `GET /api/v1/products` — marketplace product catalog
- `POST /api/v1/leads/intents` **[JWT]** — capture a lead intent
- `GET /api/v1/leads/intents/:siteId` **[JWT]** — list the requester's own lead intents for an owned site

### Provider Integrations **[JWT]**
- `GET /api/v1/integrations/providers/health`
- `GET /api/v1/integrations/providers/strategy`
- `POST /api/v1/integrations/providers/solar/forecast`
- `POST /api/v1/integrations/providers/solar/forecast/pvgis`
- `POST /api/v1/integrations/providers/weather/snapshot`
- `POST /api/v1/integrations/providers/weather/snapshot/openweather`
- `GET /api/v1/integrations/providers/geolocation/forward?query={address}&language={lang?}&countryCode={iso2?}&limit={n?}`
- `GET /api/v1/integrations/providers/geolocation/reverse?latitude={lat}&longitude={lon}&language={lang?}`

### Engine Integration **[JWT]**
- `GET /api/v1/integrations/engine/health`
- `POST /api/v1/integrations/engine/calculate/v1`

### Dashboard
- `POST /api/v1/dashboard/aggregate` — stateless compute; public (client supplies all inputs; powers the anonymous demo). Never reads or writes persisted snapshots, whatever `siteId` is sent. Disabled when `PUBLIC_DEMO_ENABLED=false`
- `GET /api/v1/dashboard/site/:siteId` **[JWT, ownership-scoped]** — site-backed aggregate built from persisted site/system/tariff records. 404 when the site is missing or not the caller's; 409 when it has no solar system yet.
- `POST /api/v1/dashboard/demo/seed` — idempotent local demo seeding (dev tool). Returns 404 unless `DEMO_SEED_ENABLED=true`, or `NODE_ENV` is not `production` and the flag is unset. The demo owner has no password and cannot log in

### Telemetry (Phase 9) **[JWT, ownership-scoped via site]**
- `POST /api/v1/telemetry/connections` — connect an inverter (`{ siteId, vendor, apiKey, externalSystemId? }`); verifies against the vendor API, encrypts the key at rest, and runs a 7-day backfill. Supported vendors: `solaredge`, `pvoutput` (the owner's own PVOutput.org API key + numeric system id; ADR-0011), `mock`.
- `GET /api/v1/telemetry/connections/:siteId` — connection status (never returns the key)
- `DELETE /api/v1/telemetry/connections/:siteId` — disconnect
- `POST /api/v1/telemetry/connections/:siteId/sync` — manual sync; returns `{ inserted }` (rows added or corrected). Every sync reads yesterday and today again; a moment or day missing from the vendor's answer keeps its readings
- `GET /api/v1/telemetry/sites/:siteId/readings?hours={1..168}` — interval production readings of the connected inverter (after a disconnect: of the last imported one)
- A background scheduler syncs all active connections every 15 minutes.
- The site-backed dashboard aggregate additively includes a `telemetry` block: `{ connected, vendor, status, lastReadingAt, last24hKwh, stale }`.

### Production alert **[JWT, ownership-scoped via site]** (ADR-0014)
- `GET /api/v1/performance/sites/:siteId/alert` — `{ siteId, status, lastMeasuredDate, measuredDays, alert }`.
  - `status`: `not_connected` (no inverter, or the mock vendor), `waiting_for_data` (no full day measured yet), `learning` (too few clear days to know the site's normal level; only a system that is off opens an alert), `checking` (the last clear day was low; the next one decides), `active`.
  - `alert` (null when none is open): `{ id, kind, severity, since, lastDate, evidenceDays, expectedKwh, actualKwh, dropPercent, lostKwh, affectedDaysPerMonth, irradianceSource, money }`. `kind`: `single_day_drop`, `persistent_underperformance`, `gradual_decline`, `repeated_outages`; `gradual_decline` needs a year of measured days (ADR-0017). Energy values are averages of the evidence days. `money` is `{ currency, perDay, perMonth, selfUsePercent, selfUseSource }`, or null without a tariff.
- The site-backed dashboard aggregate additively includes the same object as `productionMonitoring`.
- Evaluated in the background every 15 minutes for the last complete local day; never from estimated or mock production.

### Notifications **[JWT, the caller's own account]** (ADR-0015)
- `GET /api/v1/notifications/settings` — `{ email, emailAvailable, emailVerified, codePending, emailAlerts, quietHoursEnabled, quietStart, quietEnd }`. `codePending`: a code was sent and can still be entered. `emailAvailable` is false when the server has no `SMTP_HOST`. Times are `HH:MM` in the site's time zone.
- `PATCH /api/v1/notifications/settings` — any of `emailAlerts`, `quietHoursEnabled`, `quietStart`, `quietEnd`; returns the settings. `409` when turning email on before the address is confirmed.
- `POST /api/v1/notifications/email/code` — sends a six-digit code to the account's address; `{ sent, validMinutes }`. `429` within a minute of the last one or after 5 in a day, `502` when the mail server fails, `503` when email is not set up.
- `POST /api/v1/notifications/email/confirm` — `{ code }`; confirms the address, turns email alerts on and returns the settings. `400` for a wrong, used or expired code (5 attempts each).
- No route takes a user id or an address: both come from the token's account.

### AI Insights
- `POST /api/v1/ai/insights`
  - Auth: `Bearer <token>` required
  - Request body: `CanonicalAggregateAiSource` (same shape as `DashboardAggregateData` — see Dashboard Aggregate Canonical Contract)
  - Response: standard `{ success, data: AiInsightContractOutput, meta }` envelope
  - Contract version: `ai-insight-v2`
  - Fallback: deterministic when `OPENAI_API_KEY` is absent
- `POST /api/v1/ai/insights/v3`
  - Auth: `Bearer <token>` required
  - Request body: `CanonicalAiInsightRequestV3` — `{ aggregate, userData (device profile flags), apiData (tariffs, peak window, weather context) }`
  - Response: `{ success, data: AiInsightContractOutputV3, meta }`
  - Contract version: `ai-insight-v3`
  - Fallback: deterministic when `OPENAI_API_KEY` is absent

## Contract Notes
- API responses should be typed DTOs with stable keys.
- All computed endpoints MUST include in `data`:
  - `siteId`
  - `generatedAt`
  - `source` (provider/engine source metadata)
- AI insight endpoints must include deterministic metric references used for summary generation.
- Internal API-to-engine calls must use explicit schemas and timeout/retry policy.
- Geolocation endpoints must support multilingual input/output and provider-backed address normalization.
- Site-scoped computed `GET /sites/:siteId/*` endpoints are not part of the active runtime surface in v1; dashboard aggregation is the canonical external computed contract in the current phase.

## Geolocation Data Contract
- Forward geocoding (`/integrations/providers/geolocation/forward`) minimum `data` payload:
  - `query`
  - `results[]` with:
    - `formattedAddress`
    - `lat`
    - `lon`
    - `countryCode`
    - `confidence`
    - `timezone` (if available)
    - `components` (provider-normalized object)
  - `source`
  - `generatedAt`
- Reverse geocoding (`/integrations/providers/geolocation/reverse`) minimum `data` payload:
  - `lat`
  - `lon`
  - `formattedAddress`
  - `countryCode`
  - `timezone` (if available)
  - `components`
  - `source`
  - `generatedAt`

## Dashboard Aggregate Canonical Contract (Frozen for Phase 4.9)

Endpoint:
- `POST /api/v1/dashboard/aggregate`

Request (`AggregateDashboardRequestDto`):
- `siteId` (string, required)
- `latitude` (number, required)
- `longitude` (number, required)
- `systemSizeKw` (number, required)
- `lossPercent` (number, optional)
- `timezone` (string, optional)
- `generatedAt` (ISO-8601 string, optional)
- `tariff` (object, optional)
  - `currency` (string, optional)
  - `importRate` (number, optional)
  - `exportRate` (number, optional)
  - `selfUsePercent` (number 0-100, optional) — share of the production used on site; missing = 40

Success envelope:
- `success` (`true`)
- `data` (object)
- `meta`:
  - `timestamp` (ISO-8601 string)
  - `version` (`v1`)

Canonical `data` shape (camelCase for public payload):
- `siteId` (string)
- `generatedAt` (ISO-8601 string)
- `source` (`DASHBOARD_AGGREGATED_V1`)
- `forecast`:
  - `expectedDailyKwh` (number)
  - `expectedWeeklyKwh` (number)
  - `expectedMonthlyKwh` (number)
- `soiling`:
  - `basis` (`cleaning_date` | `unknown`; missing on older snapshots). `unknown` means no cleaning date is stored, so dirt is not estimated: loss 0 and score 100 are placeholders, and cleaning is never recommended
  - `score` (number)
  - `estimatedLossPercent` (number)
  - `cleaningRecommended` (boolean)
  - `recommendedCleaningDate` (ISO-8601 string | null)
  - `explanation` (string)
- `heat`:
  - `score` (number)
  - `estimatedLossPercent` (number)
  - `peakHeatWindowStart` (ISO-8601 string)
  - `peakHeatWindowEnd` (ISO-8601 string)
- `risks`:
  - `alerts` (array of `{ riskType, severity, message, expectedStart, expectedEnd }`)
- `optimization`:
  - `opportunityScore` (number)
  - `estimatedValue` (number)
  - `recommendations` (array of canonical recommendation objects in camelCase)
    - `id` (string)
    - `type` (string)
    - `title` (string)
    - `message` (string)
    - `severity` (`low` | `moderate` | `high`)
    - `priority` (number)
    - `estimatedValue` (number)
    - `validFrom` (ISO-8601 string)
    - `validUntil` (ISO-8601 string)
    - `sourceModule` (string)
- `financial`:
  - `dailyEstimatedSavings` (number) — produced energy after losses, the site's self-use share at the import rate and the rest at the export rate (ADR-0016)
  - `dailySelfConsumptionValue`, `dailyExportValue` (number) — its two parts
  - `monthlyEstimatedSavings` (number)
  - `yearlyOptimizationPotential` (number)
- `benchmark`:
  - `productionSource` (`measured` | `estimated`) — `estimated`: the `actual*` fields are the expectation minus modelled losses, not readings. The dashboard always sends `estimated` today; measured days are in `intelligence.lossBreakdown`. Its `causes` name `dust` only for an estimate (0 without a cleaning date); on a measured day the part the weather does not explain is `equipment`, which may be dirt, shading or a fault
  - `expectedProductionKwh` (number)
  - `actualProductionKwh` (number)
  - `expectedExportKwh` (number)
  - `actualExportKwh` (number)
  - `productionDeviationPercent` (number)
  - `exportDeviationPercent` (number)
  - `performanceStatus` (`good` | `underperforming` | `overexporting`)
  - `insight` (string)
- `selfConsumption`:
  - `recommendedUsageWindow` (`{ start, end }`)
  - `selfConsumptionScore` (number)
  - `estimatedSavingsIls` (number)
  - `actions` (array of strings)
- `providers`:
  - `weather` (string)
  - `solar` (string)
  - `engine` (string)

## Error Model
- Standard error payload:
  - `success` (`false`)
  - `statusCode` (number)
  - `error` (string)
  - `message` (string | string[])
  - `timestamp` (ISO-8601)
  - `path` (string)
  - `requestId` (string)
- Common status codes:
  - `400` validation error
  - `401` unauthorized
  - `403` forbidden
  - `404` resource not found
  - `409` conflict
  - `422` semantic processing error
  - `500` internal server error
  - `503` dependency unavailable (provider/engine/AI)

## Phase 4.1 - Deterministic Engine Contract (Frozen)

This section freezes the first deterministic engine contract used by API-to-engine calls.

### Internal Engine Endpoint (v1)
- Method: `POST`
- Path (engine service): `/calculate/v1`
- Consumer: API integrations/engine layer
- Producer: Python engine deterministic pipeline

### Request Schema (`EngineCalculateV1Input`)
- `siteId` (string, required)
- `generatedAt` (ISO-8601 string, required)
- `weather` (object, required)
  - `temperature` (number, optional)
  - `cloudCover` (number, optional)
  - `windSpeed` (number, optional)
  - `precipitation` (number, optional)
- `solar` (object, required)
  - `expectedDailyKwh` (number, required)
  - `expectedWeeklyKwh` (number, required)
  - `expectedMonthlyKwh` (number, required)
- `tariff` (object, optional)
  - `currency` (string, optional)
  - `importRate` (number, optional)
  - `exportRate` (number, optional)
  - `selfUsePercent` (number 0-100, optional) — share of the production used on site; missing = 40

### Response Schema (`EngineCalculateV1Output`)
- `siteId` (string, required)
- `generatedAt` (ISO-8601 string, required)
- `source` (string, required, value: `ENGINE_V1`)
- `forecast` (object, required)
  - `expectedDailyKwh` (number)
  - `expectedWeeklyKwh` (number)
  - `expectedMonthlyKwh` (number)
- `soiling` (object, required)
  - `basis` (`cleaning_date` | `unknown`, see above)
  - `score` (number, 0-100)
  - `estimatedLossPercent` (number)
  - `cleaningRecommended` (boolean)
- `heat` (object, required)
  - `score` (number, 0-100)
  - `estimatedLossPercent` (number)
- `risks` (object, required)
  - `alerts` (array of `{ riskType, severity, message, expectedStart, expectedEnd }`)
- `optimization` (object, required)
  - `opportunityScore` (number, 0-100)
  - `recommendations` (array of internal engine recommendation objects)
    - `id` (string)
    - `type` (string)
    - `title` (string)
    - `message` (string)
    - `severity` (`low` | `moderate` | `high`)
    - `priority` (number)
    - `estimated_value` (number)
    - `valid_from` (ISO-8601 string)
    - `valid_until` (ISO-8601 string)
    - `source_module` (string)
- `financial` (object, required)
  - `dailyEstimatedSavings` (number)
  - `dailySelfConsumptionValue`, `dailyExportValue` (number)
  - `monthlyEstimatedSavings` (number)
  - `yearlyOptimizationPotential` (number)
- `benchmark` (object, required, internal snake_case)
  - `production_source` (`measured` when the request has a `benchmark` block, else `estimated`)
  - `expected_production_kwh` (number)
  - `actual_production_kwh` (number)
  - `expected_export_kwh` (number)
  - `actual_export_kwh` (number)
  - `production_deviation_percent` (number)
  - `export_deviation_percent` (number)
  - `performance_status` (`good` | `underperforming` | `overexporting`)
  - `insight` (string)
- `self_consumption` (object, required, internal snake_case)
  - `recommended_usage_window` (`{ start, end }`)
  - `self_consumption_score` (number)
  - `estimated_savings_ils` (number)
  - `actions` (array of strings)

### API Normalization Rule (Phase 4.9)
- Engine output may contain internal snake_case fields (`estimated_value`, `self_consumption`, etc.).
- API public responses (`/api/v1/*`) must expose canonical camelCase fields.
- Mapping from provider/engine internal payloads to canonical API payloads is handled in API integration services.

### Determinism Rules
- Given identical input JSON, engine output JSON must be identical in values.
- No randomization, no external network calls, no clock-dependent recomputation except explicit `generatedAt` pass-through.
- Numeric outputs must be rounded to 2 decimal places.
- Missing optional weather fields must be handled with stable defaults (documented in engine implementation).
- Normalization and units must follow `NORMALIZATION_RULES.md` (UTC, C, m/s, ILS, percentage scale).

### Acceptance Fixtures (Phase 4.1 Gate)
- Add fixture set under engine tests:
  - `fixtures/engine/v1/input-baseline.json`
  - `fixtures/engine/v1/expected-baseline.json`
  - `fixtures/engine/v1/input-high-risk.json`
  - `fixtures/engine/v1/expected-high-risk.json`
- Required checks:
  - schema validation passes for all fixtures
  - output equals expected fixture payloads
  - repeat run equality (same input -> byte-equivalent normalized JSON)
# Upgrade comparison — v2 (2026-09)

`POST /api/v1/upgrades/compare` is a public, stateless planning calculation.
It never reads a site, writes data, calls AI, or contacts providers. All financial
arithmetic runs in Python at `POST /upgrades/compare`; the NestJS API validates
the DTO, applies an 8-second engine timeout, and returns the standard envelope.

Required numeric fields:

| Field | Unit / bounds |
| --- | --- |
| `systemSizeKw` | kW, 0.001–1000 |
| `annualProductionKwh`, `annualConsumptionKwh`, `shiftableKwh` | kWh/year, 0–2,000,000 |
| `selfConsumptionPercent`, `batteryCyclesPercent`, `expansionSelfUsePercent` | percent, 0–100 |
| `importRate`, `exportRate` | user's currency/kWh, 0–1000 |
| `batteryKwh`, `expansionKw` | kWh / kW respectively, 0–1000 |
| `batteryEfficiencyPercent` | percent, 0.001–100 |

`optimizationCost`, `batteryCost`, `expansionCost` are optional nullable numbers
from 0 to 1,000,000,000 in the same currency as the rates. Null/absent means
unknown, never zero. Strings and extra keys are rejected. Direct solar use must
not exceed total annual consumption. No currency conversion is performed.

Additional optional inputs: `batteryReservePercent` (0–100, default 0),
`batteryDegradationPercent` (0–20/year, default 0), `annualExportCapKwh`
(nullable 0–2,000,000; null/absent unlimited, 0 zero export), `smallerBatteryKwh`
and `largerBatteryKwh` (0.001–1000, defaults 5 and 15), and nullable
`smallerBatteryCost` / `largerBatteryCost` (same cost bounds). Nonnullable optional
fields reject explicit null. Sizes are independent alternatives, not an ordered
constraint; equal sizes may represent different quotes. Production is potential
generation before modeled curtailment. Annual energy caps are not kW power limits.

HTTP 201: `{ "success": true, "data": { "version": "upgrade-v2", ... } }`.
Data includes `annualSolarValue`, `annualGridImportKwh`, `annualExportKwh`,
`bestFinancialScenario` (`keep|optimize|battery|expand`), and three `scenarios`.
Each scenario contains `id`, `annualBenefit`, nullable `upfrontCost`, nullable
`paybackYears`, nullable `tenYearNet`, `additionalSelfUseKwh`,
`additionalGenerationKwh`, `forgoneExportKwh`, and
`status` (`positive|no-benefit|needs-quote`). Annual benefits can be negative.
Payback is null for nonpositive benefits or absent costs. Keeping the system is
the zero-incremental-value baseline; only supplied costs enter the 10-year ranking.

V2 adds `annualCurtailedKwh`, three `batteryCandidates` (alternative A, main,
alternative B), each with `capacityKwh`, `cyclingCapacityKwh`, and `result` using
the scenario schema. `bestQuotedBatteryKwh` is the capacity with highest positive
10-year net among priced candidates, or null; ties favor smaller capacity.
The existing three-scenario ranking still uses the main battery only. The
candidate ranking is explicitly separate. Missing quotes never imply free costs.

Battery ten-year net sums annual benefits with compounding capacity degradation.
Battery `paybackYears` is interpolated cumulative recovery within ten years and
is null if not recovered; other scenarios retain simple payback. Battery
`annualBenefit` is first-year benefit. Reserve reduces available cycling capacity.
Foregone export credit counts only reductions in saleable exports after the
annual cap. No value is assigned to backup during outages.

HTTP 400: invalid inputs, including inconsistent energy balance.
HTTP 503: engine unavailable, timeout, or unreadable response. The web action
also validates the response contract and retains inputs on failure.

See [planner design and limitations](docs/owner-upgrade-planner.md).

## Hourly battery comparison — v1

`POST /api/v1/upgrades/hourly` is public stateless arithmetic, forwarding to the
Python `POST /upgrades/hourly`. No site/database access, file persistence or
external provider calls. HTTP 201 returns `{success:true,data:...}`; 400 for
invalid data/assumptions; 503 for unavailable calculation. Existing body limits
remain in place. Input `csvText` is at most 80,000 UTF-8 bytes, with exact header
`timestamp,pvKwh,loadKwh` and 24–1000 consecutive UTC-aligned interval-start hours.
Times require offsets, each energy value is 0–1000 kWh; missing/estimated data
must not be filled or represented as verified measurements. The importer rejects
missing fields, duplicates, gaps and out-of-order rows.

Required input: `dataKind` (`measured|synthetic`, user-declared), `capacitiesKwh`
(three numbers 0–1000), `chargePowerKw` / `dischargePowerKw` (AC, 0–1000),
`reservePercent` (0–100), `efficiencyPercent` (0.001–100), `importRate` and
`exportRate` (0–1000, common caller currency/kWh). Optional nullable
`exportLimitKw` is 0–1000; null means unlimited. Zero means no exports. No
credentials, site identifiers or filenames form part of the request.

Output: `version:hourly-battery-v1`, `dataKind`, `hours`, UTC `start` and exclusive
`end`, `pvKwh`, `loadKwh`, `baseline` and three `candidates`. Each flow contains
`capacityKwh`, `cyclingCapacityKwh`, `endingCyclingEnergyKwh`, `importKwh`,
`exportKwh`, `curtailedKwh`, `chargedKwh`, `deliveredKwh`, `lossKwh`, and
`netEnergyCost`. Candidates additionally contain `periodSavings` against the
zero-battery baseline. Energy/money totals are rounded to six decimals; negative
savings remain visible. There is no annualization, payback or equipment ranking.
See [method and verification](docs/hourly-battery.md).

Task 9.12 additive hourly response fields: `dataQuality` contains `completeHours`,
`missingHours` (zero only because incomplete imports are rejected),
`zeroGenerationHours`, `zeroConsumptionHours`, and `warnings` (codes
`less-than-seven-days`, `no-generation`, `no-consumption`). Completeness is within
the accepted period, not a statement of annual representativeness or source validity.
`comparisonSteps` contains adjacent unique capacities in ascending order with
`fromCapacityKwh`, `toCapacityKwh`, `additionalSavings` and
`additionalImportReductionKwh`. These are period differences, rounded to six
decimals; negative differences are preserved. Identical capacities produce no step.
Personal/reference attribution and saved profile context are UI-only and are not
sent to this stateless endpoint. Rates remain explicitly supplied numeric inputs.
