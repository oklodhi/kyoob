
// W3 lightning (design-r7 item 18, row 30): during a rain storm each face period has a 25% chance
// of one strike; it breaks one frontier cell of that face, never one that holds or touches crew, a
// companion, a chest, a door or the pair's home. Deterministic, from its own stream, the same on
// both step paths, and never repeated after a reload.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { GAME, LIGHTNING } from '../src/content.js';
import { cyrb53 } from '../src/rng.js';
import * as Wd from '../src/world.js';
import { MATERIALS } from '../src/data.js';

const { coords, NEIGHBORS6, FACES } = Wd;
const load = (text) => { const r = S.deserialize(text); assert.ok(r.ok, r.reason); return r.state; };
const W = GAME.weatherSec;
const airNextTo = (s, cell) => {
  const w = s._w, [x, y, z] = coords(w, cell);
  for (const [dx, dy, dz] of NEIGHBORS6) {
    const j = (x + dx) + w.G * ((y + dy) + w.G * (z + dz));
    if (w.type[j] === 0 && w.reach[j]) return j;
  }
  return -1;
};
// A first world of the given family (seeds tried in order).
const runCache = new Map();
function runOf(family, tag) {
  const key = `${family}:${tag}`;
  if (runCache.has(key)) return load(runCache.get(key));
  for (let k = 0; k < 40; k++) {
    const s = S.newRun(`${tag}-${k}`);
    for (let n = 0; n < 12 && s._w.family !== family; n++) { S.devDigTo(s, 0.9); S.nextWorld(s); }
    if (s._w.family !== family) continue;
    s.events.length = 0;
    runCache.set(key, S.serialize(s));
    return load(runCache.get(key));
  }
  throw new Error(`no seed with family ${family}`);
}
function withCrew(s, crew) {
  s.persist.shards = 1e12;
  const f = [...s._w.frontier].sort((a, b) => a - b);
  crew.forEach(([type, n], k) => { for (let i = 0; i < n; i++) S.placeCrew(s, type, airNextTo(s, f[(k * 97 + i * 53) % f.length])); });
  s.events.length = 0;
  return s;
}
const strikes = (s) => s.events.filter((e) => e.kind === 'lightning');

test('lightning: about 25% of storm periods strike (±5%), inside the period; no storms, no strikes', () => {
  for (const fam of LIGHTNING.families) {
    const s = runOf(fam, 'lt-rate');
    let rain = 0, hit = 0;
    for (let f = 0; f < 6; f++) for (let p = 0; p < 3000; p++) {
      const st = S.strikeOf(s, f, p);
      if (S.weatherKind(s, f, p) !== 'rain') { assert.equal(st, null, 'a strike only in rain'); continue; }
      rain++;
      if (!st) continue;
      hit++;
      assert.equal(S.weatherPeriod(f, st.t), p, 'the strike falls inside its period');
      assert.ok(Number.isInteger(st.t) && st.t > p * W - f * W / 6, 'a whole second, after the period starts');
      assert.ok(Math.abs(st.a) <= 1 && Math.abs(st.b) <= 1);
    }
    assert.ok(rain > 1500, `family ${fam}: ${rain} rain periods`);
    assert.ok(Math.abs(hit / rain - 0.25) <= 0.05, `family ${fam}: ${hit} strikes in ${rain} storm periods (${(hit / rain * 100).toFixed(1)}%)`);
    // Pure: the same answer on another state of the same seed and world (a reload).
    const s2 = load(S.serialize(s));
    for (let p = 0; p < 200; p++) assert.deepEqual(S.strikeOf(s2, p % 6, p), S.strikeOf(s, p % 6, p));
  }
  // Rain on the desert family (2) is not a storm; snow, embers and motes worlds have none.
  for (const fam of [2, 3, 5, 7]) {
    const s = runOf(fam, 'lt-none');
    for (let f = 0; f < 6; f++) for (let p = 0; p < 500; p++) assert.equal(S.strikeOf(s, f, p), null, `family ${fam}`);
  }
});

