# Task 9.10 — Battery size comparison

Status: done — annual planning comparison; hourly validation remains open

## Goal and scope
Compare three independently priced battery sizes with reserve, capacity degradation
and an annual export allowance in the existing owner upgrade flow.

## Inputs and constraints
Existing upgrade engine, stateless API DTO and Upgrade Studio. Annual production
is potential production before the modeled export curtailment. An annual kWh
allowance cannot simulate an instantaneous kW export limit or hourly dispatch.
No equipment control, provider calls, live data or invented prices. Existing
design tokens and form/table patterns apply; calculations remain in Python.

## Deliverables and validation plan
Typed input/output additions, three-size table, explicit quote gaps and exportable
results; engine conservation/edge-case tests, API contract checks, lint/build,
golden tests and browser comparison flow. Existing inputs retain their defaults.

## Done when
Reserve and degradation reduce modeled available capacity, curtailed energy is
not charged lost export revenue, and only priced candidates with positive net
value can beat keeping the system. UI, brief and documentation agree on limits.

## Implemented method

V2 retains the main battery in the three upgrade cards and provides an explicitly
separate three-size ranking. Each size has an independent quote. Only a supplied
cost and positive ten-year net can beat keeping the system; ties favor smaller
capacity. A blank price remains unknown. Defaults 5/10/15 kWh are editable examples.

Direct solar use remains production times entered self-use percentage. Available
surplus is production minus direct use; exports are min(surplus, annual allowance).
The rest is modeled curtailed energy. An unlimited allowance preserves v1 annual
benefits. A zero allowance earns no export revenue. Storage and shifting recover
surplus before export curtailment; forgone credits count only the reduction in
saleable exports. Expansion gets credits only for additional exports within the cap.

For year y (0 through 9), available cycling capacity is usable capacity times
(1 - reserve fraction) times (1 - annual degradation fraction)^y. Charge is
bounded by that capacity times the entered annual cycle count, available surplus,
and grid demand divided by round-trip efficiency. Benefits displace grid imports
and subtract forgone credits. Ten-year net sums all ten years minus installed cost.
Battery recovery interpolates cumulative annual benefits and is null if recovery
is not reached in ten years. Other upgrades retain constant-performance payback.

Reserve does not establish backup duration/power capability and receives no
financial outage value. Capacity loss defaults to zero rather than asserting a
manufacturer warranty. This annual envelope may overestimate recoverable surplus
without chronological generation/load evidence. No optimal hourly dispatch,
instantaneous export limit, installation compatibility or guaranteed return is claimed.
Financing, replacements, maintenance, taxes and incentives remain excluded.

## Report and audit — 2026-09-14

Created this task report. Modified engine inputs/results/calculation and tests;
API DTO and HTTP smoke; web contract validation, form defaults/parsing, comparison
table and brief; API_CONTRACTS, TODO, TESTING_STRATEGY and the previous planner report.
No dependencies, production database schema or architecture boundaries changed.
Existing device drafts migrate new fields to defaults and still validate known
fields. Source code and test inputs stayed local; no supplier received a brief.

Passed: 22 upgrade engine tests, 13 golden scenarios, 13 API-engine contract
scenarios, upgraded HTTP smoke including nine invalid inputs, Python compile,
web/API lint and web/API builds. Browser verification used the connected Chrome
tool because agent-browser CLI was unavailable. Verified missing quote handling,
three-size rendering, zero export with 20% reserve and 2% annual capacity loss,
priced-candidate ranking, invalidation on edit, and complete downloadable/copyable
brief. No captured browser console errors; desktop visual inspection passed.
Build and lint repeated after final copy/migration refinements.

All scoped done criteria met. Follow-up: interval-based load/PV dispatch, actual
kW connection limits, equipment power/compatibility, quotes and measured pilot
validation. The separate live forecast trial remains blocked as documented.
