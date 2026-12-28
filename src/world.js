// Kyoob: world generation. Pure and deterministic. No page access.
import { GAME, WORLD_GEN as WG, CHESTS, TOOLS } from './content.js';
import { MATERIALS, MAT, FAMILIES, BIOMES, STRUCTURES } from './data.js';
import { makeRng } from './rng.js';

// Faces: 0 -x, 1 +x, 2 -y, 3 +y, 4 -z, 5 +z. axis = normal axis, sign = outward.
export const FACES = [
  { axis: 0, sign: -1, u: 1, v: 2 }, { axis: 0, sign: 1, u: 1, v: 2 },
  { axis: 1, sign: -1, u: 0, v: 2 }, { axis: 1, sign: 1, u: 0, v: 2 },
  { axis: 2, sign: -1, u: 0, v: 1 }, { axis: 2, sign: 1, u: 0, v: 1 },
];
export const NEIGHBORS6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

// Block strength of a new world (design-r7 item 10). Polynomial growth with the world number keeps
// late worlds possible; the hardness term keeps only GAME.hardKeep of a planet's extra hardness
// (meanBaseHp = mean MATERIALS.hp over its diggable cells), so a hard family is tougher, not 3×.
// The term only softens hard planets; it never hardens a soft one. The tool term evens out the
// family's pick ceiling (TOOLS.maxTier = family + 2): a family whose best tool is weak gets weaker blocks.
export function blockScale(worldNumber, meanBaseHp = GAME.refHp, family = 0) {
  return Math.pow(1 + (worldNumber - 1) / GAME.scaleC, GAME.scaleQ) * Math.pow(Math.min(1, GAME.refHp / meanBaseHp), 1 - GAME.hardKeep)
    * Math.pow(TOOLS.mult[TOOLS.maxTier(family)] / TOOLS.mult[GAME.toolRefTier], GAME.toolKeep);
}

