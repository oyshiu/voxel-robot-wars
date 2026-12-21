// Robot data model: no rendering and no physics engine in here, so the editor, the sim and the tests share it.
// A robot is a grid of small cells plus "devices" (core, motor, hinge, wheels) that cover several cells.
export const GRID = { x: 28, y: 16, z: 28 }; // z = 27 is the front
export const S = 0.1; // metres per cell
export const MASS_LIMIT = 150;

export const key = (x, y, z) => x + y * 32 + z * 1024;
export const unkey = (k) => [k & 31, (k >> 5) & 31, k >> 10];
export const inGrid = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < GRID.x && y < GRID.y && z < GRID.z;

// mass: kg per cell. tough: joules one cell absorbs before it breaks. hard: how the damage of a hit is shared.
// link: impulse (N·s) one cell-to-cell connection carries before it snaps.
export const MATERIALS = {
  plastic: { name: 'Plastic', mass: 0.08, tough: 22, hard: 1, link: 12, grip: 0.35, bounce: 0.25, color: 0xd9dce0, note: 'Very light. Shatters easily.' },
  alu: { name: 'Aluminium', mass: 0.2, tough: 60, hard: 2.2, link: 30, grip: 0.4, bounce: 0.12, color: 0xa4abb5, note: 'Good strength for its weight.' },
  steel: { name: 'Steel', mass: 0.55, tough: 190, hard: 5, link: 85, grip: 0.45, bounce: 0.1, color: 0x5b626d, note: 'Heavy and hard. Best for weapons.' },
  rubber: { name: 'Rubber', mass: 0.11, tough: 85, hard: 0.7, link: 20, grip: 1.1, bounce: 0.6, color: 0x2a2c30, note: 'Grips, bounces and soaks up hits.' },
};
export const MAT_KEYS = Object.keys(MATERIALS);
export const PAINTS = [null, 0xe7b416, 0xe0532f, 0x2f7fd6, 0x3f9a63, 0xf1efe8, 0x8a4fc0, 0x24262a];

// size = footprint edge, len = cells along the facing direction, base = how many of those stay still
export const DEVICES = {
  core: { name: 'Core', size: 4, len: 3, base: 3, mass: 12, hp: 900, note: 'The brain. If it breaks, the robot stops.' },
  motor: { name: 'Rotary motor', size: 4, len: 3, base: 2, mass: 9, hp: 700, note: 'Spins its yellow plate. Build your weapon on the plate.' },
  hinge: { name: 'Hinge', size: 4, len: 4, base: 2, mass: 9, hp: 700, note: 'Swings its yellow plate. Build a hammer or flipper on it.' },
  wheelS: { name: 'Small wheel', size: 4, len: 2, base: 0, mass: 2, hp: 450, wheel: true, note: '4 cells across. Light and quick to turn.' },
  wheelM: { name: 'Medium wheel', size: 6, len: 2, base: 0, mass: 3.5, hp: 800, wheel: true, note: '6 cells across. Good all-rounder.' },
  wheelL: { name: 'Large wheel', size: 8, len: 3, base: 0, mass: 7, hp: 1300, wheel: true, note: '8 cells across. Lots of push.' },
};
export const isMover = (d) => d.type === 'motor' || d.type === 'hinge';
export const isWheel = (d) => !!DEVICES[d.type].wheel;

// ---------- directions: 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z ----------
export const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
export const opp = (d) => d ^ 1;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const defaultFwd = (dir) => (dir >> 1 === 1 ? 4 : 2);
// right-handed frame: n = facing, v = swing direction, u = v x n
export function basis(d) {
  const n = DIRS[d.dir], v = DIRS[d.fwd ?? defaultFwd(d.dir)];
  return { u: cross(v, n), v, n };
}
// hinges turn n towards v for positive angles; motors spin around n
export function axisOf(d) {
  if (d.type !== 'hinge') return DIRS[d.dir];
  const { v, n } = basis(d);
  return cross(n, v);
}
export function devSize(d) {
  const D = DEVICES[d.type], s = [D.size, D.size, D.size];
  s[d.dir >> 1] = D.len;
  return s;
}
// box (min corner + size, in cells) covering the layers c0..c1-1 along the facing direction
export function layerBox(d, c0, c1) {
  const s = devSize(d), a = d.dir >> 1, min = [d.x, d.y, d.z], len = s[a];
  min[a] += d.dir & 1 ? len - c1 : c0;
  s[a] = c1 - c0;
  return { min, size: s };
}
export function boxCells(b) {
  const out = [];
  for (let z = 0; z < b.size[2]; z++) for (let y = 0; y < b.size[1]; y++) for (let x = 0; x < b.size[0]; x++) out.push([b.min[0] + x, b.min[1] + y, b.min[2] + z]);
  return out;
}
export const devCells = (d) => boxCells(layerBox(d, 0, DEVICES[d.type].len));
export const baseBox = (d) => layerBox(d, 0, DEVICES[d.type].base);
export const moveBox = (d) => layerBox(d, DEVICES[d.type].base, DEVICES[d.type].len);
export const layerOf = (d, x, y, z) => {
  const a = d.dir >> 1, o = [x - d.x, y - d.y, z - d.z][a];
  return d.dir & 1 ? DEVICES[d.type].len - 1 - o : o;
};
// pivot of the moving part, in cells
export function pivotOf(d) {
  const s = devSize(d), p = [d.x + s[0] / 2, d.y + s[1] / 2, d.z + s[2] / 2];
  return p; // motors and wheels only need a point on the axis, hinges pivot in the middle of the block
}

