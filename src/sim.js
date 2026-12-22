// Physics and damage. Runs without a screen: the arena view only reads from it.
import { S, GRID, MOTOR_TORQUE, MATERIALS, DEVICES, DIRS, key, unkey, opp, faceGroup, devCells, baseBox, moveBox, boxCells, layerBox, pivotOf, axisOf, sweep, targetAngle, occupancy, reachable, isWheel, isMover } from './model.js';

export const STEP = 1 / 120;
export const TUNE = { gravity: 1.6, grip: 1, drive: 1, weapon: 1, damage: 1, strength: 1 };
export const ARENA = { half: 11, wall: 1.3 };
const OX = GRID.x / 2, OZ = GRID.z / 2; // body origin, in cells
const G_ENV = 1, G_LOOSE = 2, G_BIT = 4;
const MAX_BITS = 90, TIP_SPEED = 32;

// ---------- small vector helpers on {x,y,z} ----------
const v3 = (x, y, z) => ({ x, y, z });
const add = (a, b) => v3(a.x + b.x, a.y + b.y, a.z + b.z), sub = (a, b) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
const mul = (a, s) => v3(a.x * s, a.y * s, a.z * s), dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z, len = (a) => Math.hypot(a.x, a.y, a.z);
const cross = (a, b) => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export function rot(q, v) { const u = v3(q.x, q.y, q.z), t = mul(cross(u, v), 2); return add(add(v, mul(t, q.w)), cross(u, t)); }
const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
const qmul = (a, b) => ({ w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z, x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x, z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const toLocal = (x, y, z) => v3((x - OX) * S, y * S, (z - OZ) * S); // cell coordinates -> body space
const axisQuat = (d) => (d >> 1 === 0 ? { x: 0, y: 0, z: -Math.SQRT1_2, w: Math.SQRT1_2 } : d >> 1 === 2 ? { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 } : { x: 0, y: 0, z: 0, w: 1 });

// joins cells of the same material into as few boxes as possible
export function mergeBoxes(cells) {
  const left = new Set(cells.keys()), out = [];
  for (const k of [...left].sort((a, b) => a - b)) {
    if (!left.has(k)) continue;
    const [x, y, z] = unkey(k), m = cells.get(k).m, ok = (X, Y, Z) => X < GRID.x && Y < GRID.y && Z < GRID.z && left.has(key(X, Y, Z)) && cells.get(key(X, Y, Z)).m === m;
    let w = 1, h = 1, d = 1;
    while (ok(x + w, y, z)) w++;
    grow: while (true) { for (let i = 0; i < w; i++) if (!ok(x + i, y + h, z)) break grow; h++; }
    deep: while (true) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (!ok(x + i, y + j, z + d)) break deep; d++; }
    for (let c = 0; c < d; c++) for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) left.delete(key(x + a, y + b, z + c));
    out.push({ m, min: [x, y, z], size: [w, h, d] });
  }
  return out;
}

// offsets around a hit, nearest first
const NEAR = [];
for (let z = -5; z <= 5; z++) for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) { const r = Math.hypot(x, y, z); if (r <= 5.1) NEAR.push([x, y, z, r]); }
NEAR.sort((a, b) => a[3] - b[3]);

