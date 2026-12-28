// Platform tests: offline catch-up, save slots, backups, quota, validate round trips.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { GAME } from '../src/content.js';
import { coords, NEIGHBORS6 } from '../src/world.js';
import { cyrb53 } from '../src/rng.js';
import { createSaves, createTabLock, peekVersion, MAX_BACKUPS } from '../src/saves.js';

const airNextTo = (state, cell) => {
  const w = state._w;
  const [x, y, z] = coords(w, cell);
  for (const [dx, dy, dz] of NEIGHBORS6) {
    const j = (x + dx) + w.G * ((y + dy) + w.G * (z + dz));
    if (w.type[j] === 0 && w.reach[j]) return j;
  }
  return -1;
};
const load = (text) => S.deserialize(text).state;
const rewrap = (body) => { const b = JSON.stringify(body); return JSON.stringify({ v: body.v, hash: cyrb53(b), body: b }); };
const bodyOf = (text) => JSON.parse(JSON.parse(text).body);

// One base world, reused (world generation is the slow part).
const BASE = S.serialize(S.newRun('c6-base'));
function withCrew(crew, base = BASE) {
  const s = load(base);
  s.persist.shards = 1e12;
  const f = [...s._w.frontier];
  crew.forEach(([type, n], k) => { for (let i = 0; i < n; i++) S.placeCrew(s, type, airNextTo(s, f[(k * 97 + i * 53) % f.length])); });
  s.events.length = 0;
  return S.serialize(s);
}

// ---------- D1: offline catch-up ----------

test('catch-up: coarse path stays within 3% of 1 s steps (1 h, 1 day, 7 days)', () => {
  // Goalems and drills: no villagers, so the Kuchu Puchu event cannot take crew away in one path only.
  const text = withCrew([[1, 3], [2, 2]]);
  for (const sec of [3600, 86400, 7 * 86400]) {
    const a = load(text), b = load(text);
    const s0 = a.persist.shards;
    for (let i = 0; i < sec && !a.level.endOffered; i++) S.step(a, 1, { online: false });
    S.catchUp(b, sec, {});
    const rel = (x, y) => Math.abs(x / y - 1);
    assert.ok(rel(b.level.dealt, a.level.dealt) < 0.03, `${sec} s: dealt ${b.level.dealt} vs ${a.level.dealt}`);
    assert.ok(rel(b.persist.shards - s0, a.persist.shards - s0) < 0.03, `${sec} s: shards`);
    assert.ok(rel(b.persist.stats.blocks, a.persist.stats.blocks) < 0.05, `${sec} s: blocks ${b.persist.stats.blocks} vs ${a.persist.stats.blocks}`);
    assert.equal(b.level.endOffered, a.level.endOffered, `${sec} s: world end`);
  }
  // A2: TNTeam blasts (alone and in a mix): 1 h of catch-up gives the same blocks and damage ±3% as
  // 1 s steps, for each crew. 4 TNTeam alone: the two paths draw the crew's random tie-breaks in a
  // different order (rare events share the generator), and one unit's 1 to 7 blocks a blast make
  // its own count swing ±5%; over 4 units it stays within ±2.5% on 6 seeds.
  // R9-L: crews dig liquids too, and which pond a blast opens moves the count by a few percent on
  // one world (c6-base TNT alone: −3.1%; 0.6.71 on 6 worlds: −2.3% to +1.1%). The block count is
  // judged over 3 worlds: each within ±5%, their mean within ±2.5% (a real catch-up bias shows in
  // the mean). Damage stays within ±3% on every world.
  const BASES = [BASE, S.serialize(S.newRun('c6-a')), S.serialize(S.newRun('c6-b'))];
  for (const crew of [[[3, 4]], [[1, 3], [2, 2], [3, 1]]]) {
    const rels = [];
    for (const base of BASES) {
      const t = withCrew(crew, base), a = load(t), b = load(t);
      let blasts = 0;
      for (let i = 0; i < 3600 && !a.level.endOffered; i++) { S.step(a, 1, { online: false }); blasts += a.events.filter((e) => e.kind === 'blast').length; a.events.length = 0; }
      S.catchUp(b, 3600, {});
      assert.ok(blasts > 1000, `${blasts} blasts`);
      const rb = b.persist.stats.blocks / a.persist.stats.blocks - 1;
      rels.push(rb);
      assert.ok(Math.abs(rb) <= 0.05, `TNT ${JSON.stringify(crew)}: blocks ${b.persist.stats.blocks} vs ${a.persist.stats.blocks}`);
      assert.ok(Math.abs(b.level.dealt / a.level.dealt - 1) <= 0.03, `TNT ${JSON.stringify(crew)}: dealt ${b.level.dealt} vs ${a.level.dealt}`);
    }
    const mean = rels.reduce((x, y) => x + y, 0) / rels.length;
    assert.ok(Math.abs(mean) <= 0.025, `TNT ${JSON.stringify(crew)}: mean block gap ${(mean * 100).toFixed(1)}% (${rels.map((r) => (r * 100).toFixed(1)).join(', ')})`);
  }
});

