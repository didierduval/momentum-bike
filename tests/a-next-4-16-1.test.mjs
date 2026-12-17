// 4.16.1, the next thing to tap (UX_SPEC §5.1.1, §7.47): the bike card first on the Bike page while the bike is
// connecting, connected or asleep (A7), and between two parts of a session the summary's fixed button that starts the
// next part, with the way back of the last Done (A10). Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { routerState, stepsBackTo } from '../js/app.js';
import { validateCombo } from '../js/core/combo.js';
import { Emitter } from '../js/core/emitter.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { createComboCard, createComboRunner, createDoneButton, leaveSession, nextPartOf } from '../js/ui/combo-run.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const CORE = { type: 'strength', id: 'st-core-10' };
const RIDE = { type: 'ride', sec: 1200 };
const WALK = { type: 'outdoor', sport: 'walk', sec: 1200 };

/** Elements as plain objects: enough for the card and the button. */
function h(tag, props, ...kids) {
  const el = { tag, props: props ?? {}, kids: kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false),
    replaceChildren(...next) { el.kids = next; } };
  return el;
}
const icon = (name) => h('svg', { name });
const words = (el) => (typeof el === 'string' ? el : (el?.kids ?? []).map(words).join(' ').trim());
const find = (el, test) => (typeof el === 'string' ? [] : [...(test(el) ? [el] : []), ...(el?.kids ?? []).flatMap((k) => find(k, test))]);
const keys = (el) => find(el, (x) => x.tag === 'button').map((x) => x.props.dataset.fk);

function rig({ busy = false } = {}) {
  const store = new Map();
  globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const log = { go: [], start: [], back: [], toasts: [] };
  const st = { now: 100_000, busy };
  const ctx = {
    events: new Emitter(), dom: { h, icon }, settings: { goals: { ride: null }, activities: { bike: true }, strength: {} },
    library: { get: () => ({ workouts: [], combos: [], equipment: null }) },
    db: { kv: { get: async (k, d) => d, set: async () => {}, delete: async () => {} }, rides: { list: async () => [] } },
    setGoal: (g) => { ctx.settings = { ...ctx.settings, goals: { ride: g } }; },
    train: { start: (def, opts) => { log.start.push([def.workout?.id, opts?.nav ?? null]); return true; } },
    router: { go: (hash, opts) => log.go.push([hash, opts ?? null]), place: () => ({ hash: '#/combo/cm-sam', depth: 2 }),
      backTo: (at) => log.back.push(at) },
    activity: () => (st.busy ? 'ride' : null), ui: { toast: (m) => log.toasts.push(m) },
  };
  ctx.combo = createComboRunner(ctx, { now: () => st.now });
  const begin = (...parts) => ctx.combo.start(validateCombo({ id: 'cm-sam', name: "Sam's mix", parts, createdAt: 1, updatedAt: 1 }));
  const save = (kind) => {
    st.now += 60_000;
    const r = { id: `x${st.now}`, startedAt: st.now, summary: { movingSec: 60 }, ...(kind === 'ride' ? {} : { kind }) };
    ctx.combo.tag(r);
    ctx.events.emit('ride-saved', { ride: r });
    return r;
  };
  const button = (record) => {
    const done = [];
    const b = createDoneButton(ctx, { record, onDone: () => done.push(1), onNext: () => done.push('next') });
    return { ...b, done, tap: () => b.el.props.onClick(), label: () => words(b.el) };
  };
  return { ctx, log, st, begin, save, button };
}

test('the fixed button: Done on its own, "Next: …" while the record\'s session waits, and it starts the part once', () => {
  const { ctx, log, begin, save, button } = rig();
  const alone = button({ id: 'r1' });
  assert.equal(alone.label(), EN['common.done']);
  alone.tap();
  assert.deepEqual(alone.done, [1]);
  assert.equal(begin(CORE, RIDE, CORE), true);
  const first = save('strength');
  const b = button(first);
  assert.equal(b.label(), 'Next: Ride 20 min');
  assert.equal(button({ id: 'old', combo: { id: 'another run' } }).label(), EN['common.done'], 'an older session\'s part');
  b.tap();
  b.tap();   // a second quick tap
  assert.deepEqual(b.done, ['next'], 'the notes are saved, the summary is not left');
  assert.deepEqual(log.go, [['#/ride', { replace: true, fromSummary: true }]], 'in the summary\'s place, once');
  assert.equal(ctx.combo.cursor.phase, 'part');
  assert.equal(b.label(), 'Next: Ride 20 min', 'the words stay while the part opens');
  const ride = button(save('ride'));
  assert.equal(ride.label(), 'Next: Core 10');
  ride.tap();
  assert.deepEqual(log.start, [['st-core-10', null], ['st-core-10', { replace: true, fromSummary: true }]]);
});

test('the button follows Skip and End session in place; a refused start leaves it ready', () => {
  const { ctx, log, st, begin, save, button } = rig();
  begin(WALK, CORE, RIDE);
  const b = button(save('outdoor'));
  assert.equal(b.label(), 'Next: Core 10');
  st.busy = true;
  b.tap();
  assert.equal(log.toasts.length, 1);
  st.busy = false;
  ctx.combo.skip();
  assert.equal(b.label(), 'Next: Ride 20 min');
  ctx.combo.end();
  assert.equal(b.label(), EN['common.done']);
  b.destroy();
  begin(CORE, CORE);
  const last = button(save('strength'));
  ctx.combo.skip();
  assert.equal(last.label(), EN['common.done'], 'the last part skipped: the session is over');
});

