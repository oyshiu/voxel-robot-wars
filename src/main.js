import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { S, GRID, key, MATERIALS, MAT_KEYS, PAINTS, DEVICES, MASS_LIMIT, problems, newId, isMover, isWheel, massOf } from './model.js';
import { PARTS, FRAMES, isDev, nameOf, partCells, serialize, deserialize, examples, dummyRobot, frameRobot } from './parts.js';
import { TUNE } from './sim.js';
import { Editor } from './editor.js';
import { Arena } from './arena.js';
import { cellMesh, deviceMeshes } from './voxels.js';

const $ = (id) => document.getElementById(id), esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
let mode = 'loading';

// ---------- storage ----------
const STORE = 'vrw2';
let lib = [], robots = [], current = 0, target = 'dummy';
// the first version's examples were drawn cell by cell: swap untouched ones for the new ones, keep edited ones
const OLD = { 'ex-cyclone': 716, 'ex-sawtooth': 661, 'ex-woodpecker': 670, 'ex-shovel': 596 };
function upgrade(list) {
  if (!list.some((r) => r?.v === 2)) return list;
  const mine = list.filter((r) => r && !(r.v === 2 && OLD[r.id] === r.cells?.length)).map((r) => (OLD[r.id] ? { ...r, id: newId(), name: `${r.name} (old)` } : r));
  return [...examples().map(serialize), ...mine];
}
function load() {
  try { const o = JSON.parse(localStorage.getItem(STORE)); robots = upgrade(o?.robots || []).map(deserialize).filter(Boolean); current = o?.current || 0; target = o?.target || 'dummy'; lib = (Array.isArray(o?.lib) ? o.lib : []).filter((q) => q && Array.isArray(q.cells) && Array.isArray(q.s)); } catch { /* storage may be blocked */ }
  if (!robots.length) robots = examples();
  current = Math.min(current, robots.length - 1);
}
let saveT; const save = () => { clearTimeout(saveT); saveT = setTimeout(saveNow, 300); };
function saveNow() { try { localStorage.setItem(STORE, JSON.stringify({ robots: robots.map(serialize), current, target, lib })); } catch { /* storage may be blocked */ } }
addEventListener('pagehide', saveNow);

// ---------- renderer ----------
const canvas = $('c'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 120);
const env = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
function makeScene(bg, size, fog) {
  const s = new THREE.Scene(); s.background = new THREE.Color(bg); s.environment = env; s.environmentIntensity = 0.55; if (fog) s.fog = new THREE.Fog(bg, 18, 46);
  const d = new THREE.DirectionalLight(0xfff4e2, 2.6); d.position.set(-7, 14, -5); d.castShadow = true; d.shadow.mapSize.set(2048, 2048); Object.assign(d.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 1, far: 40 }); d.shadow.bias = -0.0006; d.shadow.normalBias = 0.015; s.add(d);
  const rim = new THREE.DirectionalLight(0x9fc0ff, 0.7); rim.position.set(8, 5, 10); s.add(rim); return s;
}
const shop = makeScene(0x2b2e33, 2.6), ring = makeScene(0x1b1d20, 13, true);
{ // workbench with the build area marked on it
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#41454c'; g.fillRect(0, 0, 64, 64); g.strokeStyle = '#535861'; g.lineWidth = 2; g.strokeRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(GRID.x, GRID.z); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const f = new THREE.Mesh(new THREE.PlaneGeometry(GRID.x * S, GRID.z * S), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 })); f.rotation.x = -Math.PI / 2; f.position.y = -0.002; f.receiveShadow = true; shop.add(f);
  const b = new THREE.Mesh(new THREE.CircleGeometry(9, 48), new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 1 })); b.rotation.x = -Math.PI / 2; b.position.y = -0.01; b.receiveShadow = true; shop.add(b);
  const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(GRID.x * S, GRID.y * S, GRID.z * S)), new THREE.LineBasicMaterial({ color: 0x6d737d, transparent: true, opacity: 0.35 })); box.position.y = (GRID.y * S) / 2; shop.add(box);
  const a = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.28, 3), new THREE.MeshBasicMaterial({ color: 0xe7b416 })); a.rotation.x = Math.PI / 2; a.scale.y = 1; a.position.set(0, 0.01, (GRID.z * S) / 2 + 0.25); shop.add(a);
}
const mirrorPlane = new THREE.Mesh(new THREE.PlaneGeometry(GRID.z * S, GRID.y * S), new THREE.MeshBasicMaterial({ color: 0xe7b416, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false })); mirrorPlane.rotation.y = Math.PI / 2; mirrorPlane.position.y = (GRID.y * S) / 2; shop.add(mirrorPlane);
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);

