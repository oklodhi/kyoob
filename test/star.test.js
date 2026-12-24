// X2 (design-r7 item 14): Star Shower's star block. Its gems are set when the event fires, saved in
// level.star, and paid exactly once: on a tap (S.claimStar) or at the world end. Old saves load.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { GAME, ECONOMY } from '../src/content.js';
import { MATERIALS } from '../src/data.js';
import { cyrb53 } from '../src/rng.js';
import { downOf } from '../src/sim.js';

const clone = (state) => { const r = S.deserialize(S.serialize(state)); assert.ok(r.ok, r.reason); return r.state; };
const fire = (s) => { s.level.eventsDone.stars = false; S.fireEvent(s, { id: 'stars' }); };
const starEvents = (s) => s.events.filter((e) => e.kind === 'star');
// A good seat: open air reached from outside, on solid non-liquid ground.
const seatOk = (w, c) => { if (!(c >= 0) || w.type[c] !== 0 || !w.reach[c]) return false; const d = downOf(w, c); return d >= 0 && w.type[d] > 0 && !MATERIALS[w.type[d]].liquid; };
// Cells the star must not be chosen in: crew, companions, closed chests, the pair, the guard.
const busy = (s) => {
  const L = s.level, w = s._w, b = new Set(L.units.map((u) => u.pos));
  for (const v of Object.values(L.deployed)) if (v && v.cell >= 0) b.add(v.cell);
  for (const c of w.chests) if (!c.opened) b.add(c.cell);
  if (L.pair) b.add(L.pair.cell);
  if (L.guard) { b.add(L.guard.cell); b.add(L.guard.x + w.G * (L.guard.y + w.G * L.guard.z)); }
  return b;
};
// n crew units in open air next to the first surface blocks.
const crew = (s, n) => {
  s.persist.shards = 1e12;
  const w = s._w, G = w.G;
  for (const f of w.frontier) {
    if (s.level.units.length >= n) break;
    const x = f % G, y = ((f / G) | 0) % G, z = (f / (G * G)) | 0;
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const j = (x + dx) + G * ((y + dy) + G * (z + dz));
      if (w.type[j] === 0 && w.reach[j] && !s.level.units.some((u) => u.pos === j)) { S.placeCrew(s, 0, j); break; }
    }
  }
};

test('star: lands on solid ground, gems set at fire time, no rng drawn', () => {
  const a = S.newRun('star1'), b = S.newRun('star1');
  fire(a); fire(b);
  assert.deepEqual(a.level.star, b.level.star, 'deterministic');
  assert.deepEqual(a.level.rng, b.level.rng);
  const st = a.level.star, w = a._w;
  assert.equal(st.gems, ECONOMY.starGems(1));
  assert.ok(st.cell >= 0 && w.type[st.cell] === 0 && w.reach[st.cell], 'an open air cell');
  const d = downOf(w, st.cell);
  assert.ok(d >= 0 && w.type[d] && !MATERIALS[w.type[d]].liquid, 'resting on solid ground');
  // The rng after the event is the same as a run whose event drew only the scene.
  const c = S.newRun('star1'); c.level.eventsDone.stars = false; S.fireEvent(c, { id: 'dragon' });
  assert.equal(a._rng(), c._rng(), 'the star draws nothing from the rng');
});

test('star: a tap pays once, also across a save and a reload', () => {
  const s = S.newRun('star2');
  fire(s);
  const g0 = s.persist.gems, gems = s.level.star.gems;
  const r = clone(s); // saved before the tap: the star is still there
  assert.deepEqual(r.level.star, s.level.star);
  assert.deepEqual(S.claimStar(r), { ok: true, gems });
  assert.equal(r.persist.gems, g0 + gems);
  assert.equal(r.level.star, null);
  assert.equal(S.claimStar(r).ok, false, 'a second tap pays nothing');
  const r2 = clone(r);
  assert.equal(r2.level.star, null, 'paid star stays paid after a reload');
  assert.equal(S.claimStar(r2).ok, false);
  assert.equal(r2.persist.gems, g0 + gems);
  S.devDigTo(r2, GAME.gate); S.step(r2, 1, { online: true });
  assert.equal(starEvents(r2).length, 0, 'the world end pays nothing more');
});

test('star: never tapped, paid once at the world end', () => {
  const s = S.newRun('star3');
  fire(s);
  const gems = s.level.star.gems;
  s.events.length = 0;
  const g0 = s.persist.gems;
  S.devDigTo(s, GAME.gate); // the gate check runs: the world end
  assert.equal(s.level.endOffered, true);
  assert.equal(s.level.star, null);
  const ev = starEvents(s);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].auto, true);
  assert.ok(s.persist.gems - g0 >= gems);
  assert.equal(S.claimStar(s).ok, false);
  const r = clone(s);
  S.chooseReward(r, 1); const g1 = r.persist.gems; S.nextWorld(r);
  assert.equal(r.persist.gems - g1, ECONOMY.worldClearGems(1), 'next world pays no star again');
});

