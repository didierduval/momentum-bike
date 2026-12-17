// 4.16.1, the activity list and the restore sheets: a row without its right column when the power is an estimate, the heart
// rate in every row's second line (A5), the running month against the same days of the month before (A14), and the honest
// words and the backup file before a "Replace" (A13).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const H = await import('../js/ui/views/history.js');
const S = await import('../js/ui/views/settings.js');
const { STRINGS: EN } = await import('../js/i18n/en.js');
const { t } = await import('../js/ui/strings.js');

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const at = (y, mo, d, h = 18, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
let nextId = 0;
const ride = (startedAt, min = 30, summary = {}, power = 'estimate') => ({ id: `r${nextId += 1}`, startedAt, source: 'bike', achievements: [],
  sources: { power, speed: 'bike', kcal: 'power' }, summary: { movingSec: min * 60, distanceM: min * 300, kcal: 300, avgPower: 150, ...summary } });

// ---- A5: the rows ------------------------------------------------------------------------------------------------

test('A5: estimated power has no right column, measured power keeps its watts', () => {
  assert.equal(H.rideKpi(ride(at(2026, 12, 17))), null);
  assert.deepEqual(H.rideKpi(ride(at(2026, 12, 17), 30, { avgPower: 163.4 }, 'bike')), { value: '163', unit: 'W', metric: 'avgPower' });
  assert.equal(H.rideKpi(ride(at(2026, 12, 17), 30, { avgPower: null, avgHr: 142, avgCadence: 80 })), null, 'the heart rate is in the second line');
});

test('A5: the heart rate of any kind of activity, nothing without one', () => {
  for (const kind of [undefined, 'strength', 'outdoor', 'machine']) assert.equal(H.rowHeartRate({ kind, summary: { avgHr: 141.6 } }), '142');
  for (const avgHr of [null, undefined, 0, NaN, '142']) assert.equal(H.rowHeartRate({ summary: { avgHr } }), null);
  assert.equal(H.rowHeartRate(null), null);
});

test('A5: PR and the goal are icons with words for screen readers, DEMO stays a word; names take two lines', () => {
  const src = read('js/ui/views/history.js');
  assert.match(src, /pr: \['badge--pr', 'cel\.pr\.over', 'trophy'\], goal: \['badge--goal', 'ach\.goal', 'target'\],\n {2}demo: \['badge--demo', 'hist\.demo'\] \}/);
  assert.match(src, /role: 'img', 'aria-label': t\(key\) \}, this\.icon\(ic\)\)/);
  assert.equal(src.match(/this\.rowName\(/g).length, 2, 'rides and every other kind draw the same name line');
  assert.equal(src.match(/this\.rowMeta\(/g).length, 2);
  assert.deepEqual([EN['cel.pr.over'], EN['ach.goal']], ['New personal best', 'Goal complete']);
  const css = read('css/app.css');
  assert.match(css, /\.ride-row__name > \.ride-row__title \{[^}]*-webkit-line-clamp: 2; white-space: normal;/);
  assert.match(css, /\.ride-row--wide > \.ride-row__main \{ grid-column: 2 \/ -1; \}/);
});

// ---- A14: the month card's line ------------------------------------------------------------------------------------

test('A14: sameTimeLastMonth: the same day and time, never past the end of that month', () => {
  assert.equal(H.sameTimeLastMonth(at(2026, 12, 17, 18, 42)), at(2026, 11, 17, 18, 42));
  assert.equal(H.sameTimeLastMonth(at(2027, 1, 1, 9)), at(2026, 12, 1, 9), 'over the new year');
  assert.equal(H.sameTimeLastMonth(at(2027, 3, 30, 9)), at(2027, 3, 1, 0), 'February has 28 days: all of it');
  assert.equal(H.sameTimeLastMonth(at(2026, 10, 26, 12)), at(2026, 9, 26, 12), 'across the clock change');
});

