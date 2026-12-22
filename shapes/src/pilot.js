// Drives a robot by itself: comes at the other robot, uses its weapons, and gets back up after a flip.
import { STEP } from './sim.js';
const turnBy = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// fights: false = stands still for practice and always gets up again. phase: makes two pilots back off at different moments
export function pilot(sim, F, M, { fights = true, phase = 0 } = {}) {
  const I = F.input, B = F.main.body, r = B.rotation(), up = 1 - 2 * (r.x ** 2 + r.z ** 2), t = sim.time; F.upside = up < 0.4 ? (F.upside || 0) + STEP : 0; I.keys.clear(); I.lift = false;
  I.up = F.upside > 1.5 ? (fights ? 1 : 1.8) : 0; if (I.up && F.upside % 1.3 < 0.1) for (const q of F.movers) if (q.type === 'hinge') I.keys.add(q.bind); // weapons help to push off the floor
  if (!fights || F.dead) { I.f = I.t = 0; return; }
  const p = B.translation(), m = M.main.body.translation(), dx = m.x - p.x, dz = m.z - p.z, d = turnBy(Math.atan2(dx, dz) - Math.atan2(2 * (r.x * r.z + r.w * r.y), 1 - 2 * (r.x * r.x + r.y * r.y)));
  I.t = Math.max(-0.7, Math.min(0.7, d * 2)); I.f = Math.abs(d) < 0.6 ? (Math.sin(t * 1.8 + phase) > -0.4 ? 0.8 : -0.8) : 0;
  // a hammer waits until the other robot is under its head, the rest goes off whenever it is close
  const gap = Math.hypot(dx, dz), ready = (q) => (q.max > 1.4 ? gap < q.pivot[2] + q.radius + 0.4 && Math.abs(d) < 0.4 && t % 0.1 < 0.05 : gap < 1.7 && Math.abs(d) < 0.6 && t % 0.7 < 0.1);
  for (const q of F.movers) if (q.type === 'motor' ? !q.on && t > 0.5 : !I.up && ready(q)) I.keys.add(q.bind);
}
