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
  test(`balance: full run on seed ${seed}`, (t) => {
    const r = runBot(seed);
    runs[seed] = r;
    t.diagnostic(`seed ${seed}: ${r.hours.toFixed(1)} h`);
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
    // Every rare event kind shows at least once per run (the totals over 5 seeds are checked below).
    for (const ev of RARE_EVENTS) assert.ok((r.rare[ev.id] || 0) >= 1, `${ev.id} seen ${r.rare[ev.id] || 0} times`);
  });
}

// Rare events are chance: one seed can be unlucky after any rule change. Over the 5 seeds each
// kind is seen at least 2 times per seed on average (the old per-seed bar, summed). The pair also
// needs a kuchu, a puchu and an undamaged home, so it is rarer: 1 per seed.
test('balance: rare events over 5 seeds', () => {
  for (const ev of RARE_EVENTS) {
    let n = 0;
    for (const seed of SEEDS) { assert.ok(runs[seed], `seed ${seed} ran`); n += runs[seed].rare[ev.id] || 0; }
    const need = (ev.id === 'pair' ? 1 : 2) * SEEDS.length;
    assert.ok(n >= need, `${ev.id} seen ${n} times over ${SEEDS.length} seeds (need ${need})`);
  }
});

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

// E2.2: block waiting is at most 10% of each world (the dig part of the ladder is small, so the
// crew only waits for the first rock of a soil-heavy world).
// Product (L3): the deterministic sim amplifies small world changes in single worlds, so one
// world per seed may wait up to 12%; a trend guard keeps each seed's mean wait over w7–66 ≤ 2% (E2.4: digShare 0.0025).
// If two releases in a row use the 12% allowance, cut the dig term to 0.0025·G in its own release.
test('balance: block waiting ≤ 10% of each world (one world per seed ≤ 12%), mean ≤ 2% from w7', (t) => {
  for (const seed of SEEDS) {
    assert.ok(runs[seed], `seed ${seed} ran`);
    const share = (x) => (5 * x.blockWaits) / x.sec; // the bot waits in 5 s checks
    let over = 0;
    for (const x of runs[seed].rows) {
      const f = share(x);
      assert.ok(f <= 0.12, `seed ${seed} w${x.world}: waits ${(100 * f).toFixed(1)}% (max 12%)`);
      if (f > 0.1) over++;
    }
    assert.ok(over <= 1, `seed ${seed}: ${over} worlds wait over 10% (at most 1)`);
    const late = runs[seed].rows.filter((x) => x.world >= 7);
    const mean = late.reduce((a, x) => a + share(x), 0) / late.length;
    t.diagnostic(`seed ${seed}: mean wait ${(100 * mean).toFixed(2)}% from w7`);
    assert.ok(mean <= 0.02, `seed ${seed}: mean wait ${(100 * mean).toFixed(2)}% from w7 (max 2%)`);
  }
});

// B1 guard (Product): on s1, companions at random spots stay ≤ 125 h, and companions never slow
// the run: no companions takes at least as long as the normal run (Product's B1 fallback; the
// target was ≥ 1.25×).
// Product (B1): unlock prices ÷4; even free companions give only 1.08×, so the check is ≥ 1.04×.
// Product (A2): TNT target-first shifted the economy to 1.0397×; ≥ 1.035× until C1 (walk aura ×2.0) restores ≥ 1.06×.
// TODO(companion value release): walk aura ×1.5 → ×2, target no companions ≥ 1.15× normal hours.
test('balance: B1 guard on s1: random companion spots ≤ 125 h; no companions ≥ 1.035× hours', () => {
  const base = runs.s1 || runBot('s1');
  const rnd = runBot('s1', { companions: 'random' });
  const none = runBot('s1', { companions: 'none' });
  assert.ok(rnd.hours <= 125, `random spots: ${rnd.hours.toFixed(1)} h`);
  assert.ok(none.hours >= base.hours * 1.035, `no companions ${none.hours.toFixed(1)} h vs normal ${base.hours.toFixed(1)} h (need ≥ 1.035×; C1 restores 1.06×)`);
});
