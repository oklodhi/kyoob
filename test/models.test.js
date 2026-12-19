import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { ARCHETYPES, CREW_LOOKS, PUCHU_LOOK, guardLook, speciesModel } from '../src/models.js';
import { COMPANIONS } from '../src/data.js';
import { atlasHash, iconEntries } from '../src/icons3d.js';
import { sourceHash } from '../tools/source-hash.mjs';

// A part's box in model space (a rotated part gets the box around its corners).
const box = (p) => {
  if (!p.rot) return { min: p.pos.map((c, i) => c - p.size[i] / 2), max: p.pos.map((c, i) => c + p.size[i] / 2) };
  const b = new THREE.Box3(), e = new THREE.Euler(...p.rot), v = new THREE.Vector3();
  for (let i = 0; i < 8; i++) b.expandByPoint(v.set((i & 1 ? 0.5 : -0.5) * p.size[0], (i & 2 ? 0.5 : -0.5) * p.size[1], (i & 4 ? 0.5 : -0.5) * p.size[2]).applyEuler(e).add(new THREE.Vector3(...p.pos)));
  return { min: b.min.toArray(), max: b.max.toArray() };
};
const touch = (a, b, tol = 0.025) => [0, 1, 2].every((i) => a.min[i] <= b.max[i] + tol && b.min[i] <= a.max[i] + tol);
// Bipeds hold a tool in the right hand, so allow a small offset there.
const HANDED = new Set(['biped', 'puchu', 'guard']);

for (const [name, arch] of Object.entries(ARCHETYPES)) {
  test(`model ${name}: no loose parts`, () => {
    const parts = arch.parts.map((p) => ({ p, b: box(p) }));
    const seen = new Set([0]);
    const queue = [0];
    while (queue.length) {
      const i = queue.pop();
      parts.forEach((q, j) => { if (!seen.has(j) && touch(parts[i].b, q.b)) { seen.add(j); queue.push(j); } });
    }
    // Orbiting parts (sparks, rings) may float free; the model lists them.
    const loose = parts.filter((_, j) => !seen.has(j)).map((q) => q.p.name).filter((n) => !(arch.loose || []).includes(n));
    assert.deepEqual(loose, [], `loose parts: ${loose.join(', ')}`);
  });

  test(`model ${name}: unique part names, sane sizes`, () => {
    const names = arch.parts.map((p) => p.name);
    assert.equal(new Set(names).size, names.length, 'duplicate part names');
    for (const p of arch.parts) assert.ok(p.size.every((v) => v > 0.005 && v < 2), `${p.name} size ${p.size}`);
  });

  test(`model ${name}: centered left to right`, () => {
    let sum = 0, mass = 0;
    for (const p of arch.parts) { const m = p.size[0] * p.size[1] * p.size[2]; sum += p.pos[0] * m; mass += m; }
    assert.ok(Math.abs(sum / mass) < (HANDED.has(name) ? 0.06 : 0.03), `center x = ${(sum / mass).toFixed(3)}`);
  });

  if (!arch.float && !['heart', 'lantern', 'halo', 'dragon', 'skybird'].includes(name)) test(`model ${name}: grounded`, () => {
    const low = Math.min(...arch.parts.map((p) => box(p).min[1]));
    assert.ok(Math.abs(low) < 0.02, `lowest point y = ${low.toFixed(3)}`);
  });

  const eyes = arch.parts.filter((p) => /^eye[LR]?$/.test(p.name));
  if (eyes.length) test(`model ${name}: eyes sit on the surface of the face`, () => {
    for (const e of eyes) {
      const eb = box(e);
      // The eye lies on the front or a side face of a part that it touches (head, body, bulge).
      const faces = arch.parts.filter((p) => p !== e && !/^eye/.test(p.name) && touch(eb, box(p), 0.01));
      assert.ok(faces.length, `${e.name} touches nothing`);
      const onFace = (fb) => [0, 2].some((ax) => Math.abs(eb.min[ax] - fb.max[ax]) < 0.03 || Math.abs(eb.max[ax] - fb.min[ax]) < 0.03
        || (eb.min[ax] < fb.max[ax] && eb.max[ax] > fb.max[ax] - 0.01) || (eb.max[ax] > fb.min[ax] && eb.min[ax] < fb.min[ax] + 0.01));
      assert.ok(faces.some((f) => onFace(box(f))), `${e.name} is not on a face of ${faces.map((f) => f.name)}`);
    }
    if (eyes.length === 2) assert.ok(Math.abs(eyes[0].pos[0] + eyes[1].pos[0]) < 1e-6, 'eyes are symmetric');
  });
}

test('every companion species has its own model', () => {
  for (const c of COMPANIONS) assert.equal(speciesModel(c.name), `sp:${c.name}`, `${c.name} has no model`);
});

test('no two species share a silhouette (part list + proportions)', () => {
  const sig = (m) => m.parts.map((p) => p.size.map((v) => v.toFixed(2)).join('x')).sort().join('|');
  const seen = new Map();
  for (const c of COMPANIONS) {
    const s = sig(ARCHETYPES[speciesModel(c.name)]);
    assert.ok(!seen.has(s), `${c.name} has the same shape as ${seen.get(s)}`);
    seen.set(s, c.name);
  }
});

test('crew, puchu and guard looks point at real models', () => {
  for (const look of [...CREW_LOOKS, PUCHU_LOOK, guardLook(0), guardLook(8)]) assert.ok(ARCHETYPES[look.arch], look.arch);
  assert.notEqual(PUCHU_LOOK.arch, CREW_LOOKS[0].arch, 'the puchu has its own model (skirt, bow)');
  assert.ok(ARCHETYPES.puchu.parts.some((p) => p.name === 'skirt'), 'the puchu has a skirt');
});

// The frozen icons: the committed atlas must be baked from the current model sources.
test('icon atlas is baked from the current models (run: node tools/bake-icons.mjs)', () => {
  const index = JSON.parse(fs.readFileSync(new URL('../assets/icons/models.json', import.meta.url)));
  assert.equal(index.hash, atlasHash(), 'models, palettes or the icon studio changed: re-bake the icon atlas');
  assert.equal(index.sourceHash, sourceHash(), 'src/models.js or src/icons3d.js changed: re-bake the icon atlas (node tools/bake-icons.mjs)');
  assert.deepEqual(index.keys, iconEntries().map(([k]) => k), 'atlas cells do not match the icon list');
  const webp = fs.readFileSync(new URL('../assets/icons/models.webp', import.meta.url));
  assert.equal(webp.toString('ascii', 8, 12), 'WEBP');
});
