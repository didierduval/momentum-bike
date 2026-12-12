// Backups across the rollback line (2.0 H4; ARCHITECTURE §10 D32, D33, PLAN §1.8, CONTRACT_CHANGES §6.1–6.2). 1.5.0's
// own code is vendored read-only from git 504b2b1 into tests/fakes/v150/ — js/data/db.js (validateBackup, its
// checkRide, mergeBackup, createDb), js/core/settings.js (mergeSettings), js/ride/metrics.js (recomputeRide, the
// insights) and what they import, byte for byte (the git blob ids below prove it) — and both apps run on an in-memory
// IndexedDB (tests/fakes/fake-idb.mjs): a 2.0 backup restores into 1.5.0 (every record, strength fields intact, the
// library ignored, 2.0's settings keys dropped), a 1.5.0 backup into 2.0 (rides, no library: Replace keeps the
// phone's), a workout survives a round trip through the old app, and 1.5.0's "Recalculate all rides" on a workout
// with a strap is undone by 2.0's repair pass. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fakeIndexedDB } from './fakes/fake-idb.mjs';
import * as db20 from '../js/data/db.js';
import { buildBackup as buildBackup20, toBackupText } from '../js/data/export.js';
import { mergeSettings as mergeSettings20 } from '../js/core/settings.js';
import { LIBRARY_VERSION, emptyLibrary, mergeLibrary, validateLibrary } from '../js/core/library.js';
import * as metrics20 from '../js/ride/metrics.js';
import { isStrength } from '../js/core/activity.js';
import { repairStrengthRecords, repairable, repairedRecord } from '../js/data/strength-repair.js';
import { needsRepair, summarizeStrength } from '../js/train/strength-summary.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import * as db15 from './fakes/v150/js/data/db.js';
import * as export15 from './fakes/v150/js/data/export.js';
import { DEFAULT_SETTINGS as DEFAULTS15, mergeSettings as mergeSettings15 } from './fakes/v150/js/core/settings.js';
import * as metrics15 from './fakes/v150/js/ride/metrics.js';

// ---- the vendored files are 1.5.0's --------------------------------------------------------------------------------

/** git blob ids at 504b2b1 (`git ls-tree 504b2b1 <path>`): the vendored copies must hash to exactly these. */
const V150_BLOBS = Object.freeze({
  'js/data/db.js': 'ff177b4af1a6168595142546997e21549d8583d1',
  'js/data/export.js': 'b13e2cb64509247971293703f13e03ecce479332',
  'js/core/format.js': 'cb3ea8aefcfb6b82fa4c48bb9a87e4edb3ceb4bd',
  'js/core/settings.js': 'fd94d10d6467b1b29824e319a9d16f9b1633a6dc',
  'js/core/workouts.js': 'ec7ee3e1a3b6f852823103789f2acfcac2b97604',
  'js/ride/metrics.js': 'd7db33839621cb0a3c68fe4a36b04e556c379a73',
  'js/ride/power-model.js': '83213cd934197b8db271db9bd865136261998663',
  'js/ride/insights.js': 'fc58ae341b0eef7808748b7d314c8bb3c1baa85a',
  'js/ride/grip-hr.js': 'e0b197dae6c80a50c297108149d6cf22b567a247',
});

const gitBlobId = (bytes) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

test('tests/fakes/v150/ holds 1.5.0 (git 504b2b1) byte for byte: never edited, never a 2.0 file', () => {
  for (const [path, id] of Object.entries(V150_BLOBS)) {
    const bytes = readFileSync(new URL(`./fakes/v150/${path}`, import.meta.url));
    assert.equal(gitBlobId(bytes), id, `${path} is not 504b2b1's`);
  }
  assert.equal(db15.DB_NAME, db20.DB_NAME, 'the same database');
  assert.equal(db15.DB_VERSION, 1);
  assert.equal(db20.DB_VERSION, 1, 'no version bump: a one-way door (PLAN §1.8)');
  assert.deepEqual(db20.BACKUP_SCHEMAS, db15.BACKUP_SCHEMAS, 'the same backup schemas: 2.0 writes 1.5.0\'s schema 2');
});

