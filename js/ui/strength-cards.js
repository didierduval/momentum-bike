// Strength on Progress (2.0 H10; UX_SPEC §5.6, §5.17, PLAN §4.8): the card after Totals, drawn into the slot
// views/progress.js gives it (its one-line hook) once the history holds a non-demo workout — this week's workouts,
// sets and reps (counted as PLAN §3.10 says), the last workout and the newest exercise bests, each a button to that
// workout. The slot stays empty (and takes no room) otherwise. The Strength per week and Strength records cards of
// 2.5 (item 23) come later. Styles css/strength-log.css; copy the H10 block of js/i18n/en.js.

import { DATE_LOCALE, isNum } from '../core/format.js';
import { isDemo, isStrength } from '../core/activity.js';
import { isoWeekStart, rideTotals } from '../ride/metrics.js';
import { t } from './strings.js';
import { dayLabel } from './views/detail.js';
import { exerciseName, prValueText, strengthName } from './views/strength-detail.js';
import { parsePrKey } from '../train/strength-records.js';
import { strengthRecords, strengthWeeks } from '../train/strength-progress.js';   // 2.5.0, 2.5.1 (UX §7.48)
import { fmtLoad } from '../core/format.js';

/** The newest bests the card lists. */
export const BESTS_SHOWN = 3;
const DAY_MS = 86_400_000;
const NEW_MS = 7 * DAY_MS;   // .badge--new on a best set in the last 7 days, as Progress's records do

/** Local midnight `n` calendar days after the day of `ms` (DST-safe). */
const addDays = (ms, n) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
};

/**
 * What the strength card shows, or null without a non-demo workout: this ISO week's counted workouts, done sets and
 * reps (insights.rideTotals); the newest workout; the newest exercise bests (one per exercise and measure, newest
 * first, at most BESTS_SHOWN) from the achievements saved with each workout.
 * @param {object[]} records every saved record
 * @param {{ now?: number, units?: 'metric'|'imperial' }} [opts]
 * @returns {{ week: { workouts: number, sets: number, reps: number },
 *   last: { recordId: string, name: string, date: string },
 *   bests: { recordId: string, name: string, value: string, date: string, isNew: boolean }[] } | null}
 */
export function strengthCardModel(records, { now = Date.now(), units = 'metric' } = {}) {
  const list = (Array.isArray(records) ? records : [])
    .filter((r) => isStrength(r) && !isDemo(r) && isNum(r.startedAt) && r.startedAt <= now)
    .sort((a, b) => b.startedAt - a.startedAt);
  if (!list.length) return null;
  const monday = isoWeekStart(now);
  const week = rideTotals(list, { from: monday, to: addDays(monday, 7) });
  const seen = new Set();
  const bests = [];
  for (const r of list) {
    for (const a of Array.isArray(r.achievements) ? r.achievements : []) {
      const key = a?.type === 'pr' && isNum(a.value) ? parsePrKey(a.key) : null;
      if (!key || seen.has(a.key) || bests.length >= BESTS_SHOWN) continue;
      seen.add(a.key);
      bests.push({ recordId: r.id, name: exerciseName(key.ex, r.strength?.workout),
        value: prValueText({ ...a, ex: key.ex, measure: key.measure }, units), date: dayLabel(r.startedAt, now),
        isNew: now - r.startedAt < NEW_MS });
    }
    if (bests.length >= BESTS_SHOWN) break;
  }
  const last = list[0];
  return { week: { workouts: week.workouts, sets: week.sets, reps: week.reps },
    last: { recordId: last.id, name: strengthName(last), date: dayLabel(last.startedAt, now) }, bests };
}

/**
 * Fill (or leave empty) Progress's strength slot.
 * @param {HTMLElement} el the slot (div.strength-slot), re-made on every Progress render
 * @param {object} ctx app context
 * @param {{ records?: object[], now?: number }} [opts] the records Progress already loaded
 * @returns {() => void} cleanup, called before the next render and when Progress unmounts
 */
