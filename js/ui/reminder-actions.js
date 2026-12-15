// The buttons of the phone's reminders that work without opening Momentum (docs/reminders.md, app 'remindActions'):
// Add a glass on water's, Taken on the vitamins'. The app keeps each tap with its moment, also while Momentum is closed;
// the page does it here, through the logs' own stores, so sync, Today, the widget and the reminders follow as after a
// tap in the page. A tap waits while its logs are not read yet. End the fast is no such button: it opens the end sheet.

import { t } from './strings.js';
import { dayKey } from '../core/day.js';
import { newEntryId } from '../core/log-entry.js';
import { DAY_PARTS, doseId, dosesOn } from '../core/supplements.js';
import { WATER_LIMITS } from '../core/water.js';
import { fluidText } from './water-words.js';

/** The logs each button writes. */
export const ACTION_LOGS = Object.freeze({ 'water.add': ['water'], 'supp.done': ['supplements', 'doses'] });

/** 'HH:MM' of a moment, local time. @param {number} ms */
const clockOf = (ms) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * Do one tapped button. @param {object} ctx
 * @param {{ id: string, at: number, due?: number, value?: number }} a at: the tap; due: the time the reminder stood for
 *   (before quiet hours moved it); value: the glass's ml
 * @returns {Promise<string|null>} what the toast says; null: nothing to do (a dose taken meanwhile, a value out of range)
 */
export async function applyAction(ctx, a) {
  if (a.id === 'water.add') {
    const ml = Number(a.value);
    if (!(ml >= WATER_LIMITS.ml.min && ml <= WATER_LIMITS.ml.max)) return null;
    await ctx.health.water.put({ at: a.at, ml, drink: 'water' });
    return t('rem.did.water', { amount: fluidText(ml, ctx.settings.units) });
  }
  if (a.id === 'supp.done') {
    const due = Number.isFinite(a.due) && a.due > 0 ? a.due : a.at;
    const day = dayKey(due);
    const time = clockOf(due);
    // the doses of that time still open; one with no time rings with the morning's (phone-reminders.js)
    const open = dosesOn(ctx.health.supplements.entries(), ctx.health.doses.entries(), day)
      .filter((d) => !d.dose && (d.time || DAY_PARTS[0].time) === time);
    if (!open.length) return null;
    const more = open.map((d) => ({ id: doseId(d.sup.id, day, d.time) ?? newEntryId('d', a.at), sid: d.sup.id, day, time: d.time,
      skipped: false, at: a.at }));
    const ids = new Set(more.map((x) => x.id));
    await ctx.health.doses.update((list) => [...list.filter((x) => !ids.has(x.id)), ...more]);
    return t('rem.did.supp', { n: more.length });
  }
  return null;
}

/**
 * Do the taps the app kept, oldest first, and tell it which are done (remind.done). One whose logs are not read yet
 * stays with the app; one that cannot be done (an unknown button) is dropped.
 * @param {object} ctx @param {{ takeActions: Function, doneActions: Function }} phone
 * @returns {Promise<boolean>} true: some wait for their logs
 */
export async function applyActions(ctx, phone) {
  const items = (await phone.takeActions())?.items;
  if (!Array.isArray(items) || !items.length) return false;
  const done = [];
  const said = [];
  let waiting = false;
  for (const a of items) {
    const logs = ACTION_LOGS[a?.id];
    if (logs && (ctx.dbError || !logs.every((log) => ctx.health?.[log]?.loaded?.()))) {
      waiting = true;
      continue;
    }
    try {
      const text = logs ? await applyAction(ctx, a) : null;
      if (text) said.push(text);
      done.push(a.seq);
    } catch (err) {
      console.warn('[phone] a button of a reminder', err);   // stays with the app: tried again later
      waiting = true;
    }
  }
  if (done.length) await phone.doneActions(done);
  if (said.length && globalThis.document?.visibilityState === 'visible') ctx.ui?.toast?.(said.join(' · '), { icon: 'check' });
  return waiting;
}
