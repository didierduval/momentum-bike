// What pedalling starts (3.14; UX_SPEC §7.70, ARCHITECTURE §10 D56). The recorder asks first (js/ride/recorder.js):
// after 4 pedalling seconds ('autostart-ask') this sheet says what will start, with big buttons and no typing —
//   · the part a running session is on, when it is the bike ("Part 1 of 3");
//   · else today's planned session that starts on the bike, or today's bike workout or ride while the Bike page has
//     no goal;
//   · else a ride with the Bike page's goal.
// A tap starts it at once; with no tap it starts after 6 more seconds of pedalling ('autostart-due': the same choice,
// made before the ride begins, so a session's part gets its goal frozen and its record tagged). "Just a ride", the
// rider's other sessions that start on the bike (at most 2) and Not now (nothing until the pedals rest 10 s; Start ride
// still works) are there too, and closing the sheet is Not now. Whatever the choice, the ride begins at the first
// pedalling second. In the Android app with the screen off nobody sees the question: the ride starts after 10 s as
// planned and the live notification follows it. Since 3.14.1 Settings › Bike rides sets how (settings.ride, autoStartPlan): the
// seconds before the question and to answer it; "Ask, and wait for my tap" (no countdown, nothing starts by itself)
// and "Start without asking" (no sheet: the first choice starts at once). Browser module: nothing runs at import time;
// app.js wires it.

import * as dom from './dom.js';
import { goalText, t } from './strings.js';
import { dayKeyOf } from '../core/activity.js';
import { autoStartPlan } from '../core/settings.js';
import { runDef } from '../core/combo.js';
import { itemDone, itemsOn } from '../core/my-plans.js';
import { workoutGoal } from '../core/workouts.js';
import { currentPart } from '../train/run-cursor.js';
import { combosOf, comboSub, partName } from './combo-run.js';
import { itemName, planLookups, plansOf } from './up-next.js';

/** At most this many other sessions are offered. */
export const MORE_SESSIONS = 2;

/**
 * 3.14.1 Settings › Bike rides › Start automatically when I pedal: the row's line, what is set ("Asks after 4 s of pedalling,
 * then starts by itself 6 s later.").
 * @param {unknown} ride settings.ride
 * @returns {string}
 */
export function autoStartLine(ride) {
  const plan = autoStartPlan(ride);
  if (!plan.on) return t('set.riding.autoStart.line.off');
  return t(`set.riding.autoStart.line.${plan.mode}`, { after: plan.afterSec, wait: plan.waitSec });
}

const isFree = (goal) => !goal || goal.type === 'free' || !(Number(goal.value) > 0);
const itemGoal = (item) => (item.type === 'ride' ? { type: 'time', value: item.sec, zone: null } : workoutGoal(item.workout));
const firstWorkoutId = (def) => def?.parts?.[0]?.workout?.id ?? null;
const PART_PHASES = new Set(['ready', 'transition', 'part']);

/**
 * What an automatic start offers (pure): `first` — the big button, and what starts with no tap — and `more`.
 * @param {{ cursor?: object|null, today?: object[], sessions?: { combo: object, def: object, lastAt?: number }[],
 *   goal?: object|null }} input `cursor` the running session's (ctx.combo.cursor), `today` today's open plan items
 *   (live items, plan order), `sessions` the rider's sessions that can start and start on the bike (bikeSessions),
 *   `goal` the Bike page's goal
 * @returns {{ first: object, more: object[] }} each { kind: 'part', armed } (armed: the part already set its goal),
 *   { kind: 'session', combo, def }, { kind: 'item', item, goal } or { kind: 'ride' }
 */
export function startChoices({ cursor = null, today = [], sessions = [], goal = null } = {}) {
  const running = !!cursor && cursor.phase !== 'done';
  const ride = { kind: 'ride' };
  let first = ride;
  if (running) {
    if (currentPart(cursor)?.kind === 'bike' && PART_PHASES.has(cursor.phase)) {
      first = { kind: 'part', armed: cursor.phase === 'part' };
    }
  } else {
    for (const item of Array.isArray(today) ? today : []) {
      const s = item?.type === 'session' ? sessions.find((x) => x.combo?.id === item.workout?.id) : null;
      if (s) {
        first = { kind: 'session', combo: s.combo, def: s.def };
        break;
      }
      if ((item?.type === 'bike' && item.workout) || (item?.type === 'ride' && item.sec > 0)) {
        if (isFree(goal)) first = { kind: 'item', item, goal: itemGoal(item) };
        break;   // the Bike page's own goal wins over a plan's ride
      }
    }
  }
  // an armed part is this ride already: no "Just a ride"; while a session runs, no other session can start
  const more = first.kind === 'ride' || first.armed ? [] : [ride];
  if (!running) {
    const wid = goal?.type === 'workout' ? goal.workout?.id ?? null : null;
    const mine = (s) => (wid !== null && firstWorkoutId(s.def) === wid ? 1 : 0);   // it begins with the Bike page's workout
    const others = sessions.filter((s) => s.combo?.id !== first.combo?.id)
      .sort((a, b) => mine(b) - mine(a) || (b.lastAt ?? 0) - (a.lastAt ?? 0));
    for (const s of others.slice(0, MORE_SESSIONS)) more.push({ kind: 'session', combo: s.combo, def: s.def });
  }
  return { first, more };
}

