// A training week from an AI, offered on "Your plan" (4.9, ARCHITECTURE §10 D72, docs/health/setup.md): for adults whose age is
// known, with a key of their own; without a key one quiet line says where it goes. The sheet shows word for word what is
// sent, to whom and what it costs; nothing leaves the device before the tap, and no health answer, weight or blood result
// ever does. The answer passes the same limits as the rules' own week (js/core/ai-week.js) and is shown first: taken, it
// stands on "Your plan" like the other, and only that page's button saves it.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { typicalCents } from '../core/ai-models.js';
import { strengthWorkoutById } from '../core/strength-library.js';
import { centsText, failed, working } from './ai-parts.js';
import { dotParts } from './exercise-sheet.js';
import { info } from './setup-parts.js';
import { KIND_ICON, dayMinutes, dayName, dayWorkout } from './setup-words.js';
import { workoutPage } from './workouts-model.js';

const text = (x) => (x && typeof x === 'object' ? t(x.key, x.params) : String(x ?? ''));

/** A strength, stretching, yoga or Pilates workout of the week as it is saved, or a ready-made one; null for a walk, a run, a ride. */
const workoutOf = (plan, d) => (d.what.type === 'strength' ? plan.week.workouts.find((w) => w.id === d.id) ?? strengthWorkoutById(d.id) : null);

/** A workout's exercises with their doses, block by block. @param {object} ctx @param {object} w @param {object|null} equipment */
function exercisesOf(ctx, w, equipment) {
  const m = workoutPage(w, { equipment, defaults: ctx.settings.strength, units: ctx.settings.units === 'imperial' ? 'imperial' : 'metric' });
  return [h('p', { class: 'ai-wo__head u-num' }, dotParts(h, text(m.head))), ...m.blocks.map((b) => h('div', { class: 'ai-wo__block' },
    b.line && h('p', { class: 'ai-wo__line' }, dotParts(h, text(b.line))),
    h('ul', null, b.items.map((it) => h('li', null, h('span', null, text(it.name)), h('span', { class: 'u-num' }, dotParts(h, text(it.dose)))))))) ];
}

/** What is in a day's workout, or null when there is nothing to open (a walk, a run, a ride say it in their name). */
export function peekOf(s, d) {
  const w = workoutOf(s.plan, d);
  return w && (() => s.ctx.ui.sheet(h('div', { class: 'ai-maker' }, exercisesOf(s.ctx, w, s.plan.equipment), h('p', { class: 'field__hint' }, t('setup.row.week.later'))), { title: dayWorkout(d) }));
}

/**
 * Under the week on "Your plan": the way to ask, what came of it, or where a key goes. Null for who gets no AI, and while
 * nobody knows what a week has to leave out.
 * @param {object} s the frame's view (views/setup.js) @param {object} row the plan's 'week' row @param {() => void} redraw
 */
export function aiOffer(s, row, redraw) {
  const { ctx } = s;
  if (!ctx.ai || s.p.minor || s.p.age === null) return null;
  if (row.ai) {
    return h('div', { class: 'splan-ai' }, info(t('setup.ai.taken'), { ic: 'sparkle' }), h('button', { class: 'btn btn--text btn--sm', type: 'button', dataset: { fk: 'ai-drop' },
      onClick: () => {
        s.put({ ai: null, week: {} });
        redraw();
      } }, icon('refresh'), t('setup.ai.drop')));
  }
  if (s.p.unsure) return null;
  if (!ctx.ai.info().tails[ctx.ai.info().provider]) return h('p', { class: 'field__hint splan-ai' }, t('setup.ai.noKey'));
  return h('button', { class: 'btn btn--ghost btn--sm splan-ai', type: 'button', dataset: { fk: 'ai-week' }, 'aria-haspopup': 'dialog', onClick: () => openWeekAsk(s, redraw) },
    icon('sparkle'), t('setup.ai.ask'));
}

