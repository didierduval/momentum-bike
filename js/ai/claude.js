// Claude (Anthropic) behind the app's AI door (4.0, docs/health/coach.md): the Messages API called from the page with the
// rider's own key. Written against platform.claude.com/docs, read on 12 December 2026. No SDK: the app has no build step.
// Opus and Sonnet get `fallbacks: "default"`: when a safety filter declines a harmless question, the API asks the model
// Anthropic recommends instead (a beta; Haiku has none). A refusal that stays is told to the rider as one.

import { AiError } from './http.js';

const URL_MESSAGES = 'https://api.anthropic.com/v1/messages';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const count = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

const usageOf = (u) => ({ input: count(u?.input_tokens) + count(u?.cache_creation_input_tokens) + count(u?.cache_read_input_tokens),
  output: count(u?.output_tokens) });
const stopOf = (reason) => (reason === 'refusal' ? 'refused' : reason === 'max_tokens' || reason === 'model_context_window_exceeded'
  ? 'length' : 'done');

/** @type {import('./client.js').Provider} */
export const claude = {
  id: 'claude',

  request(q, { key, model }) {
    const fallback = !q.plain && !model.startsWith('claude-haiku');
    const last = q.turns.length - 1;
    return {
      url: URL_MESSAGES,
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2026-10-21',
        'anthropic-dangerous-direct-browser-access': 'true',
        ...(fallback ? { 'anthropic-beta': FALLBACK_BETA } : {}),
      },
      body: {
        model,
        max_tokens: q.maxTokens,
        system: q.system,
        messages: q.turns.map((m, i) => ({ role: m.role, content: i === last && q.image
          ? [{ type: 'image', source: { type: 'base64', media_type: q.image.type, data: q.image.data } }, { type: 'text', text: m.text }]
          : m.text })),
        output_config: { effort: q.effort, ...(q.schema ? { format: { type: 'json_schema', schema: q.schema } } : {}) },
        ...(fallback ? { fallbacks: 'default' } : {}),
        ...(q.stream ? { stream: true } : {}),
      },
    };
  },

  answer(body) {
    const text = (Array.isArray(body?.content) ? body.content : []).filter((b) => b?.type === 'text').map((b) => b.text).join('');
    return { text, usage: usageOf(body?.usage), stop: stopOf(body?.stop_reason) };
  },

  /** One streamed event into the answer so far. @param {{ text: string, usage: object, stop: string|null }} a */
  event(a, e) {
    if (e.type === 'message_start') a.usage = usageOf(e.message?.usage);
    else if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') a.text += e.delta.text ?? '';
    else if (e.type === 'message_delta') {
      if (e.delta?.stop_reason) a.stop = stopOf(e.delta.stop_reason);
      a.usage = { input: Math.max(a.usage.input, usageOf(e.usage).input), output: count(e.usage?.output_tokens) || a.usage.output };
    } else if (e.type === 'error') throw claude.fail(e.error?.type === 'overloaded_error' ? 529 : 500, e);
  },

  fail(status, body) {
    const type = String(body?.error?.type ?? '');
    const words = String(body?.error?.message ?? '');
    const spent = body?.error?.details?.error_code === 'enforced_spend_limit_reached';
    if (status === 401 || type === 'authentication_error') return new AiError('key', 'wrong', { status });
    if (status === 402 || spent || /credit balance|billing/i.test(words)) return new AiError('quota', 'credit', { status });
    if (status === 403) return new AiError('key', 'denied', { status });
    if (status === 404) return new AiError('key', 'model', { status });
    if (status === 413) return new AiError('unreadable', 'big', { status });
    if (status === 429) return new AiError('busy', 'rate', { status, again: true });
    if (status >= 500) return new AiError('busy', '', { status, again: true });
    return new AiError('unreadable', 'request', { status, simpler: /fallback|beta/i.test(words) });
  },
};
