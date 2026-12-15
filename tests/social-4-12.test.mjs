// 4.12.0 (ARCHITECTURE §10 D76, UX §7.84): friends — who sees what, what a share may hold, the demo on this device, the
// server's client, and that nothing is asked, sent or shown for somebody who did nothing. The server's own rules are in
// tests/social-server.test.mjs. Also the newest release's pins (RELEASES[0], APP_VERSION, sw.js VERSION, the APK's number).
// Everybody here is made up. Run: node --test tests/social-4-12.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Emitter } from '../js/core/emitter.js';
import { AUDIENCES, AUDIENCE_ICON, DEFAULT_AUDIENCES, SHARED_KINDS, SOCIAL_LIMITS, ageGate, audiencesFor, bornOf, cardOk, challengeTable, challengeTime,
  challengeValue, checkText, handleFrom, HANDLE_RE, routeDrawing, sessionCard, validateSocial } from '../js/core/social.js';
import { DEFAULT_SETTINGS } from '../js/core/settings.js';
import { FEATURES, featuresOf } from '../js/core/feature-map.js';
import { readEnvelope, socialEnvelope } from '../js/core/share-model.js';
import { createDemo, DEMO_FILES_KV, DEMO_KV } from '../js/social/demo.js';
import { createSocial, SOCIAL_KV, socialCloud } from '../js/social/index.js';
import { createServer, errorOf } from '../js/social/server.js';
import { cleanMp4, fitSize, videoType } from '../js/social/media.js';
import { decodeShare } from '../js/core/share-code.js';
import { goalShare, sendValues } from '../js/ui/social-share.js';
import { startCheers } from '../js/ui/social-cheer.js';
import { inviteLink } from '../js/ui/social-sheets.js';
import { cardWords, safely } from '../js/ui/social-parts.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const T0 = Date.UTC(2026, 11, 15, 12);
const MIN = 60_000;
const DAY = 86_400_000;

/** A kv store in memory that copies, as IndexedDB does. */
const memory = (start = {}) => {
  const m = new Map(Object.entries(start));
  return { m, get: async (k, d) => (m.has(k) ? structuredClone(m.get(k)) : d), set: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async (k) => { m.delete(k); } };
};
const t = (k) => k;
const fails = (p, code) => assert.rejects(p, (e) => { assert.equal(e.code, code); return true; });

// ---- nothing by itself -------------------------------------------------------------------------------------------------

test('every kind starts at "only me", and a broken setting falls back to it', () => {
  assert.deepEqual(DEFAULT_SETTINGS.health.social, { session: 'me', achievement: 'me', goal: 'me', cheers: true });
  assert.deepEqual(validateSocial({ session: 'world', achievement: 'chosen', goal: 7 }), DEFAULT_SETTINGS.health.social);
  assert.equal(validateSocial({ session: 'friends' }).session, 'friends');
  assert.deepEqual(DEFAULT_AUDIENCES, AUDIENCES.filter((a) => a !== 'chosen'));
  assert.deepEqual(SHARED_KINDS, ['session', 'achievement', 'goal']);
  for (const a of AUDIENCES) assert.ok(AUDIENCE_ICON[a]);
});

const settingsFor = (more = {}) => ({ profile: { name: 'Robin', birthDate: '1990-05-04' }, health: { social: validateSocial(more) } });
function appSide({ settings = settingsFor(), kv = memory(), answer = null, user = null, now = () => T0 } = {}) {
  const asked = [];
  const events = new Emitter();
  const reply = (fn, args) => { asked.push([fn, args]); if (!answer) throw Object.assign(new Error('offline'), { code: 'offline' }); return answer(fn, args); };
  const auth = { user: () => user, token: async () => 'token', request: async (path, { body }) => reply(path.split('/').at(-1), body) };
  const fetch = async (url) => { const out = reply(String(url).split('/').at(-1), null); return { ok: out !== undefined, json: async () => out }; };
  const social = createSocial({ kv, auth, config: { url: 'https://example.org', key: 'k' }, events, t, now, fetch, getSettings: () => settings,
    saveSettings: async (p) => { Object.assign(settings.health.social, p.health?.social); } });
  return { social, asked, events, kv, settings };
}
const run = (id, at = T0 - 2 * 3_600_000) => ({ id, kind: 'outdoor', source: 'gps', startedAt: at, outdoor: { sport: 'run' }, summary: { movingSec: 1800, distanceM: 5000, avgHr: 140, kcal: 300 } });

test('somebody who did nothing: no question to any server, nothing stored, nothing shared', async () => {
  const { social, asked, kv } = appSide();
  await social.load();
  assert.equal(social.mode, 'off');
  assert.deepEqual(social.glance(), { live: [], last: null });
  assert.equal(await social.finished(run('r1')), null);
  await social.signedIn({ id: 'u1' });
  await fails(social.share({ kind: 'session', card: sessionCard(run('r1')), ref: 'r1', audience: 'all' }), 'not-joined');
  await fails(social.feed({}), 'not-joined');
  assert.deepEqual(asked, []);
  assert.equal(kv.m.size, 0);
});

