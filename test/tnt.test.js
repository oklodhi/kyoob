// A2 TNT blasts (design-r7 item 2): a TNTeam unit saves its hits and lets them go as one blast
// every blastSec over the target and its face neighbors (a 3D plus). Same damage a second.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { GAME, CREW } from '../src/content.js';
import { MATERIALS, MAT } from '../src/data.js';
import { cyrb53 } from '../src/rng.js';

const TNT = CREW.types.findIndex((t) => t.id === 'tnt');
const ON = { online: true };
const rewrap = (body) => { const b = JSON.stringify(body); return JSON.stringify({ v: body.v, hash: cyrb53(b), body: b }); };
const bodyOf = (text) => JSON.parse(JSON.parse(text).body);

// A flat stone area on the +y face: columns (cx ± r, cz ± r) are stone from 4 below the planet
// top up to the surface row Y0, open sky above (reachable air). The first center with no
// structure or chest in its columns is used.
function flatArea(seed = 'a2-tnt', r = 4) {
  const s = S.newRun(seed), w = s._w, G = w.G, hi = w.m + w.P - 1, Y0 = hi + 1;
  const at = (x, y, z) => x + G * (y + G * z);
  const mid = w.m + (w.P >> 1);
  let cx = -1, cz = -1;
  search: for (let ox = 0; ox < 10; ox++) for (let oz = 0; oz < 10; oz++) {
    const x0 = mid - 5 + ox, z0 = mid - 5 + oz;
    for (let x = x0 - r - 1; x <= x0 + r + 1; x++) for (let z = z0 - r - 1; z <= z0 + r + 1; z++) for (let y = hi - 5; y < G; y++) {
      const i = at(x, y, z);
      if (w.struct[i] >= 0 || w.chests.some((c) => c.cell === i)) continue search;
    }
    cx = x0; cz = z0; break;
  }
  assert.ok(cx >= 0, 'a free flat area');
  for (let x = cx - r; x <= cx + r; x++) for (let z = cz - r; z <= cz + r; z++) {
    for (let y = hi - 4; y <= Y0; y++) { const i = at(x, y, z); w.type[i] = MAT.stone; w.hp[i] = MATERIALS[MAT.stone].hp * w.scale; w.reach[i] = 0; w.frontier.delete(i); }
    for (let y = Y0 + 1; y < G; y++) { const i = at(x, y, z); w.type[i] = 0; w.hp[i] = 0; w.reach[i] = 1; w.frontier.delete(i); }
    w.frontier.add(at(x, Y0, z));
  }
  s.persist.shards = 1e12;
  const top = at(cx, Y0, cz), stand = at(cx, Y0 + 1, cz);
  return { s, w, at, cx, cz, Y0, top, stand };
}

test('A2: blastSec = 3.0 for 1 TNTeam, 0.1 s less per unit, 1.2 for 19 or more', () => {
  assert.equal(S.blastSec(1), 3.0);
  assert.ok(Math.abs(S.blastSec(2) - 2.9) < 1e-9);
  assert.ok(Math.abs(S.blastSec(19) - 1.2) < 1e-9);
  assert.equal(S.blastSec(40), 1.2);
  assert.equal(S.TNT_TYPE, TNT);
});

test('A2: one TNTeam on a flat area: 30 s deal the damage of a 12 hits/s unit (±5%), in ≥ 9 blasts of ≤ 7 cells; overflow hits neighbors', () => {
  const F = flatArea();
  const { s } = F;
  const r = S.placeCrew(s, TNT, F.stand);
  assert.ok(r.ok);
  s.events.length = 0;
  const blasts = [];
  for (let k = 0; k < 30; k++) {
    S.step(s, 1, ON);
    for (const e of s.events) if (e.kind === 'blast') blasts.push(e);
    s.events.length = 0;
  }
  const rate = CREW.types[TNT].hitsPerSec * GAME.crewHitsPerSec * S.effects(s, r.unit).crewRate;
  assert.equal(rate, 12);
  const want = rate * 30 * S.toolMult(s, TNT, MAT.stone) * S.effects(s, r.unit).crewDamage;
  // The blasts' own damage (a blast can leave a loose block that crumbles: not the unit's damage),
  // plus the hits still saved at 30 s (they go off in the next blast): blasts come every ≤ 3 s, so
  // up to one blast's worth is always waiting. The blasts alone deal all but that.
  const blasted = blasts.reduce((a, b) => a + b.dealt, 0);
  const got = blasted + r.unit.blastHits * S.toolMult(s, TNT, MAT.stone) * S.effects(s, r.unit).crewDamage;
  assert.ok(blasted >= want - rate * 3 * S.toolMult(s, TNT, MAT.stone) - 1e-6, `blasts dealt ${blasted.toFixed(1)}`);
  assert.ok(Math.abs(got / want - 1) <= 0.05, `dealt ${got.toFixed(1)} vs ${want.toFixed(1)} for 12 hits/s`);
  assert.ok(blasts.length >= 9, `${blasts.length} blasts`);
  for (const b of blasts) assert.ok(Number.isInteger(b.cell) && b.n >= 1 && b.n <= 7, `blast of ${b.n} cells`);
  assert.ok(blasts.some((b) => b.n >= 5), 'blasts hit the neighbors too');
});

