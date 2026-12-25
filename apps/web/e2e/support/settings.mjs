/* Ports and addresses of the end-to-end stack. They differ from the development
   ones, so a running `npm run dev` is neither used nor disturbed. */
export const WEB_PORT = 3101;
export const API_PORT = 3102;
export const ENGINE_PORT = 8101;
export const PROVIDERS_PORT = 8102;

export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const API_URL = `http://127.0.0.1:${API_PORT}/api/v1`;
export const ENGINE_URL = `http://127.0.0.1:${ENGINE_PORT}`;
export const PROVIDERS_URL = `http://127.0.0.1:${PROVIDERS_PORT}`;

/** Its own database on purpose: DATABASE_URL is never read, so a developer's data is safe. */
export const DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/sip_e2e';
export const PYTHON = process.env.E2E_PYTHON ?? 'python';

/** What the stand-in PVGIS answers: this many kWh a day per kW, before system losses. */
export const DAILY_KWH_PER_KW = 5;

/** The address the stand-in geocoder knows. Any other address has no match. */
export const KNOWN_ADDRESS = {
  query: '10 Herzl Street, Haifa',
  formatted: 'Herzl Street 10, Haifa, Israel',
  latitude: 32.8156,
  longitude: 34.9892,
  timezone: 'Asia/Jerusalem',
  countryCode: 'il',
};
