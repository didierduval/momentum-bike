// settings.health (4.0, ARCHITECTURE §10 D59): one value per health tracker, each checked by its tracker's own
// *-settings.js, plus the Today page's tiles (order, and which are off). Each is one cloud doc, 'settings:health.<key>'.
// Pure; imports only the import-free settings modules, because js/core/settings.js reads it while it loads.

import { AI_DEFAULTS, validateAiSettings } from './ai-settings.js';
import { FASTING_DEFAULTS, validateFastingSettings } from './fasting-settings.js';
import { FOOD_DEFAULTS, validateFoodSettings } from './food-settings.js';
import { HEIGHT_DEFAULTS, validateHeightSettings } from './height-settings.js';
import { SETUP_DEFAULTS, validateSetupSettings } from './setup-settings.js';   // 4.9 (D72)
import { SOCIAL_DEFAULTS, validateSocial } from './social-settings.js';   // 4.12 (D76)
import { SUPPLEMENTS_DEFAULTS, validateSupplementsSettings } from './supplements-settings.js';
import { WATER_DEFAULTS, validateWaterSettings } from './water-settings.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Every tile the Today page can show, in the order it starts with (js/ui/tiles/index.js draws them). */
export const TODAY_TILES = Object.freeze(['week', 'progress', 'food', 'water', 'fasting', 'supplements', 'weight', 'measures', 'height', 'coach',
  'friends']);

/** An empty `order` and `off`: the starting order, every tile that has something to say. */
const TILES_DEFAULTS = Object.freeze({ order: Object.freeze([]), off: Object.freeze([]) });

export const HEALTH_DEFAULTS = Object.freeze({
  tiles: TILES_DEFAULTS,
  water: WATER_DEFAULTS,
  food: FOOD_DEFAULTS,
  fasting: FASTING_DEFAULTS,
  supplements: SUPPLEMENTS_DEFAULTS,
  height: HEIGHT_DEFAULTS,
  ai: AI_DEFAULTS,
  setup: SETUP_DEFAULTS,
  social: SOCIAL_DEFAULTS,
});

/** Known tile ids, each once. */
const tileList = (v) => [...new Set((Array.isArray(v) ? v : []).filter((id) => TODAY_TILES.includes(id)))];

/** @param {unknown} raw settings.health in any shape @returns {typeof HEALTH_DEFAULTS} */
export function validateHealth(raw) {
  const s = isObj(raw) ? raw : {};
  const tiles = isObj(s.tiles) ? s.tiles : {};
  return {
    tiles: { order: tileList(tiles.order), off: tileList(tiles.off) },
    water: validateWaterSettings(s.water),
    food: validateFoodSettings(s.food),
    fasting: validateFastingSettings(s.fasting),
    supplements: validateSupplementsSettings(s.supplements),
    height: validateHeightSettings(s.height),
    ai: validateAiSettings(s.ai),
    setup: validateSetupSettings(s.setup),
    social: validateSocial(s.social),
  };
}

/**
 * The Today page's tiles in the rider's order: those they ordered first, then the others where they stand at the start.
 * @param {object|null|undefined} settings @returns {{ id: string, on: boolean }[]}
 */
export function todayTiles(settings) {
  const { order = [], off = [] } = settings?.health?.tiles ?? {};
  return [...order, ...TODAY_TILES.filter((id) => !order.includes(id))].map((id) => ({ id, on: !off.includes(id) }));
}
