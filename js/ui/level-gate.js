// The gate (4.11, ARCHITECTURE §10 D75, UX §7.83): while a level is tested, a small crown stands on what that level does not
// have, and a tap on it opens the levels instead. It is one table and one listener: no view knows about levels. An element
// counts through the `data-fk` it has anyway (TARGETS), or because it says so itself: `data-feat="friends.videos"`.
// Never behind it: what is there already (it opens, can be changed, exported and deleted), and whatever runs.
// js/app.js loads this file only while a level is tested.

import { featureById } from '../core/levels.js';

const fk = (...names) => names.map((n) => `[data-fk="${n}"]`);
const own = (lib, settings, setup) => {
  const made = new Set((setup?.entries ?? []).map((e) => e.what?.id));   // the first week's workouts are the app's present
  const count = (list) => (Array.isArray(list) ? list.filter((w) => !made.has(w.id)).length : 0);
  return count(lib?.workouts) + count(lib?.outdoor) + count(settings?.training?.custom);
};
const setupPlan = (ctx) => ctx.library?.get?.()?.plans?.find((p) => p.id === ctx.settings?.health?.setup?.plan) ?? null;

/**
 * What belongs to a feature. `stop`: a tap opens the levels; `mark`: the crown alone, the page opens (own data stays in reach);
 * `routes`: addresses that make something new; `have`: how many there are, for a feature with a `limit`; `when`: only then.
 */
