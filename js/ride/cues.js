// CueEngine: turns recorder samples and ride / connection events into cue payloads (toast + speech keys of
// js/ui/strings.js, sound, haptic) and owns every rate limit of UX §8 / CONTRACT_CHANGES §5.3: coach spacing,
// the quiet first minute, delayed vs dropped coach cues, per-kind limits, once-per-ride / once-per-ISO-week
// flags, silent short stops. Pure: injected clock, no timers, no DOM, no English (payloads carry keys and typed
// params such as { sec } / { m }). state() / restore() let a resumed ride continue without replaying cues.

import { Emitter } from '../core/emitter.js';
import { isNum } from '../core/format.js';
import { isoWeekStart, localDayKey, targetBand } from './metrics.js';

/** Timing and threshold rules (UX §8, §5.2.8; tests assert them). */
export const CUE_RULES = Object.freeze({
  quietStartSec: 60,          // no coach cue in the first 60 s of moving time
  coachSpacingMs: 60_000,     // coach cues at least 60 s apart
  maxWaitMs: 60_000,          // a blocked half / last / week cue waits at most 60 s, then it is dropped
  kindSpacingMs: 30_000,      // any one kind at most once per 30 s (lap exempt)
  prSpacingMs: 60_000,        // live PR at most once per minute
  strapSpacingMs: 60_000,     // strap lost / back at most once per minute
  lastTimeSec: 300,           // final stretch: 5 min left (time and zone goals)
  lastKmM: 1000,              // … 1 km left (metric distance goals)
  lastMiM: 1609.344,          // … 1 mi left (imperial distance goals)
  lastKcalShare: 0.1,         // … 10 % of a calorie goal left
  periodicSec: 300,           // spoken update every 5 min (voiceEvery '5min')
  lapSwitchMs: 1500,          // a lap change seen this recently in the stats belongs to the lap event
  lapWaitMs: 2000,            // a lap cue waits at most this long for stats showing the new lap
});

/** Coach cues: quiet first minute, ≥ 60 s apart; half / last / week wait for a slot, the others are dropped. */
export const COACH_KINDS = Object.freeze(['half', 'last', 'above', 'below', 'pr', 'week']);

const COACH = new Set(COACH_KINDS);
const WAITING = new Set(['half', 'last', 'week']);
const RIDE_KINDS = ['start', 'pause', 'resume', 'lap', 'half', 'last', 'goal', 'above', 'below', 'pr', 'nudge',
  'periodic'];
const SPACING = { lap: 0, pr: CUE_RULES.prSpacingMs, 'strap-lost': CUE_RULES.strapSpacingMs,
  'strap-back': CUE_RULES.strapSpacingMs };
const GOAL_FIELD = { time: 'movingSec', zone: 'movingSec', distance: 'distanceM', kcal: 'kcal' };
const CONFIG_KEYS = ['goal', 'ftp', 'units', 'voiceEvery', 'weekBaseSec', 'weeklyGoalSec', 'weekMetAtStart', 'demo',
  'estimated'];
const LAP_HAPTIC = Object.freeze([20, 40, 20]);
const TAP_HAPTIC = 10;

const freshRide = () => ({
  active: false, startedAt: null, half: false, last: false, goal: false, prWindows: [], lapsClosed: 0,
  lapPower: null, prev: null,
});
const freshPause = () => ({ state: null, reason: null, sheet: false, cued: false, nudged: false });
const num = (v) => (isNum(v) ? v : null);
const round = (v) => (isNum(v) ? Math.round(v) : null);
const ceilSafe = (x) => Math.ceil(x - 1e-9);   // 1.05 × 200 = 210.00000000000003 must stay 210

/**
 * Cue payload emitted as 'cue':
 * { kind, toast: { key, params, kind: 'cue'|'lap'|'warn' } | null, speech: { key, params } | null,
 *   sound: string|null, haptic: number|number[]|null, reason? }   — render with strings.t() / strings.speech().
 */
