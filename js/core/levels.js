// The levels of Momentum — Free, Plus, Pro, Family, Team (4.11, ARCHITECTURE §10 D75, UX §7.83). config/plans.json is the one
// truth: the levels with their prices, every feature with the lowest level that has it, the trial, the promotions and the
// partners. This file reads it: is it right (checkPlans, which admin/ shows word for word), may this be used (allows), what
// does it cost today (offerFor), where does somebody stand (standing), and what waits after a step down (stepDown; nothing is
// ever deleted). The training plans are another thing: js/core/plans.js. Pure: no DOM, no clock, no storage.

/** The shape of config/plans.json this app reads. */
export const SCHEMA = 1;
export const LANGS = Object.freeze(['en', 'fr', 'de']);
export const PERIODS = Object.freeze(['month', 'year']);
/** The features whose own things the app counts (js/ui/level-gate.js, `have`): only these can have a `limit`. */
export const COUNTED = Object.freeze(['workouts.own', 'plans.own']);
/** What somebody can be while the levels are tested: the levels one can buy, a trial that runs, a trial that is over. */
export const TEST_AS = Object.freeze(['free', 'plus', 'pro', 'family', 'trial', 'over']);

const DAY_MS = 86_400_000;
const ID_RE = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/;
const CODE_RE = /^[A-Z0-9]{3,20}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ICON_RE = /^[a-z][a-z-]*$/;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const listOf = (v) => (Array.isArray(v) ? v : []);
/** To the cent. */
const cents = (v) => Math.round(v * 100) / 100;

/** A code as somebody types it ("demo club" → "DEMOCLUB"), or null. @param {unknown} raw */
export function cleanCode(raw) {
  const code = typeof raw === 'string' ? raw.toUpperCase().replace(/[\s-]+/g, '') : '';
  return CODE_RE.test(code) ? code : null;
}

