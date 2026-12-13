// Height (#/height, 4.0; docs/health/height.md): how the family grows. Chips switch between the rider and the people they
// added; then the latest height with its change and its speed, where it stands among 100 of the same age, the growth chart
// (js/ui/height-chart.js), the years one by one, every height (a tap changes it), and — for someone still growing — the
// rider's BMI for their age and the estimate from the parents' heights, off until asked. An adult gets a simple list.
// ?add=1 opens the add sheet, ?open=person the person's, ?open=reminder the reminder's. Maths: js/core/height.js.

import { h, icon } from '../dom.js';
import { t } from '../strings.js';
import { decimal, fmtClock, fmtDate, fmtDayLabel } from '../../core/format.js';
import { ageMonths, ageParts, bmiRank, growthNote, growthSpeed, heightRank, heightsOf, isFollowed, isGrowing, parentEstimate, sinceLast,
  yearChange, yearRows } from '../../core/height.js';
import { latestWeighIn } from '../../core/weight.js';
import { trackerView } from '../tracker-view.js';
import { headButton } from '../page-head.js';
import { note, section } from '../tracker-parts.js';
import { segControl } from '../controls.js';
import { chartWindow, heightChart } from '../height-chart.js';
import { ageText, changeText, everyone, heightRemindText, heightText, nameOf, openHeightReminder, openHeightSheet, openParentsSheet,
  openPersonSheet, showPerson, shownPerson, sinceText, unitsOf } from '../height-sheets.js';
import { lenText, massText } from '../weight-sheets.js';

/** The list of heights shows this many until "Show all". */
const LIST_SHOWN = 5;
/** The table of years shows this many until "Show all". */
const YEARS_SHOWN = 6;
const memory = { range: 'recent' };   // the chart's range, kept while the app runs

const button = (label, fk, onClick, { ic = 'plus', cls = 'btn--primary' } = {}) => h('button', { class: ['btn', cls], type: 'button',
  dataset: { fk }, onClick }, icon(ic), label);

/** One row that opens something. */
const navRow = ({ ic, title, sub = null, value = null, fk, onClick }) => h('button', { class: 'list-row', type: 'button', dataset: { fk }, onClick },
  icon(ic, 'list-row__ic'),
  h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title), sub && h('span', { class: 'list-row__sub' }, sub)),
  value && h('span', { class: 'list-row__value' }, value), icon('chevron-right', 'list-row__chev'));

/** Who is shown: a chip each, and one to add a person. */
function whoRow(ctx, person, now) {
  return h('div', { class: 'chips hgt-who', role: 'group', 'aria-label': t('height.who') },
    everyone(ctx, now).map((p) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(p.id === person.id),
      dataset: { fk: `who-${p.id}` }, onClick: () => { if (p.id !== person.id) showPerson(ctx, p.id); } }, nameOf(p))),
    h('button', { class: 'chip', type: 'button', dataset: { fk: 'who-add' }, onClick: () => openPersonSheet(ctx) },
      icon('plus'), t('height.who.new')));
}

/** "About 62 of 100 boys of this age are shorter." @param {object} person @param {number} n */
const rankText = (person, n) => t(`height.rank.${person.sex}`, { n });

