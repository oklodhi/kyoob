// L3 (design-r7 item 4): sand and gravel fall. When the cell under a sand/gravel block (face
// gravity) becomes air or liquid, the block falls one cell per FALL.tick (0.5 s), then rests.
// It is the same block: hp, totals and progress do not change. Into liquid: the two swap.
// It never enters a busy cell (crew, chest, companion, pair, guard): it waits above it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { MATERIALS, MAT } from '../src/data.js';
import { cyrb53 } from '../src/rng.js';

const rewrap = (body) => { const b = JSON.stringify(body); return JSON.stringify({ v: body.v, hash: cyrb53(b), body: b }); };
const bodyOf = (text) => JSON.parse(JSON.parse(text).body);
const ON = { online: true };
const count = (w, t) => { let n = 0; for (let i = 0; i < w.N; i++) if (w.type[i] === t) n++; return n; };
const hash = (w) => cyrb53(Buffer.from(w.type).toString('base64'));

// Face frames as in flow.test.js: cell(u, v, d), d grows toward the core.
function frame(w, face) {
  const G = w.G, lo = w.m, hi = w.m + w.P - 1, mid = lo + (w.P >> 1);
  const at = (x, y, z) => x + G * (y + G * z);
  if (face === '+y') return { cell: (u, v, d) => at(mid + u, hi - 6 - d, mid + v) };
  return { cell: (u, v, d) => at(lo + 6 + d, mid + u, mid + v) }; // face -x
}
function stoneBox(s, F, r = 7, dz = 8) {
  const w = s._w;
  for (let u = -r; u <= r; u++) for (let v = -r; v <= r; v++) for (let d = -1; d <= dz; d++) {
    const i = F.cell(u, v, d);
    w.type[i] = MAT.stone; w.hp[i] = MATERIALS[MAT.stone].hp * w.scale;
  }
}
const put = (s, i, t) => { s._w.type[i] = t; s._w.hp[i] = MATERIALS[t].liquid ? 0 : MATERIALS[t].hp * s._w.scale; };
function seal(s) {
  const w = s._w;
  w.orig = { type: w.type.slice(), hp: w.hp.slice() };
  let t = 0, n = 0;
  for (let i = 0; i < w.N; i++) if (w.hp[i] > 0) { t += w.hp[i]; n++; }
  w.totalHp = t; w.blockCount = n; s.level.dealt = 0;
}
const run = (seed = 'l3-fall') => S.newRun(seed);
// A sand column of height h at (0,0), depth 0..h-1, over a 'shaft' of air below (depth h..h+gap-1).
function column(seed, face = '+y', h = 3, gap = 3) {
  const s = run(seed), w = s._w, F = frame(w, face);
  stoneBox(s, F);
  for (let d = 0; d < h; d++) put(s, F.cell(0, 0, d), d % 2 ? MAT.gravel : MAT.sand);
  seal(s);
  for (let d = h; d < h + gap; d++) S.devBreak(s, F.cell(0, 0, d));
  return { s, w, F, h, gap };
}

test('L3: sand and gravel fall along face gravity (faces +y and -x), 1 cell per 0.5 s, then rest', () => {
  assert.ok(S.isFalling(MAT.sand) && S.isFalling(MAT.gravel) && !S.isFalling(MAT.stone) && !S.isFalling(MAT.water));
  for (const face of ['+y', '-x']) {
    const s = run('l3-face'), w = s._w, F = frame(w, face);
    stoneBox(s, F);
    const A = F.cell(0, 0, 0), D1 = F.cell(0, 0, 1), D2 = F.cell(0, 0, 2), D3 = F.cell(0, 0, 3);
    put(s, A, MAT.sand); seal(s);
    S.devBreak(s, D2); S.devBreak(s, D1); // a 2-deep hole under it
    assert.equal(S.downOf(w, A), D1);
    S.step(s, 0.5, ON); // queued before this step: one tick
    assert.equal(w.type[D1], MAT.sand, `${face}: fell one cell after 0.5 s`);
    assert.equal(w.type[A], 0);
    S.step(s, 0.5, ON);
    assert.equal(w.type[D2], MAT.sand, `${face}: next cell after another 0.5 s`);
    assert.equal(w.type[D3], MAT.stone);
    for (let k = 0; k < 6; k++) S.step(s, 0.5, ON);
    assert.equal(w.type[D2], MAT.sand, `${face}: rests on stone; never floats`);
    assert.equal(s.level.fallQ.length, 0, 'queue empty when at rest');
  }
});

