// Unit tests for js/data/export.js (run: node --test tests/export.test.mjs).
// TCX output is read back with a tiny DOM-free XML parser that rejects malformed markup; CSV output with a
// small RFC 4180 reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  toTCX, toCSV, csvField, escapeXml, lapRanges, slugify, backupFileName, rideFileName,
  buildBackup, toBackupText, CSV_COLUMNS, EXPORT_MIME, ESTIMATED_POWER_NOTE, BACKUP_APP, BACKUP_SCHEMA,
} from '../js/data/export.js';

// ---- tiny XML reader ----------------------------------------------------------------------------

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const BAD_AMP = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;
const XML_FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/;
const TAG = /<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[A-Za-z_][\w.:-]*="[^"<]*")*)\s*(\/?)>/y;

const decode = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (m, e) => ENTITY[e]);

function checkText(text, where) {
  if (BAD_AMP.test(text)) throw new Error(`unescaped & in ${where}: ${text.slice(0, 60)}`);
  if (text.includes('>') && where === 'attribute') throw new Error('raw > in attribute');
}

function parseAttrs(src) {
  const attrs = {};
  for (const m of src.matchAll(/([A-Za-z_][\w.:-]*)="([^"<]*)"/g)) {
    if (m[1] in attrs) throw new Error(`duplicate attribute ${m[1]}`);
    checkText(m[2], 'attribute');
    attrs[m[1]] = decode(m[2]);
  }
  return attrs;
}

/** Parse XML into { name, attrs, children, text }; throws on anything not well-formed. */
function parseXml(xml) {
  const decl = '<?xml version="1.0" encoding="UTF-8"?>';
  if (!xml.startsWith(decl)) throw new Error('XML declaration must come first');
  if (XML_FORBIDDEN.test(xml)) throw new Error('character not allowed in XML');
  const doc = { name: '#document', attrs: {}, children: [], text: '' };
  const stack = [doc];
  let pos = decl.length;
  while (pos < xml.length) {
    const lt = xml.indexOf('<', pos);
    const text = xml.slice(pos, lt === -1 ? xml.length : lt);
    checkText(text, 'text');
    stack[stack.length - 1].text += decode(text);
    if (lt === -1) break;
    TAG.lastIndex = lt;
    const m = TAG.exec(xml);
    if (!m) throw new Error(`bad markup at ${lt}: ${xml.slice(lt, lt + 40)}`);
    const [, closing, name, attrSrc, selfClosing] = m;
    if (closing) {
      const open = stack.pop();
      if (open.name !== name) throw new Error(`</${name}> closes <${open.name}>`);
    } else {
      const el = { name, attrs: parseAttrs(attrSrc), children: [], text: '' };
      stack[stack.length - 1].children.push(el);
      if (!selfClosing) stack.push(el);
    }
    pos = TAG.lastIndex;
  }
  if (stack.length !== 1) throw new Error(`unclosed <${stack[stack.length - 1].name}>`);
  if (doc.children.length !== 1 || doc.text.trim()) throw new Error('need exactly one root element');
  return doc.children[0];
}

const kids = (el, name) => el.children.filter((c) => c.name === name);
const child = (el, name) => kids(el, name)[0];
const val = (el, ...path) => path.reduce((e, n) => e && child(e, n), el)?.text;
const names = (el) => el.children.map((c) => c.name);

/** True when `list` follows the order of `schema` (each name may be absent). */
function inSchemaOrder(list, schema) {
  const idx = list.map((n) => schema.indexOf(n));
  return idx.every((i, k) => i >= 0 && (k === 0 || i >= idx[k - 1]));
}

// ---- tiny CSV reader ----------------------------------------------------------------------------

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\r' && text[i + 1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; }
    else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// ---- fixtures -----------------------------------------------------------------------------------

const START = Date.UTC(2026, 10, 25, 17, 12, 0);
const iso = (ms) => new Date(ms).toISOString();

