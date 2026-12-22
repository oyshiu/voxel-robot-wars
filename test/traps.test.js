import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../shapes/src/sim.js';
import * as P from '../shapes/src/parts.js';
import { inspect } from '../shapes/src/check.js';
import { pilot } from '../shapes/src/pilot.js';
import { packArena, unpackArena } from '../shapes/src/share.js';
import { TRAPS, READY, STARTS, MOST, makeTrap, newArena, cleanArena, blocked, notes } from '../shapes/src/traps.js';
import { busy } from '../tools/heavy.mjs';
await RAPIER.init();
const ready = (r) => P.toDef(r, 0, inspect(r).movers), plain = () => ready(P.frameRobot('low')), run = (s, t, each) => { for (let i = 0; i < t * 120; i++) { s.step(); each?.(i / 120); } };
const mid = (R) => R.main.body.worldCom(), upOf = (R) => { const q = R.main.body.rotation(); return 1 - 2 * (q.x ** 2 + q.z ** 2); };
// one trap in the middle with a robot standing on it
function on(type, o = {}) { const s = new Sim(RAPIER, {}, 1, newArena('t', [makeTrap(type, { when: 'touch', ...o })])), R = s.addRobot(plain(), { x: 0, y: 0.01, z: 0 }); return { s, R, t: s.traps.list[0] }; }

test('a robot that drives into a pit is out, and one that stays away is not', () => {
  const s = new Sim(RAPIER, {}, 1, newArena('t', [makeTrap('pit')])), A = s.addRobot(plain(), { x: 0, y: 0.01, z: -4 }), B = s.addRobot(plain(), { x: 5, y: 0.01, z: -4 }); let fell = null;
  run(s, 3, () => { if (!A.dead) A.input.f = 1; fell ||= s.takeFx().find((e) => e.type === 'dead'); }); assert.ok(A.dead && fell.pit && fell.robot === A); assert.ok(mid(A).y > -1.3 && mid(A).y < -0.5, `${mid(A).y}`); assert.ok(!B.dead); assert.equal(B.health, 1);
});
test('a pit that opens later is firm ground until then', () => {
  const s = new Sim(RAPIER, {}, 1, newArena('t', [makeTrap('pit', { when: 'time', every: 5 })])), R = s.addRobot(plain(), { x: 0, y: 0.01, z: 0 }); run(s, 4.8); assert.ok(mid(R).y > 0.1 && !R.dead); run(s, 3); assert.ok(R.dead);
});
test('driving over the floor beside an open pit is as smooth as in the plain arena', () => {
  const bump = (arena) => { const s = new Sim(RAPIER, {}, 1, arena), R = s.addRobot(plain(), { x: 0, y: 0.01, z: -7 }, 0.05); let most = 0; run(s, 0.5); R.input.f = 1; run(s, 1.9, () => { most = Math.max(most, Math.abs(R.main.body.linvel().y)); }); return most; };
  assert.ok(bump(newArena('t', [-3, 0, 4].map((z, i) => makeTrap('pit', { x: i % 2 ? -7 : 7, z, size: 2 })))) < 0.4); assert.ok(bump(null) < 0.2);
});
test('a floor flipper throws a robot the way it points, without breaking it', () => {
  for (const turn of [0, 1, 2, 3]) { const { s, R } = on('flipper', { turn }); let top = 0; run(s, 2.4, () => { top = Math.max(top, mid(R).y); }); const a = (turn * Math.PI) / 2, p = mid(R), far = p.x * Math.sin(a) + p.z * Math.cos(a); assert.ok(top > 0.7 && top < 5, `${turn}: ${top}`); assert.ok(far > 1.5, `${turn}: ${far}`); assert.ok(R.health > 0.85, `${R.health}`); }
});
test('a stronger floor flipper throws higher', () => { const high = [0.7, 1.3].map((power) => { const { s, R } = on('flipper', { power }); let top = 0; run(s, 2, () => { top = Math.max(top, mid(R).y); }); return top; }); assert.ok(high[1] > high[0] + 0.5, `${high}`); });
for (const type of ['spikes', 'flames', 'saw']) test(`${TRAPS[type].name} hurt a robot on top, but not much at once`, () => {
  const { s, R, t } = on(type); run(s, 4); assert.ok(R.health < 0.98 && R.health > 0.6, `${R.health}`); assert.ok(!R.dead); if (t.body) assert.ok(Number.isFinite(mid(R).y)); if (type === 'spikes') assert.ok(t.a >= 0);
});
test('a piece that a trap breaks off can hit something in the same step', () => {
  const s = new Sim(RAPIER, {}, 1, newArena('t', [])), R = s.addRobot(plain(), { x: 0, y: 0.01, z: 0 }); run(s, 0.5); s.shed(R.main, [{ ...R.core, core: false }], { x: 0, y: 0, z: 0 });
  const n = [...s.pieces].at(-1), v = n.velAt(n.body.worldCom()); assert.ok([v.x, v.y, v.z].every(Number.isFinite));
});
test('traps on a timer keep going, and a button sets off what waits for it', () => {
  const s = new Sim(RAPIER, {}, 1, newArena('t', [makeTrap('saw', { x: 4, when: 'time', every: 5 }), makeTrap('spikes', { x: -4, when: 'button' }), makeTrap('pit', { x: -4, z: 5, when: 'button' }), makeTrap('button')])), up = []; run(s, 11, () => { for (const e of s.takeFx()) if (e.state === 'up') up.push(e.kind); });
  assert.equal(up.filter((k) => k === 'saw').length, 2); assert.ok(!up.includes('spikes') && !up.includes('pit')); s.addRobot(plain(), { x: 0, y: 0.01, z: 0 }); run(s, 1.5, () => { for (const e of s.takeFx()) if (e.state === 'up') up.push(e.kind); }); assert.ok(up.includes('button') && up.includes('spikes') && up.includes('pit'));
});
test('nothing goes off by itself in the arena editor', () => { const s = new Sim(RAPIER, {}, 1, busy(), true); run(s, 12); assert.deepEqual(s.takeFx(), []); });

