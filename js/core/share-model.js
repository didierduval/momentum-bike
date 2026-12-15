// What a share link carries (2.3 F1; ARCHITECTURE §10 D42, PLAN §7.2, §7.3): the envelope v1
// `{ m: 'momentum', v: 1, k: 'w', a, l, d }` of one strength workout — a built-in by its id (`d.lib`, so the friend
// reads it in their own language), or one of your own inline with any of your own exercises it uses (`d.c`, referred to
// as '#0', '#1' …). Allow-listed short keys only: never an id of yours (workouts and exercises get new ids on the
// friend's phone), the profile, settings, history, equipment or a device. Loads travel in kg, bands as levels (1–5).
// Reading builds a new workout for the receiver with the editors' own validators: new ids always (nothing is ever
// overwritten), a unique name ("Legs 15 2" the second time), source 'shared'; an exercise this app does not know
// becomes one of the workout's own exercises, through validateOwnExercise's fallbacks (its figure, its pattern).
// Every refusal is a ShareError (js/core/share-code.js). Pure: no DOM, no storage, no clock (callers pass `now`).
// 2.3.4: a bike workout ('b': a built-in by id, or yours inline as steps with knob offsets from your usual level) and a
// training plan ('p': a built-in by id). A plan of your own or "My week" (2.4) will travel as 'p' with an inline body:
// this app reads only `lib` and answers anything else with 'version' ("This link needs a newer Momentum").
// 2.4.4: a session ('s': its name and parts, written as a plan's entries without rules, your own workouts inline), and
// a plan of yours ('m') carries its sessions inline (`d.c`, entries `{ t: 'c', i }`).
// 3.1.1 (D47): an outdoor workout ('o': a ready-made one by id, or yours as its name, sport and steps); a plan's and a
// session's outdoor workouts travel in a pool `d.y` (a plan entry `{ t: 'y', i }`, a session part `{ t: 'o', …, i }`).
// 3.3.1 (D49): a training plan of yours travels as 'p' with an inline body — its name `n`, its weeks `w` (each ride
// ['e', min] easy · ['s', min] steady · ['l', id] a library workout · ['x', i] one of your bike workouts, written once
// each in `x` as kind 'b' writes them). 3.3.0 and older apps answer it with 'version' ("needs a newer Momentum").
// 4.4 (D67): one of your own exercises that you filmed takes its movement along (`mv`, js/core/moves.js) and its pace
// (`te`: seconds down, up, held); older apps skip both and show the catalogue figure it names (`fg`). A link that gets
// too long for it goes without: withoutMoves().

import { ShareError, encodeShare } from './share-code.js';
import { exerciseById, validateOwnExercise } from './exercises.js';
import { asItIsNow, checkMove } from './moves.js';
import { newStrengthId, validateStrengthWorkout, STRENGTH_ID_RE } from './strength.js';
import { strengthWorkoutById } from './strength-library.js';
import { cleanName, isFull, uniqueName } from './strength-draft.js';
import { cleanText, validateDefinition, validateResult, FC_LIMITS } from './friend-challenge.js';
import {
  LIBRARY_IDS, STEP_KINDS, WORKOUT_LIMITS, libraryWorkout, newWorkoutId, validateWorkout, workoutSec,
} from './workouts.js';
import { PLAN_IDS as RIDE_PLAN_IDS, OWN_PLAN_LIMITS, newRidePlanId, validateRidePlan } from './plans.js';
import { READY_PLAN_IDS } from './ready-plans.js';
import { cleanPlanName, newPlanId, uniquePlanName, validatePlan, validateRule } from './my-plans.js';
import { COMBO_LIMITS, newCombo, validateOutdoorPart } from './combo.js';
import {
  EFFORTS, OUTDOOR_WORKOUT_LIMITS, READY_OUTDOOR, newOutdoorId, readyOutdoorById, validateOutdoorWorkout,
} from './outdoor-workouts.js';   // 3.1.1 outdoor workouts

/** The envelope schema this app writes and reads. */
export const ENVELOPE_VERSION = 1;

/** The built-in plans a 'p' link names: the ride plans and, from 2.9.0, the ready-made mixed plans (an older app reads
 * those as "needs a newer Momentum"). */
const PLAN_IDS = Object.freeze([...RIDE_PLAN_IDS, ...READY_PLAN_IDS]);

/** Kinds this app can add (2.3: strength workouts; 2.3.2: a challenge 'c' and a friend's result 'r'; 2.3.4: a bike
 * workout 'b' and a training plan 'p'; 2.4.1: a plan of your own 'm'; 2.4.4: a session 's'; 3.1.1: an outdoor
 * workout 'o'). */
export const SHARE_KINDS = Object.freeze(['w', 'c', 'r', 'b', 'p', 'm', 's', 'o',
  'f']);   // 4.12 (D76): an invitation of the friends' page

/** The keys an envelope may hold, by level (the privacy guard). */
export const ENVELOPE_KEYS = Object.freeze({
  top: Object.freeze(['m', 'v', 'k', 'a', 'l', 'd', 'x']),   // 2.10.4 x: what was done (a result link; older apps skip it)
  d: Object.freeze(['lib', 'n', 'o', 'i', 'b', 'c']),
  block: Object.freeze(['k', 'f', 'r', 'rr', 'x', 'cs']),   // 2.6.0 cs: an AMRAP's time (s)
  item: Object.freeze(['e', 'm', 'n', 's', 'st', 'p', 'sd', 'kg', 'pr', 'bl', 'ld']),   // 2.6.0 ld: a ladder's reps
  ex: Object.freeze(['n', 'q', 'm', 'pt', 'fg', 'ar', 'pp', 'sd', 'ds', 'tp', 'no', 'te', 'mv']),   // 4.4 te mv: filmed
  c: Object.freeze(['id', 'n', 'f', 'u', 'md', 'x', 'mv', 'v', 'by']),   // 2.3.2: a challenge's d (PLAN §7.5)
  f: Object.freeze(['t', 'k', 'n']),   // 4.12: what it invites to (p a person, g a group, c a challenge), its code, its name
  r: Object.freeze(['c', 'pid', 'by', 'd', 'v']),                         // 2.3.2: a result's d
  b: Object.freeze(['lib', 'n', 'o', 'i', 'st', 'lp']),   // 2.14.2 lp: its own laps [km, min]                         // 2.3.4: a bike workout's d
  p: Object.freeze(['lib', 'n', 'w', 'x']),   // 2.3.4: a built-in plan's id; 3.3.1 a plan of yours: its name, its
                                              // weeks of rides, your bike workouts in it (as 'b' writes them)
  m: Object.freeze(['n', 'e', 'w', 'x', 'c', 'y']),   // 2.4.1: a plan of yours: name, entries, your strength / bike
                                                     // workouts in it; 2.4.4 its sessions (c); 3.1.1 outdoor (y)
  me: Object.freeze(['t', 'id', 'i', 's', 'r', 'mo']),   // an entry: type s|w|r|b|x (2.4.4 c), a built-in id, an index,
                                                        // ride s, rule; 2.9.0 mo: its extra rounds (older apps skip it)
  s: Object.freeze(['n', 'e', 'w', 'x', 'y']),   // 2.4.4: a session: name, parts, your strength / bike workouts in it;
                                                 // 3.1.1 its outdoor workouts (y)
  o: Object.freeze(['lib', 'n', 'sp', 'st']),   // 3.1.1: an outdoor workout: a ready-made one's id, or name, sport, steps
  se: Object.freeze(['t', 'id', 'i', 's']),   // a part: type s|w|r|b|x, a built-in id, an index, ride s; 2.16.0 type o:
                                              // outdoor, its sport in id, its time in s (older apps refuse the link)
  sc: Object.freeze(['n', 'e']),   // a session inside a plan: name, parts (indexes into the plan's w and x)
  // 2.10.4 what was done: kind ride|str|plan, day, moving s, distance m, avg W, kcal, avg bpm (only when ticked),
  // exercises, reps, sets, rows [e, m, values]; a plan's rides done / planned and its weeks; 3.4 ps: a session's parts
  x: Object.freeze(['k', 't', 'ms', 'dm', 'w', 'kc', 'hr', 'n', 'rp', 'st', 'ex', 'pd', 'pt', 'wk', 'ps']),
});

/** 2.10.4: the caps of what was done (a result link). */
export const DONE_CAPS = Object.freeze({ rows: 40, sets: 30, weeks: 52, name: 60, sec: 86_400, count: 100_000,
  parts: 8 });   // 3.4 parts: a session's (COMBO_LIMITS: 8 at most)

const LANG_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/;
const VERSION_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const PRIVATE_ID_RE = /^(sw|cx|myo)-[a-z0-9]/;   // 3.1.1 myo-: your outdoor workouts' ids
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// ---- sending ------------------------------------------------------------------------------------------------------

/**
 * The envelope of a workout to share.
 * @param {object} workout a built-in ('st-…') or one of your own (kv 'library'.workouts)
 * @param {{ appVersion?: string, lang?: string, equipment?: object|null }} [opts] lang: the language of the text inside
 *   (your own workout's `lang`; the UI language for a built-in); equipment: My equipment, for a band's level
 * @returns {object}
 */