/** Two laps of three samples with a 10 s pause between them (t jumps 2 → 13). */
function fixture() {
  const streams = {
    t: [0, 1, 2, 13, 14, 15],
    power: [150, 160.4, null, 0, 200, 210],
    cadence: [80, 82.5, null, 0, 90, 91],
    speed: [30, 30.6, null, 0, 36, 36],
    hr: [120, null, 0, 125, 130, 131],
    distance: [8.3, 16.8, 16.8, 16.8, 26.8, 36.8],
    kcal: [0.2, 0.4, 0.4, 0.4, 0.7, 1.4],
    resistance: [8, 8, 8, 9, 9, 9],
  };
  const ride = {
    id: `r${START}`, startedAt: START, endedAt: START + 16000,
    name: 'Evening <ride> & "fun"', notes: 'Legs felt <heavy> & tired',
    sources: { power: 'estimate', speed: 'bike', kcal: 'power', hr: 'grips', level: 'manual' },
    summary: { movingSec: 6, distanceM: 36.8 },
    laps: [{ index: 0, startIdx: 0, endIdx: 2, summary: {} }, { index: 1, startIdx: 3, endIdx: null, summary: {} }],
    schema: 2,
  };
  return { ride, streams };
}

const LAP_ORDER = ['TotalTimeSeconds', 'DistanceMeters', 'MaximumSpeed', 'Calories', 'AverageHeartRateBpm',
  'MaximumHeartRateBpm', 'Intensity', 'Cadence', 'TriggerMethod', 'Track', 'Notes', 'Extensions'];
const TRACKPOINT_ORDER = ['Time', 'Position', 'AltitudeMeters', 'DistanceMeters', 'HeartRateBpm', 'Cadence',
  'SensorState', 'Extensions'];

// ---- TCX ----------------------------------------------------------------------------------------

test('test XML reader rejects malformed markup (guards the checks below)', () => {
  const decl = '<?xml version="1.0" encoding="UTF-8"?>';
  assert.equal(parseXml(`${decl}\n<a x="1"><b>t &amp; u</b><c/></a>\n`).children.length, 2);
  for (const bad of [
    '<a></a>', `${decl}<a><b></a></b>`, `${decl}<a>x & y</a>`, `${decl}<a>x < y</a>`, `${decl}<a>`,
    `${decl}<a></a><b></b>`, `${decl}<a>\u0001</a>`, `${decl}<a x="1" x="2"></a>`, ` ${decl}<a></a>`,
  ]) {
    assert.throws(() => parseXml(bad), Error, JSON.stringify(bad));
  }
});

test('toTCX: well-formed TCX v2 with namespaces, Biking activity and Id', () => {
  const { ride, streams } = fixture();
  const xml = toTCX(ride, streams);
  const root = parseXml(xml);
  assert.equal(root.name, 'TrainingCenterDatabase');
  assert.equal(root.attrs.xmlns, 'http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2');
  assert.equal(root.attrs['xmlns:ns3'], 'http://www.garmin.com/xmlschemas/ActivityExtension/v2');
  const activity = child(child(root, 'Activities'), 'Activity');
  assert.equal(activity.attrs.Sport, 'Biking');
  assert.equal(val(activity, 'Id'), iso(START));
  assert.deepEqual(names(activity), ['Id', 'Lap', 'Lap', 'Notes']);
  for (const bad of ['NaN', 'undefined', 'null', 'Infinity']) assert.ok(!xml.includes(bad), bad);
});

