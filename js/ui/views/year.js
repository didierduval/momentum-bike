// Year in review (1.4, UX §7.31, ARCHITECTURE §10 D27): the Progress card ("2026 so far · 1240 km · 52 h" and "See
// your year") and the #/year page, a Progress sub-page with a back button — the year chips, the totals, the highlights
// (best month, longest ride, longest ride streak) and the distance-per-month chart (js/ui/year-chart.js). The numbers
// come from js/ride/year-review.js (non-demo rides, local time); the pure helpers and *Model() functions below write
// the words (tests/year-review.test.mjs). progress.js shows the card with one line; the view reaches the app only
// through `ctx`. 2.0 (PLAN §3.10): the view hands over every record; year-review.js counts time, calories and the
// longest streak over every kind, rides and distance over rides; the calories' "est." also follows the workouts.
// 2.7.0 (D27, UX §7.50): a Strength card after the totals when the year has counted workouts — workouts, reps, weight
// lifted, longest hold (year-review.yearStrength).
// 4.17.0: a year without a ride has its page too: time, activities, calories, the distance walked, the streak and the
// Strength card; no distance per month and no ride among the highlights.

import {
  DASH, DATE_LOCALE, EN_DASH, decimal, fmtDuration, fmtInt, fmtLoad, fmtMinutes, isNum, kgToLb, lbToKg, mToMi,
} from '../../core/format.js';
import { isRide } from '../../core/activity.js';
import { isDemoRide } from '../../ride/metrics.js';
import {
  cardYear, isReviewYear, reviewYears, yearIsOver, yearOf, yearRecords, yearReview, yearRides, yearStrength,
} from '../../ride/year-review.js';
import { LIFT_UNIT_KG } from '../../ride/badges.js';
import { t, tParts } from '../strings.js';
import { monthChart } from '../year-chart.js';
import { dayLabel, rideEstimates } from './detail.js';
import { shortDistance } from './history.js';
import { barActions } from '../page-head.js';   // 4.6 (D69): the magnifier

/** Narrow no-break space: integers of 10 000 and more are grouped with it ("48 210", UX §6 Formatting). */
export const GROUP_SPACE = ' ';

/** The year the page shows: set by the card's tap and by the chips, kept for this session only (never stored). */
export const yearMemory = { year: null };

const MONTH_LONG = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'long' });
const MONTH_NARROW = new Intl.DateTimeFormat(DATE_LOCALE, { month: 'narrow' });
const DAY_MONTH = new Intl.DateTimeFormat(DATE_LOCALE, { day: 'numeric', month: 'short' });

// ---- pure helpers -----------------------------------------------------------------------------------------------

/**
 * An integer grouped by threes from 10 000 up ("48210" → "48 210" with GROUP_SPACE); shorter integers, decimals and
 * dashes stay as they are (UX §6: no thousands separator below 10 000).
 * @param {string|number} text
 * @returns {string}
 */
export function groupDigits(text) {
  const s = String(text ?? '');
  const m = /^(-?)(\d{5,})$/.exec(s);
  return m ? m[1] + m[2].replace(/\B(?=(\d{3})+$)/g, GROUP_SPACE) : s;
}

/**
 * A year's distance as History's totals show one: 1 decimal below 100, whole from 100, grouped from 10 000, in the
 * rider's units; nothing ridden reads "0" (an empty month's readout says "0 km", not "0.0 km").
 * @param {number|null} m metres
 * @param {'metric'|'imperial'} [units]
 * @returns {{ value: string, unit: string }}
 */
export function yearDistance(m, units = 'metric') {
  const d = shortDistance(isNum(m) && m > 0 ? m : 0, units);
  return { value: isNum(m) && m > 0 ? groupDigits(d.value) : '0', unit: d.unit };
}

/** "1240 km" (yearDistance as one string). */
export function distanceText(m, units = 'metric') {
  const d = yearDistance(m, units);
  return `${d.value} ${d.unit}`;
}

/**
 * The card's time: whole hours rounded down ("52 h"), and "45 min" under an hour.
 * @param {number|null} sec moving seconds
 * @returns {string}
 */
