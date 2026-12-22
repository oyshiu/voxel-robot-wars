// Lets robots fight each other without a screen and shows who wins, to catch a part that is far too strong or too weak.
//   npm run fights                      the example robots against each other
//   npm run fights -- --weapons         every ready-made weapon, each on the same plain frame
//   npm run fights -- --weapons --wedge the same with a wedge on every open nose, as a careful player would build it
//   npm run fights -- --roster          the ready-built robots of the picker
//   npm run fights -- --only saw        only the fights of one of them
//   npm run fights -- --arena classic   on one of the ready-made arenas with traps (classic, sawmill, trapdoor)
//   npm run fights -- --fights 12 --time 90
//   npm run matchups                    the ready-built robots, and keeps the result for the computer opponent (shapes/src/matchups.js)
// The same command always gives the same fights. Ends with an error if a robot breaks the game or hurts itself.
import { fork } from 'node:child_process';
import fs from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../shapes/src/sim.js';
import { pilot } from '../shapes/src/pilot.js';
import { inspect } from '../shapes/src/check.js';
import { roster } from '../shapes/src/roster.js';
import { READY, STARTS } from '../shapes/src/traps.js';
import { examples, make, frameRobot, weaponFor, attach, toDef, WEAPONS, TOP } from '../shapes/src/parts.js';

export const plain = () => Object.entries(WEAPONS).map(([k, w]) => { const r = frameRobot('low', w.name), at = { s: 0, f: TOP, u: w.spot?.[0] ?? 0, v: w.spot?.[1] ?? 0 }; attach(r, weaponFor(r, k, at), r.items[0].id, at); return r; });
// weapons that already cover the nose, or that would hit a wedge there, go without
const COVERED = ['lifter', 'flipper', 'grabber', 'drum', 'shell'].map((k) => WEAPONS[k].name);
export const wedged = () => plain().map((r) => { if (!COVERED.includes(r.name)) attach(r, [make('wedge', { p: { w: 0.9, l: 0.3, h: 0.16 } })], r.items[0].id, { s: 0, f: 3, u: 0, v: 0.3 }); return r; });
const def = (r) => toDef(r, 0, inspect(r).movers);

// one fight, from as far apart as in a match; share = 1 won, 0 lost, in between by who is ahead when the time is up
export function fight(a, b, n = 0, time = 60, arena = null) {
  const s = new Sim(RAPIER, {}, n + 1, arena), [p, q] = arena ? (n % 2 ? [...STARTS].reverse() : STARTS) : [{ x: ((n % 3) - 1) * 0.4, z: -4, yaw: n * 0.35 }, { x: 0, z: 4, yaw: Math.PI + (n % 2 ? 0.2 : -0.12) * n }];
  const A = s.addRobot(def(a), { x: p.x, y: 0.01, z: p.z }, p.yaw), B = s.addRobot(def(b), { x: q.x, y: 0.01, z: q.z }, q.yaw); let end = null;
  while (!end && s.time < time) { pilot(s, A, B, { phase: n }); pilot(s, B, A, { phase: n * 1.7 + 1 }); s.step(); end = s.takeFx().find((e) => e.type === 'dead'); }
  const gap = A.health - B.health, out = { share: end ? +(end.robot === B) : Math.abs(gap) < 0.05 ? 0.5 : gap > 0 ? 0.75 : 0.25, time: s.time, how: !end ? 'time' : end.pit ? 'pit' : end.counted ? 'counted' : 'broke' }; s.destroy(); return out;
}
// alone in the arena with its weapons running: how much of its core and how many parts it loses by itself
export function alone(r, time = 4) {
  const s = new Sim(RAPIER, {}, 1), R = s.addRobot(def(r), { x: 0, y: 0.01, z: 0 }), own = [];
  while (s.time < time) { R.input.keys.clear(); for (const d of R.movers) if (d.type === 'motor' ? !d.on && s.time > 0.3 : s.time % 1.5 > 1.4) R.input.keys.add(d.bind); s.step(); own.push(...s.takeFx().filter((e) => e.own)); }
  const out = { health: R.health, lost: R.lost, own: own.length }; s.destroy(); return out;
}

