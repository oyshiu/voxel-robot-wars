// Arena traps: what there is, how an arena is described, and what the traps do in a fight. Runs without a screen.
// An arena is { v, id, name, traps: [{ type, x, z, turn, when, every, power, size }] }. x and z are the middle in metres, turn counts quarter turns.
// Without an arena the simulator does not touch any of this, so the plain arena stays exactly as it was.
import { STEP, HALF } from './space.js';

export const GRID = 0.5, MOST = 16; // metres a trap snaps to; traps in one arena
export const STARTS = [{ x: 0, z: -6, yaw: 0 }, { x: 0, z: 6, yaw: Math.PI }], CLEAR = 1.25; // where robots begin in an arena with traps, and the metres around it that stay free
export const DEPTH = 1.2; // how deep a pit is
const OUT = -0.3; // a robot whose middle is this low has fallen in
const FLAP = 0.75; // how far a floor flipper opens, in radians
const BLADE = 0.5, SHOWS = 0.28, SPIN = 45; // floor saw: radius, how much sticks out, radians per second
const SPIKE = 0.45; // height of the spikes
const HEAT = 420, TICK = 0.25; // flames: damage energy per second on one robot, and how often it is dealt
const BURNS = { plastic: 2, rubber: 2 }; // some materials take more from fire

// w and l: the space it takes, across and along. when: the first one is what a new trap gets. times: seconds of warning, opening, staying open, closing, resting
// bite and most: how much of a hit counts as damage and the most one hit can do; pull: the hardest it can tug at a part
export const TRAPS = {
  pit: { name: 'Pit', note: 'Whoever falls in is out.', w: 2.5, l: 2.5, sizes: [2, 2.5, 3, 3.5], whens: ['open', 'time', 'button'], every: [15, 5, 60], times: [1, 0.9, Infinity, 0, 0] },
  flipper: { name: 'Floor flipper', note: 'Throws whatever stands on it the way the arrow points.', w: 1.5, l: 1.5, whens: ['touch', 'time', 'button'], every: [8, 4, 30], power: true, times: [0.3, 0.14, 0.5, 0.7, 2.5], bite: 0.1, most: 120, pull: 200 },
  spikes: { name: 'Spikes', note: 'Shoot up and tip robots over.', w: 1, l: 1, whens: ['touch', 'time', 'button'], every: [6, 4, 30], times: [0.3, 0.1, 1.2, 0.5, 1.5], bite: 0.5, most: 350, pull: 300 },
  flames: { name: 'Flames', note: 'Burn whoever is above them. Plastic and rubber burn faster.', w: 1, l: 1, whens: ['time', 'touch', 'button'], every: [6, 4, 30], times: [0.5, 0.15, 2, 0.25, 1.5] },
  saw: { name: 'Floor saw', note: 'Comes up from a slot and cuts into the underside.', w: 0.5, l: 1, whens: ['time', 'touch', 'button'], every: [7, 5, 30], times: [0.5, 0.35, 3, 0.4, 1.2], bite: 0.5, most: 14, pull: 250 },
  button: { name: 'Button', note: 'Drive over it to set off every trap that waits for the button.', w: 1, l: 1, whens: [], times: [0, 0.05, 0.5, 0.3, 3] },
};
export const WHENS = { open: 'Always open', touch: 'When touched', time: 'On a timer', button: 'By button' };

