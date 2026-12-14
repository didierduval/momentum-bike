// ctx.levels (4.11, ARCHITECTURE §10 D75): which level this device tests, and what that allows. Until somebody chooses a level
// on the Plan page (#/plan) nothing is held, everything is allowed, and neither config/plans.json nor the gate is loaded:
// nobody notices the levels. The test lives in this device's localStorage, never in the settings, the cloud or a backup.
// admin/ writes TRY_KEY ("Try on this device"), the same storage in another tab: the app follows at once.

import { allows, checkPlans, fromLink, offerFor, standing } from '../core/levels.js';
import { createShop } from '../shop/index.js';

/** { hold, promo, code, ref }: the test and the code a link brought. */
export const LEVEL_KEY = 'momentum.level';
/** A whole plans file from the admin page, for this browser alone. */
export const TRY_KEY = 'momentum.plans.try';
const FILE = new URL('../../config/plans.json', import.meta.url).href;

const readJson = (storage, key) => {
  try {
    const v = JSON.parse(storage?.getItem(key) ?? 'null');
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
};

/**
 * @param {{ storage?: Storage|null, now?: () => number, fetchFile?: () => Promise<object>, onChange?: () => void }} [deps]
 */
export function createLevels({ storage = null, now = Date.now, onChange = () => {},
  fetchFile = async () => (await fetch(FILE, { cache: 'no-cache' })).json() } = {}) {
  let state = readJson(storage, LEVEL_KEY) ?? {};
  let plans = null;
  let loading = null;

  const write = (next) => {
    state = next;
    try {
      const keep = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== null && v !== undefined && v !== false));
      if (Object.keys(keep).length) storage?.setItem(LEVEL_KEY, JSON.stringify(keep));
      else storage?.removeItem(LEVEL_KEY);
    } catch { /* private mode: the test lasts as long as the page */ }
    onChange();
  };
  const readTry = () => {
    const raw = readJson(storage, TRY_KEY);
    return raw && checkPlans(raw).ok ? raw : null;
  };
  const shop = createShop('mock', { now, read: () => state.hold ?? null, write: (hold) => write({ ...state, hold }) });

  const api = {
    shop,
    /** Whether a level is being tested. */
    get on() { return !!state.hold; },
    /** The plans file once ready() is done, else null. */
    get plans() { return plans; },
    get code() { return state.code ?? null; },
    get ref() { return state.ref ?? null; },
    /** The promotion that counts as running in the test, or null. */
    get promo() {
      if (!state.promo || !state.hold) return null;
      return plans?.promotions?.find((p) => p.on && !p.code)?.id ?? plans?.promotions?.find((p) => !p.code)?.id ?? null;
    },
    get promoOn() { return state.promo === true; },
    /** Whether the plans come from the admin page's "Try on this device". */
    get trying() { return plans !== null && readJson(storage, TRY_KEY) !== null && readTry() !== null; },

    /** The plans file: the admin page's, else the app's. Rejects when neither can be read. */
    ready() {
      loading ??= (async () => {
        const raw = readTry() ?? await fetchFile();
        if (!checkPlans(raw).ok) throw new Error('config/plans.json has mistakes');
        plans = raw;
        return plans;
      })().catch((err) => {
        loading = null;
        throw err;
      });
      return loading;
    },
    /** @returns {ReturnType<typeof standing>} */
    standing: () => standing(plans, state.hold ?? null, now()),
    /** May this be used? Everything, while no level is tested and until the plans are read. */
    allows: (id, have = 0) => {
      const { level } = api.standing();
      return plans === null || level === null || allows(plans, level, id, have);
    },
    offer: (level, period) => (plans ? offerFor(plans, level, period, { now: now(), code: state.code, promo: api.promo }) : null),

    /** Be somebody else for a while. @param {string} as TEST_AS */
    test: (as) => write({ ...state, hold: { as, since: now(), ...(['plus', 'pro', 'family'].includes(as) ? { period: 'year' } : {}) } }),
    setPromo: (on) => write({ ...state, promo: on === true }),
    setCode: (code) => write({ ...state, code }),
    /** What a link brought; a link without either changes nothing. @returns {boolean} whether it brought something */
    take(query) {
      const { code, ref } = fromLink(query);
      if (!code && !ref) return false;
      if ((code && code !== state.code) || (ref && ref !== state.ref)) write({ ...state, code: code ?? state.code, ref: ref ?? state.ref });
      return true;
    },
    /** One tap ends the test: everything is on again. @returns {() => void} takes it back (Undo) */
    stop() {
      const was = state;
      let tried = null;
      try {
        tried = storage?.getItem(TRY_KEY) ?? null;
        storage?.removeItem(TRY_KEY);
      } catch { /* private mode */ }
      if (tried) api.forget();
      write({ code: was.code, ref: was.ref });
      return () => {
        try { if (tried) storage?.setItem(TRY_KEY, tried); } catch { /* private mode */ }
        if (tried) api.forget();
        write(was);
      };
    },
    /** The plans are read again when they are next needed. */
    forget() {
      plans = null;
      loading = null;
    },
    /** Another tab (the admin page) wrote one of our keys. @param {string|null} key null: everything was cleared */
    changed(key) {
      if (key !== null && key !== LEVEL_KEY && key !== TRY_KEY) return;
      state = readJson(storage, LEVEL_KEY) ?? {};
      if (key !== LEVEL_KEY) api.forget();
      onChange();
    },
  };
  return api;
}
