# ADR-0016: The owner enters the self-use share; 40 % when unknown

**Status:** Proposed
**Date:** 2026-12-23
**Deciders:** Avraham

## Context
Every money value splits the solar energy in two: used on site (worth the import rate) and sold (worth
the export rate). The split was a constant 70 % in the engine, the loss card and the production alert,
while the modelled export assumed 78 % and the upgrade planner 40 %. At 0.60 / 0.20 per kWh, 70 % instead
of 40 % makes every amount a third higher.

What homes measure without a battery:
- JRC, 144 German households: about 20-40 % when the yearly production equals the consumption, and
  60-90 % only when it is about a third of it ([JRC89291](https://publications.jrc.ec.europa.eu/repository/handle/JRC89291)).
- 302 UK households with meters: 45 % on average
  ([Oxford INET](https://www.inet.ox.ac.uk/publications/solar-photovoltaic-self-consumption-in-the-uk-residential-sector-new-estimates-from-a-smart-grid-demonstration-project)).
- No Israeli figure was found.

The connected inverters give us production only, so the share cannot be measured today.

## Decision
The tariff gets an optional `selfUsePercent` (0-100), asked in onboarding and editable in Settings. Null means "not entered" and
counts as 40 %, and the pages that show money say that it is an assumption. All calculations use this one
value, including the modelled export and the energy that can still be shifted.

## Options Considered
| Option | Pros | Cons |
| --- | --- | --- |
| **Owner enters it, 40 % otherwise** | Works for every site now; one value everywhere | Many owners will not know it |
| Keep 70 % | Amounts do not move | Too high for a normal home without a battery |
| Read import/export meters | The real value | SolarEdge needs a meter, PVOutput needs consumption uploads, and we store neither |
| Estimate it from the system size and yearly consumption | Better than a constant | Needs the consumption, which we do not ask for |

## Consequences
- Amounts drop by about a quarter at 0.60 / 0.20 for sites without an entered share.
- A changed rate or share rebuilds the cached dashboard at once; before, new rates waited for the cache to expire.
- The share is a yearly average. A lost kWh at noon is more likely an exported one, so losses may still be
  valued a little high.
- Revisit when: metered export is stored; then the measured share replaces the default (TECH_DEBT X57).