export function workoutEnvelope(workout, { appVersion = '', lang = 'en', equipment = null } = {}) {
  if (!isObj(workout) || typeof workout.id !== 'string') throw new ShareError('invalid');
  const builtIn = strengthWorkoutById(workout.id);
  let d;
  let textLang = lang;
  if (builtIn) {
    d = { lib: builtIn.id };
  } else {
    const w = validateStrengthWorkout(workout);
    if (!w || !w.name) throw new ShareError('invalid');
    textLang = w.lang;
    const own = new Map();
    const c = [];
    for (const x of w.exercises) {
      const v = validateOwnExercise(asItIsNow(x));   // 4.4: a past session's copy with the movement of today
      if (v && !own.has(v.id)) {
        own.set(v.id, `#${c.length}`);
        c.push(exerciseOut(v));
      }
    }
    d = { n: w.name };
    if (w.note) d.o = w.note;
    d.i = w.intensity;
    d.b = w.blocks.map((b) => blockOut(b, own, equipment)).filter((b) => b.x.length);
    if (c.length) d.c = c;
  }
  const env = { m: 'momentum', v: ENVELOPE_VERSION, k: 'w' };
  if (typeof appVersion === 'string' && VERSION_RE.test(appVersion)) env.a = appVersion;
  env.l = typeof textLang === 'string' && LANG_RE.test(textLang) ? textLang : 'en';
  env.d = d;
  assertPrivate(env);
  return env;
}

/** The envelope's head: app id, schema, kind, the sender's app version, the language of the text inside. */
function head(k, appVersion, lang) {
  const env = { m: 'momentum', v: ENVELOPE_VERSION, k };
  if (typeof appVersion === 'string' && VERSION_RE.test(appVersion)) env.a = appVersion;
  env.l = typeof lang === 'string' && LANG_RE.test(lang) ? lang : 'en';
  return env;
}

/**
 * The envelope of a challenge to share (2.3.2; PLAN §7.5): its definition and, when typed, the sender's nickname
 * (≤ 24; never the profile's name). Nothing else of the entry: no participant id, no friends, no values.
 * @param {object} def a challenge definition (kv 'library'.challenges[].def)
 * @param {{ appVersion?: string, lang?: string, by?: string }} [opts]
 * @returns {object}
 */
export function challengeEnvelope(def, { appVersion = '', lang = 'en', by = '' } = {}) {
  const v = validateDefinition({ ...def, by: undefined });
  if (!v) throw new ShareError('invalid');
  const d = { id: v.id, n: v.n, f: v.f, u: v.u, md: v.md, x: v.x };
  if (v.mv) d.mv = v.mv;
  if (v.v !== null) d.v = v.v;
  const name = cleanText(by, FC_LIMITS.byLength);
  if (name) d.by = name;
  const env = { ...head('c', appVersion, lang), d };
  assertPrivate(env);
  return env;
}

/**
 * The envelope of an invitation of the friends' page (4.12, D76): to be friends with a person, into a group or into a
 * challenge. It holds a secret code and a name; what the code stands for only the server tells, to who is signed in.
 * @param {{ what: 'p'|'g'|'c', code: string, name: string }} inv @param {{ appVersion?: string, lang?: string }} [opts]
 */
export function socialEnvelope({ what, code, name }, { appVersion = '', lang = 'en' } = {}) {
  const d = { t: what, k: code, n: cleanText(name, 40) };
  if (!invitation(d)) throw new ShareError('invalid');
  const env = { ...head('f', appVersion, lang), d };
  assertPrivate(env);
  return env;
}

/** An invitation as it was sent, or null. */
function invitation(d) {
  const ok = ['p', 'g', 'c'].includes(d?.t) && typeof d.k === 'string' && /^[a-z0-9]{20}$/.test(d.k) && typeof d.n === 'string';
  return ok ? { what: d.t, code: d.k, name: cleanText(d.n, 40) } : null;
}

/**
 * The envelope of your result in a challenge (2.3.2): the challenge id, your participant id in it, the day it is
 * "as of", the value and, when typed, your nickname.
 * @param {object} entry your entry (kv 'library'.challenges[])
 * @param {{ value: number, day: string, by?: string, appVersion?: string, lang?: string }} opts
 * @returns {object}
 */
export function resultEnvelope(entry, { value, day, by = '', appVersion = '', lang = 'en' }) {
  const r = validateResult({ c: entry?.def?.id, pid: entry?.pid, d: day, v: value, by });
  if (!r) throw new ShareError('invalid');
  const env = { ...head('r', appVersion, lang), d: r };
  assertPrivate(env);
  return env;
}

function blockOut(b, own, equipment) {
  const out = { k: b.kind, f: b.format };
  if (b.rounds !== 1) out.r = b.rounds;
  if (b.roundRestSec) out.rr = b.roundRestSec;
  if (b.format === 'amrap' && isNum(b.capSec)) out.cs = b.capSec;   // 2.6.0
  out.x = [];
  for (const it of b.items) {
    const e = it.ex.startsWith('cx-') ? own.get(it.ex) : it.ex;
    if (!e) continue;
    const x = { e, m: it.mode === 'time' ? 't' : 'r' };
    if (it.mode === 'time') x.s = it.sec;
    else x.n = it.reps;
    if (it.sets !== 1) x.st = it.sets;
    if (Array.isArray(it.ladder)) x.ld = it.ladder.slice();   // 2.6.0
    if (it.restSec) x.p = it.restSec;
    if (it.perSide) x.sd = 1;
    const load = it.load;
    if (isObj(load) && isNum(load.kg)) {
      x.kg = load.kg;
      if (load.pair) x.pr = 1;
    } else if (isObj(load) && (typeof load.band === 'string' || isNum(load.bandLevel))) {
      const mine = typeof load.band === 'string'
        ? [...(equipment?.bands ?? []), ...(equipment?.minibands ?? [])].find((band) => band?.id === load.band) : null;
      const level = isNum(mine?.level) ? mine.level : isNum(load.bandLevel) ? load.bandLevel : 3;
      x.bl = Math.min(5, Math.max(1, Math.round(level)));
    }
    out.x.push(x);
  }
  return out;
}

function exerciseOut(x) {
  const out = { n: x.name, q: x.equip, m: x.mode === 'time' ? 't' : 'r', pt: x.pattern, fg: x.fig };
  if (x.area.length) out.ar = x.area;
  if (x.props.length) out.pp = x.props;
  if (x.perSide) out.sd = 1;
  out.ds = [x.dose.sets, x.mode === 'time' ? x.dose.sec : x.dose.reps, x.dose.restSec];
  const tips = x.tips.slice();
  while (tips.length && !tips[tips.length - 1]) tips.pop();
  if (tips.length) out.tp = tips;
  if (x.note) out.no = x.note;
  if (x.tempo) out.te = [x.tempo.down, x.tempo.up, x.tempo.hold];
  if (x.move) out.mv = x.move;
  return out;
}

/**
 * The code of an envelope for its link (share-code.js encodeShare). 4.4: one that gets too long with the movements the
 * rider filmed goes without them; the friend sees the catalogue figures instead.
 * @param {object} env @returns {Promise<string>} rejects as encodeShare does
 */
export async function codeOf(env) {
  try {
    return await encodeShare(env);
  } catch (err) {
    const plain = err instanceof ShareError && err.reason === 'size' ? withoutMoves(env) : null;
    if (!plain) throw err;
    return encodeShare(plain);
  }
}

/**
 * The same envelope without the filmed movements (4.4): what is left of them is the catalogue figure each names.
 * @param {object} env an envelope @returns {object|null} null when there was none in it
 */
export function withoutMoves(env) {
  let found = false;
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!isObj(v)) return v;
    const { mv, ...rest } = v;
    if (isObj(mv)) found = true;   // a challenge's `mv` is a word and stays
    return Object.fromEntries(Object.entries(isObj(mv) ? rest : v).map(([k, x]) => [k, walk(x)]));
  };
  const out = walk(env);
  return found ? out : null;
}

/**
 * The privacy guard: refuses (ShareError 'invalid') an envelope with a key outside ENVELOPE_KEYS or an id of yours
 * ('sw-…', 'cx-…') anywhere in it.
 * @param {object} env
 */
