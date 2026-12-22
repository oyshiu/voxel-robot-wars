// Physics and damage for shaped robots. Runs without a screen.
import { MATERIALS, coreHealth } from './materials.js';
import { pointsOf, centre, volume, random } from './geom.js';
import { jaw, letGo, forget } from './jaws.js';
import { Traps } from './traps.js';
import { STEP, HALF } from './space.js';
import { link, reach, islands, pick, chunksOf } from './links.js';

export { STEP, HALF };
export const TUNE = { gravity: 1.6, power: 1, dummy: 1, damage: 1 };
const G_ENV = 1, G_LOOSE = 2, G_BIT = 4;
export const COUNT = 10; // seconds a robot may lie there without being able to drive
const RISE = 5.5, TUMBLE = 12; // a robot thrown up faster (m/s) or spinning faster (rad/s) than this is slowed down
const AHEAD = 0.3; // metres the physics looks ahead of fast things, more than a blade tip moves in one step, so weapons stop at the surface instead of inside
const ROLL = 5; // how hard a robot can push itself off its back: enough for one that lies on something tall or round, not for a flat one
// Damage help, tuned with test fights between the example robots so that no kind of weapon wins almost every time
const SCRAPE = 0.12; // a fast blade that only slides along bites this much
const SWING = 3.5; // a hammer at full swing: few hits, so each one counts
const SMASH = 4000; // but no single swing or punch breaks a whole robot: this is all the energy one can deliver
const SHOCK = 0.6, HEAVY = 500; // a heavy blow on armour or a weapon still shakes the core: this much of everything above HEAVY goes through
const CUT = 0.65; // what a spinning weapon does when it reaches the core itself: it gets there often
const RAM = 0.5; // help: just driving into the other robot, wedge first or not, hurts less than a weapon
const THROW = 0.12; // a lifter throws, it does not smash
const PUNCH = 2.5; // a piston hits once and then has to pull back
const SHOVE = 4.5; // help: a punch sends the other robot off at this speed (m/s)
const KICKUP = 2.6; // help: a drum throws the other robot up, at most this fast (m/s)
const REFILL = 2.6; // seconds a flipper needs before it can throw again
const TRACK = 0.8; // tracks push harder than wheels but run slower
const CHEW = 3; // weapons cut through armour and other weapons faster than through a core
const EDGE = 0.4; // a running weapon wears down this much from its own hits
const FALL = 0.2; // help: the core takes less from landing on the floor or hitting a wall than from a weapon
const LAND = 0.7, AIRTIME = 1.6, LANDING = { swing: 60, flip: 265, grab: 950, crush: 500, punch: 550 }; // but a robot that was thrown or is being carried feels it when it comes down or meets a wall: this much of the energy, until this many seconds after it was let go, and at most so much per throw or hold
const OWN_HIT = 0.5; // help: hitting yourself hurts half as much
const v3 = (x, y, z) => ({ x, y, z }), add = (a, b) => v3(a.x + b.x, a.y + b.y, a.z + b.z), sub = (a, b) => v3(a.x - b.x, a.y - b.y, a.z - b.z), mul = (a, s) => v3(a.x * s, a.y * s, a.z * s);
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z, len = (a) => Math.hypot(a.x, a.y, a.z), cross = (a, b) => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export function rot(q, v) { const u = v3(q.x, q.y, q.z), t = mul(cross(u, v), 2); return add(add(v, mul(t, q.w)), cross(u, t)); }
const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w }), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let stamp = 0;
const kindFast = (k) => k !== 'wheel';

