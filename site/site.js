// The website's only script: the plans from ../config/plans.json, the moving figures, and a partner's code kept from page
// to page until it reaches the app. It stores nothing and sends nothing.

const lang = document.documentElement.lang;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const base = new URL(lang === 'en' ? '../' : '../../', location.href);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== false) n.setAttribute(k, v === true ? '' : v);
  n.append(...kids.filter((k) => k !== null && k !== false));
  return n;
};

// ---- a partner's link: …/site/?code=CLUB20&ref=club --------------------------------------------------------------------
const given = new URLSearchParams(location.search);
const keep = new URLSearchParams();
for (const k of ['code', 'ref']) {
  const v = given.get(k);
  if (v && /^[\w-]{1,32}$/.test(v)) keep.set(k, v);
}
if (keep.size) {
  for (const a of document.querySelectorAll('[data-keep]')) a.search = keep;
  // a code opens the app's plans with it; a name alone (a flyer's) is only carried along here
  if (keep.has('code')) for (const a of document.querySelectorAll('[data-app]')) a.hash = `#/plan?${keep}`;
}

// ---- the app's icons: the few the plans need, from the app's own page -------------------------------------------------
let sheet = null;
const needIcons = async (names) => {
  sheet ??= fetch(new URL('index.html', base)).then((r) => r.text()).then((html) => new DOMParser().parseFromString(html, 'text/html'));
  const from = await sheet.catch(() => null);
  const defs = document.querySelector('.sprite defs');
  for (const name of names) {
    const s = !document.getElementById(`i-${name}`) && from?.getElementById(`i-${name}`);
    if (s) defs.append(document.importNode(s, true));
  }
};
const icon = (name) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  svg.setAttribute('class', 'ic');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
};

// ---- the plans --------------------------------------------------------------------------------------------------------
const say = (o) => o?.[lang] ?? o?.en ?? '';

function drawPlans(box, plans) {
  const full = box.dataset.plans === 'full';
  const w = JSON.parse(box.dataset.words);
  const t = (k, vars = {}) => w[k].replace(/\{(\w+)\}/g, (m, v) => vars[v] ?? m);
  const money = new Intl.NumberFormat({ en: 'en-IE', fr: 'fr-FR', de: 'de-DE' }[lang], { style: 'currency', currency: plans.currency });
  const levels = [...plans.levels].sort((a, b) => a.rank - b.rank);
  const feature = new Map(plans.features.map((f) => [f.id, f]));
  const rank = (id) => levels.find((l) => l.id === id)?.rank ?? 0;
  const tryLevel = levels.find((l) => l.id === plans.trial?.level);
  const switcher = el('div', { class: 'switch', role: 'group', 'aria-label': t('billing') });
  const list = el('div', { class: 'levels' });
  let period = 'year';

  const price = (l) => {
    if (!l.price) return el('p', { class: 'price' }, el('b', {}, t('request')), el('small'));
    const v = l.price[period];
    return el('p', { class: 'price' }, el('b', {}, v === 0 ? money.format(0).replace(/[.,]00/, '') : money.format(v)),
      v === 0 ? el('small') : el('small', {}, t(`per.${period}`), period === 'year' ? ` ${t('per.monthly', { price: money.format(v / 12) })}` : ''));
  };
  const draw = () => {
    switcher.replaceChildren(...['year', 'month'].map((p) => {
      const b = el('button', { type: 'button', 'aria-pressed': String(p === period) }, t(p));
      b.addEventListener('click', () => { period = p; draw(); switcher.querySelector('[aria-pressed="true"]').focus(); });
      return b;
    }));
    list.replaceChildren(...levels.filter((l) => full || l.price).map((l) => el('section', { class: `level${l === tryLevel ? ' level--try' : ''}` },
      el('h3', {}, icon(l.icon), say(l.name)), price(l), el('p', {}, say(l.line)),
      el('ul', {}, ...(l.top ?? []).map((id) => feature.get(id)).filter(Boolean).map((f) => el('li', {}, icon(f.icon), el('span', {}, say(f.name), f.id === 'friends' && box.dataset.friends === 'soon' ? ` · ${t('soon')}` : '')))),
      l.rank === 0 ? startLink(t('start.short')) : el('b', { class: 'tag' }, t('soon')))));
  };
  const startLink = (words) => {
    const a = el('a', { class: 'btn btn--brand btn--sm', href: new URL(`#/hi?l=${lang}`, base) }, words);
    if (keep.has('code')) a.hash = `#/plan?${keep}`;
    return a;
  };
  draw();
  box.replaceChildren(switcher, list);
  if (tryLevel && plans.trial.days > 0) box.append(el('p', { class: 'trial' }, icon(tryLevel.icon), t('plans.trial', { days: plans.trial.days, level: say(tryLevel.name) })));
  if (full) box.append(matrix(box, plans, levels, rank, t));
}

