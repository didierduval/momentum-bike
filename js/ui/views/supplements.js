// Vitamins and supplements (#/supplements, 4.0, docs/health/supplements.md): the day's doses by the part of the day, each
// with a big check (Undo), "Take all" where a part has several, a dose's menu on its name; packs that run low; how regular
// over 7 or 30 days; the rider's list (put aside: kept below); what the list adds up to against EFSA's upper levels; 4.9
// blood results (js/ui/labs-sheets.js). Rules: js/core/supplements.js, js/core/nutrients.js; sheets: js/ui/supplements-sheets.js.

import { h, icon } from '../dom.js';
import { t } from '../strings.js';
import { dayKey, lastDays } from '../../core/day.js';
import { fmtClock, fmtPct } from '../../core/format.js';
import { isMinor } from '../../core/health-age.js';
import { aboveUpper, byPart, countDay, dosesOn, lowStock, regularity, stockDays, stockLeft } from '../../core/supplements.js';
import { segControl } from '../controls.js';
import { labsSection } from '../labs-sheets.js';
import { headButton } from '../page-head.js';
import { aboveText, efsaLinks, openDoseSheet, openPackSheet, openSupplementReminders, openSupplementSheet, openSupplementsSettings,
  suppRemindText } from '../supplements-sheets.js';
import { answerDose, doseText, packText, planText, takeAll } from '../supplements-words.js';
import { timeText } from '../tracker-reminders.js';
import { bigRing, dayBars, dayNav, note, removeWithUndo, section } from '../tracker-parts.js';
import { trackerView } from '../tracker-view.js';

const dayOf = (view) => view.state.day ?? dayKey(Date.now());
const pick = (view, key) => {
  view.state.day = key === dayKey(Date.now()) ? null : key;   // null: today, also after midnight
  view.refresh();
};

/** The first page: what it is for, and Add. */
const empty = (ctx) => h('section', { class: 'card fam-supplements supp-empty' }, h('span', { class: 'supp-empty__ic', 'aria-hidden': 'true' }, icon('pill')),
  h('p', null, t('supp.empty')), h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'supp-first' },
    onClick: () => openSupplementSheet(ctx) }, icon('plus'), t('supp.form.add')));

/** The day at a glance: a small ring and one line, so the doses stay in reach. */
function hero(m) {
  const c = countDay(m.due);
  const open = m.day === m.today ? 'supp.day.open' : 'supp.day.notLogged';
  const done = c.due > 0 && c.open === 0;
  const line = !c.due ? t('supp.day.none') : done ? t(c.taken === c.due ? 'today.supp.done' : 'supp.day.done') : t(open, { n: c.open });
  return h('section', { class: ['card fam-supplements trk-hero supp-hero', done && 'is-done'] },
    c.due > 0 && bigRing({ share: (c.due - c.open) / c.due, value: `${c.taken}/${c.due}`, label: t('supp.day.say', { taken: c.taken, due: c.due }) }),
    h('div', { class: 'supp-hero__text' }, h('p', { class: 'supp-hero__line' }, done && icon('check'), h('span', null, line)),
      c.skipped > 0 && h('p', { class: 'supp-hero__sub' }, t('supp.day.skipped', { n: c.skipped }))));
}

function doseRow(ctx, d, { day, tap }) {
  const { sup, time, dose } = d;
  const state = !dose ? '' : dose.skipped ? t('supp.skipped') : t('supp.takenAt', { time: fmtClock(dose.at) });
  const sub = [state, doseText(sup), !state && time && timeText(time), !state && sup.food && t(`supp.food.${sup.food}`)].filter(Boolean).join(' · ');
  const on = Boolean(dose && !dose.skipped);
  const fk = `${sup.id}-${time}`;
  return h('div', { class: ['supp-dose-row', on && 'is-taken', dose?.skipped && 'is-skipped'] },
    h('button', { class: 'supp-dose-row__main', type: 'button', dataset: { fk: `menu-${fk}` }, 'aria-haspopup': 'dialog', onClick: tap(() => openDoseSheet(ctx, d, day)) },
      h('span', { class: 'list-row__title' }, sup.name), sub && h('span', { class: 'list-row__sub' }, sub)),
    h('button', { class: 'supp-check', type: 'button', 'aria-pressed': String(on), 'aria-label': t('today.supp.take', { name: sup.name }), dataset: { fk: `take-${fk}` },
      onClick: tap(() => (on ? removeWithUndo(ctx, ctx.health.doses, dose.id, t('supp.toast.reset', { name: sup.name })) : answerDose(ctx, d, day))) }, icon('check')));
}

