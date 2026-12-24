// Does every screen fit the smallest page the app is used on? 320 x 648 CSS px, in English, French and German.
//   node tools/look/check.mjs [--pics <folder>] [--lang fr,de] [--only food,walk] [--root <checkout>]
// Opens the pages, the sheets, a ride on the demo bike, every phase of a workout and a walk in the real app, and ends
// with 1 when something sticks out, is cut, or the page reports an error. --pics: a picture of every place that has a
// fault. README.md says the rest.
import { parseArgs } from 'node:util';
import { EXCEPTIONS } from './exceptions.mjs';
import { start, sleep } from './app.mjs';
import { PAGES, SHEETS, closeSheets } from './pages.mjs';

const { values: ask } = parseArgs({ options: { pics: { type: 'string' }, lang: { type: 'string', default: 'en,fr,de' },
  only: { type: 'string', default: '' }, root: { type: 'string' }, theme: { type: 'string', default: 'dark' } } });
const only = ask.only.split(',').filter(Boolean);
/** --only walk: the place 'walk' and all whose names go on after a dash. */
const wanted = (name) => !only.length || only.some((x) => name === x || name.startsWith(`${x}-`));
const began = Date.now();
/** How often a start reads every ride: once, for everybody (db.rides.list, 4.17.1). */
const START_READS = 1;
const found = [];      // { lang, place, kind, at, text, by }
const used = new Set();
let places = 0;

/** One part of the tour in one language: its own tab, so that a ride does not change the pages. */
async function tour(look, lang, [part, run, query = '']) {
  let app, place = part, seen = 0;
  const mine = [];      // what this part finds; it counts when the caller takes it
  const fault = (f) => mine.push({ lang, place, ...f });
  const see = async (name, must = [], first = '') => {
    place = name;
    if (!wanted(name)) return;
    seen += 1;
    const { faults, used: u } = await app.measure({ must, allow: EXCEPTIONS }, first);
    for (const i of u) used.add(i);
    for (const e of await app.errors()) if (!/^warn: /.test(e)) faults.push({ kind: 'error', at: 'the page', text: '', by: e.split('\n').slice(0, 2).join(' ') });
    faults.forEach(fault);
    if (faults.length && ask.pics) await app.shot(`${lang}-${name}`);
  };
  try {
    app = await look.open({ lang, theme: ask.theme, data: 'rides', out: ask.pics, query });
    await run(app, see, (name, kind, by) => { place = name; fault({ kind, at: name, text: '', by }); });
  } catch (err) {
    fault({ kind: 'stopped', at: part, text: '', by: String(err.message).split('\n')[0] });
    if (app && ask.pics) await app.shot(`${lang}-${place}-stopped`).catch(() => {});
  } finally {
    await app?.close().catch(() => {});
    console.error(`${String(Math.round((Date.now() - began) / 1000)).padStart(4)} s  ${lang} ${part}`);
  }
  return { mine, seen };
}

async function pages(app, see, wrong) {
  if (wanted('start')) {
    await sleep(1500);   // the first start repairs what the made-up rides lack; the second has nothing to write
    await app.page.go();
    await app.until('window.__momentumBooted && document.querySelector("#view")?.textContent.length > 20', 60000);
    await sleep(1500);
    const reads = await app.run('window.__rideReads');
    if (reads > START_READS) wrong('start', 'slow', `it reads every ride ${reads} times, ${START_READS} may`);
  }
  for (const [name, hash] of Object.entries(PAGES)) {
    if (!wanted(name)) continue;
    await app.show(hash);
    await see(name);
  }
}

async function sheets(app, see, wrong) {
  for (const [name, [hash, ...taps]] of Object.entries(SHEETS)) {
    if (!wanted(name)) continue;
    await app.show(hash);
    for (const x of taps) await app.tap(x);
    // a sheet that reads its data or its code first comes a moment after the page is still
    await app.until('!!window.__look.top()', 4000).then(() => app.settle(), () => {});
    if (!await app.run('!!window.__look.top()')) { wrong(name, 'stopped', `no sheet opens after a tap on ${taps.at(-1)}`); continue; }
    await see(name);
    if (!await closeSheets(app)) throw new Error(`${name} did not close`);
  }
}

/** The ride screen: the demo bike pedals; both sizes of the numbers. */
async function ride(app, see) {
  await app.show('#/ride');
  await app.tap('[data-fk=start]', { wait: 1200 });
  await app.speed(8); await sleep(5000); await app.speed(1);
  // the demo rider is in another zone each time: the longest name goes into the pill by hand
  const names = await app.run(`import('/js/ui/strings.js').then((S) => [1, 2, 3, 4, 5, 6, 7].map((i) => S.zoneName(i, 'power')))`);
  const longest = names.sort((x, y) => y.length - x.length)[0];
  await see('ride', ['.rc__lap', '.rc__pause'], `const pill = document.querySelector('.zone-pill__name'); if (pill) pill.textContent = ${JSON.stringify(longest)};`);
  await app.run(`window.__momentum.saveSettings({ display: { numberSize: 'l' } })`); await sleep(400);
  await see('ride-large');
}

