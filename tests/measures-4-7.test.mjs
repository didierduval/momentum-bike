// Body measurements and the body-fat estimate (4.7.0, ARCHITECTURE §10 D70, docs/health/measures.md): how a measuring is
// checked, the waists of two logs read as one, the changes of 90 days, the equation against its check values, what an
// estimate still needs, under 18, the limits of its words, what BMI alone cannot say, the coach's summary, the words in
// three languages, the wiring and what the release ships. All people are made up.
// Run: node --test tests/measures-4-7.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PLACES, changeOf, cleanMeasure, fieldOf, measureRows, openPlaces, placesOf, valuesOf, waistsOf } from '../js/core/measures.js';
import { FAT_LIMITS, bmiCase, bodyFat, currentWeight, fatBand, fatChange, fatOf, weighInNear } from '../js/core/body-fat.js';
import { hasLog, summarize } from '../js/core/ai-summary.js';
import { FEATURES, featureById } from '../js/core/feature-map.js';
import { HEALTH_LOGS } from '../js/core/health-logs.js';
import { TODAY_TILES } from '../js/core/health-settings.js';
import { LIMITS, mergeSettings } from '../js/core/settings.js';
import { bmiOf, graphSpan, weighIns } from '../js/core/weight.js';
import { summaryLines, summaryText } from '../js/ai/summary-text.js';
import { RELEASES } from '../js/ui/release-log.js';
import { caseText, fatOfRider, pctText, placeText, sentence } from '../js/ui/measures-sheets.js';
import tile from '../js/ui/tiles/measures-tile.js';
import { tapeLine } from '../js/ui/tape-figure.js';
import { scalePos } from '../js/ui/tracker-parts.js';
import { lenLimits, lenText } from '../js/ui/weight-sheets.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 14, 9).getTime();
const ago = (days) => NOW - days * DAY;
const near = (a, b, by, msg) => assert.ok(Math.abs(a - b) <= by, `${msg ?? ''} ${a} is not ${b} ± ${by}`);
const measure = (days, values) => cleanMeasure({ id: `m${days}`, at: ago(days), ...values });
const weigh = (days, kg, waistCm = null) => ({ id: `w${days}`, at: ago(days), kg, waistCm });
const log = (...entries) => ({ v: 1, entries: entries.sort((a, b) => a.at - b.at) });
const MAN = Object.freeze({ sex: 'male', birthDate: '1986-03-01', birthYear: 1986, heightCm: 178, heightSet: true, weightKg: 78 });
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

// ---- the log -------------------------------------------------------------------------------------------------------

test('a measuring: each place in its range and to the millimetre, null where no tape went, at least one place', () => {
  assert.deepEqual(cleanMeasure({ id: 'm1', at: 1000.4, waistCm: 88.04, armCm: 33.26, note: 'x' }),
    { id: 'm1', at: 1000, waistCm: 88, chestCm: null, armCm: 33.3, hipsCm: null, thighCm: null, calfCm: null, neckCm: null });
  for (const place of PLACES) {
    const key = fieldOf(place);
    const { min, max } = LIMITS[key];
    const at = (v) => cleanMeasure({ id: 'x', at: 1, [key]: v })?.[key] ?? null;
    assert.deepEqual([at(min), at(max), at(min - 0.1), at(max + 0.1)], [min, max, null, null], `${place}: ${min}–${max}`);
  }
  assert.equal(cleanMeasure({ id: 'x', at: 1, waistCm: 39, chestCm: '95' }), null, 'nothing in range: no measuring');
  assert.equal(cleanMeasure({ id: 'x', at: 1 }), null);
  assert.equal(cleanMeasure({ id: '', at: 1, waistCm: 80 }), null);
  assert.equal(cleanMeasure({ id: 'x', waistCm: 80 }), null);
  assert.equal(cleanMeasure(null), null);
});

