// "Film it" (4.4, ARCHITECTURE §10 D67; UX_SPEC §7.77): the sheet over your own exercise's form. It says how to film,
// takes a video with the phone's camera or one that is already there, follows the body in it and hands the movement to
// the form, which the rider checks and saves; nothing is stored here. When a video gives no exercise the sheet says why
// and what to do next, above the same help, and "Looks like" still works by hand. Opened `over` the form, so Back returns
// to it with everything that was typed. Loaded when it is first opened (js/ui/my-exercise-sheet.js), and with it the maths
// of js/film/; the part that finds a body in a picture comes only with the first video (js/film/tracker.js).
// The video stays on the device: it is read from the file the rider chose and let go when the sheet closes. With the
// rider's own AI key set up, one picture of a few moments is made from it, the face covered (js/film/stills.js), for the
// form to offer; it goes nowhere before the rider has seen it and sends it (js/ui/film-ai.js).

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { DRAWN_SIDES } from './strength-live.js';
import { FilmError, filmPoints, videoPictures } from '../film/camera.js';
import { SIZE_MB, trackerIsHere } from '../film/tracker.js';
import { understand } from '../film/index.js';
import { stillStrip } from '../film/stills.js';

const TIPS = Object.freeze(['alone', 'phone', 'side', 'reps', 'light']);

/**
 * A made-up video instead of a real one, on a page of this computer only (?film=<exercise id>, its options as JSON in
 * &filmo=): the figure of a catalogue exercise as a body in front of a camera (dev/film-mock.js). The released app never
 * offers it. @param {Location} [loc] @returns {{ id: string, o: object }|null}
 */
export function madeUpFilm(loc = globalThis.location) {
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(loc?.hostname ?? '')) return null;
  const q = new URLSearchParams(loc.search ?? '');
  const id = q.get('film');
  if (!id) return null;
  let o = {};
  try { o = JSON.parse(q.get('filmo') || '{}'); } catch { /* without options */ }
  return { id, o };
}

async function pretend({ id, o }, { signal, onStep }) {
  const { filmOf } = await import('../../dev/film-mock.js');
  for (let i = 0; i <= 20 && !signal.aborted; i += 1) {
    onStep('read', i / 20);
    await new Promise((done) => { setTimeout(done, o.wait ?? 40); });
  }
  return filmOf(id, o);
}

/** The picture of a few moments for the rider's AI, or null: the exercise is complete without it. */
async function strip(found, film, { file, made, signal }) {
  let pictures = null;
  try {
    pictures = made ? (await import('../../dev/film-mock.js')).filmPictures(film) : await videoPictures(file, { signal });
    return await stillStrip(pictures, film, found.at);
  } catch (err) {
    if (!signal.aborted) console.warn('[film] no picture', err);
    return null;
  } finally {
    pictures?.close();
  }
}

/** Two pictures later what was just written is on the screen: the maths after it takes a moment. */
const shown = () => new Promise((done) => {
  if (globalThis.document?.hidden) done();
  else globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(() => done()));
});

/**
 * @param {object} ctx app context
 * @param {{ onFound: (found: object) => void }} o onFound: what the video showed (js/film/index.js understand(), and `strip`:
 *   a picture of a few moments for the rider's AI, or null), once the sheet has closed
 * @returns {() => void} close
 */
