// YouTube player of scenic video rides (1.5, UX_SPEC §7.34, ARCHITECTURE §10 D30): loads the YouTube IFrame Player
// API (https://www.youtube.com/iframe_api) only when a ride has a video — once per page, again after a failure — and
// wraps YT.Player, served from https://www.youtube-nocookie.com (privacy-enhanced mode), in the few calls the Video
// page needs: play, pause, rate, mute, volume, cue another video. Nothing else is sent to YouTube (no title look-up,
// no thumbnails). Browser module that does nothing at import time; window, document and YT are injectable for tests.

/** The IFrame Player API script and the player's host (UX §7.34). */
export const YT_API_URL = 'https://www.youtube.com/iframe_api';
export const YT_HOST = 'https://www.youtube-nocookie.com';
/** How long the API may take to say it is ready before the Video page gives up ("YouTube didn't load"). */
export const API_TIMEOUT_MS = 15000;
/** How long the player itself (its iframe) may take to be ready once the API is there: the network can fail between
 * the two, and a player that never answers would leave "Loading the video…" for the whole ride. */
export const PLAYER_TIMEOUT_MS = 30000;

let loading = null;   // the load in progress, or done (a failed one is forgotten, so the next call tries again)

/** A loading failure with a code the page turns into a message: 'offline' | 'failed'. */
function loadError(code) {
  return Object.assign(new Error(`YouTube player API: ${code}`), { code });
}

/**
 * Load the IFrame Player API once: resolves with `YT` when its onYouTubeIframeAPIReady callback runs (an existing
 * callback is still called), at once when `YT.Player` is already there; rejects with code 'offline' (no network now,
 * or the script failed while offline) or 'failed' (the script failed, or nothing happened for 15 s).
 * @param {{ win?: object, doc?: object, timeoutMs?: number }} [opts]
 * @returns {Promise<object>} YT
 */
export function loadYouTubeApi({ win = globalThis, doc = globalThis.document, timeoutMs = API_TIMEOUT_MS } = {}) {
  if (win?.YT?.Player) return Promise.resolve(win.YT);
  if (loading) return loading;
  if (win?.navigator?.onLine === false) return Promise.reject(loadError('offline'));
  if (typeof doc?.createElement !== 'function') return Promise.reject(loadError('failed'));
  const offlineOr = (code) => loadError(win.navigator?.onLine === false ? 'offline' : code);
  const attempt = new Promise((resolve, reject) => {
    let settled = false;
    const script = doc.createElement('script');
    const prev = win.onYouTubeIframeAPIReady;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!err && win.YT?.Player) {
        resolve(win.YT);
        return;
      }
      if (loading === attempt) loading = null;
      try { script.remove?.(); } catch { /* already gone */ }
      reject(err ?? offlineOr('failed'));
    };
    const timer = setTimeout(() => finish(offlineOr('failed')), timeoutMs);
    win.onYouTubeIframeAPIReady = () => {
      try { if (typeof prev === 'function') prev(); } catch { /* another page part's callback */ }
      finish(null);
    };
    script.id = 'yt-iframe-api';   // an id, so index.html's boot watchdog never takes its failure for the app's
    script.async = true;
    script.src = YT_API_URL;
    script.onerror = () => finish(offlineOr('failed'));
    (doc.head ?? doc.documentElement ?? doc.body).appendChild(script);
  });
  loading = attempt;
  return attempt;
}

/**
 * The player's options: no YouTube controls or keyboard (the pedals drive it), inline, muted unless asked otherwise,
 * no annotations, related videos from the same channel only, from `start` seconds (a remount mid-ride).
 * @param {{ videoId: string, start?: number, muted?: boolean, origin?: string|null }} o
 * @returns {object} YT.Player options without events
 */
export function playerOptions({ videoId, start = 0, muted = true, origin = null }) {
  const playerVars = { autoplay: 0, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, playsinline: 1, rel: 0,
    mute: muted ? 1 : 0 };
  if (Number.isFinite(start) && start >= 1) playerVars.start = Math.floor(start);
  if (typeof origin === 'string' && /^https?:\/\//.test(origin)) playerVars.origin = origin;
  return { host: YT_HOST, videoId, width: '100%', height: '100%', playerVars };
}

/**
 * Create a YouTube player in `host` (an element the API replaces with its iframe) and wrap it. Calls before the
 * player is ready, after destroy() or that throw do nothing and return null.
 * @param {Element} host
 * @param {{ YT: object, videoId: string, start?: number, muted?: boolean, origin?: string|null,
 *   onReady?: () => void, onState?: (state: number) => void, onError?: (code: number) => void }} opts
 * @returns {{ readonly ready: boolean, play(): void, pause(): void, setRate(r: number): void,
 *   setVolume(v: number): void, mute(): void, unmute(): void, cue(id: string, start?: number): void,
 *   seek(sec: number): void, state(): number|null, rate(): number|null, rates(): number[]|null, time(): number,
 *   title(id?: string): string|null, iframe(): Element|null, destroy(): void }} title(id): null while the player
 *   still describes another video (right after cue())
 */
export function createPlayer(host, { YT, videoId, start = 0, muted = true, origin = null, onReady, onState,
  onError } = {}) {
  let ready = false;
  let dead = false;
  let player = null;
  const call = (name, ...args) => {
    if (!ready || dead || typeof player?.[name] !== 'function') return null;
    try {
      return player[name](...args) ?? null;
    } catch (err) {
      console.warn(`[scenic] ${name} failed`, err);
      return null;
    }
  };
  const safely = (fn, ...args) => {
    if (dead || typeof fn !== 'function') return;
    try { fn(...args); } catch (err) { console.error('[scenic] player callback failed', err); }
  };
  player = new YT.Player(host, {
    ...playerOptions({ videoId, start, muted, origin }),
    events: {
      onReady: () => {
        if (dead) return;
        ready = true;
        if (muted) call('mute');
        safely(onReady);
      },
      onStateChange: (e) => safely(onState, e?.data),
      onError: (e) => safely(onError, e?.data),
    },
  });
  return {
    get ready() { return ready && !dead; },
    play: () => { call('playVideo'); },
    pause: () => { call('pauseVideo'); },
    setRate: (rate) => { call('setPlaybackRate', rate); },
    setVolume: (v) => { call('setVolume', v); },
    mute: () => { call('mute'); },
    unmute: () => { call('unMute'); },
    cue: (id, at = 0) => { call('cueVideoById', { videoId: id, startSeconds: Math.max(0, Math.floor(at) || 0) }); },
    seek: (sec) => { call('seekTo', sec, true); },
    state: () => call('getPlayerState'),
    rate: () => call('getPlaybackRate'),
    rates: () => {
      const list = call('getAvailablePlaybackRates');
      return Array.isArray(list) ? list : null;
    },
    time: () => {
      const t = call('getCurrentTime');
      return Number.isFinite(t) ? t : 0;
    },
    title: (id = null) => {
      const data = call('getVideoData');   // not in the documented API, but every player has it: guarded
      if (typeof data?.title !== 'string' || !data.title.trim()) return null;
      // the player's video data follows a cue() a moment later: never file the previous video's title under `id`
      const other = typeof data.video_id === 'string' && data.video_id !== '' && data.video_id !== id;
      return typeof id === 'string' && other ? null : data.title;
    },
    iframe: () => call('getIframe'),
    destroy() {
      if (dead) return;
      dead = true;
      try { player?.destroy?.(); } catch { /* the iframe is gone with the page */ }
      player = null;
    },
  };
}
