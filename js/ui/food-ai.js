// A meal from words or a photo (4.0, docs/health/food.md): only while the rider's own AI key is set up (ctx.ai.ready()).
// The answer is a guess: it is shown as foods with their amounts for the rider to change, leave out and only then add.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { cleanNutrition, sumFood } from '../core/food.js';
import { uid } from './controls.js';
import { note } from './tracker-parts.js';
import { amountText, foodSheet, kcalText, mealName } from './food-words.js';
import { openAmountSheet, putFoods } from './food-sheets.js';

/** An answer's items as foods, the unusable ones dropped. @param {unknown} items */
export function aiFoods(items) {
  return (Array.isArray(items) ? items : []).map((x) => {
    const n = cleanNutrition(x?.n);
    const name = typeof x?.name === 'string' ? x.name.trim().slice(0, 80) : '';
    if (!n || !name) return null;
    const known = typeof x.amount === 'number' && x.amount > 0 && x.amount <= 5000;
    const amount = known ? Math.round(x.amount * 10) / 10 : 1;
    const unit = !known ? 'portion' : x.unit === 'ml' ? 'ml' : 'g';
    return { src: 'ai', ref: null, name, per: amount, unit, n, each: null, usual: { amount, unit } };
  }).filter(Boolean);
}

/**
 * @param {object} ctx
 * @param {{ meal: string, at: () => number, back?: (added?: object) => void, was?: { items: object[], text: string, image: Blob|null } }} o
 *   back: opens the add sheet again; was: the answer while one of its foods got another amount
 */
export function openAiMealSheet(ctx, { meal, at, back = null, was = null }) {
  const id = uid('aimeal');
  let image = was?.image ?? null;
  let items = was?.items ?? null;      // null: not asked yet; else [{ food, amount, unit, n }]
  let stop = null;
  let saving = false;
  let close = null;
  const words = h('textarea', { class: 'input', id, rows: '3', placeholder: t('food.ai.example'), dataset: { fk: 'ai-words' } });
  words.value = was?.text ?? '';
  const pick = h('input', { type: 'file', accept: 'image/*', hidden: true, tabindex: '-1' });
  const photoText = h('span', null, t('food.ai.photo'));
  const status = h('p', { class: 'food-none', role: 'status', hidden: true });
  const say = (text) => {
    status.textContent = text;
    status.hidden = !text;
  };
  const form = h('div', { class: 'food-form' },
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, t('food.ai.words')), words),
    h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'ai-photo' }, onClick: () => pick.click() },
      icon('camera'), photoText), pick, note(t('food.ai.privacy')));
  const found = h('div', { class: 'food-form', hidden: true });
  const main = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'ai-go' } });
  pick.addEventListener('change', () => {
    image = pick.files?.[0] ?? null;
    photoText.textContent = t(image ? 'food.ai.photoOther' : 'food.ai.photo');
    say(image ? t('food.ai.photoReady') : '');
  });

  const here = (next) => openAiMealSheet(ctx, { meal, at, back, was: { items: next, text: words.value, image } });
  const row = (x, i) => h('div', { class: 'food-row' },
    h('button', { class: 'food-row__open', type: 'button', dataset: { fk: `ai-${i}` }, onClick: () => openAmountSheet(ctx, {
      food: { ...x.food, usual: { amount: x.amount, unit: x.unit } },
      back: () => here(items), onUse: (u) => here(items.map((y) => (y === x ? { ...y, ...u } : y))) }) },
    h('span', { class: 'list-row__title' }, x.food.name),
    h('span', { class: 'list-row__sub' }, `${amountText(x.amount, x.unit)} · ${kcalText(x.n.kcal)}`)),
    h('button', { class: 'icon-btn', type: 'button', dataset: { fk: `ai-${i}-out` }, 'aria-label': t('food.ai.leaveOut', { name: x.food.name }),
      onClick: () => {
        items = items.filter((y) => y !== x);
        draw();
      } }, icon('close')));
  const draw = () => {
    form.hidden = items !== null;
    found.hidden = items === null;
    main.disabled = items !== null && !items.length;
    if (items === null) {
      main.replaceChildren(icon('sparkle'), h('span', null, t('food.ai.go')));
      return;
    }
    found.replaceChildren(h('div', { class: 'food-list' }, items.map(row)), note(t('food.ai.check')),
      h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'ai-again' }, onClick: () => {
        items = null;
        image = null;   // the words stay to be changed; a photo has no trace here, so it is chosen again
        pick.value = '';
        photoText.textContent = t('food.ai.photo');
        say('');
        draw();
      } }, icon('refresh'), t('food.ai.again')));
    main.replaceChildren(icon('check'), h('span', null, t('food.ai.add', { n: items.length, kcal: kcalText(sumFood(items).kcal) })));
  };
  const ask = async () => {
    const text = words.value.trim();
    if (!text && !image) {
      say(t('food.ai.need'));
      return;
    }
    const asked = new AbortController();
    stop = asked;
    main.disabled = true;
    say(t('food.ai.busy'));
    try {
      const answer = await ctx.ai.meal({ text, image, signal: asked.signal });
      if (asked.signal.aborted) return;
      const foods = aiFoods(answer?.items);
      say(foods.length ? String(answer.note ?? '') : t('food.ai.nothing'));
      if (foods.length) items = foods.map((food) => ({ food, ...food.usual, n: food.n }));
    } catch (err) {
      if (asked.signal.aborted) return;
      console.warn('[food] ai', err);
      say(ctx.ai.errorText(err));
    }
    draw();
  };
  const addAll = async () => {
    if (saving || !items.length) return;
    saving = true;
    const when = at();
    const ok = await putFoods(ctx, items.map((x) => ({ at: when, meal, name: x.food.name, amount: x.amount, unit: x.unit, n: x.n, src: 'ai', ref: null })),
      t('food.ai.added', { n: items.length, meal: mealName(meal) }));
    saving = false;
    if (ok) (back ?? close)({ at: when, meal });
  };
  main.addEventListener('click', () => (items === null ? ask() : addAll()));
  draw();
  close = foodSheet(ctx, h('div', { class: 'food-form fam-food' }, form, status, found), { title: t('food.ai'), actions: main,
    onClose: () => stop?.abort() }, back);
  return close;
}
