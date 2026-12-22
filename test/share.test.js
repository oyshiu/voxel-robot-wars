import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import * as P from '../shapes/src/parts.js';
import { pack, unpack } from '../shapes/src/share.js';
import { inspect } from '../shapes/src/check.js';
import { fight, alone, plain } from '../tools/fights.mjs';
await RAPIER.init();
const code = (o) => `ROBOT0.${Buffer.from(JSON.stringify(o)).toString('base64url')}`, frame = { type: 'frame', p: {} };

test('a robot comes back from its code exactly as it was', async () => {
  const all = [...P.examples(), ...plain()], back = await unpack(await pack(all)); assert.equal(back.length, all.length);
  back.forEach((r, n) => { assert.equal(r.name, all[n].name); assert.equal(P.print(r), P.print(all[n]), r.name); assert.notEqual(r.items[0].id, all[n].items[0].id); });
  const one = await pack([all[0]]); assert.ok(one.length < 1500, `${one.length}`); assert.equal((await unpack(`Here is my robot:\n${one.slice(0, 40)}\n${one.slice(40)}\n`))[0].name, 'Scoop');
});
test('a code still works with words before and after it', async () => {
  const one = await pack([P.examples()[0]]); for (const t of [`Try ${one} and tell me`, `Try this:\n${one}\nGood luck!`, `${one}\n\n${one}`]) assert.equal((await unpack(t))[0].name, 'Scoop');
});
test('broken or made-up codes are refused', async () => {
  for (const t of ['', 'hello', 'ROBOT1.', 'ROBOT1.abc', (await pack(P.examples())).slice(0, 200), code([]), code({}), code([{ n: 'x', i: [{ type: 'wheel' }] }])]) await assert.rejects(unpack(t), undefined, t.slice(0, 20));
});
test('a tampered code cannot sneak in impossible parts', async () => {
  const [r] = await unpack(code([{ n: 'y'.repeat(99), i: [{ type: 'frame', p: { w: 1e9, l: 'a', h: null }, mat: 'constructor', paint: '"><b>' }, { type: 'laser', on: 0 }, { type: 'motor', on: 0, at: { s: 0, f: 5, u: 9, v: -9 }, key: '"><b>', speed: 1e9 }, { type: 'bar', on: 2, copies: 99, p: { l: 50 } }, { type: 'spike', on: 1 }, { type: 'spike', on: 9 }] }]));
  assert.equal(r.name.length, 24); assert.deepEqual(r.items.map((i) => i.type), ['frame', 'motor', 'bar']); const [f, m, b] = r.items; assert.equal(f.p.w, 1.4); assert.equal(f.mat, 'alu'); assert.equal(f.paint, null); assert.equal(m.key, 'Space'); assert.equal(m.speed, 100); assert.equal(m.at.u, 1); assert.equal(b.copies, 4); assert.equal(b.p.l, 1.8); assert.ok(inspect(r).mass > 0);
  const chain = [frame]; for (let n = 0; n < 40; n++) chain.push({ type: 'motor', on: n, copies: 4, at: n ? {} : { s: 0, f: 5 } }); await assert.rejects(unpack(code([{ n: 'boom', i: chain }])));
});
test('the fight simulator gives the same fight twice, and no ready-made weapon hurts its own robot', () => {
  const [a, b] = P.examples(); assert.deepEqual(fight(a, b, 1, 8), fight(a, b, 1, 8)); for (const r of plain()) { const x = alone(r, 3); assert.equal(x.own, 0, r.name); assert.equal(x.lost, 0, r.name); assert.ok(x.health > 0.97, r.name); }
});
