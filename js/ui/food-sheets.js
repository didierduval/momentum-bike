// Adding and changing what was eaten (4.0, docs/health/food.md): the add sheet (one search over what is eaten often, own
// foods and the built-in list; packaged foods of Open Food Facts on a tap; the barcode, quick calories, own foods, and a
// photo or words when an AI key is set up), the amount of a food, calories without a food, a meal's sheet with its
// nutrients, and the day's. Saving says so with Undo; the add sheet stays open for the next food.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { LANG, fmtClock } from '../core/format.js';
import { DAY_MS, dayKey, ofDay } from '../core/day.js';
import { FOOD_LIMITS, MEALS, NUTRIENTS, copyEntries, foodOfMine, frequentFoods, kcalPer100, lastMeal, mealAsFood, mealAt, mealMoment,
  mealOf, nutritionOf, scaleNutrition, sumFood, unitsOfFood } from '../core/food.js';
import { searchFoods } from '../core/food-search.js';
import { FORGOT_HOURS, ateDuringFast, endFastAt, fastHours, runningFast } from '../core/fasting.js';
import { isMinor } from '../core/health-age.js';
import { newEntryId } from '../core/log-entry.js';
import { fieldError, numberField, parseNumberText, segControl, uid } from './controls.js';
import { dayName, note, putWithUndo, removeWithUndo, saveFailed, whenField } from './tracker-parts.js';
import { amountChips, amountText, foodAgain, foodRow, foodSheet, foodToEdit, gramText, kcalText, loadFoodList, macroText, mealName, onlineErrorKey,
  plain, unitName } from './food-words.js';
import { foodFacts } from './food-online.js';
import { rangeGuard } from './weight-sheets.js';
import { dayValue } from './workouts-model.js';

/** What an empty log offers first, per meal (ids of js/core/food-list.js). */
export const STARTERS = Object.freeze({
  breakfast: ['c18004', 'c7000', 'c13005', 'c19593', 'c32004', 'c22010'],
  lunch: ['c36018', 'c9104', 'c9811', 'c25604', 'c20360', 'c13039'],
  dinner: ['c9811', 'c4003', 'c25996', 'c25604', 'c36018', 'c25516'],
  snack: ['c13039', 'c13005', 'c15000', 'c31074', 'c18151', 'c19593'],
});

// ---- saving ---------------------------------------------------------------------------------------------------------

/** Several new entries in one go, with one Undo for all. @param {object} ctx @param {object[]} list without ids @param {string} said */
export async function putFoods(ctx, list, said) {
  const store = ctx.health.food;
  const fresh = list.map((e) => ({ ...e, id: newEntryId('f', e.at) }));
  const ids = new Set(fresh.map((e) => e.id));
  try {
    await store.update((all) => [...all, ...fresh]);
    ctx.ui.toast(said, { icon: 'check', action: { label: t('common.undo'),
      onClick: () => store.update((all) => all.filter((e) => !ids.has(e.id))).catch((err) => saveFailed(ctx, err)) } });
    return true;
  } catch (err) {
    saveFailed(ctx, err);
    return false;
  }
}

let copying = false;

/** Copies a meal's entries to a day, once: a second tap while it is saved does nothing. @param {object} ctx @param {object[]} list @param {{ day: string }} o */
export async function copyMeal(ctx, list, { day }) {
  if (copying) return false;
  copying = true;
  try {
    const copies = copyEntries(list, { day, now: Date.now() });
    return await putFoods(ctx, copies, t('food.copied', { n: copies.length, meal: mealName(copies[0].meal), kcal: kcalText(sumFood(copies).kcal) }));
  } finally {
    copying = false;
  }
}

/**
 * "Yesterday again, 610 kcal" over the meal's foods: a tap copies them to `day`; null when the 7 days before have none.
 * @param {object} ctx @param {{ day: string, meal: string, fk: string, onCopied?: () => void }} o
 */
