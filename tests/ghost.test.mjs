// Unit tests for js/ride/ghost.js — race your past self (UX_SPEC §7.28, ARCHITECTURE §10 D24): tracks over moving
// time, ahead / behind, a crossing, the ghost ending first, pauses, imperial, a ghost without a distance stream, a
// deleted ghost, best-over-distance selection and the line, the stored result and its copy, the lead lines, and that
// the copy, the spec and the app shell carry the feature (run: npm test).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../js/ride/ghost.js';
import { summarize } from '../js/ride/metrics.js';
import { STRINGS, speech, t } from '../js/ui/strings.js';

const {
  LeadTracker, RACE_RULES, armedRace, bestOverDistance, canBeGhost, cutTrack, distanceAt, fmtGap, gapDistance,
  movingTrack, raceChipModel, raceDistanceText, raceDistances, raceResult, raceResultCopy, raceStatus, recentGhosts,
  splitTimes, splitsEntry, splitsFresh, storedRace, timeAt, usableTrack,
} = G;

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const close = (a, b, eps = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= eps, `${what} ${a} ≈ ${b}`);
const MI = 1609.344;

/**
 * 1 Hz Streams like the recorder writes them (TEB6: speed = cadence × 0.258): `kmh(i)` the speed of second i (0 =
 * stopped, cadence 0, the distance stays), `pauses` [[from, to)] wall-clock gaps that are not in the streams at all.
 */
function streamsOf(secs, kmh, { pauses = [], noDistance = false, noCadence = false } = {}) {
  const s = { t: [], power: [], cadence: [], speed: [], hr: [], distance: [], kcal: [], resistance: [] };
  let d = 0;
  let wall = 0;
  for (let i = 0; i < secs; i += 1) {
    for (const [from, to] of pauses) if (wall === from) wall = to;   // a pause: wall clock jumps, no samples
    const v = typeof kmh === 'function' ? kmh(i) : kmh;
    d += v / 3.6;
    s.t.push(wall);
    s.cadence.push(noCadence ? null : v > 0 ? v / 0.258 : 0);
    s.power.push(v > 0 ? 150 : 0);
    s.speed.push(v);
    s.hr.push(null);
    s.distance.push(noDistance ? null : d);
    s.kcal.push(i * 0.2);
    s.resistance.push(8);
    wall += 1;
  }
  if (noDistance) delete s.distance;
  return s;
}

const ride = (id, startedAt, distanceM, movingSec, extra = {}) => ({ id, startedAt, source: 'bike', name: 'Evening ride',
  summary: { distanceM, movingSec }, ...extra });

// ---- tracks -------------------------------------------------------------------------------------------------------

test('movingTrack: distance after each moving second; moving time as metrics.summarize() counts it (D6)', () => {
  const s = streamsOf(600, (i) => (i >= 100 && i < 130 ? 0 : 20));   // 30 s stopped without auto-pause: not moving
  const tr = movingTrack(s);
  assert.equal(tr.sec, 570);
  assert.equal(tr.sec, summarize(s).movingSec);
  assert.equal(tr.dist.length, 571);
  assert.equal(tr.dist[0], 0);
  close(tr.end, s.distance.at(-1), 1e-9, 'end');
  close(tr.dist[100], 100 * 20 / 3.6, 1e-9, 'before the stop');
  close(tr.dist[101], 101 * 20 / 3.6, 1e-9, 'the next moving second, after the stop (no distance meanwhile)');
  // random rides: the same moving seconds as the summary, a never-decreasing distance
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 20; k += 1) {
    const r = streamsOf(200 + Math.floor(rnd() * 400), () => (rnd() < 0.15 ? 0 : 5 + rnd() * 30));
    const tk = movingTrack(r);
    assert.equal(tk.sec, summarize(r).movingSec);
    for (let i = 1; i < tk.dist.length; i += 1) assert.ok(tk.dist[i] >= tk.dist[i - 1]);
  }
  // without cadence the moving rule falls back to power, then speed, as summarize() does
  const nc = streamsOf(120, (i) => (i < 60 ? 18 : 0), { noCadence: true });
  assert.equal(movingTrack(nc).sec, summarize(nc).movingSec);
  assert.equal(movingTrack(nc).sec, 60);
  // a corrupt dip never takes the track back
  const dip = streamsOf(10, 36);
  dip.distance[5] = 1;
  assert.deepEqual(movingTrack(dip).dist.slice(5, 8), [50, 50, 70]);
  for (const bad of [null, undefined, 'x', 3]) assert.equal(movingTrack(bad), null);
  assert.deepEqual(movingTrack({}), { dist: [0], sec: 0, end: 0 });
});