export function cardTime(sec) {
  if (!isNum(sec) || sec < 0) return DASH;
  return fmtMinutes(sec >= 3600 ? Math.floor(sec / 3600) * 3600 : sec);
}

/**
 * A moving time as number / unit pairs for a .stat value: "52 h 14 min" → [52 h] [14 min], "45 min" → [45 min].
 * @param {number|null} sec
 * @returns {{ num: string, unit: string }[]}
 */
export function durationParts(sec) {
  const words = fmtMinutes(isNum(sec) && sec > 0 ? sec : 0).split(' ');
  const parts = [];
  for (let i = 0; i + 1 < words.length; i += 2) parts.push({ num: groupDigits(words[i]), unit: words[i + 1] });
  return parts;
}

const keyDate = (key) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key ?? ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};

/**
 * Dates of a streak in DATE_LOCALE, never with a year: "14 Mar" (one day), "3–14 Mar", "28 Feb – 3 Mar".
 * @param {string} fromKey 'YYYY-MM-DD'
 * @param {string} toKey 'YYYY-MM-DD'
 * @returns {string}
 */
export function dayRangeLabel(fromKey, toKey) {
  const a = keyDate(fromKey);
  const b = keyDate(toKey) ?? a;
  if (!a) return DASH;
  if (a.getTime() === b.getTime()) return DAY_MONTH.format(a);
  if (a.getMonth() !== b.getMonth() || a.getFullYear() !== b.getFullYear()) {
    return `${DAY_MONTH.format(a)} ${EN_DASH} ${DAY_MONTH.format(b)}`;
  }
  const first = DAY_MONTH.formatToParts(a).find((p) => p.type === 'day')?.value ?? String(a.getDate());
  return DAY_MONTH.formatToParts(b).map((p) => (p.type === 'day' ? `${first}${EN_DASH}${p.value}` : p.value)).join('');
}

/** "October" (DATE_LOCALE). */
export function monthName(year, month) {
  return MONTH_LONG.format(new Date(year, month, 1));
}

/** "O" — the chart's month letter (DATE_LOCALE). */
export function monthLetter(year, month) {
  return MONTH_NARROW.format(new Date(year, month, 1));
}

/**
 * "2026 so far" until the year is over, "2026 in review" from 1 January.
 * @param {number} year
 * @param {number} [now]
 */
export function yearTitle(year, now = Date.now()) {
  return t(yearIsOver(year, now) ? 'year.title.review' : 'year.title.sofar', { year: String(year) });
}

/** Calories that are always an estimate: any other kind's (2.0: a workout's come from MET or a strap's Keytel). */
const otherKcal = (r) => !isRide(r) && isNum(r?.summary?.kcal) && r.summary.kcal > 0;

/**
 * The "est." rule (UX §6) for a year's totals: distance when any ride's distance is virtual, calories when any ride's
 * calories came from estimated power or the calories of any other kind of record count (2.0: a workout's are always
 * "est.", PLAN §3.10).
 * @param {object[]} rides the year's records, any kind
 * @returns {{ distance: boolean, kcal: boolean }}
 */
export function yearEstimates(rides) {
  const list = (Array.isArray(rides) ? rides : []).filter(Boolean);
  const bikes = list.filter(isRide);
  return { distance: bikes.some((r) => rideEstimates(r).distance),
    kcal: bikes.some((r) => rideEstimates(r).kcal) || list.some(otherKcal) };
}

/**
 * The Progress card (UX §7.31): the year cardYear() picks, its title, "1240 km · 52 h", the ride count; 4.17.0: without
 * a ride that year its time and activities, `distance` ''; null without any non-demo record (no card).
 * @param {object[]} rides
 * @param {{ now?: number, units?: 'metric'|'imperial' }} [opts]
 * @returns {{ year: number, final: boolean, title: string, distance: string, time: string, line: string,
 *   rides: string, est: boolean } | null}
 */
