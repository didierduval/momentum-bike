// 2.10.6: change what you did — the reps of a rep set before Done (playerModel's "Reps you did" row, Done logs them),
// the "what you did" row after a set until the next set is on the screen, the summary's hint — and the grip heart
// rate's warm-up from any value, in steps of 2 or 3, up or down (GripHrFilter). Sequences are synthetic. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { playerModel } from '../js/ui/strength-live.js';
import { StrengthRecorder } from '../js/train/strength-run.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { GripHrFilter, cleanGripHr } from '../js/ride/grip-hr.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const T0 = Date.UTC(2026, 11, 4, 17, 0, 0) + 137;

/** The real engine on a fake clock; `until(pred)` runs 250 ms ticks until pred(stats). */
function engine(workout) {
  const clock = { now: T0 };
  const e = new StrengthRecorder({ now: () => clock.now });
  assert.ok(e.load(typeof workout === 'string' ? strengthWorkoutById(workout) : workout, { defaults: { prepSec: 10 } }));
  e.start();
  return {
    e,
    until(pred, max = 600) {
      const end = clock.now + max * 1000;
      while (clock.now < end && !pred(e.stats())) { clock.now += 250; e.tick(clock.now); }
      assert.ok(pred(e.stats()), 'reached');
      return this;
    },
    m(opts = {}) { return playerModel(e.stats(), { workout: e.workout, ...opts }); },
  };
}

const NO_REST = { id: 'sw-norest', name: 'No rest', source: 'custom', intensity: 'steady', blocks: [
  { kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: [
    { ex: 'push-up', mode: 'reps', reps: 10, sets: 2, restSec: 0, load: null, perSide: false },
    { ex: 'plank', mode: 'time', sec: 20, sets: 1, restSec: 0, load: null, perSide: false },
    { ex: 'squat', mode: 'reps', reps: 12, sets: 1, restSec: 0, load: null, perSide: false }] }] };

test('a rep set waiting for Done: "Reps you did" − 10 +, and Done logs the number chosen, for that set only', () => {
  const r = engine(NO_REST).until((s) => s.phase === 'work' && s.step?.mode === 'reps');
  let m = r.m();
  assert.equal(m.phase, 'reps');
  assert.deepEqual([m.did.now, m.did.line, m.did.value, m.did.text, m.did.unit, m.did.load, m.did.step],
    [true, 'Reps you did', 10, '10', 'reps', '', 1]);
  assert.equal(m.done.arg, undefined, 'nothing chosen: Done logs the target');
  const st = r.e.stats();
  m = r.m({ count: { index: st.index, seq: st.seq, reps: 8 } });
  assert.deepEqual([m.did.value, m.done.value, m.done.arg], [8, '8', { reps: 8 }], 'the block says 8 and Done logs 8');
  assert.equal(r.m({ count: { index: st.index + 1, seq: st.seq, reps: 8 } }).did.value, 10, 'another set\'s number');
  assert.equal(r.m({ count: { index: st.index, seq: st.seq, reps: 0 } }).did.status, 'skipped', '0 reads Skipped');
  assert.equal(r.e.completeSet(m.done.arg), true);
  assert.deepEqual([r.e.stats().last.reps, r.e.stats().last.status], [8, 'done']);
  // the next push-up set follows at once (no rest): its own target again, the old number never carried
  r.until((s) => s.phase === 'work' && s.step?.ex === 'push-up' && s.step.set === 2);
  const s2 = r.e.stats();
  assert.equal(r.m({ count: { index: st.index, seq: st.seq, reps: 8 } }).did.value, 10);
  assert.equal(s2.last.reps, 8);
});

