// 2.15.0 the race as a picture (UX §7.58): the running track (one lap = the raced lap, the race distance or the past
// ride), two bars, or the gap line, for a lap race or a ride race; the maths is js/ride/race-view.js. You are the
// brand colour, the lap (or ride) you race the info colour. A tap shows the next picture (the caller saves
// settings.ride.raceView); the choice is also in the Race each lap sheet.

import * as dom from './dom.js';
import { t } from './strings.js';
import { distance as fmtDistance } from '../core/format.js';
import { gapDistance } from '../ride/ghost.js';
import { gapPath, stadium, stadiumArc, stadiumPath, stadiumPoint } from '../ride/race-view.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const k of kids) el.append(k);
  return el;
};
const setAttr = (el, k, v) => { if (el.getAttribute(k) !== String(v)) el.setAttribute(k, String(v)); };
const setText = (el, s) => { if (el.textContent !== s) el.textContent = s; };

/**
 * The gap in words: "120 m ahead" / "0.05 km behind" / "Level" (the race's own rounding: what rounds to 0 is level).
 * @param {number} gapM + = you ahead
 * @param {'metric'|'imperial'} units
 */
export function raceGapText(gapM, units = 'metric') {
  const g = gapDistance(gapM, units);
  if (g.zero) return t('raceFig.level');
  return t(gapM > 0 ? 'raceFig.ahead' : 'raceFig.behind', { gap: g.text });
}

/**
 * The picture, one element whose content follows the chosen view.
 * @param {{ onTap?: () => void }} [opts] onTap: the picture was tapped (show the next one)
 * @returns {{ el: HTMLElement, update: (model: object|null, env: { view: string, units: string, other: string,
 *   whole?: 'lap'|'race' }) => void }}
 */
export function createRaceFigure({ onTap } = {}) {
  const keyYou = dom.h('span', { class: 'racefig__key racefig__key--you' }, t('raceFig.you'));
  const keyOther = dom.h('span', { class: 'racefig__key racefig__key--other' });
  const legend = dom.h('div', { class: 'racefig__legend', 'aria-hidden': 'true' }, keyYou, keyOther);
  const el = dom.h('div', { class: 'racefig', role: 'img', tabindex: '0', hidden: true, title: t('raceFig.tapHint') });
  let view = null;
  let parts = null;

  function build(v) {
    parts = v === 'bars' ? bars() : v === 'gap' ? gapLine() : track();
    el.replaceChildren(parts.el, legend);
    el.dataset.view = v;
    view = v;
  }

  function update(model, { view: v = 'track', units = 'metric', other = '', whole = 'lap' } = {}) {
    if (!model) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    if (v !== view) build(v);
    parts.update(model, { units, other, whole });
    setText(keyOther, other);
    const you = fmtDistance(model.youM, units);
    const them = fmtDistance(model.ghostM, units);
    setAttr(el, 'aria-label', t('raceFig.aria', { you: `${you.value} ${you.unit}`, other, them: `${them.value} ${them.unit}`,
      gap: raceGapText(model.gapM, units) }));
  }

  const tap = () => onTap?.();
  el.addEventListener('click', tap);
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    tap();
  });
  return { el, update };
}

// ---- the running track ---------------------------------------------------------------------------------------------

