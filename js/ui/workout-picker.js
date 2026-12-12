// Guided workouts — choosing one and looking back (1.3, UX §5.1.5, §5.4.2, §7.24): the "Workout…" chip and the
// chosen workout on Ride home's Today's ride card, the Workouts sheet (the 11 library workouts and your own, with the
// knob range worked out from your usual level; a tap shows the steps, grouped where they repeat, and "Ride this
// workout"), and the summary / ride detail card ("Pyramid · completed", "Pyramid · stopped at step 9 of 15" with the
// steps ridden). Choosing saves goals.ride = workoutGoal(w) through ctx.setGoal(); the next ride takes it. Pure helpers
// are exported for tests/guided-workouts-ui.test.mjs; nothing touches the DOM at import time.

import * as dom from './dom.js';
import { t } from './strings.js';
import { fmtDuration, fmtRange, isNum } from '../core/format.js';
import { LIMITS } from '../core/settings.js';
import {
  library, resolveWorkout, stepAt, validateWorkout, workoutGoal, workoutRange, workoutSec,
} from '../core/workouts.js';
import { profileSegments } from './workout-panel.js';

const MAX_REPEAT_PERIOD = 6;   // steps in one repeated group ("8 × Work 0:20 · Rest 0:10")
/**
 * Where "Open Workouts" of the empty My workouts list goes (2.1, PLAN §5: your bike workouts live in the Workouts tab,
 * their Settings rows are gone): Workouts › My workouts.
 */
export const WORKOUTS_MINE = '#/workouts?section=mine';

// ---- pure helpers ----------------------------------------------------------------------------------------------

/**
 * The rider's usual knob level and the knob's scale (settings.bike.level / levels): what library offsets resolve
 * against (D20).
 * @param {object|null} settings
 * @returns {{ base: number, levels: number }}
 */
export function usualLevel(settings) {
  const levels = Number.isInteger(settings?.bike?.levels) ? settings.bike.levels : 16;
  const base = isNum(settings?.bike?.level) ? Math.min(levels, Math.max(1, Math.round(settings.bike.level))) : 8;
  return { base, levels };
}

const rangeText = (r) => (r ? (r[0] === r[1] ? String(r[0]) : fmtRange(r[0], r[1])) : null);

/**
 * A workout's numbers for lists: whole minutes, the intensity word, the knob range against the usual level ("7–12",
 * "9" when it never changes, null without levels) and the cadence range ("75–100", null without targets).
 * @param {object} w Workout
 * @param {{ base: number, levels: number }} env usualLevel()
 * @returns {{ minutes: number, intensity: string, knob: string|null, cadence: string|null }}
 */
export function workoutFacts(w, env) {
  const r = workoutRange(w, env);
  return {
    minutes: Math.round(workoutSec(w) / 60),
    intensity: t(`wo.intensity.${w?.intensity ?? 'steady'}`),
    knob: rangeText(r.level),
    cadence: rangeText(r.cadence),
  };
}

/** "32 min · Hard · knob 7–12 · 75–100 rpm" (the Workouts sheet's rows). @param {object} w @param {object} env */
export function workoutMeta(w, env) {
  const f = workoutFacts(w, env);
  return t('wo.meta', { n: f.minutes, intensity: f.intensity, knob: f.knob, cadence: f.cadence });
}

/**
 * The Today's ride option for a workout goal (UX §5.1.5): the workout icon, "Pyramid · 32 min" and "Hard · knob 7–12 ·
 * 75–100 rpm"; null for any other goal (the card's own wording applies).
 * @param {object|null} goal RideGoal
 * @param {object|null} settings
 * @returns {{ icon: string, zone: null, title: string, sub: string, workoutId: string } | null} workoutId: a tap on
 *   the option opens the Workouts sheet at this workout's steps
 */
export function workoutOption(goal, settings) {
  const w = goal?.type === 'workout' ? goal.workout : null;
  if (!w?.steps?.length) return null;
  const f = workoutFacts(w, usualLevel(settings));
  return { icon: 'workout', zone: null, title: t('wo.today', { name: w.name, n: f.minutes }),
    sub: t('wo.todaySub', { intensity: f.intensity, knob: f.knob, cadence: f.cadence }), workoutId: w.id };
}

const sameStep = (a, b) => a.kind === b.kind && a.sec === b.sec && a.level === b.level && a.offset === b.offset
  && (a.cadence?.[0] ?? null) === (b.cadence?.[0] ?? null) && (a.cadence?.[1] ?? null) === (b.cadence?.[1] ?? null);

