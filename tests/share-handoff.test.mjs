// Links that open in the installed app (2.3.3; PLAN §7.3): js/core/share-handoff.js with real BroadcastChannels (the
// lock holder takes a code and answers, a window with no holder gets no answer, the dev databases don't hear each
// other, a bad message is ignored), the launch target's code, the repeat guard, and app.js's wiring (the launch queue
// before the lock, the hand-off before "Use here", the "Sent to Momentum" screen without it). Run: npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REPEAT_MS, handoffChannelName, isRepeat, launchRide, launchShare, listenForShares, sendToHolder, shareMessage }
  from '../js/core/share-handoff.js';
import { STRINGS as EN } from '../js/i18n/en.js';
import { STRINGS as FR } from '../js/i18n/fr.js';
import { STRINGS as DE } from '../js/i18n/de.js';

const CODE = 'eJyrVkrLz1eyUlAqSk1RqgUAKDIFJA';
const APP = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');

test('launchShare: the code of a launch target, else null', () => {
  assert.deepEqual(launchShare(`https://example.test/momentum-bike/#/add?z=${CODE}&v=1`), { code: CODE, v: 1 });
  assert.deepEqual(launchShare(`https://example.test/momentum-bike/?db=t#/add?z=${CODE}&v=2`), { code: CODE, v: 2 });
  assert.equal(launchShare('https://example.test/momentum-bike/#/workouts'), null);
  assert.equal(launchShare('https://example.test/momentum-bike/#/add'), null, 'no code: nothing to open');
  assert.equal(launchShare('https://example.test/momentum-bike/'), null);
  assert.equal(launchShare('not a url'), null);
  assert.equal(launchShare(undefined), null);
});

test('shareMessage, isRepeat and the channel names', () => {
  assert.deepEqual(shareMessage({ type: 'share', id: 'a', code: CODE, v: 1 }), { id: 'a', code: CODE, v: 1 });
  assert.equal(shareMessage({ type: 'share', id: 'a', code: 'x y', v: 1 }), null);
  assert.equal(shareMessage({ type: 'share', id: 'a', code: 'short', v: 1 }), null);
  assert.equal(shareMessage({ type: 'ack', id: 'a' }), null);
  assert.equal(shareMessage(null), null);
  assert.equal(shareMessage({ type: 'share', id: 'a', code: CODE, v: 'x' }).v, 1);
  assert.equal(isRepeat({ code: CODE, at: 1000 }, CODE, 1000 + REPEAT_MS - 1), true);
  assert.equal(isRepeat({ code: CODE, at: 1000 }, CODE, 1000 + REPEAT_MS), false);
  assert.equal(isRepeat({ code: CODE, at: 1000 }, 'other-code', 1001), false);
  assert.equal(isRepeat(null, CODE, 1), false);
  assert.equal(handoffChannelName(null), 'momentum-share');
  assert.equal(handoffChannelName('sam-test'), 'momentum-share:sam-test');
});

test('the lock holder takes a code sent from another window and answers it', async () => {
  const holder = new BroadcastChannel('momentum-share:t-handoff');
  const sender = new BroadcastChannel('momentum-share:t-handoff');
  const got = [];
  const stop = listenForShares(holder, (share) => got.push(share));
  try {
    assert.equal(await sendToHolder(sender, { code: CODE, v: 1 }, { waitMs: 1000 }), true);
    assert.deepEqual(got, [{ code: CODE, v: 1 }]);
  } finally {
    stop();
    holder.close();
    sender.close();
  }
});

test('no holder, another database, or a bad code: no answer, the sender keeps the link', async () => {
  const lonely = new BroadcastChannel('momentum-share:t-nobody');
  const other = new BroadcastChannel('momentum-share:t-other');
  const got = [];
  const stop = listenForShares(other, (share) => got.push(share));
  try {
    assert.equal(await sendToHolder(lonely, { code: CODE, v: 1 }, { waitMs: 60 }), false);
    const same = new BroadcastChannel('momentum-share:t-other');
    assert.equal(await sendToHolder(same, { code: 'bad code!', v: 1 }, { waitMs: 60 }), false, 'a bad code is ignored');
    same.close();
    assert.deepEqual(got, []);
  } finally {
    stop();
    lonely.close();
    other.close();
  }
});

test('app.js: the launch queue before the lock, the hand-off before "Use here", the sent screen without it', () => {
  const boot = APP.slice(APP.indexOf('async function boot()'), APP.indexOf('// ---- 2.3 share links'));
  assert.ok(boot.indexOf('watchLaunches()') > 0 && boot.indexOf('watchLaunches()') < boot.indexOf('acquireLock('));
  assert.ok(boot.indexOf('handOffShare(') < boot.indexOf('renderWindowState(false)'), 'a link goes over first');
  assert.match(boot, /if \(lock === 'granted'\) hearShares\(\);/);
  const sent = APP.slice(APP.indexOf('function renderShareSent()'), APP.indexOf('function renderWindowState('));
  assert.match(sent, /t\('handoff\.sent'\)/);
  assert.doesNotMatch(sent, /window\.use|useHere/, 'never "Use here" after a hand-off');
  assert.match(APP, /queue\.setConsumer\(/);
  // 3.10: Start ride while Momentum is open goes to the ride screen (redirectFor keeps a live activity as it is)
  assert.match(APP, /queue\.setConsumer\(\(params\) => \{\s+if \(launchRide\(params\?\.targetURL\)\) \{[^}]+go\('#\/ride\?go=1'\);/);
  assert.match(APP, /shareChannel\?\.close\(\);\s+\/\/ 2\.3\.3/, 'a window that loses the lock stops listening');
  assert.equal(EN['handoff.sent'], 'Sent to Momentum — switch to the app.');
  for (const S of [FR, DE]) assert.ok(S['handoff.sent'] && S['handoff.body']);
});

test('launchRide: the Start ride shortcut, and nothing else', () => {
  assert.equal(launchRide('https://didierduval.github.io/momentum-bike/#/ride?go=1'), true);
  assert.equal(launchRide('http://localhost:5173/?sw=1#/ride?go=1'), true);
  for (const url of ['https://didierduval.github.io/momentum-bike/#/ride', 'https://x.test/#/ride?go=2',
    'https://x.test/#/add?z=abcdefgh&v=1', 'https://x.test/', 'not a url', '', null, undefined, 42]) {
    assert.equal(launchRide(url), false, String(url));
  }
});
