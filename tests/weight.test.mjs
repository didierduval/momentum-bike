// Weight control (UX_SPEC §7.68, ARCHITECTURE §10 D54): the weight log's record and its store, BMI and its WHO
// categories, the 7-day trend and the pace, the goal, the energy estimate, the waist; the date of birth and the one age
// rule (ageOn); the backup round trip; the unit words of the sheets; the page's helpers, its route and the Progress
// grid. Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BMI_HEALTHY, ENTRY_TIME_MAX, KCAL_PER_KG, WEIGHT_KV, WEIGHT_LIMITS, adultBmi, bmiCategory, bmiOf, bmr, cleanEntry,
  dayEnd, energyEstimate, entryId, goalStatus, graphData, healthyRange, latestWeighIn,
  profileWeightFromLog, projectedDate, restoredWeights, trendSeries, validateWeights, waistBand, waistRatio,
  weekWorkoutKcal, weightPace, withEntry,
} from '../js/core/weight.js';
import {
  DEFAULT_SETTINGS, ageOn, birthDateOrNull, effectiveMaxHr, maxHrSource, mergeSettings, parseIsoDate, patchSettings,
  validateWeightGoal,
} from '../js/core/settings.js';
import { createWeightStore, writeRestoredWeights } from '../js/data/weight-store.js';
import { buildBackup } from '../js/data/export.js';
import { validateBackup } from '../js/data/db.js';
import {
  birthRange, birthValueText, clockValue, dayTimeMs, feetInchesText, goalLine, heightWords, isoDay, isoDayText,
  lenLimits, lenText, massChangeText, massLimits, massText, paceChoices, paceText, parseFeetInches, signedMass,
} from '../js/ui/weight-sheets.js';
import { BMI_LINES, tickDate, tickLabel, yScale } from '../js/ui/weight-chart.js';
import { BMI_SCALE, LOG_SHOWN, chartInput, freshPace, logRows } from '../js/ui/views/weight.js';
import { scalePos } from '../js/ui/tracker-parts.js';
import { WEIGH_IN, RIDE_REMINDERS, weighInTexts } from '../js/ui/reminders.js';
import { statLinks } from '../js/ui/views/history.js';
import { heightText, hubSummaries, maxHrValueText, OPEN_PAGES, settingsRoute } from '../js/ui/views/settings.js';
import { ROUTES, parentHash, tabFor } from '../js/app.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 9, 8, 0).getTime();   // Wed 9 Dec 2026, 08:00 local
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const entry = (id, daysAgo, kg, waistCm = null) => ({ id, at: NOW - daysAgo * DAY, kg, waistCm });
/** A log of daily weigh-ins from `days` days ago to today, losing `perDay` kg a day from `start`. */
const log = (days, start = 80, perDay = 0.1) => validateWeights({
  entries: Array.from({ length: days + 1 }, (_, i) => entry(`w${i}`, days - i, start - perDay * i)) });

// ---- the record --------------------------------------------------------------------------------------------------

test('weight log: entries cleaned, one per id, oldest first, a newer format read-only, never throws', () => {
  assert.equal(WEIGHT_KV, 'weights');
  assert.deepEqual(cleanEntry({ id: 'a', at: NOW, kg: 78.12345, extra: 1 }), { id: 'a', at: NOW, kg: 78.123, waistCm: null });
  assert.deepEqual(cleanEntry({ id: 'b', at: NOW, waistCm: 86.04 }), { id: 'b', at: NOW, kg: null, waistCm: 86 });
  for (const bad of [null, [], { id: '', at: NOW, kg: 70 }, { id: 'x'.repeat(41), at: NOW, kg: 70 }, { id: 'a', at: 0, kg: 70 },
    { id: 'a', at: ENTRY_TIME_MAX, kg: 70 }, { id: 'a', at: NOW, kg: 29 }, { id: 'a', at: NOW, kg: 251 },
    { id: 'a', at: NOW, kg: null, waistCm: 39 }, { id: 'a', at: NOW }]) assert.equal(cleanEntry(bad), null, JSON.stringify(bad));
  const rec = validateWeights({ updatedAt: 5, entries: [entry('b', 1, 79), entry('a', 2, 80), entry('b', 0, 1), { id: 'c' }] });
  assert.deepEqual(rec.entries.map((e) => e.id), ['a', 'b']);
  assert.equal(rec.v, 1);
  assert.equal(rec.updatedAt, 5);
  assert.equal(rec.readOnly, undefined);
  assert.deepEqual(validateWeights('nope'), { v: 1, updatedAt: null, entries: [] });
  const newer = validateWeights({ v: 2, entries: [entry('a', 0, 70)] });
  assert.equal(newer.readOnly, true);
  assert.equal(newer.v, 2);
  const many = validateWeights({ entries: Array.from({ length: WEIGHT_LIMITS.entries + 3 }, (_, i) => entry(`e${i}`, 6000 - i, 70)) });
  assert.equal(many.entries.length, WEIGHT_LIMITS.entries);
  assert.equal(many.entries[0].id, 'e3', 'the newest kept');
});