test('waists: the weigh-ins and the measurings read as one list, the measuring last at the same moment', () => {
  const weights = log(weigh(100, 80, 91), weigh(40, 79), weigh(5, 78, 88.5));
  const measures = [measure(60, { waistCm: 90 }), measure(30, { chestCm: 101 }), measure(5, { waistCm: 88 })];
  const waists = waistsOf(weights, measures);
  assert.deepEqual(waists.map((w) => [w.cm, w.log]), [[91, 'weights'], [90, 'measures'], [88.5, 'weights'], [88, 'measures']]);
  assert.equal(waists.at(-1).id, 'm5');
  assert.deepEqual(valuesOf('chest', weights, measures).map((x) => x.cm), [101], 'the other places live in one log');
  assert.deepEqual(waistsOf(null, undefined), [], 'nothing logged, or logs that did not open');
  assert.deepEqual(waistsOf(weights, null).length, 2, 'an older phone has the weight log alone');
  assert.deepEqual(placesOf(weights, measures), ['waist', 'chest']);
});

test('the change of a place: from the first value of the last 90 days to the newest', () => {
  const values = [{ at: ago(120), cm: 95 }, { at: ago(80), cm: 90.4 }, { at: ago(30), cm: 89 }, { at: ago(1), cm: 88.1 }];
  assert.deepEqual(changeOf(values, NOW), { cm: -2.3, since: ago(80) });
  assert.equal(changeOf(values.slice(0, 2), NOW), null, 'one value in the 90 days: nothing to compare');
  assert.equal(changeOf(values.slice(0, 1), NOW), null);
  assert.equal(changeOf([], NOW), null);
});

test('the log: newest first, a weigh-in with a waist stands in it, one without does not', () => {
  const rows = measureRows(log(weigh(10, 78, 88), weigh(3, 77.5)), [measure(20, { waistCm: 89, armCm: 33 }), measure(1, { neckCm: 38 })]);
  assert.deepEqual(rows.map((r) => [r.log, r.values.map((v) => `${v.place} ${v.cm}`).join(', ')]),
    [['measures', 'neck 38'], ['weights', 'waist 88'], ['measures', 'waist 89, arm 33']]);
  assert.equal(rows[1].entry.kg, 78, 'the row carries its entry, for the weigh-in sheet');
  assert.deepEqual(measureRows(undefined, undefined), []);
});

test('the sheet: waist, chest and arm stand open, and what was measured last time', () => {
  assert.deepEqual(openPlaces(null), ['waist', 'chest', 'arm']);
  assert.deepEqual(openPlaces(measure(1, { neckCm: 38, waistCm: 88 })), ['waist', 'chest', 'arm', 'neck']);
});

// ---- the equation ---------------------------------------------------------------------------------------------------

test('body fat: the check values of the equation (docs/health/measures.md)', () => {
  for (const [sex, age, heightCm, kg, waistCm, fatKg, pct, error] of [
    ['male', 40, 178, 78, 88, 18.492, 23.7, 3], ['male', 40, 178, 78, 82, 16.170, 20.7, 3],
    ['male', 25, 180, 90, 84, 19.631, 21.8, 3], ['male', 50, 175, 95, 108, 30.224, 31.8, 3],
    ['female', 38, 166, 62, 74, 21.417, 34.5, 4], ['female', 55, 162, 80, 95, 34.814, 43.5, 3],
  ]) {
    const r = fatOf({ sex, age, heightCm, kg, waistCm });
    const who = `${sex} ${age}, ${heightCm} cm, ${kg} kg, waist ${waistCm}`;
    near(r.fatKg, fatKg, 0.0005, who);
    near(r.pct, pct, 0.05, who);
    near(r.fatKg + r.restKg, kg, 1e-9, `${who}: fat and the rest are the weight`);
    assert.equal(r.error, error, `${who}: give or take`);
  }
});