export function againRow(ctx, { day, meal, fk, onCopied = () => {} }) {
  const before = lastMeal(ctx.health.food.entries(), { day, meal });
  return before && h('button', { class: 'food-again', type: 'button', dataset: { fk }, onClick: async () => {
    if (await copyMeal(ctx, before.list, { day })) onCopied();
  } }, icon('copy'), h('span', null, t('food.again', { day: dayName(before.key, Date.now()), kcal: kcalText(sumFood(before.list).kcal) }),
    h('small', null, before.list.map((e) => e.name).join(', '))));
}

const entryOf = (food, { amount, unit, at, meal }) => ({ at, meal, name: food.name, amount: food.quick ? null : amount, unit,
  n: nutritionOf(food, amount, unit), src: food.src, ref: food.ref });

/** Save an amount of a food as an entry. @returns {Promise<object|null>} */
const addFood = (ctx, food, o) => putWithUndo(ctx, ctx.health.food, entryOf(food, o),
  t('food.added', { name: food.name, kcal: kcalText(nutritionOf(food, o.amount, o.unit)?.kcal ?? 0) }), { ic: 'food' });

// ---- pieces ---------------------------------------------------------------------------------------------------------

/**
 * The meal and the time of an entry as one quiet row ("Lunch · Today, 12:31"); a tap opens both to change them.
 * @param {{ meal: string, at: number, now: number }} o
 */
function mealTime({ meal, at, now }) {
  let m = meal;
  const when = whenField({ at, now });
  const words = h('span');
  const say = () => {
    const ms = when.value() ?? at;
    words.textContent = t('food.when', { meal: mealName(m), day: dayName(dayKey(ms), now), time: fmtClock(ms) });
  };
  const seg = segControl({ label: t('food.meal'), value: m, onPick: (v) => { m = v; say(); },
    options: MEALS.map((x) => ({ value: x, label: mealName(x, true) })) });
  const more = h('div', { class: 'food-when__more', hidden: true }, seg.el, when.el);
  when.el.addEventListener('change', say);
  const row = h('button', { class: 'food-when', type: 'button', aria: { expanded: 'false' }, dataset: { fk: 'food-when' },
    onClick: () => {
      more.hidden = !more.hidden;
      row.setAttribute('aria-expanded', String(!more.hidden));
      if (!more.hidden) more.scrollIntoView({ block: 'nearest' });
    } }, icon('clock'), words, icon('chevron-down', 'food-when__chev'));
  say();
  return { el: h('div', { class: 'food-when__box' }, row, more), meal: () => m, at: when.value, future: when.future };
}

/**
 * The question about a running fast: "End the fast now?", or 4.17.0, when the food has another time, "Food at 23:30. Did your
 * fast end then?" (with its day when that is longer ago than a day). A tap ends it at that time; a timer that was forgotten
 * (over FORGOT_HOURS) is asked about on the fasting page instead. Null when no fast runs then.
 * @param {object} ctx @param {number|null} at when that was eaten, ms; null: now
 */
export function fastingLine(ctx, at) {
  const run = runningFast(ctx.health.fasts.entries());
  const now = Date.now();
  if (!endFastAt(run, at ?? now)) return null;
  return h('div', { class: 'food-fast fam-fasting' }, icon('fasting'), h('span', null, at === null ? t('food.fast.line')
    : t('food.fast.at', { day: now - at < DAY_MS ? null : dayValue(at, now), time: fmtClock(at) })),
  h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'food-fast-end' }, onClick: async () => {
    const ended = endFastAt(run, at ?? Date.now(), isMinor(ctx.settings, Date.now()));
    if (!ended || fastHours(ended, ended.end) > FORGOT_HOURS) ctx.router.go('#/fasting?end=1');
    else await putWithUndo(ctx, ctx.health.fasts, ended, t('food.fast.ended', { h: plain(fastHours(ended, ended.end), 1) }), { ic: 'fasting' });
  } }, t('food.fast.end')));
}

const xl = (label, onClick, fk, ic = 'check') => h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk }, onClick },
  ic && icon(ic), h('span', null, label));
const textButton = (label, ic, onClick, fk) => h('button', { class: 'btn btn--text', type: 'button', dataset: { fk }, onClick }, icon(ic), label);

