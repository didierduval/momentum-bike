// "Set up my goals" (4.9, ARCHITECTURE §10 D72, docs/health/setup.md), the rules behind its screens: what an answer may be,
// who gets which question, the weight goal and its pace, the times of the day, the whole plan for made-up people (an adult
// who wants to lose weight, someone back after a break, a 15-year-old, pregnancy, an eating disorder, a sore knee, an age
// nobody gave), what is saved and what is not, the setup done again — over goals of the rider's own, after a week that left
// exercises out, and with nothing changed —, and the draft.
// Run: node --test tests/setup-rules-4-9.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanLab, labState, latestLabs } from '../js/core/labs.js';
import { dayGoal } from '../js/core/food-goal.js';
import { isMinor } from '../js/core/health-age.js';
import { NO_ANSWERS, PLAN_ROWS, REMINDERS, SETUP_STEPS, cleanAnswers, cleanDraft, inUse, intoLibrary, levelOf, makePlan, nightOf, personFrom,
  reachAt, safePaces, setupChanges, startAnswers, startPace, stepsFor, timesOf, weekQuestion, weightRoom } from '../js/core/setup.js';
import { SETUP_DEFAULTS, validateSetupSettings } from '../js/core/setup-settings.js';
import { DEFAULT_SETTINGS, mergeSettings, patchSettings } from '../js/core/settings.js';
import { PAIN_AREAS, limitsOf, planSpares } from '../js/core/setup-week.js';
import { SAFE_WEEKLY, bmiOf, healthyRange, withEntry } from '../js/core/weight.js';

const NOW = new Date(2026, 11, 14, 10).getTime();
const DAY = 86_400_000;
const EMPTY = mergeSettings({});
const emptyLibrary = () => ({ workouts: [], outdoor: [], plans: [], equipment: { kinds: [], props: [] } });
const nameOf = (key, p) => (p ? `${key} ${p.n}` : key);
const suppName = (id) => ({ vitD: 'Vitamin D', b12: 'Vitamin B12' }[id] ?? null);
const env = (o = {}) => ({ settings: EMPTY, now: NOW, lang: 'en', planName: 'My week', nameOf, suppName, again: false, ...o });
const row = (plan, id) => plan.rows.find((r) => r.id === id) ?? null;
/** The plan of the answers, saved: what the app holds after "Start". */
function after(answers, o = {}) {
  const e = env(o);
  const plan = makePlan(answers, e);
  const changes = setupChanges(plan, { settings: e.settings, library: e.library, weights: e.weights, heights: e.heights, now: NOW, rnd: () => 0.5 });
  const library = e.library ?? emptyLibrary();
  assert.equal(intoLibrary(library, changes.library), true);
  return { plan, changes, settings: patchSettings(e.settings, changes.patch), library };
}
const off = (settings) => settings.health.tiles.off;
const moves = (plan) => plan.week.workouts.flatMap((w) => w.blocks.flatMap((b) => b.items)).map((it) => it.ex);

const ADULT = Object.freeze({ birthDate: '1985-05-04', sex: 'female', heightCm: 168, kg: 82, goals: ['lose', 'move'], care: ['none'],
  target: { kg: 78, rateKg: 0.5 }, often: 'none', known: 'new', days: ['MO', 'WE', 'FR'], minutes: 30, likes: ['walk', 'strength'], gear: ['none'],
  life: 'sit', work: { kind: 'fixed', from: '09:00', to: '17:30' }, wake: '06:45', bed: '23:00', fast: 'no', supps: ['vitD'] });
const TEEN = Object.freeze({ birthDate: '2011-06-10', sex: 'male', heightCm: 170, kg: 58, goals: ['muscle', 'endurance'], care: ['none'], often: 'some',
  known: 'some', days: ['MO', 'WE', 'SA'], minutes: 30, likes: ['run', 'strength'], gear: ['dumbbell'], wake: '06:45', bed: '23:15' });

// ---- answers ---------------------------------------------------------------------------------------------------------

test('answers: known values only, in their order and their range; nothing said is null or empty', () => {
  assert.deepEqual(cleanAnswers(null), { ...NO_ANSWERS });
  assert.deepEqual(cleanAnswers(cleanAnswers(ADULT)), cleanAnswers(ADULT), 'clean stays clean');
  const a = cleanAnswers({ birthDate: '2011-02-30', sex: 'x', heightCm: 20, kg: 900, goals: ['endurance', 'fly', 'lose', 'lose'], care: ['none', 'pain'],
    areas: ['knees', 'nose'], days: ['SU', 'MO', 'XX'], minutes: 25, wake: '24:00', bed: '22:30', work: { kind: 'fixed', from: '9:00', to: '17:00' },
    supps: ['vitD', 'vitD', '<b>', 7], target: { kg: null, rateKg: 9 }, week: { MO: 'run', TU: 'fly', WE: 'rest' },
    set: { minutes: 94, kcal: 'x', trainAt: '7:00', suppsAt: '07:30' }, pick: { food: false, junk: true }, remind: { water: true, train: 'yes' },
    labs: [{ test: 'b12', value: 300, at: NOW }, { test: 'own', value: 3, at: NOW }, null] });
  assert.deepEqual([a.birthDate, a.sex, a.heightCm, a.kg, a.minutes, a.wake, a.work, a.target], Array(8).fill(null));
  assert.deepEqual([a.goals, a.care, a.areas, a.days, a.bed], [['endurance', 'lose'], ['pain'], ['knees'], ['MO', 'SU'], '22:30']);
  assert.deepEqual([a.supps, a.week, a.set], [['vitD'], { MO: 'run', WE: 'rest' }, { minutes: 90, suppsAt: '07:30' }]);
  assert.deepEqual([a.pick, a.remind, a.labs.length], [{ food: false }, { water: true }, 1]);
});

test('the settings the setup leaves: own checks, safe from junk, no health answer in them', () => {
  assert.deepEqual(validateSetupSettings(null), { ...SETUP_DEFAULTS, goals: [], days: [], likes: [] });
  assert.deepEqual(DEFAULT_SETTINGS.health.setup, SETUP_DEFAULTS);
  const s = validateSetupSettings({ at: 5.4, goals: ['shape', 'x'], days: ['FR', 'MO'], work: { kind: 'shift', from: '1' }, plan: '<x>', gentle: 'yes', leftOut: 1, care: ['heart'], areas: ['knees'] });
  assert.deepEqual([s.at, s.goals, s.days, s.work, s.plan, s.gentle, s.leftOut, s.card], [5, ['shape'], ['MO', 'FR'], { kind: 'shift' }, null, false, false, true]);
  assert.equal(validateSetupSettings({ leftOut: true }).leftOut, true);
  assert.ok(!('care' in s) && !('areas' in s));
});

