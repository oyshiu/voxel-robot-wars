// Stretchable parts. Each one is a box with a shape inside it, made of ordinary cells, so physics and breaking need no special cases.
// Local axes: a = u (sideways), b = v (the way the part "faces"), c = n (away from the surface it is mounted on).
import { GRID, DIRS, DEVICES, MATERIALS, MAT_KEYS, key, unkey, inGrid, opp, basis, defaultFwd, devSize, devCells, occupancy, reachable, isMover, isWheel, mirrorDir, mirrorGroup, mirrorDev, newId } from './model.js';

const solid = () => 1;
const mid = (i, n) => Math.abs(i + 0.5 - n / 2);
const least = (n) => (n % 2 ? 0.5 : 1);
const corner = (i, n) => (n > 2 && (i === 0 || i === n - 1) ? 1 : 0);
// shape returns 0 (empty), 1 (the part's material) or 2 (always plastic)
export const PARTS = {
  bar: { name: 'Bar', cat: 'weapon', s: [16, 4, 2], m: 'alu', shape: solid, note: 'Long and flat. Put it on a motor, then add tips to its ends.' },
  disc: { name: 'Disc', cat: 'weapon', s: [10, 10, 2], min: [4, 4, 1], m: 'alu', round: true, note: 'Round. Stretch it thicker to make a drum.', shape: (a, b, c, A, B) => (((a + 0.5) / A) * 2 - 1) ** 2 + (((b + 0.5) / B) * 2 - 1) ** 2 <= 1.03 },
  tip: { name: 'Tip', cat: 'weapon', s: [4, 2, 2], m: 'steel', shape: solid, note: 'Small and heavy. On a spinning part you get a matching one on each side.' },
  arm: { name: 'Arm', cat: 'weapon', s: [2, 3, 7], m: 'alu', shape: solid, note: 'Reaches out from a surface. Good for hammers and for holding motors.' },
  head: { name: 'Hammer head', cat: 'weapon', s: [6, 4, 3], m: 'steel', note: 'Heavy block for the end of an arm.', shape: (a, b, c, A, B, C) => corner(a, A) + corner(b, B) + corner(c, C) < 2 },
  spike: { name: 'Spike', cat: 'weapon', s: [4, 4, 5], m: 'steel', note: 'Narrow point. Digs deeper than a flat face.', shape: (a, b, c, A, B, C) => mid(a, A) < Math.max(least(A), (A / 2) * (1 - c / C)) && mid(b, B) < Math.max(least(B), (B / 2) * (1 - c / C)) },
  blade: { name: 'Blade', cat: 'weapon', s: [8, 3, 4], m: 'steel', note: 'Wide with a thin edge.', shape: (a, b, c, A, B, C) => mid(b, B) < Math.max(least(B), (B / 2) * (1 - c / C)) },
  scoop: { name: 'Scoop', cat: 'weapon', s: [10, 4, 6], min: [2, 2, 2], m: 'steel', note: 'Flat lip that slides under others. Put it on a hinge arm to flip them.', shape: (a, b, c) => b === 0 || c === 0 },
  plate: { name: 'Plate', cat: 'armour', s: [10, 4, 1], m: 'alu', shape: solid, note: 'Flat armour. Pull it thicker for more protection.' },
  wedge: { name: 'Wedge', cat: 'armour', s: [12, 4, 5], min: [2, 2, 2], m: 'alu', note: 'Ramp that makes others ride up over you.', shape: (a, b, c, A, B, C) => { const h = Math.max(1, B * (1 - c / C)); return b < h && (b >= h - 2 || c === 0 || a === 0 || a === A - 1); } },
  bumper: { name: 'Bumper', cat: 'armour', s: [12, 3, 2], m: 'rubber', note: 'Soft edge that soaks up hits.', shape: (a, b, c, A, B, C) => !(c === C - 1 && C > 1 && (corner(b, B) || corner(a, A))) },
  block: { name: 'Block', cat: 'armour', s: [4, 4, 4], m: 'alu', shape: solid, note: 'Plain box. Raise or connect things with it.' },
  hull: { name: 'Frame', s: [12, 16, 4], min: [6, 8, 4], max: [20, 26, 9], m: 'alu', note: 'Pull its sides to change the size of the robot. Wheels follow.', shape: (a, b, c, A, B, C) => (c === 0 || c === C - 1 ? 2 : a === 0 || b === 0 || a === A - 1 || b === B - 1 ? 1 : 0) },
  custom: { name: 'Custom part', s: [1, 1, 1], m: null, note: 'Made cell by cell.' },
};
export const isDev = (o) => !!DEVICES[o.type];
export const nameOf = (o) => (isDev(o) ? DEVICES[o.type].name : o.name || PARTS[o.type].name);
export const find = (r, id) => r.parts.find((p) => p.id === id) || r.devs.find((d) => d.id === id) || null;
export const objects = (r) => [...r.parts, ...r.devs];

