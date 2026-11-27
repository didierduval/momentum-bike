// Ride home's coach pick card (1.3; UX §7.27, §5.1.1, §9.18; ARCHITECTURE §10 D23): what js/ride/coach.js picks for
// today in one card — the level, the workout and its length, the reason in one line — with "Ride this" (the workout
// becomes the next ride's goal) and "Not today" (hidden until tomorrow: kv 'coachHiddenDay'). ride-home.js owns the
// page and hands over its rides; this module builds the card and places it like the 1.1 cards (D16): after them,
// under the greeting, or after the bike card while it is connecting, connected or asleep. Node imports it for
// coachCopy() and readCoachMemory() (tests/coach.test.mjs).

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { localDayKey } from '../ride/metrics.js';
import { coachHidden, coachPick } from '../ride/coach.js';
import { workoutGoal, workoutSec } from '../core/workouts.js';

/** kv key: the local day ('YYYY-MM-DD') "Not today" was tapped on. Per device, never in a backup (like D16's). */
export const COACH_KV = Object.freeze({ hiddenDay: 'coachHiddenDay' });

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The card's words (UX §9.18): "Easy today · Recovery ride · 15 min" and the reason line.
 * @param {ReturnType<typeof coachPick>|null} pick
 * @returns {{ pick: string, why: string, name: string } | null}
 */
export function coachCopy(pick) {
  if (!pick?.workout || !pick.reason?.key) return null;
  const min = Math.round(workoutSec(pick.workout) / 60);
  return {
    pick: t('coach.pick', { level: t(`coach.level.${pick.level}`), name: pick.workout.name, min }),
    why: t(pick.reason.key, pick.reason.params ?? {}),
    name: pick.workout.name,
  };
}

/**
 * "Not today" in kv: { hiddenDay } — a 'YYYY-MM-DD' local day, or null when missing, malformed or unreadable
 * (private mode: the card then simply shows).
 * @param {{ kv?: { get: Function } }|null} db ctx.db
 * @returns {Promise<{ hiddenDay: string|null }>}
 */
export async function readCoachMemory(db) {
  try {
    const day = await db?.kv?.get(COACH_KV.hiddenDay, null);
    return { hiddenDay: typeof day === 'string' && DAY_RE.test(day) ? day : null };
  } catch {
    return { hiddenDay: null };
  }
}

function quiet(run, what) {
  try {
    Promise.resolve(run()).catch((err) => console.error(`[coach] ${what} failed`, err));
  } catch (err) {
    console.error(`[coach] ${what} failed`, err);
  }
}

/**
 * The card on Ride home. render(rides) builds, swaps or drops it — rides once loaded, render() again for a new day,
 * new settings or a new goal; move() puts it back after `after()` when the bike card changes state; destroy() stops.
 * Nothing shows before both the rides and the kv memory are in, so a pick never flashes for an empty history
 * (ride-home.js hands the rides over only once rides.list() has read them).
 * @param {object} ctx view context (js/app.js)
 * @param {{ after: () => Element, rideActive: () => boolean, nextGoal: () => object|null,
 *   swap: (oldEl: Element, newEl: Element) => void, drop: (el: Element) => void, now?: () => number }} opts
 *   after: the element the card follows (the last 1.1 card, else the greeting or the bike card); nextGoal: the goal
 *   the next ride takes; swap / drop: ride-home's own, so the keyboard focus moves as with the 1.1 cards
 * @returns {{ render: (rides?: object[]) => void, move: () => void, destroy: () => void, readonly el: Element|null }}
 */
export function createCoachCard(ctx, { after, rideActive, nextGoal, swap, drop, now = Date.now }) {
  const st = { alive: true, memory: null, rides: null, el: null, key: '', pick: null };

  const act = {
    ride: () => {
      const pick = st.pick;
      if (!pick) return;
      const goal = workoutGoal(pick.workout);
      // setGoal() gives the recorder this goal too (a Today chip may have given it one) and saves goals.ride
      quiet(() => (typeof ctx.setGoal === 'function' ? ctx.setGoal(goal) : ctx.saveSettings?.({ goals: { ride: goal } })),
        'setting the goal');
      ctx.ui?.toast?.(t('coach.set', { name: pick.workout.name }));
      render();   // 'taken': Today's ride shows the workout now, so the card goes
    },
    notToday: () => {
      if (!st.memory) return;
      const day = localDayKey(now());
      st.memory = { ...st.memory, hiddenDay: day };   // kv: hidden for the rest of this local day
      quiet(() => ctx.db?.kv?.set(COACH_KV.hiddenDay, day), 'hiding the coach pick');
      render();
    },
  };

  const build = (copy) => h('section', { class: 'card coach', 'aria-labelledby': 'coach-title' },
    h('span', { class: 'coach__ic', 'aria-hidden': 'true' }, icon('sparkle')),
    h('div', { class: 'coach__text' },
      h('h2', { class: 'overline', id: 'coach-title' }, t('coach.title')),
      h('p', { class: 'coach__pick', id: 'coach-pick' }, copy.pick),
      h('p', { class: 'coach__why' }, copy.why)),
    // the bike card holds the view's one primary (UX §4.2), so "Ride this" is a secondary .btn, as "Back up now" is
    h('div', { class: 'coach__actions' },
      h('button', { class: 'btn btn--sm', type: 'button', dataset: { fk: 'coach-ride' },
        'aria-describedby': 'coach-pick', onClick: act.ride }, t('coach.ride')),
      h('button', { class: 'btn btn--ghost btn--sm', type: 'button', dataset: { fk: 'coach-later' },
        onClick: act.notToday }, t('coach.notToday'))));

  const place = (el) => {
    const old = st.el;
    st.el = el || null;
    if (old && el) swap(old, el);
    else if (old) drop(old);
    else if (el) after()?.after(el);
  };

  function render(rides) {
    if (Array.isArray(rides)) st.rides = rides;
    if (!st.alive || !st.memory || !st.rides) return;
    const at = now();
    const settings = ctx.settings ?? {};
    let pick = null;
    try {
      pick = coachPick({ rides: st.rides, settings, now: at, t });
    } catch (err) {
      console.error('[coach] pick failed', err);
    }
    const hidden = coachHidden({ pick, rides: st.rides, settings, now: at, hiddenDay: st.memory.hiddenDay,
      rideActive: rideActive(), nextGoal: nextGoal() });
    const copy = hidden ? null : coachCopy(pick);
    const key = copy ? JSON.stringify([pick.level, pick.workout.id, copy]) : '';
    st.pick = copy ? pick : null;
    if (key === st.key) return;
    st.key = key;
    place(copy && build(copy));
  }

  const move = () => {
    const el = st.el;
    const anchor = after();
    if (!el || !anchor || anchor === el || anchor.nextElementSibling === el) return;
    const active = globalThis.document?.activeElement;
    const had = !!(active && el.contains(active));
    anchor.after(el);
    if (had) active.focus?.({ preventScroll: true });   // a move must not drop the keyboard focus
  };

  readCoachMemory(ctx.db).then((memory) => {
    if (!st.alive) return;
    st.memory = memory;
    render();
  });

  return {
    render,
    move,
    destroy() { st.alive = false; },
    get el() { return st.el; },
  };
}