/** The big card: the latest height, when and how old, the changes, the speed, where it stands, the calm doctor line. */
function heroCard(m) {
  const { ctx, person, list, units, now, growing } = m;
  const last = list.at(-1);
  const add = button(t('today.height.add'), 'height-now', () => openHeightSheet(ctx, { who: person.id }));
  if (!last) {
    const family = person.me && growing !== true && !ctx.health.people.entries().length;
    return h('section', { class: 'card hgt-hero' },
      h('p', { class: 'hgt-hero__lead' }, t(family ? 'height.empty.family' : person.me ? 'height.empty.me' : 'height.empty.person',
        { name: person.name ?? '' })),
      family ? h('div', { class: 'hgt-hero__act' },
        button(t('height.person.add'), 'height-family', () => openPersonSheet(ctx)),
        button(t('height.empty.own'), 'height-now', () => openHeightSheet(ctx, { who: person.id }), { cls: 'btn--ghost' }))
        : h('div', { class: 'hgt-hero__act' }, add));
  }
  const age = growing ? ageText(ageParts(person.birthDate, last.at)) : '';
  const since = sinceLast(list);
  const year = yearChange(list);
  const speed = growing && !year ? growthSpeed(list) : null;   // a change over a year is the speed already
  const first = !growing && list.length > 2 ? list[0] : null;
  const rank = heightRank(person, last);
  const doctor = growthNote(person, list);
  const facts = [
    since && !(year && year.from === since.from) && sinceText(since.cm, since.from, units, now),
    year && t('height.inYear', { change: changeText(year.cm, units) }),
    speed && t('height.speed', { v: changeText(speed.perYear, units).replace(/^\+/, '') }),
    first && sinceText(last.cm - first.cm, first, units, now),
  ].filter(Boolean);
  return h('section', { class: 'card hgt-hero', 'aria-label': t('height.latest') },
    h('p', { class: 'hgt-hero__num u-num' }, heightText(last.cm, units)),
    h('p', { class: 'hgt-hero__when' }, [fmtDayLabel(last.at, now), age].filter(Boolean).join(' · ')),
    facts.length > 0 && h('ul', { class: 'hgt-facts' }, facts.map((f) => h('li', null, f))),
    rank && h('p', { class: 'hgt-hero__rank' }, rankText(person, rank.n)),
    doctor && note(doctor.kind === 'far' ? t('height.doctor.far') : t('height.doctor.cross', { date: fmtDate(doctor.from.at) })),
    h('div', { class: 'hgt-hero__act' }, add));
}

/** The growth chart with its range, the height picked in words, and what the lines say. */
function chartCard(view, m) {
  const { person, list, units } = m;
  const all = list.map((e) => ({ id: e.id, at: e.at, cm: e.cm, months: ageMonths(person.birthDate, e.at) }))
    .filter((p) => p.months !== null && p.months >= 24 && p.months <= 240);
  if (!person.sex || !all.length) return null;
  const canvas = h('canvas', { class: 'chart__canvas', 'aria-hidden': 'true' });
  const says = h('p', { class: 'hgt-read__text', 'aria-live': 'polite' });
  const step = (n, ic, label) => h('button', { class: 'icon-btn', type: 'button', 'aria-label': t(label), dataset: { fk: label },
    onClick: () => pick(points()[index() + n]?.id) }, icon(ic));
  const before = step(-1, 'chevron-left', 'height.chart.before');
  const after = step(1, 'chevron-right', 'height.chart.after');
  const span = () => chartWindow(all.map((p) => p.months), memory.range);
  const points = () => {
    const { from, to } = span();
    return all.filter((p) => p.months >= from && p.months <= to);
  };
  const index = () => {
    const i = points().findIndex((p) => p.id === view.state.picked);
    return i < 0 ? points().length - 1 : i;
  };
  const input = () => ({ sex: person.sex, points: points(), ...span(), units, selected: points()[index()].id, onPick: pick,
    aria: t('height.chart.aria', { n: all.length, from: heightText(all[0].cm, units), to: heightText(all.at(-1).cm, units) }) });
  const say = () => {
    const i = index();
    const p = points()[i];
    const r = heightRank(person, p);
    says.replaceChildren(h('b', null, heightText(p.cm, units)), ` · ${fmtDate(p.at)}`,
      h('span', { class: 'hgt-read__age' }, ageText(ageParts(person.birthDate, p.at))),
      r ? h('span', { class: 'hgt-read__rank' }, rankText(person, r.n)) : '');
    before.disabled = i <= 0;
    after.disabled = i >= points().length - 1;
  };
  function pick(id) {
    if (!id) return;
    view.state.picked = id;
    view.chart?.update(input());
    say();
  }
  const figure = h('figure', { class: 'chart', dataset: { chart: 'height' } }, canvas);
  const seg = segControl({ label: t('height.chart.range'), value: memory.range, onPick: (v) => {
    memory.range = v;
    view.chart?.update(input());
    say();
  }, options: [{ value: 'recent', label: t('height.chart.recent') }, { value: 'all', label: t('height.chart.all') }] });
  view.chart = heightChart(canvas, input());
  say();
  return h('section', { class: 'card hgt-chart', 'aria-labelledby': 'hgt-chart-title' },
    h('header', { class: 'card__head' }, h('h2', { class: 'card__title', id: 'hgt-chart-title' }, t('height.chart.title'))),
    seg.el, figure, h('div', { class: 'hgt-read' }, before, says, after),
    h('p', { class: 'field__hint' }, t(`height.chart.lines.${person.sex}`)));
}

