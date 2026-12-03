// Scenic video rides (1.5, UX_SPEC §5.1.5, §5.2.11, §7.34, ARCHITECTURE §10 D30): the "Video…" chip of Ride home's
// Today's ride card, the video sheet (paste a YouTube link, the last five videos with Remove, No video, the video
// speed), also opened from the ride menu, and the live Video page — the first swipe page while a ride has a video:
// the YouTube screen, a status line with the Sound chip and four of the ride's tiles. Its controller (pure, in
// ../ride/scenic.js) runs at every render of the live view; ../ui/scenic-player.js talks to YouTube. Hooks in
// ride-home.js, ride-live.js and live-sheets.js call createVideoPage(), videoChip() and openVideoSheet(); nothing here
// touches window or document at import time.

import * as dom from './dom.js';
import { t } from './strings.js';
import { fmtSigned, isNum } from '../core/format.js';
import { isVideoId } from '../core/settings.js';
import {
  ScenicController, YT_STATE, errorKind, handRateCopy, handRateStep, hudMetrics, messageFor, parseVideoLink, refRange,
  refShown, refStored,
  videoListing, videoWanted, withTitle, withVideo, withoutVideo,
} from '../ride/scenic.js';
import { PLAYER_TIMEOUT_MS, createPlayer, loadYouTubeApi } from './scenic-player.js';
import { pressRepeat } from './sheets.js';

export { videoWanted };

const h = (...args) => dom.h(...args);
const icon = (name, cls) => dom.icon(name, cls);
let seq = 0;

/** Swap the sprite symbol of an icon made by dom.icon(). */
function setIcon(svg, name) {
  const use = svg?.querySelector?.('use');
  const href = dom.iconHref(name);
  if (use && use.getAttribute('href') !== href) use.setAttribute('href', href);
}

