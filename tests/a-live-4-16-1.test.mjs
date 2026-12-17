// 4.16.1 (A6, A8, A9): the ride and workout screens at 320 px (a phone with large text), the walk's bar at the bottom of
// the window, the load of the running set and the weight sheet. The sizes were measured in the real app (en, fr, de at
// 320, 336, 360, 412 and 844 × 390); these tests hold the rules that cured them.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { playerModel } from '../js/ui/strength-live.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const bare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const APP = bare(read('css/app.css'));
const PLAYER = bare(read('css/player.css'));
const OUTDOOR = bare(read('css/outdoor.css'));
const RIDE = read('js/ui/views/ride-live.js');
const TRAIN = read('js/ui/views/train.js');
const WALK = read('js/ui/views/outdoor.js');
const px = (css, re) => Number(css.match(re)?.[1]);

// ---- A6 ----------------------------------------------------------------------------------------------------------

test('a ride tile\'s number is fitted beside its unit only: the average has its own line on a phone', () => {
  const tile = RIDE.slice(RIDE.indexOf('function createTile('), RIDE.indexOf('function createLevelTile('));
  assert.match(tile, /fitOpts = \{ unitWidth: \(\) => \(unit\.offsetParent \? unit\.getBoundingClientRect\(\)\.width \+ 4 : 0\) \}/);
  assert.match(tile, /fit\(num, fitOpts\)/);
  assert.ok(tile.indexOf('setText(unit, v.unit)') < tile.indexOf('fit(num, fitOpts)'), 'the unit is written before it is measured');
  assert.match(APP, /@container \(max-width: 259px\) \{ \.tile--big \.tile__aux \{ flex: 0 0 100%;/);
});

test('the zone pill stays inside the hero: it shrinks, its name ends in "…", "Z4" alone is never squeezed', () => {
  assert.match(APP, /\.zone-pill \{[^}]*flex: 0 1 auto; min-width: 0;/);
  assert.match(APP, /\.zone-pill__name \{[^}]*overflow: hidden; text-overflow: ellipsis;/);
  assert.match(APP, /@container \(max-width: 259px\) \{ \.zone-pill \{ flex: none; \} \}/);
});

test('the rest at 320 px: the ring, its two buttons and the gaps fit the page', () => {
  const rest = PLAYER.match(/\.sp-rest__ring\.ring \{[^}]*\}/)[0];
  const off = px(rest, /100vw - 2 \* var\(--gutter\) - var\(--safe-left\) - var\(--safe-right\) - (\d+)px/);
  const gap = px(PLAYER, /\.sp-rest \{[^}]*gap: (\d+)px; \}/);
  const button = px(PLAYER, /\.sp-rest__adj \{[^}]*width: (\d+)px;/);
  assert.equal(off, 2 * button + 2 * gap, 'the ring gives exactly what the buttons and gaps take');
  assert.equal(320 - 2 * 16 - off, 152, 'a 152 px ring at 320 px');
});

test('under 360 px: the smaller get-ready ring without the icon, Pause\'s word under its icon, two lap numbers a row', () => {
  const small = PLAYER.slice(PLAYER.indexOf('@media (max-width: 359.98px)'));
  assert.match(small, /\.sp-ctl__btn--pause \{ flex-direction: column;/);
  assert.match(small, /\.sp-done\[data-kind="startNow"\] \.sp-done__ic \{ display: none; \}/);
  assert.match(small, /\.sp-done__ring\.ring \{ width: 72px; height: 72px; \}/);
  assert.match(APP, /@media \(max-width: 359\.98px\) \{\s*\.lapcard__stats:not\(\[data-n="1"\]\) \{ grid-template-columns: repeat\(2,/);
  assert.match(APP, /\.big3__label \{ display: flex; flex-wrap: wrap;/, '"est." goes whole beside or under KCAL');
});

// ---- A8 ----------------------------------------------------------------------------------------------------------

test('a walk\'s and a machine\'s Pause and Finish stick to the bottom of the window, the pocket lock with them', () => {
  assert.match(OUTDOOR, /\.od-actions \{ position: sticky; bottom: 0; z-index: 2;[^}]*background: var\(--c-bg\); \}/);
  assert.match(OUTDOOR, /\.od--live \{[^}]*var\(--sp-4\) 0; \}/, 'no room under the bar');
  assert.match(WALK, /class: 'od-actions' \}, this\.pauseBtn, finish, pocketBtn\)/);
  assert.match(WALK, /class: 'icon-btn od-pocketbtn'[\s\S]{0,90}'aria-label': t\('out\.pocket'\)/);
  assert.match(read('js/ui/views/machine.js'), /class: 'od-actions' \}, this\.pauseBtn, finish\)/);
  assert.match(OUTDOOR, /html:has\(\.od--live\) \.toast-root \{ bottom:/, 'a message stands above the bar');
});

