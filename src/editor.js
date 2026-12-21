// The cell-level robot editor: drawing, erasing, devices, mirror, undo. DOM panels live in main.js.
import * as THREE from 'three';
import { S, GRID, MATERIALS, DEVICES, DIRS, key, unkey, inGrid, opp, devSize, devCells, faceGroup, occupancy, reachable, clearance, carried, isMover, isWheel, massOf, pivotOf, axisOf, mirrorDev, mirrorGroup, mirrorDir, serialize, deserialize, defaultFwd, targetAngle } from './model.js';
import { cellMesh, deviceMeshes, disposeCells, toBody } from './voxels.js';

const V = THREE.Vector3, G3 = [GRID.x, GRID.y, GRID.z];
export class Editor {
  constructor(scene, camera, onChange) {
    Object.assign(this, { scene, camera, onChange, tool: 'draw', shape: 'box', mat: 'alu', paint: 0, thick: 1, mirror: true, placing: 'motor', fwd: null, cut: GRID.y, sel: null, undoStack: [], redoStack: [], drag: null, preview: null, root: new THREE.Group() });
    scene.add(this.root);
    const mk = (color, opacity) => { const m = new THREE.InstancedMesh(new THREE.BoxGeometry(S * 1.02, S * 1.02, S * 1.02), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }), GRID.x * GRID.z * GRID.y); m.count = 0; m.frustumCulled = false; scene.add(m); return m; };
    this.ghost = mk(0xffffff, 0.45);
    this.selBox = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xffd34d })); this.selBox.visible = false; scene.add(this.selBox);
    this.com = new THREE.Mesh(new THREE.OctahedronGeometry(0.07), new THREE.MeshBasicMaterial({ color: 0xffd34d, depthTest: false, transparent: true, opacity: 0.95 })); this.com.renderOrder = 5; scene.add(this.com);
    this.arrow = new THREE.ArrowHelper(new V(0, 0, 1), new V(), 0.6, 0xffd34d, 0.16, 0.12); this.arrow.visible = false; scene.add(this.arrow);
    this.ray = new THREE.Raycaster();
  }
  load(r) { this.robot = r; this.sel = null; this.undoStack = []; this.redoStack = []; this.refresh(); }

  // ---------- rebuild ----------
  refresh() {
    const r = this.robot;
    this.occ = occupancy(r); this.linked = reachable(r, this.occ);
    this.root.traverse(disposeCells); this.root.clear(); this.groups = new Map();
    const part = (g) => { if (!this.groups.has(g)) { const o = new THREE.Group(); this.groups.set(g, o); this.root.add(o); } return this.groups.get(g); };
    const by = new Map();
    for (const [k, c] of r.cells) { if (((k >> 5) & 31) >= this.cut) continue; if (!by.has(c.g)) by.set(c.g, new Map()); by.get(c.g).set(k, c); }
    for (const [g, cells] of by) part(g).add(cellMesh(cells, (c) => (this.linked.has(c) ? null : 0xd8322a)));
    for (const d of r.devs) {
      if (d.y >= this.cut) continue;
      const m = deviceMeshes(d);
      if (m.base) part(d.g).add(m.base);
      if (m.move) part(isMover(d) ? d.id : d.g).add(m.move);
    }
    let sx = 0, sy = 0, sz = 0, m = 0;
    const add = (w, x, y, z) => { sx += w * x; sy += w * y; sz += w * z; m += w; };
    for (const [k, c] of r.cells) { const p = unkey(k); add(MATERIALS[c.m].mass, p[0] + 0.5, p[1] + 0.5, p[2] + 0.5); }
    for (const d of r.devs) add(DEVICES[d.type].mass, ...pivotOf(d));
    this.balance = [sx / m, sy / m, sz / m]; this.com.position.set(...toBody(this.balance));
    this.showSel(); this.onChange();
  }
  showSel() {
    const d = this.selected; this.selBox.visible = this.arrow.visible = false;
    if (!d) return;
    const s = devSize(d); this.selBox.visible = true;
    this.selBox.scale.set(...s.map((v) => v * S + 0.02)); this.selBox.position.set(...toBody([d.x + s[0] / 2, d.y + s[1] / 2, d.z + s[2] / 2]));
    if (d.type === 'hinge') this.point(d);
  }
  point(d) { // arrow shows which way a hinge swings
    const f = DIRS[d.fwd ?? defaultFwd(d.dir)], s = Math.sign(d.angle ?? 100) || 1, n = DIRS[d.dir];
    this.arrow.visible = true; this.arrow.position.set(...toBody(pivotOf(d).map((v, i) => v + n[i] * 3)));
    this.arrow.setDirection(new V(...f).multiplyScalar(s));
  }
  get selected() { return this.robot?.devs.find((d) => d.id === this.sel) || null; }
  select(id) { this.sel = id; this.motion = null; this.showSel(); this.onChange(); }

  // ---------- history ----------
  snapshot() { return JSON.stringify(serialize(this.robot)); }
  change(fn) { const before = this.snapshot(); if (fn() === false) return false; if (this.snapshot() !== before) { this.undoStack.push(before); if (this.undoStack.length > 200) this.undoStack.shift(); this.redoStack = []; } this.refresh(); return true; }
  restore(from, to) {
    if (!from.length) return;
    to.push(this.snapshot());
    const r = deserialize(JSON.parse(from.pop())); r.id = this.robot.id; r.name = this.robot.name;
    Object.assign(this.robot, r); if (!this.selected) this.sel = null;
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
  // walks the grid cell by cell along the pointer ray
  hit() {
    const { o, d } = this, top = [GRID.x, Math.min(GRID.y, this.cut), GRID.z];
    let t0 = 0, t1 = 1e9, ax = 0;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(d[a]) < 1e-9) { if (o[a] < 0 || o[a] > top[a]) return null; continue; }
      const p = (0 - o[a]) / d[a], q = (top[a] - o[a]) / d[a], lo = Math.min(p, q), hi = Math.max(p, q);
      if (lo > t0) { t0 = lo; ax = a; } t1 = Math.min(t1, hi);
    }
    if (t0 >= t1) return null;
    const p = o.map((v, a) => v + d[a] * (t0 + 1e-6)), c = p.map((v, a) => Math.max(0, Math.min(top[a] - 1, Math.floor(v))));
    const st = d.map(Math.sign), dt = d.map((v) => Math.abs(1 / v)), tn = c.map((v, a) => (st[a] ? (v + (st[a] > 0 ? 1 : 0) - o[a]) / d[a] : Infinity));
    let t = t0;
    for (let i = 0; i < 100; i++) {
      const u = this.occ.get(key(...c));
      if (u) { const dir = ax * 2 + (st[ax] > 0 ? 1 : 0); return { c, dir, u, pt: o.map((v, a) => v + d[a] * t) }; }
      ax = tn[0] < tn[1] ? (tn[0] < tn[2] ? 0 : 2) : tn[1] < tn[2] ? 1 : 2;
      t = tn[ax]; c[ax] += st[ax]; tn[ax] += dt[ax];
      if (c[ax] < 0 || c[ax] >= top[ax]) return null;
    }
    return null;
  }
  onPlane(axis, level) {
    const t = (level - this.o[axis]) / this.d[axis];
    if (!Number.isFinite(t) || t < 0) return null;
    return this.o.map((v, a) => Math.max(0, Math.min(G3[a] - 1, Math.floor(v + this.d[a] * t))));
  }

  // ---------- strokes ----------
  start(h) {
    const add = this.tool === 'draw', a = h.dir >> 1, n = DIRS[h.dir], c = add ? h.c.map((v, i) => v + n[i]) : [...h.c];
    const g = faceGroup(h.u, ...h.c, h.dir);
    if (add && g === null) { this.say?.(DEVICES[h.u.type]?.wheel ? 'Wheels spin freely, so nothing can be built on them.' : 'Build on the yellow plate, not on its edge.'); return false; }
    if (add && !inGrid(...c)) { this.say?.('That is the edge of the build area.'); return false; }
    this.drag = { add, a, dir: h.dir, g, from: c, to: c, level: h.c[a] + (h.dir & 1 ? 0 : 1), cells: new Map(), dev: !add && h.u.type ? h.u : null };
    this.extend(c);
    return true;
  }
  move() { const D = this.drag, c = D && this.onPlane(D.a, D.level); if (c) { c[D.a] = D.from[D.a]; this.extend(c); } }
  extend(c) {
    const D = this.drag, prev = D.to; D.to = c;
    const put = (x, y, z) => {
      for (let i = 0; i < this.thick; i++) {
        const s = D.add ? i : -i, n = DIRS[D.dir], q = [x + n[0] * s, y + n[1] * s, z + n[2] * s];
        if (inGrid(...q)) D.cells.set(key(...q), true);
      }
    };
    if (this.shape === 'box') {
      D.cells.clear();
      const lo = D.from.map((v, i) => Math.min(v, c[i])), hi = D.from.map((v, i) => Math.max(v, c[i]));
      for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) put(x, y, z);
    } else {
      const n = Math.max(1, ...c.map((v, i) => Math.abs(v - prev[i])));
      for (let i = 0; i <= n; i++) put(...prev.map((v, j) => Math.round(v + ((c[j] - v) * i) / n)));
    }
  }
  // the stroke with its mirror image: Map key -> group
  strokeCells() {
    const D = this.drag, out = new Map(), mg = this.mirror ? mirrorGroup(this.robot, D.g ?? 0) : null;
    for (const k of D.cells.keys()) {
      const [x, y, z] = unkey(k), u = this.occ.get(k);
      if (D.add ? !u : u && !u.type) out.set(k, D.g);
      if (this.mirror) { const mk = key(GRID.x - 1 - x, y, z), mu = this.occ.get(mk); if (D.add ? !mu && mg !== null && !out.has(mk) : mu && !mu.type) out.set(mk, mg); }
    }
    return out;
  }
  finish() {
    const D = this.drag; if (!D) return;
    const cells = this.strokeCells(); this.drag = null;
    if (this.tool === 'erase' && D.dev) { if (D.dev.type === 'core') this.say?.('The core can only be moved, not removed.'); else this.remove(D.dev.id); return; }
    if (!cells.size) return;
    this.change(() => {
      for (const [k, g] of cells) {
        if (this.tool === 'erase') this.robot.cells.delete(k);
        else if (this.tool === 'paint') Object.assign(this.robot.cells.get(k), { m: this.mat, p: this.paint });
        else this.robot.cells.set(k, { m: this.mat, g, p: this.paint });
      }
    });
  }

  // ---------- devices ----------
  plan(h) { // where a new device would go
    const type = this.placing, D = DEVICES[type], g = faceGroup(h.u, ...h.c, h.dir), a = h.dir >> 1;
    const d = { type, x: 0, y: 0, z: 0, dir: type === 'core' ? 2 : h.dir, g };
    if (type === 'hinge') { d.fwd = this.fwd !== null && this.fwd >> 1 !== a ? this.fwd : defaultFwd(h.dir); d.angle = 100; }
    const s = devSize(d), c = h.pt.map((v, i) => Math.round(v - s[i] / 2));
    c[a] = h.dir & 1 ? h.c[a] - s[a] : h.c[a] + 1;
    for (let i = 0; i < 3; i++) if (i !== a) c[i] = Math.max(0, Math.min(G3[i] - s[i], c[i]));
    if (this.mirror && a !== 0 && Math.abs(c[0] * 2 + s[0] - GRID.x) < s[0] * 2) c[0] = (GRID.x - s[0]) / 2; // snap to the centre line
    [d.x, d.y, d.z] = c;
    const me = type === 'core' ? this.robot.devs.find((q) => q.type === 'core') : null;
    const free = (q) => devCells(q).every(([x, y, z]) => { const u = this.occ.get(key(x, y, z)); return inGrid(x, y, z) && (!u || u === me); });
    const out = { list: [d], ok: g !== null && free(d) && (type !== 'core' || g === 0) };
    if (this.mirror && type !== 'core' && c[0] * 2 + s[0] !== GRID.x) { const m = { ...mirrorDev(d), g: mirrorGroup(this.robot, g ?? 0) }; if (m.g !== null && free(m)) out.list.push(m); }
    return out;
  }
  place(h) {
    const p = this.plan(h);
    if (!p.ok) { this.say?.(p.list[0].g === null ? 'That surface cannot hold a part.' : 'Not enough room there.'); return; }
    this.change(() => {
      if (this.placing === 'core') { const c = this.robot.devs.find((q) => q.type === 'core'); Object.assign(c, { x: p.list[0].x, y: p.list[0].y, z: p.list[0].z }); this.sel = c.id; return; }
      for (const d of p.list) { d.id = this.robot.next++; this.robot.devs.push(d); }
      this.sel = p.list[0].id;
    });
  }
  twin(d) { const m = mirrorDev(d); return this.mirror && this.robot.devs.find((q) => q !== d && q.type === d.type && q.x === m.x && q.y === m.y && q.z === m.z && q.dir === m.dir); }
  remove(id) {
    const d = this.robot.devs.find((q) => q.id === id); if (!d || d.type === 'core') return;
    const t = this.twin(d);
    this.change(() => { for (const q of [d, t]) if (q) { const gs = isMover(q) ? carried(this.robot, q.id) : new Set(); this.robot.devs = this.robot.devs.filter((o) => o !== q && !gs.has(o.g)); for (const [k, c] of this.robot.cells) if (gs.has(c.g)) this.robot.cells.delete(k); } this.sel = null; });
  }
  tweak(props) { // settings of the selected device, copied to its mirror twin
    const d = this.selected; if (!d) return; const t = this.twin(d);
    this.change(() => { Object.assign(d, props); if (t) { const m = mirrorDev(d); for (const k of Object.keys(props)) t[k] = m[k] ?? props[k]; } });
  }
  nudge(dir) { // moves the selected device with everything built on it
    const d = this.selected; if (!d) return; const t = this.twin(d), before = serialize(this.robot);
    const shift = (q, way) => {
      const n = DIRS[way], gs = isMover(q) ? carried(this.robot, q.id) : new Set(), devs = this.robot.devs.filter((o) => o === q || (o.type !== 'core' && gs.has(o.g))), cells = [...this.robot.cells].filter(([, c]) => gs.has(c.g));
      for (const [k] of cells) this.robot.cells.delete(k);
      for (const o of devs) { o.x += n[0]; o.y += n[1]; o.z += n[2]; }
      const others = new Set(this.robot.cells.keys());
      for (const o of this.robot.devs) if (!devs.includes(o)) for (const c of devCells(o)) others.add(key(...c));
      const ok = (x, y, z) => inGrid(x, y, z) && !others.has(key(x, y, z));
      if (!devs.every((o) => devCells(o).every((c) => ok(...c)))) return false;
      for (const [k, c] of cells) { const p = unkey(k).map((v, i) => v + n[i]); if (!ok(...p)) return false; this.robot.cells.set(key(...p), c); }
      return true;
    };
    if (!(shift(d, dir) && (!t || shift(t, mirrorDir(dir))))) { const r = deserialize(before); this.robot.cells = r.cells; this.robot.devs = r.devs; this.say?.('No room to move that way.'); this.refresh(); return; }
    this.undoStack.push(JSON.stringify(before)); this.redoStack = []; this.refresh();
  }
  // numbers for the panel: what a motor's or hinge's load means in a fight
  loadStats(d) {
    const gs = carried(this.robot, d.id), p = pivotOf(d), ax = axisOf(d); let I = 0.05, m = 0, r = 0.2; const off = [0, 0, 0];
    const add = (w, x, y, z) => { const v = [x - p[0], y - p[1], z - p[2]], t = v[0] * ax[0] + v[1] * ax[1] + v[2] * ax[2], q = v.map((e, i) => (e - t * ax[i]) * S), l = Math.hypot(...q); I += w * l * l; m += w; r = Math.max(r, l); q.forEach((e, i) => { off[i] += e * w; }); };
    for (const [k, c] of this.robot.cells) if (gs.has(c.g)) { const q = unkey(k); add(MATERIALS[c.m].mass, q[0] + 0.5, q[1] + 0.5, q[2] + 0.5); }
    for (const q of this.robot.devs) if (q.type !== 'core' && gs.has(q.g)) add(DEVICES[q.type].mass, ...pivotOf(q));
    const w = Math.min(70, 32 / r) * ((d.speed ?? 100) / 100);
    return { mass: m, tip: w * r, energy: 0.5 * I * w * w, spin: (I * w) / 130, off: m ? Math.hypot(...off) / m / S : 0, rpm: (w * 60) / (2 * Math.PI) };
  }

  // ---------- pointer preview ----------
  hover(h) {
    this.arrow.visible = false; this.info = null;
    let cells = [], color = 0xffffff;
    if (this.drag) {
      cells = this.drag.dev && this.tool === 'erase' ? devCells(this.drag.dev).map((c) => key(...c)) : [...this.strokeCells().keys()];
      const D = this.drag, s = [0, 1, 2].map((i) => (i === D.a ? this.thick : Math.abs(D.to[i] - D.from[i]) + 1));
      if (!D.dev || D.add) this.info = (this.shape === 'box' ? s.filter((_, i) => i !== D.a).join(' × ') + ` × ${s[D.a]}, ` : '') + `${cells.length} cells` + (D.add ? `, ${(cells.length * MATERIALS[this.mat].mass).toFixed(1)} kg` : '');
    } else if (h && this.tool === 'place') {
      const p = this.plan(h); cells = p.list.flatMap((d) => devCells(d).map((c) => key(...c))); color = p.ok ? 0xffd34d : 0xff3b30;
      if (this.placing === 'hinge') this.point(p.list[0]);
    } else if (h && this.tool === 'draw') { const n = DIRS[h.dir], c = h.c.map((v, i) => v + n[i]); if (inGrid(...c) && faceGroup(h.u, ...h.c, h.dir) !== null) cells = [key(...c)]; } else if (h) cells = h.u.type ? devCells(h.u).map((c) => key(...c)) : [key(...h.c)];
    if (this.tool === 'erase') color = 0xff3b30; else if (this.tool === 'draw') color = MATERIALS[this.mat].color; else if (this.tool === 'select') color = 0xffd34d;
    if (this.tool === 'select' && h && !h.u.type) cells = [];
    if (!this.drag && !h) { this.showSel(); }
    const m = new THREE.Matrix4(); this.ghost.material.color.setHex(color); this.ghost.count = cells.length;
    cells.forEach((k, i) => { const p = unkey(k); m.setPosition(...toBody([p[0] + 0.5, p[1] + 0.5, p[2] + 0.5])); this.ghost.setMatrixAt(i, m); });
    this.ghost.instanceMatrix.needsUpdate = true;
  }
  // plays the selected motor or hinge in place, up to where it would jam
  play() { const d = this.selected; if (d && isMover(d)) this.motion = { d, t: 0, c: clearance(this.robot, d, this.occ), gs: carried(this.robot, d.id) }; }
  tick(dt) {
    const M = this.motion; if (!M) return;
    M.t += dt; const end = M.t > 2.4 || this.selected !== M.d, w = Math.min(1, M.t / 2.2);
    const f = M.d.type === 'motor' ? w * (M.d.rev ? -1 : 1) : Math.sin(w * Math.PI);
    const p = new V(...toBody(pivotOf(M.d))), q = new THREE.Quaternion().setFromAxisAngle(new V(...axisOf(M.d)), end ? 0 : (M.c.clear ? targetAngle(M.d) : M.c.reach) * f);
    for (const [g, o] of this.groups) if (M.gs.has(g)) { o.quaternion.copy(q); o.position.copy(p).sub(p.clone().applyQuaternion(q)); }
    if (end) this.motion = null;
  }
  mass() { return massOf(this.robot); }
}