export class CueEngine extends Emitter {
  #now;
  #cfg = { goal: null, ftp: null, units: 'metric', voiceEvery: '5min', weekBaseSec: 0, weeklyGoalSec: null,
    weekMetAtStart: null, demo: false, estimated: true };
  #ride = freshRide();
  #pause = freshPause();
  #lastAt = {};
  #lastCoachAt = null;
  #weekKey = null;
  #queue = [];
  #pendingLaps = [];
  #stats = null;
  #lapSig = null;
  #lapSwitch = null;

  /** @param {{ now?: () => number }} [opts] injected clock (epoch ms) */
  constructor({ now = Date.now } = {}) {
    super();
    this.#now = now;
  }

  /**
   * Ride context; call at ride start and whenever one of these changes (partial updates are fine). A changed
   * goal re-arms halfway / final stretch (they still only fire when the new goal has not passed them yet).
   * @param {{ goal?: object|null, ftp?: number|null, units?: 'metric'|'imperial', voiceEvery?: 'km'|'5min'|'lap',
   *   weekBaseSec?: number, weeklyGoalSec?: number|null, weekMetAtStart?: boolean, demo?: boolean,
   *   estimated?: boolean }} cfg demo → no week / PR cues; estimated (default true) → "about" in speech
   */
  configure(cfg = {}) {
    const before = this.#cfg.goal;
    for (const k of CONFIG_KEYS) if (cfg[k] !== undefined) this.#cfg[k] = cfg[k];
    if (cfg.goal !== undefined && !sameGoal(before, this.#cfg.goal)) this.#rearmGoal();
  }

  /** Feed every recorder 'sample' (the LiveStats, or the { index, stats } event payload). */
  onSample(arg) {
    const s = unwrap(arg);
    if (!s) return;
    this.#see(s);
    if (!this.#ride.active) return;
    const cur = { movingSec: num(s.movingSec), distanceM: num(s.distanceM), kcal: num(s.kcal) };
    const prev = this.#ride.prev ?? cur;
    this.#ride.prev = cur;                      // cues built from here on see this sample's progress
    this.#flushLaps();
    this.#releaseQueue();
    let spoke = this.#checkGoal(prev, cur);
    spoke = this.#checkWeek(prev, cur) || spoke;
    if (!spoke) this.#checkPeriodic(prev, cur, s);
  }

  /** Call every second (any recorder state): delayed auto-pause cue, waiting coach cues, pending laps. */
  onTick(arg) {
    const s = unwrap(arg);
    if (s) this.#see(s);
    if (s?.pauseKind === 'sheet') this.#sheetShown();
    this.#flushLaps();
    this.#releaseQueue();
  }

  /** Keep the latest stats and notice when the current lap changes (its identity, not its numbers). */
  #see(s) {
    this.#stats = s;
    const sig = lapSignature(s);
    if (this.#lapSig !== null && sig !== this.#lapSig) this.#lapSwitch = { at: this.#now(), used: false };
    this.#lapSig = sig;
  }

  /**
   * Recorder events: 'state' ({ state, reason }), 'lap' (lap; `manual: true` adds the tap haptic), 'autopause',
   * 'autoresume', 'nudge', 'target' ({ state }), 'pr' ({ window, watts, prev }). App events: 'bike-connected'
   * ({ fromTap }), 'bike-lost', 'bike-back', 'strap-lost', 'strap-back', 'saved' ({ movingSec }).
   * @param {string} type
   * @param {any} [payload]
   */
  onEvent(type, payload) {
    const handler = this.#handlers[type];
    if (handler) handler(payload ?? {});
  }

  /** Serializable once-per-ride flags and last-fired times (stored beside the recorder snapshot). */
  state() {
    const r = this.#ride;
    return {
      v: 1,
      ride: { active: r.active, startedAt: r.startedAt, half: r.half, last: r.last, goal: r.goal,
        prWindows: [...r.prWindows], lapsClosed: r.lapsClosed, lapPower: r.lapPower,
        prev: r.prev ? { ...r.prev } : null },
      lastAt: { ...this.#lastAt },
      lastCoachAt: this.#lastCoachAt,
      weekKey: this.#weekKey,
    };
  }

  /**
   * Continue from state(). The recorder restores paused (manual), so the next 'riding' state plays "Resumed"
   * and nothing already played (start, halfway, final stretch, goal, week, PRs) is replayed.
   * @param {object} st
   */
  restore(st) {
    if (!st || typeof st !== 'object') return;
    const r = st.ride ?? {};
    this.#ride = {
      ...freshRide(),
      active: r.active === true,
      startedAt: num(r.startedAt),
      half: r.half === true, last: r.last === true, goal: r.goal === true,
      prWindows: Array.isArray(r.prWindows) ? r.prWindows.filter(isNum) : [],
      lapsClosed: Number.isInteger(r.lapsClosed) && r.lapsClosed > 0 ? r.lapsClosed : 0,
      lapPower: num(r.lapPower),
      prev: validPrev(r.prev),
    };
    this.#lastAt = {};
    for (const [k, v] of Object.entries(st.lastAt ?? {})) if (isNum(v)) this.#lastAt[k] = v;
    this.#lastCoachAt = num(st.lastCoachAt);
    this.#weekKey = typeof st.weekKey === 'string' ? st.weekKey : null;
    this.#queue = [];
    this.#clearLaps();
    this.#pause = this.#ride.active
      ? { state: 'paused', reason: 'manual', sheet: true, cued: true, nudged: false }
      : freshPause();
  }

  /** Forget the current ride (flags, waiting cues, ride-kind limits); keeps configuration and the week memory. */
  reset() {
    this.#ride = freshRide();
    this.#pause = freshPause();
    this.#queue = [];
    this.#clearLaps();
    this.#stats = null;
    this.#lastCoachAt = null;
    for (const k of RIDE_KINDS) delete this.#lastAt[k];
  }

  #clearLaps() {
    this.#pendingLaps = [];
    this.#lapSig = null;
    this.#lapSwitch = null;
  }

  // ---- event handlers ---------------------------------------------------------------------------------------

  #handlers = {
    state: (p) => this.#onState(p),
    lap: (p) => this.#onLap(p),
    autopause: () => {},                        // 'state' carries the reason; the cue waits for the sheet
    autoresume: () => {},                       // 'state' riding decides whether "Resumed" is said
    nudge: () => this.#onNudge(),
    target: (p) => this.#onTarget(p),
    pr: (p) => this.#onPr(p),
    'bike-connected': (p) => this.#fire('connected', cue('connected', toast('toast.connected'),
      say('toast.connected'), 'connected', p.fromTap === false ? null : TAP_HAPTIC)),
    'bike-lost': () => {
      if (this.#ride.active) this.#fire('bike-lost', cue('bike-lost', null, say('cue.bikeLost'), 'lost'));
    },
    'bike-back': () => this.#fire('bike-back', cue('bike-back', toast('cue.bikeBack'), say('cue.bikeBack'), 'back')),
    'strap-lost': () => this.#fire('strap-lost',
      cue('strap-lost', toast('cue.strapLost', {}, 'warn'), say('cue.strapLost'), 'strap')),
    'strap-back': () => this.#fire('strap-back', cue('strap-back', toast('cue.strapBack'), null, null)),
    saved: (p) => this.#onSaved(p),
  };

  #onState(p) {
    const next = typeof p === 'string' ? p : p.state;
    const prev = this.#pause.state;
    if (next === 'riding') {
      if (!this.#ride.active) this.#startRide();
      else if (prev === 'paused') this.#resumed();
    } else if (next === 'paused') {
      if (this.#ride.active) this.#paused(p.reason ?? 'manual', prev === 'paused');   // recorder default reason
    } else if (next === 'idle' || next === 'finished') {
      this.#ride.active = false;
      this.#queue = [];
      this.#pendingLaps = [];
    }
    if (next) this.#pause.state = next;
  }

  #startRide() {
    for (const k of RIDE_KINDS) delete this.#lastAt[k];
    this.#ride = { ...freshRide(), active: true, startedAt: this.#now(),
      prev: { movingSec: 0, distanceM: 0, kcal: 0 } };
    this.#pause = freshPause();
    this.#queue = [];
    this.#pendingLaps = [];
    this.#lapSwitch = null;
    this.#lastCoachAt = null;
    this.#fire('start', cue('start', toast('cue.start'), say('cue.start'), 'start'));
  }

  #paused(reason, alreadyPaused) {
    if (alreadyPaused) {                      // reason update while paused (e.g. auto → disconnect)
      this.#pause.reason = reason;
      if (reason !== 'auto') this.#pause.sheet = true;
      return;
    }
    this.#pause = { state: 'paused', reason, sheet: reason !== 'auto', cued: false, nudged: false };
    if (reason !== 'manual') return;          // auto: wait for the sheet; disconnect: 'bike-lost' speaks
    this.#pause.cued = true;
    this.#fire('pause', pauseCue('manual'));
  }

  #sheetShown() {
    if (this.#pause.state !== 'paused') return;
    this.#pause.sheet = true;
    if (this.#pause.reason !== 'auto' || this.#pause.cued || !this.#ride.active) return;
    this.#pause.cued = true;
    this.#fire('pause', pauseCue('auto'));
  }

  #resumed() {
    const { reason, sheet } = this.#pause;
    if (reason !== 'manual' && !sheet) return;   // short stop (banner only): silent
    const manual = reason === 'manual';
    this.#fire('resume', cue('resume', null, say('cue.resume'), 'resume', manual ? TAP_HAPTIC : null));
  }

  #onNudge() {
    if (this.#pause.state !== 'paused' || this.#pause.nudged) return;
    this.#pause.nudged = true;
    this.#fire('nudge', cue('nudge', null, null, 'nudge'));
  }

  #onTarget(p) {
    const kind = p.state === 'above' || p.state === 'below' ? p.state : null;
    if (!kind || !this.#ride.active) return;
    this.#coach(kind, () => this.#driftCue(kind));
  }

  #onPr(p) {
    const win = p.window;
    if (!this.#ride.active || this.#cfg.demo || !isNum(win) || this.#ride.prWindows.includes(win)) return;
    this.#ride.prWindows.push(win);
    const watts = round(p.watts);
    const est = this.#cfg.estimated !== false;
    const window = { key: `cue.window.${win}` };
    this.#coach('pr', () => cue('pr', toast('cue.pr', { window, watts, est }),
      say('cue.pr', { window, watts, estimated: est }), 'pr'));
  }

  #onSaved(p) {
    const sec = num(p.movingSec) ?? num(p.summary?.movingSec) ?? num(p.ride?.summary?.movingSec);
    this.#fire('saved', cue('saved', null, say('cue.saved', { minutes: sec === null ? null : { sec } }), 'saved'));
  }

  // ---- laps -------------------------------------------------------------------------------------------------

  /**
   * A lap closed. Its numbers come from LiveStats.prevLap once the stats show the new lap — right away when
   * the recorder already sent them, else on the next sample / tick (≤ 1 s); after 2 s without a visible lap
   * change the cue goes out with whatever prevLap holds.
   */
  #onLap(p) {
    if (!this.#ride.active) return;
    // 4.17.1: the recorder's own number: a lap deleted or the laps split again change it
    this.#ride.lapsClosed = Number.isInteger(p.index) ? p.index : this.#ride.lapsClosed + 1;
    // 1.3 guided workouts: a workout's own laps (its steps) count, but the step cue says it (no lap toast or voice)
    if (p.workout === true) {
      this.#ride.lapPower = round(p.stats?.avgPower);
      return;
    }
    const manual = p.manual === true || p.auto === false;
    this.#pendingLaps.push({ n: this.#ride.lapsClosed, manual, at: this.#now() });
    this.#flushLaps(true);
  }

  #flushLaps(atEvent = false) {
    const now = this.#now();
    while (this.#pendingLaps.length) {
      const pending = this.#pendingLaps[0];
      const sw = this.#lapSwitch;
      const switched = sw && !sw.used && (atEvent ? now - sw.at <= CUE_RULES.lapSwitchMs : sw.at >= pending.at);
      if (!switched && now - pending.at < CUE_RULES.lapWaitMs) return;
      if (switched) sw.used = true;
      this.#pendingLaps.shift();
      this.#fire('lap', this.#lapCue(pending, this.#stats?.prevLap ?? null));
    }
  }

  #lapCue({ n, manual }, lap) {
    const sec = num(lap?.movingSec) ?? num(lap?.elapsedSec);
    const watts = round(lap?.avgPower);
    const base = this.#ride.lapPower;
    const delta = n > 1 && watts !== null && base !== null ? watts - base : null;
    this.#ride.lapPower = watts;
    const { units, estimated } = this.#cfg;
    const time = sec === null ? null : { sec };
    return cue('lap',
      toast('cue.lap', { n, time, watts, delta: delta === null ? null : { signed: delta },
        rpm: round(lap?.avgCadence), bpm: round(lap?.avgHr), units }, 'lap'),
      say('cue.lap', { n, minutes: time, watts, units, estimated: estimated !== false }),
      'lap', manual ? LAP_HAPTIC : null);
  }

  // ---- goal, week, periodic ---------------------------------------------------------------------------------

  /** Halfway / final stretch / goal complete, each on the sample that crosses its point. */
  #checkGoal(prev, cur) {
    const g = this.#cfg.goal;
    const field = GOAL_FIELD[g?.type];
    if (!field || !isNum(g.value) || g.value <= 0) return false;
    const a = prev[field];
    const b = cur[field];
    if (!isNum(a) || !isNum(b)) return false;
    const v = g.value;
    const lastPoint = v - this.#lastThreshold(g);
    let spoke = false;
    if (!this.#ride.goal && a < v && b >= v) {
      this.#ride.goal = true;
      const speech = say('cue.goal', { goal: typedAmount(g.type, v), units: this.#cfg.units });
      spoke = this.#fire('goal', cue('goal', toast('cue.goal'), speech, 'goal'));
    }
    if (!this.#ride.last && lastPoint > 0 && a < lastPoint && b >= lastPoint && b < v) {
      this.#ride.last = true;
      spoke = this.#coach('last', () => this.#lastCue()) || spoke;
    }
    if (!this.#ride.half && !this.#skipHalf(g) && a < v / 2 && b >= v / 2 && b < v) {
      this.#ride.half = true;
      spoke = this.#coach('half', () => this.#halfCue()) || spoke;
    }
    return spoke;
  }

  #lastThreshold(g) {
    if (g.type === 'distance') return this.#cfg.units === 'imperial' ? CUE_RULES.lastMiM : CUE_RULES.lastKmM;
    if (g.type === 'kcal') return g.value * CUE_RULES.lastKcalShare;
    return CUE_RULES.lastTimeSec;
  }

  /** Halfway is skipped when the final stretch starts at or before halfway (≤ 10 min, ≤ 2 km / 2 mi). */
  #skipHalf(g) {
    return this.#lastThreshold(g) >= g.value / 2;
  }

  #checkWeek(prev, cur) {
    const { weeklyGoalSec: goal, demo } = this.#cfg;
    const base = num(this.#cfg.weekBaseSec) ?? 0;
    if (demo || !isNum(goal) || goal <= 0) return false;
    if (this.#cfg.weekMetAtStart ?? base >= goal) return false;
    const key = localDayKey(isoWeekStart(this.#ride.startedAt ?? this.#now()));
    if (this.#weekKey === key || !isNum(prev.movingSec) || !isNum(cur.movingSec)) return false;
    if (!(base + prev.movingSec < goal && base + cur.movingSec >= goal)) return false;
    this.#weekKey = key;
    return this.#coach('week', () => {
      const params = { goal: Math.round(goal / 60) };
      return cue('week', toast('cue.week', params), say('cue.week', params), 'goal');
    });
  }

  #checkPeriodic(prev, cur, s) {
    const every = this.#cfg.voiceEvery;
    let crossed = false;
    if (every === '5min') crossed = crossedStep(prev.movingSec, cur.movingSec, CUE_RULES.periodicSec);
    if (every === 'km') {
      const step = this.#cfg.units === 'imperial' ? CUE_RULES.lastMiM : CUE_RULES.lastKmM;
      crossed = crossedStep(prev.distanceM, cur.distanceM, step);
    }
    if (!crossed) return;
    const { units, estimated } = this.#cfg;
    const d = num(s.distanceM);
    this.#fire('periodic', cue('periodic', null, say('cue.periodic', {
      minutes: isNum(cur.movingSec) ? { sec: cur.movingSec } : null,
      distance: d !== null && d > 0 ? { m: d } : null,
      watts: round(s.power30s ?? s.power3s ?? s.power),
      bpm: round(s.heartRate),
      units, estimated: estimated !== false,
    })));
  }

  // ---- coach rules ------------------------------------------------------------------------------------------

  /** Fire a coach cue when allowed; otherwise half / last / week wait (≤ 60 s), the rest are dropped. */
  #coach(kind, build) {
    if (this.#coachOpen(kind)) return this.#fire(kind, build());
    if (WAITING.has(kind)) this.#queue.push({ kind, at: this.#now() });
    return false;
  }

  #coachOpen(kind) {
    const now = this.#now();
    if (this.#rideSec(now) < CUE_RULES.quietStartSec) return false;
    if (this.#lastCoachAt !== null && now - this.#lastCoachAt < CUE_RULES.coachSpacingMs) return false;
    return this.#kindOpen(kind, now);
  }

  #rideSec(now) {
    const moving = num(this.#stats?.movingSec);
    if (moving !== null) return moving;
    return this.#ride.startedAt === null ? 0 : (now - this.#ride.startedAt) / 1000;
  }

  #releaseQueue() {
    const now = this.#now();
    this.#queue = this.#queue.filter((q) => now - q.at <= CUE_RULES.maxWaitMs);
    const next = this.#queue[0];
    if (!next || !this.#coachOpen(next.kind)) return;
    this.#queue.shift();
    this.#fire(next.kind, this.#queuedCue(next.kind));
  }

  #queuedCue(kind) {
    if (kind === 'half') return this.#halfCue();
    if (kind === 'last') return this.#lastCue();
    const goal = this.#cfg.weeklyGoalSec;
    const params = { goal: isNum(goal) ? Math.round(goal / 60) : null };
    return cue('week', toast('cue.week', params), say('cue.week', params), 'goal');
  }

  #rearmGoal() {
    this.#ride.half = false;
    this.#ride.last = false;
    this.#ride.goal = false;   // 4.17.1: a higher goal is said, too
    this.#queue = this.#queue.filter((q) => q.kind !== 'half' && q.kind !== 'last');
  }

  #kindOpen(kind, now) {
    const last = this.#lastAt[kind];
    return last === undefined || now - last >= (SPACING[kind] ?? CUE_RULES.kindSpacingMs);
  }

  /** Apply the per-kind limit, stamp the time and emit; false when the cue was rate-limited. */
  #fire(kind, payload) {
    const now = this.#now();
    if (!payload || !this.#kindOpen(kind, now)) return false;
    this.#lastAt[kind] = now;
    if (COACH.has(kind)) this.#lastCoachAt = now;
    this.emit('cue', payload);
    return true;
  }

  // ---- cue builders -----------------------------------------------------------------------------------------

  #halfCue() {
    const g = this.#cfg.goal;
    const field = GOAL_FIELD[g?.type];
    const done = num(this.#ride.prev?.[field]);
    const left = isNum(g?.value) ? Math.max(0, g.value - (done ?? g.value / 2)) : null;
    const params = { left: typedAmount(g?.type, left), units: this.#cfg.units };
    return cue('half', toast('cue.half', params), say('cue.half', params), 'coach');
  }

  #lastCue() {
    const g = this.#cfg.goal;
    const units = this.#cfg.units;
    if (g?.type === 'distance') {
      const m = this.#lastThreshold(g);
      return cue('last', toast('cue.lastKm', { n: 1, units }), say('cue.lastKm', { distance: { m }, units }), 'coach');
    }
    if (g?.type === 'kcal') {
      const params = { n: Math.round(this.#lastThreshold(g)) };
      return cue('last', toast('cue.lastKcal', params), say('cue.lastKcal', params), 'coach');
    }
    return cue('last', toast('cue.lastTime'), say('cue.lastTime'), 'coach');
  }

  /** Drift toast "aim for 150–179 W" (UX §2.2: ⌈low⌉ … ⌈high⌉ − 1); no toast while the band is unknown. */
  #driftCue(kind) {
    if (this.#cfg.goal?.by === 'hr') return this.#hrDriftCue(kind);
    const band = this.#stats?.target ?? targetBand(this.#cfg.goal?.zone, this.#cfg.ftp);
    const key = kind === 'above' ? 'cue.above' : 'cue.below';
    const known = isNum(band?.lowW) && isNum(band?.highW);
    const params = known ? { low: Math.max(0, ceilSafe(band.lowW)), high: ceilSafe(band.highW) - 1 } : null;
    return cue(kind, params ? toast(key, params) : null, say(key), 'coach');
  }

  /**
   * 2.11.0: a heart-rate zone ride's drift toast in bpm — "aim for 112–130 bpm", "aim for at least 162 bpm" (zone 5
   * has no top), "aim for under 112 bpm" (zone 1 has no bottom); spoken as the power ride's.
   */
  #hrDriftCue(kind) {
    const band = this.#stats?.target?.by === 'hr' ? this.#stats.target : null;
    const say0 = say(kind === 'above' ? 'cue.above' : 'cue.below');
    if (!band || !isNum(band.lowBpm)) return cue(kind, null, say0, 'coach');
    const low = Math.max(0, ceilSafe(band.lowBpm));
    const top = isNum(band.highBpm) ? ceilSafe(band.highBpm) - 1 : null;
    const key = top === null ? 'cue.hr.atLeast' : low <= 0 ? 'cue.hr.under' : kind === 'above' ? 'cue.hr.above' : 'cue.hr.below';
    const params = top === null ? { low } : low <= 0 ? { high: top + 1 } : { low, high: top };
    return cue(kind, toast(key, params), say0, 'coach');
  }
}