// ---------- geometry ----------
const axisIndex = (v) => (v[0] ? 0 : v[1] ? 1 : 2);
const dirOf = (v) => axisIndex(v) * 2 + (v[0] + v[1] + v[2] < 0 ? 1 : 0);
export function worldSize(p) {
  if (isDev(p)) return devSize(p);
  const { u, v, n } = basis(p), s = [0, 0, 0];
  s[axisIndex(u)] = p.s[0]; s[axisIndex(v)] = p.s[1]; s[axisIndex(n)] = p.s[2];
  return s;
}
// which local size belongs to a world axis
export function localAxis(p, axis) { const { u, v } = basis(p); return axisIndex(u) === axis ? 0 : axisIndex(v) === axis ? 1 : 2; }
function mapper(p) {
  const { u, v, n } = basis(p), ax = [u, v, n].map((e) => [axisIndex(e), e[0] + e[1] + e[2] > 0]), min = [p.x, p.y, p.z];
  return {
    out(a, b, c) { const q = [p.flip ? p.s[0] - 1 - a : a, b, c], w = [0, 0, 0]; for (let i = 0; i < 3; i++) w[ax[i][0]] = min[ax[i][0]] + (ax[i][1] ? q[i] : p.s[i] - 1 - q[i]); return w; },
    in(w) { const q = ax.map(([k, pos], i) => { const o = w[k] - min[k]; return pos ? o : p.s[i] - 1 - o; }); if (p.flip) q[0] = p.s[0] - 1 - q[0]; return q; },
  };
}
export function partCells(p) { // [x, y, z, material, paint]
  const m = mapper(p), out = [], [A, B, C] = p.s;
  if (p.type === 'custom') { for (const [k, mat, paint] of p.cells) out.push([...m.out(...unkey(k)), mat, paint]); return out; }
  const f = PARTS[p.type].shape;
  for (let c = 0; c < C; c++) for (let b = 0; b < B; b++) for (let a = 0; a < A; a++) { const v = f(a, b, c, A, B, C); if (v) out.push([...m.out(a, b, c), v === 2 ? 'plastic' : p.m, v === 2 ? 0 : p.p || 0]); }
  return out;
}
export function bake(r) {
  const taken = new Set(), cells = new Map();
  for (const d of r.devs) for (const c of devCells(d)) taken.add(key(...c));
  for (const p of r.parts) for (const [x, y, z, m, paint] of partCells(p)) { const k = key(x, y, z); if (!taken.has(k) && !cells.has(k)) cells.set(k, { m, g: p.g, p: paint, o: p.id }); }
  r.cells = cells;
  return r;
}
// turns any part into a custom one holding exactly these world cells (key -> {m, p})
export function setCells(p, cells) {
  const pts = [...cells.keys()].map(unkey), lo = [0, 1, 2].map((i) => Math.min(...pts.map((q) => q[i]))), hi = [0, 1, 2].map((i) => Math.max(...pts.map((q) => q[i])));
  const s = [0, 1, 2]; for (let a = 0; a < 3; a++) s[localAxis(p, a)] = hi[a] - lo[a] + 1;
  const q = { ...p, name: p.type === 'custom' ? p.name : PARTS[p.type].name, type: 'custom', x: lo[0], y: lo[1], z: lo[2], s }, m = mapper(q);
  q.cells = [...cells].map(([k, c]) => [key(...m.in(unkey(k))), c.m, c.p || 0]);
  return q;
}

