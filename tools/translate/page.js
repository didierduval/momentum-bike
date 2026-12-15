// The translation page of Momentum (tools/translate/): every text of js/i18n/en.js with its German and French side by
// side, where the app uses it (context.json, made by build-context.mjs), the language check's suggestions
// (suggestions.json) and fast editing. Changes wait in this browser (localStorage `momentum.translate.v1`) until they
// are saved: served by tools/translate/serve.mjs, "Save to the files" writes them into js/i18n/*.js; anywhere else
// (the live site, a single file made by bundle.mjs) "Download changes" makes a small file for apply.mjs. The app's
// translate mode (?translate=1, dev/translate-mode.js) reads and writes the same store, so a change shows there too.

import { marks, placeholders, scanDictionary, textProblem } from './dict-file.mjs';
import { fixTypography } from './typography.mjs';

const LANGS = ['en', 'de', 'fr'];
const STORE = 'momentum.translate.v1';
const LIVE = 'https://didierduval.github.io/momentum-bike/';
const BUNDLE = globalThis.TRANSLATE_DATA ?? null;
const APP = BUNDLE || location.protocol === 'file:' ? LIVE : new URL('../../', location.href).href;
const CHUNK = 120;

const S = {
  files: { en: new Map(), de: new Map(), fr: new Map() },
  order: [],
  meta: new Map(),       // key → { section, note }
  ctx: null,
  inTests: new Set(),
  inSpec: new Set(),
  blocks: new Map(),     // `${file}|${fn}` → [{ key, line }]
  sugs: new Map(),       // key → suggestions
  questions: [],
  edits: { en: {}, de: {}, fr: {} },
  base: {},              // `${lang}|${key}` → the file's text when the edit began
  decided: {},           // suggestion id → 'accepted' | 'edited' | 'rejected' | 'other'
  by: '',
  view: ['en', 'de', 'fr'],
  focus: 'de',           // the language Enter edits
  f: { q: '', area: '', show: 'all', level: '' },
  rows: [],
  cur: -1,
  rendered: 0,
  editing: null,
  canSave: false,
  volatile: false,
  hay: new Map(),
};

// ---- small helpers --------------------------------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'html') el.innerHTML = v;
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** A text as HTML with its {placeholders}, [ ] / ** marks and special spaces made visible. */
function fmt(s) {
  return esc(s)
    .replace(/\{[A-Za-z0-9_]+\}/g, '<span class="ph">$&</span>')
    .replace(/\*\*|\[|\]/g, '<span class="mk">$&</span>')
    .replace(/\u202F/g, '<span class="sp" title="narrow no-break space (U+202F)">\u202F</span>')
    .replace(/\u00A0/g, '<span class="sp" title="no-break space (U+00A0)">\u00A0</span>')
    .replace(/\u00AD/g, '<span class="shy" title="soft hyphen: the word may break here">-</span>');
}
const fold = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const area = (key) => key.split('.')[0];
const text = (lang, key) => (Object.hasOwn(S.edits[lang], key) ? S.edits[lang][key] : S.files[lang].get(key) ?? '');
const isChanged = (lang, key) => Object.hasOwn(S.edits[lang], key) && S.edits[lang][key] !== S.files[lang].get(key);
const plural = (n, one, many) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

let toastTimer = 0;
function toast(msg, ms = 4000) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

// ---- storage --------------------------------------------------------------------------------------------------------

function loadStore() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (!raw || typeof raw !== 'object') return;
    for (const l of LANGS) S.edits[l] = raw.edits?.[l] && typeof raw.edits[l] === 'object' ? { ...raw.edits[l] } : {};
    S.base = raw.base && typeof raw.base === 'object' ? raw.base : {};
    S.decided = raw.decided && typeof raw.decided === 'object' ? raw.decided : {};
    S.by = typeof raw.by === 'string' ? raw.by : '';
  } catch {
    S.volatile = true;
  }
}

function saveStore() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ v: 1, edits: S.edits, base: S.base, decided: S.decided, by: S.by, at: Date.now() }));
  } catch {
    S.volatile = true;
  }
  updateBanner();
  updateChanges();
}

// The app's translate mode (another tab) writes the same store: take its changes when it does.
window.addEventListener('storage', (e) => {
  if (e.key !== STORE || S.editing) return;
  loadStore();
  for (const key of S.order) S.hay.delete(key);
  refreshVisibleRows();
  updateChanges();
});

// ---- loading ------------------------------------------------------------------------------------------------------

