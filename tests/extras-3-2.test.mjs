// 3.2 extras (ARCHITECTURE §10 D48, UX_SPEC §7.61, §9.55): the planned days of the week strips, Do it again, the
// ready-made sessions, Settings › General › Activities and the families' colours (History's icons and calendar).
// Run: node --test tests/extras-3-2.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plannedWeek } from '../js/ui/up-next.js';
import { weekModel } from '../js/ui/views/ride-home.js';
import { recentPicks } from '../js/ui/do-again.js';
import { READY_SESSIONS, readySessions, readySessionsValid } from '../js/core/ready-sessions.js';
import { ACTIVITY_KINDS, activityOn, mergeSettings, patchSettings } from '../js/core/settings.js';
import { activitiesValueText } from '../js/ui/views/settings.js';
import { calendarCells, workoutRowModel } from '../js/ui/views/history.js';
import { strengthWorkoutById } from '../js/core/strength-library.js';
import { readyOutdoorById } from '../js/core/outdoor-workouts.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = (d, h = 18) => new Date(2026, 11, d, h).getTime();   // December 2026; Mon 7 … Sun 13
const NOW = at(8, 9);   // Tuesday 8 December
const rule = (days) => ({ start: '2026-11-30', freq: 'week', every: 1, days, monthBy: 'date', end: 'never', until: null,
  count: null });

test('planned days: the days of this week your plans hold something on; a paused plan or a gone item never', () => {
  const plans = [
    { id: 'mp-a', name: 'A', paused: false, createdAt: 1, updatedAt: 1, entries: [
      { id: 'e1', what: { type: 'strength', id: 'st-core-10' }, rule: rule(['TH']) },
      { id: 'e2', what: { type: 'strength', id: 'gone-one' }, rule: rule(['FR']) }] },
    { id: 'mp-b', name: 'B', paused: true, createdAt: 1, updatedAt: 1, entries: [
      { id: 'e1', what: { type: 'strength', id: 'st-7min' }, rule: rule(['SA']) }] },
  ];
  const ctx = { library: { get: () => ({ plans, workouts: [], combos: [], outdoor: [] }) }, settings: {} };
  assert.deepEqual([...plannedWeek(ctx, NOW)], ['2026-12-10']);
  assert.equal(plannedWeek({ library: { get: () => null }, settings: {} }, NOW).size, 0);
  const m = weekModel([], { now: NOW, planned: new Set(['2026-12-10', '2026-12-07']) });
  assert.deepEqual(m.days.map((d) => d.planned), [true, false, false, true, false, false, false]);
  const done = weekModel([{ id: 'r', kind: 'ride', startedAt: at(7), summary: { movingSec: 1800 } }],
    { now: NOW, planned: new Set(['2026-12-07']) });
  assert.equal(done.days[0].planned, false, 'a done day is no longer dashed');
});

test('ready-made sessions: valid, distinct, named in every language; those with a bike part left out without it', () => {
  assert.ok(readySessionsValid());
  assert.equal(new Set(READY_SESSIONS.map((s) => s.id)).size, READY_SESSIONS.length);
  for (const s of READY_SESSIONS) {
    for (const d of [EN, FR, DE]) assert.equal(typeof d[`rs.${s.id}.name`], 'string', s.id);
    for (const p of s.parts) {
      if (p.type === 'strength') assert.ok(strengthWorkoutById(p.id), p.id);
      if (p.wid) assert.ok(readyOutdoorById(p.wid), p.wid);
    }
  }
  assert.equal(readySessions().length, 5);
  assert.deepEqual(readySessions({ bikeOn: false }).map((s) => s.id), ['rs-walk-core', 'rs-run-yoga', 'rs-strength-stretch']);
});

test('Do it again: the last three different things, newest first; gone, demo and switched-off ones left out', () => {
  const core = strengthWorkoutById('st-core-10');
  const yoga = strengthWorkoutById('st-yoga-flow');
  const lookups = {
    strength: (id) => strengthWorkoutById(id),
    outdoor: (id) => readyOutdoorById(id),
    bike: (id) => (id === 'wo-steady' ? { id, name: 'Steady 30', steps: [] } : null),
  };
  const rec = (id, day, extra) => ({ id, startedAt: at(day), summary: {}, ...extra });
  const records = [
    rec('s1', 1, { kind: 'strength', strength: { workout: { id: 'st-core-10' } } }),
    rec('s2', 2, { kind: 'strength', strength: { workout: { id: 'st-core-10' } } }),
    rec('o1', 3, { kind: 'outdoor', outdoor: { sport: 'run', workout: { id: 'ow-tempo' } } }),
    rec('o2', 4, { kind: 'outdoor', outdoor: { sport: 'walk' } }),
    rec('r1', 5, { kind: 'ride', goal: { type: 'workout', workout: { id: 'wo-steady' } } }),
    rec('d1', 6, { kind: 'ride', source: 'sim' }),
    rec('y1', 7, { kind: 'strength', strength: { workout: { id: 'st-yoga-flow' } } }),
    rec('g1', 8, { kind: 'strength', strength: { workout: { id: 'gone' } } }),
  ];
  const picks = recentPicks(records, { lookups });
  assert.deepEqual(picks.map((p) => p.key), ['s:st-yoga-flow', 'b:wo-steady', 'f:walk']);
  assert.equal(picks[0].workout, yoga);
  const more = recentPicks(records, { lookups, limit: 10 });
  assert.deepEqual(more.map((p) => p.key), ['s:st-yoga-flow', 'b:wo-steady', 'f:walk', 'o:ow-tempo', 's:st-core-10']);
  assert.equal(more[4].workout, core);
  const noYoga = recentPicks(records, { lookups, settings: { activities: { yoga: false, bike: false } } });
  assert.deepEqual(noYoga.map((p) => p.key), ['f:walk', 'o:ow-tempo', 's:st-core-10']);
  const session = { id: 'cm-a', name: 'Mine', parts: [] };
  const part = rec('p1', 9, { kind: 'strength', strength: { workout: { id: 'st-core-10' } }, combo: { sid: 'cm-a' } });
  assert.deepEqual(recentPicks([part], { lookups, sessions: [session] }).map((p) => [p.kind, p.id]), [['session', 'cm-a']]);
  assert.deepEqual(recentPicks([{ ...part, startedAt: at(10) }, { ...rec('r2', 9, { kind: 'ride' }) }], { lookups })
    .map((p) => p.key), ['s:st-core-10', 'r'], 'a session no longer there: its part as itself');
});

