// Drives a robot by itself: comes at the other robot, uses each of its weapons the way it is meant to be used, and gets back up after a flip.
import { STEP, HALF } from './sim.js';
import { route, brink, openPit, over } from './traps.js';
const PATIENCE = 3, ANYWAY = 2; // seconds a robot runs away with a slow weapon, and then attacks anyway before it runs again
const PRESS = 1.4, BACK = 0.6, ROUND = 1.3; // seconds it pushes without getting anywhere, then backs off, then comes round the side
const SLAM = 0.7; // seconds it backs away from a wall to run into it once more with what it holds
const turnBy = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const jaws = (q) => q.act === 'grab' || q.act === 'crush';
// fights: false = stands still for practice and always gets up again. phase: makes two pilots back off at different moments
export function pilot(sim, F, M, { fights = true, phase = 0 } = {}) {
  if (F.back === undefined) Object.assign(F, { back: -9, side: Math.sin(phase * 5 + 1) > 0 ? 1 : -1, press: 0, seen: M.hp, slam: 0 });
  const I = F.input, B = F.main.body, r = B.rotation(), up = 1 - 2 * (r.x ** 2 + r.z ** 2), t = sim.time, drives = up < -0.5 && F.grounded >= 2; // robots with big wheels or tracks just carry on upside down
  F.upside = up < 0.4 && !(fights && drives) ? (F.upside || 0) + STEP : 0; I.keys.clear(); I.lift = false;
  I.up = F.upside > 1.5 ? (fights ? 1 : 1.8) : 0; if (I.up && F.upside % 1.3 < 0.1) for (const q of F.movers) if (q.type !== 'motor') I.keys.add(q.bind); // weapons help to push off the floor
  if (!fights || F.dead) { I.f = I.t = 0; return; }
  const p = B.translation(), m = M.main.body.translation(), gap = Math.hypot(m.x - p.x, m.z - p.z), v = B.linvel(), speed = Math.hypot(v.x, v.z), aside = t > F.back && t < F.back + ROUND && gap > 0.5 ? (F.side * 1.7) / gap : 0; // coming round: it steers for a spot beside the other robot
  const dx = m.x - p.x + (m.z - p.z) * aside, dz = m.z - p.z - (m.x - p.x) * aside, face = Math.atan2(2 * (r.x * r.z + r.w * r.y), 1 - 2 * (r.x * r.x + r.y * r.y)), d = turnBy(Math.atan2(dx, dz) - face);
  I.t = Math.max(-0.7, Math.min(0.7, d * 2)); I.f = Math.abs(d) < 0.6 ? 0.8 : 0;
  // stays on the other robot while that does damage or brings it closer. Else it backs off and tries the other side
  const closing = ((F.gap ?? gap) - gap) / STEP > 0.6; F.gap = gap; if (!(M.hp > F.seen - M.maxHp * 0.01)) { F.seen = M.hp; F.press = 0; }
  F.press = t > F.back + ROUND && !closing && (gap < 3 || speed < 0.3) ? F.press + STEP : Math.max(0, F.press - STEP * 2);
  if (F.press > PRESS * (1 + 0.35 * Math.sin(phase * 2.3 + t))) { F.press = 0; F.seen = M.hp; F.back = t + BACK; F.side = -F.side; } if (t < F.back) I.f = -0.8;
  const slow = F.movers.some((q) => q.type === 'motor' && q.joint && !q.jammed && sim.rate(q) < sim.top(q) * 0.45);
  F.wait = slow ? ((F.wait || 0) + STEP) % (PATIENCE + ANYWAY) : 0;
  if (slow && gap < 4 && F.wait < PATIENCE && t > 1) { // a spinner that was stopped keeps clear until it is up to speed again: away from the other robot, along the walls, whichever end is in front
    const wall = (x) => -Math.sign(x) * Math.max(0, Math.abs(x) - HALF + 3) * 0.8, go = turnBy(Math.atan2((p.x - m.x) / (gap || 1) + wall(p.x), (p.z - m.z) / (gap || 1) + wall(p.z)) - face), ahead = Math.abs(go) < Math.PI / 2;
    I.t = clamp((ahead ? go : turnBy(go + Math.PI)) * 2, 0.7); I.f = ahead ? 1 : -1; F.press = 0;
  }
  const held = F.movers.some((q) => q.joint && q.hold), holds = F.movers.some((q) => q.joint && q.act === 'grab'), off = Math.abs(d);
  const ready = (q) => {
    if (jaws(q)) { if (!q.hold && !q.tired && off < 0.45 && gap < q.ahead + 0.35 && t > (q.shut || 0) + 0.6) q.shut = t + 0.7; return !!q.hold || t < (q.shut || 0); } // snaps shut, holds on if it caught something, else opens and tries again
    if (q.type === 'slide') return gap < q.ahead + q.reach * 0.6 + 0.4 && off < 0.4 && t % 0.2 < 0.1; // punches just before it touches
    if (q.act === 'flip') return q.gas >= 1 && gap < 1.45 && off < 0.45 && t % 0.1 < 0.05; // one good throw, so it waits until it is well underneath
    if (q.max > 1.4) return gap < q.pivot[2] + q.radius + 0.4 && off < 0.4 && t % 0.1 < 0.05; // a hammer waits until the other robot is under its head
    return !holds && gap < 1.7 && off < 0.6 && t % 0.7 < 0.1; // a lifter that belongs to a grabber waits for the grab
  };
  for (const q of F.movers) if (q.joint && (q.type === 'motor' ? !q.on && t > 0.5 : !I.up && ready(q))) I.keys.add(q.bind);
  if (held) { // got it: pick it up and run it into the wall, again and again
    I.lift = true; I.t *= 0.3; F.press = 0; F.carry = (F.carry || 0) + STEP; if (holds && F.carry > 1.2 && speed < 0.4 && t > F.slam + 0.5) F.slam = t + SLAM; I.f = t < F.slam ? -0.8 : 0.8;
  } else if (F.carry) { if (F.carry > 1) F.back = t + BACK * 1.5; F.carry = 0; } // let go: takes a new run
  if (sim.traps) mind(sim, F, M, face, held);
}
// the arena has traps: drive round them, carry what it holds to an open pit, and never go over the edge
function mind(sim, F, M, face, held) {
  const I = F.input, B = F.main.body, p = B.worldCom(), m = M.main.body.worldCom(), pit = openPit(sim.traps, p), turn = (to) => turnBy(Math.atan2(to.x - p.x, to.z - p.z) - face);
  if (held && pit) { if (over(pit, m)) for (const q of F.movers) if (q.hold) { q.tired = 1; I.keys.delete(q.bind); } I.t = clamp(turn(pit) * 2, 0.6); I.f = Math.abs(turn(pit)) < 0.8 ? 0.8 : 0.3; }
  else if (!held) { const way = route(sim.traps, p, m); if (way !== m) { const d = turn(way); I.t = clamp(d * 2, 0.8); I.f = Math.abs(d) < 0.7 ? 0.8 : 0; } }
  const edge = brink(sim.traps, p, B.linvel()); if (edge) { const d = turn(edge); I.f = Math.abs(d) < Math.PI / 2 ? -1 : 1; I.t = clamp(Math.sin(d) * (Math.abs(d) < Math.PI / 2 ? -1 : 1), 0.4); } // away from the edge first
}
const clamp = (v, most) => Math.max(-most, Math.min(most, v));
