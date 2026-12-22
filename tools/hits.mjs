// Checks that what you see is what happens: watches weapons in test fights and counts
//   passes  a weapon is drawn cutting clearly into the other robot, but no hit is counted
//   deep    how far a weapon is drawn inside the other robot at worst, usually and at the most
//   ghosts  a hit is counted while nothing is drawn touching there
//   npm run hits                 the ready-made weapons
//   npm run hits -- --examples   the example robots
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../shapes/src/sim.js';
import { pilot } from '../shapes/src/pilot.js';
import { examples } from '../shapes/src/parts.js';
import { plain } from './fights.mjs';
import { ready } from './heavy.mjs';

const CUT = 0.03, SOON = 6; // metres inside that anybody sees; steps between seeing it and the hit
const V = THREE.Vector3, Q = THREE.Quaternion, at = (l, q) => (l.length ? [...l].sort((a, b) => a - b)[Math.floor((l.length - 1) * q)] : 0);
const pose = (p, f) => ({ t: new V().copy(p.p0).lerp(new V().copy(p.p1), f), q: new Q().copy(p.q0).slerp(new Q().copy(p.q1), f) });

// watches the first robot's weapons against everything of the second robot
export function watch(a, b, seed, time = 12) {
  const s = new Sim(RAPIER, {}, seed + 1), A = s.addRobot(ready(a), { x: 0, y: 0.01, z: -2 }, seed * 0.2), B = s.addRobot(ready(b), { x: 0, y: 0.01, z: 1 }, Math.PI - seed * 0.3), seen = [], hits = []; let ghosts = 0, step = 0;
  for (const R of [A, B]) R.hp = R.maxHp *= 1000;
  const deepest = (P, O, f) => { // how far piece P is drawn inside piece O
    const x = pose(P, f), y = pose(O, f); let deep = 0;
    for (const h of P.handles) for (const k of O.handles) {
      const c = s.world.getCollider(h), d = s.world.getCollider(k); if (!c || !d) continue; const u = c.translationWrtParent(), w = d.translationWrtParent(), i = new V().copy(u).applyQuaternion(x.q).add(x.t), j = new V().copy(w).applyQuaternion(y.q).add(y.t);
      const n = c.shape.contactShape(i, x.q.clone().multiply(new Q().copy(c.rotationWrtParent())), d.shape, j, y.q.clone().multiply(new Q().copy(d.rotationWrtParent())), 0); if (n) deep = Math.max(deep, -n.distance);
    } return deep;
  };
  while (s.time < time) {
    pilot(s, A, B, { phase: seed }); pilot(s, B, A, { phase: seed + 1 }); s.step(); step++;
    for (const e of s.takeFx()) if (e.type === 'hit' && !e.own && e.robots[0] && e.robots[1]) { hits.push(step); let near = 1; for (const P of s.pieces) if (P.robot || P.from) for (const h of P.handles) { const c = s.world.getCollider(h), p = c?.projectPoint(e.p, true); if (p && (P.robot || P.from) === A) near = Math.min(near, Math.hypot(p.point.x - e.p.x, p.point.y - e.p.y, p.point.z - e.p.z)); } if (near > CUT) ghosts++; }
    for (const d of A.movers) if (d.joint && s.rate(d) > (d.type === 'motor' ? 15 : 3)) { const c = d.piece.body.worldCom(); let deep = 0; for (const O of s.pieces) if (O.robot === B) { const o = O.body.worldCom(); if (Math.hypot(c.x - o.x, c.y - o.y, c.z - o.z) < 2) for (const f of [0.25, 0.5, 0.75, 1]) deep = Math.max(deep, deepest(d.piece, O, f)); } if (deep > 0.002) seen.push([step, deep]); }
  }
  s.destroy(); const cuts = seen.filter(([, d]) => d > CUT); return { deep: seen.map(([, d]) => d), cuts: cuts.length, passes: cuts.filter(([t]) => !hits.some((h) => Math.abs(h - t) <= SOON)).length, hits: hits.length, ghosts };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: o } = parseArgs({ options: { examples: { type: 'boolean' }, only: { type: 'string' } } }), list = o.examples ? examples() : plain(); await RAPIER.init();
  console.log(`${''.padEnd(16)}${['hits', 'ghosts', 'cuts', 'passes', 'deep usual', 'deep 1 in 10', 'deepest'].map((t) => t.padStart(13)).join('')}`);
  for (const a of list) { if (o.only && !a.name.toLowerCase().includes(o.only.toLowerCase())) continue; const all = list.flatMap((b, n) => (a === b ? [] : [watch(a, b, n)])), sum = (k) => all.reduce((x, r) => x + r[k], 0), deep = all.flatMap((r) => r.deep), cm = (v) => `${(v * 100).toFixed(1)} cm`; console.log(a.name.padEnd(16) + [sum('hits'), sum('ghosts'), sum('cuts'), sum('passes'), cm(at(deep, 0.5)), cm(at(deep, 0.9)), cm(at(deep, 1))].map((t) => String(t).padStart(13)).join('')); }
}
