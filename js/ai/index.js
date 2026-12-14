// ctx.ai (4.0, ARCHITECTURE §10 D62, docs/health/README.md): the app's AI features behind one small door, whoever answers
// (Claude or Gemini, with the rider's own API key kept on this device). The contract the trackers build on:
//   ready()                        a key is on this device and the rider is an adult
//   load()                         read the key (js/app.js, before the first page); later changes emit 'ai'
//   meal({ text, image, signal })  → { items: [{ name, amount, unit: 'g'|'ml', n }], note }  a meal in words or a photo;
//                                  n: { kcal, protein, carbs, fat, fiber, sugar, salt } for that amount (null: unknown)
//   label({ kind: 'food', image, signal })        → { name, per: 100, unit: 'g'|'ml', n }    a nutrition table's photo
//   label({ kind: 'supplement', image, signal })  → { name, dose, unit }                     a pack's photo (DOSE_UNITS)
//   errorText(err)                 what to tell the rider, in their language
// image: a Blob (a photo; made smaller before it is sent). A refusal rejects with err.code: 'off' | 'key' | 'quota' |
// 'network' | 'busy' | 'refused' | 'unreadable' | 'aborted'.
// The coach's own pages also use: info(), saveKey(), removeKey(), setAdult(), test(), chat(), review(), workout(),
// memory() and remember() (docs/health/coach.md); "Film it" uses exercise() (4.4, js/ui/film-ai.js), the setup week() (4.9,
// js/ui/setup-ai.js).
// Two records of this device's kv, in no backup, no cloud and no log: 'ai' { v, keys: { claude, gemini }, adult } and
// 'aiCoach' { v, chat, reviews, use } (js/core/ai-chat.js). The key leaves this module only into a request's header.

import { STRINGS, t } from '../ui/strings.js';
import { LANG } from '../core/format.js';
import { cleanCoach } from '../core/ai-chat.js';
import { addUse, cleanKey, costUsd, keyProblem, keyTail, modelFor, monthUse, overLimit } from '../core/ai-models.js';
import { AI_DEFAULTS, AI_PROVIDERS } from '../core/ai-settings.js';
import { isMinor } from '../core/health-age.js';
import { ageOn } from '../core/settings.js';
import { AiError } from './http.js';

export const KEY_KV = 'ai';
export const COACH_KV = 'aiCoach';

/** Only a page on this computer may ask for the mock (?ai=mock): the released app never offers it. @param {Location} [loc] */
export const mockWanted = (loc = globalThis.location) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(loc?.hostname ?? '')
  && new URLSearchParams(loc.search ?? '').get('ai') === 'mock';

/** The key record as read: only keys that could be one. @param {unknown} raw */
function cleanRecord(raw) {
  const r = raw !== null && typeof raw === 'object' ? raw : {};
  const keys = {};
  for (const p of AI_PROVIDERS) {
    const k = cleanKey(typeof r.keys?.[p] === 'string' ? r.keys[p] : '');
    if (keyProblem(p, k) === null) keys[p] = k;
  }
  return { v: 1, keys, adult: r.adult === true };
}

/**
 * @param {{ getSettings: () => object, kv: object, emit: (type: string, payload?: object) => void, fetch?: typeof fetch,
 *   now?: () => number, wait?: Function, shrink?: Function, mock?: boolean, lang?: string }} deps the last six: for tests
 */