export function assertPrivate(env) {
  const keysOk = (obj, allowed) => isObj(obj) && Object.keys(obj).every((k) => allowed.includes(k));
  // 2.10.4: what was done holds its own keys and numbers only (no id of yours, no weight)
  if (env?.x !== undefined) {
    const x = validateDone(env.x);
    if (!x || !keysOk(env.x, ENVELOPE_KEYS.x) || JSON.stringify(x) !== JSON.stringify(env.x)) throw new ShareError('invalid');
    if ((x.ex ?? []).some((r) => PRIVATE_ID_RE.test(r[0]))) throw new ShareError('invalid');
  }
  const stOk = (st) => st === undefined || (Array.isArray(st)
    && st.every((s) => Array.isArray(s) && s.length === 5 && s.every((v) => v === null || isNum(v))));
  const strengthOk = (d) => keysOk(d, ENVELOPE_KEYS.d)
    && (d.b ?? []).every((b) => keysOk(b, ENVELOPE_KEYS.block) && (b.x ?? []).every((x) => keysOk(x, ENVELOPE_KEYS.item)))
    && (d.c ?? []).every((x) => keysOk(x, ENVELOPE_KEYS.ex)
      // 4.4: a movement holds its own numbers only, exactly as the rider's library keeps them
      && (x.mv === undefined || JSON.stringify(x.mv) === JSON.stringify(checkMove(x.mv)))
      && (x.te === undefined || (Array.isArray(x.te) && x.te.length === 3 && x.te.every(isNum))));
  const partsOk = (e) => Array.isArray(e) && e.every((p) => keysOk(p, ENVELOPE_KEYS.se)
    && Object.values(p).every((v) => v === null || typeof v === 'string' || isNum(v)));
  const outdoorsOk = (y) => y === undefined || (Array.isArray(y) && y.every(outdoorBodyOk));   // 3.1.1
  const noPrivate = (d) => {
    const strings = [];
    const walk = (v) => {
      if (typeof v === 'string') strings.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (isObj(v)) Object.values(v).forEach(walk);
    };
    walk(d);
    if (strings.some((s) => PRIVATE_ID_RE.test(s))) throw new ShareError('invalid');
  };
  if (env?.k === 'm' && keysOk(env, ENVELOPE_KEYS.top)) {   // 2.4.1: entries hold primitives only; inline workouts
    const d = env.d;                                       // follow the 'w' and 'b' rules
    const flat = (v) => v === null || typeof v === 'string' || isNum(v);
    const ok = keysOk(d, ENVELOPE_KEYS.m) && Array.isArray(d.e)
      && d.e.every((e) => keysOk(e, ENVELOPE_KEYS.me) && Object.entries(e).every(([k, v]) => (k === 'r'
        ? Array.isArray(v) && v.length === 8 && v.every(flat) : flat(v))))
      && (d.w === undefined || (Array.isArray(d.w) && d.w.every(strengthOk)))
      && (d.x === undefined || (Array.isArray(d.x) && d.x.every((b) => keysOk(b, ENVELOPE_KEYS.b) && stOk(b.st))))
      && (d.c === undefined || (Array.isArray(d.c) && d.c.every((c) => keysOk(c, ENVELOPE_KEYS.sc) && partsOk(c.e))))
      && outdoorsOk(d.y);
    if (!ok) throw new ShareError('invalid');
    noPrivate(d);
    return;
  }
  if (env?.k === 's' && keysOk(env, ENVELOPE_KEYS.top)) {   // 2.4.4: parts hold primitives only, as a plan's entries
    const d = env.d;
    const flat = (v) => v === null || typeof v === 'string' || isNum(v);
    const ok = keysOk(d, ENVELOPE_KEYS.s) && partsOk(d.e)
      && (d.w === undefined || (Array.isArray(d.w) && d.w.every(strengthOk)))
      && (d.x === undefined || (Array.isArray(d.x) && d.x.every((b) => keysOk(b, ENVELOPE_KEYS.b) && stOk(b.st))))
      && outdoorsOk(d.y);
    if (!ok || !Object.values(d.e).every((e) => Object.values(e).every(flat))) throw new ShareError('invalid');
    noPrivate(d);
    return;
  }
  if (env?.k === 'o' && keysOk(env, ENVELOPE_KEYS.top)) {   // 3.1.1: a ready-made id, or a name, a sport and numbers
    if (!outdoorBodyOk(env.d)) throw new ShareError('invalid');
    noPrivate(env.d);
    return;
  }
  if (env?.k === 'p' && keysOk(env, ENVELOPE_KEYS.top) && isObj(env.d) && env.d.lib === undefined) {
    // 3.3.1: a training plan of yours — a name, weeks of [code, minutes or id or index] pairs, inline bike workouts
    const d = env.d;
    const pair = (r) => Array.isArray(r) && r.length === 2 && typeof r[0] === 'string'
      && (typeof r[1] === 'string' || isNum(r[1]));
    const ok = keysOk(d, ENVELOPE_KEYS.p) && (d.n === undefined || typeof d.n === 'string')
      && Array.isArray(d.w) && d.w.length > 0 && d.w.every((wk) => Array.isArray(wk) && wk.length > 0 && wk.every(pair))
      && (d.x === undefined || (Array.isArray(d.x) && d.x.every((b) => keysOk(b, ENVELOPE_KEYS.b) && stOk(b.st))));
    if (!ok) throw new ShareError('invalid');
    noPrivate(d);
    return;
  }
  if ((env?.k === 'c' || env?.k === 'r' || env?.k === 'p' || env?.k === 'f') && keysOk(env, ENVELOPE_KEYS.top)) {
    if (!keysOk(env.d, ENVELOPE_KEYS[env.k]) || Object.values(env.d).some((v) => isObj(v) || Array.isArray(v))) {
      throw new ShareError('invalid');
    }
    return;
  }
  if (env?.k === 'b' && keysOk(env, ENVELOPE_KEYS.top)) {   // steps are numbers only: no id, no level of yours
    const st = env.d?.st;
    const lp = env.d?.lp;
    const ok = keysOk(env.d, ENVELOPE_KEYS.b) && (st === undefined || (Array.isArray(st)
      && st.every((s) => Array.isArray(s) && s.length === 5 && s.every((v) => v === null || isNum(v)))))
      && (lp === undefined || (Array.isArray(lp) && lp.length === 2 && lp.every(isNum)));
    if (!ok) throw new ShareError('invalid');
    return;
  }
  const ok = keysOk(env, ENVELOPE_KEYS.top) && keysOk(env.d, ENVELOPE_KEYS.d)
    && (env.d.b ?? []).every((b) => keysOk(b, ENVELOPE_KEYS.block)
      && (b.x ?? []).every((x) => keysOk(x, ENVELOPE_KEYS.item)))
    && (env.d.c ?? []).every((x) => keysOk(x, ENVELOPE_KEYS.ex));
  if (!ok) throw new ShareError('invalid');
  const strings = [];
  const walk = (v) => {
    if (typeof v === 'string') strings.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (isObj(v)) Object.values(v).forEach(walk);
  };
  walk(env.d);
  if (strings.some((s) => PRIVATE_ID_RE.test(s))) throw new ShareError('invalid');
}

// ---- receiving ----------------------------------------------------------------------------------------------------

/**
 * Check a decoded envelope: Momentum's ('app'), a schema this app reads ('version'), a kind it can add ('kind'; a
 * newer app's kind), a built-in it has ('version' for a newer app's built-in), a body ('invalid'). 2.3.2: a challenge
 * ('c', with `def` = validateDefinition) and a friend's result ('r', with `result` = validateResult).
 * @param {unknown} raw
 * @returns {{ kind: 'w'|'c'|'r', lib: string|null, lang: string, d: object, def?: object, result?: object }}
 */
export function readEnvelope(raw) {
  const env = readBody(raw);
  const done = raw.x === undefined ? null : validateDone(raw.x);   // 2.10.4: a result link (a bad one: just the recipe)
  return done ? { ...env, done } : env;
}

function readBody(raw) {
  if (!isObj(raw) || raw.m !== 'momentum') throw new ShareError('app');
  if (!Number.isInteger(raw.v) || raw.v < 1) throw new ShareError('invalid');
  if (raw.v > ENVELOPE_VERSION) throw new ShareError('version');
  if (!SHARE_KINDS.includes(raw.k)) throw new ShareError('kind');
  if (!isObj(raw.d)) throw new ShareError('invalid');
  const lang = typeof raw.l === 'string' && LANG_RE.test(raw.l) ? raw.l : 'en';
  if (raw.k === 'c') {
    const def = validateDefinition(raw.d);
    if (!def) throw new ShareError('invalid');
    return { kind: 'c', lib: null, lang, d: raw.d, def };
  }
  if (raw.k === 'r') {
    const result = validateResult(raw.d);
    if (!result) throw new ShareError('invalid');
    return { kind: 'r', lib: null, lang, d: raw.d, result };
  }
  if (raw.k === 'f') {   // 4.12: an invitation of the friends' page
    const invite = invitation(raw.d);
    if (!invite) throw new ShareError('invalid');
    return { kind: 'f', lib: null, lang, d: raw.d, invite };
  }
  // a built-in this app does not have needs a newer app
  const builtIns = (list) => {
    for (const e of Array.isArray(list) ? list : []) {
      if (e?.t === 's' && (typeof e.id !== 'string' || !strengthWorkoutById(e.id))) throw new ShareError('version');
      if (e?.t === 'b' && !LIBRARY_IDS.includes(e.id)) throw new ShareError('version');
    }
  };
  // 3.1.1: a ready-made outdoor workout this app does not have needs a newer app
  for (const od of Array.isArray(raw.d.y) ? raw.d.y : []) {
    if (typeof od?.lib === 'string' && !readyOutdoorById(od.lib)) throw new ShareError('version');
  }
  if (raw.k === 'o') {   // 3.1.1: an outdoor workout
    if (raw.d.lib !== undefined) {
      if (typeof raw.d.lib !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(raw.d.lib)) throw new ShareError('invalid');
      if (!readyOutdoorById(raw.d.lib)) throw new ShareError('version');
      return { kind: 'o', lib: raw.d.lib, lang, d: raw.d };
    }
    if (!Array.isArray(raw.d.st) || !raw.d.st.length) throw new ShareError('invalid');
    return { kind: 'o', lib: null, lang, d: raw.d };
  }
  if (raw.k === 'm') {   // 2.4.1: a plan of yours (2.4.4: with its sessions)
    if (!Array.isArray(raw.d.e) || !raw.d.e.length) throw new ShareError('invalid');
    builtIns(raw.d.e);
    for (const c of Array.isArray(raw.d.c) ? raw.d.c : []) builtIns(c?.e);
    return { kind: 'm', lib: null, lang, d: raw.d };
  }
  if (raw.k === 's') {   // 2.4.4: a session of yours
    if (!Array.isArray(raw.d.e) || raw.d.e.length < COMBO_LIMITS.minParts) throw new ShareError('invalid');
    builtIns(raw.d.e);
    return { kind: 's', lib: null, lang, d: raw.d };
  }
  if (raw.k === 'p' && raw.d.lib === undefined && Array.isArray(raw.d.w)) {   // 3.3.1: a training plan of yours
    if (!raw.d.w.length) throw new ShareError('invalid');
    for (const wk of raw.d.w) {   // a library workout this app does not have needs a newer app
      for (const r of Array.isArray(wk) ? wk : []) {
        if (Array.isArray(r) && r[0] === 'l' && !LIBRARY_IDS.includes(r[1])) throw new ShareError('version');
      }
    }
    return { kind: 'p', lib: null, lang, d: raw.d };
  }
  if (raw.k === 'p') {   // a built-in plan; another inline plan (2.4's My week, a newer app's) needs a newer app
    if (typeof raw.d.lib !== 'string') throw new ShareError('version');
    if (!PLAN_IDS.includes(raw.d.lib)) throw new ShareError('version');
    return { kind: 'p', lib: raw.d.lib, lang, d: raw.d };
  }
  if (raw.k === 'b') {
    if (raw.d.lib !== undefined) {
      if (typeof raw.d.lib !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(raw.d.lib)) throw new ShareError('invalid');
      if (!LIBRARY_IDS.includes(raw.d.lib)) throw new ShareError('version');
      return { kind: 'b', lib: raw.d.lib, lang, d: raw.d };
    }
    if (!Array.isArray(raw.d.st) || !raw.d.st.length) throw new ShareError('invalid');
    return { kind: 'b', lib: null, lang, d: raw.d };
  }
  if (raw.d.lib !== undefined) {
    if (typeof raw.d.lib !== 'string' || !STRENGTH_ID_RE.test(raw.d.lib)) throw new ShareError('invalid');
    if (!strengthWorkoutById(raw.d.lib)) throw new ShareError('version');
    return { kind: 'w', lib: raw.d.lib, lang, d: raw.d };
  }
  if (!Array.isArray(raw.d.b) || !raw.d.b.length) throw new ShareError('invalid');
  return { kind: 'w', lib: null, lang, d: raw.d };
}