test('distanceAt / timeAt: interpolated within the second; a ghost that stopped stays where it stopped', () => {
  const tr = movingTrack(streamsOf(100, 36));   // 10 m/s
  assert.equal(distanceAt(tr, 0), 0);
  assert.equal(distanceAt(tr, -5), 0);
  close(distanceAt(tr, 10), 100);
  close(distanceAt(tr, 10.5), 105);
  close(distanceAt(tr, 100), 1000);
  close(distanceAt(tr, 500), 1000, 1e-9, 'after its end');
  assert.equal(timeAt(tr, 0), 0);
  close(timeAt(tr, 100), 10);
  close(timeAt(tr, 105), 10.5);
  close(timeAt(tr, 1000), 100);
  assert.equal(timeAt(tr, 1000.5), null, 'never got that far');
  assert.equal(timeAt(null, 5), null);
  assert.equal(distanceAt(null, 5), 0);
  // the first time it reached a distance, not the last (a stop on the way)
  const stop = movingTrack(streamsOf(30, (i) => (i < 10 ? 36 : i < 20 ? 0.5 : 36)));
  assert.ok(timeAt(stop, 100) <= 10.0001);
});

test('a ghost without a distance stream cannot be raced (no race, quietly)', () => {
  const none = movingTrack(streamsOf(600, 20, { noDistance: true }));
  assert.equal(none.end, 0);
  assert.equal(usableTrack(none), false);
  assert.equal(raceStatus(none, movingTrack(streamsOf(10, 20)), {}), null);
  assert.deepEqual(splitTimes(none), {});
  assert.equal(raceResult(none, movingTrack(streamsOf(10, 20)), { rideId: 'r1', distanceM: null }), null);
  assert.equal(canBeGhost(ride('r1', 1, 0, 600)), false, 'a ride without distance is never offered');
  assert.equal(canBeGhost(ride('r1', 1, null, 600)), false);
});

// ---- ahead, behind, the time gap ----------------------------------------------------------------------------------

test('ahead and behind at equal moving time, with the time gap (positive = ahead)', () => {
  const ghost = movingTrack(streamsOf(3600, 20));   // 20 km/h for an hour
  const faster = movingTrack(streamsOf(600, 22));
  const st = raceStatus(ghost, faster, { distanceM: null });
  assert.equal(st.phase, 'racing');
  assert.equal(st.atSec, 600);
  close(st.gapM, 600 * (22 - 20) / 3.6, 1e-6, 'gapM');      // 333.3 m ahead
  close(st.gapSec, 600 * 22 / 20 - 600, 1e-6, 'gapSec');    // the ghost needs 660 s for 3666.7 m: +60 s
  const slower = raceStatus(ghost, movingTrack(streamsOf(600, 18)), {});
  close(slower.gapM, -600 * 2 / 3.6, 1e-6);                  // 333.3 m behind
  close(slower.gapSec, 600 * 18 / 20 - 600, 1e-6);           // −60 s
  const level = raceStatus(ghost, movingTrack(streamsOf(600, 20)), {});
  close(level.gapM, 0, 1e-6);
  close(level.gapSec, 0, 1e-6);
  const start = raceStatus(ghost, movingTrack({ t: [], distance: [] }), {});
  assert.deepEqual([start.gapM, start.gapSec], [0, null], 'before either side has a distance');
});

