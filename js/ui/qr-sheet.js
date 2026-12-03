// The QR code sheet (2.3.3; PLAN §1.6 item 25, UX §9.32): a link drawn as a QR code, dark on white with its quiet
// zone in both themes, so a friend standing next to you scans it with their camera. Opened beside Share: a workout
// page's ⋯ (js/ui/share.js showWorkoutQr) and the send sheet of a challenge or a result (js/ui/friend-challenge.js).
// The matrix comes from js/core/qr.js; it is drawn as one SVG path, crisp at any size.

import { t } from './strings.js';
import { encodeQr, qrPath } from '../core/qr.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const QUIET = 4;

/**
 * The SVG of a link's QR code, or null when the link is too long for version 25.
 * @param {string} link
 * @param {Document} [doc]
 * @returns {SVGSVGElement|null}
 */
export function qrSvg(link, doc = globalThis.document) {
  const qr = encodeQr(link);
  if (!qr) return null;
  const n = qr.size + 2 * QUIET;
  const el = (name, attrs) => {
    const node = doc.createElementNS(SVG_NS, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };
  const svg = el('svg', { viewBox: `0 0 ${n} ${n}`, class: 'qr-code', role: 'img', 'aria-label': t('qr.alt'),
    'shape-rendering': 'crispEdges', 'data-qr-size': qr.size, 'data-qr-version': qr.version });
  svg.append(el('rect', { width: n, height: n, fill: '#FFFFFF' }), el('path', { d: qrPath(qr, QUIET), fill: '#000000' }));
  return svg;
}

/**
 * Open the QR sheet of a link ("Scan to open"); a link too long for a QR code says so in a toast.
 * @param {object} ctx
 * @param {{ title: string, link: string }} what title: the workout's or the challenge's name
 * @returns {Function|null} the sheet's close
 */
export function openQrSheet(ctx, { title, link }) {
  const svg = qrSvg(link);
  if (!svg) {
    ctx?.ui?.toast?.(t('qr.tooLong'), { kind: 'warn' });
    return null;
  }
  const h = ctx.dom.h;
  let close = () => {};
  close = (ctx.ui?.sheet ?? ctx.dom.sheet)([
    h('p', { class: 'share-lead' }, title),
    h('div', { class: 'qr-tile', dataset: { fk: 'qr-tile' } }, svg),
    h('p', { class: 'share-hint qr-hint' }, t('qr.lead')),
  ], { title: t('qr.title'), cls: 'sheet--share sheet--qr',
    actions: [h('button', { class: 'btn btn--primary', type: 'button', onClick: () => close('done') },
      t('common.done'))] });
  return close;
}
