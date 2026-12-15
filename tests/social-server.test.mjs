// The friends' server part (4.12.1, ARCHITECTURE §10 D76). The reading tests always run. The rule tests need a real
// Postgres: Docker with the image postgres:17-alpine, and MOMENTUM_PG=docker (about a minute); without it they are skipped:
//   MOMENTUM_PG=docker node --test tests/social-server.test.mjs
// Everybody here is made up. Each hole the three outside reviews proved (15 Dec 2026) has a test of its own below ("hole: …").

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { SQL_FILES, canRun, lit, sqlFile, startPg } from '../tools/social-pg.mjs';
import { SERVER_CALLS } from '../js/social/server.js';
import { CHEERS, FACES, LIVE_KINDS, METRICS, REACTIONS, cardOk, seesShare } from '../js/core/social.js';

const ONE = sqlFile(SQL_FILES[0]);
const TWO = sqlFile(SQL_FILES[1]);
const UNDO = sqlFile('supabase/social-undo.sql');
const plain = (s) => s.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

// ---- what the files say ----------------------------------------------------------------------------------------------

test('every table has row level security, and nobody may read or write one', () => {
  const tables = [...plain(ONE).matchAll(/create table if not exists public\.(soc_\w+)/g)].map((m) => m[1]);
  assert.equal(tables.length, 20);
  const listed = /foreach tbl in array array\[([\s\S]*?)\]/.exec(ONE)[1].match(/soc_\w+/g);
  assert.deepEqual([...listed].sort(), [...tables].sort(), 'each one is in the list that switches RLS on');
  assert.doesNotMatch(plain(ONE), /grant (all|select|insert|update|delete)/i);
  assert.doesNotMatch(plain(ONE), /create policy/i, 'no table is read past the functions');
  assert.doesNotMatch(plain(ONE), /security invoker/i);
});

test('only additions: nothing that exists is changed or dropped', () => {
  for (const text of [plain(ONE), plain(TWO)]) {
    assert.doesNotMatch(text, /drop (table|schema|function|type|column)/i);
    assert.doesNotMatch(text, /alter table public\.(?!%I|soc_)/i);
    for (const [, name] of text.matchAll(/drop policy if exists "([^"]+)"/g)) assert.match(name, /^(soc_|social: )/);
  }
  for (const [, name] of plain(UNDO).matchAll(/public\.(\w+)/g)) assert.match(name, /^soc_/);
});

test('hole: no invisible character in the server files (direction marks are written as escapes)', () => {
  for (const [name, text] of [['one', ONE], ['two', TWO], ['undo', UNDO]]) {
    assert.doesNotMatch(text, /[\p{Cf}\p{Co}\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/u, name);
  }
  assert.match(ONE, /\\\\u200e\\\\u200f\\\\u202a-\\\\u202e\\\\u2066-\\\\u2069/);
});

test('every function has a fixed search path, and the app asks only for functions that are there', () => {
  const functions = [...ONE.matchAll(/create or replace function (public|social)\.(\w+)\(([\s\S]*?)\) returns[\s\S]*?\$\$/g)];
  for (const [whole, , name] of functions) assert.match(whole, /set search_path = ''/, name);
  const there = new Map(functions.map(([, , name, args]) => [name, args]));
  for (const [call, [fn, ...args]] of Object.entries(SERVER_CALLS)) {
    assert.ok(there.has(fn), `${call} → ${fn}`);
    assert.deepEqual([...there.get(fn).matchAll(/(?:^|,\s*)(p\w*) /g)].map((m) => m[1]), args, fn);
  }
});

test('the app and the server know the same pictures, cheers and kinds', () => {
  const inList = (re) => re.exec(ONE)[1].match(/'(\w+)'/g).map((x) => x.slice(1, -1));
  assert.deepEqual(inList(/create table if not exists public\.soc_reactions[\s\S]*?kind in \(([^)]*)\)/), Object.keys(REACTIONS));
  assert.deepEqual(inList(/create table if not exists public\.soc_cheers[\s\S]*?kind in \(([^)]*)\)/), Object.keys(CHEERS));
  assert.deepEqual(inList(/create table if not exists public\.soc_live[\s\S]*?what in \(([^)]*)\)/).sort(), [...LIVE_KINDS].sort());
  assert.deepEqual(inList(/metric in \(([^)]*)\)\),/), [...METRICS]);
  for (const f of Object.keys(FACES)) assert.match(`${f}-8`, /^[a-z]{2,12}-[1-8]$/);
});

// ---- what a real server does ---------------------------------------------------------------------------------------------

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// ana shares; ben is her friend, cleo follows her, dan is a stranger, eva was blocked by ana, finn is 17 and ana's friend,
// gil is 17 and nobody's friend, hugo is in her group only, ivo never joined; jo, kai, lu, mo and nia are for one test each,
// oli … vic for the second review's holes, xia, yan, zoe for the third's
const NAMES = ['ana', 'ben', 'cleo', 'dan', 'eva', 'finn', 'gil', 'hugo', 'ivo', 'jo', 'kai', 'lu', 'mo', 'nia', 'oli', 'pia', 'rui', 'sol',
  'tom', 'uma', 'vic', 'xia', 'yan', 'zoe'];
const P = Object.fromEntries(NAMES.map((n, i) => [n, id(i + 1)]));   // the accounts: never seen outside the server
const Q = {};                                                          // the people: their own ids, as the app knows them
const EVERYBODY = [...NAMES.slice(0, 9), 'visitor'];
const uid = (n) => (n === 'visitor' ? null : P[n]);
const RUN = { card: { t: 'run', sec: 1800, m: 5000 }, kind: 'session' };
const yearsAgo = (n) => `${new Date().getFullYear() - n}-01-01`;

