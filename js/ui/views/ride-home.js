// Ride home (#/ride while no ride is active, UX_SPEC §5.1): greeting, week card (weekly ring, streak, day strip),
// Today's ride card (goal chips + goal sheet), install card, and the bike card in every state — unsupported, never
// paired, known bike, connecting (steps), ready (live readings, knob level, Start ride), asleep / reconnecting
// (retry countdown), inline connect errors, the line after Momentum let go of an unused bike (D13) — plus the
// heart-rate strap and demo entry points. Mounted by views/ride.js. Parts are rebuilt only when their structure
// changes; live numbers update text at ≤ 4 Hz.
// 1.1: last week's recap and the backup reminder under the greeting (UX §7.20, D16; their rules: ../home-cards.js).
// 1.3: the coach pick card after them, placed by the same rule (UX §7.27, D23; ../coach-card.js).
// 1.5: the Today card's "Video…" chip, last in its row (UX §5.1.5, D30; built by ../scenic.js).
// 2.0: a slot for the what's-new card at the end of those cards (UX §9.27, PLAN §4.10; filled by ../whats-new.js).

import { h, icon, banner, longPress, announce, tapGuard } from '../dom.js';
import { t, ERROR_KEYS } from '../strings.js';
import { DASH, DATE_LOCALE, isNum, fmtInt, fmtDayLabel, greetingKey } from '../../core/format.js';
import { weekProgress, streak, isDemoRide } from '../../ride/metrics.js';
import {
  openGoalSheet, openConnectionSheet, openBikeNotListedSheet, openHrStrapSheet, openDemoSheet, pressRepeat, goalEnv,
  todayOption, todayChips, pressedChipId, inlineDay,
} from '../sheets.js';
import {
  CARD_KV, backupCopy, backupReminder, lastWeekRecap, readCardMemory, recapCopy, recapVisible,
} from '../home-cards.js';
import { openWorkoutsSheet, workoutChip, workoutOption } from '../workout-picker.js';   // 1.3 guided workouts
import { buildPlanCard, planCardModel } from '../training-plan.js';   // 1.3 training plans (UX §7.26, D22)
import { createCoachCard } from '../coach-card.js';   // 1.3 coach pick (UX §7.27, D23)
import { createUpNext } from '../up-next.js';   // 2.4 Up next (UX §7.46)
import { createComboCard } from '../combo-run.js';   // 2.4.2 the running session (UX §7.47)
import { openRaceSheet, raceToday } from '../race.js';   // 1.4 race your past self (UX §5.1.5, §7.28)
import { videoChip, videoChipKey } from '../scenic.js';   // 1.5 scenic video rides: the "Video…" chip (UX §5.1.5)
import { mountWhatsNew } from '../whats-new.js';   // 2.0 what's new (UX §9.27, PLAN §4.10): its card fills a slot here
import { isRide } from '../../core/activity.js';   // 2.0 (PLAN §3.10): "Last ride" counts rides only
import { strengthDaysThisWeek, strengthGoalShown } from '../../train/strength-week.js';   // 2.1 strength days (D38)
import { baseLapRule, nextLapRule, sameLapRule } from '../../core/lap-rule.js';   // 2.14.1 this ride's laps
import { lapRuleText, openLapRuleSheet } from '../lap-rule-sheet.js';

/** Per-device UI memory (CONTRACT_CHANGES §1.6, lead decision D3). */
export const UI_KEY = 'momentum.ui';

const TICK_MS = 250;                         // live line, countdown, "no data" copy (UX §7.1: ≤ 4 updates / s)
const CLOCK_MS = 30_000;                     // greeting, day change, install snooze
const CANCEL_AFTER_MS = 3000;                // UX §5.1.3: Cancel appears after 3 s of connecting
const ASLEEP_AFTER_MS = 210_000;             // UX §7.5: the TEB6 console sleeps after 4 min
const NO_DATA_SEC = 15;
const NO_DATA_LONG_SEC = 30;
const INSTALL_SNOOZE_MS = 30 * 86_400_000;   // UX §5.10
const STRAP_FRESH_MS = 5000;
const SHORT_VIEWPORT = '(max-height: 799px)';
const BUSY = new Set(['requesting', 'connecting']);
const COMPACT_KINDS = new Set(['connecting', 'ready', 'asleep']);

/** Title and line keys of the Ready card per readyVariant() (UX §5.1.3). */
export const READY_COPY = Object.freeze({
  ready: Object.freeze(['ready.title', 'ready.line']),
  manual: Object.freeze(['ready.manualTitle', 'ready.manualLine']),
  cooldown: Object.freeze(['ready.cooldownTitle', 'ready.cooldownLine']),
  noData: Object.freeze(['ready.noDataTitle', 'ready.noDataLine']),
  noData30: Object.freeze(['ready.noDataTitle', 'ready.noData30']),
});

// ---- pure helpers ----------------------------------------------------------------------------------------------

/**
 * Bike card state (UX §5.1.2, first match wins): unsupported (no Web Bluetooth here and no demo, or the bike layer
 * reported 'unsupported'), connecting, ready, asleep (reconnecting), offline (idle / disconnected / error).
 * @param {{ supported: boolean, demo: boolean, state: string, errorCode?: string|null }} input
 * @returns {'unsupported'|'connecting'|'ready'|'asleep'|'offline'}
 */
export function bikeKind({ supported, demo, state, errorCode = null }) {
  if (!demo && (!supported || errorCode === 'unsupported')) return 'unsupported';
  if (BUSY.has(state)) return 'connecting';
  if (state === 'connected') return 'ready';
  if (state === 'reconnecting') return 'asleep';
  return 'offline';
}

/**
 * "Asleep" rather than "Reconnecting" wording (UX §5.1.3, §7.5): no pedalling since the bike connected, or the
 * drop came ≥ 210 s after the last pedalling second.
 * @param {{ lastPedalAt: number|null, connectedAt?: number|null, droppedAt?: number|null }} input epoch ms
 * @returns {boolean}
 */
export function isAsleep({ lastPedalAt, connectedAt = null, droppedAt = null }) {
  if (!isNum(lastPedalAt)) return true;
  if (isNum(connectedAt) && lastPedalAt < connectedAt) return true;
  return isNum(droppedAt) && droppedAt - lastPedalAt >= ASLEEP_AFTER_MS;
}

/**
 * Seconds without bike data, counted from the later of the last reading and the moment the bike connected
 * (lastDataAt survives drops, so a fresh connection restarts the count).
 * @param {number} now
 * @param {number|null} lastDataAt
 * @param {number|null} connectedAt
 * @returns {number|null}
 */
export function dataAgeSec(now, lastDataAt, connectedAt) {
  const from = Math.max(isNum(lastDataAt) ? lastDataAt : -Infinity, isNum(connectedAt) ? connectedAt : -Infinity);
  return Number.isFinite(from) ? Math.max(0, (now - from) / 1000) : null;
}

/**
 * Ready card wording (UX §5.1.3): no data for 30 s / 15 s first, then the lock-out while pedalling ("Cooling
 * down?"), then auto-start off ("Ready when you are"), else "Ready — start pedalling".
 * @param {{ autoStart?: boolean, lockout?: boolean, pedalling?: boolean, dataAgeSec?: number|null }} input
 * @returns {'ready'|'manual'|'cooldown'|'noData'|'noData30'}
 */
export function readyVariant({ autoStart = true, lockout = false, pedalling = false, dataAgeSec: age = null }) {
  if (isNum(age) && age >= NO_DATA_LONG_SEC) return 'noData30';
  if (isNum(age) && age >= NO_DATA_SEC) return 'noData';
  if (lockout && pedalling) return 'cooldown';
  return autoStart === false ? 'manual' : 'ready';
}

/**
 * Connecting steps (UX §5.1.3). With the chooser: choose → connecting → reading; without it (Reconnect, the silent
 * reconnect at launch, the demo): "Reconnecting to ‘X’…" (demo: "Connecting…") → reading, current from the start.
 * @param {{ chooser: boolean, phase: 'choose'|'link'|'read', name: string, known: boolean, demo?: boolean }} input
 * @returns {{ key: string, params: object, status: 'done'|'current'|'todo' }[]}
 */