test('body fat: no result without a value, for another sex, or outside of 3–65 %', () => {
  const p = { sex: 'male', age: 40, heightCm: 178, kg: 78, waistCm: 88 };
  for (const key of Object.keys(p)) assert.equal(fatOf({ ...p, [key]: null }), null, key);
  assert.equal(fatOf({ ...p, sex: 'other' }), null);
  assert.equal(fatOf(), null);
  assert.equal(fatOf({ ...p, waistCm: 45 }), null, 'a waist that cannot be this body\'s');
  assert.equal(fatOf({ ...p, kg: 40, waistCm: 160 }), null);
});

test('its words: from the whole number the page shows', () => {
  const at = (sex, list) => list.map((v) => fatBand(v, sex));
  assert.deepEqual(at('male', [11.4, 11.5, 24.4, 24.5, 29.4, 29.5]), ['low', 'ok', 'ok', 'raised', 'raised', 'high']);
  assert.deepEqual(at('female', [24.4, 24.5, 35.4, 35.5, 41.4, 41.5]), ['low', 'ok', 'ok', 'raised', 'raised', 'high']);
  assert.deepEqual([FAT_LIMITS.male, FAT_LIMITS.female], [{ ok: 12, raised: 25, high: 30 }, { ok: 25, raised: 36, high: 42 }]);
  assert.deepEqual([fatBand(20, null), fatBand(null, 'male'), fatBand(NaN, 'male')], [null, null, null]);
});

test('the weight of a waist: the nearest weigh-in within 30 days; today\'s weight never comes from the start value', () => {
  const weights = log(weigh(100, 82), weigh(70, 81), weigh(50, 80), weigh(3, 78), weigh(2, null, 88));
  const nearest = (at) => weighInNear(weighIns(weights), at)?.kg ?? null;
  assert.deepEqual([nearest(ago(62)), nearest(ago(58)), nearest(ago(60)), nearest(NOW)], [81, 80, 81, 78], 'as near: the earlier one');
  assert.deepEqual([nearest(ago(131)), nearest(ago(130))], [null, 82], '31 days away, 30 days away');
  assert.equal(nearest(ago(-28)), null, 'after the last one, too');
  assert.equal(weighInNear([], NOW), null);
  assert.deepEqual(currentWeight(weights, { weightKg: 90 }), { kg: 78, at: ago(3) });
  assert.deepEqual(currentWeight(log(), { weightKg: 90 }), { kg: 90, at: null });
  assert.equal(currentWeight(log(), { weightKg: 75 }), null, 'the 75 kg the app starts with are nobody\'s weight');
  assert.equal(currentWeight(null, {}), null);
});

// ---- the estimate ----------------------------------------------------------------------------------------------------

test('what an estimate needs: the waist first, then exactly what is missing', () => {
  const weights = log(weigh(3, 78));
  const measures = [measure(1, { waistCm: 88 })];
  const of = (profile, over = {}) => bodyFat({ profile, weights, measures, now: NOW, ...over });
  assert.deepEqual([of(MAN).state, of(MAN).missing], ['ok', []]);
  assert.equal(of(MAN, { measures: [measure(1, { armCm: 33 })] }).state, 'empty', 'an arm says nothing about the fat level');
  assert.equal(of(MAN, { measures: [] }).state, 'empty');
  assert.deepEqual(of({ ...MAN, sex: null }).missing, ['sex']);
  assert.deepEqual(of({ ...MAN, birthDate: null, birthYear: null }).missing, ['born']);
  assert.deepEqual(of({ ...MAN, heightCm: 175, heightSet: false }).missing, ['height'], 'a height nobody gave is missing');
  assert.equal(of(MAN, { weights: log() }).state, 'ok', 'without a weigh-in: the weight of the profile');
  assert.deepEqual(of({ ...MAN, weightKg: 75 }, { weights: log() }).missing, ['weight']);
  const all = of({ weightKg: 75, heightCm: 175 }, { weights: log() });
  assert.deepEqual([all.state, all.missing, all.latest, all.series], ['need', ['sex', 'born', 'height', 'weight'], null, []]);
  assert.equal(of({ ...MAN, birthDate: null }).state, 'ok', 'the year of birth alone is enough');
});