// ---------- symmetry ----------
// A symmetry is a map on vectors around a centre. Copies are found by where they are, so nothing has to stay linked.
function image(r, o, T) {
  const s = worldSize(o), a = [o.x, o.y, o.z], c = T.at, turn = (p) => T.vec(p.map((v, i) => v - c[i])).map((v, i) => v + c[i]);
  const p = turn(a), q = turn(a.map((v, i) => v + s[i])), g = T.group(o.g);
  if (g === null) return null;
  const out = { ...o, x: Math.min(p[0], q[0]), y: Math.min(p[1], q[1]), z: Math.min(p[2], q[2]), dir: T.dir(o.dir), g };
  out.fwd = T.dir(o.fwd ?? defaultFwd(o.dir));
  if (T.mirror) { if (o.type === 'motor') out.rev = !o.rev; if (!isDev(o)) out.flip = !o.flip; }
  return out;
}
const mirrorT = (r) => ({ mirror: true, at: [GRID.x / 2, 0, 0], vec: (v) => [-v[0], v[1], v[2]], dir: mirrorDir, group: (g) => mirrorGroup(r, g) });
function turnT(d, half) {
  const s = devSize(d), n = DIRS[d.dir], once = (v) => { const k = n[0] * v[0] + n[1] * v[1] + n[2] * v[2]; return [n[1] * v[2] - n[2] * v[1] + n[0] * k, n[2] * v[0] - n[0] * v[2] + n[1] * k, n[0] * v[1] - n[1] * v[0] + n[2] * k]; };
  const vec = half ? (v) => once(once(v)) : once;
  return { at: [d.x + s[0] / 2, d.y + s[1] / 2, d.z + s[2] / 2], vec, dir: (q) => dirOf(vec(DIRS[q])), group: (g) => g };
}
const box = (o) => [o.x, o.y, o.z, ...worldSize(o)].join();
const selfMirrored = (d) => box(mirrorDev(d)) === box(d) && mirrorDir(d.dir) === d.dir;
function symmetries(r, o) {
  const root = o.g ? r.devs.find((d) => d.id === o.g) : null, out = [];
  if (root?.type === 'motor') { const p = o.on && find(r, o.on.id); out.push(turnT(root, !(p?.type === 'disc' && o.dir >> 1 !== root.dir >> 1))); }
  if (!root || root.type === 'hinge' || !selfMirrored(root)) out.push(mirrorT(r));
  return out;
}
const twinOf = (r, o, img) => objects(r).find((q) => q.type === o.type && q.g === img.g && q.dir === img.dir && box(q) === box(img));
// the object and its existing copies, each with the matching direction
export function orbit(r, o, sym = true, dir = 0) {
  const seen = new Set(), out = [], st = [[o, dir]];
  while (st.length) {
    const [q, d] = st.pop(), id = q.id + ':' + d; if (seen.has(id)) continue;
    seen.add(id); out.push([q, d]);
    if (sym) for (const T of symmetries(r, q)) { const img = image(r, q, T), t = img && twinOf(r, q, img); if (t) st.push([t, T.dir(d)]); }
  }
  return out;
}
// where copies of a not yet placed object would go
export function copies(r, o, sym = true) {
  const out = [o]; if (!sym) return out;
  for (let i = 0; i < out.length && out.length < 8; i++) for (const T of symmetries(r, out[i])) {
    const img = image(r, out[i], T); if (!img || out.some((q) => box(q) === box(img))) continue;
    if (img.on) { const p = find(r, img.on.id), pi = p && image(r, p, T), t = pi && twinOf(r, p, pi); img.on = { id: t ? t.id : p?.id, dir: T.dir(img.on.dir) }; }
    out.push(img);
  }
  return out;
}