export function mountStrengthCards(el, ctx, { records = [], now = Date.now() } = {}) {
  const m = strengthCardModel(records, { now, units: ctx?.settings?.units === 'imperial' ? 'imperial' : 'metric' });
  if (!m || !el || !ctx?.dom?.h) return () => {};
  const { h, icon } = ctx.dom;
  const open = (id) => ctx.router?.go?.(`#/ride/${encodeURIComponent(id)}`);
  const stat = (value, label) => h('div', { class: 'stat' }, h('div', { class: 'stat__val u-num' }, String(value)),
    h('div', { class: 'stat__label' }, label));
  const row = (title, sub, value, id, isNew = false) => h('button', { class: 'record-row', type: 'button',
    onClick: () => open(id) },
  h('span', { class: 'record-row__name' }, title, h('span', { class: 'record-row__sub' }, sub)),
  h('span', { class: 'record-row__val' }, value, isNew && h('span', { class: 'badge badge--new' }, t('prog.rec.new'))));
  const card = h('section', { class: 'card str-card', 'aria-labelledby': 'str-card-title' },
    h('header', { class: 'card__head' },
      h('h2', { class: 'card__title', id: 'str-card-title' }, icon('dumbbell'), t('prog.strength.title'))),
    h('p', { class: 'overline str-card__over' }, t('prog.strength.week')),
    h('div', { class: 'month__stats str-card__stats' },
      stat(m.week.workouts, t('prog.strength.workouts')), stat(m.week.sets, t('prog.strength.sets')),
      stat(m.week.reps, t('prog.strength.reps'))),
    h('div', { class: 'records str-card__list' },
      row(t('prog.strength.last'), m.last.date, m.last.name, m.last.recordId),
      m.bests.length > 0 && h('p', { class: 'overline str-card__over' }, t('prog.strength.bests')),
      m.bests.map((b) => row(b.name, b.date, b.value, b.recordId, b.isNew))));
  el.append(card);
  // 2.5.0: STRENGTH RECORDS — each exercise's current bests, newest first, each a button to the workout that set one
  const units = ctx?.settings?.units === 'imperial' ? 'imperial' : 'metric';
  const recs = strengthRecords(records.filter((r) => isNum(r?.startedAt) && r.startedAt <= now));
  const recCard = recs.length > 0 && h('section', { class: 'card str-card str-records', 'aria-labelledby': 'str-rec-title' },
    h('header', { class: 'card__head' },
      h('h2', { class: 'card__title', id: 'str-rec-title' }, icon('trophy'), t('sprog.rec.title'))),
    h('div', { class: 'records str-card__list' }, recs.map((r) => row(exerciseName(r.ex, r.workout), dayLabel(r.at, now),
      r.bests.map((b) => prValueText({ ...b, ex: r.ex }, units)).join(' · '), r.recordId, now - r.at < NEW_MS))));
  const weekCard = strengthWeekCard(ctx, records, now, units);   // 2.5.1: between the Strength card and the records
  if (weekCard) el.append(weekCard);
  if (recCard) el.append(recCard);
  return () => {
    card.remove();
    if (weekCard) weekCard.remove();
    if (recCard) recCard.remove();
  };
}

/** The value of one week in the measure shown: "24 sets", "210 reps", "1,240 kg". */
function weekValue(w, measure, units) {
  if (measure === 'volume') return fmtLoad(w.volume, units);
  return t(measure === 'reps' ? 'ssum.val.reps' : 'ssum.val.sets', { n: w[measure] });
}

/**
 * 2.5.1 (UX §7.48): STRENGTH PER WEEK — the last 8 weeks as bars of sets, reps or volume (chips; Volume only when a
 * weight was lifted), "This week: 24 sets" under them. Null without a set in those weeks.
 */
function strengthWeekCard(ctx, records, now, units) {
  const { h, icon } = ctx.dom;
  const weeks = strengthWeeks(records, { now });
  if (!weeks.some((w) => w.sets > 0)) return null;
  const measures = ['sets', 'reps', ...(weeks.some((w) => w.volume > 0) ? ['volume'] : [])];
  let measure = 'sets';
  const bars = h('div', { class: 'str-weeks__bars' });
  const readout = h('p', { class: 'str-weeks__now u-num' });
  const fmt = new Intl.DateTimeFormat(DATE_LOCALE, { day: 'numeric', month: 'short' });
  const chips = measures.map((m) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(m === measure),
    dataset: { fk: `str-weeks-${m}` }, onClick: () => {
      measure = m;
      draw();
    } }, t(`sprog.week.${m}`)));
  function draw() {
    chips.forEach((c, i) => c.setAttribute('aria-pressed', String(measures[i] === measure)));
    const top = Math.max(1, ...weeks.map((w) => w[measure]));
    bars.replaceChildren(...weeks.map((w, i) => h('div', { class: ['str-weeks__col', i === weeks.length - 1 && 'is-now'],
      role: 'img', 'aria-label': t('sprog.week.aria', { date: fmt.format(new Date(w.monday)), value: weekValue(w, measure, units) }) },
    h('i', { class: 'str-weeks__bar', style: { '--h': String(Math.round((w[measure] / top) * 1000) / 1000) } }),
    h('span', { class: 'str-weeks__label', 'aria-hidden': 'true' }, String(new Date(w.monday).getDate())))));
    readout.textContent = t('sprog.week.now', { value: weekValue(weeks[weeks.length - 1], measure, units) });
  }
  draw();
  return h('section', { class: 'card str-card str-weeks', 'aria-labelledby': 'str-weeks-title' },
    h('header', { class: 'card__head' },
      h('h2', { class: 'card__title', id: 'str-weeks-title' }, icon('progress'), t('sprog.week.title'))),
    h('div', { class: 'chips str-weeks__chips', role: 'group', 'aria-label': t('sprog.week.title') }, chips),
    bars, readout);
}
