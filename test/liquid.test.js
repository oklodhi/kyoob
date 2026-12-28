// R9-L (docs/round9.md): liquids can be broken. Water, lava and toxic take hits like any block
// (data.js hp: water 2, toxic 3, lava 6; shovel), every crew type digs them, they give normal
// shards and no drops, each break removes one cell of volume (flow never makes volume), and a new
// world counts them in its totals, so 100% means no liquid is left. A world in progress from an
// older save (snapshot without liquidsCount) keeps its old totals. Supersedes L1 ("never dug").
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { GAME, CREW, TOOLS } from '../src/content.js';
import { MATERIALS, MAT, BIOMES, FAMILIES } from '../src/data.js';
import { generateWorld, isDiggable, NEIGHBORS6, coords } from '../src/world.js';
import { cyrb53 } from '../src/rng.js';

const rewrap = (body) => { const b = JSON.stringify(body); return JSON.stringify({ v: body.v, hash: cyrb53(b), body: b }); };
const bodyOf = (text) => JSON.parse(JSON.parse(text).body);
const isLiq = (t) => t !== 0 && !!MATERIALS[t].liquid;
const ON = { online: true };
const liquidCells = (w) => { let n = 0; for (let i = 0; i < w.N; i++) if (isLiq(w.type[i])) n++; return n; };

// A run whose first world has plenty of liquid cells touching open air.
function wetRun(tag = 'l1-wet-') {
  for (let k = 0; k < 40; k++) {
    const s = S.newRun(tag + k);
    if (liquidCells(s._w) > 30 && visibleLiquid(s) >= 0) return s;
  }
  throw new Error('no wet world found');
}
function touchesReachAir(w, i) {
  const [x, y, z] = coords(w, i);
  for (const [dx, dy, dz] of NEIGHBORS6) {
    const X = x + dx, Y = y + dy, Z = z + dz;
    if (X < 0 || Y < 0 || Z < 0 || X >= w.G || Y >= w.G || Z >= w.G) continue;
    const j = X + w.G * (Y + w.G * Z);
    if (w.type[j] === 0 && w.reach[j]) return true;
  }
  return false;
}
function visibleLiquid(s, mat = -1) {
  const w = s._w;
  for (let i = 0; i < w.N; i++) if (isLiq(w.type[i]) && (mat < 0 || w.type[i] === mat) && touchesReachAir(w, i)) return i;
  return -1;
}

// Face +y frame of a run: cell(u, v, d) is d cells under the planet's +y surface plane (minus 6).
function frame(w) {
  const G = w.G, hi = w.m + w.P - 1, mid = w.m + (w.P >> 1);
  return (u, v, d) => (mid + u) + G * ((hi - 6 - d) + G * (mid + v));
}
// A sealed 3×3×2 pond of `mat` (18 cells) inside a stone box, its top open to a dug shaft so the
// player and the crew can reach it. Returns the pond cells and the box frame.
function pondRun(seed, mat = MAT.water) {
  const s = S.newRun(seed), w = s._w, F = frame(w);
  for (let u = -4; u <= 4; u++) for (let v = -4; v <= 4; v++) for (let d = -6; d <= 6; d++) {
    const i = F(u, v, d); w.type[i] = MAT.stone; w.hp[i] = MATERIALS[MAT.stone].hp * w.scale;
  }
  const pond = [];
  for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (let d = 1; d <= 2; d++) {
    const i = F(u, v, d); w.type[i] = mat; w.hp[i] = MATERIALS[mat].hp * w.scale; pond.push(i);
  }
  // Pristine again: the crafted box is part of the generated planet (saves, totals).
  w.orig = { type: w.type.slice(), hp: w.hp.slice() };
  let t = 0, n = 0;
  for (let i = 0; i < w.N; i++) if (w.hp[i] > 0) { t += w.hp[i]; n++; }
  w.totalHp = t; w.blockCount = n; s.level.dealt = 0;
  // A shaft from the open sky down to the pond's top (u = v = 0).
  openShaft(s, F);
  return { s, w, F, pond };
}
// Clear the column over F(0, 0, 0) up to the grid's edge, top first, so it is open sky.
function openShaft(s, F) {
  const w = s._w;
  for (let d = -6 - w.m; d <= 0; d++) { const i = F(0, 0, d); if (w.type[i] !== 0 && !MATERIALS[w.type[i]].core) S.devBreak(s, i); }
  assert.ok(w.reach[F(0, 0, 0)], 'the shaft is open to the sky');
}
const inBox = (w, F, mat) => { let n = 0; for (let u = -4; u <= 4; u++) for (let v = -4; v <= 4; v++) for (let d = -6; d <= 6; d++) if (w.type[F(u, v, d)] === mat) n++; return n; };

