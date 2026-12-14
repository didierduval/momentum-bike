// 4.9.1 (ARCHITECTURE §10 D73, UX §3.4): the Android app keeps the page clear of the phone's status bar, camera and gesture
// bar by itself, and newer WebViews tell the page about them as well. Both at once left an empty band above and below every
// page. What must stay so: one place in the styles names the strips, it is 0 inside the app, the page knows before its first
// paint, and the app hands on as zero what it has taken. Also the newest release's pins (RELEASES[0], APP_VERSION, sw.js
// VERSION, the APK's number). Run: node --test tests/app-strips-4-9-1.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

import { STRINGS as DE } from '../js/i18n/de.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { RELEASES } from '../js/ui/release-log.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SIDES = ['top', 'right', 'bottom', 'left'];
const CSS = read('css/app.css');
/** the declarations of the first rule with exactly this selector, without comments */
const rule = (selector) => {
  const at = CSS.indexOf(`\n${selector} {`);
  assert.ok(at >= 0, selector);
  return CSS.slice(at, CSS.indexOf('}', at)).replace(/\/\*[\s\S]*?\*\//g, '');
};

test('the strips have one name each: no stylesheet, page or script reads env() but the four lines of css/app.css', () => {
  const root = rule(':root');
  for (const side of SIDES) assert.ok(root.includes(`--safe-${side}: env(safe-area-inset-${side}, 0px);`), side);
  const files = readdirSync(new URL('../css/', import.meta.url)).filter((f) => f.endsWith('.css')).map((f) => `css/${f}`);
  assert.ok(files.length >= 8);
  let used = 0;
  for (const f of [...files, 'index.html']) {
    const code = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
    const here = [...code.matchAll(/env\([^)]*\)/g)].map((m) => m[0]);
    assert.deepEqual(here, f === 'css/app.css' ? SIDES.map((s) => `env(safe-area-inset-${s}, 0px)`) : [], f);
    for (const m of code.matchAll(/var\(--safe-([a-z]+)\)/g)) {
      assert.ok(SIDES.includes(m[1]), `${f}: --safe-${m[1]}`);
      used += 1;
    }
  }
  assert.ok(used > 90, 'and the pages do keep clear of them in a browser');
});

test('inside the Android app all four are 0, and that rule comes after the one it replaces', () => {
  const shell = rule(':root[data-shell="android"]');
  for (const side of SIDES) assert.ok(shell.includes(`--safe-${side}: 0px;`), side);
  assert.ok(CSS.indexOf(':root[data-shell="android"]') > CSS.indexOf('--safe-top: env('));
  const uses = readdirSync(new URL('../css/', import.meta.url)).filter((f) => f.endsWith('.css'))
    .flatMap((f) => [...read(`css/${f}`).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/data-shell/g)].map(() => f));
  assert.deepEqual(uses, ['app.css'], 'the app looks like the browser in everything else');
});

test('index.html says so before the first paint: in the app, never in a browser', () => {
  const html = read('index.html');
  const boot = html.match(/<script id="theme-boot">([\s\S]*?)<\/script>/)[1];
  assert.ok(html.indexOf('id="theme-boot"') < html.indexOf('css/app.css"'), 'before the stylesheet');
  const run = (native) => {
    const attrs = {};
    const page = {
      document: { documentElement: { setAttribute: (k, v) => { attrs[k] = String(v); } }, querySelector: () => null },
      navigator: { language: 'en', languages: ['en'] },
      localStorage: { getItem: () => null },
      matchMedia: () => ({ matches: false }),
    };
    page.window = page;
    if (native) page.MomentumNative = { postMessage() {} };
    vm.runInNewContext(boot, page);
    return attrs;
  };
  assert.deepEqual(run(true), { 'data-shell': 'android', 'data-theme': 'dark' });
  assert.deepEqual(run(false), { 'data-theme': 'dark' });
});

test('the app pads for the bars, the camera and the keyboard, and hands them on as zero, not consumed', () => {
  const kt = read('android/app/src/main/java/io/github/didierduval/momentum/MainActivity.kt');
  const at = kt.indexOf('root.setOnApplyWindowInsetsListener');
  const body = kt.slice(at, kt.indexOf('setBars(barColor)', at));
  assert.match(body, /v\.setPadding\(bars\.left, bars\.top, bars\.right, maxOf\(bars\.bottom, ime\.bottom\)\)/);
  assert.match(body, /WindowInsets\.Builder\(insets\)\s+\.setInsets\(WindowInsets\.Type\.systemBars\(\) or WindowInsets\.Type\.displayCutout\(\) or WindowInsets\.Type\.ime\(\), Insets\.NONE\)\s+\.setDisplayCutout\(null\)\s+\.build\(\)/);
  assert.match(body, /insets\.replaceSystemWindowInsets\(0, 0, 0, 0\)/, 'Android 8 to 10');
  assert.doesNotMatch(body, /CONSUMED|consume/i);
  assert.doesNotMatch(body, /^\s+insets$/m, 'never on unchanged');
});

test('4.9.1, the newest release: its line, and the numbers; the Android app stays 1.7.0', () => {
  assert.deepEqual(RELEASES[0], { v: '4.9.1', day: '2026-12-14', lines: 1 });
  assert.match(read('js/app.js'), /APP_VERSION = '4\.9\.1'/);
  assert.match(read('sw.js'), /const VERSION = '4\.9\.1'/);
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 9\n\s+versionName = "1\.7\.0"/);
  for (const D of [EN, FR, DE]) {
    assert.match(D['rel.r491.1'], /Android/, 'a browser never had the bands');
    assert.equal(D['rel.r491.2'], undefined);
  }
  const row = `| \`rel.r491.1\` | ${[EN, FR, DE].map((D) => D['rel.r491.1']).join(' | ')} |`;
  assert.ok(read('docs/UX_SPEC.md').includes(`\n${row}\n`), 'UX §9.74 word for word');
});