// ---------- what welds to what ----------
// Which rigid group a face belongs to. Two touching faces are joined only when they are in the same group,
// so a weapon can pass right over the chassis without being glued to it.
export function faceGroup(occ, x, y, z, dir) {
  if (!occ) return null;
  if (!occ.type) return occ.g;
  const D = DEVICES[occ.type];
  if (occ.type === 'core') return 0;
  if (D.wheel) return dir === opp(occ.dir) ? occ.g : null;
  if (layerOf(occ, x, y, z) < D.base) return occ.g;
  return dir === occ.dir && layerOf(occ, x, y, z) === D.len - 1 ? occ.id : null;
}

// ---------- robots ----------
let seq = 0;
export const newId = () => 'r' + Date.now().toString(36) + (seq++).toString(36);
export function emptyRobot(name = 'New robot') {
  return { id: newId(), name, cells: new Map(), devs: [{ id: 1, type: 'core', x: 12, y: 3, z: 12, dir: 2, g: 0 }], next: 2 };
}
export function occupancy(r) {
  const m = new Map(r.cells);
  for (const d of r.devs) for (const [x, y, z] of devCells(d)) m.set(key(x, y, z), d);
  return m;
}
export function serialize(r) {
  return { v: 2, id: r.id, name: r.name, next: r.next, devs: r.devs.map((d) => ({ ...d })), cells: [...r.cells].map(([k, c]) => [k, MAT_KEYS.indexOf(c.m), c.g, c.p || 0]) };
}
export function deserialize(o) {
  if (!o || o.v !== 2 || !Array.isArray(o.cells) || !Array.isArray(o.devs) || !o.devs.some((d) => d.type === 'core') || o.devs.some((d) => !DEVICES[d.type])) return null;
  return { id: o.id, name: String(o.name), next: o.next, devs: o.devs.map((d) => ({ ...d })), cells: new Map(o.cells.map(([k, m, g, p]) => [k, { m: MAT_KEYS[m] || 'alu', g, p }])) };
}
export function massOf(r) {
  let m = 0;
  for (const c of r.cells.values()) m += MATERIALS[c.m].mass;
  for (const d of r.devs) m += DEVICES[d.type].mass;
  return m;
}
// every material cell and device still joined to the core, directly or through motors and hinges
export function reachable(r, occ = occupancy(r)) {
  const seen = new Set(), core = r.devs.find((d) => d.type === 'core');
  const cellsOf = (o, k) => (o.type ? devCells(o) : [unkey(k)]);
  const stack = [[core, 0]];
  seen.add(core);
  while (stack.length) {
    const [o, k] = stack.pop();
    for (const [x, y, z] of cellsOf(o, k)) for (let d = 0; d < 6; d++) {
      const [dx, dy, dz] = DIRS[d], X = x + dx, Y = y + dy, Z = z + dz;
      if (!inGrid(X, Y, Z)) continue;
      const nk = key(X, Y, Z), q = occ.get(nk);
      if (!q || q === o || seen.has(q)) continue;
      const a = faceGroup(o, x, y, z, d);
      if (a !== null && a === faceGroup(q, X, Y, Z, opp(d))) { seen.add(q); stack.push([q, nk]); }
    }
  }
  return seen;
}
// all groups carried by a motor or hinge, itself included
export function carried(r, id) {
  const s = new Set([id]);
  for (let grew = true; grew;) { grew = false; for (const d of r.devs) if (isMover(d) && s.has(d.g) && !s.has(d.id)) { s.add(d.id); grew = true; } }
  return s;
}