const on = process.env.MOMENTUM_PG === 'docker' && canRun();
describe('on a real Postgres', { skip: on ? false : 'MOMENTUM_PG=docker switches this on', concurrency: false }, () => {
  let pg;
  let empty;
  let group;
  const told = [];   // every answer, to look for account ids in it at the end
  const rpc = async (who, fn, args) => { const r = await pg.rpc(uid(who), fn, args); told.push(JSON.stringify(r)); return r; };
  const refused = (p, code) => assert.rejects(p, (e) => { assert.match(e.message, code instanceof RegExp ? code : new RegExp(`^soc:${code}$`)); return true; });
  const share = (who, audience, more = {}) => rpc(who, 'soc_share', { p: { ...RUN, audience, happened: new Date().toISOString(), ...more } });
  const join = async (n, born = '1990', more = {}) => {
    const me = await rpc(n, 'soc_join', { p_name: n, p_handle: `${n}_1`, p_face: more.face ?? 'fox-1', p_born: born });
    if (me?.id) Q[n] = me.id;
    return me;
  };
  const befriend = async (x, y) => {
    const { code } = await rpc(y, 'soc_me');
    assert.equal(await rpc(x, 'soc_friend', { p_whom: Q[y], p_do: 'ask', p_code: code }), 'asked');
    assert.equal(await rpc(y, 'soc_friend', { p_whom: Q[x], p_do: 'yes' }), 'friends');
  };
  const feedOf = async (who, p = {}) => (who === 'visitor' ? [] : (await rpc(who, 'soc_feed', { p })).map((s) => s.id));
  const sees = async (who, c) => (await rpc(who, 'soc_challenges')).some((x) => x.id === c);
  const make = (who, p) => rpc(who, 'soc_challenge_make', { p: { name: 'Ten days', metric: 'min', days: 10, ...p } });
  const put = (who, name, size = 1000) => pg.as(uid(who), `insert into storage.objects (bucket_id, name, metadata) values ('social', ${lit(name)}, ${lit({ size })})`);
  const reads = async (who, name) => (await pg.as(uid(who), `select name from storage.objects where bucket_id = 'social' and name = ${lit(name)}`)) === name;

  before(async () => {
    pg = await startPg();
    await pg.base();
    for (const [n, i] of Object.entries(P)) {
      await pg.query(`insert into auth.users values ('${i}', '${n}@example.org'); insert into auth.identities (user_id, provider, provider_id) values ('${i}', 'google', 'g-${n}')`);
    }
    empty = pg.dump();
    for (const f of SQL_FILES) await pg.file(f);
    for (const f of SQL_FILES) await pg.file(f);   // twice is as good as once
    for (const n of ['ana', 'ben', 'cleo', 'dan', 'eva', 'hugo', 'kai', 'lu', 'mo']) await join(n);
    for (const n of ['finn', 'gil']) await join(n, yearsAgo(17), { face: 'owl-2' });
    await befriend('ben', 'ana');
    await befriend('finn', 'ana');
    await rpc('ana', 'soc_set', { p: { follow: 'all', findable: true } });
    assert.equal(await rpc('cleo', 'soc_follow', { p_whom: Q.ana, p_do: 'ask' }), 'following');
    group = await rpc('ana', 'soc_group_make', { p_name: 'Sunday' });
    const { code } = (await rpc('ana', 'soc_groups'))[0];
    await rpc('hugo', 'soc_group_join', { p_code: code });
    await rpc('ana', 'soc_block', { p_whom: Q.eva, p_on: true });
  });
  after(() => pg?.stop());

  test('each person has an id of their own, not the account\'s', async () => {
    for (const n of Object.keys(Q)) {
      assert.notEqual(Q[n], P[n], n);
      assert.equal(await rpc(n, 'soc_folder'), Q[n], 'the folder of the files is the person id');
    }
    assert.equal(await rpc('ivo', 'soc_folder'), null);
  });

  test('nobody is visible who did not join, and nothing is shared by joining', async () => {
    assert.equal(await rpc('ivo', 'soc_me'), null);
    const me = await rpc('dan', 'soc_me');
    assert.equal(me.findable, false);
    assert.equal(me.live, false);
    assert.equal(me.follow, 'ask');
    assert.deepEqual(await rpc('dan', 'soc_feed', { p: { from: 'all' } }), []);
    assert.deepEqual((await rpc('dan', 'soc_find', { p_text: 'ben' })), [], 'who did not say so is not found');
    assert.deepEqual((await rpc('dan', 'soc_find', { p_text: 'ana' })).map((w) => w.name), ['ana']);
    assert.deepEqual(await rpc('eva', 'soc_find', { p_text: 'ana' }), [], 'not by somebody blocked');
    assert.deepEqual(await rpc('gil', 'soc_find', { p_text: 'ana' }), [], 'not by somebody of 17');
  });

  test('a visitor and somebody who did not join get nothing at all', async () => {
    assert.equal(await rpc('visitor', 'soc_version'), 3);
    for (const fn of ['soc_me', 'soc_folder', 'soc_circle', 'soc_groups', 'soc_challenges', 'soc_live_now', 'soc_feed', 'soc_cheers']) {
      await refused(rpc('visitor', fn), /permission denied/);
    }
    for (const fn of ['soc_circle', 'soc_groups', 'soc_challenges', 'soc_live_now', 'soc_feed', 'soc_cheers']) await refused(rpc('ivo', fn), 'not-joined');
    await refused(rpc('ivo', 'soc_post', { p_id: id(1) }), 'not-joined');
  });

  test('hole: no table can be read by anybody, only the functions answer', async () => {
    await share('ana', 'all');
    await rpc('ana', 'soc_live_set', { p_what: 'run' });
    const tables = (await pg.query(`select relname from pg_class where relname like 'soc\\_%' and relkind = 'r'`)).split('\n');
    assert.equal(tables.length, 20);
    for (const name of tables) {
      for (const who of [P.ben, P.dan, null]) {
        await refused(pg.as(who, `select count(*) from public.${name}`), /permission denied/);
        await refused(pg.as(who, `delete from public.${name}`), /permission denied/);
      }
      await refused(pg.as(P.ana, `delete from public.${name}`), /permission denied/);
      await refused(pg.as(P.ana, `insert into public.${name} default values`), /permission denied/);
    }
    assert.equal(await pg.query(`select count(*) from pg_policies where tablename like 'soc\\_%'`), '0');
    for (const who of [P.dan, null]) {
      for (const f of ['social.sees(null, null)', 'social.new_code()', `social.limited('${Q.ana}', 'x', 1, '1 day')`, `social.who('${Q.ana}', '${Q.ben}')`,
        'social.my_id()', 'social.need()', `social.mark('google', 'g-ana')`]) {
        await refused(pg.as(who, `select ${f}`), /permission denied/);
      }
    }
  });

  test('who sees a share: each audience for each person, as the app says too', async () => {
    const want = {
      me: ['ana'], chosen: ['ana', 'ben'], group: ['ana', 'hugo'], friends: ['ana', 'ben', 'finn'],
      followers: ['ana', 'ben', 'cleo', 'finn'], all: ['ana', 'ben', 'cleo', 'dan', 'finn', 'hugo'],
    };
    const rel = {
      friends: (a, b) => [a, b].includes(Q.ana) && [Q.ben, Q.finn].some((x) => [a, b].includes(x)),
      follows: (a, b) => a === Q.cleo && b === Q.ana, blocked: (a, b) => [a, b].includes(Q.eva) && [a, b].includes(Q.ana),
      minor: (a) => a === Q.finn || a === Q.gil, joined: (a) => Boolean(a), reported: () => false, inGroup: (a, g) => g === group && [Q.ana, Q.hugo].includes(a),
    };
    for (const [name, list] of Object.entries(want)) {
      const audience = name === 'group' ? 'chosen' : name;
      const extra = name === 'chosen' ? { people: [Q.ben, Q.dan, Q.cleo] } : name === 'group' ? { groups: [group] } : {};
      const s = await share('ana', audience, extra);
      for (const who of EVERYBODY) {
        const yes = list.includes(who);
        assert.equal(seesShare(Q[who], { id: s, author: Q.ana, audience, ...extra }, rel), yes, `the app: ${name}, ${who}`);
        if (who === 'visitor' || who === 'ivo') continue;
        assert.equal((await rpc(who, 'soc_post', { p_id: s })) !== null, yes, `one share: ${name}, ${who}`);
        const anywhere = new Set([...await feedOf(who), ...await feedOf(who, { from: 'all' }), ...await feedOf(who, { who: Q.ana }), ...await feedOf(who, { group })]);
        assert.equal(anywhere.has(s), yes, `the feed: ${name}, ${who}`);
        if (!yes) {
          await refused(rpc(who, 'soc_react', { p_id: s, p_kind: 'clap' }), 'gone');
          await refused(rpc(who, 'soc_comment', { p_id: s, p_text: 'Hello' }), 'gone');
          await refused(rpc(who, 'soc_report', { p_what: 'post', p_target: s, p_reason: 'spam' }), 'gone');
          assert.deepEqual(await rpc(who, 'soc_comments', { p_id: s }), []);
        }
        if (who !== 'ana') await refused(rpc(who, 'soc_share_set', { p_id: s, p: { audience: 'all' } }), 'gone');
        if (who !== 'ana') assert.equal(await rpc(who, 'soc_share_drop', { p_id: s }), null);
      }
      assert.notEqual(await rpc('ana', 'soc_post', { p_id: s }), null, 'nobody else could delete it');
    }
  });

  test('hole: a share for a group is closed once its author left the group', async () => {
    const g = await rpc('kai', 'soc_group_make', { p_name: 'Kai' });
    await rpc('dan', 'soc_group_join', { p_code: (await rpc('kai', 'soc_groups')).find((x) => x.id === g).code });
    const s = await rpc('dan', 'soc_share', { p: { ...RUN, audience: 'chosen', groups: [g], happened: new Date().toISOString() } });
    assert.notEqual(await rpc('kai', 'soc_post', { p_id: s }), null);
    await rpc('dan', 'soc_group_leave', { p_id: g });
    assert.equal(await rpc('kai', 'soc_post', { p_id: s }), null);
    assert.deepEqual(await feedOf('kai', { group: g }), []);
    assert.equal(seesShare(Q.kai, { id: s, author: Q.dan, audience: 'chosen', groups: [g] }, { joined: () => true, blocked: () => false, reported: () => false,
      friends: () => false, minor: () => false, follows: () => false, inGroup: (a) => a === Q.kai }), false, 'the app says the same');
    await rpc('kai', 'soc_group_leave', { p_id: g });
  });

  test('an audience changes afterwards, at once', async () => {
    const s = await share('ana', 'all');
    assert.notEqual(await rpc('dan', 'soc_post', { p_id: s }), null);
    await rpc('ana', 'soc_share_set', { p_id: s, p: { audience: 'friends' } });
    assert.equal(await rpc('dan', 'soc_post', { p_id: s }), null);
    assert.notEqual(await rpc('ben', 'soc_post', { p_id: s }), null);
    await rpc('ana', 'soc_share_set', { p_id: s, p: { audience: 'me' } });
    assert.equal(await rpc('ben', 'soc_post', { p_id: s }), null);
    await refused(rpc('ana', 'soc_share_set', { p_id: s, p: { audience: 'chosen', people: [Q.dan] } }), 'nobody');
  });

  test('only known fields get into a card, the same as in the app', async () => {
    const good = [['session', RUN.card], ['session', { t: 'walk', sec: 60, n: 'Round the lake', pts: [0, 0, 500, 1000] }],
      ['achievement', { badge: 'streak-7' }], ['goal', { goal: 'week', pct: 100, done: true }], ['challenge', { n: 'Ten days', metric: 'days', v: 4 }]];
    const bad = [['session', { ...RUN.card, kg: 70 }], ['session', { ...RUN.card, lat: 1.5 }], ['session', { ...RUN.card, bpm: 130 }],
      ['session', { t: 'run' }], ['session', { ...RUN.card, pts: [0, 0, 500, 1001] }], ['session', { ...RUN.card, sec: -1 }],
      ['goal', { goal: 'week', pct: 40, v: 120 }], ['goal', { goal: 'weight', pct: 40 }], ['achievement', { badge: 'A b' }],
      ['weight', { n: 'x' }], ['session', []], ['session', { ...RUN.card, n: 'x'.repeat(61) }], ['session', { ...RUN.card, t: 7 }]];
    for (const [list, yes] of [[good, true], [bad, false]]) {
      for (const [kind, card] of list) {
        assert.equal(cardOk(kind, card), yes, `the app: ${kind} ${JSON.stringify(card)}`);
        assert.equal(await pg.query(`select social.card_ok(${lit(kind)}, ${lit(card)}::jsonb)`), yes ? 't' : 'f', `${kind} ${JSON.stringify(card)}`);
      }
    }
    await refused(share('ana', 'me', { card: { ...RUN.card, kg: 70 } }), 'card');
    await refused(share('ana', 'me', { text: 'look at www.example.org' }), 'link');
    await refused(share('ana', 'me', { text: 'x'.repeat(281) }), 'long');
    assert.equal(await pg.query(`select social.clean(${lit('a\u202eb\u2066c\u200fd\u061ce\u0007f')}, 40)`), 'abcdef', 'no direction or control characters');
  });

  test('hole: a picture\'s name is exactly <own id>/<uuid>.jpg|mp4|webm, of its own kind', async () => {
    for (const [media, mediaType] of [[`${Q.ben}/${id(99)}.jpg`, 'image'], [`${P.ana}/${id(99)}.jpg`, 'image'], [`${Q.ana}/x.jpg`, 'image'],
      [`${Q.ana}/${id(99)}.jpg/../x`, 'image'], [`${Q.ana}/${id(99)}.mp4`, 'image'], [`${Q.ana}/${id(99)}.jpg`, 'video'], [`${Q.ana}/${id(99)}.svg`, 'image']]) {
      await refused(share('ana', 'me', { media, mediaType }), 'media');
    }
    await share('ana', 'me', { media: `${Q.ana}/${id(99)}.webm`, mediaType: 'video' });
  });

  test('hole: changing a share changes its kind with its card, so no page gets a card it cannot draw', async () => {
    const s = await rpc('kai', 'soc_share', { p: { kind: 'achievement', card: { badge: 'rides.10' }, ref: 'x', audience: 'all' } });
    await rpc('kai', 'soc_share', { p: { kind: 'session', card: { t: 'run', sec: 1 }, ref: 'x', audience: 'all' } });
    const got = await rpc('dan', 'soc_post', { p_id: s });
    assert.deepEqual([got.kind, got.card], ['session', { t: 'run', sec: 1 }]);
  });

  test('under 16 nobody joins; 16 and 17 have friends only', async () => {
    assert.deepEqual(await join('ivo', yearsAgo(15)), { refused: 'age' });
    assert.deepEqual(await join('nia', String(new Date().getFullYear() - 16)), { refused: 'age' }, 'a year alone counts from its last day');
    await refused(join('jo', 'tomorrow'), 'born');
    await refused(join('jo', '2001-02-30'), 'born');
    assert.equal((await rpc('finn', 'soc_me')).minor, true);
    assert.equal(await pg.query(`select count(*) from information_schema.columns where table_name like 'soc\\_%' and column_name ~ 'born|birth'`), '0');
    for (const a of ['followers', 'all']) await refused(share('finn', a), 'minor');
    await refused(rpc('finn', 'soc_set', { p: { findable: true } }), 'minor');
    await refused(rpc('finn', 'soc_set', { p: { follow: 'all' } }), 'minor');
    await refused(rpc('dan', 'soc_follow', { p_whom: Q.finn, p_do: 'ask' }), 'gone');
    await refused(rpc('gil', 'soc_follow', { p_whom: Q.ana, p_do: 'ask' }), 'gone');
    await refused(rpc('dan', 'soc_friend', { p_whom: Q.finn, p_do: 'ask' }), 'gone');
    await refused(rpc('finn', 'soc_challenge_make', { p: { name: 'All', metric: 'min', days: 7, reach: 'public' } }), 'minor');
    const { code } = (await rpc('ana', 'soc_groups'))[0];
    await refused(rpc('gil', 'soc_group_join', { p_code: code }), 'minor');
    await rpc('finn', 'soc_group_join', { p_code: code });
    const seen = (await rpc('hugo', 'soc_groups'))[0].people;
    assert.ok(seen.some((w) => w.id === null) && !seen.some((w) => w.name === 'finn'), 'a stranger in the group does not learn the name of somebody of 17');
    // a comment of somebody of 17 under a friend's public share: their friend sees it, a stranger does not
    const s = await share('ana', 'all');
    await rpc('finn', 'soc_comment', { p_id: s, p_text: 'Well done' });
    assert.equal((await rpc('ana', 'soc_comments', { p_id: s })).length, 1);
    assert.equal((await rpc('dan', 'soc_comments', { p_id: s })).length, 0);
    await rpc('ana', 'soc_group_leave', { p_id: group, p_whom: Q.finn });
    assert.equal(await rpc('finn', 'soc_group_join', { p_code: code }), null, 'the old link is over');
  });

  test('hole: the first answer of the age is kept, also when it was too young, and is put right by hand only', async () => {
    assert.deepEqual(await join('ivo', '1980'), { refused: 'age' }, 'another year later changes nothing');
    assert.deepEqual(await join('ivo', '1980-05-05'), { refused: 'age' });
    assert.equal(await pg.query(`select count(*) from public.soc_accounts where user_id = '${P.ivo}' and may_join > current_date`), '1');
    // the README's statement, for a year typed wrong: the next answer counts
    await pg.query(`select social.age_again(a.id) from public.soc_accounts a join auth.users u on u.id = a.user_id where u.email = 'ivo@example.org'`);
    assert.equal((await join('ivo', '1980')).name, 'ivo');
    await rpc('ivo', 'soc_leave');
    // 17 stays 17 after leaving and joining again with another year
    await rpc('gil', 'soc_leave');
    assert.equal((await join('gil', '1980', { face: 'owl-2' })).minor, true);
  });

  test('friends need two yeses, and the end of it ends what was chosen for them', async () => {
    await refused(rpc('dan', 'soc_friend', { p_whom: Q.ben, p_do: 'ask' }), 'gone');   // ben cannot be found
    assert.equal(await rpc('dan', 'soc_friend', { p_whom: Q.ana, p_do: 'ask' }), 'asked');
    const s = await share('ana', 'friends');
    assert.equal(await rpc('dan', 'soc_post', { p_id: s }), null, 'asking alone opens nothing');
    await refused(rpc('dan', 'soc_friend', { p_whom: Q.cleo, p_do: 'yes' }), 'gone');
    assert.equal(await rpc('ana', 'soc_friend', { p_whom: Q.dan, p_do: 'yes' }), 'friends');
    const only = await share('ana', 'chosen', { people: [Q.dan] });
    assert.notEqual(await rpc('dan', 'soc_post', { p_id: only }), null);
    await rpc('ana', 'soc_friend', { p_whom: Q.dan, p_do: 'no' });
    assert.equal(await rpc('dan', 'soc_post', { p_id: s }), null);
    assert.equal(await rpc('dan', 'soc_post', { p_id: only }), null);
  });

  test('followers: asked for when somebody wants that, and taken away', async () => {
    assert.equal((await rpc('cleo', 'soc_set', { p: { findable: true } })).follow, 'ask');
    assert.equal(await rpc('dan', 'soc_follow', { p_whom: Q.cleo, p_do: 'ask' }), 'asked');
    const s = await share('cleo', 'followers');
    assert.equal(await rpc('dan', 'soc_post', { p_id: s }), null);
    assert.equal((await rpc('cleo', 'soc_circle')).followAsks[0].name, 'dan');
    await rpc('cleo', 'soc_follow', { p_whom: Q.dan, p_do: 'yes' });
    assert.notEqual(await rpc('dan', 'soc_post', { p_id: s }), null);
    await rpc('cleo', 'soc_follow', { p_whom: Q.dan, p_do: 'drop' });
    assert.equal(await rpc('dan', 'soc_post', { p_id: s }), null);
    await rpc('cleo', 'soc_set', { p: { follow: 'no' } });
    await refused(rpc('dan', 'soc_follow', { p_whom: Q.cleo, p_do: 'ask' }), 'no-followers');
  });

  test('blocking hides both ways, everywhere', async () => {
    const s = await share('ana', 'all');
    const t = await share('eva', 'all');
    assert.equal(await rpc('eva', 'soc_post', { p_id: s }), null);
    assert.equal(await rpc('ana', 'soc_post', { p_id: t }), null);
    await refused(rpc('eva', 'soc_friend', { p_whom: Q.ana, p_do: 'ask', p_code: (await rpc('ana', 'soc_me')).code }), 'gone');
    assert.equal(await rpc('eva', 'soc_code', { p_code: (await rpc('ana', 'soc_me')).code }), null);
    await refused(rpc('eva', 'soc_follow', { p_whom: Q.ana, p_do: 'ask' }), 'gone');
    assert.equal(await rpc('eva', 'soc_group_join', { p_code: (await rpc('ana', 'soc_groups'))[0].code }), null);
    assert.deepEqual((await rpc('ana', 'soc_circle')).blocked.map((w) => [w.id, w.name]), [[Q.eva, null]], 'ana knew nothing of eva then');
    assert.deepEqual((await rpc('eva', 'soc_circle')).blocked, [], 'who is blocked is not told');
    // the two under somebody else's share
    const d = await share('dan', 'all');
    await rpc('ana', 'soc_comment', { p_id: d, p_text: 'From ana' });
    await rpc('eva', 'soc_comment', { p_id: d, p_text: 'From eva' });
    assert.deepEqual((await rpc('ana', 'soc_comments', { p_id: d })).map((c) => c.text), ['From ana']);
    assert.deepEqual((await rpc('eva', 'soc_comments', { p_id: d })).map((c) => c.text), ['From eva']);
    assert.equal((await rpc('dan', 'soc_comments', { p_id: d })).length, 2);
  });

  test('hole: a block outlives leaving and joining again', async () => {
    const s = await share('ana', 'all');
    const { code } = (await rpc('ana', 'soc_groups'))[0];
    await rpc('eva', 'soc_leave');
    assert.equal((await join('eva')).id, Q.eva, 'the same person id');
    assert.equal(await rpc('eva', 'soc_post', { p_id: s }), null);
    assert.equal(await rpc('eva', 'soc_group_join', { p_code: code }), null);
    assert.deepEqual((await rpc('ana', 'soc_circle')).blocked.map((w) => [w.id, w.name]), [[Q.eva, null]]);
  });

  test('hole: blocking somebody tells nothing of them that was not known before', async () => {
    await rpc('dan', 'soc_block', { p_whom: Q.gil, p_on: true });   // 17, nobody's friend: dan may not know the name
    await rpc('dan', 'soc_block', { p_whom: Q.mo, p_on: true });    // an adult dan never met
    const list = (await rpc('dan', 'soc_circle')).blocked;
    assert.deepEqual(list.map((w) => [w.id, w.name, w.handle, w.face]), [[Q.gil, null, null, null], [Q.mo, null, null, null]]);
    await refused(rpc('dan', 'soc_block', { p_whom: id(77), p_on: true }), 'gone');
    for (const n of ['gil', 'mo']) await rpc('dan', 'soc_block', { p_whom: Q[n], p_on: false });
    assert.deepEqual((await rpc('dan', 'soc_circle')).blocked, []);
  });

  test('hole: a block also takes their comments under my shares and their place in my challenges', async () => {
    await befriend('lu', 'kai');
    const s = await rpc('kai', 'soc_share', { p: { ...RUN, audience: 'friends', happened: new Date().toISOString() } });
    await rpc('lu', 'soc_comment', { p_id: s, p_text: 'From lu' });
    const c = await make('kai', { reach: 'private', people: [Q.lu] });
    await rpc('lu', 'soc_challenge_join', { p_id: c });
    await rpc('kai', 'soc_block', { p_whom: Q.lu, p_on: true });
    assert.deepEqual((await rpc('kai', 'soc_circle')).blocked.map((w) => [w.id, w.name, w.handle]), [[Q.lu, 'lu', 'lu_1']], 'a friend keeps the name kai knew');
    assert.deepEqual(await rpc('kai', 'soc_comments', { p_id: s }), []);
    assert.equal((await rpc('kai', 'soc_challenge', { p_id: c })).n, 1);
    await rpc('kai', 'soc_block', { p_whom: Q.lu, p_on: false });
  });

  test('a report hides it at once for me, and three people hold it for all', async () => {
    const s = await share('ana', 'all');
    await rpc('dan', 'soc_report', { p_what: 'post', p_target: s, p_reason: 'mean' });
    assert.equal(await rpc('dan', 'soc_post', { p_id: s }), null);
    assert.notEqual(await rpc('ben', 'soc_post', { p_id: s }), null);
    await rpc('ben', 'soc_report', { p_what: 'post', p_target: s, p_reason: 'mean' });
    await rpc('cleo', 'soc_report', { p_what: 'post', p_target: s, p_reason: 'spam' });
    assert.equal(await rpc('hugo', 'soc_post', { p_id: s }), null, 'held');
    assert.notEqual(await rpc('ana', 'soc_post', { p_id: s }), null);
    await refused(rpc('ana', 'soc_report', { p_what: 'post', p_target: s, p_reason: 'spam' }), 'gone');
  });

  test('hole: three reports hold one share; the author\'s next ones wait only once somebody confirmed a report', async () => {
    const s = await rpc('mo', 'soc_share', { p: { ...RUN, audience: 'all', ref: 'r1', happened: new Date().toISOString() } });
    for (const n of ['ben', 'cleo', 'hugo']) await rpc(n, 'soc_report', { p_what: 'post', p_target: s, p_reason: 'spam' });
    await refused(rpc('mo', 'soc_share_set', { p_id: s, p: { audience: 'all' } }), 'held');
    await refused(rpc('mo', 'soc_share', { p: { ...RUN, audience: 'all', ref: 'r1', text: 'again' } }), 'held');
    assert.notEqual(await rpc('dan', 'soc_post', { p_id: await share('mo', 'all') }), null, 'three accounts do not hold the rest');
    // the README's "confirm the report"
    await pg.query(`update public.soc_accounts set careful = true where id = (select author from public.soc_posts where id = '${s}')`);
    const next = await share('mo', 'all');
    assert.equal(await rpc('dan', 'soc_post', { p_id: next }), null);
    assert.notEqual(await rpc('mo', 'soc_post', { p_id: next }), null, 'the author still sees their own');
    await rpc('mo', 'soc_leave');
    await join('mo');
    assert.equal(await rpc('dan', 'soc_post', { p_id: await share('mo', 'all') }), null, 'leaving does not wash it off');
    await pg.query(`update public.soc_accounts set careful = false`);   // the README's "looked at it"
  });

  test('reactions and comments: one each, and who may delete', async () => {
    const s = await share('ana', 'friends');
    await rpc('ben', 'soc_react', { p_id: s, p_kind: 'clap' });
    await rpc('ben', 'soc_react', { p_id: s, p_kind: 'fire' });
    assert.deepEqual((await rpc('ana', 'soc_post', { p_id: s })).reactions, { fire: 1 });
    const c = await rpc('ben', 'soc_comment', { p_id: s, p_text: '  Strong  ' });
    assert.equal((await rpc('ana', 'soc_comments', { p_id: s }))[0].text, 'Strong');
    await rpc('finn', 'soc_comment_drop', { p_id: c });
    assert.equal((await rpc('ana', 'soc_comments', { p_id: s })).length, 1, 'not somebody else');
    await rpc('ana', 'soc_comment_drop', { p_id: c });
    assert.equal((await rpc('ana', 'soc_comments', { p_id: s })).length, 0);
  });

  test('hole: at most 200 comments a share, counted up to 100, read 100 at a time', async () => {
    const s = await share('kai', 'all');
    await pg.query(`insert into public.soc_comments (post_id, author, text) select '${s}', '${Q.kai}', 'c' || i from generate_series(1, 199) i`);
    assert.equal((await rpc('dan', 'soc_post', { p_id: s })).comments, 100);
    assert.equal((await rpc('dan', 'soc_comments', { p_id: s })).length, 100);
    await rpc('dan', 'soc_comment', { p_id: s, p_text: 'Two hundred' });
    await refused(rpc('dan', 'soc_comment', { p_id: s, p_text: 'One more' }), 'full');
  });

  test('who trains: friends only, when switched on, never a place; cheers need both', async () => {
    await rpc('ben', 'soc_live_set', { p_what: 'bike', p_sec: 700 });
    assert.deepEqual(await rpc('ana', 'soc_live_now'), [], 'off until ben switches it on');
    await rpc('ben', 'soc_set', { p: { live: true } });
    await rpc('ben', 'soc_live_set', { p_what: 'bike', p_sec: 700 });
    const [l] = await rpc('ana', 'soc_live_now');
    assert.deepEqual(Object.keys(l).sort(), ['min', 'what', 'who']);
    assert.equal(l.min, 11);
    for (const n of ['cleo', 'dan', 'hugo', 'eva']) {
      assert.deepEqual(await rpc(n, 'soc_live_now'), [], n);
      await refused(rpc(n, 'soc_cheer', { p_whom: Q.ben, p_kind: 'go' }), 'gone');
    }
    await rpc('ana', 'soc_cheer', { p_whom: Q.ben, p_kind: 'go' });
    const [got] = await rpc('ben', 'soc_cheers', { p_after: 0 });
    assert.equal(got.who.name, 'ana');
    assert.deepEqual(await rpc('ben', 'soc_cheers', { p_after: got.id }), []);
    await rpc('ben', 'soc_live_set', {});
    await refused(rpc('ana', 'soc_cheer', { p_whom: Q.ben, p_kind: 'go' }), 'not-live');
    await rpc('ben', 'soc_live_set', { p_what: 'bike' });
    await pg.query(`update public.soc_live set seen = now() - interval '6 minutes'`);
    assert.deepEqual(await rpc('ana', 'soc_live_now'), [], 'a phone that fell silent does not train for ever');
  });

  test('challenges: private, for a group, public', async () => {
    const priv = await make('ana', { reach: 'private', people: [Q.ben, Q.dan] });
    assert.equal(await sees('ben', priv), true);
    for (const n of ['dan', 'cleo', 'hugo', 'eva', 'finn']) assert.equal(await sees(n, priv), false, n);   // dan is no friend: not asked
    for (const p_code of [null, '', 'x'.repeat(20)]) assert.equal(await rpc('cleo', 'soc_challenge_join', { p_id: priv, p_code }), 'gone');
    for (const p_code of [null, '']) {   // an unknown code is a no, never a maybe
      assert.equal(await rpc('cleo', 'soc_group_join', { p_code }), null);
      assert.equal(await rpc('cleo', 'soc_code', { p_code }), null);
      if (p_code === '') assert.equal(await rpc('cleo', 'soc_friend', { p_whom: Q.ben, p_do: 'ask', p_code }), 'gone');
      else await refused(rpc('cleo', 'soc_friend', { p_whom: Q.ben, p_do: 'ask', p_code }), 'gone');
    }
    const { code } = await rpc('ana', 'soc_challenge', { p_id: priv });
    assert.equal((await rpc('ben', 'soc_challenge', { p_id: priv })).code, null, 'no link before saying yes');
    assert.equal(await rpc('cleo', 'soc_challenge_join', { p_id: priv, p_code: code }), 'in');
    assert.equal(await rpc('eva', 'soc_challenge_join', { p_id: priv, p_code: code }), 'gone');
    await refused(rpc('gil', 'soc_challenge_join', { p_id: priv, p_code: code }), 'minor');
    const grp = await make('ana', { reach: 'group', group });
    assert.equal(await sees('hugo', grp), true);
    assert.equal(await sees('cleo', grp), false);
    await refused(make('cleo', { reach: 'group', group }), 'gone');
    const pub = await make('ana', { reach: 'public' });
    for (const n of ['ben', 'cleo', 'dan', 'hugo']) assert.equal(await sees(n, pub), true, n);
    for (const n of ['gil', 'finn', 'eva']) assert.equal(await sees(n, pub), false, n);
    await rpc('dan', 'soc_challenge_join', { p_id: pub });
    await rpc('dan', 'soc_challenge_value', { p_id: pub, p_value: 45 });
    await refused(rpc('dan', 'soc_challenge_value', { p_id: pub, p_value: 99999 }), 'value');
    const c = await rpc('ana', 'soc_challenge', { p_id: pub });
    assert.deepEqual(c.rows.map((r) => [r.who.name, r.v]), [['dan', 45], ['ana', 0]]);
    assert.equal(c.sum, 45);
    await refused(make('ana', { reach: 'private', metric: 'kcal' }), /violates check/);
    await refused(make('ana', { reach: 'private', days: 93 }), 'days');
    await rpc('dan', 'soc_challenge_leave', { p_id: pub });
    assert.equal((await rpc('ana', 'soc_challenge', { p_id: pub })).n, 1);
    await rpc('ana', 'soc_challenge_leave', { p_id: pub });
    assert.equal(await rpc('ana', 'soc_challenge', { p_id: pub }), null);
  });

  test('hole: a group\'s challenge is for who is in the group, also with its code', async () => {
    const grp = await make('ana', { reach: 'group', group });
    assert.equal(await rpc('hugo', 'soc_challenge_join', { p_id: grp }), 'in');
    const { code } = await rpc('hugo', 'soc_challenge', { p_id: grp });
    await rpc('ana', 'soc_group_leave', { p_id: group, p_whom: Q.hugo });
    assert.equal(await rpc('hugo', 'soc_challenge', { p_id: grp }), null, 'the former member sees it no more');
    assert.equal((await rpc('ana', 'soc_challenge', { p_id: grp })).n, 1, 'and is out of its table');
    assert.equal(await rpc('hugo', 'soc_challenge_join', { p_id: grp, p_code: code }), 'gone');
    assert.equal(await rpc('dan', 'soc_challenge_join', { p_id: grp, p_code: code }), 'gone', 'a stranger with the code');
    assert.equal(await rpc('dan', 'soc_code', { p_code: code }), null);
    await rpc('hugo', 'soc_group_join', { p_code: (await rpc('ana', 'soc_groups'))[0].code });
  });

  test('hole: ending a friendship ends the open asks of challenges, and 16 and 17 see no stranger\'s challenge', async () => {
    const c = await make('ana', { reach: 'private', people: [Q.ben, Q.finn] });
    assert.equal(await rpc('finn', 'soc_challenge_join', { p_id: c }), 'in');
    assert.ok((await rpc('ben', 'soc_me')).asks > 0);
    await rpc('ana', 'soc_friend', { p_whom: Q.ben, p_do: 'no' });
    assert.equal((await rpc('ben', 'soc_me')).asks, 0);
    assert.equal(await sees('ben', c), false);
    await rpc('ana', 'soc_friend', { p_whom: Q.finn, p_do: 'no' });
    assert.equal(await sees('finn', c), false, 'no longer friends: a stranger');
    assert.equal(await rpc('finn', 'soc_challenge', { p_id: c }), null);
    await befriend('ben', 'ana');
    await befriend('finn', 'ana');
  });

  test('hole: every wrong code counts, also after leaving', async () => {
    const wrong = 'w'.repeat(20);
    await join('jo');
    const tries = [() => rpc('jo', 'soc_code', { p_code: wrong }), () => rpc('jo', 'soc_group_join', { p_code: wrong }),
      () => rpc('jo', 'soc_friend', { p_whom: Q.ana, p_do: 'ask', p_code: wrong })];
    for (let i = 0; i < 40; i++) assert.ok([null, 'gone'].includes(await tries[i % 3]()));
    await refused(tries[0](), 'limit');
    await rpc('jo', 'soc_leave');
    await join('jo');
    await refused(tries[1](), 'limit');
  });

  test('files: put into my own folder only, read by who sees the share', async () => {
    const file = `${Q.ana}/${id(50)}.jpg`;
    await put('ana', file);
    for (const [who, name] of [['ben', `${Q.ana}/${id(51)}.jpg`], ['ana', `${P.ana}/${id(51)}.jpg`], ['ana', `${Q.ana}/x.jpg`], ['ana', `${Q.ana}/${id(51)}.svg`],
      ['ana', `${id(51)}.jpg`], ['ivo', `${Q.ivo}/${id(51)}.jpg`], ['visitor', `${Q.ana}/${id(51)}.jpg`]]) await refused(put(who, name), /row-level security|permission denied/);
    assert.equal(await reads('ben', file), false, 'no share names it yet');
    const s = await share('ana', 'friends', { media: file, mediaType: 'image' });
    for (const who of EVERYBODY) assert.equal(await reads(who, file), ['ana', 'ben', 'finn'].includes(who), who);
    await rpc('ana', 'soc_share_set', { p_id: s, p: { audience: 'me' } });
    assert.equal(await reads('ben', file), false);
    assert.equal(await pg.as(P.ben, `with x as (delete from storage.objects where name = ${lit(file)} returning 1) select count(*) from x`), '0');
    assert.equal(await rpc('ana', 'soc_share_drop', { p_id: s }), file, 'the app learns which file to delete');
    assert.equal(await pg.as(P.ana, `with x as (delete from storage.objects where name = ${lit(file)} returning 1) select count(*) from x`), '1');
    await pg.query(`insert into storage.objects (bucket_id, name, metadata) values ('social', '${Q.dan}/${id(52)}.mp4', '{"size": 83886080}')`);
    await refused(put('dan', `${Q.dan}/${id(53)}.jpg`), /row-level security/);
    assert.equal(await pg.query(`select public::text || file_size_limit from storage.buckets where id = 'social'`), 'false8388608');
  });

  test('hole: my files can be listed and deleted after leaving, page after page, so that the account can go', async () => {
    for (let i = 0; i < 3; i++) await put('lu', `${Q.lu}/${id(60 + i)}.jpg`);
    await rpc('lu', 'soc_leave');
    assert.equal(await rpc('lu', 'soc_folder'), Q.lu);
    assert.equal(await pg.as(P.lu, `select count(*) from storage.objects where bucket_id = 'social' and name like '${Q.lu}/%'`), '3');
    assert.equal(await pg.as(P.lu, `with x as (delete from storage.objects where name like '${Q.lu}/%' returning 1) select count(*) from x`), '3');
    await refused(put('lu', `${Q.lu}/${id(63)}.jpg`), /row-level security/);   // no new ones
    await join('lu');
  });

  test('hole: running part 1 again alone keeps the rights of part 2', async () => {
    await pg.file(SQL_FILES[0]);
    const file = `${Q.ana}/${id(54)}.jpg`;
    await put('ana', file);
    await share('ana', 'friends', { media: file, mediaType: 'image' });
    assert.equal(await reads('ben', file), true);
  });

  test('limits against abuse', async () => {
    const shares = [await share('ben', 'all'), await share('ben', 'all'), await share('ben', 'all')];   // 20 a person under each
    for (let i = 0; i < 40; i++) await rpc('hugo', 'soc_comment', { p_id: shares[i % 2], p_text: `Number ${i}` });
    await refused(rpc('hugo', 'soc_comment', { p_id: shares[2], p_text: 'One more' }), 'limit');
    await pg.query(`update public.soc_counts set slot = slot - interval '2 hours'`);
    await rpc('hugo', 'soc_comment', { p_id: shares[2], p_text: 'An hour later' });
    for (let i = 0; i < 10; i++) await rpc('hugo', 'soc_group_make', { p_name: `G ${i}` });
    await refused(rpc('hugo', 'soc_group_make', { p_name: 'G' }), 'limit');
  });

  test('leaving deletes everything of the person, and deleting the account all the rest', async () => {
    await share('hugo', 'all');
    await rpc('hugo', 'soc_leave');
    assert.equal(await rpc('hugo', 'soc_me'), null);
    await pg.query(`delete from storage.objects where name like '${Q.ana}/%'`);   // the app does this first (js/social/server.js)
    await pg.query(`delete from auth.users where id = '${P.ana}'`);
    const tables = (await pg.query(`select table_name from information_schema.tables where table_schema = 'public' and table_name like 'soc\\_%'`)).split('\n');
    const kept = ['soc_accounts', 'soc_blocks', 'soc_counts', 'soc_reports'];   // what leaving does not take (D76)
    for (const t of tables) {
      assert.equal(await pg.query(`select count(*) from public.${t} q where q::text like '%${Q.ana}%' or q::text like '%${P.ana}%'`), '0', `${t}: nothing of ana`);
      if (!kept.includes(t)) assert.equal(await pg.query(`select count(*) from public.${t} q where q::text like '%${Q.hugo}%'`), '0', `${t}: nothing of hugo`);
    }
  });

  test('hole: who was closed out stays out, with another sign-in or another account, by marks that name no account', async () => {
    await refused(pg.as(P.ben, `select social.close_out('${Q.ben}')`), /permission denied/);
    await pg.query(`select social.close_out('${Q.hugo}')`);   // the README's statement
    assert.equal(await pg.query(`select count(*) from public.soc_out`), '2', 'the account and its one sign-in');
    assert.equal(await pg.query(`select count(*) from public.soc_out where mark like '%${P.hugo.slice(0, 8)}%'`), '0');
    await refused(join('hugo'), 'out');
    await pg.query(`delete from auth.identities where user_id = '${P.hugo}'; insert into auth.identities (user_id, provider, provider_id) values ('${P.hugo}', 'apple', 'a-hugo')`);
    await refused(join('hugo'), 'out', 'another sign-in on the same account');
    await pg.query(`delete from auth.users where id = '${P.hugo}'`);
    await pg.query(`insert into auth.users values ('${id(103)}', 'hugo2@example.org'); insert into auth.identities (user_id, provider, provider_id) values ('${id(103)}', 'google', 'g-hugo')`);
    await refused(pg.rpc(id(103), 'soc_join', { p_name: 'hugo', p_handle: 'hugo_2', p_face: 'fox-1', p_born: '1990' }), 'out', 'a new account of the same Google identity');
  });

  // ---- the second review (4.12.1) ----------------------------------------------------------------------------------------

  /** Calls at the same moment, each in a transaction of its own; each is committed as soon as it is through. */
  const together = async (calls) => {
    const sides = calls.map(([who]) => pg.side(uid(who)));
    try {
      for (const x of sides) await x.begin();
      const pending = new Map(calls.map(([, fn, args], i) => [i, sides[i].call(fn, args).then((r) => [i, r])]));
      const out = [];
      while (pending.size) {
        const [i, r] = await Promise.race(pending.values());
        pending.delete(i);
        out[i] = r;
        await sides[i].commit();
      }
      return out;
    } finally {
      for (const x of sides) x.end();
    }
  };
  const now = () => new Date().toISOString();

  test('hole: who blocks the author of a share takes their comments under it along, for everybody', async () => {
    for (const n of ['oli', 'pia', 'rui', 'sol', 'tom', 'uma', 'vic']) await join(n);
    const s = await share('oli', 'all');
    await rpc('pia', 'soc_comment', { p_id: s, p_text: 'From pia' });
    await rpc('pia', 'soc_block', { p_whom: Q.oli, p_on: true });
    assert.deepEqual(await rpc('dan', 'soc_comments', { p_id: s }), [], 'gone for everybody else too');
    assert.equal((await rpc('oli', 'soc_post', { p_id: s })).comments, 0);
    await rpc('pia', 'soc_block', { p_whom: Q.oli, p_on: false });
  });

  test('hole: who blocks the owner of a group or a challenge leaves it', async () => {
    const g = await rpc('oli', 'soc_group_make', { p_name: 'Hills' });
    await rpc('pia', 'soc_group_join', { p_code: (await rpc('oli', 'soc_groups')).find((x) => x.id === g).code });
    const c = await make('oli', { reach: 'public' });
    assert.equal(await rpc('pia', 'soc_challenge_join', { p_id: c }), 'in');
    await rpc('pia', 'soc_block', { p_whom: Q.oli, p_on: true });
    assert.ok(!(await rpc('pia', 'soc_groups')).some((x) => x.id === g), 'out of the group');
    assert.equal((await rpc('oli', 'soc_challenge', { p_id: c })).n, 1, 'out of the challenge');
    await rpc('pia', 'soc_block', { p_whom: Q.oli, p_on: false });
  });

  test('hole: who leaves a group, or is taken out of it, takes their challenges in it along', async () => {
    const g = await rpc('oli', 'soc_group_make', { p_name: 'Lakes' });
    const code = async () => (await rpc('oli', 'soc_groups')).find((x) => x.id === g).code;
    await rpc('pia', 'soc_group_join', { p_code: await code() });
    await rpc('rui', 'soc_group_join', { p_code: await code() });
    const a = await make('pia', { reach: 'group', group: g });
    const b = await make('rui', { reach: 'group', group: g });
    await rpc('oli', 'soc_group_leave', { p_id: g, p_whom: Q.pia });
    await rpc('rui', 'soc_group_leave', { p_id: g });
    assert.equal(await pg.query(`select count(*) from public.soc_challenges where id in ('${a}', '${b}')`), '0');
  });

  test('hole: while somebody\'s shares wait for a look, changing an older one makes it wait too', async () => {
    await befriend('sol', 'tom');
    const s = await rpc('sol', 'soc_share', { p: { ...RUN, audience: 'friends', ref: 'sol-1', happened: now() } });
    const t = await rpc('sol', 'soc_share', { p: { ...RUN, audience: 'friends', ref: 'sol-2', happened: now() } });
    assert.notEqual(await rpc('tom', 'soc_post', { p_id: s }), null);
    await pg.query(`update public.soc_accounts set careful = true where id = '${Q.sol}'`);   // a report was confirmed
    await rpc('sol', 'soc_share_set', { p_id: s, p: { audience: 'all', text: 'Look' } });
    await rpc('sol', 'soc_share', { p: { kind: 'session', card: { t: 'walk', sec: 60 }, audience: 'all', ref: 'sol-2', happened: now() } });
    assert.equal(await rpc('tom', 'soc_post', { p_id: s }), null);
    assert.equal(await rpc('tom', 'soc_post', { p_id: t }), null);
    await pg.query(`update public.soc_accounts set careful = false where id = '${Q.sol}'`);
  });

  test('hole: at most 20 comments of one person under a share, and both caps hold at the same moment', async () => {
    const s = await share('vic', 'all');
    await pg.query(`insert into public.soc_comments (post_id, author, text) select '${s}', '${Q.dan}', 'c' || i from generate_series(1, 19) i`);
    await rpc('dan', 'soc_comment', { p_id: s, p_text: 'Twenty' });
    await refused(rpc('dan', 'soc_comment', { p_id: s, p_text: 'One more' }), 'full');
    assert.notEqual(await rpc('ben', 'soc_comment', { p_id: s, p_text: 'Others still can' }), null);
    const t = await share('vic', 'all');
    await pg.query(`insert into public.soc_comments (post_id, author, text) select '${t}', '${Q.vic}', 'c' || i from generate_series(1, 196) i`);
    const out = await together(['ben', 'cleo', 'kai', 'lu', 'rui', 'sol'].map((n) => [n, 'soc_comment', { p_id: t, p_text: 'Side by side' }]));
    assert.deepEqual(out.map((x) => x.startsWith('!!') ? x : 'ok').sort(), ['!! soc:full', '!! soc:full', 'ok', 'ok', 'ok', 'ok']);
    assert.equal(await pg.query(`select count(*) from public.soc_comments where post_id = '${t}'`), '200');
  });

  test('hole: a text far too long is refused before it is looked at, and changes of one share count', async () => {
    const s = await share('vic', 'all');
    await refused(rpc('vic', 'soc_comment', { p_id: s, p_text: 'x'.repeat(5000) }), 'long');
    await refused(rpc('vic', 'soc_set', { p: { name: 'y'.repeat(100) } }), 'long');
    await refused(rpc('vic', 'soc_share', { p: { ...RUN, audience: 'me', text: 'z'.repeat(1200), happened: now() } }), 'long');
    const again = () => rpc('vic', 'soc_share', { p: { ...RUN, audience: 'me', ref: 'vic-many', happened: now() } });
    await again();
    await again();
    await pg.query(`update public.soc_counts set n = 200 where who = '${Q.vic}' and kind = 'change'`);
    await refused(again(), 'limit');
  });

  test('hole: a card\'s name keeps no direction characters', async () => {
    const s = await rpc('vic', 'soc_share', { p: { kind: 'challenge', card: { n: 'Ten\u202e days\u200f' }, audience: 'me', happened: now() } });
    assert.equal((await rpc('vic', 'soc_post', { p_id: s })).card.n, 'Ten days');
  });

  test('hole: three reports at the same moment hold a share too', async () => {
    const s = await share('vic', 'all');
    const out = await together(['ben', 'cleo', 'kai'].map((n) => [n, 'soc_report', { p_what: 'post', p_target: s, p_reason: 'spam' }]));
    assert.ok(out.every((x) => !x.startsWith('!!')), out.join(' '));
    assert.equal(await rpc('dan', 'soc_post', { p_id: s }), null, 'held');
  });

  test('hole: a comment written at 17 stays for friends and the share\'s author, also after the 18th birthday', async () => {
    await befriend('finn', 'uma');
    const s = await share('uma', 'all');
    await rpc('finn', 'soc_comment', { p_id: s, p_text: 'Young words' });
    const texts = async (who) => (await rpc(who, 'soc_comments', { p_id: s })).map((c) => c.text);
    assert.deepEqual(await texts('dan'), []);
    assert.deepEqual(await texts('uma'), ['Young words']);
    const was = await pg.query(`select adult_from from public.soc_accounts where id = '${Q.finn}'`);
    await pg.query(`update public.soc_accounts set adult_from = current_date where id = '${Q.finn}'`);   // 18 today
    assert.deepEqual(await texts('dan'), [], 'still not for strangers');
    assert.deepEqual(await texts('uma'), ['Young words']);
    await pg.query(`update public.soc_accounts set adult_from = '${was}' where id = '${Q.finn}'`);
  });

  test('hole: who leaves takes their name out of the lists of who blocked them', async () => {
    await befriend('uma', 'tom');
    await rpc('uma', 'soc_block', { p_whom: Q.tom, p_on: true });
    assert.deepEqual((await rpc('uma', 'soc_circle')).blocked.map((w) => [w.id, w.name]), [[Q.tom, 'tom']]);
    await rpc('tom', 'soc_leave');
    assert.deepEqual((await rpc('uma', 'soc_circle')).blocked.map((w) => [w.id, w.name, w.handle, w.face]), [[Q.tom, null, null, null]]);
  });

  test('hole: an answer under 18 stays with the Google sign-in, also for a new account; an adult\'s is not kept there', async () => {
    const ask = (u, born) => pg.rpc(u, 'soc_join', { p_name: 'wen', p_handle: 'wen_1', p_face: 'fox-1', p_born: born });
    await pg.query(`insert into auth.users values ('${id(101)}', 'wen@example.org'); insert into auth.identities (user_id, provider, provider_id) values ('${id(101)}', 'google', 'g-wen')`);
    assert.deepEqual(await ask(id(101), yearsAgo(13)), { refused: 'age' });
    await pg.query(`delete from auth.users where id = '${id(101)}'`);
    await pg.query(`insert into auth.users values ('${id(102)}', 'wen2@example.org'); insert into auth.identities (user_id, provider, provider_id) values ('${id(102)}', 'google', 'g-wen')`);
    assert.deepEqual(await ask(id(102), '1990'), { refused: 'age' }, 'a new account of the same Google');
    await pg.query(`select social.age_again(a.id) from public.soc_accounts a join auth.users u on u.id = a.user_id where u.email = 'wen2@example.org'`);
    assert.equal((await ask(id(102), '1990')).name, 'wen', 'the README: a year typed wrong');
    const kept = (who) => pg.query(`select count(*) from public.soc_ages where mark = social.mark('google', 'g-${who}')`);
    assert.equal(await kept('wen'), '0');
    assert.equal(await kept('ben'), '0', 'adults: only with the account');
    assert.equal(await kept('gil'), '1', '17: until the 18th birthday');
    await refused(pg.as(P.ben, `select social.age_again('${Q.ben}')`), /permission denied/);
  });

  // ---- the third review (round 3) ---------------------------------------------------------------------------------------

  test('hole: a share made at 17 for a group stays for friends after the 18th birthday, its comments too', async () => {
    const g = await rpc('uma', 'soc_group_make', { p_name: 'Valley' });
    const code = (await rpc('uma', 'soc_groups')).find((x) => x.id === g).code;
    for (const n of ['finn', 'rui']) await rpc(n, 'soc_group_join', { p_code: code });
    const s = await rpc('finn', 'soc_share', { p: { ...RUN, audience: 'chosen', groups: [g], happened: now() } });
    await rpc('finn', 'soc_comment', { p_id: s, p_text: 'At 17' });
    const seen = async (who) => (await rpc(who, 'soc_post', { p_id: s })) !== null;
    assert.deepEqual([await seen('uma'), await seen('rui')], [true, false]);
    const was = await pg.query(`select adult_from from public.soc_accounts where id = '${Q.finn}'`);
    await pg.query(`update public.soc_accounts set adult_from = current_date where id = '${Q.finn}'`);   // 18 today
    assert.deepEqual([await seen('uma'), await seen('rui')], [true, false], 'a stranger in the group still does not see it');
    assert.deepEqual((await rpc('uma', 'soc_comments', { p_id: s })).map((c) => c.text), ['At 17']);
    const t = await rpc('finn', 'soc_share', { p: { ...RUN, audience: 'chosen', groups: [g], happened: now() } });
    assert.notEqual(await rpc('rui', 'soc_post', { p_id: t }), null, 'what is shared at 18 is for the group');
    await pg.query(`update public.soc_accounts set adult_from = '${was}' where id = '${Q.finn}'`);
  });

  test('hole: a wrong year is put right only for who does not take part', async () => {
    await join('zoe');
    await assert.rejects(pg.query(`select social.age_again('${Q.zoe}')`), /takes part: they leave first/);
    assert.equal(await pg.query(`select adult_from is not null from public.soc_accounts where id = '${Q.zoe}'`), 't');
    await rpc('zoe', 'soc_leave');
    await pg.query(`select social.age_again('${Q.zoe}')`);
    assert.equal((await join('zoe', yearsAgo(17))).minor, true, 'the next answer counts');
  });

  test('hole: a change at the same moment as the third report neither takes the hold back nor changes what is held', async () => {
    const happened = now();
    await join('yan');
    const s = await rpc('yan', 'soc_share', { p: { ...RUN, audience: 'all', ref: 'yan-1', text: 'Reported', happened } });
    for (const n of ['ben', 'cleo']) await rpc(n, 'soc_report', { p_what: 'post', p_target: s, p_reason: 'spam' });
    const sides = [pg.side(P.kai), pg.side(P.yan), pg.side(P.yan)];
    try {
      for (const x of sides) await x.begin();
      assert.ok(!(await sides[0].call('soc_report', { p_what: 'post', p_target: s, p_reason: 'spam' })).startsWith('!!'));   // held, not committed
      const changes = [sides[1].call('soc_share', { p: { ...RUN, audience: 'all', ref: 'yan-1', text: 'Changed', happened } }),
        sides[2].call('soc_share_set', { p_id: s, p: { text: 'Changed too' } })];
      for (let i = 0; await pg.query(`select count(*) from pg_stat_activity where wait_event_type = 'Lock'`) !== '2'; i++) {
        assert.ok(i < 100, 'both changes wait for the report');
        await new Promise((ok) => setTimeout(ok, 50));
      }
      await sides[0].commit();
      for (const c of changes) assert.match(await c, /^!! soc:held$/);
      for (const x of sides.slice(1)) await x.commit();
    } finally {
      for (const x of sides) x.end();
    }
    assert.equal(await rpc('dan', 'soc_post', { p_id: s }), null, 'still held');
    assert.equal(await pg.query(`select text from public.soc_posts where id = '${s}'`), 'Reported', 'who looks sees what was reported');
  });

  test('hole: once the age is kept, a refused name or handle is an answer, so the age stays', async () => {
    const ask = (born, more = {}) => rpc('xia', 'soc_join', { p_name: 'xia', p_handle: 'xia_1', p_face: 'fox-1', p_born: born, ...more });
    assert.deepEqual(await ask(yearsAgo(17), { p_handle: 'ben_1' }), { refused: 'taken' });
    assert.deepEqual(await ask('1990', { p_name: '   ' }), { refused: 'name' });
    assert.deepEqual(await ask('1990', { p_handle: 'X' }), { refused: 'handle' });
    assert.deepEqual(await ask('1990', { p_face: 'BAD' }), { refused: 'failed' });
    assert.deepEqual(await ask('1990', { p_name: 'x'.repeat(200) }), { refused: 'long' });
    const me = await ask('1990');
    Q.xia = me.id;
    assert.equal(me.minor, true, 'the first answer, 17, stays');
  });

  test('hole: an id list longer than the app ever sends is refused before anything else', async () => {
    const many = (n) => Array.from({ length: n }, (_, i) => id(1000 + i));
    const broken = { kind: 'session', card: { nonsense: true }, audience: 'chosen', happened: now() };
    await refused(rpc('vic', 'soc_share', { p: { ...broken, people: many(301) } }), 'audience');
    await refused(rpc('vic', 'soc_share', { p: { ...broken, people: many(300) } }), 'card');
    await refused(rpc('vic', 'soc_share', { p: { ...broken, groups: many(51) } }), 'audience');
    const s = await share('vic', 'me');
    await refused(rpc('vic', 'soc_share_set', { p_id: s, p: { audience: 'chosen', people: many(301) } }), 'audience');
    await refused(make('vic', { reach: 'private', people: many(301) }), 'audience');
    const start = Date.now();
    await refused(rpc('vic', 'soc_share', { p: { ...RUN, audience: 'chosen', people: many(300000), happened: now() } }), 'audience');
    console.log(`300,000 ids: refused in ${Date.now() - start} ms, sending them included`);
  });

  test('hole: no answer ever held an account id', () => {
    assert.ok(told.length > 500);
    const all = told.join('\n');
    for (const [n, a] of Object.entries(P)) assert.ok(!all.includes(a), n);
  });

  test('the undo file leaves the server as it was, also where the file rules may not be changed', async () => {
    await pg.query('revoke supabase_storage_admin from editor');
    await pg.file('supabase/social-undo.sql');
    await pg.query('grant supabase_storage_admin to editor');
    assert.equal(pg.dump(), empty);
  });
});
