// Water (#/water, 4.0, docs/health/water.md): the day (a switcher, the ring, one-tap amounts), where the goal comes from and
// what the day's workouts add, the day's log (a tap changes an entry), the last 7 or 30 days with the average and the
// streak, what the numbers mean with their sources, and the settings. Rules: js/core/water.js; sheets: js/ui/water-sheets.js.

import { h, icon } from '../dom.js';
import { t } from '../strings.js';
import { dayKey, lastDays, momentOn, ofDay } from '../../core/day.js';
import { A_LOT, WATER_PER_KG, averageMl, goalParts, goalReached, tooMuch, totalMl, waterDays, waterGoal, waterStreak, workoutSecByDay }
  from '../../core/water.js';
import { segControl } from '../controls.js';
import { headButton } from '../page-head.js';
import { bigRing, dayBars, dayNav, logRow, note, quickButton, quickRow, section } from '../tracker-parts.js';
import { trackerView } from '../tracker-view.js';
import { openDrinkSheet, openWaterReminders, openWaterSettings, remindText } from '../water-sheets.js';
import { fluidNum, fluidText, fluidUnit, leftText, litresText, logDrink, quickAmounts } from '../water-words.js';
import { massText } from '../weight-sheets.js';

/** Where the goal's numbers come from. */
const SOURCE = 'https://doi.org/10.2903/j.efsa.2010.1459';

const dayOf = (view) => view.state.day ?? dayKey(Date.now());
const pick = (view, key) => {
  view.state.day = key === dayKey(Date.now()) ? null : key;   // null: today, also after midnight
  view.refresh();
};

/** The rides and workouts (what they add to a goal): read once, then again when one is saved or deleted. */
async function loadWorkouts(view) {
  try {
    const list = await view.ctx.db?.rides?.list?.();
    if (!view.alive) return;
    view.state.sec = workoutSecByDay(list);
    view.refresh();
  } catch (err) {
    console.warn('[water] records', err);
  }
}

const addDrink = (view) => openDrinkSheet(view.ctx, { at: momentOn(dayOf(view), Date.now()) });

function hero(view, m) {
  const { ctx, units, parts, ml, now, day } = m;
  const today = day === dayKey(now);
  const met = goalReached(ml, parts.total);
  const much = today ? tooMuch(m.entries, { minor: parts.minor }) : null;
  // past "that is a lot" the page names nothing more to drink, whatever the rider's own goal
  const line = met ? t('water.reached') : today && much !== 'day' ? t('water.left', { amount: leftText(ml, parts.total, units) }) : null;
  const quick = quickAmounts(ctx.settings).map((x, i) => quickButton({ label: fluidText(x, units), fk: `quick-${i}`,
    said: t('water.quick.say', { amount: fluidText(x, units) }), onClick: () => logDrink(ctx, { ml: x, at: momentOn(dayOf(view), Date.now()) }) }));   // 4.16.1: the day at the tap
  return h('section', { class: 'card fam-water trk-hero water-hero', 'aria-label': t('today.feat.water') },
    bigRing({ share: ml / parts.total, value: fluidNum(ml, units), unit: fluidUnit(units), line: t('today.of', { goal: fluidText(parts.total, units) }),
      label: `${fluidText(ml, units)} ${t('today.of', { goal: fluidText(parts.total, units) })}` }),
    line && h('p', { class: ['water-line', met && 'is-met'] }, met && icon('check'), h('span', null, line)),
    parts.extra > 0 && h('p', { class: 'water-extra' }, icon('activity'),
      h('span', null, t('water.extra', { amount: fluidText(parts.extra, units), min: parts.minutes }))),
    quickRow([...quick, quickButton({ label: t('water.other'), ic: 'edit', said: t('water.sheet.add'), fk: 'quick-other', onClick: () => addDrink(view) })],
      t('water.sheet.quick')),
    much && note(t(`water.much.${much}`, { day: litresText(parts.minor ? A_LOT.minor : A_LOT.adult, units), hour: litresText(A_LOT.hour, units) })));
}

function log(view, m) {
  const rows = [...m.entries].reverse().map((e) => logRow({ ic: 'drop', title: t(`water.drink.${e.drink}`), value: fluidText(e.ml, m.units),
    at: e.at, fk: `drink-${e.id}`, onClick: () => openDrinkSheet(view.ctx, { entry: e }) }));
  return section(t('water.log'), rows.length ? h('div', { class: 'list' }, rows) : h('div', { class: 'card' }, note(t('water.log.none'))));
}

