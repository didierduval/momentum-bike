// The first training week of the setup (4.9, ARCHITECTURE §10 D72, docs/health/setup.md): which kind of workout stands on
// which day, what is left out when something hurts, in pregnancy, after an operation and under 18, how long a workout gets
// and how it grows, how many rounds it may have, its name in three languages, the plan it makes, and what an AI's week
// must pass. All people are made up.
// Run: node --test tests/setup-week-4-9.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JUMPING } from '../js/core/ai-workout.js';
import { ASK_PARTS, askLines, weekFrom, weekSchema } from '../js/core/ai-week.js';
import { CATALOGUE, exerciseById } from '../js/core/exercises.js';
import { DAY_CODES, upNext, validatePlan } from '../js/core/my-plans.js';
import { EASY_WEEKS, PAIN_AREAS, WEEK_KINDS, allowedExercises, buildWeek, kindsFor, limitsOf, oneRoundLess, roundsMax, strengthPossible, strengthWorkout,
  weekKinds } from '../js/core/setup-week.js';
import { SETUP_GOALS, SETUP_MINUTES } from '../js/core/setup-settings.js';
import { estimateSec, oneMoreRound, validateStrengthWorkout } from '../js/core/strength.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';

const NOW = new Date(2026, 11, 14, 9).getTime();   // a Monday
const TODAY = '2026-12-14';
const nameOf = (key, p) => (p ? `${key} ${p.n}` : key);
const FREE = limitsOf();
const kindsOf = (o) => weekKinds({ goals: ['shape'], days: ['MO', 'WE', 'FR'], limits: FREE, level: 1, today: TODAY, ...o });
const weekOf = (o) => buildWeek({ kinds: kindsOf(o), minutes: 30, level: 1, goals: ['shape'], limits: FREE, now: NOW, lang: 'en', planName: 'My week', nameOf, ...o });
const movesOf = (w) => w.blocks.flatMap((b) => b.items.map((it) => it.ex));
const mainOf = (w) => w.blocks.find((b) => b.kind === 'main');
/** Rounds of a circuit, sets of one exercise in a "sets" block. */
const roundsOf = (b) => (b.format === 'sets' ? Math.max(...b.items.map((it) => it.sets)) : b.rounds);
const minutesOf = (w) => estimateSec(w) / 60;
/** What may hurt or need care: nothing, each part alone, two of them, pregnancy, a gentle plan. */
const LIMITS = Object.freeze([{}, ...PAIN_AREAS.map((a) => ({ areas: [a] })), { areas: ['knees', 'back'] }, { areas: PAIN_AREAS }, { gentle: true }, { pregnant: true, gentle: true },
  { pregnant: true, gentle: true, areas: ['wrists'] }]);
/** Every choice of days. */
const ALL_DAYS = Array.from({ length: 127 }, (_, i) => DAY_CODES.filter((__, d) => (i + 1) & (2 ** d)));
const apart = (a, b) => ![1, 6].includes(Math.abs(DAY_CODES.indexOf(a) - DAY_CODES.indexOf(b)));

test('the lists of the rules name exercises that exist; every sore part has one, jumps stay with the legs and the back', () => {
  const src = readFileSync(new URL('../js/core/setup-week.js', import.meta.url), 'utf8');
  const ids = new Set(CATALOGUE.map((x) => x.id));
  const lists = src.slice(src.indexOf('const LOADS'), src.indexOf('const list = ')) + src.slice(src.indexOf('const SLOTS'), src.indexOf('/** The longest strength workout'));
  const named = [...lists.matchAll(/'([a-z]+(?:-[a-z]+)+|superman|plank|teaser|cobra|crunch|swimming|burpee)'/g)].map((m) => m[1]);
  assert.ok(named.length > 150);
  assert.deepEqual([...new Set(named)].filter((id) => !ids.has(id)), []);
  for (const area of PAIN_AREAS) assert.ok(limitsOf({ areas: [area] }).out.size >= 10, area);
  for (const area of ['knees', 'back', 'hips', 'ankles']) {
    const l = limitsOf({ areas: [area] });
    assert.ok(l.noRun && l.impact && JUMPING.every((id) => l.out.has(id)), area);
  }
  assert.equal(limitsOf({ areas: ['wrists'] }).noRun, false, 'a sore wrist does not stop a run');
  assert.equal(limitsOf({ areas: ['tail'] }).out.size, 0, 'an unknown part changes nothing');
});