// ---- who --------------------------------------------------------------------------------------------------------------

test('the questions: everyone\'s, and the ones for some people only', () => {
  const steps = (a) => stepsFor(personFrom(cleanAnswers(a), { settings: EMPTY, now: NOW }));
  assert.deepEqual(steps(ADULT), [...SETUP_STEPS], 'an adult with a weight goal gets all');
  assert.deepEqual(steps(TEEN), SETUP_STEPS.filter((s) => !['weight', 'eat', 'vitamins'].includes(s)), 'under 18: no weight goal, no calories or fasting, no supplements or blood');
  for (const without of [{ goals: ['shape'] }, { heightCm: null }, { kg: null }, { care: ['heart'] }, { care: ['pregnant'] }]) {
    assert.ok(!steps({ ...ADULT, ...without }).includes('weight'), JSON.stringify(without));
  }
  assert.ok(steps({ ...ADULT, care: ['pain'], areas: ['knees'] }).includes('weight'), 'a sore knee leaves the weight goal');
  assert.deepEqual(steps({}), SETUP_STEPS.filter((s) => s !== 'weight'), 'an age nobody gave: as an adult, as the app does');
});

test('how much training: what they did lately, what they know; a break, care or 65 years hold it down', () => {
  const level = (a, o) => levelOf({ goals: [], often: null, known: null, breakLen: null, ...a }, o);
  assert.deepEqual([level({}), level({ often: 'none', known: 'well' }), level({ often: 'some' }), level({ often: 'regular', known: 'well' })], [1, 1, 2, 3]);
  assert.deepEqual([level({ often: 'daily', known: 'some' }), level({ often: 'regular', known: 'new' })], [2, 1]);
  const trained = { often: 'daily', known: 'well' };
  assert.deepEqual([level({ ...trained, goals: ['restart'] }), level({ ...trained, breakLen: 'year' }), level({ ...trained, breakLen: 'weeks' }),
    level(trained, { gentle: true }), level(trained, { age: 70 })], [1, 1, 3, 1, 2]);
});

test('care: what asks for a doctor makes the plan gentle; a sore part only changes exercises; no answer keeps it gentle', () => {
  const who = (a, settings = EMPTY) => personFrom(cleanAnswers({ ...ADULT, ...a }), { settings, now: NOW });
  for (const care of ['heart', 'pregnant', 'diabetes', 'eating', 'operation']) {
    assert.deepEqual([who({ care: [care] }).gentle, who({ care: [care] }).doctor], [true, true], care);
  }
  const sore = who({ care: ['pain'], areas: ['knees'] });
  assert.deepEqual([sore.gentle, sore.limits.noRun], [false, true]);
  assert.equal(who({ care: ['operation'] }).limits.walkOnly, true);
  assert.deepEqual(who({ care: ['pregnant'], sex: 'male' }).care, [], 'not for a man');
  assert.deepEqual(personFrom(cleanAnswers({ ...TEEN, sex: 'female', birthDate: '2012-01-01', care: ['pregnant'] }), { settings: EMPTY, now: NOW }).care, [], 'not under 16');
  const before = patchSettings(EMPTY, { health: { setup: { ...SETUP_DEFAULTS, at: NOW - DAY, gentle: true } } });
  assert.deepEqual([who({ care: [] }, before).gentle, who({ care: [] }, before).kept], [true, true], 'not answered again: it stays gentle');
  assert.equal(who({ care: ['none'] }, before).gentle, false, '"Nothing of this" ends it');
});

test('running waits for a first start at a BMI of 30 and more', () => {
  const heavy = { ...ADULT, kg: 88, goals: ['endurance'], likes: ['run'], target: null };
  assert.ok(bmiOf(88, 168) > 30);
  const kinds = (a) => row(makePlan(a, env()), 'week').next.map((d) => d.kind);
  assert.ok(!kinds(heavy).includes('run'));
  assert.ok(kinds({ ...heavy, kg: 70 }).includes('run'));
  assert.ok(kinds({ ...heavy, often: 'regular', known: 'well' }).includes('run'), 'a trained runner knows better');
});

// ---- weight -------------------------------------------------------------------------------------------------------------

test('a weight goal: never under the healthy range, to gain never over it, never faster than the safe pace', () => {
  for (const heightCm of [150, 168, 185, 200]) {
    for (let kg = 40; kg <= 180; kg += 2.5) {
      const healthy = healthyRange(heightCm);
      const lose = weightRoom({ goals: ['lose'], kg, heightCm });
      if (lose.why) assert.ok(kg - 0.5 < healthy.minKg, `${heightCm} ${kg}`);
      else assert.ok(lose.min >= healthy.minKg && lose.start >= lose.min && lose.start <= lose.max && lose.max < kg, `${heightCm} ${kg}`);
      const gain = weightRoom({ goals: ['shape', 'gain'], kg, heightCm });
      if (gain.why) assert.ok(kg + 0.5 > healthy.maxKg);
      else assert.ok(gain.max <= healthy.maxKg && gain.start <= gain.max && gain.min > kg);
      const paces = safePaces([0.25, 0.5, 0.75, 1], { dir: 'lose', kg });
      assert.ok(paces.length && paces.every((r) => r <= SAFE_WEEKLY * kg + 1e-9) && startPace(paces, 'lose') <= 0.5);
    }
  }
  assert.deepEqual(safePaces([0.25, 0.5, 0.75, 1], { dir: 'gain', kg: 100 }), [0.25, 0.5]);
  assert.equal(startPace([0.25, 0.5], 'gain'), 0.25);
  assert.equal(weightRoom({ goals: ['shape'], kg: 80, heightCm: 180 }), null, 'nobody asked for one');
  assert.equal(weightRoom({ goals: ['lose'], kg: 80, heightCm: null }), null, 'no healthy range without a height');
  assert.equal(Math.round((reachAt({ from: 82, kg: 78, rateKg: 0.5 }, NOW) - NOW) / DAY), 56);
});

