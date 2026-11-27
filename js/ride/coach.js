// Coach pick (1.3; UX §7.27, §9.18; ARCHITECTURE §10 D23): today's ride — easy, steady or hard — from the rider's
// recent rides and what is left of the weekly goal, as one library workout (or a steady ride of the minutes the week
// needs). Pure: no DOM, no clock (`now` is passed in), no copy (the reason is a strings.js key with its params, and
// library names come from the `t` passed in, as in js/core/workouts.js). Demo rides (source 'sim') never count. Days
// and weeks are local calendar days (DST-safe), counted as History and Progress count them (UX §7.14).
// 2.0 (PLAN §3.10, UX §7.38): give it every saved record. The bike rules (first ride, new, back, hard yesterday, done
// today, no bike, the rotations) look at rides only; form and its 28-day baseline count every kind (training load),
// and the week's catch-up counts the weekly minutes as the week card does (rides' moving time, workouts' work time).

import { LIBRARY, libraryWorkout, steadyWorkout } from '../core/workouts.js';
import { counted as countedRecord, isRide } from '../core/activity.js';
import { isDemoRide, localDayKey, rideLoad, trainingLoad, weekProgress } from './metrics.js';

/** The numbers of the rules (UX §7.27); tests assert them. */
export const COACH_RULES = Object.freeze({
  newRides: 3,               // fewer non-demo rides than this: a new rider
  dayMinutes: 10,            // today counts as ridden at ≥ 10 min moving (the streak rule): the card rests for the day
  hard: Object.freeze({      // one ride is hard when…
    rpe: 6,                  //   the rider rated it Hard or more (the chips write 2 4 6 8 10); a rating always wins
    workoutShare: 0.5,       //   unrated: a hard workout ridden for at least half its length,
    intensity: 0.85,         //   or NP ÷ FTP ≥ 0.85 as the summary shows it (two decimals),
    load: 100,               //   or a training load ≥ 100 (whole number, as shown),
    z5Sec: 300,              //   or ≥ 5 min in power zones 5–7,
    z4Sec: 1200,             //   or ≥ 20 min in zones 4–7
  }),
  bigLoad: 150,              // a hard day this big (the summary said "Expect to feel it tomorrow") → a recovery ride
  baselineDays: 28,          // form counts once the first ride is 28 days old (Progress's baseline)
  form: Object.freeze({ veryTired: -30, tired: -20, rested: -10, fresh: 5 }),   // TSB, the whole number shown
  breakDays: 7,              // the last ride 7 or more days ago: welcome back
  week: Object.freeze({ daysLeft: 3, perDay: 30, maxMin: 60 }),   // catch up: 30 < min a day needed ≤ 60
});

/** The hard library workouts, in list order: the rotation the hard days walk through. */
export const HARD_ROTATION = Object.freeze(LIBRARY.filter((d) => d.intensity === 'hard').map((d) => d.id));

/** The plain steady days alternate between these two. */
export const STEADY_ROTATION = Object.freeze(['steady-30', 'cadence-builder']);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const posNum = (v) => (isNum(v) && v > 0 ? v : null);
const DAY_MS = 86_400_000;

/** A value as the whole number the UI shows (halves away from zero, like format.fmtSigned and formLabel). */
const shownInt = (v) => Math.sign(v) * Math.round(Math.abs(v));

/** Local midnight `n` calendar days after the day of `ms` (DST-safe: calendar arithmetic, never 86 400 s steps). */
function addDays(ms, n) {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
}

/** Whole calendar days from the day of `from` to the day of `to` (local time; 1 = the next day). */
function calendarDays(from, to) {
  return Math.round((addDays(to, 0) - addDays(from, 0)) / DAY_MS);
}

/** Non-demo records of every kind with a start at or before `now`, oldest first. */
function countedAll(records, now) {
  return (Array.isArray(records) ? records : [])
    .filter((r) => countedRecord(r) && r.startedAt <= now)
    .sort((a, b) => a.startedAt - b.startedAt);
}

/** Non-demo rides with a start at or before `now`, oldest first: what the bike rules look at. */
function counted(rides, now) {
  return countedAll(rides, now).filter(isRide);
}

const movingOf = (ride) => Math.max(0, posNum(ride?.summary?.movingSec) ?? 0);
const zoneSum = (secs, from) => (Array.isArray(secs) ? secs.slice(from, 7) : [])
  .reduce((sum, v) => sum + (posNum(v) ?? 0), 0);

