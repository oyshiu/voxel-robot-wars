// Draws arena traps. Everything that never moves is one mesh, each trap that moves is one more, and all lamps and all flames are one each.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HALF } from './space.js';
import { DEPTH, SHAPE, SPOTS, STARTS, CLEAR, spanOf, TRAPS } from './traps.js';

const YELLOW = 0xe7b416, DARK = 0x24262a, RED = 0xd8402c, WHITE = 0xe4e6ea, STEEL = 0x9aa2ad, PLATE = 0x555b65, FLAMES = 16, Q = new THREE.Quaternion(), M = new THREE.Matrix4(), V = THREE.Vector3;
const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25, side: THREE.DoubleSide });

// collects coloured shapes into one mesh
class Kit {
  constructor() { this.list = []; this.base = new THREE.Matrix4(); }
  add(g, color, x = 0, y = 0, z = 0, turn = null) {
    const o = g.index ? g.toNonIndexed() : g; o.deleteAttribute('uv'); if (turn) o.applyMatrix4(turn); o.translate(x, y, z); o.applyMatrix4(this.base); const c = new THREE.Color(color), n = o.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); o.setAttribute('color', new THREE.BufferAttribute(a, 3)); this.list.push(o); return this;
  }
  box(w, h, d, color, x, y, z) { return this.add(new THREE.BoxGeometry(w, h, d), color, x, y, z); }
  mesh() { const g = mergeGeometries(this.list); for (const o of this.list) o.dispose(); const m = new THREE.Mesh(g, paint); m.receiveShadow = m.castShadow = true; return m; }
}
// a striped border around a rectangle
function border(k, w, l, one, two, t = 0.11) {
  for (const [L, W, side] of [[w, l, 0], [l, w, 1]]) { const n = Math.max(3, Math.round(L / 0.25) | 1); for (const s of [-1, 1]) for (let i = 0; i < n; i++) { const at = ((i + 0.5) / n - 0.5) * L, off = s * (W / 2 - t / 2), c = i % 2 ? two : one; if (side) k.box(t, 0.012, L / n, c, off, 0.003, at); else k.box(L / n, 0.012, t, c, at, 0.003, off); } }
}
const triangles = (...p) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p.flat(2), 3)); g.computeVertexNormals(); return g; };
const still = {
  pit(k, t) { const w = t.hw * 2, l = t.hl * 2, D = DEPTH, W = 0x3a3e45; k.box(w, 0.02, l, 0x17181b, 0, -D, 0); for (const s of [-1, 1]) { k.box(0.02, D, l, W, s * (t.hw - 0.01), -D / 2 - 0.01, 0); k.box(w, D, 0.02, W, 0, -D / 2 - 0.01, s * (t.hl - 0.01)); } border(k, w + 0.24, l + 0.24, RED, WHITE, 0.13); },
  flipper(k, t) { border(k, t.S.w, t.S.l, YELLOW, DARK, 0.06); },
  spikes(k, t) { k.box(0.94, 0.01, 0.94, PLATE, 0, 0.001, 0); border(k, 1, 1, YELLOW, DARK); for (const [x, z] of SPOTS) k.add(new THREE.CylinderGeometry(0.1, 0.1, 0.004, 10), 0x101113, x, 0.008, z); },
  flames(k) { k.box(0.94, 0.008, 0.94, 0x101113, 0, 0.001, 0); border(k, 1, 1, 0xf07a22, DARK); for (let i = -2; i <= 2; i++) k.box(0.76, 0.016, 0.055, PLATE, 0, 0.004, i * 0.15); },
  saw(k) { k.box(0.46, 0.01, 0.96, PLATE, 0, 0.001, 0); border(k, 0.5, 1, YELLOW, DARK, 0.07); k.box(0.1, 0.004, 0.84, 0x101113, 0, 0.007, 0); },
  button(k) { k.box(0.94, 0.012, 0.94, PLATE, 0, 0.001, 0); border(k, 1, 1, RED, WHITE, 0.09); k.add(new THREE.CylinderGeometry(0.34, 0.37, 0.03, 20), DARK, 0, 0.015, 0); },
};
const moving = {
  pit(k, t) { const w = t.hw * 2, l = t.hl * 2; k.box(w, 0.1, l, 0x4b5058, 0, -0.05, 0); for (const s of [1, -1]) k.add(new THREE.BoxGeometry(0.16, 0.006, Math.hypot(w, l) * 0.62), RED, 0, 0.002, 0, new THREE.Matrix4().makeRotationY((s * Math.PI) / 4)); },
  flipper(k, t) {
    const W = t.S.w / 2 - 0.05, L = t.S.l - 0.05, y = -L * Math.sin(SHAPE.FLAP), z = -L * Math.cos(SHAPE.FLAP), a = [-W, 0, 0], b = [W, 0, 0], c = [W, 0, -L], d = [-W, 0, -L], e = [W, y, z], f = [-W, y, z];
    k.add(triangles([a, b, c, a, c, d]), STEEL).add(triangles([d, c, e, d, e, f, a, d, f, b, e, c]), 0x3f444c); const h = 0.006; // the arrow shows which way it throws
    k.add(triangles([[0, h, -0.22], [0.4, h, -0.68], [-0.4, h, -0.68], [-0.16, h, -0.66], [0.16, h, -0.66], [0.16, h, -1.2], [-0.16, h, -0.66], [0.16, h, -1.2], [-0.16, h, -1.2]]), YELLOW);
  },
  spikes(k) { for (const [x, z] of SPOTS) k.add(new THREE.ConeGeometry(0.08, SHAPE.SPIKE, 6), STEEL, x, SHAPE.SPIKE / 2, z); },
  saw(k) { const s = new THREE.Shape(), n = 14, R = SHAPE.BLADE; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, b = ((i + 0.75) / n) * Math.PI * 2; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * R * 0.84, Math.sin(a) * R * 0.84); s.lineTo(Math.cos(b) * R, Math.sin(b) * R); } const g = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false }); g.translate(0, 0, -0.025); g.rotateY(Math.PI / 2); g.rotateX(Math.PI); k.add(g, WHITE); k.box(0.054, 0.14, R * 1.3, RED, 0, 0, 0); },
  button(k) { k.add(new THREE.CylinderGeometry(0.25, 0.29, 0.07, 20), RED, 0, 0.05, 0); },
};

