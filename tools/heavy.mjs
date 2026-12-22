// The heaviest fight we plan for: two full robots at the weight limit, each with two weapons and armour all around.
import { inspect } from '../shapes/src/check.js';
import { frameRobot, weaponFor, attach, make, toDef, TOP } from '../shapes/src/parts.js';

export function heavy(name, weapons) {
  const r = frameRobot('long', name), f = r.items[0].id, on = (list, at) => attach(r, list, f, { s: 0, u: 0, v: 0, ...at });
  for (const [k, u, v] of weapons) { const at = { s: 0, f: TOP, u, v }; attach(r, weaponFor(r, k, at), f, at); }
  for (const side of [0, 1]) on([make('plate', { mat: 'steel', p: { w: 1.1, l: 0.2, h: 0.03 } })], { f: side, v: 0.4 });
  on([make('plate', { mat: 'steel', p: { w: 0.7, l: 0.2, h: 0.03 } })], { f: 4, v: 0.4 }); on([make('wedge', { p: { w: 0.8, l: 0.35, h: 0.28 } })], { f: 3, v: 0.6 });
  for (const u of [-0.85, 0.85]) on([make('spike', { tilt: 0 })], { f: 4, u, v: 0.3 });
  return r;
}
export const pair = () => [heavy('Heavy A', [['hammer', -0.45, -0.2], ['saw', 0.4, 0.5]]), heavy('Heavy B', [['saw', -0.4, 0.5], ['saw', 0.4, 0.5]])];
export const ready = (r) => toDef(r, 0, inspect(r).movers);
