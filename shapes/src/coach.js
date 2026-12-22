// The computer opponent's head: which robots it brings and which one it sends in. How it drives is in pilot.js.
// It knows how the ready-built robots do against each other from test fights (matchups.js) and guesses for all others by their weapon.
import { roster, stock } from './roster.js';
import { ids, table } from './matchups.js';
import { WEAPONS, massOf, resolve, solidsOf } from './parts.js';
import { coreHealth } from './materials.js';
import { volume, random } from './geom.js';
import { now, spent, WINS, ROUNDS, TEAM } from './match.js';
import { needsOfStock } from './pieces.js';

// the kind of weapon a robot has, or null for one that only drives
const byAct = { grab: 'Grabber', crush: 'Crusher', flip: 'Flipper' };
export function kindOf(robot) {
  const own = roster.find((q) => q.id === robot.id); if (own) return own.kind;
  const has = (t) => robot.items.some((i) => i.type === t), hinge = robot.items.filter((i) => i.type === 'hinge'), act = hinge.find((i) => byAct[i.act]);
  if (act) return byAct[act.act];
  if (has('shell')) return 'Full-body spinner'; if (has('axle')) return 'Drum'; if (has('piston')) return 'Pusher';
  if (hinge.length) return hinge.some((i) => i.max > 80) ? 'Hammer' : 'Lifter'; // the pilot draws the same line between the two
  return has('motor') ? (has('disc') ? 'Saw' : 'Bar spinner') : null;
}
const mean = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0.5), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), stats = new Map();
const tough = (robot) => { const key = JSON.stringify(robot.items); if (!stats.has(key)) { const I = resolve(robot)[0]; stats.set(key, { hp: coreHealth(I.item.mat, solidsOf(I.item, I.T0).fixed.reduce((a, s) => a + volume(s.poly), 0)), kg: massOf(robot) }); } return stats.get(key); };
const rows = (robot) => { const n = ids.indexOf(robot.id); if (n >= 0) return [n]; const kind = kindOf(robot); return ids.map((id, i) => [roster.find((q) => q.id === id), i]).filter(([q]) => q && q.kind === kind).map(([, i]) => i); };
const PIT = 0.08; // robots that carry others gain about this much where there is a pit
// how likely a beats b, from 0 to 1
export function chance(a, b, arena = null) {
  const A = rows(a), B = rows(b); let p;
  if (!A.length || !B.length) p = A.length ? 0.85 : B.length ? 0.15 : 0.5; // no weapon at all
  else p = mean(A.flatMap((i) => B.filter((j) => i !== j).map((j) => table[i][j] / 100)));
  if (!ids.includes(a.id) || !ids.includes(b.id)) { const x = tough(a), y = tough(b); p += 0.12 * Math.log(x.hp / y.hp) + 0.1 * Math.log(x.kg / y.kg); }
  if (arena?.traps.some((t) => t.type === 'pit')) { const holds = (r) => ['Grabber', 'Crusher'].includes(kindOf(r)); p += PIT * (holds(a) - holds(b)); }
  return clamp(p, 0.05, 0.95);
}

const STALE = 0.3; // how much a team of only familiar faces counts against it, next to how well it covers the others
// three robots that together have an answer to most others, different every time
// owned: the pieces the player has; the computer then keeps to those, so a new player meets starter robots. guest: it also brings one robot with one piece more
// recent: ids of the robots it brought to the last matches, newest first; it would rather bring others
export function bringTeam(rnd = Math.random, arena = null, { owned = null, guest = false, recent = [] } = {}) {
  const extra = (r) => (owned ? needsOfStock(r.id).filter((p) => !owned.includes(p)).length : 0), most = guest ? 1 : 0;
  const all = roster.map((q) => stock(q.id)), pool = all.filter((r, i) => !roster[i].silly && extra(r) <= most), guests = pool.filter(extra).length > 0, odds = pool.map((a) => all.map((b) => (a.id === b.id ? 0.5 : chance(a, b, arena))));
  const draw = () => {
    const left = pool.map((_, i) => i), out = [], fits = (i) => (!extra(pool[i]) || !out.some((j) => extra(pool[j]))) && !out.some((j) => kindOf(pool[j]) === kindOf(pool[i])); if (guests) { const g = left.filter((i) => extra(pool[i])); out.push(g[Math.floor(rnd() * g.length)]); }
    while (out.length < TEAM) { const i = left.splice(Math.floor(rnd() * left.length), 1)[0]; if (fits(i)) out.push(i); } return out;
  };
  const cover = (t) => mean(roster.map((_, j) => Math.max(...t.map((i) => odds[i][j]))));
  const seen = (t) => mean(t.map((i) => { const n = recent.indexOf(pool[i].id); return n < 0 ? 0 : n < TEAM ? 1 : 0.5; })), worth = (t) => cover(t) - STALE * seen(t);
  return Array.from({ length: 6 }, draw).map((t) => [worth(t), t]).sort((a, b) => b[0] - a[0])[0][1].map((i) => pool[i]); // the best of a few, not the best there is
}