/** "bodyweight-squat" → "Bodyweight squat": the name of an exercise this app does not know. */
function nameFromId(id) {
  const s = String(id).replace(/-+/g, ' ').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : '';
}

/**
 * The workout a read envelope adds to the receiver's list: new ids (the workout's and its own exercises'), a name
 * unique among the receiver's workouts, source 'shared', validated by the editors' rules. Never touches `library`.
 * @param {{ lib: string|null, lang: string, d: object }} env readEnvelope()
 * @param {{ library?: object|null, now: number, lang?: string, nameOf?: (id: string) => string,
 *   noteOf?: (id: string) => string, untitled?: string }} opts lang: the receiver's UI language (a built-in's copy
 *   is written in it); nameOf / noteOf: a built-in's name and note in that language; untitled: a name for a workout
 *   sent without one
 * @returns {object} a StrengthWorkout
 */
export function sharedWorkout(env, { library = null, now, lang = 'en', nameOf = (id) => id, noteOf = () => '',
  untitled = 'Workout' } = {}) {
  const mine = Array.isArray(library?.workouts) ? library.workouts : [];
  const id = newStrengthId(now, mine.map((w) => w?.id));
  const names = mine.map((w) => w?.name).filter((n) => typeof n === 'string');
  let raw;
  if (env?.lib) {
    const base = strengthWorkoutById(env.lib);
    if (!base) throw new ShareError('version');
    raw = { ...structuredClone(base), id, source: 'shared', lang,
      name: uniqueName(cleanName(nameOf(base.id)) || untitled, names), note: noteOf(base.id) ?? '' };
  } else {
    raw = ownWorkoutRaw(env, { id, now, library, names, untitled });
  }
  const w = validateStrengthWorkout(raw);
  if (!w || w.source !== 'shared' || w.id !== id) throw new ShareError('invalid');
  return w;
}

function ownWorkoutRaw(env, { id, now, library, names, untitled }) {
  const d = isObj(env?.d) ? env.d : {};
  const taken = new Set([
    ...(Array.isArray(library?.exercises) ? library.exercises : []).map((x) => x?.id),
    ...(Array.isArray(library?.workouts) ? library.workouts : [])
      .flatMap((w) => (Array.isArray(w?.exercises) ? w.exercises : []).map((x) => x?.id)),
  ]);
  let tick = Math.max(0, Math.floor(Number(now) || 0));
  const newCx = () => {
    while (taken.has(`cx-${tick.toString(36)}`)) tick += 1;
    const cx = `cx-${tick.toString(36)}`;
    taken.add(cx);
    return cx;
  };
  const exercises = [];
  const inline = (Array.isArray(d.c) ? d.c : []).slice(0, 40).map((x) => {
    if (!isObj(x)) return null;
    const ds = Array.isArray(x.ds) ? x.ds : [];
    const mode = x.m === 't' ? 'time' : 'reps';
    const own = validateOwnExercise({ id: newCx(), name: x.n, lang: env.lang, equip: x.q, mode, pattern: x.pt,
      fig: x.fg, area: x.ar, props: x.pp, perSide: x.sd === 1 || x.sd === true,
      dose: { sets: ds[0], reps: mode === 'reps' ? ds[1] : null, sec: mode === 'time' ? ds[1] : null, restSec: ds[2] },
      tips: x.tp, note: x.no,
      ...(Array.isArray(x.te) ? { tempo: { down: x.te[0], up: x.te[1], hold: x.te[2] } } : {}),
      ...(isObj(x.mv) ? { move: x.mv } : {}) });
    if (own) exercises.push(own);
    return own;
  });
  const unknown = new Map();   // a catalogue id this app does not know → one own exercise for it
  const exOf = (e, item) => {
    if (typeof e !== 'string') return null;
    if (/^#\d{1,2}$/.test(e)) return inline[Number(e.slice(1))]?.id ?? null;
    if (exerciseById(e)) return e;
    if (!STRENGTH_ID_RE.test(e) || PRIVATE_ID_RE.test(e)) return null;
    if (!unknown.has(e)) {
      const own = validateOwnExercise({ id: newCx(), name: nameFromId(e), lang: 'en', mode: item.mode,
        perSide: item.perSide });
      if (own) exercises.push(own);
      unknown.set(e, own?.id ?? null);
    }
    return unknown.get(e);
  };
  const blocks = (Array.isArray(d.b) ? d.b : []).slice(0, 24).map((b) => {
    if (!isObj(b)) return null;
    const items = (Array.isArray(b.x) ? b.x : []).slice(0, 40).map((x) => {
      if (!isObj(x)) return null;
      const mode = x.m === 't' ? 'time' : 'reps';
      const perSide = x.sd === 1 || x.sd === true;
      const ex = exOf(x.e, { mode, perSide });
      if (!ex) return null;
      let load = null;
      if (isNum(x.kg)) load = { kg: x.kg, pair: x.pr === 1 || x.pr === true };
      else if (isNum(x.bl)) load = { bandLevel: x.bl };
      return { ex, mode, reps: mode === 'reps' ? x.n : null, sec: mode === 'time' ? x.s : null,
        sets: isNum(x.st) ? x.st : 1, restSec: isNum(x.p) ? x.p : 0, load, perSide,
        ...(Array.isArray(x.ld) ? { ladder: x.ld } : {}) };   // 2.6.0
    }).filter(Boolean);
    return { kind: b.k, format: b.f, rounds: isNum(b.r) ? b.r : 1, roundRestSec: isNum(b.rr) ? b.rr : 0, items,
      ...(isNum(b.cs) ? { capSec: b.cs } : {}) };   // 2.6.0
  }).filter(Boolean);
  return { id, name: uniqueName(cleanName(d.n) || untitled, names), note: typeof d.o === 'string' ? d.o : '',
    lang: env.lang, source: 'shared', intensity: d.i, blocks, exercises };
}

/**
 * Your workouts with a shared one added first (a new id never replaces one); unchanged when the list is full.
 * @param {object[]} list kv 'library'.workouts
 * @param {object} workout sharedWorkout()
 * @returns {{ list: object[], added: boolean }}
 */
export function addSharedWorkout(list, workout) {
  const out = Array.isArray(list) ? list.slice() : [];
  if (!isObj(workout) || isFull(out) || out.some((w) => w?.id === workout.id)) return { list: out, added: false };
  out.unshift(workout);
  return { list: out, added: true };
}

/** 2.9.2: Your own exercises are capped (kv 'library'.exercises, LIBRARY_LIMITS.exercises). */
export const OWN_EXERCISES_MAX = 50;

/** A name without case or accents. */
const foldName = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** What makes two own exercises the same one: the name (without case or accents), how it is counted, sides, kind. */
const exerciseKey = (x) => [foldName(x?.name), x?.mode === 'time' ? 'time' : 'reps', x?.perSide === true,
  x?.equip ?? 'none'].join('|');

/** Everything but the id, the language and the name: an exercise added before as "Towel row 2" is still that one. */
const exerciseBody = (x) => {
  const { id, lang, name, ...rest } = validateOwnExercise(x) ?? {};
  return JSON.stringify(rest);
};

/** The same exercise: the same key, or the same body under the name a share made unique ("Towel row 2"). */
const sameExercise = (mine, x) => {
  if (exerciseKey(mine) === exerciseKey(x)) return true;
  const a = foldName(mine?.name);
  const b = foldName(x?.name);
  return a.startsWith(`${b} `) && /^\d{1,3}$/.test(a.slice(b.length + 1)) && exerciseBody(mine) === exerciseBody(x);
};

/**
 * 2.9.2: a shared workout's own exercises join Your own exercises when it is added — deduplicated, never overwriting
 * one of the rider's own. An exercise the rider already has (the same name, without case or accents, counted the same
 * way, with the same sides and kind of equipment) is not added again: the workout points at the rider's own and
 * carries his copy. Any other is added first in the list, its name made unique ("Wall angel 2") in the list and in the
 * workout. With the list full (50), the rest stay inside the workout only, as before 2.9.2. Pure: new arrays, the
 * workout given untouched; an outcome that is no valid workout leaves everything as it was.
 * @param {unknown[]} exercises kv 'library'.exercises
 * @param {object} workout a workout about to be added (sharedWorkout(), or one inside a shared plan or session)
 * @param {{ max?: number }} [opts]
 * @returns {{ exercises: object[], workout: object, added: number, reused: number }}
 */
export function adoptOwnExercises(exercises, workout, { max = OWN_EXERCISES_MAX } = {}) {
  const mine = (Array.isArray(exercises) ? exercises : []).filter(isObj);
  const same = { exercises: mine.slice(), workout, added: 0, reused: 0 };
  const carried = Array.isArray(workout?.exercises) ? workout.exercises : [];
  if (!isObj(workout) || !carried.length) return same;
  const list = mine.slice();
  const ids = new Map();      // the workout's exercise id → the id it uses now
  const inline = new Map();   // the workout's own exercises after, by id
  let added = 0;
  let reused = 0;
  for (const raw of carried) {
    const x = validateOwnExercise(raw);
    if (!x) continue;
    const have = list.find((m) => sameExercise(m, x) && validateOwnExercise(m));
    if (have) {
      ids.set(x.id, have.id);
      inline.set(have.id, validateOwnExercise(have));
      if (!mine.includes(have)) continue;   // one the same workout brought just now
      reused += 1;
      continue;
    }
    if (list.length >= max || list.some((m) => m.id === x.id)) {
      inline.set(x.id, x);
      continue;
    }
    const own = { ...x, name: uniqueName(x.name, list.map((m) => m.name)) };
    list.unshift(own);
    inline.set(own.id, own);
    added += 1;
  }
  if (!added && !reused) return same;
  const blocks = (workout.blocks ?? []).map((b) => ({ ...b,
    items: (b.items ?? []).map((it) => (ids.has(it?.ex) ? { ...it, ex: ids.get(it.ex) } : it)) }));
  const w = validateStrengthWorkout({ ...workout, blocks, exercises: [...inline.values()] });
  if (!w) return same;
  return { exercises: list, workout: w, added, reused };
}

// ---- 2.3.4: bike workouts and plans -----------------------------------------------------------------------------------

const clampInt = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(v)));