test('a target that does not fit any more is not taken: too low, too fast, or the weight typed again', () => {
  const weight = (a) => row(makePlan({ ...ADULT, ...a }, env()), 'weight');
  assert.deepEqual([weight({}).next.kg, weight({}).next.rateKg, weight({}).on], [78, 0.5, true]);
  const none = (a, msg) => assert.deepEqual([weight(a).next, weight(a).why, weight(a).on, weight(a).asks], [null, 'open', false, true], msg);
  none({ target: { kg: 50, rateKg: 0.5 } }, 'under the healthy range');
  none({ target: { kg: 78, rateKg: 1 } }, 'faster than 1 % a week');
  none({ kg: 77 }, 'already there');
  none({ target: null }, 'no goal weight wanted: the row still shows the way to one');
  assert.equal(weight({ kg: 52, target: null }).why, 'low', 'at the low end already: it says so');
  assert.equal(weight({ heightCm: null }).why, 'height');
});

// ---- the day --------------------------------------------------------------------------------------------------------------

test('times: training after work, before it when the evening is short; nothing late; under 18 in the afternoon', () => {
  const at = (a, o) => timesOf(cleanAnswers(a), o);
  assert.deepEqual([at(ADULT).train, at(ADULT).weigh, at(ADULT).morning, at(ADULT).eatUntil], ['18:30', '07:00', '07:15', '20:00']);
  assert.equal(at({ work: { kind: 'fixed', from: '14:00', to: '22:00' }, wake: '08:00', bed: '00:30' }).train, '12:30', 'a late shift: before it');
  assert.equal(at({ work: { kind: 'none' }, wake: '08:30' }).train, '10:30');
  assert.deepEqual([at({}).train, at({}, { minor: true }).train], ['18:00', '17:00']);
  for (const wake of ['04:30', '07:00', '11:00']) {
    for (const bed of ['20:30', '23:00', '01:30']) {
      const t = at({ wake, bed });
      assert.match([t.train, t.weigh, t.morning, t.evening, t.water.from, t.water.to, t.eatUntil].join(' '), /^([01]\d|2[0-3]):[0-5]\d( ([01]\d|2[0-3]):[0-5]\d){6}$/);
      assert.ok(t.water.from < t.water.to && t.eatUntil <= '22:00', `${wake} ${bed}`);
    }
  }
});

test('the night: its length against the hours advised for the age', () => {
  const night = (wake, bed, age) => nightOf({ wake, bed }, age);
  assert.deepEqual(night('06:45', '23:15', 15), { min: 450, from: 8, to: 10, short: true });
  assert.deepEqual([night('07:00', '23:00', 40).short, night('06:00', '00:30', 40).short], [false, true]);
  assert.deepEqual([night('07:00', '23:00', null).from, night(null, '23:00', 40), night('07:00', '22:00', 12).from], [null, null, 9]);
});

// ---- the plan ------------------------------------------------------------------------------------------------------------

test('an adult who wants to lose weight: everything is set with one tap', () => {
  const { plan, changes, settings, library } = after(ADULT);
  assert.deepEqual(plan.rows.map((r) => r.id), PLAN_ROWS.filter((id) => !['fasting', 'labs'].includes(id)));
  assert.ok(plan.rows.every((r) => r.on));
  const p = settings.profile;
  assert.deepEqual([p.birthDate, p.sex, p.heightCm, p.heightSet, p.lifestyle, p.weightKg], ['1985-05-04', 'female', 168, true, 'sit', 82]);
  assert.deepEqual([settings.goals.weight.kg, settings.goals.weight.fromKg, settings.goals.weighIn.days], [78, 82, ['MO']]);
  assert.deepEqual([settings.goals.weeklyMinutes, settings.goals.strengthDays], [row(plan, 'goal').next.minutes, 2]);
  assert.deepEqual(settings.goals.reminders, { days: ['MO', 'WE', 'FR'], time: '18:30' });
  assert.equal(changes.weighIn.kg, 82, 'the weight typed is the first weigh-in');
  assert.equal(changes.height, null, 'grown up: the height is in the profile');
  assert.deepEqual(changes.supplements.map((s) => [s.name, s.dose, s.times]), [['Vitamin D', null, ['07:15']]], 'no dose is made up');
  assert.deepEqual(off(settings), ['fasting'], 'not wanted: not on Today');
  assert.deepEqual([library.plans.length, library.plans[0].name, library.workouts.length], [1, 'My week', 2]);
  assert.equal(settings.health.setup.plan, library.plans[0].id);
  const goal = dayGoal({ settings, weights: withEntry({ entries: [] }, changes.weighIn), now: NOW });
  assert.deepEqual([goal.kcal, goal.losing, goal.kcal >= 1200], [row(plan, 'food').next, true, true], 'the plan shows the number the Food page will show');
});

test('back after a long break: starts easy whatever they knew, no weight goal nobody asked for', () => {
  const { plan, settings } = after({ birthDate: '1974-02-01', sex: 'male', heightCm: 181, kg: 88, goals: ['restart', 'shape'], care: ['pain'], areas: ['back'],
    often: 'none', known: 'well', breakLen: 'year', days: ['TU', 'TH', 'SU'], minutes: 20, likes: ['walk', 'bike', 'strength'], gear: ['band', 'door'], fast: '14:10',
    wake: '07:00', bed: '22:30', work: { kind: 'shift' } });
  assert.equal(plan.person.level, 1);
  assert.equal(row(plan, 'week').easyStart, true);
  assert.ok(!row(plan, 'week').next.some((d) => d.kind === 'run'));
  assert.equal(row(plan, 'weight'), null);
  assert.deepEqual([settings.health.fasting.plan, settings.health.fasting.eatUntil, off(settings).includes('fasting')], ['14:10', '19:30', false]);
  assert.equal(settings.health.fasting.noted, true, 'its question showed who should not fast: the fasting page need not ask for the plan again');
});

