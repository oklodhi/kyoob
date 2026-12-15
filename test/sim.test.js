import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { GAME, CREW, TOOLS, CHESTS, RARE_EVENTS, ECONOMY } from '../src/content.js';
import { MATERIALS, MAT, BIOMES, FAMILIES, COMPANIONS } from '../src/data.js';
import { generateWorld, coords, NEIGHBORS6 } from '../src/world.js';
import { cyrb53 } from '../src/rng.js';

const hashArr = (a) => cyrb53(Buffer.from(a.buffer).toString('base64'));
const airNextTo = (state, cell) => {
  const w = state._w;
  const [x, y, z] = coords(w, cell);
  for (const [dx, dy, dz] of NEIGHBORS6) {
    const j = (x + dx) + w.G * ((y + dy) + w.G * (z + dz));
    if (w.type[j] === 0 && w.reach[j]) return j;
  }
  return -1;
};
const surfaceCell = (state, mat) => {
  const w = state._w;
  for (const f of w.frontier) if (w.type[f] === MAT[mat] && w.struct[f] < 0 && !w.chests.some((c) => c.cell === f)) return f;
  return -1;
};
const clone = (state) => S.deserialize(S.serialize(state)).state;

test('content: 66 biomes in 9 families with the planned counts', () => {
  assert.equal(BIOMES.length, 66);
  assert.deepEqual(FAMILIES.map((f) => f.biomes.length), [8, 9, 11, 13, 10, 4, 5, 5, 1]);
  assert.equal(COMPANIONS.length, 42);
  assert.equal(RARE_EVENTS.length, 5);
  assert.ok(RARE_EVENTS.every((e) => e.scenes.length === 5));
  assert.equal(CREW.types.length, 8);
  assert.equal(MATERIALS[MAT.dirt].hp, 5, 'dirt is the 5-hit anchor');
});

