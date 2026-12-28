// L2 (design-r7 item 4): liquids flow. When a cell next to a liquid becomes air, the liquid moves
// down (face gravity) first, else sideways onto a solid floor; volume kept; ≤ 64 moves a second;
// lava next to water turns into obsidian (a normal diggable block in the totals).
// R9-L: liquids have hit points and are in a new world's totals; a moved liquid keeps its hit points.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { MATERIALS, MAT } from '../src/data.js';
import { cyrb53 } from '../src/rng.js';

const rewrap = (body) => { const b = JSON.stringify(body); return JSON.stringify({ v: body.v, hash: cyrb53(b), body: b }); };
const bodyOf = (text) => JSON.parse(JSON.parse(text).body);
const ON = { online: true };
const count = (w, t) => { let n = 0; for (let i = 0; i < w.N; i++) if (w.type[i] === t) n++; return n; };

// Face frames: inward = the gravity step (grid delta), u/v = two sideways axes.
// Face +y: down is y-1. Face -x: down is x+1.
function frame(w, face) {
  const G = w.G, lo = w.m, hi = w.m + w.P - 1, mid = lo + (w.P >> 1);
  const at = (x, y, z) => x + G * (y + G * z);
  if (face === '+y') return { G, cell: (u, v, d) => at(mid + u, hi - 6 - d, mid + v), down: -G };
  return { G, cell: (u, v, d) => at(lo + 6 + d, mid + u, mid + v), down: 1 };
}
// Fill a box of the planet (u, v in -r..r, depth 0..dz) with plain stone: no caves, no liquid.
function stoneBox(s, F, r = 7, dz = 4) {
  const w = s._w;
  for (let u = -r; u <= r; u++) for (let v = -r; v <= r; v++) for (let d = -1; d <= dz; d++) {
    const i = F.cell(u, v, d);
    w.type[i] = MAT.stone; w.hp[i] = MATERIALS[MAT.stone].hp * w.scale;
  }
}
// Make the crafted cells part of the generated planet (so saves and totals treat them as pristine).
function seal(s) {
  const w = s._w;
  for (let i = 0; i < w.N; i++) if (MATERIALS[w.type[i]].liquid) w.hp[i] = MATERIALS[w.type[i]].hp * w.scale; // R9-L
  w.orig = { type: w.type.slice(), hp: w.hp.slice() };
  let t = 0, n = 0;
  for (let i = 0; i < w.N; i++) if (w.hp[i] > 0) { t += w.hp[i]; n++; }
  w.totalHp = t; w.blockCount = n; s.level.dealt = 0;
}
const run = (seed = 'l2-flow') => S.newRun(seed);

test('L2: liquid falls along face gravity first (faces +y and -x)', () => {
  for (const face of ['+y', '-x']) {
    const s = run(), w = s._w, F = frame(w, face);
    stoneBox(s, F);
    const A = F.cell(0, 0, 0), D = F.cell(0, 0, 1), side = F.cell(1, 0, 0);
    assert.equal(S.downOf(w, A), D, `${face}: down of a cell is one step toward the core`);
    assert.equal(D - A, F.down);
    w.type[A] = MAT.water; w.hp[A] = 0;
    S.devBreak(s, side);            // an air cell beside it, on a solid floor
    S.devBreak(s, D);               // and the hole under it
    S.step(s, 1, ON);
    assert.equal(w.type[D], MAT.water, `${face}: water fell into the hole under it`);
    assert.equal(w.type[A], 0, `${face}: its old cell is air`);
    assert.equal(w.type[side], 0, `${face}: down comes before sideways`);
    // Nowhere lower to go: it moves sideways onto a solid floor.
    const s2 = run(), w2 = s2._w;
    stoneBox(s2, F);
    w2.type[A] = MAT.water; w2.hp[A] = 0;
    S.devBreak(s2, side);
    S.step(s2, 1, ON);
    assert.equal(w2.type[side], MAT.water, `${face}: water spread sideways onto a solid floor`);
    assert.equal(w2.type[A], 0);
  }
});