async function getText(path) {
  const r = await fetch(path, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.text();
}
const getJson = (path) => fetch(path, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

async function loadFiles() {
  const texts = BUNDLE?.files ?? Object.fromEntries(await Promise.all(LANGS.map(async (l) => [l, await getText(`../../js/i18n/${l}.js`)])));
  const order = [];
  for (const lang of LANGS) {
    const { entries, problems } = scanDictionary(texts[lang]);
    if (problems.length) console.warn(`[translate] ${lang}.js`, problems);
    S.files[lang] = new Map(entries.map((e) => [e.key, e.value]));
    if (lang === 'en') for (const e of entries) { order.push(e.key); S.meta.set(e.key, { section: e.section, note: e.note }); }
  }
  S.order = order;
  S.hay.clear();
}

async function load() {
  loadStore();
  const [ctx, sug, ping] = await Promise.all([
    BUNDLE ? BUNDLE.context : getJson('context.json'),
    BUNDLE ? BUNDLE.suggestions : getJson('suggestions.json'),
    BUNDLE || location.protocol === 'file:' ? null : getJson('/__translate/ping'),
    loadFiles(),
  ]);
  S.canSave = Boolean(ping?.save);
  S.ctx = ctx;
  if (ctx) {
    S.inTests = new Set(ctx.inTests ?? []);
    S.inSpec = new Set(ctx.inSpec ?? []);
    for (const [key, uses] of Object.entries(ctx.uses ?? {})) {
      for (const [fi, line, fn] of uses) {
        const b = `${fi}|${fn}`;
        if (!S.blocks.has(b)) S.blocks.set(b, []);
        S.blocks.get(b).push({ key, line });
      }
    }
  }
  for (const item of sug?.items ?? []) {
    if (!S.sugs.has(item.key)) S.sugs.set(item.key, []);
    S.sugs.get(item.key).push(item);
  }
  S.questions = sug?.questions ?? [];
  const help = $('help-questions');
  if (help && S.questions.length) {
    help.replaceChildren(h('h3', {}, 'Questions for the glossary'),
      h('p', {}, 'The check left these open: the same word should mean the same thing everywhere. Your answer decides which suggestions to accept.'),
      h('ul', {}, S.questions.map((q) => h('li', {}, q))));
  }
}

// ---- suggestions and warnings ----------------------------------------------------------------------------------------

function openSugs(key, lang) {
  const cur = text(lang, key);
  return (S.sugs.get(key) ?? []).filter((s) => s.lang === lang && !S.decided[s.id] && s.new !== cur
    && (!S.f.level || s.level === S.f.level));
}
const decidedSugs = (key) => (S.sugs.get(key) ?? []).filter((s) => S.decided[s.id]);
const rowOpen = (key) => S.view.some((l) => openSugs(key, l).length);

function warnings(key, lang, t) {
  const out = [];
  const en = text('en', key);
  const file = S.files[lang].get(key);
  if (!t.trim()) out.push(['err', 'Empty: the app would show nothing here']);
  if (lang === 'en') {
    const fileEn = S.files.en.get(key);
    if (placeholders(t) !== placeholders(fileEn) || marks(t) !== marks(fileEn)) out.push(['warn', 'The {placeholders} or [ ] / ** marks differ from the saved English: German and French must follow']);
    if (t !== file && S.inSpec.has(key)) out.push(['info', 'Saving also updates docs/UX_SPEC.md, which quotes this text']);
  } else {
    const p = textProblem(key, t, en);
    if (p) out.push(['err', `Will not save: ${p}`]);
    const short = en.length <= 32;
    if (short && t.length > Math.max(en.length * 1.6, en.length + 8)) out.push(['warn', `Much longer than the English (${t.length} letters, English ${en.length}): it may not fit a button or tab`]);
  }
  if (t !== file && S.inTests.has(key)) out.push(['info', 'A test names this key: run npm test after saving']);
  return out;
}

// ---- filtering ------------------------------------------------------------------------------------------------------

function hay(key) {
  let s = S.hay.get(key);
  if (!s) {
    s = fold(`${key}\n${text('en', key)}\n${text('de', key)}\n${text('fr', key)}`);
    S.hay.set(key, s);
  }
  return s;
}

function matches(key) {
  const f = S.f;
  if (f.area && area(key) !== f.area) return false;
  if (f.show === 'open' && !rowOpen(key)) return false;
  if (f.show === 'changed' && !LANGS.some((l) => isChanged(l, key))) return false;
  if (f.show === 'done' && !decidedSugs(key).length) return false;
  if (f.show === 'unused' && S.ctx?.uses?.[key]) return false;
  if (f.show !== 'open' && f.level && !(S.sugs.get(key) ?? []).some((s) => s.level === f.level && S.view.includes(s.lang))) return false;
  if (f.q) {
    const words = fold(f.q).split(/\s+/).filter(Boolean);
    const hs = hay(key);
    if (!words.every((w) => hs.includes(w))) return false;
  }
  return true;
}

function applyFilter(keepKey) {
  stopEdit(true);
  const before = keepKey ?? S.rows[S.cur];
  S.rows = S.order.filter(matches);
  S.cur = -1;
  S.rendered = 0;
  const list = $('list');
  list.textContent = '';
  list.style.setProperty('--cols', S.view.length);
  if (!S.rows.length) list.append(h('p', { class: 'more' }, 'No text matches.'));
  renderMore();
  updateCount();
  writeUrl();
  const i = before ? S.rows.indexOf(before) : -1;
  if (i >= 0) select(i, true);
  else renderSide();
}

// ---- rendering ------------------------------------------------------------------------------------------------------

let lastSection = null;

function renderMore(upTo = 0) {
  const list = $('list');
  list.querySelector('.more.sentinel')?.remove();
  const end = Math.min(S.rows.length, Math.max(S.rendered + CHUNK, upTo + 1));
  if (S.rendered === 0) lastSection = null;
  const frag = document.createDocumentFragment();
  for (let i = S.rendered; i < end; i++) {
    const key = S.rows[i];
    const section = S.meta.get(key)?.section ?? '';
    if (section !== lastSection) {
      frag.append(h('div', { class: 'sechead', title: section }, section || ' '));
      lastSection = section;
    }
    frag.append(rowEl(key, i));
  }
  S.rendered = end;
  list.append(frag);
  if (S.rendered < S.rows.length) {
    const more = h('div', { class: 'more sentinel' }, `${(S.rows.length - S.rendered).toLocaleString('en')} more…`);
    list.append(more);
    observer.observe(more);
  }
}

const observer = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { observer.unobserve(e.target); renderMore(); }
}, { root: null, rootMargin: '600px' });