test('star: one that lands after the gate is paid by the next world; a second shower pays the first', () => {
  const s = S.newRun('star4');
  S.devDigTo(s, GAME.gate); S.step(s, 1, { online: true });
  assert.ok(s.level.endOffered);
  fire(s);
  const gems = s.level.star.gems, g0 = s.persist.gems;
  S.chooseReward(s, 1); S.nextWorld(s);
  assert.equal(s.persist.gems - g0, ECONOMY.worldClearGems(1) + gems);
  fire(s); const first = s.level.star.gems, g1 = s.persist.gems;
  fire(s);
  assert.equal(s.persist.gems - g1, first, 'the first star paid when the second fired');
  assert.ok(s.level.star && s.level.star.gems > 0);
});

test('star: old saves without level.star load; bad stars are repaired', () => {
  const s = S.newRun('star5');
  S.devDigTo(s, 0.1);
  const edit = (f) => {
    const wrap = JSON.parse(S.serialize(s)), body = JSON.parse(wrap.body);
    f(body.level); wrap.body = JSON.stringify(body); wrap.hash = cyrb53(wrap.body);
    return S.deserialize(JSON.stringify(wrap));
  };
  const old = edit((L) => { delete L.star; });
  assert.ok(old.ok); assert.equal(old.state.level.star, null);
  for (const bad of ['x', 7, { cell: 3 }, { cell: 3, gems: -2 }, { cell: 3, gems: 1.5 }]) {
    const r = edit((L) => { L.star = bad; });
    assert.ok(r.ok); assert.equal(r.state.level.star, null, JSON.stringify(bad));
  }
  const off = edit((L) => { L.star = { cell: 1e9, gems: 9 }; });
  assert.deepEqual(off.state.level.star, { cell: -1, gems: 9 }, 'a bad cell keeps the gems');
  // A seed-only save (no snapshot) restarts the world: the star's gems carry into pending gems.
  const seed = edit((L) => { delete L.snap; L.star = { cell: 5, gems: 9 }; });
  assert.equal(seed.state.restoredFrom, 'restart');
  assert.equal(S.pendingGems(seed.state), 9 + S.pendingGems(s));
});

test('star: QA probe (20 crew, 300 s): never floating or buried, never chosen on a busy cell, same gems, paid once', () => {
  const s = S.newRun('star-probe');
  crew(s, 20);
  assert.equal(s.level.units.length, 20);
  let bad = 0, moved = 0, fired = 0, paid = 0, chosenBusy = 0;
  const g0 = s.persist.gems;
  let due = 0;
  for (let t = 0; t < 300; t++) {
    if (t % 30 === 0) { // a new shower every 30 s (the one before pays first)
      fire(s); fired++;
      const st = s.level.star;
      if (st && busy(s).has(st.cell)) chosenBusy++;
    }
    const before = s.level.star && { ...s.level.star };
    S.step(s, 1, { online: true });
    if (t % 50 === 10) S.devBreak(s, downOf(s._w, s.level.star.cell)); // dig out its ground: the next step moves it
    const st = s.level.star;
    if (before && st && st.cell !== before.cell && st.gems === before.gems) { // moved (not a new shower)
      moved++;
      if (busy(s).has(st.cell)) chosenBusy++; // the re-seat runs last in the step: busy now = busy then
    }
    if (st && st.cell >= 0 && !seatOk(s._w, st.cell) && t % 50 !== 10) bad++;
    for (const e of s.events) if (e.kind === 'star') { paid++; due += e.gems; }
    s.events.length = 0;
  }
  assert.equal(bad, 0, 'no star floating or buried after any step');
  assert.equal(chosenBusy, 0, 'no star chosen on a crew, companion, chest, pair or guard cell');
  assert.ok(moved >= 6, `stars moved when their ground went: ${moved}`);
  // Paid exactly once each: every shower but the last paid when the next fired; the last is waiting.
  assert.equal(paid, fired - 1);
  assert.ok(s.level.star && s.level.star.cell >= 0 && seatOk(s._w, s.level.star.cell));
  const left = s.level.star.gems;
  S.claimStar(s);
  assert.equal(S.claimStar(s).ok, false);
  assert.ok(s.persist.gems - g0 >= due + left, 'all star gems paid');
});

test('star: a re-seat is deterministic and skips busy cells', () => {
  const a = S.newRun('star-seat');
  crew(a, 6);
  fire(a);
  S.devBreak(a, downOf(a._w, a.level.star.cell)); // its ground is gone
  const b = clone(a), c = clone(a);
  S.step(a, 0.001, { online: true }); S.step(b, 0.001, { online: true });
  const want = a.level.star.cell;
  assert.equal(b.level.star.cell, want, 'the same choice from the same state');
  assert.ok(want >= 0 && seatOk(a._w, want));
  c.level.units[0].pos = want; // a crew unit on that cell: another seat
  S.step(c, 0.001, { online: true });
  assert.notEqual(c.level.star.cell, want);
  assert.ok(seatOk(c._w, c.level.star.cell) && !busy(c).has(c.level.star.cell));
  assert.equal(c.level.star.gems, a.level.star.gems, 'the value stays the same');
});