test('any days, any goal: every chosen day gets a kind, and strength days never stand side by side, Sunday and Monday neither', () => {
  for (const days of ALL_DAYS) {
    for (const goal of SETUP_GOALS) {
      const kinds = kindsOf({ goals: [goal], days });
      assert.deepEqual(Object.keys(kinds), days, goal);
      const strong = days.filter((d) => kinds[d] === 'strength');
      assert.ok(strong.every((a, i) => strong.every((b, j) => i === j || apart(a, b))), `${goal} ${days}: ${JSON.stringify(kinds)}`);
      assert.ok(Object.values(kinds).every((k) => WEEK_KINDS.includes(k)));
    }
  }
});

test('the goal leads, what the rider likes follows', () => {
  const count = (o) => Object.values(kindsOf(o)).reduce((c, k) => ({ ...c, [k]: (c[k] ?? 0) + 1 }), {});
  assert.deepEqual(count({ goals: ['muscle'] }), { strength: 3 });
  assert.deepEqual(count({ goals: ['lose'] }), { strength: 2, walk: 1 });
  assert.deepEqual(count({ goals: ['endurance'], likes: ['run'], level: 2 }), { run: 2, strength: 1 });
  assert.deepEqual(count({ goals: ['flex'], likes: ['yoga'] }), { yoga: 2, strength: 1 });
  assert.deepEqual(count({ goals: ['shape'], likes: ['yoga'], days: ['TU', 'TH'] }), { yoga: 2 }, 'two days and only yoga: yoga');
  assert.deepEqual(count({ goals: ['shape'], likes: ['strength'] }), { strength: 2, walk: 1 }, 'only strength: one walk stays, for the heart');
  assert.deepEqual(count({ goals: ['muscle', 'endurance'], likes: ['run', 'strength'] }), { strength: 2, run: 1 }, 'the second goal gets a day');
  assert.deepEqual(count({ goals: ['move'], older: true }), { strength: 2, walk: 1 }, 'from 65 on: strength on two days');
  assert.equal(count({ days: DAY_CODES, goals: ['muscle'] }).strength, 3, 'seven days: three of them for the muscles');
});

test('limits: no run where none should be, two strength days when gentle, only walks after an operation', () => {
  const runner = { goals: ['endurance'], likes: ['run'], days: DAY_CODES, level: 3 };
  assert.ok(Object.values(kindsOf(runner)).includes('run'));
  for (const limits of [limitsOf({ areas: ['knees'] }), limitsOf({ gentle: true }), limitsOf({ noRun: true })]) {
    assert.ok(!Object.values(kindsOf({ ...runner, limits })).includes('run'));
    assert.ok(!kindsFor({ limits }).includes('run'));
  }
  const gentle = Object.values(kindsOf({ goals: ['muscle'], days: DAY_CODES, limits: limitsOf({ gentle: true }) }));
  assert.equal(gentle.filter((k) => k === 'strength').length, 2);
  const rest = limitsOf({ gentle: true, walkOnly: true });
  assert.deepEqual([...new Set(Object.values(kindsOf({ goals: ['muscle'], likes: ['yoga', 'strength'], days: DAY_CODES, limits: rest })))], ['walk']);
  assert.deepEqual(kindsFor({ limits: rest }), ['walk']);
  assert.deepEqual(Object.values(kindsOf({ likes: ['walk', 'bike'], goals: ['endurance'], limits: limitsOf({ areas: ['knees'] }) })).filter((k) => k !== 'strength'),
    ['bike', 'walk'], 'sore knees: the bike comes before the walk');
});