function whereLine(key) {
  const uses = S.ctx?.uses?.[key];
  if (!S.ctx) return '';
  if (!uses?.length) return 'not found in the code';
  const pages = new Set();
  for (const [fi] of uses) for (const p of S.ctx.pages[fi] ?? []) pages.add(p);
  const hint = keyHint(key);
  const list = [...pages];
  const shown = list.length > 4 ? `${list.slice(0, 3).map((p) => `#/${p}`).join(' ')} +${list.length - 3}` : list.map((p) => (p === 'app' ? 'app' : `#/${p}`)).join(' ');
  return [hint, shown].filter(Boolean).join(' · ');
}

/** What the key's name says about where it shows. */
function keyHint(key) {
  const [a, b] = key.split('.');
  if (a === 'tour') return `walkthrough${b && b !== 'first' ? ` of #/${b}` : ''}`;
  if (a === 'rel') return 'What’s new';
  if (a === 'say' || key.endsWith('.voice')) return 'spoken';
  if (a === 'ex') return 'exercise';
  if (a === 'diag') return 'diagnostics';
  return '';
}

function rowEl(key, i) {
  const row = h('div', { class: `row${i === S.cur ? ' cur' : ''}`, 'data-key': key, 'data-i': i });
  const tags = [];
  if (S.inTests.has(key)) tags.push(h('span', { class: 'tag', title: 'A test names this key' }, 'test'));
  row.append(h('div', { class: 'key' }, key, h('span', { class: 'where' }, whereLine(key)), tags));
  for (const lang of S.view) row.append(cellEl(key, lang));
  return row;
}

function cellEl(key, lang) {
  const t = text(lang, key);
  const cell = h('div', { class: `cell${isChanged(lang, key) ? ' changed' : ''}`, 'data-lang': lang });
  cell.append(h('span', { class: 'lang' }, lang.toUpperCase()), h('div', { class: 'txt', html: fmt(t), title: 'Click to edit' }));
  if (isChanged(lang, key)) cell.append(h('div', { class: 'was', html: `was: <span class="old">${fmt(S.files[lang].get(key))}</span>` }));
  for (const [level, msg] of warnings(key, lang, t)) cell.append(h('div', { class: `warn ${level}` }, msg));
  for (const s of openSugs(key, lang)) cell.append(sugEl(s));
  return cell;
}

