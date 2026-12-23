// The setup (4.9, ARCHITECTURE §10 D72, docs/health/setup.md): the rules behind "Set up my goals". From a few answers it
// works out who it speaks to (age, what asks for care, how much training), which questions come, and the whole plan — the
// weekly goal, the training week (js/core/setup-week.js), the weight goal and its pace, calories, water, fasting,
// vitamins, blood results and reminders — as rows of "now" and "new", of which the rider keeps what they want. Nothing is
// written here: setupChanges() says what to save. Under 18 there is no weight or calorie goal and no fasting (D60); what
// asks for a doctor makes the plan gentler and is never kept, only that the plan is gentle and that exercises were left
// out: the next time the question has to be answered again before a new week comes by itself, and a week nothing was
// changed for stays. Pure: no DOM, no storage, no clock (`now` is given), no copy.

import { askLines, weekFrom } from './ai-week.js';
import { dayKey, lastDays } from './day.js';
import { dayGoal, macroTargets } from './food-goal.js';
import { isMinor } from './health-age.js';
import { ME, isGrowing, personOf as heightPerson } from './height.js';
import { cleanLab } from './labs.js';
import { newEntryId } from './log-entry.js';
import { MY_PLAN_LIMITS, putPlan, validatePlan } from './my-plans.js';
import { OUTDOOR_WORKOUT_LIMITS } from './outdoor-workouts.js';
import { DAY_PARTS } from './supplements.js';
import { LIMITS, ageOn, knownHeight, parseIsoDate, patchSettings } from './settings.js';
import { MINOR_GOALS, SETUP_DAYS, SETUP_DIETS, SETUP_GOALS, SETUP_KNOWN, SETUP_LIKES, SETUP_MINUTES, SETUP_OFTEN, draftWaits, workOf } from './setup-settings.js';
import { PAIN_AREAS, WEEK_KINDS, allowedExercises, buildWeek, kindsFor, limitsOf, planSpares, roundsMax, strengthPossible, weekKinds, withProps } from './setup-week.js';
import { EDITOR_LIMITS, putWorkout } from './strength-draft.js';
import { newStrengthId } from './strength.js';
import { waterGoal, workoutSecByDay } from './water.js';
import { PACES, SAFE_WEEKLY, bmiOf, dayEnd, entryId, goalStatus, healthyRange, latestWeighIn, weighIns, withEntry } from './weight.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const list = (v) => (Array.isArray(v) ? v : []);
const inRange = (v, { min, max }) => isNum(v) && v >= min && v <= max;
const some = (v, all) => [...new Set(list(v).filter((x) => all.includes(x)))];
const oneOf = (v, all) => (all.includes(v) ? v : null);
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const timeOf = (v) => (typeof v === 'string' && TIME_RE.test(v) ? v : null);

// ---- the answers ----------------------------------------------------------------------------------------------------

/** "Anything to take care of?": all but pain ask for a doctor first and make the plan gentle; 'none' is an answer too. */
export const CARE = Object.freeze(['heart', 'pregnant', 'diabetes', 'eating', 'operation', 'pain', 'none']);
const ASK_DOCTOR = Object.freeze(['heart', 'pregnant', 'diabetes', 'eating', 'operation']);
/** How long the break was. */
export const BREAKS = Object.freeze(['weeks', 'months', 'year']);
/** What there is at home: kinds of equipment, then the props of My equipment ("Chair or bench" is both). */
export const GEAR = Object.freeze(['band', 'miniband', 'dumbbell', 'kettlebell', 'mat', 'chair', 'door', 'none']);
const GEAR_KINDS = Object.freeze(['band', 'miniband', 'dumbbell', 'kettlebell']);
/** The fasting plans offered here: the gentle ones first; longer ones stay on the fasting page. */
export const FAST_CHOICES = Object.freeze(['no', '12:12', '14:10', '16:8']);
/** What the plan's rows are called, in the order of "Your plan". */
export const PLAN_ROWS = Object.freeze(['goal', 'week', 'weight', 'food', 'water', 'fasting', 'vitamins', 'labs', 'remind']);
/** The reminders of the plan, and the tiles a first start leaves off Today when its owner is under 18 (moving, drinking, growing). */
export const REMINDERS = Object.freeze(['train', 'vitamins', 'weigh', 'water']);
const MINOR_OFF = Object.freeze(['food', 'weight', 'measures']);
/** No numbers about food and weight on Today for who has, or had, an eating disorder. */
const EATING_OFF = Object.freeze(['food', 'weight', 'measures', 'fasting']);
const SUPPS = /^[a-zA-Z0-9]{2,12}$/;

export const NO_ANSWERS = Object.freeze({
  units: null, birthDate: null, sex: null, heightCm: null, kg: null, goals: [], care: [], areas: [], target: null, often: null,
  known: null, breakLen: null, days: [], minutes: null, likes: [], gear: [], life: null, work: null, wake: null, bed: null, diet: null,
  fast: null, supps: [], suppTime: null, labs: [],
  week: {}, set: {}, pick: {}, remind: {}, ai: null,   // made on "Your plan": kinds by day, own numbers and times, rows and
});                                                    // reminders on or off, and an AI's answer as it came (ai-week.js checks it)

/** A goal weight and its pace. null for one of the two: the rider did not choose it, so the suggestion stands (targetOf()). */
const cleanTarget = (v) => (isObj(v) && (v.kg === null || inRange(v.kg, LIMITS.weightKg)) && (v.rateKg === null || inRange(v.rateKg, LIMITS.weightRateKg))
  ? { kg: v.kg, rateKg: v.rateKg } : null);
const switches = (v, ids) => Object.fromEntries(ids.filter((k) => typeof v?.[k] === 'boolean').map((k) => [k, v[k]]));
const cleanWeek = (v) => Object.fromEntries(SETUP_DAYS.filter((d) => isObj(v) && (v[d] === 'rest' || WEEK_KINDS.includes(v[d]))).map((d) => [d, v[d]]));
function cleanSet(v) {
  const s = isObj(v) ? v : {};
  const out = {};
  if (inRange(s.minutes, LIMITS.weeklyMinutes)) out.minutes = Math.round(s.minutes / 10) * 10;
  if (Number.isInteger(s.strengthDays) && s.strengthDays >= 0 && s.strengthDays <= 7) out.strengthDays = s.strengthDays;
  if (inRange(s.waterMl, { min: 500, max: 6000 })) out.waterMl = Math.round(s.waterMl);
  if (inRange(s.kcal, { min: 1000, max: 6000 })) out.kcal = Math.round(s.kcal);
  for (const k of ['trainAt', 'weighAt', 'suppsAt']) if (timeOf(s[k])) out[k] = s[k];
  return out;
}