test('taking part still shares nothing by itself until a kind says so', async () => {
  const { social, kv } = appSide();
  await social.startDemo();
  assert.equal(social.mode, 'demo');
  assert.equal(await social.finished(run('r1')), null);
  assert.equal((await social.feed({})).some((s) => s.mine), false);
  await social.setPrefs({ session: 'friends' });
  const done = await social.finished(run('r2'));
  assert.equal(done.audience, 'friends');
  const mine = (await social.feed({})).find((s) => s.mine);
  assert.deepEqual(mine.card, { t: 'run', sec: 1800, m: 5000 }, 'no name, no heart rate, no calories');
  assert.equal(social.shareOf('r2').audience, 'friends');
  assert.equal(await social.finished({ ...run('r3'), source: 'sim' }), null, 'a demo ride never');
  await social.endDemo();
  assert.equal(social.mode, 'off');
  assert.deepEqual([...kv.m.keys()], [], 'the demo leaves nothing behind');
  assert.equal(social.prefs().session, 'me', 'nor does its choice');
});

test('a copy on a developer’s computer never asks the live server', () => {
  const live = { url: 'https://example.org', key: 'k' };
  assert.equal(socialCloud(live, { dev: false, search: '?cloud=http://localhost:1234' }), live);
  assert.equal(socialCloud(live, { dev: true, search: '' }).url, '');
  assert.equal(socialCloud(live, { dev: true, search: '?cloud=http://localhost:5313' }).url, 'http://localhost:5313');
  for (const bad of ['https://example.com', 'http://localhost.example.com:80', 'http://localhost:80/x']) {
    assert.equal(socialCloud(live, { dev: true, search: `?cloud=${encodeURIComponent(bad)}` }).url, '', bad);
  }
});

// ---- age -----------------------------------------------------------------------------------------------------------------

test('under 16 no friends’ page; 16 and 17 friends only', async () => {
  const at = new Date(2026, 11, 15, 12).getTime();
  assert.equal(ageGate('2010-12-16', at), 'no');
  assert.equal(ageGate('2010-12-15', at), 'teen');
  assert.equal(ageGate('2008-12-16', at), 'teen');
  assert.equal(ageGate('2008-12-15', at), 'adult');
  assert.equal(ageGate('2010', at), 'no', 'a year alone counts from its last day');
  assert.equal(ageGate(null, at), 'unknown');
  assert.equal(bornOf({ birthYear: 1990 }), '1990');
  assert.deepEqual(audiencesFor(true), ['me', 'chosen', 'friends']);
  assert.deepEqual(audiencesFor(false), AUDIENCES);
  const places = (birthDate) => featuresOf('friends', { profile: { birthDate } }).length;
  const year = new Date().getFullYear();
  assert.equal(places(`${year - 12}-01-01`), 0);
  assert.equal(places(`${year - 30}-01-01`), 4);
  const { social } = appSide({ settings: { ...settingsFor(), profile: { birthDate: '2012-01-01' } }, kv: memory({ [DEMO_KV]: { v: 1 } }) });
  assert.equal(social.shown, false);
});

test('a demo at 17 has nothing public in it', async () => {
  const demo = createDemo({ kv: memory(), t, now: () => T0 });
  await demo.start({ name: 'Kim', minor: true });
  assert.deepEqual(await demo.find('kar'), []);
  assert.equal((await demo.challenges()).some((c) => c.reach === 'public'), false);
  assert.deepEqual(await demo.feed({ from: 'all' }), []);
  await fails(demo.share({ kind: 'goal', card: { goal: 'week', pct: 50 }, audience: 'all' }), 'minor');
  await fails(demo.challengeMake({ name: 'All', metric: 'min', days: 7, first: '2026-12-15', reach: 'public' }), 'minor');
});

// ---- what a share holds -----------------------------------------------------------------------------------------------------

test('a card has no field for weight, food, fasting, vitamins, blood, measurements, pain, pulse or a place', () => {
  const card = sessionCard({ ...run('r1'), bodyKg: 70, pain: ['knee'], streams: { lat: [1], lon: [2] } }, { name: 'Round the lake' });
  assert.deepEqual(card, { t: 'run', sec: 1800, m: 5000, n: 'Round the lake' });
  for (const k of ['kg', 'weight', 'kcal', 'food', 'fast', 'vitamin', 'glucose', 'waist', 'pain', 'hr', 'bpm', 'lat', 'lon', 'place']) {
    assert.equal(cardOk('session', { ...card, [k]: 1 }), false, k);
  }
  assert.equal(sessionCard({ ...run('r1'), source: 'sim' }), null);
  assert.equal(cardOk('goal', { goal: 'week', pct: 60 }), true);
  assert.equal(cardOk('goal', { goal: 'week', pct: 60, v: 90 }), false, 'a goal goes without its value');
});