// ---------- sound ----------
let ac = null, hum = null, muted = false;
function wake() { if (!ac) { try { ac = new AudioContext(); const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter(); o.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 500; g.gain.value = 0; o.connect(f).connect(g).connect(ac.destination); o.start(); hum = { o, g }; } catch { return; } } ac.resume?.().catch(() => {}); }
let lastS = 0;
function sound(e) {
  if (!ac || muted || ac.state !== 'running') return; const t = ac.currentTime, big = e.type === 'dead' || e.type === 'device' || e.type === 'off'; if (!big && t - lastS < 0.035) return; lastS = t;
  const v = big ? 0.3 : Math.min(0.3, 0.03 + (e.e || 100) / 9000), L = big ? 0.6 : 0.18, b = ac.createBuffer(1, ac.sampleRate * L, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = b; f.type = 'lowpass'; f.frequency.value = big ? 900 : 3200; g.gain.value = v; s.connect(f).connect(g).connect(ac.destination); s.start();
  const o = ac.createOscillator(), h = ac.createGain(); o.type = 'square'; o.frequency.setValueAtTime(big ? 120 : 220 + Math.random() * 200, t); o.frequency.exponentialRampToValueAtTime(50, t + 0.2); h.gain.setValueAtTime(v * 0.25, t); h.gain.exponentialRampToValueAtTime(0.001, t + 0.22); o.connect(h).connect(ac.destination); o.start(); o.stop(t + 0.25);
}

// ---------- editor ----------
const orbit = { yaw: 0.65, pitch: 0.5, dist: 5.2, target: new THREE.Vector3(0, 0.45, 0) };
const ed = new Editor(shop, camera, () => panels());
let toastT; const toast = (t) => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, 2600); };
ed.say = toast;
const keyName = (c) => ({ Space: 'Space', ShiftLeft: 'Shift', ControlLeft: 'Ctrl' })[c] || c.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');
const RESERVED = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyT', 'KeyX', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'];
const TOOLS = [['draw', 'Draw', '1'], ['erase', 'Erase', '2'], ['paint', 'Repaint', '3']];
const swatches = (cur) => PAINTS.map((p, i) => `<button data-paint="${i}" class="${i === cur ? 'on' : ''}" aria-pressed="${i === cur}" aria-label="${i ? 'Paint colour ' + i : 'Bare material'}" style="background:${p === null ? 'linear-gradient(135deg,#d9dce0 45%,#5b626d 55%)' : '#' + p.toString(16).padStart(6, '0')}"></button>`).join('');
const materials = (cur) => { const top = Math.max(...MAT_KEYS.map((k) => MATERIALS[k].mass)), tt = Math.max(...MAT_KEYS.map((k) => MATERIALS[k].tough)); return MAT_KEYS.map((k) => { const m = MATERIALS[k], bar = (n, v) => `<span>${n}</span><i><u style="width:${Math.round(v * 100)}%"></u></i>`; return `<button data-mat="${k}" class="${k === cur ? 'on' : ''}" aria-pressed="${k === cur}" title="${m.note}"><b><em style="background:#${m.color.toString(16)}"></em>${m.name}</b><small>${bar('Weight', m.mass / top)}${bar('Strength', m.tough / tt)}</small></button>`; }).join(''); };
const card = (k, name, note, img, x = '') => `<button data-kind="${k}" title="${esc(note)}"><img src="${img}" alt="" draggable="false"><span>${esc(name)}</span>${x}</button>`;
let pics = {};
function palette() {
  const dev = (k) => card(k, DEVICES[k].name.replace('Rotary motor', 'Motor'), DEVICES[k].note, pics[k]), part = (c) => Object.entries(PARTS).filter(([, p]) => p.cat === c).map(([k, p]) => card(k, p.name, p.note, pics[k])).join('');
  $('kinds').innerHTML = `<h2>Moving parts</h2><div class="grid">${['motor', 'hinge', 'wheelM'].map(dev).join('')}</div><h2>Weapon pieces</h2><div class="grid">${part('weapon')}</div><h2>Armour</h2><div class="grid">${part('armour')}</div><h2>My parts</h2>` + (lib.length ? `<div class="grid">${lib.map((l, i) => `<div class="mine">${card('lib:' + i, l.name, 'Your own part', (l.pic ||= picture([{ type: 'custom', x: 0, y: 0, z: 0, dir: 2, fwd: 4, g: 0, s: l.s, cells: l.cells, p: 0 }])))}<button class="x" data-forget="${i}" aria-label="Delete ${esc(l.name)}">×</button></div>`).join('')}</div>` : '<p class="dim">Select a part, press Customise, and save it to reuse it here.</p>');
}
function marks() {
  const on = (sel, f) => document.querySelectorAll(sel).forEach((b) => { const v = f(b.dataset); b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); }), cu = ed.mode === 'custom';
  $('kinds').hidden = cu; $('cells').hidden = !cu;
  on('#kinds [data-kind]', (d) => d.kind === placingKey); on('[data-tool]', (d) => d.tool === ed.tool); on('[data-shape]', (d) => d.shape === ed.shape);
  $('mirror').classList.toggle('on', ed.mirror); $('mirror').setAttribute('aria-pressed', ed.mirror); mirrorPlane.visible = ed.mirror; $('thick').textContent = ed.thick;
  if (cu) { $('cMats').innerHTML = materials(ed.mat); $('cPaints').innerHTML = swatches(ed.paint); }
  const o = ed.selected; $('hint').textContent = cu ? { draw: 'Drag on the part to add cells.', erase: 'Drag on the part to cut cells away.', paint: 'Drag on the part to change material and colour.' }[ed.tool] : ed.placing ? 'Click where it should go. R turns it, Esc cancels.' : !o ? 'Pick a part on the left, or click your robot to change it.' : isDev(o) || o.type === 'custom' ? 'Drag it to move it.' : o.type === 'hull' ? 'Pull the orange arrows to resize the frame.' : 'Pull the orange arrows to stretch it. Drag it to move it.';
}
let placingKey = null, listed = '';
function choose(k) { placingKey = k; if (k.startsWith('lib:')) ed.pick('custom', lib[+k.slice(4)]); else ed.pick(k); }
const weaponBox = (q, d) => `<div class="load"><div><b>${q.mass.toFixed(1)} kg</b><span>on the plate</span></div>` + (d.type === 'motor' ? `<div><b>${(q.energy / 1000).toFixed(1)} kJ</b><span>hit energy</span></div><div><b>${q.spin.toFixed(1)} s</b><span>to spin up</span></div><div><b>${q.tip.toFixed(0)} m/s</b><span>tip speed</span></div></div>${q.off > 0.35 ? `<p class="warn">Off balance by ${q.off.toFixed(1)} cells, so it will shake the robot.</p>` : ''}` : '</div>');
function panels() {
  const r = ed.robot; if (!r) return; if (!ed.placing) placingKey = null;
  const opts = robots.map((q, i) => `<option value="${i}">${esc(q.name)}</option>`).join(''); if (opts !== listed) { $('pick').innerHTML = opts; listed = opts; } $('pick').value = current;
  if (document.activeElement !== $('name')) $('name').value = r.name;
  const m = massOf(r); $('mass').textContent = `${m.toFixed(0)} / ${MASS_LIMIT} kg`; $('massBar').style.width = Math.min(100, (m / MASS_LIMIT) * 100) + '%'; $('massBox').classList.toggle('over', m > MASS_LIMIT);
  $('undo').disabled = !ed.undoStack.length; $('redo').disabled = !ed.redoStack.length;
  const o = ed.selected, ws = r.devs.filter((d) => isWheel(d) && d.g === 0 && d.dir < 2), wz = ws.map((d) => d.z + DEVICES[d.type].size / 2), z = ed.balance[2];
  const tip = !ws.length ? '' : z > Math.max(...wz) ? 'Nose-heavy: it will tip forward. Shorten the weapon or add weight at the back.' : z < Math.min(...wz) ? 'Tail-heavy: it will tip back.' : Math.abs(ed.balance[0] - GRID.x / 2) > 1.5 ? 'Heavier on one side.' : 'Well balanced on its wheels.';
  $('stats').hidden = !!o; $('stats').innerHTML = `<h2>${esc(r.name)}</h2><p>${tip} <span>The blue marker is the centre of mass.</span></p>`;
  if (!ed.drag) $('issues').innerHTML = problems(r).map((p) => `<li>${esc(p)}</li>`).join('');
  $('device').hidden = !o; if (o) $('device').innerHTML = detail(o);
  marks(); save();
}
function detail(o) {
  const cu = ed.mode === 'custom', d = isMover(o) ? o : ed.moverOf(o), q = d && ed.loadStats(d); let h = `<h2>${esc(nameOf(o))}</h2>`;
  if (cu) return h + `<p>Only this part changes. ${ed.mirror ? 'Its copies change with it.' : ''}</p>${o.type === 'custom' ? `<label class="f"><span>Name</span><input id="pName" type="text" maxlength="18" value="${esc(nameOf(o))}" autocomplete="off"></label><button id="pSave">Save to My parts</button>` : ''}<button id="pDone" class="primary">Done</button>`;
  if (isMover(o)) {
    const motor = o.type === 'motor', md = o.mode ?? (motor ? 'toggle' : 'hold');
    h += `<div class="f"><span>Key</span><button id="dKey">${keyName(o.key || (motor ? 'Space' : 'KeyF'))}</button></div><div class="f"><span>Works</span><div class="seg"><button data-mode="hold" class="${md === 'hold' ? 'on' : ''}">Held</button><button data-mode="toggle" class="${md === 'toggle' ? 'on' : ''}">On / off</button></div></div><label class="f"><span>Speed</span><input id="dSpeed" type="range" min="20" max="100" step="5" value="${o.speed ?? 100}"><output>${o.speed ?? 100}%</output></label>`;
    if (!motor) h += `<label class="f"><span>Swing</span><input id="dAngle" type="range" min="-150" max="150" step="5" value="${o.angle ?? 100}"><output>${o.angle ?? 100}°</output></label>`;
  } else if (isWheel(o)) h += `<div class="f"><span>Size</span><div class="seg">${[['wheelS', 'Small'], ['wheelM', 'Medium'], ['wheelL', 'Large']].map(([k, n]) => `<button data-wheel="${k}" class="${o.type === k ? 'on' : ''}">${n}</button>`).join('')}</div></div>`;
  else if (!isDev(o)) h += `<p>${ed.sizeText(o)} cells, ${ed.weightOf(o).toFixed(1)} kg</p><div class="mats">${materials(o.m)}</div><div class="paints">${swatches(o.p)}</div>`;
  else h += `<p>${DEVICES[o.type].note}</p>`;
  if (q?.mass) h += (d === o ? '' : `<h2>Weapon on this ${d.type}</h2>`) + weaponBox(q, d);
  const b = []; if (d) b.push('<button id="dPlay">Preview</button>'); if (o.type === 'motor') b.push('<button id="dRev">Reverse</button>'); if (o.type !== 'hull' && o.type !== 'core' && !isWheel(o)) b.push('<button id="dTurn">Turn</button>'); if (!isDev(o)) b.push('<button id="dCustom">Customise</button>'); if (o.type !== 'core' && o.type !== 'hull') b.push('<button id="dDel">Remove</button>');
  return h + `<div class="acts">${b.join('')}</div>`;
}
function openRobot(i) { current = i; ed.load(robots[i]); }
function addRobot(r) { robots.push(r); openRobot(robots.length - 1); }