test('Activities: every kind on unless switched off; a partial change keeps the others; the row\'s value', () => {
  assert.deepEqual(ACTIVITY_KINDS, ['bike', 'outdoor', 'machines', 'strength', 'stretch', 'mobility', 'yoga', 'pilates']);
  const s = mergeSettings({ activities: { yoga: false, bike: 'no' } });
  assert.deepEqual(s.activities, { bike: true, outdoor: true, machines: true, strength: true, stretch: true, mobility: true,
    yoga: false, pilates: true });
  const off = patchSettings(mergeSettings({ activities: { bike: false } }), { activities: { pilates: false } });
  assert.deepEqual([off.activities.bike, off.activities.pilates, off.activities.yoga], [false, false, true]);
  assert.equal(activityOn(off, 'pilates'), false);
  assert.equal(activityOn(null, 'yoga'), true);
  assert.equal(activitiesValueText(mergeSettings({}).activities), 'All');
  assert.equal(activitiesValueText(Object.fromEntries(ACTIVITY_KINDS.map((k) => [k, false]))), 'None');
  // 4.0.1 (D63): the bike and the machines are one row, on while either is
  const some = { ...mergeSettings({}).activities, strength: false, stretch: false, mobility: false, pilates: false };
  for (const machines of [{}, { bike: false }, { machines: false }]) {
    assert.equal(activitiesValueText({ ...some, ...machines }), 'Machines, Outside, Yoga');
  }
  assert.equal(activitiesValueText({ ...some, bike: false, machines: false }), 'Outside, Yoga');
  assert.equal(activitiesValueText({ ...mergeSettings({}).activities, bike: false }), 'All', 'every row is on');
});

test('the families: an outdoor day is a disc like a ride, a workout\'s square; row icons by kind and family', () => {
  const recs = [{ id: 'o', kind: 'outdoor', startedAt: at(3), outdoor: { sport: 'run' } },
    { id: 's', kind: 'strength', startedAt: at(4), strength: { workout: strengthWorkoutById('st-yoga-flow') } },
    { id: 'r', kind: 'ride', startedAt: at(5) }];
  const cells = calendarCells(at(1), recs, NOW);
  const day = (d) => cells.find((c) => !c.out && c.day === d);
  assert.deepEqual([day(3).cardio, day(3).workout, day(3).ride], [true, false, false]);
  assert.deepEqual([day(4).cardio, day(4).workout], [false, true]);
  assert.deepEqual([day(5).ride, day(5).cardio], [true, false]);
  const y = workoutRowModel(recs[1]);
  assert.deepEqual([y.icon, y.fam], ['yoga', 'body']);
  assert.equal(workoutRowModel(recs[0]).fam, 'cardio');
  const css = read('css/workouts.css');
  assert.match(css, /--fam-cardio: var\(--c-brand-text\)/);
  assert.match(css, /\.cal__day\.has-cardio::before \{ background: var\(--g-brand\); \}/);
  assert.match(css, /\.daystrip__day\.is-planned:not\(\.is-today\)/);
});

test('copy: §9.55 lists the 3.2 keys word for word; French and German have every one; §7.61 and D48 exist', () => {
  const ux = read('docs/UX_SPEC.md');
  const start = ux.indexOf('### 9.55 Do it again, ready-made sessions, Activities (3.2)');
  assert.ok(start > 0);
  const deck = ux.slice(start, ux.indexOf('\n### ', start + 10));
  const keys = Object.keys(EN).filter((k) => /^(again|rs|act)\./.test(k) || k.startsWith('set.activities'));
  assert.ok(keys.length >= 25, String(keys.length));
  for (const k of keys) {
    assert.ok(deck.includes(`| \`${k}\` | ${EN[k]} |`), `UX §9.55 has ${k}`);
    assert.equal(typeof FR[k], 'string', `fr ${k}`);
    assert.equal(typeof DE[k], 'string', `de ${k}`);
  }
  assert.match(ux, /\n### 7\.61 Planned days, Do it again, ready-made sessions, Activities, the families' colours \(3\.2/);
  assert.match(read('docs/ARCHITECTURE.md'), /\*\*D48 Planned days, Do it again, ready-made sessions, Activities/);
  for (const k of ['rel.r320.1', 'rel.r320.2', 'rel.r320.3']) for (const d of [EN, FR, DE]) assert.equal(typeof d[k], 'string', k);
  assert.equal(EN['hist.legend.ride'], 'Ride or outside');
});