test('the exercises: own equipment only, body weight and bands under 18 and in a gentle plan', () => {
  const gear = { kinds: ['dumbbell', 'kettlebell', 'band'] };
  const equip = (o) => new Set(allowedExercises({ ...gear, limits: FREE, ...o }).map((x) => [x.equip, ...x.equipAlt].find((k) => ['none', 'band'].includes(k)) ?? x.equip));
  assert.ok(equip({}).has('dumbbell') && equip({}).has('kettlebell'));
  for (const o of [{ minor: true }, { limits: limitsOf({ gentle: true }) }]) assert.deepEqual([...equip(o)].sort(), ['band', 'none']);
  assert.ok(allowedExercises({ limits: FREE }).every((x) => [x.equip, ...x.equipAlt].includes('none')), 'nothing said: body weight');
  const pregnant = allowedExercises({ limits: limitsOf({ pregnant: true, gentle: true }) }).map((x) => x.id);
  for (const id of ['glute-bridge', 'dead-bug', 'crunch', 'superman', 'tree-pose', 'burpee']) assert.ok(!pregnant.includes(id), id);
});

test('a strength workout: valid, near the time asked for, nothing the limits leave out; a beginner never over half an hour', () => {
  for (const areas of [[], ...PAIN_AREAS.map((a) => [a])]) {
    for (const level of [1, 2, 3]) {
      for (const minutes of [10, 15, 20, 30, 45, 60]) {
        for (const goals of [['shape'], ['muscle'], ['lose']]) {
          const limits = limitsOf({ areas });
          const gear = { kinds: ['band', 'dumbbell'], props: ['mat', 'chair', 'bench'] };
          const w = strengthWorkout('A', { limits, level, goals, minutes, allowed: allowedExercises({ kinds: gear.kinds, limits }), props: gear.props,
            id: 'sw-a', name: 'A', lang: 'en' });
          const what = `${areas} level ${level} ${minutes} min ${goals}`;
          assert.ok(w, what);
          assert.deepEqual(validateStrengthWorkout(structuredClone(w)), w, what);
          assert.ok(movesOf(w).every((id) => !limits.out.has(id)), what);
          const most = Math.min(minutes, { 1: 30, 2: goals[0] === 'muscle' ? 60 : 40, 3: goals[0] === 'muscle' ? 60 : 45 }[level]);
          assert.ok(estimateSec(w) / 60 <= Math.max(most * 1.1, most + 2.5), `${what}: ${Math.round(estimateSec(w) / 60)} min`);
          assert.ok(w.blocks.flatMap((b) => b.items).every((it) => it.load === null || 'bandLevel' in it.load), 'a weight is the rider\'s to choose');
        }
      }
    }
  }
  assert.equal(strengthWorkout('A', { limits: limitsOf({ areas: PAIN_AREAS }), level: 1, goals: ['shape'], minutes: 20,
    allowed: allowedExercises({ limits: limitsOf({ areas: PAIN_AREAS }) }), id: 'sw-a', name: 'A', lang: 'en' }), null, 'everything hurts: none');
  assert.equal(strengthPossible({ limits: limitsOf({ areas: PAIN_AREAS }), level: 1 }), false);
});

test('the week: A and B in turn, a beginner starts with a round less for two weeks, the plan is valid and starts today', () => {
  const w = weekOf({ goals: ['muscle'] });
  assert.deepEqual(w.days.map((d) => d.name), ['fullA', 'fullB', 'fullA']);
  assert.equal(w.workouts.length, 2);
  assert.ok(!movesOf(w.workouts[1]).some((id) => w.workouts[0].blocks.filter((b) => b.kind === 'main').some((b) => b.items.some((it) => it.ex === id))
    && w.workouts[1].blocks.find((b) => b.kind === 'main').items.some((it) => it.ex === id) && exerciseById(id).equip === 'band'), 'B is not A again');
  assert.deepEqual(validatePlan(structuredClone(w.plan)), w.plan);
  const grown = weekOf({ goals: ['muscle'], progress: true });
  assert.ok(grown.easyStart);
  assert.deepEqual(grown.plan.entries.filter((e) => e.more === 1).map((e) => e.rule.start), ['2026-12-28', '2026-12-28'], `after ${EASY_WEEKS} weeks`);
  assert.ok(estimateSec(grown.workouts[0]) < estimateSec(w.workouts[0]));
  const main = (x) => x.blocks.find((b) => b.kind === 'main').rounds;
  assert.equal(main(grown.workouts[0]), main(w.workouts[0]) - 1);
  assert.equal(grown.days.length, 3, 'a day shows once, whatever the plan needs to make it grow');
});