// ---- an amount ------------------------------------------------------------------------------------------------------

/** Where a food's numbers come from, in words. */
const sourceText = (food) => t(food.src === 'list' && food.est ? 'food.src.est' : `food.src.${food.src}`);

/**
 * The amount of a food: a number with − and +, its unit, a few ready amounts, and what that gives, live. Adds an entry,
 * changes one (`entry`, with Delete), or hands the amount back (`onUse`, for a food that is not saved yet).
 * @param {object} ctx
 * @param {{ food: object, entry?: object|null, day?: string, meal?: string|null, back?: (added?: object) => void,
 *   onUse?: (u: { amount: number, unit: string, n: object }) => void }} o back: opens the sheet this one came from
 */
export function openAmountSheet(ctx, { food, entry = null, day = dayKey(Date.now()), meal = null, back = null, onUse = null }) {
  const now = Date.now();
  let { amount, unit } = entry ?? food.usual;
  const m = entry?.meal ?? meal ?? mealAt(now);
  const when = onUse ? null : mealTime({ meal: m, at: entry?.at ?? mealMoment({ day, meal: m, now }), now });
  const err = fieldError();
  const kcal = h('b', { class: 'food-sum__kcal u-num' });
  const macros = h('span', { class: 'food-sum__macros' });
  const hint = h('p', { class: 'field__hint' });
  const input = h('input', { class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done',
    'aria-label': t('food.amount'), 'aria-describedby': err.el.id, dataset: { fk: 'food-amount' } });
  const chips = h('div', { class: 'chips chips--wrap food-chips', role: 'group', 'aria-label': t('food.amount.ready') });
  const limits = { min: 0, max: FOOD_LIMITS.amount, decimals: 2 };
  let busy = false;
  let close = null;

  const nut = () => (amount === null ? null : nutritionOf(food, amount, unit));
  const show = () => {
    const n = nut();
    kcal.textContent = n ? kcalText(n.kcal) : t('common.dash');
    macros.textContent = n ? macroText(n) : '';
    for (const c of chips.children) c.setAttribute('aria-pressed', String(Number(c.dataset.v) === amount));
  };
  const set = (v) => {
    amount = v;
    input.value = v === null ? '' : plain(v);
    err.show(null);
    show();
  };
  const drawUnit = () => {
    chips.replaceChildren(...amountChips(food, unit).map((v) => h('button', { class: 'chip', type: 'button', aria: { pressed: 'false' },
      'aria-label': amountText(v, unit), dataset: { v: String(v), fk: `amount-${v}` }, onClick: () => set(v) },
    unit === 'piece' || unit === 'portion' ? plain(v) : amountText(v, unit))));
    const per = kcalPer100(food);
    const each = food.each && unit === food.each.unit
      ? t(`food.each.${unit}`, { amount: amountText(food.each.amount, food.unit) }) : null;
    hint.textContent = [each, per !== null && t(food.unit === 'ml' ? 'food.per100ml' : 'food.per100g', { n: per }), sourceText(food)]
      .filter(Boolean).join(' · ');
  };
  const step = (dir) => {
    const was = amount ?? 0;
    const by = unit !== 'g' && unit !== 'ml' ? 0.5 : was + dir * 10 < 50 ? 5 : 10;
    const next = Math.round((was + dir * by) * 100) / 100;
    if (next > 0 && next <= FOOD_LIMITS.amount) set(next);
  };
  const units = unitsOfFood(food);
  const seg = units.length > 1 && segControl({ label: t('food.unit'), value: unit,
    options: units.map((u) => ({ value: u, label: unitName(u) })),
    onPick: (u) => {
      // the same food in the other unit: 2 pieces of 150 g → 300 g
      const base = amount === null ? null : unit === food.unit ? amount : amount * food.each.amount;
      unit = u;
      drawUnit();
      if (base === null) show();
      else set(u === food.unit ? Math.round(base) : Math.max(0.5, Math.round((base / food.each.amount) * 2) / 2));
    } });

  const save = async () => {
    if (busy) return;
    const n = nut();
    if (!n) {
      err.show('food.amount.bad');
      return;
    }
    if (onUse) {
      onUse({ amount, unit, n });
      return;
    }
    const at = when.at();
    if (at === null || when.future()) {
      err.show(at === null ? 'wgt.sheet.noDate' : 'trk.future');
      return;
    }
    busy = true;
    const o = { amount, unit, at, meal: when.meal() };
    const x = entry ? await putWithUndo(ctx, ctx.health.food, { ...entry, ...o, n }, t('food.saved', { name: food.name }))
      : await addFood(ctx, food, o);
    busy = false;
    if (x) (back ?? close)(x);
  };
  const del = entry && textButton(t('food.delete'), 'trash', async () => {
    if (busy) return;
    busy = true;
    const gone = await removeWithUndo(ctx, ctx.health.food, entry.id, t('food.deleted', { name: entry.name }));
    busy = false;
    if (gone) close();
  }, 'food-delete');
  input.addEventListener('input', () => {
    const v = parseNumberText(input.value, limits).value;
    amount = v && v > 0 ? v : null;
    err.show(null);
    show();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    save();
  });
  input.addEventListener('focus', () => input.select());
  drawUnit();
  set(amount);
  close = foodSheet(ctx, h('div', { class: 'food-form fam-food' },
    h('div', { class: 'food-sum', 'aria-live': 'polite' }, kcal, macros),
    seg && seg.el,
    h('div', { class: 'num-stepper' },
      h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('food.less'), dataset: { fk: 'amount-less' }, onClick: () => step(-1) }, icon('minus')),
      input,
      h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('food.more'), dataset: { fk: 'amount-more' }, onClick: () => step(1) }, icon('plus'))),
    err.el, chips, hint, when && when.el),
  { title: food.name, actions: [xl(t(onUse ? 'food.use' : entry ? 'common.save' : 'food.add'), save, 'food-save'), del].filter(Boolean) }, back);
  return close;
}

