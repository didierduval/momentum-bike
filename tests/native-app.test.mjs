// 3.8.0 The Android app's bridge (ARCHITECTURE §11), web half: js/native/bridge.js, bluetooth.js and platform.js,
// against a fake app answering like android/app/src/main/java/…/NativeBridge.kt. The Bluetooth part behaves like
// Chrome on Android as tests/fakes/fake-bluetooth.mjs models it, and js/ble/hrm.js runs on it unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBridge } from '../js/native/bridge.js';
import { MSG, canonicalUuid, createNativeBluetooth, requestArgs } from '../js/native/bluetooth.js';
import { CHUNK_BYTES, canShareData, installPlatform } from '../js/native/platform.js';
import { HeartRateMonitor } from '../js/ble/hrm.js';
import { FakeClock, sig } from './fakes/fake-bluetooth.mjs';

const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((resolve) => setImmediate(resolve));
};

/** The app's side: each op answered by its handler (unknown ops fail as Platform.kt answers them). */
class FakeApp extends EventTarget {
  constructor(handlers) {
    super();
    this.handlers = handlers;
    this.sent = [];
  }

  postMessage(text) {
    const msg = JSON.parse(text);
    this.sent.push(msg);
    const handler = this.handlers[msg.op];
    queueMicrotask(async () => {
      try {
        if (!handler) throw { name: 'NotSupportedError', message: `Unknown operation ${msg.op}` };
        this.deliver({ id: msg.id, ok: true, result: (await handler(msg.args ?? {})) ?? null });
      } catch (e) {
        this.deliver({ id: msg.id, ok: false, error: { name: e.name, message: e.message } });
      }
    });
  }

  deliver(obj) {
    const event = new Event('message');
    event.data = JSON.stringify(obj);
    this.dispatchEvent(event);
  }

  emit(event, data = {}) { this.deliver({ event, ...data }); }

  ops(op) { return this.sent.filter((m) => m.op === op); }
}

const deferred = () => {
  const d = {};
  d.promise = new Promise((resolve, reject) => Object.assign(d, { resolve, reject }));
  return d;
};

// ---- the bridge ----------------------------------------------------------------------------------------------------

test('bridge: hello first, results, errors as DOMException of the same name and text, events', async () => {
  const app = new FakeApp({
    hello: () => ({ protocol: 1, notify: 'default' }),
    'x.echo': (a) => ({ echo: a.v }),
    'x.fail': () => { throw { name: 'NotFoundError', message: 'User cancelled the requestDevice() chooser.' }; },
  });
  const bridge = createBridge(app);
  assert.equal(app.sent[0].op, 'hello', 'hello goes first: the app closes what an earlier page left open');
  assert.deepEqual(await bridge.ready, { protocol: 1, notify: 'default' });
  assert.deepEqual(await bridge.call('x.echo', { v: 3 }), { echo: 3 });
  await assert.rejects(bridge.call('x.fail'), (e) => e instanceof DOMException && e.name === 'NotFoundError'
    && e.message === 'User cancelled the requestDevice() chooser.');
  const got = [];
  const off = bridge.on('tick', (m) => got.push(m.n));
  app.emit('tick', { n: 1 });
  off();
  app.emit('tick', { n: 2 });
  app.deliver({ id: 999, ok: true, result: 'nobody asked' });
  const junk = new Event('message');
  junk.data = '{not json';
  app.dispatchEvent(junk);
  assert.deepEqual(got, [1]);
  assert.equal(createBridge(undefined), null, 'a browser: no bridge, nothing changes');
});

// ---- Bluetooth -------------------------------------------------------------------------------------------------------

const ID = 'C0:FF:EE:00:00:01';
const U = {
  GAP: sig(0x1800), NAME: sig(0x2a00), HRS: sig(0x180d), HR: sig(0x2a37), BATTERY: sig(0x180f), LEVEL: sig(0x2a19),
  DIS: sig(0x180a), MANUFACTURER: sig(0x2a29), CP: sig(0x2ad9),
};
const H = { NAME: 3, HR: 10, LEVEL: 20, CP: 21, MANUFACTURER: 30 };

