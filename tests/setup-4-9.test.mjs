// "Set up my goals" (4.9.0, ARCHITECTURE §10 D72, UX §7.81, docs/health/setup.md) around its rules: the questions' small
// parts (a date of birth, several choices), the goal weight and its pace, "Your plan" the second time, what a draft comes
// back with, what saving does on a phone and in a browser and when it fails, the week an AI is asked for, the card on Today, blood results that stay where they are, every word in
// three languages, and what the release ships. The rules themselves: setup-rules-4-9 and setup-week-4-9.test.mjs; Back, a
// question at a time: train-flow.test.mjs. All people are made up. Run: node --test tests/setup-4-9.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';

import { mockFetch } from '../dev/ai-mock.js';
import { KEY_KV, createAi } from '../js/ai/index.js';
import { summarize } from '../js/core/ai-summary.js';
import { FEATURES } from '../js/core/feature-map.js';
import { HEALTH_LOGS } from '../js/core/health-logs.js';
import { LAB_TESTS, LAB_UNITS } from '../js/core/labs.js';
import { upNext } from '../js/core/my-plans.js';
import { BREAKS, CARE, FAST_CHOICES, GEAR, NO_ANSWERS, REMINDERS, SETUP_KV, SETUP_STEPS, SPARE_KCAL, answered, cleanAnswers, cleanDraft, daysFor, intoLibrary, makePlan, paceEats,
  personFrom, resumeAnswers, setupChanges, startAnswers, startPace, targetFits, weekQuestion, weightDir } from '../js/core/setup.js';
import { DRAFT_HOURS, MINOR_GOALS, SETUP_DEFAULTS, SETUP_DIETS, SETUP_GOALS, SETUP_KNOWN, SETUP_LIKES, SETUP_OFTEN, SETUP_WORK, draftWaits } from '../js/core/setup-settings.js';
import { PAIN_AREAS, WEEK_KINDS, allowedExercises, limitsOf, withProps } from '../js/core/setup-week.js';
import { mergeSettings, patchSettings } from '../js/core/settings.js';
import * as dom from '../js/ui/dom.js';
import { createHubCards } from '../js/ui/hub-cards.js';
import { PHONE_REMINDERS } from '../js/ui/phone-reminders.js';
import { labRow, labValue } from '../js/ui/labs-sheets.js';
import { RELEASES } from '../js/ui/release-log.js';
import { aiOffer } from '../js/ui/setup-ai.js';
import { dateOrder, readBirth, tapped } from '../js/ui/setup-parts.js';
import { planScreen } from '../js/ui/setup-plan.js';
import { remindersFile, ringingNow, saveBasics, saveSetup } from '../js/ui/setup-save.js';
import { STEP_SCREENS } from '../js/ui/setup-steps.js';
import { SETUP_SUPPS, goalText, goalWhy, nightText, suppName, suppOf } from '../js/ui/setup-words.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';
import { fakeDocument, fakeStorage, tick } from './fakes/fake-dom.mjs';
import { at, fakeApp, phoneOf, rider } from './fakes/fake-phone.mjs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const NOW = at(14, 10);
const DAY = 86_400_000;
const EMPTY = mergeSettings({});
const nameOf = (key, p) => (p ? `${key} ${p.n}` : key);
const ADULT = Object.freeze({ birthDate: '1985-05-04', sex: 'female', heightCm: 168, kg: 82, goals: ['lose', 'move'], care: ['none'],
  target: { kg: 78, rateKg: 0.5 }, often: 'some', known: 'some', days: ['MO', 'WE', 'FR'], minutes: 30, likes: ['walk', 'strength'], gear: ['none'],
  life: 'sit', work: { kind: 'fixed', from: '09:00', to: '17:30' }, wake: '06:45', bed: '23:00', diet: 'vegan', fast: 'no', supps: ['vitD'] });
const TEEN = Object.freeze({ ...ADULT, birthDate: '2011-06-10', goals: ['muscle'], target: null, supps: [] });
const env = (o = {}) => ({ settings: EMPTY, now: NOW, lang: 'en', planName: 'My week', nameOf, suppName, again: false, ...o });
const who = (a, settings = EMPTY) => personFrom(cleanAnswers(a), { settings, now: NOW });

