// A plan's days to the phone's calendar (2.9.0; PLAN feature 19, D46, UX §7.21): from a plan's ⋯ menu and from
// Settings › Goals › Workout reminders. Each entry of the plan that still has a day ahead becomes one repeating event —
// its own repeat rule (js/core/calendar.js ruleRrule), at the time the rider picks, as long as the workout takes —
// in one .ics file for any calendar app, or entry by entry as Google Calendar links (one event a link). Momentum itself
// never notifies; changing the plan later does not change the calendar. Copy: js/ui/strings.js `pcal.*`.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { dayKeyOf } from '../core/activity.js';
import { estimateSec } from '../core/strength.js';
import { workoutSec } from '../core/workouts.js';
import { comboStatus } from '../core/combo.js';
import { outdoorWorkoutTotals } from '../core/outdoor-workouts.js';
import { liveItem, validatePlan } from '../core/my-plans.js';
import { reminderTime } from '../core/settings.js';
import { ICS_MIME, entryEvent, googleEventUrl, icsEvents } from '../core/calendar.js';
import { itemName, planLookups, ruleText } from './up-next.js';
import { reminderTexts } from './reminders.js';

/** An event lasts as long as its workout, rounded up to 5 minutes, at least 15 and at most 4 hours. */
export const EVENT_RANGE = Object.freeze({ min: 15, max: 240, step: 5 });

const DEFAULT_TIME = '18:00';
let seq = 0;

/**
 * An event's length in minutes for a workout of `sec` seconds (30 when unknown).
 * @param {number|null} sec
 */
export function eventMinutes(sec) {
  if (!(Number.isFinite(sec) && sec > 0)) return 30;
  const m = Math.ceil(sec / 60 / EVENT_RANGE.step) * EVENT_RANGE.step;
  return Math.min(EVENT_RANGE.max, Math.max(EVENT_RANGE.min, m));
}

/**
 * How long a live item takes, in seconds: a ride its goal, a bike workout its steps, a strength workout its estimate,
 * a session its parts, an outdoor workout its estimate (4.17.1).
 * @param {object} item liveItem()
 * @param {object} lookups planLookups()
 * @param {object} [defaults] settings.strength
 */
export function itemSec(item, lookups = {}, defaults = {}) {
  if (!item) return null;
  if (item.type === 'ride') return item.sec;
  if (item.type === 'bike') return workoutSec(item.workout);
  if (item.type === 'strength') return estimateSec(item.workout, { defaults });
  if (item.type === 'session') return comboStatus(item.workout, lookups, { defaults }).sec;
  if (item.type === 'outdoor') return outdoorWorkoutTotals(item.workout).estSec;
  return null;
}

/**
 * The events a plan gives from `today` on: each entry whose workout still stands and that has a day ahead, in entry
 * order — { entry, item, name, ev } (ev: calendar.js entryEvent()).
 * @param {object} plan kv 'library'.plans entry
 * @param {{ today: string, time: string, lookups: object, defaults?: object }} opts
 */
export function planEvents(plan, { today, time, lookups = {}, defaults = {} } = {}) {
  const p = validatePlan(plan);
  if (!p) return [];
  const out = [];
  for (const entry of p.entries) {
    const item = liveItem(entry.what, lookups, entry.more);
    if (!item) continue;
    const ev = entryEvent(entry.rule, { fromKey: today, time, minutes: eventMinutes(itemSec(item, lookups, defaults)) });
    if (ev) out.push({ entry, item, name: itemName(item), ev });
  }
  return out;
}

/**
 * The texts of one event: "Core 10 · Momentum", the app's address, "Time for Core 10".
 * @param {string} name
 * @param {string} href location.href
 */
export function eventTexts(name, href) {
  const base = reminderTexts(href);
  return { title: t('pcal.event.title', { name }), details: base.details, alarm: t('pcal.event.alarm', { name }),
    url: base.url };
}

/** Save `text` as a download (Blob + <a download>). */
function download(text, name, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = h('a', { href: url, download: name, hidden: true });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

const uidOf = (planId, entryId) => {
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${id}-${planId}-${entryId}@momentum`;
};

/**
 * The sheet: Time, then each entry with its rule and a Google Calendar button, and "All in one file (.ics)".
 * @param {object} ctx
 * @param {object} plan
 * @returns {Function} close
 */
export function openPlanCalendar(ctx, plan) {
  seq += 1;
  const timeId = `pcal-time-${seq}`;
  const lookups = planLookups(ctx);
  const defaults = ctx.settings?.strength ?? {};
  const time = h('input', { class: 'input', id: timeId, type: 'time', autocomplete: 'off', dataset: { fk: 'pcal-time' },
    value: reminderTime(ctx.settings?.goals?.reminders?.time) ?? DEFAULT_TIME });
  const list = h('div', { class: 'list pcal__list' });
  const file = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'pcal-ics' } },
    icon('download'), t('pcal.ics'));
  const events = () => planEvents(plan, { today: dayKeyOf(Date.now()), time: reminderTime(time.value) ?? '', lookups,
    defaults });
  const render = () => {
    const evs = events();
    file.disabled = !evs.length;
    list.replaceChildren(...(evs.length ? evs.map((x) => h('div', { class: 'list-row list-row--static pcal__row' },
      h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, x.name),
        h('span', { class: 'list-row__sub' }, ruleText(x.entry.rule))),
      h('button', { class: 'btn btn--sm btn--ghost', type: 'button', dataset: { fk: `pcal-g-${x.entry.id}` },
        'aria-label': t('pcal.googleOne', { name: x.name }), onClick: () => {
          const url = googleEventUrl(x.ev, eventTexts(x.name, globalThis.location?.href));
          if (url) globalThis.open?.(url, '_blank', 'noopener');   // inside the tap: a new tab
        } }, icon('calendar'), t('pcal.google'))))
      : [h('p', { class: 'wt-empty' }, t('pcal.empty'))]));
  };
  time.addEventListener('input', render);
  time.addEventListener('change', render);
  file.addEventListener('click', () => {
    const evs = events();
    const href = globalThis.location?.href;
    const text = icsEvents(evs.map((x) => ({ ...x.ev, uid: uidOf(plan.id, x.entry.id), ...eventTexts(x.name, href) })),
      { now: new Date(), url: eventTexts('', href).url });
    if (!text) return;
    download(text, t('pcal.file'), ICS_MIME);
    close?.('done');
    ctx.ui?.toast?.(t('pcal.saved'));
  });
  render();
  const content = h('div', { class: 'remind pcal' },
    h('p', { class: 'sheet__lead' }, t('pcal.lead', { name: plan.name || t('myplan.untitled') })),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: timeId }, t('remind.time')), time),
    list,
    h('div', null,
      h('p', { class: 'dq' }, icon('info'), h('span', null, t('remind.note'))),
      h('p', { class: 'dq' }, icon('calendar'), h('span', null, t('pcal.change')))));
  const close = (ctx.ui?.sheet ?? ctx.dom?.sheet)(content, { title: t('pcal.title'), cls: 'sheet--remind sheet--pcal',
    actions: [file] });
  return close;
}