test('the in-memory IndexedDB: a read-only transaction never publishes, so a write committed meanwhile stays', async () => {
  const idb = fakeIndexedDB();
  const conn = await new Promise((resolve, reject) => {
    const req = idb.open('t', 1);
    req.onupgradeneeded = (e) => e.target.result.createObjectStore('kv');
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = (e) => reject(e.target.error);
  });
  const done = (tx) => new Promise((resolve) => { tx.oncomplete = resolve; });
  const read = conn.transaction(['kv'], 'readonly');   // begins first, finishes last
  const write = conn.transaction(['kv'], 'readwrite');
  write.objectStore('kv').put('v', 'k');
  read.objectStore('kv').get('k');
  await Promise.all([done(write), done(read)]);
  const check = conn.transaction(['kv'], 'readonly');
  const got = check.objectStore('kv').get('k');
  await done(check);
  assert.equal(got.result, 'v');
});

// ---- fixtures ------------------------------------------------------------------------------------------------------

const T0 = Date.UTC(2026, 10, 20, 17, 0);   // Fri 20 Nov 2026
const MIN = 60_000;

const ride = (start, extra = {}) => ({
  id: `r${start}`, startedAt: start, endedAt: start + 30 * MIN, name: 'Evening ride', notes: '', rpe: null,
  source: 'bike', device: { name: 'TEB6', protocol: 'ftms' }, goal: null,
  sources: { power: 'estimate', speed: 'bike', kcal: 'power', hr: null, level: 'manual' },
  summary: { elapsedSec: 1800, movingSec: 1800, distanceM: 12_000, kcal: 280, tss: 30, load: 30, loadSource: 'power' },
  laps: [], achievements: [], schema: 2, ...extra,
});

const set = (i, ex, extra = {}) => ({ i, ex, block: 0, round: 1, set: 1, sets: 1, side: null, mode: 'reps',
  target: { reps: 10, sec: null, kg: null, band: null }, reps: 10, sec: null, kg: null, band: null, status: 'done',
  away: false, t0: i * 60, t1: i * 60 + 30, rest: 30, ...extra });

/** A strength record as PLAN §3.1 shapes it (2.0 schema 3), with a strap's heart rate when `strap`. */
function workout(start, { strap = false, sets = 6, rpe = null } = {}) {
  const list = Array.from({ length: sets }, (_, i) => set(i, i % 2 ? 'push-up' : 'bodyweight-squat'));
  return {
    id: `s${start}`, kind: 'strength', schema: 3, startedAt: start, endedAt: start + 20 * MIN, name: null, notes: '',
    rpe, source: 'timer', device: strap ? { name: 'Polar H10', protocol: 'hrs' } : null,
    sources: { hr: strap ? 'strap' : null, kcal: strap ? 'hr' : 'met' },
    summary: { elapsedSec: 1200, movingSec: 1080, pausedSec: 0, workSec: 360, restSec: 600, sets, reps: sets * 10,
      volumeKg: null, kcal: 95, avgHr: strap ? 118 : null, maxHr: strap ? 141 : null, hrCoverage: strap ? 1 : null,
      hrZoneSecs: null, load: 21, loadSource: 'est', weightKg: 78, profileMaxHr: 178, distanceM: null },
    strength: { v: 1, workout: { id: 'st-full-body', name: null, source: 'library', intensity: 'steady', blocks: [],
      exercises: [] }, sets: list },
    goal: null, combo: null, plan: null, laps: [], achievements: [], autoFinished: false,
  };
}

const hrStreams = (secs, bpm = 120) => ({ t: Array.from({ length: secs }, (_, i) => i),
  hr: Array.from({ length: secs }, (_, i) => bpm + (i % 7)) });

const rideStreams = (secs) => ({
  t: Array.from({ length: secs }, (_, i) => i), power: Array(secs).fill(120), cadence: Array(secs).fill(80),
  speed: Array(secs).fill(24), hr: Array(secs).fill(null), distance: Array.from({ length: secs }, (_, i) => i * 6.7),
  kcal: Array.from({ length: secs }, (_, i) => i * 0.12), resistance: Array(secs).fill(8),
});

/** A library as F2's validateLibrary keeps it (this file asserts nothing about its validation: that is F2's). */
const LIBRARY = Object.freeze({ v: 1, exercises: [], workouts: [], combos: [], challenges: [],
  equipment: { kinds: ['band', 'dumbbell'], props: ['mat', 'door'], bands: [], minibands: [], dumbbells: [], pairs: true,
    kettlebells: [] }, updatedAt: T0 });

