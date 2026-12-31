/* Static guard for text that disappears in light mode (CI). Pale text colors
   (white, slate-100..400, any color 200..400) are only readable on a dark
   background, so they need a `dark:` prefix. Allowed without it: the sidebar,
   which is dark in both schemes, and lines that set their own solid background.
   Also checks that the public demo opens the site that was recorded for it. */
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.join(web, 'src');
/** Dark in both schemes: `.surface-dark` chrome and the welcome tour. */
const ALWAYS_DARK = [
  'components/layout/app-shell.tsx', 'components/layout/SidebarUtilityZone.tsx',
  'components/layout/SystemStatusChip.tsx', 'components/layout/NavUrgencyBadge.tsx',
  'components/dashboard/OnboardingDialog.tsx',
];
const PALE = /(?<![\w:-])text-(?:white|slate-[1-4]00|(?:emerald|amber|rose|red|orange|indigo|violet|sky|blue)-[2-4]00)(?![\w-])/;
const SOLID = /(?<![\w:-])bg-(?:primary|destructive|(?:emerald|amber|rose|red|orange|indigo|slate|blue)-[4-9]00)(?![\w/])/;

const files = fs.readdirSync(root, {recursive: true}).map(String).map((f) => f.split(path.sep).join('/'))
  .filter((f) => f.endsWith('.tsx') && !ALWAYS_DARK.includes(f));
const problems = files.flatMap((file) =>
  fs.readFileSync(path.join(root, file), 'utf8').split('\n').flatMap((line, i) =>
    PALE.test(line) && !SOLID.test(line) ? [`${file}:${i + 1} ${line.trim().slice(0, 120)}`] : []));
if (problems.length > 0) {
  console.error(`light-mode: ${problems.length} pale text color(s) without dark:\n${problems.join('\n')}`);
  process.exit(1);
}

const recording = JSON.parse(fs.readFileSync(path.join(web, '../engine/demo/data/site.json'), 'utf8'));
const demoMode = fs.readFileSync(path.join(root, 'lib/demo/demo-mode.ts'), 'utf8');
assert.ok(demoMode.includes(`"${recording.responses['GET /sites'].data[0].id}"`), 'DEMO_SITE_ID is not the recorded site');
console.log(`light-mode: ok (${files.length} files)`);
