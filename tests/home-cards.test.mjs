// Unit tests for js/ui/home-cards.js (UX §7.20, ARCHITECTURE §10 D16), run: node --test tests/home-cards.test.mjs.
// Last week's recap on Ride home: ISO week boundaries around Sunday 23:59 / Monday 00:00, the DST weeks, demo rides
// left out, heart rate weighted by moving time (or left out), the weekly-goal result, the coach line against the week
// before (more / less / about the same / first week), closing it for that week. The backup reminder: never backed up,
// an old backup with and without rides since, "Later" for 7 days, just backed up, never during a ride. Plus the kv
// memory, Settings' shared backup flow and the copy in UX_SPEC. Time zone pinned to Berlin before the modules load,
// so the DST weeks are real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.TZ = 'Europe/Berlin';
const HC = await import('../js/ui/home-cards.js');
const M = await import('../js/ride/metrics.js');
const { STRINGS } = await import('../js/ui/strings.js');
const { backupAllRides } = await import('../js/ui/views/settings.js');

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const DAY = 86_400_000;
const at = (y, mo, d, h = 18, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const NOW = at(2026, 11, 26, 9, 30);   // Thursday 26 Nov 2026: last week is Mon 16 – Sun 22 Nov
let nextId = 0;

/** A saved ride as the history list returns it (no streams); Sam rides the Toputure TEB6. */
function ride(startedAt, { min = 30, km = 10, hr = null, demo = false } = {}) {
  nextId += 1;
  return { id: `r${nextId}`, startedAt, source: demo ? 'sim' : 'bike', name: "Sam's evening ride",
    summary: { movingSec: min * 60, distanceM: km === null ? null : km * 1000, avgHr: hr } };
}

test('time zone is pinned for the DST weeks', () => {
  assert.equal(new Date(2026, 9, 25, 12).getTimezoneOffset(), -60);
  assert.equal(new Date(2026, 9, 24, 12).getTimezoneOffset(), -120);
  assert.equal(new Date(2026, 2, 29, 12).getTimezoneOffset(), -120);
});

// ---- last week's recap ------------------------------------------------------------------------------------------

test('lastWeekRecap: the last ISO week in Progress\'s numbers — rides, moving time, distance, goal, the week before', () => {
  const rides = [
    ride(at(2026, 11, 16, 7), { min: 40, km: 12 }),          // Monday of last week
    ride(at(2026, 11, 19, 18), { min: 50, km: 15.5 }),
    ride(at(2026, 11, 22, 20), { min: 70, km: 20 }),          // Sunday
    ride(at(2026, 11, 20, 18), { min: 45, demo: true }),      // a demo ride never counts
    ride(at(2026, 11, 24, 18), { min: 30 }),                  // this week
    ride(at(2026, 11, 10, 18), { min: 120 }),                 // the week before
  ];
  const r = HC.lastWeekRecap(rides, { now: NOW, weeklyMinutes: 150 });
  assert.equal(r.week, '2026-11-16');
  assert.equal(r.monday, at(2026, 11, 16, 0));
  assert.deepEqual([r.rides, r.movingSec, r.distanceM], [3, 160 * 60, 47_500]);
  assert.deepEqual([r.minutes, r.goal, r.met, r.prevMinutes], [160, 150, true, 120]);
  assert.deepEqual([r.trend, r.deltaMin], ['more', 40]);
  assert.equal(r.minutes, M.weekProgress(rides, 150, at(2026, 11, 18, 12)).minutes, 'the ring Progress showed that week');
  assert.deepEqual(HC.recapCopy(r), {
    title: 'Last week · 16–22 Nov',
    goal: 'Weekly goal met · 160 of 150 min',
    met: true,
    totals: '3 rides · 2 h 40 min · 47.5 km',
    coach: '40 min more than the week before. Keep it rolling.',
  });
  assert.equal(HC.recapCopy(r, { units: 'imperial' }).totals, '3 rides · 2 h 40 min · 29.5 mi');
  assert.equal(HC.recapCopy(null), null);
});

test('lastWeekRecap: null without a non-demo ride last week', () => {
  assert.equal(HC.lastWeekRecap([], { now: NOW }), null);
  assert.equal(HC.lastWeekRecap(null, { now: NOW }), null);
  const others = [ride(at(2026, 11, 18), { demo: true }), ride(at(2026, 11, 24)), ride(at(2026, 11, 12))];
  assert.equal(HC.lastWeekRecap(others, { now: NOW }), null, 'demo rides, this week and the week before only');
  assert.equal(HC.lastWeekRecap([ride(at(2026, 11, 18))], { now: Number.NaN }), null);
});

test('week boundaries: Sunday 23:59 still ends a week, Monday 00:00 starts the next', () => {
  const rides = [
    ride(at(2026, 11, 15, 23, 59), { min: 20 }),
    ride(at(2026, 11, 22, 23, 59), { min: 30 }),
    ride(at(2026, 11, 23, 0, 0), { min: 40 }),
  ];
  const sundayNight = HC.lastWeekRecap(rides, { now: at(2026, 11, 22, 23, 59) + 59_000 });
  assert.deepEqual([sundayNight.week, sundayNight.rides, sundayNight.minutes], ['2026-11-09', 1, 20]);
  const monday = HC.lastWeekRecap(rides, { now: at(2026, 11, 23, 0, 0) });
  assert.deepEqual([monday.week, monday.rides, monday.minutes], ['2026-11-16', 1, 30],
    'the Sunday 23:59 ride is last week; the Monday 00:00 one is this week');
  assert.equal(HC.recapCopy(monday).title, 'Last week · 16–22 Nov');
  assert.equal(HC.lastWeekRecap(rides, { now: at(2026, 11, 29, 23, 59) }).week, '2026-11-16', 'all week long');
  const next = HC.lastWeekRecap(rides, { now: at(2026, 11, 30, 0, 0) });
  assert.deepEqual([next.week, next.rides, next.minutes], ['2026-11-23', 1, 40]);
  assert.equal(HC.recapCopy(next).title, 'Last week · 23–29 Nov');
});

test('DST weeks: Berlin turns the clocks back on Sun 25 Oct 2026 and forward on Sun 29 Mar 2026', () => {
  const autumn = [
    ride(at(2026, 10, 19, 0, 0), { min: 30 }),
    ride(at(2026, 10, 25, 4, 0), { min: 30 }),                // after the change
    ride(at(2026, 10, 25, 23, 30), { min: 60 }),
    ride(at(2026, 10, 26, 0, 0), { min: 45 }),                // the next week
  ];
  const r = HC.lastWeekRecap(autumn, { now: at(2026, 10, 26, 0, 30) });
  assert.deepEqual([r.week, r.rides, r.minutes], ['2026-10-19', 3, 120]);
  assert.equal(HC.recapCopy(r).title, 'Last week · 19–25 Oct');
  const spring = HC.lastWeekRecap([ride(at(2026, 3, 23, 0, 0)), ride(at(2026, 3, 29, 23, 59))],
    { now: at(2026, 3, 30, 8) });
  assert.deepEqual([spring.week, spring.rides], ['2026-03-23', 2]);
  assert.equal(HC.recapCopy(spring).title, 'Last week · 23–29 Mar');
});

test('heart rate: weighted by moving time over the rides that have it, left out when none has', () => {
  const r = HC.lastWeekRecap([
    ride(at(2026, 11, 16), { min: 60, hr: 140 }),
    ride(at(2026, 11, 18), { min: 30, hr: 110 }),
    ride(at(2026, 11, 20), { min: 20 }),                       // no heart rate: not in the average
  ], { now: NOW });
  assert.equal(r.avgHr, 130);                                  // (60 × 140 + 30 × 110) / 90
  assert.equal(HC.recapCopy(r).totals, '3 rides · 1 h 50 min · 30.0 km · avg 130 bpm');
  const none = HC.lastWeekRecap([ride(at(2026, 11, 16), { min: 60 })], { now: NOW });
  assert.equal(none.avgHr, null);
  assert.equal(HC.recapCopy(none).totals, '1 ride · 1 h · 10.0 km');
  const odd = HC.lastWeekRecap([
    ride(at(2026, 11, 16), { min: 0, hr: 180 }),                // no moving time: weighs nothing
    ride(at(2026, 11, 17), { min: 30, hr: 0 }),                 // not a reading
    ride(at(2026, 11, 18), { min: 30, hr: 151.6 }),
  ], { now: NOW });
  assert.equal(odd.avgHr, 151.6);
  assert.match(HC.recapCopy(odd).totals, / · avg 152 bpm$/);
});

test('weekly goal: met or not, in whole minutes like the ring', () => {
  const met = HC.lastWeekRecap([ride(at(2026, 11, 17), { min: 160 })], { now: NOW, weeklyMinutes: 150 });
  assert.deepEqual([HC.recapCopy(met).goal, HC.recapCopy(met).met], ['Weekly goal met · 160 of 150 min', true]);
  const short = HC.lastWeekRecap([ride(at(2026, 11, 17), { min: 110 })], { now: NOW, weeklyMinutes: 150 });
  assert.deepEqual([HC.recapCopy(short).goal, HC.recapCopy(short).met], ['110 of 150 min', false]);
  const almost = ride(at(2026, 11, 17));
  almost.summary.movingSec = 160 * 60 - 1;
  const edge = HC.lastWeekRecap([almost], { now: NOW, weeklyMinutes: 160 });
  assert.deepEqual([edge.minutes, edge.met], [159, false], '159 min 59 s is 159 minutes');
  assert.equal(HC.lastWeekRecap([ride(at(2026, 11, 17))], { now: NOW }).goal, 150, 'the default weekly goal');
});

test('coach line: more, less, about the same, first week', () => {
  const coach = (rides) => HC.recapCopy(HC.lastWeekRecap(rides, { now: NOW })).coach;
  const last = (min) => ride(at(2026, 11, 18), { min });
  const before = (min) => ride(at(2026, 11, 11), { min });
  assert.equal(coach([last(130), before(100)]), '30 min more than the week before. Keep it rolling.');
  assert.equal(coach([last(100), before(150)]), '50 min less than the week before. Rest counts too.');
  assert.equal(coach([last(160), before(150)]), 'About the same as the week before. Steady does it.');
  assert.equal(coach([last(40)]), 'Your first week with Momentum. Good start.');
  assert.equal(coach([last(40), ride(at(2026, 11, 2), { demo: true })]), 'Your first week with Momentum. Good start.',
    'a demo ride before last week does not make it a second week');
  assert.equal(coach([last(95), ride(at(2026, 10, 28))]), '1 h 35 min more than the week before. Keep it rolling.',
    'a week off before last week: more than the week before');
});

test('recapTrend: "about the same" within 5 min, or 10 % of the week before when that is more', () => {
  assert.deepEqual(HC.recapTrend(55, 50), { trend: 'same', deltaMin: 5 });
  assert.deepEqual(HC.recapTrend(56, 50), { trend: 'more', deltaMin: 6 });
  assert.deepEqual(HC.recapTrend(110, 100), { trend: 'same', deltaMin: 10 });
  assert.deepEqual(HC.recapTrend(111, 100), { trend: 'more', deltaMin: 11 });
  assert.deepEqual(HC.recapTrend(270, 300), { trend: 'same', deltaMin: 30 });
  assert.deepEqual(HC.recapTrend(269, 300), { trend: 'less', deltaMin: 31 });
  assert.deepEqual(HC.recapTrend(3, 0), { trend: 'same', deltaMin: 3 });
  assert.deepEqual(HC.recapTrend(300, 10, true), { trend: 'first', deltaMin: 0 });
  assert.deepEqual(HC.recapTrend(Number.NaN, null), { trend: 'same', deltaMin: 0 });
  assert.deepEqual(HC.RECAP_SAME, { minutes: 5, share: 0.1 });
});

test('recapVisible: all week until closed for that week; never during a ride', () => {
  const r = HC.lastWeekRecap([ride(at(2026, 11, 18))], { now: NOW });
  assert.equal(HC.recapVisible(r), true);
  assert.equal(HC.recapVisible(r, { closedWeek: '2026-11-16' }), false, 'closed this week');
  assert.equal(HC.recapVisible(r, { closedWeek: '2026-11-09' }), true, 'closing an older recap hides nothing now');
  assert.equal(HC.recapVisible(r, { rideActive: true }), false);
  assert.equal(HC.recapVisible(null), false);
  const next = HC.lastWeekRecap([ride(at(2026, 11, 18)), ride(at(2026, 11, 25))], { now: at(2026, 11, 30, 7) });
  assert.equal(HC.recapVisible(next, { closedWeek: '2026-11-16' }), true, 'next Monday the new recap shows again');
});

// ---- the backup reminder ----------------------------------------------------------------------------------------

test('backupReminder: never backed up — due from the third non-demo ride', () => {
  const two = [ride(at(2026, 11, 1)), ride(at(2026, 11, 2)), ride(at(2026, 11, 3), { demo: true }),
    ride(at(2026, 11, 4), { demo: true })];
  assert.equal(HC.backupReminder({ rides: two, now: NOW }), null, 'two rides and two demo rides');
  const three = [...two, ride(at(2026, 11, 5))];
  const due = HC.backupReminder({ rides: three, now: NOW });
  assert.deepEqual(due, { kind: 'never', rides: 3, days: null });
  assert.deepEqual(HC.backupCopy(due), { title: 'Back up your activities',
    body: "They're only stored on this phone. Save a copy in case it's lost or reset." });
  assert.equal(HC.backupReminder({ now: NOW }), null);
  assert.equal(HC.backupCopy(null), null);
  assert.deepEqual(HC.BACKUP_RULES, { minRides: 3, minHealthDays: 7, maxAgeDays: 30, laterDays: 7, syncedDays: 7 });
});

test('backupReminder: an old backup with rides since is due; without new rides it is not', () => {
  const backedUp = at(2026, 10, 17, 21);                       // 40 calendar days before NOW
  const before = [ride(at(2026, 10, 10)), ride(at(2026, 10, 15)), ride(at(2026, 10, 17, 20))];
  const since = [ride(at(2026, 11, 2)), ride(at(2026, 11, 20))];
  const due = HC.backupReminder({ rides: [...before, ...since], lastBackupAt: backedUp, now: NOW });
  assert.deepEqual(due, { kind: 'old', rides: 2, days: 40 });
  assert.deepEqual(HC.backupCopy(due), { title: 'Time for a backup',
    body: "Your last backup was 40 days ago, and you've trained 2 times since." });
  assert.equal(HC.backupCopy({ kind: 'old', rides: 1, days: 31 }).body,
    "Your last backup was 31 days ago, and you've trained once since.");
  assert.equal(HC.backupReminder({ rides: before, lastBackupAt: backedUp, now: NOW }), null, 'nothing new since');
  assert.equal(HC.backupReminder({ rides: [...before, ride(at(2026, 11, 20), { demo: true })], lastBackupAt: backedUp,
    now: NOW }), null, 'only a demo ride since');
  const all = [...before, ...since];
  assert.equal(HC.backupReminder({ rides: all, lastBackupAt: at(2026, 10, 28, 8), now: NOW }), null, '29 days');
  assert.equal(HC.backupReminder({ rides: all, lastBackupAt: at(2026, 10, 27, 23, 59), now: NOW })?.days, 30);
});

test('backupReminder: "Later" hides it for 7 days; a fresh backup ends it; never during a ride', () => {
  const rides = [ride(at(2026, 11, 1)), ride(at(2026, 11, 2)), ride(at(2026, 11, 3))];
  assert.equal(HC.backupReminder({ rides, laterAt: NOW - 60_000, now: NOW }), null);
  assert.equal(HC.backupReminder({ rides, laterAt: NOW - 7 * DAY + 60_000, now: NOW }), null, 'a minute short of 7 days');
  assert.equal(HC.backupReminder({ rides, laterAt: NOW - 7 * DAY, now: NOW })?.kind, 'never', 'back after 7 days');
  const old = { rides: [...rides, ride(at(2026, 11, 25))], lastBackupAt: at(2026, 10, 2) };
  assert.equal(HC.backupReminder({ ...old, now: NOW })?.kind, 'old');
  assert.equal(HC.backupReminder({ ...old, laterAt: NOW - 2 * DAY, now: NOW }), null);
  assert.equal(HC.backupReminder({ rides, lastBackupAt: NOW, now: NOW }), null, 'just backed up');
  assert.equal(HC.backupReminder({ rides, lastBackupAt: NOW - 1000, now: NOW + 1000 }), null);
  assert.equal(HC.backupReminder({ rides, now: NOW, rideActive: true }), null);
});

test('calendarDays: calendar days in local time, across the DST changes', () => {
  assert.equal(HC.calendarDays(at(2026, 10, 1, 23, 30), at(2026, 10, 31, 0, 30)), 30, '29 days 2 hours of clock time');
  assert.equal(HC.calendarDays(at(2026, 3, 28, 12), at(2026, 3, 29, 12)), 1, 'a 23-hour day');
  assert.equal(HC.calendarDays(at(2026, 11, 26, 0, 1), at(2026, 11, 26, 23, 59)), 0);
  assert.equal(HC.calendarDays(NOW, at(2026, 11, 25, 23)), -1);
  assert.equal(HC.calendarDays(null, NOW), null);
  assert.equal(HC.calendarDays(NOW, 9e15), null, 'past the end of the Date range');
});

// ---- kv memory, the shared backup flow ----------------------------------------------------------------------------

test('readCardMemory: the kv dismissals; null when missing, malformed or unreadable', async () => {
  const store = new Map([['recapClosed', '2026-11-16'], ['backupLaterAt', NOW]]);
  const db = { kv: { get: async (key, fallback) => (store.has(key) ? store.get(key) : fallback) } };
  assert.deepEqual(await HC.readCardMemory(db), { recapClosed: '2026-11-16', backupLaterAt: NOW });
  const empty = { recapClosed: null, backupLaterAt: null };
  assert.deepEqual(await HC.readCardMemory({ kv: { get: async (key, fallback) => fallback } }), empty);
  assert.deepEqual(await HC.readCardMemory({ kv: { get: async () => { throw new Error('private mode'); } } }), empty);
  assert.deepEqual(await HC.readCardMemory({ kv: { get: async (key) => (key === 'recapClosed' ? 42 : 'soon') } }), empty);
  assert.deepEqual(await HC.readCardMemory(null), empty);
  assert.deepEqual(HC.CARD_KV, { recapClosed: 'recapClosed', backupLaterAt: 'backupLaterAt' });
});

test('backupAllRides: Settings\' backup — the .json download, then the date (which ends the reminder), then the toast', async () => {
  const calls = [];
  const ctx = {
    db: { exportBackup: async ({ now }) => {
      calls.push(['export', now]);
      return { app: 'momentum', schema: 2, exportedAt: now, settings: null, rides: [], streams: {} };
    } },
    saveSettings: async (patch) => { calls.push(['date', patch]); },
    ui: { toast: (text) => calls.push(['toast', text]) },
  };
  const save = (text, name, mime) => calls.push(['file', name, mime, JSON.parse(text).app]);
  await backupAllRides(ctx, { now: NOW, save });
  assert.deepEqual(calls, [
    ['export', NOW],
    ['file', 'momentum-backup-2026-11-26.json', 'application/json', 'momentum'],
    ['date', { data: { lastBackupAt: NOW } }],
    ['toast', 'Backup saved to Downloads.'],
  ]);
  const rides = [ride(at(2026, 11, 1)), ride(at(2026, 11, 2)), ride(at(2026, 11, 3))];
  assert.equal(HC.backupReminder({ rides, lastBackupAt: calls[2][1].data.lastBackupAt, now: NOW + 60_000 }), null);

  calls.length = 0;
  await assert.rejects(backupAllRides({ ...ctx, db: { exportBackup: async () => { throw new Error('quota'); } } },
    { now: NOW, save }), /quota/);
  assert.deepEqual(calls, [], 'nothing saved or announced when the backup cannot be built');
  const failing = { ...ctx, saveSettings: async () => { throw new Error('kv'); } };
  const warn = console.warn;
  console.warn = () => {};
  try {
    await backupAllRides(failing, { now: NOW, save });
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(calls.map((c) => c[0]), ['export', 'file', 'toast'], 'the file is saved even if the date is not');
});

test('one backup flow: Train runs Settings\' backupAllRides(); nothing is duplicated', () => {
  const home = read('js/ui/hub-cards.js');   // 3.0 (D46): the reminder is on Train
  const settings = read('js/ui/views/settings.js');
  assert.match(home, /import\('\.\/views\/settings\.js'\)/);
  assert.match(home, /backupAllRides\(ctx\)/);
  assert.doesNotMatch(home, /exportBackup|downloadText|backupFileName/);
  assert.equal(settings.match(/exportBackup\(/g)?.length, 1, 'Settings builds the backup in one place');
  assert.match(settings, /await backupAllRides\(ctx\);/, 'the Back up all rides row uses it too');
  assert.match(read('sw.js'), /'\.\/js\/ui\/home-cards\.js'/);
});

// ---- copy -----------------------------------------------------------------------------------------------------------

test('copy: the strings, word for word in UX_SPEC §9.2 (recap) and §9.12 (backup reminder), and §7.20 exists', () => {
  const ux = read('docs/UX_SPEC.md');
  const section = (from, to) => ux.slice(ux.indexOf(from), ux.indexOf(to, ux.indexOf(from) + 1));
  const s92 = section('\n### 9.2 Ride home', '\n### 9.3 ');
  const s912 = section('\n### 9.12 ', '\n### 9.13 ');
  const want = {
    'recap.title': 'Last week · {range}',
    'recap.close': "Close last week's recap",
    'recap.goalMet': 'Weekly goal met · {value} of {goal} min',
    'recap.goal': '{value} of {goal} min',
    'recap.totals': '{totals}[ · avg {bpm} bpm]',
    'recap.coach.more': '{time} more than the week before. Keep it rolling.',
    'recap.coach.less': '{time} less than the week before. Rest counts too.',
    'recap.coach.same': 'About the same as the week before. Steady does it.',
    'recap.coach.first': 'Your first week with Momentum. Good start.',
    'backup.nudge.title': 'Back up your activities',
    'backup.nudge.body': "They're only stored on this phone. Save a copy in case it's lost or reset.",
    'backup.nudge.oldTitle': 'Time for a backup',
    'backup.nudge.oldBody': "Your last backup was {days} days ago, and you've trained {n} times since.",
    'backup.nudge.oldBody.one': "Your last backup was {days} days ago, and you've trained once since.",
    'backup.nudge.go': 'Back up now',
  };
  for (const [key, text] of Object.entries(want)) {
    assert.equal(STRINGS[key], text, key);
    const deck = key.startsWith('recap.') ? s92 : s912;
    const plain = text.replace(/\[|\]/g, '');
    assert.ok(deck.includes(plain), `UX_SPEC ${key.startsWith('recap.') ? '§9.2' : '§9.12'} has "${plain}"`);
  }
  assert.equal(STRINGS['common.later'], 'Later');
  assert.match(ux, /\n### 7\.20 Weekly recap and backup reminder\n/);
  const rules = section('\n### 7.20 ', '\n## 8. ');
  for (const fact of ['3 non-demo rides', '30 days', '7 days', "kv 'recapClosed'", "kv 'backupLaterAt'"]) {
    assert.ok(rules.includes(fact), `§7.20 says ${fact}`);
  }
});

test('merge: with the bike connecting, connected or asleep the cards go after the bike card (Start ride on screen)', () => {
  const home = read('js/ui/views/ride-home.js');
  assert.match(home, /const COMPACT_KINDS = new Set\(\['connecting', 'ready', 'asleep'\]\);/);
  assert.match(home, /const cardsAnchor = \(\) => \(COMPACT_KINDS\.has\(s\.kind\) \? s\.card\.el : greetEl\);/);
  // 3.0 (D46): the recap and the backup reminder are Train's now (js/ui/hub-cards.js); the Bike page places Today's plan
  assert.match(home, /placeCard\('plan', m && buildPlanCard\(ctx, m, \{ track \}\), cardsAnchor\(\)\);/);
  assert.doesNotMatch(home, /buildRecap|buildBackup|lastWeekRecap|backupReminder/);
  assert.match(home, /if \(kindChanged\) moveCards\(\);/, 'a state change moves them');
  assert.doesNotMatch(home, /renderWeek|case 'weeklyGoal'/, '4.0.1: the week is Today\'s, Train\'s and Progress\'s');
  const hub = read('js/ui/hub-cards.js');
  assert.match(hub, /lastWeekRecap\(st\.records, \{ weeklyMinutes: ctx\.settings\?\.goals\?\.weeklyMinutes \}\)/);
  assert.match(hub, /backupReminder\(\{ rides: st\.records, lastBackupAt: ctx\.settings\?\.data\?\.lastBackupAt \?\? null,/);
});