/** The answers as they may be used: known values only, in range. @param {unknown} raw @returns {typeof NO_ANSWERS} */
export function cleanAnswers(raw) {
  const a = isObj(raw) ? raw : {};
  const care = some(a.care, CARE);
  return {
    units: oneOf(a.units, ['metric', 'imperial']),
    birthDate: parseIsoDate(a.birthDate) ? a.birthDate : null,   // its range is the screen's and mergeSettings()'s business
    sex: oneOf(a.sex, ['female', 'male']),
    heightCm: inRange(a.heightCm, LIMITS.heightCm) ? Math.round(a.heightCm * 10) / 10 : null,
    kg: inRange(a.kg, LIMITS.weightKg) ? a.kg : null,
    goals: some(a.goals, SETUP_GOALS),
    care: care.includes('none') && care.length > 1 ? care.filter((c) => c !== 'none') : care,
    areas: some(a.areas, PAIN_AREAS),
    target: cleanTarget(a.target),
    often: oneOf(a.often, SETUP_OFTEN),
    known: oneOf(a.known, SETUP_KNOWN),
    breakLen: oneOf(a.breakLen, BREAKS),
    days: SETUP_DAYS.filter((d) => list(a.days).includes(d)),
    minutes: oneOf(a.minutes, SETUP_MINUTES),
    likes: some(a.likes, SETUP_LIKES),
    gear: some(a.gear, GEAR),
    life: oneOf(a.life, ['sit', 'mixed', 'feet']),
    work: workOf(a.work),
    wake: timeOf(a.wake),
    bed: timeOf(a.bed),
    diet: oneOf(a.diet, SETUP_DIETS),
    fast: oneOf(a.fast, FAST_CHOICES),
    supps: [...new Set(list(a.supps).filter((x) => typeof x === 'string' && SUPPS.test(x)))].slice(0, 20),
    suppTime: oneOf(a.suppTime, ['morning', 'noon', 'evening']),
    labs: list(a.labs).map((x, i) => cleanLab({ ...x, id: typeof x?.id === 'string' ? x.id : `l${i}` })).filter(Boolean).slice(0, 20),
    week: cleanWeek(a.week),
    set: cleanSet(a.set),
    pick: switches(a.pick, PLAN_ROWS),
    remind: switches(a.remind, REMINDERS),
    ai: isObj(a.ai) ? a.ai : null,
  };
}

/**
 * How often somebody trains, from what they recorded in the last four weeks; null for less than a day a week (they may
 * train without the app). @param {object[]} records @param {number} now @returns {string|null} SETUP_OFTEN
 */
export function oftenFrom(records, now) {
  const days = workoutSecByDay(records, { hand: true });   // 4.19.0: a day with an activity added by hand is a day trained
  const perWeek = lastDays(now, 28).filter((key) => days.has(key)).length / 4;
  return perWeek < 1 ? null : perWeek < 2.5 ? 'some' : perWeek < 4.5 ? 'regular' : 'daily';
}

/**
 * What the setup opens with: everything the app knows already, so that nobody answers twice. Who never went through it
 * finds what can be told from their settings: the direction of a goal weight, the days of their training reminder, how
 * often they trained lately. Health questions and blood results always start empty: they are not kept.
 * @param {{ settings: object, library?: object|null, weights?: object|null, supplements?: object[], records?: object[], now: number,
 *   suggest?: (name: string) => string|null }} o suggest: the id of a vitamin chip by the name of a supplement
 */
export function startAnswers({ settings, library = null, weights = null, supplements = [], records = [], now, suggest = () => null }) {
  const p = settings.profile;
  const s = settings.health.setup;
  const f = settings.health.fasting;
  const eq = library?.equipment;
  const props = list(eq?.props);
  const gear = [...list(eq?.kinds), props.includes('mat') && 'mat', (props.includes('chair') || props.includes('bench')) && 'chair', props.includes('door') && 'door'].filter(Boolean);
  const goal = settings.goals.weight;
  const kg = latestWeighIn(weights)?.kg ?? null;
  const st = goalStatus(goal, weights, now);   // 4.16.1: a goal that is reached, or passed, asks for nothing any more
  const toward = st && st.dir !== 'reached' && st.leftKg > 0.5 ? [st.dir] : [];
  return cleanAnswers({
    ...NO_ANSWERS,
    units: settings.units,
    birthDate: p.birthDate, sex: p.sex, heightCm: knownHeight(p), kg,
    goals: s.goals.length ? s.goals : toward, often: s.often ?? oftenFrom(records, now), known: s.known, days: s.days.length ? s.days : settings.goals.reminders.days,
    minutes: s.minutes, likes: s.likes,
    gear: gear.length > 1 ? gear.filter((g) => g !== 'none') : gear,
    life: s.at !== null || p.lifestyle !== 'sit' ? p.lifestyle : null, work: s.work, wake: s.wake, bed: s.bed, diet: s.diet,
    fast: settings.health.tiles.off.includes('fasting') ? 'no' : s.at !== null || f.noted ? f.plan : null,
    target: goal?.by === 'rate' ? { kg: goal.kg, rateKg: goal.rateKg } : null,
    supps: supplements.filter((x) => !x.off).map((x) => suggest(x.name)).filter(Boolean),
  });
}

// ---- who it is ------------------------------------------------------------------------------------------------------

/** The profile with the answers in it. */
export function profileWith(a, settings) {
  const p = settings.profile;
  return { ...p, sex: a.sex ?? p.sex, lifestyle: a.life ?? p.lifestyle, weightKg: a.kg ?? p.weightKg,
    ...(a.birthDate ? { birthDate: a.birthDate, birthYear: Number(a.birthDate.slice(0, 4)) } : {}),
    ...(a.heightCm !== null ? { heightCm: a.heightCm, heightSet: true } : {}) };
}

/** What the WHO advises adults at least, minutes of moving a week; the plan names it and builds up to it. */
export const WHO_MINUTES = 150;
/** From this age a week gets balance and two strength days (CDC, older adults). */
export const OLDER_AGE = 65;

