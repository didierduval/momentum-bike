// The one way a question goes out, whoever answers (4.0, docs/health/coach.md): build the provider's request, send it,
// read the whole or the streamed answer, and hand back text, data and what it used. An answer that was cut off, refused
// or does not fit its schema is an error, never half a result.

import { parseAnswer } from '../core/ai-schemas.js';
import { claude } from './claude.js';
import { gemini } from './gemini.js';
import { AiError, events, send } from './http.js';

/**
 * @typedef {{ system: string, turns: { role: 'user'|'assistant', text: string }[], image?: { data: string, type: string }|null,
 *   schema?: object|null, effort: 'low'|'medium'|'high', maxTokens: number, stream?: boolean, plain?: boolean }} Question
 * @typedef {{ input: number, output: number }} Usage tokens; thinking counts as output
 * @typedef {{ id: string, request: (q: Question, who: { key: string, model: string }) => { url: string, headers: object, body: object },
 *   answer: (body: any) => { text: string, usage: Usage, stop: string }, event: (a: object, e: any) => void,
 *   fail: (status: number, body: any) => AiError }} Provider
 */

/** @type {Record<string, Provider>} */
export const PROVIDERS = Object.freeze({ claude, gemini });

/** Waits: a whole answer may think for a while; a streamed one must keep arriving. */
export const TIMEOUT = Object.freeze({ whole: 90_000, stream: 45_000 });

/**
 * A rough count when the provider could not say (stopped, timed out, connection lost): 4 characters a token, a photo
 * 1,500, and a usual answer — a sixth of what was allowed. @param {Question} q
 */
const guess = (q) => ({ input: Math.round((q.system.length + q.turns.reduce((n, m) => n + m.text.length, 0)
  + (q.schema ? JSON.stringify(q.schema).length : 0)) / 4) + (q.image ? 1500 : 0), output: Math.round(q.maxTokens / 6) });

/** What an answer that broke off used: its count comes at the start, so what it wrote since is missing there. */
const brokenOff = (q, a) => {
  const usual = guess(q);
  return { input: a.usage.input || usual.input, output: Math.max(a.usage.output, usual.output, Math.round(a.text.length / 3)) };
};

/**
 * Ask. Resolves to { text, data } — `data` the checked answer of `clean` when there is a schema.
 * @param {Question} q @param {{ provider: Provider, key: string, model: string, fetch: typeof fetch, signal?: AbortSignal,
 *   wait?: Function, onText?: (soFar: string) => void, clean?: (v: object) => any, used: (u: Usage) => void }} o
 *   used: called once per question that reached the provider, with what it used (a failure too)
 */
export async function ask(q, { provider, key, model, fetch, signal, wait, onText, clean, used }) {
  let a = { text: '', usage: { input: 0, output: 0 }, stop: null };
  const read = async (res, beat) => {
    if (!q.stream) {
      a = provider.answer(JSON.parse(await res.text()));
      return;
    }
    a = { text: '', usage: { input: 0, output: 0 }, stop: null };
    for await (const e of events(res, beat)) {
      const before = a.text.length;
      try {
        provider.event(a, e);
      } catch (err) {
        if (before > 0) err.again = false;   // words are on the screen already: never asked, and paid, a second time
        throw Object.assign(err, { sent: before > 0 });
      }
      if (a.text.length !== before) onText?.(a.text);
    }
  };
  const go = (x) => send(provider.request(x, { key, model }), { fetch, signal, wait, read, fail: provider.fail,
    timeoutMs: q.stream ? TIMEOUT.stream : TIMEOUT.whole });
  try {
    try {
      await go(q);
    } catch (err) {
      if (!err.simpler) throw err;
      await go({ ...q, plain: true });   // the API no longer knows our beta option: ask without it
    }
  } catch (err) {
    if (err.sent) used(brokenOff(q, a));
    throw err;
  }
  used(q.stream && a.stop === null ? brokenOff(q, a) : a.usage.input || a.usage.output ? a.usage : guess(q));
  if (a.stop === 'refused') throw new AiError('refused');
  if (a.stop === null) throw new AiError('network', 'cut');
  if (a.stop === 'length' && q.schema) throw new AiError('unreadable', 'length');
  if (!q.schema) {
    if (!a.text.trim()) throw new AiError('unreadable', 'empty');
    return { text: a.text, data: null, cut: a.stop === 'length' };
  }
  const raw = parseAnswer(a.text);
  const data = raw === null ? null : clean(raw);
  if (data === null) throw new AiError('unreadable', raw === null ? 'shape' : 'content');
  return { text: a.text, data, cut: false };
}
