// The strength summary and detail (2.0 H10; UX_SPEC §5.17, PLAN §4.8): #/ride/<id>?new=1 and #/ride/<id> for every
// record that is not a ride — detail.js hands them over by kind (its one-line hook). One header (a new best, the
// workout complete, the weekly goal, a streak, else plain), time · reps · kcal, "How did it feel?" (the summary is
// saved first; the rating rebuilds the load), the workout card, the exercises with last time and the set editor, the
// achievements, an insight, heart rate with a strap, notes, About this data, rename, Do it again, delete with Undo.
// Pure helpers are exported for tests/strength-log.test.mjs; styles css/strength-log.css; copy the H10 block of en.js.
// 2.1 (H7, D38): the strength-days goal — the STRENGTH GOAL header after the weekly goal's, and its card in the strip,
// on the workout that reached it (js/train/strength-week.js; copy the 2.1 H7 block, tests/strength-week.test.mjs).

import { DASH, fmtDuration, fmtInt, fmtLoad, isNum, kgToLb, lbToKg } from '../../core/format.js';
import { DONE_STATUSES, WEEKLY_RULE, isDemo, isStrength } from '../../core/activity.js';
import { styleOfWorkout } from '../../core/exercises.js';
import { strengthWorkoutById } from '../../core/strength-library.js';
import { STRENGTH_LIMITS, isReadyMade, workoutTotals } from '../../core/strength.js';
import { ageGate, bornOf } from '../../core/social.js';   // 4.18.0 under 16 nothing gets heavier
import { pairOf, summarizeStrength } from '../../train/strength-summary.js';
import { PR_MEASURES, lastSets, parsePrKey, strengthAchievements } from '../../train/strength-records.js';
import { reachedStrengthGoal } from '../../train/strength-week.js';   // 2.1 the STRENGTH GOAL header (H7, D38)
import { streakShown } from '../../ride/insights.js';   // 4.17.0 the flame counts weeks (D81)
import { STRINGS, t } from '../strings.js';
import { createComboCard, createDoneButton, leaveSession, sessionMenuItem } from '../combo-run.js';   // 2.4.2 Sessions (UX §7.47); 3.14 (D57)
import {
  PROGRESS_RULES, amrapScores, applyNext, backFrom, holdsNext, nextRows, sameData,
} from '../../train/strength-progress.js';   // 2.5.0, 2.6.1 (UX §7.48–7.49)
import { strengthBadgeCards } from '../badges.js';   // 2.7.0 strength rewards (UX §7.50)
import { withChallengeCard, workoutChallengeAchievement } from '../challenge.js';   // monthly challenges (UX §7.29, §7.50)
import {
  HR_CARD_MIN_SEC, NAME_MAX, RPE_VALUES, cleanRideName, dateTimeLabel, deviceText, hrSeconds, hrStats, rpeWord,
  timeSpanLabel,
} from './detail.js';
import { barActions } from '../page-head.js';   // 4.6 (D69): the magnifier
import { friendsRow } from '../social-share.js';   // 4.12 (D76)
import { isHand } from '../../core/activity.js';   // 4.19.0 an activity added by hand (D84, UX §7.92)
import { openHandSheet } from '../hand-sheet.js';
import { handAboutLines, handWord } from '../hand-words.js';

const NOTES_MAX = 2000;
const SEG_MAX = 300;                       // the workout card's bar: one segment per planned set, at most this many
const SKIPPED = 'skipped';
const has = (key) => typeof STRINGS[key] === 'string';
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const pos = (v) => (isNum(v) && v > 0 ? v : 0);
const setsOf = (r) => (Array.isArray(r?.strength?.sets) ? r.strength.sets.filter((s) => isObj(s) && typeof s.ex === 'string') : []);
const isDoneSet = (s) => DONE_STATUSES.includes(s?.status);

// ---- names ------------------------------------------------------------------------------------------------------

const SLOT_OF = (h) => (h >= 5 && h < 11 ? 'morning' : h >= 11 && h < 14 ? 'lunch' : h >= 14 && h < 17 ? 'afternoon'
  : h >= 17 && h < 22 ? 'evening' : 'night');

/**
 * A record's name as History, the summary and the detail show it (PLAN §3.1): the typed name; for a strength workout
 * its workout's — an own workout's typed name, a library one's `sw.<id>.name` — else the automatic "Evening workout"
 * by the local start hour (`str.autoName.<slot>`, the ride names' hours); any other kind "Activity" — 4.19.0: one
 * added by hand its sport ("Swim", "Football").
 * @param {object} record
 * @returns {string}
 */
export function strengthName(record) {
  const typed = typeof record?.name === 'string' ? record.name.replace(/\s+/g, ' ').trim() : '';
  if (typed) return typed;
  if (!isStrength(record)) return handWord(record) ?? t('str.kind.other');
  return workoutTitle(record.strength?.workout) ?? autoName(record.startedAt);
}

/** The automatic name of a workout started at `ms` ("Evening workout"); "Workout" without a usable time. */
function autoName(ms) {
  const d = isNum(ms) ? new Date(ms) : null;
  if (!d || Number.isNaN(d.getTime())) return t('wo.sum.title');
  return t(`str.autoName.${SLOT_OF(d.getHours())}`);
}

/** The workout's own name: an own workout's typed name, a library workout's `sw.<id>.name`; null when neither. */
function workoutTitle(workout) {
  const typed = typeof workout?.name === 'string' ? workout.name.trim() : '';
  if (typed) return typed;
  const key = typeof workout?.id === 'string' && workout.id ? `sw.${workout.id}.name` : null;
  return key && has(key) ? t(key) : null;
}

/**
 * The name of an exercise in a record: the catalogue's `ex.<id>.name`, else an own exercise's typed name (copied
 * into the workout it ran, 2.1), else "Exercise".
 * @param {string} id
 * @param {object|null} [workout] record.strength.workout
 */
export function exerciseName(id, workout = null) {
  if (typeof id === 'string' && has(`ex.${id}.name`)) return t(`ex.${id}.name`);
  const own = (Array.isArray(workout?.exercises) ? workout.exercises : []).find((x) => isObj(x) && x.id === id);
  const typed = typeof own?.name === 'string' ? own.name.trim() : '';
  return typed || t('str.exercise');
}

/** The exercise as said inside a sentence ("push-ups", `ex.<id>.voice`), else its name. */
function exerciseWord(id, workout) {
  return typeof id === 'string' && has(`ex.${id}.voice`) ? t(`ex.${id}.voice`) : exerciseName(id, workout);
}

/**
 * A band as words: "Blue band" when its colour is known, else its level ("Heavy band"); null without either.
 * @param {{ level?: number, colour?: string|null }|null} band
 * @param {{ levelOnly?: boolean }} [opts]
 */
export function bandText(band, { levelOnly = false } = {}) {
  if (!isObj(band)) return null;
  const colour = typeof band.colour === 'string' ? band.colour : null;
  if (!levelOnly && colour && has(`band.color.${colour}`)) return t('ssum.band.colour', { colour: t(`band.color.${colour}`) });
  const level = isNum(band.level) ? Math.round(band.level) : null;
  return level !== null && has(`band.level.${level}`) ? t('ssum.band.level', { level: t(`band.level.${level}`) }) : null;
}

// ---- the sets ---------------------------------------------------------------------------------------------------

/** A set's shown value: reps ("12"), seconds held ("0:30"), "—" when skipped. */
function setValue(s) {
  if (s.status === SKIPPED) return t('ssum.ex.skipped');
  if (s.mode === 'time') return fmtDuration(pos(s.sec));
  return fmtInt(pos(s.reps));
}

/** The sets of one exercise with each-side pairs joined ("10 / 10"), in their order. */
function pairSides(list) {
  const out = [];
  for (let i = 0; i < list.length; i += 1) {
    const s = list[i];
    const next = list[i + 1];
    if (s.side === 'L' && next?.side === 'R' && next.block === s.block && next.round === s.round && next.set === s.set) {
      out.push({ sets: [s, next], text: t('ssum.ex.side', { left: setValue(s), right: setValue(next) }) });
      i += 1;
    } else {
      out.push({ sets: [s], text: setValue(s) });
    }
  }
  return out;
}

/** "12 · 12 · 10 reps", "0:30 · 0:30", plus the load ("· 8 kg", "· up to 10 kg", "· Heavy band"). */
function setsLine(list, { units = 'metric', pair = false, loads = true } = {}) {
  const groups = pairSides(list);
  const values = groups.map((g) => g.text).join(' · ');
  const reps = list.some((s) => s.mode !== 'time');
  const oneRep = groups.length === 1 && list.length === 1 && list[0].status !== SKIPPED && pos(list[0].reps) === 1;
  const line = reps ? t(oneRep ? 'ssum.ex.rep' : 'ssum.ex.reps', { values }) : values;
  if (!loads) return line;   // 2.10.2 Share what you did: no weight goes out
  const done = list.filter(isDoneSet);
  const kgs = done.map((s) => (isNum(s.kg) && s.kg > 0 ? s.kg : null)).filter((v) => v !== null);
  let load = null;
  if (kgs.length) {
    const top = Math.max(...kgs);
    load = fmtLoad(top, units, { pair });
    if (kgs.some((v) => v !== top)) load = t('ssum.ex.upTo', { load });
  } else {
    const bands = done.map((s) => s.band).filter((b) => isObj(b) && isNum(b.level));
    if (bands.length) load = bandText(bands.reduce((a, b) => (b.level > a.level ? b : a)));
  }
  return load ? t('ssum.ex.withLoad', { sets: line, load }) : line;
}

/** Whether an exercise's sets were done with a pair of dumbbells: the summary's rule (the set, its target, its item). */
const pairOfSets = (list, workout = null) => list.some((s) => pairOf(s, workout));

/**
 * The Exercises card (UX §5.17): one row per exercise in the order first done, its sets ("12 · 12 · 10 reps · 8 kg",
 * a skipped set "—", each side "10 / 10"), a PR flag and "Last time: …" from the newest earlier workout with it.
 * @param {object} record
 * @param {{ units?: 'metric'|'imperial', records?: object[] }} [opts] records: every stored record (last time)
 * @returns {{ ex: string, name: string, line: string, last: string|null, pr: boolean, skipped: boolean,
 *   sets: object[] }[]}
 */
