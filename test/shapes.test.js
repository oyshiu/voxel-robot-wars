import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../shapes/src/sim.js';
import { lifter, dummy, massOf } from '../shapes/src/robots.js';
import { box, clip, shatter, volume, bevel } from '../shapes/src/geom.js';
await RAPIER.init();
const still = { f: 0, t: 0, flip: false, lift: false, up: false };
const upOf = (R) => { const q = R.main.body.rotation(); return 1 - 2 * (q.x ** 2 + q.z ** 2); };
function fight(act, { yaw = Math.PI, weight = 1, shape = {}, time = 4 } = {}) {
  const s = new Sim(RAPIER), me = s.addRobot(lifter(shape), { x: 0, y: 0.01, z: -2.5 }), foe = s.addRobot(dummy(), { x: 0, y: 0.01, z: 0 }, yaw, weight); let top = 0;
  for (let i = 0; i < time * 120; i++) { me.input = { ...still, ...act(i / 120) }; s.step(); top = Math.max(top, foe.main.body.worldCom().y); }
  return { s, me, foe, top };
}
const flip = (t) => ({ f: t > 0.5 && t < 1.6 ? 1 : 0, flip: t > 1.25 && t < 1.4 }), lift = (t) => ({ f: t > 0.5 && t < 2.6 ? 0.6 : 0, lift: t > 1.35 });

test('cutting a solid keeps its volume and leaves closed chunks', () => {
  const b = box(1, 0.4, 0.6), half = clip(b, [1, 0, 0], 0.1); assert.ok(Math.abs(volume(half) - 0.6 * 0.24) < 1e-9);
  const c = shatter(b, 7, 3); assert.equal(c.length, 7); assert.ok(Math.abs(c.reduce((a, p) => a + volume(p), 0) - 0.24) < 1e-6);
  assert.ok(volume(bevel(b, 0.02)) < volume(b));
});
test('both robots rest and drive without hurting themselves', () => {
  const { me, foe } = fight((t) => ({ f: t > 1 && t < 1.4 ? -1 : 0 }), { time: 2 });
  assert.equal(me.health, 1); assert.equal(foe.health, 1); assert.ok(me.main.body.translation().z < -2.8); assert.ok(upOf(me) > 0.99);
});
for (const [name, yaw] of [['front', Math.PI], ['side', Math.PI / 2]]) {
  test(`the nose gets under the dummy from the ${name} and flips it`, () => { const { me, foe, top } = fight(flip, { yaw }); assert.ok(foe.over >= 1); assert.ok(top > 0.8 && top < 3.5, `top ${top}`); assert.ok(me.health > 0.8); });
  test(`holding lift carries the dummy up from the ${name}`, () => { const { top } = fight(lift, { yaw, time: 2.6 }); assert.ok(top > 0.55, `top ${top}`); });
}
test('every slider setting still gives a working robot', () => {
  for (const length of [0.35, 1]) for (const width of [0.6, 1.4]) for (const height of [0.2, 0.32]) {
    const { s, me, top } = fight(flip, { shape: { length, width, height }, weight: length === 1 ? 3 : 0.5, time: 2.2 });
    assert.ok(top > 0.3 && top < 8, `${length} ${width} ${height}: ${top}`); assert.ok(massOf(me.def) > 60 && massOf(me.def) < 200); for (const p of s.pieces) assert.ok(Number.isFinite(p.body.translation().x));
  }
});
test('a hard hit cracks a part and then takes it off', () => {
  const { s, foe } = fight(() => ({}), { time: 0.2 }), P = foe.main, part = P.parts.find((p) => p.name === 'Turret'), dirty = new Set(), pt = P.at({ x: 0.2, y: 0.46, z: 0 }), rel = { x: -5, y: 0, z: 0 };
  const chunk = () => part.state[0]; s.hurt({ piece: P, part }, 60, 20, pt, rel, dirty); assert.equal(part.state.length, part.full); assert.ok(part.state.some((c) => Math.hypot(...c.off) > 0.004)); assert.ok(chunk());
  s.hurt({ piece: P, part }, 500, 20, pt, rel, dirty); assert.equal(part.state.length, part.full - 1);
  s.hurt({ piece: P, part }, 50, 900, pt, rel, dirty); assert.ok(!P.parts.includes(part)); assert.equal(foe.lost, 1);
  P.rebuild(); for (let i = 0; i < 120; i++) s.step(); assert.ok(s.pieces.size > 9);
});