// R9-L: every block is dug, liquids (water, lava, toxic) too: they take hits with their data.js hp
// and each break removes one cell of liquid volume. A new world counts its liquids in its totals
// (w.liquidsCount); a world from an older save (snapshot without liquidsCount) keeps its old totals.
export function isDiggable(t) {
  const m = MATERIALS[t];
  return !m.air && !m.core;
}
// Any block, liquid or not (no air, no core). The block scale keeps its pre-L1 mean over these,
// so block hardness (balance) does not move when liquids left the totals.
function isFilled(t) { const m = MATERIALS[t]; return !m.air && !m.core; }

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

  // 3. Terrain on each face: a height map from 3D noise, so neighbor faces agree at
  // the shared edges. Hills and mountains rise above the 32-block core; ponds sink
  // into it. Heights taper to 0 near the edges, so the cube outline stays clean.
  const T = WG.terrain[biome.family];
  const noise = makeNoise(rng);
  const liquid = MAT[fam.liquid];
  const structures = [];
  const heights = [];
  const ravine = Array.from({ length: 6 }, () => new Uint8Array(P * P));
  const solidAt = (x, y, z) => inGrid(x, y, z) && type[idx(x, y, z)] !== 0;
  for (let f = 0; f < 6; f++) {
    const H = new Int8Array(P * P);
    for (let u = 0; u < P; u++) for (let v = 0; v < P; v++) {
      const [x, y, z] = facePos(f, u, v, 0);
      const k = T.freq;
      let n = noise(x * k, y * k, z * k) * 0.65 + noise(x * k * 2.1, y * k * 2.1, z * k * 2.1) * 0.25 + noise(x * k * 4.3, y * k * 4.3, z * k * 4.3) * 0.1;
      n = Math.max(-1, Math.min(1, (n - 0.5) * 3.4));       // stretch to -1..1: value noise stays near its middle
      // Low ground below -water becomes ponds; high ground rises into hills and peaks.
      let h = 0;
      if (n < -T.water) h = -Math.ceil(((-n - T.water) / (1 - T.water)) * T.depth);
      else if (n > 0) h = Math.pow(n, T.sharp) * T.amp * 1.3;
      const edge = Math.min(u, v, P - 1 - u, P - 1 - v);
      h *= Math.max(0, Math.min(1, (edge - 1) / 4));
      if (T.terrace) h = Math.floor(h / T.terrace) * T.terrace;
      H[u * P + v] = Math.max(-T.depth, Math.min(T.amp, Math.round(h)));
    }
    // Ravines: winding trenches that cut down through the ground. Some have a liquid floor.
    const ravines = rng() < T.ravine ? rng.int(1, 2) : 0;
    for (let r = 0; r < ravines; r++) {
      let u = rng.int(6, P - 7), v = rng.int(6, P - 7), a = rng() * Math.PI * 2;
      const len = rng.int(12, 22), depth = rng.int(4, 7), wide = 1 + rng();
      for (let k = 0; k < len; k++) {
        for (let du = -2; du <= 2; du++) for (let dv = -2; dv <= 2; dv++) {
          const uu = Math.round(u + du), vv = Math.round(v + dv);
          if (uu < 3 || vv < 3 || uu > P - 4 || vv > P - 4 || du * du + dv * dv > wide * wide) continue;
          const d = -Math.round(depth * (1 - Math.sqrt(du * du + dv * dv) / (wide + 1)) * Math.sin(Math.PI * (k + 1) / (len + 1)) - 1);
          H[uu * P + vv] = Math.min(H[uu * P + vv], d);
          ravine[f][uu * P + vv] = 1;
        }
        a += (rng() - 0.5) * 0.7; u += Math.cos(a); v += Math.sin(a);
      }
    }
    heights.push(H);
    // Ponds and lakes fill with the family liquid. Ravines stay open air, with a liquid floor in some families.
    for (let u = 0; u < P; u++) for (let v = 0; v < P; v++) {
      const h = H[u * P + v];
      if (h >= 0) continue;
      const rv = ravine[f][u * P + v];
      for (let d = 0; d > h; d--) {
        const [x, y, z] = facePos(f, u, v, d);
        const i = idx(x, y, z);
        if (type[i] === MAT.core) continue;
        const floor = d === h + 1;
        type[i] = rv && !(floor && T.ravineFloor) ? 0 : liquid; cave[i] = 0;
        if (!rv && d === 0 && fam.pondTop && h <= -2) type[i] = MAT[fam.pondTop]; // a frozen skin on deeper ponds
      }
      if (!rv && fam.pondBed) { const [x, y, z] = facePos(f, u, v, h); const i = idx(x, y, z); if (type[i] !== MAT.core && type[i] !== 0) type[i] = MAT[fam.pondBed]; }
    }
    // Hills and mountains: soil over stone, with a top layer. High peaks get a cap.
    for (let u = 0; u < P; u++) for (let v = 0; v < P; v++) {
      const h = H[u * P + v];
      // Beach: flat ground next to water takes the shore material.
      if (h === 0 && T.shore && nearWater(H, P, u, v)) { const [x, y, z] = facePos(f, u, v, 0); type[idx(x, y, z)] = MAT[T.shore]; }
      for (let k = 1; k <= h; k++) {
        const [x, y, z] = facePos(f, u, v, k);
        let t;
        if (k === h) t = h >= T.cap && T.capMat ? MAT[T.capMat] : top;
        else if (h - k <= 2) t = soil;
        else t = rng() < WG.oreRate ? ores[0] : stone;
        type[idx(x, y, z)] = t;
      }
      // The old surface block under a hill becomes soil, not grass.
      if (h > 0) { const [x, y, z] = facePos(f, u, v, 0); type[idx(x, y, z)] = h > 3 ? stone : soil; }
    }
  }
  const groundH = (f, u, v) => heights[f][u * P + v];

  // 4. Things on the ground: natural features first, then structures and trees.
  for (let f = 0; f < 6; f++) {
    const H = heights[f];
    const used = new Uint8Array(P * P);
    const flat = (u0, v0, w, d, pad = 1) => {
      let lo2 = 99, hi2 = -99;
      for (let u = u0 - pad; u < u0 + w + pad; u++) for (let v = v0 - pad; v < v0 + d + pad; v++) {
        if (u < 2 || v < 2 || u > P - 3 || v > P - 3 || used[u * P + v]) return null;
        const h = H[u * P + v];
        if (h < 0) return null;
        lo2 = Math.min(lo2, h); hi2 = Math.max(hi2, h);
      }
      return hi2 - lo2 <= 1 ? hi2 : null;
    };
    const mark = (u0, v0, w, d) => { for (let u = u0; u < u0 + w; u++) for (let v = v0; v < v0 + d; v++) used[u * P + v] = 1; };
    const put = (u, v, h, t) => { const [x, y, z] = facePos(f, u, v, h); if (inGrid(x, y, z) && type[idx(x, y, z)] === 0) type[idx(x, y, z)] = t; };

    // Structures on flat ground, with a foundation under any low corner.
    const nStruct = rng.int(WG.structuresPerFace[0], WG.structuresPerFace[1]);
    for (let s = 0; s < nStruct; s++) {
      const tpl = STRUCTURES[rng.weighted([3, 3, 2, 1, 1])];
      for (let tries = 0; tries < 30; tries++) {
        const u0 = rng.int(2, P - 3 - tpl.w), v0 = rng.int(2, P - 3 - tpl.d);
        const base = flat(u0, v0, tpl.w, tpl.d);
        if (base === null || base + tpl.h > m - 2) continue;
        mark(u0 - 1, v0 - 1, tpl.w + 2, tpl.d + 2);
        const sid = structures.length;
        const rec = { id: sid, kind: tpl.kind, tpl: tpl.id, face: f, u0, v0, base, cells: [], room: [], hollow: tpl.hollow, door: -1 };
        const wall = MAT[fam.wall], wood = MAT[fam.wood];
        const doorU = u0 + Math.floor(tpl.w / 2);
        for (let u = u0; u < u0 + tpl.w; u++) for (let v = v0; v < v0 + tpl.d; v++)
          for (let k = H[u * P + v] + 1; k <= base; k++) put(u, v, k, MAT.cobble); // foundation
        for (let h = 1; h <= tpl.h; h++) for (let u = u0; u < u0 + tpl.w; u++) for (let v = v0; v < v0 + tpl.d; v++) {
          const edge = u === u0 || v === v0 || u === u0 + tpl.w - 1 || v === v0 + tpl.d - 1;
          const roof = h === tpl.h;
          const [x, y, z] = facePos(f, u, v, base + h);
          const i = idx(x, y, z);
          if (tpl.hollow && !edge && !roof) { rec.room.push(i); continue; }
          if (tpl.hollow && h === 1 && u === doorU && v === v0) { rec.room.unshift(i); rec.door = i; continue; } // door
          const midU = u === u0 + Math.floor(tpl.w / 2) || v === v0 + Math.floor(tpl.d / 2);
          const window = tpl.hollow && h === 2 && edge && midU && !(u === doorU && v === v0);
          type[i] = roof ? wood : window ? MAT.glass : wall;
          struct[i] = sid;
          rec.cells.push(i);
        }
        structures.push(rec);
        break;
      }
    }

    // Natural features for this family.
    const feats = rng.int(T.features[0], T.features[1]);
    for (let n = 0; n < feats; n++) {
      const kind = rng.pick(T.kinds);
      const u = rng.int(3, P - 4), v = rng.int(3, P - 4);
      if (used[u * P + v] || H[u * P + v] < 0) continue;
      const g = groundH(f, u, v);
      if (kind === 'boulder') {
        const r = 1 + rng() * 0.8;
        for (let du = -2; du <= 2; du++) for (let dv = -2; dv <= 2; dv++) for (let k = 1; k <= 2; k++)
          if (du * du + dv * dv + (k - 1) * (k - 1) * 2 <= r * r + 0.4 && H[(u + du) * P + v + dv] >= 0) put(u + du, v + dv, H[(u + du) * P + v + dv] + k, rng() < 0.5 ? MAT.cobble : stone);
        mark(u - 1, v - 1, 3, 3);
      } else if (kind === 'arch') {
        const dir = rng() < 0.5;
        const len = 4;
        if (flat(u, v, dir ? len : 1, dir ? 1 : len, 0) === null) continue;
        for (const e of [0, len - 1]) for (let k = 1; k <= 3; k++) put(dir ? u + e : u, dir ? v : v + e, g + k, stone);
        for (let e = 0; e < len; e++) put(dir ? u + e : u, dir ? v : v + e, g + 4, stone);
        mark(u, v, dir ? len : 1, dir ? 1 : len);
      } else if (kind === 'spike' || kind === 'pillar' || kind === 'cactus' || kind === 'chorus') {
        const mat = MAT[{ spike: 'packed ice', pillar: 'basalt', cactus: 'cactus', chorus: 'purpur' }[kind]];
        const hgt = kind === 'cactus' ? rng.int(2, 3) : rng.int(3, 6);
        for (let k = 1; k <= hgt; k++) put(u, v, g + k, mat);
        if (kind === 'spike' && hgt > 3) for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(u + du, v + dv, g + 1, mat);
        if (kind === 'chorus') put(u, v, g + hgt + 1, MAT.mushroom);
        if (kind === 'cactus' && hgt === 3) put(u + 1, v, g + 2, mat);
        mark(u, v, 1, 1);
      }
    }

    // Trees (logs and leaves, or stems and caps in the hot families) on dry land.
    if (biome.family <= 6) {
      const trees = rng.int(T.trees[0], T.trees[1]);
      const capMat = biome.family >= 5 ? MAT.mushroom : MAT.leaves;
      for (let t = 0; t < trees; t++) {
        const u = rng.int(3, P - 4), v = rng.int(3, P - 4);
        if (used[u * P + v] || H[u * P + v] < 0 || H[u * P + v] >= T.cap || nearWater(H, P, u, v)) continue;
        mark(u - 1, v - 1, 3, 3);
        const g = H[u * P + v];
        const TH = rng.int(2, 4);
        for (let h = 1; h <= TH; h++) put(u, v, g + h, MAT.log);
        for (let du = -1; du <= 1; du++) for (let dv = -1; dv <= 1; dv++) for (let dh = 0; dh <= 1; dh++) {
          if (dh === 1 && (du || dv) && rng() < 0.5) continue;
          put(u + du, v + dv, g + TH + 1 + dh, capMat);
        }
      }
    }
  }

  // 5. Chests: hidden inside blocks. They open when their block breaks.
  const chests = [];
  const nChests = rng.int(CHESTS.perWorld[0], CHESTS.perWorld[1]);
  const scen = CHESTS.scenarios.map((s) => s.weight);
  for (let c = 0; c < nChests; c++) {
    let cell = -1;
    for (let tries = 0; tries < 60 && cell < 0; tries++) {
      let x, y, z;
      if (rng() < CHESTS.surfaceShare) {
        const f = rng.int(0, 5);
        const cu = rng.int(2, P - 3), cv = rng.int(2, P - 3);
        [x, y, z] = facePos(f, cu, cv, Math.max(0, heights[f][cu * P + cv]));
      } else {
        [x, y, z] = randInner(2, 9);
      }
      const i = idx(x, y, z);
      if (isDiggable(type[i]) && !MATERIALS[type[i]].liquid && struct[i] < 0 && !chests.some((k) => k.cell === i)) cell = i;
    }
    if (cell >= 0) chests.push({ cell, scenario: CHESTS.scenarios[rng.weighted(scen)].id, opened: false, found: false });
  }

  // 5b. Every planet has at least WG.minCaves real caves. Most already do; the few that do not
  // get a small closed cavern from their own stream, so nothing above changes. The cavern is
  // carved only where it and its shell are solid, plain stone (no chest, structure or liquid).
  const solidPlain = (i) => type[i] !== 0 && type[i] !== MAT.core && !MATERIALS[type[i]].liquid && struct[i] < 0 && !chests.some((k) => k.cell === i);
  let have = labelCaves({ G, N, P, m, type, cave }).length;
  if (have < WG.minCaves) {
    const frng = makeRng(`${seed}:caveFill:${worldNumber}`);
    const r = WG.fillCaveRadius, R = Math.ceil(r) + 1;
    for (let tries = 0; tries < 200 && have < WG.minCaves; tries++) {
      const cx = frng.int(lo, hi), cy = frng.int(lo, hi), cz = frng.int(lo, hi);
      const d0 = depthOf(cx, cy, cz);
      if (d0 < R + 2 || d0 > GAME.coreDepth - R - 2) continue;
      const cells = [];
      let ok = true;
      for (let dz = -R; dz <= R && ok; dz++) for (let dy = -R; dy <= R && ok; dy++) for (let dx = -R; dx <= R && ok; dx++) {
        const q2 = dx * dx + dy * dy + dz * dz;
        if (q2 > (r + 1.8) * (r + 1.8)) continue; // the shell around the cavern must stay solid
        const i = idx(cx + dx, cy + dy, cz + dz);
        if (!solidPlain(i)) ok = false;
        else if (q2 <= r * r) cells.push(i);
      }
      if (!ok || cells.length < WG.caveMinCells) continue;
      for (const i of cells) { type[i] = 0; cave[i] = 1; }
      have++;
    }
  }

  // 6. Hit points. hp is the remaining scaled hit points of each block.
  let baseSum = 0, baseN = 0;
  for (let i = 0; i < N; i++) if (isFilled(type[i])) { baseSum += MATERIALS[type[i]].hp; baseN++; }
  const scale = blockScale(worldNumber, baseN ? baseSum / baseN : GAME.refHp, biome.family);
  const hp = new Float32Array(N);
  let totalHp = 0, blockCount = 0;
  for (let i = 0; i < N; i++) {
    const t = type[i];
    if (!isDiggable(t)) continue;
    hp[i] = MATERIALS[t].hp * scale;
    totalHp += hp[i];               // R9-L: liquids too (a new world has liquidsCount)
    blockCount++;
  }

  // 7. Reach: air connected to the outside of the grid. Caves stay unreached.
  const reach = new Uint8Array(N);
  const queue = new Int32Array(N);
  let qh = 0, qt = 0;
  for (let z = 0; z < G; z++) for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    if (x && y && z && x < G - 1 && y < G - 1 && z < G - 1) continue;
    const i = idx(x, y, z);
    if (type[i] === 0 && !reach[i]) { reach[i] = 1; queue[qt++] = i; }
  }
  const world = { seed, worldNumber, biomeId, family: biome.family, P, m, G, N, type, hp, cave, struct, reach,
    structures, chests, totalHp, blockCount, scale, heights, liquidsCount: true };
  floodReach(world, queue, qh, qt);
  labelCaves(world);
  placeCaveChests(world, makeRng(`${seed}:caves:${worldNumber}`));
  return world;
}