test('A2: target first: neighbors take only the overflow, in equal shares; a chest cell keeps its hp; no heal', () => {
  const setup = (targetHits) => {
    const F = flatArea();
    const { s, w } = F;
    const side = F.at(F.cx + 1, F.Y0, F.cz);
    w.chests[0].cell = side; w.chests[0].found = false; w.chests[0].opened = false;
    const r = S.placeCrew(s, TNT, F.stand);
    const dmg = S.toolMult(s, TNT, MAT.stone) * S.effects(s, r.unit).crewDamage;
    for (const c of S.blastCells(s, F.top).cells) w.hp[c] = 1e6; // neighbors: stronger than any overflow
    w.hp[F.top] = targetHits * dmg;
    return { F, s, w, side, dmg };
  };
  // Overflow: the target needs 6 of the 36 hits saved in 3 s; 30 go to the 4 neighbors that can take
  // hits (target + 4 sides + below; the chest side is skipped).
  {
    const { F, s, w, side, dmg } = setup(6);
    const { cells, skip } = S.blastCells(s, F.top);
    assert.equal(cells[0], F.top);
    assert.equal(cells.length, 6, 'target + 4 sides + below (above is the unit\'s air cell)');
    assert.deepEqual([...skip], [side]);
    s.events.length = 0;
    for (let k = 0; k < 3; k++) S.step(s, 1, ON);
    const b = s.events.filter((e) => e.kind === 'blast');
    assert.equal(b.length, 1, 'one blast after 3 s');
    assert.equal(b[0].n, 5, 'target + 4 neighbors; the chest cell is not hit');
    assert.equal(w.type[F.top], 0, 'the target broke first');
    assert.equal(w.hp[side], 1e6, 'the chest cell keeps its hp');
    for (const c of cells.slice(1)) if (c !== side) assert.ok(Math.abs((1e6 - w.hp[c]) - 7.5 * dmg) < 1e-6, `overflow share ${(1e6 - w.hp[c]) / dmg} hits (want 7.5)`);
    for (let k = 0; k < 3; k++) S.step(s, 1, ON);
    const other = F.at(F.cx - 1, F.Y0, F.cz);
    assert.ok(w.hp[other] <= 1e6 - 7.5 * dmg + 1e-6, 'blast damage does not heal (crew heal is 5 s)');
  }
  // No overflow: the target takes every hit, the neighbors none.
  {
    const { F, s, w, dmg } = setup(1000);
    const { cells } = S.blastCells(s, F.top);
    s.events.length = 0;
    for (let k = 0; k < 3; k++) S.step(s, 1, ON);
    const b = s.events.filter((e) => e.kind === 'blast');
    assert.equal(b.length, 1);
    assert.equal(b[0].n, 1, 'only the target is hit');
    assert.ok(Math.abs(w.hp[F.top] - (1000 - 36) * dmg) < 1e-6, 'the target took all 36 hits');
    for (const c of cells.slice(1)) assert.equal(w.hp[c], 1e6, 'no overflow: neighbors untouched');
  }
});

test('A2: a blast skips the pair\'s home, a crew unit and a companion cell', () => {
  const F = flatArea();
  const { s, w } = F;
  const sx = F.at(F.cx + 1, F.Y0, F.cz), sz = F.at(F.cx, F.Y0, F.cz + 1), nz = F.at(F.cx, F.Y0, F.cz - 1);
  S.placeCrew(s, TNT, F.stand);
  // A unit standing in sx (crafted: the sim only keeps units in air, this checks the rule).
  s.level.units.push({ id: 999, type: 1, pos: sx, target: -1, travel: 0, budget: 0 });
  s.level.deployed[0] = { variant: 0, cell: sz };
  w.struct[nz] = 0; s.level.pair = { structure: 0, cell: -1, scene: 0 };
  const { skip } = S.blastCells(s, F.top);
  assert.deepEqual([...skip].sort((a, b) => a - b), [sx, sz, nz].sort((a, b) => a - b));
});

test('A2: deterministic; the blast timer and saved hits are saved and continue after load', () => {
  const run = () => {
    const F = flatArea();
    S.placeCrew(F.s, TNT, F.stand);
    for (let k = 0; k < 7; k++) S.step(F.s, 1, ON);
    return F;
  };
  const a = run(), b = run();
  const ua = a.s.level.units[0];
  assert.deepEqual(ua, b.s.level.units[0]);
  assert.ok(ua.blastT > 0 && ua.blastHits > 0, `timer ${ua.blastT}, hits ${ua.blastHits}`);
  const text = S.serialize(a.s);
  const u2 = bodyOf(text).level.units[0];
  assert.equal(u2.blastT, ua.blastT);
  assert.equal(u2.blastHits, ua.blastHits);
  const l = S.deserialize(text).state.level.units[0];
  assert.equal(l.blastT, ua.blastT);
  assert.equal(l.blastHits, ua.blastHits);
});