// Two picks at the same moment: how often to choose each row so the other side cannot profit from knowing it. Both sides keep answering what the other did so far
function mixed(M) {
  const n = M.length, k = M[0].length, a = Array(n).fill(0), b = Array(k).fill(0), rowSum = Array(n).fill(0), colSum = Array(k).fill(0); let i = 0;
  for (let t = 0; t < 600; t++) { a[i]++; for (let j = 0; j < k; j++) colSum[j] += M[i][j]; const j = colSum.indexOf(Math.min(...colSum)); b[j]++; for (let r = 0; r < n; r++) rowSum[r] += M[r][j]; i = rowSum.indexOf(Math.max(...rowSum)); }
  return { odds: a.map((v) => v / 600), value: (Math.min(...colSum) + Math.max(...rowSum)) / 1200 };
}

// Looks at every way the rest of the match can go and picks the robot with the best chance to win the match, not just this round.
// view: the match as this side may see it
export function choosePick(view, side, rnd = Math.random) {
  const other = 1 - side, mine = view.sides[side].robots, theirs = view.sides[other].robots, p = mine.map((a) => theirs.map((b) => chance(a, b, view.arena))), memo = new Map();
  // usedA, usedB: robots that won already, as positions in the team
  const value = (n, usedA, usedB) => {
    if (usedA.length >= WINS) return 1; if (usedB.length >= WINS) return 0; const key = `${n}|${[...usedA].sort()}|${[...usedB].sort()}`; if (memo.has(key)) return memo.get(key);
    const M = grid(n, usedA, usedB), secret = n === ROUNDS - 1, first = (view.seed + n) % 2 === side;
    const v = secret ? mixed(M.rows).value : first ? Math.max(...M.rows.map((r) => Math.min(...r))) : Math.min(...M.b.map((_, j) => Math.max(...M.rows.map((r) => r[j])))); memo.set(key, v); return v;
  };
  const grid = (n, usedA, usedB) => { const a = mine.map((_, i) => i).filter((i) => !usedA.includes(i)), b = theirs.map((_, j) => j).filter((j) => !usedB.includes(j)); return { a, b, rows: a.map((i) => b.map((j) => p[i][j] * value(n + 1, [...usedA, i], usedB) + (1 - p[i][j]) * value(n + 1, usedA, [...usedB, j]))) }; };
  const at = (s, team) => spent(view, s).map((id) => team.findIndex((r) => r.id === id)), n = view.rounds.length - 1, M = grid(n, at(side, mine), at(other, theirs)), shown = now(view).picks[other];
  if (now(view).secret) { let x = rnd(); const { odds } = mixed(M.rows), i = odds.findIndex((o) => (x -= o) < 0); return mine[M.a[i < 0 ? 0 : i]].id; }
  const j = shown === null ? -1 : M.b.findIndex((q) => theirs[q].id === shown), worth = M.rows.map((r) => (j < 0 ? Math.min(...r) : r[j])), good = M.a.filter((_, i) => worth[i] > Math.max(...worth) - 0.02);
  return mine[good[Math.floor(rnd() * good.length)]].id;
}
export const coach = (seed, wait = () => {}) => { const rnd = random(seed); return { choose: async (view, side) => { await wait(); return choosePick(view, side, rnd); } }; };