// ---------- describing an arena ----------
const uid = () => Math.random().toString(36).slice(2, 9), num = (v, a, b, or) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : or);
export const spanOf = (t) => { const T = TRAPS[t.type], w = t.size ?? T.w, l = t.size ?? T.l; return t.turn % 2 ? [l, w] : [w, l]; }; // how much of x and z it covers
export const snap = (t) => { const [w, l] = spanOf(t), to = (v, s) => { const m = HALF - s / 2; return Math.max(-m, Math.min(m, Math.round((v - s / 2) / GRID) * GRID + s / 2)); }; t.x = to(t.x, w); t.z = to(t.z, l); return t; };
export function makeTrap(type, o = {}) {
  const T = TRAPS[type], t = { type, x: num(o.x, -HALF, HALF, 0), z: num(o.z, -HALF, HALF, 0), turn: Math.round(num(o.turn, 0, 3, 0)) };
  if (T.sizes) t.size = T.sizes.includes(o.size) ? o.size : T.w; if (T.whens.length) t.when = T.whens.includes(o.when) ? o.when : T.whens[0];
  if (T.every) t.every = Math.round(num(o.every, T.every[1], T.every[2], T.every[0])); if (T.power) t.power = num(o.power, 0.7, 1.3, 1); return snap(t);
}
// why a trap cannot stand where it is, or null
export function blocked(t, traps) {
  const [w, l] = spanOf(t), e = 0.01;
  for (const s of STARTS) if (Math.hypot(Math.max(0, Math.abs(t.x - s.x) - w / 2), Math.max(0, Math.abs(t.z - s.z) - l / 2)) < CLEAR) return 'Robots start here';
  for (const o of traps) if (o !== t) { const [a, b] = spanOf(o); if (Math.abs(t.x - o.x) < (w + a) / 2 - e && Math.abs(t.z - o.z) < (l + b) / 2 - e) return `The ${TRAPS[o.type].name.toLowerCase()} is in the way`; }
  return null;
}
// reads an arena from anywhere (saved, or somebody's code) and leaves out what cannot be
export function cleanArena(o) {
  if (!Array.isArray(o?.traps)) return null; const traps = [];
  for (const i of o.traps.slice(0, 200)) { if (!i || !Object.hasOwn(TRAPS, i.type) || traps.length >= MOST) continue; const t = makeTrap(i.type, i); if (!blocked(t, traps)) traps.push(t); }
  return { v: 1, id: typeof o.id === 'string' && /^[\w-]{1,40}$/.test(o.id) ? o.id : uid(), name: (typeof o.name === 'string' && o.name.trim().slice(0, 24)) || 'Arena', traps };
}
export const newArena = (name, traps = []) => cleanArena({ name, traps });
// things worth telling the player about an arena
export function notes(a) {
  const waits = a.traps.some((t) => t.when === 'button'), has = a.traps.some((t) => t.type === 'button');
  return waits && !has ? ['Some traps wait for a button, but there is no button yet.'] : has && !waits ? ['The button does nothing yet. Set a trap to "By button".'] : [];
}
const T = (type, x, z, o) => ({ type, x, z, ...o });
export const READY = [
  { id: 'classic', name: 'The Classic', traps: [T('pit', 5.75, 2.25, { when: 'time', every: 20 }), T('flipper', 2.75, 2.25, { turn: 1 }), T('flames', -5.5, -2.5), T('flames', -4.5, -2.5), T('flames', -5.5, -3.5), T('flames', -4.5, -3.5), T('spikes', -4, 3), T('spikes', 4, -3), T('saw', -1.75, 0, {}), T('saw', 1.75, -1, {})] },
  { id: 'sawmill', name: 'Sawmill', traps: [...[-5.75, -2.75, 2.75, 5.75].map((x, i) => T('saw', x, i % 2 ? 1 : -1, { every: 7 + i })), ...[-4, 0, 4].map((z) => T('saw', z, 0, { turn: 1, when: 'touch' })), T('spikes', -6.5, 5), T('spikes', 6.5, -5), T('spikes', -6.5, -5), T('spikes', 6.5, 5)] },
  { id: 'trapdoor', name: 'Trapdoor', traps: [T('button', 0, 0), T('pit', -4.5, 0, { size: 3, when: 'button' }), T('pit', 4.5, 0, { size: 3, when: 'button' }), T('flipper', -4.25, 4.25, { turn: 2 }), T('flipper', 4.25, -4.25), T('flames', 6.5, 5.5), T('flames', -6.5, -5.5)] },
].map(cleanArena);