const settings20 = () => mergeSettings20({ version: 2, onboarded: true, units: 'metric',
  profile: { weightKg: 78, birthYear: 1972 }, goals: { weeklyMinutes: 150 },
  strength: { prepSec: 5, autoNext: false, repSets: 'auto', restSetSec: 45, restMoveSec: 60, weightStep: 2.5 },
  display: { figures: 'still' } });

/** A 2.0 phone (createDb on a fresh in-memory IndexedDB) with rides, workouts, a demo ride, a newer app's record. */
async function phone20({ library = LIBRARY } = {}) {
  const db = db20.createDb({ name: 'momentum-bike', indexedDB: fakeIndexedDB(), storage: null });
  const records = [
    [ride(T0 - 3 * 86_400_000), rideStreams(5)],
    [workout(T0 - 2 * 86_400_000, { strap: true }), hrStreams(40)],
    [workout(T0 - 86_400_000), null],
    [{ ...ride(T0 - 4 * 86_400_000), id: 'rdemo', source: 'sim' }, null],
    [{ id: 'x1', kind: 'rowing', schema: 4, startedAt: T0 - 5 * 86_400_000, source: 'rower', laps: [],
      summary: { movingSec: 900, kcal: 120, load: 12 }, rowing: { v: 1, strokes: 300 } }, null],
    [ride(T0), rideStreams(4)],
  ];
  for (const [r, s] of records) await db.rides.put(r, s);
  await db.kv.set('settings', settings20());
  if (library) await db.kv.set('library', library);
  await db.kv.set('activeStrength', { kind: 'momentum-strength', v: 1, savedAt: T0 });   // per device: never in a backup
  return { db, records: records.map(([r]) => r) };
}

const byId = (list) => Object.fromEntries(list.map((r) => [r.id, r]));

// ---- 2.0 → 1.5.0 ---------------------------------------------------------------------------------------------------

test('a 2.0 backup carries every kind of record, its streams and the library; never the per-device records', async () => {
  const { db, records } = await phone20();
  const backup = await db.exportBackup({ now: T0 + MIN });
  assert.equal(backup.app, 'momentum');
  assert.equal(backup.schema, 2, 'the schema 1.5.0 reads');
  assert.equal(backup.rides.length, records.length);
  assert.deepEqual(byId(backup.rides), byId(records), 'every record as stored: rides, workouts, demo, a newer kind');
  assert.deepEqual(Object.keys(backup.streams).sort(), [`r${T0}`, `r${T0 - 3 * 86_400_000}`,
    `s${T0 - 2 * 86_400_000}`].sort());
  assert.deepEqual(backup.library, LIBRARY);
  assert.equal(JSON.stringify(backup).includes('momentum-strength'), false, 'kv activeStrength stays on the phone');
  const none = await (await phone20({ library: null })).db.exportBackup({ now: T0 });
  assert.equal(Object.hasOwn(none, 'library'), false, 'no library on the phone → no library key (1.5.0\'s exact shape)');
});

test('1.5.0 restores a 2.0 backup: every record kept as it is (invalid 0), streams kept, the library ignored', async () => {
  const { db, records } = await phone20();
  const text = toBackupText(await db.exportBackup({ now: T0 + MIN }));
  const checked = db15.parseBackup(text);
  assert.equal(checked.invalid, 0, '1.5.0\'s checkRide accepts every 2.0 record (each has a summary object)');
  assert.deepEqual(byId(checked.rides), byId(records));
  assert.equal(Object.hasOwn(checked, 'library'), false, '1.5.0 never reads the library');
  const old = db15.createDb({ name: 'momentum-bike', indexedDB: fakeIndexedDB(), storage: null });
  await old.rides.put(ride(T0 - 30 * 86_400_000));
  const res = await old.importBackup(text, { mode: 'replace' });
  assert.deepEqual(res, { added: records.length, skipped: 0, invalid: 0, settings: settings20(), exportedAt: T0 + MIN });
  const stored = await old.rides.list();
  assert.deepEqual(byId(stored), byId(records), 'workouts and the newer kind stored by 1.5.0 unchanged');
  assert.deepEqual(await old.streams.get(`s${T0 - 2 * 86_400_000}`), hrStreams(40), 'the strap\'s heart rate too');
  assert.equal(await old.kv.get('library'), null, '1.5.0 writes no library (it stays on the 2.0 phone)');
  const merged = await db15.createDb({ name: 'b', indexedDB: fakeIndexedDB(), storage: null }).importBackup(text);
  assert.equal(merged.added, records.length, 'Merge into an empty 1.5.0 phone adds them all');
});

