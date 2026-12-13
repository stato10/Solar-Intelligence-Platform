# Task 9.1 — Existing-owner upgrade planner

Status: done — bounded owner-upgrade planning slice; broader rollout remains open

Historical v1 implementation report. Task 9.10 supersedes its constant-performance
battery calculation and export-cap exclusion: see [battery v2 method](battery-size-comparison.md)
and the current API contract for reserve, degradation and candidate ranking.

## Goal
Help owners of installed solar compare keeping their system, shifting demand,
adding storage, and expanding generation before contacting a supplier.

## Scope and constraints
Preserve Next.js → NestJS → Python boundaries and existing authentication and
marketplace workflows. No AI arithmetic, new dependencies, database changes,
hardware purchases, automatic supplier contacts, or deployment changes.

## Inputs and deliverables
Use the existing site/system/tariff readers for authenticated prefills. Annual
energy, costs, and sizing remain explicit user assumptions; examples are marked.
Add a public stateless bounded comparison endpoint, a planner at `/upgrades`,
owner-focused entry points, local draft save/restore, and a downloadable brief.
The existing `/opportunities` route remains the provider/product catalog.

## Design contract
Reuse background, card, foreground, muted, primary, border, and ring tokens.
Use existing Button/Input primitives, native details, labelled numeric fields,
and radio controls. Results are stacked on mobile and compared in three columns
on desktop. Selected scenarios use primary borders; uncertain data use muted copy.

## Calculation contract
Annual energy balance; constant tariffs; ten-year undiscounted horizon. Battery
input is constrained by available exports, capacity × 365 × cycling factor,
and remaining grid demand / round-trip efficiency. Subtract forgone exports.
Demand shifting is constrained by exports and grid demand. Expansion uses the
existing annual yield per kW and an explicit incremental self-use assumption,
capped by remaining grid demand. Scenarios are alternatives, never added together.
No claims of hardware compatibility, measured performance, market prices,
guaranteed returns, financing, degradation, replacement costs, or outage duration.

## Sources
- https://www.energy.gov/cmei/systems/articles/solar-plus-storage-101
- https://www.energy.gov.au/solar/financial-benefits-solar/how-solar-pays-itself-and-batteries-reduce-bills

These support the energy/value relationships, not the illustrative inputs.

## Validation / done criteria
Engine unit tests cover bounds, export opportunity cost, invalid input, missing
quotes, and zero/negative returns. Existing golden and contract checks remain
green. Web lint/build and API typecheck/build pass. Verify runtime HTTP flow and
document any environment-limited checks. Record evidence and product follow-ups
before closure.

## Implementation and verification report — 2026-09-13
- Added Python comparison models/calculator, NestJS DTO/proxy module, typed web
  contracts/server action and responsive planner with explicit example inputs.
- Refocused the homepage and added dashboard, navigation and marketplace entry
  points for existing owners. Removed unsupported provider-verification claims
  from touched copy. Closed mobile navigation is hidden from keyboard/assistive
  navigation; inputs invalidate stale results and installer briefs.
- Local draft save/restore and a Markdown installer brief include all assumptions,
  alternatives and the selected checklist. The complete brief also appears in a
  readonly field for copying when downloads are unavailable.
- Fixed an actual API startup failure caused by mismatched NestJS core/common
  packages; aligned common/core/platform-express to 11.1.17 with root overrides.
  Updated Next.js and eslint-config-next from 16.1.7 to 16.3.4. No new feature
  dependencies were added. Refactored onboarding step 2 storage initialization
  to a hydration-safe external-store subscription for the updated lint rules.
- Updated the dashboard shape fixture's lossBreakdown to match the existing
  evaluator's typed output; no dashboard scoring behavior was changed.

Passed: web lint and production build (Next.js 16.3.4); API typecheck/build and
actual startup; 16 upgrade unit tests including the 36-case energy-cap grid;
13 existing engine golden fixtures; new upgrade HTTP smoke (baseline, six invalid
payloads, missing costs and negative benefit); 13 API-engine scenarios; dashboard
contract and shape snapshot checks.

Browser verification covered the public owner journey, editable costs, successful
Web → API → Engine comparison, API failure with input preservation, draft save /
reset / restore, scenario selection and installer checklist. Verified the complete
on-screen brief, stale result/brief removal after edits, desktop and 390px mobile
layout without horizontal overflow, and no browser warning/error logs in the
checked planner flow. Browser download completion was not confirmed; the copyable
brief fallback was verified. The latest onboarding refactor passes lint/build;
authenticated onboarding and saved-profile prefill were not re-tested end-to-end
with a real user or inverter connection.

## Remaining rollout work
This is an annual what-if model, not a measured performance diagnosis or a live
installer quoting service. Validate real interval telemetry, equipment constraints
and actual installed quotes before presenting purchase recommendations. Wire the
existing analytics abstraction to a production sink before measuring conversion.
See TODO 9.2–9.5 and RISK_REGISTER for dependency security and rollout follow-ups.
No database schema, external supplier messaging, or deployment was changed.
