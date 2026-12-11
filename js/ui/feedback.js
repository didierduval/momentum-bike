// Ride feedback (UX §8, CONTRACT_CHANGES §8.5): short synthesized Web Audio sounds, vibration and spoken cues.
// Every platform call is feature-detected and try/catch-guarded; nothing plays while the page is hidden, and nothing
// touches window / document / navigator at import time, so Node imports it for the pure helpers' tests.
// Extensions: configure({ getSettings }) makes play / vibrate / say honour settings.feedback ({ force: true }
// bypasses it, e.g. Diagnostics tests), hush(), the UI-local sound kinds 'error' and 'drift', the pure helpers.
// 3.15: vibrate() is a cue's, an alert's or an event's buzz, the app's own in the Android app (setBuzzer); tapBuzz()
// confirms a touch (a tapped connect, pause or resume cue included), always the page's own, which Android counts as
// touch feedback.

import { speech as speechText } from './strings.js';
import { LANG, DATE_LOCALE } from '../core/format.js';

const GAIN = 0.15;               // UX §8: sine tones, gain 0.15, 10 ms attack, 120 ms release unless stated
const ATTACK_MS = 10;
const RELEASE_MS = 120;
const SILENT = 0.0001;           // exponential ramps cannot reach 0
const LATE_SOUND_MS = 400;       // a sound that cannot start within this is dropped (it would be stale)
const AUDIO_IDLE_MS = 20000;     // suspend the AudioContext after this much silence (battery)
const SPEECH_MAX_AGE_MS = 5000;  // UX §8: queued utterances older than 5 s are dropped
const MIN_GAP_MS = { error: 10000 };                      // UX §8: error sound at most once per 10 s
const HIGH_PRIORITY = new Set(['lap', 'goal', 'week']);   // speech a new utterance never interrupts
// 3.15: the cues whose buzz confirms the rider's own tap (CueEngine's TAP_HAPTIC: a tapped connect, a manual pause or
// resume; only then do they carry one): it stays the page's own, touch feedback, as every tap's (tapBuzz)
const TAP_CUES = new Set(['connected', 'pause', 'resume']);
const MAX_PATTERN = 99;          // Chrome's vibration-pattern length limit

function tone(f, at, on, { rel = RELEASE_MS, gain = GAIN, type = 'sine' } = {}) {
  return Object.freeze({ f, at, on, rel, gain, type });
}

/**
 * Sound table (UX §8): kind → tones { f Hz, at ms, on ms (held after the attack), rel ms release, gain, type }.
 * Covers every cue sound of CONTRACT_CHANGES §5.3 plus the UI-local 'error' (failed action) and 'drift'
 * (target-zone drift, 2 × 520 Hz, should the cue engine name it). Every sound ends within 400 ms. Tones below
 * 400 Hz use a soft triangle wave so they stay audible on phone speakers.
 */
export const SOUNDS = Object.freeze({
  connected: [tone(523, 0, 110), tone(784, 110, 130)],                       // 523 → 784 Hz
  start: [tone(660, 0, 120), tone(880, 120, 120)],                           // 660 → 880 Hz, 120 ms each
  pause: [tone(880, 0, 120), tone(660, 120, 120)],                           // 880 → 660 Hz
  'pause-manual': [tone(660, 0, 140)],                                       // 660 Hz
  resume: [tone(660, 0, 80), tone(880, 80, 110)],                            // 660 → 880 Hz, quicker than start
  lap: [tone(880, 0, 140)],                                                  // 880 Hz
  coach: [tone(990, 0, 80, { rel: 60 }), tone(990, 160, 80)],                // 2 × 990 Hz
  goal: [tone(523, 0, 260, { gain: 0.055 }), tone(659, 25, 235, { gain: 0.055 }),
    tone(784, 50, 210, { gain: 0.055 })],                                    // C-E-G chord
  pr: [tone(1320, 0, 60, { rel: 220, gain: 0.1 }), tone(1760, 90, 60, { rel: 220, gain: 0.1 })],   // chime
  lost: [0, 120, 240].map((at) => tone(330, at, 70, { rel: 50, type: 'triangle' })),   // 3 × 330 Hz
  back: [tone(990, 0, 140)],                                                 // 990 Hz
  strap: [tone(440, 0, 160)],                                                // 440 Hz
  nudge: [tone(440, 0, 80, { rel: 80, gain: 0.07 })],                        // soft 440 Hz, 80 ms
  saved: [tone(523, 0, 90), tone(659, 90, 90), tone(784, 180, 90)],          // 523 → 659 → 784 Hz
  drift: [tone(520, 0, 80, { rel: 60 }), tone(520, 150, 80, { rel: 60 })],   // 2 × 520 Hz, 80 ms
  error: [tone(220, 0, 120, { rel: 80, type: 'triangle' })],                 // 220 Hz, 200 ms
  // 1.1 interval alert (UX §7.19): a quick 1175 / 1568 Hz trill, unlike every cue above; played with { force: true }
  alert: [tone(1175, 0, 50, { rel: 40, gain: 0.12 }), tone(1568, 90, 50, { rel: 40, gain: 0.12 }),
    tone(1175, 180, 50, { rel: 40, gain: 0.12 }), tone(1568, 270, 70, { rel: 50, gain: 0.12 })],
});

