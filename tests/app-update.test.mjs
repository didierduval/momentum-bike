// Check for updates (2.3.5; UX §9.34): the version row's words (Check for updates · Checking… · the latest · offline ·
// error · Update now (2.3.x) · off during a ride or a workout), the waiting version read from the shell cache names,
// and the wiring (the button reuses the update message's applyUpdate; reg.update() asks for a newer sw.js). Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareVersions, newerVersion, updateRowModel } from '../js/core/app-update.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('versions: compared as numbers; the newest shell cache above this version is the waiting one', () => {
  assert.equal(compareVersions('2.3.10', '2.3.9'), 1);
  assert.equal(compareVersions('2.3.5', '2.3.5'), 0);
  assert.equal(compareVersions('2.2.0', '2.3.0'), -1);
  assert.equal(newerVersion(['momentum-shell-2.3.5', 'momentum-shell-2.3.6', 'other-app'], '2.3.5'), '2.3.6');
  assert.equal(newerVersion(['momentum-shell-2.3.5'], '2.3.5'), null, 'nothing newer');
  assert.equal(newerVersion(['momentum-shell-2.2.0', 'momentum-shell-2.3.5'], '2.3.5'), null, 'an old cache is not an update');
  assert.equal(newerVersion(['momentum-shell-2.4.0', 'momentum-shell-2.3.10'], '2.3.5'), '2.4.0');
});

test('the version row: Check for updates, Checking…, its answers, Update now (2.3.x), and off during an activity', () => {
  const at = (s) => updateRowModel({ version: '2.3.5', ...s });
  assert.deepEqual(at({ ready: false, check: 'idle' }).action, { key: 'upd.check', params: {}, disabled: false });
  assert.equal(at({ ready: false, check: 'idle' }).sub, null);
  assert.deepEqual(at({ ready: false, check: 'checking' }).action, { key: 'upd.checking', params: {}, disabled: true });
  assert.deepEqual(at({ ready: false, check: 'latest' }).sub, { key: 'upd.latest', params: { v: '2.3.5' } });
  assert.equal(at({ ready: false, check: 'offline' }).sub.key, 'upd.offline');
  assert.equal(at({ ready: false, check: 'error' }).sub.key, 'upd.error');
  assert.deepEqual(at({ ready: false, check: 'error' }).value, { text: '2.3.5' }, '4.3.2: no "Up to date" it does not know');
  for (const check of ['idle', 'checking', 'latest', 'offline']) assert.equal(at({ ready: false, check }).value.key, 'set.app.version.upToDate');
  const ready = at({ ready: true, newVersion: '2.3.6' });
  assert.deepEqual(ready.action, { key: 'upd.now', params: { v: '2.3.6' }, disabled: false });
  assert.equal(ready.value.key, 'set.app.version.updateReady');
  assert.equal(at({ ready: true }).action.key, 'upd.nowPlain', 'the waiting version not known yet');
  for (const s of [{ ready: false }, { ready: true, newVersion: '2.3.6' }]) {
    const m = at({ ...s, busy: true });
    assert.equal(m.action.disabled, true, 'never during a ride or a workout');
    assert.equal(m.sub.key, 'upd.busy');
  }
  for (const S of [EN, FR, DE]) {
    for (const k of ['upd.check', 'upd.checking', 'upd.now', 'upd.nowPlain', 'upd.ready', 'upd.latest', 'upd.offline',
      'upd.error', 'upd.busy']) assert.ok(S[k], k);
    assert.match(S['upd.latest'], /\{v\}/);
  }
  assert.equal(EN['upd.now'], 'Update now ({v})');
});

test('wiring: the button checks with reg.update() and updates the update message\'s way, never mid-activity', () => {
  const app = read('js/app.js');
  assert.match(app, /const update = \{ available: false, version: null, apply: \(\) => applyUpdate\(\), check: \(\) => checkForUpdate\(\) \};/);
  const check = app.slice(app.indexOf('async function checkForUpdate()'), app.indexOf('/** Activate the waiting worker'));
  assert.match(check, /await reg\.update\(\);/);
  assert.match(check, /return offline\(\) \? 'offline' : 'error';/);
  assert.match(check, /onUpdateWaiting\(\);/);
  assert.match(check, /return reg\.installing \|\| worker\?\.state === 'redundant' \? 'error' : 'latest';/, '4.3.2: refused is not the latest');
  assert.match(app, /if \(activityActive\(\) \|\| dead\) return false;/, 'applyUpdate refuses mid-activity');
  const settings = read('js/ui/views/settings.js');
  assert.match(settings, /value: m\.value\.text \?\? t\(m\.value\.key, m\.value\.params\),/);
  assert.match(settings, /if \(ctx\.activity\?\.\(\) != null \|\| state\.updateCheck === 'checking'\) return;/);
  assert.match(settings, /ctx\.update\?\.apply\?\.\(\);/);
  assert.match(read('sw.js'), /if \(data === 'SKIP_WAITING' \|\| \(data && data\.type === 'SKIP_WAITING'\)\) self\.skipWaiting\(\);/);
});
