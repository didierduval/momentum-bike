// A name and tips from the rider's own AI for an exercise they filmed (4.4, ARCHITECTURE §10 D67, UX_SPEC §7.77): the sheet
// shows exactly what would be sent — one picture of a few moments with the face covered, and the lines the film measured —
// and sends it only with a tap. The answer fills the form (js/ui/my-exercise-sheet.js wordedForm()), which the rider
// checks and saves. Offered only while ctx.ai.ready(): a key on this device and an adult. Loaded when it is first opened.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { typicalCents } from '../core/ai-models.js';
import { fmtDec } from '../core/format.js';
import { centsText, failed, working } from './ai-parts.js';
import { exerciseName } from './workouts-model.js';

const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');
const sec = (v) => fmtDec(v, v % 1 ? 1 : 0);

/**
 * What the film measured, line by line in the rider's language: the sheet shows these lines and sends the same ones.
 * @param {{ held: boolean, reps: number, like: { id: string }[], move: { v?: string } }} found js/film/index.js understand()
 * @param {{ mode: 'reps'|'time', perSide: boolean, tempo: { down: number, up: number, hold: number }|null }} form the form now
 * @returns {string[]}
 */
export function measuredLines(found, form) {
  const p = form.tempo ?? { down: 0, up: 0, hold: 0 };
  return [
    found.held ? t('film.ai.line.hold') : t(p.hold ? 'film.ai.line.held' : 'film.ai.line.reps', { sec: sec(p.down + p.up + p.hold), hold: sec(p.hold) }),
    t(form.mode === 'time' ? 'film.ai.line.sec' : 'film.ai.line.count'),
    form.perSide && t('film.ai.line.side'),
    t('film.ai.line.near', Object.fromEntries(found.like.slice(0, 3).map((x, i) => ['abc'[i], text(exerciseName(x.id))]))),
  ].filter(Boolean);
}

/**
 * @param {object} ctx app context
 * @param {{ strip: Blob, lines: string[], timed: boolean, onAnswer: (words: object) => void }} o strip: js/film/stills.js;
 *   lines: measuredLines(); timed: it is counted in seconds; onAnswer: js/core/ai-exercise.js cleanExercise(), once closed
 * @returns {() => void} close
 */
export function openFilmAi(ctx, { strip, lines, timed, onAnswer }) {
  const info = ctx.ai.info();
  const who = t(`ai.who.${info.provider}`);
  const url = URL.createObjectURL(strip);
  let run = null;
  let close = () => {};
  const status = h('div', { class: 'film-ai__status' });
  const send = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'film-ai-send' } },
    icon('sparkle'), h('span', null, t('film.ai.send', { who })));
  const body = h('div', { class: 'film-ai' },
    h('p', { class: 'film-lead' }, t('film.ai.lead', { who })),
    h('img', { class: 'film-ai__strip', src: url, alt: t('film.ai.alt') }),
    h('ul', { class: 'film-ai__lines' }, lines.map((l) => h('li', null, l))),
    h('p', { class: 'dq' }, icon('lock'), h('span', null, t('film.ai.only'), ' ', t('film.ai.face'))),
    h('p', { class: 'field__hint' }, t('film.ai.cost', { cents: centsText(typicalCents(info.model, 'exercise')) })),
    status);
  const ask = async () => {
    const asked = new AbortController();
    run = asked;
    send.disabled = true;
    status.replaceChildren(working(t('film.ai.busy', { who }), () => {
      asked.abort();
      run = null;
      send.disabled = false;
      status.replaceChildren();
      send.focus({ preventScroll: true });
    }));
    status.scrollIntoView?.({ block: 'nearest' });
    try {
      const words = await ctx.ai.exercise({ image: strip, lines, timed, signal: asked.signal });
      if (asked.signal.aborted) return;
      run = null;
      close('answered');
      onAnswer(words);
    } catch (err) {
      if (asked.signal.aborted) return;
      run = null;
      console.warn('[film] ai', err);
      send.disabled = false;
      status.replaceChildren(err?.code === 'unreadable'
        ? h('p', { class: 'dq', role: 'alert' }, icon('warning'), h('span', null, t('film.ai.none'))) : failed(ctx, err));
      status.scrollIntoView?.({ block: 'nearest' });
    }
  };
  send.addEventListener('click', ask);
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)(body, {
    title: t('film.ai.title'), cls: 'sheet--film', over: true, actions: send,
    onClose: () => {
      run?.abort();
      URL.revokeObjectURL(url);
    },
  });
  return close;
}
