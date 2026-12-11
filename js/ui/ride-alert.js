// Interval alert delivery (UX_SPEC §7.19, ARCHITECTURE §10 D15): the alert banner and the edge flash in #toast-root
// (they overlay the page and sit above any toast), the alert's own sound, voice and vibration through feedback.js —
// forced, so they play even when the Sound & voice switches are off — the polite #sr-live announcement and, while
// the page is hidden, the phone notification through the service-worker registration (Notifications API). Also what
// Settings › Alerts needs: the notification permission (asked inside the tap) and "Try the alert". Browser module:
// nothing touches the page at import time; alertText() is pure (tests/alerts.test.mjs).

import { announce, h, icon, iconHref } from './dom.js';
import { speech, t } from './strings.js';
import * as feedback from './feedback.js';
import { ALERT_RULES, alertConfig, alertCopy, alertPlan, sampleAlert } from '../ride/alerts.js';

const NOTIFY_ICON = 'assets/icons/icon-192.png';
const ANNOUNCE_AFTER_MS = 500;   // after any cue announced for the same sample (#sr-live keeps only its last text)
const FLASH_MAX_MS = 1500;       // the flash node goes after its animation, at the latest after this
const LEAVE_MS = 400;            // the banner's exit animation, at most

let banner = null;               // { el, ic, head, sub, timer, gone } while one shows
let watching = false;            // the page-shown listener that tidies alert notifications away

/**
 * The rendered copy of an alert (strings.t / speech): icon, headline, sub-line ('' when nothing is left) and the
 * spoken text, which is also what screen readers hear.
 * @param {object} alert AlertTracker alert or sampleAlert()
 * @returns {{ icon: string, headline: string, sub: string, spoken: string }}
 */
export function alertText(alert) {
  const c = alertCopy(alert);
  return { icon: c.icon, headline: t(c.headline.key, c.headline.params), sub: c.sub ? t(c.sub.key, c.sub.params) : '',
    spoken: speech(c.speech.key, c.speech.params) };
}

/**
 * Notification permission: 'granted' | 'denied' | 'default', or 'unsupported' without the Notifications API.
 * @returns {string}
 */
export function notifyPermission() {
  const N = globalThis.Notification;
  if (typeof N !== 'function' || typeof N.requestPermission !== 'function') return 'unsupported';
  return N.permission === 'granted' || N.permission === 'denied' ? N.permission : 'default';
}

/**
 * Ask for the notification permission. Call it inside the tap on Settings › Alerts › Phone notification (Chrome
 * needs that user activation). Resolves the permission afterwards; never rejects.
 * @returns {Promise<string>}
 */
export function requestNotifyPermission() {
  if (notifyPermission() === 'unsupported') return Promise.resolve('unsupported');
  try {
    return Promise.resolve(globalThis.Notification.requestPermission())
      .then(() => notifyPermission(), () => notifyPermission());
  } catch {
    return Promise.resolve(notifyPermission());
  }
}

/**
 * Deliver an alert now, as alertPlan() allows with the rider's settings: a new alert shows the banner (with the flash
 * and the announcement) and plays its sound, voice and vibration on a visible page, or shows the phone notification
 * on a hidden one; an update (a boundary that joined the last alert) only refreshes the banner or the notification.
 * @param {object} alert AlertTracker alert, or sampleAlert() for "Try the alert"
 * @param {{ settings: object }} ctx
 * @param {{ test?: boolean, now?: () => string[], away?: boolean }} [opts] test: "Try the alert" (the notification
 *   shows on a visible page too); now: 3.15 (D58) the rider's notification numbers as they are ("180 W"), a "Now …"
 *   line under the alert; away: 3.15, the Android app is off screen while a ride keeps the page shown (live.js)
 * @returns {ReturnType<typeof alertPlan>|null} what was played
 */
export function deliverAlert(alert, ctx, { test = false, now = null, away = false } = {}) {
  if (!alert || typeof alert !== 'object') return null;
  const cfg = alertConfig(ctx?.settings);
  const hidden = globalThis.document?.visibilityState === 'hidden';
  const update = alert.update === true;
  const plan = alertPlan(cfg, { hidden, away: away === true, buzz: feedback.hasBuzzer(), permission: notifyPermission(),
    update, test });
  const text = alertText(alert);
  if (plan.banner && (!update || banner?.el.isConnected)) showBanner(text, { fresh: !update });
  if (plan.sound) feedback.play('alert', { force: true, lateMs: ALERT_RULES.soundLateMs });
  if (plan.vibrate) feedback.vibrate(ALERT_RULES.vibrateMs, { force: true });
  if (plan.voice && text.spoken) feedback.say(text.spoken, { priority: 'high', force: true });
  if (plan.notify) notify(text, { quiet: plan.quiet, now: nowLine(now), silent: plan.silent });
  return plan;
}

/**
 * "Try the alert" (Settings › Alerts): unlocks audio and speech inside the tap, then plays sampleAlert() as configured
 * — the banner, sound, voice, vibration and, when it is on and allowed, the phone notification.
 * @param {{ settings: object }} ctx
 * @returns {ReturnType<typeof alertPlan>|null} what was played (all false: nothing is switched on)
 */
export function tryAlert(ctx) {
  try { feedback.unlock(); } catch { /* stays locked until the next tap */ }
  return deliverAlert(sampleAlert(ctx?.settings), ctx, { test: true });
}

