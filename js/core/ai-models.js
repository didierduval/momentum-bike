// The AI models Momentum offers, what they cost and what an API key looks like (4.0, docs/health/coach.md). Pure.
// Prices: US dollars per million tokens, read on 12 December 2026 from platform.claude.com and aistudio.google.com (the
// links are in coach.md). What is shown to the rider is an estimate: the provider's bill counts.

/**
 * @typedef {{ id: string, name: string, provider: 'claude'|'gemini', in: number, out: number, size: 'best'|'mid'|'small' }} AiModel
 * in, out: $ per million tokens (thinking is billed as output by both); size: how it is described to the rider
 */

/** Best first per provider. The default is claude-opus-5-5 and gemini-4-hydrogen. @type {readonly AiModel[]} */
export const AI_MODELS = Object.freeze([
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', provider: 'claude', in: 4, out: 20, size: 'best' },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', provider: 'claude', in: 2, out: 10, size: 'mid' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', provider: 'claude', in: 0.1, out: 0.5, size: 'small' },
  { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', provider: 'gemini', in: 1.5, out: 7.5, size: 'mid' },
  { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', provider: 'gemini', in: 0.3, out: 2.5, size: 'small' },
  { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', provider: 'gemini', in: 4, out: 20, size: 'best' },
].map(Object.freeze));

const DEFAULT_MODEL = Object.freeze({ claude: 'claude-opus-5-5', gemini: 'gemini-4-hydrogen' });

/** @param {string} provider @returns {AiModel[]} */
export const modelsOf = (provider) => AI_MODELS.filter((m) => m.provider === provider);

/** The model in use: the chosen one when the provider has it, else the provider's default. @param {{ provider: string, model: string|null }} ai */
export function modelFor(ai) {
  const own = modelsOf(ai.provider);
  return own.find((m) => m.id === ai.model) ?? own.find((m) => m.id === DEFAULT_MODEL[ai.provider]) ?? AI_MODELS[0];
}

const count = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/** What an answer cost, $. @param {AiModel} model @param {{ input?: number, output?: number }} usage tokens */
export const costUsd = (model, usage) => (count(usage?.input) * model.in + count(usage?.output) * model.out) / 1e6;

/**
 * A typical request's tokens, our own estimate until real answers come in: a 1,200 × 900 photo is 1,419 tokens for Claude
 * (one per 28 × 28 px), the instructions, the schema and the rider's words about 1,000; the answer with its thinking
 * 900. A question to the coach carries the summary and the last messages.
 */
export const TYPICAL = Object.freeze({
  meal: Object.freeze({ input: 2400, output: 900 }),
  chat: Object.freeze({ input: 2000, output: 700 }),
  review: Object.freeze({ input: 1800, output: 1100 }),
  workout: Object.freeze({ input: 5500, output: 2500 }),
  exercise: Object.freeze({ input: 2600, output: 900 }),
  week: Object.freeze({ input: 6000, output: 3500 }),
});

/** @param {AiModel} model @param {keyof typeof TYPICAL} what @returns {number} cents (US) */
export const typicalCents = (model, what) => costUsd(model, TYPICAL[what]) * 100;

/** The month an amount counts for, on the device's clock: "2026-12". @param {number} now */
export function monthKey(now) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** This device's use this month; an older month starts again at zero. @param {unknown} raw @param {number} now */
export function monthUse(raw, now) {
  const month = monthKey(now);
  const same = raw !== null && typeof raw === 'object' && raw.month === month;
  return { month, usd: same ? count(raw.usd) : 0, calls: same ? Math.round(count(raw.calls)) : 0 };
}

/** @param {unknown} raw @param {number} usd @param {number} now */
export function addUse(raw, usd, now) {
  const u = monthUse(raw, now);
  return { month: u.month, usd: u.usd + count(usd), calls: u.calls + 1 };
}

/** May another question go out this month? @param {{ usd: number }} use @param {number|null} limitUsd */
export const overLimit = (use, limitUsd) => limitUsd !== null && use.usd >= limitUsd;

/** A pasted key without the spaces and line breaks a copy brings along. @param {unknown} text */
export const cleanKey = (text) => String(text ?? '').replace(/[\s\u200b\ufeff]+/g, '');

/**
 * What is wrong with a pasted key, before it is ever sent: null when it looks right. A Claude subscription's token and
 * an admin key are not API keys; a key of the other provider is a mix-up.
 * @param {'claude'|'gemini'} provider @param {string} key cleaned
 * @returns {null|'empty'|'shape'|'subscription'|'admin'|'other'}
 */
export function keyProblem(provider, key) {
  if (!key) return 'empty';
  if (!/^[\x21-\x7e]+$/.test(key) || key.length < 20 || key.length > 300) return 'shape';
  if (provider === 'gemini') return key.startsWith('sk-ant-') ? 'other' : null;
  if (key.startsWith('sk-ant-oat')) return 'subscription';
  if (key.startsWith('sk-ant-admin')) return 'admin';
  if (/^(AIza|AQ\.)/.test(key)) return 'other';
  return key.startsWith('sk-ant-') ? null : 'shape';
}

/** The end of a key, all that is ever shown of it. @param {string} key */
export const keyTail = (key) => key.slice(-4);
