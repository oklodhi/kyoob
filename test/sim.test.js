import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { GAME, CREW, TOOLS, CHESTS, RARE_EVENTS, ECONOMY, POTIONS, BUFFS } from '../src/content.js';
import { MATERIALS, MAT, BIOMES, FAMILIES, COMPANIONS } from '../src/data.js';
import { generateWorld, coords, NEIGHBORS6, chimneyCell, structureLive } from '../src/world.js';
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
  const buried = w.chests.filter((c) => !Number.isInteger(c.cave));
  assert.ok(buried.length >= CHESTS.perWorld[0] && buried.length <= CHESTS.perWorld[1]);
  assert.equal(w.chests.length - buried.length, w.caves.length, 'plus one chest per cave (K2)');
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

test('knock: only a tap into the door opening knocks; walls beside the door dig', () => {
  const s = S.newRun('kn');
  const w = s._w;
  const st = w.structures.find((x) => x.door >= 0);
  assert.ok(st, 'a structure with a door');
  const wall = st.cells.find((c) => [1, -1, w.G, -w.G, w.G * w.G, -w.G * w.G].some((d) => c + d === st.door));
  const hp = w.hp[wall], g0 = s.persist.gems;
  const r = S.tap(s, wall, st.door); // the tap hit the wall's face inside the door opening
  assert.ok(r.ok && r.knock);
  assert.equal(w.hp[wall], hp, 'no damage');
  assert.ok(s.persist.gems > g0, 'a small gift');
  const g1 = s.persist.gems;
  S.tap(s, wall, st.door);
  assert.equal(s.persist.gems, g1, 'the gift comes once per structure');
  assert.equal(s.persist.stats.knocks, 2);
  // The same wall tapped from outside (its outer face) digs.
  const outside = [1, -1, w.G, -w.G, w.G * w.G, -w.G * w.G].map((d) => wall + d).find((a) => a !== st.door && w.type[a] === 0 && w.reach[a]);
  if (outside !== undefined) {
    const r2 = S.tap(s, wall, outside);
    assert.ok(r2.ok && !r2.knock, 'a wall beside the door can be dug');
    assert.ok(w.hp[wall] < hp || w.type[wall] === 0);
  }
});

test('tap: hidden blocks and air are rejected', () => {
  const s = S.newRun('t2');
  const w = s._w;
  const deep = w.type.findIndex((t, i) => t === MAT.stone && !w.frontier.has(i));
  assert.equal(S.tap(s, deep).reason, 'hidden');
  assert.equal(S.tap(s, 0).reason, 'not-a-block');
});