test('the newest estimate: the weigh-in near the waist, else the current weight, and it says which', () => {
  const measures = [measure(40, { waistCm: 88 })];
  const at = (weights, profile = MAN) => bodyFat({ profile, weights, measures, now: NOW }).latest;
  const close = at(log(weigh(200, 85), weigh(38, 78), weigh(1, 77)));
  assert.deepEqual([close.kg, close.near, close.weighedAt], [78, true, ago(38)]);
  near(close.fatKg, 18.492, 0.0005);
  const far = at(log(weigh(200, 85)));
  assert.deepEqual([far.kg, far.near, far.weighedAt], [85, false, ago(200)]);
  const typed = at(log());
  assert.deepEqual([typed.kg, typed.near, typed.weighedAt], [78, false, null], 'the profile\'s weight');
});

test('over time: one estimate per waist with a weigh-in near it, a waist typed in a weigh-in too', () => {
  const weights = log(weigh(300, 84, 95), weigh(60, 80), weigh(41, 79.4, 89.5), weigh(2, 78));
  const measures = [measure(200, { waistCm: 93 }), measure(58, { waistCm: 90 }), measure(1, { waistCm: 88 })];
  const r = bodyFat({ profile: MAN, weights, measures, now: NOW });
  assert.deepEqual(r.series.map((x) => [x.waistCm, x.kg]), [[95, 84], [90, 80], [89.5, 79.4], [88, 78]], 'no weigh-in near day 200');
  assert.equal(r.latest, r.series.at(-1));
  assert.equal(r.change.since, ago(58), 'the first one of the last 90 days');
  near(r.change.fatKg, -1.226, 0.001);
  near(r.change.restKg, -0.774, 0.001);
  near(r.change.fatKg + r.change.restKg, -2, 1e-9, 'the two changes are the change of weight');
});

test('a change needs two weeks between the two estimates, a fresh one, and a weight of its own for each', () => {
  const e = (days, fatKg, weighed = days) => ({ at: ago(days), weighedAt: ago(weighed), near: Math.abs(days - weighed) <= 30, fatKg, restKg: 60 });
  assert.equal(fatChange([e(14, 18), e(1, 17)], NOW), null, '13 days');
  assert.deepEqual(fatChange([e(15, 18), e(1, 17)], NOW), { since: ago(15), fatKg: -1, restKg: 0 });
  assert.equal(fatChange([e(200, 20), e(95, 18)], NOW), null, 'nothing in the last 90 days');
  assert.equal(fatChange([e(91, 20), e(1, 18)], NOW), null, 'one in the last 90 days');
  assert.equal(fatChange([], NOW), null);
  assert.equal(fatChange([e(40, 20, 25), e(10, 18, 25)], NOW), null, 'one weigh-in for both: fat less would look like muscle more');
  assert.equal(fatChange([e(60, 20), e(1, 18, 45)], NOW), null, 'the newest waist with an old weight');
  assert.ok(fatChange([e(60, 20), e(1, 18, 20)], NOW));
});

test('numbers that do not fit together: no estimate, and the older ones stay', () => {
  const r = bodyFat({ profile: MAN, weights: log(weigh(30, 78), weigh(1, 78)),
    measures: [measure(30, { waistCm: 88 }), measure(1, { waistCm: 42 })], now: NOW });
  assert.deepEqual([r.state, r.latest, r.change, r.series.length], ['odd', null, null, 1]);
  assert.deepEqual(r.tried, { waistCm: 42, kg: 78, heightCm: 178 }, 'what the page asks to check');
});