export function connectSteps({ chooser, phase, name, known, demo = false }) {
  const status = (i, cur) => (i < cur ? 'done' : i === cur ? 'current' : 'todo');
  if (chooser) {
    const cur = phase === 'choose' ? 0 : phase === 'link' ? 1 : 2;
    return [
      { key: known ? 'connect.step.choose' : 'connect.step.chooseFirst', params: { name }, status: status(0, cur) },
      { key: 'connect.step.connecting', params: {}, status: status(1, cur) },
      { key: 'connect.step.reading', params: {}, status: status(2, cur) },
    ];
  }
  const cur = phase === 'read' ? 1 : 0;
  return [
    demo ? { key: 'connect.step.connecting', params: {}, status: status(0, cur) }
      : { key: 'connect.step.reconnecting', params: { name }, status: status(0, cur) },
    { key: 'connect.step.reading', params: {}, status: status(1, cur) },
  ];
}

/**
 * Not-connected bike card (UX §5.1.3): the primary action and label, the chooser hint or "Choose another bike",
 * the inline error for bike.lastErrorCode and its extra text buttons. After 'no-service' the held device is the wrong
 * one (another gadget, or the console's cadence-only identity): Reconnect would only pick it again, so the chooser
 * leads ("Find my bike" / "Connect bike", with the "choose ‘X’" hint for a known bike). After Momentum let go of an
 * unused bike on a computer (`released` 'idle', ARCHITECTURE §10 D13, UX §7.18) a plain line says so (`notice`);
 * an error, when there is one, says more.
 * @param {{ known: boolean, canReconnect: boolean, errorCode?: string|null, demo?: boolean,
 *   released?: 'background'|'idle'|null, idleMin?: number|null }} input released / idleMin: ctx.released
 * @returns {{ primary: { action: 'connect'|'reconnect', key: string, icon: string }, chooseOther: boolean,
 *   chooseHint: boolean, error: { key: string, plain: boolean } | null, errorActions: string[], demo: boolean,
 *   notice: { key: string, params: object } | null }}
 */
export function offlineModel({ known, canReconnect, errorCode = null, demo = false, released = null, idleMin = null }) {
  const code = !demo && errorCode && errorCode !== 'unsupported' && Object.hasOwn(ERROR_KEYS, errorCode) ? errorCode : null;
  const held = canReconnect && code !== 'no-service';
  const action = held ? 'reconnect' : 'connect';
  let key = action === 'reconnect' ? 'bike.reconnect' : known ? 'bike.connect' : 'bike.find';
  if (code === 'gatt' || code === 'timeout') key = 'common.tryAgain';
  const errorActions = {
    permission: ['fix'], 'permission-location': ['fix'], gatt: ['diagnostics'], 'no-service': ['showAll', 'diagnostics'],
  }[code] ?? [];
  return {
    primary: { action, key, icon: action === 'reconnect' ? 'refresh' : 'bluetooth' },
    chooseOther: held && !demo,
    chooseHint: known && !held && !demo,
    error: code ? { key: ERROR_KEYS[code], plain: code === 'cancelled' } : null,
    errorActions,
    demo,
    notice: !demo && !code && released === 'idle' && isNum(idleMin) && idleMin > 0
      ? { key: 'bike.releasedIdle', params: { min: idleMin } } : null,
  };
}

/**
 * Unsupported card copy (UX §5.1.3): https / no adapter / default (+ the iPhone line), and whether "Open in Chrome"
 * leads (Android in a browser without Web Bluetooth).
 * @param {{ hasBluetooth: boolean, secure: boolean, ios?: boolean, android?: boolean, noAdapter?: boolean }} env
 * @returns {{ title: string, body: string, extra: string|null, openChrome: boolean }} string keys
 */
export function unsupportedModel({ hasBluetooth, secure, ios = false, android = false, noAdapter = false }) {
  if (!secure) return { title: 'unsup.httpsTitle', body: 'unsup.httpsBody', extra: null, openChrome: false };
  if (noAdapter) return { title: 'unsup.noAdapterTitle', body: 'unsup.noAdapterBody', extra: null, openChrome: false };
  return { title: 'unsup.title', body: 'unsup.body', extra: ios ? 'unsup.ios' : null,
    openChrome: android && !hasBluetooth };
}

/**
 * Ready card live line parts (UX §5.1.3): "80 rpm" · heart rate "92" · "148 W" (+ est.); a part is null when
 * unavailable. `stats` is recorder.stats() (cadence, heartRate, power3s), `power` the resolved power source.
 * @param {{ cadence?: number|null, heartRate?: number|null, power3s?: number|null }} stats
 * @param {'estimate'|'bike'|null} power
 * @returns {{ cadence: string|null, hr: string|null, power: string|null, est: boolean }}
 */
export function liveParts(stats, power) {
  return {
    cadence: isNum(stats?.cadence) ? `${fmtInt(stats.cadence)} ${t('unit.rpm')}` : null,
    hr: isNum(stats?.heartRate) ? fmtInt(stats.heartRate) : null,
    power: power && isNum(stats?.power3s) ? `${fmtInt(stats.power3s)} ${t('unit.w')}` : null,
    est: power === 'estimate',
  };
}

/**
 * The streak line of the week card (UX §5.1.4): "New week, fresh ring." on a Monday with nothing ridden after a
 * missed week; "Ride today to start a streak"; "3-day streak" + "Ride today to make it 4" / "Back tomorrow to make
 * it 5".
 * @param {ReturnType<typeof streak>} st metrics.streak()
 * @param {ReturnType<typeof weekProgress>} week metrics.weekProgress()
 * @returns {{ title: string, sub: string }}
 */
export function streakLine(st, week) {
  const monday = week.daysLeft === 7;
  if (monday && week.minutes === 0 && !st.thisWeekMet && st.weeks === 0) return { title: t('streak.fresh'), sub: '' };
  // 2.0: "Ride or work out today to start a streak" once a workout keeps the streak (insights.streak().withWorkouts)
  if (!(st.days > 0)) return { title: t(st.withWorkouts ? 'streak.startBoth' : 'streak.start'), sub: '' };
  const next = t(st.todayCounted ? 'streak.tomorrow' : 'streak.makeIt', { n: st.days + 1 });
  return { title: t('streak.days', { n: st.days }), sub: next };
}

/**
 * Everything the week card shows (UX §5.1.4): ring fill, centre, big line, sub-line, compact line, streak line and
 * the day strip (a day is done at ≥ 10 min, the streak rule). Demo rides never count. 2.0: a day of the strip with
 * a counted workout carries `workout` (its drawn mark, PLAN §9). 2.1 (H7, D38): `strength`, the strength-days line
 * ("Strength · 1 of 2 days", met "Strength · 2 of 2 days · done"; UX §9.25.1) once a strength workout exists and the
 * goal is on (js/train/strength-week.js), else null.
 * @param {object[]} rides saved records (any order, any kind)
 * @param {{ weeklyMinutes?: number, strengthDays?: number, now?: number, locale?: string }} [opts] strengthDays:
 *   settings.goals.strengthDays (missing: the default, 2)
 */
export function weekModel(rides, { weeklyMinutes = 150, strengthDays, now = Date.now(), locale = DATE_LOCALE } = {}) {
  const w = weekProgress(rides, weeklyMinutes, now);
  const st = streak(rides, now, { weeklyMinutes: w.goal });
  const letter = new Intl.DateTimeFormat(locale, { weekday: 'narrow' });
  const done = w.met;
  const counts = { value: w.minutes, goal: w.goal };
  const sw = strengthGoalShown(rides, strengthDays) ? strengthDaysThisWeek(rides, { now, goal: strengthDays }) : null;
  return {
    pct: w.goal > 0 ? Math.min(1, w.minutes / w.goal) : 0,
    done,
    value: w.minutes,
    goal: w.goal,
    big: done ? t('week.done', counts) : t('week.toGo', { n: w.remaining }),
    sub: done ? t('week.doneSub', { n: w.daysLeft }) : t('week.perDay', { n: w.daysLeft, perDay: w.perDay }),
    compact: t(done ? 'week.done' : 'week.compact', counts),
    streak: streakLine(st, w),
    days: w.days.map((d) => {
      const [y, m, day] = d.date.split('-').map(Number);
      return { letter: letter.format(new Date(y, m - 1, day)), done: d.done, today: d.today, workout: d.workout === true };
    }),
    strength: sw && { days: sw.days, goal: sw.goal, met: sw.met,
      text: t(sw.met ? 'week.strength.done' : 'week.strength.line', { days: fmtInt(sw.days), n: fmtInt(sw.goal) }) },
  };
}

/**
 * Greeting (UX §5.1.1): "Good evening" / "Hello" by local hour, ", {name}" when a name is set.
 * @param {string|null|undefined} name
 * @param {number} [now]
 * @returns {string}
 */
