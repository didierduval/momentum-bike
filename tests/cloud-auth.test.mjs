// Accounts (3.10, ARCHITECTURE §12): js/cloud/auth.js against a fake Supabase Auth — what each call sends (the
// publishable key, never a secret; the person's token once signed in), what it keeps (kv 'account', written strictly),
// how a session is refreshed (early, one refresh for many calls, a refused one signs out), a 401 tried once more; the
// config's public values; the helpers; and the texts Settings › Account shows (js/ui/account.js).
// Run: node --test tests/cloud-auth.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as A from '../js/cloud/auth.js';
import { CLOUD, cloudReady } from '../js/cloud/config.js';
import { signInErrorText, syncStatusText } from '../js/ui/account.js';
import { t } from '../js/ui/strings.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const CONFIG = Object.freeze({ url: 'https://proj.supabase.co/', key: 'sb_publishable_abcdefghijklmnopqrstuvwxyz' });
const NOW = Date.UTC(2026, 11, 9, 12);
const SAM = Object.freeze({ id: 'u-sam', email: 'sam@example.com' });

function fakeKv(start = {}) {
  const map = new Map(Object.entries(start));
  const writes = [];
  return {
    map, writes,
    get: async (k, fallback = null) => (map.has(k) ? structuredClone(map.get(k)) : fallback),
    set: async (k, v, opts) => { writes.push([k, opts]); map.set(k, structuredClone(v)); },
    delete: async (k) => { map.delete(k); },
  };
}

/** A fetch that answers by path (with or without its query): [status, json] or a function of the call. */
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init) => {
    const u = new URL(url);
    const call = { url, path: u.pathname + u.search, method: init.method, headers: init.headers,
      body: init.body === undefined ? undefined : JSON.parse(init.body) };
    calls.push(call);
    const route = routes[call.path] ?? routes[u.pathname];
    if (!route) throw new TypeError('Failed to fetch');
    const [status, body] = typeof route === 'function' ? await route(call) : route;
    return { ok: status >= 200 && status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) };
  };
  fn.calls = calls;
  return fn;
}
const answer = (n, expiresIn = 3600) => ({ access_token: `access-${n}`, refresh_token: `refresh-${n}`,
  expires_in: expiresIn, token_type: 'bearer', user: { ...SAM, aud: 'authenticated' } });
const stored = (n, leftS) => ({ access: `access-${n}`, refresh: `refresh-${n}`, expiresAt: NOW / 1000 + leftS, user: { ...SAM } });

