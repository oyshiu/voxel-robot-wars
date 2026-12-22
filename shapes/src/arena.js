// The test arena: runs the simulation, draws it, and keeps the score.
import * as THREE from 'three';
import { Sim, STEP, HALF, TUNE } from './sim.js';
import { pilot } from './pilot.js';
import { STARTS } from './traps.js';
import { TrapView } from './trapview.js';
import { partMeshes, wheelMesh, trackMesh, stage } from './view.js';

const place = (T) => new THREE.Matrix4().makeBasis(new THREE.Vector3(...T.x), new THREE.Vector3(...T.y), new THREE.Vector3(...T.z)).setPosition(...T.t);
const UP = new THREE.Vector3(0, 1, 0), V = THREE.Vector3, Q = THREE.Quaternion, turnBy = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// how much further away the camera stands on an upright phone, so that both robots fit
export const portrait = (camera) => Math.max(1, Math.min(1.6, 1 / camera.aspect));
const REST = { f: 0, t: 0, keys: new Set(), lift: false, up: 0 };
export class Arena {
  constructor(RAPIER, scene, camera, say, touch = false) {
    Object.assign(this, { RAPIER, scene, camera, say, touch, tune: { ...TUNE }, keys: new Set(), views: new Map(), world: new THREE.Group(), sparks: [], smoke: [], events: [], sim: null, slow: 1, lag: 0, line: [], fights: false, yaw: 0, pitch: 0.5, zoom: 0, heading: 0, shake: 0, acc: 0, look: new V(), best: {}, ground: null });
    scene.add(this.world); this.traps = new TrapView(scene, stage(scene)); // ground: an arena with traps, or null for the plain one
    this.sparkMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.014, 0.014, 0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.9, 0.7), toneMapped: false }), 260); this.sparkMesh.frustumCulled = false; scene.add(this.sparkMesh);
    this.smokeMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0x3b3e44, roughness: 1, transparent: true, opacity: 0.32, depthWrite: false }), 90); this.smokeMesh.frustumCulled = false; this.smokeMesh.count = 0; scene.add(this.smokeMesh);
  }
  puff(p, dark) { if (this.smoke.length < 90) this.smoke.push({ p: new V().copy(p).add(new V(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(0.3)), v: new V((Math.random() - 0.5) * 0.3, 0.7 + Math.random() * 0.5, (Math.random() - 0.5) * 0.3), t: 0, end: 1 + Math.random() * 0.8, s: 0.07 + Math.random() * 0.07 + dark * 0.04 }); }
  burn(sd) { // a core close to breaking smokes, more the worse it gets
    for (const R of this.sim.robots) { const h = R.dead && R.hp ? 1 : R.health; if (h < 0.35 && Math.random() < sd * (R.dead ? 9 : 4 + 30 * (0.35 - h))) { const c = R.main.body.worldCom(); this.puff({ x: c.x, y: c.y + 0.12, z: c.z }, R.dead ? 1 : 0); } }
    this.smoke = this.smoke.filter((x) => (x.t += sd) < x.end); const m = new THREE.Matrix4(), q = new Q(), s = new V(); this.smoke.forEach((x, i) => { x.p.addScaledVector(x.v, sd); const f = x.t / x.end; m.compose(x.p, q.setFromAxisAngle(UP, x.end * 9 + f), s.setScalar(x.s * (0.5 + 2.2 * f) * Math.min(1, (1 - f) * 2.5))); this.smokeMesh.setMatrixAt(i, m); });
    this.smokeMesh.count = this.smoke.length; this.smokeMesh.instanceMatrix.needsUpdate = true;
  }
  // bout: a round of a match instead of free practice: { seed, spots, hold (seconds before it starts), drive: [me, foe] (who steers: a function (sim, own, other), or null for the keys), step(me, foe, time) (called after every step) }
  start(def, foe, bout = null) {
    this.stop(); this.line = []; this.defs = [def, foe]; this.bout = bout; this.hold = bout?.hold ?? 0; this.over = false; this.sim = new Sim(this.RAPIER, this.tune, bout?.seed ?? Date.now(), this.ground); this.sim.tune = this.tune; this.traps.set(this.sim.traps); const [a, b] = this.ground ? STARTS : bout ? bout.spots : [{ x: 0, z: -3.5, yaw: 0 }, { x: 0, z: 1, yaw: Math.PI * 0.8 }];
    this.me = this.sim.addRobot(def, { x: a.x, y: 0.01, z: a.z }, a.yaw); this.foe = this.sim.addRobot(foe, { x: b.x, y: 0.01, z: b.z }, b.yaw, foe.movers.length ? 1 : this.tune.dummy);
    Object.assign(this, { best: { air: 0, hit: 0, flips: 0 }, rest: this.foe.main.body.worldCom().y, acc: 0, oops: 0, jump: true, heading: 0, yaw: 0, zoom: 0 });
  }
  stop() { for (const v of this.views.values()) this.world.remove(v.o); this.views.clear(); this.sparks.length = this.smoke.length = 0; this.sim?.destroy(); this.sim = null; this.traps.set(null); }
  again() { this.start(...this.defs, this.bout); }
  view(p) {
    let v = this.views.get(p); if (!v) { v = { o: new THREE.Group(), version: -1 }; this.world.add(v.o); this.views.set(p, v); }
    const R = p.robot || p.from, dead = !!R?.dead || !p.robot, tag = p.version + (dead ? 0.5 : 0); if (v.version === tag) return v; v.version = tag; v.o.clear();
    v.belts = []; for (const part of p.parts) { v.o.add(partMeshes(part, dead)); if (part.belt && part.state.length === part.full) { const o = trackMesh(part.belt.p, R.def.wheels.find((w) => w.on === part.key)?.color ?? R.def.glow), g = new THREE.Group(); g.applyMatrix4(place(part.belt.T)); g.add(o); v.o.add(g); v.belts.push({ run: o.userData.run, key: part.key, way: part.belt.T.x[2] > 0 ? 1 : -1 }); } }
    if (p.wheel && !(p.wheel.track && p.robot)) v.o.add(wheelMesh(p.wheel, p.wheel.color ?? R?.def.glow ?? 0xffffff)); return v;
  }
  update(dt) {
    const s = this.sim; if (!s) return; const k = this.keys, on = (...c) => c.some((q) => k.has(q)), mine = !this.bout?.drive[0];
    const now = mine && { f: on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown'), t: on('KeyA', 'ArrowLeft') - on('KeyD', 'ArrowRight'), keys: new Set(k), lift: on('KeyF'), up: +on('KeyX') };
    if (this.hold > 0) this.hold -= dt; else this.acc += Math.min(dt, 0.05) * this.slow; const t0 = performance.now(); let n = 0;
    while (this.acc >= STEP) { if (mine) Object.assign(this.me.input, this.late(now)); this.steer(s); s.step(); this.bout?.step(this.me, this.foe, s.time); this.acc -= STEP; this.best.air = Math.max(this.best.air, this.foe.main.body.worldCom().y - this.rest); if (++n > 8 || performance.now() - t0 > 28) { this.acc = 0; break; } }
    const f = this.acc / STEP, a = new V(), b = new V(), q = new Q(), r = new Q(); for (const [p, v] of this.views) if (p.gone) { this.world.remove(v.o); this.views.delete(p); }
    for (const p of s.pieces) { const v = this.view(p); v.o.position.copy(a.copy(p.p0).lerp(b.copy(p.p1), f)); v.o.quaternion.copy(q.copy(p.q0).slerp(r.copy(p.q1), f)); }
    for (const R of s.robots) for (const b of this.views.get(R.main)?.belts || []) { const w = R.wheels.find((q) => q.on === b.key && q.joint); if (!w) continue; w.gone = (w.gone || 0) + s.turning(w) * w.r * dt * this.slow; b.run(w.gone * b.way); }
    for (const e of s.takeFx()) this.effect(e);
    const m = new THREE.Matrix4(), z = new V(0, 0, 1), one = new V(), sd = dt * this.slow, sp = this.sparks = this.sparks.filter((x) => (x.t -= sd) > 0);
    sp.forEach((x, i) => { x.v.y -= 16 * sd; x.p.addScaledVector(x.v, sd); if (x.p.y < 0.02) { x.p.y = 0.02; x.v.y *= -0.4; } q.setFromUnitVectors(z, one.copy(x.v).normalize()); m.compose(x.p, q, one.set(1, 1, Math.min(1.6, x.t * 5))); this.sparkMesh.setMatrixAt(i, m); }); this.sparkMesh.count = sp.length; this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.traps.update(sd); this.burn(sd); this.follow(dt);
  }
  // the controls as they were `lag` milliseconds ago, to try out how an online fight would feel. Not in a match
  late(now) { const wait = this.bout ? 0 : Math.round((this.lag / 1000 / STEP) * this.slow), l = this.line; l.push(now); while (l.length > wait + 1) l.shift(); return l.length > wait ? l[0] : REST; }
  steer(s) {
    const { me, foe, bout } = this; if (!bout) { pilot(s, foe, me, { fights: this.fights }); return; }
    if (this.over) { for (const R of [me, foe]) R.input = { f: 0, t: 0, lift: false, keys: new Set(), up: 0 }; return; } // the round is decided, nobody steers any more
    for (const [n, own, other] of [[0, me, foe], [1, foe, me]]) bout.drive[n]?.(s, own, other);
  }
  effect(e) {
    this.events.push(e); const mine = e.robot === this.me, foe = this.foe.def.name;
    if (e.type === 'hold') { if (e.robot === this.me) this.say(e.act === 'grab' ? `Got it! Hold ${this.touch ? 'Lift' : 'F'} to lift.` : 'Your claw is biting in!'); else if (e.foe === this.me) this.say(`${foe} has got hold of you`); return; }
    if (e.type === 'flip' && e.robot === this.foe) { const n = ++this.best.flips; this.say(n === 1 ? 'Flipped it!' : `Flipped it! That makes ${n}.`); }
    if (e.type === 'off' && e.name) this.say(`${mine ? 'You lost' : `${foe} lost`} ${e.name === 'Wheel' || e.name === 'Tooth' ? 'a' : mine ? 'your' : 'its'} ${e.name.toLowerCase()}`);
    if (e.type === 'dead' && e.pit) { this.say(`${mine ? 'You' : foe} fell into the pit.${this.bout ? '' : ` ${this.touch ? 'Tap Restart to go again.' : 'Press R to restart.'}`}`); this.shake = 0.1; for (let i = 0; i < 8; i++) this.puff({ x: e.p.x, y: 0, z: e.p.z }, 1); return; }
    if (e.type === 'dead') { this.say(`${mine ? 'Your' : foe}${e.counted ? `${mine ? ' robot' : ''} can't move and is counted out` : `${mine ? '' : "'s"} core broke`}.${this.bout ? '' : ` ${this.touch ? 'Tap Restart to go again.' : 'Press R to restart.'}`}`); if (!e.counted) { this.shake = 0.16; for (let i = 0; i < 60 && this.sparks.length < 260; i++) this.sparks.push({ p: new V().copy(e.p), v: new V(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize().multiplyScalar(3 + Math.random() * 6), t: 0.3 + Math.random() * 0.5 }); for (let i = 0; i < 12; i++) this.puff(e.p, 1); } }
    if (e.type !== 'hit' || e.soft) return; if (e.own && e.robots[0] === this.me && !(this.sim.time < this.oops)) { this.oops = this.sim.time + 3; this.say('Your weapon hit your own robot'); } if (e.robots[0] && e.robots[1] && !e.own) this.best.hit = Math.max(this.best.hit, e.e); this.shake = Math.min(0.16, this.shake + e.e / 22000);
    for (let i = 0; i < Math.min(18, 2 + e.e / 70) && this.sparks.length < 260; i++) this.sparks.push({ p: new V().copy(e.p), v: new V(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(2 + Math.random() * 5), t: 0.12 + Math.random() * 0.35 });
  }
  follow(dt) {
    const o = this.views.get(this.me.main).o, fw = new V(0, 0, 1).applyQuaternion(o.quaternion), p = o.position.clone().addScaledVector(fw, 1); p.y = o.position.y * 0.6 + 0.4;
    // back off and look up a little while the other robot is in the air
    const t = this.foe.main.body.worldCom(), high = Math.max(0, t.y - 0.5) * Math.max(0, 1 - Math.hypot(t.x - p.x, t.z - p.z) / 7); this.zoom += (high - this.zoom) * (1 - Math.exp(-dt * (high > this.zoom ? 9 : 2))); p.y += this.zoom * 0.45;
    if (Math.hypot(fw.x, fw.z) > 0.4) this.heading += turnBy(Math.atan2(fw.x, fw.z) - this.heading) * (this.jump ? 1 : 1 - Math.exp(-dt * 2.2));
    this.look.lerp(p, this.jump ? 1 : 1 - Math.exp(-dt * 5)); this.jump = false;
    const h = this.heading + Math.PI + this.yaw + 0.55, D = (5 + this.zoom * 1.5) * portrait(this.camera), c = Math.cos(this.pitch) * D, L = HALF - 0.3, cl = (x) => Math.max(-L, Math.min(L, x)), j = () => (Math.random() - 0.5) * this.shake; this.shake *= Math.exp(-dt * 9);
    this.camera.position.set(cl(this.look.x + Math.sin(h) * c) + j(), this.look.y + Math.sin(this.pitch) * D + j(), cl(this.look.z + Math.cos(h) * c) + j()); this.camera.lookAt(this.look);
  }
}
