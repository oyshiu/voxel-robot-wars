import test from 'node:test';
import assert from 'node:assert/strict';
import { examples, restore, toDef } from '../shapes/src/parts.js';
import { LIVERIES, liveryOf, dress } from '../shapes/src/livery.js';
import { pack, unpack } from '../shapes/src/share.js';

test('the example robots look different from each other', () => {
  assert.equal(new Set(examples().map((r) => liveryOf(r).main)).size, examples().length);
});
test('chosen colours survive saving and robot codes', async () => {
  const r = examples()[0], { main, trim, pattern } = LIVERIES[6]; r.livery = { main, trim, pattern };
  assert.deepEqual(restore(JSON.parse(JSON.stringify(r))).livery, r.livery);
  assert.deepEqual((await unpack(await pack([r])))[0].livery, r.livery);
  r.livery = { main: 'red', trim, pattern };
  assert.equal(restore(r).livery, undefined);
});
test('painting a robot changes its looks only', () => {
  for (const r of examples()) {
    const plain = toDef(r), painted = dress(toDef(r), r), body = painted.parts.find((p) => p.core);
    assert.equal(body.color, liveryOf(r).main);
    assert.deepEqual(painted.parts.map((p) => [p.mass, p.mat, p.poly]), plain.parts.map((p) => [p.mass, p.mat, p.poly]));
    assert.deepEqual(painted.wheels.map((w) => [w.mass, w.r]), plain.wheels.map((w) => [w.mass, w.r]));
  }
});
