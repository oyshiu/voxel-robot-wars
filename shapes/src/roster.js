// The ready-built robots, made from the same parts the editor offers. Designs on paper: two per kind of weapon.
// Nothing here draws or simulates. Sizes are in metres; x is sideways, +z is forward.
import { make, attach, resolve, PAINTS, TOP } from './parts.js';

const [, YELLOW, RED, , , WHITE, , DARK] = PAINTS;
export const KINDS = ['Bar spinner', 'Saw', 'Hammer', 'Lifter', 'Drum', 'Full-body spinner', 'Pusher', 'Flipper', 'Crusher', 'Grabber'];

// ---------- putting parts on ----------
// a robot with its frame and wheels. along = where the wheel pairs sit, from -1 (tail) to 1 (nose)
function start(id, name, p, { mat = 'alu', r, w, along = [0.62, -0.62] }) {
  const f = make('frame', { id: `${id}-0`, mat, p });
  const out = { v: 1, id, name, items: [f] };
  for (const u of along) add(out, f, make('wheel', { p: { r, w } }), { s: 0, f: 1, u, v: -0.3 }, { mirror: true });
  return out;
}
// ids count up, so a stock robot is the same every time it is built
function add(robot, parent, item, at = {}, extra = {}) {
  item.id = `${robot.id}-${robot.items.length}`;
  attach(robot, [item], parent.id, at, extra);
  return item;
}
// a spot on the flat top of the frame, given in metres from the middle of the frame
function top(r, x = 0, z = 0) {
  const p = r.items[0].p, half = (p.l - p.front - p.back) / 2;
  return { s: 0, f: TOP, u: x / (p.w / 2), v: (z - (p.back - p.front) / 2) / half };
}
const NOSE = 3, SLOPE = 4, TAIL_SLOPE = 6, TAIL = 7; // other faces of the frame
const part = (type, p = {}, props = {}) => make(type, { p, ...props });

