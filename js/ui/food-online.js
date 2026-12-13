// Open Food Facts from the phone (4.0, docs/health/food.md): a product by its barcode, packaged foods by words. Only the
// barcode or the words are sent — no cookie, no referrer, no name of the rider or the app. What was found is kept in the
// kv record 'foodfacts' (this device only), so it is there again without a network, and the limits its makers ask for
// (15 products and 10 searches a minute) are kept on this side. Browser-free: tests pass a fake fetch and kv.

import { oldSearchUrl, parseProduct, parseSearch, productUrl, searchUrl } from '../core/food-off.js';
import { fold } from '../core/food-search.js';

export const FACTS_KV = 'foodfacts';
const FOODS_MAX = 300;
const SEARCHES_MAX = 40;
const MINUTE = 60_000;
const TIMEOUT_MS = 12_000;
/** Asked at most this often a minute (a little under what Open Food Facts allows). */
export const PER_MINUTE = Object.freeze({ product: 12, search: 8 });

const fail = (code) => Object.assign(new Error(`food facts: ${code}`), { code });
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * @param {{ kv: { get: Function, set: Function }, fetchFn?: typeof fetch, now?: () => number, online?: () => boolean }} deps
 */
export function createFoodFacts({ kv, fetchFn = (...a) => globalThis.fetch(...a), now = Date.now,
  online = () => globalThis.navigator?.onLine !== false }) {
  let foods = new Map();      // barcode → Food, the oldest first
  let searches = new Map();   // language + words → barcodes
  let loaded = null;
  const asked = { product: [], search: [] };

  const load = () => {
    loaded ??= Promise.resolve().then(() => kv.get(FACTS_KV, null)).then((raw) => {
      const pairs = (v) => (Array.isArray(v) ? v.filter((p) => Array.isArray(p) && typeof p[0] === 'string') : []);
      foods = new Map(pairs(raw?.foods).filter((p) => isObj(p[1]) && isObj(p[1].n) && typeof p[1].name === 'string'));
      searches = new Map(pairs(raw?.searches).filter((p) => Array.isArray(p[1])));
    }).catch((err) => console.warn('[food] kept products not readable', err));
    return loaded;
  };
  const keep = () => {
    while (foods.size > FOODS_MAX) foods.delete(foods.keys().next().value);
    while (searches.size > SEARCHES_MAX) searches.delete(searches.keys().next().value);
    Promise.resolve(kv.set(FACTS_KV, { v: 1, foods: [...foods], searches: [...searches] }))
      .catch((err) => console.warn('[food] products not kept', err));
  };
  const remember = (food) => {
    if (!food.ref) return;
    foods.delete(food.ref);
    foods.set(food.ref, food);
  };
  const ration = (kind) => {
    const at = now();
    asked[kind] = asked[kind].filter((x) => at - x < MINUTE);
    if (asked[kind].length >= PER_MINUTE[kind]) throw fail('busy');
    asked[kind].push(at);
  };
  /** One answer as JSON. Rejects with code 'aborted' | 'offline' | 'busy' | 'network'. */
  const ask = async (url, signal) => {
    const stop = new AbortController();
    const onAbort = () => stop.abort();
    if (signal?.aborted) throw fail('aborted');
    signal?.addEventListener('abort', onAbort);
    const timer = setTimeout(onAbort, TIMEOUT_MS);
    try {
      const res = await fetchFn(url, { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (res.status === 404) return { status: 0 };
      if (res.status === 429) throw fail('busy');
      if (!res.ok) throw fail('network');
      return await res.json();
    } catch (err) {
      if (signal?.aborted) throw fail('aborted');
      throw err?.code === 'busy' ? err : fail(online() ? 'network' : 'offline');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  };

  return {
    load,
    /** A product seen before, or null (after load()). @param {string} code */
    known: (code) => foods.get(code) ?? null,
    /** Every product seen before, the latest first. */
    all: () => [...foods.values()].reverse(),
    /** A product by its barcode, or null when Open Food Facts does not know it. @param {string} code @param {{ lang?: string, signal?: AbortSignal }} [o] */
    async product(code, { lang = 'en', signal } = {}) {
      await load();
      const had = foods.get(code);
      if (had) return had;
      if (!online()) throw fail('offline');
      ration('product');
      const food = parseProduct(await ask(productUrl(code), signal), lang);
      if (food) {
        remember(food);
        keep();
      }
      return food;
    },
    /** Packaged foods by words. @param {string} words @param {{ lang?: string, signal?: AbortSignal }} [o] @returns {Promise<object[]>} */
    async search(words, { lang = 'en', signal } = {}) {
      await load();
      const key = `${lang}:${fold(words)}`;
      const had = searches.get(key)?.map((c) => foods.get(c)) ?? [];
      if (had.length && had.every(Boolean)) return had;   // all still kept: fewer would look like the whole answer
      if (!online()) throw fail('offline');
      ration('search');
      let json;
      try {
        json = await ask(searchUrl(words, lang), signal);
      } catch (err) {
        if (err.code !== 'network') throw err;
        json = await ask(oldSearchUrl(words), signal);   // the newer search is down now and then
      }
      const found = parseSearch(json, lang);
      if (found.length) {
        [...found].reverse().forEach(remember);
        searches.delete(key);
        searches.set(key, found.map((f) => f.ref).filter(Boolean));
        keep();
      }
      return found;
    },
  };
}

const made = new WeakMap();
/** The app's one Open Food Facts door (made on first use). @param {object} ctx */
export function foodFacts(ctx) {
  if (!made.has(ctx)) made.set(ctx, createFoodFacts({ kv: ctx.db.kv }));
  return made.get(ctx);
}