/** Change an entry: its amount, meal and time, or delete it. @param {object} ctx @param {object} entry */
export async function openEntry(ctx, entry) {
  if (!entry.amount) return openQuickSheet(ctx, { entry });
  const facts = foodFacts(ctx);
  const [list] = await Promise.all([entry.src === 'list' ? loadFoodList().catch(() => []) : [], entry.src === 'off' ? facts.load() : null]);
  const again = foodAgain(entry, { list, mine: ctx.health.myfoods.entries(), known: facts.known });
  return openAmountSheet(ctx, { food: foodToEdit(entry, again), entry });
}

// ---- calories without a food ------------------------------------------------------------------------------------------

/**
 * Quick calories: kcal and, if the rider likes, a name. @param {object} ctx
 * @param {{ entry?: object|null, day?: string, meal?: string|null, back?: (added?: object) => void }} [o]
 */
export function openQuickSheet(ctx, { entry = null, day = dayKey(Date.now()), meal = null, back = null } = {}) {
  const now = Date.now();
  const m = entry?.meal ?? meal ?? mealAt(now);
  const when = mealTime({ meal: m, at: entry?.at ?? mealMoment({ day, meal: m, now }), now });
  const nameId = uid('qname');
  const err = fieldError();
  const name = h('input', { class: 'input', id: nameId, type: 'text', maxlength: FOOD_LIMITS.name, autocomplete: 'off',
    value: entry?.name ?? '', placeholder: t('food.quick.example'), dataset: { fk: 'quick-name' } });
  const limits = { min: 1, max: FOOD_LIMITS.kcal };
  const guard = rangeGuard();
  const kcal = numberField({ label: t('food.quick.kcal'), value: entry?.n.kcal ?? null, limits, onMessage: guard.watch('kcal'), onEnter: () => save() });
  let busy = false;
  let close = null;
  const save = async () => {
    if (busy || guard.stop()) return;   // a typo just set to the range's end: shown first (rangeGuard)
    const v = parseNumberText(kcal.input.value, limits).value;
    const at = when.at();
    if (v === null || at === null || when.future()) {
      err.show(v === null ? 'food.quick.need' : at === null ? 'wgt.sheet.noDate' : 'trk.future');
      return;
    }
    busy = true;
    const title = name.value.trim() || t('food.quick.name');
    // an entry whose energy changes: what else is known of it stays in proportion
    const n = entry ? { ...scaleNutrition(entry.n, entry.n.kcal ? v / entry.n.kcal : 1), kcal: v } : { kcal: v };
    const x = await putWithUndo(ctx, ctx.health.food, { ...(entry ?? { src: 'quick', ref: null, amount: null, unit: 'portion' }),
      name: title, at, meal: when.meal(), n },
    entry ? t('food.saved', { name: title }) : t('food.added', { name: title, kcal: kcalText(v) }), { ic: 'food' });
    busy = false;
    if (x) (back ?? close)(x);
  };
  const del = entry && textButton(t('food.delete'), 'trash', async () => {
    if (await removeWithUndo(ctx, ctx.health.food, entry.id, t('food.deleted', { name: entry.name }))) close();
  }, 'food-delete');
  close = foodSheet(ctx, h('div', { class: 'food-form fam-food' }, kcal.el,
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: nameId }, t('food.quick.what')), name), err.el, when.el),
  { title: t('food.quick'), initialFocus: entry ? undefined : kcal.input,
    actions: [xl(t(entry ? 'common.save' : 'food.add'), save, 'food-save'), del].filter(Boolean) }, back);
  return close;
}

