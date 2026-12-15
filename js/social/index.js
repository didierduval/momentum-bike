// ctx.social (4.12.0, ARCHITECTURE §10 D76): the friends' page, its shares, cheers and challenges behind one interface with
// two sides — the demo on this device (js/social/demo.js) and the server (js/social/server.js). `mode` says which answers:
//   'off'   nobody did anything yet: nothing is asked, sent or shown anywhere else in the app;
//   'demo'  made-up friends on this device;
//   'real'  the rider signed in, the server has its tables, and they joined with a name.
// The demo's choices (audiences, name, face) are the demo's own, so ending it leaves nothing behind.

import { kindOfRecord, sessionCard, validateSocial, SHARED_KINDS, ageGate, bornOf } from '../core/social.js';
import { isDemo } from '../core/activity.js';
import { createDemo } from './demo.js';
import { createServer } from './server.js';
import { SocialError } from './error.js';

export { SocialError };
/** This device's notes on the real side: { v, user, me, refs: { [ref]: { id, audience } }, cheer: last cheer read }. */
export const SOCIAL_KV = 'social';

/**
 * The project the friends' page talks to: the live one for everybody. A copy of the app on a developer's own computer asks
 * nobody, unless the address names a stand-in there (?cloud=http://localhost:<port>, tools/social-server.mjs), so trying
 * things out never reaches the live server.
 * @param {{ url: string, key: string }} live @param {{ dev: boolean, search: string }} page
 */
export function socialCloud(live, { dev, search }) {
  if (!dev) return live;
  const at = new URLSearchParams(search ?? '').get('cloud') ?? '';
  return /^http:\/\/localhost:\d{2,5}$/.test(at) ? { ...live, url: at, key: 'stand-in' } : { ...live, url: '' };
}

/**
 * @param {{ kv: object, auth: object, config: object, events: { emit: Function }, t: Function, now?: () => number,
 *   getSettings: () => object, saveSettings: (patch: object) => Promise<any>, fetch?: typeof fetch }} deps
 */
