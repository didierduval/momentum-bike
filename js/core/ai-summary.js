// What the AI coach gets to read (4.0, docs/health/coach.md): a small summary of the rider's last days, worked out from
// the logs by one pure function. Numbers and fixed words only — never a name, an e-mail, a date of birth, a place, a
// route, or any word the rider typed (a food, a supplement, a workout's title), so nothing private slips through and no
// text in a log can talk to the model. Each part can be switched off (settings.health.ai.off, "What I send").
// js/ai/summary-text.js turns the result into the lines that are shown and sent: the same text, word for word.
// Pure: no DOM, no storage, no clock (callers pass `now`).

import { activeSec, counted, doneSets, handSport, isStrength, kindOf, strengthDayKeys } from './activity.js';
import { AI_PARTS } from './ai-settings.js';
import { byDay, dayKey, daysBetween, keyStart, shiftDay } from './day.js';
import { bodyFat } from './body-fat.js';
import { exerciseById, styleOfWorkout } from './exercises.js';
import { fastHours, planHours, runningFast } from './fasting.js';
import { sumFood } from './food.js';
import { dayGoal } from './food-goal.js';
import { changeOf, waistsOf } from './measures.js';
import { ageOn, knownHeight } from './settings.js';
import { dosesOn } from './supplements.js';
import { goalReached, totalMl, waterGoal, workoutSecByDay } from './water.js';
import { goalStatus, latestWeighIn, weightPace } from './weight.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const round = (v, digits = 0) => (isNum(v) ? Math.round(v * 10 ** digits) / 10 ** digits : null);
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const DAYS = 7;
const WEEKS = 4;

/** The body areas a strength workout trained, from its done sets and the app's own catalogue (an own exercise: none). */
export function areasOf(record) {
  const sets = Array.isArray(record?.strength?.sets) ? record.strength.sets : [];
  const found = sets.filter((s) => s?.status === 'done' || s?.status === 'partial')
    .flatMap((s) => exerciseById(s.ex)?.area ?? []);
  return [...new Set(found)];
}

/**
 * One workout as the coach sees it: its kind, minutes and what can be counted. 4.19.0 (D84) `hand`: what an activity
 * added by hand was (one of activity.HAND_SPORTS; its kind 'cardio' says nothing), else null.
 */
function workoutLine(r) {
  const s = r.summary ?? {};
  const kind = kindOf(r);
  return {
    kind: kind === 'strength' ? styleOfWorkout(r.strength?.workout) : kind,   // yoga, stretching and Pilates by their name
    sport: ['walk', 'run', 'ride'].includes(r.outdoor?.sport) ? r.outdoor.sport : null, min: Math.max(1, Math.round(activeSec(r) / 60)),
    distanceM: isNum(s.distanceM) && s.distanceM > 0 && !isStrength(r) ? Math.round(s.distanceM) : null,
    avgHr: isNum(s.avgHr) && s.avgHr > 0 ? Math.round(s.avgHr) : null,
    sets: isStrength(r) ? doneSets(r) : null, areas: isStrength(r) ? areasOf(r) : [],
    hand: handSport(r),
  };
}

function workoutsPart(records, days, now) {
  const mine = (Array.isArray(records) ? records : []).filter((r) => counted(r) && r.startedAt <= now && activeSec(r) >= 60);
  const perDay = byDay(mine.map((r) => ({ at: r.startedAt, r })));
  const strength = strengthDayKeys(mine);
  const isStrengthDay = (k) => (strength.has ? strength.has(k) : strength.includes(k));
  const list = days.map((key) => ({ key, items: (perDay.get(key) ?? []).map((x) => x.r).sort((a, b) => a.startedAt - b.startedAt)
    .slice(0, 6).map(workoutLine) }));
  const weeks = Array.from({ length: WEEKS }, (_, w) => {
    const keys = Array.from({ length: DAYS }, (_x, i) => shiftDay(days.at(-1), -(w * DAYS + i)));
    const rs = keys.flatMap((k) => (perDay.get(k) ?? []).map((x) => x.r));
    return { min: Math.round(rs.reduce((a, r) => a + activeSec(r), 0) / 60), count: rs.length,
      strengthDays: keys.filter(isStrengthDay).length };
  });
  return weeks.some((w) => w.count) ? { days: list, weeks } : null;
}

