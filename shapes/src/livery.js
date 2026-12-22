// Each robot's colours: a main colour, a trim colour and a pattern. Looks only: nothing here changes weight or strength.
// A robot without its own `livery` gets a preset picked from its id, so it keeps the same colours every time.
export const PATTERNS = ['plain', 'stripes', 'hazard', 'flash', 'checker'];
export const LIVERIES = [
  { name: 'Tangerine', main: 0xff7a1a, trim: 0x2a2e38, pattern: 'stripes' },
  { name: 'Sky', main: 0x1f8fff, trim: 0xffd21f, pattern: 'flash' },
  { name: 'Meadow', main: 0x2fb457, trim: 0xf4f4ee, pattern: 'stripes' },
  { name: 'Fire engine', main: 0xe8382f, trim: 0xffd21f, pattern: 'hazard' },
  { name: 'Grape', main: 0x8b4fe0, trim: 0x5ff0c8, pattern: 'checker' },
  { name: 'Digger', main: 0xffc61a, trim: 0x23262e, pattern: 'hazard' },
  { name: 'Lagoon', main: 0x14b8b0, trim: 0xff5d8f, pattern: 'flash' },
  { name: 'Snow', main: 0xeceef2, trim: 0xe8382f, pattern: 'stripes' },
  { name: 'Night', main: 0x39404f, trim: 0xa8e62a, pattern: 'flash' },
  { name: 'Bubblegum', main: 0xff5fa2, trim: 0x4a3578, pattern: 'checker' },
];
const EXAMPLES = { 'ex-scoop': 0, 'ex-whirl': 1, 'ex-knocker': 2, 'ex-buzz': 3 };
const hex = (v) => Number.isInteger(v) && v >= 0 && v <= 0xffffff;
// a saved livery, or nothing if it is not a whole one
export const cleanLivery = (l) => (l && hex(l.main) && hex(l.trim) && PATTERNS.includes(l.pattern) ? { main: l.main, trim: l.trim, pattern: l.pattern } : undefined);
export function liveryOf(r) {
  const own = cleanLivery(r.livery); if (own) return own;
  let h = 0; for (const c of String(r.id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return LIVERIES[EXAMPLES[r.id] ?? h % LIVERIES.length];
}
const BODY = ['frame', 'plate', 'block', 'dome', 'shell'];
// what a solid of this item is painted; a colour chosen for the part itself always wins
export function colourOf(l, item, solid, fallback) {
  if (solid.mat) return solid.color;
  if (item.paint != null) return item.paint;
  if (item.mat !== 'rubber' && BODY.includes(item.type)) return l.main;
  if (item.type === 'arm' && item.mat !== 'rubber') return l.trim;
  return solid.color ?? fallback;
}
export const patternOf = (l, item) => (BODY.includes(item.type) && item.mat !== 'rubber' ? l.pattern : 'plain');
// paints the version of a robot the arena uses (see toDef)
export function dress(def, r) {
  const l = liveryOf(r), items = [...r.items].sort((a, b) => b.id.length - a.id.length), itemOf = (key) => items.find((i) => key.startsWith(i.id));
  for (const p of def.parts) {
    const item = itemOf(p.key); if (!item) continue;
    const accent = /\/p\d+$/.test(p.key); // the coloured pin or cap of a motor or hinge
    p.color = accent ? l.trim : colourOf(l, item, p.name === 'Tooth' || p.name === 'Track' ? { mat: p.mat, color: p.color } : {}, p.color); p.trim = l.trim; p.pattern = patternOf(l, item);
  }
  for (const w of def.wheels) { const item = itemOf(w.key); if (item && item.paint == null) w.color = l.trim; }
  return def;
}