let gen = 0;
// One rigid piece: a chassis, a weapon, a wheel, a loose block or a broken-off chunk.
class Piece {
  constructor(sim, robot, root = null) {
    Object.assign(this, { sim, robot, root, cells: new Map(), devs: new Set(), occ: new Map(), body: null, handles: [], broken: new Set(), version: ++gen, age: 0, gone: false });
  }
  index() {
    this.occ = new Map(this.cells);
    for (const d of this.devs) for (const [x, y, z] of boxCells(DEVICES[d.type].wheel ? layerBox(d, 0, 0) : baseBox(d))) this.occ.set(key(x, y, z), d);
    if (this.root) for (const [x, y, z] of boxCells(moveBox(this.root))) this.occ.set(key(x, y, z), this.root);
  }
  spawn(pos, q) {
    const R = this.sim.R;
    this.body = this.sim.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation(q).setCanSleep(!this.robot).setLinearDamping(0.02).setAngularDamping(0.05));
    this.rebuild();
    this.snap(); this.snap();
  }
  // collider set from the current cells; velocity is corrected for the shifted centre of mass
  rebuild() {
    const { sim, body } = this, { R, world } = sim, had = this.handles.length > 0;
    const c0 = had && body.worldCom(), v0 = had && body.linvel(), w0 = had && body.angvel();
    for (const h of this.handles) { sim.owner.delete(h); const c = world.getCollider(h); if (c) world.removeCollider(c, false); }
    this.handles = [];
    this.index();
    const put = (desc, center, mass, grip, bounce, q) => {
      desc.setTranslation(center.x, center.y, center.z).setMass(mass).setFriction(grip).setRestitution(bounce)
        .setFrictionCombineRule(R.CoefficientCombineRule.Multiply).setRestitutionCombineRule(R.CoefficientCombineRule.Average)
        .setCollisionGroups(this.groups()).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(500);
      if (q) desc.setRotation(q);
      const h = world.createCollider(desc, body).handle;
      this.handles.push(h); sim.owner.set(h, this);
    };
    const boxMid = (b) => toLocal(b.min[0] + b.size[0] / 2, b.min[1] + b.size[1] / 2, b.min[2] + b.size[2] / 2);
    const cuboid = (b) => R.ColliderDesc.cuboid((b.size[0] * S) / 2, (b.size[1] * S) / 2, (b.size[2] * S) / 2);
    for (const b of mergeBoxes(this.cells)) {
      const M = MATERIALS[b.m];
      put(cuboid(b), boxMid(b), b.size[0] * b.size[1] * b.size[2] * M.mass, M.grip, M.bounce);
    }
    for (const d of this.devs) if (!isWheel(d)) { const b = baseBox(d), D = DEVICES[d.type]; put(cuboid(b), boxMid(b), D.mass * (isMover(d) ? 0.7 : 1), 0.4, 0.1); }
    if (this.root) {
      const D = DEVICES[this.root.type], b = moveBox(this.root);
      if (D.wheel) put(R.ColliderDesc.cylinder((D.len * S) / 2 - 0.01, (D.size * S) / 2 + 0.012), boxMid(b), D.mass, 1.15 * sim.tune.grip, 0.15, axisQuat(this.root.dir));
      else put(cuboid(b), boxMid(b), D.mass * 0.3, 0.4, 0.1);
    }
    body.recomputeMassPropertiesFromColliders();
    if (had) { body.setLinvel(add(v0, cross(w0, sub(body.worldCom(), c0))), true); body.setAngvel(w0, true); }
    this.version = ++gen;
  }
  groups() {
    if (!this.robot) return ((G_LOOSE << 16) | 0xffff) >>> 0;
    const bit = 1 << (4 + this.robot.slot);
    return ((bit << 16) | (0xffff & ~bit)) >>> 0;
  }
  snap() { this.p0 = this.p1 || this.body.translation(); this.q0 = this.q1 || this.body.rotation(); this.p1 = this.body.translation(); this.q1 = this.body.rotation(); }
  // velocity just before the step, so impact speed is not already softened by the solver
  remember() { this.v = this.body.linvel(); this.w = this.body.angvel(); this.com = this.body.worldCom(); }
  velAt(p) { return add(this.v, cross(this.w, sub(p, this.com))); }
  local(p) { const l = rot(conj(this.body.rotation()), sub(p, this.body.translation())); return [l.x / S + OX, l.y / S, l.z / S + OZ]; }
  world(x, y, z) { return add(this.body.translation(), rot(this.body.rotation(), toLocal(x, y, z))); }
  get size() { return this.cells.size + this.devs.size + (this.root ? 1 : 0); }
}

