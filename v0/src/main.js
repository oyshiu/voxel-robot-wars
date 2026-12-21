import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { PARTS, PART_KEYS, PRESETS, GRID, MAX_MASS, buildPartMesh, robotMass, bodyMat, teamGlow, TEAM_CSS, C } from './parts.js';

const $ = (id) => document.getElementById(id);
const V3 = THREE.Vector3;
const tmpV = new V3(), tmpV2 = new V3(), tmpV3 = new V3(), tmpQ = new THREE.Quaternion();
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ====================== storage ======================
const hot = window.claude?.hot;
let state = { garage: PRESETS.map((p) => structuredClone(p)), sel: [0, 1], cpu: { on: true, lvl: 1 } };
function loadState(d) {
  queueMicrotask(() => { state.cpu ||= { on: true, lvl: 1 }; });
  if (d && Array.isArray(d.garage) && d.garage.length) { state = d; return; }
  try { const s = JSON.parse(localStorage.getItem('vrw_state') || 'null'); if (s && s.garage?.length) state = s; } catch (e) { /* ignore */ }
}
function save() { try { localStorage.setItem('vrw_state', JSON.stringify(state)); } catch (e) { /* ignore */ } }
hot?.snapshot?.(() => state);

// ====================== renderer ======================
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(new THREE.Scene(), camera);
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0.45, 0.92);
composer.addPass(renderPass); composer.addPass(bloom); composer.addPass(new OutputPass());
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

function lights(scene, size = 16) {
  scene.add(new THREE.HemisphereLight(0xc4cad6, 0x26282c, 1.1));
  const d = new THREE.DirectionalLight(0xffffff, 2.4);
  d.position.set(-8, 18, -6);
  d.castShadow = true;
  d.shadow.mapSize.set(2048, 2048);
  Object.assign(d.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 1, far: 60 });
  d.shadow.bias = -0.0005; d.shadow.normalBias = 0.02; d.shadow.radius = 4;
  scene.add(d);
  const rim = new THREE.DirectionalLight(0x9fb4ff, 0.6); rim.position.set(10, 6, 12); scene.add(rim);
}

function canvasTex(w, h, draw, rep = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 8;
  return t;
}
const floorTex = (rep) => canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#44474d'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${rand(0.02, 0.06)})`; g.fillRect(rand(0, w), rand(0, h), rand(2, 18), rand(1, 3)); }
  g.strokeStyle = '#2f3135'; g.lineWidth = 6; g.strokeRect(0, 0, w, h);
  g.strokeStyle = '#55595f'; g.lineWidth = 2; g.strokeRect(5, 5, w - 10, h - 10);
  g.fillStyle = '#2f3135'; for (const [x, y] of [[14, 14], [w - 14, 14], [14, h - 14], [w - 14, h - 14]]) { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
}, rep);
const hazardTex = (rep) => canvasTex(128, 32, (g, w, h) => {
  g.fillStyle = '#1e1f22'; g.fillRect(0, 0, w, h); g.fillStyle = '#e7b416';
  for (let x = -h; x < w + h; x += 32) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h); g.lineTo(x + 16 + h, 0); g.lineTo(x + h, 0); g.fill(); }
}, rep);

// ====================== audio ======================
let actx = null;
function audio() { if (!actx) { try { actx = new AudioContext(); } catch (e) { return null; } } if (actx.state === 'suspended') actx.resume(); return actx; }
let lastSnd = 0;
function sfx(kind, vol = 1) {
  const a = actx; if (!a || a.state !== 'running') return;
  const now = a.currentTime; if (kind === 'hit' && now - lastSnd < 0.04) return; lastSnd = now;
  const g = a.createGain(); g.connect(a.destination);
  const v = clamp(vol, 0.05, 1) * 0.35;
  if (kind === 'boom' || kind === 'hit' || kind === 'break') {
    const len = kind === 'boom' ? 0.9 : kind === 'break' ? 0.35 : 0.15;
    const b = a.createBuffer(1, a.sampleRate * len, a.sampleRate); const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** (kind === 'boom' ? 2 : 3);
    const s = a.createBufferSource(); s.buffer = b;
    const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = kind === 'boom' ? 600 : kind === 'break' ? 2400 : 3800;
    s.connect(f); f.connect(g); g.gain.value = v * (kind === 'boom' ? 2 : 1); s.start();
  }
  if (kind === 'hit' || kind === 'clang') {
    const o = a.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(rand(180, 320), now); o.frequency.exponentialRampToValueAtTime(60, now + 0.2);
    const og = a.createGain(); og.gain.setValueAtTime(v * 0.4, now); og.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    o.connect(og); og.connect(a.destination); o.start(); o.stop(now + 0.3);
  }
  if (kind === 'flip') {
    const o = a.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(90, now); o.frequency.exponentialRampToValueAtTime(400, now + 0.15);
    const og = a.createGain(); og.gain.setValueAtTime(v * 0.5, now); og.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    o.connect(og); og.connect(a.destination); o.start(); o.stop(now + 0.3);
  }
}

// ====================== input ======================
const keys = new Set();
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  keys.add(e.code);
  if (mode === 'battle' && /^(Arrow|Space|Slash)/.test(e.code)) e.preventDefault();
  if (mode === 'battle' && e.code === 'Escape') battle?.test ? exitTest() : toMenu();
  if (mode === 'battle' && battle?.test && e.code === 'KeyT') { respawn(0); respawn(1); }
  if (mode === 'builder') builderKey(e);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const KEYMAP = [
  { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', spinner: 'KeyF', hammer: 'KeyG', flipper: 'KeyH' },
  { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', spinner: 'Comma', hammer: 'Period', flipper: 'Slash' },
];
function readBoth() {
  const a = readInput(0), b = readInput(1);
  return { thr: a.thr || b.thr, turn: a.turn || b.turn, w: { spinner: a.w.spinner || b.w.spinner, hammer: a.w.hammer || b.w.hammer, flipper: a.w.flipper || b.w.flipper } };
}
function readInput(team) {
  const k = KEYMAP[team];
  let thr = (keys.has(k.up) ? 1 : 0) - (keys.has(k.down) ? 1 : 0);
  let turn = (keys.has(k.right) ? 1 : 0) - (keys.has(k.left) ? 1 : 0);
  const w = { spinner: keys.has(k.spinner), hammer: keys.has(k.hammer), flipper: keys.has(k.flipper) };
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
  const p = pads[team];
  if (p) {
    const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
    if (Math.abs(ay) > 0.15) thr = -ay; if (Math.abs(ax) > 0.15) turn = ax;
    if (p.buttons[12]?.pressed) thr = 1; if (p.buttons[13]?.pressed) thr = -1;
    if (p.buttons[14]?.pressed) turn = -1; if (p.buttons[15]?.pressed) turn = 1;
    w.spinner ||= !!p.buttons[0]?.pressed || !!p.buttons[7]?.pressed;
    w.hammer ||= !!p.buttons[2]?.pressed;
    w.flipper ||= !!p.buttons[1]?.pressed;
  }
  return { thr, turn, w };
}

// ====================== physics world / battle ======================
let world = null, eventQueue = null;
let battle = null; // { scene, robots, chunks, debris, sparks, t, over, ... }
const colMap = new Map();

const cellLocal = (c) => new V3(c.x - 3, c.y + 0.5, c.z - 3);
const cellQuat = (c) => new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), ((c.r || 0) * Math.PI) / 2);
const key3 = (x, y, z) => x + ',' + y + ',' + z;
const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

function connected(cells) { // cells: [{x,y,z,k}] -> Set of keys connected to core
  const m = new Map(cells.map((c) => [key3(c.x, c.y, c.z), c]));
  const core = cells.find((c) => c.k === 'core');
  const seen = new Set(); if (!core) return seen;
  const st = [core];
  seen.add(key3(core.x, core.y, core.z));
  while (st.length) {
    const c = st.pop();
    for (const [dx, dy, dz] of N6) { const k = key3(c.x + dx, c.y + dy, c.z + dz); if (m.has(k) && !seen.has(k)) { seen.add(k); st.push(m.get(k)); } }
  }
  return seen;
}

function colliderDesc(cell) {
  const p = PARTS[cell.k];
  let d, vol;
  if (p.collider === 'wheel') { d = RAPIER.ColliderDesc.ball(0.6); vol = 0.9; d.setFriction(0.0); }
  else if (p.collider === 'wedge') {
    const h = 0.49;
    d = RAPIER.ColliderDesc.convexHull(new Float32Array([-h, -h, -h, h, -h, -h, -h, h, -h, h, h, -h, -h, -h, h, h, -h, h, -h, -h + 0.12, h, h, -h + 0.12, h]));
    vol = 0.56; d.setFriction(0.25);
  } else { d = RAPIER.ColliderDesc.cuboid(0.48, 0.48, 0.48); vol = 0.88; d.setFriction(0.35); }
  const l = cell.local;
  const cq = cell.q;
  d.setTranslation(l.x, l.y, l.z).setRotation({ x: cq.x, y: cq.y, z: cq.z, w: cq.w }).setDensity(p.mass / vol).setRestitution(0.15)
    .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(900);
  return d;
}

function makeBodyGroup(scene) { const g = new THREE.Group(); scene.add(g); return g; }