test('L3: a column falls and stacks; progress, totals and block counts unchanged by moves', () => {
  const { s, w, F, h, gap } = column('l3-stack', '+y', 3, 3);
  const p0 = S.progress(s), t0 = w.totalHp, n0 = w.blockCount, b0 = s.persist.stats.blocks, sh0 = s.persist.shards;
  const sand0 = count(w, MAT.sand), gr0 = count(w, MAT.gravel);
  // Damage the bottom block: its damage moves with it.
  const bottom = F.cell(0, 0, h - 1);
  const hp0 = w.hp[bottom] * 0.5;
  w.hp[bottom] = hp0;
  for (let k = 0; k < 20; k++) S.step(s, 0.5, ON);
  for (let d = 0; d < gap; d++) assert.equal(w.type[F.cell(0, 0, d)], 0, `top cell ${d} empty`);
  for (let d = gap; d < gap + h; d++) assert.ok(S.isFalling(w.type[F.cell(0, 0, d)]), `stacked at depth ${d}`);
  assert.equal(w.type[F.cell(0, 0, gap + h - 1)], (h - 1) % 2 ? MAT.gravel : MAT.sand, 'order kept');
  assert.equal(w.hp[F.cell(0, 0, gap + h - 1)], hp0, 'the damaged block kept its hp');
  assert.equal(count(w, MAT.sand), sand0); assert.equal(count(w, MAT.gravel), gr0);
  assert.equal(S.progress(s), p0, 'progress unchanged');
  assert.equal(w.totalHp, t0); assert.equal(w.blockCount, n0);
  assert.equal(s.persist.stats.blocks, b0, 'a moved block is not a dug block');
  assert.equal(s.persist.shards, sh0);
  // Digging a fallen block counts once, like any block.
  S.devBreak(s, F.cell(0, 0, gap + h - 1));
  assert.equal(s.persist.stats.blocks, b0 + 1);
});

test('L3: falling into liquid displaces it (volume kept)', () => {
  const s = run('l3-liquid'), w = s._w, F = frame(w, '+y');
  stoneBox(s, F);
  const A = F.cell(0, 0, 0), D = F.cell(0, 0, 1), D2 = F.cell(0, 0, 2);
  put(s, A, MAT.sand); put(s, D, MAT.water); seal(s);
  S.devBreak(s, D2); // the water falls into the hole, the sand follows it in
  const water0 = count(w, MAT.water);
  for (let k = 0; k < 10; k++) S.step(s, 0.5, ON);
  assert.equal(w.type[D2], MAT.sand, 'sand reached the bottom');
  assert.equal(count(w, MAT.water), water0, 'water count kept');
  assert.equal(w.type[D], MAT.water, 'the sand sank through the water: the water moved up into its old cell');
  assert.equal(w.type[A], 0);
});

