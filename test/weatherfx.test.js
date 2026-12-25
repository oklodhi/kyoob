// W2: weather on the blocks (design-r7 item 18, row 29). The cover amounts are view-only and a pure
// function of the sim's weather history and level.time: they grow while their weather falls and
// fall after it, the same on every run, and the tracker the renderer uses matches the exact form.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { GAME } from '../src/content.js';
import { coverAt, coverFrom, stepLevel, channelOf, CoverTrack, COVER_RISE, COVER_FALL, TINT_KIND } from '../src/weatherfx.js';

const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

test('cover: every rise and fall fits in one weather period (the exact form needs only 2 periods)', () => {
  for (let c = 0; c < 3; c++) assert.ok(COVER_RISE[c] <= GAME.weatherSec && COVER_FALL[c] <= GAME.weatherSec);
  assert.deepEqual([COVER_RISE[0], COVER_FALL[0], COVER_RISE[1], COVER_FALL[1]], [120, 180, 20, 60], 'design: snow 2 min / 3 min, rain 20 s / 60 s');
});

test('cover: snow grows on top during snow, then melts after it clears', () => {
  const o = [0, 0, 0, 0];
  let last = -1;
  for (let t = 0; t <= 120; t += 10) { coverFrom('clear', 'snow', t, o); assert.ok(o[0] > last || o[0] === 1); last = o[0]; }
  assert.ok(near(coverFrom('clear', 'snow', 60, o)[0], 0.5));
  assert.equal(coverFrom('clear', 'snow', 120, o)[0], 1);
  assert.equal(coverFrom('clear', 'snow', 299, o)[0], 1);
  assert.equal(coverFrom('snow', 'snow', 0, o)[0], 1);
  last = 2;
  for (let t = 0; t <= 180; t += 10) { coverFrom('snow', 'clear', t, o); assert.ok(o[0] < last || o[0] === 0); last = o[0]; }
  assert.ok(near(coverFrom('snow', 'clear', 90, o)[0], 0.5));
  assert.equal(coverFrom('snow', 'clear', 180, o)[0], 0);
  assert.equal(coverFrom('clear', 'clear', 100, o)[0], 0);
  assert.deepEqual(coverFrom('snow', 'clear', 60, o).slice(1), [0, 0, 0], 'snow touches no other channel');
});

test('cover: rain wets in 20 s and dries in 60 s; ash and dust settle and fade with their kind', () => {
  const o = [0, 0, 0, 0];
  assert.ok(near(coverFrom('clear', 'rain', 10, o)[1], 0.5));
  assert.equal(coverFrom('clear', 'rain', 20, o)[1], 1);
  assert.ok(near(coverFrom('rain', 'clear', 30, o)[1], 0.5));
  assert.equal(coverFrom('rain', 'clear', 60, o)[1], 0);
  for (const k of ['ash', 'dust', 'petals', 'embers', 'motes', 'fireflies', 'bubbles']) {
    assert.equal(channelOf(k), 2);
    assert.equal(coverFrom('clear', k, 90, o)[2], 1, k);
    assert.equal(o[3], TINT_KIND[k]);
    assert.equal(coverFrom(k, 'clear', 180, o)[2], 0);
    assert.equal(o[3], TINT_KIND[k], `${k}: the fading tint keeps its kind`);
  }
  assert.equal(channelOf('clear'), -1);
  assert.equal(new Set(Object.values(TINT_KIND)).size, 7, 'starfall shows as motes; every other kind has its own look');
});

test('cover: deterministic from the sim weather; the renderer tracker matches the exact form', () => {
  const a = S.newRun('w2-snow'), b = S.newRun('w2-snow');
  // Find a snow world (family 3) by setting the world's family; weather depends only on seed, world, face, period.
  for (const s of [a, b]) s._w.family = 3;
  const seq = (s) => { const out = []; for (let t = 0; t < 4 * 3600; t += 37) for (let f = 0; f < 6; f++) out.push(coverAt(s, f, t).map((x) => x.toFixed(6)).join()); return out; };
  const A = seq(a);
  assert.deepEqual(A, seq(b), 'same seed and time give the same cover');
  assert.ok(A.some((x) => x.startsWith('1.000000')) && A.some((x) => x.startsWith('0.000000')) && A.some((x) => /^0\.[1-9]/.test(x)), 'snow comes, caps and melts over 4 h');
  // Exact form against a fine integration of the sim's own weather timeline (weatherAt each second).
  const lv = [0, 0, 0, 0, 0, 0];
  for (let t = 0; t <= 2 * 3600; t++) {
    for (let f = 0; f < 6; f++) {
      if (t > 0) lv[f] = stepLevel(lv[f], S.weatherAt(a, f, t - 0.5) === 'snow', 1, 0);
      if (t > GAME.weatherSec * 2) assert.ok(near(lv[f], coverAt(a, f, t)[0], 1e-6), `face ${f} t ${t}: ${lv[f]} vs ${coverAt(a, f, t)[0]}`);
    }
  }
  // The tracker (no override) follows coverAt; with a forced snow it grows by level.time, and after
  // the force ends it returns to the exact form.
  const s = S.newRun('w2-track');
  const tr = new CoverTrack();
  for (let k = 0; k < 900; k++) {
    S.step(s, 1, { online: true });
    tr.update(s);
    for (let f = 0; f < 6; f++) assert.deepEqual([...tr.v.slice(f * 4, f * 4 + 4)].map((x) => +x.toFixed(5)), coverAt(s, f, s.level.time).map((x) => +x.toFixed(5)));
  }
  // Just before the force, the tracker is on the exact form (snow amount of face 0).
  assert.equal(tr.free, false);
  assert.ok(near(tr.v[0], coverAt(s, 0, s.level.time)[0], 1e-6), `${tr.v[0]} vs exact`);
  for (let k = 0; k < 60; k++) { S.step(s, 1, { online: true }); tr.update(s, 'snow'); }
  for (let f = 0; f < 6; f++) assert.ok(tr.v[f * 4] >= 0.5 - 1e-6, `forced snow grows on face ${f}: ${tr.v[f * 4]}`);
  assert.ok(tr.acc[0] >= 60 - 1e-6 && tr.acc[0] - 60 <= 900, 'snow seconds counted for fresh ground');
  for (let k = 0; k < 400; k++) { S.step(s, 1, { online: true }); tr.update(s, null); }
  assert.equal(tr.free, false, 'back on the exact form within a period');
  for (let f = 0; f < 6; f++) assert.ok(near(tr.v[f * 4], coverAt(s, f, s.level.time)[0], 1e-5));
});

test('cover: view only: weather and saves are unchanged by tracking', () => {
  const s = S.newRun('w2-save');
  for (let k = 0; k < 600; k++) S.step(s, 1, { online: true });
  const text = S.serialize(s);
  const tr = new CoverTrack();
  for (let k = 0; k < 10; k++) tr.update(s, k % 2 ? 'snow' : null);
  assert.equal(S.serialize(s), text);
});
