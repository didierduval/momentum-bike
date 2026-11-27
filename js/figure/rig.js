// The figure rig (2.0; ARCHITECTURE §10 D37, PLAN §8.1): our own exercise figures, drawn in code. A side-view
// mannequin posed by joint angles — forward kinematics from the hip, optional 2-bone IK for wrists and ankles, a pin
// that glues one body point to the world (a heel, the toes, the upper back), keys interpolated per channel by a
// periodic monotone cubic (smooth, no overshoot, holds stay still, seamless loop) and a few props — drawn as tapered
// SVG capsules classed for CSS custom properties, so one drawing serves both themes. S0 copied it from the prototype
// (figure-proto/rig.js) unchanged but for three things: an ES module; the player loop (mount) left to js/ui/figure.js;
// the view-box override renamed `box`, since `view` is the projection. F4 adds the front view, the torso twist and the
// chair, wall and bench. Pure: no DOM, no timers — it builds path data and markup strings (runs in Node for checks).
// World: y up, floor y = 0, standing figure about 99 tall, facing +x. Angles in degrees. Joint signs: + is flexion
// (hip / shoulder: limb forward, knee: shin back, elbow: forearm forward, ankle: toes up, spine / neck: bend forward).
// abs.<segment> sets a segment's world direction instead of its joint angle.

/**
 * A pose: joint channels (degrees) and placement. Every channel exists once per key after `norm` (shorthands
 * expand: `hip` → hipN + hipF, `abs.foot` → footN + footF, `ik.leg` → legN + legF; N = near side, F = far side).
 * @typedef {{
 *   x?: number, y?: number,                 // the hip's world position (before the pin)
 *   trunk?: number, spine?: number, neck?: number,
 *   pin?: [string, number, number]|null,    // [body point, world x, world y]: the whole body moves so it sits there
 *   hands?: 'fist'|'flat', handsN?: 'fist'|'flat', handsF?: 'fist'|'flat',
 *   hip?: number, knee?: number, ankle?: number, sh?: number, el?: number, wr?: number,   // + hipN, hipF, …
 *   abs?: Record<string, number>,           // thigh shin foot uarm farm hand (+N / F): a world direction
 *   ik?: Record<string, [number, number]>,  // arm, leg (+N / F): a world target for the wrist / ankle
 *   headRest?: number,                      // lying: the head rests on the surface at this y
 * }} Pose
 * A pose definition — THE FORMAT THE FIGURE HELPERS WRITE (js/figure/poses-*.js), frozen for 2.x (PLAN §1.1). No
 * names, tips or other copy (those are `ex.<id>.*` keys) and no form checks (those live in tests/figure-checks*.mjs).
 * @typedef {{
 *   id: string,                             // the figure id (the catalogue's `fig`)
 *   view?: 'side'|'front',                  // the projection: 'side' (default); 'front' arrives with F4
 *   dur?: number,                           // ms per loop at the reference tempo (the player re-times it)
 *   base?: Pose,                            // what every key starts from (defaults for every channel the keys move)
 *   keys: [number, Pose][],                 // [u in [0, 1), partial pose], u ascending
 *   focus?: string[],                       // segments in the brand gradient: 'thigh', 'shinN', 'chest', 'head' …
 *   far?: [number, number],                 // the far-side limbs' shift (a slight 3/4 view; default [4.5, 1.4])
 *   farArm?: [number, number],              // the far arm's own shift (0 when both hands hold one object)
 *   props?: object[],                       // { type: 'floor'|'shadow'|'mat'|'post'|'band'|'kettlebell'|'dumbbell',
 *                                           //   z?: layer, …type fields } (PROPS below)
 *   order?: string[],                       // layer order (default DEFAULT_ORDER)
 *   minH?: number,                          // the view box's least height
 *   box?: [number, number, number, number], // a fixed view box [left, bottom, width, height] instead of fit()
 *   mass?: { kettlebell?: number, dumbbells?: number },   // carried weight as a body fraction (balance checks)
 * }} PoseDef
 */