// ---------- clearance ----------
// How far (radians, signed) a moving part can turn before it meets the rest of its own robot.
export function sweep(d, moving, blocked, target) {
  const p = pivotOf(d), ax = axisOf(d), step = Math.sign(target) * 0.05, n = Math.ceil(Math.abs(target) / 0.05);
  const rel = moving.map(([x, y, z]) => [x + 0.5 - p[0], y + 0.5 - p[1], z + 0.5 - p[2]]);
  for (let i = 1; i <= n; i++) {
    const a = i === n ? target : step * i, c = Math.cos(a), s = Math.sin(a);
    for (const v of rel) {
      const w = cross(ax, v), dt = (ax[0] * v[0] + ax[1] * v[1] + ax[2] * v[2]) * (1 - c);
      const q = [0, 1, 2].map((j) => Math.floor(v[j] * c + w[j] * s + ax[j] * dt + p[j] + 1e-6));
      if (blocked(q[0], q[1], q[2])) return step * (i - 1);
    }
  }
  return target;
}
export const targetAngle = (d) => (d.type === 'motor' ? Math.PI * 2 : ((d.angle ?? 100) * Math.PI) / 180);
export function clearance(r, d, occ = occupancy(r)) {
  const gs = carried(r, d.id), moving = [], fixed = new Set();
  for (const [k, o] of occ) {
    if (o === d) continue;
    if (gs.has(o.g) && !(o.type === 'core')) moving.push(unkey(k)); else fixed.add(k);
  }
  const t = targetAngle(d);
  const reach = sweep(d, moving, (x, y, z) => inGrid(x, y, z) && fixed.has(key(x, y, z)), t);
  return { reach, target: t, clear: Math.abs(reach - t) < 1e-6, load: moving.length };
}
export function problems(r) {
  const out = [], occ = occupancy(r), seen = reachable(r, occ);
  const loose = [...r.cells.values()].filter((c) => !seen.has(c)).length + r.devs.filter((d) => !seen.has(d)).length;
  const m = massOf(r);
  if (m > MASS_LIMIT) out.push(`${(m - MASS_LIMIT).toFixed(1)} kg over the limit. Remove cells or use lighter material.`);
  if (loose) out.push(`${loose} loose ${loose === 1 ? 'piece is' : 'pieces are'} not attached (red) and will be left out.`);
  if (!r.devs.some((d) => isWheel(d) && d.g === 0 && d.dir < 2)) out.push('No drive wheels. Put wheels on the left and right sides.');
  for (const d of r.devs) if (isMover(d)) {
    const c = clearance(r, d, occ), n = DEVICES[d.type].name.toLowerCase();
    if (!c.load) out.push(`Nothing is built on the ${n}'s yellow plate yet.`);
    else if (!c.clear) out.push(d.type === 'motor' ? 'A spinning part hits your own frame, so its motor is jammed.' : `A hinge stops at ${Math.round((c.reach * 180) / Math.PI)}° because it meets your own frame.`);
  }
  return out;
}

// ---------- mirror (left-right) ----------
export const mirrorDir = (d) => (d < 2 ? d ^ 1 : d);
export function mirrorDev(d) {
  const m = { ...d, x: GRID.x - d.x - devSize(d)[0], dir: mirrorDir(d.dir) };
  if (d.fwd !== undefined) m.fwd = mirrorDir(d.fwd);
  if (d.type === 'motor') m.rev = !d.rev;
  return m;
}
const same = (a, b) => a.type === b.type && a.x === b.x && a.y === b.y && a.z === b.z && a.dir === b.dir;
export function mirrorGroup(r, g) {
  if (g === 0) return 0;
  const d = r.devs.find((q) => q.id === g);
  if (!d) return null;
  const m = mirrorDev(d);
  return r.devs.find((q) => same(q, m))?.id ?? null;
}