/**
 * Whether one ride was hard (UX §7.27): the rider's own rating decides when there is one (Hard, Very hard or All out);
 * otherwise the numbers — a hard workout ridden for at least half its length, intensity ≥ 0.85, a training load ≥ 100,
 * ≥ 5 min in power zones 5–7 or ≥ 20 min in zones 4–7. Demo rides are never hard (they never count), nor any other
 * kind of record in 2.0 (a workout rated Hard or more joins the rule in 2.4).
 * @param {object} ride a saved ride (summary, goal, rpe)
 * @returns {boolean}
 */
export function rideIsHard(ride) {
  if (!ride || isDemoRide(ride) || !isRide(ride)) return false;
  const H = COACH_RULES.hard;
  if (isNum(ride.rpe)) return ride.rpe >= H.rpe;
  const s = ride.summary ?? {};
  const goal = ride.goal;
  if (goal?.type === 'workout' && goal.workout?.intensity === 'hard' && posNum(goal.value) !== null
    && movingOf(ride) >= H.workoutShare * goal.value) return true;
  const intensity = posNum(s.intensity);
  if (intensity !== null && Number(intensity.toFixed(2)) >= H.intensity) return true;   // as fmtDec(…, 2) shows it
  const load = rideLoad(ride)?.load;
  if (isNum(load) && shownInt(load) >= H.load) return true;
  return zoneSum(s.powerZoneSecs, 4) >= H.z5Sec || zoneSum(s.powerZoneSecs, 3) >= H.z4Sec;
}

/** The latest ride of `list` (oldest first) whose goal is a workout of `ids` → the next one in `ids`, else the first. */
function nextInRotation(ids, list) {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const g = list[i].goal;
    const at = g?.type === 'workout' ? ids.indexOf(g.workout?.id) : -1;
    if (at >= 0) return ids[(at + 1) % ids.length];
  }
  return ids[0];
}

/**
 * Today's ride (UX §7.27; first match wins):
 *  1. no ride yet → easy, Easy spin ('first');
 *  2. a hard ride yesterday, or (with Progress's 28-day baseline) form below −20 → easy: Recovery ride after two hard
 *     days in a row, a hard day with a training load ≥ 150 or form below −30, else Easy spin ('hardDays',
 *     'hardYesterday', 'tired');
 *  3. fewer than 3 rides → steady, Steady 30 ('new');
 *  4. the last ride 7 or more days ago → steady, Steady 30 ('back');
 *  5. the weekly goal not met, at most 3 days left (today included) and more than 30 (at most 60) minutes a day needed
 *     → steady, a ride of those minutes rounded up to 5: Endurance 45 for 45, else a steady ride of its own ('week');
 *  6. fresh — form above +5, or no hard ride yesterday or the day before (with the baseline: form −10 or above) →
 *     hard, the next hard library workout after the last one ridden ('fresh', 'rested');
 *  7. otherwise steady: the catch-up ride of rule 5 when the week needs more than 30 minutes a day, else Steady 30 and
 *     Cadence builder in turn ('week', 'steady').
 * 2.0: rules 1–4, 6 and 7's rotations look at rides only; form and its baseline count every kind of record, the
 * week's minutes are the week card's (workouts' work time included).
 * @param {{ rides?: object[], settings?: object, now?: number, t?: (key: string, params?: object) => string }} input
 *   rides: every saved record (any order, any kind); settings: goals.weeklyMinutes; t: strings.js t() for the
 *   workout names
 * @returns {{ level: 'easy'|'steady'|'hard', workout: import('../core/workouts.js').Workout,
 *   reason: { key: string, params: object } }}
 */
