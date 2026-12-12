// What an AI answer must look like, and the check that it does (4.0, ARCHITECTURE §10 D62, docs/health/coach.md): the
// JSON schemas sent along with a question and a cleaner per schema that turns the answer into the app's own shape, or
// null. An answer is only ever data: it is shown to the rider, never carried out. Pure.
// Both providers take these schemas: every object closed, every field required, `anyOf` only for a value that may be
// unknown, and no minimum/maximum (Claude refuses them) — the limits are checked here.

import { cleanNutrition } from './food.js';
import { DOSE_UNITS } from './supplements.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** One line of plain text from an answer: no control characters, no line breaks, at most `max` characters. */
export function plainLine(v, max) {
  if (typeof v !== 'string') return '';
  const s = v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** The JSON object of an answer's text, or null. @param {string} text */
export function parseAnswer(text) {
  const s = String(text ?? '');
  const from = s.indexOf('{');
  const to = s.lastIndexOf('}');
  if (from < 0 || to < from) return null;
  try {
    const v = JSON.parse(s.slice(from, to + 1));
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

/** A closed object schema with every field required. @param {Record<string, object>} properties */
export const closed = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const maybe = (description) => ({ anyOf: [{ type: 'number' }, { type: 'null' }], description });

const nutrition = (per) => closed({
  kcal: { type: 'number', description: `energy in kcal ${per}` },
  protein: { type: 'number', description: `g ${per}` },
  carbs: { type: 'number', description: `g ${per}` },
  fat: { type: 'number', description: `g ${per}` },
  fiber: maybe(`g ${per}, null when unknown`),
  sugar: maybe(`g ${per}, null when unknown`),
  salt: maybe(`g ${per}, null when unknown`),
});

export const MEAL_SCHEMA = closed({
  items: { type: 'array', description: 'one entry per food or drink; empty when there is none', items: closed({
    name: { type: 'string', description: 'short name in the rider\'s language' },
    amount: { type: 'number', description: 'estimated amount eaten or drunk' },
    unit: { type: 'string', enum: ['g', 'ml'] },
    n: nutrition('for this whole amount'),
  }) },
  note: { type: 'string', description: 'one short sentence: what is uncertain' },
});

export const FOOD_LABEL_SCHEMA = closed({
  found: { type: 'boolean', description: 'a nutrition table is readable in the photo' },
  name: { type: 'string', description: 'product name as printed, else a short description' },
  unit: { type: 'string', enum: ['g', 'ml'] },
  n: nutrition('per 100 g or 100 ml'),
});

export const SUPPLEMENT_LABEL_SCHEMA = closed({
  found: { type: 'boolean', description: 'a supplement or medicine pack is readable in the photo' },
  name: { type: 'string', description: 'product name with its strength as printed, e.g. Vitamin D3 1000 IU' },
  dose: maybe('how much the pack says to take at one time, null when not printed'),
  unit: { type: 'string', enum: [...DOSE_UNITS] },
});

export const REVIEW_SCHEMA = closed({
  good: { type: 'array', description: 'one to three things that went well, one short sentence each', items: { type: 'string' } },
  try: { type: 'string', description: 'one small thing to try next week, one or two short sentences' },
});

/** Numbers that cannot be: more energy than pure fat, or more nutrients than the food weighs. */
const impossible = (n, amount) => n.kcal > amount * 9.5 + 5 || (n.protein ?? 0) + (n.carbs ?? 0) + (n.fat ?? 0) > amount * 1.1 + 1;

/**
 * A meal's answer as ctx.ai.meal() gives it, or null when there is no food in it or a number cannot be.
 * @returns {{ items: { name: string, amount: number, unit: 'g'|'ml', n: object }[], note: string }|null}
 */
export function cleanMeal(v) {
  if (!isObj(v) || !Array.isArray(v.items) || !v.items.length || v.items.length > 30) return null;
  const items = [];
  for (const x of v.items) {
    const name = plainLine(x?.name, 80);
    const n = cleanNutrition(x?.n);
    if (!name || !n || !isNum(x.amount) || x.amount <= 0 || x.amount > 5000 || !['g', 'ml'].includes(x.unit)
      || impossible(n, x.amount)) return null;
    items.push({ name, amount: Math.max(1, Math.round(x.amount)), unit: x.unit, n });
  }
  return { items, note: plainLine(v.note, 240) };
}

/** A nutrition table's answer, or null. @returns {{ name: string, per: 100, unit: 'g'|'ml', n: object }|null} */
export function cleanFoodLabel(v) {
  if (!isObj(v) || v.found !== true || !['g', 'ml'].includes(v.unit)) return null;
  const n = cleanNutrition(v.n);
  if (!n || impossible(n, 100)) return null;
  return { name: plainLine(v.name, 80), per: 100, unit: v.unit, n };
}

/** A supplement pack's answer, or null. @returns {{ name: string, dose: number|null, unit: string }|null} */
export function cleanSupplementLabel(v) {
  const name = isObj(v) && v.found === true ? plainLine(v.name, 80) : '';
  if (!name || !DOSE_UNITS.includes(v.unit)) return null;
  return { name, dose: isNum(v.dose) && v.dose > 0 && v.dose <= 100_000 ? v.dose : null, unit: v.unit };
}

/** A weekly review's answer, or null. @returns {{ good: string[], try: string }|null} */
export function cleanReview(v) {
  if (!isObj(v) || !Array.isArray(v.good)) return null;
  const good = v.good.map((s) => plainLine(s, 240)).filter(Boolean).slice(0, 3);
  const next = plainLine(v.try, 320);
  return good.length && next ? { good, try: next } : null;
}
