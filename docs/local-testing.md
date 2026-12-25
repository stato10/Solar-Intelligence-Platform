# Local testing like a real system

How to run the whole platform on a development machine and exercise every path a real owner
would, including measured production and the loss split (ADR-0011), without an inverter.

The trick is a **local PVOutput simulator** (`apps/api/scripts/dev/pvoutput-simulator.ts`). It
answers the two PVOutput endpoints the API's real connector calls, with production simulated from
the site's **real observed weather** (Open-Meteo, the same provider and panel plane the loss split
uses) and an equipment **scenario** per day. The API cannot tell it from pvoutput.org, so the
connect form, verify, 7-day backfill, the 15-minute sync, whole-day replace, the measured day and
the loss split all run unchanged.

It is a development tool only: it lives outside the API build (`scripts/dev`), refuses
`NODE_ENV=production`, listens on `127.0.0.1`, and the API only talks to it when
`PVOUTPUT_API_BASE_URL` points at it. In production the API refuses to start with a non-https
`PVOUTPUT_API_BASE_URL` or `SOLAREDGE_API_BASE_URL`, since those hosts receive owners' keys.

## 1. Run the stack

Follow "Run and verify" in [`CLAUDE.md`](../CLAUDE.md) (`npm ci`, `npm run engine:setup`, Postgres,
`prisma:migrate:deploy`). In `.env`, point the PVOutput connector at the simulator:

```bash
PVOUTPUT_API_BASE_URL=http://127.0.0.1:8095
```

Start the simulator in its own terminal, then the app (`npm run dev`, or each service on its own).
Restart the API after changing `.env`.

```bash
npm run sim:pvoutput                       # healthy every day
npm run sim:pvoutput -- --yesterday soiling
npm run sim:pvoutput -- --scenario healthy --day 2026-12-12=outage --day 2026-12-13=string-fault
```

Options (defaults match a 10 kW south-facing roof in Petah Tikva):

| Option | Default | Meaning |
| --- | --- | --- |
| `--lat`, `--lon` | `32.0787`, `34.8969` | Site location; use the same values as the site you create |
| `--tz` | `Asia/Jerusalem` | Site time zone |
| `--kw`, `--tilt`, `--azimuth`, `--loss` | `10`, `20`, `180`, `14` | System size, tilt, azimuth from north, system losses % |
| `--scenario` | `healthy` | Scenario for every day |
| `--yesterday` | | Scenario for yesterday only (the day the dashboard splits) |
| `--day YYYY-MM-DD=scenario` | | Scenario for one date; repeatable |
| `--port` | `8095` | Port on 127.0.0.1 |

`http://127.0.0.1:8095/sim/status` shows the configuration and the scenario of the last 8 days.

## 2. Create the owner and site in the app

1. Open the web app, register a new account (Auth page) and finish onboarding.
2. In onboarding, give the site the **same location** and the system the **same size, tilt and
   azimuth** as the simulator. If they differ, the simulated weather is for another roof and the
   split shows the difference as equipment loss.
3. Settings → Integrations → Connect inverter → **PVOutput**. Any API key (e.g. `dev`) and any
   numeric system id. "Verify and connect" imports the last 7 days at once.

## 3. What to look for

The dashboard's loss card switches from "estimated" to **real** and splits yesterday's gap into a
weather part and an equipment part.

| Scenario | What the simulated day does | Expected on the dashboard (for yesterday) |
| --- | --- | --- |
| `healthy` | Produces what the weather allows | Equipment part near 0 (±2 %) |
| `soiling` | 15 % less all day | Equipment part about 15 % of the weather-adjusted expectation |
| `string-fault` | 33 % less all day | Equipment part about a third |
| `outage` | Inverter off 11:00-14:00, counter flat | Large equipment part (the midday hours) |
| `gap` | Logger offline from 12:00 to the end of the day | Split unavailable (`no_telemetry`): over 5 % of the day's energy has no readings |
| `no-data` | Nothing uploaded | Split unavailable (`no_telemetry`) |

