// Friends (4.12.0, ARCHITECTURE §10 D76): the rules of the social part, shared by the demo (js/social/demo.js) and, word for
// word, by the server (supabase/social-1.sql — tests/social-server.test.mjs compares the two): who sees a share, what a
// share may hold, how old one must be. A share is a small card made for sharing, never a log: a kind, a title, a time, a
// distance, a badge, a goal as a percentage. Weight, food, fasting, vitamins, blood values, measurements and what hurts
// have no field here, so they cannot be shared. Pure: no DOM, no storage, no clock (callers pass `now`).

import { activityCount, counted, dayKeyOf, goalSec, isDemo, kindOf, streakDayKeys } from './activity.js';
import { styleOfWorkout } from './exercises.js';
import { addDays, cleanText, daysBetween } from './friend-challenge.js';

// ---- words of the trade --------------------------------------------------------------------------------------------

/** Who sees a share, from nobody to everybody. */
export const AUDIENCES = Object.freeze(['me', 'chosen', 'friends', 'followers', 'all']);
export const AUDIENCE_ICON = Object.freeze({ me: 'lock', chosen: 'user-check', friends: 'users', followers: 'eye', all: 'globe' });
/** What can be shared; each has its own default audience in the settings. */
export const SHARED_KINDS = Object.freeze(['session', 'achievement', 'goal']);
/** One tap says it: the picture is the word. */
export const REACTIONS = Object.freeze({ clap: '👏', strong: '💪', fire: '🔥', heart: '❤️', party: '🎉', wow: '🤩' });
/** Cheers for somebody who trains now. */
export const CHEERS = Object.freeze({ go: '📣', strong: '💪', fire: '🔥', heart: '❤️', almost: '🏁', wow: '🤩' });
/** Faces instead of photos: nobody has to show theirs. A face is '<animal>-<colour 1–8>'. */
export const FACES = Object.freeze({ fox: '🦊', bear: '🐻', panda: '🐼', koala: '🐨', tiger: '🐯', lion: '🦁', frog: '🐸', owl: '🦉',
  rabbit: '🐰', cat: '🐱', dog: '🐶', penguin: '🐧', whale: '🐳', turtle: '🐢', bee: '🐝', unicorn: '🦄' });
export const GROUP_ICONS = Object.freeze({ team: '🤝', bike: '🚲', run: '🏃', strong: '💪', home: '🏠', hill: '⛰️', sun: '☀️', star: '⭐' });
export const METRICS = Object.freeze(['min', 'sessions', 'km', 'days']);
export const METRIC_ICON = Object.freeze({ min: 'clock', sessions: 'check', km: 'route', days: 'flame' });
export const REACH = Object.freeze(['private', 'group', 'public']);
export const REACH_ICON = Object.freeze({ private: 'lock', group: 'users', public: 'globe' });
export const REASONS = Object.freeze(['spam', 'mean', 'sex', 'danger', 'other']);
/** What somebody who trains now does ("on the bike, 12 min"): never a place. */
export const LIVE_KINDS = Object.freeze(['bike', 'walk', 'run', 'ride', 'strength', 'stretch', 'yoga', 'pilates', 'treadmill',
  'rower', 'crosstrainer', 'session']);
/** Each kind's picture, in the app's own icons. */
export const KIND_ICON = Object.freeze({ bike: 'bike', walk: 'walk', run: 'run', ride: 'cycle', strength: 'dumbbell', stretch: 'stretch',
  yoga: 'yoga', pilates: 'pilates', treadmill: 'treadmill', rower: 'rower', crosstrainer: 'elliptical', session: 'workout' });

/** The limits, the same on the server. */
export const SOCIAL_LIMITS = Object.freeze({
  name: 24, text: 280, group: 30, challenge: 40, days: 92,
  videoSec: 15, fileBytes: 8 * 1024 * 1024, picturePx: 1280, videoPx: 960,   // supabase/social-2-files.sql: 8 MB a file
  routePoints: 60, routeCutM: 200,
  liveEverySec: 60, cheerEverySec: 20, cheerShowSec: 5,
});

export const faceEmoji = (face) => FACES[String(face).split('-')[0]] ?? '🙂';
export const faceColor = (face) => Math.min(8, Math.max(1, Number(String(face).split('-')[1]) || 1));

// ---- settings (settings.health.social: one cloud doc) -------------------------------------------------------------