export function openFilmSheet(ctx, { onFound }) {
  const made = madeUpFilm();
  // the camera opens from a phone's browser, and from the Android app once it can (1.7.0); a computer has a file
  const camera = (!ctx.native || ctx.phone?.canFilm?.() === true)
    && globalThis.matchMedia?.('(pointer: coarse)').matches === true;
  const ai = () => ctx.ai?.ready?.() === true;
  const box = h('div', { class: 'film' });
  let run = null;   // the video being read
  let close = () => {};

  const input = (takes) => {
    const el = h('input', { type: 'file', accept: 'video/*', capture: takes ? 'environment' : null, hidden: true, tabindex: '-1' });
    el.addEventListener('change', () => {
      const file = el.files?.[0];
      el.value = '';   // so the same video can be chosen again
      if (file) read(file);
    });
    return el;
  };
  const taken = input(true);
  const chosen = input(false);
  const ask = (el) => () => (made ? read(null) : el.click());
  const take = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'film-take' }, onClick: ask(taken) },
    icon('camera'), h('span', null, t('film.take')));
  const pick = h('button', { class: camera ? 'btn btn--ghost' : 'btn btn--primary btn--xl', type: 'button',
    dataset: { fk: 'film-pick' }, onClick: ask(chosen) }, icon('image'), h('span', null, t('film.pick')));
  const stop = h('button', { class: 'btn', type: 'button', dataset: { fk: 'film-stop' }, onClick: () => {
    run?.abort();
    help();
  } }, t('film.stop'));
  const footer = (...buttons) => {
    const el = box.closest('.sheet')?.querySelector('.sheet__actions');
    el?.replaceChildren(...buttons);
  };
  const helpButtons = () => (camera ? [take, pick] : [pick]);
  const first = h('p', { class: 'dq', hidden: true }, icon('download'), h('span', null, t('film.first', { size: SIZE_MB })));

  /** How to film, under the reason when the last video gave nothing. @param {string|null} [why] */
  function help(why = null) {
    box.replaceChildren(...[
      why && h('div', { class: 'film-no', role: 'alert', dataset: { why } }, icon('warning'),
        h('div', null, h('p', null, t(`film.no.${why}`)), h('p', { class: 'film-no__hand' }, t('film.no.hand')))),
      !why && h('p', { class: 'film-lead' }, t('film.lead')),
      h('ul', { class: 'film-tips' }, TIPS.map((k) => h('li', null, icon('check', 'ic--sm'), h('span', null, t(`film.tip.${k}`))))),
      h('p', { class: 'dq' }, icon('lock'), h('span', null, t('film.private'), camera && ` ${t('film.gallery')}`,
        ai() && ` ${t('film.private.ai')}`)),
      first,
    ].filter(Boolean));
    if (!made) trackerIsHere().then((here) => { first.hidden = here; });
    footer(...helpButtons());
    if (why) {
      box.closest('.sheet__body')?.scrollTo?.({ top: 0 });
      helpButtons()[0].focus({ preventScroll: true });
    }
  }

  const bar = h('span', { class: 'film-bar__fill' });
  const track = h('div', { class: 'film-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, bar);
  const words = h('p', { class: 'film-busy__text', role: 'status' });
  /** @param {'open'|'load'|'read'|'make'} step @param {number|null} [part] 0–1 @param {object} [p] the words' numbers */
  const onStep = (step, part = null, p = {}) => {
    const text = t(`film.busy.${step}`, p);
    if (words.textContent !== text) words.textContent = text;
    const pct = part === null ? null : Math.round(100 * Math.min(1, Math.max(0, part)));
    track.classList.toggle('is-open', pct === null);
    bar.style.width = pct === null ? '' : `${pct}%`;
    if (pct === null) track.removeAttribute('aria-valuenow');
    else track.setAttribute('aria-valuenow', String(pct));
    track.setAttribute('aria-label', text);
  };

  async function read(file) {
    const asked = new AbortController();
    run?.abort();
    run = asked;
    const { signal } = asked;
    const stage = h('div', { class: 'film-screen', hidden: true });
    box.replaceChildren(h('div', { class: 'film-busy' }, stage, track, words));
    footer(stop);
    stop.focus({ preventScroll: true });
    onStep('open');
    try {
      const film = await (made ? pretend(made, { signal, onStep }) : filmPoints(file, { signal, onStep, stage }));
      if (signal.aborted) return;
      onStep('make');
      await shown();
      if (signal.aborted) return;
      const found = understand(film, { drawn: DRAWN_SIDES });
      if (!found.ok) {
        help(found.why);
        return;
      }
      const picture = ai() ? await strip(found, film, { file, made, signal }) : null;
      if (signal.aborted) return;
      close('found');
      onFound({ ...found, strip: picture });
    } catch (err) {
      if (signal.aborted) return;
      console.warn('[film]', err);
      help(err instanceof FilmError ? err.why : 'open');
    } finally {
      if (run === asked) run = null;
    }
  }

  close = (ctx.ui?.sheet ?? ctx.dom.sheet)([box, taken, chosen], {
    title: t('film.it'), cls: 'sheet--film', over: true, actions: helpButtons(),
    onClose: () => {
      run?.abort();
      ctx.phone?.filmDone?.();   // the Android app's camera left the film in the app's own folder: it goes now
    },
  });
  help();
  return close;
}