/** `run` on a pretend page. */
function onPage(run) {
  const had = ['document', 'CSS'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  globalThis.document = fakeDocument();
  globalThis.CSS = { escape: String };
  try {
    return run(globalThis.document);
  } finally {
    for (const [k, d] of had) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
  }
}
/** What a screen of the setup gets from its frame (views/setup.js): the answers, what they mean, the ways on. `went`: where it went; `sheets`: what it opened. */
function frame(answers, have = {}) {
  const s = { ctx: { settings: have.settings ?? EMPTY, ai: have.ai ?? null, phone: null, ui: { sheet: (el, o) => s.sheets.push({ el, ...o }) } }, again: have.again === true, now: have.now ?? NOW,
    view: { open: null }, went: [], sheets: [], a: cleanAnswers(answers),
    get p() { return personFrom(s.a, env(have)); },
    get plan() { return makePlan(s.a, env(have)); },
    put(patch) { s.a = cleanAnswers({ ...s.a, ...patch }); },
    go: (step) => s.went.push(step), next: () => s.went.push('next') };
  return s;
}
/** The app a month after this first setup, and the answers a second one opens with. */
function used(answers) {
  const c = setupChanges(makePlan(answers, env()), { settings: EMPTY, weights: null, now: NOW, rnd: () => 0.5 });
  const settings = patchSettings(EMPTY, c.patch);
  const library = { workouts: [], outdoor: [], plans: [], equipment: { kinds: [], props: [] } };
  intoLibrary(library, c.library);
  const have = { settings, library, weights: { entries: [c.weighIn].filter(Boolean) }, now: NOW + 30 * DAY, again: true };
  return { have, open: startAnswers(have) };
}

// ---- the questions' parts ----------------------------------------------------------------------------------------------

test('a date of birth in three numbers: a real day, not in the future, from 10 years on; unfinished is not wrong until Next', () => {
  const of = (day, month, year) => readBirth({ day, month, year }, NOW, { min: 10, max: 100 });
  assert.deepEqual(of('4', '5', '1985'), { iso: '1985-05-04', empty: false, error: null });
  assert.deepEqual(of('', '', ''), { iso: null, empty: true, error: null }, 'nothing typed: skipped');
  for (const [d, m, y] of [['31', '2', '1985'], ['0', '5', '1985'], ['4', '13', '1985'], ['4', '5', '85'], ['4', '', '1985'], ['4', '5', '2027'], ['4', '5', '1880']]) {
    assert.deepEqual([of(d, m, y).iso, of(d, m, y).error], [null, 'setup.born.bad'], `${d}.${m}.${y}`);
  }
  assert.equal(of('1', '1', '2017').error, 'setup.born.min');
  assert.equal(of('31', '12', '2016').iso, '2016-12-31', '10 this year, as the settings take it');
  assert.deepEqual([dateOrder('de-DE'), dateOrder('en-US'), dateOrder('fr-FR')], [['day', 'month', 'year'], ['month', 'day', 'year'], ['day', 'month', 'year']]);
});

test('several choices: in the order they were tapped, "none" alone, and no two that exclude each other', () => {
  assert.deepEqual(tapped([], 'move'), ['move']);
  assert.deepEqual(tapped(['move', 'shape'], 'move'), ['shape'], 'a second tap takes it back');
  assert.deepEqual(tapped(['move', 'lose'], 'gain', { apart: { lose: 'gain', gain: 'lose' } }), ['move', 'gain']);
  assert.deepEqual(tapped(['heart', 'pain'], 'none', { none: 'none' }), ['none']);
  assert.deepEqual(tapped(['none'], 'pain', { none: 'none' }), ['pain']);
});

test('Skip or Next: every question knows whether it has an answer', () => {
  for (const step of SETUP_STEPS.filter((s) => !['hello', 'plan', 'day'].includes(s))) {
    assert.equal(answered(step, cleanAnswers({})), false, `${step}: nothing said`);
    const a = step === 'sofar' ? { known: 'new' } : step === 'likes' ? { gear: ['none'] } : step === 'eat' ? { fast: 'no' } : ADULT;
    assert.equal(answered(step, cleanAnswers(a)), true, step);
  }
  assert.equal(answered('day', cleanAnswers({})), true, 'its times stand there already');
});

test('"Choose for me": three days with a day between, four for who trains a lot', () => {
  assert.deepEqual([1, 2, 3].map((level) => daysFor({ level })), [['MO', 'WE', 'FR'], ['MO', 'WE', 'FR'], ['MO', 'TU', 'TH', 'SA']]);
});

test('the suggested pace leaves room above the app\'s lower limit: half a kilo a week only where the day stays 200 kcal over it', () => {
  assert.equal(startPace([0.25, 0.5, 0.75], 'lose'), 0.5);
  assert.equal(startPace([0.25, 0.5, 0.75], 'lose', (r) => r < 0.4), 0.25);
  assert.equal(startPace([0.25, 0.5, 0.75], 'lose', () => false), 0.25, 'none does: the slowest');
  assert.equal(startPace([0.25, 0.5], 'gain'), 0.25);
  const small = { ...ADULT, birthDate: '1960-05-04', heightCm: 155, kg: 62 };
  const eats = (rateKg, a = small, kg = 59) => paceEats({ kg, rateKg }, who(a), { settings: EMPTY, now: NOW });
  assert.deepEqual([eats(0.5), eats(0.25), eats(0.1)], [false, false, false], 'a small person of 66 who sits a lot: none does');
  assert.equal(paceEats({ kg: 59, rateKg: 0.5 }, who({ ...small, birthDate: null }), { settings: EMPTY, now: NOW }), true, 'not known: no objection');
  assert.deepEqual([eats(0.5, ADULT, 78), eats(0.5, { ...ADULT, life: 'feet' }, 78), eats(0.5, { ...ADULT, sex: 'male', heightCm: 180, kg: 95 }, 90)], [false, true, true]);

  // who just taps Next on the page of the goal weight
  onPage(() => {
    const tapNext = (a) => {
      const s = frame({ ...ADULT, target: null, ...a });
      STEP_SCREENS.weight(s).stop();
      const [weight, food] = ['weight', 'food'].map((id) => s.plan.rows.find((r) => r.id === id));
      return { kg: weight.next.kg, rateKg: weight.next.rateKg, kcal: food.next, floor: food.goal.floor, floored: food.goal.floored };
    };
    const forty = { birthDate: '1986-05-04', kg: 78 };
    assert.deepEqual(tapNext(forty), { kg: 74, rateKg: 0.25, kcal: 1480, floor: 1200, floored: false }, 'a woman of 40, 168 cm, 78 kg, who sits at work: in the upper half of 1200 to 1500');
    assert.deepEqual([tapNext({ ...forty, life: 'feet' }).rateKg, tapNext({ birthDate: '1986-05-04', sex: 'male', heightCm: 180, kg: 95 }).rateKg], [0.5, 0.5], 'more to eat: half a kilo');
    const man = { birthDate: '1976-05-04', sex: 'male', heightCm: 180, kg: 92 };
    assert.deepEqual(tapNext({ ...man, life: 'mixed' }), { kg: 87.5, rateKg: 0.5, kcal: 1930, floor: 1500, floored: false }, 'a man of 50 who moves normally');
    assert.deepEqual(tapNext({ ...man, life: 'sit' }), { kg: 87.5, rateKg: 0.25, kcal: 1880, floor: 1500, floored: false }, 'and one who sits a lot');
    for (const sex of ['female', 'male']) {
      for (const heightCm of [150, 160, 170, 180, 190]) {
        for (const bmi of [24, 27, 31, 38]) {
          for (const birthDate of ['2000-05-04', '1980-05-04', '1955-05-04']) {
            for (const life of ['sit', 'mixed', 'feet']) {
              const got = tapNext({ sex, heightCm, kg: Math.round(bmi * (heightCm / 100) ** 2), birthDate, life, goals: ['lose'] });
              assert.ok(got.rateKg === 0.25 || (got.rateKg === 0.5 && got.kcal >= got.floor + SPARE_KCAL), `${sex} ${heightCm} ${bmi} ${life}: ${got.rateKg} kg a week, ${got.kcal} kcal`);
            }
          }
        }
      }
    }
    // every safe pace can still be chosen, also the one that is not suggested
    const s = frame({ ...ADULT, ...forty, target: null });
    const body = document.createElement('div');
    body.append(...STEP_SCREENS.weight(s).body.filter(Boolean));
    const paces = body.querySelectorAll('button').filter((b) => b.dataset.fk?.startsWith('pace'));
    assert.ok(paces.length >= 3);
    paces.at(-1).click();
    assert.ok(s.a.target.rateKg >= 0.7, `${s.a.target.rateKg}`);
  });
  assert.deepEqual([weightDir(['move', 'gain']), weightDir(['shape'])], ['gain', null]);
  assert.deepEqual([targetFits(ADULT.target, who(ADULT)), targetFits({ kg: 50, rateKg: 0.5 }, who(ADULT)), targetFits({ kg: 78, rateKg: 1 }, who(ADULT)), targetFits(null, who(ADULT)),
    targetFits(ADULT.target, who({ ...ADULT, care: ['heart'] }))], [true, false, false, false, false]);
});

/** The page of the goal weight: the pace that is pressed, the line under it, and a tap. */
function weightPage(s) {
  const screen = STEP_SCREENS.weight(s);
  const body = document.createElement('div');
  body.append(...screen.body.filter(Boolean));
  screen.stop();
  const chips = body.querySelectorAll('button').filter((b) => b.dataset.fk?.startsWith('pace-'));
  return { pressed: () => chips.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent), line: () => body.textContent.match(/You reach [^.]*\.?\d* kg around [^.]*/)?.[0],
    tap: (pace) => chips.find((b) => b.dataset.fk === `pace-${pace}`).click() };
}