/**
 * The rider's sessions that can start and begin on the bike, each with when it was last done (records' combo.sid).
 * @param {object} ctx
 * @param {object[]} [records]
 */
export function bikeSessions(ctx, records = []) {
  const last = new Map();
  for (const r of Array.isArray(records) ? records : []) {
    const sid = r?.combo?.sid;
    if (typeof sid === 'string' && Number.isFinite(r.startedAt) && !(last.get(sid) >= r.startedAt)) last.set(sid, r.startedAt);
  }
  const lookups = planLookups(ctx);
  const out = [];
  for (const combo of combosOf(ctx)) {
    const def = runDef(combo, lookups, { defaults: ctx?.settings?.strength ?? {} });
    if (def?.parts?.[0]?.kind === 'bike') out.push({ combo, def, lastAt: last.get(combo.id) ?? 0 });
  }
  return out;
}

/**
 * Today's plan items not done yet, in plan order.
 * @param {object} ctx
 * @param {object[]} records
 * @param {number} now
 */
export function todaysItems(ctx, records, now) {
  const lookups = planLookups(ctx);
  return itemsOn(plansOf(ctx), dayKeyOf(now), lookups).map((x) => x.item)
    .filter((item) => item && !itemDone(item, records, now));
}

/**
 * A choice in words: its big line and the line under it.
 * @param {object} ctx
 * @param {object} choice
 * @param {{ primary?: boolean }} [opts]
 * @returns {{ name: string, meta: string, icon: string }}
 */
export function choiceWords(ctx, choice, { primary = false } = {}) {
  const units = ctx?.settings?.units === 'imperial' ? 'imperial' : 'metric';
  if (choice?.kind === 'part') {
    const c = ctx?.combo?.cursor;
    const part = currentPart(c);
    const of = t('combo.part', { n: (c?.index ?? 0) + 1, count: c?.count ?? 1 });
    return { name: partName(part), meta: c?.def?.name ? `${of} · ${c.def.name}` : of, icon: 'bike' };
  }
  if (choice?.kind === 'session') {
    return { name: choice.combo?.name || t('combo.untitled'), meta: `${t('combo.title')} · ${comboSub(ctx, choice.combo)}`,
      icon: 'workout' };
  }
  if (choice?.kind === 'item') return { name: itemName(choice.item), meta: t('auto.today'), icon: 'calendar' };
  const goal = ctx?.recorder?.goal ?? ctx?.settings?.goals?.ride ?? null;
  return { name: t(primary ? 'auto.ride' : 'auto.justRide'), meta: goalText(goal, { units }), icon: 'bike' };
}

/**
 * Start a choice: the session part or the session first (it sets the bike part's goal while the recorder is still
 * idle), a planned ride's goal, then the ride the recorder asked about — from its first pedalling second.
 * @returns {boolean} whether the ride started
 */
export function startChoice(ctx, recorder, choice) {
  const at = recorder.autoStartPending?.since;   // the part began with the ride: its record is the part's
  try {
    if (choice?.kind === 'part' && !choice.armed) ctx.combo?.startPart?.({ at });
    else if (choice?.kind === 'session') ctx.combo?.start?.(choice.combo, { at });
    else if (choice?.kind === 'item') ctx.setGoal?.(choice.goal);
  } catch (err) {
    console.warn('[auto-start] choice', err);   // the ride still starts: no pedalling second is lost
  }
  return recorder.confirmAutoStart() === true;
}

/**
 * Wire the question to the recorder (app.js, once): the sheet on 'autostart-ask', the default choice on
 * 'autostart-due', closed on 'autostart-drop' or when a ride starts.
 * @param {object} ctx app context (combo, settings, library, setGoal, recorder)
 * @param {{ recorder: object, records?: () => object[], unlock?: () => void, now?: () => number,
 *   ui?: { h: Function, icon: Function, sheet: Function } }} deps ui: js/ui/dom.js (tests pass their own)
 * @returns {{ readonly open: boolean, close: () => void }}
 */