function spawnRobot(def, team, pos, yaw) {
  const B = battle;
  const ok = connected(def.cells);
  const q = new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), yaw);
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z)
    .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setLinearDamping(0.15).setAngularDamping(0.8).setCcdEnabled(true));
  const group = makeBodyGroup(B.scene);
  const R = { team, name: def.name, body, group, cells: [], map: new Map(), alive: true, core: null, stuck: 0, maxHp: 0, input: null, glow: teamGlow[team] };
  for (const c of def.cells) {
    if (!ok.has(key3(c.x, c.y, c.z))) continue;
    const p = PARTS[c.k];
    const m = buildPartMesh(c.k, team);
    const cell = { k: c.k, x: c.x, y: c.y, z: c.z, local: cellLocal(c), q: cellQuat(c), r: c.r || 0, hp: p.hp, maxHp: p.hp, owner: R, body, mesh: m.group, holder: m.holder, sub: m.sub, mat: m.mat, flash: 0, cd: 0, spin: 0, t: 99, hit: false, bump: 0 };
    m.group.position.copy(cell.local); m.group.quaternion.copy(cell.q);
    group.add(m.group);
    cell.collider = world.createCollider(colliderDesc(cell), body);
    colMap.set(cell.collider.handle, cell);
    R.cells.push(cell); R.map.set(key3(c.x, c.y, c.z), cell);
    R.maxHp += p.hp;
    if (c.k === 'core') R.core = cell;
  }
  B.bodies.push({ body, group });
  return R;
}

function cellWorld(cell, out = new V3(), offset = null) {
  const t = cell.body.translation(), r = cell.body.rotation();
  out.copy(cell.local); if (offset) out.add(tmpV3.copy(offset).applyQuaternion(cell.q));
  return out.applyQuaternion(tmpQ.set(r.x, r.y, r.z, r.w)).add(tmpV2.set(t.x, t.y, t.z));
}
function bodyQuat(body, out = new THREE.Quaternion()) { const r = body.rotation(); return out.set(r.x, r.y, r.z, r.w); }

// ---------- effects ----------
const sparkGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
const sparkMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.6, 0.5), toneMapped: false });
function sparks(p, n = 10, power = 1) {
  for (let i = 0; i < n; i++) {
    let s = battle.sparks.find((x) => x.life <= 0);
    if (!s) { if (battle.sparks.length > 160) return; s = { m: new THREE.Mesh(sparkGeo, sparkMat), v: new V3(), life: 0 }; battle.scene.add(s.m); battle.sparks.push(s); }
    s.m.visible = true; s.m.position.copy(p); s.life = rand(0.2, 0.45);
    s.v.set(rand(-1, 1), rand(0.3, 1.4), rand(-1, 1)).normalize().multiplyScalar(rand(3, 9) * power);
  }
}
const debrisGeo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
const debrisMats = {};
function debris(p, vel, color, n = 6) {
  const B = battle;
  if (!debrisMats[color]) debrisMats[color] = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2 });
  for (let i = 0; i < n; i++) {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x + rand(-0.3, 0.3), p.y + rand(-0.3, 0.3), p.z + rand(-0.3, 0.3))
      .setLinvel(vel.x + rand(-5, 5), vel.y + rand(2, 7), vel.z + rand(-5, 5)).setAngvel({ x: rand(-15, 15), y: rand(-15, 15), z: rand(-15, 15) }));
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.1, 0.1, 0.1).setDensity(2).setFriction(0.7).setRestitution(0.3), body);
    const m = new THREE.Mesh(debrisGeo, debrisMats[color]); m.castShadow = true; B.scene.add(m);
    B.debris.push({ body, group: m, life: rand(4, 7) });
  }
  while (B.debris.length > 260) removeDebris(B.debris.shift());
}
function removeDebris(d) { world.removeRigidBody(d.body); battle.scene.remove(d.group); }

function shake(a) { battle.shake = Math.min(1.2, battle.shake + a); }

// ---------- damage ----------
function damageCell(cell, amount, at) {
  const R = cell.owner;
  if (!R || !R.alive || amount <= 0 || battle.over) return;
  cell.hp -= amount; cell.flash = 1;
  if (battle.test && R.team === 1) battle.lastHit = { amt: amount, t: 2.5 };
  if (at) sparks(at, Math.min(18, 4 + amount / 4), 0.6 + amount / 60);
  sfx('hit', amount / 40);
  if (cell.hp <= 0) destroyCell(cell);
}

function destroyCell(cell) {
  const R = cell.owner;
  const wp = cellWorld(cell);
  const lv = R.body.linvel();
  removeCellFromRobot(cell);
  world.removeCollider(cell.collider, true);
  R.group.remove(cell.mesh);
  debris(wp, lv, PARTS[cell.k].color, cell.k === 'core' ? 10 : 6);
  sparks(wp, 16, 1.2);
  sfx('break', 0.8); shake(0.25);
  if (cell.k === 'core') { killRobot(R); return; }
  splitCheck(R);
  R.body.recomputeMassPropertiesFromColliders();
}
function removeCellFromRobot(cell) {
  const R = cell.owner;
  colMap.delete(cell.collider.handle);
  R.cells.splice(R.cells.indexOf(cell), 1);
  R.map.delete(key3(cell.x, cell.y, cell.z));
  cell.owner = null;
}

function splitCheck(R) {
  const seen = connected(R.cells);
  const loose = R.cells.filter((c) => !seen.has(key3(c.x, c.y, c.z)));
  if (!loose.length) return;
  // group loose cells into components
  const left = new Set(loose);
  while (left.size) {
    const start = left.values().next().value; left.delete(start);
    const comp = [start], st = [start];
    while (st.length) {
      const c = st.pop();
      for (const o of [...left]) if (Math.abs(o.x - c.x) + Math.abs(o.y - c.y) + Math.abs(o.z - c.z) === 1) { left.delete(o); comp.push(o); st.push(o); }
    }
    detach(R, comp, 2.5);
  }
}

function detach(R, comp, kick = 0) {
  const B = battle;
  const t = R.body.translation(), r = R.body.rotation();
  const center = new V3(); for (const c of comp) center.add(cellWorld(c, tmpV)); center.divideScalar(comp.length);
  const v = R.body.velocityAtPoint({ x: center.x, y: center.y, z: center.z }), w = R.body.angvel();
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(t.x, t.y, t.z).setRotation(r)
    .setLinvel(v.x, v.y, v.z).setAngvel(w).setLinearDamping(0.1).setAngularDamping(0.3));
  const group = makeBodyGroup(B.scene);
  for (const c of comp) {
    const hp = c.hp;
    if (c.owner) removeCellFromRobot(c);
    world.removeCollider(c.collider, true);
    c.body = body;
    c.collider = world.createCollider(colliderDesc(c), body);
    c.hp = hp;
    group.add(c.mesh);
  }
  if (kick) {
    const dir = center.clone().sub(tmpV.set(t.x, t.y, t.z)).setY(0).normalize();
    body.applyImpulse({ x: dir.x * kick * comp.length, y: kick * comp.length * 1.2, z: dir.z * kick * comp.length }, true);
    body.applyTorqueImpulse({ x: rand(-2, 2), y: rand(-2, 2), z: rand(-2, 2) }, true);
  }
  B.chunks.push({ body, group, cells: comp, life: 24 });
  B.bodies.push({ body, group });
  while (B.chunks.length > 50) removeChunk(B.chunks.shift());
  R.body.recomputeMassPropertiesFromColliders();
}
function removeChunk(ch) {
  world.removeRigidBody(ch.body); battle.scene.remove(ch.group);
  battle.bodies = battle.bodies.filter((b) => b.body !== ch.body);
}

function killRobot(R, reason = 'core') {
  if (!R.alive) return;
  R.alive = false;
  if (reason === 'core') {
    const cells = R.cells.slice();
    for (const c of cells) detach(R, [c], rand(4, 7));
    sfx('boom', 1); shake(1);
    const p = new V3(); const t = R.body.translation(); p.set(t.x, t.y + 0.6, t.z);
    sparks(p, 40, 2);
  }
  endBattle(1 - R.team, reason);
}

