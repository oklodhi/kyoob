// R3: place ×N equals N single places: the price is the sum of the next N single prices, and the
// state (shards, units, stats, events, RNG) is the same as N single placeCrew calls on the same
// cells in the same order. Short shards or fewer free stands than N: nothing placed or paid.
// The fill never uses a W3 protected cell.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { CREW } from '../src/content.js';

const BASE = S.serialize(S.newRun('r3-batch'));
function setup(shards = 1e9) {
  const s = S.deserialize(BASE).state;
  s.persist.shards = shards;
  s.events.length = 0;
  return s;
}
// A reachable air cell next to the frontier (a real tap spot), the same in every copy.
function spot(s) {
  const w = s._w;
  for (const f of [...w.frontier].sort((a, b) => a - b)) {
    for (let d = 0; d < 6; d++) {
      const G = w.G, n = f + [1, -1, G, -G, G * G, -G * G][d];
      if (n >= 0 && n < w.N && w.type[n] === 0 && w.reach[n]) return n;
    }
  }
  return -1;
}
const view = (s, rng = true) => ({ persist: JSON.stringify(s.persist), units: JSON.stringify(s.level.units), bought: [...s.level.bought], next: s.level.nextUnit, events: JSON.stringify(s.events), rng: rng ? s._rng() : 0 });  // reading the RNG draws from it: last, once per copy

for (const type of [...new Set([0, 1, 2, S.TNT_TYPE])]) for (const n of [5, 10]) {
  test(`R3: ×${n} of crew type ${type} = ${n} single places`, () => {
    const a = setup(), b = setup();
    a.level.bought[type] = b.level.bought[type] = 3; // part way up the ladder
    const at = spot(a);
    assert.ok(at >= 0);
    let sum = 0;
    for (let k = 0; k < n; k++) sum += Math.round(CREW.types[type].cost * Math.pow(CREW.costGrowth, 3 + k));
    assert.equal(S.crewBatchCost(a, type, n), sum, 'price = sum of the next N single prices');
    const spots = S.crewBatchSpots(b, at, n);
    assert.equal(spots.length, n);
    assert.equal(new Set(spots).size, n, 'distinct cells');
    const shards0 = a.persist.shards;
    const r = S.placeCrewBatch(a, type, at, n);
    let single = 0;
    for (const c of spots) { single += S.crewCost(b, type); assert.ok(S.placeCrew(b, type, c).ok); }
    assert.equal(r.ok, true);
    assert.equal(r.placed, n);
    assert.equal(r.spent, sum);
    assert.equal(single, sum, 'singles paid the same');
    assert.deepEqual(r.spots, spots, 'same cells, same order');
    assert.equal(shards0 - a.persist.shards, sum);
    assert.deepEqual(view(a), view(b), 'same state, events and RNG');
  });
}