/**
 * The phases of the workout player (playerPhase() in js/ui/strength-live.js), each once; "-side" when the set has a left
 * and a right. No one workout has them all: the dumbbells have repetitions with a weight, the circuit has timed sets.
 */
async function player(app, see, { name, id, phases, options = null }) {
  const must = ['.sp-ctl__btn--pause', '.sp-ctl__btn--skip'];
  const phase = () => app.run(`import('/js/ui/strength-live.js').then((m) => { const s = window.__momentum.strength.stats(), p = m.playerPhase(s); return p + (s.step?.side && /^(reps|timed)$/.test(p) ? '-side' : ''); })`);
  await app.show(`#/workout/${id}`);
  if (options) await app.run(`window.__momentum.saveSettings({ strength: ${JSON.stringify(options)} })`);
  await app.tap('.btn--xl', { wait: 600 });
  const left = new Set(phases);
  for (let i = 0; i < 90 && left.size; i += 1) {
    const now = await phase();
    if (now === 'done') break;
    if (left.delete(now)) {
      await sleep(400);
      await see(`${name}-${now}`, now === 'rest' ? [...must, '.sp-rest__adj:first-child', '.sp-rest__adj:last-child'] : must);
      if (now === 'rest') {   // a changed rest asks whether to keep it; then Pause and its sheet
        await app.tap('.sp-rest__adj', { nth: 1, wait: 400 });
        await see(`${name}-rest-changed`, must);
        await app.tap('.sp-ctl__btn--pause', { wait: 600 });
        await see(`${name}-paused`);
        await app.run('window.__momentum.strength.resume()');
        await sleep(400);
      }
    }
    if (/^(lead|timed|auto)/.test(now)) {   // it ends by the clock: only then come the change of sides and the waiting
      await app.speed(20);
      for (let k = 0; k < 80 && await phase() === now; k += 1) await sleep(50);
      await app.speed(1);
    } else await app.run(`window.__momentum.strength.${/^reps|^timeUp/.test(now) ? 'completeSet' : /^waiting/.test(now) ? 'go' : 'skip'}()`);
  }
  if (left.size) throw new Error(`${name}: never came to ${[...left].join(', ')}`);
  for (let i = 0; i < 150 && await phase() !== 'done'; i += 1) await app.run('window.__momentum.strength.skip()');
  await sleep(700);
  await see(`${name}-done`);
}

/** 4.18.0: a workout with weights done whole, and the card that offers a heavier one: before and after the tap. */
async function next(app, see) {
  await app.run(`window.__momentum.library.update((l) => { l.equipment = { ...l.equipment, kinds: ['dumbbell'], dumbbells: [4, 6, 8, 10, 12, 16], pairs: true }; })`);
  await app.show('#/workout/st-dumbbell');
  await app.tap('.btn--xl', { wait: 600 });
  const phase = () => app.run('window.__momentum.strength.stats().phase');
  for (let p, i = 0; i < 150 && (p = await phase()) !== 'complete'; i += 1) await app.run(`window.__momentum.strength.${p === 'work' ? 'completeSet' : 'skip'}()`);
  for (let i = 0; i < 40 && !await app.run('!!document.querySelector(".ssum-next")'); i += 1) await sleep(200);
  await sleep(700);
  const card = 'document.querySelector(".ssum-next").scrollIntoView({ block: "center" });';
  await see('next-time', ['[data-fk=next-use]'], card);
  await app.tap('[data-fk=next-use]', { wait: 500 });
  await see('next-time-saved', [], card);
}

/** A walk by simulated GPS: the numbers, the map, paused. */
async function walk(app, see) {
  const bar = ['.od-pause', '.od-finish'];
  let north = 52.52;
  const step = () => { north += 0.00009; return app.run(`window.__pos(${north}, 13.405)`); };
  await app.show('#/outdoor');
  await app.tap('[data-fk=sport-walk]');
  await app.tap('[data-fk=start]', { wait: 600 });
  for (let i = 0; i < 12; i += 1) { await app.run('window.__speed(8)'); await step(); await sleep(250); }
  await app.speed(1);
  await see('walk', bar);
  await app.tap('[data-fk=view-map]', { wait: 500 });
  await see('walk-map', bar);
  await app.tap('[data-fk=pause]', { wait: 500 });
  await see('walk-paused', ['.od-finish']);
}

