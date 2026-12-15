// The copy engine of Momentum (UX_SPEC §9, lead decisions D10, D40): t() with {placeholders}, `.one` plurals,
// [optional parts] and **bold** marks, zone wording, insight sentences, explain sheets and spoken text. The English
// dictionary itself lives in js/i18n/en.js (2.0) and is re-exported here as STRINGS, so every importer and copy-deck
// test reads that one object. Pure (no DOM), runs in Node. Template syntax: `{name}` placeholder; `[ … ]` optional
// part, dropped when a placeholder inside has no value (null, '', '--', false; `true` keeps it and prints '');
// `**…**` bold (t() strips it, tParts() reports it). params.units === 'imperial' turns literal km → mi,
// km/h → mph, kg → lb (format.js supplies unit words for values). Voice variants live under `<key>.voice`.
// 2.0 (PLAN §6.1): a dev-only pseudo-locale — `?lang=qps` on a dev host — stretches and marks every displayed string.

import {
  DASH, LANG, decimal, isNum, fmtDuration, fmtInt, fmtMinutes, fmtSigned, distance, sayDuration, sayDistance,
  setTranslator,
} from '../core/format.js';
import { STRINGS as EN } from '../i18n/en.js';

const DICT = LANG === 'en' ? null : await loadDictionary(LANG);

/**
 * Every UI string, keyed as in UX_SPEC §9: in English the dictionary of js/i18n/en.js itself (2.0, D40); in French
 * and German (2.2, D41) a frozen copy with the language's texts laid over, so a missing key stays English.
 */
export const STRINGS = DICT ? Object.freeze(Object.assign({}, EN, pickStrings(EN, DICT))) : EN;

/** lastErrorCode (CONTRACT_CHANGES §2.1) → inline error key of the bike card (UX §5.1.3). */
export const ERROR_KEYS = Object.freeze({
  cancelled: 'err.cancelled',
  permission: 'err.permission',
  'permission-location': 'err.permissionLegacy',
  'bt-off': 'err.btOff',
  gatt: 'err.gatt',
  timeout: 'err.timeout',
  'no-service': 'err.noService',
});

// ---- template engine ------------------------------------------------------------------------------------

const BOLD = Symbol('bold');
const TOKEN_RE = /\*\*|\[|\]|\{([A-Za-z0-9_]+)\}/g;
const ABSENT = Object.freeze({ text: DASH, present: false });
const FLAG = Object.freeze({ text: '', present: true });
const NO_UNIT_SWAP = /^(unit\.|set\.units\.|set\.you\.units\.)/;
const templates = new Map();

/** Parse a template into nodes: literal strings, { ph }, { opt: nodes } and BOLD marks (cached). */
function parseTemplate(tpl) {
  let nodes = templates.get(tpl);
  if (nodes) return nodes;
  nodes = [];
  const stack = [nodes];
  let last = 0;
  for (const m of tpl.matchAll(TOKEN_RE)) {
    const top = stack[stack.length - 1];
    if (m.index > last) top.push(tpl.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[0] === '**') top.push(BOLD);
    else if (m[0] === '[') stack.push(pushOpt(top));
    else if (m[0] === ']') { if (stack.length > 1) stack.pop(); else top.push(']'); }
    else top.push({ ph: m[1] });
  }
  if (last < tpl.length) stack[stack.length - 1].push(tpl.slice(last));
  templates.set(tpl, nodes);
  return nodes;
}

function pushOpt(list) {
  const opt = [];
  list.push({ opt });
  return opt;
}

/**
 * Render nodes into `out` segments. Inside an optional part a placeholder without a value makes the whole
 * part disappear (returns false); outside, it prints its fallback text ('--' for null / undefined / NaN).
 */
function renderInto(nodes, ctx, out, optional) {
  for (const node of nodes) {
    if (typeof node === 'string') out.push({ text: ctx.literal(node) });
    else if (node === BOLD) out.push(BOLD);
    else if (node.opt) {
      const part = [];
      if (renderInto(node.opt, ctx, part, true)) out.push(...part);
    } else {
      const v = ctx.value(node.ph);
      if (optional && !v.present) return false;
      out.push({ text: v.text, param: node.ph });
    }
  }
  return true;
}

