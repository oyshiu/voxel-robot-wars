// What a robot is made of. A robot is a tree of items: every item sits on a face of another one, so stretching or
// tilting something carries along whatever is mounted on it. Nothing here draws or simulates.
// Local space of an item: y points out of the surface it sits on, z is "forward" (or up on a wall), x is sideways.
import { prism, box, cone, place, slab, outward, bevel, shatter, volume, normalOf, compose, apply, turnVec, invert, turnX, turnY, move, MIRROR, mirrored, transform } from './geom.js';
import { MATERIALS } from './materials.js';
import { cleanLivery } from './livery.js';

export const LIMIT = 200;
export const KEYS = { Space: 'Space', KeyE: 'E', KeyQ: 'Q', KeyG: 'G' };
export const PAINTS = [null, 0xe7b416, 0xe0532f, 0x2f7fe0, 0x3a9c5f, 0xd9dce0, 0x8a55c8, 0x33373e];
const D = Math.PI / 180;
// [start, min, max, step]; fill = how solid the part is compared with a hollow body
const len = (v, a, b, s = 0.05) => [v, a, b, s];
// what a hinge does when its key is pressed
export const ACTS = {
  swing: { name: 'Swing', note: 'Tap to swing, hold F to lift slowly.' },
  flip: { name: 'Flip', note: 'Throws with a burst of gas, then needs a few seconds to refill.' },
  crush: { name: 'Crush', note: 'Hold to close. Bites deeper the longer it holds on.' },
  grab: { name: 'Grab', note: 'Hold to close and keep hold of the other robot.' },
};
export const TYPES = {
  frame: {
    name: 'Frame', mat: 'alu', color: 0x3a3f47, fill: 1, chunks: 10, vital: true, core: true,
    params: { w: len(0.8, 0.5, 1.4), l: len(1.2, 0.6, 1.8), h: len(0.22, 0.12, 0.5, 0.02), front: len(0.2, 0, 0.6), back: len(0.05, 0, 0.4) },
    labels: { w: 'Width', l: 'Length', h: 'Height', front: 'Front slope', back: 'Back slope' },
    solids: (p) => [{ poly: prism([[-p.l / 2, 0], [p.l / 2, 0], [p.l / 2, p.h * 0.35], [p.l / 2 - p.front, p.h], [-p.l / 2 + p.back, p.h], [-p.l / 2, p.h * 0.35]], -p.w / 2, p.w / 2) }],
    handles: (p) => [['w', [p.w / 2, p.h / 2, 0], [1, 0, 0], 2], ['w', [-p.w / 2, p.h / 2, 0], [-1, 0, 0], 2], ['l', [0, p.h * 0.18, p.l / 2], [0, 0, 1], 2], ['l', [0, p.h * 0.18, -p.l / 2], [0, 0, -1], 2], ['h', [0, p.h, 0], [0, 1, 0], 1], ['front', [p.w * 0.3, p.h, p.l / 2 - p.front], [0, 0, -1], 1], ['back', [p.w * 0.3, p.h, -p.l / 2 + p.back], [0, 0, 1], 1]],
  },
  wheel: { name: 'Wheel', cat: 'move', mat: 'rubber', color: 0xe7b416, params: { r: len(0.17, 0.1, 0.32, 0.01), w: len(0.15, 0.06, 0.3, 0.01) }, labels: { r: 'Size', w: 'Width' }, solids: () => [], handles: (p) => [['w', [0, p.w + 0.03, 0], [0, 1, 0], 1], ['r', [0, p.w / 2, p.r], [0, 0, 1], 1]] },
  track: { // a belt round a row of rollers; the rollers do the driving
    name: 'Track', cat: 'move', mat: 'rubber', color: 0x24272b, fill: 0.35, chunks: 6, strong: 5, extra: 2, note: 'Pushes harder than wheels but is slower. If it is taller than the frame it also drives upside down.', params: { l: len(1.1, 0.5, 1.8), r: len(0.17, 0.1, 0.36, 0.01), w: len(0.16, 0.08, 0.3, 0.01) }, labels: { l: 'Length', r: 'Size', w: 'Width' },
    solids: (p) => [{ mat: 'rubber', color: 0x24272b, poly: belt(p, 0.014) }],
    handles: (p) => [['l', [p.l / 2, p.w / 2, 0], [1, 0, 0], 2], ['l', [-p.l / 2, p.w / 2, 0], [-1, 0, 0], 2], ['r', [0, p.w / 2, p.r], [0, 0, 1], 1], ['w', [0, p.w + 0.03, 0], [0, 1, 0], 1]],
  },
  motor: {
    name: 'Motor', move: 'motor', cat: 'move', mat: 'steel', color: 0x59606b, chunks: 1, spin: true, tilt: true, note: 'Spins whatever sits on it.', params: { r: len(0.11, 0.07, 0.2, 0.01) }, labels: { r: 'Size' }, mass: (p) => 9 * (p.r / 0.11) ** 2,
    solids: (p) => [{ poly: at(cone(p.r, p.r * 0.92, 0.07, 10), 0, 0.035, 0) }], plate: (p) => [{ poly: at(cone(p.r * 0.72, p.r * 0.72, 0.03, 6), 0, 0.085, 0), color: 0xe7b416 }], mount: () => [0, 0.1, 0], pivot: () => [0, 0.08, 0], axis: [0, 1, 0],
    handles: (p) => [['r', [p.r, 0.035, 0], [1, 0, 0], 1]],
  },
  axle: {
    name: 'Axle motor', move: 'motor', cap: 90, cat: 'move', mat: 'steel', color: 0x59606b, chunks: 1, spin: true, tilt: true, note: 'Spins end over end, for drums and upright bars.', params: { w: len(0.5, 0.16, 1.2), h: len(0.2, 0.08, 0.5, 0.02), r: len(0.05, 0.04, 0.09, 0.01) }, labels: { w: 'Width', h: 'Height', r: 'Motor size' }, mass: (p) => 2 + p.w * 4 + p.h * 8 + (p.r / 0.05) ** 2 * 4,
    solids: (p) => [-p.w / 2, p.w / 2 - 0.05].map((x) => ({ poly: prism([[-0.05 - p.h * 0.15, 0], [0.05 + p.h * 0.15, 0], [p.r, p.h + p.r * 0.7], [p.r * 0.5, p.h + p.r], [-p.r * 0.5, p.h + p.r], [-p.r, p.h + p.r * 0.7]], x, x + 0.05) })),
    plate: (p) => [{ poly: at(place(cone(0.03, 0.03, p.w + 0.03, 8), { rz: 90 }), 0, p.h, 0), color: 0xe7b416 }], mount: (p) => [0, p.h, 0], pivot: (p) => [0, p.h, 0], axis: [-1, 0, 0], torque: (p) => 210 * (p.r / 0.05) ** 2,
    handles: (p) => [['w', [p.w / 2 + 0.01, p.h, 0], [1, 0, 0], 2], ['w', [-p.w / 2 - 0.01, p.h, 0], [-1, 0, 0], 2], ['h', [p.w / 2 - 0.02, p.h + p.r, 0], [0, 1, 0], 1]],
  },
  piston: {
    name: 'Piston', move: 'slide', cat: 'move', mat: 'steel', color: 0x59606b, chunks: 1, spin: true, tilt: true, note: 'Punches out whatever sits on it. Tap to punch, hold F to push slowly.', params: { h: len(0.4, 0.15, 1), r: len(0.06, 0.04, 0.12, 0.01) }, labels: { h: 'Length', r: 'Size' }, mass: (p) => 4 + 26 * p.h * (p.r / 0.06) ** 2 * 0.6,
    solids: (p) => [{ poly: at(cone(p.r, p.r, p.h, 10), 0, p.h / 2, 0) }], plate: (p) => [{ poly: at(cone(p.r * 0.5, p.r * 0.5, p.h, 8), 0, p.h / 2 + 0.01, 0), color: 0xc9ced6 }, { poly: at(cone(p.r * 0.9, p.r * 0.9, 0.03, 8), 0, p.h + 0.025, 0), color: 0xe7b416 }], mount: (p) => [0, p.h + 0.04, 0], pivot: (p) => [0, p.h, 0], axis: [0, 1, 0], reach: (p) => p.h * 0.85,
    handles: (p) => [['h', [0, p.h + 0.04, 0], [0, 1, 0], 1], ['r', [p.r, p.h / 2, 0], [1, 0, 0], 1]],
  },
  hinge: {
    name: 'Hinge', move: 'hinge', cat: 'move', mat: 'steel', color: 0x59606b, chunks: 1, spin: true, tilt: true, note: 'Swings whatever sits on it, for lifters and hammers.', params: { w: len(0.3, 0.12, 0.9), h: len(0.06, 0.06, 0.4, 0.02) }, labels: { w: 'Width', h: 'Height' }, mass: (p) => 4 + p.w * 8 + p.h * 12,
    solids: (p) => [-p.w / 2, p.w / 2 - 0.035].map((x) => ({ poly: prism([[-0.07 - p.h * 0.2, 0], [0.07 + p.h * 0.2, 0], [0.035, p.h + 0.02], [-0.035, p.h + 0.02]], x, x + 0.035) })),
    plate: (p) => [{ poly: at(place(cone(0.034, 0.034, p.w + 0.02, 8), { rz: 90 }), 0, p.h, 0), color: 0xe7b416 }, { poly: prism([[-0.045, p.h], [0.045, p.h], [0.045, p.h + 0.04], [-0.045, p.h + 0.04]], -p.w / 2 + 0.045, p.w / 2 - 0.045), color: 0xe7b416 }], mount: (p) => [0, p.h + 0.04, 0], pivot: (p) => [0, p.h, 0], axis: [-1, 0, 0],
    handles: (p) => [['w', [p.w / 2 + 0.01, p.h, 0], [1, 0, 0], 2], ['w', [-p.w / 2 - 0.01, p.h, 0], [-1, 0, 0], 2], ['h', [p.w / 2 - 0.02, p.h + 0.04, 0], [0, 1, 0], 1]],
  },
  bar: {
    name: 'Bar', cat: 'weapon', mat: 'steel', color: 0x9aa2ad, fill: 5, chunks: 5, extra: 2.5, strong: 5, spin: true, tilt: true, params: { l: len(1, 0.2, 1.8), w: len(0.14, 0.05, 0.3, 0.01), h: len(0.05, 0.03, 0.2, 0.01), end: len(0.6, 0.2, 1, 0.1) }, labels: { l: 'Length', w: 'Width', h: 'Thickness', end: 'Pointed ends' }, percent: 'end',
    solids: (p) => { const a = p.l / 2, b = p.w / 2, c = b * p.end; return [{ poly: slab([[-a, -c], [-a, c], [-a * 0.3, b], [a * 0.3, b], [a, c], [a, -c], [a * 0.3, -b], [-a * 0.3, -b]], 0, p.h) }]; },
    handles: (p) => [['l', [p.l / 2, p.h / 2, 0], [1, 0, 0], 2], ['l', [-p.l / 2, p.h / 2, 0], [-1, 0, 0], 2], ['w', [0, p.h / 2, p.w / 2], [0, 0, 1], 2], ['h', [0, p.h, 0], [0, 1, 0], 1]],
  },
  disc: {
    name: 'Disc', cat: 'weapon', mat: 'steel', color: 0x9aa2ad, fill: 4, chunks: 6, extra: 2.5, strong: 5, spin: true, tilt: true, params: { r: len(0.26, 0.1, 0.55, 0.01), h: len(0.05, 0.03, 0.5, 0.01), teeth: [3, 0, 8, 1], bite: len(0.07, 0.03, 0.16, 0.01) }, labels: { r: 'Radius', h: 'Thickness', teeth: 'Teeth', bite: 'Tooth size' },
    solids: (p) => [{ poly: at(cone(p.r, p.r, p.h, 16), 0, p.h / 2, 0) }, ...Array.from({ length: p.teeth }, (_, i) => ({ name: 'Tooth', mat: 'steel', color: 0xc9ced6, poly: place(slab([[-0.02, -p.bite * 0.7], [p.bite, -p.bite * 0.25], [p.bite, p.bite * 0.35], [-0.02, p.bite * 0.7]].map(([x, z]) => [x + p.r - 0.01, z]), -0.004, p.h + 0.004), { ry: (i * 360) / p.teeth }) }))],
    handles: (p) => [['r', [p.r, p.h / 2, 0], [1, 0, 0], 1], ['h', [0, p.h, 0], [0, 1, 0], 1]],
  },
  drum: {
    name: 'Drum', cat: 'weapon', mat: 'steel', color: 0x9aa2ad, fill: 2, chunks: 5, extra: 2.5, strong: 6, spin: true, tilt: true, note: 'Goes between the arms of an axle motor.', params: { w: len(0.36, 0.08, 1.05, 0.02), r: len(0.14, 0.06, 0.35, 0.01), teeth: [2, 0, 4, 1], bite: len(0.05, 0.02, 0.12, 0.01) }, labels: { w: 'Width', r: 'Radius', teeth: 'Teeth', bite: 'Tooth size' },
    solids: (p) => [{ poly: place(cone(p.r, p.r, p.w, 12), { rz: 90 }) }, ...Array.from({ length: p.teeth }, (_, i) => ({ name: 'Tooth', mat: 'steel', color: 0xc9ced6, poly: place(prism([[-0.03, p.r * 0.9], [0.035, p.r * 0.9], [0.03, p.r + p.bite], [0.005, p.r + p.bite]], -p.w * 0.42, p.w * 0.42), { rx: (i * 360) / p.teeth }) }))],
    handles: (p) => [['w', [p.w / 2, 0, 0], [1, 0, 0], 2], ['w', [-p.w / 2, 0, 0], [-1, 0, 0], 2], ['r', [0, p.r, 0], [0, 1, 0], 1]],
  },
  shell: {
    name: 'Shell', cat: 'weapon', mat: 'steel', color: 0x9aa2ad, fill: 1.1, chunks: 6, extra: 2.5, strong: 6, spin: true, tilt: true, note: 'Sits on a motor and spins round the whole robot.', params: { r: len(0.8, 0.3, 1.1, 0.02), h: len(0.24, 0.06, 0.6, 0.02), teeth: [2, 0, 6, 1], bite: len(0.08, 0.03, 0.16, 0.01) }, labels: { r: 'Radius', h: 'Skirt', teeth: 'Teeth', bite: 'Tooth size' },
    solids: (p) => { // a lid with a skirt of flat panels hanging from its edge
      const n = 10, a = Math.PI / n, R = p.r, ring = (r, s) => [Math.cos(s * a) * r, Math.sin(s * a) * r], panel = (i) => ({ name: 'Skirt', chunks: 2, poly: place(slab([ring(R * 0.955, -1), ring(R, -1), ring(R, 1), ring(R * 0.955, 1)], -p.h, 0.012), { ry: (i * 360) / n }) });
      const tooth = place(box(p.bite + 0.015, Math.max(0.05, p.h * 0.55), 0.09), { x: R * Math.cos(a) + p.bite / 2 - 0.0075, y: -p.h * 0.55 });
      return [{ poly: at(cone(R * 0.97, R * 0.8, 0.035, n * 2), 0, 0.0175, 0) }, ...Array.from({ length: n }, (_, i) => panel(i)), ...Array.from({ length: p.teeth }, (_, i) => ({ name: 'Tooth', mat: 'steel', color: 0xc9ced6, poly: place(tooth, { ry: (i * 360) / p.teeth }) }))];
    },
    handles: (p) => [['r', [p.r, -p.h / 2, 0], [1, 0, 0], 1], ['h', [p.r * 0.7, -p.h, 0], [0, -1, 0], 1]],
  },
  arm: {
    name: 'Arm', cat: 'weapon', mat: 'steel', color: 0xe7b416, fill: 2.2, chunks: 4, extra: 2.5, strong: 5, spin: true, tilt: true, params: { l: len(0.7, 0.15, 1.6), w: len(0.12, 0.04, 0.8, 0.02), h: len(0.07, 0.03, 0.25, 0.01), end: len(0.7, 0.3, 1, 0.1) }, labels: { l: 'Length', w: 'Width', h: 'Thickness', end: 'Tapered end' }, percent: 'end',
    solids: (p) => { const e = (1 - p.end) / 2; return [{ poly: prism([[-0.05, 0], [p.l, 0], [p.l, p.h * p.end], [0, p.h], [-0.05, p.h * 0.6]], -p.w / 2, p.w / 2, (z) => Math.max(0, z / p.l) * p.w * e) }]; },
    handles: (p) => [['l', [0, p.h * 0.4, p.l], [0, 0, 1], 1], ['w', [p.w / 2, p.h / 2, p.l * 0.2], [1, 0, 0], 2], ['h', [0, p.h, p.l * 0.1], [0, 1, 0], 1]],
  },
  head: {
    name: 'Hammer head', cat: 'weapon', mat: 'steel', color: 0x9aa2ad, fill: 3, chunks: 4, extra: 2.5, strong: 5, spin: true, tilt: true, params: { w: len(0.16, 0.06, 0.6, 0.02), l: len(0.16, 0.06, 0.4, 0.02), h: len(0.2, 0.08, 0.5, 0.02), tip: len(0.3, 0.1, 1, 0.1) }, labels: { w: 'Width', l: 'Length', h: 'Reach', tip: 'Blunt tip' }, percent: 'tip',
    solids: (p) => [{ poly: prism([[-p.l / 2, 0], [p.l / 2, 0], [p.l / 2, p.h * 0.55], [(p.l / 2) * p.tip, p.h], [(-p.l / 2) * p.tip, p.h], [-p.l / 2, p.h * 0.55]], -p.w / 2, p.w / 2) }],
    handles: (p) => [['w', [p.w / 2, p.h * 0.3, 0], [1, 0, 0], 2], ['l', [0, p.h * 0.3, p.l / 2], [0, 0, 1], 2], ['h', [0, p.h, 0], [0, 1, 0], 1]],
  },
  spike: {
    name: 'Spike', cat: 'weapon', mat: 'steel', color: 0xc9ced6, fill: 4, chunks: 3, extra: 2, strong: 3, spin: true, tilt: true, params: { h: len(0.24, 0.08, 0.7, 0.02), r: len(0.05, 0.02, 0.14, 0.01) }, labels: { h: 'Length', r: 'Thickness' },
    solids: (p) => [{ poly: at(cone(p.r, p.r * 0.1, p.h, 6), 0, p.h / 2, 0) }],
    handles: (p) => [['h', [0, p.h, 0], [0, 1, 0], 1], ['r', [p.r, 0.02, 0], [1, 0, 0], 1]],
  },
  wedge: {
    name: 'Wedge', cat: 'weapon', mat: 'steel', color: 0x9aa2ad, fill: 0.5, chunks: 7, extra: 3, strong: 6, spin: true, tilt: true, floor: true, note: 'Slides under other robots.', params: { w: len(0.9, 0.2, 1.6), l: len(0.55, 0.15, 1), h: len(0.2, 0.06, 0.5, 0.02) }, labels: { w: 'Width', l: 'Length', h: 'Height' },
    // the side view: back edge on the mount, thin tip out in front. On the floor setting the tip follows the floor.
    solids: (p, T) => { const f = T && ground(T, p.l), s = f || { top: [0.03, p.h * 0.15], back: [-0.02, p.h * 0.15], low: [-0.02, -p.h * 0.85], tip: [p.l, -p.h * 0.85], tipTop: [p.l, -p.h * 0.85 + 0.006] }; return [{ poly: outward(sideways([s.low, s.tip, s.tipTop, s.top, s.back], p.w)) }]; },
    handles: (p, T) => { const f = T && ground(T, p.l), tip = f ? f.tip : [p.l, -p.h * 0.85], out = [['l', [0, tip[0], tip[1]], [0, 1, 0], 1], ['w', [p.w / 2, tip[0] * 0.3, tip[1] * 0.4], [1, 0, 0], 2], ['w', [-p.w / 2, tip[0] * 0.3, tip[1] * 0.4], [-1, 0, 0], 2]]; if (!f) out.push(['h', [0, 0.02, -p.h * 0.85], [0, 0, -1], 1]); return out; },
  },
  plate: {
    name: 'Plate', cat: 'armour', mat: 'alu', color: 0xd9dce0, fill: 3, chunks: 7, strong: 1, spin: true, tilt: true, note: 'Tilt it to make sloped armour.', params: { w: len(0.5, 0.1, 1.6), l: len(0.4, 0.1, 1.6), h: len(0.03, 0.02, 0.1, 0.01) }, labels: { w: 'Width', l: 'Length', h: 'Thickness' }, edge: (p) => [0, 0, -p.l / 2],
    solids: (p) => [{ poly: at(box(p.w, p.h, p.l), 0, p.h / 2, 0) }],
    handles: (p) => [['w', [p.w / 2, p.h / 2, 0], [1, 0, 0], 2], ['w', [-p.w / 2, p.h / 2, 0], [-1, 0, 0], 2], ['l', [0, p.h / 2, p.l / 2], [0, 0, 1], 2], ['l', [0, p.h / 2, -p.l / 2], [0, 0, -1], 2], ['h', [0, p.h, 0], [0, 1, 0], 1]],
  },
  block: {
    name: 'Block', cat: 'armour', mat: 'alu', color: 0xd9dce0, fill: 1, chunks: 6, strong: 1.6, spin: true, tilt: true, params: { w: len(0.3, 0.04, 1.4, 0.02), l: len(0.3, 0.04, 1.4, 0.02), h: len(0.16, 0.04, 0.6, 0.02), top: len(0.8, 0.2, 1, 0.1) }, labels: { w: 'Width', l: 'Length', h: 'Height', top: 'Narrow top' }, percent: 'top',
    solids: (p) => [{ poly: prism([[-p.l / 2, 0], [p.l / 2, 0], [(p.l / 2) * p.top, p.h], [(-p.l / 2) * p.top, p.h]], -p.w / 2, p.w / 2, (z, y) => (y > 0 ? (p.w * (1 - p.top)) / 2 : 0)) }],
    handles: (p) => [['w', [(p.w / 2) * (1 + p.top) / 2, p.h / 2, 0], [1, 0, 0], 2], ['l', [0, p.h / 2, (p.l / 2) * (1 + p.top) / 2], [0, 0, 1], 2], ['h', [0, p.h, 0], [0, 1, 0], 1]],
  },
  bumper: {
    name: 'Bumper', cat: 'armour', mat: 'rubber', color: 0x24272b, fill: 1.2, chunks: 6, strong: 1.6, spin: true, tilt: true, params: { w: len(0.7, 0.15, 1.6), l: len(0.12, 0.04, 0.4, 0.02), h: len(0.08, 0.03, 0.25, 0.01) }, labels: { w: 'Width', l: 'Height', h: 'Depth' },
    solids: (p) => [{ poly: prism([[-p.l / 2, 0], [p.l / 2, 0], [p.l / 2, p.h * 0.6], [p.l / 4, p.h], [-p.l / 4, p.h], [-p.l / 2, p.h * 0.6]], -p.w / 2, p.w / 2) }],
    handles: (p) => [['w', [p.w / 2, p.h / 2, 0], [1, 0, 0], 2], ['w', [-p.w / 2, p.h / 2, 0], [-1, 0, 0], 2], ['l', [0, p.h * 0.4, p.l / 2], [0, 0, 1], 2], ['h', [0, p.h, 0], [0, 1, 0], 1]],
  },
  dome: {
    name: 'Dome', cat: 'armour', mat: 'plastic', color: 0xd9dce0, fill: 1, chunks: 7, strong: 1, params: { r: len(0.2, 0.05, 0.5, 0.01), h: len(0.14, 0.03, 0.5, 0.01), top: len(0.7, 0.1, 1, 0.1) }, labels: { r: 'Radius', h: 'Height', top: 'Narrow top' }, percent: 'top', spin: true, tilt: true,
    solids: (p) => [{ poly: at(cone(p.r, p.r * p.top, p.h, 10), 0, p.h / 2, 0) }],
    handles: (p) => [['r', [(p.r * (1 + p.top)) / 2, p.h / 2, 0], [1, 0, 0], 1], ['h', [0, p.h, 0], [0, 1, 0], 1]],
  },
};
function belt(p, thin = 0) { // a long loop seen from the side
  const r = p.r - thin, c = Math.max(0, p.l / 2 - p.r), end = (s) => Array.from({ length: 9 }, (_, i) => { const a = Math.PI * (0.5 - i / 8); return [s * (c + Math.cos(a) * r), s * Math.sin(a) * r]; });
  return slab([...end(1), ...end(-1)], 0.015, 0.015 + p.w);
}
function at(poly, x, y, z) { return place(poly, { x, y, z }); }
const sideways = (s, w) => { const a = s.map(([y, z]) => [-w / 2, y, z]), b = s.map(([y, z]) => [w / 2, y, z]); return [a, b, ...s.map((_, i) => { const j = (i + 1) % s.length; return [a[i], a[j], b[j], b[i]]; })]; };
// where the floor (y = 0) is, seen from a wedge at rest: only when it points outwards and hangs above the floor
function ground(T, l) {
  const o = T.y, k = Math.hypot(o[0], o[2]); if (k < 0.5 || T.z[1] < 0.5 || T.t[1] < 0.05 || T.t[1] > 0.9) return null;
  const inv = invert(T), dir = [o[0] / k, 0, o[2] / k], p = (d, y) => { const q = apply(inv, [T.t[0] + dir[0] * d, y, T.t[2] + dir[2] * d]); return [q[1], q[2]]; };
  return { back: p(-0.03, T.t[1] + 0.03), top: p(0.03, T.t[1] + 0.03), low: p(-0.03, 0.01), tip: p(l, 0.01), tipTop: p(l, 0.016) };
}
// what a part does: 'motor' spins, 'hinge' swings, 'slide' punches, undefined just sits there
export const moveOf = (i) => TYPES[i.type].move, isMover = (i) => !!moveOf(i), rolls = (i) => i.type === 'wheel' || i.type === 'track';
// how whatever sits on a mover has moved: an angle, or metres for a piston
export function motionOf(item, a) { const t = TYPES[item.type], p = t.pivot(item.p); if (t.move === 'slide') return move([0, a, 0]); return compose(compose(move(p), t.axis[1] ? turnY(a) : turnX(-a)), move(p.map((v) => -v))); }

