// Live-ride slot assignment (pure): which metric fills the hero, the two big tiles (b1, b2) and the three small
// tiles (s1–s3) of the Main page, computed once when the ride starts from the resolved sources, the bike's
// capabilities, the big-number setting and the rider's own layout (CONTRACT_CHANGES §5.2, UX §5.2.3, ARCHITECTURE
// §10 D14). Values are slot metric keys: the UX `data-metric` keys, plus `time` (the moving time the header clock
// shows; explanations use `movingTime`) and `avgHeartRate` (explanations use `avgHr`).

import { LAYOUT_SLOTS, OPTIONS, validateLayout } from '../core/settings.js';
import { HIDDEN_TILE } from '../core/screen-config.js';   // 3.15 (D58): a tile the rider hid

/** Hero fallback order when the preferred metric is unavailable. */
export const HERO_ORDER = Object.freeze(['power', 'cadence', 'heartRate', 'speed']);

/** Candidates for the big tiles, in order (level is always available). */
export const BIG_TILE_ORDER = Object.freeze(['cadence', 'level', 'speed', 'avgPower']);

/** Slot names. */
export const SLOT_KEYS = LAYOUT_SLOTS;

/** The five tile slots, in reading order (portrait: b1 b2 / s1 s2 s3). */
export const TILE_SLOTS = Object.freeze(['b1', 'b2', 's1', 's2', 's3']);

/** Metrics the hero may hold, and the tiles (D14), in picker order. */
export const HERO_METRICS = OPTIONS.layoutHero;
export const TILE_METRICS = OPTIONS.layoutTile;

/** Slot metric → the `data-metric` / explanation / All-numbers key, where they differ. */
const STAT_KEYS = Object.freeze({ time: 'movingTime', avgHeartRate: 'avgHr' });

/** settings.display.primary → metric key. */
const PRIMARY_KEYS = Object.freeze({ power: 'power', cadence: 'cadence', hr: 'heartRate', heartRate: 'heartRate',
  speed: 'speed', time: 'time', distance: 'distance' });

/** What a distance hero puts in s2 (normally distance) instead: the first available one not shown yet. */
const DISTANCE_STAND_INS = Object.freeze(['speed', 'avgPower', 'time']);

/** Last resort of a custom layout's automatic slot (metrics nobody chose and the automatic rule left out). */
const SPARE_ORDER = Object.freeze(['heartRate', 'distance', 'time', 'kcal', 'level', 'cadence', 'speed', 'power',
  'avgHeartRate', 'avgSpeed', 'avgPower']);

/**
 * The key a slot metric uses for `data-metric`, explanations, All-numbers labels and metricDisplay(): `time` →
 * `movingTime`, `avgHeartRate` → `avgHr`, every other metric is its own key.
 * @param {string|null} metric
 * @returns {string|null}
 */
export function statKey(metric) {
  return typeof metric === 'string' ? STAT_KEYS[metric] ?? metric : null;
}

/**
 * The slot metric behind a `data-metric` / explanation key (the inverse of statKey()); null when no slot holds it.
 * @param {string} key e.g. 'movingTime', 'avgHr', 'heartRate'
 * @returns {string|null}
 */
export function slotMetricFor(key) {
  const metric = Object.keys(STAT_KEYS).find((m) => STAT_KEYS[m] === key) ?? key;
  return TILE_METRICS.includes(metric) || HERO_METRICS.includes(metric) ? metric : null;
}

/**
 * Whether `slot` may hold `metric` (D14): the hero holds HERO_METRICS, the tiles TILE_METRICS.
 * @param {string} slot
 * @param {string|null} metric
 */
export function slotAllows(slot, metric) {
  if (slot === 'hero') return HERO_METRICS.includes(metric);
  return TILE_SLOTS.includes(slot) && (TILE_METRICS.includes(metric) || metric === HIDDEN_TILE);
}

/**
 * Metrics the ride can show: power / avgPower need a power source, cadence a cadence field, speed / avgSpeed a speed
 * source; heart rate, avg heart rate, level, distance, kcal and time are always placed (they may read "--").
 * @param {{ power?: string|null, speed?: string|null }} sources
 * @param {{ cadence?: boolean }} capabilities
 * @returns {Record<string, boolean>}
 */
export function slotAvailability(sources = {}, capabilities = {}) {
  const power = (sources?.power ?? null) !== null;
  const speed = (sources?.speed ?? null) !== null;
  return {
    power,
    avgPower: power,
    cadence: capabilities?.cadence === true,
    speed,
    avgSpeed: speed,
    heartRate: true,
    avgHeartRate: true,
    level: true,
    distance: true,
    kcal: true,
    time: true,
  };
}

/**
 * Slots for the live Main page (frozen at ride start).
 * Automatic (layout null): hero = the primary metric if available, else power → cadence → heart rate → speed;
 * b1, b2 = the first two available of [cadence, level, speed, avgPower] other than the hero; s1 = heart rate, or
 * (heart-rate hero) speed, else avgPower — one not already on a big tile when possible; s2 = distance (a distance
 * hero: speed, else avgPower, else time); s3 = kcal.
 * Custom (D14): every slot shows the rider's metric when this ride can show it; the other slots fall back to the
 * automatic arrangement around the hero, skipping metrics already placed: first their own automatic metric, then the
 * automatic metrics the rider's choices displaced, then any metric not shown yet. Never the same metric twice.
 * 3.15 (D58): a tile slot the rider hid ('none') stays empty (null) and is never filled.
 * @param {{ sources?: object, capabilities?: object, primary?: string, layout?: object|null }} [input]
 * @returns {{ hero: string, b1: string|null, b2: string|null, s1: string|null, s2: string|null, s3: string|null }}
 */