test('the goal weight comes after the day: its pace knows how much somebody moves, and goes along with another answer until it is tapped', () => onPage(() => {
  const at = (step) => SETUP_STEPS.indexOf(step);
  assert.ok(at('size') < at('weight') && at('care') < at('weight') && at('weight') === at('day') + 1 && at('eat') === at('weight') + 1);
  const row = (s) => s.plan.rows.find((r) => r.id === 'weight').next;
  const man = { ...ADULT, birthDate: '1976-05-04', sex: 'male', heightCm: 180, kg: 92, life: 'mixed', target: null };
  const s = frame(man);
  assert.equal(s.plan.rows.find((r) => r.id === 'weight').next, null, 'a page that was not seen yet sets nothing');
  assert.deepEqual(weightPage(s).pressed(), ['0.5 kg a week']);
  assert.deepEqual([row(s).kg, row(s).rateKg], [87.5, 0.5]);
  // back to the day and another answer: the page, and "Your plan" without it
  s.put({ life: 'sit' });
  assert.deepEqual([row(s).rateKg, weightPage(s).pressed()], [0.25, ['0.25 kg a week']], 'only suggested: suggested anew');
  s.put({ life: 'feet' });
  assert.deepEqual([row(s).rateKg, weightPage(s).pressed()], [0.5, ['0.5 kg a week']]);
  s.put({ kg: 96 });
  assert.deepEqual([row(s).kg, weightPage(s).line().slice(0, 18)], [91, 'You reach 91.0 kg '], 'the weight typed again: about 5 % less of that one');
  // tapped, also the one that was suggested: it stays
  weightPage(s).tap('0.5');
  s.put({ life: 'sit' });
  assert.deepEqual([row(s).rateKg, weightPage(s).pressed()], [0.5, ['0.5 kg a week']]);
  // another weight chosen by hand stays too, and the pace still goes along
  const t = frame({ ...man, target: { kg: 80, rateKg: null } });
  assert.deepEqual([row(t).kg, row(t).rateKg], [80, 0.5]);
  t.put({ life: 'sit' });
  assert.deepEqual([row(t).kg, row(t).rateKg, weightPage(t).pressed(), t.a.target], [80, 0.25, ['0.25 kg a week'], { kg: 80, rateKg: null }]);
  t.put({ kg: 78 });   // the weight corrected
  assert.equal(row(t), null, 'above the weight typed now: asked again');
  weightPage(t);
  assert.equal(row(t).kg, 74, 'with the suggestion');
}));

test('done again, a goal weight of before: its pace stays, and so does its date, until another is tapped', () => onPage(() => {
  const open = (weight, over = {}) => {
    const settings = patchSettings(EMPTY, { units: over.units ?? 'metric', profile: { birthDate: '1980-02-02', sex: 'male', heightCm: 180, heightSet: true, weightKg: 84, lifestyle: 'mixed' },
      goals: { weight: { date: null, rateKg: null, fromKg: 88, fromAt: NOW - 40 * DAY, ...weight } } });
    const have = { settings, library: null, weights: { entries: [{ id: 'w1', at: NOW - DAY, kg: 84 }] }, again: true };
    const s = frame(startAnswers({ ...have, now: NOW }), have);
    return { s, page: weightPage(s), row: () => s.plan.rows.find((r) => r.id === 'weight') };
  };
  const dated = open({ kg: 78, by: 'date', date: '2027-08-01' });
  assert.deepEqual([dated.page.pressed(), dated.page.line()], [[], 'You reach 78.0 kg around 1 Aug 2027'], 'no pace is said to be theirs');
  assert.deepEqual([dated.row().same, dated.row().on, dated.row().next.date], [true, false, '2027-08-01'], 'Next: it stays as it is');
  dated.page.tap('0.25');
  assert.deepEqual([dated.row().same, dated.row().on, dated.row().next.by, dated.row().next.rateKg, dated.page.pressed()], [false, true, 'rate', 0.25, ['0.25 kg a week']]);
  for (const [date, why] of [['2026-11-30', 'has passed'], ['2027-01-11', 'would take 1.5 kg a week']]) {
    const late = open({ kg: 78, by: 'date', date });
    assert.deepEqual([late.row().next.by, late.row().next.rateKg, late.page.pressed()], ['rate', 0.5, ['0.5 kg a week']], `a date that ${why}: a pace is suggested`);
  }
  const paced = open({ kg: 78, by: 'rate', rateKg: 0.75 });
  paced.s.put({ life: 'sit' });
  assert.deepEqual([paced.row().same, paced.row().next.rateKg, weightPage(paced.s).pressed()], [true, 0.75, ['0.75 kg a week']]);
  const pounds = open({ kg: 78, by: 'rate', rateKg: 0.5 }, { units: 'imperial' });
  assert.deepEqual([pounds.row().same, pounds.page.pressed()], [true, []], 'a safe pace that no chip has, after a change to pounds');
}));

test('equipment that is not there: a floor does for a mat, a missing chair or door does not', () => {
  const all = allowedExercises({ kinds: [], limits: limitsOf() });
  const need = (prop) => all.filter((x) => x.props.includes(prop)).length;
  assert.ok(need('chair') + need('bench') > 0 && need('mat') > 0);
  assert.ok(withProps(all, []).some((x) => x.props.includes('mat')));
  assert.ok(withProps(all, []).every((x) => x.props.every((p) => ['mat', 'wall'].includes(p))));
  assert.equal(withProps(all, ['chair', 'bench', 'door', 'mat']).length, all.filter((x) => x.props.every((p) => ['chair', 'bench', 'door', 'mat', 'wall'].includes(p))).length);
});

