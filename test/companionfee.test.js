// R1 (round8.md, spec-v1 M7; Lead: unlocks free): a found companion is owned at once; placing it
// costs gems, once per species per planet. Moving a placed companion is free, the Kuchu Puchu
// pair is free, and old saves keep their placed companions without a charge.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { ECONOMY } from '../src/content.js';
import { COMPANIONS } from '../src/data.js';
import { coords, NEIGHBORS6 } from '../src/world.js';
import { cyrb53 } from '../src/rng.js';

const airCells = (state, n) => {
  const w = state._w, out = [];
  for (const f of w.frontier) {
    const [x, y, z] = coords(w, f);
    for (const [dx, dy, dz] of NEIGHBORS6) {
      const j = (x + dx) + w.G * ((y + dy) + w.G * (z + dz));
      if (w.type[j] === 0 && w.reach[j] && !out.includes(j)) out.push(j);
    }
    if (out.length >= n) break;
  }
  return out;
};
const rewrap = (body) => { const b = JSON.stringify(body); return JSON.stringify({ v: body.v, hash: cyrb53(b), body: b }); };
const bodyOf = (text) => JSON.parse(JSON.parse(text).body);
const BASE = S.serialize(S.newRun('r1-base'));
const load = (text) => S.deserialize(text).state;
const own = (s, sp) => S.discover(s, sp, 0);
const byRarity = (r) => COMPANIONS.findIndex((c) => c.rarity === r);

test('R1 fee: max(1, round(base[r] × (1 + 0.01 (w − 1)))); unlocks free', () => {
  assert.deepEqual(ECONOMY.companionUnlock, [0, 0, 0, 0, 0]);
  for (let r = 0; r < 5; r++) {
    const sp = byRarity(r);
    assert.ok(sp >= 0, `a companion of rarity ${r}`);
    assert.equal(S.companionUnlockCost(sp), ECONOMY.companionUnlock[r]);
    for (const w of [1, 2, 30, 51, 66]) assert.equal(S.companionDeployCost(sp, w), Math.max(1, Math.round(ECONOMY.companionDeploy[r] * (1 + 0.01 * (w - 1)))));
  }
  assert.equal(S.companionDeployCost(byRarity(4), 1), ECONOMY.companionDeploy[4]);
});

test('R1 owned at once: discovering a companion owns it; an old found-but-locked one can be placed', () => {
  const s = load(BASE);
  const sp = byRarity(3), g = s.persist.gems = 100;
  S.discover(s, sp, 1);
  assert.ok(s.persist.unlocked[sp], 'owned on discovery');
  assert.equal(s.persist.gems, g, 'no unlock price');
  const sp2 = byRarity(1);
  s.persist.discovered[sp2] = 1; delete s.persist.unlocked[sp2]; // a save from before R1
  assert.ok(S.deployCompanion(s, sp2, airCells(s, 1)[0]).ok);
});

test('R1 fee: charged once per species per planet; short gems → reason gems, gems unchanged', () => {
  const s = load(BASE);
  const [a, b] = airCells(s, 2);
  const sp = byRarity(2), fee = S.companionDeployCost(sp, s.world);
  own(s, sp);
  s.persist.gems = fee - 1;
  assert.deepEqual(S.deployCompanion(s, sp, a), { ok: false, reason: 'gems' });
  assert.equal(s.persist.gems, fee - 1, 'gems unchanged');
  assert.ok(!s.level.deployed[sp]);
  s.persist.gems = 100;
  assert.ok(S.deployCompanion(s, sp, a).ok);
  assert.equal(s.persist.gems, 100 - fee, 'fee paid');
  assert.equal(S.deployCompanion(s, sp, b).reason, 'active', 'one per species per planet');
  assert.equal(s.persist.gems, 100 - fee, 'no second charge');
  // A second species pays its own fee.
  const sp2 = byRarity(0);
  own(s, sp2);
  assert.ok(S.deployCompanion(s, sp2, b).ok);
  assert.equal(s.persist.gems, 100 - fee - S.companionDeployCost(sp2, s.world));
  // The next planet starts empty: placing there is a new fee.
  S.devDigTo(s, 0.9);
  S.chooseReward(s, 0);
  S.nextWorld(s);
  assert.deepEqual(s.level.deployed, {}, 'placed companions reset with the world');
  const g = s.persist.gems = 100;
  assert.ok(S.deployCompanion(s, sp, airCells(s, 1)[0]).ok);
  assert.equal(s.persist.gems, g - S.companionDeployCost(sp, s.world));
});

