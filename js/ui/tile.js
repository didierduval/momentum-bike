// A Today tile (4.0, ARCHITECTURE §10 D61; contract: docs/health/README.md): its tracker's icon and name, one big value
// with its unit, a line, a thin bar (how far the day is) and one round button that logs without leaving the page. The
// tile itself is a link to the tracker's page. update(env) writes only what changed, so the focus and a screen reader
// stay where they are.

import { h, icon, iconHref, tapGuard } from './dom.js';
import { t } from './strings.js';

/**
 * @typedef {object} TileEnv
 * @property {number} now ms
 * @property {object[]} records the rides and workouts (newest first), [] until they are read
 *
 * @typedef {object} TileData
 * @property {string} value the big text ('1,250', '13:40', '--')
 * @property {string} [unit] small, after it
 * @property {string} [sub] one line under it
 * @property {number|null} [share] 0–1: the bar (null or absent: none)
 * @property {boolean} [done] the day's goal is reached: a check on the icon
 * @property {string} [label] what a screen reader says instead of value + unit + sub
 * @property {string} [href] another address than the spec's (the coach before it is set up)
 * @property {{ icon: string, label: string, run: (ctx: object, button: HTMLElement) => void }|null} [action]
 *
 * @typedef {object} TileSpec
 * @property {string} id a TODAY_TILES id (js/core/health-settings.js)
 * @property {'move'|'eat'|'body'|'coach'} group
 * @property {string} icon @property {string} title its copy key @property {string} href
 * @property {string[]} events the app events that change it ('water', 'settings'…)
 * @property {(ctx: object, env: TileEnv) => boolean} [shown] false: nothing to show for this rider (default: shown)
 * @property {boolean} [wide] the whole width
 * @property {number} [guardMs] how soon its button takes the next tap (default 600)
 * @property {(ctx: object, env: TileEnv) => TileData} data
 */

const set = (el, text) => { if (el.textContent !== text) el.textContent = text; };

/** @param {object} ctx @param {TileSpec} spec @returns {{ el: HTMLElement, spec: TileSpec, update: (env: TileEnv) => void }} */
export function createTile(ctx, spec) {
  const valueEl = h('b', { class: 'dtile__num u-num' });
  const unitEl = h('span', { class: 'dtile__unit' });
  const subEl = h('span', { class: 'dtile__sub' });
  const fill = h('span', { class: 'dtile__fill' });
  const bar = h('span', { class: 'dtile__bar', 'aria-hidden': 'true', hidden: true }, fill);
  const tick = h('span', { class: 'dtile__tick', 'aria-hidden': 'true', hidden: true }, icon('check'));
  const open = h('a', { class: 'dtile__open', href: spec.href, dataset: { fk: `tile-${spec.id}` } },
    h('span', { class: 'dtile__head', 'aria-hidden': 'true' },
      h('span', { class: 'dtile__ic' }, icon(spec.icon), tick),
      h('span', { class: 'dtile__title' }, t(spec.title))),
    h('span', { class: 'dtile__value', 'aria-hidden': 'true' }, valueEl, unitEl),
    h('span', { 'aria-hidden': 'true', class: 'dtile__foot' }, subEl, bar));
  const goIcon = icon('plus');
  const go = h('button', { class: 'dtile__go', type: 'button', hidden: true, dataset: { fk: `log-${spec.id}` } }, goIcon);
  let action = null;
  go.addEventListener('click', tapGuard(() => {   // a double tap logs once
    try {
      action?.run(ctx, go);
    } catch (err) {
      console.error(`[today] ${spec.id}`, err);
      ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
    }
  }, spec.guardMs ?? 600));
  const el = h('div', { class: ['dtile', `fam-${spec.id}`, spec.wide && 'dtile--wide'], dataset: { tile: spec.id } }, open, go);
  return {
    el,
    spec,
    update(env) {
      let d;
      try {
        d = spec.data(ctx, env);
      } catch (err) {
        console.error(`[today] ${spec.id}`, err);
        d = { value: t('common.dash') };
      }
      set(valueEl, d.value);
      set(unitEl, d.unit ?? '');
      set(subEl, d.sub ?? '');
      const href = d.href ?? spec.href;
      if (open.getAttribute('href') !== href) open.setAttribute('href', href);
      const share = typeof d.share === 'number' && Number.isFinite(d.share) ? Math.min(1, Math.max(0, d.share)) : null;
      bar.hidden = share === null;
      fill.style.setProperty('--p', (share ?? 0).toFixed(3));
      tick.hidden = d.done !== true;
      el.classList.toggle('is-done', d.done === true);
      const said = d.label ?? [d.value, d.unit].filter(Boolean).join(' ');
      open.setAttribute('aria-label', [t(spec.title), said, d.label ? '' : d.sub].filter(Boolean).join(': '));
      action = d.action ?? null;
      go.hidden = !action;
      if (action) {
        go.setAttribute('aria-label', action.label);
        const href = iconHref(action.icon);
        const use = goIcon.querySelector('use');
        if (use && use.getAttribute('href') !== href) use.setAttribute('href', href);
      }
    },
  };
}