test('a 15-year-old: moving, drinking, growing — no weight goal, no calories, no fasting, no vitamins, no blood, nothing heavy', () => {
  const pushed = { ...TEEN, goals: ['lose', 'gain', 'muscle'], target: { kg: 50, rateKg: 0.5 }, fast: '16:8', supps: ['vitD'], ai: { days: [] },
    labs: [{ test: 'b12', value: 200, at: NOW }], set: { kcal: 1500 } };
  const { plan, changes, settings } = after(pushed);
  assert.equal(isMinor(settings, NOW), true);
  assert.deepEqual(plan.rows.map((r) => r.id), ['goal', 'week', 'water', 'remind']);
  assert.deepEqual([settings.goals.weight, changes.weighIn, changes.supplements, changes.labs], [null, null, [], []]);
  assert.deepEqual([settings.health.food.goalKcal, settings.health.fasting.plan], [null, EMPTY.health.fasting.plan]);
  assert.deepEqual([...off(settings)].sort(), ['fasting', 'food', 'measures', 'supplements', 'weight']);
  assert.deepEqual([changes.height.cm, changes.height.who], [170, 'me'], 'still growing: the height page starts with it');
  assert.ok(moves(plan).every((id) => !/dumbbell|kettlebell/.test(id)));
  assert.deepEqual(plan.person.goals, ['muscle'], 'goals about weight do not count');
  assert.equal(row(plan, 'remind').items.some((r) => r.id === 'weigh'), false);
});

test('only a year of birth: 17 turning 18 counts as under 18', () => {
  const settings = patchSettings(EMPTY, { profile: { birthYear: 2008 } });
  assert.equal(makePlan({ ...ADULT, birthDate: null }, env({ settings })).person.minor, true);
});

test('pregnant or breastfeeding: no calorie number, no weight goal, no fasting, a gentle week', () => {
  const { plan, settings } = after({ ...ADULT, care: ['pregnant'], fast: '16:8', likes: ['run', 'strength'], days: ['MO', 'TU', 'TH', 'SA'] });
  assert.deepEqual([row(plan, 'weight').next, row(plan, 'weight').why, row(plan, 'food').next, row(plan, 'food').why, row(plan, 'fasting').next],
    [null, 'doctor', null, 'pregnant', null]);
  assert.deepEqual([settings.goals.weight, settings.health.food.goalOff, settings.health.food.weightGoal], [null, true, false]);
  assert.equal(dayGoal({ settings, weights: { entries: [] }, now: NOW }).kcal, null);
  assert.ok(off(settings).includes('fasting') && !off(settings).includes('food'), 'the food diary stays');
  assert.ok(row(plan, 'week').next.every((d) => d.kind !== 'run' && d.sec <= 31 * 60));
  assert.ok(moves(plan).every((id) => !['glute-bridge', 'crunch', 'dead-bug', 'superman'].includes(id)));
});

test('an eating disorder, now or before: no numbers about food or weight on Today, no weigh-in reminder, no log begun', () => {
  const had = patchSettings(EMPTY, { goals: { weighIn: { days: ['MO'], time: '07:30' } } });
  const { plan, changes, settings } = after({ ...ADULT, care: ['eating'] }, { settings: had, again: true });
  assert.deepEqual([row(plan, 'food').why, row(plan, 'food').next, settings.health.food.goalOff], ['eating', null, true]);
  for (const id of ['food', 'weight', 'measures', 'fasting']) assert.ok(off(settings).includes(id), id);
  assert.deepEqual([changes.weighIn, settings.goals.weight, settings.goals.weighIn.days], [null, null, []]);
});

test('care, done again: an old weight goal, calorie deficit and fasting go — openly, as rows of the plan', () => {
  const settings = patchSettings(EMPTY, { profile: { birthDate: '1985-05-04', heightCm: 168, heightSet: true },
    goals: { weight: { kg: 76, by: 'rate', rateKg: 0.5, fromKg: 84, fromAt: NOW - 40 * DAY } },
    health: { fasting: { ...EMPTY.health.fasting, plan: '16:8', noted: true } } });
  const { plan, settings: s } = after({ ...ADULT, care: ['heart'] }, { settings, again: true });
  assert.deepEqual([row(plan, 'weight').now.kg, row(plan, 'weight').next, row(plan, 'weight').on], [76, null, true]);
  assert.deepEqual([row(plan, 'fasting').now.plan, row(plan, 'fasting').next], ['16:8', null]);
  assert.deepEqual([s.goals.weight, s.health.food.weightGoal, off(s).includes('fasting')], [null, false, true]);
  assert.equal(row(plan, 'water').heart, true, 'how much to drink is the doctor\'s to say');
});

test('what is kept of the health answers: only that the plan is gentle', () => {
  const { changes } = after({ ...ADULT, care: ['heart', 'pain'], areas: ['knees'] });
  assert.equal(changes.patch.health.setup.gentle, true);
  assert.doesNotMatch(JSON.stringify(changes.patch), /heart|knees|pain|care|areas/);
});

test('an age nobody gave: as an adult, with what is missing named; blood results wait for the date of birth', () => {
  const { plan, changes } = after({ goals: ['shape'], days: ['MO', 'TH'], labs: [{ test: 'b12', value: 300, at: NOW }] });
  assert.deepEqual([row(plan, 'food').next, row(plan, 'food').on, row(plan, 'food').missing], [null, false, ['born', 'height']]);
  assert.equal(row(plan, 'water').guess, true, 'worked out without a weight');
  assert.deepEqual([row(plan, 'labs'), changes.labs], [null, []]);
});

test('everything skipped: the app\'s own goals stand, nothing is planned', () => {
  const { plan, settings, library } = after({});
  assert.deepEqual([settings.goals.weeklyMinutes, settings.goals.strengthDays, settings.goals.weight], [150, 2, null]);
  assert.deepEqual(library.plans, []);
  assert.deepEqual(plan.rows.map((r) => r.id), ['goal', 'food', 'water', 'remind']);
  assert.equal(settings.health.setup.at, NOW);
});

test('switched off on "Your plan": no calorie goal and no food tile, water off Today, no week, no reminder', () => {
  const { settings, library, changes } = after({ ...ADULT, pick: { food: false, water: false, week: false, weight: false, vitamins: false }, remind: { train: false } });
  assert.deepEqual([settings.health.food.goalOff, ...['food', 'water', 'supplements'].map((id) => off(settings).includes(id))], [true, true, true, true]);
  assert.deepEqual([library.plans.length, settings.goals.weight, changes.supplements.length, settings.goals.reminders.days, settings.goals.weighIn.days], [0, null, 0, [], []]);
  assert.deepEqual(after({ ...ADULT, pick: { remind: false } }).changes.reminders, []);
});