test('L3: a falling block stops above crew and closed chests; falls when the crew leaves', () => {
  // A crew unit held in place at depth 2 (two cells below the sand).
  const s2 = column('l3-busy2', '+y', 1, 3);
  const U2 = s2.F.cell(0, 0, 2), w2 = s2.w;
  const unit = { id: 99, type: 0, pos: U2, target: -1, travel: 0, budget: 0 };
  s2.s.level.units.push(unit);
  for (let k = 0; k < 6; k++) { unit.pos = U2; unit.budget = 0; S.stepFall(s2.s); }
  assert.equal(w2.type[s2.F.cell(0, 0, 1)], MAT.sand, 'stopped right above the crew');
  assert.equal(w2.type[U2], 0, 'never crushes the crew');
  assert.deepEqual(s2.s.level.fallWait, [s2.F.cell(0, 0, 1)], 'held in the wait list');
  assert.equal(s2.s.level.fallQ.length, 0, 'not in the queue (catch-up is not held to 1 s steps)');
  s2.s.level.units.length = 0; // the crew walks away
  S.step(s2.s, 1, ON);         // wake (once a second), then it falls
  S.step(s2.s, 1, ON);
  assert.equal(w2.type[s2.F.cell(0, 0, 3)], MAT.sand, 'falls once the cell is free, to the bottom');
  assert.equal(w2.type[s2.F.cell(0, 0, 1)], 0);
  assert.equal(s2.s.level.fallWait.length, 0);
  // Closed chest in air: same rule.
  const s3 = column('l3-busy3', '+y', 1, 3);
  s3.w.chests.push({ cell: s3.F.cell(0, 0, 3), opened: false, found: true, scenario: 'potion' });
  for (let k = 0; k < 10; k++) S.step(s3.s, 0.5, ON);
  assert.equal(s3.w.type[s3.F.cell(0, 0, 2)], MAT.sand, 'stops above the chest');
  assert.equal(s3.w.type[s3.F.cell(0, 0, 3)], 0);
});

test('L3: fall is deterministic; budget per tick', () => {
  const runOnce = () => {
    const s = run('l3-det'), w = s._w, F = frame(w, '+y');
    stoneBox(s, F);
    for (let u = -5; u < 5; u++) for (let v = -5; v < 5; v++) put(s, F.cell(u, v, 0), (u + v) & 1 ? MAT.sand : MAT.gravel);
    seal(s);
    for (let u = -5; u < 5; u++) for (let v = -5; v < 5; v++) S.devBreak(s, F.cell(u, v, 1));
    s.events.length = 0;
    S.step(s, 0.5, ON);
    const first = s.events.filter((e) => e.kind === 'fall').length;
    for (let k = 0; k < 10; k++) S.step(s, 0.5, ON);
    return { h: hash(w), first, fallen: count(w, MAT.sand) + count(w, MAT.gravel) };
  };
  const a = runOnce(), b = runOnce();
  assert.equal(a.first, S.FALL.moves, 'at most FALL.moves per tick');
  assert.equal(a.h, b.h, 'same seed + same actions = identical w.type');
});

test('L3: save and load mid-fall continues the same fall; old saves load', () => {
  const mk = () => column('l3-save', '+y', 3, 4);
  const a = mk();
  S.step(a.s, 0.5, ON); S.step(a.s, 0.5, ON); S.step(a.s, 0.25, ON);
  assert.ok(a.s.level.fallQ.length > 0, 'mid-fall');
  const text = S.serialize(a.s);
  const back = S.deserialize(text);
  assert.ok(back.ok);
  const s2 = back.state;
  assert.deepEqual(Array.from(s2._w.type), Array.from(a.w.type), 'fallen cells load as they were');
  assert.deepEqual(s2.level.fallQ, a.s.level.fallQ, 'queue loads');
  assert.equal(s2.level.fallAcc, a.s.level.fallAcc);
  assert.ok(Math.abs(S.progress(s2) - S.progress(a.s)) < 1e-9, 'progress same after load');
  for (let k = 0; k < 12; k++) { S.step(a.s, 0.5, ON); S.step(s2, 0.5, ON); }
  assert.deepEqual(Array.from(s2._w.type), Array.from(a.w.type), 'fall after load = fall without the save');
  assert.ok(Math.abs(s2._w.totalHp - a.w.totalHp) < 1e-6);
  // Old save without fall fields: defaults, keeps playing.
  const body = bodyOf(text);
  delete body.level.fallQ; delete body.level.fallWait; delete body.level.fallAcc;
  const old = S.deserialize(rewrap(body));
  assert.ok(old.ok, 'old save without fall fields loads');
  assert.deepEqual(old.state.level.fallQ, []);
  assert.deepEqual(old.state.level.fallWait, []);
  assert.equal(old.state.level.fallAcc, 0);
  S.step(old.state, 2, ON);
});