const isDay = (v) => {
  if (typeof v !== 'string' || !DAY_RE.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCMonth() === m - 1 && at.getUTCDate() === d;
};

/** The local day of a moment, as the config writes it ("2026-12-15"). @param {number} now */
export function dayOf(now) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---- is the file right ---------------------------------------------------------------------------------------------------

/**
 * Every mistake of a config. An error keeps the file out of the app; a warning is worth a look.
 * @param {any} raw the parsed file
 * @returns {{ ok: boolean, errors: { at: string, text: string }[], warnings: { at: string, text: string }[] }}
 *   `at`: the place ("feature fasting"); `text`: English, for the admin page
 */
export function checkPlans(raw) {
  const errors = [];
  const warnings = [];
  const bad = (at, text) => errors.push({ at, text });
  const odd = (at, text) => warnings.push({ at, text });
  if (!isObj(raw)) return { ok: false, errors: [{ at: 'file', text: 'This is not a plans file.' }], warnings };
  if (raw.schema !== SCHEMA) bad('file', `Schema ${raw.schema} is not known here (${SCHEMA} is).`);
  if (typeof raw.currency !== 'string' || !/^[A-Z]{3}$/.test(raw.currency)) bad('file', 'The currency needs three letters, like EUR.');
  const words = (v, at, what) => {
    for (const lang of LANGS) if (typeof v?.[lang] !== 'string' || !v[lang].trim()) bad(at, `${what}: the ${lang} text is missing.`);
  };
  const unique = (list, kind) => {
    const seen = new Set();
    for (const x of list) {
      const id = isObj(x) ? x.id : null;
      if (typeof id !== 'string' || !ID_RE.test(id)) bad(`${kind} ${id ?? '?'}`, 'The id needs small letters and digits, like "ride.race".');
      else if (seen.has(id)) bad(`${kind} ${id}`, 'This id is there twice.');
      seen.add(id);
    }
    return seen;
  };

  const levels = listOf(raw.levels).filter(isObj);
  const levelIds = unique(levels, 'level');
  if (!levelIds.has('free')) bad('level free', 'The free level is missing.');
  const ranks = new Set();
  for (const l of levels) {
    const at = `level ${l.id}`;
    words(l.name, at, 'Name');
    if (!Number.isInteger(l.rank) || ranks.has(l.rank)) bad(at, 'Every level needs a rank of its own (0, 1, 2 …).');
    ranks.add(l.rank);
    if (l.people !== null && !(Number.isInteger(l.people) && l.people >= 1)) bad(at, 'People: 1 or more, or null.');
    if (l.price === null) continue;
    for (const p of PERIODS) if (!isNum(l.price?.[p]) || l.price[p] < 0) bad(at, `The price for a ${p} is missing.`);
    if (l.id === 'free' && (l.price?.month || l.price?.year)) bad(at, 'Free costs nothing.');
    if (l.price?.month > 0 && l.price?.year >= 12 * l.price.month) odd(at, 'A year costs no less than twelve months.');
  }
  const paid = levels.filter((l) => l.price).sort((a, b) => a.rank - b.rank);
  if (paid.length && paid[0].id !== 'free') bad('level free', 'Free has to be the lowest rank.');
  for (let i = 1; i < paid.length; i += 1) {
    for (const p of PERIODS) {
      if (paid[i].price[p] <= paid[i - 1].price[p]) odd(`level ${paid[i].id}`, `A ${p} costs no more than ${paid[i - 1].id}, which has less.`);
    }
  }

  const trial = raw.trial;
  if (trial !== null && trial !== undefined) {
    if (!levelIds.has(trial.level) || trial.level === 'free') bad('trial', 'The trial needs a level that costs something.');
    if (!Number.isInteger(trial.days) || trial.days < 1 || trial.days > 90) bad('trial', 'The trial lasts 1 to 90 days.');
    else if (trial.days < 3) odd('trial', 'Google Play takes no trial under 3 days.');
  }

  const groupIds = unique(listOf(raw.groups).filter(isObj), 'group');
  for (const g of listOf(raw.groups).filter(isObj)) words(g.name, `group ${g.id}`, 'Name');
  const features = listOf(raw.features).filter(isObj);
  const featureIds = unique(features, 'feature');
  const rank = (id) => levels.find((l) => l.id === id)?.rank ?? 0;
  for (const f of features) {
    const at = `feature ${f.id}`;
    words(f.name, at, 'Name');
    if (!groupIds.has(f.group)) bad(at, `The group "${f.group}" does not exist.`);
    if (typeof f.icon !== 'string' || !ICON_RE.test(f.icon)) bad(at, 'The icon is missing.');
    if (!levelIds.has(f.level)) bad(at, `The level "${f.level}" does not exist.`);
    else if (f.always && f.level !== 'free') bad(at, 'This is everybody\'s: own data, safety and privacy are never behind a plan.');
    if (f.limit !== undefined) {
      if (!Number.isInteger(f.limit) || f.limit < 1 || f.limit > 999) bad(at, 'The number below the level has to be 1 to 999.');
      else if (!COUNTED.includes(f.id)) bad(at, 'The app does not count these, so no number can be allowed below the level.');
      else if (f.level === 'free') odd(at, 'It is free, so the number does nothing.');
    }
  }
  if (features.length && !features.some((f) => f.always)) bad('features', 'Nothing is marked as always free. Own data, safety and privacy have to be.');
  for (const l of levels) {
    for (const id of listOf(l.top)) {
      const f = features.find((x) => x.id === id);
      if (!f) bad(`level ${l.id}`, `It shows "${id}" first, which is no feature.`);
      else if (rank(f.level) > l.rank) bad(`level ${l.id}`, `It shows "${id}" first, which it does not have.`);
    }
    if (l.price && l.rank > 0 && !features.some((f) => f.level === l.id)) odd(`level ${l.id}`, 'No feature starts here: what would somebody pay for?');
  }

  const codes = new Map();
  const deal = (x, kind) => {
    const at = `${kind} ${x.id}`;
    for (const id of listOf(x.levels)) {
      if (!levels.find((l) => l.id === id)?.price || id === 'free') bad(at, `"${id}" is no level one can buy.`);
    }
    if (!listOf(x.levels).length) bad(at, 'Choose at least one level.');
    if (!listOf(x.periods).length || listOf(x.periods).some((p) => !PERIODS.includes(p))) bad(at, 'Choose a month, a year or both.');
    const percent = x.percent !== undefined && x.percent !== null;
    const price = x.price !== undefined && x.price !== null;
    if (percent === price) bad(at, 'It needs either percent or a price.');
    if (percent && !(isNum(x.percent) && x.percent >= 1 && x.percent <= 90)) bad(at, 'Percent: 1 to 90.');
    if (price) {
      for (const p of listOf(x.periods)) {
        if (!isNum(x.price[p]) || x.price[p] < 0) bad(at, `The price for a ${p} is missing.`);
        for (const id of listOf(x.levels)) {
          const was = levels.find((l) => l.id === id)?.price?.[p];
          if (isNum(was) && x.price[p] >= was) bad(at, `${x.price[p]} is not less than ${id} costs for a ${p} anyway (${was}).`);
        }
      }
    }
    if (x.code !== null && x.code !== undefined) {
      if (cleanCode(x.code) !== x.code) bad(at, 'The code needs 3 to 20 capital letters or digits.');
      else if (codes.has(x.code)) bad(at, `The code ${x.code} belongs to ${codes.get(x.code)} already.`);
      else codes.set(x.code, at);
    }
  };
  const promos = listOf(raw.promotions).filter(isObj);
  unique(promos, 'promotion');
  for (const p of promos) {
    const at = `promotion ${p.id}`;
    deal(p, 'promotion');
    words(p.banner, at, 'Banner');
    if (!isDay(p.from) || !isDay(p.to)) bad(at, 'It needs a first and a last day.');
    else if (p.from > p.to) bad(at, 'The last day is before the first.');
  }
  const open = promos.filter((p) => p.on && !p.code && isDay(p.from) && isDay(p.to));
  for (const [i, a] of open.entries()) {
    for (const b of open.slice(i + 1)) {
      if (a.from <= b.to && b.from <= a.to && listOf(a.levels).some((l) => listOf(b.levels).includes(l))) {
        odd(`promotion ${b.id}`, `It runs at the same time as ${a.id}. The lower price counts.`);
      }
    }
  }
  const partners = listOf(raw.partners).filter(isObj);
  unique(partners, 'partner');
  for (const p of partners) {
    if (typeof p.name !== 'string' || !p.name.trim()) bad(`partner ${p.id}`, 'The name is missing.');
    if (!p.code) bad(`partner ${p.id}`, 'A partner needs a code.');
    deal(p, 'partner');
  }
  if (!featureIds.size) bad('features', 'There are no features.');
  return { ok: errors.length === 0, errors, warnings };
}

/** The config as its file writes it: one line a level, feature, promotion and partner, so a change is one line of a diff. */
export function plansText(plans) {
  const inline = (v) => (Array.isArray(v) ? `[${v.map(inline).join(', ')}]` : isObj(v)
    ? `{ ${Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(', ')} }` : JSON.stringify(v));
  const parts = Object.entries(plans).map(([k, v]) => (Array.isArray(v) && v.length
    ? `  ${JSON.stringify(k)}: [\n${v.map((x) => `    ${inline(x)}`).join(',\n')}\n  ]` : `  ${JSON.stringify(k)}: ${inline(v)}`));
  return `{\n${parts.join(',\n')}\n}\n`;
}

// ---- what a level has ------------------------------------------------------------------------------------------------------

export const levelById = (plans, id) => listOf(plans?.levels).find((l) => l.id === id) ?? null;
export const featureById = (plans, id) => listOf(plans?.features).find((f) => f.id === id) ?? null;
/** The rank of a level; one that does not exist counts as free. */
export const rankOf = (plans, id) => levelById(plans, id)?.rank ?? 0;
/** A name or a line in the app's language, else English. @param {object|null|undefined} v @param {string} lang */
export const textOf = (v, lang) => v?.[lang] || v?.en || '';

/**
 * May this be used? An id the map does not know is allowed: a feature that forgot to register never shuts anybody out.
 * @param {object} plans @param {string} level the level somebody has @param {string} id a feature's id
 * @param {number} [have] how many there are already (a feature with `limit`: that many are everybody's)
 */
export function allows(plans, level, id, have = 0) {
  const f = featureById(plans, id);
  if (!f || f.always || !levelById(plans, f.level)) return true;
  if (rankOf(plans, level) >= rankOf(plans, f.level)) return true;
  return isNum(f.limit) && have < f.limit;
}

/** What a level has that the one below has not (`soon` included), in the map's order. @param {boolean} [minor] without what is for adults */
export const newIn = (plans, level, { minor = false } = {}) => listOf(plans?.features).filter((f) => f.level === level && !(minor && f.adult));

/** The levels one can look at side by side, lowest first. */
export const levelsInOrder = (plans) => [...listOf(plans?.levels)].sort((a, b) => a.rank - b.rank);

/**
 * What waits after a step from one level to a lower one. Nothing is deleted: what was made stays, opens, works and can be
 * exported; only new ones wait until the level is back.
 * @returns {object[]} the features, in the map's order
 */
export function stepDown(plans, from, to) {
  const high = rankOf(plans, from);
  const low = rankOf(plans, to);
  return listOf(plans?.features).filter((f) => !f.always && !f.soon && rankOf(plans, f.level) > low && rankOf(plans, f.level) <= high);
}

// ---- what it costs -----------------------------------------------------------------------------------------------------------

/** Whether a promotion runs on a day: switched on, and between its first and last day, both included. */
export const runs = (promo, now) => promo?.on === true && dayOf(now) >= promo.from && dayOf(now) <= promo.to;

/**
 * The best price for a level today: its own, or the lowest of the running promotions (those without a code, and the one whose
 * code was typed) and the partner's. They are never added up.
 * @param {object} plans @param {string} level @param {'month'|'year'} period
 * @param {{ now: number, code?: string|null, promo?: string|null }} opts promo: the id of one that counts as running (the test)
 * @returns {{ price: number, was: number|null, percent: number, deal: { kind: 'promotion'|'partner', id: string }|null }|null}
 *   null: no price (Team, on request)
 */
export function offerFor(plans, level, period, { now, code = null, promo = null }) {
  const full = levelById(plans, level)?.price?.[period];
  if (!isNum(full)) return null;
  const typed = cleanCode(code);
  const fits = (x) => listOf(x.levels).includes(level) && listOf(x.periods).includes(period);
  const deals = [
    ...listOf(plans.promotions).filter((x) => fits(x) && (x.id === promo || (runs(x, now) && (!x.code || x.code === typed))))
      .map((x) => ({ kind: 'promotion', x })),
    ...listOf(plans.partners).filter((x) => fits(x) && x.on === true && x.code === typed).map((x) => ({ kind: 'partner', x })),
  ];
  let best = { price: full, was: null, percent: 0, deal: null };
  for (const { kind, x } of deals) {
    const price = cents(isNum(x.percent) ? full * (1 - x.percent / 100) : x.price[period]);
    if (price < best.price) best = { price, was: full, percent: Math.round((1 - price / full) * 100), deal: { kind, id: x.id } };
  }
  return best;
}

/** How much less a year costs than twelve months, in whole percent (0: nothing). */
export function yearSaves(plans, level) {
  const p = levelById(plans, level)?.price;
  return p?.month > 0 && p.year > 0 ? Math.max(0, Math.round((1 - p.year / (12 * p.month)) * 100)) : 0;
}

/**
 * What a typed code is good for now.
 * @returns {{ kind: 'promotion'|'partner', id: string, item: object }|null} null: no such code, or it does not run
 */
export function codeDeal(plans, code, now) {
  const typed = cleanCode(code);
  if (!typed) return null;
  const promo = listOf(plans?.promotions).find((x) => x.code === typed && runs(x, now));
  if (promo) return { kind: 'promotion', id: promo.id, item: promo };
  const partner = listOf(plans?.partners).find((x) => x.code === typed && x.on === true);
  return partner ? { kind: 'partner', id: partner.id, item: partner } : null;
}

// ---- links -----------------------------------------------------------------------------------------------------------------

/** What a link #/plan?code=…&ref=… brings. @param {Record<string, string>|null|undefined} query */
export function fromLink(query) {
  const ref = typeof query?.ref === 'string' && query.ref.length <= 40 && ID_RE.test(query.ref) ? query.ref : null;
  return { code: cleanCode(query?.code), ref };
}

/** A partner's (or a promotion's) own link. @param {string} base the app's address @param {{ code?: string|null, ref?: string|null }} o */
export function planLink(base, { code = null, ref = null }) {
  const q = new URLSearchParams();
  if (code) q.set('code', code);
  if (ref) q.set('ref', ref);
  return `${String(base).split('#')[0]}#/plan${String(q) ? `?${q}` : ''}`;
}

// ---- where somebody stands ---------------------------------------------------------------------------------------------------

/** One period later: the same day of the next month or year, or that month's last. */
export function periodEnd(at, period) {
  const d = new Date(at);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + (period === 'year' ? 12 : 1));
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getTime();
}

