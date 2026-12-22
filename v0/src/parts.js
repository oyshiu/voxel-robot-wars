import * as THREE from 'three';

// ---------- palette ----------
export const C = {
  g1: 0xc9ccd1, g2: 0x9a9ea6, g3: 0x5d6168, g4: 0x34373c, g5: 0x24262a,
  y: 0xe7b416, steel: 0xe4e6ea,
};
const GLOW = 'glow';

// ---------- voxel mesher (face culling + per-vertex ambient occlusion) ----------
// fn(x,y,z) -> null | color hex | 'glow'
// returns { solid: BufferGeometry, glow: BufferGeometry|null }
export function voxModel(nx, ny, nz, fn, origin = [nx / 2, 0, nz / 2], scale = 1 / 8) {
  const data = new Array(nx * ny * nz);
  const idx = (x, y, z) => x + nx * (y + ny * z);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) data[idx(x, y, z)] = fn(x, y, z) ?? null;
  const at = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) ? null : data[idx(x, y, z)];
  const occ = (p) => at(p[0], p[1], p[2]) !== null ? 1 : 0;
  const out = { solid: { p: [], n: [], c: [], i: [] }, glow: { p: [], n: [], c: [], i: [] } };
  const col = new THREE.Color();
  const AO = [0.45, 0.66, 0.84, 1];
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const v = at(x, y, z);
    if (v === null) continue;
    const isGlow = v === GLOW;
    const buf = isGlow ? out.glow : out.solid;
    if (!isGlow) col.setHex(v); else col.setRGB(1, 1, 1);
    const p = [x, y, z];
    for (let d = 0; d < 3; d++) for (const s of [1, -1]) {
      const q = p.slice(); q[d] += s;
      if (occ(q)) continue;
      const u = (d + 1) % 3, w = (d + 2) % 3;
      const corners = s > 0 ? [[0, 0], [1, 0], [1, 1], [0, 1]] : [[0, 0], [0, 1], [1, 1], [1, 0]];
      const base = buf.p.length / 3;
      const aos = [];
      for (const [du, dw] of corners) {
        const vp = p.slice(); vp[d] += s > 0 ? 1 : 0; vp[u] += du; vp[w] += dw;
        buf.p.push((vp[0] - origin[0]) * scale, (vp[1] - origin[1]) * scale, (vp[2] - origin[2]) * scale);
        const nrm = [0, 0, 0]; nrm[d] = s; buf.n.push(...nrm);
        const s1 = q.slice(); s1[u] += du ? 1 : -1;
        const s2 = q.slice(); s2[w] += dw ? 1 : -1;
        const cc = q.slice(); cc[u] += du ? 1 : -1; cc[w] += dw ? 1 : -1;
        const a = occ(s1), b = occ(s2);
        const ao = (a && b) ? 0 : 3 - (a + b + occ(cc));
        aos.push(ao);
        const k = isGlow ? 1 : AO[ao];
        buf.c.push(col.r * k, col.g * k, col.b * k);
      }
      if (aos[0] + aos[2] > aos[1] + aos[3]) buf.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else buf.i.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
    }
  }
  const mk = (b) => {
    if (!b.i.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
    g.setIndex(b.i);
    return g;
  };
  return { solid: mk(out.solid), glow: mk(out.glow) };
}

// helpers for 8x8x8 cells
const ext = (v) => v === 0 || v === 7;
const extCount = (x, y, z) => ext(x) + ext(y) + ext(z);
const chamfer = (x, y, z) => extCount(x, y, z) >= 2;

function plate(x, y, z, a, b) {
  // face voxel panel border pattern
  if (chamfer(x, y, z)) return null;
  if (extCount(x, y, z) === 1) {
    const o = [x, y, z].filter((v) => !ext(v));
    if (o.some((v) => v === 1 || v === 6)) return b;
  }
  return a;
}

const cellModel = (fn, ny = 8) => voxModel(8, ny, 8, fn, [4, 4, 4]);

