// E2 (design-r7 items 10 and 1, owner decision): economy v2 numbers and tool block costs.
// Tool upgrades take gems AND blocks from the wallet of the tool's group.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { TOOLS, CREW, GAME } from '../src/content.js';
import { MATERIALS, FAMILIES } from '../src/data.js';
import { cyrb53 } from '../src/rng.js';

const rewrap = (body) => { const b = JSON.stringify(body); return JSON.stringify({ v: body.v, hash: cyrb53(b), body: b }); };
const bodyOf = (text) => JSON.parse(JSON.parse(text).body);

test('economy: toolCost gives gems, blocks and the group; blocks follow the planet', () => {
  const s = S.newRun('e2-cost');
  const gc = S.groupCounts(s._w.orig.type);
  const m = TOOLS.maxTier(s._w.family);
  TOOLS.classes.forEach((g, cls) => {
    const c = S.toolCost(s, cls);
    assert.equal(c.group, g);
    assert.equal(c.gems, TOOLS.cost(1, 1, S.toolShare(s, cls)));
    assert.equal(c.blocks, TOOLS.blocks(1, gc[g], m, 1, s.level.blockStart[g]));
    assert.ok(c.blocks <= Math.floor(TOOLS.tier1Cap * s.level.blockStart[g]), 'B1: tier 1 costs at most half the wallet at world start');
  });
  s.level.blockStart.pick = 60000;
  assert.ok(S.toolCost(s, 1).blocks > 100, 'a carried rock wallet makes the pick cost real rock');
  // After the ramp, a full ladder costs carryKeep × B0 + digShare × G, on every family.
  for (let mt = 2; mt <= 8; mt++) for (const b0 of [0, 30000]) {
    let sum = 0;
    for (let t = 1; t <= mt; t++) sum += TOOLS.blocks(t, 20000, mt, 40, b0);
    const want = TOOLS.carryKeep * b0 + TOOLS.digShare * 20000;
    // B1: tier 1 is capped at tier1Cap × B0, so the ladder may cost up to one tier-1 share less.
    const t1 = want / (mt * (mt + 1) / 2) + TOOLS.blockMin;
    assert.ok(sum >= want - t1 && sum <= want + mt * TOOLS.blockMin, `max tier ${mt}, B0 ${b0}: ${sum}`);
    if (b0) assert.ok(TOOLS.blocks(1, 20000, mt, 1, b0) < TOOLS.blocks(1, 20000, mt, 40, b0), 'world 1 pays less');
  }
});

test('economy: buyTool spends gems and blocks; lifetime unchanged; reason blocks', () => {
  const s = S.newRun('e2-spend');
  const P = s.persist;
  s.level.blockStart.pick = 60000; // as if 60k rock were carried in
  const c = S.toolCost(s, 1);
  P.gems = 100;
  assert.equal(S.buyTool(s, 1).reason, 'blocks', 'gems are enough, rock is not');
  assert.equal(P.gems, 100, 'nothing taken on a no');
  // Rock in the wallet: most-held kind first.
  P.stats.matBlocks = { stone: c.blocks - 5, 'coal ore': 8, 'iron ore': 3, dirt: 500 };
  assert.ok(c.blocks - 5 > 8);
  const life = { ...P.stats.matBlocks };
  const before = S.groupBalance(s, 'pick');
  P.gems = 0;
  assert.equal(S.buyTool(s, 1).reason, 'gems');
  P.gems = 100;
  const r = S.buyTool(s, 1);
  assert.ok(r.ok);
  assert.equal(P.gems, 100 - c.gems, 'gems taken');
  assert.equal(S.groupBalance(s, 'pick'), before - c.blocks, 'rock balance drops by the price');
  assert.deepEqual(P.blockSpent, { stone: c.blocks - 5, 'coal ore': 5 }, 'most-held kinds first');
  assert.deepEqual(P.stats.matBlocks, life, 'lifetime unchanged');
  assert.equal(S.groupBalance(s, 'shovel'), 500, 'other groups untouched');
  assert.equal(S.blockBalance(s, 'iron ore'), 3);
  // The spend survives a save.
  const back = S.deserialize(S.serialize(s));
  assert.ok(back.ok);
  assert.equal(S.groupBalance(back.state, 'pick'), before - c.blocks);
});

