// The page that sets up the plans (admin/, 4.11, ARCHITECTURE §10 D75, §13). It works on a draft of config/plans.json in
// this browser: the matrix of features and plans, prices, trial, promotions, partners with their link and QR code.
// checkPlans() (js/core/levels.js, the app's own rules) finds the mistakes. "Try on this device" hands the draft to the
// Momentum of this browser (localStorage, the same site); "Save the file" gives the new config/plans.json. No server, no
// secret, nothing that reaches anybody else.

import { COUNTED, PERIODS, checkPlans, cleanCode, dayOf, levelsInOrder, offerFor, planLink, plansText, rankOf, runs, yearSaves } from '../js/core/levels.js';
import { encodeQr, qrPath } from '../js/core/qr.js';
import { changesOf, isPlansShape } from './draft.js';

const FILE = '../config/plans.json';
const DRAFT = 'momentum.plans.draft';
const LEVEL_KEY = 'momentum.level';      // js/ui/levels.js
const TRY_KEY = 'momentum.plans.try';
const APP = new URL('../', location.href).href;
const PARTS = [['features', 'Features'], ['prices', 'Prices'], ['promotions', 'Promotions'], ['partners', 'Partners'], ['file', 'File']];

const $ = (id) => document.getElementById(id);
const svg = (name, attrs) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};
const icon = (name) => {
  const pic = svg('svg', { class: 'ic', 'aria-hidden': 'true' });
  pic.append(svg('use', { href: `#i-${name}` }));
  return pic;
};
/** el('div', { class, on: { click }, … }, ...children): text is always text, never HTML. */
function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || (v === false && !k.startsWith('aria-'))) continue;
    if (k === 'on') for (const [type, fn] of Object.entries(v)) node.addEventListener(type, fn);
    else if (k === 'checked' || k === 'value' || k === 'disabled' || k === 'selected') node[k] = v;
    else node.setAttribute(k, v === true && !k.startsWith('aria-') ? '' : String(v));
  }
  node.append(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false));
  return node;
}
const store = (key, value) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch { return false; }
};
const stored = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };

let live = null;        // the file as it is published
let draft = null;
let past = [];
let part = PARTS.some(([id]) => `#${id}` === location.hash) ? location.hash.slice(1) : 'features';

const keep = () => store(DRAFT, plansText(draft) === plansText(live) ? null : JSON.stringify(draft));

/** Change the draft; a field that is being typed in is not drawn again until it is left. */
function change(fn, { draw = true, step = true } = {}) {
  if (step) past = [...past.slice(-99), JSON.stringify(draft)];
  fn(draft);
  keep();
  if (draw) render();
  else status();
}

function status(said = null) {
  const { errors, warnings } = checkPlans(draft);
  const state = $('state');
  state.textContent = said ?? (errors.length ? `${errors.length} mistake${errors.length > 1 ? 's' : ''}`
    : plansText(draft) === plansText(live) ? 'As published' : 'Draft, only here');
  state.className = `state${errors.length ? ' bad' : said ? ' ok' : ''}`;
  $('try').disabled = errors.length > 0;
  $('undo').disabled = !past.length;
  $('mistakes')?.replaceChildren(...[[errors, 'mistakes'], [warnings, 'mistakes warn']].filter(([list]) => list.length)
    .map(([list, cls]) => el('div', { class: cls }, el('ul', {}, list.map((m) => el('li', {}, el('b', {}, m.at), ` · ${m.text}`))))));
}

const money = (v) => {
  try { return new Intl.NumberFormat('en', { style: 'currency', currency: draft.currency }).format(v); } catch { return String(v); }
};
const field = (label, input, cls = '') => el('label', { class: `f ${cls}` }, label, input);
const number = (v) => { const s = String(v).trim().replace(',', '.'); return s && Number.isFinite(Number(s)) ? Number(s) : null; };
/** One undo step for a whole visit to a field, not one a letter. */
const text = (value, put, props = {}) => {
  let begun = false;
  return el('input', { type: 'text', value: value ?? '', ...props, on: {
    input: (e) => { change(() => put(e.target.value), { draw: false, step: !begun }); begun = true; },
    change: () => render(),
  } });
};
const num = (value, put, props = {}) => text(value, (v) => put(number(v)), { inputmode: 'decimal', ...props });
const day = (value, put) => el('input', { type: 'date', value: value ?? '', on: { change: (e) => change(() => put(e.target.value)) } });
const check = (label, checked, put, k) => el('label', { class: 'check' },
  el('input', { type: 'checkbox', checked, 'data-k': k, on: { change: (e) => change(() => put(e.target.checked)) } }), label);
const pick = (options, value, put, k) => el('select', { 'data-k': k, on: { change: (e) => change(() => put(e.target.value)) } },
  options.map(([v, label]) => el('option', { value: v, selected: v === value }, label)));