/**
 * Steps grouped where they repeat, so a long workout reads short: Tabata is warm-up · 8 × (work, rest) · rest ·
 * 8 × (work, rest) · cool-down. At each step the repeat covering the most steps wins (a pattern of up to 6 steps
 * seen at least twice in a row; the shorter pattern on a tie).
 * @param {object[]} steps
 * @returns {{ times: number, steps: object[], first: number }[]} first = index of the group's first step
 */
export function stepGroups(steps) {
  const list = Array.isArray(steps) ? steps : [];
  const out = [];
  let i = 0;
  while (i < list.length) {
    let best = { p: 1, times: 1 };
    for (let p = 1; p <= MAX_REPEAT_PERIOD && i + 2 * p <= list.length; p += 1) {
      let times = 1;
      while (i + (times + 1) * p <= list.length
        && list.slice(i + times * p, i + (times + 1) * p).every((s, k) => sameStep(s, list[i + k]))) times += 1;
      if (times >= 2 && p * times > best.p * best.times) best = { p, times };
    }
    const span = best.times >= 2 ? best.p : 1;
    out.push({ times: best.times >= 2 ? best.times : 1, steps: list.slice(i, i + span), first: i });
    i += span * (best.times >= 2 ? best.times : 1);
  }
  return out;
}

/**
 * One row of the step list: "Work · 2:00 · knob 12 · 60–70 rpm" as cells.
 * @param {object} step a resolved step
 * @returns {{ kind: string, time: string, knob: string, cadence: string }}
 */
export function stepCells(step) {
  const cad = Array.isArray(step?.cadence) ? step.cadence : null;
  return {
    kind: t(`wo.kind.${step?.kind ?? 'work'}`),
    time: fmtDuration(step?.sec),
    knob: isNum(step?.level) ? t('wo.cell.knob', { n: step.level }) : t('wo.cell.knobAny'),
    cadence: cad ? t('wo.cadence', { low: cad[0], high: cad[1] }) : t('wo.cell.cadenceAny'),
  };
}

/**
 * The summary / detail card of a workout ride (UX §5.4.2): "Pyramid · completed" or "Pyramid · stopped at step 9 of
 * 15", "21:30 of 32:00", and the steps ridden for the profile bar. Null for other rides.
 * @param {object|null} ride a saved ride (goal.workout is the resolved workout the ride followed)
 * @returns {null | { completed: boolean, line: string, time: string, index: number, count: number,
 *   segments: { grow: number, h: number, done: boolean, current: boolean, p: number }[] }}
 */
export function workoutSummary(ride) {
  // a saved ride is read back through the model's checks (an imported backup may hold anything; levels up to the
  // largest knob, as the recorder keeps them)
  const w = ride?.goal?.type === 'workout' ? validateWorkout(ride.goal.workout, { levels: LIMITS.levels.max }) : null;
  if (!w) return null;
  const moving = isNum(ride.summary?.movingSec) ? ride.summary.movingSec : 0;
  const total = workoutSec(w);
  const at = stepAt(w, moving);
  const completed = at.done;
  const name = typeof w.name === 'string' && w.name.trim() ? w.name.trim() : t('wo.sum.title');
  const segments = profileSegments(w.steps).map((s, i) => ({
    ...s,
    done: completed || i < at.index,
    current: !completed && i === at.index,
    p: !completed && i === at.index && at.step?.sec > 0 ? (moving - at.startSec) / at.step.sec : 0,
  }));
  return {
    completed,
    line: completed ? t('wo.sum.completed', { name })
      : t('wo.sum.stopped', { name, n: at.index + 1, count: at.count }),
    time: t('wo.sum.time', { done: fmtDuration(Math.min(moving, total)), total: fmtDuration(total) }),
    index: at.index,
    count: at.count,
    segments,
  };
}

// ---- Today's ride: the chip ---------------------------------------------------------------------------------------

/**
 * The "Workout…" chip at the end of the Today's ride chip row (pressed while the goal is a workout); a tap opens the
 * Workouts sheet.
 * @param {object} ctx
 * @param {{ goal: object|null, track?: (close: Function) => void }} opts track: the home view keeps the close
 * @returns {HTMLButtonElement}
 */
export function workoutChip(ctx, { goal = null, track = null } = {}) {
  const pressed = goal?.type === 'workout';
  return dom.h('button', {
    class: 'chip', type: 'button', 'aria-pressed': String(pressed), 'aria-haspopup': 'dialog',
    dataset: { fk: 'chip-workout' },
    onClick: () => {
      const close = openWorkoutsSheet(ctx, { workoutId: pressed ? goal.workout.id : null });
      track?.(close);
    },
  }, t('wo.chip'));
}

// ---- the Workouts sheet -------------------------------------------------------------------------------------------