test('under 18: no body fat at all; a waist from before the 18th birthday gives none later', () => {
  const weights = log(weigh(400, 60), weigh(2, 64));
  const at = (profile, measures = [measure(1, { waistCm: 72 })]) => bodyFat({ profile: { ...MAN, ...profile }, weights, measures, now: NOW });
  for (const profile of [{ birthDate: '2010-05-02', birthYear: 2010 }, { birthDate: '2008-12-15', birthYear: 2008 },
    { birthDate: null, birthYear: 2008 }]) {
    assert.deepEqual([at(profile).state, at(profile).latest, at(profile).series], ['minor', null, []], JSON.stringify(profile));
  }
  const now18 = { birthDate: '2008-12-13', birthYear: 2008 };
  assert.equal(at(now18).state, 'ok', '18 since yesterday');
  assert.equal(at(now18, [measure(400, { waistCm: 70 })]).state, 'empty', 'measured at 16: a new waist is needed');
  assert.deepEqual(at(now18, [measure(400, { waistCm: 70 }), measure(1, { waistCm: 72 })]).series.map((x) => x.waistCm), [72]);
});

test('BMI and body fat together: the four sentences, and none where they do not fit', () => {
  assert.equal(bmiCase(bmiOf(90, 180), 21.8, 'male'), 'muscle', 'BMI 27.8, body fat about 22 %');
  assert.equal(bmiCase(24, 27, 'male'), 'hidden');
  assert.equal(bmiCase(24, 38, 'female'), 'hidden');
  assert.equal(bmiCase(24, 20, 'male'), 'ok');
  assert.equal(bmiCase(31, 31.8, 'male'), 'raised');
  assert.equal(bmiCase(24.96, 20, 'male'), 'muscle', '24.96 shows as 25.0, above the healthy range');
  assert.equal(bmiCase(26, 9, 'male'), 'muscle');
  assert.equal(bmiCase(17.5, 14, 'male'), null, 'a low BMI: no sentence');
  assert.equal(bmiCase(20, 9, 'male'), null, 'low body fat: its own line says what to do');
  assert.deepEqual([bmiCase(null, 20, 'male'), bmiCase(24, null, 'male'), bmiCase(24, 20, null)], [null, null, null]);
});

// ---- the pages' words --------------------------------------------------------------------------------------------------

/** What the sheets and tiles ask of the app, with made-up logs. */
const app = ({ profile = MAN, weights = log(), measures = [], units = 'metric' } = {}) => ({ settings: mergeSettings({ units, profile }),
  weights: { get: () => weights }, health: { measures: { entries: () => measures } } });

test('lengths: centimetres and inches with one decimal, and the limits of a field in both', () => {
  assert.equal(placeText('waist', 88, 'metric'), 'Waist 88\u00a0cm', 'a number never leaves its unit');
  assert.equal(sentence('msr.fat.oldWeight', { date: 'Nov 3', kg: '78.2 kg' }),
    EN['msr.fat.oldWeight'].replace('{date}', 'Nov\u00a03').replace('{kg}', '78.2\u00a0kg'));
  assert.equal(lenText(88.4, 'metric'), '88.4 cm');
  assert.match(placeText('arm', 33.3, 'imperial'), /^Upper arm 13\.1\sin$/);
  assert.deepEqual(lenLimits('metric', LIMITS.armCm), LIMITS.armCm);
  const inches = lenLimits('imperial', LIMITS.armCm);
  assert.ok(inches.min * 2.54 >= LIMITS.armCm.min && inches.max * 2.54 <= LIMITS.armCm.max, 'what the field takes, the log keeps');
});

test('the sentence beside BMI: with the two numbers the pages show, for an estimate of the last 90 days only', () => {
  const ctx = app({ weights: log(weigh(2, 78)), measures: [measure(2, { waistCm: 88 })] });
  assert.equal(caseText(ctx, fatOfRider(ctx, NOW), NOW), `Your BMI (24.6) and your body fat (about ${pctText(24)}) are both in the healthy range.`);
  const muscle = app({ weights: log(weigh(2, 92)), measures: [measure(2, { waistCm: 88 })] });
  assert.equal(caseText(muscle, fatOfRider(muscle, NOW), NOW), EN['msr.case.muscle'].replace('{bmi}', '29.0').replace('{pct}', pctText(24)));
  const old = app({ weights: log(weigh(120, 78)), measures: [measure(120, { waistCm: 88 })] });
  assert.ok(fatOfRider(old, NOW).latest, 'the old estimate stays on the page');
  assert.equal(caseText(old, fatOfRider(old, NOW), NOW), null, 'but no sentence about today comes from it');
  assert.equal(caseText(app(), fatOfRider(app(), NOW), NOW), null);
});

