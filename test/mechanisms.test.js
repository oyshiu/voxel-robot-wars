import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../shapes/src/sim.js';
import * as P from '../shapes/src/parts.js';
import { inspect } from '../shapes/src/check.js';
import { pack, unpack } from '../shapes/src/share.js';
import { pilot } from '../shapes/src/pilot.js';
import { plain } from '../tools/fights.mjs';
await RAPIER.init();
const ready = (r) => P.toDef(r, 0, inspect(r).movers), upOf = (R) => { const q = R.main.body.rotation(); return 1 - 2 * (q.x ** 2 + q.z ** 2); }, bot = (name) => plain().find((r) => r.name === name);
const on = (r, list, at, extra) => P.attach(r, list, r.items[0].id, { s: 0, f: P.TOP, u: 0, v: 0, ...at }, extra);
// one of the ready-made weapons in front of a plain robot that does nothing
function against(name, act, { gap = 1.5, time = 3, each } = {}) {
  const s = new Sim(RAPIER, {}, 1), me = s.addRobot(ready(typeof name === 'string' ? bot(name) : name), { x: 0, y: 0.01, z: 0 }), foe = s.addRobot(ready(P.frameRobot('low')), { x: 0, y: 0.01, z: gap }, Math.PI), out = { s, me, foe, top: 0, held: 0, fx: [] };
  for (let i = 0; i < time * 120 && !out.stop; i++) { const t = i / 120, a = act(t); me.input = { f: 0, t: 0, up: 0, lift: false, ...a, keys: new Set(a.keys || []) }; s.step(); each?.(t, out); if (out.stop) break; out.top = Math.max(out.top, foe.main.body.worldCom().y); out.held += me.movers.some((d) => d.hold) ? 1 / 120 : 0; out.fx.push(...s.takeFx()); }
  for (const p of s.pieces) assert.ok(Number.isFinite(p.body.translation().x)); return out;
}
const tap = (t, a, key = 'Space') => (t > a && t < a + 0.1 ? [key] : []), drive = (t, a, b) => (t > a && t < b ? 0.7 : 0);

