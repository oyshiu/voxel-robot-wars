// Turns robots into a short text that can be kept anywhere or sent to someone, and back again.
import { TYPES, ACTS, moveOf, KEYS, PAINTS, make, stamp, uid, resolve, solidsOf } from './parts.js';
import { MATERIALS } from './materials.js';
import { cleanLivery } from './livery.js';
import { cleanArena } from './traps.js';

const HEAD = 'ROBOT1.', PLAIN = 'ROBOT0.', MOST = 400000, PARTS = 300, COPIES = 800;
const through = async (bytes, stream, cap = Infinity) => {
  const out = [], r = new Blob([bytes]).stream().pipeThrough(stream).getReader(); let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; if ((n += value.length) > cap) { await r.cancel(); throw new Error('too big'); } out.push(value); }
  return new Uint8Array(await new Blob(out).arrayBuffer());
};
const toText = (b) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const toBytes = (t) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function pack(robots) {
  const slim = robots.map((r) => { const n = new Map(r.items.map((i, k) => [i.id, k])); return { n: r.name, c: r.livery, i: r.items.map(({ id, on, ...i }) => ({ ...i, on: n.get(on) ?? null })) }; }), raw = new TextEncoder().encode(JSON.stringify(slim));
  return typeof CompressionStream === 'undefined' ? PLAIN + toText(raw) : HEAD + toText(await through(raw, new CompressionStream('deflate-raw')));
}
// Finds the code in a pasted message. A chat may have broken it into lines, so first everything after the start counts as code; if that does not work out, it ends at the first space or line break
async function dig(text, start, read) {
  const s = String(text); let err; if (s.length > MOST) throw new Error('too long');
  for (const t of [s.replace(/\s+/g, ''), ...(s.match(new RegExp(`${start}[01]\\.\\S*`, 'g')) || []).slice(0, 5)]) try { return await read(t); } catch (e) { err = e; } throw err;
}
// arenas travel the same way, one at a time
export async function packArena({ name, traps }) { const raw = new TextEncoder().encode(JSON.stringify({ name, traps })); return typeof CompressionStream === 'undefined' ? `ARENA0.${toText(raw)}` : `ARENA1.${toText(await through(raw, new CompressionStream('deflate-raw')))}`; }
export const unpackArena = (text) => dig(text, 'ARENA', readArena);
async function readArena(t) {
  const at = t.search(/ARENA[01]\./); if (at < 0 || t.length > MOST) throw new Error('not an arena code');
  const body = toBytes(t.slice(at + 7).match(/^[\w-]*/)[0]), a = cleanArena(JSON.parse(new TextDecoder().decode(t[at + 5] === '1' ? await through(body, new DecompressionStream('deflate-raw'), MOST) : body))); if (!a) throw new Error('no arena in it'); return cleanArena({ ...a, id: null });
}
// Nothing in a code is trusted: every number is brought back into its range and unknown parts are left out
export const unpack = (text) => dig(text, 'ROBOT', readRobots);
async function readRobots(t) {
  const at = t.search(/ROBOT[01]\./); if (at < 0 || t.length > MOST) throw new Error('not a robot code');
  const body = toBytes(t.slice(at + HEAD.length).match(/^[\w-]*/)[0]), raw = t.startsWith(HEAD, at) ? await through(body, new DecompressionStream('deflate-raw'), MOST * 10) : body;
  const list = JSON.parse(new TextDecoder().decode(raw)), robots = (Array.isArray(list) ? list : []).slice(0, 100).map(clean).filter(Boolean); if (!robots.length) throw new Error('no robots in it'); return robots;
}
const PLACE = [['s', 0, 20, 1], ['f', 0, 60, 1], ['u', -1, 1], ['v', -1, 1], ['x', -2, 2], ['z', -2, 2]];
const num = (v, a, b, or) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : or);
function clean(o) {
  if (!Array.isArray(o?.i) || o.i[0]?.type !== 'frame') return null; const made = [], items = [], times = []; // times: how often a part shows up, counting copies of what it sits on
  o.i.slice(0, PARTS).forEach((i, k) => {
    const t = i && Object.hasOwn(TYPES, i.type) && TYPES[i.type], on = k ? made[i?.on] : null; if (!t || (k && (!on || i.type === 'frame'))) return;
    const p = {}; for (const q in t.params) p[q] = num(i.p?.[q], t.params[q][1], t.params[q][2], t.params[q][0]); if ('teeth' in p) p.teeth = Math.round(p.teeth);
    const x = { p, on: on?.id ?? null, spin: num(i.spin, -180, 180, 0), tilt: num(i.tilt, -90, 90, 0), mat: Object.hasOwn(MATERIALS, i.mat) ? i.mat : t.mat, paint: PAINTS.includes(i.paint) ? i.paint : null }; if ('mirror' in i) x.mirror = !!i.mirror; if ('copies' in i) x.copies = Math.round(num(i.copies, 1, 4, 1));
    x.at = {}; for (const [q, a, b, whole] of on ? PLACE : []) if (q in Object(i.at)) { const v = num(i.at[q], a, b, 0); x.at[q] = whole ? Math.round(v) : v; }
    if (t.floor) x.floor = !!i.floor; if (t.axis) x.key = Object.hasOwn(KEYS, i.key) ? i.key : 'Space'; if (t.move === 'motor') { x.speed = num(i.speed, 20, 100, 100); x.rev = !!i.rev; } if (i.type === 'hinge') { x.max = num(i.max, 20, 180, make('hinge').max); if (Object.hasOwn(ACTS, i.act) && i.act !== 'swing') x.act = i.act; }
    times[k] = (k ? times[i.on] : 1) * (x.copies || 1) * (x.mirror ? 2 : 1); items.push((made[k] = make(i.type, x)));
  });
  if (times.reduce((a, b) => a + b, 0) > COPIES) return null;
  const r = { v: 1, id: uid(), name: (typeof o.n === 'string' && o.n.trim().slice(0, 24)) || 'Robot', items: stamp(items), ...(cleanLivery(o.c) && { livery: cleanLivery(o.c) }) };
  try { for (const I of resolve(r)) solidsOf(I.item, I.T0); } catch { return null; } return r;
}
