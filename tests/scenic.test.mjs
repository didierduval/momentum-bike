// 1.5 scenic video rides (UX_SPEC §5.1.5, §5.2.11, §7.34, ARCHITECTURE §10 D30): the pasted YouTube link, the recent
// videos and settings.scenic, the video speed in both units, the playback rate (snapped to the player's rates, at most
// one change per 2 s, no flapping at a midpoint), the play / pause decision, the controller's commands and status
// line, the Video page's tiles and messages, the YouTube API loader and player wrapper (with fakes), the copy (every
// video.* string in UX §9.19, word for word) and the wiring (hooks, precache, docs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SCENIC_RULES, YT_STATE, RateGovernor, ScenicController, errorKind, fmtRate, hudMetrics, messageFor, parseVideoLink,
  pedalling, rateFor, refRange, refShown, refStored, shouldPlay, snapRate, statusOf, videoListing, videoVolume,
  videoWanted, withTitle, withVideo, withoutVideo,
} from '../js/ride/scenic.js';
import {
  DEFAULT_SETTINGS, SCENIC_LIMITS, isVideoId, mergeSettings, patchSettings, validateScenic,
} from '../js/core/settings.js';
import {
  API_TIMEOUT_MS, PLAYER_TIMEOUT_MS, YT_API_URL, YT_HOST, createPlayer, loadYouTubeApi, playerOptions,
} from '../js/ui/scenic-player.js';
import { openVideoSheet } from '../js/ui/scenic.js';
import { STRINGS, t } from '../js/ui/strings.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const UX = read('docs/UX_SPEC.md');
const ID = 'M7lc1UVf-VE';
const ID2 = 'a1B2c3D4e5_';
const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

// ---- the pasted link (UX §7.34) ------------------------------------------------------------------------------------

test('parseVideoLink: every YouTube link form gives the 11-character id', () => {
  const links = [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=95s&list=PL1234567890`,
    `http://www.youtube.com/watch?feature=share&v=${ID}`,
    `www.youtube.com/watch?v=${ID}`,
    `youtube.com/watch?v=${ID}#t=30`,
    `https://m.youtube.com/watch?v=${ID}&feature=youtu.be`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=AbCdEfGh12345678&t=12`,
    `youtu.be/${ID}/`,
    `https://www.youtube.com/shorts/${ID}?feature=share`,
    `https://youtube.com/shorts/${ID}`,
    `https://www.youtube.com/embed/${ID}?start=10`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `https://www.youtube.com/live/${ID}?si=xyz`,
    `https://www.youtube.com/v/${ID}`,
    `HTTPS://WWW.YOUTUBE.COM/watch?v=${ID}`,
    `  https://youtu.be/${ID}  `,
    `Look at this ride: https://youtu.be/${ID}?si=abc great views`,
  ];
  for (const link of links) assert.deepEqual(parseVideoLink(link), { id: ID }, link);
  assert.deepEqual(parseVideoLink(`https://youtu.be/${ID2}`), { id: ID2 }, 'ids keep their case, - and _');
});

test('parseVideoLink: empty, not YouTube, or not one video — each its own message', () => {
  for (const v of ['', '   ', null, undefined, 42, {}]) assert.deepEqual(parseVideoLink(v), { error: 'empty' }, String(v));
  for (const v of ['hello', ID, 'https://vimeo.com/123456789', 'https://www.youtube.com.evil.example/watch?v=' + ID,
    'ftp://youtube.com/watch?v=' + ID, 'javascript:alert(1)', 'https://notyoutube.com/watch?v=' + ID,
    'https://youtu.be.example.org/' + ID, 'http://[::1', 'youtube']) {
    assert.deepEqual(parseVideoLink(v), { error: 'notYoutube' }, v);
  }
  for (const v of ['https://www.youtube.com/', 'https://www.youtube.com/@cyclingchannel',
    'https://www.youtube.com/playlist?list=PLabc', 'https://www.youtube.com/results?search_query=alps',
    'https://www.youtube.com/watch?v=tooShort', `https://www.youtube.com/watch?v=${ID}x`, 'https://youtu.be/',
    'https://www.youtube.com/channel/UC1234567890', `https://www.youtube.com/watch?v=${ID.slice(0, 10)}!`]) {
    assert.deepEqual(parseVideoLink(v), { error: 'noVideo' }, v);
  }
});

test('parseVideoLink: a link copied out of a sentence (brackets, quotes, a full stop) still gives its id', () => {
  for (const link of [`(https://youtu.be/${ID})`, `https://youtu.be/${ID}.`, `"https://www.youtube.com/watch?v=${ID}",`,
    `<https://youtu.be/${ID}>`, `Try this one (youtu.be/${ID}).`, `‘https://youtu.be/${ID}?si=Ab12’`,
    `https://www.youtube.com/watch?v=${ID}&t=42s!`, `Have you seen https://youtu.be/${ID}?`,
    `https://youtu.be/${ID}…`]) {
    assert.deepEqual(parseVideoLink(link), { id: ID }, link);
  }
  // a playlist's embed link has an id-shaped 'videoseries': not one video
  assert.deepEqual(parseVideoLink('https://www.youtube.com/embed/videoseries?list=PLabc123'), { error: 'noVideo' });
  assert.deepEqual(parseVideoLink('(https://vimeo.com/123456)'), { error: 'notYoutube' });
});

test('isVideoId: exactly 11 of A–Z a–z 0–9 - _', () => {
  for (const v of [ID, ID2, '___________', '-----------', 'abcdefghijk']) assert.equal(isVideoId(v), true, v);
  for (const v of ['', 'abcdefghij', 'abcdefghijkl', 'abc defghij', 'abcdefghij!', 'äbcdefghijk', null, 12345678901,
    ['abcdefghijk']]) assert.equal(isVideoId(v), false, String(v));
});

// ---- settings.scenic (CONTRACT_CHANGES §1.1–1.2) ---------------------------------------------------------------

test('settings.scenic: defaults, and the limits', () => {
  assert.deepEqual(DEFAULT_SETTINGS.scenic, { videoId: null, recent: [], refKmh: 25 });
  assert.deepEqual(mergeSettings({}).scenic, { videoId: null, recent: [], refKmh: 25 });
  assert.deepEqual(SCENIC_LIMITS, { refKmh: { min: 15, max: 35 }, recent: 5, titleLength: 100 });
  assert.equal(Object.isFrozen(DEFAULT_SETTINGS.scenic.recent), true);
  const s = mergeSettings({});
  s.scenic.recent.push({ id: ID, title: null });
  assert.deepEqual(DEFAULT_SETTINGS.scenic.recent, [], 'a merged copy is never the frozen default');
});