test('toTCX: one Lap per ride lap, trackpoints per second at startedAt + t', () => {
  const { ride, streams } = fixture();
  const laps = kids(child(child(parseXml(toTCX(ride, streams)), 'Activities'), 'Activity'), 'Lap');
  assert.equal(laps.length, 2);
  const [p1, p2] = laps.map((lap) => kids(child(lap, 'Track'), 'Trackpoint'));
  assert.equal(p1.length, 3);
  assert.equal(p2.length, 3);
  assert.deepEqual([...p1, ...p2].map((p) => val(p, 'Time')), streams.t.map((t) => iso(START + t * 1000)));
  assert.equal(laps[0].attrs.StartTime, iso(START));
  assert.equal(laps[1].attrs.StartTime, iso(START + 13000), 'lap 2 starts after the pause');
  for (const lap of laps) {
    assert.ok(inSchemaOrder(names(lap), LAP_ORDER), names(lap).join());
    for (const p of kids(child(lap, 'Track'), 'Trackpoint')) {
      assert.ok(inSchemaOrder(names(p), TRACKPOINT_ORDER), names(p).join());
    }
  }
});

test('toTCX: lap totals come from the lap samples', () => {
  const { ride, streams } = fixture();
  const [l1, l2] = kids(child(child(parseXml(toTCX(ride, streams)), 'Activities'), 'Activity'), 'Lap');
  assert.equal(val(l1, 'TotalTimeSeconds'), '3');
  assert.equal(val(l1, 'DistanceMeters'), '16.8');
  assert.equal(val(l1, 'Calories'), '0');
  assert.equal(val(l1, 'MaximumSpeed'), '8.5');
  assert.equal(val(l1, 'AverageHeartRateBpm', 'Value'), '120');
  assert.equal(val(l1, 'MaximumHeartRateBpm', 'Value'), '120');
  assert.equal(val(l1, 'Intensity'), 'Active');
  assert.equal(val(l1, 'Cadence'), '81');
  assert.equal(val(l1, 'TriggerMethod'), 'Manual');
  const lx1 = child(child(l1, 'Extensions'), 'ns3:LX');
  assert.deepEqual(names(lx1), ['ns3:AvgSpeed', 'ns3:MaxBikeCadence', 'ns3:AvgWatts', 'ns3:MaxWatts']);
  assert.deepEqual(lx1.children.map((c) => c.text), ['5.6', '83', '155', '160']);

  assert.equal(val(l2, 'TotalTimeSeconds'), '3');
  assert.equal(val(l2, 'DistanceMeters'), '20');
  assert.equal(val(l2, 'Calories'), '1');
  assert.equal(val(l2, 'MaximumSpeed'), '10');
  assert.equal(val(l2, 'AverageHeartRateBpm', 'Value'), '129');
  assert.equal(val(l2, 'MaximumHeartRateBpm', 'Value'), '131');
  assert.equal(val(l2, 'Cadence'), '91', 'zero cadence excluded from the average');
  const lx2 = child(child(l2, 'Extensions'), 'ns3:LX');
  assert.deepEqual(lx2.children.map((c) => c.text), ['6.667', '91', '137', '210']);
});

test('toTCX: trackpoint values, null handling and TPX speed in m/s', () => {
  const { ride, streams } = fixture();
  const activity = child(child(parseXml(toTCX(ride, streams)), 'Activities'), 'Activity');
  const pts = kids(activity, 'Lap').flatMap((lap) => kids(child(lap, 'Track'), 'Trackpoint'));
  const tpx = (p) => child(child(p, 'Extensions'), 'ns3:TPX');

  assert.equal(val(pts[0], 'DistanceMeters'), '8.3');
  assert.equal(val(pts[0], 'HeartRateBpm', 'Value'), '120');
  assert.equal(val(pts[0], 'Cadence'), '80');
  assert.deepEqual(names(tpx(pts[0])), ['ns3:Speed', 'ns3:Watts']);
  assert.equal(val(tpx(pts[0]), 'ns3:Speed'), '8.333');
  assert.equal(val(tpx(pts[0]), 'ns3:Watts'), '150');

  assert.equal(child(pts[1], 'HeartRateBpm'), undefined, 'null HR left out');
  assert.equal(val(pts[1], 'Cadence'), '83');
  assert.equal(val(tpx(pts[1]), 'ns3:Speed'), '8.5');
  assert.equal(val(tpx(pts[1]), 'ns3:Watts'), '160');

  assert.deepEqual(names(pts[2]), ['Time', 'DistanceMeters'], 'HR 0 and all-null fields left out');

  assert.equal(val(pts[3], 'Cadence'), '0', 'a real zero is kept');
  assert.equal(val(tpx(pts[3]), 'ns3:Speed'), '0');
  assert.equal(val(tpx(pts[3]), 'ns3:Watts'), '0');
});