test('L2: sideways spread is limited; a pond with nowhere to go stays', () => {
  const s = run(), w = s._w, F = frame(w, '+y');
  stoneBox(s, F);
  const A = F.cell(0, 0, 0);
  w.type[A] = MAT.water;
  for (let u = 1; u <= 6; u++) S.devBreak(s, F.cell(u, 0, 0)); // a flat tunnel
  for (let k = 0; k < 20; k++) S.step(s, 1, ON);
  let at = -1;
  for (let u = 0; u <= 6; u++) if (w.type[F.cell(u, 0, 0)] === MAT.water) at = u;
  assert.ok(at >= 1 && at <= S.FLOW.side, `moved ${at} cells (≤ ${S.FLOW.side})`);
  assert.equal(count(w, MAT.water) >= 1, true);
  assert.equal(s.level.flowQ.length, 0, 'the queue empties: the liquid rests');
});

// 100 water cells over 100 holes.
function sheet(seed) {
  const s = run(seed), w = s._w, F = frame(w, '+y');
  stoneBox(s, F, 7, 4);
  const tops = [];
  for (let u = -5; u < 5; u++) for (let v = -5; v < 5; v++) { const A = F.cell(u, v, 1); w.type[A] = MAT.water; w.hp[A] = 0; tops.push(A); }
  seal(s);
  for (let u = -5; u < 5; u++) for (let v = -5; v < 5; v++) S.devBreak(s, F.cell(u, v, 2));
  return { s, w, F, tops };
}
const fallen = ({ w, F }) => { let n = 0; for (let u = -5; u < 5; u++) for (let v = -5; v < 5; v++) if (w.type[F.cell(u, v, 2)] === MAT.water) n++; return n; };

test('L2: at most 64 moves a second; the rest waits in the queue', () => {
  const t = sheet('l2-budget');
  const water0 = count(t.w, MAT.water);
  let moves = 0;
  t.s.events.length = 0;
  S.step(t.s, 1, ON);
  moves = t.s.events.filter((e) => e.kind === 'flow').length;
  assert.equal(moves, S.FLOW.moves, 'exactly the budget in the first second');
  assert.equal(fallen(t), 64);
  S.step(t.s, 1, ON);
  assert.equal(fallen(t), 100, 'the rest next second');
  assert.equal(count(t.w, MAT.water), water0, 'volume kept');
  // A long step (offline catch-up) runs one flow tick per whole second, bounded by the queue.
  const t2 = sheet('l2-budget');
  S.step(t2.s, 5, { online: false });
  assert.equal(fallen(t2), 100);
});

// A real pond: dig the block under a water cell; after 3 s the water is in the hole.
function pondRun(seed) {
  const s = S.newRun(seed), w = s._w;
  let W = -1;
  for (let i = 0; i < w.N && W < 0; i++) {
    if (w.type[i] !== MAT.water) continue;
    const d = S.downOf(w, i);
    if (d >= 0 && w.type[d] && !MATERIALS[w.type[d]].liquid && !MATERIALS[w.type[d]].core) W = i;
  }
  return { s, w, W };
}
test('L2: pond drains into a hole dug under it; water count kept; deterministic', () => {
  const runOnce = () => {
    const { s, w, W } = pondRun('l2-pond');
    assert.ok(W >= 0, 'a pond cell over a solid bed');
    const water0 = count(w, MAT.water), D = S.downOf(w, W);
    S.devBreak(s, D);
    for (let k = 0; k < 3; k++) S.step(s, 1, ON);
    assert.equal(w.type[D], MAT.water, 'the water is in the hole');
    assert.equal(count(w, MAT.water), water0, 'total water cell count is the same');
    // More digging around the pond, then compare whole worlds.
    S.devBreak(s, S.downOf(w, D));
    for (let k = 0; k < 10; k++) S.step(s, 1, ON);
    return { h: cyrb53(Buffer.from(w.type).toString('base64')), water: count(w, MAT.water), water0 };
  };
  const a = runOnce(), b = runOnce();
  assert.equal(a.h, b.h, 'same seed + same actions = identical w.type');
  assert.equal(a.water, a.water0);
});

