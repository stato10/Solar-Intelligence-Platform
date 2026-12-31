/* Records demo/data/site.json, the sample site that demo/app.py replays.
   A proxy between a local web app and a local API: it passes every call on and
   keeps the answers the pages needed. How to run it: docs/live-demo.md.

   Usage: node apps/engine/demo/record.mjs [api origin] [port] */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API = process.argv[2] ?? 'http://127.0.0.1:3002';
const PORT = Number(process.argv[3] ?? 3103);
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data/site.json');
/** POSTs that only read or explain; every other write is refused by the demo. */
const RECORDED_POSTS = ['/ai/insights', '/ai/insights/v3', '/marketplace/opportunities/derive'];
const PREFIX = '/api/v1';

/** Nothing in the file may look like a real provider, host or person. */
function anonymize(value, key = '') {
  if (Array.isArray(value)) return value.map((item) => anonymize(item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => {
      if (k === 'providers' && v && typeof v === 'object') return [k, { solar: 'DEMO_SAMPLE', weather: 'DEMO_SAMPLE', engine: 'DEMO_SAMPLE' }];
      return [k, anonymize(v, k)];
    }));
  }
  return key === 'email' && typeof value === 'string' ? 'demo@example.test' : value;
}

const responses = {};
createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const headers = { 'content-type': 'application/json' };
  if (request.headers.authorization) headers.authorization = request.headers.authorization;
  const upstream = await fetch(`${API}${request.url}`, {
    method: request.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined,
  });
  const text = await upstream.text();
  const route = new URL(request.url, API).pathname.replace(PREFIX, '');
  if (upstream.ok && (request.method === 'GET' || RECORDED_POSTS.includes(route))) {
    responses[`${request.method} ${route}`] = anonymize(JSON.parse(text));
    mkdirSync(path.dirname(OUT), { recursive: true });
    const recordedOn = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
    const sorted = Object.fromEntries(Object.entries(responses).sort(([a], [b]) => a.localeCompare(b)));
    writeFileSync(OUT, `${JSON.stringify({ recordedOn, responses: sorted }, null, 1)}\n`);
  }
  console.log(request.method, route, upstream.status);
  response.writeHead(upstream.status, { 'content-type': 'application/json' });
  response.end(text);
}).listen(PORT, '127.0.0.1', () => console.log(`Recording ${API} on http://127.0.0.1:${PORT} into ${OUT}`));