export function assignSlots(input) {
  const { sources = {}, capabilities = {}, primary = 'power', layout = null } =
    input && typeof input === 'object' ? input : {};
  const has = slotAvailability(sources, capabilities);
  const wanted = PRIMARY_KEYS[primary];
  const chosen = validateLayout(layout);
  if (!chosen) return automatic(has, wanted);

  // 1. the rider's choices this ride can show (validateLayout already dropped repeats and disallowed metrics)
  const out = {};
  const used = new Set();
  const hidden = new Set(TILE_SLOTS.filter((s) => chosen[s] === HIDDEN_TILE));
  for (const slot of SLOT_KEYS) {
    const m = chosen[slot];
    out[slot] = m && m !== HIDDEN_TILE && has[m] ? m : null;
    if (out[slot]) used.add(out[slot]);
  }
  // 2. an automatic hero: the primary metric, else power → cadence → heart rate → speed → time → distance,
  //    skipping metrics the tiles hold; when the tiles hold all of them, the first chosen tile a hero may show
  if (!out.hero) {
    out.hero = [wanted, ...HERO_ORDER, 'time', 'distance'].find((k) => k && has[k] && !used.has(k)) ?? null;
    if (out.hero) {
      used.add(out.hero);
    } else {
      const slot = TILE_SLOTS.find((s) => HERO_METRICS.includes(out[s]));
      out.hero = out[slot];
      out[slot] = null;
    }
  }
  // 3. the other slots: the automatic arrangement around this hero, then what the choices displaced, then spares
  const auto = automatic(has, out.hero);
  const open = () => TILE_SLOTS.filter((s) => !out[s] && !hidden.has(s));
  const place = (slot, m) => {
    out[slot] = m;
    used.add(m);
  };
  const free = (m) => !!m && has[m] && !used.has(m);
  for (const slot of open()) if (free(auto[slot])) place(slot, auto[slot]);
  for (const slot of open()) {
    const m = TILE_SLOTS.map((s) => auto[s]).find(free) ?? SPARE_ORDER.find(free) ?? null;
    if (m) place(slot, m);
  }
  return out;
}

/** The automatic arrangement (UX §5.2.3): `wanted` is the hero when available. */
function automatic(has, wanted) {
  const hero = wanted && has[wanted] ? wanted : HERO_ORDER.find((k) => has[k]);
  const [b1 = null, b2 = null] = BIG_TILE_ORDER.filter((k) => k !== hero && has[k]);
  const s1 = smallFirst(hero, has, [b1, b2]);
  const s2 = hero === 'distance' ? DISTANCE_STAND_INS.find((k) => has[k] && ![b1, b2, s1].includes(k)) : 'distance';
  return { hero, b1, b2, s1, s2, s3: 'kcal' };
}

/** s1: heart rate unless it is the hero; then speed (else avgPower), avoiding a metric already on a big tile. */
function smallFirst(hero, has, big) {
  if (hero !== 'heartRate') return 'heartRate';
  const fresh = ['speed', 'avgPower'].find((k) => has[k] && !big.includes(k));
  return fresh ?? (has.speed ? 'speed' : 'avgPower');
}

/**
 * 3.15 (D58): the tile slots the rider hid ('none' in display.layout): on the Main page they take no place, and the
 * other tiles of their row share it.
 * @param {unknown} layout settings.display.layout
 * @returns {string[]} in TILE_SLOTS order
 */
export function hiddenSlots(layout) {
  const chosen = validateLayout(layout);
  return chosen ? TILE_SLOTS.filter((s) => chosen[s] === HIDDEN_TILE) : [];
}

/**
 * The layout editor's pick (D14 swap rule, also "Make this the big number" with a custom layout): `slot` now shows
 * `metric`; when another slot showed it, that slot takes this slot's previous metric — or turns automatic (null) when
 * it may not hold that metric (a tile metric never moves into the hero). Every other slot keeps its value.
 * @param {object|null} layout the current six slots (a custom layout, or the arrangement on screen)
 * @param {string} slot 'hero' | 'b1' … 's3'
 * @param {string} metric
 * @returns {{ hero: string|null, b1: string|null, b2: string|null, s1: string|null, s2: string|null,
 *   s3: string|null }} a new object (the input is not changed); unchanged copy when `slot` may not hold `metric`
 */
export function swapLayout(layout, slot, metric) {
  const src = layout && typeof layout === 'object' ? layout : {};
  const out = Object.fromEntries(SLOT_KEYS.map((s) => [s, typeof src[s] === 'string' ? src[s] : null]));
  if (!slotAllows(slot, metric) || out[slot] === metric) return out;
  // 3.15 (D58): hiding a tile takes its number off the screen; a number moved into a hidden tile leaves its own empty
  const other = metric === HIDDEN_TILE ? null : SLOT_KEYS.find((s) => s !== slot && out[s] === metric);
  if (other) out[other] = slotAllows(other, out[slot]) ? out[slot] : null;
  out[slot] = metric;
  return out;
}
