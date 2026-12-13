// Water in words (4.0, docs/health/water.md): millilitres or US fluid ounces, the rider's quick amounts, and one way to
// log a drink. The log keeps millilitres; the rider's units are applied here only.

import { t } from './strings.js';
import { DASH, decimal, fmtInt, isNum } from '../core/format.js';
import { WATER_DEFAULTS } from '../core/water-settings.js';
import { putWithUndo } from './tracker-parts.js';

/** A US fluid ounce in ml. */
export const ML_PER_OZ = 29.5735295625;
const imperial = (units) => units === 'imperial';
/** The amounts a rider starts with: a glass, a small glass, a bottle (in ounces: 8, 6, 16). */
const START = Object.freeze({ metric: Object.freeze([250, 150, 500]), imperial: Object.freeze([237, 177, 473]) });

/** 'ml' or 'fl oz'. @param {string} units */
export const fluidUnit = (units) => t(imperial(units) ? 'water.unit.oz' : 'unit.ml');
/** ml in the rider's unit (a whole number), or null. */
export const toFluid = (ml, units) => (isNum(ml) ? Math.round(imperial(units) ? ml / ML_PER_OZ : ml) : null);
/** A number in the rider's unit as ml, or null. */
export const fromFluid = (v, units) => (isNum(v) ? Math.round(imperial(units) ? v * ML_PER_OZ : v) : null);
/** "1250" / "42", '--' without a number. */
export const fluidNum = (ml, units) => fmtInt(toFluid(ml, units));
/** "1250 ml" / "42 fl oz". */
export const fluidText = (ml, units) => (isNum(ml) ? `${fluidNum(ml, units)} ${fluidUnit(units)}` : DASH);
/** What is left to a goal, as the two numbers on the page say it ("58 of 68": 10), at least 1. @param {number} ml below the goal */
export const leftText = (ml, goal, units) => `${fmtInt(Math.max(1, toFluid(goal, units) - toFluid(ml, units)))} ${fluidUnit(units)}`;
/** A day's amount in words: "2.25 l" (two decimals at most) / "76 fl oz". */
export function litresText(ml, units) {
  if (!isNum(ml) || imperial(units)) return fluidText(ml, units);
  return `${decimal(String(Math.round(ml / 10) / 100))} ${t('water.unit.l')}`;
}
/** A field's range in the rider's unit. @param {{ min: number, max: number }} lim ml */
export const fluidLimits = (lim, units) => (imperial(units)
  ? { min: Math.ceil(lim.min / ML_PER_OZ), max: Math.floor(lim.max / ML_PER_OZ) } : { min: lim.min, max: lim.max });

/** The rider's usual glass (ml): what one tap adds. @param {object} settings */
export function glassMl(settings) {
  const ml = settings.health.water.glassMl;
  return imperial(settings.units) && ml === WATER_DEFAULTS.glassMl ? START.imperial[0] : ml;
}
/** The two other quick amounts (ml): the rider's, else a small glass and a bottle. @param {object} settings */
export const otherAmounts = (settings) => settings.health.water.quickMl
  ?? START[imperial(settings.units) ? 'imperial' : 'metric'].slice(1);
/** The quick amounts (ml): the glass first, then the two others; each once. @param {object} settings */
export const quickAmounts = (settings) => [...new Set([glassMl(settings), ...otherAmounts(settings)])];

/** Log a drink and say so, with Undo. @param {object} ctx @param {{ ml: number, drink?: string, at?: number }} o */
export function logDrink(ctx, { ml, drink = 'water', at = Date.now() }) {
  return putWithUndo(ctx, ctx.health.water, { at, ml, drink },
    t('water.toast.added', { amount: fluidText(ml, ctx.settings.units), drink: t(`water.drink.${drink}`) }), { ic: 'drop' });
}