// ---------- arena ----------
const ARENA = 13, PIT = { x0: 6, x1: 10, z0: -2, z1: 2 };
function buildArena(scene, physics) {
  scene.background = new THREE.Color(0x17191c);
  scene.fog = new THREE.Fog(0x17191c, 40, 80);
  lights(scene);
  const fmat = new THREE.MeshStandardMaterial({ map: floorTex(13), roughness: 0.85, metalness: 0.1 });
  const S = ARENA;
  // floor pieces around the pit: [x0,x1,z0,z1]
  const pieces = [[-S, PIT.x0, -S, S], [PIT.x1, S, -S, S], [PIT.x0, PIT.x1, -S, PIT.z0], [PIT.x0, PIT.x1, PIT.z1, S]];
  for (const [x0, x1, z0, z1] of pieces) {
    const w = x1 - x0, d = z1 - z0;
    const geo = new THREE.BoxGeometry(w, 1, d);
    // keep tiles aligned: scale uvs by size
    const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 26 + (x0 + S) / 26, uv.getY(i) * d / 26 + (z0 + S) / 26);
    const m = new THREE.Mesh(geo, fmat); m.position.set((x0 + x1) / 2, -0.5, (z0 + z1) / 2); m.receiveShadow = true; scene.add(m);
    if (physics) world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, 0.5, d / 2).setTranslation((x0 + x1) / 2, -0.5, (z0 + z1) / 2).setFriction(0.7));
  }
  // pit border + walls
  const hz = new THREE.MeshStandardMaterial({ map: hazardTex(4), roughness: 0.7 });
  const pw = PIT.x1 - PIT.x0, pd = PIT.z1 - PIT.z0;
  for (const [x, z, w, d] of [[(PIT.x0 + PIT.x1) / 2, PIT.z0 - 0.15, pw + 0.3, 0.3], [(PIT.x0 + PIT.x1) / 2, PIT.z1 + 0.15, pw + 0.3, 0.3], [PIT.x0 - 0.15, 0, 0.3, pd], [PIT.x1 + 0.15, 0, 0.3, pd]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), hz); m.position.set(x, 0.01, z); scene.add(m);
  }
  const pitIn = new THREE.Mesh(new THREE.BoxGeometry(pw, 8, pd), new THREE.MeshStandardMaterial({ color: 0x0a0a0b, side: THREE.BackSide, roughness: 1 }));
  pitIn.position.set((PIT.x0 + PIT.x1) / 2, -4.01, 0); scene.add(pitIn);
  const pitGlow = new THREE.Mesh(new THREE.PlaneGeometry(pw, pd), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.25, 0.1), toneMapped: false }));
  pitGlow.rotation.x = -Math.PI / 2; pitGlow.position.set((PIT.x0 + PIT.x1) / 2, -7.9, 0); scene.add(pitGlow);
  const wmat = new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.6, metalness: 0.3 });
  const strip = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 1.25, 1.4), toneMapped: false });
  for (const [x, z, w, d] of [[0, -S - 0.5, 2 * S + 2, 1], [0, S + 0.5, 2 * S + 2, 1], [-S - 0.5, 0, 1, 2 * S], [S + 0.5, 0, 1, 2 * S]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 2.2, d), wmat); m.position.set(x, 1.1, z); m.castShadow = m.receiveShadow = true; scene.add(m);
    const s = new THREE.Mesh(new THREE.BoxGeometry(w * 0.999, 0.08, d * 1.02), strip); s.position.set(x, 1.7, z); scene.add(s);
    if (physics) world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, 2.5, d / 2).setTranslation(x, 2.5, z).setFriction(0.3));
  }
  // spawn pads
  for (const t of [0, 1]) {
    const pad = new THREE.Mesh(new THREE.RingGeometry(3.3, 3.6, 48), teamGlow[t]);
    pad.rotation.x = -Math.PI / 2; pad.position.set(0, 0.01, t ? 7 : -7); scene.add(pad);
  }
}

// ---------- battle lifecycle ----------
const DUMMY = { id: 'dummy', name: 'Training dummy', cells: [] };
for (let x = 2; x <= 4; x++) for (let y = 0; y <= 1; y++) for (let z = 2; z <= 4; z++) DUMMY.cells.push({ k: x === 3 && y === 0 && z === 3 ? 'core' : 'light', x, y, z });
const SPAWN = { fight: [[0, -7, 0], [0, 7, Math.PI]], test: [[0, -5, 0], [0, 2.5, Math.PI]] };
function startBattle(opts = {}) {
  audio();
  if (battle) disposeBattle();
  world = new RAPIER.World({ x: 0, y: -20, z: 0 });
  world.timestep = 1 / 60;
  eventQueue = new RAPIER.EventQueue(true);
  colMap.clear();
  const scene = new THREE.Scene();
  const test = !!opts.test;
  battle = { scene, test, robots: [], chunks: [], debris: [], sparks: [], bodies: [], t: 0, countdown: test ? 0 : 3.2, over: false, shake: 0, acc: 0, time: 180, camPos: new V3(-22, 18, 0), camLook: new V3(), respawn: [0, 0], lastHit: null };
  buildArena(scene, true);
  battle.cpu = !test && !!state.cpu?.on;
  battle.defs = test ? [opts.def, DUMMY] : state.sel.map((i) => state.garage[i] || state.garage[0]);
  battle.robots = [0, 1].map((t) => spawnAt(t));
  document.body.dataset.test = test ? '1' : '';
  renderPass.scene = scene;
  setMode('battle');
  $('hudName0').textContent = battle.robots[0].name; $('hudName1').textContent = battle.robots[1].name;
  $('result').hidden = true;
}
function spawnAt(t) {
  const [x, z, yaw] = SPAWN[battle.test ? 'test' : 'fight'][t];
  return spawnRobot(battle.defs[t], t, new V3(x, 0.15, z), yaw);
}
function respawn(t) {
  const R = battle.robots[t];
  for (const c of R.cells) colMap.delete(c.collider.handle);
  world.removeRigidBody(R.body); battle.scene.remove(R.group);
  battle.bodies = battle.bodies.filter((b) => b.body !== R.body);
  battle.robots[t] = spawnAt(t);
  battle.respawn[t] = 0;
}
function exitTest() {
  disposeBattle();
  document.body.dataset.test = '';
  renderPass.scene = bld.scene;
  camera.position.copy(bld.camSave[0]); bld.controls.target.copy(bld.camSave[1]);
  bld.controls.enabled = true; bld.controls.update();
  setMode('builder');
}
function disposeBattle() {
  battle.scene.traverse((o) => { if (o.isMesh && o.material !== bodyMat && o.material.isMeshStandardMaterial && o.material.vertexColors) o.material.dispose(); });
  world.free(); world = null; battle = null;
}
function endBattle(winner, reason) {
  if (battle.test) { const t = 1 - winner; if (!battle.respawn[t]) battle.respawn[t] = 2; return; }
  if (battle.over) return;
  battle.over = true; battle.endT = 0;
  const R = battle.robots[winner];
  const why = { core: 'Core destroyed', pit: 'Into the pit', stuck: 'Immobilised', time: 'Judges decision' }[reason] || '';
  setTimeout(() => {
    if (!battle) return;
    $('resWho').textContent = winner < 0 ? 'Draw' : `${R.name} wins`;
    $('resWho').style.color = winner < 0 ? '' : TEAM_CSS[winner];
    $('resWhy').textContent = (winner < 0 ? '' : `Player ${winner + 1} · `) + why;
    $('result').hidden = false;
  }, 1600);
}

// ---------- per-step logic ----------
const FWD = new V3(0, 0, 1), RIGHT = new V3(1, 0, 0), UP = new V3(0, 1, 0);
function driveRobot(R, dt) {
  const inp = R.input;
  const body = R.body;
  const q = bodyQuat(body);
  const fwd = FWD.clone().applyQuaternion(q); fwd.y = 0;
  if (fwd.lengthSq() < 0.01) return;
  fwd.normalize();
  const side = new V3().crossVectors(UP, fwd); // points to robot's local +x
  const wheels = R.cells.filter((c) => c.k === 'wheel');
  const grounded = [];
  for (const c of wheels) {
    const p = cellWorld(c);
    const hit = world.castRay(new RAPIER.Ray({ x: p.x, y: p.y, z: p.z }, { x: 0, y: -1, z: 0 }), 0.85, true, undefined, undefined, undefined, body);
    c.grounded = !!hit;
    if (hit) grounded.push([c, p]);
  }
  R.grounded = grounded.length;
  if (!grounded.length) return;
  const share = body.mass() / grounded.length;
  const VMAX = 7.5, W = 2.6, ACC = 22;
  const com = body.worldCom();
  const wq = new THREE.Quaternion();
  for (const [c, p] of grounded) {
    const v = body.velocityAtPoint({ x: p.x, y: p.y, z: p.z });
    // wheel's own rolling direction (parts can be rotated)
    const wf = FWD.clone().applyQuaternion(wq.copy(q).multiply(c.q)); wf.y = 0;
    if (wf.lengthSq() < 0.01) continue;
    wf.normalize();
    const ws = new V3().crossVectors(UP, wf);
    // desired velocity at this wheel: forward drive + yaw rotation about the centre of mass
    const rx = p.x - com.x, rz = p.z - com.z, wy = -inp.turn * W;
    const sp = inp.thr * VMAX * (inp.thr < 0 ? 0.7 : 1);
    const dx = fwd.x * sp + wy * rz, dz = fwd.z * sp - wy * rx;
    const target = dx * wf.x + dz * wf.z;
    const vf = v.x * wf.x + v.z * wf.z;
    const vl = v.x * ws.x + v.z * ws.z;
    const dv = clamp(target - vf, -ACC * dt, ACC * dt);
    const imp = wf.clone().multiplyScalar(dv * share).addScaledVector(ws, -vl * share * 0.55);
    body.applyImpulseAtPoint({ x: imp.x, y: 0, z: imp.z }, { x: p.x, y: p.y - 0.2, z: p.z }, true);
    c.roll = vf;
  }
}

function enemyCellsNear(R, point, radius) {
  const out = [];
  for (const E of battle.robots) {
    if (E === R || !E.alive) continue;
    for (const c of E.cells) { const d = cellWorld(c, tmpV).distanceTo(point); if (d < radius) out.push([d, c]); }
  }
  return out.sort((a, b) => a[0] - b[0]);
}