export function yearCardModel(rides, { now = Date.now(), units = 'metric' } = {}) {
  const year = cardYear(rides, { now });
  const r = year === null ? null : yearReview(rides, year, { now });
  if (!r) return null;
  const time = cardTime(r.movingSec);
  if (r.rides === 0) {
    return { year, final: r.final, title: yearTitle(year, now), distance: '', time, line: time,
      rides: t('hist.count.activities', { n: r.activities }), est: false };
  }
  const distance = distanceText(r.distanceM, units);
  return {
    year, final: r.final, title: yearTitle(year, now), distance, time,
    line: t('year.card.line', { distance, time }),
    rides: t('unit.rides', { n: r.rides }),
    est: yearEstimates(yearRides(rides, year)).distance,
  };
}

/**
 * 2.7.0: weight lifted as the Strength card shows it — kg (lb) under a tonne (US ton), then "12.3 t" (one decimal under
 * 100) or "12.3 tons" for imperial riders; nothing lifted is a dash.
 * @param {number} kg
 * @param {'metric'|'imperial'} [units]
 * @returns {string}
 */
export function liftedText(kg, units = 'metric') {
  if (!isNum(kg) || kg <= 0) return DASH;
  const us = units === 'imperial';
  const per = LIFT_UNIT_KG[us ? 'imperial' : 'metric'];
  if (kg < per) {   // whole kg or lb: "850 kg", "1102 lb"
    return fmtLoad(us ? lbToKg(Math.round(kgToLb(kg))) : Math.round(kg), units).replace(/[.,]0 /, ' ');
  }
  const n = kg / per;
  const shown = n < 100 ? Math.floor(n * 10) / 10 : Math.floor(n);
  return t(us ? 'srew.tons' : 'srew.t', { n: groupDigits(decimal(String(shown))) });
}

/**
 * 2.7.0 (UX §7.50): the year's Strength card — Workouts, Reps, Weight lifted, Longest hold — or null without a counted
 * workout that year.
 * @param {object[]} records
 * @param {number} year
 * @param {'metric'|'imperial'} [units]
 * @returns {{ title: string, cells: object[] } | null}
 */
export function yearStrengthModel(records, year, units = 'metric') {
  const s = yearStrength(records, year);
  if (s.workouts === 0) return null;
  const one = (text) => [{ num: text, unit: '' }];
  return { title: t('srew.year.title'), cells: [
    statCell('workouts', t('prog.totals.workouts'), one(groupDigits(fmtInt(s.workouts))), false),
    statCell('reps', t('prog.totals.reps'), one(groupDigits(fmtInt(s.reps))), false),
    statCell('lifted', t('srew.year.lifted'), one(liftedText(s.kg, units)), false),
    statCell('hold', t('srew.year.hold'), one(s.holdSec > 0 ? fmtDuration(s.holdSec) : DASH), false),
  ] };
}

/** A .stat cell: label, number / unit pairs, est. tag, accessible name ("Calories, 48210 kcal, estimated"). */
function statCell(key, label, parts, est) {
  const plain = parts.map((p) => [p.num.replaceAll(GROUP_SPACE, ''), p.unit].filter(Boolean).join(' ')).join(' ');
  return { key, label, parts, est, aria: t('sr.tile', { label, value: plain, est: est ? true : null }) };
}

/** The chart's data (year-chart.js): values in the rider's unit, letters, readouts, the best month, aria, empty. */
function chartModel(r, units) {
  const toUnits = (m) => (units === 'imperial' ? mToMi(m) : m / 1000);
  const best = r.bestMonth && r.bestMonth.distanceM > 0 ? r.bestMonth.month : null;
  const months = r.months.map((m) => ({
    letter: monthLetter(r.year, m.month),
    value: m.future ? null : toUnits(m.distanceM),
    future: m.future,
    current: m.current && !r.final,
    readout: t('year.chart.readout', { month: monthName(r.year, m.month), distance: distanceText(m.distanceM, units),
      rides: t('unit.rides', { n: m.rides }) }),
  }));
  const empty = best === null ? t('year.chart.empty', { year: String(r.year) }) : null;
  return {
    months, best, unit: yearDistance(0, units).unit, empty,
    bestLabel: best === null ? '' : yearDistance(r.bestMonth.distanceM, units).value,
    aria: empty ?? t('year.chart.aria', { year: String(r.year), month: monthName(r.year, best),
      distance: distanceText(r.bestMonth.distanceM, units) }),
  };
}

