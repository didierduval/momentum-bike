// One question over the network (4.0, docs/health/coach.md): a time limit, the rider's Stop, one more try when the
// provider is busy, and every failure as one of the codes of docs/health/README.md §6. A key travels in a header only:
// never in an address, and an error made here holds no key, no question and no answer — only a code and a reason.

/** @typedef {'off'|'key'|'quota'|'network'|'busy'|'refused'|'unreadable'|'aborted'} AiCode */

/** An error the app can show. `why` narrows the code for js/ai/index.js errorText(). */
export class AiError extends Error {
  /** @param {AiCode} code @param {string} [why] @param {{ status?: number, again?: boolean, waitMs?: number|null, simpler?: boolean }} [o] */
  constructor(code, why = '', { status = 0, again = false, waitMs = null, simpler = false } = {}) {
    super(`AI: ${code}${why ? ` (${why})` : ''}${status ? ` ${status}` : ''}`);
    this.name = 'AiError';
    Object.assign(this, { code, why, status, again, waitMs, simpler, sent: false });
  }
}

/** A question whose connection broke after this long had arrived: the answer was being written, and costs. */
const ARRIVED_MS = 2000;

/** The wait before the second try: what the provider asks for, else about 1.5 s. Longer than this: no second try. */
export const RETRY = Object.freeze({ baseMs: 1500, maxMs: 8000 });

/** A pause that the rider's Stop ends at once. */
export const pause = (ms, signal) => new Promise((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(new AiError('aborted')); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  if (signal?.aborted) stop();
  else signal?.addEventListener('abort', stop, { once: true });
});

/** retry-after in ms, or null. @param {Response} res */
function askedWait(res) {
  const s = Number(res.headers?.get?.('retry-after'));
  return Number.isFinite(s) && s > 0 ? s * 1000 : null;
}

async function bodyOf(res) {
  try {
    const v = JSON.parse(await res.text());
    return Array.isArray(v) ? v[0] ?? null : v;   // Google sometimes wraps its error in a list
  } catch {
    return null;
  }
}

/**
 * Send a question and read its answer: `read(res, beat)` for a good response (beat(): more arrived, the time limit
 * starts again), `fail(status, body)` → AiError for a bad one. An error says with `sent` that the question arrived and
 * an answer was on its way (stopped, too slow, the connection lost): it costs like an answer.
 * @template T @param {{ url: string, headers: Record<string, string>, body: object }} req
 * @param {{ fetch: typeof fetch, signal?: AbortSignal, timeoutMs: number, read: (res: Response, beat: () => void) => Promise<T>,
 *   fail: (status: number, body: any) => AiError, wait?: typeof pause }} o @returns {Promise<T>}
 */
export async function send(req, { fetch: go, signal, timeoutMs, read, fail, wait = pause }) {
  for (let turn = 0; ; turn += 1) {
    if (signal?.aborted) throw new AiError('aborted');
    const own = new AbortController();
    let late = false;
    let timer = null;
    const beat = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { late = true; own.abort(); }, timeoutMs);
    };
    const stop = () => own.abort();
    signal?.addEventListener('abort', stop, { once: true });
    const since = Date.now();
    let answering = false;
    let err;
    try {
      beat();
      const res = await go(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: own.signal,
        cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      answering = res.ok;
      if (res.ok) return await read(res, beat);
      err = fail(res.status, await bodyOf(res));
      err.waitMs = askedWait(res);
    } catch (e) {
      err = e instanceof AiError ? e : signal?.aborted ? new AiError('aborted')
        : new AiError('network', late ? 'timeout' : '');   // the original error stays out: it may name the request
      if (err !== e) err.sent = answering || late || signal?.aborted === true || Date.now() - since > ARRIVED_MS;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    }
    if (signal?.aborted) throw Object.assign(new AiError('aborted'), { sent: err.sent });
    const ms = err.waitMs ?? RETRY.baseMs;
    if (!err.again || turn > 0 || ms > RETRY.maxMs) throw err;
    await wait(ms, signal);
  }
}

/**
 * The events of a streamed answer, each `data:` as an object. @param {Response} res @param {() => void} beat
 */
export async function* events(res, beat) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  const parse = (block) => {
    const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
    if (!data || data === '[DONE]') return null;
    try { return JSON.parse(data); } catch { return null; }
  };
  for (;;) {
    const { done, value } = await reader.read();
    beat();
    rest = (rest + (done ? decoder.decode() : decoder.decode(value, { stream: true }))).replace(/\r\n/g, '\n');
    let at;
    while ((at = rest.indexOf('\n\n')) >= 0) {
      const x = parse(rest.slice(0, at));
      rest = rest.slice(at + 2);
      if (x) yield x;
    }
    if (done) {
      const x = parse(rest);
      if (x) yield x;
      return;
    }
  }
}
