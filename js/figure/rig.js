// The figure rig (2.0; ARCHITECTURE §10 D37, PLAN §8.1): our own exercise figures, drawn in code. A mannequin posed
// by joint angles — forward kinematics from the hip, optional 2-bone IK for wrists and ankles, a pin that glues one
// body point to the world (a heel, the toes, the upper back), keys interpolated per channel by a periodic monotone
// cubic (smooth, no overshoot, holds stay still, seamless loop) and props — drawn as tapered SVG capsules classed for
// CSS custom properties, so one drawing serves both themes. S0 copied it from the prototype (figure-proto/rig.js);
// F4 added the front view, the torso twist, the chair, wall and bench props and keyPhases() — side-view figures
// without a twist draw exactly as before; 2.1 added a dumbbell seen end-on (grip 'end') and band ends part-way along
// or across a limb — without them a figure draws as before; 4.5 added loops of two reps (`reps`) and arms that cross
// (`higherOver`), both for filmed movements. Pure: no DOM, no timers — it builds path data and markup.
// World: y up, floor y = 0, standing figure about 99 tall. Angles in degrees. SIDE VIEW (default): the figure faces
// +x; joint signs: + is flexion (hip / shoulder: limb forward, knee: shin back, elbow: forearm forward, ankle: toes
// up, spine / neck: bend forward); N = the near side, F = the far side (drawn lighter and shifted, a slight 3/4 view).
// FRONT VIEW (view 'front'): the figure faces the viewer, N = its right side (image left), F = its left side; the
// same channels are frontal-plane angles mirrored per side (hip / sh: + away from the midline, knee: + knee out,
// el / wr: + turning the way sh raises the arm, spine / neck: lateral bends) and `ankle` / abs.foot is the foot's
// pitch. In both views `fwd` tilts a segment out of the picture toward the viewer (front view: forward; side view:
// sideways), drawn foreshortened. `twist` turns the thorax about the spine: the shoulder line foreshortens (side: the
// shoulders part along the chest's facing; front: they close in).
// abs.<segment> sets a segment's world direction instead of its joint angle.

/**
 * A pose: joint channels (degrees) and placement. Every channel exists once per key after `norm` (shorthands
 * expand: `hip` → hipN + hipF, `abs.foot` → footN + footF, `ik.leg` → legN + legF, `fwd.sh` → shN + shF).
 * @typedef {{
 *   x?: number, y?: number,                 // the hip's world position (before the pin); front view: mid-hip
 *   trunk?: number, spine?: number, neck?: number,
 *   twist?: number,                         // thorax turned about the spine (side view: + brings the near shoulder
 *                                           //   forward; front view: the shoulders close in by its cosine)
 *   pin?: [string, number, number]|null,    // [body point, world x, world y]: the whole body moves so it sits there
 *   hands?: 'fist'|'flat', handsN?: 'fist'|'flat', handsF?: 'fist'|'flat',
 *   hip?: number, knee?: number, ankle?: number, sh?: number, el?: number, wr?: number,   // + hipN, hipF, …
 *   abs?: Record<string, number>,           // thigh shin foot uarm farm hand (+N / F): a world direction
 *   ik?: Record<string, [number, number]>,  // arm, leg (+N / F): a world target for the wrist / ankle
 *   fwd?: Record<string, number>,           // hip knee sh el (+N / F): a tilt out of the picture toward the viewer
 *   headRest?: number,                      // lying: the head rests on the surface at this y
 * }} Pose
 * A pose definition — THE FORMAT THE FIGURE HELPERS WRITE (js/figure/poses-*.js), frozen for 2.x (PLAN §1.1). No
 * names, tips or other copy (those are `ex.<id>.*` keys) and no form checks (those live in tests/figure-checks*.mjs).
 * @typedef {{
 *   id: string,                             // the figure id (the catalogue's `fig`)
 *   view?: 'side'|'front',                  // the projection: 'side' (default) or 'front'
 *   dur?: number,                           // ms per rep at the reference tempo (the player re-times it)
 *   reps?: 2,                               // the loop is two reps, the second like the first with the arms exchanged:
 *                                           //   as many keys in its second half, each 0.5 later (js/figure/move.js)
 *   higherOver?: boolean,                   // front view: of two arms that cross the one with the higher hand is on top
 *   base?: Pose,                            // what every key starts from (defaults for every channel the keys move)
 *   keys: [number, Pose][],                 // [u in [0, 1), partial pose], u ascending; key 0 is the start pose
 *   focus?: string[],                       // segments in the brand gradient: 'thigh', 'shinN', 'chest', 'head' …
 *   far?: [number, number],                 // the far-side limbs' shift (side default [4.5, 1.4], front [0, 0])
 *   farArm?: [number, number],              // the far arm's own shift (0 when both hands hold one object)
 *   props?: object[],                       // { type: 'floor'|'shadow'|'mat'|'post'|'band'|'kettlebell'|'dumbbell'|
 *                                           //   'chair'|'wall'|'bench', z?: layer, …type fields } (PROPS below)
 *   order?: string[],                       // layer order (default DEFAULT_ORDER, front view FRONT_ORDER)
 *   minH?: number,                          // the view box's least height
 *   box?: [number, number, number, number], // a fixed view box [left, bottom, width, height] instead of fit()
 *   mass?: { kettlebell?: number, dumbbells?: number },   // carried weight as a body fraction (balance checks)
 * }} PoseDef
 */

