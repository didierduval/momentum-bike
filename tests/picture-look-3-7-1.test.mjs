// 3.7.1 (UX §7.32, §7.66; ARCHITECTURE §10 D53): a shared picture takes the look the app shows — the light or the dark
// tokens with the accent's stops, words and words on its gradient (pictureColors), read from <html data-theme> and
// data-accent at share time. PICTURE_COLORS stays the dark Sunset, the default.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PICTURE_COLORS, PICTURE_COLORS_LIGHT, isPicturePalette, pictureBackdrop, pictureColors, withPictureColors }
  from '../js/ui/ride-picture-layout.js';
import { listPictureLayout, standingsPictureModel } from '../js/ui/share-picture-layout.js';
import { pictureColorsFor } from '../js/ui/ride-picture.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CSS = read('css/app.css');
const ACCENTS = ['sunset', 'ocean', 'violet', 'mint', 'lime', 'graphite'];
const THEMES = ['dark', 'light'];

/** Custom properties of the first rule whose prelude is exactly `prelude` (comments dropped). */
function tokens(prelude) {
  const at = CSS.indexOf(`${prelude} {`);
  assert.ok(at >= 0, `no rule "${prelude}"`);
  const open = CSS.indexOf('{', at);
  const body = CSS.slice(open + 1, CSS.indexOf('\n}', open)).replace(/\/\*[\s\S]*?\*\//g, '');
  return new Map([...body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)].map((m) => [m[1], m[2].trim()]));
}
const DARK = tokens(':root');
const LIGHT = new Map([...DARK, ...tokens(':root[data-theme="light"]')]);
const trip = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