test('weight log: ids, add / replace / remove, restore by merge or replace', () => {
  assert.match(entryId(NOW, () => 0.5), /^w[0-9a-z]+[0-9a-z]{4}$/);
  assert.notEqual(entryId(NOW, () => 0.1), entryId(NOW, () => 0.2));
  let rec = validateWeights(null);
  rec = withEntry(rec, entry('a', 2, 80));
  rec = withEntry(rec, entry('b', 1, 79.5));
  rec = withEntry(rec, { ...entry('a', 2, 80.4) });
  assert.deepEqual(rec.entries.map((e) => [e.id, e.kg]), [['a', 80.4], ['b', 79.5]]);
  rec = withEntry(rec, null, 'a');
  assert.deepEqual(rec.entries.map((e) => e.id), ['b']);
  const phone = validateWeights({ entries: [entry('a', 3, 80), entry('b', 2, 79)] });
  const file = { v: 1, entries: [entry('b', 2, 70), entry('c', 1, 78)] };
  assert.deepEqual(restoredWeights(phone, file, 'merge').entries.map((e) => [e.id, e.kg]), [['a', 80], ['b', 79], ['c', 78]],
    'merge keeps the phone\'s entries and adds the others');
  assert.deepEqual(restoredWeights(phone, file, 'replace').entries.map((e) => e.id), ['b', 'c']);
  assert.equal(restoredWeights(phone, null, 'replace'), null, 'a file without a log changes nothing');
  assert.equal(restoredWeights({ v: 9, entries: [] }, file), null, 'a newer log on the phone is never rewritten');
  assert.equal(restoredWeights(phone, { v: 9, entries: [] }), null);
});

test('the latest weigh-in is the profile weight (D54); waist-only entries never set it', () => {
  const rec = validateWeights({ entries: [entry('a', 3, 80), entry('b', 2, 79.2), entry('c', 1, null, 88)] });
  assert.equal(latestWeighIn(rec).id, 'b');
  assert.equal(profileWeightFromLog(rec, 75), 79.2);
  assert.equal(profileWeightFromLog(rec, 79.2), null, 'nothing to save');
  assert.equal(profileWeightFromLog(validateWeights(null), 75), null, 'an empty log sets nothing');
});

// ---- BMI ---------------------------------------------------------------------------------------------------------

test('BMI: kg / m², the WHO categories from the value rounded to 0.1, the healthy range for a height', () => {
  assert.equal(Math.round(bmiOf(78.4, 178) * 100) / 100, 24.74);
  assert.equal(bmiOf(78, null), null);
  const at = (bmi) => bmiCategory(bmi);
  assert.deepEqual([18.44, 18.45, 24.94, 24.95, 29.94, 29.95, 34.99, 39.95, 52].map(at),
    ['under', 'healthy', 'healthy', 'over', 'over', 'obese1', 'obese2', 'obese3', 'obese3']);
  assert.equal(at(-1), null);
  assert.deepEqual(healthyRange(178), { minKg: 58.6, maxKg: 78.9 });
  assert.equal(healthyRange(0), null);
  assert.deepEqual(BMI_HEALTHY, { min: 18.5, max: 24.9 });
  assert.equal(adultBmi({ birthDate: '2010-06-01', birthYear: 2010 }, NOW), false, '16: age charts, no category');
  assert.equal(adultBmi({ birthDate: '2008-12-09', birthYear: 2008 }, NOW), true, '18 today');
  assert.equal(adultBmi({}, NOW), true, 'unknown age: the adult categories');
});

// ---- the trend, the pace, the goal -------------------------------------------------------------------------------