test('the chip: "0.33 km ahead" + "+1:00", "0.33 km behind" + "−1:00", "Level" (UX §7.28)', () => {
  const ghost = movingTrack(streamsOf(3600, 20));
  const ahead = raceChipModel(raceStatus(ghost, movingTrack(streamsOf(600, 22)), {}));
  assert.deepEqual([ahead.look, ahead.icon, ahead.phase], ['ahead', 'arrow-up', 'racing']);
  assert.equal(t(ahead.main.key, ahead.main.params), '0.33 km ahead');
  assert.equal(ahead.aux.text, '+1:00');
  const behind = raceChipModel(raceStatus(ghost, movingTrack(streamsOf(600, 18)), {}));
  assert.deepEqual([behind.look, behind.icon], ['behind', 'arrow-down']);
  assert.equal(t(behind.main.key, behind.main.params), '0.33 km behind');
  assert.equal(behind.aux.text, '−1:00');
  const level = raceChipModel({ phase: 'racing', gapM: 4.9, gapSec: 0.8 });
  assert.deepEqual([level.look, level.icon, level.aux], ['level', null, null]);
  assert.equal(t(level.main.key), 'Side by side', 'never "Level": that word is the knob\'s');
  assert.equal(raceChipModel(null), null);
  // the brief's example numbers: 120 m ahead · +0:14 / 85 m behind · −0:09
  const ex = raceChipModel({ phase: 'racing', gapM: 120, gapSec: 14.2 });
  assert.equal(`${t(ex.main.key, ex.main.params)} · ${ex.aux.text}`, '0.12 km ahead · +0:14');
  const ex2 = raceChipModel({ phase: 'racing', gapM: -85, gapSec: -9.4 });
  assert.equal(`${t(ex2.main.key, ex2.main.params)} · ${ex2.aux.text}`, '0.09 km behind · −0:09');
  assert.equal(raceChipModel({ phase: 'racing', gapM: -85, gapSec: null }).aux, null, 'no time gap: none shown');
});

test('a crossing: behind, then ahead — the lead line comes once, after the first minute, at most once a minute', () => {
  const ghost = movingTrack(streamsOf(3600, 20));
  // slower for 5 min, then much faster
  const mine = (secs) => movingTrack(streamsOf(secs, (i) => (i < 300 ? 18 : 26)));
  const at = (secs) => raceStatus(ghost, mine(secs), {});
  assert.ok(at(300).gapM < 0);
  const cross = [...Array(1200).keys()].map((i) => i + 1).find((s) => at(s).gapM > 0);
  close(cross, 300 + 300 * 2 / 6 / 3.6 * 3.6, 1.01, 'crossing');   // 166.7 m behind at 26 vs 20 km/h → 100 s later
  const lead = new LeadTracker();
  const lines = [];
  for (let s = 1; s <= 900; s += 1) {
    const line = lead.step(at(s), s);
    if (line) lines.push([s, line]);
  }
  assert.equal(lines[0][1], 'behind');
  assert.ok(lines[0][0] >= RACE_RULES.firstVoiceSec, 'not in the first minute');
  assert.equal(lines[1][1], 'ahead');
  assert.ok(lines[1][0] > cross, 'once past the margin');
  assert.equal(lines.length, 2, 'one line per change of lead');
  assert.equal(speech('race.cue.ahead'), "You're ahead of your past self.");
  assert.equal(speech('race.cue.behind'), 'Your past self is ahead.');
  assert.equal(t('race.cue.ahead'), '', 'no toast');
});

test('LeadTracker: a margin against flip-flops, one line a minute, nothing after the race has an end', () => {
  const lead = new LeadTracker();
  const st = (gapM, phase = 'racing') => ({ phase, gapM });
  assert.equal(lead.step(st(50), 30), null, 'first minute');
  assert.equal(lead.step(st(50), 60), 'ahead');
  assert.equal(lead.step(st(50), 61), null, 'said already');
  assert.equal(lead.step(st(-9), 90), null, 'within the margin: no change');
  assert.equal(lead.step(st(-10), 100), null, 'behind now, but less than a minute since the last line');
  assert.equal(lead.step(st(-10), 120), 'behind');
  assert.equal(lead.step(st(30), 150), null);
  assert.equal(lead.step(st(-30), 170), null, 'back behind before the minute: nothing to say');
  assert.equal(lead.step(st(30), 185), 'ahead', 'the change held past the minute');
  assert.equal(lead.step(st(-80, 'stopped'), 400), null, 'the ghost stopped');
  assert.equal(lead.step(st(-80, 'done'), 400), null, 'the line was reached');
  assert.equal(lead.step(null, 400), null);
  assert.equal(new LeadTracker().step(st(5), 500), null, 'level: nobody leads');
});

// ---- pauses, the ghost ending first ------------------------------------------------------------------------------