test('every ready-made weapon fits a plain frame without a warning', () => { for (const r of plain()) { const c = inspect(r); assert.deepEqual(c.notes, [], r.name); assert.ok(c.mass < P.LIMIT, r.name); } });
test('the full-body spinner clears every starter frame, on wheels or tracks', () => {
  for (const kind of Object.keys(P.FRAMES)) for (const track of [false, true]) {
    const r = P.frameRobot(kind), f = r.items[0]; if (track) { r.items = [f]; on(r, [P.make('track', { p: { l: f.p.l } })], { f: 1 }, { mirror: true }); }
    const at = { s: 0, f: P.TOP, u: 0, v: (f.p.front - f.p.back) / (f.p.l - f.p.front - f.p.back) }; P.attach(r, P.weaponFor(r, 'shell', at), f.id, at); assert.ok(!inspect(r).notes.some((n) => /spinning/i.test(n)), `${kind} ${track}: ${inspect(r).notes}`);
  }
});
test('a flipper throws high once, then has to refill', () => {
  let second = 0; const { top, foe, me } = against('Flipper', (t) => ({ f: drive(t, 0.5, 1.3), keys: [...tap(t, 1.2), ...tap(t, 2.2)] }), { each: (t, o) => { if (t > 2.2 && t < 2.5) second = Math.max(second, o.me.movers[0].a); } });
  assert.ok(top > 2 && top < 6, `${top}`); assert.ok(foe.over > 0); assert.ok(second < 0.1, `${second}`); assert.ok(me.health > 0.9 && upOf(me) > 0.9); assert.ok(me.movers[0].gas > 0.5);
});
test('a pusher punches the other robot away, pulls back, and F pushes slowly', () => {
  const a = against('Pusher', (t) => ({ keys: tap(t, 0.6) })); assert.ok(a.foe.main.body.translation().z > 3.5, `${a.foe.main.body.translation().z}`); assert.ok(Math.abs(a.me.main.body.translation().z) < 0.6); assert.ok(a.me.movers[0].a < 0.05);
  const b = against('Pusher', () => ({ lift: true })); assert.ok(b.me.movers[0].a > 0.5); assert.equal(b.foe.health, 1);
});
test('a drum throws the other robot up and does damage', () => { const { top, foe, me } = against('Drum', (t) => ({ f: drive(t, 2, 3.2), keys: tap(t, 0.1) }), { gap: 1.8, time: 4 }); assert.ok(top > 0.3, `${top}`); assert.ok(foe.health < 0.95, `${foe.health}`); assert.ok(me.health > 0.95); });
test('a full-body spinner spins up and does damage', () => { const { foe, me } = against('Full-body spinner', (t) => ({ f: drive(t, 4, 5.5), keys: tap(t, 0.1) }), { gap: 2, time: 6 }); assert.ok(foe.health < 0.97 || foe.lost, `${foe.health}`); assert.ok(me.health > 0.95 && upOf(me) > 0.95); });
test('a crusher bites deeper while it holds, lets go after a while, and never wins in one hold', () => {
  const seen = []; const { foe, held, fx } = against('Crusher', (t) => ({ keys: t > 0.5 ? ['Space'] : [] }), { gap: 1.2, time: 5.4, each: (t, o) => seen.push(o.foe.health) });
  assert.ok(fx.some((e) => e.type === 'hold' && e.act === 'crush')); assert.ok(held > 3.5 && held < 4.6, `${held}`); assert.ok(foe.health < 0.8 && foe.health > 0.1, `${foe.health}`); assert.ok(seen.every((h, i) => !i || h <= seen[i - 1]));
});
test('a grabber catches, lifts, carries and lets go', () => {
  let high = 0, z = 0; const { me, foe, fx } = against('Grabber', (t) => ({ keys: t > 1.1 && t < 3.4 ? ['KeyE'] : [], lift: t > 1.8 && t < 3.4, f: t > 2.5 && t < 3.4 ? -0.6 : drive(t, 0.4, 1) }), { gap: 1.5, time: 5, each: (t, o) => {
    const c = o.foe.main.body.worldCom(), holds = o.me.movers.some((d) => d.hold); if (t > 2.2 && t < 3.3) { assert.ok(holds, `lost it at ${t}`); high = Math.max(high, c.y); } if (t < 2.5) z = c.z; else if (t > 3.3 && t < 3.35) assert.ok(c.z < z - 0.5, 'not carried back'); if (t > 3.5) assert.ok(!holds);
  } });
  assert.ok(fx.some((e) => e.type === 'hold' && e.act === 'grab')); assert.ok(high > 0.4, `${high}`); assert.ok(foe.health > 0.8); assert.ok(upOf(me) > 0.9);
});
test('a hold ends cleanly when either robot goes away or the jaw breaks off', () => {
  for (const end of ['foe', 'me', 'jaw', 'dead']) { let done = false; const { s, me } = against('Crusher', () => ({ keys: ['Space'] }), { gap: 1.2, time: 2.5, each: (t, o) => { const d = o.me.movers[0]; if (done || !d.hold) return; done = o.stop = true; if (end === 'foe') o.s.removeRobot(o.foe); else if (end === 'me') o.s.removeRobot(o.me); else if (end === 'jaw') { o.s.unlink(d); o.s.free(d.piece, null); } else o.me.dead = true; } }); assert.ok(done, end); for (let i = 0; i < 30; i++) s.step(); assert.ok(!me.movers[0].hold, end); }
});
const tall = (kind) => { const r = P.frameRobot('low'); if (kind === 'track') { r.items = [r.items[0]]; on(r, [P.make('track')], { f: 1 }, { mirror: true }); } else for (const w of r.items.slice(1)) { w.p.r = 0.27; w.at.v = 0; } return r; };
const turned = (me, y) => { for (const p of me.pieces) { const t = p.body.translation(); p.body.setTranslation({ x: -t.x, y: y - t.y, z: t.z }, true); p.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true); } };
for (const kind of ['wheel', 'track']) test(`${kind === 'wheel' ? 'big wheels' : 'tracks'} drive and steer the same way upside down`, () => {
  const r = tall(kind), go = (over) => { const s = new Sim(RAPIER, {}, 1), me = s.addRobot(ready(r), { x: 0, y: 0.01, z: -4 }); if (over) turned(me, 0.7); for (let i = 0; i < 200; i++) { me.input = { f: i > 60 ? 1 : 0, t: 0, up: 0, keys: new Set() }; s.step(); } const z = me.main.body.translation().z; for (let i = 0; i < 60; i++) { me.input = { f: 0, t: 1, up: 0, keys: new Set() }; s.step(); } return [z + 4, me.main.body.angvel().y, upOf(me)]; };
  assert.ok(P.bothWays(r)); assert.ok(!P.bothWays(bot('Upright saw'))); const a = go(false), b = go(true); assert.ok(a[2] > 0.95 && b[2] < -0.95); assert.ok(a[0] > 3 && Math.abs(a[0] - b[0]) < 0.6, `${a} ${b}`); assert.ok(a[1] > 1.5 && b[1] > 1.5);
});
test('the computer driver fights on upside down when its robot can', () => {
  const s = new Sim(RAPIER, {}, 1), me = s.addRobot(ready(tall('wheel')), { x: 0, y: 0.01, z: -3 }), foe = s.addRobot(ready(P.frameRobot('low')), { x: 0, y: 0.01, z: 2 }); turned(me, 0.7); let near = 9; for (let i = 0; i < 480; i++) { pilot(s, me, foe); s.step(); near = Math.min(near, foe.main.body.translation().z - me.main.body.translation().z); } assert.ok(near < 2, `${near}`); assert.equal(me.count, 0);
});
test('a track that is torn off takes its rollers along', () => {
  const s = new Sim(RAPIER, {}, 1), me = s.addRobot(ready(tall('track')), { x: 0, y: 0.01, z: 0 }), part = me.main.parts.find((p) => p.name === 'Track'), dirty = new Set(); s.step(); s.hurt({ piece: me.main, part }, 50, 9999, me.main.at({ x: 0.6, y: 0.2, z: 0 }), { x: -5, y: 0, z: 0 }, dirty); s.tidy(dirty); for (let i = 0; i < 60; i++) s.step();
  const left = me.wheels.filter((w) => w.joint); assert.equal(left.length, me.wheels.length / 2); assert.ok(left.every((w) => w.on !== part.key));
});
test('the computer driver uses each new weapon the way it is meant to be used', () => {
  for (const [name, used] of [['Flipper', (o) => o.foe.over > 0 || o.top > 0.8], ['Crusher', (o) => o.act.has('crush')], ['Grabber', (o) => o.act.has('grab') && o.top > 0.4], ['Pusher', (o) => o.far > 6]]) {
    const s = new Sim(RAPIER, {}, 1), me = s.addRobot(ready(bot(name)), { x: 0, y: 0.01, z: -2.5 }), foe = s.addRobot(ready(P.frameRobot('low')), { x: 0, y: 0.01, z: 1 }, Math.PI), o = { foe, act: new Set(), top: 0, far: 0 };
    for (let i = 0; i < 20 * 120 && !foe.dead; i++) { pilot(s, me, foe); s.step(); for (const e of s.takeFx()) if (e.type === 'hold') o.act.add(e.act); const c = foe.main.body.worldCom(), v = foe.main.body.linvel(); o.top = Math.max(o.top, c.y); if (me.movers[0].fresh) o.far = Math.max(o.far, Math.hypot(v.x, v.z)); } assert.ok(used(o), `${name} ${o.top} ${o.far} ${[...o.act]}`);
  }
});
test('mechanisms combine: a grabber on a spinning motor, a drum on a piston, a piston on a hinge', () => {
  const r = P.frameRobot('long', 'Mix'), m = on(r, [P.make('motor')], { v: 0.4 }), h = P.attach(r, [P.make('hinge', { act: 'grab', key: 'KeyE' })], m.id, {}); P.attach(r, [P.make('arm', { p: { l: 0.4 } })], h.id, {});
  const p = on(r, [P.make('piston', { key: 'KeyQ', p: { h: 0.2 } })], { f: 2, v: 0 }, {}); r.items = r.items.filter((i) => i !== p); const q = on(r, [P.make('piston', { key: 'KeyQ', p: { h: 0.25 } })], { v: -0.6 }), a = P.attach(r, [P.make('axle', { p: { w: 0.3 } })], q.id, {}); P.attach(r, [P.make('drum', { p: { w: 0.16, r: 0.1 } })], a.id, {});
  const s = new Sim(RAPIER, {}, 1), me = s.addRobot(ready(r), { x: 0, y: 0.01, z: 0 }); for (let i = 0; i < 360; i++) { const t = i / 120; me.input = { f: 0, t: 0, up: 0, keys: new Set([...tap(t, 0.3), ...(t > 1 && t < 2 ? ['KeyE'] : []), ...tap(t, 1.5, 'KeyQ')]) }; s.step(); for (const x of me.pieces) assert.ok(Number.isFinite(x.body.translation().y)); } assert.ok(me.movers.every((d) => d.joint)); assert.ok(me.health > 0.8);
});
test('new parts survive saving and sharing, and made-up ones are cleaned', async () => {
  const all = [...plain(), tall('track')], back = await unpack(await pack(all)); back.forEach((r, n) => assert.equal(P.print(r), P.print(all[n]), r.name)); for (const r of all) assert.equal(P.print(P.restore(JSON.parse(JSON.stringify(r)))), P.print(r));
  const text = `ROBOT0.${Buffer.from(JSON.stringify([{ n: 'x', i: [{ type: 'frame' }, { type: 'hinge', on: 0, at: { s: 0, f: 5 }, act: 'constructor' }, { type: 'track', on: 0, at: { s: 0, f: 1 }, p: { l: 99 } }, { type: 'piston', on: 0, at: { s: 0, f: 5 }, key: 'nope' }] }])).toString('base64url')}`, [r] = await unpack(text); assert.equal(r.items[1].act, undefined); assert.equal(r.items[2].p.l, 1.8); assert.equal(r.items[3].key, 'Space');
});
// a code made before flippers, pistons and the rest existed (22 December 2026)
const OLD = 'ROBOT1.7ZdLj5swFIX_y107yOYdL7vtsosuRrMgxBQUXjJmpjMR_73CYIcJjzCkalOpO5SQ-DP3nOPD0xlyoPAtLIoSECRAn84g3koGFCIeZAwQBALouUFQlUkOFCMQSSrkRdZ-BUFaA4IySHIBNK_TFEEJ9AyvQAmCFCgxCIIYKDaIjyDiRXsjNkwEhyA8tZfYaRAUeffzBmmE15ixVCFAJReN5N_W7c9cE8EL0B02rAU-Xh8OjF8jZgnnBQcqeM16YC4RXdSSY4MoJrwWaPc3iOIk_8HGRE73iBSNt0BTiW5PkxPEhuX2w8Nug-DE3lq9lEHYLpoFP4G6zpgq4Nm8cnbO7aXTdsW93-_cUggeApYf20u_fxbWcDrsOHgWkfxy27Y74WJD7d1sEERpcRlPu7Q9WLpMAzExBncwBjyGcdeYCBv7noboUVgTSjikRXiaVYLhz0GsYyB2D-FpOSAQRSk_aq7V27E9t3RtvnyPE55uzZcb-vR6rr3KGHOQMeQxM8Z6uIxZJMoKUfDljMEG2TTCbnUySpaqZOwIlGCMgLMXoFGQVmxC9AG_S0LyeNIBaysN6ZhxJ2Jmxmi4V8zeuum0G5JW6aOPzYvVVOzZa3l2fwxIu_1rXoQnqb3f3Sew4Tl9pbAdFc32wO_Wxe_kgfzuP5zfF4lWdIruSOxgiL9SULIuyLsvAzW1pEYZ8KlSsdLr_baxP24U3oTVYxYch4XC7jfvu9vNZKqT1BwoWCTSTdaEvT-2Gj0N68M07uBR7cLSjvKn2g6-3Xbs5baz-kR3FNG47uiQ-VK_v_9PmH81YQZWHjdV2-xF7Wy1OTb2tnK6e3Wmk5sFZ3h2-vYdteZTrWYYO8ekCu-KOj7MF-wgEIyJWIbGIRGsS76JrJkx9tXbpDMxGNNZ5S5HedteepWpyuQ0H3nSopsjRlua67eC6XeX518';
test('robots and codes from before the new mechanisms still load unchanged and work', async () => {
  const back = await unpack(OLD); assert.deepEqual(back.map((r) => P.print(r)), [3857002557, 1482674866, 1280346690, 3386862408]);
  for (const r of back) { assert.deepEqual(P.restore(JSON.parse(JSON.stringify(r))).items.map((i) => i.p), r.items.map((i) => i.p)); assert.deepEqual(inspect(r).notes, [], r.name); const s = new Sim(RAPIER, {}, 1), me = s.addRobot(ready(r), { x: 0, y: 0.01, z: 0 }); for (let i = 0; i < 120; i++) s.step(); assert.equal(me.health, 1); assert.ok(me.movers.every((d) => d.act === 'swing')); }
});
test('a thrown or carried robot is hurt when it lands, a robot that just falls hardly is, and one throw has a limit', () => {
  const drop = (launched) => { const s = new Sim(RAPIER, {}, 1), foe = s.addRobot(ready(P.frameRobot('low')), { x: 0, y: 1.2, z: 0 }), me = s.addRobot(ready(bot('Flipper')), { x: 5, y: 0.01, z: 5 }), d = me.movers[0]; if (launched) { d.fresh = 0.1; d.throws = {}; s.launch({ piece: d.piece }, { piece: foe.main }); } for (let i = 0; i < 150; i++) s.step(); return foe.maxHp - foe.hp; };
  const fell = drop(false), thrown = drop(true); assert.ok(thrown > fell + 60, `${thrown} ${fell}`); assert.ok(thrown < fell + 400, `${thrown} ${fell}`);
});
test('the computer driver stays on its opponent instead of backing off or pushing nose to nose for ever', () => {
  for (const [a, b] of [['Lifter', 'Flipper'], ['Lifter', 'Pusher'], ['Upright saw', 'Drum']]) {
    const s = new Sim(RAPIER, {}, 1), A = s.addRobot(ready(bot(a)), { x: 0, y: 0.01, z: -4 }), B = s.addRobot(ready(bot(b)), { x: 0, y: 0.01, z: 4 }, Math.PI); for (const R of [A, B]) R.hp = R.maxHp *= 1000; let last = 0, quiet = 0;
    while (s.time < 40 && !A.dead && !B.dead) { pilot(s, A, B, { phase: 0 }); pilot(s, B, A, { phase: 1.7 }); s.step(); if (s.takeFx().some((e) => e.type === 'hit' && !e.own && e.robots[0] && e.robots[1])) last = s.time; quiet = Math.max(quiet, s.time - last); } assert.ok(quiet < 12, `${a} and ${b} did not touch each other for ${quiet.toFixed(0)} s`);
  }
});