/** A strap as the app reports it: its whole GATT table, the app's own Generic Access service included. */
function strapApp(extra = {}) {
  const tree = {
    services: [
      { uuid: U.GAP, characteristics: [{ uuid: U.NAME, handle: H.NAME, properties: { read: true } }] },
      { uuid: U.HRS, characteristics: [{ uuid: U.HR, handle: H.HR, properties: { notify: true } }] },
      { uuid: U.BATTERY.toUpperCase(), characteristics: [
        { uuid: U.LEVEL, handle: H.LEVEL, properties: { read: true, notify: true } },
        { uuid: U.CP, handle: H.CP, properties: { write: true, writeWithoutResponse: true } },
      ] },
      { uuid: U.DIS, characteristics: [{ uuid: U.MANUFACTURER, handle: H.MANUFACTURER, properties: { read: true } }] },
    ],
  };
  const reads = { [H.LEVEL]: [87], [H.MANUFACTURER]: [...Buffer.from('Polar')], [H.NAME]: [...Buffer.from('H10')] };
  const handlers = {
    hello: () => ({ protocol: 1 }),
    'ble.requestDevice': (a) => ({ id: ID, name: 'Polar H10', allowed: a.allowed }),
    'ble.getDevices': () => [{ id: ID, name: 'Polar H10', allowed: [U.HRS, U.BATTERY, U.DIS] }],
    'ble.connect': () => tree,
    'ble.read': (a) => ({ bytes: reads[a.handle] ?? [] }),
    'ble.write': () => null,
    'ble.notify': () => null,
    'ble.disconnect': () => null,
    'ble.watch': () => null,
    'ble.unwatch': () => null,
    'ble.forget': () => null,
    ...extra,
  };
  const app = new FakeApp(handlers);
  return { app, tree, bt: createNativeBluetooth(createBridge(app)) };
}

test('bluetooth: requestDevice() options checked like Chrome; UUIDs canonical', async () => {
  assert.equal(canonicalUuid(0x180d), U.HRS);
  assert.equal(canonicalUuid(U.HRS.toUpperCase()), U.HRS);
  assert.throws(() => canonicalUuid('heart_rate'), TypeError);
  assert.deepEqual(requestArgs({ filters: [{ services: [0x180d] }, { namePrefix: 'TEB' }], optionalServices: [U.BATTERY] }), {
    filters: [{ services: [U.HRS] }, { services: [], namePrefix: 'TEB' }], acceptAllDevices: false, allowed: [U.HRS, U.BATTERY],
  });
  for (const bad of [undefined, {}, { filters: [] }, { filters: [{}] }, { acceptAllDevices: true, filters: [{ name: 'x' }] }]) {
    assert.throws(() => requestArgs(bad), TypeError, JSON.stringify(bad));
  }
  const { bt, app } = strapApp();
  await assert.rejects(bt.requestDevice({ filters: [] }), TypeError);
  assert.equal(app.ops('ble.requestDevice').length, 0, 'a bad request never opens the chooser');
});