test('pauses count for neither side: equal moving time, not wall-clock time', () => {
  const ghost = movingTrack(streamsOf(1200, 20, { pauses: [[300, 900]] }));   // a 10-min pause half-way
  const mine = movingTrack(streamsOf(600, 20, { pauses: [[100, 160]] }));
  assert.equal(ghost.sec, 1200);
  assert.equal(mine.sec, 600);
  const st = raceStatus(ghost, mine, {});
  close(st.gapM, 0, 1e-6, 'level at equal moving time');
  // stopped seconds inside a ride (auto-pause off) are not moving either
  const stops = movingTrack(streamsOf(660, (i) => (i < 300 || i >= 360 ? 20 : 0)));
  assert.equal(stops.sec, 600);
  close(raceStatus(ghost, stops, {}).gapM, 0, 1e-6);
});

test('the ghost ends before you: "Your past self stopped here", the final gap stays as it was', () => {
  const ghost = movingTrack(streamsOf(600, 20));   // a 10-min ride, 3333 m
  const at = (secs) => raceStatus(ghost, movingTrack(streamsOf(secs, 22)), {});
  const end = at(600);
  assert.equal(end.phase, 'stopped');
  const later = at(1500);
  assert.equal(later.phase, 'stopped');
  assert.equal(later.atSec, 600);
  close(later.gapM, end.gapM, 1e-9, 'frozen gap');
  close(later.gapM, 600 * 2 / 3.6, 1e-6);
  close(later.gapSec, 600 - (3333.333 / (22 / 3.6)), 1e-3, 'your time to its end vs its own');   // +54.5 s
  const m = raceChipModel(later);
  assert.deepEqual([m.phase, m.look, m.icon], ['stopped', 'ahead', 'flag']);
  assert.equal(t(m.main.key, m.main.params), '0.33 km ahead');
  assert.equal(t(m.aux.key), 'Your past self stopped here');
  // behind when it stopped
  const behind = raceStatus(ghost, movingTrack(streamsOf(900, 18)), {});
  assert.equal(behind.phase, 'stopped');
  close(behind.gapM, -600 * 2 / 3.6, 1e-6);
  close(behind.gapSec, 600 * 18 / 20 - 600, 1e-6);
  // you stop first: still racing, no end
  assert.equal(at(300).phase, 'racing');
});

// ---- imperial ------------------------------------------------------------------------------------------------------

test('imperial: distances in miles, gaps in the app\'s mi format', () => {
  const rides = [ride('a', 1, 21 * MI, 3600), ride('b', 2, 9000, 1500)];
  assert.deepEqual(raceDistances(rides, 'imperial').map((d) => d.n), [5, 10, 20]);
  assert.deepEqual(raceDistances(rides, 'imperial').map((d) => d.distanceM), [8046.72, 16093.44, 32186.88]);
  assert.deepEqual(raceDistances(rides, 'metric').map((d) => d.n), [5, 10, 20, 30]);
  const ex = raceChipModel({ phase: 'racing', gapM: 120, gapSec: 14 }, { units: 'imperial' });
  assert.equal(t(ex.main.key, ex.main.params), '0.07 mi ahead');
  assert.equal(raceChipModel({ phase: 'racing', gapM: 7, gapSec: 1 }, { units: 'imperial' }).look, 'level', '0.00 mi');
  assert.equal(raceChipModel({ phase: 'racing', gapM: 7, gapSec: 1 }).look, 'ahead', '0.01 km');
  assert.equal(raceDistanceText(16093.44, 'imperial'), '10 mi');
  assert.equal(raceDistanceText(10000, 'imperial'), '6.2 mi', 'another unit\'s distance');
  assert.equal(raceDistanceText(10000), '10 km');
  assert.deepEqual(gapDistance(-1609.344, 'imperial'), { text: '1.00 mi', zero: false });
});

// ---- which ghosts are offered ------------------------------------------------------------------------------------

