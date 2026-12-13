# ADR-0005: External data behind provider adapters with fallback chains

**Status:** Accepted (back-filled)
**Date:** 2026-12-13
**Deciders:** Avraham

## Context
The product depends on several third-party APIs (PVGIS, Open-Meteo, OpenWeather One Call 3.0,
OpenCage, SolarEdge), each with different schemas, units, quotas and reliability. Their schemas can
drift (risk R-001) and units differ (R-002).

## Decision
Each data type has an interface (`integrations/providers/contracts`), one adapter per vendor plus a
mock, and an orchestrator (`strategy/*-orchestrator.service.ts`) that selects a provider by config
and falls back on failure (e.g. PVGIS → engine fallback, Open-Meteo ↔ OpenWeather). Outputs are
normalized (UTC, °C, m/s, ILS, %) before they reach the engine. Inverter connectors follow the same
pattern (`telemetry/connectors`). Core services never call vendor URLs directly.

## Options Considered

### Option A: Adapters + orchestrators (chosen)
| Dimension | Assessment |
| --- | --- |
| Complexity | Medium |
| Cost | Can prefer free providers, fall back to paid |
| Scalability | Add a vendor = add an adapter |
| Team familiarity | Standard NestJS DI |

**Pros:** vendor-agnostic core, mocks for dev/tests, resilience.
**Cons:** more files; fallbacks can hide a broken primary unless logged and monitored.

### Option B: Direct vendor calls in services
**Pros:** less code. **Cons:** vendor logic spread across the codebase; no fallback; hard to test.

## Consequences
- Easier: testing with mocks, switching vendors.
- Harder: each adapter needs its own contract test.
- Rules: every outbound call has a timeout; vendor errors are logged, clients get a generic error (M7);
  endpoints that spend paid quota require auth and are rate limited (H3/H4).