const toggle = (list, id, on) => (on ? [...new Set([...list, id])] : list.filter((x) => x !== id));
const sold = () => levelsInOrder(draft).filter((l) => l.price && l.id !== 'free');
const PERIOD_NAME = { month: 'Month', year: 'Year' };

// ---- the parts -----------------------------------------------------------------------------------------------------

/** One row a feature; a tap on a plan's cell makes it the first plan that has it. */
function features() {
  const levels = levelsInOrder(draft);
  const cell = (f, l) => {
    const has = rankOf(draft, l.id) >= rankOf(draft, f.level);
    return el('td', {}, el('button', { type: 'button', 'aria-pressed': String(has), class: l.id === f.level ? 'first' : null, 'data-k': `${f.id}/${l.id}`,
      'aria-label': `${f.name.en}, ${l.name.en}`, on: { click: () => change(() => {
        f.level = l.id;
        if (l.id === 'free') delete f.limit;
      }) } }, has ? icon('check') : el('span', { class: 'dot' })));
  };
  const few = (f) => el('td', { class: 'few' }, f.level !== 'free' && COUNTED.includes(f.id) && num(f.limit, (v) => { if (v === null) delete f.limit; else f.limit = v; },
    { class: 'limit', inputmode: 'numeric', 'aria-label': `${f.name.en}, how many before ${f.level}`, 'data-k': `limit/${f.id}` }));
  return el('section', { class: 'card matrix' },
    el('p', { class: 'soft' }, 'Tap the first plan that has it; the higher ones have it too. “Before” is how many are allowed below that plan.'),
    el('table', {},
      el('thead', {}, el('tr', {}, el('th', {}), levels.map((l) => el('th', { scope: 'col' }, l.name.en)), el('th', { scope: 'col' }, 'Before'))),
      el('tbody', {}, draft.groups.flatMap((g) => [
        el('tr', { class: 'group' }, el('th', { colspan: levels.length + 2, scope: 'colgroup' }, g.name.en)),
        ...draft.features.filter((f) => f.group === g.id).map((f) => el('tr', { 'data-feature': f.id },
          el('th', { scope: 'row' }, el('span', { class: 'name' }, icon(f.icon), el('span', {}, f.name.en, f.soon && el('small', {}, 'Not in the app yet')))),
          f.always ? el('td', { colspan: levels.length + 1 }, el('span', { class: 'lock' }, 'Always free')) : [levels.map((l) => cell(f, l)), few(f)])),
      ]))));
}

function prices() {
  return [
    el('div', { class: 'cards' }, levelsInOrder(draft).filter((l) => l.id !== 'free').map((l) => el('section', { class: 'card' },
      el('div', { class: 'card__head' }, el('h2', {}, l.name.en), el('span', { class: 'tag' }, l.price ? `Year −${yearSaves(draft, l.id)}%` : 'On request')),
      l.price && el('div', { class: 'fields' }, PERIODS.map((p) => field(`${PERIOD_NAME[p]}, ${draft.currency}`, num(l.price[p], (v) => { l.price[p] = v; }, { 'data-k': `price/${l.id}/${p}` }))),
        l.people > 1 && field('People', num(l.people, (v) => { l.people = v; }, { inputmode: 'numeric', 'data-k': `people/${l.id}` })))))),
    el('section', { class: 'card', style: 'margin-top:12px' }, el('h2', {}, 'Trial'), el('div', { class: 'fields' },
      field('Plan', pick(sold().map((l) => [l.id, l.name.en]), draft.trial.level, (v) => { draft.trial.level = v; }, 'trial/level')),
      field('Days', num(draft.trial.days, (v) => { draft.trial.days = v; }, { inputmode: 'numeric', 'data-k': 'trial/days' })))),
  ];
}