$('left').addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-kind]'); if (b) { choose(b.dataset.kind); ptr.carry = true; } });
$('left').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return; const D = b.dataset;
  if (D.kind) { if (!ed.placing) choose(D.kind); } else if (D.forget) { lib.splice(+D.forget, 1); palette(); save(); } else if (D.tool) ed.tool = D.tool; else if (D.shape) ed.shape = D.shape; else if (D.mat) ed.mat = D.mat; else if (D.paint) ed.paint = +D.paint; else if (D.thick) ed.thick = Math.max(1, Math.min(8, ed.thick + +D.thick));
  marks();
});
$('device').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return; const D = b.dataset, o = ed.selected;
  if (D.mode) ed.tweak({ mode: D.mode }); else if (D.mat) ed.tweak({ m: D.mat }); else if (D.paint) ed.tweak({ p: +D.paint }); else if (D.wheel) ed.wheel(D.wheel);
  else if (b.id === 'dRev') ed.tweak({ rev: !o.rev }); else if (b.id === 'dDel') ed.drop(); else if (b.id === 'dPlay') ed.play(); else if (b.id === 'dTurn') ed.spin(); else if (b.id === 'dCustom') ed.customise(); else if (b.id === 'pDone') ed.finish();
  else if (b.id === 'pSave') { const q = ed.saved(); if (q) { lib.push({ name: o.name || 'My part', ...q }); palette(); save(); ed.finish(); toast(`Saved. You will find it under My parts.`); } } else if (b.id === 'dKey') { b.textContent = 'Press a key…'; capture = true; }
});
$('device').addEventListener('input', (e) => { if (e.target.type === 'range') e.target.nextElementSibling.textContent = e.target.value + (e.target.id === 'dSpeed' ? '%' : '°'); });
$('device').addEventListener('change', (e) => ed.tweak(e.target.id === 'pName' ? { name: e.target.value.trim() || 'My part' } : e.target.id === 'dSpeed' ? { speed: +e.target.value } : { angle: +e.target.value }));
let capture = false;
$('pick').onchange = (e) => openRobot(+e.target.value);
$('name').oninput = (e) => { ed.robot.name = e.target.value.slice(0, 24) || 'Unnamed'; panels(); };
$('new').onclick = () => { $('start').hidden = false; $('start').querySelector('button').focus(); };
$('start').onclick = (e) => { const b = e.target.closest('button'); if (b?.dataset.frame) { addRobot(frameRobot(b.dataset.frame, FRAMES[b.dataset.frame].name)); ed.select(2); toast('It already drives. Pull the arrows to resize it, then add a motor.'); } if (b || e.target === $('start')) $('start').hidden = true; };
$('copy').onclick = () => { const r = deserialize(JSON.parse(JSON.stringify(serialize(ed.robot)))); r.id = newId(); r.name = `${r.name} copy`.slice(0, 24); addRobot(r); };
let sure = 0; $('del').onclick = () => { if (Date.now() - sure > 3000) { sure = Date.now(); toast('Click Delete again to remove this robot for good.'); return; } sure = 0; robots.splice(current, 1); if (!robots.length) robots = examples(); openRobot(Math.max(0, current - 1)); };
$('ex').onclick = () => { for (const r of examples()) { r.id = newId(); robots.push(r); } openRobot(robots.length - 4); toast('Added fresh copies of the four example robots.'); };
$('undo').onclick = () => ed.undo(); $('redo').onclick = () => ed.redo(); $('mirror').onclick = () => { ed.mirror = !ed.mirror; panels(); };
$('views').onclick = (e) => { const v = e.target.dataset.view; if (!v) return; [orbit.yaw, orbit.pitch] = { front: [0, 0.05], side: [Math.PI / 2, 0.05], top: [Math.PI, 1.55], angle: [0.65, 0.5] }[v]; };
$('test').onclick = () => toArena();