test('the sheet offers distances some earlier non-demo ride reached, and the last 20 rides (never demo rides)', () => {
  const rides = [ride('a', 10, 12000, 2000), ride('demo', 20, 40000, 6000, { source: 'sim' }), ride('b', 5, 4000, 700)];
  assert.deepEqual(raceDistances(rides).map((d) => d.n), [5, 10], 'the demo ride\'s 40 km does not count');
  assert.deepEqual(raceDistances([]), []);
  const many = Array.from({ length: 30 }, (_, i) => ride(`r${i}`, 1000 + i, 5000 + i, 900));
  many.push(ride('demo', 5000, 9000, 900, { source: 'sim' }), ride('flat', 4000, 0, 900), ride('nostart', null, 5000, 900));
  const recent = recentGhosts(many);
  assert.equal(recent.length, RACE_RULES.recentRides);
  assert.deepEqual(recent.slice(0, 3).map((r) => r.id), ['r29', 'r28', 'r27'], 'newest first');
  assert.ok(!recent.some((r) => ['demo', 'flat', 'nostart'].includes(r.id)));
});

test('best over a distance: the fastest earlier ride to it (moving time when its stream first reached it)', () => {
  const fast10 = streamsOf(2400, (i) => (i < 1500 ? 25 : 10));   // fast start, slow finish
  const steady = streamsOf(2400, 21);                             // faster on average, slower to 10 km
  const tooShort = streamsOf(1000, 40);                           // quick, but only 11.1 km… and 30 s demo-free
  const rides = [ride('fast', 100, movingTrack(fast10).end, 2400), ride('steady', 200, movingTrack(steady).end, 2400),
    ride('short', 300, movingTrack(tooShort).end, 1000), ride('demo', 400, 20000, 2400, { source: 'sim' })];
  const splits = { fast: splitsEntry(rides[0], movingTrack(fast10)), steady: splitsEntry(rides[1], movingTrack(steady)),
    short: splitsEntry(rides[2], movingTrack(tooShort)), demo: { s: { 10000: 10 } } };
  close(splits.fast.s['10000'], 1440, 0.05, 'fast 10 km');    // 25 km/h → 10 km in 1440 s
  close(splits.steady.s['10000'], 1714.3, 0.05, 'steady');
  assert.equal(splits.short.s['30000'], undefined, 'never got that far');
  const best10 = bestOverDistance(rides, splits, 10000);
  assert.equal(best10.rideId, 'short', '40 km/h reaches 10 km first');
  close(best10.sec, 900, 0.05);
  const best5 = bestOverDistance(rides.filter((r) => r.id !== 'short'), splits, 5000);
  assert.equal(best5.rideId, 'fast');
  assert.equal(bestOverDistance(rides, splits, 30000), null);
  // a tie keeps the earlier ride; a ride below the distance or without splits is no candidate
  const tie = { a: { s: { 5000: 800 } }, b: { s: { 5000: 800 } } };
  assert.equal(bestOverDistance([ride('b', 2, 6000, 900), ride('a', 1, 6000, 900)], tie, 5000).rideId, 'a');
  assert.equal(bestOverDistance([ride('a', 1, 4000, 900)], tie, 5000), null);
  assert.equal(bestOverDistance([ride('a', 1, 6000, 900)], {}, 5000), null);
  assert.equal(bestOverDistance(rides, splits, null), null);
});

test('the split cache: an entry describes its ride until a recalculation changes the distance', () => {
  const r = ride('a', 1, 10234.56, 1800);
  const entry = splitsEntry(r, movingTrack(streamsOf(1800, 20.47)));
  assert.equal(entry.d, 10234.6);
  assert.equal(entry.n, 1800);
  assert.ok(splitsFresh(entry, r));
  assert.ok(splitsFresh(JSON.parse(JSON.stringify(entry)), r), 'after the kv round trip');
  assert.ok(!splitsFresh(entry, { ...r, summary: { distanceM: 10400, movingSec: 1800 } }));
  assert.ok(!splitsFresh(entry, { ...r, summary: { distanceM: 10234.56, movingSec: 1801 } }));
  assert.ok(!splitsFresh(null, r));
  assert.ok(!splitsFresh({ d: 10234.6, n: 1800 }, r), 'no splits');
  assert.deepEqual(Object.keys(splitTimes(movingTrack(streamsOf(3600, 30)))),
    ['5000', '8047', '10000', '16093', '20000', '30000']);
});