test('"/km" stays beside its number', () => {
  assert.match(OUTDOOR, /\.od-tile__vu \{[^}]*white-space: nowrap; \}/);
  assert.doesNotMatch(OUTDOOR, /\.od-tile__vu \{[^}]*flex-wrap/);
  assert.match(OUTDOOR, /\.od-mini \{[^}]*white-space: nowrap; \}/);
});

// ---- A9 ----------------------------------------------------------------------------------------------------------

const at = (step, more = {}) => playerModel({ state: 'running', phase: 'work', leadInSec: 0, exNo: 1, exCount: 1, ...more,
  step: { kind: 'work', ex: 'goblet-squat', mode: 'reps', target: { reps: 10, kg: 12 }, set: 1, sets: 3, round: 1, rounds: 1,
    side: null, blockKind: 'main', prev: null, ...step } });

test('a running rep set says what to lift; the usual dose gives way to it, "Last time" stays', () => {
  const one = at({});
  assert.equal(one.phase, 'reps');
  assert.equal(one.load, '12 kg');
  assert.equal(one.last, null);
  assert.equal(at({ target: { reps: 10, kg: 8, pair: true } }).load, '2 × 8 kg');
  assert.equal(at({ target: { reps: 10, band: { level: 4, colour: 'blue' } } }).load, 'Blue · Heavy');
  assert.equal(at({ prev: { mode: 'reps', reps: 12, kg: 12 } }).last, 'Last time: 12 reps · 12 kg');
  const none = at({ target: { reps: 10 } });
  assert.equal(none.load, '');
  assert.match(none.last, /^Usual: /, 'nothing to lift: the usual dose as before');
  assert.equal(at({ mode: 'time', target: { sec: 30, kg: 8 } }).load, '', 'a timed set says it under its countdown');
  assert.match(TRAIN, /\['reps', 'auto'\]\.includes\(phase\) \? str\(m\.load\)/);
});

test('the weight sheet: its own names, and Back, a swipe or a tap outside keep the changed weight', () => {
  const sheet = TRAIN.slice(TRAIN.indexOf('function openLoadPicker()'), TRAIN.indexOf('// ---- Back (UX §7.11)'));
  assert.match(sheet, /t\('sp\.sr\.lessLoad'\)/);
  assert.match(sheet, /t\('sp\.sr\.moreLoad'\)/);
  assert.doesNotMatch(sheet, /d\.less|d\.more/);
  assert.match(sheet, /changed === null \|\| dead \|\| !LOAD_KEEPS\.includes\(reason\)/);
  assert.match(TRAIN, /const LOAD_KEEPS = \['close', 'scrim', 'escape', 'back', 'drag'\];/, 'not "pick", "unmount" or "replaced"');
  assert.match(sheet, /engine\.sets\?\.length, 'sets'\) !== logged\) return;/, 'never onto another set');
  for (const lang of ['en', 'fr', 'de']) {
    assert.equal((read(`js/i18n/${lang}.js`).match(/'sp\.sr\.(less|more)Load': '[^']+'/g) ?? []).length, 2, lang);
  }
});