// K2: each real cave holds one chest, appended after the buried chests (so their indexes and
// cells stay as before). The chest stands in a cave air cell on a solid floor: the cell below it
// (toward the planet, the same "down" the view uses) is solid, not core, not liquid, not a
// structure. It is found when its cave opens (sim.js breakBlock). Own stream: nothing else changes.
export function placeCaveChests(w, rng) {
  const { G, N, type, struct, caveId, caves, chests } = w;
  const h = G / 2;
  const scen = CHESTS.scenarios.map((s) => s.weight);
  const below = (i) => {
    const x = i % G, y = ((i / G) | 0) % G, z = (i / (G * G)) | 0;
    const c = [x - h + 0.5, y - h + 0.5, z - h + 0.5];
    const ax = [0, 1, 2].reduce((a, b) => (Math.abs(c[b]) > Math.abs(c[a]) ? b : a), 0);
    const p = [x, y, z]; p[ax] -= Math.sign(c[ax]) || 1;
    if (p[ax] < 0 || p[ax] >= G) return -1;
    return p[0] + G * (p[1] + G * p[2]);
  };
  const solidFloor = (j) => j >= 0 && type[j] !== 0 && type[j] !== MAT.core && isDiggable(type[j]) && !MATERIALS[type[j]].liquid && struct[j] < 0;
  const cells = caves.map(() => []);
  for (let i = 0; i < N; i++) {
    const id = caveId[i];
    if (id >= 0 && struct[i] < 0 && solidFloor(below(i))) cells[id].push(i);
  }
  for (const cave of caves) {
    const list = cells[cave.id];
    const cell = list.length ? list[rng.int(0, list.length - 1)] : cave.floorCell;
    chests.push({ cell, scenario: CHESTS.scenarios[rng.weighted(scen)].id, opened: false, found: false, cave: cave.id });
  }
}