test('R3: the stands are the nearest free ones (distance, then cell index) and the tap cell first', () => {
  const s = setup(), w = s._w, G = w.G, at = spot(s);
  const spots = S.crewBatchSpots(s, at, 10);
  assert.equal(spots[0], at, 'the tapped cell first');
  const xyz = (i) => [i % G, ((i / G) | 0) % G, (i / (G * G)) | 0];
  const d = (i) => { const p = xyz(i), q = xyz(at); return (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; };
  for (let k = 1; k < spots.length; k++) assert.ok(d(spots[k - 1]) < d(spots[k]) || (d(spots[k - 1]) === d(spots[k]) && spots[k - 1] < spots[k]), 'sorted');
  for (const c of spots) assert.ok(w.type[c] === 0 && w.reach[c], 'reachable air');
  // An occupied cell is not free: after the batch the same tap picks new cells.
  S.placeCrewBatch(s, 0, at, 5);
  const next = S.crewBatchSpots(s, at, 5);
  assert.ok(next.every((c) => !spots.slice(0, 5).includes(c)), 'placed cells are taken');
});

test('R3: shards short of the batch price → nothing placed, nothing paid', () => {
  const s = setup(0), at = spot(s);
  s.persist.shards = S.crewBatchCost(s, 0, 5) - 1;
  const before = view(s, false);
  const r = S.placeCrewBatch(s, 0, at, 5);
  assert.deepEqual(r, { ok: false, reason: 'shards', need: 1 });
  assert.deepEqual(view(s, false), before);
  // ×1 still places (the existing path).
  assert.equal(S.placeCrewBatch(s, 0, at, 1).ok, true);
});

test('R3: fewer free stands than N → nothing placed, nothing paid (the tap does what the bar shows)', () => {
  const s = setup(), at = spot(s);
  const near = S.crewBatchSpots(s, at, 10000);
  // Fill every free stand but 3 with dummy units (not placed through the sim: no cost).
  const keep = new Set(near.slice(0, 3));
  for (const c of near) if (!keep.has(c)) s.level.units.push({ id: s.level.nextUnit++, type: 0, pos: c, target: -1, travel: 0, budget: 0 });
  const left = S.crewBatchSpots(s, at, 10);
  assert.ok(left.length >= 1 && left.length < 10, `few left: ${left.length}`);
  const before = view(s, false);
  assert.deepEqual(S.placeCrewBatch(s, 0, at, 10), { ok: false, reason: 'room', fit: left.length });
  assert.deepEqual(view(s, false), before, 'nothing placed, nothing paid');
});

test('R3: bar = tap: affordable at the shown price ⇒ the tap charges exactly it; short ⇒ refused', () => {
  for (const n of [5, 10]) {
    const s = setup(0), at = spot(s), shown = S.crewBatchCost(s, 0, n);
    s.persist.shards = shown;
    const r = S.placeCrewBatch(s, 0, at, n);
    assert.equal(r.ok, true);
    assert.equal(r.placed, n);
    assert.equal(r.spent, shown);
    assert.equal(s.persist.shards, 0);
    const t = setup(0); t.persist.shards = shown - 1;
    assert.equal(S.placeCrewBatch(t, 0, at, n).reason, 'shards');
  }
});

test('R3: a batch never lands on a W3 protected cell (found closed chest, doorway, pair home room, guard)', () => {
  const s = setup(), w = s._w, at = spot(s);
  const near = S.crewBatchSpots(s, at, 40);
  assert.ok(near.length >= 12);
  // Make the nearest stands protected: a found, unopened chest; a structure door; the pair's home
  // rooms (with the pair elsewhere); the guard.
  const chest = near[1], door = near[2], rooms = [near[3], near[4]], guard = near[5];
  w.chests.push({ cell: chest, scenario: 'x', opened: false, found: true });
  const homeId = 9999;
  w.structures.push({ id: homeId - 1, door, room: [] });
  for (const c of rooms) w.struct[c] = homeId;
  s.level.pair = { structure: homeId, cell: -1, scene: 0, deployed: true };
  const G = w.G;
  s.level.guard = { x: guard % G, y: ((guard / G) | 0) % G, z: (guard / (G * G)) | 0, taps: 5 };
  const banned = new Set([chest, door, ...rooms, guard]);
  for (const n of [5, 10]) {
    const spots = S.crewBatchSpots(s, at, n);
    assert.equal(spots.length, n);
    for (const c of spots) assert.ok(!banned.has(c), `stand ${c} is protected`);
  }
  // Tapping right on a protected cell: the fill still skips it.
  const r = S.placeCrewBatch(s, 0, chest, 10);
  assert.equal(r.ok, true);
  for (const c of r.spots) assert.ok(!banned.has(c), `placed on protected ${c}`);
});

test('R3: ×1 is the single place, bad spots refused', () => {
  const a = setup(), b = setup(), at = spot(a);
  const r = S.placeCrewBatch(a, 0, at, 1);
  S.placeCrew(b, 0, at);
  assert.equal(r.placed, 1);
  assert.deepEqual(view(a), view(b));
  assert.equal(S.placeCrewBatch(a, 0, -1, 5).reason, 'bad-spot');
});

// R3.1: the tap's ×1 (placeCrewBatch with n = 1) refuses the W3 kept cells; placeCrew is unchanged.
test('R3.1: ×1 never places on a found closed chest, a doorway or a pair-home room', () => {
  const s = setup(), w = s._w;
  const st = w.structures.find((x) => x.door >= 0 && w.reach[x.door] && x.room.length > 1);
  assert.ok(st, 'a hollow structure with a reachable door');
  let chest = null;
  for (const c of w.chests) { if (c.cave !== undefined) continue; S.devBreak(s, c.cell); if (w.type[c.cell] === 0 && w.reach[c.cell]) { chest = c; break; } }
  assert.ok(chest && chest.found && !chest.opened, 'a found, closed chest in open air');
  s.events.length = 0;
  const room = st.room.find((c) => c !== st.door && w.type[c] === 0 && w.reach[c]);
  assert.ok(room !== undefined, 'an open room cell');
  const cases = { door: st.door, chest: chest.cell };
  const before = view(s, false);
  for (const [k, c] of Object.entries(cases)) assert.deepEqual(S.placeCrewBatch(s, 0, c, 1), { ok: false, reason: 'bad-spot' }, k);
  // The pair at home in that structure: its rooms are kept too.
  s.level.pair = { structure: st.id, cell: st.room[0], scene: 0, deployed: true };
  assert.deepEqual(S.placeCrewBatch(s, 0, room, 1), { ok: false, reason: 'bad-spot' }, 'home room');
  for (const c of S.crewBatchSpots(s, st.door, 10)) assert.ok(!st.room.includes(c) && c !== chest.cell, `batch fill on kept cell ${c}`);
  s.level.pair = null;
  assert.deepEqual(view(s, false), before, 'nothing placed, nothing paid');
  // Without the pair a room is a normal stand; a cell with a crew unit can still take another.
  assert.equal(S.placeCrewBatch(s, 0, room, 1).ok, true, 'room without the pair');
  const at = spot(s);
  assert.equal(S.placeCrewBatch(s, 0, at, 1).ok, true);
  assert.equal(S.placeCrewBatch(s, 0, at, 1).ok, true, 'stacking on crew stays allowed');
  // placeCrew itself is unchanged (the balance bot places through it).
  assert.equal(S.placeCrew(s, 0, st.door).ok, true);
});