// ---- the add sheet ----------------------------------------------------------------------------------------------------

/**
 * Add food. @param {object} ctx
 * @param {{ day?: string, meal?: string|null, query?: string, online?: object|null,
 *   scanNow?: boolean }} [o] scanNow (4.16): the barcode scanner at once (the Scan food shortcut)
 *   day: the page's day (default today); meal: the meal whose "+" was tapped (default: by the time of day); the rest:
 *   where the rider was when another sheet took its place
 */
export function openAddSheet(ctx, { day = dayKey(Date.now()), meal = null, query: typed = '', online: before = null,
  scanNow = false } = {}) {
  let m = MEALS.includes(meal) ? meal : mealAt(Date.now());
  let list = [];
  let query = typed;
  let online = before;   // null | { state: 'busy'|'done'|'error', items, said }
  let stop = null;
  let alive = true;
  let adding = false;
  let quietTill = 0;     // 4.17.0: a copied meal's row just went: the second half of a double tap adds no food under it
  let wordUsed = false;  // 4.16.1: a food of this search was added, so the next word takes the old one's place
  let close = null;
  const facts = foodFacts(ctx);
  // a sheet opened for today stays on today, also when it is left open past midnight
  const today = day === dayKey(Date.now());
  const theDay = () => (today ? dayKey(Date.now()) : day);
  const moment = () => mealMoment({ day: theDay(), meal: m, now: Date.now() });
  // 4.17.0: when a running fast ended: with the first food eaten in it, as on the page, else with what is added here; null: now
  const ate = () => {
    const now = Date.now();
    const at = (today && ateDuringFast(ctx.health.food.entries(), ctx.health.fasts.entries(), now)) || moment();
    return at < now ? at : null;
  };
  const mine = () => ctx.health.myfoods.entries();
  // what is eaten often is worked out once per meal: the list does not move under the finger after a "+"
  const frequent = new Map();
  const oftenAt = (x) => {
    if (!frequent.has(x)) frequent.set(x, frequentFoods(ctx.health.food.entries(), { now: Date.now(), meal: x }));
    return frequent.get(x);
  };

  const fasting = h('div');
  const results = h('div', { class: 'food-results' });
  const doneText = h('span');
  const search = h('input', { class: 'input food-search__input', type: 'search', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
    enterkeyhint: 'search', placeholder: t('food.search'), 'aria-label': t('food.search'), dataset: { fk: 'food-search' } });
  const seg = segControl({ label: t('food.meal'), value: m, options: MEALS.map((x) => ({ value: x, label: mealName(x, true) })),
    onPick: (v) => { m = v; draw(); } });

  /** Every food the typed words are looked up in: eaten often, own, the list, packaged foods seen before. */
  const pool = () => {
    const sources = { list, mine: mine(), known: facts.known };
    const often = oftenAt(m).map((x) => ({ ...foodAgain(x.entry, sources), boost: 30 + Math.min(20, x.count * 2) }));
    const key = (f) => (f.ref ? `${f.src}:${f.ref}` : `${f.name}:${f.unit}`);
    const seen = new Set(often.map(key));
    const rest = [...mine().slice().reverse().map((x) => ({ ...foodOfMine(x), boost: 40 })), ...list,
      ...facts.all().map((f) => ({ ...f, boost: -30 }))];
    return { often, all: [...often, ...rest.filter((f) => !seen.has(key(f)))] };
  };
  const rows = (foods, fk) => h('div', { class: 'food-list' }, foods.map((f, i) => foodRow(f, { fk: `${fk}-${i}`,
    onOpen: () => open(f), onAdd: () => add(f) })));

  const draw = () => {
    if (!alive) return;
    const line = fastingLine(ctx, ate());
    fasting.replaceChildren(...[line].filter(Boolean));
    fasting.hidden = !line;
    const eaten = mealOf(ctx.health.food.entries(), theDay(), m);
    const sum = sumFood(eaten);
    doneText.textContent = sum.kcal ? t('food.doneSum', { meal: mealName(m), kcal: kcalText(sum.kcal) }) : t('common.done');
    const { often, all } = pool();
    const q = query.trim();
    tools.hidden = q !== '';
    if (!q) {
      // a short log is filled up with common foods
      const known = new Set(often.map((f) => f.ref));
      const starters = often.length >= STARTERS[m].length ? []
        : STARTERS[m].filter((id) => !known.has(id)).map((id) => list.find((f) => f.ref === id)).filter(Boolean);
      // 4.17.0: an empty meal offers its last one first
      const again = !eaten.length && againRow(ctx, { day: theDay(), meal: m, fk: 'food-again', onCopied: () => { quietTill = Date.now() + 500; } });
      results.replaceChildren(...[again,
        often.length > 0 && h('h3', { class: 'overline' }, t('food.often')), often.length > 0 && rows(often.slice(0, 20), 'often'),
        starters.length > 0 && h('h3', { class: 'overline' }, t('food.start')), starters.length > 0 && rows(starters, 'start'),
        setUpAi].filter(Boolean));
      return;
    }
    // what the search just found has its own heading; packaged foods of earlier searches are among the others
    const fresh = new Set((online?.items ?? []).map((f) => f.ref));
    const found = searchFoods(q, all.filter((f) => f.src !== 'off' || !fresh.has(f.ref)), { lang: LANG, limit: 25 });
    results.replaceChildren(...[
      found.length ? rows(found, 'hit') : !online?.items.length && h('p', { class: 'food-none' }, t('food.none', { q })),
      q.length >= 2 && (online === null || online.state === 'error') && h('button', { class: 'btn btn--ghost btn--block', type: 'button',
        dataset: { fk: 'food-online' }, onClick: () => askOnline() }, icon('search'), t('food.online')),
      online?.state === 'busy' && h('p', { class: 'food-none', role: 'status' }, t('food.online.busy')),
      online?.state === 'error' && h('p', { class: 'field__error', role: 'status' }, icon('warning'), h('span', null, online.said)),
      ...(online?.state === 'done' ? [h('h3', { class: 'overline' }, t('food.online.title')),
        online.items.length ? rows(online.items, 'off') : h('p', { class: 'food-none' }, t('food.online.none')),
        offCredit()] : []),
      !found.length && !online?.items.length && online?.state !== 'busy' && h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'food-create' },
        onClick: () => createOwn(q) }, icon('plus'), t('food.create', { q })),
    ].filter(Boolean));
  };
  const askOnline = async ({ show = false } = {}) => {
    const words = query.trim();
    if (words.length < 2) return;
    stop?.abort();
    const asked = new AbortController();
    stop = asked;
    online = { state: 'busy', items: [] };
    draw();
    let next;
    try {
      next = { state: 'done', items: await facts.search(words, { lang: LANG, signal: asked.signal }) };
    } catch (err) {
      next = { state: 'error', items: [], said: t(onlineErrorKey(err)) };
    }
    if (asked !== stop || asked.signal.aborted) return;
    online = next;
    draw();
    if (show) [...results.querySelectorAll('.overline')].at(-1)?.scrollIntoView({ block: 'start' });
  };
  /** Open this sheet again after another one: where it was, or ready for the next food when one was added. */
  const back = (added = null) => openAddSheet(ctx, added ? { day: theDay(), meal: dayKey(added.at) === theDay() ? added.meal : m }
    : { day: theDay(), meal: m, query, online: online?.state === 'busy' ? null : online });
  const add = async (food) => {
    if (adding || Date.now() < quietTill) return;
    adding = true;
    const x = await addFood(ctx, food, { ...food.usual, at: moment(), meal: m });
    adding = false;
    if (x) wordUsed = true;
  };
  const nextWord = () => {
    if (wordUsed) search.select();
  };
  // calories without a food have no amount to choose: a tap adds them again
  const open = (food) => (Date.now() < quietTill ? null : food.quick ? add(food) : openAmountSheet(ctx, { food, day: theDay(), meal: m, back }));
  const createOwn = async (name) => {
    const { openMyFoodSheet } = await import('./food-mine.js');
    openMyFoodSheet(ctx, { draft: { name }, back, onSaved: (my) => open(foodOfMine(my)) });
  };
  search.addEventListener('focus', nextWord);
  search.addEventListener('click', () => {   // the tap itself sets the cursor after the focus
    nextWord();
    wordUsed = false;
  });
  search.addEventListener('input', () => {
    wordUsed = false;
    query = search.value;
    stop?.abort();
    stop = null;
    online = null;
    draw();
  });
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (globalThis.matchMedia?.('(pointer: coarse)').matches) search.blur();   // the phone's keyboard goes: room for what is found
    if (online === null) askOnline({ show: true });   // which comes below the foods found here
  });
  const tool = (ic, label, fk, onClick) => h('button', { class: 'food-tool', type: 'button', dataset: { fk }, onClick }, icon(ic), h('span', null, label));
  const tools = h('div', { class: 'food-tools' },
    tool('flame', t('food.quick'), 'food-quick', () => openQuickSheet(ctx, { day: theDay(), meal: m, back })),
    tool('edit', t('food.mine'), 'food-mine', async () => {
      const { openMyFoodsSheet } = await import('./food-mine.js');
      openMyFoodsSheet(ctx, { back, onPick: open });
    }),
    ctx.ai?.ready?.() && tool('sparkle', t('food.ai'), 'food-ai', async () => {
      const { openAiMealSheet } = await import('./food-ai.js');
      openAiMealSheet(ctx, { meal: m, at: moment, back });
    }));
  // no AI yet: one quiet row that leads to it (docs/health/README.md §6); never under 18
  const setUpAi = !ctx.ai?.ready?.() && !isMinor(ctx.settings, Date.now()) && h('button', { class: 'btn btn--text food-setup', type: 'button',
    dataset: { fk: 'food-ai-setup' }, onClick: () => {
      close();
      ctx.router.go('#/coach?open=settings');
    } }, icon('sparkle'), h('span', null, t('food.ai.setup')));
  const scan = h('button', { class: 'icon-btn food-search__scan', type: 'button', 'aria-label': t('food.scan'), dataset: { fk: 'food-scan' },
    onClick: async () => {
      const { openScanSheet } = await import('./food-scan.js');
      openScanSheet(ctx, { back, onFood: open });
    } }, icon('barcode'));
  const offs = ['food', 'myfoods', 'fasts'].map((type) => ctx.events.on(type, draw));
  close = ctx.ui.sheet(h('div', { class: 'food-add fam-food' }, fasting, seg.el,
    h('div', { class: 'food-search' }, h('span', { class: 'food-search__ic', 'aria-hidden': 'true' }, icon('search')), search, scan), tools, results),
  { title: today ? t('food.add') : t('food.addOn', { day: dayName(day, Date.now()) }), cls: 'food-sheet food-sheet--tall',
    actions: h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'food-done' }, onClick: () => close() }, doneText),
    onClose: () => {
      alive = false;
      stop?.abort();
      for (const off of offs) off();
    } });
  search.value = query;
  draw();
  facts.load().then(draw);
  if (scanNow) scan.click();   // 4.16: the Scan food shortcut: the scanner at once, the sheet behind it
  loadFoodList().then((foods) => {
    list = foods;
    draw();
  }).catch((err) => console.warn('[food] list', err));
  return close;
}

