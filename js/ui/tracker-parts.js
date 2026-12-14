// The pieces the health trackers' pages are built from (4.0, ARCHITECTURE §10 D61, docs/health/README.md), so Food, Water,
// Fasting, Vitamins, Weight, Measurements and Height look and work alike: the big ring with the day's number, the day
// switcher, the row of days as bars, quick buttons, a log's rows, the "when" fields of an add sheet, and one way to save and
// to undo. Elements only: no state of their own; a page redraws them whole (js/ui/tracker-view.js). Styles: css/health.css.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { DATE_LOCALE, decimal, fmtClock } from '../core/format.js';
import { dayKey, keyStart, shiftDay } from '../core/day.js';
import { maybeAdult } from '../core/health-age.js';
import { uid } from './controls.js';
import { clockValue, dayTimeMs, isoDay, openBirthDateSheet } from './weight-sheets.js';

const noon = (key) => new Date((keyStart(key) ?? 0) + 12 * 3_600_000);

/** A day in words: Today, Yesterday, else "Thu 3 Dec" (with the year when it is another). @param {string} key @param {number} now */
export function dayName(key, now) {
  const today = dayKey(now);
  if (key === today) return t('day.today');
  if (key === shiftDay(today, -1)) return t('day.yesterday');
  const other = key.slice(0, 4) !== today.slice(0, 4);
  return new Intl.DateTimeFormat(DATE_LOCALE, { weekday: 'short', day: 'numeric', month: 'short',
    ...(other ? { year: 'numeric' } : {}) }).format(noon(key));
}

/**
 * The big ring: how far the day is, with its number inside.
 * @param {{ share?: number|null, value: string, unit?: string, line?: string|null, label: string, over?: boolean }} o
 *   share 0–1 (more than 1 draws a full ring; null: an empty one); label: what a screen reader says; over: past the goal
 *   (the ring turns to the warning colour — only where more is not better)
 */
export function bigRing({ share = null, value, unit = '', line = null, label, over = false }) {
  const p = typeof share === 'number' && Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : 0;
  const r = 45;
  const len = 2 * Math.PI * r;
  const circle = (cls, extra = {}) => h('circle', { class: cls, cx: '50', cy: '50', r: String(r), ...extra });
  return h('div', { class: ['trk-hero__ring', over && 'is-over'], role: 'img', 'aria-label': label },
    h('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true', focusable: 'false' }, circle('trk-hero__track'),
      p > 0 && circle('trk-hero__arc', { 'stroke-dasharray': len.toFixed(2), 'stroke-dashoffset': (len * (1 - p)).toFixed(2) })),
    h('div', { class: 'trk-hero__mid', 'aria-hidden': 'true' },
      h('b', { class: 'trk-hero__num u-num' }, value),
      unit && h('span', { class: 'trk-hero__unit' }, unit),
      line && h('span', { class: 'trk-hero__line' }, line)));
}

/**
 * The way to a photo for the AI. Android's browser opens either the camera or the photos that are there already, never
 * both, so on a phone the labelled button takes one and a small button beside it chooses one; the Android app does the
 * same from 1.5.0. A computer has the one button, and so has an older app, which can only choose a file.
 * @param {object} ctx
 * @param {{ fk: string, label: string, take?: string, onPhoto: (image: File) => void }} o take: the label where it opens the camera
 * @returns {{ el: HTMLElement, say: (label: string|null) => void, busy: (on: boolean) => void }} say: another label (null: the first one)
 */
export function photoButtons(ctx, { fk, label, take = label, onPhoto }) {
  const phone = (!ctx.native || ctx.phone?.canPhoto?.() === true) && globalThis.matchMedia?.('(pointer: coarse)').matches === true;
  const first = phone ? take : label;
  const text = h('span', null, first);
  const opens = (camera) => {
    const input = h('input', { type: 'file', accept: 'image/*', capture: camera ? 'environment' : null, hidden: true, tabindex: '-1' });
    input.addEventListener('change', () => {
      const image = input.files?.[0];
      input.value = '';   // so the same photo can be chosen again
      if (image) onPhoto(image);
    });
    return input;
  };
  const main = opens(phone);
  const other = phone ? opens(false) : null;
  const buttons = [h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk }, onClick: () => main.click() }, icon('camera'), text),
    other && h('button', { class: 'btn btn--ghost photo-pick__other', type: 'button', dataset: { fk: `${fk}-pick` }, 'aria-label': t('trk.photo.pick'),
      onClick: () => other.click() }, icon('image'))].filter(Boolean);
  return { el: h('div', { class: 'photo-pick' }, buttons, main, other), say: (s) => { text.textContent = s ?? first; },
    busy: (on) => { for (const b of buttons) b.disabled = on; } };
}

/**
 * The day switcher: ‹ Today ›. @param {{ day: string, now: number, onPick: (key: string) => void, min?: string|null }} o
 * min: the first day it goes back to (default: none)
 */