/** Every kind play() knows. */
export const SOUND_KINDS = Object.freeze(Object.keys(SOUNDS));

/**
 * Total length of a sound in ms (last tone's start + hold + release); 0 for an unknown kind.
 * @param {string} kind
 */
export function soundLength(kind) {
  if (!Object.hasOwn(SOUNDS, kind)) return 0;
  return Math.max(...SOUNDS[kind].map((n) => n.at + n.on + n.rel));
}

// ---- pure helpers ---------------------------------------------------------------------------------------------

/**
 * Whether a feedback channel is on (UX §8 defaults when settings are missing: sounds and haptics on, voice off).
 * @param {object|null} settings Settings (reads settings.feedback)
 * @param {'sounds'|'haptics'|'voice'} channel
 */
export function channelOn(settings, channel) {
  const fb = settings?.feedback;
  if (channel === 'voice') return fb?.voice === true;
  return fb?.[channel] !== false;
}

/**
 * Clean a vibration pattern: a duration or an array of durations in ms (0…10 000, rounded); anything invalid →
 * null (nothing vibrates).
 * @param {unknown} pattern
 * @returns {number|number[]|null}
 */
export function normalizePattern(pattern) {
  const clean = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(Math.min(v, 10000)) : null);
  if (!Array.isArray(pattern)) return clean(pattern);
  if (!pattern.length || pattern.length > MAX_PATTERN) return null;
  const out = pattern.map(clean);
  return out.includes(null) ? null : out;
}

/**
 * Cue routing: what handleCue() does with a CueEngine cue under `settings` (pure). Hidden page → nothing.
 * Speech of lap / goal / week cues is high priority (never interrupted).
 * @param {{ kind?: string, sound?: string|null, haptic?: number|number[]|null,
 *           speech?: { key: string, params?: object }|null }|null} cue
 * @param {object|null} settings
 * @param {{ hidden?: boolean }} [env]
 * @returns {{ sound: string|null, haptic: number|number[]|null,
 *             speech: { key: string, params: object, priority: 'high'|'normal' }|null }}
 */
export function cueActions(cue, settings, { hidden = false } = {}) {
  if (!cue || typeof cue !== 'object' || hidden) return { sound: null, haptic: null, speech: null };
  const sound = channelOn(settings, 'sounds') && Object.hasOwn(SOUNDS, cue.sound ?? '') ? cue.sound : null;
  const haptic = channelOn(settings, 'haptics') && cue.haptic != null ? normalizePattern(cue.haptic) : null;
  const sp = cue.speech;
  const speech = channelOn(settings, 'voice') && sp && typeof sp.key === 'string'
    ? { key: sp.key, params: sp.params ?? {}, priority: HIGH_PRIORITY.has(cue.kind) ? 'high' : 'normal' }
    : null;
  return { sound, haptic, speech };
}

function normLang(lang) {
  return String(lang ?? '').replace(/_/g, '-').toLowerCase();
}

