// Physics and damage for shaped robots. Runs without a screen.
import { MATERIALS, massOf } from './robots.js';
import { pointsOf, centre, volume } from './geom.js';

export const STEP = 1 / 120, HALF = 9;
export const TUNE = { gravity: 1.6, flip: 1, dummy: 1, damage: 1 };
const G_ENV = 1, G_LOOSE = 2, G_BIT = 4;
const v3 = (x, y, z) => ({ x, y, z }), add = (a, b) => v3(a.x + b.x, a.y + b.y, a.z + b.z), sub = (a, b) => v3(a.x - b.x, a.y - b.y, a.z - b.z), mul = (a, s) => v3(a.x * s, a.y * s, a.z * s);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z, len = (a) => Math.hypot(a.x, a.y, a.z), cross = (a, b) => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export function rot(q, v) { const u = v3(q.x, q.y, q.z), t = mul(cross(u, v), 2); return add(add(v, mul(t, q.w)), cross(u, t)); }
const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w }), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let stamp = 0;

// One rigid thing: a chassis, the lift arm, a wheel, or something that came off
class Piece {
  constructor(sim, robot, kind, parts = [], wheel = null) {
    Object.assign(this, { sim, robot, kind, wheel, version: ++stamp, handles: [], gone: false, age: 0 });
    this.parts = parts.map((p) => (p.state ? p : { ...p, state: p.chunks.map((c) => ({ poly: c, c: centre(c), share: volume(c) / volume(p.poly), hp: MATERIALS[p.mat].tough * p.extra, off: [0, 0, 0] })), full: p.chunks.length, hurt: 0 }));
  }
  spawn(pos, q) {
    const R = this.sim.R;
    this.body = this.sim.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation(q).setCanSleep(!this.robot).setLinearDamping(0.02).setAngularDamping(0.05).setCcdEnabled(this.kind !== 'wheel'));
    this.rebuild(); this.snap(); this.snap();
  }
  rebuild() {
    const { sim, body } = this, { R, world } = sim, had = this.handles.length > 0, c0 = had && body.worldCom(), v0 = had && body.linvel(), w0 = had && body.angvel();
    for (const h of this.handles) { sim.owner.delete(h); const c = world.getCollider(h); if (c) world.removeCollider(c, false); }
    this.handles = [];
    const put = (desc, mass, grip, info) => {
      if (!desc) return;
      desc.setMass(mass).setFriction(grip).setRestitution(info.mat === 'rubber' ? 0.2 : 0.08).setFrictionCombineRule(R.CoefficientCombineRule.Multiply).setCollisionGroups(this.groups()).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(400);
      const h = world.createCollider(desc, body).handle; this.handles.push(h); sim.owner.set(h, { piece: this, ...info });
    };
    const hull = (poly) => R.ColliderDesc.convexHull(new Float32Array(pointsOf(poly).flat()));
    const k = this.robot?.weight ?? 1;
    for (const p of this.parts) {
      const M = MATERIALS[p.mat];
      if (p.state.length === p.full) put(hull(p.poly), p.mass * k, M.grip, { part: p, mat: p.mat });
      else for (const c of p.state) put(hull(c.poly), p.mass * k * c.share, M.grip, { part: p, chunk: c, mat: p.mat });
    }
    if (this.wheel) { const w = this.wheel; put(R.ColliderDesc.roundCylinder(w.w / 2 - 0.02, w.r - 0.02, 0.02).setTranslation(w.x, w.y, w.z).setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }), 4 * k, 1.15, { mat: 'rubber' }); }
    body.recomputeMassPropertiesFromColliders();
    if (had) { body.setLinvel(add(v0, cross(w0, sub(body.worldCom(), c0))), true); body.setAngvel(w0, true); }
    this.version = ++stamp;
  }
  groups() { if (!this.robot) return ((G_LOOSE << 16) | 0xffff) >>> 0; const bit = 1 << (4 + this.robot.slot); return ((bit << 16) | (0xffff & ~bit)) >>> 0; }
  snap() { this.p0 = this.p1 || this.body.translation(); this.q0 = this.q1 || this.body.rotation(); this.p1 = this.body.translation(); this.q1 = this.body.rotation(); }
  remember() { this.v = this.body.linvel(); this.w = this.body.angvel(); this.com = this.body.worldCom(); }
  velAt(p) { return add(this.v, cross(this.w, sub(p, this.com))); }
  local(p) { return rot(conj(this.body.rotation()), sub(p, this.body.translation())); }
  at(p) { return add(this.body.translation(), rot(this.body.rotation(), p)); }
}