test('R9-L: liquids are diggable; a new world counts them in its totals (≤ 4% of cells)', () => {
  for (const name of ['water', 'lava', 'toxic']) {
    assert.equal(isDiggable(MAT[name]), true, `${name} is diggable`);
    assert.equal(MATERIALS[MAT[name]].tool, 'shovel', `${name} uses the shovel`);
  }
  assert.deepEqual(['water', 'lava', 'toxic'].map((n) => MATERIALS[MAT[n]].hp), [2, 6, 3], 'data.js hp');
  for (let f = 0; f < FAMILIES.length; f++) {
    const b = BIOMES.findIndex((x) => x.family === f);
    const w = generateWorld('l1-tot-' + f, 1 + f * 7, b);
    assert.equal(w.liquidsCount, true);
    let hp = 0, n = 0, liq = 0;
    for (let i = 0; i < w.N; i++) {
      const t = w.type[i];
      if (!t || MATERIALS[t].core) continue;
      if (isLiq(t)) { liq++; assert.ok(Math.abs(w.hp[i] - MATERIALS[t].hp * w.scale) < 1e-3, 'a liquid has its scaled hit points'); }
      hp += MATERIALS[t].hp * w.scale; n++;
    }
    assert.equal(w.blockCount, n, `family ${f}: blockCount includes liquids`);
    assert.ok(Math.abs(w.totalHp - hp) / hp < 1e-4, `family ${f}: totalHp includes liquids`);
    assert.ok(liq / n <= 0.04 + 1e-9, `family ${f}: liquid share ${liq / n} ≤ 4%`);
  }
});

test('R9-L: a tap on water in world 1 breaks it in 1 tap: splash, slosh (break), shards 2 × scale, Dug', () => {
  const s = wetRun();
  const w = s._w, cell = visibleLiquid(s, MAT.water);
  assert.ok(cell >= 0, 'visible water');
  const sh0 = s.persist.shards, d0 = s.level.dealt, taps0 = s.persist.stats.taps, b0 = s.persist.stats.blocks;
  s.events.length = 0;
  const r = S.tap(s, cell, -1);
  assert.equal(r.ok, true);
  assert.equal(r.splash, true, 'every hit on a liquid splashes');
  assert.equal(r.broke, true, 'one tap scoops water in world 1');
  assert.equal(w.type[cell], 0, 'the cell is air');
  const hp = MATERIALS[MAT.water].hp * w.scale;
  assert.ok(Math.abs(s.persist.shards - sh0 - hp) < 1e-6, `shards +${s.persist.shards - sh0} = 2 × scale`);
  assert.ok(Math.abs(s.level.dealt - d0 - hp) < 1e-6, 'progress counts the liquid');
  assert.equal(s.persist.stats.taps, taps0 + 1);
  assert.equal(s.persist.stats.blocks, b0 + 1);
  assert.equal(s.persist.stats.matBlocks.water, 1, 'Dug water 1');
  assert.ok(s.events.some((e) => e.kind === 'splash' && e.cell === cell), 'splash event');
  assert.ok(s.events.some((e) => e.kind === 'break' && e.cell === cell && e.mat === 'water' && e.source === 'player'), 'break event (slosh)');
  assert.ok(!s.events.some((e) => e.kind === 'chestFound' || e.kind === 'drop'), 'no drops');
  assert.ok(s.persist.blocksFound.water, 'collected');
});

