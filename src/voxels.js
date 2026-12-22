// Everything that turns cells and devices into meshes.
import * as THREE from 'three';
import { S, GRID, MATERIALS, MAT_KEYS, PAINTS, DEVICES, DIRS, key, unkey, basis, devSize } from './model.js';

const AO = [0.5, 0.7, 0.86, 1];
const tone = (x, y, z) => 0.94 + (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & 15) / 125; // small per-cell variation

function bevelTexture() {
  const n = 64, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, n, n);
  g.strokeStyle = 'rgba(0,0,0,.34)'; g.lineWidth = 5; g.strokeRect(0, 0, n, n);
  g.strokeStyle = 'rgba(0,0,0,.08)'; g.lineWidth = 4; g.strokeRect(5, 5, n - 10, n - 10);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
let mats = null;
export function cellMaterials() {
  if (mats) return mats;
  const map = bevelTexture(), mk = (roughness, metalness) => new THREE.MeshStandardMaterial({ vertexColors: true, map, roughness, metalness });
  return (mats = [mk(0.55, 0), mk(0.38, 0.55), mk(0.3, 0.75), mk(0.95, 0)]);
}
export const deviceMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 });
const deadGlow = new THREE.MeshBasicMaterial({ color: 0x15171a });
export const glows = [0xff7a24, 0x2bb4ff].map((c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2), toneMapped: false }));

const FACES = DIRS.map((n, d) => {
  const a = d >> 1, u = (a + 1) % 3, w = (a + 2) % 3;
  return { n, a, u, w, pos: !(d & 1), corners: d & 1 ? [[0, 0], [0, 1], [1, 1], [1, 0]] : [[0, 0], [1, 0], [1, 1], [0, 1]] };
});
function pushFace(buf, solid, p, f, col, toPos) {
  const q = [p[0] + f.n[0], p[1] + f.n[1], p[2] + f.n[2]], base = buf.p.length / 3, ao = [];
  const at = (du, dw) => { const s = [q[0], q[1], q[2]]; s[f.u] += du; s[f.w] += dw; return solid(s[0], s[1], s[2]) ? 1 : 0; };
  for (const [du, dw] of f.corners) {
    const v = [p[0], p[1], p[2]]; if (f.pos) v[f.a] += 1; v[f.u] += du; v[f.w] += dw;
    buf.p.push(...toPos(v)); buf.n.push(...f.n); buf.t.push(du, dw);
    const a = at(du ? 1 : -1, 0), b = at(0, dw ? 1 : -1), k = a && b ? 0 : 3 - a - b - at(du ? 1 : -1, dw ? 1 : -1);
    ao.push(k); buf.c.push(col.r * AO[k], col.g * AO[k], col.b * AO[k]);
  }
  if (ao[0] + ao[2] > ao[1] + ao[3]) buf.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  else buf.i.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
}
const newBuf = () => ({ p: [], n: [], c: [], t: [], i: [] });
function toGeo(b) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(b.t, 2));
  g.setIndex(b.i);
  return g;
}
export const toBody = (v) => [(v[0] - GRID.x / 2) * S, v[1] * S, (v[2] - GRID.z / 2) * S];

// cells: Map key -> {m, p, hp?}; tint(cell) may return a colour to use instead
export function cellMesh(cells, tint) {
  if (!cells.size) return null;
  const bufs = MAT_KEYS.map(newBuf), col = new THREE.Color();
  const solid = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < 32 && y < 32 && cells.has(key(x, y, z));
  for (const [k, c] of cells) {
    const p = unkey(k), M = MATERIALS[c.m];
    col.setHex(tint?.(c) ?? PAINTS[c.p || 0] ?? M.color).multiplyScalar(tone(...p) * (c.hp !== undefined ? 0.35 + 0.65 * (c.hp / M.tough) : 1));
    for (const f of FACES) if (!solid(p[0] + f.n[0], p[1] + f.n[1], p[2] + f.n[2])) pushFace(bufs[MAT_KEYS.indexOf(c.m)], solid, p, f, col, toBody);
  }
  const g = new THREE.Group(), M = cellMaterials();
  bufs.forEach((b, i) => { if (b.i.length) { const m = new THREE.Mesh(toGeo(b), M[i]); m.castShadow = m.receiveShadow = true; g.add(m); } });
  return g;
}