export class TrapView {
  constructor(scene, floor) { Object.assign(this, { scene, floor, plain: floor.geometry, group: null, time: 0 }); }
  // shows the traps of a simulator (sim.traps), or nothing. starts: also mark where the robots begin
  set(traps, starts = false) {
    if (this.group) { this.scene.remove(this.group); this.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); o.dispose?.(); }); } if (this.floor.geometry !== this.plain) this.floor.geometry.dispose(); this.floor.geometry = this.plain; this.group = null; this.traps = traps; if (!traps) return;
    const G = this.group = new THREE.Group(), base = new Kit(); this.scene.add(G); this.moves = [];
    if (starts) for (const s of STARTS) { base.base.identity(); const ring = new THREE.RingGeometry(CLEAR - 0.06, CLEAR, 40); ring.rotateX(-Math.PI / 2); base.add(ring, 0x8a909a, s.x, 0.004, s.z); const f = Math.cos(s.yaw); base.add(triangles([[0, 0, 0.5 * f], [0.3 * f, 0, -0.2 * f], [-0.3 * f, 0, -0.2 * f]]), 0x8a909a, s.x, 0.004, s.z); }
    for (const t of traps.list) {
      Q.copy(t.q); base.base.compose(new V(t.x, 0, t.z), Q, new V(1, 1, 1)); still[t.type](base, t);
      if (moving[t.type]) { const k = new Kit(); moving[t.type](k, t); const m = k.mesh(); G.add(m); this.moves.push([t, m]); m.position.set(t.x, 0, t.z); m.quaternion.copy(t.q); }
    }
    if (base.list.length) { const m = base.mesh(); m.castShadow = false; G.add(m); }
    const pits = traps.pits; if (pits.length) this.floor.geometry = holed(pits);
    const lit = this.lit = traps.list.filter((t) => t.S.times[0] && (t.type !== 'pit' || t.when !== 'open')); this.lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.03, 0.1), new THREE.MeshBasicMaterial({ toneMapped: false }), Math.max(1, lit.length * 4)); this.lamps.count = lit.length * 4; this.lamps.frustumCulled = false; G.add(this.lamps);
    lit.forEach((t, i) => { const e = t.type === 'pit' ? 0.055 : -0.055; [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([x, z], n) => this.lamps.setMatrixAt(i * 4 + n, M.makeTranslation(t.x + x * (t.hw + e), 0.015, t.z + z * (t.hl + e)))); });
    this.vents = traps.list.filter((t) => t.type === 'flames'); this.fire = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.16, 0), new THREE.MeshBasicMaterial({ toneMapped: false }), Math.max(1, this.vents.length * FLAMES)); this.fire.frustumCulled = false; this.fire.count = 0; G.add(this.fire); this.fire.setColorAt(0, new THREE.Color(1, 1, 1)); this.update(0);
  }
  update(dt) {
    if (!this.traps) return; this.time += dt; const c = new THREE.Color(), s = new V(), p = new V(), flash = this.time % 0.16 < 0.08;
    for (const [t, m] of this.moves) {
      if (t.type === 'button') { m.position.y = t.state === 'idle' ? 0 : -0.04; continue; }
      m.visible = t.type === 'pit' || t.type === 'flipper' || t.a > 0; if (!m.visible) continue; m.position.copy(t.body.translation()); m.quaternion.copy(t.body.rotation()); if (t.type === 'flipper') m.position.y += 0.012; else if (t.type === 'pit') m.position.y += t.a ? 0.012 : 0;
    }
    this.lit.forEach((t, i) => { if (t.state === 'warn') c.setRGB(flash ? 3 : 0.4, flash ? 1.8 : 0.2, 0.1); else if (t.state === 'up' || t.state === 'down') c.setRGB(2.4, 0.25, 0.12); else c.setRGB(0.16, 0.13, 0.05); for (let n = 0; n < 4; n++) this.lamps.setColorAt(i * 4 + n, c); }); if (this.lit.length) this.lamps.instanceColor.needsUpdate = true;
    let n = 0; for (const t of this.vents) if (t.a > 0) for (let i = 0; i < FLAMES; i++) { // each flame rises, shrinks and turns from yellow to red
      const f = (this.time * (1.5 + (i % 5) * 0.16) + i * 0.377) % 1, a = i * 2.4, r = 0.33 * Math.sqrt((i + 0.5) / FLAMES) * (1 - f * 0.55); p.set(t.x + Math.cos(a) * r, 0.05 + f * 1.05 * t.a, t.z + Math.sin(a) * r); s.set(1, 1.7, 1).multiplyScalar((1.15 - f) * t.a); Q.setFromAxisAngle(p.clone().set(0, 1, 0), a + f * 4);
      this.fire.setMatrixAt(n, M.compose(p, Q, s)); this.fire.setColorAt(n++, f < 0.3 ? c.setRGB(1.9, 1.35, 0.35) : c.setRGB(1.75, 0.95 - f * 0.85, 0.08));
    }
    this.fire.count = n; if (n) this.fire.instanceMatrix.needsUpdate = this.fire.instanceColor.needsUpdate = true;
  }
}
// the arena floor with holes for the pits, with the same picture on it as the plain one
function holed(pits) {
  const E = HALF, s = new THREE.Shape([[-E, -E], [E, -E], [E, E], [-E, E]].map(([x, y]) => new THREE.Vector2(x, y)));
  for (const p of pits) s.holes.push(new THREE.Path([[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([x, y]) => new THREE.Vector2(p.x + x * p.hw, -p.z + y * p.hl))));
  const g = new THREE.ShapeGeometry(s), at = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < at.count; i++) uv.setXY(i, (at.getX(i) + E) / (2 * E), (at.getY(i) + E) / (2 * E)); return g;
}
// a small drawing of a trap on its own, for the buttons
export function trapPicture(type) {
  const g = new THREE.Group(), T = TRAPS[type], [w, l] = spanOf({ type, turn: 0 }), t = { type, S: T, hw: w / 2, hl: l / 2 }, k = new Kit(); if (type === 'pit') { t.hw = t.hl = 0.75; } still[type](k, t); g.add(k.mesh());
  if (moving[type] && type !== 'pit') { const m = new Kit(); moving[type](m, t); const o = m.mesh(); if (type === 'flipper') { o.position.z = T.l / 2; o.rotation.x = SHAPE.FLAP * 0.8; } if (type === 'saw') o.position.y = SHAPE.SHOWS - SHAPE.BLADE; g.add(o); }
  if (type === 'flames') for (let i = 0; i < 9; i++) { const f = i / 9, m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.8 - f * 0.65, 0.12) })); m.scale.set(1.2 - f, 1.9 - f, 1.2 - f); m.position.set(Math.cos(i * 2.4) * 0.25 * (1 - f * 0.6), 0.12 + f * 0.75, Math.sin(i * 2.4) * 0.25 * (1 - f * 0.6)); g.add(m); }
  return g;
}