// ---------- the robots ----------
const gritGoblin = (id, name) => {
  const r = start(id, name, { w: 0.8, l: 1.1, h: 0.14, front: 0.1, back: 0.35 }, { mat: 'steel', r: 0.15, w: 0.13, along: [0.45, -0.6] }), f = r.items[0];
  const m = add(r, f, part('motor', { r: 0.12 }), top(r, 0, 0.25));
  add(r, m, part('bar', { l: 1.3, w: 0.16, h: 0.06, end: 0.6 }, { paint: YELLOW }));
  add(r, f, part('plate', { w: 0.6, l: 0.24, h: 0.03 }), top(r, 0, -0.17));
  add(r, f, part('block', { w: 0.06, l: 0.5, h: 0.08, top: 0.7 }, { mat: 'steel' }), top(r, 0.36, -0.05), { mirror: true });
  add(r, f, part('wedge', { w: 0.8, l: 0.22, h: 0.12 }, { paint: YELLOW }), { s: 0, f: NOSE, u: 0, v: 0.3 });
  add(r, f, part('wedge', { w: 0.8, l: 0.22, h: 0.12 }, { paint: YELLOW }), { s: 0, f: TAIL, u: 0, v: 0.3 });
  return r;
};
const ceilingFan = (id, name) => {
  const r = start(id, name, { w: 0.9, l: 0.9, h: 0.2, front: 0.1, back: 0.1 }, { r: 0.14, w: 0.12 }), f = r.items[0];
  const mast = add(r, f, part('block', { w: 0.16, l: 0.16, h: 0.3, top: 0.8 }), top(r));
  const m = add(r, mast, part('motor', { r: 0.11 }), { s: 0, f: 4, u: 0, v: 0 });
  add(r, m, part('bar', { l: 1.6, w: 0.14, h: 0.05, end: 0.4 }, { mat: 'alu', paint: WHITE }));
  add(r, f, part('bumper', { w: 0.9, l: 0.12, h: 0.08 }), { s: 0, f: NOSE, u: 0, v: 0.2 });
  return r;
};
const tinTiger = (id, name) => {
  const r = start(id, name, { w: 0.7, l: 1.15, h: 0.22, front: 0.35, back: 0.1 }, { r: 0.16, w: 0.12 }), f = r.items[0];
  const tower = add(r, f, part('block', { w: 0.14, l: 0.2, h: 0.14, top: 0.8 }), top(r, 0.12, -0.25));
  const stand = add(r, tower, part('arm', { l: 0.95, w: 0.06, h: 0.1, end: 1 }, { mat: 'alu' }), { s: 0, f: 4, u: 0, v: 0 });
  const m = add(r, stand, part('motor', { r: 0.1 }), { s: 0, f: 0, u: -0.84, v: 0 });
  add(r, m, part('disc', { r: 0.22, h: 0.04, teeth: 8, bite: 0.05 }));
  add(r, f, part('wedge', { w: 0.7, l: 0.35, h: 0.2 }, { paint: DARK }), { s: 0, f: NOSE, u: 0, v: 0.3 });
  add(r, f, part('block', { w: 0.08, l: 0.6, h: 0.1, top: 0.6 }), top(r, -0.22, -0.1));
  for (const x of [-0.17, -0.02]) add(r, f, part('dome', { r: 0.05, h: 0.05, top: 0.5 }, { paint: YELLOW }), { s: 0, f: SLOPE, u: x / 0.35, v: 0 });
  return r;
};
const swirlSnapper = (id, name) => {
  const r = start(id, name, { w: 0.85, l: 1.1, h: 0.18, front: 0.15, back: 0.1 }, { r: 0.14, w: 0.11 }), f = r.items[0];
  const m = add(r, f, part('motor', { r: 0.13 }), top(r, 0, 0.3));
  add(r, m, part('disc', { r: 0.42, h: 0.05, teeth: 2, bite: 0.12 }, { paint: WHITE }));
  add(r, f, part('block', { w: 0.5, l: 0.24, h: 0.07, top: 0.6 }), top(r, 0, -0.3));
  add(r, f, part('spike', { h: 0.2, r: 0.04 }), top(r, 0.36, -0.37), { mirror: true });
  return r;
};
const thwackBadger = (id, name) => {
  const r = start(id, name, { w: 0.9, l: 1.2, h: 0.2, front: 0.25, back: 0.15 }, { r: 0.16, w: 0.13 }), f = r.items[0];
  const h = add(r, f, part('hinge', { w: 0.24, h: 0.18 }, { spin: 180, max: 180 }), top(r, 0, -0.08));
  const a = add(r, h, part('arm', { l: 1.05, w: 0.08, h: 0.07, end: 0.8 }));
  add(r, a, part('head', { w: 0.2, l: 0.18, h: 0.22, tip: 0.3 }, { paint: RED }), { s: 0, f: 4, u: 0, v: 0.86 });
  add(r, f, part('wedge', { w: 0.9, l: 0.35, h: 0.2 }, { paint: WHITE }), { s: 0, f: NOSE, u: 0, v: 0.6 });
  add(r, f, part('plate', { w: 0.14, l: 0.7, h: 0.03 }, { mat: 'steel' }), top(r, 0.36, -0.05), { mirror: true });
  return r;
};
const panHandler = (id, name) => {
  const r = start(id, name, { w: 0.7, l: 0.9, h: 0.3, front: 0.1, back: 0.1 }, { mat: 'plastic', r: 0.18, w: 0.12 }), f = r.items[0];
  const h = add(r, f, part('hinge', { w: 0.2, h: 0.18 }, { spin: 180, max: 180 }), top(r, 0, 0));
  const a = add(r, h, part('arm', { l: 0.8, w: 0.06, h: 0.05, end: 1 }, { mat: 'alu' }));
  add(r, a, part('disc', { r: 0.24, h: 0.06, teeth: 0 }, { mat: 'alu', paint: DARK }), { s: 0, f: 4, u: 0, v: 0.9 });
  add(r, f, part('dome', { r: 0.14, h: 0.18, top: 0.9 }), top(r, 0.2, 0.22));
  add(r, f, part('bumper', { w: 0.7, l: 0.14, h: 0.1 }, { paint: RED }), { s: 0, f: NOSE, u: 0, v: 0.3 });
  add(r, f, part('bumper', { w: 0.7, l: 0.14, h: 0.1 }, { paint: RED }), { s: 0, f: TAIL, u: 0, v: 0.3 });
  return r;
};
const forkliftFred = (id, name) => {
  const r = start(id, name, { w: 0.9, l: 1.1, h: 0.2, front: 0.2, back: 0.1 }, { r: 0.17, w: 0.14 }), f = r.items[0];
  const h = add(r, f, part('hinge', { w: 0.6, h: 0.08 }, { max: 65 }), top(r, 0, -0.25));
  for (const x of [0.23, -0.23]) {
    const a = add(r, h, part('arm', { l: 1.05, w: 0.1, h: 0.05, end: 0.4 }, { tilt: -6 }), { x });
    add(r, a, part('wedge', { w: 0.2, l: 0.4, h: 0.12 }), { s: 0, f: 3, u: 0, v: 0 });
  }
  add(r, f, part('block', { w: 0.12, l: 0.8, h: 0.12, top: 0.7 }), { s: 0, f: TOP, u: 0.86, v: 0 }, { mirror: true });
  return r;
};
const shovelShogun = (id, name) => {
  const r = start(id, name, { w: 1, l: 1.1, h: 0.18, front: 0.2, back: 0.05 }, { r: 0.16, w: 0.13 }), f = r.items[0];
  const h = add(r, f, part('hinge', { w: 0.36, h: 0.06 }), top(r, 0, -0.34));
  const a = add(r, h, part('arm', { l: 0.98, w: 0.3, h: 0.07, end: 0.8 }, { tilt: -5 }));
  add(r, a, part('wedge', { w: 1, l: 0.6, h: 0.2 }), { s: 0, f: 3 });
  add(r, a, part('spike', { h: 0.2, r: 0.04 }, { paint: YELLOW }), { s: 0, f: 4, u: 0, v: -0.1 });
  add(r, f, part('block', { w: 0.14, l: 0.7, h: 0.06, top: 0.7 }), { s: 0, f: TOP, u: 0.8, v: 0 }, { mirror: true });
  add(r, f, part('plate', { w: 0.9, l: 0.16, h: 0.03 }, { tilt: 60 }), { s: 0, f: TAIL_SLOPE, u: 0, v: 0 });
  return r;
};
// a drum: a thick toothed disc on a sideways motor, held between two cheeks that stick out in front
function drum(r, { l, h, rad, thick, teeth, bite, mat, motor, paint }) {
  const f = r.items[0], p = f.p, z = p.l / 2 - p.front - 0.14, x = thick / 2 + 0.07;
  const left = add(r, f, part('arm', { l, w: 0.06, h, end: 1 }, { mat: 'alu' }), top(r, -x - 0.03, z));
  add(r, f, part('arm', { l, w: 0.06, h, end: 1 }, { mat: 'alu' }), top(r, x + 0.03, z));
  const m = add(r, left, part('motor', { r: motor }), { s: 0, f: 1, u: 0.55, v: 0 });
  add(r, m, part('disc', { r: rad, h: thick, teeth, bite }, { mat, paint }));
}
const bullBlender = (id, name) => {
  const r = start(id, name, { w: 0.8, l: 1, h: 0.18, front: 0.05, back: 0.25 }, { r: 0.16, w: 0.13, along: [0.92, -0.45] }), f = r.items[0];
  drum(r, { l: 0.4, h: 0.14, rad: 0.14, thick: 0.42, teeth: 2, bite: 0.05, mat: 'steel', motor: 0.1, paint: RED });
  add(r, f, part('plate', { w: 0.7, l: 0.35, h: 0.03 }, { mat: 'steel' }), top(r, 0, -0.08));
  for (const x of [0.24]) add(r, f, part('spike', { h: 0.22, r: 0.05 }, { paint: WHITE }), top(r, x, -0.15), { mirror: true });
  add(r, f, part('wedge', { w: 0.8, l: 0.2, h: 0.14 }), { s: 0, f: TAIL, u: 0, v: 0.3 });
  return r;
};
const cementMixer = (id, name) => {
  const r = start(id, name, { w: 1, l: 1.1, h: 0.2, front: 0.1, back: 0.2 }, { r: 0.14, w: 0.12, along: [0.82, -0.55] }), f = r.items[0];
  drum(r, { l: 0.48, h: 0.16, rad: 0.18, thick: 0.5, teeth: 4, bite: 0.06, mat: 'alu', motor: 0.13, paint: WHITE });
  add(r, f, part('block', { w: 0.6, l: 0.4, h: 0.2, top: 0.6 }), top(r, 0, -0.18));
  add(r, f, part('bumper', { w: 0.8, l: 0.1, h: 0.08 }), { s: 0, f: 0, u: 0, v: 0.6 });
  add(r, f, part('bumper', { w: 0.8, l: 0.1, h: 0.08 }), { s: 0, f: 1, u: 0, v: 0.6 });
  return r;
};
const spinCyclone = (id, name) => {
  const r = start(id, name, { w: 0.6, l: 0.6, h: 0.16, front: 0, back: 0 }, { r: 0.13, w: 0.1, along: [0.55, -0.55] }), f = r.items[0];
  for (const z of [0.25, -0.25]) add(r, f, part('block', { w: 0.1, l: 0.08, h: 0.04, top: 0.6 }, { mat: 'plastic' }), { s: 0, f: 2, u: 0, v: z / 0.3 });
  const m = add(r, f, part('motor', { r: 0.14 }), top(r));
  const d = add(r, m, part('dome', { r: 0.5, h: 0.2, top: 0.7 }, { mat: 'alu' }));
  add(r, d, part('spike', { h: 0.24, r: 0.06 }, { paint: RED, tilt: 90, spin: 90 }), { s: 0, f: 2, u: 0, v: 0 }, { copies: 2 });
  add(r, d, part('dome', { r: 0.16, h: 0.08, top: 0.6 }), { s: 0, f: 1, u: 0, v: 0 });
  return r;
};
const lampshadeLarry = (id, name) => {
  const r = start(id, name, { w: 0.5, l: 0.6, h: 0.2, front: 0, back: 0 }, { mat: 'plastic', r: 0.13, w: 0.1, along: [0.55, -0.55] }), f = r.items[0];
  for (const z of [0.25, -0.25]) add(r, f, part('block', { w: 0.1, l: 0.08, h: 0.04, top: 0.6 }, { mat: 'plastic' }), { s: 0, f: 2, u: 0, v: z / 0.3 });
  const m = add(r, f, part('motor', { r: 0.13 }), top(r));
  const d = add(r, m, part('dome', { r: 0.45, h: 0.45, top: 0.45 }, { mat: 'plastic' }));
  add(r, d, part('block', { w: 0.1, l: 0.1, h: 0.16, top: 0.6 }, { mat: 'rubber', tilt: 90, spin: 90 }), { s: 0, f: 2, u: 0, v: -0.6 }, { copies: 4 });
  add(r, d, part('dome', { r: 0.1, h: 0.12, top: 0.7 }, { paint: YELLOW }), { s: 0, f: 1, u: 0, v: 0 });
  return r;
};
const brickBulldog = (id, name) => {
  const r = start(id, name, { w: 0.9, l: 1, h: 0.2, front: 0.2, back: 0.2 }, { mat: 'steel', r: 0.17, w: 0.2 }), f = r.items[0];
  add(r, f, part('wedge', { w: 1, l: 0.3, h: 0.18 }, { paint: WHITE }), { s: 0, f: NOSE, u: 0, v: 0.3 });
  add(r, f, part('wedge', { w: 0.8, l: 0.25, h: 0.18 }), { s: 0, f: TAIL, u: 0, v: 0.3 });
  add(r, f, part('block', { w: 0.6, l: 0.5, h: 0.16, top: 0.8 }, { mat: 'steel' }), top(r));
  add(r, f, part('plate', { w: 0.1, l: 0.5, h: 0.05 }), top(r, 0.39, 0), { mirror: true });
  add(r, f, part('spike', { h: 0.1, r: 0.04 }, { paint: WHITE }), { s: 0, f: SLOPE, u: 0.6, v: 0 }, { mirror: true });
  return r;
};
const bathAdmiral = (id, name) => {
  const r = start(id, name, { w: 0.8, l: 1, h: 0.28, front: 0.3, back: 0.3 }, { mat: 'plastic', r: 0.16, w: 0.14 }), f = r.items[0];
  const body = add(r, f, part('dome', { r: 0.34, h: 0.24, top: 0.6 }), top(r, 0, -0.04));
  const head = add(r, body, part('dome', { r: 0.18, h: 0.26, top: 0.7 }), { s: 0, f: 1, u: 0, v: 0.45 });
  add(r, head, part('wedge', { w: 0.24, l: 0.2, h: 0.08 }, { mat: 'rubber', paint: RED, floor: false }), { s: 0, f: 8, u: 0, v: 0 });
  add(r, f, part('bumper', { w: 1, l: 0.2, h: 0.14 }, { paint: WHITE }), { s: 0, f: NOSE, u: 0, v: 0.3 });
  add(r, f, part('bumper', { w: 0.9, l: 0.14, h: 0.12 }, { paint: WHITE }), { s: 0, f: TAIL, u: 0, v: 0.3 });
  return r;
};