/** Nothing is ever shared by itself before somebody chose it: every kind starts at "only me". */
export const SOCIAL_DEFAULTS = Object.freeze({ session: 'me', achievement: 'me', goal: 'me', cheers: true });
/** The audiences a default can have (a chosen person is picked for one share only). */
export const DEFAULT_AUDIENCES = Object.freeze(['me', 'friends', 'followers', 'all']);

/** @param {unknown} raw @returns {{ session: string, achievement: string, goal: string, cheers: boolean }} */
export function validateSocial(raw) {
  const s = raw !== null && typeof raw === 'object' ? raw : {};
  const out = { cheers: s.cheers !== false };
  for (const k of SHARED_KINDS) out[k] = DEFAULT_AUDIENCES.includes(s[k]) ? s[k] : 'me';
  return { session: out.session, achievement: out.achievement, goal: out.goal, cheers: out.cheers };
}

// ---- age ------------------------------------------------------------------------------------------------------------

/** The date of birth the profile knows: 'YYYY-MM-DD', or only the year 'YYYY', or null. */
export const bornOf = (profile) => profile?.birthDate ?? (Number.isInteger(profile?.birthYear) ? String(profile.birthYear) : null);

/**
 * Under 16 no friends' page at all; 16 and 17 friends only. From a year alone the last day of it counts (as on the server).
 * @param {string|null} born bornOf() @param {number} now
 * @returns {'no'|'teen'|'adult'|'unknown'}
 */