test('the weekly goal is shared as a percentage, only once something counts', () => {
  const monday = new Date(2026, 11, 14, 8).getTime();
  const now = new Date(2026, 11, 15, 12).getTime();
  const s = { goals: { weeklyMinutes: 100 } };
  assert.equal(goalShare([], s, now), null);
  const g = goalShare([run('r1', monday)], s, now);
  assert.deepEqual(g.card, { goal: 'week', pct: 30, done: false });
  assert.ok(cardOk('goal', g.card));
  assert.equal(goalShare([run('r1', monday - 2 * DAY)], s, now), null, 'last week is over');
  assert.equal(goalShare([run('r1', monday), run('r2', monday), run('r3', monday), run('r4', monday)], s, now).card.pct, 100);
});

test('a route becomes a drawing without a place, its start, its end or the way past home', () => {
  const lat = [];
  const lon = [];
  // out and back along one line of 3 km: the way home passes the start again
  for (let i = 0; i <= 300; i++) { lat.push(10 + (i <= 150 ? i : 300 - i) * 0.0002); lon.push(20 + Math.sin(i / 20) * 0.004); }
  const pts = routeDrawing(lat, lon);
  assert.ok(pts.length <= SOCIAL_LIMITS.routePoints * 2 && pts.length % 2 === 0);
  assert.ok(pts.every((v) => Number.isInteger(v) && v >= 0 && v <= 1000));
  assert.ok(cardOk('session', { t: 'run', sec: 1, pts }));
  // the same shape somewhere else in the world, at the same latitude, gives the same drawing
  assert.deepEqual(routeDrawing(lat, lon.map((x) => x + 40)), pts);
  // the kept part misses the first and last 200 m: the start (0) is the drawing's far edge, never reached
  const span = Math.round((SOCIAL_LIMITS.routeCutM / 3336) * 1000);
  assert.ok(span > 40);
  assert.equal(routeDrawing(lat.slice(0, 20), lon.slice(0, 20)), null, 'too short to hide anything');
  assert.equal(routeDrawing([], []), null);
  assert.equal(routeDrawing(Array(50).fill(null), Array(50).fill(null)), null);
});

test('texts: short, no web addresses; a handle comes from the name', () => {
  assert.deepEqual(checkText('  Nice  one ', 280), { text: 'Nice one', error: null });
  for (const bad of ['see www.example.org', 'http://x', 'buy at shop-now.com today']) assert.equal(checkText(bad, 280).error, 'link', bad);
  for (const good of ['5.20 km', 'Great!Really', 'Ça va ? Oui.Non', '10.12.2026']) assert.equal(checkText(good, 280).error, null, good);
  assert.equal(checkText('x'.repeat(281), 280).error, 'long');
  assert.equal(checkText('', 280).error, 'empty');
  for (const n of ['Zoé B.', '', '李', 'A'.repeat(60), 'X Æ']) assert.match(handleFrom(n, () => 0.5), HANDLE_RE, n);
});

test('pictures get smaller, videos only where a browser can write them', () => {
  assert.deepEqual(fitSize(4000, 3000, 1280), { w: 1280, h: 960 });
  assert.deepEqual(fitSize(300, 200, 1280), { w: 300, h: 200 });
  assert.deepEqual(fitSize(1001, 777, 960, 2), { w: 960, h: 746 });
  class Rec { static isTypeSupported(x) { return x.startsWith('video/webm'); } }
  assert.match(videoType(Rec, { captureStream() {} }), /webm/);
  assert.equal(videoType(undefined, {}), null);
  assert.equal(videoType(Rec, {}), null, 'an older iPhone');
});

test('a video that cannot be drawn anew goes without its place and date', async () => {
  const box = (kind, ...parts) => {
    const body = Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p))));
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length + 8, 0);
    head.write(kind, 4, 'latin1');
    return Buffer.concat([head, body]);
  };
  const header = (kind) => box(kind, Buffer.from([0, 0, 0, 0]), Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]), Buffer.from([9, 9, 9, 9]));
  const film = Buffer.concat([box('ftyp', 'isom0000'), box('moov', header('mvhd'), box('udta', box('meta', '+10.1234+020.5678/')),
    box('trak', header('tkhd'), box('mdia', header('mdhd')), box('meta', 'a phone'))), box('mdat', 'the film itself')]);
  const out = Buffer.from(await (await cleanMp4(new Blob([film]))).arrayBuffer());
  assert.equal(out.length, film.length, 'everything stays where it is');
  const text = out.toString('latin1');
  assert.ok(text.includes('the film itself'));
  for (const gone of ['+10.1234', 'a phone', 'udta', 'meta', '\x01\x02\x03\x04']) assert.equal(text.includes(gone), false, gone);
  assert.ok(text.includes('\x09\x09\x09\x09'), 'only the times of the headers');
  await fails(cleanMp4(new Blob(['not a film at all'])), 'video');
});

