// Guided workouts — the live panel (1.3, UX §5.2.10, §7.24): under the ride header, on every page of the live ride, a
// workout ride shows its step ("Work · 3 of 15"), the target knob ("Knob 12", with "now 11" after a manual −/+), the
// target cadence as the zone ride's cadence chip (on target ✓, too slow ▲, too fast ▼, with a short hysteresis), the
// step countdown, "Next: Rest · knob 7 · 85–95 rpm", the whole workout as a profile bar of its steps (height = knob
// level, done steps filled, the current one filling up) and the pedalling-beat switch; "Workout done" at the end.
// ride-live.js mounts it (createWorkoutPanel) and calls update() at its ≤ 4 Hz render and aria() every 5 s. Pure
// helpers are exported for tests/guided-workouts-ui.test.mjs; nothing touches the DOM at import time.

import * as dom from './dom.js';
import { t, tParts } from './strings.js';
import { DASH, fmtCountdown, isNum } from '../core/format.js';

/** Hysteresis of the cadence chip (UX §7.24; tests assert it): one recorded second per update. */
export const CADENCE_RULES = Object.freeze({
  leaveSamples: 3,     // 'on target' is left after 3 s outside the range widened by the margin …
  returnSamples: 2,    // … and regained after 2 s inside the range
  marginRpm: 2,
});

const C = CADENCE_RULES;
const clamp01 = (v) => (isNum(v) ? Math.min(1, Math.max(0, v)) : 0);
const range = (c) => (Array.isArray(c) && isNum(c[0]) && isNum(c[1]) ? c : null);

// ---- pure helpers ----------------------------------------------------------------------------------------------

/**
 * The cadence chip's state through a step: the first second decides; 'in' is left after 3 s more than 2 rpm outside
 * the range and regained after 2 s inside; 'below' and 'above' swap after 3 s on the other side. A new step (`key`)
 * starts over. A missing cadence counts as 0 rpm.
 * @returns {{ update(key: any, cadence: number|null, cadenceRange: [number, number]|null): 'in'|'below'|'above'|null,
 *   readonly state: 'in'|'below'|'above'|null, reset(): void }}
 */
export function cadenceTracker() {
  let s = { key: undefined, state: null, inN: 0, outN: 0, flipN: 0 };
  return {
    update(key, cadence, cadenceRange) {
      const r = range(cadenceRange);
      if (!r) {
        s = { key, state: null, inN: 0, outN: 0, flipN: 0 };
        return null;
      }
      const c = isNum(cadence) ? cadence : 0;
      const side = c < r[0] ? 'below' : c > r[1] ? 'above' : 'in';
      const wide = c < r[0] - C.marginRpm || c > r[1] + C.marginRpm;
      if (key !== s.key || s.state === null) {
        s = { key, state: side, inN: 0, outN: 0, flipN: 0 };
        return s.state;
      }
      if (s.state === 'in') {
        s.outN = wide ? s.outN + 1 : 0;
        if (s.outN >= C.leaveSamples) Object.assign(s, { state: side, outN: 0, inN: 0, flipN: 0 });
        return s.state;
      }
      s.inN = side === 'in' ? s.inN + 1 : 0;
      s.flipN = side !== 'in' && side !== s.state && wide ? s.flipN + 1 : 0;
      if (s.inN >= C.returnSamples) Object.assign(s, { state: 'in', inN: 0, outN: 0, flipN: 0 });
      else if (s.flipN >= C.leaveSamples) Object.assign(s, { state: side, inN: 0, outN: 0, flipN: 0 });
      return s.state;
    },
    get state() { return s.state; },
    reset() { s = { key: undefined, state: null, inN: 0, outN: 0, flipN: 0 }; },
  };
}

/**
 * The profile bar of a workout: one segment per step, as wide as its time and as tall as its knob level (the lowest
 * level of the workout 35 %, the highest 100 %; a step without a level, or a workout of one level, in between).
 * @param {{ sec: number, level: number|null }[]} steps resolved steps
 * @returns {{ grow: number, h: number }[]}
 */
export function profileSegments(steps) {
  const list = Array.isArray(steps) ? steps : [];
  const levels = list.map((s) => s?.level).filter(isNum);
  const lo = levels.length ? Math.min(...levels) : null;
  const hi = levels.length ? Math.max(...levels) : null;
  return list.map((s) => {
    const sec = isNum(s?.sec) && s.sec > 0 ? s.sec : 1;
    let hgt = 0.6;
    if (isNum(s?.level) && hi > lo) hgt = 0.35 + 0.65 * ((s.level - lo) / (hi - lo));
    else if (isNum(s?.level)) hgt = 0.7;
    return { grow: sec, h: Math.round(hgt * 1000) / 1000 };
  });
}

/**
 * The step's own words: "Rest · knob 7 · 85–95 rpm" parts for `wo.next`, kind as a strings key.
 * @param {object|null} step
 */
function stepParams(step) {
  const cad = range(step?.cadence);
  return { kind: { key: `wo.kind.${step?.kind ?? 'work'}` }, level: isNum(step?.level) ? step.level : null,
    low: cad ? cad[0] : null, high: cad ? cad[1] : null };
}

