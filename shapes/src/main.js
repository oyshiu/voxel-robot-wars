import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { TYPES, ACTS, moveOf, bothWays, KEYS, WEAPONS, FRAMES, PAINTS, LIMIT, frameRobot, examples, print, restore, toDef, massOf, resolve, solidsOf, setParam, make, stamp, uid, isMover, weightOf } from './parts.js';
import { MATERIALS, coreHealth } from './materials.js';
import { volume } from './geom.js';
import { COUNT, TUNE } from './sim.js';
import { dummy } from './dummy.js';
import { inspect } from './check.js';
import { Editor } from './editor.js';
import { pack, unpack } from './share.js';
import { Arena, portrait } from './arena.js';
import { picker } from './picker.js';
import { maker, shelf, loadShelf, saveShelf, choices } from './maker.js';
import { trapPicture } from './trapview.js';
import { stock } from './roster.js';
import { matchView } from './matchview.js';
import { collection, names } from './pieces.js';
import { skin, paintMaterial, partMeshes, wheelMesh, trackMesh } from './view.js';
import { LIVERIES, liveryOf, dress, colourOf, patternOf } from './livery.js';

const $ = (id) => document.getElementById(id), esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
let mode = 'loading', ed, arena, bots, mk, bout, bag; // bag: the pieces the player has earned

// ---------- saving ----------
const STORE = 'vrw-shapes'; let robots = [], current = 0, lib = [], target = 'dummy', seen = false;
const OLD = [513179579, 3506936655, 2802609179, 3242542239, 3386862408, 1482674866]; // earlier versions of Whirl, Knocker and Buzz: swapped for the new ones, but only if nobody changed them
function load() { try { const o = JSON.parse(localStorage.getItem(STORE)); robots = (o?.robots || []).map(restore).filter(Boolean); lib = (o?.lib || []).filter((l) => Array.isArray(l?.list) && l.list.every((i) => TYPES[i.type])); current = o?.current || 0; target = o?.target || 'dummy'; seen = robots.length > 0; } catch { /* storage may be blocked */ } if (!robots.length) robots = examples(); else robots = robots.map((r) => (OLD.includes(print(r)) && examples().find((e) => e.id === r.id)) || r); current = Math.max(0, Math.min(current, robots.length - 1)); }
const saved = { read: () => localStorage.getItem('vrw-pieces'), write: (t) => localStorage.setItem('vrw-pieces', t) };
const saveNow = () => { try { localStorage.setItem(STORE, JSON.stringify({ robots, current, lib, target })); } catch { /* storage may be blocked */ } }; let saveT; const save = () => { clearTimeout(saveT); saveT = setTimeout(saveNow, 300); }; addEventListener('pagehide', saveNow);

// ---------- renderer ----------
const canvas = $('c'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 0.95;
const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 120), env = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
function makeScene(bg, size, fog) { const s = new THREE.Scene(); s.background = new THREE.Color(bg); s.environment = env; s.environmentIntensity = 0.6; if (fog) s.fog = new THREE.Fog(bg, 18, 46); const d = new THREE.DirectionalLight(0xfff4e2, 2.7); d.position.set(-7, 13, 5 * (fog ? -1 : 1)); d.castShadow = true; d.shadow.mapSize.set(2048, 2048); Object.assign(d.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 1, far: 40 }); d.shadow.bias = -0.0005; d.shadow.normalBias = 0.012; s.add(d); const r = new THREE.DirectionalLight(0x9fc0ff, 0.8); r.position.set(8, 5, fog ? 10 : -10); s.add(r); return s; }
const shop = makeScene(0x2b2e33, 2.4), ring = makeScene(0x1b1d20, 11, true);
{ // workbench: a round floor with a faint grid and an arrow for the front
  const f = new THREE.Mesh(new THREE.CircleGeometry(9, 64), new THREE.MeshStandardMaterial({ color: 0x3a3e45, roughness: 0.85 })); f.rotation.x = -Math.PI / 2; f.position.y = -0.002; f.receiveShadow = true; shop.add(f);
  const g = new THREE.GridHelper(3, 12, 0x5b616b, 0x4a4f57); g.position.y = 0.001; shop.add(g); shop.fog = new THREE.Fog(0x2b2e33, 6, 13);
  const a = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([[0, 0.16], [0.13, -0.06], [0, -0.01], [-0.13, -0.06]].map(([x, y]) => new THREE.Vector2(x, y)))), new THREE.MeshBasicMaterial({ color: 0xe7b416, side: THREE.DoubleSide })); a.rotation.x = Math.PI / 2; a.position.set(0, 0.004, 1.72); shop.add(a);
}
const resize = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }; addEventListener('resize', resize); resize();
// the top bar takes more rows on a narrow screen; the panels start below it
const bars = [...document.querySelectorAll('.top')], barSize = new ResizeObserver(() => { const h = Math.max(...bars.map((b) => b.offsetHeight)); if (h) document.documentElement.style.setProperty('--top', `${h}px`); }); for (const b of bars) barSize.observe(b);
const TOUCH = matchMedia('(pointer:coarse)').matches, tapped = (s) => (TOUCH ? s.replace('Click', 'Tap') : s);
const orbit = { yaw: 0.7, pitch: 0.42, dist: 4.1, y: 0.3 };
function lookShop() { const wide = innerWidth > 700 ? innerWidth : 0, left = wide ? $('left').offsetWidth : 0, right = !wide ? 0 : innerWidth > 900 ? 262 : 206; // fixed, so the view never jumps when the panel opens
  const bar = document.querySelector('.top.e').offsetHeight, low = document.body.dataset.part ? 214 : 200; // on a phone: the space between the top bar and the parts
  camera.setViewOffset(innerWidth, innerHeight, (right - left) / 2, wide ? -20 : (low - bar) / 2, innerWidth, innerHeight); const D = orbit.dist * portrait(camera), c = Math.cos(orbit.pitch) * D; camera.position.set(Math.sin(orbit.yaw) * c, orbit.y + Math.sin(orbit.pitch) * D, Math.cos(orbit.yaw) * c); camera.lookAt(0, orbit.y, 0); }

