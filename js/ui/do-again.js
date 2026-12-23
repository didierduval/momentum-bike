// "Do it again" (3.2, ARCHITECTURE §10 D48; UX §7.61): Train's row of the last three different things you did — a
// strength, stretch, yoga or Pilates workout, a session, a bike workout or a ride, an outdoor workout or a walk, run or
// ride outside — each started again with one tap: the player, the session, the bike's next ride (Bike page), the
// Outside page with the workout or the sport picked. From the records Train reads (newest first; demo records never;
// what is gone or switched off in Settings › Activities is skipped). The DOM goes through ctx.dom.

import { t } from './strings.js';
import { fmtDayLabel } from '../core/format.js';
import { isOutdoor, isRide, isStrength } from '../core/activity.js';
import { styleOfWorkout } from '../core/exercises.js';
import { strengthWorkoutById } from '../core/strength-library.js';
import { workoutGoal } from '../core/workouts.js';
import { activityOn } from '../core/settings.js';
import { sportOf } from '../outdoor/geo.js';
import { planLookups } from './up-next.js';
import { combosOf } from './combo-run.js';
import { SPORT_ICON } from './outdoor-format.js';
import { outdoorWorkoutName } from './outdoor-workout-words.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Each body kind's icon (index.html's sprite). */
export const STYLE_ICON = Object.freeze({ strength: 'dumbbell', stretch: 'stretch', mobility: 'mobility', yoga: 'yoga', pilates: 'pilates' });

/**
 * The last different things done, newest first, at most `limit`: { key, kind, id?, sport?, workout?, at } — kind
 * 'strength' (a strength-engine workout still there), 'session' (yours: a part's `sid`), 'bike' (a ride that followed
 * a bike workout still there), 'ride' (a ride without one), 'outdoorW' (an outdoor workout still there), 'outdoor' (a
 * walk, run or ride outside without one). Kinds switched off are left out.
 * @param {object[]} records
 * @param {{ lookups?: object, sessions?: object[], settings?: object|null, limit?: number }} [opts]
 */
export function recentPicks(records, { lookups = {}, sessions = [], settings = null, limit = 3 } = {}) {
  const out = [];
  const seen = new Set();
  const list = (Array.isArray(records) ? records : []).filter((r) => r && isNum(r.startedAt) && r.source !== 'sim')
    .sort((a, b) => b.startedAt - a.startedAt);
  for (const r of list) {
    if (out.length >= limit) break;
    let p = null;
    const sid = typeof r.combo?.sid === 'string' ? r.combo.sid : null;
    const session = sid ? sessions.find((c) => c?.id === sid) ?? null : null;
    if (session) {
      p = { key: `c:${sid}`, kind: 'session', id: sid, workout: session };
    } else if (isStrength(r)) {
      const id = r.strength?.workout?.id;
      const w = typeof id === 'string' ? lookups.strength?.(id) ?? null : null;
      if (w && activityOn(settings, styleOfWorkout(w))) p = { key: `s:${id}`, kind: 'strength', id, workout: w };
    } else if (isOutdoor(r) && activityOn(settings, 'outdoor')) {
      const wid = r.outdoor?.workout?.id;
      const w = typeof wid === 'string' ? lookups.outdoor?.(wid) ?? null : null;
      const sport = sportOf(r.outdoor?.sport);
      p = w ? { key: `o:${wid}`, kind: 'outdoorW', id: wid, workout: w } : { key: `f:${sport}`, kind: 'outdoor', sport };
    } else if (isRide(r) && activityOn(settings, 'bike')) {
      const wid = r.goal?.type === 'workout' ? r.goal.workout?.id : null;
      const w = typeof wid === 'string' ? lookups.bike?.(wid) ?? null : null;
      p = w ? { key: `b:${wid}`, kind: 'bike', id: wid, workout: w } : { key: 'r', kind: 'ride' };
    }
    if (!p || seen.has(p.key)) continue;
    seen.add(p.key);
    out.push({ ...p, at: r.startedAt });
  }
  return out;
}

/** A pick's name, icon and family (cardio: the bike and outside; body: the four strength-engine kinds). */
export function pickLook(p) {
  if (p.kind === 'strength') {
    const name = strengthWorkoutById(p.id) ? t(`sw.${p.id}.name`) : (p.workout?.name || t('tab.workouts'));
    return { name, icon: STYLE_ICON[styleOfWorkout(p.workout)], fam: 'body' };
  }
  if (p.kind === 'session') return { name: p.workout?.name || t('combo.untitled'), icon: 'route', fam: 'mixed' };
  if (p.kind === 'bike') return { name: p.workout?.name || p.id, icon: 'bike', fam: 'cardio' };
  if (p.kind === 'ride') return { name: t('again.ride'), icon: 'bike', fam: 'cardio' };
  if (p.kind === 'outdoorW') return { name: outdoorWorkoutName(p.workout), icon: SPORT_ICON[sportOf(p.workout?.sport)], fam: 'cardio' };
  return { name: t(`out.sport.${sportOf(p.sport)}`), icon: SPORT_ICON[sportOf(p.sport)], fam: 'cardio' };
}

/** Start a pick again (in the tap: the player's voice may play). */
function startPick(ctx, p) {
  let busy = false;
  try { busy = typeof ctx.activity === 'function' && !!ctx.activity(); } catch { busy = false; }
  if (busy && !(p.kind === 'session' && ctx.combo?.active)) {
    ctx.ui?.toast?.(t('wt.busy'), { kind: 'warn' });
    return;
  }
  if (p.kind === 'strength') {
    if (ctx.train?.start?.({ workout: p.workout, from: '#/workouts' }) !== true) ctx.ui?.toast?.(t('err.generic'), { kind: 'warn' });
    return;
  }
  if (p.kind === 'session') {
    if (ctx.combo?.start?.(p.workout) !== true && !ctx.combo?.active) ctx.router?.go?.(`#/combo/${encodeURIComponent(p.id)}`);
    return;
  }
  if (p.kind === 'bike') {
    try {
      ctx.setGoal?.(workoutGoal(p.workout));   // the recorder's next ride and goals.ride
    } catch (err) {
      console.error('[again] goal', err);
    }
    ctx.router?.go?.('#/ride');
    ctx.ui?.toast?.(t('wo.my.next', { name: p.workout?.name ?? '' }));
    return;
  }
  if (p.kind === 'ride') {
    ctx.router?.go?.('#/ride');
    return;
  }
  if (p.kind === 'outdoorW') {
    ctx.router?.go?.(`#/outdoor?w=${encodeURIComponent(p.id)}`);
    return;
  }
  try { globalThis.localStorage?.setItem('momentum.outdoorSport', sportOf(p.sport)); } catch { /* private mode */ }
  ctx.router?.go?.('#/outdoor');
}

/**
 * Train's "Do it again" section; empty (no room taken) until there is something to do again.
 * @param {object} ctx
 * @param {{ chips?: boolean }} [opts] 3.5 (D51, UX §7.64): one row of ▶ chips (no "Last: …" line) — Train's
 * @returns {{ el: HTMLElement, update: (records: object[]) => void }}
 */
export function createDoAgain(ctx, { chips = false } = {}) {
  const { h, icon } = ctx.dom;
  const el = h('div', { class: 'hub-cards' });
  let key = '';
  return {
    el,
    update(records) {
      const picks = recentPicks(records, { lookups: planLookups(ctx), sessions: combosOf(ctx), settings: ctx.settings });
      const now = Date.now();
      const looks = picks.map((p) => ({ p, ...pickLook(p) }));
      const k = JSON.stringify(looks.map((x) => [x.p.key, x.name, x.p.at]));
      if (k === key) return;
      key = k;
      if (!looks.length) {
        el.replaceChildren();
        return;
      }
      if (chips) {   // 3.5: a chip each — its kind's icon in its family's colour, its name, ▶
        el.replaceChildren(h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-again' },
          h('div', { class: 'wt-sec__head' }, h('h2', { class: 'overline wt-sec__title', id: 'wt-again' }, t('again.title'))),
          h('div', { class: 'tr-chips' }, looks.map(({ p, name, icon: ic, fam }) => h('button', {
            class: 'tr-chip again-chip', type: 'button', dataset: { fk: `again-${p.key}` },
            'aria-label': t('again.aria', { name }), onClick: () => startPick(ctx, p) },
          h('span', { class: 'tr-chip__ic', 'aria-hidden': 'true', dataset: { fam } }, icon(ic)),
          h('span', { class: 'tr-chip__name' }, name),
          h('span', { class: 'tr-chip__play', 'aria-hidden': 'true' }, icon('play', 'ic--fill')))))));
        return;
      }
      el.replaceChildren(h('section', { class: 'wt-sec', 'aria-labelledby': 'wt-again' },
        h('div', { class: 'wt-sec__head' }, h('h2', { class: 'overline wt-sec__title', id: 'wt-again' }, t('again.title'))),
        h('div', { class: 'list' }, looks.map(({ p, name, icon: ic, fam }) => h('button', {
          class: 'list-row wt-nav again-row', type: 'button', dataset: { fk: `again-${p.key}` },
          'aria-label': t('again.aria', { name }), onClick: () => startPick(ctx, p) },
        h('span', { class: 'wt-thumb wt-thumb--icon', 'aria-hidden': 'true', dataset: { fam } }, icon(ic)),
        h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, name),
          h('span', { class: 'list-row__sub' }, t('again.last', { day: fmtDayLabel(p.at, now) }))),
        h('span', { class: 'again-row__play', 'aria-hidden': 'true' }, icon('play', 'ic--fill')))))));
    },
  };
}
