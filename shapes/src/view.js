// Turns the shaped parts into meshes and builds the arena around them.
import * as THREE from 'three';
import { bevel, centre, cone, place, box, normalOf, volume, random } from './geom.js';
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
const lines = new WeakMap();
export function outline(poly) { if (!lines.has(poly)) { const pos = []; for (const f of poly) f.forEach((p, i) => pos.push(...p, ...f[(i + 1) % f.length])); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); lines.set(poly, g); } return lines.get(poly); }
const inner = (p) => { if (!p.inner) { const c = centre(p.poly); p.inner = p.poly.map((f) => f.map((q) => q.map((v, i) => c[i] + (v - c[i]) * 0.93))); } return p.inner; };
const mesh = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; };

const looksOf = new WeakMap();
export const look = (poly) => { if (!looksOf.has(poly)) looksOf.set(poly, bevel(poly, 0.008)); return looksOf.get(poly); };

// ---------- paint ----------
// Everything that shows on a part (colour, worn edges, stripes, bolts) is baked into one mesh per part with
// vertex colours, so there is one material per kind of stuff and no more draw calls than a plain grey robot.
// To add a material, give it one line here. A material without one still draws, using its numbers in materials.js.
// metalness, roughness: how it catches the light. wear: which picture of wear below. tone: how dark its colour is.
// edge: what worn edges turn into, [towards this colour, how far], or a brightening factor. stud: bolt colour (null = no bolts).
const LOOKS = {
  alu: { metalness: 0.06, roughness: 0.58, wear: 'chips', tone: 0.92, edge: [0xdfe5ee, 0.28], stud: () => 0xd5dbe4 }, // painted
  steel: { metalness: 0.7, roughness: 0.42, wear: 'brushed', tone: 0.82, edge: [0xdfe5ee, 0.4], stud: () => 0x565d68 }, // heavy, brushed
  titanium: { metalness: 0.4, roughness: 0.34, wear: 'brushed', tone: 0.95, edge: [0xffc94d, 0.75], stud: () => 0xe8b23c }, // gold edges and bolts
  hard: { metalness: 0.7, roughness: 0.22, wear: 'brushed', tone: 0.34, edge: [0x8fd4ff, 0.7], stud: () => 0x151922 }, // much darker, with icy blue edges
  plastic: { metalness: 0, roughness: 0.3, wear: 'scuffs', tone: 0.92, edge: 1.45, stud: (c) => mix(c, 0xffffff, 0.18) }, // glossy toy
  rubber: { metalness: 0, roughness: 0.96, wear: 'grooves', tone: 0.92, edge: 1.6, stud: null },
};
const lookOf = (mat) => LOOKS[mat] || { ...LOOKS.plastic, metalness: MATERIALS[mat]?.metal ?? 0, roughness: MATERIALS[mat]?.rough ?? 0.6 };
// small grey pictures of wear, multiplied over the paint
const WEAR = {
  chips({ n, r, blob, line }) {
    for (let i = 0; i < 26; i++) blob(r() * n, r() * n, 6 + r() * 14, 4 + r() * 10, `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},0.035)`);
    for (let i = 0; i < 14; i++) { const x = r() * n, y = r() * n, a = r() * 7, l = 4 + r() * 16; line(x, y, Math.cos(a) * l, Math.sin(a) * l, 'rgba(70,70,70,0.45)'); line(x, y + 1, Math.cos(a) * l, Math.sin(a) * l, '#ffffff'); }
    for (let i = 0; i < 9; i++) { const x = r() * n, y = r() * n, s = 1 + r() * 2.2; blob(x, y, s + 0.8, s, '#ffffff'); blob(x, y, s, s * 0.7, '#8d8d8d'); }
  },
  brushed({ n, r, line }) {
    for (let i = 0; i < 260; i++) line(r() * n, r() * n, 10 + r() * 50, 0, r() < 0.5 ? `rgba(0,0,0,${0.04 + r() * 0.08})` : `rgba(255,255,255,${0.15 + r() * 0.4})`);
    for (let i = 0; i < 6; i++) { const a = r() * 7, l = 8 + r() * 18; line(r() * n, r() * n, Math.cos(a) * l, Math.sin(a) * l, '#ffffff', 1.5); }
  },
  scuffs({ n, r, blob, line }) {
    for (let i = 0; i < 14; i++) blob(r() * n, r() * n, 8 + r() * 18, 6 + r() * 12, `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},0.025)`);
    for (let i = 0; i < 6; i++) { const a = r() * 7, l = 3 + r() * 9; line(r() * n, r() * n, Math.cos(a) * l, Math.sin(a) * l, '#ffffff'); }
  },
  grooves({ n, g }) { g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, n, n); for (let y = 0; y < n; y += 16) { g.fillStyle = '#8f8f8f'; g.fillRect(0, y, n, 5); g.fillStyle = '#ffffff'; g.fillRect(0, y + 5, n, 2); } },
};
const wearMaps = {};
function wearMap(kind) {
  if (wearMaps[kind]) return wearMaps[kind];
  const n = 128, r = random(kind.length * 97 + kind.charCodeAt(0)), c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d');
  g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, n, n);
  const blob = (x, y, rx, ry, style) => { g.fillStyle = style; for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) { g.beginPath(); g.ellipse(x + dx, y + dy, rx, ry, 0, 0, 7); g.fill(); } }; // drawn wrapped, so it tiles
  const line = (x, y, dx, dy, style, w = 1) => { g.strokeStyle = style; g.lineWidth = w; for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + dx, y + oy + dy); g.stroke(); } };
  WEAR[kind]({ n, r, g, blob, line });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return (wearMaps[kind] = t);
}
const painted = {};
export const paintMaterial = (mat) => { if (!painted[mat]) { const { metalness, roughness, wear } = lookOf(mat); painted[mat] = new THREE.MeshStandardMaterial({ metalness, roughness, vertexColors: true, map: wearMap(wear) }); } return painted[mat]; };

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], diff = (a, b) => a.map((v, i) => v - b[i]);
const mix = (a, b, k) => new THREE.Color(a).lerp(new THREE.Color(b), k), times = (a, k) => new THREE.Color(a).multiplyScalar(k);
function buffer() {
  const pos = [], nor = [], uv = [], col = [];
  return {
    face(f, color, lift = 0) { // flat textures laid on from whichever side the face looks to most
      const n = normalOf(f), a = n.map(Math.abs), [i, j] = a[1] >= a[0] && a[1] >= a[2] ? [0, 2] : a[0] >= a[2] ? [2, 1] : [0, 1];
      for (let k = 1; k < f.length - 1; k++) for (const p of [f[0], f[k], f[k + 1]]) { pos.push(p[0] + n[0] * lift, p[1] + n[1] * lift, p[2] + n[2] * lift); nor.push(...n); uv.push(p[i] * 2.4, p[j] * 2.4); col.push(color.r, color.g, color.b); }
    },
    build() { const g = new THREE.BufferGeometry(); for (const [k, v, s] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['color', col, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(v, s)); return g; },
  };
}
// keeps the part of a flat face where lo <= p·axis <= hi
function band(f, axis, lo, hi) {
  let out = f;
  for (const [sign, limit] of [[1, hi], [-1, -lo]]) {
    const next = [];
    out.forEach((p, i) => { const q = out[(i + 1) % out.length], a = sign * dot(axis, p) - limit, b = sign * dot(axis, q) - limit; if (a <= 0) next.push(p); if ((a < 0 && b > 0) || (a > 0 && b < 0)) next.push(p.map((v, k) => v + (q[k] - v) * (a / (a - b)))); });
    out = next; if (out.length < 3) return null;
  }
  return out;
}
// the pieces of a face that get the trim colour; c and size are the middle and size of the whole part
function trimFaces(pattern, f, c, size) {
  const n = normalOf(f), [w] = size, out = [], put = (g) => g && out.push(g), span = (axis) => { const v = f.map((p) => dot(axis, p)); return [Math.min(...v), Math.max(...v)]; };
  const repeat = (axis, from, period, duty, face = f) => { if (!face) return; const v = face.map((p) => dot(axis, p)), lo = Math.min(...v), hi = Math.max(...v); for (let s = from + Math.floor((lo - from) / period) * period; s < hi; s += period) put(band(face, axis, s, s + period * duty)); };
  if (pattern === 'stripes' && Math.abs(n[0]) < 0.6 && n[1] > -0.5) for (const s of [-1, 1]) put(band(f, [1, 0, 0], c[0] + s * w * 0.13 - w * 0.055, c[0] + s * w * 0.13 + w * 0.055));
  if (pattern === 'hazard' && Math.abs(n[1]) < 0.75) repeat(Math.abs(n[0]) > 0.7 ? [0, 1, 1] : [1, 1, 0], 0, 0.14, 0.5);
  if (pattern === 'flash') {
    if (n[1] > 0.5) for (const s of [-1, 1]) { const half = band(f, [s, 0, 0], s * c[0], Infinity); if (half) for (const k of [0.1, 0.28]) put(band(half, [s * 0.75, 0, 1], c[2] + s * c[0] * 0.75 + size[2] * k, c[2] + s * c[0] * 0.75 + size[2] * k + 0.075)); }
    else if (Math.abs(n[0]) > 0.7) { const [lo, hi] = span([0, 1, 0]); put(band(f, [0, 1, 0], lo + (hi - lo) * 0.4, lo + (hi - lo) * 0.62)); }
  }
  if (pattern === 'checker' && n[1] > 0.8) { const q = Math.max(0.07, w / 8); for (let i = -6; i < 6; i++) { const col = band(f, [1, 0, 0], c[0] + i * q, c[0] + (i + 1) * q); if (!col) continue; for (let k = 0; k < 2; k++) if ((i + k) & 1) put(band(col, [0, 0, 1], c[2] - size[2] / 2 + k * q, c[2] - size[2] / 2 + (k + 1) * q)); } }
  return out;
}
const inside = (p, f, n) => f.every((a, i) => { const b = f[(i + 1) % f.length], e = diff(b, a), d = diff(p, a); return n[0] * (e[1] * d[2] - e[2] * d[1]) + n[1] * (e[2] * d[0] - e[0] * d[2]) + n[2] * (e[0] * d[1] - e[1] * d[0]) >= -1e-6; });
const hexagon = cone(0.014, 0.011, 0.01, 6);
// where bolts go: near the corners of every face that is big enough
function boltSpots(poly) {
  const out = [];
  for (const f of poly) {
    if (f.length > 6) continue; const n = normalOf(f), m = centre([f]); if (n[1] < -0.7) continue;
    for (const v of f) { const d = diff(m, v), l = Math.hypot(...d); if (l < 0.085) continue; const p = v.map((x, i) => x + (d[i] / l) * 0.055); if (inside(p, f, n) && !out.some((o) => Math.hypot(...diff(o.p, p)) < 0.07)) out.push({ p, n, f }); }
  }
  return out;
}
function bolt(out, { p, n }, color) { // a short hexagon standing on the face
  const ref = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], x = [ref[1] * n[2] - ref[2] * n[1], ref[2] * n[0] - ref[0] * n[2], ref[0] * n[1] - ref[1] * n[0]], k = Math.hypot(...x); for (let i = 0; i < 3; i++) x[i] /= k;
  const z = [x[1] * n[2] - x[2] * n[1], x[2] * n[0] - x[0] * n[2], x[0] * n[1] - x[1] * n[0]];
  for (const f of hexagon) out.face(f.map((q) => p.map((v, i) => v + x[i] * q[0] + n[i] * (q[1] + 0.004) + z[i] * q[2])), color);
}
const made = []; // old meshes give their memory on the graphics card back; one that is still shown is simply sent again
const keep = (g) => { made.push(g); if (made.length > 1200) made.shift().dispose(); return g; };
const skins = new WeakMap(), about = new WeakMap();
function facts(poly) { // middle, size, faces and bolt places of a whole part, worked out once
  if (!about.has(poly)) {
    const pts = poly.flat(), lo = [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i]))), hi = [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i])));
    let area = 0; for (const f of poly) for (let i = 1; i < f.length - 1; i++) { const a = diff(f[i], f[0]), b = diff(f[i + 1], f[0]); area += Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) / 2; }
    about.set(poly, { c: lo.map((v, i) => (v + hi[i]) / 2), size: hi.map((v, i) => v - lo[i]), planes: poly.map((f) => { const n = normalOf(f); return [n, dot(n, f[0])]; }), round: Math.min(0.018, (0.4 * volume(poly)) / area), bolts: boltSpots(poly) });
  }
  return about.get(poly);
}
// The painted mesh of a part (whole) or of one chunk of it. `gap` is how far a chunk's edges are cut back.
export function skin(whole, mat, color, { trim = color, pattern = 'plain', chunk = null, gap = 0, shade = 1 } = {}) {
  const src = chunk || whole, key = `${mat},${color},${trim},${pattern},${gap},${shade}`;
  if (!skins.has(src)) skins.set(src, new Map()); const cached = skins.get(src).get(key); if (cached) return cached;
  const info = facts(whole), poly = bevel(src, chunk ? gap : info.round), normals = src.map(normalOf), out = buffer();
  const onSkin = (f, n) => info.planes.some(([m, d]) => dot(m, n) > 0.999 && Math.abs(dot(m, f[0]) - d) < 2e-3);
  const how = lookOf(mat), base = times(color, shade * how.tone), accent = times(trim, shade);
  // edges rubbed bright on a sound part; dark once it is in pieces, so the cracks stand out
  const edge = chunk ? times(color, shade * 0.4) : Array.isArray(how.edge) ? mix(color, ...how.edge) : times(color, how.edge);
  for (const f of poly) {
    const n = normalOf(f); if (!normals.some((m) => dot(m, n) > 0.999)) { out.face(f, edge); continue; }
    const outside = !chunk || onSkin(f, n); out.face(f, outside ? base : times(color, shade * 0.55));
    if (outside && pattern !== 'plain') for (const g of trimFaces(pattern, f, info.c, info.size)) out.face(g, accent, 0.0012);
  }
  if (how.stud) {
    const stud = times(how.stud(color), shade);
    for (const b of info.bolts) if (!chunk || poly.some((f) => { const n = normalOf(f); return dot(n, b.n) > 0.999 && Math.abs(dot(n, diff(b.p, f[0]))) < 2e-3 && inside(b.p, f, n); })) bolt(out, b, stud);
  }
  const g = keep(out.build()); skins.get(src).set(key, g); return g;
}

