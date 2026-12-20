import test from 'node:test';
import assert from 'node:assert/strict';
import { runBot } from './balance.js';
import { CREW, RARE_EVENTS } from '../src/content.js';

// Full run on 5 seeds (design-r7 rule 0 and item 10, economy v2 since E2): 95 to 115 hours,
// longest world 5 h or less, zero soft locks, every crew type used, all three tools upgraded,
// at most 220 crew on a planet, and every rare event kind seen several times.
const SEEDS = ['s1', 's2', 's3', 's4', 's5'];
const runs = {};
const neighborMax = (r) => { let q = 1; for (let i = 1; i < r.rows.length; i++) q = Math.max(q, r.rows[i].sec / r.rows[i - 1].sec, r.rows[i - 1].sec / r.rows[i].sec); return q; };
for (const seed of SEEDS) {
  test(`balance: full run on seed ${seed}`, () => {
    const r = runBot(seed);
    runs[seed] = r;
    assert.equal(r.softLocks, 0, 'no soft locks');
    assert.equal(r.rows.length, 66, 'all 66 worlds finished');
    assert.ok(r.hours >= 95 && r.hours <= 115, `${r.hours.toFixed(1)} h`);
    const longest = Math.max(...r.rows.map((x) => x.sec)) / 3600;
    assert.ok(longest <= 5, `longest world ${longest.toFixed(1)} h`);
    // K1: one cave notice per real cave at most, on every world.
    for (const row of r.rows) assert.ok(row.caveEvents <= row.caves, `world ${row.world}: ${row.caveEvents} cave events, ${row.caves} caves`);
    const typesSeen = r.state.persist.stats.crewByType.filter((n) => n > 0).length;
    assert.equal(typesSeen, CREW.types.length, `${typesSeen} crew types used`);
    for (let cls = 0; cls < 3; cls++) assert.ok(Object.keys(r.firstTier[cls]).length > 0, `tool class ${cls} upgraded`);
    assert.ok(Math.max(...r.rows.map((x) => x.units)) <= 220, 'at most 220 crew on a planet');
    // Product E2 review: the pick ends a world at 50% of the max tier or more on average; block
    // prices bind (the bot waits for blocks) in at least half the worlds from world 7 on.
    const pick = r.rows.reduce((a, x) => a + x.toolTiers[1] / x.maxTier, 0) / r.rows.length;
    assert.ok(pick >= 0.5, `mean pick at world end ${(pick * 100).toFixed(0)}% of max`);
    const late = r.rows.filter((x) => x.world >= 7);
    const waitShare = late.filter((x) => x.blockWaits > 0).length / late.length;
    assert.ok(waitShare >= 0.5, `block waits in ${(waitShare * 100).toFixed(0)}% of worlds from w7`);
    // The pair also needs a kuchu, a puchu and an undamaged home, so it is rarer than the rest.
    for (const ev of RARE_EVENTS) assert.ok((r.rare[ev.id] || 0) >= (ev.id === 'pair' ? 1 : 2), `${ev.id} seen ${r.rare[ev.id] || 0} times`);
  });
}

// E2.1 gem lumps: reward gems are paid over the next world. Product's E2.1 decision: neighbor
// worlds differ by 2.5× at most on at least 4 of 5 seeds, and 3.7× in the worst case (s5 w14→w15
// is a separate gem shortage on a tough world, no worse than production's 3.6×).
// TODO(E2.3): tool gem price by the tool's share of the planet, then all 5 seeds ≤ 2.5×.
test('balance: neighbor worlds differ by 2.5× in time (4 of 5 seeds), 3.7× at worst', () => {
  let ok = 0;
  for (const seed of SEEDS) {
    assert.ok(runs[seed], `seed ${seed} ran`);
    const q = neighborMax(runs[seed]);
    assert.ok(q <= 3.7, `seed ${seed}: neighbor ${q.toFixed(2)}× (worst case 3.7×)`);
    if (q <= 2.5) ok++;
  }
  assert.ok(ok >= 4, `${ok} of 5 seeds within 2.5×`);
});

// TODO(E2.2, Product): known gap. Block waiting ≤ 10% of each world. Measured 2026-12-19: worst
// 11–18% of a world on soil-heavy Greenlands/Wildwoods worlds, where rock comes late.
test('balance: block waiting ≤ 10% of each world (known gap until E2.2)', { todo: 'E2.2' }, () => {
  for (const seed of SEEDS) {
    assert.ok(runs[seed], `seed ${seed} ran`);
    for (const x of runs[seed].rows) assert.ok(5 * x.blockWaits <= 0.1 * x.sec, `seed ${seed} w${x.world}: waits ${(500 * x.blockWaits / x.sec).toFixed(0)}%`);
  }
});
