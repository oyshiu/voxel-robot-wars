import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { S, GRID, MATERIALS, MAT_KEYS, PAINTS, DEVICES, MASS_LIMIT, DIRS, problems, serialize, deserialize, emptyRobot, newId, examples, dummyRobot, isMover, isWheel, massOf, basis, defaultFwd } from './model.js';
import { TUNE } from './sim.js';
import { Editor } from './editor.js';
import { Arena } from './arena.js';
import { cellMesh, deviceMeshes } from './voxels.js';

const $ = (id) => document.getElementById(id), esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
let mode = 'loading';

// ---------- storage ----------
const STORE = 'vrw2';
let robots = [], current = 0, target = 'dummy';
function load() {
  try { const o = JSON.parse(localStorage.getItem(STORE)); robots = (o?.robots || []).map(deserialize).filter(Boolean); current = o?.current || 0; target = o?.target || 'dummy'; } catch { /* storage may be blocked */ }
  if (!robots.length) robots = examples();
  current = Math.min(current, robots.length - 1);
}
let saveT; const save = () => { clearTimeout(saveT); saveT = setTimeout(saveNow, 300); };
function saveNow() { try { localStorage.setItem(STORE, JSON.stringify({ robots: robots.map(serialize), current, target })); } catch { /* storage may be blocked */ } }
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
const TOOLS = [['draw', 'Draw', '1'], ['erase', 'Erase', '2'], ['paint', 'Repaint', '3'], ['select', 'Select', '4']];

