// 4.17.0, the workshop: tools/look (does every screen fit) and tools/release (is the published version good). What they do
// needs Chrome and the site; here: that they know every page, tell nobody's secrets and are no part of the app.
// Run: node --test tests/b-tools-4-17-0.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ROUTES, parseRoute } from '../js/app.js';
import { PAGE_KEYS } from '../js/ui/settings-map.js';
import { EXCEPTIONS } from '../tools/look/exceptions.mjs';
import { measure } from '../tools/look/measure.mjs';
import { PAGES, SHEETS } from '../tools/look/pages.mjs';
import { SITE, published, shown, shownAll } from '../tools/release/site.mjs';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const FILES = ['look', 'release'].flatMap((dir) => readdirSync(new URL(`../tools/${dir}/`, import.meta.url)).map((f) => `tools/${dir}/${f}`));

/** Routes that check.mjs does not open as a page, and why. */
const NOT_A_PAGE = {
  history: 'the page Progress, opened as #/progress', summary: 'the page of a ride just finished: the same view as detail',
  train: 'the workout player, opened by its own part', challenge: 'needs a friend\'s challenge', combo: 'needs a session of one\'s own',
};

test('tools/look opens every page of the app and every page of Settings', () => {
  const opened = new Set(Object.values(PAGES).map((hash) => parseRoute(hash).route));
  const missing = ROUTES.filter((r) => !opened.has(r) && !NOT_A_PAGE[r]);
  assert.deepEqual(missing, [], 'add these to tools/look/pages.mjs');
  assert.equal(Object.values(PAGES).some((hash) => parseRoute(hash).unknown), false, 'an address the app does not know');
  for (const key of PAGE_KEYS) assert.ok(Object.values(PAGES).includes(`#/settings?section=${key}`), `Settings › ${key}`);
});

test('its sheets go by data-fk, so they open in every language; an exception has its reason', () => {
  for (const [name, [hash, ...taps]] of Object.entries(SHEETS)) {
    assert.equal(parseRoute(hash).unknown ?? false, false, name);
    assert.ok(taps.length && taps.every((x) => /^\[data-fk="[^"]+"\]$/.test(x)), name);
  }
  for (const x of EXCEPTIONS) assert.ok(x.sel && x.kinds.length && x.why.length > 20, x.sel);
  assert.ok(EXCEPTIONS.length <= 5, 'a short list: better cure the fault');
  assert.doesNotThrow(() => new Function(`return (${measure})`), 'measure() goes to the page as text');
});

test('tools/release: the version and the files of a commit, many files read at once', () => {
  const { version, files } = published('HEAD');
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.ok(files.length > 300 && files.includes('index.html') && files.includes('js/app.js'));
  const some = ['sw.js', 'index.html', 'assets/icons/icon-192.png'];
  const all = shownAll('HEAD', some);
  for (const f of some) assert.ok(all.get(f).equals(shown('HEAD', f)), f);
  assert.throws(() => shownAll('HEAD', ['no-such-file.js']), /no-such-file/);
});

test('the site\'s address stands in one file, nothing private anywhere, nothing of it in the app', () => {
  assert.ok(FILES.length >= 14);
  const { hostname } = new URL(SITE.startsWith('https:') ? SITE : 'https://example.github.io/');
  for (const f of FILES) {
    const text = read(f);
    if (f !== 'tools/release/site.mjs') assert.ok(!text.includes(hostname), `${f}: the address comes from site.mjs`);
    assert.doesNotMatch(text, /[\\/]Users[\\/]|[\\/]home[\\/]|AppData|scratchpad/, `${f}: a path of somebody's computer`);
    assert.doesNotMatch(text, /[\w.+-]+@[\w-]+\.\w+|\b[A-Z0-9]{20,}\b/, `${f}: an address or a key`);
    assert.doesNotMatch(text, /\r/, `${f}: LF`);
    for (const [, from] of text.matchAll(/^import [^'\n]*'([^']+)'/gm)) assert.match(from, /^(node:|\.)/, `${f}: no package`);
  }
  assert.doesNotMatch(read('sw.js'), /'\.\/tools\//, 'the offline copy holds the app only');
});
