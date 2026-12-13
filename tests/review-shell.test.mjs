// Regression tests for the app-shell / PWA / screens review fixes (run: npm test): GitHub Pages .nojekyll (pwa-1),
// calibration "Apply to earlier rides" (stats-1), snapshot failures and the save-error dialog (data-1), the shared
// restore rule (data-2), backup built on tap (data-3), long-press text selection (ux-7), storage protection at launch
// (pwa-3), goal percent / week minutes / week aria (stats-4, -5, -7), the effort rating kept by "Resume ride" (ux-4),
// copy keys in strings.js (ux-22), the summary's Back-guard entry (lifecycle-2) and the dev seeder guard (pwa-6).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.TZ = 'Europe/Berlin';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = await import('../js/app.js');
const S = await import('../js/ui/views/settings.js');
const H = await import('../js/ui/views/history.js');
const P = await import('../js/ui/views/progress.js');
const charts = await import('../js/ui/charts.js');
const seed = await import('../dev/seed.js');
const { STRINGS, t } = await import('../js/ui/strings.js');
const { mergeSettings } = await import('../js/core/settings.js');
const { rpeLoad } = await import('../js/ride/metrics.js');

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

// ---- pwa-1: GitHub Pages must not run Jekyll ----------------------------------------------------------------------

test('pwa-1: an empty .nojekyll at the root (docs/ hold Liquid-breaking "{{" typedefs), documented in the README', () => {
  assert.equal(existsSync(join(ROOT, '.nojekyll')), true);
  assert.equal(statSync(join(ROOT, '.nojekyll')).size, 0);
  assert.match(read('docs/ARCHITECTURE.md'), /\{\{/, 'the reason it is needed');
  assert.match(read('README.md'), /\.nojekyll/);
  assert.match(read('.gitignore'), /^\.claude\/$/m, 'local tooling stays out of the published branch');
});

// ---- stats-1: Apply to earlier rides uses the value on the sheet ----------------------------------------------------

test('stats-1: applyCalibrationNow puts the calibration in ctx.settings before the recalculation reads it', async () => {
  const ctx = { settings: mergeSettings({ bike: { powerCalibration: 100 } }), saves: [] };
  ctx.saveSettings = (patch) => {   // like app.js: ctx.settings is replaced at once, the storage write lands later
    ctx.settings = mergeSettings({ ...ctx.settings, bike: { ...ctx.settings.bike, ...patch.bike } });
    ctx.saves.push(patch);
    return new Promise((resolve) => setTimeout(() => resolve(ctx.settings), 5));
  };
  assert.equal(S.applyCalibrationNow(ctx, 120), true);
  assert.equal(ctx.settings.bike.powerCalibration, 120, 'synchronously');
  const seen = [];
  const db = {
    rides: { list: async () => [{ id: 'r1' }, { id: 'r2' }], rewrite: async (id, fn) => fn({ id }, { t: [0, 1] }) },
  };
  const ids = await S.recalcAllRides(db, ctx.settings, {
    recompute: (ride, streams, settings) => {
      seen.push(settings.bike.powerCalibration);
      return { ride: { ...ride } };
    },
  });
  assert.deepEqual(ids, ['r1', 'r2']);
  assert.deepEqual(seen, [120, 120]);
  assert.equal(S.applyCalibrationNow(ctx, 120), false, 'already in use: no second save');
  assert.equal(S.applyCalibrationNow(ctx, null), false);
  assert.equal(ctx.saves.length, 1);
});

// ---- data-1: snapshot failures are not silent; the dialog only promises safety when it is true ---------------------

test('data-1: snapshot warning keys and the save-error dialog plan', () => {
  assert.equal(app.snapshotWarningKey(null), null);
  assert.equal(app.snapshotWarningKey({ code: 'quota' }), 'snapshot.quota');
  assert.equal(app.snapshotWarningKey({ code: 'failed' }), 'snapshot.failed');
  assert.equal(app.snapshotWarningKey(new Error('x')), 'snapshot.failed');
  assert.equal(app.snapshotWarningKey({ code: 'quota' }, { dbError: 'unavailable' }), null, 'the home banner says it');
  const safe = app.saveErrorDialog(true);
  assert.deepEqual([safe.body, safe.okText, safe.cancelText, safe.okIs], ['saveErr.body', 'saveErr.retry', 'saveErr.export', 'retry']);
  const unsafe = app.saveErrorDialog(false);
  assert.deepEqual([unsafe.body, unsafe.okText, unsafe.cancelText, unsafe.okIs, unsafe.focus],
    ['saveErr.bodyUnsafe', 'saveErr.export', 'saveErr.retry', 'export', 'ok']);
  assert.doesNotMatch(t('saveErr.bodyUnsafe'), /safe until then/);
  for (const k of ['snapshot.quota', 'snapshot.failed', 'saveErr.bodyUnsafe']) assert.equal(typeof STRINGS[k], 'string', k);
});

// ---- data-2: one restore rule for Settings and History -----------------------------------------------------------

test('data-2: Merge restores settings on a phone without real rides; Replace always', () => {
  const demo = { id: 'd', source: 'sim', startedAt: 1 };
  const real = { id: 'r', source: 'bike', startedAt: 2 };
  assert.equal(S.shouldRestoreSettings('replace', [real]), true);
  assert.equal(S.shouldRestoreSettings('merge', []), true, 'a new phone');
  assert.equal(S.shouldRestoreSettings('merge', [demo]), true, 'demo rides only (onboarding "Try a demo ride")');
  assert.equal(S.shouldRestoreSettings('merge', [demo, real]), false);
  assert.equal(S.shouldRestoreSettings('merge', null), false, 'rides unknown: keep this phone\'s settings');
  assert.equal(H.shouldRestoreSettings, S.shouldRestoreSettings, 'History uses the same rule');
  assert.equal(H.restoredSettings, S.restoredSettings, 'and the same settings helper');
  assert.equal(S.restoreToastKey({ restored: true, hadSettings: true }), 'restore.doneSettings');
  assert.equal(S.restoreToastKey({ restored: false, hadSettings: true }), 'restore.doneKept');
  assert.equal(S.restoreToastKey({ restored: false, hadSettings: false }), 'restore.done');
  assert.match(t('restore.doneSettings', { added: 3, skipped: 0 }), /^Restored: 3 added, 0 already here\. .*settings/);
  // 4.0: the toast names the health logs when the file brought some, whatever happened to the settings
  const res = { added: 3, skipped: 0, settings: {}, weights: null, health: null };
  assert.equal(S.restoreToast(res, true), t('restore.doneSettings', { added: 3, skipped: 0 }));
  assert.equal(S.restoreToast({ ...res, health: { water: {} } }, false),
    "Restored: 3 added, 0 already here. This phone's profile and settings were kept. Your health logs are in too.");
  assert.match(S.restoreToast({ ...res, settings: null, weights: {} }, false), /already here\. Your health logs are in too\.$/);
});

test('data-2: restoredSettings keeps this phone\'s devices, demo switch and last backup; rejects arrays', () => {
  const backup = { profile: { weightKg: 92, ftp: 250, birthYear: 1975, maxHr: 181 }, goals: { weeklyMinutes: 300 },
    bike: { powerCalibration: 115, level: 11, lastId: 'old', demo: true }, data: { lastBackupAt: 5 } };
  const fresh = mergeSettings({ onboarded: false });
  const out = S.restoredSettings(fresh, backup);
  assert.deepEqual([out.profile.weightKg, out.profile.ftp, out.profile.birthYear, out.profile.maxHr],
    [92, 250, 1975, 181]);
  assert.deepEqual([out.goals.weeklyMinutes, out.bike.powerCalibration, out.bike.level], [300, 115, 11]);
  assert.deepEqual([out.onboarded, out.bike.lastId, out.bike.demo], [true, null, false]);
  assert.equal(out.data.lastBackupAt, 5, 'a fresh phone takes the backup\'s date');
  const used = mergeSettings({ onboarded: true, data: { lastBackupAt: 9000 } });
  assert.equal(S.restoredSettings(used, backup).data.lastBackupAt, 9000);
  assert.equal(S.restoredSettings(used, []), null);
  assert.equal(S.restoredSettings(used, 'x'), null);
});

test('1.1: a restore onto a phone without a last backup takes the file\'s own date (backup reminder, UX §7.20)', () => {
  const day = 86_400_000;
  const fileAt = Date.UTC(2026, 9, 20);   // the file was made on 20 Oct; the backup before it was on 1 Sep
  const backup = { data: { lastBackupAt: Date.UTC(2026, 8, 1) } };
  const fresh = mergeSettings({ onboarded: false });
  assert.equal(S.restoredSettings(fresh, backup, fileAt).data.lastBackupAt, fileAt, 'not the 1 Sep inside the file');
  assert.equal(S.restoredSettings(fresh, { data: { lastBackupAt: null } }, fileAt).data.lastBackupAt, fileAt,
    'a first backup: the file\'s date, so no "Back up your rides" right after restoring every ride');
  const used = mergeSettings({ onboarded: true, data: { lastBackupAt: fileAt + day } });
  assert.equal(S.restoredSettings(used, backup, fileAt).data.lastBackupAt, fileAt + day, 'this phone\'s own date wins');
  for (const bad of [null, undefined, 0, -1, NaN, '2026-10-20']) {
    assert.equal(S.restoredSettings(fresh, backup, bad).data.lastBackupAt, Date.UTC(2026, 8, 1), String(bad));
  }
  for (const file of ['js/ui/views/settings.js', 'js/ui/views/history.js']) {
    assert.match(read(file), /restoredSettings\((?:S\(\)|ctx\.settings), res\.settings, res\.exportedAt\)/, file);
  }
});

// ---- data-3: the backup is built when "Back up all rides" is tapped, not when the menu opens ------------------------

test('data-3: History ⋯ opens without building the backup', () => {
  const src = read('js/ui/views/history.js');
  const open = src.slice(src.indexOf('  openMenu() {'), src.indexOf('  async prepareBackup() {'));
  assert.ok(open.length > 100, 'openMenu() found');
  assert.doesNotMatch(open, /prepareBackup\(|exportBackup\(/);
  assert.match(src, /userActivation/, 'an expired tap activation opens the "Backup ready" sheet');
  for (const k of ['backup.ready.title', 'backup.ready.body', 'backup.ready.share', 'backup.ready.download']) {
    assert.equal(typeof STRINGS[k], 'string', k);
  }
});

// ---- ux-7: long-press targets are not text-selectable -----------------------------------------------------------------

test('ux-7: [data-metric] and the paused-sheet grid opt out of text selection and the callout', () => {
  const css = read('css/app.css');
  const rule = css.match(/\[data-metric\], \.sofar \{([^}]*)\}/);
  assert.ok(rule, 'the rule exists');
  assert.match(rule[1], /user-select: none/);
  assert.match(rule[1], /-webkit-touch-callout: none/);
});

// ---- pwa-3: storage protection --------------------------------------------------------------------------------------

test('pwa-3: ask for storage protection at an installed Chromium launch only', () => {
  assert.equal(app.persistOnLaunch({ installed: true, chromium: true }), true);
  assert.equal(app.persistOnLaunch({ installed: false, chromium: true }), false);
  assert.equal(app.persistOnLaunch({ installed: true, chromium: false }), false, 'other browsers may prompt');
  assert.equal(app.persistOnLaunch({ installed: true, chromium: true, dbError: 'unavailable' }), false);
  assert.equal(typeof STRINGS['persist.denied'], 'string');
  assert.equal(typeof STRINGS['persist.deniedInstalled'], 'string');
  assert.match(read('js/app.js'), /appinstalled[\s\S]{0,200}askPersistence\('installed'\)/);
});

// ---- stats-4, stats-5, stats-7 ---------------------------------------------------------------------------------------

test('stats-4: the goal percent never reads 100 before the goal is met', () => {
  assert.equal(P.goalPct(99.5, false), 99);
  assert.equal(P.goalPct(99.4, false), 99);
  assert.equal(P.goalPct(100, true), 100);
  assert.equal(P.goalPct(133.2, true), 133);
  assert.equal(P.goalPct(42.6, false), 43);
  assert.equal(P.goalPct(null, false), 0);
  assert.equal(P.goalPct(-3, false), 0);
});

test('stats-5: the minutes-per-week chart floors like the ring and History', () => {
  assert.equal(charts.weekMinutes(82 + 35 / 60), 82);
  assert.equal(charts.weekMinutes(149.99), 149);
  assert.equal(charts.weekMinutes(82.99999999997), 83, 'float noise from summed zone minutes');
  assert.equal(charts.weekMinutes(0), 0);
  assert.equal(charts.weekMinutes(null), null);
});

test('stats-7: past weeks are not announced as "this week"', () => {
  const w = { minutes: 162, goal: 200 };
  assert.equal(H.weekGoalLabel(w, 'hist.week.this'), '162 of 200 min this week');
  assert.equal(H.weekGoalLabel(w, 'hist.week.last'), '162 of 200 min');
  assert.equal(H.weekGoalLabel(w, null), '162 of 200 min');
});

// ---- ux-4: "Resume ride" keeps the effort rating ----------------------------------------------------------------------

test('ux-4: resumeCarry keeps the rating (alone too) and applyCarry puts it back with its RPE load', () => {
  const auto = () => 'Evening ride';
  const ride = { startedAt: 1000, goal: null, name: 'Evening ride', notes: '', rpe: 6 };
  assert.deepEqual(app.resumeCarry(ride, auto), { startedAt: 1000, name: null, notes: null, rpe: 6 });
  assert.deepEqual(app.resumeCarry({ ...ride, rpe: null, name: 'Hills' }, auto),
    { startedAt: 1000, name: 'Hills', notes: null }, 'no rating: the old shape');
  assert.equal(app.resumeCarry({ ...ride, rpe: 0 }, auto), null);
  assert.equal(app.resumeCarry({ ...ride, rpe: 11 }, auto), null);
  assert.equal(app.resumeCarry({ ...ride, rpe: 4.5 }, auto), null);

  const noPower = { id: 'r1000', rpe: null, name: 'Evening ride', notes: '',
    summary: { movingSec: 1800, tss: null, load: null, loadSource: null } };
  app.applyCarry(noPower, { name: 'Hills', notes: 'ok', rpe: 8 });
  assert.deepEqual([noPower.rpe, noPower.name, noPower.notes], [8, 'Hills', 'ok']);
  assert.equal(noPower.summary.load, rpeLoad(8, 1800));
  assert.equal(noPower.summary.loadSource, 'rpe');

  const withPower = { rpe: null, summary: { movingSec: 1800, tss: 42, load: 42, loadSource: 'power' } };
  app.applyCarry(withPower, { rpe: 4 });
  assert.equal(withPower.rpe, 4);
  assert.deepEqual([withPower.summary.load, withPower.summary.loadSource], [42, 'power'], 'a power TSS wins');
  assert.equal(app.applyCarry(null, { rpe: 4 }), null);
});

// ---- ux-22: copy keys -------------------------------------------------------------------------------------------------

test('ux-22: every literal string key of the shell, Settings, Diagnostics, Onboarding, History and Progress exists', () => {
  const files = ['js/app.js', 'js/ui/views/settings.js', 'js/ui/views/diagnostics.js', 'js/ui/views/onboarding.js',
    'js/ui/views/history.js', 'js/ui/views/progress.js', 'js/ui/dom.js'];
  const keys = new Set();
  for (const f of files) {
    const src = read(f);
    assert.doesNotMatch(src, /PENDING_STRINGS|trWith|\btOr\(/, f);
    for (const m of src.matchAll(/\bt(?:Parts|List)?\(\s*'([A-Za-z0-9_.-]+)'/g)) keys.add(m[1]);
  }
  for (const k of ['hist.month.prev', 'hist.month.next', 'hist.menu', 'stepper.less', 'stepper.more', 'onb.stepOf',
    'restore.doneSettings', 'restore.doneKept', 'hist.week.goalAria', 'week.compact']) keys.add(k);
  assert.ok(keys.size > 250, `scanned ${keys.size} keys`);
  const missing = [...keys].filter((k) => typeof STRINGS[k] !== 'string');
  assert.deepEqual(missing, []);
  assert.equal(t('onb.stepOf', { n: 2, total: 3 }), 'Step 2 of 3');
  assert.equal(t('diag.log.paused', { n: 1 }), '1 new entry while paused');
  assert.equal(t('hist.month.prev', { month: 'October 2026' }), 'Previous month, October 2026');
});

// ---- lifecycle-2: the summary's Done steps back over the live ride's guard entry -----------------------------------------

test('lifecycle-2: routerState marks a replaced live-ride guard entry', () => {
  assert.deepEqual(app.routerState({ rideGuard: 'g1' }, 0, { overGuard: true }), { mDepth: 0, overRide: true });
  assert.deepEqual(app.routerState({ rideGuard: 'g1' }, 2, { overGuard: false }), { mDepth: 2 });
  assert.deepEqual(app.routerState({ mDepth: 1 }, 1, { overGuard: true }), { mDepth: 1 }, 'not a guard');
  assert.deepEqual(app.routerState({ overlay: 'ov-1' }, 0, { overGuard: true }), { mDepth: 0 });
  assert.deepEqual(app.routerState(null, 3, { overGuard: true }), { mDepth: 3 });
  assert.equal(app.isForeignState(app.routerState({ rideGuard: 'g' }, 0, { overGuard: true })), false,
    'still a router entry');
  const detail = read('js/ui/views/detail.js');
  assert.match(detail.slice(detail.indexOf('  done() {'), detail.indexOf('  back() {')), /overRide === true[\s\S]*back\(\)/);
  assert.match(read('js/ui/views/diagnostics.js'), /t\('diag\.back'\), \(\) => ctx\.router\.back\(\)/);
});

// ---- pwa-6: the published dev seeder cannot wipe a phone ---------------------------------------------------------------

test('pwa-6: the dev seeder refuses the app database, odd names and non-dev hosts', () => {
  assert.throws(() => seed.assertSeedTarget('momentum-bike', 'localhost'), /momentum-bike/);
  assert.throws(() => seed.assertSeedTarget('momentum-bike', null), /momentum-bike/);
  assert.throws(() => seed.assertSeedTarget('dev-x', 'user.github.io'), /localhost/);
  assert.throws(() => seed.assertSeedTarget('dev-x', '127.0.0.2'), /localhost/);
  assert.throws(() => seed.assertSeedTarget('../x', 'localhost'), /letters/);
  assert.doesNotThrow(() => seed.assertSeedTarget('dev-seed', 'localhost'));
  assert.doesNotThrow(() => seed.assertSeedTarget('dev-seed', '127.0.0.1'));
  assert.doesNotThrow(() => seed.assertSeedTarget('dev-seed', 'app.localhost'));
  assert.doesNotThrow(() => seed.assertSeedTarget('dev-seed', null), 'Node: no host to check');
  assert.equal(seed.isLocalDevHost('localhost.example.com'), false);
  assert.equal(seed.isLocalDevHost('[::1]'), true);
});
