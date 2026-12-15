// Kyoob: world generation. Pure and deterministic. No page access.
import { GAME, WORLD_GEN as WG, CHESTS } from './content.js';
import { MATERIALS, MAT, FAMILIES, BIOMES, STRUCTURES } from './data.js';
import { makeRng } from './rng.js';

// Faces: 0 -x, 1 +x, 2 -y, 3 +y, 4 -z, 5 +z. axis = normal axis, sign = outward.
export const FACES = [
  { axis: 0, sign: -1, u: 1, v: 2 }, { axis: 0, sign: 1, u: 1, v: 2 },
  { axis: 1, sign: -1, u: 0, v: 2 }, { axis: 1, sign: 1, u: 0, v: 2 },
  { axis: 2, sign: -1, u: 0, v: 1 }, { axis: 2, sign: 1, u: 0, v: 1 },
];
export const NEIGHBORS6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

export function blockScale(worldNumber, family) {
  return Math.pow(GAME.worldGrowth, worldNumber - 1) * Math.pow(GAME.tierGrowth, family);
}

export function isDiggable(t) {
  const m = MATERIALS[t];
  return !m.air && !m.core;
}

export function generateWorld(seed, worldNumber, biomeId) {
  const P = GAME.planet, m = GAME.margin, G = P + 2 * m, N = G * G * G;
  const biome = BIOMES[biomeId];
  const fam = FAMILIES[biome.family];
  const rng = makeRng(`${seed}:gen:${worldNumber}`);
  const type = new Uint8Array(N);
  const cave = new Uint8Array(N);
  const struct = new Int16Array(N).fill(-1);
  const idx = (x, y, z) => x + G * (y + G * z);
  const inGrid = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < G && y < G && z < G;
  const lo = m, hi = m + P - 1;
  const depthOf = (x, y, z) => Math.min(x - lo, hi - x, y - lo, hi - y, z - lo, hi - z);

  // Face coordinates to grid: h = 0 is the surface block, h > 0 is outside, h < 0 is inside.
  const facePos = (f, u, v, h) => {
    const F = FACES[f];
    const p = [0, 0, 0];
    p[F.axis] = (F.sign < 0 ? lo : hi) + F.sign * h;
    p[F.u] = lo + u;
    p[F.v] = lo + v;
    return p;
  };

  // 1. Layers by depth.
  const top = MAT[biome.top], soil = MAT[fam.soil], stone = MAT[fam.stone], deep = MAT[fam.deep];
  const ores = fam.ores.map((o) => MAT[o]);
  const gemMat = MAT[fam.gem || 'emerald'];
  for (let z = lo; z <= hi; z++) for (let y = lo; y <= hi; y++) for (let x = lo; x <= hi; x++) {
    const d = depthOf(x, y, z);
    let t;
    if (d >= GAME.coreDepth) t = MAT.core;
    else if (d === 0) t = top;
    else if (d <= WG.soilDepth) t = soil;
    else {
      t = d >= WG.deepDepth ? deep : stone;
      const r = rng();
      if (r < WG.gemRate) t = gemMat;
      else if (r < WG.gemRate + WG.oreRate) {
        // Deeper cells get the later ores in the family list.
        const k = Math.min(ores.length - 1, Math.floor((d / GAME.coreDepth) * ores.length + rng() * 0.8));
        t = ores[k];
      }
    }
    type[idx(x, y, z)] = t;
  }

  // 2. Caves: worm tunnels, caverns and pockets. They stay hidden until a dig opens them.
  const carve = (cx, cy, cz, r) => {
    const R = Math.ceil(r);
    for (let dz = -R; dz <= R; dz++) for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      if (dx * dx + dy * dy + dz * dz > r * r) continue;
      const x = Math.round(cx + dx), y = Math.round(cy + dy), z = Math.round(cz + dz);
      if (!inGrid(x, y, z)) continue;
      const d = depthOf(x, y, z);
      if (d < 2 || d >= GAME.coreDepth - 1) continue;
      const i = idx(x, y, z);
      type[i] = 0; cave[i] = 1;
    }
  };
  const randInner = (minD, maxD) => {
    for (let k = 0; k < 50; k++) {
      const x = rng.int(lo, hi), y = rng.int(lo, hi), z = rng.int(lo, hi);
      const d = depthOf(x, y, z);
      if (d >= minD && d <= maxD) return [x, y, z];
    }
    return [lo + 3, lo + 3, lo + 3];
  };
  const worms = rng.int(WG.worms[0], WG.worms[1]);
  for (let w = 0; w < worms; w++) {
    let [x, y, z] = randInner(3, 10);
    let dx = rng() - 0.5, dy = rng() - 0.5, dz = rng() - 0.5;
    const steps = rng.int(WG.wormSteps[0], WG.wormSteps[1]);
    for (let s = 0; s < steps; s++) {
      carve(x, y, z, 1.1);
      dx += (rng() - 0.5) * 0.6; dy += (rng() - 0.5) * 0.6; dz += (rng() - 0.5) * 0.6;
      const L = Math.hypot(dx, dy, dz) || 1;
      x += dx / L; y += dy / L; z += dz / L;
    }
  }
  const caverns = rng.int(WG.caverns[0], WG.caverns[1]);
  for (let c = 0; c < caverns; c++) {
    const [x, y, z] = randInner(5, 10);
    carve(x, y, z, WG.cavernRadius[0] + rng() * (WG.cavernRadius[1] - WG.cavernRadius[0]));
  }
  for (let z = lo; z <= hi; z++) for (let y = lo; y <= hi; y++) for (let x = lo; x <= hi; x++) {
    const d = depthOf(x, y, z);
    if (d >= 2 && d <= 6 && rng() < WG.pocketRate) { const i = idx(x, y, z); type[i] = 0; cave[i] = 1; }
  }

  // 3. Surface work per face: pits with liquid, trees, structures.
  // used marks face cells (u,v) that already hold something.
  const liquid = MAT[fam.liquid];
  const structures = [];
  for (let f = 0; f < 6; f++) {
    const used = new Uint8Array(P * P);
    const free = (u0, v0, w, d, pad = 1) => {
      for (let u = u0 - pad; u < u0 + w + pad; u++) for (let v = v0 - pad; v < v0 + d + pad; v++) {
        if (u < 2 || v < 2 || u > P - 3 || v > P - 3) return false;
        if (used[u * P + v]) return false;
      }
      return true;
    };
    const mark = (u0, v0, w, d) => {
      for (let u = u0; u < u0 + w; u++) for (let v = v0; v < v0 + d; v++) used[u * P + v] = 1;
    };
    // Pits
    const pits = rng.int(WG.pitsPerFace[0], WG.pitsPerFace[1]);
    for (let p = 0; p < pits; p++) {
      const r = rng.int(WG.pitRadius[0], WG.pitRadius[1]);
      const cu = rng.int(4, P - 5), cv = rng.int(4, P - 5);
      if (!free(cu - r, cv - r, 2 * r + 1, 2 * r + 1, 0)) continue;
      mark(cu - r, cv - r, 2 * r + 1, 2 * r + 1);
      const depth = rng.int(1, 2);
      for (let u = cu - r; u <= cu + r; u++) for (let v = cv - r; v <= cv + r; v++) {
        if ((u - cu) ** 2 + (v - cv) ** 2 > r * r + 0.5) continue;
        for (let h = 0; h > -depth; h--) {
          const [x, y, z] = facePos(f, u, v, h);
          const i = idx(x, y, z);
          if (type[i] !== MAT.core) { type[i] = liquid; cave[i] = 0; }
        }
      }
    }
    // Structures
    const nStruct = rng.int(WG.structuresPerFace[0], WG.structuresPerFace[1]);
    for (let s = 0; s < nStruct; s++) {
      const tpl = STRUCTURES[rng.weighted([3, 3, 2, 1, 1])];
      if (tpl.h > m - 1) continue;
      let placed = false;
      for (let tries = 0; tries < 20 && !placed; tries++) {
        const u0 = rng.int(2, P - 3 - tpl.w), v0 = rng.int(2, P - 3 - tpl.d);
        if (!free(u0, v0, tpl.w, tpl.d)) continue;
        mark(u0, v0, tpl.w, tpl.d);
        const sid = structures.length;
        const rec = { id: sid, kind: tpl.kind, tpl: tpl.id, face: f, u0, v0, cells: [], room: [], hollow: tpl.hollow };
        const wall = MAT[fam.wall], wood = MAT[fam.wood];
        const doorU = u0 + Math.floor(tpl.w / 2);
        for (let h = 1; h <= tpl.h; h++) for (let u = u0; u < u0 + tpl.w; u++) for (let v = v0; v < v0 + tpl.d; v++) {
          const edge = u === u0 || v === v0 || u === u0 + tpl.w - 1 || v === v0 + tpl.d - 1;
          const roof = h === tpl.h;
          const [x, y, z] = facePos(f, u, v, h);
          const i = idx(x, y, z);
          if (tpl.hollow && !edge && !roof) { rec.room.push(i); continue; }
          if (tpl.hollow && h === 1 && u === doorU && v === v0) { rec.room.push(i); continue; } // door
          type[i] = roof ? wood : wall;
          struct[i] = sid;
          rec.cells.push(i);
        }
        structures.push(rec);
        placed = true;
      }
    }
    // Trees (logs and leaves, or stems and caps in the hot families)
    if (biome.family <= 6) {
      const trees = rng.int(WG.treesPerFace[0], WG.treesPerFace[1]);
      const capMat = biome.family >= 5 ? MAT.mushroom : MAT.leaves;
      for (let t = 0; t < trees; t++) {
        const u = rng.int(3, P - 4), v = rng.int(3, P - 4);
        if (!free(u - 1, v - 1, 3, 3, 0)) continue;
        mark(u - 1, v - 1, 3, 3);
        const H = rng.int(2, 4);
        for (let h = 1; h <= H; h++) { const [x, y, z] = facePos(f, u, v, h); type[idx(x, y, z)] = MAT.log; }
        for (let du = -1; du <= 1; du++) for (let dv = -1; dv <= 1; dv++) for (let dh = 0; dh <= 1; dh++) {
          if (dh === 1 && (du || dv) && rng() < 0.5) continue;
          const [x, y, z] = facePos(f, u + du, v + dv, H + 1 + dh);
          if (!inGrid(x, y, z)) continue;
          const i = idx(x, y, z);
          if (type[i] === 0) type[i] = capMat;
        }
      }
    }
  }

  // 4. Chests: hidden inside blocks. They open when their block breaks.
  const chests = [];
  const nChests = rng.int(CHESTS.perWorld[0], CHESTS.perWorld[1]);
  const scen = CHESTS.scenarios.map((s) => s.weight);
  for (let c = 0; c < nChests; c++) {
    let cell = -1;
    for (let tries = 0; tries < 60 && cell < 0; tries++) {
      let x, y, z;
      if (rng() < CHESTS.surfaceShare) {
        const f = rng.int(0, 5);
        [x, y, z] = facePos(f, rng.int(2, P - 3), rng.int(2, P - 3), 0);
      } else {
        [x, y, z] = randInner(2, 9);
      }
      const i = idx(x, y, z);
      if (isDiggable(type[i]) && !MATERIALS[type[i]].liquid && struct[i] < 0 && !chests.some((k) => k.cell === i)) cell = i;
    }
    if (cell >= 0) chests.push({ cell, scenario: CHESTS.scenarios[rng.weighted(scen)].id, opened: false });
  }

  // 5. Hit points. hp is the remaining scaled hit points of each block.
  const scale = blockScale(worldNumber, biome.family);
  const hp = new Float32Array(N);
  let totalHp = 0, blockCount = 0;
  for (let i = 0; i < N; i++) {
    const t = type[i];
    if (!isDiggable(t)) continue;
    hp[i] = MATERIALS[t].hp * scale;
    totalHp += hp[i];
    blockCount++;
  }

  // 6. Reach: air connected to the outside of the grid. Caves stay unreached.
  const reach = new Uint8Array(N);
  const queue = new Int32Array(N);
  let qh = 0, qt = 0;
  for (let z = 0; z < G; z++) for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    if (x && y && z && x < G - 1 && y < G - 1 && z < G - 1) continue;
    const i = idx(x, y, z);
    if (type[i] === 0 && !reach[i]) { reach[i] = 1; queue[qt++] = i; }
  }
  const world = { seed, worldNumber, biomeId, family: biome.family, P, m, G, N, type, hp, cave, struct, reach,
    structures, chests, totalHp, blockCount, scale };
  floodReach(world, queue, qh, qt);
  return world;
}

// Flood reach through air from the cells in queue[qh..qt).
export function floodReach(world, queue, qh, qt, opened) {
  const { G, type, reach, cave } = world;
  while (qh < qt) {
    const i = queue[qh++];
    const x = i % G, y = ((i / G) | 0) % G, z = (i / (G * G)) | 0;
    for (const [dx, dy, dz] of NEIGHBORS6) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (nx < 0 || ny < 0 || nz < 0 || nx >= G || ny >= G || nz >= G) continue;
      const j = nx + G * (ny + G * nz);
      if (reach[j] || type[j] !== 0) continue;
      reach[j] = 1;
      if (cave[j] && opened) opened.push(j);
      queue[qt++] = j;
    }
  }
  return qt;
}

export function coords(world, i) {
  const G = world.G;
  return [i % G, ((i / G) | 0) % G, (i / (G * G)) | 0];
}