// ---------- pointer ----------
const ptr = { x: 0, y: 0, in: false, drag: null };
const ndc = (e) => { ptr.x = (e.clientX / innerWidth) * 2 - 1; ptr.y = 1 - (e.clientY / innerHeight) * 2; ptr.cx = e.clientX; ptr.cy = e.clientY; };
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  document.activeElement?.blur?.(); wake(); ndc(e); try { canvas.setPointerCapture(e.pointerId); } catch { /* not all pointers can be captured */ }
  ptr.drag = { x: e.clientX, y: e.clientY, pan: e.button === 1 || (e.button === 2 && e.shiftKey), orbit: true };
  if (mode === 'editor' && e.button === 0) {
    ed.setRay(ptr.x, ptr.y); ptr.drag.orbit = !ed.down(ed.hit());
  }
});
canvas.addEventListener('pointermove', (e) => {
  ndc(e); ptr.in = true; const d = ptr.drag; if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY;
  if (!d.orbit) { if (ed.drag || ed.stroke) { ed.setRay(ptr.x, ptr.y); ed.dragTo(); } return; }
  if (mode === 'arena') { arena.yaw -= dx * 0.006; arena.pitch = Math.max(0.05, Math.min(1.45, arena.pitch + dy * 0.005)); return; }
  if (d.pan) { const r = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0), u = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1); orbit.target.addScaledVector(r, -dx * 0.004).addScaledVector(u, dy * 0.004).clampLength(0, 2.5); return; }
  orbit.yaw -= dx * 0.008; orbit.pitch = Math.max(-0.7, Math.min(1.55, orbit.pitch + dy * 0.007));
});
const up = () => { if (ed.drag || ed.stroke) ed.up(); ptr.drag = null; };
// parts can also be dragged straight from the list onto the robot
addEventListener('pointermove', (e) => { if (ptr.carry) { ndc(e); ptr.in = document.elementFromPoint(e.clientX, e.clientY) === canvas; } });
addEventListener('pointerup', (e) => { if (!ptr.carry) return; ptr.carry = false; if (mode === 'editor' && ed.placing && document.elementFromPoint(e.clientX, e.clientY) === canvas) { ndc(e); ed.setRay(ptr.x, ptr.y); const h = ed.hit(); if (h) ed.place(h); } });
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', () => { ed.cancel(); ptr.drag = null; }); canvas.addEventListener('pointerleave', () => { ptr.in = false; });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); const f = Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.002); if (mode === 'arena') arena.dist = Math.max(2.2, Math.min(14, arena.dist * f)); else orbit.dist = Math.max(1.6, Math.min(10, orbit.dist * f)); }, { passive: false });

