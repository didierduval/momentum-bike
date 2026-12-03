// Scenic video rides (1.5, UX_SPEC §7.34, ARCHITECTURE §10 D30): the pure parts — reading a pasted YouTube link, the
// recent-videos list, the video speed in the rider's units, the playback rate (ride speed ÷ video speed, snapped to
// the player's rates, changed at most every 2 s), the play / pause decision, the Video page's status line, tiles and
// error messages. No DOM, no clock, no network: js/ui/scenic-player.js talks to YouTube, js/ui/scenic.js builds the
// sheet and the page and feeds ScenicController every render of the live view (tests/scenic.test.mjs).

import { KM_PER_MI, MINUS, isNum } from '../core/format.js';
import { SCENIC_LIMITS, isVideoId } from '../core/settings.js';

/** Thresholds and timings of the Video page (UX §7.34; pedalling as in §7.1). */
export const SCENIC_RULES = Object.freeze({
  rateEveryMs: 2000,    // the playback rate changes at most every 2 s
  rateSlack: 0.03,      // a new rate must be nearer than the current one by this much (no flapping at a midpoint)
  speedSec: 3,          // the ride speed is averaged over the last 3 s
  commandEveryMs: 2000, // a play / pause the player did not follow is sent again after 2 s
  pedalRpm: 10,         // pedalling (UX §7.1) …
  stopRpm: 5,           // … and stopped; in between the last state holds
  pedalW: 10,           // bikes without cadence: power
  stopW: 5,
  duckVolume: 30,       // the video's own sound while a voice cue speaks (%)
  fullVolume: 100,
  // 2.10.0 video speed by hand: the rates − / + step through (those the player offers), half to double speed
  handMin: 0.5,
  handMax: 2,
  handRates: Object.freeze([0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]),   // when the player has not said its own yet
});

/** YouTube player states (YT.PlayerState). */
export const YT_STATE = Object.freeze({ unstarted: -1, ended: 0, playing: 1, paused: 2, buffering: 3, cued: 5 });

const MOVING = new Set([YT_STATE.playing, YT_STATE.buffering]);
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com',
  'www.youtube-nocookie.com', 'youtu.be', 'www.youtu.be']);