// ---------- rules ----------
export function valid(r) {
  const at = new Map();
  for (const d of r.devs) for (const c of devCells(d)) { const k = key(...c); if (!inGrid(...c) || at.has(k)) return false; at.set(k, d); }
  const groups = new Map();
  for (const p of r.parts) {
    const s = worldSize(p), min = [p.x, p.y, p.z];
    if (min.some((v, i) => v < 0 || v + s[i] > [GRID.x, GRID.y, GRID.z][i])) return false;
    if (p.type === 'hull') { // the core sits flush in the lid and must stay inside the walls
      const c = r.devs[0]; if (c.x <= p.x || c.z <= p.z || c.x + 4 >= p.x + s[0] || c.z + 4 >= p.z + s[2] || c.y <= p.y || c.y + 3 > p.y + s[1]) return false;
    }
    for (const [x, y, z] of partCells(p)) {
      const k = key(x, y, z), d = at.get(k), g = groups.get(k);
      if (d && !(p.type === 'hull' && d.type === 'core')) return false;
      if (g !== undefined && g !== p.g) return false;
      groups.set(k, p.g);
    }
  }
  return true;
}
const looseCount = (r) => { const seen = reachable(r); let n = 0; for (const c of r.cells.values()) if (!seen.has(c)) n++; for (const d of r.devs) if (!seen.has(d)) n += 50; return n; };
export const clone = (r) => ({ ...r, parts: r.parts.map((p) => ({ ...p })), devs: r.devs.map((d) => ({ ...d })) });
// runs a change on a copy and keeps it only when the result is a sound robot
export function attempt(r, fn, { loose = false } = {}) {
  const n = clone(r); if (fn(n) === false) return false;
  bake(n);
  if (!valid(n) || (!loose && looseCount(n) > looseCount(r))) return false;
  Object.assign(r, { parts: n.parts, devs: n.devs, cells: n.cells, next: n.next });
  return true;
}
// everything mounted on an object, directly or further along
export function riders(r, id) {
  const s = new Set([id]);
  for (let grew = true; grew;) { grew = false; for (const o of objects(r)) if (!s.has(o.id) && ((o.on && s.has(o.on.id)) || (o.g && s.has(o.g)))) { s.add(o.id); grew = true; } }
  return s;
}
const shift = (r, ids, dir, n = 1) => { for (const o of objects(r)) if (ids.has(o.id)) { o.x += DIRS[dir][0] * n; o.y += DIRS[dir][1] * n; o.z += DIRS[dir][2] * n; } };

