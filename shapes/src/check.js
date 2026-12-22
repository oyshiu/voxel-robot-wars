// Looks a robot over: how far each hinge can swing, whether a spinner is blocked, and what to warn about.
import RAPIER from '@dimforge/rapier3d-compat';
import { resolve, solidsOf, massOf, weightOf, hub, TYPES, LIMIT } from './parts.js';
import { apply, turnVec, transform, pointsOf, centre, mirrored } from './geom.js';

const Z = { x: 0, y: 0, z: 0 }, NO = { x: 0, y: 0, z: 0, w: 1 }, D = Math.PI / 180;
const add = (a, b) => a.map((v, i) => v + b[i]), sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const spinV = (k, a, v) => { const c = Math.cos(a), s = Math.sin(a), d = dot(k, v) * (1 - c); return [v[0] * c + (k[1] * v[2] - k[2] * v[1]) * s + k[0] * d, v[1] * c + (k[2] * v[0] - k[0] * v[2]) * s + k[1] * d, v[2] * c + (k[0] * v[1] - k[1] * v[0]) * s + k[2] * d]; };
export function inspect(r) {
  const list = resolve(r), movers = {}, notes = [], solids = [];
  for (const I of list) {
    if (I.item.type === 'wheel') { const c = hub(I); solids.push({ I, own: I.group?.key, wheel: true, c, r: Math.hypot(I.item.p.r, I.item.p.w / 2), shape: () => new RAPIER.Cylinder(I.item.p.w / 2, I.item.p.r), pts: [] }); continue; }
    const S = solidsOf(I.item, I.T0), put = (s, own) => { const pts = pointsOf(transform(s.poly, I.T0)), c = centre([pts]); solids.push({ I, own, pts, c, r: Math.max(...pts.map((p) => Math.hypot(...sub(p, c)))), shape: () => RAPIER.ColliderDesc.convexHull(new Float32Array(pts.map((p) => add(c, sub(p, c).map((v) => v * 0.97))).flat()))?.shape }); };
    S.fixed.forEach((s) => put(s, I.group?.key)); S.plate.forEach((s) => put(s, I.key));
  }
  const byKey = new Map(list.map((I) => [I.key, I])), inside = (key, g) => { for (let k = g; k; k = byKey.get(k).group?.key) if (k === key) return true; return false; };
  const sideways = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
  const meet = (a, b, k, p, ang) => { // does a, swung by ang around the pivot, touch b?
    const c = add(p, spinV(k, ang, sub(a.c, p))); if (Math.hypot(...sub(c, b.c)) > a.r + b.r) return false;
    a.s ||= a.shape(); b.s ||= b.shape(); if (!a.s || !b.s) return false; const q = { x: k[0] * Math.sin(ang / 2), y: k[1] * Math.sin(ang / 2), z: k[2] * Math.sin(ang / 2), w: Math.cos(ang / 2) }, at = sub(p, spinV(k, ang, p)), V = (v) => ({ x: v[0], y: v[1], z: v[2] });
    return a.s.intersectsShape(a.wheel ? V(c) : V(at), a.wheel ? sideways : q, b.s, b.wheel ? V(b.c) : Z, b.wheel ? sideways : NO);
  };
  for (const I of list) {
    const t = TYPES[I.item.type]; if (!t.axis) continue;
    const p = apply(I.T0, t.pivot(I.item.p)), k = turnVec(I.T0, t.axis).map((v) => (mirrored(I.T0) ? -v : v)), mine = solids.filter((s) => inside(I.key, s.own)), rest = solids.filter((s) => !inside(I.key, s.own) && s.I !== I), load = list.some((q) => q.on === I.key), out = movers[I.key] = { load, reach: 0, jammed: false };
    if (!load) { if (!I.twin && !I.key.includes('.')) notes.push(`Nothing sits on the ${t.name.toLowerCase()} yet.`); continue; }
    if (I.item.type === 'motor') {
      out.jammed = mine.some((a) => rest.some((b) => { for (let n = 0; n < 36; n++) if (meet(a, b, k, p, n * 10 * D)) return true; return false; }));
      if (out.jammed) notes.push('A spinning part hits your own robot, so its motor is stuck. Move it or make it smaller.');
      const slope = Math.sqrt(Math.max(0, 1 - k[1] * k[1])); // lowest point each corner passes while it turns
      if (mine.some((s) => s.pts.some((q) => { const e = sub(q, p), h = dot(e, k); return p[1] + k[1] * h - slope * Math.sqrt(Math.max(0, dot(e, e) - h * h)) < 0.004; }))) notes.push('A spinning part reaches the floor. Raise its motor or make it smaller.');
    } else {
      const max = I.item.max * D, pairs = []; for (const a of mine) for (const b of rest) if (!meet(a, b, k, p, 0) && !meet(a, b, k, p, 3 * D)) pairs.push([a, b]);
      let ang = 0; for (let n = 1; ang < max; n++) { const next = Math.min(max, n * 6 * D); if (pairs.some(([a, b]) => meet(a, b, k, p, next))) break; ang = next; }
      out.reach = ang; if (ang < max - 0.02) notes.push(`A hinge stops at ${Math.round(ang / D)}° because it meets your own robot.`);
    }
  }
  const wheels = list.filter((i) => i.item.type === 'wheel'), mass = massOf(r, list);
  if (mass > LIMIT) notes.unshift(`${(mass - LIMIT).toFixed(0)} kg over the limit. Shrink a part or use a lighter material.`);
  if (wheels.length < 2) notes.unshift('It needs wheels on both sides to drive.');
  else {
    const low = solids.filter((s) => s.pts.some((q) => q[1] < -0.004)); if (low.length && !notes.some((n) => n.includes('reaches the floor'))) notes.push(`The ${TYPES[low[0].I.item.type].name.toLowerCase()} digs into the floor. Raise it or use bigger wheels.`);
    let m = 0, z = 0, x = 0; for (const I of list) { const w = weightOf(I.item, I.T0), own = solids.filter((s) => s.I === I), c = own.length ? own.reduce((a, s) => add(a, s.c.map((v) => v / own.length)), [0, 0, 0]) : I.T0.t; m += w; z += w * c[2]; x += w * c[0]; } z /= m; x /= m;
    const zs = wheels.map((i) => hub(i)[2]), front = Math.max(...zs), back = Math.min(...zs); if (front - back < 0.1) notes.push('Add a second pair of wheels, or it will rock.'); else if (z > front - 0.02) notes.push('Nose heavy: it will tip forward. Move the front wheels ahead or add weight at the back.'); else if (z < back + 0.02) notes.push('Tail heavy: it will tip back. Move the rear wheels back or add weight in front.');
    return { list, movers, notes: [...new Set(notes)], mass, balance: [x, z] };
  }
  return { list, movers, notes: [...new Set(notes)], mass, balance: null };
}
