// W1: weather in the sim. Deterministic, from its own rng stream, the same on both step paths,
// derived from level.time (no saved field), and no effect on the other streams or the rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as S from '../src/sim.js';
import { GAME } from '../src/content.js';
import { WEATHER } from '../src/data.js';
import { cyrb53 } from '../src/rng.js';
import * as Wd from '../src/world.js';
import { scenario } from './golden/w1-scenario.js';

const { coords, NEIGHBORS6 } = Wd;
const load = (text) => S.deserialize(text).state;
const airNextTo = (state, cell) => {
  const w = state._w;
  const [x, y, z] = coords(w, cell);
  for (const [dx, dy, dz] of NEIGHBORS6) {
    const j = (x + dx) + w.G * ((y + dy) + w.G * (z + dz));
    if (w.type[j] === 0 && w.reach[j]) return j;
  }
  return -1;
};
function withCrew(Sim, seed, crew = [[1, 2], [2, 1]]) {
  const s = Sim.newRun(seed);
  s.persist.shards = 1e12;
  const f = [...s._w.frontier];
  crew.forEach(([type, n], k) => { for (let i = 0; i < n; i++) Sim.placeCrew(s, type, airNextTo(s, f[(k * 97 + i * 53) % f.length])); });
  s.events.length = 0;
  return s;
}
const BASE = S.serialize(withCrew(S, 'w1-base'));
const SLOW = S.serialize(withCrew(S, 'w1-base', [[0, 1]])); // one villager: 24 h does not reach the world end
// Weather of every face at each whole hour-sample (every 60 s) over `sec` seconds of steps.
function timeline(state, sec, stepFn) {
  const out = [];
  let t = 0;
  while (t < sec) { stepFn(state, 60); t += 60; out.push(state.level.time.toFixed(3) + ':' + state.weather.join(',')); }
  return out;
}

test('weather: same seed gives the same timeline on two runs; it changes over time', () => {
  const run = () => timeline(load(BASE), 4 * 3600, (s, d) => { for (let k = 0; k < d; k++) S.step(s, 1, { online: true }); });
  const a = run(), b = run();
  assert.deepEqual(a, b);
  assert.ok(new Set(a.map((x) => x.split(':')[1])).size > 3, 'the weather changes over 4 h');
  // Pure function: weatherAt matches state.weather and does not depend on the run.
  const s = load(BASE);
  for (let k = 0; k < 900; k++) S.step(s, 1, { online: true });
  for (let f = 0; f < 6; f++) assert.equal(s.weather[f], S.weatherAt(s, f, s.level.time));
});

test('weather: faces are staggered and follow WEATHER[family] weights (±3%)', () => {
  const s = load(BASE), list = WEATHER[s._w.family], tot = list.reduce((a, [, x]) => a + x, 0);
  const n = 10000, count = {};
  for (let p = 0; p < n; p++) { const k = S.weatherKind(s, p % 6, Math.floor(p / 6)); count[k] = (count[k] || 0) + 1; }
  for (const [k, x] of list) assert.ok(Math.abs((count[k] || 0) / n - x / tot) < 0.03, `${k}: ${count[k]} of ${n}`);
  for (const k of Object.keys(count)) assert.ok(list.some(([q]) => q === k), `kind ${k} is in WEATHER[${s._w.family}]`);
  const starts = [0, 1, 2, 3, 4, 5].map((f) => { let t = 1; while (S.weatherPeriod(f, t) === S.weatherPeriod(f, 0)) t++; return t; });
  assert.equal(new Set(starts).size, 6, `faces change at different times: ${starts}`);
  assert.ok(starts.every((t) => t <= GAME.weatherSec));
});

