// Food and calories (#/food, 4.0, docs/health/food.md): the day — kcal eaten of the goal and what is left, protein, carbs
// and fat — its four meals with their foods and a "+" each, the last 7 days, the 30-day average and the way to the
// weight page. `?add=1` (with `&meal=lunch`) opens the add sheet, `?open=settings` the goal. Maths: js/core/food.js,
// food-goal.js; sheets: js/ui/food-sheets.js, food-goal-sheet.js.

import { h, icon } from '../dom.js';
import { t } from '../strings.js';
import { fmtInt } from '../../core/format.js';
import { dayKey, lastDays, ofDay } from '../../core/day.js';
import { MEALS, averageKcal, foodDays, lastMeal, sumFood } from '../../core/food.js';
import { dayGoal, macroTargets } from '../../core/food-goal.js';
import { headButton } from '../page-head.js';
import { bigRing, dayBars, dayName, dayNav, logRow, note, section } from '../tracker-parts.js';
import { trackerView } from '../tracker-view.js';
import { entryAmount, kcalText, macroBar, mealName } from '../food-words.js';
import { copyMeal, openAddSheet, openDaySheet, openEntry, openMealSheet } from '../food-sheets.js';
import { openFoodGoalSheet } from '../food-goal-sheet.js';

/** Within this share of the goal a day counts as on it (the bar is drawn full colour). */
const NEAR = 0.1;

/** The rides and workouts, for the day's workouts: read once, then again when one is saved, changed or deleted. */
async function loadRecords(view) {
  try {
    const list = await view.ctx.db.rides.list();
    if (!view.alive) return;
    view.state.records = Array.isArray(list) ? list : [];
    view.refresh();
  } catch (err) {
    console.warn('[food] records', err);
  }
}

const goalOf = (view, day, now) => dayGoal({ settings: view.ctx.settings, weights: view.ctx.weights?.get?.(), records: view.state.records ?? [], now, day });
const openGoal = (view) => openFoodGoalSheet(view.ctx, { records: view.state.records ?? [] });

/** The day's card: the ring, what is left, the three macros, and Add. */
function hero(view, { day, list, goal, now }) {
  const { ctx } = view;
  const sum = sumFood(list);
  const macros = macroTargets({ goal, settings: ctx.settings });
  const left = goal.kcal === null ? null : goal.kcal - sum.kcal;
  const leftText = left === null ? t(goal.minor ? 'food.goal.young' : goal.off ? 'food.goal.off' : 'food.goal.set') : left >= 0 ? t('food.left', { kcal: kcalText(left) }) : t('food.over', { kcal: kcalText(-left) });
  const label = [t('food.eaten', { kcal: kcalText(sum.kcal) }), goal.kcal !== null && t('today.of', { goal: kcalText(goal.kcal) }), goal.kcal !== null && leftText]
    .filter(Boolean).join(', ');
  return h('div', { class: 'card food-hero' },
    h('div', { class: 'food-hero__row' },
      bigRing({ share: goal.kcal ? sum.kcal / goal.kcal : null, value: fmtInt(sum.kcal), unit: t('unit.kcal'), label }),
      h('div', { class: 'food-hero__side' },
        h('button', { class: 'food-hero__goal', type: 'button', dataset: { fk: 'food-goal' }, onClick: () => openGoal(view) },
          h('b', null, leftText),
          h('span', null, goal.kcal !== null ? t('food.goal.line', { kcal: kcalText(goal.kcal) })
            : t(goal.minor ? 'food.goal.young.why' : goal.off ? 'food.goal.off.tap' : goal.missing.includes('born') ? 'food.goal.why' : 'food.goal.why.height'), icon('chevron-right')),
          goal.workouts > 0 && h('span', { class: 'food-hero__work' }, t('food.goal.with', { n: fmtInt(goal.workouts) }))),
        h('button', { class: 'food-hero__macros', type: 'button', dataset: { fk: 'food-day' }, 'aria-label': t('food.day.open'),
          onClick: () => openDaySheet(ctx, { day, goal, macros }) },
        ['protein', 'carbs', 'fat'].map((k) => macroBar(k, sum[k], macros?.[k] ?? null))))),
    h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'food-add' }, onClick: () => openAddSheet(ctx, { day }) },
      icon('plus'), h('span', null, day === dayKey(now) ? t('food.add') : t('food.addOn', { day: dayName(day, now) }))));
}

