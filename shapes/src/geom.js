// Convex solids as lists of flat faces: build, tilt, bevel, cut into chunks. No drawing and no physics in here.
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const mean = (pts) => pts.reduce((s, p) => s.map((v, i) => v + p[i] / pts.length), [0, 0, 0]);
export const normalOf = (f) => { let n = [0, 0, 0]; for (let i = 1; i < f.length - 1; i++) { const c = cross(sub(f[i], f[0]), sub(f[i + 1], f[0])); n = n.map((v, k) => v + c[k]); } return unit(n); };
const uniq = (pts) => { const out = []; for (const p of pts) if (!out.some((q) => Math.hypot(...sub(p, q)) < 1e-5)) out.push(p); return out; };
export const pointsOf = (poly) => uniq(poly.flat());

// every face turned so it looks outwards
export const outward = (poly) => { const c = mean(pointsOf(poly)); return poly.map((f) => (dot(normalOf(f), sub(mean(f), c)) < 0 ? [...f].reverse() : f)); };

// a side view (list of [z, y]) pulled out from x0 to x1; taper pulls both ends in towards the front and top
export function prism(side, x0, x1, inset = () => 0) {
  const a = side.map(([z, y]) => [x0 + inset(z, y), y, z]), b = side.map(([z, y]) => [x1 - inset(z, y), y, z]);
  return outward([a, b, ...side.map((_, i) => { const j = (i + 1) % side.length; return [a[i], a[j], b[j], b[i]]; })]);
}
export const box = (w, h, d) => prism([[-d / 2, -h / 2], [d / 2, -h / 2], [d / 2, h / 2], [-d / 2, h / 2]], -w / 2, w / 2);
export function cone(r0, r1, h, n = 10) { // stands up along y, centred
  const ring = (r, y) => Array.from({ length: n }, (_, i) => { const a = ((i + 0.5) / n) * Math.PI * 2; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
  const a = ring(r0, -h / 2), b = ring(r1, h / 2);
  return outward([a, b, ...a.map((_, i) => { const j = (i + 1) % n; return [a[i], a[j], b[j], b[i]]; })]);
}
// tilt around x, then y, then z (degrees), then shift
export function place(poly, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0 } = {}) {
  const r = Math.PI / 180, turn = (p, a, i, j) => { const c = Math.cos(a), s = Math.sin(a), q = [...p]; q[i] = p[i] * c - p[j] * s; q[j] = p[i] * s + p[j] * c; return q; };
  return poly.map((f) => f.map((p) => { let q = turn(p, rx * r, 1, 2); q = turn(q, ry * r, 2, 0); q = turn(q, rz * r, 0, 1); return [q[0] + x, q[1] + y, q[2] + z]; }));
}
export const flipX = (poly) => outward(poly.map((f) => f.map(([x, y, z]) => [-x, y, z])));

// keeps the half where n·p <= d and closes the cut
export function clip(poly, n, d) {
  const out = [], cap = [], E = 1e-7;
  for (const f of poly) {
    const g = [];
    f.forEach((p, i) => {
      const q = f[(i + 1) % f.length], a = dot(n, p) - d, b = dot(n, q) - d;
      if (a <= E) g.push(p);
      if (Math.abs(a) <= E) cap.push(p);
      if ((a > E && b < -E) || (a < -E && b > E)) { const t = a / (a - b), c = p.map((v, k) => v + (q[k] - v) * t); g.push(c); cap.push(c); }
    });
    const u = uniq(g); if (u.length > 2) out.push(u);
  }
  const c = uniq(cap);
  if (c.length > 2 && !out.some((f) => dot(normalOf(f), n) > 0.99999 && Math.abs(dot(n, f[0]) - d) < 1e-5)) {
    const m = mean(c), u = unit(sub(c[0], m)), v = cross(n, u);
    out.push(c.sort((p, q) => Math.atan2(dot(sub(p, m), v), dot(sub(p, m), u)) - Math.atan2(dot(sub(q, m), v), dot(sub(q, m), u))));
  }
  return out.length > 3 ? out : null;
}
// small flat along every edge so it catches the light; sharp tips stay sharp
export function bevel(poly, size) {
  const N = poly.map(normalOf), cuts = [], same = (p, q) => Math.hypot(...sub(p, q)) < 1e-5; let out = poly;
  for (let i = 0; i < poly.length; i++) for (let j = i + 1; j < poly.length; j++) {
    const k = dot(N[i], N[j]); if (k > 0.94 || k < -0.35) continue;
    const e = poly[i].find((p) => poly[j].some((q) => same(p, q))); if (!e || poly[i].filter((p) => poly[j].some((q) => same(p, q))).length < 2) continue;
    const n = unit(N[i].map((v, a) => v + N[j][a])); cuts.push([n, dot(n, e) - size]);
  }
  for (const [n, d] of cuts) out = clip(out, n, d) || out;
  return out;
}
export function volume(poly) { const o = poly[0][0]; let v = 0; for (const f of poly) for (let i = 1; i < f.length - 1; i++) v += dot(sub(f[0], o), cross(sub(f[i], o), sub(f[i + 1], o))) / 6; return Math.abs(v); }
export const centre = (poly) => mean(pointsOf(poly));
export const contains = (poly, p, slack = 0) => poly.every((f) => dot(normalOf(f), sub(p, f[0])) <= slack);

export function random(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// cuts a solid into about n uneven chunks that fit together exactly
export function shatter(poly, n, seed = 1) {
  if (n < 2) return [poly];
  const r = random(seed), pts = pointsOf(poly), lo = [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i]))), hi = [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i]))), seeds = [];
  for (let k = 0; seeds.length < n && k < 4000; k++) { // spread out: take the best of a few tries
    let best = null, far = -1;
    for (let t = 0; t < 40; t++) { const p = lo.map((v, i) => v + (hi[i] - v) * r()); if (!contains(poly, p)) continue; const d = seeds.length ? Math.min(...seeds.map((q) => Math.hypot(...sub(p, q)))) : 1; if (d > far) { far = d; best = p; } }
    if (best) seeds.push(best);
  }
  return seeds.map((a) => seeds.reduce((c, b) => { if (!c || a === b) return c; const nrm = unit(sub(b, a)); return clip(c, nrm, dot(nrm, a.map((v, i) => (v + b[i]) / 2))); }, poly)).filter((c) => c && volume(c) > 1e-6);
}