function foodPart(entries, days, today, goalKcal) {
  const per = byDay(entries);
  const sums = days.filter((k) => k !== today && per.has(k)).map((k) => sumFood(per.get(k)));
  const avg = (k) => round(mean(sums.map((s) => s[k]).filter(isNum)));
  const pick = (s) => ({ kcal: round(s.kcal), protein: round(s.protein), carbs: round(s.carbs), fat: round(s.fat), fiber: round(s.fiber) });
  const now = today !== null && per.has(today) ? pick(sumFood(per.get(today))) : null;
  if (!sums.length && !now) return null;
  return { today: now, days: sums.length, of: days.filter((k) => k !== today).length,
    avg: sums.length ? { kcal: avg('kcal'), protein: avg('protein'), carbs: avg('carbs'), fat: avg('fat'), fiber: avg('fiber') } : null,
    goalKcal: isNum(goalKcal) ? goalKcal : null };
}

/** @param {(key: string) => number} goalOf a day's goal, its workouts counted (as on the Water page) */
function waterPart(entries, days, today, goalOf) {
  const per = byDay(entries);
  const full = days.filter((k) => k !== today && per.has(k)).map((k) => ({ ml: totalMl(per.get(k)), goal: goalOf(k) }));
  const now = today !== null && per.has(today) ? totalMl(per.get(today)) : null;
  if (!full.length && now === null) return null;
  return { todayMl: now, days: full.length, of: days.filter((k) => k !== today).length, avgMl: round(mean(full.map((d) => d.ml))),
    met: full.filter((d) => goalReached(d.ml, d.goal)).length, goalMl: today === null ? null : goalOf(today) };
}

function fastingPart(entries, days, today, now) {
  const from = keyStart(days[0]);
  const to = keyStart(shiftDay(days.at(-1), 1));
  const ended = entries.filter((f) => f.end !== null && f.end >= from && f.end < to);
  const open = today === null ? null : runningFast(entries);
  if (!ended.length && !open) return null;
  return { runningH: open ? round(fastHours(open, now), 1) : null, goalH: (open ?? ended.at(-1)).goalH, done: ended.length,
    avgH: round(mean(ended.map((f) => fastHours(f, now))), 1), met: ended.filter((f) => fastHours(f, now) >= f.goalH - 0.01).length };
}

function supplementsPart(list, doses, days, today) {
  const count = (keys) => {
    const due = keys.flatMap((k) => dosesOn(list, doses, k).filter((x) => x.sup.at < keyStart(shiftDay(k, 1))));
    return { due: due.length, taken: due.filter((x) => x.dose && !x.dose.skipped).length };
  };
  const before = count(days.filter((k) => k !== today));
  const now = today === null ? null : count([today]);
  return before.due || now?.due ? { today: now, before } : null;
}

/**
 * The weight and (4.7) what a tape measure adds: the newest waist and body fat, each with its change in the last 90 days.
 * A change carries its own number of days, so "−2 cm" after three weeks does not read like three months.
 */
function weightPart({ settings, weights, measures }, now) {
  const latest = latestWeighIn(weights);
  const waists = waistsOf(weights, measures);
  const waist = waists.at(-1) ?? null;
  if (!latest && !waist) return null;
  const apart = (from, to) => Math.max(0, daysBetween(dayKey(from), dayKey(to)));
  const over = (change, last, value) => (change && apart(change.since, last.at) ? { ...value(change), days: apart(change.since, last.at) } : null);
  const pace = weightPace(weights);
  const goal = goalStatus(settings.goals?.weight, weights, now);
  const fat = bodyFat({ profile: settings.profile, weights, measures, now });
  return {
    kg: latest ? round(latest.kg, 1) : null, daysAgo: latest ? apart(latest.at, now) : null,
    perWeekKg: pace ? round(pace.perWeek, 2) : null, goalKg: goal ? round(goal.kg, 1) : null, goalDir: goal?.dir ?? null,
    waist: waist && { cm: waist.cm, daysAgo: apart(waist.at, now), change: over(changeOf(waists, now), waist, (c) => ({ cm: c.cm })) },
    fat: fat.latest && { pct: Math.round(fat.latest.pct), change: over(fat.change, fat.latest, (c) => ({ kg: round(c.fatKg, 1) })) },
  };
}

