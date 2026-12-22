// The arena editor: put traps on the floor, move them, set them up and save the arena. What it shows is a real arena without robots.
import * as THREE from 'three';
import { Sim } from './sim.js';
import { STEP, HALF } from './space.js';
import { TRAPS, WHENS, READY, MOST, makeTrap, snap, spanOf, blocked, cleanArena, newArena, notes } from './traps.js';
import { packArena, unpackArena } from './share.js';

const $ = (id) => document.getElementById(id), esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`), STORE = 'vrw-arenas', copyOf = (a) => JSON.parse(JSON.stringify(a));
const GO = 0x6fe08a, STOP = 0xff5b45, PICKED = 0xffd34d;

// ---------- the player's own arenas ----------
export const shelf = { own: [], ground: 'plain', find: (id) => shelf.own.find((a) => a.id === id) || READY.find((a) => a.id === id) || null };
export function loadShelf() { try { const o = JSON.parse(localStorage.getItem(STORE)); shelf.own = (Array.isArray(o?.own) ? o.own : []).map(cleanArena).filter(Boolean); shelf.ground = typeof o?.ground === 'string' ? o.ground : 'plain'; } catch { /* storage may be blocked */ } if (!shelf.find(shelf.ground)) shelf.ground = 'plain'; }
export const saveShelf = () => { try { localStorage.setItem(STORE, JSON.stringify({ own: shelf.own, ground: shelf.ground })); } catch { /* storage may be blocked */ } };
const group = (name, list, on) => (list.length ? `<optgroup label="${name}">${list.map((a) => `<option value="${a.id}"${a.id === on ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</optgroup>` : '');
export const choices = (on) => group('Ready-made', READY, on) + group('My arenas', shelf.own, on);

// on: { test(), leave() }. picture(type) => image url
export function maker({ RAPIER, scene, camera, canvas, view, picture, toast, on }) {
  const touch = matchMedia('(pointer:coarse)').matches; let arena = null, sim = null, picked = -1, placing = null, ghost = null, press = null, carry = null, undo = [], redo = [], zoom = 1, back = null, live = null, fog = null, todo = 0; const pan = { x: 0, z: 0 }, ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), at = new THREE.Vector3();
  const frame = (opacity) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false })), l = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ depthTest: false, toneMapped: false })); m.add(l); m.renderOrder = 5; l.renderOrder = 6; m.visible = false; scene.add(m); return m; }, mark = frame(0.16), shade = frame(0.4);
  const arrow = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([[0, 0.45], [0.28, 0], [-0.28, 0]].map(([x, y]) => new THREE.Vector2(x, y)))).rotateX(-Math.PI / 2).rotateY(Math.PI), new THREE.MeshBasicMaterial({ color: PICKED, depthTest: false, side: THREE.DoubleSide, toneMapped: false })); arrow.renderOrder = 6; arrow.visible = false; scene.add(arrow);
  const show = (m, t, color) => { m.visible = !!t; if (!t) return; const [w, l] = spanOf(t); m.position.set(t.x, 0.03, t.z); m.scale.set(w, 1, l); m.material.color.setHex(color); m.children[0].material.color.setHex(color); };
  const mine = () => shelf.own.includes(arena), sel = () => arena.traps[picked];

  // ---------- changing the arena ----------
  function build() { sim?.destroy(); sim = new Sim(RAPIER, {}, 1, arena, true); view.set(sim.traps, true); back = null; }
  function own() { if (mine()) return; arena = cleanArena({ ...copyOf(arena), id: null, name: `My ${arena.name.replace(/^The /, '')}`.slice(0, 24) }); shelf.own.push(arena); shelf.ground = arena.id; toast(`This is now your own copy: ${arena.name}`); } // a ready-made arena is never changed itself
  function change(f) { const was = copyOf(arena.traps), before = JSON.stringify(was); own(); f(); if (JSON.stringify(arena.traps) === before) { panels(); return; } undo.push(was); if (undo.length > 60) undo.shift(); redo = []; done(); }
  function done() { if (picked >= arena.traps.length) picked = -1; build(); panels(); saveShelf(); }
  const jump = (from, to) => { if (!from.length) return; to.push(copyOf(arena.traps)); arena.traps = from.pop(); picked = -1; done(); };
  function open(a) { arena = a; shelf.ground = a.id; picked = -1; undo = []; redo = []; cancel(); done(); }
  function cancel() { placing = ghost = null; panels(); }
  function put(t) { const why = blocked(t, arena.traps); if (why) { toast(why); return false; } if (arena.traps.length >= MOST) { toast(`An arena can hold ${MOST} traps`); cancel(); return false; } change(() => { arena.traps.push({ ...t }); picked = arena.traps.length - 1; }); return true; }
  const alter = (f) => { const t = sel(); if (!t) return; const n = copyOf(t); f(n); snap(n); if (JSON.stringify(n) === JSON.stringify(t)) { panels(); return; } const why = blocked(n, arena.traps.filter((o) => o !== t)); if (why) { toast(why); return; } change(() => { arena.traps[picked] = n; }); };
  const remove = () => { if (sel()) change(() => { arena.traps.splice(picked, 1); picked = -1; }); };
  function attempt() { const t = sim.traps.list[picked]; if (!t) return; if (t.type === 'pit' && t.when === 'open') { toast('This pit is open from the start'); return; } if (t.type === 'button') { sim.traps.fire(t); back = 3; return; } if (sim.traps.fire(t) && t.type === 'pit') back = 2.6; }

  // ---------- panels ----------
  const seg = (attr, list, now) => `<div class="seg">${list.map(([v, n]) => `<button data-${attr}="${v}" class="${String(v) === String(now) ? 'on' : ''}" aria-pressed="${String(v) === String(now)}">${n}</button>`).join('')}</div>`, range = (k, name, v, a, b, s, text) => `<label class="sl">${name}<output>${text}</output><input type="range" data-k="${k}" min="${a}" max="${b}" step="${s}" value="${v}"></label>`;
  const word = (k, t, v) => (k === 'every' ? (t.type === 'pit' ? `after ${v} s` : `every ${v} s`) : `${Math.round(v * 100)}%`), short = { open: 'Open', touch: 'Touch', time: 'Timer', button: 'Button' };
  function panels() {
    if (!arena || live) return; $('mPick').innerHTML = choices(arena.id); if (document.activeElement !== $('mName')) $('mName').value = arena.name; $('mUndo').disabled = !undo.length; $('mRedo').disabled = !redo.length; $('mDel').disabled = !mine(); $('mCount').textContent = `${arena.traps.length} of ${MOST} traps`;
    for (const b of $('mLeft').querySelectorAll('[data-kind]')) b.classList.toggle('on', b.dataset.kind === placing);
    const t = sel(); $('mHint').textContent = placing ? `Tap the floor to place it.${touch ? '' : `${turns(placing) ? ' R turns it.' : ''} Esc cancels.`}` : t ? 'Drag it to move it.' : arena.traps.length ? 'Tap a trap to change it, or pick a new one from the list.' : 'Pick a trap from the list, then tap the floor.';
    let h = notes(arena).map((n) => `<p class="note">${esc(n)}</p>`).join('');
    if (t) {
      const T = TRAPS[t.type]; h += `<h2>${T.name}</h2><p class="dim">${T.note}</p>`;
      if (T.whens.length) h += `<p class="dim">Goes off</p>${seg('when', T.whens.map((w) => [w, short[w]]), t.when)}`; if (t.when === 'time') h += range('every', t.type === 'pit' ? 'Opens' : 'Repeats', t.every, T.every[1], T.every[2], 1, word('every', t, t.every));
      if (T.sizes) h += `<p class="dim">Size in metres</p>${seg('size', T.sizes.map((s) => [s, s]), t.size)}`; if (T.power) h += range('power', 'Strength', t.power, 0.7, 1.3, 0.1, word('power', t, t.power));
      h += `<div class="acts"><button data-do="try">Try it</button>${turns(t.type) ? '<button data-do="turn">Turn</button>' : ''}<button data-do="copy">Copy</button><button data-do="remove">Remove</button></div>`;
    }
    $('mRight').innerHTML = h; $('mRight').hidden = !h;
  }
  const turns = (type) => type === 'flipper' || type === 'saw';
  $('mLeft').innerHTML = `<h2>Traps</h2><div class="grid two">${Object.entries(TRAPS).map(([k, T]) => `<div class="tile"><button data-kind="${k}" title="${T.note}"><img src="${picture(k)}" alt="" draggable="false">${T.name}</button></div>`).join('')}</div><p class="dim">Traps can go off when touched, on a timer, or when somebody drives over a button. Lamps flash just before.</p>`;
  $('mRight').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset; if (d.when) alter((t) => { t.when = d.when; }); else if (d.size) alter((t) => { t.size = +d.size; });
    else if (d.do === 'turn') alter((t) => { t.turn = (t.turn + 1) % 4; }); else if (d.do === 'remove') remove(); else if (d.do === 'try') attempt(); else if (d.do === 'copy') { ghost = { ...copyOf(sel()) }; placing = ghost.type; picked = -1; panels(); }
  });
  $('mRight').addEventListener('input', (e) => { const t = sel(), k = e.target.dataset.k; if (!t || !k) return; live ||= copyOf(arena.traps); t[k] = +e.target.value; e.target.previousElementSibling.textContent = word(k, t, t[k]); });
  $('mRight').addEventListener('change', (e) => { if (!live || !e.target.dataset.k) return; const k = e.target.dataset.k, v = +e.target.value; arena.traps = live; live = null; alter((t) => { t[k] = v; }); $('mRight').querySelector(`[data-k="${k}"]`)?.focus(); });
  $('mPick').onchange = (e) => { const a = shelf.find(e.target.value); e.target.blur(); if (a) open(a); };
  $('mName').oninput = (e) => { const v = e.target.value; own(); arena.name = v.trim().slice(0, 24) || 'Arena'; $('mPick').innerHTML = choices(arena.id); saveShelf(); }; $('mName').onchange = () => { $('mName').value = arena.name; panels(); };
  const add = (a) => { const base = a.name; for (let n = 2; shelf.own.some((q) => q.name === a.name); n++) a.name = `${base.slice(0, 20)} ${n}`; shelf.own.push(a); open(a); };
  $('mNew').onclick = () => { add(newArena('My arena')); toast('An empty arena. Pick a trap to start.'); }; $('mCopy').onclick = () => add(newArena(arena.name, copyOf(arena.traps)));
  $('mDel').onclick = () => { if (!mine()) return; const gone = arena, n = shelf.own.indexOf(arena); shelf.own.splice(n, 1); open(shelf.own[Math.max(0, n - 1)] || READY[0]); $('mBring').hidden = false; clearTimeout(bring); bring = setTimeout(() => { $('mBring').hidden = true; }, 8000); $('mBring').onclick = () => { $('mBring').hidden = true; shelf.own.splice(n, 0, gone); open(gone); }; }; let bring;
  $('mUndo').onclick = () => jump(undo, redo); $('mRedo').onclick = () => jump(redo, undo); $('mBack').onclick = () => on.leave(); $('mTest').onclick = () => on.test();
  $('mBottom').onclick = (e) => { if (e.target.dataset.zoom) zoomBy(+e.target.dataset.zoom); }; const zoomBy = (k) => { zoom = Math.max(0.35, Math.min(1.3, zoom * k)); };
  // sharing
  const shut = () => { $('mSwap').hidden = true; $('mShare').focus(); };
  $('mShare').onclick = async () => { $('mPaste').value = $('mMsg').textContent = ''; $('mSwap').hidden = false; $('mCopycode').focus(); $('mCode').value = await packArena(arena); }; $('mCode').onfocus = () => $('mCode').select(); $('mSwap').onclick = (e) => { if (e.target === $('mSwap') || e.target.closest('button')?.dataset.close) shut(); };
  $('mCopycode').onclick = async () => { try { await navigator.clipboard.writeText($('mCode').value); toast('Code copied'); } catch { $('mCode').focus(); $('mCode').select(); toast('Press Ctrl or Cmd and C to copy the code'); } };
  $('mAdd').onclick = async () => { if (!$('mPaste').value.trim()) { $('mMsg').textContent = 'Paste an arena code first.'; return; } try { const a = await unpackArena($('mPaste').value); shut(); add(a); toast(`${a.name} added`); } catch { $('mMsg').textContent = 'That is not a complete arena code. Copy all of it, from ARENA to the end.'; } };

  // ---------- pointing at the floor ----------
  function aim(e) { const r = canvas.getBoundingClientRect(); camera.updateMatrixWorld(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera); return ray.ray.intersectPlane(floor, at) ? { x: at.x, z: at.z } : null; }
  const under = (p) => p && arena.traps.findIndex((t) => { const [w, l] = spanOf(t); return Math.abs(p.x - t.x) <= w / 2 && Math.abs(p.z - t.z) <= l / 2; });
  const hover = (p) => { if (!p || Math.abs(p.x) > HALF + 0.5 || Math.abs(p.z) > HALF + 0.5) return false; ghost = ghost?.type === placing ? ghost : makeTrap(placing); Object.assign(ghost, p); snap(ghost); ghost.shown = true; return true; }, clean = (t) => { const n = { ...t }; delete n.shown; return n; };
  const choose = (k) => { placing = placing === k ? null : k; ghost = null; picked = -1; panels(); };
  $('mLeft').addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-kind]'); if (!b) return; e.preventDefault(); b.focus(); choose(b.dataset.kind); if (placing) carry = { x: e.clientX, y: e.clientY }; if (b.hasPointerCapture?.(e.pointerId)) b.releasePointerCapture(e.pointerId); }); $('mLeft').addEventListener('click', (e) => { const b = e.target.closest('[data-kind]'); if (b && e.detail === 0) choose(b.dataset.kind); });
  function down(e) {
    const p = aim(e); press = { x: e.clientX, y: e.clientY, moved: false }; if (placing) { hover(p); press.place = true; return; }
    const n = under(p); if (n >= 0) { picked = n; const t = sel(); press.drag = { t: copyOf(t), dx: t.x - p.x, dz: t.z - p.z }; panels(); }
  }
  function move(e) {
    if (placing) { if (e.target === canvas || carry || press) { if (!hover(aim(e)) && ghost) ghost.shown = false; } return; } if (!press) return;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 5) press.moved = true; if (!press.moved) return; const p = aim(e);
    if (press.drag) { if (p) { const t = press.drag.t; t.x = p.x + press.drag.dx; t.z = p.z + press.drag.dz; snap(t); press.drag.on = true; } return; }
    const k = (camera.position.y * 0.9) / innerHeight; pan.x -= (e.clientX - (press.lx ?? press.x)) * k; pan.z -= (e.clientY - (press.ly ?? press.y)) * k; const m = HALF * 0.9; pan.x = Math.max(-m, Math.min(m, pan.x)); pan.z = Math.max(-m, Math.min(m, pan.z)); press.lx = e.clientX; press.ly = e.clientY;
  }
  function up(e) {
    const p = press, c = carry; press = carry = null;
    if (c) { if (Math.hypot(e.clientX - c.x, e.clientY - c.y) > 12 && document.elementFromPoint(e.clientX, e.clientY) === canvas && hover(aim(e)) && put(clean(ghost))) cancel(); return; }
    if (p?.place) { if (ghost?.shown && put(clean(ghost))) cancel(); return; } if (!p) return;
    if (p.drag?.on) { const t = p.drag.t; alter((n) => { n.x = t.x; n.z = t.z; }); } else if (!p.drag && !p.moved && picked >= 0) { picked = -1; panels(); }
  }
  function key(e) {
    const mod = e.metaKey || e.ctrlKey; if (!$('mSwap').hidden) { if (e.code === 'Escape') shut(); return; } if (mod && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) jump(redo, undo); else jump(undo, redo); return; } if (mod && e.code === 'KeyY') { e.preventDefault(); jump(redo, undo); return; } if (mod) return;
    if (e.code === 'Escape') { if (placing) cancel(); else if (picked >= 0) { picked = -1; panels(); } } if (e.code === 'KeyR') { if (ghost && turns(placing)) { ghost.turn = (ghost.turn + 1) % 4; snap(ghost); } else if (sel() && turns(sel().type)) alter((t) => { t.turn = (t.turn + 1) % 4; }); } if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); remove(); }
    const step = { ArrowLeft: [-0.5, 0], ArrowRight: [0.5, 0], ArrowUp: [0, -0.5], ArrowDown: [0, 0.5] }[e.code]; if (step && sel() && !e.target.closest?.('input,select')) { e.preventDefault(); alter((t) => { t.x += step[0]; t.z += step[1]; }); }
  }
  return {
    down, move, up, key, lost() { if (carry) cancel(); press = carry = null; }, wheel: (e) => zoomBy(Math.exp(e.deltaY * 0.0012)), get arena() { return arena; }, get sim() { return sim; },
    enter() { fog = scene.fog; scene.fog = null; zoom = 1; pan.x = pan.z = 0; open(shelf.find(shelf.ground) || shelf.own[0] || READY[0]); },
    leave() { cancel(); mark.visible = shade.visible = arrow.visible = false; if (fog) scene.fog = fog; sim?.destroy(); sim = null; view.set(null); saveShelf(); },
    draw(dt) {
      if (back !== null && (back -= dt) < 0) build(); for (todo += Math.min(dt, 0.05); todo >= STEP; todo -= STEP) sim.step(); const fx = sim.takeFx(); view.update(dt);
      const g = placing ? (ghost?.shown ? ghost : null) : press?.drag?.on ? press.drag.t : null; show(shade, g, g && blocked(g, arena.traps.filter((o, i) => placing || i !== picked)) ? STOP : GO); show(mark, sel(), PICKED); arrow.visible = !!g && g.type === 'flipper'; if (arrow.visible) { arrow.position.set(g.x, 0.04, g.z); arrow.rotation.y = (g.turn * Math.PI) / 2; }
      // look down on the whole floor, in the space the panels leave free
      const small = innerWidth <= 700, L = small ? 0 : $('mLeft').offsetWidth, R = small ? 0 : innerWidth > 900 ? 262 : 206, top = document.querySelector('.top.m').offsetHeight, bottom = small ? 200 : 60, w = innerWidth - L - R, h = innerHeight - top - bottom, tan = Math.tan((camera.fov * Math.PI) / 360), need = Math.max((HALF * 2.15 * innerHeight) / h / (2 * tan) , (HALF * 2.25 * innerHeight) / w / (2 * tan)) * zoom, a = 1.22;
      camera.setViewOffset(innerWidth, innerHeight, (R - L) / 2, (bottom - top) / 2, innerWidth, innerHeight); camera.position.set(pan.x, Math.sin(a) * need, pan.z + Math.cos(a) * need); camera.lookAt(pan.x, 0, pan.z); canvas.style.cursor = placing ? 'copy' : press?.drag ? 'grabbing' : ''; return fx;
    },
  };
}
