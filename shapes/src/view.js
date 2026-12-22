// Turns the shaped parts into meshes and builds the arena around them.
import * as THREE from 'three';
import { bevel, centre, cone, place, box, normalOf } from './geom.js';
import { MATERIALS } from './materials.js';
import { HALF } from './sim.js';

const mats = new Map(), looks = new WeakMap();
export const material = (mat, color) => { const k = mat + color; if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color, metalness: MATERIALS[mat].metal, roughness: MATERIALS[mat].rough })); return mats.get(k); };
const glow = (color, dead) => { const k = `glow${color}${dead}`; if (!mats.has(k)) mats.set(k, dead ? new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6 }) : new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.9), toneMapped: false })); return mats.get(k); };
export function geometry(poly) {
  if (looks.has(poly)) return looks.get(poly);
  const pos = [], nor = []; for (const f of poly) { const n = normalOf(f); for (let i = 1; i < f.length - 1; i++) for (const p of [f[0], f[i], f[i + 1]]) { pos.push(...p); nor.push(...n); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); looks.set(poly, g); return g;
}
const looksOf = new WeakMap();
export const look = (poly) => { if (!looksOf.has(poly)) looksOf.set(poly, bevel(poly, 0.008)); return looksOf.get(poly); };
const lines = new WeakMap();
export function outline(poly) { if (!lines.has(poly)) { const pos = []; for (const f of poly) f.forEach((p, i) => pos.push(...p, ...f[(i + 1) % f.length])); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); lines.set(poly, g); } return lines.get(poly); }
const chunkLook = (c, b = 0.007) => ((c.looks ||= {})[b] ||= bevel(c.poly, b));
const inner = (p) => { if (!p.inner) { const c = centre(p.poly); p.inner = p.poly.map((f) => f.map((q) => q.map((v, i) => c[i] + (v - c[i]) * 0.93))); } return p.inner; };
const shade = (color, k) => new THREE.Color(color).multiplyScalar(k).getHex();
const mesh = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; };
export function partMeshes(p, dead) {
  const g = new THREE.Group(), m = material(p.mat, p.color), whole = p.state.length === p.full;
  if (p.core && p.wear > 0.04) coreMeshes(g, p, dead);
  else if (whole && (p.core || p.hurt < MATERIALS[p.mat].tough * p.extra * 0.3)) g.add(mesh(geometry(p.look), m));
  else for (const c of p.state) { const o = mesh(geometry(chunkLook(c)), m); o.position.set(...c.off); g.add(o); }
  if (whole) for (const d of p.deco) g.add(mesh(geometry(d.poly), d.glow ? glow(d.color, dead) : material('plastic', d.color)));
  return g;
}
// The core shows how badly it is hurt: first dents, then dark cracks that widen, and at the end it glows from inside
function coreMeshes(g, p, dead) {
  const w = p.wear, wide = w < 0.3 ? 0.002 : w < 0.6 ? 0.007 : 0.013, m = material(p.mat, shade(p.color, w < 0.3 ? 1 : w < 0.6 ? 0.8 : 0.6));
  for (const c of p.state) { const o = mesh(geometry(chunkLook(c, wide)), m); o.position.set(...c.off); g.add(o); }
  if (p.state.length === p.full) { const o = new THREE.Mesh(geometry(inner(p)), w > 0.7 && !dead ? glow(0xff5a1a, false) : material('plastic', 0x0c0d0f)); g.add(o); }
}
const wheels = new Map();
export function wheelMesh(w, color) {
  const k = [w.r, w.w, color].join();
  if (!wheels.has(k)) {
    const turn = (p) => place(p, { rz: 90 }), list = [[bevel(turn(cone(w.r - 0.012, w.r - 0.012, w.w, 18)), 0.014), material('rubber', 0x191b1e)], [bevel(turn(cone(w.r * 0.6, w.r * 0.6, w.w + 0.014, 9)), 0.008), material('alu', 0xb9bfc7)], [turn(cone(w.r * 0.24, w.r * 0.24, w.w + 0.04, 6)), material('plastic', color)]];
    for (let i = 0; i < 12; i++) list.push([place(place(box(w.w * 0.96, 0.024, 0.036), { y: w.r - 0.013 }), { rx: i * 30 }), material('rubber', 0x232529)]);
    for (let i = 0; i < 3; i++) list.push([place(box(w.w + 0.022, w.r * 1.05, 0.03), { rx: i * 60 }), material('alu', 0x6f7681)]);
    wheels.set(k, list);
  }
  const g = new THREE.Group(); for (const [p, m] of wheels.get(k)) g.add(mesh(geometry(p), m)); g.position.set(w.x, w.y, w.z); return g;
}
const tex = (w, h, draw, rx, ry) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 8; return t; };
export function stage(scene) {
  const A = HALF, floor = tex(256, 256, (g, w, h) => { g.fillStyle = '#454a51'; g.fillRect(0, 0, w, h); for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${i % 2 ? '0,0,0' : '255,255,255'},${Math.random() * 0.045})`; g.fillRect(Math.random() * w, Math.random() * h, Math.random() * 26, 1 + Math.random() * 2); } g.strokeStyle = '#30343a'; g.lineWidth = 4; g.strokeRect(0, 0, w, h); }, A / 1.5, A / 1.5);
  const f = new THREE.Mesh(new THREE.PlaneGeometry(A * 2, A * 2), new THREE.MeshStandardMaterial({ map: floor, roughness: 0.7, metalness: 0.15 })); f.rotation.x = -Math.PI / 2; f.receiveShadow = true; scene.add(f);
  const stripes = tex(128, 32, (g, w, h) => { g.fillStyle = '#24262a'; g.fillRect(0, 0, w, h); g.fillStyle = '#e7b416'; for (let x = -h; x < w + h; x += 32) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h); g.lineTo(x + 16 + h, 0); g.lineTo(x + h, 0); g.fill(); } }, 18, 1);
  const wall = new THREE.MeshStandardMaterial({ color: 0x3a3e45, roughness: 0.6, metalness: 0.3 }), band = new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.6 }), glass = new THREE.MeshStandardMaterial({ color: 0x9fc4dd, transparent: true, opacity: 0.08, roughness: 0.1, depthWrite: false });
  for (let i = 0; i < 4; i++) {
    const g = new THREE.Group(); g.rotation.y = (i * Math.PI) / 2; scene.add(g);
    const put = (w, h, d, y, z, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(0, y, z); o.receiveShadow = true; g.add(o); };
    put(A * 2 + 0.5, 0.75, 0.25, 0.375, A + 0.125, wall); put(A * 2, 0.16, 0.02, 0.62, A - 0.011, band); put(A * 2, 2.2, 0.03, 1.85, A + 0.1, glass);
    for (let x = -A; x <= A; x += A / 3) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3, 0.2), wall); p.position.set(x, 1.5, A + 0.15); g.add(p); }
  }
}
