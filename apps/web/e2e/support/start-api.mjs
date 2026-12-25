/* Migrates the end-to-end database (created if missing) and runs the built API
   the way production does, with the outside providers pointed at the stand-in. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { useOnlyEnv } from './process-env.mjs';
import { API_PORT, DATABASE_URL, ENGINE_URL, PROVIDERS_URL, WEB_URL } from './settings.mjs';

const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../api');
const requireFromApi = createRequire(path.join(apiDir, 'package.json'));

useOnlyEnv({
  NODE_ENV: 'production',
  DATABASE_URL,
  API_PORT: String(API_PORT),
  ENGINE_BASE_URL: ENGINE_URL,
  CORS_ORIGINS: WEB_URL,
  // Throwaway values for a stack that only listens on this machine.
  JWT_SECRET: 'e2e-only-jwt-secret-e2e-only-jwt-secret',
  TELEMETRY_ENCRYPTION_KEY: 'e2e-only-telemetry-key-e2e-only-telemetry',
  // "real" = no silent fallback to the built-in mocks: the adapters themselves run.
  SOLAR_PROVIDER_MODE: 'real',
  GEOLOCATION_PROVIDER_MODE: 'real',
  PVGIS_BASE_URL: `${PROVIDERS_URL}/pvgis`,
  PVGIS_FALLBACK_BASE_URL: `${PROVIDERS_URL}/pvgis`,
  OPEN_METEO_BASE_URL: PROVIDERS_URL,
  OPEN_METEO_ARCHIVE_BASE_URL: PROVIDERS_URL,
  OPEN_METEO_AIR_QUALITY_BASE_URL: PROVIDERS_URL,
  OPENWEATHER_BASE_URL: PROVIDERS_URL,
  OPENCAGE_BASE_URL: PROVIDERS_URL,
  OPENCAGE_API_KEY: 'e2e',
  // No OPENAI_API_KEY: the deterministic explanations are used.
});

execFileSync(process.execPath, [requireFromApi.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
  cwd: apiDir,
  stdio: 'inherit',
});

// The API reads `.env` relative to where it starts. From an empty folder it finds
// none, so real keys in the repository's `.env` cannot leak into the tests.
process.chdir(mkdtempSync(path.join(tmpdir(), 'sip-e2e-')));
requireFromApi('./dist/main.js');
