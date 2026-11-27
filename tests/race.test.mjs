// Unit tests for the race lifecycle of js/ui/race.js (UX_SPEC §7.28, ARCHITECTURE §10 D24) with a fake recorder, db and
// settings: a ride arms goals.race at its start, the ghost loads, the live status and the lead line, a discard clears
// the choice and Undo brings the race back, a save clears it (not the Undo of a deletion), "Resume ride" keeps the
// race and a race chosen meanwhile, the stored result, a deleted ghost and the crash-recovery save (run: npm test).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../js/core/emitter.js';
import { patchSettings, mergeSettings } from '../js/core/settings.js';
import { initRace, liveRace, raceRecordFor, raceRecoveryDiscarded } from '../js/ui/race.js';

const flush = () => new Promise((r) => setTimeout(r, 0));

/** 1 Hz streams at a steady speed, `secs` long (TEB6: cadence = speed ÷ 0.258). */
function streamsOf(secs, kmh) {
  const s = { t: [], power: [], cadence: [], speed: [], hr: [], distance: [], kcal: [], resistance: [] };
  for (let i = 0; i < secs; i += 1) {
    s.t.push(i); s.power.push(120); s.cadence.push(kmh / 0.258); s.speed.push(kmh); s.hr.push(null);
    s.distance.push((i + 1) * kmh / 3.6); s.kcal.push(i * 0.1); s.resistance.push(8);
  }
  return s;
}

/** A fake app: a recorder emitting 'state' / 'sample', settings with saveSettings, a db holding one ghost ride. */
function fakeApp({ race = { rideId: 'g1', distanceM: null }, ghostSecs = 600, ghostKmh = 20, ghostThere = true } = {}) {
  const ghost = { id: 'g1', startedAt: 1_000, source: 'bike', summary: { distanceM: ghostSecs * ghostKmh / 3.6, movingSec: ghostSecs } };
  const store = { g1: ghostThere ? { ride: ghost, streams: streamsOf(ghostSecs, ghostKmh) } : null };
  const recorder = Object.assign(new Emitter(), { state: 'idle', startedAt: null, streams: { t: [] } });
  const said = [];
  const toasts = [];
  const saves = [];
  const ctx = {
    settings: mergeSettings({ goals: { race } }),
    events: new Emitter(),
    recorder,
    feedback: { say: (text) => { said.push(text); return true; } },
    ui: { toast: (text) => toasts.push(text) },
    db: {
      rides: { get: async (id) => store[id]?.ride ?? null },
      streams: { get: async (id) => store[id]?.streams ?? null },
      kv: { get: async () => null, set: async () => {} },
    },
    saveSettings: async (patch) => {
      saves.push(patch);
      ctx.settings = patchSettings(ctx.settings, patch);
      return ctx.settings;
    },
  };
  const app = {
    ctx, said, toasts, saves, store,
    start(startedAt, state = 'riding', extra = {}) {
      recorder.state = state;
      recorder.startedAt = startedAt;
      recorder.streams = { t: [] };
      recorder.emit('state', { state, prev: 'idle', ...extra });
    },
    ride(secs, kmh) {   // this ride so far, one sample per second
      for (let n = recorder.streams.t.length + 1; n <= secs; n += 1) {
        recorder.streams = streamsOf(n, kmh);
        recorder.emit('sample', { index: n - 1 });
      }
    },
    end(state, reason) {
      recorder.state = state;
      recorder.emit('state', { state, reason });
    },
  };
  initRace(ctx);
  return app;
}

test('a ride arms goals.race at its start: the ghost loads, the live status follows equal moving time', async () => {
  const app = fakeApp();
  assert.equal(liveRace(app.ctx), null, 'no ride yet');
  app.start(10_000);
  assert.equal(liveRace(app.ctx), null, 'the ghost is still loading');
  await flush();
  app.ride(120, 24);
  const live = liveRace(app.ctx);
  assert.equal(live.status.phase, 'racing');
  assert.ok(Math.abs(live.status.gapM - 120 * 4 / 3.6) < 1e-6, `gap ${live.status.gapM}`);
  assert.ok(live.status.gapSec > 0);
  assert.deepEqual(app.said, ["You're ahead of your past self."], 'one lead line once the first minute is over');
  assert.equal(app.toasts.length, 0);
});

test('a discard clears goals.race; Undo (the same ride back) races its past self again', async () => {
  const app = fakeApp();
  app.start(20_000);
  await flush();
  app.ride(30, 20);
  app.end('idle', 'discard');
  assert.equal(app.ctx.settings.goals.race, null, 'cleared');
  assert.equal(liveRace(app.ctx), null);
  app.start(20_000, 'paused', { restored: true });   // Undo: restoreRide() → loadSnapshot()
  await flush();
  app.ride(40, 20);
  assert.ok(liveRace(app.ctx), 'the race came back with the ride');
  const rec = await raceRecordFor(app.ctx, { startedAt: 20_000 }, app.ctx.recorder.streams);
  assert.equal(rec.rideId, 'g1');
});