// One rigid thing: a chassis, the lift arm, a wheel, or something that came off
class Piece {
  // group: the mover that carries it. self: it can hit its own robot
  constructor(sim, robot, kind, parts = [], wheel = null, group = 0, self = false) {
    Object.assign(this, { sim, robot, kind, wheel, group, self, version: ++stamp, handles: [], gone: false, age: 0 });
    this.parts = parts.map((p) => (p.state ? p : { ...p, state: p.chunks.map((c) => ({ poly: c, c: centre(c), share: volume(c) / volume(p.poly), hp: MATERIALS[p.mat].tough * p.extra, off: [0, 0, 0] })), full: p.chunks.length, hurt: 0 }));
  }
  spawn(pos, q) {
    const R = this.sim.R;
    this.body = this.sim.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation(q).setCanSleep(!this.robot).setLinearDamping(0.02).setAngularDamping(0.05).setCcdEnabled(kindFast(this.kind)));
    this.rebuild(); this.snap(); this.snap();
  }
  rebuild() {
    if (this.robot) for (const d of this.robot.movers) if (d.piece === this) d.grip = d.bite = null; // new colliders need their grip set again
    const { sim, body } = this, { R, world } = sim, had = this.handles.length > 0, c0 = had && body.worldCom(), v0 = had && body.linvel(), w0 = had && body.angvel();
    for (const h of this.handles) { sim.owner.delete(h); const c = world.getCollider(h); if (c) world.removeCollider(c, false); }
    this.handles = [];
    const put = (desc, mass, grip, info) => {
      if (!desc) return;
      desc.setMass(mass).setFriction(grip).setRestitution(info.mat === 'rubber' ? 0.2 : 0.08).setFrictionCombineRule(R.CoefficientCombineRule.Multiply).setCollisionGroups(this.groups()).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(400).setActiveHooks(this.self ? R.ActiveHooks.FILTER_CONTACT_PAIRS : R.ActiveHooks.NONE);
      const h = world.createCollider(desc, body).handle; this.handles.push(h); sim.owner.set(h, { piece: this, ...info });
    };
    const hull = (poly) => R.ColliderDesc.convexHull(new Float32Array(pointsOf(poly).flat()));
    const k = this.robot?.weight ?? 1;
    for (const p of this.parts) {
      const M = MATERIALS[p.mat];
      if (p.state.length === p.full) put(hull(p.poly), p.mass * k, M.grip, { part: p, key: p.key, mat: p.mat });
      else for (const c of p.state) put(hull(c.poly), p.mass * k * c.share, M.grip, { part: p, key: p.key, chunk: c, mat: p.mat });
    }
    if (this.wheel) { const w = this.wheel; put(R.ColliderDesc.roundCylinder(w.w / 2 - 0.02, w.r - 0.02, 0.02).setTranslation(w.x, w.y, w.z).setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }), w.mass * k, 1.15, { key: w.key, mat: 'rubber' }); }
    body.recomputeMassPropertiesFromColliders();
    if (had) { body.setLinvel(add(v0, cross(w0, sub(body.worldCom(), c0))), true); body.setAngvel(w0, true); }
    this.version = ++stamp;
  }
  groups() { if (!this.robot) return ((G_LOOSE << 16) | 0xffff) >>> 0; const bit = 1 << (4 + this.robot.slot), swing = bit << 3; return (this.self ? (swing << 16) | 0xffff : (bit << 16) | (0xffff & ~bit)) >>> 0; }
  snap() { this.p0 = this.p1 || this.body.translation(); this.q0 = this.q1 || this.body.rotation(); this.p1 = this.body.translation(); this.q1 = this.body.rotation(); }
  remember() { this.v = this.body.linvel(); this.w = this.body.angvel(); this.com = this.body.worldCom(); }
  velAt(p) { return add(this.v, cross(this.w, sub(p, this.com))); }
  local(p) { return rot(conj(this.body.rotation()), sub(p, this.body.translation())); }
  at(p) { return add(this.body.translation(), rot(this.body.rotation(), p)); }
}