function buildPanels(thumbs) {
  $('tools').innerHTML = TOOLS.map(([t, n, k]) => `<button data-tool="${t}">${n}<kbd>${k}</kbd></button>`).join('');
  const top = Math.max(...MAT_KEYS.map((k) => MATERIALS[k].mass)), tt = Math.max(...MAT_KEYS.map((k) => MATERIALS[k].tough));
  $('mats').innerHTML = MAT_KEYS.map((k) => { const m = MATERIALS[k], bar = (n, v) => `<span>${n}</span><i><u style="width:${Math.round(v * 100)}%"></u></i>`; return `<button data-mat="${k}" title="${m.note}"><b><em style="background:#${m.color.toString(16)}"></em>${m.name}</b><small>${bar('Weight', m.mass / top)}${bar('Strength', m.tough / tt)}</small></button>`; }).join('');
  $('paints').innerHTML = PAINTS.map((p, i) => `<button data-paint="${i}" aria-label="${i ? 'Paint colour ' + i : 'Bare material'}" title="${i ? 'Paint' : 'Bare material'}" style="background:${p === null ? 'linear-gradient(135deg,#d9dce0 45%,#5b626d 55%)' : '#' + p.toString(16).padStart(6, '0')}"></button>`).join('');
  $('devs').innerHTML = Object.entries(DEVICES).map(([k, d]) => `<button data-dev="${k}" title="${d.note}"><img src="${thumbs[k]}" alt=""><span>${k === 'core' ? 'Move core' : d.name.replace('Rotary motor', 'Motor')}</span><small>${d.mass} kg</small></button>`).join('');
}
const setTool = (t) => { ed.tool = t; ed.drag = null; ed.hover(null); marks(); };
function marks() {
  const on = (sel, f) => document.querySelectorAll(sel).forEach((b) => { const v = f(b.dataset); b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); });
  on('[data-tool]', (d) => d.tool === ed.tool); on('[data-shape]', (d) => d.shape === ed.shape); on('[data-mat]', (d) => d.mat === ed.mat); on('[data-paint]', (d) => +d.paint === ed.paint); on('[data-dev]', (d) => ed.tool === 'place' && d.dev === ed.placing);
  $('mirror').classList.toggle('on', ed.mirror); $('mirror').setAttribute('aria-pressed', ed.mirror); mirrorPlane.visible = ed.mirror;
  $('thick').textContent = ed.thick; $('cutV').textContent = ed.cut === GRID.y ? 'Full height' : `Layers 1 to ${ed.cut}`; $('shapeRow').hidden = ed.tool === 'place' || ed.tool === 'select';
  $('hint').textContent = { draw: ed.shape === 'box' ? 'Drag across a surface to fill a rectangle.' : 'Drag across a surface to draw freehand.', erase: 'Drag over cells to cut them away. Click a part to remove it.', paint: 'Drag over cells to give them the material and colour picked below.', select: 'Click a motor, hinge or wheel to change its settings.', place: ed.placing === 'hinge' ? 'Click a surface to mount it. R turns the swing direction.' : ed.placing === 'core' ? 'Click a surface to move the core there.' : 'Click a surface to mount it.' }[ed.tool];
}
let listed = '';
function panels() {
  const r = ed.robot; if (!r) return;
  const opts = robots.map((q, i) => `<option value="${i}">${esc(q.name)}</option>`).join(''); if (opts !== listed) { $('pick').innerHTML = opts; listed = opts; } $('pick').value = current;
  if (document.activeElement !== $('name')) $('name').value = r.name;
  const m = massOf(r); $('mass').textContent = `${m.toFixed(1)} / ${MASS_LIMIT} kg`; $('massBar').style.width = Math.min(100, (m / MASS_LIMIT) * 100) + '%'; $('massBox').classList.toggle('over', m > MASS_LIMIT);
  $('undo').disabled = !ed.undoStack.length; $('redo').disabled = !ed.redoStack.length;
  const side = ed.balance[0] - GRID.x / 2, ws = r.devs.filter((d) => isWheel(d) && d.g === 0 && d.dir < 2), wz = ws.map((d) => d.z + DEVICES[d.type].size / 2), lo = Math.min(...wz), hi = Math.max(...wz), z = ed.balance[2];
  const tip = !ws.length ? '' : z > hi ? 'Nose-heavy: it will tip forward.' : z < lo ? 'Tail-heavy: it will tip back.' : Math.abs(side) > 1.5 ? 'Heavier on one side.' : 'Well balanced on its wheels.';
  $('stats').innerHTML = `<div><b>${r.cells.size}</b><span>cells</span></div><div><b>${r.devs.length}</b><span>parts</span></div><p>${tip} <span>The yellow marker shows the centre of mass.</span></p>`;
  $('issues').innerHTML = problems(r).map((p) => `<li>${esc(p)}</li>`).join('');
  const d = ed.selected; $('device').hidden = !d;
  if (d) {
    const D = DEVICES[d.type], M = isMover(d), motor = d.type === 'motor'; let h = `<h2>${D.name}</h2>`;
    if (M) {
      const q = ed.loadStats(d), md = d.mode ?? (motor ? 'toggle' : 'hold');
      h += `<div class="f"><span>Key</span><button id="dKey">${keyName(d.key || (motor ? 'Space' : 'KeyF'))}</button></div><div class="f"><span>Works</span><div class="seg"><button data-mode="hold" class="${md === 'hold' ? 'on' : ''}">While held</button><button data-mode="toggle" class="${md === 'toggle' ? 'on' : ''}">On / off</button></div></div>`;
      h += `<label class="f"><span>Speed</span><input id="dSpeed" type="range" min="20" max="100" step="5" value="${d.speed ?? 100}"><output>${d.speed ?? 100}%</output></label>`;
      h += motor ? '<div class="f"><span>Direction</span><button id="dRev">Reverse spin</button></div>' : `<label class="f"><span>Swing</span><input id="dAngle" type="range" min="-150" max="150" step="5" value="${d.angle ?? 100}"><output>${d.angle ?? 100}°</output></label><div class="f"><span>Swings to</span><button id="dTurn">Next side</button></div>`;
      if (q.mass) h += `<div class="load"><div><b>${q.mass.toFixed(1)} kg</b><span>on the plate</span></div>` + (motor ? `<div><b>${(q.energy / 1000).toFixed(1)} kJ</b><span>stored at full speed</span></div><div><b>${q.spin.toFixed(1)} s</b><span>to spin up</span></div><div><b>${q.tip.toFixed(0)} m/s</b><span>tip speed</span></div></div>${q.off > 0.35 ? `<p class="warn">Off balance by ${q.off.toFixed(1)} cells, so it will shake the robot.</p>` : ''}` : '</div>');
      h += '<button id="dPlay">Preview movement</button>';
    } else h += `<p>${D.note}</p>`;
    h += `<div class="f"><span>Move</span><div class="seg nud">${[[1, '←', 'Left'], [0, '→', 'Right'], [4, '↑', 'Forward'], [5, '↓', 'Back'], [2, '⤒', 'Up'], [3, '⤓', 'Down']].map(([n, s, t]) => `<button data-nudge="${n}" title="${t}" aria-label="Move ${t.toLowerCase()}">${s}</button>`).join('')}</div></div>`;
    if (d.type !== 'core') h += '<button id="dDel">Remove part and its cells</button>';
    $('device').innerHTML = h;
  }
  marks(); save();
}
function openRobot(i) { current = i; ed.load(robots[i]); }
function add(r) { robots.push(r); openRobot(robots.length - 1); }

