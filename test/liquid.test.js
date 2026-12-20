// L1 (design-r7 item 4): liquids are not dug. A tap splashes, crew never target liquids,
// and liquids are not part of a world's totals (totalHp, blockCount, the 90% gate).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { GAME, CREW } from '../src/content.js';
import { MATERIALS, MAT, BIOMES, FAMILIES } from '../src/data.js';
import { generateWorld, isDiggable, NEIGHBORS6, coords } from '../src/world.js';
import { cyrb53 } from '../src/rng.js';

const rewrap = (body) => { const b = JSON.stringify(body); return JSON.stringify({ v: body.v, hash: cyrb53(b), body: b }); };
const bodyOf = (text) => JSON.parse(JSON.parse(text).body);
const isLiq = (t) => t !== 0 && !!MATERIALS[t].liquid;

// A run whose first world has plenty of liquid cells touching open air.
function wetRun() {
  for (let k = 0; k < 40; k++) {
    const s = S.newRun('l1-wet-' + k);
    const w = s._w;
    let n = 0;
    for (let i = 0; i < w.N; i++) if (isLiq(w.type[i])) n++;
    if (n > 30 && visibleLiquid(s) >= 0) return s;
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
function visibleLiquid(s) {
  const w = s._w;
  for (let i = 0; i < w.N; i++) if (isLiq(w.type[i]) && touchesReachAir(w, i)) return i;
  return -1;
}

test('L1: liquids are not diggable; world totals skip them', () => {
  for (const name of ['water', 'lava', 'toxic']) assert.equal(isDiggable(MAT[name]), false, `${name} is not diggable`);
  assert.equal(isDiggable(MAT.stone), true);
  // One world per family (each family has its own liquid).
  for (let f = 0; f < FAMILIES.length; f++) {
    const b = BIOMES.findIndex((x) => x.family === f);
    const w = generateWorld('l1-tot-' + f, 1 + f * 7, b);
    let hp = 0, n = 0, liq = 0;
    for (let i = 0; i < w.N; i++) {
      const t = w.type[i];
      if (isLiq(t)) { liq++; assert.equal(w.hp[i], 0, 'a liquid has no hit points'); continue; }
      if (t && !MATERIALS[t].core) { hp += MATERIALS[t].hp * w.scale; n++; }
    }
    assert.equal(w.blockCount, n, `family ${f}: blockCount skips liquids`);
    assert.ok(Math.abs(w.totalHp - hp) / hp < 1e-4, `family ${f}: totalHp skips liquids`);
    assert.ok(liq / (liq + n) <= 0.04 + 1e-9, `family ${f}: liquid share ${liq / (liq + n)} ≤ 4%`);
  }
});

test('L1: a tap on a liquid splashes and does no damage', () => {
  const s = wetRun();
  const w = s._w, cell = visibleLiquid(s);
  const t0 = w.type[cell], hp0 = w.hp[cell], dealt0 = s.level.dealt, shards0 = s.persist.shards, taps0 = s.persist.stats.taps, blocks0 = s.persist.stats.blocks;
  s.events.length = 0;
  for (let k = 0; k < 50; k++) {
    const r = S.tap(s, cell, -1);
    assert.equal(r.ok, true);
    assert.equal(r.splash, true);
    assert.equal(r.broke, false);
  }
  assert.equal(w.type[cell], t0, 'the liquid is still there');
  assert.equal(w.hp[cell], hp0);
  assert.equal(s.level.dealt, dealt0, 'no progress');
  assert.equal(s.persist.shards, shards0, 'no shards');
  assert.equal(s.persist.stats.blocks, blocks0);
  assert.equal(s.persist.stats.taps, taps0, 'a splash is not a dig tap');
  const splashes = s.events.filter((e) => e.kind === 'splash');
  assert.equal(splashes.length, 50);
  assert.equal(splashes[0].cell, cell);
  assert.equal(splashes[0].mat, MATERIALS[t0].name);
  assert.ok(!s.events.some((e) => e.kind === 'break'), 'nothing breaks');
  assert.ok(s.persist.blocksFound[MATERIALS[t0].name], 'the first splash collects the liquid');
  assert.equal(s.events.filter((e) => e.kind === 'blockFound').length, 1, 'only once');
  assert.ok(!w.frontier.has(cell), 'a liquid is never on the frontier');
});

test('L1: crew never target or damage a liquid (online and catch-up)', () => {
  const s = wetRun();
  const w = s._w;
  const liq0 = [];
  for (let i = 0; i < w.N; i++) if (isLiq(w.type[i])) liq0.push(i);
  s.persist.shards = 1e9;
  // Stand the crew in open air right beside the liquids, so liquids are the nearest cells.
  const air = [];
  for (const i of liq0) {
    const [x, y, z] = coords(w, i);
    for (const [dx, dy, dz] of NEIGHBORS6) {
      const j = (x + dx) + w.G * ((y + dy) + w.G * (z + dz));
      if (j >= 0 && j < w.N && w.type[j] === 0 && w.reach[j] && !air.includes(j)) air.push(j);
    }
    if (air.length >= 24) break;
  }
  let placed = 0;
  for (const [k, a] of air.entries()) if (S.placeCrew(s, k % CREW.types.length, a).ok) placed++;
  assert.ok(placed > 0, 'some crew placed');
  for (let k = 0; k < 600; k++) {
    S.step(s, 1, { online: true });
    for (const u of s.level.units) if (u.target >= 0) assert.ok(!isLiq(w.type[u.target]), 'crew target is never a liquid');
  }
  S.step(s, 3600 * 4, {}); // catch-up path
  // A liquid only leaves by spilling out of a cut-off piece, never by a hit. Since L2 it may also
  // flow (move one cell, volume kept): the liquid count drops only by the spilled cells.
  const spills = s.events.filter((e) => e.kind === 'break' && e.source === 'spill').length;
  let liqNow = 0;
  for (let i = 0; i < w.N; i++) if (isLiq(w.type[i])) liqNow++;
  assert.equal(liqNow, liq0.length - spills, 'liquid cells were never dug (only spilled or moved)');
  for (const e of s.events) if (e.kind === 'break' && MATERIALS[MAT[e.mat]].liquid) assert.equal(e.source, 'spill', 'no liquid is hit to break');
  for (const name of ['water', 'lava', 'toxic']) assert.ok(!s.persist.stats.matBlocks[name], `${name} never counts as a dug block`);
  assert.ok(s.persist.stats.blocks > 0, 'the crew did dig solid blocks');
});

test('L1: progress and the 90% gate count solid blocks only', () => {
  const s = wetRun();
  const w = s._w;
  let left = 0;
  for (let i = 0; i < w.N; i++) left += w.hp[i];
  assert.ok(Math.abs(left - w.totalHp) < 1, 'all hit points are solid hit points');
  S.devDigTo(s, GAME.gate - 0.002);
  assert.equal(s.level.endOffered, false);
  const spilled = new Set(s.events.filter((e) => e.kind === 'break' && e.source === 'spill').map((e) => e.cell));
  for (let i = 0; i < w.N; i++) if (isLiq(w.orig.type[i])) assert.ok(isLiq(w.type[i]) || spilled.has(i), 'digging to the gate never digs a liquid');
  S.devDigTo(s, GAME.gate + 0.001);
  assert.equal(s.level.endOffered, true, 'the gate opens at 90% of the solid hit points');
  assert.ok(S.progress(s) >= GAME.gate && S.progress(s) < GAME.gate + 0.01);
});

test('L1: an old save loads; its progress rises by at most the liquid share (≤ 4%); a crossed gate offers the end', () => {
  const s = wetRun();
  const w = s._w;
  // Old totals included liquids. Build an old-style save: dig 60%, and break some liquids like the
  // old game did (broken bits for liquid cells).
  S.devDigTo(s, 0.6);
  const liq = [];
  for (let i = 0; i < w.N; i++) if (isLiq(w.type[i])) liq.push(i);
  const body = bodyOf(S.serialize(s));
  const bits = Buffer.from(body.level.broken, 'base64');
  const brokenLiq = liq.slice(0, Math.floor(liq.length / 2));
  for (const i of brokenLiq) bits[i >> 3] |= 1 << (i & 7);
  body.level.broken = bits.toString('base64');
  // Old progress: dealt (solids + the broken liquids) over the old total (solids + all liquids).
  let liqHp = 0, brokenLiqHp = 0;
  for (const i of liq) liqHp += MATERIALS[w.orig.type[i]].hp * w.scale;
  for (const i of brokenLiq) brokenLiqHp += MATERIALS[w.orig.type[i]].hp * w.scale;
  const oldTotal = w.totalHp + liqHp, oldProg = (s.level.dealt + brokenLiqHp) / oldTotal;
  const r = S.deserialize(rewrap(body));
  assert.ok(r.ok, r.reason);
  const t = r.state, tw = t._w;
  assert.ok(Math.abs(tw.totalHp - w.totalHp) < 1e-3 * w.totalHp, 'loaded totalHp skips liquids');
  const p = S.progress(t);
  assert.ok(p >= oldProg - 1e-9 && p <= oldProg + 0.04, `progress ${p} vs old ${oldProg}`);
  for (const i of brokenLiq) assert.equal(tw.type[i], 0, 'liquids the old game broke stay air');
  for (let i = 0; i < tw.N; i++) assert.ok(!(isLiq(tw.type[i]) && tw.frontier.has(i)), 'no liquid on the frontier after load');

  // A save under the old gate that crosses it under the new totals: on load the gate check offers
  // the world-end card.
  let s2 = null, target = 0, oldP = 0;
  for (let k = 0; k < 40 && !s2; k++) {
    const c = S.newRun('l1-gate-' + k), cw = c._w;
    let L = 0;
    for (let i = 0; i < cw.N; i++) if (isLiq(cw.type[i])) L += MATERIALS[cw.type[i]].hp * cw.scale;
    const op = ((GAME.gate + 0.0005) * cw.totalHp) / (cw.totalHp + L); // old progress of a save at gate + 0.05%
    if (op < GAME.gate - 0.0005) { s2 = c; target = GAME.gate + 0.0005; oldP = op; }
  }
  assert.ok(s2, 'a world whose liquids lift a save under the old gate past it');
  S.devDigTo(s2, target);
  const b2 = bodyOf(S.serialize(s2));
  b2.level.endOffered = false; b2.level.offer = null; // as saved by the old game, under its gate
  const r2 = S.deserialize(rewrap(b2));
  assert.ok(r2.ok, r2.reason);
  const t2 = r2.state;
  assert.equal(t2.level.endOffered, false);
  assert.ok(S.progress(t2) >= GAME.gate && S.progress(t2) <= oldP + 0.04, `old ${oldP} → new ${S.progress(t2)}`);
  S.step(t2, 1, { online: true });
  assert.equal(t2.level.endOffered, true, 'the world-end card is offered');
  assert.ok(t2.events.some((e) => e.kind === 'worldEnd'));
});

test('L1: the sim stays deterministic with splashes', () => {
  const run = () => {
    const s = wetRun();
    const cell = visibleLiquid(s);
    for (let k = 0; k < 20; k++) { S.tap(s, cell); S.step(s, 0.5, { online: true }); }
    S.devDigTo(s, 0.2);
    return cyrb53(Buffer.from(s._w.type.buffer).toString('base64')) + ':' + s.level.dealt + ':' + s.persist.shards;
  };
  assert.equal(run(), run());
});