export class Sim {
  constructor(RAPIER, tune = {}, seed = Date.now(), arena = null, quiet = false) { // the same seed gives the same fight. arena: one with traps, see traps.js
    this.random = random(seed);
    Object.assign(this, { R: RAPIER, tune: { ...TUNE, ...tune }, owner: new Map(), pieces: new Set(), robots: [], fx: [], time: 0 });
    this.world = new RAPIER.World({ x: 0, y: -9.81 * this.tune.gravity, z: 0 }); this.world.timestep = STEP; this.world.numSolverIterations = 8;
    this.queue = new RAPIER.EventQueue(true); this.hooks = { filterContactPair: (a, b) => (this.collides(this.owner.get(a), this.owner.get(b)) ? RAPIER.SolverFlags.COMPUTE_IMPULSE : null), filterIntersectionPair: () => true };
    const env = this.slab = (hx, hy, hz, x, y, z, grip) => this.world.createCollider(this.solid(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(grip)));
    if (arena) this.traps = new Traps(this, arena, quiet); else env(HALF + 1, 0.5, HALF + 1, 0, -0.5, 0, 1);
    for (const s of [1, -1]) { env(0.5, 15, HALF + 1, s * (HALF + 0.5), 15, 0, 0.3); env(HALF + 1, 15, 0.5, 0, 15, s * (HALF + 0.5), 0.3); } // far taller than they look, so nothing is thrown out
  }
  solid(desc) { return desc.setRestitution(0.1).setCollisionGroups(((G_ENV << 16) | 0xffff) >>> 0); } // part of the arena
  addRobot(def, pos, yaw = 0, weight = 1) {
    const slot = [0, 1, 2].find((i) => !this.robots.some((r) => r.slot === i)), q = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    const R = { def, slot, weight, input: { f: 0, t: 0, lift: false, keys: new Set(), up: false }, wheels: [], movers: [], groups: new Map(), pieces: new Set(), health: 1, dead: false, lost: 0, over: 0, idle: 0, count: 0 }, core = def.parts.find((p) => p.core); R.hp = R.maxHp = coreHealth(core.mat, volume(core.poly));
    R.mass = (def.parts.reduce((m, p) => m + p.mass, 0) + def.wheels.reduce((m, w) => m + w.mass, 0)) * weight;
    // which parts of this robot can hit each other: pairs on one mover are looked up, parts on two movers always can unless they touch at rest
    R.up = new Map(def.movers.map((m) => [m.key, m.group])); R.hits = new Map(); R.close = new Set();
    for (const m of def.movers) { for (const [a, b, from] of m.hits || []) R.hits.set(`${a}|${b}`, from).set(`${b}|${a}`, from); for (const [a, b] of m.close || []) R.close.add(`${a}|${b}`).add(`${b}|${a}`); }
    const self = (g) => !!g && (def.movers.length > 1 || !!def.movers[0].hits?.length);
    const spawn = (...a) => { const p = this.track(new Piece(this, R, ...a)); p.spawn(pos, q); return p; };
    for (const g of [0, ...def.movers.map((m) => m.key)]) R.groups.set(g, spawn(g ? 'moving' : 'body', def.parts.filter((p) => p.group === g), null, g, self(g)));
    const seats = new Map([...R.groups].map(([g, p]) => [p, link(p.parts, g)]));
    R.main = R.groups.get(0); R.core = R.main.parts.find((p) => p.core);
    for (const w of def.wheels) { const base = R.groups.get(w.group) || R.main, piece = spawn('wheel', [], w, w.group || 0, self(w.group)); R.wheels.push({ ...w, hp: 1600, base, piece, spot: w.track ? null : seats.get(base)(w), joint: this.hinge(base, piece, w, v3(1, 0, 0)) }); }
    for (const m of def.movers) {
      const base = R.groups.get(m.group) || R.main, piece = R.groups.get(m.key), axis = v3(...m.axis), d = { ...m, axis, base, piece, on: false, kick: 0, a: 0, halt: Infinity, gas: 1, hold: null, ahead: -9, stuck: m.stuck || [], joint: this.hinge(base, piece, v3(...m.pivot), axis, m.type === 'slide') }; let far = 0.12;
      for (const p of piece.parts) for (const c of pointsOf(p.poly)) { d.ahead = Math.max(d.ahead, c[2]); const e = sub(v3(...c), v3(...m.pivot)), t = dot(e, axis); far = Math.max(far, Math.sqrt(Math.max(0, dot(e, e) - t * t))); }
      d.radius = far; if (m.type === 'hinge') d.joint.setLimits(-0.004, Math.max(0.01, m.max)); if (m.type === 'slide') d.joint.setLimits(-0.002, m.reach); d.joint.setContactsEnabled(piece.self); R.movers.push(d);
    }
    this.unjam(R); this.robots.push(R); return R;
  }
  unjam(R) { const has = (k) => R.wheels.some((w) => w.key === k && w.joint) || [...R.pieces].some((p) => p.parts.some((q) => q.key === k)); for (const d of R.movers) d.jammed = d.stuck.some(([a, b]) => has(a) && has(b)); }
  collides(A, B) {
    const R = A?.piece.robot; if (!R || R !== B?.piece.robot) return true; if (A.piece === B.piece) return false;
    const line = (g) => { const l = []; for (let k = g; k; k = R.up.get(k)) l.push(k); return l; }, a = line(A.piece.group), b = line(B.piece.group), only = [...a.filter((g) => !b.includes(g)), ...b.filter((g) => !a.includes(g))], k = `${A.key}|${B.key}`;
    if (only.length === 1) { const from = R.hits.get(k); return from !== undefined && R.movers.find((d) => d.key === only[0]).a > from; }
    return only.length > 1 && !R.close.has(k);
  }
  hinge(a, b, at, axis, slide = false) { const p = v3(at.x, at.y, at.z), j = this.world.createImpulseJoint(this.R.JointData[slide ? 'prismatic' : 'revolute'](p, p, axis), a.body, b.body, true); j.setContactsEnabled(false); j.configureMotorModel(this.R.MotorModel.ForceBased); return j; }
  track(p) { this.pieces.add(p); p.robot?.pieces.add(p); return p; }
  removeRobot(R) { for (const p of [...this.pieces]) if (p.robot === R || p.from === R) this.drop(p); this.robots = this.robots.filter((r) => r !== R); }
  drop(p) { if (p.gone) return; forget(this, p); p.gone = true; if (p.robot) for (const d of [...p.robot.movers, ...p.robot.wheels]) if (d.piece === p || d.base === p) this.unlink(d); for (const h of p.handles) this.owner.delete(h); this.world.removeRigidBody(p.body); this.pieces.delete(p); p.robot?.pieces.delete(p); }

