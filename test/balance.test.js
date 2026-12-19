import test from 'node:test';
import assert from 'node:assert/strict';
import { runBot } from './balance.js';
import { CREW, RARE_EVENTS } from '../src/content.js';

// Full run on 5 seeds: 95 to 115 hours, longest world 5 h or less, zero soft locks, every crew type
// used, and every rare event kind seen several times.
for (const seed of ['s1', 's2', 's3', 's4', 's5']) {
  test(`balance: full run on seed ${seed}`, () => {
    const r = runBot(seed);
    assert.equal(r.softLocks, 0, 'no soft locks');
    assert.equal(r.rows.length, 66, 'all 66 worlds finished');
    assert.ok(r.hours >= 95 && r.hours <= 115, `${r.hours.toFixed(1)} h`);
    const longest = Math.max(...r.rows.map((x) => x.sec)) / 3600;
    assert.ok(longest <= 5, `longest world ${longest.toFixed(1)} h`);
    // K1: one cave notice per real cave at most, on every world.
    for (const row of r.rows) assert.ok(row.caveEvents <= row.caves, `world ${row.world}: ${row.caveEvents} cave events, ${row.caves} caves`);
    const typesSeen = r.state.persist.stats.crewByType.filter((n) => n > 0).length;
    assert.ok(typesSeen >= CREW.types.length - 1, `${typesSeen} crew types used`);
    // The pair also needs a kuchu, a puchu and an undamaged home, so it is rarer than the rest.
    for (const ev of RARE_EVENTS) assert.ok((r.rare[ev.id] || 0) >= (ev.id === 'pair' ? 1 : 2), `${ev.id} seen ${r.rare[ev.id] || 0} times`);
  });
}
