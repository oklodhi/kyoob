// QoL Q19: what a level gives comes from the real data (the level achievements, ACH_TIERS.level).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { ACH_TIERS } from '../src/data.js';

const tier = (k) => S.ACHIEVEMENTS.find((a) => a.id === `level-${k}`);

test('levelRewards: the tiers crossed and the next one, from the data', () => {
  const [t0, t1] = ACH_TIERS.level;
  const at = S.levelRewards(t0 - 1, t0);
  assert.deepEqual(at.got.map((g) => g.id), ['level-0']);
  assert.equal(at.got[0].name, tier(0).name);
  assert.equal(at.got[0].gems, tier(0).gems);
  assert.equal(at.next.at, t1);
  const between = S.levelRewards(t0, t0 + 1);
  assert.deepEqual(between.got, []);
  assert.equal(between.next.id, 'level-1');
  // A jump over two tiers names both.
  assert.deepEqual(S.levelRewards(t0 - 1, t1).got.map((g) => g.id), ['level-0', 'level-1']);
  // Past the last tier: nothing next.
  const last = ACH_TIERS.level[ACH_TIERS.level.length - 1];
  assert.equal(S.levelRewards(last, last + 1).next, null);
});

test('addGems: the levelUp event carries the level it came from', () => {
  const s = S.newRun('q19');
  s.events.length = 0;
  const need = 25 * 10; // well past level 1
  S.addGems(s, need);
  const e = s.events.find((x) => x.kind === 'levelUp');
  assert.ok(e && e.from < e.level, JSON.stringify(e));
  assert.equal(e.level, S.playerLevel(s.persist.lifetimeGems));
});