/** Segments → [{ text, bold, param? }] with BOLD marks applied and plain neighbours merged. */
function toParts(segments) {
  const parts = [];
  let bold = false;
  for (const s of segments) {
    if (s === BOLD) { bold = !bold; continue; }
    if (!s.text) continue;
    const prev = parts[parts.length - 1];
    if (prev && !prev.param && !s.param && prev.bold === bold) prev.text += s.text;
    else parts.push(s.param ? { text: s.text, bold, param: s.param } : { text: s.text, bold });
  }
  return parts;
}

/** Imperial words for the literal metric units of a template ("{n} km" → "{n} mi"). */
function swapUnits(text) {
  return text.replace(/\bkm\/h\b/g, 'mph').replace(/\bkm\b/g, 'mi').replace(/\bkg\b/g, 'lb');
}

function literalFor(key, units) {
  return units === 'imperial' && !NO_UNIT_SWAP.test(key) ? swapUnits : (s) => s;
}

/** Key with its `.one` variant when params.n is 1 and that variant exists (UX §9 plural rule). */
function pluralKey(key, params) {
  const n = params?.n;
  return isOneIn(LANG, n) && typeof STRINGS[`${key}.one`] === 'string' ? `${key}.one` : key;
}

function numText(n) {
  return decimal(Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2))));
}

const pluralRules = new Map();

/**
 * Whether a count takes the `.one` form in a language (2.2): English (as in 1.x) only for 1; French and German by
 * CLDR through Intl.PluralRules, made on first use — French counts 0 and 1 (and 1.5) as singular. A string count may
 * use either decimal symbol.
 * @param {'en'|'fr'|'de'} lang
 * @param {number|string|undefined} n
 */
export function isOneIn(lang, n) {
  if (lang !== 'fr' && lang !== 'de') return n === 1 || n === '1';
  const x = typeof n === 'string' && n.trim() !== '' ? Number(n.replace(',', '.')) : n;
  if (!isNum(x)) return false;
  if (!pluralRules.has(lang)) pluralRules.set(lang, new Intl.PluralRules(lang));
  return pluralRules.get(lang).select(x) === 'one';
}

const present = (text) => (text && text !== DASH ? { text, present: true } : ABSENT);

/** Display text of one param. Typed values: { sec }, { m }, { kcal }, { signed }, { key, params }. */
function displayValue(v, params) {
  if (v === true) return FLAG;
  if (v === false) return { text: '', present: false };
  if (typeof v === 'number') return isNum(v) ? { text: numText(v), present: true } : ABSENT;
  if (typeof v === 'string') return { text: v, present: v !== '' && v !== DASH };
  if (v && typeof v === 'object') return displayTyped(v, params);
  return ABSENT;
}

function displayTyped(v, params) {
  const units = params.units;
  if (typeof v.key === 'string') return present(t(v.key, { units, ...v.params }));
  if ('sec' in v) return isNum(v.sec) && v.sec >= 0 ? present(fmtDuration(v.sec)) : ABSENT;
  if ('m' in v) {
    if (!isNum(v.m) || v.m < 0) return ABSENT;
    const d = distance(v.m, units, { decimals: 1 });
    return present(`${d.value} ${d.unit}`);
  }
  if ('kcal' in v) return isNum(v.kcal) ? present(`${fmtInt(v.kcal)} ${STRINGS['unit.kcal']}`) : ABSENT;
  if ('signed' in v) return isNum(v.signed) ? present(fmtSigned(v.signed)) : ABSENT;
  return ABSENT;
}

/** Spoken text of one param: whole numbers, durations and distances in words (format.say*). */
function speechValue(v, params) {
  if (v === true) return FLAG;
  if (typeof v === 'number') return isNum(v) ? { text: fmtInt(v), present: true } : ABSENT;
  if (typeof v === 'string') return { text: v, present: v !== '' && v !== DASH };
  if (!v || typeof v !== 'object') return ABSENT;
  const { units, estimated } = params;
  if (typeof v.key === 'string') return present(speech(v.key, { units, estimated, ...v.params }));
  if ('sec' in v) return present(sayDuration(v.sec));
  if ('m' in v) return present(sayDistance(v.m, units));
  if ('kcal' in v) return isNum(v.kcal) ? present(t('say.kcal', { n: Math.round(v.kcal) })) : ABSENT;
  if ('signed' in v) return isNum(v.signed) ? present(fmtSigned(v.signed)) : ABSENT;
  return ABSENT;
}