/** "From Open Food Facts (ODbL)": the name and the licence its database asks for. */
export const offCredit = () => h('p', { class: 'food-credit' }, `${t('food.off.credit')} `,
  h('a', { href: 'https://world.openfoodfacts.org', target: '_blank', rel: 'noopener noreferrer' }, 'Open Food Facts'), ' (ODbL)');

// ---- a meal, a day ----------------------------------------------------------------------------------------------------

/** The nutrients of some entries as rows, each with what to aim for where there is something. */
function nutrientRows(list, aims = {}) {
  const sum = sumFood(list);
  const row = (name, value, aim) => h('div', { class: 'list-row list-row--static' },
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, name), aim && h('span', { class: 'list-row__sub' }, aim)),
    h('span', { class: 'list-row__value u-num' }, value));
  return h('div', { class: 'list food-nutrients' }, row(t('food.n.energy'), kcalText(sum.kcal), aims.kcal),
    NUTRIENTS.map((k) => row(t(`food.n.${k}`), list.some((e) => e.n[k] !== null) ? gramText(sum[k]) : t('common.dash'), aims[k])));
}

/** The note when a nutrient of some foods is not known. */
const unknownNote = (list) => {
  const n = list.filter((e) => NUTRIENTS.some((k) => e.n[k] === null)).length;
  return n ? note(t('food.unknown', { n })) : null;
};