test('trend: the mean of the last 7 days at each weigh-in; pace: the least-squares line over 4 weeks', () => {
  const rec = log(20);
  const s = trendSeries(rec);
  assert.equal(s.length, 21);
  assert.equal(s[0].avg, 80, 'the first weigh-in is its own mean');
  assert.ok(Math.abs(s[20].avg - (80 - 0.1 * 17)) < 1e-9, 'mean of the 7 days up to today');
  const pace = weightPace(rec);
  assert.ok(Math.abs(pace.perWeek + 0.7) < 1e-9);
  assert.ok(Math.abs(pace.kg - 78) < 1e-9, 'the line at the latest weigh-in');
  assert.equal(pace.n, 21);
  assert.equal(weightPace(log(5)), null, 'under 7 days apart: no pace');
  assert.equal(weightPace(validateWeights({ entries: [entry('a', 0, 70)] })), null);
  // the projection
  assert.ok(Math.abs(projectedDate(pace, 77.3, NOW).at - (NOW + 7 * DAY)) < 1000, 'a week at 0.1 kg a day');
  assert.deepEqual(projectedDate(pace, 78.02, NOW), { reached: true });
  assert.equal(projectedDate(pace, 85, NOW), null, 'heading away');
  assert.equal(projectedDate(pace, 77, NOW + 22 * DAY), null, 'a stale pace projects nothing');
  assert.equal(projectedDate({ ...pace, perDay: -0.01 }, 30, NOW), null, 'further than three years (4 800 days)');
  assert.equal(freshPace(rec, NOW).perWeek, pace.perWeek);
  assert.equal(freshPace(rec, NOW + 22 * DAY), null);
});

test('goal: by a pace or a date — what is left, the pace it asks, the safe-pace note, progress, late', () => {
  const rec = validateWeights({ entries: [entry('a', 0, 80)] });
  const byRate = goalStatus({ kg: 75, by: 'rate', rateKg: 0.5, fromKg: 82 }, rec, NOW);
  assert.equal(byRate.dir, 'lose');
  assert.equal(byRate.leftKg, 5);
  assert.equal(byRate.perWeek, 0.5);
  assert.ok(Math.abs(byRate.byAt - (NOW + 10 * 7 * DAY)) < 1);
  assert.equal(byRate.tooFast, false);
  assert.ok(Math.abs(byRate.progress - 2 / 7) < 1e-9);
  assert.ok(Math.abs(byRate.kcalPerDay - (0.5 * KCAL_PER_KG) / 7) < 1e-9);
  const fast = goalStatus({ kg: 75, by: 'rate', rateKg: 1 }, rec, NOW);
  assert.equal(fast.tooFast, true, 'faster than about 1 % of 80 kg a week');
  assert.equal(fast.safeKg, 0.8);
  const date = new Date(NOW + 10 * 7 * DAY);
  const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const byDate = goalStatus({ kg: 75, by: 'date', date: iso }, rec, NOW);
  assert.ok(byDate.perWeek > 0.49 && byDate.perWeek < 0.51, String(byDate.perWeek));
  assert.equal(byDate.byAt, dayEnd(iso));
  const late = goalStatus({ kg: 75, by: 'date', date: '2026-01-01' }, rec, NOW);
  assert.equal(late.late, true);
  assert.equal(late.perWeek, null);
  assert.equal(goalStatus({ kg: 80.05, by: 'rate', rateKg: 0.5 }, rec, NOW).dir, 'reached');
  assert.equal(goalStatus({ kg: 85, by: 'rate', rateKg: 0.25 }, rec, NOW).dir, 'gain');
  assert.equal(goalStatus({ kg: 75, by: 'rate', rateKg: 0.5 }, validateWeights(null), NOW), null, 'no weigh-in yet');
  assert.equal(goalStatus(null, rec, NOW), null);
});