export function dayNav({ day, now, onPick, min = null }) {
  const today = dayKey(now);
  const step = (n) => onPick(shiftDay(day, n));
  return h('div', { class: 'trk-day' },
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('trk.day.before'), dataset: { fk: 'day-before' },
      disabled: min !== null && day <= min, onClick: () => step(-1) }, icon('chevron-left')),
    h('h2', { class: 'trk-day__name', 'aria-live': 'polite' }, dayName(day, now)),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': t('trk.day.after'), dataset: { fk: 'day-after' },
      disabled: day >= today, onClick: () => step(1) }, icon('chevron-right')));
}

/**
 * Days as bars, oldest first (7 with their weekday letters; more than 10: thin, the first and last day named), the goal
 * as a line; a tap on a bar picks its day.
 * @param {{ days: { key: string, value: number|null, met?: boolean, text: string }[], goal?: number|null, selected?: string,
 *   onPick?: (key: string) => void, label: string }} o text: the value in words ("1,750 ml"); label: the chart's name
 */
export function dayBars({ days, goal = null, selected = null, onPick = null, label }) {
  const top = Math.max(1, ...days.map((d) => d.value ?? 0), goal ?? 0) * 1.08;
  const thin = days.length > 10;
  const letter = new Intl.DateTimeFormat(DATE_LOCALE, { weekday: 'narrow' });
  const full = new Intl.DateTimeFormat(DATE_LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });
  const short = new Intl.DateTimeFormat(DATE_LOCALE, { day: 'numeric', month: 'short' });
  const bar = (d) => h(onPick ? 'button' : 'div', { class: ['trk-bars__day', d.met && 'is-met', d.key === selected && 'is-on'],
    type: onPick ? 'button' : null, role: onPick ? null : 'img', 'aria-label': `${full.format(noon(d.key))}: ${d.text}`,
    'aria-current': onPick && d.key === selected ? 'date' : null, dataset: { fk: `bar-${d.key}` },
    onClick: onPick ? () => onPick(d.key) : null },
  h('span', { class: 'trk-bars__col', 'aria-hidden': 'true' },
    h('span', { class: 'trk-bars__bar', style: { '--h': ((d.value ?? 0) / top).toFixed(4) } })),
  !thin && h('span', { class: 'trk-bars__label', 'aria-hidden': 'true' }, letter.format(noon(d.key))));
  return h('figure', { class: ['trk-bars', thin && 'trk-bars--thin'], 'aria-label': label },
    h('div', { class: 'trk-bars__plot', style: { '--n': String(days.length) } },
      goal !== null && goal > 0 && h('span', { class: 'trk-bars__goal', 'aria-hidden': 'true', style: { '--g': (goal / top).toFixed(4) } }),
      days.map(bar)),
    thin && h('figcaption', { class: 'trk-bars__ends', 'aria-hidden': 'true' },
      h('span', null, short.format(noon(days[0].key))), h('span', null, short.format(noon(days.at(-1).key)))));
}

/** A quick button ("+ 250 ml"). @param {{ label: string, ic?: string|null, said?: string, fk: string, onClick: () => void }} o */
export const quickButton = ({ label, ic = 'plus', said = null, fk, onClick }) => h('button', { class: 'trk-quick__btn', type: 'button',
  'aria-label': said, dataset: { fk }, onClick }, ic && icon(ic), h('span', null, label));

/** A row of quick buttons. @param {(Node|null|false)[]} buttons @param {string} label the group's name */
export const quickRow = (buttons, label) => h('div', { class: 'trk-quick', role: 'group', 'aria-label': label }, buttons);

/**
 * One line of a log: an icon or picture, its words, a value and the time; a tap edits it.
 * @param {{ ic?: string|null, title: string, sub?: string|null, value?: string|null, at?: number|null, fk: string,
 *   onClick?: (() => void)|null }} o
 */
export function logRow({ ic = null, title, sub = null, value = null, at = null, fk, onClick = null }) {
  const second = [at === null ? null : fmtClock(at), sub].filter(Boolean).join(' · ');
  return h(onClick ? 'button' : 'div', { class: ['list-row', !onClick && 'list-row--static'], type: onClick ? 'button' : null,
    dataset: { fk }, onClick },
  ic && h('span', { class: 'list-row__ic', 'aria-hidden': 'true' }, icon(ic)),
  h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title),
    second && h('span', { class: 'list-row__sub' }, second)),
  value !== null && h('span', { class: 'list-row__value u-num' }, value));
}

/** A section: its small title (and an optional button at its end), then its content. */
export function section(title, content, { id, action = null } = {}) {
  const tid = id ?? uid('sec');
  return h('section', { class: 'trk-sec', 'aria-labelledby': tid },
    h('div', { class: 'trk-sec__head' }, h('h2', { class: 'overline', id: tid }, title), action), content);
}

/** Where a value sits on a bar from min to max (0–1), or null. @param {unknown} v @param {{ min: number, max: number }} bar */
export function scalePos(v, { min, max }) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, (v - min) / (max - min))) : null;
}