// Real caves: connected groups of closed cave air (6-neighbors) of WG.caveMinCells or more,
// in the PRISTINE world. Cave air that touches the outside air at generation is not closed
// and smaller groups are pockets: both get caveId -1. Derived, never saved, so a snapshot
// world gets the same labels. Order: by lowest cell index, so ids are deterministic.
export function labelCaves(w) {
  const { G, N, cave } = w;
  const type = w.orig ? w.orig.type : w.type;
  const caveId = new Int16Array(N).fill(-1);
  const seen = new Uint8Array(N);
  const q = new Int32Array(N);
  // Pristine outside air: flood from the grid border through air.
  let qh = 0, qt = 0;
  const step = (i, fn) => {
    const x = i % G, y = ((i / G) | 0) % G, z = (i / (G * G)) | 0;
    if (x > 0) fn(i - 1); if (x < G - 1) fn(i + 1);
    if (y > 0) fn(i - G); if (y < G - 1) fn(i + G);
    if (z > 0) fn(i - G * G); if (z < G - 1) fn(i + G * G);
  };
  for (let i = 0; i < N; i++) {
    if (type[i] !== 0) continue;
    const x = i % G, y = ((i / G) | 0) % G, z = (i / (G * G)) | 0;
    if (!x || !y || !z || x === G - 1 || y === G - 1 || z === G - 1) { seen[i] = 1; q[qt++] = i; }
  }
  while (qh < qt) step(q[qh++], (j) => { if (!seen[j] && type[j] === 0) { seen[j] = 1; q[qt++] = j; } });
  // Closed cave groups.
  const caves = [];
  const lo = w.m, hi = w.m + w.P - 1;
  for (let s = 0; s < N; s++) {
    if (seen[s] || !cave[s] || type[s] !== 0) continue;
    qh = 0; qt = 0; seen[s] = 1; q[qt++] = s;
    while (qh < qt) step(q[qh++], (j) => { if (!seen[j] && cave[j] && type[j] === 0) { seen[j] = 1; q[qt++] = j; } });
    if (qt < WG.caveMinCells) continue;
    const id = caves.length;
    // Floor cell: the deepest cell of the cave (ties: the lowest index).
    let floorCell = q[0], fd = -1;
    for (let k = 0; k < qt; k++) {
      const i = q[k]; caveId[i] = id;
      const x = i % G, y = ((i / G) | 0) % G, z = (i / (G * G)) | 0;
      const d = Math.min(x - lo, hi - x, y - lo, hi - y, z - lo, hi - z);
      if (d > fd || (d === fd && i < floorCell)) { fd = d; floorCell = i; }
    }
    caves.push({ id, size: qt, floorCell });
  }
  w.caveId = caveId;
  w.caves = caves;
  return caves;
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

function nearWater(H, P, u, v) {
  for (let du = -1; du <= 1; du++) for (let dv = -1; dv <= 1; dv++) {
    const a = u + du, b = v + dv;
    if (a >= 0 && b >= 0 && a < P && b < P && H[a * P + b] < 0) return true;
  }
  return false;
}

// Smooth 3D value noise in 0..1, seeded from the world rng.
function makeNoise(rng) {
  const perm = new Uint8Array(512), val = new Float32Array(256);
  for (let i = 0; i < 256; i++) { perm[i] = i; val[i] = rng(); }
  for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const h = (x, y, z) => val[perm[(perm[(perm[x & 255] + y) & 255] + z) & 255]];
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = sm(x - xi), yf = sm(y - yi), zf = sm(z - zi);
    const l = (a, b, t) => a + (b - a) * t;
    return l(
      l(l(h(xi, yi, zi), h(xi + 1, yi, zi), xf), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), xf), yf),
      l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), xf), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), xf), yf), zf);
  };
}