// Fixed CPU work in the style of the sim (flood fills over a voxel grid: typed arrays, small
// objects, Math). It measures the speed of this machine at this moment, so the catch-up cost is
// judged as a ratio and not against a wall-clock limit that only holds on one machine.
const CG = 40, CN = CG * CG * CG, cGrid = new Uint8Array(CN), cSeen = new Int32Array(CN), cQ = new Int32Array(CN);
{ let r = 12345; for (let i = 0; i < CN; i++) { r = (r * 1103515245 + 12345) >>> 0; cGrid[i] = (r >>> 16) % 7 === 0 ? 1 : 0; } }
let cPass = 0;
function calFill(start) {
  cPass++; let h = 0, t = 0, sum = 0; cQ[t++] = start; cSeen[start] = cPass;
  while (h < t) {
    const i = cQ[h++], x = i % CG, y = ((i / CG) | 0) % CG, z = (i / (CG * CG)) | 0;
    const p = { x, y, z }; sum += Math.hypot(p.x - 20, p.y - 20, p.z - 20);
    for (const [dx, dy, dz] of NEIGHBORS6) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (nx < 0 || ny < 0 || nz < 0 || nx >= CG || ny >= CG || nz >= CG) continue;
      const j = nx + CG * (ny + CG * nz);
      if (cSeen[j] === cPass || cGrid[j]) continue;
      cSeen[j] = cPass; cQ[t++] = j;
    }
  }
  return sum;
}
const calibrate = () => { let s = 0; for (let k = 0; k < 8; k++) s += calFill(20 * (1 + CG + CG * CG)); return s; };

test('catch-up: 30 days is fast and bounded, with and without crew', () => {
  // Two bounds, neither on raw wall time (that differs 2x between machines and with load):
  // 1. Steps (deterministic): the coarse path keeps 30 days to a few hundred steps
  //    (now 1, 255 and 317 without lightning; 1 s steps would be 2.6 million).
  // 2. Cost: catch-up time / calibration time, each the best of 3 runs taken in turn, so both
  //    see the same load. Now about 8.5-12 (2-core machine, Node 22); a 2x slower step is 17+.
  const cases = [[[], 2], [[[0, 1]], 400], [[[1, 2], [3, 1]], 450]].map(([crew, maxSteps]) => ({ crew, maxSteps, text: withCrew(crew), best: Infinity }));
  const time = (f) => { const t0 = performance.now(); f(); return performance.now() - t0; };
  const run = (c) => {
    const s = load(c.text), track = {};
    const ms = time(() => S.catchUp(s, 30 * 86400, {}, { track }));
    // W3: with crew a step also ends at each lightning strike (time order), and a strike that drops
    // sand runs a few 1 s fall steps: at most 2 more steps per strike.
    const lim = c.maxSteps + (c.crew.length ? 2 * (s.persist.stats.lightning || 0) : 0);
    assert.ok(track.finished && track.steps <= lim, `crew ${JSON.stringify(c.crew)}: ${track.steps} steps, limit ${lim} (${s.persist.stats.lightning || 0} strikes)`);
    assert.ok(S.progress(s) < GAME.gate + 0.01, 'no idle progress past the world end');
    return ms;
  };
  // Warm up: the JIT needs 2-3 runs before the catch-up time settles (the first is up to 1.5x slower).
  for (let i = 0; i < 5; i++) calibrate();
  for (const c of cases) run(c);
  let cal = Infinity;
  for (let r = 0; r < 3; r++) for (const c of cases) { cal = Math.min(cal, time(calibrate)); c.best = Math.min(c.best, run(c)); }
  if (process.env.CAL_LOG) console.log('CAL', cal.toFixed(0), cases.map((c) => (c.best / cal).toFixed(2)).join(' '));
  for (const c of cases) assert.ok(c.best / cal < 14, `crew ${JSON.stringify(c.crew)}: ${c.best.toFixed(0)} ms = ${(c.best / cal).toFixed(2)}x calibration (${cal.toFixed(0)} ms), limit 14x`);
});

