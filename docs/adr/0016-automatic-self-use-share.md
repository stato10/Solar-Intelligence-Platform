# ADR-0016: The self-use share is calculated: metered, else estimated

**Status:** Proposed
**Date:** 2026-12-23
**Deciders:** Avraham

## Context
Every money value splits the solar energy in two: used on site (worth the import rate) and sold (worth
the export rate). The split was a constant 70 % in the engine, the loss card and the production alert,
while the modelled export assumed 78 % and the upgrade planner 40 %. At 0.60 / 0.20 per kWh, 70 % instead
of 40 % makes every amount a third higher.

Avraham's requirement: the system works the share out by itself and does not depend on the owner typing it.

What the vendors report per day:
- SolarEdge `energyDetails`: `Production` and `FeedIn` (sold), only when the site has an energy meter.
- PVOutput `getoutput`: energy generated, exported and used, when the owner's system uploads them.

What metered homes without a battery show:
- UK, 302 homes: 855 kWh a year, 45 % of the production, covering 24 % of their electricity
  ([Oxford INET](https://www.inet.ox.ac.uk/publications/solar-photovoltaic-self-consumption-in-the-uk-residential-sector-new-estimates-from-a-smart-grid-demonstration-project)).
- Victoria, Australia: 27 % of the production, covering 38 % of their electricity
  ([Solar Victoria](https://www.solar.vic.gov.au/victorians-getting-more-bang-their-solar-buck)).
- Germany, 144 homes: 20-40 % when the yearly production equals the consumption, 60-90 % when it is a third of it
  ([JRC89291](https://publications.jrc.ec.europa.eu/repository/handle/JRC89291)).
- No measured Israeli share and no public hourly load profile of Israeli homes was found.

## Decision
`SelfUseService` returns one share per site, and all money uses it (`GET /self-use/sites/:siteId` for the planner). In this order:

1. **Measured** (`measured`): 1 - sold / produced over the past year, from `SiteDayExport`. The scheduler reads the
   daily figures once a day: a year at first, then the last week again. Needs 30 days, and 300 to overrule the owner's
   own figure, because one season is not a year. Vendors answer 0 for an export they do not know, so days before
   the first real export and 14 or more silent days in a row do not count.
2. **The owner's own figure** (`owner`): `Tariff.selfUsePercent`, optional and only in Settings.
3. **Estimated** (`estimated`): from yearly production against yearly consumption, `1 / (1 + 2.045 r^0.818)`. The
   curve passes through the UK (r = 0.53) and Victorian (r = 1.41) homes above; r is their coverage divided by their share.
   A battery adds 0.6 of its usable capacity a day, limited by what is left over and by what the home still buys; its
   state of health counts, and one that was only ticked in onboarding counts as 10 kWh.
4. **Default** (`default`): 40 %, for a site that does not look like one home (over 30 kW) and for calls without a site.

Pages and emails that show money say which one it is.

Estimate inputs, all from stored data:

| Input | Value | Quality |
| --- | --- | --- |
| Production | kW x 1,600 kWh in Israel, 35 less per degree of latitude away from 32 | Own fit to typical yields |
| Home consumption, Israel | 9,000 kWh a year | Commercial supplier's customers (757 kWh a month); not official |
| Home consumption, UK / EU and others / US | 2,700 / 3,900 / 10,500 kWh | Ofgem / Odyssee-Mure / unsourced |
| Electric car | 2,700 kWh a year | Own assumption |
| Country, until it is resolved | From the time zone (Israel, UK, US) | Others count as EU |
| Battery 0.6 of usable a day | | Own assumption |

A 10 kW home system in Israel gives 23 %, and 37 % with a 10 kWh battery.

## Options Considered
| Option | Pros | Cons |
| --- | --- | --- |
| **Meter, else estimate from the size** | Nothing to enter; real as soon as a meter reports | The estimate is a typical home, not this one |
| Hourly model: min(production, load) per hour | Follows the sun and the evening | No Israeli load profile; an average profile hides the peaks and overstates the share |
| The owner enters it, 40 % otherwise | Simple | Most owners do not know it; rejected by Avraham |
| Keep 70 % | Amounts do not move | Two to three times too high for a normal home |

## Consequences
- Money for a typical Israeli home drops, because more of each kWh is valued at the lower export rate.
- A changed rate or share rebuilds the cached dashboard at once; before, new rates waited for the cache to expire.
- One extra vendor request a day per site (PVOutput: 8 for a year without stored days).
- The share is a yearly average. A lost kWh at noon is more likely an exported one, so losses may still be valued
  a little high. A year is also slow to show a new battery or more panels.
- Daily totals are enough while rates are flat. Time-of-use rates (TECH_DEBT X32) need the split per interval.
- Neither vendor path has run against a live metered system yet (TECH_DEBT X57).
- Revisit when: metered Israeli homes are available to calibrate the estimate (TECH_DEBT X59).
