// "Set up my goals" (4.9.0, ARCHITECTURE §10 D72, UX §7.81, docs/health/setup.md) around its rules: the questions' small
// parts (a date of birth, several choices), what a draft comes back with, what saving does on a phone and in a browser and
// when it fails, the week an AI is asked for, the card on Today, blood results that stay where they are, every word in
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
import { BREAKS, CARE, FAST_CHOICES, GEAR, NO_ANSWERS, REMINDERS, SETUP_KV, SETUP_STEPS, answered, cleanAnswers, cleanDraft, daysFor, makePlan, paceEats, personFrom,
  resumeAnswers, startAnswers, startPace, targetFits, weekQuestion, weightDir } from '../js/core/setup.js';
import { DRAFT_HOURS, MINOR_GOALS, SETUP_DEFAULTS, SETUP_DIETS, SETUP_GOALS, SETUP_KNOWN, SETUP_LIKES, SETUP_OFTEN, SETUP_WORK, draftWaits } from '../js/core/setup-settings.js';
import { PAIN_AREAS, WEEK_KINDS, allowedExercises, limitsOf, withProps } from '../js/core/setup-week.js';
import { mergeSettings, patchSettings } from '../js/core/settings.js';
import * as dom from '../js/ui/dom.js';
import { createHubCards } from '../js/ui/hub-cards.js';
import { PHONE_REMINDERS } from '../js/ui/phone-reminders.js';
import { RELEASES } from '../js/ui/release-log.js';
import { aiOffer } from '../js/ui/setup-ai.js';
import { dateOrder, readBirth, tapped } from '../js/ui/setup-parts.js';
import { remindersFile, ringingNow, saveBasics, saveSetup } from '../js/ui/setup-save.js';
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

test('the suggested pace is slower when the day\'s calories would fall under the app\'s lower limit', () => {
  assert.equal(startPace([0.25, 0.5, 0.75], 'lose'), 0.5);
  assert.equal(startPace([0.25, 0.5, 0.75], 'lose', (r) => r < 0.4), 0.25);
  assert.equal(startPace([0.25, 0.5, 0.75], 'lose', () => false), 0.25, 'none does: the slowest');
  assert.equal(startPace([0.25, 0.5], 'gain'), 0.25);
  const small = { ...ADULT, birthDate: '1960-05-04', heightCm: 155, kg: 62 };
  const eats = (rateKg) => paceEats({ kg: 59, rateKg }, who(small), { settings: EMPTY, now: NOW });
  assert.deepEqual([eats(0.5), eats(0.1)], [false, true]);
  assert.equal(paceEats({ kg: 59, rateKg: 0.5 }, who({ ...small, birthDate: null }), { settings: EMPTY, now: NOW }), true, 'not known: no objection');
  assert.deepEqual([weightDir(['move', 'gain']), weightDir(['shape'])], ['gain', null]);
  assert.deepEqual([targetFits(ADULT.target, who(ADULT)), targetFits({ kg: 50, rateKg: 0.5 }, who(ADULT)), targetFits({ kg: 78, rateKg: 1 }, who(ADULT)), targetFits(null, who(ADULT)),
    targetFits(ADULT.target, who({ ...ADULT, care: ['heart'] }))], [true, false, false, false, false]);
});

test('equipment that is not there: a floor does for a mat, a missing chair or door does not', () => {
  const all = allowedExercises({ kinds: [], limits: limitsOf() });
  const need = (prop) => all.filter((x) => x.props.includes(prop)).length;
  assert.ok(need('chair') + need('bench') > 0 && need('mat') > 0);
  assert.ok(withProps(all, []).some((x) => x.props.includes('mat')));
  assert.ok(withProps(all, []).every((x) => x.props.every((p) => ['mat', 'wall'].includes(p))));
  assert.equal(withProps(all, ['chair', 'bench', 'door', 'mat']).length, all.filter((x) => x.props.every((p) => ['chair', 'bench', 'door', 'mat', 'wall'].includes(p))).length);
});

// ---- the draft -----------------------------------------------------------------------------------------------------------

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
