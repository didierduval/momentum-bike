// The health trackers' logs (4.0, ARCHITECTURE §10 D59): every log's name, its kind in the cloud, its entry check and
// its length. One list for the stores (js/data/health-stores.js), the backup (js/data/db.js) and sync. Pure.

import { cleanFood, cleanMyFood } from './food.js';
import { cleanFast } from './fasting.js';
import { PEOPLE_MAX, cleanHeight, cleanPerson } from './height.js';
import { cleanLab } from './labs.js';
import { cleanMeasure } from './measures.js';
import { cleanDose, cleanSupplement } from './supplements.js';
import { cleanWater } from './water.js';

/** @type {readonly import('../data/log-store.js').LogSpec[]} */
export const HEALTH_LOGS = Object.freeze([
  Object.freeze({ name: 'water', kind: 'water', clean: cleanWater, limit: 20_000 }),
  Object.freeze({ name: 'food', kind: 'food', clean: cleanFood, limit: 20_000 }),
  Object.freeze({ name: 'myfoods', kind: 'myfood', clean: cleanMyFood, limit: 2000 }),
  Object.freeze({ name: 'fasts', kind: 'fast', clean: cleanFast, limit: 5000 }),
  Object.freeze({ name: 'supplements', kind: 'supplement', clean: cleanSupplement, limit: 200 }),
  Object.freeze({ name: 'doses', kind: 'dose', clean: cleanDose, limit: 20_000 }),
  Object.freeze({ name: 'people', kind: 'person', clean: cleanPerson, limit: PEOPLE_MAX }),
  Object.freeze({ name: 'heights', kind: 'height', clean: cleanHeight, limit: 5000 }),
  Object.freeze({ name: 'measures', kind: 'measure', clean: cleanMeasure, limit: 5000 }),   // 4.7 (D70)
  Object.freeze({ name: 'labs', kind: 'lab', clean: cleanLab, limit: 2000 }),   // 4.9 (D72)
]);