test('bluetooth: one object per device, the services asked for, one tree per connection', async () => {
  const { bt, app } = strapApp();
  const device = await bt.requestDevice({ filters: [{ services: [U.HRS] }], optionalServices: [U.BATTERY, U.DIS] });
  assert.equal(device.id, ID);
  assert.equal(device.name, 'Polar H10');
  assert.equal((await bt.getDevices())[0], device, 'getDevices() hands back the same object');
  const server = await device.gatt.connect();
  assert.equal(server, device.gatt);
  assert.equal(server.connected, true);
  assert.equal(await device.gatt.connect(), server, 'connected: resolves at once');
  assert.equal(app.ops('ble.connect').length, 1);
  const services = await server.getPrimaryServices();
  assert.deepEqual(services.map((s) => s.uuid), [U.HRS, U.BATTERY, U.DIS], 'Generic Access was not asked for');
  assert.equal((await server.getPrimaryServices())[0], services[0], 'same objects within a connection');
  assert.equal(await server.getPrimaryService(0x180f), services[1]);
  await assert.rejects(server.getPrimaryService(U.GAP), (e) => e.name === 'NotFoundError');
  const [hr] = await services[0].getCharacteristics();
  assert.deepEqual(Object.entries(hr.properties).filter(([, v]) => v).map(([k]) => k), ['notify']);
  await assert.rejects(services[0].getCharacteristic(U.LEVEL), (e) => e.name === 'NotFoundError');
});

test('bluetooth: values from reads and notifications reach the right characteristic, as a DataView', async () => {
  const { bt, app } = strapApp();
  const device = await bt.requestDevice({ filters: [{ services: [U.HRS] }], optionalServices: [U.BATTERY] });
  const [hrs, battery] = await (await device.gatt.connect()).getPrimaryServices();
  const [hr] = await hrs.getCharacteristics(U.HR);
  const [level, cp] = await battery.getCharacteristics();
  const seen = [];
  hr.addEventListener('characteristicvaluechanged', (e) => seen.push(['hr', e.target.value.getUint8(1)]));
  level.addEventListener('characteristicvaluechanged', (e) => seen.push(['level', e.target.value.getUint8(0)]));
  assert.equal(await hr.startNotifications(), hr);
  assert.deepEqual(app.ops('ble.notify').at(-1).args, { id: ID, handle: H.HR, on: true });
  app.emit('ble.value', { id: ID, handle: H.HR, bytes: [0, 72] });
  app.emit('ble.value', { id: 'AA:AA:AA:AA:AA:AA', handle: H.HR, bytes: [0, 99] });   // another device: ignored
  const dv = await level.readValue();
  assert.ok(dv instanceof DataView);
  assert.equal(dv.getUint8(0), 87);
  assert.equal(level.value, dv);
  assert.deepEqual(seen, [['hr', 72], ['level', 87]], 'Chrome fires characteristicvaluechanged for reads too');
  await assert.rejects(hr.readValue(), (e) => e.name === 'NotSupportedError' && e.message === MSG.notPermitted);
  await assert.rejects(hr.writeValueWithResponse(new Uint8Array([1])), (e) => e.name === 'NotSupportedError');
  await cp.writeValueWithResponse(new Uint8Array([0x00, 0x05]).subarray(1));
  await cp.writeValue(new DataView(new Uint8Array([7, 8]).buffer));
  assert.deepEqual(app.ops('ble.write').map((m) => [m.args.bytes, m.args.withResponse]), [[[5], true], [[7, 8], false]],
    'a view writes only its own bytes; writeValue prefers no response, like Android');
  await assert.rejects(cp.writeValueWithoutResponse(new Uint8Array(513)), (e) => e.name === 'InvalidModificationError');
  await assert.rejects(cp.writeValueWithResponse('text'), TypeError);
});

