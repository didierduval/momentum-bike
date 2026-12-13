// Workouts in the log (2.0 H10; PLAN §4.8, UX_SPEC §5.4–5.6, §5.17, §9.25): the strength summary and detail helpers
// (views/strength-detail.js), History's kinds, chips, month card, marks, week header and workout rows
// (views/history.js), Progress's weekly-minutes chart weeks, gates and Totals (views/progress.js), the strength card
// (strength-cards.js), the Monday recap's mixed line (home-cards.js), Ride home's lines (views/ride-home.js) and a
// ride's detail comparing rides only (views/detail.js). Records are built from the real library and model
// (expandSteps, summarizeStrength, strengthAchievements); time zone pinned to Paris. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.TZ = 'Europe/Paris';
const SD = await import('../js/ui/views/strength-detail.js');
const H = await import('../js/ui/views/history.js');
const P = await import('../js/ui/views/progress.js');
const D = await import('../js/ui/views/detail.js');
const SC = await import('../js/ui/strength-cards.js');
const HC = await import('../js/ui/home-cards.js');
const RH = await import('../js/ui/views/ride-home.js');
const M = await import('../js/ride/metrics.js');
const S = await import('../js/core/strength.js');
const { STRENGTH_LIBRARY, strengthWorkoutById } = await import('../js/core/strength-library.js');
const { summarizeStrength } = await import('../js/train/strength-summary.js');
const { strengthAchievements } = await import('../js/train/strength-records.js');
const { STRINGS, t } = await import('../js/ui/strings.js');
const { fmtLoad } = await import('../js/core/format.js');
const { mergeSettings } = await import('../js/core/settings.js');

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = (y, mo, d, h = 18, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const NOW = at(2026, 11, 27, 20);   // Friday 27 November 2026, 20:00
const PROFILE = Object.freeze({ weightKg: 78, birthYear: 1975 });
let seq = 0;

/** No "NaN", "undefined", "null", "[object", "Infinity" or a stray "--" in any shown string (deep). */
function assertShown(value, path = 'value') {
  if (typeof value === 'string') {
    assert.ok(!/NaN|undefined|null|\[object|Infinity/.test(value), `${path} shows "${value}"`);
    assert.ok(!/(^|[^-])--([^-]|$)/.test(value), `${path} shows a stray "--": "${value}"`);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => assertShown(v, `${path}[${i}]`));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertShown(v, `${path}.${k}`);
  }
}

/**
 * A workout run from the library as the engine logs it: a set per work step (`tweak` changes one), the planned
 * rests after each, the summary from summarizeStrength, the achievements against `earlier` (exercise PRs, then the
 * week and streak ones).
 */
function workout(wid, start, { tweak = () => ({}), stopAfter = Infinity, strap = false, demo = false, earlier = [],
  name = null, rpe = null, equipment = null } = {}) {
  seq += 1;
  const w = S.resolveLoads(strengthWorkoutById(wid), { equipment });
  const steps = S.expandSteps(w, { defaults: { prepSec: 10 } });
  let clock = 10;
  const sets = [];
  for (const st of steps) {
    if (st.kind === 'prep') continue;
    if (st.kind !== 'work') {
      if (st.kind === 'rest' && sets.length) Object.assign(sets[sets.length - 1], { rest: st.sec, restPlan: st.sec });
      clock += st.sec;
      continue;
    }
    if (sets.length >= stopAfter) break;
    const sec = st.mode === 'time' ? st.sec : (st.target.reps ?? 10) * 3;
    sets.push({ i: st.i, ex: st.ex, block: st.block, round: st.round, set: st.set, sets: st.sets, side: st.side,
      mode: st.mode, target: st.target, reps: st.mode === 'reps' ? st.target.reps : null, sec, kg: st.target.kg,
      band: st.target.band, status: 'done', away: false, t0: clock, t1: clock + sec, rest: 0, restPlan: null,
      ...tweak(st, sets.length) });
    clock += sec;
  }
  const streams = strap ? { t: Array.from({ length: clock }, (_, i) => i), hr: Array.from({ length: clock }, () => 120) } : null;
  const rec = { id: `s${start + seq}`, kind: 'strength', schema: 3, startedAt: start, endedAt: start + (clock + 30) * 1000,
    name, notes: '', rpe, source: demo ? 'sim' : 'timer', device: strap ? { name: 'Polar H10', protocol: 'hrs' } : null,
    sources: { hr: strap ? 'strap' : null, kcal: 'met' }, summary: null, strength: { v: 1, workout: w, sets },
    goal: null, combo: null, plan: null, laps: [], achievements: [], autoFinished: false };
  rec.summary = summarizeStrength(rec, { profile: PROFILE, streams });
  rec.sources.kcal = rec.summary.kcalSource ?? 'met';
  rec.achievements = [...strengthAchievements(rec, earlier),
    ...M.achievements(rec, earlier, { goals: { weeklyMinutes: 150 } }).filter((a) => a.type === 'week' || a.type === 'streak')];
  return { rec, streams };
}

/** A ride as rides.list() returns it (no kind). */
function ride(start, { min = 30, km = 10, kcal = 300, demo = false, zones = [min * 10, min * 30, min * 20, 0, 0, 0, 0] } = {}) {
  seq += 1;
  return { id: `r${start + seq}`, startedAt: start, endedAt: start + min * 60_000, name: '', source: demo ? 'sim' : 'bike',
    goal: null, achievements: [], laps: [], sources: { power: 'estimate', speed: 'bike', kcal: 'power', hr: null },
    summary: { movingSec: min * 60, elapsedSec: min * 60, distanceM: km * 1000, kcal, kj: min * 8, tss: min, load: min,
      loadSource: 'power', avgPower: 120, powerZoneSecs: zones, weightKg: 78,
      best: { power: { 5: null, 60: null, 300: null, 1200: null, 3600: null } } } };
}

/** A newer app's kind: only its summary's movingSec and kcal mean anything here. */
const rowing = (start) => ({ id: `x${start}`, kind: 'rowing', schema: 4, startedAt: start, source: 'rower', laps: [],
  summary: { movingSec: 1200, kcal: 150, load: 18, distanceM: 4000 } });

// the history most cases read: a band workout, two full-body circuits (the second with two more push-ups each set and
// a strap), a Core 10 stopped early with a skipped set, a demo 7-minute circuit, rides, a demo ride, a newer kind
const band = workout('st-band-upper', at(2026, 11, 19, 19));
const fb1 = workout('st-full-body', at(2026, 11, 22, 19), { earlier: [band.rec] });
const fb2 = workout('st-full-body', at(2026, 11, 25, 19), { strap: true, earlier: [band.rec, fb1.rec],
  tweak: (st) => (st.ex === 'push-up' ? { reps: st.target.reps + 2 } : {}) });
const core = workout('st-core-10', at(2026, 11, 27, 7), { stopAfter: 9, earlier: [band.rec, fb1.rec, fb2.rec],
  tweak: (st, k) => (k === 4 ? { status: 'skipped', reps: st.mode === 'reps' ? 0 : null, sec: 0 } : {}) });
const demo7 = workout('st-7min', at(2026, 11, 26, 12), { demo: true });
const R1 = ride(at(2026, 11, 23, 7), { min: 30 });
const R2 = ride(at(2026, 11, 24, 18), { min: 22 });
const RDEMO = ride(at(2026, 11, 19, 7), { min: 50, demo: true });
const X1 = rowing(at(2026, 11, 20, 12));
const HISTORY = [band.rec, fb1.rec, fb2.rec, core.rec, demo7.rec, R1, R2, RDEMO, X1];

// ---- names --------------------------------------------------------------------------------------------------------

test('strengthName: a typed name, else the workout\'s (own or library), else "Evening workout"; another kind "Activity"', () => {
  assert.equal(SD.strengthName(fb1.rec), 'Full body circuit');
  assert.equal(SD.strengthName({ ...fb1.rec, name: '  Legs  day ' }), 'Legs day');
  const own = { ...fb1.rec, strength: { ...fb1.rec.strength, workout: { ...fb1.rec.strength.workout, id: 'sw-abc', name: 'My mix' } } };
  assert.equal(SD.strengthName(own), 'My mix');
  const unknown = { ...fb1.rec, strength: { ...fb1.rec.strength, workout: { id: 'st-not-yet', name: null } } };
  assert.equal(SD.strengthName(unknown), 'Evening workout', '19:00 → evening');
  assert.equal(SD.strengthName({ ...unknown, startedAt: at(2026, 11, 27, 7) }), 'Morning workout');
  assert.equal(SD.strengthName({ ...unknown, startedAt: at(2026, 11, 27, 12) }), 'Lunch workout');
  assert.equal(SD.strengthName({ ...unknown, startedAt: at(2026, 11, 27, 15) }), 'Afternoon workout');
  assert.equal(SD.strengthName({ ...unknown, startedAt: at(2026, 11, 27, 23) }), 'Night workout');
  assert.equal(SD.strengthName({ ...unknown, startedAt: Number.NaN }), 'Workout');
  assert.equal(SD.strengthName(X1), 'Activity');
  assert.equal(SD.exerciseName('push-up'), 'Push-up');
  assert.equal(SD.exerciseName('cx-mine', { exercises: [{ id: 'cx-mine', name: 'Towel row' }] }), 'Towel row');
  assert.equal(SD.exerciseName('no-such-thing'), 'Exercise');
  assert.equal(SD.bandText({ level: 4, colour: null }), 'Heavy band');
  assert.equal(SD.bandText({ level: 4, colour: 'blue' }), 'Blue band');
  assert.equal(SD.bandText({ level: 4, colour: 'blue' }, { levelOnly: true }), 'Heavy band');
  assert.equal(SD.bandText({ level: 9 }), null);
  assert.equal(SD.bandText(null), null);
});

// ---- the summary's parts ---------------------------------------------------------------------------------------------

test('exerciseRows: sets in order, each side "8 / 8", a skipped set "—", the load, PR flags and last time', () => {
  const rows = SD.exerciseRows(fb2.rec, { records: HISTORY });
  assert.deepEqual(rows.map((r) => r.name), ['Bodyweight squat', 'Push-up', 'Reverse lunge', 'Glute bridge', 'Plank',
    'Mountain climber']);
  const push = rows.find((r) => r.ex === 'push-up');
  assert.equal(push.line, '12 · 12 · 12 reps');
  assert.equal(push.last, 'Last time: 10 · 10 · 10 reps', 'from the workout before (fb1)');
  assert.equal(push.pr, true);
  assert.equal(rows.find((r) => r.ex === 'reverse-lunge').line, '8 / 8 · 8 / 8 · 8 / 8 reps');
  assert.equal(rows.find((r) => r.ex === 'plank').line, '0:30 · 0:30 · 0:30', 'holds: no unit word');
  assert.equal(SD.exerciseRows(fb1.rec, { records: HISTORY }).find((r) => r.ex === 'push-up').last, null, 'the first time');
  const coreRows = SD.exerciseRows(core.rec, { records: HISTORY });
  assert.ok(coreRows.some((r) => r.line.includes('—')), 'the skipped set shows "—"');
  const bands = SD.exerciseRows(band.rec).map((r) => r.line);
  assert.ok(bands.includes('12 · 12 · 12 reps · Medium band'), bands.join(' | '));
  // weights through fmtLoad: kg, lb, a pair, "up to" for changing weights
  const kg = { ...fb1.rec, strength: { ...fb1.rec.strength, sets: [
    { ex: 'goblet-squat', mode: 'reps', reps: 10, kg: 16, status: 'done', target: { reps: 10, kg: 16, pair: false } },
    { ex: 'goblet-squat', mode: 'reps', reps: 8, kg: 20, status: 'done', target: { reps: 8, kg: 20, pair: false } },
    { ex: 'db-row', mode: 'reps', reps: 1, kg: 8, status: 'done', target: { reps: 1, kg: 8, pair: true } }] } };
  const kgRows = SD.exerciseRows(kg);
  assert.equal(kgRows[0].line, `10 · 8 reps · up to ${fmtLoad(20)}`);
  assert.equal(kgRows[1].line, `1 rep · ${fmtLoad(8, 'metric', { pair: true })}`, 'one set of one rep');
  assert.equal(SD.exerciseRows(kg, { units: 'imperial' })[0].line, `10 · 8 reps · up to ${fmtLoad(20, 'imperial')}`);
  assertShown(rows);
});

test('workoutCardModel / isComplete / plannedSets: completed, stopped at exercise n of count, skipped sets', () => {
  const done = SD.workoutCardModel(fb1.rec);
  assert.equal(done.complete, true);
  assert.equal(done.line, 'Full body circuit · completed');
  assert.equal(SD.plannedSets(fb1.rec), S.workoutTotals(fb1.rec.strength.workout).sets);
  assert.match(done.time, new RegExp(`^${SD.plannedSets(fb1.rec)} of ${SD.plannedSets(fb1.rec)} sets · \\d+:\\d\\d$`));
  assert.ok(done.segments.every((s) => s.state === 'done'));
  const stopped = SD.workoutCardModel(core.rec);
  assert.equal(stopped.complete, false);
  assert.match(stopped.line, /^Core 10 · stopped at exercise \d of \d$/);
  assert.deepEqual(stopped.segments.map((s) => s.state).slice(0, 6), ['done', 'done', 'done', 'done', 'skipped', 'done']);
  assert.equal(stopped.segments.filter((s) => s.state === 'todo').length, SD.plannedSets(core.rec) - 9);
  assert.match(stopped.time, /^8 of \d+ sets · /);
  const skipped = { ...fb1.rec, strength: { ...fb1.rec.strength,
    sets: fb1.rec.strength.sets.map((s, i) => (i === 2 ? { ...s, status: 'skipped', reps: 0 } : s)) } };
  assert.equal(SD.isComplete(skipped), false, 'a skipped set breaks it');
  assert.equal(SD.workoutCardModel(skipped).line, 'Full body circuit · 1 set skipped');
  assertShown([done, stopped]);
});

test('strengthBig3 / strengthCaption: TIME · REPS · KCAL (est.); fallbacks never show "--"', () => {
  const big = SD.strengthBig3(fb2.rec);
  assert.deepEqual(big.map((b) => b.key), ['time', 'reps', 'kcal']);
  assert.deepEqual(big.map((b) => b.label), ['Time', 'Reps', 'kcal']);
  assert.equal(big[1].value, String(fb2.rec.summary.reps));
  assert.equal(big[2].est, true, 'calories are always estimated');
  const sevenMin = SD.strengthBig3(demo7.rec);
  assert.equal(sevenMin[1].key, 'sets', 'timed sets only: SETS');
  const noKcal = { ...fb2.rec, summary: { ...fb2.rec.summary, kcal: null } };
  assert.equal(SD.strengthBig3(noKcal)[2].key, 'avgHr');
  const nothing = { ...fb1.rec, summary: { ...fb1.rec.summary, kcal: null, avgHr: null } };
  assert.deepEqual(SD.strengthBig3(nothing)[2], { key: 'exercises', label: 'Exercises', value: '6', est: false });
  assert.deepEqual(SD.strengthBig3(X1).map((b) => b.key), ['time', 'kcal'], 'another kind');
  assert.equal(SD.strengthBig3({ kind: 'strength', summary: null })[0].value, '0:00', 'a broken record: 0:00');
  for (const r of [fb1.rec, fb2.rec, core.rec, demo7.rec, X1, noKcal, nothing, { kind: 'strength' }]) assertShown(SD.strengthBig3(r));
  const vol = { ...fb1.rec, summary: { ...fb1.rec.summary, volumeKg: 4200, pausedSec: 65 } };
  assert.equal(SD.strengthCaption(vol), `Volume ${fmtLoad(4200)} · paused 1:05`);
  assert.equal(SD.strengthCaption(vol, 'imperial'), 'Volume 9259 lb · paused 1:05', 'whole pounds (H10 check)');
  assert.equal(SD.strengthCaption({ ...vol, summary: { ...vol.summary, pausedSec: 0 } }), `Volume ${fmtLoad(4200)}`);
  assert.match(SD.strengthCaption({ ...vol, summary: { ...vol.summary, volumeKg: null } }), /^Elapsed \d+:\d\d · paused 1:05$/);
  assert.equal(SD.strengthCaption({ ...vol, summary: { ...vol.summary, volumeKg: null, pausedSec: 0 } }), null);
});

test('strengthCelebration: a new best > the workout complete > weekly goal > streak > plain; demo always plain', () => {
  const pr = SD.strengthCelebration(fb2.rec);
  assert.deepEqual([pr.level, pr.icon, pr.over, pr.title, pr.line],
    ['pr', 'trophy', 'New personal best', 'Push-up · 12 reps', '+2 on your best']);
  const complete = SD.strengthCelebration(fb1.rec);
  assert.deepEqual([complete.level, complete.over, complete.title],
    ['goal', 'Workout complete', 'Full body circuit']);
  assert.equal(complete.line, `All ${SD.plannedSets(fb1.rec)} sets`);
  const weekOnly = { ...core.rec, achievements: [{ type: 'week', key: 'week', value: 152, goal: 150, spareDays: 2 }] };
  assert.deepEqual(['week', 'Weekly goal', '152 of 150 minutes', 'Done with 2 days to spare'],
    (({ level, over, title, line }) => [level, over, title, line])(SD.strengthCelebration(weekOnly)));
  const streakOnly = { ...core.rec, achievements: [{ type: 'streak', key: 'days', value: 7, best: 9 }] };
  assert.equal(SD.strengthCelebration(streakOnly).title, '7 days in a row');
  assert.equal(SD.strengthCelebration(streakOnly).line, 'Best: 9 days');
  const plain = SD.strengthCelebration({ ...core.rec, achievements: [] }, { plainTitle: 'Good work.' });
  assert.deepEqual([plain.level, plain.title, plain.icon], ['plain', 'Good work.', null]);
  const d = SD.strengthCelebration(demo7.rec);
  assert.deepEqual([d.level, d.title, d.line], ['plain', 'Demo workout.', "Demo workouts aren't counted in your progress."]);
  // the four kinds of best
  const best = (measure, extra) => SD.strengthCelebration({ ...core.rec,
    achievements: [{ type: 'pr', key: `ex:bodyweight-squat:${measure}`, rank: 1, ...extra }] });
  assert.deepEqual([best('hold', { value: 80, prev: 70, delta: 10 }).title, best('hold', { value: 80, prev: 70, delta: 10 }).line],
    ['Bodyweight squat · 1:20', '+0:10 on your best']);
  assert.deepEqual([best('kg', { value: 16, prev: 14, delta: 2, reps: 10 }).title, best('kg', { value: 16, prev: 14, delta: 2, reps: 10 }).line],
    [`Bodyweight squat · ${fmtLoad(16)} × 10`, `+${fmtLoad(2)} on your best`]);
  assert.deepEqual([best('band', { value: 4, prev: 3, delta: 1, colour: 'blue' }).title, best('band', { value: 4, prev: 3, delta: 1 }).line],
    ['Bodyweight squat · Heavy band', 'Up from Medium band']);
  assert.equal(SD.prValueText({ measure: 'kg', value: 16, reps: 10 }, 'imperial'), `${fmtLoad(16, 'imperial')} × 10`);
  assertShown([pr, complete, plain, d]);
});

test('strengthAchCards / strengthBadges: one card per best, the week, a streak; PR · GOAL · DEMO', () => {
  const cards = SD.strengthAchCards(fb2.rec);
  assert.deepEqual(cards[0], { type: 'pr', icon: 'trophy', k: 'Push-up', v: '12 reps', d: '+2 on your best' });
  const both = { ...core.rec, achievements: [{ type: 'week', key: 'week', value: 150, goal: 150, spareDays: 1 },
    { type: 'streak', key: 'days', value: 3, best: 3 }] };
  assert.deepEqual(SD.strengthAchCards(both).map((c) => [c.k, c.v, c.d]),
    [['This week', '150 of 150 min', 'Weekly goal done'], ['Streak', '3 days', 'Best: 3 days']]);
  assert.deepEqual(SD.strengthAchCards(demo7.rec), []);
  assert.deepEqual(SD.strengthBadges(fb2.rec), ['pr', 'goal']);
  assert.deepEqual(SD.strengthBadges(fb1.rec), ['goal']);
  assert.deepEqual(SD.strengthBadges(core.rec), core.rec.achievements.some((a) => a.type === 'pr') ? ['pr'] : []);
  assert.deepEqual(SD.strengthBadges(demo7.rec), ['goal', 'demo']);
  assert.deepEqual(SD.strengthBadges(X1), []);
});

test('strengthInsight: the first workout, reps gained on one exercise, a longest hold', () => {
  assert.deepEqual(SD.strengthInsight(band.rec, HISTORY), { title: 'Your first workout. Good start.', sentence: '' });
  const more = SD.strengthInsight(fb2.rec, HISTORY);
  assert.equal(more.title, 'Good work.');
  assert.equal(more.sentence, '6 more reps on push-ups than last time.', 'three sets of two more');
  const one = workout('st-full-body', at(2026, 11, 28, 9), { earlier: HISTORY,
    tweak: (st) => (st.ex !== 'push-up' ? {} : st.round === 1 ? { reps: 13 } : { reps: 12 }) });
  assert.equal(SD.strengthInsight(one.rec, [...HISTORY, one.rec]).sentence, '1 more rep on push-ups than last time.');
  const hold = { ...core.rec, achievements: [{ type: 'pr', key: 'ex:plank:hold', value: 40, prev: 30, delta: 10, rank: 1 }] };
  assert.equal(SD.strengthInsight(hold, HISTORY).sentence, 'Your longest plank yet.');
  assert.equal(SD.strengthInsight(demo7.rec, HISTORY).title, 'Demo workout.');
});

test('strengthAboutLines / strengthHeadLine / strengthSummaryText: the calorie source, rests, weekly minutes, the strap', () => {
  assert.deepEqual(SD.strengthAboutLines(fb2.rec), ['Calories from your heart-rate strap.',
    'A rest counts up to 1 minute longer than planned.', 'Your weekly minutes count the time you were exercising.',
    'Polar H10 · HRS']);
  assert.equal(fb2.rec.summary.kcalSource, 'hr', 'the line reads summary.kcalSource');
  assert.equal(SD.strengthAboutLines(fb1.rec)[0], `Calories estimated from the workout's intensity and your weight (${fmtLoad(78)}).`);
  assert.equal(SD.strengthAboutLines(fb1.rec, 'imperial')[0],
    `Calories estimated from the workout's intensity and your weight (${fmtLoad(78, 'imperial')}).`);
  assert.equal(SD.strengthAboutLines({ ...fb1.rec, summary: { ...fb1.rec.summary, kcal: null, kcalSource: null } })[0],
    'Add your weight in Settings to see calories.');
  // the source the summary used wins over a record.sources the repair pass left behind
  assert.equal(SD.strengthAboutLines({ ...fb2.rec, sources: { hr: 'strap', kcal: 'met' } })[0], 'Calories from your heart-rate strap.');
  assert.deepEqual(SD.strengthAboutLines(X1), ['Saved by a newer version of Momentum: its details show there.']);
  assert.match(SD.strengthHeadLine(fb1.rec, NOW), /^Sun 22 Nov · \d+:\d\d.*–.*\d+:\d\d.* · Strength$/);
  assert.match(SD.strengthHeadLine(X1, NOW), / · Activity$/);
  const text = SD.strengthSummaryText({ ...fb2.rec, notes: 'Felt strong' }, 'metric', NOW).split('\n');
  assert.match(text[0], /^Full body circuit · Wed 25 Nov, /);
  assert.match(text[1], /^\d+:\d\d · \d+ reps · \d+ kcal · 120 bpm$/, 'the strap\'s average, as a ride\'s copy text');
  assert.ok(text.includes('Push-up: 12 · 12 · 12 reps'));
  assert.equal(text[text.length - 1], 'Felt strong');
  assertShown(text);
});

// ---- changes ---------------------------------------------------------------------------------------------------------

test('strengthRpePatch: a rating gives the session-RPE load; clearing it gives back the estimated load', () => {
  const before = fb1.rec.summary;
  assert.equal(before.loadSource, 'est');
  const rated = SD.strengthRpePatch(fb1.rec, 8);
  assert.equal(rated.rpe, 8);
  assert.equal(rated.summary.loadSource, 'rpe');
  assert.ok(Math.abs(rated.summary.load - M.rpeLoad(8, before.movingSec)) < 1e-9, 'session-RPE 100 × h × (8/10)²');
  assert.equal(rated.summary.kcal, before.kcal, 'the rest of the summary is kept');
  assert.notEqual(rated.summary, before, 'a copy');
  const cleared = SD.strengthRpePatch({ ...fb1.rec, ...rated }, 8 === rated.rpe ? null : 8);
  assert.deepEqual([cleared.rpe, cleared.summary.loadSource], [null, 'est']);
  assert.ok(Math.abs(cleared.summary.load - before.load) < 1e-9, 'the load estimated from the intensity, not null');
  assert.equal(SD.strengthRpePatch(fb1.rec, 7).rpe, null, 'only the chips');
  assert.deepEqual(SD.strengthRpePatch(X1, 6), { rpe: 6 }, 'another kind: the rating alone');
  // the strap's numbers survive a rating (the summary is not rebuilt without its streams)
  assert.equal(SD.strengthRpePatch(fb2.rec, 6).summary.avgHr, fb2.rec.summary.avgHr);
});

test('applySetEdits: reps, seconds, weight and band; statuses follow; summary and bests rebuilt, week kept', () => {
  const pushAt = fb2.rec.strength.sets.findIndex((s) => s.ex === 'push-up');
  const out = SD.applySetEdits(fb2.rec, new Map([[pushAt, { reps: 15 }]]), { profile: PROFILE, records: HISTORY });
  assert.equal(out.strength.sets[pushAt].reps, 15);
  assert.equal(out.summary.reps, fb2.rec.summary.reps + 3);
  assert.equal(out.summary.avgHr, null, 'without the streams the heart rate is gone …');
  const kept = SD.applySetEdits(fb2.rec, { [pushAt]: { reps: 15 } }, { profile: PROFILE, streams: fb2.streams, records: HISTORY });
  assert.equal(kept.summary.avgHr, fb2.rec.summary.avgHr, '… with them it stays');
  assert.equal(kept.summary.kcalSource, 'hr');
  assert.deepEqual(kept.achievements.filter((a) => a.type === 'pr').map((a) => [a.key, a.value]), [['ex:push-up:reps', 15]]);
  assert.equal(fb2.rec.strength.sets[pushAt].reps, 12, 'pure: the record is not changed');
  const zero = SD.applySetEdits(fb1.rec, { 0: { reps: 0 } }, { profile: PROFILE });
  assert.equal(zero.strength.sets[0].status, 'skipped');
  assert.equal(SD.isComplete(zero), false);
  const plankAt = fb1.rec.strength.sets.findIndex((s) => s.mode === 'time');
  const short = SD.applySetEdits(fb1.rec, { [plankAt]: { sec: 20 } }, { profile: PROFILE });
  assert.equal(short.strength.sets[plankAt].status, 'partial');
  assert.equal(short.summary.workSec, fb1.rec.summary.workSec - 10);
  const bandAt = band.rec.strength.sets.findIndex((s) => s.band);
  assert.equal(SD.applySetEdits(band.rec, { [bandAt]: { band: 5 } }).strength.sets[bandAt].band.level, 5);
  const weighted = { ...fb1.rec, strength: { ...fb1.rec.strength, sets: [{ ex: 'goblet-squat', mode: 'reps', reps: 10,
    kg: 16, status: 'done', t0: 0, t1: 30, target: { reps: 10, kg: 16 } }] } };
  assert.equal(SD.applySetEdits(weighted, { 0: { kg: 17.5 } }).strength.sets[0].kg, 17.5);
  assert.deepEqual(SD.setFields(weighted.strength.sets[0]).map((f) => f.field), ['reps', 'kg']);
  assert.deepEqual(SD.setFields({ mode: 'time', band: { level: 3 } }).map((f) => f.field), ['sec', 'band']);
  const withWeek = { ...fb1.rec, achievements: [{ type: 'week', key: 'week', value: 150, goal: 150, spareDays: 1 }] };
  assert.deepEqual(SD.applySetEdits(withWeek, { 0: { reps: 13 } }).achievements.map((a) => a.type), ['week']);
});

// ---- History -------------------------------------------------------------------------------------------------------

test('History filters: chips only with both kinds; Rides and Workouts lists; the route type checked', () => {
  // 3.0 (D46): outdoor activities have a chip of their own (none in this history)
  const kinds = { rides: false, machines: false, outdoor: false, workouts: false, both: false };
  assert.deepEqual(H.kindsPresent(HISTORY), { ...kinds, rides: true, workouts: true, both: true });
  assert.deepEqual(H.kindsPresent([R1, R2]), { ...kinds, rides: true });
  assert.equal(H.historyType('outdoor', HISTORY), 'all', 'a kind the history does not hold: everything');
  assert.equal(H.historyType('workouts', HISTORY), 'workouts');
  assert.equal(H.historyType('workouts', [R1]), 'all', 'no chips: everything');
  assert.equal(H.historyType('nonsense', HISTORY), 'all');
  assert.deepEqual(H.filterByType(HISTORY, 'rides').map((r) => r.id), [R1.id, R2.id, RDEMO.id]);
  assert.deepEqual(H.filterByType(HISTORY, 'workouts').map((r) => r.id),
    [band.rec.id, fb1.rec.id, fb2.rec.id, core.rec.id, demo7.rec.id, X1.id], 'every other kind');
  assert.equal(H.filterByType(HISTORY, 'all').length, HISTORY.length);
  assert.deepEqual(H.HISTORY_TYPES, ['all', 'rides', 'outdoor', 'workouts']);
  const walk = { id: 'o1', kind: 'outdoor', startedAt: R1.startedAt + 1, summary: {} };
  assert.deepEqual(H.kindsPresent([R1, walk]), { ...kinds, rides: true, outdoor: true, both: true });
  assert.deepEqual(H.filterByType([R1, walk, ...HISTORY], 'outdoor').map((r) => r.id), ['o1']);
  assert.ok(!H.filterByType([walk, ...HISTORY], 'workouts').includes(walk), 'Workouts leaves the outdoor ones out');
  assert.equal(H.historyType('outdoor', [R1, walk]), 'outdoor');
  // 4.0.1 (D63): a session on a treadmill, a rower or a cross-trainer is listed with the rides ("Machines"; the address
  // keeps ?type=rides)
  const tread = { id: 'm1', kind: 'machine', startedAt: R1.startedAt + 2, summary: {}, machine: { type: 'treadmill' } };
  assert.deepEqual(H.kindsPresent([R1, tread]), { ...kinds, rides: true, machines: true }, 'one kind: no chips');
  assert.deepEqual(H.kindsPresent([tread, walk]), { ...kinds, rides: true, machines: true, outdoor: true, both: true });
  assert.deepEqual(H.filterByType([walk, tread, core.rec, R1], 'rides').map((r) => r.id), ['m1', R1.id]);
  assert.deepEqual(H.filterByType([walk, tread, core.rec, R1], 'workouts').map((r) => r.id), [core.rec.id]);
  assert.equal(H.recordName(R1), 'Morning ride');
  assert.equal(H.recordName(fb1.rec), 'Full body circuit');
});

test('History month card: ACTIVITIES · TIME · KM · KCAL, RIDES …, WORKOUTS · TIME · REPS · KCAL', () => {
  const from = at(2026, 11, 1, 0);
  const to = at(2026, 12, 1, 0);
  const all = M.rideTotals(HISTORY, { from, to });
  const cells = H.monthCells(all, 'all', { mixed: true });
  assert.deepEqual([cells.count.label, cells.count.value, cells.third], ['Activities', '7', 'distance'],
    '2 rides, 4 counted workouts with the stopped one, the newer kind; demo records never');
  assert.deepEqual(H.monthCells(all, 'all', { mixed: false }).count, { value: '2', label: 'Rides' }, 'a rides-only history: 1.x');
  const rides = M.rideTotals(H.filterByType(HISTORY, 'rides'), { from, to });
  assert.deepEqual(H.monthCells(rides, 'rides', { mixed: true }).count, { value: '2', label: 'Rides' });
  const wk = M.rideTotals(H.filterByType(HISTORY, 'workouts'), { from, to });
  const w = H.monthCells(wk, 'workouts', { mixed: true });
  assert.deepEqual([w.count.label, w.count.value, w.third, w.reps], ['Workouts', '4', 'reps', String(wk.reps)]);
  assert.equal(wk.reps, band.rec.summary.reps + fb1.rec.summary.reps + fb2.rec.summary.reps + core.rec.summary.reps);
  const onlyWorkouts = H.monthCells(wk, 'all', { mixed: true, rides: false });
  assert.deepEqual([onlyWorkouts.count.label, onlyWorkouts.third], ['Workouts', 'reps'], 'no ride yet: no "0.0 KM"');
});

test('4.0.1 month card: the kilometres of everything listed; a machine session makes it ACTIVITIES', () => {
  const from = at(2026, 11, 1, 0);
  const to = at(2026, 12, 1, 0);
  const rec = (id, kind, km, extra = {}) => ({ id, kind, source: 'ble', startedAt: at(2026, 11, 12), endedAt: at(2026, 11, 12, 11),
    summary: { movingSec: 1800, distanceM: km * 1000 }, ...extra });
  const walk = rec('o1', 'outdoor', 3);
  const tread = rec('m1', 'machine', 4, { machine: { type: 'treadmill' } });
  const pedal = rec('r1', 'ride', 12);
  const list = [pedal, walk, tread, core.rec];
  const metres = (records) => M.rideTotals(records, { from, to }).distanceAll;
  assert.equal(metres(list), 19000);
  assert.equal(metres(H.filterByType(list, 'outdoor')), 3000, 'said "0.0 KM" until 4.0.1');
  assert.equal(metres(H.filterByType(list, 'rides')), 16000);
  assert.equal(metres([{ ...pedal, source: 'sim' }, { ...walk, startedAt: to }]), 0, 'no demo record, no other month');
  assert.equal(M.rideTotals(list, { from, to }).distance, 12000, 'the rides\' own, for the ride stats');
  // the week's line and Monday's recap add up the same
  const week = (records) => H.weekTotalsText(H.weekSummary(records, at(2026, 11, 9, 0), 150, at(2026, 11, 13)));
  assert.equal(week(list), '3 activities · 1 h 30 min · 19.0 km', 'counts all it adds up, as the month card (core is another week\'s)');
  assert.equal(week([walk]), '1 activity · 30 min · 3.0 km');
  assert.equal(week([pedal]), '1 ride · 30 min · 12.0 km', 'rides only: as ever');
  const recap = (records) => HC.recapCopy(HC.lastWeekRecap(records, { now: at(2026, 11, 16, 8) })).totals;
  assert.equal(recap([walk]), '1 activity · 30 min · 3.0 km');
  assert.equal(recap([pedal, tread]), '2 activities · 1 h · 16.0 km');
  const cells = (type, opts) => H.monthCells(M.rideTotals(H.filterByType(list, type), { from, to }), type, opts);
  assert.deepEqual(cells('rides', { mixed: true, machines: true }).count, { value: '2', label: 'Activities' });
  assert.deepEqual(cells('rides', { mixed: true }).count.label, 'Rides', 'the bike alone, as before');
  assert.deepEqual(cells('outdoor', { mixed: true }).count, { value: '1', label: 'Activities' });
  assert.deepEqual(cells('workouts', { mixed: true, machines: true }).count, { value: '1', label: 'Workouts' });
});

test('History calendar: a ride\'s disc, a workout\'s square, demo-only days; the labels count each kind', () => {
  const cells = H.calendarCells(at(2026, 11, 15), HISTORY, NOW);
  const day = (d) => cells.find((c) => !c.out && c.day === d);
  assert.deepEqual([day(23).ride, day(23).workout], [true, false]);
  assert.deepEqual([day(22).ride, day(22).workout, day(22).workouts], [false, true, 1]);
  assert.deepEqual([day(19).ride, day(19).workout, day(19).demo, day(19).rides, day(19).workouts], [false, true, false, 1, 1],
    'a demo ride and a workout: the workout\'s square');
  assert.deepEqual([day(26).demo, day(26).workout], [true, false], 'a demo workout alone: the dashed ring');
  assert.deepEqual([day(20).workout, day(20).others], [true, 1], 'a newer kind: a square, "1 activity"');
});

test('History week header: 1.x for rides only; "2 rides · 1 workout · …" with workouts; the goal reads the whole week', () => {
  const monday = at(2026, 11, 23, 0);
  const week = HISTORY.filter((r) => r.startedAt >= monday);
  const w = H.weekSummary(week, monday, 150, NOW);
  assert.equal(w.mixed, true);
  assert.deepEqual([w.rides, w.workouts], [2, 2]);
  assert.match(H.weekTotalsText(w), /^2 rides · 2 workouts · (\d+ h )?\d+ min · 20\.0 km$/);
  const ridesOnly = H.weekSummary([R1, R2], monday, 150, NOW);
  assert.equal(ridesOnly.mixed, false);
  assert.equal(H.weekTotalsText(ridesOnly), '2 rides · 52 min · 20.0 km', 'unchanged');
  const workoutsOnly = H.weekSummary([fb2.rec, core.rec], monday, 150, NOW);
  assert.match(H.weekTotalsText(workoutsOnly), /^2 workouts · \d+ min$/, 'no distance without a ride');
  const one = H.weekSummary([fb2.rec], monday, 150, NOW);
  assert.match(H.weekTotalsText(one), /^1 workout · /);
  // the Rides filter: totals of the rides, the goal of the whole week
  const filtered = H.weekSummary([R1, R2], monday, 150, NOW, { goalRecords: week });
  assert.equal(filtered.minutes, M.weekProgress(week, 150, at(2026, 11, 23, 12)).minutes);
  assert.ok(filtered.minutes > ridesOnly.minutes, 'workouts count toward the weekly goal');
  assert.equal(filtered.rides, 2);
  assertShown([H.weekTotalsText(w), H.weekTotalsText(workoutsOnly)]);
});

test('History workout rows: name, "7:00 · 7:50 · 5 exercises", reps (else sets) over kcal; no GOAL badge in the list', () => {
  const m = H.workoutRowModel(fb2.rec);
  assert.equal(m.name, 'Full body circuit');
  assert.equal(m.kind, 'Strength workout');
  assert.match(m.meta, /^\d+:\d\d.* · \d+:\d\d · 6 exercises$/);
  assert.equal(m.kpi, `${fb2.rec.summary.reps} reps`);
  assert.equal(m.sub, `${Math.round(fb2.rec.summary.kcal)} kcal`);
  assert.deepEqual(m.badges, ['pr'], 'GOAL shows on the detail only');
  assert.match(H.workoutRowModel(demo7.rec).kpi, /^\d+ sets$/);
  assert.deepEqual(H.workoutRowModel(demo7.rec).badges, ['demo']);
  const other = H.workoutRowModel(X1);
  assert.deepEqual([other.name, other.kind, other.kpi, other.sub, other.strength], ['Activity', 'Activity', '150 kcal', null, false]);
  assert.match(other.meta, /^\d+:\d\d.* · 20:00$/);
  const oneEx = { ...fb1.rec, strength: { ...fb1.rec.strength, sets: fb1.rec.strength.sets.slice(0, 1) } };
  assert.match(H.workoutRowModel(oneEx).meta, / · 1 exercise$/);
  for (const r of [band.rec, fb1.rec, fb2.rec, core.rec, demo7.rec, X1, { kind: 'strength', startedAt: NOW }]) {
    assertShown(H.workoutRowModel(r));
  }
});

test('restoreLibrary: Merge and Replace write the file\'s library; a newer library (phone or file) stays untouched', async () => {
  const equipment = (props) => ({ kinds: [], props, bands: [], minibands: [], dumbbells: [], pairs: true, kettlebells: [] });
  const lib = (extra = {}) => ({ v: 1, exercises: [], workouts: [], combos: [], challenges: [], equipment: equipment(['mat']),
    updatedAt: 1, ...extra });
  const fakeCtx = (phone) => {
    const writes = [];
    return { writes, library: { get: () => phone, update: async (fn) => { const next = await fn(structuredClone(phone)); writes.push(next); return next; } } };
  };
  const a = fakeCtx(lib());
  assert.equal(await H.restoreLibrary(a, lib({ equipment: equipment(['chair']) }), 'replace'), true);
  assert.deepEqual(a.writes[0].equipment.props, ['chair']);
  const b = fakeCtx(lib());
  assert.equal(await H.restoreLibrary(b, lib(), 'merge'), true);
  const newer = { v: 99, exercises: [], workouts: [], future: 'keep me' };
  const c = fakeCtx(newer);
  assert.equal(await H.restoreLibrary(c, lib(), 'replace'), false, 'the phone\'s newer library');
  assert.equal(await H.restoreLibrary(c, lib(), 'merge'), false);
  assert.deepEqual(c.writes, [], 'never written back');
  const d = fakeCtx(lib());
  assert.equal(await H.restoreLibrary(d, newer, 'replace'), false, 'the file\'s newer library');
  assert.equal(await H.restoreLibrary(d, undefined, 'replace'), false, 'a file without a library');
  assert.equal(await H.restoreLibrary(d, null, 'merge'), false);
  assert.deepEqual(d.writes, []);
  assert.equal(await H.restoreLibrary({}, lib(), 'merge'), false, 'no ctx.library');
  const failing = { library: { get: () => lib(), update: async () => { throw Object.assign(new Error('x'), { code: 'too-big' }); } } };
  assert.equal(await H.restoreLibrary(failing, lib(), 'merge'), false);
  const src = read('js/ui/views/history.js');
  const restore = src.slice(src.indexOf('  async restore(backup, mode) {'), src.indexOf('  // ---- plumbing'));
  assert.ok(restore.indexOf('await restoreLibrary(ctx, res.library, mode);') > 0
    && restore.indexOf('await restoreLibrary(') < restore.indexOf("ctx.events?.emit('ride-updated'"), 'before the reload event');
});

// ---- Progress --------------------------------------------------------------------------------------------------------

test('Minutes per week: a bar is the ring\'s minutes — zones, no-zone and the strength segment add up to it', () => {
  const weeks = P.volumeWeeks(HISTORY, NOW, 12);
  const cur = weeks[11];
  const ring = M.weekProgress(HISTORY, 150, NOW);
  assert.equal(Math.floor(cur.minutes + 1e-9), ring.minutes, 'the bar = the ring');
  const zones = cur.zoneMinutes.reduce((a, v) => a + v, 0);
  assert.ok(Math.abs(zones + cur.noZoneMinutes + cur.strengthMinutes - cur.minutes) < 1e-9, 'the parts add up');
  assert.ok(Math.abs(cur.strengthMinutes - (fb2.rec.summary.workSec + core.rec.summary.workSec) / 60) < 1e-9,
    'the workouts\' work time, never their rests (R2 = c)');
  assert.equal(cur.rides, 2);
  assert.equal(cur.activities, 4, 'every counted record of the week');
  assert.equal(cur.workouts, 2);
  const last = weeks[10];
  assert.ok(Math.abs(last.strengthMinutes - (band.rec.summary.workSec + fb1.rec.summary.workSec) / 60) < 1e-9);
  assert.equal(Math.floor(last.minutes + 1e-9), M.weekProgress(HISTORY, 150, at(2026, 11, 18, 12)).minutes);
  for (const w of weeks) assert.ok(Number.isFinite(w.minutes) && Number.isFinite(w.strengthMinutes));
});

test('Progress gates and Totals: "Ride 3 times" counts rides; Minutes per week any weekly-minutes record; Workouts, Reps', () => {
  assert.deepEqual(P.trendCounts(HISTORY), { rides: 2, weekly: 6, withWorkouts: true });
  assert.deepEqual(P.trendCounts([R1, R2, RDEMO]), { rides: 2, weekly: 2, withWorkouts: false });
  assert.deepEqual(P.trendCounts([demo7.rec]), { rides: 0, weekly: 0, withWorkouts: false }, 'a demo workout: nothing');
  const cols = P.totalsColumns(HISTORY, NOW);
  assert.deepEqual(cols.map((c) => c.workouts), [2, 4, 4, 4]);
  assert.deepEqual(cols.map((c) => c.rides), [2, 2, 2, 2]);
  assert.equal(cols[3].reps, band.rec.summary.reps + fb1.rec.summary.reps + fb2.rec.summary.reps + core.rec.summary.reps);
  const src = read('js/ui/views/progress.js');
  assert.match(src, /const counts = trendCounts\(rides\);[^\n]*\n {4}const n = counts\.rides;/);
  assert.match(src, /this\.minutesCard\(rides, settings, now, counts\.weekly, counts\.withWorkouts\),/);
  assert.match(src, /t\(st\.withWorkouts \? 'prog\.streak\.zeroBoth' : 'prog\.streak\.zero'\)/);
  assert.match(src, /d\.workout && 'has-workout'/, 'the goal card\'s day strip marks workout days');
});

test('the strength card: this week, the last workout, the newest bests; nothing without a non-demo workout', () => {
  const m = SC.strengthCardModel(HISTORY, { now: NOW });
  assert.deepEqual(m.week, { workouts: 2, sets: fb2.rec.summary.sets + core.rec.summary.sets,
    reps: fb2.rec.summary.reps + core.rec.summary.reps });
  assert.equal(m.last.recordId, core.rec.id);
  assert.equal(m.last.name, 'Core 10');
  assert.equal(m.last.date, 'Fri 27 Nov');
  assert.ok(m.bests.length >= 1 && m.bests.length <= SC.BESTS_SHOWN);
  assert.deepEqual(m.bests.find((b) => b.recordId === fb2.rec.id), { recordId: fb2.rec.id, name: 'Push-up', value: '12 reps',
    date: 'Wed 25 Nov', isNew: true });
  assert.equal(SC.strengthCardModel([R1, R2, demo7.rec], { now: NOW }), null);
  assert.equal(SC.strengthCardModel([], { now: NOW }), null);
  assertShown(m);
});

// ---- Ride home, the recap, a ride's detail ---------------------------------------------------------------------------

test('Ride home: "Last ride" counts rides only; "Ride or work out today"; the day strip marks workout days', () => {
  assert.equal(RH.lastRideText([fb2.rec, core.rec], NOW), 'No rides yet', 'a workout is no ride');
  assert.equal(RH.lastRideText([R2, ride(at(2026, 11, 26, 9)), core.rec], NOW), 'Last ride yesterday',
    'the newest ride, not today\'s workout');
  const zero = { days: 0, todayCounted: false, weeks: 0, thisWeekMet: false };
  const week = { daysLeft: 3, minutes: 30 };
  assert.equal(RH.streakLine({ ...zero, withWorkouts: true }, week).title, 'Ride or work out today to start a streak');
  assert.equal(RH.streakLine({ ...zero, withWorkouts: false }, week).title, 'Ride today to start a streak');
  const m = RH.weekModel(HISTORY, { weeklyMinutes: 150, now: NOW });
  assert.deepEqual(m.days.map((d) => d.workout), [false, false, true, false, true, false, false],
    'Wed 25 and Fri 27: counted workouts (the demo one on Thu 26 never)');
  assert.equal(m.value, M.weekProgress(HISTORY, 150, NOW).minutes);
  assert.match(read('js/ui/hub-cards.js'), /d\.workout && 'has-workout'/, 'drawn: a class the stylesheet marks');
  assert.match(read('js/ui/views/ride-home.js'), /coach\.render\(s\.rides\);/, 'the coach card gets every record (it applies the policy inside)');
});

test('the Monday recap reads History\'s mixed line: "2 rides · 2 workouts · …"; workouts only "1 workout · …"', () => {
  const r = HC.lastWeekRecap(HISTORY, { now: at(2026, 11, 30, 8), weeklyMinutes: 150 });
  assert.deepEqual([r.rides, r.workouts], [2, 2]);
  assert.match(HC.recapCopy(r).totals, /^2 rides · 2 workouts · (\d+ h )?\d+ min · 20\.0 km · avg 120 bpm$/);
  const only = HC.lastWeekRecap([fb2.rec], { now: at(2026, 11, 30, 8) });
  assert.match(HC.recapCopy(only).totals, /^1 workout · \d+ min · avg 120 bpm$/);
  const ridesOnly = HC.lastWeekRecap([R1, R2], { now: at(2026, 11, 30, 8) });
  assert.equal(HC.recapCopy(ridesOnly).totals, '2 rides · 52 min · 20.0 km', '1.x');
});

test('a ride\'s detail: "a first ride" compares rides only; Apply to earlier rides rewrites rides only', async () => {
  const settings = mergeSettings({});
  const first = D.insightModel(R2, [fb1.rec, fb2.rec, R2], settings, R2.startedAt);
  assert.equal(first.title, 'Good start.', 'workouts before it do not make it a second ride');
  assert.notEqual(D.insightModel(R2, [R1, R2], settings, R2.startedAt).title, 'Good start.');
  const puts = [];
  const ctx = {
    settings,
    db: {
      rides: { list: async () => [fb2.rec, R1], putMany: async (list) => { puts.push(...list.map((r) => r.id)); } },
      streams: { get: async (id) => (id === fb2.rec.id ? fb2.streams : { t: [0, 1, 2], power: [100, 110, 120], cadence: [80, 80, 80] }) },
    },
    ui: { toast: () => {} },
    events: { emit: () => {} },
  };
  await D.recalculateAll(ctx);
  assert.ok(!puts.includes(fb2.rec.id), 'a workout with a strap\'s streams is never rewritten');
  const src = read('js/ui/views/detail.js');
  assert.match(src, /renderStrengthSummary : renderStrengthDetail\)\(this\.root, ride, this\.ctx,\n\s+\{ streams: /);
});

// ---- the chart, copy, stylesheet ---------------------------------------------------------------------------------------

test('charts.volume(): the hatched Strength segment in --c-strength on top, its legend, readout and aria in activities', () => {
  const src = read('js/ui/charts.js');
  const vol = src.slice(src.indexOf('function normWeek(wk) {'), src.indexOf('// ---- 10.11 rings'));
  assert.match(vol, /pal\.get\('--c-strength'\)/);
  assert.match(vol, /strengthMinutes/);
  assert.match(vol, /chart\.legend\(strength \? \[\{ label: t\('chart\.legend\.rides'\), series: 'zones' \},\n\s+\{ label: t\('chart\.legend\.strength'\), series: 'strength' \}\] : \[\]\);/);
  assert.match(vol, /t\('chart\.readout\.volumeMixed'/);
  assert.match(vol, /t\('chart\.aria\.volumeMixed'/);
  assert.equal(t('chart.readout.volumeMixed', { date: '16 Nov', minutes: 63, activities: t('hist.count.activities', { n: 5 }),
    strength: 12 }), 'Week of 16 Nov · 63 min · 5 activities · strength 12 min');
  assert.equal(t('chart.readout.volumeMixed', { date: '16 Nov', minutes: 63, activities: t('hist.count.activities', { n: 1 }),
    strength: null }), 'Week of 16 Nov · 63 min · 1 activity');
  assert.equal(t('chart.aria.volumeMixed', { weeks: 12, minutes: 63, strength: 12 }),
    'Minutes per week for 12 weeks, all activities, this week 63, strength 12');
});

test('copy: every key the log screens use exists; the H10 block matches UX §9.25 word for word', () => {
  const files = ['js/ui/views/strength-detail.js', 'js/ui/views/history.js', 'js/ui/views/progress.js',
    'js/ui/strength-cards.js', 'js/ui/charts.js', 'js/ui/home-cards.js', 'js/ui/views/ride-home.js', 'js/ui/views/detail.js'];
  const keys = new Set();
  for (const f of files) for (const m of read(f).matchAll(/\bt(?:Parts|List)?\(\s*'([A-Za-z0-9_.-]+)'/g)) keys.add(m[1]);
  for (const k of ['ssum.deleteOtherConfirm', 'ssum.deleteOther', 'ssum.deletedOther', 'hist.type.all', 'mach.title', 'bikep.title',
    'hist.type.workouts', 'ssum.sets.side.L', 'ssum.sets.side.R', 'ssum.sets.reps', 'ssum.sets.sec', 'ssum.sets.kg',
    'ssum.sets.band', 'str.autoName.morning', 'str.autoName.lunch', 'str.autoName.afternoon', 'str.autoName.evening',
    'str.autoName.night', 'ssum.renameOther', 'str.kind.strength', 'str.kind.other']) keys.add(k);
  const missing = [...keys].filter((k) => typeof STRINGS[k] !== 'string');
  assert.deepEqual(missing, []);
  // the H10 block's keys, each with its §9.25 line
  const en = read('js/i18n/en.js');
  const block = en.slice(en.indexOf('// ── 2.0 · H10 Log screens'), en.indexOf('// ── end H10 ──'));
  const blockKeys = [...block.matchAll(/^\s*'([^']+)':/gm)].map((m) => m[1]);
  assert.ok(blockKeys.length > 100, `${blockKeys.length} keys`);
  const ux = read('docs/UX_SPEC.md');
  const s925 = ux.slice(ux.indexOf('\n### 9.25 '), ux.indexOf('\n### 9.26 '));
  for (const k of blockKeys) {
    const base = k.endsWith('.one') ? k.slice(0, -4) : k;
    assert.ok(s925.includes(`\`${base}\``), `UX §9.25 lists ${base}`);
  }
  // the two History texts PLAN §4.8 changes
  assert.equal(STRINGS['hist.backup'], 'Back up everything');
  assert.equal(STRINGS['hist.empty.title'], 'No rides or workouts yet');
});

test('the views write no markup as HTML strings; the stylesheet uses tokens only', () => {
  for (const f of ['js/ui/views/strength-detail.js', 'js/ui/strength-cards.js']) {
    assert.doesNotMatch(read(f), /innerHTML|outerHTML|insertAdjacentHTML/, f);
  }
  const css = read('css/strength-log.css');
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(code, /#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i, 'colours come from tokens');
  for (const sel of ['.cal__day.has-workout::after', '.cal-legend__item--workout::before', '.daystrip__day.has-workout::after',
    '.legend-item[data-series="strength"]::before', '.wo__seg.is-skipped', '.ssum-ex__row', '.str-card']) {
    assert.ok(code.includes(sel), sel);
  }
});

// ---- the checker's fixes (2.0 H10 check) -------------------------------------------------------------------------------

test('check: Minutes per week\'s readout keeps each part together and may wrap (390 px cut "strength 15 min")', async () => {
  const C = await import('../js/ui/charts.js');
  const NB = '\u00a0';
  const words = (text) => text.split(' · ').slice(1).map((p) => p.replaceAll(NB, ' '));
  const mixed = C.volumeReadout({ start: '2026-11-16', minutes: 63.4, strength: 12.7, rides: 3, activities: 5 }, { mixed: true });
  assert.equal(mixed.split(' · ').length, 4);
  assert.ok(mixed.split(' · ').every((p) => !p.includes(' ')), 'no plain space inside a part: a wrap falls between parts');
  assert.match(mixed.split(' · ')[0].replaceAll(NB, ' '), /^Week of /);
  assert.deepEqual(words(mixed), ['63 min', '5 activities', 'strength 12 min']);
  assert.deepEqual(words(C.volumeReadout({ start: '2026-11-16', minutes: 40, strength: 0, rides: 1, activities: 2 },
    { mixed: true })), ['40 min', '2 activities'], 'no strength that week: the part goes');
  assert.deepEqual(words(C.volumeReadout({ start: '2026-11-16', minutes: 162, strength: 0, rides: 4, activities: 4 })),
    ['162 min', '4 rides'], 'a rides-only chart: the 1.x words');
  assert.match(read('js/ui/charts.js'), /readout: \{ text: volumeReadout\(wk, \{ mixed: st\.mixed \}\), x: xc\(i\) \}/);
  const css = read('css/strength-log.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.chart\[data-chart="volume"\] \.chart__readout \{[^}]*width: max-content;[^}]*white-space: normal;/,
    'this chart\'s readout wraps instead of an ellipsis');
});

test('check: the copy text says counts and units through keys, never a tile label lower-cased', () => {
  const second = (r) => SD.strengthSummaryText(r, 'metric', NOW).split('\n')[1];
  assert.match(second(demo7.rec), /^\d+:\d\d · 13 sets · \d+ kcal$/, 'timed sets only: sets');
  assert.match(second({ ...fb2.rec, summary: { ...fb2.rec.summary, kcal: null } }), /^\d+:\d\d · \d+ reps · 120 bpm$/,
    'was "120 avg bpm" (the tile label "Avg bpm" lower-cased)');
  assert.match(second({ ...fb1.rec, summary: { ...fb1.rec.summary, kcal: null, avgHr: null } }), /^\d+:\d\d · \d+ reps$/,
    'was "… · 6 exercises" (a tile label)');
  assert.match(second({ ...fb1.rec, summary: { ...fb1.rec.summary, reps: 1, kcal: null } }), / · 1 rep$/, 'the .one twin');
  assert.equal(second(X1), '20:00 · 150 kcal', 'another kind: its time and calories');
  assert.doesNotMatch(read('js/ui/views/strength-detail.js'), /toLowerCase\(\)/, 'no copy made by changing a label\'s case');
});

test('check: another kind is never "Your first workout"', () => {
  const alone = SD.strengthInsight(X1, [R1, X1]);
  assert.equal(alone.title, 'Good work.', 'was "Your first workout. Good start." (no workout before it)');
  assert.equal(SD.strengthCelebration(X1, { plainTitle: alone.title }).title, 'Good work.', 'its summary\'s plain header');
  assert.equal(SD.strengthInsight(band.rec, [R1, band.rec]).title, 'Your first workout. Good start.', 'a workout still is');
});

test('check: a pair of dumbbells reads "2 × 8 kg" in the set editor too, and from the workout\'s item', () => {
  assert.equal(SD.setFieldText('kg', 8, { pair: true }), fmtLoad(8, 'metric', { pair: true }));
  assert.equal(SD.setFieldText('kg', 8, { units: 'imperial', pair: true }), fmtLoad(8, 'imperial', { pair: true }));
  assert.equal(SD.setFieldText('kg', 8), fmtLoad(8));
  assert.deepEqual([SD.setFieldText('sec', 45), SD.setFieldText('band', 4), SD.setFieldText('reps', 12)],
    ['0:45', 'Heavy band', '12']);
  // the set says nothing about a pair; its workout item's load does (as the summary's volume counts it twice)
  const workout = { id: 'sw-db', name: 'Dumbbells', blocks: [{ kind: 'main', format: 'sets', rounds: 1, items: [
    { ex: 'bodyweight-squat', mode: 'reps', reps: 10, sets: 2, restSec: 60, load: { kg: 8, pair: true } }] }], exercises: [] };
  const set = (n) => ({ ex: 'bodyweight-squat', block: 0, round: 1, set: n, mode: 'reps', reps: 10, kg: 8, status: 'done',
    target: { reps: 10, kg: 8 } });
  const rec = { ...fb1.rec, strength: { v: 1, workout, sets: [set(1), set(2)] } };
  assert.equal(SD.exerciseRows(rec)[0].line, `10 · 10 reps · ${fmtLoad(8, 'metric', { pair: true })}`, 'was "… · 8 kg"');
  assert.equal(summarizeStrength(rec).volumeKg, 2 * 10 * 8 * 2, 'the volume counted the pair all along');
});

test('check: the volume is a whole number in either unit ("1301 lb", never "1300.7 lb")', () => {
  const vol = (kg) => ({ ...fb1.rec, summary: { ...fb1.rec.summary, volumeKg: kg, pausedSec: 0 } });
  assert.equal(SD.strengthCaption(vol(590), 'imperial'), 'Volume 1301 lb', 'was "Volume 1300.7 lb"');
  assert.equal(SD.strengthCaption(vol(590.4)), `Volume ${fmtLoad(590)}`);
  assert.equal(SD.strengthCaption(vol(4200), 'imperial'), 'Volume 9259 lb');
});

test('check: the day strip\'s mark and the calendar\'s square keep clear of the letters and the today ring', () => {
  const css = read('css/strength-log.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.daystrip:has\(\.has-workout\) \.daystrip__day \{ padding-bottom: 5px; \}/,
    'a strip with a mark lifts all its letters (they stay in line)');
  const square = /\.cal__day\.has-workout::after \{([^}]*)\}/.exec(css)?.[1] ?? '';
  const bottom = Number(/bottom: (\d+)px/.exec(square)?.[1]);
  const app = read('css/app.css');
  const cell = Number(/\.cal__day \{[^}]*?; height: (\d+)px/.exec(app)?.[1]);
  const disc = /\.cal__day::before \{[^}]*top: (\d+)px;[^}]*; height: (\d+)px/.exec(app);
  const ringInside = cell - Number(disc[1]) - Number(disc[2]) + 2;   // the today ring: a 2 px inset on the disc
  assert.ok(Number.isFinite(ringInside) && bottom > ringInside, `the square (bottom ${bottom}px) clears the ring (${ringInside}px)`);
});

test('every helper over every record of a mixed history (and broken ones) shows no NaN, null, undefined or "--"', () => {
  // (History and the detail only meet records with a start: History drops the others, checkRide never stores them)
  const broken = [{ kind: 'strength', startedAt: NOW }, { kind: 'strength', startedAt: NOW, strength: { sets: [null, 7, {}] },
    summary: { movingSec: null } }, { kind: 'strength', startedAt: NOW, strength: { v: 1, workout: null, sets: [{ ex: 'push-up' }] } }];
  for (const r of [...HISTORY.filter((x) => x.kind), ...broken]) {
    assertShown({
      name: SD.strengthName(r), big: SD.strengthBig3(r), cap: SD.strengthCaption(r) ?? '', cel: SD.strengthCelebration(r),
      cards: SD.strengthAchCards(r), rows: SD.exerciseRows(r, { records: HISTORY }), about: SD.strengthAboutLines(r),
      insight: SD.strengthInsight(r, HISTORY), row: H.workoutRowModel(r), text: SD.strengthSummaryText(r, 'metric', NOW),
      ...(r.kind === 'strength' ? { card: SD.workoutCardModel(r) } : {}),
    }, r.id ?? 'broken');
  }
});
