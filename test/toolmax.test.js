// QoL Q11: "Upgrade max" equals buying tier after tier with buyTool (costs, wallet, order).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';

// A world with blocks in every wallet: dig most of the planet once, then copy it per case.
const base = S.newRun('q11-max');
S.devDigTo(base, 0.6);
base.events.length = 0;
const BASE = S.serialize(base);
const load = (gems) => { const s = S.deserialize(BASE).state; s.persist.gems = gems; s.events.length = 0; return s; };
const toolEvents = (s) => s.events.filter((e) => e.kind === 'tool');

for (const gems of [1e9, 40, 3]) {
  test(`Q11: Upgrade max = repeated buyTool (gems ${gems})`, () => {
    for (let cls = 0; cls < 3; cls++) {
      const a = load(gems), b = load(gems);
      const can = S.toolTiersAffordable(a, cls);
      const r = S.buyToolMax(a, cls);
      let n = 0;
      while (S.buyTool(b, cls).ok) n++;
      assert.equal(r.n, n, `tool ${cls}: tiers bought`);
      assert.equal(can, n, `tool ${cls}: toolTiersAffordable told the same count beforehand`);
      assert.deepEqual({ from: r.from, to: r.to }, { from: b.level.tools[cls] - n, to: b.level.tools[cls] });
      assert.deepEqual(toolEvents(a), toolEvents(b), 'same tiers, prices and order');
      assert.equal(a.persist.gems, b.persist.gems);
      assert.deepEqual(a.persist.blockSpent, b.persist.blockSpent, 'same block wallet');
      assert.equal(S.serialize(a), S.serialize(b), 'same saved state');
      assert.equal(S.toolTiersAffordable(a, cls), 0, 'nothing more to buy');
    }
  });
}
test('Q11: the big wallet buys several tiers (the check means something)', () => {
  const s = load(1e9);
  assert.ok(S.toolTiersAffordable(s, 0) >= 2, `affordable tiers: ${S.toolTiersAffordable(s, 0)}`);
});
