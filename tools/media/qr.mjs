// A QR code as an SVG picture, made by the app's own encoder (js/core/qr.js).
import { encodeQr, qrPath } from '../../js/core/qr.js';

/** @param {string} text @param {{ dark?: string, light?: string }} [o] light 'none': no background */
export function qrSvg(text, { dark = '#0A0C10', light = '#fff' } = {}) {
  const qr = encodeQr(text);
  const s = qr.size + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges">${light === 'none' ? '' : `<path fill="${light}" d="M0 0h${s}v${s}H0z"/>`}<path fill="${dark}" d="${qrPath(qr)}"/></svg>\n`;
}
