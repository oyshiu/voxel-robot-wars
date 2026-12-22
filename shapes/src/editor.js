// The workbench: shows the robot, and lets you pull, tilt, drag and place parts on it.
import * as THREE from 'three';
import { TYPES, TOP, partMass, resolve, solidsOf, faceFrame, stance, get, family, make, stamp, weaponFor, setParam, removeItem, cut, isMover, moveOf, motionOf, topSpeed, torqueOf, WEAPONS } from './parts.js';
import { apply, turnVec, invert, compose, turnY, move, normalOf } from './geom.js';
import { inspect } from './check.js';
import { geometry, look, outline, skin, paintMaterial, wheelMesh, trackMesh } from './view.js';
import { liveryOf, colourOf, patternOf } from './livery.js';

const V = THREE.Vector3, ORANGE = 0xff7a1a, BLUE = 0x2ea8ff, DEG = 180 / Math.PI;
const matrix = (T) => new THREE.Matrix4().makeBasis(new V(...T.x), new V(...T.y), new V(...T.z)).setPosition(...T.t);
const arr = (v) => [v.x, v.y, v.z], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => a.map((v, i) => v - b[i]);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), snap = (v, s = 0.025) => (Math.abs(v) < 0.045 ? 0 : Math.round(v / s) * s);
const flat = (color) => new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, toneMapped: false });