/** Which plans and periods a promotion or a partner counts for. */
const reach = (x) => [
  el('div', { class: 'row wide' }, sold().map((l) => check(l.name.en, x.levels.includes(l.id), (on) => { x.levels = toggle(x.levels, l.id, on); }, `${x.id}/${l.id}`))),
  el('div', { class: 'row wide' }, PERIODS.map((p) => check(PERIOD_NAME[p], x.periods.includes(p), (on) => { x.periods = toggle(x.periods, p, on); }, `${x.id}/${p}`))),
];
/** What somebody pays with it. */
function outcome(x, promo) {
  const only = { ...draft, promotions: promo ? [{ ...x, on: true }] : [], partners: promo ? [] : [{ ...x, on: true }] };
  if (!checkPlans(only).ok) return null;
  const now = promo ? new Date(`${x.from}T12:00`).getTime() : Date.now();
  const out = x.levels.flatMap((id) => x.periods.map((p) => [id, p, offerFor(only, id, p, { now, code: x.code })]))
    .filter(([, , o]) => o && o.price < o.was);
  return el('p', { class: 'soft wide' }, out.map(([id, p, o]) => `${draft.levels.find((l) => l.id === id).name.en} ${PERIOD_NAME[p].toLowerCase()} ${money(o.price)}`).join(' · '));
}
const codeField = (x, label) => field(label, text(x.code, (v) => { x.code = cleanCode(v) ?? (v.trim() ? v.trim().toUpperCase() : null); },
  { autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false' }));
const freeId = (base, list) => { let id = base; for (let i = 2; list.some((x) => x.id === id); i += 1) id = `${base}-${i}`; return id; };
const remove = (list, x) => el('button', { type: 'button', class: 'plain', on: { click: () => change(() => { list.splice(list.indexOf(x), 1); }) } }, 'Remove');

function promotions() {
  const today = dayOf(Date.now());
  const add = () => change(() => {
    draft.promotions.push({ id: freeId('promo', draft.promotions), on: false, code: null, levels: ['plus'], periods: ['year'], percent: 20, from: today,
      to: dayOf(Date.now() + 30 * 86_400_000), banner: { en: '20% off', fr: '−20 %', de: '20 % weniger' } });
  });
  const when = (x) => (runs(x, Date.now()) ? 'Runs now' : !x.on ? 'Off' : x.from > today ? `From ${x.from}` : 'Over');
  return [
    el('div', { class: 'cards' }, draft.promotions.map((x) => el('section', { class: 'card' },
      el('div', { class: 'card__head' }, el('h2', {}, x.banner.en || x.id), el('span', { class: `tag${runs(x, Date.now()) ? ' on' : ''}` }, when(x))),
      el('div', { class: 'fields' },
        el('div', { class: 'wide row' }, check('On', x.on, (on) => { x.on = on; }, `${x.id}/on`)),
        field('First day', day(x.from, (v) => { x.from = v; })), field('Last day', day(x.to, (v) => { x.to = v; })),
        field('What', pick([['percent', 'Percent off'], ['price', 'Fixed price']], x.price ? 'price' : 'percent', (v) => {
          if (v === 'percent') { delete x.price; x.percent = 20; } else { delete x.percent; x.price = { month: 2.99, year: 19.99 }; }
        }, `${x.id}/what`)),
        x.price ? PERIODS.filter((p) => x.periods.includes(p)).map((p) => field(PERIOD_NAME[p], num(x.price[p], (v) => { x.price[p] = v; })))
          : field('Percent', num(x.percent, (v) => { x.percent = v; }, { inputmode: 'numeric' })),
        codeField(x, 'Code (empty: all)'), reach(x),
        ['en', 'fr', 'de'].map((l) => field(`Banner ${l.toUpperCase()}`, text(x.banner[l], (v) => { x.banner[l] = v; }), 'wide')), outcome(x, true)),
      remove(draft.promotions, x)))),
    el('p', {}, el('button', { type: 'button', on: { click: add } }, '+ Promotion')),
  ];
}

/** A link's QR code, dark on white. */
function qr(link) {
  const code = encodeQr(link);
  const n = code.size + 8;
  const pic = svg('svg', { viewBox: `0 0 ${n} ${n}`, role: 'img', 'aria-label': 'QR code of the link', 'shape-rendering': 'crispEdges' });
  pic.append(svg('rect', { width: n, height: n, fill: '#fff' }), svg('path', { d: qrPath(code), fill: '#000' }));
  return pic;
}

function partners() {
  const add = () => change(() => {
    const id = freeId('partner', draft.partners);
    draft.partners.push({ id, on: true, name: 'New partner', code: id.toUpperCase().replace(/[^A-Z0-9]/g, ''), percent: 10, levels: sold().map((l) => l.id), periods: ['year'] });
  });
  return [
    el('div', { class: 'cards' }, draft.partners.map((x) => {
      const link = planLink(APP, { code: x.code, ref: x.id });
      const pic = qr(link);
      return el('section', { class: 'card' },
        el('div', { class: 'card__head' }, el('h2', {}, x.name), el('span', { class: `tag${x.on ? ' on' : ''}` }, x.on ? 'On' : 'Off')),
        el('div', { class: 'fields' },
          el('div', { class: 'wide row' }, check('On', x.on, (on) => { x.on = on; }, `${x.id}/on`)),
          field('Name', text(x.name, (v) => { x.name = v; })), codeField(x, 'Code'),
          field('Percent off', num(x.percent, (v) => { x.percent = v; }, { inputmode: 'numeric' })), reach(x), outcome(x, false)),
        el('div', { class: 'row' }, el('div', { class: 'qr' }, pic), el('div', { class: 'partner__do' },
          el('button', { type: 'button', on: { click: () => copy(link) } }, 'Copy link'),
          el('button', { type: 'button', on: { click: () => save(`momentum-${x.id}.svg`, new XMLSerializer().serializeToString(pic), 'image/svg+xml') } }, 'Save QR code'))),
        el('p', { class: 'link' }, link), remove(draft.partners, x));
    })),
    el('p', {}, el('button', { type: 'button', on: { click: add } }, '+ Partner')),
  ];
}

const replace = (d, next) => { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, next); };

function file() {
  const input = el('input', { type: 'file', accept: '.json,application/json', hidden: true, 'aria-label': 'A plans file', on: { change: async () => {
    const [f] = input.files;
    if (!f) return;
    try {
      const raw = JSON.parse(await f.text());
      if (!isPlansShape(raw)) throw new Error('shape');   // small mistakes can be put right here, another kind of file cannot
      change((d) => replace(d, raw));
    } catch { status('That is not a plans file'); }
  } } });
  const out = (give) => () => {
    change((d) => { d.updated = dayOf(Date.now()); }, { step: false });
    give(plansText(draft));
  };
  const ok = checkPlans(draft).ok;
  return [
    el('section', { class: 'card' },
      el('p', { class: 'soft' }, 'The saved file goes into the project as config/plans.json. With the next release everybody has it.'),
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'main', disabled: !ok, on: { click: out((s) => save('plans.json', s, 'application/json')) } }, 'Save the file'),
        el('button', { type: 'button', disabled: !ok, on: { click: out(copy) } }, 'Copy it'),
        el('button', { type: 'button', on: { click: () => input.click() } }, 'Open a file'), input,
        el('button', { type: 'button', class: 'plain', on: { click: () => change((d) => replace(d, structuredClone(live))) } }, 'Back to the published one'))),
    el('section', { class: 'card' }, el('h2', {}, 'Changes'), el('ul', {}, changesOf(live, draft, money).map((x) => el('li', {}, x)))),
  ];
}