/** The fields a pose definition may have (PoseDef). */
export const POSE_FIELDS = Object.freeze(['id', 'view', 'dur', 'base', 'keys', 'focus', 'far', 'farArm', 'props',
  'order', 'minH', 'box', 'mass']);

/** Layers, back to front, when a definition has no `order`. */
export const DEFAULT_ORDER = Object.freeze(['back', 'farArm', 'farLeg', 'torso', 'head', 'nearLeg', 'mid', 'nearArm',
  'front']);

const RAD = Math.PI / 180;
const cs = (a) => Math.cos(a * RAD), sn = (a) => Math.sin(a * RAD);
const at = (p, a, l) => [p[0] + cs(a) * l, p[1] + sn(a) * l];
const loc = (p, a, x, y) => [p[0] + cs(a) * x - sn(a) * y, p[1] + sn(a) * x + cs(a) * y]; // x along a, y to its left
const angTo = (p, q) => Math.atan2(q[1] - p[1], q[0] - p[0]) / RAD;
const dist = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
const wrap = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const r1 = (v) => Math.round(v * 10) / 10;
const pt = (p) => r1(p[0]) + ' ' + r1(-p[1]); // world (y up) to SVG (y down)

/** Proportions (units) and capsule radii [proximal, distal]. */
export const B = Object.freeze({
  lumbar: 13, thorax: 17, neck: 10.6, headR: 7, uarm: 17.5, farm: 14.5, fist: 3.3, thigh: 24, shin: 24,
  rUarm: Object.freeze([3.9, 3.1]), rFarm: Object.freeze([3.1, 2.5]), rThigh: Object.freeze([5.9, 4.2]),
  rShin: Object.freeze([4.2, 2.9]), rNeck: 2.9,
  rPelvis: 7.3, rWaist: 7.62, rChest: 7.9, rHeel: 2.6, rToe: 1.7, rPalm: 2.6, rFingers: 2.0, palm: 7.6,
});
/** Foot points in the foot frame (x along the foot, y up from its sole line through the ankle at 0,0). */
export const FOOT = Object.freeze({
  heelC: Object.freeze([-1.4, -1.0]), toeC: Object.freeze([9.6, -1.9]), heel: Object.freeze([-1.4, -3.6]),
  ball: Object.freeze([7.4, -3.6]), tip: Object.freeze([11.3, -1.9]),
});
const SIDES = ['N', 'F'];
const JOINTS = ['hip', 'knee', 'ankle', 'sh', 'el', 'wr'];
const SEGS = ['thigh', 'shin', 'foot', 'uarm', 'farm', 'hand'];

// ── geometry ───────────────────────────────────────────────────────────────────────────────────────────────
// Every closed shape winds clockwise on screen, so overlapping parts of one path union under nonzero fill.
const circle = (c, r) => `M${r1(c[0] - r)} ${r1(-c[1])}a${r1(r)} ${r1(r)} 0 1 1 ${r1(2 * r)} 0a${r1(r)} ${r1(r)} 0 1 1 ${r1(-2 * r)} 0Z`;
function rrect(c, a, w, h, r) { // rounded rectangle centred on c, w along world angle a
  const p = (x, y) => pt(loc(c, a, x, y)), x = w / 2 - r, y = h / 2 - r, R = `A${r1(r)} ${r1(r)} 0 0 1 `;
  return `M${p(-x, h / 2)}L${p(x, h / 2)}${R}${p(w / 2, y)}L${p(w / 2, -y)}${R}${p(x, -h / 2)}L${p(-x, -h / 2)}${R}` +
    `${p(-w / 2, -y)}L${p(-w / 2, y)}${R}${p(-x, h / 2)}Z`;
}
function capsule(a, ra, b, rb) { // tapered capsule: hull of circle (a, ra) and circle (b, rb)
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
  if (d <= Math.abs(ra - rb) + 0.05) return circle(ra >= rb ? a : b, Math.max(ra, rb));
  const ux = dx / d, uy = dy / d, c = (ra - rb) / d, s = Math.sqrt(1 - c * c);
  const e1 = [c * ux - s * uy, c * uy + s * ux], e2 = [c * ux + s * uy, c * uy - s * ux];
  const P = (o, r, e) => [o[0] + r * e[0], o[1] + r * e[1]];
  return `M${pt(P(a, ra, e1))}L${pt(P(b, rb, e1))}A${r1(rb)} ${r1(rb)} 0 ${c < 0 ? 1 : 0} 1 ${pt(P(b, rb, e2))}` +
    `L${pt(P(a, ra, e2))}A${r1(ra)} ${r1(ra)} 0 ${c > 0 ? 1 : 0} 1 ${pt(P(a, ra, e1))}Z`;
}
function ellipse(c, rx, ry, a) { // rx along world angle a
  const p = at(c, a, rx), q = at(c, a, -rx), h = `A${r1(rx)} ${r1(ry)} ${r1(-a)} 1 1 `;
  return `M${pt(p)}${h}${pt(q)}${h}${pt(p)}Z`;
}
function ik2(p, t, a, b, sign) { // 2-bone IK; sign +1 bends like an elbow, -1 like a knee
  const d = Math.min(a + b - 1e-4, Math.max(Math.abs(a - b) + 1e-4, dist(p, t)));
  const base = angTo(p, t), end = at(p, base, d);
  const al = Math.acos(Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d)))) / RAD;
  for (const g of [1, -1]) {
    const u = base + g * al, l = angTo(at(p, u, a), end);
    if (sign * wrap(l - u) >= -1e-6) return [u, l];
  }
  return [base, base];
}