test('the ready-made arenas are complete, and traps never stand on each other or where robots start', () => {
  assert.deepEqual(READY.map((a) => a.traps.length), [10, 11, 7]); for (const a of [...READY, busy()]) { assert.deepEqual(notes(a), [], a.name); for (const t of a.traps) assert.equal(blocked(t, a.traps), null); } assert.equal(busy().traps.length, MOST);
  assert.ok(blocked(makeTrap('spikes', STARTS[0]), [])); assert.ok(blocked(makeTrap('spikes'), [makeTrap('pit')])); assert.equal(blocked(makeTrap('spikes', { x: 2 }), [makeTrap('pit')]), null);
});
test('an arena comes back from its code, and a tampered one is cleaned', async () => {
  for (const a of READY) { const b = await unpackArena(`Try this:\n${await packArena(a)}\n`); assert.deepEqual([b.name, b.traps], [a.name, a.traps]); assert.notEqual(b.id, a.id); assert.equal((await unpackArena(`Try ${await packArena(a)} tonight`)).name, a.name); }
  const code = (o) => `ARENA0.${Buffer.from(JSON.stringify(o)).toString('base64url')}`, a = await unpackArena(code({ name: 'x'.repeat(99), traps: [{ type: 'constructor' }, null, { type: 'pit', x: 1e9, z: 'a', size: 99, when: 'never', every: -5, turn: 77 }, { type: 'flipper', x: 0, z: 0, power: 1e9 }, { type: 'flipper', x: 0.2, z: 0 }] }));
  assert.equal(a.name.length, 24); assert.deepEqual(a.traps.map((t) => t.type), ['pit', 'flipper']); assert.deepEqual([a.traps[0].x, a.traps[0].size, a.traps[0].when, a.traps[0].turn], [7.75, 2.5, 'open', 3]); assert.equal(a.traps[1].power, 1.3);
  for (const t of ['', 'ARENA1.', 'ROBOT1.abc', code([]), code({ traps: 5 })]) await assert.rejects(unpackArena(t)); assert.equal(cleanArena(null), null); assert.equal(cleanArena({ traps: Array.from({ length: 99 }, (_, i) => ({ type: 'saw', x: -8 + (i % 17), z: -4 + 2 * Math.floor(i / 17) })) }).traps.length, MOST);
});
test('the computer driver goes round a pit to reach the other robot', () => {
  for (const x of [-0.6, 0, 0.6]) { const s = new Sim(RAPIER, {}, 1, newArena('t', [makeTrap('pit', { x, size: 3 })])), A = s.addRobot(plain(), { x: 0, y: 0.01, z: -6 }), B = s.addRobot(plain(), { x: 0, y: 0.01, z: 6 }, Math.PI); let near = 99; run(s, 10, () => { pilot(s, A, B); const a = mid(A), b = mid(B); near = Math.min(near, Math.hypot(a.x - b.x, a.z - b.z)); }); assert.ok(!A.dead, `fell in, pit at ${x}`); assert.ok(near < 2, `${near}`); }
});
test('the computer driver carries what it has grabbed to an open pit', () => {
  const r = P.frameRobot('low', 'Grabber'), at = { s: 0, f: P.TOP, u: P.WEAPONS.grabber.spot?.[0] ?? 0, v: P.WEAPONS.grabber.spot?.[1] ?? 0 }; P.attach(r, P.weaponFor(r, 'grabber', at), r.items[0].id, at); let won = 0;
  for (let n = 0; n < 4; n++) { const s = new Sim(RAPIER, {}, n + 1, newArena('t', [makeTrap('pit', { x: n % 2 ? 5 : -5, z: 1, size: 3 })])), A = s.addRobot(ready(r), { x: 0, y: 0.01, z: -3 }), B = s.addRobot(plain(), { x: 0, y: 0.01, z: 1 }, 2); for (let i = 0; i < 30 * 120 && !A.dead && !B.dead; i++) { pilot(s, A, B, { phase: n }); s.step(); } if (B.dead && !A.dead) won++; } assert.ok(won >= 3, `${won} of 4`);
});
