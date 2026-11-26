// The #/ride view (UX_SPEC §3.2, §5.1–5.2; CONTRACT_CHANGES §8.6): shows ride-home.js while the recorder is idle or
// finished and ride-live.js while a ride is riding or paused, switching on recorder 'state' events without a reload
// (a view transition crossfade when available, none under reduced motion). After Finish the live view stays up to
// 1.5 s so the save can route to the summary without flashing home. ride-live.js owns the Back guard (a CloseWatcher
// plus a guard entry pushed only after a tap); ?go=1 (the manifest shortcut) is handed to ride-home, which focuses its
// main bike-card button.

import home from './ride-home.js';

const ACTIVE = new Set(['riding', 'paused']);
const FINISH_HOLD_MS = 1500;
const TRANSITION_GUARD_MS = 600;     // longest wait for a view transition's update callback

let liveModule = null;
let current = null;

/**
 * Lazily loaded live view (cached), so home keeps working even if the live module fails to load. Loading it also
 * starts its history-gesture tracker, so the taps on Ride home before a ride count for the Back guard (UX §7.11).
 */
function loadLive() {
  liveModule ??= import('./ride-live.js').then((m) => {
    try { m.trackHistoryGestures?.(); } catch (err) { console.error('[ride] gesture tracker failed', err); }
    return m.default;
  }, (err) => {
    liveModule = null;
    throw err;
  });
  return liveModule;
}

/**
 * Which sub-view a recorder state needs: riding / paused → 'live', idle / finished → 'home'.
 * @param {string} state recorder.state
 * @returns {'live'|'home'}
 */
export function modeFor(state) {
  return ACTIVE.has(state) ? 'live' : 'home';
}

/**
 * Whether a recorder 'state' event should switch views now, later (hold the live view after Finish while the
 * save routes to the summary) or not at all.
 * @param {'live'|'home'|null} shown the sub-view on screen
 * @param {{ state: string }} event recorder 'state' payload
 * @returns {'now'|'later'|'none'}
 */
export function switchPlan(shown, event) {
  const want = modeFor(event?.state);
  if (want === shown) return 'none';
  return shown === 'live' && event?.state === 'finished' ? 'later' : 'now';
}

function reducedMotion() {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

function create(root, ctx, params) {
  const st = { alive: true, mode: null, view: null, seq: 0, timer: 0, guard: 0, off: null };

  const swap = (mode, next, animate, seq) => {
    const run = () => {
      if (!st.alive || seq !== st.seq || st.mode === mode) return;
      const hadFocus = root.contains(globalThis.document?.activeElement);
      try { st.view?.unmount(); } catch (err) { console.error('[ride] unmount failed', err); }
      root.replaceChildren();
      st.view = next;
      st.mode = mode;
      try { next.mount(root, ctx, params); } catch (err) { console.error(`[ride] ${mode} mount failed`, err); }
      if (hadFocus && !root.contains(document.activeElement)) root.closest('#view')?.focus({ preventScroll: true });
    };
    const canAnimate = animate && typeof document.startViewTransition === 'function' && !reducedMotion()
      && document.visibilityState === 'visible';
    if (canAnimate) {
      try {
        const vt = document.startViewTransition(run);
        for (const p of [vt.ready, vt.finished, vt.updateCallbackDone]) p?.catch?.(() => {});   // skipped: fine
        // A transition skipped by another one (a route change) or stalled without frames still swaps: run() is
        // idempotent, so whichever comes first does the work.
        clearTimeout(st.guard);
        st.guard = setTimeout(() => {
          try { vt.skipTransition?.(); } catch { /* already done */ }   // a stalled transition's overlay eats taps
          run();
        }, TRANSITION_GUARD_MS);
        return;
      } catch { /* fall through: swap at once */ }
    }
    run();
  };

  const show = async (mode, animate) => {
    clearTimeout(st.timer);
    st.timer = 0;
    const seq = ++st.seq;             // also cancels a slower switch still loading
    if (st.mode === mode) return;
    let next = home;
    if (mode === 'live') {
      try {
        next = await loadLive();
      } catch (err) {
        console.error('[ride] live view failed to load', err);
        mode = 'home';
        next = home;
      }
    }
    if (!st.alive || seq !== st.seq) return;
    swap(mode, next, animate, seq);
  };

  st.off = ctx.recorder.on('state', (event) => {
    const plan = switchPlan(st.mode, event);
    if (plan === 'now') show(modeFor(event.state), true);
    else if (plan === 'later' && !st.timer) {
      st.timer = setTimeout(() => {
        st.timer = 0;
        if (st.alive && modeFor(ctx.recorder.state) === 'home') show('home', true);
      }, FINISH_HOLD_MS);
    }
  });

  const first = modeFor(ctx.recorder.state);
  show(first, false);
  if (first === 'home') loadLive().catch(() => {});   // warm the cache so Start ride switches without a gap

  return {
    destroy() {
      st.alive = false;
      clearTimeout(st.timer);
      clearTimeout(st.guard);
      st.off?.();
      try { st.view?.unmount(); } catch (err) { console.error('[ride] unmount failed', err); }
      st.view = null;
    },
  };
}

export default {
  id: 'ride',
  /**
   * @param {HTMLElement} root the view outlet
   * @param {object} ctx view context (js/app.js)
   * @param {{ id?: string|null, query?: object }} [params] query.go = '1' from the manifest shortcut
   */
  mount(root, ctx, params) {
    current?.destroy();
    current = create(root, ctx, params ?? {});
  },
  unmount() {
    current?.destroy();
    current = null;
  },
};