test('1.5.0\'s mergeSettings takes a 2.0 settings object: the 1.5.0 keys come back, 2.0\'s new keys drop (harmless)', () => {
  const s20 = settings20();
  const old = mergeSettings15(s20);
  assert.equal(old.version, DEFAULTS15.version);
  assert.equal(old.units, 'metric');
  assert.equal(old.profile.weightKg, 78);
  assert.equal(old.goals.weeklyMinutes, 150);
  assert.equal(Object.hasOwn(old, 'strength'), false, '2.0\'s strength options are not 1.5.0 settings');
  assert.equal(Object.hasOwn(old.display, 'figures'), false);
  assert.deepEqual(Object.keys(old).sort(), Object.keys(DEFAULTS15).sort());
  // forward again: 2.0 reads what 1.5.0 saved and puts the defaults back (user content lives in the library)
  const back = mergeSettings20(old);
  assert.deepEqual(back.strength, mergeSettings20({}).strength);
  assert.equal(back.display.figures, 'animated');
  assert.equal(back.goals.weeklyMinutes, 150);
});

// ---- 1.5.0 → 2.0 ---------------------------------------------------------------------------------------------------

test('2.0 restores a 1.5.0 backup: rides only, no library — Replace keeps the phone\'s library, Merge adds nothing', async () => {
  const rides15 = [ride(T0 - 86_400_000), ride(T0)];
  const backup15 = export15.buildBackup({ settings: mergeSettings15({ units: 'imperial' }), rides: rides15,
    streams: new Map([[rides15[1].id, rideStreams(3)]]), exportedAt: T0 });
  assert.equal(Object.hasOwn(backup15, 'library'), false);
  const text = export15.toBackupText(backup15);
  const checked = db20.parseBackup(text);
  assert.equal(checked.invalid, 0);
  assert.equal(checked.library, null);
  assert.ok(checked.rides.every((r) => !Object.hasOwn(r, 'kind')), 'records without kind: rides');
  const { db } = await phone20();
  const res = await db.importBackup(text, { mode: 'replace' });
  assert.deepEqual(res, { added: 2, skipped: 0, invalid: 0, settings: backup15.settings, exportedAt: T0, library: null,
    weights: null, health: null });   // D54: a file without a weight log
  assert.deepEqual((await db.rides.list()).map((r) => r.id), [`r${T0}`, `r${T0 - 86_400_000}`],
    'Replace removes the phone\'s records, workouts included (as Replace always does)');
  assert.deepEqual(await db.kv.get('library'), LIBRARY, 'the library is not touched by importBackup');
  assert.equal(db20.restoredLibrary(LIBRARY, res.library, 'replace'), null, 'a file without a library: the phone keeps its');
  assert.equal(db20.restoredLibrary(LIBRARY, res.library, 'merge'), null);
  assert.equal(mergeSettings20(res.settings).units, 'imperial', '2.0 reads 1.5.0 settings');
});

test('restoredLibrary: Replace takes the file\'s library, Merge merges it into the phone\'s (library.js decides how)', () => {
  const file = { ...LIBRARY, updatedAt: T0 + 1 };
  assert.deepEqual(db20.restoredLibrary(null, file, 'replace'), validateLibrary(file));
  assert.deepEqual(db20.restoredLibrary(LIBRARY, file, 'merge'),
    mergeLibrary(validateLibrary(LIBRARY), validateLibrary(file)));
  assert.deepEqual(db20.restoredLibrary(undefined, file), mergeLibrary(validateLibrary(undefined), validateLibrary(file)),
    'merge is the default; no library on the phone yet');
  assert.equal(validateLibrary(undefined).readOnly ?? false, false, 'no library: an empty one, not a read-only one');
  assert.equal(emptyLibrary().v, 1);
  for (const bad of [null, undefined, 'library', [], 7]) assert.equal(db20.restoredLibrary(LIBRARY, bad, 'replace'), null);
});