**Production alert (ADR-0014).** An alert needs two clear days in a row, so set the last two:
`--yesterday string-fault --day <the day before, YYYY-MM-DD>=string-fault`. `outage` works too. With
only a week of history `soiling` does not open one: its 15 % is under the 20 % limit used until the
site has about four weeks of history. The check runs at 5, 20, 35 and 50 minutes past the hour and
shows on the dashboard and on Alerts.

The weather part compares the typical-day expectation (PVGIS) with what that day's weather
allowed, so it is large on cloudy days and negative on clear winter days; that is correct.

## 4. Change the scenario

Every sync re-imports yesterday and today, so: stop the simulator, start it with the new
scenario, then run a sync (the 15-minute scheduler, or `POST /api/v1/telemetry/connections/:siteId/sync`).
The dashboard keeps its cached snapshot for up to 15 minutes (TECH_DEBT X19), so the new split
can take that long to appear. Older days only change after disconnecting and connecting again
(a new 7-day backfill).

## Other local data

- Anonymous demo dashboard: `POST /api/v1/dashboard/demo/seed` (dev only; its owner cannot log in).
- The `Simulated (demo)` vendor (`mock`) fills telemetry without weather; it is never treated as a
  measurement, so the loss split stays "estimated" with it. Use the PVOutput simulator to see the
  split.
- Batteries, Battery ROI and regulatory rules have no screens yet (TECH_DEBT X2); use the API
  routes in [`API_CONTRACTS.md`](../API_CONTRACTS.md).

## Alerts by email (optional, ADR-0015)

Works from your own computer: the email reaches your phone, as long as the API is running.

1. In your Google account turn on 2-step verification, then create an app password at
   [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords). It is a separate
   16-letter password for this app that you can delete at any time; your normal password will not work.
2. Set these in `.env` (never commit them or paste them in chat) and restart the API:

   ```bash
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_USER=you@gmail.com
   SMTP_PASSWORD=the app password, without spaces
   ```

3. Settings → Notifications → **Turn on email alerts**, and enter the code from the email. The code
   arriving proves that sending works.
4. Messages go out at 12, 27, 42 and 57 minutes past the hour, outside quiet hours. To see an alert, run the simulator with
   the last two days as `string-fault` (see "Production alert" above), wait for the check (5, 20, 35 or 50 past the hour) and the next message
   run. Turn quiet hours off if you test in the evening.

If no code arrives, look in spam, then in the API log: `SMTP EAUTH 535` means a wrong app password.

## Without network access to Open-Meteo

The simulator loads the repo-root `.env` like the API (shell variables win), so it reads the same
`OPEN_METEO_BASE_URL` / `OPEN_METEO_ARCHIVE_BASE_URL`. In
a sandbox without internet, point both (and `PVGIS_BASE_URL`) at a local stub that serves the same
JSON shape; the PR that added the simulator was checked end to end that way.

## CAMS satellite irradiance (optional, ADR-0013)

With a key, CAMS also stands in for PVGIS when that is down (ADR-0020): the first dashboard load shows a rough
expected figure and starts a job of a minute or two; reload after it to see the figure for the site's location.

1. Register at [ads.atmosphere.copernicus.eu](https://ads.atmosphere.copernicus.eu), open the
   dataset "CAMS solar radiation time-series", tab *Download*, and accept the CC-BY licence at the
   bottom of the form (the API refuses requests until this is done once in the web form).
2. Copy your personal access token (the `key:` line on the site's *API how-to* page) into `.env`
   as `CAMS_ADS_API_KEY=…`. Never commit it or paste it in chat.
3. Restart the API. With `PERIOD_IRRADIANCE_SOURCE=cams` the first dashboard load of a day queues
   an ADS job (minutes) and shows Open-Meteo's irradiance; a later load uses CAMS and the loss card
   shows the Copernicus credit line. The API log says why when CAMS is unavailable; after an ADS
   4xx (bad token, licence not accepted) CAMS stays off until the API restarts.