/** The fields a pose definition may have (PoseDef). */
export const POSE_FIELDS = Object.freeze(['id', 'view', 'dur', 'reps', 'higherOver', 'base', 'keys', 'focus', 'far', 'farArm',
  'props', 'order', 'minH', 'box', 'mass']);

/** Layers, back to front, when a definition has no `order`. */
export const DEFAULT_ORDER = Object.freeze(['back', 'farArm', 'farLeg', 'torso', 'head', 'nearLeg', 'mid', 'nearArm',
  'front']);
/** The front view's default layers: legs behind the pelvis, both arms in front of the torso. */
export const FRONT_ORDER = Object.freeze(['back', 'farLeg', 'nearLeg', 'torso', 'head', 'mid', 'farArm', 'nearArm',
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
/**
 * The body's widths (front view, and the shoulder line of a twist): half the distance between the hip joints, the
 * waist, chest and shoulder circles, their radii, and the toes' turn-out.
 */
export const FRONT = Object.freeze({
  hipW: 4.6, rHip: 6.4, waistW: 3.4, rWaist: 6.2, chestW: 4.4, rChest: 7.2, shoW: 9.5, rSho: 4.0, toeOut: 15,
});
/** Foot points in the foot frame (x along the foot, y up from its sole line through the ankle at 0,0). */
export const FOOT = Object.freeze({
  heelC: Object.freeze([-1.4, -1.0]), toeC: Object.freeze([9.6, -1.9]), heel: Object.freeze([-1.4, -3.6]),
  ball: Object.freeze([7.4, -3.6]), tip: Object.freeze([11.3, -1.9]),
});
const SIDES = ['N', 'F'];
const JOINTS = ['hip', 'knee', 'ankle', 'sh', 'el', 'wr'];
const SEGS = ['thigh', 'shin', 'foot', 'uarm', 'farm', 'hand'];
const FWD = ['hip', 'knee', 'sh', 'el'];
const side = (s) => (s === 'F' ? 1 : -1); // front view: the figure's left (F) is image +x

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
function hull(all) { // outline of [x, y, r] circles in convex position, counter-clockwise in the world (y up)
  let c = all.filter((p, i) => dist(p, all[(i + 1) % all.length]) > 0.05);
  if (!c.length) c = [all[0]];
  if (c.length < 3) return c.length === 2 ? capsule(c[0], c[0][2], c[1], c[1][2]) : circle(c[0], c[0][2]);
  const n = c.length, N = [];
  for (let i = 0; i < n; i += 1) { // outer tangent of each edge: its normal, on the right of the travel
    const a = c[i], b = c[(i + 1) % n], d = dist(a, b), k = (a[2] - b[2]) / d, ux = (b[0] - a[0]) / d, uy = (b[1] - a[1]) / d;
    if (Math.abs(k) >= 0.999) return c.map((p, j) => capsule(p, p[2], c[(j + 1) % n], c[(j + 1) % n][2])).join('');
    const s = Math.sqrt(1 - k * k);
    N.push([k * ux + s * uy, k * uy - s * ux]);
  }
  const T = (i, j) => [c[i][0] + c[i][2] * N[j][0], c[i][1] + c[i][2] * N[j][1]];
  let d = `M${pt(T(0, 0))}`;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n, turn = (((Math.atan2(N[j][1], N[j][0]) - Math.atan2(N[i][1], N[i][0])) / RAD) % 360 + 360) % 360;
    d += `L${pt(T(j, i))}A${r1(c[j][2])} ${r1(c[j][2])} 0 ${turn > 180 ? 1 : 0} 1 ${pt(T(j, j))}`;
  }
  return d + 'Z';
}
function ellipse(c, rx, ry, a) { // rx along world angle a
  const p = at(c, a, rx), q = at(c, a, -rx), h = `A${r1(rx)} ${r1(ry)} ${r1(-a)} 1 1 `;
  return `M${pt(p)}${h}${pt(q)}${h}${pt(p)}Z`;
}
const box = (x0, y0, x1, y1) => `M${r1(x0)} ${r1(-y0)}V${r1(-y1)}H${r1(x1)}V${r1(-y0)}Z`; // clockwise on screen
// A band's end part-way (2.1): [a, b, f, y?] is f of the way from point a to point b, then y to the left of the way
// a → b (along a limb, or across it); a world point [x, y] and a point's name read as before.
const partWay = (a, b, f, y = 0) => loc([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], angTo(a, b), 0, y);
const isAlong = (k) => Array.isArray(k) && typeof k[0] === 'string';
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
 * Expand a pose's shorthands: hip -> hipN + hipF, abs.foot -> footN + footF, ik.leg -> legN + legF, fwd.sh -> shN +
 * shF; `twist` defaults to 0.
 * @param {Pose} p @returns {object}
 */
export function norm(p) {
  const q = { x: 0, y: 0, trunk: 90, spine: 0, neck: 0, twist: 0, pin: null, hands: 'fist', ...p, abs: {}, ik: {}, fwd: {} };
  for (const j of JOINTS) for (const s of SIDES) if (q[j + s] === undefined) q[j + s] = p[j] ?? 0;
  for (const g of SEGS) for (const s of SIDES) {
    const v = p.abs?.[g + s] ?? p.abs?.[g];
    if (v !== undefined) q.abs[g + s] = v;
  }
  for (const l of ['arm', 'leg']) for (const s of SIDES) {
    const v = p.ik?.[l + s] ?? p.ik?.[l];
    if (v) q.ik[l + s] = v;
  }
  for (const j of FWD) for (const s of SIDES) {
    const v = p.fwd?.[j + s] ?? p.fwd?.[j];
    if (v !== undefined) q.fwd[j + s] = v;
  }
  if (p.fwd?.neck !== undefined) q.fwd.neck = p.fwd.neck;   // 4.20: the head bowed toward the viewer (front view)
  for (const j of JOINTS) delete q[j];
  return q;
}

/**
 * Solve a normalised pose: body points P, segment directions A (in the picture), tilts T (out of the picture, toward
 * the viewer) and joint angles J (read back, for checks). Every view has hipN / hipF and shoN / shoF.
 * @param {object} q norm(pose)
 * @param {'side'|'front'} [view]
 * @returns {{ P: Record<string, [number, number]>, A: Record<string, number>, T: Record<string, number>,
 *   J: Record<string, number>, q: object, view: string }}
 */
export function solve(q, view = 'side') {
  const front = view === 'front', P = {}, A = {}, T = {}, J = {};
  const tr = q.trunk, up = tr - q.spine, hd = up - q.neck, abs = q.abs, ik = q.ik, fw = q.fwd, tw = q.twist || 0;
  Object.assign(A, { trunk: tr, up, head: hd });
  P.hip = [q.x, q.y];
  P.waist = at(P.hip, tr, B.lumbar);
  P.sho = at(P.waist, up, B.thorax);
  T.head = front ? fw.neck ?? 0 : 0;
  P.head = at(P.sho, hd, B.neck * cs(T.head));
  P.crown = at(P.head, hd, B.headR);
  if (front) {
    P.pelvisC = P.hip;
    P.waistC = P.waist;
    P.chestC = at(P.waist, up, 10.6);
    P.back = P.chest = P.chestC;
    P.butt = at(P.hip, tr, -FRONT.rHip);
    P.chestLow = [P.chestC[0], P.chestC[1] - FRONT.rChest];
  } else {
    P.pelvisC = loc(P.hip, tr, 0.8, 1.0);
    P.waistC = loc(P.waist, tr, 0, -0.28); // on the pelvis-chest hull: a straight spine draws a flat back
    P.chestC = loc(P.waist, up, 10.6, -1.4);
    P.back = loc(P.chestC, up, 0, B.rChest);
    P.chest = loc(P.chestC, up, 0, -B.rChest);
    P.butt = loc(P.pelvisC, tr, 0, B.rPelvis);
    P.chestLow = [P.chestC[0], P.chestC[1] - B.rChest]; // lowest point of the rib cage: rolling contact when lying
  }
  for (const s of SIDES) { // hip joints and shoulders: apart in the front view, on the shoulder line under a twist
    const m = side(s);
    P['hip' + s] = front ? at(P.hip, tr - 90, m * FRONT.hipW) : P.hip;
    P['sho' + s] = front ? at(P.sho, up - 90, m * FRONT.shoW * cs(tw)) : tw ? at(P.sho, up - 90, -m * FRONT.shoW * sn(tw)) : P.sho;
  }
  const foot = (s) => {
    const m = side(s), f = A['foot' + s] = abs['foot' + s] ?? (front ? T['shin' + s] + q['ankle' + s] : A['shin' + s] + 90 + q['ankle' + s]);
    for (const k in FOOT) {
      if (!front) { P[k + s] = loc(P['ankle' + s], f, FOOT[k][0], FOOT[k][1]); continue; }
      const [fx, fy] = FOOT[k], h = fx * sn(f) + fy * cs(f), o = m * fx * cs(f) * sn(FRONT.toeOut); // up the body, out
      P[k + s] = [P['ankle' + s][0] + cs(tr) * h + cs(tr - 90) * o, P['ankle' + s][1] + sn(tr) * h + sn(tr - 90) * o];
    }
  };
  const hand = (s) => { // the hand tilts with the forearm, so it foreshortens with it (both views)
    const h = A['hand' + s] = abs['hand' + s] ?? A['farm' + s] + (front ? side(s) : 1) * q['wr' + s], k = cs(T['farm' + s]);
    P['fist' + s] = at(P['wrist' + s], h, B.fist * k);
    P['fingers' + s] = at(P['wrist' + s], h, B.palm * k);
  };
  const leg = (s, th, sh, t1 = 0, t2 = 0) => {
    A['thigh' + s] = th; T['thigh' + s] = t1; P['knee' + s] = at(P['hip' + s], th, B.thigh * cs(t1));
    A['shin' + s] = sh; T['shin' + s] = t2; P['ankle' + s] = at(P['knee' + s], sh, B.shin * cs(t2)); foot(s);
  };
  const arm = (s, ua, fa, t1 = 0, t2 = 0) => {
    A['uarm' + s] = ua; T['uarm' + s] = t1; P['elbow' + s] = at(P['sho' + s], ua, B.uarm * cs(t1));
    A['farm' + s] = fa; T['farm' + s] = t2; P['wrist' + s] = at(P['elbow' + s], fa, B.farm * cs(t2)); hand(s);
  };
  for (const s of SIDES) {
    const m = front ? side(s) : 1;
    if (!ik['leg' + s]) {
      const th = abs['thigh' + s] ?? tr - 180 + m * q['hip' + s], t1 = fw['hip' + s] ?? 0;
      leg(s, th, abs['shin' + s] ?? th - m * q['knee' + s], t1, t1 - (fw['knee' + s] ?? 0));
    }
    if (!ik['arm' + s]) {
      const ua = abs['uarm' + s] ?? up - 180 + m * q['sh' + s], t1 = fw['sh' + s] ?? 0;
      arm(s, ua, abs['farm' + s] ?? ua + m * q['el' + s], t1, t1 + (fw['el' + s] ?? 0));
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
  for (const s of SIDES) { // IK after the pin: targets are world points (ankle, wrist); front view: knees and elbows out
    const m = front ? side(s) : 1;
    if (ik['leg' + s]) leg(s, ...ik2(P['hip' + s], ik['leg' + s], B.thigh, B.shin, -m));
    if (ik['arm' + s]) arm(s, ...ik2(P['sho' + s], ik['arm' + s], B.uarm, B.farm, m));
  }
  for (const s of SIDES) { // joint angles read back (for checks); front view: frontal-plane angles, mirrored
    const m = front ? side(s) : 1;
    J['hip' + s] = m * wrap(A['thigh' + s] - tr + 180); J['knee' + s] = m * wrap(A['thigh' + s] - A['shin' + s]);
    J['ankle' + s] = front ? A['foot' + s] - T['shin' + s] : wrap(A['foot' + s] - A['shin' + s] - 90);
    J['sh' + s] = m * wrap(A['uarm' + s] - up + 180);
    J['el' + s] = m * wrap(A['farm' + s] - A['uarm' + s]); J['wr' + s] = m * wrap(A['hand' + s] - A['farm' + s]);
    J['hipFwd' + s] = T['thigh' + s]; J['kneeFwd' + s] = T['thigh' + s] - T['shin' + s];
    J['shFwd' + s] = T['uarm' + s]; J['elFwd' + s] = T['farm' + s] - T['uarm' + s];
  }
  J.spine = q.spine; J.neck = q.neck; J.twist = tw;
  return { P, A, T, J, q, view: front ? 'front' : 'side' };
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
  const fig = { ...def, pose, solve: (u) => solve(pose(u), def.view), order: def.order || [...(def.view === 'front' ? FRONT_ORDER : DEFAULT_ORDER)] };
  ex[def.id] = fig;
  return fig;
}

/**
 * Problems of a pose definition against the frozen format ([] when it is sound): unknown fields, a missing id or keys,
 * keys out of order or outside [0, 1), an unknown prop, and the channel mismatch define() would throw on.
 * @param {unknown} def
 * @returns {string[]}
 */
export function checkPoseDef(def) {
  if (!isObj(def)) return ['not an object'];
  const out = [];
  for (const k of Object.keys(def)) if (!POSE_FIELDS.includes(k)) out.push(`unknown field ${k}`);
  if (typeof def.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(def.id)) out.push('id');
  if (def.view !== undefined && def.view !== 'side' && def.view !== 'front') out.push('view');
  for (const pr of Array.isArray(def.props) ? def.props : []) if (!Object.hasOwn(PROPS, pr?.type)) out.push(`prop ${pr?.type}`);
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

/**
 * The phases of a figure's loop, from its keys: `start` (the start pose: key 0's plateau, what a rest shows), `end`
 * (the pose farthest from it, the middle of its plateau), `clear` (a thumbnail's pose: the end, or the hold),
 * `hold` (every key the same pose: a still figure), the plateaus [s0, s1] (s0 ≤ 0 ≤ s1) and [e0, e1], and `first`,
 * the tempo phase of the move from start to end ('up' when a band stretches or the body and hands rise, else 'down').
 * Of a loop of two reps the first one counts: its phases lie between 0 and 0.5.
 * @param {object} fig a defined figure
 * @returns {{ start: number, end: number, clear: number, hold: boolean, s0: number, s1: number, e0: number,
 *   e1: number, first: 'down'|'up' }}
 */
export function keyPhases(fig) {
  const part = 1 / (fig.reps || 1);
  const ts = fig.keys.map(([t]) => t).filter((t) => t < part), n = ts.length, S = ts.map((t) => fig.solve(t));
  const gap = (a, b) => Math.max(...Object.keys(a.P).map((k) => dist(a.P[k], b.P[k])));
  const same = (i, j) => gap(S[((i % n) + n) % n], S[((j % n) + n) % n]) < 0.05;
  const T = (i) => ts[((i % n) + n) % n] + Math.floor(i / n) * part;
  const far = S.map((s) => gap(s, S[0])), top = Math.max(...far);
  if (top < 0.05) return { start: 0, end: 0, clear: 0, hold: true, s0: 0, s1: 0, e0: 0, e1: 0, first: 'down' };
  let a = 0, b = 0;
  while (b + 1 < n && same(b + 1, 0)) b += 1;
  while (a - 1 > b - n && same(a - 1, 0)) a -= 1;
  const j = far.indexOf(top);
  let c = j, d = j;
  while (c - 1 > b && same(c - 1, j)) c -= 1;
  while (d + 1 < n + a && same(d + 1, j)) d += 1;
  const s0 = T(a), s1 = T(b), e0 = T(c), e1 = T(d), mid = (x, y) => (((x + y) / 2) % 1 + 1) % 1;
  const st = fig.solve(mid(s0, s1)), en = fig.solve(mid(e0, e1));
  let lift = ['hip', 'sho', 'fistN'].reduce((acc, k) => acc + en.P[k][1] - st.P[k][1], 0);
  const band = (fig.props || []).find((p) => p.type === 'band' && !p.far) || (fig.props || []).find((p) => p.type === 'band');
  if (band) {
    const q = (s, k) => (isAlong(k) ? partWay(q(s, k[0]), q(s, k[1]), k[2], k[3]) : Array.isArray(k) ? k : s.P[k]);
    const len = (s) => dist(q(s, band.from), q(s, band.to));
    if (Math.abs(len(en) - len(st)) > 0.5) lift = len(en) - len(st);
  }
  return { start: mid(s0, s1), end: mid(e0, e1), clear: mid(e0, e1), hold: false, s0, s1, e0, e1, first: lift > 0 ? 'up' : 'down' };
}

// ── drawing ────────────────────────────────────────────────────────────────────────────────────────────────
// One frame = a fixed list of elements (so the player can patch attributes in place). Each body layer gives
// three paths: a knockout (page-coloured fill + outline, so layers read apart where they overlap), the body
// tone, and the brand-gradient "focus" parts (the prime movers).
// Depth: the far-side limbs are drawn in a receding tone and shifted like a slight 3/4 view, so a symmetric pose
// still shows two legs. Arms get their own shift (0 when both hands hold one object, e.g. a kettlebell); a twist
// brings the far shoulder level with the near one, so the arm shift shrinks with it. The front view draws both sides
// in the body tone, unshifted unless the definition says otherwise.
const farLegOff = (fig) => fig.far || (fig.view === 'front' ? [0, 0] : [4.5, 1.4]);
const farArmOff = (fig, sol) => {
  const o = fig.farArm || farLegOff(fig), c = sol?.q.twist ? cs(sol.q.twist) : 1;
  return c === 1 ? o : [o[0] * c, o[1] * c];
};
const C = (p, r) => [p[0], p[1], r];
function parts(sol, fig) { // [layer, part, shapes]: a shape is 1 circle, a capsule (2) or a hull (3+) of [x, y, r]
  const P = sol.P, q = sol.q, out = [], front = sol.view === 'front';
  for (const s of SIDES) {
    const flat = q.hands === 'flat' || q['hands' + s] === 'flat';
    const leg = s === 'N' ? 'nearLeg' : 'farLeg', arm = s === 'N' ? 'nearArm' : 'farArm';
    out.push([leg, 'thigh' + s, [[C(P['hip' + s], B.rThigh[0]), C(P['knee' + s], B.rThigh[1])]]],
      [leg, 'shin' + s, [[C(P['knee' + s], B.rShin[0]), C(P['ankle' + s], B.rShin[1])]]],
      [leg, 'foot' + s, [[C(P['heelC' + s], B.rHeel), C(P['toeC' + s], B.rToe)]]],
      [arm, 'uarm' + s, [[C(P['sho' + s], B.rUarm[0]), C(P['elbow' + s], B.rUarm[1])]]],
      [arm, 'farm' + s, [[C(P['elbow' + s], B.rFarm[0]), C(P['wrist' + s], B.rFarm[1])]]],
      [arm, 'hand' + s, [flat ? [C(P['wrist' + s], B.rPalm), C(P['fingers' + s], B.rFingers)] : [C(P['fist' + s], B.fist)]]]);
  }
  const tw = Math.abs(sn(q.twist || 0)), shoulders = tw > 0.02 ? [[C(P.shoN, FRONT.rSho * Math.min(1, tw / 0.35)),
    C(P.shoF, FRONT.rSho * Math.min(1, tw / 0.35))]] : [];
  if (front) { // a hull from the hip joints through the waist to the chest, the shoulder line on top
    const F = FRONT, lat = (p, a, w, r) => [C(at(p, a - 90, -w), r), C(at(p, a - 90, w), r)];
    const [hN, hF] = [C(P.hipN, F.rHip), C(P.hipF, F.rHip)], [wN, wF] = lat(P.waist, (sol.A.trunk + sol.A.up) / 2, F.waistW, F.rWaist);
    const [cN, cF] = lat(P.chestC, sol.A.up, F.chestW * Math.max(0.25, Math.abs(cs(q.twist || 0))), F.rChest);
    out.push(['torso', 'pelvis', [[hN, hF, wF, wN]]],
      ['torso', 'chest', [[wN, wF, cF, cN], [C(P.shoN, F.rSho), C(P.shoF, F.rSho)]]]);
  } else {
    out.push(['torso', 'pelvis', [[C(P.pelvisC, B.rPelvis), C(P.waistC, B.rWaist)]]],
      ['torso', 'chest', [[C(P.waistC, B.rWaist), C(P.chestC, B.rChest)], ...shoulders]]);
  }
  out.push(['torso', 'neck', [[C(P.sho, B.rNeck), C(P.head, B.rNeck)]]], ['head', 'head', [[C(P.head, B.headR)]]]);
  return out;
}
const shapePath = (c) => (c.length === 1 ? circle(c[0], c[0][2]) : c.length === 2 ? capsule(c[0], c[0][2], c[1], c[1][2]) : hull(c));
function bodyLayers(sol, fig) {
  const L = { farArm: [], farLeg: [], torso: [], head: [], nearLeg: [], nearArm: [] };
  const off = { farLeg: farLegOff(fig), farArm: farArmOff(fig, sol) };
  for (const [layer, part, shapes] of parts(sol, fig)) {
    const o = off[layer] || [0, 0];
    L[layer].push([part, shapes.map((c) => shapePath(c.map((p) => [p[0] + o[0], p[1] + o[1], p[2]]))).join('')]);
  }
  return L;
}

/**
 * Every circle the body's shapes are hulls of, in world units without the far-side shift: [x, y, r, part] (the
 * figure checks: floor contact, the lowest point).
 * @param {object} sol a solved pose @param {object} fig its figure
 * @returns {[number, number, number, string][]}
 */
export function outline(sol, fig) {
  const out = [];
  for (const [, part, shapes] of parts(sol, fig)) for (const c of shapes) for (const p of c) out.push([p[0], p[1], p[2], part]);
  return out;
}
const el = (t, a) => ({ t, a });
function layerEls(name, parts, fig, uid) {
  const far = fig.view !== 'front' && name.startsWith('far'), fo = fig.focus || [];
  const hit = (p) => fo.includes(p) || fo.includes(p.replace(/[NF]$/, ''));
  let all = '', base = '', br = '';
  for (const [p, d] of parts) { all += d; if (hit(p)) br += d; else base += d; }
  return [el('path', { class: 'ko', d: all }), el('path', { class: far ? 'far' : 'ink', d: base }),
    el('path', { class: far ? 'brf' : 'br', fill: `url(#${uid}b)`, d: br })];
}
const pointOf = (sol, fig, k) => { // a body point by name, far-side points shifted like the far limbs; or part-way
  if (isAlong(k)) return partWay(pointOf(sol, fig, k[0]), pointOf(sol, fig, k[1]), k[2], k[3]);
  if (Array.isArray(k)) return k;
  const p = sol.P[k], o = /^(sho|elbow|wrist|fist|fingers)F$/.test(k) ? farArmOff(fig, sol) : /F$/.test(k) ? farLegOff(fig) : [0, 0];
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
  band: (pr, sol, fig, vb, uid) => { // elastic: sags when slack, thins when stretched; ends: points, part-way or world
    const o = pr.far && Array.isArray(pr.from) && !isAlong(pr.from) ? farArmOff(fig, sol) : [0, 0];
    const a0 = pointOf(sol, fig, pr.from);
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
  dumbbell: (pr, sol, fig, vb, uid) => { // neutral grip: handle across the fist, plates at both ends; grip 'end' (2.1):
    // the handle points at the viewer (palms up or down in a side view), so one plate is seen end-on, a disc centred on
    // the fist, the handle hidden behind it, its bore a hole the knockout's outline fills (z 'front': over the hand)
    const h = pointOf(sol, fig, pr.hand || 'fistN'), s = pr.hand && /F$/.test(pr.hand) ? 'F' : 'N';
    const a = sol.A['farm' + s] + 90, k = pr.far ? 'brf' : 'br';
    const head = (x) => rrect(loc(h, a, x, 0), a, 4.8, 10.6, 1.7);
    const d = pr.grip === 'end' // the disc, then its bore (sweep flag 0: counter-clockwise, so a hole)
      ? circle(h, 5.3) + `M${r1(h[0] - 1.5)} ${r1(-h[1])}a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0Z`
      : capsule(loc(h, a, -6, 0), 1.5, loc(h, a, 6, 0), 1.5) + head(-7.6) + head(7.6);
    return [el('path', { class: 'ko', d }), el('path', { class: k, fill: `url(#${uid}b)`, d })];
  },
  chair: (pr) => { // side profile: x = the seat's front edge, y = its height (25), d = its depth (24); the backrest
    // on the `back` side (-1: at x - d, the chair faces +x; +1: at x + d; 0: a stool)
    const y = pr.y ?? 25, d = pr.d ?? 24, bk = pr.back ?? -1, dir = bk || -1, x0 = pr.x, x1 = pr.x + dir * d;
    const leg = (x, top) => box(x - 1.2, 0, x + 1.2, top);
    return [el('path', { class: 'chair', d: rrect([(x0 + x1) / 2, y - 1.3], 0, d, 2.6, 1.2) + leg(x0 + dir * 1.8, y - 2.6) +
      (bk ? rrect([x1 - dir * 1.5, (y + 22) / 2], 90, y + 22, 3, 1.4) : leg(x1 - dir * 1.8, y - 2.6)) })];
  },
  wall: (pr, sol, fig, vb) => { // x = the wall's face; it stands on the `side` (-1 left, +1 right) up to the view's top
    const x = pr.x, s = pr.side ?? -1, top = vb[1] + vb[3] + 2;
    return [el('path', { class: 'wall', d: box(Math.min(x, x + s * 8), 0, Math.max(x, x + s * 8), top) })];
  },
  bench: (pr) => { // a low bench from x0 to x1, its top at y
    const y = pr.y ?? 24, leg = (x) => box(x - 1.4, 0, x + 1.4, y - 3);
    return [el('path', { class: 'chair', d: rrect([(pr.x0 + pr.x1) / 2, y - 1.5], 0, pr.x1 - pr.x0, 3, 1.4) + leg(pr.x0 + 4) + leg(pr.x1 - 4) })];
  },
});
function propPoints(fig, sol) { // extra points the view must include
  const out = [];
  for (const pr of fig.props || []) {
    if (pr.type === 'band') out.push(pointOf(sol, fig, pr.from));
    if (pr.type === 'kettlebell') { const h = pointOf(sol, fig, pr.hand || 'fistN'); out.push(at(h, sol.A.farmN, 24)); }
    if (pr.type === 'mat') out.push([pr.x0, 0], [pr.x1, 0]);
    if (pr.type === 'post') out.push([pr.x + 3, pr.y]);
    if (pr.type === 'chair') out.push([pr.x, 0], [pr.x + (pr.back || -1) * (pr.d ?? 24), (pr.y ?? 25) + (pr.back === 0 ? 0 : 22)]);
    if (pr.type === 'wall') out.push([pr.x + (pr.side ?? -1) * 3, 0]);
    if (pr.type === 'bench') out.push([pr.x0, 0], [pr.x1, pr.y ?? 24]);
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
  if (fig.higherOver && sol.view === 'front' && sol.P.wristF[1] > sol.P.wristN[1] + 0.5) [L.nearArm, L.farArm] = [L.farArm, L.nearArm];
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
export const util = Object.freeze({ at, loc, angTo, dist, wrap, track, cs, sn });
