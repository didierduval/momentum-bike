// The rider's own foods (4.0, docs/health/food.md): the list, and one food — a name, what its numbers are for (100 g,
// 100 ml, a piece, a portion), its energy and nutrients, a barcode. A meal kept as one food is an own food of one
// portion that remembers what it was made of. With an AI key, a nutrition table can be read from a photo (and checked).

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { LANG } from '../core/format.js';
import { FOOD_LIMITS, foodOfMine } from '../core/food.js';
import { barcodeOf } from '../core/food-off.js';
import { searchFoods } from '../core/food-search.js';
import { fieldError, numberField, parseNumberText, uid } from './controls.js';
import { note, putWithUndo, removeWithUndo } from './tracker-parts.js';
import { foodRow, foodSheet } from './food-words.js';

/** What the numbers of an own food can be for. */
const MEASURES = Object.freeze([{ per: 100, unit: 'g' }, { per: 100, unit: 'ml' }, { per: 1, unit: 'piece' }, { per: 1, unit: 'portion' }]);
const MAIN = Object.freeze(['protein', 'carbs', 'fat']);
const MORE = Object.freeze(['fiber', 'sugar', 'salt']);

/**
 * One own food: new (with a draft: a typed name, a scanned barcode, a meal's sums) or changed.
 * @param {object} ctx @param {{ food?: object|null, draft?: object, back?: () => void,
 *   onSaved?: (my: object) => void }} [o] back: opens the sheet this one came from; onSaved: what comes next instead of closing
 */
export function openMyFoodSheet(ctx, { food = null, draft = {}, back = null, onSaved = null } = {}) {
  const src = food ?? draft;
  const parts = src.parts ?? [];
  let measure = MEASURES.find((x) => x.unit === (src.unit ?? 'g')) ?? MEASURES[0];
  // a food that came with another size (a portion of 2) keeps it as long as its unit stays
  const sizeOf = (x) => (src.per && src.unit === x.unit ? src.per : x.per);
  const ids = { name: uid('fname'), code: uid('fcode'), per: uid('fper') };
  const err = fieldError();
  const name = h('input', { class: 'input', id: ids.name, type: 'text', maxlength: FOOD_LIMITS.name, autocomplete: 'off',
    value: src.name ?? '', dataset: { fk: 'my-name' } });
  const chips = MEASURES.map((x) => h('button', { class: 'chip', type: 'button', aria: { pressed: String(x === measure) },
    dataset: { fk: `my-per-${x.unit}` }, onClick: () => pickMeasure(x) }, t(`food.per.${x.unit}`)));
  const pickMeasure = (x) => {
    measure = x;
    chips.forEach((c, i) => c.setAttribute('aria-pressed', String(MEASURES[i] === x)));
  };
  const limits = { kcal: { min: 0, max: FOOD_LIMITS.kcal }, gram: { min: 0, max: FOOD_LIMITS.grams, decimals: 1 } };
  const fields = { kcal: numberField({ label: t('food.n.energy.kcal'), value: src.n?.kcal ?? null, limits: limits.kcal }) };
  const gram = (k) => {
    fields[k] = numberField({ label: t(`food.n.${k}`), value: src.n?.[k] ?? null, limits: limits.gram, decimals: 1, placeholder: t('food.g') });
    return fields[k].el;
  };
  const first = MAIN.map(gram);
  const second = MORE.map(gram);
  const code = h('input', { class: 'input', id: ids.code, type: 'text', inputmode: 'numeric', autocomplete: 'off', value: src.code ?? '',
    placeholder: t('food.mine.optional'), dataset: { fk: 'my-code' } });
  let busy = false;
  let close = null;

  const label = ctx.ai?.ready?.() && !parts.length ? labelReader(ctx, (x) => {
    if (!name.value.trim() && x.name) name.value = x.name;
    pickMeasure(MEASURES[x.unit === 'ml' ? 1 : 0]);
    for (const k of Object.keys(fields)) fields[k].set(x.n?.[k] ?? null);
    if (MORE.some((k) => typeof x.n?.[k] === 'number')) more.open = true;
  }) : null;

  const save = async () => {
    if (busy) return;
    const read = (k) => parseNumberText(fields[k].input.value, k === 'kcal' ? limits.kcal : limits.gram).value;
    const n = Object.fromEntries(Object.keys(fields).map((k) => [k, read(k)]));
    const typed = code.value.trim();
    const wrong = !name.value.trim() ? 'food.mine.needName' : n.kcal === null ? 'food.mine.needKcal'
      : typed && !barcodeOf(typed) ? 'food.scan.bad' : null;
    err.show(wrong);
    if (wrong) {
      err.el.scrollIntoView({ block: 'nearest' });
      return;
    }
    busy = true;
    const x = await putWithUndo(ctx, ctx.health.myfoods, { ...(food ?? { at: Date.now() }), name: name.value, per: sizeOf(measure),
      unit: measure.unit, n, code: typed ? barcodeOf(typed) : null, parts }, t('food.mine.saved', { name: name.value.trim() }), { ic: 'food' });
    busy = false;
    if (x) (onSaved ?? close)(x);
  };
  const del = food && h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'my-delete' }, onClick: async () => {
    if (await removeWithUndo(ctx, ctx.health.myfoods, food.id, t('food.deleted', { name: food.name }))) (back ?? close)();
  } }, icon('trash'), t('food.delete'));
  const more = h('details', { class: 'food-more' }, h('summary', null, t('food.mine.more')), h('div', { class: 'food-grid' }, second),
    !parts.length && h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids.code }, t('food.scan.number')), code));
  more.open = Boolean(src.code) || (!parts.length && MORE.some((k) => typeof src.n?.[k] === 'number'));
  close = foodSheet(ctx, h('div', { class: 'food-form fam-food' }, label?.el,
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids.name }, t('food.mine.name')), name),
    parts.length ? note(t('food.mine.parts', { list: parts.join(', ') }))
      : h('div', { class: 'field' }, h('span', { class: 'field__label', id: ids.per }, t('food.per')),
        h('div', { class: 'chips chips--wrap', role: 'group', 'aria-labelledby': ids.per }, chips)),
    fields.kcal.el, h('div', { class: 'food-grid' }, first), more, err.el),
  { title: t(food ? 'food.mine.edit' : parts.length ? 'food.keepMeal' : 'food.mine.new'),
    initialFocus: food ? undefined : src.name ? fields.kcal.input : name, onClose: () => label?.stop(),
    actions: [h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'my-save' }, onClick: save }, icon('check'),
      h('span', null, t('common.save'))), del].filter(Boolean) }, back);
  return close;
}