// ---------- editing ----------
export function add(r, o, sym = true) {
  const list = copies(r, o, sym);
  const root = o.g && list.length > 2 ? r.devs.find((d) => d.id === o.g) : null, half = root?.type === 'motor' ? image(r, o, turnT(root, true)) : null;
  for (const set of [list, half && [o, half], list.length > 1 && [o]]) { // all copies if they fit, then fewer
    if (!set) continue;
    const ids = [], ok = attempt(r, (n) => { for (const q of set) { const w = { ...q, id: n.next++ }; ids.push(w.id); (isDev(w) ? n.devs : n.parts).push(w); } });
    if (ok) return ids[0];
  }
  return null;
}
// pulls one face out (+1) or in (-1); copies follow, and whatever sits on that face moves with it
export function stretch(r, id, dir, by, sym = true) {
  let done = 0;
  for (let i = 0; i < Math.abs(by); i++) {
    const step = Math.sign(by);
    const ok = attempt(r, (n) => {
      const o = find(n, id); if (!o || isDev(o) || o.type === 'custom') return false;
      const pairs = new Map(); // object + face, no duplicates
      for (const [q, d] of orbit(n, o, sym, dir)) {
        const faces = PARTS[q.type].round && localAxis(q, d >> 1) < 2 ? [0, 1, 2, 3, 4, 5].filter((e) => e >> 1 !== q.dir >> 1) : [d];
        for (const f of faces) pairs.set(q.id + ':' + f, [q, f]);
      }
      const moves = [];
      for (const [q, f] of pairs.values()) { // decide what rides along before anything changes
        const a = f >> 1, s = worldSize(q), lo = [q.x, q.y, q.z][a], ids = new Set();
        for (const c of objects(n)) if (c.on?.id === q.id) {
          const cs = worldSize(c)[a], at = ([c.x, c.y, c.z][a] + cs / 2 - lo) / s[a], near = f & 1 ? 1 - at : at;
          if (c.on.dir === f || (c.on.dir !== opp(f) && near > 0.62)) for (const k of riders(n, c.id)) ids.add(k);
        }
        moves.push([ids, f]);
      }
      for (const [q, f] of pairs.values()) {
        const a = f >> 1, l = localAxis(q, a), K = PARTS[q.type]; q.s = [...q.s]; q.s[l] += step;
        if (f & 1) { if (a === 0) q.x -= step; else if (a === 1) q.y -= step; else q.z -= step; }
        if (q.s[l] < (K.min?.[l] ?? 1) || q.s[l] > (K.max?.[l] ?? 28)) return false;
      }
      for (const [ids, f] of moves) shift(n, ids, f, step);
      return true;
    });
    if (!ok) break;
    done += step;
  }
  return done;
}
export function move(r, id, dir, sym = true) {
  return attempt(r, (n) => {
    const o = find(n, id), way = new Map(); if (!o || o.type === 'hull') return false;
    for (const [q, d] of orbit(n, o, sym, dir)) { if (way.has(q.id) && way.get(q.id) !== d) return false; way.set(q.id, d); } // a centred part cannot go two ways at once
    for (const [k, d] of way) shift(n, riders(n, k), d);
    return true;
  });
}
export function remove(r, id, sym = true) {
  const o = find(r, id); if (!o || o.type === 'core' || o.type === 'hull') return false;
  return attempt(r, (n) => {
    const gone = new Set(); for (const [q] of orbit(n, find(n, id), sym)) for (const k of riders(n, q.id)) gone.add(k);
    n.parts = n.parts.filter((p) => !gone.has(p.id)); n.devs = n.devs.filter((d) => !gone.has(d.id));
  }, { loose: true });
}
export function setProps(r, id, props, sym = true) {
  return attempt(r, (n) => { for (const [q] of orbit(n, find(n, id), sym)) { Object.assign(q, props); if (q.type === 'custom') q.cells = q.cells.map(([k, m, p]) => [k, props.m ?? m, props.p ?? p]); } }, { loose: true });
}
// Customise mode: change single cells of one part. edits: Map cell key -> {m, p}, or null to cut the cell away. Copies change the same way.
export function editCells(r, id, edits, sym = true) {
  return attempt(r, (n) => {
    const per = new Map(), seen = new Set(), st = [...edits].map(([k, c]) => [find(n, id), k, c]);
    while (st.length) {
      const [q, k, c] = st.pop(), tag = q.id + ':' + k; if (seen.has(tag)) continue;
      seen.add(tag); if (!per.has(q)) per.set(q, new Map()); per.get(q).set(k, c);
      if (sym) for (const T of symmetries(n, q)) { const img = image(n, q, T), t = img && twinOf(n, q, img); if (t) { const w = T.vec(unkey(k).map((v, i) => v + 0.5 - T.at[i])).map((v, i) => Math.floor(v + T.at[i])); if (inGrid(...w)) st.push([t, key(...w), c]); } }
    }
    const taken = occupancy(r);
    for (const [q, list] of per) {
      const cells = new Map(); for (const [k, c] of r.cells) if (c.o === q.id) cells.set(k, { m: c.m, p: c.p });
      for (const [k, c] of list) if (!c) cells.delete(k); else if (cells.has(k) || !taken.has(k)) cells.set(k, { ...c });
      if (!cells.size) return false;
      n.parts[n.parts.indexOf(q)] = setCells(q, cells);
    }
    return true;
  }, { loose: true });
}
// quarter turn on its mount
export function turn(r, id, sym = true) {
  const o = find(r, id); if (!o || o.type === 'hull' || o.type === 'core' || isWheel(o)) return false;
  return attempt(r, (n) => { for (const [q] of orbit(n, find(n, id), sym)) {
    const s = worldSize(q), n3 = DIRS[q.dir], f = DIRS[q.fwd ?? defaultFwd(q.dir)];
    q.fwd = dirOf([n3[1] * f[2] - n3[2] * f[1], n3[2] * f[0] - n3[0] * f[2], n3[0] * f[1] - n3[1] * f[0]]);
    const t = worldSize(q); q.x += Math.floor((s[0] - t[0]) / 2); q.y += Math.floor((s[1] - t[1]) / 2); q.z += Math.floor((s[2] - t[2]) / 2);
  } });
}
export function swapWheel(r, id, type, sym = true) {
  return attempt(r, (n) => { for (const [q] of orbit(n, find(n, id), sym)) {
    const a = devSize(q), low = q.g === 0 && q.y === 0; q.type = type; const b = devSize(q);
    q.x += q.dir === 1 ? a[0] - b[0] : q.dir === 0 ? 0 : Math.round((a[0] - b[0]) / 2); q.z += q.dir === 5 ? a[2] - b[2] : q.dir === 4 ? 0 : Math.round((a[2] - b[2]) / 2); q.y = low ? 0 : Math.max(0, q.y + Math.round((a[1] - b[1]) / 2));
  } });
}