/**
 * Everything the panel shows (UX §5.2.10), from LiveStats.workout: the step line, the knob target (with the app's
 * level when a manual −/+ moved it away), the cadence chip (no state while paused), the countdown, the next step, the
 * current step's fill and the done state.
 * @param {object|null} view LiveStats.workout (js/ride/workout-run.js runView)
 * @param {{ level?: number|null, cadState?: 'in'|'below'|'above'|null, paused?: boolean }} [s] level = LiveStats.level
 * @returns {null | { done: boolean, index: number, count: number, step: string, knob: { any: boolean, n: number|null,
 *   now: number|null, text: string }, cadence: { any: boolean, text: string, state: string|null, icon: string|null,
 *   low: number|null, high: number|null }, time: string, long: boolean, next: string, fill: number }}
 */
export function panelModel(view, { level = null, cadState = null, paused = false } = {}) {
  if (!view || !view.step) return null;
  const step = view.step;
  const target = isNum(step.level) ? step.level : null;
  const cad = range(step.cadence);
  const state = !paused && cad ? cadState : null;
  const time = fmtCountdown(view.remainingSec);
  return {
    done: view.done === true,
    index: view.index,
    count: view.count,
    step: t('wo.step', { kind: { key: `wo.kind.${step.kind}` }, n: view.index + 1, count: view.count }),
    knob: {
      any: target === null,
      n: target,
      now: target !== null && isNum(level) && Math.round(level) !== target ? Math.round(level) : null,
      text: target === null ? t('wo.knobAny') : t('wo.knob', { n: target }),
    },
    cadence: {
      any: !cad,
      text: cad ? t('wo.cadence', { low: cad[0], high: cad[1] }) : t('wo.cadenceAny'),
      state,
      icon: state === 'in' ? 'check' : state === 'below' ? 'arrow-up' : state === 'above' ? 'arrow-down' : null,
      low: cad ? cad[0] : null,
      high: cad ? cad[1] : null,
    },
    time: view.done ? DASH : time,
    long: time.length >= 7,
    next: view.next ? t('wo.next', stepParams(view.next)) : t('wo.last'),
    fill: view.done ? 1 : clamp01(view.stepSec > 0 ? (view.stepSec - view.remainingSec) / view.stepSec : 0),
  };
}

/**
 * The panel's accessible name (refreshed with the tiles, ≤ every 5 s): "Work · 3 of 15. Knob 12. Cadence 60 to 70 rpm,
 * too slow. 1:24 left. Next: Rest · knob 7 · 85–95 rpm." — "Workout done" at the end.
 * @param {ReturnType<typeof panelModel>} m
 * @returns {string}
 */
export function panelLabel(m) {
  if (!m) return '';
  if (m.done) return `${t('wo.done')}. ${t('wo.doneLine')}`;
  const state = m.cadence.state ? t(`wo.sr.${m.cadence.state}`) : null;
  return t('wo.sr.panel', { step: m.step, knob: m.knob.text, low: m.cadence.low, high: m.cadence.high, state,
    left: m.time, next: m.next });
}

// ---- the panel -------------------------------------------------------------------------------------------------

/**
 * Build the workout panel of the live ride. It shows itself (and puts `.ride--workout` on the ride frame, so the CSS
 * makes room for it) only while the ride's goal is a workout.
 * @param {object} ctx app context (recorder, settings, saveSettings)
 * @param {{ ride: HTMLElement }} opts the `.ride` element
 * @returns {{ el: HTMLElement, update(st: object, env: object): void, aria(st: object, env: object): void,
 *   destroy(): void }}
 */