const parts = (ctx, m) => byPart(m.due).map(({ part, doses }) => {
  const open = doses.filter((d) => !d.dose);
  return section(t(`supp.part.${part}`), h('div', { class: 'list fam-supplements' }, doses.map((d) => doseRow(ctx, d, m))),
    { action: open.length > 1 && h('button', { class: 'btn btn--sm btn--ghost supp-all', type: 'button', dataset: { fk: `all-${part}` },
      'aria-label': `${t('supp.takeAll')}: ${t(`supp.part.${part}`)}`, onClick: m.tap(() => takeAll(ctx, open, m.day)) }, icon('check'), t('supp.takeAll')) });
});

const low = (ctx, m) => (ctx.settings.health.supplements.lowStock ? lowStock(m.list, m.doses, m.today, ctx.settings.health.supplements.lowDays) : [])
  .map((x) => h('div', { class: 'card supp-low' }, h('div', { class: 'supp-low__text' }, h('b', null, t('supp.pack.low', { name: x.sup.name })),
    h('span', null, packText(x.left, x.days))), h('button', { class: 'btn btn--sm', type: 'button', dataset: { fk: `pack-${x.sup.id}` },
    'aria-label': `${t('supp.pack.new')}: ${x.sup.name}`, onClick: () => openPackSheet(ctx, x.sup) }, icon('plus'), t('supp.pack.new'))));

function regular(view, m) {
  const n = view.state.range ?? 7;
  const r = regularity(m.list, m.doses, lastDays(m.now, n), m.today);
  const range = segControl({ label: t('supp.regular'), value: n, options: [7, 30].map((x) => ({ value: x, label: t('unit.days', { n: x }) })),
    onPick: (v) => { view.state.range = v; view.refresh(); } });
  [...range.el.children].forEach((b, i) => { b.dataset.fk = `range-${i}`; });
  const of = (x) => t('supp.ofDue', { taken: x.taken, due: x.due });
  const dayText = (key) => {   // what was due that day in all, also what today still holds
    const c = countDay(dosesOn(m.list, m.doses, key));
    return c.due ? of(c) : t('supp.day.none');
  };
  return section(t('supp.regular'), h('div', { class: 'card fam-supplements supp-regular' }, range.el,
    dayBars({ days: r.days.map((d) => ({ key: d.key, value: d.due ? d.taken / d.due : null, met: d.due > 0 && d.taken === d.due,
      text: dayText(d.key) })), selected: m.day, onPick: (key) => pick(view, key), label: t('supp.regular') }),
    r.bySup.length ? h('ul', { class: 'supp-reg' }, r.bySup.map((x) => h('li', null, h('span', null, x.sup.name),
      h('span', { class: 'u-num' }, `${of(x)} · ${fmtPct(x.taken / x.due)}`)))) : note(t('supp.regular.none'))));
}

function rows(ctx, m, list) {
  return h('div', { class: 'list' }, list.map((sup) => {
    const left = stockLeft(sup, m.doses);
    return h('button', { class: 'list-row', type: 'button', dataset: { fk: `supp-${sup.id}` }, onClick: () => openSupplementSheet(ctx, { sup }) },
      icon('pill', 'list-row__ic'), h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, sup.name),
        h('span', { class: 'list-row__sub' }, [doseText(sup), planText(sup)].filter(Boolean).join(' · ')),
        left !== null && h('span', { class: 'list-row__sub' }, packText(left, stockDays(sup, m.doses, m.today)))),
      icon('chevron-right', 'list-row__chev'));
  }));
}