test('A14: the running month is compared with the same days, a finished one with the whole month', () => {
  const list = [1, 2, 3, 10, 20, 25].map((d) => ride(at(2026, 11, d))).concat([1, 2, 3].map((d) => ride(at(2026, 12, d))));
  const now = at(2026, 12, 3, 21);
  assert.deepEqual(H.monthCompare(list, now, now), { pct: 0, dir: 'up', key: 'hist.month.trendSoFar' }, 'equal first three days');
  assert.deepEqual(H.monthCompare(list, now, at(2027, 1, 5)), { pct: 50, dir: 'down', key: 'hist.month.trend' }, 'finished: 3 against 6 rides');
  const end = at(2027, 3, 31, 9);
  assert.equal(H.monthCompare([ride(at(2027, 2, 28)), ride(at(2027, 3, 2))], end, end).key, 'hist.month.trend', 'all of February');
});

test('A14: no line on the 1st when there is nothing to compare', () => {
  const december = Array.from({ length: 20 }, (_, i) => ride(at(2026, 12, i + 1)));
  const now = at(2027, 1, 1, 9);
  assert.equal(H.monthCompare(december, now, now), null, 'New Year: not "100% down"');
  assert.equal(H.monthCompare([...december, ride(at(2027, 1, 1, 8))], now, now), null, 'nothing on 1 December by 9 o’clock');
  assert.equal(H.monthCompare(december, now, at(2027, 1, 4)), null, 'a month that is still empty');
  assert.equal(H.monthCompare([], now, now), null);
});

test('A14: the words say what is compared, in three languages', async () => {
  const line = { pct: 18, month: 'October' };
  assert.equal(t('hist.month.trendSoFar', line), '18% vs the same days in October');
  const fr = (await import('../js/i18n/fr.js')).STRINGS['hist.month.trendSoFar'];
  const de = (await import('../js/i18n/de.js')).STRINGS['hist.month.trendSoFar'];
  assert.match(fr, /^\{pct\}\u00a0% vs les mêmes jours en \{month\}$/);
  assert.match(de, /^\{pct\}\s% vs\. dieselben Tage im \{month\}$/);
});

// ---- A13: Replace --------------------------------------------------------------------------------------------------

test('A13: the account is named only for somebody signed in who has given consent', () => {
  const ctx = (user, state) => ({ cloud: { auth: { user: () => user }, consent: { state: () => state } } });
  assert.equal(S.restoreReachesAccount(ctx({ id: 'u' }, 'given')), true);
  assert.equal(S.restoreReachesAccount(ctx({ id: 'u' }, 'withdrawn')), 'later', '4.17.1: when sync is on again');
  for (const c of [ctx(null, 'given'), ctx(null, 'withdrawn'), ctx({ id: 'u' }, 'ask'), ctx({ id: 'u' }, 'unknown'), {}, null]) {
    assert.equal(S.restoreReachesAccount(c), false);
  }
  const health = { health: { water: [] } };
  assert.equal(S.replaceWarnKey({}), 'restore.replaceWarn');
  assert.equal(S.replaceWarnKey(health), 'restore.replaceWarn.health');
  assert.equal(S.replaceWarnKey({}, true), 'restore.replaceWarn.account');
  assert.equal(S.replaceWarnKey(health, true), 'restore.replaceWarn.account.health');
  for (const b of [{}, health]) assert.match(t(S.replaceWarnKey(b, true)), /on all your devices and in your account first\.$/);
  assert.equal(S.replaceWarnKey({}, 'later'), 'restore.replaceWarn.later');
  assert.equal(S.replaceWarnKey(health, 'later'), 'restore.replaceWarn.later.health');
  for (const b of [{}, health]) assert.match(t(S.replaceWarnKey(b, 'later')), /on this phone first, and on your other devices once sync is on again\.$/);
});

test('A13: both sheets say it, and save a backup file before anything is deleted', () => {
  for (const [file, importCall] of [['js/ui/views/settings.js', 'importBackup(text'], ['js/ui/views/history.js', 'importBackup(backup']]) {
    const src = read(file);
    assert.match(src, /t\(replaceWarnKey\((checked|backup), restoreReachesAccount\((this\.)?ctx\)\)\)/, file);
    const save = src.indexOf("if (mode === 'replace') await backupAllRides(ctx);");
    const del = src.indexOf(importCall);
    assert.ok(save > 0 && del > save, `${file}: the file comes first`);
    assert.doesNotMatch(src.slice(save, del), /catch/, `${file}: a failed backup stops the restore`);
  }
});
