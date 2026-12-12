// Gemini (Google) behind the app's AI door (4.0, docs/health/coach.md): the Interactions API with the rider's own key from
// Google AI Studio, in the x-goog-api-key header (never ?key= in the address). Written against aistudio.google.com/docs,
// read on 12 December 2026. `store: false`: Google otherwise keeps an interaction for later calls; the app sends the last
// messages itself.

import { AiError } from './http.js';

const URL_INTERACTIONS = 'https://generativelanguage.googleapis.com/v1beta/interactions';
/** "The answer was blocked" codes, sent as errors. */
const BLOCKED = new Set(['safety', 'prohibited_content', 'blocklist', 'spii', 'recitation', 'content_blocked', 'jailbreak', 'language']);
const count = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

const usageOf = (u) => ({ input: count(u?.total_input_tokens), output: count(u?.total_output_tokens) + count(u?.total_thought_tokens) });
const stopOf = (status) => (status === 'completed' ? 'done' : status === 'incomplete' ? 'length' : 'failed');

/** @type {import('./client.js').Provider} */
export const gemini = {
  id: 'gemini',

  request(q, { key, model }) {
    const last = q.turns.length - 1;
    return {
      url: q.stream ? `${URL_INTERACTIONS}?alt=sse` : URL_INTERACTIONS,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: {
        model,
        store: false,
        system_instruction: q.system,
        input: q.turns.map((m, i) => ({ type: m.role === 'user' ? 'user_input' : 'model_output', content: [
          ...(i === last && q.image ? [{ type: 'image', data: q.image.data, mime_type: q.image.type }] : []),
          { type: 'text', text: m.text }] })),
        generation_config: { thinking_level: q.effort, max_output_tokens: q.maxTokens },
        ...(q.schema ? { response_format: { type: 'text', mime_type: 'application/json', schema: q.schema } } : {}),
        ...(q.stream ? { stream: true } : {}),
      },
    };
  },

  answer(body) {
    const text = (Array.isArray(body?.steps) ? body.steps : []).filter((s) => s?.type === 'model_output')
      .flatMap((s) => (Array.isArray(s.content) ? s.content : [])).filter((c) => c?.type === 'text').map((c) => c.text).join('');
    const stop = stopOf(body?.status);
    if (stop === 'failed' && body?.error) throw gemini.fail(Number(body.error.status) || 500, body);
    return { text, usage: usageOf(body?.usage), stop: stop === 'failed' ? 'refused' : stop };
  },

  event(a, e) {
    if (e.event_type === 'step.delta' && e.delta?.type === 'text') a.text += e.delta.text ?? '';
    else if (e.event_type === 'interaction.completed') {
      a.usage = usageOf(e.interaction?.usage);
      a.stop = stopOf(e.interaction?.status ?? 'completed');
      if (a.stop === 'failed') a.stop = 'refused';
    } else if (e.event_type === 'error') throw gemini.fail(BLOCKED.has(e.error?.code) ? 400 : 500, e);
  },

  fail(status, body) {
    const code = String(body?.error?.code ?? '').toLowerCase();
    const grpc = String(body?.error?.status ?? '').toLowerCase();
    const reasons = (Array.isArray(body?.error?.details) ? body.error.details : []).map((d) => String(d?.reason ?? ''));
    const words = String(body?.error?.message ?? '');
    if (BLOCKED.has(code)) return new AiError('refused', '', { status });
    if (status === 401 || code === 'authentication' || reasons.includes('API_KEY_INVALID') || /api key (not valid|expired)/i.test(words)) {
      return new AiError('key', 'wrong', { status });
    }
    if (status === 402 || code === 'payment_required') return new AiError('quota', 'credit', { status });
    if (code === 'failed_precondition' || grpc === 'failed_precondition') return new AiError('quota', 'billing', { status });
    if (status === 403) return new AiError('key', 'denied', { status });
    if (status === 404) return new AiError('key', 'model', { status });
    if (status === 413) return new AiError('unreadable', 'big', { status });
    if (status === 429) {
      return code === 'quota_exceeded' ? new AiError('quota', 'day', { status }) : new AiError('busy', 'rate', { status, again: true });
    }
    if (status >= 500) return new AiError('busy', '', { status, again: true });
    return new AiError('unreadable', 'request', { status });
  },
};