// ---------- pictures for the buttons ----------
let studio; const shots = new Map();
function shoot(g, key) {
  if (!studio) { const c = document.createElement('canvas'); c.width = c.height = 144; const r = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true, preserveDrawingBuffer: true }); r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.1; const s = new THREE.Scene(), d = new THREE.DirectionalLight(0xffffff, 2.6); d.position.set(3, 6, 4); s.add(d); s.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; studio = { c, r, s, cam: new THREE.PerspectiveCamera(24, 1, 0.05, 50) }; }
  const { c, r, s, cam } = studio; s.add(g); const b = new THREE.Box3().setFromObject(g), m = b.getCenter(new THREE.Vector3()), R = b.getSize(new THREE.Vector3()).length() / 2; cam.position.set(m.x + R * 2.7, m.y + R * 2.2, m.z + R * 3.3); cam.lookAt(m); r.render(s, cam); s.remove(g); const u = c.toDataURL(); shots.set(key, u); return u;
}
function picture(items, key, livery) {
  if (shots.has(key)) return shots.get(key);
  const g = new THREE.Group(), T2 = (T) => new THREE.Matrix4().makeBasis(new THREE.Vector3(...T.x), new THREE.Vector3(...T.y), new THREE.Vector3(...T.z)).setPosition(...T.t);
  for (const { item, T0 } of resolve({ items })) { const t = TYPES[item.type], sub = new THREE.Group(); sub.applyMatrix4(T2(T0)); if (item.type === 'wheel') { const w = wheelMesh({ ...item.p, x: 0, y: item.p.w / 2 + 0.015, z: 0 }, item.paint ?? livery?.trim ?? t.color); w.rotation.z = Math.PI / 2; sub.add(w); } else { const S = solidsOf(item, T0); for (const s of [...S.fixed, ...S.plate]) sub.add(new THREE.Mesh(skin(s.poly, s.mat || item.mat, livery ? (S.plate.includes(s) ? livery.trim : colourOf(livery, item, s, t.color)) : s.mat ? s.color : item.paint ?? s.color ?? t.color, livery ? { trim: livery.trim, pattern: patternOf(livery, item) } : {}), paintMaterial(s.mat || item.mat))); if (item.type === 'track') sub.add(trackMesh(item.p, item.paint ?? livery?.trim ?? 0xe7b416)); } g.add(sub); }
  return shoot(g, key);
}

function dummyPicture() { if (shots.has('dummy')) return shots.get('dummy'); const g = new THREE.Group(), d = dummy(); for (const p of d.parts) g.add(partMeshes({ ...p, state: p.chunks, full: p.chunks.length, hurt: 0 }, false)); for (const w of d.wheels) g.add(wheelMesh(w, d.glow)); return shoot(g, 'dummy'); }

