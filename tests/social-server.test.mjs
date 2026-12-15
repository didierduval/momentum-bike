// The friends' server part (4.12.0, ARCHITECTURE §10 D76). The reading tests always run. The rule tests need a real
// Postgres: Docker with the image postgres:17-alpine, and MOMENTUM_PG=docker (about a minute); without it they are skipped:
//   MOMENTUM_PG=docker node --test tests/social-server.test.mjs
// Everybody here is made up.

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

test('every table has row level security and nobody may write one', () => {
  const tables = [...plain(ONE).matchAll(/create table if not exists public\.(soc_\w+)/g)].map((m) => m[1]);
  assert.equal(tables.length, 18);
  const listed = /foreach tbl in array array\[([\s\S]*?)\]/.exec(ONE)[1].match(/soc_\w+/g);
  assert.deepEqual([...listed].sort(), [...tables].sort(), 'each one is in the list that switches RLS on');
  assert.doesNotMatch(plain(ONE), /grant (all|insert|update|delete)/i);
  assert.doesNotMatch(plain(ONE), /for (insert|update|delete|all) to/i);
  assert.equal([...plain(ONE).matchAll(/create policy/g)].length, 4);
});

test('only additions: nothing that exists is changed or dropped', () => {
  for (const text of [plain(ONE), plain(TWO)]) {
    assert.doesNotMatch(text, /drop (table|schema|function|type|column)/i);
    assert.doesNotMatch(text, /alter table public\.(?!%I)/i);
    for (const [, name] of text.matchAll(/drop policy if exists "([^"]+)"/g)) assert.match(name, /^(soc_|social: )/);
  }
  for (const [, name] of plain(UNDO).matchAll(/public\.(\w+)/g)) assert.match(name, /^soc_/);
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
// gil is 17 and nobody's friend, hugo is in her group only, ivo never joined
const P = Object.fromEntries(['ana', 'ben', 'cleo', 'dan', 'eva', 'finn', 'gil', 'hugo', 'ivo'].map((n, i) => [n, id(i + 1)]));
const EVERYBODY = [...Object.keys(P), 'visitor'];
const uid = (n) => (n === 'visitor' ? null : P[n]);
const RUN = { card: { t: 'run', sec: 1800, m: 5000 }, kind: 'session' };
const yearsAgo = (n) => `${new Date().getFullYear() - n}-01-01`;

const on = process.env.MOMENTUM_PG === 'docker' && canRun();
describe('on a real Postgres', { skip: on ? false : 'MOMENTUM_PG=docker switches this on', concurrency: false }, () => {
  let pg;
  let empty;
  let group;
  const rpc = (who, fn, args) => pg.rpc(uid(who), fn, args);
  const refused = (p, code) => assert.rejects(p, (e) => { assert.match(e.message, code instanceof RegExp ? code : new RegExp(`^soc:${code}$`)); return true; });
  const share = (who, audience, more = {}) => rpc(who, 'soc_share', { p: { ...RUN, audience, happened: new Date().toISOString(), ...more } });
  const befriend = async (x, y) => {
    const { code } = await rpc(y, 'soc_me');
    assert.equal(await rpc(x, 'soc_friend', { p_whom: P[y], p_do: 'ask', p_code: code }), 'asked');
    assert.equal(await rpc(y, 'soc_friend', { p_whom: P[x], p_do: 'yes' }), 'friends');
  };
  const feedOf = async (who, p = {}) => (who === 'visitor' ? [] : (await rpc(who, 'soc_feed', { p })).map((s) => s.id));

  before(async () => {
    pg = await startPg();
    await pg.base();
    for (const [n, i] of Object.entries(P)) await pg.query(`insert into auth.users values ('${i}', '${n}@example.org')`);
    empty = pg.dump();
    for (const f of SQL_FILES) await pg.file(f);
    for (const f of SQL_FILES) await pg.file(f);   // twice is as good as once
    for (const n of ['ana', 'ben', 'cleo', 'dan', 'eva', 'hugo']) {
      await rpc(n, 'soc_join', { p_name: n, p_handle: `${n}_1`, p_face: 'fox-1', p_born: '1990' });
    }
    for (const n of ['finn', 'gil']) await rpc(n, 'soc_join', { p_name: n, p_handle: `${n}_1`, p_face: 'owl-2', p_born: yearsAgo(17) });
    await befriend('ben', 'ana');
    await befriend('finn', 'ana');
    await rpc('ana', 'soc_set', { p: { follow: 'all', findable: true } });
    assert.equal(await rpc('cleo', 'soc_follow', { p_whom: P.ana, p_do: 'ask' }), 'following');
    group = await rpc('ana', 'soc_group_make', { p_name: 'Sunday' });
    const { code } = (await rpc('ana', 'soc_groups'))[0];
    await rpc('hugo', 'soc_group_join', { p_code: code });
    await rpc('ana', 'soc_block', { p_whom: P.eva, p_on: true });
  });
  after(() => pg?.stop());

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
    assert.equal(await rpc('visitor', 'soc_version'), 1);
    for (const fn of ['soc_me', 'soc_circle', 'soc_groups', 'soc_challenges', 'soc_live_now', 'soc_feed', 'soc_cheers']) {
      await refused(rpc('visitor', fn), /permission denied/);
    }
    for (const fn of ['soc_circle', 'soc_groups', 'soc_challenges', 'soc_live_now', 'soc_feed', 'soc_cheers']) await refused(rpc('ivo', fn), 'not-joined');
  });

  test('no table can be read past its rule, or written by anybody', async () => {
    await share('ana', 'me');
    const tables = (await pg.query(`select relname from pg_class where relname like 'soc\\_%' and relkind = 'r'`)).split('\n');
    assert.equal(tables.length, 18);
    const readable = new Set(['soc_posts', 'soc_post_groups', 'soc_comments', 'soc_live']);
    for (const name of tables) {
      for (const who of [P.dan, null]) {
        if (who && readable.has(name)) assert.equal(await pg.as(who, `select count(*) from public.${name}`), '0', name);
        else await refused(pg.as(who, `select count(*) from public.${name}`), /permission denied/);
        await refused(pg.as(who, `delete from public.${name}`), /permission denied/);
      }
      await refused(pg.as(P.ana, `delete from public.${name}`), /permission denied/);
      await refused(pg.as(P.ana, `insert into public.${name} default values`), /permission denied/);
    }
    for (const f of ['social.sees(null, null)', `social.new_code()`, `social.limited('${P.ana}', 'x', 1, '1 day')`]) {
      await refused(pg.as(null, `select ${f}`), /permission denied/);
    }
  });

  test('who sees a share: each audience for each person, as the app says too', async () => {
    const want = {
      me: ['ana'], chosen: ['ana', 'ben'], group: ['ana', 'hugo'], friends: ['ana', 'ben', 'finn'],
      followers: ['ana', 'ben', 'cleo', 'finn'], all: ['ana', 'ben', 'cleo', 'dan', 'finn', 'hugo'],
    };
    const rel = {
      friends: (a, b) => [a, b].includes(P.ana) && [P.ben, P.finn].some((x) => [a, b].includes(x)),
      follows: (a, b) => a === P.cleo && b === P.ana, blocked: (a, b) => [a, b].includes(P.eva) && [a, b].includes(P.ana),
      minor: (a) => a === P.finn || a === P.gil, joined: (a) => a !== P.ivo, reported: () => false, inGroup: (a, g) => g === group && [P.ana, P.hugo].includes(a),
    };
    for (const [name, sees] of Object.entries(want)) {
      const audience = name === 'group' ? 'chosen' : name;
      const extra = name === 'chosen' ? { people: [P.ben, P.dan, P.cleo] } : name === 'group' ? { groups: [group] } : {};
      const s = await share('ana', audience, extra);
      for (const who of EVERYBODY) {
        const yes = sees.includes(who);
        assert.equal(seesShare(uid(who), { id: s, author: P.ana, audience, ...extra }, rel), yes, `the app: ${name}, ${who}`);
        if (who === 'visitor') { await refused(pg.as(null, `select id from public.soc_posts`), /permission denied/); continue; }
        assert.equal((await pg.as(P[who], `select count(*) from public.soc_posts where id = '${s}'`)) === '1', yes, `the table: ${name}, ${who}`);
        assert.equal((await rpc(who, 'soc_post', { p_id: s })) !== null, yes, `one share: ${name}, ${who}`);
        if (who === 'ivo') continue;
        const anywhere = new Set([...await feedOf(who), ...await feedOf(who, { from: 'all' }), ...await feedOf(who, { who: P.ana }), ...await feedOf(who, { group })]);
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

  test('an audience changes afterwards, at once', async () => {
    const s = await share('ana', 'all');
    assert.notEqual(await rpc('dan', 'soc_post', { p_id: s }), null);
    await rpc('ana', 'soc_share_set', { p_id: s, p: { audience: 'friends' } });
    assert.equal(await rpc('dan', 'soc_post', { p_id: s }), null);
    assert.notEqual(await rpc('ben', 'soc_post', { p_id: s }), null);
    await rpc('ana', 'soc_share_set', { p_id: s, p: { audience: 'me' } });
    assert.equal(await rpc('ben', 'soc_post', { p_id: s }), null);
    await refused(rpc('ana', 'soc_share_set', { p_id: s, p: { audience: 'chosen', people: [P.dan] } }), 'nobody');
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
    await refused(share('ana', 'me', { media: `${P.ben}/${id(99)}.jpg`, mediaType: 'image' }), 'media');
  });

  test('under 16 nobody joins; 16 and 17 have friends only', async () => {
    const join = (born) => rpc('ivo', 'soc_join', { p_name: 'ivo', p_handle: 'ivo_1', p_face: 'fox-1', p_born: born });
    await refused(join(yearsAgo(15)), 'age');
    await refused(join(String(new Date().getFullYear() - 16)), 'age');   // a year alone counts from its last day
    await refused(join('tomorrow'), 'born');
    assert.equal((await rpc('finn', 'soc_me')).minor, true);
    assert.equal(await pg.query(`select count(*) from information_schema.columns where table_name = 'soc_people' and column_name ~ 'born|birth'`), '0');
    for (const a of ['followers', 'all']) await refused(share('finn', a), 'minor');
    await refused(rpc('finn', 'soc_set', { p: { findable: true } }), 'minor');
    await refused(rpc('finn', 'soc_set', { p: { follow: 'all' } }), 'minor');
    await refused(rpc('dan', 'soc_follow', { p_whom: P.finn, p_do: 'ask' }), 'gone');
    await refused(rpc('gil', 'soc_follow', { p_whom: P.ana, p_do: 'ask' }), 'gone');
    await refused(rpc('dan', 'soc_friend', { p_whom: P.finn, p_do: 'ask' }), 'gone');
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
    await rpc('ana', 'soc_group_leave', { p_id: group, p_whom: P.finn });
    await refused(rpc('finn', 'soc_group_join', { p_code: code }), 'gone');   // the old link is over
  });

  test('friends need two yeses, and the end of it ends what was chosen for them', async () => {
    await refused(rpc('dan', 'soc_friend', { p_whom: P.ben, p_do: 'ask' }), 'gone');   // ben cannot be found
    assert.equal(await rpc('dan', 'soc_friend', { p_whom: P.ana, p_do: 'ask' }), 'asked');
    const s = await share('ana', 'friends');
    assert.equal(await rpc('dan', 'soc_post', { p_id: s }), null, 'asking alone opens nothing');
    await refused(rpc('dan', 'soc_friend', { p_whom: P.cleo, p_do: 'yes' }), 'gone');
    assert.equal(await rpc('ana', 'soc_friend', { p_whom: P.dan, p_do: 'yes' }), 'friends');
    const only = await share('ana', 'chosen', { people: [P.dan] });
    assert.notEqual(await rpc('dan', 'soc_post', { p_id: only }), null);
    await rpc('ana', 'soc_friend', { p_whom: P.dan, p_do: 'no' });
    assert.equal(await rpc('dan', 'soc_post', { p_id: s }), null);
    assert.equal(await rpc('dan', 'soc_post', { p_id: only }), null);
  });

  test('followers: asked for when somebody wants that, and taken away', async () => {
    assert.equal((await rpc('cleo', 'soc_set', { p: { findable: true } })).follow, 'ask');
    assert.equal(await rpc('dan', 'soc_follow', { p_whom: P.cleo, p_do: 'ask' }), 'asked');
    const s = await share('cleo', 'followers');
    assert.equal(await rpc('dan', 'soc_post', { p_id: s }), null);
    assert.equal((await rpc('cleo', 'soc_circle')).followAsks[0].name, 'dan');
    await rpc('cleo', 'soc_follow', { p_whom: P.dan, p_do: 'yes' });
    assert.notEqual(await rpc('dan', 'soc_post', { p_id: s }), null);
    await rpc('cleo', 'soc_follow', { p_whom: P.dan, p_do: 'drop' });
    assert.equal(await rpc('dan', 'soc_post', { p_id: s }), null);
    await rpc('cleo', 'soc_set', { p: { follow: 'no' } });
    await refused(rpc('dan', 'soc_follow', { p_whom: P.cleo, p_do: 'ask' }), 'no-followers');
  });

  test('blocking hides both ways, everywhere', async () => {
    const s = await share('ana', 'all');
    const t = await share('eva', 'all');
    assert.equal(await rpc('eva', 'soc_post', { p_id: s }), null);
    assert.equal(await rpc('ana', 'soc_post', { p_id: t }), null);
    await refused(rpc('eva', 'soc_friend', { p_whom: P.ana, p_do: 'ask', p_code: (await rpc('ana', 'soc_me')).code }), 'gone');
    await refused(rpc('eva', 'soc_code', { p_code: (await rpc('ana', 'soc_me')).code }), 'gone');
    await refused(rpc('eva', 'soc_follow', { p_whom: P.ana, p_do: 'ask' }), 'gone');
    await refused(rpc('eva', 'soc_group_join', { p_code: (await rpc('ana', 'soc_groups'))[0].code }), 'gone');
    assert.deepEqual((await rpc('ana', 'soc_circle')).blocked.map((w) => w.name), ['eva']);
    assert.deepEqual((await rpc('eva', 'soc_circle')).blocked, [], 'who is blocked is not told');
    // the two under somebody else's share
    const d = await share('dan', 'all');
    await rpc('ana', 'soc_comment', { p_id: d, p_text: 'From ana' });
    await rpc('eva', 'soc_comment', { p_id: d, p_text: 'From eva' });
    assert.deepEqual((await rpc('ana', 'soc_comments', { p_id: d })).map((c) => c.text), ['From ana']);
    assert.deepEqual((await rpc('eva', 'soc_comments', { p_id: d })).map((c) => c.text), ['From eva']);
    assert.equal((await rpc('dan', 'soc_comments', { p_id: d })).length, 2);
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
      await refused(rpc(n, 'soc_cheer', { p_whom: P.ben, p_kind: 'go' }), 'gone');
    }
    await rpc('ana', 'soc_cheer', { p_whom: P.ben, p_kind: 'go' });
    const [got] = await rpc('ben', 'soc_cheers', { p_after: 0 });
    assert.equal(got.who.name, 'ana');
    assert.deepEqual(await rpc('ben', 'soc_cheers', { p_after: got.id }), []);
    await rpc('ben', 'soc_live_set', {});
    await refused(rpc('ana', 'soc_cheer', { p_whom: P.ben, p_kind: 'go' }), 'not-live');
    await rpc('ben', 'soc_live_set', { p_what: 'bike' });
    await pg.query(`update public.soc_live set seen = now() - interval '6 minutes'`);
    assert.deepEqual(await rpc('ana', 'soc_live_now'), [], 'a phone that fell silent does not train for ever');
  });

  test('challenges: private, for a group, public', async () => {
    const make = (who, p) => rpc(who, 'soc_challenge_make', { p: { name: 'Ten days', metric: 'min', days: 10, ...p } });
    const sees = async (who, c) => (await rpc(who, 'soc_challenges')).some((x) => x.id === c);
    const priv = await make('ana', { reach: 'private', people: [P.ben, P.dan] });
    assert.equal(await sees('ben', priv), true);
    for (const n of ['dan', 'cleo', 'hugo', 'eva', 'finn']) assert.equal(await sees(n, priv), false, n);   // dan is no friend: not asked
    for (const p_code of [null, '', 'x'.repeat(20)]) await refused(rpc('cleo', 'soc_challenge_join', { p_id: priv, p_code }), 'gone');
    for (const p_code of [null, '']) {   // an unknown code is a no, never a maybe
      await refused(rpc('cleo', 'soc_group_join', { p_code }), 'gone');
      await refused(rpc('cleo', 'soc_code', { p_code }), 'gone');
      await refused(rpc('cleo', 'soc_friend', { p_whom: P.ben, p_do: 'ask', p_code }), 'gone');
    }
    const { code } = await rpc('ana', 'soc_challenge', { p_id: priv });
    assert.equal((await rpc('ben', 'soc_challenge', { p_id: priv })).code, null, 'no link before saying yes');
    await rpc('cleo', 'soc_challenge_join', { p_id: priv, p_code: code });
    await refused(rpc('eva', 'soc_challenge_join', { p_id: priv, p_code: code }), 'gone');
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

  test('files: put into my own folder only, read by who sees the share', async () => {
    const file = `${P.ana}/${id(50)}.jpg`;
    const put = (who, name, size = 1000) => pg.as(uid(who), `insert into storage.objects (bucket_id, name, metadata) values ('social', ${lit(name)}, ${lit({ size })})`);
    const reads = async (who, name) => (await pg.as(uid(who), `select name from storage.objects where bucket_id = 'social' and name = ${lit(name)}`)) === name;
    await put('ana', file);
    for (const [who, name] of [['ben', `${P.ana}/${id(51)}.jpg`], ['ana', `${P.ana}/x.jpg`], ['ana', `${P.ana}/${id(51)}.svg`], ['ana', `${id(51)}.jpg`],
      ['ivo', `${P.ivo}/${id(51)}.jpg`], ['visitor', `${P.ana}/${id(51)}.jpg`]]) await refused(put(who, name), /row-level security/);
    assert.equal(await reads('ben', file), false, 'no share names it yet');
    const s = await share('ana', 'friends', { media: file, mediaType: 'image' });
    for (const who of EVERYBODY) assert.equal(await reads(who, file), ['ana', 'ben', 'finn'].includes(who), who);
    await rpc('ana', 'soc_share_set', { p_id: s, p: { audience: 'me' } });
    assert.equal(await reads('ben', file), false);
    assert.equal(await pg.as(P.ben, `with x as (delete from storage.objects where name = ${lit(file)} returning 1) select count(*) from x`), '0');
    assert.equal(await rpc('ana', 'soc_share_drop', { p_id: s }), file, 'the app learns which file to delete');
    assert.equal(await pg.as(P.ana, `with x as (delete from storage.objects where name = ${lit(file)} returning 1) select count(*) from x`), '1');
    await pg.query(`insert into storage.objects (bucket_id, name, metadata) values ('social', '${P.dan}/big.mp4', '{"size": 83886080}')`);
    await refused(put('dan', `${P.dan}/${id(52)}.jpg`), /row-level security/);
    assert.equal(await pg.query(`select public::text || file_size_limit from storage.buckets where id = 'social'`), 'false8388608');
  });

  test('limits against abuse', async () => {
    const s = await share('ben', 'all');
    for (let i = 0; i < 40; i++) await rpc('hugo', 'soc_comment', { p_id: s, p_text: `Number ${i}` });
    await refused(rpc('hugo', 'soc_comment', { p_id: s, p_text: 'One more' }), 'limit');
    await pg.query(`update public.soc_counts set slot = slot - interval '2 hours'`);
    await rpc('hugo', 'soc_comment', { p_id: s, p_text: 'An hour later' });
    for (let i = 0; i < 10; i++) await rpc('hugo', 'soc_group_make', { p_name: `G ${i}` });
    await refused(rpc('hugo', 'soc_group_make', { p_name: 'G' }), 'limit');
  });

  test('leaving deletes everything, and so does deleting the account', async () => {
    await share('hugo', 'all');
    await rpc('hugo', 'soc_leave');
    assert.equal(await rpc('hugo', 'soc_me'), null);
    await pg.query(`delete from auth.users where id = '${P.ana}'`);
    const columns = (await pg.query(`select table_name || '.' || column_name from information_schema.columns
      where table_schema = 'public' and table_name like 'soc\\_%' and udt_name = 'uuid'`)).split('\n');
    for (const col of columns) {
      const [table, name] = col.split('.');
      assert.equal(await pg.query(`select count(*) from public.${table} where ${name} in ('${P.ana}', '${P.hugo}')`), '0', col);
    }
    await pg.query(`insert into public.soc_out (user_id) values ('${P.hugo}')`);
    await refused(rpc('hugo', 'soc_join', { p_name: 'hugo', p_handle: 'hugo_2', p_face: 'fox-1', p_born: '1990' }), 'out');
  });

  test('the undo file leaves the server as it was', async () => {
    await pg.file('supabase/social-undo.sql');
    assert.equal(pg.dump(), empty);
  });
});
