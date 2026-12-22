// Grabbers and crushers: a hinge that closes while its key is down, takes hold of the other robot, and (a crusher) bites into it.
import { STEP } from './sim.js';

const HOLD = { grab: 6, crush: 4 }; // seconds a jaw can hold on before it has to open again
const REST = 1.2; // how long it then stays open
const BITE = 130, EVERY = 0.3; // damage energy of each bite of a crusher, and the seconds between them
const DEEPER = 0.25; // each next bite without letting go is this much stronger
const THROUGH = 2.5; // the point goes through armour more easily than through a core
const AIR = 0.03; // a bite needs something this close to the point
const SLIP = 0.14; // pulled this far apart, the jaw loses its hold
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }), len = (a) => Math.hypot(a.x, a.y, a.z), conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
const times = (a, b) => ({ x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x, z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z });

export function letGo(sim, d) { const h = d.hold; if (!h) return; d.hold = null; if (!h.piece.gone && !d.piece.gone) sim.world.removeImpulseJoint(h.joint, true); }
// every jaw that holds this piece, or is this piece, lets go of it (it is about to disappear or come off)
export function forget(sim, piece) { for (const R of sim.robots) for (const d of R.movers) if (d.hold && (d.hold.piece === piece || d.piece === piece)) letGo(sim, d); }

export function jaw(sim, R, d, down) { // returns whether it is closing
  const J = d.joint, crush = d.act === 'crush'; d.tired = Math.max(0, (d.tired || 0) - STEP);
  if (d.hold && (!down || (d.hold.time += STEP) > HOLD[d.act] || lost(d))) { if (down) d.tired = REST; letGo(sim, d); }
  const close = down && !d.tired; if (!down) d.halt = Infinity;
  const grip = close ? 0.8 : 0; if (grip !== d.grip) { d.grip = grip; sim.grip(d, grip); }
  if (close && !d.hold && d.a > 0.06) seize(sim, R, d);
  if (d.hold && crush) bite(sim, d);
  const goal = close ? Math.min(d.max, d.halt) : 0, T = sim.tune.power;
  // a full hold only needs to keep what it has, or the robot would lift itself off its own wheels
  J.setMotorMaxForce((d.hold ? 500 : close ? 1500 : 900) * T); J.configureMotorVelocity(d.hold ? (crush ? 0.5 : 0) : Math.max(-3, Math.min(crush ? 4 : 6, (goal - d.a) * 14)), 1500);
  return close;
}
function lost(d) { const h = d.hold; return h.piece.gone || (h.part && !h.piece.parts.includes(h.part)) || len(sub(d.piece.at(h.mine), h.piece.at(h.at))) > SLIP; }
function seize(sim, R, d) {
  for (const h of d.piece.handles) {
    const c = sim.world.getCollider(h); let found = null; if (!c) continue;
    sim.world.contactPairsWith(c, (o) => {
      const w = sim.owner.get(o.handle), S = w?.piece.robot; if (found || !S || S === R) return;
      sim.world.contactPair(c, o, (m, flipped) => { for (let i = 0; i < m.numContacts() && !found; i++) if (m.contactDist(i) < 0.01) { const k = flipped ? o : c, q = k.rotation(), p = m.localContactPoint1(i), t = k.translation(), u = turn(q, p); found = { w, p: { x: t.x + u.x, y: t.y + u.y, z: t.z + u.z } }; } });
    });
    if (!found) continue;
    const { piece, part } = found.w, mine = d.piece.local(found.p), at = piece.local(found.p), { JointData } = sim.R;
    // a grabber holds the other robot stiffly so it can be carried, a crusher pins it on one point
    const data = d.act === 'grab' ? JointData.fixed(mine, { x: 0, y: 0, z: 0, w: 1 }, at, times(conj(piece.body.rotation()), d.piece.body.rotation())) : JointData.spherical(mine, at);
    d.throws = {}; d.hold = { piece, part, mine, at, time: 0, bites: 0, joint: sim.world.createImpulseJoint(data, d.piece.body, piece.body, true) }; sim.fx.push({ type: 'hold', robot: R, foe: piece.robot, act: d.act, p: found.p }); return;
  }
}
const turn = (q, v) => { const u = times(times(q, { ...v, w: 0 }), conj(q)); return { x: u.x, y: u.y, z: u.z }; };
function bite(sim, d) {
  const h = d.hold, n = Math.floor(h.time / EVERY); if (n <= h.bites) return; h.bites = n;
  const p = h.piece.at(h.at), gone = Math.min(...h.piece.handles.map((k) => len(sub(sim.world.getCollider(k).projectPoint(p, true).point, p)))) > AIR;
  if (gone) { letGo(sim, d); return; } // what it held has crumbled away, so it closes again on what is left
  const S = h.piece.robot, E = BITE * (1 + DEEPER * (n - 1)) * sim.tune.damage * (h.part && !h.part.core ? THROUGH : 1), dirty = new Set();
  sim.hurt({ piece: h.piece, part: h.part }, E, 0, p, { x: 0, y: -3, z: 0 }, dirty); sim.fx.push({ type: 'hit', p, e: E, soft: false, robots: [d.piece.robot, S] }); sim.tidy(dirty);
}