export class Editor {
  constructor(scene, camera, onChange) {
    Object.assign(this, { scene, camera, onChange, robot: null, sel: null, selKey: null, hover: null, placing: null, turn: 0, symmetry: true, drag: null, undoStack: [], redoStack: [], motion: null, checked: null, meshes: [], handles: [], info: null });
    this.body = new THREE.Group(); this.gizmo = new THREE.Group(); scene.add(this.body, this.gizmo); this.ray = new THREE.Raycaster();
    this.ghost = new THREE.MeshStandardMaterial({ color: 0xffc83d, transparent: true, opacity: 0.72, roughness: 0.5 }); this.line = new THREE.LineBasicMaterial({ color: 0xffb347 });
    this.dot = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 10), flat(0x8fe0ff)); this.dot.renderOrder = 8; scene.add(this.dot);
  }
  get selected() { return this.sel && this.robot ? get(this.robot, this.sel) : null; }
  set(robot) { this.robot = robot; this.undoStack = []; this.redoStack = []; this.stop(); this.sel = null; this.refresh(); }
  snapshot() { return JSON.stringify(this.robot.items); }
  // runs a change with undo; the change may return false to say nothing happened
  change(fn) { const before = this.snapshot(); if (fn() === false || before === this.snapshot()) return false; this.push(before); this.refresh(); return true; }
  push(before) { this.undoStack.push(before); if (this.undoStack.length > 100) this.undoStack.shift(); this.redoStack = []; }
  back(from, to) { if (!from.length) return; to.push(this.snapshot()); this.robot.items = JSON.parse(from.pop()); if (!this.selected) this.sel = null; this.refresh(); }
  undo() { this.back(this.undoStack, this.redoStack); } redo() { this.back(this.redoStack, this.undoStack); }
  select(id, key = null) { this.sel = id; this.selKey = key; this.draw(); this.onChange(); }

  // ---------- drawing ----------
  refresh(quick = false) { if (!quick) this.checked = inspect(this.robot); this.draw(); this.onChange(quick); }
  draw(extra = null) {
    const r = extra ? { ...this.robot, items: [...this.robot.items, ...extra] } : this.robot, ghosts = new Set((extra || []).map((i) => i.id)); this.list = resolve(r);
    this.body.clear(); this.meshes = []; this.extra = extra;
    const livery = liveryOf(this.robot);
    for (const I of this.list) {
      const { item, T } = I, t = TYPES[item.type], g = ghosts.has(item.id), sel = item.id === this.sel;
      const add = (o, info) => { o.matrixAutoUpdate = false; o.matrix.copy(matrix(T)); o.userData = { I, ghost: g, ...info }; this.body.add(o); if (o.isMesh || o.isGroup) this.meshes.push(o); };
      if (item.type === 'wheel') { const w = wheelMesh({ ...item.p, x: 0, y: item.p.w / 2 + 0.015, z: 0 }, item.paint ?? livery.trim); w.rotation.z = Math.PI / 2; if (g) w.traverse((o) => { if (o.isMesh) o.material = this.ghost; }); w.updateMatrix(); const outer = new THREE.Group(); outer.add(w); add(outer, { s: 0 }); if (sel) outer.add(new THREE.LineSegments(outline(solidWheel(item.p)), this.line)); continue; }
      const S = solidsOf(item, I.T0);
      S.fixed.forEach((s, i) => { const mat = s.mat || item.mat, o = new THREE.Mesh(g ? geometry(look(s.poly)) : skin(s.poly, mat, colourOf(livery, item, s, t.color), { trim: livery.trim, pattern: patternOf(livery, item) }), g ? this.ghost : paintMaterial(mat)); o.castShadow = o.receiveShadow = true; add(o, { s: i }); if (sel) add(new THREE.LineSegments(outline(s.poly), this.line), {}); });
      if (item.type === 'track') { const o = trackMesh(item.p, item.paint ?? livery.trim); if (g) o.traverse((q) => { if (q.isMesh) q.material = this.ghost; }); const outer = new THREE.Group(); outer.add(o); add(outer, { s: 0 }); }
      S.plate.forEach((s, i) => { const o = new THREE.Mesh(g ? geometry(look(s.poly)) : skin(s.poly, 'steel', livery.trim), g ? this.ghost : paintMaterial('steel')); o.castShadow = o.receiveShadow = true; add(o, { s: i, plate: true }); });
    }
    if (this.checked?.balance) { this.dot.visible = !this.motion; this.dot.position.set(this.checked.balance[0], 0.5, this.checked.balance[1]); const f = this.list[0]; this.dot.position.y = f.T.t[1] + f.item.p.h * 0.5; } else this.dot.visible = false;
    this.drawGizmo();
  }
  get instance() { return this.list?.find((I) => I.item.id === this.sel && I.key === this.selKey) || this.list?.find((I) => I.item.id === this.sel); }
  drawGizmo() {
    this.gizmo.clear(); this.handles = []; const I = this.instance; if (!I || this.placing || this.motion) return; const { item, T0 } = I, t = TYPES[item.type];
    this.gizmo.matrixAutoUpdate = false; this.gizmo.matrix.copy(matrix(T0)); this.gizmo.matrixWorldNeedsUpdate = true;
    t.handles(item.p, item.floor ? T0 : null).forEach(([k, at, dir, gain], n) => {
      const o = new THREE.Mesh(CONE, flat(ORANGE)); o.position.set(...at).addScaledVector(new V(...dir), 0.03); o.quaternion.setFromUnitVectors(new V(0, 1, 0), new V(...dir)); o.renderOrder = 10; o.userData = { kind: 'pull', id: `p${n}`, k, at, dir, gain }; this.gizmo.add(o); this.handles.push(o);
    });
    if (!t.spin && !t.tilt) return;
    const base = compose(T0, invert(stance(item))), e = t.edge ? t.edge(item.p) : [0, 0, 0], size = clamp(Math.max(...Object.keys(item.p).filter((k) => ['w', 'l', 'h', 'r'].includes(k)).map((k) => item.p[k])) * 0.55, 0.22, 0.42), inner = invert(T0);
    const ring = (kind, frame, rad, mid) => { // an arc you can drag, centred on where the part points now
      const g = new THREE.Group(), A = compose(inner, frame); g.matrixAutoUpdate = false; g.matrix.copy(matrix(A)); const arc = 1.3;
      const tube = (r, m) => { const o = new THREE.Mesh(new THREE.TorusGeometry(rad, r, 6, 30, arc), m); o.renderOrder = 9; return o; };
      const line = tube(0.008, flat(BLUE)), fat = tube(0.024, new THREE.MeshBasicMaterial({ visible: false })), ball = new THREE.Mesh(BALL, flat(BLUE)); ball.renderOrder = 11; ball.position.set(Math.cos(arc / 2) * rad, Math.sin(arc / 2) * rad, 0);
      const turn = new THREE.Group(); turn.add(line, fat, ball); turn.rotation.z = mid - arc / 2; g.add(turn); this.gizmo.add(g); for (const o of [ball, fat]) { o.userData = { kind, id: kind, frame, ball, line }; this.handles.push(o); }
    };
    // torus lies in its own xy plane: map it so that angle 0 is "forward" and grows the way the value grows
    const plane = (x, y) => ({ x, y, z: [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], t: [0, 0, 0] });
    if (t.spin && !['disc', 'dome', 'shell'].includes(item.type)) ring('spin', compose(base, plane([0, 0, 1], [1, 0, 0])), size + 0.1, (item.spin || 0) / DEG);
    if (t.tilt && !item.floor) ring('tilt', compose(compose(compose(base, turnY((item.spin || 0) / DEG)), move(e)), plane([0, 0, 1], [0, 1, 0])), size + 0.02, (item.tilt || 0) / DEG);
  }

  // ---------- pointing ----------
  aim(e) { this.mouse = { x: (e.clientX / innerWidth) * 2 - 1, y: 1 - (e.clientY / innerHeight) * 2 }; }
  cast() { this.ray.setFromCamera(new THREE.Vector2(this.mouse.x, this.mouse.y), this.camera); return this.ray; }
  handleAt() { if (!this.mouse) return null; this.gizmo.updateMatrixWorld(true); return this.cast().intersectObjects(this.handles, false)[0]?.object || null; }
  hit(skip = null) {
    if (!this.mouse) return null; this.body.updateMatrixWorld(true);
    for (const h of this.cast().intersectObjects(this.meshes, true)) { let o = h.object; while (!o.userData.I) o = o.parent; const { I, ghost, s, plate } = o.userData; if (ghost || skip?.has(I.item.id) || !h.face) continue; const n = h.face.normal.clone().transformDirection(h.object.matrixWorld); return { I, s, plate, p: arr(h.point), n: arr(n) }; }
    return null;
  }
  // where an item would sit if it were put at this spot
  spot(h, item) {
    if (!h) return null; const { I } = h, parent = I.item, t = TYPES[parent.type]; if (parent.type === 'wheel') return null;
    const inv = invert(I.T0), p = apply(inv, h.p), n = turnVec(inv, h.n), side = (at, centred) => ({ on: parent.id, at, mirror: this.symmetry && !centred });
    if (item.type === 'wheel' || item.type === 'track') { if (parent.type !== 'frame') return null; const F = faceFrame(solidsOf(parent, I.T0).fixed[0].poly, 1), right = p[0] >= 0 || this.symmetry, k = item.type === 'track' ? clamp(snap(p[2]) / F.hx, -0.5, 0.5) : clamp(p[2] / F.hx, -0.95, 0.95); return { on: parent.id, at: { s: 0, f: right ? 1 : 0, u: right ? k : -k, v: clamp(snap(p[1] - F.t[1]) / F.hz, -0.9, 0.9) }, mirror: this.symmetry }; }
    if (t.mount) { const x = parent.type === 'hinge' ? clamp(snap(p[0]), -parent.p.w / 2 + 0.05, parent.p.w / 2 - 0.05) : 0; return side({ x, z: 0 }, Math.abs(apply(I.T0, [x, 0, 0])[0]) < 0.02); }
    const poly = solidsOf(parent, I.T0).fixed[h.s].poly; let f = 0, best = -9; poly.forEach((q, i) => { const N = normalOf(q), d = dot(N, n) - Math.abs(dot(N, sub(p, q[0]))) * 2; if (d > best) { best = d; f = i; } });
    const F = faceFrame(poly, f), d = sub(p, F.t), a = clamp(snap(dot(d, F.x)), -F.hx, F.hx), b = clamp(snap(dot(d, F.z)), -F.hz, F.hz), at = { s: h.s, f, u: F.hx ? +(a / F.hx).toFixed(4) : 0, v: F.hz ? +(b / F.hz).toFixed(4) : 0 };
    const w = apply(I.T0, F.t.map((v, i) => v + F.x[i] * a + F.z[i] * b)); return { ...side(at, Math.abs(w[0]) < 0.02), spun: !!I.group && moveOf(I.group.item) === 'motor' };
  }

  // ---------- placing ----------
  pick(what) { this.stop(); this.placing = what; this.turn = 0; this.sel = null; this.cache = null; this.draw(); this.onChange(); }
  cancel() { if (this.placing) { this.placing = null; this.draw(); this.onChange(); } else this.select(null); }
  build(at) { // the items that would be added at this spot
    const w = this.placing, c = w.list ? stamp(w.list) : w.weapon ? weaponFor(this.robot, w.weapon, at.at) : [make(w.type)]; Object.assign(c[0], { on: at.on, at: at.at, mirror: at.mirror, spin: (c[0].spin || 0) + this.turn });
    if (w.weapon === 'saw' && at.at.f !== undefined && Math.abs(at.at.u) < 0.02) { const F = this.list[0].item.p; c[0].at = { ...at.at, u: 0.17 / (F.w / 2) }; } if (w.weapon) { c[0].mirror = false; if (WEAPONS[w.weapon].centre && at.at.f === TOP) { const F = this.list[0].item.p; c[0].at = { ...at.at, u: 0, v: (F.front - F.back) / (F.l - F.front - F.back) }; } }
    if (at.spun && (at.at.u || at.at.v)) c[0].copies = 2; if (c[0].type === 'wheel') { c[0].spin = 0; const o = this.robot.items.find((i) => i.type === 'wheel'); if (o && !w.list) { c[0].p = { ...o.p }; c[0].paint = o.paint; } } return c;
  }
  hoverPlace() {
    const h = this.hit(), at = h && this.spot(h, { type: this.placing.type || this.placing.list?.[0].type || 'hinge' }), k = at && JSON.stringify([at, this.turn, this.symmetry]); if (k === this.cache) return; this.cache = k; this.ghosts = at ? this.build(at) : null; this.draw(this.ghosts); this.info = null;
  }
  place() { if (!this.ghosts) return false; const add = this.ghosts, again = this.placing; this.placing = null; this.ghosts = null; this.cache = null; this.sel = add[0].id; this.selKey = null; this.change(() => { if (add[0].type === 'track') for (const w of this.robot.items.filter((i) => i.type === 'wheel' && i.on === add[0].on)) removeItem(this.robot, w.id); this.robot.items.push(...add); }); // tracks take the place of the wheels
    this.onPlaced?.(again); return true; }

  // ---------- dragging ----------
  down() {
    if (this.placing) { this.hoverPlace(); this.place(); return true; }
    this.stop(); const k = this.handleAt();
    if (k) { const I = this.instance, u = k.userData; this.drag = { ...u, before: this.snapshot(), T: I.T0, v0: u.kind === 'pull' ? I.item.p[u.k] : I.item[u.kind] || 0 }; this.drag.s0 = this.measure(this.drag); return true; }
    const h = this.hit(); if (!h) return false;
    this.select(h.I.item.id, h.I.key); if (h.I.item.type === 'frame') return false;
    this.drag = { kind: 'move', before: this.snapshot(), from: { ...this.mouse }, skip: family(this.robot, h.I.item.id), live: false }; return true;
  }
  measure(d) { // how far along the arrow, or round the ring, the mouse is
    const ray = this.cast().ray, inv = invert(d.kind === 'pull' ? d.T : d.frame), o = apply(inv, arr(ray.origin)), v = turnVec(inv, arr(ray.direction));
    if (d.kind === 'pull') { const w = sub(o, d.at), b = dot(v, d.dir), D = 1 - b * b; return D < 0.02 ? 0 : (dot(w, d.dir) - b * dot(w, v)) / D; }
    if (Math.abs(v[2]) < 0.12) return (this.mouse.y - this.mouse.x) * 2.5; const t = -o[2] / v[2]; return Math.atan2(o[1] + v[1] * t, o[0] + v[0] * t);
  }
  move() {
    if (this.placing) { this.hoverPlace(); return; } const d = this.drag, item = this.selected; if (!d || !item) return;
    if (d.kind === 'pull') { const v = item.p[d.k]; setParam(item, d.k, d.v0 + (this.measure(d) - d.s0) * d.gain); if (v !== item.p[d.k]) this.refresh(true); this.info = this.sizeText(item, d.k); return; }
    if (d.kind === 'spin' || d.kind === 'tilt') {
      let a = d.v0 + Math.atan2(Math.sin(this.measure(d) - d.s0), Math.cos(this.measure(d) - d.s0)) * DEG; a = Math.round(a / 5) * 5; if (d.kind === 'tilt') a = clamp(a, -90, 90); else a = ((((a + 180) % 360) + 360) % 360) - 180;
      if (a !== item[d.kind]) { item[d.kind] = a; this.refresh(true); } this.info = `${d.kind === 'spin' ? 'Turn' : 'Tilt'} ${a}°`; return;
    }
    if (!d.live && Math.hypot((this.mouse.x - d.from.x) * innerWidth, (this.mouse.y - d.from.y) * innerHeight) < 10) return; d.live = true;
    const at = this.spot(this.hit(d.skip), item); if (!at) return; const next = { on: at.on, at: at.at, mirror: at.mirror && item.mirror !== null }; if (JSON.stringify([item.on, item.at, item.mirror]) !== JSON.stringify([next.on, next.at, next.mirror])) { Object.assign(item, next); if (at.spun && !item.copies && (at.at.u || at.at.v)) item.copies = 2; this.selKey = null; this.refresh(true); }
  }
  up() { const d = this.drag; this.drag = null; this.info = null; if (d && d.before !== this.snapshot()) { this.push(d.before); this.refresh(); } }
  sizeText(item, k) { const t = TYPES[item.type], v = item.p[k]; return `${t.labels[k]} ${t.percent === k ? `${Math.round(v * 100)}%` : `${Math.round(v * 100)} cm`}`; }

  // ---------- actions on the selected part ----------
  remove() { const i = this.selected; if (!i || i.type === 'frame') return false; this.sel = null; return this.change(() => removeItem(this.robot, i.id)); }
  tweak(fn) { const i = this.selected; if (i) this.change(() => fn(i)); }
  copyOf() { return this.selected && cut(this.robot, this.sel); }
  moverOf(item) { for (let i = item; i; i = get(this.robot, i.on)) if (isMover(i)) return i; return null; }
  // what a spinning weapon means in a fight, estimated from its shape
  power(m) {
    const list = this.list.filter((I) => { for (let g = I.group; g; g = this.list.find((q) => q.key === g.key)?.group) if (g.item.id === m.id) return true; return false; }), M = this.list.find((I) => I.item.id === m.id); if (!list.length || !M) return null;
    const p = apply(M.T0, TYPES[m.type].pivot(m.p)), k = turnVec(M.T0, TYPES[m.type].axis); let J = 0.05, far = 0.1, kg = 0;
    for (const I of list) for (const s of solidsOf(I.item, I.T0).fixed) { const pts = s.poly.flat().map((q) => { const e = sub(apply(I.T0, q), p), h = dot(e, k); return Math.sqrt(Math.max(0, dot(e, e) - h * h)); }), t = TYPES[I.item.type], w = t.mass ? t.mass(I.item.p) / solidsOf(I.item, I.T0).fixed.length : partMass(I.item, s); kg += w; far = Math.max(far, ...pts); J += (w * pts.reduce((a, d) => a + d * d, 0) / pts.length) * 0.6; }
    const w = topSpeed(m, far); return { kg, energy: 0.5 * J * w * w, tip: w * far, time: (J * w) / torqueOf(m) };
  }
  play() { const m = this.selected && this.moverOf(this.selected); if (!m) return; const c = Object.entries(this.checked.movers).find(([k]) => k.split('.')[0].replace(/m$/, '') === m.id)?.[1]; this.motion = { id: m.id, type: moveOf(m), t: 0, reach: c?.reach ?? 1, rev: m.rev ? -1 : 1, turn: c?.turn ?? Infinity, stuck: c?.stuck.length }; this.drawGizmo(); }
  stop() { if (this.motion) { this.motion = null; this.draw(); } }
  tick(dt) {
    const M = this.motion; if (M) { M.t += dt; const f = M.t / 1.8; if (f >= 1 && M.type !== 'motor') { this.stop(); return; } if (M.t > 3) { this.stop(); return; }
      const a = M.type === 'motor' ? (M.stuck ? Math.sin(M.t * 30) * 0.02 : Math.min(M.t * M.t * 5, M.turn) * M.rev) : Math.sin(Math.min(1, f) * Math.PI) * M.reach, pose = new Map(resolve(this.robot, { [M.id]: a }).map((I) => [I.key, I]));
      for (const o of this.body.children) { const I = o.userData.I, q = pose.get(I.key); if (!q) continue; let T = q.T; if (o.userData.plate && I.item.id === M.id) T = compose(q.T, motionOf(I.item, a)); o.matrix.copy(matrix(T)); o.matrixWorldNeedsUpdate = true; } return; }
    const hot = this.drag?.id || (!this.placing && this.handleAt()?.userData.id); this.hot = hot;
    for (const h of this.handles) { const u = h.userData, on = u.id === hot; if (u.kind === 'pull') { const w = new V().setFromMatrixPosition(h.matrixWorld), z = clamp(this.camera.position.distanceTo(w) / 3.6, 0.45, 1.4); h.scale.setScalar(on ? z * 1.35 : z); h.material.color.setHex(on ? 0xffffff : ORANGE); } else { u.ball.material.color.setHex(on ? 0xffffff : BLUE); u.line.material.color.setHex(on ? 0xffffff : BLUE); u.ball.scale.setScalar(on ? 1.35 : 1); } }
  }
}
const CONE = new THREE.ConeGeometry(0.034, 0.075, 14).translate(0, 0.0375, 0), BALL = new THREE.SphereGeometry(0.026, 16, 12);
const wheelSolids = new Map(); function solidWheel(p) { const k = `${p.r},${p.w}`; if (!wheelSolids.has(k)) { const n = 18, ring = (y) => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * p.r * 1.02, y, Math.sin((i / n) * Math.PI * 2) * p.r * 1.02]); wheelSolids.set(k, [ring(0.01), ring(p.w + 0.02)]); } return wheelSolids.get(k); }
