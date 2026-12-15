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
const {resolveActiveSiteId, needsSiteReload, sessionKey, settingsFormKey} = load('src/lib/sites/active-site.ts');

// Active site from the cookie, repaired when missing or not the user's.
assert.deepEqual({...resolveActiveSiteId(['a', 'b'], 'b')}, {siteId: 'b', repaired: false});
assert.deepEqual({...resolveActiveSiteId(['a', 'b'], null)}, {siteId: 'a', repaired: true});
assert.deepEqual({...resolveActiveSiteId(['a', 'b'], 'foreign')}, {siteId: 'a', repaired: true});
assert.deepEqual({...resolveActiveSiteId([], null)}, {siteId: null, repaired: false});

// Session identity: signed out, or the signed-in user from the stored profile.
assert.equal(sessionKey(false, '{"id":"u1"}'), 'signed-out');
assert.equal(sessionKey(true, '{"id":"u1","email":"a@b.c"}'), 'user:u1');
assert.equal(sessionKey(true, null), 'signed-in');
assert.equal(sessionKey(true, 'not json'), 'signed-in');
assert.equal(sessionKey(true, '{"id":42}'), 'signed-in');

// The shell stays mounted from the sign-in page through onboarding into the
// app, so the list is re-checked on every navigation.
const list = (loadedFor, siteIds = []) => ({loadedFor, siteIds});
assert.equal(needsSiteReload(list(null), 'signed-out', null), true, 'first load');
assert.equal(needsSiteReload(list('signed-out'), 'user:u1', null), true, 'signed in after the shell mounted');
assert.equal(needsSiteReload(list('user:u1', ['a']), 'signed-out', 'a'), true, 'signed out');
assert.equal(needsSiteReload(list('user:u1', ['a']), 'user:u2', null), true, 'another account signed in');
assert.equal(needsSiteReload(list('user:u1', []), 'user:u1', null), true, 'no sites yet (onboarding)');
assert.equal(needsSiteReload(list('user:u1', ['a']), 'user:u1', 'b'), true, 'cookie names a site added since');
assert.equal(needsSiteReload(list('user:u1', ['a', 'b']), 'user:u1', 'b'), false, 'same user, list current');
assert.equal(needsSiteReload(list('user:u1', ['a']), 'user:u1', null), false, 'no cookie yet');
assert.equal(needsSiteReload(list('signed-out'), 'signed-out', 'a'), false, 'still signed out');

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