test('restoredLibrary never writes a library saved by a newer Momentum, on either side, in either mode', () => {
  // this app's read of a newer library drops what it does not know (a newer workout format, unknown fields): storing
  // that read on Replace would lose the newer app's content, so the phone keeps its own and the file keeps the newer one
  const newer = { ...LIBRARY, v: LIBRARY_VERSION + 1, workouts: [{ id: 'sw-abc123', name: 'Mine', blocks: [
    { kind: 'main', format: 'every-minute', minutes: 10, items: [{ ex: 'push-up', mode: 'reps', reps: 10 }] }] }],
  later: { kept: true } };
  for (const mode of ['replace', 'merge']) {
    assert.equal(db20.restoredLibrary(LIBRARY, newer, mode), null, `${mode}: a newer file's library is not stored`);
    assert.equal(db20.restoredLibrary(newer, LIBRARY, mode), null, `${mode}: a newer phone library stays untouched`);
    assert.equal(db20.restoredLibrary({ ...LIBRARY, v: LIBRARY_VERSION + 1, readOnly: true }, LIBRARY, mode), null,
      `${mode}: the phone's newer library as ctx.library reads it (its v kept, readOnly)`);
  }
  assert.notEqual(db20.restoredLibrary(LIBRARY, { ...LIBRARY, v: LIBRARY_VERSION }, 'replace'), null,
    'the format this app writes still restores');
});

test('2.0\'s checkRide is kind-aware: a workout\'s sets stay a list of objects, a newer kind and format are kept', () => {
  const base = workout(T0);
  const odd = [
    { ...base, id: 's1', strength: 'garbage' },
    { ...base, id: 's2', strength: { v: 1, workout: null, sets: [set(0, 'push-up'), null, 'x', set(1, 'plank')] } },
    { ...base, id: 's3', strength: { v: 1, workout: null } },
    { ...base, id: 's4', strength: { v: 2, sets: 'a newer format' } },
    { ...base, id: 's5' },
    { id: 'x9', kind: 'rowing', startedAt: T0, summary: { movingSec: 60 }, rowing: { anything: true } },
    { id: 'x8', kind: 42, startedAt: T0, summary: {}, laps: [] },
  ];
  const b = db20.validateBackup({ app: 'momentum', schema: 2, rides: odd, streams: {} });
  assert.equal(b.invalid, 0, 'nothing with the common fields is ever dropped');
  const got = byId(b.rides);
  assert.deepEqual(got.s1.strength, { v: 1, workout: null, sets: [] }, 'no usable part: the record shows from its summary');
  assert.deepEqual(got.s2.strength.sets, [set(0, 'push-up'), set(1, 'plank')]);
  assert.deepEqual(got.s3.strength, { v: 1, workout: null, sets: [] });
  assert.equal(got.s4.strength, odd[3].strength, 'a newer strength format: never touched');
  assert.equal(got.s5, odd[4], 'a sound record comes back as it is (the same object)');
  assert.deepEqual(got.x9, { ...odd[5], laps: [] }, 'an unknown kind: only the common rules (laps default to [])');
  assert.equal(got.x8, odd[6], 'a kind of another type: kept');
  const again = db20.validateBackup(b);
  assert.deepEqual(again.rides, b.rides, 'idempotent');
  assert.equal(again.rides.find((r) => r.id === 's2'), b.rides.find((r) => r.id === 's2'), 'no copy the second time');
  // 1.5.0 takes every one of them too (its checkRide reads no kind)
  assert.equal(db15.validateBackup({ app: 'momentum', schema: 2, rides: odd, streams: {} }).invalid, 0);
});

// ---- the round trip and the rollback rehearsal ------------------------------------------------------------------------

test('a workout survives a round trip through 1.5.0: 2.0 → 1.5.0 restore → 1.5.0 backup → 2.0 restore', async () => {
  const { db, records } = await phone20();
  const old = db15.createDb({ name: 'momentum-bike', indexedDB: fakeIndexedDB(), storage: null });
  await old.importBackup(toBackupText(await db.exportBackup({ now: T0 })), { mode: 'replace' });
  const text15 = export15.toBackupText(await old.exportBackup({ now: T0 + 2 * MIN }));
  const fresh = db20.createDb({ name: 'momentum-bike', indexedDB: fakeIndexedDB(), storage: null });
  const res = await fresh.importBackup(text15, { mode: 'merge' });
  assert.equal(res.added, records.length);
  assert.equal(res.invalid, 0);
  assert.equal(res.library, null, 'a backup made by 1.5.0 has no library (the library stayed on the 2.0 phone)');
  const back = byId(await fresh.rides.list());
  for (const r of records) assert.deepEqual(back[r.id], r, `${r.id} as it was`);
  assert.deepEqual(await fresh.streams.get(`s${T0 - 2 * 86_400_000}`), hrStreams(40));
});