export function greetingText(name, now = Date.now()) {
  const greeting = t(`home.greet.${greetingKey(now)}`);
  const n = typeof name === 'string' ? name.trim() : '';
  return n ? t('home.greet.withName', { greeting, name: n }) : greeting;
}

/**
 * Greeting date line, e.g. "Wednesday 25 November": English words in DATE_LOCALE like History, Detail and Progress
 * (1.0.2; clock times keep the device locale); CSS uppercases it.
 * @param {number} [now]
 * @param {string} [locale]
 */
export function greetDate(now = Date.now(), locale = DATE_LOCALE) {
  return new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(now));
}

/**
 * "Last ride yesterday" from the newest non-demo ride, or "No rides yet" (UX §5.1.3 known bike). 2.0: rides only —
 * a workout is no ride.
 * @param {object[]} rides every saved record
 * @param {number} [now]
 */
export function lastRideText(rides, now = Date.now()) {
  let last = null;
  for (const r of Array.isArray(rides) ? rides : []) {
    if (r && isRide(r) && !isDemoRide(r) && isNum(r.startedAt) && (last === null || r.startedAt > last)) last = r.startedAt;
  }
  return last === null ? t('bike.noRides') : t('bike.lastRide', { day: inlineDay(fmtDayLabel(last, now)) });
}

/**
 * Install card eligibility (UX §5.10): ≥ 1 saved ride, not installed / standalone, a captured install prompt, not
 * dismissed in the last 30 days.
 * @param {{ rideCount: number, canPrompt?: boolean, installed?: boolean, standalone?: boolean,
 *   dismissedAt?: number|null, now?: number }} input
 * @returns {boolean}
 */
export function installEligible({ rideCount, canPrompt = false, installed = false, standalone = false, dismissedAt = null,
  now = Date.now() }) {
  if (!(rideCount >= 1) || !canPrompt || installed || standalone) return false;
  return !(isNum(dismissedAt) && now - dismissedAt < INSTALL_SNOOZE_MS);
}

/**
 * Read the `momentum.ui` memory ({ cmLevel, swipeHints, installDismissedAt }); {} when absent or unreadable.
 * @param {Storage|null} [storage] defaults to localStorage
 * @returns {object}
 */