/**
 * The envelope of a bike workout: a built-in by id, or yours as `st: [[kind, sec, offset, cadLo, cadHi], …]` (kind
 * an index of STEP_KINDS; an absolute knob level travels as an offset from your usual level `base`, so it suits the
 * friend's knob; null = the rider's choice).
 * @param {object} workout a library workout or one of yours (settings.training.custom)
 * @param {{ appVersion?: string, lang?: string, base?: number }} [opts]
 */
export function bikeEnvelope(workout, { appVersion = '', lang = 'en', base = 8 } = {}) {
  if (!isObj(workout) || typeof workout.id !== 'string') throw new ShareError('invalid');
  let d;
  if (workout.source === 'library' && LIBRARY_IDS.includes(workout.id)) {
    d = { lib: workout.id };
  } else {
    const w = validateWorkout(workout);
    if (!w) throw new ShareError('invalid');
    const { min, max } = WORKOUT_LIMITS.offset;
    d = { n: w.name, i: w.intensity, st: w.steps.map((s) => [STEP_KINDS.indexOf(s.kind), s.sec,
      isNum(s.level) ? clampInt(s.level - base, min, max) : isNum(s.offset) ? s.offset : null,
      s.cadence ? s.cadence[0] : null, s.cadence ? s.cadence[1] : null]) };
    if (w.note) d.o = w.note;
    if (w.lap) d.lp = [w.lap.km, w.lap.min];   // 2.14.2 its own laps
  }
  const env = { m: 'momentum', v: ENVELOPE_VERSION, k: 'b', a: VERSION_RE.test(appVersion) ? appVersion : '0.0.0',
    l: LANG_RE.test(lang) ? lang : 'en', d };
  assertPrivate(env);
  return env;
}

/**
 * The bike workout a read envelope adds: a new id among yours, a unique name, source 'custom', knob offsets kept (a
 * ride resolves them against the receiver's usual level), checked by validateWorkout.
 * @param {{ lib: string|null, d: object }} env readEnvelope() of kind 'b'
 * @param {{ custom?: object[], now: number, t?: (key: string) => string, untitled?: string }} opts
 *   t: strings.js t() for a built-in's name and note in the receiver's language
 */
export function sharedBikeWorkout(env, { custom = [], now, t = (k) => k, untitled = 'Workout' }) {
  const mine = Array.isArray(custom) ? custom : [];
  const id = newWorkoutId(now, mine.map((w) => w?.id));
  const names = mine.map((w) => w?.name).filter((n) => typeof n === 'string');
  let raw;
  if (env?.lib) {
    const base = libraryWorkout(env.lib, t);
    if (!base) throw new ShareError('version');
    raw = { ...base, id, source: 'custom', name: uniqueName(cleanName(base.name) || untitled, names) };
  } else {
    const d = isObj(env?.d) ? env.d : {};
    const steps = (Array.isArray(d.st) ? d.st : []).slice(0, WORKOUT_LIMITS.steps).map((s) => (Array.isArray(s) ? {
      kind: STEP_KINDS[s[0]], sec: s[1], level: null, offset: isNum(s[2]) ? s[2] : null,
      cadence: isNum(s[3]) && isNum(s[4]) ? [s[3], s[4]] : null } : null));
    raw = { id, source: 'custom', name: uniqueName(cleanName(typeof d.n === 'string' ? d.n : '') || untitled, names),
      note: typeof d.o === 'string' ? d.o : '', intensity: d.i, steps,
      lap: Array.isArray(d.lp) ? { km: d.lp[0], min: d.lp[1] } : null };
  }
  const w = validateWorkout(raw);
  if (!w || w.id !== id) throw new ShareError('invalid');
  return { ...w, source: 'custom' };
}

/**
 * Your bike workouts with a shared one added first (a new id never replaces one); unchanged when you have the most
 * Momentum keeps (WORKOUT_LIMITS.custom).
 * @param {object[]} list settings.training.custom
 * @param {object} workout sharedBikeWorkout()
 * @returns {{ list: object[], added: boolean }}
 */
export function addSharedBikeWorkout(list, workout) {
  const out = Array.isArray(list) ? list.slice() : [];
  if (!isObj(workout) || out.length >= WORKOUT_LIMITS.custom || out.some((w) => w?.id === workout.id)) {
    return { list: out, added: false };
  }
  out.unshift(workout);
  return { list: out, added: true };
}

/**
 * The envelope of a built-in training plan (by id: the friend reads it in their own language).
 * @param {string} planId
 * @param {{ appVersion?: string, lang?: string }} [opts]
 */
export function planEnvelope(planId, { appVersion = '', lang = 'en' } = {}) {
  if (!PLAN_IDS.includes(planId)) throw new ShareError('invalid');
  const env = { m: 'momentum', v: ENVELOPE_VERSION, k: 'p', a: VERSION_RE.test(appVersion) ? appVersion : '0.0.0',
    l: LANG_RE.test(lang) ? lang : 'en', d: { lib: planId } };
  assertPrivate(env);
  return env;
}

// ---- 3.3.1: a training plan of yours ------------------------------------------------------------------------------

/**
 * The envelope of one of your training plans (kv 'library'.rideplans): its name and its weeks — each ride ['e', min]
 * easy, ['s', min] steady, ['l', id] a library bike workout, ['x', i] one of your bike workouts (inline once each in
 * `x`, as kind 'b' writes it; one deleted since rides steady for its minutes, so it travels as ['s', min]). Never its
 * id, the plan you follow or your rides.
 * @param {object} plan
 * @param {{ bike?: (id: string) => object|null, appVersion?: string, lang?: string, base?: number }} [opts] bike:
 *   your bike workouts by id (settings.training.custom); base: your usual knob level (absolute levels travel as offsets)
 */
