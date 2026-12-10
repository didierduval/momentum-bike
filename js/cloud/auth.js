// Accounts (3.10, ARCHITECTURE §12): Supabase Auth over plain fetch — no SDK and no build step, so the same code
// serves Chrome, the Android app and later iOS. Two ways in:
//  - Google: an ID token from Chrome's Sign in with Google (js/cloud/google.js) or from Android's own sign-in sheet
//    (the bridge op auth.google: Google refuses its sign-in page inside an app's web view), exchanged at
//    /auth/v1/token?grant_type=id_token with a nonce (Supabase checks that the token carries the nonce's SHA-256);
//  - a code sent by email (/auth/v1/otp, then /auth/v1/verify with type 'email').
// The session (access and refresh tokens, the user's id and email) lives in kv 'account' on this device only: never in
// a backup, and gone with Settings › Delete all data. Pure helpers are exported for the tests; createAuth() touches
// nothing until it is called.

/** The kv key of this device's session. */
export const ACCOUNT_KV = 'account';

/** Refresh the access token this long (s) before it runs out. */
/** How long one call may take before it counts as no connection (a 1.5 MB upload on a slow line fits). */
export const CALL_TIMEOUT_MS = 60_000;
export const REFRESH_EARLY_S = 120;

/**
 * Error with a machine-readable `code`:
 * 'config' (no cloud project) · 'offline' (no connection) · 'rate' (too many tries: wait) · 'rejected' (a wrong or
 * old code, a refused token) · 'signed-out' (no session, or it ended) · 'unavailable' (the cloud is down or asleep) ·
 * 'cancelled' (the person closed the sign-in) · 'failed' (anything else). `detail` is the server's own error code.
 */
export class AuthError extends Error {
  /** @param {string} code @param {string} message @param {{ status?: number, detail?: string, cause?: unknown }} [x] */
  constructor(code, message, { status, detail, cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'AuthError';
    this.code = code;
    if (status !== undefined) this.status = status;
    if (detail) this.detail = detail;
  }
}

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@.]{2,}$/;

/** A usable email address (trimmed, lower case), or null. @param {unknown} text @returns {string|null} */
export function normalEmail(text) {
  if (typeof text !== 'string') return null;
  const v = text.trim().toLowerCase();
  return v.length <= 254 && EMAIL_RE.test(v) ? v : null;
}

/** The digits of an emailed code (spaces and dashes allowed in between), when there are 6 to 10 of them; else null. */
export function normalCode(text) {
  if (typeof text !== 'string' && typeof text !== 'number') return null;
  const v = String(text).replace(/[\s-]/g, '');
  return /^\d{6,10}$/.test(v) ? v : null;
}

const toHex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
const toB64Url = (bytes) => {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/**
 * A fresh nonce for a Google sign-in: `raw` goes to Supabase, `hashed` (its SHA-256, hex) to Google, which puts it in
 * the ID token. @param {Crypto} [crypto] @returns {Promise<{ raw: string, hashed: string }>}
 */
export async function makeNonce(crypto = globalThis.crypto) {
  const raw = toB64Url(crypto.getRandomValues(new Uint8Array(24)));
  const hashed = toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)));
  return { raw, hashed };
}

/**
 * The session kept on this device, from an auth answer ({ access_token, refresh_token, expires_in | expires_at,
 * user: { id, email } }), or null when it is not one. @param {unknown} body @param {number} nowS seconds
 * @returns {{ access: string, refresh: string, expiresAt: number, user: { id: string, email: string|null } }|null}
 */
export function sessionFrom(body, nowS) {
  if (!body || typeof body !== 'object') return null;
  const { access_token: access, refresh_token: refresh, user } = body;
  if (typeof access !== 'string' || !access || typeof refresh !== 'string' || !refresh) return null;
  if (!user || typeof user.id !== 'string' || !user.id) return null;
  const at = Number.isFinite(body.expires_at) ? body.expires_at
    : nowS + (Number.isFinite(body.expires_in) ? body.expires_in : 3600);
  return { access, refresh, expiresAt: at, user: { id: user.id, email: typeof user.email === 'string' ? user.email : null } };
}

