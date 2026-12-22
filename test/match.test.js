import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../shapes/src/sim.js';
import { pilot } from '../shapes/src/pilot.js';
import { inspect } from '../shapes/src/check.js';
import { roster, stock } from '../shapes/src/roster.js';
import { toDef, frameRobot, weaponFor, attach, WEAPONS, TOP } from '../shapes/src/parts.js';
import { READY } from '../shapes/src/traps.js';
import { random } from '../shapes/src/geom.js';
import { TEAM, ROUNDS, PLAIN_STARTS, newMatch, now, score, spent, free, turns, pick, seen, report, leave, judge, summary, play, unfit, robotOf, fightSeed } from '../shapes/src/match.js';
import { coach, choosePick, chance, bringTeam, kindOf } from '../shapes/src/coach.js';
import { ids, table } from '../shapes/src/matchups.js';
await RAPIER.init();
const A = ['rb-grit-goblin', 'rb-tin-tiger', 'rb-claw-machine'], B = ['rb-pop-toad', 'rb-brick-bulldog', 'rb-bull-blender'];
const match = (seed = 0, arena = null) => newMatch([{ name: 'A', robots: A.map(stock) }, { name: 'B', robots: B.map(stock) }], { seed, arena }), won = (winner) => ({ winner, how: 'broke', time: 10, health: [1, 1] });

test('sides take turns: one picks, the other answers, then it swaps, and round 3 is secret', () => {
  const m = match(0); assert.deepEqual(turns(m), [0]); assert.throws(() => pick(m, 1, B[0])); assert.throws(() => report(m, won(0)));
  pick(m, 0, A[0]); assert.equal(now(seen(m, 1)).picks[0], A[0]); assert.deepEqual(turns(m), [1]); pick(m, 1, B[0]); assert.deepEqual(turns(m), []); report(m, won(0));
  assert.deepEqual(turns(m), [1]); assert.throws(() => pick(m, 0, A[1])); pick(m, 1, B[0]); assert.throws(() => pick(m, 0, A[0]), /cannot be picked/); pick(m, 0, A[1]); report(m, won(1));
  assert.equal(now(m).secret, true); assert.deepEqual([...turns(m)].sort(), [0, 1]); assert.deepEqual([spent(m, 0), spent(m, 1)], [[A[0]], [B[0]]]);
  pick(m, 1, B[2]); assert.equal(now(seen(m, 0)).picks[1], true); assert.ok(!JSON.stringify(now(seen(m, 0))).includes(B[2])); assert.equal(now(seen(m, 1)).picks[1], B[2]);
  pick(m, 0, A[2]); assert.equal(now(seen(m, 0)).picks[1], B[2]); report(m, won(1)); assert.equal(m.winner, 1); assert.deepEqual(score(m), [1, 2]); assert.deepEqual(turns(m), []);
  assert.deepEqual(turns(match(1)), [1]); // the seed decides who starts
});
test('two wins end the match, a robot that lost may come back, and walking out loses', () => {
  const m = match(0); pick(m, 0, A[0]); pick(m, 1, B[0]); report(m, won(0)); assert.ok(free(m, 1).some((r) => r.id === B[0])); pick(m, 1, B[0]); pick(m, 0, A[1]); report(m, won(0));
  assert.equal(m.winner, 0); assert.equal(m.rounds.length, 2); const s = summary(JSON.parse(JSON.stringify(m))); assert.deepEqual(s.score, [2, 0]); assert.deepEqual(s.rounds[1].robots, [A[1], B[0]]); assert.equal(s.left, null);
  const q = match(0); leave(q, 0); assert.deepEqual([q.winner, q.left], [1, 0]);
});
test('only sound teams may enter', () => {
  assert.throws(() => newMatch([{ name: 'A', robots: [A[0], A[0], A[1]].map(stock) }, { name: 'B', robots: B.map(stock) }])); assert.equal(unfit(stock(A[0])), null);
  const heavy = frameRobot('low', 'Big'); heavy.items[0].mat = 'steel'; Object.assign(heavy.items[0].p, { w: 1.4, l: 1.8, h: 0.5 }); assert.match(unfit(heavy), /over 200/); const still = frameRobot('low', 'Rock'); still.items.length = 1; assert.match(unfit(still), /cannot drive/);
});
test('the referee: a knockout wins, otherwise the healthier robot, and there is always a winner', () => {
  const R = (o) => ({ dead: false, hp: 5, health: 1, count: 0, lost: 0, mass: 100, ...o }); assert.equal(judge(R(), R(), 5), null);
  assert.deepEqual([judge(R(), R({ dead: true, hp: 0, health: 0 }), 5)].map((v) => [v.winner, v.how])[0], [0, 'broke']); assert.equal(judge(R({ dead: true, count: 10 }), R(), 5).how, 'counted'); assert.equal(judge(R({ dead: true }), R(), 5).how, 'pit');
  assert.deepEqual([judge(R({ health: 0.5 }), R(), 90), judge(R(), R({ lost: 1 }), 90), judge(R(), R({ mass: 90 }), 90), judge(R({ dead: true, hp: 0, health: 0, lost: 2 }), R({ dead: true, hp: 0, health: 0 }), 5)].map((v) => [v.winner, v.how]), [[1, 'points'], [0, 'points'], [1, 'points'], [1, 'points']]);
});

