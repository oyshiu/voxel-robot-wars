// Test arena: draws the simulation and passes keys to it.
import * as THREE from 'three';
import { Sim, STEP, ARENA, TUNE } from './sim.js';
import { S, MATERIALS, MAT_KEYS, PAINTS, DEVICES, isMover } from './model.js';
import { cellMesh, deviceMeshes, disposeCells, glows } from './voxels.js';

const V = THREE.Vector3, Q = THREE.Quaternion;
function tex(w, h, draw, rx = 1, ry = rx) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8; return t;
}
export function buildStage(scene, sim) {
  const A = ARENA.half, floor = tex(256, 256, (g, w, h) => {
    g.fillStyle = '#41454b'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(${i % 2 ? '0,0,0' : '255,255,255'},${Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, Math.random() * 22, 1 + Math.random() * 2); }
    g.strokeStyle = '#2b2e32'; g.lineWidth = 5; g.strokeRect(0, 0, w, h);
    g.fillStyle = '#2b2e32'; for (const x of [16, w - 16]) for (const y of [16, h - 16]) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
  }, A);
  const stripes = tex(128, 32, (g, w, h) => { g.fillStyle = '#24262a'; g.fillRect(0, 0, w, h); g.fillStyle = '#e7b416'; for (let x = -h; x < w + h; x += 32) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h); g.lineTo(x + 16 + h, 0); g.lineTo(x + h, 0); g.fill(); } }, 22, 1);
  const f = new THREE.Mesh(new THREE.PlaneGeometry(A * 2, A * 2), new THREE.MeshStandardMaterial({ map: floor, roughness: 0.75, metalness: 0.15 })); f.rotation.x = -Math.PI / 2; f.receiveShadow = true; scene.add(f);
  const wall = new THREE.MeshStandardMaterial({ color: 0x3a3e45, roughness: 0.6, metalness: 0.3 }), band = new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.6 }), glass = new THREE.MeshStandardMaterial({ color: 0x9fc4dd, transparent: true, opacity: 0.09, roughness: 0.1, depthWrite: false });
  for (let i = 0; i < 4; i++) {
    const g = new THREE.Group(); g.rotation.y = (i * Math.PI) / 2; scene.add(g);
    const box = (w, h, d, y, z, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(0, y, z); o.receiveShadow = true; g.add(o); };
    box(A * 2 + 0.5, 0.75, 0.25, 0.375, A + 0.125, wall); box(A * 2, 0.16, 0.02, 0.62, A - 0.011, band); box(A * 2, 1.9, 0.03, 1.7, A + 0.1, glass);
    for (let x = -A; x <= A; x += A / 3) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.7, 0.2), wall); p.position.set(x, 1.35, A + 0.15); g.add(p); }
  }
  const { x, z, w, len, h } = sim.ramp, sh = new THREE.Shape([new THREE.Vector2(-len / 2, 0), new THREE.Vector2(len / 2, 0), new THREE.Vector2(len / 2, h), new THREE.Vector2(len / 2 - 1.2, h)]);
  const rg = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false }); rg.rotateY(-Math.PI / 2); rg.translate(w / 2, 0, 0);
  const ramp = new THREE.Mesh(rg, wall); ramp.position.set(x, 0, z); ramp.castShadow = ramp.receiveShadow = true; scene.add(ramp);
  const label = (text, px, pz, size = 1.7) => {
    const t = tex(512, 128, (g) => { g.font = '700 74px "Chakra Petch",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#e7b416'; g.fillText(text, 256, 66); });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size / 4), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.8, depthWrite: false })); m.rotation.set(-Math.PI / 2, 0, Math.PI); m.position.set(px, 0.012, pz); scene.add(m);
  };
  MAT_KEYS.forEach((k, i) => label(MATERIALS[k].name, 6.5, BLOCK_Z[i] - 0.75));
}
const BLOCK_Z = [-3, 0, 3, 6];

