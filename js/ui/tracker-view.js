// What every health tracker's page shares (4.0, docs/health/README.md): the head with its title, its own buttons and the
// gear, the sub-tabs of its tab, a body, and redrawing on the app's events while it is shown. A page gives `draw(view)`,
// which fills view.body; the scroll place and the focused control (data-fk) stay across a redraw.

import { clear, h } from './dom.js';
import { pageHead } from './page-head.js';
import { subTabs } from './sub-tabs.js';

/**
 * @param {{ id: string, group: 'eat'|'body'|null, title: () => string, events: string[], cls?: string, clockMs?: number,
 *   actions?: (view: TrackerView) => (Node|null|false)[], draw: (view: TrackerView) => (Node|string|null|false)[],
 *   opened?: (view: TrackerView) => void, closed?: (view: TrackerView) => void }} o
 *   opened: once after the first drawing (deep links: view.query.add, .open…); clockMs: redraw this often
 * @returns {{ id: string, mount: Function, unmount: Function }} a view module (CONTRACT_CHANGES §8.6)
 *
 * @typedef {object} TrackerView
 * @property {object} ctx @property {Record<string, string>} query the address's query @property {HTMLElement} body
 * @property {HTMLElement} page @property {() => void} refresh draw again in place @property {boolean} alive
 * @property {object} state the page's own memory while it is shown (the day, a filter…)
 */
export function trackerView(o) {
  let view = null;
  const close = () => {
    if (!view) return;
    view.alive = false;
    for (const off of view.offs.splice(0)) off();
    o.closed?.(view);
    view = null;
  };
  return {
    id: o.id,
    /** @param {HTMLElement} root @param {object} ctx @param {{ query?: Record<string, string> }} [params] */
    mount(root, ctx, params = {}) {
      close();
      const v = { ctx, query: { ...(params.query ?? {}) }, state: {}, alive: true, offs: [],
        body: h('div', { class: ['page__body', 'tracker', o.cls] }), page: null, refresh: () => {} };
      view = v;
      v.page = h('div', { class: 'page' }, pageHead(ctx, { title: o.title(), actions: o.actions?.(v) ?? [] }),
        o.group && subTabs(ctx, o.group, o.id), v.body);
      v.refresh = () => {
        if (!v.alive) return;
        const active = globalThis.document?.activeElement;
        const fk = active && v.body.contains(active) ? active.dataset?.fk ?? null : null;
        const top = v.page.scrollTop;
        v.body.replaceChildren(...o.draw(v).flat().filter(Boolean));
        v.page.scrollTop = top;
        if (fk) v.body.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus?.({ preventScroll: true });
      };
      clear(root).append(v.page);
      for (const type of new Set(['settings', 'day', ...o.events])) v.offs.push(ctx.events.on(type, () => v.refresh()));
      if (o.clockMs) {
        const clock = setInterval(() => v.refresh(), o.clockMs);
        v.offs.push(() => clearInterval(clock));
      }
      v.refresh();
      o.opened?.(v);
    },
    unmount: close,
  };
}
