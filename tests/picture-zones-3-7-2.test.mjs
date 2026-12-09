// 3.7.2 (UX §7.32, §7.35; ARCHITECTURE §10 D53): a shared picture takes the zone colours the app shows too — with
// Colour-blind friendly on (<html data-zones="cb">), its power columns, zone bar and legend use the colour-blind fills
// of the theme shown.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PICTURE_COLORS, PICTURE_COLORS_LIGHT, pictureColors, pictureLayout, pictureModel }
  from '../js/ui/ride-picture-layout.js';
import { pictureColorsFor } from '../js/ui/ride-picture.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CSS = read('css/app.css');
const ACCENTS = ['sunset', 'ocean', 'violet', 'mint', 'lime', 'graphite'];

/** Custom properties of the first rule whose prelude is exactly `prelude` (comments dropped). */
function tokens(prelude) {
  const at = CSS.indexOf(`${prelude} {`);
  assert.ok(at >= 0, `no rule "${prelude}"`);
  const open = CSS.indexOf('{', at);
  const body = CSS.slice(open + 1, CSS.indexOf('\n}', open)).replace(/\/\*[\s\S]*?\*\//g, '');
  return new Map([...body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)].map((m) => [m[1], m[2].trim()]));
}
const CB = { dark: tokens('html[data-zones="cb"]'), light: tokens('html[data-theme="light"][data-zones="cb"]') };
const fills = (map) => ({ power: [1, 2, 3, 4, 5, 6, 7].map((i) => map.get(`--pz${i}`)),
  hr: [1, 2, 3, 4, 5].map((i) => map.get(`--hz${i}`)) });

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lin = (c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('3.7.2 pictureColors: zones "cb" swaps the power and heart-rate fills for the colour-blind ones of that theme', () => {
  for (const theme of ['dark', 'light']) {
    const want = fills(CB[theme]);
    for (const accent of ACCENTS) {
      const P = pictureColors({ theme, accent, zones: 'cb' });
      assert.deepEqual([[...P.power], [...P.hr]], [want.power, want.hr], `${theme} ${accent}`);
      const plain = pictureColors({ theme, accent });
      for (const k of Object.keys(plain).filter((key) => key !== 'power' && key !== 'hr')) {
        assert.equal(P[k], plain[k], `${theme} ${accent}: ${k} is the look's`);
      }
      assert.ok(Object.isFrozen(P) && Object.isFrozen(P.power) && Object.isFrozen(P.hr));
    }
  }
  assert.equal(pictureColors({ zones: 'standard' }), PICTURE_COLORS, 'standard: the plain palette');
  assert.equal(pictureColors({ theme: 'light', zones: 'stripes' }), PICTURE_COLORS_LIGHT, 'unknown → standard');
});

test('3.7.2 contrast: every colour-blind fill keeps 3:1 on the picture\'s card, in both themes (UX §7.32)', () => {
  for (const theme of ['dark', 'light']) {
    const P = pictureColors({ theme, zones: 'cb' });
    for (const [i, z] of P.power.entries()) {
      assert.ok(ratio(hex(z), hex(P.surface1)) >= 3, `${theme} zone ${i + 1}: ${ratio(hex(z), hex(P.surface1)).toFixed(2)}`);
    }
  }
});

test('3.7.2 pictureColorsFor: <html data-zones>, else the zone colours setting', () => {
  const doc = (dataset) => ({ documentElement: { dataset } });
  assert.deepEqual(pictureColorsFor(null, doc({ theme: 'light', zones: 'cb' })), pictureColors({ theme: 'light', zones: 'cb' }));
  assert.deepEqual(pictureColorsFor({ settings: { display: { zoneColors: 'cb' } } }, doc({ theme: 'dark' })),
    pictureColors({ zones: 'cb' }), 'no attribute yet: the setting');
  assert.equal(pictureColorsFor(null, doc({ theme: 'dark', zones: 'standard' })), PICTURE_COLORS);
});

/** A saved TEB6 ride as the recorder leaves it (as tests/ride-picture.test.mjs), with an hour of zoned power. */
const RIDE = {
  id: 'r1', startedAt: Date.UTC(2026, 11, 9, 17, 0), endedAt: Date.UTC(2026, 11, 9, 17, 47), name: 'Evening ride',
  source: 'bike', sources: { power: 'estimate', speed: 'cadence', kcal: 'power', hr: 'grips', level: 'manual' },
  goal: { type: 'free', value: null, zone: null }, achievements: [],
  summary: { movingSec: 1930, distanceM: 15420, avgPower: 171.4, avgHr: 142.2, hrCoverage: 0.62, kcal: 329.4, ftp: 200,
    powerZoneSecs: [100, 600, 800, 300, 100, 30, 0], hrZoneSecs: [60, 400, 500, 200, 40] },
};
const measure = (text, f) => Array.from(String(text)).length * f.size * (0.58 + (f.tracking ?? 0));

test('3.7.2 the ride picture: its zoned columns and legend come from the colour-blind fills when they\'re on', () => {
  const power = Array.from({ length: 1930 }, (_, i) => Math.round(165 + 70 * Math.sin(i / 90)));
  const model = pictureModel(RIDE, { power });
  assert.equal(model.chart?.kind, 'power');
  for (const theme of ['dark', 'light']) {
    const P = pictureColors({ theme, accent: 'ocean', zones: 'cb' });
    const { items } = pictureLayout(model, measure, P);
    const bars = items.filter((i) => i.kind === 'bar');
    assert.ok(bars.length > 10, 'columns drawn');
    assert.ok(bars.every((b) => P.power.includes(b.fill)), `${theme}: every column a colour-blind fill`);
    const plain = pictureColors({ theme, accent: 'ocean' });
    assert.ok(bars.some((b) => !plain.power.includes(b.fill)), `${theme}: not the standard fills`);
  }
});

test('3.7.2: the release, its line in three languages, the docs, the versions', () => {
  assert.deepEqual(RELEASES[0], { v: '3.7.2', day: '2026-12-09', lines: 1 });
  for (const d of [EN, FR, DE]) {
    assert.equal(typeof d['rel.r372.1'], 'string');
    assert.equal(d['rel.r372.2'], undefined);
  }
  assert.ok(FR['rel.r372.1'].includes('« Adapté au daltonisme »'), 'the option\'s own name');
  assert.ok(FR['rel.r372.1'].includes(FR['set.app.zoneColors.cb']) && DE['rel.r372.1'].includes(DE['set.app.zoneColors.cb'])
    && EN['rel.r372.1'].includes(EN['set.app.zoneColors.cb']));
  const ux = read('docs/UX_SPEC.md');
  assert.match(ux, /\n- \*\*3\.7\.2: and its zone colours\.\*\* /);
  assert.match(ux, /\n3\.7\.2: shared pictures \(§7\.32\) take these fills too while Colour-blind friendly is on/);
  assert.match(read('docs/ARCHITECTURE.md'), /3\.7\.2: the zone palette too — `zones: 'cb'`/);
  assert.match(read('js/app.js'), /export const APP_VERSION = '3\.7\.2';/);
  assert.match(read('sw.js'), /const VERSION = '3\.7\.2';/);
});
