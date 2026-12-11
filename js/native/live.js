// 3.9.0 The Android app's live notification (ARCHITECTURE §11.5), web half. While a ride, an outdoor walk, run or ride,
// a workout or a session is live, the app runs a foreground service: Momentum keeps running with the screen off or in
// the background (Android freezes a background app otherwise). Its notification says what liveNotice() makes of the
// page's numbers: the activity and the time its own screen shows, the live values, Pause or Resume, and End. A bike
// ride and an outdoor activity also keep the page "shown" for the WebView (keepShown), so their clocks, a workout's
// steps, the bike's resistance and the voice keep their pace with the screen off; a strength workout stays under the
// away rule (D35: no new work step starts by itself while the page is away). The buttons come back as `live.action`:
// Pause and Resume act at once; End pauses and opens the activity's own screen, where Finish is. In a browser, or in an
// app from before 3.9.0 (no 'live' among hello's features), nothing happens.

import { distance, fmtDuration, fmtInt, isNum, speed as fmtSpeed } from '../core/format.js';
import { validateNotify } from '../core/screen-config.js';   // 3.15 (D58): the numbers the rider wants

/** How often the notification follows the page's numbers while something is live. */
export const LIVE_TICK_MS = 1000;

const KINDS = Object.freeze(['ride', 'outdoor', 'strength', 'session', 'machine']);   // 3.13 'machine' (D55)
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
 * @property {number|null} [speedKmh] 3.15: km/h (rides, outdoor activities, machines)
 * @property {number|null} [kcal] 3.15
 * @property {string[]} [numbers] 3.15 (D58): settings.display.notify — which numbers, in order (missing: the default)
 * @property {'metric'|'imperial'} [units]
 * @property {boolean} [bluetooth] the bike or the strap is in use
 * @property {boolean} [gps] an outdoor activity
 */

/**
 * 3.15 (D58): the numbers a notification shows, in the rider's order (settings.display.notify): power (a ride; a
 * machine's once it reads one), heart rate, cadence (a ride), speed, distance and calories — each only when the
 * activity has it (a heart rate, a distance or calories of 0 is left out). `skip` leaves out numbers another part of
 * the text already says (an alert's own words).
 * @param {LiveNow|object|null} now
 * @param {unknown} numbers settings.display.notify
 * @param {(key: string, params?: object) => string} t
 * @param {{ skip?: string[] }} [opts]
 * @returns {string[]} e.g. ['124 W', '132 bpm', '72 rpm', '6.40 km']
 */
export function noteValues(now, numbers, t, { skip = [] } = {}) {
  const n = now ?? {};
  const kind = n.kind ?? 'ride';
  const units = n.units === 'imperial' ? 'imperial' : 'metric';
  const out = [];
  for (const key of validateNotify(numbers)) {
    if (skip.includes(key)) continue;
    if (key === 'power' && isNum(n.power) && (kind === 'ride' || (kind === 'machine' && n.power > 0))) {
      out.push(`${fmtInt(n.power)} ${t('unit.w')}`);
    } else if (key === 'heartRate' && isNum(n.hr) && n.hr > 0) {
      out.push(`${fmtInt(n.hr)} ${t('unit.bpm')}`);
    } else if (key === 'cadence' && isNum(n.cadence) && kind === 'ride') {
      out.push(`${fmtInt(n.cadence)} ${t('unit.rpm')}`);
    } else if (key === 'speed' && isNum(n.speedKmh) && n.speedKmh > 0) {
      const v = fmtSpeed(n.speedKmh, units);
      out.push(`${v.value} ${v.unit}`);
    } else if (key === 'distance' && isNum(n.distanceM) && n.distanceM > 0) {
      const d = distance(n.distanceM, units);
      out.push(`${d.value} ${t(`unit.${d.unit}`)}`);
    } else if (key === 'kcal' && isNum(n.kcal) && n.kcal > 0) {
      out.push(`${fmtInt(n.kcal)} ${t('unit.kcal')}`);
    }
  }
  return out;
}

/**
 * The notification for what is live, in the rider's language; null when nothing is. 3.15 (D58): its line holds the
 * rider's numbers (noteValues), in their order.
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
  const values = noteValues(now, now.numbers, t);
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
 * 3.15 (app 1.4.0): `live.shown` says whether Momentum is on screen. A ride keeps the page "shown", so the page cannot
 * tell by itself: away() is true while Momentum is off screen (its alerts also post their notification then), and
 * onShown runs when it is back (the alert notifications have done their job). An older app never says: never away.
 * @param {{ read: () => (LiveNow|null), act: (action: 'pause'|'resume'|'end') => void,
 *   t: (key: string, params?: object) => string,
 *   timers?: { setInterval: Function, clearInterval: Function }, onShown?: (() => void)|null }} opts
 * @returns {{ sync: () => void, away: () => boolean, dispose: () => void }}
 */
export function createLiveService(bridge, { read, act, t, timers = globalThis, onShown = null }) {
  if (!bridge) return { sync() {}, away: () => false, dispose() {} };
  let supported = false;   // the app says hello with 'live' among its features
  let disposed = false;
  let sent = null;         // the words last sent (JSON), null when stopped
  let ticker = 0;
  let shown = true;        // 3.15: Momentum on screen, as live.shown last said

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

  const offShown = bridge.on('live.shown', (m) => {
    const back = m?.shown !== false && !shown;
    shown = m?.shown !== false;
    if (!back || disposed) return;
    try {
      onShown?.();
    } catch (err) {
      console.error('[native] live shown', err);
    }
  });

  bridge.ready.then((info) => {
    supported = Array.isArray(info?.features) && info.features.includes('live');
    sync();
  }, () => {});

  return {
    sync,
    away: () => !shown,
    dispose() {
      disposed = true;
      off();
      offShown();
      if (ticker) timers.clearInterval(ticker);
      ticker = 0;
      if (supported && sent !== null) bridge.call('live.stop').catch(fail('live.stop'));
      sent = null;
    },
  };
}