const HAMMER_REST = -0.45, HAMMER_HIT = 2.15, ARM = 1.55;
function weapons(R, dt) {
  const inp = R.input;
  const q = bodyQuat(R.body);
  const myMass = R.body.mass();
  for (const c of R.cells) {
    c.cd -= dt; c.t += dt;
    const p = PARTS[c.k];
    if (p.weapon === 'spinner') {
      c.spin = inp.w.spinner ? Math.min(1, c.spin + dt * 1.4) : Math.max(0, c.spin - dt * 0.5);
      if (c.spin > 0.3 && c.cd <= 0) {
        const center = cellWorld(c, new V3(), new V3(...p.subPos));
        const hits = enemyCellsNear(R, center, 1.2);
        if (hits.length) {
          const [, e] = hits[0];
          const ep = cellWorld(e, new V3());
          const dir = ep.clone().sub(center).setY(0).normalize();
          const at = center.clone().lerp(ep, 0.6);
          damageCell(e, 42 * c.spin, at);
          const J = 12 * c.spin * Math.min(e.body.mass(), 30);
          e.body.applyImpulseAtPoint({ x: dir.x * J, y: J * 0.45, z: dir.z * J }, at, true);
          R.body.applyImpulseAtPoint({ x: -dir.x * J * 0.45, y: 0, z: -dir.z * J * 0.45 }, center, true);
          shake(0.35 * c.spin); sfx('clang', c.spin);
          c.spin *= 0.35; c.cd = 0.3;
        }
      }
    } else if (p.weapon === 'hammer') {
      if (inp.w.hammer && c.cd <= 0) { c.t = 0; c.cd = 1.0; c.hit = false; }
      if (c.t < 0.11 && !c.hit) { /* swinging */ }
      if (c.t >= 0.11 && !c.hit) {
        c.hit = true;
        const off = new V3(0, Math.cos(HAMMER_HIT) * ARM, Math.sin(HAMMER_HIT) * ARM).add(new V3(...p.subPos));
        const pt = cellWorld(c, new V3(), off);
        const hits = enemyCellsNear(R, pt, 0.95).slice(0, 2);
        hits.forEach(([, e], i) => {
          damageCell(e, i ? 25 : 52, pt);
          const fw = FWD.clone().applyQuaternion(q.clone().multiply(c.q));
          e.body.applyImpulseAtPoint({ x: fw.x * 40, y: -110, z: fw.z * 40 }, pt, true);
        });
        if (hits.length) { shake(0.5); sfx('clang', 1); } else { sparks(pt, 5, 0.5); sfx('hit', 0.3); }
      }
    } else if (p.weapon === 'flipper') {
      if (inp.w.flipper && c.cd <= 0) {
        c.t = 0; c.cd = 1.6; sfx('flip', 1);
        const pt = cellWorld(c, new V3(), new V3(0, 0.1, 0.95));
        const hits = enemyCellsNear(R, pt, 1.05);
        if (hits.length) {
          const e = hits[0][1];
          const m = e.body.mass();
          const fw = FWD.clone().applyQuaternion(q.clone().multiply(c.q));
          e.body.applyImpulseAtPoint({ x: fw.x * m * 2.5, y: m * 10.5, z: fw.z * m * 2.5 }, cellWorld(e, new V3()), true);
          damageCell(e, 10, pt);
          R.body.applyImpulseAtPoint({ x: 0, y: -myMass * 2, z: 0 }, pt, true);
          shake(0.4);
        }
      }
    }
  }
}

function collisionDamage() {
  const evs = [];
  eventQueue.drainContactForceEvents((e) => evs.push([e.collider1(), e.collider2(), e.totalForceMagnitude()]));
  for (const [h1, h2, f] of evs) {
    const a = colMap.get(h1), b = colMap.get(h2);
    if (!a || !b || !a.owner || !b.owner || a.owner === b.owner) continue;
    const base = (f - 1500) / 140;
    if (base <= 0) continue;
    for (const [x, y] of [[a, b], [b, a]]) {
      if (x.bump > 0) continue;
      const mult = (y.k === 'spike' ? 2.6 : 1) * (x.k === 'heavy' ? 0.6 : 1) * (x.k === 'wedge' ? 0.5 : 1);
      const at = cellWorld(x, new V3()).lerp(cellWorld(y, new V3()), 0.5);
      x.bump = 0.3;
      damageCell(x, Math.min(40, base * mult), at);
    }
    if (base > 6) shake(Math.min(0.4, base / 60));
  }
}

function step(dt) {
  const B = battle;
  if (B.countdown > 0) B.countdown -= dt;
  const live = B.countdown <= 0 && !B.over;
  if (B.test) for (const t of [0, 1]) if (B.respawn[t] > 0 && (B.respawn[t] -= dt) <= 0) respawn(t);
  if (live && !B.test) { B.time -= dt; if (B.time <= 0) { B.time = 0; const s = B.robots.map(integrity); endBattle(s[0] === s[1] ? -1 : s[0] > s[1] ? 0 : 1, 'time'); } }
  for (const R of B.robots) {
    const idle = { thr: 0, turn: 0, w: {} };
    if (!live || !R.alive || (B.test && R.team === 1)) R.input = idle;
    else if (B.cpu && R.team === 1) R.input = aiInput(R, B.robots[0], dt);
    else R.input = (B.test || B.cpu) ? readBoth() : readInput(R.team);
    for (const c of R.cells) { c.bump -= dt; }
    if (!R.alive) continue;
    driveRobot(R, dt);
    weapons(R, dt);
    const t = R.body.translation();
    if (live && t.y < -2.5) { R.alive = false; sfx('boom', 0.6); endBattle(1 - R.team, 'pit'); }
    if (live && R.alive) {
      const v = R.body.linvel();
      R.stuck = (R.grounded ? 0 : R.stuck + dt);
      if (Math.hypot(v.x, v.y, v.z) > 2.5) R.stuck = Math.min(R.stuck, 1);
      R.rightCd = (R.rightCd || 0) - dt;
      if (R.stuck > 1 && R.rightCd <= 0 && (R.input.thr || R.input.turn)) selfRight(R);
      if (!B.test && R.stuck > 8) { R.alive = false; endBattle(1 - R.team, 'stuck'); }
    }
  }
  world.step(eventQueue);
  collisionDamage();
  for (let i = B.debris.length - 1; i >= 0; i--) { const d = B.debris[i]; d.life -= dt; if (d.life <= 0 || d.body.translation().y < -12) { removeDebris(d); B.debris.splice(i, 1); } }
  for (let i = B.chunks.length - 1; i >= 0; i--) { const ch = B.chunks[i]; ch.life -= dt; if (ch.life <= 0 || ch.body.translation().y < -14) { removeChunk(ch); B.chunks.splice(i, 1); } }
  B.bodies = B.bodies.filter((b) => b.body.isValid?.() !== false);
}
// ====================== AI ======================
// difficulty: 0 easy, 1 normal, 2 hard
const AI_LVL = [
  { think: 0.35, gain: 1.6, speed: 0.65, fire: 0.25, flank: 0, jitter: 0.5 },
  { think: 0.15, gain: 2.6, speed: 0.9, fire: 0.6, flank: 0.4, jitter: 0.2 },
  { think: 0.05, gain: 4, speed: 1, fire: 1, flank: 1, jitter: 0 },
];
const inPit = (x, z, m) => x > PIT.x0 - m && x < PIT.x1 + m && z > PIT.z0 - m && z < PIT.z1 + m;
function weaponPoint(c) {
  const p = PARTS[c.k];
  if (p.weapon === 'hammer') return cellWorld(c, new V3(), new V3(0, Math.cos(HAMMER_HIT) * ARM, Math.sin(HAMMER_HIT) * ARM).add(new V3(...p.subPos)));
  if (p.weapon === 'flipper') return cellWorld(c, new V3(), new V3(0, 0.1, 0.95));
  return cellWorld(c, new V3(), new V3(...(p.subPos || [0, 0, 0.6])));
}
function aiInput(R, E, dt) {
  const L = AI_LVL[state.cpu?.lvl ?? 1];
  const ai = R.ai || (R.ai = { t: 0, out: { thr: 0, turn: 0, w: {} }, backT: 0, stall: 0, noise: 0 });
  ai.t -= dt;
  const out = ai.out;
  // weapons are checked every step so hits land on time
  const weps = R.cells.filter((c) => PARTS[c.k].weapon && PARTS[c.k].weapon !== 'spike');
  const w = { spinner: false, hammer: false, flipper: false };
  const me = R.body.translation(), en = E.alive ? E.body.translation() : null;
  const dist = en ? Math.hypot(en.x - me.x, en.z - me.z) : 99;
  for (const c of weps) {
    const k = PARTS[c.k].weapon;
    if (k === 'spinner') { w.spinner = dist < 7; continue; }
    if (c.cd > 0 || Math.random() > L.fire * 0.5 + 0.05) continue;
    if (enemyCellsNear(R, weaponPoint(c), k === 'hammer' ? 0.85 : 1.0).length) w[k] = true;
  }
  out.w = w;
  if (ai.t > 0) return out;
  ai.t = L.think;
  out.thr = 0; out.turn = 0;
  if (!en) return out;
  const q = bodyQuat(R.body);
  // stuck or flipped: drive to trigger self-righting
  if (!R.grounded) { out.thr = 1; return out; }
  // which way does the main weapon face? (spikes/wedges count if no active weapon)
  const main = weps[0] || R.cells.find((c) => c.k === 'spike' || c.k === 'wedge');
  const faceLocal = main ? FWD.clone().applyQuaternion(main.q) : FWD.clone();
  const face = faceLocal.clone().applyQuaternion(q); face.y = 0; face.normalize();
  const fwd = FWD.clone().applyQuaternion(q); fwd.y = 0; fwd.normalize();
  // target: enemy centre, harder AIs swing round to the enemy's side, away from its weapon
  const target = new V3(en.x, 0, en.z);
  const eMain = E.cells.find((c) => PARTS[c.k].weapon && PARTS[c.k].weapon !== 'spike');
  if (eMain && L.flank && dist > 2.5) {
    const ef = FWD.clone().applyQuaternion(bodyQuat(E.body).multiply(eMain.q)); ef.y = 0; ef.normalize();
    const toMe = new V3(me.x - en.x, 0, me.z - en.z).normalize();
    if (ef.dot(toMe) > 0.3) target.add(new V3(-ef.z, 0, ef.x).multiplyScalar(Math.sign(new V3().crossVectors(ef, toMe).y || 1) * 3 * L.flank));
  }
  if (Math.random() < 0.1) ai.noise = rand(-1, 1) * L.jitter;
  const to = target.clone().sub(new V3(me.x, 0, me.z)); const tlen = to.length(); to.normalize();
  let err = Math.atan2(new V3().crossVectors(face, to).y, face.dot(to)) + ai.noise;
  // drive direction relative to the weapon: forward weapon -> drive forward, rear weapon -> reverse
  const along = faceLocal.z; // +1 forward weapon, -1 rear, 0 sideways
  let thr = Math.abs(along) > 0.5 ? Math.sign(along) : 0.6;
  const aligned = Math.abs(err) < 0.5;
  thr *= aligned ? 1 : Math.abs(err) < 1.3 ? 0.35 : 0;
  if (tlen < 1.2) thr *= 0.5;
  let turn = clamp(-err * L.gain, -1, 1);
  // avoid the pit: look ahead along the drive direction
  const v = R.body.linvel();
  const ahead = new V3(me.x, 0, me.z).addScaledVector(fwd, 2.2 * Math.sign(thr || 1)).add(new V3(v.x, 0, v.z).multiplyScalar(0.25));
  if (inPit(ahead.x, ahead.z, 0.9)) {
    const pc = new V3((PIT.x0 + PIT.x1) / 2, 0, 0).sub(new V3(me.x, 0, me.z)).normalize();
    turn = new V3().crossVectors(fwd, pc).y > 0 ? 1 : -1; thr = -0.6 * Math.sign(thr || 1);
  }
  // unstick from walls: if pushing but not moving, back off and turn
  const speed = Math.hypot(v.x, v.z);
  ai.stall = thr && speed < 0.6 && tlen > 2.5 ? ai.stall + L.think : 0;
  if (ai.stall > 1.2) { ai.backT = 0.9; ai.stall = 0; ai.backTurn = Math.random() < 0.5 ? -1 : 1; }
  if (ai.backT > 0) { ai.backT -= L.think; thr = -Math.sign(thr || 1); turn = ai.backTurn; }
  out.thr = thr * L.speed; out.turn = turn;
  return out;
}
function selfRight(R) {
  R.rightCd = 2.5;
  const up = UP.clone().applyQuaternion(bodyQuat(R.body));
  let axis = new V3().crossVectors(up, UP);
  if (axis.lengthSq() < 0.01) axis = FWD.clone().applyQuaternion(bodyQuat(R.body));
  axis.normalize();
  const m = R.body.mass();
  R.body.applyImpulse({ x: 0, y: m * 7, z: 0 }, true);
  R.body.applyTorqueImpulse({ x: axis.x * m * 3.2, y: axis.y * m * 3.2, z: axis.z * m * 3.2 }, true);
  const t = R.body.translation(); sparks(new V3(t.x, t.y, t.z), 12, 0.8); sfx('flip', 0.8);
}
function integrity(R) { return R.alive || R.cells.length ? R.cells.reduce((s, c) => s + Math.max(0, c.hp), 0) / R.maxHp : 0; }