export function exerciseRows(record, { units = 'metric', records = [] } = {}) {
  const sets = setsOf(record);
  const workout = record?.strength?.workout ?? null;
  const order = [];
  const byEx = new Map();
  for (const s of sets) {
    if (!byEx.has(s.ex)) { byEx.set(s.ex, []); order.push(s.ex); }
    byEx.get(s.ex).push(s);
  }
  const prs = new Set(prAchievements(record).map((a) => a.ex));
  const before = isNum(record?.startedAt) ? record.startedAt : Infinity;
  let prev = {};
  try {
    prev = lastSets(Array.isArray(records) ? records.filter((r) => r?.id !== record?.id) : [], order, { before });
  } catch {
    prev = {};
  }
  return order.map((ex) => {
    const list = byEx.get(ex);
    const earlier = Array.isArray(prev[ex]) ? prev[ex].map((p) => ({ ...p, status: p.status ?? 'done' })) : null;
    return {
      ex, name: exerciseName(ex, workout), line: setsLine(list, { units, pair: pairOfSets(list, workout) }),
      last: earlier?.length ? t('ssum.ex.last', { sets: setsLine(earlier, { units, pair: earlier.some((p) => p.pair) }) }) : null,
      pr: prs.has(ex), skipped: list.every((s) => s.status === SKIPPED), sets: list,
    };
  });
}

/**
 * 2.10.2 Share what you did: one row per exercise done, as the Exercises card lists them, never with a load (no
 * weight goes out) nor last time; an exercise skipped altogether is left out.
 * @param {object} record
 * @returns {{ name: string, line: string }[]}
 */
export function doneRows(record) {
  const sets = setsOf(record);
  const workout = record?.strength?.workout ?? null;
  const byEx = new Map();
  for (const s of sets) {
    if (!byEx.has(s.ex)) byEx.set(s.ex, []);
    byEx.get(s.ex).push(s);
  }
  return [...byEx].filter(([, list]) => list.some(isDoneSet))
    .map(([ex, list]) => ({ name: exerciseName(ex, workout), line: setsLine(list, { loads: false }) }));
}

/**
 * 2.10.4: what was done as a result link carries it (share-model validateDone, kind 'str'): the day, moving time,
 * exercises, reps, sets, each exercise's sets as numbers (a pair for each side, null when skipped; a catalogue id, else
 * the exercise's name — never an id of yours), never a load; the average heart rate only when ticked.
 * @param {object} record
 * @param {{ hr?: boolean, day?: (ms: number) => string }} [opts] day: share-model doneDay
 * @returns {object}
 */
export function doneResult(record, { hr = false, day = null } = {}) {
  const { reps, sets } = countsOf(record);
  const workout = record?.strength?.workout ?? null;
  const byEx = new Map();
  for (const s of setsOf(record)) {
    if (!byEx.has(s.ex)) byEx.set(s.ex, []);
    byEx.get(s.ex).push(s);
  }
  const ex = [...byEx].filter(([, list]) => list.some(isDoneSet)).map(([id, list]) => {
    const m = list.some((s) => s.mode !== 'time') ? 'r' : 't';
    const val = (s) => (s.status === SKIPPED ? null : Math.round(pos(m === 't' ? s.sec : s.reps)));
    const e = typeof id === 'string' && has(`ex.${id}.name`) ? id : exerciseName(id, workout);
    return [e, m, pairSides(list).map((g) => (g.sets.length === 2 ? g.sets.map(val) : val(g.sets[0])))];
  });
  const avg = record?.summary?.avgHr;
  return { k: 'str', t: typeof day === 'function' ? day(record?.startedAt) : '', ms: Math.round(activeSecOf(record)),
    ...(hr && isNum(avg) && avg > 0 ? { hr: Math.round(avg) } : {}), n: ex.length, rp: reps, st: sets, ex };
}

/**
 * 2.10.2: the result's line: "24 min · 5 exercises · 120 reps" (sets when nothing counts reps), with "avg 132 bpm"
 * only when the rider ticks it and the workout has one.
 * @param {object} record
 * @param {{ hr?: boolean }} [opts]
 * @returns {string}
 */
export function doneLine(record, { hr = false } = {}) {
  const { reps, sets } = countsOf(record);
  const exercises = exercisesIn(setsOf(record).filter(isDoneSet));
  const parts = [fmtDuration(activeSecOf(record)), t('wt.count.exercises', { n: exercises }),
    reps > 0 ? t('done.reps', { n: reps }) : t('wt.count.sets', { n: sets })];
  const avg = record?.summary?.avgHr;
  if (hr && isNum(avg) && avg > 0) parts.push(t('done.bpm', { n: Math.round(avg) }));
  return parts.join(' · ');
}

/** 4.17.1: how many exercises these sets are of: one that comes twice in the workout counts twice, as in the player. */
export const exercisesIn = (sets) => new Set(sets.map((x) => `${x.block}:${x.item ?? x.ex}`)).size;

/** Planned work sets of the workout as run (each side counts, as each is logged); the logged count when unknown. */
export function plannedSets(record) {
  let n = 0;
  try {
    n = workoutTotals(record?.strength?.workout).sets;
  } catch {
    n = 0;
  }
  return n > 0 ? n : setsOf(record).length;
}

/** The workout's items in order (block, item index, exercise): "exercise n of count" numbers them. */
function itemList(workout) {
  const out = [];
  (Array.isArray(workout?.blocks) ? workout.blocks : []).forEach((b, bi) => {
    (Array.isArray(b?.items) ? b.items : []).forEach((it, k) => { if (isObj(it)) out.push({ block: bi, item: k, ex: it.ex }); });
  });
  return out;
}

/**
 * The workout card (UX §5.17, the ride's `.wo-sum` reused): "Full body circuit · completed" / "· stopped at
 * exercise 5 of 8" / "· 2 sets skipped", one bar segment per planned set (done filled, skipped hollow, not reached
 * dim) and "18 of 18 sets · 24:10".
 * @param {object} record
 * @returns {{ name: string, complete: boolean, line: string, time: string,
 *   segments: { state: 'done'|'skipped'|'todo' }[] }}
 */
export function workoutCardModel(record) {
  const sets = setsOf(record);
  const total = plannedSets(record);
  const done = sets.filter(isDoneSet).length;
  const skipped = sets.filter((s) => s.status === SKIPPED).length;
  const name = workoutTitle(record?.strength?.workout) ?? strengthName(record);
  const complete = isComplete(record);
  let line;
  if (complete) {
    line = t('ssum.completed', { name });
  } else if (sets.length < total && sets.length > 0) {
    const items = itemList(record?.strength?.workout);
    const last = sets[sets.length - 1];
    const at = items.findIndex((it) => it.block === last.block && it.ex === last.ex);
    line = at >= 0 ? t('ssum.stopped', { name, at: at + 1, count: items.length }) : t('ssum.skipped', { name, n: skipped });
  } else {
    line = t('ssum.skipped', { name, n: skipped });
  }
  const segments = sets.slice(0, SEG_MAX).map((s) => ({ state: s.status === SKIPPED ? 'skipped' : 'done' }));
  for (let i = segments.length; i < Math.min(total, SEG_MAX); i += 1) segments.push({ state: 'todo' });
  const time = activeSecOf(record);
  return { name, complete, line, segments,
    time: t('ssum.setsTime', { sets: t('ssum.ofSets', { done, n: total }), time: fmtDuration(time) }) };
}

/** Every planned set done, none skipped (a skipped set, Hold to finish or an early save breaks it). */
export function isComplete(record) {
  const sets = setsOf(record);
  const total = plannedSets(record);
  return total > 0 && sets.length >= total && sets.every(isDoneSet);
}

/** The active time: summary.movingSec, else the span start → end, else 0 (never "--"). */
function activeSecOf(record) {
  const s = record?.summary;
  if (isNum(s?.movingSec) && s.movingSec >= 0) return s.movingSec;
  if (isNum(record?.startedAt) && isNum(record?.endedAt) && record.endedAt > record.startedAt) {
    return (record.endedAt - record.startedAt) / 1000;
  }
  return 0;
}

// ---- the headline -----------------------------------------------------------------------------------------------

/** Reps and done sets of a workout: its summary's, else counted from its done sets. */
function countsOf(record) {
  const s = isObj(record?.summary) ? record.summary : {};
  const done = setsOf(record).filter(isDoneSet);
  return {
    reps: isNum(s.reps) && s.reps >= 0 ? s.reps : done.reduce((a, x) => a + pos(x.reps), 0),
    sets: isNum(s.sets) && s.sets >= 0 ? s.sets : done.length,
  };
}

/**
 * The trio under the header (UX §5.17): TIME (active) · REPS (SETS when no set counts reps; 4.17.0 EXERCISES for a
 * stretch, yoga or Pilates workout: the poses done, as the player counts them) · KCAL (est.); without
 * calories the heart rate, else the exercises — a tile never shows "--".
 * @param {object} record
 * @returns {{ key: string, label: string, value: string, est: boolean }[]}
 */
export function strengthBig3(record) {
  const s = isObj(record?.summary) ? record.summary : {};
  const sets = setsOf(record);
  const { reps, sets: doneN } = countsOf(record);
  const items = [{ key: 'time', label: t('sum.big3.time'), value: fmtDuration(activeSecOf(record)), est: false }];
  if (!isStrength(record)) {
    // a newer app's kind: what every kind has (summary.movingSec, kcal)
    if (isNum(s.kcal)) items.push({ key: 'kcal', label: t('sum.big3.kcal'), value: fmtInt(s.kcal), est: true });
    return items;
  }
  const poses = styleOfWorkout(record.strength?.workout) === 'strength' ? 0
    : exercisesIn(sets.filter(isDoneSet));
  if (poses > 0) items.push({ key: 'exercises', label: t('ssum.big3.exercises'), value: fmtInt(poses), est: false });
  else items.push(reps > 0 ? { key: 'reps', label: t('ssum.big3.reps'), value: fmtInt(reps), est: false }
    : { key: 'sets', label: t('ssum.big3.sets'), value: fmtInt(doneN), est: false });
  if (isNum(s.kcal)) items.push({ key: 'kcal', label: t('sum.big3.kcal'), value: fmtInt(s.kcal), est: true });
  else if (isNum(s.avgHr)) items.push({ key: 'avgHr', label: t('sum.big3.avgHr'), value: fmtInt(s.avgHr), est: false });
  else if (poses > 0) return items;   // never the same tile twice
  else items.push({ key: 'exercises', label: t('ssum.big3.exercises'), value: fmtInt(exercisesIn(sets)), est: false });
  return items;
}

/**
 * The caption under the trio: "Volume 4200 kg · paused 1:05" (volume only with weights, through fmtLoad), "Volume
 * 4200 kg", "Elapsed 26:30 · paused 1:05"; null when there is neither.
 * @param {object} record
 * @param {'metric'|'imperial'} [units]
 */