// ---------- part catalogue ----------
// local frame: +z forward, +y up, cell centred at origin, 1 cell = 1 unit
export const PARTS = {
  core: {
    name: 'Core', desc: 'The brain. Lose it, lose the fight.', mass: 4, hp: 110, color: C.g2,
    model: () => cellModel((x, y, z) => {
      if (y >= 8) return (x === 6 && z === 1) ? (y === 10 ? GLOW : C.g4) : null;
      if (chamfer(x, y, z)) return null;
      if (z === 7 && x >= 1 && x <= 6 && y >= 2 && y <= 5) return null; // visor recess
      if (z === 6 && x >= 1 && x <= 6 && y >= 2 && y <= 5) return ((x === 2 || x === 5) && (y === 3 || y === 4)) ? GLOW : C.g5;
      if (y === 7 && (x === 2 || x === 5) && z >= 2 && z <= 5) return C.g4; // vents
      if (y === 0) return C.g3;
      return plate(x, y, z, C.g1, C.g2);
    }, 11),
  },
  light: {
    name: 'Light block', desc: 'Cheap structure. Fills out your frame.', mass: 1, hp: 40, color: C.g1,
    model: () => cellModel((x, y, z) => plate(x, y, z, C.g1, C.g2)),
  },
  heavy: {
    name: 'Armor block', desc: 'Heavy plating. Soaks up hits.', mass: 3, hp: 130, color: C.g3,
    model: () => cellModel((x, y, z) => {
      const v = plate(x, y, z, C.g3, C.g4);
      if (v === null) return null;
      if (extCount(x, y, z) === 1) { const o = [x, y, z].filter((q) => !ext(q)); if (o.every((q) => q === 2 || q === 5)) return C.g2; }
      return v;
    }),
  },
  wedge: {
    name: 'Wedge', desc: 'Ramp that lifts opponents. Faces forward.', mass: 1.5, hp: 70, color: C.g2,
    model: () => cellModel((x, y, z) => {
      if (y >= 8 - z) return null;
      if ((x === 0 || x === 7) && (y === 0 || z === 0)) return null;
      if (y === 7 - z) return ((x + z) % 4 < 2) ? C.y : C.g4;
      return plate(x, y, z, C.g2, C.g3) ?? C.g3;
    }),
    collider: 'wedge',
  },
  wheel: {
    name: 'Wheel', desc: 'Powered wheel. Needs to touch the floor to drive.', mass: 1.5, hp: 50, color: C.g4,
    model: () => cellModel((x, y, z) => {
      const dy = y - 3.5, dz = z - 3.5, r = Math.hypot(dy, dz);
      if (r > 4) return null;
      if (r > 2.8) {
        if (x === 0 || x === 7) return null;
        const sec = Math.floor((Math.atan2(dy, dz) + Math.PI) / (Math.PI / 6));
        return (r > 3.4 && sec % 2) ? C.g5 : C.g4;
      }
      if (x === 0 || x === 7) return r < 0.8 ? GLOW : (r < 1.8 ? C.g1 : null);
      return C.g2;
    }),
    collider: 'wheel', vscale: 1.2,
  },
  spike: {
    name: 'Spike', desc: 'Passive ram. Hurts what it hits.', mass: 1, hp: 60, color: C.g1,
    model: () => cellModel((x, y, z) => {
      if (z <= 2) return (ext(x) && ext(y)) || (z === 0 && (ext(x) || ext(y))) ? null : C.g3;
      const h = (7 - z) * 0.6 + 0.5;
      if (Math.abs(x - 3.5) <= h && Math.abs(y - 3.5) <= h) return z >= 6 ? C.steel : C.g1;
      return null;
    }),
    weapon: 'spike',
  },
  spinner: {
    name: 'Spinner', desc: 'Hold the button to spin up, then touch the enemy.', mass: 4, hp: 80, color: C.g3,
    model: () => cellModel((x, y, z) => {
      if (y <= 2) { if (chamfer(x, y === 2 ? 7 : y, z)) return null; return y === 2 ? (((x + z) % 4 < 2) ? C.y : C.g4) : C.g3; }
      if (y <= 4 && x >= 3 && x <= 4 && z >= 3 && z <= 4) return C.g2;
      return null;
    }),
    sub: () => voxModel(14, 1, 14, (x, y, z) => {
      const dx = x - 6.5, dz = z - 6.5, r = Math.hypot(dx, dz);
      if (r > 7) return null;
      const sec = Math.floor((Math.atan2(dz, dx) + Math.PI) / (Math.PI / 3));
      if (r > 5.2 && sec % 2) return null;
      if (r < 1.2) return C.g4;
      if (r < 2) return GLOW;
      return r > 5.2 ? C.steel : C.g1;
    }, [7, 0, 7]),
    subPos: [0, 0.125, 0], weapon: 'spinner',
  },
  hammer: {
    name: 'Hammer', desc: 'Press to smash down the way it faces. Mount it up high.', mass: 4, hp: 80, color: C.g3,
    model: () => cellModel((x, y, z) => {
      if (y <= 3) return chamfer(x, y === 3 ? 7 : y, z) ? null : (y === 3 ? C.g4 : C.g3);
      if (y <= 5 && x >= 1 && x <= 6 && z >= 3 && z <= 4) return C.g2;
      return null;
    }),
    sub: () => voxModel(8, 15, 8, (x, y, z) => {
      if (y < 10) return (x >= 3 && x <= 4 && z >= 3 && z <= 4) ? C.g2 : null;
      if (x < 1 || x > 6 || z < 1 || z > 6) return null;
      if (y === 12) return C.y;
      return chamfer(x === 1 ? 0 : x === 6 ? 7 : 3, y === 10 ? 0 : y === 14 ? 7 : 3, z === 1 ? 0 : z === 6 ? 7 : 3) ? null : C.g4;
    }, [4, 0, 4]),
    subPos: [0, 0.2, 0], weapon: 'hammer',
  },
  flipper: {
    name: 'Flipper', desc: 'Press to launch whatever is in front of it.', mass: 4, hp: 80, color: C.g3,
    model: () => cellModel((x, y, z) => {
      if (y <= 1) return chamfer(x, y === 1 ? 7 : y, z) ? null : C.g3;
      if (y <= 3 && x >= 3 && x <= 4 && z >= 2 && z <= 3) return GLOW;
      return null;
    }),
    sub: () => voxModel(8, 1, 10, (x, y, z) => (z >= 8 && (x === 0 || x === 7)) ? null : (((x + z) % 4 < 2) ? C.y : C.g4), [4, 0, 0]),
    subPos: [0, -0.25, -0.5], weapon: 'flipper',
  },
};
export const PART_KEYS = Object.keys(PARTS);