// ── poses ──────────────────────────────────────────────────────────────────────────────────────────────────
const isObj = (o) => o && typeof o === 'object' && !Array.isArray(o);

/**
 * Deep merge of two poses (b wins; nested objects merged).
 * @param {Pose} a @param {Pose} b @returns {Pose}
 */
export function merge(a, b) {
  const o = { ...a };
  for (const k in b) o[k] = isObj(a[k]) && isObj(b[k]) ? merge(a[k], b[k]) : b[k];
  return o;
}

/**
 * Expand a pose's shorthands: hip -> hipN + hipF, abs.foot -> footN + footF, ik.leg -> legN + legF.
 * @param {Pose} p @returns {object}
 */
export function norm(p) {
  const q = { x: 0, y: 0, trunk: 90, spine: 0, neck: 0, pin: null, hands: 'fist', ...p, abs: {}, ik: {} };
  for (const j of JOINTS) for (const s of SIDES) if (q[j + s] === undefined) q[j + s] = p[j] ?? 0;
  for (const g of SEGS) for (const s of SIDES) {
    const v = p.abs?.[g + s] ?? p.abs?.[g];
    if (v !== undefined) q.abs[g + s] = v;
  }
  for (const l of ['arm', 'leg']) for (const s of SIDES) {
    const v = p.ik?.[l + s] ?? p.ik?.[l];
    if (v) q.ik[l + s] = v;
  }
  for (const j of JOINTS) delete q[j];
  return q;
}

/**
 * Solve a normalised pose: body points P, segment directions A and joint angles J (read back, for checks).
 * @param {object} q norm(pose)
 * @returns {{ P: Record<string, [number, number]>, A: Record<string, number>, J: Record<string, number>, q: object }}
 */