// ---------- sound ----------
let ac = null, hum = null, muted = false, lastS = 0;
const wake = () => { try { if (!ac) { ac = new AudioContext(); const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain(); o.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 480; g.gain.value = 0; o.connect(f).connect(g).connect(ac.destination); o.start(); hum = { o, g }; } ac.resume?.().catch(() => {}); } catch { /* no sound here */ } };
function sound(e) {
  if (!ac || muted || ac.state !== 'running' || e.type === 'flip' || (e.type === 'trap' && e.state === 'warn')) return; const t = ac.currentTime, big = e.type === 'dead' || e.type === 'off'; if (!big && t - lastS < 0.04) return; lastS = t;
  const v = big ? 0.28 : Math.min(0.28, 0.03 + (e.e || 150) / 7000), L = big ? 0.5 : 0.17, n = ac.createBuffer(1, ac.sampleRate * L, ac.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = n; f.type = 'lowpass'; f.frequency.value = e.soft ? 500 : big ? 900 : 2800; g.gain.value = v; s.connect(f).connect(g).connect(ac.destination); s.start();
  if (e.soft || e.kind === 'flames') return; const o = ac.createOscillator(), h = ac.createGain(); o.type = 'square'; o.frequency.setValueAtTime(big ? 120 : 200 + Math.random() * 160, t); o.frequency.exponentialRampToValueAtTime(50, t + 0.2); h.gain.setValueAtTime(v * 0.22, t); h.gain.exponentialRampToValueAtTime(0.001, t + 0.22); o.connect(h).connect(ac.destination); o.start(); o.stop(t + 0.25);
}

// ---------- editor panels ----------
let toastT; const toast = (t) => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, 2600); };
const kindKey = (p) => (p?.key ? p.key : p?.weapon ? `w:${p.weapon}` : p?.list ? `l:${p.id}` : p?.type);
function palette() {
  const tile = (k, name, img, x = '') => `<div class="tile"><button data-kind="${k}"${bag.lacks({ items: kindItems(k) }).length ? ' class="lock" title="Free to use here. For matches you have to earn it first."' : ''}><img src="${img}" alt="" draggable="false">${esc(name)}</button>${x}</div>`, cat = (c) => Object.entries(TYPES).filter(([, t]) => t.cat === c).map(([k, t]) => tile(k, t.name, picture([k === 'wedge' ? make(k, { floor: false }) : make(k)], k))).join('');
  $('left').innerHTML = `<h2>Ready-made weapons</h2><div class="grid two">${Object.entries(WEAPONS).map(([k, w]) => tile(`w:${k}`, w.name, picture(w.make(), `w:${k}`))).join('')}</div><h2>Moving parts</h2><div class="grid">${cat('move')}${tile('v:bigwheel', 'Big wheel', picture(BIG(), 'v:bigwheel'))}</div><h2>Weapon parts</h2><div class="grid">${cat('weapon')}</div><h2>Armour</h2><div class="grid">${cat('armour')}</div><h2>My parts</h2>${lib.length ? `<div class="grid">${lib.map((l) => tile(`l:${l.id}`, l.name, picture(l.list, `l:${l.id}`), `<button class="x" data-forget="${l.id}" aria-label="Delete ${esc(l.name)}">×</button>`)).join('')}</div>` : '<p class="dim">Select a part and press Save. It lands here with everything on it, ready to use again.</p>'}`;
}
const kindItems = (k) => { const f = fromKind(k); return f.list || (f.weapon ? WEAPONS[f.weapon].make() : [make(f.type)]); };
const BIG = () => [make('wheel', { p: { r: 0.3, w: 0.18 } })], fromKind = (k) => (k === 'v:bigwheel' ? { list: BIG(), key: k } : k.startsWith('w:') ? { weapon: k.slice(2) } : k.startsWith('l:') ? { list: lib.find((l) => l.id === k.slice(2)).list, id: k.slice(2) } : { type: k });
const HINTS = { wheel: 'Click a side of the frame.', track: 'Click a side of the frame. Tracks take the place of the wheels.', 'v:bigwheel': 'Click a side of the frame. Wheels taller than the robot also drive upside down.', drum: 'Click the top. The arms reach past the front.', flipper: 'Click near the back of the top. The nose stretches to reach the front.', crusher: 'Click the middle of the top. The claw comes down in front.', grabber: 'Click near the back of the top. The fork stretches to reach the front.', pusher: 'Click near the back of the top. The ram reaches the front.', shell: 'Click the top. The shell fits itself round your robot.', lifter: 'Click near the back of the top. The nose stretches to reach the front.', hammer: 'Click the middle of the top.', spinner: 'Click the middle of the top.', saw: 'Click the top. The arm reaches past the front.' };
const slider = (k, name, v, [, a, b, s], text) => `<label class="sl">${name}<output>${text}</output><input type="range" data-${k} min="${a}" max="${b}" step="${s}" value="${v}"></label>`;
const show = (t, k, v) => (t.percent === k ? `${Math.round(v * 100)}%` : k === 'teeth' ? v : `${Math.round(v * 100)} cm`);
const seg = (attr, list, on) => `<div class="seg">${list.map(([v, n]) => `<button data-${attr}="${v}" class="${String(v) === String(on) ? 'on' : ''}">${n}</button>`).join('')}</div>`;
let live = false; // while a slider moves, keep the panel in place
function panels(quick = false) {
  const r = robots[current], i = ed.selected, c = ed.checked, mass = quick ? massOf(r, ed.list) : c.mass; $('pick').innerHTML = robots.map((q, n) => `<option value="${n}"${n === current ? ' selected' : ''}>${esc(q.name)}</option>`).join(''); if (document.activeElement !== $('name')) $('name').value = r.name;
  $('mass').textContent = `${mass.toFixed(0)} / ${LIMIT} kg`; $('massBar').style.width = `${Math.min(100, (mass / LIMIT) * 100)}%`; $('massBox').classList.toggle('over', mass > LIMIT); $('undo').disabled = !ed.undoStack.length; $('redo').disabled = !ed.redoStack.length; $('sym').classList.toggle('on', ed.symmetry); $('sym').setAttribute('aria-pressed', ed.symmetry);
  const pk = kindKey(ed.placing); for (const b of document.querySelectorAll('[data-kind]')) b.classList.toggle('on', b.dataset.kind === pk); if (!quick) { const n = bag.lacks(r); $('needs').textContent = n.length ? `To bring this robot to a match, earn: ${names(n)}.` : ''; }
  $('hint').textContent = tapped(ed.placing ? `${HINTS[ed.placing.key || ed.placing.weapon || ed.placing.type] || 'Click any surface of your robot.'}${TOUCH ? '' : ' R turns it, Esc cancels.'}` : !i ? 'Click a part to change it, or pick a new one from the list.' : i.type === 'frame' ? 'Pull the orange arrows to reshape the frame.' : TYPES[i.type].tilt ? 'Orange arrows stretch, blue rings turn and tilt. Drag the part to move it.' : 'Orange arrows stretch. Drag the part to move it.');
  $('issues').innerHTML = quick ? $('issues').innerHTML : c.notes.map((n) => `<li>${esc(n)}</li>`).join(''); if (!live) detail(i); $('right').hidden = !i && !c.notes.length && !$('needs').textContent; save();
}
function detail(i) {
  if (i) document.body.dataset.part = '1'; else delete document.body.dataset.part; // on a phone the selected part takes the place of the parts list
  if (!i) { $('detail').innerHTML = ''; return; } const t = TYPES[i.type], I = ed.instance, parent = i.on && robots[current].items.find((q) => q.id === i.on), m = ed.moverOf(i), P = m && moveOf(m) === 'motor' && ed.power(m); let h = `<h2>${t.name}<small>${weightOf(i, I.T0).toFixed(1)} kg${ed.list.filter((q) => q.item.id === i.id).length > 1 ? ' each' : ''}</small></h2>`;
  if (isMover(i)) h += `<div class="f"><span>Key</span>${seg('key', Object.entries(KEYS), i.key)}</div>`;
  if (i.type === 'hinge') h += `<div class="f">${seg('act', Object.entries(ACTS).map(([k, a]) => [k, a.name]), i.act || 'swing')}</div><p class="dim">${ACTS[i.act || 'swing'].note}</p>`;
  if (t.move === 'motor') h += slider('speed', 'Speed', i.speed, [0, 20, 100, 10], `${i.speed}%`) + `<div class="f"><span>Spins</span>${seg('rev', [[0, 'Left'], [1, 'Right']], +i.rev)}</div>`;
  if (i.type === 'hinge') h += slider('max', 'Swing', i.max, [0, 20, 180, 5], `${i.max}°`);
  if (i.type === 'frame') h += `<p class="dim">This is the core. It takes ${(coreHealth(i.mat, solidsOf(i, I.T0).fixed.reduce((a, s) => a + volume(s.poly), 0)) / 1000).toFixed(1)} kJ of hits before the robot is out.</p>`;
  if (t.note && (isMover(i) && i.type !== 'hinge' || i.type === 'track' || i.type === 'drum' || i.type === 'shell')) h += `<p class="dim">${t.note}</p>`;
  if (i.type === 'wheel' || i.type === 'track' || i.type === 'frame') h += `<p class="dim">${bothWays(robots[current], ed.list) ? 'This robot also drives upside down.' : 'It cannot drive upside down. For that the wheels must be taller than the rest.'}</p>`;
  if (i.type === 'frame') { const css = (c) => `#${c.toString(16).padStart(6, '0')}`, now = liveryOf(robots[current]); h += `<p class="dim">Robot colours</p><div class="liveries" role="group" aria-label="Robot colours">${LIVERIES.map((l, n) => `<button data-livery="${n}" class="${l.main === now.main && l.trim === now.trim ? 'on' : ''}" title="${l.name}" aria-label="${l.name}" style="background:linear-gradient(135deg,${css(l.main)} 62%,${css(l.trim)} 62%)"></button>`).join('')}</div>`; }
  if (P) h += `<div class="power"><div><b>${(P.energy / 1000).toFixed(1)} kJ</b><span>hit energy</span></div><div><b>${P.time.toFixed(1)} s</b><span>to spin up</span></div><div><b>${P.tip.toFixed(0)} m/s</b><span>tip speed</span></div></div>`;
  if (!t.mass && i.type !== 'wheel' && i.type !== 'track') h += `<div class="mats">${Object.entries(MATERIALS).map(([k, M]) => `<button data-mat="${k}" class="${k === i.mat ? 'on' : ''}"><b>${M.name}</b><small>Weight<i><u style="width:${(M.density / 420) * 100}%"></u></i>Strength<i><u style="width:${Math.sqrt(M.tough / 1500) * 100}%"></u></i>Hardness<i><u style="width:${Math.sqrt(M.hard / 4.2) * 100}%"></u></i></small></button>`).join('')}</div>`;
  if (!isMover(i)) h += `<div class="paints" role="group" aria-label="Colour">${PAINTS.map((c, n) => `<button data-paint="${n}" class="${c === (i.paint ?? null) ? 'on' : ''}" aria-label="${c === null ? 'Plain' : `Colour ${n}`}" style="background:${c === null ? 'linear-gradient(135deg,#d9dce0 50%,#59606b 50%)' : `#${c.toString(16).padStart(6, '0')}`}"></button>`).join('')}</div>`;
  h += `<details${open ? ' open' : ''}><summary>Exact size and angle</summary>${Object.keys(t.params).filter((k) => !(i.floor && k === 'h')).map((k) => slider(`param="${k}"`, t.labels[k], i.p[k], t.params[k], show(t, k, i.p[k]))).join('')}${t.spin ? slider('spin', 'Turn', i.spin || 0, [0, -180, 180, 5], `${i.spin || 0}°`) + slider('tilt', 'Tilt', i.tilt || 0, [0, -90, 90, 5], `${i.tilt || 0}°`) : ''}</details>`;
  if (i.type === 'disc') h += `<div class="f"><span>Teeth</span>${seg('teeth', [0, 1, 2, 3, 4, 6].map((n) => [n, n]), i.p.teeth)}</div>`;
  if (t.floor) h += `<button data-do="floor" class="${i.floor ? 'on' : ''}" aria-pressed="${!!i.floor}">Reach down to the floor</button>`;
  if (I.group && moveOf(I.group.item) === 'motor' && parent && !isMover(parent)) h += `<div class="f"><span>Copies</span>${seg('copies', [1, 2, 3, 4].map((n) => [n, n]), i.copies || 1)}</div>`; else if (i.on && Math.abs(ed.list.find((q) => q.item.id === i.id).T0.t[0]) > 0.02 && !I.group) h += `<button data-do="mirror" class="${i.mirror ? 'on' : ''}" aria-pressed="${!!i.mirror}">On both sides</button>`;
  const acts = []; if (m) acts.push(['play', 'Try it']); if (i.type !== 'frame') acts.push(['save', 'Save'], ['copy', 'Copy'], ['remove', 'Remove']); if (acts.length) h += `<div class="acts">${acts.map(([k, n]) => `<button data-do="${k}">${n}</button>`).join('')}</div>`; $('detail').innerHTML = h;
}
let open = false; $('detail').addEventListener('toggle', (e) => { open = e.target.open; }, true);
$('detail').addEventListener('input', (e) => {
  const i = ed.selected, d = e.target.dataset, v = +e.target.value; if (!i || e.target.type !== 'range') return; if (!live) live = ed.snapshot(); const t = TYPES[i.type];
  if (d.param) setParam(i, d.param, v); else for (const k of ['speed', 'max', 'spin', 'tilt']) if (k in d) i[k] = v; e.target.previousElementSibling.textContent = d.param ? show(t, d.param, i.p[d.param]) : `${v}${'speed' in d ? '%' : '°'}`; ed.refresh(true);
});
$('detail').addEventListener('change', (e) => { if (live && e.target.type === 'range') { const at = [...e.target.attributes].find((q) => q.name.startsWith('data-')), held = document.activeElement === e.target; ed.push(live); live = false; ed.refresh(); if (held) $('detail').querySelector(`[${at.name}="${at.value}"]`)?.focus(); } });
$('detail').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset, i = ed.selected;
  if (d.livery) { const { main, trim, pattern } = LIVERIES[d.livery]; robots[current].livery = { main, trim, pattern }; ed.draw(); panels(); return; }
  if (d.mat) ed.tweak((q) => { q.mat = d.mat; }); else if (d.paint) ed.tweak((q) => { q.paint = PAINTS[d.paint]; }); else if (d.key) ed.tweak((q) => { q.key = d.key; }); else if (d.act) ed.tweak((q) => { if (d.act === 'swing') delete q.act; else q.act = d.act; }); else if (d.rev) ed.tweak((q) => { q.rev = d.rev === '1'; }); else if (d.teeth) ed.tweak((q) => { q.p.teeth = +d.teeth; }); else if (d.copies) ed.tweak((q) => { q.copies = +d.copies; });
  else if (d.do === 'floor') ed.tweak((q) => { q.floor = !q.floor; }); else if (d.do === 'mirror') ed.tweak((q) => { q.mirror = q.mirror ? null : true; }); else if (d.do === 'play') ed.play(); else if (d.do === 'remove') ed.remove();
  else if (d.do === 'copy') ed.pick({ list: ed.copyOf(), id: 'copy' }); else if (d.do === 'save') { const list = stamp(ed.copyOf()), n = TYPES[i.type].name; lib.push({ id: uid(), name: `${n} ${lib.filter((l) => l.name.startsWith(n)).length + 1}`, list }); palette(); panels(); toast('Saved. You will find it under My parts.'); }
});