test('toTCX: Notes carry the estimated-power sentence then the escaped ride notes', () => {
  const { ride, streams } = fixture();
  const xml = toTCX(ride, streams);
  assert.ok(xml.includes('Legs felt &lt;heavy&gt; &amp; tired'));
  const activity = child(child(parseXml(xml), 'Activities'), 'Activity');
  assert.equal(val(activity, 'Notes'), `${ESTIMATED_POWER_NOTE}\nLegs felt <heavy> & tired`);
  assert.equal(ESTIMATED_POWER_NOTE, 'Power estimated from cadence × knob level by Momentum.');

  const bike = toTCX({ ...ride, sources: { power: 'bike' } }, streams);
  assert.equal(val(child(child(parseXml(bike), 'Activities'), 'Activity'), 'Notes'), 'Legs felt <heavy> & tired');

  const none = toTCX({ ...ride, sources: null, notes: '   ' }, streams);
  assert.deepEqual(names(child(child(parseXml(none), 'Activities'), 'Activity')), ['Id', 'Lap', 'Lap']);

  const onlyNote = toTCX({ ...ride, notes: '' }, streams);
  assert.equal(val(child(child(parseXml(onlyNote), 'Activities'), 'Activity'), 'Notes'), ESTIMATED_POWER_NOTE);
});

test('toTCX: characters XML forbids are dropped, emoji kept', () => {
  const { ride, streams } = fixture();
  const xml = toTCX({ ...ride, notes: 'a\u0001b\uD800c￾ 🚴 "q" \'s\'' }, streams);
  const notes = val(child(child(parseXml(xml), 'Activities'), 'Activity'), 'Notes');
  assert.equal(notes, `${ESTIMATED_POWER_NOTE}\nabc 🚴 "q" 's'`);
});

test('toTCX: lap boundaries ignore endIdx convention and drop empty laps', () => {
  const { ride, streams } = fixture();
  const inclusive = toTCX({ ...ride, laps: [{ startIdx: 0, endIdx: 2 }, { startIdx: 3, endIdx: 5 }] }, streams);
  const exclusive = toTCX({ ...ride, laps: [{ startIdx: 0, endIdx: 3 }, { startIdx: 3, endIdx: 6 }] }, streams);
  const unsorted = toTCX({ ...ride, laps: [{ startIdx: 3 }, { startIdx: 0 }] }, streams);
  assert.equal(inclusive, exclusive);
  assert.equal(inclusive, unsorted);
  const withEmpty = toTCX({ ...ride, laps: [{ startIdx: 0 }, { startIdx: 3 }, { startIdx: 3 }] }, streams);
  assert.equal(withEmpty, inclusive, 'a lap without samples is left out');

  const noLaps = parseXml(toTCX({ ...ride, laps: [] }, streams));
  const laps = kids(child(child(noLaps, 'Activities'), 'Activity'), 'Lap');
  assert.equal(laps.length, 1);
  assert.equal(kids(child(laps[0], 'Track'), 'Trackpoint').length, 6);
  assert.equal(val(laps[0], 'DistanceMeters'), '36.8');
  assert.equal(val(laps[0], 'Calories'), '1');
});