function renderParts(key, tpl, params) {
  const segments = [];
  const ctx = { literal: literalFor(key, params.units), value: (name) => displayValue(params[name], params) };
  renderInto(parseTemplate(shown(key, tpl)), ctx, segments, false);
  return toParts(segments);
}

// ---- dev-only pseudo-locale (2.0, ARCHITECTURE §10 D40, PLAN §6.1) ---------------------------------------------
// `?lang=qps` on a dev host loads dev/pseudo-locale.js before any string is drawn (the top-level await below, so
// the first view is already stretched): every displayed template is lengthened, accented and wrapped in ⟦ ⟧ with
// its placeholders, [ ] and ** untouched, so text built outside t() shows up unmarked in headless runs. Speech is
// never transformed. Elsewhere — production hosts, Node — nothing loads and nothing changes.

/**
 * Whether this page asked for the pseudo-locale: `?lang=qps` on localhost, 127.0.0.1, [::1], *.localhost or *.test.
 * @param {{ hostname?: string, search?: string }|null|undefined} [loc] defaults to the page's location (none in Node)
 * @returns {boolean}
 */
export function pseudoLocaleWanted(loc = globalThis.location) {
  try {
    const host = String(loc?.hostname ?? '').toLowerCase();
    const dev = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'
      || host.endsWith('.localhost') || host.endsWith('.test');
    return dev && new URLSearchParams(String(loc?.search ?? '')).get('lang') === 'qps';
  } catch {
    return false;
  }
}

let pseudo = null;
let overlay = null;   // translate mode (below)

/**
 * Installs (a function) or removes (null) the pseudo-locale transform t() and tParts() pass every template through.
 * @param {((template: string, key: string) => string)|null} fn
 */
export function setPseudoLocale(fn) {
  pseudo = typeof fn === 'function' ? fn : null;
}

function shown(key, tpl) {
  const own = overlay && typeof overlay[key] === 'string' ? overlay[key] : tpl;
  if (!pseudo) return own;
  const out = pseudo(own, key);
  return typeof out === 'string' ? out : own;
}

if (pseudoLocaleWanted()) {
  try {
    setPseudoLocale((await import('../../dev/pseudo-locale.js')).pseudo);
  } catch (err) {
    console.warn('[strings] the pseudo-locale did not load', err);
  }
}

// ---- translate mode (4.16, tools/translate/) ------------------------------------------------------------------------
// For the rider and a reviewer, never in a menu: `?translate=1` (any host, so the live site works too) loads
// dev/translate-mode.js before any string is drawn, and the tab remembers it until `?translate=0` or the mode's Stop.
// Texts changed in the translation page (tools/translate/) are laid over the dictionary, and a tapped text shows its
// key and its three languages to change. Without the flag nothing loads and nothing changes.

const TRANSLATE_FLAG = 'momentum.translate';

/**
 * Whether this tab asked for translate mode: `?translate=1` now, or earlier in the tab (`?translate=0` ends it).
 * @param {{ search?: string }|null|undefined} [loc] defaults to the page's location (none in Node)
 * @param {Storage|null|undefined} [memory] defaults to sessionStorage
 * @returns {boolean}
 */
export function translateModeWanted(loc = globalThis.location, memory = globalThis.sessionStorage) {
  try {
    const flag = new URLSearchParams(String(loc?.search ?? '')).get('translate');
    if (flag === '1') memory?.setItem(TRANSLATE_FLAG, '1');
    if (flag === '0') memory?.removeItem(TRANSLATE_FLAG);
    return flag === '1' || (flag !== '0' && memory?.getItem(TRANSLATE_FLAG) === '1');
  } catch {
    return false;
  }
}

/**
 * Lays texts over the dictionary (translate mode): key → template, read live; null removes it.
 * @param {Record<string, string>|null} map
 */