/** '#RRGGBB' or 'rgb(r g b / a)' → [r, g, b, a]. */
function colour(v) {
  const hex = /^#([0-9a-f]{6})$/i.exec(v);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).concat(1);
  const m = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+))?\s*\)$/.exec(v);
  assert.ok(m, `not a colour: ${v}`);
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
}
const over = (top, base) => top.slice(0, 3).map((c, i) => Math.round(c * top[3] + base[i] * (1 - top[3]))).concat(1);
const lin = (c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test('3.7.1 PICTURE_COLORS_LIGHT: the light theme\'s tokens of css/app.css (UX §2.1.1), the keys of PICTURE_COLORS', () => {
  const map = { bg: '--c-bg', surface1: '--c-surface-1', surface3: '--c-surface-3', line: '--c-line',
    text1: '--c-text-1', text2: '--c-text-2', onBrand: '--c-on-brand', brandA: '--c-brand-a', brandB: '--c-brand-b',
    brandText: '--c-brand-text', est: '--c-est', estSoft: '--c-est-soft' };
  for (const [key, token] of Object.entries(map)) assert.equal(PICTURE_COLORS_LIGHT[key], LIGHT.get(token), key);
  PICTURE_COLORS_LIGHT.power.forEach((c, i) => assert.equal(c, LIGHT.get(`--pz${i + 1}`), `power zone ${i + 1}`));
  PICTURE_COLORS_LIGHT.hr.forEach((c, i) => assert.equal(c, LIGHT.get(`--hz${i + 1}`), `heart-rate zone ${i + 1}`));
  assert.equal(PICTURE_COLORS_LIGHT.glowB, `rgb(${trip(PICTURE_COLORS_LIGHT.brandB)} / .12)`);
  assert.equal(PICTURE_COLORS_LIGHT.glowA, `rgb(${trip(PICTURE_COLORS_LIGHT.brandA)} / .08)`);
  assert.equal(PICTURE_COLORS_LIGHT.neutral, `rgb(${trip(PICTURE_COLORS_LIGHT.text2)} / .7)`);
  assert.deepEqual(Object.keys(PICTURE_COLORS_LIGHT), Object.keys(PICTURE_COLORS), 'the same keys, in the same order');
  assert.ok(Object.isFrozen(PICTURE_COLORS_LIGHT) && Object.isFrozen(PICTURE_COLORS_LIGHT.power));
});

test('3.7.1 pictureColors: the theme\'s tokens with the accent\'s stops, words and words on the gradient (css 1d)', () => {
  assert.equal(pictureColors(), PICTURE_COLORS);
  assert.equal(pictureColors({ theme: 'dark', accent: 'sunset' }), PICTURE_COLORS, 'the dark Sunset is the default');
  assert.equal(pictureColors({ theme: 'light', accent: 'sunset' }), PICTURE_COLORS_LIGHT);
  assert.equal(pictureColors({ theme: 'sepia', accent: 'pink' }), PICTURE_COLORS, 'unknown → dark Sunset');
  assert.equal(pictureColors({ theme: 'light', accent: 'toString' }), PICTURE_COLORS_LIGHT);
  for (const accent of ACCENTS.slice(1)) {
    for (const theme of THEMES) {
      const P = pictureColors({ theme, accent });
      const own = tokens(theme === 'light' ? `:root[data-theme="light"][data-accent="${accent}"]` : `:root[data-accent="${accent}"]`);
      assert.deepEqual([P.brandA, P.brandB, P.brandText, P.onBrand],
        ['--c-brand-a', '--c-brand-b', '--c-brand-text', '--c-on-brand'].map((k) => own.get(k)), `${theme} ${accent}`);
      const base = theme === 'light' ? PICTURE_COLORS_LIGHT : PICTURE_COLORS;
      for (const k of ['bg', 'surface1', 'surface3', 'line', 'text1', 'text2', 'est', 'estSoft', 'neutral', 'power', 'hr']) {
        assert.equal(P[k], base[k], `${theme} ${accent}: ${k} is the theme's`);
      }
      assert.equal(P.glowB, `rgb(${trip(P.brandB)} / ${theme === 'light' ? '.12' : '.16'})`);
      assert.equal(P.glowA, `rgb(${trip(P.brandA)} / ${theme === 'light' ? '.08' : '.10'})`);
      assert.ok(Object.isFrozen(P) && isPicturePalette(P));
    }
  }
  assert.equal(isPicturePalette({ bg: '#000' }), false);
  assert.equal(isPicturePalette(null), false);
});

test('3.7.1 contrast: every text ≥ 4.5:1 and every chart mark ≥ 3:1, in each of the twelve looks (UX §7.32)', () => {
  for (const theme of THEMES) {
    for (const accent of ACCENTS) {
      const C = pictureColors({ theme, accent });
      const P = Object.fromEntries(Object.entries(C).filter(([, v]) => typeof v === 'string')
        .map(([k, v]) => [k, colour(v)]));
      const [BG, S1] = [P.bg, P.surface1];
      const washes = [over(P.glowB, BG), over(P.glowA, BG)];
      const mid = P.brandA.slice(0, 3).map((c, i) => Math.round((c + P.brandB[i]) / 2)).concat(1);
      const pairs = [
        ['text-1', P.text1, [BG, S1, ...washes]], ['text-2', P.text2, [BG, S1, ...washes]],
        ['the date (brand text)', P.brandText, [BG, washes[0]]], ['words on the gradient', P.onBrand, [P.brandA, mid, P.brandB]],
        ['text-2 on the demo mark', P.text2, [P.surface3]], ['est on est-soft', P.est, [over(P.estSoft, S1)]],
      ];
      for (const [label, fg, bgs] of pairs) {
        for (const bg of bgs) assert.ok(ratio(fg, bg) >= 4.5, `${theme} ${accent} ${label}: ${ratio(fg, bg).toFixed(2)}`);
      }
      for (const [i, z] of C.power.map(colour).entries()) {
        assert.ok(ratio(z, S1) >= 3, `${theme} ${accent}: zone ${i + 1} ${ratio(z, S1).toFixed(2)}`);
      }
      assert.ok(ratio(over(P.neutral, S1), S1) >= 3, `${theme} ${accent}: columns without zones`);
    }
  }
});

const measure = (text, f) => Array.from(String(text)).length * f.size * 0.56;
const STANDINGS = standingsPictureModel({ name: 'Plank week', dates: '1–7 Dec', line: 'Workouts · Race',
  rows: [{ rank: 1, name: 'Sam', sub: 'today', value: '3 workouts' }, { rank: 2, name: 'Didi', sub: 'yesterday',
    value: '2 workouts' }] });

test('3.7.1 layouts: every colour comes from the palette given, and the dark Sunset comes back afterwards', () => {
  for (const look of [{ theme: 'light', accent: 'ocean' }, { theme: 'dark', accent: 'lime' }, { theme: 'light' }]) {
    const P = pictureColors(look);
    const allowed = new Set(Object.values(P).flat());
    const { items } = listPictureLayout(STANDINGS, measure, P);
    for (const it of items) {
      for (const c of [it.fill, it.stroke, it.color]) if (c) assert.ok(allowed.has(c), `${JSON.stringify(look)}: ${c}`);
    }
    assert.equal(items[0].fill, P.bg, 'the background');
    assert.ok(items.some((i) => i.kind === 'glow' && i.color === P.glowB), 'the wash');
    assert.ok(items.some((i) => i.kind === 'text' && i.color === P.brandText), 'the overline in the accent');
  }
  assert.equal(listPictureLayout(STANDINGS, measure).items[0].fill, PICTURE_COLORS.bg, 'no palette: the dark Sunset');
  assert.throws(() => withPictureColors(PICTURE_COLORS_LIGHT, () => { throw new Error('boom'); }), /boom/);
  const items = [];
  pictureBackdrop(items);
  assert.equal(items[0].fill, PICTURE_COLORS.bg, 'the default is back, even after a throw');
  const mint = pictureColors({ theme: 'light', accent: 'mint' });
  const inMint = [];
  assert.equal(withPictureColors(mint, (P) => { pictureBackdrop(inMint); return P; }), mint);
  assert.deepEqual(inMint.map((i) => i.fill ?? i.color), [mint.bg, mint.glowB, mint.glowA]);
  assert.match(read('js/ui/ride-picture-layout.js'), /export function pictureLayout\(model, measure, colors = PICTURE_COLORS\) \{\n {2}return withPictureColors\(colors, \(\) => rideLayout\(model, measure\)\);\n\}/);
});

test('3.7.1 pictureColorsFor: the look the app shows — <html data-theme> and data-accent, else the setting', () => {
  const doc = (dataset) => ({ documentElement: { dataset } });
  assert.equal(pictureColorsFor(null, doc({ theme: 'light' })), PICTURE_COLORS_LIGHT);
  assert.deepEqual(pictureColorsFor(null, doc({ theme: 'light', accent: 'mint' })), pictureColors({ theme: 'light', accent: 'mint' }));
  assert.deepEqual(pictureColorsFor({ settings: { display: { accent: 'violet' } } }, doc({ theme: 'dark' })),
    pictureColors({ accent: 'violet' }), 'no attribute yet: the setting');
  assert.equal(pictureColorsFor(null, doc({})), PICTURE_COLORS);
  assert.equal(pictureColorsFor(null, null), PICTURE_COLORS);
});

test('3.7.1 wiring: both ways a picture is made pass the look; the renderer draws the gradient and the logo in it', () => {
  const rp = read('js/ui/ride-picture.js');
  assert.match(rp, /renderPicture\(model, doc, layout, pictureColorsFor\(ctx, doc\)\)/);
  assert.match(rp, /const \{ items \} = layout\(model, measure, P\);\n {2}for \(const item of items\) drawItem\(g, item, family, doc, P\);/);
  assert.match(rp, /sunset\(g, item\.x, item\.y, item\.w, item\.h, P\)/);
  assert.match(rp, /drawLogo\(g, item\.x, item\.y, item\.size, P\);/);
  assert.match(read('js/ui/share.js'), /renderPicture\(model, globalThis\.document, layout \?\? listPictureLayout,\n\s+pictureColorsFor\(ctx\)\)\);/);
});

test('3.7.1: the release, its line in three languages, the docs, the versions', () => {
  assert.deepEqual(RELEASES[0], { v: '3.7.1', day: '2026-12-09', lines: 1 });
  for (const d of [EN, FR, DE]) {
    assert.equal(typeof d['rel.r371.1'], 'string');
    assert.equal(d['rel.r371.2'], undefined);
  }
  assert.match(FR['rel.r371.1'], /prennent maintenant ton apparence : thème clair ou sombre, et ta couleur d’accent\.$/);
  const ux = read('docs/UX_SPEC.md');
  assert.match(ux, /\n- \*\*3\.7\.1: the look the app shows\.\*\* /);
  assert.match(ux, /\n- \*\*One look: the dark theme \(1\.4–3\.7\.0\)\.\*\* /);
  assert.match(read('docs/ARCHITECTURE.md'), /3\.7\.1: the share pictures follow both —/);
  assert.match(read('js/app.js'), /export const APP_VERSION = '3\.7\.1';/);
  assert.match(read('sw.js'), /const VERSION = '3\.7\.1';/);
});