test('after a set: the row of the set just logged while switching sides, never once the next set is on the screen', () => {
  // st-core-10's side plank: the left side, then "Switch sides" (no rest) — the left side's row is there to fix
  const k = engine('st-core-10').until((s) => s.phase === 'switch');
  const m = k.m();
  assert.equal(m.phase, 'switch');
  assert.deepEqual([m.did.ex, m.did.now === true, m.did.mode], ['side-plank', false, 'time']);
  assert.equal(k.e.fixLast({ sec: 15 })?.sec, 15, 'the row fixes the left side there');
  k.until((s) => s.phase === 'work' && s.step?.side === 'R');
  assert.equal(k.m().did, null, 'the right side on the screen: no row');
  // a timed set right after a rep set (no rest): its 3-second "Starts in" shows no row either (the summary fixes it)
  const n = engine(NO_REST);
  for (const set of [1, 2]) {
    n.until((s) => s.phase === 'work' && s.step?.ex === 'push-up' && s.step.set === set);
    n.e.completeSet();
  }
  n.until((s) => s.phase === 'work' && s.step?.ex === 'plank' && s.leadInSec > 0);
  assert.deepEqual([n.m().phase, n.m().did], ['lead', null]);
});

test('the summary says a row opens the set editor; the strings and the release log', () => {
  const src = read('js/ui/views/strength-detail.js');
  assert.match(src, /editable && h\('p', \{ class: 'ssum-ex__hint' \}, t\('ssum\.hint\.edit'\)\)/);
  assert.match(read('css/strength-log.css'), /\.ssum-ex__hint \{/);
  for (const d of [EN, FR, DE]) {
    for (const k of ['sp.now.reps', 'ssum.hint.edit', 'rel.r2106.1', 'rel.r2106.2']) assert.ok(d[k], k);
  }
  assert.equal(EN['sp.now.reps'], 'Reps you did');
  assert.deepEqual(RELEASES.find((r) => r.v === '2.10.6'), { v: '2.10.6', day: '2026-12-04', lines: 2 });
});

test('grips: a warm-up from 86 in steps of 2 and 3, or a step down from 72 then up, is never shown', () => {
  const run = (values) => {
    const f = new GripHrFilter();
    // four readings a second, as the console sends them
    return values.map((v, i) => { let k = null; for (let q = 0; q < 4; q += 1) k = f.push(v, i * 1000 + q * 250); return k; });
  };
  const from86 = [86, 86, 89, 89, 91, 91, 94, 94, 96, 96, 98, 98, 100, 100, 101, 101, 102, 102, 104];
  const out = run(from86);
  assert.deepEqual(out.slice(0, 14), Array(14).fill(null), 'the climb from 86 is the console moving');
  assert.deepEqual(out.slice(14), [101, 101, 102, 102, 104], 'from the first 1-bpm change: the pulse');
  const down = [72, 72, 69, 69, 72, 72, 75, 75, 78, 78, 81, 81, 84, 84, 87, 87, 86, 88];
  assert.deepEqual(run(down).filter((v) => v !== null), [86, 88]);
  // a saved ride: cleaned the same way
  const saved = [null, ...from86, null];
  assert.deepEqual(cleanGripHr(saved, saved.map((_, i) => i)).hr.filter((v) => v !== null), [101, 101, 102, 102, 104]);
});

test('2.10.7: the player\'s button labels never split a word; a word too wide shrinks the label (to 10 px)', () => {
  const css = read('css/player.css');
  assert.match(css, /\.sp-ctl__label \{ display: block; max-width: 100%; overflow-wrap: normal; hyphens: manual; \}/);
  assert.match(css, /\.sp-ctl__label\.is-squeezed \{ overflow-wrap: anywhere; \}/);
  const view = read('js/ui/views/train.js');
  assert.match(view, /labelMinPx: 10,/);
  assert.match(view, /renderControls\(m\);\n {4}fitLabels\(\);/, 'fitted after the labels are written');
  assert.match(view, /const key = `\$\{size\.width\}x\$\{size\.height\}\|\$\{layout\}\|\$\{label\.textContent\}`;/,
    'measured only when the words or the frame change');
  assert.deepEqual(RELEASES.find((r) => r.v === '2.10.7'), { v: '2.10.7', day: '2026-12-04', lines: 1 });
  for (const d of [EN, FR, DE]) assert.ok(d['rel.r2107.1']);
});