export function setOverlay(map) {
  overlay = map && typeof map === 'object' ? map : null;
}

if (translateModeWanted()) {
  try {
    await (await import('../../dev/translate-mode.js')).start({ lang: LANG, setOverlay });
  } catch (err) {
    console.warn('[strings] translate mode did not load', err);
  }
}

// ---- the UI language (2.2, UX §7.41, ARCHITECTURE §10 D41) -----------------------------------------------------
// French and German live in js/i18n/fr.js and de.js, loaded at the head of this module with a dynamic import before
// any string is drawn (the top-level await: app.js and the router wait for it). Lookup is active language → English
// → the key: the dictionary is laid over a copy of the English one, so a missing or null entry keeps its English
// text, and a failed import keeps English throughout.

/**
 * A language's dictionary, or null for English or when it does not load (English stays).
 * @param {string} lang
 * @param {(lang: string) => Promise<{ STRINGS?: object }>} [importer]
 */
export async function loadDictionary(lang, importer = (l) => import(`../i18n/${l}.js`)) {
  if (lang !== 'fr' && lang !== 'de') return null;
  try {
    const mod = await importer(lang);
    return mod?.STRINGS && typeof mod.STRINGS === 'object' ? mod.STRINGS : null;
  } catch (err) {
    console.warn('[strings] the dictionary did not load; English stays', err);
    return null;
  }
}

/** The entries of `dict` that can replace English ones: string values of keys `base` has. */
export function pickStrings(base, dict) {
  const out = {};
  for (const [k, v] of Object.entries(dict ?? {})) if (typeof v === 'string' && Object.hasOwn(base, k)) out[k] = v;
  return out;
}

if (DICT) setTranslator((key, params) => t(key, params));

// ---- public API ------------------------------------------------------------------------------------------

/**
 * Text for a key: {placeholder} substitution, `.one` plural when params.n === 1, optional parts, imperial
 * units when params.units === 'imperial'. A missing key returns the key itself; a missing value prints '--'.
 * Values may be pre-formatted strings, numbers or typed: { sec } (clock "10:00"), { m } (distance + unit),
 * { kcal }, { signed } ("+6" / "−2"), { key, params } (another string).
 * @param {string} key
 * @param {Record<string, any>} [params]
 * @returns {string}
 */
export function t(key, params = {}) {
  const p = params ?? {};
  const k = pluralKey(key, p);
  const tpl = STRINGS[k];
  if (typeof tpl !== 'string') return key;
  return renderParts(k, tpl, p).map((s) => s.text).join('');
}

/**
 * Like t() but returns segments, so views can bold the `**…**` parts and chosen values without innerHTML.
 * @param {string} key
 * @param {Record<string, any>} [params]
 * @returns {{ text: string, bold: boolean, param?: string }[]}
 */
export function tParts(key, params = {}) {
  const p = params ?? {};
  const k = pluralKey(key, p);
  const tpl = STRINGS[k];
  return typeof tpl === 'string' ? renderParts(k, tpl, p) : [{ text: key, bold: false }];
}

/**
 * A " · "-separated list string split into items (table headers such as laps.col, diag.sections).
 * @param {string} key
 * @param {Record<string, any>} [params]
 * @returns {string[]}
 */
export function tList(key, params = {}) {
  return t(key, params).split(' · ');
}

/**
 * Spoken text for a key: its `<key>.voice` variant when present, else the key's own text. Durations
 * ({ sec }) and distances ({ m }) become words via format.sayDuration / sayDistance in params.units;
 * numbers are said whole; parts without a value are left out; params.estimated === false drops "about".
 * Unknown key → ''.
 * @param {string} key
 * @param {Record<string, any>} [params]
 * @returns {string}
 */
