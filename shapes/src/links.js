// What holds what: which chunks of a robot touch each other, so that a piece whose connection is shot away falls off.
// Links are worked out once, when a robot enters the arena. After that only chunks disappear, so a walk along the links is enough.
import { clip, normalOf, pointsOf } from './geom.js';

const THIN = 0.004, NEAR = [0.012, 0.03, 0.08], LEAST = 1.5e-4; // metres of play between chunks of one part and between parts; square metres of contact that still hold
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], gap2 = (a, b) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);
const shape = (c) => { if (!c.shape) { const pts = pointsOf(c.poly), ends = (f) => [0, 1, 2].map((i) => f(...pts.map((p) => p[i]))); c.shape = { lo: ends(Math.min), hi: ends(Math.max), planes: c.poly.map((f) => { const n = normalOf(f); return [n, dot(n, f[0])]; }) }; } return c.shape; };
const join = (a, b) => { a.links.add(b); b.links.add(a); };

// about how many square metres of a touch b: the slice of a that lies within `play` of b
function contact(a, b, play) {
  const A = shape(a), B = shape(b); for (let i = 0; i < 3; i++) if (A.lo[i] > B.hi[i] + play || B.lo[i] > A.hi[i] + play) return 0;
  let left = a.poly; for (const [n, d] of B.planes) if (!(left = clip(left, n, d + play))) return 0;
  let v = 0; const o = left[0][0], sub = (p) => p.map((q, i) => q - o[i]); for (const f of left) for (let i = 1; i < f.length - 1; i++) { const [p, q, r] = [sub(f[0]), sub(f[i]), sub(f[i + 1])]; v += (p[0] * (q[1] * r[2] - q[2] * r[1]) + p[1] * (q[2] * r[0] - q[0] * r[2]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6; }
  return Math.abs(v) / play;
}
function touch(as, bs, play) { let any = false; for (const a of as) for (const b of bs) if (a !== b && contact(a, b, play) > LEAST) { join(a, b); any = true; } return any; }
// parts are built touching, but some with a little air in between, so look further until something holds
function hold(as, bs) {
  if (!as.length || !bs.length || NEAR.some((play) => touch(as, bs, play))) return;
  let best = null, far = Infinity; for (const a of as) for (const b of bs) { const d = gap2(a.c, b.c); if (d < far) { far = d; best = [a, b]; } } join(...best);
}
// everything that can be reached from these chunks without leaving `live`
export function reach(from, live) { const seen = new Set(from), todo = [...from]; while (todo.length) for (const c of todo.pop().links) if (live.has(c) && !seen.has(c)) { seen.add(c); todo.push(c); } return seen; }
export function islands(chunks) { const live = new Set(chunks), out = []; for (const c of chunks) if (!out.some((s) => s.has(c))) out.push(reach([c], live)); return out; }
export const pick = (parts, chunks) => parts.map((p) => ({ ...p, state: p.state.filter((c) => chunks.has(c)) })).filter((p) => p.state.length);
export const chunksOf = (parts) => parts.flatMap((p) => p.state);

// parts: all parts of one rigid piece. group: the mover that carries it, 0 for the body
export function link(parts, group) {
  const item = (key) => key.split('/')[0], roots = parts.filter((p) => p.core || p.vital), on = (key) => (key === group ? roots : parts.filter((p) => item(p.key) === key));
  for (const p of parts) for (const c of p.state) c.links = new Set();
  for (const p of parts) {
    p.state.forEach((a, i) => p.state.slice(i + 1).forEach((b) => (p.belt || contact(a, b, THIN) > LEAST) && join(a, b))); // the rollers hold a belt together
    for (let s = islands(p.state); s.length > 1; s = islands(p.state)) hold([...s[0]], p.state.filter((c) => !s[0].has(c)));
  }
  for (const p of parts) if (!p.core && !p.vital) {
    const root = parts.find((q) => q.key === item(p.key)); if (root && root !== p) { hold(p.state, root.state); touch(p.state, chunksOf(on(root.on)), NEAR[0]); continue; } // a tooth on its disc; the second bracket of a hinge also stands on the mount itself
    const base = on(p.on).filter((q) => q !== p); hold(p.state, chunksOf(base.length ? base : roots.filter((q) => q !== p)));
  }
  // the chunk a wheel is mounted on
  return (w) => { const l = [w.x, w.y, w.z], deep = (c) => Math.max(...shape(c).planes.map(([n, d]) => dot(n, l) - d)); return chunksOf(on(w.on)).reduce((a, b) => (a && deep(a) <= deep(b) ? a : b), null); };
}
