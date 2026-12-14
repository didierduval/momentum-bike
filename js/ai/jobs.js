// What the app asks an AI for (4.0, docs/health/coach.md): a meal, a label, an answer of the coach, the weekly review, a
// workout, an exercise from a film (4.4), a training week for the setup (4.9), and the key's test. Each is one question with its instructions, its answer's shape and how hard the model
// should think; js/ai/index.js loads this file when the first one is asked.

import { turnsFor } from '../core/ai-chat.js';
import { EXERCISE_SCHEMA, NOTE_LENGTH, cleanExercise } from '../core/ai-exercise.js';
import { FOOD_LABEL_SCHEMA, MEAL_SCHEMA, REVIEW_SCHEMA, SUPPLEMENT_LABEL_SCHEMA, cleanFoodLabel, cleanMeal, cleanReview,
  cleanSupplementLabel } from '../core/ai-schemas.js';
import { weekSchema } from '../core/ai-week.js';
import { askedMinutes, exerciseLines, workoutFrom, workoutSchema } from '../core/ai-workout.js';
import { ask } from './client.js';
import { AiError } from './http.js';
import { shrink as shrinkPhoto } from './image.js';
import * as prompts from './prompts.js';

/** @typedef {{ asker: object, lang: string, shrink?: Function }} Env from js/ai/index.js */

const MEAL_TEXT = 1000;
const WISH_TEXT = 400;
const LABEL_TURN = 'Read the label in the photo.';

const photo = async (image, { shrink = shrinkPhoto }) => {
  if (!(image instanceof Blob)) throw new AiError('unreadable', 'photo');
  return shrink(image);
};

/** An unusable answer to a question without a photo: its own words (js/ai/index.js errorText), not "a sharper photo". */
const noPhoto = (why) => (err) => {
  if (err.why === 'content') err.why = why;
  throw err;
};

/** @param {{ text?: string, image?: Blob|null, signal?: AbortSignal }} o @param {Env} env */
export async function meal({ text = '', image = null, signal }, env) {
  const words = String(text ?? '').trim().slice(0, MEAL_TEXT);
  if (!words && !image) throw new AiError('unreadable', 'empty');
  const picture = image ? await photo(image, env) : null;
  const { data } = await ask({ system: prompts.mealSystem(env.lang), image: picture, schema: MEAL_SCHEMA, effort: 'medium',
    maxTokens: 8000, turns: [{ role: 'user', text: prompts.mealTurn({ text: words, photo: picture !== null }) }] },
  { ...env.asker, signal, clean: cleanMeal });
  return data;
}

/** @param {{ kind: 'food'|'supplement', image: Blob, signal?: AbortSignal }} o @param {Env} env */
export async function label({ kind, image, signal }, env) {
  const food = kind === 'food';
  const picture = await photo(image, env);
  const { data } = await ask({ system: (food ? prompts.foodLabelSystem : prompts.supplementLabelSystem)(env.lang), image: picture,
    schema: food ? FOOD_LABEL_SCHEMA : SUPPLEMENT_LABEL_SCHEMA, effort: 'low', maxTokens: 4000,
    turns: [{ role: 'user', text: LABEL_TURN }] }, { ...env.asker, signal, clean: food ? cleanFoodLabel : cleanSupplementLabel });
  return data;
}

/**
 * An answer of the coach, word by word. @param {{ question: string, log: { who: string, text: string }[], summary: string,
 *   onText?: (soFar: string) => void, signal?: AbortSignal }} o @param {Env} env @returns {Promise<{ text: string, cut: boolean }>}
 */
export async function chat({ question, log, summary, onText, signal }, env) {
  const { text, cut } = await ask({ system: prompts.coachSystem(env.lang, summary), turns: turnsFor(log, question), effort: 'low',
    maxTokens: 6000, stream: true }, { ...env.asker, signal, onText });
  return { text, cut };
}

