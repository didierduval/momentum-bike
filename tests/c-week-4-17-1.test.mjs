// 4.17.1 (C11, C12 and five small ones): an outdoor workout's length in the calendar, "Add to my week" (the plan it
// opens, the address that asks once, a week kept with its first entry), a workout saved without a name, the player's
// focus, a passed weight goal set again, the number of exercises, badges of one. Run: node --test tests/c-week-4-17-1.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as app from '../js/app.js';
import { addToWeek } from '../js/ui/up-next.js';
import { eventMinutes, itemSec, planEvents } from '../js/ui/plan-calendar.js';
import { READY_OUTDOOR, outdoorWorkoutTotals } from '../js/core/outdoor-workouts.js';
import { MY_PLAN_LIMITS, itemOfValue, newPlan, validateRule } from '../js/core/my-plans.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { workoutTotals } from '../js/core/strength.js';
import * as D from '../js/core/strength-draft.js';
import { normalizeSteps } from '../js/train/strength-run.js';
import { goalStart, goalStatus } from '../js/core/weight.js';
import { badgeLabel, badgeProgress } from '../js/ui/badges.js';
import { exercisesIn } from '../js/ui/views/strength-detail.js';
import { nextFocus } from '../js/ui/views/train.js';
import { expandSteps } from '../js/core/strength.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const DAY = 86_400_000;
const NOW = new Date(2026, 11, 17, 18, 0).getTime();

// ---- C11 ---------------------------------------------------------------------------------------------------------------

test('an outdoor workout takes its own time in the calendar, not 30 minutes', () => {
  const minutes = (id) => {
    const workout = READY_OUTDOOR.find((w) => w.id === id);
    return eventMinutes(itemSec({ type: 'outdoor', id, workout }));
  };
  assert.equal(minutes('ow-ride-intervals'), 40);
  assert.equal(minutes('ow-km-repeats'), 45);
  for (const workout of READY_OUTDOOR) {
    const sec = itemSec({ type: 'outdoor', id: workout.id, workout });
    assert.equal(sec, outdoorWorkoutTotals(workout).estSec, workout.id);
    assert.ok(sec > 0);
  }
  // through the plan, as the calendar file takes it
  const workout = READY_OUTDOOR.find((w) => w.id === 'ow-ride-intervals');
  const plan = { ...newPlan({ now: NOW, name: 'Week' }), entries: [{ id: 'e1', what: { type: 'outdoor', id: workout.id },
    rule: validateRule({ start: '2026-12-17', freq: 'week', every: 1 }) }] };
  const lookups = { strength: () => null, bike: () => null, session: () => null, outdoor: () => workout, bikeOn: true };
  const [event] = planEvents(plan, { today: '2026-12-17', time: '18:00', lookups });
  assert.equal(eventMinutes(itemSec(event.item, lookups)), 40);
});

/** What "Add to my week" does with these plans: the address it opens and what it says. */
function add(plans, what = { type: 'strength', id: 'st-core-10' }) {
  const went = [];
  const said = [];
  addToWeek({ library: { get: () => ({ plans }) }, router: { go: (hash) => went.push(hash) }, ui: { toast: (text) => said.push(text) } }, what);
  return { hash: went[0] ?? null, said };
}
const plan = (id, over = {}) => ({ id, name: id, paused: false, entries: [], ...over });

test('Add to my week: the plan of that name, else the first that is on and has room, else a new one', () => {
  assert.equal(add([]).hash, '#/myplan/new?add=s%3Ast-core-10', 'without a plan');
  assert.equal(add([plan('mp-a'), plan('mp-b')]).hash, '#/myplan/mp-a?add=s%3Ast-core-10');
  assert.equal(add([plan('mp-a'), plan('mp-b', { name: EN['myplan.weekName'] })]).hash, '#/myplan/mp-b?add=s%3Ast-core-10');
  const full = plan('mp-a', { entries: Array.from({ length: MY_PLAN_LIMITS.entries }, (_, i) => ({ id: `e${i}` })) });
  assert.equal(add([full, plan('mp-b', { paused: true }), plan('mp-c')]).hash, '#/myplan/mp-c?add=s%3Ast-core-10');
  assert.equal(add([], { type: 'session', id: 'cm-1' }).hash, '#/myplan/new?add=c%3Acm-1');
  const most = add(Array.from({ length: MY_PLAN_LIMITS.plans }, (_, i) => plan(`mp-${i}`, { paused: true })));
  assert.deepEqual([most.hash, most.said], [null, [EN['myplan.full']]], 'no plan on and no room for one: said');
});