test('catch-up: split into slices gives the same result (deterministic)', () => {
  const text = withCrew([[0, 4], [2, 1]]);
  const a = load(text), b = load(text);
  const total = 2 * 86400;
  const ta = {};
  S.catchUp(a, total, { now: 5 }, { track: ta });
  const tb = {};
  let done = 0, calls = 0;
  while (!tb.finished && calls++ < 10000) done += S.catchUp(b, total - done, { now: 5 }, { maxSteps: 3, track: tb });
  assert.ok(calls > 10, 'really split');
  assert.equal(b.level.dealt, a.level.dealt);
  assert.equal(b.persist.shards, a.persist.shards);
  assert.deepEqual(b.level.rng, a.level.rng);
});

test('catch-up: one away event with the progress made', () => {
  const s = load(withCrew([[1, 2]]));
  const before = { blocks: s.persist.stats.blocks, shards: s.persist.shards };
  const track = {};
  S.catchUp(s, 3 * 3600, {}, { track });
  const ev = s.events.filter((e) => e.kind === 'away');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].seconds, 3 * 3600);
  assert.equal(ev[0].blocks, s.persist.stats.blocks - before.blocks);
  assert.ok(ev[0].blocks > 0 && ev[0].shards > 0);
  assert.equal(typeof ev[0].gems, 'number');
  assert.equal(track.finished, true);
  const t = load(BASE); t.events.length = 0;
  S.catchUp(t, 30, {});
  assert.equal(t.events.filter((e) => e.kind === 'away').length, 0, 'no summary for a short absence');
});

// ---------- D5 / D8: validate ----------

test('save: every persist field round-trips, also unknown ones', () => {
  const s = load(BASE);
  const P = s.persist;
  P.knocked = { hut: true, tower: true };
  P.seen = { comp: 3, blocks: 5 };
  P.seenItems = { comp: { '4': 1 }, looks: { '4:2': 1 }, blocks: { dirt: 1 } };
  P.hintShown = { rotate: true, zoom: 1 };
  P.hints = { dig: true, rotate: 2 };       // a field a later build may add
  P.stats.knocks = 7; P.stats.cloudsPoofed = 3; P.stats.newThing = 9;
  P.discovered = { 3: 5 }; P.special.pair = true;
  s.level.knockedHere = { 2: true };
  s.level.futureFlag = { a: 1 };
  const r = load(S.serialize(s));
  for (const k of Object.keys(P)) assert.deepEqual(r.persist[k], JSON.parse(JSON.stringify(P[k])), `persist.${k}`);
  assert.deepEqual(r.level.knockedHere, { 2: true });
  assert.deepEqual(r.level.futureFlag, { a: 1 });
  // And the knock gift cannot be farmed by reloading.
  assert.equal(r.level.knockedHere[2], true);
});