/**
 * How much training a person is ready for: 1 starting, 2 used to it, 3 trains a lot. After a break of months, in a gentle
 * plan and without an answer it is 1; from 65 at most 2.
 */
export function levelOf(a, { gentle = false, age = null } = {}) {
  if (gentle || a.goals.includes('restart') || ['months', 'year'].includes(a.breakLen)) return 1;
  const by = { none: 1, some: 2, regular: 3, daily: 3 }[a.often] ?? 1;
  const cap = { new: 1, some: 2, well: 3 }[a.known] ?? 2;
  return Math.min(by, cap, age !== null && age >= OLDER_AGE ? 2 : 3);
}

/**
 * What the answers mean for this person.
 * @param {typeof NO_ANSWERS} a @param {{ settings: object, weights?: object|null, now: number }} o
 * @returns {{ profile: object, age: number|null, minor: boolean, older: boolean, kg: number|null, heightCm: number|null, care: string[],
 *   doctor: boolean, gentle: boolean, kept: boolean, leftOut: boolean, unsure: boolean, eating: boolean, pregnant: boolean, level: 1|2|3,
 *   goals: string[], limits: object }}
 *   doctor: something asks for a doctor first; gentle: the plan is gentle, also from last time (`kept`); leftOut: an answer
 *   leaves exercises out, also from last time — and then nobody knows which, until the question has an answer (`unsure`)
 */
export function personFrom(a, { settings, weights = null, now }) {
  const profile = profileWith(a, settings);
  const age = ageOn(profile, now);
  const minor = isMinor({ profile }, now);
  const care = a.care.filter((c) => c !== 'none' && !(c === 'pregnant' && !canBePregnant(profile, now)));
  const doctor = care.some((c) => ASK_DOCTOR.includes(c));
  const was = settings.health.setup;
  const silent = a.care.length === 0;
  const kept = silent && was.gentle === true;
  const unsure = silent && was.leftOut === true;
  const gentle = doctor || kept;
  const areas = !care.includes('pain') ? [] : a.areas.length ? a.areas : PAIN_AREAS;   // it hurts, but not said where: all of them are spared
  const pregnant = care.includes('pregnant');
  const walkOnly = care.includes('operation');
  const kg = a.kg ?? latestWeighIn(weights)?.kg ?? null;
  const heightCm = knownHeight(profile);
  const goals = a.goals.filter((g) => !minor || MINOR_GOALS.includes(g));
  const bmi = bmiOf(kg, heightCm);
  const level = levelOf({ ...a, goals }, { gentle, age });
  return { profile, age, minor, older: age !== null && age >= OLDER_AGE, kg, heightCm, care, doctor, gentle, kept,
    leftOut: unsure || areas.length > 0 || pregnant || walkOnly, unsure, eating: care.includes('eating'), pregnant, level, goals,
    limits: limitsOf({ areas, pregnant, gentle, walkOnly, noRun: !minor && bmi !== null && bmi >= 30 && level === 1 }) };
}

/** Whether the question about pregnancy fits: not for men, not under 16. */
export const canBePregnant = (profile, now) => profile.sex !== 'male' && (ageOn(profile, now) ?? 30) >= 16;

/** Every question, in order; some only for some people. The goal weight comes after the day: how much somebody moves decides which pace is suggested. */
export const SETUP_STEPS = Object.freeze(['hello', 'born', 'sex', 'size', 'goals', 'care', 'sofar', 'days', 'likes', 'day', 'weight', 'eat', 'vitamins', 'plan']);

/** The days "Choose for me" takes: three for who starts, more for who trains often, with a day between where there is room. */
export const daysFor = ({ level }) => ({ 1: ['MO', 'WE', 'FR'], 2: ['MO', 'WE', 'FR'], 3: ['MO', 'TU', 'TH', 'SA'] })[level];

/** Whether a question has an answer, so that its screen says Next instead of Skip. The day's times stand there already. */
export const answered = (step, a) => ({ born: a.birthDate !== null, sex: a.sex !== null, size: a.heightCm !== null || a.kg !== null, goals: a.goals.length > 0,
  care: a.care.length > 0, weight: a.target !== null, sofar: a.often !== null || a.known !== null || a.breakLen !== null, days: a.days.length > 0 || a.minutes !== null,
  likes: a.likes.length > 0 || a.gear.length > 0, day: true, eat: a.diet !== null || a.fast !== null, vitamins: a.supps.length > 0 || a.labs.length > 0 })[step] ?? true;

/** The questions this person gets: a goal weight only with a height, a weight and nothing that asks for a doctor. */
export function stepsFor(p) {
  const weight = !p.minor && !p.gentle && weightRoom(p) !== null;
  return SETUP_STEPS.filter((s) => (s === 'weight' ? weight : s === 'eat' || s === 'vitamins' ? !p.minor : true));
}

// ---- the weight goal ------------------------------------------------------------------------------------------------

const half = (kg) => Math.round(kg * 2) / 2;

/**
 * Where a weight goal may lie: between the healthy range's low end (BMI 18.5) and today's weight to lose, up to its high
 * end to gain; `start` is the suggestion (about 5 %). `why` 'low' or 'high': there is no room for one. Null without such a goal.
 * @param {{ goals: string[], kg: number|null, heightCm: number|null }} p
 * @returns {{ dir: 'lose'|'gain', min: number, max: number, start: number, why: null }|{ dir: string, why: 'low'|'high' }|null}
 */
export function weightRoom({ goals, kg, heightCm }) {
  const dir = weightDir(goals);
  const healthy = healthyRange(heightCm);
  if (!dir || kg === null || !healthy) return null;
  if (dir === 'lose') {
    const [min, max] = [healthy.minKg, kg - 0.5];
    return max < min ? { dir, why: 'low' } : { dir, min, max, start: Math.min(max, Math.max(min, half(kg * 0.95))), why: null };
  }
  const [min, max] = [kg + 0.5, healthy.maxKg];
  return max < min ? { dir, why: 'high' } : { dir, min, max, start: Math.max(min, Math.min(max, half(kg * 1.05))), why: null };
}

/** The way a goal weight goes, of these goals: 'lose', 'gain' or null. @param {string[]} goals */
export const weightDir = (goals) => goals.find((g) => g === 'lose' || g === 'gain') ?? null;
/** Whether a goal weight and its pace are right for this person. @param {{ kg: number, rateKg: number }|null} target @param {object} p personFrom() */
export function targetFits(target, p) {
  const room = p.minor || p.gentle ? null : weightRoom(p);
  return Boolean(target && room && !room.why) && target.kg >= room.min - 1e-6 && target.kg <= room.max + 1e-6 && target.rateKg <= SAFE_WEEKLY * p.kg + 1e-6;
}

