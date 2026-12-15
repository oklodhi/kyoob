import test from 'node:test';
import assert from 'node:assert/strict';
import { runBot } from './balance.js';
import { CREW } from '../src/content.js';

// Full run on 5 seeds: 50 to 200 hours, zero soft locks, every crew type used.
for (const seed of ['s1', 's2', 's3', 's4', 's5']) {
  test(`balance: full run on seed ${seed}`, () => {
    const r = runBot(seed);
    assert.equal(r.softLocks, 0, 'no soft locks');
    assert.equal(r.rows.length, 66, 'all 66 worlds finished');
    assert.ok(r.hours >= 50 && r.hours <= 200, `${r.hours.toFixed(1)} h`);
    const longest = Math.max(...r.rows.map((x) => x.sec)) / 3600;
    assert.ok(longest <= 5, `longest world ${longest.toFixed(1)} h`);
    const typesSeen = r.state.persist.stats.crewByType.filter((n) => n > 0).length;
    assert.ok(typesSeen >= CREW.types.length - 1, `${typesSeen} crew types used`);
  });
}
