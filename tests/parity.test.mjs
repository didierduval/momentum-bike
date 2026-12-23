// Keep the Android app and Chrome in step (ARCHITECTURE §11.6, the rider's standing rule): every browser feature the
// web code uses, every op and event of the app's native bridge and every manifest feature is listed here with the row
// of the doc's table that says how the other side gets it, or why it cannot. Something new fails until it is decided.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

function filesUnder(dir, ext, skip = []) {
  const out = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (skip.includes(rel)) continue;
    if (statSync(join(ROOT, rel)).isDirectory()) out.push(...filesUnder(rel, ext, skip));
    else if (rel.endsWith(ext)) out.push(rel);
  }
  return out;
}

/**
 * Source without whole-line comments, so a mention in a comment neither needs a row nor keeps a stale one alive. A file
 * type's slash and star ('image/…', any file) start no comment: they would hide the code after them.
 */
const code = (rel) => read(rel).replace(/(?<![\w*])\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

// The doc's rows (first column of the table in §11.6).
const ROW = Object.freeze({
  bluetooth: 'Bluetooth bikes and straps',
  reconnect: 'Reconnect by itself',
  files: 'Save and open files',
  share: 'Share',
  copy: 'Copy',
  speech: 'Spoken cues',
  alerts: 'Alert notifications',
  screenOn: 'Screen stays on',
  storage: 'Storage kept',
  installed: 'Installed look',
  links: 'Other sites and mail links',
  location: 'Location for outdoor activities',
  rest: 'Vibration, sounds, offline, updates and the rest',
  background: 'Recording with the screen off, live notification',
  fullscreen: 'Full screen while riding',
  shortcut: 'Shortcuts on the app icon',   // 4.16: the rider's own choice in the app (was Start ride alone)
  openLinks: 'Momentum links open the app',
  floating: 'Floating numbers',
  accounts: 'Accounts and sync',   // 3.10 (§12)
  reminders: 'Reminders when the app is closed',
  trackers: 'Reminders for water, vitamins and fasting (4.0)',   // 4.1 (app 1.5.0)
  barcode: 'Barcode on packaged food (4.0)',
  photo: 'A photo for the AI (4.0)',
  film: 'A film of an exercise (4.4)',   // app 1.7.0
  health: 'Health Connect',
  widget: 'Home-screen widget',
  buzz: 'Vibration for cues and alerts',   // 3.15 (app 1.4.0)
  friends: 'Friends: shares, cheers, challenges (4.12)',
  clip: 'A short video for friends (4.12)',
  person: 'The person in the exercises (4.22)',
  buttons: 'Buttons in reminders, Later and quiet hours',   // docs/reminders.md (app 'remindActions')
});

/** Members of `navigator` the web code reads (directly or through `const x = globalThis.navigator;`) → row. */
const NAVIGATOR = Object.freeze({
  bluetooth: ROW.bluetooth,
  share: ROW.share, canShare: ROW.share,
  clipboard: ROW.copy,
  wakeLock: ROW.screenOn,
  storage: ROW.storage,
  connection: ROW.person,   // 4.22 (D87): nothing is loaded ahead on mobile data
  permissions: ROW.alerts,
  geolocation: ROW.location,
  vibrate: ROW.rest, serviceWorker: ROW.rest, onLine: ROW.rest, languages: ROW.rest, language: ROW.rest,
  mediaDevices: ROW.barcode,   // 4.0 food: the barcode camera (the app gives no page a camera: Google's scanner there)
  userAgent: ROW.rest, userAgentData: ROW.rest, userActivation: ROW.rest, locks: ROW.rest, standalone: ROW.rest,
});

/** Other browser features, found by pattern → row. */
const GLOBALS = Object.freeze({
  Notification: [/\bNotification\b|\bshowNotification\b|\bgetNotifications\b/, ROW.alerts],
  speechSynthesis: [/\bspeechSynthesis\b|\bSpeechSynthesisUtterance\b/, ROW.speech],
  'display-mode': [/display-mode/, ROW.installed],
  beforeinstallprompt: [/beforeinstallprompt/, ROW.installed],
  'window.open': [/\b(?:window|globalThis)\??\.open\??\.?\(|_blank/, ROW.links],
  download: [/\.download\b|\bdownload:|\bcreateObjectURL\b/, ROW.files],
  requestFullscreen: [/\brequestFullscreen\b/, ROW.fullscreen],
  requestPictureInPicture: [/\brequestPictureInPicture\b|\bcaptureStream\b/, ROW.floating],
  launchQueue: [/\blaunchQueue\b/, ROW.openLinks],
  AudioContext: [/\bAudioContext\b/, ROW.rest],
  BroadcastChannel: [/\bBroadcastChannel\b/, ROW.rest],
  indexedDB: [/\bindexedDB\b/, ROW.rest],
  caches: [/\bcaches\./, ROW.rest],
  getUserMedia: [/\bgetUserMedia\b/, ROW.barcode],   // 4.0 food: reading a barcode (js/ui/food-scan.js)
  'input capture': [/\bcapture: camera\b/, ROW.photo],   // 4.0: an input that opens the camera (js/ui/tracker-parts.js)
  'input capture of a film': [/accept: 'video\/\*', capture:/, ROW.film],   // 4.4: "Film it" (js/ui/film-sheet.js)
  'input type=file': [/type: ?'file'|type="file"/, ROW.rest],
  MediaRecorder: [/\bMediaRecorder\b/, ROW.clip],   // 4.12: a short video made anew (js/social/media.js)
  'the friends\' server': [/rpc\/\$\{/, ROW.friends],   // 4.12 (js/social/server.js)
  'Sign in with Google': [/accounts\.google\.com\/gsi\/client/, ROW.accounts],   // 3.10: Chrome's way; the app's is auth.google
});

/** Watched features the web code does not use yet: a first use must get a row (and its app side). */
const WATCHED = Object.freeze({
  mediaSession: /\bmediaSession\b/, setAppBadge: /\bsetAppBadge\b/,
  documentPictureInPicture: /\bdocumentPictureInPicture\b/, filePickers: /\bshow(?:Open|Save)FilePicker\b/,
  orientationLock: /\bscreen\.orientation\b/, push: /\bpushManager\b|\bPushManager\b/, periodicSync: /\bperiodicSync\b/,
  notificationTrigger: /\bshowTrigger\b|\bTimestampTrigger\b/, eyeDropper: /\bEyeDropper\b/,
});

/** Ops and events of the native bridge (Kotlin and js/native) → row. */
const NATIVE = Object.freeze({
  'ble.requestDevice': ROW.bluetooth, 'ble.connect': ROW.bluetooth, 'ble.disconnect': ROW.bluetooth,
  'ble.read': ROW.bluetooth, 'ble.write': ROW.bluetooth, 'ble.notify': ROW.bluetooth,
  'ble.value': ROW.bluetooth, 'ble.disconnected': ROW.bluetooth,
  'ble.getDevices': ROW.reconnect, 'ble.watch': ROW.reconnect, 'ble.unwatch': ROW.reconnect,
  'ble.advert': ROW.reconnect, 'ble.forget': ROW.reconnect,
  'app.fileBegin': ROW.files, 'app.fileAppend': ROW.files, 'app.fileDrop': ROW.files,
  'app.saveFile': ROW.files, 'app.openFile': ROW.files,
  'app.share': ROW.share, 'app.clipboard': ROW.copy, 'app.open': ROW.links,
  'app.screenOn': ROW.screenOn, 'app.bars': ROW.installed,
  'app.notify': ROW.alerts, 'app.notifications': ROW.alerts, 'app.closeNotifications': ROW.alerts,
  'app.notifyPermission': ROW.alerts, 'app.requestNotifyPermission': ROW.alerts, 'live.shown': ROW.alerts,
  'tts.voices': ROW.speech, 'tts.speak': ROW.speech, 'tts.cancel': ROW.speech, 'tts.start': ROW.speech,
  'tts.end': ROW.speech, 'tts.error': ROW.speech, 'tts.voiceschanged': ROW.speech,
  'live.show': ROW.background, 'live.stop': ROW.background, 'live.action': ROW.background,
  'auth.google': ROW.accounts,
  'pip.enter': ROW.floating, 'pip.exit': ROW.floating, 'pip.change': ROW.floating,
  'remind.get': ROW.reminders, 'remind.set': ROW.reminders,
  'remind.list': ROW.trackers, 'remind.put': ROW.trackers, 'remind.exact': ROW.trackers,
  'remind.actions': ROW.buttons, 'remind.done': ROW.buttons, 'remind.prefs': ROW.buttons, 'remind.action': ROW.buttons,
  'scan.code': ROW.barcode,
  'health.status': ROW.health, 'health.enable': ROW.health, 'health.disable': ROW.health, 'health.install': ROW.health,
  'health.writeSession': ROW.health, 'health.deleteSession': ROW.health, 'health.read': ROW.health,
  'health.write': ROW.health, 'health.writeLog': ROW.health, 'health.remove': ROW.health,
  'widget.update': ROW.widget,
  'shortcuts.set': ROW.shortcut, 'shortcuts.pin': ROW.shortcut,   // 4.16 (Links.kt)
  'app.vibrate': ROW.buzz,
  'app.filmDone': ROW.film,
});
/** The bridge's own handshake: no feature of its own. */
const INTERNAL = Object.freeze(['hello']);

/** Manifest features → row. Other app-feature keys of the manifest that appear later must be added. */
const MANIFEST = Object.freeze({ shortcuts: ROW.shortcut, launch_handler: ROW.openLinks });
const MANIFEST_FEATURES = ['shortcuts', 'share_target', 'file_handlers', 'protocol_handlers', 'launch_handler',
  'handle_links', 'scope_extensions', 'note_taking', 'widgets', 'related_applications', 'display_override',
  'edge_side_panel', 'tab_strip'];

const WEB_FILES = filesUnder('js', '.js', ['js/native', 'js/i18n']);
const KOTLIN_FILES = filesUnder('android/app/src/main/java', '.kt');
const NATIVE_JS_FILES = filesUnder('js/native', '.js');

/**
 * Navigator's members, for reads through an alias: the same name can also hold a DOM element elsewhere in a file
 * (js/app.js's tab bar `nav`), so an alias only counts for members a navigator has. `navigator.x` itself always counts.
 */
const NAVIGATOR_MEMBERS = new Set(['bluetooth', 'canShare', 'clearAppBadge', 'clipboard', 'connection', 'contacts',
  'cookieEnabled', 'credentials', 'deviceMemory', 'geolocation', 'getBattery', 'getGamepads', 'gpu',
  'hardwareConcurrency', 'hid', 'ink', 'keyboard', 'language', 'languages', 'locks', 'login', 'managed',
  'maxTouchPoints', 'mediaCapabilities', 'mediaDevices', 'mediaSession', 'onLine', 'pdfViewerEnabled', 'permissions',
  'platform', 'presentation', 'requestMIDIAccess', 'requestMediaKeySystemAccess', 'scheduling', 'sendBeacon', 'serial',
  'serviceWorker', 'setAppBadge', 'share', 'standalone', 'storage', 'usb', 'userActivation', 'userAgent',
  'userAgentData', 'vendor', 'vibrate', 'virtualKeyboard', 'wakeLock', 'webdriver', 'windowControlsOverlay', 'xr']);

function navigatorMembers() {
  const found = new Map();   // member → first file
  for (const rel of WEB_FILES) {
    const src = code(rel);
    for (const m of src.matchAll(/\bnavigator\??\.(\w+)/g)) if (!found.has(m[1])) found.set(m[1], rel);
    for (const alias of src.matchAll(/(?:const|let)\s+(\w+)\s*=\s*globalThis\.navigator\s*;/g)) {
      for (const m of src.matchAll(new RegExp(`\\b${alias[1]}\\??\\.(\\w+)`, 'g'))) {
        if (NAVIGATOR_MEMBERS.has(m[1]) && !found.has(m[1])) found.set(m[1], rel);
      }
    }
  }
  return found;
}

function bridgeOps() {
  const found = new Map();
  for (const rel of KOTLIN_FILES) {
    for (const m of code(rel).matchAll(/"([a-z]{2,10}\.[a-zA-Z]{2,})"/g)) if (!found.has(m[1])) found.set(m[1], rel);
    for (const m of code(rel).matchAll(/"(hello)"/g)) found.set(m[1], rel);
  }
  for (const rel of NATIVE_JS_FILES) {
    for (const m of code(rel).matchAll(/\b(?:call|on)\(\s*'([a-z]{2,10}(?:\.[a-zA-Z]{2,})?)'/g)) {
      if (!found.has(m[1])) found.set(m[1], rel);
    }
  }
  return found;
}

function docRows() {
  const doc = read('docs/ARCHITECTURE.md');
  const start = doc.indexOf('\n### 11.6 ');
  assert.ok(start >= 0, 'ARCHITECTURE §11.6 (keeping the app and Chrome in step) is missing');
  const rest = doc.slice(start + 1);
  const end = rest.search(/\n#{2,3} /);
  const section = end < 0 ? rest : rest.slice(0, end);
  const rows = new Map();
  for (const line of section.split('\n')) {
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 4 || /^-+$/.test(cells[0]) || cells[0] === 'Feature') continue;
    rows.set(cells[0].replace(/\*\*/g, ''), cells);
  }
  return rows;
}

test('parity: every navigator member the web code uses has its row', () => {
  const found = navigatorMembers();
  for (const [member, rel] of found) {
    assert.ok(member in NAVIGATOR,
      `navigator.${member} (${rel}) is not in tests/parity.test.mjs: decide how the Android app gets it (ARCHITECTURE §11.6)`);
  }
  for (const member of Object.keys(NAVIGATOR)) {
    assert.ok(found.has(member), `navigator.${member} is no longer used: remove it from the parity list`);
  }
});

test('parity: every watched browser feature the web code uses has its row', () => {
  const all = WEB_FILES.map((rel) => [rel, code(rel)]);
  for (const [key, [re]] of Object.entries(GLOBALS)) {
    assert.ok(all.some(([, src]) => re.test(src)), `${key} is no longer used: remove it from the parity list`);
  }
  for (const [key, re] of Object.entries(WATCHED)) {
    const hit = all.find(([, src]) => re.test(src));
    assert.equal(hit, undefined,
      `${key} is now used (${hit?.[0]}): give it a row in ARCHITECTURE §11.6 and move it to GLOBALS with its app side`);
  }
});

test('parity: every op and event of the native bridge has its row, and only real ones are listed', () => {
  const found = bridgeOps();
  for (const [op, rel] of found) {
    if (INTERNAL.includes(op)) continue;
    assert.ok(op in NATIVE,
      `bridge op ${op} (${rel}) is not in tests/parity.test.mjs: say what Chrome does instead (ARCHITECTURE §11.6)`);
  }
  for (const op of Object.keys(NATIVE)) assert.ok(found.has(op), `bridge op ${op} no longer exists: remove it`);
});

test('parity: the manifest\'s app features have their row in the app', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  for (const key of MANIFEST_FEATURES) {
    if (key in manifest) assert.ok(key in MANIFEST, `manifest "${key}": decide how the Android app gets it (§11.6)`);
  }
  for (const key of Object.keys(MANIFEST)) assert.ok(key in manifest, `manifest "${key}" is gone: remove it`);
});

test('parity: the doc\'s table has every row the list points to, each with both sides and a reason', () => {
  const rows = docRows();
  const used = new Set([...Object.values(NAVIGATOR), ...Object.values(GLOBALS).map(([, row]) => row),
    ...Object.values(NATIVE), ...Object.values(MANIFEST)]);
  for (const row of used) assert.ok(rows.has(row), `ARCHITECTURE §11.6 has no row "${row}"`);
  for (const [name, [, chrome, app, why]] of rows) {
    assert.ok(chrome && app, `row "${name}": say what Chrome and the app do`);
    if (/\b(?:no|gap|only)\b/i.test(`${chrome} ${app}`)) {
      assert.ok(why.length > 20, `row "${name}": a difference needs its reason, or for a gap when it closes`);
    }
  }
  const rel = relative(ROOT, fileURLToPath(import.meta.url)).replace(/\\/g, '/');
  assert.ok(read('docs/ARCHITECTURE.md').includes(rel), 'the doc points to this test');
});