test('settings.scenic: validation drops what is not a video, keeps five, cleans titles, clamps the speed', () => {
  const ids = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd', 'eeeeeeeeeee', 'fffffffffff'];
  const v = validateScenic({
    videoId: 'not an id', refKmh: 99, extra: true,
    recent: [{ id: ids[0], title: '  Alpine pass  ', note: 'x' }, { id: ids[0], title: 'again' }, { id: 'bad' },
      'aaaaaaaaaaa', null, { id: ids[1], title: '' }, { id: ids[2], title: 42 }, { id: ids[3] },
      { id: ids[4], title: 'x'.repeat(130) }, { id: ids[5], title: 'sixth' }],
  });
  assert.deepEqual(v, {
    videoId: null, refKmh: 35,
    recent: [{ id: ids[0], title: 'Alpine pass' }, { id: ids[1], title: null }, { id: ids[2], title: null },
      { id: ids[3], title: null }, { id: ids[4], title: 'x'.repeat(100) }],
  });
  assert.equal(validateScenic({ refKmh: 3 }).refKmh, 15);
  assert.equal(validateScenic({ refKmh: '25' }).refKmh, 25, 'not a number → the default');
  assert.equal(validateScenic({ refKmh: 25.749504 }).refKmh, 25.75, 'to the metre per hour');
  assert.equal(validateScenic({ refKmh: Number.NaN }).refKmh, 25);
  assert.deepEqual(validateScenic({ recent: 'aaaaaaaaaaa' }).recent, []);
  assert.deepEqual(validateScenic(null), { videoId: null, recent: [], refKmh: 25 });
  assert.deepEqual(validateScenic({ get recent() { throw new Error('boom'); } }), { videoId: null, recent: [], refKmh: 25 });
  assert.equal(validateScenic({ videoId: ID }).videoId, ID);
  // emoji titles are cut by code point, never in half
  assert.equal(validateScenic({ recent: [{ id: ID, title: '🚴'.repeat(120) }] }).recent[0].title, '🚴'.repeat(100));
});

test('settings.scenic: patches replace the recent list whole, keep the rest; backups round-trip', () => {
  const s0 = mergeSettings({ scenic: { videoId: ID, recent: [{ id: ID, title: 'Coast road' }, { id: ID2, title: null }] } });
  const s1 = patchSettings(s0, { scenic: { recent: [{ id: ID2, title: 'Lakes' }] } });
  assert.deepEqual(s1.scenic, { videoId: ID, recent: [{ id: ID2, title: 'Lakes' }], refKmh: 25 });
  const s2 = patchSettings(s1, { scenic: { refKmh: 30 } });
  assert.deepEqual(s2.scenic.recent, [{ id: ID2, title: 'Lakes' }]);
  assert.equal(s2.scenic.refKmh, 30);
  assert.deepEqual(patchSettings(s2, { scenic: { videoId: null } }).scenic.videoId, null);
  assert.deepEqual(mergeSettings(JSON.parse(JSON.stringify(s2))), s2);
});

// ---- the recent list ------------------------------------------------------------------------------------------

test('withVideo / withoutVideo / withTitle / videoListing', () => {
  const list = [{ id: 'aaaaaaaaaaa', title: 'A' }, { id: 'bbbbbbbbbbb', title: 'B' }, { id: ID, title: 'Mine' }];
  assert.deepEqual(withVideo(list, { id: ID }), [{ id: ID, title: 'Mine' }, list[0], list[1]], 'moves up, keeps its title');
  assert.deepEqual(withVideo(list, { id: ID2 })[0], { id: ID2, title: null });
  const five = ['a', 'b', 'c', 'd', 'e'].map((c) => ({ id: c.repeat(11), title: null }));
  assert.equal(withVideo(five, { id: ID }).length, 5);
  assert.equal(withVideo(five, { id: ID })[4].id, 'd'.repeat(11), 'the oldest drops off');
  assert.deepEqual(withVideo(null, { id: ID }), [{ id: ID, title: null }]);
  assert.deepEqual(withVideo(list, { id: 'bad' }), list);
  assert.deepEqual(withoutVideo(list, 'aaaaaaaaaaa').map((e) => e.id), ['bbbbbbbbbbb', ID]);
  assert.deepEqual(withoutVideo(null, ID), []);
  assert.deepEqual(withTitle(list, ID, '  Coast road  ')[2], { id: ID, title: 'Coast road' });
  assert.equal(withTitle(list, ID, 'Mine'), null, 'same title: nothing to save');
  assert.equal(withTitle(list, ID2, 'Other'), null, 'not in the list');
  assert.equal(withTitle(list, ID, '   '), null);
  assert.equal(withTitle(list, ID, 'x'.repeat(150))[2].title.length, 100);
  assert.deepEqual(videoListing({ videoId: 'bbbbbbbbbbb', recent: list }).map((e) => [e.id, e.current]),
    [['bbbbbbbbbbb', true], ['aaaaaaaaaaa', false], [ID, false]], 'the chosen video first');
  assert.deepEqual(videoListing({ videoId: ID2, recent: [] }), [{ id: ID2, title: null, current: true }]);
  assert.deepEqual(videoListing({ videoId: null, recent: list }).map((e) => e.current), [false, false, false]);
  assert.deepEqual(videoListing(null), []);
  assert.equal(videoWanted({ scenic: { videoId: ID } }), true);
  assert.equal(videoWanted({ scenic: { videoId: null } }), false);
  assert.equal(videoWanted(null), false);
});

// ---- the video speed --------------------------------------------------------------------------------------------

test('video speed: whole km/h 15–35 or whole mph 10–21, stored in km/h', () => {
  assert.deepEqual(refRange('metric'), { min: 15, max: 35, step: 1, unit: 'km/h' });
  assert.deepEqual(refRange('imperial'), { min: 10, max: 21, step: 1, unit: 'mph' });
  assert.equal(refShown(25, 'metric'), 25);
  assert.equal(refShown(25.4, 'metric'), 25);
  assert.equal(refShown(25, 'imperial'), 16, '25 km/h = 15.5 mph');
  assert.equal(refShown(null, 'metric'), 25);
  assert.equal(refShown(35, 'imperial'), 21);
  assert.equal(refStored(16, 'imperial'), 25.75);
  assert.equal(refStored(10, 'imperial'), 16.093);
  assert.equal(refStored(21, 'imperial'), 33.796);
  assert.equal(refStored(9, 'imperial'), 16.093, 'below the range → its end');
  assert.equal(refStored(40, 'metric'), 35);
  assert.equal(refStored(14, 'metric'), 15);
  for (let mph = 10; mph <= 21; mph += 1) {
    const kmh = refStored(mph, 'imperial');
    assert.ok(kmh >= 15 && kmh <= 35, `${mph} mph → ${kmh} km/h`);
    assert.equal(refShown(kmh, 'imperial'), mph, 'a stored mph step shows as itself again');
  }
});