// ---- the demo -----------------------------------------------------------------------------------------------------------

async function demoAt() {
  let now = T0;
  const kv = memory();
  const demo = createDemo({ kv, t, now: () => now });
  await demo.start({ name: 'Robin' });
  return { demo, kv, wait: (sec) => { now += sec * 1000; } };
}

test('the demo: each audience is answered only by who can see it', async () => {
  const { demo, wait } = await demoAt();
  const share = (audience, more) => demo.share({ kind: 'session', card: { t: 'run', sec: 1800 }, ref: audience, audience, ...more });
  const ids = { me: await share('me'), chosen: await share('chosen', { people: ['jonas', 'karim'] }), friends: await share('friends'), all: await share('all') };
  wait(60);
  const by = Object.fromEntries((await demo.feed({})).filter((s) => s.mine).map((s) => [s.audience, s]));
  const n = (s) => Object.values(s.reactions).reduce((a, b) => a + b, 0);
  assert.equal(n(by.me), 0);
  assert.equal(n(by.chosen), 1, 'jonas; karim is no friend');
  assert.equal(n(by.friends), 2);
  assert.equal(n(by.all), 4);
  assert.equal((await demo.comments(ids.friends)).length, 1);
  await demo.shareSet(ids.friends, { audience: 'me' });
  assert.equal((await demo.post(ids.friends)).audience, 'me');
  await fails(share('chosen', { people: ['zoe'] }), 'nobody');
  await demo.shareDrop(ids.all);
  assert.equal(await demo.post(ids.all), null);
  await fails(demo.share({ kind: 'session', card: { t: 'run', sec: 1, kg: 70 }, audience: 'me' }), 'card');
});

test('the demo: friends, followers, blocking and reporting', async () => {
  const { demo, wait } = await demoAt();
  assert.equal((await demo.me()).asks, 3);
  await demo.friend('lena', 'yes');
  assert.deepEqual((await demo.circle()).friends.map((w) => w.name), ['Jonas', 'Lena', 'Mira']);
  assert.deepEqual((await demo.find('zoe')).map((w) => w.name), ['Zoé']);
  assert.deepEqual(await demo.find('otto'), [], 'not everybody wants to be found');
  assert.equal(await demo.friend('zoe', 'ask'), 'asked');
  wait(10);
  assert.ok((await demo.circle()).friends.some((w) => w.name === 'Zoé'));
  const seen = async () => (await demo.feed({})).map((s) => s.id);
  assert.ok((await seen()).includes('p1'));
  await demo.report('post', 'p1');
  assert.equal((await seen()).includes('p1'), false);
  await demo.block('jonas', true);
  assert.equal((await seen()).includes('p2'), false);
  assert.deepEqual((await demo.circle()).blocked.map((w) => w.name), ['Jonas']);
  assert.deepEqual(await demo.liveNow(), []);
});

test('the demo: cheers come during a workout, only when one may see me train', async () => {
  const { demo, wait } = await demoAt();
  await demo.set({ live: false });
  await demo.liveSet('strength', 0);
  wait(60);
  assert.deepEqual(await demo.cheers(0), []);
  await demo.set({ live: true });
  await demo.liveSet('strength', 0);
  wait(25);
  const [c] = await demo.cheers(0);
  assert.deepEqual([c.who.name, c.kind], ['Mira', 'go']);
  assert.deepEqual(await demo.cheers(c.id), []);
  await demo.liveSet(null);
  wait(600);
  assert.equal((await demo.cheers(c.id)).length, 0, 'the workout is over');
});

test('the demo: private, group and public challenges', async () => {
  const { demo } = await demoAt();
  const all = await demo.challenges();
  assert.deepEqual(all.map((c) => c.reach).sort(), ['group', 'private', 'public']);
  assert.equal(all.find((c) => c.reach === 'private').state, 'asked');
  await demo.challengeJoin('x1');
  await demo.challengeValue('x1', 40);
  assert.equal((await demo.challenge('x1')).sum, 96 + 74 + 40);
  const id = await demo.challengeMake({ name: 'Ten days', metric: 'days', days: 10, first: '2026-12-15', reach: 'group', group: 'g1' });
  const c = await demo.challenge(id);
  assert.equal(c.last, '2026-12-24');
  assert.equal(c.rows.length, 3);
  await demo.challengeLeave(id);
  assert.equal(await demo.challenge(id), null);
});

test('the demo survives a restart, with its pictures, and ends without a trace', async () => {
  const { demo, kv } = await demoAt();
  await demo.putFile(new Blob(['x']), 'jpg');
  assert.ok(kv.m.has(DEMO_KV) && kv.m.has(DEMO_FILES_KV));
  const again = createDemo({ kv, t, now: () => T0 });
  assert.equal(await again.load(), true);
  assert.equal((await again.me()).name, 'Robin');
  await again.end();
  assert.equal(kv.m.size, 0);
});