test('the weekly goal: what the week counts, never more; Up next finds the first workout on its day', () => {
  for (const goals of SETUP_GOALS.map((g) => [g])) {
    for (const minutes of [10, 20, 45]) {
      const w = weekOf({ goals, minutes, days: ['MO', 'TU', 'TH', 'SA'], likes: ['walk', 'bike', 'yoga', 'strength'] });
      assert.ok(w.goalMinutes >= 30 && w.goalMinutes % 10 === 0, `${goals} ${minutes}`);
      const sum = w.days.reduce((s, d) => s + d.sec, 0) / 60;
      assert.ok(w.goalMinutes <= Math.max(30, sum), `${goals} ${minutes}: ${w.goalMinutes} of ${sum}`);
    }
  }
  const w = weekOf({ goals: ['lose'] });
  const lookups = { bikeOn: true, strength: (id) => w.workouts.find((x) => x.id === id) ?? null, outdoor: (id) => w.outdoor.find((x) => x.id === id) ?? null };
  const next = upNext({ plans: [w.plan], records: [], now: NOW, lookups });
  assert.deepEqual([next.kind, next.entry.what], ['today', w.days[0].what]);
  const tuesday = upNext({ plans: [w.plan], records: [], now: NOW + 86_400_000, lookups });
  assert.deepEqual([tuesday.kind, tuesday.ahead, tuesday.entry.what], ['next', 1, w.days[1].what]);
});

test('a week made again: the same workouts are used again, not copied; names of plans stay apart', () => {
  const first = weekOf({ goals: ['lose'] });
  const library = { workouts: first.workouts, outdoor: first.outdoor, plans: [first.plan] };
  const again = weekOf({ goals: ['lose'], library });
  assert.deepEqual([again.workouts, again.outdoor], [[], []]);
  assert.deepEqual(again.days.map((d) => d.id), first.days.map((d) => d.id));
  for (const w of [first, again]) for (const d of w.days) assert.equal(d.workout?.id ?? null, d.what.type === 'strength' ? d.id : null, `${d.day} ${d.kind}: its exercises come with it, also when the workout is not new`);
  assert.notEqual(again.plan.id, first.plan.id);
  assert.notEqual(again.plan.name, first.plan.name);
});

test('rounds and sets: three at most for who starts, four and five after that, two in a gentle plan; time left goes into more moves', () => {
  assert.deepEqual([1, 2, 3].map((level) => [roundsMax({ level }), roundsMax({ level, gentle: true })]), [[3, 2], [4, 2], [5, 2]]);
  const gears = [{ kinds: [], props: [] }, { kinds: ['band'], props: ['mat', 'door'] }, { kinds: ['dumbbell'], props: ['mat', 'chair', 'bench'] }];
  for (const o of LIMITS) {
    for (const level of o.gentle ? [1] : [1, 2, 3]) {
      for (const goals of [['shape'], ['muscle'], ['lose']]) {
        for (const gear of gears) {
          for (const minutes of SETUP_MINUTES) {
            const limits = limitsOf(o);
            const what = `${JSON.stringify(o)} level ${level} ${minutes} min ${goals} ${gear.kinds}`;
            const made = (which) => strengthWorkout(which, { limits, level, goals, minutes, allowed: allowedExercises({ kinds: gear.kinds, limits }), props: gear.props, id: 'sw-a', name: 'A', lang: 'en' });
            for (const w of [made('A'), made('B')].filter(Boolean)) {
              const main = mainOf(w);
              assert.ok(w.blocks.every((b) => roundsOf(b) <= roundsMax({ level, gentle: limits.gentle })), `${what}: ${roundsOf(main)} rounds`);
              assert.ok(main.items.length <= 8 && new Set(movesOf({ blocks: [main] })).size === main.items.length, `${what}: ${main.items.length} moves, each once`);
            }
          }
        }
      }
    }
  }
  const beginner = (o = {}) => weekOf({ goals: ['lose'], progress: true, ...o });
  for (const w of [beginner(), beginner({ limits: limitsOf({ areas: ['knees'] }) }), beginner({ minutes: 60 }), beginner({ goals: ['muscle'], minutes: 60 })]) {
    assert.ok(w.easyStart);
    for (const x of w.workouts) assert.deepEqual([roundsOf(mainOf(x)), roundsOf(mainOf(oneMoreRound(x, 1)))], [2, 3], 'two rounds for two weeks, then three');
  }
  assert.equal(mainOf(beginner().workouts[0]).items.length, 8, 'half an hour: eight exercises');
  assert.ok(minutesOf(oneMoreRound(beginner().workouts[0], 1)) >= 27, 'and half an hour it is, from the third week on');
  const strong = weekOf({ goals: ['muscle'], level: 2, minutes: 60 });
  assert.deepEqual(strong.workouts.map((w) => [mainOf(w).format, roundsOf(mainOf(w)), mainOf(w).items.length]), [['sets', 4, 8], ['sets', 4, 8]], 'four sets of eight, not six of five');
  const gentle = weekOf({ limits: limitsOf({ gentle: true }), minutes: 60, progress: false });
  assert.ok(!gentle.easyStart && gentle.workouts.every((w) => roundsOf(mainOf(w)) === 2 && minutesOf(w) <= 22));
});