test('R9-L: lava takes several hits; each hit splashes; the shovel tier helps', () => {
  const b = BIOMES.findIndex((x) => FAMILIES[x.family].liquid === 'lava');
  for (let k = 0; ; k++) {
    const seed = 'r9l-lava-' + k;
    const s = S.newRun(seed, generateWorld(seed, 30, b), 30);
    const cell = visibleLiquid(s, MAT.lava);
    if (cell < 0) { assert.ok(k < 20, 'a lava world with visible lava'); continue; }
    const w = s._w, hp = w.hp[cell];
    const per = GAME.playerHitsPerTap * TOOLS.mult[s.level.tools[0]];
    const need = Math.ceil(hp / per - 1e-9);
    assert.ok(need >= 2, `lava needs ${need} taps in world 30`);
    s.events.length = 0;
    let n = 0;
    while (w.type[cell] === MAT.lava && n < 1000) { S.tap(s, cell); n++; }
    assert.equal(n, need);
    assert.equal(s.events.filter((e) => e.kind === 'splash').length, need, 'one splash per hit');
    // A better shovel needs fewer taps: tap another full lava cell with shovel tier 3 and count.
    s.level.tools[0] = 3;
    const c2 = visibleLiquid(s, MAT.lava);
    assert.ok(c2 >= 0, 'a second visible lava cell');
    assert.ok(Math.abs(w.hp[c2] - hp) < 1e-6, 'a full lava cell like the first');
    const need3 = Math.ceil(w.hp[c2] / (GAME.playerHitsPerTap * S.toolMult(s, 'p', MAT.lava)) - 1e-9);
    let n3 = 0;
    while (w.type[c2] === MAT.lava && n3 < 1000) { S.tap(s, c2); n3++; }
    assert.equal(n3, need3, `tier 3 shovel: ${n3} taps`);
    assert.ok(n3 < n, `the better shovel needs fewer taps (${n3} < ${n})`);
    break;
  }
});

test('R9-L: a sealed 3×3×2 pond empties after exactly 18 breaks, in any order; volume never rises', () => {
  for (const order of ['first', 'last', 'random']) {
    const { s, w, F, pond } = pondRun('r9l-pond-' + order);
    let vol = inBox(w, F, MAT.water);
    assert.equal(vol, 18);
    let rnd = 7;
    for (let k = 0; k < 18; k++) {
      const cells = [];
      for (let u = -4; u <= 4; u++) for (let v = -4; v <= 4; v++) for (let d = -6; d <= 6; d++) if (w.type[F(u, v, d)] === MAT.water) cells.push(F(u, v, d));
      cells.sort((a, b) => a - b);
      const c = order === 'first' ? cells[0] : order === 'last' ? cells[cells.length - 1] : cells[(rnd = (rnd * 1103515245 + 12345) % 2147483648) % cells.length];
      S.devBreak(s, c);
      assert.equal(inBox(w, F, MAT.water), vol - 1, 'a break removes exactly 1 cell of volume');
      vol--;
      for (let t = 0; t < 3; t++) {
        S.step(s, 1, ON);
        const now = inBox(w, F, MAT.water);
        assert.ok(now <= vol, 'flow never makes volume');
        assert.equal(now, vol, 'flow keeps volume');
      }
    }
    assert.equal(inBox(w, F, MAT.water), 0, `${order}: the pond is empty`);
    assert.ok(pond.every((c) => w.type[c] === 0));
  }
});

test('R9-L: a tap on a flowing cell hits it; its damage moves with it (no volume made or lost)', () => {
  const b = BIOMES.findIndex((x) => FAMILIES[x.family].liquid === 'lava');
  const seed = 'r9l-flowtap';
  const s = S.newRun(seed, generateWorld(seed, 40, b), 40), w = s._w, F = frame(w);
  for (let u = -4; u <= 4; u++) for (let v = -4; v <= 4; v++) for (let d = -6; d <= 6; d++) { const i = F(u, v, d); w.type[i] = MAT.stone; w.hp[i] = MATERIALS[MAT.stone].hp * w.scale; }
  const A = F(0, 0, 0), D = F(0, 0, 1);
  openShaft(s, F);                                       // open above
  w.type[A] = MAT.lava; w.hp[A] = MATERIALS[MAT.lava].hp * w.scale; w.reach[A] = 0;
  w.totalHp += w.hp[A]; w.blockCount++;
  S.devBreak(s, D);                                      // a hole under it: it will fall
  assert.ok(s.level.flowQ.includes(A), 'the lava is queued to flow');
  const full = w.hp[A];
  const r = S.tap(s, A);
  assert.equal(r.ok, true); assert.equal(r.splash, true); assert.equal(r.broke, false, 'lava in world 40 takes several taps');
  const left = w.hp[A];
  assert.ok(left < full, 'the flowing cell took the hit');
  S.step(s, 1, ON);
  assert.equal(w.type[D], MAT.lava, 'it fell');
  assert.equal(w.type[A], 0);
  assert.ok(Math.abs(w.hp[D] - left) < 1e-6, 'its damage moved with it');
  assert.ok(s.level.hurt[D] && !s.level.hurt[A], 'the heal record moved too');
  // Volume: exactly one lava cell until it is scooped.
  assert.equal(inBox(w, F, MAT.lava), 1);
  let n = 0;
  while (w.type[D] === MAT.lava && n++ < 20000) S.tap(s, D);
  assert.equal(inBox(w, F, MAT.lava), 0, 'scooped');
});

