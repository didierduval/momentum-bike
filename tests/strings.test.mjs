// Unit tests for js/ui/strings.js (run: node --test tests/strings.test.mjs). Keys and copy are checked against
// docs/UX_SPEC.md itself: every key referenced in §5–10 exists, §9 / §5.7 copy is verbatim, plus placeholder,
// plural, optional-part, unit, zone, insight, explanation and speech rendering. 2.0: the dictionary lives in
// js/i18n/en.js (re-exported by strings.js; its source rules: tests/i18n-keys.test.mjs).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  STRINGS, ERROR_KEYS, EXPLAIN_ALIASES, t, tParts, tList, speech, zoneName, zoneFull, zoneShort, zoneDescriptor,
  zoneRange, goalText, explain, insightText,
} from '../js/ui/strings.js';
import { powerZones, hrZones } from '../js/ride/metrics.js';

const UX = readFileSync(new URL('../docs/UX_SPEC.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

function section(from, to) {
  const a = UX.indexOf(from);
  const b = UX.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, `UX_SPEC section ${from} not found`);
  return UX.slice(a, b);
}

const S9 = section('\n## 9. Copy deck', '\n## 10. Charts');
const S5TO8 = section('\n## 5. Screens and states', '\n## 9. Copy deck');
const S10 = section('\n## 10. Charts', '\n## 11. ');
const S57 = section('\n### 5.7 Settings', '\n### 5.8 ');

/** Table rows of a markdown slice: [{ sub, cells }] (header and separator rows skipped). */
function tableRows(md) {
  const rows = [];
  let sub = '';
  for (const line of md.split('\n')) {
    if (line.startsWith('### ')) sub = line.slice(4, 8).trim();
    if (!line.startsWith('|') || /^\|[\s|:-]+\|$/.test(line) || /^\| (Key|Group) \|/.test(line)) continue;
    rows.push({ sub, cells: line.slice(1, line.lastIndexOf('|')).split('|').map((c) => c.trim()) });
  }
  return rows;
}

/** Keys of a §9 key cell: `a.b` / `.c` shorthand expanded, (`.one`) markers kept, parenthesised notes skipped. */
function keysOfCell(cell) {
  const keys = [];
  let prev = null;
  let depth = 0;
  for (const m of cell.matchAll(/\(|\)|`([^`]+)`/g)) {
    if (m[0] === '(') { depth += 1; continue; }
    if (m[0] === ')') { depth -= 1; continue; }
    const tok = m[1];
    if (tok === '.one') { if (prev) keys.push(`${prev}.one`); continue; }
    if (depth > 0) continue;
    const full = tok.startsWith('.') && prev ? prev.replace(/\.[^.]+$/, '') + tok : tok;
    keys.push(full);
    prev = full;
  }
  return keys;
}

/** Every key §9 defines (label.<key>, ins.title.<code> and explain rows expanded). */
function section9Keys() {
  const keys = new Set();
  for (const { sub, cells } of tableRows(S9)) {
    const [keyCell, textCell = ''] = cells;
    if (sub === '9.6') {
      for (const k of keysOfCell(keyCell)) for (const f of ['title', 'text', 'how']) keys.add(`explain.${k}.${f}`);
      continue;
    }
    if (keyCell.includes('`label.<key>`')) {
      for (const m of textCell.matchAll(/`([A-Za-z0-9]+)`/g)) keys.add(`label.${m[1]}`);
      continue;
    }
    if (keyCell.includes('<code>')) {
      for (const m of keyCell.matchAll(/`([a-z-]+)`/g)) keys.add(`ins.title.${m[1]}`);
      continue;
    }
    for (const k of keysOfCell(keyCell)) if (!k.includes('<')) keys.add(k);
  }
  return keys;
}

const KEYS9 = section9Keys();
const norm = (s) => s.replace(/\[|\]|\*\*/g, '');
const placeholders = (s) => [...s.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((m) => m[1]);

// ---- keys -----------------------------------------------------------------------------------------------------

test('every key of UX_SPEC §9 exists (incl. .one variants, label.*, ins.title.*, explain.*)', () => {
  assert.ok(KEYS9.size > 600, `parsed only ${KEYS9.size} keys from §9`);
  for (const k of ['home.greet.afternoon', 'pill.reconnecting', 'unit.days.one', 'restore.title.one', 'label.np',
    'ins.title.good-start', 'explain.maxSpeed.how', 'graph.lane.cadence', 'onb.2.ftpKnowSub', 'cel.week.sub.one']) {
    assert.ok(KEYS9.has(k), `parser missed ${k}`);
  }
  const missing = [...KEYS9].filter((k) => typeof STRINGS[k] !== 'string');
  assert.deepEqual(missing, []);
});

test('every string key referenced in UX_SPEC §5–8 and §10 exists', () => {
  const namespaces = new Set([...KEYS9].map((k) => k.split('.')[0]));
  // `bike.` is shared with settings paths (CONTRACT_CHANGES §1.1) and BikeConnection members (§2.1)
  const notCopy = new Set(['bike.lastId', 'bike.lastName', 'bike.levels', 'bike.level', 'bike.powerSource',
    'bike.powerCalibration', 'bike.speedSource', 'bike.calorieSource', 'bike.wheelMm', 'bike.state', 'bike.info',
    'bike.capabilities', 'bike.lastError', 'bike.lastErrorCode', 'bike.reconnectAttempt', 'bike.nextRetryAt',
    'bike.lastDataAt', 'bike.canReconnect',
    'sw.js',     // 2.12: §9.47 lists `sw.` keys, and §5–8 name the service worker file
    'combo.sid']);   // 3.4: §9.57 lists `combo.` keys, and §7.48 names a record's session link field
  const refs = new Set();
  for (const m of (S5TO8 + S10).matchAll(/`([a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9*]+)+)`/g)) {
    if (namespaces.has(m[1].split('.')[0]) && !notCopy.has(m[1])) refs.add(m[1]);
  }
  for (const k of ['chip.bike', 'chip.hr', 'chip.more', 'unit.days', 'unit.weeks', 'bike.tip', 'sum.big3.*']) {
    assert.ok(refs.has(k), `expected ${k} among the §5–10 references`);
  }
  for (const k of refs) {
    if (k.endsWith('.*')) assert.ok(Object.keys(STRINGS).some((s) => s.startsWith(k.slice(0, -1))), k);
    else assert.equal(typeof STRINGS[k], 'string', `missing ${k}`);
  }
});

test('key-less §9 rows and §5.7 settings rows have keys', () => {
  const lists = {
    record: ['power5', 'power60', 'power300', 'power1200', 'power3600', 'longestRide', 'farthestRide'],
    'prog.rec': ['power5', 'power60', 'power300', 'power1200', 'power3600', 'longestRide', 'farthestRide', 'mostKj',
      'highestLoad', 'longestStreak'],
    'sum.card': ['power', 'chart', 'zones', 'hr', 'cadence', 'bests', 'laps', 'curve', 'notes', 'about'],
    'prog.totals': ['week', 'month', 'year', 'all', 'rides', 'time', 'distance', 'kcal'],
    // 2.1: the hub's nine pages, then the two sub-headings (Interval alerts, Heart-rate strap); 3.7 Appearance
    'set.group': ['profile', 'goals', 'ride', 'strength', 'general', 'appearance', 'sound', 'devices', 'data', 'about',
      'alerts', 'strap'],
    'diag.section': ['connection', 'caps', 'live', 'powerCheck', 'status', 'log', 'services', 'tools'],
  };
  for (const [ns, ids] of Object.entries(lists)) {
    for (const id of ids) assert.equal(typeof STRINGS[`${ns}.${id}`], 'string', `${ns}.${id}`);
  }
  assert.deepEqual(tList('diag.sections'), lists['diag.section'].map((id) => STRINGS[`diag.section.${id}`]));
  assert.equal(t('sum.card.chart'), 'Power · heart rate · cadence');
  assert.equal(t('record.power1200'), '20-min power');
  assert.equal(t('prog.rec.highestLoad'), 'Highest training load');
});

// ---- verbatim copy --------------------------------------------------------------------------------------------

test('§9 copy is verbatim (rows without notes; optional-part and bold marks ignored)', () => {
  let compared = 0;
  for (const { sub, cells } of tableRows(S9)) {
    if (sub === '9.5' || sub === '9.6' || cells.length !== 2) continue;
    const [keyCell, text] = cells;
    if (/[(`]|\{,/.test(text) || /<|\(/.test(keyCell)) continue;
    if (/[A-Za-z]/.test(keyCell.replace(/`[^`]*`/g, ''))) continue;   // "`prog.totals` / columns / rows"
    const keys = keysOfCell(keyCell);
    const parts = keys.length === 1 ? [text] : text.split(' / ');
    if (parts.length !== keys.length) continue;
    keys.forEach((k, i) => {
      assert.equal(norm(STRINGS[k]), norm(parts[i]), `copy of ${k}`);
      compared += 1;
    });
  }
  assert.ok(compared > 450, `compared only ${compared} strings`);
});

test('§9 copy with notes, plurals and voice is transcribed correctly', () => {
  const expect = {
    'unit.days': '{n} days',
    'unit.days.one': '1 day',
    'week.perDay.one': 'Last day of the week',
    'hist.week.totals.one': '1 ride · {time} · {distance}',
    'prog.baseline.one': 'Building your baseline — 1 more day.',
    'set.demoDeleteConfirm.one': 'Delete 1 demo ride?',
    'cel.week.subLast': 'Done on the last day of the week',
    'strap.connected': '{name} · {bpm} bpm · Connected',
    'bike.hrStrapOn': '{bpm} · Strap',
    'rhead.pausedFree': 'Paused',
    'zone.wattsBottom': '< {limit} W',
    'pause.auto.noData': STRINGS['banner.noData'],
    'label.level': 'Knob level',
    'label.np': 'Weighted · NP',
    'prog.goal.sub': STRINGS['week.perDay'],
    'prog.goal.sub.one': STRINGS['week.perDay.one'],
    'rideName.zone': '{zoneName} ride',
    'set.storage.ok': '{size} · protected',
    'zmix.aria': 'Mostly zone {a} and zone {b}',
    'set.installManual': "In Chrome's ⋮ menu, tap ‘Install app’ (or ‘Add to Home screen’).",
    'err.permissionLegacy': 'Chrome needs Location permission, with Location turned on.',
  };
  for (const [k, v] of Object.entries(expect)) assert.equal(STRINGS[k], v, k);
});

test('§9.6 explanation titles and texts are verbatim (D6 changes the calorie efficiency to 22 %)', () => {
  let compared = 0;
  for (const { sub, cells } of tableRows(S9)) {
    if (sub !== '9.6') continue;
    const [keyCell, title, text, how] = cells;
    for (const k of keysOfCell(keyCell)) {
      const mine = (f) => STRINGS[`explain.${k}.${f}`];
      assert.equal(mine('title'), title, `title of ${k}`);
      if (!/\(controllable|\(virtual|\(bike source/.test(text)) assert.equal(norm(mine('text')), text, k);
      if (how === '—') assert.equal(mine('how'), '', `${k} has no how text`);
      else if (!/^\{(est|teb6)\}|\(bike source/.test(how) && k !== 'kcal') assert.equal(mine('how'), how, k);
      compared += 1;
    }
  }
  assert.ok(compared >= 40, `compared only ${compared} explanations`);
  assert.match(STRINGS['explain.kcal.how'], /about 22 % efficient/);
});

test('§5.7 settings rows, groups and help texts are in the dictionary', () => {
  // 2.1: Strength's Get ready, Move on by itself, Rep sets and Moving pictures are the Workout options sheet's rows
  // 3.4: Switch sides is the sheet's row too, in the player's new namespace (play.switch)
  // 3.10: Settings › Account's rows are the account's own strings (acc.*)
  // 3.15: Floating numbers, Notification numbers and Home-screen widget are their sheets' own (scr.*, D58)
  // 4.9: Set up my goals is the setup's own (setup.again, D72); 4.10: the Walkthrough page's are the walkthrough's (tour.set.*, D74)
  // General › Reminders is its sheet's own (rem.title, docs/reminders.md); 4.16: Shortcuts is its sheet's own (sc.*, ARCHITECTURE §11.7)
  const setValues = Object.entries(STRINGS).filter(([k]) => k.startsWith('set.') || k.startsWith('wopt.')
    || k.startsWith('play.') || k.startsWith('acc.') || k.startsWith('scr.') || k.startsWith('tour.set.') || k === 'setup.again'
    || k === 'rem.title' || k.startsWith('sc.')).map(([, v]) => v);
  const all = Object.values(STRINGS).map((v) => norm(v).toLowerCase());
  let rowsSeen = 0;
  for (const { cells } of tableRows(S57)) {
    const [group, row, , , , help = ''] = cells;
    if (group) assert.ok(setValues.includes(group), `group ${group}`);
    if (row && !row.includes('{')) { assert.ok(setValues.includes(row), `row title ${row}`); rowsSeen += 1; }
    for (const m of `${row} ${help}`.matchAll(/"([^"]+)"/g)) {
      if (/MB|12 Nov|1\.0\.0/.test(m[1])) continue;   // examples, not copy
      assert.ok(all.some((v) => v.includes(m[1].toLowerCase())), `help text "${m[1]}"`);
    }
  }
  assert.ok(rowsSeen >= 58, `saw only ${rowsSeen} settings rows`);   // 2.1: the hub's 60 rows, less 2 named {…}
});

// ---- dictionary hygiene ---------------------------------------------------------------------------------------

test('templates are well formed and every placeholder gets substituted', () => {
  for (const [key, tpl] of Object.entries(STRINGS)) {
    assert.equal(typeof tpl, 'string', key);
    let depth = 0;
    for (const c of tpl) {
      if (c === '[') depth += 1;
      if (c === ']') depth -= 1;
      assert.ok(depth >= 0, `unbalanced ] in ${key}`);
    }
    assert.equal(depth, 0, `unbalanced [ in ${key}`);
    assert.equal((tpl.match(/\*\*/g) ?? []).length % 2, 0, `odd ** in ${key}`);
    const params = Object.fromEntries(placeholders(tpl).map((p) => [p, 'X']));
    const out = t(key, params);
    assert.doesNotMatch(out, /[{}[\]]|\*\*|undefined|NaN/, `${key} → ${out}`);
  }
});

test('no icon glyphs in copy (2.0: legend marks ● ■ ▲ ★ are drawn too) and every .one variant has a {n} base string', () => {
  for (const [key, v] of Object.entries(STRINGS)) {
    assert.doesNotMatch(v, /[♥✓⏸▲▼↑↓↻⚡⚑✕●■★]/u, key);
    if (key.endsWith('.one')) assert.ok(placeholders(STRINGS[key.slice(0, -4)] ?? '').includes('n'), key);
  }
  for (const key of Object.values(ERROR_KEYS)) assert.equal(typeof STRINGS[key], 'string', key);
});

// ---- t() ------------------------------------------------------------------------------------------------------

test('t: placeholders, missing values and missing keys', () => {
  assert.equal(t('week.done', { value: 162, goal: 150 }), 'Goal done — 162 of 150 min');
  assert.equal(t('hero.ctxPower', { avg: '168', pct: '86' }), 'avg 168 · 86% FTP');
  assert.equal(t('week.toGo', {}), '-- min to go');
  assert.equal(t('week.toGo', { n: null }), '-- min to go');
  assert.equal(t('week.toGo', { n: NaN }), '-- min to go');
  assert.equal(t('week.toGo', { n: 12.345 }), '12.35 min to go');
  assert.equal(t('no.such.key'), 'no.such.key');
  assert.equal(t('constructor'), 'constructor');
  assert.equal(t('common.dash'), '--');
  assert.equal(t('cue.pause'), '');
});

test('t: .one plural when n is 1 (number or string), never for 0 or 2', () => {
  assert.equal(t('unit.days', { n: 1 }), '1 day');
  assert.equal(t('unit.days', { n: '1' }), '1 day');
  assert.equal(t('unit.days', { n: 0 }), '0 days');
  assert.equal(t('unit.days', { n: 2 }), '2 days');
  assert.equal(t('week.perDay', { n: 1, perDay: 30 }), 'Last day of the week');
  assert.equal(t('week.perDay', { n: 5, perDay: 17 }), '5 days left · about 17 min a day');
  assert.equal(t('restore.title', { n: 1 }), 'Restore 1 activity?');
  assert.equal(t('restore.title', { n: 12 }), 'Restore 12 activities?');
  assert.equal(t('badge.streak', { n: 1 }), '1-day streak');   // no .one variant → base text
});

test('t: optional parts, bold marks and typed values', () => {
  const lap = { n: 2, time: { sec: 600 }, watts: 172, delta: { signed: 6 }, rpm: 85, bpm: 141 };
  assert.equal(t('cue.lap', lap), 'Lap 2 · 10:00 · 172 W (+6) · 85 rpm · 141 bpm');   // UX §7.7 example
  assert.equal(t('cue.lap', { ...lap, delta: { signed: -2 }, bpm: null }), 'Lap 2 · 10:00 · 172 W (−2) · 85 rpm');
  assert.equal(t('cue.lap', { n: 1, time: { sec: 600 }, watts: '--', rpm: 85 }), 'Lap 1 · 10:00 · 85 rpm');
  assert.equal(t('chart.readout.ride', { time: '12:30', watts: 172, z: 3, rpm: 85 }), '12:30 · 172 W · Z3 · 85 rpm');
  assert.equal(t('sr.tile', { label: 'Power', value: 172, unit: 'watts', est: true, n: 3, zoneName: 'Tempo' }),
    'Power, 172 watts, estimated, zone 3, Tempo');
  assert.equal(t('sr.tile', { label: 'Cadence', value: 84, unit: 'rpm', low: 81, high: 89 }),
    'Cadence, 84 rpm, target 81 to 89');
  assert.equal(t('sr.tile', { label: 'Level', value: 8, est: false }), 'Level, 8');
  const pr = { window: { key: 'cue.window.300' }, watts: 231 };
  assert.equal(t('cue.pr', { ...pr, est: true }), 'New 5-min best — 231 W est.');
  assert.equal(t('cue.pr', pr), 'New 5-min best — 231 W');
  assert.equal(t('cue.half', { left: { sec: 900 } }), 'Halfway — 15:00 to go');
  assert.equal(t('cue.half', { left: { m: 2400 } }), 'Halfway — 2.4 km to go');
  assert.equal(t('cue.half', { left: { kcal: 150 } }), 'Halfway — 150 kcal to go');
  assert.equal(t('resume.link', { countdown: '4:51' }), 'Ended too soon? Resume ride · 4:51');
  assert.deepEqual(tParts('resume.link', { countdown: '4:51' }), [
    { text: 'Ended too soon? ', bold: false }, { text: 'Resume ride', bold: true }, { text: ' · ', bold: false },
    { text: '4:51', bold: false, param: 'countdown' }]);
  assert.deepEqual(tParts('hero.ctxPower', { avg: '168', pct: '86' }).filter((p) => p.param).map((p) => p.param),
    ['avg', 'pct']);
  assert.deepEqual(tList('laps.col'), ['#', 'Time', 'km', 'W', 'rpm', 'bpm']);
});

test('t: imperial units swap literal km / km/h / kg, never in unit names or the units labels', () => {
  const imp = { units: 'imperial' };
  assert.equal(t('goal.distance', { n: 5, ...imp }), '5 mi');
  assert.equal(t('rhead.toGoKm', { value: '2.4', ...imp }), '2.4 mi to go');
  assert.equal(t('cue.lastKm', { n: 1, ...imp }), '1 mi to go.');
  assert.equal(t('set.autolap.10km', imp), 'Every 10 mi');
  assert.equal(t('sum.laps.col', imp), '# · Time · mi · Avg W · NP · rpm · bpm · Δ W');
  assert.equal(t('cue.half', { left: { m: 5000 }, ...imp }), 'Halfway — 3.1 mi to go');
  assert.equal(t('set.units.metric', imp), 'Metric · kg, km');
  assert.equal(t('set.you.units.metric', imp), 'Metric · kg, km');
  assert.equal(t('unit.kmh', imp), 'km/h');
  assert.equal(t('goal.distance', { n: 10 }), '10 km');
});

// ---- zones ----------------------------------------------------------------------------------------------------

test('zone wording (UX §2.2)', () => {
  assert.equal(zoneFull(3), 'Zone 3 · Tempo — comfortably hard');
  assert.equal(zoneShort(3), 'Z3 Tempo');
  assert.equal(zoneDescriptor(3), 'Comfortably hard');
  assert.equal(zoneDescriptor(3, 'power', { sentence: false }), 'comfortably hard');
  assert.equal(zoneName(5), 'VO2 max');
  assert.equal(zoneFull(3, 'hr'), 'Zone 3 · Moderate — steady, short sentences');
  assert.equal(zoneShort(5, 'hr'), 'Z5 Maximum');
  assert.equal(zoneDescriptor(5, 'hr'), 'All-out');
  for (const bad of [0, 8, null, undefined, 2.5, '3']) {
    assert.equal(zoneFull(bad), '');
    assert.equal(zoneShort(bad), '');
    assert.equal(zoneDescriptor(bad), '');
  }
  assert.equal(zoneName(6, 'hr'), '');
});

test('zoneRange: ⌈low⌉ … ⌈high⌉ − 1, "<" bottom and "≥" top zones (FTP 200, max HR 182)', () => {
  assert.equal(zoneRange({ min: 150, max: 180 }), '150–179 W');
  assert.equal(zoneRange({ min: 0, max: 110 }), '< 110 W');
  assert.equal(zoneRange({ min: 300, max: Infinity }), '≥ 300 W');
  assert.equal(zoneRange({ lowW: 150, highW: 180 }), '150–179 W');   // metrics.targetBand shape
  const p = powerZones(200).map((z) => zoneRange(z));
  assert.deepEqual(p,
    ['< 110 W', '110–149 W', '150–179 W', '180–209 W', '210–239 W', '240–299 W', '≥ 300 W']);
  const h = hrZones(182).map((z) => zoneRange(z, 'hr'));
  assert.equal(h[0], '< 110 bpm');
  assert.equal(h[2], '128–145 bpm');
  assert.equal(h[4], '≥ 164 bpm');
  assert.equal(zoneRange(null), '');
  assert.equal(zoneRange({ min: NaN, max: 10 }), '');
});

// ---- goals, explanations, insights -----------------------------------------------------------------------------

test('goalText in title and header styles', () => {
  assert.equal(goalText(null), 'Free ride');
  assert.equal(goalText({ type: 'free', value: null, zone: null }), 'Free ride');
  assert.equal(goalText({ type: 'time', value: 1800 }), '30 minutes');
  assert.equal(goalText({ type: 'time', value: 1800 }, { style: 'header' }), '30 min');
  assert.equal(goalText({ type: 'distance', value: 10000 }), '10 km');
  assert.equal(goalText({ type: 'distance', value: 8046.72 }, { units: 'imperial' }), '5 mi');
  assert.equal(goalText({ type: 'kcal', value: 300 }), '300 kcal');
  assert.equal(goalText({ type: 'zone', value: 1800, zone: 3 }), '30 min · Tempo');
  assert.equal(goalText({ type: 'zone', value: 1800, zone: 3 }, { style: 'header' }), 'Tempo');
});

test('explain: aliases and variants (estimated, manual knob, control, virtual, provisional)', () => {
  for (const [alias, target] of Object.entries(EXPLAIN_ALIASES)) {
    assert.equal(explain(alias).title, explain(target).title);
  }
  const est = explain('power', { estimated: true, params: { cal: 100 } });
  assert.equal(est.title, 'Power · watts');
  assert.match(est.how, /^Your bike can't measure power\..*calibration \(100 %\)/);
  assert.equal(explain('power').how, 'Reported by your bike.');
  assert.equal(explain('cadence', { manualKnob: false }).how, '');
  assert.match(explain('cadence').how, /pedal sensor/);
  assert.equal(explain('level', { control: true }).title, 'Resistance');
  assert.equal(explain('level', { control: true }).text, 'The resistance Momentum sets on your bike.');
  assert.match(explain('level', { params: { n: 16 } }).text, /1 is lightest, 16 is hardest/);
  assert.equal(explain('speed').how, '');
  assert.match(explain('speed', { virtual: true }).text, /flat road/);
  assert.equal(explain('records').how, '');
  assert.match(explain('ftp', { provisional: true }).how, /starting guess/);
  assert.equal(explain('powerZone').text, 'Seven effort bands from Recovery to Sprint, based on your FTP.');
  assert.equal(explain('powerZone', { params: { n: 3, name: 'Tempo', descriptor: 'comfortably hard' } }).text,
    'Seven effort bands from Recovery to Sprint, based on your FTP. Right now: Zone 3 · Tempo — comfortably hard.');
  assert.deepEqual(explain('nope'), { key: 'nope', title: '', text: '', how: '' });
});

test('insightText composes the UX §9.7 sentences from metrics.insights() codes', () => {
  const base = { title: 'nice', zones: [2, 3], push: '5min', recovery: 'fresh', fallback: null,
    week: { minutes: 98, goal: 150, met: false, remaining: 52 } };
  const r = insightText(base, { movingSec: 1920 }, {});
  assert.equal(r.title, 'Nice ride.');
  assert.equal(r.sentence,
    'Mostly Endurance and Tempo, with one strong 5-minute push. You should feel fresh again by tomorrow.');
  assert.deepEqual(r.sentenceParts.filter((p) => p.bold).map((p) => p.text), ['Endurance', 'Tempo']);
  assert.equal(r.weekLine, 'This week: 98 of 150 min — 52 min to go.');
  const one = insightText({ ...base, title: 'strong', zones: [3], push: '1min', recovery: 'rest',
    week: { minutes: 162, goal: 150, met: true, remaining: 0 } });
  assert.equal(one.title, 'Strong ride.');
  assert.equal(one.sentence, 'Mostly Tempo, with a hard 1-minute burst. Take a few easy days.');
  assert.equal(one.weekLine, 'Weekly goal done: 162 of 150 min.');
  const plain = insightText({ ...base, title: 'easy', zones: [1], push: null, recovery: null });
  assert.equal(plain.sentence, 'Mostly Recovery.');
  const noFtp = insightText({ ...base, zones: null, push: null, recovery: null, fallback: 'no-ftp' },
    { movingSec: 1920, avgPower: 168.4 });
  assert.equal(noFtp.sentence, '32 min at 168 W on average. Set your FTP to see which effort zones you rode in.');
  const noPower = insightText({ ...base, zones: null, fallback: 'no-power' }, { movingSec: 5880, avgCadence: 82 });
  assert.equal(noPower.sentence, '1 h 38 min at 82 rpm on average.');
  const demo = insightText({ ...base, title: 'demo', week: null });
  assert.equal(demo.title, 'Demo ride.');
  assert.equal(demo.weekLine, "Demo rides don't count toward your week.");
  assert.deepEqual(insightText(null), { title: '', sentence: '', sentenceParts: [], weekLine: '' });
  for (const code of ['good-start', 'strong', 'easy', 'nice', 'demo']) {
    assert.notEqual(insightText({ title: code }).title, '');
  }
});

// ---- speech ---------------------------------------------------------------------------------------------------

test('speech: voice variants with "about", unit words and parts without data left out (UX §8, §9.5)', () => {
  assert.equal(speech('cue.start'), 'Ride started.');
  assert.equal(speech('cue.pause'), 'Paused.');
  assert.equal(speech('toast.connected'), 'Bike connected.');
  assert.equal(speech('cue.lap', { n: 3, minutes: { sec: 600 }, watts: 172 }), 'Lap 3. 10 minutes. About 172 watts.');
  assert.equal(speech('cue.lap', { n: 3, minutes: { sec: 600 }, watts: 172, estimated: false }),
    'Lap 3. 10 minutes. 172 watts.');
  assert.equal(speech('cue.lap', { n: 3, minutes: { sec: 600 }, watts: null }), 'Lap 3. 10 minutes.');
  assert.equal(speech('cue.half', { left: { sec: 900 } }), 'Halfway. 15 minutes to go.');
  assert.equal(speech('cue.lastTime'), '5 minutes left. Finish strong.');
  assert.equal(speech('cue.lastKm', { distance: { m: 1000 } }), '1 kilometre to go.');
  assert.equal(speech('cue.lastKm', { distance: { m: 1609.344 }, units: 'imperial' }), '1 mile to go.');
  assert.equal(speech('cue.lastKcal', { n: 30 }), '30 kcal to go.');
  assert.equal(speech('cue.goal', { goal: { sec: 1800 } }), 'Goal complete. 30 minutes done.');
  assert.equal(speech('cue.goal', { goal: { m: 10000 } }), 'Goal complete. 10 kilometres done.');
  assert.equal(speech('cue.week', { goal: 150 }), "That's your weekly goal. 150 minutes.");
  assert.equal(speech('cue.above'), 'Ease off a little.');
  assert.equal(speech('cue.below'), 'Push a little.');
  assert.equal(speech('cue.pr', { window: { key: 'cue.window.300' }, watts: 231 }),
    'New 5-minute best. About 231 watts.');
  assert.equal(speech('cue.bikeLost'), 'Bike disconnected. Reconnecting.');
  assert.equal(speech('cue.saved', { minutes: { sec: 1920 } }), 'Ride saved. 32 minutes.');
  assert.equal(speech('cue.periodic', { minutes: { sec: 1200 }, distance: { m: 10400 }, watts: 172.4, bpm: 141 }),
    '20 minutes. 10.4 kilometres. About 172 watts. Heart rate 141.');
  assert.equal(speech('cue.periodic', { minutes: { sec: 3900 }, distance: { m: 10460 }, units: 'imperial', bpm: null }),
    '1 hour 5 minutes. 6.5 miles.');
  assert.equal(speech('set.testVoice'), 'Momentum is ready.');
  assert.equal(speech('no.such.key'), '');
});

test('every §9.5 row with a voice text speaks it', () => {
  let rows = 0;
  for (const { sub, cells } of tableRows(S9)) {
    if (sub !== '9.5' || cells.length !== 3 || cells[2] === '—') continue;
    for (const k of keysOfCell(cells[0])) {
      if (k === 'cue.strapBack' || k.startsWith('toast.') && k !== 'toast.connected') continue;   // voice "—"
      assert.notEqual(speech(k, { n: 1, left: { sec: 60 }, goal: 30, window: { key: 'cue.window.60' }, watts: 200,
        minutes: { sec: 60 }, distance: { m: 1000 } }), '', k);
      rows += 1;
    }
  }
  assert.ok(rows >= 15, `checked only ${rows} voice keys`);
});