test('save: malformed but hash-valid saves load safely or are rejected', () => {
  const body = bodyOf(S.serialize(load(BASE)));
  const cases = {
    guardTrue: (b) => { b.level.guard = true; },
    structDamagedNum: (b) => { b.level.structDamaged = 5; },
    chestsOpenedStr: (b) => { b.level.chestsOpened = 'x'; },
    matBlocksNum: (b) => { b.persist.stats.matBlocks = 3; },
    endOfferedNoOffer: (b) => { b.level.endOffered = true; b.level.offer = null; },
    potionsBad: (b) => { b.level.potions = [{ kind: 'nope', left: 5 }, null]; },
    shardsNaN: (b) => { b.persist.shards = 'lots'; },
    crewByTypeShort: (b) => { b.persist.stats.crewByType = [1]; },
  };
  for (const [name, f] of Object.entries(cases)) {
    const b = JSON.parse(JSON.stringify(body));
    f(b);
    const r = S.deserialize(rewrap(b));
    assert.ok(r.ok, `${name}: ${r.reason}`);
    const s = r.state;
    s.persist.shards = 1e9;
    S.placeCrew(s, 0, airNextTo(s, [...s._w.frontier][0]));
    for (let i = 0; i < 20; i++) S.step(s, 0.25, { online: true });
    S.devDigTo(s, GAME.gate);
    if (s.level.endOffered) S.chooseReward(s, 0);
  }
  // A half-length snapshot is rejected, not loaded as a smaller planet.
  const half = JSON.parse(JSON.stringify(body));
  const o = Buffer.from(half.level.snap.orig, 'base64');
  half.level.snap.orig = o.subarray(0, Math.floor(o.length / 6) * 3).toString('base64');
  assert.equal(S.deserialize(rewrap(half)).ok, false);
});

test('save: a seed-only save (no snapshot) keeps its counters and restarts the world cleanly', () => {
  const s = load(BASE);
  S.devDigTo(s, 0.1);
  s.persist.gems = 77; s.persist.shards = 1234;
  const b = bodyOf(S.serialize(s));
  delete b.level.snap; delete b.level.chestsFound; delete b.persist.seen; delete b.level.knockedHere;
  const r = S.deserialize(rewrap(b));
  assert.ok(r.ok);
  assert.equal(r.state.restoredFrom, 'restart');
  assert.equal(r.state.world, s.world);
  assert.equal(r.state.persist.gems, 77);
  assert.equal(r.state.persist.shards, 1234);
  assert.equal(r.state.persist.stats.blocks, s.persist.stats.blocks);
  assert.equal(r.state.level.dealt, 0, 'fresh world');
  // It plays and saves normally afterwards.
  S.devDigTo(r.state, 0.02);
  assert.equal(load(S.serialize(r.state)).restoredFrom, 'snapshot');
});

// ---------- D6: save cost ----------

test('save: the planet snapshot is built once per world', () => {
  const s = load(BASE);
  S.serialize(s);
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) S.serialize(s);
  const ms = (performance.now() - t0) / 20;
  assert.ok(ms < 15, `serialize ${ms.toFixed(1)} ms`);
  S.devDigTo(s, 0.05);
  const r = load(S.serialize(s));
  assert.ok(Math.abs(S.progress(r) - S.progress(s)) < 1e-9, 'cached snapshot still loads the dug planet');
});

// ---------- D2 / D4: slots, backups, quota ----------

function fakeStorage(limit = Infinity) {
  const m = new Map();
  const size = () => [...m].reduce((a, [k, v]) => a + k.length + v.length, 0);
  return {
    m,
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem(k, v) {
      const old = m.get(k);
      if (size() - (old ? k.length + old.length : 0) + k.length + v.length > limit) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; }
      m.set(k, String(v));
    },
    removeItem: (k) => m.delete(k),
  };
}
let clock = 1000;
const mkSaves = (ls, events = []) => createSaves({ ls, prefix: 'k.', serialize: S.serialize, deserialize: S.deserialize, version: S.SAVE_VERSION, now: () => ++clock, onEvent: (e) => events.push(e) });
const newerText = () => { const b = bodyOf(BASE); b.v = S.SAVE_VERSION + 1; b.marker = 'newer'; return rewrap(b); };