test('R1 move: moving a placed companion is free and moves its buff', () => {
  const s = load(BASE);
  const [a, b] = airCells(s, 2);
  const sp = byRarity(1);
  own(s, sp);
  s.persist.gems = 50;
  assert.equal(S.moveCompanion(s, sp, b).reason, 'not-placed');
  assert.ok(S.deployCompanion(s, sp, a).ok);
  const g = s.persist.gems;
  assert.ok(S.moveCompanion(s, sp, b).ok);
  assert.equal(s.level.deployed[sp].cell, b);
  assert.equal(s.persist.gems, g, 'move is free');
  s.persist.gems = 0;
  assert.ok(S.moveCompanion(s, sp, a).ok, 'move works with 0 gems');
  assert.equal(s.persist.gems, 0);
  assert.equal(S.moveCompanion(s, sp, -1).reason, 'bad-spot');
  assert.equal(s.level.deployed[sp].cell, a);
  const [x, y, z] = coords(s._w, a);
  const src = S.buffSources ? S.buffSources(s) : null;
  if (src) assert.ok(src.some((q) => q.x === x && q.y === y && q.z === z), 'buff source at the new cell');
});

test('R1 pair: the Kuchu Puchu pair has no fee', () => {
  const s = load(BASE);
  s.persist.special.pair = true;
  s.persist.gems = 0;
  assert.equal(ECONOMY.pairDeploy, 0);
  assert.ok(S.deployPair(s, airCells(s, 1)[0]).ok);
  assert.equal(s.persist.gems, 0);
});

test('R1 save: an old save with placed companions loads; they stay placed and are not charged', () => {
  const body = bodyOf(BASE);
  const [a] = airCells(load(BASE), 1);
  const sp1 = byRarity(4), sp2 = byRarity(3);
  for (const sp of [sp1, sp2]) { body.persist.discovered[sp] = 1; body.persist.unlocked[sp] = true; }
  // B1-era save: placed for free; one with a cell, one from before cells were saved.
  body.level.deployed = { [sp1]: { variant: 0, cell: a }, [sp2]: { variant: 0 } };
  body.persist.gems = 3;
  const s = load(rewrap(body));
  assert.ok(s, 'loads');
  assert.equal(s.persist.gems, 3, 'no charge on load');
  assert.equal(s.level.deployed[sp1].cell, a, 'stays placed where it was');
  assert.ok(s.level.deployed[sp2] && s.level.deployed[sp2].cell >= 0, 'old companion without a cell gets one');
  S.step(s, 5, { online: true });
  assert.equal(s.persist.gems >= 3, true, 'no fee taken while playing');
  const again = load(S.serialize(s));
  assert.deepEqual(Object.keys(again.level.deployed).sort(), [String(sp1), String(sp2)].sort(), 'kept on the next save');
  assert.equal(S.deployCompanion(again, sp1, a).reason, 'active', 'no re-charge for an already placed one');
});

// ---------- R1 option (b): companion gifts at the 90% gate ----------

const placeFound = (s, sp, cell) => { S.discover(s, sp, 0); assert.ok(S.deployCompanion(s, sp, cell).ok); return s.level.deployed[sp].fee; };