// ---------- per-frame visuals ----------
function syncBattle(dt) {
  const B = battle;
  for (const { body, group } of B.bodies) {
    const t = body.translation(), r = body.rotation();
    group.position.set(t.x, t.y, t.z); group.quaternion.set(r.x, r.y, r.z, r.w);
  }
  for (const d of B.debris) {
    const t = d.body.translation(), r = d.body.rotation();
    d.group.position.set(t.x, t.y, t.z); d.group.quaternion.set(r.x, r.y, r.z, r.w);
    if (d.life < 1) d.group.scale.setScalar(Math.max(0.01, d.life));
  }
  for (const ch of B.chunks) if (ch.life < 1.5) ch.group.scale.setScalar(Math.max(0.01, ch.life / 1.5));
  const allCells = [...B.robots.flatMap((R) => R.cells), ...B.chunks.flatMap((c) => c.cells)];
  for (const c of allCells) {
    // damage tint + hit flash
    const hpK = clamp(c.hp / c.maxHp, 0, 1);
    c.mat.color.setRGB(0.45 + 0.55 * hpK, 0.4 + 0.6 * hpK, 0.38 + 0.62 * hpK);
    c.flash = Math.max(0, c.flash - dt * 5);
    c.mat.emissive.setRGB(c.flash * 1.2, c.flash * 0.35, c.flash * 0.1);
    if (c.k === 'wheel' && c.roll) { c.holder.rotation.x += (c.roll / 0.6) * dt; }
    if (c.sub) {
      if (c.k === 'spinner') c.sub.rotation.y += c.spin * 45 * dt;
      if (c.k === 'hammer') {
        const t = c.t, a = t < 0.11 ? HAMMER_REST + (HAMMER_HIT - HAMMER_REST) * (t / 0.11) ** 2 : t < 0.25 ? HAMMER_HIT : t < 0.8 ? HAMMER_HIT + (HAMMER_REST - HAMMER_HIT) * ((t - 0.25) / 0.55) : HAMMER_REST;
        c.sub.rotation.x = a;
      }
      if (c.k === 'flipper') { const t = c.t; c.sub.rotation.x = t < 0.07 ? -1.1 * t / 0.07 : t < 0.2 ? -1.1 : t < 0.7 ? -1.1 * (1 - (t - 0.2) / 0.5) : 0; }
    }
  }
  for (const s of B.sparks) {
    if (s.life <= 0) continue;
    s.life -= dt; s.v.y -= 25 * dt; s.m.position.addScaledVector(s.v, dt);
    if (s.m.position.y < 0.03) { s.m.position.y = 0.03; s.v.y *= -0.4; s.v.x *= 0.6; s.v.z *= 0.6; }
    if (s.life <= 0) s.m.visible = false;
  }
  // camera: side view framing both robots
  const pts = B.robots.map((R) => { const t = R.body.translation(); return new V3(t.x, Math.max(0, t.y), t.z); });
  const mid = pts[0].clone().add(pts[1]).multiplyScalar(0.5);
  const sep = pts[0].distanceTo(pts[1]);
  const dist = clamp(sep * 1.05 + 9, 13, 30);
  const want = new V3(mid.x - dist * 0.78, mid.y + dist * 0.62, mid.z);
  B.camPos.lerp(want, 1 - Math.exp(-dt * 2.5)); B.camLook.lerp(mid, 1 - Math.exp(-dt * 4));
  camera.position.copy(B.camPos);
  B.shake = Math.max(0, B.shake - dt * 2.2);
  if (B.shake > 0) camera.position.add(new V3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(B.shake * 0.35));
  camera.lookAt(B.camLook);
  // hud
  for (const R of B.robots) {
    const core = R.core;
    $('hudCore' + R.team).style.width = (core && core.owner ? clamp(core.hp / core.maxHp, 0, 1) * 100 : 0) + '%';
    $('hudInt' + R.team).style.width = integrity(R) * 100 + '%';
    const stuck = R.alive && !B.over && R.stuck > 1.5;
    if (B.test && R.team === 1) { const L = B.lastHit; if (L) L.t -= dt; $('hudStuck1').textContent = L && L.t > 0 ? `Last hit ${Math.round(L.amt)} damage` : (B.respawn[1] ? 'Respawning…' : ''); continue; }
    if (B.test && B.respawn[0]) { $('hudStuck0').textContent = 'Respawning…'; continue; }
    $('hudStuck' + R.team).textContent = stuck ? `Stuck ${Math.ceil(8 - R.stuck)} · press drive to self-right` : '';
  }
  const tt = Math.ceil(B.time);
  $('hudTime').textContent = `${Math.floor(tt / 60)}:${String(tt % 60).padStart(2, '0')}`;
  const cd = B.countdown;
  if (B.over) B.endT += dt;
  $('hudBig').textContent = B.test ? '' : cd > 0.2 ? String(Math.ceil(cd - 0.2)) : (cd > -0.8 && !B.over) ? 'Fight!' : (B.over && B.endT < 1.6) ? 'KO!' : '';
}