// ---------- editor input ----------
let press = null, carry = null;
$('left').addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-kind]'); if (!b) return; e.preventDefault(); b.focus(); const k = b.dataset.kind, same = kindKey(ed.placing) === k; if (same) ed.cancel(); else { ed.pick(fromKind(k)); carry = { x: e.clientX, y: e.clientY }; if (b.hasPointerCapture?.(e.pointerId)) b.releasePointerCapture(e.pointerId); } });
$('left').addEventListener('click', (e) => { const f = e.target.closest('[data-forget]'); if (f) { lib = lib.filter((l) => l.id !== f.dataset.forget); palette(); save(); return; } const b = e.target.closest('[data-kind]'); if (b && e.detail === 0) ed.pick(fromKind(b.dataset.kind)); });
canvas.addEventListener('pointerdown', (e) => { if (mode === 'loading' || mode === 'match') return; wake(); document.activeElement?.blur?.(); canvas.setPointerCapture(e.pointerId); if (mode === 'maker') { mk.down(e); return; } press = { x: e.clientX, y: e.clientY }; if (mode === 'arena') return; ed.aim(e); if (e.button === 0 && !e.altKey) press.used = ed.down() ; press.empty = !press.used && !ed.hit(); });
addEventListener('pointermove', (e) => {
  if (mode === 'arena') { if (press) { arena.yaw -= (e.clientX - press.x) * 0.006; arena.pitch = Math.max(0.08, Math.min(1.35, arena.pitch + (e.clientY - press.y) * 0.005)); press = { x: e.clientX, y: e.clientY }; } return; }
  if (mode === 'maker') { mk.move(e); return; } if (mode !== 'editor') return; ed.aim(e); if (press && !press.used) { const dx = e.clientX - press.x, dy = e.clientY - press.y; if (Math.hypot(dx, dy) > 3) press.moved = true; orbit.yaw -= dx * 0.007; orbit.pitch = Math.max(-0.1, Math.min(1.5, orbit.pitch + dy * 0.006)); press.x = e.clientX; press.y = e.clientY; return; }
  if (e.target === canvas || carry || press) ed.move(); else ed.mouse = null; const tip = $('tip'); tip.hidden = !ed.info; if (ed.info) { tip.textContent = ed.info; tip.style.transform = `translate(${Math.min(innerWidth - 150, e.clientX + 16)}px,${e.clientY + 14}px)`; }
});
canvas.addEventListener('touchend', (e) => e.preventDefault(), { passive: false }); // or the tap also clicks the panel that just opened under the finger
addEventListener('pointercancel', (e) => { if (mode === 'maker') { mk.lost(); return; } if (mode === 'editor') { if (carry) ed.cancel(); else if (press?.used) ed.up(); $('tip').hidden = true; } press = carry = null; }); // the browser took over, for instance to scroll the parts
addEventListener('pointerup', (e) => {
  if (mode === 'maker') { mk.up(e); return; }
  if (mode === 'editor') { if (carry) { const far = Math.hypot(e.clientX - carry.x, e.clientY - carry.y) > 12; if (far && document.elementFromPoint(e.clientX, e.clientY) === canvas) { ed.aim(e); ed.hoverPlace(); if (!ed.place()) toast('Drop it on your robot.'); } } if (press?.used) ed.up(); else if (press?.empty && !press.moved && !ed.placing) ed.select(null); $('tip').hidden = true; } press = carry = null;
});
canvas.addEventListener('wheel', (e) => { if (mode === 'maker') { e.preventDefault(); mk.wheel(e); return; } if (mode !== 'editor') return; e.preventDefault(); orbit.dist = Math.max(1.6, Math.min(8, orbit.dist * Math.exp(e.deltaY * 0.0012))); }, { passive: false }); canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- buttons ----------
const go = (n) => { current = n; ed.set(robots[current]); };
$('pick').onchange = (e) => go(+e.target.value); $('name').oninput = (e) => { robots[current].name = e.target.value || 'Robot'; save(); }; $('name').onchange = () => panels();
$('new').onclick = () => { $('start').hidden = false; $('start').querySelector('button').focus(); }; $('start').onclick = (e) => { const b = e.target.closest('button'); if (e.target === $('start') || b?.dataset.close) { $('start').hidden = true; return; } if (!b) return; $('start').hidden = true; robots.push(frameRobot(b.dataset.frame, `Robot ${robots.length + 1}`)); go(robots.length - 1); ed.select(robots[current].items[0].id); toast('It already drives. Reshape it, then add a weapon.'); };
$('copy').onclick = () => { const r = restore(JSON.parse(JSON.stringify(robots[current]))); r.id = uid(); r.name = `${r.name} copy`.slice(0, 24); robots.push(r); go(robots.length - 1); };
// sharing: robots as a text code, because the page cannot save files
let what = 'one'; const shut = () => { $('swap').hidden = true; $('share').focus(); };
async function code() { for (const b of $('swap').querySelectorAll('[data-what]')) { b.classList.toggle('on', b.dataset.what === what); b.setAttribute('aria-pressed', b.dataset.what === what); } $('code').value = await pack(what === 'one' ? [robots[current]] : robots); }
$('share').onclick = () => { what = 'one'; $('paste').value = $('pastemsg').textContent = ''; $('swap').hidden = false; code(); $('copycode').focus(); };
$('swap').onclick = (e) => { const b = e.target.closest('button'); if (e.target === $('swap') || b?.dataset.close) shut(); else if (b?.dataset.what) { what = b.dataset.what; code(); } }; $('code').onfocus = () => $('code').select();
$('copycode').onclick = async () => { try { await navigator.clipboard.writeText($('code').value); toast('Code copied'); } catch { $('code').focus(); $('code').select(); toast('Press Ctrl or Cmd and C to copy the code'); } };
$('addcode').onclick = async () => {
  if (!$('paste').value.trim()) { $('pastemsg').textContent = 'Paste a robot code first.'; return; }
  try { const list = await unpack($('paste').value); for (const r of list) { const base = r.name.replace(/ \d+$/, ''); for (let n = 2; robots.some((q) => q.name === r.name); n++) r.name = `${base.slice(0, 21)} ${n}`; robots.push(r); } shut(); go(robots.length - list.length); toast(list.length > 1 ? `${list.length} robots added` : `${list[0].name} added. You can also pick it as a target.`); }
  catch { $('pastemsg').textContent = 'That is not a complete robot code. Copy all of it, from ROBOT to the end.'; }
};
let gone = null; $('del').onclick = () => { gone = [current, robots.splice(current, 1)[0]]; if (!robots.length) robots.push(frameRobot('low')); go(Math.min(current, robots.length - 1)); $('back2').hidden = false; clearTimeout(gone.t); setTimeout(() => { $('back2').hidden = true; }, 8000); }; $('back2').onclick = () => { robots.splice(gone[0], 0, gone[1]); go(gone[0]); $('back2').hidden = true; };
$('done').onclick = () => ed.select(null);
// what does not fit in the top bar of a small screen; it works the buttons that are hidden there
const EXTRA = { editor: { title: 'This robot', name: 'name', share: 'share', copy: 'copy', redo: 'redo', del: 'del' }, maker: { title: 'This arena', name: 'mName', share: 'mShare', copy: 'mCopy', redo: 'mRedo', del: 'mDel' } };
const extra = $('extra'), closeExtra = () => { extra.hidden = true; $(mode === 'maker' ? 'mMore' : 'more').focus(); };
$('more').onclick = $('mMore').onclick = () => { const x = EXTRA[mode]; extra.querySelector('h1').textContent = x.title; $('rename').value = $(x.name).value; for (const b of extra.querySelectorAll('[data-via]')) b.disabled = $(x[b.dataset.via]).disabled; extra.hidden = false; extra.querySelector('.primary').focus(); };
$('rename').onchange = () => { const to = $(EXTRA[mode].name); if (to.value === $('rename').value) return; to.value = $('rename').value; to.dispatchEvent(new Event('input')); to.dispatchEvent(new Event('change')); $('rename').value = to.value; };
extra.onclick = (e) => { const b = e.target.closest('button'); if (e.target === extra || b?.dataset.close) closeExtra(); else if (b?.dataset.via) { closeExtra(); $(EXTRA[mode][b.dataset.via]).click(); } };
$('undo').onclick = () => ed.undo(); $('redo').onclick = () => ed.redo(); $('sym').onclick = () => { ed.symmetry = !ed.symmetry; ed.cache = null; panels(); };
$('views').onclick = (e) => { const v = { angle: [0.7, 0.42], front: [0, 0.12], side: [Math.PI / 2, 0.12], top: [0, 1.5] }[e.target.dataset.view]; if (v) [orbit.yaw, orbit.pitch] = v; };

