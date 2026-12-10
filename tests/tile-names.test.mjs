// 3.14 (UX_SPEC §7.55): a tile that averages names what it shows so it reads right on its own — Speed · Avg speed
// 30 s · Lap avg speed · Last lap avg speed · Avg speed, never "Avg speed (Now)" — and a tap shows the new name big
// over the tile for a moment. The names (js/ride/tile-modes.js modeNameKey, EN / FR / DE), the live view's use of them
// and the flash's CSS. Run: node --test tests/tile-names.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TILE_MODES, homeMode, modeNameKey, tileFamily } from '../js/ride/tile-modes.js';
import { LIVE_RULES } from '../js/ui/views/ride-live.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const FAMILIES = ['power', 'hr', 'cadence', 'speed'];
const METRICS = ['power', 'avgPower', 'heartRate', 'avgHeartRate', 'cadence', 'speed', 'avgSpeed'];

test('modeNameKey: one key per family and mode; none for a tile that does not average', () => {
  assert.equal(modeNameKey('avgSpeed', 'now'), 'tile.mm.speed.now');
  assert.equal(modeNameKey('speed', 'avg30'), 'tile.mm.speed.avg30');
  assert.equal(modeNameKey('heartRate', 'lastLap'), 'tile.mm.hr.lastLap');
  assert.equal(modeNameKey('avgPower', 'ride'), 'tile.mm.power.ride');
  assert.equal(modeNameKey('distance', 'now'), null);
  assert.equal(modeNameKey('speed', 'max'), null);
  for (const m of METRICS) for (const mode of TILE_MODES) assert.ok(modeNameKey(m, mode), `${m} ${mode}`);
});

test('the English names: plain words, the rider\'s "Speed / Avg speed" style', () => {
  assert.deepEqual(TILE_MODES.map((mode) => EN[`tile.mm.speed.${mode}`]),
    ['Speed', 'Avg speed 30 s', 'Lap avg speed', 'Last lap avg speed', 'Avg speed']);
  assert.deepEqual(TILE_MODES.map((mode) => EN[`tile.mm.power.${mode}`]),
    ['Power', 'Avg power 30 s', 'Lap avg power', 'Last lap avg power', 'Avg power']);
});

test('every name in English, French and German: distinct within a family, no "(…)" tag, short enough for a tile', () => {
  for (const [lang, table] of [['en', EN], ['fr', FR], ['de', DE]]) {
    for (const fam of FAMILIES) {
      const names = TILE_MODES.map((mode) => table[`tile.mm.${fam}.${mode}`]);
      for (const n of names) {
        assert.equal(typeof n, 'string', `${lang} ${fam}`);
        assert.doesNotMatch(n, /[()]/, `${lang} ${n}`);
        assert.ok(n.length <= 24, `${lang} "${n}" fits two lines of a small tile`);
      }
      assert.equal(new Set(names).size, names.length, `${lang} ${fam}: each mode its own name`);
    }
    assert.equal(Object.keys(table).filter((k) => k.startsWith('tile.mode.')).length, 0, `${lang}: the 2.14 tags are gone`);
  }
});

test('a tile in its own mode keeps the label it always had', () => {
  const homeLabel = { power: 'hero.power', avgPower: 'tile.avgPower', heartRate: 'tile.bpm', avgHeartRate: 'tile.avgBpm',
    cadence: 'tile.cadence', speed: 'tile.speed', avgSpeed: 'tile.avgSpeed' };
  for (const table of [EN, FR, DE]) {
    for (const m of METRICS) {
      assert.equal(table[modeNameKey(m, homeMode(m))], table[homeLabel[m]], `${m}: ${table[homeLabel[m]]}`);
    }
  }
  assert.equal(tileFamily('avgHeartRate'), 'hr');
});

test('the live view: the label is the name, a tap flashes it big and says it, the flash goes after 1.4 s', () => {
  const src = read('js/ui/views/ride-live.js');
  assert.equal(LIVE_RULES.modeFlashMs, 1400);
  assert.doesNotMatch(src, /tile\.mode\./, 'no "Avg speed (Now)" tag');
  assert.match(src, /label: \(text\) => \(mode === home \? text : name\(\)\)/);
  assert.match(src, /flashMode\(item\.el, item\.modeName\?\.\(\)\)/);
  assert.match(src, /function flashMode\(el, text\) \{[\s\S]*?class: 'tile__flash', 'aria-hidden': 'true'[\s\S]*?LIVE_RULES\.modeFlashMs\);\n\s*dom\.announce\(text\);/);
  assert.match(src, /offs\.push\(\(\) => \{ clearTimeout\(flashTimer\); flashNode\?\.remove\(\); \}\)/, 'cleared with the view');
  const css = read('css/app.css');
  assert.match(css, /\.tile > \.tile__flash, \.hero > \.tile__flash \{[^}]*position: absolute; inset: 0;[^}]*color: var\(--c-brand-text\);[^}]*animation: tile-flash 1\.4s/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.tile > \.tile__flash, \.hero > \.tile__flash \{ animation: none; \} \}/);
  assert.match(css, /\.tile\.has-mode \.tile__label, \.hero\.has-mode \.hero__label \{ color: var\(--c-brand-text\); \}/);
  assert.doesNotMatch(css, /\.tile__mode\b/);
});