// ====================== menu / garage ======================
let menuScene = null, menuBots = [null, null], menuT = 0;
function buildMenuScene() {
  menuScene = new THREE.Scene();
  buildArena(menuScene, false);
}
function displayRobot(def, team, scene) {
  const g = new THREE.Group();
  const ok = connected(def.cells);
  for (const c of def.cells) {
    const m = buildPartMesh(c.k, team, { shared: true });
    m.group.position.copy(cellLocal(c)); m.group.quaternion.copy(cellQuat(c));
    if (!ok.has(key3(c.x, c.y, c.z))) m.group.visible = false;
    g.add(m.group);
  }
  scene.add(g);
  return g;
}
function refreshCpu() {
  const c = state.cpu || (state.cpu = { on: true, lvl: 1 });
  document.querySelectorAll('[data-p2]').forEach((b) => b.classList.toggle('on', (b.dataset.p2 === 'cpu') === c.on));
  document.querySelectorAll('[data-lvl]').forEach((b) => b.classList.toggle('on', +b.dataset.lvl === c.lvl));
  $('lvlRow').hidden = !c.on;
  $('p2Title').textContent = c.on ? 'CPU robot' : 'Player 2 robot';
  $('keysP2').hidden = c.on;
}
document.querySelectorAll('[data-p2]').forEach((b) => { b.onclick = () => { state.cpu.on = b.dataset.p2 === 'cpu'; refreshCpu(); save(); }; });
document.querySelectorAll('[data-lvl]').forEach((b) => { b.onclick = () => { state.cpu.lvl = +b.dataset.lvl; refreshCpu(); save(); }; });
function refreshMenu() {
  refreshCpu();
  for (const t of [0, 1]) {
    if (menuBots[t]) menuScene.remove(menuBots[t]);
    state.sel[t] = clamp(state.sel[t] ?? 0, 0, state.garage.length - 1);
    const def = state.garage[state.sel[t]];
    menuBots[t] = displayRobot(def, t, menuScene);
    menuBots[t].position.set(0, 0.1, t ? 3.2 : -3.2);
    menuBots[t].rotation.y = t ? Math.PI : 0;
    const w = def.cells.filter((c) => PARTS[c.k].weapon).map((c) => PARTS[c.k].name);
    const uniq = [...new Set(w)];
    $('pName' + t).textContent = def.name;
    $('pStats' + t).textContent = `${robotMass(def)} / ${MAX_MASS} kg · ${def.cells.length} parts · ${uniq.join(', ') || 'no weapons'}`;
    $('pIdx' + t).textContent = `${state.sel[t] + 1} of ${state.garage.length}`;
  }
  save();
}
function toMenu() {
  if (battle) disposeBattle();
  if (!menuScene) buildMenuScene();
  renderPass.scene = menuScene;
  setMode('menu');
  refreshMenu();
}
function menuFrame(dt) {
  menuT += dt * 0.15;
  camera.position.set(Math.sin(menuT) * 17, 9, Math.cos(menuT) * 17);
  camera.lookAt(0, -2.6, 0);
}