export class Sim {
  constructor(RAPIER, tune = {}) {
    this.R = RAPIER;
    this.tune = { ...TUNE, ...tune };
    this.world = new RAPIER.World({ x: 0, y: -9.81 * this.tune.gravity, z: 0 });
    this.world.timestep = STEP;
    this.world.numSolverIterations = 8;
    this.queue = new RAPIER.EventQueue(true);
    this.owner = new Map(); this.pieces = new Set(); this.robots = []; this.bits = []; this.fx = []; this.time = 0;
    this.lastHit = null;
    const env = (hx, hy, hz, x, y, z, grip = 1, q) => {
      const d = RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(grip).setRestitution(0.1).setCollisionGroups(((G_ENV << 16) | 0xffff) >>> 0);
      if (q) d.setRotation(q);
      this.world.createCollider(d);
    };
    const A = ARENA.half, W = ARENA.wall / 2;
    env(A + 1, 0.5, A + 1, 0, -0.5, 0);
    for (const s of [1, -1]) { env(0.5, W + 1.5, A + 1, s * (A + 0.5), W + 1.5, 0, 0.3); env(A + 1, W + 1.5, 0.5, 0, W + 1.5, s * (A + 0.5), 0.3); }
    this.ramp = { x: -6.5, z: 2, w: 3, len: 4, h: 1.1 };
    this.addRamp(this.ramp);
  }
  addRamp({ x, z, w, len: l, h }) {
    const pts = [];
    for (const sx of [-w / 2, w / 2]) pts.push(sx, 0, -l / 2, sx, 0, l / 2, sx, h, l / 2, sx, h, l / 2 - 1.2);
    const d = this.R.ColliderDesc.convexHull(new Float32Array(pts)).setTranslation(x, 0, z).setFriction(1).setCollisionGroups(((G_ENV << 16) | 0xffff) >>> 0);
    this.world.createCollider(d);
  }