// ---- challenges ----------------------------------------------------------------------------------------------------------------

test('my number in a challenge comes from the history, within its days', () => {
  const c = { first: '2026-12-10', last: '2026-12-16' };
  const at = (d, h = 9) => new Date(2026, 11, d, h).getTime();
  const now = new Date(2026, 11, 15, 12).getTime();
  const list = [run('a', at(9)), run('b', at(10)), run('c', at(11)), run('d', at(13)), { ...run('e', at(12)), source: 'sim' }];
  assert.equal(challengeValue({ ...c, metric: 'min' }, list, now), 90);
  assert.equal(challengeValue({ ...c, metric: 'sessions' }, list, now), 3);
  assert.equal(challengeValue({ ...c, metric: 'km' }, list, now), 15);
  assert.equal(challengeValue({ ...c, metric: 'days' }, list, now), 2);
  assert.deepEqual([challengeTime(c, now).state, challengeTime(c, now).left], ['on', 1]);
  assert.equal(challengeTime(c, at(17)).state, 'over');
  assert.deepEqual([challengeTime(c, at(8)).state, challengeTime(c, at(8)).until], ['soon', 2]);
});

test('the table gives the last one an aim, not a rank', () => {
  const { rows, next, lead } = challengeTable([{ who: { name: 'A' }, v: 90 }, { who: { name: 'B' }, v: 50 }, { who: { name: 'C' }, v: 50 }, { who: { name: 'Me' }, v: 10, me: true }]);
  assert.deepEqual(rows.map((r) => r.medal), [1, 2, 2, null]);
  assert.deepEqual([next.who.name, next.by], ['C', 40]);
  assert.equal(lead, null);
  assert.equal(challengeTable([{ who: {}, v: 0, me: true }, { who: {}, v: 0 }]).rows[0].medal, null, 'nobody wins before it starts');
  assert.equal(challengeTable([{ who: {}, v: 30, me: true }, { who: {}, v: 20 }]).lead, 10);
});

test('my number goes out after an activity, only where I take part and it runs', async () => {
  const now = new Date(2026, 11, 15, 12).getTime();
  const told = [];
  const c = (id, more) => ({ id, metric: 'min', state: 'in', first: '2026-12-14', last: '2026-12-20', sum: 50, rows: [{ who: {}, v: 50 }, { who: {}, v: 0, me: true }], ...more });
  const list = [c('runs'), c('asked', { state: 'asked' }), c('over', { first: '2026-12-01', last: '2026-12-07' }), c('same', { rows: [{ me: true, v: 30 }] })];
  const ctx = { db: { rides: { list: async () => [run('r1', now - 3_600_000)] } }, social: { challenges: async () => list, challengeValue: async (...a) => { told.push(a); } } };
  await sendValues(ctx, null, now);
  assert.deepEqual(told, [['runs', 30]]);
  assert.deepEqual([list[0].sum, list[0].rows[1].v], [80, 30], 'the page shows it at once');
});

test('cheers: asked for only while something runs and only by who takes part; an undone delete shares nothing again', async (tc) => {
  tc.mock.timers.enable({ apis: ['setInterval'] });
  let now = T0;
  let live = null;
  const calls = [];
  const events = new Emitter();
  const social = { mode: 'off', me: { live: true }, lastCheer: 0, prefs: () => ({ cheers: true, session: 'all', achievement: 'me', goal: 'me' }), sawCheer() {},
    liveSet: async (w) => { calls.push(['live', w]); }, cheers: async () => { calls.push(['cheers']); return []; },
    finished: async (r) => { calls.push(['finished', r.id]); return null; }, challenges: async () => [] };
  const { step, stop } = startCheers({ events, social }, { what: () => live, now: () => now, doc: {} });
  const run1 = async (sec) => { for (let i = 0; i < sec; i++) { now += 1000; await step(); } };
  live = { what: 'bike', sec: 10 };
  await run1(90);
  assert.deepEqual(calls, [], 'nobody took part');
  social.mode = 'real';
  await run1(61);
  assert.equal(calls.filter(([k]) => k === 'live').length, 2, 'once a minute');
  assert.equal(calls.filter(([k]) => k === 'cheers').length, 3, 'every 20 seconds');
  live = null;
  await run1(30);
  assert.deepEqual(calls.at(-1), ['live', null], 'the end is told once, then silence');
  calls.length = 0;
  social.me.live = false;   // friends may not see me train: nothing is told and nothing asked
  live = { what: 'run', sec: 10 };
  await run1(61);
  assert.deepEqual(calls, []);
  events.emit('ride-saved', { ride: run('r1'), restored: true });
  events.emit('ride-saved', { ride: run('r2') });
  await null;
  assert.deepEqual(calls, [['finished', 'r2']]);
  stop();
});

// ---- the server's client -----------------------------------------------------------------------------------------------------------