function sugEl(s, decided = '') {
  const extra = [s.by === 'rider' ? 'from the reviewer' : '', s.stale ? 'the text changed since the check' : ''].filter(Boolean).join(' · ');
  const why = h('div', { class: 'sug-why' }, h('b', {}, s.level), ` · ${s.kind}${extra ? ` · ${extra}` : ''} — ${s.why}`);
  const acts = decided
    ? h('div', { class: 'sug-acts' }, h('span', { class: 'empty' }, decided), h('button', { 'data-act': 'undo', type: 'button' }, 'Undo'))
    : h('div', { class: 'sug-acts' },
      h('button', { 'data-act': 'accept', type: 'button', title: 'Accept (a)' }, 'Accept'),
      h('button', { 'data-act': 'edit', type: 'button', title: 'Edit it first' }, 'Edit'),
      h('button', { 'data-act': 'reject', type: 'button', title: 'Reject (x)' }, 'Reject'));
  return h('div', { class: `sug ${s.level}${decided ? ' decided' : ''}`, 'data-id': s.id, 'data-lang': s.lang },
    h('div', { class: 'sug-new', html: fmt(s.new) }), why, acts);
}

function rowNode(key) {
  return $('list').querySelector(`.row[data-key="${CSS.escape(key)}"]`);
}

function refreshRow(key) {
  const old = rowNode(key);
  if (!old) return;
  const i = Number(old.dataset.i);
  old.replaceWith(rowEl(key, i));
  if (S.rows[S.cur] === key) renderSide();
}

function refreshVisibleRows() {
  for (const row of $('list').querySelectorAll('.row')) refreshRow(row.dataset.key);
}

// ---- the side panel ---------------------------------------------------------------------------------------------------

function neighbours(key) {
  const uses = S.ctx?.uses?.[key] ?? [];
  const prefix = key.split('.').slice(0, 2).join('.');
  const best = new Map();
  for (const [fi, line, fn] of uses.slice(0, 4)) {
    for (const n of S.blocks.get(`${fi}|${fn}`) ?? []) {
      if (n.key === key) continue;
      const d = Math.abs(n.line - line) + (n.key.startsWith(`${prefix}.`) || n.key.split('.').slice(0, 2).join('.') === prefix ? 0 : 1000);
      if (!best.has(n.key) || best.get(n.key) > d) best.set(n.key, d);
    }
  }
  return [...best].sort((a, b) => a[1] - b[1]).slice(0, 14).map(([k]) => k);
}

function appHref(route) {
  return `${APP}?translate=1#/${route === 'app' ? 'today' : route}`;
}

function renderSide() {
  const side = $('side');
  side.textContent = '';
  const key = S.rows[S.cur];
  if (!key) {
    side.append(h('p', { class: 'empty' }, 'Pick a text to see where the app uses it.'));
    if (S.questions.length) {
      side.append(h('h3', {}, 'Questions for the glossary'));
      side.append(h('ul', {}, S.questions.map((q) => h('li', {}, q))));
    }
    return;
  }
  const meta = S.meta.get(key) ?? {};
  side.append(h('h2', {}, key));
  if (meta.section) side.append(h('div', { class: 'section' }, meta.section));
  if (meta.note) side.append(h('div', { class: 'section' }, `Note in en.js: ${meta.note}`));

  side.append(h('h3', {}, 'Where'));
  const uses = S.ctx?.uses?.[key] ?? [];
  if (!S.ctx) side.append(h('p', { class: 'empty' }, 'No context.json next to this page.'));
  else if (!uses.length) side.append(h('p', { class: 'empty' }, 'Not found in the code. It may be old, or its key is put together in a way the scan does not see.'));
  else {
    const hint = keyHint(key);
    if (hint) side.append(h('p', { class: 'empty' }, `Shown as: ${hint}`));
    side.append(h('ul', {}, uses.slice(0, 8).map(([fi, line, fn, dyn]) => {
      const pages = S.ctx.pages[fi] ?? [];
      return h('li', {},
        h('code', {}, `${S.ctx.files[fi]}:${line}`), S.ctx.fns[fn] ? h('span', {}, ' in ', h('code', {}, `${S.ctx.fns[fn]}()`)) : '',
        dyn ? h('span', { class: 'dyn' }, ' · key built at run time') : '',
        h('div', { class: 'pages' }, pages.length > 6 ? `on many pages (shared code), e.g. ` : '', pages.slice(0, 6)
          .map((p) => h('a', { href: appHref(p), target: '_blank', rel: 'noopener', title: 'Open this page of the app in translate mode' }, p === 'app' ? 'whole app' : `#/${p}`))));
    })));
    if (uses.length > 8) side.append(h('p', { class: 'empty' }, `and ${uses.length - 8} more places`));
  }

  const near = neighbours(key);
  side.append(h('h3', {}, 'Next to it on the screen'));
  if (!near.length) side.append(h('p', { class: 'empty' }, 'No other text in the same part of the code.'));
  else {
    const lang = S.view.includes(S.focus) && S.focus !== 'en' ? S.focus : S.view.find((l) => l !== 'en') ?? 'en';
    side.append(h('ol', {}, near.map((k) => h('li', { class: 'nb', 'data-jump': k, title: 'Go to this text' },
      h('span', { class: 'nbk' }, k), h('span', { class: 'nbt', html: fmt(text(lang, k)) }),
      lang !== 'en' ? h('span', { class: 'nben', html: fmt(text('en', k)) }) : ''))));
  }

  side.append(h('h3', {}, 'All three languages'));
  side.append(h('div', { class: 'trio' }, LANGS.map((l) => h('div', {}, h('b', {}, l.toUpperCase()),
    h('span', { html: fmt(text(l, key)) }), isChanged(l, key) ? h('span', { class: 'dyn' }, ' (changed)') : ''))));

  const done = decidedSugs(key);
  if (done.length) {
    side.append(h('h3', {}, 'Decided suggestions'));
    for (const s of done) side.append(sugEl(s, `${s.lang.toUpperCase()}: ${S.decided[s.id]}`));
  }
}