test('L2: lava meets water → obsidian (diggable, in the totals)', () => {
  const s = run(), w = s._w, F = frame(w, '+y');
  stoneBox(s, F);
  const H = F.cell(0, 0, 1), W = F.cell(0, 0, 0), Lv = F.cell(0, 0, 2); // lava sits under the hole
  w.type[W] = MAT.water; w.hp[W] = 0;
  w.type[Lv] = MAT.lava; w.hp[Lv] = 0;
  seal(s);
  S.devBreak(s, H);
  const lava0 = count(w, MAT.lava), total0 = w.totalHp, n0 = w.blockCount, p0 = S.progress(s), lavaHp = w.hp[Lv];
  S.step(s, 1, ON);
  assert.equal(w.type[H], MAT.water, 'water fell next to the lava');
  assert.equal(w.type[Lv], MAT.obsidian, 'the lava cell is obsidian');
  assert.equal(count(w, MAT.lava), lava0 - 1, 'lava −1');
  const ohp = MATERIALS[MAT.obsidian].hp * w.scale;
  // R9-L: the lava cell's hit points leave the totals and the obsidian's join them (100% stays reachable).
  assert.ok(Math.abs(w.totalHp - total0 - (ohp - lavaHp)) < 1e-3, 'obsidian replaces the lava in totalHp');
  assert.equal(w.blockCount, n0, 'one block for one block');
  assert.ok(S.progress(s) <= p0 + 1e-9, 'progress does not jump');
  // Save and load keep the obsidian and the water; progress is the same.
  const back = S.deserialize(S.serialize(s));
  assert.ok(back.ok);
  assert.equal(back.state._w.type[Lv], MAT.obsidian);
  assert.equal(back.state._w.type[H], MAT.water);
  assert.ok(Math.abs(back.state._w.totalHp - w.totalHp) < 1e-3);
  assert.ok(Math.abs(S.progress(back.state) - S.progress(s)) < 1e-6);
  // It digs like a normal block.
  const b0 = s.persist.stats.blocks;
  S.devBreak(s, Lv);
  assert.equal(w.type[Lv], 0);
  assert.equal(s.persist.stats.blocks, b0 + 1);
});

test('R9-L: breaking water next to lava makes no obsidian; only a move does', () => {
  const s = run('r9l-obs'), w = s._w, F = frame(w, '+y');
  stoneBox(s, F);
  const W = F.cell(0, 0, 1), Lv = F.cell(1, 0, 1);  // water and lava side by side, both resting
  w.type[W] = MAT.water; w.type[Lv] = MAT.lava;
  seal(s);
  const obs0 = count(w, MAT.obsidian);
  S.devBreak(s, W);                                    // scoop the water (crafted: at rest beside lava)
  assert.equal(count(w, MAT.obsidian), obs0, 'the break itself makes none');
  for (let k = 0; k < 5; k++) S.step(s, 1, ON);
  assert.equal(count(w, MAT.obsidian), obs0, 'no obsidian from a break');
  assert.equal(w.type[W], 0, 'the scooped cell stays a dent (no sideways inflow)');
  assert.equal(w.type[Lv], MAT.lava, 'the lava stays');
  // Lava does not touch water any more: a later water move next to it makes obsidian.
  const s2 = run('r9l-obs2'), w2 = s2._w, F2 = frame(w2, '+y');
  stoneBox(s2, F2);
  const A = F2.cell(0, 0, 0), H = F2.cell(0, 0, 1), L2 = F2.cell(1, 0, 1);
  w2.type[A] = MAT.water; w2.type[L2] = MAT.lava;
  seal(s2);
  S.devBreak(s2, H);
  S.step(s2, 1, ON);
  assert.ok(w2.type[L2] === MAT.obsidian || w2.type[H] === MAT.obsidian, 'a flow that brings water and lava together makes obsidian');
});

test('L2: save and load mid-flow continues the same flow; old saves load', () => {
  const t = sheet('l2-save');
  S.step(t.s, 1, ON);
  assert.equal(fallen(t), 64);
  const text = S.serialize(t.s);
  const back = S.deserialize(text);
  assert.ok(back.ok);
  const s2 = back.state, w2 = s2._w;
  assert.deepEqual(Array.from(w2.type), Array.from(t.w.type), 'flowed cells load as they were');
  assert.deepEqual(s2.level.flowQ, t.s.level.flowQ, 'the flow queue loads');
  S.step(t.s, 1, ON); S.step(s2, 1, ON);
  assert.deepEqual(Array.from(w2.type), Array.from(t.w.type), 'flow after load = flow without the save');
  assert.equal(fallen({ w: w2, F: t.F }), 100);
  // An old save (no moved, flowQ, flowSide) loads with empty defaults and keeps playing.
  const body = bodyOf(text);
  delete body.level.moved; delete body.level.flowQ; delete body.level.flowSide;
  const old = S.deserialize(rewrap(body));
  assert.ok(old.ok, 'old save without flow fields loads');
  assert.deepEqual(old.state.level.flowQ, []);
  assert.deepEqual(old.state.level.flowSide, {});
  S.step(old.state, 2, ON);
});

