import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../shapes/src/sim.js';
import * as P from '../shapes/src/parts.js';
import { dummy } from '../shapes/src/dummy.js';
import { inspect } from '../shapes/src/check.js';
import { coreHealth } from '../shapes/src/materials.js';
import { box, clip, shatter, volume, bevel, apply, pointsOf, transform } from '../shapes/src/geom.js';
await RAPIER.init();
const still = { f: 0, t: 0, lift: false, up: false };
const bot = (name) => P.examples().find((r) => r.name === name), ready = (r) => P.toDef(r, 0, inspect(r).movers);
const upOf = (R) => { const q = R.main.body.rotation(); return 1 - 2 * (q.x ** 2 + q.z ** 2); };
function fight(act, { yaw = Math.PI, weight = 1, robot = bot('Scoop'), time = 4 } = {}) {
  const s = new Sim(RAPIER), me = s.addRobot(ready(robot), { x: 0, y: 0.01, z: -2.5 }), foe = s.addRobot(dummy(), { x: 0, y: 0.01, z: 0 }, yaw, weight); let top = 0;
  for (let i = 0; i < time * 120; i++) { const a = act(i / 120); me.input = { ...still, ...a, keys: new Set(a.fire ? ['Space'] : []) }; s.step(); top = Math.max(top, foe.main.body.worldCom().y); }
  return { s, me, foe, top };
}
const flip = (t) => ({ f: t > 0.5 && t < 1.6 ? 1 : 0, fire: t > 1.2 && t < 1.35 }), lift = (t) => ({ f: t > 0.5 && t < 2.6 ? 0.6 : 0, lift: t > 1.35 });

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
  test(`the nose gets under the dummy from the ${name} and flips it`, () => { const { me, foe, top } = fight(flip, { yaw }); assert.ok(foe.over >= 1); assert.ok(top > 0.65 && top < 5, `top ${top}`); assert.ok(me.health > 0.8); });
  test(`holding lift carries the dummy up from the ${name}`, () => { const { top } = fight(lift, { yaw, time: 2.6 }); assert.ok(top > 0.55, `top ${top}`); });
}
test('every nose size still gives a working lifter', () => {
  for (const l of [0.15, 1]) for (const w of [0.2, 1.6]) { const r = bot('Scoop'), n = r.items.find((i) => i.type === 'wedge'); P.setParam(n, 'l', l); P.setParam(n, 'w', w); const { s, top } = fight(flip, { robot: r, weight: l === 1 ? 3 : 0.5, time: 2.2 }); assert.ok(top > 0.24 && top < 9, `${l} ${w}: ${top}`); for (const p of s.pieces) assert.ok(Number.isFinite(p.body.translation().x)); }
});
test('the example robots are sound, stand still and stay in one piece', () => {
  for (const r of P.examples()) { const c = inspect(r); assert.deepEqual(c.notes, [], r.name); assert.ok(c.mass < P.LIMIT); const { me } = fight(() => ({}), { robot: r, time: 1 }); assert.equal(me.health, 1, r.name); assert.ok(upOf(me) > 0.99, r.name); }
});
for (const [name, time] of [['Whirl', 7], ['Buzz', 7]]) test(`${name} spins up and does real damage`, () => {
  const { foe, me } = fight((t) => ({ fire: t > 0.1 && t < 0.2, f: t > 2.5 && t < 4.5 ? 1 : 0 }), { robot: bot(name), yaw: Math.PI / 2, time }); assert.ok(foe.health < 0.97 || foe.lost > 0 || foe.main.parts.some((p) => p.hurt > 400), `${foe.health}`); assert.ok(me.health > 0.5);
});
test('the hammer swings over the top and comes back', () => {
  const s = new Sim(RAPIER), me = s.addRobot(ready(bot('Knocker')), { x: 0, y: 0.01, z: 0 }), d = me.movers[0]; let far = 0;
  for (let i = 0; i < 360; i++) { me.input = { ...still, keys: new Set(i > 60 && i < 70 ? ['Space'] : []) }; s.step(); far = Math.max(far, s.angle(d)); } assert.ok(far > 2.2, `${far}`); assert.ok(Math.abs(s.angle(d)) < 0.1); assert.ok(upOf(me) > 0.95);
});
test('a hammer comes down on a robot in front of it, and its own robot stays put', () => {
  for (const gap of [1.3, 1.5, 1.7]) {
    const r = P.frameRobot('low'), at = { s: 0, f: P.TOP, u: 0, v: 0 }; P.attach(r, P.weaponFor(r, 'hammer', at), r.items[0].id, at);
    const s = new Sim(RAPIER, {}, 1), me = s.addRobot(ready(r), { x: 0, y: 0.01, z: 0 }), foe = s.addRobot(ready(P.frameRobot('low')), { x: 0, y: 0.01, z: gap }, Math.PI); let high = 0, back = 0;
    for (let i = 0; i < 150; i++) { me.input = { ...still, keys: new Set(i > 60 && i < 70 ? ['Space'] : []) }; s.step(); const p = me.main.body.translation(); if (me.movers[0].kick) { high = Math.max(high, p.y); back = Math.min(back, p.z); } }
    assert.ok(foe.health < 0.8 && foe.health > 0.2, `${gap}: ${foe.health}`); assert.ok(high < 0.25 && back > -0.1, `${gap}: ${high} ${back}`); assert.ok(me.health > 0.9 && upOf(me) > 0.95);
  }
});
test('stretching the frame carries along what is mounted on it', () => {
  const r = bot('Scoop'), wheel = () => P.resolve(r).filter((i) => i.item.type === 'wheel').map((i) => i.T0.t[0]), before = wheel(); P.setParam(r.items[0], 'w', 1.4); const after = wheel();
  assert.equal(after.length, 4); after.forEach((x, i) => assert.ok(Math.abs(Math.abs(x) - 0.7) < 1e-9 && Math.sign(x) === Math.sign(before[i])));
});
test('parts on both sides are exact mirror images, also when tilted', () => {
  const r = P.frameRobot('low'), f = r.items[0]; P.attach(r, [P.make('plate', { spin: 25, tilt: 40 })], f.id, { s: 0, f: P.TOP, u: 0.6, v: -0.2 }, { mirror: true });
  const [a, b] = P.resolve(r).filter((i) => i.item.type === 'plate').map((I) => pointsOf(transform(P.solidsOf(I.item, I.T0).fixed[0].poly, I.T0))); assert.ok(a.every((p) => b.some((q) => Math.hypot(p[0] + q[0], p[1] - q[1], p[2] - q[2]) < 1e-9)));
});
test('copies on a spinner are spread evenly round the motor', () => {
  const r = P.frameRobot('low'), f = r.items[0], m = P.attach(r, [P.make('motor')], f.id, { s: 0, f: P.TOP, u: 0, v: 0 }), d = P.attach(r, [P.make('disc')], m.id, {}); P.attach(r, [P.make('spike')], d.id, { s: 0, f: 1, u: 0.8, v: 0 }, { copies: 3 });
  const L = P.resolve(r).filter((i) => i.item.type === 'spike'), c = apply(P.resolve(r).find((i) => i.item.type === 'motor').T0, [0, 0, 0]); assert.equal(L.length, 3); for (const k of [0, 2]) assert.ok(Math.abs(L.reduce((a, i) => a + i.T0.t[k] - c[k], 0)) < 1e-9);
});
test('problems are spotted: blocked spinner, floor scraping, no wheels', () => {
  const r = P.frameRobot('low'), f = r.items[0], m = P.attach(r, [P.make('motor')], f.id, { s: 0, f: P.TOP, u: 0, v: 0 }), says = (w) => inspect(r).notes.some((n) => n.includes(w)); assert.ok(says('Nothing sits'));
  P.attach(r, [P.make('disc')], m.id, {}); assert.deepEqual(inspect(r).notes, []); P.attach(r, [P.make('block', { p: { h: 0.3 } })], f.id, { s: 0, f: P.TOP, u: 0, v: 0.5 }); assert.ok(says('stuck'));
  const q = P.frameRobot('low'), n = P.attach(q, [P.make('motor')], q.items[0].id, { s: 0, f: 1, u: 0, v: 0 }); P.attach(q, [P.make('disc')], n.id, {}); assert.ok(inspect(q).notes.some((t) => t.includes('floor'))); q.items = [q.items[0]]; assert.ok(inspect(q).notes.some((t) => t.includes('wheels')));
});
test('saving and opening a robot changes nothing, and unknown parts are dropped', () => {
  for (const r of P.examples()) { const t = P.restore(JSON.parse(JSON.stringify(r))); assert.deepEqual(P.resolve(t).map((i) => i.T0), P.resolve(r).map((i) => i.T0)); }
  const r = bot('Scoop'); r.items.push({ id: 'x', type: 'laser', on: r.items[0].id, mat: 'alu' }, { id: 'y', type: 'spike', on: 'x', mat: 'steel' }); assert.equal(P.restore(r).items.length, r.items.length - 2); assert.equal(P.restore({}), null);
});
test('a mount that is torn off takes its weapon along', () => {
  const s = new Sim(RAPIER), me = s.addRobot(ready(bot('Buzz')), { x: 0, y: 0.01, z: 0 }), arm = me.main.parts.find((p) => p.name === 'Arm'); s.step(); s.hurt({ piece: me.main, part: arm }, 100, 9999, me.main.at({ x: 0, y: 0.4, z: 0.8 }), { x: 0, y: 0, z: -5 }, new Set());
  assert.equal(me.movers[0].joint, null); assert.ok(!me.pieces.has(me.movers[0].piece)); me.main.rebuild(); for (let i = 0; i < 120; i++) s.step(); assert.ok(me.main.parts.every((p) => p.name !== 'Motor'));
});
test('a hard hit cracks a part and then takes it off', () => {
  const { s, foe } = fight(() => ({}), { time: 0.2 }), P = foe.main, part = P.parts.find((p) => p.name === 'Turret'), dirty = new Set(), pt = P.at({ x: 0.2, y: 0.46, z: 0 }), rel = { x: -5, y: 0, z: 0 };
  const chunk = () => part.state[0]; s.hurt({ piece: P, part }, 60, 20, pt, rel, dirty); assert.equal(part.state.length, part.full); assert.ok(part.state.some((c) => Math.hypot(...c.off) > 0.004)); assert.ok(chunk());
  s.hurt({ piece: P, part }, 500, 20, pt, rel, dirty); assert.equal(part.state.length, part.full - 1);
  s.hurt({ piece: P, part }, 50, 900, pt, rel, dirty); assert.ok(!P.parts.includes(part)); assert.equal(foe.lost, 1);
  P.rebuild(); for (let i = 0; i < 120; i++) s.step(); assert.ok(s.pieces.size > 9);
});

