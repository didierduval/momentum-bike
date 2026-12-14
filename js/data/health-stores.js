// ctx.health (4.0, ARCHITECTURE §10 D59): one log store per health tracker (js/data/log-store.js) from the list in
// js/core/health-logs.js — ctx.health.water, .food, .myfoods, .fasts, .supplements, .doses, .people, .heights,
// .measures — their cloud sync sources, loading them all, and the restore of a backup's `health`. Browser-free: tests
// pass a fake kv.

import { HEALTH_LOGS } from '../core/health-logs.js';
import { createLogStore, logSource } from './log-store.js';

/**
 * @param {{ kv: object, emit?: (type: string, payload: object) => void, now?: () => number }} deps
 * @returns {Record<string, ReturnType<typeof createLogStore>> & { load: () => Promise<void>, sources: () => object[],
 *   restore: (incoming: unknown, mode?: 'merge'|'replace') => Promise<void> }}
 */
export function createHealthStores(deps) {
  const stores = Object.fromEntries(HEALTH_LOGS.map((spec) => [spec.name, createLogStore(spec, deps)]));
  return {
    ...stores,
    /** Read every log (start-up, after a restore). */
    load: async () => {
      await Promise.all(Object.values(stores).map((s) => s.load()));
    },
    /** The cloud sync sources, one per log. */
    sources: () => HEALTH_LOGS.map((spec) => logSource(stores[spec.name], spec)),
    /** A backup's `health` ({ water: record, … }); a log that fails is logged and the others go on. */
    restore: async (incoming, mode = 'merge') => {
      if (incoming === null || typeof incoming !== 'object') return;
      for (const spec of HEALTH_LOGS) {
        try {
          await stores[spec.name].restore(incoming[spec.name] ?? null, mode);
        } catch (err) {
          console.warn(`[${spec.name}] the backup's log was not restored`, err);
        }
      }
    },
  };
}