// ---- helpers ----------------------------------------------------------------------------------------------------

function cue(kind, toastPart, speechPart, sound = null, haptic = null) {
  return { kind, toast: toastPart, speech: speechPart, sound, haptic };
}

function toast(key, params = {}, kind = 'cue') {
  return { key, params, kind };
}

function say(key, params = {}) {
  return { key, params };
}

function pauseCue(reason) {
  const manual = reason === 'manual';
  const payload = cue('pause', null, say('cue.pause'), manual ? 'pause-manual' : 'pause', manual ? TAP_HAPTIC : null);
  return { ...payload, reason };
}

function unwrap(arg) {
  if (!arg || typeof arg !== 'object') return null;
  return arg.stats && typeof arg.stats === 'object' && 'index' in arg ? arg.stats : arg;
}

function sameGoal(a, b) {
  return (a?.type ?? null) === (b?.type ?? null) && (a?.value ?? null) === (b?.value ?? null)
    && (a?.zone ?? null) === (b?.zone ?? null);
}

function validPrev(p) {
  if (!p || typeof p !== 'object') return null;
  return { movingSec: num(p.movingSec), distanceM: num(p.distanceM), kcal: num(p.kcal) };
}

/** Typed amount for strings.t() / speech(): seconds, metres or kcal depending on the goal type. */
function typedAmount(type, value) {
  if (!isNum(value)) return null;
  if (type === 'distance') return { m: value };
  if (type === 'kcal') return { kcal: value };
  return { sec: value };
}

function crossedStep(a, b, step) {
  if (!isNum(a) || !isNum(b) || b <= 0) return false;
  return Math.floor(a / step + 1e-9) < Math.floor(b / step + 1e-9);
}

/** Identity of the current lap in LiveStats (count, index, start), independent of its running numbers. */
function lapSignature(s) {
  const lap = s.lap ?? {};
  return `${s.lapCount ?? ''}|${lap.index ?? ''}|${lap.startIdx ?? lap.startT ?? ''}`;
}
