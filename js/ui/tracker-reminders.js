// The health trackers' reminder sheet (4.0, docs/health/README.md §7): a tracker's times as repeating calendar events — all
// in one .ics file for any calendar app, or one by one as Google Calendar links — each opening the tracker's page in
// Momentum. The caller gives the times and its own fields (Water: from, to, how often; Vitamins: the list's times).
// Momentum itself does not notify here: the sheet says that the phone app's own reminders come with its next version.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { ICS_MIME, appUrl, googleEventUrl, icsEvents } from '../core/calendar.js';
import { UI_LOCALE } from '../core/format.js';
import { dayCodes, slotEvent } from '../core/tracker-calendar.js';
import { downloadFile, reminderDaysText, reminderTimeText } from './reminders.js';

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
 * @param {object} ctx
 * @param {{ title: string, lead: string, hash: string, event: string, file: string, fields?: Node[],
 *   slots: () => { time: string, days?: number[]|null, until?: string|null }[], empty?: string, sent?: () => void }} o
 *   event: the events' title and alarm; fields: the tracker's own controls; slots: the times now; sent: one was handed on
 * @returns {{ close: Function, refresh: () => void }} refresh: the times changed
 */
export function openTrackerReminders(ctx, o) {
  const url = trackerUrl(globalThis.location?.href, o.hash);
  const texts = { title: o.event, details: t('remind.event.details', { url }), alarm: o.event };
  const list = h('div', { class: 'list' });
  const ics = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'trem-ics' } }, icon('download'), t('pcal.ics'));
  const events = () => o.slots().map((slot) => ({ slot, ev: slotEvent(slot, new Date()) })).filter((x) => x.ev);
  const refresh = () => {
    const all = events();
    ics.disabled = !all.length;
    list.hidden = !all.length && !o.empty;
    list.replaceChildren(...(all.length ? all.map(({ slot, ev }, i) => h('div', { class: 'list-row list-row--static pcal__row' },
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title u-num' }, timeText(slot.time)),
        h('span', { class: 'list-row__sub' }, reminderDaysText(dayCodes(slot.days ?? null)))),
      h('button', { class: 'btn btn--sm btn--ghost', type: 'button', dataset: { fk: `trem-g-${i}` },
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
  refresh();
  const content = h('div', { class: 'remind' }, h('p', { class: 'sheet__lead' }, o.lead), o.fields, list,
    h('div', null, h('p', { class: 'dq' }, icon('info'), h('span', null, t('water.remind.note'))),
      h('p', { class: 'dq' }, icon('calendar'), h('span', null, t('remind.change')))));
  close = ctx.ui.sheet(content, { title: o.title, cls: 'sheet--remind', actions: [ics] });
  return { close, refresh };
}