test('a deleted ghost (or a demo one) means no race; the race is independent of the ride goal', () => {
  const rides = [ride('r1', 1, 12000, 2000), ride('demo', 2, 9000, 900, { source: 'sim' })];
  assert.equal(armedRace({ rideId: 'gone', distanceM: null }, rides), null, 'deleted');
  assert.equal(armedRace({ rideId: 'demo', distanceM: null }, rides), null, 'never a demo ride');
  assert.equal(armedRace(null, rides), null);
  assert.equal(armedRace({ rideId: 'r1', distanceM: 3 }, rides), null, 'an invalid distance: no race');
  assert.deepEqual(armedRace({ rideId: 'r1', distanceM: 10000 }, rides).race, { rideId: 'r1', distanceM: 10000 });
  assert.equal(armedRace({ rideId: 'r1' }, rides).ghost.id, 'r1');
});

// ---- the line of a best-over-distance race -----------------------------------------------------------------------

test('best over a distance: the ghost waits at the line; reaching it shows "You 18:20 · best 18:42"', () => {
  const best = movingTrack(streamsOf(3600, (i) => (i < 1122 ? 32.0856 : 15)));   // 10 km in 18:42, then slower
  const line = cutTrack(best, 10000);
  close(line.sec, 1122, 0.01, 'its time to the line');
  assert.equal(line.end, 10000);
  assert.equal(distanceAt(line, 3000), 10000, 'it waits at the line');
  assert.equal(cutTrack(best, 200000), null);
  const mine = (secs, kmh) => movingTrack(streamsOf(secs, kmh));
  const racing = raceStatus(line, mine(600, 33), { distanceM: 10000 });
  assert.equal(racing.phase, 'racing');
  assert.ok(racing.gapM > 0);
  const done = raceStatus(best, mine(1300, 10000 / 1100 * 3.6), { distanceM: 10000 });   // the uncut track works too
  assert.equal(done.phase, 'done');
  close(done.you, 1100, 0.01);
  close(done.best, 1122, 0.01);
  close(done.gapSec, 22, 0.02);
  const m = raceChipModel(done);
  assert.deepEqual([m.phase, m.look, m.icon], ['done', 'ahead', 'flag']);
  assert.equal(t(m.main.key, m.main.params), 'You 18:20 · best 18:42');
  // slower: behind once the ghost has crossed, the result when you get there
  const slow = raceStatus(line, mine(1300, 30), { distanceM: 10000 });
  assert.equal(slow.phase, 'done');
  close(slow.gapSec, 1122 - 1200, 0.02);
  assert.equal(raceChipModel(slow).look, 'behind');
  const notYet = raceStatus(line, mine(1150, 30), { distanceM: 10000 });
  assert.equal(notYet.phase, 'racing');
  close(notYet.gapM, 1150 * 30 / 3.6 - 10000, 0.5, 'behind the waiting ghost');
  assert.ok(notYet.gapSec < 0);
  assert.equal(raceStatus(movingTrack(streamsOf(600, 20)), mine(60, 20), { distanceM: 10000 }), null, 'never reached it');
});

// ---- the stored result and its copy ---------------------------------------------------------------------------------

test('raceResult: { rideId, distanceM, gapM, gapSec, complete } to 0.1 m / 0.1 s', () => {
  const ghost = movingTrack(streamsOf(600, 20));
  const won = raceResult(ghost, movingTrack(streamsOf(900, 22)), { rideId: 'r1', distanceM: null, extra: 1 });
  assert.deepEqual(Object.keys(won), ['rideId', 'distanceM', 'gapM', 'gapSec', 'complete']);
  assert.equal(won.rideId, 'r1');
  assert.equal(won.distanceM, null);
  assert.equal(won.gapM, 333.3);
  assert.equal(won.gapSec, 54.5);
  assert.equal(won.complete, true);
  const early = raceResult(ghost, movingTrack(streamsOf(300, 18)), { rideId: 'r1', distanceM: null });
  assert.equal(early.complete, false, 'you stopped first');
  assert.equal(raceResult(ghost, movingTrack(streamsOf(300, 18)), null), null);
  assert.equal(raceResult(null, movingTrack(streamsOf(300, 18)), { rideId: 'r1', distanceM: null }), null);
  assert.deepEqual(storedRace(JSON.parse(JSON.stringify(won))), won, 'kv / backup round trip');
  assert.equal(storedRace({ rideId: 'r1', distanceM: null }), null, 'no gap: nothing to show');
  assert.equal(storedRace(null), null);
});