// ---------- arena ----------
function toArena(own = robots[current]) {
  arena.own = own;  const c = inspect(own); saveNow(); ed.cancel(); mode = document.body.dataset.mode = 'arena'; camera.clearViewOffset(); arena.keys.clear(); foes(); grounds(); arena.start(dress(toDef(own, 0xe7b416, c.movers), own), foeDef()); keysHelp(); sliders(); for (const n of c.notes.slice(0, 1)) toast(n); document.activeElement?.blur?.();
}
const foeRobot = () => robots.find((q) => q.id === target) || stock(target);
const foeDef = () => { const r = foeRobot(); return r ? dress(toDef(r, 0x39b8ff, inspect(r).movers), r) : dummy(); };
const foes = () => { $('foe').textContent = `vs ${foeRobot()?.name || 'Crash dummy'}`; };
const setFights = (v) => { arena.fights = v; $('mode').textContent = v ? 'Target fights back' : 'Target stands still'; $('mode').classList.toggle('on', v); };
const grounds = () => { arena.ground = shelf.find(shelf.ground); $('ground').innerHTML = `<option value="plain"${arena.ground ? '' : ' selected'}>Plain arena</option>${choices(shelf.ground)}<option value="edit">Arena editor…</option>`; };
$('ground').onchange = (e) => { const v = e.target.value; e.target.blur(); if (v === 'edit') { toMaker(); return; } shelf.ground = v; saveShelf(); grounds(); arena.again(); };
let from = null; // the robot that was driving when the arena editor opened
function toMaker() { from = mode === 'arena' ? arena.own : null; saveNow(); ed.cancel(); arena.stop(); mode = document.body.dataset.mode = 'maker'; $('toast').hidden = $('tip').hidden = true; mk.enter(); document.activeElement?.blur?.(); }
$('arenas').onclick = toMaker;
// ---------- match ----------
const fighter = (r, glow) => dress(toDef(r, glow, inspect(r).movers), r); let mine = null; // the slider settings while a match uses the standard ones
const toScreens = () => { arena.stop(); arena.keys.clear(); mode = document.body.dataset.mode = 'match'; $('toast').hidden = $('tip').hidden = true; };
$('versus').onclick = () => { saveNow(); ed.cancel(); $('start').hidden = $('swap').hidden = true; toScreens(); bout.setup(); }; $('leave').onclick = () => { $('leave').blur(); bout.ask(); };