/**
 * A value on a bar of coloured parts, with their limits under it (BMI, 4.7 body fat). A picture only: the words next to it
 * say the same. @param {{ min: number, max: number, parts: { to: number, level: 'ok'|'raised'|'high' }[], value: number }} o
 */
export function scaleBar({ min, max, parts, value }) {
  const left = (v) => `${(scalePos(v, { min, max }) * 100).toFixed(1)}%`;
  return h('div', { class: 'wgt-scale', 'aria-hidden': 'true' },
    h('div', { class: 'wgt-scale__bar' }, parts.map((p, i) => h('span', { class: 'wgt-scale__seg', dataset: { level: p.level },
      style: { flexGrow: String(p.to - (parts[i - 1]?.to ?? min)) } })),
    h('span', { class: 'wgt-scale__mark', style: { left: left(value) } })),
    h('div', { class: 'wgt-scale__ticks' }, parts.slice(0, -1).map((p) => h('span', { style: { left: left(p.to) } }, decimal(String(p.to))))));
}

/** A quiet note with the info sign. @param {Node|string} text */
export const note = (text) => h('p', { class: 'dq' }, icon('info'), h('span', null, text));

/**
 * For a sheet that asks something in a sheet of another page: sheets take each other's place, so when that one goes —
 * saved or put away — `back()` opens the first again. Pass it as that sheet's `openSheet`.
 * @param {object} ctx @param {() => void} back
 */
export const andBack = (ctx, back) => (content, opts) => ctx.ui.sheet(content, { ...opts, onClose: (reason) => {
  opts.onClose?.(reason);
  if (reason !== 'replaced') back();
} });

/**
 * "Already 18?": with only a year of birth that makes 17 or 18, the way to give the full date (D60); else null.
 * @param {object} ctx @param {(() => void)|null} [back] opens the sheet it stands in again
 */
export const of18 = (ctx, back = null) => (maybeAdult(ctx.settings, Date.now()) ? h('button', { class: 'btn btn--ghost btn--block trk-of18',
  type: 'button', dataset: { fk: 'of-18' }, onClick: () => openBirthDateSheet(ctx, { save: (patch) => ctx.saveSettings(patch),
    openSheet: back ? andBack(ctx, back) : ctx.ui.sheet }) },
icon('calendar'), h('span', null, t('trk.of18'))) : null);

/**
 * The date and the time of an entry, side by side (today at most). @param {{ at: number, now: number }} o
 * @returns {{ el: HTMLElement, value: () => number|null, future: () => boolean }} value(): ms, or null when a field is
 *   empty; future(): a day after today was typed (`max` only limits the picker): refuse it, no page shows that day
 */
export function whenField({ at, now }) {
  const ids = [uid('wday'), uid('wtime')];
  const day = h('input', { class: 'input', id: ids[0], type: 'date', value: isoDay(at), max: isoDay(now), required: true });
  const time = h('input', { class: 'input', id: ids[1], type: 'time', value: clockValue(at), required: true });
  return {
    el: h('div', { class: 'weigh-sheet__when' },
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids[0] }, t('wgt.sheet.day')), day),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids[1] }, t('wgt.sheet.time')), time)),
    value: () => dayTimeMs(day.value, time.value),
    future: () => day.value > isoDay(Date.now()),
  };
}

/** The words of a failed save: a log saved by a newer Momentum, one that cannot be read, else "Something went wrong". */
export function saveFailed(ctx, err) {
  console.error('[tracker] not saved', err);
  ctx.ui.toast(t({ readonly: 'trk.readonly', unread: 'trk.unread' }[err?.code] ?? 'err.generic'), { kind: 'error' });
}

/**
 * Put an entry into a log and say so, with Undo (a new entry goes, a changed one comes back as it was).
 * @param {object} ctx @param {object} store ctx.health.<log> @param {object} entry @param {string} said the toast
 * @param {{ ic?: string }} [opts] @returns {Promise<object|null>} the entry as stored, null when it failed
 */
export async function putWithUndo(ctx, store, entry, said, { ic = 'check' } = {}) {
  const before = entry.id ? store.find(entry.id) : null;
  try {
    const x = await store.put(entry);
    ctx.ui.toast(said, { icon: ic, action: { label: t('common.undo'), onClick: () => (before ? store.put(before) : store.remove(x.id))
      .catch((err) => saveFailed(ctx, err)) } });
    return x;
  } catch (err) {
    saveFailed(ctx, err);
    return null;
  }
}

/** Remove an entry and say so, with Undo. @returns {Promise<boolean>} removed */
export async function removeWithUndo(ctx, store, id, said) {
  try {
    const gone = await store.remove(id);
    if (gone) ctx.ui.toast(said, { icon: 'trash', action: { label: t('common.undo'), onClick: () => store.put(gone)
      .catch((err) => saveFailed(ctx, err)) } });
    return gone !== null;
  } catch (err) {
    saveFailed(ctx, err);
    return false;
  }
}