test('bluetooth: disconnect() at once, a cancelled connect, stale objects, a drop failing what was in flight', async () => {
  const gate = deferred();
  let connects = 0;
  const { bt, app, tree } = strapApp({
    'ble.connect': () => (++connects === 2 ? gate.promise : tree),
    'ble.read': () => new Promise(() => {}),   // never answers: only the drop ends it
  });
  const device = await bt.requestDevice({ filters: [{ services: [U.HRS] }], optionalServices: [U.BATTERY] });
  let events = 0;
  device.addEventListener('gattserverdisconnected', () => events++);
  const [, battery] = await (await device.gatt.connect()).getPrimaryServices();
  const [level] = await battery.getCharacteristics(U.LEVEL);

  device.gatt.disconnect();
  assert.equal(events, 1, 'disconnect() fires the event at once');
  assert.equal(device.gatt.connected, false);
  assert.deepEqual(app.ops('ble.disconnect').at(-1).args, { id: ID });
  await assert.rejects(level.readValue(), (e) => e.name === 'NetworkError' && e.message === MSG.disconnected);
  device.gatt.disconnect();
  assert.equal(events, 1, 'nothing to let go of: no second event');

  const pending = device.gatt.connect();
  assert.equal(device.gatt.connect(), pending, 'one attempt at a time');
  device.gatt.disconnect();
  await assert.rejects(pending, (e) => e.name === 'AbortError' && e.message === MSG.connectAborted);
  assert.equal(events, 1, 'a connect that never finished fires no event');
  gate.resolve(tree);
  await settle();
  assert.equal(device.gatt.connected, false, 'a late answer does not connect');

  await device.gatt.connect();
  await assert.rejects(level.readValue(), (e) => e.name === 'InvalidStateError' && e.message === MSG.characteristicGone,
    'objects of an earlier connection are gone');
  const [, battery2] = await device.gatt.getPrimaryServices();
  const [level2] = await battery2.getCharacteristics(U.LEVEL);
  const reading = level2.readValue();
  await settle();
  app.emit('ble.disconnected', { id: ID });
  await assert.rejects(reading, (e) => e.name === 'NetworkError' && e.message === MSG.disconnectedDuringOp);
  assert.equal(events, 2);
  assert.equal(device.gatt.connected, false);
  await assert.rejects(device.gatt.getPrimaryServices(), (e) => e.name === 'NetworkError' && /disconnected/.test(e.message));
});

test('bluetooth: watchAdvertisements() through the app; forget()', async () => {
  const { bt, app } = strapApp();
  const [device] = await bt.getDevices();
  const heard = [];
  device.addEventListener('advertisementreceived', (e) => heard.push([e.device, e.rssi]));
  const first = new AbortController();
  await device.watchAdvertisements({ signal: first.signal });
  assert.equal(device.watchingAdvertisements, true);
  app.emit('ble.advert', { id: ID, rssi: -61 });
  app.emit('ble.advert', { id: ID, rssi: -60 });
  assert.deepEqual(heard, [[device, -61]], 'the app stops scanning after the first advertisement');
  first.abort();
  const second = new AbortController();
  await device.watchAdvertisements({ signal: second.signal });
  second.abort();
  assert.equal(device.watchingAdvertisements, false);
  assert.equal(app.ops('ble.unwatch').length, 1, 'only a watch still running is stopped');
  await assert.rejects(device.watchAdvertisements({ signal: AbortSignal.abort() }), (e) => e.name === 'AbortError');
  await device.forget();
  assert.deepEqual(app.ops('ble.forget')[0].args, { id: ID });
  const [again] = await bt.getDevices();
  assert.notEqual(again, device, 'a device picked again after forget() is a new object');
});