// ---------- placing ----------
// hit: c = cell, dir = face, u = what is there, pt = exact point. Returns { o, ok, list }.
export function plan(r, hit, kind, { sym = true, fwd = null, lib = null } = {}) {
  const D = DEVICES[kind], K = PARTS[kind], target = hit.u.type ? hit.u : find(r, hit.u.o), g = hit.g, a = hit.dir >> 1;
  const o = { type: kind, x: 0, y: 0, z: 0, dir: hit.dir, g, on: { id: target?.id, dir: hit.dir } };
  o.fwd = fwd !== null && fwd >> 1 !== a ? fwd : defaultFwd(hit.dir);
  if (kind === 'hinge') o.angle = 100;
  if (!D) Object.assign(o, lib ? { s: [...lib.s], cells: lib.cells, name: lib.name, m: null, p: 0 } : { s: [...K.s], m: K.m, p: 0 });
  const put = () => {
    const s = worldSize(o), ts = target ? worldSize(target) : [1, 1, 1], tp = target ? [target.x, target.y, target.z] : hit.c, c = hit.pt.map((v, i) => Math.round(v - s[i] / 2));
    c[a] = hit.dir & 1 ? hit.c[a] - s[a] : hit.c[a] + 1;
    for (let i = 0; i < 3; i++) if (i !== a) {
      const centre = tp[i] + (ts[i] - s[i]) / 2;
      if (target && (isMover(target) || Math.abs(c[i] - centre) <= 1.5)) c[i] = Math.floor(centre);
      c[i] = Math.max(0, Math.min([GRID.x, GRID.y, GRID.z][i] - s[i], c[i]));
    }
    if (sym && g === 0 && a !== 0 && Math.abs(c[0] * 2 + s[0] - GRID.x) < s[0] * 1.5) c[0] = Math.floor((GRID.x - s[0]) / 2);
    if (D?.wheel && g === 0 && a === 0) c[1] = 0; // drive wheels go straight to the floor
    [o.x, o.y, o.z] = c;
  };
  const test = () => { put(); if (g === null) return false; const t = clone(r); return add(t, { ...o }, sym) !== null; };
  let ok = test();
  // too big for the spot: shrink the longer side until it fits
  if (!ok && K && !lib && g !== null) { const s0 = [...o.s]; for (let i = 0; i < 14 && !ok; i++) { const l = o.s[0] >= o.s[1] ? 0 : 1, min = K.min?.[l] ?? 2; if (o.s[l] - 2 < min) break; o.s[l] -= 2; if (K.round) o.s[1 - l] = o.s[l]; ok = test(); } if (!ok) { o.s = s0; put(); } }
  return { o, ok, list: g === null ? [o] : copies(r, o, sym) };
}

