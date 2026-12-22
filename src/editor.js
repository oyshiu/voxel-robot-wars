// The robot editor: snapping parts on, stretching, moving, and customising single cells. DOM panels live in main.js.
import * as THREE from 'three';
import { S, GRID, MATERIALS, DEVICES, MOTOR_TORQUE, DIRS, key, unkey, inGrid, opp, devCells, faceGroup, occupancy, reachable, clearance, carried, isMover, massOf, pivotOf, axisOf, defaultFwd, targetAngle } from './model.js';
import { PARTS, isDev, find, objects, worldSize, localAxis, partCells, plan, add, stretch, move, remove, turn, setProps, swapWheel, editCells, serialize, deserialize, clone } from './parts.js';
import { cellMesh, deviceMeshes, disposeCells, toBody } from './voxels.js';

const V = THREE.Vector3, G3 = [GRID.x, GRID.y, GRID.z];
const midOf = (o) => { const s = worldSize(o); return [o.x + s[0] / 2, o.y + s[1] / 2, o.z + s[2] / 2]; };
export class Editor {
  constructor(scene, camera, onChange) {
    Object.assign(this, { scene, camera, onChange, mode: 'build', placing: null, lib: null, fwd: null, tool: 'draw', shape: 'box', mat: 'steel', paint: 0, thick: 1, mirror: true, sel: null, undoStack: [], redoStack: [], drag: null, stroke: null, root: new THREE.Group(), hot: -1 });
    scene.add(this.root);
    this.ghost = new THREE.InstancedMesh(new THREE.BoxGeometry(S * 1.02, S * 1.02, S * 1.02), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false }), GRID.x * GRID.z * GRID.y); this.ghost.count = 0; this.ghost.frustumCulled = false; scene.add(this.ghost);
    this.selBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xffd34d })); this.selBox.visible = false; scene.add(this.selBox);
    this.com = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), new THREE.MeshBasicMaterial({ color: 0x59c8ff, depthTest: false, transparent: true, opacity: 0.9 })); this.com.renderOrder = 5; scene.add(this.com);
    this.arrow = new THREE.ArrowHelper(new V(0, 0, 1), new V(), 0.6, 0xffd34d, 0.16, 0.12); this.arrow.visible = false; scene.add(this.arrow);
    // one pull handle per face
    const cone = new THREE.ConeGeometry(0.075, 0.16, 16).translate(0, 0.08, 0);
    this.handles = DIRS.map((n, i) => { const m = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: 0xff7a1a, depthTest: false, transparent: true, toneMapped: false })); m.quaternion.setFromUnitVectors(new V(0, 1, 0), new V(...n)); m.renderOrder = 6; m.visible = false; m.userData.dir = i; scene.add(m); return m; });
    this.ray = new THREE.Raycaster();
  }
  load(r) { this.robot = r; this.sel = null; this.mode = 'build'; this.placing = null; this.undoStack = []; this.redoStack = []; this.drag = this.stroke = null; this.refresh(); }

  // ---------- rebuild ----------
  refresh() {
    const r = this.robot;
    this.occ = occupancy(r); this.linked = reachable(r, this.occ);
    this.root.traverse(disposeCells); this.root.clear(); this.groups = new Map(); this.motion = null;
    const part = (g) => { if (!this.groups.has(g)) { const o = new THREE.Group(); this.groups.set(g, o); this.root.add(o); } return this.groups.get(g); };
    const by = new Map();
    for (const [k, c] of r.cells) { if (!by.has(c.g)) by.set(c.g, new Map()); by.get(c.g).set(k, c); }
    const dim = this.mode === 'custom' ? (c) => (c.o === this.sel ? null : 0x4a4e55) : () => null;
    for (const [g, cells] of by) part(g).add(cellMesh(cells, (c) => (this.linked.has(c) ? dim(c) : 0xd8322a)));
    for (const d of r.devs) { const m = deviceMeshes(d); if (m.base) part(d.g).add(m.base); if (m.move) part(isMover(d) ? d.id : d.g).add(m.move); }
    let sx = 0, sy = 0, sz = 0, m = 0;
    const put = (w, x, y, z) => { sx += w * x; sy += w * y; sz += w * z; m += w; };
    for (const [k, c] of r.cells) { const p = unkey(k); put(MATERIALS[c.m].mass, p[0] + 0.5, p[1] + 0.5, p[2] + 0.5); }
    for (const d of r.devs) put(DEVICES[d.type].mass, ...pivotOf(d));
    this.balance = [sx / m, sy / m, sz / m]; this.com.position.set(...toBody(this.balance));
    this.showSel(); this.onChange();
  }
  get selected() { return this.robot && this.sel !== null ? find(this.robot, this.sel) : null; }
  select(id) { if (this.sel === id) return; this.sel = id; this.showSel(); this.onChange(); }
  showSel() {
    const o = this.selected; this.selBox.visible = this.arrow.visible = false; for (const h of this.handles) h.visible = false;
    if (!o) return;
    const s = worldSize(o), m = midOf(o); this.selBox.visible = true;
    this.selBox.scale.set(...s.map((v) => v * S + 0.02)); this.selBox.position.set(...toBody(m));
    if (o.type === 'hinge') this.point(o);
    if (isDev(o) || o.type === 'custom' || this.mode !== 'build' || this.placing) return;
    for (const h of this.handles) { const d = h.userData.dir, p = [...m]; if (d === opp(o.dir)) continue; p[d >> 1] += (s[d >> 1] / 2 + 0.6) * (d & 1 ? -1 : 1); h.position.set(...toBody(p)); h.visible = true; }
  }
  point(d) { // arrow shows which way a hinge swings
    const f = DIRS[d.fwd ?? defaultFwd(d.dir)], s = Math.sign(d.angle ?? 100) || 1, n = DIRS[d.dir];
    this.arrow.visible = true; this.arrow.position.set(...toBody(pivotOf(d).map((v, i) => v + n[i] * 3))); this.arrow.setDirection(new V(...f).multiplyScalar(s));
  }

  // ---------- history ----------
  snapshot() { return JSON.stringify(serialize(this.robot)); }
  keep(before) { if (this.snapshot() === before) return; this.undoStack.push(before); if (this.undoStack.length > 200) this.undoStack.shift(); this.redoStack = []; }
  change(fn, no) { const before = this.snapshot(), ok = fn(); if (ok === false || ok === null) { if (no) this.say?.(no); return ok; } this.keep(before); this.refresh(); return ok; }
  restore(from, to) {
    if (!from.length || this.drag) return;
    to.push(this.snapshot()); const r = deserialize(JSON.parse(from.pop())); r.id = this.robot.id; r.name = this.robot.name;
    Object.assign(this.robot, r); if (!this.selected) { this.sel = null; this.mode = 'build'; }
    this.refresh();
  }
  undo() { this.restore(this.undoStack, this.redoStack); }
  redo() { this.restore(this.redoStack, this.undoStack); }

  // ---------- picking ----------
  setRay(nx, ny) {
    this.ray.setFromCamera({ x: nx, y: ny }, this.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    this.o = [o.x / S + GRID.x / 2, o.y / S, o.z / S + GRID.z / 2]; this.d = [d.x, d.y, d.z];
  }
  hit() { // walks the grid cell by cell along the pointer ray
    const { o, d } = this; let t0 = 0, t1 = 1e9, ax = 0;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(d[a]) < 1e-9) { if (o[a] < 0 || o[a] > G3[a]) return null; continue; }
      const p = (0 - o[a]) / d[a], q = (G3[a] - o[a]) / d[a], lo = Math.min(p, q), hi = Math.max(p, q);
      if (lo > t0) { t0 = lo; ax = a; } t1 = Math.min(t1, hi);
    }
    if (t0 >= t1) return null;
    const c = o.map((v, a) => Math.max(0, Math.min(G3[a] - 1, Math.floor(v + d[a] * (t0 + 1e-6)))));
    const st = d.map(Math.sign), dt = d.map((v) => Math.abs(1 / v)), tn = c.map((v, a) => (st[a] ? (v + (st[a] > 0 ? 1 : 0) - o[a]) / d[a] : Infinity)); let t = t0;
    for (let i = 0; i < 100; i++) {
      const u = this.occ.get(key(...c));
      if (u) { const dir = ax * 2 + (st[ax] > 0 ? 1 : 0); return { c: [...c], dir, u, g: faceGroup(u, ...c, dir), pt: o.map((v, a) => v + d[a] * t), id: u.type ? u.id : u.o }; }
      ax = tn[0] < tn[1] ? (tn[0] < tn[2] ? 0 : 2) : tn[1] < tn[2] ? 1 : 2; t = tn[ax]; c[ax] += st[ax]; tn[ax] += dt[ax];
      if (c[ax] < 0 || c[ax] >= G3[ax]) return null;
    }
    return null;
  }
  onPlane(axis, level) { const t = (level - this.o[axis]) / this.d[axis]; return !Number.isFinite(t) || t < 0 ? null : this.o.map((v, a) => v + this.d[a] * t); }
  handleAt() { // nearest handle within reach of the ray
    let best = null, bd = 0.1; for (const h of this.handles) if (h.visible) { const q = this.ray.ray.distanceToPoint(h.position.clone().addScaledVector(new V(...DIRS[h.userData.dir]), 0.06)) / Math.max(0.6, h.scale.x); if (q < bd) { bd = q; best = h; } } return best;
  }
  along(p, dir) { // how far along an axis the pointer is, in cells
    const n = DIRS[dir], w = p.map((v, i) => v - this.o[i]), b = n[0] * this.d[0] + n[1] * this.d[1] + n[2] * this.d[2], k = 1 - b * b; if (k < 0.02) return null;
    const wn = w[0] * n[0] + w[1] * n[1] + w[2] * n[2], wd = w[0] * this.d[0] + w[1] * this.d[1] + w[2] * this.d[2]; return (b * wd - wn) / k;
  }

  // ---------- build mode: pointer ----------
  down(h) { // returns true when the press was used
    if (this.mode === 'custom') return h ? this.strokeStart(h) : false;
    if (this.placing) { if (h) this.place(h); return !!h; }
    const k = this.handleAt(), o = this.selected;
    if (k && o) { const p = midOf(o); this.drag = { kind: 'pull', dir: k.userData.dir, p, t: this.along(p, k.userData.dir), done: 0, before: this.snapshot(), base: clone(this.robot) }; this.drag.base.cells = this.robot.cells; return true; }
    if (!h) { this.select(null); return false; }
    this.select(h.id); const q = this.selected; if (!q || q.type === 'hull') return false;
    const a = (q.on ? q.on.dir : 2) >> 1; this.drag = { kind: 'move', a, level: h.pt[a], from: h.pt, done: [0, 0, 0], before: this.snapshot() }; return true;
  }
  dragTo() {
    if (this.stroke) { this.strokeMove(); return; }
    const D = this.drag; if (!D) return;
    if (D.kind === 'pull') {
      const t = this.along(D.p, D.dir); if (t === null || D.t === null) return; const want = Math.round(t - D.t); if (want === D.want) return; D.want = want;
      Object.assign(this.robot, clone(D.base), { cells: D.base.cells, name: this.robot.name }); stretch(this.robot, this.sel, D.dir, want, this.mirror); this.refresh();
    } else {
      const p = this.onPlane(D.a, D.level); if (!p) return; let any = false;
      for (let a = 0; a < 3; a++) if (a !== D.a) { const want = Math.round(p[a] - D.from[a]); while (D.done[a] !== want) { const s = Math.sign(want - D.done[a]); if (!move(this.robot, this.sel, a * 2 + (s < 0 ? 1 : 0), this.mirror)) { D.blocked = a; break; } D.done[a] += s; any = true; } }
      if (any) this.refresh();
    }
  }
  up() {
    if (this.stroke) { this.strokeEnd(); return; }
    const D = this.drag; this.drag = null; if (!D) return; const moved = this.snapshot() !== D.before;
    if (moved) { this.keep(D.before); this.onChange(); } else if (D.kind === 'move' && D.blocked === 0 && this.mirror) this.say?.('This part sits on the centre line. Turn Symmetry off to move it sideways.');
  }
  cancel() { if (this.drag) { const r = deserialize(JSON.parse(this.drag.before)); Object.assign(this.robot, { parts: r.parts, devs: r.devs, cells: r.cells, next: r.next }); this.drag = null; this.refresh(); } this.stroke = null; }
  pick(kind, lib = null) { this.placing = kind; this.lib = lib; this.fwd = null; this.sel = null; this.showSel(); this.onChange(); }
  planAt(h) { return plan(this.robot, h, this.placing, { sym: this.mirror, fwd: this.fwd, lib: this.lib }); }
  place(h) {
    const p = this.planAt(h);
    if (!p.ok) { this.say?.(h.g === null ? (DEVICES[h.u.type]?.wheel ? 'Nothing can be mounted on a wheel.' : 'Mount it on the yellow plate, not on the side of it.') : 'It does not fit there. Try another spot or press R to turn it.'); return; }
    const id = this.change(() => add(this.robot, p.o, this.mirror)); if (id) { this.placing = null; this.sel = id; this.showSel(); this.onChange(); }
  }
  turnGhost(h) { if (!h) return; const o = this.planAt(h).o, list = [4, 0, 5, 1, 2, 3].filter((x) => x >> 1 !== o.dir >> 1); this.fwd = list[(list.indexOf(o.fwd) + 1) % list.length]; }

  // ---------- build mode: actions on the selection ----------
  drop() { const o = this.selected; if (!o) return; if (o.type === 'core' || o.type === 'hull') { this.say?.(`The ${o.type === 'core' ? 'core' : 'frame'} has to stay.`); return; } if (this.change(() => remove(this.robot, o.id, this.mirror))) this.select(null); }
  spin() { const o = this.selected; if (o) this.change(() => turn(this.robot, o.id, this.mirror), 'It cannot turn there.'); }
  tweak(props) { const o = this.selected; if (!o) return; if ('rev' in props && this.mirror) { this.change(() => setProps(this.robot, o.id, {}, true) && this.flipSpin(o)); return; } this.change(() => setProps(this.robot, o.id, props, this.mirror)); }
  flipSpin(o) { for (const q of this.robot.devs) if (q.type === 'motor' && (q.id === o.id || (q.dir >> 1 === o.dir >> 1 && q.y === o.y && q.z === o.z && q.x + worldSize(q)[0] === GRID.x - o.x))) q.rev = !q.rev; return true; }
  wheel(type) { this.change(() => swapWheel(this.robot, this.sel, type, this.mirror), 'That wheel does not fit there.'); }
  step(dir) { const o = this.selected; if (o) this.change(() => move(this.robot, o.id, dir, this.mirror), 'It cannot move further that way.'); }

  // ---------- customise mode ----------
  customise() { if (!this.selected || isDev(this.selected)) return; this.mode = 'custom'; this.tool = 'draw'; const m = [...this.robot.cells.values()].find((c) => c.o === this.sel); this.mat = this.selected.m || m?.m || 'alu'; this.paint = this.selected.p || 0; this.refresh(); }
  finish() { this.mode = 'build'; this.stroke = null; this.refresh(); }
  saved() { const o = this.selected; if (!o) return null; const q = o.type === 'custom' ? o : null, cells = q ? q.cells : null; return cells && { s: [...q.s], cells }; }
  strokeStart(h) {
    if (h.id !== this.sel || h.u.type) { this.say?.('Only the highlighted part can be changed here. Press Done to go back.'); return false; }
    const add1 = this.tool === 'draw', c = add1 ? h.c.map((v, i) => v + DIRS[h.dir][i]) : [...h.c]; if (add1 && !inGrid(...c)) return false;
    this.stroke = { add: add1, a: h.dir >> 1, dir: h.dir, from: c, to: c, level: h.c[h.dir >> 1] + (h.dir & 1 ? 0 : 1), cells: new Set() }; this.extend(c); return true;
  }
  strokeMove() { const D = this.stroke, p = this.onPlane(D.a, D.level); if (!p) return; const c = p.map((v, a) => Math.max(0, Math.min(G3[a] - 1, Math.floor(v)))); c[D.a] = D.from[D.a]; this.extend(c); }
  extend(c) {
    const D = this.stroke, prev = D.to, n = DIRS[D.dir]; D.to = c;
    const put = (x, y, z) => { for (let i = 0; i < this.thick; i++) { const s = D.add ? i : -i, q = [x + n[0] * s, y + n[1] * s, z + n[2] * s]; if (inGrid(...q)) { const k = key(...q), u = this.occ.get(k); if (D.add ? !u : u && u.o === this.sel) D.cells.add(k); } } };
    if (this.shape === 'box') {
      D.cells.clear(); const lo = D.from.map((v, i) => Math.min(v, c[i])), hi = D.from.map((v, i) => Math.max(v, c[i]));
      for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) put(x, y, z);
    } else { const m = Math.max(1, ...c.map((v, i) => Math.abs(v - prev[i]))); for (let i = 0; i <= m; i++) put(...prev.map((v, j) => Math.round(v + ((c[j] - v) * i) / m))); }
  }
  strokeEnd() {
    const D = this.stroke; this.stroke = null; if (!D.cells.size) return;
    const e = new Map([...D.cells].map((k) => [k, this.tool === 'erase' ? null : { m: this.mat, p: this.paint }]));
    this.change(() => editCells(this.robot, this.sel, e, this.mirror), this.tool === 'erase' ? 'A part needs at least one cell.' : 'There is no room for that.');
  }

  // ---------- numbers ----------
  weightOf(o) { return isDev(o) ? DEVICES[o.type].mass : [...this.robot.cells.values()].reduce((s, c) => s + (c.o === o.id ? MATERIALS[c.m].mass : 0), 0); }
  sizeText(o) { const s = worldSize(o); return `${s[0]} × ${s[1]} × ${s[2]}`; }
  loadStats(d) { // what the weapon on a motor or hinge means in a fight
    const gs = carried(this.robot, d.id), p = pivotOf(d), ax = axisOf(d); let I = 0.05, m = 0, r = 0.2; const off = [0, 0, 0];
    const put = (w, x, y, z) => { const v = [x - p[0], y - p[1], z - p[2]], t = v[0] * ax[0] + v[1] * ax[1] + v[2] * ax[2], q = v.map((e, i) => (e - t * ax[i]) * S), l = Math.hypot(...q); I += w * l * l; m += w; r = Math.max(r, l); q.forEach((e, i) => { off[i] += e * w; }); };
    for (const [k, c] of this.robot.cells) if (gs.has(c.g)) { const q = unkey(k); put(MATERIALS[c.m].mass, q[0] + 0.5, q[1] + 0.5, q[2] + 0.5); }
    for (const q of this.robot.devs) if (q.type !== 'core' && gs.has(q.g)) put(DEVICES[q.type].mass, ...pivotOf(q));
    const w = Math.min(70, 32 / r) * ((d.speed ?? 100) / 100);
    return { mass: m, tip: w * r, energy: 0.5 * I * w * w, spin: (I * w) / MOTOR_TORQUE, off: m ? Math.hypot(...off) / m / S : 0 };
  }
  moverOf(o) { return o?.g ? this.robot.devs.find((d) => d.id === o.g) : null; }

  // ---------- each frame ----------
  hover(h) {
    this.info = null; let cells = [], color = 0xffffff; const o = this.selected;
    const k = !this.drag && !this.placing ? this.handleAt() : null; this.hot = k ? k.userData.dir : this.drag?.kind === 'pull' ? this.drag.dir : -1;
    for (const q of this.handles) { const z = Math.max(0.6, this.camera.position.distanceTo(q.position) / 4.5); q.scale.setScalar(q.userData.dir === this.hot ? z * 1.45 : z); q.material.color.setHex(q.userData.dir === this.hot ? 0xffffff : 0xff7a1a); }
    if (this.stroke) { cells = [...this.stroke.cells]; color = this.tool === 'erase' ? 0xff3b30 : MATERIALS[this.mat].color; this.info = `${cells.length} cells`; }
    else if (this.drag && o) { const d = this.moverOf(o), q = d && this.loadStats(d); this.info = `${isDev(o) ? '' : this.sizeText(o) + ', '}${this.weightOf(o).toFixed(1)} kg` + (q && d.type === 'motor' ? `, hits with ${(q.energy / 1000).toFixed(1)} kJ` : ''); }
    else if (h && this.placing) {
      const sig = [h.c, h.dir, h.pt.map((v) => Math.round(v * 2)), this.placing, this.fwd, this.mirror, this.undoStack.length].join(); if (sig !== this.sig) { this.sig = sig; this.cached = this.planAt(h); }
      const p = this.cached; for (const q of p.list) for (const c of isDev(q) ? devCells(q) : partCells(q)) if (inGrid(c[0], c[1], c[2])) cells.push(key(c[0], c[1], c[2]));
      color = p.ok ? 0xffd34d : 0xff3b30; if (this.placing === 'hinge') this.point(p.o);
    } else if (h && this.mode === 'custom' && h.id === this.sel) { const n = DIRS[h.dir], c = this.tool === 'draw' ? h.c.map((v, i) => v + n[i]) : h.c; if (inGrid(...c)) cells = [key(...c)]; color = this.tool === 'erase' ? 0xff3b30 : 0xffffff; }
    if (!this.placing && !this.drag) this.arrow.visible = o?.type === 'hinge';
    const m = new THREE.Matrix4(); this.ghost.material.color.setHex(color); this.ghost.count = cells.length;
    cells.forEach((c, i) => { const p = unkey(c); m.setPosition(...toBody([p[0] + 0.5, p[1] + 0.5, p[2] + 0.5])); this.ghost.setMatrixAt(i, m); }); this.ghost.instanceMatrix.needsUpdate = true;
    return k || (h && !this.placing) ? 'pointer' : '';
  }
  play() { const d = this.selected && (isMover(this.selected) ? this.selected : this.moverOf(this.selected)); if (d) this.motion = { d, t: 0, c: clearance(this.robot, d, this.occ), gs: carried(this.robot, d.id) }; }
  tick(dt) { // plays a motor or hinge in place, up to where it would jam
    const M = this.motion; if (!M) return;
    M.t += dt; const end = M.t > 2.4, w = Math.min(1, M.t / 2.2), f = M.d.type === 'motor' ? w * (M.d.rev ? -1 : 1) : Math.sin(w * Math.PI);
    const p = new V(...toBody(pivotOf(M.d))), q = new THREE.Quaternion().setFromAxisAngle(new V(...axisOf(M.d)), end ? 0 : (M.c.clear ? targetAngle(M.d) : M.c.reach) * f);
    for (const [g, o] of this.groups) if (M.gs.has(g)) { o.quaternion.copy(q); o.position.copy(p).sub(p.clone().applyQuaternion(q)); }
    if (end) this.motion = null;
  }
  mass() { return massOf(this.robot); }
}
export { PARTS, objects, localAxis };