test('R9-L: a tap on a shallow pond leaves a dent: the hit cell stays air (no sideways refill)', () => {
  // User tester: clicks on a 1-deep pond "did nothing" for ~30 clicks: each tap broke the cell, but
  // the pond slid sideways into the hole within a second, so the dent showed up at the far edge.
  const { s, w, F } = pondRun('r9l-dent');
  for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) S.devBreak(s, F(u, v, 2)); // drain the lower layer...
  for (let k = 0; k < 5; k++) S.step(s, 1, ON);                                          // ...the top layer falls: 1 deep
  const C = F(0, 0, 2);
  assert.equal(w.type[C], MAT.water, 'a 1-deep pond on a solid bed');
  const vol = inBox(w, F, MAT.water);
  const need = Math.ceil(w.hp[C] / (GAME.playerHitsPerTap * TOOLS.mult[s.level.tools[0]]) - 1e-9);
  let n = 0;
  while (w.type[C] === MAT.water && n < 50) { S.tap(s, C); n++; }
  assert.equal(n, need, `broke in ${n} taps, as its hit points imply (${need})`);
  for (let k = 0; k < 10; k++) S.step(s, 1, ON);
  assert.equal(w.type[C], 0, 'the dent stays');
  assert.equal(inBox(w, F, MAT.water), vol - 1, 'one cell of volume gone, nothing moved into the dent');
  // Saved and loaded, the dent is still a dent.
  const back = S.deserialize(S.serialize(s)).state;
  assert.deepEqual(back.level.scooped, s.level.scooped);
  S.devBreak(back, F(1, 0, 2)); S.devBreak(s, F(1, 0, 2));
  for (let k = 0; k < 5; k++) { S.step(s, 1, ON); S.step(back, 1, ON); }
  assert.deepEqual(Array.from(back._w.type), Array.from(w.type), 'same flow after a reload');
});

test('R9-L: crew dig liquids (every crew type); a crew unit empties a small pool', () => {
  for (let type = 0; type < CREW.types.length; type++) {
    const { s, w, F } = pondRun('r9l-crew-' + type);
    // The box walls turn to core (never dug): the pool is the only work near the unit.
    for (let u = -4; u <= 4; u++) for (let v = -4; v <= 4; v++) for (let d = -6; d <= 6; d++) {
      const i = F(u, v, d);
      if (w.type[i] === MAT.stone) { w.type[i] = MAT.core; w.hp[i] = 0; w.frontier.delete(i); }
    }
    s.persist.shards = 1e12;
    const stand = F(0, 0, 0);
    assert.equal(w.type[stand], 0);
    assert.ok(S.placeCrew(s, type, stand).ok, `place crew type ${type}`);
    let t = 0;
    while (inBox(w, F, MAT.water) > 0 && t < 3600) { S.step(s, 1, ON); t++; }
    assert.equal(inBox(w, F, MAT.water), 0, `${CREW.types[type].id}: the pool is empty after ${t} s`);
    assert.equal(s.persist.stats.matBlocks.water, 18, 'all 18 cells dug (no volume made or lost)');
  }
});

test('R9-L: devDigTo(1.0) leaves 0 liquid cells and progress 100% (3 seeds, a lava family included)', () => {
  const lavaB = BIOMES.findIndex((x) => FAMILIES[x.family].liquid === 'lava');
  const toxB = BIOMES.findIndex((x) => FAMILIES[x.family].liquid === 'toxic');
  const runs = [S.newRun('r9l-dig-1'), S.newRun('r9l-dig-2', generateWorld('r9l-dig-2', 12, lavaB), 12), S.newRun('r9l-dig-3', generateWorld('r9l-dig-3', 20, toxB), 20)];
  for (const s of runs) {
    const w = s._w;
    assert.ok(liquidCells(w) > 0, 'the world has liquid');
    S.devDigTo(s, 1.0);
    assert.equal(liquidCells(w), 0, `world ${s.world}: no liquid left`);
    assert.ok(S.progress(s) >= 1 - 1e-9, `progress ${S.progress(s)}`);
    assert.equal(w.frontier.size, 0);
  }
});