export function ridePlanEnvelope(plan, { bike = () => null, appVersion = '', lang = 'en', base = 8 } = {}) {
  const p = validateRidePlan(plan);
  if (!p) throw new ShareError('invalid');
  const x = [];
  const at = new Map();
  const w = p.weeks.map((rides) => rides.map((r) => {
    if (r.kind === 'easy') return ['e', r.min];
    if (r.kind === 'steady') return ['s', r.min];
    if (r.kind === 'library') return ['l', r.id];
    const own = bike(r.id);
    if (!isObj(own)) return ['s', r.min];
    if (!at.has(r.id)) {
      at.set(r.id, x.length);
      x.push(bikeEnvelope({ ...own, source: 'custom' }, { appVersion, lang, base }).d);
    }
    return ['x', at.get(r.id)];
  }));
  const env = { m: 'momentum', v: ENVELOPE_VERSION, k: 'p', a: VERSION_RE.test(appVersion) ? appVersion : '0.0.0',
    l: LANG_RE.test(lang) ? lang : 'en', d: { n: p.name, w, ...(x.length ? { x } : {}) } };
  assertPrivate(env);
  return env;
}

/**
 * What a read training plan of someone's own adds: the plan (a new 'tp-' id, a name unique among yours) and their bike
 * workouts in it as new bike workouts of yours (new ids and unique names, as a shared bike workout; first in
 * settings.training.custom), its rides pointing at them. Every ride must read back ('invalid' otherwise). Never touches
 * `rideplans` or `custom`.
 * @param {{ lang: string, d: object }} env readEnvelope() of kind 'p' without `lib`
 * @param {{ rideplans?: object[], custom?: object[], now: number, t?: (key: string) => string, untitled?: string,
 *   planUntitled?: string }} opts
 * @returns {{ plan: object, bikes: object[] }}
 */
export function sharedRidePlan(env, { rideplans = [], custom = [], now, t = (k) => k, untitled = 'Workout',
  planUntitled = 'Plan' } = {}) {
  const d = isObj(env?.d) ? env.d : {};
  let mine = Array.isArray(custom) ? [...custom] : [];
  const bikes = [];
  for (const bd of Array.isArray(d.x) ? d.x.slice(0, WORKOUT_LIMITS.custom) : []) {
    const b = sharedBikeWorkout({ lib: null, d: bd }, { custom: mine, now, t, untitled });
    bikes.push(b);
    mine = [b, ...mine];
  }
  const ride = (r) => {
    if (!Array.isArray(r)) return null;
    if (r[0] === 'e' || r[0] === 's') return isNum(r[1]) ? { kind: r[0] === 'e' ? 'easy' : 'steady', min: r[1] } : null;
    if (r[0] === 'l') return LIBRARY_IDS.includes(r[1]) ? { kind: 'library', id: r[1] } : null;
    if (r[0] === 'x' && Number.isInteger(r[1]) && bikes[r[1]]) {
      return { kind: 'mine', id: bikes[r[1]].id, min: Math.round(workoutSec(bikes[r[1]]) / 60) };
    }
    return null;
  };
  const weeks = (Array.isArray(d.w) ? d.w : []).map((wk) => (Array.isArray(wk) ? wk.map(ride) : [null]));
  const list = Array.isArray(rideplans) ? rideplans : [];
  const plan = validateRidePlan({ id: newRidePlanId(now, list.map((x) => x?.id)), weeks, from: null,
    name: uniquePlanName(cleanPlanName(typeof d.n === 'string' ? d.n : '') || planUntitled,
      list.map((x) => x?.name).filter((n) => typeof n === 'string')),
    createdAt: now, updatedAt: now });
  const same = plan && plan.weeks.length === weeks.length && weeks.every((wk, i) => wk.every(Boolean)
    && plan.weeks[i].length === wk.length);
  if (!same || weeks.length > OWN_PLAN_LIMITS.maxWeeks) throw new ShareError('invalid');
  return { plan, bikes };
}

// ---- 2.4.1: a plan of your own --------------------------------------------------------------------------------------

/**
 * The envelope of one of your plans (kv 'library'.plans): its name and entries — a built-in workout by id, a ride by
 * its seconds, your own strength and bike workouts written inline once each (as kinds 'w' and 'b' write them) — each
 * with its rule as [start, freq, every, 'MO,TH', monthBy, end, until, count]. A workout deleted since is left out.
 * @param {object} plan
 * @param {{ strength?: (id: string) => object|null, bike?: (id: string) => object|null, appVersion?: string,
 *   lang?: string, equipment?: object|null, base?: number }} [opts] strength / bike: your workouts by id
 */
export function myPlanEnvelope(plan, { strength = () => null, bike = () => null, session = () => null,
  outdoor = () => null, appVersion = '', lang = 'en', equipment = null, base = 8 } = {}) {
  const p = validatePlan(plan);
  if (!p) throw new ShareError('invalid');
  const enc = whatEncoder({ strength, bike, session, outdoor, appVersion, lang, equipment, base });
  const e = [];
  for (const entry of p.entries) {
    const r = entry.rule;
    const one = enc.one(entry.what);
    if (one) {
      e.push({ ...one, r: [r.start, r.freq, r.every, r.days.join(','), r.monthBy, r.end, r.until, r.count],
        ...(entry.more ? { mo: entry.more } : {}) });
    }
  }
  if (!e.length) throw new ShareError('invalid');
  const env = { m: 'momentum', v: ENVELOPE_VERSION, k: 'm', a: VERSION_RE.test(appVersion) ? appVersion : '0.0.0',
    l: LANG_RE.test(lang) ? lang : 'en', d: { n: p.name, e, ...enc.pools() } };
  assertPrivate(env);
  return env;
}

/**
 * A session's envelope (2.4.4, kind 's'): its name and its parts as a plan's entries without rules — built-ins by id,
 * a ride its seconds, your own strength and bike workouts inline once each. A session with fewer than 2 parts left
 * (a workout deleted since) is refused ('invalid').
 * @param {object} combo kv 'library'.combos entry
 * @param {{ strength?: (id: string) => object|null, bike?: (id: string) => object|null, appVersion?: string,
 *   lang?: string, equipment?: object|null, base?: number }} [opts]
 */
export function comboEnvelope(combo, { strength = () => null, bike = () => null, outdoor = () => null, appVersion = '',
  lang = 'en', equipment = null, base = 8 } = {}) {
  const parts = Array.isArray(combo?.parts) ? combo.parts : [];
  const enc = whatEncoder({ strength, bike, outdoor, appVersion, lang, equipment, base });
  if (parts.filter((p) => enc.can(p)).length < COMBO_LIMITS.minParts) throw new ShareError('invalid');
  const e = parts.map((p) => enc.one(p)).filter(Boolean);
  const env = { m: 'momentum', v: ENVELOPE_VERSION, k: 's', a: VERSION_RE.test(appVersion) ? appVersion : '0.0.0',
    l: LANG_RE.test(lang) ? lang : 'en', d: { n: cleanPlanName(combo?.name), e, ...enc.pools() } };
  assertPrivate(env);
  return env;
}

/**
 * Writes WHATs (plan entries, session parts) as entries: { t: 'r', s } a ride · { t: 's', id } a built-in strength
 * workout · { t: 'w', i } yours (inline in `w`) · { t: 'b', id } a built-in bike workout · { t: 'x', i } yours (in `x`)
 * · { t: 'c', i } a session of yours (in `c`, plans only; its parts index the same `w` and `x`) · 2.16.0
 * { t: 'o', id: sport, s } a walk, run or ride outside (session parts only; 3.1.1 `i`: its outdoor workout in `y`) ·
 * 3.1.1 { t: 'y', i } an outdoor workout (a plan's entry; in `y`: a ready-made one by id, yours inline).
 */
function whatEncoder({ strength, bike, session = () => null, outdoor = () => null, appVersion, lang, equipment, base }) {
  const w = [];
  const x = [];
  const c = [];
  const y = [];
  const at = { w: new Map(), x: new Map(), c: new Map(), y: new Map() };
  const outdoorOf = (id) => (typeof id === 'string' ? outdoor(id) ?? readyOutdoorById(id) : null);
  const outdoorIndex = (id) => {   // 3.1.1: the outdoor workout's place in `y` (written once)
    const ow = outdoorOf(id);
    if (!ow) return null;
    if (!at.y.has(id)) {
      at.y.set(id, y.length);
      y.push(outdoorBody(ow));
    }
    return at.y.get(id);
  };
  const can = (what) => what?.type === 'ride' || !!validateOutdoorPart(what)
    || (what?.type === 'outdoor' && !!outdoorOf(what.id))
    || (what?.type === 'strength' && (!!strengthWorkoutById(what.id) || !!strength(what.id)))
    || (what?.type === 'bike' && (LIBRARY_IDS.includes(what.id) || !!bike(what.id)));
  const one = (what, inSession = false) => {
    if (what?.type === 'ride') return { t: 'r', s: what.sec };
    if (what?.type === 'outdoor') {
      const o = validateOutdoorPart(what);
      if (o) {
        const i = o.wid ? outdoorIndex(o.wid) : null;
        return i === null ? { t: 'o', id: o.sport, s: o.sec } : { t: 'o', id: o.sport, s: o.sec, i };
      }
      const i = outdoorIndex(what.id);   // 3.1.1: a plan's outdoor workout
      return i === null ? null : { t: 'y', i };
    }
    if (what?.type === 'strength' && strengthWorkoutById(what.id)) return { t: 's', id: what.id };
    if (what?.type === 'strength') {
      const own = strength(what.id);
      if (!own) return null;
      if (!at.w.has(what.id)) {
        at.w.set(what.id, w.length);
        w.push(workoutEnvelope(own, { appVersion, lang: own.lang ?? lang, equipment }).d);
      }
      return { t: 'w', i: at.w.get(what.id) };
    }
    if (what?.type === 'bike' && LIBRARY_IDS.includes(what.id)) return { t: 'b', id: what.id };
    if (what?.type === 'bike') {
      const own = bike(what.id);
      if (!own) return null;
      if (!at.x.has(what.id)) {
        at.x.set(what.id, x.length);
        x.push(bikeEnvelope({ ...own, source: 'custom' }, { appVersion, lang, base }).d);
      }
      return { t: 'x', i: at.x.get(what.id) };
    }
    if (what?.type === 'session' && !inSession) {
      const own = session(what.id);
      const parts = Array.isArray(own?.parts) ? own.parts : [];
      if (parts.filter(can).length < COMBO_LIMITS.minParts) return null;
      if (!at.c.has(what.id)) {
        at.c.set(what.id, c.length);
        c.push({ n: cleanPlanName(own.name), e: parts.map((p) => one(p, true)).filter(Boolean) });
      }
      return { t: 'c', i: at.c.get(what.id) };
    }
    return null;
  };
  return {
    can,
    one,
    pools: () => ({ ...(w.length ? { w } : {}), ...(x.length ? { x } : {}), ...(c.length ? { c } : {}),
      ...(y.length ? { y } : {}) }),
  };
}