export function coachPick({ rides = [], settings = {}, now = Date.now(), t = (key) => key } = {}) {
  const R = COACH_RULES;
  const list = counted(rides, now);
  const lib = (id) => libraryWorkout(id, t);
  const pick = (level, workout, why, params = {}) => ({ level, workout, reason: { key: `coach.why.${why}`, params } });
  if (!list.length) return pick('easy', lib('easy-20'), 'first');

  const all = countedAll(rides, now);
  const day = (n) => localDayKey(addDays(now, n));
  const ridesOn = (key) => list.filter((r) => localDayKey(r.startedAt) === key);
  const yesterday = ridesOn(day(-1));
  const hardYesterday = yesterday.some(rideIsHard);
  const hardDayBefore = ridesOn(day(-2)).some(rideIsHard);
  const yesterdayLoad = yesterday.reduce((sum, r) => sum + (rideLoad(r)?.load ?? 0), 0);
  const baseline = calendarDays(all[0].startedAt, now) >= R.baselineDays;
  const tsb = baseline ? trainingLoad(all, 1, now).at(-1)?.tsb : null;
  const form = isNum(tsb) ? shownInt(tsb) : null;

  if (hardYesterday || (form !== null && form < R.form.tired)) {
    const light = (hardYesterday && (hardDayBefore || shownInt(yesterdayLoad) >= R.bigLoad))
      || (form !== null && form < R.form.veryTired);
    const why = hardYesterday ? (hardDayBefore ? 'hardDays' : 'hardYesterday') : 'tired';
    return pick('easy', lib(light ? 'recovery-15' : 'easy-20'), why);
  }
  if (list.length < R.newRides) return pick('steady', lib('steady-30'), 'new');
  if (calendarDays(list[list.length - 1].startedAt, now) >= R.breakDays) return pick('steady', lib('steady-30'), 'back');

  const week = weekProgress(all, settings?.goals?.weeklyMinutes, now);
  const behind = !week.met && week.perDay > R.week.perDay && week.perDay <= R.week.maxMin;
  const catchUp = () => {
    const min = Math.min(R.week.maxMin, Math.ceil(week.perDay / 5) * 5);
    const workout = min === 45 ? lib('endurance-45') : steadyWorkout({
      id: `coach-steady-${min}`, name: t('coach.wo.steady', { n: min }), note: t('coach.wo.steadyNote', { n: min }),
      minutes: min, intensity: 'steady', source: 'library',
    });
    return pick('steady', workout, 'week', { min: week.remaining, n: week.daysLeft });
  };
  if (behind && week.daysLeft <= R.week.daysLeft) return catchUp();

  const fresh = form !== null && form > R.form.fresh;
  const rested = !hardDayBefore && (form === null || form >= R.form.rested);   // yesterday wasn't hard (rule 2)
  if (fresh || rested) return pick('hard', lib(nextInRotation(HARD_ROTATION, list)), fresh ? 'fresh' : 'rested');
  if (behind) return catchUp();
  return pick('steady', lib(nextInRotation(STEADY_ROTATION, list)), 'steady');
}

/**
 * Why Ride home does not show the coach pick now, or null when it does (UX §7.27): 'ride' (a ride is on), 'plan'
 * (a training plan is on: its card takes the place), 'noBike' (the very first start: no bike connected yet and no
 * ride, so "Find my bike" keeps its place), 'notToday' (hidden until tomorrow), 'done' (today already has ≥ 10 min
 * of non-demo riding), 'taken' (the pick is already the next ride's goal: Today's ride shows it), 'none' (no pick).
 * Rides only (2.0): a workout today, or workouts without a ride, change nothing here.
 * @param {{ pick?: ReturnType<typeof coachPick>|null, rides?: object[], settings?: object, now?: number,
 *   hiddenDay?: string|null, rideActive?: boolean, nextGoal?: object|null }} input settings: training.plan,
 *   bike.lastName; hiddenDay: kv 'coachHiddenDay'; nextGoal: the goal the next ride takes (recorder.goal, else
 *   settings.goals.ride)
 * @returns {'ride'|'plan'|'noBike'|'notToday'|'done'|'taken'|'none'|null}
 */
export function coachHidden({ pick = null, rides = [], settings = {}, now = Date.now(), hiddenDay = null,
  rideActive = false, nextGoal = null } = {}) {
  if (rideActive) return 'ride';
  if (settings?.training?.plan) return 'plan';
  const list = counted(rides, now);
  if (!list.length && !settings?.bike?.lastName) return 'noBike';
  const today = localDayKey(now);
  if (hiddenDay === today) return 'notToday';
  const todaySec = list.filter((r) => localDayKey(r.startedAt) === today).reduce((sum, r) => sum + movingOf(r), 0);
  if (todaySec >= COACH_RULES.dayMinutes * 60) return 'done';
  if (!pick?.workout) return 'none';
  if (nextGoal?.type === 'workout' && nextGoal.workout?.id === pick.workout.id) return 'taken';
  return null;
}