test('what 1.5.0 shows of 2.0 data (PLAN §1.8): workouts count as rides there, and 2.0 counts them its way', () => {
  const now = T0 + 3 * 3_600_000;
  const list = [ride(T0 - 86_400_000), workout(T0 - 2 * 3_600_000)];
  const old = metrics15.weekProgress(list, 150, now);
  const mine = metrics20.weekProgress(list, 150, now);
  assert.equal(old.minutes, 30 + 18, '1.5.0: a workout\'s active time as riding minutes');
  assert.equal(mine.minutes, 30 + 6, '2.0: its work time only (R2 = c)');
  assert.equal(metrics15.records(list, { now }).longestRide.rideId, `r${T0 - 86_400_000}`);
  const long = { ...workout(T0 - 3_600_000), summary: { ...workout(T0).summary, movingSec: 4000 } };
  assert.equal(metrics15.records([...list, long], { now }).longestRide.rideId, long.id,
    '1.5.0: a long workout can be the "Longest ride" (expected, harmless, heals on going forward)');
  assert.equal(metrics20.records([...list, long], { now }).longestRide.rideId, `r${T0 - 86_400_000}`, '2.0: rides only');
});

/** 1.5.0's "Recalculate all rides" on one record: its settings view ran metrics.recomputeRide() on every record with
 *  streams and put the result (settings.js recalcAllRides at 504b2b1). */
const recalc15 = (record, streams, settings) => metrics15.recomputeRide(record, streams, mergeSettings15(settings)).ride;

test('1.5.0\'s "Recalculate all rides" rewrites a workout with a strap as a ride; 2.0 never does', () => {
  const w = workout(T0, { strap: true });
  const hit = recalc15(w, hrStreams(40), settings20());
  assert.equal(hit.kind, 'strength', 'the kind survives');
  assert.deepEqual(hit.strength, w.strength, 'the sets survive');
  assert.equal(hit.summary.movingSec, 0, 'no cadence, power or speed: no moving time');
  assert.equal(Object.hasOwn(hit.summary, 'workSec'), false, 'a ride summary: the strength fields are gone');
  assert.equal(Object.hasOwn(hit.summary, 'sets'), false);
  assert.equal(hit.summary.elapsedSec, w.summary.elapsedSec, 'the wall-clock fields were kept');
  const out = metrics20.recomputeRide(w, hrStreams(40), settings20());
  assert.equal(out.ride, w, '2.0: any record that is not a ride comes back unchanged');
  assert.deepEqual(out.ride.summary, workout(T0, { strap: true }).summary);
});

/** An in-memory db the repair pass can run on: rides.list() and rides.rewrite() as js/data/db.js has them. */
function memoryDb(entries) {
  const rows = new Map(entries.map(([r, s]) => [r.id, { ride: structuredClone(r), streams: s ? structuredClone(s) : null }]));
  const log = [];
  return {
    log,
    rows,
    rides: {
      async list() { return [...rows.values()].map((x) => structuredClone(x.ride)).sort((a, b) => b.startedAt - a.startedAt); },
      async rewrite(id, fn) {
        log.push(id);
        const row = rows.get(id);
        if (!row) return null;
        const out = fn(structuredClone(row.ride), row.streams ? structuredClone(row.streams) : null);
        if (!out?.ride) return null;
        rows.set(id, { ride: out.ride, streams: out.streams ?? row.streams });
        return out;
      },
    },
  };
}

/** A stand-in for F2's pair, with its contract: needsRepair ⇔ the summary disagrees with the sets. */
const fakeNeeds = (r) => r.summary?.sets !== r.strength.sets.filter((s) => s?.status === 'done').length;
const fakeSummarize = (run, { profile, rpe }) => ({ ...workout(run.startedAt).summary, sets: run.sets.length,
  reps: run.sets.length * 10, weightKg: profile.weightKg ?? null, avgHr: run.hr ? 121 : null, rebuiltRpe: rpe });

