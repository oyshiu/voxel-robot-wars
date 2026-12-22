import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../shapes/src/sim.js';
import { roster, stock, KINDS } from '../shapes/src/roster.js';
import { inspect } from '../shapes/src/check.js';
import { restore, toDef, LIMIT } from '../shapes/src/parts.js';
import { pack, unpack } from '../shapes/src/share.js';
import { dummy } from '../shapes/src/dummy.js';
import { alone, fight } from '../tools/fights.mjs';
await RAPIER.init();

test('every ready-built robot has its own name and id, and a known kind', () => {
  const all = roster.map((q) => q.name);
  assert.equal(roster.length, 20); for (const k of KINDS) assert.equal(roster.filter((q) => q.kind === k).length, 2, k);
  assert.equal(new Set(all).size, all.length); assert.equal(new Set(roster.map((q) => q.id)).size, roster.length);
  for (const q of roster) assert.ok(KINDS.includes(q.kind), q.name);
  assert.deepEqual(stock('rb-grit-goblin'), stock('rb-grit-goblin')); assert.equal(stock('nope'), undefined);
});

for (const q of roster) test(`${q.name} is sound, drives and survives its own weapon`, () => {
  const r = q.build(), c = inspect(r); assert.deepEqual(c.notes, []); assert.ok(c.mass < LIMIT);
  const own = alone(r, 4); assert.equal(own.health, 1); assert.equal(own.lost, 0);
  const s = new Sim(RAPIER, {}, 1), R = s.addRobot(toDef(r, 0, c.movers), { x: 0, y: 0.01, z: -4 }, 0);
  for (let i = 0; i < 120; i++) s.step(); const from = R.main.body.translation().z; R.input.f = 1; for (let i = 0; i < 180; i++) s.step();
  assert.ok(R.main.body.translation().z - from > 2, 'does not drive'); assert.ok(!R.movers.some((d) => d.jammed)); s.destroy();
});

test('ready-built robots can be fought without breaking the game', () => {
  for (const q of roster) {
    const s = new Sim(RAPIER, {}, 2), r = q.build(), me = s.addRobot(toDef(r, 0, inspect(r).movers), { x: 0, y: 0.01, z: -2 }, 0); s.addRobot(dummy(), { x: 0, y: 0.01, z: 0 }, Math.PI);
    for (let i = 0; i < 480; i++) { me.input.f = 0.8; me.input.keys.clear(); if (i % 90 === 40) for (const d of me.movers) if (d.type === 'hinge' || !d.on) me.input.keys.add(d.bind); s.step(); }
    for (const p of s.pieces) assert.ok(Object.values(p.body.translation()).every(Number.isFinite), q.name); s.destroy();
  }
});

test('a copy keeps its build and colours through saving and sharing', async () => {
  for (const q of roster) {
    const r = q.build(), saved = restore(JSON.parse(JSON.stringify(r))), [shared] = await unpack(await pack([r]));
    for (const back of [saved, shared]) { assert.equal(back.items.length, r.items.length, q.name); assert.deepEqual(back.livery, r.livery, q.name); assert.deepEqual(back.items.map((i) => i.p), r.items.map((i) => i.p), q.name); }
  }
});

test('two ready-built robots can have a whole fight', () => { const out = fight(stock('rb-grit-goblin'), stock('rb-tin-tiger'), 0, 20); assert.ok(out.share >= 0 && out.share <= 1); });
