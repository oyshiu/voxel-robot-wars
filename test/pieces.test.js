import test from 'node:test';
import assert from 'node:assert/strict';
import { roster, stock } from '../shapes/src/roster.js';
import { examples, frameRobot, weaponFor, attach, make, WEAPONS, TOP } from '../shapes/src/parts.js';
import { random } from '../shapes/src/geom.js';
import { newMatch, now, turns, pick, seen, free, report, leave, summary, robotOf, TEAM } from '../shapes/src/match.js';
import { bringTeam, choosePick, chance, kindOf } from '../shapes/src/coach.js';
import { PIECES, PRICE, CHOICES, piece, needsOf, needsOfStock, lacks, opens, newProgress, cleanProgress, settle, take, collection, names } from '../shapes/src/pieces.js';

const ALL = PIECES.map((p) => p.id), HOME = ['rb-tin-tiger', 'rb-thwack-badger', 'rb-shovel-shogun'], AWAY = ['rb-bull-blender', 'rb-grit-goblin', 'rb-forklift-fred'];
// a finished match without fights: who won, or who walked out
function ended(seed, { winner = 0, left = null, practice = false, away = AWAY } = {}) {
  const m = newMatch([{ name: 'A', robots: HOME.map(stock) }, { name: 'B', robots: away.map(stock) }], { seed, practice }); if (left !== null) { leave(m, left); return summary(m); }
  while (m.winner === null) { for (let t = turns(m); t.length; t = turns(m)) pick(m, t[0], free(m, t[0])[0].id); report(m, { winner, how: 'broke', time: 5, health: [1, 1] }); } return summary(m);
}
const memory = (text = null) => ({ text, read() { return this.text; }, write(t) { this.text = t; } });

test('a new player can build: the example robots and four kinds of ready-built robot need nothing', () => {
  for (const r of examples()) assert.deepEqual(needsOf(r), [], r.name); const mine = roster.filter((q) => !needsOfStock(q.id).length);
  assert.ok(mine.length >= 6, `${mine.length}`); assert.ok(new Set(mine.filter((q) => !q.silly).map((q) => q.kind)).size > TEAM);
});
test('every ready-made weapon and special part asks for its own piece and nothing else', () => {
  const free = ['lifter', 'hammer', 'spinner', 'saw'];
  for (const k of Object.keys(WEAPONS)) { const r = frameRobot('low', k), at = { s: 0, f: TOP, u: 0, v: 0 }; attach(r, weaponFor(r, k, at), r.items[0].id, at); assert.deepEqual(needsOf(r), free.includes(k) ? [] : [k]); }
  for (const p of PIECES) { assert.ok(needsOf({ items: p.show() }).includes(p.id), p.id); assert.ok(p.name && p.note, p.id); }
  const r = frameRobot('low'); r.items[0].mat = 'titanium'; assert.deepEqual(needsOf(r), ['titanium']); r.items.find((i) => i.type === 'wheel').p.r = 0.3; assert.deepEqual(needsOf(r), ['bigwheels', 'titanium']); assert.deepEqual(lacks(r, ['titanium']), ['bigwheels']);
  attach(r, [make('spike', { mat: 'hard' })], r.items[0].id, { s: 0, f: TOP, u: 0, v: 0 }); assert.ok(needsOf(r).includes('hard')); assert.equal(names(['drum', 'tracks']), 'drum and tracks');
});
test('with every piece all ready-built robots are free, and a card says what it opens', () => {
  for (const q of roster) assert.deepEqual(lacks(q.build(), ALL), []); assert.deepEqual(opens('drum', []), ['Bull Blender', 'Cement Mixer']); assert.deepEqual(opens('tracks', []), []); assert.deepEqual(opens('tracks', ['grabber']), ['Claw Machine']);
});