export function solve(q) {
  const P = {}, A = {}, J = {};
  const tr = q.trunk, up = tr - q.spine, hd = up - q.neck, abs = q.abs, ik = q.ik;
  Object.assign(A, { trunk: tr, up, head: hd });
  P.hip = [q.x, q.y];
  P.waist = at(P.hip, tr, B.lumbar);
  P.sho = at(P.waist, up, B.thorax);
  P.head = at(P.sho, hd, B.neck);
  P.crown = at(P.head, hd, B.headR);
  P.pelvisC = loc(P.hip, tr, 0.8, 1.0);
  P.waistC = loc(P.waist, tr, 0, -0.28); // on the pelvis-chest hull: a straight spine draws a flat back
  P.chestC = loc(P.waist, up, 10.6, -1.4);
  P.back = loc(P.chestC, up, 0, B.rChest);
  P.chest = loc(P.chestC, up, 0, -B.rChest);
  P.butt = loc(P.pelvisC, tr, 0, B.rPelvis);
  P.chestLow = [P.chestC[0], P.chestC[1] - B.rChest]; // lowest point of the rib cage: rolling contact when lying
  const foot = (s) => {
    const f = A['foot' + s] = abs['foot' + s] ?? A['shin' + s] + 90 + q['ankle' + s];
    for (const k in FOOT) P[k + s] = loc(P['ankle' + s], f, FOOT[k][0], FOOT[k][1]);
  };
  const hand = (s) => {
    const h = A['hand' + s] = abs['hand' + s] ?? A['farm' + s] + q['wr' + s];
    P['fist' + s] = at(P['wrist' + s], h, B.fist);
    P['fingers' + s] = at(P['wrist' + s], h, B.palm);
  };
  const leg = (s, th, sh) => {
    A['thigh' + s] = th; P['knee' + s] = at(P.hip, th, B.thigh);
    A['shin' + s] = sh; P['ankle' + s] = at(P['knee' + s], sh, B.shin); foot(s);
  };
  const arm = (s, ua, fa) => {
    A['uarm' + s] = ua; P['elbow' + s] = at(P.sho, ua, B.uarm);
    A['farm' + s] = fa; P['wrist' + s] = at(P['elbow' + s], fa, B.farm); hand(s);
  };
  for (const s of SIDES) {
    if (!ik['leg' + s]) {
      const th = abs['thigh' + s] ?? tr - 180 + q['hip' + s];
      leg(s, th, abs['shin' + s] ?? th - q['knee' + s]);
    }
    if (!ik['arm' + s]) {
      const ua = abs['uarm' + s] ?? up - 180 + q['sh' + s];
      arm(s, ua, abs['farm' + s] ?? ua + q['el' + s]);
    }
  }
  if (q.pin) { // move the whole body so the pinned point sits on its world spot
    const p = P[q.pin[0]];
    if (!p) throw new Error('pin: no point ' + q.pin[0]);
    const dx = q.pin[1] - p[0], dy = q.pin[2] - p[1];
    for (const k in P) P[k] = [P[k][0] + dx, P[k][1] + dy];
  }
  if (typeof q.headRest === 'number') { // lying: bend the neck so the head rests on the surface at y = headRest
    const s = (q.headRest + B.headR - P.sho[1]) / B.neck;
    if (Math.abs(s) <= 1) {
      const a = Math.asin(s) / RAD, c1 = a, c2 = 180 - a, pick = Math.abs(wrap(c1 - hd)) < Math.abs(wrap(c2 - hd)) ? c1 : c2;
      A.head = pick; q.neck = wrap(up - pick);
      P.head = at(P.sho, pick, B.neck); P.crown = at(P.head, pick, B.headR);
    }
  }
  for (const s of SIDES) { // IK after the pin: targets are world points (ankle, wrist)
    if (ik['leg' + s]) leg(s, ...ik2(P.hip, ik['leg' + s], B.thigh, B.shin, -1));
    if (ik['arm' + s]) arm(s, ...ik2(P.sho, ik['arm' + s], B.uarm, B.farm, 1));
  }
  for (const s of SIDES) { // joint angles read back (for checks)
    J['hip' + s] = wrap(A['thigh' + s] - tr + 180); J['knee' + s] = wrap(A['thigh' + s] - A['shin' + s]);
    J['ankle' + s] = wrap(A['foot' + s] - A['shin' + s] - 90); J['sh' + s] = wrap(A['uarm' + s] - up + 180);
    J['el' + s] = wrap(A['farm' + s] - A['uarm' + s]); J['wr' + s] = wrap(A['hand' + s] - A['farm' + s]);
  }
  J.spine = q.spine; J.neck = q.neck;
  return { P, A, J, q };
}