export function wireAutoStart(ctx, { recorder, records = () => [], unlock = () => {}, now = Date.now, ui = dom }) {
  let ask = null;   // { first, more, dueAt, close, timer, sub, fill, chosen }

  const finish = () => {
    const a = ask;
    ask = null;
    if (!a) return;
    clearInterval(a.timer);
    a.closing = true;
    a.close?.('done');
  };

  const choose = (choice, { tap = true } = {}) => {
    const a = ask;
    if (!a || a.chosen) return;
    a.chosen = true;
    if (tap) unlock();   // a tap: sounds may play
    finish();
    startChoice(ctx, recorder, choice);
  };

  const notNow = () => {
    if (!ask) return;
    finish();
    recorder.cancelAutoStart();
  };

  const left = (a) => Math.max(0, Math.ceil((a.dueAt - now()) / 1000));
  const paint = (a) => {
    if (a.dueAt === null) {   // it waits for a tap: no countdown
      a.sub.textContent = t('auto.subTap');
      return;
    }
    const n = left(a);
    a.sub.textContent = n > 0 ? t('auto.sub', { n }) : t('auto.subNow');
  };

  const open = ({ since, dueAt = null, mode = 'ask' }) => {
    finish();
    let choices;
    try {
      const list = records() ?? [];
      choices = startChoices({ cursor: ctx.combo?.active ? ctx.combo.cursor : null,
        today: todaysItems(ctx, list, now()), sessions: bikeSessions(ctx, list),
        goal: recorder.goal ?? ctx.settings?.goals?.ride ?? null });
    } catch (err) {
      console.warn('[auto-start] choices', err);
      choices = { first: { kind: 'ride' }, more: [] };
    }
    const a = { since, dueAt, ...choices, chosen: false, closing: false, close: null, timer: 0 };
    ask = a;
    if (mode === 'start') return;   // "Start without asking": no sheet — 'autostart-due' follows at once
    const button = (choice, primary) => {
      const w = choiceWords(ctx, choice, { primary });
      return ui.h('button', { class: ['btn', 'btn--block', 'as-choice', primary && 'btn--primary as-choice--first'],
        type: 'button', dataset: { kind: choice.kind }, onClick: () => choose(choice) },
      ui.icon(primary ? 'play' : w.icon, primary ? 'ic--fill as-choice__ic' : 'as-choice__ic'),
      ui.h('span', { class: 'as-choice__text' },
        ui.h('span', { class: 'as-choice__name' }, w.name),
        w.meta && ui.h('span', { class: 'as-choice__meta' }, w.meta)));
    };
    const first = button(a.first, true);
    if (dueAt !== null) {   // the button fills up until it starts by itself; waiting for a tap, it does not
      a.fill = ui.h('span', { class: 'as-choice__fill', 'aria-hidden': 'true' });
      first.prepend(a.fill);
      a.fill.style.setProperty('--as-ms', `${Math.max(0, dueAt - now())}ms`);
    }
    a.sub = ui.h('p', { class: 'as__sub', role: 'status' });
    paint(a);
    const body = [
      a.sub,
      ui.h('div', { class: 'as__choices' }, first, a.more.map((c) => button(c, false))),
      ui.h('button', { class: 'btn btn--ghost btn--block as__later', type: 'button', dataset: { kind: 'later' },
        onClick: () => notNow() }, t('auto.notNow')),
    ];
    a.close = ui.sheet(body, { title: t('auto.title'), cls: 'sheet--autostart', history: false, initialFocus: first,
      onClose: (reason) => {
        if (a.closing || ask !== a) return;
        if (reason === 'replaced') return;   // another sheet over it: the question goes on, and the ride starts
        notNow();   // swiped away, Back, Esc, the scrim: no ride
      } });
    if (dueAt !== null) a.timer = setInterval(() => paint(a), 250);
  };

  recorder.on('autostart-ask', (p) => {
    try {
      open(p ?? {});
    } catch (err) {
      console.warn('[auto-start] sheet', err);   // no sheet: it still starts as planned (unless it waits for a tap)
    }
  });
  // no tap in time (or "Start without asking"): the first choice — made while the recorder is still idle, so a
  // session's part is this ride
  recorder.on('autostart-due', () => {
    const a = ask;
    if (!a || a.chosen) return;
    choose(a.first, { tap: false });
  });
  recorder.on('autostart-drop', () => finish());
  recorder.on('state', (p) => {
    if (p?.state === 'riding') finish();
  });
  return {
    get open() { return ask !== null; },
    close: () => finish(),
  };
}