test('the config: the project, its publishable key and the Google web client, all public; nothing secret anywhere', () => {
  assert.equal(cloudReady(CLOUD), true);
  assert.match(CLOUD.url, /^https:\/\/[a-z0-9]{20}\.supabase\.co$/);
  assert.match(CLOUD.key, /^sb_publishable_/);
  assert.match(CLOUD.googleClientId, /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/);
  assert.equal(CLOUD.emailCodes, false, 'Supabase\'s own mailer sends a link, not a code');
  assert.ok(Object.isFrozen(CLOUD));
  for (const rel of ['js/cloud/config.js', 'js/cloud/auth.js', 'js/cloud/sync.js', 'js/cloud/google.js', 'js/ui/account.js',
    'supabase/schema.sql']) {
    assert.doesNotMatch(read(rel), /sb_secret_|GOCSPX-|service_role['"]?\s*[:=]/, `${rel}: no secret`);
  }
  assert.equal(cloudReady({ url: '', key: '' }), false);
  assert.equal(cloudReady({ url: 'http://proj.supabase.co', key: CONFIG.key }), false, 'https only');
  assert.equal(cloudReady({ url: CONFIG.url, key: 'short' }), false);
});

test('a code by email: asked for with the publishable key alone; the session kept strictly; the change heard', async () => {
  const kv = fakeKv();
  const heard = [];
  const fetch = fakeFetch({ '/auth/v1/otp': [200, {}], '/auth/v1/verify': [200, answer(1)] });
  const auth = A.createAuth({ config: CONFIG, kv, fetch, now: () => NOW, onChange: (u) => heard.push(u) });
  assert.equal(auth.ready, true);
  assert.equal(await auth.sendCode('  Sam@Example.com '), 'sam@example.com');
  const [otp] = fetch.calls;
  assert.equal(otp.url, 'https://proj.supabase.co/auth/v1/otp');
  assert.equal(otp.method, 'POST');
  assert.deepEqual(otp.body, { email: 'sam@example.com', create_user: true });
  assert.equal(otp.headers.apikey, CONFIG.key);
  assert.equal(otp.headers.Authorization, undefined, 'a publishable key is no bearer token');
  assert.deepEqual(await auth.verifyCode('sam@example.com', '123 456'), SAM);
  assert.deepEqual(fetch.calls[1].body, { type: 'email', email: 'sam@example.com', token: '123456' });
  assert.deepEqual(heard, [SAM]);
  assert.deepEqual(kv.writes, [['account', { durability: 'strict' }]]);
  assert.deepEqual(kv.map.get('account'), stored(1, 3600));
  assert.deepEqual(auth.user(), SAM);
  await assert.rejects(auth.verifyCode('sam@example.com', '12'), { code: 'rejected' });
  await assert.rejects(auth.sendCode('not an email'), { code: 'rejected' });
  assert.equal(fetch.calls.length, 2, 'refused before anything is sent');
});

test('Google: the ID token and the raw nonce go to the id_token grant; the token carries the nonce\'s SHA-256', async () => {
  const nonce = await A.makeNonce();
  assert.match(nonce.raw, /^[A-Za-z0-9_-]{32}$/, '24 random bytes, base64url');
  assert.equal(nonce.hashed, createHash('sha256').update(nonce.raw).digest('hex'));
  assert.notEqual((await A.makeNonce()).raw, nonce.raw);
  const fetch = fakeFetch({ '/auth/v1/token?grant_type=id_token': [200, answer(1)] });
  const auth = A.createAuth({ config: CONFIG, kv: fakeKv(), fetch, now: () => NOW });
  assert.deepEqual(await auth.signInWithIdToken('header.payload.sig', nonce.raw), SAM);
  assert.deepEqual(fetch.calls[0].body, { provider: 'google', id_token: 'header.payload.sig', nonce: nonce.raw });
  await assert.rejects(auth.signInWithIdToken('', nonce.raw), { code: 'failed' });
  const refused = A.createAuth({ config: CONFIG, kv: fakeKv(), now: () => NOW,
    fetch: fakeFetch({ '/auth/v1/token': [400, { error_code: 'bad_jwt', msg: 'Bad ID token' }] }) });
  await assert.rejects(refused.signInWithIdToken('x', 'y'), { code: 'rejected', detail: 'bad_jwt' });
  assert.equal(refused.user(), null);
});

test('token(): refreshed two minutes before it runs out, one refresh for calls at once; a refused one signs out', async () => {
  let now = NOW;
  const heard = [];
  const kv = fakeKv({ account: stored(1, 100) });
  let refuse = false;
  const fetch = fakeFetch({ '/auth/v1/token?grant_type=refresh_token': () => (refuse
    ? [400, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }] : [200, answer(2)]) });
  const auth = A.createAuth({ config: CONFIG, kv, fetch, now: () => now, onChange: (u) => heard.push(u) });
  assert.deepEqual(await auth.load(), SAM, 'the session kept on this device');
  assert.deepEqual(await Promise.all([auth.token(), auth.token(), auth.token()]), ['access-2', 'access-2', 'access-2']);
  assert.equal(fetch.calls.length, 1);
  assert.deepEqual(fetch.calls[0].body, { refresh_token: 'refresh-1' });
  assert.equal(await auth.token(), 'access-2', 'fresh: no call');
  assert.equal(fetch.calls.length, 1);
  assert.deepEqual(heard, [], 'the same person: no change to hear');
  now += 3600_000;
  refuse = true;
  await assert.rejects(auth.token(), { code: 'signed-out' });
  assert.deepEqual(heard, [null]);
  assert.equal(kv.map.has('account'), false);
  assert.equal(auth.user(), null);
  await assert.rejects(auth.token(), { code: 'signed-out' });
});

test('request(): the person\'s token as bearer; a 401 refreshes once and tries again', async () => {
  let n = 0;
  const fetch = fakeFetch({
    '/rest/v1/items': () => (++n === 1 ? [401, { message: 'JWT expired' }] : [200, [{ kind: 'ride', id: 'r1' }]]),
    '/auth/v1/token?grant_type=refresh_token': [200, answer(3)],
  });
  const auth = A.createAuth({ config: CONFIG, kv: fakeKv({ account: stored(1, 3600) }), fetch, now: () => NOW });
  assert.deepEqual(await auth.request('/rest/v1/items?select=kind,id', { method: 'GET' }), [{ kind: 'ride', id: 'r1' }]);
  assert.deepEqual(fetch.calls.map((c) => [c.method, c.path, c.headers.Authorization ?? null]), [
    ['GET', '/rest/v1/items?select=kind,id', 'Bearer access-1'],
    ['POST', '/auth/v1/token?grant_type=refresh_token', null],
    ['GET', '/rest/v1/items?select=kind,id', 'Bearer access-3'],
  ]);
  assert.equal(fetch.calls[0].body, undefined, 'a GET sends no body');
  const post = await auth.request('/rest/v1/items', { body: [{ a: 1 }], headers: { Prefer: 'return=representation' } });
  assert.deepEqual(post, [{ kind: 'ride', id: 'r1' }]);
  assert.equal(fetch.calls.at(-1).headers.Prefer, 'return=representation');
  assert.equal(fetch.calls.at(-1).headers['Content-Type'], 'application/json');
});

test('failures: no project, no connection, too many tries, the cloud down, a refusal — each its code', async () => {
  const none = A.createAuth({ config: { url: '', key: '' }, kv: fakeKv(), fetch: fakeFetch({}) });
  assert.equal(none.ready, false);
  await assert.rejects(none.sendCode('sam@example.com'), { code: 'config' });
  const offline = A.createAuth({ config: CONFIG, kv: fakeKv(), fetch: fakeFetch({}) });
  await assert.rejects(offline.sendCode('sam@example.com'), { code: 'offline' });
  await assert.rejects(offline.request('/rest/v1/items'), { code: 'signed-out' });
  assert.deepEqual([429, 400, 401, 403, 404, 422, 500, 503, 0, 418].map((s) => A.httpError(s, null).code),
    ['rate', 'rejected', 'rejected', 'rejected', 'rejected', 'rejected', 'unavailable', 'unavailable', 'unavailable', 'failed']);
  const err = A.httpError(422, { error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
  assert.deepEqual([err.code, err.status, err.detail, err.message], ['rejected', 422, 'otp_expired',
    'Token has expired or is invalid']);
  assert.ok(err instanceof A.AuthError && err instanceof Error);
});

test('signing out tells the server and forgets here, even offline; deleting the account calls delete_my_account', async () => {
  const heard = [];
  const kv = fakeKv({ account: stored(1, 3600) });
  const out = A.createAuth({ config: CONFIG, kv, fetch: fakeFetch({}), now: () => NOW, onChange: (u) => heard.push(u) });
  await out.signOut();
  assert.deepEqual(heard, [null]);
  assert.equal(kv.map.has('account'), false);
  await out.signOut();
  assert.deepEqual(heard, [null], 'already out: nothing more');

  const fetch = fakeFetch({ '/auth/v1/logout': [204, undefined], '/rest/v1/rpc/delete_my_account': [204, undefined] });
  const del = A.createAuth({ config: CONFIG, kv: fakeKv({ account: stored(1, 3600) }), fetch, now: () => NOW });
  await del.deleteAccount();
  assert.deepEqual(fetch.calls.map((c) => [c.method, c.path, c.headers.Authorization, c.body]),
    [['POST', '/rest/v1/rpc/delete_my_account', 'Bearer access-1', {}]]);
  assert.equal(del.user(), null);
  const kept = A.createAuth({ config: CONFIG, kv: fakeKv({ account: stored(1, 3600) }), now: () => NOW,
    fetch: fakeFetch({ '/rest/v1/rpc/delete_my_account': [503, { message: 'down' }] }) });
  await assert.rejects(kept.deleteAccount(), { code: 'unavailable' });
  assert.deepEqual(kept.user(), SAM, 'not deleted: still signed in');
});

test('a legacy anon key (a JWT itself) is also the bearer token while no one is signed in', async () => {
  const fetch = fakeFetch({ '/auth/v1/otp': [200, {}] });
  const auth = A.createAuth({ config: { url: CONFIG.url, key: 'eyJhbGciOiJIUzI1NiJ9.anon.sig' }, kv: fakeKv(), fetch });
  await auth.sendCode('sam@example.com');
  assert.equal(fetch.calls[0].headers.Authorization, 'Bearer eyJhbGciOiJIUzI1NiJ9.anon.sig');
});

test('helpers: emails, codes, sessions', () => {
  assert.equal(A.normalEmail(' Leo@Example.COM '), 'leo@example.com');
  for (const bad of ['', 'leo', 'leo@', '@x.fr', 'leo@x', 'le o@x.fr', null, 42]) assert.equal(A.normalEmail(bad), null, String(bad));
  assert.equal(A.normalCode('12 34-56'), '123456');
  assert.equal(A.normalCode(12345678), '12345678');
  for (const bad of ['12345', '12345678901', 'abc123', null]) assert.equal(A.normalCode(bad), null, String(bad));
  assert.deepEqual(A.sessionFrom(answer(1), 1000), { access: 'access-1', refresh: 'refresh-1', expiresAt: 4600, user: SAM });
  assert.equal(A.sessionFrom({ ...answer(1), expires_at: 99 }, 1000).expiresAt, 99);
  assert.equal(A.sessionFrom({ ...answer(1), user: null }, 1000), null);
  assert.equal(A.sessionFrom({ access_token: 'x' }, 1000), null);
  assert.equal(A.validSession({ access: 'a', refresh: 'r', expiresAt: 1, user: { id: 'u' } })?.access, 'a');
  assert.equal(A.validSession({ access: 'a', refresh: '', expiresAt: 1, user: { id: 'u' } }), null);
});

test('Settings › Account: what a failed sign-in says, and the Sync row\'s state', () => {
  assert.equal(signInErrorText({ code: 'cancelled' }), null, 'closed by the person: nothing to say');
  assert.equal(signInErrorText({ code: 'offline' }), t('acc.err.offline'));
  assert.equal(signInErrorText({ code: 'rate' }), t('acc.err.rate'));
  assert.equal(signInErrorText({ code: 'no-account' }), t('acc.err.noGoogle'));
  assert.equal(signInErrorText({ code: 'rejected', detail: 'otp_expired' }), t('acc.err.code'));
  assert.equal(signInErrorText({ code: 'rejected', detail: 'bad_jwt' }), t('acc.err.failed'));
  assert.equal(signInErrorText(new Error('?')), t('acc.err.failed'));
  const now = new Date(2026, 11, 9, 15, 30).getTime();
  assert.equal(syncStatusText(null, now), '');
  assert.equal(syncStatusText({ state: 'off', lastAt: null }, now), '');
  assert.equal(syncStatusText({ state: 'syncing', lastAt: null }, now), 'Syncing…');
  assert.equal(syncStatusText({ state: 'idle', lastAt: null }, now), 'Not synced yet');
  assert.match(syncStatusText({ state: 'idle', lastAt: new Date(2026, 11, 9, 14, 5).getTime() }, now), /^Last synced at 14:05$/);
  assert.match(syncStatusText({ state: 'idle', lastAt: new Date(2026, 11, 7, 9).getTime() }, now), /^Last synced \S/);
  assert.equal(syncStatusText({ state: 'offline', lastAt: 1 }, now), t('acc.sync.offline'));
  assert.equal(syncStatusText({ state: 'error', error: 'unavailable', lastAt: 1 }, now), t('acc.sync.asleep'));
  assert.equal(syncStatusText({ state: 'error', error: 'failed', lastAt: 1 }, now), t('acc.sync.error'));
  assert.equal(syncStatusText({ state: 'error', error: 'other-account', lastAt: 1 }, now), t('acc.sync.otherAccount'));
  assert.equal(syncStatusText({ state: 'idle', lastAt: new Date(2026, 11, 9, 14, 5).getTime(), held: 2 }, now),
    "Last synced at 14:05 · 2 items from your account couldn't be added here: a list is full, or Momentum needs an update.");
  assert.match(syncStatusText({ state: 'idle', lastAt: null, held: 1 }, now), /^Not synced yet · 1 item from your account/);
});