// ---- selection and editing ----------------------------------------------------------------------------------------

function select(i, scroll) {
  if (i < 0 || i >= S.rows.length) return;
  if (i >= S.rendered) renderMore(i);
  $('list').querySelector('.row.cur')?.classList.remove('cur');
  S.cur = i;
  const row = rowNode(S.rows[i]);
  row?.classList.add('cur');
  if (scroll && row) row.scrollIntoView({ block: 'nearest' });
  renderSide();
  writeUrl();
}

function move(delta, editLang) {
  const i = Math.min(S.rows.length - 1, Math.max(0, S.cur + delta));
  select(i, true);
  if (editLang) startEdit(S.rows[i], editLang);
}

function nextOpen(delta) {
  for (let i = S.cur + delta; i >= 0 && i < S.rows.length; i += delta) {
    if (rowOpen(S.rows[i])) { select(i, true); return; }
  }
  toast(delta > 0 ? 'No more suggestions below.' : 'No more suggestions above.');
}

function autosize(ta) {
  ta.style.height = 'auto';
  ta.style.height = `${ta.scrollHeight + 2}px`;
}

function startEdit(key, lang, preset, sugId) {
  if (!S.view.includes(lang)) return;
  stopEdit(true);
  const i = S.rows.indexOf(key);
  if (i >= 0 && i !== S.cur) select(i, true);
  const cell = rowNode(key)?.querySelector(`.cell[data-lang="${lang}"]`);
  if (!cell) return;
  S.focus = lang === 'en' ? S.focus : lang;
  const ta = h('textarea', { class: 'ed', rows: 1, lang, spellcheck: 'true', 'aria-label': `${key} in ${lang}` });
  ta.value = preset ?? text(lang, key);
  cell.querySelector('.txt').replaceWith(ta);
  S.editing = { key, lang, ta, sugId };
  autosize(ta);
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
  const live = () => {
    autosize(ta);
    cell.querySelectorAll(':scope > .warn').forEach((w) => w.remove());
    for (const [level, msg] of warnings(key, lang, ta.value)) cell.insertBefore(h('div', { class: `warn ${level}` }, msg), ta.nextSibling);
  };
  ta.addEventListener('input', live);
  ta.addEventListener('keydown', onEditKey);
  ta.addEventListener('blur', () => setTimeout(() => { if (S.editing?.ta === ta && document.activeElement !== ta) stopEdit(true); }, 150));
}

function stopEdit(commit) {
  const e = S.editing;
  if (!e) return;
  S.editing = null;
  if (commit) {
    const value = e.ta.value.replace(/\s*\n\s*/g, ' ');
    if (value.trim()) {
      setText(e.key, e.lang, value);
      if (e.sugId) {
        const s = (S.sugs.get(e.key) ?? []).find((x) => x.id === e.sugId);
        if (s) decide(s, text(e.lang, e.key) === s.new ? 'accepted' : 'edited');
      }
    } else toast('An empty text is not kept.');
  }
  refreshRow(e.key);
}

function onEditKey(ev) {
  const e = S.editing;
  if (!e) return;
  if (ev.key === 'Escape') {
    ev.preventDefault();
    stopEdit(false);
  } else if (ev.key === 'Enter' && !ev.altKey && !ev.ctrlKey) {
    ev.preventDefault();
    const { lang } = e;
    stopEdit(true);
    move(ev.shiftKey ? -1 : 1, lang);
  } else if (ev.key === 'Tab') {
    ev.preventDefault();
    const { key, lang } = e;
    stopEdit(true);
    const j = S.view.indexOf(lang) + (ev.shiftKey ? -1 : 1);
    if (j >= 0 && j < S.view.length) startEdit(key, S.view[j]);
    else move(ev.shiftKey ? -1 : 1, S.view[ev.shiftKey ? S.view.length - 1 : 0]);
  } else if ((ev.key === 's' || ev.key === 'S') && (ev.ctrlKey || ev.metaKey)) {
    ev.preventDefault();
    stopEdit(true);
    saveOrDownload();
  }
}