const file = fileURLToPath(import.meta.url);
if (process.argv[1] === file) {
  const { values: o } = parseArgs({ options: { weapons: { type: 'boolean' }, wedge: { type: 'boolean' }, roster: { type: 'boolean' }, save: { type: 'boolean' }, only: { type: 'string' }, arena: { type: 'string' }, fights: { type: 'string', default: '8' }, time: { type: 'string', default: '60' } } }), list = o.roster ? roster.map((q) => q.build()) : o.weapons ? (o.wedge ? wedged() : plain()) : examples();
  const ground = o.arena ? READY.find((q) => q.id === o.arena) : null; if (o.arena && !ground) { console.error(`There is no arena "${o.arena}". There is: ${READY.map((q) => q.id).join(', ')}`); process.exit(1); }
  if (process.send) { await RAPIER.init(); process.on('message', ([a, b, n]) => { let r; try { r = b === null ? alone(list[a]) : fight(list[a], list[b], n, +o.time, ground); } catch (e) { r = { error: String(e) }; } process.send({ a, b, n, ...r }); }); process.send('ready'); }
  else {
    const jobs = [], done = [], picked = (r) => !o.only || r.name.toLowerCase().includes(o.only.toLowerCase());
    list.forEach((r, a) => { if (picked(r)) jobs.push([a, null, 0]); for (let b = a + 1; b < list.length; b++) if (picked(r) || picked(list[b])) for (let n = 0; n < +o.fights; n++) jobs.push([a, b, n]); });
    if (!jobs.length) { console.error(`Nothing is called "${o.only}". There is: ${list.map((r) => r.name).join(', ')}`); process.exit(1); }
    const total = jobs.length; await Promise.all(Array.from({ length: Math.min(total, availableParallelism()) }, () => new Promise((ok) => {
      const w = fork(file, process.argv.slice(2)); let job = null; w.on('message', (m) => { if (m !== 'ready') done.push(m); job = jobs.shift(); if (job) w.send(job); else w.disconnect(); });
      w.on('exit', (code) => { if (job && code) done.push({ a: job[0], b: job[1], error: 'the program stopped' }); ok(); });
    })));
    const wide = Math.max(...list.map((r) => r.name.length)) + 2, pct = (v) => (v === null ? '-' : `${Math.round(v * 100)}%`).padStart(wide), mean = (l) => (l.length ? l.reduce((x, y) => x + y, 0) / l.length : null); let bad = done.length < total;
    const against = (a, b) => mean(done.filter((d) => d.b !== null && !d.error && ((d.a === a && d.b === b) || (d.a === b && d.b === a))).map((d) => (d.a === a ? d.share : 1 - d.share)));
    console.log(`How often the robot on the left wins, or is ahead after ${o.time} s (${o.fights} fights each)\n`); console.log(''.padEnd(wide) + list.map((r) => r.name.padStart(wide)).join('') + 'overall'.padStart(wide));
    list.forEach((r, a) => { if (!picked(r)) return; const row = list.map((_, b) => (a === b ? null : against(a, b))), all = mean(row.filter((v) => v !== null)); console.log(r.name.padEnd(wide) + row.map(pct).join('') + pct(all) + (all > 0.7 ? '  too strong?' : all !== null && all < 0.3 ? '  too weak?' : '')); });
    console.log(''); for (const d of done) { if (d.error) { bad = true; console.log(`BROKEN  ${list[d.a].name}${d.b === null ? ' alone' : ` against ${list[d.b].name}, fight ${d.n ?? '?'}`}: ${d.error}`); } else if (d.b === null && (d.own || d.lost || d.health < 0.97)) { bad = true; console.log(`HURTS ITSELF  ${list[d.a].name}: hits itself ${d.own} times, loses ${d.lost} parts, core at ${Math.round(d.health * 100)}%`); } }
    if (o.save && o.roster && !o.only && !o.arena && !bad) fs.writeFileSync(new URL('../shapes/src/matchups.js', import.meta.url), `// How often each ready-built robot (row) beats each other one (column), in percent. Made by "npm run matchups"; run that again after tuning.\nexport const ids = ${JSON.stringify(roster.map((q) => q.id))};\nexport const table = [\n${list.map((_, a) => `  [${list.map((_, b) => (a === b ? 50 : Math.round(against(a, b) * 100))).join(', ')}],`).join('\n')}\n];\n`);
    const f = done.filter((d) => d.how); console.log(`${f.length} fights: ${f.filter((d) => d.how === 'broke').length} by breaking the core, ${f.filter((d) => d.how === 'counted').length} counted out, ${ground ? `${f.filter((d) => d.how === 'pit').length} in a pit, ` : ''}${f.filter((d) => d.how === 'time').length} ran out of time (average ${Math.round(mean(f.map((d) => d.time)) ?? 0)} s)`); process.exitCode = bad ? 1 : 0;
  }
}