// Periodic monotone cubic (Fritsch-Carlson slopes): C1-smooth through the keys, never overshoots a key.
function track(ts, vs) {
  const n = ts.length;
  if (n === 1 || vs.every((v) => v === vs[0])) return () => vs[0];
  const t = (i) => ts[((i % n) + n) % n] + Math.floor(i / n), v = (i) => vs[((i % n) + n) % n];
  const h = (i) => t(i + 1) - t(i), d = (i) => (v(i + 1) - v(i)) / h(i);
  const m = ts.map((_, i) => {
    const d0 = d(i - 1), d1 = d(i);
    if (d0 * d1 <= 0) return 0;
    const w1 = 2 * h(i) + h(i - 1), w2 = h(i) + 2 * h(i - 1);
    return (w1 + w2) / (w1 / d0 + w2 / d1);
  });
  return (u) => {
    u -= Math.floor(u);
    let k = n - 1;
    for (let i = 0; i < n; i += 1) if (ts[i] <= u) k = i;
    const tk = ts[k] > u ? ts[k] - 1 : ts[k], hk = h(k), s = (u - tk) / hk, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * v(k) + (s3 - 2 * s2 + s) * hk * m[k] + (3 * s2 - 2 * s3) * v(k + 1) + (s3 - s2) * hk * m[(k + 1) % n];
  };
}
function leaves(o, path, out) {
  if (typeof o === 'number') out.push(path);
  else if (o && typeof o === 'object') for (const k of Object.keys(o)) leaves(o[k], path.concat(k), out);
  return out;
}
const get = (o, p) => p.reduce((a, k) => a?.[k], o);
const put = (o, p, v) => { const l = p.length - 1; get(o, p.slice(0, l))[p[l]] = v; };

/** Every figure defined so far, by id. @type {Record<string, object>} */
export const ex = {};

/**
 * Compile a pose definition into a figure — `pose(u)` and `solve(u)` for u in [0, 1), `order` — and register it by
 * id in `ex`. The definition itself is not changed (it may be frozen). Throws when a key resolves to other channels
 * than key 0 (put the defaults in `base`).
 * @param {PoseDef} def
 * @returns {PoseDef & { pose: (u: number) => object, solve: (u: number) => object, order: string[] }}
 */
export function define(def) {
  const keys = def.keys.map(([, k]) => norm(merge(def.base || {}, k)));
  const ts = def.keys.map(([t]) => t);
  const paths = leaves(keys[0], [], []);
  keys.forEach((k, i) => {
    const n = leaves(k, [], []).length;
    if (n !== paths.length) throw new Error(`${def.id}: key ${i} has ${n} channels, key 0 has ${paths.length}; put defaults in base`);
  });
  const tracks = paths.map((p) => track(ts, keys.map((k) => get(k, p))));
  const tpl = JSON.stringify(keys[0]);
  const pose = (u) => { const q = JSON.parse(tpl); paths.forEach((p, i) => put(q, p, tracks[i](u))); return q; };
  const fig = { ...def, pose, solve: (u) => solve(pose(u)), order: def.order || [...DEFAULT_ORDER] };
  ex[def.id] = fig;
  return fig;
}

/**
 * Problems of a pose definition against the frozen format ([] when it is sound): unknown fields, a missing id or keys,
 * keys out of order or outside [0, 1), and the channel mismatch define() would throw on.
 * @param {unknown} def
 * @returns {string[]}
 */
export function checkPoseDef(def) {
  if (!isObj(def)) return ['not an object'];
  const out = [];
  for (const k of Object.keys(def)) if (!POSE_FIELDS.includes(k)) out.push(`unknown field ${k}`);
  if (typeof def.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(def.id)) out.push('id');
  if (def.view !== undefined && def.view !== 'side' && def.view !== 'front') out.push('view');
  if (!Array.isArray(def.keys) || !def.keys.length) return [...out, 'keys'];
  let prev = -1;
  for (const [t] of def.keys) {
    if (!(typeof t === 'number' && t >= 0 && t < 1 && t > prev)) out.push(`key time ${t}`);
    prev = typeof t === 'number' ? t : prev;
  }
  try {
    const keys = def.keys.map(([, k]) => norm(merge(def.base || {}, k)));
    const n = leaves(keys[0], [], []).length;
    keys.forEach((k, i) => { if (leaves(k, [], []).length !== n) out.push(`key ${i} channels`); });
  } catch (err) {
    out.push(String(err?.message ?? err));
  }
  return out;
}