test('lightning: a storm world strikes over 10 h of play; each strike breaks a frontier cell of its face, pays shards, counts as dug, never as found', () => {
  const s = withCrew(runOf(0, 'lt-play'), [[0, 2]]);
  const P = s.persist;
  let n = 0, expected = 0, shardsFromStrikes = 0;
  const due = new Set();
  for (let f = 0; f < 6; f++) for (let p = S.weatherPeriod(f, 0); p <= S.weatherPeriod(f, 36000); p++) { const st = S.strikeOf(s, f, p); if (st && st.t > 0 && st.t <= 36000) { expected++; due.add(st.t); } }
  const found0 = JSON.stringify(P.blocksFound);
  for (let k = 0; k < 36000; k++) {
    const w = s._w, snap = due.has(k + 1), before = snap ? new Set(w.frontier) : null, type = snap ? w.type.slice() : null;
    const blocks0 = P.stats.blocks, dealt0 = s.level.dealt, shards0 = P.shards;
    const mb0 = { ...P.stats.matBlocks };
    S.step(s, 1, { online: true });
    for (const e of strikes(s)) {
      n++;
      assert.ok(snap && e.t === k + 1, 'at its scheduled second');
      assert.ok(before.has(e.cell), 'a frontier cell');
      assert.equal(w.type[e.cell], 0, 'the cell broke');
      const c = coords(w, e.cell), h = w.G / 2, off = c.map((v) => v - h + 0.5), ax = [0, 1, 2].reduce((a, b) => (Math.abs(off[b]) > Math.abs(off[a]) ? b : a), 0);
      assert.equal(ax * 2 + (off[ax] > 0 ? 1 : 0), e.face, 'on the struck face');
      assert.equal(S.weatherAt(s, e.face, e.t), 'rain', 'during rain on that face');
      assert.ok(e.shards > 0 && P.shards > shards0, 'shards to the player');
      shardsFromStrikes += e.shards;
      const brk = s.events.find((x) => x.kind === 'break' && x.cell === e.cell);
      assert.equal(brk.source, 'weather');
      assert.ok(P.stats.blocks > blocks0 && s.level.dealt > dealt0, 'counts in Dug and progress');
      assert.ok(P.stats.matBlocks[e.mat] > (mb0[e.mat] || 0), 'counts in the block wallet');
      assert.equal(MATERIALS[type[e.cell]].name, e.mat, 'the event names the struck block');
    }
    assert.ok(!s.events.some((e) => e.kind === 'blockFound'), 'never found by the player (no toast)');
    s.events.length = 0;
  }
  assert.equal(JSON.stringify(P.blocksFound), found0, 'blocksFound unchanged');
  assert.equal(P.stats.lightning, n);
  assert.ok(n >= 5, `${n} strikes in 10 h`);
  assert.ok(n <= expected, `${n} strikes, ${expected} scheduled (a strike with no allowed cell is skipped)`);
  assert.ok(n >= expected * 0.9, `${n} of ${expected} scheduled strikes found a cell`);
  assert.ok(shardsFromStrikes > 0);
});