test('a save clears goals.race; the Undo of a deleted ride (restored) does not', async () => {
  const app = fakeApp();
  app.start(30_000);
  await flush();
  app.ride(90, 22);
  const rec = await raceRecordFor(app.ctx, { startedAt: 30_000 }, app.ctx.recorder.streams);
  assert.deepEqual(Object.keys(rec), ['rideId', 'distanceM', 'gapM', 'gapSec', 'complete']);
  assert.equal(rec.complete, false, 'the ghost rode 10 minutes: no end yet');
  assert.ok(rec.gapM > 0);
  app.end('finished', 'finish');
  assert.notEqual(app.ctx.settings.goals.race, null, 'kept until the save succeeded');
  // a deleted ride put back by Undo is not a ride saved
  await app.ctx.saveSettings({ goals: { race: { rideId: 'g1', distanceM: null } } });
  app.ctx.events.emit('ride-saved', { id: 'other', ride: { startedAt: 5 }, restored: true });
  assert.notEqual(app.ctx.settings.goals.race, null);
  app.ctx.events.emit('ride-saved', { id: 'r30000', ride: { startedAt: 30_000 } });
  assert.equal(app.ctx.settings.goals.race, null);
});

test('"Resume ride" keeps the ride\'s race; a race chosen meanwhile stays for the next ride', async () => {
  const app = fakeApp();
  app.start(40_000);
  await flush();
  app.ride(60, 20);
  app.end('finished', 'finish');
  app.ctx.events.emit('ride-saved', { id: 'r40000', ride: { startedAt: 40_000 } });
  assert.equal(app.ctx.settings.goals.race, null);
  await app.ctx.saveSettings({ goals: { race: { rideId: 'g1', distanceM: 10000 } } });   // chosen for the next ride
  app.start(40_000, 'paused', { restored: true });   // Resume ride: the same ride back
  app.ctx.events.emit('ride-resumed', { id: 'r40000' });   // as resumeLastRide() does right after restoring it
  await flush();
  app.ride(70, 20);
  const live = liveRace(app.ctx);
  assert.equal(live.race.distanceM, null, 'it races what it raced');
  app.end('finished', 'finish');
  app.ctx.events.emit('ride-saved', { id: 'r40000', ride: { startedAt: 40_000 } });
  assert.deepEqual(app.ctx.settings.goals.race, { rideId: 'g1', distanceM: 10000 }, 'the next ride\'s race stays');
});

test('the ghost stops first: one end toast; a deleted ghost means no race; crash recovery loads the ghost', async () => {
  const app = fakeApp({ ghostSecs: 60 });
  app.start(50_000);
  await flush();
  app.ride(75, 21);
  assert.equal(liveRace(app.ctx).status.phase, 'stopped');
  assert.equal(app.toasts.length, 1);
  assert.match(app.toasts[0], /^Your past self stopped here · 0\.0\d km ahead$/);
  const rec = await raceRecordFor(app.ctx, { startedAt: 50_000 }, app.ctx.recorder.streams);
  assert.equal(rec.complete, true);

  const gone = fakeApp({ ghostThere: false });
  gone.start(60_000);
  await flush();
  gone.ride(30, 20);
  assert.equal(liveRace(gone.ctx), null, 'quietly no race');
  assert.equal(await raceRecordFor(gone.ctx, { startedAt: 60_000 }, gone.ctx.recorder.streams), null);

  const recovery = fakeApp({ ghostSecs: 300 });   // no ride in progress: the setting names the ghost
  const saved = await raceRecordFor(recovery.ctx, { startedAt: 70_000 }, streamsOf(120, 18));
  assert.equal(saved.rideId, 'g1');
  assert.ok(saved.gapM < 0);
  recovery.ctx.events.emit('ride-saved', { id: 'r70000', ride: { startedAt: 70_000 } });
  assert.equal(recovery.ctx.settings.goals.race, null, 'crash recovery\'s save used the race up');
});

test('a ride without a race comes back (Undo) without one: a race chosen meanwhile waits for the next ride', async () => {
  const app = fakeApp({ race: null });
  app.start(100_000);
  await flush();
  app.ride(30, 20);
  app.end('idle', 'discard');
  await app.ctx.saveSettings({ goals: { race: { rideId: 'g1', distanceM: null } } });   // picked under the Undo toast
  app.start(100_000, 'paused', { restored: true });   // Undo: the same ride back
  await flush();
  app.ride(120, 24);
  assert.equal(liveRace(app.ctx), null, 'it raced nobody and still does');
  assert.deepEqual(app.said, []);
  assert.equal(await raceRecordFor(app.ctx, { startedAt: 100_000 }, app.ctx.recorder.streams), null);
  app.end('finished', 'finish');
  app.ctx.events.emit('ride-saved', { id: 'r100000', ride: { startedAt: 100_000 } });
  assert.deepEqual(app.ctx.settings.goals.race, { rideId: 'g1', distanceM: null }, 'the next ride\'s race stays');
});

