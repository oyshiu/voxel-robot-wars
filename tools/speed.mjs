// Measures one heavy fight, so every change can be checked against what a mid-range phone can take.
//   npm run speed             the physics
//   npm run speed -- --page   also how much there is to draw (needs `npm run build:shapes` first, and Chromium: set CHROME to its path)
//   npm run speed -- --traps  the same fight in an arena full of traps (can be combined with --page)
// Close other heavy programs first. A phone counts as PHONE times slower than the computer this budget was set on;
// the speed of other computers is taken out with a small fixed test. It is an estimate and does not replace a try on a real phone.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../shapes/src/sim.js';
import { pilot } from '../shapes/src/pilot.js';
import { pair, ready, busy } from './heavy.mjs';

const PHONE = 5, FIXED = 230; // ms the fixed test took on the computer the budget was set on
export const BUDGET = { usual: 6, slowest: 14, calls: 250, triangles: 150000 }; // ms of physics per picture at 60 a second, normally and in the slowest 1%; meshes and triangles to draw
const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length, at = (l, q) => [...l].sort((a, b) => a - b)[Math.floor(l.length * q)];

// the same pile of boxes every time
function fixed() {
  const w = new RAPIER.World({ x: 0, y: -9.81, z: 0 }), t0 = performance.now(); w.createCollider(RAPIER.ColliderDesc.cuboid(20, 0.5, 20));
  for (let i = 0; i < 120; i++) w.createCollider(RAPIER.ColliderDesc.cuboid(0.3, 0.3, 0.3), w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation((i % 5) * 0.62, 1 + Math.floor(i / 25) * 0.7, (Math.floor(i / 5) % 5) * 0.62).setCanSleep(false)));
  for (let i = 0; i < 240; i++) w.step(); w.free(); return performance.now() - t0;
}
// both robots fight on whatever happens, and lose pieces quickly
export function physics(seed, time = 20, arena = null) {
  const s = new Sim(RAPIER, { damage: 3 }, seed, arena), [A, B] = pair().map(ready).map((d, i) => s.addRobot(d, { x: 0, y: 0.01, z: i ? 1 : -2 }, i * Math.PI)), ms = []; let pieces = 0;
  for (const R of [A, B]) R.hp = R.maxHp *= 1000;
  while (s.time < time) { const t = performance.now(); for (let i = 0; i < 2; i++) { pilot(s, A, B, { phase: 0 }); pilot(s, B, A, { phase: 1 }); s.step(); } s.takeFx(); ms.push(performance.now() - t); pieces = Math.max(pieces, s.pieces.size); }
  s.destroy(); return { ms: ms.slice(60), pieces }; // the first second is the program warming up
}
async function drawing(ground) {
  const file = fileURLToPath(new URL('../shapes/dist/index.html', import.meta.url)), chrome = process.env.CHROME || ['/opt/pw-browsers/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p));
  if (!existsSync(file) || !chrome) throw new Error(chrome ? 'Run `npm run build:shapes` first.' : 'Set CHROME to the path of Chrome or Chromium.');
  const { default: puppeteer } = await import('puppeteer-core'), b = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  try {
    const p = await b.newPage(); await p.setViewport({ width: 844, height: 390 }); await p.goto(`file://${file}`); await p.waitForFunction(() => window.vrw && document.body.dataset.mode === 'editor');
    return await p.evaluate((defs, ground) => { const { arena, renderer, toArena, draw } = window.vrw; window.requestAnimationFrame = () => 0; toArena(); arena.ground = ground; arena.start(...defs); arena.fights = true; for (const R of arena.sim.robots) R.hp = R.maxHp *= 1000; arena.tune.damage = 3; let calls = 0, triangles = 0; for (let i = 0; i < 12; i++) { for (let k = 0; k < 40; k++) arena.update(1 / 60); draw(1 / 60); calls = Math.max(calls, renderer.info.render.calls); triangles = Math.max(triangles, renderer.info.render.triangles); } return { calls, triangles }; }, pair().map(ready), ground);
  } finally { await b.close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: o } = parseArgs({ options: { page: { type: 'boolean' }, traps: { type: 'boolean' } } }); await RAPIER.init(); fixed(); const speed = Math.min(...[0, 0, 0, 0].map(fixed)) / FIXED, runs = [1, 2, 3].map((n) => physics(n, 20, o.traps ? busy() : null)), k = PHONE / speed; let bad = false;
  const line = (name, v, most, unit = '') => { if (v > most) bad = true; console.log(`${name.padEnd(34)}${v.toFixed(unit ? 1 : 0).padStart(9)}${unit}   budget ${most}${unit}   ${v > most ? 'TOO HEAVY' : 'ok'}`); };
  console.log(`Two heavy robots fighting, up to ${Math.max(...runs.map((r) => r.pieces))} moving pieces. Times are for a mid-range phone, estimated.\n`);
  line('Physics per picture', k * Math.min(...runs.map((r) => mean(r.ms))), BUDGET.usual, ' ms'); line('Physics, slowest 1% of pictures', k * Math.min(...runs.map((r) => at(r.ms, 0.99))), BUDGET.slowest, ' ms');
  if (o.page) { const d = await drawing(o.traps ? busy() : null); line('Meshes to draw', d.calls, BUDGET.calls); line('Triangles to draw', d.triangles, BUDGET.triangles); }
  if (process.env.FIXED) console.log(`fixed test: ${(speed * FIXED).toFixed(1)} ms`); process.exitCode = bad ? 1 : 0;
}