/**
 * Everything the #/year page shows (UX §7.31): the year (an unknown one falls back to the card's year), its title,
 * the chips (years with an activity, newest first), the totals, the highlights, the chart (null without rides) and the
 * demo note; `empty` when there is no non-demo record at all.
 * @param {object[]} rides
 * @param {number|null} year the year asked for
 * @param {{ now?: number, units?: 'metric'|'imperial' }} [opts]
 */
export function yearPageModel(rides, year, { now = Date.now(), units = 'metric' } = {}) {
  const all = Array.isArray(rides) ? rides : [];
  const list = reviewYears(all, { now });
  const shown = list.includes(year) ? year : (cardYear(all, { now }) ?? yearOf(now) ?? new Date().getFullYear());
  const r = yearReview(all, shown, { now });
  const title = yearTitle(shown, now);
  const years = list.length > 1 ? list.map((y) => ({ year: y, label: String(y), pressed: y === shown })) : [];
  if (!r || r.activities === 0) {
    return { year: shown, title, years, empty: true, totals: [], highlights: [], chart: null,
      demoNote: all.some((x) => x && isDemoRide(x)) ? t('year.demo') : null };
  }
  const est = yearEstimates(yearRecords(all, shown));   // 2.0: the calories count workouts too (always est.)
  const dist = yearDistance(r.distanceM, units);
  const bike = r.rides > 0;
  const walked = yearDistance(r.distanceAllM, units);   // 4.17.0: a year without rides shows what was walked
  const totals = [
    bike ? statCell('distance', t('prog.totals.distance'), [{ num: dist.value, unit: dist.unit }], est.distance)
      : r.distanceAllM > 0 && statCell('distance', t('prog.totals.distance'), [{ num: walked.value, unit: walked.unit }], false),
    statCell('time', t('prog.totals.time'), durationParts(r.movingSec), false),
    bike ? statCell('rides', t('prog.totals.rides'), [{ num: groupDigits(fmtInt(r.rides)), unit: '' }], false)
      : statCell('activities', t('hist.month.activities'), [{ num: groupDigits(fmtInt(r.activities)), unit: '' }], false),
    statCell('kcal', t('prog.totals.kcal'), [{ num: groupDigits(fmtInt(r.kcal)), unit: t('unit.kcal') }], est.kcal),
  ].filter(Boolean);
  const highlights = [];
  if (r.bestMonth) {
    const b = r.bestMonth;
    const sub = t('hist.week.totals', { n: b.rides, time: fmtMinutes(b.movingSec),
      distance: distanceText(b.distanceM, units) });
    highlights.push({ key: 'bestMonth', label: t('year.best'), value: monthName(shown, b.month), rideId: null, sub });
  }
  if (r.longestRide) {
    const lr = r.longestRide;
    const date = dayLabel(lr.startedAt, r.from);          // the page is about that year: no year in the date
    highlights.push({ key: 'longestRide', label: t('prog.rec.longestRide'), value: fmtDuration(lr.movingSec),
      sub: lr.distanceM === null ? date : t('year.ride.sub', { date, distance: distanceText(lr.distanceM, units) }),
      rideId: lr.rideId });
  }
  if (r.longestStreak) {
    const s = r.longestStreak;
    highlights.push({ key: 'longestStreak', label: t('prog.rec.longestStreak'), value: t('unit.days', { n: s.days }),
      sub: dayRangeLabel(s.from, s.to), rideId: null });
  }
  return {
    year: shown, title, years, empty: false, totals, highlights, strength: yearStrengthModel(all, shown, units),
    chart: bike ? { title: t('year.chart.title'), est: est.distance, ...chartModel(r, units) } : null,
    demoNote: r.demoRides > 0 ? t('year.demo') : null,
  };
}

// ---- the Progress card ------------------------------------------------------------------------------------------

const estTag = (h) => h('span', { class: 'tag tag--est' }, t('common.est'));

/**
 * The year card for Progress (UX §5.6, §7.31), or null without any non-demo record. "See your year" opens #/year on the
 * card's year.
 * @param {object} ctx app context (dom, router, settings)
 * @param {object[]} rides
 * @param {number} [now]
 * @returns {Element|null}
 */