test('a goal weight is called healthy only where it is; on the way there it is a first step', () => {
  const weight = (a) => makePlan({ ...ADULT, ...a }, env()).rows.find((r) => r.id === 'weight');
  // 168 cm: 52.2 to 70.3 kg
  for (const [kg, rateKg, want] of [[74, 0.25, false], [71, 0.5, false], [70, 0.5, true], [60, 0.5, true], [52.5, 0.5, true]]) assert.equal(weight({ kg: 78, target: { kg, rateKg } }).healthy, want, `${kg} kg`);
  assert.equal(weight({ heightCm: 178, kg: 90, target: { kg: 85.5, rateKg: 0.5 } }).healthy, false);
  const gain = { goals: ['gain'], kg: 46 };
  assert.deepEqual([weight({ ...gain, target: { kg: 48.5, rateKg: 0.25 } }).healthy, weight({ ...gain, target: { kg: 54, rateKg: 0.25 } }).healthy], [false, true], 'and upwards the same');
  onPage(() => {
    const why = (a) => planScreen(frame({ ...ADULT, kg: 78, ...a })).body[0].querySelectorAll('section').find((x) => x.dataset.row === 'weight').querySelector('.splan__why').textContent;
    assert.equal(why({ target: { kg: 74, rateKg: 0.25 } }), EN['setup.row.weight.first'].replace('{pace}', '0.25 kg a week'));
    assert.equal(why({ target: { kg: 68, rateKg: 0.25 } }), EN['setup.row.weight.why'].replace('{pace}', '0.25 kg a week'));
  });
  for (const D of [EN, FR, DE]) assert.ok(D['setup.row.weight.first'].startsWith('{pace}') && D['setup.row.weight.first'] !== D['setup.row.weight.why']);
});

test('"Your plan" the second time, nothing changed: the week goes on and says so; one tap begins it again, another lets it be', () => onPage((doc) => {
  const { have, open } = used({ ...ADULT, often: 'none', known: 'new' });
  const s = frame(open, { ...have, ai: { info: () => ({ provider: 'claude', tails: { claude: 'WXYZ' } }) } });
  const page = planScreen(s).body[0];
  doc.body.append(page);
  const card = () => page.querySelector('[data-row="week"]');
  const says = (cls) => card().querySelector(cls)?.textContent ?? null;
  const fk = (id) => card().querySelector(`[data-fk="${id}"]`);
  assert.deepEqual([says('.splan__value'), says('.splan__now'), says('.splan__why')], ['My week', EN['setup.plan.same'], EN['setup.row.week.stays']]);
  assert.deepEqual([fk('row-week'), card().querySelector('.splan-week'), fk('ai-week'), fk('week-restart').textContent], [null, null, null, EN['setup.row.week.restart']],
    'no switch, no other days, no AI: there is nothing to choose');
  assert.ok(page.querySelectorAll('section').every((x) => !x.cls.has('is-off')), 'no card looks switched off');
  fk('week-restart').focus();
  fk('week-restart').click();
  assert.equal(s.plan.rows.find((r) => r.id === 'week').on, true);
  assert.deepEqual([says('.splan__now'), says('.splan__why')], [EN['setup.plan.now'].replace('{value}', EN['setup.row.week.now'].replace('{list}', 'My week')), EN['setup.row.week.easy']]);
  assert.equal(card().querySelector('.splan-week').children.length, 3);
  assert.notEqual(fk('ai-week'), null, 'a new week may come from an AI as well');
  assert.equal(doc.activeElement, fk('row-week'), 'the focus goes to what stands there now');
  fk('row-week').click();
  assert.equal(s.plan.rows.find((r) => r.id === 'week').on, false);
  assert.equal(says('.splan__why'), EN['setup.row.week.stays']);
}));

test('"Your plan" the second time after sore knees: the care page asks for them again, and so does the week\'s card', () => onPage((doc) => {
  const { have, open } = used({ ...ADULT, care: ['pain'], areas: ['knees'] });
  const ai = { info: () => ({ provider: 'claude', tails: { claude: 'WXYZ' } }) };
  const s = frame(open, { ...have, ai });
  const texts = (el) => el.querySelectorAll('p').map((p) => p.textContent);
  const care = document.createElement('div');
  care.append(...STEP_SCREENS.care(s).body.filter(Boolean));
  assert.ok(care.textContent.includes(EN['setup.care.again.out']));
  assert.ok(!care.textContent.includes(EN['setup.care.again']), 'and not that it can be skipped');

  const page = planScreen(s).body[0];
  doc.body.append(page);
  const card = () => page.querySelector('[data-row="week"]');
  const fk = (id) => card().querySelector(`[data-fk="${id}"]`);
  assert.ok(texts(card()).includes(EN['setup.row.week.stays']));
  fk('week-restart').click();   // switched on by hand
  assert.ok(card().textContent.includes(EN['setup.row.week.unsure']), 'its card says what is missing');
  assert.equal(fk('ai-week'), null, 'no AI while nobody knows what to leave out');
  fk('week-care').click();
  assert.deepEqual(s.went, ['care'], 'and the way there');

  const other = frame({ ...open, days: ['TU', 'TH', 'SA'] }, { ...have, ai });   // other days: a new week, off until the question has its answer
  const el = planScreen(other).body[0].querySelector('[data-row="week"]');
  assert.ok(el.cls.has('is-off') && el.textContent.includes(EN['setup.row.week.unsure']));
  other.put({ care: ['pain'], areas: ['knees'] });
  const told = planScreen(other).body[0].querySelector('[data-row="week"]');
  assert.ok(!told.cls.has('is-off') && !told.textContent.includes(EN['setup.row.week.unsure']) && told.querySelector('[data-fk="ai-week"]') !== null);

  const heart = used({ ...ADULT, care: ['heart'], target: null });
  const kept = document.createElement('div');
  kept.append(...STEP_SCREENS.care(frame(heart.open, heart.have)).body.filter(Boolean));
  assert.ok(kept.textContent.includes(EN['setup.care.again']), 'only gentle: that is kept, so it can be skipped');
}));

// ---- the draft -----------------------------------------------------------------------------------------------------------