test('goals.weight: validateWeightGoal keeps a sound goal, drops the rest; patchSettings replaces it whole', () => {
  assert.deepEqual(validateWeightGoal({ kg: 72, by: 'rate', rateKg: 0.5, date: '2027-01-01', fromKg: 80, fromAt: NOW }),
    { kg: 72, by: 'rate', date: null, rateKg: 0.5, fromKg: 80, fromAt: NOW });
  assert.deepEqual(validateWeightGoal({ kg: 72, by: 'date', date: '2027-06-01' }),
    { kg: 72, by: 'date', date: '2027-06-01', rateKg: null, fromKg: null, fromAt: null });
  for (const bad of [null, { kg: 20, by: 'rate', rateKg: 0.5 }, { kg: 72, by: 'rate', rateKg: 2 }, { kg: 72, by: 'date' },
    { kg: 72, by: 'date', date: '2027-02-30' }, { kg: 72, by: 'soon' }]) assert.equal(validateWeightGoal(bad), null);
  const set = mergeSettings({ goals: { weight: { kg: 72, by: 'rate', rateKg: 0.5 } } });
  assert.equal(set.goals.weight.kg, 72);
  const next = patchSettings(set, { goals: { weight: { kg: 70, by: 'date', date: '2027-06-01' } } });
  assert.deepEqual(next.goals.weight, { kg: 70, by: 'date', date: '2027-06-01', rateKg: null, fromKg: null, fromAt: null });
  assert.equal(patchSettings(next, { goals: { weight: null } }).goals.weight, null);
  assert.equal(DEFAULT_SETTINGS.goals.weight, null);
  assert.deepEqual(DEFAULT_SETTINGS.goals.weighIn, { days: [], time: '07:30' });
});

// ---- energy and the waist ----------------------------------------------------------------------------------------

test('energy: Mifflin–St Jeor, everyday life, the week\'s counted workouts (no demo, no older, no later)', () => {
  assert.equal(bmr({ kg: 80, heightCm: 180, age: 40, sex: 'male' }), 1730);
  assert.equal(bmr({ kg: 80, heightCm: 180, age: 40, sex: 'female' }), 1564);
  assert.equal(bmr({ kg: 80, heightCm: 180, age: 40 }), 1647, 'unknown sex: the average');
  assert.equal(bmr({ kg: 80, heightCm: 180, age: null }), null);
  const records = [
    { id: 'r1', kind: 'ride', startedAt: NOW - DAY, summary: { kcal: 600.4 } },
    { id: 'r2', kind: 'strength', startedAt: NOW - 6 * DAY, summary: { kcal: 200 } },
    { id: 'r3', kind: 'ride', startedAt: NOW - 8 * DAY, summary: { kcal: 900 } },
    { id: 'r4', kind: 'ride', startedAt: NOW - DAY, source: 'sim', summary: { kcal: 300 } },
    { id: 'r5', kind: 'ride', startedAt: NOW + DAY, summary: { kcal: 300 } },
  ];
  assert.deepEqual(weekWorkoutKcal(records, NOW), { kcal: 800, count: 2 });
  const profile = { birthDate: '1986-12-10', birthYear: 1986, heightCm: 180, sex: 'male', lifestyle: 'mixed' };
  const e = energyEstimate({ profile, kg: 80, now: NOW, weekKcal: 700 });
  assert.equal(e.bmr, 10 * 80 + 6.25 * 180 - 5 * 39 + 5, '39 until tomorrow');
  assert.equal(e.factor, 1.375);
  assert.equal(e.workouts, 100);
  assert.ok(Math.abs(e.total - (e.bmr * 1.375 + 100)) < 1e-9);
  assert.equal(energyEstimate({ profile: { heightCm: 180 }, kg: 80, now: NOW }), null, 'no age: no estimate');
});

test('waist: the ratio to the height and its bands (NICE: under 0.5, 0.5–0.59, 0.6 and over)', () => {
  assert.equal(waistRatio(86, 178), 86 / 178);
  assert.equal(waistRatio(86, null), null);
  assert.deepEqual([0.48, 0.494, 0.495, 0.59, 0.594, 0.595, 0.7].map(waistBand),
    ['ok', 'ok', 'raised', 'raised', 'raised', 'high', 'high']);
  assert.equal(waistBand(null), null);
});

test('graph data: the range\'s weigh-ins with the trend of the whole log, BMI, the band and the goal', () => {
  const rec = log(120);
  const g = graphData(rec, { range: '30d', now: NOW, heightCm: 178, goalKg: 70 });
  assert.equal(g.points.length, 31);
  assert.equal(g.to, NOW);
  assert.equal(g.from, NOW - 30 * DAY);
  assert.ok(g.points[0].avg < g.points[0].kg + 0.31 && g.points[0].avg > g.points[0].kg, 'a full week behind the first');
  assert.equal(g.points[0].bmi, bmiOf(g.points[0].kg, 178));
  assert.deepEqual(g.band, healthyRange(178));
  assert.equal(g.goalKg, 70);
  assert.equal(graphData(rec, { range: 'all', now: NOW }).points.length, 121);
  assert.equal(graphData(rec, { range: 'nope', now: NOW }).points.length, 91, 'an unknown range reads 90 days');
});