// ── drawing ────────────────────────────────────────────────────────────────────────────────────────────────
// One frame = a fixed list of elements (so the player can patch attributes in place). Each body layer gives
// three paths: a knockout (page-coloured fill + outline, so layers read apart where they overlap), the body
// tone, and the brand-gradient "focus" parts (the prime movers).
// Depth: the far-side limbs are drawn in a receding tone and shifted like a slight 3/4 view, so a symmetric pose
// still shows two legs. Arms get their own shift (0 when both hands hold one object, e.g. a kettlebell).
const farLegOff = (fig) => fig.far || [4.5, 1.4];
const farArmOff = (fig) => fig.farArm || farLegOff(fig);
function bodyLayers(sol, fig) {
  const P = sol.P, L = { farArm: [], farLeg: [], torso: [], head: [], nearLeg: [], nearArm: [] };
  for (const s of SIDES) {
    const leg = s === 'N' ? L.nearLeg : L.farLeg, arm = s === 'N' ? L.nearArm : L.farArm;
    for (const [o, list, parts] of [[s === 'F' ? farLegOff(fig) : [0, 0], leg, 'leg'], [s === 'F' ? farArmOff(fig) : [0, 0], arm, 'arm']]) {
      const f = (k) => [P[k + s][0] + o[0], P[k + s][1] + o[1]], g = (k) => [P[k][0] + o[0], P[k][1] + o[1]];
      if (parts === 'leg') {
        list.push(['thigh' + s, capsule(g('hip'), B.rThigh[0], f('knee'), B.rThigh[1])]);
        list.push(['shin' + s, capsule(f('knee'), B.rShin[0], f('ankle'), B.rShin[1])]);
        list.push(['foot' + s, capsule(f('heelC'), B.rHeel, f('toeC'), B.rToe)]);
      } else {
        list.push(['uarm' + s, capsule(g('sho'), B.rUarm[0], f('elbow'), B.rUarm[1])]);
        list.push(['farm' + s, capsule(f('elbow'), B.rFarm[0], f('wrist'), B.rFarm[1])]);
        const flat = (sol.q.hands === 'flat') || sol.q['hands' + s] === 'flat';
        list.push(['hand' + s, flat ? capsule(f('wrist'), B.rPalm, f('fingers'), B.rFingers) : circle(f('fist'), B.fist)]);
      }
    }
  }
  L.torso.push(['pelvis', capsule(P.pelvisC, B.rPelvis, P.waistC, B.rWaist)]);
  L.torso.push(['chest', capsule(P.waistC, B.rWaist, P.chestC, B.rChest)]);
  L.torso.push(['neck', capsule(P.sho, B.rNeck, P.head, B.rNeck)]);
  L.head.push(['head', circle(P.head, B.headR)]);
  return L;
}
const el = (t, a) => ({ t, a });
function layerEls(name, parts, fig, uid) {
  const far = name.startsWith('far'), fo = fig.focus || [];
  const hit = (p) => fo.includes(p) || fo.includes(p.replace(/[NF]$/, ''));
  let all = '', base = '', br = '';
  for (const [p, d] of parts) { all += d; if (hit(p)) br += d; else base += d; }
  return [el('path', { class: 'ko', d: all }), el('path', { class: far ? 'far' : 'ink', d: base }),
    el('path', { class: far ? 'brf' : 'br', fill: `url(#${uid}b)`, d: br })];
}
const pointOf = (sol, fig, k) => { // a body point by name, far-side points shifted like the far limbs
  if (Array.isArray(k)) return k;
  const p = sol.P[k], o = /^(elbow|wrist|fist|fingers)F$/.test(k) ? farArmOff(fig) : /F$/.test(k) ? farLegOff(fig) : [0, 0];
  return [p[0] + o[0], p[1] + o[1]];
};
/** Props: each returns its elements for one frame. */
export const PROPS = Object.freeze({
  floor: (pr, sol, fig, vb) => [el('path', { class: 'floor', d: `M${r1(vb[0] + 5)} 0H${r1(vb[0] + vb[2] - 5)}` })],
  shadow: (pr, sol, fig) => { // soft contact shadow under both feet (the far foot stands a little "behind")
    const x = typeof pr.at === 'number' ? pr.at : pointOf(sol, fig, pr.at)[0], o = farLegOff(fig);
    return [el('path', { class: 'shadow', d: ellipse([x + o[0] / 2, o[1] / 2], pr.rx || 19, (pr.ry || 1.6) + o[1] / 2, 0) })];
  },
  mat: (pr) => [el('path', { class: 'mat', d: capsule([pr.x0 + pr.h / 2, pr.h / 2], pr.h / 2, [pr.x1 - pr.h / 2, pr.h / 2], pr.h / 2) })],
  post: (pr, sol, fig, vb) => { // a door frame / pole the band is tied to, with the knot
    const x = pr.x, top = vb[1] + vb[3] + 2;
    return [el('path', { class: 'post', d: `M${r1(x - 2.2)} 0V${r1(-top)}H${r1(x + 2.2)}V0Z` }),
      el('path', { class: 'knot', d: capsule([x - 2.5, pr.y], 2.1, [x + 0.5, pr.y], 2.1) })];
  },
  band: (pr, sol, fig, vb, uid) => { // elastic: sags when slack, thins when stretched
    const o = pr.far && Array.isArray(pr.from) ? farArmOff(fig) : [0, 0], a0 = pointOf(sol, fig, pr.from);
    const a = [a0[0] + o[0], a0[1] + o[1]], b = pointOf(sol, fig, pr.to), d = dist(a, b), L = pr.rest; // far strand: anchor shifts too
    const sag = d < L ? Math.sqrt((3 * d * (L - d)) / 8) : 0, w = (pr.w || 2.8) * Math.sqrt(L / Math.max(d, L));
    const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 2 * sag];
    return [el('path', { class: pr.far ? 'band bandf' : 'band', stroke: `url(#${uid}u)`, 'stroke-width': r1(w * 10) / 10,
      d: `M${pt(a)}Q${pt(c)} ${pt(b)}` })];
  },
  kettlebell: (pr, sol, fig, vb, uid) => { // handle in the fist, bell hanging along the forearm
    const h = pointOf(sol, fig, pr.hand || 'fistN'), s = pr.hand && /F$/.test(pr.hand) ? 'F' : 'N';
    const a = sol.A['farm' + s] + (pr.tilt || 0), ring = ellipse(loc(h, a, 6.2, 0), 6.2, 4.8, a);
    const bell = `M${pt(loc(h, a, 22.3, -3.8))}A7.6 7.6 0 1 1 ${pt(loc(h, a, 22.3, 3.8))}Z`; // round bell, flat base
    return [el('path', { class: 'ko kring', d: ring }), el('path', { class: 'ko', d: bell }),
      el('path', { class: 'ring', stroke: `url(#${uid}b)`, d: ring }), el('path', { class: 'br', fill: `url(#${uid}b)`, d: bell })];
  },
  dumbbell: (pr, sol, fig, vb, uid) => { // neutral grip: handle across the fist, plates at both ends
    const h = pointOf(sol, fig, pr.hand || 'fistN'), s = pr.hand && /F$/.test(pr.hand) ? 'F' : 'N';
    const a = sol.A['farm' + s] + 90, k = pr.far ? 'brf' : 'br';
    const head = (x) => rrect(loc(h, a, x, 0), a, 4.8, 10.6, 1.7);
    const d = capsule(loc(h, a, -6, 0), 1.5, loc(h, a, 6, 0), 1.5) + head(-7.6) + head(7.6);
    return [el('path', { class: 'ko', d }), el('path', { class: k, fill: `url(#${uid}b)`, d })];
  },
});
function propPoints(fig, sol) { // extra points the view must include
  const out = [];
  for (const pr of fig.props || []) {
    if (pr.type === 'band') out.push(pointOf(sol, fig, pr.from));
    if (pr.type === 'kettlebell') { const h = pointOf(sol, fig, pr.hand || 'fistN'); out.push(at(h, sol.A.farmN, 24)); }
    if (pr.type === 'mat') out.push([pr.x0, 0], [pr.x1, 0]);
    if (pr.type === 'post') out.push([pr.x + 3, pr.y]);
  }
  return out;
}