// ---------- where everything is ----------
const memo = new Map();
export function solidsOf(item, T) {
  const t = TYPES[item.type], floor = item.floor && T, g = floor && ground(T, item.p.l), k = item.type + JSON.stringify(item.p) + (g ? JSON.stringify(g, (_, v) => (typeof v === 'number' ? Math.round(v * 2000) / 2000 : v)) : '');
  if (!memo.has(k)) { if (memo.size > 600) memo.clear(); memo.set(k, { fixed: t.solids(item.p, g ? T : null), plate: t.plate ? t.plate(item.p) : [] }); }
  return memo.get(k);
}
const axisFrame = (n) => { // child axes on a face with normal n, in the parent's space
  const ref = Math.abs(n[1]) > 0.7 ? [0, 0, 1] : [0, 1, 0], d = ref[0] * n[0] + ref[1] * n[1] + ref[2] * n[2], z = ref.map((v, i) => v - d * n[i]), l = Math.hypot(...z); for (let i = 0; i < 3; i++) z[i] /= l;
  return { x: [n[1] * z[2] - n[2] * z[1], n[2] * z[0] - n[0] * z[2], n[0] * z[1] - n[1] * z[0]], y: n, z };
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function faceFrame(poly, f) {
  const face = poly[Math.min(f, poly.length - 1)], A = axisFrame(normalOf(face)), xs = face.map((p) => dot(p, A.x)), zs = face.map((p) => dot(p, A.z)), y = dot(face[0], A.y), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  return { ...A, t: [0, 1, 2].map((i) => A.x[i] * cx + A.y[i] * y + A.z[i] * cz), hx: (Math.max(...xs) - Math.min(...xs)) / 2, hz: (Math.max(...zs) - Math.min(...zs)) / 2 };
}
// the item's own turn and tilt on its mount
export function stance(item) {
  const t = TYPES[item.type], e = t.edge ? t.edge(item.p) : [0, 0, 0]; let T = turnY((item.spin || 0) * D);
  if (item.tilt) T = compose(compose(compose(T, move(e)), turnX(-item.tilt * D)), move(e.map((v) => -v)));
  return T;
}
// at = { s, f, u, v } on a face (u, v from -1 to 1), or { x, z } on the plate of a motor or hinge
export function mountOf(parent, T0, at) {
  const t = TYPES[parent.type]; if (t.mount) { const m = t.mount(parent.p); return move([m[0] + (at.x || 0), m[1], m[2] + (at.z || 0)]); }
  const S = solidsOf(parent, T0).fixed, F = faceFrame(S[Math.min(at.s || 0, S.length - 1)].poly, at.f || 0); return compose(F, move([(at.u || 0) * F.hx, 0, (at.v || 0) * F.hz]));
}
// every copy of every item: { item, key, T (now), T0 (at rest), group, on }
export function resolve(r, angles = {}) {
  const kids = new Map(); for (const i of r.items) if (i.on) { if (!kids.has(i.on)) kids.set(i.on, []); kids.get(i.on).push(i); }
  const walk = (lift) => {
    const out = [], visit = (item, T, T0, group, on, tag, twin) => {
      const I = { item, key: item.id + tag, T, T0, group, on: on?.key || null, twin }; out.push(I); const t = TYPES[item.type]; let G = group, turn = null;
      if (t.axis) { G = { key: I.key, item, T0, T }; turn = motionOf(item, angles[item.id] || 0); }
      for (const k of kids.get(item.id) || []) {
        const m = compose(mountOf(item, T0, k.at), stance(k)), b0 = compose(T0, m), b = compose(turn ? compose(T, turn) : T, m), spun = G && moveOf(G.item) === 'motor', n = spun ? Math.max(1, k.copies || 1) : 1;
        for (let c = 0; c < n; c++) {
          let t0 = b0, t1 = b; if (c) { const spin = motionOf(G.item, (c / n) * Math.PI * 2); t0 = compose(compose(G.T0, spin), compose(invert(G.T0), b0)); t1 = compose(compose(G.T, spin), compose(invert(G.T), b)); }
          visit(k, t1, t0, G, I, tag + (c ? `.${c}` : ''), twin);
        }
        if (k.mirror && !twin && !spun && Math.abs(T0.t[0]) < 0.02 && Math.abs(b0.t[0]) > 0.005) visit(k, compose(MIRROR, b), compose(MIRROR, b0), G, I, `${tag}m`, true);
      }
    };
    const T = move([0, lift, 0]); visit(r.items[0], T, T, null, null, '', false); return out;
  };
  // the wheels decide how high the robot stands
  const low = (list) => { const w = list.filter((i) => rolls(i.item) && !i.group); return w.length ? Math.min(...w.flatMap((i) => rollers(i).map((c) => c[1] - i.item.p.r))) : 0; };
  return walk(-low(walk(0)));
}
export const hub = (i) => apply(i.T0, [0, i.item.p.w / 2 + 0.015, 0]);
// the middle of everything that turns on the floor: one for a wheel, a row for a track
export function rollers(i) { const p = i.item.p; if (i.item.type === 'wheel') return [hub(i)]; const c = Math.max(0.01, p.l / 2 - p.r), n = Math.max(2, Math.min(5, Math.round((2 * c) / (1.7 * p.r)) + 1)); return Array.from({ length: n }, (_, k) => apply(i.T0, [-c + (2 * c * k) / (n - 1), p.w / 2 + 0.015, 0])); }
// tall enough on both sides of the robot to keep driving when it lies on its back?
export function bothWays(r, list = resolve(r)) { const w = list.filter((i) => rolls(i.item) && !i.group); if (w.length < 2) return false; const top = Math.min(...w.flatMap((i) => rollers(i).map((c) => c[1] + i.item.p.r))); return list.every((i) => rolls(i.item) || i.group || solidsOf(i.item, i.T0).fixed.every((s) => s.poly.every((f) => f.every((q) => apply(i.T0, q)[1] < top - 0.005)))); }
export const get = (r, id) => r.items.find((i) => i.id === id);
export function family(r, id) { const s = new Set([id]); for (let n = -1; n !== s.size;) { n = s.size; for (const i of r.items) if (s.has(i.on)) s.add(i.id); } return s; }

// ---------- mass ----------
export const partMass = (item, s) => volume(s.poly) * MATERIALS[s.mat || item.mat].density * (TYPES[item.type].fill || 1);
export function weightOf(item, T0) { const t = TYPES[item.type]; if (item.type === 'wheel') return 2 + 90 * item.p.r * item.p.r * item.p.w * 3; if (item.type === 'track') return 2 * rollers({ item, T0 }).length * rollMass(item.p); if (t.mass) return t.mass(item.p); return solidsOf(item, T0).fixed.reduce((m, s) => m + partMass(item, s), 0); }
const rollMass = (p) => 1 + 100 * p.r * p.r * p.w * 3;
export const massOf = (r, list = resolve(r)) => list.reduce((m, i) => m + weightOf(i.item, i.T0), 0);

// ---------- making and changing ----------
export const uid = () => Math.random().toString(36).slice(2, 9);
export function make(type, props = {}) { const t = TYPES[type], p = {}; for (const k in t.params) p[k] = props.p?.[k] ?? t.params[k][0]; const o = { id: uid(), type, on: null, at: {}, spin: 0, tilt: 0, mat: t.mat, paint: null, ...props, p }; if (t.floor) o.floor = props.floor ?? true; if (t.move === 'motor') Object.assign(o, { key: o.key || 'Space', speed: o.speed ?? 100, rev: !!o.rev }); if (type === 'hinge') Object.assign(o, { key: o.key || 'Space', max: o.max ?? 65 }); if (type === 'piston') o.key ||= 'Space'; return o; }
export function setParam(item, k, v) { const [, a, b, s] = TYPES[item.type].params[k]; item.p[k] = +Math.max(a, Math.min(b, Math.round(v / s) * s)).toFixed(3); }
export function removeItem(r, id) { const f = family(r, id); r.items = r.items.filter((i) => !f.has(i.id)); }
// a part with everything on it, ready to be stored or placed again
export function cut(r, id) { const f = family(r, id), list = r.items.filter((i) => f.has(i.id)).map((i) => JSON.parse(JSON.stringify(i))); return list.sort((a, b) => (b.id === id) - (a.id === id)); }
export function stamp(list) { const ids = new Map(list.map((i) => [i.id, uid()])); return list.map((i, n) => { const o = JSON.parse(JSON.stringify(i)); o.id = ids.get(i.id); o.on = n ? ids.get(i.on) : null; return o; }); }
const nest = (root, ...kids) => [root, ...kids.flatMap(([at, list]) => { list[0].on = root.id; list[0].at = at; return list; })];

// spot: where the fight simulator puts it on the top of a plain frame
export const WEAPONS = {
  lifter: { name: 'Lifter', note: 'Slides under and throws. Put it at the back of the top.', spot: [0, -0.7], make: (reach = 0.85) => nest(make('hinge', { p: { w: 0.36 } }), [{}, nest(make('arm', { p: { l: Math.min(1.6, +reach.toFixed(2)), w: 0.3, h: 0.07, end: 0.8 }, tilt: -5 }), [{ f: 3 }, [make('wedge', { p: { w: 1, l: 0.6 } })]])]) },
  hammer: { name: 'Hammer', note: 'Swings over the top. Put it in the middle of the top, with a wedge in front.', spot: [0, 0], make: (reach = 0.35) => nest(make('hinge', { spin: 180, max: 180, p: { w: 0.2, h: 0.16 } }), [{}, nest(make('arm', { p: { l: Math.min(1.6, +(reach + 0.65).toFixed(2)), w: 0.08, h: 0.07 } }), [{ f: 4, v: 0.86 }, [make('head', { p: { w: 0.24, l: 0.2, h: 0.24 } })]])]) },
  spinner: { name: 'Spinning bar', note: 'A heavy bar that spins flat. Near the front it leans forward, so it catches low robots. Best with a wedge in front.', spot: [0, 0.8], make: (reach = 1) => nest(make('motor', { tilt: reach < 0.5 ? -8 : 0, p: { r: 0.13 } }), [{}, nest(make('bar', { p: { l: reach < 0.5 ? 1.5 : 1.3, h: 0.08 } }))]) },
  saw: { name: 'Upright saw', note: 'A toothed disc on a stand. Put it on the top, a little to one side.', spot: [0.35, 0.4], make: (reach = 0.7) => nest(make('arm', { p: { l: Math.min(1.6, +(reach + 0.28).toFixed(2)), w: 0.06, h: 0.1, end: 1 } }), [{ f: 0, u: -0.84 }, nest(make('motor', { speed: 90, p: { r: 0.1 } }), [{}, [make('disc', { p: { r: 0.2, h: 0.05 } })]])]) },
  flipper: { name: 'Flipper', note: 'Throws other robots high, then needs a few seconds to refill.', spot: [0, -0.6], make: (reach = 0.85) => nest(make('hinge', { act: 'flip', max: 60, p: { w: 0.6 } }), [{}, nest(make('arm', { mat: 'alu', p: { l: Math.min(1.6, +reach.toFixed(2)), w: 0.6, h: 0.06, end: 1 }, tilt: -5 }), [{ f: 3 }, [make('wedge', { p: { w: 0.9, l: 0.5 } })]])]) },
  drum: { name: 'Drum', note: 'A toothed drum that throws upwards.', spot: [0, 0.3], make: (reach = 0.5) => nest(make('arm', { mat: 'alu', p: { l: Math.min(1.6, Math.max(0.15, +(reach - 0.02).toFixed(2))), w: 0.3, h: 0.08, end: 1 } }), [{ f: 3 }, nest(make('axle', { tilt: 30, p: { w: 0.5, h: 0.2 } }), [{}, [make('drum', { p: { r: 0.12 } })]])]) },
  crusher: { name: 'Crusher', note: 'A claw that closes slowly and bites deeper the longer it holds. Best with a wedge in front.', spot: [0, -0.3], make: (reach = 0.75) => nest(make('hinge', { spin: 180, act: 'crush', max: 50, p: { w: 0.24, h: 0.2 } }), [{}, nest(make('arm', { spin: 180, tilt: 45, p: { l: Math.min(1.6, +(reach + 0.4).toFixed(2)), w: 0.14, h: 0.1, end: 0.8 } }), [{ f: 2, v: 0.88 }, [make('spike', { mat: 'hard', p: { h: 0.3, r: 0.06 } })]])]) },
  grabber: { name: 'Grabber', note: 'A claw over a fork. E closes the claw, F lifts what it caught.', spot: [0, -0.7], make: (reach = 0.85) => nest(make('hinge', { key: 'KeyQ', max: 45, p: { w: 0.4 } }), [{}, nest(make('arm', { p: { l: Math.min(1.6, +reach.toFixed(2)), w: 0.36, h: 0.06, end: 0.9 }, tilt: -5 }), [{ f: 3 }, [make('wedge', { p: { w: 0.8, l: 0.5 } })]], [{ f: 4, v: -0.1 }, nest(make('hinge', { spin: 180, act: 'grab', key: 'KeyE', max: 55, p: { w: 0.24, h: 0.14 } }), [{}, nest(make('arm', { spin: 180, tilt: 55, mat: 'titanium', p: { l: 0.85, w: 0.3, h: 0.06, end: 0.9 } }), [{ f: 2, v: 0.9 }, [make('block', { mat: 'titanium', p: { w: 0.34, l: 0.06, h: 0.18, top: 0.6 } })]])])])]) },
  pusher: { name: 'Pusher', note: 'A ram that punches other robots away.', spot: [0, -0.4], make: (reach = 0.75) => nest(make('block', { p: { w: 0.24, l: 0.2, h: 0.14, top: 1 } }), [{ f: 3 }, nest(make('piston', { p: { h: Math.max(0.15, Math.min(1, +(reach - 0.12).toFixed(2))) } }), [{}, [make('block', { mat: 'steel', p: { w: 0.7, l: 0.3, h: 0.06, top: 0.8 } })]])]) },
  shell: { name: 'Full-body spinner', note: 'A shell that spins round the whole robot. Put it in the middle of the top.', spot: [0, 0], centre: true, make: (reach, size = { r: 0.8, drop: 0.2 }) => nest(make('motor', { speed: 55, p: { r: 0.12 } }), [{}, [make('shell', { p: { r: Math.min(1.1, size.r), h: Math.min(0.6, size.drop) } })]]) },
};
export const FRAMES = {
  low: { name: 'Low and wide', note: 'Hard to tip over', p: { w: 1, l: 1.1, h: 0.18, front: 0.2 }, r: 0.16 },
  compact: { name: 'Compact', note: 'Light, leaves room for weapons', p: { w: 0.7, l: 0.9, h: 0.22, front: 0.15 }, r: 0.17 },
  long: { name: 'Long', note: 'Steady base for hammers', p: { w: 0.75, l: 1.45, h: 0.24, front: 0.3, back: 0.15 }, r: 0.18 },
};
export function frameRobot(kind, name = FRAMES[kind].name) {
  const F = FRAMES[kind], frame = make('frame', { p: F.p }), wheel = (v) => make('wheel', { on: frame.id, at: { s: 0, f: 1, u: v, v: -0.3 }, mirror: true, p: { r: F.r } });
  return { v: 1, id: uid(), name, items: [frame, wheel(0.62), wheel(-0.62)] };
}
export const TOP = 5; // face number of the frame's top, front lower = 3, front slope = 4
// how big a shell has to be to clear the frame and everything that rolls, and how far it may hang down
function around(r) { const list = resolve(r), f = list[0], top = f.T0.t[1] + r.items[0].p.h, pts = list.filter((i) => i === f || rolls(i.item)).flatMap((i) => (i === f ? solidsOf(f.item).fixed[0].poly.flat() : [[1, 1], [1, -1], [-1, 1], [-1, -1]].flatMap(([a, b]) => (i.item.type === 'track' ? [[(a * i.item.p.l) / 2, i.item.p.w + 0.03, b * i.item.p.r * 0.7]] : [[a * i.item.p.r * 0.3, i.item.p.w + 0.04, b * i.item.p.r], [a * i.item.p.r, i.item.p.w + 0.04, 0]]))).map((q) => apply(i.T0, q))); return { r: +(Math.max(...pts.map((q) => Math.hypot(q[0], q[2]))) / 0.9 + 0.02).toFixed(2), drop: +(top + 0.1 - 0.07).toFixed(2) }; }
// a ready-made weapon sized for the spot where it goes on the top of the frame
export function weaponFor(r, key, at) { const f = r.items[0].p, top = f.l - f.front - f.back, z = at.f === TOP ? (f.back - f.front) / 2 + (at.v * top) / 2 : 0; return WEAPONS[key].make(at.f === TOP ? Math.max(0.3, f.l / 2 - z + 0.06) : undefined, around(r)); }
export function attach(r, list, on, at, extra = {}) { Object.assign(list[0], { on, at }, extra); r.items.push(...list); return list[0]; }
export function examples() {
  const out = [], start = (kind, name, id) => { const r = frameRobot(kind, name); r.id = id; out.push(r); return [r, r.items[0]]; };
  { const [r, f] = start('low', 'Scoop', 'ex-scoop'); { const at = { s: 0, f: TOP, u: 0, v: -0.7 }; attach(r, weaponFor(r, 'lifter', at), f.id, at); } attach(r, [make('plate', { p: { w: 0.9, l: 0.16, h: 0.03 }, tilt: 60 })], f.id, { s: 0, f: 6, u: 0, v: 0 }); attach(r, [make('block', { p: { w: 0.14, l: 0.7, h: 0.06, top: 0.7 } })], f.id, { s: 0, f: TOP, u: 0.8, v: 0 }, { mirror: true }); }
  { const [r, f] = start('compact', 'Whirl', 'ex-whirl'); f.mat = 'steel'; f.p.h = 0.12; f.p.front = 0.1; for (const i of r.items) if (i.type === 'wheel') i.p.r = 0.13; const w = WEAPONS.spinner.make(), bar = w[1]; bar.p.l = 1.6; bar.p.h = 0.1; attach(r, w, f.id, { s: 0, f: TOP, u: 0, v: 0.1 }); for (const u of [0.93, -0.93]) attach(r, [make('block', { mat: 'steel', p: { w: 0.1, l: 0.1, h: 0.16 } })], bar.id, { s: 0, f: 0, u, v: 0 }); }
  { const [r, f] = start('long', 'Knocker', 'ex-knocker'); attach(r, WEAPONS.hammer.make(), f.id, { s: 0, f: TOP, u: 0, v: 0.2 }); attach(r, [make('wedge', { p: { w: 0.9, l: 0.35, h: 0.28 } })], f.id, { s: 0, f: 3, u: 0, v: 0.6 }); attach(r, [make('plate', { mat: 'steel', p: { w: 0.75, l: 0.3, h: 0.03 } })], f.id, { s: 0, f: 4, u: 0, v: 0 }); }
  { const [r, f] = start('long', 'Buzz', 'ex-buzz'); { const at = { s: 0, f: TOP, u: 0.42, v: 0.5 }; attach(r, weaponFor(r, 'saw', at), f.id, at); } attach(r, [make('plate', { p: { w: 0.55, l: 0.4, h: 0.03 }, tilt: 25 })], f.id, { s: 0, f: TOP, u: 0, v: -0.55 }); attach(r, [make('spike')], f.id, { s: 0, f: 3, u: 0.75, v: 0 }, { mirror: true }); }
  return out;
}
// Short fingerprint of a build, whatever its ids: tells whether a saved example was ever changed
export function print(r) { const n = new Map(r.items.map((i, k) => [i.id, k])), t = JSON.stringify(r.items.map((i) => [i.type, n.get(i.on) ?? -1, i.at, i.spin, i.tilt, i.mat, i.paint, i.p, i.mirror, i.copies, i.floor, i.key, i.speed, i.rev, i.max, ...(i.act && i.act !== 'swing' ? [i.act] : [])])); let h = 5381; for (let k = 0; k < t.length; k++) h = ((h * 33) ^ t.charCodeAt(k)) >>> 0; return h; }
export function restore(o) { // reads a saved robot and drops anything it does not know
  if (!o || !Array.isArray(o.items) || o.items[0]?.type !== 'frame') return null;
  const ids = new Set(), items = []; for (const i of o.items) if (TYPES[i.type] && MATERIALS[i.mat] && (!items.length || ids.has(i.on))) { ids.add(i.id); items.push(make(i.type, i)); }
  return { v: 1, id: String(o.id), name: String(o.name).slice(0, 24), items, ...(cleanLivery(o.livery) && { livery: cleanLivery(o.livery) }) };
}

// ---------- the version the physics uses ----------
export const CAP = 80, topSpeed = (item, far) => Math.min(TYPES[item.type].cap || CAP, 32 / far) * ((item.speed ?? 100) / 100); // how fast a motor may turn, in radians per second
export const torqueOf = (item) => (moveOf(item) !== 'motor' ? 0 : TYPES[item.type].torque?.(item.p) ?? 210 * (item.p.r / 0.11) ** 2);
const HOLD = { alu: 250, steel: 400, titanium: 330, hard: 330, plastic: 170, rubber: 380 };
export function toDef(r, glow = 0xe7b416, checked = {}) {
  const list = resolve(r), def = { name: r.name, glow, parts: [], movers: [], wheels: [] }; let n = 1;
  for (const I of list) {
    const { item, T0, key } = I, t = TYPES[item.type], group = I.group?.key || 0;
    if (item.type === 'wheel') { const [x, y, z] = hub(I); def.wheels.push({ x, y, z, r: item.p.r, w: item.p.w, mass: weightOf(item), on: I.on, color: item.paint ?? t.color, key, group }); continue; }
    if (item.type === 'track') rollers(I).forEach(([x, y, z], i) => def.wheels.push({ x, y, z, r: item.p.r, w: item.p.w, mass: rollMass(item.p), on: key, track: true, color: item.paint ?? 0xe7b416, key: `${key}~${i}`, group }));
    const S = solidsOf(item, T0), m = weightOf(item, T0), vol = S.fixed.reduce((a, s) => a + volume(s.poly), 0);
    const add = (s, i, g, mass, extra = {}) => { const poly = transform(s.poly, T0), mat = s.mat || item.mat; def.parts.push({ name: s.name || t.name, mat, color: s.mat ? s.color : item.paint ?? s.color ?? t.color, poly, look: bevel(poly, 0.008), chunks: shatter(poly, s.chunks ?? (s.name ? 1 : t.chunks), n++), mass, hold: HOLD[mat] * (t.strong || 3), vital: !!t.vital, core: !!t.core, extra: t.extra || 1, deco: [], group: g, key: i ? `${key}/${i}` : key, on: i ? key : I.on, ...extra }); };
    S.fixed.forEach((s, i) => add(s, i, group, t.mass ? (m * 0.8 * volume(s.poly)) / vol : item.type === 'track' ? m / 2 : partMass(item, s), item.type === 'track' ? { belt: { p: item.p, T: T0 }, look: transform(belt(item.p), T0) } : {}));
    if (t.axis) {
      S.plate.forEach((s, i) => add(s, `p${i}`, key, (m * 0.2) / S.plate.length, { vital: true, on: null }));
      const a = turnVec(T0, t.axis), flip = t.move !== 'slide' && mirrored(T0) ? -1 : 1; def.movers.push({ key, type: t.move, act: item.act || 'swing', cap: t.cap || CAP, reach: t.reach?.(item.p) || 0, group, pivot: apply(T0, t.pivot(item.p)), axis: a.map((v) => v * flip), max: (item.max || 0) * D, stuck: checked[key]?.stuck || [], hits: checked[key]?.hits || [], close: checked[key]?.close || [], bind: item.key, speed: (item.speed ?? 100) / 100, rev: item.rev ? -1 : 1, torque: torqueOf(item), seat: key });
    }
  }
  const f = r.items[0].p, y = list[0].T0.t[1], g = (w, h, d, o) => ({ poly: bevel(place(box(w, h, d), o), 0.003), color: glow, glow: true });
  def.parts[0].deco.push(g(0.012, 0.03, f.l * 0.4, { x: f.w / 2, y: y + f.h * 0.62 }), g(0.012, 0.03, f.l * 0.4, { x: -f.w / 2, y: y + f.h * 0.62 }));
  return def;
}