function setText(key, lang, raw) {
  const value = lang === 'en' ? raw.trim() : fixTypography(lang, raw.trim());
  const file = S.files[lang].get(key);
  const id = `${lang}|${key}`;
  if (value === file) {
    delete S.edits[lang][key];
    delete S.base[id];
  } else {
    S.edits[lang][key] = value;
    if (!Object.hasOwn(S.base, id)) S.base[id] = file;
    if (value !== raw.trim()) toast(lang === 'fr' ? 'French spaces and quotes set right (« », before ; ! ? : %).' : 'German quotes set right („…“).', 2500);
  }
  S.hay.delete(key);
  saveStore();
}

function decide(s, how) {
  S.decided[s.id] = how;
  if (how === 'accepted' || how === 'edited') {
    for (const o of S.sugs.get(s.key) ?? []) if (o.lang === s.lang && o.id !== s.id && !S.decided[o.id]) S.decided[o.id] = 'other';
  }
  saveStore();
}

function accept(s) {
  setText(s.key, s.lang, s.new);
  decide(s, 'accepted');
  refreshRow(s.key);
  updateCount();
}

function reject(s) {
  decide(s, 'rejected');
  refreshRow(s.key);
  updateCount();
}

function undo(s) {
  const how = S.decided[s.id];
  delete S.decided[s.id];
  for (const o of S.sugs.get(s.key) ?? []) if (o.lang === s.lang && S.decided[o.id] === 'other') delete S.decided[o.id];
  if ((how === 'accepted') && text(s.lang, s.key) === s.new) {
    delete S.edits[s.lang][s.key];
    delete S.base[`${s.lang}|${s.key}`];
  }
  S.hay.delete(s.key);
  saveStore();
  refreshRow(s.key);
  updateCount();
}

function firstOpen(key) {
  const langs = [S.focus, ...S.view].filter((l, i, a) => S.view.includes(l) && a.indexOf(l) === i);
  for (const l of langs) {
    const s = openSugs(key, l)[0];
    if (s) return s;
  }
  return null;
}

const findSug = (id) => {
  const key = id.split('#')[0].split(':').slice(1).join(':');
  return (S.sugs.get(key) ?? []).find((s) => s.id === id);
};

// ---- saving, downloading, loading ---------------------------------------------------------------------------------

function changeSet() {
  const changes = [];
  for (const lang of LANGS) {
    for (const [key, to] of Object.entries(S.edits[lang])) {
      const file = S.files[lang].get(key);
      if (to !== file) changes.push({ lang, key, from: S.base[`${lang}|${key}`] ?? file, to });
    }
  }
  return { kind: 'momentum-texts', v: 1, made: new Date().toISOString(), by: S.by || undefined, changes, decided: S.decided };
}

function countChanges() {
  return LANGS.reduce((n, l) => n + Object.keys(S.edits[l]).filter((k) => isChanged(l, k)).length, 0);
}

async function saveToFiles() {
  const set = changeSet();
  if (!set.changes.length) { toast('Nothing to save.'); return; }
  let r;
  try {
    r = await fetch('/__translate/save', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(set) }).then((x) => x.json());
  } catch (err) {
    toast(`Saving failed: ${err.message}. Download the changes instead.`, 8000);
    return;
  }
  if (!r?.ok) { toast(`Saving failed: ${r?.error ?? 'no answer'}`, 8000); return; }
  await loadFiles();
  for (const lang of LANGS) {
    for (const [key, v] of Object.entries(S.edits[lang])) {
      if (S.files[lang].get(key) === v) { delete S.edits[lang][key]; delete S.base[`${lang}|${key}`]; }
    }
  }
  saveStore();
  applyFilter();
  toast(`${r.text}\nThen run: npm test`, 10000);
}