/**
 * The view box [left, bottom, width, height] in world units: 4:3, the floor 7 units above the bottom edge, every
 * point of the loop inside (or the definition's fixed `box`).
 * @param {object} fig a defined figure
 * @returns {[number, number, number, number]}
 */
export function fit(fig) {
  if (fig.box) return fig.box;
  let x0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < 32; i += 1) {
    const sol = fig.solve(i / 32);
    for (const p of Object.values(sol.P).concat(propPoints(fig, sol))) {
      x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]);
    }
  }
  const m = 10, yb = -7;
  x0 -= m; x1 += m; y1 += m;
  let w = x1 - x0, h = Math.max(y1 - yb, fig.minH || 0);
  if (w / h > 4 / 3) h = (w * 3) / 4; else w = (h * 4) / 3;
  return [r1((x0 + x1) / 2 - w / 2), yb, r1(w), r1(h)];
}

/**
 * One frame at phase u: a fixed list of `{ t: tag, a: attributes }` elements, in layer order (so a player can patch
 * attributes in place).
 * @param {object} fig @param {number} u @param {string} uid the gradient ids' prefix @param {number[]} vb fit(fig)
 * @returns {{ t: string, a: Record<string, string|number> }[]}
 */
export function frame(fig, u, uid, vb) {
  const sol = fig.solve(u), L = bodyLayers(sol, fig), slots = {};
  for (const pr of fig.props || []) (slots[pr.z || 'back'] ||= []).push(...PROPS[pr.type](pr, sol, fig, vb, uid));
  const out = [];
  for (const name of fig.order) out.push(...(L[name] ? layerEls(name, L[name], fig, uid) : slots[name] || []));
  return out;
}
const attrs = (a) => Object.keys(a).map((k) => ` ${k}="${a[k]}"`).join('');