test('weather: catch-up (coarse steps) and 1 s steps give the same timeline over 24 h', () => {
  const a = load(SLOW), b = load(SLOW);
  const ta = [], tb = [];
  // Record the weather after every catch-up step (the caller's split: seconds left each call).
  const track = {};
  while (!track.finished) {
    S.catchUp(a, 86400 - (track.seconds || 0), {}, { maxSteps: 1, track });
    ta.push([a.level.time, ...a.weather]);
  }
  assert.equal(a.level.time, 86400, 'the full 24 h ran (no world end)');
  assert.ok(track.steps < 86400 / 10, `catch-up used coarse steps (${track.steps})`);
  for (const [t] of ta) {
    while (b.level.time < t - 1e-9 && !b.level.endOffered) S.step(b, Math.min(1, t - b.level.time), { online: false });
    tb.push([b.level.time, ...b.weather]);
  }
  // Same weather at every time the coarse path stopped.
  assert.equal(ta.length, tb.length);
  for (let i = 0; i < ta.length; i++) assert.deepEqual(ta[i].slice(1), tb[i].slice(1), `at t=${ta[i][0]}`);
  assert.equal(b.level.time, 86400);
  assert.deepEqual(a.weather, b.weather);
});

test('weather: the same seed and world give the same timeline; another seed or world gives another', () => {
  const tl = (seed, worldNo) => {
    const s = S.newRun(seed);
    while (s.world < worldNo) { S.devDigTo(s, 0.9); S.nextWorld(s); }
    const out = [];
    for (let k = 0; k < 48; k++) { S.step(s, 300, { online: true }); out.push(s.weather.join(',')); }
    return { fam: s._w.family, out: out.join('|') };
  };
  const a = tl('w1-tl-a', 1), a2 = tl('w1-tl-a', 1), b = tl('w1-tl-b', 1), w2 = tl('w1-tl-a', 2);
  assert.equal(a.out, a2.out, 'same seed, same world: same timeline');
  assert.notEqual(a.out, b.out, 'another seed: another timeline');
  assert.notEqual(a.out, w2.out, 'another world: another timeline');
});

test('weather: an old save without weather fields loads and picks up the weather from its time', () => {
  const s = load(BASE);
  for (let k = 0; k < 1234; k++) S.step(s, 1, { online: true });
  const text = S.serialize(s);
  const body = JSON.parse(JSON.parse(text).body);
  assert.ok(!('weather' in body) && !('weather' in body.level) && !('_wxPeriod' in body), 'weather is never saved');
  // An old save (repo build) has the same shape; strip anything weather-like to be sure.
  delete body.weather; delete body.level.weather;
  const b = JSON.stringify(body);
  const r = S.deserialize(JSON.stringify({ v: body.v, hash: cyrb53(b), body: b }));
  assert.ok(r.ok, r.reason);
  assert.equal(r.state.level.time, s.level.time);
  assert.deepEqual(r.state.weather, s.weather);
  for (let f = 0; f < 6; f++) assert.equal(r.state.weather[f], S.weatherAt(s, f, 1234));
  // It goes on with the same timeline.
  for (let k = 0; k < 1000; k++) { S.step(s, 1, { online: true }); S.step(r.state, 1, { online: true }); }
  assert.deepEqual(r.state.weather, s.weather);
});

test('weather: sim outcomes (crew hits, drops, chest and event rolls, level rng) equal the pre-W1 golden values', () => {
  // test/golden/w1.json was recorded from the pre-W1 build (test/golden/record-w1.mjs): the weather
  // must not move any other rng stream nor change any rule result. Re-recorded at R9-L (0.6.72), a
  // rule change: crew now dig liquids and a liquid in a cut-off piece crumbles (shards, Dug) instead
  // of spilling. With those two rules switched off, the 0.6.72 build matched the old w1.json and
  // w3.json exactly; the first changed minute is minute 3 (t = 238 s: water cell 38957 crumbles).
  const golden = JSON.parse(readFileSync(new URL('./golden/w1.json', import.meta.url), 'utf8'));
  const now = scenario(S, Wd, cyrb53);
  assert.deepEqual(now.steps.minutes, golden.steps.minutes, 'events per minute over 10 min of 1 s steps');
  assert.deepEqual(now, golden);
});