// ---------- keys ----------
addEventListener('keydown', (e) => {
  if (capture) { e.preventDefault(); if (RESERVED.includes(e.code)) { if (e.code !== 'Escape') { toast(`${keyName(e.code)} is already used for driving. Pick another key.`); return; } } else ed.tweak({ key: e.code }); capture = false; panels(); return; }
  if (/^(INPUT|SELECT)$/.test(e.target.tagName) && !(e.target.type === 'range')) return;
  if (mode === 'arena') {
    if (e.target.tagName === 'BUTTON') e.target.blur();
    if (/^(Arrow|Space|Tab|Slash|Quote)/.test(e.code) || !(e.ctrlKey || e.metaKey || e.altKey)) e.preventDefault();
    if (e.repeat) return; arena.keys.add(e.code);
    if (e.code === 'Escape') toEditor(); if (e.code === 'KeyR') restart(); if (e.code === 'KeyT') setSlow(arena.slow === 1 ? 0.2 : 1); return;
  }
  if (mode !== 'editor') return;
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) ed.redo(); else ed.undo(); return; }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') { e.preventDefault(); ed.redo(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const n = { ArrowLeft: 1, ArrowRight: 0, ArrowUp: 4, ArrowDown: 5, PageUp: 2, PageDown: 3 }[e.code];
  if (n !== undefined && ed.selected && ed.mode === 'build' && e.target.type !== 'range') { e.preventDefault(); ed.step(n); return; }
  if (e.code === 'KeyM') { ed.mirror = !ed.mirror; panels(); }
  if (ed.mode === 'custom') {
    const t = TOOLS.find((q) => e.code === `Digit${q[2]}`); if (t) ed.tool = t[0]; if (e.code === 'KeyB') ed.shape = ed.shape === 'box' ? 'pencil' : 'box';
    if (e.code === 'BracketLeft' || e.code === 'Minus') ed.thick = Math.max(1, ed.thick - 1); if (e.code === 'BracketRight' || e.code === 'Equal') ed.thick = Math.min(8, ed.thick + 1);
    if (e.code === 'Escape') { if (ed.stroke) ed.cancel(); else ed.finish(); } marks(); return;
  }
  if (e.code === 'KeyR') { if (ed.placing) { ed.setRay(ptr.x, ptr.y); ed.turnGhost(ed.hit()); } else ed.spin(); }
  if (e.code === 'Delete' || e.code === 'Backspace') ed.drop();
  if (e.code === 'Escape') { if (!$('start').hidden) $('start').hidden = true; else if (ed.drag) ed.cancel(); else { ed.placing = null; ed.select(null); panels(); } }
  if (e.code === 'Enter' && e.target.tagName !== 'BUTTON') toArena();
});
addEventListener('keyup', (e) => arena?.keys.delete(e.code)); addEventListener('blur', () => arena?.keys.clear());