test('the repair pass rebuilds what 1.5.0 rewrote — once, in one transaction each, rides and demo records untouched', async () => {
  const w = workout(T0, { strap: true });
  const hit = recalc15(w, hrStreams(40), settings20());
  const demo = { ...hit, id: 'sdemo', source: 'sim' };
  const newer = { ...hit, id: 'snew', strength: { ...hit.strength, v: 2 } };
  const bare = { ...hit, id: 'sbare', strength: { v: 1, workout: null, sets: [] } };
  const r = ride(T0 - MIN);
  const db = memoryDb([[hit, hrStreams(40)], [demo, null], [newer, null], [bare, null], [r, rideStreams(3)]]);
  const events = [];
  const ctx = { db, settings: settings20(), events: { emit: (type, p) => events.push([type, p]) } };
  const deps = { needs: fakeNeeds, summarize: fakeSummarize };
  assert.deepEqual(await repairStrengthRecords(ctx, deps), { repaired: 1 });
  assert.deepEqual(db.log, [hit.id], 'one rewrite: the demo, newer-format and set-less records and the ride never');
  const fixed = db.rows.get(hit.id).ride;
  assert.equal(fixed.summary.sets, 6);
  assert.equal(fixed.summary.avgHr, 121, 'the strap\'s streams went into the rebuild');
  assert.equal(fixed.summary.weightKg, hit.summary.weightKg, 'the weight the summary holds');
  assert.deepEqual(fixed.strength, w.strength);
  assert.deepEqual(events, [['ride-updated', { ids: null, all: true, count: 1, reason: 'strength-repair' }]]);
  assert.deepEqual(db.rows.get(r.id).ride, r);
  // idempotent: a second pass finds nothing, opens no transaction and says nothing
  assert.deepEqual(await repairStrengthRecords(ctx, deps), { repaired: 0 });
  assert.deepEqual(db.log, [hit.id]);
  assert.equal(events.length, 1);
  // the fresh copy decides: a record repaired (or deleted) between the list and its transaction is left alone
  const race = memoryDb([[hit, null]]);
  const list = race.rides.list;
  race.rides.list = async () => {
    const rows = await list();
    race.rows.set(hit.id, { ride: { ...hit, summary: fakeSummarize({ startedAt: hit.startedAt, sets: hit.strength.sets,
      hr: null }, { profile: {}, rpe: null }) }, streams: null });
    return rows;
  };
  assert.deepEqual(await repairStrengthRecords({ db: race, settings: null }, deps), { repaired: 0 });
  assert.deepEqual(race.log, [hit.id], 'its transaction ran and wrote nothing');
  // stop() (a window that lost the lock) ends it before the first record; a failing record never stops the others
  const db2 = memoryDb([[hit, null], [{ ...hit, id: 'sb' }, null]]);
  assert.deepEqual(await repairStrengthRecords({ db: db2, settings: null }, { ...deps, stop: () => true }), { repaired: 0 });
  const errors = [];
  const flaky = { ...db2, rides: { ...db2.rides, rewrite: async (id, fn) => {
    if (id === hit.id) throw new Error('quota');
    return db2.rides.rewrite(id, fn);
  } } };
  assert.deepEqual(await repairStrengthRecords({ db: flaky, settings: null },
    { ...deps, onError: (err, id) => errors.push([id, err.message]) }), { repaired: 1 });
  assert.deepEqual(errors, [[hit.id, 'quota']]);
  assert.deepEqual(await repairStrengthRecords({}), { repaired: 0 }, 'no db: nothing to do');
  assert.deepEqual(await repairStrengthRecords({ db: { rides: { list: async () => { throw new Error('x'); },
    rewrite: async () => null } } }), { repaired: 0 });
});