export class Arena {
  constructor(RAPIER, scene, camera) {
    Object.assign(this, { RAPIER, scene, camera, tune: { ...TUNE }, slow: 1, sim: null, keys: new Set(), views: new Map(), world: new THREE.Group(), yaw: 0, pitch: 0.42, dist: 5.4, shake: 0, events: [], acc: 0, best: 0 });
    scene.add(this.world);
    this.bits = new THREE.InstancedMesh(new THREE.BoxGeometry(S * 0.84, S * 0.84, S * 0.84), new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.2 }), 100); this.bits.castShadow = true; this.bits.frustumCulled = false; scene.add(this.bits);
    this.sparks = []; this.sparkMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.016, 0.016, 0.13), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.9, 0.7), toneMapped: false }), 300); this.sparkMesh.frustumCulled = false; scene.add(this.sparkMesh);
    this.staged = false; this.look = new V();
  }
  start(def, targetDef) {
    this.def = def; this.targetDef = targetDef;
    this.clear();
    this.sim = new Sim(this.RAPIER, this.tune); this.sim.tune = this.tune;
    if (!this.staged) { buildStage(this.scene, this.sim); this.staged = true; }
    this.me = this.sim.addRobot(def, { x: 0, y: 0.03, z: -5 }, 0);
    this.foe = targetDef ? this.sim.addRobot(targetDef, { x: 0, y: 0.03, z: 1.5 }, Math.PI) : null;
    MAT_KEYS.forEach((m, i) => { this.sim.addBlock(m, 6.5, BLOCK_Z[i], 8, 6, 6); this.sim.addBlock(m, 6.5, BLOCK_Z[i], 4, 8, 4, 0.6); });
    this.yaw = 0; this.best = 0; this.acc = 0; this.look.set(0, 0.5, -5); this.heading = 0; this.events = []; this.snapCamera = true;
  }
  clear() {
    for (const v of this.views.values()) this.unview(v);
    this.views.clear(); this.sparks.length = 0; this.bits.count = 0; this.sparkMesh.count = 0; this.sim?.destroy(); this.sim = null;
  }
  unview(v) { disposeCells(v.o); this.world.remove(v.o); }
  view(p) {
    let v = this.views.get(p);
    if (!v) { v = { o: new THREE.Group(), version: -1 }; this.world.add(v.o); this.views.set(p, v); }
    if (v.version === p.version) return v;
    v.version = p.version; disposeCells(v.o); v.o.clear();
    const m = cellMesh(p.cells); if (m) v.o.add(m);
    const owner = p.robot || p.from, glow = glows[owner && owner === this.foe ? 1 : 0];
    for (const d of p.devs) { const b = deviceMeshes(d, { glow, dead: d.hp <= 0 || d.robot.dead }).base; if (b) v.o.add(b); }
    if (p.root) { const b = deviceMeshes(p.root).move; if (b) v.o.add(b); }
    return v;
  }
  update(dt) {
    const s = this.sim; if (!s) return;
    const k = this.keys, on = (...c) => c.some((q) => k.has(q)), I = this.me.input;
    I.f = (on('KeyW', 'ArrowUp') ? 1 : 0) - (on('KeyS', 'ArrowDown') ? 1 : 0); I.t = (on('KeyA', 'ArrowLeft') ? 1 : 0) - (on('KeyD', 'ArrowRight') ? 1 : 0); I.keys = k; I.up = on('KeyX');
    this.acc += Math.min(dt, 0.05) * this.slow;
    let n = 0; const t0 = performance.now();
    while (this.acc >= STEP) { s.step(); this.acc -= STEP; if (++n > 8 || performance.now() - t0 > 28) { this.acc = 0; break; } } // never fall into a spiral on slow machines
    const f = this.acc / STEP, a = new V(), b = new V(), q = new Q(), r = new Q();
    for (const [p, v] of this.views) if (p.gone) { this.unview(v); this.views.delete(p); }
    for (const p of s.pieces) { const v = this.view(p); v.o.position.copy(a.copy(p.p0).lerp(b.copy(p.p1), f)); v.o.quaternion.copy(q.copy(p.q0).slerp(r.copy(p.q1), f)); }
    const m = new THREE.Matrix4(), c = new THREE.Color(), one = new V();
    s.bits.slice(0, 100).forEach((o, i) => { one.setScalar(Math.min(1, (7 - o.age) * 1.5)).clampScalar(0.01, 1); m.compose(a.copy(o.p0).lerp(b.copy(o.p1), f), q.copy(o.q0).slerp(r.copy(o.q1), f), one); this.bits.setMatrixAt(i, m); this.bits.setColorAt(i, c.setHex(PAINTS[o.p || 0] ?? MATERIALS[o.m].color)); });
    this.bits.count = Math.min(100, s.bits.length); this.bits.instanceMatrix.needsUpdate = true; if (this.bits.instanceColor) this.bits.instanceColor.needsUpdate = true;
    for (const e of s.takeFx()) this.effect(e);
    this.drawSparks(dt * this.slow);
    this.follow(dt);
  }
  effect(e) {
    this.events.push(e);
    if (e.type !== 'hit' || e.soft) return;
    const n = Math.min(26, 3 + e.e / 90); this.shake = Math.min(0.22, this.shake + e.e / 26000);
    if (e.e > this.best && e.robots[0] && e.robots[1]) this.best = e.e;
    for (let i = 0; i < n && this.sparks.length < 300; i++) { const v = new V(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(2 + Math.random() * 6); this.sparks.push({ p: new V().copy(e.p), v, t: 0.15 + Math.random() * 0.4 }); }
  }
  drawSparks(dt) {
    const m = new THREE.Matrix4(), q = new Q(), z = new V(0, 0, 1), one = new V();
    this.sparks = this.sparks.filter((s) => (s.t -= dt) > 0);
    this.sparks.forEach((s, i) => { s.v.y -= 16 * dt; s.p.addScaledVector(s.v, dt); if (s.p.y < 0.02) { s.p.y = 0.02; s.v.y *= -0.4; } q.setFromUnitVectors(z, one.copy(s.v).normalize()); m.compose(s.p, q, one.set(1, 1, Math.min(1.6, s.t * 5))); this.sparkMesh.setMatrixAt(i, m); });
    this.sparkMesh.count = this.sparks.length; this.sparkMesh.instanceMatrix.needsUpdate = true;
  }
  follow(dt) {
    const v = this.views.get(this.me.main); if (!v) return;
    const fwd = new V(0, 0, 1).applyQuaternion(v.o.quaternion), p = v.o.position.clone(); p.y += 0.55; p.addScaledVector(fwd, 0.9);
    const k = this.snapCamera ? 1 : 1 - Math.exp(-dt * 5);
    if (Math.hypot(fwd.x, fwd.z) > 0.4) { let d = Math.atan2(fwd.x, fwd.z) - this.heading; d = Math.atan2(Math.sin(d), Math.cos(d)); this.heading += d * (this.snapCamera ? 1 : 1 - Math.exp(-dt * 2.2)); }
    this.look.lerp(p, k); this.snapCamera = false;
    const a = this.heading + Math.PI + this.yaw, c = Math.cos(this.pitch) * this.dist, L = ARENA.half - 0.3, cl = (x) => Math.max(-L, Math.min(L, x));
    this.camera.position.set(cl(this.look.x + Math.sin(a) * c), this.look.y + Math.sin(this.pitch) * this.dist, cl(this.look.z + Math.cos(a) * c));
    this.shake *= Math.exp(-dt * 9); const j = () => (Math.random() - 0.5) * this.shake;
    this.camera.position.add(new V(j(), j(), j())); this.camera.lookAt(this.look);
  }
  readout() {
    const s = this.sim, v = this.me.main.body.linvel();
    return { speed: Math.hypot(v.x, v.z), hit: s.lastHit, best: this.best, mine: this.me, foe: this.foe, movers: this.me.movers.map((d) => ({ d, live: !!d.joint && !this.me.dead, rpm: d.joint ? Math.abs(s.rate(d)) * 9.549 : 0, deg: d.joint && isMover(d) ? (s.angle(d) * 180) / Math.PI : 0 })), name: DEVICES };
  }
}