test('R1 gift: at the gate each placed companion gives back ceil(1.5 × fee); the pair gives nothing', () => {
  const s = load(BASE);
  s.persist.gems = 100;
  s.persist.special.pair = true;
  const [a, b, c] = airCells(s, 3);
  const f1 = placeFound(s, byRarity(4), a), f2 = placeFound(s, byRarity(0), b);
  assert.ok(S.deployPair(s, c).ok);
  const want = Math.ceil(1.5 * f1) + Math.ceil(1.5 * f2);
  assert.equal(S.companionGiftGems(s), want);
  const g = s.persist.gems;
  S.devDigTo(s, 0.9);
  assert.ok(s.level.endOffered);
  assert.equal(s.level.companionGift, want);
  assert.ok(s.level.gifted);
  const ev = s.events.filter((e) => e.kind === 'companionGift');
  assert.deepEqual(ev.map((e) => e.gems), [want], 'one gift event');
  // The world end also pays a star if one waits; this planet has none, so only the gift.
  assert.equal(s.persist.gems, g + want);
  // Digging on past the gate pays nothing more.
  S.devDigTo(s, 0.95);
  assert.equal(s.persist.gems, g + want);
});

test('R1 gift: paid exactly once across a reload, a dropped offer and the next world', () => {
  const s = load(BASE);
  s.persist.gems = 100;
  const fee = placeFound(s, byRarity(3), airCells(s, 1)[0]);
  S.devDigTo(s, 0.9);
  const g = s.persist.gems;
  // Reload after the gate: no second gift.
  const r1 = load(S.serialize(s));
  S.step(r1, 5, { online: true });
  assert.equal(r1.persist.gems, g);
  assert.equal(r1.level.companionGift, Math.ceil(1.5 * fee), 'summary kept on reload');
  // A save whose offer is bad: validate offers the gate again; the gift is not paid again.
  const body = bodyOf(S.serialize(s));
  body.level.offer = null;
  const r2 = load(rewrap(body));
  assert.equal(r2.level.endOffered, false, 'gate offered again');
  S.devDigTo(r2, 0.9);
  assert.ok(r2.level.endOffered);
  assert.equal(r2.persist.gems, g, 'no second gift');
  // The next planet starts unpaid.
  S.chooseReward(r1, 0);
  S.nextWorld(r1);
  assert.equal(r1.level.gifted, false);
  assert.equal(r1.level.companionGift, 0);
});

test('R1 gift: a gate reached during catch-up pays once, and a later catch-up pays nothing', () => {
  const s = load(BASE);
  s.persist.gems = 100;
  s.persist.shards = 1e12;
  const f = [...s._w.frontier];
  for (let i = 0; i < 6; i++) S.placeCrew(s, 2, airCells(s, 40)[(i * 7) % 40]);
  const fee = placeFound(s, byRarity(2), airCells(s, 1)[0]);
  S.devDigTo(s, 0.895);
  assert.ok(!s.level.endOffered);
  const text = S.serialize(s);
  const a = load(text), g = a.persist.gems;
  S.catchUp(a, 30 * 24 * 3600, {});
  assert.ok(a.level.endOffered, 'the gate came while away');
  assert.equal(a.level.companionGift, Math.ceil(1.5 * fee));
  const got = a.persist.gems - g;
  assert.ok(got >= Math.ceil(1.5 * fee), `gift paid: +${got}`);
  const b = load(S.serialize(a)), gb = b.persist.gems;
  S.catchUp(b, 3600, {});
  assert.equal(b.persist.gems - gb, 0, 'no second gift on the next catch-up');
  void f;
});

test('R1 gift: a companion from a save before R1 (no fee paid) gives nothing back', () => {
  const body = bodyOf(BASE);
  const [a] = airCells(load(BASE), 1);
  const sp = byRarity(4);
  body.persist.discovered[sp] = 1; body.persist.unlocked[sp] = true;
  body.level.deployed = { [sp]: { variant: 0, cell: a } };
  delete body.level.gifted; delete body.level.companionGift;
  const s = load(rewrap(body));
  assert.equal(s.level.gifted, false);
  assert.equal(S.companionGiftGems(s), 0);
  const bad = bodyOf(BASE);
  bad.level.deployed = { [sp]: { variant: 0, cell: a, fee: 1e9 } };
  assert.equal(S.companionGiftGems(load(rewrap(bad))), 0, 'a bad fee gives no gift');
});