test('the week page is asked once: the address keeps the plan, not the question', () => {
  const r = app.parseRoute('#/myplan/mp-a?add=s%3Ast-core-10');
  assert.deepEqual([r.view, r.id, r.query.add], ['myplan', 'mp-a', 's:st-core-10']);
  assert.deepEqual(itemOfValue(r.query.add), { type: 'strength', id: 'st-core-10' });
  assert.equal(app.routeHash(app.withoutOpening(r)), '#/myplan/mp-a');
  // the editor's own `add` (an exercise for the draft) is another thing and stays
  const edit = app.parseRoute('#/edit/new?add=push-up');
  assert.equal(app.withoutOpening(edit), edit);
});

test('both menus have the row, and a new week is only kept with its first entry', () => {
  assert.match(read('js/ui/views/workout.js'), /row\('wp-week', 'calendar', 'myplan\.addWeek', \(\) => addToWeek\(ctx, \{ type: 'strength', id: w\.id \}\)\)/);
  assert.match(read('js/ui/views/combo.js'), /row\('combo-week', 'calendar', t\('myplan\.addWeek'\), \(\) => addToWeek\(ctx, \{ type: 'session', id: combo\.id \}\)\)/);
  const src = read('js/ui/views/my-plan.js');
  assert.ok(src.includes('list.find((x) => x?.id === this.id) ?? fresh'), 'the draft is written by save() alone');
  assert.ok(src.includes("ctx.router.go(`#/myplan/${encodeURIComponent(this.id)}`, { replace: true })"), 'then it has its address');
  assert.ok(src.includes('if (this.alive && globalThis.location?.hash === at) this.ctx.router.back();'), 'a link that comes in over the sheet is followed, not undone');
});

test('a workout without a name can be saved: "My workout", with a number if taken', () => {
  assert.deepEqual(D.saveErrors(D.newDraft('circuit')).problems.map((p) => p.key), ['sed.err.none'], 'a name is no problem any more');
  assert.equal(D.uniqueName(EN['sed.untitled'], []), 'My workout');
  assert.equal(D.uniqueName(EN['sed.untitled'], ['My workout']), 'My workout 2');
  const src = read('js/ui/views/edit.js');
  assert.ok(src.includes('if (!D.cleanName(draft.name)) draft = { ...draft, name: this.nameIfEmpty() };'));
  assert.ok(src.includes('placeholder: this.nameIfEmpty()'), 'the empty field says it before');
  for (const dict of [EN, FR, DE]) assert.ok(dict['sed.untitled'] && dict['myplan.addWeek'] && !('sed.err.name' in dict));
});

// ---- C12 ---------------------------------------------------------------------------------------------------------------

test('the player\'s focus: to the main control when its button is gone, and only then', () => {
  const [done, early, skip] = ['done', 'early', 'skip'];
  const mains = (...on) => [done, early, skip].map((el) => ({ el, on: on.includes(el) }));
  const was = (over) => ({ button: true, hidden: false, disabled: false, put: false, moved: true, ...over });
  assert.equal(nextFocus(was({ hidden: true }), mains(skip)), skip, 'Done, then the rest');
  assert.equal(nextFocus(was({ hidden: true }), mains(early, skip)), early, 'Start now, then a timed set');
  assert.equal(nextFocus(was({ put: true }), mains(done, skip)), done, 'Skip rest, where it was put, then the next set');
  assert.equal(nextFocus(was({}), mains(done, skip)), null, 'a control the person chose keeps it');
  assert.equal(nextFocus(was({ disabled: true, moved: false }), mains(skip)), null, '−15 s at its end never becomes Skip rest');
  assert.equal(nextFocus(was({ button: false, hidden: true }), mains(done)), null, 'it was on no button: nothing moves');
  assert.equal(nextFocus(was({ hidden: true }), mains()), null, 'the end: nothing to go to');
});

