// A training week from an AI (4.9, ARCHITECTURE §10 D72, docs/health/setup.md): what the question holds, the shape of the
// answer, and how the answer becomes a week that js/core/setup-week.js can lay out — only the rider's own days, only
// kinds and exercises this person's plan may hold, strength days never next to each other, no more minutes than asked.
// The rules' own week stays underneath: what the answer gets wrong is taken from there. The question says nothing about
// health: pain, pregnancy or an illness only ever shorten the lists and make the level "start easy". Pure.

import { closed, plainLine } from './ai-schemas.js';
import { workoutFrom, workoutSchema } from './ai-workout.js';
import { SETUP_DAYS } from './setup-settings.js';
import { capRounds } from './setup-week.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const WHY_LENGTH = 240;
/** The most strength days of a gentle week, and of any. */
const STRENGTH_DAYS = Object.freeze({ gentle: 2, any: 4 });

/** @param {object[]} exercises allowedExercises() @param {{ days: string[], kinds: string[] }} o kinds: kindsFor() */
export function weekSchema(exercises, { days, kinds }) {
  const { possible, ...workout } = workoutSchema(exercises).properties;
  return closed({
    why: { type: 'string', description: 'one or two short sentences: why this week fits the person' },
    days: { type: 'array', description: 'one entry for each day listed', items: closed({
      day: { type: 'string', enum: [...days] },
      kind: { type: 'string', enum: [...kinds] },
      minutes: { type: 'integer', description: 'how long it takes' },
      workout: { type: 'string', enum: ['A', 'B', 'none'], description: 'which of the strength workouts; none for every other kind' },
    }) },
    workouts: { type: 'array', description: 'the strength workouts A and B; empty without a strength day',
      items: closed({ key: { type: 'string', enum: ['A', 'B'] }, ...workout }) },
  });
}

/** Sunday and Monday stand next to each other too. */
const nextTo = (a, b) => [1, 6].includes(Math.abs(SETUP_DAYS.indexOf(a) - SETUP_DAYS.indexOf(b)));

/**
 * The answer as a week: `kinds` and `minutesOf` by day and the strength workouts (null: the rules' own), or null when less
 * than half of it can be used.
 * @param {unknown} answer
 * @param {{ days: string[], kinds: string[], base: Record<string, string>, limits: object, minutes: number, rounds: number, exercises: object[],
 *   lang: string, nameOf: (which: 'A'|'B') => string, ids: { A: string, B: string }, defaults?: object }} o base: the rules' own kinds;
 *   rounds: the most rounds, or sets of one exercise (setup-week.js roundsMax)
 * @returns {{ kinds: Record<string, string>, minutesOf: Record<string, number>, workouts: { A: object, B?: object }|null, why: string }|null}
 */
export function weekFrom(answer, { days, kinds, base, limits, minutes, rounds, exercises, lang, nameOf, ids, defaults = {} }) {
  if (!isObj(answer)) return null;
  const workouts = {};
  for (const w of list(answer.workouts).filter(isObj)) {
    if (!['A', 'B'].includes(w.key) || workouts[w.key]) continue;
    const made = workoutFrom({ ...w, possible: true }, { list: exercises, id: ids[w.key], lang, fallbackName: nameOf(w.key), minutes, defaults });
    if (made) workouts[w.key] = { ...capRounds(made, rounds), name: nameOf(w.key) };   // a name of the app's: short, and in its language
  }
  if (!workouts.A && workouts.B) workouts.A = workouts.B;
  const most = limits.gentle ? STRENGTH_DAYS.gentle : STRENGTH_DAYS.any;
  const out = {};
  const minutesOf = {};
  const strong = [];
  let kept = 0;
  for (const day of SETUP_DAYS.filter((d) => days.includes(d))) {
    const d = list(answer.days).find((x) => isObj(x) && x.day === day);
    let kind = kinds.includes(d?.kind) ? d.kind : null;
    if (kind === 'strength' && (!workouts.A || strong.length >= most || strong.some((x) => nextTo(x, day)))) kind = null;
    if (kind) kept += 1;
    // the rules' own kind where the answer has none that fits; never a strength day next to another
    const other = base[day] === 'strength' && (strong.length >= most || strong.some((x) => nextTo(x, day))) ? 'walk' : base[day] ?? 'walk';
    out[day] = kind ?? other;
    if (out[day] === 'strength') strong.push(day);
    else if (kind && Number.isFinite(d.minutes)) minutesOf[day] = Math.min(minutes, Math.max(10, Math.round(d.minutes / 5) * 5));
  }
  if (kept * 2 < days.length) return null;
  return { kinds: out, minutesOf, workouts: strong.length && workouts.A ? workouts : null, why: plainLine(answer.why, WHY_LENGTH) };
}

const DAY_NAMES = Object.freeze({ MO: 'Monday', TU: 'Tuesday', WE: 'Wednesday', TH: 'Thursday', FR: 'Friday', SA: 'Saturday', SU: 'Sunday' });
const GOAL_WORDS = Object.freeze({ lose: 'lose weight', muscle: 'build muscle', shape: 'stay in shape', restart: 'start again after a break',
  endurance: 'more endurance', move: 'move more in everyday life', flex: 'become more flexible', gain: 'gain weight' });
const OFTEN_WORDS = Object.freeze({ none: 'hardly any training lately', some: 'trains once or twice a week', regular: 'trains three or four times a week',
  daily: 'trains almost every day' });
const KNOWN_WORDS = Object.freeze({ new: 'new to training', some: 'knows the basics', well: 'knows training well' });
const LEVEL_WORDS = Object.freeze({ 1: 'start easy', 2: 'medium', 3: 'used to a lot of training' });

const GEAR_WORDS = Object.freeze({ band: 'resistance band', miniband: 'mini band', dumbbell: 'dumbbells', kettlebell: 'kettlebell', mat: 'mat', chair: 'chair or bench',
  door: 'door that holds a band', none: 'no equipment' });

/** The parts of the question, each a line the rider can read before it goes: they and nothing else are sent. */
export const ASK_PARTS = Object.freeze(['goals', 'age', 'sofar', 'days', 'likes', 'gear', 'level']);

/**
 * What is sent, line by line, in plain English (the model's instructions are in English too). Never a name, a date of birth,
 * a weight, a health answer or a blood result; an age only in steps of ten years.
 * @param {{ person: object, answers: object }} o js/core/setup.js personFrom() and its answers
 * @returns {{ id: string, text: string }[]}
 */
export function askLines({ person, answers }) {
  const age = person.age === null ? null : person.age < 30 ? 'under 30' : person.age >= 70 ? '70 or older' : `${Math.floor(person.age / 10) * 10}s`;
  const all = {
    goals: person.goals.length > 0 && `Goals, the main one first: ${person.goals.map((g) => GOAL_WORDS[g]).join(', ')}`,
    age: age && `Age: ${age}`,
    sofar: (answers.often || answers.known) && `So far: ${[OFTEN_WORDS[answers.often], KNOWN_WORDS[answers.known]].filter(Boolean).join(', ')}`,
    days: answers.days.length > 0 && `Days: ${answers.days.map((d) => DAY_NAMES[d]).join(', ')}, about ${answers.minutes ?? 20} minutes each`,
    likes: answers.likes.length > 0 && `Likes: ${answers.likes.join(', ')}`,
    gear: answers.gear.length > 0 && `At home: ${answers.gear.map((g) => GEAR_WORDS[g]).join(', ')}`,
    level: `Level: ${LEVEL_WORDS[person.level]}`,
  };
  return ASK_PARTS.filter((id) => all[id]).map((id) => ({ id, text: all[id] }));
}