// ---- the playback rate ------------------------------------------------------------------------------------------

test('rateFor and snapRate: nearest rate the player offers, ends held, ties take the lower', () => {
  assert.equal(rateFor(25, 25), 1);
  assert.equal(rateFor(12.5, 25), 0.5);
  assert.equal(rateFor(-3, 25), 0);
  assert.equal(rateFor(null, 25), null);
  assert.equal(rateFor(20, 0), null);
  assert.equal(snapRate(0.93, RATES), 1);
  assert.equal(snapRate(1.24, RATES), 1.25);
  assert.equal(snapRate(0.62, RATES), 0.5);
  assert.equal(snapRate(0.875, RATES), 0.75, 'an exact midpoint takes the lower rate');
  assert.equal(snapRate(0.05, RATES), 0.25, 'slowest');
  assert.equal(snapRate(3.4, RATES), 2, 'fastest');
  assert.equal(snapRate(null, RATES), 1, 'no speed: normal speed');
  assert.equal(snapRate(1.3, [1]), 1, 'a live stream: one rate');
  assert.equal(snapRate(1.3, []), 1);
  assert.equal(snapRate(1.3, null), 1);
  assert.equal(snapRate(1.3, [2, 0.5, 'x', -1, 1]), 1, 'unsorted, junk ignored');
  assert.equal(snapRate(0.3, [0.5, 1, 1.5]), 0.5);
  assert.equal(snapRate(1.2, [0.25, 0.5, 1, 1.05, 1.1, 1.15, 1.2, 2]), 1.2, 'finer rates are used as offered');
});

test('snapRate hysteresis: a speed hovering at a midpoint never flaps', () => {
  // 0.88 is just past the 0.875 midpoint between 0.75 and 1: from 0.75 it stays 0.75, from 1 it stays 1
  assert.equal(snapRate(0.88, RATES, 0.75), 0.75);
  assert.equal(snapRate(0.87, RATES, 1), 1);
  assert.equal(snapRate(0.92, RATES, 0.75), 1, 'clearly past: it changes');
  assert.equal(snapRate(0.83, RATES, 1), 0.75);
  assert.equal(snapRate(0.88, RATES, 0.8), 1, 'a current rate the player does not offer is no anchor');
  assert.equal(SCENIC_RULES.rateSlack, 0.03);
});

test('fmtRate: two decimals at most, no trailing zeros', () => {
  assert.equal(fmtRate(1.25), '1.25');
  assert.equal(fmtRate(0.5), '0.5');
  assert.equal(fmtRate(2), '2');
  assert.equal(fmtRate(0.75), '0.75');
  assert.equal(fmtRate(null), '1');
});

test('RateGovernor: at most one change per 2 s, the target sent again when the player has another rate', () => {
  const g = new RateGovernor();
  assert.equal(g.next(0, 0.93, RATES, 1), 1, 'the first rate at once');
  assert.equal(g.next(500, 1.24, RATES, 1), null, 'too soon');
  assert.equal(g.next(1999, 1.24, RATES, 1), null);
  assert.equal(g.next(2000, 1.24, RATES, 1), 1.25);
  assert.equal(g.next(4500, 1.24, RATES, 1.25), null, 'the player follows: nothing to send');
  assert.equal(g.next(5000, 1.24, RATES, 1), 1.25, 'an ad (or the player) changed it: set again');
  assert.equal(g.next(6000, 0.4, RATES, 1.25), null);
  assert.equal(g.next(7000, 0.4, RATES, 1.25), 0.5);
  g.reset();
  assert.equal(g.next(7100, 1, RATES, 0.5), 1, 'a new video: at once');
  assert.equal(SCENIC_RULES.rateEveryMs, 2000);
});

// ---- play or pause --------------------------------------------------------------------------------------------

test('pedalling: 10 rpm on, under 5 rpm off, the last answer in between; power without cadence', () => {
  assert.equal(pedalling({ cadence: 90 }), true);
  assert.equal(pedalling({ cadence: 10 }), true);
  assert.equal(pedalling({ cadence: 7 }, true), true);
  assert.equal(pedalling({ cadence: 7 }, false), false);
  assert.equal(pedalling({ cadence: 4.9 }, true), false);
  assert.equal(pedalling({ cadence: 0, power: 150 }), false, 'cadence decides when the bike has it');
  assert.equal(pedalling({ cadence: null, power: 60 }), true);
  assert.equal(pedalling({ power: 8 }, true), true);
  assert.equal(pedalling({ power: 5 }, true), false);
  assert.equal(pedalling({}), false);
});

test('shouldPlay: riding and pedalling; an automatic pause ends with pedalling; never paused by a tap or hidden', () => {
  assert.equal(shouldPlay({ state: 'riding', pedalling: true }), true);
  assert.equal(shouldPlay({ state: 'riding', pedalling: false }), false);
  assert.equal(shouldPlay({ state: 'paused', pauseReason: 'auto', pedalling: true }), true);
  assert.equal(shouldPlay({ state: 'paused', pauseReason: 'disconnect', pedalling: true }), true);
  assert.equal(shouldPlay({ state: 'paused', pauseReason: 'manual', pedalling: true }), false);
  assert.equal(shouldPlay({ state: 'paused', pauseReason: 'auto', pedalling: false }), false);
  assert.equal(shouldPlay({ state: 'riding', pedalling: true, hidden: true }), false);
  assert.equal(shouldPlay({ state: 'finished', pedalling: true }), false);
  assert.equal(shouldPlay({ state: 'idle', pedalling: true }), false);
});

test('videoVolume: muted left alone; 30 % while a voice cue speaks, else 100 %', () => {
  assert.equal(videoVolume({ muted: true, speaking: true }), null);
  assert.equal(videoVolume({ muted: false, speaking: false }), 100);
  assert.equal(videoVolume({ muted: false, speaking: true }), 30);
});

test('statusOf: loading, the end, paused by a tap, pedal to play, playing (normal / 1.25×), one speed only', () => {
  const base = { ready: true, state: 'riding', play: true };
  assert.equal(statusOf({ ...base, error: 'blocked' }), null);
  assert.deepEqual(statusOf({ ...base, ready: false }), { key: 'video.loading', params: {} });
  assert.deepEqual(statusOf({ ...base, ended: true }), { key: 'video.ended', params: {} });
  assert.deepEqual(statusOf({ ...base, state: 'paused', pauseReason: 'manual', play: false }), { key: 'video.paused', params: {} });
  assert.deepEqual(statusOf({ ...base, play: false }), { key: 'video.pedal', params: {} });
  assert.deepEqual(statusOf({ ...base, rate: 1 }), { key: 'video.playing', params: {} });
  assert.deepEqual(statusOf({ ...base, rate: null }), { key: 'video.playing', params: {} });
  assert.deepEqual(statusOf({ ...base, rate: 1.25 }), { key: 'video.playingRate', params: { rate: '1.25' } });
  assert.deepEqual(statusOf({ ...base, rate: 1.25, single: true }), { key: 'video.single', params: {} });
  assert.deepEqual(statusOf({ ...base, small: true, error: 'blocked' }), { key: 'video.small', params: {} },
    'no room for the player comes first (the screen with its message is hidden)');
  assert.equal(t('video.playingRate', { rate: '1.25' }), 'Playing at 1.25×');
});