test('L3: catch-up runs 1 s steps while blocks fall (same as the 1 s path, crew included); split = whole', () => {
  const make = () => {
    const s = run('l3-catch'), w = s._w, F = frame(w, '+y');
    stoneBox(s, F);
    for (let u = -5; u < 5; u++) for (let v = -5; v < 5; v++) for (let d = 0; d < 2; d++) put(s, F.cell(u, v, d), MAT.sand);
    seal(s);
    for (let u = -5; u < 5; u++) for (let v = -5; v < 5; v++) for (let d = 2; d < 5; d++) S.devBreak(s, F.cell(u, v, d));
    s.persist.shards = 1e9;
    let placed = 0;
    for (const f of w.frontier) {
      for (const dd of [1, -1, w.G, -w.G, w.G * w.G, -w.G * w.G]) {
        const c = f + dd;
        if (c >= 0 && c < w.N && w.type[c] === 0 && w.reach[c] && S.placeCrew(s, placed % 3, c).ok) { placed++; break; }
      }
      if (placed >= 6) break;
    }
    assert.ok(placed > 0);
    return { s, w };
  };
  const a = make(), b = make(), c = make();
  assert.ok(a.s.level.fallQ.length > 0);
  const done = S.catchUp(a.s, 4 * 3600, {}, { maxSteps: 3 });
  assert.equal(done, 3, 'three 1 s steps while blocks fall');
  for (let k = 0; k < 3; k++) S.step(b.s, 1, { online: false });
  assert.deepEqual(Array.from(a.w.type), Array.from(b.w.type), 'same cells as the 1 s path');
  assert.equal(a.s.level.dealt, b.s.level.dealt, 'same digging');
  // Split catch-up = one catch-up.
  const track = {};
  let left = 2 * 3600;
  while (left > 1e-9 && !a.s.level.endOffered) { const d = S.catchUp(a.s, left, {}, { maxSteps: 40, track }); if (!d) break; left -= d; }
  S.catchUp(c.s, 3, {}, {});
  S.catchUp(c.s, 2 * 3600, {}, {});
  assert.equal(hash(a.w), hash(c.w), 'split catch-up gives the same world');
  assert.equal(a.s.level.dealt, c.s.level.dealt);
});

test('L3: a real dig under surface sand makes it fall; never floats (real world)', () => {
  const s = S.newRun('l3-real'), w = s._w;
  let A = -1;
  for (let i = 0; i < w.N && A < 0; i++) {
    if (!S.isFalling(w.type[i])) continue;
    const d = S.downOf(w, i);
    if (d >= 0 && w.type[d] && !S.isFalling(w.type[d]) && !MATERIALS[w.type[d]].liquid && !MATERIALS[w.type[d]].core && !w.chests.some((c) => c.cell === i)) A = i;
  }
  assert.ok(A >= 0, 'a sand or gravel block on a non-falling block');
  const t = w.type[A], D = S.downOf(w, A), crumbled0 = s.persist.stats.crumbled || 0;
  S.devBreak(s, D);
  const crumbled = (s.persist.stats.crumbled || 0) > crumbled0 && w.type[A] === 0 && !s.level.fallQ.includes(A);
  for (let k = 0; k < 4; k++) S.step(s, 0.5, ON);
  assert.equal(w.type[A], 0, 'the block left its cell');
  if (!crumbled) assert.ok(s.events.some((e) => e.kind === 'fall' && e.from === A && e.to === D) || w.type[D] === t, 'it fell into the dug cell');
  for (let k = 0; k < 40; k++) S.step(s, 0.5, ON);
  // No falling block anywhere it touched rests over air.
  for (const c of [A, D]) for (let j = c, n = 0; n < 40 && j >= 0; n++, j = S.downOf(w, j)) {
    if (S.isFalling(w.type[j])) assert.ok(!(w.type[S.downOf(w, j)] === 0), 'never floats');
  }
});