test('Today: the tile comes with the first measuring (a waist of a weigh-in too): body fat, else the waist, else the first place', () => {
  const shows = (o) => {
    const ctx = app(o);
    const d = tile.data(ctx, { now: NOW });
    return [tile.shown(ctx), d.value, d.unit ?? null, d.sub ?? null];
  };
  assert.equal(shows({})[0], false);
  assert.equal(shows({ weights: log(weigh(1, 78)) })[0], false, 'a weigh-in without a waist is the Weight tile\'s');
  const fat = shows({ weights: log(weigh(1, 78, 88)) });
  assert.deepEqual(fat.slice(0, 3), [true, `≈\u00A0${pctText(24)}`, null]);
  assert.match(fat[3], /^Body fat · Yesterday$/);
  const noSex = shows({ profile: { ...MAN, sex: null }, measures: [measure(0, { waistCm: 88.4, armCm: 33 })] });
  assert.deepEqual(noSex, [true, '88.4', 'cm', 'Waist · Today']);
  assert.deepEqual(shows({ measures: [measure(0, { armCm: 33 })], units: 'imperial' }).slice(1, 3), ['13.0', 'in']);
  const label = tile.data(app({ weights: log(weigh(1, 78, 88)) }), { now: NOW }).label;
  assert.match(label, /^Body fat about 24/, 'a screen reader hears "about", not a sign');
});

test('where the tape goes: a line of its own for every place, from the neck down to the calf', () => {
  const height = (place) => {
    const n = [...tapeLine(place).matchAll(/-?\d+\.\d/g)].map(Number);
    assert.equal(n.length, 6, place);
    assert.ok(n.every((v, i) => (i % 2 ? v < 0 && v > -107 : Math.abs(v) < 34)), `${place} inside the picture: ${n}`);
    return -(n[1] + n[5]) / 2;
  };
  const order = ['neck', 'chest', 'waist', 'hips', 'thigh', 'calf'].map(height);
  assert.deepEqual(order, order.toSorted((a, b) => b - a));
  assert.ok(height('arm') < height('neck') && height('arm') > height('waist'));
});

test('the graph\'s days and the bar: the span of a range, and where a value sits', () => {
  const series = [{ at: ago(400) }, { at: ago(10) }];
  assert.ok(graphSpan(series, '90d', NOW).from > ago(95) && graphSpan(series, '90d', NOW).to >= NOW);
  assert.ok(graphSpan(series, 'all', NOW).from <= ago(400));
  assert.deepEqual([scalePos(5, { min: 5, max: 45 }), scalePos(25, { min: 5, max: 45 }), scalePos(60, { min: 5, max: 45 }), scalePos(null, { min: 5, max: 45 })],
    [0, 0.5, 1, null]);
});

// ---- the coach's summary -----------------------------------------------------------------------------------------------