export class Sim {
  constructor(RAPIER, tune = {}) {
    Object.assign(this, { R: RAPIER, tune: { ...TUNE, ...tune }, owner: new Map(), pieces: new Set(), robots: [], fx: [], time: 0 });
    this.world = new RAPIER.World({ x: 0, y: -9.81 * this.tune.gravity, z: 0 }); this.world.timestep = STEP; this.world.numSolverIterations = 8;
    this.queue = new RAPIER.EventQueue(true);
    const env = (hx, hy, hz, x, y, z, grip) => this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(grip).setRestitution(0.1).setCollisionGroups(((G_ENV << 16) | 0xffff) >>> 0));
    env(HALF + 1, 0.5, HALF + 1, 0, -0.5, 0, 1);
    for (const s of [1, -1]) { env(0.5, 3, HALF + 1, s * (HALF + 0.5), 3, 0, 0.3); env(HALF + 1, 3, 0.5, 0, 3, s * (HALF + 0.5), 0.3); }
  }
  addRobot(def, pos, yaw = 0, weight = 1) {
    const slot = [0, 1, 2].find((i) => !this.robots.some((r) => r.slot === i)), q = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    const R = { def, slot, weight, input: { f: 0, t: 0, lift: false, flip: false, up: false }, wheels: [], pieces: new Set(), mass: massOf(def) * weight, health: 1, dead: false, lost: 0, over: 0 };
    const make = (...a) => { const p = this.track(new Piece(this, R, ...a)); p.spawn(pos, q); return p; };
    R.main = make('body', def.body); R.hp = R.maxHp = 9000;
    for (const w of def.wheels) R.wheels.push({ ...w, hp: 1600, piece: make('wheel', [], w) });
    for (const w of R.wheels) w.joint = this.hinge(R.main, w.piece, w, v3(1, 0, 0));
    if (def.arm) { R.arm = { ...def.arm, piece: make('arm', def.arm.parts) }; R.arm.joint = this.hinge(R.main, R.arm.piece, v3(0, def.arm.pivot.y, def.arm.pivot.z), v3(-1, 0, 0)); R.arm.joint.setLimits(-0.004, def.arm.max); }
    this.robots.push(R); return R;
  }
  hinge(a, b, at, axis) { const p = v3(at.x || 0, at.y, at.z), j = this.world.createImpulseJoint(this.R.JointData.revolute(p, p, axis), a.body, b.body, true); j.setContactsEnabled(false); j.configureMotorModel(this.R.MotorModel.ForceBased); return j; }
  track(p) { this.pieces.add(p); p.robot?.pieces.add(p); return p; }
  removeRobot(R) { for (const p of [...this.pieces]) if (p.robot === R || p.from === R) this.drop(p); this.robots = this.robots.filter((r) => r !== R); }
  drop(p) { if (p.gone) return; p.gone = true; for (const h of p.handles) this.owner.delete(h); this.world.removeRigidBody(p.body); this.pieces.delete(p); p.robot?.pieces.delete(p); }

  // ---------- controls ----------
  armAngle(R) { const a = R.main.body.rotation(), b = R.arm.piece.body.rotation(), c = conj(a), x = c.w * b.x + c.x * b.w + c.y * b.z - c.z * b.y, w = c.w * b.w - c.x * b.x - c.y * b.y - c.z * b.z; let t = -2 * Math.atan2(x, w); if (t > Math.PI) t -= 2 * Math.PI; if (t < -Math.PI) t += 2 * Math.PI; return t; }
  control(R) {
    const I = R.input, live = !R.dead, B = R.main.body, q = B.rotation(), up = rot(q, v3(0, 1, 0)), flip = up.y < 0 ? -1 : 1;
    if (R.arm?.joint) {
      const a = this.armAngle(R), T = this.tune.flip, J = R.arm.joint, m = R.arm.max;
      // flip: full power until the top, then it drops back on its own. lift: slow and strong, holds while the key is down
      if (live && I.flip && !R.flipHeld && a < 0.25) R.kick = 0.34;
      R.flipHeld = I.flip; R.kick = Math.max(0, (R.kick || 0) - STEP);
      if (a > m - 0.12) R.kick = 0;
      // help: the nose is slick while it digs in and grips once it carries something, and the frame resists being kicked over
      const grip = live && (R.kick || I.lift) ? 0.75 : MATERIALS.steel.grip; if (grip !== R.grip) { R.grip = grip; for (const h of R.arm.piece.handles) this.world.getCollider(h)?.setFriction(grip); }
      R.steady = R.kick ? 0.7 : Math.max(0, (R.steady || 0) - STEP);
      if (live && (R.steady || I.lift) && up.y > 0.2) { const side = rot(q, v3(1, 0, 0)), ahead = rot(q, v3(0, 0, 1)); B.applyTorqueImpulse(mul(side, clamp(-dot(B.angvel(), side) * 22 + Math.asin(clamp(ahead.y, -1, 1)) * 45, -34, 34) * R.mass * STEP), true); }
      if (!live) { J.setMotorMaxForce(20); J.configureMotorVelocity(0, 5); }
      else if (R.kick) { J.setMotorMaxForce(5200 * T); J.configureMotorVelocity(13, 900); }
      else { const goal = I.lift ? 0.62 : 0; J.setMotorMaxForce(I.lift ? 3400 : 700); J.configureMotorVelocity(clamp((goal - a) * 14, I.lift ? -1.5 : -5, 2.2), 1500); }
    }
    const f = live ? I.f * 6.5 : 0, w = live ? I.t * 4.6 : 0, idle = !I.f && !I.t; let grounded = 0;
    for (const d of R.wheels) {
      if (!d.joint) continue;
      d.joint.setMotorMaxForce((live ? (idle ? 0.3 : 1) * 2.7 * R.mass * d.r : 1.5));
      d.joint.configureMotorVelocity(((f - flip * w * d.x) / d.r) * flip, 40);
      if (this.touching(d.piece)) grounded++;
    }
    R.grounded = grounded;
    if (live && grounded >= 2 && Math.abs(up.y) > 0.5) { const err = clamp(w - B.angvel().y, -6, 6); if (I.t || Math.abs(B.angvel().y) > 0.4) B.applyTorqueImpulse(v3(0, err * R.mass * 4 * STEP, 0), true); }
    if (live && I.up) { const a = cross(up, v3(0, 1, 0)), n = len(a), ax = n < 0.05 ? rot(q, v3(0, 0, 1)) : mul(a, 1 / n); B.applyTorqueImpulse(mul(sub(mul(ax, up.y > 0.97 ? 0 : 9), mul(B.angvel(), 1.6)), R.mass * 1.5 * STEP), true); }
    // counts a flip once the robot has gone past its side
    if (up.y < -0.3 && !R.isOver) { R.isOver = true; R.over++; this.fx.push({ type: 'flip', robot: R }); } else if (up.y > 0.4) R.isOver = false;
  }
  touching(p) { let hit = false; const c = this.world.getCollider(p.handles[0]); if (c) this.world.contactPairsWith(c, (o) => { if (!this.owner.has(o.handle)) this.world.contactPair(c, o, (m) => { for (let i = 0; i < m.numContacts(); i++) if (m.contactDist(i) < 0.02) hit = true; }); }); return hit; }

  // ---------- stepping ----------
  step() {
    this.world.gravity = { x: 0, y: -9.81 * this.tune.gravity, z: 0 }; this.time += STEP;
    for (const R of this.robots) this.control(R);
    for (const p of this.pieces) p.remember();
    this.world.step(this.queue);
    const hits = []; this.queue.drainContactForceEvents((e) => hits.push([e.collider1(), e.collider2(), e.totalForceMagnitude() * STEP]));
    const dirty = new Set(); for (const h of hits) this.impact(h, dirty);
    for (const p of dirty) if (!p.gone) { if (p.parts.length || p.wheel) p.rebuild(); else if (p !== p.robot?.main) this.drop(p); }
    for (const p of [...this.pieces]) { p.snap(); if (!p.robot) p.age += STEP; if ((p.p1.y < -5 || (p.small && p.age > 9)) && p !== p.robot?.main) this.drop(p); }
    const loose = [...this.pieces].filter((p) => p.small); for (const p of loose.slice(0, Math.max(0, loose.length - 60))) this.drop(p);
  }
  impact([h1, h2, J], dirty) {
    const A = this.owner.get(h1), B = this.owner.get(h2), c1 = this.world.getCollider(h1), c2 = this.world.getCollider(h2); if (!c1 || !c2 || (!A && !B) || A?.piece.gone || B?.piece.gone) return;
    let best = -1, pt = null, n = null;
    this.world.contactPair(c1, c2, (m, flipped) => { for (let i = 0; i < m.numContacts(); i++) { const s = m.contactImpulse(i); if (s <= best) continue; best = s; const c = flipped ? c2 : c1; pt = add(c.translation(), rot(c.rotation(), m.localContactPoint1(i))); n = m.normal(); } });
    if (!pt) return;
    const rel = sub(A ? A.piece.velAt(pt) : v3(0, 0, 0), B ? B.piece.velAt(pt) : v3(0, 0, 0)), vn = Math.abs(dot(rel, n)); if (vn < 1.3) return;
    const E = 0.5 * J * vn * this.tune.damage; if (E < 15) return;
    const ha = A ? MATERIALS[A.mat].hard : 1.5, hb = B ? MATERIALS[B.mat].hard : 1.5;
    if (A) this.hurt(A, (E * hb) / (ha + hb), J, pt, rel, dirty);
    if (B) this.hurt(B, (E * ha) / (ha + hb), J, pt, rel, dirty);
    if (E > 40) this.fx.push({ type: 'hit', p: pt, e: E, soft: A?.mat === 'rubber' || B?.mat === 'rubber', robots: [A?.piece.robot, B?.piece.robot] });
  }
  hurt({ piece: P, part, chunk }, E, J, pt, rel, dirty) {
    const R = P.robot;
    if (!part) { const w = R?.wheels.find((q) => q.piece === P); if (w?.joint && (w.hp -= E * 0.25) <= 0) { this.world.removeImpulseJoint(w.joint, true); w.joint = null; this.free(P); } return; }
    if (R) { R.hp = Math.max(0, R.hp - E * (part.vital ? 1 : 0.25)); R.health = R.hp / R.maxHp; if (!R.hp && !R.dead) { R.dead = true; this.fx.push({ type: 'dead', robot: R, p: pt }); } }
    if (part.vital || !P.parts.includes(part)) return;
    const l = P.local(pt), M = MATERIALS[part.mat], dist = (c) => Math.hypot(c.c[0] - l.x, c.c[1] - l.y, c.c[2] - l.z), c = chunk && part.state.includes(chunk) ? chunk : part.state.reduce((a, b) => (dist(b) < dist(a) ? b : a));
    c.hp -= E; part.hurt += E;
    // dent: the chunk is pushed in the way it was hit, and its neighbours a little
    const into = rot(conj(P.body.rotation()), rel), s = len(into) || 1, in3 = [into.x / s, into.y / s, into.z / s], sign = Math.sign(in3[0] * (0 - c.c[0]) + in3[1] * (0.2 - c.c[1]) + in3[2] * (0 - c.c[2])) || 1;
    const deep = Math.min(0.022, (0.022 * E) / (M.tough * part.extra)); for (const o of part.state) { const k = o === c ? 1 : 0.35 * Math.exp(-4 * Math.hypot(o.c[0] - c.c[0], o.c[1] - c.c[1], o.c[2] - c.c[2])); o.off = o.off.map((v, i) => clamp(v + in3[i] * sign * deep * k, -0.03, 0.03)); }
    P.version = ++stamp;
    if (P.kind === 'loose') { return; }
    if (J > part.hold || (part.state.length <= part.full / 2 && c.hp <= 0)) { P.parts.splice(P.parts.indexOf(part), 1); this.shed(P, [{ ...part }], rel); if (R) R.lost++; dirty.add(P); this.fx.push({ type: 'off', p: pt, name: part.name, robot: R }); return; }
    if (c.hp <= 0 && part.state.length > 1) { part.state.splice(part.state.indexOf(c), 1); this.shed(P, [{ ...part, mass: part.mass * 1, state: [c] }], rel, true); dirty.add(P); this.fx.push({ type: 'chunk', p: pt }); }
  }
  // turns parts into a loose body that keeps moving the way it was
  shed(P, parts, rel, small = false) {
    const n = this.track(new Piece(this, null, 'loose', parts)); n.from = P.robot || P.from; n.small = small; n.spawn(P.body.translation(), P.body.rotation());
    const r = () => Math.random() - 0.5, v = P.velAt(n.body.worldCom()); n.body.setLinvel(v3(v.x + rel.x * 0.1 + r() * 2, v.y + 1 + Math.random() * 1.5, v.z + rel.z * 0.1 + r() * 2), true); n.body.setAngvel(add(P.w, v3(r() * 8, r() * 8, r() * 8)), true); n.p0 = P.p0; n.q0 = P.q0;
  }
  free(P) { const R = P.robot; P.from = R; R.pieces.delete(P); P.robot = null; P.kind = 'loose'; for (const h of P.handles) this.world.getCollider(h)?.setCollisionGroups(P.groups()); this.fx.push({ type: 'off', p: P.body.worldCom(), name: 'Wheel', robot: R }); }
  takeFx() { const f = this.fx; this.fx = []; return f; }
  destroy() { this.queue.free(); this.world.free(); }
}