export function readUi(storage = safeStorage()) {
  try {
    const v = JSON.parse(storage?.getItem(UI_KEY) ?? 'null');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/**
 * Merge `patch` into the `momentum.ui` memory (every access guarded; failure is fine).
 * @param {object} patch
 * @param {Storage|null} [storage]
 * @returns {object} the merged memory
 */
export function writeUi(patch, storage = safeStorage()) {
  const next = { ...readUi(storage), ...patch };
  try { storage?.setItem(UI_KEY, JSON.stringify(next)); } catch { /* private mode, quota: memory only */ }
  return next;
}

function safeStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

// ---- view ------------------------------------------------------------------------------------------------------

let current = null;

export default {
  id: 'ride-home',
  /**
   * @param {HTMLElement} root
   * @param {object} ctx view context (js/app.js)
   * @param {{ id?: string|null, query?: object }} [params] query.go = '1' focuses the bike card's main button
   */
  mount(root, ctx, params) {
    current?.destroy();
    current = createHome(root, ctx, params ?? {});
  },
  unmount() {
    current?.destroy();
    current = null;
  },
};

function quiet(promise, what) {
  Promise.resolve(promise).catch((err) => console.error(`[home] ${what} failed`, err));
}

function setText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

function btEnv() {
  const nav = globalThis.navigator ?? {};
  const ua = typeof nav.userAgent === 'string' ? nav.userAgent : '';
  return {
    hasBluetooth: !!nav.bluetooth,
    secure: globalThis.isSecureContext === true,
    ios: /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1),
    android: /Android/i.test(ua),
  };
}

function queryFlag(params, name) {
  const q = params?.query;
  if (!q) return null;
  if (typeof q.get === 'function') return q.get(name);
  return q[name] ?? null;
}

/** Replace `oldEl` with `newEl`, keeping keyboard focus on the matching [data-fk] (or the new main button). */
function swapEl(oldEl, newEl) {
  const active = globalThis.document?.activeElement;
  const had = !!(oldEl && active && oldEl.contains(active));
  const key = had ? active.dataset?.fk ?? null : null;
  oldEl.replaceWith(newEl);
  if (!had) return;
  const target = (key && newEl.querySelector(`[data-fk="${key}"]`)) || newEl.querySelector('[data-primary]') || newEl;
  target.focus({ preventScroll: true });
}

function ringEl(m, compact) {
  return h('div', {
    class: ['ring', compact ? 'ring--64' : 'ring--120', 'week__ring', m.done && 'ring--done'],
    style: { '--p': m.pct.toFixed(3) }, dataset: { metric: 'weeklyGoal' }, 'aria-hidden': 'true',
  },
  h('svg', { class: 'ring__svg', viewBox: '0 0 100 100', 'aria-hidden': 'true', focusable: 'false' },
    h('circle', { class: 'ring__track', cx: '50', cy: '50', r: '45' }),
    h('circle', { class: 'ring__val', cx: '50', cy: '50', r: '45' })),
  h('div', { class: 'ring__center' }, h('b', null, String(m.value)),
    !compact && h('span', null, t('week.ringCentre', { goal: m.goal }))));
}

function createHome(root, ctx, params) {
  const bike = ctx.bike;
  const now0 = Date.now();
  const s = {
    alive: true,
    offs: [],
    closers: new Set(),
    rides: [],
    ui: readUi(),
    env: btEnv(),
    availability: null,
    prevState: bike.state,
    chooser: bike.state === 'requesting',
    phase: bike.state === 'requesting' ? 'choose' : 'link',
    connectSince: BUSY.has(bike.state) ? now0 : null,
    connectedAt: bike.state === 'connected' ? now0 : null,
    droppedAt: bike.state === 'reconnecting' ? now0 : null,
    lastError: bike.lastErrorCode,
    strap: { bpm: null, at: 0 },
    kind: null,
    card: { el: null, key: '', refs: {}, disposers: [] },
    weekKey: '',
    todayKey: '',
    install: null,
    idbBanner: null,
    mq: globalThis.matchMedia?.(SHORT_VIEWPORT) ?? null,
    // 1.1 (UX §7.20): the dismissals from kv, and the recap / backup cards on screen
    cards: { memory: null, recap: null, recapKey: '', recapWeek: null, backup: null, backupKey: '', busy: false },
  };

  const page = h('div', { class: 'page' });
  const body = h('div', { class: 'page__body home' });
  const greetDateEl = h('p', { class: 'greet__date' });
  const greetTitle = h('h1', { class: 'greet__title' });
  const greetEl = h('header', { class: 'greet' }, greetDateEl, greetTitle);
  let weekEl = h('section', { class: 'card week' });
  let todayEl = h('section', { class: 'card today' });
  s.card.el = h('section', { class: 'card bikecard' });
  // 2.4 (UX §7.46): Up next (My week's today, or the next planned day) between the week card and Today's ride
  const upNext = createUpNext(ctx, { where: 'home', track: (c) => track(c) });
  const comboCard = createComboCard(ctx, { where: 'home' });   // 2.4.2: the running session's next step, first
  body.append(comboCard.el, greetEl, weekEl, upNext.el, todayEl, s.card.el);
  // 2.0 (PLAN §4.10): the what's-new slot rides at the end of the cards below the greeting (moveCards keeps it there);
  // js/ui/whats-new.js fills it or leaves it empty, and an empty slot takes no room (css/app.css)
  const whatsNew = h('div', { class: 'whats-new-slot' });
  greetEl.after(whatsNew);
  page.append(body);
  root.replaceChildren(page);

  const track = (close) => {
    if (typeof close === 'function') s.closers.add(close);
    return close;
  };

  // ---- actions (connect calls come first in a tap: requestDevice needs the gesture) ----------------------------
  const act = {
    connect: (acceptAll = false) => {
      quiet(ctx.connectBike?.(acceptAll ? { acceptAll: true } : undefined), 'connectBike');
      ctx.feedback?.unlock?.();
    },
    reconnect: () => {
      quiet(ctx.reconnectBike?.(), 'reconnectBike');
      ctx.feedback?.unlock?.();
    },
    disconnect: () => quiet(ctx.disconnectBike?.(), 'disconnectBike'),
    demo: () => {
      quiet(ctx.startDemo?.({ autoPedal: true }), 'startDemo');
      ctx.feedback?.unlock?.();
    },
    leaveDemo: () => quiet(ctx.stopDemo?.(), 'stopDemo'),
    start: tapGuard(() => {
      quiet(ctx.startRide?.(), 'startRide');
      ctx.feedback?.unlock?.();
      if (ctx.settings?.display?.fullscreen && globalThis.document && !document.fullscreenElement) {
        quiet(document.documentElement.requestFullscreen?.(), 'requestFullscreen');
      }
    }, 1000),
    strap: () => track(openHrStrapSheet(ctx)),
    notListed: () => track(openBikeNotListedSheet(ctx)),
    diagnostics: () => ctx.router?.go('#/diagnostics'),
    device: () => track(bike.isSim ? openDemoSheet(ctx) : openConnectionSheet(ctx)),
    goal: (tab = null) => {
      const p = openGoalSheet(ctx, { goal: currentGoal(), tab });
      track(p.close);
      p.then((g) => {
        if (!g || !s.alive) return;
        quiet(ctx.setGoal?.(g), 'setGoal');
        renderToday(g);
      });
    },
    level: (delta) => {
      const levels = levelCount();
      const cur = levelNow();
      const next = Math.min(levels, Math.max(1, cur + delta));
      if (next === cur) return false;
      setLevel(next);
      ctx.feedback?.vibrate?.(10);
      return next > 1 && next < levels;
    },
    knob: () => track(ctx.ui?.knobPicker?.({
      level: levelNow(), levels: levelCount(), control: false, onPick: (level) => setLevel(level),
    })),
    copyLink: async () => {
      try {
        await globalThis.navigator.clipboard.writeText(appUrl());
        ctx.ui?.toast?.(t('unsup.copied'));
      } catch {
        ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
      }
    },
  };
  const levelCount = () => (isNum(ctx.settings?.bike?.levels) ? ctx.settings.bike.levels : 16);
  // The level just set wins for a moment, so an asynchronous ctx.setLevel() never makes the number flicker back.
  const levelNow = () => (s.levelLocal && Date.now() < s.levelLocal.until ? s.levelLocal.level : ctx.recorder.level);
  const setLevel = (level) => {
    s.levelLocal = { level, until: Date.now() + 1000 };
    quiet(ctx.setLevel?.(level), 'setLevel');
    showLevel(level);
  };
  const currentGoal = () => ctx.recorder?.goal ?? ctx.settings?.goals?.ride ?? null;
  const appUrl = () => String(globalThis.location?.href ?? '').split('#')[0];

  // ---- greeting ---------------------------------------------------------------------------------------------------
  const renderGreet = () => {
    const now = Date.now();
    setText(greetDateEl, greetDate(now));
    const text = greetingText(ctx.settings?.profile?.name, now);
    const demo = bike.isSim === true;
    if (greetTitle.firstChild?.textContent !== text || !!greetTitle.querySelector('.badge') !== demo) {
      greetTitle.replaceChildren(text);
      if (demo) greetTitle.append(h('span', { class: 'badge badge--demo' }, t('hist.demo')));
    }
  };

  // ---- week card --------------------------------------------------------------------------------------------------
  const isCompact = () => s.mq?.matches === true || COMPACT_KINDS.has(s.kind);
  const renderWeek = () => {
    const m = weekModel(s.rides, { weeklyMinutes: ctx.settings?.goals?.weeklyMinutes,
      strengthDays: ctx.settings?.goals?.strengthDays });
    const compact = isCompact();
    const key = JSON.stringify([m, compact]);
    if (key === s.weekKey) return;
    s.weekKey = key;
    const go = () => ctx.router?.go('#/progress');
    const streakEl = h('div', { class: 'streak-line', dataset: { metric: 'streak' } },
      h('span', { class: 'streak-line__ic', 'aria-hidden': 'true' }, icon('flame')),
      h('div', null, h('b', null, m.streak.title), m.streak.sub && h('span', null, m.streak.sub)));
    // 2.1 (D38, UX §9.25.1): the strength-days line under the week's own lines; a long-press: How workouts count
    const strengthEl = m.strength && h('span', { class: 'week__sub', dataset: { metric: 'counting' } }, m.strength.text);
    const text = compact
      ? h('div', null, h('span', { class: 'week__big' }, m.compact), strengthEl, streakEl)
      : h('div', null, h('span', { class: 'overline' }, t('week.title')), h('span', { class: 'week__big' }, m.big),
        h('span', { class: 'week__sub' }, m.sub), strengthEl, streakEl);
    const el = h('section', {
      class: ['card', 'week', compact && 'week--compact'], role: 'link', tabindex: '0', dataset: { fk: 'week' },
      onClick: go,
      onKeydown: (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        go();
      },
    }, ringEl(m, compact), text, !compact && h('div', { class: 'daystrip', 'aria-hidden': 'true' },
      m.days.map((d) => h('span', { class: ['daystrip__day', d.done && 'is-done', d.today && 'is-today',
        d.workout && 'has-workout'] }, d.letter))));
    swapEl(weekEl, el);
    weekEl = el;
  };

  // ---- today card -------------------------------------------------------------------------------------------------
  const renderToday = (goalOverride = null) => {
    const env = goalEnv(ctx);
    const goal = goalOverride ?? currentGoal();
    // 1.3 guided workouts (UX §5.1.5): a workout goal shows as itself, and its "Workout…" chip is the pressed one
    const opt = workoutOption(goal, ctx.settings) ?? todayOption(goal, env);
    const chips = todayChips(env.units);
    const pressed = goal?.type === 'workout' ? 'workout' : pressedChipId(goal, chips);
    // 1.4 race your past self (UX §5.1.5, §7.28): the "Race…" chip; a chosen race gets a line
    const race = raceToday(ctx, s.rides, { onOpen: () => track(openRaceSheet(ctx, { rides: s.rides })),
      onChange: () => { if (s.alive) renderToday(); } });
    const laps = nextLapRule(ctx.settings, goal);   // 2.14.1: this ride's own laps, 2.14.2: its workout's, or the setting
    const key = JSON.stringify([opt, pressed, env.units, race.key, videoChipKey(ctx.settings), laps]);   // 1.5: + the Video… chip
    if (key === s.todayKey) return;
    s.todayKey = key;
    const el = h('section', { class: 'card today' },
      h('header', { class: 'today__head' }, h('h2', { class: 'overline' }, t('today.title')),
        h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'change' }, 'aria-haspopup': 'dialog',
          onClick: () => act.goal() }, t('today.change'))),
      h('button', { class: 'today__opt', type: 'button', dataset: { fk: 'opt' }, 'aria-haspopup': 'dialog',
        onClick: () => (opt.workoutId ? track(openWorkoutsSheet(ctx, { workoutId: opt.workoutId })) : act.goal()) },
      h('span', { class: 'today__opt-ic', dataset: { zone: opt.zone }, 'aria-hidden': 'true' }, icon(opt.icon)),
      h('span', null, h('span', { class: 'today__opt-title' }, opt.title),
        opt.sub && h('span', { class: 'today__opt-sub' }, opt.sub))),
      race.line,
      // 2.14.1 (UX §7.57): the laps of this ride — its own rule, or the setting of every ride
      h('button', { class: 'today__lap', type: 'button', dataset: { fk: 'laps' }, 'aria-haspopup': 'dialog',
        onClick: () => openLaps(laps, goal, env.units) }, icon('flag'), h('span', null, lapRuleText(laps, env.units)),
        laps.from !== 'setting' && h('span', { class: 'tag today__lap-own' },
          t(laps.from === 'workout' ? 'lapRule.fromWorkout' : 'lapRule.own'))),
      h('div', { class: 'chips', role: 'group', 'aria-label': t('goalSheet.title') }, chips.map((c) => h('button', {
        class: 'chip', type: 'button', 'aria-pressed': String(c.id === pressed), dataset: { fk: `chip-${c.id}` },
        'aria-haspopup': c.goal ? null : 'dialog',
        onClick: () => {
          if (!c.goal) {
            act.goal(c.tab);
            return;
          }
          quiet(ctx.setGoal?.(c.goal), 'setGoal');
          renderToday(c.goal);
        },
      }, c.label)), workoutChip(ctx, { goal, track }), race.chip,   // 1.3 "Workout…", 1.4 "Race…"
      videoChip(ctx, { track })));   // 1.5 scenic video rides: last in the row, opens the video sheet (UX §5.1.5)
    swapEl(todayEl, el);
    todayEl = el;
    revealChip(el.querySelector('.chip[aria-pressed="true"]'));
  };
  // 2.14.1: give the next ride its own laps (settings.ride.lapNext, cleared when it starts); the setting's own rule
  // or "Use my setting" stores none
  const openLaps = (laps, goal, units) => {
    const base = baseLapRule(ctx.settings, goal);   // 2.14.2: the workout's laps, else the setting
    track(openLapRuleSheet(ctx, { rule: laps, setting: base.rule, baseKind: base.kind, units, onPick: (r) => {
      const lapNext = r && !sameLapRule(r, base.rule) ? r : null;
      Promise.resolve(ctx.saveSettings?.({ ride: { lapNext } }))
        .then(() => { if (s.alive) renderToday(); })
        .catch((err) => console.error('[ride-home] laps', err));
    } }));
  };
  // Scroll the chip row (not the page) so the selected chip is in view, e.g. "Zone…" at the end of the row.
  const revealChip = (chip) => {
    const row = chip?.parentElement;
    if (!row || typeof row.getBoundingClientRect !== 'function') return;
    const c = chip.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    if (c.left < r.left || c.right > r.right) row.scrollLeft += c.left - r.left - 16;
  };

  // ---- install card -----------------------------------------------------------------------------------------------
  const renderInstall = () => {
    const standalone = globalThis.matchMedia?.('(display-mode: standalone)').matches === true;
    const show = installEligible({ rideCount: s.rides.length, canPrompt: ctx.install?.canPrompt === true,
      installed: ctx.install?.installed === true, standalone, dismissedAt: s.ui.installDismissedAt ?? null });
    if (show && !s.install) {
      s.install = h('section', { class: 'card install' },
        h('span', { class: 'install__ic', 'aria-hidden': 'true' }, icon('install')),
        h('p', { class: 'install__text' }, h('b', null, t('install.title')), t('install.body')),
        h('button', { class: 'btn btn--sm', type: 'button', onClick: async () => {
          let result = null;
          try { result = await ctx.install.prompt(); } catch (err) { console.error('[home] install', err); }
          if (result === 'accepted') ctx.ui?.toast?.(t('install.done'));
          if (s.alive) renderInstall();
        } }, t('install.btn')),
        h('button', { class: 'icon-btn install__close', type: 'button', 'aria-label': t('common.close'), onClick: () => {
          s.ui = writeUi({ installDismissedAt: Date.now() });
          renderInstall();
        } }, icon('close')));
      s.card.el.before(s.install);
    } else if (!show && s.install) {
      s.install.remove();
      s.install = null;
    }
  };

  // ---- last week's recap and the backup reminder (1.1, UX §7.20, D16), right under the greeting ------------------
  const cards = s.cards;
  const rideActive = () => ['riding', 'paused'].includes(ctx.recorder?.state);
  const cardAct = {
    closeRecap: () => {
      if (!cards.memory || !cards.recapWeek) return;
      cards.memory = { ...cards.memory, recapClosed: cards.recapWeek };   // kv: closed for that week only
      quiet(ctx.db?.kv?.set(CARD_KV.recapClosed, cards.recapWeek), 'closing the recap');
      renderRecap();
    },
    backupNow: async (btn) => {
      if (cards.busy) return;
      cards.busy = true;
      btn.classList.add('is-busy');
      btn.setAttribute('aria-busy', 'true');
      try {
        const { backupAllRides } = await import('./settings.js');   // Settings' own backup, loaded when tapped
        await backupAllRides(ctx);   // saves data.lastBackupAt: the 'settings' event then takes the card away
      } catch (err) {
        console.error('[home] backup failed', err);
        ctx.ui?.toast?.(t('err.generic'), { kind: 'error' });
      } finally {
        cards.busy = false;
        btn.classList.remove('is-busy');
        btn.removeAttribute('aria-busy');
      }
    },
    backupLater: () => {
      if (!cards.memory) return;
      const at = Date.now();
      cards.memory = { ...cards.memory, backupLaterAt: at };   // kv: hidden for 7 days, here and in Settings
      quiet(ctx.db?.kv?.set(CARD_KV.backupLaterAt, at), 'putting off the backup reminder');
      renderBackup();
    },
  };
  // A card that goes away hands keyboard focus to the next card (the reminder, else the week card), never the page.
  const dropCard = (el) => {
    const active = globalThis.document?.activeElement;
    const had = !!(active && el.contains(active));
    const next = el.nextElementSibling;
    el.remove();
    if (!had) return;
    const target = next?.matches?.('[tabindex="0"]') ? next : next?.querySelector?.('button, a[href], [tabindex="0"]');
    (target ?? weekEl).focus?.({ preventScroll: true });
  };
  const placeCard = (slot, el, after) => {
    const old = cards[slot];
    cards[slot] = el || null;
    if (old && el) swapEl(old, el);
    else if (old) dropCard(old);
    else if (el) after.after(el);
  };
  // While the bike is connecting, connected or asleep (the states that shrink the week card, §5.1.1) the cards go
  // after the bike card, so they never push Start ride and the knob-level row off the screen; else under the greeting.
  const cardsAnchor = () => (COMPACT_KINDS.has(s.kind) ? s.card.el : greetEl);
  const moveCards = () => {
    let after = cardsAnchor();
    for (const el of [cards.recap, cards.backup, cards.plan]) {
      if (!el) continue;
      if (after.nextElementSibling !== el) {
        const active = globalThis.document?.activeElement;
        const had = !!(active && el.contains(active));
        after.after(el);
        if (had) active.focus?.({ preventScroll: true });   // a move must not drop the keyboard focus
      }
      after = el;
    }
    if (after.nextElementSibling !== whatsNew) {   // 2.0: the what's-new slot follows them (the coach pick goes before)
      const active = globalThis.document?.activeElement;
      const had = !!(active && whatsNew.contains(active));
      after.after(whatsNew);
      if (had) active.focus?.({ preventScroll: true });
    }
    coach.move();   // 1.3: the coach pick follows them
  };
  const buildRecap = (week, copy) => {
    const titleId = `recap-${week}`;
    return h('section', { class: 'card recap', 'aria-labelledby': titleId },
      h('header', { class: 'recap__head' }, h('h2', { class: 'overline', id: titleId }, copy.title),
        h('button', { class: 'icon-btn recap__close', type: 'button', 'aria-label': t('recap.close'),
          dataset: { fk: 'recap-close' }, onClick: cardAct.closeRecap }, icon('close'))),
      h('p', { class: ['recap__goal', copy.met && 'is-met'] }, icon(copy.met ? 'check' : 'ring'),
        h('span', null, copy.goal)),
      h('p', { class: 'recap__totals' }, copy.totals),
      h('p', { class: 'recap__coach' }, copy.coach));
  };
  const buildBackup = (copy) => h('section', { class: 'card backup-nudge', 'aria-labelledby': 'backup-nudge-title' },
    h('span', { class: 'backup-nudge__ic', 'aria-hidden': 'true' }, icon('download')),
    h('div', { class: 'backup-nudge__text' },
      h('h2', { class: 'backup-nudge__title', id: 'backup-nudge-title' }, copy.title), h('p', null, copy.body)),
    // the bike card holds the view's one primary (UX §4.2), so "Back up now" is a secondary .btn here
    h('div', { class: 'backup-nudge__actions' },
      h('button', { class: 'btn btn--sm', type: 'button', dataset: { fk: 'backup-now' },
        onClick: (e) => cardAct.backupNow(e.currentTarget) }, t('backup.nudge.go')),
      h('button', { class: 'btn btn--ghost btn--sm', type: 'button', dataset: { fk: 'backup-later' },
        onClick: cardAct.backupLater }, t('common.later'))));
  const renderRecap = () => {
    if (!cards.memory) return;
    const recap = lastWeekRecap(s.rides, { weeklyMinutes: ctx.settings?.goals?.weeklyMinutes });
    const copy = recapVisible(recap, { closedWeek: cards.memory.recapClosed, rideActive: rideActive() })
      ? recapCopy(recap, { units: ctx.settings?.units }) : null;
    const key = copy ? JSON.stringify([recap.week, copy]) : '';
    if (key === cards.recapKey) return;
    cards.recapKey = key;
    cards.recapWeek = copy ? recap.week : null;
    placeCard('recap', copy && buildRecap(recap.week, copy), cardsAnchor());
  };
  const renderBackup = () => {
    if (!cards.memory) return;
    const copy = backupCopy(backupReminder({ rides: s.rides, lastBackupAt: ctx.settings?.data?.lastBackupAt ?? null,
      laterAt: cards.memory.backupLaterAt, rideActive: rideActive() }));
    const key = copy ? JSON.stringify(copy) : '';
    if (key === cards.backupKey) return;
    cards.backupKey = key;
    placeCard('backup', copy && buildBackup(copy), cards.recap ?? cardsAnchor());
  };
  // 1.3 training plans (UX §7.26, ARCHITECTURE §10 D22): "Today's plan" follows the recap and the backup reminder, by
  // the same placement rule; its model and DOM live in ../training-plan.js
  const renderPlan = () => {
    const m = rideActive() ? null
      : planCardModel({ state: ctx.settings?.training?.plan, goal: currentGoal(), rides: s.rides });
    const key = m ? JSON.stringify(m) : '';
    if (key === cards.planKey) return;
    cards.planKey = key;
    placeCard('plan', m && buildPlanCard(ctx, m, { track }), cards.backup ?? cards.recap ?? cardsAnchor());
  };
  const renderCards = () => {
    renderRecap();
    renderBackup();
    renderPlan();
    coach.render();   // 1.3: a new day, new settings, a new goal
  };
  const loadCardMemory = async () => {
    const memory = await readCardMemory(ctx.db);
    if (!s.alive) return;
    cards.memory = memory;
    renderCards();
  };

  // ---- 1.3 coach pick (UX §7.27, D23): today's ride, after the 1.1 cards (so it follows them wherever they go) ------
  const coach = createCoachCard(ctx, {
    after: () => cards.plan ?? cards.backup ?? cards.recap ?? cardsAnchor(),   // after Today's plan too (1.3 merge)
    rideActive,
    nextGoal: currentGoal,
    swap: swapEl,
    drop: dropCard,
  });
  s.offs.push(() => coach.destroy(), () => upNext.destroy(), () => comboCard.destroy());

  // ---- 2.0 what's new (UX §9.27): one closable card per release, in the slot that follows the cards -------------------
  try {
    const offWhatsNew = mountWhatsNew(whatsNew, ctx);
    if (typeof offWhatsNew === 'function') s.offs.push(offWhatsNew);
  } catch (err) {
    console.error('[home] what\'s new', err);
  }

  // ---- bike card --------------------------------------------------------------------------------------------------
  const deviceName = () => bike.info?.name ?? ctx.settings?.bike?.lastName ?? t('bike.yourBike');

  const model = () => {
    const now = Date.now();
    const settings = ctx.settings ?? {};
    const demo = bike.isSim === true;
    const state = bike.state;
    const errorCode = demo ? null : bike.lastErrorCode;
    const env = s.env;
    const noAdapter = !env.android && env.hasBluetooth && env.secure
      && (s.availability === false || errorCode === 'unsupported');
    // Chrome on Android with Web Bluetooth: an 'unsupported' chooser error never turns the card into "need Chrome"
    const androidBt = env.android && env.hasBluetooth && env.secure;
    const kind = bikeKind({ supported: env.hasBluetooth && env.secure && !noAdapter, demo, state,
      errorCode: androidBt && errorCode === 'unsupported' ? null : errorCode });
    const lastName = settings.bike?.lastName ?? null;
    const strapOn = ctx.hrm?.state === 'connected';
    const m = { kind, demo, now };
    switch (kind) {
      case 'unsupported':
        Object.assign(m, unsupportedModel({ ...env, noAdapter }));
        m.key = [kind, m.title, m.extra, m.openChrome];
        break;
      case 'offline': {
        Object.assign(m, offlineModel({ known: !!lastName, canReconnect: bike.canReconnect, errorCode, demo,
          released: ctx.released?.bike ?? null, idleMin: ctx.released?.idleMin ?? null }));
        m.known = !!lastName;
        m.lastName = lastName;
        // never title the card with a device that turned out not to be a bike ('no-service')
        m.name = demo ? deviceName()
          : lastName ?? ((bike.canReconnect && errorCode !== 'no-service' && bike.info?.name) || t('bike.yourBike'));
        m.strapOn = strapOn;
        m.key = [kind, demo, m.name, m.known, m.primary, m.chooseOther, m.chooseHint, m.error, m.errorActions, strapOn,
          m.notice];
        break;
      }
      case 'connecting':
        m.name = deviceName();
        m.known = !!lastName;
        m.steps = connectSteps({ chooser: s.chooser, phase: s.phase, name: lastName ?? m.name, known: m.known, demo });
        m.showCancel = isNum(s.connectSince) && now - s.connectSince >= CANCEL_AFTER_MS;
        m.key = [kind, demo, m.name, m.steps.map((x) => [x.key, x.status]), m.showCancel];
        break;
      case 'ready': {
        const stats = ctx.recorder.stats();
        m.name = deviceName();
        m.stats = stats;
        m.power = ctx.recorder.sources?.power ?? null;
        m.variant = readyVariant({ autoStart: settings.ride?.autoStart, lockout: stats.lockout === true,
          pedalling: stats.pedalling === true, dataAgeSec: dataAgeSec(now, bike.lastDataAt, s.connectedAt) });
        m.coach = s.ui.cmLevel !== true;
        m.strapOn = strapOn;
        m.key = [kind, demo, m.name, m.variant === 'noData30', m.coach, strapOn];
        break;
      }
      default:
        m.name = deviceName();
        m.asleep = isAsleep({ lastPedalAt: ctx.recorder.lastPedalAt, connectedAt: s.connectedAt,
          droppedAt: s.droppedAt ?? now });
        m.key = [kind, demo, m.name, m.asleep];
    }
    m.key = JSON.stringify(m.key);
    return m;
  };

  const renderBike = (force = false) => {
    if (!s.alive) return;
    const m = model();
    const kindChanged = m.kind !== s.kind;
    s.kind = m.kind;
    if (force || m.key !== s.card.key) {
      for (const off of s.card.disposers) off();
      const built = buildCard(m);
      swapEl(s.card.el, built.el);
      s.card = { el: built.el, key: m.key, refs: built.refs, disposers: built.disposers };
    }
    updateCard(m);
    if (kindChanged) {
      renderWeek();
      moveCards();
    }
  };

  const devRow = (m, { iconName, pill, second, opener = null }) => {
    const parts = [
      h('span', { class: 'bikecard__dev-ic', 'aria-hidden': 'true' }, icon(iconName)),
      h('span', null, h('span', { class: 'bikecard__name' }, h('span', null, m.name),
        m.demo && h('span', { class: 'badge badge--demo' }, t('hist.demo'))), second),
      h('span', { class: 'pill' }, h('span', { class: ['dot', `dot--${pill[1]}`], 'aria-hidden': 'true' }), t(pill[0])),
    ];
    return opener
      ? h('button', { class: 'bikecard__dev', type: 'button', 'aria-haspopup': 'dialog', dataset: { fk: 'dev' },
        onClick: opener }, parts)
      : h('div', { class: 'bikecard__dev' }, parts);
  };

  const textBtn = (key, onClick, fk) => h('button', { class: 'btn btn--text', type: 'button', dataset: { fk },
    onClick }, t(key));

  const strapBtn = (refs) => {
    refs.strap = h('span');
    return h('button', { class: 'btn btn--ghost', type: 'button', 'aria-haspopup': 'dialog', dataset: { fk: 'strap' },
      onClick: act.strap }, icon('heart', 'ic--sm'), refs.strap);
  };

  const demoBtn = () => h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'demo' },
    onClick: act.demo }, icon('play', 'ic--sm ic--fill'), t('bike.demo'));

  const leaveDemoBtn = () => h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'leave' },
    onClick: act.leaveDemo }, t('demo.leave'));

  const buildCard = (m) => {
    const refs = {};
    const disposers = [];
    let el;
    switch (m.kind) {
      case 'unsupported': el = buildUnsupported(m); break;
      case 'offline': el = buildOffline(m, refs); break;
      case 'connecting': el = buildConnecting(m, refs); break;
      case 'ready': el = buildReady(m, refs, disposers); break;
      default: el = buildAsleep(m, refs);
    }
    return { el, refs, disposers };
  };

  const buildUnsupported = (m) => {
    const copy = h('button', { class: ['btn', m.openChrome ? 'btn--ghost' : 'btn--primary btn--xl'], type: 'button',
      dataset: { fk: 'copy', primary: m.openChrome ? null : '' }, onClick: act.copyLink }, icon('copy'), t('unsup.copy'));
    const loc = globalThis.location ?? {};
    const intent = m.openChrome && h('a', { class: 'btn btn--primary btn--xl', dataset: { fk: 'chrome', primary: '' },
      href: `intent://${loc.host}${loc.pathname}${loc.search}#Intent;scheme=https;package=com.android.chrome;end` },
    icon('external'), t('unsup.openChrome'));
    return h('section', { class: 'card unsupported', tabindex: '-1' },
      h('span', { class: 'unsupported__ic', 'aria-hidden': 'true' }, icon('bluetooth-off', 'ic--lg')),
      h('h2', null, t(m.title)), h('p', null, t(m.body)), m.extra && h('p', null, t(m.extra)),
      intent, copy,
      h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'demo' }, onClick: act.demo },
        icon('play', 'ic--sm ic--fill'), t('unsup.demo')));
  };

  const buildOffline = (m, refs) => {
    refs.meta = h('span', { class: 'bikecard__meta' });
    const errorEl = m.error && (m.error.plain ? h('p', { class: 'bikecard__line' }, t(m.error.key))
      : h('p', { class: 'bikecard__error' }, icon('warning'), t(m.error.key)));
    // D13: Momentum let go of an unused bike (plain, not an error; never announced: nobody was looking)
    const noticeEl = m.notice && h('p', { class: 'bikecard__line' }, t(m.notice.key, m.notice.params));
    const extra = m.errorActions.map((a) => (a === 'fix' ? textBtn('err.permissionFix', act.notListed, 'fix')
      : a === 'showAll' ? textBtn('help.showAll', () => act.connect(true), 'showAll')
        : textBtn('err.diagnostics', act.diagnostics, 'diag')));
    const onPrimary = m.primary.action === 'reconnect' ? act.reconnect : () => act.connect();
    const primary = h('button', { class: 'btn btn--primary btn--xl', type: 'button',
      dataset: { fk: 'primary', primary: '' }, onClick: onPrimary }, icon(m.primary.icon), t(m.primary.key));
    return h('section', { class: 'card bikecard', tabindex: '-1' },
      devRow(m, { iconName: 'bike', pill: ['pill.notConnected', 'off'], second: refs.meta }),
      errorEl,
      noticeEl,
      extra.length > 1 ? h('div', { class: 'bikecard__alt' }, extra) : extra,
      primary,
      m.chooseOther && textBtn('bike.chooseOther', () => act.connect(), 'other'),
      m.chooseHint && h('p', { class: 'bikecard__hint' }, t('bike.chooseHint', { name: m.lastName })),
      h('div', { class: 'bikecard__alt' }, strapBtn(refs), m.demo ? leaveDemoBtn() : demoBtn()),
      !m.demo && h('p', { class: 'bikecard__hint' }, t('bike.tip')),
      !m.demo && textBtn('bike.notListed', act.notListed, 'notListed'));
  };

  const buildConnecting = (m, refs) => {
    refs.meta = h('span', { class: 'bikecard__meta' });
    return h('section', { class: 'card bikecard is-connecting', tabindex: '-1', 'aria-busy': 'true' },
      devRow(m, { iconName: 'bike', pill: ['pill.connecting', 'warn'], second: refs.meta }),
      h('ol', { class: 'bikecard__steps' }, m.steps.map((x) => h('li', {
        class: ['bikecard__step', x.status === 'done' && 'is-done', x.status === 'current' && 'is-current'],
        'aria-current': x.status === 'current' ? 'step' : null,
      }, t(x.key, x.params)))),
      m.showCancel && h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'cancel', primary: '' },
        onClick: act.disconnect }, t('common.cancel')));
  };

  const buildReady = (m, refs, disposers) => {
    refs.live = { el: h('span', { class: 'bikecard__live' }), sig: '' };
    refs.levelNum = h('span', { class: 'tile__num' });
    refs.levelUnit = h('span', { class: 'tile__unit' });
    refs.levelBtn = h('button', { class: 'level-num', type: 'button', 'aria-haspopup': 'dialog', dataset: { fk: 'level' },
      onClick: act.knob }, refs.levelNum, refs.levelUnit);
    const stepBtn = (fk, label, name) => h('button', { class: 'stepper__btn', type: 'button', 'aria-label': t(label),
      dataset: { fk } }, icon(name));
    const down = stepBtn('down', 'sr.levelDown', 'minus');
    const up = stepBtn('up', 'sr.levelUp', 'plus');
    disposers.push(pressRepeat(down, () => act.level(-1)), pressRepeat(up, () => act.level(1)));
    refs.title = h('h2', { class: 'bikecard__title' });
    refs.line = h('p', { class: 'bikecard__line' });
    return h('section', { class: 'card bikecard', tabindex: '-1' },
      devRow(m, { iconName: 'bike', pill: ['pill.connected', 'ok'], second: refs.live.el, opener: act.device }),
      h('div', { class: 'level-row' },
        h('span', { class: 'level-row__label', dataset: { metric: 'level' } }, t('level.row'),
          h('span', null, t('level.rowSub'))),
        h('div', { class: 'stepper stepper--row', role: 'group', 'aria-label': t('level.row') }, down, refs.levelBtn, up)),
      h('div', { class: 'bikecard__state' }, refs.title, refs.line),
      h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'start', primary: '' },
        onClick: act.start }, icon('play', 'ic--fill'), t('ready.start')),
      // First-connection coach mark, under Start ride so the button keeps its place above the fold; it names the
      // level row it is about.
      m.coach && h('div', { class: 'bikecard__coach' }, icon('info', 'ic--sm'),
        h('p', null, h('b', null, t('level.row')), t('level.coach')),
        h('button', { class: 'btn btn--text', type: 'button', dataset: { fk: 'coach' }, onClick: () => {
          s.ui = writeUi({ cmLevel: true });
          renderBike();
        } }, t('common.gotIt'))),
      h('div', { class: 'bikecard__alt' }, strapBtn(refs),
        m.demo ? leaveDemoBtn() : h('button', { class: 'btn btn--ghost', type: 'button', dataset: { fk: 'disconnect' },
          onClick: act.disconnect }, t('bike.disconnect'))),
      m.variant === 'noData30' && textBtn('err.diagnostics', act.diagnostics, 'diag'));
  };

  const buildAsleep = (m, refs) => {
    refs.meta = h('span', { class: 'bikecard__meta' });
    refs.line = h('p', { class: 'bikecard__line' });
    return h('section', { class: 'card bikecard', tabindex: '-1' },
      devRow(m, { iconName: 'moon', pill: [m.asleep ? 'pill.asleep' : 'pill.reconnecting', 'warn'], second: refs.meta }),
      h('div', { class: 'bikecard__state' },
        h('h2', { class: 'bikecard__title' }, t(m.asleep ? 'asleep.title' : 'lost.title')), refs.line),
      h('button', { class: 'btn btn--xl', type: 'button', dataset: { fk: 'reconnect', primary: '' },
        onClick: act.reconnect }, icon('refresh'), t('asleep.reconnectNow')),
      !m.demo && textBtn('bike.notListed', act.notListed, 'notListed'));
  };

  // Dynamic text of the current card (no rebuild): meta, live line, level, Ready copy, countdown, strap.
  const updateCard = (m) => {
    const r = s.card.refs;
    if (r.strap) {
      const fresh = s.strap.bpm !== null && m.now - s.strap.at <= STRAP_FRESH_MS;
      setText(r.strap, m.strapOn ? t('bike.hrStrapOn', { bpm: fresh ? fmtInt(s.strap.bpm) : DASH }) : t('bike.hrStrap'));
    }
    if (m.kind === 'offline') setText(r.meta, m.known ? lastRideText(s.rides, m.now) : t('bike.notYet'));
    if (m.kind === 'connecting') setText(r.meta, m.known ? lastRideText(s.rides, m.now) : t('bike.notYet'));
    if (m.kind === 'asleep') {
      const next = bike.nextRetryAt;
      setText(r.meta, isNum(next) ? t('asleep.next', { s: Math.max(0, Math.ceil((next - m.now) / 1000)) })
        : t('connect.step.reconnecting', { name: m.name }));
      setText(r.line, m.asleep ? t('asleep.line') : t('lost.line', { n: Math.max(1, bike.reconnectAttempt) }));
    }
    if (m.kind === 'ready') {
      const [title, line] = READY_COPY[m.variant];
      setText(r.title, t(title));
      setText(r.line, t(line));
      showLive(r.live, liveParts(m.stats, m.power));
      showLevel(levelNow());
    }
  };

  const showLive = (live, p) => {
    const sig = `${p.cadence !== null}${p.hr !== null}${p.power !== null}${p.est}`;
    if (sig !== live.sig) {
      live.sig = sig;
      live.nodes = {};
      const items = [];
      if (p.cadence !== null) items.push(live.nodes.cadence = h('span', { dataset: { metric: 'cadence' } }));
      if (p.hr !== null) {
        live.nodes.hr = h('span');
        items.push(h('span', { class: 'row', dataset: { metric: 'heartRate' } }, icon('heart', 'ic--xs'), live.nodes.hr));
      }
      if (p.power !== null) {
        live.nodes.power = h('span');
        items.push(h('span', { class: 'row', dataset: { metric: 'power' } }, live.nodes.power,
          p.est && h('span', { class: 'tag tag--est' }, t('common.est'))));
      }
      const children = [];
      items.forEach((item, i) => {
        if (i > 0) children.push(h('span', { 'aria-hidden': 'true' }, '·'));
        children.push(item);
      });
      live.el.replaceChildren(...(children.length ? children : [DASH]));
    }
    setText(live.nodes.cadence, p.cadence);
    setText(live.nodes.hr, p.hr);
    setText(live.nodes.power, p.power);
  };

  const showLevel = (level) => {
    const r = s.card.refs;
    if (!r.levelNum) return;
    const levels = levelCount();
    setText(r.levelNum, fmtInt(level));
    setText(r.levelUnit, `/${levels}`);
    r.levelBtn.setAttribute('aria-label', `${t('knob.title')}, ${t('knob.now', { n: level })}`);
  };

  // ---- explanations (long-press any number, UX §7.8) --------------------------------------------------------------
  const explainValue = (metric) => {
    const st = ctx.recorder.stats();
    switch (metric) {
      case 'cadence': return { value: fmtInt(st.cadence), unit: t('unit.rpm') };
      case 'heartRate': return { value: fmtInt(st.heartRate), unit: t('unit.bpm') };
      case 'power': return { value: fmtInt(st.power3s), unit: t('unit.w') };
      case 'level': return { value: fmtInt(levelNow()), unit: `/${levelCount()}` };
      case 'weeklyGoal': {
        const week = weekModel(s.rides, { weeklyMinutes: ctx.settings?.goals?.weeklyMinutes });
        return { value: fmtInt(week.value), unit: t('unit.min') };
      }
      // 2.1 (D38): "How workouts count" from the strength line shows the week's strength days ("1" "of 2 strength days")
      case 'counting': {
        const sw = weekModel(s.rides, { weeklyMinutes: ctx.settings?.goals?.weeklyMinutes,
          strengthDays: ctx.settings?.goals?.strengthDays }).strength;
        return sw ? { value: fmtInt(sw.days), unit: t('week.strength.unit', { n: fmtInt(sw.goal) }) } : null;
      }
      default: return null;
    }
  };
  s.offs.push(longPress(page, {
    selector: '[data-metric]',
    keyboard: false,
    onFire: (el) => {
      const metric = el.dataset.metric;
      track(ctx.ui?.explain?.(metric, {
        getValue: () => explainValue(metric),
        estimated: metric === 'power' && ctx.recorder.sources?.power === 'estimate',
      }));
    },
  }));

  // ---- rides, IndexedDB banner --------------------------------------------------------------------------------------
  const idbDown = () => {
    if (!s.idbBanner) s.idbBanner = banner(body, { kind: 'danger', text: t('err.idb') });
  };
  if (ctx.dbError === 'unavailable') idbDown();   // app.js extension: storage failed at launch (private mode)
  const loadRides = async () => {
    try {
      const list = await ctx.db.rides.list();
      if (!s.alive) return;
      s.rides = Array.isArray(list) ? list : [];
      coach.render(s.rides);   // 1.3: the coach pick waits for the loaded rides (none read: no pick)
    } catch (err) {
      if (!s.alive) return;
      if (err?.code === 'unavailable') idbDown();
      else console.error('[home] rides', err);
    }
    renderWeek();
    renderToday();   // 1.4: the race line names a ride of the list
    renderInstall();
    renderCards();
    renderBike();
  };

  // ---- subscriptions ---------------------------------------------------------------------------------------------
  const onBikeState = (state) => {
    const now = Date.now();
    const prev = s.prevState;
    s.prevState = state;
    if (state === 'requesting') {
      s.chooser = true;
      s.phase = 'choose';
    } else if (state === 'connecting') {
      if (!BUSY.has(prev)) s.chooser = false;
      s.phase = 'link';
    }
    if (BUSY.has(state) && !BUSY.has(prev)) s.connectSince = now;
    if (state === 'connected') s.connectedAt = now;
    if (state === 'reconnecting' && prev !== 'reconnecting') s.droppedAt = now;
    renderBike();
    const code = bike.lastErrorCode;
    if (code !== s.lastError) {
      s.lastError = code;
      const key = code && code !== 'unsupported' ? ERROR_KEYS[code] : null;
      if (key && !bike.isSim) announce(t(key));
    }
  };
  s.offs.push(
    bike.on('state', onBikeState),
    bike.on('info', () => renderBike()),
    bike.on('retry', () => renderBike()),
    bike.on('source', () => {
      s.prevState = bike.state;
      renderGreet();
      renderBike();
    }),
    bike.on('log', (entry) => {
      if (s.prevState === 'connecting' && s.phase === 'link' && /^(Services:|GATT connected)/.test(entry?.text ?? '')) {
        s.phase = 'read';
        renderBike();
      }
    }),
    ctx.recorder.on('lockout', () => renderBike()),
    ctx.recorder.on('state', () => {
      renderToday();
      renderBike();
    }),
  );
  if (ctx.hrm) {
    s.offs.push(
      ctx.hrm.on('state', () => renderBike()),
      ctx.hrm.on('data', (r) => {
        if (isNum(r?.heartRate)) s.strap = { bpm: r.heartRate, at: Date.now() };
      }),
    );
  }
  const ev = ctx.events;
  if (ev) {
    s.offs.push(ev.on('settings', () => {
      renderGreet();
      renderWeek();
      renderToday();
      renderBike();
    }));
    for (const type of ['ride-saved', 'ride-deleted', 'ride-updated', 'ride-resumed']) s.offs.push(ev.on(type, loadRides));
    for (const type of ['install-available', 'installed']) s.offs.push(ev.on(type, () => renderInstall()));
    s.offs.push(ev.on('settings', renderCards));   // units, weekly goal, a backup just made (data.lastBackupAt)
  }
  const onViewport = () => renderWeek();
  s.mq?.addEventListener?.('change', onViewport);
  s.offs.push(() => s.mq?.removeEventListener?.('change', onViewport));

  const bt = globalThis.navigator?.bluetooth;
  if (bt && s.env.secure && !s.env.android && typeof bt.getAvailability === 'function') {
    const onAvailability = (e) => {
      s.availability = e?.value !== false;
      renderBike();
    };
    Promise.resolve(bt.getAvailability()).then((v) => {
      if (!s.alive) return;
      s.availability = v === true;
      renderBike();
    }, () => {});
    bt.addEventListener?.('availabilitychanged', onAvailability);
    s.offs.push(() => bt.removeEventListener?.('availabilitychanged', onAvailability));
  }

  const tick = setInterval(() => renderBike(), TICK_MS);
  const clock = setInterval(() => {
    renderGreet();
    renderWeek();
    renderInstall();
    renderCards();   // a new week (Monday 00:00), a "Later" running out
  }, CLOCK_MS);
  s.offs.push(() => clearInterval(tick), () => clearInterval(clock));

  // ---- first paint --------------------------------------------------------------------------------------------------
  renderGreet();
  renderBike();
  renderWeek();
  renderToday();
  loadRides();
  loadCardMemory();
  if (queryFlag(params, 'go') === '1') {
    // After the router's own focus on #view (it runs right after mount): the shortcut lands on Connect / Start ride.
    const focusTimer = setTimeout(() => { if (s.alive) s.card.el.querySelector('[data-primary]')?.focus(); }, 0);
    s.offs.push(() => clearTimeout(focusTimer));
  }

  return {
    destroy() {
      if (!s.alive) return;
      s.alive = false;
      for (const off of s.offs.splice(0)) {
        try { off(); } catch (err) { console.error('[home] cleanup', err); }
      }
      for (const off of s.card.disposers) off();
      s.card.disposers = [];
      for (const close of s.closers) {
        try { close(); } catch { /* already closed */ }
      }
      s.closers.clear();
      s.idbBanner?.();
    },
  };
}