export function ageGate(born, now) {
  const m = /^(\d{4})(?:-(\d{2})-(\d{2}))?$/.exec(born ?? '');
  if (!m) return 'unknown';
  const at = new Date(now);
  const md = m[2] ? `${m[2]}-${m[3]}` : '12-31';
  const today = `${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
  const age = at.getFullYear() - Number(m[1]) - (today < md ? 1 : 0);
  return age < 16 ? 'no' : age < 18 ? 'teen' : 'adult';
}

/** The audiences one may choose: 16 and 17 share with friends only. */
export const audiencesFor = (minor, list = AUDIENCES) => list.filter((a) => !minor || a === 'me' || a === 'chosen' || a === 'friends');

// ---- who sees what --------------------------------------------------------------------------------------------------

/**
 * THE rule (social.sees in supabase/social-1.sql): whether person `v` sees a share.
 * @param {string} v
 * @param {{ id: string, author: string, audience: string, people?: string[], groups?: string[], held?: boolean }} s
 * @param {{ friends: Function, follows: Function, blocked: Function, minor: Function, inGroup: Function,
 *   reported: Function, joined: Function }} rel each about people's ids; reported(v, what, id)
 */
export function seesShare(v, s, rel) {
  if (!v) return false;
  if (s.author === v) return true;
  if (s.audience === 'me' || s.held === true || !rel.joined(v) || rel.blocked(v, s.author)) return false;
  if (rel.reported(v, 'post', s.id) || rel.reported(v, 'person', s.author)) return false;
  const friends = rel.friends(v, s.author);
  if (!friends && (rel.minor(v) || rel.minor(s.author))) return false;
  switch (s.audience) {
    case 'chosen':
      return (friends && (s.people ?? []).includes(v)) || (s.groups ?? []).some((g) => rel.inGroup(v, g));
    case 'friends': return friends;
    case 'followers': return friends || rel.follows(v, s.author);
    case 'all': return true;
    default: return false;
  }
}

// ---- texts ----------------------------------------------------------------------------------------------------------

const LINK_RE = /(https?:|www\.|[a-z0-9-]\.(com|net|org|info|ru|cn|io|xyz|top|shop)(\/|\s|$))/i;

/** A text as it is kept, or an error: 'empty' | 'long' | 'link' (web addresses are the usual spam). */
export function checkText(v, max) {
  const text = cleanText(typeof v === 'string' ? v : '', 10_000);
  const error = !text ? 'empty' : Array.from(text).length > max ? 'long' : LINK_RE.test(text) ? 'link' : null;
  return { text, error };
}

export const HANDLE_RE = /^[a-z0-9_]{3,20}$/;

/** A first handle from a name: "Zoë B." → 'zoe_b47'. @param {string} name @param {() => number} rand */
export function handleFrom(name, rand = Math.random) {
  const base = String(name ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 14);
  return `${base.length >= 2 ? base : 'moover'}${10 + Math.floor(rand() * 90)}`;
}

// ---- the card of a share ---------------------------------------------------------------------------------------------

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const between = (v, a, b) => isNum(v) && v >= a && v <= b;
const FIELD = {
  t: (v) => typeof v === 'string' && /^[a-z]{2,16}$/.test(v),
  n: (v) => typeof v === 'string' && between([...v].length, 1, 60),
  sec: (v) => between(v, 0, 172_800),
  m: (v) => between(v, 0, 1_000_000),
  sets: (v) => between(v, 0, 500),
  pts: (v) => Array.isArray(v) && between(v.length, 4, 120) && v.every((x) => between(x, 0, 1000)),
  badge: (v) => typeof v === 'string' && /^[a-z0-9.-]{2,40}$/.test(v),
  goal: (v) => ['week', 'days', 'month', 'plan', 'challenge'].includes(v),
  pct: (v) => between(v, 0, 100),
  done: (v) => typeof v === 'boolean',
  c: (v) => typeof v === 'string' && /^[a-f0-9-]{10,40}$/.test(v),
  metric: (v) => METRICS.includes(v),
  v: (v) => between(v, 0, 1_000_000),
};
const NEEDS = { session: ['t', 'sec'], achievement: ['badge'], goal: ['goal', 'pct'], challenge: ['n'] };

/** Whether a card holds only known fields within their ranges (social.card_ok on the server). */
export function cardOk(kind, card) {
  return Boolean(NEEDS[kind]) && card !== null && typeof card === 'object' && !Array.isArray(card)
    && Object.entries(card).every(([k, v]) => Object.hasOwn(FIELD, k) && FIELD[k](v))
    && NEEDS[kind].every((k) => k in card) && !(kind === 'goal' && 'v' in card);
}

/** What a finished activity is, for its card and for "trains now": one of LIVE_KINDS. */
export function kindOfRecord(r) {
  switch (kindOf(r)) {
    case 'strength': return styleOfWorkout(r.strength?.workout);
    case 'outdoor': return ['walk', 'run', 'ride'].includes(r.outdoor?.sport) ? r.outdoor.sport : 'walk';
    case 'machine': return ['treadmill', 'rower', 'crosstrainer'].includes(r.machine?.type) ? r.machine.type : 'treadmill';
    default: return 'bike';
  }
}

/**
 * The card of a finished activity: its kind, time, distance, its name only when asked for. No heart rate, no calories, no
 * power, no place, no body value. Null for a demo or a broken record.
 * @param {object} r @param {{ name?: string|null, pts?: number[]|null }} [opts] name: as the rider sees it
 */
export function sessionCard(r, { name = null, pts = null } = {}) {
  if (!counted(r) || isDemo(r)) return null;
  const card = { t: kindOfRecord(r), sec: Math.round(r.summary?.movingSec ?? 0) };
  const m = r.summary?.distanceM;
  if (isNum(m) && m >= 100) card.m = Math.round(m);
  const n = cleanText(name ?? '', 60);
  if (n) card.n = n;
  if (Array.isArray(pts) && FIELD.pts(pts)) card.pts = pts;
  return card;
}

const RAD = Math.PI / 180;

/**
 * A route as a drawing without a place: its first and last 200 m cut off (nobody sees where it starts or ends), at most 60
 * points in a box of 0–1000, no latitude and no longitude. Null when too short or too patchy.
 * @param {(number|null)[]} lat @param {(number|null)[]} lon
 * @returns {number[]|null} x0, y0, x1, y1 …
 */
export function routeDrawing(lat, lon, { cutM = SOCIAL_LIMITS.routeCutM, points = SOCIAL_LIMITS.routePoints } = {}) {
  const at = [];
  for (let i = 0; i < Math.min(lat?.length ?? 0, lon?.length ?? 0); i++) if (isNum(lat[i]) && isNum(lon[i])) at.push([lat[i], lon[i]]);
  if (at.length < 10) return null;
  const k = Math.cos(at[0][0] * RAD);
  const xy = at.map(([a, o]) => [(o - at[0][1]) * RAD * 6_371_000 * k, -(a - at[0][0]) * RAD * 6_371_000]);
  const dist = [0];
  for (let i = 1; i < xy.length; i++) dist.push(dist[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
  const total = dist.at(-1);
  if (total < cutM * 2 + 400) return null;
  // out and back: also what lies near the start or the end later on is cut, or the turn home would show it
  const near = (p) => Math.min(Math.hypot(p[0] - xy[0][0], p[1] - xy[0][1]), Math.hypot(p[0] - xy.at(-1)[0], p[1] - xy.at(-1)[1])) < cutM;
  const kept = xy.filter((p, i) => dist[i] >= cutM && dist[i] <= total - cutM && !near(p));
  if (kept.length < 4) return null;
  const n = Math.min(points, kept.length);
  const picked = Array.from({ length: n }, (_, i) => kept[Math.round((i * (kept.length - 1)) / (n - 1))]);
  const xs = picked.map((p) => p[0]);
  const ys = picked.map((p) => p[1]);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const size = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0);
  if (!(size > 50)) return null;
  const pad = [(size - (Math.max(...xs) - x0)) / 2, (size - (Math.max(...ys) - y0)) / 2];
  return picked.flatMap(([x, y]) => [Math.round(((x - x0 + pad[0]) / size) * 1000), Math.round(((y - y0 + pad[1]) / size) * 1000)]);
}

// ---- challenges ------------------------------------------------------------------------------------------------------

/**
 * Your own number in a challenge, from this device's history: minutes (the weekly-goal rule), sessions, kilometres, or the
 * longest run of days with 10 minutes or more. Only this number is ever sent.
 * @param {{ metric: string, first: string, last: string }} c @param {object[]} records @param {number} now
 */
export function challengeValue(c, records, now) {
  const mine = (Array.isArray(records) ? records : []).filter((r) => {
    if (!counted(r) || r.startedAt > now) return false;
    const day = dayKeyOf(r.startedAt);
    return day >= c.first && day <= c.last;
  });
  if (c.metric === 'min') return Math.floor(mine.reduce((n, r) => n + goalSec(r), 0) / 60);
  if (c.metric === 'sessions') return activityCount(mine);
  if (c.metric === 'km') return Math.round(mine.reduce((n, r) => n + (r.summary?.distanceM > 0 ? r.summary.distanceM : 0), 0) / 100) / 10;
  const days = streakDayKeys(mine);
  let best = 0;
  for (let d = c.first, run = 0; d <= c.last; d = addDays(d, 1)) best = Math.max(best, run = days.has(d) ? run + 1 : 0);
  return best;
}

/** Where a challenge stands: 'soon' | 'on' | 'over', the days left, and how much of its time is gone (0–1). */
export function challengeTime(c, now) {
  const today = dayKeyOf(now);
  const all = daysBetween(c.first, c.last) + 1;
  const gone = Math.min(all, Math.max(0, daysBetween(c.first, today)));
  return { state: today < c.first ? 'soon' : today > c.last ? 'over' : 'on', left: Math.max(0, daysBetween(today, c.last)), part: gone / all,
    until: Math.max(0, daysBetween(today, c.first)) };
}

/**
 * The table of a challenge: medals for the first three, no number for the others, and for me only the next step — how much
 * more reaches the person just above me — so the last one has an aim too.
 * @param {{ who: object, v: number, me: boolean }[]} rows
 * @returns {{ rows: { who: object, v: number, me: boolean, medal: 1|2|3|null, part: number }[],
 *   next: { who: object, by: number }|null, lead: number|null }} lead: how far I am ahead when I am first
 */
export function challengeTable(rows) {
  const list = [...(rows ?? [])].sort((a, b) => b.v - a.v);
  const top = list[0]?.v ?? 0;
  const out = list.map((r) => {
    const rank = list.filter((x) => x.v > r.v).length + 1;
    return { ...r, medal: rank <= 3 && r.v > 0 ? rank : null, part: top > 0 ? r.v / top : 0 };
  });
  const i = out.findIndex((r) => r.me);
  if (i < 0) return { rows: out, next: null, lead: null };
  const above = out.filter((r) => r.v > out[i].v).at(-1);
  const gap = (a, b) => Math.round((a - b) * 10) / 10;
  return { rows: out, next: above ? { who: above.who, by: gap(above.v, out[i].v) } : null,
    lead: !above && out[i].v > 0 && out.length > 1 ? gap(out[i].v, out.find((r) => !r.me)?.v ?? 0) : null };
}

/** Whether an invitation code of a link or QR code can be one (social.new_code on the server; 'demo-…' in the demo). */
export const isCode = (v) => typeof v === 'string' && /^[a-z0-9-]{8,24}$/.test(v);
