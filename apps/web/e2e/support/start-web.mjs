/* Runs the standalone production build, laid out like apps/web/Dockerfile does. */
import { cpSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { restrictEnvTo } from './process-env.mjs';
import { API_URL, WEB_PORT } from './settings.mjs';

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const serverDir = path.join(webDir, '.next/standalone/apps/web');
if (!existsSync(path.join(serverDir, 'server.js'))) {
  throw new Error('No web build found. Run `npm run build:web` first.');
}
cpSync(path.join(webDir, '.next/static'), path.join(serverDir, '.next/static'), { recursive: true });
cpSync(path.join(webDir, 'public'), path.join(serverDir, 'public'), { recursive: true });

restrictEnvTo({
  NODE_ENV: 'production',
  PORT: String(WEB_PORT),
  HOSTNAME: '127.0.0.1',
  API_INTERNAL_URL: API_URL,
});
createRequire(import.meta.url)(path.join(serverDir, 'server.js'));