// ---------- arena ----------
let arena = null;
const SLIDERS = [['gravity', 'Gravity', 0.2, 3, 'How heavy everything feels'], ['grip', 'Wheel grip', 0.2, 2, 'Applies after a restart'], ['drive', 'Drive power', 0.2, 3, 'Push from the wheels'], ['weapon', 'Weapon power', 0.2, 3, 'Torque of motors and hinges'], ['damage', 'Damage', 0, 3, 'How much a hit breaks'], ['strength', 'Material strength', 0.3, 3, 'How much cells can take']];
const pct = (k) => Math.round((arena.tune[k] / TUNE[k]) * 100) + '%';
function targetDef() { if (target === 'none') return null; return robots.find((r) => r.id === target) || dummyRobot(); }
function restart() { arena.start(ed.robot, targetDef()); controlsList(); }
function toArena() {
  if (massOf(ed.robot) > MASS_LIMIT) toast('Over the weight limit, but fine for testing.');
  ed.cancel(); ed.placing = null; if (ed.mode === 'custom') ed.finish(); saveNow(); wake(); document.activeElement?.blur?.(); mode = document.body.dataset.mode = 'arena'; arena.keys.clear();
  $('foe').innerHTML = '<option value="dummy">Crash dummy</option><option value="none">Nobody</option>' + robots.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join(''); $('foe').value = target; if (!$('foe').value) $('foe').value = target = 'dummy';
  restart();
}
function toEditor() { mode = document.body.dataset.mode = 'editor'; setSlow(1); arena.clear(); arena.keys.clear(); if (hum) hum.g.gain.value = 0; panels(); }
function setSlow(v) { arena.slow = v; $('slow').value = v; $('slowV').textContent = v === 1 ? 'Normal' : `${Math.round(v * 100)}%`; }
function controlsList() {
  const by = new Map(); for (const d of arena.me.movers) { const k = d.key || (d.type === 'motor' ? 'Space' : 'KeyF'); by.set(k, [...(by.get(k) || []), d]); }
  $('keys').innerHTML = [['W A S D', 'Drive'], ...[...by].map(([k, l]) => [keyName(k), l.map((d) => (d.type === 'motor' ? 'Motor' : 'Hinge') + (d.jammed ? ' (jammed)' : '')).join(', ')]), ['X', 'Roll back over'], ['R', 'Restart'], ['T', 'Slow motion']].map(([k, t]) => `<span><kbd>${esc(k)}</kbd>${esc(t)}</span>`).join('');
}
function hud() {
  const r = arena.readout(), hp = (R) => Math.max(0, Math.round((R.core.hp / R.core.max) * 100)), kj = (e) => (e >= 1000 ? (e / 1000).toFixed(1) + ' kJ' : Math.round(e) + ' J');
  const side = (R, n) => `<h2>${esc(R.def.name)}</h2><i class="bar"><u style="width:${hp(R)}%"></u></i><p>${R.dead ? 'Core destroyed' : `Core ${hp(R)}%`}, ${R.lost} of ${R.cells0} cells lost</p>`;
  $('mine').innerHTML = side(r.mine) + `<p>${r.speed.toFixed(1)} m/s</p>` + r.movers.map((m) => `<p>${m.d.type === 'motor' ? `Motor ${m.live ? Math.round(m.rpm) + ' rpm' : 'broken off'}` : `Hinge ${m.live ? Math.round(m.deg) + '°' : 'broken off'}`}</p>`).join('');
  $('theirs').hidden = !r.foe; if (r.foe) $('theirs').innerHTML = side(r.foe) + (r.best ? `<p>Hardest hit ${kj(r.best)}</p>` : '');
  if (hum && ac) { const f = Math.max(0, ...r.movers.filter((m) => m.d.type === 'motor' && m.live).map((m) => m.rpm)); hum.o.frequency.setTargetAtTime(30 + f * 0.22 * arena.slow, ac.currentTime, 0.05); hum.g.gain.setTargetAtTime(muted ? 0 : Math.min(0.035, f / 9000), ac.currentTime, 0.05); }
}
document.querySelector('#tune summary').addEventListener('click', (e) => e.currentTarget.blur()); $('back').onclick = toEditor; $('again').onclick = () => restart(); $('slow').oninput = (e) => setSlow(+e.target.value); $('foe').onchange = (e) => { target = e.target.value; e.target.blur(); save(); restart(); };
$('mute').onclick = () => { muted = !muted; $('mute').textContent = muted ? 'Sound off' : 'Sound on'; };