export function createAi({ getSettings, kv, emit, fetch = (...a) => globalThis.fetch(...a), now = Date.now, wait, shrink,
  mock = mockWanted(), lang = LANG }) {
  let rec = cleanRecord(null);
  let coach = cleanCoach(null);
  let net = fetch;
  let chain = Promise.resolve();
  const own = () => getSettings()?.health?.ai ?? AI_DEFAULTS;
  const model = () => modelFor(own());
  const key = () => rec.keys[own().provider] ?? null;
  const minor = () => isMinor(getSettings(), now());
  const adult = () => !minor() && (rec.adult || ageOn(getSettings()?.profile, now()) !== null);
  const ready = () => key() !== null && adult();

  /** One write after the other, so a slow one never undoes a newer one. */
  const write = (name, value) => {
    const run = chain.then(() => kv.set(name, value));
    chain = run.catch(() => {});
    return run;
  };
  const keep = async (next) => {
    await write(KEY_KV, next);
    rec = next;
    emit('ai', {});
  };
  const used = (usage) => {
    coach = { ...coach, use: addUse(coach.use, costUsd(model(), usage), now()) };
    write(COACH_KV, coach).catch(() => console.warn('[ai] the month\'s use was not saved'));
  };

  /** Everything a question needs, or the reason it cannot be asked. */
  const who = async () => {
    if (!ready()) throw new AiError('off', minor() ? 'minor' : '');
    if (overLimit(monthUse(coach.use, now()), own().limitUsd)) throw new AiError('quota', 'limit');
    if (globalThis.navigator?.onLine === false && !mock) throw new AiError('network', 'offline');
    const { PROVIDERS } = await import('./client.js');
    return { provider: PROVIDERS[own().provider], key: key(), model: model().id, fetch: net, wait, used };
  };
  /** A job of js/ai/jobs.js, loaded when it is first needed. */
  const job = (name) => async (o = {}) => {
    const asker = await who();
    const jobs = await import('./jobs.js');
    return jobs[name](o, { asker, lang, shrink });
  };

  return {
    ready,
    async load() {
      try {
        rec = cleanRecord(await kv.get(KEY_KV, null));
        coach = cleanCoach(await kv.get(COACH_KV, null));
        if (mock) {
          const m = await import('../../dev/ai-mock.js');
          net = m.mockFetch;
          rec = { ...rec, keys: { ...m.MOCK_KEYS }, adult: true };
        }
      } catch {
        console.warn('[ai] this device\'s AI record could not be read');   // never the error: it may hold the record
      }
    },
    meal: job('meal'),
    label: job('label'),
    errorText(err) {
      const code = err instanceof AiError || typeof err?.code === 'string' ? err.code : '';
      const p = { who: t(`ai.who.${own().provider}`) };
      for (const k of [`ai.err.${code}.${err?.why}`, `ai.err.${code}`]) if (Object.hasOwn(STRINGS, k)) return t(k, p);
      return t('err.generic');
    },

    // ---- the coach's pages ----
    /** adult: 'yes', 'ask' (no date of birth: the rider has to say so) or 'no' (under 18). Never the key, only its end. */
    info() {
      const m = model();
      const tails = {};
      for (const p of AI_PROVIDERS) tails[p] = rec.keys[p] ? keyTail(rec.keys[p]) : null;
      return { provider: own().provider, model: m, tails, adult: minor() ? 'no' : adult() ? 'yes' : 'ask',
        use: monthUse(coach.use, now()), limitUsd: own().limitUsd, off: own().off, mock };
    },
    /** @returns {Promise<string|null>} what is wrong with it (js/core/ai-models.js keyProblem), or null once it is kept */
    async saveKey(provider, text) {
      const k = cleanKey(text);
      const problem = keyProblem(provider, k);
      if (problem === null) await keep({ ...rec, keys: { ...rec.keys, [provider]: k } });
      return problem;
    },
    async removeKey(provider) {
      const { [provider]: gone, ...keys } = rec.keys;
      if (gone) await keep({ ...rec, keys });
    },
    setAdult: (yes) => keep({ ...rec, adult: yes === true }),
    test: job('test'),
    chat: job('chat'),
    review: job('review'),
    workout: job('workout'),
    exercise: job('exercise'),
    week: job('week'),   // 4.9 the setup (js/ui/setup-ai.js)
    memory: () => ({ chat: coach.chat, reviews: coach.reviews }),
    /** Change what the coach keeps on this device. @param {(m: { chat: object[], reviews: object[] }) => object} change */
    async remember(change) {
      const before = coach;
      const next = cleanCoach({ ...coach, ...change({ chat: coach.chat, reviews: coach.reviews }), use: coach.use });
      coach = next;
      try {
        await write(COACH_KV, next);
      } catch (err) {
        if (coach === next) coach = before;   // not kept: what is shown stays what is stored
        throw err;
      }
    },
  };
}
