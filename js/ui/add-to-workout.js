// An exercise on its way into a workout (2.1, UX §5.15), and a new workout: "Add to a workout…" — a new strength workout or
// one of the rider's, whose editor opens with the exercise at the end of its last main block. The catalogue
// (./views/workouts.js) and the search of the whole app (4.6, ./search.js) share it.

import { isFull } from '../core/strength-draft.js';
import { stillFigure } from './figure.js';
import { t } from './strings.js';
import { strengthRow } from './workouts-model.js';

/** The editor's address for a new strength workout (UX §5.15). */
export const NEW_STRENGTH = '#/edit/new?kind=strength';

const text = (v) => (typeof v === 'string' ? v : v?.key ? t(v.key, v.params ?? {}) : '');

/** A new strength, stretch, yoga or Pilates workout (3.0, D46): the editor asks how it should run; 50 is the most. */
export function newStrength(ctx) {
  if (isFull(ctx.library?.get?.()?.workouts ?? [])) ctx.ui?.toast?.(t('sed.full'), { kind: 'warn' });
  else ctx.router.go(NEW_STRENGTH);
}

/**
 * "Add to a workout…": a new one, or one of the rider's.
 * @param {object} ctx app context
 * @param {string} exId
 * @param {{ onDismiss?: (() => void)|null }} [opts] onDismiss: the sheet went away without a choice
 * @returns {(reason?: string) => void} close
 */
export function openAddTo(ctx, exId, { onDismiss = null } = {}) {
  const { h, icon } = ctx.dom;
  const mine = ctx.library?.get?.()?.workouts ?? [];
  const add = encodeURIComponent(exId);
  const thumb = (figs) => {
    const svg = (figs ?? []).reduce((found, f) => found ?? stillFigure(f, { pose: 'clear' }), null);
    return h('span', { class: ['wt-thumb', !svg && 'wt-thumb--icon'], 'aria-hidden': 'true' }, svg ?? icon('dumbbell'));
  };
  let close = () => {};
  const row = (fk, lead, title, sub, hash) => h('button', { class: 'list-row', type: 'button', dataset: { fk },
    onClick: () => {
      close('done');
      ctx.router.go(hash);
    } }, lead, h('span', { class: 'list-row__main' }, h('span', { class: 'list-row__title' }, title),
    sub && h('span', { class: 'list-row__sub' }, sub)), icon('chevron-right', 'list-row__chev'));
  const rows = mine.map((w) => strengthRow(w, { defaults: ctx.settings?.strength })).filter(Boolean)
    .map((r) => row(`add-to-${r.id}`, thumb(r.figs), text(r.name), text(r.meta), `#/edit/${encodeURIComponent(r.id)}?add=${add}`));
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)(h('div', { class: 'list' },
    !isFull(mine) && row('add-to-new', icon('plus', 'list-row__ic'), t('sed.addTo.new'), null, `${NEW_STRENGTH}&add=${add}`),
    rows), { title: t('picker.addTo'), cls: 'sheet--wt-add-to', onClose: (reason) => {
    if (reason !== 'done') onDismiss?.();
  } });
  return close;
}
