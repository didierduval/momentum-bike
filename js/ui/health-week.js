// Progress › Health (4.0, ARCHITECTURE §10 D61): the week's health at a glance — a row per tracker the rider used, its
// seven days as dots, ‹ This week › to look back (js/core/health-week.js). A row opens its tracker. Hidden until
// something was logged. Styles: css/health.css.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { DATE_LOCALE } from '../core/format.js';
import { dayKey, keyStart, shiftDay } from '../core/day.js';
import { featureById } from '../core/feature-map.js';
import { firstHealthWeek, healthWeek, mondayOf } from '../core/health-week.js';

const EVENTS = Object.freeze(['food', 'water', 'fasts', 'supplements', 'doses', 'weights', 'settings', 'day']);
const noon = (key) => new Date((keyStart(key) ?? 0) + 12 * 3_600_000);

/** A week in words: This week, Last week, else its days ("23 – 29 Nov"). @param {string} week its Monday @param {number} now */
export function weekName(week, now) {
  const current = mondayOf(dayKey(now));
  if (week === current) return t('week.title');
  if (week === shiftDay(current, -7)) return t('hist.week.last');
  return new Intl.DateTimeFormat(DATE_LOCALE, { day: 'numeric', month: 'short' }).formatRange(noon(week), noon(shiftDay(week, 6)));
}

/** A row's count in words: "5 of 6 days", "2 weigh-ins". */
function countText({ id, met, of }) {
  if (id !== 'weight') return t('health.week.days', { n: met, of });
  return t('health.week.weigh', { n: met });
}

/**
 * @param {object} ctx
 * @returns {{ el: HTMLElement, update: (records: object[]) => void, destroy: () => void }} update: the workouts, once read
 */
export function createHealthWeek(ctx) {
  let week = mondayOf(dayKey(Date.now()));
  let running = week;   // 4.16.1: the week that ran when this was drawn last: shown, it moves on with a new Monday
  let records = [];
  const el = h('section', { class: 'card hweek', hidden: true, 'aria-labelledby': 'hweek-title' });

  const read = () => ({ settings: ctx.settings, records, weights: ctx.weights?.get?.().entries ?? [],
    logs: Object.fromEntries(['food', 'water', 'fasts', 'supplements', 'doses'].map((k) => [k, ctx.health?.[k]?.entries() ?? []])) });

  const row = (r) => {
    const f = featureById(r.id);
    const said = countText(r);
    return h('a', { class: ['hweek__row', `fam-${r.id}`], href: f.href, 'aria-label': `${t(f.label)}: ${said}`, dataset: { fk: `hweek-${r.id}` } },
      h('span', { class: 'hweek__ic', 'aria-hidden': 'true' }, icon(f.icon)),
      h('span', { class: 'hweek__text', 'aria-hidden': 'true' }, h('span', { class: 'hweek__name' }, t(f.label)),
        h('span', { class: 'hweek__count' }, said)),
      h('span', { class: 'hweek__days', 'aria-hidden': 'true' }, r.days.map((d) => h('i', { class: `hweek__dot is-${d.state}` }))));
  };

  function draw() {
    const now = Date.now();
    const data = read();
    const first = firstHealthWeek(data);
    el.hidden = first === null;
    if (first === null) return;
    const current = mondayOf(dayKey(now));
    if (week === running || week > current) week = current;
    running = current;
    const fk = el.contains(document.activeElement) ? document.activeElement.dataset?.fk : null;
    const rows = healthWeek({ ...data, week, now });
    const letter = new Intl.DateTimeFormat(DATE_LOCALE, { weekday: 'narrow' });
    const step = (n) => () => { week = shiftDay(week, n * 7); draw(); };
    el.replaceChildren(...[
      h('div', { class: 'hweek__head' }, h('h2', { class: 'overline', id: 'hweek-title' }, t('health.week.title')),
        h('div', { class: 'hweek__nav' },
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('health.week.before'), dataset: { fk: 'hweek-before' },
            disabled: week <= first, onClick: step(-1) }, icon('chevron-left')),
          h('span', { class: 'hweek__week', 'aria-live': 'polite' }, weekName(week, now)),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('health.week.after'), dataset: { fk: 'hweek-after' },
            disabled: week >= current, onClick: step(1) }, icon('chevron-right')))),
      rows.length > 0 && h('div', { class: 'hweek__letters', 'aria-hidden': 'true' },
        Array.from({ length: 7 }, (_, i) => h('span', { class: shiftDay(week, i) === dayKey(now) ? 'is-today' : null },
          letter.format(noon(shiftDay(week, i)))))),
      ...(rows.length ? rows.map(row) : [h('p', { class: 'hweek__none' }, t('health.week.none'))]),
      rows.length > 0 && h('p', { class: 'hweek__legend', 'aria-hidden': 'true' }, h('i', { class: 'hweek__dot is-met' }), t('health.week.met'),
        h('i', { class: 'hweek__dot is-some' }), t('health.week.some'))].filter(Boolean));
    if (fk) el.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus?.({ preventScroll: true });
  }

  const offs = EVENTS.map((type) => ctx.events?.on?.(type, draw)).filter(Boolean);
  draw();
  return { el, update: (list) => { records = Array.isArray(list) ? list : []; draw(); },
    destroy: () => { for (const off of offs.splice(0)) off(); } };
}