$('left').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return; const D = b.dataset;
  if (D.tool) setTool(D.tool); else if (D.shape) ed.shape = D.shape; else if (D.mat) { ed.mat = D.mat; if (ed.tool !== 'paint') setTool('draw'); } else if (D.paint) { ed.paint = +D.paint; if (ed.tool !== 'paint') setTool('draw'); } else if (D.dev) { ed.placing = D.dev; ed.sel = null; ed.refresh(); setTool('place'); } else if (D.thick) ed.thick = Math.max(1, Math.min(8, ed.thick + +D.thick));
  marks();
});
$('device').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return; const D = b.dataset, d = ed.selected;
  if (D.mode) ed.tweak({ mode: D.mode }); else if (D.nudge) ed.nudge(+D.nudge); else if (b.id === 'dRev') ed.tweak({ rev: !d.rev }); else if (b.id === 'dDel') ed.remove(d.id); else if (b.id === 'dPlay') ed.play();
  else if (b.id === 'dTurn') { const o = [4, 0, 5, 1, 2, 3].filter((x) => x >> 1 !== d.dir >> 1); ed.tweak({ fwd: o[(o.indexOf(d.fwd ?? defaultFwd(d.dir)) + 1) % o.length] }); } else if (b.id === 'dKey') { b.textContent = 'Press a key…'; capture = true; }
});
$('device').addEventListener('input', (e) => { e.target.nextElementSibling.textContent = e.target.value + (e.target.id === 'dSpeed' ? '%' : '°'); });
$('device').addEventListener('change', (e) => ed.tweak(e.target.id === 'dSpeed' ? { speed: +e.target.value } : { angle: +e.target.value }));
let capture = false;
$('pick').onchange = (e) => openRobot(+e.target.value);
$('name').oninput = (e) => { ed.robot.name = e.target.value.slice(0, 24) || 'Unnamed'; panels(); };
$('new').onclick = () => { add(emptyRobot()); setTool('draw'); toast('Start by dragging on a side of the core.'); };
$('copy').onclick = () => { const r = deserialize(serialize(ed.robot)); r.id = newId(); r.name = `${r.name} copy`.slice(0, 24); add(r); };
let sure = 0; $('del').onclick = () => { if (Date.now() - sure > 3000) { sure = Date.now(); toast('Click Delete again to remove this robot for good.'); return; } sure = 0; robots.splice(current, 1); if (!robots.length) robots = examples(); openRobot(Math.max(0, current - 1)); };
$('ex').onclick = () => { for (const r of examples()) { r.id = newId(); robots.push(r); } openRobot(robots.length - 4); toast('Added fresh copies of the four example robots.'); };
$('undo').onclick = () => ed.undo(); $('redo').onclick = () => ed.redo(); $('mirror').onclick = () => { ed.mirror = !ed.mirror; marks(); };
$('cut').oninput = (e) => { ed.cut = +e.target.value; ed.refresh(); };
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
    ed.setRay(ptr.x, ptr.y); const h = ed.hit();
    if (h) { ptr.drag.orbit = false; if (ed.tool === 'select') ed.select(h.u.type ? h.u.id : h.u.g || null); else if (ed.tool === 'place') { ed.place(h); setTool('select'); } else ed.start(h); }
  }
});
canvas.addEventListener('pointermove', (e) => {
  ndc(e); ptr.in = true; const d = ptr.drag; if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY;
  if (!d.orbit) { if (ed.drag) { ed.setRay(ptr.x, ptr.y); ed.move(); } return; }
  if (mode === 'arena') { arena.yaw -= dx * 0.006; arena.pitch = Math.max(0.05, Math.min(1.45, arena.pitch + dy * 0.005)); return; }
  if (d.pan) { const r = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0), u = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1); orbit.target.addScaledVector(r, -dx * 0.004).addScaledVector(u, dy * 0.004).clampLength(0, 2.5); return; }
  orbit.yaw -= dx * 0.008; orbit.pitch = Math.max(-0.7, Math.min(1.55, orbit.pitch + dy * 0.007));
});
const up = () => { if (ed.drag) ed.finish(); ptr.drag = null; };
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', () => { ed.drag = null; ptr.drag = null; }); canvas.addEventListener('pointerleave', () => { ptr.in = false; });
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
  if (n !== undefined && ed.selected && e.target.type !== 'range') { e.preventDefault(); ed.nudge(n); return; }
  const t = TOOLS.find((q) => e.code === `Digit${q[2]}`); if (t) setTool(t[0]);
  if (e.code === 'KeyM') { ed.mirror = !ed.mirror; marks(); } if (e.code === 'KeyB') { ed.shape = ed.shape === 'box' ? 'pencil' : 'box'; marks(); }
  if (e.code === 'BracketLeft' || e.code === 'Minus') { ed.thick = Math.max(1, ed.thick - 1); marks(); } if (e.code === 'BracketRight' || e.code === 'Equal') { ed.thick = Math.min(8, ed.thick + 1); marks(); }
  if (e.code === 'KeyR' && ed.tool === 'place') { const o = [4, 0, 5, 1, 2, 3], c = ed.plan0?.list[0]; if (c) { const q = o.filter((x) => x >> 1 !== c.dir >> 1); ed.fwd = q[(q.indexOf(c.fwd ?? defaultFwd(c.dir)) + 1) % q.length]; } }
  if ((e.code === 'Delete' || e.code === 'Backspace') && ed.selected) ed.remove(ed.sel); if (e.code === 'Escape') { ed.drag = null; ed.select(null); setTool('select'); } if (e.code === 'Enter' && e.target.tagName !== 'BUTTON') toArena();
});
addEventListener('keyup', (e) => arena?.keys.delete(e.code)); addEventListener('blur', () => arena?.keys.clear());