// cached geometry
const geoCache = {};
export function partGeo(key) {
  if (!geoCache[key]) {
    const p = PARTS[key];
    geoCache[key] = { main: p.model(), sub: p.sub ? p.sub() : null };
  }
  return geoCache[key];
}

export const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.15 });
export const teamGlow = [
  new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.45, 0.12).multiplyScalar(2.2), toneMapped: false }),
  new THREE.MeshBasicMaterial({ color: new THREE.Color(0.15, 0.7, 1.0).multiplyScalar(2.2), toneMapped: false }),
];
export const TEAM_CSS = ['#ff7a24', '#2bb4ff'];

// builds a THREE.Group for a part; returns { group, sub, mat }
export function buildPartMesh(key, team, opts = {}) {
  const g = partGeo(key);
  const p = PARTS[key];
  const group = new THREE.Group();
  const mat = opts.shared ? bodyMat : bodyMat.clone();
  const glow = opts.glowMat || teamGlow[team];
  const add = (parent, geo) => {
    if (geo.solid) { const m = new THREE.Mesh(geo.solid, mat); m.castShadow = true; m.receiveShadow = true; parent.add(m); }
    if (geo.glow) parent.add(new THREE.Mesh(geo.glow, glow));
  };
  const holder = new THREE.Group();
  if (p.vscale) holder.scale.setScalar(p.vscale);
  group.add(holder);
  add(holder, g.main);
  let sub = null;
  if (g.sub) {
    sub = new THREE.Group();
    sub.position.set(...p.subPos);
    add(sub, g.sub);
    group.add(sub);
  }
  return { group, holder, sub, mat };
}

// ---------- presets ----------
// grid: x 0..6, y 0..3, z 0..6 (z=6 is the front)
export const GRID = { w: 7, h: 4, d: 7 };
export const MAX_MASS = 42;

function bot(name, list) { return { id: 'p_' + name.toLowerCase().replace(/\W+/g, '_'), name, cells: list.map(([k, x, y, z]) => ({ k, x, y, z })) }; }
export const PRESETS = [
  bot('Buzzkill', [
    ['core', 3, 0, 3], ['light', 2, 0, 3], ['light', 4, 0, 3], ['light', 2, 0, 2], ['light', 3, 0, 2], ['light', 4, 0, 2],
    ['light', 2, 0, 4], ['light', 3, 0, 4], ['light', 4, 0, 4],
    ['wheel', 1, 0, 2], ['wheel', 5, 0, 2], ['wheel', 1, 0, 4], ['wheel', 5, 0, 4],
    ['spinner', 3, 0, 5], ['wedge', 2, 0, 5], ['wedge', 4, 0, 5], ['heavy', 3, 1, 3], ['heavy', 3, 1, 2],
  ]),
  bot('Thumper', [
    ['core', 3, 0, 3], ['heavy', 2, 0, 3], ['heavy', 4, 0, 3], ['light', 2, 0, 2], ['light', 3, 0, 2], ['light', 4, 0, 2],
    ['heavy', 2, 0, 4], ['light', 3, 0, 4], ['heavy', 4, 0, 4],
    ['wheel', 1, 0, 2], ['wheel', 5, 0, 2], ['wheel', 1, 0, 4], ['wheel', 5, 0, 4],
    ['light', 3, 1, 3], ['hammer', 3, 1, 4], ['spike', 2, 0, 5], ['spike', 4, 0, 5],
  ]),
  bot('Launchpad', [
    ['core', 3, 0, 3], ['light', 2, 0, 3], ['light', 4, 0, 3], ['light', 2, 0, 2], ['light', 3, 0, 2], ['light', 4, 0, 2],
    ['light', 2, 0, 4], ['light', 3, 0, 4], ['light', 4, 0, 4],
    ['wheel', 1, 0, 2], ['wheel', 5, 0, 2], ['wheel', 1, 0, 4], ['wheel', 5, 0, 4],
    ['flipper', 3, 0, 5], ['wedge', 2, 0, 5], ['wedge', 4, 0, 5], ['heavy', 2, 1, 3], ['heavy', 4, 1, 3], ['heavy', 3, 1, 3],
  ]),
];

export function robotMass(r) { return r.cells.reduce((s, c) => s + PARTS[c.k].mass, 0); }
