# ADR-0009: Battery assets with passport data, per-field provenance, regulatory rules and a stacked Battery ROI

**Status:** Proposed
**Date:** 2026-12-13
**Deciders:** Avraham

## Context
The Solar Intelligence brief of 1–7.12.2026 lists four "Now" product changes:

1. **Battery Passport.** The EU battery regulation requires a digital passport for industrial batteries
   above 2 kWh from 18.02.2027 (EcoFlow + SGS ran a pilot on a 5 kWh home LFP battery). A passport
   carries identity, chemistry, origin, capacity, voltage, carbon footprint, recycled content,
   performance, durability and state of health (SoH), with public and restricted parts.
2. **Source and reliability for every data point.** A SoH typed in by the owner, read from a BMS or
   taken from a passport should not weigh the same in a money estimate.
3. **Regulatory rules with status.** Rules differ per country, and many are proposals. The Israeli
   urban premium is still undecided (consultation closed 30.11.2026, no final text on 7.12.2026), so it
   must not change a binding ROI. The Philippines ERC rules (1.12.2026) are final.
4. **Battery ROI with revenue stacking.** The ERC rules let one battery earn from energy trading,
   ancillary services and utility contracts at once, but require separate metering and cost allocation
   so nothing is paid twice. Our battery math today (`apps/engine/src/upgrades.py`,
   `hourly_battery.py`) only knows self-consumption and has no battery entity at all: the schema only
   has `SiteDeviceProfile.hasBattery`.

Constraints: deterministic engine (ADR-0003), schema only through migrations (ADR-0004), per-resource
ownership (ADR-0006).

## Decision
- Add a **`Battery`** table (N per site) with the passport fields as typed, nullable columns and a
  `dataAccessLevel` (`public | restricted | private`, default `private`).
- Store **provenance per field** as a JSON map on the row: `{ <field>: { source, reliability,
  observedAt?, note? } }`. The API validates the keys (only known fields) and the values (closed
  enums), and records `user_input / reported` itself when a client sets a field without provenance.
  Calculations echo the provenance of every input they used, and mark defaults as
  `system_default / assumed`.
- Add a **`RegulatoryRule`** reference table: `code`, `jurisdiction` (ISO 3166), `category`,
  `status` (`draft | consultation | pending_decision | enacted | superseded | withdrawn`),
  `publishedAt`, `effectiveDate`, `expiresAt`, `applicabilityThreshold` (JSON), `parameters` (JSON),
  `sourceUrl`, `lastReviewedAt`. Seed it in a migration from the brief. A rule is **binding** only if it
  is `enacted`, its `effectiveDate` is set and not in the future, it has not expired, and its threshold
  matches the asset. The API decides this (it has the clock and the DB); the engine receives a boolean.
  The rule's jurisdiction must cover the site's country (`Site.countryCode`, reverse-geocoded on the
  server and cached; `EU` covers the member states; unknown country → not binding). Streams that exist
  only by regulation (`premium`, `feed_in_tariff`) must cite a rule of their own category, so a pending
  premium cannot become binding by omitting the code or citing an unrelated rule. The asset's capacity
  is the DC sum of the site's active PV systems; AC connection capacity is not stored yet (X9), so kW
  thresholds are an approximation.
- Add a pure engine calculator **`POST /battery/roi/v1`** that takes revenue streams, network charges,
  mutual-exclusivity groups and battery limits, and returns two results: **binding** (only streams with
  no rule or a binding rule) and **scenario** (all streams). It runs a **double-counting check** before
  any total is reported: committed energy ≤ deliverable energy, committed power per time window ≤
  battery power, and each mutual-exclusivity group keeps only its most valuable stream. If the check
  fails, the binding result is `null` and the reason is returned. The API route
  `POST /batteries/:id/roi` loads the battery and the rules on the server and never trusts the client
  for capacity, SoH or rule status.

## Options Considered

### Provenance as a JSON map on the row (chosen)
| Dimension | Assessment |
| --- | --- |
| Complexity | Low |
| Cost | One column |
| Scalability | Fine for tens of fields per asset; no history |
| Team familiarity | Good (Prisma `Json`) |

**Pros:** one read for a battery and its provenance; easy to extend to other models.
**Cons:** no SQL constraints on the JSON; no history of values (only the latest source per field).

### Provenance as a `DataPoint(entity, field, value, source, reliability, observedAt)` table
**Pros:** full history, queryable. **Cons:** EAV pattern, every read becomes a join and a pivot, typed
columns lose their meaning. Worth it once we ingest SoH from a BMS over time (then: a time-series table
for measurements, not EAV for everything).

### Passport as an opaque JSON document
**Pros:** follows whatever the final passport schema is. **Cons:** no validation, no typed use in ROI.
There is no published standard passport schema/API yet (a "Watch" item), so we keep typed columns
for the fields we compute with, plus `passportUrl` to the issuer's record.

### Regulatory rules as code constants vs a table
Constants are simpler but every status change needs a deploy and cannot be shown with sources. A table
with a seed migration keeps the reviewed values versioned in git *and* queryable. Status changes ship
as a small data migration until an admin UI exists.

## Trade-off Analysis
Typed columns + a JSON provenance map is the smallest change that lets the ROI calculator use passport
data and say how much to trust it. We give up value history; that is acceptable until BMS telemetry
exists. Splitting binding and scenario results costs a second sum but is the only honest way to show a
pending premium without letting it into a number the owner may rely on.

## Consequences
- Easier: adding passport fields; showing "where does this number come from"; adding new jurisdictions.
- Harder: provenance JSON must be validated in code (no DB constraint); rule statuses need curation
  (`lastReviewedAt` makes staleness visible).
- Security: `passportUrl` is stored and returned, never fetched by the server (no SSRF surface). All
  battery routes are JWT + ownership-scoped via the site. `dataAccessLevel` is stored now; there is no
  public share route yet, so nothing is exposed beyond the owner.
- Revisit when: a standard passport schema/API is published; BMS/inverter battery telemetry is ingested;
  rule statuses change more than monthly (then an admin UI).

## Action Items
1. [x] `Battery` model + CRUD with ownership checks and provenance validation.
2. [x] `RegulatoryRule` model, seed (IL urban premium = `pending_decision`, IL 161 kV undergrounding
   policy, PH ESS rules), read API and `isBinding` / threshold logic with tests.
3. [x] Engine `battery_roi.py` + golden/unit tests; API `POST /batteries/:id/roi`.
4. [x] Web UI for batteries and Battery ROI (`/batteries`, `/batteries/[id]`).
5. [ ] Public/restricted passport views by `dataAccessLevel` when a share route is added.