test('a race chosen after a ride took its own is not cleared by that ride\'s save', async () => {
  const app = fakeApp();
  app.start(110_000);
  await flush();
  app.ride(30, 20);
  await app.ctx.saveSettings({ goals: { race: { rideId: 'g1', distanceM: 5000 } } });   // another race, for later
  app.end('finished', 'finish');
  app.ctx.events.emit('ride-saved', { id: 'r110000', ride: { startedAt: 110_000 } });
  assert.deepEqual(app.ctx.settings.goals.race, { rideId: 'g1', distanceM: 5000 });
});

test('a comeback (Undo, Resume ride) neither repeats the end toast nor says a lead line again', async () => {
  const app = fakeApp({ ghostSecs: 60 });
  app.start(120_000);
  await flush();
  app.ride(75, 21);
  assert.equal(app.toasts.length, 1, 'the end, once');
  app.end('idle', 'discard');
  app.start(120_000, 'paused', { restored: true });   // Undo
  await flush();
  app.ride(80, 21);
  assert.equal(liveRace(app.ctx).status.phase, 'stopped');
  assert.equal(app.toasts.length, 1, 'still once per ride');

  const lead = fakeApp({ ghostSecs: 3600 });
  lead.start(130_000);
  await flush();
  lead.ride(120, 24);
  assert.deepEqual(lead.said, ["You're ahead of your past self."]);
  lead.end('finished', 'finish');
  lead.ctx.events.emit('ride-saved', { id: 'r130000', ride: { startedAt: 130_000 } });
  lead.start(130_000, 'paused', { restored: true });   // Resume ride
  lead.ctx.events.emit('ride-resumed', { id: 'r130000' });
  await flush();
  lead.ride(200, 24);
  assert.ok(liveRace(lead.ctx), 'it races on');
  assert.deepEqual(lead.said, ["You're ahead of your past self."], 'still ahead: nothing new to say');
});

test('"Resume ride" after a reload goes on without a race; a race chosen since stays for the next ride', async () => {
  // a fresh page (no comeback memory) whose setting already names the next ride's race
  const app = fakeApp({ race: { rideId: 'g1', distanceM: null } });
  app.start(140_000, 'paused', { restored: true });   // resumeLastRide() → restoreRide()
  app.ctx.events.emit('ride-resumed', { id: 'r140000' });
  await flush();
  app.ride(120, 24);
  assert.equal(liveRace(app.ctx), null, 'its own race was used up by its save');
  assert.deepEqual(app.said, []);
  assert.equal(await raceRecordFor(app.ctx, { startedAt: 140_000 }, app.ctx.recorder.streams), null);
  app.end('finished', 'finish');
  app.ctx.events.emit('ride-saved', { id: 'r140000', ride: { startedAt: 140_000 } });
  assert.deepEqual(app.ctx.settings.goals.race, { rideId: 'g1', distanceM: null }, 'the next ride\'s race stays');
  // crash recovery's Resume (no 'ride-resumed') still races the race its ride was started with
  const crash = fakeApp();
  crash.start(150_000, 'paused', { restored: true });
  await flush();
  crash.ride(30, 20);
  assert.ok(liveRace(crash.ctx));
});

test('crash recovery\'s Discard uses the race up (not while a ride is in progress)', async () => {
  const app = fakeApp();
  app.start(160_000);
  raceRecoveryDiscarded(app.ctx);
  assert.notEqual(app.ctx.settings.goals.race, null, 'a ride in progress keeps its race');
  app.end('idle', 'reset');
  raceRecoveryDiscarded(app.ctx);
  assert.equal(app.ctx.settings.goals.race, null);
  assert.deepEqual(app.saves.at(-1), { goals: { race: null } });
});

test('a demo ride may race a real ghost; no race chosen → nothing at all', async () => {
  const none = fakeApp({ race: null });
  none.start(80_000);
  await flush();
  none.ride(90, 25);
  assert.equal(liveRace(none.ctx), null);
  assert.deepEqual(none.said, []);
  assert.equal(await raceRecordFor(none.ctx, { startedAt: 80_000 }, none.ctx.recorder.streams), null);
  const demo = fakeApp();
  demo.start(90_000);   // the recorder does not care whether the bike is the demo one
  await flush();
  demo.ride(30, 19);
  assert.ok(liveRace(demo.ctx).status.gapM < 0);
});
