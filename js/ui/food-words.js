// Food's words and small pieces (4.0, docs/health/food.md), shared by its page and its sheets: energy, amounts and
// nutrients as text, a food as a row with its "+", the macro bars, and the built-in list, read once when first needed.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { LANG, decimal, fmtInt, isNum } from '../core/format.js';
import { FOOD_UNITS, baseAmount, foodOfEntry, foodOfMine, kcalPer100, nutritionOf, unitsOfFood } from '../core/food.js';
import { parseFoodList } from '../core/food-search.js';

/** "540 kcal". @param {number} v */
export const kcalText = (v) => `${fmtInt(v)} ${t('unit.kcal')}`;

/** A number with at most two decimals, none when it has none: 1 → "1", 0.5 → "0.5" ("0,5"). */
export const plain = (v, digits = 2) => (isNum(v) ? decimal(String(Number(v.toFixed(digits)))) : t('common.dash'));

/** Grams of a nutrient: "12 g", one decimal under 10 ("0.4 g"), '--' when not known. @param {number|null} g */
export const gramText = (g) => (isNum(g) ? `${plain(g, g < 10 ? 1 : 0)} ${t('food.g')}` : t('common.dash'));

/** "150 g", "250 ml", "2 pieces", "1 portion". @param {number} amount @param {string} unit */
export function amountText(amount, unit) {
  if (!isNum(amount)) return '';
  if (unit === 'g') return `${plain(amount)} ${t('food.g')}`;
  if (unit === 'ml') return `${plain(amount)} ${t('unit.ml')}`;
  return t(unit === 'piece' ? 'food.pieces' : 'food.portions', { n: amount });
}

/** An entry's amount, '' for calories typed in without one. @param {object} e */
export const entryAmount = (e) => (e.src === 'quick' && !e.amount ? '' : amountText(e.amount, e.unit));

/** A meal's name. @param {string} meal @param {boolean} [short] for the four-part choice */
export const mealName = (meal, short = false) => t(`food.meal.${meal}${short ? '.short' : ''}`);

/** "Protein 12 g · Carbs 30 g · Fat 8 g". @param {object} n */
export const macroText = (n) => ['protein', 'carbs', 'fat'].map((k) => `${t(`food.n.${k}`)} ${gramText(n[k])}`).join(' · ');

let listed = null;
/** The built-in list in the app's language: loaded when a food is first looked up, kept while the app runs. */
export function loadFoodList() {
  listed ??= import('../core/food-list.js').then((m) => parseFoodList(m.FOOD_LIST, LANG)).catch((err) => {
    listed = null;   // try again next time
    throw err;
  });
  return listed;
}

/**
 * An entry as a food to eat again: the food it came from when that is still there (with its piece's weight), else the
 * entry itself; offered in the entry's own amount.
 * @param {object} e @param {{ list?: object[], mine?: object[], known?: (code: string) => object|null }} sources
 */
export function foodAgain(e, { list = [], mine = [], known = () => null }) {
  let food = null;
  if (e.src === 'list') food = list.find((f) => f.ref === e.ref) ?? null;
  else if (e.src === 'own') food = mine.filter((m) => m.id === e.ref).map(foodOfMine)[0] ?? null;
  else if (e.src === 'off' && e.ref) food = known(e.ref);
  if (!food || !e.amount || baseAmount(food, e.amount, e.unit) === null) return { ...foodOfEntry(e), quick: !e.amount };
  return { ...food, usual: { amount: e.amount, unit: e.unit } };
}

/**
 * An entry's food for changing its amount: its own numbers stay the measure, and the weight of a piece is taken from the
 * food it came from, so "2 pieces" can become "300 g". @param {object} e @param {object} again foodAgain()'s food
 */
export function foodToEdit(e, again) {
  const food = { ...foodOfEntry(e), name: e.name };
  const each = again.each ?? null;
  if (!each || unitsOfFood(again).length < 2) return food;
  if (e.unit === again.unit) return { ...food, each };
  return { ...food, unit: again.unit, per: food.per * each.amount, each, usual: { amount: e.amount, unit: e.unit } };
}