// ---------- World snapshots (saves) ----------
// A save stores the planet itself, not only its seed, so a newer world generator
// can never change a world that a player already started.
function rle(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length;) {
    const v = bytes[i];
    let n = 1;
    while (i + n < bytes.length && bytes[i + n] === v && n < 65535) n++;
    out.push(v, n & 255, n >> 8);
    i += n;
  }
  return toB64(Uint8Array.from(out));
}
function unrle(str, length) {
  const b = fromB64(str), out = new Uint8Array(length);
  let o = 0;
  for (let i = 0; i + 2 < b.length && o < length; i += 3) { const n = b[i + 1] | (b[i + 2] << 8); out.fill(b[i], o, Math.min(length, o + n)); o += n; }
  return out;
}
export function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return typeof btoa === 'function' ? btoa(s) : Buffer.from(bytes).toString('base64');
}
export function fromB64(str) {
  if (typeof atob === 'function') { const s = atob(str); const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
  return new Uint8Array(Buffer.from(str, 'base64'));
}

export function snapshotWorld(w) {
  const struct8 = new Uint8Array(w.N);
  for (let i = 0; i < w.N; i++) struct8[i] = w.struct[i] + 1;
  return {
    G: w.G, P: w.P, m: w.m, N: w.N, family: w.family, biomeId: w.biomeId, worldNumber: w.worldNumber, scale: w.scale,
    liquidsCount: !!w.liquidsCount, // R9-L: liquids are part of this world's totals (old snapshots: absent = false)
    orig: rle(w.orig ? w.orig.type : w.type), cave: rle(w.cave), struct: rle(struct8),
    heights: w.heights.map((h) => toB64(new Uint8Array(h.buffer.slice(0)))),
    structures: w.structures.map((s) => ({ ...s, cells: undefined, damaged: !!s.damaged })),
    chests: w.chests.map((c) => (Number.isInteger(c.cave)
      ? { cell: c.cell, scenario: c.scenario, opened: !!c.opened, found: !!c.found, cave: c.cave }
      : { cell: c.cell, scenario: c.scenario, opened: !!c.opened, found: !!c.found })),
  };
}

// Rebuild a pristine world object from a snapshot. Broken cells are applied by the caller.
export function worldFromSnapshot(snap, seed) {
  const { G, N } = snap;
  if (!(G > 0) || N !== G * G * G) return null;
  const type = unrle(snap.orig, N), cave = unrle(snap.cave, N), s8 = unrle(snap.struct, N);
  const struct = new Int16Array(N);
  for (let i = 0; i < N; i++) struct[i] = s8[i] - 1;
  const structures = (snap.structures || []).map((s) => ({ ...s, cells: [] }));
  for (let i = 0; i < N; i++) if (struct[i] >= 0 && structures[struct[i]]) structures[struct[i]].cells.push(i);
  const hp = new Float32Array(N);
  let totalHp = 0, blockCount = 0;
  const liquidsCount = snap.liquidsCount === true;
  for (let i = 0; i < N; i++) {
    if (!isDiggable(type[i])) continue;
    hp[i] = MATERIALS[type[i]].hp * snap.scale; // liquids take hits in every world (R9-L)
    if (!liquidsCount && MATERIALS[type[i]].liquid) continue; // an older world keeps its old totals
    totalHp += hp[i]; blockCount++;
  }
  const heights = (snap.heights || []).map((b) => new Int8Array(fromB64(b).buffer));
  const world = { seed, worldNumber: snap.worldNumber, biomeId: snap.biomeId, family: snap.family, P: snap.P, m: snap.m, G, N, type, hp, cave, struct,
    reach: new Uint8Array(N), structures, chests: (snap.chests || []).map((c) => ({ ...c, found: !!c.found })), totalHp, blockCount, scale: snap.scale, heights, liquidsCount };
  labelCaves(world);
  return world;
}

// ---------- Structure effects (chimney smoke) ----------

// The chimney of a home: its highest roof cell along the face normal (ties: the largest
// cell index). Independent of the order of s.cells, which differs after a snapshot load.
export function chimneyCell(w, s) {
  if (!s || s.kind !== 'home' || !s.cells.length) return -1;
  const F = FACES[s.face], G = w.G;
  let best = -1, bh = -Infinity;
  for (const i of s.cells) {
    const c = [i % G, ((i / G) | 0) % G, (i / (G * G)) | 0];
    const h = c[F.axis] * F.sign;
    if (h > bh || (h === bh && i > best)) { bh = h; best = i; }
  }
  return best;
}
// A home smokes until its first block breaks (s.damaged, set by the sim and saved as
// structDamaged). A damaged structure has no smoke and no other per-structure effect.
export function structureLive(w, s) {
  const c = chimneyCell(w, s);
  return c >= 0 && !s.damaged && w.type[c] !== 0;
}
