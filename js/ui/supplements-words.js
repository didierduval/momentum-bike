// Vitamins and supplements in words (4.0, docs/health/supplements.md): a dose, its plan and its pack as short lines, an
// amount with its unit, and one way to take, skip or undo a dose — the page, its sheets and the Today tile share them.

import { t } from './strings.js';
import { decimal, isNum } from '../core/format.js';
import { dayCodes } from '../core/tracker-calendar.js';
import { momentOn } from '../core/day.js';
import { doseId } from '../core/supplements.js';
import { newEntryId } from '../core/log-entry.js';
import { putWithUndo, saveFailed } from './tracker-parts.js';
import { reminderDaysText } from './reminders.js';
import { timeText } from './tracker-reminders.js';
import { isoDayText } from './weight-sheets.js';

/** A number as short as it is: "1000", "2.5", "0.025". */
export const numText = (n) => (isNum(n) ? decimal(String(Math.round(n * 1e4) / 1e4)) : t('common.dash'));
/** Units that are counted ("2 tablets"); the others are a weight or a volume. */
const COUNTED = Object.freeze(['tablet', 'capsule', 'drop', 'scoop', 'spray']);
/** "1000 IU", "2 tablets", "25 µg". */
export const amountText = (n, unit) => (COUNTED.includes(unit) ? t(`supp.n.${unit}`, { n }) : `${numText(n)} ${t(`supp.unit.${unit}`)}`);
/** A supplement's dose, or null without one. @param {object} sup */
export const doseText = (sup) => (sup.dose === null ? null : amountText(sup.dose, sup.unit));

/** "Every day · 08:00, 18:00 · with food". @param {object} sup */
export function planText(sup) {
  return [reminderDaysText(dayCodes(sup.days)), sup.times.map(timeText).join(', ') || t('supp.part.any'),
    sup.food && t(`supp.food.${sup.food}`), sup.until && t('supp.untilDay', { date: isoDayText(sup.until) })].filter(Boolean).join(' · ');
}

/** A pack's line: "12 left, for 6 more days". @param {number} left @param {number|null} days */
export function packText(left, days) {
  if (days === null) return t('supp.pack.left', { left: numText(left) });
  return t(days === 0 ? 'supp.pack.out' : 'supp.pack.for', { left: numText(left), n: days });
}

/** Take (or skip) a dose of a day, with Undo. @param {object} ctx @param {{ sup: object, time: string, dose: object|null }} d @param {string} day */
export function answerDose(ctx, d, day, { skipped = false, now = Date.now() } = {}) {
  const id = d.dose?.id ?? doseId(d.sup.id, day, d.time);
  return putWithUndo(ctx, ctx.health.doses, { id, sid: d.sup.id, day, time: d.dose?.time ?? d.time, skipped,
    at: momentOn(day, now) }, t(skipped ? 'supp.toast.skipped' : 'supp.toast.taken', { name: d.sup.name }), { ic: skipped ? 'close' : 'check' });
}

/** Take several open doses of a day at once, with one Undo. @param {object} ctx @param {object[]} doses @param {string} day */
export async function takeAll(ctx, doses, day, now = Date.now()) {
  const at = momentOn(day, now);
  const more = doses.filter((d) => !d.dose).map((d) => ({ id: doseId(d.sup.id, day, d.time) ?? newEntryId('d', at), sid: d.sup.id,
    day, time: d.time, skipped: false, at }));
  const ids = new Set(more.map((x) => x.id));
  const log = ctx.health.doses;
  try {
    await log.update((list) => [...list.filter((x) => !ids.has(x.id)), ...more]);
    ctx.ui.toast(t('supp.toast.all', { n: more.length }), { icon: 'check', action: { label: t('common.undo'),
      onClick: () => log.update((list) => list.filter((x) => !ids.has(x.id))).catch((err) => saveFailed(ctx, err)) } });
  } catch (err) {
    saveFailed(ctx, err);
  }
}
