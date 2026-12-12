// The AI workout maker's rules (4.0, docs/health/coach.md): which of the app's own exercises the model may pick from,
// the shape it answers in, and how that answer becomes a strength workout — only with exercises from that list, checked
// by the same rules as a workout from the editor or a link (js/core/strength.js validateStrengthWorkout), and brought
// close to the length asked for. Weights and band strengths are never the model's: the rider sets them. Pure.

import { plainLine, closed } from './ai-schemas.js';
import { CATALOGUE, exerciseById, styleOf } from './exercises.js';
import { STRENGTH_LIMITS, estimateSec, validateStrengthWorkout } from './strength.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const FORMATS = Object.freeze(['circuit', 'sets', 'superset']);

/** Exercises with a jump or a run on the spot in them. */
export const JUMPING = Object.freeze(['jumping-jack', 'high-knees', 'burpee', 'jump-squat']);

const NO_JUMP_RE = [
  /\b(no|without|don'?t want( any| to)?|low[- ]impact|avoid|zero)\b[^.,;!?]{0,24}\b(jump|jumps|jumping|impact|hop|hops|hopping)\b/i,
  /\blow[- ]impact\b|\bneighbou?rs?\b/i,
  /\b(sans|pas de|aucun|éviter?)\b[^.,;!?]{0,20}\b(saut|sauts|sauter|impact|impacts)\b|\bvoisins?\b/i,
  /\b(ohne|kein|keine|keinen|nicht)\b[^.,;!?]{0,20}\b(sprung|sprünge|springen|hüpfen|stöße)|\bgelenkschonend|\bnachbarn\b/i,
];

/** Does a wish rule out jumping, in English, French or German? @param {string} text */
export const wantsNoJumps = (text) => NO_JUMP_RE.some((re) => re.test(String(text ?? '')));

/**
 * The minutes a wish names ("20 minutes", "une demi-heure", "eine Viertelstunde"), or null.
 * @param {string} text
 */
export function askedMinutes(text) {
  const s = String(text ?? '').toLowerCase();
  const m = /(\d{1,3})\s*[-\u2010-\u2015]?\s*(min\b|mins\b|minute|minuten|minütig|')/.exec(s);
  if (m) return Math.min(120, Math.max(5, Number(m[1])));
  if (/half[- ](an )?hour|demi[- ]heure|halbe[nr]? stunde|halbstündig/.test(s)) return 30;
  if (/quarter (of an )?hour|quart d['’]heure|viertelstunde/.test(s)) return 15;
  return /\b(an|one|1)[- ]hour\b|\b(une|1) ?h(eure)?\b|\b(eine|1) stunde\b/.test(s) ? 60 : null;
}

/** The exercises on offer. @param {{ fits?: (x: object) => boolean, noJumps?: boolean }} [o] */
export const pickable = ({ fits = () => true, noJumps = false } = {}) => CATALOGUE
  .filter((x) => fits(x) && !(noJumps && JUMPING.includes(x.id)));

/** The list as the model reads it, one exercise a line: id; style; equipment; props; areas; usual dose. @param {object[]} list */
export const exerciseLines = (list) => list.map((x) => [x.id, styleOf(x), [x.equip, ...x.equipAlt].join(' or '),
  x.props.length ? `needs ${x.props.join(', ')}` : 'no props', x.area.join('/'),
  `${x.dose.sets} x ${x.mode === 'time' ? `${x.dose.sec} s` : `${x.dose.reps} reps`}${x.perSide ? ' each side' : ''}`].join('; ')).join('\n');

/** The answer's shape for a list of exercises: nothing outside the list can be named. @param {object[]} list */
export const workoutSchema = (list) => closed({
  possible: { type: 'boolean', description: 'false when the wish is not a strength, stretching, yoga or Pilates workout' },
  name: { type: 'string', description: 'short name in the rider\'s language, at most 40 characters' },
  note: { type: 'string', description: 'one short sentence for the rider' },
  intensity: { type: 'string', enum: ['easy', 'steady', 'hard'] },
  blocks: { type: 'array', description: 'an optional warm-up, one to four main blocks, an optional cool-down', items: closed({
    kind: { type: 'string', enum: ['warmup', 'main', 'cooldown'] },
    format: { type: 'string', enum: [...FORMATS], description: 'sets: every set of one exercise before the next; circuit and superset: one set of each, then again' },
    rounds: { type: 'integer', description: 'rounds of a circuit or superset; 1 for sets' },
    roundRestSec: { type: 'integer', description: 'rest between rounds, seconds' },
    items: { type: 'array', items: closed({
      exercise: { type: 'string', enum: list.map((x) => x.id) },
      mode: { type: 'string', enum: ['reps', 'time'] },
      amount: { type: 'integer', description: 'reps or seconds per set (per side for one-sided exercises)' },
      sets: { type: 'integer', description: 'sets when the format is sets, else 1' },
      restSec: { type: 'integer', description: 'rest after each set, seconds' },
    }) },
  }) },
});

const within = (v, { min, max }, fallback) => (isNum(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback);

/** An item of the answer as a workout's item, or null for an exercise that is not on the list. */
function itemFrom(x, allowed, format) {
  const ex = isObj(x) && allowed.has(x.exercise) ? exerciseById(x.exercise) : null;
  if (!ex || !isNum(x.amount) || x.amount <= 0) return null;
  const time = x.mode === 'time' || ex.mode === 'time';   // a hold has no reps
  const amount = x.mode === 'reps' && ex.mode === 'time' ? ex.dose.sec : x.amount;
  return { ex: ex.id, mode: time ? 'time' : 'reps', reps: time ? null : within(amount, { min: 1, max: 50 }, 10),
    sec: time ? within(amount, { min: 10, max: 180 }, 30) : null,
    sets: format === 'sets' ? within(x.sets, { min: 1, max: 6 }, 3) : 1,
    restSec: within(x.restSec, { min: 0, max: 180 }, 30), load: null, perSide: ex.perSide };
}

/**
 * A workout brought close to the asked length: one round (or one set of each exercise) of a main block at a time, while
 * that comes nearer. @param {object} w valid @param {number|null} minutes @param {{ defaults?: object }} [o]
 */
export function fitMinutes(w, minutes, { defaults = {} } = {}) {
  if (!isNum(minutes)) return w;
  const goal = minutes * 60;
  const gap = (x) => Math.abs(estimateSec(x, { defaults }) - goal);
  const change = (x, i, n) => {
    const b = x.blocks[i];
    const bySets = b.format === 'sets';
    const next = bySets ? { ...b, items: b.items.map((it) => ({ ...it, sets: Math.min(6, Math.max(1, it.sets + n)) })) }
      : { ...b, rounds: Math.min(8, Math.max(1, b.rounds + n)) };
    return { ...x, blocks: x.blocks.map((y, k) => (k === i ? next : y)) };
  };
  let best = w;
  for (let turn = 0; turn < 20; turn += 1) {
    const n = estimateSec(best, { defaults }) > goal ? -1 : 1;
    const tries = best.blocks.flatMap((b, i) => (b.kind === 'main' ? [change(best, i, n)] : []));
    const next = tries.sort((a, b) => gap(a) - gap(b))[0];
    if (!next || gap(next) >= gap(best)) return best;
    best = next;
  }
  return best;
}

/**
 * The answer as a valid workout of the rider's own, or null: the wish was no workout, or less than half of what was
 * answered can be used.
 * @param {unknown} answer @param {{ list: object[], id: string, lang: string, fallbackName: string, minutes?: number|null,
 *   defaults?: object }} o
 * @returns {import('./strength.js').StrengthWorkout|null}
 */
export function workoutFrom(answer, { list, id, lang, fallbackName, minutes = null, defaults = {} }) {
  if (!isObj(answer) || answer.possible !== true || !Array.isArray(answer.blocks)) return null;
  const allowed = new Set(list.map((x) => x.id));
  let asked = 0;
  let kept = 0;
  const blocks = answer.blocks.slice(0, 8).filter(isObj).map((b) => {
    const format = FORMATS.includes(b.format) ? b.format : 'circuit';
    const raw = Array.isArray(b.items) ? b.items.slice(0, STRENGTH_LIMITS.itemsPerBlock) : [];
    const items = raw.map((x) => itemFrom(x, allowed, format)).filter(Boolean);
    asked += raw.length;
    kept += items.length;
    return { kind: b.kind, format, rounds: format === 'sets' ? 1 : within(b.rounds, { min: 1, max: 8 }, 1),
      roundRestSec: format === 'sets' ? 0 : within(b.roundRestSec, { min: 0, max: 180 }, 30), items };
  });
  if (!kept || kept * 2 < asked) return null;
  const w = validateStrengthWorkout({ id, name: plainLine(answer.name, STRENGTH_LIMITS.nameLength) || fallbackName,
    note: plainLine(answer.note, STRENGTH_LIMITS.noteLength), lang, source: 'custom', intensity: answer.intensity, blocks, exercises: [] },
  { exerciseKnown: (ex) => allowed.has(ex) });
  return w ? validateStrengthWorkout(fitMinutes(w, minutes, { defaults }), { exerciseKnown: (ex) => allowed.has(ex) }) : null;
}