/**
 * The Workouts sheet (UX §5.1.5): the library and your own workouts; a tap shows one workout's steps in the same sheet
 * with "Ride this workout" (ctx.setGoal(workoutGoal(w)), then it closes). `workoutId` opens that workout's steps.
 * @param {object} ctx
 * @param {{ workoutId?: string|null }} [opts]
 * @returns {(reason?: string) => void} close
 */
export function openWorkoutsSheet(ctx, { workoutId = null } = {}) {
  const h = dom.h;
  const icon = dom.icon;
  const env = usualLevel(ctx.settings);
  const lib = library(t).filter(Boolean);
  const mine = Array.isArray(ctx.settings?.training?.custom) ? ctx.settings.training.custom : [];
  const chosen = ctx.recorder?.goal?.type === 'workout' ? ctx.recorder.goal.workout?.id
    : ctx.settings?.goals?.ride?.type === 'workout' ? ctx.settings.goals.ride.workout?.id : null;
  const listView = h('div', { class: 'wo-pick' });
  const detailView = h('div', { class: 'wo-detail', hidden: true });
  const rideBtn = h('button', { class: 'btn btn--primary btn--xl', type: 'button', hidden: true },
    icon('play', 'ic--fill'), t('wo.sheet.ride'));
  const rows = new Map();
  let current = null;
  let close = null;

  const row = (w) => {
    const btn = h('button', { class: 'list-row', type: 'button', dataset: { workout: w.id },
      'aria-current': w.id === chosen ? 'true' : null },
    h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, w.name),
      h('span', { class: 'list-row__sub' }, workoutMeta(w, env))),
    w.id === chosen && h('span', { class: 'list-row__value' }, t('wo.sheet.chosen')),
    icon('chevron-right', 'list-row__chev'));
    btn.addEventListener('click', () => showDetail(w));
    rows.set(w.id, btn);
    return btn;
  };

  const mineBlock = mine.length
    ? h('div', { class: 'list' }, mine.map(row))
    : h('div', { class: 'wo-pick__empty' }, h('p', null, t('wo.sheet.mineEmpty')),
      h('button', { class: 'btn btn--text', type: 'button', onClick: () => {
        close?.('workouts');
        ctx.router?.go?.(WORKOUTS_MINE);   // Workouts › My workouts, where your bike workouts are made (2.1)
      } }, t('wo.sheet.openSettings')));
  listView.append(
    h('p', { class: 'sheet__lead' }, t('wo.sheet.lead')),
    h('h3', { class: 'list__title' }, t('wo.sheet.library')),
    h('div', { class: 'list' }, lib.map(row)),
    h('h3', { class: 'list__title' }, t('wo.sheet.mine')),
    mineBlock);

  const showList = () => {
    detailView.hidden = true;
    rideBtn.hidden = true;
    listView.hidden = false;
    const from = current;
    current = null;
    (from ? rows.get(from.id) : null)?.focus();
  };

  function showDetail(w) {
    current = w;
    const resolved = resolveWorkout(w, env);
    const f = workoutFacts(w, env);
    const back = h('button', { class: 'btn btn--text wo-detail__back', type: 'button', onClick: showList },
      icon('chevron-left'), t('wo.sheet.back'));
    const more = h('button', { class: 'icon-btn wo-detail__more', type: 'button', 'aria-label': t('wt.menu'),
      'aria-haspopup': 'dialog', dataset: { fk: 'wo-menu' },   // 2.3.4: Share · QR code
      onClick: () => openShareMenu(ctx, { title: w.name, kind: 'b', workout: w }) }, icon('more'));
    const bar = h('div', { class: 'wo__bar wo__bar--preview', 'aria-hidden': 'true' },
      profileSegments(resolved.steps).map((s) => h('i', { class: 'wo__seg', style: { flexGrow: String(s.grow), '--h': String(s.h) } })));
    const groups = stepGroups(resolved.steps).map((g) => {
      const lines = g.steps.map((s) => {
        const c = stepCells(s);
        return h('li', { class: 'wo-steps__row' }, h('span', { class: 'wo-steps__kind' }, c.kind),
          h('span', { class: 'wo-steps__time u-num' }, c.time), h('span', { class: 'wo-steps__knob' }, c.knob),
          h('span', { class: 'wo-steps__cad' }, c.cadence));
      });
      if (g.times < 2) return lines;
      return h('li', { class: 'wo-steps__group' }, h('span', { class: 'wo-steps__times' }, t('wo.sheet.repeat', { n: g.times })),
        h('ul', { class: 'wo-steps' }, lines));
    }).flat();
    const titleId = `wo-detail-${w.id}`;
    detailView.replaceChildren(...[
      h('div', { class: 'wo-detail__head' }, back, w.source !== 'plan' && more),
      h('h3', { class: 'wo-detail__title', id: titleId, tabindex: '-1' }, w.name),
      w.note && h('p', { class: 'wo-detail__note' }, w.note),
      h('p', { class: 'wo-detail__meta' }, t('wo.sheet.detailMeta', { n: f.minutes, intensity: f.intensity,
        steps: t('wo.sheet.steps', { n: w.steps.length }) })),
      bar,
      h('ul', { class: 'wo-steps', 'aria-labelledby': titleId }, groups),
      w.steps.some((s) => isNum(s.offset)) && h('p', { class: 'field__hint' }, t('wo.sheet.base', { n: env.base })),
    ].filter(Boolean));   // replaceChildren() would write "false"
    listView.hidden = true;
    detailView.hidden = false;
    rideBtn.hidden = false;
    detailView.closest('.sheet__body')?.scrollTo?.({ top: 0 });
    detailView.querySelector('.wo-detail__title')?.focus();
  }

  rideBtn.addEventListener('click', () => {
    if (!current) return;
    const goal = workoutGoal(current);   // unresolved: the ride resolves it against the usual level when it starts
    try {
      // ctx.setGoal(): the recorder's next ride and settings.goals.ride (remembered even if a ride refuses it)
      if (typeof ctx.setGoal === 'function') ctx.setGoal(goal);
      else Promise.resolve(ctx.saveSettings?.({ goals: { ride: goal } })).catch(() => {});
    } catch (err) {
      console.error('[workouts] choosing failed', err);
    }
    close?.('chosen');
  });

  close = dom.sheet([listView, detailView], { title: t('wo.sheet.title'), cls: 'sheet--workouts', actions: rideBtn });
  // the chosen workout's steps first; a workout from elsewhere (a plan, the coach pick) is shown from the goal itself
  const goalWorkout = ctx.settings?.goals?.ride?.type === 'workout' ? ctx.settings.goals.ride.workout : null;
  const start = workoutId ? [...lib, ...mine].find((w) => w.id === workoutId)
    ?? (goalWorkout?.id === workoutId ? goalWorkout : null) : null;
  if (start) showDetail(start);
  return close;
}