  // ---------- spawning ----------
  addRobot(def, pos, yaw = 0) {
    const slot = [0, 1, 2, 3].find((i) => !this.robots.some((r) => r.slot === i));
    const R = { def, slot, dead: false, input: { f: 0, t: 0, keys: new Set(), up: false }, held: new Set(), movers: [], wheels: [], pieces: new Set(), cells0: 0, lost: 0, main: null };
    const occ = occupancy(def), ok = reachable(def, occ), byGroup = new Map(), q = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    const inst = new Map(def.devs.filter((d) => ok.has(d)).map((d) => [d.id, { ...d, hp: DEVICES[d.type].hp, max: DEVICES[d.type].hp, robot: R, base: null, move: null, joint: null, on: false }]));
    const piece = (g) => { if (!byGroup.has(g)) byGroup.set(g, this.track(new Piece(this, R, g ? inst.get(g) : null))); return byGroup.get(g); };
    R.main = piece(0);
    for (const [k, c] of def.cells) if (ok.has(c)) { piece(c.g).cells.set(k, { ...c, hp: MATERIALS[c.m].tough }); R.cells0++; }
    for (const d of inst.values()) {
      d.base = piece(d.g);
      if (d.type === 'core') R.core = d;
      if (isWheel(d)) { d.move = this.track(new Piece(this, R, d)); R.wheels.push(d); }
      if (isMover(d)) { d.move = piece(d.id); R.movers.push(d); }
      d.base.devs.add(d);
    }
    for (const p of R.pieces) p.spawn(pos, q);
    for (const d of inst.values()) if (d.move) this.link(d);
    for (const d of R.movers) this.clear(d);
    this.robots.push(R);
    return R;
  }
  track(p) { this.pieces.add(p); p.robot?.pieces.add(p); return p; }
  removeRobot(R) {
    for (const p of [...this.pieces]) if (p.robot === R || p.from === R) this.drop(p);
    this.robots = this.robots.filter((r) => r !== R);
  }
  addBlock(mat, x, z, w = 6, h = 6, d = 6, y = 0) {
    const p = this.track(new Piece(this, null));
    for (let k = 0; k < d; k++) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) p.cells.set(key(OX - (w >> 1) + i, j, OZ - (d >> 1) + k), { m: mat, g: 0, p: 0, hp: MATERIALS[mat].tough });
    p.spawn(v3(x, y + 0.005, z), { x: 0, y: 0, z: 0, w: 1 });
    p.block = true;
    return p;
  }
  drop(p) {
    if (p.gone) return;
    p.gone = true;
    for (const h of p.handles) this.owner.delete(h);
    for (const d of p.devs) d.joint = null;
    if (p.root) p.root.joint = null;
    this.world.removeRigidBody(p.body);
    this.pieces.delete(p); p.robot?.pieces.delete(p);
  }
  link(d) {
    const a = axisOf(d), p = pivotOf(d), at = toLocal(...p);
    d.axis = v3(a[0], a[1], a[2]);
    d.joint = this.world.createImpulseJoint(this.R.JointData.revolute(at, at, d.axis), d.base.body, d.move.body, true);
    d.joint.setContactsEnabled(false);
    d.joint.configureMotorModel(this.R.MotorModel.ForceBased);
  }
  unlink(d) { if (d.joint) { this.world.removeImpulseJoint(d.joint, true); d.joint = null; } }
  // which way and how far each mover may turn without hitting its own robot
  clear(d) {
    const R = d.robot, moving = [], fixed = new Set();
    const below = new Set([d.move]);
    for (let n = 0; n < 6; n++) for (const q of R.movers.concat(R.wheels)) if (q.joint && below.has(q.base)) below.add(q.move);
    let r = 0.2;
    const ax = axisOf(d), pv = pivotOf(d);
    for (const p of R.pieces) for (const [k, o] of p.occ) {
      if (o === d) continue;
      const c = unkey(k);
      if (!below.has(p)) { fixed.add(k); continue; }
      moving.push(c);
      const e = [c[0] + 0.5 - pv[0], c[1] + 0.5 - pv[1], c[2] + 0.5 - pv[2]], t = e[0] * ax[0] + e[1] * ax[1] + e[2] * ax[2];
      r = Math.max(r, Math.sqrt(Math.max(0, e[0] ** 2 + e[1] ** 2 + e[2] ** 2 - t * t)) * S);
    }
    d.radius = r;
    const t = targetAngle(d);
    d.reach = sweep(d, moving, (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < GRID.x && y < GRID.y && z < GRID.z && fixed.has(key(x, y, z)), t);
    d.jammed = d.type === 'motor' && Math.abs(d.reach - t) > 1e-6;
    if (d.type === 'hinge' && d.joint) d.joint.setLimits(d.reach < 0 ? d.reach - 0.03 : -0.001, d.reach > 0 ? d.reach + 0.03 : 0.001);
    d.inertia = null;
  }

  // ---------- controls ----------
  angle(d) {
    const q = qmul(conj(d.base.body.rotation()), d.move.body.rotation());
    let a = 2 * Math.atan2(q.x * d.axis.x + q.y * d.axis.y + q.z * d.axis.z, q.w);
    if (a > Math.PI) a -= 2 * Math.PI; else if (a < -Math.PI) a += 2 * Math.PI;
    return a;
  }
  rate(d) { return dot(sub(d.move.body.angvel(), d.base.body.angvel()), rot(d.base.body.rotation(), d.axis)); }
  control(R) {
    const live = !R.dead, I = R.input, T = this.tune, B = R.main.body;
    for (const d of R.movers) {
      if (!d.joint) continue;
      const power = live && d.hp > 0, down = power && I.keys.has(d.key || (d.type === 'motor' ? 'Space' : 'KeyF'));
      if ((d.mode ?? (d.type === 'motor' ? 'toggle' : 'hold')) === 'toggle') { if (down && !d.was) d.on = !d.on; } else d.on = down;
      d.was = down;
      if (!power) { d.joint.setMotorMaxForce(d.type === 'motor' ? 2 : 15); d.joint.configureMotorVelocity(0, 5); continue; }
      const sp = (d.speed ?? 100) / 100;
      if (d.type === 'motor') {
        const top = Math.min(70, TIP_SPEED / d.radius) * sp, dir = d.rev ? -1 : 1, on = d.on && !d.jammed;
        d.joint.setMotorMaxForce(on ? MOTOR_TORQUE * T.weapon : 12);
        d.joint.configureMotorVelocity(on ? top * dir : 0, on ? 60 : 4);
      } else {
        const goal = d.on ? d.reach : 0, a = this.angle(d), v = clamp((goal - a) * 30, -1, 1) * (d.on ? 15 * sp : 5);
        d.joint.setMotorMaxForce((d.on ? 4500 : 900) * T.weapon);
        d.joint.configureMotorVelocity(v, 400);
      }
    }
    // drive: every wheel gets the ground speed its position needs for this forward speed and turn rate
    const q = B.rotation(), up = rot(q, v3(0, 1, 0)), flip = up.y < 0 ? -1 : 1, f = live ? I.f * 7.5 : 0, w = live ? I.t * 5.5 : 0;
    let grounded = 0;
    for (const d of R.wheels) {
      if (!d.joint || d.base !== R.main || d.dir > 1) continue;
      const rad = (DEVICES[d.type].size * S) / 2, x = (pivotOf(d)[0] - OX) * S, along = d.dir === 0 ? 1 : -1;
      const vz = f - flip * w * x, idle = !I.f && !I.t;
      d.joint.setMotorMaxForce((live ? (idle ? 0.35 : 1) * 330 * rad : 1.5) * T.drive * (R.wheels.length > 4 ? 4 / R.wheels.length : 1) * (d.hp > 0 ? 1 : 0));
      d.joint.configureMotorVelocity((live ? (vz / rad) * flip : 0) * along, 40);
      if (d.move.body.translation() && this.touching(d.move)) grounded++;
    }
    R.grounded = grounded;
    // help: steering and self-righting get a little torque so robots stay drivable
    if (live && grounded >= 2 && Math.abs(up.y) > 0.5) {
      const m = this.massOf(R), err = clamp(w - B.angvel().y, -6, 6);
      if (I.t || Math.abs(B.angvel().y) > 0.4) B.applyTorqueImpulse(v3(0, err * m * 4 * STEP, 0), true);
    }
    if (live && I.up) {
      const m = this.massOf(R), a = cross(up, v3(0, 1, 0)), n = len(a), ax = n < 0.05 ? rot(q, v3(0, 0, 1)) : mul(a, 1 / n), s = up.y > 0.97 ? 0 : 1, wv = B.angvel();
      B.applyTorqueImpulse(mul(sub(mul(ax, s * 9), mul(wv, 1.6)), m * 1.5 * STEP), true);
    }
  }
  touching(p) {
    let hit = false;
    const c = this.world.getCollider(p.handles[0]);
    this.world.contactPairsWith(c, (o) => { if (!this.owner.has(o.handle)) this.world.contactPair(c, o, (m) => { for (let i = 0; i < m.numContacts(); i++) if (m.contactDist(i) < 0.02) hit = true; }); });
    return hit;
  }
  massOf(R) { let m = 0; for (const p of R.pieces) m += p.body.mass(); return m; }

  // ---------- stepping ----------
  step() {
    this.world.gravity = { x: 0, y: -9.81 * this.tune.gravity, z: 0 };
    this.time += STEP;
    for (const R of this.robots) this.control(R);
    for (const p of this.pieces) p.remember();
    this.world.step(this.queue);
    const hits = [];
    this.queue.drainContactForceEvents((e) => {
      const a = this.owner.get(e.collider1()), b = this.owner.get(e.collider2());
      if (a || b) hits.push([e.collider1(), e.collider2(), a, b, e.totalForceMagnitude() * STEP]);
    });
    const worst = new Map(), dirty = new Set();
    for (const h of hits) this.impact(h, worst, dirty);
    for (const [p, h] of worst) if (!p.gone) this.stress(p, h, dirty);
    for (const p of dirty) if (!p.gone) this.settle(p);
    for (const p of this.pieces) {
      p.snap();
      if (p.p1.y < -5 || !Number.isFinite(p.p1.x)) { if (p !== p.robot?.main) this.drop(p); }
    }
    for (const b of this.bits) { b.age += STEP; b.p0 = b.p1; b.q0 = b.q1; b.p1 = b.body.translation(); b.q1 = b.body.rotation(); }
    while (this.bits.length && (this.bits[0].age > 7 || this.bits.length > MAX_BITS)) this.world.removeRigidBody(this.bits.shift().body);
  }

  impact([h1, h2, A, B, J], worst, dirty) {
    const c1 = this.world.getCollider(h1), c2 = this.world.getCollider(h2);
    if (!c1 || !c2 || A?.gone || B?.gone) return;
    let best = -1, pt = null, n = null;
    this.world.contactPair(c1, c2, (m, flipped) => {
      for (let i = 0; i < m.numContacts(); i++) {
        const s = m.contactImpulse(i);
        if (s <= best) continue;
        best = s;
        const c = flipped ? c2 : c1; // point 1 belongs to the pair's first collider
        pt = add(c.translation(), rot(c.rotation(), m.localContactPoint1(i)));
        n = m.normal();
      }
    });
    if (!pt) return;
    const rel = sub(A ? A.velAt(pt) : v3(0, 0, 0), B ? B.velAt(pt) : v3(0, 0, 0)), speed = len(rel), vn = Math.abs(dot(rel, n));
    if (vn < 1.2 && speed < 6) return;
    // energy of the hit: impulse times closing speed; grazing contact counts for a little
    const E = 0.5 * J * (vn + 0.15 * (speed - vn)) * this.tune.damage;
    if (E < 6) return;
    const a = A && this.touch(A, pt), b = B && this.touch(B, pt);
    const ha = a ? a.hard : 3, hb = b ? b.hard : 3;
    // the softer side takes more of it, and a narrow tip digs deeper than a flat face
    const before = this.lastHit?.t === this.time ? this.lastHit : { t: this.time, energy: 0, cells: 0 };
    let cells = 0;
    if (a) cells += this.damage(A, a, (E * hb) / (ha + hb) * (b ? b.sharp : A.root && isWheel(A.root) ? 0.15 : 1), pt, rel, dirty);
    if (b) cells += this.damage(B, b, (E * ha) / (ha + hb) * (a ? a.sharp : B.root && isWheel(B.root) ? 0.15 : 1), pt, rel, dirty);
    if (E > 25) {
      this.fx.push({ type: 'hit', p: pt, n, e: E, robots: [A?.robot, B?.robot], soft: [A, B].some((q) => q?.root && isWheel(q.root)) });
      this.lastHit = { t: this.time, energy: before.energy + E, cells: before.cells + cells };
    }
    for (const [p, h] of [[A, a], [B, b]]) if (p && h) { const w = worst.get(p); if (!w || w.J < J) worst.set(p, { J, at: h.at, n }); }
  }
  // what the piece is made of at the contact, and how pointed it is there
  touch(p, pt) {
    const l = p.local(pt), c = l.map(Math.floor);
    let at = null, hard = 3, n = 0;
    for (const [x, y, z, r] of NEAR) {
      if (r > 1.8 && at) break;
      const X = c[0] + x, Y = c[1] + y, Z = c[2] + z;
      if (X < 0 || Y < 0 || Z < 0 || X > 31 || Y > 31) continue;
      const o = p.occ.get(key(X, Y, Z));
      if (!o) continue;
      if (!at) { at = [X, Y, Z]; hard = o.type ? 3 : MATERIALS[o.m].hard; }
      n++;
    }
    return at && { at, hard, sharp: clamp(1.75 - (n - 4) * 0.06, 1, 1.75) };
  }
  damage(p, hit, E, pt, rel, dirty) {
    let broke = 0;
    const T = this.tune.strength, seen = new Set();
    for (const [x, y, z] of NEAR) {
      if (E < 1 || broke > 70) break;
      const X = hit.at[0] + x, Y = hit.at[1] + y, Z = hit.at[2] + z;
      if (X < 0 || Y < 0 || Z < 0 || X > 31 || Y > 31) continue;
      const k = key(X, Y, Z), o = p.occ.get(k);
      if (!o || seen.has(o)) continue;
      seen.add(o);
      if (o.type) {
        if (o.hp <= 0 || E < 25) { E *= 0.6; continue; }
        const take = Math.min(o.hp, (E * 0.8) / T);
        o.hp -= take; E -= take * T;
        if (o.hp <= 0) this.killDevice(o);
        continue;
      }
      const tough = MATERIALS[o.m].tough;
      if (E < tough * T * 0.12) break; // too weak to mark it
      const take = Math.min(o.hp, E / T);
      o.hp -= take; E -= take * T;
      if (o.hp <= 0.01) { p.cells.delete(k); p.occ.delete(k); broke++; this.bit(p, X, Y, Z, o, rel); dirty.add(p); }
      else p.version = ++gen;
    }
    if (broke && p.robot) p.robot.lost += broke;
    return broke;
  }
  // a cell that broke off becomes a small loose cube for a while
  bit(p, x, y, z, c, rel) {
    const w = p.world(x + 0.5, y + 0.5, z + 0.5), v = p.velAt(w), R = this.R, r = () => Math.random() - 0.5;
    const b = this.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(w.x, w.y, w.z).setRotation(p.body.rotation()).setLinvel(v.x + r() * 4 + rel.x * 0.12, v.y + Math.random() * 3, v.z + r() * 4 + rel.z * 0.12).setAngvel(v3(r() * 20, r() * 20, r() * 20)));
    const M = MATERIALS[c.m];
    this.world.createCollider(R.ColliderDesc.cuboid(S * 0.42, S * 0.42, S * 0.42).setMass(M.mass).setFriction(M.grip).setRestitution(M.bounce).setCollisionGroups(((G_BIT << 16) | G_ENV) >>> 0), b);
    const q = p.body.rotation();
    this.bits.push({ body: b, m: c.m, p: c.p, age: 0, p0: w, p1: w, q0: q, q1: q });
  }
  killDevice(d) {
    d.hp = 0;
    this.fx.push({ type: 'device', p: d.base.gone ? v3(0, 0, 0) : d.base.world(...pivotOf(d)), name: DEVICES[d.type].name });
    if (d.type === 'core') { d.robot.dead = true; this.fx.push({ type: 'dead', robot: d.robot, p: d.base.world(...pivotOf(d)) }); }
    if (d.move) { this.unlink(d); this.free(d.move); }
    d.base.version = ++gen;
  }
  // a piece that no longer belongs to a working robot
  free(p) {
    if (!p.robot) return;
    const R = p.robot;
    p.from = R; R.pieces.delete(p); p.robot = null;
    for (const h of p.handles) this.world.getCollider(h)?.setCollisionGroups(p.groups());
    p.body.wakeUp();
    for (const d of p.devs) if (d.move && d.joint) this.free(d.move);
    this.fx.push({ type: 'off', p: p.body.worldCom() });
  }

  // Load on the structure: a hit is carried to the rest of the piece through every slice between them.
  // Impulse plus leverage against the number and material of the links in that slice; the weakest one snaps.
  stress(p, { J, at, n }, dirty) {
    if (J < 12 || p.cells.size < 6) return;
    const anchor = p.root ? pivotOf(p.root) : p.local(p.body.worldCom()), T = this.tune.strength;
    const f = rot(conj(p.body.rotation()), n), dir = [Math.abs(f.x), Math.abs(f.y), Math.abs(f.z)]; // push direction in the piece's own axes
    let worst = null;
    for (let a = 0; a < 3; a++) {
      const from = at[a], to = Math.floor(anchor[a]), s = Math.sign(to - from);
      for (let c = from; c !== to; c += s) {
        const far = this.beyond(p, at, a, c, s); // cells on the hit side of the slice
        if (!far) continue;
        let hold = 0, lo = [99, 99], hi = [-1, -1];
        for (const k of far.edge) {
          const q = unkey(k), o = p.occ.get(k), t = [...q]; t[a] += s;
          const o2 = p.occ.get(key(...t));
          hold += Math.min(o.type ? 60 : MATERIALS[o.m].link, o2.type ? 60 : MATERIALS[o2.m].link);
          [q[(a + 1) % 3], q[(a + 2) % 3]].forEach((v, i) => { lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v); });
        }
        const b1 = dir[(a + 1) % 3], b2 = dir[(a + 2) % 3], side = Math.hypot(b1, b2); // only sideways push bends the piece
        const depth = side < 0.01 ? 1 : (b1 * (hi[0] - lo[0] + 1) + b2 * (hi[1] - lo[1] + 1)) / (b1 + b2), arm = Math.abs(c - from) * side;
        const share = 1 - far.mass / p.body.mass(); // the hit side's own inertia absorbs the rest
        const r = (J * Math.max(0.1, share) * (0.5 + (0.45 * arm) / depth)) / (hold * T);
        if (r > 1 && (!worst || r > worst.r)) worst = { r, far, a, s };
      }
    }
    if (!worst) return;
    for (const k of worst.far.edge) p.broken.add(k * 8 + worst.a * 2 + (worst.s > 0 ? 0 : 1));
    this.fx.push({ type: 'snap', p: p.world(...at) });
    dirty.add(p);
  }
  beyond(p, at, a, c, s) {
    const k0 = key(...at), seen = new Set([k0]), st = [k0], edge = [];
    if (!p.occ.has(k0)) return null;
    let mass = 0;
    while (st.length) {
      const k = st.pop(), q = unkey(k), o = p.occ.get(k);
      if (o.type) return null; // devices are solid, never cut through one
      mass += MATERIALS[o.m].mass;
      for (let d = 0; d < 6; d++) {
        const nk = this.joined(p, k, q, o, d);
        if (nk < 0) continue;
        if (q[a] === c && d === a * 2 + (s > 0 ? 0 : 1)) { edge.push(k); continue; }
        if (!seen.has(nk)) { seen.add(nk); st.push(nk); }
      }
    }
    return edge.length ? { edge, mass } : null;
  }
  // key of the neighbour welded to this cell in direction d, or -1
  joined(p, k, q, o, d) {
    const X = q[0] + DIRS[d][0], Y = q[1] + DIRS[d][1], Z = q[2] + DIRS[d][2];
    if (X < 0 || Y < 0 || Z < 0 || X > 31 || Y > 31) return -1;
    const nk = key(X, Y, Z), o2 = p.occ.get(nk);
    if (!o2) return -1;
    if (o2 === o) return nk;
    if (p.broken.has(k * 8 + d) || p.broken.has(nk * 8 + opp(d))) return -1;
    const g = faceGroup(o, q[0], q[1], q[2], d);
    return g !== null && g === faceGroup(o2, X, Y, Z, opp(d)) ? nk : -1;
  }

  // after cells were lost: split off what is no longer attached, then refresh colliders and clearances
  settle(p) {
    // wheels have no cells in their parent, so look them up through the face they sit on
    const wheels = [...p.devs].filter(isWheel);
    const seen = new Set(), parts = [];
    for (const k0 of p.occ.keys()) {
      if (seen.has(k0)) continue;
      const part = { keys: [], units: new Set() }, st = [k0];
      seen.add(k0);
      while (st.length) {
        const k = st.pop(), q = unkey(k), o = p.occ.get(k);
        part.keys.push(k); part.units.add(o);
        for (let d = 0; d < 6; d++) { const nk = this.joined(p, k, q, o, d); if (nk >= 0 && !seen.has(nk)) { seen.add(nk); st.push(nk); } }
      }
      parts.push(part);
    }
    for (const w of wheels) {
      const host = parts.find((t) => devCells(w).some(([x, y, z]) => {
        const [dx, dy, dz] = DIRS[opp(w.dir)], k = key(x + dx, y + dy, z + dz), o = p.occ.get(k);
        return o && t.units.has(o) && faceGroup(o, x + dx, y + dy, z + dz, w.dir) === w.g;
      }));
      if (host) host.units.add(w); else { p.devs.delete(w); this.unlink(w); if (w.move) this.free(w.move); }
    }
    const core = p.robot && p === p.robot.main ? p.robot.core : null;
    const keep = parts.find((t) => t.units.has(p.root) || (core && t.units.has(core))) || parts.sort((a, b) => b.keys.length - a.keys.length)[0];
    if (!keep) { if (p !== p.robot?.main) this.drop(p); return; }
    const R = p.robot;
    for (const t of parts) if (t !== keep) this.split(p, t);
    if (p.block && p.cells.size < 3) { this.drop(p); return; }
    p.rebuild();
    if (R && !R.dead) for (const d of R.movers) if (d.joint && d.move.robot) this.clear(d);
  }
  split(p, part) {
    const devs = [...part.units].filter((o) => o.type);
    if (part.keys.length <= 2 && !devs.length) {
      for (const k of part.keys) { const [x, y, z] = unkey(k); this.bit(p, x, y, z, p.cells.get(k), v3(0, 0, 0)); p.cells.delete(k); }
      if (p.robot) p.robot.lost += part.keys.length;
      return;
    }
    const n = this.track(new Piece(this, null));
    n.from = p.robot || p.from; n.broken = new Set(p.broken);
    for (const k of part.keys) if (p.cells.has(k)) { n.cells.set(k, p.cells.get(k)); p.cells.delete(k); }
    if (p.robot) p.robot.lost += n.cells.size;
    const old = p.body;
    for (const d of devs) { p.devs.delete(d); n.devs.add(d); d.base = n; }
    n.spawn(old.translation(), old.rotation());
    n.body.setLinvel(p.velAt(n.body.worldCom()), true); n.body.setAngvel(p.w, true);
    n.p0 = p.p0; n.q0 = p.q0;
    for (const d of devs) if (d.joint) { this.unlink(d); this.free(d.move); this.link(d); d.joint.setMotorMaxForce(1); d.joint.configureMotorVelocity(0, 1); }
    this.fx.push({ type: 'off', p: n.body.worldCom() });
  }
  takeFx() { const f = this.fx; this.fx = []; return f; }
  destroy() { this.queue.free(); this.world.free(); }
}