// ---------- save, load, start ----------
export function serialize(r) { return { v: 3, id: r.id, name: r.name, next: r.next, parts: r.parts.map((p) => ({ ...p })), devs: r.devs.map((d) => ({ ...d })) }; }
export function deserialize(o) {
  if (!o || !Array.isArray(o.devs) || !o.devs.some((d) => d.type === 'core') || o.devs.some((d) => !DEVICES[d.type])) return null;
  const r = { id: o.id, name: String(o.name), next: o.next, devs: o.devs.map((d) => ({ ...d })), parts: [] };
  r.devs.sort((a, b) => (b.type === 'core') - (a.type === 'core'));
  if (o.v === 3 && Array.isArray(o.parts)) r.parts = o.parts.filter((p) => PARTS[p.type]).map((p) => ({ ...p }));
  else if (o.v === 2 && Array.isArray(o.cells)) { // robots drawn cell by cell: one custom part per rigid group
    const by = new Map(); for (const [k, m, g, p] of o.cells) { if (!by.has(g)) by.set(g, new Map()); by.get(g).set(k, { m: MAT_KEYS[m] || 'alu', p }); }
    for (const [g, cells] of by) r.parts.push(setCells({ id: r.next++, type: 'custom', name: g ? 'Weapon' : 'Body', dir: 2, fwd: 4, g, on: g ? { id: g, dir: 2 } : null, m: null, p: 0 }, cells));
  } else return null;
  return bake(r);
}
export const FRAMES = {
  low: { name: 'Low and wide', note: 'Hard to tip over', s: [14, 14, 4], y: 1, wheel: 'wheelM' },
  compact: { name: 'Compact', note: 'Light, leaves room for weapons', s: [10, 12, 4], y: 1, wheel: 'wheelS', wy: 0 },
  long: { name: 'Long', note: 'Steady base for hammers', s: [12, 20, 5], y: 1, wheel: 'wheelM' },
};
export function frameRobot(kind, name = 'New robot', o = {}) {
  const F = { ...FRAMES[kind], ...o }, [w, d, h] = F.s, x = (GRID.x - w) / 2, z = F.z ?? Math.floor((GRID.z - d) / 2) - 2;
  const r = { id: newId(), name, next: 3, devs: [], parts: [] };
  r.devs.push({ id: 1, type: 'core', x: 12, y: F.y + h - 3, z: F.core ?? z + Math.floor((d - 4) / 2), dir: 2, g: 0, on: { id: 2, dir: 2 } });
  r.parts.push({ id: 2, type: 'hull', x, y: F.y, z, s: [w, d, h], dir: 2, fwd: 4, g: 0, m: 'alu', p: F.p ?? 0 });
  bake(r);
  const W = DEVICES[F.wheel].size;
  for (const wz of [z, z + d - W + (F.nose || 0)]) add(r, { type: F.wheel, x: GRID.x - x, y: 0, z: wz, dir: 0, g: 0, on: { id: 2, dir: 0 } });
  return r;
}
const at = (r, id, dir) => { const o = find(r, id), s = worldSize(o), a = dir >> 1, c = [o.x + s[0] / 2, o.y + s[1] / 2, o.z + s[2] / 2]; return { o, s, a, c }; };
// mounts a part or device centred on a face of another; off moves it along the face
export function mount(r, type, on, dir, { off = [0, 0, 0], s, g, ...props } = {}) {
  const t = at(r, on, dir), K = PARTS[type], o = { type, x: 0, y: 0, z: 0, dir, fwd: defaultFwd(dir), g: g ?? (isMover(t.o) && dir === t.o.dir ? on : t.o.g), on: { id: on, dir }, ...(K ? { s: s || [...K.s], m: K.m, p: 0 } : {}), ...props };
  const w = worldSize(o), p = t.c.map((v, i) => Math.floor(v - w[i] / 2) + off[i]); p[t.a] = dir & 1 ? [t.o.x, t.o.y, t.o.z][t.a] - w[t.a] : [t.o.x, t.o.y, t.o.z][t.a] + t.s[t.a];
  [o.x, o.y, o.z] = p;
  const id = add(r, o, props.sym ?? true); if (id === null) throw new Error(`${r.name}: no room for ${type}`);
  return id;
}