// ---- the controller ---------------------------------------------------------------------------------------------

const yt = (over = {}) => ({ ready: true, state: YT_STATE.cued, rate: 1, rates: RATES, error: null, ended: false, ...over });

test('controller: pedal → play at the speed\'s rate; faster → 1.25 within 2 s; stop → pause at once', () => {
  const c = new ScenicController();
  const ride = (now, cadence, speedKmh, player) => c.step({ now, state: 'riding', cadence, power: 2 * cadence, speedKmh,
    refKmh: 25, player });
  let out = ride(0, 90, 23.2, yt());
  assert.equal(out.command, 'play');
  assert.equal(out.rate, 1, '23.2 / 25 = 0.93 → 1');
  assert.deepEqual(out.status, { key: 'video.playing', params: {} });
  out = ride(250, 90, 23.2, yt({ state: YT_STATE.buffering }));
  assert.equal(out.command, null, 'buffering counts as playing');
  out = ride(500, 90, 23.2, yt({ state: YT_STATE.playing }));
  assert.equal(out.command, null);
  // 120 rpm (31 km/h): the 3-s mean climbs, the rate changes once the mean is clearly nearer 1.25, never before 2 s
  const sent = [];
  for (let now = 750; now <= 6000; now += 250) {
    out = ride(now, 120, 31, yt({ state: YT_STATE.playing, rate: sent.at(-1)?.rate ?? 1 }));
    if (out.rate !== null) sent.push({ now, rate: out.rate });
  }
  assert.equal(sent.length, 1, JSON.stringify(sent));
  assert.equal(sent[0].rate, 1.25);
  assert.ok(sent[0].now >= 2000, 'not within 2 s of the last change');
  assert.deepEqual(out.status, { key: 'video.playingRate', params: { rate: '1.25' } });
  // stop pedalling: pause at once (not after the 3-s auto-pause), then nothing more while the player is paused
  out = ride(6250, 0, 0, yt({ state: YT_STATE.playing, rate: 1.25 }));
  assert.equal(out.command, 'pause');
  assert.deepEqual(out.status, { key: 'video.pedal', params: {} });
  out = ride(6500, 0, 0, yt({ state: YT_STATE.paused, rate: 1.25 }));
  assert.equal(out.command, null);
  assert.equal(out.rate, null, 'no rate changes while paused');
});

test('controller: the ride paused by a tap keeps the video paused; an automatic pause plays it again on pedalling', () => {
  const c = new ScenicController();
  const step = (now, state, pauseReason, cadence, player) => c.step({ now, state, pauseReason, cadence, speedKmh: cadence * 0.258,
    refKmh: 25, player });
  assert.equal(step(0, 'riding', null, 90, yt()).command, 'play');
  let out = step(1000, 'paused', 'manual', 90, yt({ state: YT_STATE.playing }));
  assert.equal(out.command, 'pause');
  assert.deepEqual(out.status, { key: 'video.paused', params: {} });
  out = step(1250, 'paused', 'auto', 0, yt({ state: YT_STATE.paused }));
  assert.equal(out.command, null);
  out = step(1500, 'paused', 'auto', 85, yt({ state: YT_STATE.paused }));
  assert.equal(out.command, 'play', 'pedalling ends the automatic pause: the video starts at once');
});

test('controller: a play the player does not follow is sent again after 2 s, not at every render', () => {
  const c = new ScenicController();
  const step = (now) => c.step({ now, state: 'riding', cadence: 90, speedKmh: 23, refKmh: 25,
    player: yt({ state: YT_STATE.paused }) });
  const plays = [0, 250, 500, 1000, 1750, 2000, 2250, 4000].filter((now) => step(now).command === 'play');
  assert.deepEqual(plays, [0, 2000, 4000]);
});

test('controller: hidden page, errors, the end and loading send nothing', () => {
  const c = new ScenicController();
  const step = (over, player) => c.step({ now: 0, state: 'riding', cadence: 90, speedKmh: 23, refKmh: 25, ...over, player });
  let out = step({ hidden: true }, yt({ state: YT_STATE.playing }));
  assert.equal(out.command, 'pause', 'a hidden page pauses');
  c.reset();
  out = step({}, yt({ error: 'blocked' }));
  assert.deepEqual([out.command, out.rate, out.status], [null, null, null]);
  out = step({}, yt({ ended: true, state: YT_STATE.ended }));
  assert.deepEqual([out.command, out.status.key], [null, 'video.ended']);
  out = step({}, { ready: false });
  assert.deepEqual([out.command, out.status.key], [null, 'video.loading']);
  out = step({}, undefined);
  assert.equal(out.status.key, 'video.loading');
});

test('controller: a window with no room for the player pauses it and says so', () => {
  const c = new ScenicController();
  const out = c.step({ now: 0, state: 'riding', cadence: 90, speedKmh: 23, refKmh: 25, small: true,
    player: yt({ state: YT_STATE.playing }) });
  assert.equal(out.command, 'pause');
  assert.deepEqual(out.status, { key: 'video.small', params: {} });
});

test('controller: a new stretch of pedalling takes its own speed, not the stop before it', () => {
  const c = new ScenicController();
  const step = (now, cadence) => c.step({ now, state: 'riding', cadence, speedKmh: cadence * 0.2579, refKmh: 25,
    player: yt({ state: cadence >= 10 ? YT_STATE.playing : YT_STATE.paused }) });
  assert.equal(step(0, 90).rate, 1);
  step(1000, 0);
  step(2000, 0);
  step(2500, 0);
  assert.equal(step(3000, 120).rate, 1.25, 'restarting at 120 rpm: 1.25 at once (no 0 km/h in the mean)');
});

test('controller: no speed plays at normal speed; a single-rate video says so', () => {
  const c = new ScenicController();
  let out = c.step({ now: 0, state: 'riding', cadence: 90, speedKmh: null, refKmh: 25, player: yt() });
  assert.equal(out.rate, 1);
  out = c.step({ now: 300, state: 'riding', cadence: 90, speedKmh: null, refKmh: 25, player: yt({ rates: [1] }) });
  assert.deepEqual(out.status, { key: 'video.single', params: {} });
});