test('the computer knows every ready-built robot, and recognises the weapon of any other', () => {
  assert.deepEqual([...ids].sort(), roster.map((q) => q.id).sort(), 'run "npm run matchups"'); ids.forEach((_, i) => ids.forEach((_, j) => assert.ok(Math.abs(table[i][j] + table[j][i] - 100) <= 1)));
  for (const q of roster) { const r = q.build(); r.id = 'mine'; assert.equal(kindOf(r), q.kind, q.name); }
  const kinds = { lifter: 'Lifter', hammer: 'Hammer', spinner: 'Bar spinner', saw: 'Saw', flipper: 'Flipper', drum: 'Drum', crusher: 'Crusher', grabber: 'Grabber', pusher: 'Pusher', shell: 'Full-body spinner' };
  for (const [k, kind] of Object.entries(kinds)) { const r = frameRobot('low', k), at = { s: 0, f: TOP, u: WEAPONS[k].spot?.[0] ?? 0, v: WEAPONS[k].spot?.[1] ?? 0 }; attach(r, weaponFor(r, k, at), r.items[0].id, at); assert.equal(kindOf(r), kind); const p = chance(r, stock(A[0])); assert.ok(p > 0 && p < 1); assert.ok(Math.abs(p + chance(stock(A[0]), r) - 1) < 0.02); }
  assert.ok(chance(frameRobot('low'), stock(A[0])) < 0.3);
});
test('the computer brings three different kinds of robot, not always the same', () => {
  const rnd = random(5), seen = new Set(); for (let i = 0; i < 20; i++) { const t = bringTeam(rnd); assert.equal(new Set(t.map(kindOf)).size, TEAM); for (const r of t) { seen.add(r.id); assert.equal(unfit(r), null); } } assert.ok(seen.size > 8, `${seen.size}`);
  let recent = [], again = 0; for (let i = 0; i < 40; i++) { const t = bringTeam(rnd, null, { owned: [], recent }).map((r) => r.id); again += t.filter((id) => recent.slice(0, TEAM).includes(id)).length; recent = [...t, ...recent].slice(0, TEAM * 2); } assert.ok(again < 40, `${again} of 120 robots were also in the match before`);
});
test('the computer answers with the robot that does best, and picks well more often than chance would', () => {
  const rnd = random(3), rollout = (smart) => { let wins = 0; const N = 600; for (let n = 0; n < N; n++) {
    const m = newMatch([{ name: 'a', robots: bringTeam(rnd) }, { name: 'b', robots: bringTeam(rnd) }], { seed: n });
    while (m.winner === null) { for (let t = turns(m); t.length; t = turns(m)) for (const s of t) { const v = seen(m, s), f = free(m, s); pick(m, s, s === 0 && smart ? choosePick(v, s, rnd) : f[Math.floor(rnd() * f.length)].id); } const [a, b] = now(m).picks.map((id, s) => robotOf(m, s, id)); report(m, won(rnd() < chance(a, b) ? 0 : 1)); }
    wins += m.winner === 0; } return wins / N; }, dull = rollout(false), smart = rollout(true); assert.ok(Math.abs(dull - 0.5) < 0.08, `${dull}`); assert.ok(smart > dull + 0.08, `${smart} against ${dull}`);
});

// a real match without a screen: two computers pick, the simulator decides
const headless = (m, limit) => { const [a, b] = now(m).picks.map((id, s) => robotOf(m, s, id)), def = (r) => toDef(r, 0, inspect(r).movers), sim = new Sim(RAPIER, {}, fightSeed(m), m.arena), [x, y] = PLAIN_STARTS, P = sim.addRobot(def(a), { x: x.x, y: 0.01, z: x.z }, x.yaw), Q = sim.addRobot(def(b), { x: y.x, y: 0.01, z: y.z }, y.yaw); let v = null; while (!v) { pilot(sim, P, Q); pilot(sim, Q, P, { phase: 1.7 }); sim.step(); v = judge(P, Q, sim.time, limit); } sim.destroy(); return v; };
test('two computers play a whole match, and the same seed gives the same match', async () => {
  const run = (arena) => { const m = match(4, arena); return play(m, [coach(1), coach(2)], () => headless(m, 12)); };
  for (const arena of [null, READY[2]]) { const a = await run(arena), b = await run(arena); assert.deepEqual(a, b); assert.ok(a.rounds.length >= 2 && a.rounds.length <= ROUNDS); assert.equal(Math.max(...a.score), 2); assert.equal(a.arena?.name, arena?.name); }
});
test('walking out ends the match at once, even while the other side is thinking', async () => {
  const m = match(0); let quit; const out = play(m, [{ choose: () => new Promise(() => {}) }, coach(1)], () => null, { gone: new Promise((ok) => { quit = ok; }) }); quit(0); const s = await out; assert.deepEqual([s.winner, s.left, s.rounds.length], [1, 0, 0]);
});