test('slots: a newer save in either slot is never written over', () => {
  for (const newerSlot of ['A', 'B']) {
    const ls = fakeStorage();
    const older = newerSlot === 'A' ? 'B' : 'A';
    const nt = newerText();
    ls.setItem(`k.save.${newerSlot}`, nt); ls.setItem(`k.save.${newerSlot}.t`, '200');
    ls.setItem(`k.save.${older}`, BASE); ls.setItem(`k.save.${older}.t`, '100');
    ls.setItem('k.slot', newerSlot);
    const sv = mkSaves(ls);
    const st = sv.load();
    assert.ok(st, 'the older save still loads for play');
    assert.equal(sv.note, 'newer');
    assert.equal(sv.blocked, 'newer');
    for (let i = 0; i < 3; i++) assert.equal(sv.save(st), false);
    assert.equal(ls.getItem(`k.save.${newerSlot}`), nt, 'newer save intact');
    assert.equal(peekVersion(ls.getItem(`k.save.${newerSlot}`)), S.SAVE_VERSION + 1);
  }
});

test('slots: a newer save written by another tab during play stops saving, once', () => {
  const ls = fakeStorage(), ev = [];
  const sv = mkSaves(ls, ev);
  const st = load(BASE);
  assert.equal(sv.save(st), true);
  assert.equal(sv.save(st), true);
  const nt = newerText();
  ls.setItem('k.save.A', nt);
  assert.equal(sv.save(st), false);
  assert.equal(sv.save(st), false);
  assert.equal(ls.getItem('k.save.A'), nt);
  assert.equal(ev.filter((e) => e.kind === 'saveBlocked').length, 1);
});

test('slots: rotation keeps the loaded save as a fallback; newest loads', () => {
  const ls = fakeStorage();
  const sv = mkSaves(ls);
  const s = load(BASE);
  s.persist.gems = 1; sv.save(s);
  s.persist.gems = 2; sv.save(s);
  s.persist.gems = 3; sv.save(s);
  const sv2 = mkSaves(ls);
  const r = sv2.load();
  assert.equal(r.persist.gems, 3);
  const loadedFrom = ls.getItem('k.slot');
  r.persist.gems = 4; sv2.save(r);
  assert.equal(ls.getItem('k.slot') !== loadedFrom, true, 'wrote the other slot');
});

test('backups: at most 2, no duplicates, across many failed boots', () => {
  const ls = fakeStorage();
  ls.setItem('k.save.A', newerText()); ls.setItem('k.save.A.t', '5');
  ls.setItem('k.save.B', '{"v":1,"hash":1,"body":"x"}'); ls.setItem('k.save.B.t', '4');
  for (let i = 0; i < 10; i++) { const sv = mkSaves(ls); sv.load(); }
  const b = [...ls.m.keys()].filter((k) => k.startsWith('k.backup.'));
  assert.ok(b.length <= MAX_BACKUPS, `${b.length} backups`);
  assert.ok(b.length >= 1);
  // Broken saves (not newer) are backed up too, still at most 2.
  const ls2 = fakeStorage();
  for (let i = 0; i < 6; i++) { ls2.setItem('k.save.A', `{"v":1,"hash":${i},"body":"x"}`); mkSaves(ls2).load(); }
  assert.equal([...ls2.m.keys()].filter((k) => k.startsWith('k.backup.')).length, MAX_BACKUPS);
});

test('quota: backups are dropped to make room; a real failure is reported once', () => {
  const st = load(BASE);
  const one = S.serialize(st).length;
  // Room for two slots, not for two slots and a backup.
  const ls = fakeStorage(one * 2 + 200);
  ls.setItem('k.backup.1.A', 'x'.repeat(Math.floor(one * 0.9)));
  const ev = [];
  const sv = mkSaves(ls, ev);
  assert.equal(sv.save(st), true);
  assert.equal(sv.save(st), true, 'the backup made room');
  assert.equal(ls.getItem('k.backup.1.A'), null);
  // Now the device is full for real.
  const tiny = fakeStorage(1000), ev2 = [];
  const sv2 = mkSaves(tiny, ev2);
  for (let i = 0; i < 4; i++) assert.equal(sv2.save(st), false);
  assert.equal(ev2.filter((e) => e.kind === 'saveFailed').length, 1);
  assert.equal(ev.length, 0);
});

