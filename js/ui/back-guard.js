// Back guards for live screens (2.0 H5; UX_SPEC §7.11, ARCHITECTURE §10 D36): Android's Back (a CloseWatcher) and
// the browser's Back (a guard history entry, pushed only after a user activation that came after the last Back —
// Chrome's history-manipulation intervention) open the screen's own "Leave?" sheet instead of leaving.
// isActivationEvent, gestureTracker and trackHistoryGestures moved here from js/ui/views/ride-live.js, which
// re-exports them (tests/review-ride-ui.test.mjs imports them from there) and keeps its own guard steps for the live
// ride; createBackGuard() is the same guard as one object, for the player (#/train, views/train.js); createStepGuard()
// goes back through a row of questions (4.9, the setup). Nothing runs at import time; the page-wide tracker starts on first use (js/ui/train-controller.js starts it when the app builds).

// ---- Back and history gestures (UX §7.11) -------------------------------------------------------------------
// Chrome's history-manipulation intervention: when a page pushes a history entry without a user activation that came
// after the browser's last Back, the entry below is marked skippable and the system Back jumps over it — which closes
// the installed app mid-ride. So the live view pushes its guard entry only after such an activation (never from a
// popstate handler) and catches Android's Back first with a CloseWatcher, before history is involved at all.

const NO_ACTIVATION_KEYS = new Set(['Escape', 'Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock', 'Fn']);

/** The history-state key of the player's guard entry ({ trainGuard: token }: no router mDepth, so app.js treats it as
 * foreign; the live ride's entry is { rideGuard }). */
export const TRAIN_GUARD_KEY = 'trainGuard';

/** A guard entry left on top of a finished screen is taken off again this long after the first try (a closing
 * dialog's own history.back() may still be on its way). */
const POP_AGAIN_MS = 350;

/**
 * Whether an input event grants a user activation (HTML: keydown except Esc; touch activates at pointerup, mouse at
 * pointerdown, so pointerup covers both) — confirmed by navigator.userActivation.isActive where the browser has it.
 * @param {{ type: string, key?: string }|null} ev
 * @param {{ isActive: boolean }|null} [userActivation]
 */
export function isActivationEvent(ev, userActivation = globalThis.navigator?.userActivation) {
  if (!ev) return false;
  if (ev.type === 'keydown') {
    if (NO_ACTIVATION_KEYS.has(ev.key)) return false;
  } else if (ev.type !== 'pointerup' && ev.type !== 'touchend' && ev.type !== 'mousedown') {
    return false;
  }
  return userActivation ? userActivation.isActive === true : true;
}

/**
 * Follow activations and the browser's own Backs (Navigation API `navigate` with navigationType 'traverse' and
 * userInitiated; without it, any popstate that reaches window — dom.js swallows the pops of its own history.back()).
 * A script history.back() does not cancel Chrome's activation, the user's Back does.
 * @param {object} [win] window (or a fake EventTarget in tests)
 * @param {{ isActivation?: (ev: object) => boolean }} [opts]
 * @returns {{ pushAllowed(): boolean, dispose(): void }}
 */
export function gestureTracker(win = globalThis, { isActivation = isActivationEvent } = {}) {
  const st = { seq: 0, act: 0, back: 0 };
  const offs = [];
  const on = (target, type, fn, opts) => {
    if (typeof target?.addEventListener !== 'function') return false;
    target.addEventListener(type, fn, opts);
    offs.push(() => target.removeEventListener(type, fn, opts));
    return true;
  };
  const act = (ev) => { if (isActivation(ev)) st.act = ++st.seq; };
  const back = () => { st.back = ++st.seq; };
  const opts = { capture: true, passive: true };
  on(win, 'pointerup', act, opts);
  on(win, 'keydown', act, opts);
  const nav = win?.navigation;
  const precise = on(nav, 'navigate', (ev) => {
    if (ev?.navigationType === 'traverse' && ev.userInitiated !== false) back();
  });
  if (!precise) on(win, 'popstate', back, { capture: true });
  return {
    /** A pushState now would be honoured: an activation came after the last Back. */
    pushAllowed: () => st.act > st.back,
    dispose() { for (const off of offs.splice(0)) off(); },
  };
}

let gestures = null;