/** The paces that are safe for this weight, from a list (kg a week); to gain at most 0.5. */
export const safePaces = (choices, { dir, kg }) => choices.filter((r) => r <= SAFE_WEEKLY * kg + 1e-9 && (dir !== 'gain' || r <= 0.51));
/**
 * The pace suggested: half a kilo a week to lose, a quarter to gain, or the fastest safe one. `eats(rateKg)` false: that
 * pace leaves too few calories a day — a slower one then, at worst the slowest. Every safe pace stays free to choose.
 */
export function startPace(paces, dir, eats = () => true) {
  const want = dir === 'gain' ? 0.26 : 0.51;
  const fine = paces.filter((r) => r <= want);
  return fine.filter((r) => eats(r)).at(-1) ?? fine[0] ?? paces[0] ?? null;
}
/** This much a suggested pace leaves above the app's lower limit: so the day lies in the upper half of what is advised for losing weight (docs/health/food.md). */
export const SPARE_KCAL = 200;
/** Whether a goal weight at this pace leaves enough to eat in a day; true where the calories are not known. */
export function paceEats({ kg, rateKg }, p, { settings, now }) {
  const next = patchSettings(settings, { profile: p.profile, goals: { weight: { kg, by: 'rate', date: null, rateKg, fromKg: p.kg, fromAt: now } },
    health: { food: { goalKcal: null, goalOff: false, weightGoal: true } } });
  const day = dayGoal({ settings: next, weights: withEntry({ entries: [] }, { id: 'setup', at: now, kg: p.kg }), now });
  return day.base === null || (!day.floored && day.base >= day.floor + SPARE_KCAL);
}
/**
 * The goal weight and its pace as they stand, or null without one: what the rider chose, and for what they left as it was the
 * suggestion, worked out anew from the answers — another weight or another kind of day leaves no old suggestion behind.
 * @param {typeof NO_ANSWERS} a @param {object} p personFrom() @param {{ settings: object, now: number }} o
 * @returns {{ kg: number, rateKg: number }|null}
 */
export function targetOf(a, p, { settings, now }) {
  const room = a.target && !p.minor && !p.gentle ? weightRoom(p) : null;
  if (!room || room.why) return null;
  const kg = a.target.kg ?? room.start;
  const paces = safePaces(PACES[a.units ?? settings.units], { dir: room.dir, kg: p.kg });
  const target = { kg, rateKg: a.target.rateKg ?? startPace(paces, room.dir, (rateKg) => paceEats({ kg, rateKg }, p, { settings, now })) };
  return targetFits(target, p) ? target : null;
}
/**
 * Whether a goal weight of before that has a date stays with it: neither another weight nor a pace was chosen, the date is still
 * to come, and from today's weight it asks for a safe pace. @param {{ kg: number|null, rateKg: number|null }|null} target
 */
export function keepsDate(target, goal, { kg, now }) {
  if (goal?.by !== 'date' || target === null || target.rateKg !== null || Math.abs(target.kg - goal.kg) >= 0.05) return false;
  const weeks = (dayEnd(goal.date) - now) / (7 * 86_400_000);
  return weeks > 0 && safePaces([Math.abs(kg - goal.kg) / weeks], { dir: goal.kg < kg ? 'lose' : 'gain', kg }).length === 1;
}
/** When a pace gets there (ms). */
export const reachAt = ({ from, kg, rateKg }, now) => now + (Math.abs(from - kg) / rateKg) * 7 * 86_400_000;

// ---- the day ---------------------------------------------------------------------------------------------------------

