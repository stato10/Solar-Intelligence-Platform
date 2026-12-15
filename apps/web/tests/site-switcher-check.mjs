/* Manual site-switcher check against a running stack (not in CI: needs the
   API, engine, web app and a browser). Creates a throwaway owner with two
   sites of different sizes, then checks in a real browser that:
   - the selector shows right after signing in, without a reload;
   - the list closes on Escape and on a click outside it;
   - switching shows a loading state and then the new site;
   - Settings shows the new site's values after a switch.
   Usage: BASE_URL=http://localhost:3001 API_URL=http://localhost:3002/api/v1 \
          node apps/web/tests/site-switcher-check.mjs
   Needs the `playwright` package (preinstalled in Claude cloud sessions). */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';

let chromium;
try {
  ({chromium} = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('site-switcher-check: install playwright or run where it is available');
  process.exit(2);
}

const base = process.env.BASE_URL ?? 'http://localhost:3001';
const api = process.env.API_URL ?? 'http://localhost:3002/api/v1';
const email = `switcher-${randomUUID()}@example.test`;
const password = `Sw-${randomUUID()}`;

async function call(path, body, token) {
  const response = await fetch(api + path, {
    method: 'POST',
    headers: {'content-type': 'application/json', ...(token ? {authorization: `Bearer ${token}`} : {})},
    body: JSON.stringify(body),
  });
  const json = await response.json();
  assert.ok(response.ok, `${path}: ${response.status} ${JSON.stringify(json)}`);
  return json.data;
}

const {accessToken} = await call('/auth/register', {email, password, fullName: 'Switcher Check'});
const sites = [];
for (const [siteName, systemSizeKw] of [['Alpha check site', 4.2], ['Beta check site', 13.7]]) {
  const site = await call('/sites', {siteName, address: `${siteName} street`, latitude: 32.08,
    longitude: 34.89, timezone: 'Asia/Jerusalem'}, accessToken);
  await call('/solar-systems', {siteId: site.id, systemSizeKw, tilt: 20, azimuth: 180,
    panelWattage: 400, panelEfficiency: 20}, accessToken);
  sites.push({...site, systemSizeKw});
}

// A second account that signs in with no site yet (as after registering).
const second = {email: `switcher-${randomUUID()}@example.test`, password: `Sw-${randomUUID()}`};
const secondToken = (await call('/auth/register', {...second, fullName: 'Switcher Second'})).accessToken;

async function signIn(page, account) {
  await page.goto(`${base}/auth`, {waitUntil: 'networkidle'});
  await page.fill('#email', account.email);
  await page.fill('#password', account.password);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/(dashboard|onboarding)/, {timeout: 60_000, waitUntil: 'commit'});
}

const browser = await chromium.launch();
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
try {
  const page = await browser.newPage({viewport: {width: 1280, height: 900}});
  await signIn(page, {email, password});

  // 1. Selector visible after sign-in without a reload.
  const trigger = page.locator('button[aria-label^="Active site:"]');
  const appeared = await trigger.waitFor({timeout: 15_000}).then(() => true, () => false);
  check(appeared, 'selector did not appear after sign-in without a reload');
  if (!appeared) await page.reload({waitUntil: 'networkidle'});

  await page.goto(`${base}/settings`, {waitUntil: 'networkidle'});
  const sizeOf = () => page.locator('#sys-size').inputValue();
  const before = await sizeOf();
  const activeName = await trigger.getAttribute('aria-label');
  const other = sites.find((s) => !activeName.includes(s.siteName));
  const current = sites.find((s) => activeName.includes(s.siteName));
  check(Number(before) === current.systemSizeKw, `settings shows ${before}, expected ${current.systemSizeKw}`);

  // 2. Escape and outside click close the list.
  const list = page.locator('[role="listbox"][aria-label="Choose site"]');
  await trigger.click();
  await list.waitFor();
  await page.keyboard.press('Escape');
  const closedByEscape = await list.isHidden();
  check(closedByEscape, 'list stays open after Escape');
  if (!closedByEscape) await page.reload({waitUntil: 'networkidle'});
  await trigger.click();
  await list.waitFor();
  await page.locator('h1').first().click(); // page title: not interactive
  const closedByOutsideClick = await list.isHidden();
  check(closedByOutsideClick, 'list stays open after a click outside');
  if (!closedByOutsideClick) await page.reload({waitUntil: 'networkidle'});

  // 3. Switch: loading state, then the new site's values in Settings.
  await trigger.click();
  await list.getByRole('option', {name: new RegExp(other.siteName)}).click();
  const loading = await page.locator('[data-testid="site-switching"]').waitFor({timeout: 5_000})
    .then(() => true, () => false);
  check(loading, 'no loading state while switching');
  await page.locator('[data-testid="site-switching"]').waitFor({state: 'detached', timeout: 60_000});
  const after = await sizeOf();
  check(Number(after) === other.systemSizeKw,
    `settings still shows ${after} after switching (expected ${other.systemSizeKw})`);
  check((await trigger.getAttribute('aria-label')).includes(other.siteName), 'selector label did not change');

  // 4. Another account signs in without signing out: none of the first
  // account's sites may stay in the selector.
  await signIn(page, second);
  await page.waitForLoadState('networkidle');
  check(await trigger.count() === 0, "the first account's sites still show after another account signed in");

  // 5. A site added while signed in shows up on the next navigation.
  const added = await call('/sites', {siteName: 'Gamma check site', address: 'Gamma street',
    latitude: 32.08, longitude: 34.89, timezone: 'Asia/Jerusalem'}, secondToken);
  await page.getByRole('link', {name: 'Savings'}).first().click();
  const shown = await page.locator(`button[aria-label^="Active site: ${added.siteName}"]`)
    .waitFor({timeout: 15_000}).then(() => true, () => false);
  check(shown, 'a site added while signed in does not appear without a reload');
} finally {
  await browser.close();
}
assert.deepEqual(failures, [], failures.join('\n'));
console.log('site-switcher-check: ok');