// Crafted cells on the +y top face (above and at the surface plane), then a save round trip so
// reach, frontier and totals are rebuilt from the crafted planet.
function topRun(seed, build) {
  const s = run(seed), w = s._w, G = w.G, hi = w.m + w.P - 1, mid = w.m + (w.P >> 1);
  const at = (x, y, z) => x + G * (y + G * z);
  for (let x = mid - 4; x <= mid + 4; x++) for (let z = mid - 4; z <= mid + 4; z++) {
    for (let y = hi - 4; y <= hi; y++) put(s, at(x, y, z), MAT.stone);
    for (let y = hi + 1; y <= hi + 5; y++) { w.type[at(x, y, z)] = 0; w.hp[at(x, y, z)] = 0; }
  }
  build((x, y, z, t) => { const i = at(mid + x, hi + y, mid + z); if (t) put(s, i, t); else { w.type[i] = 0; w.hp[i] = 0; } return i; });
  seal(s);
  const back = S.deserialize(S.serialize(s));
  assert.ok(back.ok);
  const s2 = back.state;
  return { s: s2, w: s2._w, c: (x, y, z) => at(mid + x, hi + y, mid + z) };
}

test('L3 review: a piece that hung only on a fallen block crumbles (settle runs for the vacated cell)', () => {
  // Q (stone, on a stone foot) | A (sand, on B) | P (stone, hangs on A only). Dig B: A falls, P is loose.
  const { s, w, c } = topRun('l3-settle', (set) => {
    set(-1, 1, 0, MAT.stone); set(-1, 2, 0, MAT.stone); // Q's foot and Q
    set(0, 1, 0, MAT.stone);                             // B
    set(0, 2, 0, MAT.sand);                              // A
    set(1, 2, 0, MAT.stone);                             // P
  });
  const A = c(0, 2, 0), B = c(0, 1, 0), P = c(1, 2, 0);
  assert.equal(S.downOf(w, A), B);
  const cr0 = s.persist.stats.crumbled || 0;
  S.devBreak(s, B);
  assert.equal(w.type[P], MAT.stone, 'P still hangs on A right after the dig (A holds it, linked through Q)');
  for (let k = 0; k < 4; k++) S.step(s, 0.5, ON);
  assert.equal(w.type[B], MAT.sand, 'A fell into B');
  assert.equal(w.type[P], 0, 'P no longer floats: it crumbled');
  assert.ok((s.persist.stats.crumbled || 0) > cr0);
  assert.equal(w.type[c(-1, 2, 0)], MAT.stone, 'Q (still linked) stays');
});

