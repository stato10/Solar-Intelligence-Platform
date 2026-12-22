/* Manual readability check against a running stack (not in CI: needs the API,
   engine, web app and a browser). Signs in as a throwaway owner with a site,
   a solar system, a tariff and a battery, opens every main page and fails when
   - any visible text is smaller than 12 px, or
   - a sentence (5 or more words) is smaller than 14 px.
   Short labels (fewer than 5 words) may use 12-13 px. Technical metadata
   for support (site id, generated-at, providers) is marked
   data-readability="meta" and may stay at 12 px.
   It also fails when a page scrolls sideways at WIDTH (default 1280; run
   again with WIDTH=360 for phones), since larger text must still fit.
   Usage: BASE_URL=http://localhost:3001 API_URL=http://localhost:3002/api/v1 \
          [WIDTH=360] node apps/web/tests/readability-check.mjs [--report]
   --report prints every offending text instead of the first few per page.
   Needs the `playwright` package (preinstalled in Claude cloud sessions). */
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';

let chromium;
try {
  ({chromium} = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('readability-check: install playwright or run where it is available');
  process.exit(2);
}

const base = process.env.BASE_URL ?? 'http://localhost:3001';
const api = process.env.API_URL ?? 'http://localhost:3002/api/v1';
const report = process.argv.includes('--report');
const width = Number(process.env.WIDTH ?? 1280);
const MIN_ANY = 12;
const MIN_SENTENCE = 14;
const SENTENCE_WORDS = 5;

async function call(path, body, token) {
  const response = await fetch(api + path, {
    method: 'POST',
    headers: {'content-type': 'application/json', ...(token ? {authorization: `Bearer ${token}`} : {})},
    body: JSON.stringify(body),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(json)}`);
  return json.data;
}

const email = `readability-${randomUUID()}@example.test`;
const password = `Rd-${randomUUID()}`;
const {accessToken} = await call('/auth/register', {email, password, fullName: 'Readability Check'});
const site = await call('/sites', {siteName: 'Readability check site', address: 'Check street 1, Petah Tikva',
  latitude: 32.0787, longitude: 34.8969, timezone: 'Asia/Jerusalem'}, accessToken);
await call('/solar-systems', {siteId: site.id, systemSizeKw: 10, tilt: 20, azimuth: 180, panelWattage: 400,
  panelEfficiency: 20}, accessToken);
await call('/tariffs', {siteId: site.id, selfConsumptionRate: 0.62, exportRate: 0.48, currency: 'ILS',
  effectiveFrom: '2026-01-01T00:00:00.000Z'}, accessToken).catch(() => undefined);
const battery = await call('/batteries', {siteId: site.id, nominalCapacityKwh: 10, usableCapacityKwh: 9.5,
  stateOfHealthPercent: 96}, accessToken);

const pages = ['/dashboard', '/upgrades', '/batteries', `/batteries/${battery.id}`, '/opportunities', '/maintenance',
  '/savings', '/alerts', '/automation', '/settings'];

/** Runs in the page: every visible element's own text with its font size. */
function smallText({minAny, minSentence, sentenceWords}) {
  const found = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    if (!el || seen.has(el) || el.closest('script,style,noscript,[aria-hidden="true"],.sr-only')) continue;
    seen.add(el);
    const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
    if (!text || !/[A-Za-z]/.test(text)) continue;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    if (style.visibility === 'hidden' || style.display === 'none' || rect.width === 0 || rect.height === 0) continue;
    // Text in a closed <details> is not shown.
    if (el.closest('details:not([open]) > :not(summary)')) continue;
    const meta = Boolean(el.closest('[data-readability="meta"]'));
    const size = parseFloat(style.fontSize);
    const words = text.split(' ').length;
    if (size < minAny || (!meta && size < minSentence && words >= sentenceWords)) found.push({size, text: text.slice(0, 90)});
  }
  return found;
}

const browser = await chromium.launch();
const failures = [];
try {
  const page = await browser.newPage({viewport: {width, height: 900}});
  const check = async (route, label) => {
    await page.goto(base + route, {waitUntil: 'networkidle', timeout: 120_000});
    const found = await page.evaluate(smallText, {minAny: MIN_ANY, minSentence: MIN_SENTENCE, sentenceWords: SENTENCE_WORDS});
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    if (scrollWidth > width) failures.push(`${label}: page is ${scrollWidth}px wide at ${width}px`);
    console.log(`${label}: ${found.length === 0 ? 'ok' : `${found.length} too small`}${scrollWidth > width ? ', scrolls sideways' : ''}`);
    for (const item of report ? found : found.slice(0, 5)) {
      failures.push(`${label} ${item.size}px: ${item.text}`);
      console.log(`  ${item.size}px  ${item.text}`);
    }
    if (!report && found.length > 5) failures.push(`${label}: and ${found.length - 5} more`);
  };
  await check('/auth', '/auth (signed out)');
  await page.goto(`${base}/auth`, {waitUntil: 'networkidle'});
  await page.fill('#email', email);
  await page.fill('#password', password);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/(dashboard|onboarding)/, {timeout: 90_000, waitUntil: 'commit'});
  for (const route of pages) await check(route, route.startsWith('/batteries/') ? '/batteries/[id]' : route);
} finally {
  await browser.close();
}
if (failures.length > 0) {
  console.error(`readability-check: ${failures.length} problem(s)`);
  process.exit(1);
}
console.log('readability-check: ok');
