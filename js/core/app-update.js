// Check for updates (2.3.5; UX §9.34): the version row of Settings › Help & about gets a button. It asks the browser
// for a newer sw.js (registration.update()); a newer version that is waiting (or arrives) turns the button into
// "Update now (2.3.x)", which takes the update message's way (js/app.js applyUpdate: the waiting worker skips waiting,
// the page reloads). Nothing newer: "You have the latest version". Never during a ride or a workout. Pure: the row's
// words as copy keys, and the waiting version read from the cache names (`momentum-shell-<VERSION>`, sw.js).

const SHELL_RE = /^momentum-shell-(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** -1, 0 or 1: semantic versions "2.3.10" > "2.3.9". */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

/**
 * The newest version above `current` among the shell caches (the waiting worker's is there once it installed).
 * @param {string[]} cacheNames caches.keys()
 * @param {string} current APP_VERSION
 * @returns {string|null}
 */
export function newerVersion(cacheNames, current) {
  let best = null;
  for (const name of cacheNames ?? []) {
    const m = SHELL_RE.exec(name);
    if (!m) continue;
    const v = `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}`;
    if (compareVersions(v, current) > 0 && (!best || compareVersions(v, best) > 0)) best = v;
  }
  return best;
}

/**
 * The version row: its value, its button and the line under it, as copy keys.
 * @param {{ version: string, ready: boolean, newVersion?: string|null, check: 'idle'|'checking'|'latest'|'offline'|'error',
 *   busy: boolean }} s ready: an update is waiting; busy: a ride or a workout is on
 *   An error leaves the number alone in the value (4.3.2): whether it is up to date is not known then.
 * @returns {{ value: { key: string, params: object }|{ text: string }, action: { key: string, params: object, disabled: boolean },
 *   sub: { key: string, params: object }|null }}
 */
export function updateRowModel({ version, ready, newVersion = null, check = 'idle', busy = false }) {
  const v = version || '–';
  let value = { key: ready ? 'set.app.version.updateReady' : 'set.app.version.upToDate', params: { v } };
  if (ready) {
    return {
      value,
      action: newVersion ? { key: 'upd.now', params: { v: newVersion }, disabled: busy }
        : { key: 'upd.nowPlain', params: {}, disabled: busy },
      sub: busy ? { key: 'upd.busy', params: {} } : { key: 'upd.ready', params: {} },
    };
  }
  if (check === 'error') value = { text: v };
  const checking = check === 'checking';
  const sub = busy ? { key: 'upd.busy', params: {} }
    : check === 'latest' ? { key: 'upd.latest', params: { v } }
      : check === 'offline' ? { key: 'upd.offline', params: {} }
        : check === 'error' ? { key: 'upd.error', params: {} } : null;
  return { value, action: { key: checking ? 'upd.checking' : 'upd.check', params: {}, disabled: busy || checking }, sub };
}