test('controller: sound off by default; on, the video ducks to 30 % while a voice cue speaks', () => {
  const c = new ScenicController();
  const step = (now, muted, speaking) => c.step({ now, state: 'riding', cadence: 90, speedKmh: 23, refKmh: 25, muted,
    speaking, player: yt({ state: YT_STATE.playing }) }).volume;
  assert.equal(step(0, undefined, false), null, 'muted unless the rider turns the sound on');
  assert.equal(step(250, true, true), null);
  assert.equal(step(500, false, false), 100);
  assert.equal(step(750, false, false), null, 'sent once');
  assert.equal(step(1000, false, true), 30);
  assert.equal(step(1250, false, true), null);
  assert.equal(step(1500, false, false), 100);
  assert.equal(step(1750, true, false), null);
  assert.equal(step(2000, false, false), 100, 'after muting and unmuting: set again');
});

// ---- the page --------------------------------------------------------------------------------------------------------

test('hudMetrics: the Main slots in order, no knob level, no repeats, four at most', () => {
  const teb6 = { hero: 'power', b1: 'cadence', b2: 'level', s1: 'heartRate', s2: 'distance', s3: 'kcal' };
  assert.deepEqual(hudMetrics(teb6), ['power', 'cadence', 'heartRate', 'distance']);
  assert.deepEqual(hudMetrics({ hero: 'heartRate', b1: 'distance', b2: 'time', s1: 'speed', s2: 'cadence', s3: 'kcal' }),
    ['heartRate', 'distance', 'time', 'speed']);
  assert.deepEqual(hudMetrics({ hero: 'cadence', b1: 'level', b2: null, s1: 'cadence', s2: 'heartRate' }),
    ['cadence', 'heartRate']);
  assert.deepEqual(hudMetrics(null), []);
  assert.deepEqual(hudMetrics(teb6, 2), ['power', 'cadence']);
});

test('errorKind and messageFor: what each failure tells the rider, and what they can do', () => {
  assert.equal(errorKind(101), 'blocked');
  assert.equal(errorKind(150), 'blocked');
  assert.equal(errorKind(100), 'missing');
  assert.equal(errorKind(2), 'missing');
  assert.equal(errorKind(5), 'broken');
  assert.equal(errorKind(153), 'broken');
  assert.equal(errorKind(undefined), 'broken');
  assert.equal(errorKind('offline'), 'offline');
  assert.equal(errorKind('failed'), 'failed');
  assert.deepEqual(messageFor('offline').actions, [], 'it loads by itself once online');
  assert.deepEqual(messageFor('failed').actions, ['retry']);
  assert.deepEqual(messageFor('blocked').actions, ['choose']);
  assert.deepEqual(messageFor('missing').actions, ['choose']);
  assert.deepEqual(messageFor('broken').actions, ['retry', 'choose']);
  assert.deepEqual(messageFor('ended'), { title: 'video.ended', body: null, actions: ['again', 'choose'] });
  for (const kind of ['offline', 'failed', 'blocked', 'missing', 'broken']) {
    const m = messageFor(kind);
    assert.equal(typeof STRINGS[m.title], 'string', m.title);
    assert.match(STRINGS[m.body], /Your ride goes on/, `${kind}: every problem message says the ride is safe (§0.1)`);
    assert.doesNotMatch(STRINGS[m.title] + STRINGS[m.body], /!/, 'no "!" in errors');
  }
});

// ---- the YouTube API loader and player (scenic-player.js, with fakes) --------------------------------------------

function fakeDom() {
  const appended = [];
  const doc = {
    head: { appendChild: (el) => { appended.push(el); el.parent = doc.head; } },
    createElement: (tag) => ({ tag, remove() { this.removed = true; } }),
  };
  return { doc, appended };
}

test('loader: YT already there → at once; offline → rejected "offline" without touching the page', async () => {
  const YT = { Player: class {} };
  assert.equal(await loadYouTubeApi({ win: { YT } }), YT);
  const { doc, appended } = fakeDom();
  await assert.rejects(loadYouTubeApi({ win: { navigator: { onLine: false } }, doc }), (e) => e.code === 'offline');
  assert.equal(appended.length, 0);
});

test('loader: a script error rejects "failed" (or "offline" when the phone went offline) and a later call retries', async () => {
  const { doc, appended } = fakeDom();
  const win = { navigator: { onLine: true } };
  const p = loadYouTubeApi({ win, doc });
  assert.equal(appended.length, 1);
  assert.equal(appended[0].src, YT_API_URL);
  assert.equal(appended[0].id, 'yt-iframe-api', 'an id: the boot watchdog ignores it');
  assert.equal(appended[0].async, true);
  assert.equal(loadYouTubeApi({ win, doc }), p, 'one load at a time');
  appended[0].onerror();
  await assert.rejects(p, (e) => e.code === 'failed');
  assert.equal(appended[0].removed, true);
  const p2 = loadYouTubeApi({ win, doc });
  assert.equal(appended.length, 2, 'tried again');
  win.navigator.onLine = false;
  appended[1].onerror();
  await assert.rejects(p2, (e) => e.code === 'offline');
});

test('loader: nothing for the timeout → "failed"', async () => {
  const { doc } = fakeDom();
  await assert.rejects(loadYouTubeApi({ win: { navigator: { onLine: true } }, doc, timeoutMs: 20 }),
    (e) => e.code === 'failed');
  assert.equal(API_TIMEOUT_MS, 15000);
});

test('loader: resolves when the API says it is ready, and still calls a callback that was there before', async () => {
  const { doc, appended } = fakeDom();
  let theirs = 0;
  const win = { navigator: { onLine: true }, onYouTubeIframeAPIReady: () => { theirs += 1; } };
  const p = loadYouTubeApi({ win, doc });
  assert.equal(appended.length, 1);
  win.YT = { Player: class {} };
  win.onYouTubeIframeAPIReady();
  assert.equal(await p, win.YT);
  assert.equal(theirs, 1);
});

class FakePlayer {
  constructor(host, opts) {
    FakePlayer.last = this;
    this.host = host;
    this.opts = opts;
    this.calls = [];
    this.st = YT_STATE.unstarted;
  }

  playVideo() { this.calls.push('play'); this.st = YT_STATE.playing; }
  pauseVideo() { this.calls.push('pause'); this.st = YT_STATE.paused; }
  setPlaybackRate(r) { this.calls.push(`rate ${r}`); }
  setVolume(v) { this.calls.push(`volume ${v}`); }
  mute() { this.calls.push('mute'); }
  unMute() { this.calls.push('unmute'); }
  cueVideoById(o) { this.calls.push(`cue ${o.videoId} ${o.startSeconds}`); }
  seekTo(s) { this.calls.push(`seek ${s}`); }
  getPlayerState() { return this.st; }
  getPlaybackRate() { return 1; }
  getAvailablePlaybackRates() { return RATES; }
  getCurrentTime() { return 12.5; }
  getVideoData() { return { title: 'Lakeside loop', video_id: ID }; }
  destroy() { this.calls.push('destroy'); }
}

