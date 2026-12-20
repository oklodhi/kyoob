// B0 (design-r7 item 1): per-block lifetime counts and the block wallet (balance = lifetime − spent).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { MATERIALS, MAT } from '../src/data.js';
import { coords, NEIGHBORS6 } from '../src/world.js';
import { cyrb53 } from '../src/rng.js';

const rewrap = (body) => { const b = JSON.stringify(body); return JSON.stringify({ v: body.v, hash: cyrb53(b), body: b }); };
const bodyOf = (text) => JSON.parse(JSON.parse(text).body);
const airNextTo = (state, cell) => {
  const w = state._w;
  const [x, y, z] = coords(w, cell);
  for (const [dx, dy, dz] of NEIGHBORS6) {
    const j = (x + dx) + w.G * ((y + dy) + w.G * (z + dz));
    if (w.type[j] === 0 && w.reach[j]) return j;
  }
  return -1;
};
// Every break event of a source must add exactly one to matBlocks for its material.
const breaksBy = (s, src) => s.events.filter((e) => e.kind === 'break' && (!src || e.source === src));
const tally = (evs) => { const o = {}; for (const e of evs) o[e.mat] = (o[e.mat] || 0) + 1; return o; };
const delta = (a, b) => { const o = {}; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if ((b[k] || 0) - (a[k] || 0)) o[k] = (b[k] || 0) - (a[k] || 0); return o; };

test('blocks: player, crew and crumble breaks all count per kind', () => {
  const s = S.newRun('b0-count');
  const w = s._w, st = s.persist.stats;
  // Player: tap one frontier block until it breaks.
  let before = { ...st.matBlocks };
  s.events.length = 0;
  const cell = [...w.frontier][0], name = MATERIALS[w.type[cell]].name;
  for (let k = 0; k < 500 && w.type[cell]; k++) { s.level.lastTap = -1e9; S.tap(s, cell); }
  assert.equal(w.type[cell], 0, 'the tapped block broke');
  assert.ok(breaksBy(s, 'player').length >= 1);
  assert.deepEqual(delta(before, st.matBlocks), tally(breaksBy(s)));
  assert.ok(S.blockLifetime(s, name) >= 1 && S.blockBalance(s, name) === S.blockLifetime(s, name));
  // Crew: online steps with a few units.
  before = { ...st.matBlocks };
  s.events.length = 0;
  s.persist.shards = 1e9;
  for (let i = 0; i < 4; i++) S.placeCrew(s, 0, airNextTo(s, [...w.frontier][i * 40]));
  for (let i = 0; i < 120; i++) S.step(s, 0.25, { online: true });
  assert.ok(breaksBy(s, 'crew').length > 0, 'the crew broke blocks');
  assert.deepEqual(delta(before, st.matBlocks), tally(breaksBy(s)));
  // Crumble: dig widely until loose pieces fall.
  before = { ...st.matBlocks };
  s.events.length = 0;
  for (let k = 0; k < 4000 && w.frontier.size; k++) S.devBreak(s, [...w.frontier][(k * 7919) % w.frontier.size]);
  assert.ok(breaksBy(s, 'crumble').length > 0, 'pieces crumbled');
  assert.deepEqual(delta(before, st.matBlocks), tally(breaksBy(s)));
  // The sum over kinds is the lifetime block count.
  assert.equal(Object.values(st.matBlocks).reduce((a, b) => a + b, 0), st.blocks);
});

test('blocks: balance = lifetime − spent; groups sum their kinds', () => {
  const s = S.newRun('b0-bal');
  s.persist.stats.matBlocks = { stone: 120, 'iron ore': 30, dirt: 50, log: 9, water: 7 };
  s.persist.blockSpent = { stone: 20, dirt: 60 };
  assert.equal(S.blockBalance(s, 'stone'), 100);
  assert.equal(S.blockBalance(s, MAT.stone), 100);
  assert.equal(S.blockBalance(s, 'iron ore'), 30);
  assert.equal(S.blockBalance(s, 'dirt'), 0, 'never below zero');
  assert.equal(S.blockLifetime(s, 'dirt'), 50, 'lifetime unchanged by spending');
  assert.equal(S.groupBalance(s, 'pick'), 130);
  assert.equal(S.groupBalance(s, 1), 130);
  assert.equal(S.groupBalance(s, 'shovel'), 0, 'liquids do not count toward a group');
  assert.equal(S.groupBalance(s, 'axe'), 9);
});

test('blocks: an old save without blockSpent loads with balance = lifetime', () => {
  const s = S.newRun('b0-old');
  for (let k = 0; k < 200 && s._w.frontier.size; k++) S.devBreak(s, [...s._w.frontier][0]);
  const b = bodyOf(S.serialize(s));
  delete b.persist.blockSpent;
  const r = S.deserialize(rewrap(b));
  assert.ok(r.ok, r.reason);
  assert.deepEqual(r.state.persist.blockSpent, {});
  for (const [name, n] of Object.entries(s.persist.stats.matBlocks)) assert.equal(S.blockBalance(r.state, name), n, name);
});

test('blocks: validate() keeps blockSpent and drops bad counts', () => {
  const s = S.newRun('b0-val');
  s.persist.stats.matBlocks = { stone: 40, dirt: 10 };
  s.persist.blockSpent = { stone: 15 };
  const r = S.deserialize(S.serialize(s));
  assert.ok(r.ok);
  assert.deepEqual(r.state.persist.blockSpent, { stone: 15 });
  assert.equal(S.blockBalance(r.state, 'stone'), 25);
  const b = bodyOf(S.serialize(s));
  b.persist.blockSpent = { stone: 'x', dirt: -3, sand: 2 };
  b.persist.stats.matBlocks.log = 'lots';
  const r2 = S.deserialize(rewrap(b));
  assert.ok(r2.ok);
  assert.deepEqual(r2.state.persist.blockSpent, { sand: 2 });
  assert.equal(r2.state.persist.stats.matBlocks.log, undefined);
  const b3 = bodyOf(S.serialize(s));
  b3.persist.blockSpent = 7;
  assert.deepEqual(S.deserialize(rewrap(b3)).state.persist.blockSpent, {});
});