test('toTCX: without streams one lap is built from the summary, with no Track', () => {
  const summary = {
    movingSec: 1800, elapsedSec: 1900, distanceM: 15420, kcal: 329.4, avgHr: 142.2, maxHr: 165,
    avgCadence: 84.4, maxCadence: 101, avgPower: 171.3, maxPower: 320, avgSpeed: 30.84, maxSpeed: 41.2,
  };
  for (const streams of [null, undefined, { t: [] }]) {
    const xml = toTCX({ startedAt: START, summary, laps: [], notes: '' }, streams);
    const lap = child(child(child(parseXml(xml), 'Activities'), 'Activity'), 'Lap');
    assert.equal(lap.attrs.StartTime, iso(START));
    assert.equal(child(lap, 'Track'), undefined);
    assert.equal(val(lap, 'TotalTimeSeconds'), '1800');
    assert.equal(val(lap, 'DistanceMeters'), '15420');
    assert.equal(val(lap, 'MaximumSpeed'), '11.444');
    assert.equal(val(lap, 'Calories'), '329');
    assert.equal(val(lap, 'AverageHeartRateBpm', 'Value'), '142');
    assert.equal(val(lap, 'Cadence'), '84');
    const lx = child(child(lap, 'Extensions'), 'ns3:LX');
    assert.deepEqual(lx.children.map((c) => c.text), ['8.567', '101', '171', '320']);
  }
  const bare = parseXml(toTCX({ startedAt: START }, null));
  const lap = child(child(child(bare, 'Activities'), 'Activity'), 'Lap');
  assert.deepEqual(names(lap), ['TotalTimeSeconds', 'DistanceMeters', 'Calories', 'Intensity', 'TriggerMethod']);
});

test('toTCX: out-of-range and junk sample values are left out, missing t continues', () => {
  const streams = {
    t: [0, null, 2],
    power: [-5, 'x', 70000],
    cadence: [300, NaN, 85],
    speed: [-1, null, 25],
    hr: [0, 256, 140],
    distance: [null, 5, 10],
  };
  const xml = toTCX({ startedAt: START, laps: [{ startIdx: 0 }] }, streams);
  const pts = kids(child(child(child(child(parseXml(xml), 'Activities'), 'Activity'), 'Lap'), 'Track'), 'Trackpoint');
  assert.deepEqual(pts.map((p) => val(p, 'Time')), [0, 1, 2].map((t) => iso(START + t * 1000)));
  assert.deepEqual(names(pts[0]), ['Time']);
  assert.deepEqual(names(pts[1]), ['Time', 'DistanceMeters']);
  assert.deepEqual(names(pts[2]), ['Time', 'DistanceMeters', 'HeartRateBpm', 'Cadence', 'Extensions']);
  assert.ok(!/NaN|undefined|null/.test(xml));
});

test('toTCX / toCSV: a ride needs startedAt', () => {
  assert.throws(() => toTCX(null, null), TypeError);
  assert.throws(() => toTCX({ startedAt: 'yesterday' }, null), TypeError);
  assert.throws(() => toCSV({}, null), TypeError);
});