test('the result card copy: beat (time), behind (distance), level, a race you stopped first, the line', () => {
  const units = 'metric';
  const copy = (race, opts = {}) => {
    const c = raceResultCopy(race, { units, ...opts });
    return [c.outcome, t(c.title.key, c.title.params), c.sub ? t(c.sub.key, c.sub.params) : null, c.value];
  };
  const base = { rideId: 'r1', distanceM: null, complete: true };
  assert.deepEqual(copy({ ...base, gapM: 120, gapSec: 42.3 }),
    ['won', 'You beat your past self by 0:42', null, '0:42']);
  assert.deepEqual(copy({ ...base, gapM: 120, gapSec: null }),
    ['won', 'You beat your past self by 0.12 km', null, '0.12 km']);
  assert.deepEqual(copy({ ...base, gapM: -120, gapSec: -20 }),
    ['lost', '0.12 km behind your past self', null, '0.12 km']);
  assert.deepEqual(copy({ ...base, gapM: 3, gapSec: 0.4 }), ['level', 'Level with your past self', null, '--']);
  assert.deepEqual(copy({ ...base, complete: false, gapM: 250, gapSec: 40 }),
    ['ahead', '0.25 km ahead of your past self', null, '0.25 km']);
  assert.deepEqual(copy({ ...base, complete: false, gapM: -250, gapSec: -40 }).slice(0, 2),
    ['behind', '0.25 km behind your past self']);
  const ghost = ride('r1', Date.UTC(2026, 10, 18, 17, 12), 10420, 1930);
  assert.equal(copy({ ...base, gapM: 120, gapSec: 42 }, { ghost, day: 'Wed 18 Nov' })[2],
    'Your ride of Wed 18 Nov · 10.42 km · 32:10');
  const line = { rideId: 'r1', distanceM: 10000, complete: true };
  assert.deepEqual(copy({ ...line, gapM: 50, gapSec: 22 }, { you: 1100 }),
    ['won', 'You beat your past self by 0:22', 'Your best over 10 km · you 18:20 · best 18:42', '0:22']);
  assert.deepEqual(copy({ ...line, gapM: 0, gapSec: -23 }, { you: 1145 }).slice(0, 3),
    ['lost', '0:23 behind your past self', 'Your best over 10 km · you 19:05 · best 18:42']);
  assert.deepEqual(copy({ ...line, complete: false, gapM: -600, gapSec: -80 }).slice(0, 3),
    ['behind', '0.60 km behind your past self', 'Your best over 10 km']);
  assert.equal(copy({ ...line, distanceM: 16093.44, gapM: 5, gapSec: 9 }, { you: 1500, units: 'imperial' })[2],
    'Your best over 10 mi · you 25:00 · best 25:09');
  assert.equal(raceResultCopy(null), null);
});

test('fmtGap: "+0:14", "−0:09" (true minus), "0:00", hours', () => {
  assert.equal(fmtGap(14.2), '+0:14');
  assert.equal(fmtGap(-9.4), '−0:09');
  assert.equal(fmtGap(0.4), '0:00');
  assert.equal(fmtGap(-0.4), '0:00');
  assert.equal(fmtGap(3725), '+1:02:05');
  assert.equal(fmtGap(null), '--');
});

// ---- copy, spec and shell -------------------------------------------------------------------------------------------

test('copy: every race key the feature uses is in strings.js; no icon glyphs; the examples render', () => {
  const used = new Set();
  for (const f of ['js/ride/ghost.js', 'js/ui/race.js']) {
    for (const m of read(f).matchAll(/'((?:race|sr|explain)\.[A-Za-z0-9_.]+)'/g)) used.add(m[1]);
  }
  for (const k of ['race.cue.ahead', 'race.cue.behind', 'explain.race.title', 'explain.race.text', 'explain.race.how']) used.add(k);
  assert.ok(used.size >= 30, `found only ${used.size} keys`);
  const missing = [...used].filter((k) => typeof STRINGS[k] !== 'string');
  assert.deepEqual(missing, []);
  for (const [k, v] of Object.entries(STRINGS)) if (k.startsWith('race.')) assert.doesNotMatch(v, /[▲▼↑↓✓]/u, k);
  assert.equal(t('race.home.best', { distance: '10 km', time: '21:40' }), 'Race: your best over 10 km · 21:40');
  assert.equal(t('race.home.ride', { day: 'Wed 18 Nov', distance: '10.42 km' }), 'Race: your ride of Wed 18 Nov · 10.42 km');
  assert.equal(t('race.bestSub', { time: '21:40', day: 'Wed 18 Nov' }), 'Best 21:40 · Wed 18 Nov');
  assert.equal(t('goal.distance', { n: 10, units: 'imperial' }), '10 mi', 'the sheet\'s distance rows');
  assert.equal(t('race.result.best', { distance: '10 km' }), 'Your best over 10 km', 'the times are optional');
  assert.equal(t('sr.race', { text: '0.12 km ahead, +0:14' }), 'Race: 0.12 km ahead, +0:14');
});