// ---- S4 to S8 ----------------------------------------------------------------------------------------------------------

test('S4: a weight goal already passed starts afresh when it is set again', () => {
  const log = (kg) => ({ entries: [{ id: 'a', at: NOW - 60 * DAY, kg: 80 }, { id: 'b', at: NOW - DAY, kg }] });
  const old = { kg: 75, by: 'rate', date: null, rateKg: 0.5, fromKg: 80, fromAt: NOW - 60 * DAY };
  assert.equal(goalStatus(old, log(72), NOW).dir, 'reached');
  const again = { ...old, ...goalStart(old, 75, log(72), 72, NOW) };
  assert.deepEqual([again.fromKg, again.fromAt], [72, NOW]);
  const st = goalStatus(again, log(72), NOW);
  assert.deepEqual([st.dir, st.leftKg, st.progress], ['gain', 3, 0]);
  // still on the way, or just there: the start stays, so a new pace never empties the bar
  for (const kg of [77, 75]) assert.deepEqual(goalStart(old, 75, log(kg), kg, NOW), { fromKg: 80, fromAt: old.fromAt }, `${kg}`);
  assert.deepEqual(goalStart(old, 70, log(72), 72, NOW), { fromKg: 72, fromAt: NOW }, 'another weight');
  assert.deepEqual(goalStart(null, 70, log(72), 72, NOW), { fromKg: 72, fromAt: NOW }, 'the first goal');
});

test('S5: the month card\'s German word for activities fits its cell', () => {
  assert.equal(DE['hist.month.activities'], 'Aktiv');
});

test('S6: the yoga flow has as many exercises on its page as in the player', () => {
  const w = strengthWorkoutById('st-yoga-flow');
  const inPlayer = Math.max(...normalizeSteps(expandSteps(w)).map((s) => s.exNo ?? 0));
  assert.equal(workoutTotals(w).exercises, inPlayer);
  assert.equal(inPlayer, w.blocks.flatMap((b) => b.items).length);
  assert.equal(D.draftTotals(D.draftOf(w)).exercises, inPlayer, 'and in the editor');
  // what was done: rounds of a circuit are one exercise, the same pose at two places two
  const set = (block, item, ex) => ({ block, item, ex });
  assert.equal(exercisesIn([set(0, 0, 'a'), set(0, 1, 'b'), set(0, 0, 'a'), set(0, 2, 'a')]), 3);
  assert.equal(exercisesIn([{ block: 0, ex: 'a' }, { block: 0, ex: 'a' }]), 1, 'an old record without the place');
});

test('S7: one hour, one workout, one tonne', () => {
  assert.equal(FR['badge.longestHours.one'], 'Sortie de {n} heure');
  assert.equal(badgeLabel('longest', 60), '1-hour ride');
  assert.equal(badgeLabel('longest', 120), '2-hour ride');
  assert.equal(badgeProgress('workouts', 0, 1), '0 of 1 workout');
  assert.equal(badgeProgress('workouts', 3, 10), '3 of 10 workouts');
  assert.equal(badgeProgress('lifted', 0.4, 1, 'imperial'), '0.4 of 1 ton lifted');
  assert.equal(badgeProgress('lifted', 3.4, 5), '3.4 of 5 t lifted');
  assert.equal(FR['srew.progress.workouts.one'], '{value} sur {n} séance');
});

test('S8: on a narrow phone − value + stands under the exercise\'s name', () => {
  const css = read('css/workouts.css');
  const at = css.indexOf('@media (max-width: 479px) {\n  .wp-ex--adj { display: grid;');
  assert.ok(at > 0);
  assert.ok(at > css.indexOf('.wp-adj { flex: none;'), 'after the rules it changes');
});