// ====================== builder ======================
let bld = null; // { scene, def, robotIdx, sel, group, ghost, controls }
const raycaster = new THREE.Raycaster();
function openBuilder(idx) {
  const def = structuredClone(state.garage[idx]);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1b1d21);
  lights(scene, 8);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(GRID.w + 2, 0.2, GRID.d + 2), new THREE.MeshStandardMaterial({ map: floorTex((GRID.w + 2) / 2), roughness: 0.9 }));
  floor.position.y = -0.1; floor.receiveShadow = true; scene.add(floor);
  const grid = new THREE.GridHelper(GRID.w, GRID.w, 0x7a808a, 0x5a5f68); grid.position.y = 0.005; scene.add(grid);
  const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(GRID.w, GRID.h, GRID.d)), new THREE.LineBasicMaterial({ color: 0x5a6070, transparent: true, opacity: 0.6 }));
  box.position.y = GRID.h / 2; scene.add(box);
  // forward arrow
  const arr = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1, 3), teamGlow[0]); arr.rotation.x = Math.PI / 2; arr.position.set(0, 0.05, GRID.d / 2 + 0.9); arr.scale.y = 1.2; scene.add(arr);
  const ground = new THREE.Plane(new V3(0, 1, 0), 0);
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0x7dffb0, transparent: true, opacity: 0.4, depthWrite: false });
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1, 0); controls.enablePan = false; controls.minDistance = 6; controls.maxDistance = 22; controls.maxPolarAngle = Math.PI * 0.49;
  controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  camera.position.set(-7, 7, -9); controls.update();
  const mp = new THREE.Mesh(new THREE.PlaneGeometry(GRID.d, GRID.h), new THREE.MeshBasicMaterial({ color: 0x7dffb0, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }));
  mp.rotation.y = Math.PI / 2; mp.position.y = GRID.h / 2; mp.name = 'mirrorPlane'; mp.visible = false; mp.raycast = () => {}; scene.add(mp);
  bld = { scene, def, idx, sel: 'light', rot: 0, hover: null, selected: null, tool: 'place', mirror: false, group: null, ghost: null, controls, ground, ghostMat };
  $('bMirror').classList.remove('on');
  renderPass.scene = scene;
  $('bName').value = def.name;
  buildPalette();
  rebuildBuilder();
  setTool('place');
  setMode('builder');
}
function rebuildBuilder() {
  if (bld.group) bld.scene.remove(bld.group);
  bld.group = new THREE.Group();
  const ok = connected(bld.def.cells);
  if (bld.selected && !bld.def.cells.includes(bld.selected)) bld.selected = null;
  for (const c of bld.def.cells) {
    const m = buildPartMesh(c.k, 0);
    if (!ok.has(key3(c.x, c.y, c.z))) m.mat.color.setRGB(1, 0.45, 0.4);
    m.group.position.copy(cellLocal(c)); m.group.quaternion.copy(cellQuat(c));
    m.group.traverse((o) => { o.userData.cell = c; });
    c._mesh = m;
    bld.group.add(m.group);
  }
  bld.scene.add(bld.group);
  const mass = robotMass(bld.def);
  $('bMass').textContent = `${mass} / ${MAX_MASS} kg`;
  $('bMassBar').style.width = Math.min(100, mass / MAX_MASS * 100) + '%';
  $('bMassBar').style.background = mass > MAX_MASS ? '#ff4d4d' : '';
  const loose = bld.def.cells.length - ok.size;
  const live = bld.def.cells.filter((c) => ok.has(key3(c.x, c.y, c.z)));
  const wheels = live.filter((c) => c.k === 'wheel' && c.y === 0);
  const weps = live.filter((c) => PARTS[c.k].weapon);
  const hp = live.reduce((s, c) => s + PARTS[c.k].hp, 0);
  const wn = {}; weps.forEach((c) => { wn[PARTS[c.k].name] = (wn[PARTS[c.k].name] || 0) + 1; });
  $('bStats').innerHTML = [['Parts', live.length], ['Total HP', hp], ['Drive wheels', wheels.length], ['Weapons', Object.entries(wn).map(([n, k]) => `${k}× ${n}`).join(', ') || 'none']]
    .map(([a, b]) => `<div><span>${a}</span><b>${esc(b)}</b></div>`).join('');
  const warn = [];
  if (mass > MAX_MASS) warn.push('Over the weight limit: remove parts before fighting.');
  if (loose) warn.push(`${loose} part${loose > 1 ? 's are' : ' is'} not attached to the core (shown red) and will fall off.`);
  if (!wheels.length) warn.push('No wheels on the bottom row: this robot cannot drive.');
  if (!weps.length) warn.push('No weapons yet.');
  $('bWarn').innerHTML = warn.map((w) => `<li>${esc(w)}</li>`).join('');
  $('bDone').disabled = mass > MAX_MASS;
  $('bUndo').disabled = !undoStack.length; $('bRedo').disabled = !redoStack.length;
  setGhost(bld.sel);
  showSelection();
}
const selBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.06, 1.06, 1.06)), new THREE.LineBasicMaterial({ color: 0xffd23a, depthTest: false, transparent: true }));
selBox.renderOrder = 6;
const hoverBox = new THREE.LineSegments(selBox.geometry, new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.5 }));
hoverBox.renderOrder = 6;
const FACING = ['forward', 'left', 'backward', 'right'];
function showSelection() {
  const c = bld.selected;
  if (c) { selBox.position.copy(cellLocal(c)); bld.scene.add(selBox); c._mesh.mat.emissive.setRGB(0.18, 0.14, 0.02); }
  else bld.scene.remove(selBox);
  const p = c ? PARTS[c.k] : PARTS[bld.sel];
  $('bDesc').textContent = c ? `Selected: ${p.name} · facing ${FACING[c.r || 0]}` : `${p.name}: ${p.desc}`;
  $('bSelActs').hidden = !c;
  if (c) $('bDel').disabled = c.k === 'core';
}
function setGhost(k) {
  if (bld.ghost) bld.scene.remove(bld.ghost);
  if (bld.mirrorGhost) bld.scene.remove(bld.mirrorGhost);
  const m = buildPartMesh(k, 0, { shared: true, glowMat: bld.ghostMat });
  m.group.traverse((o) => { if (o.isMesh) { o.material = bld.ghostMat; o.castShadow = false; o.raycast = () => {}; } });
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 3), new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 1.6, 0.3), toneMapped: false, depthTest: false }));
  arrow.rotation.x = Math.PI / 2; arrow.position.set(0, 0.62, 0.3); arrow.renderOrder = 5; arrow.raycast = () => {};
  m.group.add(arrow);
  bld.ghost = m.group; bld.ghost.visible = false; bld.ghost.rotation.y = bld.rot * Math.PI / 2; bld.scene.add(bld.ghost);
  bld.mirrorGhost = bld.ghost.clone(); bld.mirrorGhost.visible = false; bld.scene.add(bld.mirrorGhost);
}
let thumbs = null;
function makeThumbs() {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(112, 112); r.toneMapping = THREE.ACESFilmicToneMapping;
  const s = new THREE.Scene(); lights(s, 2);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20); cam.position.set(-2.1, 1.9, 2.4); cam.lookAt(0, 0.05, 0);
  thumbs = {};
  for (const k of PART_KEYS) {
    const m = buildPartMesh(k, 0, { shared: true }); s.add(m.group);
    if (k === 'hammer') m.sub.rotation.x = 0.4;
    r.render(s, cam); thumbs[k] = r.domElement.toDataURL(); s.remove(m.group);
  }
  r.dispose();
}
function buildPalette() {
  if (!thumbs) makeThumbs();
  $('palette').innerHTML = PART_KEYS.map((k, i) => {
    const p = PARTS[k];
    return `<button class="part${k === bld.sel ? ' on' : ''}" data-k="${k}" title="${esc(p.desc)}"><img src="${thumbs[k]}" alt="" draggable="false"><span><b>${i + 1} · ${esc(p.name)}</b><small>${p.mass} kg · ${p.hp} HP</small></span></button>`;
  }).join('');
}
// palette: click to pick, or drag a part straight onto the robot
$('palette').addEventListener('pointerdown', (e) => {
  const b = e.target.closest('button[data-k]'); if (!b || e.button !== 0) return;
  selectPart(b.dataset.k);
  bld.paletteDrag = { k: b.dataset.k, x: e.clientX, y: e.clientY };
});
addEventListener('pointermove', (e) => {
  if (mode !== 'builder' || !bld?.paletteDrag) return;
  if (e.target === canvas) updateGhost(e); else { bld.ghost.visible = false; bld.mirrorGhost.visible = false; }
});
addEventListener('pointerup', (e) => {
  if (mode !== 'builder' || !bld?.paletteDrag) return;
  const d = bld.paletteDrag; bld.paletteDrag = null;
  if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  if (el === canvas) { const h = pick(e); if (h) placeAt(h.place); setTool('place'); }
});
function selectPart(k) {
  bld.sel = k; bld.selected = null; rebuildSelVisual();
  document.querySelectorAll('#palette .part').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
  setGhost(k); setTool('place');
}
function rebuildSelVisual() { for (const c of bld.def.cells) c._mesh?.mat.emissive.setRGB(0, 0, 0); showSelection(); }
function setTool(t) {
  bld.tool = t;
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
  canvas.style.cursor = t === 'erase' ? 'not-allowed' : t === 'move' ? 'grab' : 'crosshair';
  if (t !== 'place') { bld.ghost.visible = false; bld.mirrorGhost.visible = false; }
  if (t !== 'move' && bld.selected) { bld.selected = null; rebuildSelVisual(); }
}
document.querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => setTool(b.dataset.tool); });
const mirrorR = (r) => (4 - (r || 0)) % 4;
function rotateGhost() { bld.rot = (bld.rot + 1) % 4; bld.ghost.rotation.y = bld.rot * Math.PI / 2; bld.mirrorGhost.rotation.y = mirrorR(bld.rot) * Math.PI / 2; showSelection(); }
function rotateCell(c) { pushUndo(); c.r = ((c.r || 0) + 1) % 4; rebuildBuilder(); }
function removeCell(c) {
  if (!c || c.k === 'core') return;
  pushUndo();
  const twin = bld.mirror ? bld.def.cells.find((o) => o !== c && o.k === c.k && o.x === 6 - c.x && o.y === c.y && o.z === c.z) : null;
  bld.def.cells = bld.def.cells.filter((o) => o !== c && o !== twin);
  if (bld.selected === c) bld.selected = null;
  rebuildBuilder();
}
function placeAt(pl) {
  if (!inGrid(pl) || occupied(pl)) return;
  const extra = bld.mirror && pl.x !== 3 && bld.sel !== 'core' && !occupied({ ...pl, x: 6 - pl.x }) ? 1 : 0;
  if (robotMass(bld.def) + PARTS[bld.sel].mass * (1 + extra) > MAX_MASS) { flashMsg('That would go over the weight limit.'); return; }
  pushUndo();
  if (bld.sel === 'core') bld.def.cells = bld.def.cells.filter((c) => c.k !== 'core');
  bld.def.cells.push({ k: bld.sel, ...pl, r: bld.rot });
  if (extra) bld.def.cells.push({ k: bld.sel, ...pl, x: 6 - pl.x, r: mirrorR(bld.rot) });
  rebuildBuilder();
}
let msgT = 0;
function flashMsg(t) { $('bMsg').textContent = t; clearTimeout(msgT); msgT = setTimeout(() => { $('bMsg').textContent = ''; }, 2500); }
function setView(v) {
  const c = bld.controls, d = 13;
  const P = { front: [0, 2.5, d], back: [0, 2.5, -d], side: [-d, 2.5, 0], top: [0.01, d + 2, 0.5], '3d': [-7, 7, -9] }[v];
  camera.position.set(...P); c.target.set(0, 1, 0); c.update();
}
document.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => setView(b.dataset.view); });
function builderKey(e) {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && e.code === 'KeyY') { e.preventDefault(); redo(); return; }
  if (mod) return;
  if (e.code === 'KeyR') { if (bld.selected) rotateCell(bld.selected); else if (bld.hover && bld.tool !== 'place') rotateCell(bld.hover); else rotateGhost(); return; }
  if (e.code === 'KeyE' && bld.hover) { rotateCell(bld.hover); return; }
  if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); removeCell(bld.selected || bld.hover); return; }
  if (e.code === 'Escape') { if (bld.selected) { bld.selected = null; rebuildSelVisual(); } else setTool('place'); return; }
  if (e.code === 'KeyB') return setTool('place');
  if (e.code === 'KeyV') return setTool('move');
  if (e.code === 'KeyX') return setTool('erase');
  if (e.code === 'KeyM') return toggleMirror();
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= PART_KEYS.length) selectPart(PART_KEYS[n - 1]);
}
function toggleMirror() { bld.mirror = !bld.mirror; $('bMirror').classList.toggle('on', bld.mirror); $('bMirror').setAttribute('aria-pressed', bld.mirror); bld.scene.getObjectByName('mirrorPlane').visible = bld.mirror; }
const pointer = new THREE.Vector2();
let downAt = null;
function pick(e, ignore = null) {
  const r = canvas.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObject(bld.group, true).filter((h) => h.object.userData.cell !== ignore);
  if (hits.length) {
    const h = hits[0]; const c = h.object.userData.cell;
    const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
    const ax = Math.abs(n.x) > 0.6 ? Math.sign(n.x) : 0, ay = Math.abs(n.y) > 0.6 ? Math.sign(n.y) : 0, az = Math.abs(n.z) > 0.6 ? Math.sign(n.z) : 0;
    return { cell: c, place: { x: c.x + ax, y: c.y + ay, z: c.z + az } };
  }
  const p = new V3();
  if (raycaster.ray.intersectPlane(bld.ground, p)) return { cell: null, place: { x: Math.floor(p.x + 3.5), y: 0, z: Math.floor(p.z + 3.5) } };
  return null;
}
const inGrid = (p) => p.x >= 0 && p.x < GRID.w && p.y >= 0 && p.y < GRID.h && p.z >= 0 && p.z < GRID.d;
const occupied = (p, except = null) => bld.def.cells.find((c) => c !== except && c.x === p.x && c.y === p.y && c.z === p.z);
function updateGhost(e) {
  const h = pick(e);
  const ok = h && inGrid(h.place) && !occupied(h.place);
  bld.ghost.visible = !!ok; bld.mirrorGhost.visible = false;
  if (!ok) return;
  bld.ghost.position.copy(cellLocal(h.place));
  const twin = bld.mirror && h.place.x !== 3 && bld.sel !== 'core' && !occupied({ ...h.place, x: 6 - h.place.x });
  if (twin) { bld.mirrorGhost.visible = true; bld.mirrorGhost.position.copy(cellLocal({ ...h.place, x: 6 - h.place.x })); }
  const over = robotMass(bld.def) + PARTS[bld.sel].mass * (twin ? 2 : 1) > MAX_MASS;
  bld.ghostMat.color.set(over ? 0xff6a5a : 0x7dffb0);
}
function setHover(c) {
  bld.hover = c;
  if (c && bld.tool !== 'place') { hoverBox.position.copy(cellLocal(c)); hoverBox.material.color.set(bld.tool === 'erase' ? 0xff5a4a : 0xffffff); bld.scene.add(hoverBox); }
  else bld.scene.remove(hoverBox);
}
canvas.addEventListener('pointermove', (e) => {
  if (mode !== 'builder' || bld.paletteDrag) return;
  if (bld.drag) { dragMove(e); return; }
  const h = pick(e);
  setHover(h?.cell || null);
  if (bld.tool === 'place') updateGhost(e);
  if (bld.tool === 'erase' && downAt && downAt[2] === 0 && bld.erasing && h?.cell && h.cell.k !== 'core') removeCell(h.cell);
});
canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'builder') return;
  downAt = [e.clientX, e.clientY, e.button];
  if (e.button !== 0) return;
  const h = pick(e);
  // grabbing a part (move tool) or wiping parts (erase tool) takes the mouse away from the camera
  if (bld.tool === 'move' && h?.cell) {
    bld.controls.enabled = false;
    bld.drag = { cell: h.cell, from: { x: h.cell.x, y: h.cell.y, z: h.cell.z }, to: null, before: cellsJSON() };
    bld.selected = h.cell; rebuildSelVisual(); canvas.style.cursor = 'grabbing'; bld.scene.remove(hoverBox);
  } else if (bld.tool === 'erase' && h?.cell) {
    bld.controls.enabled = false; bld.erasing = true;
  }
});
function dragMove(e) {
  const d = bld.drag;
  const h = pick(e, d.cell);
  const ok = h && inGrid(h.place) && !occupied(h.place, d.cell);
  if (ok) { d.to = h.place; d.cell._mesh.group.position.copy(cellLocal(h.place)); selBox.position.copy(cellLocal(h.place)); d.cell._mesh.mat.emissive.setRGB(0.18, 0.14, 0.02); }
}
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('pointerup', (e) => {
  if (mode !== 'builder' || !bld) return;
  bld.controls.enabled = true;
  if (bld.drag) {
    const d = bld.drag; bld.drag = null; downAt = null; canvas.style.cursor = 'grab';
    if (d.to && (d.to.x !== d.from.x || d.to.y !== d.from.y || d.to.z !== d.from.z)) {
      undoStack.push(d.before); redoStack.length = 0; dirty = true;
      Object.assign(d.cell, d.to);
    }
    rebuildBuilder();
    return;
  }
  if (bld.erasing) { bld.erasing = false; }
  if (!downAt || e.target !== canvas) { downAt = null; return; }
  const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5;
  const btn = downAt[2]; downAt = null;
  if (moved) return;
  const h = pick(e); if (!h) return;
  if (btn === 2 || e.shiftKey || bld.tool === 'erase') { removeCell(h.cell); return; }
  if (btn !== 0) return;
  if (bld.tool === 'move') { bld.selected = h.cell || null; rebuildSelVisual(); return; }
  placeAt(h.place);
});
const undoStack = [], redoStack = [];
const cellsJSON = () => JSON.stringify(bld.def.cells.map(({ k, x, y, z, r }) => ({ k, x, y, z, r })));
let dirty = false;
function pushUndo() { undoStack.push(cellsJSON()); if (undoStack.length > 100) undoStack.shift(); redoStack.length = 0; dirty = true; }
function undo() { if (!undoStack.length) return; redoStack.push(cellsJSON()); bld.def.cells = JSON.parse(undoStack.pop()); bld.selected = null; rebuildBuilder(); }
function redo() { if (!redoStack.length) return; undoStack.push(cellsJSON()); bld.def.cells = JSON.parse(redoStack.pop()); bld.selected = null; rebuildBuilder(); }
$('bUndo').onclick = undo; $('bRedo').onclick = redo;
$('bRot').onclick = () => { if (bld.selected) rotateCell(bld.selected); else rotateGhost(); };
$('bMirror').onclick = toggleMirror;
$('bSelRot').onclick = () => bld.selected && rotateCell(bld.selected);
$('bDel').onclick = () => removeCell(bld.selected);
$('bClear').onclick = () => {
  if ($('bClear').dataset.armed !== '1') { $('bClear').dataset.armed = '1'; $('bClear').textContent = 'Clear all?'; setTimeout(() => { $('bClear').dataset.armed = ''; $('bClear').textContent = 'Clear'; }, 2500); return; }
  $('bClear').dataset.armed = ''; $('bClear').textContent = 'Clear';
  pushUndo(); bld.def.cells = bld.def.cells.filter((c) => c.k === 'core'); rebuildBuilder();
};
$('bName').addEventListener('input', () => { dirty = true; });
$('bCancel').onclick = () => {
  if (dirty && $('bCancel').dataset.armed !== '1') { $('bCancel').dataset.armed = '1'; $('bCancel').textContent = 'Discard changes?'; setTimeout(() => { $('bCancel').dataset.armed = ''; $('bCancel').textContent = 'Cancel'; }, 3000); return; }
  closeBuilder(false);
};
$('bDone').onclick = () => closeBuilder(true);
function closeBuilder(keep) {
  if (keep) {
    bld.def.name = ($('bName').value || 'Unnamed').slice(0, 24);
    for (const c of bld.def.cells) delete c._mesh;
    state.garage[bld.idx] = bld.def;
  }
  $('bCancel').dataset.armed = ''; $('bCancel').textContent = 'Cancel';
  bld.controls.dispose(); bld = null; undoStack.length = 0; redoStack.length = 0; dirty = false;
  toMenu();
}

