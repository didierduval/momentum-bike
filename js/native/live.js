// 3.9.0 The Android app's live notification (ARCHITECTURE §11.5), web half. While a ride, an outdoor walk, run or ride,
// a workout or a session is live, the app runs a foreground service: Momentum keeps running with the screen off or in
// the background (Android freezes a background app otherwise). Its notification says what liveNotice() makes of the
// page's numbers: the activity and the time its own screen shows, the live values, Pause or Resume, and End. A bike
// ride and an outdoor activity also keep the page "shown" for the WebView (keepShown), so their clocks, a workout's
// steps, the bike's resistance and the voice keep their pace with the screen off; a strength workout stays under the
// away rule (D35: no new work step starts by itself while the page is away). The buttons come back as `live.action`:
// Pause and Resume act at once; End pauses and opens the activity's own screen, where Finish is. In a browser, or in an
// app from before 3.9.0 (no 'live' among hello's features), nothing happens.

import { distance, fmtDuration, fmtInt, isNum } from '../core/format.js';

/** How often the notification follows the page's numbers while something is live. */
export const LIVE_TICK_MS = 1000;

const KINDS = Object.freeze(['ride', 'outdoor', 'strength', 'session', 'machine']);   // stage 5 'machine' (D55)
const ACTIONS = Object.freeze(['pause', 'resume', 'end']);

/**
 * @typedef {object} LiveNow what is live now (js/app.js liveNow()); numbers may be null
 * @property {'ride'|'outdoor'|'strength'|'session'|'machine'} kind
 * @property {boolean} paused
 * @property {boolean} [pausable] false: no Pause button (a session between its parts)
 * @property {string|null} [name] a workout's or a session's name; an outdoor activity's sport word
 * @property {number|null} [timeSec] the clock the activity's own screen shows
 * @property {number|null} [power] W
 * @property {number|null} [hr] bpm
 * @property {number|null} [cadence] rpm (bike rides)
 * @property {number|null} [distanceM]
 * @property {'metric'|'imperial'} [units]
 * @property {boolean} [bluetooth] the bike or the strap is in use
 * @property {boolean} [gps] an outdoor activity
 */

/**
 * The notification for what is live, in the rider's language; null when nothing is.
 * @param {LiveNow|null} now
 * @param {(key: string, params?: object) => string} t
 * @returns {{ title: string, text: string, paused: boolean, pausable: boolean, pause: string, resume: string,
 *   end: string, keepShown: boolean, bluetooth: boolean, gps: boolean }|null}
 */
export function liveNotice(now, t) {
  if (!now || typeof now !== 'object' || !KINDS.includes(now.kind)) return null;
  const kind = now.kind;
  const named = typeof now.name === 'string' ? now.name.trim() : '';
  const what = named || t(`live.${kind}`);
  const paused = now.paused === true;
  const time = isNum(now.timeSec) && now.timeSec >= 0 ? fmtDuration(now.timeSec) : '';
  const title = time ? t(paused ? 'live.titlePaused' : 'live.title', { what, time }) : what;
  const values = [];
  if (isNum(now.power) && (kind === 'ride' || (kind === 'machine' && now.power > 0))) values.push(`${fmtInt(now.power)} ${t('unit.w')}`);
  if (isNum(now.hr) && now.hr > 0) values.push(`${fmtInt(now.hr)} ${t('unit.bpm')}`);
  if (isNum(now.cadence) && kind === 'ride') values.push(`${fmtInt(now.cadence)} ${t('unit.rpm')}`);
  if (isNum(now.distanceM) && now.distanceM > 0) {
    const d = distance(now.distanceM, now.units === 'imperial' ? 'imperial' : 'metric');
    values.push(`${d.value} ${t(`unit.${d.unit}`)}`);
  }
  return {
    title,
    text: values.join(' · '),
    paused,
    pausable: now.pausable !== false,
    pause: t('live.pause'),
    resume: t('live.resume'),
    end: t('live.end'),
    keepShown: kind === 'ride' || kind === 'outdoor' || kind === 'machine',
    bluetooth: now.bluetooth === true,
    gps: now.gps === true,
  };
}

/**
 * Keep the app's live service in step with the page: `live.show` while something is live (at once on sync(), then
 * every LIVE_TICK_MS when the words changed), `live.stop` once nothing is; the notification's buttons go to `act`.
 * A show the app could not start (Android refuses a foreground service to an app in the background) is tried again
 * on the next tick.
 * @param {{ call: Function, on: Function, ready: Promise<object> }|null} bridge js/native/bridge.js, null in a browser
 * @param {{ read: () => (LiveNow|null), act: (action: 'pause'|'resume'|'end') => void,
 *   t: (key: string, params?: object) => string,
 *   timers?: { setInterval: Function, clearInterval: Function } }} opts
 * @returns {{ sync: () => void, dispose: () => void }}
 */
export function createLiveService(bridge, { read, act, t, timers = globalThis }) {
  if (!bridge) return { sync() {}, dispose() {} };
  let supported = false;   // the app says hello with 'live' among its features
  let disposed = false;
  let sent = null;         // the words last sent (JSON), null when stopped
  let ticker = 0;

  const fail = (op) => (err) => console.warn(`[native] ${op} failed`, err);

  const sync = () => {
    if (!supported || disposed) return;
    let notice = null;
    try {
      notice = liveNotice(read(), t);
    } catch (err) {
      console.error('[native] live notice', err);
    }
    if (notice && !ticker) ticker = timers.setInterval(sync, LIVE_TICK_MS);
    if (!notice && ticker) {
      timers.clearInterval(ticker);
      ticker = 0;
    }
    const key = notice ? JSON.stringify(notice) : null;
    if (key === sent) return;
    sent = key;
    if (!notice) {
      bridge.call('live.stop').catch(fail('live.stop'));
      return;
    }
    bridge.call('live.show', notice).then((r) => {
      if (r?.running === false && sent === key) sent = null;   // refused: the next tick asks again
    }, (err) => {
      if (sent === key) sent = null;
      fail('live.show')(err);
    });
  };

  const off = bridge.on('live.action', (m) => {
    const action = ACTIONS.includes(m?.action) ? m.action : null;
    if (!action || disposed) return;
    try {
      act(action);
    } catch (err) {
      console.error('[native] live action', err);
    }
    sync();
  });

  bridge.ready.then((info) => {
    supported = Array.isArray(info?.features) && info.features.includes('live');
    sync();
  }, () => {});

  return {
    sync,
    dispose() {
      disposed = true;
      off();
      if (ticker) timers.clearInterval(ticker);
      ticker = 0;
      if (supported && sent !== null) bridge.call('live.stop').catch(fail('live.stop'));
      sent = null;
    },
  };
}