// each robot's main colour, trim and pattern (see livery.js); a part's own paint still wins
const COLOURS = {
  'grit-goblin': [0x2a2e38, 0x5fd13a, 'hazard'],
  'ceiling-fan': [0x1f8fff, 0xeceef2, 'plain'],
  'tin-tiger': [0xff7a1a, 0x23262e, 'stripes'],
  'swirl-snapper': [0x8d96a3, 0x23262e, 'checker'],
  'thwack-badger': [0x39404f, 0xeceef2, 'stripes'],
  'pan-handler': [0xeceef2, 0xe8382f, 'checker'],
  'forklift-fred': [0xffc61a, 0x23262e, 'hazard'],
  'shovel-shogun': [0xb3202a, 0xffc61a, 'flash'],
  'bull-blender': [0x4a5060, 0xe8382f, 'plain'],
  'cement-mixer': [0xff8c00, 0xeceef2, 'stripes'],
  'spin-cyclone': [0xcfd6df, 0x1f8fff, 'flash'],
  'lampshade-larry': [0x8b4fe0, 0xffd21f, 'checker'],
  'brick-bulldog': [0x2a2e38, 0xeceef2, 'checker'],
  'bath-admiral': [0xffd21f, 0xff7a1a, 'plain'],
};
const ROSTER = [
  ['grit-goblin', 'Grit Goblin', 'Bar spinner', 'The biggest single hits.', 'Needs time to spin up.', gritGoblin],
  ['ceiling-fan', 'Ceiling Fan', 'Bar spinner', 'Huge reach over everything.', 'Tall, and wedges slip under the bar.', ceilingFan],
  ['tin-tiger', 'Tin Tiger', 'Saw', 'Safe wedge and steady cutting. Good first robot.', 'Little damage per hit.', tinTiger],
  ['swirl-snapper', 'Swirl Snapper', 'Saw', 'Two big teeth tear armour off.', 'Exposed wheels and heavy recoil.', swirlSnapper],
  ['thwack-badger', 'Thwack Badger', 'Hammer', 'Pecks at the core and can push itself back up.', 'Few hits, and a thin arm.', thwackBadger],
  ['pan-handler', 'Pan Handler', 'Hammer', 'A wide frying pan that rarely misses.', 'Light hits, cracks early.', panHandler, true],
  ['forklift-fred', 'Forklift Fred', 'Lifter', 'Picks others up and carries them.', 'Almost no damage.', forkliftFred],
  ['shovel-shogun', 'Shovel Shogun', 'Lifter', 'The widest scoop wins the ground game.', 'A hit on the arm stops the weapon.', shovelShogun],
  ['bull-blender', 'Bull Blender', 'Drum', 'Compact and throws others upward.', 'Short reach, must face the enemy.', bullBlender],
  ['cement-mixer', 'Cement Mixer', 'Drum', 'Wide hit zone and tough.', 'Slow to spin up and turn.', cementMixer],
  ['spin-cyclone', 'Spin Cyclone', 'Full-body spinner', 'Hits from every side.', 'Slow to spin up, drives poorly while spinning.', spinCyclone],
  ['lampshade-larry', 'Lampshade Larry', 'Full-body spinner', 'Knocks light things around.', 'Very fragile and dizzy.', lampshadeLarry, true],
  ['brick-bulldog', 'Brick Bulldog', 'Pusher', 'Strongest shove and the toughest core.', 'No weapon at all.', brickBulldog],
  ['bath-admiral', 'Bath Admiral', 'Pusher', 'Bouncy rubber shrugs off hits.', 'Slow, and hurts nobody.', bathAdmiral, true],
];
// kinds still to come, shown as locked in the picker
export const WAITING = [['Pop Toad', 'Flipper'], ['Lava Lid', 'Flipper'], ['Heron Beak', 'Crusher'], ['Croc Chomper', 'Crusher'], ['Lobster Lou', 'Grabber'], ['Claw Machine', 'Grabber']];

const describe = ([id, name, kind, good, bad, build, silly]) => ({ id: `rb-${id}`, name, kind, good, bad, silly: !!silly, build: () => { const r = build(`rb-${id}`, name), [main, trim, pattern] = COLOURS[id]; r.livery = { main, trim, pattern }; return r; } });
export const roster = ROSTER.map(describe);
export const stock = (id) => roster.find((q) => q.id === id)?.build();
