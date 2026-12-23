// 4.0.1 (ARCHITECTURE §10 D63, UX §7.73): the bike is one machine among others — one category, Machines —, and the first
// start is about the whole day. The tile and the row are tested on a small DOM in fix21-workouts.test.mjs, the filter
// and the kilometres in strength-log.test.mjs, the welcome's form in settings-view-logic.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mergeSettings } from '../js/core/settings.js';
import { lastMachine, machinesOf, machinesPlace, machinesTitle, rememberMachine } from '../js/ui/machine-tabs.js';
import { ACTIVITY_ROWS } from '../js/ui/views/settings.js';
import { ACTIVITY_KINDS } from '../js/core/settings.js';
import { RELEASES } from '../js/ui/release-log.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const ALL = mergeSettings({});
const NO_BIKE = mergeSettings({ activities: { bike: false } });
const BIKE_ONLY = mergeSettings({ activities: { machines: false } });

/** Run `fn` with a localStorage of its own (null: none, as in a locked-down browser). */
function withStorage(start, fn) {
  const keep = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const map = new Map(Object.entries(start ?? {}));
  const store = start === null ? { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } }
    : { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)) };
  Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true, writable: true });
  try {
    return fn(map);
  } finally {
    if (keep) Object.defineProperty(globalThis, 'localStorage', keep);
    else delete globalThis.localStorage;
  }
}

test('the machines the rider uses, the category\'s name and where it opens', () => {
  assert.deepEqual(machinesOf(ALL), ['bike', 'treadmill', 'rower', 'crosstrainer']);
  assert.deepEqual(machinesOf(NO_BIKE), ['treadmill', 'rower', 'crosstrainer']);
  assert.deepEqual(machinesOf(BIKE_ONLY), ['bike']);
  assert.deepEqual(machinesOf(mergeSettings({ activities: { bike: false, machines: false } })), []);
  assert.deepEqual([ALL, NO_BIKE, BIKE_ONLY].map(machinesTitle), ['Machines', 'Machines', 'Bike']);
  withStorage({}, (map) => {
    assert.deepEqual(machinesPlace(ALL), { icon: 'bike', href: '#/ride', name: 'Machines' }, 'nothing kept: the bike');
    assert.deepEqual(machinesPlace(NO_BIKE), { icon: 'treadmill', href: '#/machine', name: 'Machines' });
    rememberMachine('crosstrainer');
    assert.deepEqual([...map], [['momentum.machine', 'crosstrainer'], ['momentum.machineType', 'crosstrainer']]);
    assert.equal(lastMachine(ALL), 'crosstrainer');
    assert.equal(lastMachine(BIKE_ONLY), 'bike', 'a machine switched off since');
    rememberMachine('bike');
    assert.deepEqual([lastMachine(ALL), lastMachine(NO_BIKE)], ['bike', 'crosstrainer'], 'without the bike: the type picked last');
    map.set('momentum.machine', 'spaceship');
    assert.equal(lastMachine(ALL), 'bike');
  });
  withStorage(null, () => {
    rememberMachine('rower');
    assert.deepEqual(machinesPlace(ALL), { icon: 'bike', href: '#/ride', name: 'Machines' }, 'no storage: the bike, no error');
  });
});

test('Settings › Activities: one row for both, in Train\'s order; every kind behind one switch', () => {
  assert.deepEqual(ACTIVITY_ROWS.map((r) => r.id), ['machines', 'outdoor', 'strength', 'stretch', 'mobility', 'yoga', 'pilates']);
  assert.deepEqual(ACTIVITY_ROWS[0].kinds, ['bike', 'machines']);
  assert.deepEqual(ACTIVITY_ROWS.flatMap((r) => r.kinds).sort(), [...ACTIVITY_KINDS].sort(), 'none lost, none twice');
  const src = read('js/ui/views/settings.js');
  assert.match(src, /save\(\{ activities: Object\.fromEntries\(kinds\.map\(\(k\) => \[k, on\]\)\) \}\);/);
  assert.match(src, /t\('set\.nobike\.row'\)/, 'the bike alone keeps its switch in Bike & heart-rate strap');
});

test('both pages carry the row; the bar stays on the start page and leaves a session; kept offline', () => {
  assert.match(read('js/ui/views/ride-home.js'), /machineTabs\(ctx, 'bike'\)/);
  assert.match(read('js/ui/views/machine.js'), /machineTabs\(this\.ctx, this\.type, \(machine\) => this\.pickType\(machine\)\)/);
  const css = read('css/machines.css');
  assert.match(css, /html\[data-route="machine"\]:has\(\.mc--live\) \.tabbar \{ display: none; \}/);
  assert.match(read('js/ui/views/machine.js'), /mc--live/);
  assert.match(css, /\.bikep:has\(\.combo-card\[data-phase="part"\]\) \.subtabs \{ display: none; \}/);
  assert.match(read('sw.js'), /'\.\/js\/ui\/machine-tabs\.js'/);
});

test('4.0.1: its three lines in three languages, by the words the screens use; the docs have the decision', () => {
  assert.deepEqual(RELEASES.find((r) => r.v === '4.0.1'), { v: '4.0.1', day: '2026-12-13', lines: 3 });
  for (const d of [EN, FR, DE]) {
    for (const word of ['bikep.title', 'mach.title', 'today.tab.train', 'tab.progress', 'set.title']) {
      assert.ok(d['rel.r401.2'].includes(d[word]), `${d[word]} in "${d['rel.r401.2']}"`);
    }
    assert.ok(d['rel.r401.3'].startsWith(`${d['tab.progress']} › ${d['hist.type.outdoor']}`));
    assert.equal(d['rel.r401.4'], undefined);
    // what sends the rider to the Train page calls it by the name on its tab (« Sport » in French since 4.0)
    for (const key of ['hist.empty.start', 'set.activities.help', 'act.lead']) assert.ok(d[key].includes(d['today.tab.train']), `${key}: ${d[key]}`);
  }
  const ux = read('docs/UX_SPEC.md');
  assert.match(ux, /\n### 7\.73 The first start, and the bike as one of the Machines \(4\.0\.1, ARCHITECTURE §10 D63\)\n/);
  assert.match(read('docs/ARCHITECTURE.md'), /\n- \*\*D63 The bike is one machine among others \(4\.0\.1\)\.\*\* /);
});
