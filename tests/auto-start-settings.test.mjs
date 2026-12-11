// 3.14.1 (ARCHITECTURE §10 D56, UX_SPEC §5.7, §7.70): Settings › Bike rides › Start automatically when I pedal. The
// fields (ride.autoStartMode 'ask' | 'tap' | 'start', ride.autoStartSec 2–30, ride.autoStartWaitSec 3–30), what
// autoStartPlan makes of them, the row's line, the Ready card's line, the sheet, the copy in EN, FR and DE, and the
// docs. The recorder's side is in tests/auto-start-ask, the question's in tests/auto-start.
// Run: node --test tests/auto-start-settings.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  AUTO_START_MODES, DEFAULT_SETTINGS, LIMITS, autoStartPlan, mergeSettings, patchSettings,
} from '../js/core/settings.js';
import { isSyncedField } from '../js/cloud/sync.js';
import { autoStartLine } from '../js/ui/auto-start.js';
import { READY_LINES, readyLineKey } from '../js/ui/views/ride-home.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const ride = (r) => mergeSettings({ version: 2, ride: r }).ride;

test('the fields: Ask first after 4 s with 6 s to answer by default; 2–30 s and 3–30 s; three modes', () => {
  const D = DEFAULT_SETTINGS.ride;
  assert.deepEqual([D.autoStart, D.autoStartMode, D.autoStartSec, D.autoStartWaitSec], [true, 'ask', 4, 6]);
  assert.deepEqual(AUTO_START_MODES, ['ask', 'tap', 'start']);
  assert.deepEqual(LIMITS.autoStartSec, { min: 2, max: 30, step: 1 });
  assert.deepEqual(LIMITS.autoStartWaitSec, { min: 3, max: 30, step: 1 });
});

test('validation: an unknown mode is Ask first; seconds are whole and kept in range; junk is the default', () => {
  assert.equal(ride({ autoStartMode: 'shout' }).autoStartMode, 'ask');
  assert.equal(ride({ autoStartMode: 'tap' }).autoStartMode, 'tap');
  assert.equal(ride({ autoStartSec: 1 }).autoStartSec, 2);
  assert.equal(ride({ autoStartSec: 99 }).autoStartSec, 30);
  assert.equal(ride({ autoStartSec: 7.4 }).autoStartSec, 7);
  assert.equal(ride({ autoStartSec: 'soon' }).autoStartSec, 4);
  assert.equal(ride({ autoStartWaitSec: 0 }).autoStartWaitSec, 3);
  assert.equal(ride({ autoStartWaitSec: 31 }).autoStartWaitSec, 30);
  assert.equal(ride({ autoStartWaitSec: null }).autoStartWaitSec, 6);
  const s = patchSettings(mergeSettings({}), { ride: { autoStartMode: 'start', autoStartSec: 12 } });
  assert.deepEqual([s.ride.autoStart, s.ride.autoStartMode, s.ride.autoStartSec, s.ride.autoStartWaitSec],
    [true, 'start', 12, 6], 'a patch changes only what it names');
});

test('autoStartPlan: when the question comes and how long it waits — 0 to start at once, Infinity for a tap', () => {
  assert.deepEqual(autoStartPlan(DEFAULT_SETTINGS.ride), { on: true, mode: 'ask', afterSec: 4, waitSec: 6 });
  assert.deepEqual(autoStartPlan({ autoStartMode: 'ask', autoStartSec: 10, autoStartWaitSec: 20 }),
    { on: true, mode: 'ask', afterSec: 10, waitSec: 20 });
  assert.deepEqual(autoStartPlan({ autoStartMode: 'tap', autoStartWaitSec: 20 }),
    { on: true, mode: 'tap', afterSec: 4, waitSec: Infinity });
  assert.deepEqual(autoStartPlan({ autoStartMode: 'start', autoStartSec: 3 }),
    { on: true, mode: 'start', afterSec: 3, waitSec: 0 });
  assert.equal(autoStartPlan({ autoStart: false }).on, false);
  assert.deepEqual(autoStartPlan(null), { on: true, mode: 'ask', afterSec: 4, waitSec: 6 }, 'no settings: defaults');
  assert.deepEqual(autoStartPlan({ autoStartMode: 'x', autoStartSec: 300, autoStartWaitSec: -1 }),
    { on: true, mode: 'ask', afterSec: 30, waitSec: 3 }, 'kept in range like the settings');
});

test('the three fields sync on their own, as every field of ride', () => {
  for (const f of ['autoStart', 'autoStartMode', 'autoStartSec', 'autoStartWaitSec']) {
    assert.equal(isSyncedField(`ride.${f}`), true, f);
  }
});