const ID_PATHS = new Set(['shorts', 'embed', 'live', 'v', 'e', 'watch']);
const LINKISH = /(?:^|[/.@])(?:youtube(?:-nocookie)?\.com|youtu\.be)(?:[/:?#]|$)/i;
// a link copied out of a sentence: brackets and quotes around it, a full stop or comma after it (never in an id)
const LEADING = /^[(<[{"'«“‘]+/;
const TRAILING = /[)>\]}"'»”’.,;:!?…]+$/;
const METRIC_REF = Object.freeze({ min: 15, max: 35, step: 1 });
const IMPERIAL_REF = Object.freeze({ min: 10, max: 21, step: 1 });   // whole mph inside 15–35 km/h

// ---- the pasted link --------------------------------------------------------------------------------------------

/**
 * The video id of a pasted YouTube link (UX §7.34): youtube.com / www. / m. / music. watch?v=…, youtu.be/…,
 * shorts/…, embed/…, live/…, v/… and youtube-nocookie.com/embed/…, with or without https://, other parameters
 * (t=, si=, list=, feature=) ignored; in a longer shared text the first word that is a YouTube address, without the
 * brackets, quotes or full stop around it. Anything else is an error: 'empty' (nothing pasted), 'notYoutube' (not a
 * YouTube address), 'noVideo' (a YouTube address that is not one video: a channel, a playlist — also a playlist's
 * embed/videoseries link —, a search, a broken id).
 * @param {unknown} text
 * @returns {{ id: string } | { error: 'empty'|'notYoutube'|'noVideo' }}
 */
export function parseVideoLink(text) {
  const s = typeof text === 'string' ? text.trim() : '';
  if (!s) return { error: 'empty' };
  const token = s.split(/\s+/).map((w) => w.replace(LEADING, '').replace(TRAILING, ''))
    .find((w) => LINKISH.test(w)) ?? s;
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(token) ? token : `https://${token}`);
  } catch {
    return { error: 'notYoutube' };
  }
  const host = url.hostname.toLowerCase();
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !HOSTS.has(host)) return { error: 'notYoutube' };
  const parts = url.pathname.split('/').filter(Boolean);
  let id = null;
  if (host.endsWith('youtu.be')) id = parts[0] ?? null;
  else if (parts[0] === 'watch') id = url.searchParams.get('v') ?? parts[1] ?? null;
  else if (ID_PATHS.has(parts[0])) id = parts[1] ?? null;
  // 'videoseries' has the shape of an id, but embed/videoseries?list=… is a playlist
  return isVideoId(id) && id !== 'videoseries' ? { id } : { error: 'noVideo' };
}

// ---- the recent videos (settings.scenic.recent, newest first) ------------------------------------------------

/**
 * The recent list with `video` first: an entry already there moves to the front and keeps a title it had; at most
 * five (the oldest drops off).
 * @param {{ id: string, title?: string|null }[]|null} recent
 * @param {{ id: string, title?: string|null }} video
 * @returns {{ id: string, title: string|null }[]}
 */
export function withVideo(recent, video) {
  const list = Array.isArray(recent) ? recent : [];
  if (!isVideoId(video?.id)) return list.slice(0, SCENIC_LIMITS.recent);
  const old = list.find((e) => e?.id === video.id);
  const entry = { id: video.id, title: video.title ?? old?.title ?? null };
  return [entry, ...list.filter((e) => e?.id !== video.id)].slice(0, SCENIC_LIMITS.recent);
}

/**
 * The recent list without one video ("Remove").
 * @param {{ id: string }[]|null} recent
 * @param {string} id
 */
export function withoutVideo(recent, id) {
  return (Array.isArray(recent) ? recent : []).filter((e) => e?.id !== id);
}

/**
 * The recent list with the title the player reported for a video, or null when nothing changes (no save needed):
 * the video is not in the list, the title is empty, or it is the one stored.
 * @param {{ id: string, title: string|null }[]|null} recent
 * @param {string} id
 * @param {unknown} title
 * @returns {{ id: string, title: string|null }[] | null}
 */
export function withTitle(recent, id, title) {
  const list = Array.isArray(recent) ? recent : [];
  const clean = typeof title === 'string'
    ? Array.from(title.trim()).slice(0, SCENIC_LIMITS.titleLength).join('').trim() : '';
  const at = list.findIndex((e) => e?.id === id);
  if (!clean || at < 0 || list[at].title === clean) return null;
  return list.map((e, i) => (i === at ? { ...e, title: clean } : e));
}

/**
 * What the video sheet lists: the chosen video first (also when it is missing from the recent list), then the other
 * recent videos, each with `current` set for the chosen one.
 * @param {{ videoId?: string|null, recent?: { id: string, title: string|null }[] }|null} scenic settings.scenic
 * @returns {{ id: string, title: string|null, current: boolean }[]}
 */
export function videoListing(scenic) {
  const current = isVideoId(scenic?.videoId) ? scenic.videoId : null;
  const recent = Array.isArray(scenic?.recent) ? scenic.recent : [];
  const list = current ? withVideo(recent, { id: current }) : recent;
  return list.filter((e) => isVideoId(e?.id))
    .map((e) => ({ id: e.id, title: e.title ?? null, current: e.id === current }));
}

/**
 * Whether the ride now starting (or running) has a video: settings.scenic.videoId is a video id.
 * @param {object|null} settings
 */
export function videoWanted(settings) {
  return isVideoId(settings?.scenic?.videoId);
}

// ---- the video speed (settings.scenic.refKmh) in the rider's units --------------------------------------------

/**
 * The video-speed stepper of the rider's units: whole km/h 15–35, or whole mph 10–21 (inside the same range).
 * @param {'metric'|'imperial'} [units]
 * @returns {{ min: number, max: number, step: number, unit: 'km/h'|'mph' }}
 */
export function refRange(units = 'metric') {
  return units === 'imperial' ? { ...IMPERIAL_REF, unit: 'mph' } : { ...METRIC_REF, unit: 'km/h' };
}

/**
 * The stored km/h as the stepper shows it: whole km/h, or whole mph (25 km/h → 16 mph), inside refRange().
 * @param {number|null} refKmh
 * @param {'metric'|'imperial'} [units]
 * @returns {number}
 */
export function refShown(refKmh, units = 'metric') {
  const r = refRange(units);
  const kmh = isNum(refKmh) ? refKmh : 25;
  const v = Math.round(units === 'imperial' ? kmh / KM_PER_MI : kmh);
  return Math.min(r.max, Math.max(r.min, v));
}

/**
 * The km/h to store for a stepper value (16 mph → 25.75 km/h, to the metre per hour), inside 15–35.
 * @param {number} shown
 * @param {'metric'|'imperial'} [units]
 * @returns {number}
 */
export function refStored(shown, units = 'metric') {
  const r = refRange(units);
  const v = Math.min(r.max, Math.max(r.min, Math.round(isNum(shown) ? shown : r.min)));
  const kmh = units === 'imperial' ? v * KM_PER_MI : v;
  const lim = SCENIC_LIMITS.refKmh;
  return Math.round(Math.min(lim.max, Math.max(lim.min, kmh)) * 1000) / 1000;
}

// ---- the playback rate ------------------------------------------------------------------------------------------

/**
 * Ride speed ÷ video speed (UX §7.34): 25 km/h on a 25 km/h video plays at 1, 12.5 km/h at 0.5. Null without a
 * speed (the rate then stays 1).
 * @param {number|null} speedKmh
 * @param {number|null} refKmh
 * @returns {number|null}
 */
export function rateFor(speedKmh, refKmh) {
  if (!isNum(speedKmh) || !isNum(refKmh) || refKmh <= 0) return null;
  return Math.max(0, speedKmh) / refKmh;
}

/**
 * The player rate nearest to `ratio` among the rates it offers (YT getAvailablePlaybackRates(), typically
 * 0.25–2 in steps of 0.25), so below the slowest and above the fastest the ends hold; an exact midpoint takes the
 * lower one. With `current` (a rate it offers), that rate stays unless the nearest one is nearer by more than `slack`
 * — so a speed that hovers at a midpoint never flaps. No ratio → 1 (or the rate nearest to 1). No rates → 1.
 * @param {number|null} ratio
 * @param {number[]|null} rates
 * @param {number|null} [current]
 * @param {number} [slack]
 * @returns {number}
 */
export function snapRate(ratio, rates, current = null, slack = SCENIC_RULES.rateSlack) {
  const list = (Array.isArray(rates) ? rates : []).filter((r) => isNum(r) && r > 0).sort((a, b) => a - b);
  if (!list.length) return 1;
  const want = isNum(ratio) ? ratio : 1;
  let best = list[0];
  for (const r of list) if (Math.abs(r - want) < Math.abs(best - want) - 1e-9) best = r;
  if (isNum(current) && list.includes(current) && best !== current
    && Math.abs(want - current) - Math.abs(want - best) <= slack) return current;
  return best;
}

/**
 * A rate as the status line prints it: up to two decimals, no trailing zeros ("1.25", "0.5", "2").
 * @param {number} rate
 * @returns {string}
 */
export function fmtRate(rate) {
  return isNum(rate) ? String(Math.round(rate * 100) / 100) : '1';
}

/**
 * Changes the player's rate at most every 2 s (UX §7.34): `next()` gives the rate to set now, or null. It also sets
 * the target again (at the same pace) when the player reports another rate (an ad, or a rate it did not take).
 */
export class RateGovernor {
  /** @param {{ everyMs?: number, slack?: number }} [opts] */
  constructor({ everyMs = SCENIC_RULES.rateEveryMs, slack = SCENIC_RULES.rateSlack } = {}) {
    this.everyMs = everyMs;
    this.slack = slack;
    this.reset();
  }

  /** Forget the last rate (a new video). */
  reset() {
    this.rate = null;
    this.at = -Infinity;
  }

  /**
   * @param {number} now epoch ms
   * @param {number|null} ratio rateFor()
   * @param {number[]|null} rates the player's rates
   * @param {number|null} [playerRate] getPlaybackRate()
   * @returns {number|null} the rate to set now
   */
  next(now, ratio, rates, playerRate = null) {
    if (now - this.at < this.everyMs) return null;
    const target = snapRate(ratio, rates, this.rate, this.slack);
    const playerOk = !isNum(playerRate) || Math.abs(playerRate - target) < 1e-6;
    if (target === this.rate && playerOk) return null;
    this.rate = target;
    this.at = now;
    return target;
  }
}

// ---- 2.10.0 video speed by hand ----------------------------------------------------------------------------------

/**
 * The rate one − / + tap gives (UX 2.10.0 "video speed by hand"): the next slower or faster rate the player offers,
 * kept to half … double speed. From the automatic speed the first tap starts at the rate playing now. Null when there
 * is no slower / faster one.
 * @param {number|null} current the rate playing now (or set by hand)
 * @param {-1|1} dir
 * @param {number[]|null} [rates] the player's rates (getAvailablePlaybackRates())
 * @returns {number|null}
 */
export function handRateStep(current, dir, rates = null) {
  const R = SCENIC_RULES;
  const own = (Array.isArray(rates) ? rates : []).filter((r) => isNum(r) && r >= R.handMin - 1e-6 && r <= R.handMax + 1e-6);
  const list = (own.length > 1 ? own : [...R.handRates]).sort((a, b) => a - b);
  const at = snapRate(isNum(current) ? current : 1, list);
  const i = list.indexOf(at) + (dir < 0 ? -1 : 1);
  return i >= 0 && i < list.length ? list[i] : null;
}

/**
 * A rate set by hand as the Video page shows it: "−25 %" · "Normal" (1×) · "+50 %" (the change from normal speed).
 * @param {number|null} rate
 * @returns {{ key: string, params: object }}
 */
export function handRateCopy(rate) {
  const pct = isNum(rate) ? Math.round((rate - 1) * 100) : 0;
  if (pct === 0) return { key: 'video.hand.normal', params: {} };
  return { key: 'video.hand.pct', params: { pct: `${pct > 0 ? '+' : MINUS}${Math.abs(pct)}` } };
}

// ---- play or pause ------------------------------------------------------------------------------------------------

/**
 * Pedalling (UX §7.1): cadence ≥ 10 rpm, stopped < 5 rpm (bikes without cadence: power ≥ 10 W / ≤ 5 W); in between
 * the previous answer holds, so a slow stroke never toggles the video.
 * @param {{ cadence?: number|null, power?: number|null }} reading LiveStats values (stale ones are 0)
 * @param {boolean} [was]
 * @returns {boolean}
 */
export function pedalling({ cadence = null, power = null } = {}, was = false) {
  const R = SCENIC_RULES;
  if (isNum(cadence)) return cadence >= R.pedalRpm ? true : cadence < R.stopRpm ? false : was;
  if (isNum(power)) return power >= R.pedalW ? true : power <= R.stopW ? false : was;
  return false;
}

/**
 * Whether the video should play (UX §7.34): while you pedal during the ride — also during an automatic pause, which
 * pedalling ends anyway (so the video starts at once, not 2 s later) — never while the ride is paused by a tap
 * (Resume first), finished, or the page is hidden.
 * @param {{ state: string, pauseReason?: string|null, pedalling?: boolean, hidden?: boolean }} s
 * @returns {boolean}
 */
export function shouldPlay({ state, pauseReason = null, pedalling: ped = false, hidden = false }) {
  if (hidden || !ped) return false;
  if (state === 'riding') return true;
  return state === 'paused' && pauseReason !== 'manual';
}

/**
 * The video's own volume (%): turned down to 30 while a voice cue speaks, so the cues stay easy to hear; 100
 * otherwise. Muted videos are left alone (null).
 * @param {{ muted: boolean, speaking: boolean }} s
 * @returns {number|null}
 */
export function videoVolume({ muted, speaking }) {
  if (muted) return null;
  return speaking ? SCENIC_RULES.duckVolume : SCENIC_RULES.fullVolume;
}

/**
 * The status line under the video: a strings key and its params, or null (an error: the screen says it). `small`:
 * the window has no room for YouTube's 200 × 200 px player, so the page hides it — that comes first.
 * @param {{ ready: boolean, error?: string|null, ended?: boolean, state: string, pauseReason?: string|null,
 *   play: boolean, rate?: number|null, single?: boolean, small?: boolean }} s single: the video plays at one speed only
 * @returns {{ key: string, params: object } | null}
 */
export function statusOf({ ready, error = null, ended = false, state, pauseReason = null, play, rate = null,
  single = false, small = false, hand = false }) {
  if (small) return { key: 'video.small', params: {} };
  if (error) return null;
  if (!ready) return { key: 'video.loading', params: {} };
  if (ended) return { key: 'video.ended', params: {} };
  if (state === 'paused' && pauseReason === 'manual') return { key: 'video.paused', params: {} };
  if (!play) return { key: 'video.pedal', params: {} };
  if (single) return { key: 'video.single', params: {} };
  // 2.10.0: a speed set by hand says so ("Playing at 1.25× — set by you")
  if (hand) return { key: 'video.hand.playing', params: { rate: fmtRate(isNum(rate) ? rate : 1) } };
  if (!isNum(rate) || Math.abs(rate - 1) < 1e-6) return { key: 'video.playing', params: {} };
  return { key: 'video.playingRate', params: { rate: fmtRate(rate) } };
}

/**
 * The Video page's controller (UX §7.34), fed at every render of the live view: it decides play or pause, the rate
 * (at most every 2 s) and the volume, and says what the status line shows. step() returns the commands for this
 * moment; the page sends them to the player and reports what the player says next time.
 */
export class ScenicController {
  constructor(rules = SCENIC_RULES) {
    this.rules = rules;
    this.governor = new RateGovernor({ everyMs: rules.rateEveryMs, slack: rules.rateSlack });
    this.reset();
  }

  /** A new video (or the same one again after an error or its end). */
  reset() {
    this.ped = false;
    this.speeds = [];
    this.command = { kind: null, at: -Infinity };
    this.volume = null;
    this.governor.reset();
  }

  /**
   * @param {{ now: number, state: string, pauseReason?: string|null, cadence?: number|null, power?: number|null,
   *   speedKmh?: number|null, refKmh?: number|null, handRate?: number|null, hidden?: boolean, small?: boolean,
   *   muted?: boolean,
   *   speaking?: boolean, player: { ready: boolean, state?: number|null, rate?: number|null, rates?: number[]|null,
   *   error?: string|null, ended?: boolean } }} s hidden: the page is hidden; small: the window has no room for the
   *   player (the page hides it)
   * @returns {{ play: boolean, command: 'play'|'pause'|null, rate: number|null, volume: number|null,
   *   status: { key: string, params: object } | null }}
   */
  step(s) {
    const R = this.rules;
    const p = s.player ?? { ready: false };
    const hand = isNum(s.handRate) && s.handRate > 0;
    const was = this.ped;
    this.ped = pedalling({ cadence: s.cadence, power: s.power }, this.ped);
    // the speed of this stretch of pedalling only: a start (or a restart) uses its own speed, not the stop before it
    if (this.ped && !was) this.speeds = [];
    this.speeds = this.speeds.filter((x) => s.now - x.at < R.speedSec * 1000);
    if (this.ped && isNum(s.speedKmh)) this.speeds.push({ at: s.now, v: s.speedKmh });
    const play = shouldPlay({ state: s.state, pauseReason: s.pauseReason, pedalling: this.ped,
      hidden: s.hidden === true || s.small === true });
    const usable = p.ready === true && !p.error && !p.ended;
    let command = null;
    let rate = null;
    let volume = null;
    if (usable) {
      const moving = MOVING.has(p.state);
      const kind = play && !moving ? 'play' : !play && moving ? 'pause' : null;
      const again = kind !== null && (this.command.kind !== kind || s.now - this.command.at >= R.commandEveryMs);
      if (again) {
        command = kind;
        this.command = { kind, at: s.now };
      } else if (kind === null) {
        this.command = { kind: null, at: -Infinity };
      }
      if (play) {
        const speed = this.speeds.length ? this.speeds.reduce((a, x) => a + x.v, 0) / this.speeds.length : null;
        // 2.10.0: a rate set by hand replaces the ride speed's (a change applies at once: the page resets the governor)
        const ratio = hand ? s.handRate : rateFor(speed, s.refKmh);
        rate = this.governor.next(s.now, ratio, p.rates, p.rate);
      }
      const v = videoVolume({ muted: s.muted !== false, speaking: s.speaking === true });
      if (v !== null && v !== this.volume) volume = v;
      this.volume = v;
    }
    // a live stream, for one, offers a single rate: say so instead of "Playing at 1.25×"
    const single = Array.isArray(p.rates) && p.rates.filter((r) => isNum(r) && r > 0).length === 1;
    const status = statusOf({ ready: p.ready === true, error: p.error, ended: p.ended, state: s.state,
      pauseReason: s.pauseReason, play, rate: this.governor.rate ?? p.rate, single: p.ready === true && single,
      small: s.small === true, hand });
    return { play, command, rate, volume, status };
  }
}

// ---- the page -------------------------------------------------------------------------------------------------

/**
 * The Video page's tiles: the Main page's metrics in slot order (hero, b1, b2, s1, s2, s3), without the knob level
 * (its − / + stay on Main, the paused sheet and the home card) and without repeats, at most four. TEB6 automatic:
 * power, cadence, heart rate, distance.
 * @param {Record<string, string|null>|null} slots recorder.slots
 * @param {number} [max]
 * @returns {string[]}
 */
export function hudMetrics(slots, max = 4) {
  const out = [];
  for (const slot of ['hero', 'b1', 'b2', 's1', 's2', 's3']) {
    const m = slots?.[slot];
    if (typeof m === 'string' && m && m !== 'level' && !out.includes(m)) out.push(m);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * What a player or loading failure means for the rider (UX §7.34): 'offline' (no internet), 'failed' (the YouTube
 * script did not load), 'blocked' (errors 101 / 150: the owner allows no embedding), 'missing' (2, 100: no such
 * video, private or removed), 'broken' (5, 153 and anything else: the player itself).
 * @param {number|string|null} code a YT error number, or the loader's 'offline' / 'failed'
 * @returns {'offline'|'failed'|'blocked'|'missing'|'broken'}
 */
export function errorKind(code) {
  if (code === 'offline' || code === 'failed') return code;
  if (code === 101 || code === 150) return 'blocked';
  if (code === 2 || code === 100) return 'missing';
  return 'broken';
}

/**
 * The screen's message for an error kind: title and body keys, and its buttons — 'retry' (load again) and / or
 * 'choose' (open the video sheet). Offline has none: the page loads the video by itself once the phone is online.
 * @param {'offline'|'failed'|'blocked'|'missing'|'broken'|'ended'} kind
 * @returns {{ title: string, body: string, actions: ('retry'|'choose'|'again')[] }}
 */
export function messageFor(kind) {
  switch (kind) {
    case 'offline': return { title: 'video.offline.title', body: 'video.offline.body', actions: [] };
    case 'failed': return { title: 'video.failed.title', body: 'video.failed.body', actions: ['retry'] };
    case 'blocked': return { title: 'video.blocked.title', body: 'video.blocked.body', actions: ['choose'] };
    case 'missing': return { title: 'video.missing.title', body: 'video.missing.body', actions: ['choose'] };
    case 'ended': return { title: 'video.ended', body: null, actions: ['again', 'choose'] };
    default: return { title: 'video.broken.title', body: 'video.broken.body', actions: ['retry', 'choose'] };
  }
}