function alone(build, act, time = 3, frame = 'low') { // one robot on its own, built on top of a frame
  const r = P.frameRobot(frame), put = (list, at) => P.attach(r, list, r.items[0].id, { s: 0, f: P.TOP, ...at }); build(put, r);
  const c = inspect(r), s = new Sim(RAPIER), me = s.addRobot(P.toDef(r, 0, c.movers), { x: 0, y: 0.01, z: 0 }), own = [], top = me.movers.map(() => 0);
  for (let i = 0; i < time * 120; i++) { const t = i / 120, a = act(t); me.input = { ...still, ...a, keys: new Set((a.fire || []).map((n) => me.movers[n].bind)) }; s.step(); me.movers.forEach((d, n) => { if (d.joint) top[n] = Math.max(top[n], d.type === 'hinge' ? s.angle(d) : s.rate(d)); }); own.push(...s.takeFx().filter((e) => e.own)); }
  return { r, c, s, me, own, top };
}
const at = (t, ...on) => (t > 0.5 && t < 0.6 ? on : []);
test('a hammer that hits its own robot stops there, does damage and comes back', () => {
  const { c, s, me, own, top } = alone((put) => { put(P.WEAPONS.hammer.make(), { u: 0, v: 0 }); put([P.make('block', { p: { h: 0.4 } })], { u: 0, v: 0.75 }); }, (t) => ({ fire: at(t, 0) }), 3, 'long');
  assert.ok(c.notes.some((n) => /hits your own block/.test(n)), c.notes.join()); assert.ok(own.length > 0 && own.length < 6, `${own.length}`); const block = me.main.parts.find((p) => p.name === 'Block'); assert.ok(top[0] > 1.6 && (!block || top[0] < 2.45), `${top[0]}`); // it only gets further once the block is knocked off assert.ok(!block || block.hurt > 50); assert.ok(me.health > 0.8); assert.ok(Math.abs(s.angle(me.movers[0])) < 0.1);
});
test('a spinner crashes into a part in its way, and turns freely without it', () => {
  const go = (block) => alone((put) => { put(P.WEAPONS.spinner.make(), { u: 0, v: 0 }); if (block) put([P.make('spike')], { u: 0.7, v: 0.7 }); }, (t) => ({ fire: at(t, 0) }));
  const a = go(true), b = go(false); assert.ok(a.c.notes.some((n) => /will hit your own spike/.test(n))); assert.ok(a.own.length > 0); assert.ok(a.s.rate(a.me.movers[0]) < 5); assert.equal(b.own.length, 0); assert.equal(b.me.health, 1); assert.ok(b.top[0] > 40);
});
test('two weapons on one robot can hit each other', () => {
  const { own, me } = alone((put) => { put(P.WEAPONS.spinner.make(), { u: 0, v: 0.5 }); put(P.WEAPONS.spinner.make(), { u: 0, v: -0.5 }); }, (t) => ({ fire: at(t, 0) }), 3, 'long'); assert.ok(own.length > 0); assert.ok(me.health > 0.9);
});
test('a second weapon that is out of the way slows nothing down', () => {
  const { own, top, me } = alone((put, r) => { put(P.WEAPONS.saw.make(), { u: 0.3, v: 0.1 }); const h = P.make('hinge', { p: { w: 0.1, h: 0.08 } }); P.attach(r, [h], r.items[0].id, { s: 0, f: 1, u: 0.8, v: 0 }); P.attach(r, [P.make('spike')], h.id, {}); }, (t) => ({ fire: at(t, 0) })); assert.equal(own.length, 0); assert.ok(top[0] > 70, `${top}`); assert.ok(me.health > 0.99);
});
test('a stuck spinner is freed when the part that blocks it comes off', () => {
  const { me, s, c } = alone((put, r) => { const m = put([P.make('motor')], { u: 0, v: 0 }); P.attach(r, [P.make('disc')], m.id, {}); put([P.make('block', { p: { h: 0.3 } })], { u: 0, v: 0.5 }); }, () => ({}), 0.2);
  assert.ok(c.notes.some((n) => n.includes('stuck'))); assert.equal(me.movers[0].jammed, true); const part = me.main.parts.find((p) => p.name === 'Block'); s.hurt({ piece: me.main, part }, 100, 9999, me.main.at({ x: 0, y: 0.4, z: 0.3 }), { x: 0, y: 0, z: 5 }, new Set()); assert.equal(me.movers[0].jammed, false);
});
const hit = (s, R, part, E, J = 0) => { const d = new Set(), p = R.main.at({ x: 0, y: 0.25, z: 0.3 }); s.hurt({ piece: R.main, part }, E, J, p, { x: 0, y: -5, z: 0 }, d); for (const q of d) if (q.parts.length) q.rebuild(); return s.takeFx(); };
test('only the core decides who is out, and it breaks apart', () => {
  const { s, foe } = fight(() => ({}), { time: 0.3 }), turret = foe.main.parts.find((p) => p.name === 'Turret'), core = foe.core, n = foe.main.parts.length; s.takeFx();
  hit(s, foe, turret, 50000, 9999); assert.equal(foe.health, 1); assert.equal(foe.dead, false); assert.ok(!foe.main.parts.includes(turret));
  hit(s, foe, core, foe.maxHp / 2); assert.ok(Math.abs(foe.health - 0.5) < 1e-9); assert.ok(core.state.some((c) => Math.hypot(...c.off) > 0.01)); assert.equal(core.state.length, core.full);
  const fx = hit(s, foe, core, foe.maxHp); assert.ok(fx.some((e) => e.type === 'dead' && !e.counted)); assert.equal(foe.dead, true); assert.ok(core.state.length < core.full && core.state.length > 0); assert.ok(foe.main.parts.length < n - 1);
  for (let i = 0; i < 240; i++) s.step(); for (const p of s.pieces) assert.ok(Number.isFinite(p.body.translation().y)); hit(s, foe, core, 9999);
});
test('a bigger or tougher core lasts longer', () => {
  assert.ok(coreHealth('steel', 0.2) > coreHealth('alu', 0.2) * 1.5); assert.ok(coreHealth('plastic', 0.2) < coreHealth('alu', 0.2)); assert.ok(coreHealth('alu', 0.4) > coreHealth('alu', 0.2));
  const r = P.frameRobot('low'), hp = () => new Sim(RAPIER).addRobot(ready(r), { x: 0, y: 0.01, z: 0 }).maxHp, a = hp(); P.setParam(r.items[0], 'l', 1.8); assert.ok(hp() > a);
});
test('a robot that cannot drive is counted out after ten seconds, and one that can is not', () => {
  const { s, me, foe } = fight(() => ({}), { time: 0.3 }); for (const w of foe.wheels) { s.unlink(w); s.free(w.piece, null); }
  const at = {}; for (let i = 0; i < 14 * 120 && !foe.dead; i++) { s.step(); if (foe.count > 0) at.start ??= s.time; } assert.equal(foe.dead, true); assert.ok(s.time - at.start > 9.9 && s.time - at.start < 10.2); assert.equal(foe.health > 0.9, true); assert.equal(me.dead, false); assert.equal(me.count, 0); assert.equal(foe.core.state.length, foe.core.full);
});
test('getting back on the wheels stops the count', () => {
  const s = new Sim(RAPIER), me = s.addRobot(ready(P.frameRobot('low')), { x: 0, y: 0.01, z: 0 }), side = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }; for (let i = 0; i < 30; i++) s.step(); let most = 0;
  for (let i = 0; i < 400; i++) { for (const p of me.pieces) { p.body.setTranslation({ x: 0, y: 1.5, z: 0 }, true); p.body.setRotation(side, true); p.body.setLinvel({ x: 0, y: 0, z: 0 }, true); p.body.setAngvel({ x: 0, y: 0, z: 0 }, true); } s.step(); most = Math.max(most, me.count); } // held up on its side
  assert.ok(most > 2 && most < 2.6, `${most}`); for (const p of me.pieces) { p.body.setTranslation({ x: 0, y: 0.02, z: 0 }, true); p.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true); } for (let i = 0; i < 240; i++) s.step(); assert.equal(me.count, 0); assert.equal(me.dead, false);
});
function fromBack(robot, input) { // dropped on its back: seconds until it stands on its wheels again, or 0
  const s = new Sim(RAPIER), me = s.addRobot(ready(robot), { x: 0, y: 0.9, z: 0 }); for (const p of me.pieces) { const t = p.body.translation(); p.body.setTranslation({ x: -t.x, y: 1.8 - t.y, z: t.z }, true); p.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true); }
  for (let i = 0; i < 8 * 120; i++) { const t = i / 120; me.input = { ...still, keys: new Set(), ...(t > 1.5 ? input(t, me) : {}) }; s.step(); if (t > 1.6 && upOf(me) > 0.8) return t - 1.5; } return 0;
}
test('X rolls a robot back over only when its shape helps, and a weapon helps too', () => {
  const x = () => ({ up: 1 }), both = (t, me) => ({ up: 1, keys: new Set(t % 1.3 < 0.1 ? me.movers.map((d) => d.bind) : []) }), tall = P.frameRobot('low'); P.attach(tall, [P.make('block', { p: { h: 0.2 } })], tall.items[0].id, { s: 0, f: P.TOP, u: 0, v: 0 });
  assert.equal(fromBack(bot('Scoop'), x), 0); assert.ok(fromBack(tall, x) > 0); assert.ok(fromBack(bot('Scoop'), both) > 0); assert.ok(fromBack(bot('Knocker'), both) > 0);
});
test('a robot that leaves the arena does not break the game', () => {
  const { s, me } = fight(() => ({}), { time: 0.1, robot: bot('Whirl') }); for (const p of me.pieces) if (p !== me.main) p.body.setTranslation({ x: 30, y: -6, z: 0 }, true); for (let i = 0; i < 60; i++) s.step(); assert.ok(me.wheels.every((w) => !w.joint)); assert.ok(me.movers.every((d) => !d.joint));
});
test('a huge hit throws a robot over, but not up to the roof', () => {
  const s = new Sim(RAPIER, {}, 1), me = s.addRobot(ready(P.frameRobot('low')), { x: 0, y: 0.01, z: 0 }), B = me.main.body; let high = 0;
  for (let i = 0; i < 60; i++) s.step(); for (const p of me.pieces) p.body.setLinvel({ x: 0, y: 14, z: 0 }, true); B.setAngvel({ x: 60, y: 0, z: 0 }, true);
  for (let i = 0; i < 240; i++) { s.step(); high = Math.max(high, B.worldCom().y); if (i === 30) { const w = B.angvel(); assert.ok(Math.hypot(w.x, w.y, w.z) < 20); } } assert.ok(high > 0.7 && high < 2.2, `${high}`);
});
