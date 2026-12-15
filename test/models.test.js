import test from 'node:test';
import assert from 'node:assert/strict';
import { ARCHETYPES } from '../src/models.js';

const box = (p) => ({
  min: p.pos.map((c, i) => c - p.size[i] / 2),
  max: p.pos.map((c, i) => c + p.size[i] / 2),
});
const touch = (a, b, tol = 0.025) => [0, 1, 2].every((i) => a.min[i] <= b.max[i] + tol && b.min[i] <= a.max[i] + tol);

// Floating effects have no ground and may stand alone.
const FLOATING = new Set(['heart', 'lantern', 'flyer', 'dragon', 'floater', 'voidEngine', 'swimmer', 'halo']);

for (const [name, arch] of Object.entries(ARCHETYPES)) {
  test(`model ${name}: no loose parts`, () => {
    const parts = arch.parts.map((p) => ({ p, b: box(p) }));
    const seen = new Set([0]);
    const queue = [0];
    while (queue.length) {
      const i = queue.pop();
      parts.forEach((q, j) => { if (!seen.has(j) && touch(parts[i].b, q.b)) { seen.add(j); queue.push(j); } });
    }
    const loose = parts.filter((_, j) => !seen.has(j)).map((q) => q.p.name);
    assert.deepEqual(loose, [], `loose parts: ${loose.join(', ')}`);
  });

  test(`model ${name}: centered left to right`, () => {
    let sum = 0, mass = 0;
    for (const p of arch.parts) { const m = p.size[0] * p.size[1] * p.size[2]; sum += p.pos[0] * m; mass += m; }
    // The biped holds its tool in the right hand, so allow a small offset there.
    assert.ok(Math.abs(sum / mass) < (name === 'biped' ? 0.06 : 0.03), `center x = ${(sum / mass).toFixed(3)}`);
  });

  if (!FLOATING.has(name)) test(`model ${name}: grounded`, () => {
    const low = Math.min(...arch.parts.map((p) => box(p).min[1]));
    assert.ok(Math.abs(low) < 0.02, `lowest point y = ${low.toFixed(3)}`);
  });

  const eyes = arch.parts.filter((p) => p.name.startsWith('eye'));
  if (eyes.length) test(`model ${name}: eyes sit on the front of the face`, () => {
    const head = ['head', 'body', 'core'].map((n) => arch.parts.find((p) => p.name === n)).find(Boolean);
    const hb = box(head);
    for (const e of eyes) {
      const eb = box(e);
      assert.ok(Math.abs(eb.min[2] - hb.max[2]) < 0.03 || (eb.min[2] < hb.max[2] && eb.max[2] > hb.max[2] - 0.01), `${e.name} z ${eb.min[2].toFixed(3)} vs face ${hb.max[2].toFixed(3)}`);
      assert.ok(eb.min[1] >= hb.min[1] - 0.01 && eb.max[1] <= hb.max[1] + 0.01, `${e.name} is inside the head height`);
      assert.ok(eb.min[0] >= hb.min[0] - 0.01 && eb.max[0] <= hb.max[0] + 0.01, `${e.name} is inside the head width`);
    }
    // Pairs of eyes mirror each other.
    if (eyes.length === 2) assert.ok(Math.abs(eyes[0].pos[0] + eyes[1].pos[0]) < 1e-6, 'eyes are symmetric');
  });
}