// ---------- positions: three axes and an origin; may include a mirror ----------
export const move = (t) => ({ x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], t });
export const MIRROR = { x: [-1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], t: [0, 0, 0] };
export const turnX = (a) => { const c = Math.cos(a), s = Math.sin(a); return { x: [1, 0, 0], y: [0, c, s], z: [0, -s, c], t: [0, 0, 0] }; };
export const turnY = (a) => { const c = Math.cos(a), s = Math.sin(a); return { x: [c, 0, -s], y: [0, 1, 0], z: [s, 0, c], t: [0, 0, 0] }; };
export const turnVec = (T, p) => [0, 1, 2].map((i) => T.x[i] * p[0] + T.y[i] * p[1] + T.z[i] * p[2]);
export const apply = (T, p) => turnVec(T, p).map((v, i) => v + T.t[i]);
export const compose = (A, B) => ({ x: turnVec(A, B.x), y: turnVec(A, B.y), z: turnVec(A, B.z), t: apply(A, B.t) });
export const invert = (T) => { const R = { x: [T.x[0], T.y[0], T.z[0]], y: [T.x[1], T.y[1], T.z[1]], z: [T.x[2], T.y[2], T.z[2]], t: [0, 0, 0] }; return { ...R, t: turnVec(R, T.t).map((v) => -v) }; };
export const mirrored = (T) => dot(cross(T.x, T.y), T.z) < 0;
export const transform = (poly, T) => outward(poly.map((f) => f.map((p) => apply(T, p))));
// a floor plan (list of [x, z]) with a thickness
export function slab(plan, y0, y1) { const a = plan.map(([x, z]) => [x, y0, z]), b = plan.map(([x, z]) => [x, y1, z]); return outward([a, b, ...plan.map((_, i) => { const j = (i + 1) % plan.length; return [a[i], a[j], b[j], b[i]]; })]); }