/** The sender's own workouts of a plan or session envelope as new workouts of the receiver's (2.4.1, 2.4.4). */
function inlineWorkouts(env, { library, custom, now, lang, t, nameOf, noteOf, untitled }) {
  const d = isObj(env?.d) ? env.d : {};
  let lib = { ...(isObj(library) ? library : {}), workouts: [...(library?.workouts ?? [])] };
  const workouts = [];
  for (const wd of Array.isArray(d.w) ? d.w : []) {
    const w = sharedWorkout({ lib: null, lang: env?.lang ?? 'en', d: wd }, { library: lib, now, lang, nameOf, noteOf,
      untitled });
    workouts.push(w);
    lib = { ...lib, workouts: [w, ...lib.workouts] };
  }
  let mine = Array.isArray(custom) ? [...custom] : [];
  const bikes = [];
  for (const bd of Array.isArray(d.x) ? d.x : []) {
    const b = sharedBikeWorkout({ lib: null, d: bd }, { custom: mine, now, t, untitled });
    bikes.push(b);
    mine = [b, ...mine];
  }
  // 3.1.1: the outdoor workouts — a ready-made one points at its own id, yours become new workouts of the receiver's
  let ownO = Array.isArray(library?.outdoor) ? [...library.outdoor] : [];
  const outdoors = [];
  const newOutdoor = [];
  for (const od of Array.isArray(d.y) ? d.y : []) {
    if (typeof od?.lib === 'string') {
      if (!readyOutdoorById(od.lib)) throw new ShareError('version');
      outdoors.push({ id: od.lib });
      continue;
    }
    const o = outdoorFromBody(od, { own: ownO, now, t, untitled });
    outdoors.push(o);
    newOutdoor.push(o);
    ownO = [o, ...ownO];
  }
  return { workouts, bikes, outdoors, newOutdoor };
}

/** The WHAT of one shared entry or part (null when it points nowhere); an outdoor part (2.16.0) only in a session. */
function whatOfEntry(e, { workouts, bikes, sessions = [], outdoors = [] }, { part = false } = {}) {
  if (e?.t === 'o') {   // 3.1.1: with `i`, the outdoor workout it follows
    const wid = Number.isInteger(e.i) && outdoors[e.i] ? outdoors[e.i].id : null;
    return part ? validateOutdoorPart({ type: 'outdoor', sport: e.id, sec: e.s, ...(wid ? { wid } : {}) }) : null;
  }
  if (e?.t === 'y') {   // 3.1.1: a plan's outdoor workout
    return !part && Number.isInteger(e.i) && outdoors[e.i] ? { type: 'outdoor', id: outdoors[e.i].id } : null;
  }
  if (e?.t === 's') return { type: 'strength', id: e.id };
  if (e?.t === 'w' && Number.isInteger(e.i) && workouts[e.i]) return { type: 'strength', id: workouts[e.i].id };
  if (e?.t === 'r') return { type: 'ride', sec: e.s };
  if (e?.t === 'b') return { type: 'bike', id: e.id };
  if (e?.t === 'x' && Number.isInteger(e.i) && bikes[e.i]) return { type: 'bike', id: bikes[e.i].id };
  if (e?.t === 'c' && Number.isInteger(e.i) && sessions[e.i]) return { type: 'session', id: sessions[e.i].id };
  return null;
}

/** New sessions of the receiver's from session bodies `{ n, e }` (new ids, names unique among theirs). */
function sharedSessions(bodies, { combos = [], now, pools, untitled }) {
  const taken = combos.map((c) => c?.id).filter(Boolean);
  const names = combos.map((c) => c?.name).filter((n) => typeof n === 'string');
  const out = [];
  for (const body of Array.isArray(bodies) ? bodies : []) {
    const list = Array.isArray(body?.e) ? body.e : [];
    const parts = list.map((e) => whatOfEntry(e, pools, { part: true })).filter(Boolean);
    if (parts.length !== list.length || parts.length < COMBO_LIMITS.minParts) throw new ShareError('invalid');
    const combo = newCombo({ now: now + out.length, name: cleanPlanName(body.n) || untitled, parts, taken, names });
    if (!combo || combo.parts.length !== parts.length) throw new ShareError('invalid');
    taken.push(combo.id);
    names.push(combo.name);
    out.push(combo);
  }
  return out;
}

/**
 * What a read session envelope adds (2.4.4): the session (a new id, a name unique among yours) and the sender's own
 * workouts in it as new workouts of yours, its parts pointing at them. Never touches `library` or `custom`.
 * @param {{ lang: string, d: object }} env readEnvelope() of kind 's'
 * @param {{ library?: object|null, custom?: object[], now: number, lang?: string, t?: Function,
 *   nameOf?: (id: string) => string, noteOf?: (id: string) => string, untitled?: string, comboUntitled?: string }} opts
 * @returns {{ combo: object, workouts: object[], bikes: object[] }}
 */
export function sharedCombo(env, { library = null, custom = [], now, lang = 'en', t = (k) => k, nameOf = (id) => id,
  noteOf = () => '', untitled = 'Workout', comboUntitled = 'Session' } = {}) {
  const pools = inlineWorkouts(env, { library, custom, now, lang, t, nameOf, noteOf, untitled });
  const [combo] = sharedSessions([{ n: env?.d?.n, e: env?.d?.e }], { combos: library?.combos ?? [], now, pools,
    untitled: comboUntitled });
  return { combo, ...pools };
}

/**
 * What a read plan envelope adds: the plan (a new id, a name unique among yours, switched on) and the sender's own
 * workouts in it as new workouts of yours (new ids and unique names, as a shared workout; strength first in kv
 * 'library'.workouts, bike first in settings.training.custom), the plan's entries pointing at them. Never touches
 * `library` or `custom`.
 * @param {{ lang: string, d: object }} env readEnvelope() of kind 'm'
 * @param {{ library?: object|null, custom?: object[], now: number, lang?: string, t?: Function,
 *   nameOf?: (id: string) => string, noteOf?: (id: string) => string, untitled?: string, planUntitled?: string }} opts
 * @returns {{ plan: object, workouts: object[], bikes: object[] }}
 */
export function sharedMyPlan(env, { library = null, custom = [], now, lang = 'en', t = (k) => k, nameOf = (id) => id,
  noteOf = () => '', untitled = 'Workout', planUntitled = 'Plan', comboUntitled = 'Session' } = {}) {
  const d = isObj(env?.d) ? env.d : {};
  const pools = inlineWorkouts(env, { library, custom, now, lang, t, nameOf, noteOf, untitled });
  const { workouts, bikes, outdoors, newOutdoor } = pools;
  // 2.4.4: the plan's sessions, new sessions of yours (an older app leaves `c` and its entries out)
  const sessions = sharedSessions(d.c, { combos: library?.combos ?? [], now, pools, untitled: comboUntitled });
  const entries = [];
  for (const e of Array.isArray(d.e) ? d.e : []) {
    const r = Array.isArray(e?.r) ? e.r : [];
    const rule = validateRule({ start: r[0], freq: r[1], every: r[2], days: typeof r[3] === 'string' ? r[3].split(',') : [],
      monthBy: r[4], end: r[5], until: r[6], count: r[7] });
    const what = whatOfEntry(e, { workouts, bikes, sessions, outdoors });
    if (rule && what) entries.push({ id: `e${entries.length + 1}`, what, rule, ...(e.mo ? { more: e.mo } : {}) });
  }
  const plans = Array.isArray(library?.plans) ? library.plans : [];
  const plan = validatePlan({ id: newPlanId(now, plans.map((p) => p?.id)), entries, paused: false,
    name: uniquePlanName(cleanPlanName(d.n) || planUntitled, plans.map((p) => p?.name).filter((n) => typeof n === 'string')),
    createdAt: now, updatedAt: now });
  if (!plan || plan.entries.length !== entries.length || !entries.length) throw new ShareError('invalid');
  return { plan, workouts, bikes, sessions, newOutdoor };
}

// ---- 3.1.1: outdoor workouts -------------------------------------------------------------------------------------

const READY_OUTDOOR_IDS = Object.freeze(READY_OUTDOOR.map((w) => w.id));