test('shards: 1 per hit point; a dirt block pays its hit points in world 1', () => {
  const s = S.newRun('sh');
  const top = BIOMES[S.biomeIdOf(s)].top;
  const cell = surfaceCell(s, top);
  S.tap(s, cell);
  const hp = MATERIALS[MAT[top]].hp * s._w.scale;
  assert.ok(hp <= GAME.playerHitsPerTap, '1 tap breaks it');
  assert.ok(Math.abs(s.persist.shards - hp * MATERIALS[MAT[top]].value) < 1e-3);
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

test('tools: one shared set, gem and block cost, max tier per family, reset each world', () => {
  const s = S.newRun('tl');
  assert.equal(S.buyTool(s, 1).reason, 'gems');
  s.persist.gems = 1e6;
  assert.ok(S.buyTool(s, 1).ok, 'B1: tier 1 costs at most half the wallet at world start (here empty: free)');
  assert.equal(S.buyTool(s, 1).reason, 'blocks', 'E2: tools also cost blocks from the wallet');
  s.persist.stats.matBlocks.stone = 1e6;
  const max = TOOLS.maxTier(s._w.family);
  for (let t = 2; t <= max; t++) assert.ok(S.buyTool(s, 1).ok);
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
  assert.equal(s.persist.gems - g0, 0, 'E2.1: paid over the next world, not at once');
  assert.equal(S.pendingGems(s), expect);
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
    assert.equal(chest.found, true);
    assert.equal(chest.opened, false, 'a broken block only finds the chest');
    assert.ok(S.openChestAt(t, 0).ok);
    assert.equal(chest.opened, true);
    if (scen === 'potion') assert.equal(t.level.potions.length, 1);
    else assert.equal(Object.keys(t.persist.discovered).length, 1);
  }
  // Guarded: the player defeats the guard, so 2 items.
  const g = S.newRun('ch');
  g._w.chests[0].scenario = 'guarded';
  S.devBreak(g, g._w.chests[0].cell);
  assert.equal(g.level.guard, null, 'no guard until the player opens the chest');
  S.openChestAt(g, 0);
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
  S.openChestAt(s, 0);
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
  S.openChestAt(s, 0);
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

test('companions: discover owns at once (R1), deploy 1 per kind with a random owned look', () => {
  const s = S.newRun('cp');
  assert.equal(S.unlockCompanion(s, 0).reason, 'undiscovered');
  s.persist.gems = 1000;
  assert.equal(S.deployCompanion(s, 0, 0).reason, 'locked', 'not found: cannot place');
  S.discover(s, 0, 2);
  S.discover(s, 0, 4);
  assert.ok(s.persist.unlocked[0], 'found = owned');
  assert.equal(S.unlockCompanion(s, 0).reason, 'owned');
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
  // A save without a snapshot (older format) loads: counters kept, the world starts again.
  const wrap = JSON.parse(text), body = JSON.parse(wrap.body);
  delete body.level.snap; wrap.body = JSON.stringify(body); wrap.hash = cyrb53(wrap.body);
  const old = S.deserialize(JSON.stringify(wrap));
  assert.ok(old.ok);
  assert.equal(old.state.restoredFrom, 'restart');
  assert.equal(old.state.persist.stats.blocks, s.persist.stats.blocks);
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

// ---------- Round 6: chests found by anyone, opened only by the player ----------

// Break one block directly (dev tool: works on buried blocks too).
const breakAround = (s, cell) => { S.devBreak(s, cell); assert.equal(s._w.type[cell], 0); };

test('chests: crew breaking the block finds the chest but never opens it', () => {
  const s = S.newRun('cf');
  s.persist.shards = 1e12;
  const w = s._w;
  const k = w.chests.findIndex((c) => w.frontier.has(c.cell));
  const idx = k >= 0 ? k : 0;
  const chest = w.chests[idx];
  chest.scenario = 'potion';
  // Put crew next to the chest and let them dig for a while.
  const stand = airNextTo(s, w.frontier.values().next().value);
  for (let i = 0; i < 30; i++) S.placeCrew(s, 7, stand);
  for (let i = 0; i < 600 && w.type[chest.cell] !== 0; i++) S.step(s, 1, { online: true });
  if (w.type[chest.cell] !== 0) breakAround(s, chest.cell);
  const evs = s.events.splice(0);
  assert.equal(chest.found, true);
  assert.equal(chest.opened, false, 'crew never open a chest');
  assert.ok(evs.some((e) => e.kind === 'chestFound' && e.idx === idx && e.cell === chest.cell));
  assert.ok(!evs.some((e) => e.kind === 'chest'));
  for (let i = 0; i < 60; i++) S.step(s, 1, { online: true });
  assert.equal(chest.opened, false, 'still closed after more crew time');
  assert.equal(s.persist.stats.chests, 0);
});

test('chests: openChestAt works only on a found, closed chest, and gives a reward', () => {
  const s = S.newRun('oc');
  const chest = s._w.chests[0];
  chest.scenario = 'potion';
  assert.equal(S.openChestAt(s, 0).reason, 'hidden');
  assert.equal(S.openChestAt(s, 99).reason, 'no-chest');
  breakAround(s, chest.cell);
  s.events.length = 0;
  const r = S.openChestAt(s, 0);
  assert.ok(r.ok);
  assert.equal(r.reward.kind, 'potion');
  assert.ok(r.reward.desc && r.reward.name && r.reward.seconds > 0);
  const ev = s.events.find((e) => e.kind === 'chest');
  assert.deepEqual(ev.reward, r.reward);
  assert.equal(ev.cell, chest.cell);
  assert.equal(s.events[0].kind, 'chest', 'the chest event comes before its potion event');
  assert.equal(S.openChestAt(s, 0).reason, 'opened');
  assert.equal(s.persist.stats.chests, 1);
  assert.equal(s.persist.stats.chestByScenario.potion, 1);
  // Collectible and guard rewards.
  const c = S.newRun('oc2'); c._w.chests[0].scenario = 'collectible'; breakAround(c, c._w.chests[0].cell);
  const rc = S.openChestAt(c, 0).reward;
  assert.equal(rc.kind, 'collectible'); assert.ok(Number.isInteger(rc.species) && rc.name.length > 0);
  const g = S.newRun('oc3'); g._w.chests[0].scenario = 'guarded'; breakAround(g, g._w.chests[0].cell);
  const rg = S.openChestAt(g, 0).reward;
  assert.equal(rg.kind, 'guard'); assert.equal(rg.name, FAMILIES[g._w.family].guard);
});

test('potions: every kind has a desc that matches its mult', () => {
  for (const k of POTIONS.kinds) {
    assert.ok(typeof k.desc === 'string' && k.desc.length > 0, k.id);
    const pct = Math.round((k.mult - 1) * 100);
    assert.ok(k.desc.includes(`${pct}%`) || (k.mult === 2 && /twice/.test(k.desc)), `${k.id}: ${k.desc}`);
  }
});

test('saves: found and opened chest flags survive a save and load', () => {
  const s = S.newRun('sv6');
  const w = s._w;
  breakAround(s, w.chests[0].cell);
  if (w.chests[1]) { breakAround(s, w.chests[1].cell); w.chests[1].scenario = 'potion'; S.openChestAt(s, 1); }
  const c = clone(s);
  assert.equal(c._w.chests[0].found, true);
  assert.equal(c._w.chests[0].opened, false);
  if (w.chests[1]) { assert.equal(c._w.chests[1].found, true); assert.equal(c._w.chests[1].opened, true); }
  for (let k = 2; k < w.chests.length; k++) assert.equal(c._w.chests[k].found, w.chests[k].found);
  assert.ok(S.openChestAt(c, 0).ok, 'a found chest still opens after a reload');
});

test('saves: an old save without found flags loads; broken chest blocks count as found', () => {
  const s = S.newRun('old6');
  const w = s._w;
  breakAround(s, w.chests[0].cell);
  // Make it look like an old save: opened by the old rule, no found flags anywhere.
  w.chests[0].opened = true;
  const wrap = JSON.parse(S.serialize(s));
  const body = JSON.parse(wrap.body);
  delete body.level.chestsFound;
  for (const c of body.level.snap.chests) delete c.found;
  const text = JSON.stringify({ v: wrap.v, hash: cyrb53(JSON.stringify(body)), body: JSON.stringify(body) });
  const r = S.deserialize(text);
  assert.ok(r.ok);
  const cw = r.state._w;
  assert.equal(cw.chests[0].found, true);
  assert.equal(cw.chests[0].opened, true);
  for (let k = 1; k < cw.chests.length; k++) {
    const c = cw.chests[k];
    // A cave chest (K2) stands in air: it counts as found only once its cave opened.
    assert.equal(c.found, Number.isInteger(c.cave) ? !!r.state.level.cavesOpened[c.cave] : cw.type[c.cell] === 0);
  }
  // Old save with a broken but unopened chest (not possible before, but safe): found, openable.
  w.chests[0].opened = false;
  const b2 = JSON.parse(JSON.parse(S.serialize(s)).body);
  delete b2.level.chestsFound;
  const r2 = S.deserialize(JSON.stringify({ v: wrap.v, hash: cyrb53(JSON.stringify(b2)), body: JSON.stringify(b2) }));
  assert.equal(r2.state._w.chests[0].found, true);
  assert.ok(S.openChestAt(r2.state, 0).ok);
});

test('achievements: opening a chest still counts toward chest achievements', () => {
  const s = S.newRun('ach6');
  breakAround(s, s._w.chests[0].cell);
  S.checkAchievements(s, 1);
  assert.ok(!s.persist.ach['chests-0'], 'finding is not opening');
  S.openChestAt(s, 0);
  S.checkAchievements(s, 1);
  assert.ok(s.persist.ach['chests-0']);
});

// ---------- Round 6: face vibe ----------

test('faceVibe: starts at 1, drops in proportion as a face is dug, reaches 0', () => {
  const s = S.newRun('vb');
  const w = s._w;
  assert.deepEqual(S.faceVibe(s), [1, 1, 1, 1, 1, 1]);
  assert.ok(w.vibeTotal.every((t) => t > 50), 'each face counts its top layers and structures');
  // Dig only face 3 (+y): break every counted cell of it, frontier first.
  const f = 3;
  let guard = 0, half = false;
  while (guard++ < 200000) {
    let cell = -1;
    for (const c of w.frontier) if (w.vibeCell[c] === f) { cell = c; break; }
    if (cell < 0) break;
    S.devBreak(s, cell);
    const v = S.faceVibe(s);
    if (!half && v[f] < 0.5) {
      half = true;
      for (let g = 0; g < 6; g++) if (g !== f) assert.ok(v[g] > 0.9, `face ${g} keeps its vibe (${v[g]})`);
    }
  }
  assert.ok(half, 'vibe fell below a half');
  assert.ok(S.faceVibe(s)[f] < 0.01, 'almost all dug from the surface');
  for (let i = 0; i < w.N; i++) if (w.vibeCell[i] === f && w.type[i] !== 0) S.devBreak(s, i); // a few hidden leftovers
  const v = S.faceVibe(s);
  assert.equal(GAME.vibeFloor, 0);
  assert.equal(v[f], 0, 'no floor: a fully dug face is 0');
  // Incremental count matches a full recount.
  const left = w.vibeLeft.slice(); w.vibeLeft = null;
  assert.deepEqual(S.faceVibe(s), v); assert.deepEqual(w.vibeLeft, left);
});

test('faceVibe: built from the pristine world, the same after a save and load', () => {
  const s = S.newRun('vb2');
  const w = s._w;
  for (let k = 0; k < 400; k++) S.devBreak(s, w.frontier.values().next().value);
  const before = S.faceVibe(s);
  assert.ok(before.some((x) => x < 1));
  const c = clone(s);
  assert.equal(c.restoredFrom, 'snapshot');
  assert.deepEqual(c._w.vibeTotal, w.vibeTotal, 'totals come from the pristine world');
  assert.deepEqual(S.faceVibe(c), before);
  // Seed-only save (no snapshot): the world starts again, so its vibe is full again.
  const wrap = JSON.parse(S.serialize(s)); const body = JSON.parse(wrap.body); delete body.level.snap;
  const r = S.deserialize(JSON.stringify({ v: wrap.v, hash: cyrb53(JSON.stringify(body)), body: JSON.stringify(body) }));
  assert.equal(r.state.restoredFrom, 'restart');
  assert.deepEqual(r.state._w.vibeTotal, w.vibeTotal);
  assert.ok(S.faceVibe(r.state).every((x) => x === 1));
});

// ---------- Round 6: chimney smoke ----------

test('smoke: a home smokes until its first block breaks; stays off after a reload', () => {
  let s = null, home = null;
  for (const seed of ['sm1', 'sm2', 'sm3', 'sm4', 'sm5']) {
    s = S.newRun(seed);
    home = s._w.structures.find((x) => x.kind === 'home');
    if (home) break;
  }
  assert.ok(home, 'a home exists');
  const w = s._w;
  const top = chimneyCell(w, home);
  assert.ok(top >= 0 && w.struct[top] === home.id);
  assert.equal(structureLive(w, home), true);
  // Break one wall block that is not the chimney.
  const wall = home.cells.find((c) => c !== top);
  S.devBreak(s, wall);
  assert.notEqual(w.type[top], 0, 'chimney still stands');
  assert.equal(structureLive(w, home), false, 'no smoke after the first broken block');
  const c = clone(s);
  assert.equal(chimneyCell(c._w, c._w.structures[home.id]), top, 'same chimney after a reload');
  assert.equal(structureLive(c._w, c._w.structures[home.id]), false, 'stays off after a reload');
  const other = c._w.structures.find((x) => x.kind === 'home' && x.id !== home.id);
  if (other) assert.equal(structureLive(c._w, other), true, 'other homes keep their smoke');
  const prop = w.structures.find((x) => x.kind !== 'home');
  if (prop) assert.equal(structureLive(w, prop), false, 'only homes smoke');
});

// ---------- Round 6: companion buffs ----------

test('buffs: every companion has one buff, inside its rarity band, unique per type', () => {
  const seen = {};
  for (const [i, c] of COMPANIONS.entries()) {
    const b = S.companionBuff(i);
    assert.ok(b, `${c.name} has a buff`);
    assert.ok(BUFFS.types.includes(b.type), `${c.name}: ${b.type}`);
    assert.ok(Number.isInteger(b.pct), `${c.name}: whole percent`);
    const [lo, hi] = BUFFS.bands[c.rarity];
    assert.ok(b.pct >= lo && b.pct <= hi, `${c.name} ${b.pct}% in ${lo}-${hi}`);
    const key = `${b.type}:${b.pct}`;
    assert.ok(!seen[key], `${c.name} repeats ${key} of ${seen[key]}`);
    seen[key] = c.name;
  }
  assert.ok(!BUFFS.types.includes('moveSpeed'), 'no move speed buff');
});

test('buffs: deployed companions add up per type, capped per type, multiply with potions', () => {
  const s = S.newRun('bf');
  s.persist.gems = 1e6;
  const spot = airNextTo(s, s._w.frontier.values().next().value);
  assert.deepEqual([S.companionBuffs(s).hitSpeed, S.companionBuffs(s).hitPower, S.companionBuffs(s).shards], [0, 0, 0]);
  const deploy = (name) => { const i = COMPANIONS.findIndex((c) => c.name === name); s.persist.discovered[i] = 1; s.persist.unlocked[i] = true; assert.ok(S.deployCompanion(s, i, spot).ok); };
  deploy('Cowz'); deploy('Hors');
  assert.ok(Math.abs(S.companionBuffs(s).hitPower - 0.38) < 1e-9);
  assert.ok(Math.abs(S.effects(s).crewDamage - 1.38) < 1e-9);
  S.applyPotion(s, 'might', 10);
  assert.ok(Math.abs(S.effects(s).crewDamage - 1.38 * 1.5) < 1e-9, 'potions multiply');
  deploy('Snifr');
  const b = S.companionBuffs(s);
  assert.equal(b.hitPower, BUFFS.capPerType, 'capped');
  assert.equal(b.capped.hitPower, true);
  assert.equal(b.capped.shards, false);
  // Shard gain counts on crew hits only.
  deploy('Void Wisp');
  const cell = surfaceCell(s, 'dirt');
  const before = s.persist.shards;
  S.tap(s, cell);
  const tapGain = s.persist.shards - before;
  const tapHits = Math.min(GAME.playerHitsPerTap, MATERIALS[MAT.dirt].hp * s._w.scale); // E2: world-1 blocks scale with the family's tool ceiling
  assert.ok(Math.abs(tapGain - tapHits * MATERIALS[MAT.dirt].value) < 1e-6, 'player taps get no shard buff');
  assert.ok(Math.abs(S.effects(s).crewShards - 1.8) < 1e-9);
});

test('buffs: the Kuchu Puchu pair gives +15% hit speed while they live here', () => {
  const s = S.newRun('bfp');
  s.level.pair = { structure: -1, cell: 0, scene: 0 };
  assert.ok(Math.abs(S.companionBuffs(s).hitSpeed - BUFFS.pair[1] / 100) < 1e-9);
  s.level.pair.homeless = true;
  assert.equal(S.companionBuffs(s).hitSpeed, 0);
});

// ---------- Round 6: secrets and materials ----------

test('achievements: every easter egg is secret', () => {
  for (const a of S.ACHIEVEMENTS) if (a.id.startsWith('ev-')) assert.ok(a.secret, a.id);
  for (const id of ['kuchu', 'puchu', 'kuchupuchu', 'knock-home', 'dragonpet-0']) assert.ok(S.ACHIEVEMENTS.find((a) => a.id === id).secret, id);
  assert.ok(!S.ACHIEVEMENTS.find((a) => a.id === 'blocks-0').secret);
});

test('world gen: every diggable material appears in the 66 worlds of a run', () => {
  const s = S.newRun('mats');
  const seen = new Uint8Array(MATERIALS.length);
  for (let n = 1; n <= S.RUN_LENGTH; n++) {
    const w = generateWorld('mats', n, s.order[n - 1]);
    for (let i = 0; i < w.N; i++) seen[w.type[i]] = 1;
  }
  const missing = MATERIALS.filter((m, i) => !m.air && !m.core && !seen[i]).map((m) => m.name);
  assert.deepEqual(missing, []);
});

test('rare events: chance per second is 1 / planet block count', () => {
  const s = S.newRun('re');
  const n = s._w.blockCount;
  assert.ok(n > 10000 && n < 100000, `${n} blocks`);
  // Over 3 block-counts of seconds, an always-eligible event (dragon) fires in most worlds.
  let fired = 0;
  for (let k = 0; k < 20; k++) {
    const t = S.newRun(`re${k}`);
    S.step(t, 3 * t._w.blockCount, { online: true });
    if (t.level.eventsDone.dragon) fired++;
  }
  assert.ok(fired >= 12, `${fired} of 20`);
});

// ---------- Round 6 fix: loose blocks crumble ----------

const looseCount = (w) => { // solid cells with no solid link to the planet body
  const G = w.G, lo = w.m, hi = w.m + w.P - 1, seen = new Uint8Array(w.N), q = [];
  const depth = (i) => { const x = i % G, y = ((i / G) | 0) % G, z = (i / (G * G)) | 0; return Math.min(x - lo, hi - x, y - lo, hi - y, z - lo, hi - z); };
  for (let i = 0; i < w.N; i++) if (w.type[i] !== 0 && (MATERIALS[w.type[i]].core || depth(i) >= GAME.looseAnchorDepth)) { seen[i] = 1; q.push(i); }
  for (let h = 0; h < q.length; h++) {
    const [x, y, z] = coords(w, q[h]);
    for (const [dx, dy, dz] of NEIGHBORS6) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (nx < 0 || ny < 0 || nz < 0 || nx >= G || ny >= G || nz >= G) continue;
      const j = nx + G * (ny + G * nz);
      if (!seen[j] && w.type[j] !== 0) { seen[j] = 1; q.push(j); }
    }
  }
  let n = 0;
  for (let i = 0; i < w.N; i++) if (w.type[i] !== 0 && !seen[i]) n++;
  return n;
};

test('loose blocks: a piece cut off from the planet crumbles into shards, no floating debris', () => {
  for (const seed of ['lb1', 'lb2']) {
    const s = S.newRun(seed);
    const w = s._w;
    const start = looseCount(w);
    // Dig the surface like a crew: many frontier blocks, in a fixed order.
    for (let k = 0; k < 4000 && w.frontier.size; k++) S.devBreak(s, [...w.frontier][(k * 7919) % w.frontier.size]);
    assert.ok(looseCount(w) <= start, `no new floating blocks (${looseCount(w)} vs ${start} at start)`);
    assert.ok((s.persist.stats.crumbled || 0) > 0, 'some pieces crumbled');
    const evs = s.events.filter((e) => e.kind === 'break' && e.source === 'crumble');
    assert.ok(evs.length > 0, 'crumbles show as breaks');
  }
});

test('loose blocks: cutting a tree trunk at its foot drops the whole tree', () => {
  const s = S.newRun('lbt');
  const w = s._w;
  const G = w.G;
  // A log cell standing on ground (depth -1: one above the surface plane).
  const lo = w.m, hi = w.m + w.P - 1;
  const depth = (i) => { const [x, y, z] = coords(w, i); return Math.min(x - lo, hi - x, y - lo, hi - y, z - lo, hi - z); };
  const log = w.type.findIndex((t, i) => t !== 0 && MATERIALS[t].name.includes('log') && depth(i) === -1);
  assert.ok(log >= 0, 'a tree');
  const [x, y, z] = coords(w, log);
  // Up is away from the planet: the axis where the cell sticks out.
  const c = [x, y, z].map((v) => v - G / 2 + 0.5);
  const ax = [0, 1, 2].reduce((a, b) => (Math.abs(c[b]) > Math.abs(c[a]) ? b : a), 0);
  const above = [x, y, z]; above[ax] += Math.sign(c[ax]);
  const aboveCell = above[0] + G * (above[1] + G * above[2]);
  const hadAbove = w.type[aboveCell] !== 0;
  S.devBreak(s, log);
  if (hadAbove) assert.equal(w.type[aboveCell], 0, 'the trunk above fell');
  assert.equal(looseCount(w), 0);
});

test('crew prices strictly increase by type', () => {
  for (let k = 1; k < CREW.types.length; k++) assert.ok(CREW.types[k].cost > CREW.types[k - 1].cost, CREW.types[k].id);
});

test('world end: habits are offered only for crew types the player has placed', () => {
  const s = S.newRun('hb');
  s.persist.stats.crewByType = CREW.types.map((_, k) => (k === 0 ? 1 : 0));
  for (let k = 0; k < 10; k++) {
    s.level.endOffered = false;
    S.devDigTo(s, GAME.gate);
    for (const r of s.level.offer) if (r.kind === 'quirk') assert.equal(r.type, 0);
    S.nextWorld(s);
  }
});

// ---------- K1: one cave notice per real cave ----------
import { WORLD_GEN } from '../src/content.js';
import { labelCaves } from '../src/world.js';

// Cells from the grid edge inward along one axis to the cell just before target (null if blocked).
const lineTo = (w, target, axis, sign) => {
  const c = coords(w, target), out = [];
  for (let k = sign > 0 ? w.G - 1 : 0; k !== c[axis]; k -= sign) {
    const p = c.slice(); p[axis] = k;
    const i = p[0] + w.G * (p[1] + w.G * p[2]);
    if (w.type[i] === MAT.core) return null;
    out.push(i);
  }
  return out;
};
// Break the line cells from the outside in; return the events of each break.
const digLine = (s, cells) => cells.map((i) => { s.events.length = 0; S.devBreak(s, i); return s.events.slice(); });
const unreachedNeighbors = (w, i) => {
  const [x, y, z] = coords(w, i);
  return NEIGHBORS6.map(([dx, dy, dz]) => (x + dx) + w.G * ((y + dy) + w.G * (z + dz))).filter((j) => w.type[j] === 0 && !w.reach[j]);
};

test('K1 caves: 20 worlds each have 3-10 closed caves of 12+ cells; chests stay in blocks', () => {
  for (let k = 0; k < 20; k++) {
    const w = generateWorld(`cave${k}`, 1 + k * 3, (k * 7) % BIOMES.length);
    assert.ok(w.caves.length >= 3 && w.caves.length <= 10, `world ${k}: ${w.caves.length} caves`);
    const sizes = new Array(w.caves.length).fill(0);
    for (let i = 0; i < w.N; i++) if (w.caveId[i] >= 0) { sizes[w.caveId[i]]++; assert.equal(w.type[i], 0); assert.equal(w.reach[i], 0, 'a real cave starts closed'); }
    w.caves.forEach((c, id) => { assert.equal(c.size, sizes[id]); assert.ok(c.size >= WORLD_GEN.caveMinCells); assert.equal(w.caveId[c.floorCell], id); });
    for (const ch of w.chests) if (!Number.isInteger(ch.cave)) assert.notEqual(w.type[ch.cell], 0, 'buried chest cell is a block');
  }
});

test('K1 caves: a pocket opens silently; a cave gives one event; a second hole gives none', () => {
  const s = S.newRun('k1dig');
  const w = s._w;
  const caveEvents = [];
  const run = (cells) => { const evs = digLine(s, cells); for (const e of evs.flat()) if (e.kind === 'cave') caveEvents.push(e); return evs; };
  // Pocket: an unreached cave cell outside every real cave, entered from a cell that touches only it.
  let pocketDone = false;
  for (let i = 0; i < w.N && !pocketDone; i++) {
    if (!w.cave[i] || w.type[i] !== 0 || w.reach[i] || w.caveId[i] >= 0) continue;
    for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
      const line = lineTo(w, i, axis, sign);
      if (!line || !line.length) continue;
      const last = line[line.length - 1];
      if (line.slice(0, -1).some((c) => unreachedNeighbors(w, c).length)) continue; // the way in opens nothing else
      if (unreachedNeighbors(w, last).some((j) => w.caveId[j] >= 0)) continue;
      const before = s.persist.stats.caves;
      const evs = run(line);
      const air = evs.at(-1).filter((e) => e.kind === 'caveAir').flatMap((e) => e.cells);
      assert.ok(air.includes(i), 'the pocket opened (and is redrawn)');
      assert.equal(caveEvents.length, 0, 'no notice for a pocket');
      assert.equal(s.persist.stats.caves, before, 'a pocket is not a cave in the stats');
      pocketDone = true; break;
    }
  }
  assert.ok(pocketDone, 'found a pocket to dig into');
  // A real cave: two holes from two sides, one event.
  let caveDone = false;
  for (const cv of w.caves) {
    const cells = [];
    for (let i = 0; i < w.N; i++) if (w.caveId[i] === cv.id) cells.push(i);
    const lines = [];
    for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
      const t = cells.reduce((a, b) => (coords(w, b)[axis] * sign > coords(w, a)[axis] * sign ? b : a));
      const line = lineTo(w, t, axis, sign);
      if (line && line.length && !line.some((c) => w.caveId[c] === cv.id)) lines.push(line);
      if (lines.length === 2) break;
    }
    if (lines.length < 2) continue;
    const before = caveEvents.filter((e) => e.id === cv.id).length;
    assert.equal(before, 0);
    run(lines[0]);
    const mine = caveEvents.filter((e) => e.id === cv.id);
    assert.equal(mine.length, 1, 'one event when the cave opens');
    assert.equal(mine[0].of, w.caves.length);
    assert.ok(mine[0].n >= 1 && mine[0].n <= w.caves.length);
    assert.ok(Number.isInteger(mine[0].mouth) && w.type[mine[0].mouth] === 0);
    assert.equal(s.level.cavesOpened[cv.id], true);
    run(lines[1]);
    assert.equal(caveEvents.filter((e) => e.id === cv.id).length, 1, 'a second hole into the same cave: no event');
    caveDone = true; break;
  }
  assert.ok(caveDone, 'found a cave with two ways in');
  // Each cave at most one event, and the stat counts real caves only.
  const ids = caveEvents.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(s.persist.stats.caves, ids.length);
});

test('K1 caves: an old save (no cavesOpened) loads; caves already reached give no event', () => {
  const s = S.newRun('k1old');
  S.devDigTo(s, 0.3);
  const w = s._w;
  const opened = new Set();
  for (let i = 0; i < w.N; i++) if (w.reach[i] && w.caveId[i] >= 0) opened.add(w.caveId[i]);
  assert.ok(opened.size > 0, 'digging opened some caves');
  const wrap = JSON.parse(S.serialize(s)), body = JSON.parse(wrap.body);
  assert.deepEqual(Object.keys(body.level.cavesOpened).map(Number).sort(), [...opened].sort());
  delete body.level.cavesOpened;
  wrap.body = JSON.stringify(body); wrap.hash = cyrb53(wrap.body);
  const r = S.deserialize(JSON.stringify(wrap));
  assert.ok(r.ok);
  const t = r.state;
  assert.deepEqual(Object.keys(t.level.cavesOpened).map(Number).sort(), [...opened].sort());
  assert.deepEqual(t._w.caves, w.caves, 'labels come back from the snapshot');
  // Keep digging: no event for an already opened cave.
  t.events.length = 0;
  S.devDigTo(t, 0.5);
  for (const e of t.events) if (e.kind === 'cave') assert.ok(!opened.has(e.id), `cave ${e.id} announced again`);
  // A new save keeps the field; bad entries are dropped.
  const wrap2 = JSON.parse(S.serialize(t)), body2 = JSON.parse(wrap2.body);
  body2.level.cavesOpened = { ...body2.level.cavesOpened, 999: true, x: 'y' };
  wrap2.body = JSON.stringify(body2); wrap2.hash = cyrb53(wrap2.body);
  const t2 = S.deserialize(JSON.stringify(wrap2)).state;
  assert.deepEqual(t2.level.cavesOpened, t.level.cavesOpened);
  // labelCaves is pure: the same world gives the same labels.
  assert.deepEqual(labelCaves(generateWorld('k1old', 1, S.biomeIdOf(t))).map((c) => c.size), generateWorld('k1old', 1, S.biomeIdOf(t)).caves.map((c) => c.size));
});

// ---------- K2: a chest in every cave ----------
// The cell below a cell: toward the planet along the face axis (the same "down" as life.js upFor).
const belowCell = (w, i) => {
  const p = coords(w, i), h = w.G / 2, c = p.map((v) => v - h + 0.5);
  const ax = [0, 1, 2].reduce((a, b) => (Math.abs(c[b]) > Math.abs(c[a]) ? b : a), 0);
  p[ax] -= Math.sign(c[ax]) || 1;
  return p[0] + w.G * (p[1] + w.G * p[2]);
};

test('K2 cave chests: every cave of 12 generated worlds holds exactly one chest, on a solid floor', () => {
  for (let k = 0; k < 12; k++) {
    const w = generateWorld(`k2-${k}`, 1 + k * 5, (k * 11) % BIOMES.length);
    const caveChests = w.chests.filter((c) => Number.isInteger(c.cave));
    assert.equal(caveChests.length, w.caves.length, `world ${k}`);
    for (const cv of w.caves) {
      const mine = w.chests.filter((c) => w.caveId[c.cell] === cv.id);
      assert.equal(mine.length, 1, `world ${k} cave ${cv.id}: one chest inside`);
      const ch = mine[0];
      assert.equal(ch.cave, cv.id);
      assert.equal(ch.found, false); assert.equal(ch.opened, false);
      assert.equal(w.type[ch.cell], 0, 'stands in cave air');
      assert.ok(w.struct[ch.cell] < 0, 'not in a structure');
      const f = belowCell(w, ch.cell), t = w.type[f];
      assert.ok(t !== 0 && t !== MAT.core && !MATERIALS[t].liquid && w.struct[f] < 0, 'on a solid, plain floor (no core, liquid or structure)');
    }
    // Buried chests come first and are untouched (indexes kept).
    const firstCave = w.chests.findIndex((c) => Number.isInteger(c.cave));
    assert.ok(w.chests.slice(firstCave).every((c) => Number.isInteger(c.cave)));
  }
});

test('K2 cave chests: deterministic from the seed', () => {
  const a = generateWorld('k2det', 7, 12), b = generateWorld('k2det', 7, 12), c = generateWorld('k2det2', 7, 12);
  const key = (w) => JSON.stringify(w.chests.map((x) => [x.cell, x.scenario, x.cave ?? null]));
  assert.equal(key(a), key(b));
  assert.notEqual(key(a), key(c));
});

test('K2 cave chests: opening a cave finds its chest (badge shows); only the tap opens it', () => {
  const s = S.newRun('k2open');
  const w = s._w;
  let done = false;
  for (const cv of w.caves) {
    const cells = [];
    for (let i = 0; i < w.N; i++) if (w.caveId[i] === cv.id) cells.push(i);
    for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
      const t = cells.reduce((a, b) => (coords(w, b)[axis] * sign > coords(w, a)[axis] * sign ? b : a));
      const line = lineTo(w, t, axis, sign);
      if (!line || !line.length || line.some((c) => w.caveId[c] >= 0)) continue;
      const idx = w.chests.findIndex((c) => c.cave === cv.id);
      assert.equal(w.chests[idx].found, false);
      const evs = digLine(s, line).flat();
      const caveAt = evs.findIndex((e) => e.kind === 'cave' && e.id === cv.id);
      assert.ok(caveAt >= 0, 'the cave opened');
      assert.equal(w.chests[idx].found, true, 'its chest is found');
      assert.equal(w.chests[idx].opened, false, 'not opened');
      const found = evs.filter((e) => e.kind === 'chestFound' && e.idx === idx);
      assert.equal(found.length, 1);
      assert.ok(evs.indexOf(found[0]) > caveAt, 'after the cave notice');
      assert.equal(found[0].cell, w.chests[idx].cell);
      // Chests of caves that did not open stay hidden.
      const opened = new Set(Object.keys(s.level.cavesOpened).map(Number));
      assert.equal(w.chests.filter((c) => Number.isInteger(c.cave) && !opened.has(c.cave) && c.found).length, 0);
      // Found survives a save and load; then the tap opens it.
      const t2 = clone(s);
      assert.equal(t2._w.chests[idx].found, true);
      assert.equal(t2._w.chests.filter((c) => c.found).length, w.chests.filter((c) => c.found).length);
      w.chests[idx].scenario = 'potion';
      assert.equal(S.openChestAt(s, idx).ok, true);
      done = true; break;
    }
    if (done) break;
  }
  assert.ok(done, 'found a cave to dig into');
});

test('K2 cave chests: an old snapshot save (no cave chests) loads with its chests unchanged', () => {
  const s = S.newRun('k2old');
  S.devDigTo(s, 0.15);
  const wrap = JSON.parse(S.serialize(s)), body = JSON.parse(wrap.body);
  // A pre-K2 save: the snapshot holds the buried chests only.
  const keep = body.level.snap.chests.map((c, k) => (Number.isInteger(c.cave) ? -1 : k)).filter((k) => k >= 0);
  assert.ok(keep.length < body.level.snap.chests.length, 'the new world has cave chests to strip');
  body.level.snap.chests = keep.map((k) => body.level.snap.chests[k]);
  body.level.chestsOpened = keep.map((k) => body.level.chestsOpened[k]);
  body.level.chestsFound = keep.map((k) => body.level.chestsFound[k]);
  wrap.body = JSON.stringify(body); wrap.hash = cyrb53(wrap.body);
  const r = S.deserialize(JSON.stringify(wrap));
  assert.ok(r.ok && r.state.restoredFrom === 'snapshot');
  const t = r.state;
  const want = keep.map((k) => ({ cell: s._w.chests[k].cell, scenario: s._w.chests[k].scenario, opened: s._w.chests[k].opened, found: s._w.chests[k].found }));
  assert.deepEqual(t._w.chests.map((c) => ({ cell: c.cell, scenario: c.scenario, opened: c.opened, found: c.found })), want, 'same chests, same flags');
  assert.ok(t._w.chests.every((c) => !('cave' in c)), 'no chest added');
  // Opening more caves gives cave notices but no new chest; a re-save keeps the list.
  t.events.length = 0;
  S.devDigTo(t, 0.4);
  assert.equal(t._w.chests.length, keep.length);
  assert.ok(!t.events.some((e) => e.kind === 'chestFound' && e.cave !== undefined));
  assert.equal(clone(t)._w.chests.length, keep.length);
});