/** A meal: its nutrients, keep it as one own food, copy it to today. @param {object} ctx @param {{ day: string, meal: string }} o */
export function openMealSheet(ctx, { day, meal }) {
  const list = mealOf(ctx.health.food.entries(), day, meal);
  const today = dayKey(Date.now());
  let close = null;
  const actions = [
    day !== today && xl(t('food.copyToday'), async () => { if (await copyMeal(ctx, list, { day: today })) close(); }, 'meal-copy', 'copy'),
    list.length > 1 && h('button', { class: day !== today ? 'btn btn--text' : 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'meal-keep' },
      onClick: async () => {
        const { openMyFoodSheet } = await import('./food-mine.js');
        openMyFoodSheet(ctx, { draft: mealAsFood(list, ''), back: () => openMealSheet(ctx, { day, meal }) });
      } }, icon('plus'), h('span', null, t('food.keepMeal')))].filter(Boolean);
  close = ctx.ui.sheet(h('div', { class: 'food-form' }, nutrientRows(list), unknownNote(list), list.length > 1 && note(t('food.keepMeal.note'))),
    { title: mealName(meal), sub: dayName(day, Date.now()), cls: 'food-sheet', actions: actions.length ? actions : undefined });
  return close;
}

/** The whole day's nutrients with what to aim for. @param {object} ctx @param {{ day: string, goal: object, macros: object|null }} o */
export function openDaySheet(ctx, { day, goal, macros }) {
  const list = ofDay(ctx.health.food.entries(), day);
  const of = (text) => t('today.of', { goal: text });
  const aims = { ...(goal.kcal ? { kcal: of(kcalText(goal.kcal)) } : {}),
    ...(macros ? { protein: of(gramText(macros.protein)), carbs: of(gramText(macros.carbs)), fat: of(gramText(macros.fat)) } : {}),
    ...(goal.minor ? {} : { fiber: t('food.n.fiber.aim'), salt: t('food.n.salt.aim') }) };
  return ctx.ui.sheet(h('div', { class: 'food-form' }, nutrientRows(list, aims), unknownNote(list), note(t('food.n.note'))),
    { title: t('food.day.title'), sub: dayName(day, Date.now()), cls: 'food-sheet' });
}