test('the row says what is set; the Ready card says what pedalling will do', () => {
  const D = DEFAULT_SETTINGS.ride;
  assert.equal(autoStartLine(D), 'Asks after 4 s of pedalling, then starts by itself 6 s later.');
  assert.equal(autoStartLine({ ...D, autoStartSec: 8, autoStartWaitSec: 15 }),
    'Asks after 8 s of pedalling, then starts by itself 15 s later.');
  assert.equal(autoStartLine({ ...D, autoStartMode: 'tap' }), 'Asks after 4 s of pedalling and waits for your tap.');
  assert.equal(autoStartLine({ ...D, autoStartMode: 'start', autoStartSec: 3 }),
    'Starts after 3 s of pedalling, without asking.');
  assert.equal(autoStartLine({ ...D, autoStart: false, autoStartMode: 'tap' }), 'Off: tap Start ride to record.');
  assert.deepEqual(READY_LINES, { ask: 'ready.line', tap: 'ready.lineTap', start: 'ready.lineStart' });
  assert.equal(readyLineKey('ready'), 'ready.line');
  assert.equal(readyLineKey('ready', 'tap'), 'ready.lineTap');
  assert.equal(readyLineKey('ready', 'start'), 'ready.lineStart');
  assert.equal(readyLineKey('ready', 'nonsense'), 'ready.line');
  assert.notEqual(readyLineKey('notNow', 'tap'), 'ready.lineTap', 'Not now keeps its own line');
});

test('the sheet: a row that opens it; four choices saved at once, then the seconds as − / + steppers', () => {
  const src = read('js/ui/views/settings.js');
  assert.match(src, /autoStart: \(\) => navRow\(\{ onClick: openAutoStartSheet,/);
  assert.match(src, /sub: autoStartLine\(S\(\)\.ride\)/, 'the row\'s line says what is set');
  assert.match(src, /\[\.\.\.AUTO_START_MODES, 'off'\]/);
  assert.match(src, /v === 'off' \? \{ autoStart: false \} : \{ autoStart: true, autoStartMode: v \}/);
  assert.match(src, /LIMITS\.autoStartSec,\s+\(v\) => save\(\{ ride: \{ autoStartSec: v \} \}\)/);
  assert.match(src, /LIMITS\.autoStartWaitSec,\s+\(v\) => save\(\{ ride: \{ autoStartWaitSec: v \} \}\)/);
  assert.match(src, /wait\.el\.hidden = v !== 'ask'/, 'the time to answer is for Ask first only');
  assert.match(src, /after\.el\.hidden = v === 'off'/);
  assert.match(src, /f\.saver\.flush\(\)/, 'closing the sheet saves a change still waiting');
});

const KEYS = [
  'set.riding.autoStart', 'set.riding.autoStart.help',
  ...['ask', 'tap', 'start', 'off'].flatMap((m) => [`set.riding.autoStart.${m}`, `set.riding.autoStart.${m}.sub`,
    `set.riding.autoStart.line.${m}`]),
  'set.riding.autoStart.after', 'set.riding.autoStart.afterStart', 'set.riding.autoStart.wait',
  'auto.subTap', 'ready.lineTap', 'ready.lineStart',
];

test('the copy is in EN, FR and DE, with the same {after} / {wait}; FR and DE quotes and spaces', () => {
  const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const key of KEYS) {
    for (const [lang, S] of [['en', EN], ['fr', FR], ['de', DE]]) {
      assert.equal(typeof S[key], 'string', `${lang} ${key}`);
      assert.ok(S[key].trim().length > 0, `${lang} ${key}`);
      assert.equal(holes(S[key]), holes(EN[key]), `${lang} ${key}: the same placeholders`);
    }
    assert.doesNotMatch(FR[key], / [:;?!]/, `fr ${key}: no plain space before : ; ? !`);
    assert.doesNotMatch(FR[key], /'/, `fr ${key}: ’ not '`);
    assert.doesNotMatch(DE[key], /"/, `de ${key}: „…“ not "…"`);
  }
  assert.equal(EN['set.riding.autoStart.line.ask'], 'Asks after {after} s of pedalling, then starts by itself {wait} s later.');
  assert.match(FR['set.riding.autoStart.line.off'], /^Désactivé : /);
  assert.match(DE['set.riding.autoStart.off.sub'], /„Fahrt starten“/);
});

test('the docs: UX §5.7 and §7.70, ARCHITECTURE D56', () => {
  const ux = read('docs/UX_SPEC.md');
  const sec = ux.slice(ux.indexOf('### 7.70'), ux.indexOf('### 7.71'));
  for (const s of ['Settings › Bike rides › Start automatically when I pedal', 'Ask, and wait for my tap',
    'Start without asking', '`ride.autoStartSec`', '`ride.autoStartWaitSec`', 'A question keeps the timing']) {
    assert.ok(sec.includes(s), `UX §7.70: ${s}`);
  }
  assert.match(ux, /\| \| Start automatically when I pedal \| sheet \(3\.14\.1; a switch before\)/);
  const arch = read('docs/ARCHITECTURE.md');
  for (const s of ['`autoStartMode`', '`autoStartSec`', '`autoStartWaitSec`', '`autoStartPlan(ride)`',
    "'autostart-ask' ({since, dueAt, mode})"]) {
    assert.ok(arch.includes(s), `ARCHITECTURE: ${s}`);
  }
});
