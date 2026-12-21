// Random driving and weapons for every pairing: looks for crashes, lost bodies and runaway values.
import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import * as M from '../src/model.js';
await RAPIER.init();
const all = M.examples();
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let a = 0; a < 4; a++) for (let b = a; b < 4; b++) test(`${all[a].name} against ${all[b].name}`, () => {
  const s = new Sim(RAPIER), A = s.addRobot(all[a], { x: 0, y: 0.03, z: -3 }), B = s.addRobot(all[b], { x: 0, y: 0.03, z: 2 }, Math.PI);
  s.addBlock('steel', 6, 0); s.addBlock('plastic', 6, 0, 4, 8, 4, 0.6);
  for (let i = 0; i < 120 * 10; i++) {
    if (i % 40 === 0) for (const R of [A, B]) Object.assign(R.input, { f: rnd() < 0.75 ? 1 : -1, t: Math.floor(rnd() * 3) - 1, up: rnd() < 0.1, keys: new Set(rnd() < 0.5 ? ['Space', 'KeyF'] : []) });
    s.step();
  }
  for (const p of s.pieces) {
    const t = p.body.translation(), v = p.body.linvel();
    assert.ok([t.x, t.y, t.z, v.x, v.y, v.z].every(Number.isFinite), 'finite');
    assert.ok(Math.abs(t.x) < 15 && Math.abs(t.z) < 15 && t.y < 12, `stays in the arena: ${t.x.toFixed(1)}, ${t.y.toFixed(1)}, ${t.z.toFixed(1)}`);
  }
  for (const R of [A, B]) assert.ok(R.lost <= R.cells0);
  s.destroy();
});