test('js/ble/hrm.js runs unchanged on the app: pick, discover, subscribe, read, drop and reconnect, silent reconnect', async () => {
  const clock = new FakeClock();
  const timers = { now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout };
  const { bt, app } = strapApp();
  const hrm = new HeartRateMonitor({ bluetooth: bt, ...timers });
  const bpm = [];
  hrm.on('data', (r) => { if (r.heartRate) bpm.push(r.heartRate); });
  const done = hrm.connect();
  await clock.tick(0);
  assert.equal(await done, true, hrm.lastError);
  assert.equal(hrm.state, 'connected');
  assert.equal(hrm.info.battery, 87);
  assert.equal(hrm.info.manufacturer, 'Polar');
  assert.deepEqual(app.ops('ble.notify').map((m) => m.args.handle).sort(), [H.HR, H.LEVEL].sort());
  app.emit('ble.value', { id: ID, handle: H.HR, bytes: [0, 72] });
  await clock.tick(0);
  assert.deepEqual(bpm, [72]);

  app.emit('ble.disconnected', { id: ID });   // the strap dropped
  await clock.tick(0);
  assert.notEqual(hrm.state, 'connected');
  await clock.tick(5000);
  assert.equal(hrm.state, 'connected', hrm.lastError);
  app.emit('ble.value', { id: ID, handle: H.HR, bytes: [0, 75] });
  await clock.tick(0);
  assert.deepEqual(bpm, [72, 75]);

  // the next launch: a new page finds the strap through getDevices() and its advertising, no chooser
  const next = new FakeApp(app.handlers);
  const later = new HeartRateMonitor({ bluetooth: createNativeBluetooth(createBridge(next)), ...timers });
  const back = later.reconnectKnown(ID);
  await clock.tick(0);
  assert.equal(next.ops('ble.watch').length, 1);
  next.emit('ble.advert', { id: ID, rssi: -58 });
  await clock.tick(0);
  assert.equal(await back, true, later.lastError);
  assert.equal(later.state, 'connected');
  assert.equal(app.ops('ble.requestDevice').length + next.ops('ble.requestDevice').length, 1, 'the chooser only once');
});

// ---- the rest of the platform --------------------------------------------------------------------------------------

function platformRig() {
  const files = new Map();   // token → { name, mime, chunks }
  let tokens = 0;
  const app = new FakeApp({
    hello: () => ({ protocol: 1, notify: 'default' }),
    'app.fileBegin': (a) => {
      tokens += 1;
      files.set(`t${tokens}`, { ...a, chunks: [] });
      return { token: `t${tokens}` };
    },
    'app.fileAppend': (a) => { files.get(a.token).chunks.push(Buffer.from(a.data, 'base64')); },
    'app.saveFile': () => ({ name: 'saved' }),
    'app.openFile': () => ({ opened: true }),
    'app.share': () => null,
    'app.clipboard': () => null,
    'app.screenOn': () => null,
    'app.open': () => null,
    'app.notify': () => null,
    'app.notifications': () => 1,
    'app.closeNotifications': () => null,
    'app.requestNotifyPermission': () => 'granted',
    'app.notifyPermission': () => 'granted',
    'tts.voices': () => [{ name: 'de-de-x-deb-local', lang: 'de-DE', local: true, default: false },
      { name: 'fr-fr-x-frd-local', lang: 'fr-FR', local: true, default: true }],
    'tts.speak': () => null,
    'tts.cancel': () => null,
  });
  class Anchor {
    constructor(href, download) {
      this.href = href;
      this.attrs = new Map(download === undefined ? [] : [['download', download]]);
      this.clicked = 0;
    }

    hasAttribute(n) { return this.attrs.has(n); }

    getAttribute(n) { return this.attrs.get(n) ?? null; }

    click() { this.clicked += 1; }
  }
  const opened = [];
  let urls = 0;
  const g = {
    navigator: { storage: { persist: async () => false, persisted: async () => false } },
    URL: { createObjectURL: () => `blob:https://didierduval.github.io/${++urls}`, revokeObjectURL() {} },
    HTMLAnchorElement: Anchor,
    ServiceWorkerRegistration: class {},
    document: Object.assign(new EventTarget(), { visibilityState: 'visible' }),
    location: { href: 'https://didierduval.github.io/momentum-bike/#/home', origin: 'https://didierduval.github.io' },
    matchMedia: (q) => ({ matches: false, media: q }),
    open: (...args) => { opened.push(args); return {}; },
  };
  const bridge = createBridge(app);
  installPlatform(bridge, g);
  const fileOf = (token) => {
    const f = files.get(token);
    return { ...f, bytes: Buffer.concat(f.chunks) };
  };
  return { app, g, opened, fileOf, bridge };
}