  // ---------- controls ----------
  grip(d, least) { for (const h of d.piece.handles) this.world.getCollider(h)?.setFriction(Math.max(least, MATERIALS[this.owner.get(h).mat].grip)); }
  angle(d) { // how far a hinge has swung from rest
    const c = conj(d.base.body.rotation()), b = d.piece.body.rotation(), x = c.w * b.x + c.x * b.w + c.y * b.z - c.z * b.y, y = c.w * b.y - c.x * b.z + c.y * b.w + c.z * b.x, z = c.w * b.z + c.x * b.y - c.y * b.x + c.z * b.w, w = c.w * b.w - c.x * b.x - c.y * b.y - c.z * b.z;
    let t = 2 * Math.atan2(x * d.axis.x + y * d.axis.y + z * d.axis.z, w); if (t > Math.PI) t -= 2 * Math.PI; if (t < -Math.PI) t += 2 * Math.PI; return t < -1.5 ? t + 2 * Math.PI : t;
  }
  turning(w) { return dot(sub(w.piece.body.angvel(), w.base.body.angvel()), rot(w.base.body.rotation(), v3(1, 0, 0))); } // how fast a wheel rolls forward
  slid(d) { const p = v3(...d.pivot); return dot(sub(d.base.local(d.piece.at(p)), p), d.axis); } // how far a piston is out
  top(d) { return Math.min(d.cap || 80, 32 / d.radius) * d.speed; } // full speed of a spinning weapon
  rate(d) { if (d.type === 'slide') { const p = d.piece.at(v3(...d.pivot)), at = (P) => add(P.body.linvel(), cross(P.body.angvel(), sub(p, P.body.worldCom()))); return Math.abs(dot(sub(at(d.piece), at(d.base)), rot(d.base.body.rotation(), d.axis))); } return Math.abs(dot(sub(d.piece.body.angvel(), d.base.body.angvel()), rot(d.base.body.rotation(), d.axis))); }
  control(R) {
    const I = R.input, live = !R.dead, B = R.main.body, q = B.rotation(), up = rot(q, v3(0, 1, 0)), flip = up.y < 0 ? -1 : 1, T = this.tune.power; let busy = false, plant = false;
    for (const d of R.movers) {
      const J = d.joint; if (!J) continue; d.a = d.type === 'hinge' ? this.angle(d) : d.type === 'slide' ? this.slid(d) : 0; const down = live && I.keys.has(d.bind), tap = down && !d.held; d.held = down;
      if (!live) { letGo(this, d); J.setMotorMaxForce(d.type === 'motor' ? 2 : 20); J.configureMotorVelocity(0, 5); continue; }
      if (d.type === 'motor') { // the key switches it on and off
        if (tap) d.on = !d.on; const go = d.on && !d.jammed; if (go !== d.bite) { d.bite = go; this.grip(d, go ? 1 : 0); } J.setMotorMaxForce(go ? d.torque * T : 10); J.configureMotorVelocity(go ? this.top(d) * d.rev : 0, go ? 60 : 4); continue;
      }
      if (d.act === 'grab' || d.act === 'crush') { if (jaw(this, R, d, down) && !d.hold) busy = true; continue; }
      if (d.type === 'slide') { // tap: punches out and pulls back. lift: pushes slowly
        if (tap && d.a < d.reach * 0.2) { d.kick = 0.3; d.spent = 0; d.throws = {}; } d.kick = Math.max(0, d.kick - STEP); if (d.a > d.reach - 0.03) d.kick = 0; d.fresh = d.kick ? 0.1 : Math.max(0, (d.fresh || 0) - STEP); if (d.kick) { R.steady = 0.4; plant = true; } if (!I.lift) d.halt = Infinity;
        J.setMotorMaxForce((d.kick ? 20000 : I.lift ? 6000 : 2500) * T); J.configureMotorVelocity(d.kick ? 9 : clamp(((I.lift ? Math.min(d.reach, d.halt) : 0) - d.a) * 14, -1.2, 0.8), 8000); continue;
      }
      const flip = d.act === 'flip', lift = I.lift && !flip; if (flip) d.gas = Math.min(1, d.gas + STEP / REFILL);
      // tap: full power until the top, then it drops back on its own. lift: slow and strong, holds while the key is down
      const a = d.a; if (tap && a < 0.3 && (!flip || d.gas >= 1)) { d.kick = 0.2 + d.max * 0.13; d.spent = 0; d.throws = {}; if (flip) d.gas = 0; } d.kick = Math.max(0, d.kick - STEP); if (a > d.max - (d.max > 1.4 ? 0.03 : 0.12)) d.kick = 0; d.fresh = d.kick ? 0.1 : Math.max(0, (d.fresh || 0) - STEP);
      // help: what a hinge carries is slick while it digs in and grips once it lifts, and the frame resists being kicked over
      const grip = d.kick || lift ? 0.75 : 0; if (grip !== d.grip) { d.grip = grip; this.grip(d, grip); }
      if (d.kick) R.steady = 0.7; if (d.kick || lift) busy = true;
      if (d.kick && flip) { J.setMotorMaxForce(7500 * T); J.configureMotorVelocity(12.5, 1500); }
      else if (d.kick) { const over = d.max > 1.4; if (over) plant = true; J.setMotorMaxForce((over ? 5200 : 3100) * T); J.configureMotorVelocity(over ? 22 : 10.4, 900); }
      else { if (!lift) d.halt = Infinity; const goal = lift ? Math.min(0.62, d.max, d.halt) : 0; J.setMotorMaxForce(lift ? 3400 : 900); J.configureMotorVelocity(clamp((goal - a) * 14, lift ? -1.5 : d.max > 1.4 ? -9 : -5, 2.2), 1500); }
    }
    R.steady = Math.max(0, (R.steady || 0) - STEP);
    if (live && (R.steady || busy) && up.y > 0.2) { const side = rot(q, v3(1, 0, 0)), ahead = rot(q, v3(0, 0, 1)); B.applyTorqueImpulse(mul(side, clamp(-dot(B.angvel(), side) * 22 + Math.asin(clamp(ahead.y, -1, 1)) * 45, -34, 34) * R.mass * STEP), true); }
    // help: a robot whose spinner just hit something digs in instead of being thrown about by its own weapon
    R.brace = Math.max(0, (R.brace || 0) - STEP);
    // help: a hammer or a piston pushes back on its own robot. Without this it rears up and slides back, and the hammer passes over everything
    if (plant && up.y > 0.4) { const v = B.linvel(); R.pace ||= v; B.setAngvel(mul(up, dot(B.angvel(), up)), true); B.setLinvel(v3(R.pace.x, Math.min(v.y, 0), R.pace.z), true); }
    else R.pace = null;
    if (!plant && live && R.brace && Math.abs(up.y) > 0.3) { const v = B.linvel(), a = B.angvel(), turn = mul(up, dot(a, up)); B.setAngvel(add(turn, mul(sub(a, turn), 0.6)), true); if (v.y > 0) B.setLinvel(v3(v.x, v.y * 0.6, v.z), true); }
    const f = live ? I.f * 6.5 : 0, w = live ? I.t * 4.6 : 0, idle = !I.f && !I.t; let grounded = 0;
    for (const d of R.wheels) {
      if (!d.joint || d.base !== R.main) continue;
      d.joint.setMotorMaxForce((live ? (idle ? 0.3 : 1) * 2.7 * R.mass * d.r : 1.5));
      d.joint.configureMotorVelocity((((d.track ? TRACK : 1) * f - flip * w * d.x) / d.r) * flip, 40);
      if (this.touching(d.piece)) grounded++;
    }
    R.grounded = grounded;
    // out as well when it cannot drive: no wheel on anything for a while. Being thrown or pushed about does not count
    const stuck = live && !this.robots.some((r) => r.dead) && !(Math.abs(up.y) > 0.35 && R.wheels.some((d) => d.joint && d.base === R.main && this.touching(d.piece, true))); R.idle = stuck ? R.idle + STEP : Math.max(0, R.idle - STEP * 20); if (!R.idle) R.count = 0;
    if (R.idle > 1 && (R.count || len(B.linvel()) < 1)) { R.count += STEP; if (R.count >= COUNT) { R.dead = true; this.fx.push({ type: 'dead', robot: R, p: B.worldCom(), counted: true }); } }
    if (live && grounded >= 2 && Math.abs(up.y) > 0.5) { const err = clamp(w - B.angvel().y, -6, 6); if (I.t || Math.abs(B.angvel().y) > 0.4) B.applyTorqueImpulse(v3(0, err * R.mass * 4 * STEP, 0), true); }
    if (live && I.up) { const a = cross(up, v3(0, 1, 0)), n = len(a), ax = n < 0.05 ? rot(q, v3(0, 0, 1)) : mul(a, 1 / n); B.applyTorqueImpulse(mul(sub(mul(ax, up.y > 0.97 ? 0 : ROLL * I.up), mul(B.angvel(), 1.6)), R.mass * 1.5 * STEP), true); }
    // counts a flip once the robot has gone past its side
    if (up.y < -0.3 && !R.isOver) { R.isOver = true; R.over++; this.fx.push({ type: 'flip', robot: R }); } else if (up.y > 0.4) R.isOver = false;
  }
  // does a wheel stand on the floor (or, with any, on whatever is not its own robot)?
  touching(p, any = false) { let hit = false; const c = this.world.getCollider(p.handles[0]); if (c) this.world.contactPairsWith(c, (o) => { const w = this.owner.get(o.handle); if (!w || (any && w.piece.robot !== p.robot)) this.world.contactPair(c, o, (m) => { for (let i = 0; i < m.numContacts(); i++) if (m.contactDist(i) < 0.02) hit = true; }); }); return hit; }