function info(ctx, m) {
  const minor = isMinor(ctx.settings, m.now);
  return section(t('supp.info'), h('div', { class: 'card supp-info' },
    minor ? h('p', null, t('supp.young')) : [h('p', null, t('supp.info.efsa')), efsaLinks()], h('p', null, t('supp.info.ask'))));
}

/** Blood results (4.9): nothing under 18. */
const labs = (view) => labsSection(view.ctx, { all: view.state.allLabs === true, onAll: () => {
  view.state.allLabs = true;
  view.refresh();
} });

const settingRow = (ic, title, sub, fk, onClick) => h('button', { class: 'list-row', type: 'button', dataset: { fk }, onClick }, icon(ic, 'list-row__ic'),
  h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title), h('span', { class: 'list-row__sub' }, sub)), icon('chevron-right', 'list-row__chev'));

export default trackerView({
  id: 'supplements',
  group: 'eat',
  title: () => t('today.feat.supplements'),
  events: ['supplements', 'doses', 'labs', 'ai', 'reminders'],
  cls: 'supplements fam-supplements',
  clockMs: 60_000,   // a new day
  actions: (view) => [headButton('plus', t('supp.form.add'), () => openSupplementSheet(view.ctx), 'supp-add')],
  draw(view) {
    const { ctx } = view;
    const now = Date.now();
    const day = dayOf(view);
    const list = ctx.health.supplements.entries();
    const doses = ctx.health.doses.entries();
    // 4.16.1: tapped after midnight on a day drawn before it as today: the new day shows, nothing is written to the old one
    const tap = (fn) => () => (day === dayOf(view) ? fn() : view.refresh());
    const m = { now, today: dayKey(now), day, tap, list, doses, due: dosesOn(list, doses, day) };
    const lock = (ctx.health.supplements.get().readOnly || ctx.health.doses.get().readOnly) && note(t('trk.readonly'));
    if (!list.length) return [lock, empty(ctx), labs(view), info(ctx, m)];
    const on = list.filter((s) => !s.off);
    const off = list.filter((s) => s.off);
    return [
      lock,
      dayNav({ day, now, onPick: (key) => pick(view, key) }),
      // 4.13 (D77): the day's own cards together, the left column on a tablet; on a phone the wrapper draws nothing
      h('div', { class: 'supp-today' }, hero(m), parts(ctx, m), low(ctx, m)),
      aboveUpper(list, m.today, { minor: isMinor(ctx.settings, now) }).map((x) => h('div', { class: 'card' }, note(aboveText(x)))),
      section(t('supp.list'), on.length ? rows(ctx, m, on) : h('div', { class: 'card' }, note(t('supp.list.none'))),
        { action: h('button', { class: 'btn btn--sm btn--ghost supp-all', type: 'button', dataset: { fk: 'supp-add2' }, onClick: () => openSupplementSheet(ctx) },
          icon('plus'), t('supp.add')) }),
      off.length > 0 && section(t('supp.aside'), rows(ctx, m, off)),
      regular(view, m),
      h('div', { class: 'list' }, settingRow('clock', t('supp.remind.title'), suppRemindText(ctx), 'supp-remind', () => openSupplementReminders(ctx)),
        settingRow('settings', t('supp.set.title'), t('supp.set.sub'), 'supp-settings', () => openSupplementsSettings(ctx))),
      labs(view),
      info(ctx, m),
    ];
  },
  opened(view) {
    if (view.query.add) openSupplementSheet(view.ctx);
    else if (view.query.open === 'settings') openSupplementsSettings(view.ctx);
    else if (view.query.open === 'reminders') openSupplementReminders(view.ctx);
    else if (view.query.open === 'labs') view.page.querySelector('[data-fk="lab-add"], [data-fk="lab-born"]')?.closest('section')?.scrollIntoView({ block: 'start' });
  },
});