// ---- the date of birth and the age rule ---------------------------------------------------------------------------

test('ageOn: the exact age from the date of birth, else the birth year; a year argument keeps the year rule', () => {
  const p = { birthDate: '1981-12-10', birthYear: 1981 };
  assert.equal(ageOn(p, NOW), 44, 'the day before the birthday');
  assert.equal(ageOn(p, new Date(2026, 11, 10, 0, 1).getTime()), 45, 'the birthday itself');
  assert.equal(ageOn({ birthYear: 1981 }, NOW), 45, 'the year alone: this year minus it');
  assert.equal(ageOn(p, 2026), 45, 'a year: the birth-year rule');
  assert.equal(ageOn({}, NOW), null);
  assert.equal(ageOn({ birthDate: '2000-02-29', birthYear: 2000 }, new Date(2026, 1, 28, 12).getTime()), 25);
  assert.equal(ageOn({ birthDate: '2000-02-29', birthYear: 2000 }, new Date(2026, 2, 1, 12).getTime()), 26);
  assert.equal(effectiveMaxHr({ ...p, maxHr: null }, NOW), effectiveMaxHr({ birthYear: 1982, maxHr: null }, 2026),
    'the max heart rate takes the exact age (44, as a year rule gives for 1982)');
  assert.equal(maxHrSource({ ...p, maxHr: null }, NOW), 'age');
  assert.equal(maxHrValueText({ birthYear: 1981, maxHr: 190 }, NOW), '190 bpm');
});

test('the date of birth: a real day, migrated without inventing one; the year follows it', () => {
  assert.deepEqual(parseIsoDate('1981-03-14'), { y: 1981, m: 3, d: 14 });
  for (const bad of ['1981-02-30', '81-03-14', '1981-3-14', null, 19810314]) assert.equal(parseIsoDate(bad), null, String(bad));
  assert.equal(birthDateOrNull('1981-03-14', { min: 1900, max: 2020 }), '1981-03-14');
  assert.equal(birthDateOrNull('1881-03-14', { min: 1900, max: 2020 }), null);
  const old = mergeSettings({ profile: { birthYear: 1981 } });
  assert.equal(old.profile.birthDate, null, 'a 2.x year never becomes a made-up day');
  assert.equal(old.profile.birthYear, 1981);
  const dated = mergeSettings({ profile: { birthDate: '1981-03-14', birthYear: 1990 } });
  assert.equal(dated.profile.birthYear, 1981, 'the date wins');
  assert.equal(dated.profile.lifestyle, 'sit');
  assert.equal(mergeSettings({ profile: { lifestyle: 'feet' } }).profile.lifestyle, 'feet');
  assert.equal(mergeSettings({ profile: { lifestyle: 'couch' } }).profile.lifestyle, 'sit');
  const sums = hubSummaries({ settings: { profile: { birthDate: '1981-12-10', birthYear: 1981, weightKg: 80 } }, now: NOW });
  assert.match(sums.profile.text, /44 years/);
  assert.match(hubSummaries({ settings: { profile: { birthYear: 1981, weightKg: 80 } }, nowYear: 2026 }).profile.text, /45 years/);
});

// ---- the store and the backup ------------------------------------------------------------------------------------

function fakeKv(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { data, get: async (k, fb) => (data.has(k) ? structuredClone(data.get(k)) : fb),
    set: async (k, v) => { data.set(k, structuredClone(v)); } };
}

