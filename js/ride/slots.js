// Live-ride slot assignment (pure): which metric fills the hero, the two big tiles (b1, b2) and the three small
// tiles (s1–s3) of the Main page, computed once when the ride starts from the resolved sources and the bike's
// capabilities (CONTRACT_CHANGES §5.2, UX §5.2.3). Values are UX `data-metric` keys.

/** Hero fallback order when the preferred metric is unavailable. */
export const HERO_ORDER = Object.freeze(['power', 'cadence', 'heartRate', 'speed']);

/** Candidates for the big tiles, in order (level is always available). */
export const BIG_TILE_ORDER = Object.freeze(['cadence', 'level', 'speed', 'avgPower']);

/** Slot names. */
export const SLOT_KEYS = Object.freeze(['hero', 'b1', 'b2', 's1', 's2', 's3']);

/** settings.display.primary → metric key. */
const PRIMARY_KEYS = Object.freeze({ power: 'power', cadence: 'cadence', hr: 'heartRate', heartRate: 'heartRate',
  speed: 'speed' });

/**
 * Metrics the ride can show: power / avgPower need a power source, cadence a cadence field, speed a speed source;
 * heart rate, level, distance and kcal are always placed (they may read "--").
 * @param {{ power?: string|null, speed?: string|null }} sources
 * @param {{ cadence?: boolean }} capabilities
 * @returns {Record<string, boolean>}
 */
export function slotAvailability(sources = {}, capabilities = {}) {
  const power = (sources?.power ?? null) !== null;
  return {
    power,
    avgPower: power,
    cadence: capabilities?.cadence === true,
    speed: (sources?.speed ?? null) !== null,
    heartRate: true,
    level: true,
    distance: true,
    kcal: true,
  };
}

/**
 * Slots for the live Main page (frozen at ride start).
 * hero: the primary metric if available, else power → cadence → heart rate → speed;
 * b1, b2: the first two available of [cadence, level, speed, avgPower] other than the hero;
 * s1: heart rate, or (heart-rate hero) speed, else avgPower — one not already on a big tile when possible;
 * s2: always distance; s3: kcal.
 * @param {{ sources?: object, capabilities?: object, primary?: string }} [input]
 * @returns {{ hero: string, b1: string|null, b2: string|null, s1: string, s2: 'distance', s3: 'kcal' }}
 */
export function assignSlots(input) {
  const { sources = {}, capabilities = {}, primary = 'power' } = input && typeof input === 'object' ? input : {};
  const has = slotAvailability(sources, capabilities);
  const wanted = PRIMARY_KEYS[primary];
  const hero = wanted && has[wanted] ? wanted : HERO_ORDER.find((k) => has[k]);
  const [b1 = null, b2 = null] = BIG_TILE_ORDER.filter((k) => k !== hero && has[k]);
  return { hero, b1, b2, s1: smallFirst(hero, has, [b1, b2]), s2: 'distance', s3: 'kcal' };
}

/** s1: heart rate unless it is the hero; then speed (else avgPower), avoiding a metric already on a big tile. */
function smallFirst(hero, has, big) {
  if (hero !== 'heartRate') return 'heartRate';
  const fresh = ['speed', 'avgPower'].find((k) => has[k] && !big.includes(k));
  return fresh ?? (has.speed ? 'speed' : 'avgPower');
}