test('the card: no Start on a summary, Skip and End session stay; Start stays everywhere else', () => {
  const { ctx, begin, save } = rig();
  begin(CORE, RIDE);
  const record = save('strength');
  assert.deepEqual(keys(createComboCard(ctx, { where: 'summary', record }).el), ['combo-skip-summary', 'combo-end-summary']);
  assert.deepEqual(keys(createComboCard(ctx, { where: 'workouts' }).el), ['combo-start-workouts', 'combo-skip-workouts', 'combo-end-workouts']);
  assert.equal(nextPartOf(ctx, record)?.kind, 'bike');
});

test('S1 (4.17.1): "Session done" on the outdoor page only when its last part was skipped there, never as a saved one leaves it', () => {
  const { ctx, begin, save } = rig();
  const done = (card) => words(card.el).includes(EN['combo.done.title']);
  begin(CORE, WALK);
  save('strength');
  ctx.combo.startPart();
  const skipped = createComboCard(ctx, { where: 'outdoor' });
  assert.deepEqual(keys(skipped.el), ['combo-skip-outdoor', 'combo-end-outdoor']);
  ctx.combo.skip();
  assert.equal(done(skipped), true);
  assert.deepEqual(keys(skipped.el), ['combo-share-outdoor']);
  skipped.destroy();
  assert.equal(ctx.combo.cursor, null, 'seen');
  begin(CORE, WALK);
  save('strength');
  ctx.combo.startPart();
  const left = createComboCard(ctx, { where: 'outdoor' });
  const record = save('outdoor');
  assert.equal(words(left.el), '');
  left.destroy();
  assert.equal(done(createComboCard(ctx, { where: 'summary', record })), true, 'it waited for the summary');
});

test('Done after the session goes back to where it began; between parts and for other records the view leaves itself', () => {
  const { ctx, log, begin, save } = rig();
  begin(CORE, RIDE);
  const first = save('strength');
  assert.equal(leaveSession(ctx, first), false, 'the session waits: ✕ leaves as after any workout');
  ctx.combo.startPart({ fromSummary: true });
  const last = save('ride');
  assert.equal(ctx.combo.cursor.phase, 'done');
  assert.equal(leaveSession(ctx, last), true);
  assert.deepEqual(log.back, [{ hash: '#/combo/cm-sam', depth: 2, id: last.combo.id }]);
  ctx.combo.dismiss();
  assert.equal(leaveSession(ctx, last), true, 'after a reload on the last summary too');
  assert.equal(leaveSession(ctx, { id: 'r' }), false);
  assert.equal(leaveSession(ctx, { id: 'r', combo: { id: 'another run' } }), false);
  globalThis.sessionStorage = undefined;
  assert.equal(leaveSession(ctx, last), false, 'a new start of the app: no history to go back in');
});

test('stepsBackTo: the entries up to where the session began, a ride\'s summary one more', () => {
  assert.equal(stepsBackTo({ mDepth: 3 }, 3, 2), 1);
  assert.equal(stepsBackTo(routerState({ rideGuard: 'x' }, 3, { overGuard: true }), 3, 2), 2, 'the #/ride entry under it');
  assert.equal(stepsBackTo({ mDepth: 2, overRide: true }, 2, 2), 1, 'begun by pedalling on the Bike page');
  assert.equal(stepsBackTo({ mDepth: 2 }, 2, 2), 0);
  assert.equal(stepsBackTo({ mDepth: 0 }, 0, 2), 0, 'counted from 0 again');
  for (const at of [undefined, null, NaN, '2', -1]) assert.equal(stepsBackTo({ mDepth: 3 }, 3, at), 0);
});

test('the three summaries use the one button and the one way back; app.js steps over a ride\'s summary once', () => {
  for (const f of ['detail', 'strength-detail', 'outdoor-detail']) {
    const src = read(`js/ui/views/${f}.js`);
    assert.equal(src.match(/createDoneButton\(/g)?.length, 1, f);
    assert.match(src, /if \(this\.isSummary && leaveSession\(this\.ctx, this\.record(?: \?\? this\.ride)?\)\) return;/, f);
  }
  const app = read('js/app.js');
  assert.match(app, /current\.route === 'summary' \? \{ replace: true, fromSummary: true \} : \{\}/, 'the engine\'s start asks first');
  assert.match(app, /if \(!leaving\) \{\n\s+leaving = waitForHistory\(st\)/);
  assert.match(app, /st\?\.overRide === true \? \{ overRide: true \} : \{\}/, 'a reload keeps the mark');
});

test('the words: short in three languages, the name in them', () => {
  assert.equal(EN['combo.nextBtn'], 'Next: {name}');
  assert.equal(FR['combo.nextBtn'], 'Suite : {name}');
  assert.equal(DE['combo.nextBtn'], 'Weiter: {name}');
});

test('the Bike page: the bike card first while connecting, connected or asleep, else last, with focus and place kept', () => {
  const home = read('js/ui/views/ride-home.js');
  assert.match(home, /if \(first\) greetEl\.after\(el\);\n\s+else body\.append\(el\);\n\s+if \(had\) active\.focus/);
  assert.match(home, /const first = COMPACT_KINDS\.has\(s\.kind\);/);
  assert.match(home, /if \(kindChanged\) placeBike\(\);\n\s+if \(kindChanged\) moveCards\(\);\n\s+keepPlace\?\.\(\);/);
  // pushed to the foot of the page only where it is the last card; no more weight than before, so landscape's 0 still wins
  assert.match(read('css/app.css'), /\.home > :is\(\.bikecard, \.unsupported\):where\(:last-child\) \{ margin-top: auto; \}/);
});