test('changed on "Your plan": minutes, days, water, calories, times, a rest day; a day cannot become what the limits forbid', () => {
  const { plan, settings } = after({ ...ADULT, care: ['pain'], areas: ['knees'], week: { WE: 'rest', FR: 'run' },
    set: { minutes: 120, strengthDays: 1, waterMl: 2000, kcal: 1700, trainAt: '07:15' } });
  assert.deepEqual(row(plan, 'week').next.map((d) => d.day), ['MO'], 'sore knees: a run is not taken');
  assert.deepEqual([settings.goals.weeklyMinutes, settings.goals.strengthDays, settings.health.water.goalMl, settings.health.food.goalKcal, settings.goals.reminders.time],
    [120, 1, 2000, 1700, '07:15']);
  assert.equal(row(after({ ...ADULT, week: { FR: 'yoga' } }).plan, 'week').next.at(-1).kind, 'yoga');
});

test('water reminders: offered, off at first, and the rider\'s own hours once they want them', () => {
  assert.equal(after(ADULT).settings.health.water.remind, null);
  assert.deepEqual(after({ ...ADULT, remind: { water: true } }).settings.health.water.remind, { from: '08:00', to: '21:00', every: 120 });
});

test('a kind that was switched off comes back when the week uses it', () => {
  const settings = patchSettings(EMPTY, { activities: { outdoor: false, yoga: false } });
  assert.deepEqual(after(ADULT, { settings }).changes.patch.activities, { outdoor: true });
});

// ---- again ---------------------------------------------------------------------------------------------------------------

const USED = () => {
  const settings = patchSettings(EMPTY, { profile: { birthDate: '1980-02-02', sex: 'male', heightCm: 180, heightSet: true, weightKg: 84, lifestyle: 'mixed' },
    goals: { weeklyMinutes: 200, strengthDays: 3, reminders: { days: ['TU', 'SA'], time: '07:00' } }, health: { water: { ...EMPTY.health.water, goalMl: 2300 } } });
  const weights = withEntry({ entries: [] }, { id: 'w1', at: NOW - 9 * DAY, kg: 84 });
  const rule = { start: '2026-12-01', freq: 'week', every: 1, days: ['TU'], end: 'never' };
  const library = { ...emptyLibrary(), plans: [{ v: 1, id: 'mp-mine', name: 'Mine', paused: false, entries: [{ id: 'e1', what: { type: 'ride', sec: 1800 }, rule }] }] };
  return { settings, weights, library };
};

test('done again: nothing of the rider\'s own is replaced unless they say so; every row says now and new', () => {
  const used = USED();
  const start = startAnswers({ settings: used.settings, weights: used.weights, library: used.library, now: NOW });
  assert.deepEqual([start.birthDate, start.sex, start.heightCm, start.kg, start.care, start.labs], ['1980-02-02', 'male', 180, 84, [], []], 'filled in, but for health answers');
  const a = { ...start, goals: ['lose'], target: { kg: 80, rateKg: 0.5 }, days: ['MO', 'TH'], minutes: 20, often: 'some', known: 'some' };
  const { plan, changes, settings, library } = after(a, { ...used, again: true });
  assert.deepEqual([row(plan, 'goal').now, row(plan, 'goal').next, row(plan, 'goal').same], [{ minutes: 200, strengthDays: 3 }, { minutes: 200, strengthDays: 3 }, true]);
  const taken = makePlan({ ...a, pick: { week: true } }, env({ ...used, again: true }));
  assert.deepEqual([row(taken, 'goal').same, row(taken, 'goal').on], [false, false], 'with the new week its goal is offered, off at first');
  assert.equal(row(makePlan({ ...a, set: { minutes: 120 } }, env({ ...used, again: true })), 'goal').on, true, 'a number typed here is meant');
  assert.deepEqual([row(plan, 'week').now.map((p) => p.name), row(plan, 'week').on], [['Mine'], false]);
  assert.deepEqual([settings.goals.weeklyMinutes, settings.goals.strengthDays, settings.goals.reminders], [200, 3, { days: ['TU', 'SA'], time: '07:00' }]);
  assert.deepEqual([settings.health.water.goalMl, library.plans.map((p) => [p.name, p.paused])], [2300, [['Mine', false]]]);
  assert.equal(changes.weighIn, null, 'the same weight is not logged again');
  assert.equal(settings.goals.weight.kg, 80, 'what they answered now is taken');
  assert.deepEqual(off(settings), [], 'no tile goes away');
});

test('what can be told from the settings of somebody who never went through it is filled in', () => {
  const used = USED();
  const at = (days) => ({ startedAt: NOW - days * 86_400_000, type: 'strength', summary: { activeSec: 900 } });
  const start = (over, records = []) => startAnswers({ settings: patchSettings(used.settings, over), weights: used.weights, library: used.library, records, now: NOW });
  const none = start({});
  assert.deepEqual([none.days, none.often, none.life, none.fast, none.goals], [['TU', 'SA'], null, 'mixed', null, []], 'the days of the training reminder; nothing is made up');
  const goal = (kg) => ({ goals: { weight: { kg, by: 'date', date: '2027-06-01', rateKg: null, fromKg: 86, fromAt: NOW } } });
  assert.deepEqual([start(goal(78)).goals, start(goal(90)).goals, start(goal(84)).goals], [['lose'], ['gain'], []]);
  assert.equal(start({ profile: { lifestyle: 'sit' } }).life, null, 'what the app starts with is no answer');
  assert.equal(start({ health: { fasting: { ...EMPTY.health.fasting, plan: '16:8', noted: true } } }).fast, '16:8');
  assert.equal(start({ health: { tiles: { order: [], off: ['fasting'] } } }).fast, 'no');
  assert.deepEqual([[0], [0, 3, 7, 10], Array.from({ length: 12 }, (_, i) => i * 2), Array.from({ length: 20 }, (_, i) => i)].map((days) => start({}, days.map(at)).often),
    [null, 'some', 'regular', 'daily'], 'less than one a week says nothing: they may train without the app');
});

