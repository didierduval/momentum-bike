// The health trackers' reminder sheet (4.0, docs/health/README.md §7): a tracker's times as repeating calendar events — all
// in one .ics file for any calendar app, or one by one as Google Calendar links — each opening the tracker's page in
// Momentum. The caller gives the times and its own fields (Water: from, to, how often; Vitamins: the list's times).
// 4.1: the Android app (from 1.5.0) posts them itself, with Momentum closed: a switch comes first there (phoneSwitches),
// and the calendar is offered while it is off. Chrome cannot, so it keeps the calendar and says what the app can do.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { ICS_MIME, appUrl, googleEventUrl, icsEvents } from '../core/calendar.js';
import { UI_LOCALE } from '../core/format.js';
import { dayCodes, slotEvent } from '../core/tracker-calendar.js';
import { switchControl } from './controls.js';
import { downloadFile, reminderDaysText, reminderTimeText } from './reminders.js';
import { note } from './tracker-parts.js';

/** A time of the day as the app's language writes it, never split over two lines: "08:00", "8:00 AM". @param {string} time */
export const timeText = (time) => reminderTimeText(time, UI_LOCALE).replace(/ /g, '\u00a0');

/** The tracker's page as the event's link. @param {string} href location.href @param {string} hash '#/water' */
export function trackerUrl(href, hash) {
  const base = appUrl(href);
  return base ? `${base}${hash}` : '';
}

const eventId = () => `${globalThis.crypto?.randomUUID?.()
  ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`}@momentum`;

/**
 * 4.1: "Remind me on this phone", a switch for each reminder the Android app posts itself, and under them what Android
 * says about it: notifications are off, or it may be late. Null in a browser and in an app before 1.5.0.
 * @param {object} ctx
 * @param {{ name: string, label: string, keep?: (on: boolean) => unknown }[]} rows name: js/ui/phone-reminders.js; keep:
 *   what the tracker saves when the rider switches it
 * @param {() => void} [onChange] one went on or off
 * @returns {{ el: HTMLElement, any: () => boolean, allow: (yes: boolean) => void }|null} any: one is on; allow: with
 *   nothing to ring there is nothing to switch on
 */
export function phoneSwitches(ctx, rows, onChange = () => {}) {
  const link = ctx.phone?.reminders ?? null;
  if (!link) return null;
  const any = () => rows.some((r) => link.on(r.name));
  const blocked = h('p', { class: 'dq' }, icon('warning'), h('span', null, t('remind.here.blocked')));
  const late = h('div', { class: 'trk-here__late' }, note(t('trk.remind.late')),
    h('button', { class: 'btn btn--sm btn--ghost', type: 'button', dataset: { fk: 'trem-exact' }, onClick: () => link.askExact() },
      icon('clock'), t('trk.remind.exact')));
  const switches = rows.map(({ name, label, keep }) => {
    const sw = switchControl({ label, checked: link.on(name), onToggle: async (on) => {
      keep?.(on);   // first: the reminder is made from what is saved
      if (await link.set(name, on)) return;
      ctx.ui.toast(t('err.generic'), { kind: 'error' });
      show();
    } });
    sw.el.dataset.fk = `trem-here-${name}`;
    return { name, sw, el: h('div', { class: 'trk-here__row' }, h('p', { class: 'field__label' }, label), sw.el) };
  });
  const show = () => {
    const { notify, exact } = link.android();
    for (const { name, sw } of switches) sw.set(link.on(name));
    blocked.hidden = !any() || notify;
    late.hidden = !any() || !notify || exact;
  };
  const el = h('div', { class: 'trk-here' }, switches.map((x) => x.el), blocked, late);
  const off = ctx.events.on('reminders', () => {
    if (!el.isConnected) return off();   // the sheet has gone
    show();
    onChange();
  });
  show();
  return { el, any, allow: (yes) => { for (const { name, sw } of switches) sw.setDisabled(!yes && !link.on(name)); } };
}

/**
 * @param {object} ctx
 * @param {{ title: string, lead: string, hash: string, event: string, file: string, fields?: Node[],
 *   slots: () => { time: string, days?: number[]|null, until?: string|null }[], empty?: string, sent?: () => void,
 *   phone?: { name: string, lead: string, keep?: (on: boolean) => unknown } }} o
 *   event: the events' title and alarm; fields: the tracker's own controls; slots: the times now; sent: one was handed on;
 *   phone: 4.1, the same times by the Android app itself (phoneSwitches), and the lead that goes with it
 * @returns {{ close: Function, refresh: () => void }} refresh: the times changed
 */
export function openTrackerReminders(ctx, o) {
  const url = trackerUrl(globalThis.location?.href, o.hash);
  const texts = { title: o.event, details: t('remind.event.details', { url }), alarm: o.event };
  const list = h('div', { class: 'list' });
  const here = o.phone ? phoneSwitches(ctx, [{ name: o.phone.name, label: t('remind.here'), keep: o.phone.keep }], () => draw()) : null;
  const ics = h('button', { class: here ? 'btn btn--ghost btn--block' : 'btn btn--primary btn--xl', type: 'button',
    dataset: { fk: 'trem-ics' } }, icon('download'), t('pcal.ics'));
  const calendar = h('div', { class: 'trk-cal' }, here ? ics : note(t('trk.remind.calendar')),
    h('p', { class: 'dq' }, icon('calendar'), h('span', null, t('remind.change'))));
  const events = () => o.slots().map((slot) => ({ slot, ev: slotEvent(slot, new Date()) })).filter((x) => x.ev);
  const draw = () => {
    const all = events();
    const byPhone = here?.any() === true;
    here?.allow(all.length > 0);
    ics.disabled = !all.length;
    calendar.hidden = byPhone;
    list.hidden = !all.length && !o.empty;
    list.replaceChildren(...(all.length ? all.map(({ slot, ev }, i) => h('div', { class: 'list-row list-row--static pcal__row' },
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title u-num' }, timeText(slot.time)),
        h('span', { class: 'list-row__sub' }, reminderDaysText(dayCodes(slot.days ?? null)))),
      !byPhone && h('button', { class: 'btn btn--sm btn--ghost', type: 'button', dataset: { fk: `trem-g-${i}` },
        'aria-label': t('pcal.googleOne', { name: timeText(slot.time) }), onClick: () => {
          const link = googleEventUrl(ev, texts);
          if (!link) return;
          globalThis.open?.(link, '_blank', 'noopener');   // inside the tap: a new tab, never a blocked pop-up
          o.sent?.();
        } }, icon('calendar'), t('pcal.google')))) : [h('p', { class: 'wt-empty' }, o.empty ?? '')]));
  };
  let close = null;
  ics.addEventListener('click', () => {
    const text = icsEvents(events().map(({ ev }) => ({ ...ev, uid: eventId(), ...texts })), { now: new Date(), url });
    if (!text) return;
    downloadFile(text, o.file, ICS_MIME);
    o.sent?.();
    close?.('done');
    ctx.ui.toast(t('remind.saved'));
  });
  draw();
  const content = h('div', { class: 'remind' }, h('p', { class: 'sheet__lead' }, here ? o.phone.lead : o.lead), here?.el, o.fields, list,
    calendar);
  close = ctx.ui.sheet(content, { title: o.title, cls: 'sheet--remind', ...(here ? {} : { actions: [ics] }) });
  return { close, refresh: () => {
    if (here?.any()) o.phone.keep?.(true);   // this phone's reminder moves with the times
    draw();
  } };
}