export function yearCard(ctx, rides, now = Date.now()) {
  const m = yearCardModel(rides, { now, units: ctx?.settings?.units === 'imperial' ? 'imperial' : 'metric' });
  if (!m || typeof ctx?.dom?.h !== 'function') return null;
  const { h, icon } = ctx.dom;
  const id = `year-card-${m.year}`;
  const line = !m.distance ? m.line : tParts('year.card.line', { distance: m.distance, time: m.time })
    .map((p) => (p.param === 'distance' && m.est ? [p.text, ' ', estTag(h)] : p.text));
  return h('section', { class: 'card year-card', 'aria-labelledby': id },
    h('span', { class: 'year-card__ic', 'aria-hidden': 'true' }, icon('calendar')),
    h('div', { class: 'year-card__text' },
      h('h2', { class: 'overline', id }, m.title),
      h('p', { class: 'year-card__big' }, line),
      h('p', { class: 'year-card__sub' }, m.rides)),
    h('button', { class: 'btn btn--sm year-card__go', type: 'button', onClick: () => {
      yearMemory.year = m.year;
      ctx.router?.go?.('#/year');
    } }, t('year.card.go'), icon('chevron-right')));
}

// ---- the page ---------------------------------------------------------------------------------------------------

class YearView {
  constructor(root, ctx) {
    this.root = root;
    this.ctx = ctx;
    this.alive = true;
    this.rides = [];
    this.loaded = false;
    this.chart = null;
    this.chipSig = '';
    this.offs = [];
    this.year = isReviewYear(yearMemory.year) ? yearMemory.year : null;
    this.build();
    const ev = ctx.events;
    if (ev?.on) {
      for (const type of ['ride-saved', 'ride-deleted', 'ride-updated']) this.offs.push(ev.on(type, () => this.load()));
      for (const type of ['settings', 'day']) this.offs.push(ev.on(type, () => { if (this.loaded) this.render(); }));   // 4.16.1: 'day'
    }
    this.load();
  }

  get h() { return this.ctx.dom.h; }

  icon(name, cls) { return this.ctx.dom.icon(name, cls); }

  get units() { return this.ctx.settings?.units === 'imperial' ? 'imperial' : 'metric'; }