test('repairable / repairedRecord: strength of the known format with sets only; the fresh copy decides', () => {
  const w = workout(T0);
  assert.equal(repairable(w), true);
  assert.equal(repairable({ ...w, source: 'sim' }), false, 'demo');
  assert.equal(repairable(ride(T0)), false, 'a ride');
  assert.equal(repairable({ ...w, strength: { ...w.strength, v: 2 } }), false, 'a newer format: never rewritten');
  assert.equal(repairable({ ...w, strength: { v: 1, sets: [] } }), false, 'nothing to rebuild from');
  assert.equal(repairable({ ...w, strength: null }), false);
  assert.equal(repairable({ id: 'x', kind: 'rowing', startedAt: T0, summary: {} }), false);
  const deps = { needs: () => false, summarize: () => assert.fail('never summarized') };
  assert.equal(repairedRecord(w, null, null, deps), null, 'a summary that agrees with its sets: nothing to do');
  const rebuilt = repairedRecord(w, null, { profile: { weightKg: 90 } }, { needs: () => true,
    summarize: (run, opts) => ({ run, opts }) });
  assert.equal(rebuilt.summary.run.sets, w.strength.sets);
  assert.equal(rebuilt.summary.run.pausedSec, 0);
  assert.equal(rebuilt.summary.run.elapsedSec, 1200);
  assert.equal(rebuilt.summary.run.hr, null);
  assert.equal(rebuilt.summary.opts.profile.weightKg, 78, 'the summary\'s weight before the settings\' one');
  assert.equal(rebuilt.summary.opts.rpe, null);
  assert.equal(isStrength(rebuilt), true);
  // a summary that kept no paused time hands over none (null): summarizeStrength works it out, never a made-up 0
  const rest = { ...w.summary };
  delete rest.pausedSec;
  const lost = repairedRecord({ ...w, summary: rest }, null, null, { needs: () => true, summarize: (run) => ({ run }) });
  assert.equal(lost.summary.run.pausedSec, null);
  const negative = repairedRecord({ ...w, summary: { ...w.summary, pausedSec: -5 } }, null, null,
    { needs: () => true, summarize: (run) => ({ run }) });
  assert.equal(negative.summary.run.pausedSec, 0, 'a kept value is never negative');
});

// The same rehearsal with F2's own needsRepair and summarizeStrength (js/train/strength-summary.js). Until F2's bodies
// are merged the S0 stubs never ask for a repair, so the test waits for them (it is reported as skipped, not passed).
const F2_READY = needsRepair(recalc15(workout(T0, { strap: true }), hrStreams(40), settings20())) === true;

test('with F2\'s summary code: a 1.5.0-recalculated workout is rebuilt exactly as its own summary was', {
  skip: F2_READY ? false : 'waits for F2\'s strength-summary.js (the S0 stub never asks for a repair)',
}, async () => {
  // a real library workout once F1's content is in (its sets are push-ups and squats, which Full body circuit has)
  const plan = strengthWorkoutById('st-full-body');
  const sample = workout(T0, { strap: true, rpe: 6 });
  const base = plan ? { ...sample, strength: { ...sample.strength, workout: plan } } : sample;
  const settings = settings20();
  // the record as 2.0 saves it: its summary made by summarizeStrength from its sets
  const original = repairedRecord(base, hrStreams(40), settings, { needs: () => true });
  assert.equal(needsRepair(original), false, 'a fresh summary agrees with its sets');
  const hit = recalc15(original, hrStreams(40), settings);
  assert.equal(needsRepair(hit), true, '1.5.0\'s ride summary does not');
  const db = memoryDb([[hit, hrStreams(40)]]);
  assert.deepEqual(await repairStrengthRecords({ db, settings, events: null }), { repaired: 1 });
  const fixed = db.rows.get(hit.id).ride;
  assert.equal(needsRepair(fixed), false);
  assert.deepEqual(fixed.summary, original.summary, 'the same summary as before the old app touched it');
  assert.deepEqual(summarizeStrength(
    { startedAt: base.startedAt, endedAt: base.endedAt, pausedSec: 0, elapsedSec: 1200, workout: base.strength.workout,
      sets: base.strength.sets, hr: hrStreams(40) }, { profile: { ...settings.profile, weightKg: 78 }, rpe: 6 }),
  original.summary, 'and the one summarizeStrength gives for the run');
  // a summary that kept no paused time: the rebuild works it out as summarizeStrength does for the record itself
  const noPause = { ...hit, summary: { ...hit.summary } };
  delete noPause.summary.pausedSec;
  const rebuilt = repairedRecord(noPause, hrStreams(40), settings);
  assert.equal(rebuilt.summary.pausedSec, summarizeStrength({ ...noPause, summary: undefined }).pausedSec);
});