test('store: load and update through kv \'weights\', serialized, stamped, with a \'weights\' event', async () => {
  const kv = fakeKv({ weights: { v: 1, entries: [entry('a', 1, 80)] } });
  const events = [];
  const store = createWeightStore({ kv, emit: (type, p) => events.push([type, p.weights.entries.length]), now: () => 42 });
  assert.equal(store.get().entries.length, 0, 'empty until loaded');
  await store.load();
  assert.equal(store.get().entries.length, 1);
  await Promise.all([store.update((r) => withEntry(r, entry('b', 0, 79.5))), store.update((r) => withEntry(r, entry('c', 0.5, 79.8)))]);
  assert.deepEqual(kv.data.get('weights').entries.map((e) => e.id), ['a', 'c', 'b'], 'both writes kept');
  assert.equal(kv.data.get('weights').updatedAt, 42);
  assert.deepEqual(events, [['weights', 1], ['weights', 2], ['weights', 3]]);
  const ro = createWeightStore({ kv: fakeKv({ weights: { v: 7, entries: [] } }) });
  await assert.rejects(ro.update((r) => r), (e) => e.code === 'readonly');
  // a restore through the store
  const next = await writeRestoredWeights(store, { v: 1, entries: [entry('z', 9, 82)] }, 'merge');
  assert.deepEqual(next.entries.map((e) => e.id), ['z', 'a', 'c', 'b']);
  assert.equal(await writeRestoredWeights(store, null, 'merge'), null);
  assert.equal(await writeRestoredWeights(null, { entries: [] }, 'merge'), null);
});

test('backup: the weight log rides along when it has entries, and validateBackup hands it back', () => {
  const weights = validateWeights({ entries: [entry('a', 1, 80)] });
  const file = buildBackup({ settings: {}, rides: [], weights, exportedAt: NOW });
  assert.deepEqual(file.weights, weights);
  assert.equal('weights' in buildBackup({ settings: {}, rides: [], weights: validateWeights(null) }), false, 'an empty log stays out');
  assert.equal('weights' in buildBackup({ settings: {}, rides: [] }), false);
  const back = validateBackup(JSON.parse(JSON.stringify(file)));
  assert.deepEqual(back.weights, weights);
  assert.equal(validateBackup({ ...file, weights: 'x' }).weights, null);
});

// ---- the words of the sheets ---------------------------------------------------------------------------------------

test('units: kg or lb, cm or in, a height in feet and inches, typed heights read', () => {
  assert.equal(massText(78.44, 'metric'), '78.4 kg');
  assert.equal(massText(78.44, 'imperial'), '172.9 lb');
  assert.equal(massText(null, 'metric'), '--');
  assert.equal(massChangeText(-1.25, 'metric'), '−1.3 kg');
  assert.equal(massChangeText(0.4, 'metric'), '+0.4 kg');
  assert.equal(massChangeText(0.01, 'metric'), '0.0 kg');
  assert.equal(signedMass(-0.5, 'imperial'), '−1.1');
  assert.deepEqual(massLimits('metric'), { min: 30, max: 250 });
  assert.deepEqual(massLimits('imperial'), { min: 66.2, max: 551.1 });
  assert.equal(lenText(86, 'metric'), '86 cm');
  assert.equal(lenText(86.5, 'metric'), '86.5 cm');
  assert.equal(lenText(86.36, 'imperial'), '34.0 in');
  assert.deepEqual(lenLimits('imperial'), { min: 15.8, max: 78.7 });
  assert.equal(feetInchesText(70), '5 ft 10 in');
  assert.equal(heightWords(177.8, 'imperial'), '5 ft 10 in');
  assert.equal(heightWords(177.8, 'metric'), '178 cm');
  assert.equal(heightText(177.8, 'imperial'), '5 ft 10 in');
  const lim = { min: 48, max: 90 };
  for (const [text, v] of [["5'10", 70], ['5′ 10″', 70], ['5 ft 10 in', 70], ['5 10', 70], ['70', 70], ['6 ft', 72],
    ['5 11.6', 72]]) assert.equal(parseFeetInches(text, lim).value, v, text);
  assert.deepEqual(parseFeetInches('8 ft', lim), { value: 90, raw: 96, message: 'valid.high' });
  assert.equal(parseFeetInches('tall', lim).value, null);
  assert.equal(parseFeetInches('5 13', lim).value, null, 'inches stop at 11');
});