test('escapeXml: entities, forbidden characters, null', () => {
  assert.equal(escapeXml('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;');
  assert.equal(escapeXml(null), '');
  assert.equal(escapeXml(42), '42');
  assert.equal(escapeXml('\u0000a\tb\nc\r￿\uDC00'), 'a\tb\nc\r');
  assert.equal(escapeXml('🚴'), '🚴');
});

test('lapRanges: boundaries, clamping, numbering', () => {
  assert.deepEqual(lapRanges({ laps: [] }, 5), [{ lap: 1, from: 0, to: 5 }]);
  assert.deepEqual(lapRanges({}, 0), []);
  assert.deepEqual(lapRanges({ laps: [{ startIdx: 2 }, { startIdx: 4 }] }, 6),
    [{ lap: 1, from: 0, to: 4 }, { lap: 2, from: 4, to: 6 }]);
  assert.deepEqual(lapRanges({ laps: [{ startIdx: 0 }, { startIdx: 9 }] }, 6), [{ lap: 1, from: 0, to: 6 }]);
  assert.deepEqual(lapRanges({ laps: [{ startIdx: 0 }, { startIdx: 3 }, { startIdx: 3 }] }, 6),
    [{ lap: 1, from: 0, to: 3 }, { lap: 3, from: 3, to: 6 }]);
});

// ---- CSV ----------------------------------------------------------------------------------------

test('toCSV: header with level and power_source, CRLF rows, raw numbers, empty for null', () => {
  const { ride, streams } = fixture();
  const csv = toCSV(ride, streams);
  assert.ok(csv.endsWith('\r\n'));
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 8);
  assert.equal(lines[0], 'timestamp,time_s,lap,power_w,cadence_rpm,speed_kmh,distance_m,heart_rate_bpm,kcal,level,power_source');
  assert.deepEqual(CSV_COLUMNS, lines[0].split(','));
  assert.equal(lines[1], `${iso(START)},0,1,150,80,30,8.3,120,0.2,8,estimate`);
  assert.equal(lines[2], `${iso(START + 1000)},1,1,160.4,82.5,30.6,16.8,,0.4,8,estimate`);
  assert.equal(lines[3], `${iso(START + 2000)},2,1,,,,16.8,0,0.4,8,estimate`);
  assert.equal(lines[4], `${iso(START + 13000)},13,2,0,0,0,16.8,125,0.4,9,estimate`);
  assert.equal(lines[6], `${iso(START + 15000)},15,2,210,91,36,36.8,131,1.4,9,estimate`);
  assert.ok(!/NaN|undefined|null/.test(csv));
});

test('toCSV: parses back cell for cell; unknown power source and no streams', () => {
  const { ride, streams } = fixture();
  const rows = parseCsv(toCSV(ride, streams));
  assert.equal(rows.length, 7);
  assert.ok(rows.every((r) => r.length === CSV_COLUMNS.length));
  assert.deepEqual(rows.slice(1).map((r) => r[2]), ['1', '1', '1', '2', '2', '2']);

  const bike = parseCsv(toCSV({ ...ride, sources: { power: 'bike' } }, streams));
  assert.ok(bike.slice(1).every((r) => r[10] === 'bike'));
  const odd = parseCsv(toCSV({ ...ride, sources: { power: '=HYPERLINK("x")' } }, streams));
  assert.ok(odd.slice(1).every((r) => r[10] === ''), 'only known sources are written');
  const v1 = parseCsv(toCSV({ ...ride, sources: undefined }, streams));
  assert.ok(v1.slice(1).every((r) => r[10] === ''));

  assert.equal(toCSV(ride, null), `${CSV_COLUMNS.join(',')}\r\n`);
  const withEmptyLap = parseCsv(toCSV({ ...ride, laps: [{ startIdx: 0 }, { startIdx: 3 }, { startIdx: 3 }] }, streams));
  assert.deepEqual(withEmptyLap.slice(1).map((r) => r[2]), ['1', '1', '1', '3', '3', '3'], 'app lap numbers kept');
});

test('csvField: RFC 4180 quoting', () => {
  assert.equal(csvField('plain'), 'plain');
  assert.equal(csvField('a,b'), '"a,b"');
  assert.equal(csvField('say "hi"'), '"say ""hi"""');
  assert.equal(csvField('line1\nline2'), '"line1\nline2"');
  assert.equal(csvField('cr\rlf'), '"cr\rlf"');
  assert.equal(csvField(' lead'), '" lead"');
  assert.equal(csvField(12.5), '12.5');
  assert.equal(csvField(0), '0');
  for (const v of [null, undefined, NaN, Infinity]) assert.equal(csvField(v), '');
  const tricky = ['a,b', 'say "hi"', 'x\r\ny', '', 'end'];
  const line = `${tricky.map(csvField).join(',')}\r\n`;
  assert.deepEqual(parseCsv(line), [tricky]);
});