test('spec and shell: UX §7.28, D24, the contract, PRECACHE and the hooks are there', () => {
  const ux = read('docs/UX_SPEC.md');
  assert.match(ux, /\n### 7\.28 Race your past self/);
  assert.match(ux, /#### 9\.3\.1 Race your past self/);
  assert.match(read('docs/ARCHITECTURE.md'), /\*\*D24 Race your past self \(1\.4\)\.\*\*/);
  const cc = read('docs/CONTRACT_CHANGES.md');
  assert.match(cc, /goals\.race/);
  assert.match(cc, /race: \{ rideId, distanceM, gapM, gapSec, complete \}/);
  const sw = read('sw.js');
  for (const f of ['./js/ride/ghost.js', './js/ui/race.js']) assert.ok(sw.includes(`'${f}'`), f);
  assert.match(read('js/app.js'), /initRace\(ctx\)/);
  assert.match(read('js/app.js'), /raceRecordFor\(ctx, ride, streams\)/);
  assert.match(read('js/ui/views/ride-home.js'), /raceToday\(/);
  assert.match(read('js/ui/views/ride-live.js'), /createRaceChip\(/);
  assert.match(read('js/ui/views/detail.js'), /raceResultCard\(/);
  assert.match(read('js/ui/views/detail.js'), /raceThisRide\(/);
  const css = read('css/app.css');
  const at = css.indexOf('17. 1.4 RACE YOUR PAST SELF');
  assert.ok(at > css.indexOf('14b. SHORT WINDOWS'), 'one block, after the short-window rules it overrides');
  const block = css.slice(at);
  const end = block.indexOf('\n/* ====', 10);
  assert.doesNotMatch(end > 0 ? block.slice(0, end) : block, /#[0-9a-fA-F]{3,8}\b|rgba?\(\d/, 'tokens only, no literal colours');
  for (const cls of ['.race ', '.race--ahead', '.race__aux', '.today__race', '.race-result', '.race-result__title']) {
    assert.ok(block.includes(cls), cls);
  }
});

test('the live chip\'s CSS: no clipped descenders; a narrow hero keeps its context beside the final gap', () => {
  const css = read('css/app.css');
  const block = css.slice(css.indexOf('17. 1.4 RACE YOUR PAST SELF'));
  const rule = (sel) => {
    const at = block.indexOf(`\n${sel} {`);
    assert.ok(at >= 0, `no rule ${sel}`);
    return block.slice(at, block.indexOf('}', at));
  };
  // the ellipsis parts clip whatever leaves their line box: "Side by side", "Your past self stopped here"
  for (const sel of ['.race__main', '.race__aux']) assert.match(rule(sel), /overflow: hidden/);
  const lh = Number(rule('.race').match(/line-height: ([\d.]+)/)?.[1]);
  assert.ok(lh >= 1.3, `.race line-height ${lh}`);
  // the end hides the hero's context only where the chip keeps its words (≥ 340 px) or shows a line result
  const at = block.indexOf('.hero__foot:has(> .race--end:not([hidden])) > .hero__ctx { display: none; }');
  assert.ok(at > 0, 'the end rule');
  assert.match(block.slice(block.lastIndexOf('@container', at), at), /^@container \(min-width: 340px\) \{\n\s*$/,
    'only inside @container (min-width: 340px)');
  assert.ok(block.includes('.hero__foot:has(> .race--done:not([hidden])) > .hero__ctx { display: none; }'));
  assert.match(read('js/ui/race.js'), /m\.phase === 'done' && 'race--done'/, 'race.js marks a reached line');
});
