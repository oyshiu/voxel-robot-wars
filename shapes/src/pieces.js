// Pieces a player earns by playing matches, and what a robot needs from them. Plain rules without screens or storage, so a server can run them later.
// The workshop never asks for a piece: everything can be built and test driven there. Only a match does.
// A piece opens another kind of robot instead of making parts stronger, so a new player with the starter parts can still win.
import { WEAPONS, make } from './parts.js';
import { MATERIALS } from './materials.js';
import { roster } from './roster.js';
import { random } from './geom.js';

const BIG_WHEEL = 0.2; // radius in metres up to which a wheel is a starter part
const CLAWS = ['crush', 'grab'];
// has: does this part need the piece? show: what its picture shows. claw: the part is moved by a crusher or a grabber, which bring their own metal
const act = (name) => (i) => i.type === 'hinge' && i.act === name, metal = (mat) => ({ has: (i, claw) => i.mat === mat && !claw, show: () => [make('block', { mat, p: { w: 0.4, l: 0.3, h: 0.2 } })] });
const weapon = (id, has, name = WEAPONS[id].name, note = WEAPONS[id].note.split('. ')[0].replace(/\.?$/, '.')) => ({ id, name, note, weapon: true, has, show: () => WEAPONS[id].make() });
export const PIECES = [
  weapon('drum', (i) => i.type === 'axle' || i.type === 'drum', 'Drum', 'Throws upwards. Comes with the axle motor.'),
  weapon('shell', (i) => i.type === 'shell'),
  weapon('pusher', (i) => i.type === 'piston', 'Pusher', 'Punches others away. Comes with the piston.'),
  weapon('flipper', act('flip')),
  weapon('crusher', act('crush')),
  weapon('grabber', act('grab')),
  { id: 'tracks', name: 'Tracks', note: 'Push harder than wheels, but are slower.', has: (i) => i.type === 'track', show: () => [make('track')] },
  { id: 'bigwheels', name: 'Big wheels', note: 'Wheels taller than the robot also drive upside down.', has: (i) => i.type === 'wheel' && i.p.r > BIG_WHEEL + 1e-6, show: () => [make('wheel', { p: { r: 0.3, w: 0.18 } })] },
  { id: 'titanium', name: MATERIALS.titanium.name, note: 'Lighter than steel, but not as tough.', ...metal('titanium') },
  { id: 'hard', name: MATERIALS.hard.name, note: 'Hits harder than steel, but it is brittle.', ...metal('hard') },
];
export const piece = (id) => PIECES.find((p) => p.id === id);

// the ids of the pieces a robot (or any list of parts) is made with; an empty list means starter parts only
export function needsOf({ items }) {
  const by = new Map(items.map((i) => [i.id, i])), claw = (i) => { for (let q = by.get(i.on), n = 0; q && n < items.length; q = by.get(q.on), n++) if (CLAWS.includes(q.act)) return true; return false; };
  return PIECES.filter((p) => items.some((i) => p.has(i, claw(i)))).map((p) => p.id);
}
export const lacks = (robot, owned) => needsOf(robot).filter((id) => !owned.includes(id));
const stockNeeds = new Map(roster.map((q) => [q.id, needsOf(q.build())]));
export const needsOfStock = (id) => stockNeeds.get(id);
// the ready-built robots that become free to use when this piece joins the others
export const opens = (id, owned) => roster.filter((q) => { const n = stockNeeds.get(q.id).filter((x) => !owned.includes(x)); return n.length === 1 && n[0] === id; }).map((q) => q.name);

// ---------- progress ----------
export const PRICE = 2, WIN = 2, LOSS = 1, CHOICES = 3; // points: a won match is worth a piece, a lost one half a piece, walking out nothing
// robots: what the player had built before there were pieces. Everything in them is theirs, so those robots stay usable
export const newProgress = (robots = []) => { const owned = PIECES.map((p) => p.id).filter((id) => robots.some((r) => needsOf(r).includes(id))); return { v: 1, owned, gifts: [...owned], points: 0, offer: null, last: null }; };
export function cleanProgress(o) { // reads saved progress; null if there is none
  if (!o || !Array.isArray(o.owned)) return null; const known = (l) => PIECES.map((p) => p.id).filter((id) => Array.isArray(l) && l.includes(id)), owned = known(o.owned), offer = known(o.offer).filter((id) => !owned.includes(id));
  return { v: 1, owned, gifts: known(o.gifts), points: Number.isInteger(o.points) ? Math.max(0, Math.min(99, o.points)) : 0, offer: offer.length ? offer.slice(0, CHOICES) : null, last: typeof o.last === 'string' ? o.last : null };
}
const locked = (p) => PIECES.filter((q) => !p.owned.includes(q.id)).map((q) => q.id);
const seedOf = (t) => { let h = 5381; for (const c of t) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h; };
// Turns points into a choice of pieces. The same match always offers the same ones, so reloading the page does not deal again.
// shown: pieces the other side fought with; one of them comes first, so you can win what you just beat
function deal(p, shown = []) {
  const left = locked(p); if (!left.length) { p.points = 0; p.offer = null; return p; } if (p.offer || p.points < PRICE) return p;
  const rnd = random(seedOf(`${p.last}/${p.owned.length}`)), mixed = left.map((id) => [rnd(), id]).sort((a, b) => a[0] - b[0]).map(([, id]) => id);
  const first = mixed.find((id) => shown.includes(id)) ?? mixed.find((id) => piece(id).weapon) ?? mixed[0]; p.points -= PRICE; p.offer = [first, ...mixed.filter((id) => id !== first)].slice(0, CHOICES); return p;
}
// what a finished match gives this side: { progress, gain }. result is summary() of match.js. A match only counts once, a practice match never
export function settle(progress, result, side = 0) {
  if (result.practice || result.id === progress.last || result.left === side) return { progress, gain: 0 }; const gain = result.winner === side ? WIN : LOSS;
  return { progress: deal({ ...progress, last: result.id, points: progress.points + gain }, result.sides[1 - side].robots.flatMap((r) => r.pieces)), gain };
}
export function take(progress, id) { if (!progress.offer?.includes(id)) throw new Error('that piece is not on offer'); return deal({ ...progress, owned: [...progress.owned, id], offer: null }); }

// ---------- the player's own collection ----------
// store: { read(): text or null, write(text) }. robots: () => the robots the player had saved, asked only when there is no progress yet
export function collection(store, robots) {
  const read = () => { try { return cleanProgress(JSON.parse(store.read())); } catch { return null; } }; let p = read();
  const put = (next) => { p = next; try { store.write(JSON.stringify(p)); } catch { /* storage may be blocked */ } }; if (!p) put(newProgress(robots()));
  const fresh = () => { p = read() || p; }; // another tab may have played too
  return {
    get owned() { return p.owned; }, get gifts() { return p.gifts; }, get offer() { return p.offer; }, get points() { return p.points; }, get started() { return p.last !== null; }, get done() { return !locked(p).length; },
    lacks: (robot) => lacks(robot, p.owned),
    // why a robot may not enter a match, or null
    why(robot) { const n = lacks(robot, p.owned); return n.length ? `${robot.name} uses parts you have not earned yet: ${names(n)}` : null; },
    finish(result) { fresh(); const r = settle(p, result); put(r.progress); return r.gain; },
    take(id) { fresh(); if (p.offer?.includes(id)) put(take(p, id)); },
  };
}
export const names = (ids) => { const l = ids.map((id) => piece(id).name.toLowerCase()); return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] || ''; };