export const TARGETS = Object.freeze({
  'ride.race': { stop: fk('chip-race') },
  'ride.scenic': { stop: fk('chip-video') },
  'ride.screen': { stop: ['.list-row[data-row="layout"]', '.list-row[data-row="float"]'] },
  'workouts.own': { stop: [...fk('new-workout', 'new-strength', 'new-bike-workout', 'new-outdoor-workout', 'add-to-new'),
    '[data-fk^="copy-strength-"]', '[data-fk^="copy-bike-"]', '[data-fk^="copy-outdoor-"]'], routes: [/^#\/edit\/new\b/],
  have: (ctx) => own(ctx.library?.get?.(), ctx.settings, setupPlan(ctx)) },
  sessions: { stop: [...fk('new-combo'), '[data-fk^="rs-copy-"]', '[data-fk^="rs-play-"]'] },
  // a plan of your own has a Delete under it: following that one is free
  'plans.ready': { mark: ['.sheet--plan [data-plan]:not([data-plan^="tp-"])'], stop: ['.sheet--plan:not(:has([data-fk="plan-delete"])) [data-fk="go"]'] },
  'plans.own': { stop: fk('new-plan', 'plan-new'),
    have: (ctx) => {
      const lib = ctx.library?.get?.();
      return (lib?.plans ?? []).filter((p) => p.id !== ctx.settings?.health?.setup?.plan).length + (lib?.rideplans ?? []).length;
    } },
  fasting: { mark: fk('go-fasting', 'sub-fasting'), stop: fk('fast-start', 'fast-start-at', 'fast-since-meal', 'fast-add', 'log-fasting'),
    when: (ctx) => !(ctx.health?.fasts?.entries?.() ?? []).some((e) => e.end === null) },
  // the tile's + is shut; its tick is for what is there
  supplements: { mark: fk('go-supplements', 'sub-supplements'), stop: [...fk('supp-add', 'supp-first', 'supp-add2'),
    '[data-fk="log-supplements"]:has([href="#i-plus"])'], routes: [/^#\/supplements\?add=/] },
  measures: { mark: fk('go-measures', 'sub-measures'), stop: fk('msr-waist', 'msr-add', 'log-measures'), routes: [/^#\/measures\?add=/] },
  labs: { stop: fk('lab-add') },
  'stats.strength': { stop: fk('stats-strength'), routes: [/only=strength\b/] },
  'stats.heart': { stop: fk('stats-heart'), routes: [/only=heart\b/] },
  'stats.fitness': { stop: fk('stats-fitness'), routes: [/only=fitness\b/] },
  'ai.coach': { mark: fk('go-coach', 'tile-coach'), stop: [...fk('ai-send', 'ai-setup', 'ai-reviews', 'ai-monday'), '[data-fk^="ai-q-"]'], enter: fk('ai-ask') },
  'ai.workout': { stop: fk('ai-maker') },
  'ai.meal': { stop: fk('food-ai', 'food-ai-setup', 'supp-label', 'supp-label-pick') },
  'ai.week': { stop: fk('ai-week') },
  film: { stop: fk('myex-film') },
});

/** Round and square things carry the crown on their corner, the others at their end. */
const CORNER = ':is(.icon-btn, .dtile__go, .dtile__open, .launch__item, .prog-grid__item, .subtab, .ai-ask__go)';

/**
 * Which selectors are shut now, by feature.
 * @param {object} ctx app context @param {object} plans config/plans.json
 * @returns {{ id: string, stop: string[], mark: string[], enter: string[], routes: RegExp[] }[]}
 */
export function shut(ctx, plans) {
  const ids = new Set([...Object.keys(TARGETS), ...plans.features.map((f) => f.id)]);
  const out = [];
  for (const id of ids) {
    const at = TARGETS[id] ?? {};
    if (!featureById(plans, id) || (at.when && !at.when(ctx))) continue;
    if (ctx.levels.allows(id, at.have?.(ctx) ?? 0)) continue;
    out.push({ id, stop: [...(at.stop ?? []), `[data-feat="${id}"]`], mark: at.mark ?? [], enter: at.enter ?? [], routes: at.routes ?? [] });
  }
  return out;
}

/** The crowns as a stylesheet: whatever a view draws later has them too. @param {{ stop: string[], mark: string[] }[]} list */
export function crownCss(list) {
  const all = list.flatMap((x) => [...x.stop, ...x.mark]);
  if (!all.length) return '';
  const is = `:is(${all.join(', ')})`;
  return [
    `:where(${all.join(', ')}) { position: relative; }`,
    `${is}:not(.list-row, ${CORNER})::after, ${is}.list-row::before { content: ""; flex: none; order: 9; inline-size: 18px; block-size: 18px; margin-inline-start: 2px; background: var(--lvl-crown); -webkit-mask: var(--lvl-crown-pic) center / contain no-repeat; mask: var(--lvl-crown-pic) center / contain no-repeat; }`,
    `${is}${CORNER}::after { content: ""; position: absolute; inset-block-start: 2px; inset-inline-end: 2px; inline-size: 16px; block-size: 16px; pointer-events: none; background: var(--lvl-crown); -webkit-mask: var(--lvl-crown-pic) center / contain no-repeat; mask: var(--lvl-crown-pic) center / contain no-repeat; }`,
  ].join('\n');
}

/**
 * Start the gate.
 * @param {object} ctx app context @param {{ open: (feature: string) => void, live?: () => boolean, doc?: Document }} o open: the levels sheet; live: something runs
 * @returns {{ update: () => void, stop: () => void }}
 */
export function startGate(ctx, { open, live = () => false, doc = globalThis.document }) {
  let list = [];
  const style = doc.createElement('style');
  style.id = 'level-gate';
  doc.head.append(style);
  const update = () => {
    list = ctx.levels.plans && ctx.levels.on ? shut(ctx, ctx.levels.plans) : [];
    const css = crownCss(list);
    if (style.textContent !== css) style.textContent = css;
  };
  const hit = (target, key) => (live() ? null : list.find((x) => x[key].length && target?.closest?.(x[key].join(', '))) ?? null);
  const halt = (e, at) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    open(at.id);
  };
  const onClick = (e) => {
    const at = hit(e.target, 'stop');
    if (at) halt(e, at);
  };
  const onKey = (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    const at = hit(e.target, 'enter');
    if (at) halt(e, at);
  };
  const win = doc.defaultView;
  win.addEventListener('click', onClick, true);
  win.addEventListener('keydown', onKey, true);
  // menus and the search go by the router
  const { go } = ctx.router;
  ctx.router.go = (hash, opts) => {
    const at = live() ? null : list.find((x) => x.routes.some((r) => r.test(hash)));
    return at ? open(at.id) : go(hash, opts);
  };
  const offs = ['library', 'settings', 'fasts', 'supplements'].map((type) => ctx.events.on(type, update));
  update();
  return {
    update,
    stop() {
      win.removeEventListener('click', onClick, true);
      win.removeEventListener('keydown', onKey, true);
      ctx.router.go = go;
      for (const off of offs) off();
      style.remove();
    },
  };
}
