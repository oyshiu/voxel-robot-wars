import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Sim, STEP, HALF, TUNE } from './sim.js';
import { lifter, dummy, SHAPE } from './robots.js';
import { partMeshes, wheelMesh, stage } from './view.js';

const $ = (id) => document.getElementById(id), V = THREE.Vector3, Q = THREE.Quaternion;
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 120), scene = new THREE.Scene();
scene.background = new THREE.Color(0x1b1d20); scene.fog = new THREE.Fog(0x1b1d20, 18, 46); scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.6;
{ const d = new THREE.DirectionalLight(0xfff4e2, 2.7); d.position.set(-7, 13, -5); d.castShadow = true; d.shadow.mapSize.set(2048, 2048); Object.assign(d.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 40 }); d.shadow.bias = -0.0005; d.shadow.normalBias = 0.012; scene.add(d); const r = new THREE.DirectionalLight(0x9fc0ff, 0.8); r.position.set(8, 5, 10); scene.add(r); }
if (innerWidth < 800) document.querySelector('#panel details').open = false;
const resize = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }; addEventListener('resize', resize); resize();

// ---------- state ----------
const shape = { ...SHAPE }, tune = { ...TUNE }, keys = new Set(), views = new Map(), world = new THREE.Group(), sparks = []; scene.add(world);
let sim, me, foe, acc = 0, slow = 1, fights = false, yaw = 0, pitch = 0.5, zoom = 0, heading = 0, shake = 0, jump = true, best = { air: 0, hit: 0, flips: 0 }, upside = 0;
const look = new V(), sparkMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.014, 0.014, 0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.9, 0.7), toneMapped: false }), 260); sparkMesh.frustumCulled = false; scene.add(sparkMesh);
const forget = (v) => world.remove(v.o);
function start() {
  for (const v of views.values()) forget(v); views.clear(); sparks.length = 0; sim?.destroy();
  sim = new Sim(RAPIER, tune); sim.tune = tune;
  me = sim.addRobot(lifter(shape), { x: 0, y: 0.01, z: -3.5 }, 0); foe = sim.addRobot(dummy(), { x: 0, y: 0.01, z: 1 }, Math.PI * 0.8, tune.dummy);
  best = { air: 0, hit: 0, flips: 0 }; acc = 0; jump = true; heading = 0; yaw = 0; upside = 0;
}
// swaps in a robot of the new shape where the old one stands
function reshape(who) {
  const old = who === 'me' ? me : foe, p = old.main.body.translation(), f = new V(0, 0, 1).applyQuaternion(new Q().copy(old.main.body.rotation())), a = Math.atan2(f.x, f.z), L = HALF - 1.4, at = { x: Math.max(-L, Math.min(L, p.x)), y: 0.02, z: Math.max(-L, Math.min(L, p.z)) };
  sim.removeRobot(old); if (who === 'me') me = sim.addRobot(lifter(shape), at, a); else foe = sim.addRobot(dummy(), at, a, tune.dummy);
}

