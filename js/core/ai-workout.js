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

// (?<!\p{L}) and (?!\p{L}): the ends of a word also next to an accent, which \b does not know
const NO_JUMP_RE = [
  /(?<!\p{L})(no|not|without|don['’]?t|avoid|zero)(?!\p{L})[^.,;!?]{0,24}(?<!\p{L})(jump\p{L}*|impact|hop|hops|hopping)(?!\p{L})/iu,
  /(?<!\p{L})low[- ]impact(?!\p{L})|(?<!\p{L})neighbou?rs?(?!\p{L})/iu,
  /(?<!\p{L})(sans|pas|aucuns?|évit\p{L}*)(?!\p{L})[^.,;!?]{0,20}(?<!\p{L})(saut\p{L}*|impacts?)(?!\p{L})|(?<!\p{L})voisine?s?(?!\p{L})/iu,
  /(?<!\p{L})(ohne|keine?n?|nicht)(?!\p{L})[^.,;!?]{0,20}(?<!\p{L})(sprung|sprünge|springen|hüpf\p{L}*|stöße)|(?<!\p{L})gelenkschonend|(?<!\p{L})nachbarn(?!\p{L})/iu,
];

/** Does a wish rule out jumping, in English, French or German? @param {string} text */
export const wantsNoJumps = (text) => NO_JUMP_RE.some((re) => re.test(String(text ?? '')));

// numbers as people write a length in words (the hours apart: "two hours", "deux heures", "zwei Stunden")
const IN_WORDS = Object.freeze({ five: 5, ten: 10, fifteen: 15, twenty: 20, 'twenty-five': 25, thirty: 30, forty: 40, 'forty-five': 45,
  fifty: 50, sixty: 60, ninety: 90, two: 2, cinq: 5, dix: 10, quinze: 15, vingt: 20, 'vingt-cinq': 25, trente: 30, quarante: 40,
  'quarante-cinq': 45, cinquante: 50, soixante: 60, deux: 2, fünf: 5, zehn: 10, fünfzehn: 15, zwanzig: 20, fünfundzwanzig: 25,
  dreißig: 30, dreissig: 30, vierzig: 40, fünfundvierzig: 45, fünfzig: 50, sechzig: 60, neunzig: 90, zwei: 2 });
const IN_WORDS_RE = new RegExp(`(?<![\\p{L}-])(${Object.keys(IN_WORDS).sort((a, b) => b.length - a.length).join('|')})(?=-?(?:min|hour)|(?![\\p{L}-]))`, 'gu');
// the fixed ones, before a plain "hour" is looked for
const SPANS = Object.freeze([
  [/hour and a half|heure et demie|anderthalb stunden?|eineinhalb stunden?/u, 90],
  [/three[- ]quarters of an hour|trois quarts d['’]heure|dreiviertelstunde|drei viertelstunden/u, 45],
  [/half[- ](an )?hour|demi[- ]heure|halbe[nr]? stunde|halbstündig/u, 30],
  [/quarter (of an )?hour|quart d['’]heure|viertelstunde/u, 15],
]);
// "1 h", "2 hours", "1h30", "1,5 Stunden"; more than 3 is a time of day
const HOURS_RE = /(?<![\d.,])([1-3])(?:[.,](\d))?\s*-?(?:h(?!\p{L})|hrs?(?!\p{L})|hours?(?!\p{L})|heures?(?!\p{L})|std\.?(?!\p{L})|stunden?(?!\p{L}))(?:\s*(?:and|et|und)?\s*([0-5]\d)(?!\d))?/u;
const ONE_HOUR_RE = /(?<!\p{L})(an|one)[- ]hour(?!\p{L})|(?<!\p{L})une heure(?!\p{L})|(?<!\p{L})einer? stunde(?!\p{L})/u;
// "20 minutes", "10 easy minutes", "20-minütig", "15'"
const MINUTES_RE = /(?<![\d.,])(\d{1,3})(?:\s*[-\u2010-\u2015]?\s*(?:\p{L}+\s+)?min(?:s|utes?|uten|ütig\p{L}*)?(?!\p{L})|['’′](?!\p{L}))/gu;

/**
 * The minutes a wish names, 5 to 120 ("20 minutes", "ten easy minutes", "1h30", "une demi-heure", "eine Viertelstunde"),
 * or null. With several, the longest: the others are a rest, a hold or a warm-up.
 * @param {string} text
 */
export function askedMinutes(text) {
  const s = String(text ?? '').toLowerCase().replace(IN_WORDS_RE, (w) => String(IN_WORDS[w]));
  const span = SPANS.find(([re]) => re.test(s));
  const hour = HOURS_RE.exec(s);
  const all = [...[...s.matchAll(MINUTES_RE)].map((m) => Number(m[1])).filter((n) => n >= 5), span?.[1] ?? 0,
    hour ? Number(hour[1]) * 60 + Number(hour[2] ?? 0) * 6 + Number(hour[3] ?? 0) : 0, !span && ONE_HOUR_RE.test(s) ? 60 : 0];
  const most = Math.max(...all);
  return most > 0 ? Math.min(120, Math.max(5, most)) : null;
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
  possible: { type: 'boolean', description: 'false when the wish is not a strength, stretching, mobility, yoga or Pilates workout' },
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
