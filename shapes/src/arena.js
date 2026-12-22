// The test arena: runs the simulation, draws it, and keeps the score.
import * as THREE from 'three';
import { Sim, STEP, HALF, TUNE } from './sim.js';
import { partMeshes, wheelMesh, stage } from './view.js';

const UP = new THREE.Vector3(0, 1, 0), V = THREE.Vector3, Q = THREE.Quaternion, turnBy = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export class Arena {
  constructor(RAPIER, scene, camera, say) {
    Object.assign(this, { RAPIER, scene, camera, say, tune: { ...TUNE }, keys: new Set(), views: new Map(), world: new THREE.Group(), sparks: [], smoke: [], events: [], sim: null, slow: 1, fights: false, yaw: 0, pitch: 0.5, zoom: 0, heading: 0, shake: 0, acc: 0, look: new V(), best: {} });
    scene.add(this.world); stage(scene);
    this.sparkMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.014, 0.014, 0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.9, 0.7), toneMapped: false }), 260); this.sparkMesh.frustumCulled = false; scene.add(this.sparkMesh);
    this.smokeMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0x3b3e44, roughness: 1, transparent: true, opacity: 0.32, depthWrite: false }), 90); this.smokeMesh.frustumCulled = false; this.smokeMesh.count = 0; scene.add(this.smokeMesh);
  }
  puff(p, dark) { if (this.smoke.length < 90) this.smoke.push({ p: new V().copy(p).add(new V(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(0.3)), v: new V((Math.random() - 0.5) * 0.3, 0.7 + Math.random() * 0.5, (Math.random() - 0.5) * 0.3), t: 0, end: 1 + Math.random() * 0.8, s: 0.07 + Math.random() * 0.07 + dark * 0.04 }); }
  burn(sd) { // a core close to breaking smokes, more the worse it gets
    for (const R of this.sim.robots) { const h = R.dead && R.hp ? 1 : R.health; if (h < 0.35 && Math.random() < sd * (R.dead ? 9 : 4 + 30 * (0.35 - h))) { const c = R.main.body.worldCom(); this.puff({ x: c.x, y: c.y + 0.12, z: c.z }, R.dead ? 1 : 0); } }
    this.smoke = this.smoke.filter((x) => (x.t += sd) < x.end); const m = new THREE.Matrix4(), q = new Q(), s = new V(); this.smoke.forEach((x, i) => { x.p.addScaledVector(x.v, sd); const f = x.t / x.end; m.compose(x.p, q.setFromAxisAngle(UP, x.end * 9 + f), s.setScalar(x.s * (0.5 + 2.2 * f) * Math.min(1, (1 - f) * 2.5))); this.smokeMesh.setMatrixAt(i, m); });
    this.smokeMesh.count = this.smoke.length; this.smokeMesh.instanceMatrix.needsUpdate = true;
  }
  start(def, foe) {
    this.stop(); this.defs = [def, foe]; this.sim = new Sim(this.RAPIER, this.tune); this.sim.tune = this.tune;
    this.me = this.sim.addRobot(def, { x: 0, y: 0.01, z: -3.5 }, 0); this.foe = this.sim.addRobot(foe, { x: 0, y: 0.01, z: 1 }, Math.PI * 0.8, foe.movers.length ? 1 : this.tune.dummy);
    Object.assign(this, { best: { air: 0, hit: 0, flips: 0 }, rest: this.foe.main.body.worldCom().y, acc: 0, oops: 0, jump: true, heading: 0, yaw: 0, upside: 0, zoom: 0 });
  }
  stop() { for (const v of this.views.values()) this.world.remove(v.o); this.views.clear(); this.sparks.length = this.smoke.length = 0; this.sim?.destroy(); this.sim = null; }
  again() { this.start(...this.defs); }
  view(p) {
    let v = this.views.get(p); if (!v) { v = { o: new THREE.Group(), version: -1 }; this.world.add(v.o); this.views.set(p, v); }
    const R = p.robot || p.from, dead = !!R?.dead || !p.robot, tag = p.version + (dead ? 0.5 : 0); if (v.version === tag) return v; v.version = tag; v.o.clear();
    for (const part of p.parts) v.o.add(partMeshes(part, dead)); if (p.wheel) v.o.add(wheelMesh(p.wheel, p.wheel.color ?? R?.def.glow ?? 0xffffff)); return v;
  }
  think() { // the other robot: gets back on its wheels by itself, and comes at you when asked to
    const F = this.foe, I = F.input, B = F.main.body, r = B.rotation(), up = 1 - 2 * (r.x ** 2 + r.z ** 2); this.upside = up < 0.4 ? this.upside + STEP : 0; I.up = this.upside > 1.5 ? (this.fights ? 1 : 1.8) : 0; I.keys.clear(); // standing still it is for practice, so it always gets up again
    if (I.up && this.upside % 1.3 < 0.1) for (const q of F.movers) if (q.type === 'hinge') I.keys.add(q.bind); // weapons help to push off the floor
    if (!this.fights || F.dead) { I.f = I.t = 0; return; }
    const p = B.translation(), m = this.me.main.body.translation(), dx = m.x - p.x, dz = m.z - p.z, d = turnBy(Math.atan2(dx, dz) - Math.atan2(2 * (r.x * r.z + r.w * r.y), 1 - 2 * (r.x * r.x + r.y * r.y))), t = this.sim.time;
    I.t = Math.max(-0.7, Math.min(0.7, d * 2)); I.f = Math.abs(d) < 0.6 ? (Math.sin(t * 1.8) > -0.4 ? 0.8 : -0.8) : 0;
    for (const q of F.movers) if (q.type === 'motor' ? !q.on && t > 0.5 : Math.hypot(dx, dz) < 1.7 && Math.abs(d) < 0.5 && t % 0.7 < 0.1) I.keys.add(q.bind);
  }
  update(dt) {
    const s = this.sim; if (!s) return; const k = this.keys, on = (...c) => c.some((q) => k.has(q)), I = this.me.input;
    I.f = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown'); I.t = on('KeyA', 'ArrowLeft') - on('KeyD', 'ArrowRight'); I.keys = k; I.lift = on('KeyF'); I.up = +on('KeyX');
    this.acc += Math.min(dt, 0.05) * this.slow; const t0 = performance.now(); let n = 0;
    while (this.acc >= STEP) { this.think(); s.step(); this.acc -= STEP; this.best.air = Math.max(this.best.air, this.foe.main.body.worldCom().y - this.rest); if (++n > 8 || performance.now() - t0 > 28) { this.acc = 0; break; } }
    const f = this.acc / STEP, a = new V(), b = new V(), q = new Q(), r = new Q(); for (const [p, v] of this.views) if (p.gone) { this.world.remove(v.o); this.views.delete(p); }
    for (const p of s.pieces) { const v = this.view(p); v.o.position.copy(a.copy(p.p0).lerp(b.copy(p.p1), f)); v.o.quaternion.copy(q.copy(p.q0).slerp(r.copy(p.q1), f)); }
    for (const e of s.takeFx()) this.effect(e);
    const m = new THREE.Matrix4(), z = new V(0, 0, 1), one = new V(), sd = dt * this.slow, sp = this.sparks = this.sparks.filter((x) => (x.t -= sd) > 0);
    sp.forEach((x, i) => { x.v.y -= 16 * sd; x.p.addScaledVector(x.v, sd); if (x.p.y < 0.02) { x.p.y = 0.02; x.v.y *= -0.4; } q.setFromUnitVectors(z, one.copy(x.v).normalize()); m.compose(x.p, q, one.set(1, 1, Math.min(1.6, x.t * 5))); this.sparkMesh.setMatrixAt(i, m); }); this.sparkMesh.count = sp.length; this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.burn(sd); this.follow(dt);
  }
  effect(e) {
    this.events.push(e); const mine = e.robot === this.me, foe = this.foe.def.name;
    if (e.type === 'flip' && e.robot === this.foe) { const n = ++this.best.flips; this.say(n === 1 ? 'Flipped it!' : `Flipped it! That makes ${n}.`); }
    if (e.type === 'off' && e.name) this.say(`${mine ? 'You lost' : `${foe} lost`} ${e.name === 'Wheel' || e.name === 'Tooth' ? 'a' : mine ? 'your' : 'its'} ${e.name.toLowerCase()}`);
    if (e.type === 'dead') { this.say(`${mine ? 'Your' : foe}${e.counted ? `${mine ? ' robot' : ''} can't move and is counted out` : `${mine ? '' : "'s"} core broke`}. Press R to restart.`); if (!e.counted) { this.shake = 0.16; for (let i = 0; i < 60 && this.sparks.length < 260; i++) this.sparks.push({ p: new V().copy(e.p), v: new V(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize().multiplyScalar(3 + Math.random() * 6), t: 0.3 + Math.random() * 0.5 }); for (let i = 0; i < 12; i++) this.puff(e.p, 1); } }
    if (e.type !== 'hit' || e.soft) return; if (e.own && e.robots[0] === this.me && !(this.sim.time < this.oops)) { this.oops = this.sim.time + 3; this.say('Your weapon hit your own robot'); } if (e.robots[0] && e.robots[1] && !e.own) this.best.hit = Math.max(this.best.hit, e.e); this.shake = Math.min(0.16, this.shake + e.e / 22000);
    for (let i = 0; i < Math.min(18, 2 + e.e / 70) && this.sparks.length < 260; i++) this.sparks.push({ p: new V().copy(e.p), v: new V(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(2 + Math.random() * 5), t: 0.12 + Math.random() * 0.35 });
  }
  follow(dt) {
    const o = this.views.get(this.me.main).o, fw = new V(0, 0, 1).applyQuaternion(o.quaternion), p = o.position.clone().addScaledVector(fw, 1); p.y = o.position.y * 0.6 + 0.4;
    // back off and look up a little while the other robot is in the air
    const t = this.foe.main.body.worldCom(), high = Math.max(0, t.y - 0.5) * Math.max(0, 1 - Math.hypot(t.x - p.x, t.z - p.z) / 7); this.zoom += (high - this.zoom) * (1 - Math.exp(-dt * (high > this.zoom ? 9 : 2))); p.y += this.zoom * 0.45;
    if (Math.hypot(fw.x, fw.z) > 0.4) this.heading += turnBy(Math.atan2(fw.x, fw.z) - this.heading) * (this.jump ? 1 : 1 - Math.exp(-dt * 2.2));
    this.look.lerp(p, this.jump ? 1 : 1 - Math.exp(-dt * 5)); this.jump = false;
    const h = this.heading + Math.PI + this.yaw + 0.55, D = 5 + this.zoom * 1.5, c = Math.cos(this.pitch) * D, L = HALF - 0.3, cl = (x) => Math.max(-L, Math.min(L, x)), j = () => (Math.random() - 0.5) * this.shake; this.shake *= Math.exp(-dt * 9);
    this.camera.position.set(cl(this.look.x + Math.sin(h) * c) + j(), this.look.y + Math.sin(this.pitch) * D + j(), cl(this.look.z + Math.cos(h) * c) + j()); this.camera.lookAt(this.look);
  }
}