test('"Your plan": every workout of the week opens, new, ready-made or one the rider has already', () => onPage(() => {
  const opens = (s) => {
    const card = planScreen(s).body[0].querySelectorAll('section').find((x) => x.dataset.row === 'week');
    const days = s.plan.rows.find((r) => r.id === 'week').next.filter((d) => d.what.type === 'strength');
    for (const d of days) {
      const line = card.querySelectorAll('button').find((b) => b.dataset.fk === `peek-${d.day}`);
      assert.ok(line, `${d.day} ${d.name}: nothing to tap`);
      line.click();
      const items = d.workout.blocks.flatMap((b) => b.items);
      assert.deepEqual([s.sheets.at(-1).el.querySelectorAll('li').length, items.length > 3], [items.length, true], d.name);
    }
    return days.length;
  };
  const knees = { ...ADULT, goals: ['shape'], target: null, care: ['pain'], areas: ['knees'], days: ['MO', 'WE', 'TH', 'SA'], likes: ['strength', 'yoga', 'walk'] };
  const first = frame(knees);
  assert.equal(opens(first), 3);
  const { have, open } = used(knees);
  const again = frame({ ...open, care: ['pain'], areas: ['knees'], days: ['MO', 'WE', 'TH', 'SU'] }, have);
  const ids = new Set(have.library.workouts.map((w) => w.id));
  const week = again.plan.week;
  assert.ok(week.workouts.length === 0 && week.days.filter((d) => d.what.type === 'strength').every((d) => ids.has(d.id)), 'all of them are in the list already');
  assert.equal(opens(again), 3);
  assert.equal(opens(frame({ ...ADULT, target: null, goals: ['flex'], likes: ['yoga', 'pilates', 'stretch'], minutes: 15 })), 3, 'the app\'s own routines');
}));

test('a draft waits: the first one for as long as it takes, one begun again for a day; "Go on later" keeps what changed since', () => {
  const draft = (o) => ({ v: 1, at: NOW - 3 * DAY, again: false, step: 'likes', answers: ADULT, ...o });
  assert.deepEqual([draftWaits(draft(), NOW), draftWaits(draft({ again: true }), NOW), draftWaits(draft({ again: true, at: NOW - (DRAFT_HOURS - 1) * 3_600_000 }), NOW), draftWaits({}, NOW), draftWaits(null, NOW)],
    [true, false, true, false, false]);
  const got = cleanDraft(draft(), NOW);
  const start = startAnswers({ settings: mergeSettings({ profile: { birthDate: '1985-05-04', birthYear: 1985, sex: 'female', heightCm: 170, heightSet: true, weightKg: 81 } }), now: NOW,
    weights: { entries: [{ id: 'w', at: NOW - DAY, kg: 81 }] } });
  assert.equal(resumeAnswers(got, { start, settings: EMPTY }), got.answers, 'nothing saved yet: the answers as they were');
  const on = resumeAnswers(got, { start, settings: patchSettings(EMPTY, { onboarded: true }) });
  assert.deepEqual([on.heightCm, on.kg, on.goals, on.days], [170, 81, ADULT.goals, ADULT.days], 'the height and the weight changed in the app meanwhile');
  assert.equal(resumeAnswers({ ...got, again: true }, { start, settings: patchSettings(EMPTY, { onboarded: true }) }), got.answers);
});

// ---- saving ---------------------------------------------------------------------------------------------------------------

/** The rider's app with a library of its own and everything `saveSetup` touches. */
async function app({ settings = {}, library = {} } = {}) {
  const ctx = await rider(settings);
  const said = [];
  const kv = new Map([[SETUP_KV, { v: 1 }]]);
  let lib = { workouts: [], outdoor: [], plans: [], equipment: { kinds: [], props: [] }, ...library };
  Object.assign(ctx, { said, kvMap: kv, ui: { toast: (text) => said.push(text), sheet: () => () => {} } });
  ctx.db.kv = { get: async (k, f) => kv.get(k) ?? f, set: async (k, v) => { kv.set(k, v); }, delete: async (k) => { kv.delete(k); } };
  ctx.library = { get: () => lib, update: async (fn) => {
    const next = structuredClone(lib);
    const out = fn(next);
    lib = out ?? next;
    return lib;
  } };
  ctx.saveSettings = async (patch) => {
    ctx.settings = patchSettings(ctx.settings, patch);
    ctx.events.emit('settings', { settings: ctx.settings });
  };
  return ctx;
}
const planOf = (ctx, a, o = {}) => makePlan(a, env({ settings: ctx.settings, library: ctx.library.get(), weights: ctx.weights.get(), supplements: ctx.health.supplements.entries(),
  ringing: ringingNow(ctx), ...o }));

test('saved in a browser: goals, week, weigh-in, vitamins; the draft is gone; every reminder that is on goes into one calendar file', async () => {
  const ctx = await app();
  const a = { ...ADULT, remind: { water: true } };
  const done = await saveSetup(ctx, planOf(ctx, a), { now: NOW });
  const s = ctx.settings;
  assert.deepEqual([s.onboarded, s.profileSkipped, s.profile.birthDate, s.goals.weight.kg], [true, false, '1985-05-04', 78]);
  assert.equal(ctx.library.get().plans.length, 1);
  const lib = ctx.library.get();
  const next = upNext({ plans: lib.plans, records: [], now: NOW, lookups: { bikeOn: true, strength: (id) => lib.workouts.find((w) => w.id === id) ?? null, outdoor: (id) => lib.outdoor.find((w) => w.id === id) ?? null } });
  assert.equal(next.kind, 'today', 'Today has its "Up next" at once');
  assert.deepEqual([ctx.weights.get().entries.length, ctx.health.supplements.entries().length, ctx.kvMap.has(SETUP_KV)], [1, 1, false]);
  assert.deepEqual(done.calendar.map((x) => x.id), ['train', 'vitamins', 'weigh', 'water']);
  assert.equal(done.blocked, false);
  const file = remindersFile(done.calendar, s, new Date(NOW));
  assert.match(file, /^BEGIN:VCALENDAR\r\n/);
  const events = file.split('BEGIN:VEVENT').length - 1;
  const water = done.calendar.find((x) => x.id === 'water');
  assert.equal(events, 3 + Math.floor((Number(water.to.slice(0, 2)) * 60 + Number(water.to.slice(3)) - Number(water.from.slice(0, 2)) * 60 - Number(water.from.slice(3))) / water.every) + 1);
  assert.equal(new Set([...file.matchAll(/\r\nUID:(.+)\r\n/g)].map((m) => m[1])).size, events, 'each event is its own');
  assert.doesNotMatch(file, /Vitamin D|\bkg\b/, 'no name of a supplement, no weight: calendars are shared');
  assert.deepEqual(ctx.said, []);
});

