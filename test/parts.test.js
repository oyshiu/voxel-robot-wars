import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/parts.js';
import { key, problems, massOf, reachable, unkey } from '../src/model.js';

const byType = (r, t) => P.objects(r).filter((o) => o.type === t);
const spinner = () => { const r = P.frameRobot('low'), m = P.mount(r, 'motor', 2, 2, { off: [0, 0, 4] }), b = P.mount(r, 'bar', m, 2, { s: [12, 4, 2] }); return { r, m, b }; };

test('every frame drives as it is: valid, attached and within the limit', () => {
  for (const k in P.FRAMES) { const r = P.frameRobot(k); assert.ok(P.valid(r), k); assert.deepEqual(problems(r), [], k); assert.equal(r.devs.length, 5); }
});
test('widening the frame grows both sides and carries the wheels', () => {
  const r = P.frameRobot('compact'), x = byType(r, 'wheelS').map((w) => w.x), w = r.parts[0].s[0];
  assert.equal(P.stretch(r, 2, 0, 2), 2);
  assert.equal(r.parts[0].s[0], w + 4);
  assert.deepEqual(byType(r, 'wheelS').map((q) => q.x).sort((a, b) => a - b), x.map((v) => (v > 14 ? v + 2 : v - 2)).sort((a, b) => a - b));
  assert.deepEqual(problems(r), []);
});
test('lengthening the frame moves the front wheels and leaves the back ones', () => {
  const r = P.frameRobot('compact'), z = byType(r, 'wheelS').map((w) => w.z);
  P.stretch(r, 2, 4, 3);
  assert.deepEqual(byType(r, 'wheelS').map((w, i) => w.z - z[i]), [0, 0, 3, 3]);
});
test('the frame cannot shrink through the core or grow out of the build area', () => {
  const r = P.frameRobot('compact'); P.stretch(r, 2, 0, -20); assert.ok(P.valid(r)); P.stretch(r, 2, 4, 40); assert.ok(P.valid(r));
});
test('a tip on a spinning bar gets a partner, and both ride along when the bar is stretched', () => {
  const { r, b } = spinner(), t = P.mount(r, 'tip', b, 0);
  assert.equal(byType(r, 'tip').length, 2);
  P.stretch(r, b, 0, 2);
  assert.equal(P.find(r, b).s[0], 16);
  assert.deepEqual(problems(r), []);
  P.setProps(r, t, { m: 'rubber' }); assert.ok(byType(r, 'tip').every((q) => q.m === 'rubber'));
  P.remove(r, t); assert.equal(byType(r, 'tip').length, 0);
});
test('tips on a disc come in fours and follow its size', () => {
  const r = P.frameRobot('low'), m = P.mount(r, 'motor', 2, 2), d = P.mount(r, 'disc', m, 2); P.mount(r, 'tip', d, 0, { s: [2, 2, 1] });
  assert.equal(byType(r, 'tip').length, 4);
  P.stretch(r, d, 4, 1); assert.deepEqual(P.find(r, d).s, [12, 12, 2]); assert.deepEqual(problems(r), []);
});
test('side parts are mirrored, removing a motor removes its weapon', () => {
  const { r, m } = spinner(); P.mount(r, 'spike', 2, 4, { off: [4, 0, 0] });
  assert.equal(byType(r, 'spike').length, 2);
  P.remove(r, m); assert.equal(byType(r, 'bar').length + byType(r, 'motor').length, 0);
});
test('moving a motor takes its weapon along and stops at the edge of the frame', () => {
  const { r, m, b } = spinner(), z = P.find(r, b).z; assert.ok(P.move(r, m, 5)); assert.equal(P.find(r, b).z, z - 1);
  for (let i = 0; i < 30; i++) P.move(r, m, 5);
  assert.deepEqual(problems(r), []);
});
test('shapes survive being mounted on every face, turned, and turned into cells', () => {
  const r = P.frameRobot('long');
  for (const type of Object.keys(P.PARTS).filter((t) => t !== 'hull' && t !== 'custom')) for (let dir = 0; dir < 6; dir++) for (const flip of [false, true]) {
    const o = { id: 9, type, x: 4, y: 3, z: 4, dir, g: 0, flip, s: [...P.PARTS[type].s], m: 'alu', p: 0 }, a = P.partCells(o), s = P.worldSize(o);
    assert.ok(a.length && a.every(([x, y, z]) => x >= 4 && y >= 3 && z >= 4 && x < 4 + s[0] && y < 3 + s[1] && z < 4 + s[2]), type);
    const c = P.setCells(o, new Map(a.map(([x, y, z, m, p]) => [key(x, y, z), { m, p }])));
    assert.deepEqual(new Set(P.partCells(c).map(String)), new Set(a.map(String)), `${type} ${dir}`);
  }
  assert.ok(r);
});
test('saving keeps parts, and robots drawn cell by cell still open', () => {
  for (const r of P.examples()) { const t = P.deserialize(JSON.parse(JSON.stringify(P.serialize(r)))); assert.deepEqual([...t.cells], [...r.cells]); }
  const old = { v: 2, id: 'x', name: 'Old', next: 3, devs: [{ id: 1, type: 'core', x: 12, y: 3, z: 12, dir: 2, g: 0 }, { id: 2, type: 'motor', x: 12, y: 6, z: 12, dir: 2, g: 0 }], cells: [[key(11, 3, 12), 1, 0, 0], [key(12, 9, 12), 2, 2, 1]] };
  const n = P.deserialize(old); assert.equal(n.cells.size, 2); assert.equal(n.parts.length, 2); assert.ok(massOf(n) > 0); assert.equal(reachable(n).size, 4);
});
test('customising a part keeps both ends of a spinning bar even', () => {
  const { r, b } = spinner(), cells = () => [...r.cells].filter(([, c]) => c.o === b), n = cells().length;
  const [k] = cells().sort((p, q) => unkey(p[0])[0] - unkey(q[0])[0])[0];
  assert.ok(P.editCells(r, b, new Map([[k, null]])));
  assert.equal(P.find(r, b).type, 'custom');
  const cut = n - cells().length, xs = cells().map(([c]) => unkey(c)[0] + 0.5);
  assert.ok(cut >= 2 && cut <= 4); assert.ok(Math.abs(xs.reduce((a, v) => a + v, 0) / xs.length - 14) < 1e-9);
  assert.equal(P.editCells(r, b, new Map(cells().map(([c]) => [c, null]))), false);
});
test('a front disc that would dig into the floor is reported', () => {
  const r = P.frameRobot('compact'), m = P.mount(r, 'motor', 2, 4, { off: [0, 1, 0] }), d = P.mount(r, 'disc', m, 4, { s: [6, 6, 2] });
  P.mount(r, 'tip', d, 2);
  assert.ok(problems(r).some((t) => t.includes('floor')), JSON.stringify(problems(r)));
  for (let i = 0; i < 9; i++) P.move(r, m, 2);
  assert.ok(!problems(r).some((t) => t.includes('floor')));
});