// ---------- device models, drawn with four small voxels per cell ----------
const C = { shell: 0x767d88, dark: 0x2c2f35, mid: 0x474c55, light: 0xc3c8cf, y: 0xe7b416, tyre: 0x1d1e21 };
const GLOW = -1;
function model(nx, ny, nz, fn) { // local axes: x = u, y = v, z = facing
  const data = new Map(), id = (x, y, z) => x + 64 * (y + 64 * z);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const v = fn(x, y, z); if (v != null) data.set(id(x, y, z), [x, y, z, v]); }
  const solid = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < 64 && y < 64 && data.has(id(x, y, z));
  const a = newBuf(), b = newBuf(), col = new THREE.Color(), pos = (v) => [((v[0] - nx / 2) * S) / 4, ((v[1] - ny / 2) * S) / 4, (v[2] * S) / 4];
  for (const [x, y, z, v] of data.values()) {
    if (v === GLOW) col.setRGB(1, 1, 1); else col.setHex(v);
    for (const f of FACES) if (!solid(x + f.n[0], y + f.n[1], z + f.n[2])) pushFace(v === GLOW ? b : a, solid, [x, y, z], f, col, pos);
  }
  return { solid: a.i.length ? toGeo(a) : null, glow: b.i.length ? toGeo(b) : null };
}
const edge = (v, n) => v === 0 || v === n - 1;
const MODELS = {
  core: () => ({
    base: model(16, 16, 12, (x, y, z) => {
      const e = edge(x, 16) + edge(y, 16) + edge(z, 12);
      if (e >= 2) return null;
      if (y === 15 && x > 2 && x < 13 && z > 3 && z < 9) return null; // visor recess on the front
      if (y === 14 && x > 2 && x < 13 && z > 3 && z < 9) return (x === 5 || x === 6 || x === 9 || x === 10) && z > 4 && z < 8 ? GLOW : C.dark;
      if (z === 11 && x > 3 && x < 12 && y > 3 && y < 10) return y % 2 ? C.dark : C.mid;
      if (z === 11 && y === 12 && x > 5 && x < 10) return GLOW;
      return z < 2 ? C.mid : x === 1 || x === 14 ? C.shell : C.light;
    }),
  }),
  motor: () => ({
    base: model(16, 16, 8, (x, y, z) => {
      const cx = edge(x, 16), cy = edge(y, 16);
      if (cx && cy) return null;
      if (z === 7) return Math.hypot(x - 7.5, y - 7.5) < 5 ? C.dark : (x < 3 || x > 12) && (y < 3 || y > 12) ? C.light : C.mid;
      if ((cx || cy) && z > 1 && z < 6) return (cx ? y : x) % 3 === 1 ? C.dark : C.shell;
      return C.mid;
    }),
    move: model(16, 16, 12, (x, y, z) => {
      const r = Math.hypot(x - 7.5, y - 7.5);
      if (z < 8) return null;
      if (z === 8) return r < 4 ? C.light : null;
      if (r > 8.4) return null;
      if (z === 11 && r < 2) return C.dark;
      return Math.floor(((Math.atan2(y - 7.5, x - 7.5) + Math.PI) / Math.PI) * 6) % 2 && r > 5 ? C.dark : C.y;
    }),
  }),
  hinge: () => ({
    base: model(16, 16, 13, (x, y, z) => {
      if (z < 3) return edge(x, 16) && edge(y, 16) ? null : C.mid;
      if (x > 2 && x < 13) return null;
      const r = Math.hypot(y - 7.5, z - 7.5);
      if (z > 7 && r > 5) return null;
      if (Math.abs(y - 7.5) > 6) return null;
      return edge(x, 16) && r < 2 ? C.light : C.shell;
    }),
    move: model(16, 16, 16, (x, y, z) => {
      if (z >= 14) return edge(x, 16) && edge(y, 16) ? null : z === 15 || edge(x, 16) || edge(y, 16) ? (((x + y) >> 2) % 2 ? C.dark : C.y) : C.y;
      if (x < 3 || x > 12) return null;
      const r = Math.hypot(y - 7.5, z - 7.5);
      if (r < 4.6) return x % 3 ? C.light : C.mid;
      return z > 7 && Math.abs(y - 7.5) < 4 ? C.mid : null;
    }),
  }),
};
for (const t of ['wheelS', 'wheelM', 'wheelL']) MODELS[t] = () => {
  const D = DEVICES[t], n = D.size * 4, w = D.len * 4, R = n / 2;
  return { move: model(n, n, w, (x, y, z) => {
    const dx = x - R + 0.5, dy = y - R + 0.5, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx) + Math.PI;
    if (r > R + 0.2) return null;
    if (r > R * 0.66) {
      const lug = Math.floor((a / (2 * Math.PI)) * D.size * 4) % 2;
      if (r > R - 1 && lug === (z < w / 2 ? 0 : 1)) return null;
      return edge(z, w) && r > R - 1.5 ? null : C.tyre;
    }
    if (z === w - 1) return null;
    if (z === w - 2) return r < R * 0.2 ? C.y : Math.floor((a / (2 * Math.PI)) * 12) % 2 && r > R * 0.28 && r < R * 0.56 ? C.dark : C.light;
    return C.shell;
  }) };
};
const cache = {};
const geos = (t) => (cache[t] ||= MODELS[t]());

// { base, move } groups already placed in body space
export function deviceMeshes(d, { glow = glows[0], dead = false } = {}) {
  const { u, v, n } = basis(d), s = devSize(d), foot = [d.x + s[0] / 2, d.y + s[1] / 2, d.z + s[2] / 2];
  foot[d.dir >> 1] = [d.x, d.y, d.z][d.dir >> 1] + (d.dir & 1 ? s[d.dir >> 1] : 0);
  const mx = new THREE.Matrix4().makeBasis(new THREE.Vector3(...u), new THREE.Vector3(...v), new THREE.Vector3(...n)).setPosition(...toBody(foot));
  const out = {};
  for (const [part, g] of Object.entries(geos(d.type))) {
    const o = new THREE.Group(); o.matrixAutoUpdate = false; o.matrix.copy(mx);
    if (g.solid) { const m = new THREE.Mesh(g.solid, deviceMat); m.castShadow = m.receiveShadow = true; o.add(m); }
    if (g.glow) o.add(new THREE.Mesh(g.glow, dead ? deadGlow : glow));
    out[part] = o;
  }
  return out;
}
// device geometry is shared, cell geometry is not
export function disposeCells(o) { o?.traverse((m) => { if (m.isMesh && cellMaterials().includes(m.material)) m.geometry.dispose(); }); }