test('platform: <a download> saves to Downloads, a calendar file opens in the calendar, other links click', async () => {
  const { app, g, fileOf } = platformRig();
  const tcx = new Blob(['<TrainingCenterDatabase/>'], { type: 'application/vnd.garmin.tcx+xml' });
  const a = new g.HTMLAnchorElement(g.URL.createObjectURL(tcx), 'ride.tcx');
  a.click();
  await settle();
  assert.equal(a.clicked, 0, 'no browser download');
  const begin = app.ops('app.fileBegin')[0].args;
  assert.deepEqual(begin, { name: 'ride.tcx', mime: 'application/vnd.garmin.tcx+xml' });
  const saved = app.ops('app.saveFile')[0].args.token;
  assert.equal(fileOf(saved).bytes.toString(), '<TrainingCenterDatabase/>');

  const ics = new g.HTMLAnchorElement(g.URL.createObjectURL(new Blob(['BEGIN:VCALENDAR'], { type: 'text/calendar' })), 'plan.ics');
  ics.click();
  await settle();
  assert.equal(app.ops('app.openFile').length, 1);
  assert.equal(app.ops('app.saveFile').length, 1);

  const link = new g.HTMLAnchorElement('https://didierduval.github.io/momentum-bike/#/home');
  link.click();
  assert.equal(link.clicked, 1);
});

test('platform: share with files in pieces; canShare; clipboard', async () => {
  const { app, g, fileOf } = platformRig();
  const bytes = Uint8Array.from({ length: CHUNK_BYTES + 5 }, (_, i) => i % 251);
  const picture = Object.assign(new Blob([bytes], { type: 'image/png' }), { name: 'ride.png' });
  assert.equal(g.navigator.canShare({ files: [picture] }), true);
  assert.equal(canShareData({}), false);
  await assert.rejects(g.navigator.share({}), TypeError);
  await g.navigator.share({ files: [picture], title: 'Ride', url: '#/r/abc' });
  assert.equal(app.ops('app.fileAppend').length, 2, 'a large file goes in pieces');
  const share = app.ops('app.share')[0].args;
  assert.deepEqual(share, { files: [{ token: share.files[0].token }], title: 'Ride', text: '',
    url: 'https://didierduval.github.io/momentum-bike/#/r/abc' });
  assert.deepEqual(fileOf(share.files[0].token).bytes, Buffer.from(bytes));
  await g.navigator.clipboard.writeText('https://didierduval.github.io/momentum-bike/');
  assert.deepEqual(app.ops('app.clipboard')[0].args, { text: 'https://didierduval.github.io/momentum-bike/' });
});

test('platform: speechSynthesis on the app’s text-to-speech', async () => {
  const { app, g } = platformRig();
  const synth = g.speechSynthesis;
  const Utterance = g.SpeechSynthesisUtterance;
  assert.deepEqual(synth.getVoices(), [], 'not loaded yet');
  let changed = 0;
  synth.addEventListener('voiceschanged', () => changed++);
  await settle();
  assert.equal(changed, 1);
  const [de] = synth.getVoices();
  assert.deepEqual(de, { name: 'de-de-x-deb-local', voiceURI: 'de-de-x-deb-local', lang: 'de-DE', localService: true, default: false });

  const u = new Utterance('Noch zehn Sekunden');
  Object.assign(u, { lang: 'de-DE', voice: de, rate: 1.1 });
  const seen = [];
  u.onstart = () => seen.push('start');
  u.onend = () => seen.push('end');
  synth.speak(u);
  assert.equal(synth.speaking, true);
  await settle();
  const said = app.ops('tts.speak')[0].args;
  assert.deepEqual({ ...said, uid: undefined }, { uid: undefined, text: 'Noch zehn Sekunden', lang: 'de-DE',
    voice: 'de-de-x-deb-local', rate: 1.1, pitch: 1, volume: 1 });
  app.emit('tts.start', { uid: said.uid });
  app.emit('tts.end', { uid: said.uid });
  assert.deepEqual(seen, ['start', 'end']);
  assert.equal(synth.speaking, false);

  const one = new Utterance('one');
  const two = new Utterance('two');
  const errors = [];
  one.onerror = (e) => errors.push(e.error);
  two.addEventListener('error', (e) => errors.push(e.error));
  synth.speak(one);
  synth.speak(two);
  synth.cancel();
  assert.deepEqual(errors, ['interrupted', 'canceled']);
  assert.equal(synth.speaking, false);
  await settle();
  app.emit('tts.error', { uid: app.ops('tts.speak')[1].args.uid, error: 'interrupted' });
  assert.equal(errors.length, 2, 'the engine’s late report changes nothing');

  const unlock = new Utterance(' ');
  let ended = false;
  unlock.onend = () => { ended = true; };
  synth.speak(unlock);
  await settle();
  assert.equal(ended, true);
  assert.equal(app.ops('tts.speak').length, 3, 'nothing to say never reaches the engine');
  assert.throws(() => synth.speak({ text: 'x' }), TypeError);
});