test('player: privacy-enhanced host, no YouTube controls, muted, inline; calls wait for onReady', () => {
  const opts = playerOptions({ videoId: ID, start: 42.7, muted: true, origin: 'https://example.github.io' });
  assert.equal(opts.host, YT_HOST);
  assert.equal(YT_HOST, 'https://www.youtube-nocookie.com');
  assert.equal(YT_API_URL, 'https://www.youtube.com/iframe_api');
  assert.deepEqual(opts.playerVars, { autoplay: 0, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, playsinline: 1,
    rel: 0, mute: 1, start: 42, origin: 'https://example.github.io' });
  assert.equal(playerOptions({ videoId: ID, start: 0.4, muted: false, origin: 'file://x' }).playerVars.start, undefined);
  assert.equal(playerOptions({ videoId: ID, muted: false }).playerVars.mute, 0);
  assert.equal(playerOptions({ videoId: ID, origin: 'null' }).playerVars.origin, undefined);

  const events = [];
  const host = { id: 'yt-1' };
  const p = createPlayer(host, { YT: { Player: FakePlayer }, videoId: ID, start: 30, muted: true,
    onReady: () => events.push('ready'), onState: (s) => events.push(`state ${s}`), onError: (c) => events.push(`error ${c}`) });
  const fake = FakePlayer.last;
  assert.equal(fake.host, host);
  assert.equal(fake.opts.videoId, ID);
  assert.equal(fake.opts.playerVars.start, 30);
  p.play();
  assert.equal(p.state(), null, 'nothing before onReady');
  assert.deepEqual(fake.calls, []);
  fake.opts.events.onReady();
  assert.deepEqual(events, ['ready']);
  assert.deepEqual(fake.calls, ['mute'], 'muted at once');
  assert.equal(p.ready, true);
  p.play();
  p.setRate(1.25);
  p.setVolume(30);
  p.unmute();
  p.cue(ID2, 7.9);
  p.seek(0);
  assert.equal(p.state(), YT_STATE.playing);
  assert.deepEqual(p.rates(), RATES);
  assert.equal(p.time(), 12.5);
  assert.equal(p.title(), 'Lakeside loop');
  fake.opts.events.onStateChange({ data: YT_STATE.ended });
  fake.opts.events.onError({ data: 150 });
  assert.deepEqual(events, ['ready', `state ${YT_STATE.ended}`, 'error 150']);
  p.destroy();
  p.play();
  assert.equal(p.ready, false);
  assert.deepEqual(fake.calls, ['mute', 'play', 'rate 1.25', 'volume 30', 'unmute', `cue ${ID2} 7`, 'seek 0', 'destroy']);
  fake.opts.events.onStateChange({ data: 1 });
  assert.equal(events.length, 3, 'nothing after destroy');
});

test('player: a throwing call or a missing method never throws out of the wrapper', () => {
  class Grumpy extends FakePlayer {
    playVideo() { throw new Error('nope'); }
  }
  Grumpy.prototype.getVideoData = undefined;   // a player without the unofficial call
  const warn = console.warn;
  console.warn = () => {};
  try {
    const p = createPlayer({}, { YT: { Player: Grumpy }, videoId: ID });
    FakePlayer.last.opts.events.onReady();
    assert.doesNotThrow(() => p.play());
    assert.equal(p.title(), null);
  } finally {
    console.warn = warn;
  }
});

test('player: title(id) is only the asked video\'s (after a cue the player still describes the one before)', () => {
  const p = createPlayer({}, { YT: { Player: FakePlayer }, videoId: ID });
  const fake = FakePlayer.last;
  fake.opts.events.onReady();
  assert.equal(p.title(ID), 'Lakeside loop');
  assert.equal(p.title(), 'Lakeside loop', 'no id: whatever it plays');
  p.cue(ID2);
  assert.equal(p.title(ID2), null, 'still the previous video\'s data: no title for the new one yet');
  fake.getVideoData = () => ({ title: 'Forest track', video_id: ID2 });
  assert.equal(p.title(ID2), 'Forest track');
  fake.getVideoData = () => ({ title: 'No id given' });
  assert.equal(p.title(ID2), 'No id given', 'a player without video_id is trusted');
  assert.equal(PLAYER_TIMEOUT_MS, 30000, 'a player that never gets ready is a problem after 30 s');
});

// ---- the video sheet on light DOM fakes: close before save, Remove, the link message, the speed --------------------

class FakeNode {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attrs = new Map();
    this.listeners = new Map();
    this.dataset = {};
    this.style = { setProperty() {} };
    this.value = '';
  }

  setAttribute(k, v) { this.attrs.set(k, String(v)); }

  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }

  removeAttribute(k) { this.attrs.delete(k); }

  hasAttribute(k) { return this.attrs.has(k); }

  get hidden() { return this.attrs.has('hidden'); }

  set hidden(v) {
    if (v) this.attrs.set('hidden', '');
    else this.attrs.delete('hidden');
  }

  appendChild(c) {
    this.children.push(c);
    return c;
  }

  replaceChildren(...list) { this.children = list; }

  addEventListener(type, fn) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }

  removeEventListener(type, fn) { this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn)); }

  focus() { FakeNode.focused = this; }

  get textContent() { return this.children.map((c) => c.textContent).join(''); }

  set textContent(v) { this.children = [{ nodeType: 3, textContent: String(v) }]; }

  /** '.class' or '.class[attr="value"]', depth first. */
  querySelector(sel) {
    const m = /^\.([\w-]+)(?:\[([\w-]+)="([^"]*)"\])?$/.exec(sel);
    const hit = (e) => e.nodeType === 1 && (e.getAttribute('class') ?? '').split(' ').includes(m[1])
      && (!m[2] || e.getAttribute(m[2]) === m[3]);
    const walk = (e) => {
      for (const c of e.children ?? []) {
        if (hit(c)) return c;
        const deeper = walk(c);
        if (deeper) return deeper;
      }
      return null;
    };
    return m ? walk(this) : null;
  }
}

const fireOn = (el, type, extra = {}) => {
  for (const fn of el.listeners.get(type) ?? []) fn({ type, target: el, preventDefault() {}, ...extra });
};
const allIn = (el, pred, out = []) => {
  if (el?.nodeType !== 1) return out;
  if (pred(el)) out.push(el);
  for (const c of el.children) allIn(c, pred, out);
  return out;
};
const hasClass = (cls) => (e) => (e.getAttribute('class') ?? '').split(' ').includes(cls);