/** A stored session as it should look, or null. @param {unknown} s */
export function validSession(s) {
  return s && typeof s === 'object' && typeof s.access === 'string' && s.access && typeof s.refresh === 'string'
    && s.refresh && Number.isFinite(s.expiresAt) && s.user && typeof s.user.id === 'string' && s.user.id ? s : null;
}

/**
 * The AuthError for a failed HTTP answer. @param {number} status @param {any} body the answer's JSON (or null)
 * @returns {AuthError}
 */
export function httpError(status, body) {
  const detail = String(body?.error_code ?? body?.code ?? body?.error ?? '') || undefined;
  const message = String(body?.msg ?? body?.message ?? body?.error_description ?? body?.error ?? `HTTP ${status}`);
  if (status === 429) return new AuthError('rate', message, { status, detail });
  if (status === 401 || status === 403 || status === 400 || status === 404 || status === 422) {
    return new AuthError('rejected', message, { status, detail });
  }
  if (status >= 500 || status === 0) return new AuthError('unavailable', message, { status, detail });
  return new AuthError('failed', message, { status, detail });
}

/**
 * The account client of one device.
 * @param {{ config: { url: string, key: string }, kv: { get: Function, set: Function, delete: Function },
 *   fetch?: typeof fetch, now?: () => number, onChange?: (user: { id: string, email: string|null }|null) => void }} opts
 */