test('the coach gets the waist and body fat as numbers, each with the days its change took', () => {
  const settings = mergeSettings({ profile: { ...MAN, name: 'Zebulon Quark' } });
  const weights = log(weigh(80, 80.5, 90.3), weigh(3, 78));
  const s = summarize({ settings, weights, measures: [measure(2, { waistCm: 88, armCm: 33 })] }, { now: NOW });
  assert.deepEqual(s.parts.weight.waist, { cm: 88, daysAgo: 2, change: { cm: -2.3, days: 78 } });
  assert.deepEqual(s.parts.weight.fat, { pct: 24, change: { kg: -1.5, days: 78 } });
  const text = summaryText(summaryLines(s));
  assert.match(text, /waist 88\.0 cm \(−2\.3 cm in 78 days\) · measured 2 days ago · body fat about 24\s?% \(−1\.5 kg in 78 days\)/);
  assert.match(summaryText(summaryLines(s, { units: 'imperial' })), /waist 34\.6 in \(−0\.9 in in 78 days\).*\(−3\.3 lb in 78 days\)/);
  assert.ok(!text.includes('Zebulon') && !text.includes('1986'));
  assert.equal(summarize({ settings, weights, measures: [] }, { now: NOW, off: ['weight'] }).parts.weight, null, 'the switch of the weight holds for all of it');
});

test('the coach\'s summary: a waist without any weigh-in, under 18, nothing at all, and what counts for a review', () => {
  const only = (data, profile = MAN) => summarize({ settings: mergeSettings({ profile }), ...data }, { now: NOW });
  const waist = only({ measures: [measure(2, { waistCm: 88 })] }, { ...MAN, weightKg: 75 });
  assert.deepEqual([waist.parts.weight.kg, waist.parts.weight.daysAgo, waist.parts.weight.waist.cm, waist.parts.weight.fat], [null, null, 88, null]);
  assert.match(summaryText(summaryLines(waist)), /waist 88\.0 cm · measured 2 days ago$/);
  assert.equal(hasLog(waist), true, 'a waist of this week is something to review');
  assert.equal(hasLog(only({ measures: [measure(20, { waistCm: 88 })] })), false, 'an old one is only for comparing');
  assert.equal(only({ measures: [measure(2, { armCm: 33 })] }).parts.weight, null, 'the arm alone says nothing about the weight');
  const young = only({ weights: log(weigh(2, 60, 74)) }, { ...MAN, birthDate: '2010-05-01', birthYear: 2010 });
  assert.deepEqual([young.parts.weight.waist.cm, young.parts.weight.fat], [74, null], 'under 18: no body fat anywhere');
  const oneDay = only({ weights: log(weigh(2, 78)), measures: [measure(2, { waistCm: 88 }), { ...measure(2, { waistCm: 87.5 }), id: 'm2b', at: ago(2) + 60_000 }] });
  assert.equal(oneDay.parts.weight.waist.change, null, 'two on one day: no change "in 0 days"');
});

// ---- words, wiring, release --------------------------------------------------------------------------------------------

test('words: every place, level and sentence in three languages; the estimate says "about", and nobody is promised an exact BMI', () => {
  const about = new Map([[EN, 'about'], [FR, 'environ'], [DE, 'etwa']]);
  for (const [D, word] of about) {
    for (const place of PLACES) assert.ok(D[`msr.place.${place}`] && (place === 'waist' ? D['wgt.waist.how'] : D[`msr.how.${place}`]), place);
    for (const band of ['low', 'ok', 'raised', 'high']) assert.ok(D[`msr.fat.${band}`], band);
    for (const kind of ['muscle', 'hidden', 'ok', 'raised']) {
      const text = D[`msr.case.${kind}`];
      assert.ok(text.includes('{bmi}') && text.includes('{pct}') && text.includes(word), `${kind}: ${text}`);
    }
    for (const key of ['msr.about', 'msr.fat.kg', 'msr.row.both', 'ai.sum.bodyFat']) assert.ok(D[key].includes(word), `${key}: ${D[key]}`);
    const mine = Object.entries(D).filter(([k]) => k.startsWith('msr.') || k.startsWith('rel.r470.'));
    assert.ok(mine.length > 50);
    for (const [k, text] of mine) assert.doesNotMatch(text, /(exact|précis|genau|exakt)\S* (BMI|IMC)|(BMI|IMC) (plus|more|genau|exakt)/i, k);
  }
});