test('stretching, yoga and Pilates come near the minutes asked for: again and again, three rounds at most, two in a gentle plan', () => {
  const day = (kind, minutes, o = {}) => {
    const w = weekOf({ kinds: { MO: kind }, minutes, limits: limitsOf(o) });
    const d = w.days[0];
    return { ...d, min: d.sec / 60, rounds: w.workouts[0]?.blocks[0].rounds ?? null };   // null: the app's own routine as it stands
  };
  assert.deepEqual([15, 30, 45, 60].map((m) => Math.round(day('yoga', m).min)), [15, 29, 44, 44]);
  assert.deepEqual([15, 30, 45, 60].map((m) => Math.round(day('stretch', m).min)), [13, 26, 39, 39]);
  assert.deepEqual([10, 15, 30, 60].map((m) => Math.round(day('pilates', m).min)), [8, 16, 25, 25]);
  assert.deepEqual([day('yoga', 15).key, day('yoga', 30).key, day('yoga', 30).name], ['sw.st-yoga-flow.name', null, 'yoga']);
  for (const o of LIMITS) {
    for (const kind of ['stretch', 'yoga', 'pilates']) {
      const most = o.gentle ? 2 : 3;
      const all = SETUP_MINUTES.map((m) => day(kind, m, o));
      all.forEach((d, i) => {
        const what = `${JSON.stringify(o)} ${kind} ${SETUP_MINUTES[i]} min: ${d.min}`;
        assert.ok(d.rounds === null || d.rounds <= most, what);
        assert.ok(d.min <= Math.max(SETUP_MINUTES[i] * 1.1, 15), what);
        assert.ok(i === 0 || d.min >= all[i - 1].min, `${what}: never shorter for more minutes`);
      });
      assert.ok(all.at(-1).rounds === most || (all.at(-1).rounds === null && most === 2), `${JSON.stringify(o)} ${kind}: an hour asked, as often as it may come`);
    }
  }
  const ai = weekOf({ kinds: { MO: 'yoga' }, minutes: 60, minutesOf: { MO: 30 } });
  assert.equal(Math.round(ai.days[0].sec / 60), 29, 'an AI\'s minutes count too');
});

