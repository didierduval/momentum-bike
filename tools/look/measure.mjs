// What is wrong with the layout on screen, measured in the page itself: no picture, no opinion. One function that runs in
// the page (app.mjs sends its text there), so it may use nothing from outside.

/**
 * The faults of the page, or of the sheet on top of it:
 *   sideways  the page, or a part that scrolls up and down, also moves sideways
 *   outside   a control (or a text) that begins or ends outside the window, with nothing to scroll it in
 *   hidden    one of `must` is not in the window without scrolling: the big buttons of a ride, a walk, a workout
 *   cut       a text that ends in "…" or at the edge of its box
 *   wide      what is written or drawn in a control is wider or taller than the control, or runs out of its card
 *             or tile, or over its column into the next (8 px are the usual gap)
 * @param {{ must?: string[], allow?: { sel: string, kinds: string[] }[] }} [o] allow: the known exceptions (exceptions.mjs)
 * @returns {{ faults: { kind: string, at: string, text: string, by: string }[], used: number[] }} used: which exceptions took something away
 */
export function measure({ must = [], allow = [] } = {}) {
  const W = innerWidth, H = innerHeight;
  const faults = [], used = new Set();
  const style = (e) => getComputedStyle(e);
  const shown = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest('[inert], .u-sr');
  const root = [...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog]')].filter((e) => shown(e) && e.getBoundingClientRect().height).at(-1) ?? document.body;
  const label = (e) => e.tagName.toLowerCase() + [...e.classList].slice(0, 2).map((c) => `.${c}`).join('') + (e.dataset.fk ? `[${e.dataset.fk}]` : '');
  const words = (e) => (e.innerText || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const add = (kind, e, by, text = words(e)) => {
    const i = allow.findIndex((x) => x.kinds.includes(kind) && e.closest(x.sel));
    if (i >= 0) used.add(i); else if (!faults.some((f) => f.at === label(e) && f.text === text)) faults.push({ kind, at: label(e), text, by });
  };
  /** The nearest part around `e` that can be scrolled on this axis. */
  const scroller = (e, axis) => {
    for (let p = e.parentElement; p; p = p.parentElement) {
      if (/auto|scroll/.test(style(p)[`overflow${axis}`]) && (axis === 'X' ? p.scrollWidth > p.clientWidth + 1 : p.scrollHeight > p.clientHeight + 1)) return p;
      if (style(p).position === 'fixed') return null;
    }
    return null;
  };
  /** Where the writing itself is: an element's own text, without its boxes. */
  const written = (e) => {
    const range = document.createRange(), out = [];
    for (const n of e.childNodes) if (n.nodeType === 3 && n.textContent.trim()) { range.selectNodeContents(n); out.push(...range.getClientRects()); }
    return out.filter((r) => r.width > 0.5);
  };

  /** The box around `e` whose edge cuts off this writing. */
  const clip = (e, r) => {
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      if (!/hidden|clip/.test(style(p).overflowX)) continue;
      const b = p.getBoundingClientRect();
      if ((r.left < b.left - 1 && b.left > 1) || (r.right > b.right + 1 && b.right < W - 1)) return p;
    }
    return null;
  };

  const painted = (e) => { const s = style(e); return s.backgroundImage !== 'none' || !/, 0\)$|^transparent$/.test(s.backgroundColor) || parseFloat(s.borderRightWidth) > 0; };
  /** The card, the tile or the pill that `e` lies on, and how far `r` runs out of it sideways. */
  const card = (e, r) => {
    for (let p = e.parentElement; p && p !== root && p !== document.body; p = p.parentElement) {
      if (/absolute|fixed/.test(style(p).position) || /auto|scroll/.test(style(p).overflowX)) return null;
      const b = p.getBoundingClientRect();
      if (painted(p) && b.width > 2) return { p, over: Math.max(b.left - r.left, r.right - b.right) };
    }
    return null;
  };

  if (document.documentElement.scrollWidth > W + 1) add('sideways', document.body, `${document.documentElement.scrollWidth} px in ${W}`, '');
  const all = [...root.querySelectorAll('*')].filter((e) => !e.parentElement.closest('svg') && shown(e));
  for (const e of all) {
    const s = style(e);
    if (/auto|scroll/.test(s.overflowY) && /auto|scroll/.test(s.overflowX) && e.scrollHeight > e.clientHeight + 1 && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > W / 2) add('sideways', e, `${e.scrollWidth} px in ${e.clientWidth}`, '');
    const texts = written(e);
    if ((texts.length || painted(e)) && !/absolute|fixed/.test(s.position)) {
      const box = texts.length && !painted(e) ? { left: Math.min(...texts.map((x) => x.left)), right: Math.max(...texts.map((x) => x.right)) } : e.getBoundingClientRect();
      const on = !/hidden|clip/.test(s.overflowX) && card(e, box);
      if (on && on.over > 1) add('wide', e, `${Math.round(on.over)} px over the edge of ${label(on.p)}`);
      else if (s.display !== 'inline' && !/hidden|clip/.test(s.overflowX) && box.right > e.getBoundingClientRect().right + 8) add('wide', e, `${Math.round(box.right - e.getBoundingClientRect().right)} px over its own column`);
    }
    if (!texts.length || (e.clientWidth <= 1 && s.position === 'absolute')) continue;   // one pixel: words for a screen reader
    if (/hidden|clip/.test(s.overflowX) && e.clientWidth && e.scrollWidth > e.clientWidth + 2) add('cut', e, `${e.scrollWidth} px in ${e.clientWidth}`);
    else if (/hidden|clip/.test(s.overflowY) && e.clientHeight && e.scrollHeight > e.clientHeight + 4) add('cut', e, `${e.scrollHeight} px high in ${e.clientHeight}`);
    if (scroller(e, 'X')) continue;
    const r = { left: Math.min(...texts.map((x) => x.left)), right: Math.max(...texts.map((x) => x.right)) };
    const edge = clip(e, r);
    if (edge) add('cut', e, `${Math.round(r.right - r.left)} px in ${Math.round(edge.getBoundingClientRect().width)}, the edge of ${label(edge)}`);
    else if (r.left < -1 || r.right > W + 1) add('outside', e, `${Math.round(r.left)} to ${Math.round(r.right)} of ${W}`);
  }

  for (const c of root.querySelectorAll('button, a[href], input, select, textarea, summary, [role=button], [role=tab], [role=switch], [role=radio]')) {
    const r = c.getBoundingClientRect();
    if (!r.width || !r.height || !shown(c)) continue;
    if ((r.left < -1 || r.right > W + 1) && !scroller(c, 'X')) add('outside', c, `${Math.round(r.left)} to ${Math.round(r.right)} of ${W}`);
    if ((r.top < -1 || r.bottom > H + 1) && !scroller(c, 'Y') && document.documentElement.scrollHeight <= H + 1) add('outside', c, `${Math.round(r.top)} to ${Math.round(r.bottom)} of ${H} down`);
    let l = r.left, right = r.right, t = r.top, b = r.bottom, air = 0;
    for (const e of [c, ...c.querySelectorAll('*')]) {
      if (e.parentElement.closest('svg') || !shown(e) || (e !== c && scroller(e, 'X') && c.contains(scroller(e, 'X')))) continue;
      // a text that ends in "…" is measured as if it were whole: it is a 'cut' already
      const clipped = (p) => p !== c.parentElement && (/hidden|clip/.test(style(p).overflowX) || clipped(p.parentElement));
      const box = e.tagName.toLowerCase() === 'svg' ? [e.getBoundingClientRect()] : clipped(e) ? [] : written(e);
      if (box.length) air = Math.max(air, parseFloat(style(e).fontSize) / 5);
      for (const x of box) if (x.width) { l = Math.min(l, x.left); right = Math.max(right, x.right); t = Math.min(t, x.top); b = Math.max(b, x.bottom); }
    }
    const x = Math.max(r.left - l, right - r.right), y = Math.max(r.top - t, b - r.bottom);
    // a big number's line is taller than its ink: up and down, a fifth of the letter's size is air
    if (x > 1) add('wide', c, `${Math.round(x)} px over the edge`); else if (y > 4 + air) add('wide', c, `${Math.round(y)} px over the edge, up or down`);
  }

  for (const sel of must) {
    const e = [...document.querySelectorAll(sel)].find((x) => shown(x) && x.getBoundingClientRect().height);
    const r = e?.getBoundingClientRect();
    if (!e) faults.push({ kind: 'hidden', at: sel, text: '', by: 'not there at all' });
    else if (r.top < -1 || r.bottom > H + 1 || r.left < -1 || r.right > W + 1) add('hidden', e, `${Math.round(r.top)} to ${Math.round(r.bottom)} of ${H} down`);
  }
  return { faults, used: [...used] };
}