// ---------- Two tabs ----------

test('tabs: the new tab takes over; the old one saves first, then stops', async () => {
  const bus = new Set();
  const chan = () => { const c = { onmessage: null, postMessage: (d) => { for (const o of bus) if (o !== c) setTimeout(() => o.onmessage && o.onmessage({ data: d }), 0); }, close: () => bus.delete(c) }; bus.add(c); return c; };
  const log = [];
  const a = createTabLock({ channel: chan(), id: 'a', onYield: () => log.push('a saves and yields'), onTakeover: () => log.push('a reloads') });
  a.claim();
  await new Promise((r) => setTimeout(r, 450));
  const b = createTabLock({ channel: chan(), id: 'b', onYield: () => log.push('b saves and yields'), onTakeover: () => log.push('b reloads') });
  b.claim();
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(log, ['a saves and yields', 'b reloads']);
  assert.equal(a.owner, false); assert.equal(b.owner, true);
  // The player returns to tab a: it claims back and reloads b's save.
  a.claim();
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(log.slice(2), ['b saves and yields', 'a reloads']);
  assert.equal(a.owner, true); assert.equal(b.owner, false);
  a.close(); b.close();
});

test('save: old save without cavesOpened loads; cavesOpened = the caves already reached', () => {
  const body = bodyOf(BASE);
  delete body.level.cavesOpened;
  const s = load(rewrap(body));
  assert.ok(s && s.restoredFrom === 'snapshot');
  const want = {};
  for (let i = 0; i < s._w.N; i++) if (s._w.reach[i] && s._w.caveId[i] >= 0) want[s._w.caveId[i]] = true;
  assert.deepEqual(s.level.cavesOpened, want);
  assert.deepEqual(load(S.serialize(s)).level.cavesOpened, want, 'kept on the next save');
});

test('save: old save without level.blockStart loads; blockStart = the wallet balance now (E2)', () => {
  const body = bodyOf(BASE);
  delete body.level.blockStart;
  body.persist.stats.matBlocks = { stone: 900, dirt: 40, log: 3 };
  body.persist.blockSpent = { stone: 100 };
  const s = load(rewrap(body));
  assert.ok(s && s.restoredFrom === 'snapshot');
  assert.deepEqual(s.level.blockStart, { shovel: 40, pick: 800, axe: 3 });
  assert.deepEqual(load(S.serialize(s)).level.blockStart, { shovel: 40, pick: 800, axe: 3 }, 'kept on the next save');
});

test('save: old save without level.moved / flowQ / flowSide loads; flow state = empty (L2)', () => {
  const body = bodyOf(BASE);
  delete body.level.moved; delete body.level.flowQ; delete body.level.flowSide;
  const s = load(rewrap(body));
  assert.ok(s && s.restoredFrom === 'snapshot');
  assert.deepEqual(s.level.flowQ, []);
  assert.deepEqual(s.level.flowSide, {});
  const again = load(S.serialize(s));
  assert.deepEqual(again.level.flowQ, [], 'kept on the next save');
  assert.deepEqual(Array.from(again._w.type), Array.from(s._w.type), 'same cells');
});

test('save: old save without level.fallQ / fallWait / fallAcc loads; fall state = empty (L3)', () => {
  const body = bodyOf(BASE);
  delete body.level.fallQ; delete body.level.fallWait; delete body.level.fallAcc;
  const s = load(rewrap(body));
  assert.ok(s && s.restoredFrom === 'snapshot');
  assert.deepEqual(s.level.fallQ, []);
  assert.deepEqual(s.level.fallWait, []);
  assert.equal(s.level.fallAcc, 0);
  const again = load(S.serialize(s));
  assert.deepEqual(again.level.fallQ, [], 'kept on the next save');
  assert.deepEqual(Array.from(again._w.type), Array.from(s._w.type), 'same cells');
});