test('economy: the crew refills the wallet within a world (never a wall)', () => {
  // From an empty wallet a full ladder costs digShare of each group; the 90% gate digs more than that.
  assert.ok(TOOLS.digShare <= 0.85 && TOOLS.carryKeep <= 1);
  for (const [seed, wn] of [['e2-a', 1], ['e2-b', 1], ['e2-c', 40], ['e2-d', 55]]) {
    let s = S.newRun(seed);
    if (wn > 1) { const b = bodyOf(S.serialize(s)); b.world = wn; b.level.world = wn; delete b.level.snap; s = S.deserialize(rewrap(b)).state; }
    assert.equal(s.world, wn);
    const gc = S.groupCounts(s._w.orig.type);
    const max = TOOLS.maxTier(s._w.family);
    S.devDigTo(s, GAME.gate);
    const dug = { shovel: 0, pick: 0, axe: 0 };
    for (const [name, n] of Object.entries(s.persist.stats.matBlocks)) { const m = MATERIALS.find((x) => x.name === name); if (m.tool && !m.liquid) dug[m.tool] += n; }
    for (const g of TOOLS.classes) {
      let ladder = 0;
      for (let t = 1; t <= max; t++) ladder += TOOLS.blocks(t, gc[g], max, wn);
      assert.ok(gc[g] < 50 || ladder <= dug[g], `${seed} ${g}: ladder ${ladder}, dug ${dug[g]} of ${gc[g]}`);
    }
    // From an empty wallet, one world buys every tool of this family.
    s.persist.gems = 1e6;
    for (const cls of [1, 0, 2]) {
      if (gc[TOOLS.classes[cls]] < 50) continue;
      for (let t = 1; t <= max; t++) assert.ok(S.buyTool(s, cls).ok, `${seed} w${wn} cls ${cls} tier ${t}`);
    }
  }
});

test('economy: tool purchases are deterministic', () => {
  const run = () => {
    const s = S.newRun('e2-det');
    S.devDigTo(s, 0.5);
    s.persist.gems = 500;
    for (let i = 0; i < 6; i++) for (const cls of [1, 0, 2]) S.buyTool(s, cls);
    return JSON.stringify([s.persist.blockSpent, s.level.tools, s.persist.gems]);
  };
  assert.equal(run(), run());
});

test('economy: design-r7 item 10 numbers', () => {
  for (let k = 1; k < CREW.types.length; k++) {
    const a = CREW.types[k - 1], b = CREW.types[k];
    assert.ok(b.cost > a.cost, `${b.id} price`);
    assert.ok(b.hitsPerSec / b.cost < a.hitsPerSec / a.cost, `${b.id} hits per shard`);
  }
  assert.equal(CREW.costGrowth, 1.4);
  assert.ok(TOOLS.cost(TOOLS.maxTier(8), 66) <= 30);
  for (let t = 1; t < TOOLS.mult.length; t++) assert.ok(TOOLS.mult[t] > TOOLS.mult[t - 1]);
  assert.equal(GAME.worldGrowth, undefined);
  assert.equal(TOOLS.cost(1, 1), 3);
});