// ---- the banner and the edge flash (#toast-root) -------------------------------------------------------------

function showBanner(text, { fresh }) {
  const doc = globalThis.document;
  const root = doc?.getElementById('toast-root') ?? doc?.body;
  if (!root) return;
  if (!banner?.el.isConnected) banner = createBanner(root);
  const b = banner;
  b.ic.querySelector('use')?.setAttribute('href', iconHref(text.icon));
  b.head.textContent = text.headline;
  b.sub.textContent = text.sub;
  b.sub.hidden = !text.sub;
  arm(b);
  if (!fresh) return;
  flash(root);
  setTimeout(() => announce(text.spoken), ANNOUNCE_AFTER_MS);
}

/** One button (a tap closes it), first in #toast-root so a toast stacks under it; its hint names the action. */
function createBanner(root) {
  const id = `alert-hint-${Date.now().toString(36)}`;
  const ic = h('span', { class: 'alert-banner__ic', 'aria-hidden': 'true' }, icon('clock'));
  const head = h('span', { class: 'alert-banner__head' });
  const sub = h('span', { class: 'alert-banner__sub' });
  const el = h('button', { class: 'alert-banner', type: 'button', 'aria-describedby': id }, ic,
    h('span', { class: 'alert-banner__text' }, head, sub), h('span', { id, hidden: true }, t('sr.alertClose')));
  const b = { el, ic, head, sub, timer: 0, gone: false };
  el.addEventListener('click', () => closeBanner(b));
  el.addEventListener('focusin', () => clearTimeout(b.timer));   // a keyboard user reading it keeps it
  el.addEventListener('focusout', () => { if (!b.gone) arm(b); });
  root.prepend(el);
  return b;
}

function arm(b) {
  clearTimeout(b.timer);
  b.timer = setTimeout(() => closeBanner(b), ALERT_RULES.bannerMs);
}

function closeBanner(b) {
  if (b.gone) return;
  b.gone = true;
  clearTimeout(b.timer);
  if (banner === b) banner = null;
  const el = b.el;
  const doc = globalThis.document;
  // closed from the keyboard: focus goes back to the page, not lost to <body>
  if (el.contains(doc?.activeElement)) doc.getElementById('view')?.focus({ preventScroll: true });
  el.inert = true;
  el.classList.add('is-closing');
  const remove = () => el.remove();
  el.addEventListener('animationend', remove, { once: true });
  setTimeout(remove, LEAVE_MS);
}

/** One brand-coloured pulse around the screen edge; none under reduced motion (UX §3.13). */
function flash(root) {
  if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true) return;
  const el = h('div', { class: 'alert-flash', 'aria-hidden': 'true' });
  root.append(el);
  const remove = () => el.remove();
  el.addEventListener('animationend', remove, { once: true });
  setTimeout(remove, FLASH_MAX_MS);
}

// ---- the phone notification (service-worker registration) ----------------------------------------------------

/** The "Now 180 W · 142 bpm" line, or '' (no numbers chosen, none yet, or no ride). @param {(() => string[])|null} now */
export function nowLine(now) {
  let values = [];
  try {
    values = typeof now === 'function' ? now() : [];
  } catch (err) {
    console.warn('[alert] numbers not read', err);
  }
  return Array.isArray(values) && values.length ? t('alert.notifyNow', { values: values.join(' · ') }) : '';
}

async function notify(text, { quiet, now = '', silent = false }) {
  try {
    const reg = await globalThis.navigator?.serviceWorker?.getRegistration?.();
    if (typeof reg?.showNotification !== 'function') return false;
    if (quiet) {   // an update replaces a notification still shown, silently; it never brings a dismissed one back
      const open = await reg.getNotifications?.({ tag: ALERT_RULES.tag });
      if (!open?.length) return false;
    }
    await reg.showNotification(t('app.name'), {
      body: [t('alert.notify', { headline: text.headline, sub: text.sub }), now].filter(Boolean).join('\n'),
      tag: ALERT_RULES.tag, renotify: !quiet, icon: new URL(NOTIFY_ICON, globalThis.location.href).href,
      ...(silent ? { silent: true } : {}),   // 3.15: the page sounds the alert itself (the app, off screen)
    });
    watchReturn(reg);
    return true;
  } catch (err) {
    console.warn('[alert] notification not shown', err);
    return false;
  }
}

/** Back on the page, the alert notifications have done their job: close them. */
function watchReturn(reg) {
  if (watching || typeof globalThis.document?.addEventListener !== 'function') return;
  watching = true;
  globalThis.document.addEventListener('visibilitychange', () => {
    if (globalThis.document.visibilityState === 'visible') closeAlerts(reg);
  });
}

/**
 * Close the alert notifications still shown: the page showing again (above), or 3.15 the Android app back on screen
 * while a ride kept the page shown (app.js, live.js's onShown).
 * @param {object} [reg] the service-worker registration, else asked for
 * @returns {Promise<void>}
 */
export function closeAlerts(reg = null) {
  return Promise.resolve(reg ?? globalThis.navigator?.serviceWorker?.getRegistration?.())
    .then((r) => r?.getNotifications?.({ tag: ALERT_RULES.tag }))
    .then((list) => { for (const n of list ?? []) n.close(); })
    .catch(() => {});
}