function download() {
  const set = changeSet();
  if (!set.changes.length && !Object.keys(S.decided).length) { toast('No changes yet.'); return; }
  const blob = new Blob([`${JSON.stringify(set, null, 1)}\n`], { type: 'application/json' });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '').replace(/^(\d{8})/, '$1-');
  const a = h('a', { href: URL.createObjectURL(blob), download: `momentum-texts-${stamp}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  toast(`Downloaded ${plural(set.changes.length, 'change', 'changes')}. Send the file to the rider.`);
}

const saveOrDownload = () => (S.canSave ? saveToFiles() : download());

async function loadChanges(file) {
  let set;
  try {
    set = JSON.parse(await file.text());
  } catch {
    toast('This file is not a changes file.');
    return;
  }
  if (set?.kind !== 'momentum-texts') { toast('This file is not a changes file of this page.'); return; }
  let n = 0;
  let moved = 0;
  for (const c of set.changes ?? []) {
    if (!LANGS.includes(c.lang) || !S.files[c.lang].has(c.key) || typeof c.to !== 'string') continue;
    const file = S.files[c.lang].get(c.key);
    if (file === c.to) continue;
    if (typeof c.from === 'string' && c.from !== file) moved += 1;
    S.edits[c.lang][c.key] = c.to;
    S.base[`${c.lang}|${c.key}`] = typeof c.from === 'string' ? c.from : file;
    S.hay.delete(c.key);
    n += 1;
  }
  for (const [id, how] of Object.entries(set.decided ?? {})) if (!S.decided[id]) S.decided[id] = how;
  saveStore();
  applyFilter();
  toast(`Loaded ${plural(n, 'change', 'changes')}${set.by ? ` from ${set.by}` : ''}.`
    + (moved ? ` ${plural(moved, 'text has', 'texts have')} changed in the files since: saving keeps the files' text for those.` : ''), 8000);
}

function discard() {
  const n = countChanges();
  if (!n) { toast('No changes.'); return; }
  if (!confirm(`Discard ${plural(n, 'change', 'changes')}? Your decisions on suggestions stay.`)) return;
  for (const l of LANGS) S.edits[l] = {};
  S.base = {};
  S.hay.clear();
  for (const [id, how] of Object.entries(S.decided)) if (how === 'accepted' || how === 'edited') delete S.decided[id];
  saveStore();
  applyFilter();
}

// ---- the header, the counts, the address --------------------------------------------------------------------------

function fillAreas() {
  const counts = new Map();
  for (const k of S.order) counts.set(area(k), (counts.get(area(k)) ?? 0) + 1);
  const sel = $('area');
  sel.textContent = '';
  sel.append(h('option', { value: '' }, `All areas (${counts.size})`));
  for (const [a, n] of [...counts].sort((x, y) => x[0].localeCompare(y[0]))) sel.append(h('option', { value: a }, `${a} (${n})`));
}

function updateCount() {
  let open = 0;
  for (const [key, list] of S.sugs) for (const s of list) if (S.view.includes(s.lang) && !S.decided[s.id] && s.new !== text(s.lang, key)) open += 1;
  $('count').textContent = `${plural(S.rows.length, 'text', 'texts')} shown · ${plural(open, 'suggestion', 'suggestions')} open`;
}

function updateChanges() {
  const n = countChanges();
  $('changes').textContent = n ? `${plural(n, 'change', 'changes')} not saved yet` : 'No changes';
}

function updateBanner() {
  const b = $('banner');
  const notes = [];
  if (S.volatile) notes.push('This browser does not keep your changes: download them before you close the page.');
  if (!S.canSave && !BUNDLE && location.protocol !== 'file:' && countChanges()) notes.push('Here the page cannot write the files: use “Download changes” and send the file to the rider.');
  b.hidden = !notes.length;
  b.textContent = notes.join(' ');
}

function readUrl() {
  const q = new URLSearchParams(location.search);
  const view = q.get('view') ?? BUNDLE?.view;   // a file made for one reviewer opens in their languages
  if (view && ['en,de,fr', 'en,de', 'en,fr'].includes(view)) S.view = view.split(',');
  for (const k of ['q', 'area', 'show', 'level']) if (q.get(k)) S.f[k] = q.get(k);
  S.focus = S.view.includes('de') ? 'de' : 'fr';
}

function writeUrl() {
  const q = new URLSearchParams();
  if (S.view.join(',') !== 'en,de,fr') q.set('view', S.view.join(','));
  for (const k of ['q', 'area', 'show', 'level']) if (S.f[k] && S.f[k] !== 'all') q.set(k, S.f[k]);
  const key = S.rows[S.cur];
  const url = `${location.pathname}${q.size ? `?${q}` : ''}${key ? `#${encodeURIComponent(key)}` : ''}`;
  history.replaceState(null, '', url);
}

// ---- events -------------------------------------------------------------------------------------------------------

function wire() {
  const debounced = (fn, ms) => { let t = 0; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; };
  $('q').value = S.f.q;
  $('q').addEventListener('input', debounced(() => { S.f.q = $('q').value.trim(); applyFilter(); }, 180));
  for (const id of ['area', 'show', 'level']) {
    $(id).value = S.f[id];
    $(id).addEventListener('change', () => { S.f[id] = $(id).value; applyFilter(); });
  }
  $('view').value = S.view.join(',');
  $('view').addEventListener('change', () => {
    S.view = $('view').value.split(',');
    if (!S.view.includes(S.focus)) S.focus = S.view[1];
    applyFilter();
    updateCount();
  });
  $('app-link').href = `${APP}?translate=1`;
  $('help-btn').addEventListener('click', () => $('help').showModal());
  $('by').value = S.by;
  $('by').addEventListener('change', () => { S.by = $('by').value.trim(); saveStore(); });
  $('save').hidden = !S.canSave;
  $('save').addEventListener('click', saveToFiles);
  $('download').addEventListener('click', download);
  $('load').addEventListener('change', () => { const f = $('load').files?.[0]; if (f) loadChanges(f); $('load').value = ''; });
  $('discard').addEventListener('click', discard);

  $('list').addEventListener('click', (ev) => {
    const row = ev.target.closest('.row');
    if (!row) return;
    const key = row.dataset.key;
    const act = ev.target.closest('button[data-act]');
    if (act) {
      const s = findSug(act.closest('.sug').dataset.id);
      if (!s) return;
      if (act.dataset.act === 'accept') accept(s);
      else if (act.dataset.act === 'reject') reject(s);
      else if (act.dataset.act === 'edit') startEdit(key, s.lang, s.new, s.id);
      else if (act.dataset.act === 'undo') undo(s);
      return;
    }
    const i = Number(row.dataset.i);
    if (i !== S.cur) select(i, false);
    const txt = ev.target.closest('.txt');
    if (txt) startEdit(key, txt.closest('.cell').dataset.lang);
  });
  $('side').addEventListener('click', (ev) => {
    const act = ev.target.closest('button[data-act]');
    if (act) {
      const s = findSug(act.closest('.sug').dataset.id);
      if (s && act.dataset.act === 'undo') undo(s);
      return;
    }
    const jump = ev.target.closest('[data-jump]')?.dataset.jump;
    if (!jump) return;
    let i = S.rows.indexOf(jump);
    if (i < 0) { S.f = { q: '', area: '', show: 'all', level: '' }; ['q', 'area', 'show', 'level'].forEach((id) => { $(id).value = S.f[id]; }); applyFilter(jump); return; }
    select(i, true);
  });

  document.addEventListener('keydown', (ev) => {
    if (S.editing) return;
    const inField = ev.target.closest?.('input, select, textarea, dialog');
    if ((ev.key === 's' || ev.key === 'S') && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); saveOrDownload(); return; }
    if (inField) {
      if (ev.key === 'Escape' && ev.target.id === 'q') ev.target.blur();
      if (ev.key === 'Enter' && ev.target.id === 'q') { ev.target.blur(); select(0, true); }
      return;
    }
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const key = S.rows[S.cur];
    const handled = {
      ArrowDown: () => move(1), j: () => move(1), ArrowUp: () => move(-1), k: () => move(-1),
      Enter: () => key && startEdit(key, S.focus), e: () => key && startEdit(key, S.focus),
      1: () => key && startEdit(key, 'en'), 2: () => key && startEdit(key, 'de'), 3: () => key && startEdit(key, 'fr'),
      a: () => { const s = key && firstOpen(key); if (s) accept(s); else toast('No open suggestion here.'); },
      x: () => { const s = key && firstOpen(key); if (s) reject(s); else toast('No open suggestion here.'); },
      n: () => nextOpen(1), p: () => nextOpen(-1),
      '/': () => $('q').focus(), '?': () => $('help').showModal(),
    }[ev.key];
    if (handled) { ev.preventDefault(); handled(); }
  });
  window.addEventListener('beforeunload', (ev) => {
    if (S.volatile && countChanges()) { ev.preventDefault(); ev.returnValue = ''; }
  });
}

// ---- start --------------------------------------------------------------------------------------------------------

try {
  readUrl();
  await load();
  fillAreas();
  wire();
  updateBanner();
  updateChanges();
  const hash = decodeURIComponent(location.hash.slice(1));
  applyFilter(S.files.en.has(hash) ? hash : undefined);
  if (S.cur < 0 && S.files.en.has(hash)) {
    S.f = { q: '', area: '', show: 'all', level: '' };
    applyFilter(hash);
  }
} catch (err) {
  console.error(err);
  $('list').textContent = '';
  $('list').append(h('p', { class: 'more' }, `The texts did not load: ${err.message}. Open this page through tools/translate/serve.mjs, the live site, or a single file made by bundle.mjs.`));
}
