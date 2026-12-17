// Momentum's action links (4.16, ARCHITECTURE §11.7): one way in for the Android app's shortcuts, its home-screen widgets'
// buttons and the installed web app's shortcuts in Chrome (manifest.webmanifest) — `#/do/<action>`, with `?at=<ms>` when
// the app sends it (the moment of the tap). A link opens Momentum and does there what the same button does in the app:
// the tile actions are the + of Today's tiles (js/ui/tiles/), so a glass or a fast goes through the app's own stores,
// with Undo, sync and Health Connect as always. Pure: parsing, where a link lands, the shortcuts a rider has.

/** Every action, in the order Settings lists them. */
export const LINK_ACTIONS = Object.freeze(['ride', 'workout', 'walk', 'run', 'outride', 'water', 'fasting', 'supplements',
  'food', 'scan', 'weight', 'measures', 'height', 'search']);

/** The actions that are a tile's + on Today (js/ui/tiles/): they land on Today and run there. */
export const TILE_ACTIONS = Object.freeze(['water', 'fasting', 'supplements', 'food', 'weight', 'measures', 'height']);

/**
 * 4.17.1: what a link may log by itself only from the Android app's own shortcuts and widgets: any web page can hold a link,
 * and a tap on it is no word about a medicine or a fast. In a browser these two open their page, where the button is.
 */
export const PAGE_ONLY = Object.freeze(['fasting', 'supplements']);

/** The app's icon for each action (index.html's sprite; the Android app draws the same ones). */
export const LINK_ICONS = Object.freeze({ ride: 'bike', workout: 'dumbbell', walk: 'walk', run: 'run', outride: 'cycle',
  water: 'drop', fasting: 'fasting', supplements: 'pill', food: 'food', scan: 'barcode', weight: 'weight', measures: 'tape',
  height: 'height', search: 'search' });

/** How long after its tap a link still logs something: older, it only opens its page (a link that came back late). */
export const LINK_FRESH_MS = 10 * 60_000;

/** How many shortcuts a rider may keep (the phone's menu shows its first ones: four on most phones). */
export const SHORTCUTS_MAX = 8;

/** Chrome's own launch of a link seen twice (the address and the launch queue): the same within this time. */
export const LINK_REPEAT_MS = 5_000;

/**
 * A link in an address: `#/do/water`, `#/do/water?at=1765800000000`; null for anything else.
 * @param {unknown} hash
 * @returns {{ action: string, at: number|null }|null}
 */
export function parseLink(hash) {
  const raw = String(hash ?? '').trim().replace(/^#/, '');
  const m = /^\/do\/([a-z]+)\/?(?:\?(.*))?$/.exec(raw);
  if (!m || !LINK_ACTIONS.includes(m[1])) return null;
  const at = Number(new URLSearchParams(m[2] ?? '').get('at'));
  return { action: m[1], at: Number.isSafeInteger(at) && at > 0 ? at : null };
}

/** The address of an action. @param {string} action @param {number|null} [at] */
export function linkHash(action, at = null) {
  return `#/do/${action}${Number.isSafeInteger(at) && at > 0 ? `?at=${at}` : ''}`;
}

/** A link in a full address (the launch queue's targetURL); null for anything else. @param {unknown} url */
export function linkInUrl(url) {
  if (typeof url !== 'string' || !url) return null;
  try {
    return parseLink(new URL(url).hash);
  } catch {
    return null;
  }
}

/**
 * Where a link lands: the page that does it, or Today for a tile's +. The search opens over the page that shows.
 * @param {string} action
 * @param {{ bike?: boolean }} [opts] bike: the rider uses the exercise bike (without it Start ride opens Train)
 * @returns {string|null} null: stay where you are (the search)
 */
export function landingOf(action, { bike = true } = {}) {
  if (TILE_ACTIONS.includes(action)) return '#/today';
  switch (action) {
    case 'ride': return bike ? '#/ride?go=1' : '#/workouts';
    case 'workout': return '#/workouts';
    case 'walk': return '#/outdoor?sport=walk';
    case 'run': return '#/outdoor?sport=run';
    case 'outride': return '#/outdoor?sport=ride';
    case 'scan': return '#/food?add=1&scan=1';
    case 'search': return null;
    default: return '#/today';
  }
}

/**
 * Whether a link may still log something now: a tile's action, tapped less than LINK_FRESH_MS ago (no time: now).
 * @param {{ action: string, at: number|null }} link @param {number} now
 */
export function linkLogs(link, now) {
  if (!link || !TILE_ACTIONS.includes(link.action)) return false;
  return link.at === null || (now - link.at >= -60_000 && now - link.at < LINK_FRESH_MS);
}

/** The shortcuts a rider has before choosing: Start ride or a workout, a glass, the fast, the search. @param {object} settings */
export function defaultShortcuts(settings) {
  return [settings?.activities?.bike === false ? 'workout' : 'ride', 'water', 'fasting', 'search'];
}

/**
 * `display.shortcuts`: known actions, each once, at most SHORTCUTS_MAX; anything else → null (the default).
 * An empty list is a choice (no shortcuts).
 * @param {unknown} v
 * @returns {string[]|null}
 */
export function validateShortcuts(v) {
  if (!Array.isArray(v)) return null;
  const out = [];
  for (const a of v) if (LINK_ACTIONS.includes(a) && !out.includes(a)) out.push(a);
  return out.slice(0, SHORTCUTS_MAX);
}

/** The shortcuts this rider has: the chosen ones, else the default. @param {object} settings */
export function shortcutsOf(settings) {
  return validateShortcuts(settings?.display?.shortcuts) ?? defaultShortcuts(settings);
}

/**
 * Whether a link without a time is the one this window already took (Chrome hands the first launch's link to the
 * launch queue too). @param {{ hash: string, at: number }|null} last @param {string} hash @param {number} now
 */
export function sameLaunch(last, hash, now) {
  return !!last && last.hash === hash && now - last.at >= 0 && now - last.at < LINK_REPEAT_MS;
}