test('platform: the alert notification, the wake lock, installed, storage, links elsewhere', async () => {
  const { app, g, opened } = platformRig();
  await settle();
  assert.equal(g.Notification.permission, 'default', 'from the app’s hello');
  assert.throws(() => new g.Notification('x'), TypeError);
  const reg = new g.ServiceWorkerRegistration();
  await assert.rejects(reg.showNotification('Momentum', { body: 'x' }), TypeError);
  assert.equal(await g.Notification.requestPermission(), 'granted');
  assert.equal(g.Notification.permission, 'granted');
  await reg.showNotification('Momentum', { body: 'Lap 3', tag: 'ride-alert', renotify: true, icon: 'x.png' });
  assert.deepEqual(app.ops('app.notify')[0].args, { title: 'Momentum', body: 'Lap 3', tag: 'ride-alert', renotify: true });
  const open = await reg.getNotifications({ tag: 'ride-alert' });
  assert.equal(open.length, 1);
  open[0].close();
  assert.deepEqual(app.ops('app.closeNotifications')[0].args, { tag: 'ride-alert' });
  await reg.showNotification('Momentum', { body: 'Lap 4', tag: 'ride-alert', renotify: true, silent: true });
  assert.deepEqual(app.ops('app.notify').at(-1).args,
    { title: 'Momentum', body: 'Lap 4', tag: 'ride-alert', renotify: true, silent: true }, '3.15: silent reaches the app');

  const first = await g.navigator.wakeLock.request('screen');
  const second = await g.navigator.wakeLock.request();
  assert.deepEqual(app.ops('app.screenOn').map((m) => m.args.on), [true]);
  let released = 0;
  first.onrelease = () => released++;
  second.addEventListener('release', () => released++);
  await first.release();
  assert.equal(first.released, true);
  assert.deepEqual(app.ops('app.screenOn').map((m) => m.args.on), [true], 'still held by the other');
  g.document.visibilityState = 'hidden';
  g.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(released, 2, 'a hidden page lets go of every lock, as in Chrome');
  assert.deepEqual(app.ops('app.screenOn').map((m) => m.args.on), [true, false]);
  await assert.rejects(g.navigator.wakeLock.request('screen'), (e) => e.name === 'NotAllowedError');

  assert.equal(g.matchMedia('(display-mode: standalone)').matches, true);
  assert.equal(g.matchMedia(' ( display-mode:browser ) ').matches, false);
  assert.equal(g.matchMedia('(prefers-color-scheme: light)').media, '(prefers-color-scheme: light)');
  assert.equal(await g.navigator.storage.persist(), true);
  assert.equal(await g.navigator.storage.persisted(), true);

  assert.equal(g.open('https://calendar.google.com/calendar/render?action=TEMPLATE', '_blank', 'noopener'), null);
  assert.deepEqual(app.ops('app.open')[0].args, { url: 'https://calendar.google.com/calendar/render?action=TEMPLATE' });
  g.open('#/settings');
  assert.equal(opened.length, 1, 'a page of Momentum stays in the app');
});