/**
 * The page-wide tracker, started on first use and kept for the page's life (views/ride.js starts it as soon as the
 * live view's module loads, and js/ui/train-controller.js when the app builds, so the taps before a ride or a
 * workout count).
 * @returns {{ pushAllowed(): boolean, dispose(): void } | null}
 */
export function trackHistoryGestures() {
  if (!gestures && typeof globalThis.addEventListener === 'function') gestures = gestureTracker(globalThis);
  return gestures;
}

/**
 * Android's system Back as a CloseWatcher, again and again: a new one is made inside each close event, which keeps
 * working without a user activation. @param {object} win @param {() => void} onClose @returns {() => void} stop
 */
function watchCloses(win, onClose) {
  let on = true;
  let watcher = null;
  const watch = () => {
    const Watcher = win?.CloseWatcher;
    if (!on || typeof Watcher !== 'function') return;
    let w;
    try {
      w = new Watcher();
    } catch {
      return;
    }
    watcher = w;
    w.addEventListener('close', () => {
      if (watcher === w) watcher = null;
      if (!on) return;
      watch();
      onClose();
    });
  };
  watch();
  return () => {
    on = false;
    const w = watcher;
    watcher = null;
    try { w?.destroy?.(); } catch { /* already gone */ }
  };
}

// ---- one guard as an object (the player) -------------------------------------------------------------------

/**
 * A Back guard for one live screen: while armed, a Back — Android's system Back through a CloseWatcher (a new one is
 * made inside each close event, which keeps working without a user activation), or the browser's Back landing on the
 * entry below the guard entry — runs `onBack` instead of leaving. The guard entry ({ [key]: token }, `href` as its
 * URL) is pushed at arm() when an activation came after the last Back (the Start tap that opened the player), else at
 * the next tap or key press, never from popstate (Chrome would mark the entry below skippable), and never over an
 * open overlay's entry. 4.17.1: a popstate without a state is no Back but an address that has just come in (a widget's
 * link, a reminder): the router gives every entry it has shown a state. A screen remounted on its own guard entry (a Diagnostics round trip) adopts it.
 * @param {{ href?: string|null, onBack: () => void, key?: string, win?: object,
 *   tracker?: { pushAllowed(): boolean }|null }} opts href: the screen's hash ('#/train'); win: window (a fake in
 *   tests); tracker: the page-wide gesture tracker (trackHistoryGestures())
 * @returns {{ arm(): void, release(): void, dispose(): void, readonly armed: boolean, readonly pushed: boolean }}
 *   release(): disarm and take the guard entry off the top when it is still there (the activity ended on this
 *   screen); dispose(): disarm and leave history alone (the screen is unmounted by a navigation)
 */