// ====================== menu buttons ======================
for (const t of [0, 1]) {
  $('pPrev' + t).onclick = () => { state.sel[t] = (state.sel[t] - 1 + state.garage.length) % state.garage.length; refreshMenu(); };
  $('pNext' + t).onclick = () => { state.sel[t] = (state.sel[t] + 1) % state.garage.length; refreshMenu(); };
  $('pEdit' + t).onclick = () => openBuilder(state.sel[t]);
  $('pNew' + t).onclick = () => {
    state.garage.push({ id: 'r' + Date.now(), name: 'New robot', cells: [{ k: 'core', x: 3, y: 0, z: 3 }] });
    state.sel[t] = state.garage.length - 1; save(); openBuilder(state.sel[t]);
  };
  $('pCopy' + t).onclick = () => {
    const d = structuredClone(state.garage[state.sel[t]]); d.id = 'r' + Date.now(); d.name = (d.name + ' copy').slice(0, 24);
    state.garage.push(d); state.sel[t] = state.garage.length - 1; refreshMenu();
  };
}
$('pDel').onclick = () => {
  const i = state.sel[0];
  if (state.garage.length <= 1) return;
  const d = state.garage[i];
  if ($('pDel').dataset.armed !== String(i)) { $('pDel').dataset.armed = String(i); $('pDel').textContent = `Delete "${d.name}"?`; return; }
  state.garage.splice(i, 1); $('pDel').dataset.armed = ''; $('pDel').textContent = 'Delete P1 robot';
  state.sel = state.sel.map((s) => clamp(s >= i ? s - 1 : s, 0, state.garage.length - 1));
  refreshMenu();
};
$('pReset').onclick = () => { state.garage.push(...PRESETS.map((p) => ({ ...structuredClone(p), id: p.id + Date.now() }))); refreshMenu(); };
$('fight').onclick = () => {
  for (const t of [0, 1]) if (robotMass(state.garage[state.sel[t]]) > MAX_MASS) { $('menuMsg').textContent = `${state.garage[state.sel[t]].name} is over the weight limit. Edit it first.`; return; }
  $('menuMsg').textContent = '';
  startBattle();
};
$('rematch').onclick = () => startBattle();
$('toGarage').onclick = () => toMenu();
$('quit').onclick = () => (battle?.test ? exitTest() : toMenu());
$('tReset').onclick = () => { if (battle?.test) { respawn(0); respawn(1); } };
$('bTest').onclick = () => {
  bld.camSave = [camera.position.clone(), bld.controls.target.clone()];
  bld.controls.enabled = false;
  bld.def.name = ($('bName').value || 'Unnamed').slice(0, 24);
  startBattle({ test: true, def: JSON.parse(cellsJSON().replace(/^/, '{"name":' + JSON.stringify(bld.def.name) + ',"cells":') + '}') });
};

// ====================== mode & loop ======================
let mode = 'menu';
function setMode(m) {
  mode = m;
  document.body.dataset.mode = m;
  if (m !== 'builder' && bld && !(m === 'battle' && battle?.test)) { bld.controls.dispose(); bld = null; }
}
const clock = new THREE.Clock();
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (mode === 'battle' && battle) {
    battle.acc += dt;
    let n = 0;
    while (battle.acc >= 1 / 60 && n < 4) { step(1 / 60); battle.acc -= 1 / 60; n++; }
    if (n === 4) battle.acc = 0;
    syncBattle(dt);
  } else if (mode === 'menu') menuFrame(dt);
  else if (mode === 'builder' && bld) bld.controls.update();
  composer.render();
}

async function boot(data) {
  loadState(data);
  await RAPIER.init();
  resize();
  $('loading').remove();
  toMenu();
  frame();
  window.__vrw = { get battle() { return battle; }, startBattle, toMenu, openBuilder, keys, get mode() { return mode; },
    dbg: { destroy: (t, k) => { const c = battle.robots[t].cells.find((x) => x.k === k); if (c) destroyCell(c); }, tp: (t, x, y, z) => battle.robots[t].body.setTranslation({ x, y, z }, true), skip: () => { battle.countdown = 0; } } };
}
hot?.ready ? hot.ready(boot) : boot(hot?.data ?? null);
