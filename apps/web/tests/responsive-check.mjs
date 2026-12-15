/* Manual responsive check against a running web app (not in CI: needs the
   full stack and a browser). Fails when a page scrolls sideways at phone,
   tablet or desktop width, or when the dashboard's top band ends with a gap.
   Usage: BASE_URL=http://localhost:3001 node apps/web/tests/responsive-check.mjs
   Needs the `playwright` package (preinstalled in Claude cloud sessions). */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

let chromium;
try {
  // require() also honours NODE_PATH, e.g. a globally installed playwright.
  ({chromium} = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('responsive-check: install playwright or run where it is available');
  process.exit(2);
}

const base = process.env.BASE_URL ?? 'http://localhost:3001';
const pages = ['/', '/dashboard', '/alerts', '/maintenance', '/savings', '/opportunities',
  '/upgrades', '/automation', '/settings', '/onboarding', '/auth'];
const widths = [360, 390, 768, 820, 1024, 1280, 1440, 1920];
const failures = [];
const browser = await chromium.launch();
try {
  for (const width of widths) {
    const page = await browser.newPage({viewport: {width, height: 900}});
    for (const route of pages) {
      await page.goto(base + route, {waitUntil: 'networkidle', timeout: 90_000});
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      if (scrollWidth > width) failures.push(`${route} @${width}: page is ${scrollWidth}px wide`);
      if (route === '/dashboard' && width >= 1280) {
        // The content of the stream column and of the cockpit must end
        // within 24px of each other (grid columns themselves always match).
        const gap = await page.evaluate(() => {
          const lastBottom = (sel) => {
            const col = document.querySelector(sel);
            const last = col?.lastElementChild;
            return last ? last.getBoundingClientRect().bottom : null;
          };
          const left = lastBottom('[data-layout="stream"]');
          const right = lastBottom('[data-layout="cockpit"]');
          return left === null || right === null ? -1 : Math.abs(left - right);
        });
        if (gap < 0) failures.push(`/dashboard @${width}: top band columns not found`);
        if (gap > 24) failures.push(`/dashboard @${width}: top band columns differ by ${Math.round(gap)}px`);
      }
    }
    await page.close();
  }
} finally {
  await browser.close();
}
assert.deepEqual(failures, [], failures.join('\n'));
console.log(`responsive-check: ok (${pages.length} pages x ${widths.length} widths)`);