/** Markup of frame() elements. @param {{ t: string, a: object }[]} els @returns {string} */
export const markup = (els) => els.map((e) => `<${e.t}${attrs(e.a)}/>`).join('');

/**
 * The <defs> of a figure: the brand gradient (`<uid>b`, focus parts) and the band's (`<uid>u`), stops classed ga / gb.
 * @param {string} uid @param {number[]} vb @returns {string}
 */
export const defs = (uid, vb) => `<defs><linearGradient id="${uid}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="ga"/>` +
  `<stop offset="1" class="gb"/></linearGradient><linearGradient id="${uid}u" gradientUnits="userSpaceOnUse" x1="${vb[0]}" ` +
  `y1="${-(vb[1] + vb[3])}" x2="${r1(vb[0] + vb[2])}" y2="${-vb[1]}"><stop offset="0" class="ga"/><stop offset="1" class="gb"/>` +
  `</linearGradient></defs>`;
let seq = 0;

/**
 * Static markup of one frame (still pictures, contact sheets, exports).
 * @param {string} id a defined figure's id
 * @param {number} u phase in [0, 1)
 * @param {string} [label] the accessible name (a copy key's text: the rig holds no copy)
 * @returns {string}
 */
export function svg(id, u, label = '') {
  const fig = ex[id], uid = 'fg' + (++seq), vb = fit(fig);
  return `<svg class="fig" viewBox="${vb[0]} ${-(vb[1] + vb[3])} ${vb[2]} ${vb[3]}" role="img" aria-label="${label}">` +
    `${defs(uid, vb)}<g>${markup(frame(fig, u, uid, vb))}</g></svg>`;
}

/**
 * Authoring helper: the ankle position for a foot whose heel (sole) is at x, y and points at angle a.
 * @param {number} x @param {number} y @param {number} [a]
 * @returns {[number, number]}
 */
export const ankleFromHeel = (x, y, a = 0) => loc([x, y], a, -FOOT.heel[0], -FOOT.heel[1]);

/** Geometry helpers for poses and checks. */
export const util = Object.freeze({ at, loc, angTo, dist, wrap, track });