export function speech(key, params = {}) {
  const p = params ?? {};
  const base = typeof STRINGS[`${key}.voice`] === 'string' ? `${key}.voice` : key;
  const k = pluralKey(base, p);
  let tpl = STRINGS[k];
  if (typeof tpl !== 'string') return '';
  if (p.estimated === false) tpl = tpl.replace(/(?<!\p{L})(?:[Aa]bout|[Ee]nviron|[Ee]twa|[Uu]ngefähr) (?=\{)/gu, '');
  const segments = [];
  const ctx = { literal: literalFor(k, p.units), value: (name) => spokenOrEmpty(p[name], p) };
  renderInto(parseTemplate(tpl), ctx, segments, false);
  return toParts(segments).map((s) => s.text).join('').replace(/\s+/g, ' ').trim();
}

function spokenOrEmpty(v, params) {
  const r = speechValue(v, params);
  return r.present || r.text !== DASH ? r : { text: '', present: false };
}

// ---- zones --------------------------------------------------------------------------------------------------

const ZONE_COUNT = { power: 7, hr: 5 };

function zoneBase(z, kind) {
  const k = kind === 'hr' ? 'hr' : 'power';
  return Number.isInteger(z) && z >= 1 && z <= ZONE_COUNT[k] ? `zone.${k}.${z}` : null;
}

/**
 * Zone name: zoneName(3) → "Tempo", zoneName(3, 'hr') → "Moderate"; '' for an unknown zone.
 * @param {number|null} z
 * @param {'power'|'hr'} [kind]
 */
export function zoneName(z, kind = 'power') {
  const base = zoneBase(z, kind);
  return base ? STRINGS[`${base}.name`] : '';
}

/**
 * Plain-language zone label: "Comfortably hard" (sentence case, UX §2.2) or { sentence: false } →
 * "comfortably hard" (inside a line). '' for an unknown zone.
 * @param {number|null} z
 * @param {'power'|'hr'} [kind]
 * @param {{ sentence?: boolean }} [opts]
 */
export function zoneDescriptor(z, kind = 'power', { sentence = true } = {}) {
  const base = zoneBase(z, kind);
  if (!base) return '';
  const d = STRINGS[`${base}.desc`];
  return sentence ? d.charAt(0).toUpperCase() + d.slice(1) : d;
}

/**
 * Full zone line: "Zone 3 · Tempo — comfortably hard"; '' for an unknown zone.
 * @param {number|null} z
 * @param {'power'|'hr'} [kind]
 */
export function zoneFull(z, kind = 'power') {
  if (!zoneBase(z, kind)) return '';
  return t('zone.full', { n: z, name: zoneName(z, kind), descriptor: zoneDescriptor(z, kind, { sentence: false }) });
}

/**
 * Short zone tag: "Z3 Tempo" (pill, tag, bars); '' for an unknown zone.
 * @param {number|null} z
 * @param {'power'|'hr'} [kind]
 */
export function zoneShort(z, kind = 'power') {
  return zoneBase(z, kind) ? t('zone.short', { n: z, name: zoneName(z, kind) }) : '';
}

const ceilSafe = (x) => Math.ceil(x - 1e-9);   // 1.05 × 200 = 210.00000000000003 must stay 210

/**
 * Zone bounds for display (UX §2.2): low = ⌈min⌉, high = ⌈max⌉ − 1 → "150–179 W"; bottom zone "< 110 W",
 * top zone "≥ 300 W"; bpm for kind 'hr'. Takes a metrics.powerZones() / hrZones() entry ({ min, max }, max
 * exclusive, Infinity for the top zone) or a targetBand() ({ lowW, highW }). '' when the bounds are unknown.
 * @param {{ min?: number, max?: number, lowW?: number, highW?: number }|null} zone
 * @param {'power'|'hr'} [kind]
 */
export function zoneRange(zone, kind = 'power') {
  const lo = zone?.min ?? zone?.lowW;
  const hi = zone?.max ?? zone?.highW;
  const unit = kind === 'hr' ? 'bpm' : 'watts';
  if (!isNum(lo) || !(isNum(hi) || hi === Infinity) || hi <= lo) return '';
  if (lo <= 0) return isNum(hi) ? t(`zone.${unit}Bottom`, { limit: ceilSafe(hi) }) : '';
  if (!isNum(hi)) return t(`zone.${unit}Top`, { low: ceilSafe(lo) });
  return t(`zone.${unit}`, { low: ceilSafe(lo), high: ceilSafe(hi) - 1 });
}

// ---- goals, explanations, insights -----------------------------------------------------------------------

/**
 * A ride goal in words. style 'title' (today card, celebration, explain): "30 minutes", "10 km", "300 kcal",
 * "30 min · Tempo"; style 'header' (ride header, goal bar): "30 min", "10 km", "300 kcal", "Tempo".
 * Free or missing goal → "Free ride".
 * @param {{ type: string, value: number|null, zone?: number|null }|null} goal RideGoal
 * @param {{ units?: 'metric'|'imperial', style?: 'title'|'header' }} [opts]
 */
export function goalText(goal, { units = 'metric', style = 'title' } = {}) {
  const v = goal?.value;
  if (!goal || goal.type === 'free' || !isNum(v) || v <= 0) return t('goal.free');
  const minutes = Math.round(v / 60);
  const header = style === 'header';
  switch (goal.type) {
    case 'time': return t(header ? 'goal.short.time' : 'goal.time', { n: minutes });
    case 'distance': {
      const n = Number((v / (units === 'imperial' ? 1609.344 : 1000)).toFixed(1));
      return t('goal.distance', { n, units });
    }
    case 'kcal': return t('goal.kcal', { n: Math.round(v) });
    case 'zone':
      // 2.11.0: a heart-rate zone ride says so ("30 min · HR Light", "HR Light")
      if (goal.by === 'hr') {
        return t(header ? 'goal.hr.header' : 'goal.hr.short', { n: minutes, name: zoneName(goal.zone, 'hr') });
      }
      return header ? zoneName(goal.zone) : t('goal.short.zone', { n: minutes, name: zoneName(goal.zone) });
    // 1.3 guided workouts (UX §7.24): the workout's name ("18:20 left · Pyramid", "GOAL COMPLETE · Pyramid")
    case 'workout': return typeof goal.workout?.name === 'string' && goal.workout.name.trim() ? goal.workout.name.trim()
      : t('goal.free');
    default: return t('goal.free');
  }
}

/** Explain-sheet aliases without an own row (UX §9.6). */
export const EXPLAIN_ALIASES = Object.freeze({
  best60: 'bestEfforts', best300: 'bestEfforts', best1200: 'bestEfforts', timePerLevel: 'level', lap: 'movingTime',
});

/**
 * Long-press explanation of a metric (UX §9.6) with its variants applied: estimated vs bike power, the
 * manual-knob ({teb6}) line, controllable-bike level wording, virtual speed, provisional FTP (D1), heart-rate-reserve
 * zones (`hrr`: the ride's or the profile's effective zone method is 'hrr'; {restHr} in params).
 * Unknown metric → empty strings.
 * @param {string} metric data-metric key
 * @param {{ estimated?: boolean, manualKnob?: boolean, control?: boolean, virtual?: boolean,
 *   provisional?: boolean, hrr?: boolean, params?: Record<string, any> }} [opts] params fill {cal}, {ftp}, {n}, {goal} …
 * @returns {{ key: string, title: string, text: string, how: string }}
 */
export function explain(metric, opts = {}) {
  const key = EXPLAIN_ALIASES[metric] ?? metric;
  const base = `explain.${key}`;
  if (typeof STRINGS[`${base}.title`] !== 'string') return { key, title: '', text: '', how: '' };
  const { estimated = false, manualKnob = true, control = false, virtual = false, provisional = false, hrr = false } = opts;
  const p = opts.params ?? {};
  const pick = (variant, cond) => (cond && typeof STRINGS[`${base}.${variant}`] === 'string' ? variant : null);
  const controlLevel = control && key === 'level';
  const title = pick('titleControl', controlLevel) ?? 'title';
  const text = pick('textControl', controlLevel) ?? pick('textVirtual', virtual && key === 'speed') ?? 'text';
  let how = t(`${base}.${pick('howHrr', hrr && key === 'hrZone') ?? 'how'}`, p);
  if (key === 'power' && !estimated) how = t(`${base}.howBike`, p);
  const noHow = (key === 'records' && !estimated) || (key === 'cadence' && !manualKnob)
    || (key === 'speed' && !virtual);
  if (noHow) how = '';
  if (key === 'ftp' && provisional) how = `${how} ${t(`${base}.howProvisional`, p)}`;
  return { key, title: t(`${base}.${title}`, p), text: t(`${base}.${text}`, p), how };
}

/**
 * Sentences of the summary insight card (UX §9.7) from metrics.insights() codes.
 * @param {{ title?: string, zones?: number[]|null, push?: string|null, recovery?: string|null,
 *   fallback?: string|null, week?: { minutes: number, goal: number, met: boolean, remaining: number }|null
 *   }|null} insights
 * @param {{ movingSec?: number|null, avgPower?: number|null, avgCadence?: number|null }} [summary]
 * @param {object} [settings] accepted for the contract signature; no setting changes these sentences
 * @returns {{ title: string, sentence: string, sentenceParts: { text: string, bold: boolean }[], weekLine: string }}
 *   sentenceParts marks the zone names that UX §9.7 shows in bold
 */
export function insightText(insights, summary = {}, settings = {}) {
  if (!insights) return { title: '', sentence: '', sentenceParts: [], weekLine: '' };
  const parts = effortParts(insights, summary ?? {});
  return {
    title: codeText('ins.title', insights.title) ?? '',
    sentence: parts.map((s) => s.text).join(''),
    sentenceParts: mergeBold(parts),
    weekLine: weekLine(insights),
  };
}

/** Text of `<prefix>.<code>`, or null for a missing / unknown code. */
function codeText(prefix, code) {
  const key = `${prefix}.${code}`;
  return code && typeof STRINGS[key] === 'string' ? t(key) : null;
}

/** [{ text, bold }] with neighbours of the same weight joined. */
function mergeBold(parts) {
  const out = [];
  for (const { text, bold } of parts) {
    const prev = out[out.length - 1];
    if (prev && prev.bold === bold) prev.text += text;
    else out.push({ text, bold });
  }
  return out;
}

function effortParts(ins, summary) {
  if (ins.fallback === 'no-power') {
    return tParts('ins.noPower', { duration: fmtMinutes(summary.movingSec), avgCadence: fmtInt(summary.avgCadence) });
  }
  if (ins.fallback === 'no-ftp') {
    return tParts('ins.noFtp', { duration: fmtMinutes(summary.movingSec), avg: fmtInt(summary.avgPower) });
  }
  const zones = Array.isArray(ins.zones) ? ins.zones.filter((z) => zoneBase(z, 'power')) : [];
  const push = codeText('ins.push', ins.push);
  let parts = [];
  if (zones.length === 1) parts = tParts('ins.mostly1', { a: zoneName(zones[0]), push });
  else if (zones.length >= 2) parts = tParts('ins.mostly2', { a: zoneName(zones[0]), b: zoneName(zones[1]), push });
  const rec = codeText('ins.rec', ins.recovery);
  if (!rec) return parts;
  return parts.length ? [...parts, { text: ` ${rec}`, bold: false }] : [{ text: rec, bold: false }];
}

/**
 * What a week's totals count (Progress's week headers, Monday's recap): "2 rides · 1 workout" as ever; with a walk, a run
 * or a machine session in the week (4.0.1: their kilometres are in the line) everything is an activity, "4 activities",
 * the number the month card shows.
 * @param {{ rides?: number, workouts?: number, others?: number, activities?: number }} totals as rideTotals()
 * @returns {{ rides: string|null, workouts: string|null }} the first two parts of `hist.week.totalsMixed`
 */
export function totalsParts({ rides = 0, workouts = 0, others = 0, activities = 0 } = {}) {
  if (others > 0) return { rides: t('hist.count.activities', { n: activities }), workouts: null };
  return { rides: rides > 0 ? t('unit.rides', { n: rides }) : null,
    workouts: workouts > 0 ? t('hist.count.workouts', { n: workouts }) : null };
}

function weekLine(ins) {
  if (ins.title === 'demo') return t('ins.week.demo');
  const w = ins.week;
  if (!w || !isNum(w.minutes) || !isNum(w.goal)) return '';
  const params = { week: fmtInt(w.minutes), goal: fmtInt(w.goal) };
  if (w.met) return t('ins.week.met', params);
  return t('ins.week.left', { ...params, remaining: fmtMinutes(Math.max(0, num0(w.remaining)) * 60) });
}

const num0 = (v) => (isNum(v) ? v : 0);