test('the feature map: the third page of the body, between weight and height, two taps away; its tile after the weight\'s', () => {
  const body = FEATURES.filter((f) => f.group === 'body');
  assert.deepEqual(body.map((f) => f.id), ['weight', 'measures', 'height']);
  const f = featureById('measures');
  assert.deepEqual([f.href, f.icon, f.sub], ['#/measures', 'tape', true]);
  assert.equal(TODAY_TILES.indexOf('measures'), TODAY_TILES.indexOf('weight') + 1);
  const spec = HEALTH_LOGS.find((l) => l.name === 'measures');
  assert.deepEqual([spec.limit, spec.kind], [5000, 'measure']);
});

test('wiring: page, sheet, tile and styles are there, kept offline and linked; every waist is read from both logs', () => {
  const sw = read('sw.js');
  for (const f of ['js/core/measures.js', 'js/core/body-fat.js', 'js/ui/measures-sheets.js', 'js/ui/tape-figure.js', 'js/ui/tiles/measures-tile.js', 'js/ui/views/measures.js', 'css/measures.css']) {
    assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), f);
    assert.ok(sw.includes(`'./${f}'`), `${f} in PRECACHE`);
  }
  assert.ok(read('index.html').includes('css/measures.css'));
  for (const f of ['js/ui/views/measures.js', 'js/ui/views/weight.js', 'js/ui/weight-sheets.js', 'js/core/ai-summary.js', 'js/core/body-fat.js']) {
    assert.match(read(f), /waistsOf\(/, `${f} reads the waists of both logs`);
  }
  for (const lang of ['en', 'fr', 'de']) {
    const block = read(`js/i18n/${lang}.js`).split('// ---- 4.7 measures (')[1]?.split('// ---- end 4.7 measures ----')[0];
    assert.ok(block, `${lang}: the block`);
    for (const [, key] of block.matchAll(/^ {2}'([^']+)':/gm)) assert.ok(key.startsWith('msr.'), `${lang} ${key}`);
  }
  assert.match(read('docs/health/measures.md'), /British Journal of Nutrition 2017;118:858–866/);
});

test('UX §9.71 holds every word of it, in the code\'s order and in three languages; §7.79 and D70 are written', () => {
  const ux = read('docs/UX_SPEC.md');
  const from = ux.indexOf('\n### 9.71 ') + 1;
  const rows = [...ux.slice(from, ux.indexOf('\n### ', from)).matchAll(/^\| `([\w.]+)` \| (.+?) \| (.+?) \| (.+?) \|$/gm)].map((m) => m.slice(1));
  const keys = (pre) => Object.keys(EN).filter((k) => k.startsWith(pre));
  assert.deepEqual(rows.map(([k]) => k).filter((k) => !k.startsWith('ai.')), [...keys('msr.'), ...keys('rel.r470.')]);
  for (const [k, en, fr, de] of rows) assert.deepEqual([en, fr, de], [EN[k], FR[k], DE[k]], k);
  assert.match(ux, /^### 7\.79 Body measurements and body fat \(4\.7, ARCHITECTURE §10 D70\)$/m);
  assert.match(read('docs/ARCHITECTURE.md'), /^- \*\*D70 Body measurements, and body fat estimated from them \(4\.7\)\.\*\*/m);
});

test('4.7.0, the newest release: its lines, and the numbers; the Android app stays 1.7.0', () => {
  assert.deepEqual(RELEASES[0], { v: '4.7.0', day: '2026-12-14', lines: 3 });
  assert.match(read('js/app.js'), /APP_VERSION = '4\.7\.0'/);
  assert.match(read('sw.js'), /const VERSION = '4\.7\.0'/);
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 9\n\s+versionName = "1\.7\.0"/);
  for (const D of [EN, FR, DE]) {
    assert.ok(D['rel.r470.1'].includes(D['today.feat.measures'].replaceAll('\u00AD', '')), 'the page by its own name');
    assert.equal(D['rel.r470.4'], undefined);
  }
});