test('R9-L: 100% after crew digging with flow and obsidian still means 0 liquid cells', () => {
  const lavaB = BIOMES.findIndex((x) => FAMILIES[x.family].liquid === 'lava');
  const s = S.newRun('r9l-full', generateWorld('r9l-full', 8, lavaB), 8), w = s._w;
  // Water poured on the lava pools: obsidian forms on the way.
  let poured = 0;
  for (let i = 0; i < w.N && poured < 40; i++) if (w.type[i] === MAT.lava) {
    for (const n of [1, -1, w.G, -w.G, w.G * w.G, -w.G * w.G]) if (w.type[i + n] === 0 && w.reach[i + n]) { w.type[i + n] = MAT.water; w.hp[i + n] = 0; w.reach[i + n] = 0; poured++; break; }
  }
  // Poured water was not in the totals: count it as if the world was made with it.
  for (let i = 0; i < w.N; i++) if (w.type[i] === MAT.water && w.hp[i] === 0) { w.hp[i] = MATERIALS[MAT.water].hp * w.scale; w.totalHp += w.hp[i]; w.blockCount++; }
  w.orig = { type: w.type.slice(), hp: w.hp.slice() };
  for (let i = 0; i < w.N; i++) if (isLiq(w.type[i]) && touchesReachAir(w, i)) w.frontier.add(i);
  for (let k = 0; k < 400; k++) {
    S.devDigTo(s, Math.min(1, (k + 1) / 300));
    S.step(s, 1, ON);
    if (S.progress(s) >= 1 - 1e-9 && !s.level.flowQ.length) break;
  }
  S.devDigTo(s, 1.0);
  while (s.level.flowQ.length) { S.step(s, 1, ON); S.devDigTo(s, 1.0); }
  assert.ok((s.persist.stats.obsidian || 0) > 0, 'obsidian formed');
  assert.equal(liquidCells(w), 0, 'no liquid left');
  assert.ok(S.progress(s) >= 1 - 1e-6 && S.progress(s) <= 1 + 1e-6, `progress ${S.progress(s)} is 100%`);
});

test('R9-L: liquids stay out of the block wallet, the tool groups and the E2.3 share', () => {
  // Pristine group counts and tool prices for 5 seeds, recorded from the 0.6.71 build (before R9-L).
  const before = {
    'r9l-p1': { shovel: 21411, pick: 15220, axe: 549 }, 'r9l-p2': { shovel: 20990, pick: 14764, axe: 561 },
    'r9l-p3': { shovel: 20330, pick: 14566, axe: 424 }, 'r9l-p4': { shovel: 20448, pick: 14323, axe: 484 },
    'r9l-p5': { shovel: 20682, pick: 14925, axe: 451 },
  };
  for (const [seed, gc] of Object.entries(before)) {
    const s = S.newRun(seed);
    assert.deepEqual(s._w.groupCount, gc, `${seed}: groupCounts unchanged`);
    assert.deepEqual(S.groupCounts(s._w.orig.type), gc);
  }
  const s = wetRun('r9l-wal-');
  const cost0 = [0, 1, 2].map((c) => S.toolCost(s, c)), bal0 = S.groupBalances(s), share0 = [0, 1, 2].map((c) => S.toolShare(s, c));
  let n = 0;
  for (let i = 0; i < s._w.N && n < 20; i++) if (isLiq(s._w.type[i]) && touchesReachAir(s._w, i)) { S.devBreak(s, i); n++; }
  assert.ok(n > 0 && s.persist.stats.matBlocks.water + (s.persist.stats.matBlocks.lava || 0) + (s.persist.stats.matBlocks.toxic || 0) >= n);
  assert.deepEqual(S.groupBalances(s), bal0, 'dug liquids add nothing to any wallet group');
  assert.deepEqual([0, 1, 2].map((c) => S.toolCost(s, c)), cost0, 'tool prices do not move');
  assert.deepEqual([0, 1, 2].map((c) => S.toolShare(s, c)), share0, 'E2.3 share does not move');
});

test('R9-L: Water, Lava and Toxic Fan/Expert exist; Completionist needs them', () => {
  for (const m of ['water', 'lava', 'toxic']) for (const k of [0, 1]) {
    const a = S.ACHIEVEMENTS.find((x) => x.id === `mat-${m}-${k}`);
    assert.ok(a, `mat-${m}-${k}`);
    const stone = S.ACHIEVEMENTS.find((x) => x.id === `mat-stone-${k}`);
    assert.equal(a.gems, stone.gems, 'same gem reward as other materials');
  }
  const s = S.newRun('r9l-ach');
  s.persist.stats.matBlocks.water = 100;
  S.checkAchievements(s, 1);
  assert.ok(s.persist.ach['mat-water-0'], 'Water Fan earned');
  assert.ok(!s.persist.ach['mat-water-1']);
  // Completionist: every other achievement, the liquid ones included.
  for (const a of S.ACHIEVEMENTS) if (a.id !== 'complete' && !a.id.startsWith('mat-lava')) s.persist.ach[a.id] = 1;
  S.checkAchievements(s, 1);
  assert.ok(!s.persist.ach.complete, 'not without the lava achievements');
  s.persist.ach['mat-lava-0'] = s.persist.ach['mat-lava-1'] = 1;
  S.checkAchievements(s, 1);
  assert.ok(s.persist.ach.complete);
});

