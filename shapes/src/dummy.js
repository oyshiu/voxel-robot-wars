// The crash dummy. Metres; +z is forward, y = 0 is the floor.
import { prism, box, cone, place, flipX, bevel, shatter, volume } from './geom.js';
import { MATERIALS } from './materials.js';

let seed = 1;
// hold = impulse (kg m/s) in one hit that rips the whole part off its mounts; vital parts never come off; the core is what a robot lives on
const part = (name, mat, color, poly, { chunks = 6, hold = 330, bev = 0.012, vital = false, core = false, extra = 1, deco = [], on = 'Body' } = {}) => ({ name, mat, color, poly, look: bevel(poly, bev), chunks: shatter(poly, chunks, seed++), mass: volume(poly) * MATERIALS[mat].density, hold, vital, core, extra, deco, group: 0, key: name, on });
const both = (name, mat, color, poly, o = {}) => [part(`Left ${name}`, mat, color, poly, o), part(`Right ${name}`, mat, color, flipX(poly), { ...o, deco: (o.deco || []).map((d) => ({ ...d, poly: flipX(d.poly) })) })];
const strip = (w, h, d, at, color, glow = false) => ({ poly: bevel(place(box(w, h, d), at), 0.004), color, glow });

const WHITE = 0xd9dce0, DARK = 0x33373e, YELLOW = 0xe7b416, CYAN = 0x39b8ff, GREY = 0x59606b;
export function dummy() {
  seed = 50;
  const hull = prism([[-0.62, 0.085], [-0.66, 0.2], [-0.56, 0.36], [0.56, 0.36], [0.66, 0.2], [0.62, 0.085]], -0.42, 0.42);
  const side = place(box(0.05, 0.38, 1.02), { x: 0.67, y: 0.31, rz: 20 });
  return {
    name: 'Crash dummy', glow: CYAN,
    movers: [],
    parts: [
      part('Body', 'alu', DARK, hull, { vital: true, core: true, chunks: 10, deco: [strip(0.5, 0.03, 0.012, { y: 0.29, z: 0.612, rx: -32 }, CYAN, true), strip(0.5, 0.03, 0.012, { y: 0.29, z: -0.612, rx: 32 }, CYAN, true)] }),
      ...both('side plate', 'alu', WHITE, side, { chunks: 7, hold: 260 }),
      ...both('mount', 'steel', GREY, prism([[-0.09, 0.29], [-0.09, 0.36], [0.09, 0.36], [0.09, 0.29]], 0.4, 0.64), { chunks: 1, hold: 900 }),
      part('Front bumper', 'plastic', YELLOW, prism([[0.64, 0.1], [0.64, 0.24], [0.74, 0.21], [0.74, 0.12]], -0.5, 0.5), { chunks: 7, hold: 300 }),
      part('Rear bumper', 'plastic', YELLOW, prism([[-0.64, 0.1], [-0.64, 0.24], [-0.74, 0.21], [-0.74, 0.12]], -0.5, 0.5), { chunks: 7, hold: 300 }),
      part('Turret', 'plastic', WHITE, place(cone(0.27, 0.2, 0.2, 8), { y: 0.46 }), { chunks: 8, hold: 260 }),
      part('Turret cap', 'alu', GREY, place(cone(0.12, 0.08, 0.07, 8), { y: 0.595 }), { chunks: 3, hold: 160, on: 'Turret' }),
    ],
    wheels: [[0.38, 1], [0.38, -1], [-0.38, 1], [-0.38, -1]].map(([z, s]) => ({ x: s * 0.52, y: 0.19, z, r: 0.19, w: 0.15, mass: 4, group: 0, on: 'Body', key: `w${s}${z}` })),
  };
}
