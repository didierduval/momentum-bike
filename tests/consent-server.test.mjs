// Consent for health data on the server (4.14, ARCHITECTURE §10 D78 and §12.5): supabase/consent.sql and its undo file. The
// reading tests always run. The rule tests need a real Postgres: Docker with the image postgres:17-alpine, and
// MOMENTUM_PG=docker (some seconds); without it they are skipped:
//   MOMENTUM_PG=docker node --test tests/consent-server.test.mjs
// Everybody here is made up.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canRun, lit, sqlFile, startPg } from '../tools/social-pg.mjs';
import { CONSENT_FIELD, consentState } from '../js/cloud/consent.js';

const FILE = sqlFile('supabase/consent.sql');
const UNDO = sqlFile('supabase/consent-undo.sql');
const plain = (s) => s.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
const POLICIES = ['items: only with consent, add', 'items: only with consent, change'];

// ---- what the files say ----------------------------------------------------------------------------------------------

test('only additions: two restrictive rules, for adding and for changing rows; reading and deleting stay as they are', () => {
  const text = plain(FILE);
  const rules = [...text.matchAll(/create policy "([^"]+)" on public\.items as restrictive for (\w+) to authenticated\s+with check \(\(select consent\.given\(\)\)\);/g)]
    .map(([, name, cmd]) => `${name}: ${cmd}`);
  assert.deepEqual(rules, [`${POLICIES[0]}: insert`, `${POLICIES[1]}: update`]);
  assert.equal(text.match(/create policy/g).length, 2);
  assert.doesNotMatch(text, /\busing\s*\(/i, 'no rule on which rows may be read, changed or deleted');
  for (const [, name] of text.matchAll(/drop policy if exists "([^"]+)"/g)) assert.ok(POLICIES.includes(name), name);
  assert.doesNotMatch(text, /drop (table|schema|function|type|column|trigger)|alter (table|schema|function)|truncate|delete from|insert into|update public/i);
  assert.match(text, /^\s*begin;[\s\S]*\bcommit;\s*$/, 'all of it or nothing');
});

test('the helper reads the asking account\'s own decision from auth.users, not from the token', () => {
  const fn = /create or replace function consent\.given\(\) returns boolean\s+language plpgsql stable security definer set search_path = '' as \$\$([\s\S]*?)\$\$;/.exec(FILE);
  assert.ok(fn, 'no argument, a fixed search path');
  assert.match(fn[1], new RegExp(`select u\\.raw_user_meta_data -> '${CONSENT_FIELD}' into c from auth\\.users u where u\\.id = auth\\.uid\\(\\);`));
  assert.doesNotMatch(plain(FILE), /auth\.jwt|request\.jwt|user_metadata/);
  assert.match(FILE, /revoke all on schema consent from public;\s+revoke all on schema consent from anon;\s+grant usage on schema consent to authenticated;/);
  assert.match(FILE, /revoke all on function consent\.given\(\) from public, anon;\s+grant execute on function consent\.given\(\) to authenticated;/);
  assert.doesNotMatch(plain(FILE), /grant [^;]* to [^;]*\b(anon|public)\b/i);
  assert.doesNotMatch(plain(FILE), /create (or replace )?function public\./, 'nothing the API offers');
});

test('a time counts in the app\'s own form, consent from version 1 on, and given must be later than withdrawn', () => {
  const app = /const ISO_RE = \/(.+)\/;/.exec(readFileSync(new URL('../js/cloud/consent.js', import.meta.url), 'utf8'))[1];
  const server = /form constant text := '([^']+)';/.exec(FILE)[1];
  assert.equal(app.replaceAll('\\d', '[0-9]').replace('(?:\\.', '([.]'), server);
  assert.match(plain(FILE), /\(c ->> 'v'\)::numeric < 1 or \(c ->> 'v'\)::numeric % 1 <> 0/);
  assert.match(plain(FILE), /return given_at is not null and \(withdrawn_at is null or withdrawn_at < given_at\);/);
});