test('done again, the new week taken: the old plan is switched off, not deleted; the setup\'s own plan gives way by itself', () => {
  const used = USED();
  const a = { ...startAnswers({ ...used, now: NOW }), goals: ['shape'], days: ['MO', 'TH'], minutes: 20, pick: { week: true, goal: true } };
  const first = after(a, { ...used, again: true });
  assert.deepEqual(first.library.plans.map((p) => [p.name, p.paused]), [['My week', false], ['Mine', true]]);
  assert.equal(first.settings.goals.reminders.time, '07:00', 'the time they chose stays');
  const next = after({ ...a, days: ['TU', 'FR'], pick: {} }, { settings: first.settings, weights: used.weights, library: first.library, again: true });
  assert.equal(row(next.plan, 'week').on, true, 'only the setup\'s own plan is active: a new week takes its place');
  assert.deepEqual(next.library.plans.map((p) => [p.name, p.paused]), [['My week 2', false], ['My week', true], ['Mine', true]]);
});

/** The app some weeks after a first setup, and the second one as it opens (`next()`: Next to the end; `next({ … })`: what was changed). */
function later(answers, o = {}) {
  const first = after(answers, o);
  const now = NOW + 30 * DAY;
  const weights = { entries: first.changes.weighIn ? [first.changes.weighIn] : [] };
  const have = { settings: first.settings, library: first.library, weights, now, again: true };
  const open = startAnswers(have);
  const next = (over = {}, more = {}) => makePlan({ ...startAnswers({ ...have, ...more }), ...over }, env({ ...have, ...more }));
  const save = (plan) => setupChanges(plan, { ...have, rnd: () => 0.5 });
  return { ...first, have, open, next, save };
}
const KNEES = Object.freeze({ ...ADULT, goals: ['shape'], target: null, care: ['pain'], areas: ['knees'], likes: ['strength', 'walk'] });
const state = (plan) => (({ on, stays, unsure }) => ({ on, stays, unsure }))(row(plan, 'week'));
const loads = (plan, area) => moves(plan).some((ex) => limitsOf({ areas: [area] }).out.has(ex));