/** The amounts offered as chips for a unit, the food's usual one among them. @param {object} food @param {string} unit */
export function amountChips(food, unit) {
  const base = { g: [20, 50, 100, 150, 200], ml: [100, 200, 250, 330, 500], piece: [0.5, 1, 2, 3], portion: [0.5, 1, 1.5, 2] }[unit]
    ?? [1];
  const usual = food.usual.unit === unit ? [food.usual.amount] : [];
  return [...new Set([...usual, ...base])].filter((v) => v > 0).sort((a, b) => a - b).slice(0, 6);
}

/** The line under a food's name: the amount its "+" adds with its energy, then the energy of 100 g or 100 ml. */
export function foodLine(food) {
  const n = nutritionOf(food, food.usual.amount, food.usual.unit);
  const first = [food.quick ? '' : amountText(food.usual.amount, food.usual.unit), n ? kcalText(n.kcal) : ''].filter(Boolean).join(', ');
  const per = kcalPer100(food);
  const full = food.usual.unit === food.unit && food.usual.amount === 100;
  return [food.est && t('common.est'), food.brand, first, per !== null && !full && t(food.unit === 'ml' ? 'food.per100ml.s' : 'food.per100g.s', { n: per })]
    .filter(Boolean).join(' · ');
}

/**
 * A food as a row: a tap opens its amount, the round "+" adds the usual amount at once.
 * @param {object} food @param {{ fk: string, onOpen: () => void, onAdd?: (() => void)|null, onEdit?: (() => void)|null }} o
 */
export function foodRow(food, { fk, onOpen, onAdd = null, onEdit = null }) {
  return h('div', { class: 'food-row' },
    h('button', { class: 'food-row__open', type: 'button', dataset: { fk: `${fk}-open` }, onClick: onOpen },
      h('span', { class: 'list-row__title' }, food.name), h('span', { class: 'list-row__sub' }, foodLine(food))),
    onEdit && h('button', { class: 'icon-btn', type: 'button', dataset: { fk: `${fk}-edit` },
      'aria-label': t('food.mine.editOne', { name: food.name }), onClick: onEdit }, icon('edit')),
    onAdd && h('button', { class: 'food-plus', type: 'button', dataset: { fk: `${fk}-add` },
      'aria-label': t('food.addOne', { name: food.name, amount: foodLine(food) }), onClick: onAdd }, icon('plus')));
}

/** One macro as a small bar: name, grams eaten of the target. @param {string} key @param {number} value @param {number|null} target */
export function macroBar(key, value, target) {
  const share = target ? Math.min(1, value / target) : 0;
  return h('span', { class: 'food-macro' },
    h('span', { class: 'food-macro__head' }, h('span', null, t(`food.n.${key}`)),
      h('span', { class: 'u-num' }, h('b', null, fmtInt(value)), target ? ` / ${fmtInt(target)} ${t('food.g')}` : ` ${t('food.g')}`)),
    h('span', { class: 'food-macro__bar' }, h('span', { style: { '--p': share.toFixed(3) } })));
}

/**
 * A sheet that was opened from another one: sheets replace each other, so when the rider puts this one away (Back, a
 * swipe, a tap beside it), `back()` opens the first again as it was. @param {object} ctx @param {Node} content
 * @param {object} opts ctx.ui.sheet's @param {(() => void)|null} [back]
 */
export const foodSheet = (ctx, content, opts, back = null) => ctx.ui.sheet(content, { ...opts, cls: opts.cls ?? 'food-sheet',
  onClose: (reason) => {
    opts.onClose?.(reason);
    if (back && ['back', 'escape', 'scrim', 'drag'].includes(reason)) back();
  } });

/** What to say when Open Food Facts could not be asked. @param {unknown} err */
export const onlineErrorKey = (err) => ({ offline: 'food.online.offline', busy: 'food.online.busy.wait' }[err?.code] ?? 'food.online.network');

/** The unit's name on a choice: "g", "ml", "Pieces", "Portions". @param {string} unit */
export const unitName = (unit) => (unit === 'g' ? t('food.g') : unit === 'ml' ? t('unit.ml') : t(`food.unit.${unit}`));
export { FOOD_UNITS };