/** The sheet: what is sent, the wait, the week that came. */
function openWeekAsk(s, redraw) {
  const { ctx } = s;
  const q = s.weekQuestion();
  if (!q) return;
  const { model, provider } = ctx.ai.info();
  const state = { ctrl: null, err: null, got: null };
  const box = h('div', { class: 'ai-maker' });
  const foot = h('div', { class: 'ai-maker__foot' });
  let close = () => {};

  const ask = async () => {
    const ctrl = new AbortController();
    Object.assign(state, { ctrl, err: null, got: null });
    draw();
    try {
      state.got = await ctx.ai.week({ ...q, lines: q.lines.map((l) => l.text), signal: ctrl.signal });
    } catch (err) {
      if (state.ctrl !== ctrl) return;
      state.err = err.code === 'aborted' ? null : err;
    }
    if (state.ctrl !== ctrl) return;
    state.ctrl = null;
    draw();
    foot.querySelector('.btn--primary')?.focus?.({ preventScroll: true });
  };

  const preview = () => {
    const plan = s.planWith({ ai: state.got, week: {} });
    const row = plan.rows.find((r) => r.id === 'week');
    const seen = new Set();
    const workouts = row.next.filter((d) => d.what.type === 'strength' && !seen.has(d.id) && seen.add(d.id)).map((d) => [d, workoutOf(plan, d)]).filter(([, w]) => w);
    return [row.ai?.why && h('p', { class: 'sheet__lead' }, row.ai.why),
      h('ul', { class: 'splan-week' }, row.next.map((d) => h('li', { class: 'splan-day' }, h('span', { class: 'splan-day__ic', 'aria-hidden': 'true' }, icon(KIND_ICON[d.kind])),
        h('span', { class: 'splan-day__name' }, dayName(d.day)), h('span', { class: 'splan-day__what' }, dayWorkout(d)), dayMinutes(d) && h('span', { class: 'splan-day__min u-num' }, dayMinutes(d))))),
      ...workouts.map(([d, w]) => h('section', null, h('h3', { class: 'ai-wo__name' }, dayWorkout(d)), exercisesOf(ctx, w, plan.equipment)))];
  };

  function draw() {
    if (state.ctrl) {
      box.replaceChildren(working(t('setup.ai.busy'), () => {
        const { ctrl } = state;
        state.ctrl = null;
        ctrl.abort();
        draw();
      }));
      foot.replaceChildren();
    } else if (state.got) {
      box.replaceChildren(...preview().filter(Boolean));
      box.parentElement?.scrollTo?.(0, 0);
      foot.replaceChildren(h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'ai-week-take' }, onClick: () => {
        s.put({ ai: state.got, week: {} });
        close('done');
        redraw();
      } }, icon('check'), t('setup.ai.take')), h('button', { class: 'btn', type: 'button', dataset: { fk: 'ai-week-leave' }, onClick: () => close() }, t('setup.ai.leave')));
    } else {
      box.replaceChildren(...[
        h('p', { class: 'sheet__lead' }, t('setup.ai.lead', { who: t(`ai.who.${provider}`) })),
        h('ul', { class: 'setup-sent', lang: 'en' }, q.lines.map((l) => h('li', null, l.text))),
        h('p', { class: 'field__hint' }, t('setup.ai.list', { n: q.exercises.length })),
        info(t('setup.ai.never'), { ic: 'shield' }),
        h('p', { class: 'field__hint' }, t('setup.ai.cost', { cents: centsText(typicalCents(model, 'week')) })),
        state.err && failed(ctx, state.err),
      ].filter(Boolean));
      foot.replaceChildren(h('button', { class: 'btn btn--primary', type: 'button', dataset: { fk: 'ai-week-send' }, onClick: ask }, icon('sparkle'), t('setup.ai.send')));
    }
    foot.hidden = !foot.children.length;
  }
  draw();
  close = ctx.ui.sheet(box, { title: t('setup.ai.title'), cls: 'sheet--ai', actions: foot, onClose: () => {
    const { ctrl } = state;
    state.ctrl = null;
    ctrl?.abort();
  } });
}
