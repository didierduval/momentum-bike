// Settings of the AI features (4.0): settings.health.ai, one value (one cloud doc). The API key is never here: it
// stays in this device's own kv record ('ai'), out of the cloud and out of backups. Pure and import-free, so
// js/core/settings.js can read it while it loads.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Who answers: Claude (Anthropic) or Gemini (Google), each with the rider's own API key. */
export const AI_PROVIDERS = Object.freeze(['claude', 'gemini']);

/** The parts of the log the coach may read (js/core/ai-summary.js); each can be switched off under "What I send". */
export const AI_PARTS = Object.freeze(['about', 'goals', 'workouts', 'weight', 'food', 'water', 'fasting', 'supplements']);

/** The monthly limits offered, US dollars (null: none). The limit is this device's own brake, not the provider's. */
export const AI_LIMITS = Object.freeze([2, 5, 10, 20, null]);

export const AI_DEFAULTS = Object.freeze({
  provider: 'claude',
  model: null,                 // a model id of the provider; null: the provider's default (js/core/ai-models.js)
  limitUsd: 5,                 // no more questions this month on this device once the estimate reaches it; null: no limit
  off: Object.freeze([]),      // AI_PARTS the coach does not get
});

/** @param {unknown} raw @returns {{ provider: string, model: string|null, limitUsd: number|null, off: string[] }} */
export function validateAiSettings(raw) {
  const s = isObj(raw) ? raw : {};
  const limit = s.limitUsd;
  return {
    provider: AI_PROVIDERS.includes(s.provider) ? s.provider : AI_DEFAULTS.provider,
    model: typeof s.model === 'string' && /^[a-z0-9][a-z0-9.-]{0,59}$/.test(s.model) ? s.model : null,
    limitUsd: limit === null || (typeof limit === 'number' && Number.isFinite(limit) && limit >= 0 && limit <= 1000) ? limit
      : AI_DEFAULTS.limitUsd,
    off: Array.isArray(s.off) ? AI_PARTS.filter((p) => s.off.includes(p)) : [],
  };
}