/**
 * Preferred English language tags, lower-case: the device's English locales first, then en-gb (the copy deck is
 * British English), en-us, en.
 * @param {readonly string[]} [languages] navigator.languages
 * @returns {string[]}
 */
export function englishPrefs(languages = []) {
  return langPrefs(languages, 'en');
}

const FALLBACK_TAGS = Object.freeze({ en: ['en-gb', 'en-us', 'en'], fr: ['fr-fr', 'fr'], de: ['de-de', 'de'] });

/**
 * Preferred tags of one language (2.2): the device's locales of that language first, then its usual ones.
 * @param {readonly string[]} [languages] navigator.languages
 * @param {'en'|'fr'|'de'} [base]
 */
export function langPrefs(languages = [], base = 'en') {
  const out = [];
  for (const l of languages ?? []) {
    const tag = normLang(l);
    if (tag.startsWith(base) && !out.includes(tag)) out.push(tag);
  }
  for (const tag of FALLBACK_TAGS[base] ?? [base]) if (!out.includes(tag)) out.push(tag);
  return out;
}

/**
 * Choose an English voice: best language match in `prefs` order, then on-device voices, then the default one.
 * @param {ArrayLike<{ lang: string, localService?: boolean, default?: boolean }>} voices
 * @param {string[]} [prefs] from englishPrefs()
 * @returns {object|null} null when no English voice exists (the utterance's lang then decides)
 */