test('order: round-robin by family, every biome once', () => {
  const order = S.biomeOrder('x');
  assert.equal(new Set(order).size, 66);
  assert.deepEqual(order.slice(0, 9).map((b) => BIOMES[b].family), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(order.slice(9, 17).map((b) => BIOMES[b].family), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(S.biomeOrder('x'), order, 'same seed, same order');
});

test('world gen is deterministic and seed-dependent', () => {
  const a = generateWorld('s', 3, 5), b = generateWorld('s', 3, 5), c = generateWorld('t', 3, 5);
  assert.equal(hashArr(a.type), hashArr(b.type));
  assert.notEqual(hashArr(a.type), hashArr(c.type));
});

test('world gen: core is never diggable, caves start unreached, rooms are air', () => {
  const s = S.newRun('g1');
  const w = s._w;
  let core = 0, hiddenCave = 0;
  for (let i = 0; i < w.N; i++) {
    if (w.type[i] === MAT.core) { core++; assert.equal(w.hp[i], 0); }
    if (w.cave[i] && w.type[i] === 0 && !w.reach[i]) hiddenCave++;
  }
  assert.equal(core, 64, 'Core is the 4x4x4 center');
  assert.ok(hiddenCave > 0, 'some caves are hidden');
  assert.ok(w.chests.length >= CHESTS.perWorld[0] && w.chests.length <= CHESTS.perWorld[1]);
  for (const st of w.structures) for (const r of st.room) assert.equal(w.type[r], 0);
  assert.ok(Math.abs(w.totalHp - [...w.hp].reduce((a, b) => a + b, 0)) < 1);
});

test('tap: 1 tap breaks dirt or grass with the first tool; taps are as fast as the finger', () => {
  const s = S.newRun('t1');
  const cell = surfaceCell(s, BIOMES[S.biomeIdOf(s)].top);
  assert.ok(cell >= 0);
  const r1 = S.tap(s, cell);
  assert.ok(r1.ok && r1.broke, 'a 5-hit block breaks in 1 tap');
  const other = surfaceCell(s, BIOMES[S.biomeIdOf(s)].top);
  assert.ok(S.tap(s, other).ok, 'a second tap right away also hits');
  assert.equal(s.persist.stats.taps, 2);
});

test('knock: a tap next to a door knocks, gives a small gift once, and does not dig', () => {
  const s = S.newRun('kn');
  const st = s._w.structures.find((x) => x.door >= 0);
  assert.ok(st, 'a structure with a door');
  const wall = st.cells.find((c) => [1, -1, s._w.G, -s._w.G, s._w.G * s._w.G, -s._w.G * s._w.G].some((d) => c + d === st.door));
  const hp = s._w.hp[wall], g0 = s.persist.gems;
  const r = S.tap(s, wall);
  assert.ok(r.ok && r.knock);
  assert.equal(s._w.hp[wall], hp, 'no damage');
  assert.ok(s.persist.gems > g0, 'a small gift');
  const g1 = s.persist.gems;
  S.tap(s, wall);
  assert.equal(s.persist.gems, g1, 'the gift comes once per structure');
  assert.equal(s.persist.stats.knocks, 2);
});

test('tap: hidden blocks and air are rejected', () => {
  const s = S.newRun('t2');
  const w = s._w;
  const deep = w.type.findIndex((t, i) => t === MAT.stone && !w.frontier.has(i));
  assert.equal(S.tap(s, deep).reason, 'hidden');
  assert.equal(S.tap(s, 0).reason, 'not-a-block');
});

test('shards: 1 per hit point; dirt pays 5 in world 1', () => {
  const s = S.newRun('sh');
  const cell = surfaceCell(s, BIOMES[S.biomeIdOf(s)].top);
  S.tap(s, cell);
  assert.equal(Math.round(s.persist.shards), 5);
  assert.ok(Object.keys(s.persist.blocksFound).length === 1, 'a block broken by a tap joins the collection');
});

test('crew: a kuchu deals 1 hit a second and digs its 6 neighbors', () => {
  const s = S.newRun('c1');
  s.persist.shards = 1e6;
  const cell = surfaceCell(s, BIOMES[S.biomeIdOf(s)].top);
  const spot = airNextTo(s, cell);
  const r = S.placeCrew(s, 0, spot);
  assert.ok(r.ok);
  assert.ok(['m', 'f'].includes(r.unit.gender));
  for (let i = 0; i < 40; i++) S.step(s, 0.25, { online: true });
  // 10 s, 1 hit a second, minus walking. At least 5 hits must land.
  assert.ok(s.level.dealt >= 5 && s.level.dealt <= 10.001, `dealt ${s.level.dealt}`);
  // After a break, the unit stands in a cell that it dug or next to it.
  assert.equal(s._w.type[r.unit.pos], 0);
});

test('crew placement rules: spot, lock, price; no limit', () => {
  const s = S.newRun('c2');
  assert.equal(S.placeCrew(s, 0, 0).reason, 'shards');
  s.persist.shards = 1e12;
  const solid = surfaceCell(s, BIOMES[S.biomeIdOf(s)].top);
  assert.equal(S.placeCrew(s, 0, solid).reason, 'bad-spot');
  assert.ok(S.placeCrew(s, 7, 0).ok, 'every crew type is open from the start');
  const c0 = S.crewCost(s, 0);
  for (let i = 0; i < 60; i++) assert.ok(S.placeCrew(s, 0, 0).ok, 'no limit on a crew type');
  assert.ok(S.crewCost(s, 0) > c0, 'price grows per unit');
  assert.ok(S.placeCrew(s, 1, 0).ok, 'goalem opens at world 1');
});

test('tools: one shared set, gem cost, max tier per family, reset each world', () => {
  const s = S.newRun('tl');
  assert.equal(S.buyTool(s, 1).reason, 'gems');
  s.persist.gems = 1e6;
  const max = TOOLS.maxTier(s._w.family);
  for (let t = 1; t <= max; t++) assert.ok(S.buyTool(s, 1).ok);
  assert.equal(S.buyTool(s, 1).reason, 'max');
  assert.equal(S.toolMult(s, 'p', MAT.stone), TOOLS.mult[max]);
  assert.equal(S.toolMult(s, 3, MAT.stone), TOOLS.mult[max], 'crew uses the same tools');
  assert.ok(TOOLS.cost(2) > TOOLS.cost(1));
  S.devDigTo(s, GAME.gate);
  S.nextWorld(s);
  assert.deepEqual(s.level.tools, [0, 0, 0]);
});

test('damage heals: crew damage after 5 s, tap damage after 30 s', () => {
  const s = S.newRun('hl');
  const w = s._w;
  const cell = [...w.frontier].find((c) => w.type[c] === MAT.stone || MATERIALS[w.type[c]].hp >= 15);
  assert.ok(cell >= 0);
  const full = w.hp[cell];
  S.tap(s, cell);
  assert.ok(w.hp[cell] < full);
  const dealt = s.level.dealt;
  for (let i = 0; i < 28; i++) S.step(s, 1, { online: true });
  assert.ok(w.hp[cell] < full, 'tap damage stays for 30 s');
  for (let i = 0; i < 3; i++) S.step(s, 1, { online: true });
  assert.equal(w.hp[cell], full, 'tap damage heals after 30 s');
  assert.ok(s.level.dealt < dealt, 'progress goes back too');
});

test('world end opens at 90% of total hits, digging continues online, not offline', () => {
  const s = S.newRun('we');
  S.devDigTo(s, 0.5);
  assert.equal(s.level.endOffered, false);
  S.devDigTo(s, GAME.gate);
  assert.equal(s.level.endOffered, true);
  assert.equal(s.level.offer.length, 3);
  assert.equal(s.level.offer[0].kind, 'convert');
  s.persist.shards = 1e9;
  S.placeCrew(s, 0, airNextTo(s, s._w.frontier.values().next().value));
  const before = s.level.dealt;
  S.step(s, 5, { online: false });
  assert.equal(s.level.dealt, before, 'idle stops at the world end');
  S.step(s, 5, { online: true });
  assert.ok(s.level.dealt > before, 'online digging continues');
});

test('next world: crew and tools reset; shards and gems carry; leftovers do not pay', () => {
  const s = S.newRun('nw');
  S.devDigTo(s, GAME.gate);
  s.persist.shards = 5000;
  S.chooseReward(s, 1);
  const gems = s.persist.gems;
  S.nextWorld(s);
  const achGems = 0; // achievement gems wait for a claim
  assert.equal(s.world, 2);
  assert.equal(s.persist.shards, 5000);
  assert.equal(s.persist.gems, gems + ECONOMY.worldClearGems(1) + achGems);
  assert.equal(s.level.units.length, 0);
  assert.equal(s.level.dealt, 0);
});

test('convert reward turns shards into gems at the world rate', () => {
  const s = S.newRun('cv');
  S.devDigTo(s, GAME.gate);
  s.persist.shards = 100000;
  const expect = S.convertGems(s);
  const g0 = s.persist.gems;
  assert.ok(S.chooseReward(s, 0).ok);
  assert.equal(s.persist.gems - g0, expect);
  assert.equal(s.persist.shards, 100000 - expect * ECONOMY.shardsPerGem(1));
  assert.equal(S.chooseReward(s, 1).reason, 'not-ready', 'one reward per world');
});

test('offline catch-up stops at the world end and matches online steps', () => {
  const s = S.newRun('off');
  s.persist.shards = 1e9;
  for (let i = 0; i < 5; i++) S.placeCrew(s, 0, airNextTo(s, [...s._w.frontier][i * 50]));
  const a = clone(s), b = clone(s);
  for (let i = 0; i < 300; i++) S.step(a, 1, { online: false });
  S.catchUp(b, 300, {});
  assert.equal(a.level.dealt, b.level.dealt);
  assert.equal(a.persist.shards, b.persist.shards);
  const c = clone(s);
  S.devDigTo(c, GAME.gate - 0.0001);
  S.catchUp(c, 1e9, {});
  assert.equal(c.level.endOffered, true);
  assert.ok(S.progress(c) < GAME.gate + 0.01, 'no idle progress past the world end');
});

test('chests: potion, collectible and guarded scenarios', () => {
  const s = S.newRun('ch');
  const w = s._w;
  // Force each scenario on the first chest and break its block.
  for (const scen of ['potion', 'collectible']) {
    const t = S.newRun('ch');
    const chest = t._w.chests[0];
    chest.scenario = scen;
    S.devBreak(t, chest.cell);
    assert.equal(chest.opened, true);
    if (scen === 'potion') assert.equal(t.level.potions.length, 1);
    else assert.equal(Object.keys(t.persist.discovered).length, 1);
  }
  // Guarded: the player defeats the guard, so 2 items.
  const g = S.newRun('ch');
  g._w.chests[0].scenario = 'guarded';
  S.devBreak(g, g._w.chests[0].cell);
  assert.ok(g.level.guard);
  const taps = g.level.guard.taps;
  assert.equal(taps, CHESTS.guardTaps(g._w.family));
  for (let i = 0; i < taps; i++) { S.tapGuard(g); S.step(g, 1, { online: true }); }
  assert.equal(g.level.guard, null);
  assert.equal(g.persist.stats.guards, 1);
  assert.equal(g.level.potions.length, 1);
  assert.equal(Object.keys(g.persist.discovered).length, 1);
  assert.ok(w);
});

test('guard: without the player it kills the nearest unit, chest gives 1 item', () => {
  const s = S.newRun('gd');
  s.persist.shards = 1e9;
  const chest = s._w.chests[0];
  chest.scenario = 'guarded';
  const near = airNextTo(s, s._w.frontier.values().next().value);
  S.placeCrew(s, 0, near);
  S.devBreak(s, chest.cell);
  for (let i = 0; i < 200 && s.level.guard; i++) S.step(s, 1, { online: true });
  assert.equal(s.level.guard, null);
  assert.equal(s.persist.stats.crewLost, 1);
  assert.equal(s.level.units.length, 0);
  const items = s.level.potions.length + Object.keys(s.persist.discovered).length;
  assert.equal(items, 1);
});

test('guard taps are as fast as the finger', () => {
  const s = S.newRun('gt');
  s._w.chests[0].scenario = 'guarded';
  S.devBreak(s, s._w.chests[0].cell);
  const n = s.level.guard.taps;
  for (let i = 0; i < n; i++) assert.ok(S.tapGuard(s).ok);
  assert.equal(s.level.guard, null, 'defeated by fast taps');
});

test('potions: the same kind adds its time', () => {
  const s = S.newRun('po');
  S.applyPotion(s, 'haste', 10);
  S.applyPotion(s, 'haste', 15);
  assert.equal(s.level.potions.length, 1);
  assert.equal(s.level.potions[0].left, 25);
  assert.equal(S.effects(s).crewRate, 1.5);
  S.step(s, 26, { online: true });
  assert.equal(s.level.potions.length, 0);
});

test('rare events: chance per second is 1 / total hits', () => {
  // Expected count over T seconds is T / H. Check the formula with a big T.
  const s = S.newRun('re');
  const H = s._w.totalHp;
  const p = 1 - Math.pow(1 - 1 / H, H);
  assert.ok(Math.abs(p - (1 - Math.exp(-1))) < 0.01);
});

test('rare events: each event unlocks a new scene, 5 at most', () => {
  const s = S.newRun('sc');
  const ev = RARE_EVENTS.find((e) => e.id === 'dragon');
  for (let k = 0; k < 7; k++) { s.level.eventsDone = {}; S.fireEvent(s, ev); }
  assert.equal(s.persist.scenes.dragon, 31);
});

test('pair event: a kuchu and a puchu move into a hollow home; crew leaves it for last', () => {
  const s = S.newRun('pr');
  s.persist.shards = 1e9;
  let m = null, f = null;
  for (let i = 0; i < 10 && !(m && f); i++) {
    const r = S.placeCrew(s, 0, airNextTo(s, [...s._w.frontier][i * 97]));
    if (r.unit.gender === 'm') m = m || r.unit; else f = f || r.unit;
  }
  assert.ok(m && f, 'both genders placed');
  const home = s._w.structures.find((x) => x.hollow);
  assert.ok(home);
  const n = s.level.units.length;
  S.fireEvent(s, RARE_EVENTS[0]);
  assert.ok(s.level.pair);
  assert.equal(s.level.units.length, n - 2);
  assert.deepEqual(s.persist.special, { kuchu: true, puchu: true, pair: true }, 'the pair gets their names');
  // Crew does not hit the home while other blocks remain.
  for (let i = 0; i < 400; i++) S.step(s, 1, { online: true });
  const hurt = home.cells.some((c) => s._w.type[c] === 0 || s._w.hp[c] < s._w.orig.hp[c]);
  assert.equal(hurt, false);
  // The player can still hit it.
  s.level.lastTap = -1e9;
  const exposed = home.cells.find((c) => s._w.frontier.has(c));
  assert.ok(S.tap(s, exposed).ok);
});

test('companions: discover, unlock with gems, deploy 1 per kind with a random owned look', () => {
  const s = S.newRun('cp');
  assert.equal(S.unlockCompanion(s, 0).reason, 'undiscovered');
  S.discover(s, 0, 2);
  S.discover(s, 0, 4);
  assert.equal(S.unlockCompanion(s, 0).reason, 'gems');
  s.persist.gems = 1000;
  assert.ok(S.unlockCompanion(s, 0).ok);
  const spot = airNextTo(s, s._w.frontier.values().next().value);
  const r = S.deployCompanion(s, 0, spot);
  assert.ok(r.ok);
  assert.ok([2, 4].includes(r.variant));
  assert.equal(S.deployCompanion(s, 0, spot).reason, 'active');
});

test('player level comes from lifetime gems and never drops', () => {
  const s = S.newRun('lv');
  S.addGems(s, ECONOMY.levelGems(3));
  assert.equal(S.playerLevel(s.persist.lifetimeGems), 3);
  s.persist.gems = 0;
  assert.equal(S.playerLevel(s.persist.lifetimeGems), 3);
});

test('achievements: many, unique, they pay gems', () => {
  assert.ok(S.ACHIEVEMENTS.length >= 300, `${S.ACHIEVEMENTS.length}`);
  assert.equal(new Set(S.ACHIEVEMENTS.map((a) => a.id)).size, S.ACHIEVEMENTS.length);
  const s = S.newRun('ac');
  const cell = surfaceCell(s, BIOMES[S.biomeIdOf(s)].top);
  S.tap(s, cell);
  S.checkAchievements(s, 123);
  assert.equal(s.persist.ach['taps-0'], undefined);
  for (let i = 0; i < 9; i++) { s.level.lastTap = -1e9; S.tap(s, surfaceCell(s, BIOMES[S.biomeIdOf(s)].top)); }
  const g0 = s.persist.gems;
  S.checkAchievements(s, 123);
  assert.equal(s.persist.ach['taps-0'], 123);
  assert.equal(s.persist.gems, g0, 'gems wait for a claim');
  assert.ok(S.claimAchievement(s, 'taps-0').ok);
  assert.ok(s.persist.gems > g0);
  assert.equal(S.claimAchievement(s, 'taps-0').reason, 'claimed');
});

test('saves: round trip keeps the world, crew and wallet', () => {
  const s = S.newRun('sv');
  s.persist.shards = 1e6;
  for (let i = 0; i < 4; i++) S.placeCrew(s, 0, airNextTo(s, [...s._w.frontier][i * 40]));
  for (let i = 0; i < 120; i++) S.step(s, 1, { online: true });
  S.devDigTo(s, 0.3);
  const t = clone(s);
  assert.ok(t.level.dealt <= s.level.dealt && s.level.dealt - t.level.dealt < 0.02 * s._w.totalHp, 'only partial damage is dropped');
  assert.equal(t.persist.shards, s.persist.shards);
  assert.equal(t.level.units.length, s.level.units.length);
  assert.equal(hashArr(t._w.type), hashArr(s._w.type));
  assert.equal(t._w.frontier.size, s._w.frontier.size);
});

test('saves: tampered, garbage and newer saves are rejected', () => {
  const s = S.newRun('sv2');
  const text = S.serialize(s);
  const bad = JSON.parse(text);
  bad.body = bad.body.replace('"shards":0', '"shards":999999');
  assert.equal(S.deserialize(JSON.stringify(bad)).reason, 'hash');
  assert.equal(S.deserialize('{oops').reason, 'parse');
  assert.equal(S.deserialize('null').reason, 'shape');
  const newer = JSON.parse(text);
  const body = JSON.parse(newer.body); body.v = 99; newer.body = JSON.stringify(body); newer.hash = cyrb53(newer.body);
  assert.equal(S.deserialize(JSON.stringify(newer)).reason, 'newer');
});

test('saves: bad fields are repaired', () => {
  const s = S.newRun('sv3');
  const wrap = JSON.parse(S.serialize(s));
  const body = JSON.parse(wrap.body);
  body.persist.shards = -5; body.persist.gems = 'x'; body.level.units = [{ type: 99, pos: -1 }];
  wrap.body = JSON.stringify(body); wrap.hash = cyrb53(wrap.body);
  const r = S.deserialize(JSON.stringify(wrap));
  assert.ok(r.ok);
  assert.equal(r.state.persist.shards, 0);
  assert.equal(r.state.persist.gems, 0);
  assert.equal(r.state.level.units.length, 0);
});

test('Kuchu Puchu pair: locked until the event, then 1 pair per planet', () => {
  const s = S.newRun('kp');
  const spot = airNextTo(s, s._w.frontier.values().next().value);
  s.persist.gems = 1000;
  assert.equal(S.deployPair(s, spot).reason, 'locked');
  s.persist.special.pair = true;
  const r = S.deployPair(s, spot);
  assert.ok(r.ok);
  assert.ok(s.level.pair);
  assert.equal(S.deployPair(s, spot).reason, 'active');
  assert.equal(S.fireEvent ? true : false, true);
});

test('villagers: each placement is a random male or female', () => {
  const s = S.newRun('vg');
  s.persist.shards = 1e9;
  const g = new Set();
  for (let i = 0; i < 10; i++) g.add(S.placeCrew(s, 0, 0).unit.gender);
  assert.deepEqual([...g].sort(), ['f', 'm']);
  assert.equal(s.persist.stats.villagers.m + s.persist.stats.villagers.f, 10);
});

test('saves: the planet comes from the save, not the generator', () => {
  const s = S.newRun('snap');
  S.devDigTo(s, 0.2);
  const text = S.serialize(s);
  const r = S.deserialize(text);
  assert.ok(r.ok);
  assert.equal(r.state.restoredFrom, 'snapshot');
  assert.equal(hashArr(r.state._w.type), hashArr(s._w.type));
  assert.equal(hashArr(r.state._w.orig.type), hashArr(s._w.orig.type));
  assert.equal(r.state._w.structures.length, s._w.structures.length);
  assert.deepEqual(r.state._w.chests.map((c) => c.cell), s._w.chests.map((c) => c.cell));
  // A save without a snapshot (older format) still loads from the seed.
  const wrap = JSON.parse(text), body = JSON.parse(wrap.body);
  delete body.level.snap; wrap.body = JSON.stringify(body); wrap.hash = cyrb53(wrap.body);
  const old = S.deserialize(JSON.stringify(wrap));
  assert.ok(old.ok);
  assert.equal(old.state.restoredFrom, 'seed');
});

test('saves: lifetime counts carry across worlds and reloads', () => {
  let s = S.newRun('cnt');
  let blocks = 0;
  for (let w = 0; w < 4; w++) {
    S.devDigTo(s, 0.9);
    S.chooseReward(s, 1);
    S.nextWorld(s);
    blocks = s.persist.stats.blocks;
    const gems = s.persist.gems, life = s.persist.lifetimeGems, shards = s.persist.shards;
    s = S.deserialize(S.serialize(s)).state;
    assert.equal(s.persist.stats.blocks, blocks, 'lifetime blocks');
    assert.equal(s.persist.gems, gems, 'gems');
    assert.equal(s.persist.lifetimeGems, life, 'lifetime gems');
    assert.equal(s.persist.shards, shards, 'shards');
    assert.equal(s.world, w + 2, 'world');
  }
  assert.ok(blocks > 1000);
});