test('A2: an old save without the blast fields loads and runs; bad values are bounded', () => {
  const F = flatArea();
  S.placeCrew(F.s, TNT, F.stand);
  const body = bodyOf(S.serialize(F.s));
  const u = body.level.units[0];
  delete u.blastT; delete u.blastHits;
  const r = S.deserialize(rewrap(body));
  assert.ok(r.ok, r.reason);
  const lu = r.state.level.units[0];
  assert.equal(lu.blastT, 0);
  assert.equal(lu.blastHits, 0);
  r.state.events.length = 0;
  const d0 = r.state.level.dealt;
  for (let k = 0; k < 10; k++) S.step(r.state, 1, ON);
  assert.ok(r.state.events.some((e) => e.kind === 'blast'), 'it blasts');
  assert.ok(r.state.level.dealt > d0, 'it digs');
  // Edited values: NaN, negative, huge.
  u.blastT = -5; u.blastHits = 1e30;
  const r2 = S.deserialize(rewrap(body));
  assert.ok(r2.ok);
  assert.equal(r2.state.level.units[0].blastT, 0);
  assert.ok(r2.state.level.units[0].blastHits <= 12 * CREW.blast.base * 8);
  // Other crew types get no blast fields.
  assert.ok(!('blastT' in S.placeCrew(r2.state, 1, F.at(F.cx + 2, F.Y0 + 1, F.cz)).unit));
});

test('A2: catch-up (coarse) with TNTeam stays within 3% of 1 s steps over 1 h', () => {
  const F = flatArea('a2-tnt', 6);
  for (const [dx, dz] of [[0, 0], [3, 3], [-3, -3]]) S.placeCrew(F.s, TNT, F.at(F.cx + dx, F.Y0 + 1, F.cz + dz));
  F.s.events.length = 0;
  const text = S.serialize(F.s);
  const a = S.deserialize(text).state, b = S.deserialize(text).state;
  for (let i = 0; i < 3600 && !a.level.endOffered; i++) S.step(a, 1, { online: false });
  S.catchUp(b, 3600, {});
  const rel = (x, y) => Math.abs(x / y - 1);
  assert.ok(a.persist.stats.blocks > 50, `dug ${a.persist.stats.blocks}`);
  assert.ok(rel(b.persist.stats.blocks, a.persist.stats.blocks) <= 0.03, `blocks ${b.persist.stats.blocks} vs ${a.persist.stats.blocks}`);
  assert.ok(rel(b.level.dealt, a.level.dealt) <= 0.03, `dealt ${b.level.dealt} vs ${a.level.dealt}`);
});

test('A2: blast damage on the neighbors is saved: after save and load the hp and dealt are equal', () => {
  // A real world (world 7: blocks that one blast does not clear), TNTeam only, no taps: every
  // partial damage is blast damage.
  const s = S.newRun('a2-save', null, 7), w = s._w;
  s.persist.shards = 1e12;
  const G = w.G, f = [...w.frontier].sort((a, b) => a - b);
  for (const c of f) {
    const air = [1, -1, G, -G, G * G, -G * G].map((k) => c + k).find((j) => w.type[j] === 0 && w.reach[j]);
    if (air !== undefined && S.placeCrew(s, TNT, air).ok) break;
  }
  assert.equal(s.level.units.length, 1);
  const partial = () => { let n = 0; for (let i = 0; i < w.N; i++) if (w.type[i] && w.hp[i] > 0 && w.hp[i] < w.orig.hp[i] - 1e-9 && w.type[i] === w.orig.type[i]) n++; return n; };
  let k = 0;
  while (partial() < 3 && k++ < 120) S.step(s, 1, ON);
  assert.ok(partial() >= 3, `partly blasted blocks: ${partial()}`);
  const check = (l, label) => {
    let diff = 0; // hp is Float32: dealt (a sum of them) may differ in the 7th digit
    for (let i = 0; i < w.N; i++) if (Math.abs(l._w.hp[i] - w.hp[i]) > 1e-6) diff++;
    assert.equal(diff, 0, `${label}: cells whose hp changed`);
    assert.ok(Math.abs(l.level.dealt - s.level.dealt) < 1e-4, `${label}: dealt ${l.level.dealt} vs ${s.level.dealt}`);
  };
  const l = S.deserialize(S.serialize(s)).state;
  check(l, 'load');
  check(S.deserialize(S.serialize(l)).state, 'second round trip'); // the loaded world still saves it
});