// ---------- example robots ----------
export function examples() {
  const out = [], start = (kind, name, o) => { const r = frameRobot(kind, name, o); r.id = 'ex-' + name.toLowerCase(); out.push(r); return r; };
  { // bar spinner on top
    const r = start('low', 'Cyclone', { p: 1 }), m = mount(r, 'motor', 2, 2, { off: [0, 0, 4], key: 'Space' }), b = mount(r, 'bar', m, 2, { s: [18, 4, 2] });
    mount(r, 'tip', b, 0, { s: [4, 2, 2], p: 2 }); mount(r, 'bumper', 2, 4, { s: [12, 3, 2] });
  }
  { // vertical disc held by an arm
    const r = start('compact', 'Sawtooth', { p: 3, wheel: 'wheelM', z: 1, s: [12, 16, 4], core: 2, nose: 3 });
    const a = mount(r, 'arm', 2, 4, { off: [4, 3, 0], s: [1, 5, 8], p: 3 }), m = mount(r, 'motor', a, 1, { off: [0, 1, 2], sym: false, rev: true, key: 'Space' }), d = mount(r, 'disc', m, 1, { s: [8, 8, 2] });
    mount(r, 'tip', d, 4, { s: [2, 2, 1], p: 1 });
  }
  { // overhead hammer
    const r = start('long', 'Woodpecker', { p: 2, z: 2, s: [12, 19, 4], core: 5 }), h = mount(r, 'hinge', 2, 2, { off: [0, 0, 6], angle: 95, key: 'KeyF' });
    const a = mount(r, 'arm', h, 2, { s: [2, 4, 5] }), k = mount(r, 'head', a, 2, { s: [6, 4, 2], p: 1 }); mount(r, 'spike', k, 4, { s: [4, 2, 3] }); mount(r, 'plate', 2, 4, { s: [10, 3, 1], m: 'steel' });
  }
  { // long lifting arm
    const r = start('compact', 'Shovel', { p: 4, wheel: 'wheelM', z: 1, s: [10, 18, 4], core: 6 }), h = mount(r, 'hinge', 2, 2, { off: [0, 0, -6], angle: -55, key: 'KeyF' });
    const b = mount(r, 'block', h, 2, { s: [4, 4, 3], p: 1 }), a = mount(r, 'arm', b, 4, { s: [2, 3, 16], p: 1 }), d = mount(r, 'arm', a, 3, { off: [0, 0, 7], s: [4, 3, 8], p: 1 });
    mount(r, 'scoop', d, 4, { off: [0, -3, 0], s: [8, 3, 5] });
  }
  return out;
}
export function dummyRobot() {
  const r = frameRobot('long', 'Crash dummy', { s: [12, 16, 6], y: 2, z: 6 });
  mount(r, 'plate', 2, 4, { s: [10, 3, 1], m: 'steel' }); mount(r, 'bumper', 2, 5, { s: [10, 3, 1] }); mount(r, 'block', 2, 2, { s: [6, 6, 3], m: 'plastic', p: 1 });
  return r;
}
