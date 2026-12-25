/* Stand-in for the outside services the API calls (PVGIS, Open-Meteo, OpenCage).
   The API's real adapters run against it, so the tests need no network or keys
   and always see the same sun and weather. */
import { createServer } from 'node:http';
import { DAILY_KWH_PER_KW, KNOWN_ADDRESS, PROVIDERS_PORT } from './settings.mjs';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const PAST_DAYS = 7;
const FORECAST_DAYS = 7;

/** The hours of the days around today, in the "YYYY-MM-DDTHH:00" form Open-Meteo uses. */
function days() {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return Array.from({ length: PAST_DAYS + FORECAST_DAYS }, (_, i) =>
    new Date(today + (i - PAST_DAYS) * DAY_MS).toISOString().slice(0, 10));
}
const hoursOf = (dates) =>
  dates.flatMap((date) => Array.from({ length: 24 }, (_, h) => `${date}T${String(h).padStart(2, '0')}:00`));

/** The same mild, clear day every day. */
function forecast() {
  const dates = days();
  const time = hoursOf(dates);
  const every = (value) => time.map(() => value);
  const daily = (value) => dates.map(() => value);
  const sun = time.map((t) => Math.max(0, Math.round(800 * Math.sin(((Number(t.slice(11, 13)) - 6) / 12) * Math.PI))));
  return {
    hourly: {
      time,
      temperature_2m: every(22),
      relative_humidity_2m: every(50),
      cloud_cover: every(10),
      wind_speed_10m: every(8),
      precipitation: every(0),
      snowfall: every(0),
      uv_index: every(4),
      weather_code: every(0),
      direct_radiation: sun.map((v) => Math.round(v * 0.8)),
      diffuse_radiation: sun.map((v) => Math.round(v * 0.2)),
      shortwave_radiation: sun,
    },
    daily: {
      time: dates,
      temperature_2m_max: daily(24),
      temperature_2m_min: daily(15),
      precipitation_sum: daily(0),
      snowfall_sum: daily(0),
      wind_speed_10m_max: daily(12),
      uv_index_max: daily(4),
      weather_code: daily(0),
      sunrise: dates.map((d) => `${d}T06:00`),
      sunset: dates.map((d) => `${d}T18:00`),
    },
  };
}

function airQuality() {
  const time = hoursOf(days());
  const every = (value) => time.map(() => value);
  return { hourly: { time, pm10: every(20), pm2_5: every(8), dust: every(5) } };
}

function pvcalc(query) {
  const daily = Number(query.get('peakpower')) * (1 - Number(query.get('loss')) / 100) * DAILY_KWH_PER_KW;
  return { outputs: { totals: { fixed: { E_d: daily, E_m: daily * 30, E_y: daily * 365 } } } };
}

function geocode(query) {
  const known = query.get('q') === KNOWN_ADDRESS.query;
  return {
    status: { code: 200, message: 'OK' },
    results: known
      ? [{
          formatted: KNOWN_ADDRESS.formatted,
          confidence: 9,
          geometry: { lat: KNOWN_ADDRESS.latitude, lng: KNOWN_ADDRESS.longitude },
          components: { country_code: KNOWN_ADDRESS.countryCode },
          annotations: { timezone: { name: KNOWN_ADDRESS.timezone } },
        }]
      : [],
  };
}

const ROUTES = {
  '/health': () => ({ status: 'ok' }),
  '/v1/forecast': forecast,
  '/v1/air-quality': airQuality,
  '/pvgis/PVcalc': pvcalc,
  '/geocode/v1/json': geocode,
};

createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  const route = ROUTES[url.pathname];
  if (!route) console.error(`provider-stub: no answer for ${url.pathname}`);
  response.writeHead(route ? 200 : 404, { 'content-type': 'application/json' });
  response.end(JSON.stringify(route ? route(url.searchParams) : { error: 'not found' }));
}).listen(PROVIDERS_PORT, '127.0.0.1');