test('a won match gives a choice of pieces, a lost one half, walking out and practice nothing', () => {
  const start = newProgress(), won = settle(start, ended(1)); assert.equal(won.gain, PRICE); assert.equal(won.progress.offer.length, CHOICES); assert.equal(new Set(won.progress.offer).size, CHOICES); assert.equal(won.progress.points, 0);
  const lost = settle(start, ended(2, { winner: 1 })); assert.equal(lost.progress.offer, null); assert.equal(lost.progress.points, 1); const twice = settle(lost.progress, ended(3, { winner: 1 })); assert.ok(twice.progress.offer); assert.equal(twice.progress.points, 0);
  assert.deepEqual(settle(start, ended(4, { left: 0 })), { progress: start, gain: 0 }); assert.equal(settle(start, ended(4, { left: 1 })).gain, PRICE); assert.deepEqual(settle(start, ended(5, { practice: true })), { progress: start, gain: 0 });
  assert.equal(settle(start, ended(1), 1).gain, 1); // seen from the other side it was a loss
});
test('the same match pays once and always offers the same, starting with what the other side fought with', () => {
  const r = ended(9), a = settle(newProgress(), r); assert.deepEqual(a, settle(newProgress(), r)); assert.equal(settle(a.progress, r).gain, 0); assert.equal(a.progress.offer[0], 'drum');
  for (let s = 0; s < 30; s++) assert.ok(piece(settle(newProgress(), ended(s, { away: HOME })).progress.offer[0]).weapon); // otherwise a weapon comes first
});
test('taking pieces: only what is on offer, points wait while a choice is open, and it ends with all of them', () => {
  let p = settle(newProgress(), ended(1)).progress; assert.throws(() => take(p, ALL.find((id) => !p.offer.includes(id)))); const open = p.offer; p = settle(p, ended(2)).progress; assert.deepEqual(p.offer, open); assert.equal(p.points, PRICE);
  p = take(p, open[0]); assert.deepEqual(p.owned, [open[0]]); assert.ok(p.offer && !p.offer.includes(open[0])); assert.equal(p.points, 0);
  for (let s = 3; p.owned.length < ALL.length; s++) { assert.ok(s < 40); if (!p.offer) p = settle(p, ended(s)).progress; p = take(p, p.offer.at(-1)); } assert.equal(p.offer, null); const q = settle(p, ended(90)).progress; assert.deepEqual([q.offer, q.points], [null, 0]);
});
test('robots saved before there were pieces stay usable, and progress is kept', () => {
  const old = [...examples(), stock('rb-claw-machine')], store = memory(), bag = collection(store, () => old); for (const r of old) assert.equal(bag.why(r), null); assert.deepEqual([...bag.owned].sort(), ['grabber', 'tracks']); assert.match(bag.why(stock('rb-bull-blender')), /not earned yet: drum$/);
  bag.finish(ended(1)); bag.take(bag.offer[0]); const again = collection(store, () => { throw new Error('asked twice'); }); assert.deepEqual([...again.owned].sort(), [...bag.owned].sort()); assert.equal(again.owned.length, 3); assert.equal(again.started, true);
  const fresh = memory(), first = collection(fresh, () => []); assert.deepEqual(first.owned, []); assert.deepEqual(collection(fresh, () => old).owned, []); // built later: that has to be earned
});
test('two tabs do not undo each other, and broken or blocked storage does not stop the game', () => {
  const store = memory(), a = collection(store, () => []), b = collection(store, () => []); a.finish(ended(1)); a.take(a.offer[0]); b.finish(ended(2)); assert.equal(b.owned.length, 1); a.take('nonsense'); assert.equal(a.owned.length, 1);
  assert.deepEqual(collection(memory('{oops'), () => [stock('rb-pop-toad')]).owned, ['flipper']); const none = { read() { throw new Error('no'); }, write() { throw new Error('no'); } }, c = collection(none, () => []); c.finish(ended(1)); c.take(c.offer[0]); assert.equal(c.owned.length, 1);
  assert.equal(cleanProgress(null), null); assert.deepEqual(cleanProgress({ owned: ['drum', 'laser', 'drum'], offer: ['drum', 'x'], points: -4 }), { v: 1, owned: ['drum'], gifts: [], points: 0, offer: null, last: null });
});

test('the computer keeps to the pieces of the player, plus one robot to win something from', () => {
  const rnd = random(4); for (const owned of [[], ['drum'], ['tracks'], ['flipper', 'hard'], ALL]) for (const guest of [false, true]) for (let n = 0; n < 12; n++) {
    const t = bringTeam(rnd, null, { owned, guest }), extra = t.map((r) => lacks(r, owned).length); assert.equal(new Set(t.map(kindOf)).size, TEAM); assert.equal(extra.reduce((a, b) => a + b, 0), guest && owned !== ALL ? 1 : 0, `${owned} ${t.map((r) => r.name)}`);
  }
});
test('a good team of starter robots can beat the computer from the first match on', () => {
  const rnd = random(6), N = 160; for (const guest of [false, true]) { let wins = 0; for (let n = 0; n < N; n++) {
    const m = newMatch([{ name: 'a', robots: HOME.map(stock) }, { name: 'b', robots: bringTeam(rnd, null, { owned: [], guest }) }], { seed: n });
    while (m.winner === null) { for (let t = turns(m); t.length; t = turns(m)) for (const s of t) pick(m, s, choosePick(seen(m, s), s, rnd)); const [a, b] = now(m).picks.map((id, s) => robotOf(m, s, id)); report(m, { winner: rnd() < chance(a, b) ? 0 : 1, how: 'broke', time: 1, health: [1, 1] }); }
    wins += m.winner === 0; } assert.ok(wins / N > 0.3, `${wins} of ${N}`); }
});
