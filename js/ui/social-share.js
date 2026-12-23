// Sharing from where things happen (4.12.0, ARCHITECTURE §10 D76, UX §7.84): the row "Share with friends" on a result, what the
// feed's + offers (the last activities, this week's goal, the newest badges), and what is shared by itself when somebody chose
// that for a kind — said in a toast with Undo, never silently. The row stands only where somebody takes part already.
// 4.19.0 (D84): every list of records made here leaves out what was added by hand (activity.countsForFriends), and saving
// such an activity shares nothing by itself.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { countsForFriends, dayKeyOf, goalSec, isDemo, isHand } from '../core/activity.js';
import { AUDIENCE_ICON, challengeTime, challengeValue, sessionCard } from '../core/social.js';
import { activityOn } from '../core/settings.js';
import { badgeBoard, badgesOfRide } from '../ride/badges.js';
import { failed } from './social-parts.js';

/** This week's goal as a percentage, never the minutes; 4.19.0: of what friends may count (nothing added by hand). */
export function goalShare(records, settings, now = Date.now()) {
  const target = settings?.goals?.weeklyMinutes;
  if (!(target > 0)) return null;
  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const sec = records.filter((r) => countsForFriends(r) && r.startedAt >= monday.getTime() && r.startedAt <= now).reduce((n, r) => n + goalSec(r), 0);
  const pct = Math.min(100, Math.floor((sec / 60 / target) * 100));
  return pct > 0 ? { kind: 'goal', card: { goal: 'week', pct, done: pct >= 100 }, ref: `goal:week:${dayKeyOf(monday.getTime())}`, happened: now } : null;
}

const badgeShare = (group, threshold, date) => ({ kind: 'achievement', card: { badge: `${group}.${threshold}` }, ref: `badge:${group}.${threshold}`, happened: date });

/** What the feed's + offers, newest first. @param {object} ctx @param {number} [now] @returns {Promise<object[]>} */
export async function shareable(ctx, now = Date.now()) {
  const [{ recordName }, { recordShare }] = await Promise.all([import('./views/history.js'), import('./social-sheets.js')]);
  const records = (await ctx.db.rides.list()).filter(countsForFriends);   // the badges and the goal are worked out from these
  const last = records.filter((r) => sessionCard(r)?.sec >= 60).slice(0, 3).map((r) => recordShare(ctx, r, recordName(r)));
  const badges = badgeBoard(records, { units: ctx.settings.units, now, bike: activityOn(ctx.settings, 'bike') }).groups
    .flatMap((g) => g.earned.map((b) => badgeShare(g.id, b.threshold, b.date))).sort((a, b) => b.happened - a.happened).slice(0, 2);
  return [...last, goalShare(records, ctx.settings, now), ...badges].filter(Boolean);
}

/**
 * The row on a result: who sees it now, and the way to share it. Null where nobody takes part (nothing to explain there) and
 * for a demo ride.
 * @param {object} ctx @param {object|null} record
 * @returns {HTMLElement|null}
 */
export function friendsRow(ctx, record) {
  if (!ctx.social?.shown || ctx.social.mode === 'off' || !record || !sessionCard(record)) return null;
  const el = h('button', { class: 'card srow', type: 'button', 'aria-haspopup': 'dialog', dataset: { fk: 'soc-share' }, onClick: async () => {
    try {
      const sheets = await import('./social-sheets.js');
      const known = ctx.social.shareOf(record.id);
      const share = known ? await ctx.social.post(known.id).catch(() => null) : null;
      if (share) sheets.openAudienceSheet(ctx, share);
      else await sheets.openShareSheet(ctx, sheets.recordShare(ctx, record, (await import('./views/history.js')).recordName(record)));
    } catch (err) { failed(ctx, err); }
  } });
  const draw = () => {
    const known = ctx.social.shareOf(record.id);
    el.replaceChildren(h('span', { class: 'srow__ic', 'aria-hidden': 'true' }, icon('users')), h('span', { class: 'srow__t' }, t('soc.share.row')),
      known ? h('span', { class: 'saud-tag' }, icon(AUDIENCE_ICON[known.audience]), h('span', null, t(`soc.aud.${known.audience}`))) : icon('chevron-right'));
  };
  draw();
  const off = ctx.events.on('social', () => { if (el.isConnected) draw(); else off(); });
  return el;
}

/**
 * My own numbers in the challenges that run, worked out here from the history and told to the others; `list` is brought up to
 * date as well. After each activity, and when the challenges are looked at.
 * @param {object} ctx @param {object[]} [list] the challenges, when they are at hand already
 */
export async function sendValues(ctx, list = null, now = Date.now()) {
  const mine = (list ?? await ctx.social.challenges()).filter((c) => c.state === 'in' && challengeTime(c, now).state === 'on');
  if (!mine.length) return;
  const records = (await ctx.db.rides.list()).filter(countsForFriends);
  for (const c of mine) {
    const v = challengeValue(c, records, now);
    const row = c.rows.find((r) => r.me);
    if (!row || Math.abs(row.v - v) < 0.05) continue;
    c.sum += v - row.v;
    row.v = v;
    await ctx.social.challengeValue(c.id, v);
  }
}

/**
 * After an activity: what its owner chose to share by itself, with one toast that can take it back. 4.19.0: nothing after
 * one added by hand, not even a badge or a reached goal.
 */
export async function shareByItself(ctx, record) {
  const soc = ctx.social;
  if (!soc || soc.mode === 'off' || isDemo(record) || isHand(record)) return;
  sendValues(ctx).catch((err) => console.warn('[social] value', err));
  const prefs = soc.prefs();
  const done = [];
  const put = async (what, audience) => {
    if (soc.shareOf(what.ref)) return;
    const id = await soc.share({ ...what, audience });
    done.push({ id, ref: what.ref, audience });
  };
  try {
    const session = await soc.finished(record);
    if (session) done.push(session);
    if (prefs.achievement !== 'me' || prefs.goal !== 'me') {
      const records = (await ctx.db.rides.list()).filter(countsForFriends);
      if (prefs.achievement !== 'me') {
        for (const b of badgesOfRide(records, record.id, { units: ctx.settings.units })) await put(badgeShare(b.group, b.threshold, b.date), prefs.achievement);
      }
      const goal = prefs.goal === 'me' ? null : goalShare(records, ctx.settings);
      if (goal?.card.done) await put(goal, prefs.goal);
    }
  } catch (err) {
    console.warn('[social] sharing by itself', err);   // the workout is saved; the row on its page shares it by hand
  }
  if (!done.length) return;
  const [{ audience }] = done;
  ctx.ui.toast(t('soc.auto.done', { audience: t(`soc.aud.${audience}`) }), { icon: AUDIENCE_ICON[audience], action: { label: t('common.undo'),
    onClick: () => Promise.all(done.map((d) => soc.dropShare(d.id, d.ref))).catch((err) => failed(ctx, err)) } });
}