export function strengthCaption(record, units = 'metric') {
  const s = isObj(record?.summary) ? record.summary : {};
  // a whole number in the rider's unit: "Volume 1301 lb", never the rounded kilograms converted ("1300.7 lb")
  const whole = (kg) => (units === 'imperial' ? lbToKg(Math.round(kgToLb(kg))) : Math.round(kg));
  const volume = isNum(s.volumeKg) && s.volumeKg > 0 ? fmtLoad(whole(s.volumeKg), units) : null;
  const paused = isNum(s.pausedSec) && s.pausedSec >= 1 ? fmtDuration(s.pausedSec) : null;
  if (volume && paused) return t('ssum.caption.volumePaused', { volume, paused });
  if (volume) return t('ssum.caption.volume', { volume });
  if (!paused) return null;
  const span = isNum(record?.endedAt) && isNum(record?.startedAt) ? (record.endedAt - record.startedAt) / 1000 : null;
  const elapsed = isNum(s.elapsedSec) ? s.elapsedSec : span;
  return isNum(elapsed) && elapsed >= 0 ? t('sum.elapsedCaption', { elapsed: fmtDuration(elapsed), paused }) : null;
}

// ---- bests, the header, the achievements ------------------------------------------------------------------------

/** The record's exercise PR achievements (`ex:<id>:<measure>` keys), in PR_MEASURES order, with their parts. */
function prAchievements(record) {
  const list = (Array.isArray(record?.achievements) ? record.achievements : [])
    .filter((a) => a?.type === 'pr' && isNum(a.value))
    .map((a) => ({ a, key: parsePrKey(a.key) }))
    .filter((x) => x.key);
  return list.map(({ a, key }) => ({ ...a, ex: key.ex, measure: key.measure }))
    .sort((x, y) => PR_MEASURES.indexOf(x.measure) - PR_MEASURES.indexOf(y.measure));
}

/** A best as shown: "15 reps", "1:20", "16 kg × 10", "Heavy band". */
export function prValueText(a, units = 'metric') {
  if (a.measure === 'hold') return fmtDuration(a.value);
  if (a.measure === 'kg') {
    const weight = fmtLoad(a.value, units);
    return isNum(a.reps) && a.reps > 0 ? t('ssum.val.weight', { weight, reps: Math.round(a.reps) }) : weight;
  }
  if (a.measure === 'band') return bandText({ level: a.value }, { levelOnly: true }) ?? fmtInt(a.value);
  return t('ssum.val.reps', { n: Math.round(a.value) });
}

/** "+2 on your best", "+0:10 on your best", "+2 kg on your best", "Up from Medium band"; null without a delta. */
export function prDeltaText(a, units = 'metric') {
  if (a.measure === 'band') {
    const was = bandText({ level: a.prev }, { levelOnly: true });
    return was ? t('ssum.pr.delta.band', { band: was }) : null;
  }
  if (!isNum(a.delta) || a.delta <= 0) return null;
  const delta = a.measure === 'hold' ? fmtDuration(a.delta) : a.measure === 'kg' ? fmtLoad(a.delta, units)
    : fmtInt(a.delta);
  return t('cel.pr.sub', { delta });
}

const ACH_ICONS = Object.freeze({ pr: 'trophy', goal: 'target', week: 'ring', strength: 'dumbbell', streak: 'flame' });
const streakUnit = (a, n) => t(a.key === 'weeks' ? 'unit.weeks' : 'unit.days', { n });
const achOf = (record, type) => (Array.isArray(record?.achievements) ? record.achievements : [])
  .find((a) => a?.type === type && isNum(a.value) && (type !== 'streak' || streakShown(a))) ?? null;

// 2.1 (H7, D38; UX §9.25.1): the strength-days goal this workout reached (strength-week.reachedStrengthGoal), computed
// from the history when the page draws — nothing is stored. "2 of 2 days"; the days to spare as the weekly goal's.
const reached = (record, week) => (isStrength(record) && !isDemo(record) && week?.met === true && isNum(week.days)
  && isNum(week.goal) ? week : null);
const strengthDaysText = (week) => t('cel.strength.title', { days: fmtInt(week.days), n: fmtInt(week.goal) });
/** The days of the week left after the workout's own day (Sunday: 0), for "Done with 3 days to spare". */
function spareLine(record) {
  const d = new Date(record.startedAt);
  const spare = Number.isNaN(d.getTime()) ? 0 : 6 - ((d.getDay() + 6) % 7);
  return spare > 0 ? t('cel.week.sub', { n: spare }) : t('cel.week.subLast');
}

/**
 * The summary's one header (UX §5.17, first match): a new best ("NEW PERSONAL BEST · Push-up · 15 reps · +2 on your
 * best"), the workout complete ("WORKOUT COMPLETE · Full body circuit · All 18 sets"), the weekly goal, 2.1 the
 * strength-days goal ("STRENGTH GOAL · 2 of 2 days · Done with 3 days to spare", when `strengthGoal` says this workout
 * reached it), a streak, else plain (the insight title); a demo record is always plain ("Demo workout.").
 * @param {object} record
 * @param {{ units?: 'metric'|'imperial', plainTitle?: string,
 *   strengthGoal?: import('../../train/strength-week.js').StrengthWeek|null }} [opts] strengthGoal:
 *   reachedStrengthGoal(records, record, { goal }) — null when this workout did not reach the goal
 * @returns {{ level: 'pr'|'goal'|'week'|'strength'|'streak'|'plain', icon: string|null, over: string|null,
 *   title: string, line: string|null }}
 */
export function strengthCelebration(record, { units = 'metric', plainTitle = '', strengthGoal = null } = {}) {
  const base = (level) => ({ level, icon: ACH_ICONS[level] ?? null, over: null, line: null });
  if (isDemo(record)) return { ...base('plain'), title: t('ssum.demo.title'), line: t('ssum.demo.line') };
  if (isStrength(record)) {
    const pr = prAchievements(record)[0];
    if (pr) {
      return { ...base('pr'), over: t('cel.pr.over'),
        title: t('cel.pr.title', { record: exerciseName(pr.ex, record.strength?.workout), value: prValueText(pr, units) }),
        line: prDeltaText(pr, units) };
    }
    if (isComplete(record)) {
      const n = plannedSets(record);
      return { ...base('goal'), over: t('ssum.complete'), title: workoutCardModel(record).name,
        line: t('ssum.completeSub', { n }) };
    }
  }
  const week = achOf(record, 'week');
  if (week) {
    const spare = isNum(week.spareDays) ? Math.max(0, Math.round(week.spareDays)) : 0;
    return { ...base('week'), over: t('cel.week.over'), title: t('cel.week.title', { value: week.value, goal: week.goal }),
      line: spare > 0 ? t('cel.week.sub', { n: spare }) : t('cel.week.subLast') };
  }
  const days = reached(record, strengthGoal);
  if (days) {
    return { ...base('strength'), over: t('cel.strength.over'), title: strengthDaysText(days), line: spareLine(record) };
  }
  const streak = achOf(record, 'streak');
  if (streak) {
    return { ...base('streak'), over: t('cel.streak.over'),
      title: t(streak.key === 'weeks' ? 'cel.streak.weeks' : 'cel.streak.days', { n: streak.value }),
      line: isNum(streak.best) ? t('cel.streak.sub', { best: streakUnit(streak, streak.best) }) : null };
  }
  return { ...base('plain'), title: plainTitle || t('ssum.plain') };
}

/**
 * The achievements strip (UX §5.17): one card per new best ("Push-up" · "15 reps" · "+2 on your best"), the weekly
 * goal, 2.1 the strength-days goal ("This week" · "2 of 2 days" · "Strength goal done", when `strengthGoal` says this
 * workout reached it: a new best or "Workout complete" in the header still shows it here), a streak. A demo record has
 * none.
 * @param {object} record
 * @param {'metric'|'imperial'} [units]
 * @param {{ strengthGoal?: import('../../train/strength-week.js').StrengthWeek|null }} [opts] as strengthCelebration's
 * @returns {{ type: string, icon: string, k: string, v: string, d: string|null }[]}
 */
export function strengthAchCards(record, units = 'metric', { strengthGoal = null } = {}) {
  if (!record || isDemo(record)) return [];
  const out = prAchievements(record).map((a) => ({ type: 'pr', icon: ACH_ICONS.pr,
    k: exerciseName(a.ex, record.strength?.workout), v: prValueText(a, units), d: prDeltaText(a, units) }));
  const week = achOf(record, 'week');
  if (week) {
    out.push({ type: 'week', icon: ACH_ICONS.week, k: t('ach.week'), v: t('ach.week.value', { value: week.value, goal: week.goal }),
      d: t('ach.week.delta') });
  }
  const days = reached(record, strengthGoal);
  if (days) {
    out.push({ type: 'strength', icon: ACH_ICONS.strength, k: t('ach.week'), v: strengthDaysText(days),
      d: t('cel.strength.done') });
  }
  const streak = achOf(record, 'streak');
  if (streak) {
    out.push({ type: 'streak', icon: ACH_ICONS.streak, k: t('ach.streak'), v: streakUnit(streak, streak.value),
      d: isNum(streak.best) ? t('cel.streak.sub', { best: streakUnit(streak, streak.best) }) : null });
  }
  return out;
}

/** Badges beside the name (History row, detail head): 'pr', 'goal' (the workout complete), 'demo' in that order. */
export function strengthBadges(record) {
  const out = [];
  if (isStrength(record) && prAchievements(record).length) out.push('pr');
  if (isStrength(record) && isComplete(record)) out.push('goal');
  if (isDemo(record)) out.push('demo');
  return out;
}

/**
 * The insight card (UX §5.17): the title ("Your first workout. Good start." for the first non-demo workout, else
 * "Good work.") and one sentence from the sets — the biggest gain in reps on one exercise against last time, with
 * the same number of sets ("2 more reps on push-ups than last time."), else a hold best ("Your longest plank yet.").
 * @param {object} record
 * @param {object[]} [records] every stored record
 * @returns {{ title: string, sentence: string }}
 */
export function strengthInsight(record, records = []) {
  const list = (Array.isArray(records) ? records : []).filter((r) => r && r.id !== record?.id);
  const earlier = list.filter((r) => isStrength(r) && !isDemo(r) && isNum(r.startedAt) && r.startedAt < record?.startedAt);
  // "Your first workout" only for a workout: another kind (a newer app's) is never called one
  const title = isDemo(record) ? t('ssum.demo.title')
    : isStrength(record) && earlier.length === 0 ? t('ssum.first') : t('ssum.plain');
  if (!isStrength(record) || isDemo(record)) return { title, sentence: '' };
  const workout = record.strength?.workout ?? null;
  let best = null;
  try {
    const rows = exerciseRows(record, { records: list });
    const prev = lastSets(list, rows.map((r) => r.ex), { before: record.startedAt });
    for (const row of rows) {
      const mine = row.sets.filter((s) => isDoneSet(s) && s.mode !== 'time' && s.away !== true);
      const was = (prev[row.ex] ?? []).filter((s) => s.mode !== 'time');
      if (!mine.length || mine.length !== was.length) continue;
      const gain = mine.reduce((a, s) => a + pos(s.reps), 0) - was.reduce((a, s) => a + pos(s.reps), 0);
      if (gain > 0 && (!best || gain > best.gain)) best = { gain, ex: row.ex };
    }
  } catch {
    best = null;
  }
  if (best) return { title, sentence: t('ssum.insight.more', { n: best.gain, name: exerciseWord(best.ex, workout) }) };
  const hold = prAchievements(record).find((a) => a.measure === 'hold');
  if (hold) return { title, sentence: t('ssum.insight.longest', { name: exerciseWord(hold.ex, workout) }) };
  return { title, sentence: '' };
}

