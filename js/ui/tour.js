// The walkthrough (4.10, ARCHITECTURE §10 D74, UX §7.82): lights up the real thing on the real page, with a few words in a
// bubble beside it. What it shows is data (js/core/tours.js); this file finds the element, scrolls to it, places the bubble,
// and goes from page to page. open(ctx, { first, page, onClose }) → close(). It lies under sheets and dialogs (--z-onb).
//
// Pages draw themselves again (a new number, a late list), so nothing is kept: each step looks its element up when it is
// shown and five times a second after that. A step whose element is not in sight is not there.
//
// Back: each step is a history entry of its own ({ tourGuard: n }, back-guard.js createStepGuard), so Back goes one step
// back, at the first one it closes the tour, and never leaves the app. Another page takes the place of the entry on top
// (ctx.tour.show), so that the entries end where the tour began.

import { FIRST_TOUR, pageAfter, stepKeys, stepsOf, tourPage } from '../core/tours.js';
import { TOUR_GUARD_KEY, createStepGuard } from './back-guard.js';
import { uid } from './controls.js';
import { h, icon, trapFocus } from './dom.js';
import { t } from './strings.js';

const TICK_MS = 200;      // how often the element is looked up again
const CALM_MS = 260;      // a page that has not changed for so long is ready
const READY_MS = 2200;    // and after so long the tour goes on with what is there
const LOST_TICKS = 4;     // an element that has gone stays gone
const PAD = 6;            // the light around the element
const GAP = 14;           // light → bubble
const EDGE = 12;          // bubble → edge of the screen
const SIDE_FROM = 700;    // from this width on the bubble stands beside the element

const view = () => document.getElementById('view');
const inSight = (el) => {
  if (!el.closest('#view, #tabs') || el.closest('[hidden]')) return false;
  const r = el.getBoundingClientRect();
  return r.width > 4 && r.height > 4;
};

/** The element of a step that is on the page now, or null. @param {import('../core/tours.js').TourStep} s */
export function findTarget(s) {
  for (const selector of s.at) {
    const el = [...document.querySelectorAll(selector)].find(inSight);
    if (el) return el;
  }
  return null;
}

/**
 * Where the light and the bubble go. All in CSS px of the screen. Pure, for the tests.
 * @param {{ target: { left: number, top: number, right: number, bottom: number }, bubble: { w: number, h: number },
 *   room: { left: number, top: number, right: number, bottom: number } }} o target: the element in sight; room: the screen
 *   without its strips
 * @returns {{ spot: { left: number, top: number, width: number, height: number }, left: number, top: number,
 *   side: 'right'|'left'|'below'|'above'|'over', arrow: number }} arrow: from the bubble's own edge, along it
 */
export function placeBubble({ target, bubble, room }) {
  const between = (v, min, max) => Math.max(min, Math.min(v, Math.max(min, max)));
  const x0 = between(target.left - PAD, room.left + 2, room.right);
  const x1 = between(target.right + PAD, x0, room.right - 2);
  const y0 = between(target.top - PAD, room.top + 2, room.bottom);
  let y1 = between(target.bottom + PAD, y0, room.bottom - 2);
  const wide = room.right - room.left >= SIDE_FROM || (room.bottom - room.top < 520 && room.right - room.left > 520);
  const need = { w: bubble.w + GAP + EDGE, h: bubble.h + GAP + EDGE };
  const midX = (x0 + x1) / 2;
  let side = 'over';
  if (wide && room.right - x1 >= need.w) side = 'right';
  else if (wide && x0 - room.left >= need.w) side = 'left';
  else if (room.bottom - y1 >= need.h) side = 'below';
  else if (y0 - room.top >= need.h) side = 'above';
  else if (room.bottom - need.h - y0 >= 72) {   // a tall card: its top is lit, the bubble under it
    side = 'below';
    y1 = room.bottom - need.h;
  }
  const spot = { left: x0, top: y0, width: x1 - x0, height: y1 - y0 };
  const midY = y0 + Math.min(spot.height, 120) / 2;
  let left = between(midX - bubble.w / 2, room.left + EDGE, room.right - EDGE - bubble.w);
  let top = between(midY - bubble.h / 2, room.top + EDGE, room.bottom - EDGE - bubble.h);
  if (side === 'right') left = x1 + GAP;
  else if (side === 'left') left = x0 - GAP - bubble.w;
  else if (side === 'below') top = y1 + GAP;
  else if (side === 'above') top = y0 - GAP - bubble.h;
  else top = room.bottom - EDGE - bubble.h;
  const beside = side === 'right' || side === 'left';
  const arrow = beside ? between(midY - top, 22, bubble.h - 22) : between(midX - left, 22, bubble.w - 22);
  return { spot, left, top, side, arrow };
}