/** Open the video sheet on fakes; `fn` gets its parts and a log of the saves and closes, in order. */
function withVideoSheet(scenic, fn, more = {}) {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = {
    createElement: (tag) => new FakeNode(tag),
    createElementNS: (ns, tag) => new FakeNode(tag),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
  };
  try {
    const log = [];
    const ctx = {
      settings: mergeSettings({ ...more, scenic }),
      saveSettings(patch) {
        log.push(['save', patch]);
        ctx.settings = patchSettings(ctx.settings, patch);
        return Promise.resolve(ctx.settings);
      },
    };
    let sheet = null;
    openVideoSheet(ctx, {
      openSheet: (content, opts) => {
        let closed = false;
        sheet = { content, opts };
        return (reason = 'close') => {   // like dom.sheet: focus goes back to the opener here, then onClose
          if (closed) return;
          closed = true;
          log.push(['close', reason]);
          opts.onClose?.(reason);
        };
      },
    });
    const [use, off] = sheet.opts.actions;
    return fn({
      ctx, log, sheet, use, off,
      input: allIn(sheet.content, (e) => e.tagName === 'INPUT')[0],
      error: allIn(sheet.content, hasClass('field__error'))[0],
      rows: () => allIn(sheet.content, hasClass('scenic__pick')),
      removes: () => allIn(sheet.content, hasClass('scenic__remove')),
      steppers: allIn(sheet.content, hasClass('num-stepper__btn')),
    });
  } finally {
    if (before) Object.defineProperty(globalThis, 'document', before);
    else delete globalThis.document;
  }
}

// dom.sheet gives focus back to the opener as it closes: closing first, the chip has it when the save rebuilds the card
test('video sheet: a pasted link closes the sheet first, then saves', () => {
  withVideoSheet({}, ({ log, use, input, ctx, sheet }) => {
    assert.equal(sheet.opts.title, 'Scenic video');
    input.value = `Ride along (https://youtu.be/${ID}?si=Ab12).`;
    fireOn(input, 'input');
    assert.equal(use.getAttribute('aria-disabled'), 'false');
    fireOn(use, 'click');
    assert.deepEqual(log, [['close', 'picked'],
      ['save', { scenic: { videoId: ID, recent: [{ id: ID, title: null }] } }]]);
    assert.equal(ctx.settings.scenic.videoId, ID);
  });
});

test('video sheet: a link that is not one YouTube video shows its message and keeps the sheet open', () => {
  withVideoSheet({}, ({ log, use, input, error }) => {
    fireOn(use, 'click');
    assert.deepEqual(log, [], 'an empty field does nothing');
    input.value = 'https://vimeo.com/123456';
    fireOn(input, 'input');
    assert.equal(error.hidden, true, 'never while typing');
    fireOn(input, 'keydown', { key: 'Enter' });
    assert.equal(error.hidden, false);
    assert.equal(error.textContent, "That isn't a YouTube link.");
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    input.value = 'https://www.youtube.com/embed/videoseries?list=PLabc123';
    fireOn(use, 'click');
    assert.equal(error.textContent, "That link doesn't open one video. Copy the link of the video itself.");
    input.value = `https://youtu.be/${ID}`;
    fireOn(input, 'input');
    assert.equal(error.hidden, true, 'a valid link clears it');
    assert.equal(input.getAttribute('aria-invalid'), null);
    assert.deepEqual(log, []);
  });
});

test('video sheet: a recent row and No video close first, then save; Remove saves and keeps the sheet open', () => {
  const recent = [{ id: ID, title: 'Coast road' }, { id: ID2, title: null }];
  withVideoSheet({ videoId: ID, recent }, ({ log, rows }) => {
    assert.deepEqual(rows().map((r) => [r.textContent, r.getAttribute('aria-pressed')]),
      [['Coast road', 'true'], [`YouTube video ${ID2}`, 'false']], 'the chosen video first, checked');
    fireOn(rows()[1], 'click');
    assert.deepEqual(log.map((e) => e[0]), ['close', 'save']);
    assert.deepEqual(log[1][1].scenic,
      { videoId: ID2, recent: [{ id: ID2, title: null }, { id: ID, title: 'Coast road' }] });
  });
  withVideoSheet({ videoId: ID, recent }, ({ log, off }) => {
    assert.equal(off.hidden, false, 'No video is offered while a video is chosen');
    fireOn(off, 'click');
    assert.deepEqual(log, [['close', 'off'], ['save', { scenic: { videoId: null } }]]);
  });
  withVideoSheet({ videoId: ID, recent }, ({ log, rows, removes, off }) => {
    fireOn(removes()[0], 'click');
    assert.deepEqual(log, [['save', { scenic: { recent: [{ id: ID2, title: null }], videoId: null } }]],
      'removing the chosen video switches the video off; the sheet stays open');
    assert.deepEqual(rows().map((r) => r.textContent), [`YouTube video ${ID2}`]);
    assert.equal(off.hidden, true);
    assert.equal(FakeNode.focused, rows()[0], 'focus on the first row');
  });
});

test('video sheet: the video speed steps and saves at once, in mph too', () => {
  withVideoSheet({}, ({ log, steppers }) => {
    fireOn(steppers[1], 'click');
    assert.deepEqual(log, [['save', { scenic: { refKmh: 26 } }]]);
  });
  withVideoSheet({}, ({ log, steppers, sheet }) => {
    const label = allIn(sheet.content, hasClass('num-stepper'))[0].getAttribute('aria-label');
    assert.equal(label, 'Video speed, 16 mph');
    fireOn(steppers[0], 'click');
    assert.deepEqual(log, [['save', { scenic: { refKmh: 24.14 } }]], '15 mph');
  }, { units: 'imperial' });
});

// ---- copy (UX §9.19) and wiring -------------------------------------------------------------------------------------

test('copy: every video.* string is in UX §9.19, word for word, and every key the code uses exists', () => {
  const at = UX.indexOf('\n### 9.19 Scenic video rides');
  assert.ok(at > 0, 'UX §9.19 exists');
  const table = UX.slice(at, UX.indexOf('\n## 10. Charts', at));
  const rows = new Map();
  for (const line of table.split('\n')) {
    const m = /^\| `(video\.[A-Za-z.]+)` \| (.*) \|$/.exec(line);
    if (m) rows.set(m[1], m[2]);
  }
  const mine = Object.keys(STRINGS).filter((k) => k.startsWith('video.'));
  assert.ok(mine.length >= 40, `${mine.length} keys`);
  for (const k of mine) assert.equal(rows.get(k), STRINGS[k], k);
  assert.deepEqual([...rows.keys()].filter((k) => !(k in STRINGS)), []);
  const used = new Set();
  for (const file of ['js/ui/scenic.js', 'js/ride/scenic.js', 'js/ui/live-sheets.js', 'js/ui/views/ride-live.js']) {
    for (const m of read(file).matchAll(/'(video\.[A-Za-z.]+)'/g)) used.add(m[1]);
  }
  assert.ok(used.size >= 30, `${used.size} keys used`);
  assert.deepEqual([...used].filter((k) => typeof STRINGS[k] !== 'string'), []);
  assert.equal(STRINGS['video.lead'], 'A YouTube cycling video that speeds up and slows down with your pedalling. '
    + 'Needs internet, and YouTube may show ads.', 'the words the rider agreed to');
});

