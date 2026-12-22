import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { plain } from '../tools/fights.mjs';
import { watch } from '../tools/hits.mjs';
await RAPIER.init();
test('a weapon that is seen cutting into the other robot also hits it, and hits only happen where something touches', () => {
  const list = plain(); for (const a of list) { const b = list.find((r) => r !== a), w = watch(a, b, 1, 8); assert.ok(w.hits > 3, `${a.name}: ${w.hits} hits`); assert.ok(w.passes <= 1, `${a.name}: ${w.passes} missed`); assert.ok(w.ghosts <= Math.max(1, w.hits * 0.1), `${a.name}: ${w.ghosts} ghosts`); assert.ok(Math.max(0, ...w.deep) < 0.13, `${a.name}: ${Math.max(...w.deep)}`); }
});