// ---- file names -----------------------------------------------------------------------------------

test('backupFileName: local date, json by default, txt for Web Share', () => {
  assert.equal(backupFileName(new Date(2026, 10, 26, 9, 30)), 'momentum-backup-2026-11-26.json');
  assert.equal(backupFileName(new Date(2026, 0, 5, 23, 59).getTime(), 'txt'), 'momentum-backup-2026-01-05.txt');
  assert.equal(backupFileName(new Date(2026, 0, 5), '.TXT'), 'momentum-backup-2026-01-05.txt');
  assert.equal(backupFileName('garbage'), 'momentum-backup.json');
  assert.equal(backupFileName(new Date(NaN)), 'momentum-backup.json');
});

test('rideFileName and slugify', () => {
  const at = new Date(2026, 10, 25, 18, 12).getTime();
  assert.equal(rideFileName({ startedAt: at, name: 'Evening ride' }, 'tcx'), 'momentum-2026-11-25-1812-evening-ride.tcx');
  const early = new Date(2026, 10, 25, 7, 5).getTime();
  assert.equal(rideFileName({ startedAt: early, name: 'Tempo ride · 30 min — Zone 3!' }, 'CSV'),
    'momentum-2026-11-25-0705-tempo-ride-30-min-zone-3.csv');
  assert.equal(rideFileName({ startedAt: at, name: '' }, 'tcx'), 'momentum-2026-11-25-1812-ride.tcx');
  assert.equal(rideFileName({ startedAt: at }, 'tcx'), 'momentum-2026-11-25-1812-ride.tcx');
  assert.equal(rideFileName(null, 'csv'), 'momentum-undated-ride.csv');
  assert.equal(slugify('Café Élan Über'), 'cafe-elan-uber');
  assert.equal(slugify('🚴🚴'), 'ride');
  assert.equal(slugify('--Hello--World--'), 'hello-world');
  assert.equal(slugify('x'.repeat(100)).length, 40);
  assert.equal(slugify('abc def', 'ride', 4), 'abc');
  assert.equal(slugify(null, 'fallback'), 'fallback');
});

// ---- backup -------------------------------------------------------------------------------------

test('buildBackup / toBackupText: momentum schema 2, streams keyed by ride id', () => {
  const { ride, streams } = fixture();
  const settings = { version: 2, units: 'metric' };
  const fromMap = buildBackup({ settings, rides: [ride], streams: new Map([[ride.id, streams]]), exportedAt: 1234 });
  assert.deepEqual(fromMap, {
    app: 'momentum', schema: 2, exportedAt: 1234, settings, rides: [ride], streams: { [ride.id]: streams },
  });
  assert.equal(BACKUP_APP, 'momentum');
  assert.equal(BACKUP_SCHEMA, 2);
  assert.deepEqual(buildBackup({ rides: [ride], streams: { [ride.id]: streams }, exportedAt: 1234, settings }), fromMap);
  assert.deepEqual(JSON.parse(toBackupText(fromMap)), fromMap);

  const empty = buildBackup({ exportedAt: 5 });
  assert.deepEqual(empty, { app: 'momentum', schema: 2, exportedAt: 5, settings: null, rides: [], streams: {} });
  assert.equal(typeof buildBackup().exportedAt, 'number');
  assert.equal(toBackupText(undefined), 'null');

  const typed = toBackupText(buildBackup({ streams: { r1: { t: new Float64Array([0, 1]) } }, exportedAt: 1 }));
  assert.ok(typed.includes('"r1":{"t":[0,1]}'));
});

test('EXPORT_MIME: types for Blob / File', () => {
  assert.equal(EXPORT_MIME.tcx, 'application/vnd.garmin.tcx+xml');
  assert.equal(EXPORT_MIME.csv, 'text/csv');
  assert.equal(EXPORT_MIME.txt, 'text/plain');
  assert.equal(EXPORT_MIME.json, 'application/json');
});
