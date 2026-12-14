// The AI's words for an exercise the rider filmed (4.4, ARCHITECTURE §10 D67, docs/health/coach.md): the shape it answers in
// and the check of that answer. What the film measured stays the film's (the movement, its pace, reps or seconds, each
// side); the AI only gives a name, the kind of movement, equipment, areas, a usual dose and three tips, and all of it goes
// into the form for the rider to check, never past it. Pure.

import { closed, plainLine } from './ai-schemas.js';
import { AREAS, PATTERNS } from './exercises.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** What somebody may hold or use, as the form names it (js/ui/my-exercise-sheet.js EQUIP_CHOICES). */
export const FILM_EQUIPMENT = Object.freeze(['none', 'band', 'miniband', 'dumbbell', 'kettlebell', 'chair', 'other']);

/** The lengths of the form's fields, and a dose somebody would do at home (one set: reps, or seconds). */
export const FILM_WORDS = Object.freeze({ name: 40, tip: 80, tips: 3, areas: 3, sets: [1, 6], reps: [1, 50], sec: [5, 180], restSec: [0, 180] });

/** What the rider may add in their own words, characters. */
export const NOTE_LENGTH = 300;

export const EXERCISE_SCHEMA = closed({
  possible: { type: 'boolean', description: 'a person doing an exercise or holding a pose can be seen' },
  name: { type: 'string', description: 'the exercise\'s usual name in the rider\'s language, at most 40 characters' },
  movement: { type: 'string', enum: [...PATTERNS] },
  equipment: { type: 'string', enum: [...FILM_EQUIPMENT], description: 'what the person holds or uses; none when nothing can be seen' },
  areas: { type: 'array', description: 'one to three, the one that works most first', items: { type: 'string', enum: [...AREAS] } },
  sets: { type: 'integer', description: 'usual number of sets' },
  amount: { type: 'integer', description: 'reps or seconds of one set, as the lines say it is counted; per side when one side works at a time' },
  restSec: { type: 'integer', description: 'rest after a set, seconds' },
  tips: { type: 'array', description: 'exactly three short tips, each at most 80 characters', items: { type: 'string' } },
});

const within = (v, [min, max]) => Math.min(max, Math.max(min, Math.round(v)));

/**
 * The answer as the form takes it, or null when it is none.
 * @param {unknown} v @param {{ timed?: boolean }} [o] timed: the film's exercise is counted in seconds
 * @returns {{ name: string, pattern: string, equip: string, area: string[], dose: { sets: number, restSec: number, reps?: number,
 *   sec?: number }, tips: string[] }|null}
 */
export function cleanExercise(v, { timed = false } = {}) {
  const W = FILM_WORDS;
  if (v === null || typeof v !== 'object' || v.possible !== true) return null;
  const name = plainLine(v.name, W.name);
  if (!name || !PATTERNS.includes(v.movement) || !FILM_EQUIPMENT.includes(v.equipment)) return null;
  const area = [...new Set(Array.isArray(v.areas) ? v.areas : [])].filter((a) => AREAS.includes(a)).slice(0, W.areas);
  const tips = (Array.isArray(v.tips) ? v.tips : []).map((s) => plainLine(s, W.tip)).filter(Boolean).slice(0, W.tips);
  if (!area.length || !tips.length || ![v.sets, v.amount, v.restSec].every((n) => isNum(n) && n >= 0) || v.amount < 1) return null;
  const amount = timed ? { sec: 5 * Math.round(within(v.amount, W.sec) / 5) } : { reps: within(v.amount, W.reps) };
  return { name, pattern: v.movement, equip: v.equipment, area, tips,
    dose: { sets: within(v.sets, W.sets), ...amount, restSec: 5 * Math.round(within(v.restSec, W.restSec) / 5) } };
}