// ---------- part pictures ----------
let studio = null;
function picture(objs) {
  if (!studio) { const c = document.createElement('canvas'), r = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(128, 128, false); r.toneMapping = THREE.ACESFilmicToneMapping; const s = new THREE.Scene(); s.add(new THREE.HemisphereLight(0xffffff, 0x6b727d, 1.6)); const l = new THREE.DirectionalLight(0xffffff, 3); l.position.set(2, 4, 3); s.add(l); s.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; studio = { c, r, s, cam: new THREE.PerspectiveCamera(26, 1, 0.05, 40) }; }
  const { c, r, s, cam } = studio, g = new THREE.Group(), cells = new Map();
  for (const o of objs) if (isDev(o)) for (const m of Object.values(deviceMeshes(o))) g.add(m); else for (const [x, y, z, m, p] of partCells(o)) cells.set(key(x, y, z), { m, p });
  const m = cellMesh(cells); if (m) g.add(m); s.add(g); g.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(g).getBoundingSphere(new THREE.Sphere()), d = (b.radius / Math.sin(0.227)) * 0.92; cam.position.set(b.center.x + d * 0.58, b.center.y + d * 0.52, b.center.z + d * 0.63); cam.lookAt(b.center); r.render(s, cam); s.remove(g); return c.toDataURL();
}
function pictures() {
  const out = {}, base = (k) => ({ type: k, x: 10, y: 2, z: 10, g: 0, p: 0 });
  for (const [k, D] of Object.entries(DEVICES)) out[k] = picture([{ ...base(k), dir: D.wheel ? 0 : 2, fwd: D.wheel ? 2 : 4 }]);
  for (const [k, P] of Object.entries(PARTS)) if (P.cat) out[k] = picture([{ ...base(k), s: P.s, m: P.m, dir: ['scoop', 'wedge', 'plate', 'bumper'].includes(k) ? 4 : 2, fwd: ['scoop', 'wedge', 'plate', 'bumper'].includes(k) ? 2 : 4 }]);
  $('frames').innerHTML = Object.entries(FRAMES).map(([k, f]) => { const r = frameRobot(k); return `<button data-frame="${k}"><img src="${picture([...r.parts, ...r.devs])}" alt=""><b>${f.name}</b><span>${f.note}</span></button>`; }).join('');
  return out;
}