/** 4.18.0: Up next on a free day with a workout of Tuesday's still open and a next one after it. */
async function open(app, see) {
  // the made-up day has a ride already: a free day has none. Deleted from here the page must be told
  await app.run(`(async () => { const { events, db: { rides } } = window.__momentum; for (const r of await rides.list()) if (new Date(r.startedAt).toDateString() === new Date().toDateString()) { await rides.delete(r.id); events.emit('ride-deleted', { id: r.id }); } })()`);
  await app.run(`window.__momentum.library.update((l) => ({ ...l, plans: l.plans.map((p) => ({ ...p, entries: p.entries.slice(0, 2).map((e, i) =>
    ({ ...e, what: { type: 'strength', id: 'st-legs' }, rule: { ...e.rule, days: [i ? 'SA' : 'TU'] } })) })) }))`);
  for (const [name, hash] of [['open-today', '#/today'], ['open-train', '#/workouts']]) {
    await app.show(hash);
    await app.until(`!!document.querySelector('.upnext-slot [data-kind="open"]')`, 4000).then(() => app.settle(), () => {});
    if (!await app.run(`!!document.querySelector('.upnext-slot [data-kind="open"]')`)) throw new Error('nothing is offered once more');
    await see(name);
  }
}

/**
 * 4.19.0: the sheet of an activity added by hand where it is tallest. A start still to come is refused in two lines:
 * when adding, the sheet must still show whole; when changing, where Delete stands under Save, the message must be
 * brought into view.
 */
async function hand(app, see) {
  const refused = async (name) => {
    await app.run(`(() => { const sheet = window.__look.top(), day = sheet.querySelector('input[type="date"]'), time = sheet.querySelector('input[type="time"]');
      day.value = day.max; time.value = '23:59'; for (const e of [day, time]) e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await app.tap('[data-fk=hand-save]');
    await see(name, ['[data-fk=hand-save]', '.field__error']);
    if (!await closeSheets(app)) throw new Error(`${name} did not close`);
  };
  const [page, day] = SHEETS['sheet-add-activity'];
  await app.show(page);
  await app.tap(day);
  await refused('hand-add-refused');
  await app.show(PAGES['an-activity']);
  await app.tap('.topbar__actions > .icon-btn:last-child');   // its ⋯, then the first row: Change…
  await app.tap('.sheet--menu .list-row');
  await see('hand-change', ['[data-fk=hand-save]', '[data-fk=hand-delete]']);
  await refused('hand-change-refused');
}

/** [name, what it does, the app's flags]: one tab each. */
const PARTS = [
  ['pages', pages], ['sheets', sheets], ['open', open], ['ride', ride, '&demo=1'],
  ['reps', (app, see) => player(app, see, { name: 'reps', id: 'st-dumbbell', phases: ['ready', 'reps', 'reps-side', 'rest'] })],
  ['timed', (app, see) => player(app, see, { name: 'timed', id: 'st-core-10', phases: ['lead', 'timed', 'timed-side', 'switch'] })],
  ['wait', (app, see) => player(app, see, { name: 'wait', id: 'st-full-body', phases: ['auto', 'timeUp', 'waiting'], options: { autoNext: false, repSets: 'auto' } })],
  ['next', next],
  ['walk', walk],
  ['hand', hand],
].filter(([name]) => !only.length || (name in { pages, sheets } ? Object.keys(name === 'pages' ? PAGES : SHEETS).some(wanted) : wanted(name) || only.some((x) => x.startsWith(`${name}-`))));

const look = await start({ root: ask.root });
for (const sign of ['SIGINT', 'SIGTERM']) process.once(sign, () => look.stop().finally(() => process.exit(130)));
try {
  // a few tabs at once: the waiting is for the page's clock, not for the processor
  const todo = PARTS.flatMap((part) => ask.lang.split(',').map((lang) => [lang, part]));
  const count = ({ mine, seen }) => { found.push(...mine); places += seen; };
  const again = [];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let x; (x = todo.shift());) { const got = await tour(look, ...x); if (got.mine.some((y) => y.kind === 'stopped')) again.push([x, got]); else count(got); }
  }));
  // on a busy computer a tap can get lost between the tabs: a part that stopped goes once more, alone. What is broken stops again
  for (const [x, first] of again) {
    const got = await tour(look, ...x);
    if (!got.mine.length) console.log(`(${x[0]} ${x[1][0]} stopped once with the others and is good alone: ${first.mine.find((y) => y.kind === 'stopped').by})`);
    count(got);
  }
} finally { await look.stop(); }

// the same fault in three languages or on ten pages is one line
const lines = new Map();
for (const f of found) {
  const key = [f.kind, f.at, /error|stopped/.test(f.kind) ? f.by : ''].join('|');
  const l = lines.get(key) ?? { ...f, on: [] };
  if (!l.on.includes(`${f.lang} ${f.place}`)) l.on.push(`${f.lang} ${f.place}`);
  lines.set(key, l);
}
for (const l of lines.values()) console.log(`${l.kind.padEnd(8)} ${l.at}  ${l.text ? `"${l.text}"  ` : ''}${l.by}\n         ${l.on.slice(0, 8).join(', ')}${l.on.length > 8 ? ` and ${l.on.length - 8} more` : ''}`);
if (!only.length && !ask.root) EXCEPTIONS.forEach((x, i) => { if (!used.has(i)) console.log(`(the exception for ${x.sel} is not needed any more)`); });
console.log(`${lines.size ? `${lines.size} faults` : 'Everything fits'}: ${places} screens in ${Math.round((Date.now() - began) / 1000)} s`);
process.exitCode = lines.size ? 1 : 0;