function matrix(box, plans, levels, rank, t) {
  const cell = (f, l) => {
    if (l.rank >= rank(f.level)) return el('td', {}, icon('check'), el('span', { class: 'vh' }, t('yes')));
    // a level below that has a little of it
    if (Number.isFinite(f.limit)) return el('td', {}, t('upto', { n: f.limit }));
    return el('td', {}, el('span', { 'aria-hidden': 'true' }, '·'), el('span', { class: 'vh' }, t('no')));
  };
  const rows = plans.groups.flatMap((g) => {
    const of = plans.features.filter((f) => f.group === g.id);
    return of.length === 0 ? [] : [el('tbody', {}, el('tr', { class: 'group' }, el('th', { colspan: levels.length + 1, scope: 'rowgroup' }, say(g.name))),
      ...of.map((f) => el('tr', {}, el('th', { scope: 'row' }, icon(f.icon), say(f.name), (f.soon === true || (box.dataset.friends === 'soon' && f.id.startsWith('friends'))) ? el('b', { class: 'tag', style: 'margin-left:8px' }, t('soon')) : null),
        ...levels.map((l) => cell(f, l)))))];
  });
  return el('div', { class: 'matrix' }, el('table', {}, el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, el('span', { class: 'vh' }, t('feature'))),
    ...levels.map((l) => el('th', { scope: 'col' }, say(l.name))))), ...rows));
}

const boxes = [...document.querySelectorAll('[data-plans]')];
if (boxes.length) {
  fetch(new URL('config/plans.json', base), { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(async (plans) => {
    const full = boxes.some((b) => b.dataset.plans === 'full');
    const tops = new Set(plans.levels.flatMap((l) => l.top ?? []));
    await needIcons(new Set(['check', ...plans.levels.map((l) => l.icon), ...plans.features.filter((f) => full || tops.has(f.id)).map((f) => f.icon)]));
    for (const b of boxes) drawPlans(b, plans);
  }).catch((err) => {
    console.warn('plans', err);
    for (const b of boxes) b.replaceChildren(el('p', { class: 'note' }, JSON.parse(b.dataset.words).noplans));
  });
}

// ---- the figures: the app's own drawings, moving while they are on the screen ---------------------------------------------
const moves = [...document.querySelectorAll('[data-fig]')];
if (moves.length && !calm.matches) {
  const seen = new Set();
  let rig = null;
  let running = false;
  const load = () => Promise.all([import(new URL('js/figure/rig.js', base)), import(new URL('js/figure/poses.js', base))]).then(([r, p]) => {
    rig = new Map(moves.map((m) => {
      const fig = p.figureById(m.dataset.fig);
      const g = m.querySelector('svg > g');
      const uid = m.querySelector('linearGradient').id.slice(0, -1);
      const vb = r.fit(fig);
      return [m, (now) => {
        const els = r.frame(fig, (now / (fig.dur ?? 3000)) % 1, uid, vb);
        if (g.children.length !== els.length) { g.innerHTML = r.markup(els); return; }
        els.forEach((e, i) => { for (const k in e.a) if (g.children[i].getAttribute(k) !== String(e.a[k])) g.children[i].setAttribute(k, e.a[k]); });
      }];
    }));
  });
  let last = 0;
  const step = (now) => {
    if (seen.size === 0 || calm.matches) { running = false; return; }
    if (now - last > 30) { last = now; for (const m of seen) rig.get(m)(now); }
    requestAnimationFrame(step);
  };
  const eye = new IntersectionObserver(async (list) => {
    for (const e of list) if (e.isIntersecting) seen.add(e.target); else seen.delete(e.target);
    if (seen.size === 0 || running) return;
    running = true;
    try {
      if (!rig) await load();
      requestAnimationFrame(step);
    } catch (err) { console.warn('figures', err); }   // the still pictures stay
  }, { rootMargin: '80px' });
  for (const m of moves) eye.observe(m);
}