export function createAuth({ config, kv, fetch: doFetch = (...a) => globalThis.fetch(...a), now = Date.now,
  onChange = () => {} }) {
  const base = String(config?.url ?? '').replace(/\/+$/, '');
  const key = String(config?.key ?? '');
  const ready = Boolean(base && key);
  let session = null;
  let loading = null;
  let refreshing = null;

  const nowS = () => Math.floor(now() / 1000);
  const headersFor = (token) => {
    const h = { apikey: key, 'Content-Type': 'application/json' };
    if (token) h.Authorization = `Bearer ${token}`;
    else if (key.startsWith('eyJ')) h.Authorization = `Bearer ${key}`;   // a legacy anon key is a JWT itself
    return h;
  };

  /** One HTTP call; JSON in and out. */
  async function call(path, { method = 'POST', body, token = null, headers = {} } = {}) {
    if (!ready) throw new AuthError('config', 'No cloud project is set up');
    let res;
    try {
      // a connection that never answers (a captive portal) gives up after a minute instead of holding every round
      const signal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(CALL_TIMEOUT_MS) : undefined;
      res = await doFetch(base + path, { method, headers: { ...headersFor(token), ...headers }, signal,
        body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (err) {
      throw new AuthError('offline', 'No connection', { cause: err });
    }
    let text = '';
    try {
      text = await res.text();
    } catch {
      text = '';
    }
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok) throw httpError(res.status, json);
    return { json, res };
  }

  async function keep(next) {
    const prevUser = session?.user?.id ?? null;
    session = next;
    try {
      if (next) await kv.set(ACCOUNT_KV, next, { durability: 'strict' });
      else await kv.delete(ACCOUNT_KV);
    } catch (err) {
      console.warn('[auth] session not stored', err);
    }
    if ((next?.user?.id ?? null) !== prevUser || !next) {
      try {
        onChange(next ? { ...next.user } : null);
      } catch (err) {
        console.error('[auth] change listener failed', err);
      }
    }
    return next;
  }

  async function signedInWith(body) {
    const next = sessionFrom(body, nowS());
    if (!next) throw new AuthError('failed', 'The cloud answered without a session');
    await keep(next);
    return { ...next.user };
  }

  const api = {
    /** Whether a cloud project is set up in this copy. */
    get ready() { return ready; },

    /** Read this device's session once (later calls share it). @returns {Promise<{ id, email }|null>} */
    load() {
      if (!loading) {
        loading = (async () => {
          try {
            session = validSession(await kv.get(ACCOUNT_KV, null));
          } catch (err) {
            console.warn('[auth] session not readable', err);
            session = null;
          }
          return session ? { ...session.user } : null;
        })();
      }
      return loading;
    },

    /** The signed-in person ({ id, email }), or null. */
    user() {
      return session ? { ...session.user } : null;
    },

    /** Email a sign-in code (an account is made on the first sign-in). @param {string} email */
    async sendCode(email) {
      const to = normalEmail(email);
      if (!to) throw new AuthError('rejected', 'Not an email address', { detail: 'email_address_invalid' });
      await call('/auth/v1/otp', { body: { email: to, create_user: true } });
      return to;
    },

    /** Sign in with the emailed code. @param {string} email @param {string} code @returns {Promise<{ id, email }>} */
    async verifyCode(email, code) {
      const to = normalEmail(email);
      const token = normalCode(code);
      if (!to || !token) throw new AuthError('rejected', 'Not a code', { detail: 'otp_invalid' });
      const { json } = await call('/auth/v1/verify', { body: { type: 'email', email: to, token } });
      return signedInWith(json);
    },

    /**
     * Sign in with a Google ID token and the raw nonce whose SHA-256 it carries.
     * @param {string} idToken @param {string} nonce @returns {Promise<{ id, email }>}
     */
    async signInWithIdToken(idToken, nonce) {
      if (typeof idToken !== 'string' || !idToken) throw new AuthError('failed', 'No ID token');
      const { json } = await call('/auth/v1/token?grant_type=id_token',
        { body: { provider: 'google', id_token: idToken, nonce } });
      return signedInWith(json);
    },

    /** A fresh access token (refreshed when it is about to run out). @returns {Promise<string>} */
    async token() {
      await api.load();
      if (!session) throw new AuthError('signed-out', 'Not signed in');
      if (session.expiresAt - nowS() > REFRESH_EARLY_S) return session.access;
      return (await api.refresh()).access;
    },

    /** Swap the refresh token for a new session (calls in flight share one). A refused one ends the session. */
    refresh() {
      if (!refreshing) {
        refreshing = (async () => {
          await api.load();
          const cur = session;
          if (!cur) throw new AuthError('signed-out', 'Not signed in');
          try {
            const { json } = await call('/auth/v1/token?grant_type=refresh_token',
              { body: { refresh_token: cur.refresh } });
            const next = sessionFrom(json, nowS());
            if (!next) throw new AuthError('failed', 'The cloud answered without a session');
            await keep(next);
            return next;
          } catch (err) {
            if (err?.code === 'rejected' && session === cur) {
              await keep(null);   // the account was deleted, or the session ended elsewhere
              throw new AuthError('signed-out', 'The session ended', { cause: err });
            }
            throw err;
          }
        })().finally(() => {
          refreshing = null;
        });
      }
      return refreshing;
    },

    /**
     * An authorised call to the project (the REST API of supabase/schema.sql). A 401 refreshes the session once.
     * @param {string} path e.g. '/rest/v1/items?…' @param {{ method?: string, body?: unknown, headers?: object }} [opts]
     * @returns {Promise<any>} the answer's JSON (null when empty)
     */
    async request(path, opts = {}) {
      let token = await api.token();
      try {
        return (await call(path, { ...opts, token })).json;
      } catch (err) {
        if (err?.status !== 401) throw err;
        token = (await api.refresh()).access;
        return (await call(path, { ...opts, token })).json;
      }
    },

    /** Sign out on this device (the server forgets this session; a failure there still signs out here). */
    async signOut() {
      await api.load();
      const cur = session;
      if (!cur) return;
      try {
        await call('/auth/v1/logout?scope=local', { token: cur.access });
      } catch {
        // offline or already ended: this device forgets it anyway
      }
      await keep(null);
    },

    /** Delete the account: every row of it and the user (supabase/schema.sql delete_my_account), then sign out. */
    async deleteAccount() {
      await api.request('/rest/v1/rpc/delete_my_account', { body: {} });
      await keep(null);
    },

    /** Forget the session here without asking the server (the session record was cleared, e.g. Delete all data). */
    async forget() {
      await keep(null);
    },
  };
  return api;
}
