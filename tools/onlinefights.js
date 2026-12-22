// The fights of tools/online.mjs. Gets bundled, so exactly the same code runs in Node and in a browser.
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../shapes/src/sim.js';
import { pilot } from '../shapes/src/pilot.js';
import { inspect } from '../shapes/src/check.js';
import { roster } from '../shapes/src/roster.js';
import { toDef } from '../shapes/src/parts.js';
import { READY, STARTS } from '../shapes/src/traps.js';
import { PLAIN_STARTS } from '../shapes/src/match.js';
import { random } from '../shapes/src/geom.js';
import { Lockstep, FRAME } from './lockstep.js';

const N = roster.length, REST = { f: 0, t: 0, keys: [], lift: false, up: 0 }, GROUNDS = [null, 'classic', null, 'sawmill', null, 'trapdoor'];
const def = (i) => { const r = roster[i].build(); return toDef(r, 0, inspect(r).movers); };
function setup(n) {
  const a = n % N, b = (n + 7) % N, arena = READY.find((q) => q.id === GROUNDS[n % GROUNDS.length]) || null, s = new Sim(RAPIER, {}, n + 1, arena);
  [a, b].forEach((i, k) => { const p = (arena ? STARTS : PLAIN_STARTS)[k]; s.addRobot(def(i), { x: p.x, y: 0.01, z: p.z }, p.yaw); }); return { s, name: `${roster[a].name} against ${roster[b].name}, ${arena?.name || 'plain arena'}` };
}
const give = (s, pair) => s.robots.forEach((R, i) => { R.input = { ...pair[i], keys: new Set(pair[i].keys) }; });
// what the computer driver would press now, rounded to what a message carries
function press(s, side) {
  const R = s.robots[side], was = R.input; R.input = { f: 0, t: 0, lift: false, keys: new Set(), up: 0 }; pilot(s, R, s.robots[1 - side], { phase: side * 1.7 });
  const { f, t, keys, lift, up } = R.input, round = (v) => Math.round(v * 8) / 8; R.input = was; return { f: round(f), t: round(t), keys: [...keys].sort(), lift: !!lift, up: round(up || 0) };
}
// one number for everything that matters in a fight, down to the last digit
const f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer);
function mark(s) {
  let h = 2166136261; const add = (v) => { f64[0] = v; for (const u of u32) { h = Math.imul(h ^ u, 16777619); h ^= h >>> 13; } };
  for (const p of s.pieces) { const b = p.body; for (const v of [b.translation(), b.rotation(), b.linvel(), b.angvel()]) for (const k in v) add(v[k]); for (const q of p.parts) for (const c of q.state) add(c.hp); }
  for (const R of s.robots) { add(R.hp); add(+R.dead); add(R.lost); add(R.count); } return h >>> 0;
}
const step = (s) => { s.step(); s.step(); s.takeFx(); };

export const init = () => RAPIER.init(), count = N;
// a fight with the given controls, or with the computer driving when there are none yet. Returns the marks of every half second
export function replay(n, secs, log = null) {
  const { s, name } = setup(n), marks = [], out = log || [];
  for (let i = 0; i < secs * 60; i++) { if (!log) out.push([press(s, 0), press(s, 1)]); give(s, out[i]); step(s); if (i % 30 === 29) marks.push(mark(s)); }
  s.destroy(); return { name, marks, log: out };
}
// two copies of one fight; each drives its own robot and only hears the other over a pretend connection. line: { ms, jitter, loss }
export function apart(n, secs, line, delay = 8) {
  const r = random(n + 1), wires = [[], []], two = [setup(n), setup(n)], marks = [[], []]; let now = 0;
  const ends = two.map(({ s }, side) => new Lockstep({ side, delay, rest: REST, sense: () => press(s, side), send: (m) => { if (r() >= line.loss) wires[1 - side].push([now + line.ms + r() * line.jitter, m]); }, advance: (pair, i) => { give(s, pair); step(s); if (i % 30 === 29) marks[side].push(mark(s)); } }));
  for (; now < secs * 1000; now += FRAME) ends.forEach((e, i) => { const here = wires[i].filter((w) => w[0] <= now); wires[i] = wires[i].filter((w) => w[0] > now); for (const w of here) e.receive(w[1]); e.tick(now); });
  two.forEach((t) => t.s.destroy()); return { name: two[0].name, marks, waits: ends[0].waits };
}