/** What is missing for the curves: the date of birth, boy or girl — or the second birthday. */
function missingCard({ ctx, person, list, now, growing }) {
  if (person.birthDate && person.sex) {
    const m = ageMonths(person.birthDate, now);
    return m !== null && m < 24 && list.length > 0 ? note(t('height.chart.small')) : null;
  }
  if (growing === false || (person.me && growing === null)) return null;
  return h('section', { class: 'card' }, h('p', { class: 'hgt-hero__lead' }, t(person.me ? 'height.need.me' : 'height.need.person')),
    h('div', { class: 'hgt-hero__act' }, button(t('height.need.add'), 'height-need', () => openPersonSheet(ctx, { person }), { ic: 'edit', cls: 'btn--ghost' })));
}

/** "Show all 16" under a list cut short. @param {string} key what view.state remembers */
const showAll = (view, key, n, shown) => n > shown && h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: `show-${key}` },
  onClick: () => {
    view.state[key] = true;
    view.refresh();
  } }, t('height.list.all', { n }));

/** The years one by one: the age, the last height at that age, the change from the row under it. */
function yearsTable(view, { person, list, units, growing }) {
  if (growing === false) return null;   // an adult's height hardly moves: the list says it all
  const all = yearRows(person, list);
  if (all.length < 2) return null;
  const rows = view.state.years ? all : all.slice(0, YEARS_SHOWN);
  return section(t('height.years.title'), [h('div', { class: 'list hgt-years' }, h('table', null,
    h('thead', null, h('tr', null, ['age', 'height', 'change'].map((k) => h('th', { scope: 'col' }, t(`height.years.${k}`))))),
    h('tbody', null, rows.map((r) => h('tr', null, h('th', { scope: 'row' }, r.age > 0 ? t('height.age.y', { n: r.age }) : t('height.age.under1')),
      h('td', null, heightText(r.entry.cm, units)),
      h('td', null, r.change === null ? '' : changeText(r.change, units),
        r.years > 1 && h('span', { class: 'hgt-years__span' }, t('height.years.over', { n: r.years })))))))),
  showAll(view, 'years', all.length, rows.length)], { id: 'hgt-years-title' });
}

/** Every height, newest first; a tap changes it. */
function listSection(view, { ctx, person, list, units, now }) {
  if (!list.length) return null;
  const rows = list.map((e, i) => ({ e, change: i ? e.cm - list[i - 1].cm : null })).reverse();
  const shown = view.state.all ? rows : rows.slice(0, LIST_SHOWN);
  return section(t('height.list.title'), [h('div', { class: 'list' }, shown.map(({ e, change }) => h('button', { class: 'list-row', type: 'button',
    dataset: { fk: `height-${e.id}` }, onClick: () => openHeightSheet(ctx, { entry: e, who: person.id }) },
  h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, heightText(e.cm, units)),
    h('span', { class: 'list-row__sub' }, `${fmtDayLabel(e.at, now)}, ${fmtClock(e.at)}`)),
  change !== null && h('span', { class: 'list-row__value u-num' }, changeText(change, units)),
  icon('chevron-right', 'list-row__chev')))),
  showAll(view, 'all', rows.length, shown.length)], { id: 'hgt-list-title' });
}

