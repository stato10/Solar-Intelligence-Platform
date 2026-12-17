/* Static guard for readable text (CI). The rendered check is
   tests/readability-check.mjs (running stack); this one catches the common
   regressions in source: arbitrary sizes under 12 px, and sentences
   (<p>, <li>, <figcaption>, <small>, <blockquote>) at text-xs. */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const files = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(tsx|ts)$/.test(entry.name)) files.push(full);
  }
};
walk(root);

const problems = [];
for (const file of files) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const where = `${path.relative(root, file)}:${i + 1}`;
    if (/text-\[(?:[0-9]|1[01])(?:\.\d+)?px\]/.test(line)) problems.push(`${where} text under 12px`);
    if (/<(p|li|figcaption|small|blockquote)\b[^>]*\btext-xs\b/.test(line)) problems.push(`${where} sentence at text-xs (use text-sm)`);
  });
}
if (problems.length > 0) {
  console.error(`text-size: ${problems.length} problem(s)\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(`text-size: ok (${files.length} files)`);