function track() {
  const W = 300;
  const H = 140;
  const s = stadium(W, H, 16);
  const lane = svg('path', { class: 'racefig__lane', d: stadiumPath(s) });
  const line = svg('line', { class: 'racefig__line', x1: s.cx - s.l / 2, x2: s.cx - s.l / 2, y1: s.cy + s.r - 11, y2: s.cy + s.r + 11 });
  const mine = svg('path', { class: 'racefig__arc' });
  const other = svg('circle', { class: 'racefig__dot racefig__dot--other', r: 7.5 });
  const you = svg('circle', { class: 'racefig__dot racefig__dot--you', r: 8.5 });
  const gap = svg('text', { class: 'racefig__gap', x: s.cx, y: s.cy - 2, 'text-anchor': 'middle' });
  const pct = svg('text', { class: 'racefig__pct', x: s.cx, y: s.cy + 20, 'text-anchor': 'middle' });
  const el = svg('svg', { class: 'racefig__svg', viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' },
    lane, mine, line, other, you, gap, pct);
  return {
    el,
    update(m, { units, whole }) {
      setAttr(mine, 'd', stadiumArc(m.you, s));
      const g = stadiumPoint(m.ghost, s);
      const y = stadiumPoint(m.you, s);
      setAttr(other, 'cx', g.x.toFixed(1));
      setAttr(other, 'cy', g.y.toFixed(1));
      setAttr(you, 'cx', y.x.toFixed(1));
      setAttr(you, 'cy', y.y.toFixed(1));
      setText(gap, raceGapText(m.gapM, units));
      setText(pct, t(whole === 'race' ? 'raceFig.pctRace' : 'raceFig.pctLap', { n: Math.round(Math.max(0, m.you) * 100) }));
    },
  };
}

// ---- two bars ------------------------------------------------------------------------------------------------------

function bars() {
  const row = (cls, label) => {
    const fill = dom.h('i', { class: `racefig__fill ${cls}` });
    const value = dom.h('b', { class: 'racefig__val' });
    const name = dom.h('span', { class: 'racefig__name' }, label);
    return { el: dom.h('div', { class: 'racefig__row' }, name, dom.h('span', { class: 'racefig__bar' }, fill), value),
      fill, value, name };
  };
  const a = row('racefig__fill--you', t('raceFig.you'));
  const b = row('racefig__fill--other', '');
  const gap = dom.h('p', { class: 'racefig__gaptext' });
  const el = dom.h('div', { class: 'racefig__bars' }, a.el, b.el, gap);
  const put = (r, f, m, units) => {
    r.fill.style.width = `${(Math.min(1, Math.max(0, f)) * 100).toFixed(1)}%`;
    const d = fmtDistance(m, units);
    setText(r.value, `${d.value} ${d.unit}`);
  };
  return {
    el,
    update(m, { units, other }) {
      put(a, m.you, m.youM, units);
      put(b, m.ghost, m.ghostM, units);
      setText(b.name, other);
      setText(gap, raceGapText(m.gapM, units));
    },
  };
}

// ---- the gap over the lap / ride -----------------------------------------------------------------------------------

function gapLine() {
  const W = 300;
  const H = 110;
  const GUTTER = 58;   // the scale's labels sit left of the plot, so the line never runs into them
  const zero = svg('line', { class: 'racefig__zero', x1: 6, x2: W - GUTTER - 6 });
  const path = svg('path', { class: 'racefig__gapline' });
  const plot = svg('g', { transform: `translate(${GUTTER} 0)` }, zero, path);
  const top = svg('text', { class: 'racefig__axis', x: GUTTER - 4, y: 14, 'text-anchor': 'end' });
  const bottom = svg('text', { class: 'racefig__axis', x: GUTTER - 4, y: H - 6, 'text-anchor': 'end' });
  const chart = svg('svg', { class: 'racefig__svg', viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' }, plot, top, bottom);
  const now = dom.h('p', { class: 'racefig__gaptext' });
  const el = dom.h('div', { class: 'racefig__gapfig' }, chart, now);
  return {
    el,
    update(m, { units }) {
      const g = gapPath(m.series, W - GUTTER, H);
      setAttr(zero, 'y1', g.zeroY);
      setAttr(zero, 'y2', g.zeroY);
      setAttr(path, 'd', g.d);
      const scale = gapDistance(g.max, units).text;
      setText(top, `+${scale}`);
      setText(bottom, `−${scale}`);
      setText(now, raceGapText(m.gapM, units));
    },
  };
}