/**
 * The summary: { todayKey, hour, review, days, parts } — `days` the seven day keys it covers (a question: today and the
 * six before; a weekly review: the seven complete days before today), `parts` per AI_PARTS its numbers, or null when
 * there is nothing (or not allowed).
 * @param {{ settings: object, records?: object[], weights?: unknown, measures?: object[], water?: object[], food?: object[],
 *   fasts?: object[], supplements?: object[], doses?: object[] }} data @param {{ now: number, review?: boolean, off?: string[] }} o
 */
export function summarize(data, { now, review = false, off = data.settings?.health?.ai?.off ?? [] }) {
  const { settings = {} } = data;
  const arr = (v) => (Array.isArray(v) ? v : []);
  const todayKey = dayKey(now);
  const last = review ? shiftDay(todayKey, -1) : todayKey;
  const days = Array.from({ length: DAYS }, (_, i) => shiftDay(last, i - DAYS + 1));
  const today = review ? null : todayKey;
  const p = settings.profile ?? {};
  const goals = settings.goals ?? {};
  const health = settings.health ?? {};
  // the goals as the trackers' own pages show them: calories from the food page's, water with each day's workouts
  const kcalGoal = dayGoal({ settings, weights: data.weights ?? null, records: arr(data.records), now, day: todayKey });
  const secs = workoutSecByDay(data.records);
  const waterOf = (key) => waterGoal(settings, { now, sec: secs.get(key) ?? 0 });
  const make = {
    about: () => {
      const age = ageOn(p, now);
      const x = { age: isNum(age) ? age : null, sex: ['male', 'female'].includes(p.sex) ? p.sex : null,
        heightCm: round(knownHeight(p)) };
      return Object.values(x).some((v) => v !== null) ? x : null;
    },
    goals: () => ({ weeklyMin: isNum(goals.weeklyMinutes) ? goals.weeklyMinutes : null,
      strengthDays: goals.strengthDays > 0 ? goals.strengthDays : null,
      kcal: kcalGoal.base, waterMl: waterGoal(settings, { now }),
      fastH: arr(data.fasts).length ? planHours(health.fasting?.plan, health.fasting?.ownHours ?? null) : null }),
    workouts: () => workoutsPart(data.records, days, now),
    weight: () => weightPart({ settings, weights: data.weights, measures: arr(data.measures) }, now),
    food: () => foodPart(arr(data.food), days, today, today === null ? null : kcalGoal.kcal),
    water: () => waterPart(arr(data.water), days, today, waterOf),
    fasting: () => fastingPart(arr(data.fasts), days, today, now),
    supplements: () => supplementsPart(arr(data.supplements), arr(data.doses), days, today),
  };
  const parts = {};
  for (const id of AI_PARTS) parts[id] = off.includes(id) ? null : make[id]();
  return { todayKey, hour: new Date(now).getHours(), review, days, parts };
}

/** Is there anything in the seven days to review? Workouts of the weeks before and an older weigh-in or waist are only for
 * comparing. @param {ReturnType<typeof summarize>} s */
export const hasLog = ({ parts }) => parts.workouts?.days.some((d) => d.items.length > 0) === true
  || [parts.weight?.daysAgo, parts.weight?.waist?.daysAgo].some((n) => isNum(n) && n <= DAYS)
  || ['food', 'water', 'fasting', 'supplements'].some((id) => parts[id] !== null);