// ---------- drawing ----------
function view(p) {
  let v = views.get(p); if (!v) { v = { o: new THREE.Group(), version: -1 }; world.add(v.o); views.set(p, v); }
  const R = p.robot || p.from, dead = !!R?.dead || !p.robot, tag = p.version + (dead ? 0.5 : 0); if (v.version === tag) return v; v.version = tag; v.o.clear();
  for (const part of p.parts) v.o.add(partMeshes(part, dead)); if (p.wheel) v.o.add(wheelMesh(p.wheel, R?.def.glow ?? 0xffffff)); return v;
}
const a = new V(), b = new V(), q = new Q(), r = new Q(), on = (...c) => c.some((k) => keys.has(k));
function think() { // the dummy rams you when asked to, and gets back on its wheels by itself
  const I = foe.input, B = foe.main.body, up = 1 - 2 * (B.rotation().x ** 2 + B.rotation().z ** 2); upside = up < 0.4 ? upside + STEP : 0; I.up = upside > 2.5 && upside < 8;
  if (!fights || foe.dead) { I.f = I.t = 0; return; }
  const p = B.translation(), m = me.main.body.translation(), f = new V(0, 0, 1).applyQuaternion(q.copy(B.rotation())); let d = Math.atan2(m.x - p.x, m.z - p.z) - Math.atan2(f.x, f.z); d = Math.atan2(Math.sin(d), Math.cos(d));
  I.t = Math.max(-0.7, Math.min(0.7, d * 2)); I.f = Math.abs(d) < 0.6 ? (Math.sin(sim.time * 0.9) > -0.55 ? 0.6 : -0.5) : 0;
}
function update(dt) {
  const I = me.input; I.f = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown'); I.t = on('KeyA', 'ArrowLeft') - on('KeyD', 'ArrowRight'); I.flip = on('Space'); I.lift = on('KeyF', 'ShiftLeft'); I.up = on('KeyX');
  acc += Math.min(dt, 0.05) * slow; const t0 = performance.now(); let n = 0;
  while (acc >= STEP) { think(); sim.step(); acc -= STEP; const t = foe.main.body.worldCom(); best.air = Math.max(best.air, t.y - 0.24); if (++n > 8 || performance.now() - t0 > 28) { acc = 0; break; } }
  const f = acc / STEP; for (const [p, v] of views) if (p.gone) { forget(v); views.delete(p); }
  for (const p of sim.pieces) { const v = view(p); v.o.position.copy(a.copy(p.p0).lerp(b.copy(p.p1), f)); v.o.quaternion.copy(q.copy(p.q0).slerp(r.copy(p.q1), f)); }
  for (const e of sim.takeFx()) {
    sound(e); if (e.type === 'flip' && e.robot === foe) { best.flips++; toast(best.flips === 1 ? 'Flipped it!' : `Flipped it! That makes ${best.flips}.`); }
    if (e.type === 'off' && e.name) toast(`${e.robot === me ? 'You lost' : 'The dummy lost'} ${e.name === 'Wheel' ? 'a' : e.robot === me ? 'your' : 'its'} ${e.name.toLowerCase()}`);
    if (e.type === 'dead') toast(e.robot === me ? 'Your robot is out. Press R to restart.' : 'The dummy is knocked out. Press R to restart.');
    if (e.type !== 'hit' || e.soft) continue; if (e.robots[0] && e.robots[1]) best.hit = Math.max(best.hit, e.e); shake = Math.min(0.16, shake + e.e / 22000);
    for (let i = 0; i < Math.min(18, 2 + e.e / 70) && sparks.length < 260; i++) sparks.push({ p: new V().copy(e.p), v: new V(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(2 + Math.random() * 5), t: 0.12 + Math.random() * 0.35 });
  }
  const m = new THREE.Matrix4(), z = new V(0, 0, 1), one = new V(), sd = dt * slow; for (let i = sparks.length - 1; i >= 0; i--) if ((sparks[i].t -= sd) <= 0) sparks.splice(i, 1);
  sparks.forEach((s, i) => { s.v.y -= 16 * sd; s.p.addScaledVector(s.v, sd); if (s.p.y < 0.02) { s.p.y = 0.02; s.v.y *= -0.4; } q.setFromUnitVectors(z, one.copy(s.v).normalize()); m.compose(s.p, q, one.set(1, 1, Math.min(1.6, s.t * 5))); sparkMesh.setMatrixAt(i, m); }); sparkMesh.count = sparks.length; sparkMesh.instanceMatrix.needsUpdate = true;
  follow(dt);
}
function follow(dt) {
  const o = views.get(me.main).o, fw = new V(0, 0, 1).applyQuaternion(o.quaternion), p = o.position.clone().addScaledVector(fw, 1); p.y = o.position.y * 0.6 + 0.4;
  // back off and look up a little while the dummy is in the air
  const t = foe.main.body.worldCom(), high = Math.max(0, t.y - 0.5) * Math.max(0, 1 - Math.hypot(t.x - p.x, t.z - p.z) / 7); zoom += (high - zoom) * (1 - Math.exp(-dt * (high > zoom ? 9 : 2))); p.y += zoom * 0.45;
  if (Math.hypot(fw.x, fw.z) > 0.4) { const d = Math.atan2(fw.x, fw.z) - heading; heading += Math.atan2(Math.sin(d), Math.cos(d)) * (jump ? 1 : 1 - Math.exp(-dt * 2.2)); }
  look.lerp(p, jump ? 1 : 1 - Math.exp(-dt * 5)); jump = false;
  const h = heading + Math.PI + yaw + 0.55, D = 5 + zoom * 1.5, c = Math.cos(pitch) * D, L = HALF - 0.3, cl = (x) => Math.max(-L, Math.min(L, x)), j = () => (Math.random() - 0.5) * shake; shake *= Math.exp(-dt * 9);
  camera.position.set(cl(look.x + Math.sin(h) * c) + j(), look.y + Math.sin(pitch) * D + j(), cl(look.z + Math.cos(h) * c) + j()); camera.lookAt(look);
}

// ---------- sound ----------
let ac = null, muted = false, lastS = 0;
const wake = () => { try { ac ||= new AudioContext(); ac.resume?.().catch(() => {}); } catch { /* no sound here */ } };
function sound(e) {
  if (!ac || muted || ac.state !== 'running' || e.type === 'flip') return; const t = ac.currentTime, big = e.type === 'dead' || e.type === 'off'; if (!big && t - lastS < 0.04) return; lastS = t;
  const v = big ? 0.28 : Math.min(0.28, 0.03 + (e.e || 150) / 7000), L = big ? 0.5 : 0.17, n = ac.createBuffer(1, ac.sampleRate * L, ac.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = n; f.type = 'lowpass'; f.frequency.value = e.soft ? 500 : big ? 900 : 2800; g.gain.value = v; s.connect(f).connect(g).connect(ac.destination); s.start();
  if (e.soft) return; const o = ac.createOscillator(), h = ac.createGain(); o.type = 'square'; o.frequency.setValueAtTime(big ? 120 : 200 + Math.random() * 160, t); o.frequency.exponentialRampToValueAtTime(50, t + 0.2); h.gain.setValueAtTime(v * 0.22, t); h.gain.exponentialRampToValueAtTime(0.001, t + 0.22); o.connect(h).connect(ac.destination); o.start(); o.stop(t + 0.25);
}

// ---------- page ----------
let toastT; const toast = (t) => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, 2400); };
const SLIDERS = [
  ['Nose length', shape, 'length', 0.35, 1, 0.05, (v) => `${Math.round(v * 100)} cm`, 'me'], ['Nose width', shape, 'width', 0.6, 1.4, 0.05, (v) => `${Math.round(v * 100)} cm`, 'me'], ['Nose height', shape, 'height', 0.2, 0.32, 0.02, (v) => `${Math.round(v * 100)} cm`, 'me'],
  ['Flip power', tune, 'flip', 0.4, 2, 0.1, (v) => `${Math.round(v * 100)}%`], ['Dummy weight', tune, 'dummy', 0.5, 3, 0.25, (v) => `${Math.round(foe.mass / foe.weight * v)} kg`, 'foe'], ['Gravity', tune, 'gravity', 0.4, 2.5, 0.1, (v) => `${v.toFixed(1)}×`],
];
const starts = SLIDERS.map(([, o, k]) => o[k]);
function sliders() {
  $('sliders').innerHTML = SLIDERS.map(([n, o, k, lo, hi, st, show], i) => `<label>${n}<output>${show(o[k])}</output><input type="range" data-i="${i}" min="${lo}" max="${hi}" step="${st}" value="${o[k]}"></label>`).join('');
}
$('sliders').addEventListener('input', (e) => { const [, o, k, , , , show, who] = SLIDERS[e.target.dataset.i]; o[k] = +e.target.value; e.target.previousElementSibling.textContent = show(o[k]); if (who) reshape(who); });
$('reset').onclick = () => { SLIDERS.forEach(([, o, k], i) => { o[k] = starts[i]; }); reshape('me'); reshape('foe'); sliders(); };
$('again').onclick = () => { start(); $('again').blur(); };
$('mode').onclick = () => { fights = !fights; $('mode').textContent = fights ? 'Dummy fights back' : 'Dummy stands still'; $('mode').classList.toggle('on', fights); $('mode').blur(); };
$('mute').onclick = () => { muted = !muted; $('mute').textContent = muted ? 'Sound off' : 'Sound on'; $('mute').blur(); };
const setSlow = (v) => { slow = v; $('slow').textContent = v < 1 ? 'Slow motion' : 'Normal speed'; $('slow').classList.toggle('on', v < 1); }; $('slow').onclick = () => { setSlow(slow < 1 ? 1 : 0.2); $('slow').blur(); };
addEventListener('keydown', (e) => { wake(); if (e.code === 'Space' || e.code.startsWith('Arrow')) { e.preventDefault(); if (document.activeElement?.type === 'range') document.activeElement.blur(); } if (e.metaKey || e.ctrlKey) return; if (!e.repeat) { if (e.code === 'KeyR') start(); if (e.code === 'KeyT') setSlow(slow < 1 ? 1 : 0.2); } keys.add(e.code); });
addEventListener('keyup', (e) => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
for (const el of document.querySelectorAll('[data-hold]')) { const k = el.dataset.hold; el.onpointerdown = (e) => { wake(); e.preventDefault(); el.setPointerCapture(e.pointerId); keys.add(k); }; el.onpointerup = el.onpointercancel = () => keys.delete(k); }
let drag = null; $('c').onpointerdown = (e) => { wake(); drag = [e.clientX, e.clientY]; $('c').setPointerCapture(e.pointerId); }; $('c').onpointermove = (e) => { if (!drag) return; yaw -= (e.clientX - drag[0]) * 0.006; pitch = Math.max(0.08, Math.min(1.35, pitch + (e.clientY - drag[1]) * 0.005)); drag = [e.clientX, e.clientY]; }; $('c').onpointerup = $('c').onpointercancel = () => { drag = null; };
let hudT = 0;
function hud(dt) {
  if ((hudT -= dt) > 0) return; hudT = 0.12; const pct = (R) => Math.ceil(R.health * 100);
  $('meBar').style.width = `${pct(me)}%`; $('foeBar').style.width = `${pct(foe)}%`; $('mePct').textContent = me.dead ? 'Knocked out' : `${pct(me)}%`; $('foePct').textContent = foe.dead ? 'Knocked out' : `${pct(foe)}%`;
  $('air').textContent = `${best.air.toFixed(1)} m`; $('flips').textContent = best.flips; $('hit').textContent = `${(best.hit / 1000).toFixed(1)} kJ`;
}
let last = 0; function frame(t) { const dt = Math.min(0.1, (t - last) / 1000 || 0); last = t; update(dt); hud(dt); renderer.render(scene, camera); requestAnimationFrame(frame); }
RAPIER.init().then(() => { stage(scene); start(); sliders(); document.body.dataset.mode = 'arena'; requestAnimationFrame(frame); window.vrw = { tick(dt) { update(dt); hud(dt); }, draw(dt) { update(dt); hud(dt); renderer.render(scene, camera); }, keys, start, get sim() { return sim; }, get me() { return me; }, get foe() { return foe; }, get best() { return best; }, cam(y, p) { yaw = y; pitch = p; jump = true; } }; }).catch((e) => { $('loading').textContent = `This browser could not start the game: ${e.message}`; });