test('the real side: offered only when the tables are there, then signed in, then joined', async () => {
  const me = { id: 'u1', name: 'Robin', handle: 'robin10', face: 'fox-1', asks: 0, live: false, code: 'c'.repeat(20) };
  let joined = null;
  const answer = (fn, args) => (fn === 'soc_version' ? 1 : fn === 'soc_join' ? (joined = { ...me, name: args.p_name }) : fn === 'soc_me' ? joined : fn === 'soc_share' ? 's1' : null);
  assert.equal(await appSide().social.door(), 'soon', 'no server part yet');
  assert.equal(await appSide({ answer }).social.door(), 'signin');
  const { social, kv, asked, settings } = appSide({ answer, user: { id: 'u1' } });
  assert.equal(await social.door(), 'join');
  await social.join({ name: 'Robin', handle: 'robin10', face: 'fox-1', born: '1990-05-04' });
  assert.equal(social.mode, 'real');
  assert.equal(kv.m.get(SOCIAL_KV).me.name, 'Robin');
  await social.share({ kind: 'session', card: sessionCard(run('r1')), ref: 'r1', audience: 'friends', happened: T0 });
  const [, sent] = asked.find(([fn]) => fn === 'soc_share');
  assert.deepEqual(Object.keys(sent.p).sort(), ['audience', 'card', 'happened', 'kind', 'media', 'mediaType', 'ref']);
  assert.equal(social.shareOf('r1').id, 's1');
  // signed out: gone here; the same person again: back; somebody else: not theirs
  await social.signedIn(null);
  assert.equal(social.mode, 'off');
  await social.signedIn({ id: 'u2' });
  assert.equal(social.mode, 'off');
  await social.signedIn({ id: 'u1' });
  assert.equal(social.mode, 'real');
  settings.health.social.session = 'all';
  await social.leave();
  assert.equal(social.mode, 'off');
  assert.equal(settings.health.social.session, 'me', 'joining again starts private');
  assert.equal(kv.m.has(SOCIAL_KV), false);
});

test('the server’s words become the page’s; files go into one’s own folder', async () => {
  assert.equal(errorOf(Object.assign(new Error('soc:taken'), { status: 400 })).code, 'taken');
  assert.equal(errorOf({ code: 'offline' }).code, 'offline');
  assert.equal(errorOf({ status: 401 }).code, 'signed-out');
  assert.equal(errorOf(new Error('boom')).code, 'failed');
  // these five only a broken copy of the app could cause: "That did not work"
  const ours = ['audience', 'card', 'days', 'media', 'value'];
  for (const [, code] of read('supabase/social-1.sql').matchAll(/'soc:([a-z-]+)'/g)) {
    for (const D of [EN, FR, DE]) assert.equal(Boolean(D[`soc.err.${code}`]), !ours.includes(code), `soc.err.${code}`);
  }
  const { server, calls, asked } = bucket(['a.jpg']);
  const path = await server.putFile(new Blob(['x']), 'jpg');
  assert.match(path, /^p-1\/[0-9a-f-]{36}\.jpg$/, 'the folder is the person id, never the account id (4.12.1)');
  assert.deepEqual(calls[0], ['POST', `https://example.org/storage/v1/object/social/${path}`, 'Bearer tk']);
  calls.length = 0;
  await server.leave();
  assert.deepEqual(calls.map((c) => c[0]), ['POST', 'DELETE', 'POST'], 'the files first');
  assert.equal(asked.at(-1), '/rest/v1/rpc/soc_leave');
});

