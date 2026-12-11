// App 1.3.1 (ARCHITECTURE §11.1): Android's font size zooms the whole page in the app, text and layout together, like
// Chrome's page zoom, so the fitted ride numbers stay in their boxes (WebView's text zoom, which grows the text alone,
// stays at 100). The rule lives in android/…/PageZoom.kt, which Node cannot run: this test reads its constants, checks
// the documented examples against a model of its zoom(), and pins the wiring in MainActivity, the manifest and the APK's
// number (the newest app release's pin, moved here from sessions-release-3-14-0.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const KT = 'android/app/src/main/java/io/github/didierduval/momentum';

/** PageZoom.kt's `const val NAME = 1.5f` values. */
function constants() {
  const out = {};
  for (const m of read(`${KT}/PageZoom.kt`).matchAll(/const val (\w+) = ([\d.]+)f/g)) out[m[1]] = Number(m[2]);
  return out;
}

/** PageZoom.zoom and initialScalePercent as the Kotlin states them, on its constants. */
function model({ MIN_WIDTH_PX, MIN_HEIGHT_PX, MAX_SCALE }) {
  const zoom = (fontScale, w, h) => {
    const wanted = Number.isFinite(fontScale) ? Math.min(MAX_SCALE, Math.max(1, fontScale)) : 1;
    if (!(w > 0 && h > 0)) return 1;
    return Math.max(1, Math.min(wanted, w / MIN_WIDTH_PX, h / MIN_HEIGHT_PX));
  };
  const percent = (z, density) => (!(z > 1.005) || !(density > 0) ? 0 : Math.round(z * density * 100));
  return { zoom, percent };
}

test('1.3.1: the zoom rule, its limits and the documented examples', () => {
  const c = constants();
  assert.deepEqual(c, { MIN_WIDTH_PX: 320, MIN_HEIGHT_PX: 360, MAX_SCALE: 2 });
  const src = read(`${KT}/PageZoom.kt`);
  assert.match(src, /minOf\(wanted, widthDp \/ MIN_WIDTH_PX, heightDp \/ MIN_HEIGHT_PX\)\.coerceAtLeast\(1f\)/);
  assert.match(src, /fontScale\.coerceIn\(1f, MAX_SCALE\)/);
  assert.match(src, /Math\.round\(zoom \* density \* 100f\)/, 'setInitialScale counts physical pixels');
  const { zoom, percent } = model(c);
  // the rider's Pixel, upright (448 × 907 dp of page at a 150 % font, measured 11 Dec): 140 %, 320 CSS px wide;
  // their Chrome shows 133 %; turned: a little over 100 %
  assert.equal(zoom(1.5, 448, 907).toFixed(3), '1.400');
  assert.equal(zoom(2, 448, 907).toFixed(3), '1.400', '200 % stops at 320 CSS px wide');
  assert.equal(zoom(1.5, 425, 880).toFixed(3), '1.328', 'a narrower phone stops sooner');
  assert.equal(zoom(1.5, 880, 380).toFixed(3), '1.056', 'turned, it stops at 360 CSS px tall');
  assert.equal(zoom(1.3, 448, 907), 1.3, 'within the limits the zoom is the font size');
  assert.equal(zoom(2, 800, 1200), 2, 'a tablet takes 200 %');
  assert.equal(zoom(0.85, 448, 907), 1, 'a smaller font leaves 100 %, as Chrome shows it');
  assert.equal(zoom(1.5, 249, 140), 1, 'picture-in-picture (the Pixel\'s Floating numbers window): 100 %');
  assert.equal(zoom(1.5, 0, 0), 1, 'no area yet');
  assert.equal(zoom(Number.NaN, 448, 907), 1);
  assert.equal(percent(1, 2.625), 0, '100 %: the page\'s own scale, as before 1.3.1');
  assert.equal(percent(1.5, 2.625), 394);
  assert.equal(percent(1.4, 2.25), 315, 'the rider\'s Pixel (density 2.25): setInitialScale(315)');
  assert.equal(percent(1.3, 3), 390);
});

test('1.3.1: MainActivity zooms the page by the font size, at start and on every change, never by text zoom', () => {
  const main = read(`${KT}/MainActivity.kt`);
  assert.match(main, /^\s+textZoom = 100$/m, 'WebView\'s text zoom stays off');
  assert.match(main, /applyPageZoom\(\)[^\n]*\n\s+webView\.loadUrl\(startUrl\(intent\)\)/, 'zoomed before the first page');
  assert.match(main, /override fun onConfigurationChanged\(newConfig: Configuration\) \{[^}]*applyPageZoom\(\)/);
  assert.match(main, /PageZoom\.zoom\(fontScale, w, h\)/);
  assert.match(main, /webView\.setInitialScale\(percent\)/);
  assert.match(main, /getInsetsIgnoringVisibility\(\s*WindowInsets\.Type\.systemBars\(\) or WindowInsets\.Type\.displayCutout\(\)\)/,
    'the page\'s area: without the system bars, shown or hidden; the keyboard never counts');
  assert.doesNotMatch(main, /useWideViewPort|loadWithOverviewMode/, 'no wide viewport: WebView divides the layout width by the scale');
  const configChanges = read('android/app/src/main/AndroidManifest.xml').match(/android:configChanges="([^"]+)"/)[1].split('|');
  for (const change of ['fontScale', 'density', 'orientation', 'screenSize', 'smallestScreenSize']) {
    assert.ok(configChanges.includes(change), `${change}: the activity stays, so a live ride is never restarted`);
  }
  assert.match(read('index.html'), /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">/,
    'the page\'s width=device-width is what the zoom divides');
});

test('1.3.1: the APK\'s number and the docs', () => {
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 5\n\s+versionName = "1\.3\.1"/);
  const arch = read('docs/ARCHITECTURE.md');
  assert.ok(arch.includes('**Text size (app 1.3.1, `PageZoom.kt`).**'));
  assert.ok(arch.includes('`textZoom = 100`') && arch.includes('320 × 360 CSS px'));
  const row = arch.split('\n').find((line) => line.startsWith('| Text size |'));
  assert.ok(row?.includes('setInitialScale') && row.includes("Chrome's page zoom"), 'the §11.6 row');
  assert.ok(read('docs/UX_SPEC.md').includes('in the Android app (1.3.1) by Android\'s font size'));
  assert.ok(read('android/README.md').includes('(1.3.1) Android\'s font size zooms the whole page'));
});
