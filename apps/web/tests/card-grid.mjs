/* Card grids fill every row: column classes by card count, plus the CSS rules
   that stop a grid item or fieldset from widening the page on a phone. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'src/lib/layout/card-grid.ts'), 'utf8');
const code = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText;
const exports = {};
vm.runInNewContext(code, {exports});
const {cardGridColumns} = exports;

/** Columns per breakpoint and whether the last card spans the row there. */
function rowsAreFull(count, classes) {
  const at = (bp, fallback) => {
    const m = classes.match(new RegExp(`(?:^|\\s)${bp}:grid-cols-(\\d)`));
    return m ? Number(m[1]) : fallback;
  };
  const md = at('md', 1);
  const xl = at('xl', md);
  const xxl = at('2xl', xl);
  const spansAt = (bp) => classes.includes(`${bp}:[&>*:last-child`) && !classes.includes(`${bp}:[&>*:last-child]:col-span-1`) && !classes.includes(`${bp}:[&>*:last-child:nth-child(odd)]:col-span-1`);
  const spanMd = spansAt('md');
  const spanXl = spanMd && !classes.includes('xl:[&>*:last-child]:col-span-1') && !classes.includes('xl:[&>*:last-child:nth-child(odd)]:col-span-1');
  const full = (cols, span) => cols === 1 || count % cols === 0 || (span && cols === 2 && count % 2 === 1);
  return full(md, spanMd) && full(xl, xl === md ? spanMd : spanXl) && full(xxl, xxl === xl ? (xl === md ? spanMd : spanXl) : false);
}

for (let n = 1; n <= 9; n += 1) {
  assert.ok(rowsAreFull(n, cardGridColumns(n)), `${n} cards leave a gap: ${cardGridColumns(n)}`);
}
assert.equal(cardGridColumns(1), '', 'one card stays one column');
assert.match(cardGridColumns(4), /2xl:grid-cols-4/, 'four cards use one row on wide screens');
assert.match(cardGridColumns(3), /xl:grid-cols-3/, 'three cards use one row on wide screens');

const css = fs.readFileSync(path.join(root, 'src/app/globals.css'), 'utf8');
assert.match(css, /@layer base\s*{[^}]*fieldset\s*{\s*min-width:\s*0;/, 'fieldset min-content width is reset');
assert.match(css, /\.grid > \*\s*{\s*min-width:\s*0;/, 'grid items can shrink below their content');
assert.match(css, /\.fill-row > \*\s*{\s*flex:\s*1 1 var\(--fill-row-min/, 'fill-row cards share each row');
assert.match(css, /\.fill-grid > \[data-estimated\] > :last-child\s*{\s*flex:\s*1 1 auto;/, 'estimated cards stretch to the row height');

const shell = fs.readFileSync(path.join(root, 'src/components/layout/app-shell.tsx'), 'utf8');
assert.match(shell, /<main className="[^"]*\bmin-w-0\b/, 'app shell main can shrink to the viewport');
console.log('card-grid: ok');