/** A made-up bucket behind the server's side: list by pages, delete, put; `fail` makes one kind of call fail. */
function bucket(names, { folder = 'p-1', fail = null, missing = false } = {}) {
  const files = new Set(names.map((n) => `${folder}/${n}`));
  const calls = [];
  const asked = [];
  const auth = { user: () => ({ id: 'u1' }), token: async () => 'tk',
    request: async (path) => {
      asked.push(path);
      if (path.endsWith('soc_folder')) { if (fail === 'folder') throw Object.assign(new Error('not there'), { status: 404 }); return folder; }
      return null;
    } };
  const ok = (json) => ({ ok: true, status: 200, json: async () => json, blob: async () => new Blob(['x']) });
  const server = createServer({ auth, config: { url: 'https://example.org/', key: 'k' }, fetch: async (url, o) => {
    calls.push([o.method, url, o.headers.Authorization]);
    if (fail === 'offline') throw new TypeError('Failed to fetch');
    const body = typeof o.body === 'string' ? JSON.parse(o.body) : null;
    if (url.endsWith('/object/list/social')) {
      if (missing) return { ok: false, status: 400, json: async () => ({ statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' }) };
      if (fail === 'list') return { ok: false, status: 500, json: async () => ({}) };
      return ok([...files].filter((f) => f.startsWith(`${body.prefix}/`)).sort().slice(body.offset, body.offset + body.limit).map((f) => ({ name: f.slice(body.prefix.length + 1) })));
    }
    if (o.method === 'DELETE') {
      if (fail === 'delete') return { ok: false, status: 500, json: async () => ({}) };
      for (const f of body.prefixes) files.delete(f);
      return ok([]);
    }
    files.add(url.split('/object/social/')[1]);
    return ok({});
  } });
  return { server, calls, asked, files };
}

test('4.12.1: deleting the account takes every picture and video first, page after page, and stops when it cannot', async () => {
  const many = Array.from({ length: 230 }, (_, i) => `${String(i).padStart(3, '0')}.jpg`);
  const all = bucket(many);
  await all.server.filesGo();
  assert.equal(all.files.size, 0);
  assert.deepEqual(all.calls.map((c) => c[0]).join(' '), 'POST DELETE POST DELETE POST DELETE POST', 'three pages, then an empty list');
  const none = bucket(['a.jpg'], { fail: 'folder' });
  await none.server.filesGo();
  assert.equal(none.calls.length, 0, 'no friends\' part on the server: no file can be there');
  await bucket(['a.jpg'], { missing: true }).server.filesGo();   // no bucket: social-2-files.sql never ran
  for (const fail of ['list', 'delete']) await assert.rejects(bucket(['a.jpg'], { fail }).server.filesGo(), { code: 'files' });
  await assert.rejects(bucket(['a.jpg'], { fail: 'offline' }).server.filesGo(), { code: 'offline' });
  for (const D of [EN, FR, DE]) assert.ok(D['soc.err.files'] && D['soc.err.held']);
  // the page's part: it says so and nothing more goes (js/ui/views/settings.js deleteAccount)
  assert.match(read('js/ui/views/settings.js'), /await ctx\.social\?\.beforeAccountGoes\(\);[^\n]*\n\s+await cloud\(\)\?\.auth\?\.deleteAccount\(\);/);
  assert.match(read('js/ui/views/settings.js'), /err\?\.code === 'files' \? t\('soc\.err\.files'\)/);
});

test('the server part of round 3 (soc_version 3) is offered by this app as it is', async () => {
  const at = (answer) => createServer({ auth: { user: () => null, token: async () => null, request: async () => null },
    config: { url: 'https://example.org/', key: 'k' }, fetch: async () => ({ ok: true, status: 200, json: async () => answer }) });
  for (const v of [1, 2, 3]) assert.equal(await at(v).there(), true, `soc_version ${v}`);
  assert.equal(await at(0).there(), false);
  assert.match(read('supabase/social-1.sql'), /returns integer\nlanguage sql immutable set search_path = '' as \$\$ select 3 \$\$;/);
});

test('round 4: every refusal of a join after the age answer is an answer, with the same words as the old errors', async () => {
  const refusals = read('supabase/social-1.sql').match(/begin   -- from here on a refusal is an answer[\s\S]*?\n  end;/)[0];
  const codes = [...new Set([...refusals.matchAll(/'soc:([a-z-]+)'/g)].map((m) => m[1])), 'taken', 'failed', 'long', 'link'];
  for (const code of codes) {
    assert.ok(EN[`soc.err.${code}`], `soc.err.${code}`);
    const server = createServer({ auth: { user: () => ({ id: 'u1' }), token: async () => 'tk', request: async () => ({ refused: code }) },
      config: { url: 'https://example.org/', key: 'k' }, fetch: async () => { throw new Error('no file here'); } });
    await assert.rejects(server.join('Robin', 'robin10', 'fox-1', '1990'), { code });
  }
});

test('4.12.1: a code that names nothing is "gone" (the server counts it), too young is an answer', async () => {
  const answers = { soc_code: null, soc_friend: 'gone', soc_group_join: null, soc_challenge_join: 'gone', soc_join: { refused: 'age' } };
  const server = createServer({ auth: { user: () => ({ id: 'u1' }), token: async () => 'tk', request: async (path) => answers[path.split('/').at(-1)] },
    config: { url: 'https://example.org/', key: 'k' }, fetch: async () => { throw new Error('no file here'); } });
  for (const call of [() => server.code('x'.repeat(20)), () => server.friend('p-2', 'ask', 'x'.repeat(20)), () => server.groupJoin('x'.repeat(20)),
    () => server.challengeJoin('c-1', 'x'.repeat(20))]) await assert.rejects(call(), { code: 'gone' });
  await assert.rejects(server.join('Robin', 'robin10', 'fox-1', '2015'), { code: 'age' });
  answers.soc_challenge_join = 'in';
  assert.equal(await server.challengeJoin('c-1'), 'in');
});

test('4.12.1: a card this app cannot read is drawn plain, and one odd share never empties a page', () => {
  const ctx = { settings: DEFAULT_SETTINGS };
  for (const s of [{ kind: 'achievement', card: {} }, { kind: 'newer', card: { x: 1 } }, { kind: 'session', card: null }, {}]) {
    const w = cardWords(s, ctx);
    assert.equal(typeof w.title, 'string', JSON.stringify(s));
    assert.ok(Array.isArray(w.nums));
  }
  assert.equal(cardWords({ kind: 'challenge', card: { n: 'Ten days' } }, ctx).title, 'Ten days');
  assert.equal(safely(() => { throw new Error('odd'); }), null);
  assert.equal(safely(() => 7), 7);
  assert.match(read('js/ui/views/friends.js'), /list\.map\(\(s\) => safely\(\(\) => shareView\(/);
  assert.match(read('js/ui/social-parts.js'), /s\.comments > 99 \? '99\+'/);
});

test('an invitation by link or QR code holds a code and a name only', async () => {
  const env = socialEnvelope({ what: 'p', code: 'a1b2c3d4e5f6a7b8c9d0', name: 'Robin' }, { appVersion: '4.12.0', lang: 'en' });
  assert.deepEqual(env.d, { t: 'p', k: 'a1b2c3d4e5f6a7b8c9d0', n: 'Robin' });
  assert.deepEqual(readEnvelope(env).invite, { what: 'p', code: 'a1b2c3d4e5f6a7b8c9d0', name: 'Robin' });
  assert.throws(() => socialEnvelope({ what: 'p', code: 'demo-me-0000', name: 'Robin' }), 'the demo’s code goes nowhere');
  // the link a QR code holds leads back to the same invitation, and fits a code that a phone reads
  const link = await inviteLink({ version: '4.12.0', settings: {} }, 'g', 'a1b2c3d4e5f6a7b8c9d0', 'Sunday team');
  const z = /#\/add\?z=([\w-]+)&v=1$/.exec(link)?.[1];
  assert.ok(z, link);
  assert.deepEqual(readEnvelope(await decodeShare(z)).invite, { what: 'g', code: 'a1b2c3d4e5f6a7b8c9d0', name: 'Sunday team' });
  assert.ok(link.length < 300);
});

// ---- places, texts, numbers --------------------------------------------------------------------------------------------------------

test('the places have the ids the plans give a level', () => {
  for (const id of ['friends', 'feed', 'cheers', 'groups', 'public-challenges', 'social-media']) assert.ok(FEATURES.some((f) => f.id === id), id);
  const page = read('js/ui/views/friends.js') + read('js/ui/social-sheets.js') + read('js/ui/social-parts.js');
  for (const id of ['friends.cheers', 'friends.groups.create', 'friends.challenges', 'friends.challenges.create', 'friends.pictures', 'friends.videos']) {
    assert.ok(page.includes(`'${id}'`), id);
  }
});

test('styles and code: the strips from --safe-*, no picture or script from elsewhere', () => {
  const css = read('css/social.css');
  assert.doesNotMatch(css, /env\(|https?:/);
  for (const f of ['js/social/index.js', 'js/social/demo.js', 'js/social/server.js', 'js/social/media.js', 'js/ui/social-cheer.js', 'js/ui/social-parts.js', 'js/ui/social-sheets.js', 'js/ui/social-share.js', 'js/ui/views/friends.js']) {
    const code = read(f);
    assert.doesNotMatch(code, /innerHTML|https:\/\//, f);
    assert.ok(read('sw.js').includes(`'./${f}'`), `${f} works offline`);
  }
  assert.ok(read('sw.js').includes("'./css/social.css'"));
});

const block = (lang) => /\/\/ ---- 4\.12\.0 friends[\s\S]*?\/\/ ---- end 4\.12\.0 friends/.exec(read(`js/i18n/${lang}.js`))[0];
test('UX §9.77 has every text word for word', () => {
  const keys = [...block('en').matchAll(/^ {2}'([^']+)':/gm)].map((m) => m[1]);
  assert.ok(keys.length > 150);
  const ux = read('docs/UX_SPEC.md');
  for (const k of keys) {
    const row = `| \`${k}\` | ${[EN, FR, DE].map((D) => D[k]).join(' | ')} |`;
    assert.ok(ux.includes(`\n${row}\n`), row);
  }
});

test('4.12.1, the newest release: its lines, and the numbers; the Android app stays 1.7.0', () => {
  assert.deepEqual(RELEASES[0], { v: '4.12.1', day: '2026-12-15', lines: 2 });
  assert.deepEqual(RELEASES[1], { v: '4.12.0', day: '2026-12-15', lines: 3 });
  assert.match(read('js/app.js'), /APP_VERSION = '4\.12\.1'/);
  assert.match(read('sw.js'), /const VERSION = '4\.12\.1'/);
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 9\n\s+versionName = "1\.7\.0"/);
  for (const D of [EN, FR, DE]) {
    for (const i of [1, 2, 3]) assert.ok(D[`rel.r4120.${i}`], `rel.r4120.${i}`);
    for (const i of [1, 2]) assert.ok(D[`rel.r4121.${i}`], `rel.r4121.${i}`);
    assert.equal(D['rel.r4121.3'], undefined);
  }
});
