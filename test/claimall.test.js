// QoL Q1: "Claim all" equals claiming one by one (gems, level, level-up events, persist state).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';

const BASE = S.serialize(S.newRun('q1-claimall'));
// 45 earned, unclaimed achievements, some with the same earn time (the name breaks the tie),
// from a fresh run, so the claims cross levels.
function setup() {
  const s = S.deserialize(BASE).state;
  const P = s.persist;
  S.ACHIEVEMENTS.slice(0, 45).forEach((a, i) => { P.ach[a.id] = 1000 + (i % 7) * 10; });
  P.claimed[S.ACHIEVEMENTS[0].id] = true; // one already claimed: skipped by both ways
  s.events.length = 0;
  return s;
}
const view = (s) => ({ gems: s.persist.gems, lifetime: s.persist.lifetimeGems, level: S.playerLevel(s.persist.lifetimeGems), persist: JSON.stringify(s.persist), levelUps: s.events.filter((e) => e.kind === 'levelUp').map((e) => e.level) });

const NOW = 5000;
// Tapping each Claim button in list order, with the game's achievement check between rounds
// (what the next step does): the gem and level tiers the claims earn get claimed too.
function oneByOne(s) {
  let sum = 0, k = 0;
  for (;;) {
    let n = 0;
    for (const x of S.earnedOrder(s)) { const q = S.claimAchievement(s, x.id); if (q.ok) { sum += q.gems; n++; } }
    if (!n) return { sum, k };
    k += n;
    S.checkAchievements(s, NOW);
  }
}

test('Q1: claim all = claiming each in list order, including the tiers its gems earn', () => {
  const a = setup(), b = setup();
  assert.equal(S.earnedOrder(a).filter((x) => !a.persist.claimed[x.id]).length, 44);
  const r = S.claimAll(a, NOW);
  const o = oneByOne(b);
  assert.deepEqual(r, { ok: true, gems: o.sum, k: o.k });
  assert.ok(r.k > 44, `the claimed gems earned more tiers, claimed in the same call (${r.k})`);
  const va = view(a), vb = view(b);
  assert.ok(va.levelUps.length > 0, 'the claims cross at least one level');
  assert.deepEqual(va, vb);
  assert.equal(S.serialize(a), S.serialize(b), 'saved state is the same');
  // The real check after Claim all (the next step) finds nothing new: the button stays hidden.
  S.checkAchievements(a, NOW + 1);
  assert.equal(S.unclaimed(a), 0, '0 unclaimed after the next achievement check');
  const g = a.persist.gems;
  assert.deepEqual(S.claimAll(a, NOW + 2), { ok: false, gems: 0, k: 0 });
  assert.equal(a.persist.gems, g);
});

test('Q1: list order is newest first, then by name (the Discovery order)', () => {
  const s = setup();
  const o = S.earnedOrder(s);
  for (let i = 1; i < o.length; i++) {
    const p = s.persist.ach[o[i - 1].id], q = s.persist.ach[o[i].id];
    assert.ok(p > q || (p === q && o[i - 1].name.localeCompare(o[i].name) <= 0), `${o[i - 1].id} before ${o[i].id}`);
  }
});