// ---------- arena ----------
let arena = null;
const SLIDERS = [['gravity', 'Gravity', 0.2, 3, 'How heavy everything feels'], ['grip', 'Wheel grip', 0.2, 2, 'Applies after a restart'], ['drive', 'Drive power', 0.2, 3, 'Push from the wheels'], ['weapon', 'Weapon power', 0.2, 3, 'Torque of motors and hinges'], ['damage', 'Damage', 0, 3, 'How much a hit breaks'], ['strength', 'Material strength', 0.3, 3, 'How much cells can take']];
const pct = (k) => Math.round((arena.tune[k] / TUNE[k]) * 100) + '%';
function targetDef() { if (target === 'none') return null; return robots.find((r) => r.id === target) || dummyRobot(); }
function restart() { arena.start(ed.robot, targetDef()); controlsList(); }
function toArena() {
  if (massOf(ed.robot) > MASS_LIMIT) { toast('Too heavy to test. Get the robot under the weight limit first.'); return; }
  saveNow(); wake(); document.activeElement?.blur?.(); mode = document.body.dataset.mode = 'arena'; arena.keys.clear();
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
function thumbnails() {
  const c = document.createElement('canvas'), r = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(112, 112, false); r.toneMapping = THREE.ACESFilmicToneMapping;
  const s = new THREE.Scene(), cam = new THREE.PerspectiveCamera(28, 1, 0.1, 10), out = {}; s.add(new THREE.HemisphereLight(0xffffff, 0x555a63, 2.4)); const l = new THREE.DirectionalLight(0xffffff, 3); l.position.set(2, 4, 3); s.add(l);
  for (const [k, D] of Object.entries(DEVICES)) {
    const d = { type: k, x: GRID.x / 2 - (D.wheel ? D.len : D.size) / 2, y: 0, z: GRID.z / 2 - D.size / 2, dir: D.wheel ? 0 : 2, fwd: 4 }, m = Object.values(deviceMeshes(d)); if (!D.wheel) d.fwd = 4;
    m.forEach((o) => s.add(o)); const z = (D.size * S) / (D.wheel ? 0.56 : 0.44); cam.position.set(1.05 * z, 0.95 * z + 0.1, 1.05 * z); cam.lookAt(0, ((D.wheel ? D.size : D.len) * S) / 2, 0); r.render(s, cam); out[k] = c.toDataURL(); m.forEach((o) => s.remove(o));
  }
  r.dispose(); r.forceContextLoss(); return out;
}

// ---------- loop ----------
let last = 0, hudT = 0;
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(0.1, (now - last) / 1000 || 0.016); last = now; draw(dt);
}
function draw(dt) {
  if (mode === 'editor') {
    const c = Math.cos(orbit.pitch) * orbit.dist; camera.position.set(orbit.target.x + Math.sin(orbit.yaw) * c, orbit.target.y + Math.sin(orbit.pitch) * orbit.dist, orbit.target.z + Math.cos(orbit.yaw) * c); camera.lookAt(orbit.target); camera.updateMatrixWorld();
    if (ed.drag) ed.hover(null); else if (ptr.in && !ptr.drag) { ed.setRay(ptr.x, ptr.y); const h = ed.hit(); ed.plan0 = h && ed.tool === 'place' ? ed.plan(h) : null; ed.hover(h); } else ed.hover(null);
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
  load(); buildPanels(thumbnails()); mode = document.body.dataset.mode = 'editor'; openRobot(current); requestAnimationFrame(frame);
}
window.vrw = { ed, orbit, robots: () => robots, get arena() { return arena; }, toArena, toEditor, draw };
boot().catch((e) => { $('loading').textContent = `The game could not start: ${e.message}`; });
