# Task 9.12 — Saved-system hourly journey

Status: done — local journey implemented; authenticated user pilot still pending

## Goal and scope
Connect saved system settings to the hourly import/comparison, distinguish personal
versus reference data, and explain data quality and additional benefit by size.
Keep existing stateless calculation boundaries, no new persistence or provider I/O.

## Inputs and deliverables
Authenticated active-site system/tariff fetches; currency-matched tariff prefills,
saved size/inverter context, settings link, explicit CSV attribution and a four-step
journey. Python quality summary and increasing-capacity marginal comparisons.
Use current card, border, primary/muted tokens, labelled fields and tables.

## Validation / done criteria
No personal readings invented or automatically attached to a saved site; reference
and synthetic data clearly labelled. Missing profile falls back to manual input.
Currency mismatches never relabel saved rates. Marginal values calculated in Python,
including duplicates/out-of-order capacities and negative benefit. Typed contracts,
tests, build, local API and browser flows pass. Authenticated data uses existing
ownership-checked APIs; never transmit identifiers to the calculation endpoint.

## Implementation

Settings now links directly to hourly import with a reminder to save edits first.
The server page reuses its existing authenticated parallel system/tariff loaders
and passes only size, inverter, rates, currency and load status to the hourly UI.
It never derives consumption from the profile. Saved rates initialize only in
the matching displayed currency; zero rates remain valid. Edited values are
labelled as assumptions next to the saved rate. Partial failures keep manual
entry available; no logged-in active site means no personal fetch.

The form remounts when the active profile or display currency changes, preventing
stale CSV/results from carrying over to another context. This also discards
unsaved form state on those changes; CSV is neither persisted nor auto-restored.
Each newly imported file defaults to reference data. Personal attribution requires
the user's explicit selection and remains unverified. Loading the built-in sample
locks its source as synthetic and clears personal attribution. Raw text edits of
that example remain synthetic; importing a new file unlocks the declaration.

Python reports accepted complete hours and zero-value counts, warns on a period
shorter than seven days or absent PV/load, and compares adjacent distinct sizes in
ascending capacity order. The seven-day warning is descriptive, not a validation
threshold for investment suitability. Additional savings can be negative; no
purchase recommendation or annualization follows from the difference.

## Verification and audit — 2026-09-14

Passed: nine hourly engine tests, thirteen golden scenarios, Python compilation,
new profile boundary tests, hourly HTTP smoke and thirteen engine/API contract
scenarios, web lint and production build. CI includes profile tests. A CommonJS
test import lint finding was resolved by using an ES module; lint rerun passed.

Browser guest flow: missing-profile/manual state, synthetic example locked from
being reclassified as measured, quality summary and marginal benefit, navigation
to Settings and back through the new link, public 744-hour CSV import remaining
reference data. No user account or site record was created/changed. The logged-in
prefill branch and currency mismatch were tested through isolated mocked session
loaders; a live authenticated account/browser pilot is still required before
claiming complete production onboarding validation. Existing ownership-aware
loaders and API authentication were reused without changes.

Created: profile view-model/helper, isolated profile tests, this task report.
Modified: server page, hourly UI and web contract, system settings link, Python
response/summary and tests, HTTP smoke, CI and contract/testing/task documentation.
No database schema changes, new dependencies or external data transfer. All scoped
done criteria are satisfied. Next: authenticated owner pilot with a real system,
representative interval data, quote/compatibility evidence and assessed equipment
constraints before a purchase recommendation.
