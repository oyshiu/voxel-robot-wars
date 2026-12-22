// Looks a robot over: where its moving parts would hit the robot itself, whether a spinner is blocked, and what to warn about.
// Every mover gets: load (something sits on it), reach (how far a hinge swings before it hits the robot), turn (same for a spinner),
// stuck (pairs of parts that already overlap and block a spinner), hits [part, part, from] (pairs that collide for real, once the hinge
// is past `from`) and close (pairs on two different movers that touch at rest and so never collide).
import RAPIER from '@dimforge/rapier3d-compat';
import { resolve, solidsOf, massOf, weightOf, hub, rollers, rolls, moveOf, TYPES, LIMIT } from './parts.js';
import { apply, turnVec, transform, pointsOf, centre, mirrored } from './geom.js';

const Z = { x: 0, y: 0, z: 0 }, NO = { x: 0, y: 0, z: 0, w: 1 }, D = Math.PI / 180;
const add = (a, b) => a.map((v, i) => v + b[i]), sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const spinV = (k, a, v) => { const c = Math.cos(a), s = Math.sin(a), d = dot(k, v) * (1 - c); return [v[0] * c + (k[1] * v[2] - k[2] * v[1]) * s + k[0] * d, v[1] * c + (k[2] * v[0] - k[0] * v[2]) * s + k[1] * d, v[2] * c + (k[0] * v[1] - k[1] * v[0]) * s + k[2] * d]; };
const NEAR = 0.01, named = (s) => TYPES[s.I.item.type].name.toLowerCase();
export function inspect(r) {
  const list = resolve(r), movers = {}, notes = [], solids = [];
  for (const I of list) {
    if (I.item.type === 'wheel') { const c = hub(I); solids.push({ I, own: I.group?.key, key: I.key, wheel: true, w: I.item.p.w, r0: I.item.p.r, c, r: Math.hypot(I.item.p.r, I.item.p.w / 2), shape: () => new RAPIER.Cylinder(I.item.p.w / 2, I.item.p.r), pts: [] }); continue; }
    const S = solidsOf(I.item, I.T0), put = (s, own, key) => { const pts = pointsOf(transform(s.poly, I.T0)), c = centre([pts]); solids.push({ I, own, key, pts, c, r: Math.max(...pts.map((p) => Math.hypot(...sub(p, c)))), shape: (k = 0.97) => RAPIER.ColliderDesc.convexHull(new Float32Array(pts.map((p) => add(c, sub(p, c).map((v) => v * k))).flat()))?.shape }); };
    S.fixed.forEach((s, i) => put(s, I.group?.key, i ? `${I.key}/${i}` : I.key)); S.plate.forEach((s, i) => put(s, I.key, `${I.key}/p${i}`));
  }
  const byKey = new Map(list.map((I) => [I.key, I])), inside = (key, g) => { for (let k = g; k; k = byKey.get(k).group?.key) if (k === key) return true; return false; };
  const sideways = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
  for (const s of solids) { const e = s.wheel && [s.w / 2, s.r0, s.r0]; [s.lo, s.hi] = e ? [sub(s.c, e), add(s.c, e)] : [Math.min, Math.max].map((m) => [0, 1, 2].map((i) => m(...s.pts.map((q) => q[i])))); }
  const apart = (c, r, s) => c.reduce((d, v, i) => d + Math.max(s.lo[i] - v, 0, v - s.hi[i]) ** 2, 0) > r * r; // is a ball clear of the box around a solid?
  const meet = (a, b, k, p, ang, near = 0) => { // does a, swung by ang around the pivot (or slid that far), run into b? near: come within that distance
    const go = (v, by) => (k.slide ? v.map((x, i) => x + k[i] * by) : add(p, spinV(k, by, sub(v, p)))), c = go(a.c, ang); if (apart(c, a.r + near, b) || apart(go(b.c, -ang), b.r + near, a)) return false;
    const [A, B] = [a, b].map((s) => (near ? (s.big ??= s.shape(1)) : (s.s ??= s.shape()))); if (!A || !B) return false; const q = k.slide ? NO : { x: k[0] * Math.sin(ang / 2), y: k[1] * Math.sin(ang / 2), z: k[2] * Math.sin(ang / 2), w: Math.cos(ang / 2) }, at = go([0, 0, 0], ang), V = (v) => ({ x: v[0], y: v[1], z: v[2] });
    const pose = [a.wheel ? V(c) : V(at), a.wheel ? sideways : q, B, b.wheel ? V(b.c) : Z, b.wheel ? sideways : NO]; return near ? !!A.contactShape(...pose, near) : A.intersectsShape(...pose);
  };
  const crosses = (a, b, k, p) => { if (k.slide) return true; const [x, y] = [a, b].map((s) => { const e = sub(s.c, p), h = dot(e, k); return [h, Math.sqrt(Math.max(0, dot(e, e) - h * h))]; }), R = a.r + b.r + NEAR; return Math.abs(x[0] - y[0]) < R && Math.abs(x[1] - y[1]) < R; }; // can a reach b at any angle?
  for (const I of list) {
    const t = TYPES[I.item.type]; if (!t.axis) continue;
    const p = apply(I.T0, t.pivot(I.item.p)), k = turnVec(I.T0, t.axis).map((v) => (mirrored(I.T0) && t.move !== 'slide' ? -v : v)), mine = solids.filter((s) => inside(I.key, s.own)), rest = solids.filter((s) => !inside(I.key, s.own) && s.I !== I), load = list.some((q) => q.on === I.key), out = movers[I.key] = { load, reach: 0, turn: null, stuck: [], hits: [], close: [] };
    if (!load) { if (!I.twin && !I.key.includes('.')) notes.push(`Nothing sits on the ${t.name.toLowerCase()} yet.`); continue; }
    k.slide = t.move === 'slide'; if (t.move === 'motor') {
      const way = I.item.rev ? -1 : 1; let what; for (const a of mine) for (const b of rest) { if (!crosses(a, b, k, p)) continue;
        if (meet(a, b, k, p, 0)) { out.stuck.push([a.key, b.key]); continue; }
        for (let n = 1; n < 90; n++) if (meet(a, b, k, p, way * n * 4 * D)) { out.hits.push([a.key, b.key, -1]); if (out.turn === null || n * 4 * D < out.turn) { out.turn = n * 4 * D; what = b; } break; }
      }
      if (out.stuck.length) notes.push('A spinning part sits inside your own robot, so its motor is stuck. Move it or make it smaller.');
      else if (what) notes.push(`A spinning part will hit your own ${named(what)}. Move it or make it smaller.`);
      const slope = Math.sqrt(Math.max(0, 1 - k[1] * k[1])); // lowest point each corner passes while it turns
      if (mine.some((s) => s.pts.some((q) => { const e = sub(q, p), h = dot(e, k); return p[1] + k[1] * h - slope * Math.sqrt(Math.max(0, dot(e, e) - h * h)) < 0.004; }))) notes.push('A spinning part reaches the floor. Raise its motor or make it smaller.');
    } else {
      const max = k.slide ? t.reach(I.item.p) : I.item.max * D, turn = k.slide ? 0.025 : 3 * D; let what; out.reach = max;
      for (const a of mine) for (const b of rest) { if (!crosses(a, b, k, p)) continue; // parts that touch at rest only collide once the swing has cleared them
        let first = turn; while (first <= max && !meet(a, b, k, p, first)) first += turn; if (first > max) continue;
        let from = -1; if (meet(a, b, k, p, 0, NEAR)) for (from = turn; from <= max && meet(a, b, k, p, from, NEAR);) from += turn;
        for (let ang = Math.max(first, from); ang <= max; ang += turn) if (meet(a, b, k, p, ang)) { out.hits.push([a.key, b.key, from]); if (ang - turn < out.reach) { out.reach = ang - turn; what = b; } break; }
      }
      if (what) notes.push(k.slide ? `The piston hits your own ${named(what)}. Move it or make the piston shorter.` : `A hinge hits your own ${named(what)} at ${Math.round(out.reach / D)}°. Move it or limit the swing.`);
    }
  }
  // parts on two different movers collide too, unless they touch at rest
  const line = (g) => { const l = []; for (let k = g; k; k = byKey.get(k).group?.key) l.push(k); return l; };
  solids.forEach((a, i) => { for (const b of solids.slice(i + 1)) { if (a.own === b.own) continue; const A = line(a.own), B = line(b.own), only = [...A.filter((g) => !B.includes(g)), ...B.filter((g) => !A.includes(g))]; if (only.length > 1 && meet(a, b, [0, 1, 0], a.c, 0, NEAR)) movers[only[0]].close.push([a.key, b.key]); } });
  const wheels = list.filter((i) => rolls(i.item)), mass = massOf(r, list);
  if (mass > LIMIT) notes.unshift(`${(mass - LIMIT).toFixed(0)} kg over the limit. Shrink a part or use a lighter material.`);
  if (wheels.length < 2) notes.unshift('It needs wheels on both sides to drive.');
  else {
    const low = solids.filter((s) => s.pts.some((q) => q[1] < -0.004)); if (low.length && !notes.some((n) => n.includes('reaches the floor'))) notes.push(`The ${TYPES[low[0].I.item.type].name.toLowerCase()} digs into the floor. Raise it or use bigger wheels.`);
    let m = 0, z = 0, x = 0; for (const I of list) { const w = weightOf(I.item, I.T0), own = solids.filter((s) => s.I === I), c = own.length ? own.reduce((a, s) => add(a, s.c.map((v) => v / own.length)), [0, 0, 0]) : I.T0.t; m += w; z += w * c[2]; x += w * c[0]; } z /= m; x /= m;
    const zs = wheels.flatMap((i) => rollers(i).map((c) => c[2])), front = Math.max(...zs), back = Math.min(...zs); if (front - back < 0.1) notes.push('Add a second pair of wheels, or it will rock.'); else if (z > front - 0.02) notes.push('Nose heavy: it will tip forward. Move the front wheels ahead or add weight at the back.'); else if (z < back + 0.02) notes.push('Tail heavy: it will tip back. Move the rear wheels back or add weight in front.');
    return { list, movers, notes: [...new Set(notes)], mass, balance: [x, z] };
  }
  return { list, movers, notes: [...new Set(notes)], mass, balance: null };
}