export function partMeshes(p, dead) {
  const g = new THREE.Group(), m = paintMaterial(p.mat), whole = p.state.length === p.full, opt = { trim: p.trim, pattern: p.pattern };
  const chunks = (gap, shade) => { for (const c of p.state) { const o = mesh(skin(p.poly, p.mat, p.color, { ...opt, chunk: c.poly, gap, shade }), m); o.position.set(...c.off); g.add(o); } };
  // The core shows how badly it is hurt: first dents, then dark cracks that widen, and at the end it glows from inside
  if (p.core && p.wear > 0.04) {
    const w = p.wear; chunks(w < 0.3 ? 0.002 : w < 0.6 ? 0.007 : 0.013, w < 0.3 ? 1 : w < 0.6 ? 0.72 : 0.48);
    if (whole) g.add(new THREE.Mesh(geometry(inner(p)), w > 0.7 && !dead ? glow(0xff5a1a, false) : material('plastic', 0x0c0d0f)));
  } else if (whole && (p.core || p.hurt < MATERIALS[p.mat].tough * p.extra * 0.3)) g.add(mesh(skin(p.poly, p.mat, p.color, opt), m));
  else chunks(0.007, 1);
  if (whole) for (const d of p.deco) g.add(mesh(geometry(d.poly), d.glow ? glow(d.color, dead) : material('plastic', d.color)));
  return g;
}

