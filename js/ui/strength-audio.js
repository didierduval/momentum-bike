// The player's sound and voice (2.0 H8; UX_SPEC §7.37, §9.24, PLAN §4.7): delivers the 'cue' events of a workout's
// StrengthCues (js/train/strength-cues.js) — which js/app.js already feeds with every engine event and the 250 ms
// stats — to the speakers: the tone through workout-audio.js's exported playTone (Sounds), the voice through
// feedback.say (Spoken updates) as the longest of a line's full, short and minimal forms that fits in its `fitSec` at
// 15 characters a second, the vibration through feedback.vibrate (Vibration), and the #sr-live line through
// dom.announce — only for set starts, switch sides, rests, paused / resumed / idle and done, never a countdown. A cue
// is dropped whole when the page is hidden at delivery; reps are never counted aloud. Node imports it (no DOM at
// import time); the pure helpers are tested in tests/strength-ui-logic.test.mjs.

import { isNum } from '../core/format.js';
import { speech } from './strings.js';
import { playTone } from './workout-audio.js';

/** How cues are delivered (PLAN §4.7, §4.11, UX §7.37). */
export const STRENGTH_AUDIO_RULES = Object.freeze({
  charsPerSec: 15,        // a voice line's length in speech: 15 characters a second
  // the cue kinds #sr-live announces: a set starts, switch sides, a rest starts, paused / resumed, the idle pause,
  // workout done — never 'count' (3-2-1), 'half' or 'ten'
  announced: Object.freeze(['start', 'switch', 'rest', 'paused', 'resumed', 'idle', 'done']),
  // spoken at normal priority (any newer line cuts them); every other line is high priority (never cut by another)
  periodic: Object.freeze(['half', 'ten']),
  // never spoken, whatever a cue carries: the 3-2-1 only beeps (reps are never counted aloud)
  silent: Object.freeze(['count']),
});

const A = STRENGTH_AUDIO_RULES;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// 3.15: StrengthCues' tapHaptic confirms the rider's tap (a manual pause, the resume): touch feedback, as every
// tap's (feedback.js tapBuzz)
const TAP_CUES = new Set(['paused', 'resumed']);

/**
 * A line as said and announced: the first letter of the line and of every sentence in it upper-cased — the spoken
 * names (`ex.<id>.voice`) are lower-case plurals, so "push-ups, 12 reps." starts "Push-ups"; text after a colon is
 * left alone ("Next: squats").
 * @param {string} text
 * @returns {string}
 */
export function sentenceCase(text) {
  if (typeof text !== 'string' || !text) return '';
  return text.replace(/(^|[.!?…]\s+)(\p{Ll})/gu, (m, before, letter) => before + letter.toUpperCase());
}

/** Characters as people count them (code points, so "é" is one). */
function length(text) {
  return Array.from(text).length;
}

/**
 * The spoken text of one form of a cue's line (strings.speech, sentence case), or ''.
 * @param {string} key @param {object} [params] @param {{ units?: 'metric'|'imperial' }} [opts]
 * @returns {string}
 */
export function spokenLine(key, params = {}, { units = 'metric' } = {}) {
  if (typeof key !== 'string' || !key) return '';
  const text = speech(key, { units, ...(isObj(params) ? params : {}) });
  return text && text !== key ? sentenceCase(text) : '';
}

/**
 * The longest form of a voice cue that fits in `sec` seconds of speech (15 characters a second, PLAN §4.11): its full
 * line, else `.short`, else `.min`; '' when none fits (the tone and vibration still play). `sec` defaults to the cue's
 * own `say.fitSec`; null means no limit (a set's start line).
 * @param {{ say?: { key: string, params?: object, short?: string, min?: string, fitSec?: number|null }|null }} cue
 * @param {number|null} [sec]
 * @param {{ units?: 'metric'|'imperial' }} [opts]
 * @returns {string}
 */
export function fitVoiceLine(cue, sec = cue?.say?.fitSec ?? null, { units = 'metric' } = {}) {
  const say = isObj(cue?.say) ? cue.say : null;
  if (!say || typeof say.key !== 'string') return '';
  const limit = isNum(sec) ? Math.max(0, sec) * A.charsPerSec : Infinity;
  for (const key of [say.key, say.short, say.min]) {
    const text = spokenLine(key, say.params, { units });
    if (text && length(text) <= limit) return text;
  }
  return '';
}