test('wiring: the chip on Ride home, the Video page in the live view, the ride menu row, precache, docs', () => {
  const home = read('js/ui/views/ride-home.js');
  assert.match(home, /import \{ videoChip, videoChipKey \} from '\.\.\/scenic\.js';/);
  assert.match(home, /videoChip\(ctx, \{ track \}\)/);
  assert.match(home, /videoChipKey\(ctx\.settings\)/);
  const live = read('js/ui/views/ride-live.js');
  assert.match(live, /const video = createVideoPage\(ctx, \{ slots, makeTile: \(metric\) => createTile\('b1', metric\) \}\);/);
  assert.match(live, /const page = pageKeys\[memory\.page\];/);   // 3.15 (D58): pages by key, the Video page first
  assert.match(live, /video\?\.update\(st, env\);/);
  assert.match(live, /if \(videoWanted\(ctx\.settings\) !== !!video\) setTimeout\(\(\) => \{ if \(!dead\) remount\?\.\(\); \}, 0\);/);
  const sheets = read('js/ui/live-sheets.js');
  // 2.10.0: Race each lap after the video row (2.13.6: on a workout ride too)
  assert.match(sheets, /const rows = \[riding && lock, paused && goal, strap, video, lapRace, sounds\.row/);
  const sw = read('sw.js');
  for (const f of ['js/ride/scenic.js', 'js/ui/scenic.js', 'js/ui/scenic-player.js']) assert.ok(sw.includes(`'./${f}'`), f);
  // the pure module stays pure; the player module does nothing at import time
  assert.doesNotMatch(read('js/ride/scenic.js'), /\b(window|document|navigator|localStorage|globalThis)\s*[.[]/);
  assert.match(read('docs/ARCHITECTURE.md'), /- \*\*D30 Scenic video rides \(1\.5\)\.\*\*/);
  assert.match(UX, /\n### 7\.34 Scenic video rides/);
  assert.match(UX, /\n#### 5\.2\.11 Video page/);   // 5.2.11: guided workouts' panel is 5.2.10 (1.5 merge)
  assert.match(read('docs/CONTRACT_CHANGES.md'), /scenic: \{ videoId: null, recent: \[\], refKmh: 25 \}/);
});

test('wiring (check fixes): focus after the sheet and the rebuilt live view, a player that never gets ready', () => {
  const ui = read('js/ui/scenic.js');
  // Ride home: a save that rebuilt the Today card while the sheet was open → focus to the new chip
  assert.match(ui, /openVideoSheet\(ctx, \{ toasts: true, onClose: refocusChip \}\)/);
  // (focus left in the closing sheet counts as lost: Chrome blurs an element of an inert subtree only later)
  assert.match(ui, /function refocusChip\(\) \{[\s\S]*?active\.isConnected && !active\.closest\?\.\('\[inert\]'\)\) return;\n\s*doc\?\.querySelector\?\.\('\[data-fk="chip-video"\]'\)\?\.focus\(/);
  // the live view rebuilt mid-ride (a video added or removed): focus that was in it goes to the new ⋯ chip
  const live = read('js/ui/views/ride-live.js');
  assert.match(live, /const focused = !!active && active !== root && root\.contains\(active\);[\s\S]*?live = createLiveView\(root, ctx, params, remount\);[\s\S]*?if \(focused\) root\.querySelector\('\.rhead__chips \.chip-ic:last-child'\)\?\.focus\(\{ preventScroll: true \}\);/);
  // the player itself: 30 s to be ready once the API is there, else "YouTube didn't load" (offline: the offline
  // message); a player ready later still plays; a restart or the end of the page clears the timer
  assert.match(ui, /st\.readyTimer = setTimeout\(\(\) => \{[\s\S]*?if \(st\.dead \|\| gen !== st\.gen \|\| st\.ready \|\| st\.error\) return;\n\s*fail\(globalThis\.navigator\?\.onLine === false \? 'offline' : 'failed', true\);\n\s*\}, PLAYER_TIMEOUT_MS\);/);
  assert.match(ui, /onReady: \(\) => \{\n\s*if \(st\.dead\) return;\n\s*clearTimeout\(st\.readyTimer\);[\s\S]*?if \(st\.timedOut\) \{[\s\S]*?st\.error = null;/);
  assert.equal(ui.match(/clearTimeout\(st\.readyTimer\);/g)?.length, 4, 'set, ready, restart, destroy');
  assert.match(ui, /const title = st\.player\.title\(videoId\);/);
  assert.match(ui, /if \(!st\.titled && st\.ytState === YT_STATE\.playing\) learnTitle\(\);/,
    'tried again while it plays: the data that names the video can come after the PLAYING event');
});

test('css: one commented block, tokens only (no literal colours), container queries for the layout', () => {
  const css = read('css/app.css');
  const at = css.indexOf('18. SCENIC VIDEO RIDES');
  assert.ok(at > 0);
  const block = css.slice(css.lastIndexOf('/* ====', at));
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|rgb\(\d|hsl\(/, 'colours come from the tokens (both themes)');
  const media = [...block.matchAll(/@media ([^{]+)\{/g)].map((m) => m[1].trim());
  assert.deepEqual(media, ['(orientation: landscape) and (max-height: 520px) and (min-width: 700px)'],
    'only the toasts\' place in the cockpit; the page itself adapts with container queries');
  assert.match(block, /html\[data-lock="on"\] \.scenic__frame \{ pointer-events: none; \}/);
  // YouTube's embedded player: never under 200 px tall; no room for that → no screen
  assert.match(block, /height: max\(202px, var\(--sw\) \* 9 \/ 16\);/, '200 px inside the 1 px border');
  assert.match(block, /@container scenic \(202px <= height < 260px\) and \(aspect-ratio < 2\) \{\n {2}\.scenic__wrap \{ --sw: min\(100cqi, 100cqh \* 16 \/ 9\); \}\n {2}\.scenic__bar \{ display: none; \}/,
    'room for the player but not the bar (202 + 10 + 48): the player alone');
  assert.match(block, /@container scenic \(height < 202px\) \{\n {2}\.scenic__wrap \{ --sw: 100cqi; \}\n {2}\.scenic__screen \{ display: none; \}/,
    'no room for a 200 px player: no screen');
});