test('saved in the Android app: it posts the reminders itself and Android is asked once, with the first', async (t) => {
  const ctx = await app();
  const phone = fakeApp();
  await phoneOf(t, ctx, phone, NOW);
  assert.equal(ctx.phone.canRemind(), true);
  const done = await saveSetup(ctx, planOf(ctx, { ...ADULT, remind: { water: true } }), { now: NOW });
  assert.deepEqual(done, { calendar: [], blocked: false }, 'nothing for the calendar');
  assert.deepEqual([...phone.named.keys()].sort(), ['supplements', 'water', 'weigh-in']);
  assert.deepEqual([phone.alarm.on, phone.alarm.days, phone.alarm.time], [true, ['MO', 'WE', 'FR'], ctx.settings.goals.reminders.time]);
  const asks = phone.calls.filter((c) => c.args?.ask === true && c.args.on === true);
  assert.ok(asks.length <= 1, `asked ${asks.length} times`);
  // done again, and the weigh-in off: the phone forgets that one only
  ctx.settings = patchSettings(ctx.settings, {});
  await saveSetup(ctx, planOf(ctx, { ...ADULT, remind: { water: true, weigh: false } }, { again: true }), { now: NOW + DAY });
  assert.deepEqual([...phone.named.keys()].sort(), ['supplements', 'water']);
  assert.deepEqual(ctx.settings.goals.weighIn.days, []);
});

test('Android has notifications off: the plan is saved and the sheet says so', async (t) => {
  const ctx = await app();
  const phone = fakeApp();
  phone.android = { exact: true, notify: false };
  await phoneOf(t, ctx, phone, NOW);
  const done = await saveSetup(ctx, planOf(ctx, { ...ADULT }), { now: NOW });
  assert.equal(done.blocked, true);
  assert.equal(ctx.settings.onboarded, true);
});

test('nothing half saved: a full library changes nothing; settings that cannot be written put the library back', async (t) => {
  t.mock.method(console, 'error', () => {});
  const full = await app({ library: { workouts: Array.from({ length: 200 }, (_, i) => ({ id: `sw-${i}`, name: `W${i}`, blocks: [] })) } });
  const plan = planOf({ ...full, library: { get: () => ({ workouts: [], outdoor: [], plans: [], equipment: { kinds: [], props: [] } }) } }, ADULT);
  assert.equal(await saveSetup(full, plan, { now: NOW }), null);
  assert.deepEqual([full.settings.onboarded, full.library.get().plans.length, full.said], [false, 0, [EN['setup.row.week.full']]]);

  const ctx = await app();
  const save = ctx.saveSettings;
  ctx.saveSettings = async () => { throw new Error('quota'); };
  assert.equal(await saveSetup(ctx, planOf(ctx, ADULT), { now: NOW }), null);
  assert.deepEqual([ctx.library.get().plans, ctx.library.get().workouts, ctx.settings.onboarded, ctx.weights.get()?.entries?.length ?? 0], [[], [], false, 0]);
  assert.equal(ctx.kvMap.has(SETUP_KV), true, 'the answers are still there');
  ctx.saveSettings = save;
  assert.ok(await saveSetup(ctx, planOf(ctx, ADULT), { now: NOW }), 'and the next try works');
});