  // ---------- stepping ----------
  step() {
    this.world.gravity = { x: 0, y: -9.81 * this.tune.gravity, z: 0 }; this.time += STEP;
    for (const R of this.robots) this.control(R);
    for (const p of this.pieces) p.remember();
    for (const R of this.robots) for (const d of R.movers) if (d.joint) {
      const rate = this.rate(d), quick = rate * (d.type === 'slide' ? 1 : d.radius) > 5; d.fast = Math.max(rate, (d.fresh && d.fast) || 0); // the best speed of this swing, before the hit slows it down
      if (quick !== !!d.quick) { d.quick = quick; d.piece.body.enableCcd(!quick); d.piece.body.setSoftCcdPrediction(quick ? AHEAD : 0); }
    }
    this.traps?.step(); this.world.step(this.queue, this.hooks);
    for (const R of this.robots) this.settle(R);
    const hits = []; this.queue.drainContactForceEvents((e) => hits.push([e.collider1(), e.collider2(), e.totalForceMagnitude() * STEP]));
    const dirty = new Set(); for (const h of hits) this.impact(h, dirty);
    this.tidy(dirty);
    for (const p of [...this.pieces]) { p.snap(); if (!p.robot) p.age += STEP; if ((p.p1.y < -5 || (p.small && p.age > 9)) && p !== p.robot?.main) this.drop(p); }
    const loose = [...this.pieces].filter((p) => p.small); for (const p of loose.slice(0, Math.max(0, loose.length - 60))) this.drop(p);
  }
  // help: a big hit still throws a robot over, but not up to the roof or into a blur. Not for weapons: a hammer has to rise that fast
  settle(R) {
    if (this.time < R.flung) return; // a floor flipper may throw higher
    for (const p of R.pieces) if (p.kind !== 'moving') { const v = p.body.linvel(); if (v.y > RISE) p.body.setLinvel(v3(v.x, RISE + (v.y - RISE) * 0.5, v.z), true); }
    const w = R.main.body.angvel(), n = len(w); if (n > TUMBLE && !R.pace) R.main.body.setAngvel(mul(w, (TUMBLE + (n - TUMBLE) * 0.8) / n), true);
  }
  tidy(dirty) { for (const p of dirty) if (!p.gone) { if (p.parts.length || p.wheel) p.rebuild(); else if (p !== p.robot?.main) this.drop(p); } }
  impact([h1, h2, J], dirty) {
    const A = this.owner.get(h1), B = this.owner.get(h2), c1 = this.world.getCollider(h1), c2 = this.world.getCollider(h2); if (!c1 || !c2 || (!A && !B) || A?.piece.gone || B?.piece.gone) return;
    let best = -1, pt = null, n = null;
    this.world.contactPair(c1, c2, (m, flipped) => { for (let i = 0; i < m.numContacts(); i++) { const s = m.contactImpulse(i); if (s <= best) continue; best = s; const c = flipped ? c2 : c1; pt = add(c.translation(), rot(c.rotation(), m.localContactPoint1(i))); n = m.normal(); } });
    const own = A && B && A.piece.robot && A.piece.robot === B.piece.robot; if (!pt) return;
    if (own) for (const d of A.piece.robot.movers) if (d.type !== 'motor' && (d.piece === A.piece || d.piece === B.piece)) { d.kick = 0; d.halt = Math.min(d.halt, d.a); } // a hinge that runs into its own robot stops pushing
    if (!own && A?.piece.robot && B?.piece.robot) { this.launch(A, B); this.launch(B, A); }
    const rel = sub(A ? A.piece.velAt(pt) : v3(0, 0, 0), B ? B.piece.velAt(pt) : v3(0, 0, 0)), speed = len(rel), vn = Math.abs(dot(rel, n)); if (vn < 1.3 && speed < 9) return;
    // energy of the hit; a fast blade that only scrapes along still bites
    let E = 0.5 * J * (vn + (speed > 9 ? SCRAPE * (speed - vn) : 0)) * this.tune.damage; if (E < 15) return;
    if (own) E *= OWN_HIT;
    const trap = A?.trap || B?.trap; if (trap) { E = Math.min(E * trap.bite, trap.most); J = Math.min(J, trap.pull); }
    const weapon = (o) => o?.piece.robot?.movers.find((d) => d.piece === o.piece && (d.type === 'motor' ? d.on : d.fresh)), wa = weapon(A), wb = weapon(B), over = (d) => d && d.type === 'hinge' && d.act !== 'flip' && d.max > 1.4, punch = (d) => d?.type === 'slide' && d.fast > 3, cuts = (d) => punch(d) || (d && (d.type === 'motor' || over(d)) && d.fast > 8); // fast: the speed before this hit, which can stop a heavy bar dead
    if (!own) { if ([wa, wb].some((d) => over(d) && d.fast > 8)) E = Math.min(E * SWING, SMASH); else if (punch(wa) || punch(wb)) E = Math.min(E * PUNCH, SMASH); else if ([wa, wb].some((d) => d?.type === 'hinge' && !over(d))) E *= THROW; else if (!wa && !wb && A?.piece.robot && B?.piece.robot) E *= RAM; }
    if (!own && A?.piece.robot && B?.piece.robot) for (const d of [wa, wb]) if (over(d) || punch(d)) { E = Math.min(E, SMASH - (d.spent || 0)); d.spent = (d.spent || 0) + E; if (E <= 0) return; }
    for (const [o, d] of [[A, wa], [B, wb]]) if (d?.type === 'motor') o.piece.robot.brace = 0.5;
    if (!own) for (const [d, q] of [[wa, B], [wb, A]]) if (q?.piece.robot) this.toss(d, q.piece.robot, punch(d), E);
    const wear = (o, mine, theirs) => (!own && o?.part?.core && theirs?.type === 'motor' ? CUT : own || !o?.part || o.part.core ? 1 : theirs ? (cuts(theirs) ? CHEW : 1) : mine ? EDGE : 1);
    const ha = A ? MATERIALS[A.mat].hard : 1.5, hb = B ? MATERIALS[B.mat].hard : 1.5;
    if (A) this.hurt(A, (wear(A, wa, wb) * E * hb) / (ha + hb), J, pt, rel, dirty, !B);
    if (B) this.hurt(B, (wear(B, wb, wa) * E * ha) / (ha + hb), J, pt, rel, dirty, !A);
    if (!A || !B) this.land(A || B, E, pt, rel, dirty);
    if (!own) { this.shake(A, wa, wb, (E * hb) / (ha + hb), pt, rel, dirty, cuts(wb)); this.shake(B, wb, wa, (E * ha) / (ha + hb), pt, rel, dirty, cuts(wa)); }
    if (E > 40) this.fx.push({ type: 'hit', own, p: pt, e: E, soft: A?.mat === 'rubber' || B?.mat === 'rubber', robots: [A?.piece.robot, B?.piece.robot] });
  }
  // a heavy blow is felt by the core even when armour or a weapon takes it. When two weapons meet, the one with more swing in it wins
  shake(o, mine, theirs, E, pt, rel, dirty, cuts) {
    const R = o?.piece.robot; if (!cuts || !R || R.dead || o.part?.core || (E -= HEAVY) <= 0) return;
    const swing = (d) => { const p = d.piece, I = p.body.mass() * d.radius ** 2; return I * d.fast ** 2; };
    if (mine) { const a = swing(mine), b = swing(theirs); E *= b / (a + b + 1); }
    this.hurt({ piece: R.main, part: R.core }, E * SHOCK, 0, pt, rel, dirty);
  }
  // a lifter, flipper, jaw or punch that is working on another robot: from now on its fall counts. Every new throw or hold counts afresh
  launch(a, b) {
    const d = a.piece.robot.movers.find((q) => q.piece === a.piece && q.type !== 'motor' && !(q.type === 'hinge' && q.act !== 'flip' && q.max > 1.4) && (q.fresh || q.hold)), R = b.piece.robot; if (!d) return;
    if (d.throws !== R.thrower || !(this.time < R.airborne)) { R.thrower = d.throws; R.landing = LANDING[d.type === 'slide' ? 'punch' : d.act]; } R.airborne = this.time + AIRTIME;
  }
  land(o, E, pt, rel, dirty) {
    const R = o.piece.robot; if (!R || R.dead || !(this.time < R.airborne) || R.landing <= 0) return;
    const e = Math.min(E * LAND, R.landing); R.landing -= e; this.hurt({ piece: R.main, part: R.core }, e, 0, pt, rel, dirty);
  }
  // help: what a punch or a drum does to the other robot as a whole; real hits mostly slide off its slopes
  toss(d, R, punch, E) {
    const drum = d?.type === 'motor' && d.cap > 80 && d.fast > 20 && E > 200; if ((!punch && !drum) || d.tossed > this.time - 0.35) return; d.tossed = this.time;
    const way = punch ? rot(d.base.body.rotation(), d.axis) : null, v = punch ? v3(way.x * SHOVE, 0.8, way.z * SHOVE) : v3(0, KICKUP * clamp(E / 700, 0.4, 1), 0);
    for (const p of R.pieces) p.body.setLinvel(add(p.body.linvel(), v), true);
  }
  hurt({ piece: P, part, chunk }, E, J, pt, rel, dirty, arena = false) {
    const R = P.robot;
    if (!part) { const w = R?.wheels.find((q) => q.piece === P), track = w?.track && w.joint && w.base.parts.find((q) => q.key === w.on); if (track) { this.hurt({ piece: w.base, part: track }, E * 0.5, 0, pt, rel, dirty, arena); return; } if (w?.joint && (w.hp -= E * (arena ? 0.12 : 0.25)) <= 0) { this.unlink(w); this.free(P, 'Wheel'); this.unjam(R); } return; }
    if (!P.parts.includes(part)) return;
    if (part.vital && !part.core) { const d = R?.movers.find((q) => q.piece === P && q.joint), base = d?.base.parts.find((q) => q.key === d.seat); if (base) this.hurt({ piece: d.base, part: base }, E, 0, pt, rel, dirty); return; } // the plate of a motor or hinge passes it on
    if (part.core) { if (!R || R.dead) return; if (arena) E *= FALL; R.hp = Math.max(0, R.hp - E); R.health = R.hp / R.maxHp; part.wear = 1 - R.health; }
    const l = P.local(pt), M = MATERIALS[part.mat], dist = (c) => Math.hypot(c.c[0] - l.x, c.c[1] - l.y, c.c[2] - l.z), c = chunk && part.state.includes(chunk) ? chunk : part.state.reduce((a, b) => (dist(b) < dist(a) ? b : a));
    if (part.extra === 1 && !part.core) E *= 1.6; // armour cracks before the frame gives up
    c.hp -= E; part.hurt += E;
    // dent: the chunk is pushed in the way it was hit, and its neighbours a little
    const into = rot(conj(P.body.rotation()), rel), s = len(into) || 1, in3 = [into.x / s, into.y / s, into.z / s], sign = Math.sign(in3[0] * (0 - c.c[0]) + in3[1] * (0.2 - c.c[1]) + in3[2] * (0 - c.c[2])) || 1;
    const most = part.core ? 0.045 : 0.03, deep = part.core ? Math.min(0.03, (0.12 * E) / R.maxHp) : Math.min(0.022, (0.022 * E) / (M.tough * part.extra)); for (const o of part.state) { const k = o === c ? 1 : 0.35 * Math.exp(-4 * Math.hypot(o.c[0] - c.c[0], o.c[1] - c.c[1], o.c[2] - c.c[2])); o.off = o.off.map((v, i) => clamp(v + in3[i] * sign * deep * k, -most, most)); }
    P.version = ++stamp;
    if (P.kind === 'loose') return;
    if (part.core) { if (!R.hp) { R.dead = true; this.fx.push({ type: 'dead', robot: R, p: pt }); this.burst(R, l, rel); dirty.add(P); } return; }
    if (J > part.hold || (part.state.length <= part.full / 2 && c.hp <= 0)) { this.tear(P, part, rel); if (R) R.lost++; dirty.add(P); this.fx.push({ type: 'off', p: pt, name: part.name, robot: R }); return; }
    if (c.hp <= 0 && part.state.length > 1) { part.state.splice(part.state.indexOf(c), 1); this.shed(P, [{ ...part, state: [c] }], rel, true); this.prune(P, rel); dirty.add(P); this.fx.push({ type: 'chunk', p: pt }); }
  }
  // the core breaks: the side that was hit flies apart and takes along whatever is mounted there
  burst(R, l, rel) {
    const P = R.main, core = R.core, far = (c, q) => Math.hypot(c.c[0] - q.x, c.c[1] - q.y, c.c[2] - q.z), order = [...core.state].sort((a, b) => far(a, l) - far(b, l)), off = new Set(order.slice(0, Math.ceil(order.length / 2)));
    const goes = (q) => off.has(core.state.reduce((a, b) => (far(b, q) < far(a, q) ? b : a))), mid = (p) => { const [x, y, z] = centre(p.poly); return v3(x, y, z); };
    for (const p of P.parts.filter((q) => q.on === core.key && goes(mid(q)))) if (P.parts.includes(p)) this.tear(P, p, rel);
    for (const w of R.wheels) if (w.joint && w.base === P && goes(w)) { this.unlink(w); this.free(w.piece, null); }
    core.state = core.state.filter((c) => !off.has(c)); for (const c of off) this.shed(P, [{ ...core, core: false, state: [c] }], rel); this.prune(P, rel); this.unjam(R);
  }
  unlink(d) { letGo(this, d); if (d.joint) this.world.removeImpulseJoint(d.joint, true); d.joint = null; }
  // a part comes off together with everything that was mounted on it
  tear(P, part, rel) {
    const R = P.robot, gone = new Set([part.key]), root = part.key.split('/')[0]; if (part.key === root) for (let n = -1; n !== gone.size;) { n = gone.size; for (const p of P.parts) if (gone.has(p.on)) gone.add(p.key); }
    const list = P.parts.filter((p) => gone.has(p.key)); P.parts = P.parts.filter((p) => !gone.has(p.key)); this.scatter(P, list, rel);
    if (R) for (const d of [...R.movers, ...R.wheels]) if (d.joint && gone.has(d.seat || d.on)) { this.unlink(d); this.free(d.piece, null); }
    if (R) { this.prune(P, rel); this.unjam(R); }
  }
  // whatever no longer hangs together with the core, or with the motor or hinge that carries it, falls off
  prune(P, rel) {
    const R = P.robot; if (!R) return;
    const all = chunksOf(P.parts), live = new Set(all); let from = P.parts.filter((p) => p.core || p.vital).flatMap((p) => p.state); if (!from.length) return;
    if (P === R.main && R.dead) from = islands(from).map((s) => [...s]).reduce((a, b) => (b.length > a.length ? b : a)); // a broken core: its biggest piece stays the robot
    const held = reach(from, live), wheels = R.wheels.filter((w) => w.joint && w.base === P && w.spot && !held.has(w.spot)); if (held.size === all.length && !wheels.length) return;
    const list = pick(P.parts, new Set(all.filter((c) => !held.has(c)))), gone = new Set();
    for (const p of P.parts) { p.state = p.state.filter((c) => held.has(c)); if (!p.state.length) gone.add(p.key); } P.parts = P.parts.filter((p) => p.state.length);
    this.scatter(P, list, rel, true);
    for (const d of R.movers) if (d.joint && d.base === P && gone.has(d.seat)) { this.unlink(d); this.free(d.piece, null); }
    for (const w of [...wheels, ...R.wheels.filter((q) => q.joint && q.base === P && gone.has(q.on))]) if (w.joint) { this.unlink(w); this.free(w.piece, null); }
    if (gone.size) { const p = list.find((q) => gone.has(q.key)); R.lost++; this.fx.push({ type: 'off', p: P.at(v3(...p.state[0].c)), name: p.name, robot: R }); this.unjam(R); }
  }
  // parts that come off at the same time fly apart where nothing connects them. bits: broken-off ends are cleared away after a while
  scatter(P, parts, rel, bits = false) { for (const s of islands(chunksOf(parts))) { const l = pick(parts, s); this.shed(P, l, rel, bits && l.every((p) => p.state.length < p.full)); } }
  // turns parts into a loose body that keeps moving the way it was
  shed(P, parts, rel, small = false) {
    const n = this.track(new Piece(this, null, 'loose', parts)); n.from = P.robot || P.from; n.small = small; n.spawn(P.body.translation(), P.body.rotation());
    const r = () => this.random() - 0.5, v = P.velAt(n.body.worldCom()); n.body.setLinvel(v3(v.x + rel.x * 0.1 + r() * 2, v.y + 1 + this.random() * 1.5, v.z + rel.z * 0.1 + r() * 2), true); n.body.setAngvel(add(P.w, v3(r() * 8, r() * 8, r() * 8)), true); n.p0 = P.p0; n.q0 = P.q0; n.remember(); // a trap can break it off just before the physics step, and it may hit something in that same step
  }
  free(P, name) {
    const R = P.robot; if (!R) return; forget(this, P); P.from = R; R.pieces.delete(P); P.robot = null; P.kind = 'loose'; for (const h of P.handles) this.world.getCollider(h)?.setCollisionGroups(P.groups());
    for (const d of [...R.movers, ...R.wheels]) if (d.joint && d.base === P) { this.unlink(d); this.free(d.piece, null); }
    if (name) this.fx.push({ type: 'off', p: P.body.worldCom(), name, robot: R });
  }
  takeFx() { const f = this.fx; this.fx = []; return f; }
  destroy() { this.queue.free(); this.world.free(); }
}