// ---------- wheels ----------
const wheels = new Map();
export function wheelMesh(w, color) {
  const k = [w.r, w.w, color].join();
  if (!wheels.has(k)) {
    const turn = (p) => place(p, { rz: 90 }), tyre = buffer(), hub = buffer(), add = (to, p, c) => { for (const f of p) to.face(f, new THREE.Color(c)); };
    add(tyre, bevel(turn(cone(w.r - 0.024, w.r - 0.024, w.w, 16)), 0.02), 0x24262c);
    for (let i = 0; i < 10; i++) add(tyre, place(bevel(place(box(w.w * 1.04, 0.032, w.r * 0.36), { y: w.r - 0.018 }), 0.007), { rx: i * 36 }), 0x2f323a); // fat tread blocks
    add(hub, bevel(turn(cone(w.r * 0.62, w.r * 0.62, w.w + 0.02, 10)), 0.01), color);
    add(hub, bevel(turn(cone(w.r * 0.24, w.r * 0.2, w.w + 0.06, 8)), 0.008), 0xdfe4ec);
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) add(hub, place(turn(cone(w.r * 0.07, w.r * 0.07, 0.014, 6)), { x: s * (w.w / 2 + 0.014), y: Math.cos(i * 1.2566) * w.r * 0.42, z: Math.sin(i * 1.2566) * w.r * 0.42 }), 0xdfe4ec);
    wheels.set(k, [[tyre.build(), paintMaterial('rubber')], [hub.build(), paintMaterial('plastic')]]);
  }
  const g = new THREE.Group(); for (const [geo, m] of wheels.get(k)) g.add(mesh(geo, m)); g.position.set(w.x, w.y, w.z); return g;
}
// the rollers, hubs and lugs of a track, in the space of the part; the belt itself is one of the robot's solids
const LUG = new THREE.BoxGeometry(1, 1, 1);
export function trackMesh(p, color) {
  const g = new THREE.Group(), c = Math.max(0.01, p.l / 2 - p.r), r = p.r, y = p.w / 2 + 0.015, n = Math.max(2, Math.min(5, Math.round((2 * c) / (1.7 * r)) + 1)), loop = 4 * c + 2 * Math.PI * r, lugs = Math.round(loop / 0.09);
  for (let i = 0; i < n; i++) { const w = wheelHub(r * 0.72, p.w + 0.02, color); w.rotation.z = Math.PI / 2; w.position.set(-c + (2 * c * i) / (n - 1), y, 0); g.add(w); }
  const o = new THREE.InstancedMesh(LUG, material('rubber', 0x3a3e45), lugs); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; g.add(o);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), s = new THREE.Vector3(0.035, p.w * 0.98, 0.016), a1 = 2 * c, a2 = a1 + Math.PI * r, a3 = a2 + 2 * c;
  g.userData.run = (d) => { // moves the lugs along the belt; d in metres
    for (let i = 0; i < lugs; i++) {
      const k = ((((i * loop) / lugs + d) % loop) + loop) % loop; let x, z, a;
      if (k < a1) [x, z, a] = [-c + k, r, 0]; else if (k < a2) { a = (k - a1) / r; [x, z] = [c + Math.sin(a) * r, Math.cos(a) * r]; } else if (k < a3) [x, z, a] = [c - (k - a2), -r, Math.PI]; else { a = Math.PI + (k - a3) / r; [x, z] = [-c + Math.sin(a) * r, Math.cos(a) * r]; }
      o.setMatrixAt(i, m.compose(at.set(x, y, z), q.setFromAxisAngle(Y, a), s));
    }
    o.instanceMatrix.needsUpdate = true;
  }; g.userData.run(0); return g;
}
function wheelHub(r, w, color) { const k = ['hub', r, w, color].join(); if (!wheels.has(k)) { const turn = (p) => place(p, { rz: 90 }); wheels.set(k, [[bevel(turn(cone(r, r, w, 12)), 0.008), material('alu', 0x6f7681)], [turn(cone(r * 0.45, r * 0.45, w + 0.02, 6)), material('plastic', color)]]); } const g = new THREE.Group(); for (const [p, m] of wheels.get(k)) g.add(mesh(geometry(p), m)); return g; }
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
  return f;
}