test('"Look around first": who they are is kept, so that somebody under 18 is protected from the first minute; no goal is set', async () => {
  const ctx = await app();
  await saveBasics(ctx, cleanAnswers({ ...TEEN, care: ['heart'] }), { now: NOW });
  const s = ctx.settings;
  assert.deepEqual([s.onboarded, s.profileSkipped, s.profile.birthDate, s.health.setup.gentle, s.health.setup.at], [true, false, '2011-06-10', true, null]);
  assert.deepEqual([s.goals.weeklyMinutes, s.goals.weight, ctx.library.get().plans.length], [150, null, 0]);
  const sore = await app();
  await saveBasics(sore, cleanAnswers({ ...ADULT, care: ['pain'], areas: ['knees'] }), { now: NOW });
  assert.deepEqual([sore.settings.health.setup.gentle, sore.settings.health.setup.leftOut], [false, true], 'the next setup asks where it hurts');
  assert.doesNotMatch(JSON.stringify(sore.settings), /knees|"pain/);
  const nobody = await app();
  await saveBasics(nobody, cleanAnswers({}), { now: NOW });
  assert.deepEqual([nobody.settings.onboarded, nobody.settings.profileSkipped], [true, true]);
});

// ---- the AI's week --------------------------------------------------------------------------------------------------------

test('the week from an AI: the lines of the sheet are what goes out — no illness, weight or blood —, and its answer is a week', async () => {
  const a = cleanAnswers({ ...ADULT, care: ['pain'], areas: ['knees'], labs: [{ test: 'ferritin', value: 12, unit: 'µg/L', low: 15, high: 150, at: NOW }] });
  const q = weekQuestion(a, env());
  const sent = [];
  const kv = new Map([[KEY_KV, { v: 1, keys: { claude: `sk-ant-${'test-not-a-real-key-'.repeat(2)}WXYZ` }, adult: false }]]);
  const settings = mergeSettings({ profile: { birthDate: '1985-05-04', birthYear: 1985 } });
  const ai = createAi({ getSettings: () => settings, kv: { get: async (k, f) => kv.get(k) ?? f, set: async (k, v) => { kv.set(k, v); } }, emit() {}, now: () => NOW, mock: false, lang: 'en',
    fetch: (url, init) => {
      sent.push(init.body);
      return mockFetch(url, init);
    } });
  await ai.load();
  const answer = await ai.week({ ...q, lines: q.lines.map((l) => l.text) });
  const body = sent.join('');
  const said = JSON.parse(sent[0]).messages[0].content;
  for (const l of q.lines) assert.ok(String(said).includes(l.text), l.text);
  assert.equal(String(said).split('\n').length, q.lines.length + 2, 'those lines and the tag around them, nothing else');
  assert.doesNotMatch(String(said), /knee|pain\b|kg|\bweigh(t|s) ?\d/i);
  assert.doesNotMatch(body, /ferritin|1985|82|\b78\b|\bpain\b|pregnan|vegan/i);
  const plan = makePlan({ ...a, ai: answer }, env());
  const week = plan.rows.find((r) => r.id === 'week');
  assert.ok(week.ai.why.length > 0);
  assert.deepEqual(week.next.map((d) => d.day), ADULT.days);
  assert.ok(week.next.every((d) => WEEK_KINDS.includes(d.kind) && d.sec <= 33 * 60));
  const out = limitsOf({ areas: ['knees'] }).out;
  assert.ok(plan.week.workouts.flatMap((w) => w.blocks.flatMap((b) => b.items)).every((it) => !out.has(it.ex)), 'what hurts stays out of it');
});

test('no AI for who is under 18 or gave no age; without a key one line and no button', () => {
  const doc = fakeDocument();
  const had = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = doc;
  try {
    const s = (p, tail) => ({ ctx: { ai: { info: () => ({ provider: 'claude', tails: { claude: tail } }) } }, p });
    assert.equal(aiOffer(s({ minor: true, age: 15 }, 'WXYZ'), {}, () => {}), null);
    assert.equal(aiOffer(s({ minor: false, age: null }, 'WXYZ'), {}, () => {}), null);
    const quiet = aiOffer(s({ minor: false, age: 40 }, null), {}, () => {});
    assert.deepEqual([quiet.tagName, quiet.textContent], ['P', EN['setup.ai.noKey']]);
    assert.equal(aiOffer(s({ minor: false, age: 40 }, 'WXYZ'), {}, () => {}).tagName, 'BUTTON');
  } finally {
    if (had) Object.defineProperty(globalThis, 'document', had);
    else delete globalThis.document;
  }
  assert.equal(weekQuestion(TEEN, env()), null);
  assert.equal(weekQuestion({ ...ADULT, birthDate: null }, env()), null);
});

test('blood results: only their page and the setup read them — no link, no picture, no summary for the AI, no health app', () => {
  const uses = [];
  const walk = (dir) => {
    for (const name of readdirSync(new URL(`../${dir}`, import.meta.url))) {
      const rel = `${dir}/${name}`;
      if (statSync(new URL(`../${rel}`, import.meta.url)).isDirectory()) walk(rel);
      else if (rel.endsWith('.js') && /health\.labs|core\/labs\.js|labs-sheets\.js|'labs'/.test(read(rel).replace(/^\s*\/\/.*$/gm, ''))) uses.push(rel);
    }
  };
  walk('js');
  assert.deepEqual(uses.sort(), ['js/core/health-logs.js', 'js/core/setup.js', 'js/ui/labs-sheets.js', 'js/ui/search-index.js', 'js/ui/setup-plan.js', 'js/ui/setup-save.js',
    'js/ui/setup-steps.js', 'js/ui/views/supplements.js']);
  assert.deepEqual(HEALTH_LOGS.at(-1).name, 'labs');
  const told = summarize({ settings: mergeSettings({ profile: { birthDate: '1985-05-04', birthYear: 1985 } }), records: [], labs: [{ id: 'l', at: NOW, test: 'ferritin', value: 12 }] }, { now: NOW });
  assert.doesNotMatch(JSON.stringify(told), /ferritin|labs/);
});

test('a blood result in a row: a space before the colon in French alone', () => {
  const entry = { id: 'l', at: NOW, test: 'vitD', value: 22.5, unit: 'ng/mL', low: 30, high: 50 };
  onPage(() => assert.equal(labRow(entry, { fk: 'x' }).querySelector('.list-row__title').textContent, `Vitamin D: ${labValue(entry)}`));
  assert.deepEqual([EN, FR, DE].map((D) => D['labs.row']), ['{name}: {value}', '{name}\u00a0: {value}', '{name}: {value}']);
});

// ---- Today's card -----------------------------------------------------------------------------------------------------------

test('Today offers the setup once: to who had the app before, and to who stopped in the middle; its cross closes it for good', async () => {
  const names = ['document', 'localStorage', 'matchMedia'];
  const keep = names.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  const set = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  set('document', fakeDocument());
  set('matchMedia', () => ({ matches: false }));
  try {
    const open = async ({ settings = {}, draft = null, seen = true, place = 'today' } = {}) => {
      set('localStorage', fakeStorage({ 'momentum.ui': JSON.stringify(seen ? { whatsNew: { '4.0': 1 } } : {}) }));
      const ctx = await app();
      await ctx.saveSettings({ onboarded: true, ...settings });
      if (draft) ctx.kvMap.set(SETUP_KV, draft);
      else ctx.kvMap.clear();
      let opened = 0;
      Object.assign(ctx, { dom: { h: dom.h, icon: dom.icon }, openSetup: async () => { opened += 1; }, activity: () => null });
      const cards = createHubCards(ctx, { place });
      cards.update([]);
      await tick();
      const fk = (id) => cards.cards.querySelector(`[data-fk="${id}"]`);
      return { ctx, cards, fk, text: () => cards.cards.querySelector('.notice__text')?.textContent ?? null, opened: () => opened };
    };
    const old = await open();
    assert.equal(old.text(), EN['setup.card.new']);
    old.fk('setup-go').click();
    assert.equal(old.opened(), 1);
    old.fk('setup-card-close').click();
    await tick();
    assert.deepEqual([old.text(), old.ctx.settings.health.setup.card], [null, false]);
    const left = await open({ draft: { v: 1, at: Date.now(), again: false, step: 'days', answers: {} } });
    assert.deepEqual([left.text(), left.fk('setup-go').textContent], [EN['setup.card.open'], EN['setup.card.goOn']]);
    assert.equal((await open({ settings: { health: { setup: { ...SETUP_DEFAULTS, at: NOW } } } })).text(), null, 'done already');
    assert.equal((await open({ place: 'train' })).text(), null, 'on Today only');
    assert.notEqual((await open({ seen: false })).text(), EN['setup.card.new'], 'what is new comes first');
  } finally {
    for (const [k, d] of keep) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
  }
});

// ---- the words ---------------------------------------------------------------------------------------------------------------

test('every answer has its words in three languages', () => {
  const ids = [['setup.goal.', SETUP_GOALS], ['setup.care.', CARE], ['setup.area.', PAIN_AREAS], ['setup.break.', BREAKS], ['setup.often.', SETUP_OFTEN], ['setup.known.', SETUP_KNOWN],
    ['setup.work.', SETUP_WORK], ['setup.diet.', SETUP_DIETS], ['setup.kind.', [...WEEK_KINDS, 'rest']], ['setup.fast.', FAST_CHOICES.map((f) => f.replace(':', '-'))], ['setup.remind.', REMINDERS],
    ['supp.sug.', SETUP_SUPPS], ['labs.test.', ['ferritin', 'folate', 'own']], ['setup.row.', ['goal', 'week', 'weight', 'food', 'water', 'fasting', 'vitamins', 'labs', 'remind']]];
  for (const D of [EN, FR, DE]) {
    for (const [pre, list] of ids) for (const id of list) assert.ok(D[`${pre}${id}`]?.length > 0, `${pre}${id}`);
    for (const id of SETUP_GOALS) assert.ok(D[`setup.goal.${id}.sub`], id);
  }
  assert.deepEqual([...SETUP_LIKES].sort(), [...WEEK_KINDS].sort());
  assert.deepEqual(LAB_TESTS, Object.keys(LAB_UNITS));
  assert.ok(GEAR.includes('none') && MINOR_GOALS.every((g) => SETUP_GOALS.includes(g)));
  assert.deepEqual(SETUP_SUPPS.map((id) => suppOf(suppName(id))), [...SETUP_SUPPS], 'a supplement of the list is known again by its name');
  assert.equal(suppOf(' VITAMIN d '), 'vitD');
});

test('what a person under 18 can read says nothing about losing weight, calories as a goal, fasting or the AI', () => {
  const person = who(TEEN);
  const plan = makePlan(TEEN, env());
  assert.deepEqual(plan.rows.map((r) => r.id), ['goal', 'week', 'water', 'remind']);
  assert.equal(goalText(plan.rows[0].next).includes('a week'), true);
  for (const [D, re] of [[EN, /lose|diet|fast(ing)?\b|AI\b|burn/i], [FR, /perdre|régime|jeûne|\bIA\b|brûle/i], [DE, /abnehm|Diät|fasten|\bKI\b|verbrenn/i]]) {
    for (const key of ['setup.size.lead.young', 'setup.care.doctor.young', 'setup.care.keep.young', 'setup.plan.lead.young', 'setup.row.goal.why.young', 'setup.row.water.why.age']) {
      assert.doesNotMatch(D[key], re, key);
    }
    assert.ok(D['setup.born.young'].length > 0);
  }
  assert.ok(goalWhy(plan.rows[0], person).includes('60 minutes'), 'what is advised at that age');
});

test('the night: how long it is, and what is advised only when it is short', () => {
  assert.equal(nightText(null), '');
  assert.ok(nightText({ min: 510, from: 7, to: null, short: false }).endsWith('of sleep.'));
  assert.ok(nightText({ min: 360, from: 7, to: null, short: true }).includes('7 hours or more'));
  assert.ok(nightText({ min: 420, from: 8, to: 10, short: true }).includes('8–10 hours'));
});

test('UX §9.73 holds every word of it, in the code\'s order and in three languages; §7.81, D72 and the page are written', () => {
  const ux = read('docs/UX_SPEC.md');
  const from = ux.indexOf('\n### 9.73 ') + 1;
  const rows = [...ux.slice(from, ux.indexOf('\n### ', from)).matchAll(/^\| `([\w.-]+)` \| (.+?) \| (.+?) \| (.+?) \|$/gm)].map((m) => m.slice(1));
  const en = read('js/i18n/en.js');
  const block = en.slice(en.indexOf('  // ---- 4.9 the setup'), en.indexOf('  // ---- end 4.9 the setup'));
  const keys = [...block.matchAll(/^ {2}'([\w.-]+)': /gm)].map((m) => m[1]);
  assert.ok(keys.length > 300);
  assert.deepEqual(rows.map(([k]) => k), keys);
  for (const [k, e, f, d] of rows) assert.deepEqual([e, f, d], [EN[k], FR[k], DE[k]], k);
  assert.match(ux, /^### 7\.81 The setup: goals, week and reminders in one go \(4\.9, ARCHITECTURE §10 D72\)$/m);
  assert.match(read('docs/ARCHITECTURE.md'), /^- \*\*D72 The setup: from a few answers to a plan that is ready \(4\.9\)\.\*\*/m);
  const page = read('docs/health/setup.md');
  for (const host of ['who.int', 'cdc.gov', 'nhs.uk', 'niddk.nih.gov', 'medlineplus.gov']) assert.ok(page.includes(host), host);
});

// ---- what it ships --------------------------------------------------------------------------------------------------------------

test('every file of it is there offline; the three-step start, its demo and its question about the pulse are gone', () => {
  const sw = read('sw.js');
  for (const rel of ['css/setup.css', 'js/ai/jobs.js', 'js/core/ai-week.js', 'js/core/labs.js', 'js/core/setup.js', 'js/core/setup-settings.js', 'js/core/setup-week.js', 'js/ui/labs-sheets.js',
    'js/ui/setup-ai.js', 'js/ui/setup-parts.js', 'js/ui/setup-plan.js', 'js/ui/setup-save.js', 'js/ui/setup-steps.js', 'js/ui/setup-words.js', 'js/ui/views/setup.js']) {
    assert.ok(existsSync(new URL(`../${rel}`, import.meta.url)), rel);
    assert.ok(sw.includes(`'./${rel}'`), `${rel} in PRECACHE`);
  }
  assert.ok(read('index.html').includes('css/setup.css'));
  assert.equal(existsSync(new URL('../js/ui/views/onboarding.js', import.meta.url)), false);
  assert.ok(!sw.includes('onboarding.js'));
  for (const D of [EN, FR, DE]) assert.deepEqual(Object.keys(D).filter((k) => k.startsWith('onb.')).sort(), ['onb.2.ftpKnowSub', 'onb.3.install', 'onb.3.installBtn', 'onb.skip', 'onb.stepOf']);
  assert.deepEqual(REMINDERS.length, 4);
  assert.ok(['water', 'supplements', 'weigh-in'].every((n) => PHONE_REMINDERS.includes(n)));
  assert.ok(FEATURES.some((f) => f.id === 'supplements'));
  assert.deepEqual(cleanAnswers(NO_ANSWERS), { ...NO_ANSWERS });
});

test('4.9.0, the newest release: its lines, and the numbers; the Android app stays 1.7.0', () => {
  assert.deepEqual(RELEASES[0], { v: '4.9.0', day: '2026-12-14', lines: 3 });
  assert.match(read('js/app.js'), /APP_VERSION = '4\.9\.0'/);
  assert.match(read('sw.js'), /const VERSION = '4\.9\.0'/);
  assert.match(read('android/app/build.gradle.kts'), /versionCode = 9\n\s+versionName = "1\.7\.0"/);
  const plain = (s) => s.replaceAll('­', '');
  for (const D of [EN, FR, DE]) {
    assert.ok(D['rel.r490.1'].includes(D['setup.again']), 'the row by its own name');
    assert.ok(D['rel.r490.1'].includes(D['set.title']), 'and where it is');
    assert.ok(D['rel.r490.2'].startsWith(D['setup.plan.title']) || D['rel.r490.2'].includes(D['setup.plan.title']));
    assert.ok(D['rel.r490.3'].includes(plain(D['today.feat.supplements'])), 'the page of the blood results');
    assert.equal(D['rel.r490.4'], undefined);
  }
});
