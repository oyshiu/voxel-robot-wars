// The two test robots, described by a few numbers so they can be reshaped. Metres; +z is forward, y = 0 is the floor.
import { prism, box, cone, place, flipX, bevel, shatter, volume } from './geom.js';

// kg per cubic metre of outer shape (parts are hollow), energy to break a chunk (J), hardness and grip
export const MATERIALS = {
  alu: { density: 190, tough: 420, hard: 1, grip: 0.4, metal: 0.55, rough: 0.42 },
  steel: { density: 420, tough: 1500, hard: 2.6, grip: 0.14, metal: 0.8, rough: 0.3 },
  plastic: { density: 75, tough: 170, hard: 0.45, grip: 0.35, metal: 0, rough: 0.55 },
  rubber: { density: 260, tough: 900, hard: 0.3, grip: 1, metal: 0, rough: 0.95 },
};
let seed = 1;
// hold = impulse (kg m/s) in one hit that rips the whole part off its mounts; vital parts never come off
const part = (name, mat, color, poly, { chunks = 6, hold = 330, bev = 0.012, vital = false, extra = 1, deco = [] } = {}) => ({ name, mat, color, poly, look: bevel(poly, bev), chunks: shatter(poly, vital ? 1 : chunks, seed++), mass: volume(poly) * MATERIALS[mat].density, hold, vital, extra, deco });
const both = (name, mat, color, poly, o = {}) => [part(`Left ${name}`, mat, color, poly, o), part(`Right ${name}`, mat, color, flipX(poly), { ...o, deco: (o.deco || []).map((d) => ({ ...d, poly: flipX(d.poly) })) })];
const strip = (w, h, d, at, color, glow = false) => ({ poly: bevel(place(box(w, h, d), at), 0.004), color, glow });

const WHITE = 0xd9dce0, DARK = 0x33373e, STEEL = 0x8b939e, YELLOW = 0xe7b416, CYAN = 0x39b8ff, GREY = 0x59606b;
export const SHAPE = { length: 0.6, width: 1.1, height: 0.24 }; // the nose, set by the sliders

export function lifter(shape = {}) {
  seed = 1;
  const { length: L, width: W, height: H } = { ...SHAPE, ...shape }, z0 = 0.56, w = W / 2, y0 = 0.012;
  const hull = prism([[-0.68, 0.12], [-0.62, 0.26], [-0.1, 0.285], [0.3, 0.25], [0.53, 0.14], [0.53, 0.06], [-0.6, 0.06]], -0.4, 0.4, (z, y) => (y > 0.2 ? 0.05 : 0));
  // the fender is a flat top and a sloped front, because every part has to be a simple solid
  const top = prism([[-0.66, 0.38], [-0.62, 0.42], [0.4, 0.42], [0.4, 0.38]], 0.4, 0.64), slope = prism([[0.4, 0.38], [0.4, 0.42], [0.62, 0.26], [0.6, 0.23]], 0.4, 0.64);
  const pivot = { y: 0.36, z: -0.42 };
  const rail = prism([[-0.5, 0.33], [-0.46, 0.42], [-0.34, 0.43], [z0 + 0.04, H + 0.06], [z0 + 0.04, H]], 0.16, 0.25);
  // the nose is a true wedge: 5 mm at the tip, almost touching the floor
  const nose = prism([[z0, y0], [z0, H + 0.03], [z0 + 0.05, H + 0.02], [z0 + L, y0 + 0.005], [z0 + L, y0]], -w, w, (z) => Math.max(0, (z - z0) / L) * 0.05);
  const slopeDeg = (Math.atan2(H + 0.015 - y0, L - 0.05) * 180) / Math.PI, mark = (x) => strip(0.05, 0.006, L * 0.62, { x, y: y0 + (H + 0.02) * 0.5 + 0.004, z: z0 + 0.05 + (L - 0.05) * 0.5, rx: slopeDeg }, YELLOW);
  return {
    name: 'Lifter', glow: YELLOW,
    body: [
      part('Body', 'alu', DARK, hull, { vital: true, deco: [strip(0.22, 0.02, 0.012, { y: 0.2, z: -0.648, rx: -24 }, YELLOW, true), strip(0.012, 0.03, 0.5, { x: 0.388, y: 0.17, z: -0.05 }, YELLOW, true), strip(0.012, 0.03, 0.5, { x: -0.388, y: 0.17, z: -0.05 }, YELLOW, true)] }),
      ...both('fender', 'alu', WHITE, top, { chunks: 5, hold: 260 }),
      ...both('fender front', 'alu', WHITE, slope, { chunks: 3, hold: 210 }),
      part('Rear plate', 'steel', STEEL, prism([[-0.74, 0.09], [-0.7, 0.09], [-0.64, 0.29], [-0.67, 0.29]], -0.5, 0.5), { chunks: 5, hold: 420 }),
    ],
    wheels: [[0.36, 1], [0.36, -1], [-0.42, 1], [-0.42, -1]].map(([z, s]) => ({ x: s * 0.53, y: 0.175, z, r: 0.175, w: 0.17 })),
    arm: { pivot, max: 1.15, parts: [
      part('Nose', 'steel', STEEL, nose, { chunks: 7, hold: 2600, extra: 3, bev: 0.008, deco: [mark(-w * 0.62), mark(w * 0.62)] }),
      ...both('lift arm', 'steel', YELLOW, rail, { chunks: 3, hold: 2600, extra: 3 }),
      part('Hinge', 'steel', DARK, place(cone(0.05, 0.05, 0.62, 8), { rz: 90, y: 0.38, z: -0.42 }), { vital: true, bev: 0.004 }),
    ] },
  };
}