/** The rider's BMI among 100 of their age: information, no class; the calm line outside the curves. */
function bmiCard({ ctx, person, list, units, growing }) {
  if (!person.me || growing !== true) return null;
  const w = latestWeighIn(ctx.weights?.get?.());
  const r = bmiRank(person, w, list.at(-1) ?? null);
  if (!r) return null;
  return section(t('height.bmi.title'), h('div', { class: 'card hgt-text' },
    h('p', null, h('b', null, `${t('wgt.bmi.short')} ${decimal(r.bmi.toFixed(1))}`), ` · ${massText(w.kg, units)}`),
    h('p', null, t(`height.bmi.rank.${person.sex}`, { n: r.n })),
    note(t(r.edge ? 'height.bmi.doctor' : 'height.bmi.note'))), { id: 'hgt-bmi-title' });
}

/** The rows at the end: the estimate from the parents' heights, the reminder, the person. */
function moreRows({ ctx, person, list, units, growing, now }) {
  const est = growing === false ? null : parentEstimate(person);
  return [
    est && section(t('height.parents.title'), h('div', { class: 'card hgt-text' },
      h('p', null, h('b', null, t('height.parents.range', { lo: heightText(est.lo, units), hi: heightText(est.hi, units) }))),
      note(t('height.parents.note'))), { id: 'hgt-parents-title' }),
    h('div', { class: 'list' }, [
      growing === true && person.sex && navRow({ ic: 'sparkle', title: t(est ? 'height.parents.edit' : 'height.parents.title'),
        sub: est ? null : t('height.parents.sub'), fk: 'height-parents', onClick: () => openParentsSheet(ctx, person) }),
      isFollowed(person, list, now) && navRow({ ic: 'calendar', title: t('height.remind.title'), sub: heightRemindText(ctx, now), fk: 'height-remind',
        onClick: () => openHeightReminder(ctx, { last: list.at(-1) ?? null }) }),
      navRow({ ic: 'user', title: person.me ? t('height.person.me') : t('height.person.edit', { name: person.name }), fk: 'height-person',
        sub: person.birthDate ? fmtDate(new Date(`${person.birthDate}T12:00`).getTime()) : t('common.notSet'),
        onClick: () => openPersonSheet(ctx, { person }) }),
    ].filter(Boolean)),
  ];
}

export default trackerView({
  id: 'height',
  group: 'body',
  title: () => t('today.feat.height'),
  events: ['heights', 'people', 'weights', 'reminders'],
  cls: 'height fam-height',
  actions: (view) => [headButton('plus', t('today.height.add'), () => openHeightSheet(view.ctx), 'height-add')],
  draw(view) {
    view.chart?.destroy();
    view.chart = null;
    const { ctx } = view;
    const now = Date.now();
    const person = shownPerson(ctx);
    if (view.state.who !== person.id) Object.assign(view.state, { who: person.id, picked: null, all: false, years: false });
    const m = { ctx, now, person, units: unitsOf(ctx), list: heightsOf(ctx.health.heights.entries(), person.id), growing: isGrowing(person, now) };
    return [
      whoRow(ctx, person, now),
      heroCard(m),
      chartCard(view, m) ?? missingCard(m),
      listSection(view, m),
      yearsTable(view, m),
      bmiCard(m),
      moreRows(m),
      h('div', { class: 'hgt-notes' },
        m.growing === true && note(t('height.note.growing', { v: lenText(6, m.units) })),
        m.growing !== true && person.me && note(t('height.note.adult', { v: lenText(1, m.units) })),
        note(t('height.note.privacy')),
        person.me && ctx.phone?.health?.can('heightWrite') && note(t('height.note.health')),   // 4.3, the Android app
        view.chart && note(t('height.note.source'))),
    ];
  },
  opened(view) {
    if (view.query.add) openHeightSheet(view.ctx);
    else if (view.query.open === 'person') openPersonSheet(view.ctx, { person: shownPerson(view.ctx) });
    else if (view.query.open === 'reminder') openHeightReminder(view.ctx, { last: heightsOf(view.ctx.health.heights.entries(), shownPerson(view.ctx).id).at(-1) ?? null });
  },
  closed(view) {
    view.chart?.destroy();
    view.chart = null;
  },
});