/**
 * An outdoor workout's body: a ready-made one by id (the friend reads it in their own language), yours as its name, its
 * sport and its steps `[effort, sec, m, hr, pace, kmh]` (effort an index of EFFORTS; numbers or null). Never an id.
 * @param {object} workout
 */
export function outdoorBody(workout) {
  if (!isObj(workout) || typeof workout.id !== 'string') throw new ShareError('invalid');
  if (workout.source === 'library' && READY_OUTDOOR_IDS.includes(workout.id)) return { lib: workout.id };
  const w = validateOutdoorWorkout(workout);
  if (!w) throw new ShareError('invalid');
  return { n: w.name, sp: w.sport, st: w.steps.map((s) => [EFFORTS.indexOf(s.effort), s.sec, s.m, s.hr, s.pace, s.kmh]) };
}

function outdoorBodyOk(d) {
  if (!isObj(d) || !Object.keys(d).every((k) => ENVELOPE_KEYS.o.includes(k))) return false;
  if (d.lib !== undefined) return typeof d.lib === 'string' && Object.keys(d).length === 1;
  return (d.n === undefined || typeof d.n === 'string') && (d.sp === undefined || typeof d.sp === 'string')
    && Array.isArray(d.st) && d.st.length > 0
    && d.st.every((s) => Array.isArray(s) && s.length === 6 && s.every((v) => v === null || isNum(v)));
}

/**
 * The envelope of an outdoor workout (3.1.1, kind 'o').
 * @param {object} workout a ready-made one (READY_OUTDOOR) or yours (kv 'library'.outdoor)
 * @param {{ appVersion?: string, lang?: string }} [opts]
 */
export function outdoorEnvelope(workout, { appVersion = '', lang = 'en' } = {}) {
  const env = { ...head('o', appVersion, lang), d: outdoorBody(workout) };
  assertPrivate(env);
  return env;
}

/** A new outdoor workout of the receiver's from a body: a new id among theirs, a unique name, source 'custom'. */
function outdoorFromBody(d, { own = [], now, t = (k) => k, untitled = 'Workout' }) {
  const mine = Array.isArray(own) ? own : [];
  const id = newOutdoorId(mine.map((w) => w?.id), now);
  const names = mine.map((w) => w?.name).filter((n) => typeof n === 'string');
  let raw;
  if (typeof d?.lib === 'string') {
    const base = readyOutdoorById(d.lib);
    if (!base) throw new ShareError('version');
    raw = { ...base, id, source: 'custom', name: uniqueName(cleanName(t(base.name)) || untitled, names),
      steps: base.steps.map((s) => ({ ...s })) };
  } else {
    const steps = (Array.isArray(d?.st) ? d.st : []).slice(0, OUTDOOR_WORKOUT_LIMITS.steps).map((s) => (Array.isArray(s)
      ? { effort: EFFORTS[s[0]], sec: s[1], m: s[2], hr: s[3], pace: s[4], kmh: s[5] } : null));
    raw = { id, source: 'custom', sport: d?.sp, steps,
      name: uniqueName(cleanName(typeof d?.n === 'string' ? d.n : '') || untitled, names) };
  }
  const w = validateOutdoorWorkout(raw);
  if (!w || w.id !== id) throw new ShareError('invalid');
  return w;
}

/**
 * The outdoor workout a read envelope adds: a new one of yours (a ready-made one too: a copy you may change).
 * @param {{ lib: string|null, d: object }} env readEnvelope() of kind 'o'
 * @param {{ own?: object[], now: number, t?: (key: string) => string, untitled?: string }} opts own: kv 'library'.outdoor
 */
export function sharedOutdoorWorkout(env, { own = [], now, t = (k) => k, untitled = 'Workout' }) {
  return outdoorFromBody(env?.lib ? { lib: env.lib } : env?.d, { own, now, t, untitled });
}

/**
 * Your outdoor workouts with a shared one added first (a new id never replaces one); unchanged when you have 30.
 * @param {object[]} list kv 'library'.outdoor
 * @param {object} workout sharedOutdoorWorkout()
 * @returns {{ list: object[], added: boolean }}
 */
export function addSharedOutdoorWorkout(list, workout) {
  const out = Array.isArray(list) ? list.slice() : [];
  if (!isObj(workout) || out.length >= OUTDOOR_WORKOUT_LIMITS.own || out.some((w) => w?.id === workout.id)) {
    return { list: out, added: false };
  }
  out.unshift(workout);
  return { list: out, added: true };
}

// ---- 2.10.2 share what you did ------------------------------------------------------------------------------------

/**
 * An envelope without any weight: every exercise's load in kg (`kg`, and its pair flag `pr`) taken out, at any depth
 * (a workout, the workouts of a session). Bands stay (a level, not a weight). A result shared never says what you
 * lift. A fresh copy; the envelope given is not changed.
 * @param {object} env
 * @returns {object}
 */
export function withoutWeights(env) {
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!isObj(v)) return v;
    const out = {};
    for (const [k, x] of Object.entries(v)) if (k !== 'kg' && k !== 'pr') out[k] = walk(x);
    return out;
  };
  return walk(env);
}

// ---- 2.10.4 what was done, inside a result link ----------------------------------------------------------------------

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * What was done, as a result link carries it (`x`), checked and cleaned — or null. `k` 'ride' (moving time, distance,
 * average power, calories), 'str' (moving time, exercises, reps, sets, rows `[exercise, 'r'|'t', values]`: a value is a
 * number, a pair [left, right] or null for a skipped set; the exercise a catalogue id or a name), 'plan' (rides done
 * of planned, and per week), 3.4 'ses' (a session: moving time, calories, parts `ps` [its place in the session 0–7,
 * 'r' ride | 'w' workout | 'o' outside, moving s, distance m or null], in order); `t` the day ('2026-12-03'); `hr` an
 * average heart rate only when the sender ticked it.
 * Never a weight. Unknown keys are dropped.
 * @param {unknown} x
 * @returns {object|null}
 */
export function validateDone(x) {
  if (!isObj(x) || !['ride', 'str', 'plan', 'ses'].includes(x.k) || typeof x.t !== 'string' || !DAY_RE.test(x.t)) return null;
  const C = DONE_CAPS;
  const int = (v, max) => (isNum(v) && v >= 0 && v <= max ? Math.round(v) : undefined);
  const out = { k: x.k, t: x.t };
  const put = (key, v) => { if (v !== undefined) out[key] = v; };
  if (x.k === 'plan') {
    put('pd', int(x.pd, 1000));
    put('pt', int(x.pt, 1000));
    if (out.pd === undefined || out.pt === undefined || out.pd > out.pt) return null;
    if (Array.isArray(x.wk)) {
      const wk = x.wk.slice(0, C.weeks).filter((w) => Array.isArray(w) && w.length === 2)
        .map(([d, p]) => [int(d, 100), int(p, 100)]).filter(([d, p]) => d !== undefined && p !== undefined && d <= p);
      if (wk.length) out.wk = wk;
    }
    return out;
  }
  put('ms', int(x.ms, C.sec));
  if (out.ms === undefined) return null;
  put('hr', isNum(x.hr) && x.hr >= 30 && x.hr <= 240 ? Math.round(x.hr) : undefined);
  if (x.k === 'ride') {
    put('dm', int(x.dm, 1_000_000));
    put('w', int(x.w, 2000));
    put('kc', int(x.kc, 20_000));
    return out;
  }
  if (x.k === 'ses') {   // 3.4: a session's parts, each [its place, kind, moving s, distance m or null]
    put('kc', int(x.kc, 20_000));
    const ps = (Array.isArray(x.ps) ? x.ps : []).slice(0, C.parts)
      .filter((p) => Array.isArray(p) && p.length === 4 && Number.isInteger(p[0]) && p[0] >= 0 && p[0] < C.parts
        && ['r', 'w', 'o'].includes(p[1]) && int(p[2], C.sec) !== undefined)
      .map(([i, k, s, dm]) => [i, k, int(s, C.sec), k === 'w' ? null : int(dm, 1_000_000) ?? null]);
    if (!ps.length) return null;
    out.ps = ps;
    return out;
  }
  put('n', int(x.n, C.rows));
  put('rp', int(x.rp, C.count));
  put('st', int(x.st, C.count));
  if (Array.isArray(x.ex)) {
    const one = (v) => (v === null ? null : int(v, C.sec));
    const ex = x.ex.slice(0, C.rows).filter((r) => Array.isArray(r) && r.length === 3 && typeof r[0] === 'string'
      && r[0].trim() && r[0].length <= C.name && (r[1] === 'r' || r[1] === 't') && Array.isArray(r[2]))
      .map(([e, m, vals]) => [e.trim(), m, vals.slice(0, C.sets).map((v) => (Array.isArray(v) && v.length === 2
        ? [one(v[0]) ?? null, one(v[1]) ?? null] : one(v) ?? null))]);
    if (ex.length) out.ex = ex;
  }
  return out;
}

/**
 * An envelope with what was done added (`x`, validateDone), checked again by the privacy guard.
 * @param {object} env a workout's, a session's or a plan's envelope
 * @param {object} done
 * @returns {object}
 */
export function withDone(env, done) {
  const x = validateDone(done);
  if (!x) return env;
  const out = { ...env, x };
  assertPrivate(out);
  return out;
}

/**
 * A day as a result link says it: the local date of `ms` ('2026-12-03').
 * @param {number} ms
 * @returns {string}
 */
export function doneDay(ms) {
  const d = new Date(isNum(ms) ? ms : Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