/** One meal: its name and sum (a tap: its nutrients), "+", its foods, or the way to copy the last one. */
function mealCard(view, { meal, day, list, now }) {
  const { ctx } = view;
  const name = mealName(meal);
  const add = h('button', { class: 'food-plus', type: 'button', dataset: { fk: `add-${meal}` }, 'aria-label': t('food.addTo', { meal: name }),
    onClick: () => openAddSheet(ctx, { day, meal }) }, icon('plus'));
  const head = (inner) => h('div', { class: 'food-meal__head' }, inner, add);
  if (!list.length) {
    const before = lastMeal(ctx.health.food.entries(), { day, meal });
    return h('section', { class: 'card food-meal', 'aria-label': name }, head(h('h3', { class: 'food-meal__name' }, name)),
      before && h('button', { class: 'food-again', type: 'button', dataset: { fk: `copy-${meal}` }, onClick: () => copyMeal(ctx, before.list, { day }) },
        icon('copy'), h('span', null, t('food.again', { day: dayName(before.key, now), kcal: kcalText(sumFood(before.list).kcal) }),
          h('small', null, before.list.map((e) => e.name).join(', ')))));
  }
  return h('section', { class: 'card food-meal', 'aria-label': name },
    head(h('button', { class: 'food-meal__open', type: 'button', dataset: { fk: `meal-${meal}` }, onClick: () => openMealSheet(ctx, { day, meal }) },
      h('h3', { class: 'food-meal__name' }, name), h('span', { class: 'u-num' }, kcalText(sumFood(list).kcal)), icon('chevron-right'))),
    h('div', { class: 'food-meal__list' }, list.map((e) => logRow({ title: e.name, sub: entryAmount(e) || null, at: null,
      value: kcalText(e.n.kcal), fk: `food-${e.id}`, onClick: () => openEntry(ctx, e) }))));
}

/** The last 7 days against the goal, the 30-day average and the weight. */
function backCard(view, { day, now }) {
  const { ctx } = view;
  const entries = ctx.health.food.entries();
  const today = dayKey(now);
  const days = foodDays(entries, lastDays(now, 7)).map(({ key, sum }) => {
    const goal = goalOf(view, key, now).kcal;
    return { key, value: sum?.kcal ?? null, text: sum ? kcalText(sum.kcal) : t('food.back.nothing'),
      met: Boolean(sum && goal && Math.abs(sum.kcal - goal) <= goal * NEAR) };
  });
  const average = averageKcal(entries, today);
  const base = goalOf(view, today, now).base;
  return section(t('food.back'), h('div', { class: 'card food-back' },
    dayBars({ days, goal: base, selected: day, label: t('food.back.label'), onPick: (key) => {
      view.state.day = key === today ? null : key;
      view.refresh();
      view.page.scrollTop = 0;
    } }),
    base !== null && h('p', { class: 'field__hint' }, t('food.back.hint')),
    average && h('p', { class: 'food-back__avg' }, t('food.back.average', { kcal: kcalText(average.kcal), n: average.days })),
    h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'food-weight' }, onClick: () => ctx.router.go('#/weight') },
      icon('weight'), t('food.back.weight'))));
}

export default trackerView({
  id: 'food',
  group: 'eat',
  title: () => t('today.feat.food'),
  events: ['food', 'myfoods', 'weights'],
  cls: 'food fam-food',
  clockMs: 60_000,
  actions: (view) => [headButton('target', t('food.goal'), () => openGoal(view), 'food-target')],
  draw(view) {
    const now = Date.now();
    const today = dayKey(now);
    // the page stays on the day picked; on "today" it follows midnight
    const day = view.state.day && view.state.day < today ? view.state.day : today;
    const list = ofDay(view.ctx.health.food.entries(), day);
    const goal = goalOf(view, day, now);
    return [
      dayNav({ day, now, onPick: (key) => {
        view.state.day = key === today ? null : key;
        view.refresh();
      } }),
      hero(view, { day, list, goal, now }),
      MEALS.map((meal) => mealCard(view, { meal, day, now, list: list.filter((e) => e.meal === meal) })),
      backCard(view, { day, now }),
      note(t('food.sources')),
      note(t('food.doctor')),
    ];
  },
  opened(view) {
    for (const type of ['ride-saved', 'ride-deleted', 'ride-updated']) view.offs.push(view.ctx.events.on(type, () => loadRecords(view)));
    loadRecords(view);
    if (view.query.add) openAddSheet(view.ctx, { meal: MEALS.includes(view.query.meal) ? view.query.meal : null, scanNow: view.query.scan === '1' });
    else if (view.query.open === 'settings') openGoal(view);
  },
});