test('the undo file takes back only what consent.sql adds', () => {
  const text = plain(UNDO);
  assert.deepEqual([...text.matchAll(/drop policy if exists "([^"]+)" on public\.items;/g)].map((m) => m[1]), POLICIES);
  assert.deepEqual([...text.matchAll(/\bdrop (\w+)/g)].map((m) => m[1]), ['policy', 'policy', 'schema']);
  assert.match(text, /drop schema if exists consent cascade;/);
  assert.match(text, /^\s*begin;[\s\S]*\bcommit;\s*$/);
});

test('no invisible character in the files', () => {
  for (const [name, text] of [['consent', FILE], ['undo', UNDO]]) {
    assert.doesNotMatch(text, /[\p{Cf}\p{Co}\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/u, name);
  }
});

// ---- what a real server does -------------------------------------------------------------------------------------------

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// ana takes consent back and gives it again, ben consents, cleo never decided, dan is for the decisions one by one, eli
// deletes the account
const NAMES = ['ana', 'ben', 'cleo', 'dan', 'eli'];
const P = Object.fromEntries(NAMES.map((n, i) => [n, id(i + 1)]));
const T1 = '2026-12-15T10:00:00.000Z';
const T2 = '2026-12-15T11:00:00.000Z';
const T3 = '2026-12-15T12:00:00.000Z';
const YES = { v: 1, given: T1, withdrawn: null };
const TAKEN_BACK = { v: 1, given: T1, withdrawn: T2 };

// decisions the server must read as js/cloud/consent.js consentState() does
const SAME_AS_APP = [
  undefined, null, {}, 'yes', [1], true,
  YES, { v: 1, given: T1 }, TAKEN_BACK, { v: 1, given: T2, withdrawn: T1 }, { v: 1, given: T1, withdrawn: T1 },
  { v: 1, given: '2026-12-15T10:00:00Z', withdrawn: T1 },                        // the same time written two ways
  { v: 1, given: null, withdrawn: T1 }, { v: 1, given: null, withdrawn: null }, { given: T1 },
  { v: 0, given: T1 }, { v: -1, given: T1 }, { v: '1', given: T1 }, { v: 1.5, given: T1 }, { v: true, given: T1 },
  { v: 2, given: T1, withdrawn: null },                                          // a later text: the app asks, the server lets it be
  { v: 1, given: '2026-12-15' }, { v: 1, given: '2026-12-15 10:00:00Z' }, { v: 1, given: '2026-12-15T10:00:00+00:00' },
  { v: 1, given: '2026-12-15T10:00:00.000z' }, { v: 1, given: ' 2026-12-15T10:00:00.000Z' },
  { v: 1, given: '2026-12-15T10:00:00.1234567Z' }, { v: 1, given: 1797328800000 }, { v: 1, given: '٢٠٢٦-١٢-١٥T10:00:00Z' },
  { v: 1, given: T1, withdrawn: 'yesterday' }, { v: 1, given: T1, withdrawn: 12 },
  { v: 1, given: T1, withdrawn: '2026-12-15T11:00:00+00:00' },                   // another form counts as none here too
  { v: 1, given: '2026-12-15T10:00:00.1234Z', withdrawn: '2026-12-15T10:00:00.1231Z' },   // the same millisecond
  { v: 1, given: '2026-12-15T10:00:00.123456Z', withdrawn: '2026-12-15T10:00:00.122999Z' },
  { v: 1, given: '2026-12-15T24:00:00Z', withdrawn: '2026-12-15T23:59:59.999Z' },
  { v: 1, given: T3, withdrawn: T2, more: 'x' },
];
// the app's form but no time: only hand-made, and the server refuses where the app may not
const HAND_MADE = [
  { v: 1, given: '2026-02-30T10:00:00.000Z' },                                   // the app reads 2 March
  { v: 1, given: '0000-01-01T00:00:00.000Z' },
  { v: 1, given: T1, withdrawn: '2026-12-15T10:60:00Z' },                        // the app takes it for none
];

const on = process.env.MOMENTUM_PG === 'docker' && canRun();
describe('on a real Postgres', { skip: on ? false : 'MOMENTUM_PG=docker switches this on', concurrency: false }, () => {
  let pg;
  let empty;
  let once;
  const UPSERT = ' on conflict (user_id, kind, id) do update set data = excluded.data, deleted = excluded.deleted,'
    + ' updated_at = excluded.updated_at, device = excluded.device';
  const insert = (owner, key, at) => 'insert into public.items (user_id, kind, id, data, updated_at, device)'
    + ` values ('${P[owner]}', 'ride', ${lit(key)}, '{"sec": 1800}', ${at}, 'phone-1')`;
  /** A row as the app sends it: 'merge' the push (merge-duplicates), 'ignore' a device joining (ignore-duplicates). */
  const write = (who, { owner = who, key = 'r1', at = Date.now(), how = 'merge' } = {}) => pg.as(P[who], insert(owner, key, at)
    + (how === 'merge' ? UPSERT : how === 'ignore' ? ' on conflict (user_id, kind, id) do nothing' : '') + ' returning id');
  const change = (who, key = 'r1') => pg.as(P[who], `update public.items set data = '{"sec": 1}', updated_at = updated_at + 1 where id = ${lit(key)} returning id`);
  const mine = async (who) => (await pg.as(P[who], 'select id from public.items order by id')).split('\n').filter(Boolean);
  const decide = (who, rec) => pg.query(`update auth.users set raw_user_meta_data = ${lit({ full_name: who, [CONSENT_FIELD]: rec })} where id = '${P[who]}'`);
  const given = async (who) => (await pg.as(P[who], 'select consent.given()')) === 't';
  const refused = (p) => assert.rejects(p, (e) => {
    assert.equal(e.code, '42501', e.message);
    assert.match(e.message, /row-level security policy/);
    return true;
  });

  before(async () => {
    pg = await startPg('momentum-consent-test');
    await pg.base();
    for (const [n, i] of Object.entries(P)) await pg.query(`insert into auth.users (id, email) values ('${i}', '${n}@example.org')`);
    empty = pg.dump();
    await pg.file('supabase/consent.sql');
    once = pg.dump();
  });
  after(() => pg?.stop());

  test('running it again is safe', async () => {
    await pg.file('supabase/consent.sql');
    assert.equal(pg.dump(), once);
  });

  test('the server reads the decision as the app does', async () => {
    for (const rec of SAME_AS_APP) {
      await decide('dan', rec);
      assert.equal(await given('dan'), consentState(rec) === 'given', JSON.stringify(rec ?? 'nothing'));
    }
    await pg.query(`update auth.users set raw_user_meta_data = '{"health_consent": {"v": 1.0, "given": "${T1}"}}' where id = '${P.dan}'`);
    assert.equal(await given('dan'), true, 'v written 1.0');
    await pg.query(`update auth.users set raw_user_meta_data = null where id = '${P.dan}'`);
    assert.equal(await given('dan'), false, 'no metadata at all');
  });

  test('a value of the app\'s form that is no time refuses, also where the app would sync', async () => {
    for (const rec of HAND_MADE) {
      await decide('dan', rec);
      assert.equal(consentState(rec), 'given', JSON.stringify(rec));
      assert.equal(await given('dan'), false, JSON.stringify(rec));
    }
  });

  test('without consent nothing is added or changed; reading and deleting stay, so taking it back deletes the copy', async () => {
    await refused(write('ana', { how: 'plain' }));
    await refused(write('ana'));
    await refused(write('ana', { how: 'ignore' }));
    assert.deepEqual(await mine('ana'), []);

    await decide('ana', YES);
    assert.equal(await write('ana', { key: 'r1' }), 'r1');
    assert.equal(await write('ana', { key: 'r2', how: 'ignore' }), 'r2');
    assert.equal(await write('ana', { key: 'r1' }), 'r1', 'a newer change of the same row');
    assert.equal(await change('ana'), 'r1');

    await decide('ana', TAKEN_BACK);
    await refused(write('ana', { key: 'r3', how: 'plain' }));
    await refused(write('ana', { key: 'r1' }));
    await refused(write('ana', { key: 'r1', how: 'ignore' }));
    await refused(change('ana'));
    assert.deepEqual(await mine('ana'), ['r1', 'r2'], 'still readable');
    const gone = await pg.as(P.ana, `delete from public.items where user_id = '${P.ana}' returning id`);
    assert.deepEqual(gone.split('\n').sort(), ['r1', 'r2'], 'the app deletes the account\'s copy');
    assert.deepEqual(await mine('ana'), []);

    await decide('ana', { v: 1, given: T3, withdrawn: T2 });
    assert.equal(await write('ana', { key: 'r1', how: 'ignore' }), 'r1', 'given again: the device joins afresh');
  });

  test('a withdrawal counts at once, whatever the token still says', async () => {
    await decide('ben', TAKEN_BACK);
    const token = { sub: P.ben, role: 'authenticated', user_metadata: { [CONSENT_FIELD]: YES } };   // made before it
    await refused(pg.query(`begin;\nselect set_config('request.jwt.claims', ${lit(token)}, true) \\g /dev/null\n`
      + `set local role authenticated;\n${insert('ben', 'b0', Date.now())};\ncommit;`));
  });

  test('each account\'s consent is its own', async () => {
    await decide('ben', YES);
    await decide('ana', TAKEN_BACK);
    assert.equal(await write('ben', { key: 'b1' }), 'b1');
    await refused(write('ben', { owner: 'ana', key: 'a1', how: 'plain' }));
    await refused(write('ana', { key: 'a1', how: 'plain' }));
    await refused(write('cleo', { how: 'plain' }));
    assert.deepEqual(await mine('ben'), ['b1']);
  });

  test('a visitor gets nothing, and the helper answers only for who asks', async () => {
    await assert.rejects(pg.as(null, 'select consent.given()'), /permission denied/);
    await assert.rejects(pg.as(null, insert('ben', 'v1', 1)), /permission denied/);
    assert.equal(await given('ben'), true);
    assert.equal(await given('ana'), false);
    await assert.rejects(pg.as(P.ana, `select consent.given('${P.ben}')`), /does not exist/);
    assert.equal(await pg.query(`select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname like '%consent%'`), '0', 'nothing the API offers');
  });

  test('Delete account goes on working without consent', async () => {
    await pg.query(`${insert('eli', 'e1', 1)}; ${insert('eli', 'e2', 1)}`);
    await decide('eli', TAKEN_BACK);
    await pg.rpc(P.eli, 'delete_my_account');
    assert.equal(await pg.query(`select count(*) from public.items where user_id = '${P.eli}'`), '0');
    assert.equal(await pg.query(`select count(*) from auth.users where id = '${P.eli}'`), '0');
  });

  test('running schema.sql again keeps the consent rules', async () => {
    await pg.file('supabase/schema.sql');
    assert.equal(await pg.query(`select string_agg(policyname || ' ' || cmd, ', ' order by policyname) from pg_policies
      where tablename = 'items' and permissive = 'RESTRICTIVE'`), `${POLICIES[0]} INSERT, ${POLICIES[1]} UPDATE`);
    await refused(write('ana', { key: 'a2', how: 'plain' }));
  });

  test('the undo file leaves the server as it was, and the file can come back after it', async () => {
    await pg.file('supabase/consent-undo.sql');
    assert.equal(pg.dump(), empty);
    assert.equal(await write('ana', { key: 'u1', how: 'plain' }), 'u1', 'without the rule rows go in as before');
    await pg.file('supabase/consent.sql');
    await refused(write('ana', { key: 'u2', how: 'plain' }));
  });
});
