// The Android app and its rider for the tests of what the phone does itself (4.1 on): the app's context with the real log
// stores over a fake kv, and the app as js/native/bridge.js shows it, keeping the reminders by name. Invented data only.
import { mock } from 'node:test';

import { startPhoneExtras } from '../../js/ui/phone-extras.js';
import { SEND_DELAY_MS } from '../../js/ui/phone-reminders.js';
import { Emitter } from '../../js/core/emitter.js';
import { mergeSettings } from '../../js/core/settings.js';
import { createHealthStores } from '../../js/data/health-stores.js';
import { createWeightStore } from '../../js/data/weight-store.js';

export const settle = async () => {
  for (let i = 0; i < 12; i++) await new Promise((resolve) => setImmediate(resolve));
};
/** A moment of December 2026 (the 14th is a Monday). */
export const at = (d, h = 9, m = 0) => new Date(2026, 11, d, h, m).getTime();

/** ctx with real stores over a fake kv: `logs` as stored, `weights` the weight log's entries; `unread: true`: before load(). */
export async function rider({ health = {}, goals = {}, profile = {}, logs = {}, weights = [], rides = [], unread = false } = {}) {
  const kept = new Map(Object.entries(logs).map(([name, entries]) => [`log.${name}`, { v: 1, updatedAt: 1, entries }]));
  kept.set('weights', { v: 1, updatedAt: 1, entries: weights });
  const kv = { get: async (k, fallback) => kept.get(k) ?? fallback, set: async (k, v) => { kept.set(k, v); } };
  const events = new Emitter();
  const emit = (type, payload) => events.emit(type, payload);
  const ctx = { events, settings: mergeSettings({ profile: { weightKg: 60, ...profile }, health, goals }), dbError: null,
    db: { rides: { list: async () => rides } } };
  ctx.health = createHealthStores({ kv, emit });
  ctx.weights = createWeightStore({ kv, emit });
  ctx.saveSettings = async (patch) => {
    ctx.settings = mergeSettings({ ...ctx.settings, ...patch, goals: { ...ctx.settings.goals, ...patch.goals },
      health: { ...ctx.settings.health, ...patch.health } });
    emit('settings', { settings: ctx.settings });
  };
  ctx.save = (health2) => ctx.saveSettings({ health: health2 });
  if (!unread) {
    await ctx.health.load();
    await ctx.weights.load();
  }
  return ctx;
}

/** The app 1.5.0, as js/native/bridge.js shows it: it keeps the reminders by name, and the workouts' (`alarm`). */
export function fakeApp(kept = [], features = ['remind', 'reminders']) {
  const named = new Map(kept.map((name) => [name, {}]));
  const app = { calls: [], named, alarm: null, android: { exact: false, notify: true }, fails: false,
    ready: Promise.resolve({ protocol: 1, features }),
    call(op, args) {
      app.calls.push({ op, args });
      if (app.fails) return Promise.reject(new Error('no'));
      if (op === 'remind.put') args.on ? named.set(args.name, args) : named.delete(args.name);
      if (op === 'remind.set') app.alarm = args;
      if (op === 'remind.get' || op === 'remind.set') return Promise.resolve(app.alarm);
      return Promise.resolve(op === 'remind.list' || op === 'remind.put'
        ? { ...app.android, items: [...named.keys()].map((name) => ({ name, next: null })) } : null);
    },
    on: () => () => {},
    puts: () => app.calls.filter((c) => c.op === 'remind.put').map((c) => c.args) };
  return app;
}

/** startPhoneExtras with the clock stopped at `now`; `later()` lets the waiting sends go. */
export async function phoneOf(t, ctx, app, now) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now });
  t.after(() => mock.timers.reset());
  ctx.phone = startPhoneExtras(ctx, app);
  const later = async () => {
    await settle();
    mock.timers.tick(SEND_DELAY_MS);
    await settle();
  };
  for (let i = 0; i < 200 && !ctx.phone.reminders && app.named.size >= 0; i++) await settle();   // its code loads by itself
  await later();
  return later;
}
