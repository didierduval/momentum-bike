// Settings of the AI features (4.0): settings.health.ai, one value (one cloud doc). The API key is never here: it
// stays in this device's own kv record ('ai'), out of the cloud and out of backups. Pure and import-free, so
// js/core/settings.js can read it while it loads.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Who answers: Claude (Anthropic) or Gemini (Google), each with the rider's own API key. */
export const AI_PROVIDERS = Object.freeze(['claude', 'gemini']);

export const AI_DEFAULTS = Object.freeze({
  provider: 'claude',
  model: null,      // a model id of the provider; null: the provider's default in js/ai
});

/** @param {unknown} raw @returns {typeof AI_DEFAULTS} */
export function validateAiSettings(raw) {
  const s = isObj(raw) ? raw : {};
  return {
    provider: AI_PROVIDERS.includes(s.provider) ? s.provider : AI_DEFAULTS.provider,
    model: typeof s.model === 'string' && /^[a-z0-9][a-z0-9.-]{0,59}$/.test(s.model) ? s.model : null,
  };
}