/**
 * 2.3.4: the ⋯ of a bike workout or a plan: Share (a link) and QR code, through ./share.js (loaded on the tap).
 * @param {object} ctx
 * @param {{ title: string, kind: 'b'|'p', workout?: object, planId?: string }} what
 */
export function openShareMenu(ctx, { title, kind, workout = null, planId = null }) {
  const h = dom.h;
  let close = () => {};
  const go = (qr) => {
    close('done');
    import('./share.js').then((m) => m.shareRide(ctx, { kind, workout, planId, qr })).catch((err) => {
      console.warn('[share] not loaded', err);
      ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
    });
  };
  const row = (fk, name, label, qr) => h('button', { class: 'list-row', type: 'button', dataset: { fk },
    onClick: () => go(qr) }, dom.icon(name, 'list-row__ic'), h('span', { class: 'list-row__main' },
    h('span', { class: 'list-row__title' }, t(label))));
  close = (ctx.ui?.sheet ?? dom.sheet)(h('div', { class: 'list' }, row(`${kind}-share`, 'share', 'share.action', false),
    row(`${kind}-qr`, 'qr', 'qr.show', true)), { title, cls: 'sheet--wp-menu' });
  return close;
}

// ---- the summary / detail card ------------------------------------------------------------------------------------

/**
 * The workout card of the summary and the ride detail (UX §5.4.2 item 3b): "Pyramid · stopped at step 9 of 15", the
 * workout's profile with the steps ridden filled, "21:30 of 32:00". Null for other rides.
 * @param {object} ride
 * @returns {HTMLElement|null}
 */
export function workoutSummaryCard(ride) {
  const m = workoutSummary(ride);
  if (!m) return null;
  const h = dom.h;
  const id = `wo-sum-${String(ride.id ?? 'ride').replace(/[^A-Za-z0-9_-]/g, '')}`;
  return h('section', { class: 'card wo-sum', 'aria-labelledby': id },
    h('header', { class: 'card__head' }, h('h2', { class: 'card__title', id }, t('wo.sum.title'))),
    h('p', { class: 'wo-sum__line' }, dom.icon(m.completed ? 'check' : 'workout'), h('span', null, m.line)),
    h('div', { class: 'wo__bar wo__bar--sum', 'aria-hidden': 'true' }, m.segments.map((s) => h('i', {
      class: ['wo__seg', s.done && 'is-done', s.current && 'is-current'],
      style: { flexGrow: String(s.grow), '--h': String(s.h), '--p': s.current ? s.p.toFixed(3) : null },
    }))),
    h('p', { class: 'wo-sum__time u-num' }, m.time));
}