test('days and times: the date and time fields, the date of birth row, the goal\'s paces and line', () => {
  const at = new Date(2026, 2, 7, 6, 5).getTime();
  assert.equal(isoDay(at), '2026-03-07');
  assert.equal(clockValue(at), '06:05');
  assert.equal(dayTimeMs('2026-03-07', '06:05'), at);
  assert.equal(dayTimeMs('2026-02-30', '06:05'), null);
  assert.equal(dayTimeMs('2026-03-07', '25:00'), null);
  assert.equal(isoDayText('nope'), '--');
  assert.equal(birthValueText({ birthDate: null, birthYear: 1981 }), '1981');
  assert.equal(birthValueText({}), 'Not set');
  assert.match(birthValueText({ birthDate: '1981-03-14', birthYear: 1981 }), /1981/);
  assert.deepEqual(birthRange(NOW), { min: '1926-01-01', max: '2016-12-31' });
  assert.deepEqual(paceChoices('metric'), [0.25, 0.5, 0.75, 1]);
  assert.deepEqual(paceChoices('imperial').map((kg) => paceText(kg, 'imperial')),
    ['0.5 lb a week', '1 lb a week', '1.5 lb a week', '2 lb a week']);
  assert.equal(paceText(0.25, 'metric'), '0.25 kg a week');
  const rec = validateWeights({ entries: [entry('a', 0, 80)] });
  assert.match(goalLine(goalStatus({ kg: 75, by: 'rate', rateKg: 0.5 }, rec, NOW), 'metric'),
    /^5\.0 kg to lose: 0\.5 kg a week, until /);
  assert.equal(goalLine(goalStatus({ kg: 80, by: 'rate', rateKg: 0.5 }, rec, NOW), 'metric'), "You're at your goal. Keep it steady.");
  assert.equal(goalLine(null, 'metric'), '');
});

// ---- the page --------------------------------------------------------------------------------------------------------

test('page helpers: the log newest first with its changes, the BMI bar, the graph in the rider\'s unit', () => {
  const rec = validateWeights({ entries: [entry('a', 3, 80), entry('b', 2, 79.6, 88), entry('c', 1, null, 87.5),
    entry('d', 0, 79.9)] });
  const rows = logRows(rec, 'metric', NOW);
  assert.deepEqual(rows.map((r) => r.id), ['d', 'c', 'b', 'a']);
  assert.deepEqual(rows.map((r) => r.change), ['+0.3 kg', null, '−0.4 kg', null]);
  assert.equal(rows[1].title, 'Waist 87.5 cm');
  assert.equal(rows[2].title, '79.6 kg · Waist 88 cm');
  assert.match(rows[0].when, /^Today, /);
  assert.equal(LOG_SHOWN, 10);
  assert.equal(scalePos(15, BMI_SCALE), 0);
  assert.equal(scalePos(27.5, BMI_SCALE), 0.5);
  assert.equal(scalePos(55, BMI_SCALE), 1);
  assert.equal(scalePos(null, BMI_SCALE), null);
  const lb = chartInput(log(10), { range: '30d', mode: 'weight', units: 'imperial', now: NOW, heightCm: 178, goalKg: 70,
    adult: true });
  assert.equal(lb.mode, 'weight');
  assert.equal(lb.unit, 'lb');
  assert.ok(Math.abs(lb.goal - 154.32) < 0.01);
  assert.ok(Math.abs(lb.band.lo - 129.19) < 0.01);
  assert.match(lb.aria, /^Weight: 11 weigh-ins, the trend from 176\.4 lb to /);
  const bmi = chartInput(log(10), { range: '30d', mode: 'bmi', units: 'metric', now: NOW, heightCm: 178, goalKg: 70, adult: true });
  assert.equal(bmi.mode, 'bmi');
  assert.equal(bmi.goal, null);
  assert.deepEqual(bmi.band, { lo: 18.5, hi: 24.9 });
  assert.equal(chartInput(log(10), { range: '30d', mode: 'bmi', units: 'metric', now: NOW, heightCm: null, adult: true }).mode,
    'weight', 'no height: Weight');
  assert.equal(chartInput(log(10), { range: '30d', mode: 'weight', units: 'metric', now: NOW, heightCm: 178, adult: false }).band,
    null, 'no band under 18');
});

test('graph: nice y steps, dates under it, BMI limits', () => {
  const sc = yScale([78.2, 79.9, 70]);
  assert.ok(sc.lo < 70 && sc.hi > 79.9);
  assert.ok(sc.ticks.length >= 2 && sc.ticks.length <= 5, String(sc.ticks));
  assert.ok(sc.ticks.every((v) => Math.abs(v / sc.step - Math.round(v / sc.step)) < 1e-6));
  const flat = yScale([80, 80]);
  assert.ok(flat.hi - flat.lo >= 2, 'at least 2 units tall');
  assert.equal(yScale([]), null);
  assert.deepEqual(BMI_LINES, [18.5, 25, 30]);
  assert.equal(typeof tickDate(NOW, 30), 'string');
  assert.deepEqual([75, 77.5, 0.25, 80.00000001].map(tickLabel), ['75', '77.5', '0.25', '80'], 'labels exact, never rounded off');
});