/**
 * "About this data" (UX §5.17): how the calories were found (summary.kcalSource: the strap, or the intensity and the
 * weight), how rests count, what the weekly minutes count (R2), the strap and its device.
 * @param {object} record
 * @param {'metric'|'imperial'} [units]
 * @returns {string[]}
 */
export function strengthAboutLines(record, units = 'metric') {
  const s = isObj(record?.summary) ? record.summary : {};
  if (!isStrength(record)) return handAboutLines(record) ?? [t('str.newer')];   // 4.19.0: added by hand, its two lines
  const out = [];
  if (s.kcalSource === 'hr' && isNum(s.kcal)) out.push(t('ssum.kcal.hr'));
  else if (isNum(s.kcal) && isNum(s.weightKg)) out.push(t('ssum.kcal.met', { weight: fmtLoad(s.weightKg, units) }));
  else out.push(t('ssum.kcal.none'));
  out.push(t('ssum.time'));
  if (WEEKLY_RULE === 'work') out.push(t('ssum.week'));
  // the strap itself: the heart-rate card says "From your strap", here its name ("Polar H10 · HRS")
  const device = deviceText(record?.device);
  if (device) out.push(device);
  return out;
}

/** "Tue 24 Nov · 21:40–22:04 · Strength" (the detail's head line); 4.19.0: the sport of one added by hand. */
export function strengthHeadLine(record, now = Date.now()) {
  const span = timeSpanLabel(record?.startedAt, record?.endedAt, now);
  return t('ssum.head', { span, kind: handWord(record) ?? t(isStrength(record) ? 'str.kind.strength' : 'str.kind.other') });
}

/**
 * Plain text for "Copy summary text", as a ride's (detail.summaryText): name · date, then time · reps (sets when no
 * set counts reps) · kcal · avg bpm — counts and unit words from their own keys, never a tile label lower-cased (a
 * language keeps its own case) — one line per exercise, the notes.
 * @param {object} record
 * @param {'metric'|'imperial'} [units]
 * @param {number} [now]
 */
export function strengthSummaryText(record, units = 'metric', now = Date.now()) {
  const s = isObj(record?.summary) ? record.summary : {};
  const bits = [fmtDuration(activeSecOf(record))];
  if (isStrength(record)) {
    const n = countsOf(record);
    bits.push(n.reps > 0 ? t('ssum.val.reps', { n: Math.round(n.reps) }) : t('ssum.val.sets', { n: Math.round(n.sets) }));
  }
  if (isNum(s.kcal)) bits.push(`${fmtInt(s.kcal)} ${t('unit.kcal')}`);
  if (isNum(s.avgHr)) bits.push(`${fmtInt(s.avgHr)} ${t('unit.bpm')}`);
  const lines = [`${strengthName(record)} · ${dateTimeLabel(record?.startedAt, now)}`, bits.join(' · ')];
  for (const row of exerciseRows(record, { units })) lines.push(t('ssum.copyRow', { name: row.name, sets: row.line }));
  const notes = typeof record?.notes === 'string' ? record.notes.trim() : '';
  if (notes) lines.push(notes);
  return lines.join('\n');
}

// ---- changes: the rating, the set editor ------------------------------------------------------------------------

/**
 * rides.update() patch for an effort rating on a workout (null clears it): the load rebuilt by summarizeStrength —
 * session-RPE once rated (`loadSource 'rpe'`), the load estimated from the workout's intensity when cleared ('est');
 * the rest of the stored summary is kept as it is (heart rate and calories need the streams and the profile).
 * @param {object} record
 * @param {number|null} rpe
 */
export function strengthRpePatch(record, rpe) {
  const value = RPE_VALUES.includes(rpe) ? rpe : null;
  const patch = { rpe: value };
  if (isStrength(record) && isObj(record.summary)) {
    try {
      const fresh = summarizeStrength(record, { rpe: value });
      if (isNum(fresh.load)) patch.summary = { ...record.summary, load: fresh.load, loadSource: fresh.loadSource };
    } catch {
      /* the stored summary stays */
    }
  }
  return patch;
}

/** The editable numbers of a set (UX §5.17 set editor): reps or seconds, and the weight or the band level. */
export function setFields(s) {
  const out = [];
  if (s.mode === 'time') out.push({ field: 'sec', min: 0, max: STRENGTH_LIMITS.sec.max, step: 5 });
  else out.push({ field: 'reps', min: 0, max: STRENGTH_LIMITS.reps.max, step: 1 });
  if (isNum(s.kg) && s.kg > 0) out.push({ field: 'kg', min: STRENGTH_LIMITS.kg.min, max: STRENGTH_LIMITS.kg.max, step: 0.5 });
  else if (isObj(s.band) && isNum(s.band.level)) out.push({ field: 'band', min: 1, max: 5, step: 1 });
  return out;
}

/** 4.18.0: a record's strength part without the weights accepted for next time (`next`). */
function withoutNext(strength) {
  const { next, ...rest } = strength ?? {};
  return rest;
}

/** 4.19.0: a record's strength part without what "Use next time" wrote into your own workout (`used`). */
function withoutUsed(strength) {
  const { used, ...rest } = strength ?? {};
  return rest;
}

/**
 * The record after the set editor (UX §5.17): each changed set's reps, seconds, weight or band level, its status
 * following them (0 → skipped; a timed set short of its target → partial), the summary rebuilt with the rider's
 * profile and the record's streams (the rating kept), and the exercise bests worked out again against the earlier
 * workouts (the week and streak achievements stay). 4.18.0: weights accepted for next time are dropped, the card asks
 * afresh. 4.19.0: what "Use next time" wrote into your own workout (`used`) stays, the page takes it back
 * (recheckNext). Pure: returns a new record.
 * @param {object} record
 * @param {Map<number, object>|Record<number, object>} edits set index (in strength.sets) → { reps, sec, kg, band }
 * @param {{ profile?: object|null, streams?: object|null, records?: object[] }} [opts]
 * @returns {object}
 */
export function applySetEdits(record, edits, { profile = null, streams = null, records = [] } = {}) {
  const get = (i) => (edits instanceof Map ? edits.get(i) : edits?.[i]);
  const sets = (record?.strength?.sets ?? []).map((s, i) => {
    const e = get(i);
    if (!isObj(s) || !isObj(e)) return s;
    const next = { ...s };
    if (isNum(e.reps) && s.mode !== 'time') next.reps = Math.max(0, Math.min(STRENGTH_LIMITS.reps.max, Math.round(e.reps)));
    if (isNum(e.sec) && s.mode === 'time') next.sec = Math.max(0, Math.min(STRENGTH_LIMITS.sec.max, Math.round(e.sec)));
    if (isNum(e.kg) && e.kg > 0) next.kg = Math.round(e.kg * 100) / 100;
    if (isNum(e.band) && isObj(s.band)) next.band = { ...s.band, level: Math.max(1, Math.min(5, Math.round(e.band))) };
    const amount = s.mode === 'time' ? next.sec : next.reps;
    if (!(amount > 0)) next.status = SKIPPED;
    else if (s.mode === 'time' && isNum(s.target?.sec) && amount < s.target.sec) next.status = 'partial';
    else next.status = 'done';
    return next;
  });
  const out = { ...record, strength: { ...withoutNext(record?.strength), sets } };
  try {
    const fresh = summarizeStrength(out, { profile, streams });
    out.summary = { ...(isObj(record.summary) ? record.summary : {}), ...fresh };
    out.sources = { ...(isObj(record.sources) ? record.sources : {}),
      kcal: fresh.kcalSource ?? record.sources?.kcal ?? null };
  } catch {
    /* the stored summary stays */
  }
  const kept = (Array.isArray(record.achievements) ? record.achievements : []).filter((a) => !parsePrKey(a?.key));
  let prs = [];
  try {
    prs = strengthAchievements(out, (Array.isArray(records) ? records : []).filter((r) => r?.id !== record.id));
  } catch {
    prs = [];
  }
  out.achievements = [...prs, ...kept];
  return out;
}

/**
 * A set editor value as shown: reps "12", seconds "0:45", a weight "8 kg" / "17.6 lb" — a pair of dumbbells "2 × 8 kg",
 * as the exercise's row says it (the stepper still steps one dumbbell) — a band "Heavy band".
 * @param {'reps'|'sec'|'kg'|'band'} field
 * @param {number} value
 * @param {{ units?: 'metric'|'imperial', pair?: boolean }} [opts]
 * @returns {string}
 */
export function setFieldText(field, value, { units = 'metric', pair = false } = {}) {
  if (field === 'sec') return fmtDuration(value);
  if (field === 'kg') return fmtLoad(value, units, { pair });
  if (field === 'band') return bandText({ level: value }, { levelOnly: true }) ?? fmtInt(value);
  return fmtInt(value);
}

// ---- the view -----------------------------------------------------------------------------------------------------

/**
 * Draw the summary of a just-saved workout (#/ride/<id>?new=1) into `el`.
 * @param {HTMLElement} el the #view outlet
 * @param {object} record a strength record (or another non-ride kind)
 * @param {object} ctx app context
 * @param {{ streams?: object|null, records?: object[] }} [data] what detail.js already read
 * @returns {() => void} cleanup, called when the view unmounts
 */
export function renderStrengthSummary(el, record, ctx, data = {}) {
  const page = new StrengthPage(el, record, ctx, { ...data, summary: true });
  return () => page.destroy();
}

/**
 * Draw the detail of a workout (#/ride/<id>) into `el`.
 * @param {HTMLElement} el the #view outlet
 * @param {object} record
 * @param {object} ctx
 * @param {{ streams?: object|null, records?: object[] }} [data]
 * @returns {() => void} cleanup
 */
export function renderStrengthDetail(el, record, ctx, data = {}) {
  const page = new StrengthPage(el, record, ctx, { ...data, summary: false });
  return () => page.destroy();
}