/**
 * What #sr-live says for a cue: the full line of a set start, a switch, a rest, paused / resumed / idle or done (the
 * same words as the voice, never fitted, whether the voice is on or off); '' for anything else — a countdown never.
 * @param {object} cue StrengthCue
 * @param {{ units?: 'metric'|'imperial' }} [opts]
 * @returns {string}
 */
export function announceText(cue, { units = 'metric' } = {}) {
  if (!isObj(cue) || !A.announced.includes(cue.kind) || !isObj(cue.announce)) return '';
  return spokenLine(cue.announce.key, cue.announce.params, { units });
}

/**
 * What one cue does, as data (pure; startStrengthFeedback() carries it out): the tone (Sounds on), the spoken line and
 * its priority, the vibration pattern, the #sr-live line. Everything is null on a hidden page.
 * @param {object|null} cue StrengthCue
 * @param {{ settings?: object|null, hidden?: boolean }} [env] settings: the app's settings (units, feedback.sounds)
 * @returns {{ tone: string|null, say: { text: string, priority: 'high'|'normal' }|null, haptic: number[]|null,
 *   announce: string|null }}
 */
export function cuePlan(cue, { settings = null, hidden = false } = {}) {
  const none = { tone: null, say: null, haptic: null, announce: null };
  if (!isObj(cue) || hidden === true) return none;
  const units = settings?.units === 'imperial' ? 'imperial' : 'metric';
  const tone = typeof cue.tone === 'string' && cue.tone && settings?.feedback?.sounds !== false ? cue.tone : null;
  const text = A.silent.includes(cue.kind) ? '' : fitVoiceLine(cue, cue.say?.fitSec ?? null, { units });
  const haptic = Array.isArray(cue.haptic) && cue.haptic.length ? [...cue.haptic] : null;
  const announce = announceText(cue, { units }) || null;
  return {
    tone,
    say: text ? { text, priority: A.periodic.includes(cue.kind) ? 'normal' : 'high' } : null,
    haptic,
    announce,
  };
}

/**
 * Wire a workout's cues to the speakers (js/app.js, once): every 'cue' event of `cues` is delivered — never fed again
 * (app.js feeds the cues every engine event and tick). A cue is dropped when the page is hidden at delivery
 * (`document.hidden`) or the engine is away (setHidden(true) delivers the events of the last visible second after the
 * flag flips). Voice and vibration also follow Spoken updates and Vibration inside js/ui/feedback.js (configure()).
 * @param {{ engine: object, cues: object, ctx: object, tone?: (kind: string) => boolean, doc?: object|null }} deps
 *   engine: ctx.strength; cues: its StrengthCues; ctx: settings, feedback (say, vibrate, tapBuzz), dom (announce);
 *   tone and doc are for tests (defaults: workout-audio.js playTone, the page's document)
 * @returns {() => void} stop
 */
export function startStrengthFeedback({ engine, cues, ctx, tone = playTone, doc = globalThis.document }) {
  if (typeof cues?.on !== 'function') return () => {};
  const hidden = () => doc?.hidden === true || doc?.visibilityState === 'hidden' || engine?.hidden === true;
  const safe = (fn, label) => {
    try { fn(); } catch (err) { console.error(`[strength] ${label} failed`, err); }
  };
  const off = cues.on('cue', (cue) => {
    const plan = cuePlan(cue, { settings: ctx?.settings ?? null, hidden: hidden() });
    if (plan.tone) safe(() => tone(plan.tone), 'tone');
    if (plan.say) safe(() => ctx?.feedback?.say?.(plan.say.text, { priority: plan.say.priority }), 'voice');
    if (plan.haptic) {
      const buzz = TAP_CUES.has(cue.kind) ? ctx?.feedback?.tapBuzz : ctx?.feedback?.vibrate;
      safe(() => buzz?.(plan.haptic), 'vibration');
    }
    if (plan.announce) safe(() => ctx?.dom?.announce?.(plan.announce), 'announcement');
  });
  return () => {
    if (typeof off === 'function') off();
  };
}
