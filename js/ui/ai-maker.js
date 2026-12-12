// "Make a workout" (4.0, docs/health/coach.md): a wish in the rider's own words becomes a strength workout from the app's own
// exercises. The answer is checked by the app's rules (js/core/ai-workout.js) and shown first; it joins My workouts only
// with a tap, the way a workout from a link or the editor does.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { LANG } from '../core/format.js';
import { pickable, wantsNoJumps } from '../core/ai-workout.js';
import { isFull, putWorkout, removeWorkout, uniqueName } from '../core/strength-draft.js';
import { newStrengthId } from '../core/strength.js';
import { switchControl, uid } from './controls.js';
import { dotParts } from './exercise-sheet.js';
import { equipmentAnswered, exerciseFits, workoutPage } from './workouts-model.js';
import { failed, working } from './ai-parts.js';

const text = (x) => (x && typeof x === 'object' ? t(x.key, x.params) : String(x ?? ''));
const EXAMPLES = Object.freeze(['bands', 'back', 'ten']);

/** @param {object} ctx @param {{ onSettings: () => void }} o */
export function openWorkoutMaker(ctx, { onSettings }) {
  const lib = () => ctx.library?.get?.() ?? {};
  const asked = equipmentAnswered(lib().equipment);
  const state = { noJumps: false, onlyMine: asked, w: null, err: null, ctrl: null };
  const box = h('div', { class: 'ai-maker' });
  const foot = h('div', { class: 'ai-maker__foot' });
  const id = uid('wish');
  const wish = h('textarea', { class: 'input ai-area', id, rows: '3', maxlength: '400', placeholder: t('ai.wo.example'), dataset: { fk: 'ai-wish' } });
  let close = () => {};

  const make = async () => {
    const words = wish.value.trim();
    if (!words) {
      wish.focus();
      return;
    }
    const ctrl = new AbortController();
    Object.assign(state, { ctrl, err: null, w: null });
    draw();
    const noJumps = state.noJumps || wantsNoJumps(words);
    const { equipment, workouts } = lib();
    const list = pickable({ noJumps, fits: (x) => !state.onlyMine || exerciseFits(x, equipment) });
    try {
      const w = await ctx.ai.workout({ wish: words, list, noJumps, id: newStrengthId(Date.now(), (workouts ?? []).map((x) => x.id)),
        fallbackName: t('ai.wo.name'), defaults: ctx.settings.strength, signal: ctrl.signal });
      state.w = { ...w, name: uniqueName(w.name, (workouts ?? []).map((x) => x.name)), lang: LANG };
    } catch (err) {
      if (ctrl.signal.aborted && state.ctrl !== ctrl) return;
      state.err = err.code === 'aborted' ? null : err;
    }
    if (state.ctrl !== ctrl) return;
    state.ctrl = null;
    draw();
    foot.querySelector('.btn--primary')?.focus?.({ preventScroll: true });
  };

  const keep = async () => {
    const { w } = state;
    if (isFull(lib().workouts)) {
      ctx.ui.toast(t('sed.full'), { kind: 'warn' });
      return;
    }
    const failedToSave = (err) => ctx.ui.toast(t(err?.code === 'readonly' ? 'wt.kit.readonly' : 'err.generic'), { kind: 'error' });
    try {
      await ctx.library.update((l) => { l.workouts = putWorkout(l.workouts, w); });
    } catch (err) {
      console.warn('[coach] workout not saved', err);
      failedToSave(err);
      return;
    }
    close('done');
    ctx.ui.toast(t('ai.wo.saved'), { icon: 'check', action: { label: t('common.undo'), onClick: async () => {
      try {
        await ctx.library.update((l) => { l.workouts = removeWorkout(l.workouts, w.id).list; });
        if (globalThis.location.hash.startsWith(`#/workout/${w.id}`)) ctx.router.go('#/coach');
      } catch (err) {
        failedToSave(err);
      }
    } } });
    setTimeout(() => ctx.router.go(`#/workout/${encodeURIComponent(w.id)}`), 0);
  };

  const toggle = (key, label) => {
    const sw = switchControl({ label, checked: state[key], onToggle: (on) => { state[key] = on; } });
    sw.el.dataset.fk = `ai-wo-${key}`;
    return h('div', { class: 'ai-switch' }, h('span', { 'aria-hidden': 'true' }, label), sw.el);
  };
  const preview = () => {
    const m = workoutPage(state.w, { equipment: lib().equipment ?? null, defaults: ctx.settings.strength ?? {},
      units: ctx.settings.units === 'imperial' ? 'imperial' : 'metric' });
    return [
      h('h3', { class: 'ai-wo__name' }, state.w.name),
      h('p', { class: 'ai-wo__head u-num' }, dotParts(h, text(m.head))),
      state.w.note && h('p', { class: 'ai-wo__note' }, state.w.note),
      m.needs && h('p', { class: 'dq' }, icon('info'), h('span', null, text(m.needs))),
      ...m.blocks.map((b) => h('div', { class: 'ai-wo__block' }, b.line && h('p', { class: 'ai-wo__line' }, dotParts(h, text(b.line))),
        h('ul', null, b.items.map((it) => h('li', null, h('span', null, text(it.name)), h('span', { class: 'u-num' }, dotParts(h, text(it.dose)))))))),
      h('p', { class: 'field__hint' }, t('ai.wo.check')),
    ];
  };

  const draw = () => {
    if (state.ctrl) {
      box.replaceChildren(h('p', { class: 'ai-wo__wish' }, wish.value.trim()),
        working(t('ai.wo.busy'), () => { const { ctrl } = state; state.ctrl = null; ctrl.abort(); draw(); wish.focus(); }));
      foot.replaceChildren();
    } else if (state.w) {
      box.replaceChildren(...preview().filter(Boolean));
      box.parentElement?.scrollTo?.(0, 0);
      foot.replaceChildren(
        h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'ai-wo-save' }, onClick: keep }, t('ai.wo.save')),
        h('button', { class: 'btn', type: 'button', dataset: { fk: 'ai-wo-again' }, onClick: () => { state.w = null; draw(); wish.focus(); } }, t('ai.wo.again')));
    } else {
      box.replaceChildren(...[
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, t('ai.wo.label')), wish),
        h('div', { class: 'ai-chips', role: 'group', 'aria-label': t('ai.wo.ideas') }, EXAMPLES.map((k) => h('button', { class: 'chip', type: 'button',
          dataset: { fk: `ai-wo-${k}` }, onClick: () => { wish.value = t(`ai.wo.ex.${k}`); wish.focus(); } }, t(`ai.wo.ex.${k}`)))),
        toggle('noJumps', t('ai.wo.noJumps')),
        asked && toggle('onlyMine', t('ai.wo.onlyMine')),
        state.err && failed(ctx, state.err, { onSettings }),
        h('p', { class: 'field__hint' }, t('ai.wo.sent')),
      ].filter(Boolean));
      foot.replaceChildren(h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'ai-wo-make' }, onClick: make }, icon('sparkle'), t('ai.wo.make')));
    }
    foot.hidden = !foot.children.length;
  };
  draw();
  close = ctx.ui.sheet(box, { title: t('ai.wo.title'), cls: 'sheet--ai', actions: foot,
    onClose: () => { const { ctrl } = state; state.ctrl = null; ctrl?.abort(); } });
  return close;
}
