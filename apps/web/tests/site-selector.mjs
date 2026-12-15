/* Site selector: active-site choice, reload after sign-in, and the Settings
   form key that remounts the forms on a site switch (TECH_DEBT X24, X27). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (file) => {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const code = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText;
  const exports = {};
  vm.runInNewContext(code, {exports});
  return exports;
};
const {resolveActiveSiteId, needsSiteReload, settingsFormKey} = load('src/lib/sites/active-site.ts');

// Active site from the cookie, repaired when missing or not the user's.
assert.deepEqual({...resolveActiveSiteId(['a', 'b'], 'b')}, {siteId: 'b', repaired: false});
assert.deepEqual({...resolveActiveSiteId(['a', 'b'], null)}, {siteId: 'a', repaired: true});
assert.deepEqual({...resolveActiveSiteId(['a', 'b'], 'foreign')}, {siteId: 'a', repaired: true});
assert.deepEqual({...resolveActiveSiteId([], null)}, {siteId: null, repaired: false});

// The shell stays mounted from the sign-in page into the app: a list loaded
// without a session must be loaded again once there is one, and dropped on
// sign-out. Same session → no reload on every navigation.
assert.equal(needsSiteReload(null, false), true, 'first load');
assert.equal(needsSiteReload(false, true), true, 'signed in after the shell mounted');
assert.equal(needsSiteReload(true, false), true, 'signed out');
assert.equal(needsSiteReload(true, true), false, 'same session');
assert.equal(needsSiteReload(false, false), false, 'still signed out');

// Settings forms remount per site.
assert.notEqual(settingsFormKey('site-a'), settingsFormKey('site-b'));
assert.equal(settingsFormKey('site-a'), settingsFormKey('site-a'));
assert.equal(settingsFormKey(null), settingsFormKey(undefined));
assert.notEqual(settingsFormKey(null), settingsFormKey('site-a'));

// The Settings page must actually key the shell by site.
const settingsPage = fs.readFileSync(path.join(root, 'src/app/settings/page.tsx'), 'utf8');
assert.match(settingsPage, /<SettingsShell\s+key=\{settingsFormKey\(initial\.ids\.siteId\)\}/,
  'SettingsShell is keyed by the active site');

console.log('site-selector: ok');