test('sore knees, done again: what was left out never comes back by tapping Next', () => {
  const { plan, settings, library, have, next, save } = later(KNEES);
  assert.ok(!loads(plan, 'knees') && plan.week.workouts.length > 0);
  assert.equal(settings.health.setup.leftOut, true, 'that something was left out is kept');
  assert.doesNotMatch(JSON.stringify([settings, library.plans]), /knee|pain\b|areas|care"/i, 'not what, not why');
  assert.deepEqual(state(next()), { on: false, stays: true, unsure: true }, 'Next to the end: last time\'s week goes on');
  assert.ok(loads(next(), 'knees'), 'the week that is not taken could hold it: nobody knows better');
  for (const over of [{ days: ['TU', 'TH', 'SA'] }, { goals: ['muscle'] }, { minutes: 60 }, { gear: ['dumbbell'] }, { often: 'regular', known: 'well' }, { likes: ['run'] }]) {
    assert.deepEqual(state(next(over)), { on: false, stays: false, unsure: true }, `${JSON.stringify(over)}: a new week, but not by itself`);
    assert.equal(save(next(over)).library.plan, null);
  }
  const paused = { ...library, plans: library.plans.map((p) => ({ ...p, paused: true })) };
  assert.equal(row(next({}, { library: paused }), 'week').on, false, 'and not with the old plan switched off');
  assert.equal(weekQuestion({ ...next().answers }, { ...have, lang: 'en', nameOf }), null, 'no AI is asked for one either');
  const byHand = next({ days: ['TU', 'TH'], pick: { week: true } });
  assert.deepEqual(state(byHand), { on: true, stays: false, unsure: true }, 'the rider can switch it on; its card says what is missing');
  assert.equal(save(byHand).patch.health.setup.leftOut, true, 'and the next setup asks again');

  // the question has its answer again
  assert.deepEqual(state(next({ care: ['pain'], areas: ['knees'] })), { on: false, stays: true, unsure: false }, 'the same knees: their week goes on');
  const days = next({ care: ['pain'], areas: ['knees'], days: ['TU', 'TH', 'SA'] });
  assert.deepEqual([state(days), loads(days, 'knees')], [{ on: true, stays: false, unsure: false }, false]);
  const neck = next({ care: ['pain'], areas: ['neck'] });
  assert.deepEqual([state(neck), loads(neck, 'neck')], [{ on: true, stays: false, unsure: false }, false], 'something else hurts, and the old week strains it: a new one');
  const well = next({ care: ['none'] });
  assert.deepEqual([state(well), save(well).patch.health.setup.leftOut], [{ on: true, stays: false, unsure: false }, false], 'nothing hurts any more');
});

test('pain without saying where spares every place, the first time and the second', () => {
  const all = { ...KNEES, areas: [], likes: ['strength', 'run', 'walk'] };
  const first = later(all);
  for (const area of PAIN_AREAS) assert.ok(!loads(first.plan, area), area);
  assert.ok(first.plan.week.days.every((d) => d.kind !== 'run') && first.settings.health.setup.leftOut);
  const second = later(KNEES).next({ care: ['pain'], days: ['TU', 'TH', 'SA'] });   // ticked again, the place forgotten
  assert.deepEqual([state(second), loads(second, 'knees')], [{ on: true, stays: false, unsure: false }, false]);
});

test('a week turned down: the old one is not said to go on from these answers the next time', () => {
  const again = (first, over) => {
    const turned = first.next({ ...over, pick: { week: false } });
    assert.deepEqual(state(turned), { on: false, stays: false, unsure: false });
    const c = first.save(turned);
    const settings = patchSettings(first.settings, c.patch);
    assert.equal(settings.health.setup.plan, null);
    const have = { ...first.have, settings };
    return state(makePlan(startAnswers(have), env(have)));
  };
  assert.deepEqual(again(later(ADULT), { days: ['TU', 'TH', 'SA'] }), { on: false, stays: false, unsure: false }, 'the days said are not its days: the new week is offered, off, as beside any plan of one\'s own');
  assert.deepEqual(again(later(ADULT), { care: ['heart'] }), { on: false, stays: false, unsure: false }, 'and it is not gentle');
  assert.deepEqual(again(later(ADULT), { care: ['pain'], areas: ['knees'] }), { on: false, stays: false, unsure: true }, 'nor spares the knees: its card asks for them');
});

test('what else leaves exercises out asks again too; what only makes a plan gentle is kept as gentle', () => {
  const flags = (o) => (({ leftOut, gentle }) => [leftOut, gentle])(later({ ...KNEES, areas: [], ...o }).settings.health.setup);
  assert.deepEqual([flags({ care: ['pregnant'] }), flags({ care: ['operation'] }), flags({ care: ['heart'] }), flags({ care: ['none'] }), flags({ care: [] }), flags({ care: ['pain'] })],
    [[true, true], [true, true], [false, true], [false, false], [false, false], [true, false]]);
  const operated = later({ ...KNEES, care: ['operation'], areas: [] });
  assert.deepEqual([state(operated.next()), state(operated.next({ days: ['MO', 'TH'] }))], [{ on: false, stays: true, unsure: true }, { on: false, stays: false, unsure: true }]);
  assert.deepEqual(state(later({ ...KNEES, care: ['heart'], areas: [] }).next({ days: ['MO', 'TH'] })), { on: true, stays: false, unsure: false }, 'gentle is known, so a new week is gentle');
});

test('done again and nothing changed: last time\'s week goes on as it stands, also changed by hand', () => {
  const people = { ADULT, TEEN, heart: { ...ADULT, care: ['heart'], target: null }, short: { ...ADULT, often: null, known: null, gear: [], likes: [] },
    restart: { ...ADULT, goals: ['restart'], breakLen: 'year' }, chosen: { ...ADULT, week: { MO: 'yoga' } } };
  for (const [name, answers] of Object.entries(people)) {
    const { settings, library, next, save } = later(answers);
    const plan = next();
    assert.deepEqual(state(plan), { on: false, stays: true, unsure: false }, name);
    assert.ok(row(plan, 'goal').same, `${name}: the weekly goal stays with it`);
    const c = save(plan);
    const same = structuredClone(library);
    assert.equal(intoLibrary(same, c.library), true);
    assert.deepEqual(same, library, `${name}: no second week, nothing switched off, no easy weeks again`);
    assert.deepEqual([c.patch.health.setup.plan, c.patch.goals.weeklyMinutes ?? settings.goals.weeklyMinutes], [library.plans[0].id, settings.goals.weeklyMinutes], name);
  }
  const { library, have, open, next, save } = later(ADULT);
  const main = library.workouts[0].blocks.find((b) => b.kind === 'main');
  main.items = main.items.slice(1);   // changed by hand
  assert.deepEqual(state(next()), { on: false, stays: true, unsure: false }, 'a workout changed by hand does not come back in its old form');
  assert.deepEqual(state(next({ likes: [...open.likes].reverse(), days: [...open.days].reverse() })), { on: false, stays: true, unsure: false }, 'the same said in another order');
  const records = Array.from({ length: 14 }, (_, i) => ({ startedAt: have.now - i * 2 * DAY, type: 'strength', summary: { activeSec: 1200 } }));
  const trained = later({ ...ADULT, often: null }).next({}, { records });
  assert.deepEqual([trained.answers.often, state(trained).stays], ['regular', true], 'what they did since then is filled in, and is no change of theirs');
  const anew = next({ pick: { week: true } });
  assert.deepEqual([state(anew), save(anew).library.plan.name, save(anew).library.pause], [{ on: true, stays: true, unsure: false }, 'My week 2', [library.plans[0].id]], 'asked for, it begins again');
});

test('done again with a new week: a weekly goal the setup made goes along, one the rider changed stays until they say so', () => {
  const goal = (plan) => (({ now, next, on, same }) => ({ now, next, on, same }))(row(plan, 'goal'));
  const two = { ...ADULT, days: ['MO', 'TH'], minutes: 20 };
  const { settings, have, next, save } = later(two);
  const before = { minutes: settings.goals.weeklyMinutes, strengthDays: settings.goals.strengthDays };
  assert.deepEqual(settings.health.setup.weekly, before, 'what the setup worked out is kept, so that it knows its own again');
  const more = next({ days: ['MO', 'WE', 'FR'] });
  const { goalMinutes, strengthDays } = more.week;
  assert.ok(goalMinutes > before.minutes);
  assert.deepEqual(goal(more), { now: before, next: { minutes: goalMinutes, strengthDays }, on: true, same: false }, 'one day more: the goal of the new week, on');
  assert.deepEqual([save(more).patch.goals.weeklyMinutes, save(more).patch.health.setup.weekly], [goalMinutes, { minutes: goalMinutes, strengthDays }]);

  // the week goes on, or is turned down: the goal stays with it, and is still the setup's
  for (const over of [{}, { days: ['MO', 'WE', 'FR'], pick: { week: false } }]) {
    assert.deepEqual(goal(next(over)), { now: before, next: before, on: true, same: true }, JSON.stringify(over));
    assert.deepEqual(save(next(over)).patch.health.setup.weekly, before);
  }
  // the new goal turned down: from then on the old one is the rider's own
  const kept = save(next({ days: ['MO', 'WE', 'FR'], pick: { goal: false } })).patch;
  assert.deepEqual([kept.goals.weeklyMinutes, kept.health.setup.weekly], [undefined, null]);

  // changed by the rider since, in the app or on "Your plan" itself
  const own = { settings: patchSettings(settings, { goals: { weeklyMinutes: 90 } }) };
  assert.deepEqual([goal(next({ days: ['MO', 'WE', 'FR'] }, own)).on, goal(next({ days: ['MO', 'WE', 'FR'], pick: { goal: true } }, own)).on], [false, true]);
  assert.equal(setupChanges(next({}, own), { ...have, ...own, rnd: () => 0.5 }).patch.health.setup.weekly, null, 'saved again without a word about it: it stays the rider\'s');
  assert.deepEqual(setupChanges(next({ days: ['MO', 'WE', 'FR'], pick: { goal: true } }, own), { ...have, ...own, rnd: () => 0.5 }).patch.health.setup.weekly, { minutes: goalMinutes, strengthDays }, 'taken: the setup\'s again');
  const typed = later({ ...two, set: { minutes: 100 } });
  assert.deepEqual([typed.settings.goals.weeklyMinutes, typed.settings.health.setup.weekly, goal(typed.next({ days: ['MO', 'WE', 'FR'] })).on], [100, null, false], 'a number typed on "Your plan" is theirs');
  const equal = { settings: patchSettings(settings, { goals: { weeklyMinutes: goalMinutes, strengthDays } }) };
  assert.equal(setupChanges(next({ days: ['MO', 'WE', 'FR'] }, equal), { ...have, ...equal, rnd: () => 0.5 }).patch.health.setup.weekly, null, 'the same number by chance is still theirs');

  assert.deepEqual([{ minutes: 60, strengthDays: 2, x: 1 }, { minutes: '60', strengthDays: 2 }, 'x', null].map((weekly) => validateSetupSettings({ weekly }).weekly), [{ minutes: 60, strengthDays: 2 }, null, null, null]);
});

test('done again with something changed that a week is made from: the new week is on', () => {
  const { library, next } = later(ADULT);
  for (const over of [{ goals: ['move', 'lose'] }, { days: ['TU', 'FR'] }, { minutes: 45 }, { likes: ['yoga'] }, { often: 'some' }, { known: 'some' }, { breakLen: 'months' }, { gear: ['band'] }, { care: ['heart'] },
    { care: ['pain'], areas: ['back'] }, { week: { MO: 'yoga' } }]) assert.deepEqual(state(next(over)), { on: true, stays: false, unsure: false }, JSON.stringify(over));
  for (const over of [{ care: ['none'] }, { wake: '05:30' }, { diet: 'veggie' }, { kg: 80 }, { set: { waterMl: 2500 } }, { target: { kg: 76, rateKg: 0.25 } }]) {
    assert.equal(state(next(over)).stays, true, `${JSON.stringify(over)}: not what a week is made from`);
  }
  const own = { ...library, plans: [...library.plans, { ...USED().library.plans[0] }] };
  assert.equal(state(next({ days: ['TU', 'FR'] }, { library: own })).on, false, 'a plan of the rider\'s own is on too: not by itself');
});

test('a plan against what hurts: its exercises, its runs, the parts of a session', () => {
  const plan = (what) => ({ entries: [{ id: 'e1', what }] });
  const library = { workouts: [{ id: 'sw-own', blocks: [{ kind: 'main', items: [{ ex: 'plank' }, { ex: 'x-my-own' }] }] }], outdoor: [{ id: 'myo-1', sport: 'run' }],
    combos: [{ id: 'cm-1', parts: [{ type: 'bike', id: 'b' }, { type: 'strength', id: 'sw-own' }] }] };
  const spares = (what, o) => planSpares(plan(what), { library, limits: limitsOf(o) });
  const [own, run, session, ride, yoga] = [{ type: 'strength', id: 'sw-own' }, { type: 'outdoor', id: 'myo-1' }, { type: 'session', id: 'cm-1' }, { type: 'ride', sec: 900 }, { type: 'strength', id: 'st-yoga-flow' }];
  assert.deepEqual([own, run, session, ride, yoga].map((w) => spares(w, { areas: ['wrists'] })), [false, true, false, true, false]);
  assert.deepEqual([own, run, session, ride, yoga].map((w) => spares(w, { areas: ['knees'] })), [true, false, true, true, false]);
  assert.deepEqual([own, run, session, ride, { type: 'outdoor', id: 'ow-brisk-walk' }].map((w) => spares(w, { walkOnly: true })), [false, false, false, false, true]);
});

test('a full library: the week is not offered, and says why', () => {
  const used = USED();
  const plans = Array.from({ length: 20 }, (_, i) => ({ ...used.library.plans[0], id: `mp-p${i}`, name: `Plan ${i}`, paused: true }));
  const plan = makePlan({ ...ADULT, pick: { week: true } }, env({ library: { ...used.library, plans } }));
  assert.deepEqual([row(plan, 'week').full, row(plan, 'week').on], ['plans', false]);
});

test('in use: anything the rider did or chose; a fresh app is not', () => {
  assert.equal(inUse({ settings: EMPTY }), false);
  assert.equal(inUse({ settings: patchSettings(EMPTY, { profile: { weightKg: 60, birthDate: '1990-01-01' }, units: 'imperial' }) }), false, 'the old first start\'s questions alone');
  for (const o of [USED(), { settings: EMPTY, records: [{}] }, { settings: EMPTY, supplements: [{}] }, { settings: patchSettings(EMPTY, { goals: { strengthDays: 1 } }) },
    { settings: patchSettings(EMPTY, { health: { water: { ...EMPTY.health.water, goalMl: 2000 } } }) }]) assert.equal(inUse(o), true);
});

// ---- the draft, blood results --------------------------------------------------------------------------------------------

test('the draft: the first setup waits, one begun again is gone after a day; junk is no draft', () => {
  const draft = { v: 1, at: NOW - 3 * DAY, again: false, step: 'days', answers: ADULT };
  assert.deepEqual([cleanDraft(draft, NOW).step, cleanDraft(draft, NOW).answers.kg], ['days', 82]);
  assert.equal(cleanDraft({ ...draft, again: true }, NOW), null);
  assert.equal(cleanDraft({ ...draft, again: true, at: NOW - 3_600_000 }, NOW).again, true);
  for (const junk of [null, 'x', {}, { ...draft, step: 'x' }, { ...draft, at: 'x' }]) assert.equal(cleanDraft(junk, NOW), null);
});

test('blood results: the paper\'s value, unit and range, as typed; below, inside or above — nothing without a range', () => {
  const lab = (o) => cleanLab({ id: 'b1', at: NOW, test: 'vitD', value: 18.25, unit: ' ng/mL ', low: 30, high: 100, ...o });
  assert.deepEqual(lab(), { id: 'b1', at: NOW, test: 'vitD', name: '', value: 18.25, unit: 'ng/mL', low: 30, high: 100 });
  assert.deepEqual([labState(lab()), labState(lab({ value: 30 })), labState(lab({ value: 100.1 })), labState(lab({ low: null, high: null })),
    labState(lab({ low: null, value: 5 }))], ['below', 'inside', 'above', null, 'inside']);
  assert.deepEqual([lab({ low: 100, high: 30 }).low, lab({ value: -1 }), lab({ value: '18' }), lab({ test: 'own' }), lab({ test: 'own', name: ' HbA1c ' }).name],
    [null, null, null, null, 'HbA1c']);
  const list = [lab({ id: '1', at: 1 }), lab({ id: '2', test: 'own', name: 'Zinc' }), lab({ id: '3', test: 'b12' }), lab({ id: '4', value: 40 })];
  assert.deepEqual(latestLabs(list).map((e) => e.id), ['4', '3', '2']);
});

test('every reminder of the plan is one the app can post', () => {
  for (const r of row(makePlan(ADULT, env()), 'remind').items) assert.ok(REMINDERS.includes(r.id));
});