function toEditor() { arena.stop(); mode = document.body.dataset.mode = 'editor'; $('toast').hidden = true; ed.refresh(); }
const isLift = (d) => d.type === 'slide' || (d.type === 'hinge' && d.act === 'swing'); // F holds these up
function keysHelp() { const M = arena.me.movers, use = new Map(); for (const d of M) { if (!use.has(d.bind)) use.set(d.bind, new Set()); use.get(d.bind).add(d.type === 'motor' ? 'Spin on or off' : d.type === 'slide' ? 'Punch' : d.act === 'crush' || d.act === 'grab' ? `Hold to ${d.act}` : ACTS[d.act].name); } const list = [['W A S D', 'Drive'], ...[...use].map(([k, s]) => [KEYS[k], [...s].join(' + ')])]; const lifts = M.some(isLift); $('pads').querySelector('[data-hold=KeyF]').style.visibility = lifts ? '' : 'hidden'; if (lifts) list.push(['F', M.some((d) => d.type === 'slide') ? 'Hold to push' : 'Hold to lift']); list.push(['X', 'Roll back over'], ...(arena.bout ? [] : [['T', 'Slow motion'], ['R', 'Restart']])); $('keys').innerHTML = list.map(([k, n]) => `<span><kbd>${k}</kbd>${n}</span>`).join(''); }
const TUNERS = [['Weapon power', 'power', 0.4, 2, 0.1], ['Damage', 'damage', 0, 3, 0.1], ['Dummy weight', 'dummy', 0.5, 3, 0.25], ['Gravity', 'gravity', 0.4, 2.5, 0.1]], tuned = { power: 1, damage: 1, dummy: 1, gravity: 1.6 };
function sliders() { $('sliders').innerHTML = TUNERS.map(([n, k, a, b, s]) => slider(`tune="${k}"`, n, arena.tune[k], [0, a, b, s], `${arena.tune[k].toFixed(1)}×`)).join('') + slider('lag', 'Online delay', arena.lag, [0, 0, 150, 10], `${arena.lag} ms`); } // lag: what your own controls would lag behind in an online fight
$('sliders').addEventListener('input', (e) => { if ('lag' in e.target.dataset) { arena.lag = +e.target.value; e.target.previousElementSibling.textContent = `${arena.lag} ms`; return; } const k = e.target.dataset.tune; arena.tune[k] = +e.target.value; e.target.previousElementSibling.textContent = `${(+e.target.value).toFixed(1)}×`; }); $('sliders').addEventListener('change', (e) => { if (e.target.dataset.tune === 'dummy') arena.again(); e.target.blur(); }); $('reset').onclick = () => { Object.assign(arena.tune, tuned); arena.lag = 0; sliders(); arena.again(); };
$('test').onclick = () => toArena(); $('home').onclick = toEditor; $('again').onclick = () => { arena.again(); $('again').blur(); }; $('foe').onclick = () => bots.show('foe'); $('robots').onclick = () => bots.show('drive', robots[current].id); $('swaprobot').onclick = () => bots.show('drive');
$('mode').onclick = () => { setFights(!arena.fights); $('mode').blur(); };
const setSlow = (v) => { arena.slow = v; $('slow').textContent = v < 1 ? 'Slow motion' : 'Normal speed'; $('slow').classList.toggle('on', v < 1); }; $('slow').onclick = () => { setSlow(arena.slow < 1 ? 1 : 0.2); $('slow').blur(); }; $('mute').onclick = () => { muted = !muted; $('mute').textContent = muted ? 'Sound off' : 'Sound on'; $('mute').blur(); };
const fires = (M) => (M.some((d) => d.act === 'grab') ? M.filter((d) => !isLift(d)) : M); // the fork of a grabber has its own button, or it would throw what the claw should catch
for (const el of document.querySelectorAll('[data-hold]')) { const ks = () => (el.dataset.hold === 'fire' ? fires(arena.me.movers).map((d) => d.bind) : [el.dataset.hold]); el.onpointerdown = (e) => { wake(); e.preventDefault(); el.setPointerCapture(e.pointerId); for (const k of ks()) arena.keys.add(k); }; el.onpointerup = el.onpointercancel = () => { for (const k of ks()) arena.keys.delete(k); }; }
let hudT = 0; function hud(dt) {
  if ((hudT -= dt) > 0) return; hudT = 0.12; const { me, foe, best } = arena, pct = (R) => Math.ceil(R.health * 100), side = (R, n) => { $(`${n}Name`).textContent = R.def.name; $(`${n}Pct`).textContent = R.dead ? 'Out' : `Core ${pct(R)}%`; $(`${n}Bar`).style.width = `${pct(R)}%`; }; side(me, 'me'); side(foe, 'foe');
  if (arena.bout) { const t = Math.ceil(bout.clock), [a, b] = bout.score; $('clock').innerHTML = `<small>${a} : ${b}</small>${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; if (arena.hold > 0) { $('count').hidden = false; $('countN').textContent = Math.ceil(arena.hold); $('countT').textContent = 'Get ready'; return; } }
  const down = [me, foe].find((R) => R.count > 0 && !R.dead), left = down && Math.max(1, Math.ceil(COUNT - down.count)); $('count').hidden = !down; if (down) { $('countN').textContent = left; $('countT').textContent = down === me ? `You can't move.${me.wheels.some((w) => w.joint) ? ` Hold ${TOUCH ? 'Roll' : 'X'} and swing your weapon to get up` : ''}` : `${foe.def.name} can't move`; }
  const mo = me.movers.filter((d) => d.type === 'motor' && d.joint); $('stats').innerHTML = `${me.movers.filter((d) => d.act === 'flip' && d.joint).map((d) => `<dt>Flipper</dt><dd>${d.gas < 1 ? `${Math.round(d.gas * 100)}%` : 'Ready'}</dd>`).join('')}${mo.length ? `<dt>Spinner</dt><dd>${mo.map((d) => Math.round(arena.sim.rate(d) * 9.55)).join(', ')} rpm</dd>` : ''}<dt>Flips</dt><dd>${best.flips}</dd><dt>Highest throw</dt><dd>${best.air.toFixed(1)} m</dd><dt>Hardest hit</dt><dd>${(best.hit / 1000).toFixed(1)} kJ</dd>`;
  if (hum) { const f = Math.max(0, ...mo.map((d) => arena.sim.rate(d))); hum.g.gain.setTargetAtTime(muted ? 0 : Math.min(0.05, f / 1100), ac.currentTime, 0.08); hum.o.frequency.setTargetAtTime(35 + f * 2.4, ac.currentTime, 0.08); }
}

// ---------- keys ----------
addEventListener('keydown', (e) => {
  wake(); const typing = e.target.matches?.('input[type=text],select,textarea'); if (typing) { if (e.key === 'Enter' || e.key === 'Escape') e.target.blur(); return; }
  if (!extra.hidden) { if (e.code === 'Escape') closeExtra(); return; }
  if (bots?.open) { if (e.code === 'Escape') bots.shut(); return; } if (bout?.open) { if (e.code === 'Escape') bout.escape(); return; }
  if (mode === 'arena') { if (e.metaKey || e.ctrlKey) return; if (e.code === 'Space' || e.code.startsWith('Arrow')) { e.preventDefault(); document.activeElement?.blur?.(); } if (arena.bout) { if (e.code === 'Escape') { bout.ask(); return; } } else if (!e.repeat) { if (e.code === 'KeyR') arena.again(); if (e.code === 'KeyT') setSlow(arena.slow < 1 ? 1 : 0.2); if (e.code === 'Escape') { toEditor(); return; } } arena.keys.add(e.code); return; }
  if (mode === 'maker') { mk.key(e); return; }
  if (mode !== 'editor') return; const mod = e.metaKey || e.ctrlKey; if (mod && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) ed.redo(); else ed.undo(); return; } if (mod && e.code === 'KeyY') { e.preventDefault(); ed.redo(); return; } if (mod) return;
  if (!$('swap').hidden) { if (e.code === 'Escape') shut(); return; }
  if (e.code === 'Escape') { if (!$('start').hidden) $('start').hidden = true; else ed.cancel(); } if (!$('start').hidden) return;
  if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); ed.remove(); } if (e.code === 'KeyR') { if (ed.placing) { ed.turn = (ed.turn + 45) % 360; if (ed.mouse) ed.hoverPlace(); } else if (ed.selected && TYPES[ed.selected.type].spin) ed.tweak((i) => { i.spin = (((i.spin || 0) + 45 + 180) % 360) - 180; }); } if (e.code === 'KeyM') $('sym').click();
});
addEventListener('keyup', (e) => arena?.keys.delete(e.code)); addEventListener('blur', () => arena?.keys.clear());

// ---------- start ----------
function draw(dt) { if (mode === 'editor') { lookShop(); camera.updateMatrixWorld(); ed.tick(dt); canvas.style.cursor = ed.placing ? 'copy' : ed.drag ? 'grabbing' : ed.hot ? 'grab' : ''; renderer.render(shop, camera); hum?.g.gain.setTargetAtTime(0, ac.currentTime, 0.05); } else if (mode === 'arena') { arena.update(dt); for (const e of arena.events.splice(0)) sound(e); hud(dt); renderer.render(ring, camera); } else if (mode === 'match') { spin += dt * 0.06; camera.clearViewOffset(); camera.position.set(Math.sin(spin) * 7.5, 4.2, Math.cos(spin) * 7.5); camera.lookAt(0, 0.4, 0); hum?.g.gain.setTargetAtTime(0, ac.currentTime, 0.05); renderer.render(ring, camera); } else if (mode === 'maker') { for (const e of mk.draw(dt)) sound(e); renderer.render(ring, camera); } }
let spin = 0, last = 0; const frame = (t) => { const dt = Math.min(0.1, (t - last) / 1000 || 0); last = t; draw(dt); requestAnimationFrame(frame); };
RAPIER.init().then(() => {
  load(); bag = collection(saved, () => (seen ? robots : [])); loadShelf(); arena = new Arena(RAPIER, ring, camera, toast, TOUCH); if (innerWidth < 800) $('tune').open = false; mode = document.body.dataset.mode = 'editor'; ed = new Editor(shop, camera, panels); ed.set(robots[current]); palette();
  $('frames').innerHTML = Object.entries(FRAMES).map(([k, f]) => `<button data-frame="${k}"><img src="${picture(frameRobot(k).items, `f:${k}`)}" alt=""><b>${f.name}</b><span>${f.note}</span></button>`).join(''); if (!seen) toast(tapped('Click a part, then pull its orange arrows.')); requestAnimationFrame(frame);
  bots = picker({ picture, dummyPicture, mine: () => robots, bag, on: {
    drive: (r) => { toArena(r); },
    copy: (r) => { if (mode === 'arena') toEditor(); r.id = uid(); robots.push(r); go(robots.length - 1); toast(`${r.name} is now yours to change`); },
    open: (r) => { if (mode === 'arena') toEditor(); go(robots.indexOf(r)); },
    team: (list) => bout.team(list),
    foe: (id) => { target = id; save(); setFights(id !== 'dummy'); foes(); arena.start(arena.defs[0], foeDef()); },
  } });
  mk = maker({ RAPIER, scene: ring, camera, canvas, view: arena.traps, picture: (k) => shoot(trapPicture(k), `t:${k}`), toast, on: { leave: () => { mk.leave(); toEditor(); }, test: () => { const own = from || robots[current]; mk.leave(); toArena(own); } } });
  bout = matchView({ picture, mine: () => robots, arena, bag, toast, pickTeam: (ids, open) => bots.show('team', ids, open), on: {
    enter: () => { mine = { ...arena.tune }; Object.assign(arena.tune, TUNE); setSlow(1); },
    fight: (me, foe, rules, ground) => { mode = document.body.dataset.mode = 'arena'; arena.ground = ground; arena.keys.clear(); camera.clearViewOffset(); arena.start(fighter(me, 0xe7b416), fighter(foe, 0x39b8ff), rules); hudT = 0; keysHelp(); document.activeElement?.blur?.(); },
    screen: toScreens, leave: toEditor,
    finish: (result) => { Object.assign(arena.tune, mine); return bag.finish(result); }, piece: palette, // result: what summary() in match.js says
  } });
  window.vrw = { bag, bout, mk, toMaker, bots, ed, arena, orbit, draw, camera, renderer, robots: () => robots, toArena, toEditor };
}).catch((e) => { $('loading').textContent = `This browser could not start the game: ${e.message}`; });