test('L2 review: obsidian formed then dug keeps progress over save/load; shown progress never drops; gate stays open', () => {
  const s = run(), w = s._w, F = frame(w, '+y');
  stoneBox(s, F);
  const H = F.cell(0, 0, 1), W = F.cell(0, 0, 0), Lv = F.cell(0, 0, 2);
  w.type[W] = MAT.water; w.type[Lv] = MAT.lava;
  seal(s);
  S.devBreak(s, H);
  const shown0 = S.shownProgress(s);
  s.level.endOffered = true; // as if the world-end card had been offered
  S.step(s, 1, ON);
  assert.equal(w.type[Lv], MAT.obsidian);
  assert.ok(S.progress(s) < shown0, 'raw progress dips when obsidian joins the totals');
  assert.ok(S.shownProgress(s) >= shown0 - 1e-12, 'shown progress does not go down');
  assert.equal(s.level.endOffered, true, 'the gate stays open');
  s.level.endOffered = false;
  S.devBreak(s, Lv); // dig the obsidian
  const p1 = S.progress(s), t1 = w.totalHp, n1 = w.blockCount;
  const back = S.deserialize(S.serialize(s));
  assert.ok(back.ok);
  assert.ok(Math.abs(back.state._w.totalHp - t1) < 1e-3, 'totalHp keeps the dug obsidian');
  assert.equal(back.state._w.blockCount, n1);
  assert.ok(Math.abs(S.progress(back.state) - p1) < 1e-6, `progress ${S.progress(back.state)} = ${p1} after load`);
  assert.ok(Math.abs(S.shownProgress(back.state) - S.shownProgress(s)) < 1e-6);
});

test('L2 review: catch-up runs 1 s steps while liquid flows (same as the 1 s path, crew included)', () => {
  const make = () => {
    const t = sheet('l2-catch');
    const w = t.w;
    t.s.persist.shards = 1e9;
    let placed = 0;
    for (const f of w.frontier) {
      for (const d of [1, -1, w.G, -w.G, w.G * w.G, -w.G * w.G]) {
        const a = f + d;
        if (a >= 0 && a < w.N && w.type[a] === 0 && w.reach[a] && S.placeCrew(t.s, placed % 3, a).ok) { placed++; break; }
      }
      if (placed >= 6) break;
    }
    assert.ok(placed > 0);
    return t;
  };
  const a = make(), b = make();
  assert.ok(a.s.level.flowQ.length > 0);
  const done = S.catchUp(a.s, 4 * 3600, {}, { maxSteps: 3 });
  assert.equal(done, 3, 'three 1 s steps while the queue is busy');
  for (let k = 0; k < 3; k++) S.step(b.s, 1, { online: false });
  assert.deepEqual(Array.from(a.w.type), Array.from(b.w.type), 'same cells as the 1 s path');
  assert.equal(a.s.level.dealt, b.s.level.dealt, 'same digging');
  assert.equal(fallen(a), 100);
});

test('L2 review: liquid in a structure cell counts as empty; no flow into the pair or guard cell', () => {
  const s = S.newRun('l2-struct'), w = s._w;
  const st = w.structures.find((x) => x.cells.length > 2);
  assert.ok(st, 'a structure');
  w.type[st.cells[0]] = MAT.water; w.hp[st.cells[0]] = 0; // water flowed into its first cell
  s.events.length = 0;
  for (const c of st.cells.slice(1)) if (w.type[c] !== 0 && !MATERIALS[w.type[c]].liquid) S.devBreak(s, c);
  assert.ok(s.events.some((e) => e.kind === 'structureGone' && e.structure === st.id), 'structureGone fires');
  // Pair and guard cells stay dry.
  for (const who of ['pair', 'guard']) {
    const s2 = run(), w2 = s2._w, F = frame(w2, '+y');
    stoneBox(s2, F);
    const A = F.cell(0, 0, 0), D = F.cell(0, 0, 1);
    w2.type[A] = MAT.water; w2.hp[A] = 0;
    S.devBreak(s2, D);
    if (who === 'pair') s2.level.pair = { structure: -1, cell: D, scene: 0 };
    else s2.level.guard = { x: 0, y: 0, z: 0, taps: 99, life: 999, windup: 99, name: 'g', cell: D };
    S.step(s2, 1, ON);
    assert.equal(w2.type[D], 0, `${who} cell stays air`);
    assert.equal(w2.type[A], MAT.water);
  }
});