export function createWorkoutPanel(ctx, { ride }) {
  const h = dom.h;
  const rec = ctx.recorder;
  const stepEl = h('span', { class: 'wo__step' });
  const beatBtn = h('button', { class: 'chip-ic wo__beat', type: 'button', 'aria-pressed': 'false',
    'aria-label': t('wo.beat') }, dom.icon('beat'));
  const knobNum = h('b');
  const knobNow = h('small', { class: 'wo__now', hidden: true });
  const knobEl = h('span', { class: 'wo__knob', 'aria-hidden': 'true' });
  const cadIcon = dom.icon('check');
  const cadText = h('span');
  const cadEl = h('span', { class: 'tgt-chip wo__cad', 'aria-hidden': 'true' }, cadIcon, cadText);
  const timeEl = h('span', { class: 'wo__time u-num', 'aria-hidden': 'true' });
  const bar = h('div', { class: 'wo__bar', 'aria-hidden': 'true' });
  const nextEl = h('p', { class: 'wo__next' });
  const doneEl = h('p', { class: 'wo__done', hidden: true }, dom.icon('check'),
    h('span', null, h('b', null, t('wo.done')), h('span', null, t('wo.doneLine'))));
  // the step and what's next: two rows of the full panel, one line of the compact one (CSS: display contents / flex)
  const lineEl = h('div', { class: 'wo__line' }, stepEl, nextEl);
  const el = h('section', { class: 'wo', role: 'group', hidden: true },
    lineEl, beatBtn, knobEl, cadEl, timeEl, doneEl, bar);
  const tracker = cadenceTracker();
  const cache = new WeakMap();
  const text = (node, value) => {
    const s = value === null || value === undefined ? DASH : String(value);
    if (cache.get(node) === s) return;
    cache.set(node, s);
    node.textContent = s;
  };
  const show = (node, on) => {
    if (on) node.removeAttribute('hidden');
    else if (!node.hasAttribute('hidden')) node.setAttribute('hidden', '');
  };
  let shown = false;
  let segs = [];
  let builtFor = null;
  let lastIndex = -1;
  let lastDone = null;
  let lastSec = null;
  let lastKnob = '';
  let lastLabel = '';

  // "Knob 12": the number in bold from the template's parts, so the copy keeps its word order
  const renderKnob = (k) => {
    const sig = `${k.any}|${k.n}`;
    if (sig === lastKnob) return;
    lastKnob = sig;
    if (k.any) {
      knobEl.replaceChildren(h('span', { class: 'wo__any' }, k.text));
      return;
    }
    const parts = tParts('wo.knob', { n: k.n }).map((p) => {
      if (p.param !== 'n') return h('span', { class: 'wo__label' }, p.text.trim());
      text(knobNum, p.text);
      return knobNum;
    });
    knobEl.replaceChildren(...parts, knobNow);
  };

  const buildSegments = (steps) => {
    builtFor = steps;
    lastIndex = -1;
    lastDone = null;
    segs = profileSegments(steps).map((s) => h('i', { class: 'wo__seg', style: { flexGrow: String(s.grow), '--h': String(s.h) } }));
    bar.replaceChildren(...segs);
  };

  const paintSegments = (m) => {
    if (m.index !== lastIndex || m.done !== lastDone) {
      segs.forEach((seg, i) => {
        seg.classList.toggle('is-done', m.done || i < m.index);
        seg.classList.toggle('is-current', !m.done && i === m.index);
        if (i !== m.index) seg.style.removeProperty('--p');
      });
      lastIndex = m.index;
      lastDone = m.done;
    }
    const cur = segs[m.index];
    if (cur && !m.done) {
      const p = m.fill.toFixed(3);
      if (cur.style.getPropertyValue('--p') !== p) cur.style.setProperty('--p', p);
    }
  };

  const setShown = (on) => {
    if (on === shown) return;
    shown = on;
    show(el, on);
    ride?.classList.toggle('ride--workout', on);
  };

  beatBtn.addEventListener('click', () => {
    const on = ctx.settings?.feedback?.beat === true;
    Promise.resolve(ctx.saveSettings?.({ feedback: { beat: !on } })).catch(() => {});
    beatBtn.setAttribute('aria-pressed', String(!on));
  });

  function update(st, env = {}) {
    const view = st?.workout ?? null;
    setShown(!!view);
    if (!view) return;
    if (view.steps !== builtFor) buildSegments(view.steps);
    if (st.movingSec !== lastSec) {
      lastSec = st.movingSec;
      tracker.update(view.index, st.cadence, view.step?.cadence ?? null);
    }
    const m = panelModel(view, { level: st.level, cadState: tracker.state, paused: env.paused === true });
    if (!m) return;
    el.classList.toggle('is-done', m.done);
    show(doneEl, m.done);
    for (const node of [stepEl, knobEl, cadEl, timeEl, nextEl, beatBtn]) show(node, !m.done);
    paintSegments(m);
    if (m.done) return;
    text(stepEl, m.step);
    renderKnob(m.knob);
    text(knobNum, m.knob.n);
    show(knobNow, m.knob.now !== null);
    if (m.knob.now !== null) text(knobNow, t('knob.now', { n: m.knob.now }));
    text(cadText, m.cadence.text);
    cadEl.classList.toggle('tgt-chip--met', m.cadence.state === 'in');
    cadEl.classList.toggle('wo__cad--any', m.cadence.any);
    show(cadIcon, !!m.cadence.icon);
    if (m.cadence.icon) {
      const use = cadIcon.querySelector('use');
      const href = dom.iconHref(m.cadence.icon);
      if (use && use.getAttribute('href') !== href) use.setAttribute('href', href);
    }
    text(timeEl, m.time);
    timeEl.classList.toggle('is-long', m.long);
    text(nextEl, m.next);
    const pressed = String(ctx.settings?.feedback?.beat === true);
    if (beatBtn.getAttribute('aria-pressed') !== pressed) beatBtn.setAttribute('aria-pressed', pressed);
  }

  function aria(st, env = {}) {
    const view = st?.workout ?? null;
    if (!view) return;
    const label = panelLabel(panelModel(view, { level: st.level, cadState: tracker.state, paused: env.paused === true }));
    if (label && label !== lastLabel) {
      lastLabel = label;
      el.setAttribute('aria-label', label);
    }
  }

  // decided before the first paint, so the frame never jumps when the live view appears
  setShown(rec?.goal?.type === 'workout');

  return {
    el,
    update,
    aria,
    destroy() {
      ride?.classList.remove('ride--workout');
      el.remove();
    },
  };
}