// E2.3: the gem price follows the tool group's share of the pristine planet's non-liquid blocks.
test('economy: E2.3 tool gem price by the tool\'s share of the planet', () => {
  const base = (t, w) => Math.round((1 + 2 * t) * (1 + 0.01 * (w - 1)));
  for (const w of [1, 20, 66]) for (let t = 1; t <= 8; t++) {
    assert.equal(TOOLS.cost(t, w), base(t, w), 'no share: full price');
    assert.equal(TOOLS.cost(t, w, 0.9), base(t, w), 'share ≥ 0.7: full price');
    assert.equal(TOOLS.cost(t, w, 0.7), base(t, w));
    assert.equal(TOOLS.cost(t, w, 0.35), Math.max(1, Math.round((1 + 2 * t) * (1 + 0.01 * (w - 1)) * 0.5)));
    assert.equal(TOOLS.cost(t, w, 0), Math.max(1, Math.round((1 + 2 * t) * (1 + 0.01 * (w - 1)) * 0.25)), 'floor: a quarter');
    assert.ok(TOOLS.cost(t, w, 0) >= 1, 'minimum 1 gem');
  }
  const s = S.newRun('e23-share');
  const gc = S.groupCounts(s._w.orig.type), all = gc.shovel + gc.pick + gc.axe;
  let sum = 0;
  TOOLS.classes.forEach((g, cls) => {
    const share = S.toolShare(s, cls);
    assert.equal(share, gc[g] / all);
    sum += share;
    assert.equal(S.toolCost(s, cls).gems, TOOLS.cost(1, s.world, share));
  });
  assert.ok(Math.abs(sum - 1) < 1e-9, 'the shares add up to 1');
});

test('economy: an old save mid-world keeps its block scale and totalHp', () => {
  const s = S.newRun('e2-scale');
  S.devDigTo(s, 0.3);
  const b = bodyOf(S.serialize(s));
  const oldScale = s._w.scale * 1.7; // as if made under the old curve
  b.level.snap.scale = oldScale;
  const r = S.deserialize(rewrap(b));
  assert.ok(r.ok, r.reason);
  assert.equal(r.state._w.scale, oldScale);
  const w = r.state._w;
  let sum = 0;
  for (let i = 0; i < w.N; i++) if (MATERIALS[w.orig.type[i]] && !MATERIALS[w.orig.type[i]].air && !MATERIALS[w.orig.type[i]].core) sum += MATERIALS[w.orig.type[i]].hp * oldScale;
  assert.ok(Math.abs(w.totalHp - sum) / sum < 1e-3, 'totalHp from the saved scale (R9-L: liquids included in a new world)');
});

test('economy: block prices spend the carry; the ladder never exceeds B0 + 0.85 G', () => {
  const G = 20000;
  for (let m = 2; m <= 8; m++) for (const b0 of [0, 5000, 17000, 60000, 400000]) for (const w of [1, 3, 7, 40]) {
    let sum = 0;
    for (let t = 1; t <= m; t++) sum += TOOLS.blocks(t, G, m, w, b0);
    assert.ok(sum <= b0 + 0.85 * G + m * (TOOLS.blockMin + 1), `m ${m} b0 ${b0} w ${w}: ${sum}`);
  }
  assert.ok(TOOLS.blocks(3, G, 5, 40, 200000) > TOOLS.blocks(3, G, 5, 40, 0), 'a big carry raises the price');
});

test('economy: blockStart is the wallet at world start; a new world takes a new one', () => {
  const s = S.newRun('e2-start');
  assert.deepEqual(s.level.blockStart, { shovel: 0, pick: 0, axe: 0 });
  const c0 = S.toolCost(s, 1).blocks;
  S.devDigTo(s, GAME.gate);
  assert.deepEqual(s.level.blockStart, { shovel: 0, pick: 0, axe: 0 }, 'fixed during the world');
  assert.equal(S.toolCost(s, 1).blocks, c0, 'digging does not move the price');
  S.nextWorld(s);
  assert.deepEqual(s.level.blockStart, S.groupBalances(s));
  assert.ok(s.level.blockStart.pick > 0);
});

test('economy: old save without blockStart loads; blockStart = the balance now; validate() keeps it', () => {
  const s = S.newRun('e2-old');
  S.devDigTo(s, 0.4);
  const b = bodyOf(S.serialize(s));
  delete b.level.blockStart;
  const r = S.deserialize(rewrap(b));
  assert.ok(r.ok, r.reason);
  assert.deepEqual(r.state.level.blockStart, S.groupBalances(r.state));
  s.level.blockStart = { shovel: 7, pick: 9, axe: 1 };
  const r2 = S.deserialize(S.serialize(s));
  assert.deepEqual(r2.state.level.blockStart, { shovel: 7, pick: 9, axe: 1 });
  const b3 = bodyOf(S.serialize(s));
  b3.level.blockStart = { shovel: 'x', pick: -1 };
  const r3 = S.deserialize(rewrap(b3));
  assert.deepEqual(r3.state.level.blockStart, S.groupBalances(r3.state), 'a bad value falls back to the balance');
});

