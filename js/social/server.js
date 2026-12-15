// Friends, the real side (4.12.0, ARCHITECTURE §10 D76): the functions of supabase/social-1.sql over plain fetch, with the
// account's own session (js/cloud/auth.js), and the pictures and videos of the private bucket "social"
// (supabase/social-2-files.sql). The server decides everything; this file only carries the questions. 4.12.1: people and
// files go by the person's own id (soc_folder), never by the account's.

import { SocialError } from './error.js';

/** Each call: the server's function and the names of its arguments, in order. */
const CALLS = Object.freeze({
  me: ['soc_me'],
  folder: ['soc_folder'],
  join: ['soc_join', 'p_name', 'p_handle', 'p_face', 'p_born'],
  set: ['soc_set', 'p'],
  leaveAll: ['soc_leave'],
  find: ['soc_find', 'p_text'],
  code: ['soc_code', 'p_code'],
  friend: ['soc_friend', 'p_whom', 'p_do', 'p_code'],
  follow: ['soc_follow', 'p_whom', 'p_do'],
  circle: ['soc_circle'],
  block: ['soc_block', 'p_whom', 'p_on'],
  report: ['soc_report', 'p_what', 'p_target', 'p_reason'],
  groups: ['soc_groups'],
  groupMake: ['soc_group_make', 'p_name', 'p_icon'],
  groupJoin: ['soc_group_join', 'p_code'],
  groupLeave: ['soc_group_leave', 'p_id', 'p_whom'],
  shareIt: ['soc_share', 'p'],
  shareSet: ['soc_share_set', 'p_id', 'p'],
  dropIt: ['soc_share_drop', 'p_id'],
  feed: ['soc_feed', 'p'],
  post: ['soc_post', 'p_id'],
  react: ['soc_react', 'p_id', 'p_kind'],
  comments: ['soc_comments', 'p_id'],
  comment: ['soc_comment', 'p_id', 'p_text'],
  commentDrop: ['soc_comment_drop', 'p_id'],
  liveSet: ['soc_live_set', 'p_what', 'p_sec'],
  liveNow: ['soc_live_now'],
  cheer: ['soc_cheer', 'p_whom', 'p_kind'],
  cheers: ['soc_cheers', 'p_after'],
  challenges: ['soc_challenges'],
  challenge: ['soc_challenge', 'p_id'],
  challengeMake: ['soc_challenge_make', 'p'],
  challengeJoin: ['soc_challenge_join', 'p_id', 'p_code'],
  challengeLeave: ['soc_challenge_leave', 'p_id'],
  challengeValue: ['soc_challenge_value', 'p_id', 'p_value'],
});
export const SERVER_CALLS = CALLS;

const MIME = { jpg: 'image/jpeg', mp4: 'video/mp4', webm: 'video/webm' };
const PAGE = 100;   // files listed and deleted at a time

/** A code that names nothing comes back as an answer (so that the guess counts on the server): here it is "gone". */
const gone = (v) => { if (v === null || v === undefined || v === 'gone') throw new SocialError('gone'); return v; };
const ANSWERS = {
  join: (v) => { if (v?.refused) throw new SocialError(v.refused); return v; },
  code: gone,
  friend: gone,
  groupJoin: gone,
  challengeJoin: gone,
};

/** The page's word for what the server or the account said. */
export function errorOf(err) {
  if (err instanceof SocialError) return err;
  const own = /^soc:([a-z-]+)/.exec(err?.message ?? '');
  if (own) return new SocialError(own[1], err);
  if (err?.code === 'offline') return new SocialError('offline', err);
  if (err?.code === 'signed-out' || err?.status === 401) return new SocialError('signed-out', err);
  return new SocialError('failed', err);
}

/**
 * @param {{ auth: object, config: { url: string, key: string }, fetch?: typeof fetch }} opts auth: ctx.cloud.auth
 */