test('L3 review: sand that seals a pocket takes it out of reach; no crew targets inside it', () => {
  // Shaft S1 (surface) over S2, tunnel T1, T2 off S2. Sand above S1 falls to S2 and seals T1, T2.
  const { s, w, c } = topRun('l3-seal', (set) => {
    set(0, 0, 0, 0); set(0, -1, 0, 0); set(1, -1, 0, 0); set(2, -1, 0, 0);
    set(0, 1, 0, MAT.stone);                             // a block over the shaft, holding the sand
    set(0, 2, 0, MAT.sand);
    set(-1, 1, 0, MAT.stone); set(-1, 2, 0, MAT.stone);  // the sand is linked through these
  });
  const S2 = c(0, -1, 0), T1 = c(1, -1, 0), T2 = c(2, -1, 0);
  S.devBreak(s, c(0, 1, 0)); // opens the shaft (the sand above it starts to fall)
  assert.ok(w.reach[T1] && w.reach[T2], 'the tunnel is reached through the shaft');
  const inside = new Set();
  for (const t of [T1, T2]) for (const d of [1, -1, w.G, -w.G, w.G * w.G, -w.G * w.G]) if (w.type[t + d]) inside.add(t + d);
  assert.ok([...inside].some((b) => w.frontier.has(b)), 'tunnel walls are in the frontier before');
  for (let k = 0; k < 10; k++) S.step(s, 0.5, ON);
  assert.equal(w.type[S2], MAT.sand, 'the sand landed at the shaft bottom');
  assert.ok(!w.reach[T1] && !w.reach[T2], 'the sealed pocket is no longer reached');
  for (const b of inside) if (b !== S2) assert.ok(!w.frontier.has(b) || [1, -1, w.G, -w.G, w.G * w.G, -w.G * w.G].some((d) => w.reach[b + d]), `block ${b} only touching the pocket left the frontier`);
  // Crew placed now never pick a block that only touches the pocket.
  s.persist.shards = 1e9;
  const air = c(0, 0, 0);
  assert.ok(S.placeCrew(s, 0, air).ok);
  for (let k = 0; k < 60; k++) {
    S.step(s, 1, ON);
    for (const u of s.level.units) if (u.target >= 0) assert.ok([1, -1, w.G, -w.G, w.G * w.G, -w.G * w.G].some((d) => w.reach[u.target + d]) || u.target === S2, 'crew target touches reached air');
  }
});

test('L3 review: a structure clears once; a fall out of a structure cell does not damage it', () => {
  const s = S.newRun('l3-struct'), w = s._w;
  const st = w.structures.find((x) => x.cells.length > 2);
  assert.ok(st);
  for (const cc of st.cells) if (w.type[cc] && !MATERIALS[w.type[cc]].liquid) S.devBreak(s, cc);
  const n1 = s.persist.stats.structuresCleared, g1 = s.events.filter((e) => e.kind === 'structureGone').length;
  assert.equal(g1, 1);
  // Sand comes to rest in a cleared structure cell and is dug: no second count.
  const X = st.cells[0];
  put(s, X, MAT.sand);
  S.devBreak(s, X);
  assert.equal(s.persist.stats.structuresCleared, n1, 'counted once');
  assert.equal(s.events.filter((e) => e.kind === 'structureGone').length, 1, 'one structureGone');
  // Saved and loaded: still counted once.
  const back = S.deserialize(S.serialize(s)).state;
  put(back, X, MAT.sand); S.devBreak(back, X);
  assert.equal(back.persist.stats.structuresCleared, n1, 'cleared flag saved');
  // Old save without structCleared: an empty structure counts as cleared.
  const body = bodyOf(S.serialize(s)); delete body.level.structCleared;
  const old = S.deserialize(rewrap(body)).state;
  put(old, X, MAT.sand); S.devBreak(old, X);
  assert.equal(old.persist.stats.structuresCleared, n1, 'old save: empty structure is cleared');
  // An intact structure: sand in one of its cells falls out; it is not damaged by the move.
  const s2 = S.newRun('l3-struct2'), w2 = s2._w;
  let home = null, X2 = -1;
  for (const h of w2.structures) {
    if (h.damaged) continue;
    const x = h.cells.find((cc) => { const d = S.downOf(w2, cc); return w2.type[cc] && d >= 0 && w2.struct[d] < 0 && !MATERIALS[w2.type[d]].core && !w2.chests.some((k) => k.cell === cc); });
    if (x !== undefined) { home = h; X2 = x; break; }
  }
  assert.ok(home);
  put(s2, X2, MAT.sand);
  const D2 = S.downOf(w2, X2);
  w2.type[D2] = 0; w2.hp[D2] = 0; // the cell under it is open (not a dig of the structure)
  s2.level.fallQ.push(X2); w2.fallIn = null;
  S.step(s2, 0.5, ON);
  assert.equal(w2.type[D2], MAT.sand, 'fell out of the structure cell');
  assert.ok(!home.damaged, 'a fall does not damage the home');
});
