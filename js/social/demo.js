// Friends, the demo side (4.12.0, ARCHITECTURE §10 D76): made-up people who live on this device only (kv 'socialDemo'), so
// everything can be tried before there is a server, an account or a friend. It answers the same calls as the server side
// (js/social/server.js) with the same rules (js/core/social.js), and its people react: they clap, comment and cheer a few
// seconds later — but only for what they can see. Nothing here ever leaves the device or reaches the real side.

import { SOCIAL_DEFAULTS, SOCIAL_LIMITS, HANDLE_RE, audiencesFor, cardOk, checkText, seesShare } from '../core/social.js';
import { addDays } from '../core/friend-challenge.js';
import { dayKeyOf } from '../core/activity.js';
import { SocialError } from './error.js';

export const DEMO_KV = 'socialDemo';
export const DEMO_FILES_KV = 'socialDemoFiles';
const ME = 'me';
const MIN = 60_000;
const HOUR = 60 * MIN;

const fail = (code) => { throw new SocialError(code); };

/** A small drawn picture for a made-up share: hills and a sun, no photo of anybody. */
const PICTURE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400">'
  + '<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF8A5B"/><stop offset="1" stop-color="#FFD9A0"/></linearGradient></defs>'
  + '<path fill="url(#s)" d="M0 0h640v400H0z"/><circle cx="455" cy="150" r="46" fill="#FFF3D6"/>'
  + '<path fill="#8C5BB5" d="M0 260 130 150l110 90 120-130 150 140 130-80v230H0z"/><path fill="#4B3A78" d="M0 320q160-70 320 0t320-20v100H0z"/>'
  + '<path fill="none" stroke="#FFD9A0" stroke-width="7" stroke-linecap="round" stroke-dasharray="2 20" d="M60 392q120-60 240-34t250-70"/></svg>')}`;

/** A made-up loop for Karim's run (0–1000, as routeDrawing gives it). */
const LOOP = [140, 720, 190, 600, 260, 520, 330, 470, 390, 380, 420, 270, 500, 190, 610, 170, 710, 210, 790, 290, 830, 400, 800, 510,
  730, 590, 640, 630, 560, 690, 470, 760, 360, 800, 250, 800, 170, 770];

/** The first state: six people, two friends, somebody to follow, two who ask, a group, three challenges. */
export function demoState(now, { name, face = 'fox-1', minor = false, born = null }) {
  const today = dayKeyOf(now);
  const person = (id, nm, fc, more = {}) => ({ id, handle: `${id}_demo`, name: nm, face: fc, follow: 'ask', findable: false, minor: false, live: false, ...more });
  const post = (id, author, kind, card, audience, ago, more = {}) => ({ id, author, kind, card, text: null, audience, people: [], groups: [],
    media: null, mediaType: null, ref: null, happened: now - ago, at: now - ago, reactions: {}, comments: [], ...more });
  return {
    v: 1, start: now, seq: 1, todo: [], cheers: [], reported: [],
    prefs: { ...SOCIAL_DEFAULTS },
    me: { ...person(ME, name, face), handle: 'me_demo', minor, born, live: true, code: 'demo-me-0000' },
    people: [person('mira', 'Mira', 'panda-2'), person('jonas', 'Jonas', 'lion-3', { live: true }), person('lena', 'Lena', 'rabbit-5'),
      person('karim', 'Karim', 'penguin-4', { follow: 'all', findable: true }), person('zoe', 'Zoé', 'unicorn-6', { findable: true }),
      person('otto', 'Otto', 'turtle-7')],
    friends: [['mira', ME, true, 'mira'], ['jonas', ME, true, ME], ['lena', ME, false, 'lena']],
    follows: minor ? [] : [[ME, 'karim', true], ['otto', ME, false]],
    blocks: [],
    groups: [{ id: 'g1', owner: 'mira', name: { k: 'soc.demo.group' }, icon: 'sun', code: 'demo-group-1', people: ['mira', 'jonas', ME] }],
    posts: [
      post('p1', 'mira', 'session', { t: 'run', sec: 1840, m: 5200 }, 'friends', 42 * MIN, { text: { k: 'soc.demo.p1' }, media: 'demo:hills',
        mediaType: 'image', reactions: { jonas: 'clap' }, comments: [{ id: 'c1', who: 'jonas', text: { k: 'soc.demo.c1' }, at: now - 30 * MIN }] }),
      post('p2', 'jonas', 'achievement', { badge: 'streak.7' }, 'friends', 5 * HOUR, { reactions: { mira: 'fire' } }),
      post('p3', 'karim', 'session', { t: 'ride', sec: 5520, m: 38400, pts: LOOP }, 'followers', 20 * HOUR, { reactions: { zoe: 'wow', otto: 'clap' } }),
      post('p4', 'zoe', 'goal', { goal: 'week', pct: 100, done: true }, 'all', 26 * HOUR, { text: { k: 'soc.demo.p4' }, reactions: { karim: 'party' } }),
      post('p5', 'jonas', 'session', { t: 'strength', sec: 1500, sets: 14 }, 'chosen', 30 * HOUR, { groups: ['g1'] }),
    ],
    challenges: [
      { id: 'x1', owner: 'mira', name: { k: 'soc.demo.x1' }, metric: 'min', goal: 150, first: addDays(today, -3), last: addDays(today, 3), reach: 'private',
        group: null, code: 'demo-chal-01', people: [['mira', 96, true], ['jonas', 74, true], [ME, 0, false]] },
      { id: 'x2', owner: 'jonas', name: { k: 'soc.demo.x2' }, metric: 'days', goal: null, first: addDays(today, -5), last: addDays(today, 8), reach: 'group',
        group: 'g1', code: 'demo-chal-02', people: [['jonas', 5, true], ['mira', 4, true], [ME, 0, true]] },
      ...(minor ? [] : [{ id: 'x3', owner: 'karim', name: { k: 'soc.demo.x3' }, metric: 'km', goal: 1000, first: addDays(today, -10), last: addDays(today, 20),
        reach: 'public', group: null, code: 'demo-chal-03', people: [['karim', 212.4, true], ['zoe', 148.2, true], ['otto', 36.5, true]] }]),
    ],
  };
}

/**
 * The demo's side.
 * @param {{ kv: { get: Function, set: Function, delete: Function }, t: Function, now?: () => number }} opts
 */
export function createDemo({ kv, t, now = Date.now }) {
  let d = null;
  let files = new Map();
  const urls = new Map();

  const save = () => kv.set(DEMO_KV, d).catch((err) => console.warn('[social] demo not stored', err));
  const id = (p) => `${p}${now().toString(36)}${d.seq++}`;
  const words = (v) => (v && typeof v === 'object' && v.k ? t(v.k) : v);
  const person = (p) => (p === ME ? d.me : d.people.find((x) => x.id === p)) ?? null;
  const rel = {
    joined: (p) => Boolean(person(p)),
    minor: (p) => person(p)?.minor === true,
    friends: (a, b) => d.friends.some(([x, y, yes]) => yes && ((x === a && y === b) || (x === b && y === a))),
    follows: (a, b) => d.follows.some(([x, y, yes]) => yes && x === a && y === b),
    blocked: (a, b) => d.blocks.some(([x, y]) => (x === a && y === b) || (x === b && y === a)),
    inGroup: (p, g) => d.groups.some((x) => x.id === g && x.people.includes(p)),
    reported: (p, what, x) => p === ME && d.reported.some(([w, y]) => w === what && y === x),
  };
  const who = (p) => {
    const x = person(p);
    if (!x || rel.blocked(ME, p) || (p !== ME && !rel.friends(ME, p) && d.me.minor)) return { id: null };
    return { id: x.id, handle: x.handle, name: x.name, face: x.face };
  };
  const sees = (p, post) => seesShare(p, post, rel);
  const get = (list, x) => list.find((i) => i.id === x) ?? fail('gone');
  const text = (v, max) => {
    const { text: s, error } = checkText(v, max);
    return error === 'empty' ? null : error ? fail(error) : s;
  };
  const later = (sec, what) => d.todo.push({ at: now() + sec * 1000, ...what });

  /** What the made-up people do by themselves, a little later. */
  const DO = {
    react({ post, who: w, kind }) {
      const s = d.posts.find((x) => x.id === post);
      if (s && sees(w, s)) s.reactions[w] = kind;
    },
    comment({ post, who: w, k }) {
      const s = d.posts.find((x) => x.id === post);
      if (s && sees(w, s)) s.comments.push({ id: id('c'), who: w, text: { k }, at: now() });
    },
    friend({ who: w }) {
      const f = d.friends.find(([x, y]) => [x, y].includes(w) && [x, y].includes(ME));
      if (f) f[2] = true;
    },
    follow({ who: w }) {
      const f = d.follows.find(([x, y]) => x === ME && y === w);
      if (f) f[2] = true;
    },
    cheer({ who: w, kind }) {
      if (d.live && rel.friends(w, ME)) d.cheers.push({ id: d.seq++, who: w, kind, at: now() });
    },
  };
  function tick() {
    const due = d.todo.filter((x) => x.at <= now());
    if (!due.length) return;
    d.todo = d.todo.filter((x) => x.at > now());
    for (const x of due.sort((a, b) => a.at - b.at)) DO[x.do]?.(x);
    save();
  }

  const postOut = (s) => ({
    id: s.id, who: who(s.author), mine: s.author === ME, kind: s.kind, card: s.card, text: words(s.text), audience: s.audience,
    media: s.media, mediaType: s.mediaType, ref: s.ref, happened: s.happened, at: s.at, people: s.people, groups: s.groups,
    reactions: Object.entries(s.reactions).filter(([p]) => !rel.blocked(ME, p)).reduce((m, [, k]) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {}),
    my: s.reactions[ME] ?? null, comments: s.comments.filter((c) => !rel.blocked(ME, c.who) && !rel.reported(ME, 'comment', c.id)).length,
  });
  const challengeOut = (c) => {
    const rows = c.people.filter(([, , yes]) => yes).map(([p, v]) => ({ who: who(p), v, me: p === ME }));
    const mine = c.people.find(([p]) => p === ME);
    const n = rows.length + (c.reach === 'public' ? 37 : 0);
    return { id: c.id, name: words(c.name), metric: c.metric, goal: c.goal, first: c.first, last: c.last, reach: c.reach, group: c.group,
      mine: c.owner === ME, owner: who(c.owner), code: mine?.[2] ? c.code : null, state: !mine ? 'out' : mine[2] ? 'in' : 'asked', n,
      sum: rows.reduce((s, r) => s + r.v, 0) + (c.reach === 'public' ? 612 : 0), rows: rows.sort((a, b) => b.v - a.v) };
  };
  const setAudience = (s, { audience, people = [], groups = [] }) => {
    if (!audiencesFor(d.me.minor).includes(audience)) fail(d.me.minor ? 'minor' : 'audience');
    const chosen = audience === 'chosen';
    const p = chosen ? people.filter((x) => rel.friends(ME, x)) : [];
    const g = chosen ? groups.filter((x) => rel.inGroup(ME, x)) : [];
    if (chosen && !p.length && !g.length) fail('nobody');
    Object.assign(s, { audience, people: p, groups: g });
  };
  /** Friends answer to a share they can see — the point of trying an audience. */
  const answers = (s) => {
    const seers = ['mira', 'jonas', 'karim', 'zoe', 'otto'].filter((p) => sees(p, s) && !(p in s.reactions));
    seers.slice(0, 4).forEach((p, i) => later(4 + i * 5, { do: 'react', post: s.id, who: p, kind: ['clap', 'strong', 'fire', 'party'][i] }));
    if (seers.length && !s.comments.length) later(11, { do: 'comment', post: s.id, who: seers[0], k: 'soc.demo.c2' });
  };

  const api = {
    demo: true,
    /** Whether a demo runs on this device (read once at the start). */
    async load() {
      d = await kv.get(DEMO_KV, null).catch(() => null);
      if (d?.v !== 1) d = null;
      if (d) files = new Map(Object.entries((await kv.get(DEMO_FILES_KV, null).catch(() => null)) ?? {}));
      return d !== null;
    },
    async start(me) { d = demoState(now(), me); files = new Map(); await save(); },
    async end() {
      d = null;
      files = new Map();
      for (const u of urls.values()) URL.revokeObjectURL(u);
      urls.clear();
      await Promise.all([kv.delete(DEMO_KV), kv.delete(DEMO_FILES_KV)]);
    },
    prefs: () => d.prefs,
    async setPrefs(patch) { Object.assign(d.prefs, patch); await save(); },

    async me() {
      tick();
      const asks = d.friends.filter(([x, y, yes, by]) => !yes && by !== ME && [x, y].includes(ME)).length
        + d.follows.filter(([, y, yes]) => y === ME && !yes).length + d.challenges.filter((c) => c.people.some(([p, , yes]) => p === ME && !yes)).length;
      return { ...d.me, findable: d.me.findable, asks };
    },
    async set(p) {
      const next = {};
      if ('name' in p) next.name = text(p.name, SOCIAL_LIMITS.name) ?? d.me.name;
      if ('handle' in p) next.handle = HANDLE_RE.test(p.handle) ? p.handle : fail('handle');
      for (const k of ['face', 'follow', 'findable', 'live']) if (k in p) next[k] = p[k];
      if (p.follow === 'no') d.follows = d.follows.filter(([, y, yes]) => y !== ME || yes);
      if (p.newCode) next.code = `demo-me-${d.seq++}`;
      Object.assign(d.me, next);
      await save();
      return api.me();
    },
    async leave() { await api.end(); },

    async find(q) {
      const s = String(q ?? '').trim().toLowerCase();
      if (s.length < 3 || d.me.minor) return [];
      return d.people.filter((p) => p.findable && !rel.blocked(ME, p.id) && (p.name.toLowerCase().startsWith(s)
        || p.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().startsWith(s) || p.handle.startsWith(s))).map((p) => who(p.id));
    },
    async code(code) {
      const g = d.groups.find((x) => x.code === code);
      if (g) return { t: 'group', id: g.id, name: words(g.name), icon: g.icon, n: g.people.length, in: g.people.includes(ME) };
      const c = d.challenges.find((x) => x.code === code);
      if (c) return { t: 'challenge', id: c.id, name: words(c.name), reach: c.reach };
      return code === d.me.code ? { t: 'person', who: who(ME) } : fail('gone');
    },
    async friend(p, what) {
      const i = d.friends.findIndex(([x, y]) => [x, y].includes(p) && [x, y].includes(ME));
      if (what === 'no') {
        if (i >= 0) d.friends.splice(i, 1);
        for (const s of d.posts) if (s.author === ME) s.people = s.people.filter((x) => x !== p);
        await save();
        return 'none';
      }
      if (i >= 0) {
        if (d.friends[i][3] !== ME) d.friends[i][2] = true;
        await save();
        return d.friends[i][2] ? 'friends' : 'asked';
      }
      d.friends.push([p, ME, false, ME]);
      later(6, { do: 'friend', who: p });
      await save();
      return 'asked';
    },
    async follow(p, what) {
      if (what === 'no') d.follows = d.follows.filter(([x, y]) => !(x === ME && y === p));
      else if (what === 'drop') d.follows = d.follows.filter(([x, y]) => !(x === p && y === ME));
      else if (what === 'yes') for (const f of d.follows) { if (f[0] === p && f[1] === ME) f[2] = true; }
      else {
        const open = person(p)?.follow;
        if (d.me.minor || !open) fail('gone');
        if (open === 'no') fail('no-followers');
        if (!d.follows.some(([x, y]) => x === ME && y === p)) d.follows.push([ME, p, open === 'all']);
        if (open === 'ask') later(6, { do: 'follow', who: p });
      }
      await save();
      const f = d.follows.find(([x, y]) => x === ME && y === p);
      return what === 'ask' ? (f[2] ? 'following' : 'asked') : 'none';
    },
    async circle() {
      tick();
      const other = ([x, y]) => (x === ME ? y : x);
      const byName = (a, b) => a.name.localeCompare(b.name);
      return {
        friends: d.friends.filter((f) => f[2]).map((f) => who(other(f))).sort(byName),
        asks: d.friends.filter((f) => !f[2] && f[3] !== ME).map((f) => who(other(f))),
        asked: d.friends.filter((f) => !f[2] && f[3] === ME).map((f) => who(other(f))),
        followers: d.follows.filter(([, y, yes]) => y === ME && yes).map(([x]) => who(x)).sort(byName),
        followAsks: d.follows.filter(([, y, yes]) => y === ME && !yes).map(([x]) => who(x)),
        following: d.follows.filter(([x]) => x === ME).map(([, y, yes]) => ({ ...who(y), wait: !yes })).sort(byName),
        blocked: d.blocks.filter(([x]) => x === ME).map(([, y]) => { const p = person(y); return { id: p.id, handle: p.handle, name: p.name, face: p.face }; }),
      };
    },
    async block(p, on) {
      if (!on) d.blocks = d.blocks.filter(([x, y]) => !(x === ME && y === p));
      else {
        d.blocks.push([ME, p]);
        const both = (x, y) => [x, y].includes(p) && [x, y].includes(ME);
        d.friends = d.friends.filter(([x, y]) => !both(x, y));
        d.follows = d.follows.filter(([x, y]) => !both(x, y));
        for (const g of d.groups) if (g.owner === ME) g.people = g.people.filter((x) => x !== p);
      }
      await save();
    },
    async report(what, x) {
      d.reported.push([what, x]);
      if (what === 'group') d.groups = d.groups.filter((g) => g.id !== x);
      if (what === 'challenge') d.challenges = d.challenges.filter((c) => c.id !== x);
      await save();
    },

    async groups() {
      tick();
      return d.groups.filter((g) => g.people.includes(ME)).map((g) => ({ id: g.id, name: words(g.name), icon: g.icon, mine: g.owner === ME,
        code: g.code, people: g.people.map(who) }));
    },
    async groupMake(name, icon) {
      const n = text(name, SOCIAL_LIMITS.group) ?? fail('name');
      const g = { id: id('g'), owner: ME, name: n, icon, code: `demo-g${d.seq}${now() % 1000}x`, people: [ME] };
      d.groups.push(g);
      await save();
      return g.id;
    },
    async groupJoin(code) {
      const g = d.groups.find((x) => x.code === code) ?? fail('gone');
      if (!g.people.includes(ME)) g.people.push(ME);
      await save();
      return g.id;
    },
    async groupLeave(x, p = null) {
      const g = get(d.groups, x);
      if (p && p !== ME) g.people = g.people.filter((y) => y !== p);
      else if (g.owner === ME) d.groups = d.groups.filter((y) => y !== g);
      else g.people = g.people.filter((y) => y !== ME);
      await save();
    },

    async share(p) {
      if (!cardOk(p.kind, p.card)) fail('card');
      let s = p.ref ? d.posts.find((x) => x.author === ME && x.ref === p.ref) : null;
      const fresh = s ?? { id: id('p'), author: ME, reactions: {}, comments: [], at: now() };
      Object.assign(fresh, { kind: p.kind, card: p.card, text: text(p.text, SOCIAL_LIMITS.text), media: p.media ?? null,
        mediaType: p.mediaType ?? null, ref: p.ref ?? null, happened: p.happened ?? now() });
      setAudience(fresh, p);
      if (!s) d.posts.push(s = fresh);
      answers(s);
      await save();
      return s.id;
    },
    async shareSet(x, p) {
      const s = get(d.posts, x);
      if ('text' in p) s.text = text(p.text, SOCIAL_LIMITS.text);
      if ('audience' in p) { setAudience(s, p); answers(s); }
      await save();
    },
    async shareDrop(x) {
      const s = get(d.posts, x);
      d.posts = d.posts.filter((y) => y !== s);
      if (s.media) await api.dropFile(s.media);
      await save();
    },
    async feed({ before = null, from = 'people', who: w = null, group = null } = {}) {
      tick();
      const early = before ? Date.parse(before) || before : Infinity;
      return d.posts.filter((s) => s.at < early && sees(ME, s) && (w ? s.author === w : group ? s.groups.includes(group)
        : from === 'all' ? s.audience === 'all' : s.author === ME || rel.friends(ME, s.author) || rel.follows(ME, s.author)
          || s.groups.some((g) => rel.inGroup(ME, g))))
        .sort((a, b) => b.at - a.at).slice(0, 20).map(postOut);
    },
    async post(x) {
      tick();
      const s = d.posts.find((y) => y.id === x);
      return s && sees(ME, s) ? postOut(s) : null;
    },
    async react(x, kind) {
      const s = get(d.posts, x);
      if (kind) s.reactions[ME] = kind;
      else delete s.reactions[ME];
      await save();
    },
    async comments(x) {
      tick();
      const s = get(d.posts, x);
      return s.comments.filter((c) => !rel.blocked(ME, c.who) && !rel.reported(ME, 'comment', c.id)).map((c) => ({ id: c.id, who: who(c.who), text: words(c.text), at: c.at,
        mine: c.who === ME, drop: c.who === ME || s.author === ME }));
    },
    async comment(x, v) {
      const s = get(d.posts, x);
      s.comments.push({ id: id('c'), who: ME, text: text(v, SOCIAL_LIMITS.text) ?? fail('empty'), at: now() });
      if (s.author !== ME && s.comments.filter((c) => c.who === s.author).length < 2) later(8, { do: 'comment', post: s.id, who: s.author, k: 'soc.demo.c3' });
      await save();
    },
    async commentDrop(x) {
      for (const s of d.posts) s.comments = s.comments.filter((c) => c.id !== x);
      await save();
    },

    /** A workout runs: the made-up friends cheer after 20 s, 50 s and 100 s, then every two minutes. */
    async liveSet(what) {
      if (!what || !d.me.live) d.live = null;
      else if (!d.live) {
        d.live = { since: now() };
        d.todo = d.todo.filter((x) => x.do !== 'cheer');
        [[20, 'mira', 'go'], [50, 'jonas', 'strong'], [100, 'mira', 'fire']].forEach(([s, w, kind]) => later(s, { do: 'cheer', who: w, kind }));
        for (let i = 0; i < 20; i++) later(220 + i * 120, { do: 'cheer', who: i % 2 ? 'mira' : 'jonas', kind: ['heart', 'wow', 'almost', 'strong'][i % 4] });
      }
      await save();
    },
    async liveNow() {
      return rel.friends(ME, 'jonas') ? [{ who: who('jonas'), what: 'bike', min: 12 + (Math.floor((now() - d.start) / MIN) % 40) }] : [];
    },
    async cheer() { /* Jonas is glad */ },
    async cheers(after = 0) {
      tick();
      return d.cheers.filter((c) => c.id > after && c.at > now() - HOUR).map((c) => ({ ...c, who: who(c.who) }));
    },

    async challenges() {
      tick();
      const yesterday = dayKeyOf(now() - 14 * 24 * HOUR);
      return d.challenges.filter((c) => c.last >= yesterday && (c.people.some(([p]) => p === ME) || c.reach === 'public' || rel.inGroup(ME, c.group)))
        .map(challengeOut).sort((a, b) => (a.state === 'out') - (b.state === 'out') || (a.last < b.last ? -1 : 1));
    },
    async challenge(x) {
      const c = d.challenges.find((y) => y.id === x);
      return c ? challengeOut(c) : null;
    },
    async challengeMake(p) {
      const name = text(p.name, SOCIAL_LIMITS.challenge) ?? fail('name');
      if (p.reach === 'public' && d.me.minor) fail('minor');
      const c = { id: id('x'), owner: ME, name, metric: p.metric, goal: p.goal ?? null, first: p.first, last: addDays(p.first, p.days - 1), reach: p.reach,
        group: p.reach === 'group' ? p.group : null, code: `demo-x${d.seq}${now() % 1000}x`, people: [[ME, 0, true]] };
      const some = p.reach === 'group' ? d.groups.find((g) => g.id === p.group)?.people.filter((x) => x !== ME) ?? []
        : p.reach === 'public' ? ['karim', 'zoe'] : (p.people ?? []).filter((x) => rel.friends(ME, x));
      some.forEach((x, i) => c.people.push([x, [8, 3, 12][i % 3] / (p.metric === 'days' ? 4 : 1) | 0, true]));
      d.challenges.push(c);
      await save();
      return c.id;
    },
    async challengeJoin(x) {
      const c = get(d.challenges, x);
      const mine = c.people.find(([p]) => p === ME);
      if (mine) mine[2] = true;
      else c.people.push([ME, 0, true]);
      await save();
    },
    async challengeLeave(x) {
      const c = get(d.challenges, x);
      if (c.owner === ME || (c.reach === 'private')) d.challenges = d.challenges.filter((y) => y !== c);
      else c.people = c.people.filter(([p]) => p !== ME);
      await save();
    },
    async challengeValue(x, v) {
      const mine = get(d.challenges, x).people.find(([p]) => p === ME);
      if (mine && mine[1] !== v) { mine[1] = v; await save(); }
    },

    async putFile(blob, ext) {
      const path = `me/${id('f')}.${ext}`;
      files.set(path, blob);
      await kv.set(DEMO_FILES_KV, Object.fromEntries(files));
      return path;
    },
    async dropFile(path) {
      files.delete(path);
      await kv.set(DEMO_FILES_KV, Object.fromEntries(files)).catch(() => {});
    },
    async fileUrl(path) {
      if (path === 'demo:hills') return PICTURE;
      if (!urls.has(path) && files.has(path)) urls.set(path, URL.createObjectURL(files.get(path)));
      return urls.get(path) ?? null;
    },
  };
  return api;
}
