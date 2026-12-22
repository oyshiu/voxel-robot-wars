import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import * as model from '../src/model.js';
import * as parts from '../src/parts.js';
const M = { ...model, ...parts };
await RAPIER.init();
const run = (s, t) => { for (let i = 0; i < t * 120; i++) s.step(); };
const bot = (n) => M.examples().find((r) => r.name === n);
const place = { x: 4, y: 0.02, z: -6 };

test('example robots are valid and within the limit', () => {
  for (const r of [...M.examples(), M.dummyRobot()]) assert.deepEqual(M.problems(r), [], r.name);
});
test('save and load keeps a robot identical', () => {
  const r = bot('Cyclone'), t = M.deserialize(JSON.parse(JSON.stringify(M.serialize(r))));
  assert.deepEqual(M.serialize(t), M.serialize(r));
});
test('a weapon passing over the chassis is not welded to it', () => {
  const m = { id: 2, type: 'motor', x: 12, y: 6, z: 12, dir: 2, g: 0 }, r = { devs: [{ id: 1, type: 'core', x: 12, y: 3, z: 12, dir: 2, g: 0 }, m], cells: new Map() };
  r.cells.set(M.key(13, 9, 13), { m: 'steel', g: 2 }); r.cells.set(M.key(13, 9, 14), { m: 'steel', g: 0 });
  const seen = M.reachable(r);
  assert.ok(seen.has(r.cells.get(M.key(13, 9, 13)))); assert.ok(!seen.has(r.cells.get(M.key(13, 9, 14))));
});
for (const name of ['Cyclone', 'Sawtooth', 'Woodpecker', 'Shovel']) test(`${name} rests, drives and turns without damaging itself`, () => {
  const s = new Sim(RAPIER), R = s.addRobot(bot(name), place);
  run(s, 1.5);
  const p0 = R.main.body.translation();
  assert.ok(Math.hypot(p0.x - 4, p0.z + 6) < 0.3, 'settles in place');
  R.input.f = 1; run(s, 1.2);
  const p1 = R.main.body.translation();
  assert.ok(p1.z - p0.z > 3, `drives forward, moved ${(p1.z - p0.z).toFixed(2)}`);
  assert.ok(Math.abs(p1.x - p0.x) < 1.2, `drives straight, drifted ${(p1.x - p0.x).toFixed(2)}`);
  R.input.f = 0; run(s, 1); R.input.t = 1; run(s, 0.8);
  assert.ok(R.main.body.angvel().y > 2, `turns, rate ${R.main.body.angvel().y.toFixed(2)}`);
  assert.equal(R.lost, 0);
});
test('a spinner breaks the dummy and can be stopped again', () => {
  const s = new Sim(RAPIER), R = s.addRobot(bot('Cyclone'), { x: 0, y: 0.02, z: -4 }), D = s.addRobot(M.dummyRobot(), { x: 0, y: 0.02, z: 1 });
  R.input.keys.add('Space'); run(s, 4);
  assert.ok(Math.abs(s.rate(R.movers[0])) > 15);
  R.input.f = 1; run(s, 2);
  assert.ok(D.lost > 15, `dummy lost ${D.lost}`);
});
test('hammer swings to its angle and comes back', () => {
  const s = new Sim(RAPIER), R = s.addRobot(bot('Woodpecker'), place), h = R.movers[0];
  run(s, 1); R.input.keys.add('KeyF'); run(s, 0.6);
  assert.ok(s.angle(h) > 1, `angle ${s.angle(h)}`);
  R.input.keys.clear(); run(s, 1.5);
  assert.ok(Math.abs(s.angle(h)) < 0.15);
});
test('materials break in order: plastic loses more than aluminium, aluminium more than steel', () => {
  const lost = ['plastic', 'alu', 'steel'].map((m) => {
    const s = new Sim(RAPIER), p = s.addBlock(m, 4, 0, 6, 6, 6), b = s.addBlock('steel', 4, -3, 3, 3, 3, 0.2);
    run(s, 0.3); b.body.setLinvel({ x: 0, y: 1, z: 25 }, true); run(s, 1);
    return 216 - p.cells.size;
  });
  assert.ok(lost[0] > lost[1] && lost[1] > lost[2], lost.join(' > '));
});
test('a thin arm snaps where a thick one holds', () => {
  const snapped = (w) => {
    const s = new Sim(RAPIER), p = s.addBlock('alu', 4, 0, 6, 6, 6);
    for (let i = 0; i < 8; i++) for (let a = 0; a < w; a++) for (let b = 0; b < w; b++) p.cells.set(M.key(17 + i, a, 14 + b), { m: 'alu', g: 0, p: 0, hp: 60 });
    p.rebuild();
    const d = new Set(); s.stress(p, { J: 85, at: [24, 0, 14], n: { x: 0, y: 1, z: 0 } }, d);
    return p.broken.size > 0;
  };
  assert.equal(snapped(1), true); assert.equal(snapped(5), false);
});
test('a beam is stronger along its tall side', () => {
  const s = new Sim(RAPIER), p = s.addBlock('alu', 4, 0, 6, 6, 6);
  for (let i = 0; i < 8; i++) for (let y = 0; y < 5; y++) p.cells.set(M.key(17 + i, y, 14), { m: 'alu', g: 0, p: 0, hp: 60 });
  p.rebuild();
  const hit = (n) => { p.broken.clear(); s.stress(p, { J: 85, at: [24, 4, 14], n }, new Set()); return p.broken.size > 0; };
  assert.equal(hit({ x: 0, y: 1, z: 0 }), false); assert.equal(hit({ x: 0, y: 0, z: 1 }), true);
});
test('flipper throws the dummy onto its back', () => {
  const s = new Sim(RAPIER), A = s.addRobot(bot('Shovel'), { x: 0, y: 0.02, z: -3 }), D = s.addRobot(M.dummyRobot(), { x: 0, y: 0.02, z: 1 }, Math.PI);
  A.input.f = 0.6; let high = 0;
  for (let i = 0; i < 480; i++) {
    if (D.main.body.translation().z - A.main.body.translation().z < 1.86) A.input.keys.add('KeyF');
    s.step(); high = Math.max(high, D.main.body.translation().y);
  }
  assert.ok(high > 0.6, `height ${high.toFixed(2)}`);
});
test('a robot whose core breaks stops responding', () => {
  const s = new Sim(RAPIER), R = s.addRobot(bot('Shovel'), place);
  run(s, 0.5); s.killDevice(R.core); R.input.f = 1; run(s, 1.5);
  assert.ok(R.dead && Math.abs(R.main.body.linvel().z) < 0.5);
});