/**
 * What the shop knows about somebody (js/shop/index.js): null: nothing bought.
 * @typedef {{ as: string, since: number, period?: 'month'|'year', price?: number, cancelled?: boolean }} Hold
 *   as: TEST_AS ('trial': the trial's level until its days are over, then 'over')
 */

/**
 * The level somebody has now.
 * @param {object} plans @param {Hold|null} hold @param {number} now
 * @returns {{ level: string|null, kind: 'open'|'free'|'paid'|'trial'|'over', until: number|null, days: number|null, cancelled: boolean }}
 *   'open': the levels are not in use (today: everybody who tests nothing), level null, everything allowed.
 *   until: when a trial, or a level that was cancelled, ends, else when it renews; days: the trial's days left
 */
export function standing(plans, hold, now) {
  const none = { level: 'free', until: null, days: null, cancelled: false };
  if (!hold || !TEST_AS.includes(hold.as)) return { ...none, level: null, kind: 'open' };
  if (hold.as === 'free') return { ...none, kind: 'free' };
  if (hold.as === 'over') return { ...none, kind: 'over' };
  if (hold.as === 'trial') {
    const end = hold.since + (plans?.trial?.days ?? 0) * DAY_MS;
    if (!plans?.trial || now >= end) return { ...none, kind: 'over' };
    return { level: plans.trial.level, kind: 'trial', until: end, days: Math.ceil((end - now) / DAY_MS), cancelled: false };
  }
  const period = PERIODS.includes(hold.period) ? hold.period : 'year';
  let end = periodEnd(hold.since, period);
  if (hold.cancelled) return now >= end ? { ...none, kind: 'free' } : { level: hold.as, kind: 'paid', until: end, days: null, cancelled: true };
  for (let i = 0; end <= now && i < 1200; i += 1) end = periodEnd(end, period);
  return { level: hold.as, kind: 'paid', until: end, days: null, cancelled: false };
}