test('the weigh-in reminder: the reminder sheet with its own key, words and file; no plans', () => {
  assert.equal(WEIGH_IN.key, 'weighIn');
  assert.equal(WEIGH_IN.plans, false);
  assert.equal(RIDE_REMINDERS.key, 'reminders');
  const texts = weighInTexts('https://example.org/momentum/#/weight');
  assert.equal(texts.title, 'Weigh-in · Momentum');
  assert.equal(texts.alarm, 'Time to weigh in');
  assert.match(texts.details, /https:\/\/example\.org\/momentum\//);
  for (const k of [WEIGH_IN.title, WEIGH_IN.lead, WEIGH_IN.file]) assert.equal(typeof EN[k], 'string', k);
});

test('route: #/weight is the Body tab (4.0); the grid links it; Settings opens height, age and weight', () => {
  assert.ok(ROUTES.includes('weight'));
  assert.equal(tabFor('weight'), '#/weight');
  assert.equal(parentHash({ route: 'weight' }), '#/today');
  assert.equal(statLinks([]).at(-1).href, '#/weight');
  assert.equal(OPEN_PAGES.height, 'profile');
  assert.deepEqual(settingsRoute({ open: 'height' }), { page: 'profile', open: 'height', redirect: null });
  const app = read('js/app.js');
  assert.match(app, /weight: '\.\/ui\/views\/weight\.js'/);
  assert.match(app, /ev\.on\('weights', \(p\) => \{/);
  const sw = read('sw.js');
  for (const f of ['css/weight.css', 'js/core/weight.js', 'js/data/weight-store.js', 'js/ui/weight-sheets.js',
    'js/ui/weight-chart.js', 'js/ui/views/weight.js']) assert.ok(sw.includes(`'./${f}'`), f);
  assert.match(read('index.html'), /<link rel="stylesheet" href="css\/weight\.css">/);
});

test('copy: every wgt. key in French and German, FR plurals with {n}; no literal kg or lb in the weight copy', () => {
  const keys = Object.keys(EN).filter((k) => k.startsWith('wgt.') || k === 'set.you.born' || k === 'set.you.born.help');
  assert.ok(keys.length > 120, String(keys.length));
  for (const k of keys) {
    for (const d of [FR, DE]) assert.equal(typeof d[k], 'string', k);
    assert.doesNotMatch(EN[k], /(^|[^A-Za-z])(kg|lb)s?(?![A-Za-z])/i, `${k}: units go through {unit}`);
  }
  assert.equal(FR['wgt.bmi.short'], 'IMC');
  assert.equal(DE['wgt.bmi.short'], 'BMI');
});

test('rangeGuard: the Save that sets a typo to the range\'s end only shows it; the next one keeps it', async () => {
  const { rangeGuard } = await import('../js/ui/weight-sheets.js');
  const g = rangeGuard();
  const kg = g.watch('kg');
  const waist = g.watch('waist');
  assert.equal(g.stop(), false, 'nothing shown: Save goes on');
  kg('valid.high');   // "784" set to 250 as the field loses focus to the Save tap
  assert.equal(g.stop(), true, 'that Save stops: the field shows the value and "That looks high — check it?"');
  assert.equal(g.stop(), false, 'the next Save keeps it');
  kg('valid.low');
  kg(null);   // fixed while typing
  assert.equal(g.stop(), false);
  waist('valid.high');
  kg(null);   // the other field's message stays
  assert.equal(g.stop(), true);
  const src = readFileSync(new URL('../js/ui/weight-sheets.js', import.meta.url), 'utf8');
  assert.equal(src.match(/const guard = rangeGuard\(\);/g)?.length, 2, 'the weigh-in sheet and the goal sheet');
  assert.equal(src.match(/onMessage: guard\.watch\('(kg|waist)'\)/g)?.length, 3, 'weight, waist, goal weight');
  assert.equal(src.match(/guard\.stop\(\)\) return;/g)?.length, 2, 'both Saves');
});