export function createBackGuard({ href = null, onBack, key = TRAIN_GUARD_KEY, win = globalThis,
  tracker = trackHistoryGestures() } = {}) {
  const token = `${key}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  let armed = false;
  let guard = null;          // the token of our entry (ours, or adopted on a remount)
  let guardDue = false;      // an entry is wanted and not pushed yet
  let unwatch = () => {};
  let offs = [];
  const hist = () => win?.history ?? null;
  const fire = () => {
    try {
      onBack?.();
    } catch (err) {
      console.error('[back-guard] onBack failed', err);
    }
  };
  const listen = (type, fn, opts) => {
    if (typeof win?.addEventListener !== 'function') return;
    win.addEventListener(type, fn, opts);
    offs.push(() => win.removeEventListener(type, fn, opts));
  };
  const push = () => {
    const h = hist();
    if (!armed || !guardDue || !h) return;
    if (h.state?.[key]) {   // our own entry is on top already (a remount)
      guard = h.state[key];
      guardDue = false;
      return;
    }
    if (h.state?.overlay) return;   // never bury an open overlay's entry; the next tap tries again
    try {
      h.pushState({ [key]: guard ?? token }, '', href ?? win.location?.href);
      guard = guard ?? token;
      guardDue = false;
    } catch {
      // stays due
    }
  };
  const disarm = () => {
    armed = false;
    for (const off of offs.splice(0)) {
      try { off(); } catch { /* gone */ }
    }
    unwatch();
  };
  return {
    get armed() { return armed; },
    get pushed() { return guard !== null && !guardDue; },
    arm() {
      if (armed) return;
      armed = true;
      offs = [];
      const st = hist()?.state;
      guard = st?.[key] ?? guard;
      guardDue = !(st?.[key]);
      if (guardDue && tracker?.pushAllowed?.() === true) push();
      const onGesture = (ev) => { if (guardDue && isActivationEvent(ev)) push(); };
      listen('pointerup', onGesture, { capture: true, passive: true });
      listen('keydown', onGesture, { capture: true });
      listen('popstate', (ev) => {
        if (!armed) return;
        const s = ev?.state;
        if (s?.overlay) return;                                   // an overlay entry: dom.js's business
        if (guard && s?.[key] === guard) { guardDue = false; return; }   // onto our guard again (Forward)
        guardDue = true;                                          // re-armed for the next tap, not pushed here
        if (s === null || s === undefined) return;                // 4.17.1: a new address (a widget, a reminder), no Back
        fire();
      });
      unwatch = watchCloses(win, fire);
    },
    release() {
      disarm();
      let popped = false;
      const pop = () => {
        const h = hist();
        if (popped || !guard || armed || h?.state?.[key] !== guard) return;
        popped = true;
        try { h.back(); } catch { /* nothing to pop */ }
      };
      pop();
      (typeof win?.setTimeout === 'function' ? win : globalThis).setTimeout(pop, POP_AGAIN_MS);
    },
    dispose() {
      disarm();
    },
  };
}

// ---- a guard for a row of questions (4.9, the setup) --------------------------------------------------------

/** The history-state key of the setup's entries ({ setupGuard: n }: the n-th of them). */
export const SETUP_GUARD_KEY = 'setupGuard';
/** The walkthrough's (4.10, js/ui/tour.js). */
export const TOUR_GUARD_KEY = 'tourGuard';

/**
 * Back through a row of questions: as many history entries as there are Backs from the one shown, so that several in a
 * row work — the browser's Back and the Android app's know nothing but the history; Chrome's system Back comes as a
 * CloseWatcher and leaves the entries alone. Pushed under the rules above: only after an activation that came after the
 * last Back, else at the next tap, and never over an open overlay's entry. Too many entries do no harm: each Back runs
 * onBack. The ones of an earlier page life (a reload in the middle) are adopted.
 * @param {{ onBack: () => void, key?: string, win?: object, tracker?: { pushAllowed(): boolean }|null }} opts
 * @returns {{ hold(n: number): void, release(): void, readonly held: number }} hold: so many Backs lead on from here;
 *   release: disarm and take every entry off again
 */
export function createStepGuard({ onBack, key = SETUP_GUARD_KEY, win = globalThis, tracker = trackHistoryGestures() }) {
  let want = 0;
  let at = 0;                // our entries up to the top one, when it was looked at last
  let armed = false;
  let offs = [];
  const numberOf = (state) => (Number.isInteger(state?.[key]) && state[key] > 0 ? state[key] : 0);
  const listen = (type, fn) => {
    win.addEventListener(type, fn, { capture: true });
    offs.push(() => win.removeEventListener(type, fn, { capture: true }));
  };
  const push = () => {
    const { history: h } = win;
    if (h.state?.overlay) return;   // never bury an open overlay's entry; the next tap tries again
    at = numberOf(h.state);
    try {
      for (; at < want; at += 1) h.pushState({ [key]: at + 1 }, '', win.location?.href);
    } catch { /* stays due */ }
  };
  const arm = () => {
    armed = true;
    at = numberOf(win.history.state);
    const onGesture = (ev) => { if (at < want && isActivationEvent(ev)) push(); };
    listen('pointerup', onGesture);
    listen('keydown', onGesture);
    listen('popstate', (ev) => {
      if (ev?.state?.overlay) return;   // an overlay's entry: dom.js's business
      const n = numberOf(ev?.state);
      const forward = n > 0 && n >= at;
      at = n;
      if (!forward) onBack();
    });
    offs.push(watchCloses(win, onBack));
  };
  return {
    get held() { return at; },
    hold(n) {
      want = n;
      if (!armed) arm();
      if (at < want && tracker?.pushAllowed?.() === true) push();
    },
    release() {
      armed = false;
      want = 0;
      for (const off of offs.splice(0)) off();
      let gone = false;
      const pop = () => {   // again a moment later: a closing dialog's own history.back() may still be on its way
        const n = numberOf(win.history.state);
        if (gone || armed || !n) return;
        gone = true;
        win.history.go(-n);
      };
      pop();
      win.setTimeout(pop, POP_AGAIN_MS);
    },
  };
}