// E2.1 gem lumps: the world-end reward is paid over the next world, 10% per 10% of dig progress.
const toNext = (s, shards = 400000) => {
  S.devDigTo(s, GAME.gate);
  s.persist.shards = shards;
  const want = S.convertGems(s);
  S.chooseReward(s, 0);
  const g0 = s.persist.gems;
  S.nextWorld(s);
  return { want, clear: s.persist.gems - g0 };
};

test('gem lumps: reward gems arrive 10% per 10% of the next world, the rest at its end', () => {
  const s = S.newRun('e21-a');
  const { want } = toNext(s);
  assert.ok(want >= 20, `reward ${want}`);
  assert.equal(s.level.pendingGems, want);
  assert.equal(s.level.pendingTotal, want);
  let last = s.persist.gems;
  for (const p of [0.05, 0.1, 0.25, 0.5, 0.8]) {
    S.devDigTo(s, p);
    const paid = want - s.level.pendingGems;
    assert.equal(paid, Math.floor(want * Math.floor(S.progress(s) * 10 + 1e-9) / 10), `at ${p}`);
    assert.ok(s.persist.gems >= last);
    last = s.persist.gems;
  }
  const before = s.persist.gems + s.level.pendingGems;
  S.devDigTo(s, GAME.gate);
  assert.equal(s.level.pendingGems, 0, 'all paid at the world end');
  assert.equal(s.persist.gems, before, 'nothing lost, nothing doubled');
});

test('gem lumps: catch-up releases the same gems as online play; deterministic', () => {
  const mk = () => { const s = S.newRun('e21-b'); toNext(s); s.persist.shards = 1e9; for (let i = 0; i < 8; i++) S.placeCrew(s, 2, (() => { const w = s._w; for (const f of w.frontier) for (const d of [1, -1, w.G, -w.G, w.G * w.G, -w.G * w.G]) { const j = f + d; if (j >= 0 && j < w.N && w.type[j] === 0 && w.reach[j]) return j; } return -1; })()); return s; };
  const a = mk(), b = mk();
  for (let t = 0; t < 4000; t++) S.step(a, 1, { online: false });
  S.catchUp(b, 4000);
  const relA = a.level.pendingTotal - a.level.pendingGems, relB = b.level.pendingTotal - b.level.pendingGems;
  assert.ok(S.progress(b) >= 0.1, `catch-up dug ${S.progress(b).toFixed(2)}`);
  assert.equal(relB, Math.floor(b.level.pendingTotal * Math.floor(S.progress(b) * 10 + 1e-9) / 10), 'catch-up pays by progress');
  assert.ok(Math.abs(relA - relB) <= Math.ceil(a.level.pendingTotal / 10), `online ${relA}, catch-up ${relB}`);
  const c = mk();
  S.catchUp(c, 4000);
  assert.equal(c.level.pendingGems, b.level.pendingGems, 'deterministic');
});

test('gem lumps: old save without pendingGems loads as 0; validate() keeps it', () => {
  const s = S.newRun('e21-c');
  toNext(s);
  S.devDigTo(s, 0.35);
  const left = s.level.pendingGems;
  assert.ok(left > 0);
  const r = S.deserialize(S.serialize(s));
  assert.equal(r.state.level.pendingGems, left);
  assert.equal(r.state.level.pendingTotal, s.level.pendingTotal);
  const b = bodyOf(S.serialize(s));
  delete b.level.pendingGems; delete b.level.pendingTotal; delete b.level.rewardPending;
  const r2 = S.deserialize(rewrap(b));
  assert.ok(r2.ok);
  assert.equal(r2.state.level.pendingGems, 0);
  b.level.pendingGems = 'x';
  assert.equal(S.deserialize(rewrap(b)).state.level.pendingGems, 0);
});

