// What the Android app's widgets show besides "This week" (4.16, ARCHITECTURE §11.7): Today's own tiles (js/ui/tiles/:
// water, fasting, food, vitamins, weight, measurements, height — their value, their line, their bar and the words of
// their +), the week, the streak, the monthly challenge and what is planned next, and the words of every action link
// (js/core/app-links.js) for the widgets' buttons and the app's shortcuts. phone-extras.js sends it with the week
// (widget.update's `glance`) whenever one of them may have changed; the app keeps it and draws each widget from it.

import { t } from './strings.js';
import { TILES } from './tiles/index.js';
import { LANG, fmtInt } from '../core/format.js';
import { runningFast } from '../core/fasting.js';
import { monthStart } from '../core/challenge.js';
import { streak, weekProgress } from '../ride/insights.js';
import { GLANCE_TILES, dayStart, glanceItem, linkWords, nextWeekStart } from '../native/phone.js';

/** Today's tile for each widget tile, done safely: one that fails leaves the others. */
function tileItems(ctx, env) {
  const items = {};
  for (const id of GLANCE_TILES) {
    const spec = TILES[id];
    try {
      if (!spec || (spec.shown && !spec.shown(ctx, env))) continue;
      items[id] = glanceItem(id, spec.data(ctx, env), { title: t(spec.title), href: spec.href, ends: dayStart(env.now, 1) });
    } catch (err) {
      console.warn(`[glance] ${id}`, err);
    }
  }
  const run = runningFast(ctx.health?.fasts?.entries?.() ?? []);   // the widget's clock counts from the start
  if (items.fasting && run && Number.isFinite(run.at)) {
    items.fasting.fast = { at: run.at, goalH: Number.isFinite(run.goalH) ? run.goalH : 0 };
  }
  return items;
}

/**
 * The widgets' payload.
 * @param {object} ctx
 * @param {{ records: object[], now: number, next?: { name: string, key: string }|null, challenge?: object|null }} env
 *   next: what is planned next (phone-extras.js works it out); challenge: challengeCardModel() (loaded with it)
 * @returns {{ v: number, lang: string, items: Record<string, object>, links: Record<string, { short: string, long: string }> }}
 */
export function glancePayload(ctx, { records, now, next = null, challenge = null }) {
  const list = Array.isArray(records) ? records : [];
  const env = { now, records: list };
  const items = tileItems(ctx, env);
  const bike = ctx.settings?.activities?.bike !== false;
  const week = weekProgress(list, ctx.settings?.goals?.weeklyMinutes, now);
  items.week = glanceItem('week', { value: fmtInt(week.minutes), sub: t('widget.goal', { goal: week.goal }),
    share: week.minutes / week.goal, done: week.minutes >= week.goal }, { title: t('week.title'), href: '#/progress',
    ends: nextWeekStart(now), act: bike ? 'ride' : 'workout', action: t(bike ? 'link.ride' : 'link.workout') });
  const st = streak(list, now, { weeklyMinutes: week.goal });
  const days = st?.days > 0 ? st.days : 0;
  items.streak = glanceItem('streak', { value: t('unit.days', { n: fmtInt(days) }), sub: days ? '' : t('glance.streak.none') },
    { title: t('glance.streak'), href: '#/progress', ends: days ? dayStart(now, st.todayCounted ? 2 : 1) : dayStart(now, 1) });
  if (challenge) {
    items.challenge = glanceItem('challenge', { value: fmtInt(challenge.value), unit: challenge.unit, sub: challenge.next,
      share: challenge.p, done: challenge.level === 'gold' }, { title: t('chal.title'), href: '#/progress',
      ends: monthStart(now, 1) });
  }
  items.next = next
    ? glanceItem('next', { value: next.name, sub: next.day }, { title: t('upnext.title'), href: '#/workouts',
      ends: next.ends, act: 'workout', action: t('upnext.start') })
    : glanceItem('next', { value: t('common.dash'), sub: t('glance.next.none') }, { title: t('upnext.title'),
      href: '#/workouts', ends: dayStart(now, 1), act: 'workout', action: t('link.workout') });
  return { v: 1, lang: LANG, items, links: linkWords(t) };
}