test('R9-L: an old save (no liquidsCount) keeps its totals and progress; a tap on water breaks it', () => {
  const s = wetRun();
  const w = s._w;
  S.devDigTo(s, 0.02);
  assert.ok(visibleLiquid(s) >= 0, 'liquid still in reach');
  const body = bodyOf(S.serialize(s));
  assert.equal(body.level.snap.liquidsCount, true, 'a new world saves liquidsCount');
  // The same world as an older build saved it: no liquidsCount, totals without liquids, its dealt.
  delete body.level.snap.liquidsCount;
  let liqHp = 0;
  for (let i = 0; i < w.N; i++) if (isLiq(w.orig.type[i])) liqHp += w.orig.hp[i];
  let liqDealt = 0;
  for (let i = 0; i < w.N; i++) if (isLiq(w.orig.type[i]) && w.type[i] === 0) liqDealt += w.orig.hp[i];
  body.level.dealt = s.level.dealt - liqDealt;
  const oldTotal = w.totalHp - liqHp, oldProg = body.level.dealt / oldTotal;
  const r = S.deserialize(rewrap(body));
  assert.ok(r.ok, r.reason);
  const t = r.state, tw = t._w;
  assert.equal(tw.liquidsCount, false);
  assert.ok(Math.abs(tw.totalHp - oldTotal) < 1e-3 * oldTotal, 'loaded totalHp keeps the old totals (no liquids)');
  assert.ok(Math.abs(S.progress(t) - oldProg) < 1e-9, `progress unchanged ${S.progress(t)} = ${oldProg}`);
  // A tap on water breaks it, without moving that world's progress.
  const cell = visibleLiquid(t);
  assert.ok(cell >= 0);
  const p0 = S.progress(t), sh0 = t.persist.shards;
  let n = 0;
  while (isLiq(tw.type[cell]) && n++ < 50) { const rr = S.tap(t, cell); assert.equal(rr.splash, true); }
  assert.equal(tw.type[cell], 0, 'the liquid broke');
  assert.equal(S.progress(t), p0, 'an old world\'s liquids do not count toward its progress');
  assert.ok(t.persist.shards > sh0, 'they still give shards');
  // Saved again, the flag stays off; a new world turns it on.
  const again = S.deserialize(S.serialize(t));
  assert.equal(again.state._w.liquidsCount, false);
  assert.equal(bodyOf(S.serialize(t)).level.snap.liquidsCount, false);
});

test('R9-L: an old save whose Completionist is claimed keeps it', () => {
  const s = S.newRun('r9l-old-ach');
  s.persist.ach.complete = 1; s.persist.claimed.complete = true;
  const r = S.deserialize(S.serialize(s));
  S.checkAchievements(r.state, 1);
  assert.equal(r.state.persist.ach.complete, 1);
  assert.equal(r.state.persist.claimed.complete, true);
});

test('R9-L: save/load mid-pond keeps the damaged and moved liquid; deterministic', () => {
  const run = () => {
    const { s, w, F } = pondRun('r9l-det');
    S.devBreak(s, F(0, 0, 1));
    S.devBreak(s, F(1, 0, 2));
    for (let k = 0; k < 5; k++) S.step(s, 1, ON);
    const back = S.deserialize(S.serialize(s)).state;
    assert.deepEqual(Array.from(back._w.type), Array.from(w.type));
    assert.ok(Math.abs(S.progress(back) - S.progress(s)) < 1e-9);
    s.persist.shards = 1e12;
    S.placeCrew(s, 1, F(0, 0, 0));
    for (let k = 0; k < 120; k++) S.step(s, 1, ON);
    return cyrb53(Buffer.from(w.type.buffer).toString('base64')) + ':' + s.level.dealt + ':' + s.persist.shards;
  };
  assert.equal(run(), run(), 'same seed and actions give an identical w.type');
});