test('every name is whole, in three languages: all kinds, all limits, every length', () => {
  for (const D of [EN, FR, DE]) {
    // as js/ui/strings.js fills a text: "--" where a value is missing
    const real = (key, p = {}) => D[`setup.wo.${key}`].replace(/\{(\w+)\}/g, (_, k) => (p[k] === undefined ? '--' : String(p[k])));
    for (const o of [...LIMITS, { walkOnly: true, gentle: true }]) {
      const limits = limitsOf(o);
      for (const level of [1, 2, 3]) {
        for (const minutes of SETUP_MINUTES) {
          for (const set of [WEEK_KINDS.slice(0, 7), ['pilates', 'run', 'run', 'ride', 'ride', 'walk', 'walk']]) {
            const kinds = Object.fromEntries(DAY_CODES.map((d, i) => [d, kindsFor({ limits }).includes(set[i]) ? set[i] : 'walk']));
            const w = weekOf({ kinds, limits, level, minutes, nameOf: real });
            for (const x of [...w.workouts, ...w.outdoor]) assert.doesNotMatch(x.name, /--|[{}]|undefined|NaN/, `${JSON.stringify(o)} ${minutes}: ${x.name}`);
            assert.ok(w.days.every((d) => (d.name ?? D[d.key] ?? 'the bike').length > 2));
          }
        }
      }
    }
    for (const kind of ['stretch', 'yoga', 'pilates']) assert.doesNotMatch(D[`setup.wo.${kind}`], /\d|min|\{/, 'the minutes stand beside it');
  }
});

test('every kind has its workout: names of the app\'s own where it is one of them', () => {
  const kinds = Object.fromEntries(DAY_CODES.map((d, i) => [d, ['strength', 'walk', 'run', 'ride', 'bike', 'stretch', 'yoga'][i]]));
  const w = weekOf({ kinds, minutes: 15 });
  assert.deepEqual(w.days.map((d) => d.what.type), ['strength', 'outdoor', 'outdoor', 'outdoor', 'ride', 'strength', 'strength']);
  for (const d of w.days.filter((x) => x.key)) assert.equal(typeof EN[d.key], 'string', d.key);
  assert.ok(w.days.filter((d) => d.key).length >= 2);
  const bikes = weekOf({ kinds: { MO: 'bike', WE: 'bike', FR: 'bike' }, level: 2 });
  assert.deepEqual([bikes.days[0].what.type, bikes.days[1].what.type], ['ride', 'bike'], 'the second ride is a workout of the app');
  assert.equal(typeof EN[bikes.days[1].key], 'string');
  const sore = weekOf({ kinds: { MO: 'yoga' }, limits: limitsOf({ areas: ['wrists'] }) });
  const yoga = sore.workouts[0];
  assert.ok(yoga && !movesOf(yoga).includes('downward-dog'), 'sore wrists: a copy without what leans on them');
  const all = weekOf({ kinds: { MO: 'yoga' }, limits: limitsOf({ areas: PAIN_AREAS }) });
  assert.deepEqual([all.days[0].kind, movesOf(all.workouts[0]).every((id) => !limitsOf({ areas: PAIN_AREAS }).out.has(id))], ['stretch', true],
    'everything hurts: easy stretches instead');
});

// ---- an AI's week ----------------------------------------------------------------------------------------------------

const exercises = allowedExercises({ kinds: ['band'], limits: FREE });
const moves = (...ids) => [{ kind: 'main', format: 'circuit', rounds: 3, roundRestSec: 60, items: ids.map((exercise) => ({ exercise, mode: 'reps', amount: 10, sets: 1, restSec: 15 })) }];
const strong = (key, ...ids) => ({ key, name: 'X', note: '', intensity: 'steady', blocks: moves(...ids) });
const ask = (answer, o = {}) => weekFrom(answer, { days: ['MO', 'WE', 'FR'], kinds: kindsFor({ limits: FREE }), base: { MO: 'strength', WE: 'walk', FR: 'strength' },
  limits: FREE, minutes: 30, rounds: 4, exercises, lang: 'en', nameOf: (k) => `Full body ${k}`, ids: { A: 'sw-a', B: 'sw-b' }, ...o });

test('an AI\'s week: its days, kinds and workouts, with the app\'s names and its own length', () => {
  const w = ask({ why: 'Two strong days and a run.', days: [{ day: 'MO', kind: 'strength', minutes: 30, workout: 'A' }, { day: 'WE', kind: 'run', minutes: 25, workout: 'none' },
    { day: 'FR', kind: 'strength', minutes: 30, workout: 'B' }], workouts: [strong('A', 'bodyweight-squat', 'knee-push-up', 'band-pull-apart'), strong('B', 'reverse-lunge', 'glute-bridge', 'plank')] });
  assert.deepEqual(w.kinds, { MO: 'strength', WE: 'run', FR: 'strength' });
  assert.deepEqual(w.minutesOf, { WE: 25 });
  assert.deepEqual([w.workouts.A.name, w.workouts.B.name, w.why], ['Full body A', 'Full body B', 'Two strong days and a run.']);
  assert.ok(minutesOf(w.workouts.A) > 10 && minutesOf(w.workouts.A) < 33, 'three exercises four times: shorter than asked, and it says so');
  const built = buildWeek({ kinds: w.kinds, minutes: 30, level: 2, goals: ['shape'], limits: FREE, now: NOW, lang: 'en', planName: 'W', nameOf, own: w.workouts, minutesOf: w.minutesOf });
  assert.deepEqual(built.days.map((d) => d.id?.slice(0, 4)), ['sw-a', built.days[1].id.slice(0, 4), 'sw-b']);
  assert.equal(built.days[1].sec, 25 * 60);
});

test('an AI\'s week: no more rounds or sets than the rules\' own, two for who starts, then three', () => {
  const day = (d, kind) => ({ day: d, kind, minutes: 60, workout: kind === 'strength' ? 'A' : 'none' });
  const days = [day('MO', 'strength'), day('WE', 'walk'), day('FR', 'walk')];
  const item = (exercise) => ({ exercise, mode: 'reps', amount: 10, sets: 6, restSec: 30 });
  const heavy = { key: 'A', name: 'X', note: '', intensity: 'hard', blocks: [{ kind: 'warmup', format: 'circuit', rounds: 6, roundRestSec: 0, items: [item('cat-cow-stretch')] },
    { kind: 'main', format: 'sets', rounds: 1, roundRestSec: 0, items: [item('bodyweight-squat'), item('knee-push-up')] },
    { kind: 'main', format: 'circuit', rounds: 8, roundRestSec: 30, items: [item('glute-bridge'), item('dead-bug'), item('calf-raise')] }] };
  const gentle = limitsOf({ gentle: true });
  for (const [o, most] of [[{ level: 1 }, 3], [{ level: 2 }, 4], [{ level: 3 }, 5], [{ level: 1, gentle: true }, 2]]) {
    const limits = o.gentle ? gentle : FREE;
    const w = ask({ why: '', days, workouts: [heavy] }, { rounds: roundsMax(o), limits, minutes: 60 });
    assert.deepEqual(w.workouts.A.blocks.map(roundsOf).map((n) => n <= most), [true, true, true], JSON.stringify(o));
    assert.equal(Math.max(...w.workouts.A.blocks.map(roundsOf)), most);
    if (o.level > 1 || o.gentle) continue;
    const built = buildWeek({ kinds: w.kinds, minutes: 60, level: 1, goals: ['shape'], limits, progress: true, now: NOW, lang: 'en', planName: 'W', nameOf, own: w.workouts, minutesOf: w.minutesOf });
    const first = built.workouts[0];
    assert.ok(built.easyStart && first.blocks.filter((b) => b.kind === 'main').every((b) => roundsOf(b) <= 2), 'the first two weeks are easy with an AI too');
    assert.ok(oneMoreRound(first, 1).blocks.every((b) => roundsOf(b) <= 3), 'and never more than three after them');
    assert.deepEqual(built.plan.entries.map((e) => e.more ?? 0), [0, 1, 0], 'one round more from the third week on');
  }
  assert.equal(roundsOf(mainOf(oneRoundLess({ blocks: [{ kind: 'main', format: 'circuit', rounds: 1, items: [] }] }))), 1, 'never none');
});

test('an AI\'s week passes the same limits: days not asked for, forbidden kinds, two strength days in a row, unknown exercises', () => {
  const A = strong('A', 'bodyweight-squat', 'knee-push-up', 'glute-bridge');
  const day = (d, kind, minutes = 30) => ({ day: d, kind, minutes, workout: kind === 'strength' ? 'A' : 'none' });
  const off = ask({ why: '', days: [day('MO', 'strength'), day('TU', 'strength'), day('WE', 'walk', 300), day('FR', 'walk')], workouts: [A] });
  assert.deepEqual(Object.keys(off.kinds), ['MO', 'WE', 'FR'], 'Tuesday was never offered');
  assert.equal(off.minutesOf.WE, 30, 'never more minutes than asked');
  const knees = limitsOf({ areas: ['knees'] });
  const sore = ask({ why: '', days: [day('MO', 'run'), day('WE', 'walk'), day('FR', 'walk')], workouts: [] }, { limits: knees, kinds: kindsFor({ limits: knees }), exercises: allowedExercises({ limits: knees }) });
  assert.notEqual(sore.kinds.MO, 'run');
  const row = ask({ why: '', days: ['SA', 'SU', 'MO'].map((d) => day(d, 'strength')), workouts: [A] }, { days: ['MO', 'SA', 'SU'], base: { MO: 'walk', SA: 'walk', SU: 'walk' } });
  assert.deepEqual(Object.values(row.kinds).filter((k) => k === 'strength').length, 2, 'Sunday gives way: Monday comes after it');
  assert.equal(row.kinds.SU, 'walk');
  const foreign = ask({ why: '', days: [day('MO', 'strength'), day('WE', 'walk'), day('FR', 'walk')], workouts: [strong('A', 'barbell-squat', 'bench-press', 'plank')] });
  assert.equal(foreign.workouts, null, 'a workout of strange exercises is not taken');
  assert.equal(foreign.kinds.MO, 'strength', 'the rules\' own workout stands there');
  assert.equal(ask({ why: '', days: [day('MO', 'swim'), day('WE', 'boxing'), day('FR', 'walk')], workouts: [] }), null, 'less than half can be used: none');
  for (const junk of [null, 7, 'x', [], {}, { days: 'x' }]) assert.equal(ask(junk), null, JSON.stringify(junk));
  const gentle = limitsOf({ gentle: true });
  const many = ask({ why: '', days: ['MO', 'WE', 'FR'].map((d) => day(d, 'strength')), workouts: [A] }, { limits: gentle, kinds: kindsFor({ limits: gentle }), base: { MO: 'walk', WE: 'walk', FR: 'walk' } });
  assert.equal(Object.values(many.kinds).filter((k) => k === 'strength').length, 2, 'gentle: two strength days at most');
});

test('what the AI is asked: the schema names only what may be used, the lines say no name, no date, no weight, no illness', () => {
  const s = weekSchema(exercises, { days: ['MO', 'FR'], kinds: ['walk', 'strength'] });
  assert.deepEqual(s.properties.days.items.properties.day.enum, ['MO', 'FR']);
  assert.deepEqual(s.properties.days.items.properties.kind.enum, ['walk', 'strength']);
  assert.deepEqual(s.properties.workouts.items.properties.blocks.items.properties.items.items.properties.exercise.enum, exercises.map((x) => x.id));
  assert.ok(!('possible' in s.properties.workouts.items.properties));
  const lines = askLines({ person: { age: 47, goals: ['lose', 'move'], level: 1, gentle: true, kg: 91.3, care: ['heart'], profile: { name: 'Zebulon', birthDate: '1979-03-02' } },
    answers: { often: 'none', known: 'new', days: ['MO', 'WE'], minutes: 20, likes: ['walk'], gear: ['band', 'chair'], areas: ['knees'], labs: [{ test: 'b12', value: 231 }] } });
  assert.match(lines.find((l) => l.id === 'gear').text, /^At home: resistance band, chair or bench$/);
  assert.deepEqual(lines.map((l) => l.id), ASK_PARTS);
  const text = lines.map((l) => l.text).join('\n');
  assert.match(text, /Goals, the main one first: lose weight, move more in everyday life/);
  assert.match(text, /Age: 40s/);
  assert.match(text, /^Level: start easy$/m);
  assert.doesNotMatch(text, /gentle|doctor|pain|pregnan|heart|diabet|disorder|operation/i, 'nothing that comes from a health answer');
  for (const secret of ['Zebulon', '1979', '91', 'heart', 'knee', '231', 'b12']) assert.ok(!text.includes(secret), secret);
  assert.deepEqual(askLines({ person: { age: null, goals: [], level: 2, gentle: false }, answers: { days: [], likes: [], gear: [] } }).map((l) => l.id), ['level']);
});