  build() {
    const { h } = this;
    this.title = h('h1', { class: 'topbar__title' }, this.year === null ? '' : yearTitle(this.year));
    const back = h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('common.back'),
      onClick: () => this.ctx.router.back() }, this.icon('arrow-left'));
    this.chips = h('div', { class: 'chips', role: 'group', 'aria-label': t('year.chips'), hidden: true });
    this.content = h('div', { class: 'stack' });
    this.page = h('div', { class: 'page year' },
      h('header', { class: 'topbar' }, back, this.title, barActions(this.ctx)),
      h('div', { class: 'page__body' }, this.chips, this.content));
    this.ctx.dom.clear(this.root);
    this.root.append(this.page);
  }

  async load() {
    let rides = [];
    try {
      rides = await this.ctx.db.rides.list();
    } catch (err) {
      console.warn('[year]', err);
    }
    if (!this.alive) return;
    this.rides = Array.isArray(rides) ? rides.filter((r) => r && isNum(r.startedAt)) : [];
    this.loaded = true;
    this.render();
  }

  model() {
    return yearPageModel(this.rides, this.year, { now: Date.now(), units: this.units });
  }

  /** Everything: chips (rebuilt only when the years change, so a focused chip keeps its focus), title, content. */
  render() {
    const m = this.model();
    this.year = m.year;
    yearMemory.year = m.year;
    this.renderChips(m);
    this.show(m);
  }

  renderChips(m) {
    const { h } = this;
    const sig = m.years.map((y) => y.year).join(',');
    if (sig !== this.chipSig) {
      this.chipSig = sig;
      this.ctx.dom.clear(this.chips);
      this.chips.append(...m.years.map((y) => h('button', { class: 'chip', type: 'button', dataset: { year: y.year },
        'aria-pressed': String(y.pressed), onClick: () => this.pick(y.year) }, y.label)));
    }
    this.chips.hidden = m.years.length === 0;
    for (const b of this.chips.children) b.setAttribute('aria-pressed', String(Number(b.dataset.year) === m.year));
  }

  /** A chip: that year in place — the title and the content change, the chips and the focus stay. */
  pick(year) {
    if (year === this.year) return;
    this.year = year;
    yearMemory.year = year;
    const m = this.model();
    this.renderChips(m);
    this.show(m);
  }

  show(m) {
    const { h } = this;
    const top = this.page.scrollTop;
    this.destroyChart();
    this.ctx.dom.clear(this.content);
    this.title.textContent = m.title;
    const demo = m.demoNote && h('p', { class: 'dq' }, this.icon('info'), m.demoNote);
    if (m.empty) {
      this.content.append(h('div', { class: 'empty' },
        h('div', { class: 'empty__art' }, this.icon('calendar', 'ic--lg')),
        h('h2', { class: 'empty__title' }, t('hist.empty.title')),
        h('p', { class: 'empty__body' }, t('year.empty')),
        demo,
        h('div', { class: 'empty__actions' }, h('button', { class: 'btn btn--primary btn--xl', type: 'button',
          onClick: () => this.ctx.router.go('#/workouts') }, t('hist.empty.start')))));
      this.page.scrollTop = top;
      return;
    }
    let fig = null;
    if (m.chart) {
      const canvas = h('canvas', { class: 'chart__canvas' });
      fig = h('figure', { class: 'chart', dataset: { chart: 'months' } }, canvas);   // before the chart: it
      this.chart = monthChart(canvas, m.chart);                                     // finds its .chart box
    }
    // filtered: Element.append() writes a missing demo note (null) as the text "null"
    this.content.append(...[
      this.card(t('prog.totals'), false, h('div', { class: 'grid year__totals' }, m.totals.map((c) => this.stat(c)))),
      m.strength && this.card(m.strength.title, false,   // 2.7.0 (UX §7.50)
        h('div', { class: 'grid year__totals', dataset: { card: 'strength' } }, m.strength.cells.map((c) => this.stat(c)))),
      m.highlights.length > 0 && h('section', { class: 'card records' }, this.head(t('year.high')), m.highlights.map((r) => this.row(r))),
      fig && this.card(m.chart.title, m.chart.est, fig),
      demo,
    ].filter(Boolean));
    this.page.scrollTop = top;
  }

  head(title, est = false) {
    const { h } = this;
    return h('header', { class: 'card__head' }, h('h2', { class: 'card__title' }, title, est && estTag(h)));
  }

  card(title, est, ...content) {
    return this.h('section', { class: 'card' }, this.head(title, est), ...content);
  }

  stat(c) {
    const { h } = this;
    return h('div', { class: 'stat', role: 'group', 'aria-label': c.aria },
      h('div', { class: 'stat__val', 'aria-hidden': 'true' },
        c.parts.map((p, i) => [i > 0 && ' ', p.num, p.unit && h('span', { class: 'stat__unit' }, p.unit)]),
        c.est && estTag(h)),
      h('div', { class: 'stat__label', 'aria-hidden': 'true' }, c.label));
  }

  row(r) {
    const { h } = this;
    const name = h('span', { class: 'record-row__name' }, r.label, h('span', { class: 'record-row__sub' }, r.sub));
    const val = h('span', { class: 'record-row__val' }, r.value);
    if (!r.rideId) return h('div', { class: 'record-row' }, name, val);
    return h('button', { class: 'record-row', type: 'button',
      onClick: () => this.ctx.router.go(`#/ride/${encodeURIComponent(r.rideId)}`) }, name, val);
  }

  destroyChart() {
    try { this.chart?.destroy(); } catch { /* already gone */ }
    this.chart = null;
  }

  destroy() {
    if (!this.alive) return;
    this.alive = false;
    this.destroyChart();
    for (const off of this.offs.splice(0)) {
      try { off?.(); } catch { /* already gone */ }
    }
    this.page.remove();
  }
}

let active = null;

export default {
  id: 'year',
  /**
   * @param {HTMLElement} root view outlet
   * @param {object} ctx app context
   */
  mount(root, ctx) {
    active?.destroy();
    active = new YearView(root, ctx);
  },
  unmount() {
    active?.destroy();
    active = null;
  },
};