class StrengthPage {
  constructor(root, record, ctx, { summary = false, streams = null, records = [] } = {}) {
    this.root = root;
    this.ctx = ctx;
    this.h = ctx.dom.h;
    this.icon = ctx.dom.icon;
    this.isSummary = summary;
    this.record = record;
    this.streams = streams;
    this.records = Array.isArray(records) ? records : [];
    this.alive = true;
    this.closers = new Set();
    this.writes = Promise.resolve();
    this.notesDirty = false;
    this.notesEl = null;
    this.nameEls = [];
    this.onHidden = () => { if (document.visibilityState === 'hidden') this.saveNotes(); };
    document.addEventListener('visibilitychange', this.onHidden);
    // a repair pass or a restore that rewrites this record shows its new numbers (our own writes carry no reason)
    this.offUpdated = ctx.events?.on?.('ride-updated', (e) => {
      if (!this.alive || !(e?.all === true || (e?.id === this.record.id && e?.reason))) return;
      this.saveNotes();
      this.writes.then(() => this.reload());
    });
    // 4.19.0: Next time follows the library (your workout changed or deleted elsewhere): the card alone
    this.offLibrary = ctx.events?.on?.('library', () => { if (this.alive) this.syncNext(); });
    this.render();
  }

  get units() {
    return this.ctx.settings?.units === 'imperial' ? 'imperial' : 'metric';
  }

  get strength() {
    return isStrength(this.record);
  }

  async reload() {
    let record = null;
    try {
      record = await this.ctx.db.rides.get(this.record.id);
    } catch {
      record = null;
    }
    if (!this.alive || !record) return;
    this.record = record;
    this.render();
  }

  // ---- rendering ---------------------------------------------------------------------------------------------------

  render() {
    const { h } = this;
    const scroll = this.root.querySelector('.page')?.scrollTop ?? 0;
    this.nameEls = [];
    const r = this.record;
    this.insight = strengthInsight(r, this.records);
    // 2.1 (D38): whether this workout reached the week's strength-days goal (the header and the strip both show it)
    const goal = this.ctx.settings?.goals?.strengthDays;
    this.strengthGoal = this.strength ? reachedStrengthGoal(this.records, r, { goal }) : null;
    this.cel = strengthCelebration(r, { units: this.units, plainTitle: this.insight.title, strengthGoal: this.strengthGoal });
    const plain = this.cel.level === 'plain';
    const sections = [
      this.isSummary ? this.celebrate() : this.head(),
      this.isSummary ? this.comboSlot() : null,
      this.big3(),
      isHand(r) ? null : friendsRow(this.ctx, r),   // 4.19.0 (D84): friends do not get an activity added by hand
      this.strength ? this.amrapCard() : null,   // 2.6.1: an AMRAP's score
      this.strength ? this.rpeCard() : null,
      // 4.17.0: every set done is the header's own news; the card says what is missing
      this.strength && !(this.isSummary && isComplete(r)) ? this.workoutCard() : null,
      this.strength ? this.exercisesCard() : null,
      this.strength && this.isSummary ? this.nextSlot() : null,
      this.achStrip(),
      this.strength ? this.insightCard(this.isSummary && plain) : null,
      this.hrCard(),
      this.notesCard(),
      this.aboutCard(),
      this.footer(),
    ];
    const page = h('div', { class: ['page', 'str-page'] }, this.topbar(), h('div', { class: 'page__body' }, sections),
      this.isSummary ? h('div', { class: 'sticky-cta' }, this.doneButton()) : null);
    this.root.replaceChildren(page);
    page.scrollTop = scroll;
  }

