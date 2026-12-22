import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../shapes/src/sim.js';
import { pilot } from '../shapes/src/pilot.js';
import { reach, islands, chunksOf } from '../shapes/src/links.js';
import { examples, frameRobot, weaponFor, attach, make, TOP } from '../shapes/src/parts.js';
import { roster } from '../shapes/src/roster.js';
import { dummy } from '../shapes/src/dummy.js';
import { ready } from '../tools/heavy.mjs';
await RAPIER.init();
const start = (r) => { const s = new Sim(RAPIER, {}, 1), R = s.addRobot(ready(r), { x: 0, y: 0.01, z: 0 }); s.step(); return { s, R }; };
const whirl = () => start(examples().find((r) => r.name === 'Whirl'));
// chunks that hang in the air: not connected to the core or to what carries them, or two separate lumps in one loose piece
function floating(s) {
  let n = 0;
  for (const P of s.pieces) {
    const all = chunksOf(P.parts); if (!all.length) continue; let from = P.parts.filter((p) => p.core || p.vital).flatMap((p) => p.state);
    if (P.robot?.dead && P === P.robot.main) from = [...islands(from).sort((a, b) => b.size - a.size)[0]]; if (!from.length) from = [all[0]];
    n += all.length - reach(from, new Set(all)).size;
  } return n;
}
const smash = (s, P, part, chunk) => { const d = new Set(); s.hurt({ piece: P, part, chunk }, 1e5, 0, P.at({ x: chunk.c[0], y: chunk.c[1], z: chunk.c[2] }), { x: 0, y: 0, z: -5 }, d); s.tidy(d); };

test('breaking a blade between the hub and the tip takes the tip and what sits on it off too', () => {
  const { s, R } = whirl(), P = R.movers[0].piece, bar = P.parts.find((p) => p.name === 'Bar'), hub = new Set(chunksOf(P.parts.filter((p) => p.vital))), order = [...bar.state].sort((a, b) => a.c[0] - b.c[0]);
  const cut = order.slice(1).find((c) => ![...c.links].some((l) => hub.has(l))), tip = order[0], mass = P.body.mass(); assert.ok(cut && !hub.has(tip)); smash(s, P, bar, cut);
  assert.ok(P.parts.includes(bar) && bar.state.length < bar.full - 1, `${bar.state.length}`); assert.ok(P.body.mass() < mass); assert.ok(!bar.state.includes(tip)); assert.ok(R.movers[0].joint); assert.equal(floating(s), 0); assert.equal(P.parts.filter((p) => p.name === 'Block').length, 1); for (let i = 0; i < 120; i++) s.step(); assert.equal(R.health, 1);
});
test('a weapon falls off when the piece of the stand under it breaks', () => {
  const r = frameRobot('low'), at = { s: 0, f: TOP, u: 0.35, v: 0.4 }; attach(r, weaponFor(r, 'saw', at), r.items[0].id, at); const { s, R } = start(r), d = R.movers[0], arm = R.main.parts.find((p) => p.name === 'Arm'), motor = R.main.parts.find((p) => p.key === d.seat);
  for (let i = 0; i < 10 && d.joint; i++) { const c = arm.state.find((q) => [...motor.state[0].links].includes(q)); if (!c) break; smash(s, R.main, arm, c); } assert.equal(d.joint, null); assert.equal(floating(s), 0);
});
test('a wheel comes off with the piece of the block it is mounted on', () => {
  const r = frameRobot('low'), b = attach(r, [make('block', { p: { w: 0.2, l: 1, h: 0.2, top: 1 } })], r.items[0].id, { s: 0, f: TOP, u: 0, v: 0 }); attach(r, [make('wheel')], b.id, { s: 0, f: 1, u: 0.8, v: 0 }); const { s, R } = start(r), w = R.wheels.find((q) => q.on === b.id), P = R.main; assert.ok(w.spot && w.joint);
  smash(s, P, P.parts.find((p) => p.key === b.id), w.spot); assert.equal(w.joint, null); assert.equal(R.wheels.filter((q) => q.joint).length, 4);
});
test('every robot starts in one piece', () => {
  for (const d of [...roster.map((q) => ready(q.build())), dummy()]) { const s = new Sim(RAPIER, {}, 1), R = s.addRobot(d, { x: 0, y: 0.01, z: 0 }), n = [...R.groups.values()].map((p) => chunksOf(p.parts).length); assert.equal(floating(s), 0, d.name); for (const P of R.groups.values()) s.prune(P, { x: 0, y: 0, z: 0 }); assert.deepEqual([...R.groups.values()].map((p) => chunksOf(p.parts).length), n, d.name); s.destroy(); }
});
test('nothing hangs in the air at any moment of a fight', () => {
  const list = roster.map((q) => q.build()); let off = 0;
  for (let i = 0; i < list.length; i += 3) { const s = new Sim(RAPIER, { damage: 2 }, i + 1), A = s.addRobot(ready(list[i]), { x: 0, y: 0.01, z: -1.5 }), B = s.addRobot(ready(list[(i + 7) % list.length]), { x: 0, y: 0.01, z: 1.5 }, Math.PI); while (s.time < 15) { pilot(s, A, B, { phase: 0 }); pilot(s, B, A, { phase: 1 }); s.step(); assert.equal(floating(s), 0, `${list[i].name} at ${s.time}`); } off += A.lost + B.lost; s.destroy(); }
  assert.ok(off > 3, `${off}`);
});