export function dummy() {
  seed = 50;
  const hull = prism([[-0.62, 0.085], [-0.66, 0.2], [-0.56, 0.36], [0.56, 0.36], [0.66, 0.2], [0.62, 0.085]], -0.42, 0.42);
  const side = place(box(0.05, 0.3, 1.02), { x: 0.68, y: 0.27, rz: 22 });
  return {
    name: 'Crash dummy', glow: CYAN,
    body: [
      part('Body', 'alu', DARK, hull, { vital: true, deco: [strip(0.5, 0.03, 0.012, { y: 0.29, z: 0.612, rx: -32 }, CYAN, true), strip(0.5, 0.03, 0.012, { y: 0.29, z: -0.612, rx: 32 }, CYAN, true)] }),
      ...both('side plate', 'alu', WHITE, side, { chunks: 7, hold: 260 }),
      ...both('mount', 'steel', GREY, prism([[-0.09, 0.29], [-0.09, 0.36], [0.09, 0.36], [0.09, 0.29]], 0.4, 0.64), { chunks: 1, hold: 900 }),
      part('Front bumper', 'plastic', YELLOW, prism([[0.64, 0.1], [0.64, 0.24], [0.74, 0.21], [0.74, 0.12]], -0.5, 0.5), { chunks: 7, hold: 300 }),
      part('Rear bumper', 'plastic', YELLOW, prism([[-0.64, 0.1], [-0.64, 0.24], [-0.74, 0.21], [-0.74, 0.12]], -0.5, 0.5), { chunks: 7, hold: 300 }),
      part('Turret', 'plastic', WHITE, place(cone(0.27, 0.2, 0.2, 8), { y: 0.46 }), { chunks: 8, hold: 260 }),
      part('Turret cap', 'alu', GREY, place(cone(0.12, 0.08, 0.07, 8), { y: 0.595 }), { chunks: 3, hold: 160 }),
    ],
    wheels: [[0.38, 1], [0.38, -1], [-0.38, 1], [-0.38, -1]].map(([z, s]) => ({ x: s * 0.52, y: 0.19, z, r: 0.19, w: 0.15 })),
    arm: null,
  };
}
export const massOf = (d) => [...d.body, ...(d.arm?.parts || [])].reduce((m, p) => m + p.mass, 0) + d.wheels.length * 4;