  topbar() {
    const { h, icon } = this;
    if (this.isSummary) {
      return h('header', { class: 'topbar' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.close'), onClick: () => this.done() },
          icon('close')),
        h('span', { class: 'topbar__title' }, icon('check'), t(this.strength ? 'ssum.title' : 'ssum.titleOther')),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('sum.share'), 'aria-haspopup': 'dialog',
          onClick: () => this.openShareSheet() }, icon('share')));
    }
    const name = h('span', null, strengthName(this.record));
    this.nameEls.push(name);
    return h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'), onClick: () => this.ctx.router.back() },
        icon('arrow-left')),
      h('h1', { class: 'topbar__title' }, name),
      barActions(this.ctx, h('button', { class: 'icon-btn', type: 'button', 'aria-label': t(this.strength ? 'wo.sum.title' : 'str.kind.other'),
        'aria-haspopup': 'dialog', onClick: () => this.openMenu() }, icon('more'))));
  }

  badgeEls() {
    return strengthBadges(this.record).map((b) => this.h('span', { class: ['badge', `badge--${b}`] }, t(`hist.${b}`)));
  }

  celebrate() {
    const { h, icon } = this;
    const m = this.cel;
    const plain = m.level === 'plain';
    const name = h('span', null, strengthName(this.record));
    this.nameEls.push(name);
    return h('header', { class: ['celebrate', plain && 'celebrate--plain'] },
      !plain && h('div', { class: 'confetti', 'aria-hidden': 'true' }),
      !plain && m.icon && h('span', { class: 'celebrate__medal', 'aria-hidden': 'true' }, icon(m.icon)),
      m.over && h('p', { class: 'celebrate__over' }, m.over),
      h('h1', { class: 'celebrate__title' }, h('span', null, m.title)),
      m.line && h('p', { class: 'u-muted' }, m.line),
      h('p', { class: 'celebrate__sub' }, h('span', null, name, ` · ${dateTimeLabel(this.record.startedAt)}`),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('hist.row.sheet.rename'), 'aria-haspopup': 'dialog',
          onClick: () => this.openRename() }, icon('edit'))));
  }

  head() {
    const { h } = this;
    return h('div', { class: 'row row--wrap str-head' },
      h('span', { class: 'u-muted u-num' }, strengthHeadLine(this.record)), this.badgeEls());
  }

  big3() {
    const { h } = this;
    const items = strengthBig3(this.record);
    const caption = strengthCaption(this.record, this.units);
    // 4.19.0 (D84): one tile alone (an activity added by hand has its time only) takes the whole width
    return h('div', { class: ['big3', items.length === 2 && 'big3--two', items.length === 1 && 'big3--one'] },
      items.map((it) => h('div', { class: 'big3__item', role: 'group',
        'aria-label': t('sr.tile', { label: it.label, value: it.value, unit: null, est: it.est ? true : null }) },
      h('div', { class: 'big3__val', 'aria-hidden': 'true' }, it.value),
      h('div', { class: 'big3__label', 'aria-hidden': 'true' }, it.label,
        it.est && h('span', { class: 'tag tag--est' }, t('common.est'))))),
      caption && h('p', { class: 'big3__caption' }, caption));
  }

  card(title, ...content) {
    const { h } = this;
    return h('section', { class: 'card' }, h('header', { class: 'card__head' }, h('h2', { class: 'card__title' }, title)),
      ...content);
  }

  rpeCard() {
    const { h } = this;
    this.rpeChips = RPE_VALUES.map((v) => h('button', { class: 'chip', type: 'button', dataset: { rpe: v },
      aria: { pressed: String(this.record.rpe === v) }, onClick: () => this.setRpe(v) }, t(`rpe.${v}`)));
    this.rpeCaption = h('p', { class: 'rpe__caption' }, rpeWord(this.record.rpe));
    return this.card(t('rpe.title'),
      h('div', { class: 'rpe', role: 'group', 'aria-label': t('rpe.title') }, this.rpeChips), this.rpeCaption);
  }

  syncRpe() {
    for (const chip of this.rpeChips ?? []) chip.setAttribute('aria-pressed', String(Number(chip.dataset.rpe) === this.record.rpe));
    if (this.rpeCaption) this.rpeCaption.textContent = rpeWord(this.record.rpe);
  }

  setRpe(value) {
    const before = this.record;
    const shown = this.nextUsed ? this.nextNews().rows : null;   // 4.19.0: what the card says before this rating
    const patch = strengthRpePatch(before, before.rpe === value ? null : value);
    // 4.18.0: after a workout rated Very hard nothing gets heavier, so a weight accepted before the rating goes too
    if (patch.rpe >= PROGRESS_RULES.hardRpe && before.strength?.next) {
      patch.strength = withoutNext(before.strength);
      this.unsayUp();
    }
    this.record = { ...before, ...patch };
    this.syncRpe();
    const back = this.recheckNext(shown);
    this.syncNext();
    this.writeRecord(this.after(back, patch)).catch(() => {
      if (!this.alive) return;
      this.record = { ...this.record, rpe: before.rpe, summary: before.summary, ...(patch.strength && { strength: before.strength }) };
      this.syncRpe();
      this.syncNext();
    });
  }

  workoutCard() {
    const { h, icon } = this;
    const m = workoutCardModel(this.record);
    return h('section', { class: 'card wo-sum str-wo' },
      h('header', { class: 'card__head' }, h('h2', { class: 'card__title' }, t('wo.sum.title'))),
      h('p', { class: 'wo-sum__line' }, icon(m.complete ? 'check' : 'dumbbell'), h('span', null, m.line)),
      h('div', { class: 'wo__bar wo__bar--sum str-wo__bar', 'aria-hidden': 'true' },
        m.segments.map((s) => h('i', { class: ['wo__seg', s.state === 'done' && 'is-done', s.state === 'skipped' && 'is-skipped'] }))),
      h('p', { class: 'wo-sum__time u-num' }, m.time));
  }

  exercisesCard() {
    const { h } = this;
    const rows = exerciseRows(this.record, { units: this.units, records: this.records });
    if (!rows.length) return null;
    const editable = !isDemo(this.record);
    return h('section', { class: 'card ssum-ex' },
      h('header', { class: 'card__head' }, h('h2', { class: 'card__title' }, t('ssum.ex.title'))),
      // 2.10.6: say that a row opens the set editor (reps, time, weight)
      editable && h('p', { class: 'ssum-ex__hint' }, t('ssum.hint.edit')),
      h('div', { class: 'ssum-ex__list' }, rows.map((row) => {
        const body = [
          h('span', { class: 'ssum-ex__name' }, h('span', null, row.name),
            row.pr && h('span', { class: 'badge badge--pr' }, t('hist.pr'))),
          h('span', { class: 'ssum-ex__sets u-num' }, row.line),
          row.last && h('span', { class: 'ssum-ex__last u-num' }, row.last),
        ];
        return editable
          ? h('button', { class: ['ssum-ex__row', row.skipped && 'is-skipped'], type: 'button', 'aria-haspopup': 'dialog',
            onClick: () => this.openSetEditor(row.ex) }, ...body, this.icon('chevron-right', 'ssum-ex__chev'))
          : h('div', { class: ['ssum-ex__row', row.skipped && 'is-skipped'] }, ...body);
      })));
  }

  /** 2.6.1 (UX §7.49): AMRAP SCORE — "5 rounds + 1", its time and exercises, and against last time. */
  amrapCard() {
    const { h } = this;
    const scores = amrapScores(this.record, this.records);
    if (!scores.length) return null;
    const text = (sc) => {
      const rounds = t('fmt.score.rounds', { n: sc.rounds });
      return sc.extra > 0 ? t('fmt.score.plus', { rounds, n: sc.extra }) : rounds;
    };
    const w = this.record.strength?.workout;
    return h('section', { class: 'card ssum-amrap', 'aria-labelledby': 'ssum-amrap-title' },
      h('header', { class: 'card__head' }, h('h2', { class: 'card__title', id: 'ssum-amrap-title' }, t('fmt.score.title'))),
      scores.map((sc) => h('div', { class: 'ssum-amrap__one' },
        h('p', { class: 'ssum-amrap__score u-num' }, text(sc)),
        h('p', { class: 'ssum-amrap__line' }, t('fmt.score.line', { time: fmtDuration(sc.capSec),
          names: sc.exercises.map((ex) => exerciseName(ex, w)).join(', ') })),
        sc.prev && h('p', { class: ['ssum-amrap__last', sc.diff > 0 && 'is-up'] },
          t(sc.diff > 0 ? 'fmt.score.up' : sc.diff === 0 ? 'fmt.score.same' : 'fmt.score.down', { score: text(sc.prev) })))));
  }

  /** 4.18.0: the Next time card or its empty place, so that a tap on the rating changes the card alone. */
  nextSlot() {
    this.nextEl = this.nextCard() ?? this.h('div', { hidden: true });
    return this.nextEl;
  }

  syncNext() {
    const old = this.nextEl;
    if (old?.isConnected) old.replaceWith(this.nextSlot());
  }

  /** 4.18.0: what Next time has to say now (strength-progress.nextRows). */
  nextNews() {
    const lib = this.ctx.library?.get?.() ?? null;
    return nextRows(this.record, { records: this.records, equipment: lib?.equipment ?? null,
      base: strengthWorkoutById(this.record.strength?.workout?.id),
      young: ageGate(bornOf(this.ctx.settings?.profile), Date.now()) === 'no' });
  }

  /**
   * 2.5.0 (UX §7.48): NEXT TIME — the dose to try next of each exercise that goes up ("Push-up · 3 × 13 · up from 12";
   * 4.17.0: no card when none does) and, for one of your own workouts, Use next time (the workout goes up in your library).
   * 4.18.0: with the weight ("3 × 8 · with 10 kg, up from 8 kg"; strength-progress.nextRows). A ready-made workout's
   * heavier weights are kept in this record (strength.next), where its next start finds them (lastLoads).
   */
  nextCard() {
    const { h } = this;
    if (isDemo(this.record)) return null;
    const workout = this.record.strength?.workout;
    const lib = this.ctx.library?.get?.() ?? null;
    const { rows: doses, ask } = this.nextNews();
    if (!doses.length) return null;
    const own = (lib?.workouts ?? []).find((w) => w?.id === workout?.id) ?? null;
    const dose = (d, v) => (d.mode === 'time' ? t('sprog.next.hold', { sets: d.sets, time: fmtDuration(v) })
      : t('sprog.next.reps', { sets: d.sets, n: v }));
    const load = (d, kg) => fmtLoad(kg, this.units, { pair: d.pair });
    // already saved (this summary again, after a reload): the own workout, or this record, holds it all
    // 4.19.0: only while it is true: your workout still is what Use next time wrote for these rows, or holds them
    const next = this.record.strength?.next;
    const used = this.nextUsed;
    const saved = ask ? Object.keys(ask).every((ex) => next?.[ex] === ask[ex])
      : own && ((used && sameData(used.rows, doses) && sameData(used.now, own)) || holdsNext(own, doses));
    let btn = null;
    if (ask || (own && !isReadyMade(workout))) {
      btn = h('button', { class: 'btn btn--sm', type: 'button', disabled: saved ? true : null,
        dataset: { fk: 'next-use' }, onClick: () => (ask ? this.acceptNext(ask) : this.useNext(own, doses)) },
      saved ? [this.icon('check'), t('sprog.next.used')] : t('sprog.next.use'));
    }
    return h('section', { class: 'card ssum-next', 'aria-labelledby': 'ssum-next-title' },
      h('header', { class: 'card__head' }, h('h2', { class: 'card__title', id: 'ssum-next-title' }, t('sprog.next.title'))),
      h('p', { class: 'ssum-next__lead' }, t('sprog.next.leadUp')),
      h('ul', { class: 'ssum-next__list' }, doses.map((d) => h('li', { class: 'ssum-next__row is-up' },
        h('span', { class: 'ssum-next__name' }, exerciseName(d.ex, workout)),
        h('span', { class: 'ssum-next__dose u-num' }, dose(d, d.next)),
        h('span', { class: 'ssum-next__why' }, d.kg ? t('sprog.next.load', { weight: load(d, d.kg), was: load(d, d.wasKg) })
          : t('sprog.next.up', { was: d.mode === 'time' ? fmtDuration(d.value) : String(d.value) }))))),
      btn);
  }

  /** 4.18.0 "Use next time" on a ready-made workout: the heavier weights, kept in this record for its next start. */
  async acceptNext(next) {
    const before = this.record;
    const strength = { ...before.strength, next };
    this.record = { ...before, strength };
    this.syncNext();
    try {
      await this.writeRecord({ strength });   // a failure says so itself
      if (this.record.strength?.next === next) this.sayUp(strengthName(this.record));   // 4.19.0: not when rated hard meanwhile
    } catch {
      this.record = { ...this.record, strength: before.strength };
      if (this.alive) this.syncNext();
    }
  }

  /** "{name} goes up next time."; 4.19.0: kept in hand, to take it off the screen when that is no longer so. */
  sayUp(name) {
    this.upSaid = this.ctx.ui?.toast?.(t('sprog.next.saved', { name }), { icon: 'check' });
  }

  unsayUp() {
    if (typeof this.upSaid === 'function') this.upSaid();
    this.upSaid = null;
  }

  /**
   * 4.19.0: what "Use next time" wrote into your own workout, as this record remembers it (strength.used): the rows
   * applied, the workout as it was before (`was`) and as it was written (`now`). Null without it.
   */
  get nextUsed() {
    const used = this.record?.strength?.used;
    return isObj(used) && Array.isArray(used.rows) && isObj(used.was) && isObj(used.now) ? used : null;
  }

  /**
   * "Use next time": the own workout goes up in the library (each exercise that went up, to the dose shown). 4.19.0: the
   * record remembers it (strength.used), so that a rating or a corrected set gives the workout back what it had after a
   * reload and from the history, too. What the record cannot remember is not raised. Taken a second time on the same
   * record (the card asked afresh after new weights came into My equipment), the workout from before the first time
   * stays the one to give back: a later Very hard leaves nothing of this record's raises.
   */
  async useNext(own, doses) {
    if (this.nextBusy) return;   // 4.18.0: a double tap would remember the raised workout as the one before
    this.nextBusy = true;
    const ctx = this.ctx;
    const first = this.nextUsed;
    try {
      let was = null;
      const saved = await ctx.library.update((lib) => {
        const i = (lib.workouts ?? []).findIndex((w) => w?.id === own.id);
        const next = i >= 0 ? applyNext(lib.workouts[i], doses) : null;
        if (!next) return;
        was = first && sameData(lib.workouts[i], first.now) ? first.was : lib.workouts[i];
        lib.workouts = lib.workouts.map((w, j) => (j === i ? { ...next, updatedAt: Date.now() } : w));
      }).catch((err) => {
        console.warn('[summary] next time not saved', err);
        ctx.ui?.toast?.(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
        return null;
      });
      if (!saved) return;
      const now = was ? saved.workouts?.find((w) => w?.id === own.id) : null;
      if (now) {   // 4.19.0: nothing said when there was no workout to change
        const used = { rows: doses, was, now };
        this.record = { ...this.record, strength: { ...this.record.strength, used } };
        try {
          await this.writeRecord({ strength: this.record.strength });   // a failure says so itself
        } catch {
          this.dropUsed(used);
          await this.giveBack(used).catch(() => {});
        }
        if (sameData(this.record.strength?.used, used)) {
          // rated while it was being saved: taken back at once, and nothing "goes up"
          const back = this.recheckNext();
          if (back) back.catch((err) => this.fail(err));
          else this.sayUp(now.name || strengthName(this.record));
        }
      }
    } finally {
      this.nextBusy = false;
    }
    if (this.alive) this.render();
  }

  /**
   * 4.18.0: the rating or the sets changed after "Use next time" on an own workout. Does the card say something else
   * now, the workout gets back what it had (unless it was changed since), and the card asks afresh. 4.19.0: from what
   * the record remembers (strength.used), so also after a reload and on its page in the history, and it says so
   * ("{name} is back as it was."). Then the record lets go of it. "Something else" is asked against what the card said
   * just before the rating or the sets (`shown`), not against the rows taken: new weights in My equipment or a 16th
   * birthday in between change the rows as well, and take nothing back by themselves.
   * @param {object[]|null} [shown] the card's rows before the change; without them the rows taken (useNext: the rating
   *   came while it was being saved)
   * @returns {Promise<boolean>|null} null: nothing to take back. Else whether the workout was put back (and it was
   *   said); rejected when the library could not be written: the record keeps what it remembers, and the rating or the
   *   sets that asked for it are not saved either (setRpe, saveSets).
   */
  recheckNext(shown = null) {
    const used = this.nextUsed;
    if (!used || sameData(shown ?? used.rows, this.nextNews().rows)) return null;
    this.unsayUp();
    this.dropUsed(used);   // at once: a second tap does not take it back twice
    return this.giveBack(used).then((put) => {
      this.dropUsed(used);
      this.forgetUsed(used);
      if (put) this.ctx.ui?.toast?.(t('sprog.next.back', { name: used.was.name || strengthName(this.record) }));
      if (this.alive) this.syncNext();
      return put;
    }, (err) => {
      if (isObj(this.record.strength) && !this.record.strength.used) {
        this.record = { ...this.record, strength: { ...this.record.strength, used } };
      }
      if (this.alive) this.syncNext();
      throw err;
    });
  }

  /**
   * 4.19.0: your workout gets back what it had before "Use next time", when it still is what that wrote (whatever the
   * order of its keys); never a heavier weight by it (strength-progress.backFrom).
   * @returns {Promise<boolean>} whether it did
   */
  async giveBack(used) {
    const back = backFrom(used.was, used.now);
    if (!back) return false;
    const changed = new Error('changed since');   // stops a write that would change nothing
    try {
      await this.ctx.library.update((lib) => {
        const i = (lib.workouts ?? []).findIndex((w) => w?.id === used.was.id && sameData(w, used.now));
        if (i < 0) throw changed;
        lib.workouts = lib.workouts.map((w, j) => (j === i ? { ...back, updatedAt: Date.now() } : w));
      });
    } catch (err) {
      if (err !== changed) throw err;
      return false;
    }
    return true;
  }

  /** 4.19.0: this page's record without strength.used, while it is `used` (another "Use next time" since stays). */
  dropUsed(used) {
    if (sameData(this.record.strength?.used, used)) this.record = { ...this.record, strength: withoutUsed(this.record.strength) };
  }

  /**
   * 4.19.0: the stored record lets go of strength.used. It is read again, after this page's other writes: sets that
   * could not be saved are not saved with it. Quietly: what stays remembered by mishap no longer fits the workout.
   */
  forgetUsed(used) {
    const { db, events } = this.ctx;
    const id = this.record.id;
    this.writes = this.writes.then(async () => {
      const stored = await db.rides.get?.(id);
      if (!sameData(stored?.strength?.used, used)) return;
      const saved = await db.rides.update(id, { strength: withoutUsed(stored.strength) });
      if (saved) events?.emit('ride-updated', { id, ride: saved });
    }).catch((err) => console.warn('[strength-detail] next time still remembered', err));
  }

  /** 2.4.2 (UX §7.47): a session's part — "Next: Core 10 · Start", or "Session done" (one card, kept across renders). */
  comboSlot() {
    if (!this.record?.combo && !this.ride?.combo) return null;
    if (!this.comboCard) {
      this.comboCard = createComboCard(this.ctx, { where: 'summary', record: this.record ?? this.ride });
      this.closers.add(() => this.comboCard?.destroy());
    }
    return this.comboCard.el;
  }

  achStrip() {
    const { h, icon } = this;
    // 4.0.2: every activity's minutes fill the monthly challenge, so this one can reach its next level
    const cards = withChallengeCard(strengthAchCards(this.record, this.units, { strengthGoal: this.strengthGoal }),
      this.record, this.records);
    if (this.strength) {   // 2.7.0 (UX §7.50): the workouts challenge's level and the badges this workout earned
      const chal = workoutChallengeAchievement(this.record, this.records);
      if (chal) cards.push(chal);
      cards.push(...strengthBadgeCards(this.record, this.records, this.ctx.settings));
    }
    if (!cards.length) return null;
    return h('div', { class: 'ach', role: 'list' }, cards.map((c) => h('article', { class: 'card ach__card', role: 'listitem' },
      h('span', { class: 'ach__ic', 'aria-hidden': 'true' }, icon(c.icon)),
      h('span', { class: 'ach__k' }, c.k),
      h('span', { class: 'ach__v' }, c.v),
      c.d && h('span', { class: 'ach__d' }, c.d))));
  }

  insightCard(hideTitle) {
    const { h, icon } = this;
    const title = hideTitle ? '' : this.insight.title;
    if (!this.insight.sentence && (!title || title === t('ssum.plain'))) return null;   // 4.17.0: no bare "Good work."
    return h('section', { class: 'card card--accent insight' },
      h('span', { class: 'insight__ic', 'aria-hidden': 'true' }, icon('sparkle')),
      title && h('h2', { class: 'insight__title' }, title),
      this.insight.sentence && h('p', { class: 'insight__text' }, this.insight.sentence));
  }

  hrCard() {
    const { h } = this;
    const s = isObj(this.record.summary) ? this.record.summary : {};
    if (!isNum(s.avgHr) || hrSeconds(s) < HR_CARD_MIN_SEC) return null;
    const stats = hrStats(s).filter((x) => x.value !== DASH);
    return this.card(t('sum.card.hr'),
      h('div', { class: 'stats4' }, stats.map((info) => h('div', { class: 'stat', role: 'group',
        'aria-label': t('sr.tile', { label: info.label, value: info.value, unit: info.unit || null, est: null }) },
      h('div', { class: 'stat__val', 'aria-hidden': 'true' }, info.value, info.unit && h('span', { class: 'stat__unit' }, info.unit)),
      h('div', { class: 'stat__label', 'aria-hidden': 'true' }, info.label)))),
      this.record.sources?.hr === 'strap' && this.dqLine(t('dq.hrStrap')));
  }

  dqLine(text) {
    return this.h('p', { class: 'dq' }, this.icon('info'), this.h('span', null, text));
  }

  notesCard() {
    const { h } = this;
    const id = `str-notes-${String(this.record.id).replace(/[^A-Za-z0-9_-]/g, '')}`;
    this.notesEl = h('textarea', { class: 'input notes', placeholder: t('notes.placeholder'), maxlength: String(NOTES_MAX),
      rows: '3', 'aria-labelledby': id, value: typeof this.record.notes === 'string' ? this.record.notes : '',
      onInput: () => { this.notesDirty = true; }, onBlur: () => this.saveNotes() });
    return h('section', { class: 'card' }, h('header', { class: 'card__head' },
      h('h2', { class: 'card__title', id }, t('sum.card.notes'))), this.notesEl);
  }

  saveNotes() {
    if (!this.notesDirty || !this.notesEl) return;
    this.notesDirty = false;
    const notes = this.notesEl.value.slice(0, NOTES_MAX);
    if (notes === (this.record.notes ?? '')) return;
    this.record = { ...this.record, notes };
    this.writeRecord({ notes }).catch(() => { this.notesDirty = true; });
  }

  aboutCard() {
    const lines = strengthAboutLines(this.record, this.units);
    return lines.length ? this.card(t('sum.card.about'), lines.map((line) => this.dqLine(line))) : null;
  }

  footer() {
    const { h, icon } = this;
    return h('div', { class: 'stack' },
      !this.isSummary && this.canAgain() && h('button', { class: 'btn btn--ghost btn--block', type: 'button',
        onClick: () => this.doAgain() }, icon('refresh'), t('ssum.again')),
      h('button', { class: 'btn btn--danger btn--block', type: 'button', onClick: () => this.deleteRecord() },
        icon('trash'), t(this.strength ? 'ssum.delete' : 'ssum.deleteOther')));
  }

  // ---- navigation ------------------------------------------------------------------------------------------------

  /** 4.16.1: Done, or "Next: Core 10" between two parts of a session (one button, kept across renders). */
  doneButton() {
    if (!this.doneBtn) {
      this.doneBtn = createDoneButton(this.ctx, { record: this.record, onDone: () => this.done(), onNext: () => this.saveNotes() });
      this.closers.add(() => this.doneBtn?.destroy());
    }
    return this.doneBtn.el;
  }

  /** ✕ / Done: back where the workout started (the entry under the summary), else the Workouts tab. */
  done() {
    this.saveNotes();
    if (this.isSummary && leaveSession(this.ctx, this.record ?? this.ride)) return;   // 4.16.1
    const depth = globalThis.history?.state?.mDepth;
    if (isNum(depth) && depth > 0) this.ctx.router.back();
    else this.ctx.router.go('#/workouts', { replace: true });
  }

  /** The workout this record ran, as the Workouts tab knows it (a library or own workout), else null. */
  knownWorkout() {
    const w = this.record.strength?.workout;
    const id = typeof w?.id === 'string' ? w.id : null;
    if (!id) return null;
    const own = this.ctx.library?.get?.()?.workouts;
    return strengthWorkoutById(id) ?? (Array.isArray(own) ? own.find((x) => x?.id === id) : null) ?? null;
  }

  canAgain() {
    return this.strength && !isDemo(this.record) && isObj(this.record.strength?.workout);
  }

  /** "Do it again": its workout page; a workout that is gone starts again from the record (PLAN §4.8). */
  doAgain() {
    const known = this.knownWorkout();
    if (known) {
      this.ctx.router.go(`#/workout/${encodeURIComponent(known.id)}`);
      return;
    }
    const ok = this.ctx.train?.start?.({ workout: this.record.strength.workout, from: globalThis.location?.hash ?? null });
    if (!ok) this.ctx.ui.toast(t('ssum.againBusy'));
  }

  // ---- sheets -----------------------------------------------------------------------------------------------------

  openSheet(content, opts) {
    let close = null;
    const onClose = (reason) => {
      this.closers.delete(close);
      opts?.onClose?.(reason);
    };
    close = this.ctx.ui.sheet(content, { ...opts, onClose });
    this.closers.add(close);
    return close;
  }

  menuRow(iconName, label, onClick, danger = false) {
    const { h, icon } = this;
    return h('button', { class: ['list-row', danger && 'list-row--danger'], type: 'button', onClick },
      icon(iconName, 'list-row__ic'), h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, label)));
  }

  openMenuSheet(title, rows) {
    let close = () => {};
    const list = this.h('div', { class: 'list' }, rows.filter(Boolean).map(([ic, label, fn, danger]) =>
      this.menuRow(ic, label, () => { close(); fn(); }, danger)));
    close = this.openSheet(list, { title, cls: 'sheet--menu' });
  }

  openShareSheet() {
    this.openMenuSheet(t('sum.share'), [
      this.canShareDone() && ['image', t('done.action'), () => this.shareDone()],   // 2.10.2
      ['copy', t('sum.export.copy'), () => this.copySummary()]]);
  }

  /** 2.10.2: a finished workout (not a demo) with its workout kept on the record. */
  canShareDone() {
    return this.strength && !isDemo(this.record) && isObj(this.record?.strength?.workout) && doneRows(this.record).length > 0;
  }

  /**
   * 2.10.2 Share what you did: a picture of this result (the workout's name, the day, time · exercises · reps, each
   * exercise's sets — no weight, no heart rate unless ticked, nothing of other days) and a link to add the same
   * workout — or, for a part of a session, the session. A switch adds the average heart rate when there is one.
   */
  shareDone() {
    const { h } = this;
    const ctx = this.ctx;
    const record = this.record;
    const hasHr = isNum(record?.summary?.avgHr) && record.summary.avgHr > 0;
    const state = { hr: false };
    const line = h('p', { class: 'sheet__lead u-num' }, doneLine(record));
    const sw = hasHr ? h('button', { class: 'switch', type: 'button', role: 'switch', 'aria-checked': 'false',
      'aria-label': t('done.hr'), dataset: { fk: 'done-hr' }, onClick: () => {
        state.hr = !state.hr;
        sw.setAttribute('aria-checked', String(state.hr));
        line.textContent = doneLine(record, { hr: state.hr });
      } }, h('span', { class: 'switch__thumb' })) : null;
    let close = () => {};
    const go = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'done-share' },
      onClick: () => {
        close('done');
        // inside the tap: the share sheet needs it
        import('../share.js').then((m) => m.shareDoneWorkout(ctx, record, {
          name: strengthName(record), line: doneLine(record, { hr: state.hr }), rows: doneRows(record),
          hr: state.hr }))
          .catch((err) => {
            console.warn('[summary] result not shared', err);
            ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
          });
      } }, t('share.action'));
    close = this.openSheet([
      h('p', { class: 'sheet__lead' }, t('done.lead')), line,
      sw && h('div', { class: 'list' }, h('div', { class: 'list-row list-row--static' },
        h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, t('done.hr'))), sw)),
    ].filter(Boolean), { title: t('done.action'), cls: 'sheet--done', actions: go });
  }

  openMenu() {
    const session = sessionMenuItem(this.ctx, this.record);   // 3.14 (D57): its page reloads on the 'ride-updated'
    this.openMenuSheet(strengthName(this.record), [
      // 4.19.0 (D84): an activity added by hand is changed in its sheet, filled in; its Delete is this page's
      isHand(this.record) && ['edit', t('hand.change'), () => openHandSheet(this.ctx, { entry: this.record,
        openSheet: (content, opts) => this.openSheet(content, opts), remove: () => this.deleteRecord() }).catch((err) => this.fail(err))],
      this.canShareDone() && ['image', t('done.action'), () => this.shareDone()],   // 2.10.2
      ['edit', t('hist.row.sheet.rename'), () => this.openRename()],
      session && [session.icon, session.label, session.run],
      this.canAgain() && ['refresh', t('ssum.again'), () => this.doAgain()],
      ['copy', t('sum.export.copy'), () => this.copySummary()],
      ['trash', t(this.strength ? 'ssum.delete' : 'ssum.deleteOther'), () => this.deleteRecord(), true],
    ]);
  }

  openRename() {
    const { h } = this;
    const auto = strengthName({ ...this.record, name: null });
    const title = t(this.strength ? 'ssum.rename' : 'ssum.renameOther');
    const input = h('input', { class: 'input', type: 'text', maxlength: String(NAME_MAX), value: strengthName(this.record),
      placeholder: auto, 'aria-label': title, autocomplete: 'off', enterkeyhint: 'done', spellcheck: 'false' });
    let close = () => {};
    const commit = () => {
      close();
      this.rename(cleanRideName(input.value, auto), auto);
    };
    const form = h('form', { onSubmit: (e) => { e.preventDefault(); commit(); } }, input);
    const save = h('button', { class: 'btn btn--primary btn--xl', type: 'button', onClick: commit }, t('common.save'));
    close = this.openSheet(form, { title, actions: save, initialFocus: input });
    input.select?.();
  }

  /** A rename stores the typed text; the automatic name (or an empty field) stores null, so it stays automatic. */
  rename(text, auto) {
    const name = text === auto ? null : text;
    if (name === (this.record.name ?? null)) return;
    const before = this.record.name ?? null;
    this.record = { ...this.record, name };
    for (const el of this.nameEls) el.textContent = strengthName(this.record);
    this.writeRecord({ name }).catch(() => {
      if (!this.alive) return;
      this.record = { ...this.record, name: before };
      for (const el of this.nameEls) el.textContent = strengthName(this.record);
    });
  }

  /** The set editor (`.sheet--sets`): each set of one exercise with steppers; the change is saved when it closes. */
  openSetEditor(ex) {
    const { h, icon } = this;
    const all = this.record.strength?.sets ?? [];
    const idx = all.map((s, i) => [s, i]).filter(([s]) => isObj(s) && s.ex === ex);
    if (!idx.length) return;
    const edits = new Map();
    const units = this.units;
    // sets numbered in the order done (a circuit's rounds each log "set 1 of 1"); both sides of one set share it
    const order = [];
    const ordinal = (s) => {
      const key = `${s.block}|${s.round}|${s.set}`;
      if (!order.includes(key)) order.push(key);
      return order.indexOf(key) + 1;
    };
    const workout = this.record.strength?.workout ?? null;
    const lines = idx.map(([s, i]) => {
      const sideKey = s.side === 'L' || s.side === 'R' ? `ssum.sets.side.${s.side}` : null;
      const label = t(sideKey ? 'ssum.sets.setSide' : 'ssum.sets.set', { at: ordinal(s), side: sideKey ? t(sideKey) : null });
      const shown = { units, pair: pairOf(s, workout) };
      const fields = setFields(s).map((f) => {
        let value = f.field === 'band' ? s.band.level : f.field === 'kg' ? s.kg : pos(s[f.field]);
        const imperialKg = f.field === 'kg' && units === 'imperial';
        const text = h('span', { class: 'num-stepper__value u-num', 'aria-live': 'polite' }, setFieldText(f.field, value, shown));
        const step = (dir) => {
          let next;
          if (imperialKg) next = lbToKg(Math.round(kgToLb(value)) + dir);       // whole pounds, stored in kg
          else next = Math.round((value + dir * f.step) * 100) / 100;
          next = Math.max(f.min, Math.min(f.max, next));
          if (next === value) return;
          value = next;
          text.textContent = setFieldText(f.field, value, shown);
          edits.set(i, { ...(edits.get(i) ?? {}), [f.field]: value });
        };
        const fieldLabel = t(`ssum.sets.${f.field}`);
        return h('div', { class: 'str-sets__field', role: 'group', 'aria-label': `${label} · ${fieldLabel}` },
          h('span', { class: 'str-sets__label' }, fieldLabel),
          h('div', { class: 'num-stepper' },
            h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('stepper.less'), onClick: () => step(-1) },
              icon('minus')),
            text,
            h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('stepper.more'), onClick: () => step(1) },
              icon('plus'))));
      });
      return h('div', { class: 'str-sets__set' }, h('p', { class: 'str-sets__head' }, label), fields);
    });
    let close = () => {};
    const done = h('button', { class: 'btn btn--primary btn--xl', type: 'button', onClick: () => close() }, t('common.done'));
    close = this.openSheet(h('div', { class: 'str-sets' }, h('p', { class: 'sheet__lead' }, t('ssum.sets.lead')), lines), {
      title: exerciseName(ex, this.record.strength?.workout), cls: 'sheet--sets', actions: done,
      onClose: () => { if (edits.size) this.saveSets(edits); },
    });
  }

  saveSets(edits) {
    const before = this.record;
    const shown = this.nextUsed ? this.nextNews().rows : null;   // 4.19.0: what the card says before these sets
    const next = applySetEdits(before, edits, { profile: this.ctx.settings?.profile ?? null, streams: this.streams,
      records: this.records });
    const patch = { strength: next.strength, summary: next.summary, sources: next.sources, achievements: next.achievements };
    this.record = next;
    if (before.strength?.next && !next.strength?.next) this.unsayUp();   // 4.19.0: with the weights it spoke of
    const back = this.recheckNext(shown);
    this.render();
    this.writeRecord(this.after(back, patch)).then(async () => {
      const said = await back;   // 4.19.0: "{name} is back as it was." says more
      if (this.alive && !said) this.ctx.ui.toast(t('ssum.sets.saved'));
    }, () => {
      if (!this.alive) return;
      this.record = before;
      this.render();
    });
  }

  copySummary() {
    const text = strengthSummaryText(this.record, this.units);
    const clip = globalThis.navigator?.clipboard;
    if (typeof clip?.writeText !== 'function') {
      this.fail();
      return;
    }
    clip.writeText(text).then(() => this.ctx.ui.toast(t('sum.export.copied')), (err) => this.fail(err));
  }

  // ---- delete -----------------------------------------------------------------------------------------------------

  async deleteRecord() {
    const ok = await this.ctx.ui.confirm({ title: t(this.strength ? 'ssum.deleteConfirm' : 'ssum.deleteOtherConfirm'),
      okText: t(this.strength ? 'ssum.delete' : 'ssum.deleteOther'), danger: true });
    if (!ok || !this.alive) return;
    const ctx = this.ctx;
    const id = this.record.id;
    let removed;
    try {
      removed = await ctx.db.rides.delete(id);
    } catch (err) {
      this.fail(err);
      return;
    }
    if (!removed?.ride) removed = { ride: this.record, streams: this.streams };
    this.notesDirty = false;
    ctx.events?.emit('ride-deleted', { id, ride: removed.ride });
    const here = this.isSummary ? `#/ride/${encodeURIComponent(id)}?new=1` : `#/ride/${encodeURIComponent(id)}`;
    const to = this.isSummary ? '#/workouts' : '#/history';
    ctx.router.go(to, { replace: true });
    ctx.ui.toast(t(this.strength ? 'ssum.deleted' : 'ssum.deletedOther'), { action: { label: t('common.undo'), onClick: async () => {
      try {
        await ctx.db.rides.put(removed.ride, removed.streams ?? null);
      } catch {
        ctx.ui.toast(t('err.generic'), { kind: 'error' });
        return;
      }
      ctx.events?.emit('ride-saved', { id: removed.ride.id, ride: removed.ride, restored: true });
      if ((globalThis.location?.hash || '') === to) ctx.router.go(here);
    } } });
  }

  // ---- plumbing ---------------------------------------------------------------------------------------------------

  /**
   * Queue a rides.update() (one write at a time) and announce it; rejects (after a toast) when it fails. 4.19.0: or a
   * job in its place that resolves to the record it wrote (after()).
   */
  writeRecord(patch) {
    const ctx = this.ctx;
    const id = this.record.id;
    const run = this.writes.then(() => (typeof patch === 'function' ? patch() : ctx.db.rides.update(id, patch)));
    this.writes = run.catch(() => {});
    return run.then((saved) => {
      if (saved) ctx.events?.emit('ride-updated', { id, ride: saved });
      return saved;
    }, (err) => {
      this.fail(err);
      throw err;
    });
  }

  /**
   * 4.19.0: what writeRecord() takes for a rating or corrected sets that take "Use next time" back (recheckNext): the
   * workout first, then the record, in its turn among the writes. A workout that could not be put back fails the write,
   * so the rating or the sets go back with it, and all still say the same.
   */
  after(back, patch) {
    if (!back) return patch;
    back.catch(() => {});   // said where the write fails
    const id = this.record.id;
    return () => back.then(() => this.ctx.db.rides.update(id, patch));
  }

  fail(err) {
    if (err) console.warn('[strength-detail]', err);
    this.ctx.ui.toast(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
  }

  destroy() {
    if (!this.alive) return;
    this.saveNotes();
    this.alive = false;
    document.removeEventListener('visibilitychange', this.onHidden);
    if (typeof this.offUpdated === 'function') this.offUpdated();
    if (typeof this.offLibrary === 'function') this.offLibrary();
    for (const close of [...this.closers]) {
      try { close('close'); } catch { /* already closed */ }
    }
    this.closers.clear();
    this.notesEl = null;
  }
}