// ---------- loop ----------
let last = 0, hudT = 0;
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(0.1, (now - last) / 1000 || 0.016); last = now; draw(dt);
}
function draw(dt) {
  if (mode === 'editor') {
    const c = Math.cos(orbit.pitch) * orbit.dist; camera.position.set(orbit.target.x + Math.sin(orbit.yaw) * c, orbit.target.y + Math.sin(orbit.pitch) * orbit.dist, orbit.target.z + Math.cos(orbit.yaw) * c); camera.lookAt(orbit.target); camera.updateMatrixWorld();
    if (ptr.in && !ptr.drag) { ed.setRay(ptr.x, ptr.y); canvas.style.cursor = ed.hover(ed.hit()); } else { if (!ed.o) ed.setRay(0, 0); ed.hover(null); }
    const t = $('tip'); t.hidden = !ed.info; if (ed.info) { t.textContent = ed.info; t.style.transform = `translate(${ptr.cx + 16}px,${ptr.cy + 16}px)`; }
    ed.tick(dt); renderer.render(shop, camera);
  } else if (mode === 'arena') {
    arena.update(dt); for (const e of arena.events.splice(0)) sound(e);
    if ((hudT -= dt) < 0) { hudT = 0.1; hud(); } renderer.render(ring, camera);
  }
}
async function boot() {
  resize(); await RAPIER.init(); try { await document.fonts.load('700 74px "Chakra Petch"'); } catch { /* fallback font is fine */ }
  arena = new Arena(RAPIER, ring, camera); $('sliders').innerHTML = SLIDERS.map(([k, n, a, b, t]) => `<label title="${t}"><span>${n}</span><output id="o_${k}">100%</output><input id="s_${k}" type="range" min="${a}" max="${b}" step="0.05" value="1"></label>`).join('');
  $('sliders').oninput = (e) => { const k = e.target.id.slice(2); arena.tune[k] = TUNE[k] * +e.target.value; $('o_' + k).textContent = pct(k); };
  $('sliderReset').onclick = () => { for (const [k] of SLIDERS) { arena.tune[k] = TUNE[k]; $('s_' + k).value = 1; $('o_' + k).textContent = '100%'; } };
  load(); pics = pictures(); $('tools').innerHTML = TOOLS.map(([t, n, k]) => `<button data-tool="${t}">${n}<kbd>${k}</kbd></button>`).join(''); palette(); mode = document.body.dataset.mode = 'editor'; openRobot(current); requestAnimationFrame(frame);
}
window.vrw = { ed, orbit, robots: () => robots, get arena() { return arena; }, toArena, toEditor, draw };
boot().catch((e) => { $('loading').textContent = `The game could not start: ${e.message}`; });
