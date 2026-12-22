// The rules of a match, and nothing else: no screens, no keys, no computer opponent. Two sides (0 and 1) bring three robots each.
// First to win two rounds. In rounds 1 and 2 one side picks and the other answers; round 3 is picked in secret. A robot that won a round is done.
// A match is plain data, so it can be saved or sent. The same picks and results in the same order always give the same match.
import { inspect } from './check.js';
import { LIMIT, rolls } from './parts.js';
import { COUNT } from './sim.js';
import { needsOf } from './pieces.js';

export const TEAM = 3, ROUNDS = 3, WINS = 2;
export const TIME = 90; // seconds a round lasts before it goes to points
export const PLAIN_STARTS = [{ x: 0, z: -4, yaw: 0 }, { x: 0, z: 4, yaw: Math.PI }]; // the same distance for both; arenas with traps have their own

// why a robot may not enter, or null
export function unfit(robot) {
  const c = inspect(robot);
  if (c.mass > LIMIT) return `${robot.name} is over ${LIMIT} kg`;
  return c.list.filter((i) => rolls(i.item)).length < 2 ? `${robot.name} cannot drive` : null;
}

// teams: [{ name, robots }, { name, robots }]. arena: one with traps, or null. practice: nothing to earn, so any robot may enter
export function newMatch(teams, { arena = null, seed = Math.floor(Math.random() * 1e9), practice = false } = {}) {
  for (const t of teams) if (t.robots.length !== TEAM || new Set(t.robots.map((r) => r.id)).size !== TEAM) throw new Error(`a team is ${TEAM} different robots`);
  const m = { v: 1, id: `m${seed.toString(36)}`, seed, arena, practice, sides: JSON.parse(JSON.stringify(teams.map(({ name, robots }) => ({ name, robots })))), rounds: [], winner: null, left: null };
  open(m); return m;
}
function open(m) { const n = m.rounds.length; m.rounds.push({ first: (m.seed + n) % 2, secret: n === ROUNDS - 1, picks: [null, null], result: null }); }

export const now = (m) => m.rounds[m.rounds.length - 1];
export const score = (m) => [0, 1].map((s) => m.rounds.filter((r) => r.result?.winner === s).length);
export const robotOf = (m, side, id) => m.sides[side].robots.find((r) => r.id === id);
export const spent = (m, side) => m.rounds.filter((r) => r.result?.winner === side).map((r) => r.picks[side]); // robots that already won
export const free = (m, side) => m.sides[side].robots.filter((r) => !spent(m, side).includes(r.id));
// the sides that have to pick right now: one after the other, both at once in the secret round, nobody during a fight
export function turns(m) {
  if (m.winner !== null) return [];
  const { first, secret, picks } = now(m), open = [first, 1 - first].filter((s) => picks[s] === null);
  return secret ? open : open.slice(0, 1);
}
export function pick(m, side, id) {
  if (!turns(m).includes(side)) throw new Error('not your turn');
  if (!free(m, side).some((r) => r.id === id)) throw new Error('that robot cannot be picked');
  now(m).picks[side] = id;
}
// what one side may know: in the secret round the other pick only shows as "made" (true) until both are in
export function seen(m, side) {
  const v = JSON.parse(JSON.stringify(m)), r = now(v);
  if (r.secret && r.picks[side] === null && r.picks[1 - side] !== null) r.picks[1 - side] = true;
  return v;
}
// result: what judge() says
export function report(m, result) {
  const r = now(m); if (m.winner !== null || r.result || r.picks.includes(null)) throw new Error('there is no fight to report');
  r.result = result; const won = score(m).findIndex((n) => n >= WINS);
  if (won >= 0) m.winner = won; else open(m);
}
export function leave(m, side) { if (m.winner === null) { m.left = side; m.winner = 1 - side; } }
export const fightSeed = (m) => m.seed + m.rounds.length;

// The referee: call it after every step with the two robots of the simulator, side 0 first. Says nothing while the fight is on.
export function judge(A, B, time, limit = TIME) {
  if (!A.dead && !B.dead && time < limit) return null;
  const how = (R) => (R.hp <= 0 ? 'broke' : R.count >= COUNT ? 'counted' : 'pit'), out = { time, health: [A.health, B.health] };
  if (A.dead !== B.dead) return { winner: A.dead ? 1 : 0, how: how(A.dead ? A : B), ...out };
  // time is up, or both went out in the same instant: more core left, then fewer parts lost, then the lighter robot
  const gap = A.health - B.health, winner = Math.abs(gap) > 0.01 ? +(gap < 0) : A.lost !== B.lost ? +(A.lost > B.lost) : +(A.mass > B.mass);
  return { winner, how: 'points', ...out };
}

// What a finished match hands on, for example to give out pieces
export const summary = (m) => ({
  id: m.id, practice: m.practice, arena: m.arena && { id: m.arena.id, name: m.arena.name }, winner: m.winner, left: m.left, score: score(m),
  sides: m.sides.map((s) => ({ name: s.name, robots: s.robots.map((r) => ({ id: r.id, name: r.name, pieces: needsOf(r) })) })),
  rounds: m.rounds.filter((r) => r.result).map((r) => ({ first: r.secret ? null : r.first, robots: r.picks, ...r.result })),
});

// Plays a whole match. players: two of { choose(view, side) => robot id }, now or later: a person, the computer, or somebody far away.
// fight(match) => what judge() said. on: { change(match) }. gone: a promise that gives the side that walks out
export async function play(m, players, fight, { change = () => {}, gone = new Promise(() => {}) } = {}) {
  const out = gone.then((side) => { leave(m, side); return true; }), or = async (p) => (await Promise.race([p.then(() => false), out])) || m.left !== null;
  while (m.winner === null) {
    for (let t = turns(m); t.length; t = turns(m)) { change(m); if (await or(Promise.all(t.map(async (s) => { const id = await players[s].choose(seen(m, s), s); if (m.left === null) { pick(m, s, id); change(m); } })))) return summary(m); }
    let result; if (await or(Promise.resolve(fight(m)).then((r) => { result = r; }))) return summary(m);
    report(m, result);
  }
  change(m); return summary(m);
}