// ---------- in a fight ----------
const inside = (t, p, more = 0) => Math.abs(p.x - t.x) < t.hw + more && Math.abs(p.z - t.z) < t.hl + more;
export class Traps {
  // quiet: nothing goes off by itself (for the arena editor)
  constructor(sim, arena, quiet = false) {
    const R = sim.R; Object.assign(this, { sim, quiet, flat: [] });
    this.list = arena.traps.map((d, i) => {
      const [w, l] = spanOf(d), S = TRAPS[d.type], t = { ...d, S, hw: w / 2, hl: l / 2, a: 0, state: 'idle', clock: 0, next: S.every ? (d.type === 'pit' ? d.every : 2 + ((i * 1.7) % Math.max(1, d.every - 2))) : 0, times: [...S.times], angle: 0, robot: null, gone: false, parts: [], lin: { x: 0, y: 0, z: 0 }, ang: { x: 0, y: 0, z: 0 } };
      if (d.power) t.times[1] /= d.power; const q = (d.turn * Math.PI) / 2; t.q = { x: 0, y: Math.sin(q / 2), z: 0, w: Math.cos(q / 2) }; t.dir = { x: Math.sin(q), z: Math.cos(q) }; // dir: its front, the way a flipper throws
      t.velAt = (p) => { const x = p.x - t.o.x, y = p.y - t.o.y, z = p.z - t.o.z, { lin: v, ang: u } = t; return { x: v.x + u.y * z - u.z * y, y: v.y + u.z * x - u.x * z, z: v.z + u.x * y - u.y * x }; };
      return t;
    });
    this.pits = this.list.filter((t) => t.type === 'pit'); for (const t of this.list) this.build(t, R);
    for (const t of this.pits) if (t.when === 'open') { Object.assign(t, { state: 'up', a: 1, clock: 9 }); this.pose(t, true); } this.floor();
  }
  // with open pits the floor is one surface with holes in it (slabs side by side would trip up wheels at every seam), otherwise it stays one block
  floor() {
    const { sim } = this, R = sim.R, pits = this.pits.filter((p) => p.state === 'up'); if (this.ground) sim.world.removeCollider(this.ground, false); if (!pits.length) { this.ground = sim.slab(HALF + 1, 0.5, HALF + 1, 0, -0.5, 0, 1); return; }
    const E = HALF + 1, lines = (k, h) => [...new Set([-E, E, ...pits.flatMap((p) => [p[k] - p[h], p[k] + p[h]])])].sort((a, b) => a - b), xs = lines('x', 'hw'), zs = lines('z', 'hl'), at = new Map(), points = [], faces = [];
    const spot = (x, y, z) => { const k = `${x},${y},${z}`; if (!at.has(k)) { at.set(k, points.length / 3); points.push(x, y, z); } return at.get(k); }, face = (a, b, c, d) => faces.push(a, b, c, a, c, d);
    const hole = (i, k) => pits.some((p) => Math.abs((xs[i] + xs[i + 1]) / 2 - p.x) < p.hw && Math.abs((zs[k] + zs[k + 1]) / 2 - p.z) < p.hl), D = -DEPTH;
    for (let i = 0; i + 1 < xs.length; i++) for (let k = 0; k + 1 < zs.length; k++) {
      const [a, b, c, d] = [xs[i], xs[i + 1], zs[k], zs[k + 1]], y = hole(i, k) ? D : 0; face(spot(a, y, c), spot(a, y, d), spot(b, y, d), spot(b, y, c)); if (!y) continue;
      if (!hole(i - 1, k)) face(spot(a, D, c), spot(a, 0, c), spot(a, 0, d), spot(a, D, d)); if (!hole(i + 1, k)) face(spot(b, D, d), spot(b, 0, d), spot(b, 0, c), spot(b, D, c));
      if (!hole(i, k - 1)) face(spot(b, D, c), spot(b, 0, c), spot(a, 0, c), spot(a, D, c)); if (!hole(i, k + 1)) face(spot(a, D, d), spot(a, 0, d), spot(b, 0, d), spot(b, D, d));
    }
    this.ground = sim.world.createCollider(sim.solid(R.ColliderDesc.trimesh(new Float32Array(points), new Uint32Array(faces), R.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(1)));
    this.base ||= sim.slab(E, 0.25, E, 0, -DEPTH - 0.27, 0, 1); // in case something is pushed right through
  }
  build(t, R) {
    const { sim } = this, w = sim.world; if (t.type === 'flames' || t.type === 'button') return;
    t.o = { x: t.x, y: 0, z: t.z }; if (t.type === 'flipper') Object.assign(t.o, { x: t.x + t.dir.x * t.S.l / 2, z: t.z + t.dir.z * t.S.l / 2 });
    t.body = w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(t.o.x, t.o.y, t.o.z).setRotation(t.q)); const put = (d, grip) => { const c = w.createCollider(sim.solid(d.setFriction(grip)), t.body); if (t.type !== 'pit') { c.setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS); c.setContactForceEventThreshold(400); sim.owner.set(c.handle, { piece: t, mat: 'steel', trap: t.S }); } };
    if (t.type === 'pit') put(R.ColliderDesc.cuboid(t.hw, 0.1, t.hl).setTranslation(0, -0.1, 0), 1);
    if (t.type === 'flipper') { const W = t.S.w / 2 - 0.05, L = t.S.l - 0.05, y = -L * Math.sin(FLAP), z = -L * Math.cos(FLAP); put(R.ColliderDesc.convexHull(new Float32Array([-W, 0, 0, W, 0, 0, -W, 0, -L, W, 0, -L, -W, y, z, W, y, z])), 0.6); } // solid underneath, so nothing gets caught below when it closes
    if (t.type === 'spikes') for (const [x, z] of SPOTS) put(R.ColliderDesc.cone(SPIKE / 2, 0.08).setTranslation(x, SPIKE / 2, z), 0.4);
    if (t.type === 'saw') put(R.ColliderDesc.cylinder(0.035, BLADE).setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }), 0.7);
    this.pose(t, true); t.body.setEnabled(false);
  }
  pose(t, now = false) {
    if (!t.body) return; const a = t.a; let y = 0, q = t.q; const o = t.o, old = t.y ?? 0, was = t.turned ?? 0; t.turned = 0;
    if (t.type === 'pit') y = -a * (DEPTH - 0.02); else if (t.type === 'spikes') y = (a - 1) * (SPIKE + 0.02); else if (t.type === 'saw') { y = SHOWS - BLADE - (1 - a) * (SHOWS + 0.02); t.turned = t.angle; } else { y = -0.002; t.turned = a * FLAP; }
    if (t.turned) { const h = t.turned / 2, s = Math.sin(h), c = Math.cos(h); q = { x: t.q.w * s, y: t.q.y * c, z: -t.q.y * s, w: t.q.w * c }; }
    if (now) { t.body.setTranslation({ x: o.x, y, z: o.z }, true); t.body.setRotation(q, true); } else { t.body.setNextKinematicTranslation({ x: o.x, y, z: o.z }); t.body.setNextKinematicRotation(q); }
    t.o.y = t.y = y; t.lin = { x: 0, y: now ? 0 : (y - old) / STEP, z: 0 }; const r = now ? 0 : t.type === 'saw' ? SPIN : (t.turned - was) / STEP; t.ang = { x: t.dir.z * r, y: 0, z: -t.dir.x * r };
  }
  // sets a trap off, if it is ready
  fire(t) { if (t.state !== 'idle') return false; t.state = 'warn'; t.clock = 0; this.sim.fx.push({ type: 'trap', kind: t.type, state: 'warn', trap: t, p: { x: t.x, y: 0.1, z: t.z } }); return true; }
  press() { for (const t of this.list) if (t.when === 'button') this.fire(t); }
  on(t) { for (const R of this.sim.robots) { const c = R.main.body.worldCom(); if (c.y > 0.9 || c.y < OUT || Math.hypot(c.x - t.x, c.z - t.z) > 3.5) continue; if (inside(t, c, 0.1)) return R; for (const w of R.wheels) if (w.joint) { const p = w.piece.body.worldCom(); if (p.y < 0.6 && inside(t, p)) return R; } } return null; }
  step() {
    const { sim } = this;
    for (const t of this.list) {
      const [warn, rise, hold, fall, rest] = t.times; t.clock += STEP;
      if (t.state === 'idle' && !this.quiet) {
        if (t.when === 'time' && sim.time >= t.next) { this.fire(t); t.next = sim.time + Math.max(t.every, warn + rise + (t.type === 'pit' ? 0 : hold) + fall + rest); }
        else if ((t.when === 'touch' || t.type === 'button') && this.on(t)) this.fire(t);
      }
      if (t.state === 'idle') continue; const was = t.a;
      if (t.state === 'warn' && t.clock >= warn) { t.state = 'up'; t.clock = 0; if (t.type === 'button') this.press(); if (t.body) { this.pose(t, true); t.body.setEnabled(true); if (t.type === 'pit') this.floor(); if (t.type === 'flipper') { const R = this.on(t); if (R) R.flung = sim.time + 0.4; } } sim.fx.push({ type: 'trap', kind: t.type, state: 'up', trap: t, p: { x: t.x, y: 0.1, z: t.z } }); }
      if (t.state === 'up') { t.a = Math.min(1, t.clock / rise); if (t.type === 'flipper') t.a **= 1.4; if (t.clock > rise + hold) { t.state = 'down'; t.clock = 0; } }
      if (t.state === 'down') { t.a = Math.max(0, 1 - t.clock / fall); if (t.clock > fall) { t.state = 'rest'; t.clock = 0; t.body?.setEnabled(false); } }
      if (t.state === 'rest' && t.clock > rest) t.state = 'idle';
      if (t.type === 'saw' && t.a) t.angle = (t.angle + SPIN * STEP) % (Math.PI * 2);
      if (t.a || was) this.pose(t); if (t.type === 'pit' && t.a === 1 && t.body.isEnabled()) t.body.setEnabled(false); // it has reached the bottom
      if (t.type === 'flames' && t.a > 0.5 && Math.floor(t.clock / TICK) !== Math.floor((t.clock - STEP) / TICK)) this.burn(t);
    }
    if (this.pits.length) for (const R of sim.robots) if (!R.dead) { const c = R.main.body.worldCom(); if (c.y < OUT) { R.dead = true; sim.fx.push({ type: 'dead', robot: R, p: c, pit: true }); } }
  }
  burn(t) { // everything of a robot in the fire shares the heat, most goes to the core
    const { sim } = this, hot = new Map(), dirty = new Set();
    sim.world.intersectionsWithShape({ x: t.x, y: 0.5, z: t.z }, { x: 0, y: 0, z: 0, w: 1 }, new sim.R.Cuboid(t.hw * 0.85, 0.5, t.hl * 0.85), (c) => { const o = sim.owner.get(c.handle), R = o?.piece.robot; if (R) { if (!hot.has(R)) hot.set(R, []); hot.get(R).push(o); } return true; });
    for (const [R, l] of hot) for (const o of l) if (!o.piece.gone && o.piece.robot) sim.hurt(o, HEAT * TICK * sim.tune.damage * (BURNS[o.mat] || 1) * (o.part === R.core ? 0.6 : 0.6 / l.length), 0, { x: t.x, y: 0.1, z: t.z }, { x: 0, y: 0, z: 0 }, dirty);
    sim.tidy(dirty);
  }
}
export const SPOTS = [[0, 0], [-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]; // where the spikes of one cluster stand
export const SHAPE = { FLAP, BLADE, SHOWS, SPIKE };

// ---------- for the computer driver ----------
const wide = 0.75; // half a robot plus some room
const deadly = (t, time) => t.type === 'pit' && (t.state !== 'idle' || (t.when === 'time' && t.next - time < 2.5));
const risky = (t, time) => t.type !== 'button' && t.type !== 'pit' && (t.when === 'touch' ? t.state !== 'rest' : t.state === 'warn' || t.state === 'up' || (t.when === 'time' && t.next - time < 1));
// Where to head so the straight line there does not cross a trap. from: my middle, to: where I want to go
export function route(traps, from, to) {
  const time = traps.sim.time, dx = to.x - from.x, dz = to.z - from.z, L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L; let best = null;
  for (const t of traps.list) {
    const pit = deadly(t, time); if (!pit && !risky(t, time)) continue;
    const r = Math.hypot(t.hw, t.hl) * 0.9 + wide, x = t.x - from.x, z = t.z - from.z, along = x * ux + z * uz, off = x * uz - z * ux; // off > 0: the trap lies to the right of the line
    if (Math.hypot(t.x - to.x, t.z - to.z) < r && !(pit && inside(t, to))) continue; // the other robot is right beside it: worth it
    if (along < 0 || along > L + r || Math.abs(off) > r || (!pit && Math.hypot(x, z) < r)) continue;
    if (!best || along < best.along) best = { t, r, along, side: off > 0 ? 1 : -1 };
  }
  if (!best) return to; const { t, r } = best, lim = HALF - 0.9, way = (s) => ({ x: t.x - s * uz * (r + 0.25), z: t.z + s * ux * (r + 0.25) }), ok = (p) => Math.abs(p.x) < lim && Math.abs(p.z) < lim, a = way(best.side);
  return ok(a) ? a : way(-best.side);
}
// The pit a robot is about to drive into, if any
export function brink(traps, p, v) { const q = { x: p.x + v.x * 0.38, z: p.z + v.z * 0.38 }; return traps.pits.find((t) => deadly(t, traps.sim.time) && (inside(t, q, 0.45) || inside(t, p, 0.3))); }
export const openPit = (traps, p) => traps.pits.filter((t) => t.a > 0.5).sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
export const over = (t, p) => inside(t, p, -0.15);