/** The first tour as its pages, each with its steps. */
const firstParts = () => FIRST_TOUR.reduce((parts, s) => {
  if (parts.at(-1)?.page !== s.page) parts.push({ page: s.page, steps: [] });
  parts.at(-1).steps.push(s);
  return parts;
}, []);

/**
 * @param {object} ctx app context (ctx.tour: can(), show(hash), from js/app.js)
 * @param {{ first?: boolean, page?: string|null, onClose?: (o: { last: boolean }) => void }} o first: the first tour; page: the
 *   page it begins with (its own address must be open, or is opened); onClose: last: its last step was reached
 * @returns {() => void} close
 */
export function open(ctx, { first = false, page = null, onClose = null } = {}) {
  const now = Date.now();
  const who = () => ({ settings: ctx.settings, now });
  const part = (id) => ({ page: id, steps: stepsOf(id, who()) });
  const parts = first ? firstParts() : [part(page)];
  const base = location.hash || '#/today';
  const st = { part: 0, step: null, moving: 0, closed: false, lost: 0, box: '', reached: false };

  // ---- the parts on the screen ----
  const ids = { title: uid('tour'), text: uid('tour') };
  const spot = h('div', { class: 'tour__spot', 'aria-hidden': 'true' });
  const arrow = h('span', { class: 'tour__arrow', 'aria-hidden': 'true' });
  const mark = h('span', { class: 'tour__ic', 'aria-hidden': 'true' });
  const title = h('h2', { class: 'tour__title', id: ids.title, tabindex: '-1', 'aria-describedby': ids.text });
  const text = h('p', { class: 'tour__text', id: ids.text });
  const fill = h('span', { class: 'tour__fill' });
  const bar = h('div', { class: 'tour__bar', role: 'progressbar', 'aria-label': t('setup.progress'), 'aria-valuemin': '1' }, fill);
  const btn = (cls, fk, label, onClick, ...inside) => h('button', { class: cls, type: 'button', 'aria-label': label, dataset: { fk }, onClick }, inside);
  const back = btn('icon-btn tour__back', 'tour-back', t('common.back'), () => prev(), icon('arrow-left'));
  const shut = btn('icon-btn tour__close', 'tour-close', t('common.close'), () => close(), icon('close'));
  const go = btn('btn btn--primary tour__go', 'tour-next', t('setup.next'), () => next());
  const done = btn('icon-btn tour__done', 'tour-done', t('common.done'), () => close(), icon('check'));
  const bubble = h('div', { class: 'tour__bubble' }, arrow,
    h('div', { class: 'tour__head' }, mark, title, shut), text, h('div', { class: 'tour__foot' }, back, bar, done, go));
  bubble.addEventListener('click', (e) => e.stopPropagation());   // 4.16.1: a step replaces Next's icon, so root would not find it in the bubble any more
  const root = h('div', { class: 'tour is-moving', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': ids.title }, spot, bubble);
  root.addEventListener('click', (e) => {   // a tap beside the bubble goes on, but a page's tour ends with its page
    if (!bubble.contains(e.target) && !st.moving && (after() || (first && st.part < parts.length - 1))) next();
  });
  root.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') next();
    else if (e.key === 'ArrowLeft') prev();
    else if (e.key === 'Enter' && e.target === title) next();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  // ---- which steps there are ----
  const here = () => parts[st.part];
  const there = (s, i, all) => findTarget(s) !== null && !(s.instead && all.some((x) => x.id === s.instead && findTarget(x)));
  const seen = (p = here()) => p.steps.filter(there);
  const place0 = (s) => here().steps.indexOf(s);
  const after = () => seen().find((s) => place0(s) > place0(st.step)) ?? null;
  const before = () => seen().filter((s) => place0(s) < place0(st.step)).at(-1) ?? null;
  const nextPage = () => (first ? null : pageAfter(here().page, who()));
  const hashNow = () => (location.hash || '#/today').split('?')[0];
  const onPage = (p) => ctx.router.current && tourPage(p.page).routes.includes(ctx.router.current.route)
    && tourPage(p.page).routes.includes(hashNow().slice(2))
    && document.documentElement.dataset.route === ctx.router.current.route;   // the page itself, not the one it takes the place of

  /** How far: the steps up to this one, and all of them as far as one can know. */
  function count() {
    const all = seen();
    const n = all.indexOf(st.step) + 1;
    if (!first) return { n, total: all.length };
    const was = parts.slice(0, st.part).reduce((sum, p) => sum + (p.count ?? 0), 0);
    const come = parts.slice(st.part + 1).reduce((sum, p) => sum + p.steps.filter((s) => !s.instead).length, 0);
    return { n: was + n, total: was + all.length + come };
  }
  const depth = () => parts.slice(0, st.part).reduce((sum, p) => sum + (p.count ?? 1), 0) + Math.max(1, seen().indexOf(st.step) + 1);

  // ---- showing one ----
  function calm(on) {   // the page behind it: not to be tapped, focused or read
    for (const el of document.querySelectorAll('#view > *, #tabs > *')) el.inert = on;
  }

  function draw() {
    const [name, line] = stepKeys(first ? 'first' : here().page, st.step);
    const all = seen();
    here().count = all.length;
    const last = !after();
    const follow = last ? nextPage() : null;
    const end = last && !follow && !(first && st.part < parts.length - 1);
    if (end || (last && !first)) st.reached = true;
    const { n, total } = count();
    bubble.className = `tour__bubble fam-${here().page}`;
    mark.replaceChildren(icon(st.step.icon));
    title.textContent = t(name);
    text.textContent = t(line);
    back.hidden = n <= 1 && st.part === 0;
    bar.setAttribute('aria-valuemax', String(total));
    bar.setAttribute('aria-valuenow', String(n));
    bar.setAttribute('aria-valuetext', t('onb.stepOf', { n, total }));
    fill.style.width = `${Math.round((n / total) * 100)}%`;
    done.hidden = !follow;
    bar.hidden = !!follow;   // the page is done: room for the name of the next one
    go.classList.toggle('tour__go--page', !!follow);
    if (follow) {
      go.removeAttribute('aria-label');
      go.replaceChildren(icon(follow.icon), h('span', { class: 'btn__label' }, t(follow.label)), icon('chevron-right'));
    } else {
      go.setAttribute('aria-label', t(end ? 'common.done' : 'setup.next'));
      go.replaceChildren(icon(end ? 'check' : 'chevron-right'));
    }
  }

  /** What is fixed at the top of the page and would lie over the element. */
  const overHead = (scroller, el) => [...scroller.querySelectorAll('.page__head, .topbar, .subtabs, .wt-find')]
    .filter((x) => !x.contains(el) && getComputedStyle(x).position === 'sticky').reduce((sum, x) => sum + x.offsetHeight, 0);

  const roomNow = () => {
    const css = getComputedStyle(root);
    const px = (v) => parseFloat(v) || 0;
    return { left: px(css.paddingLeft), top: px(css.paddingTop), right: innerWidth - px(css.paddingRight), bottom: innerHeight - px(css.paddingBottom) };
  };

  function place({ scroll = false } = {}) {
    const el = findTarget(st.step);
    if (!el) return false;
    const room = roomNow();
    const size = { w: bubble.offsetWidth, h: bubble.offsetHeight };
    const scroller = el.closest('.page');
    const fixed = scroller ? [...scroller.querySelectorAll('.page__head, .topbar, .subtabs, .wt-find')].some((x) => x.contains(el) && getComputedStyle(x).position === 'sticky') : true;
    const box = () => {
      const r = el.getBoundingClientRect();
      if (fixed) return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      const p = scroller.getBoundingClientRect();
      return { left: Math.max(r.left, p.left), top: Math.max(r.top, p.top + overHead(scroller, el)), right: Math.min(r.right, p.right), bottom: Math.min(r.bottom, p.bottom) };
    };
    if (scroll && !fixed) {
      const p = scroller.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const top = p.top + overHead(scroller, el) + 14;
      const fits = r.top >= top - 8 && r.bottom <= p.bottom && placeBubble({ target: box(), bubble: size, room }).spot.height >= r.height;
      if (!fits) scroller.scrollTo({ top: scroller.scrollTop + r.top - top, behavior: 'instant' });
    }
    const target = box();
    const key = [target.left, target.top, target.right, target.bottom, size.w, size.h, room.right, room.bottom].map(Math.round).join();
    if (key === st.box) return true;
    st.box = key;
    const at = placeBubble({ target, bubble: size, room });
    const px = (v) => `${Math.round(v)}px`;
    const round = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    Object.assign(spot.style, { left: px(at.spot.left), top: px(at.spot.top), width: px(at.spot.width), height: px(at.spot.height),
      borderRadius: px(Math.min(Math.max(round, 8) + PAD, at.spot.height / 2)) });
    Object.assign(bubble.style, { left: px(at.left), top: px(at.top) });
    bubble.dataset.side = at.side;
    arrow.style.setProperty('--at', px(at.arrow));
    return true;
  }

  function show(s) {
    st.step = s;
    st.lost = 0;
    st.box = '';
    calm(true);
    draw();
    place({ scroll: true });
    root.classList.remove('is-moving');
    guard.hold(depth());
    try { title.focus({ preventScroll: true }); } catch { /* closing */ }
  }

  // ---- from page to page ----
  /** Open a part's page and wait until it has drawn itself; then its first step, or its last one on the way back. */
  function enter(i, { end = false } = {}) {
    const run = ++st.moving;
    st.part = i;
    st.step = null;
    root.classList.add('is-moving');
    const p = here();
    if (!onPage(p)) ctx.tour.show(tourPage(p.page).hash);
    const from = Date.now();
    let was = null;
    let since = from;
    const look = () => {
      if (st.closed || run !== st.moving) return;
      const at = Date.now();
      calm(true);
      const ready = onPage(p) && view()?.firstElementChild;
      const steps = ready ? seen(p) : [];
      const print = ready ? `${steps.map((s) => s.id).join()}|${view().firstElementChild.scrollHeight}` : null;
      if (print !== was) {
        was = print;
        since = at;
      }
      if (at - from < READY_MS && !(steps.length && at - since >= CALM_MS)) {
        setTimeout(look, 50);
        return;
      }
      st.moving = 0;
      if (steps.length) show(end ? steps.at(-1) : steps[0]);
      else if (end) back2();
      else onward();   // nothing to show there: the page after it
    };
    look();
  }

  function onward() {
    if (st.part + 1 < parts.length) {
      enterNext(st.part + 1);
      return;
    }
    const follow = nextPage();
    if (!follow) {
      close();
      return;
    }
    parts.push(part(follow.id));
    enterNext(parts.length - 1);
  }
  const enterNext = (i) => {
    guard.hold(depth() + 1);   // an entry for the next page first: its address takes this entry's place, not this page's
    enter(i);
  };
  const back2 = () => {
    if (st.part > 0) enter(st.part - 1, { end: true });
    else close();
  };

  function next() {
    if (st.closed || st.moving) return;
    const s = after();
    if (s) show(s);
    else onward();
  }

  function prev() {
    if (st.closed) return;
    if (st.moving) {   // Back while a page is on its way: the one before
      st.moving += 1;
      back2();
      return;
    }
    const s = before();
    if (s) show(s);
    else back2();
  }

  // ---- open and close ----
  const opener = document.activeElement?.dataset?.fk ?? null;
  const guard = createStepGuard({ onBack: prev, key: TOUR_GUARD_KEY });
  const tick = setInterval(() => {
    if (!ctx.tour.can() || document.querySelector('#overlay-root > :is(.sheet, .dialog)')) {
      close();   // a ride began by itself, or something has to be answered
      return;
    }
    if (st.moving || !st.step) return;
    if (!onPage(here())) {
      close({ stay: true });
      return;
    }
    calm(true);
    if (place()) st.lost = 0;
    else if (++st.lost >= LOST_TICKS) {
      if (after()) show(after());
      else if (before()) show(before());
      else close();
    }
  }, TICK_MS);
  const onSize = () => {
    st.box = '';
    if (!st.moving && st.step) place({ scroll: true });
  };
  window.addEventListener('resize', onSize);
  document.getElementById('overlay-root').append(root);
  const free = trapFocus(root);

  /** @param {{ stay?: boolean }} [o] stay: the app went somewhere else itself */
  function close({ stay = false } = {}) {
    if (st.closed) return;
    st.closed = true;
    clearInterval(tick);
    window.removeEventListener('resize', onSize);
    free();
    calm(false);
    root.classList.add('is-closing');
    setTimeout(() => root.remove(), 260);
    const shown = location.hash;
    const moved = shown !== base && !stay;
    if (guard.held > 0) {   // its entries go; a page's tour ends on the page it shows, the first one where it began
      if (moved && !first) {
        const onPop = () => {
          removeEventListener('popstate', onPop, true);
          ctx.router.go(shown);
        };
        addEventListener('popstate', onPop, true);
        setTimeout(() => removeEventListener('popstate', onPop, true), 1200);
      }
      guard.release();
    } else {
      guard.release();
      if (moved && first) ctx.router.go(base);
    }
    const focus = () => {
      const el = (opener && document.querySelector(`#view [data-fk="${CSS.escape(opener)}"]`)) ?? document.querySelector('#view [data-fk="tour"]') ?? view();
      if (!document.querySelector('#overlay-root > :is(.sheet, .dialog)')) el?.focus?.({ preventScroll: true });
    };
    focus();
    onClose?.({ last: st.reached });
  }

  enter(0);
  return () => close();
}