const toMin = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const toTime = (min, step = 15) => {
  const m = ((Math.round(min / step) * step) % 1440 + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** Hours of sleep advised by age: [up to this age, from, to] (CDC, About Sleep). */
export const SLEEP_HOURS = Object.freeze([[12, 9, 12], [17, 8, 10], [60, 7, null], [64, 7, 9], [Infinity, 7, 8]]);

/** How long the nights are (minutes) and what is advised for the age; null without both times. */
export function nightOf(a, age) {
  if (!a.wake || !a.bed) return null;
  const min = (toMin(a.wake) - toMin(a.bed) + 1440) % 1440;
  const row = age === null ? null : SLEEP_HOURS.find(([to]) => age <= to);
  return { min, from: row?.[1] ?? null, to: row?.[2] ?? null, short: row ? min < row[1] * 60 : false };
}

/**
 * The times the plan uses, from getting up, going to bed and work: training after work (before it when the evening is too
 * short), a weigh-in and the morning's vitamins after getting up, water from an hour after that to two hours before bed,
 * the last food three hours before bed.
 */
export function timesOf(a, { minor = false } = {}) {
  const wake = toMin(a.wake ?? '07:00');
  let bed = toMin(a.bed ?? (minor ? '21:30' : '22:30'));
  if (bed <= wake) bed += 1440;   // after midnight
  let train = minor ? 17 * 60 : 18 * 60;
  if (a.work?.kind === 'none' && !minor) train = Math.max(wake + 120, 10 * 60);
  if (a.work?.kind === 'fixed') {
    const [from, to] = [toMin(a.work.from), toMin(a.work.to)];
    train = to > from && to + 60 <= bed - 120 ? to + 60 : from - 90 >= wake + 30 ? from - 90 : Math.min(to + 60, bed - 120);
  }
  const until = Math.min(22 * 60, Math.max(17 * 60, bed - 180));
  return { train: toTime(train), weigh: toTime(wake + 15), morning: toTime(wake + 30), noon: DAY_PARTS[1].time,
    evening: toTime(Math.min(bed - 120, 21 * 60)), water: { from: toTime(wake + 60, 30), to: toTime(bed - 120, 30), every: 120 },
    eatUntil: toTime(until, 30) };
}

// ---- the plan --------------------------------------------------------------------------------------------------------

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** My equipment as the answers say; nothing said: unchanged. */
export function equipmentFrom(gear, equipment) {
  if (!gear.length) return equipment ?? null;
  const kinds = GEAR_KINDS.filter((k) => gear.includes(k));
  const asked = ['mat', 'chair', 'bench', 'door'];
  const props = [...list(equipment?.props).filter((p) => !asked.includes(p)), ...gear.flatMap((g) => (g === 'chair' ? ['chair', 'bench'] : ['mat', 'door'].includes(g) ? [g] : []))];
  return { ...(isObj(equipment) ? equipment : {}), kinds: kinds.length ? kinds : ['none'], props };
}

/** What a training week is made from: the goals, the equipment, the kinds it may hold, and the rules' own choice for each day. */
function weekRules(a, p, { library, now }) {
  const eq = equipmentFrom(a.gear, library?.equipment);
  const gear = { kinds: list(eq?.kinds), props: list(eq?.props).length || list(eq?.kinds).length ? list(eq?.props) : null };
  const goals = p.goals.length ? p.goals : ['shape'];
  const strengthOk = strengthPossible({ limits: p.limits, gear, level: p.level, minor: p.minor });
  const rule = a.days.length ? weekKinds({ goals, days: a.days, likes: a.likes, limits: p.limits, level: p.level, today: dayKey(now), strengthOk, older: p.older, minor: p.minor }) : {};
  return { eq, gear, goals, minutes: a.minutes ?? 20, may: kindsFor({ limits: p.limits, strengthOk }), rule,
    forAi: withProps(allowedExercises({ kinds: gear.kinds, limits: p.limits }), gear.props) };
}

/** An AI's answer as this person's week (ai-week.js), or null: checked against the same limits as the rules' own. */
function weekOfAi(answer, a, p, w, { settings, library, now, lang, nameOf }) {
  const taken = list(library?.workouts).map((x) => x.id);
  const first = newStrengthId(now, taken);
  return weekFrom(answer, { days: a.days, kinds: w.may, base: w.rule, limits: p.limits, minutes: w.minutes, rounds: roundsMax(p), lang, defaults: settings.strength,
    exercises: w.forAi, nameOf: (which) => nameOf(`full${which}`), ids: { A: first, B: newStrengthId(now, [...taken, first]) } });
}

/**
 * The question for an AI: the lines the rider reads before they go, what the answer may choose from, and the check of it.
 * Null under 18, without a known age or a training day, and while it is not known what has to be left out.
 * @param {typeof NO_ANSWERS} answers @param {{ settings: object, library?: object|null, weights?: object|null, now: number, lang: string, nameOf: Function }} o
 */
export function weekQuestion(answers, { settings, library = null, weights = null, now, lang, nameOf }) {
  const a = cleanAnswers(answers);
  const p = personFrom(a, { settings, weights, now });
  if (p.minor || p.age === null || p.unsure || !a.days.length) return null;
  const w = weekRules(a, p, { library, now });
  return { lines: askLines({ person: p, answers: a }), exercises: w.forAi, days: a.days, kinds: w.may, minutes: w.minutes,
    check: (answer) => weekOfAi(answer, a, p, w, { settings, library, now, lang, nameOf }) };
}

/** What a training week is made from, as the rider said it: the order counts for the goals alone, the first is the main one. A break is never kept: said again, it is news. */
const MADE_FROM = Object.freeze(['goals', 'days', 'minutes', 'likes', 'often', 'known', 'breakLen', 'gear']);
/** Whether something a week is made from is another now than when the setup opened (`start`) or was saved (`was`). */
function weekChanged(a, p, { start, was }) {
  const flat = (k, v) => (Array.isArray(v) && k !== 'goals' ? [...v].sort() : v);
  return MADE_FROM.some((k) => !same(flat(k, a[k]), flat(k, start[k]))) || p.gentle !== was.gentle || p.leftOut !== was.leftOut
    || Object.keys(a.week).length > 0 || a.ai !== null;
}

/**
 * The whole plan: who it is for, the training week, and the rows of "Your plan" with what is now and what would be.
 * @param {typeof NO_ANSWERS} answers
 * @param {{ settings: object, library?: object|null, weights?: object|null, supplements?: object[], records?: object[], again: boolean,
 *   ringing?: string[], now: number, lang: string, planName: string, nameOf: Function, suppName: (id: string) => string }} o
 *   again: the app has been in use (inUse), so every row says what is now and what would be; ringing: the REMINDERS this phone
 *   posts already
 * @returns {{ person: object, times: object, week: object|null, rows: object[], after: object }} after: the settings as they would be
 */
export function makePlan(answers, { settings, library = null, weights = null, supplements = [], records = [], again, ringing = [], now, lang,
  planName, nameOf, suppName }) {
  const a = cleanAnswers(answers);
  const p = personFrom(a, { settings, weights, now });
  const times = timesOf(a, { minor: p.minor });
  const picked = (id, start) => a.pick[id] ?? start;
  const rows = [];

  // the training week
  const own = weekRules(a, p, { library, now });
  const { eq, gear, goals, minutes, may, rule } = own;
  let week = null;
  let ai = null;
  if (a.days.length) {
    if (a.ai && !p.minor) ai = weekOfAi(a.ai, a, p, own, { settings, library, now, lang, nameOf });   // checked again with every answer that changes
    const kinds = Object.entries({ ...(ai?.kinds ?? rule), ...a.week }).filter(([, k]) => may.includes(k));
    if (kinds.length) {
      week = buildWeek({ kinds: Object.fromEntries(kinds), minutes, level: p.level, goals, limits: p.limits, gear, minor: p.minor, older: p.older,
        progress: p.level === 1 && !p.gentle, now, lang, planName, nameOf, library, defaults: settings.strength, own: ai?.workouts ?? null,
        minutesOf: ai?.minutesOf ?? null });
    }
  }
  const plans = list(library?.plans).map(validatePlan).filter(Boolean);
  const active = plans.filter((x) => !x.paused && x.entries.length);
  const was = settings.health.setup;
  const mine = active.find((x) => x.id === was.plan) ?? null;
  // the setup's own week goes on while nothing it is made from was changed, and nothing in it hurts by what was said now
  const stays = week !== null && mine !== null && !weekChanged(a, p, { start: startAnswers({ settings, library, weights, records, now }), was })
    && (!p.care.length || planSpares(mine, { library, limits: p.limits }));
  const full = !week ? null : plans.length >= MY_PLAN_LIMITS.plans ? 'plans'
    : list(library?.workouts).length + week.workouts.length > EDITOR_LIMITS.workouts ? 'workouts'
      : list(library?.outdoor).length + week.outdoor.length > OUTDOOR_WORKOUT_LIMITS.own ? 'outdoor' : null;
  // by itself a new week comes only when no plan of the rider's own is on, last time's does not go on, and it is known what to leave out
  const weekOn = week !== null && full === null && picked('week', active.every((x) => x === mine) && !stays && !p.unsure);

  // the weekly goal: what the week adds up to. It stays with the week that goes on; with a new one it goes along while it is
  // the setup's own, worked out last time and not changed since. One the rider set stays until they say so
  const g = settings.goals;
  const nowGoal = { minutes: g.weeklyMinutes, strengthDays: g.strengthDays };
  const ours = same(nowGoal, was.weekly);
  const ownGoal = again && !ours && (g.weeklyMinutes !== 150 || g.strengthDays !== 2);
  const sum = again && !weekOn ? null : week;
  const made = sum ? { minutes: sum.goalMinutes, strengthDays: sum.strengthDays } : nowGoal;
  const next = { minutes: a.set.minutes ?? made.minutes, strengthDays: a.set.strengthDays ?? made.strengthDays };
  const goalOn = picked('goal', !ownGoal || same(nowGoal, next) || isNum(a.set.minutes) || isNum(a.set.strengthDays));
  // worked: saved like this it is the setup's own again
  rows.push({ id: 'goal', now: again ? nowGoal : null, next, on: goalOn, same: same(nowGoal, next), planned: sum?.goalMinutes ?? null,
    rests: sum?.rests === true, worked: goalOn && same(next, made) && (sum ? !ownGoal || a.pick.goal === true : ours) });
  // stays: the week of last time goes on as it is; unsure: this one may hold what was left out of it
  if (week) rows.push({ id: 'week', now: active.map((x) => ({ id: x.id, name: x.name })), next: week.days, on: weekOn, stays, unsure: p.unsure, full, easyStart: week.easyStart,
    may, ai: ai && { why: ai.why } });

  // weight: only where the rules leave room for it; a goal the rider has stays until they say so (pick.weight without a target)
  const room = p.minor ? null : weightRoom(p);
  const goalNow = g.weight;
  const target = keepsDate(a.target, goalNow, { kg: p.kg, now }) ? null : targetOf(a, p, { settings, now });
  const weightNext = target ? { kg: target.kg, by: 'rate', date: null, rateKg: target.rateKg, fromKg: p.kg, fromAt: now } : null;
  const sameWeight = goalNow !== null && weightNext !== null && goalNow.by === 'rate' && Math.abs(goalNow.kg - weightNext.kg) < 0.05 && Math.abs(goalNow.rateKg - weightNext.rateKg) < 0.005;
  const wants = goals.some((x) => x === 'lose' || x === 'gain');
  const keeps = weightNext === null && goalNow !== null && !p.doctor && a.pick.weight !== true;
  if (!p.minor && (weightNext || wants || goalNow)) {
    const why = weightNext || keeps ? null : p.gentle ? 'doctor' : !wants || (room && !room.why) ? 'open' : room ? room.why : p.heightCm === null ? 'height' : 'weight';
    const healthy = healthyRange(p.heightCm);
    const inside = healthy !== null && weightNext !== null && inRange(weightNext.kg, { min: healthy.minKg, max: healthy.maxKg });   // else it is a step on the way there
    rows.push({ id: 'weight', now: goalNow, next: keeps ? goalNow : weightNext, why, healthy: inside, same: sameWeight || keeps, from: p.kg, by: weightNext ? reachAt({ from: p.kg, ...target }, now) : null,
      on: (weightNext !== null || goalNow !== null) && !keeps && picked('weight', true), asks: room !== null && !room.why && !p.gentle });
  }
  const weightOn = rows.find((r) => r.id === 'weight')?.on === true;
  const goalAfter = weightOn ? (sameWeight ? goalNow : weightNext) : goalNow;

  // the day's food and water, with everything above in place
  const food = settings.health.food;
  const water = settings.health.water;
  const noKcal = p.eating ? 'eating' : p.pregnant ? 'pregnant' : null;   // no number at all: not the app's to give
  const foodOn = !p.minor && noKcal === null && picked('food', !again || !food.goalOff);
  const strong = goals.includes('muscle') || goals.includes('gain');
  const foodAfter = { ...food, goalOff: p.minor ? food.goalOff : !foodOn, weightGoal: p.doctor ? false : food.weightGoal,
    goalKcal: a.set.kcal ?? food.goalKcal, proteinPerKg: food.proteinPerKg ?? (strong && !p.minor && !p.gentle ? 1.6 : null) };
  const waterAfter = { ...water, goalMl: a.set.waterMl ?? water.goalMl };
  const after = patchSettings(settings, { profile: p.profile, goals: { weight: goalAfter }, health: { food: foodAfter, water: waterAfter } });
  const at = weights ?? { entries: [] };
  const weightsAfter = weighInDue(a, weights) ? withEntry(at, { id: 'setup', at: now, kg: a.kg }) : at;
  const kcalAfter = dayGoal({ settings: patchSettings(after, { health: { food: { ...foodAfter, goalOff: false } } }), weights: weightsAfter, records, now });
  const kcalNow = again ? dayGoal({ settings, weights: at, records, now }) : null;
  if (noKcal && (p.eating || !p.minor)) rows.push({ id: 'food', now: kcalNow?.base ?? null, next: null, on: picked('food', true), why: noKcal, off: true });
  else if (!p.minor) {
    rows.push({ id: 'food', now: kcalNow?.base ?? null, next: kcalAfter.base, goal: kcalAfter, macros: macroTargets({ goal: kcalAfter, settings: after }), on: foodOn && kcalAfter.base !== null,
      missing: kcalAfter.missing, guess: p.kg === null, own: isNum(foodAfter.goalKcal), same: again && kcalNow.base === kcalAfter.base && foodOn === !food.goalOff });
  }
  const tiles = settings.health.tiles.off;
  const mlNow = waterGoal(settings, { now });
  const mlNext = waterGoal(after, { now });
  rows.push({ id: 'water', now: again ? mlNow : null, next: mlNext, on: picked('water', !again || !tiles.includes('water')), same: again && mlNow === mlNext,
    own: isNum(waterAfter.goalMl), guess: p.kg === null && !p.minor, heart: p.care.includes('heart') });

  // fasting only when the rider wants it; blood results and vitamins only for adults
  const fast = p.minor ? null : p.doctor ? 'no' : p.kept ? null : a.fast;
  const fastNow = { on: !tiles.includes('fasting'), plan: settings.health.fasting.plan, eatUntil: settings.health.fasting.eatUntil, ownHours: settings.health.fasting.ownHours };
  if (fast !== null && (fast !== 'no' || (again && fastNow.on) || (a.fast !== null && a.fast !== 'no'))) {
    rows.push({ id: 'fasting', now: again ? fastNow : null, next: fast === 'no' ? null : { plan: fast, eatUntil: times.eatUntil }, why: p.doctor ? 'doctor' : null,
      on: picked('fasting', true), same: again && (fast === 'no' ? !fastNow.on : fastNow.on && fastNow.plan === fast) });
  }
  const have = supplements.filter((x) => !x.off).map((x) => x.name.toLowerCase());
  const suppTime = a.set.suppsAt ?? times[a.suppTime ?? 'morning'];
  const add = p.minor ? [] : a.supps.map((id) => ({ id, name: suppName(id) })).filter((x) => x.name && !have.includes(x.name.toLowerCase()));
  if (add.length) rows.push({ id: 'vitamins', now: again ? have.length : null, next: add, time: suppTime, on: picked('vitamins', true) });
  if (a.labs.length && !p.minor && p.age !== null) rows.push({ id: 'labs', next: a.labs, on: picked('labs', true) });

  // reminders: what is set already stays as it is
  const trainDays = weekOn ? week.days.map((d) => d.day) : g.reminders.days;
  const remind = [
    trainDays.length > 0 && { id: 'train', days: trainDays, time: a.set.trainAt ?? (g.reminders.days.length ? g.reminders.time : times.train), was: g.reminders.days.length > 0, start: true },
    (add.length > 0 || have.length > 0) && !p.minor && { id: 'vitamins', time: suppTime, was: ringing.includes('vitamins'), start: add.length > 0 },
    (weightOn || keeps) && goalAfter !== null && { id: 'weigh', days: g.weighIn.days.length ? g.weighIn.days : ['MO'], time: a.set.weighAt ?? (g.weighIn.days.length ? g.weighIn.time : times.weigh), was: g.weighIn.days.length > 0, start: true },
    { id: 'water', ...(water.remind ?? times.water), was: water.remind !== null, start: false },
  ].filter(Boolean).map((r) => ({ ...r, on: a.remind[r.id] ?? (r.was || (r.start && (!again || r.id === 'vitamins'))) }));
  rows.push({ id: 'remind', items: remind, on: picked('remind', true) });

  return { person: p, times, week, rows: PLAN_ROWS.map((id) => rows.find((r) => r.id === id)).filter(Boolean), after, answers: a, equipment: eq, again };
}

/** Whether the weight typed is a weigh-in of its own: the first one, or another than the last. */
export function weighInDue(a, weights) {
  if (a.kg === null) return false;
  const last = latestWeighIn(weights);
  return last === null || Math.abs(last.kg - a.kg) >= 0.05;
}

// ---- saving ----------------------------------------------------------------------------------------------------------

/**
 * Everything to write for a plan, with only the rows that are on. `library` is for intoLibrary(); reminders say which this
 * device should post (or a calendar should get).
 * @param {ReturnType<typeof makePlan>} plan
 * @param {{ settings: object, library?: object|null, weights?: object|null, heights?: object[], people?: object[], now: number, rnd?: () => number }} o
 * @returns {{ patch: object, weighIn: object|null, height: object|null, supplements: object[], labs: object[], library: object, reminders: object[] }}
 */
export function setupChanges(plan, { settings, library = null, weights = null, heights = [], people = [], now, rnd = Math.random }) {
  const { answers: a, person: p, week } = plan;
  const row = (id) => plan.rows.find((r) => r.id === id) ?? null;
  const on = (id) => row(id)?.on === true;
  const was = settings.health;
  const off = new Set(was.tiles.off);
  const health = {};
  const goals = {};
  const profile = {};
  if (a.birthDate && a.birthDate !== settings.profile.birthDate) Object.assign(profile, { birthDate: a.birthDate, birthYear: Number(a.birthDate.slice(0, 4)) });
  if (a.sex && a.sex !== settings.profile.sex) profile.sex = a.sex;
  if (a.life && a.life !== settings.profile.lifestyle) profile.lifestyle = a.life;
  if (a.heightCm !== null && a.heightCm !== knownHeight(settings.profile)) Object.assign(profile, { heightCm: a.heightCm, heightSet: true });
  if (a.kg !== null) profile.weightKg = a.kg;

  if (on('goal')) Object.assign(goals, { weeklyMinutes: row('goal').next.minutes, strengthDays: row('goal').next.strengthDays });
  if (on('weight') && !row('weight').same) goals.weight = row('weight').next;

  const food = row('food');
  if (food?.off) {   // an eating disorder, pregnancy: no calorie goal
    if (food.on) {
      health.food = { ...was.food, goalOff: true, weightGoal: false };
      if (p.eating) for (const id of EATING_OFF) off.add(id);
    }
  } else if (food) {
    const { weightGoal, proteinPerKg, goalKcal } = plan.after.health.food;
    health.food = { ...was.food, weightGoal, proteinPerKg, goalKcal, goalOff: food.on ? false : food.next !== null || was.food.goalOff };
    if (!plan.again && food.next !== null && !food.on) off.add('food');
  }
  if (p.minor && !plan.again) for (const id of MINOR_OFF) off.add(id);
  const water = row('water');
  const remind = row('remind');
  const item = (id) => (remind?.on ? remind.items.find((r) => r.id === id && r.on) : null) ?? null;
  if (water.on) off.delete('water');
  else off.add('water');
  const drink = water.on ? item('water') : null;
  health.water = { ...was.water, goalMl: plan.after.health.water.goalMl, remind: drink ? { from: drink.from, to: drink.to, every: drink.every } : remind?.on ? null : was.water.remind };
  const fasting = row('fasting');
  if (fasting?.on && fasting.next) {
    // noted: its question showed who should not fast (fast.safe.*), so the fasting page need not ask for the plan again
    health.fasting = { ...was.fasting, plan: fasting.next.plan, eatUntil: fasting.next.eatUntil, noted: true };
    off.delete('fasting');
  } else if (fasting?.on || !plan.again) off.add('fasting');   // not wanted: it is not on Today
  const supplements = on('vitamins') ? row('vitamins').next.map((x) => ({ id: newEntryId('s', now, rnd), at: now, name: x.name, dose: null, unit: 'tablet',
    times: [row('vitamins').time], days: null, off: false, food: null, note: '', until: null, stock: null, past: [] })) : [];
  if (supplements.length) off.delete('supplements');
  else if (!plan.again) off.add('supplements');
  health.tiles = { ...was.tiles, off: [...off] };

  const kinds = on('week') ? new Set(week.days.map((d) => d.kind)) : new Set();
  const activities = Object.fromEntries([['bike', 'bike'], ['walk', 'outdoor'], ['run', 'outdoor'], ['ride', 'outdoor'], ['strength', 'strength'],
    ['stretch', 'stretch'], ['mobility', 'mobility'], ['yoga', 'yoga'], ['pilates', 'pilates']].filter(([k, act]) => kinds.has(k) && settings.activities[act] === false).map(([, act]) => [act, true]));
  const train = item('train');
  if (remind?.on) {
    if (train) goals.reminders = { days: train.days, time: train.time };
    else if (remind.items.some((r) => r.id === 'train' && r.was)) goals.reminders = { days: [], time: settings.goals.reminders.time };
    const weigh = item('weigh');
    if (weigh) goals.weighIn = { days: weigh.days, time: weigh.time };
    else if (remind.items.some((r) => r.id === 'weigh' && r.was) || p.eating) goals.weighIn = { days: [], time: settings.goals.weighIn.time };
  }
  const planId = on('week') ? week.plan.id : row('week')?.stays ? was.setup.plan : null;   // a week turned down: the plan that goes on is not made from these answers
  health.setup = { ...was.setup, at: now, goals: p.goals, often: a.often, known: a.known, days: a.days, minutes: a.minutes, likes: a.likes, work: a.work,
    wake: a.wake, bed: a.bed, diet: a.diet, gentle: p.gentle, leftOut: p.leftOut, card: false, plan: planId, weekly: row('goal').worked ? row('goal').next : null };

  const patch = { ...(a.units ? { units: a.units } : {}), profile, goals, health, ...(Object.keys(activities).length ? { activities } : {}) };
  const me = heightPerson(ME, people, { profile: p.profile });
  const tall = a.heightCm !== null && a.heightCm !== knownHeight(settings.profile)
    && (isGrowing(me, now) === true || heights.some((h) => h.who === ME));
  return {
    patch,
    // under 18, or an eating disorder now or before: the weight only serves the numbers behind the scenes, no log begins
    weighIn: weighInDue(a, weights) && !p.eating && !p.minor ? { id: entryId(now, rnd), at: now, kg: a.kg } : null,
    height: tall ? { at: now, cm: a.heightCm, who: ME } : null,
    supplements,
    labs: on('labs') ? row('labs').next.map((x) => ({ ...x, id: newEntryId('b', x.at, rnd) })) : [],
    library: { workouts: on('week') ? week.workouts : [], outdoor: on('week') ? week.outdoor : [], plan: on('week') ? week.plan : null,
      pause: on('week') ? row('week').now.map((x) => x.id) : [], equipment: a.gear.length ? equipmentFrom(a.gear, library?.equipment) : null },
    reminders: remind?.on ? remind.items : [],
  };
}

/**
 * The library with a plan's workouts in it, the plan first, and the plans it takes the place of switched off — never
 * deleted. @param {object} lib the library's draft (ctx.library.update) @param {object} c setupChanges().library
 * @returns {boolean} false: one of its lists was full, and nothing was changed
 */
export function intoLibrary(lib, c) {
  if (!c.plan) {
    if (c.equipment) lib.equipment = c.equipment;
    return true;
  }
  const workouts = c.workouts.reduceRight((l, w) => putWorkout(l, w), list(lib.workouts));
  const outdoor = [...c.outdoor, ...list(lib.outdoor)];
  const paused = list(lib.plans).map((x) => (c.pause.includes(x?.id) ? { ...x, paused: true } : x));
  const put = putPlan(paused, c.plan);
  if (!put.saved || outdoor.length > OUTDOOR_WORKOUT_LIMITS.own || c.workouts.some((w) => !workouts.some((x) => x.id === w.id))) return false;
  Object.assign(lib, { workouts, outdoor, plans: put.list, ...(c.equipment ? { equipment: c.equipment } : {}) });
  return true;
}

// ---- the draft -------------------------------------------------------------------------------------------------------

export { DRAFT_HOURS, SETUP_KV } from './setup-settings.js';

/** @param {unknown} raw @param {number} now @returns {{ v: 1, at: number, again: boolean, step: string, answers: typeof NO_ANSWERS }|null} */
export function cleanDraft(raw, now) {
  if (!draftWaits(raw, now) || !SETUP_STEPS.includes(raw.step)) return null;
  return { v: 1, at: raw.at, again: raw.again === true, step: raw.step, answers: cleanAnswers(raw.answers) };
}

/**
 * A draft's answers as the setup goes on with them. After "later" the rider may have changed in the app what they had said
 * about themselves: the app's own value counts then. @param {{ again: boolean, answers: typeof NO_ANSWERS }} draft cleanDraft()
 * @param {{ start: typeof NO_ANSWERS, settings: object }} o start: startAnswers()
 */
export function resumeAnswers(draft, { start, settings }) {
  if (draft.again || settings.onboarded !== true) return draft.answers;
  const known = ['units', 'birthDate', 'sex', 'heightCm', 'kg'].filter((k) => start[k] !== null);
  return { ...draft.answers, ...Object.fromEntries(known.map((k) => [k, start[k]])) };
}

/**
 * Whether the app holds anything the rider did or chose before: then the plan says what is now and what would be, and puts
 * nothing in its place without them.
 * @param {{ settings: object, library?: object|null, weights?: object|null, supplements?: object[], records?: object[] }} o
 */
export function inUse({ settings, library = null, weights = null, supplements = [], records = [] }) {
  const g = settings.goals;
  const { setup, food, water, fasting } = settings.health;
  return setup.at !== null || weighIns(weights).length > 0 || records.length > 0 || supplements.length > 0
    || list(library?.plans).length > 0 || list(library?.workouts).length > 0 || g.weeklyMinutes !== 150 || g.strengthDays !== 2
    || g.weight !== null || g.reminders.days.length > 0 || g.weighIn.days.length > 0 || isNum(food.goalKcal) || isNum(water.goalMl)
    || water.remind !== null || fasting.noted === true;
}
