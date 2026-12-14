// What every flyer, picture and film shares: the colours, the logo, the app's icons, the figures and a phone.
import { readFileSync } from 'node:fs';
import { figureById } from '../../js/figure/poses.js';
import { keyPhases, svg } from '../../js/figure/rig.js';

const sprite = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

export const COLOURS = { bg: '#0A0C10', card: '#14171E', text: '#F3F5F9', soft: '#A8AFBD', a: '#FF8A4C', b: '#FF2E93', food: '#FFB25C', water: '#5CC8FF', fast: '#C79BFF', supp: '#7EE0A8',
  weight: '#FF9AA8', height: '#9DB6FF', ok: '#2FD37A' };

/** All of the app's icons as one hidden sprite (use: <svg class="ic"><use href="#i-drop"/></svg>). */
export const SPRITE = `<svg style="position:absolute;width:0;height:0"><defs>${[...sprite.matchAll(/<symbol id="i-.*?<\/symbol>/gs)].map((m) => m[0]).join('')}<linearGradient id="g-brand" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF8A4C"/><stop offset="1" stop-color="#FF2E93"/></linearGradient></defs></svg>`;
export const ic = (name, style = '') => `<svg class="ic"${style ? ` style="${style}"` : ''}><use href="#i-${name}"/></svg>`;
export const LOGO = '<img class="mark" src="assets/icons/icon.svg" alt="">';

/** One figure standing still. @param {string} id @param {number|'clear'} [u] */
export function figure(id, u = 'clear') {
  const fig = figureById(id);
  return svg(id, u === 'clear' ? keyPhases(fig).clear : u);
}

/** The site's own style, dark whatever the phone says, and what print needs. */
export const CSS = `${readFileSync(new URL('../../site/site.css', import.meta.url), 'utf8').replace(/@media \(prefers-color-scheme: light\) \{[\s\S]*?\n\}\n/, '').replace(/@media \((max-width|prefers-reduced)[\s\S]*$/, '')}
*, ::before { animation: none !important; } html, body { background: var(--bg); -webkit-print-color-adjust: exact; print-color-adjust: exact; overflow: visible; }
.mark { width: 1.5em; height: 1.5em; } .brand { display: flex; align-items: center; gap: .5em; font-weight: 800; letter-spacing: -.02em; }
.phone img { width: 100%; }`;
export const LIGHT = `:root { --bg: #FFFFFF; --card: #F2F4F7; --card2: #E9EDF2; --line: rgb(17 20 27 / .12); --text: #11141B; --soft: #4A5160; --brand: #B8124F; --track: #E1E5EB;
  --food: #E07B0B; --water: #0A7DC0; --fast: #7F45C6; --supp: #1C8A50; --weight: #C73F55; --height: #2F53BF; --measures: #0B6B62; --ok: #17753F;
  --c-fig: #232A36; --c-fig-far: #7D8494; --c-stage: #F2F4F7; --c-outline: #737B8C; --c-line-strong: rgb(17 20 27 / .16); --glow: .10; color-scheme: light; }`;