/** A download; the Android app's page has no download here (its bridge is the app's), so the text is copied instead. */
function save(name, body, type) {
  if (window.MomentumNative) { copy(body); return; }
  const url = URL.createObjectURL(new Blob([body], { type }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  status('Saved');
}
async function copy(body) {
  try {
    await navigator.clipboard.writeText(body);
    status('Copied');
  } catch {   // no clipboard here: the text, selected
    const area = el('textarea', { readonly: true, rows: '4', 'aria-label': 'Text to copy' });
    area.value = body;
    $('main').prepend(area);
    area.select();
  }
}

/** The Momentum of this browser takes the draft at once; it starts as Free when nobody chose a plan to test yet. */
function tryHere() {
  if (!checkPlans(draft).ok) return;
  if (!store(TRY_KEY, JSON.stringify(draft))) { status('This browser keeps nothing'); return; }
  const test = stored(LEVEL_KEY) ?? {};
  if (!test.hold) store(LEVEL_KEY, JSON.stringify({ ...test, hold: { as: 'free', since: Date.now() } }));
  status('The app has it');
  if (!$('open')) $('try').after(el('a', { id: 'open', href: '../#/plan' }, 'Open'));
}

function render() {
  const key = document.activeElement?.dataset?.k;
  $('tabs').replaceChildren(...PARTS.map(([id, label]) => el('button', { type: 'button', 'aria-current': String(id === part), 'data-k': `tab/${id}`, on: { click: () => {
    part = id;
    history.replaceState(null, '', `#${id}`);
    render();
    scrollTo(0, 0);
  } } }, label)));
  $('main').replaceChildren(...[el('div', { id: 'mistakes' }), { features, prices, promotions, partners, file }[part]()].flat(3).filter(Boolean));
  if (key) document.querySelector(`[data-k="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  status();
}

/** The app's own icons, from its page. */
async function sprite() {
  const html = await (await fetch('../index.html')).text();
  const pics = new DOMParser().parseFromString(html, 'text/html').querySelector('symbol')?.closest('svg');
  if (pics) $('sprite').append(document.importNode(pics, true));
}

async function start() {
  sprite().catch(() => {});
  live = await (await fetch(FILE, { cache: 'no-cache' })).json();
  const kept = stored(DRAFT);
  draft = isPlansShape(kept) ? kept : structuredClone(live);
  $('undo').addEventListener('click', () => {
    if (!past.length) return;
    draft = JSON.parse(past.at(-1));
    past = past.slice(0, -1);
    keep();
    render();
  });
  $('try').addEventListener('click', tryHere);
  const head = document.querySelector('.top');   // the table's head sticks under the page's
  const fit = () => document.documentElement.style.setProperty('--head', `${head.offsetHeight}px`);
  new ResizeObserver(fit).observe(head);
  render();
}

start().catch((err) => {
  console.error(err);
  $('main').replaceChildren(el('p', { class: 'mistakes' }, 'config/plans.json could not be loaded. Reload the page.'));
});
