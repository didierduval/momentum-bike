// 2.14.1 the laps of one ride: settings.ride.lapNext (the next ride's own rule, any half km / mi or whole minutes, or
// none) wins over Settings › Bike rides › Auto lap for that ride; RideRecorder.setAutoLap() changes it during the
// ride, the marks still counted from the ride start. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLapRule, lapDistIn, lapDistKm, lapMarks, lapNum, nextLapRule, sameLapRule, settingLapRule }
  from '../js/core/lap-rule.js';
import { autoLapEvery } from '../js/ui/views/ride-live.js';
import { patchSettings } from '../js/core/settings.js';
import { makeSettings, rig } from './recorder-rig.mjs';

const FAST = { cadence: 85, speed: 36 };   // 10 m per second: 1 km every 100 s

test('lap rule: cleaned, one of distance or time, the setting or the ride\'s own', () => {
  assert.equal(cleanLapRule(null), null);
  assert.equal(cleanLapRule('5 km'), null);
  assert.deepEqual(cleanLapRule({ km: 2.5 }), { km: 2.5, min: 0 });
  assert.deepEqual(cleanLapRule({ km: 2, min: 10 }), { km: 2, min: 0 }, 'a distance wins');
  assert.deepEqual(cleanLapRule({ min: 7.4 }), { km: 0, min: 7 });
  assert.deepEqual(cleanLapRule({ km: -1, min: 0 }), { km: 0, min: 0 }, 'none: no auto lap for this ride');
  assert.deepEqual(cleanLapRule({ km: 999 }), { km: 200, min: 0 });
  const s = makeSettings({ ride: { autoLapKm: 5 } });
  assert.deepEqual(settingLapRule(s), { km: 5, min: 0 });
  assert.deepEqual(nextLapRule(s), { km: 5, min: 0, own: false, from: 'setting' });
  assert.deepEqual(nextLapRule(makeSettings({ ride: { autoLapKm: 5, lapNext: { min: 3 } } })), { km: 0, min: 3, own: true, from: 'ride' });
  assert.ok(sameLapRule({ km: 5 }, { km: 5, min: 0 }));
  assert.ok(sameLapRule(null, { km: 0, min: 0 }));
  assert.ok(!sameLapRule({ km: 5 }, { min: 5 }));
});

test('lap rule: shown in the rider\'s unit, to the half; the first marks; the notes say 2.5 km', () => {
  assert.equal(lapDistIn(8.04672, 'imperial'), 5);
  assert.ok(Math.abs(lapDistKm(1.5, 'imperial') - 2.414016) < 1e-9);
  assert.equal(lapNum(5), '5');
  assert.equal(lapNum(2.5), '2.5');
  assert.deepEqual(lapMarks({ km: 2.5 }), ['2.5', '5', '7.5']);
  assert.deepEqual(lapMarks({ min: 10 }), ['10', '20', '30']);
  assert.deepEqual(lapMarks({ km: 0, min: 0 }), []);
  assert.equal(autoLapEvery({ autoLapKm: 2.5 }), '2.5 km');
  assert.equal(autoLapEvery({ autoLapKm: 8.04672 }, 'imperial'), '5 mi');
});

test('settings: lapNext is kept as a rule or null; a patch replaces it whole and null clears it', () => {
  assert.equal(makeSettings({}).ride.lapNext, null);
  assert.deepEqual(makeSettings({ ride: { lapNext: { km: 2.5, min: 9 } } }).ride.lapNext, { km: 2.5, min: 0 });
  assert.equal(makeSettings({ ride: { lapNext: 'junk' } }).ride.lapNext, null);
  const a = makeSettings({ ride: { autoLapKm: 5, lapNext: { km: 2.5, min: 0 } } });
  const b = patchSettings(a, { ride: { lapNext: { km: 0, min: 10 } } });
  assert.deepEqual(b.ride.lapNext, { km: 0, min: 10 }, 'replaced whole, not merged');
  assert.equal(b.ride.autoLapKm, 5, 'the setting stays');
  assert.equal(patchSettings(b, { ride: { lapNext: null } }).ride.lapNext, null);
});

test('recorder: the ride\'s own 2.5 km beats the 5 km setting; changed during the ride, from the next mark', () => {
  const r = rig({ settings: { ride: { autoLapKm: 5, lapNext: { km: 2.5, min: 0 } } } });
  r.run(560, FAST);   // 5.6 km
  assert.deepEqual(r.of('lap').map((l) => l.endIdx), [250, 500]);
  assert.deepEqual(r.rec.autoLap, { km: 2.5, min: 0 });
  assert.equal(r.rec.setAutoLap({ km: 0, min: 0 }), true, 'none for the rest of the ride');
  r.run(240, FAST);   // 8 km: no lap at 7.5 km
  assert.equal(r.of('lap').length, 2);
  assert.equal(r.rec.setAutoLap({ km: 2, min: 0 }), true);
  r.run(300, FAST);   // 11 km: the next marks of 2 km from the ride start: 10 km (8 km was passed before the change)
  assert.deepEqual(r.of('lap').map((l) => l.endIdx), [250, 500, 1000]);
  assert.deepEqual(r.rec.laps.map((l) => l.trigger ?? null), [null, 'distance', 'distance', 'distance']);
  assert.equal(r.rec.snapshot().rideSettings.autoLapKm, 2, 'the snapshot keeps the ride\'s rule');
  assert.equal(r.rec.setAutoLap('junk'), false);
});

test('recorder: a time rule for this ride only; no ride, no change', () => {
  const r = rig({ settings: { ride: { autoLapKm: 5, lapNext: { km: 0, min: 2 } } } });
  assert.equal(r.rec.setAutoLap({ min: 3 }), false, 'idle: the rule is set on Ride home instead');
  r.run(250, FAST);
  assert.deepEqual(r.of('lap').map((l) => [l.endIdx, l.trigger ?? null]), [[120, null], [240, 'time']]);
  assert.deepEqual(r.rec.laps.map((l) => l.trigger ?? null), [null, 'time', 'time']);
});
