// X3: a visiting dragon never flies into blocks (design-r7 item 14; QA: at the old fixed low
// altitude its body hit blocks on about 9% of low flight paths). Over generated worlds of every
// biome, random great circles flown at the lowest altitude (DRAGON_LOW over the core, raised where
// flight.js dragonFloor says): every part box of the real dragon model (models.js, drawn
// DRAGON_SCALE big, its up along the line from the planet center, as life.js draws it), with the
// wings, head and tail at their animation extremes, is sampled on a grid; no sample may lie in a
// block. The same check without the floor must find hits, so the check can see a clip.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { generateWorld } from '../src/world.js';
import { BIOMES } from '../src/data.js';
import { GAME } from '../src/content.js';
import { resolveModel, baseMatrix } from '../src/models.js';
import { cubeDist } from '../src/render.js';
import { makeRng } from '../src/rng.js';
import { DRAGON_LOW, DRAGON_SCALE, dragonFloor, floorAt } from '../src/flight.js';

const WORLDS = 20, CIRCLES = 4, STEPS = 512, GRID = 3;
const half = GAME.planet / 2;

// The dragon's body in model space at animation extremes (models.js animAngle: wings swing
// +-0.7 about z, the tail +-0.5 about y, the head +-0.25 about y and +-0.08 about x).
const model = resolveModel('dragon');
const ANGLES = {
  wingL: [[0, 0, 0.7], [0, 0, -0.7]], wingR: [[0, 0, -0.7], [0, 0, 0.7]],
  tail: [[0, 0.5, 0], [0, -0.5, 0]], head: [[0.08, 0.25, 0], [-0.08, -0.25, 0]],
};
const bodyPoints = [];
for (let pose = 0; pose < 2; pose++) for (const part of model.parts) {
  const m = part.mat.clone(), ang = ANGLES[part.anim];
  if (ang) {
    const [px, py, pz] = part.pivot, q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...ang[pose]));
    m.premultiply(new THREE.Matrix4().makeTranslation(px, py, pz).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(-px, -py, -pz)));
  }
  m.premultiply(new THREE.Matrix4().makeScale(...Array(3).fill(model.scale * DRAGON_SCALE)));
  for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) for (let k = 0; k < GRID; k++) {
    const f = (n) => n / (GRID - 1) - 0.5;
    bodyPoints.push(new THREE.Vector3(f(i) * part.size[0], f(j) * part.size[1], f(k) * part.size[2]).applyMatrix4(m));
  }
}

// Body samples inside blocks with the dragon at distance L along up (forward fw).
function hits(w, up, fw, L, base, p) {
  const G = w.G, h = G / 2;
  baseMatrix(base, up.clone().multiplyScalar(L), up, fw);
  let n = 0;
  for (const b of bodyPoints) {
    p.copy(b).applyMatrix4(base);
    const x = Math.floor(p.x + h), y = Math.floor(p.y + h), z = Math.floor(p.z + h);
    if (x < 0 || y < 0 || z < 0 || x >= G || y >= G || z >= G) continue;
    if (w.type[x + G * (y + G * z)] !== 0) n++;
  }
  return n;
}

test('dragon: no part of its body enters a block on low flight paths over generated worlds', () => {
  const rng = makeRng('x3-dragon-paths');
  const base = new THREE.Matrix4(), p = new THREE.Vector3(), up = new THREE.Vector3(), fw = new THREE.Vector3();
  let paths = 0, clipped = 0, rawPaths = 0, maxLift = 0;
  for (let k = 0; k < WORLDS; k++) {
    const w = generateWorld('x3-dragon-' + k, 1 + k * 3, k % BIOMES.length);
    for (let c = 0; c < CIRCLES; c++) {
      const dir = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).normalize();
      const axis = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
      axis.addScaledVector(dir, -axis.dot(dir)).normalize();
      const floor = dragonFloor(w, dir, axis);
      let bad = 0, raw = 0;
      for (let s = 0; s < STEPS; s++) {
        const ang = (s / STEPS) * 2 * Math.PI;
        up.copy(dir).applyAxisAngle(axis, ang).normalize();
        fw.crossVectors(axis, up);
        const low = cubeDist(up, half) + DRAGON_LOW, L = Math.max(low, floorAt(floor, ang));
        maxLift = Math.max(maxLift, L - low);
        bad += hits(w, up, fw, L, base, p);
        raw += hits(w, up, fw, low, base, p);
      }
      paths++;
      if (bad) clipped++;
      if (raw) rawPaths++;
    }
  }
  console.log(`paths ${paths}, clipped ${clipped}, clipped without the floor ${rawPaths}, most lift ${maxLift.toFixed(1)}`);
  assert.ok(rawPaths > 0, `the check sees clipping at the fixed low altitude (paths ${paths}, clipped without the floor ${rawPaths})`);
  assert.equal(clipped, 0, `flight paths whose body enters a block: ${clipped} of ${paths} (without the floor: ${rawPaths}; most lift ${maxLift.toFixed(1)})`);
});
