// The Today page's tiles (4.0, ARCHITECTURE §10 D61): one module per tracker, in js/core/health-settings.js TODAY_TILES'
// order. 'week' is not here: it is Today's own Move block (Up next and the week card).

import coach from './coach-tile.js';
import fasting from './fasting-tile.js';
import food from './food-tile.js';
import friends from './friends-tile.js';   // 4.12 (D76)
import progress from './progress-tile.js';   // 4.15 (D79)
import height from './height-tile.js';
import measures from './measures-tile.js';
import supplements from './supplements-tile.js';
import water from './water-tile.js';
import weight from './weight-tile.js';

/** @type {Readonly<Record<string, import('../tile.js').TileSpec>>} */
export const TILES = Object.freeze({ food, water, fasting, supplements, weight, measures, height, coach, friends, progress });