// ---------- example robots ----------
function builder(name) {
  const r = emptyRobot(name);
  r.id = 'ex-' + name.toLowerCase();
  const api = {
    r,
    box(m, x0, y0, z0, x1, y1, z1, g = 0, p = 0) {
      const occ = occupancy(r);
      for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!occ.has(key(x, y, z))) r.cells.set(key(x, y, z), { m, g, p });
      return api;
    },
    cut(x0, y0, z0, x1, y1, z1) { for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) r.cells.delete(key(x, y, z)); return api; },
    dev(type, x, y, z, dir, o = {}) { const d = { id: r.next++, type, x, y, z, dir, g: 0, ...o }; r.devs.push(d); return d.id; },
    core(x, y, z) { Object.assign(r.devs[0], { x, y, z }); return api; },
    wheels(type, y, zs, xl) { const w = DEVICES[type].len; for (const z of zs) { api.dev(type, xl - w, y, z, 1); api.dev(type, GRID.x - xl, y, z, 0); } return api; },
    // plastic floor with an aluminium wall around it
    hull(x0, y0, z0, x1, y1, z1, wall = 'alu', p = 0) {
      api.box('plastic', x0, y0, z0, x1, y0, z1);
      api.box(wall, x0, y0 + 1, z0, x1, y1, z0, 0, p).box(wall, x0, y0 + 1, z1, x1, y1, z1, 0, p);
      return api.box(wall, x0, y0 + 1, z0, x0, y1, z1, 0, p).box(wall, x1, y0 + 1, z0, x1, y1, z1, 0, p);
    },
  };
  return api;
}
export function examples() {
  const out = [];
  { // horizontal bar on top: heavy steel tips on an aluminium bar
    const b = builder('Cyclone').core(12, 2, 6);
    b.hull(8, 1, 4, 19, 4, 21, 'alu', 1).wheels('wheelM', 0, [4, 16], 8);
    b.box('plastic', 9, 5, 5, 18, 5, 20).box('alu', 11, 2, 12, 16, 4, 17);
    const m = b.dev('motor', 12, 6, 13, 2, { key: 'Space', mode: 'toggle', speed: 100 });
    b.box('alu', 12, 9, 13, 15, 9, 16, m).box('alu', 6, 9, 14, 21, 9, 15, m).box('steel', 3, 9, 13, 5, 9, 16, m, 2).box('steel', 22, 9, 13, 24, 9, 16, m, 2);
    out.push(b.r);
  }
  { // vertical disc held between two arms at the front
    const b = builder('Sawtooth').core(12, 2, 5);
    b.hull(8, 1, 2, 19, 4, 14, 'alu', 3).wheels('wheelM', 0, [2, 13], 8);
    b.box('plastic', 9, 5, 3, 18, 5, 13).box('alu', 17, 2, 15, 19, 6, 20, 0, 3).box('alu', 17, 5, 11, 19, 6, 14, 0, 3);
    const m = b.dev('motor', 16, 3, 21, 1, { key: 'Space', mode: 'toggle', speed: 100, rev: true });
    b.box('alu', 19, 1, 21, 19, 6, 24, 0, 3);
    const cx = 15, cy = 5, cz = 23;
    for (let y = -4; y < 4; y++) for (let z = -4; z < 4; z++) {
      const q = Math.hypot(y + 0.5, z + 0.5);
      if (q < 4.3) for (const x of [cx, cx - 1]) b.box(q > 3 ? 'steel' : 'alu', x, cy + y, cz + z, x, cy + y, cz + z, m, q > 3 ? 1 : 0);
    }
    b.box('rubber', 9, 1, 15, 11, 2, 17).box('steel', 9, 1, 18, 11, 1, 18);
    out.push(b.r);
  }
  { // overhead hammer with a drawn spike on its face
    const b = builder('Woodpecker').core(12, 2, 7);
    b.hull(8, 1, 5, 19, 4, 22, 'alu', 2).wheels('wheelM', 0, [5, 17], 8);
    b.box('plastic', 9, 5, 6, 18, 5, 21).box('alu', 12, 2, 17, 15, 4, 20).box('steel', 8, 1, 23, 19, 1, 23);
    const h = b.dev('hinge', 12, 6, 17, 2, { fwd: 4, key: 'KeyF', angle: 95, speed: 100 });
    b.box('alu', 12, 10, 17, 15, 10, 20, h).box('alu', 13, 11, 18, 14, 13, 19, h).box('steel', 12, 14, 17, 15, 15, 20, h, 1).box('steel', 13, 14, 21, 14, 15, 21, h).box('steel', 13, 14, 22, 14, 14, 22, h);
    out.push(b.r);
  }
  { // flipper: hinge at the back, long arm over the deck, scoop down at the front
    const b = builder('Shovel').core(12, 2, 3);
    b.hull(9, 1, 1, 18, 4, 18, 'alu', 4).wheels('wheelM', 0, [1, 15], 9);
    b.box('plastic', 11, 5, 2, 16, 5, 6);
    const h = b.dev('hinge', 12, 6, 2, 2, { fwd: 4, key: 'KeyF', angle: -55, speed: 100 });
    b.box('alu', 12, 10, 2, 15, 10, 5, h, 1).box('alu', 13, 10, 3, 14, 12, 21, h, 1).box('alu', 13, 1, 21, 14, 9, 23, h, 1);
    b.box('alu', 10, 1, 21, 17, 1, 23, h, 1).box('steel', 10, 0, 21, 17, 0, 26, h);
    out.push(b.r);
  }
  return out;
}
export function dummyRobot() {
  const b = builder('Crash dummy').core(12, 3, 12);
  b.hull(8, 2, 6, 19, 6, 21, 'alu').wheels('wheelM', 0, [6, 16], 8);
  b.box('plastic', 8, 7, 6, 19, 7, 21, 0, 1).box('steel', 9, 3, 22, 18, 5, 22).box('rubber', 9, 3, 5, 18, 5, 5).box('plastic', 11, 8, 11, 16, 11, 16, 0, 1);
  return b.r;
}