export function createSocial({ kv, auth, config, events, t, now = Date.now, getSettings, saveSettings, fetch: doFetch }) {
  const demo = createDemo({ kv, t, now });
  const real = createServer({ auth, config, ...(doFetch ? { fetch: doFetch } : {}) });
  let mode = 'off';
  let me = null;
  let there = null;      // the server's answer, once asked
  let note = null;       // kv 'social'
  let seen = { at: 0, live: [], last: null };   // glance()

  const changed = (what = 'all') => {
    if (what === 'all') seen = { at: 0, live: [], last: null };
    events.emit('social', { what, mode });
  };
  const keep = () => kv.set(SOCIAL_KV, note).catch((err) => console.warn('[social] not stored', err));
  const side = () => (mode === 'demo' ? demo : mode === 'real' ? real : null);

  const api = {
    get mode() { return mode; },
    get me() { return me; },
    /** Whether somebody of this age takes part at all. 'unknown': no date of birth yet — asked when joining. */
    age: () => ageGate(bornOf(getSettings()?.profile), now()),
    /** Whether the app shows the friends' page: not under 16. */
    get shown() { return api.age() !== 'no'; },

    /** At the start of the app: what this device knows; no network. */
    async load() {
      note = await kv.get(SOCIAL_KV, null).catch(() => null);
      if (note?.v !== 1) note = null;
      if (await demo.load()) {
        mode = 'demo';
        me = await demo.me();
      } else if (note?.me && note.user === auth?.user()?.id) {
        mode = 'real';
        me = note.me;
      }
      if (!api.shown) mode = 'off';
    },

    /**
     * What the page can offer somebody who is not in yet: the server asked once. @param {boolean} [again]
     * @returns {Promise<'soon'|'signin'|'join'|'in'>}
     */
    async door(again = false) {
      if (mode === 'demo' || mode === 'real') return 'in';
      if (there === null || again) there = (await real.there()) || null;
      if (!there) return 'soon';
      if (!auth.user()) return 'signin';
      me = await real.me();
      if (!me) return 'join';
      await enter();
      return 'in';
    },

    /** Whether the server has the friends' tables; asked without an account. */
    there: () => real.there(),

    /** Try it with made-up friends: one tap, no account. */
    async startDemo() {
      const p = getSettings()?.profile ?? {};
      await demo.start({ name: p.name || t('soc.me'), minor: api.age() === 'teen', born: bornOf(p) });
      mode = 'demo';
      me = await demo.me();
      changed();
    },
    async endDemo() {
      await demo.end();
      mode = 'off';
      me = null;
      await api.load();
      changed();
    },

    /** Join for real. @param {{ name: string, handle: string, face: string, born: string }} who */
    async join({ name, handle, face, born }) {
      me = await real.join(name, handle, face, born);
      await enter();
      changed();
    },
    /** Leave for good: every share, comment, friendship and file of mine goes, here or on the server. */
    async leave() {
      if (mode === 'demo') return api.endDemo();
      await real.leave();
      note = null;
      await kv.delete(SOCIAL_KV);
      if (SHARED_KINDS.some((k) => prefsOf()[k] !== 'me')) await saveSettings({ health: { social: { session: 'me', achievement: 'me', goal: 'me' } } });
      mode = 'off';
      me = null;
      changed();
      return undefined;
    },
    /**
     * Before the account goes (Settings › Account): every picture and video first, whatever this device shows, since
     * Supabase deletes no account that still has files. A failure throws: the account stays whole, the page says why.
     */
    async beforeAccountGoes() {
      await real.filesGo();
      if (mode !== 'real') return;
      note = null;
      await kv.delete(SOCIAL_KV).catch(() => {});
      mode = 'off';
      me = null;
      changed();
    },
    /** Another account, or none: forget what this device knew of the last one. */
    async signedIn(user) {
      if (mode === 'demo' || !note) return;
      const back = Boolean(user) && note.user === user.id && Boolean(note.me) && api.shown;
      if ((mode === 'real') === back) return;
      mode = back ? 'real' : 'off';
      me = back ? note.me : null;
      changed();
    },

    /** What I share by itself, per kind, and whether cheers show. The demo has its own. */
    prefs: () => (mode === 'demo' ? validateSocial(demo.prefs()) : prefsOf()),
    async setPrefs(patch) {
      if (mode === 'demo') await demo.setPrefs(patch);
      else await saveSettings({ health: { social: patch } });
      changed('prefs');
    },

    /** What others see of me: name, handle, face, who may follow, whether I am found, whether friends see me train. */
    async setMe(patch) {
      me = await side().set(patch);
      if (mode === 'real') { note.me = me; keep(); }
      changed('me');
      return me;
    },
    /** Ask again how many wait for an answer. */
    async refresh() {
      if (mode === 'off') return null;
      const next = await side().me();
      if (mode === 'real') {
        if (!next) {   // left on another device
          mode = 'off'; me = null; note = null;
          kv.delete(SOCIAL_KV).catch(() => {});
          changed();
          return null;
        }
        note.me = next;
        keep();
      }
      const other = next.asks !== me?.asks;
      me = next;
      if (other) changed('me');
      return me;
    },

    /** The share of one of my things (a record, a badge, a goal), if this device knows of one. */
    shareOf: (ref) => note?.refs?.[ref] ?? demoRefs.get(ref) ?? null,

    /**
     * Share something. @param {{ kind: string, card: object, ref: string, audience: string, people?: string[],
     *   groups?: string[], text?: string, happened?: number, file?: { blob: Blob, ext: string, type: 'image'|'video' } }} what
     */
    async share({ file = null, ...what }) {
      const s = side() ?? (() => { throw new SocialError('not-joined'); })();
      const media = file ? await s.putFile(file.blob, file.ext) : what.media ?? null;
      const id = await s.share({ ...what, media, mediaType: file?.type ?? what.mediaType ?? null })
        .catch(async (err) => { if (file) await s.dropFile(media).catch(() => {}); throw err; });
      mark(what.ref, { id, audience: what.audience });
      changed('feed');
      return id;
    },
    async changeShare(id, patch, ref = null) {
      await side().shareSet(id, patch);
      if (patch.audience) mark(ref, { id, audience: patch.audience });
      changed('feed');
    },
    async dropShare(id, ref = null) {
      await side().shareDrop(id);
      mark(ref, null);
      changed('feed');
    },

    /**
     * A finished activity: shared by itself only when its owner chose that for every session (never in the demo of the bike,
     * never its name). Returns what was shared, so the app can say it and offer to take it back.
     */
    async finished(record) {
      const audience = api.prefs().session;
      if (mode === 'off' || audience === 'me' || isDemo(record)) return null;
      const card = sessionCard(record);
      if (!card || card.sec < 60) return null;
      const id = await api.share({ kind: 'session', card, ref: record.id, audience, happened: record.startedAt });
      return { id, audience, ref: record.id, kind: kindOfRecord(record) };
    },

    /** For the Today page: who trains now and the last share of a friend, as last heard; asked again after a minute. */
    glance() {
      if (mode === 'off') return { live: [], last: null };
      if (now() - seen.at > (mode === 'demo' ? 10_000 : 60_000)) {
        seen.at = now();
        Promise.all([side().liveNow(), side().feed({}), api.refresh()]).then(([live, feed]) => {
          const next = { at: seen.at, live, last: feed.find((s) => !s.mine) ?? null };
          const other = JSON.stringify([seen.live, seen.last]) !== JSON.stringify([next.live, next.last]);
          seen = next;
          if (other) changed('glance');
        }).catch(() => {});   // offline: what was heard last stays
      }
      return seen;
    },

    /** The last cheer this device showed. */
    get lastCheer() { return mode === 'demo' ? demoCheer : note?.cheer ?? 0; },
    sawCheer(id) {
      if (mode === 'demo') demoCheer = id;
      else if (note) { note.cheer = id; keep(); }
    },
    changed,
  };
  const demoRefs = new Map();
  let demoCheer = 0;

  const prefsOf = () => validateSocial(getSettings()?.health?.social);
  async function enter() {
    note = { v: 1, user: auth.user().id, me, refs: note?.user === auth.user().id ? note.refs ?? {} : {}, cheer: note?.cheer ?? 0 };
    mode = 'real';
    await keep();
  }
  function mark(ref, value) {
    if (!ref) return;
    if (mode === 'demo') { if (value) demoRefs.set(ref, value); else demoRefs.delete(ref); return; }
    if (value) note.refs[ref] = value;
    else delete note.refs[ref];
    const all = Object.keys(note.refs);
    if (all.length > 400) delete note.refs[all[0]];
    keep();
  }

  // the questions both sides answer alike
  for (const name of ['find', 'code', 'friend', 'follow', 'circle', 'block', 'report', 'groups', 'groupMake', 'groupJoin', 'groupLeave',
    'feed', 'post', 'react', 'comments', 'comment', 'commentDrop', 'liveSet', 'liveNow', 'cheer', 'cheers', 'challenges', 'challenge',
    'challengeMake', 'challengeJoin', 'challengeLeave', 'challengeValue', 'fileUrl']) {
    api[name] = async (...args) => {
      const s = side();
      if (!s) throw new SocialError('not-joined');
      return s[name](...args);
    };
  }
  return api;
}