export function createServer({ auth, config, fetch: doFetch = (...a) => globalThis.fetch(...a) }) {
  const base = String(config?.url ?? '').replace(/\/+$/, '');
  const urls = new Map();
  let folder = null;   // [account, the person's own id]: the folder of my files

  async function rpc(fn, names, args) {
    const body = {};
    names.forEach((n, i) => { if (args[i] !== undefined && args[i] !== null) body[n] = args[i]; });
    try {
      return await auth.request(`/rest/v1/rpc/${fn}`, { body });
    } catch (err) {
      throw errorOf(err);
    }
  }

  /** A call to the files' side with the session's token; the body is a file or JSON. */
  async function storage(path, { method = 'POST', body, type = 'application/json', raw = false } = {}) {
    let res;
    try {
      const token = await auth.token();
      res = await doFetch(`${base}/storage/v1/${path}`, { method, body, headers: { apikey: config.key, Authorization: `Bearer ${token}`, 'Content-Type': type } });
    } catch (err) {
      throw errorOf(err?.code ? err : new SocialError('offline', err));
    }
    if (raw) return res;
    if (!res.ok) throw new SocialError(res.status === 413 ? 'big' : res.status === 400 || res.status === 403 ? 'room' : 'failed');
    return res;
  }

  const api = {
    demo: false,
    /** Whether the project has the friends' tables: asked without an account; false when not set up yet or offline. */
    async there() {
      if (!base) return false;
      try {
        const res = await doFetch(`${base}/rest/v1/rpc/soc_version`, { method: 'POST', body: '{}',
          headers: { apikey: config.key, 'Content-Type': 'application/json' } });
        return res.ok && Number(await res.json()) >= 1;
      } catch {
        return false;
      }
    },
    /** Share; a picture or video that a newer one replaced goes. */
    async share(p) { return api.shareIt({ ...p, happened: new Date(p.happened ?? Date.now()).toISOString() }); },
    async shareDrop(id) {
      const file = await api.dropIt(id);
      if (file) await api.dropFile(file).catch(() => {});
    },
    /** Everything of mine on the server: the files first (only they can stop it), then the profile with all that hangs on it. */
    async leave() {
      await api.filesGo();
      await api.leaveAll();
    },
    /** The folder of my files: my own id, also after leaving; null when there never was one. */
    async myFolder() {
      const who = auth.user()?.id;
      if (folder?.[0] !== who) folder = [who, await api.folder()];
      return folder[1];
    },
    /**
     * Delete all my pictures and videos, a page at a time, before leaving or deleting the account (Supabase deletes no
     * account that still has files). Without the server part there is nothing to delete; any other failure stops it all.
     */
    async filesGo() {
      if (!base) return;
      let mine;
      try {
        mine = await auth.request('/rest/v1/rpc/soc_folder', { body: {} });
      } catch (err) {
        if (err?.status === 404) return;   // the friends' part is not set up: no file can be there
        throw errorOf(err);
      }
      if (!mine) return;
      for (let round = 0; round < 50; round++) {
        const res = await storage('object/list/social', { body: JSON.stringify({ prefix: mine, limit: PAGE, offset: 0 }), raw: true });
        const said = await res.json().catch(() => null);
        if (!res.ok) {
          if (/not.?found/i.test(`${said?.error ?? ''} ${said?.message ?? ''}`)) return;   // no bucket: social-2-files.sql never ran
          throw new SocialError('files');
        }
        const names = (Array.isArray(said) ? said : []).map((f) => f?.name).filter(Boolean);
        if (!names.length) return;
        await storage('object/social', { method: 'DELETE', body: JSON.stringify({ prefixes: names.map((n) => `${mine}/${n}`) }) })
          .catch((err) => { throw err?.code === 'offline' ? err : new SocialError('files', err); });
      }
      throw new SocialError('files');
    },

    async putFile(blob, ext) {
      const mine = await api.myFolder();
      if (!mine) throw new SocialError('not-joined');
      const path = `${mine}/${crypto.randomUUID()}.${ext}`;
      await storage(`object/social/${path}`, { body: blob, type: MIME[ext] });
      return path;
    },
    async dropFile(path) {
      urls.delete(path);
      await storage('object/social', { method: 'DELETE', body: JSON.stringify({ prefixes: [path] }) });
    },
    /** A file as an address the page can show: fetched with the session, kept for as long as the page is open. */
    async fileUrl(path) {
      if (!urls.has(path)) {
        urls.set(path, storage(`object/authenticated/social/${path}`, { method: 'GET' }).then((r) => r.blob()).then((b) => URL.createObjectURL(b)));
        urls.get(path).catch(() => urls.delete(path));
      }
      return urls.get(path);
    },
  };
  for (const [name, [fn, ...names]] of Object.entries(CALLS)) {
    const answer = ANSWERS[name];
    api[name] = answer ? async (...args) => answer(await rpc(fn, names, args)) : (...args) => rpc(fn, names, args);
  }
  return api;
}
