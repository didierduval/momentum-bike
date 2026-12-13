// A packaged food by its barcode (4.0, docs/health/food.md): read by the camera where the browser can (Chrome on
// Android), by Google's scanner over the Android app (4.1, app 1.5.0: ctx.phone.scan), else typed in. Looked up in the
// rider's own foods, then in what was found before, then in Open Food Facts; a food nobody knows becomes an own food with
// that barcode. The picture never leaves the phone and is not kept.

import { h, icon } from './dom.js';
import { t } from './strings.js';
import { LANG } from '../core/format.js';
import { foodOfMine } from '../core/food.js';
import { barcodeOf } from '../core/food-off.js';
import { fieldError, uid } from './controls.js';
import { foodSheet, onlineErrorKey } from './food-words.js';
import { foodFacts } from './food-online.js';
import { openMyFoodSheet } from './food-mine.js';
import { offCredit } from './food-sheets.js';

const FORMATS = ['ean_13', 'ean_8', 'upc_a'];
const LOOK_MS = 250;
/** The thin lines need a sharp picture: at the size a camera gives unasked (640 × 480) a barcode a hand away is a blur. */
const CAMERA = Object.freeze({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });

/** Whether the page itself can read a barcode: the browser has a reader, and the Android app gives no page the camera. @param {object} ctx */
export const canScan = (ctx) => !ctx.native && typeof globalThis.BarcodeDetector === 'function'
  && typeof globalThis.navigator?.mediaDevices?.getUserMedia === 'function';

/** @param {object} ctx @param {{ onFood: (food: object) => void, back?: () => void }} o */
export function openScanSheet(ctx, { onFood, back = null }) {
  const facts = foodFacts(ctx);
  const id = uid('code');
  const err = fieldError();
  const status = h('p', { class: 'food-none', role: 'status', hidden: true });
  const unknown = h('div', { class: 'food-form', hidden: true });
  const video = h('video', { class: 'food-scan__video', muted: true, playsinline: true, 'aria-label': t('food.scan.camera') });
  const box = h('div', { class: 'food-scan', hidden: true }, video, h('span', { class: 'food-scan__line', 'aria-hidden': 'true' }));
  const input = h('input', { class: 'input', id, type: 'text', inputmode: 'numeric', autocomplete: 'off', enterkeyhint: 'search',
    dataset: { fk: 'scan-code' } });
  const stop = new AbortController();
  let stream = null;
  let timer = null;
  let busy = false;
  const say = (text) => {
    status.hidden = !text;
    status.textContent = text;
  };
  const look = async (code) => {
    if (busy) return;
    const own = ctx.health.myfoods.entries().find((x) => x.code === code);
    if (own) {
      onFood(foodOfMine(own));
      return;
    }
    busy = true;
    err.show(null);
    unknown.hidden = true;
    input.value = code;
    say(t('food.scan.looking'));
    try {
      const food = await facts.product(code, { lang: LANG, signal: stop.signal });
      if (stop.signal.aborted) return;
      say('');
      if (food) {
        onFood(food);
        return;
      }
      unknown.replaceChildren(h('p', { class: 'food-none' }, t('food.scan.unknown')),
        h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'scan-create' }, onClick: () => openMyFoodSheet(ctx, {
          draft: { code }, back, onSaved: (my) => onFood(foodOfMine(my)) }) }, icon('plus'), t('food.mine.new')));
      unknown.hidden = false;
    } catch (e) {
      if (stop.signal.aborted) return;
      say('');
      err.show(onlineErrorKey(e));
    }
    busy = false;
  };
  const typed = () => {
    const code = barcodeOf(input.value);
    if (code) look(code);
    else err.show('food.scan.bad');
  };
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    typed();
  });

  const off = () => {
    clearTimeout(timer);
    for (const track of stream?.getTracks?.() ?? []) track.stop();
    stream = null;
  };
  const camera = async () => {
    try {
      const detector = new globalThis.BarcodeDetector({ formats: FORMATS });
      stream = await navigator.mediaDevices.getUserMedia(CAMERA);
      if (stop.signal.aborted) {
        off();
        return;
      }
      video.srcObject = stream;
      box.hidden = false;
      await video.play();
      let last = null;
      let asked = null;
      const tick = async () => {
        if (stop.signal.aborted) return;
        const seen = busy ? [] : await detector.detect(video).catch(() => []);
        if (stop.signal.aborted) return;
        const code = seen.map((b) => barcodeOf(b.rawValue)).find(Boolean) ?? null;
        if (code && code === last && code !== asked) {   // the same twice in a row: read right; asked once
          asked = code;
          look(code);
        }
        last = code;
        timer = setTimeout(tick, LOOK_MS);
      };
      tick();
    } catch (e) {
      off();
      if (stop.signal.aborted) return;
      console.warn('[food] camera', e);
      box.hidden = true;
      say(t('food.scan.noCamera'));
    }
  };
  // 4.1, the Android app: Google's scanner opens over the sheet at once, and again with the button; the number is typed
  // when the rider goes back, when it does not work, and while the phone still fetches it (once)
  let scanning = false;
  const scanHere = async () => {
    if (busy || scanning) return;
    scanning = true;
    err.show(null);
    say('');
    const seen = await ctx.phone.scan();
    scanning = false;
    if (stop.signal.aborted) return;
    const code = barcodeOf(seen?.code ?? '');
    if (code) look(code);
    else if (seen?.code) err.show('food.scan.bad');
    else if (!seen) say(t('food.scan.noCamera'));
    else if (seen.loading) say(t('food.scan.loading'));
  };
  const app = ctx.phone?.canScan?.() === true;
  const again = app ? h('button', { class: 'btn btn--ghost btn--block', type: 'button', dataset: { fk: 'scan-again' }, onClick: scanHere },
    icon('camera'), h('span', null, t('food.scan.open'))) : null;
  const scans = canScan(ctx);
  const find = h('button', { class: 'btn btn--primary btn--xl', type: 'button', dataset: { fk: 'scan-look' }, onClick: typed }, icon('search'),
    h('span', null, t('food.scan.look')));
  const close = foodSheet(ctx, h('div', { class: 'food-form fam-food' }, box, again,
    h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, t('food.scan.number')), input), err.el, status, unknown, offCredit(),
    app && h('p', { class: 'food-credit' }, t('food.scan.google'))),   // Google asks that people are told (docs/health/food.md)
  { title: t('food.scan'), initialFocus: again ?? (scans ? find : input),   // the keyboard would cover the camera's picture
    onClose: () => {
      stop.abort();
      off();
    },
    actions: find }, back);
  if (scans) camera();
  else if (app) scanHere();
  return close;
}