// ---------- QA: gift farm. Only a companion placed before 75% dug earns its gift ----------

test('QA gift farm: placing every owned companion at 89.5% then crossing 90% gives 0 gems', () => {
  const s = load(BASE);
  s.persist.gems = 10000;
  for (let sp = 0; sp < COMPANIONS.length; sp++) S.discover(s, sp, 0);
  S.devDigTo(s, 0.895);
  assert.ok(!s.level.endOffered && S.progress(s) < 0.9);
  assert.equal(S.giftOpen(s), false);
  const cells = airCells(s, COMPANIONS.length);
  assert.ok(cells.length >= COMPANIONS.length, `${cells.length} air cells`);
  let fees = 0;
  for (let sp = 0; sp < COMPANIONS.length; sp++) { fees += S.companionDeployCost(sp, s.world); assert.ok(S.deployCompanion(s, sp, cells[sp]).ok); }
  const g = s.persist.gems;
  assert.equal(g, 10000 - fees);
  S.devDigTo(s, 0.9);
  assert.ok(s.level.endOffered);
  assert.equal(s.level.companionGift, 0, 'no gift');
  assert.equal(s.events.filter((e) => e.kind === 'companionGift').length, 0);
  assert.equal(s.persist.gems, g, 'the fees are not paid back');
});

test('QA gift: placed before 75% earns it, at or after 75% does not; the progress is saved', () => {
  const s = load(BASE);
  s.persist.gems = 100;
  const [a, b] = airCells(s, 2);
  const early = byRarity(4), late = byRarity(3);
  S.devDigTo(s, 0.7);
  const fe = placeFound(s, early, a);
  assert.ok(s.level.deployed[early].at < 0.75 && s.level.deployed[early].at >= 0.7);
  S.devDigTo(s, 0.75);
  assert.equal(S.giftOpen(s), false);
  placeFound(s, late, b);
  assert.ok(s.level.deployed[late].at >= 0.75);
  const r = load(S.serialize(s));
  assert.equal(r.level.deployed[early].at, s.level.deployed[early].at, 'progress at placement kept on reload');
  assert.equal(S.companionGiftGems(r), Math.ceil(1.5 * fe), 'only the early one');
  S.devDigTo(r, 0.9);
  assert.equal(r.level.companionGift, Math.ceil(1.5 * fe));
});

test('QA gift: old placements (fee but no progress, or a bad progress) are not eligible', () => {
  const body = bodyOf(BASE);
  const [a, b] = airCells(load(BASE), 2);
  body.level.deployed = { [byRarity(4)]: { variant: 0, cell: a, fee: 8 }, [byRarity(3)]: { variant: 0, cell: b, fee: 5, at: 'x' } };
  const s = load(rewrap(body));
  assert.equal(Object.keys(s.level.deployed).length, 2, 'both stay placed');
  assert.equal(s.level.deployed[byRarity(3)].at, undefined, 'bad progress dropped');
  assert.equal(S.companionGiftGems(s), 0);
});

test('QA move: a placed companion keeps its gift eligibility when moved (free)', () => {
  const s = load(BASE);
  s.persist.gems = 100;
  const [a, b] = airCells(s, 2);
  const sp = byRarity(2), fee = placeFound(s, sp, a);
  S.devDigTo(s, 0.8);
  const g = s.persist.gems;
  assert.ok(S.moveCompanion(s, sp, b).ok);
  assert.equal(s.persist.gems, g);
  S.devDigTo(s, 0.9);
  assert.equal(s.level.companionGift, Math.ceil(1.5 * fee));
});