/** A fresh id for elements of one sheet or page. */
function uid(prefix) {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq}`;
}

function quiet(promise, what) {
  Promise.resolve(promise).catch((err) => console.error(`[scenic] ${what} failed`, err));
}

function save(ctx, patch) {
  if (typeof ctx?.saveSettings === 'function') quiet(ctx.saveSettings(patch), 'saveSettings');
}

const isActive = (ctx) => ctx?.recorder?.state === 'riding' || ctx?.recorder?.state === 'paused';
const unitsOf = (ctx) => (ctx?.settings?.units === 'imperial' ? 'imperial' : 'metric');

/** A video's name in the sheet: its title, or "YouTube video {id}" before a ride has shown it. */
function videoName(item) {
  return item?.title || t('video.untitled', { id: item?.id ?? '' });
}

// ---- Ride home: the "Video…" chip (UX §5.1.5) -------------------------------------------------------------------

/**
 * Part of the Today card's cache key: the chip is pressed while the next ride has a video.
 * @param {object|null} settings
 * @returns {string}
 */
export function videoChipKey(settings) {
  return videoWanted(settings) ? 'video' : '';
}

/**
 * The "Video…" chip at the end of the Today card's chip row: pressed while the next ride has a video; a tap opens the
 * video sheet.
 * @param {object} ctx
 * @param {{ track?: (close: Function) => void }} [opts] track: the home view closes the sheet when it unmounts
 * @returns {HTMLButtonElement}
 */
export function videoChip(ctx, { track } = {}) {
  return h('button', {
    class: 'chip', type: 'button', 'aria-pressed': String(videoWanted(ctx?.settings)), 'aria-haspopup': 'dialog',
    dataset: { fk: 'chip-video' },
    onClick: () => {
      const close = openVideoSheet(ctx, { toasts: true, onClose: refocusChip });
      if (typeof track === 'function') track(close);
    },
  }, t('video.chip'));
}

/**
 * After the video sheet closes on Ride home: a save while it was open (Remove of the chosen video) rebuilt the Today
 * card, so the chip that opened it is gone and focus is left in the closing (inert) sheet or on the page — it goes to
 * the card's new chip instead.
 */
function refocusChip() {
  const doc = globalThis.document;
  const active = doc?.activeElement;
  if (active && active !== doc.body && active.isConnected && !active.closest?.('[inert]')) return;
  doc?.querySelector?.('[data-fk="chip-video"]')?.focus({ preventScroll: true });
}

// ---- the video sheet (UX §5.1.6, §7.34) --------------------------------------------------------------------------

/**
 * The video sheet: a YouTube link field with "Use this video", the recent videos (the chosen one first and checked;
 * each with Remove), the video speed, and "No video" while one is chosen. Picking saves settings.scenic and closes
 * the sheet; Remove and the speed save at once and keep it open. From Ride home (`toasts`) a pick says what the next
 * ride gets; during a ride the Video page shows it.
 * @param {object} ctx
 * @param {{ toasts?: boolean, onClose?: Function, openSheet?: Function }} [opts] openSheet: dom.sheet (tests: a fake)
 * @returns {(reason?: string) => void} close
 */
export function openVideoSheet(ctx, { toasts = false, onClose, openSheet = dom.sheet } = {}) {
  const scenic = () => ctx?.settings?.scenic ?? {};
  const linkId = uid('video-link');
  const recentId = uid('video-recent');
  let close = () => {};
  let closed = false;

  // link field
  const input = h('input', { class: 'input', id: linkId, type: 'url', inputmode: 'url', autocomplete: 'off',
    autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'go', placeholder: t('video.linkPh'),
    'aria-describedby': `${linkId}-hint` });
  const errText = h('span');
  const err = h('p', { class: 'field__error', id: `${linkId}-err`, hidden: true }, icon('warning'), errText);
  const use = h('button', { class: 'btn btn--primary btn--xl', type: 'button', 'aria-disabled': 'true' },
    icon('play-circle'), t('video.use'));
  const off = h('button', { class: 'btn btn--ghost', type: 'button' }, t('video.off'));
  const showError = (code) => {
    const on = code === 'notYoutube' || code === 'noVideo';
    err.hidden = !on;
    if (on) errText.textContent = t(code === 'noVideo' ? 'video.err.noVideo' : 'video.err.notYoutube');
    if (on) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    input.setAttribute('aria-describedby', on ? `${linkId}-err ${linkId}-hint` : `${linkId}-hint`);
  };
  const syncUse = () => {
    use.setAttribute('aria-disabled', String(input.value.trim() === ''));
    const parsed = parseVideoLink(input.value);
    if (parsed.id || parsed.error === 'empty') showError(null);
  };
  const apply = () => {
    const parsed = parseVideoLink(input.value);
    if (parsed.error === 'empty') return;
    if (parsed.error) {
      showError(parsed.error);
      input.focus();
      return;
    }
    pick(parsed.id);
  };
  input.addEventListener('input', syncUse);
  input.addEventListener('paste', () => setTimeout(() => {   // a paste brings the whole link: judge it at once
    if (closed) return;
    syncUse();
    const parsed = parseVideoLink(input.value);
    if (parsed.error && parsed.error !== 'empty') showError(parsed.error);
  }, 0));
  input.addEventListener('blur', () => {
    const parsed = parseVideoLink(input.value);
    if (parsed.error && parsed.error !== 'empty') showError(parsed.error);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    apply();
  });
  use.addEventListener('click', apply);
  const linkField = h('div', { class: 'field' },
    h('label', { class: 'field__label', for: linkId }, t('video.link')), input, err,
    h('p', { class: 'field__hint', id: `${linkId}-hint` }, t('video.linkHint')));

  // recent videos
  const list = h('div', { class: 'list scenic__recent', role: 'group', 'aria-labelledby': recentId });
  const recentBlock = h('div', null, h('h3', { class: 'list__title', id: recentId }, t('video.recent')), list);
  const renderList = (focus = null) => {
    const items = videoListing(scenic());
    recentBlock.hidden = items.length === 0;
    off.hidden = !videoWanted(ctx?.settings);
    list.replaceChildren(...items.map((item) => {
      const name = videoName(item);
      const choose = h('button', { class: 'scenic__pick', type: 'button', 'aria-pressed': String(item.current),
        dataset: { video: item.id }, onClick: () => pick(item.id) },
      h('span', { class: 'scenic__pick-ic', 'aria-hidden': 'true' }, item.current && icon('check')),
      h('span', { class: 'scenic__pick-title' }, name));
      const remove = h('button', { class: 'btn btn--text scenic__remove', type: 'button',
        'aria-label': t('video.removeAria', { title: name }), onClick: () => removeVideo(item.id) }, t('video.remove'));
      return h('div', { class: 'list-row list-row--static scenic__item' }, choose, remove);
    }));
    if (focus === 'list') {
      (list.querySelector('.scenic__pick') ?? input).focus({ preventScroll: true });
    }
  };
  const removeVideo = (id) => {
    const s = scenic();
    const patch = { recent: withoutVideo(s.recent, id) };
    if (s.videoId === id) patch.videoId = null;
    save(ctx, { scenic: patch });
    renderList('list');
  };

  // video speed: whole km/h 15–35 or mph 10–21, saved at once
  const units = unitsOf(ctx);
  const range = refRange(units);
  const unitText = t(units === 'imperial' ? 'unit.mph' : 'unit.kmh');
  let shown = refShown(scenic().refKmh, units);
  const num = h('span', null, String(shown));
  const value = h('span', { class: 'num-stepper__value', 'aria-hidden': 'true' }, num,
    h('span', { class: 'num-stepper__unit' }, unitText));
  const stepBtn = (delta, name) => h('button', { class: 'num-stepper__btn', type: 'button',
    'aria-label': `${fmtSigned(delta)} ${unitText}` }, icon(name));
  const minus = stepBtn(-range.step, 'minus');
  const plus = stepBtn(range.step, 'plus');
  const stepper = h('div', { class: 'num-stepper', role: 'group' }, minus, value, plus);
  const syncSpeed = () => {
    num.textContent = String(shown);
    stepper.setAttribute('aria-label', `${t('video.speed')}, ${shown} ${unitText}`);
    minus.setAttribute('aria-disabled', String(shown <= range.min));
    plus.setAttribute('aria-disabled', String(shown >= range.max));
  };
  const step = (delta) => {
    const next = Math.min(range.max, Math.max(range.min, shown + delta));
    if (next === shown) return false;
    shown = next;
    syncSpeed();
    save(ctx, { scenic: { refKmh: refStored(shown, units) } });
    return shown > range.min && shown < range.max;
  };
  const stepOffs = [pressRepeat(minus, () => step(-range.step)), pressRepeat(plus, () => step(range.step))];
  syncSpeed();
  // the stepper's own accessible name says "Video speed" with the value, so the visible label is not read twice
  const speedField = h('div', { class: 'field' },
    h('span', { class: 'field__label', 'aria-hidden': 'true' }, t('video.speed')), stepper,
    h('p', { class: 'field__hint' }, t('video.speedHelp')));

  // picking: the sheet closes first, so focus is back on its opener before the save rebuilds the Today card (whose
  // swap then moves focus to the new chip) or the live view
  const pick = (id) => {
    if (!isVideoId(id) || closed) return;
    const s = scenic();
    const changed = s.videoId !== id || s.recent?.[0]?.id !== id;
    close('picked');
    if (changed) save(ctx, { scenic: { videoId: id, recent: withVideo(s.recent, { id }) } });
    if (toasts && !isActive(ctx)) dom.toast(t('video.setToast'));
  };
  off.addEventListener('click', () => {
    const wanted = videoWanted(ctx?.settings);
    close('off');
    if (wanted) save(ctx, { scenic: { videoId: null } });
    if (toasts && !isActive(ctx)) dom.toast(t('video.offToast'));
  });

  renderList();
  const content = h('div', { class: 'stack' }, h('p', { class: 'sheet__lead' }, t('video.lead')), linkField,
    recentBlock, speedField);
  const firstRow = list.querySelector('.scenic__pick[aria-pressed="true"]') ?? list.querySelector('.scenic__pick');
  close = openSheet(content, {
    title: t('video.title'), cls: 'sheet--video', actions: [use, off], initialFocus: firstRow ?? input,
    onClose: (reason) => {
      closed = true;
      for (const offFn of stepOffs) offFn();
      if (typeof onClose === 'function') onClose(reason);
    },
  });
  return close;
}

// ---- the live Video page (UX §5.2.11, §7.34) ---------------------------------------------------------------------

/** What a remount of the live view keeps: the ride, its video, where it was and whether the sound was on. */
const memo = { startedAt: null, videoId: null, time: 0, sound: false, hand: null };   // 2.10.0 hand: a rate by hand

/**
 * The live Video page while the ride has a video (settings.scenic.videoId), else null. `makeTile(metric)` makes a
 * Main-page tile (ride-live.js's own, so the tiles behave exactly like the Main page's: the live view updates them);
 * `update(stats, env)` runs the controller at every render; `destroy()` stops the player.
 * @param {object} ctx
 * @param {{ slots?: object|null, makeTile?: (metric: string) => { el: Element }|null }} [opts]
 * @returns {{ el: Element, tiles: object[], label: string, update(st: object, env?: object): void, destroy(): void }
 *   | null}
 */
export function createVideoPage(ctx, { slots = null, makeTile = null } = {}) {
  if (!videoWanted(ctx?.settings)) return null;
  const rec = ctx.recorder;
  const startedAt = rec?.startedAt ?? null;
  if (memo.startedAt !== startedAt) Object.assign(memo, { startedAt, videoId: null, time: 0, sound: false, hand: null });
  let videoId = ctx.settings.scenic.videoId;
  if (memo.videoId !== videoId) Object.assign(memo, { videoId, time: 0 });

  const st = { dead: false, player: null, ready: false, ytState: null, error: null, ended: false, loading: false,
    titled: false, announced: null, sheet: null, gen: 0, readyTimer: 0, timedOut: false };
  const controller = new ScenicController();
  const offs = [];
  const listen = (target, type, fn, opts) => {
    if (typeof target?.addEventListener !== 'function') return;
    target.addEventListener(type, fn, opts);
    offs.push(() => target.removeEventListener(type, fn, opts));
  };

  // ---- DOM ----
  const frame = h('div', { class: 'scenic__frame' });
  const msgIc = h('span', { class: 'scenic__msg-ic', 'aria-hidden': 'true' }, icon('play-circle'));
  const msgTitle = h('p', { class: 'scenic__msg-title' });
  const msgBody = h('p', { class: 'scenic__msg-body' });
  const msgActions = h('div', { class: 'scenic__msg-actions' });
  const msg = h('div', { class: 'scenic__msg' }, msgIc, msgTitle, msgBody, msgActions);
  const screen = h('div', { class: 'scenic__screen' }, frame, msg);
  const statusIc = icon('play-circle');
  const statusText = h('span');
  const status = h('p', { class: 'scenic__status' }, statusIc, statusText);
  const sound = h('button', { class: 'chip scenic__sound', type: 'button', 'aria-pressed': String(memo.sound),
    'aria-label': t('video.soundAria') }, icon('volume'), t('video.sound'));
  const bar = h('div', { class: 'scenic__bar' }, status, sound);
  // 2.10.0 video speed by hand: − / + set the speed yourself (half … double), Auto follows your speed again
  const slower = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('video.hand.slower'),
    dataset: { fk: 'video-slower' } }, icon('minus'));
  const faster = h('button', { class: 'num-stepper__btn', type: 'button', 'aria-label': t('video.hand.faster'),
    dataset: { fk: 'video-faster' } }, icon('plus'));
  const handValue = h('span', { class: 'scenic__hand-value', 'aria-live': 'polite' });
  const auto = h('button', { class: 'chip scenic__auto', type: 'button', 'aria-pressed': 'true',
    dataset: { fk: 'video-auto' } }, t('video.hand.autoChip'));
  const speedRow = h('div', { class: 'scenic__speed' },
    h('span', { class: 'scenic__speed-label' }, t('video.hand.label')),
    h('div', { class: 'num-stepper scenic__hand' }, slower, handValue, faster), auto);
  const tiles = typeof makeTile === 'function'
    ? hudMetrics(slots).map((metric) => makeTile(metric)).filter((tile) => tile?.el) : [];
  const hud = h('div', { class: 'scenic__hud' }, h('div', { class: 'scenic__tiles' }, tiles.map((tile) => tile.el)));
  const el = h('div', { class: 'ride__page scenic', dataset: { page: 'video' } },
    h('div', { class: 'scenic__wrap' }, screen, bar, speedRow, hud));

  // ---- the screen: the player, or a message (an error, the end; before the player exists just the icon — the
  // status line says "Loading the video…") ----
  const showMessage = (kind) => {
    const m = kind === 'loading' ? { title: null, body: null, actions: [] } : messageFor(kind);
    setIcon(msgIc.firstElementChild, kind === 'loading' || kind === 'ended' ? 'play-circle' : 'warning');
    msgTitle.textContent = m.title ? t(m.title) : '';
    msgTitle.hidden = !m.title;
    msgBody.textContent = m.body ? t(m.body) : '';
    msgBody.hidden = !m.body;
    msgActions.replaceChildren(...m.actions.map((a) => h('button', { class: 'btn btn--sm', type: 'button',
      onClick: () => onAction(a) }, a === 'again' ? t('video.again') : a === 'choose' ? t('video.choose')
      : t('common.tryAgain'))));
    msgActions.hidden = m.actions.length === 0;
    msg.hidden = false;
    frame.hidden = kind !== 'loading';   // a message never sits in front of a playing video
  };
  const showPlayer = () => {
    msg.hidden = true;
    frame.hidden = false;
  };
  const onAction = (a) => {
    if (a === 'choose') {
      st.sheet?.();
      st.sheet = openVideoSheet(ctx, { onClose: () => { st.sheet = null; } });
    } else if (a === 'again') {
      st.ended = false;
      memo.time = 0;
      controller.reset();
      st.player?.seek(0);
      showPlayer();
    } else {
      restart();
    }
  };

  // ---- the player ----
  /** @param {string} kind @param {boolean} [timedOut] the player did not get ready in time (a late one still plays) */
  const fail = (kind, timedOut = false) => {
    st.error = kind;
    st.loading = false;
    st.timedOut = timedOut;
    showMessage(kind);
    if (st.announced !== kind) {
      st.announced = kind;
      dom.announce(t('video.srError'));
    }
  };
  const start = () => {
    if (st.dead || st.loading) return;
    st.loading = true;
    st.error = null;
    st.ended = false;
    showMessage('loading');
    const gen = ++st.gen;   // a restart while the script still loads: only the latest start makes a player
    loadYouTubeApi().then((YT) => {
      if (st.dead || gen !== st.gen) return;
      const host = h('div', { id: uid('yt') });
      frame.replaceChildren(host);
      try {
        st.player = makePlayer(YT, host);
      } catch (err) {
        console.error('[scenic] the player did not start', err);
        fail('failed');
        return;
      }
      // the iframe is there (YouTube shows its own loading): the message goes, the status line says "Loading…"
      showPlayer();
      // the API came, but the player itself may never answer (the network failed in between): say so after 30 s
      clearTimeout(st.readyTimer);
      st.readyTimer = setTimeout(() => {
        st.readyTimer = 0;
        if (st.dead || gen !== st.gen || st.ready || st.error) return;
        fail(globalThis.navigator?.onLine === false ? 'offline' : 'failed', true);
      }, PLAYER_TIMEOUT_MS);
    }, (e) => {
      if (st.dead || gen !== st.gen) return;
      fail(e?.code === 'offline' ? 'offline' : 'failed');
    });
  };
  const makePlayer = (YT, host) => createPlayer(host, {
    YT, videoId, start: memo.time, muted: !memo.sound, origin: globalThis.location?.origin ?? null,
    onReady: () => {
      if (st.dead) return;
      clearTimeout(st.readyTimer);
      st.readyTimer = 0;
      if (st.timedOut) {   // ready after all, past the 30 s: the "didn't load" message goes and the video plays
        st.timedOut = false;
        st.error = null;
        st.announced = null;
      }
      st.loading = false;
      st.ready = true;
      controller.reset();
      if (memo.sound) st.player?.unmute();
      if (!st.error && !st.ended) showPlayer();
    },
    onState: (code) => {
      st.ytState = code;
      if (code === YT_STATE.ended) {
        st.ended = true;
        memo.time = 0;
        showMessage('ended');
      } else if (code === YT_STATE.playing) {
        learnTitle();
      }
    },
    onError: (code) => fail(errorKind(code)),
  });
  const restart = () => {
    clearTimeout(st.readyTimer);
    st.readyTimer = 0;
    st.timedOut = false;
    st.player?.destroy();
    st.player = null;
    st.ready = false;
    st.ytState = null;
    st.loading = false;
    st.titled = false;
    controller.reset();
    start();
  };
  /** The title YouTube reports goes into the recent list once (the sheet then shows it) — this video's own. */
  const learnTitle = () => {
    if (st.titled || !st.player) return;
    const title = st.player.title(videoId);
    if (!title) return;
    st.titled = true;
    const next = withTitle(ctx.settings?.scenic?.recent, videoId, title);
    if (next) save(ctx, { scenic: { recent: next } });
  };

  // ---- the controller, at every render of the live view ----
  const speaking = () => globalThis.speechSynthesis?.speaking === true;
  let statusKey = '';
  function update(stats) {
    if (st.dead || !stats) return;
    const p = st.player;
    const ready = st.ready && p?.ready === true;
    const out = controller.step({
      now: Date.now(), state: stats.state ?? rec?.state, pauseReason: rec?.pauseReason ?? null,
      cadence: stats.cadence ?? null, power: stats.power3s ?? stats.power ?? null, speedKmh: stats.speed ?? null,
      refKmh: ctx.settings?.scenic?.refKmh ?? null, handRate: memo.hand,
      hidden: globalThis.document?.visibilityState === 'hidden',
      small: screen.getClientRects().length === 0,   // the page hid the screen: no room for a 200 × 200 px player
      muted: !memo.sound, speaking: speaking(),
      player: { ready, state: ready ? p.state() : null, rate: ready ? p.rate() : null, rates: ready ? p.rates() : null,
        error: st.error, ended: st.ended },
    });
    if (ready) {
      if (out.command === 'play') p.play();
      else if (out.command === 'pause') p.pause();
      if (out.rate !== null) p.setRate(out.rate);
      if (out.volume !== null) p.setVolume(out.volume);
      if (!st.ended) memo.time = p.time();
      if (!st.titled && st.ytState === YT_STATE.playing) learnTitle();   // its data may have lagged the PLAYING event
    }
    const key = out.status ? `${out.status.key}|${out.status.params?.rate ?? ''}` : '';
    if (key !== statusKey) {
      statusKey = key;
      showHand();   // the player's own rates are known once it is ready
      statusText.textContent = out.status ? t(out.status.key, out.status.params) : '';
      const playing = out.status?.key === 'video.playing' || out.status?.key === 'video.playingRate'
        || out.status?.key === 'video.hand.playing'
        || out.status?.key === 'video.single';
      setIcon(statusIc, playing ? 'play-circle' : 'pause');
      if (out.status) statusIc.removeAttribute('hidden');
      else statusIc.setAttribute('hidden', '');   // an error: the screen's message says it all
    }
  }

  // ---- 2.10.0 video speed by hand ----
  const showHand = () => {
    const hand = isNum(memo.hand);
    const c = hand ? handRateCopy(memo.hand) : { key: 'video.hand.auto', params: {} };
    handValue.textContent = t(c.key, c.params);
    auto.setAttribute('aria-pressed', String(!hand));
    const rates = st.ready ? st.player?.rates?.() : null;
    const now = memo.hand ?? controller.governor.rate ?? 1;
    slower.disabled = handRateStep(now, -1, rates) === null;
    faster.disabled = handRateStep(now, 1, rates) === null;
  };
  const setHand = (rate) => {
    memo.hand = rate;
    controller.governor.reset();   // the new speed applies at once, not after the 2 s between automatic changes
    showHand();
  };
  const stepHand = (dir) => {
    const rates = st.ready ? st.player?.rates?.() : null;
    const from = memo.hand ?? controller.governor.rate ?? (st.ready ? st.player?.rate?.() : null) ?? 1;
    const next = handRateStep(from, dir, rates);
    if (next !== null) setHand(next);
  };
  slower.addEventListener('click', () => stepHand(-1));
  faster.addEventListener('click', () => stepHand(1));
  auto.addEventListener('click', () => { if (isNum(memo.hand)) setHand(null); });
  showHand();

  // ---- sound, hidden page, network, a video changed from the ride menu ----
  sound.addEventListener('click', () => {
    memo.sound = !memo.sound;
    sound.setAttribute('aria-pressed', String(memo.sound));
    if (st.ready && st.player) {
      if (memo.sound) st.player.unmute();
      else st.player.mute();
    }
  });
  listen(globalThis.document, 'visibilitychange', () => {
    // the live view stops rendering while hidden: pause here at once; showing the page lets the pedals decide again
    if (globalThis.document?.visibilityState === 'hidden' && st.ready) st.player?.pause();
  });
  listen(globalThis, 'online', () => {
    if (st.error === 'offline' || st.error === 'failed') restart();
  });
  const offSettings = typeof ctx.events?.on === 'function' ? ctx.events.on('settings', () => {
    const next = ctx.settings?.scenic?.videoId;
    if (st.dead || !isVideoId(next) || next === videoId) return;   // switched off: the live view drops this page
    videoId = next;
    Object.assign(memo, { videoId, time: 0 });
    st.titled = false;
    st.ended = false;
    st.announced = null;
    controller.reset();
    if (st.ready && st.player && !st.error) {
      st.player.cue(videoId, 0);
      showPlayer();
    } else {
      restart();
    }
  }) : null;
  if (typeof offSettings === 'function') offs.push(offSettings);

  start();

  return {
    el,
    tiles,
    label: t('video.page'),
    update,
    destroy() {
      if (st.dead) return;
      if (st.ready && st.player && !st.ended) memo.time = st.player.time();
      st.dead = true;
      clearTimeout(st.readyTimer);
      st.sheet?.();
      st.player?.destroy();
      st.player = null;
      for (const off of offs.splice(0)) {
        try { off(); } catch { /* already gone */ }
      }
    },
  };
}