/**
 * "Read a label": a photo of a nutrition table, its numbers into the fields (the rider checks them before saving).
 * stop(): the sheet is closing, so is the question.
 */
function labelReader(ctx, found) {
  const abort = new AbortController();
  const state = h('p', { class: 'field__hint', role: 'status', hidden: true });
  const say = (text) => {
    state.hidden = !text;
    state.textContent = text;
  };
  const pick = h('input', { type: 'file', accept: 'image/*', hidden: true, tabindex: '-1' });
  const button = h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'my-label' }, onClick: () => pick.click() },
    icon('camera'), t('food.ai.label'));
  pick.addEventListener('change', async () => {
    const image = pick.files?.[0];
    if (!image || button.disabled) return;
    button.disabled = true;
    say(t('food.ai.busy'));
    try {
      const x = await ctx.ai.label({ kind: 'food', image, signal: abort.signal });
      if (abort.signal.aborted) return;
      found(x);
      say(t('food.ai.check'));
    } catch (err) {
      if (abort.signal.aborted) return;
      console.warn('[food] label', err);
      say(ctx.ai.errorText(err));
    }
    pick.value = '';
    button.disabled = false;
  });
  return { el: h('div', { class: 'food-form' }, button, pick, state), stop: () => abort.abort() };
}

/**
 * My foods: the list, with a search once it is long. A tap picks one (its amount next), the pencil changes it.
 * @param {object} ctx @param {{ onPick: (food: object) => void, back?: () => void }} o
 */
export function openMyFoodsSheet(ctx, { onPick, back = null }) {
  const list = h('div', { class: 'food-results' });
  const search = h('input', { class: 'input', type: 'search', autocomplete: 'off', placeholder: t('food.search'), 'aria-label': t('food.search'),
    dataset: { fk: 'mine-search' } });
  const here = () => openMyFoodsSheet(ctx, { onPick, back });
  const draw = () => {
    const all = ctx.health.myfoods.entries().map((x) => ({ ...foodOfMine(x), my: x })).sort((a, b) => a.name.localeCompare(b.name, LANG));
    search.hidden = all.length < 8;
    const q = search.value.trim();
    const shown = q ? searchFoods(q, all, { lang: LANG }) : all;
    list.replaceChildren(shown.length ? h('div', { class: 'food-list' }, shown.map((f) => foodRow(f, { fk: `mine-${f.ref}`,
      onOpen: () => onPick(f), onEdit: () => openMyFoodSheet(ctx, { food: f.my, back: here, onSaved: here }) })))
      : h('p', { class: 'food-none' }, q ? t('food.none', { q }) : t('food.mine.empty')));
  };
  search.addEventListener('input', draw);
  const off = ctx.events.on('myfoods', draw);
  draw();
  return foodSheet(ctx, h('div', { class: 'food-form fam-food' }, search, list), { title: t('food.mine'), onClose: () => off(),
    actions: h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'mine-new' },
      onClick: () => openMyFoodSheet(ctx, { back: here, onSaved: here }) }, icon('plus'), h('span', null, t('food.mine.new'))) }, back);
}