export function pickVoice(voices, prefs = englishPrefs(), base = 'en') {
  let best = null;
  let bestScore = 0;
  for (const v of Array.from(voices ?? [])) {
    const lang = normLang(v?.lang);
    if (!lang.startsWith(base)) continue;
    const rank = prefs.findIndex((p) => lang === p || (p.length === 2 && lang.startsWith(p)));
    let score = 1 + (rank === -1 ? 0 : (prefs.length - rank) * 4);
    if (v.localService) score += 2;
    if (v.default) score += 1;
    if (score > bestScore) {
      best = v;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Speech queue (pure; the engine and clock are injected). One utterance at a time; items older than 5 s when
 * their turn comes are dropped; a new item supersedes waiting normal items and interrupts a normal item being
 * spoken, but never a high-priority one (lap, goal — UX §8).
 * Engine: { speak(text, done) — call done() once when finished or failed; cancel() — stop speaking }.
 */
export class SpeechQueue {
  #engine;
  #now;
  #maxAgeMs;
  #queue = [];
  #current = null;
  #seq = 0;

  /** @param {{ engine: { speak: Function, cancel: Function }, now?: () => number, maxAgeMs?: number }} opts */
  constructor({ engine, now = Date.now, maxAgeMs = SPEECH_MAX_AGE_MS }) {
    this.#engine = engine;
    this.#now = now;
    this.#maxAgeMs = maxAgeMs;
  }

  /** Text being spoken, or null. */
  get speaking() {
    return this.#current?.text ?? null;
  }

  /** Texts waiting, oldest first. */
  get pending() {
    return this.#queue.map((i) => i.text);
  }

  /**
   * @param {string} text
   * @param {'high'|'normal'} [priority]
   * @returns {boolean} queued
   */
  push(text, priority = 'normal') {
    if (!text) return false;
    this.#seq += 1;
    const item = { text, priority: priority === 'high' ? 'high' : 'normal', at: this.#now(), token: this.#seq };
    this.#queue = this.#queue.filter((i) => i.priority === 'high' && this.#fresh(i));
    this.#queue.push(item);
    if (!this.#current) this.#next();
    else if (this.#current.priority !== 'high') this.#interrupt();
    return true;
  }

  /** Drop everything and stop speaking. */
  clear() {
    this.#queue = [];
    if (!this.#current) return;
    this.#current = null;
    this.#cancel();
  }

  #interrupt() {
    this.#current = null;
    this.#cancel();
    this.#next();
  }

  #cancel() {
    try { this.#engine.cancel(); } catch { /* engine gone */ }
  }

  #next() {
    while (this.#queue.length) {
      const item = this.#queue.shift();
      if (!this.#fresh(item)) continue;
      this.#current = item;
      try {
        this.#engine.speak(item.text, () => this.#done(item.token));
        return;
      } catch {
        this.#current = null;
      }
    }
  }

  #done(token) {
    if (this.#current?.token !== token) return;   // a cancelled utterance reporting late
    this.#current = null;
    this.#next();
  }

  #fresh(item) {
    return this.#now() - item.at <= this.#maxAgeMs;
  }
}

// ---- browser plumbing ----------------------------------------------------------------------------------------

let getSettings = null;
let inited = false;
let buzzer = null;   // 3.15: the Android app's own vibration for vibrate() (setBuzzer), null in a browser
let speechPrimed = false;
let queue = null;
const audio = { ctx: null, out: null, idle: 0 };
const voice = { chosen: undefined, listening: false };
const lastPlayed = {};

/**
 * Connect feedback to the live settings: afterwards play / vibrate / say honour settings.feedback.sounds /
 * haptics / voice unless called with { force: true }. Without configure() they always run.
 * @param {{ getSettings?: () => object }} [opts]
 */
export function configure({ getSettings: fn = null } = {}) {
  getSettings = typeof fn === 'function' ? fn : null;
}

function gate(channel, force) {
  if (force || !getSettings) return true;
  let settings = null;
  try { settings = getSettings(); } catch { /* fall back to the defaults */ }
  return channelOn(settings, channel);
}

function pageHidden() {
  return globalThis.document?.visibilityState === 'hidden';
}

function initOnce() {
  if (inited || typeof globalThis.document?.addEventListener !== 'function') return;
  inited = true;
  document.addEventListener('visibilitychange', () => { if (pageHidden()) hush(); });
}

/**
 * Unlock audio and speech; call inside the first Connect / Start ride / Demo / Get started tap (UX §8).
 * Resumes (creating if needed) the AudioContext and speaks one silent utterance.
 */
export function unlock() {
  const nav = globalThis.navigator;
  if (nav?.userActivation && !nav.userActivation.hasBeenActive) return;   // no tap yet (?demo=1 launch): nothing to unlock
  initOnce();
  const ctx = audioContext();
  if (ctx) {
    try {
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      src.connect(ctx.destination);
      src.start(0);
      idleSuspend(ctx);
    } catch { /* stays locked until the next tap */ }
  }
  primeSpeech();
}

function primeSpeech() {
  const synth = globalThis.speechSynthesis;
  if (speechPrimed || !synth || typeof globalThis.SpeechSynthesisUtterance !== 'function') return;
  try {
    const u = new globalThis.SpeechSynthesisUtterance(' ');
    u.volume = 0;
    synth.speak(u);
    speechPrimed = true;
  } catch { /* speech stays locked */ }
}

function audioContext() {
  if (audio.ctx && audio.ctx.state !== 'closed') return audio.ctx;
  const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (typeof AC !== 'function') return null;
  try {
    const ctx = new AC({ latencyHint: 'interactive' });
    const out = ctx.createGain();
    out.gain.value = 1;
    out.connect(ctx.destination);
    Object.assign(audio, { ctx, out });
    return ctx;
  } catch {
    audio.ctx = null;
    return null;
  }
}

function idleSuspend(ctx) {
  clearTimeout(audio.idle);
  audio.idle = setTimeout(() => {
    if (ctx.state === 'running') ctx.suspend().catch(() => {});
  }, AUDIO_IDLE_MS);
}

function scheduleTones(ctx, out, tones) {
  const t0 = ctx.currentTime + 0.01;
  for (const n of tones) {
    const start = t0 + n.at / 1000;
    const hold = start + n.on / 1000;
    const end = hold + n.rel / 1000;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = n.type;
    osc.frequency.setValueAtTime(n.f, start);
    env.gain.setValueAtTime(SILENT, start);
    env.gain.linearRampToValueAtTime(n.gain, start + ATTACK_MS / 1000);
    env.gain.setValueAtTime(n.gain, hold);
    env.gain.exponentialRampToValueAtTime(SILENT, end);
    osc.connect(env).connect(out);
    osc.onended = () => {
      try {
        osc.disconnect();
        env.disconnect();
      } catch { /* already disconnected */ }
    };
    osc.start(start);
    osc.stop(end + 0.02);
  }
}

function spaced(kind) {
  const gap = MIN_GAP_MS[kind];
  if (!gap) return true;
  const now = Date.now();
  if (now - (lastPlayed[kind] ?? -Infinity) < gap) return false;
  lastPlayed[kind] = now;
  return true;
}

/**
 * Play a sound of SOUNDS (silent while the page is hidden). A suspended AudioContext is resumed first; if that
 * takes longer than 400 ms the sound is dropped rather than played late.
 * @param {string} kind
 * @param {{ force?: boolean, lateMs?: number }} [opts] force: ignore settings.feedback.sounds; lateMs (1.1 extension):
 *   how late a sound may still start after that resume (the interval alert, which the rider asked for, allows 1.5 s)
 * @returns {boolean} whether the sound was started or is starting
 */
export function play(kind, { force = false, lateMs = LATE_SOUND_MS } = {}) {
  if (!Object.hasOwn(SOUNDS, kind ?? '') || pageHidden() || !gate('sounds', force) || !spaced(kind)) return false;
  const nav = globalThis.navigator;
  if (nav?.userActivation && !nav.userActivation.hasBeenActive) return false;   // before the first tap Chrome refuses (and warns)
  initOnce();
  const ctx = audioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'running') {
      scheduleTones(ctx, audio.out, SOUNDS[kind]);
      idleSuspend(ctx);
      return true;
    }
    const askedAt = Date.now();
    ctx.resume().then(() => {
      if (ctx.state !== 'running' || Date.now() - askedAt > lateMs) return;
      scheduleTones(ctx, audio.out, SOUNDS[kind]);
      idleSuspend(ctx);
    }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

/**
 * 3.15 (app 1.4.0): give vibrate() the Android app's own vibration, which Android counts as a notification's. The
 * page's own counts as touch feedback, and a phone may have that off: the rider's Pixel drops every one, cues and
 * alerts included. Null: the page's own again.
 * @param {((pattern: number[]) => unknown)|null} fn
 */
export function setBuzzer(fn) {
  buzzer = typeof fn === 'function' ? fn : null;
}

/** Whether vibrate() buzzes as the app's own (3.15: an alert then counts its vibration as heard, alerts.js). */
export function hasBuzzer() {
  return buzzer !== null;
}

/**
 * A cue's, an alert's or an event's buzz (guarded: invalid patterns, or a browser without it or before the first tap,
 * do nothing). In the Android app 1.4.0 it is the app's own (setBuzzer), so it buzzes with touch feedback off too.
 * @param {number|number[]} pattern ms, or [on, off, on, …]
 * @param {{ force?: boolean }} [opts] force: ignore settings.feedback.haptics
 * @returns {boolean} whether the browser (or the app) took the pattern
 */
export function vibrate(pattern, { force = false } = {}) {
  const p = normalizePattern(pattern);
  if (p === null || !gate('haptics', force)) return false;
  if (!buzzer) return pageVibrate(p);
  try {
    buzzer(Array.isArray(p) ? p : [p]);
    return true;
  } catch {
    return false;
  }
}

/**
 * 3.15: a touch's confirmation (10–40 ms), the page's own vibration on both sides: Android counts it as touch
 * feedback, so it follows the phone's touch-vibration setting, as a tap's buzz should.
 * @param {number|number[]} pattern
 * @param {{ force?: boolean }} [opts]
 * @returns {boolean}
 */
export function tapBuzz(pattern, { force = false } = {}) {
  const p = normalizePattern(pattern);
  return p !== null && gate('haptics', force) && pageVibrate(p);
}

function pageVibrate(p) {
  const nav = globalThis.navigator;
  if (typeof nav?.vibrate !== 'function') return false;
  if (nav.userActivation && !nav.userActivation.hasBeenActive) return false;   // Chrome blocks it anyway
  try {
    return nav.vibrate(p) === true;
  } catch {
    return false;
  }
}

/**
 * Speak `text` with an English voice at rate 1 (queued; see SpeechQueue). Silent while the page is hidden.
 * @param {string} text
 * @param {{ priority?: 'high'|'normal', force?: boolean }} [opts] force: ignore settings.feedback.voice
 * @returns {boolean} queued
 */
export function say(text, { priority = 'normal', force = false } = {}) {
  const s = typeof text === 'string' ? text.trim() : '';
  if (!s || pageHidden() || !gate('voice', force)) return false;
  initOnce();
  const q = speechQueue();
  return q ? q.push(s, priority) : false;
}

/** Stop speaking and drop queued speech (page hidden, voice switched off). */
export function hush() {
  try { queue?.clear(); } catch { /* nothing to stop */ }
}

/**
 * Play a CueEngine cue (CONTRACT_CHANGES §5.3): sound / haptic / speech per settings.feedback, nothing while the
 * page is hidden. Toasts and #sr-live announcements stay with the caller. `settings` defaults to configure()'s.
 * @param {object} cue
 * @param {object} [settings]
 * @returns {{ sound: string|null, haptic: number|number[]|null, speech: object|null }} what was routed
 */
export function handleCue(cue, settings) {
  let s = settings ?? null;
  if (!s && getSettings) {
    try { s = getSettings(); } catch { s = null; }
  }
  const plan = cueActions(cue, s, { hidden: pageHidden() });
  if (plan.sound) play(plan.sound, { force: true });
  if (plan.haptic !== null) (TAP_CUES.has(cue.kind) ? tapBuzz : vibrate)(plan.haptic, { force: true });
  if (plan.speech) speakCue(plan.speech);
  return plan;
}

function speakCue({ key, params, priority }) {
  try {
    const text = speechText(key, params);
    if (typeof text === 'string' && text && text !== key) say(text, { priority, force: true });
  } catch (err) {
    console.error('[feedback] cue speech failed', err);
  }
}

function speechQueue() {
  if (queue) return queue;
  const synth = globalThis.speechSynthesis;
  if (!synth || typeof globalThis.SpeechSynthesisUtterance !== 'function') return null;
  queue = new SpeechQueue({ engine: speechEngine(synth) });
  return queue;
}

/** speechSynthesis adapter: keeps utterances referenced, a watchdog for lost 'end' events, cancel-then-speak gap. */
function speechEngine(synth) {
  const alive = new Set();
  let cancelledAt = 0;
  return {
    speak(text, done) {
      const u = new globalThis.SpeechSynthesisUtterance(text);
      let finished = false;
      let watchdog = 0;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(watchdog);
        alive.delete(u);
        done();
      };
      u.lang = speechLang();
      u.rate = 1;
      const v = currentVoice(synth);
      if (v) u.voice = v;
      u.onend = finish;
      u.onerror = finish;
      alive.add(u);
      watchdog = setTimeout(finish, Math.min(30000, 2500 + text.length * 110));
      const go = () => {
        if (finished) return;
        try { synth.speak(u); } catch { finish(); }
      };
      const wait = 120 - (Date.now() - cancelledAt);   // Chrome may drop a speak() right after cancel()
      if (wait > 0) setTimeout(go, wait);
      else go();
    },
    cancel() {
      cancelledAt = Date.now();
      synth.cancel();
    },
  };
}

function speechLang() {
  const langs = globalThis.navigator?.languages ?? [];
  return Array.from(langs).find((l) => normLang(l).startsWith(LANG)) ?? DATE_LOCALE;
}

function currentVoice(synth) {
  if (!voice.listening && typeof synth.addEventListener === 'function') {
    voice.listening = true;
    synth.addEventListener('voiceschanged', () => { voice.chosen = undefined; });
  }
  if (voice.chosen === undefined) {
    let list = [];
    try { list = synth.getVoices() ?? []; } catch { /* no voices */ }
    if (!list.length) return null;   // not loaded yet: ask again next time
    voice.chosen = pickVoice(list, langPrefs(globalThis.navigator?.languages, LANG), LANG);
  }
  return voice.chosen;
}