test('lightning: QA probe: many crew, companions, chests, doors and the pair; 1000 strikes aimed at them, 0 protected hits', () => {
  const s = runOf(0, 'lt-probe');
  const w = s._w, L = s.level, P = s.persist, G = w.G;
  withCrew(s, [[0, 30], [1, 20], [2, 15], [3, 10]]);
  // Companions and the pair.
  P.gems = 1e9;
  const air = [...w.frontier].sort((a, b) => a - b).map((c) => airNextTo(s, c)).filter((c) => c >= 0);
  for (let sp = 0; sp < 6; sp++) { P.unlocked[sp] = true; P.discovered[sp] = 1; assert.ok(S.deployCompanion(s, sp, air[(sp * 211 + 37) % air.length]).ok); }
  const home = w.structures.find((st) => st.hollow && st.room.length);
  assert.ok(home, 'a home for the pair');
  L.pair = { structure: home.id, cell: home.room[0], scene: 0, deployed: true };
  assert.ok(w.chests.length > 0 && w.structures.some((st) => st.door >= 0), 'chests and doors on the planet');
  s.events.length = 0;
  // Protected cells, computed here from the rules' words (not the sim's helper).
  const guarded = () => {
    const set = new Set();
    const mark = (c) => {
      const [x, y, z] = coords(w, c);
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, nz = z + dz;
        if (nx >= 0 && ny >= 0 && nz >= 0 && nx < G && ny < G && nz < G) set.add(nx + G * (ny + G * nz));
      }
    };
    for (const u of L.units) mark(u.pos);
    for (const v of Object.values(L.deployed)) mark(v.cell);
    for (const c of w.chests) if (!c.opened) mark(c.cell);
    for (const st of w.structures) if (st.door >= 0) mark(st.door);
    mark(L.pair.cell);
    for (let i = 0; i < w.N; i++) if (w.struct[i] === home.id) mark(i);
    return set;
  };
  // Aim each strike at a protected thing: a unit, a companion, a chest, a door or the home.
  const targets = () => [...L.units.map((u) => u.pos), ...Object.values(L.deployed).map((v) => v.cell), ...w.chests.filter((c) => !c.opened).map((c) => c.cell),
    ...w.structures.filter((st) => st.door >= 0).map((st) => st.door), L.pair.cell];
  const aim = (c) => {
    const [x, y, z] = coords(w, c), h = G / 2, off = [x - h + 0.5, y - h + 0.5, z - h + 0.5];
    const ax = [0, 1, 2].reduce((a, b) => (Math.abs(off[b]) > Math.abs(off[a]) ? b : a), 0), f = ax * 2 + (off[ax] > 0 ? 1 : 0), F = FACES[f];
    return [f, off[F.u] / h, off[F.v] / h];
  };
  let hits = 0, bad = 0, none = 0;
  for (let k = 0; k < 1000; k++) {
    if (k % 10 === 0) { S.step(s, 1, { online: true, lightning: false }); s.events.length = 0; } // crew move between strikes
    const tg = targets(), [f, a, b] = aim(tg[(k * 7919) % tg.length]);
    const prot = guarded();
    const cell = S.devStrike(s, f, a, b);
    if (cell < 0) { none++; continue; }
    hits++;
    if (prot.has(cell)) bad++;
  }
  assert.equal(bad, 0, `${bad} protected hits in ${hits} strikes`);
  assert.ok(hits >= 500, `${hits} strikes landed (${none} found no allowed cell in ${LIGHTNING.tries} tries)`);
  assert.equal(P.stats.crewLost, 0, 'no crew lost');
});

test('lightning: no allowed cell within 20 tries: no strike', () => {
  const s = runOf(0, 'lt-none-ok');
  const w = s._w;
  // Fill the face center with crew: every one of the 20 nearest candidates touches a unit.
  s.persist.shards = Infinity;
  const f = 3, F = FACES[f], h = w.G / 2;
  const near = [...w.frontier].filter((c) => { const q = coords(w, c); return Math.abs(q[F.u] - h + 0.5) < 5 && Math.abs(q[F.v] - h + 0.5) < 5; });
  for (const c of near) { const a = airNextTo(s, c); if (a >= 0) assert.ok(S.placeCrew(s, 0, a).ok); }
  s.persist.shards = 0;
  const dealt = s.level.dealt, rng = s._rng.state();
  s.events.length = 0;
  assert.equal(S.devStrike(s, f, 0, 0), -1);
  assert.equal(s.level.dealt, dealt);
  assert.equal(s.events.length, 0);
  assert.deepEqual(s._rng.state(), rng, 'the level stream is untouched');
});