function days(view, m) {
  const n = view.state.range ?? 7;
  const list = waterDays(m.all, lastDays(m.now, n), m.goalOf);
  const avg = averageMl(list);
  const streak = waterStreak(m.all, dayKey(m.now), m.goalOf);
  const range = segControl({ label: t('water.days'), value: n, options: [7, 30].map((x) => ({ value: x, label: t('unit.days', { n: x }) })),
    onPick: (v) => { view.state.range = v; view.refresh(); } });
  [...range.el.children].forEach((b, i) => { b.dataset.fk = `range-${i}`; });
  const fact = (value, label) => h('div', { class: 'stat' }, h('div', { class: 'stat__val' }, value), h('div', { class: 'stat__label' }, label));
  return section(t('water.days'), h('div', { class: 'card fam-water water-days' }, range.el,
    dayBars({ days: list.map((d) => ({ key: d.key, value: d.ml, met: d.met, text: t('water.day.say', { amount: fluidText(d.ml, m.units),
      goal: fluidText(d.goal, m.units) }) })), goal: m.goalBase, selected: m.day, onPick: (key) => pick(view, key), label: t('water.days') }),
    h('div', { class: 'water-facts' }, fact(litresText(avg, m.units), t('water.avg')), fact(t('unit.days', { n: streak }), t('water.streak')),
      fact(`${list.filter((d) => d.met).length}/${n}`, t('water.met')))));
}

function meaning(m) {
  const { parts, units, ctx } = m;
  const key = { own: 'water.goal.own', age: 'water.goal.age', weight: 'water.goal.weight' }[parts.from];
  return section(t('water.goal.title'), h('div', { class: 'card water-notes' },
    h('p', null, t(key, { goal: litresText(parts.base, units), weight: massText(parts.kg, ctx.settings.units, 0), perKg: fluidText(WATER_PER_KG, 'metric'),
      age: parts.age })),
    parts.from !== 'own' && h('p', null, t(parts.minor ? 'water.goal.efsaYoung' : 'water.goal.efsa', { women: litresText(2000, units),
      men: litresText(2500, units) })),
    h('p', null, t('water.goal.all')),
    h('p', null, t('water.goal.health')),
    h('a', { class: 'water-src', href: SOURCE, target: '_blank', rel: 'noopener', dataset: { fk: 'water-src' } }, icon('external'), t('water.goal.source'))));
}

const row = (ic, title, sub, fk, onClick) => h('button', { class: 'list-row', type: 'button', dataset: { fk }, onClick }, icon(ic, 'list-row__ic'),
  h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title), h('span', { class: 'list-row__sub' }, sub)),
  icon('chevron-right', 'list-row__chev'));

const openSettings = (view) => openWaterSettings(view.ctx, { sec: view.state.sec?.get(dayKey(Date.now())) ?? 0 });

export default trackerView({
  id: 'water',
  group: 'eat',
  title: () => t('today.feat.water'),
  events: ['water'],
  cls: 'water fam-water',
  clockMs: 60_000,   // a new day
  actions: (view) => [headButton('plus', t('water.sheet.add'), () => addDrink(view), 'water-add')],
  draw(view) {
    const { ctx } = view;
    const now = Date.now();
    const day = dayOf(view);
    const all = ctx.health.water.entries();
    const entries = ofDay(all, day);
    const goalOf = (key) => waterGoal(ctx.settings, { now, sec: view.state.sec?.get(key) ?? 0 });
    const parts = goalParts(ctx.settings, { now, sec: view.state.sec?.get(day) ?? 0 });
    const m = { ctx, now, day, all, entries, units: ctx.settings.units, parts, ml: totalMl(entries), goalOf, goalBase: parts.base };
    return [
      ctx.health.water.get().readOnly && note(t('trk.readonly')),
      dayNav({ day, now, onPick: (key) => pick(view, key) }),
      hero(view, m), log(view, m), days(view, m),
      h('div', { class: 'list' },
        row('target', t('water.set.title'), t(parts.from === 'own' ? 'water.set.rowOwn' : 'water.set.rowAuto', { amount: litresText(parts.base, m.units) }),
          'water-settings', () => openSettings(view)),
        row('clock', t('water.remind.title'), remindText(ctx.settings.health.water.remind), 'water-remind', () => openWaterReminders(ctx))),
      meaning(m),
    ];
  },
  opened(view) {
    for (const type of ['ride-saved', 'ride-deleted', 'ride-updated']) view.offs.push(view.ctx.events.on(type, () => loadWorkouts(view)));
    loadWorkouts(view);
    if (view.query.add) addDrink(view);
    else if (view.query.open === 'settings') openSettings(view);
    else if (view.query.open === 'reminders') openWaterReminders(view.ctx);
  },
});