/** @param {{ summary: string, signal?: AbortSignal }} o @param {Env} env @returns {Promise<{ good: string[], try: string }>} */
export async function review({ summary, signal }, env) {
  const { data } = await ask({ system: prompts.reviewSystem(env.lang), turns: [{ role: 'user', text: prompts.reviewTurn(summary) }],
    schema: REVIEW_SCHEMA, effort: 'medium', maxTokens: 6000 }, { ...env.asker, signal, clean: cleanReview }).catch(noPhoto(''));
  return data;
}

/**
 * A workout from a wish. @param {{ wish: string, list: object[], noJumps: boolean, id: string, fallbackName: string,
 *   defaults?: object, signal?: AbortSignal }} o list: the exercises it may use (js/core/ai-workout.js pickable)
 * @param {Env} env @returns {Promise<import('../core/strength.js').StrengthWorkout>}
 */
export async function workout({ wish, list, noJumps, id, fallbackName, defaults, signal }, env) {
  const words = String(wish ?? '').trim().slice(0, WISH_TEXT);
  const minutes = askedMinutes(words);
  const { data } = await ask({ system: prompts.workoutSystem(env.lang, { lines: exerciseLines(list), noJumps, minutes }),
    turns: [{ role: 'user', text: prompts.workoutTurn(words) }], schema: workoutSchema(list), effort: 'medium', maxTokens: 16000 },
  { ...env.asker, signal, clean: (v) => workoutFrom(v, { list, id, lang: env.lang, fallbackName, minutes, defaults }) })
    .catch(noPhoto('workout'));
  return data;
}

/**
 * A name, areas, equipment, a dose and tips for an exercise the rider filmed (4.4). @param {{ image: Blob, lines: string[],
 *   note?: string, timed: boolean, signal?: AbortSignal }} o image: js/film/stills.js stripOf(), the face covered; lines: what
 *   the film measured, as the sheet showed it; note: what the rider adds in their own words; timed: it is counted in seconds
 * @param {Env} env @returns {Promise<ReturnType<typeof cleanExercise>>}
 */
export async function exercise({ image, lines, note = '', timed, signal }, env) {
  const picture = await photo(image, env);
  const { data } = await ask({ system: prompts.exerciseSystem(env.lang), image: picture, schema: EXERCISE_SCHEMA, effort: 'medium',
    maxTokens: 8000, turns: [{ role: 'user', text: prompts.exerciseTurn(lines, String(note ?? '').trim().slice(0, NOTE_LENGTH)) }] },
  { ...env.asker, signal, clean: (v) => cleanExercise(v, { timed }) });
  return data;
}

/**
 * A training week for the setup (4.9). @param {{ lines: string[], exercises: object[], days: string[], kinds: string[], minutes: number,
 *   check: (answer: unknown) => object|null, signal?: AbortSignal }} o js/core/setup.js weekQuestion(); lines: as the sheet showed them
 * @param {Env} env @returns {Promise<object>} the answer as it came: the setup checks it again with every answer that changes
 */
export async function week({ lines, exercises, days, kinds, minutes, check, signal }, env) {
  const { data } = await ask({ system: prompts.weekSystem(env.lang, { lines: exerciseLines(exercises), minutes }),
    turns: [{ role: 'user', text: prompts.weekTurn(lines) }], schema: weekSchema(exercises, { days, kinds }), effort: 'medium', maxTokens: 16000 },
  { ...env.asker, signal, clean: (v) => (check(v) ? v : null) }).catch(noPhoto('week'));
  return data;
}

/** Does the key work? The smallest question there is; any answer will do. @param {{ signal?: AbortSignal }} o @param {Env} env */
export async function test({ signal }, env) {
  try {
    await ask({ system: 'Answer with OK.', turns: [{ role: 'user', text: 'OK?' }], effort: 'low', maxTokens: 1000 }, { ...env.asker, signal });
  } catch (err) {
    if (!['refused', 'unreadable'].includes(err.code) || err.why === 'request') throw err;   // it did answer
  }
  return true;
}