// Lead decision (W3 review): coarse catch-up is approximate for crew work by design, so a strike may
// pick another cell; the strike times and count must match the 1 s path.
const timesOf = (evs) => evs.map((e) => `${e.t}:${e.face}`);
function bothPaths(text, sec) {
  const a = load(text), b = load(text);
  S.catchUp(a, sec, { now: 1 });
  const tb = [];
  for (let k = 0; k < sec && !b.level.endOffered; k++) { S.step(b, 1, { online: false, now: 1 }); tb.push(...strikes(b)); b.events.length = 0; }
  // A split catch-up (the app's 1-step slices) too.
  const c = load(text), track = {};
  while (!track.finished) S.catchUp(c, sec - (track.seconds || 0), { now: 1 }, { maxSteps: 1, track });
  return { a, b, c, ta: strikes(a), tb, tc: strikes(c) };
}

test('lightning: catch-up of 2 h and 1 s steps give the same strike times and count (no crew, 1 and 30 crew)', () => {
  for (const crew of [[], [[0, 1]], [[0, 12], [1, 10], [2, 8]]]) {
    const r = bothPaths(S.serialize(withCrew(runOf(1, 'lt-catch'), crew)), 7200); // family 1: the stormiest
    const name = `crew ${JSON.stringify(crew)}`;
    assert.ok(r.ta.length >= 3, `${name}: ${r.ta.length} strikes in 2 h`);
    assert.deepEqual(timesOf(r.ta), timesOf(r.tb), `${name}: strike times`);
    assert.deepEqual(timesOf(r.tc), timesOf(r.ta), `${name}: split catch-up`);
    if (!crew.length) assert.deepEqual(r.ta.map((e) => e.cell), r.tb.map((e) => e.cell), 'no crew: the same cells too');
    assert.equal(r.a.persist.stats.lightning, r.tb.length);
  }
});

test('lightning: offline, the strikes timed before the world-end gate all happen in a coarse catch-up', () => {
  // One villager a little under the gate and a 30-day absence: coarse steps of 1000 s, so the step
  // in which the crew reach the gate also holds strikes timed before that moment. They must happen
  // (the step ends at each strike), as on the 1 s path; none after the gate.
  for (const start of [0.895, 0.897, 0.899]) {
    const s = withCrew(runOf(1, 'lt-gate'), [[0, 1]]);
    S.devDigTo(s, start); s.events.length = 0;
    const r = bothPaths(S.serialize(s), 30 * 86400);
    assert.ok(r.a.level.endOffered && r.b.level.endOffered, 'both reach the gate');
    const gateT = r.b.level.time;
    assert.ok(r.tb.length >= 1 && r.tb.every((e) => e.t <= gateT), `start ${start}: ${r.tb.length} strikes before the gate at ${gateT} s`);
    assert.deepEqual(timesOf(r.ta), timesOf(r.tb), `start ${start}: the same strikes before the gate`);
  }
});

test('lightning: no double strike across a save and reload; an old save loads', () => {
  const base = withCrew(runOf(1, 'lt-save'), [[0, 1]]);
  const text = S.serialize(base);
  // Reference: 3 h in online 0.25 s steps.
  const ref = load(text);
  const all = [];
  const run = (s, sec, out) => { for (let k = 0; k < sec / GAME.simStep; k++) { S.step(s, GAME.simStep, { online: true, now: 1 }); out.push(...strikes(s).map((e) => `${e.t}:${e.cell}`)); s.events.length = 0; } };
  run(ref, 3 * 3600, all);
  assert.ok(all.length >= 5, `${all.length} strikes`);
  // Save just after each of the first strikes (and once mid-second before one), reload, go on.
  const times = all.slice(0, 4).map((x) => +x.split(':')[0]);
  const cuts = [...times, times[0] - 0.5].sort((x, y) => x - y);
  let s = load(text), got = [], t = 0;
  for (const cut of cuts) {
    run(s, cut - t, got); t = cut;
    s = load(S.serialize(s)); // reload
  }
  run(s, 3 * 3600 - t, got);
  assert.deepEqual(got, all, 'the same strikes, none twice');
  assert.equal(new Set(got).size, got.length);
  // Nothing new is saved but the strike count; an old save (no stats.lightning) loads and strikes.
  const body = JSON.parse(JSON.parse(S.serialize(ref)).body);
  assert.ok(!JSON.stringify(body.level).includes('strike') && !('lightning' in body.level));
  delete body.persist.stats.lightning;
  const b = JSON.stringify(body);
  const old = load(JSON.stringify({ v: body.v, hash: cyrb53(b), body: b }));
  let n = 0;
  for (let k = 0; k < 4 * 3600 && !n; k++) { S.step(old, 1, { online: true }); n += strikes(old).length; old.events.length = 0; }
  assert.ok(n > 0 && old.persist.stats.lightning === n, 'an old save strikes and counts');
});

