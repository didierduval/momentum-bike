// A name and tips from the rider's own AI for an exercise they filmed (4.4, ARCHITECTURE §10 D67, UX_SPEC §7.77): the sheet
// shows exactly what would be sent — the pictures of one rep the rider chooses, their faces covered, what they add in their
// own words, and the lines the film measured — and sends it only with a tap. The choice and the words stay for another try
// while the form is open. The answer fills the form (js/ui/my-exercise-sheet.js wordedForm()), which the rider checks and
// saves; in an exercise that is saved already it takes the place of the words there, and the sheet says so (4.5.1). Offered
// only while ctx.ai.ready(): a key on this device and an adult. Loaded when it is first opened.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { NOTE_LENGTH } from '../core/ai-exercise.js';
import { typicalCents } from '../core/ai-models.js';
import { fmtDec } from '../core/format.js';
import { stripOf } from '../film/stills.js';
import { centsText, failed, working } from './ai-parts.js';
import { uid } from './controls.js';
import { exerciseName } from './workouts-model.js';

const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');
const sec = (v) => fmtDec(v, v % 1 ? 1 : 0);

/**
 * What the film measured, line by line in the rider's language: the sheet shows these lines and sends the same ones.
 * @param {{ held: boolean, reps: number, like: { id: string }[], move: { alt?: 1 } }} found js/film/index.js understand()
 * @param {{ mode: 'reps'|'time', perSide: boolean, tempo: { down: number, up: number, hold: number }|null }} form the form now
 * @returns {string[]}
 */
export function measuredLines(found, form) {
  const p = form.tempo ?? { down: 0, up: 0, hold: 0 };
  return [
    found.held ? t('film.ai.line.hold') : t(p.hold ? 'film.ai.line.held' : 'film.ai.line.reps', { sec: sec(p.down + p.up + p.hold), hold: sec(p.hold) }),
    t(form.mode === 'time' ? 'film.ai.line.sec' : 'film.ai.line.count'),
    form.perSide && t('film.ai.line.side'),
    found.move?.alt === 1 && t('film.ai.line.turns'),
    t('film.ai.line.near', Object.fromEntries(found.like.slice(0, 3).map((x, i) => ['abc'[i], text(exerciseName(x.id))]))),
  ].filter(Boolean);
}

/**
 * @param {object} ctx app context
 * @param {{ stills: { cells: { canvas: HTMLCanvasElement, on: boolean }[], across: number, note: string }, lines: string[],
 *   timed: boolean, saved?: boolean, onAnswer: (words: object) => void }} o stills: js/film/stills.js stillsOf(), which
 *   keeps the rider's choice and note; lines: measuredLines(); timed: it is counted in seconds; saved: the exercise is
 *   there already, with words of its own; onAnswer: js/core/ai-exercise.js cleanExercise(), once closed
 * @returns {() => void} close
 */
export function openFilmAi(ctx, { stills, lines, timed, saved = false, onAnswer }) {
  const { cells } = stills;
  const info = ctx.ai.info();
  const who = t(`ai.who.${info.provider}`);
  const ids = { pics: uid('film-pics'), note: uid('film-note'), also: uid('film-also') };
  let run = null;
  let close = () => {};
  const status = h('div', { class: 'film-ai__status' });
  const send = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'film-ai-send' } },
    icon('sparkle'), h('span', null, t('film.ai.send', { who })));

  const count = h('p', { class: 'field__hint', role: 'status' });
  const pics = cells.map((cell, i) => h('button', { class: 'film-ai__pic', type: 'button', 'aria-pressed': String(cell.on),
    'aria-label': t('film.ai.pic', { i: i + 1, n: cells.length }), dataset: { fk: `film-ai-${i}` }, onClick: () => {
      cell.on = !cell.on;
      pics[i].setAttribute('aria-pressed', String(cell.on));
      ready();
    } }, cell.canvas, h('span', { class: 'film-ai__tick' }, icon('check', 'ic--sm'))));
  const words = h('textarea', { class: 'input ai-area', id: ids.note, rows: '3', maxlength: String(NOTE_LENGTH),
    placeholder: t('film.ai.example'), dataset: { fk: 'film-ai-note' } });
  words.value = stills.note;
  words.addEventListener('input', () => { stills.note = words.value; });
  /** What is sent cannot be changed while it is on its way, and at least one picture goes. */
  const ready = () => {
    const on = cells.filter((c) => c.on).length;
    count.textContent = on ? t('film.ai.count', { k: on, n: cells.length }) : t('film.ai.need');
    what.disabled = run !== null;
    send.disabled = run !== null || !on;
  };
  const what = h('fieldset', { class: 'film-ai__what' },
    h('div', { class: 'field', role: 'group', 'aria-labelledby': ids.pics }, h('span', { class: 'field__label', id: ids.pics }, t('film.ai.pics')),
      h('div', { class: 'film-ai__pics', style: { '--across': String(stills.across) } }, pics), count,
      h('p', { class: 'field__hint' }, t('film.ai.face'))),
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: ids.note }, t('film.ai.note')), words));
  const body = h('div', { class: 'film-ai' },
    h('p', { class: 'film-lead' }, t(saved ? 'film.ai.leadSaved' : 'film.ai.lead', { who })), what,
    h('div', { class: 'field' }, h('span', { class: 'field__label', id: ids.also }, t('film.ai.also')),
      h('ul', { class: 'film-ai__lines', 'aria-labelledby': ids.also }, lines.map((l) => h('li', null, l)))),
    h('p', { class: 'dq' }, icon('lock'), h('span', null, t('film.ai.only'))),
    h('p', { class: 'field__hint' }, t('film.ai.cost', { cents: centsText(typicalCents(info.model, 'exercise')) })),
    status);
  const ask = async () => {
    const asked = new AbortController();
    run = asked;
    ready();
    status.replaceChildren(working(t('film.ai.busy', { who }), () => {
      asked.abort();
      run = null;
      ready();
      status.replaceChildren();
      send.focus({ preventScroll: true });
    }));
    status.scrollIntoView?.({ block: 'nearest' });
    try {
      const image = await stripOf(stills);
      const answer = await ctx.ai.exercise({ image, lines, note: stills.note, timed, signal: asked.signal });
      if (asked.signal.aborted) return;
      run = null;
      close('answered');
      onAnswer(answer);
    } catch (err) {
      if (asked.signal.aborted) return;
      run = null;
      console.warn('[film] ai', err);
      ready();
      status.replaceChildren(err?.code === 'unreadable'
        ? h('p', { class: 'dq', role: 'alert' }, icon('warning'), h('span', null, t('film.ai.none'))) : failed(ctx, err));
      status.scrollIntoView?.({ block: 'nearest' });
    }
  };
  send.addEventListener('click', ask);
  ready();
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)(body, {
    title: t('film.ai.title'), cls: 'sheet--film', over: true, actions: send, onClose: () => run?.abort(),
  });
  return close;
}