test('lightning: strikes draw from their own stream only: level rng, rare events and weather are unchanged; env.lightning === false turns them off', () => {
  // No crew, so nothing else digs: with lightning on the planet changes (strikes), but every other
  // stream and roll must stay the same as with lightning off, over 6 h of a stormy world.
  const text = S.serialize(runOf(1, 'lt-stream'));
  const run = (lightning) => {
    const s = load(text), evs = [], wx = [];
    for (let k = 0; k < 6 * 3600; k++) {
      S.step(s, 1, { online: true, night: k % 600 > 300, lightning });
      for (const e of s.events) if (e.kind !== 'break' && e.kind !== 'lightning' && e.kind !== 'achievement' && e.kind !== 'fall' && e.kind !== 'chestFound' && e.kind !== 'caveAir' && e.kind !== 'cave' && e.kind !== 'flow' && e.kind !== 'splash') evs.push(JSON.stringify(e));
      s.events.length = 0;
      if (k % 60 === 0) wx.push(s.weather.join());
    }
    return { s, evs, wx };
  };
  const on = run(undefined), off = run(false);
  assert.ok(on.s.persist.stats.lightning >= 10, `${on.s.persist.stats.lightning} strikes in 6 h`);
  assert.equal(off.s.persist.stats.lightning || 0, 0, 'env.lightning === false: no strikes');
  assert.ok(on.s.persist.stats.blocks > off.s.persist.stats.blocks, 'the strikes broke blocks');
  assert.deepEqual(on.s.level.rng, off.s.level.rng, 'the level rng stream is where it would be without strikes');
  assert.deepEqual(on.s.level.eventsDone, off.s.level.eventsDone, 'the same rare events');
  assert.deepEqual(on.evs, off.evs, 'the same other events (rare scenes, gifts, level ups)');
  assert.deepEqual(on.wx, off.wx, 'the same weather');
  assert.ok(on.s.level.rng.join() !== load(text).level.rng.join(), 'the level stream did move (events rolled), the same way on both runs');
});

test('lightning: W3 golden (the W1 start with lightning on) equals test/golden/w3.json', async () => {
  const { readFileSync } = await import('node:fs');
  const { scenarioW3 } = await import('./golden/w3-scenario.js');
  const golden = JSON.parse(readFileSync(new URL('./golden/w3.json', import.meta.url), 'utf8'));
  const w1 = JSON.parse(readFileSync(new URL('./golden/w1.json', import.meta.url), 'utf8'));
  const now = scenarioW3(S, Wd, cyrb53);
  assert.ok(now.steps.strikes.length >= 1 && now.catchUp.strikes.length >= 10, 'the strike code runs in both phases');
  assert.deepEqual(now.steps.strikes, golden.steps.strikes, 'strikes in 10 min of 1 s steps');
  assert.deepEqual(now.catchUp.strikes, golden.catchUp.strikes, 'strikes in 6 h of catch-up');
  assert.deepEqual(now, golden);
  // Each minute before the first strike is the W1 minute (lightning on changes nothing before it).
  const first = Math.floor((now.steps.strikes[0][0] - 1) / 60);
  for (let m = 0; m < first; m++) assert.equal(now.steps.minutes[m], w1.steps.minutes[m], `minute ${m}`);
});
