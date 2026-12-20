// B1 (design-r7 item 6): companion buffs reach crew within a radius; the cap is per crew unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/sim.js';
import { BUFFS } from '../src/content.js';
import { COMPANIONS } from '../src/data.js';
import { coords } from '../src/world.js';
import { cyrb53 } from '../src/rng.js';

const sp = (name) => COMPANIONS.findIndex((c) => c.name === name);
const idx = (w, x, y, z) => x + w.G * (y + w.G * z);
const near = (a, b) => Math.abs(a - b) < 1e-9;
// A cell `d` blocks along +x from cell c (grid cells, no need to be air for the distance rule).
const shift = (w, c, dx, dy = 0, dz = 0) => { const [x, y, z] = coords(w, c); return idx(w, x + dx, y + dy, z + dz); };
const center = (w) => { const g = Math.floor(w.G / 2); return idx(w, g, g, g); };

test('radius: a unit 7 blocks from Cowz gets +14% hit power; 9 blocks away gets 0; 8 is inside', () => {
  const s = S.newRun('br1'), w = s._w, c = center(w);
  s.level.deployed[sp('Cowz')] = { variant: 0, cell: c };
  const cz = S.companionBuff(sp('Cowz')).pct / 100;
  assert.equal(BUFFS.radius, 8);
  assert.ok(near(cz, 0.14));
  const u7 = { pos: shift(w, c, 7) }, u9 = { pos: shift(w, c, 9) };
  assert.ok(near(S.buffsAt(s, u7.pos).hitPower, cz));
  assert.ok(near(S.effects(s, u7).crewDamage, 1 + cz));
  assert.equal(S.buffsAt(s, u9.pos).hitPower, 0);
  assert.ok(near(S.effects(s, u9).crewDamage, 1));
  assert.ok(near(S.buffsAt(s, shift(w, c, 0, 8)).hitPower, cz), '8 blocks: inside');
  // Straight-line distance: (6,5,1) is √62 ≈ 7.87 → inside; (6,6,0) is √72 ≈ 8.49 → outside.
  assert.ok(near(S.buffsAt(s, shift(w, c, 6, 5, 1)).hitPower, cz));
  assert.equal(S.buffsAt(s, shift(w, c, 6, 6, 0)).hitPower, 0);
});

test('radius: the Kuchu Puchu pair reaches 10 blocks around their home', () => {
  const s = S.newRun('br2'), w = s._w, c = center(w);
  s.level.pair = { structure: -1, cell: c, scene: 0 };
  assert.ok(near(S.buffsAt(s, shift(w, c, 10)).hitSpeed, BUFFS.pair[1] / 100));
  assert.equal(S.buffsAt(s, shift(w, c, 11)).hitSpeed, 0);
});

test('radius: buffs stack per unit, capped per type (BUFFS.capPerType) for that unit', () => {
  const s = S.newRun('br3'), w = s._w, c = center(w);
  // The strongest hit-power companions around one unit → the cap (raw sum is higher).
  const hp = COMPANIONS.map((x, i) => i).filter((i) => S.companionBuff(i).type === 'hitPower')
    .sort((a, b) => S.companionBuff(b).pct - S.companionBuff(a).pct).slice(0, 6);
  hp.forEach((i, k) => { s.level.deployed[i] = { variant: 0, cell: shift(w, c, k % 3 - 1, Math.floor(k / 3)) }; });
  const raw = hp.reduce((a, i) => a + S.companionBuff(i).pct / 100, 0);
  assert.ok(raw > BUFFS.capPerType);
  const b = S.buffsAt(s, c);
  assert.equal(b.hitPower, BUFFS.capPerType);
  assert.equal(b.capped.hitPower, true);
  assert.ok(near(S.effects(s, { pos: c }).crewDamage, 1 + BUFFS.capPerType));
  // Two companions: one near, one far from the unit → the unit gets only the near one.
  const t = S.newRun('br3b'), tw = t._w, tc = center(tw);
  const cz = S.companionBuff(sp('Cowz')).pct / 100, hs = S.companionBuff(sp('Hors')).pct / 100;
  t.level.deployed[sp('Cowz')] = { variant: 0, cell: shift(tw, tc, 3) };
  t.level.deployed[sp('Hors')] = { variant: 0, cell: shift(tw, tc, -11) }; // 14 from Cowz
  assert.ok(near(S.buffsAt(t, tc).hitPower, cz), 'Hors is 11 away: only Cowz');
  assert.ok(near(S.buffsAt(t, shift(tw, tc, -4)).hitPower, hs + cz), 'between both (7 and 7): they stack');
  // Potions still apply to every unit, inside or outside.
  S.applyPotion(t, 'might', 10);
  assert.ok(near(S.effects(t, { pos: shift(tw, tc, 20) }).crewDamage, 1.5));
});

test('radius: crew inside the radius dig more than crew outside (per unit, in the sim)', () => {
  const run = (offset) => {
    const s = S.newRun('br4');
    s.persist.shards = 1e9;
    const w = s._w, f = [...w.frontier].sort((a, b) => a - b)[0];
    const stand = [...w.frontier].map((x) => x).sort((a, b) => a - b).flatMap((x) => { const [a, b, d] = coords(w, x); return [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]].map(([p, q, r]) => idx(w, a + p, b + q, d + r)); }).find((j) => w.type[j] === 0 && w.reach[j]);
    for (let i = 0; i < w.N; i++) w.hp[i] *= 50; // hard blocks: hits, not walking, set the pace
    assert.ok(S.placeCrew(s, 2, stand).ok);
    s.level.deployed[sp('Hors')] = { variant: 0, cell: shift(w, stand, offset) };
    void f;
    for (let i = 0; i < 20; i++) S.step(s, 1, {});
    return s.level.dealt;
  };
  assert.ok(run(0) > run(30), 'the near companion helps');
});

test('radius: deterministic: same run twice gives the same planet and shards', () => {
  const run = () => {
    const s = S.newRun('br5');
    s.persist.shards = 1e9;
    const w = s._w;
    const spots = [];
    for (const f of [...w.frontier].sort((a, b) => a - b)) {
      const [x, y, z] = coords(w, f);
      const j = idx(w, x, y, z + 1);
      if (w.type[j] === 0 && w.reach[j]) spots.push(j);
      if (spots.length >= 40) break;
    }
    for (let k = 0; k < 8; k++) S.placeCrew(s, k % 3, spots[k * 5]);
    s.level.deployed[sp('Cowz')] = { variant: 0, cell: spots[0] };
    s.level.deployed[sp('Hors')] = { variant: 0, cell: spots[20] };
    for (let i = 0; i < 60; i++) S.step(s, 1, {});
    S.catchUp(s, 3 * 3600);
    return [cyrb53(Buffer.from(w.type.buffer).toString('base64')), s.persist.shards, s.level.dealt];
  };
  assert.deepEqual(run(), run());
});

test('radius: an old save with a companion without a cell gets one, the same every load', () => {
  const s = S.newRun('br6');
  const wrap = JSON.parse(S.serialize(s));
  const body = JSON.parse(wrap.body);
  body.level.deployed = { [sp('Cowz')]: { variant: 0 } };
  wrap.body = JSON.stringify(body); wrap.hash = cyrb53(wrap.body);
  const text = JSON.stringify(wrap);
  const a = S.deserialize(text), b = S.deserialize(text);
  assert.ok(a.ok && b.ok);
  const ca = a.state.level.deployed[sp('Cowz')].cell, cb = b.state.level.deployed[sp('Cowz')].cell;
  assert.ok(Number.isInteger(ca) && ca === cb);
  assert.equal(a.state._w.type[ca], 0, 'an air cell');
  assert.ok(a.state._w.reach[ca], 'reachable');
  assert.ok(near(S.buffsAt(a.state, ca).hitPower, S.companionBuff(sp('Cowz')).pct / 100), 'its buff works around its new cell');
  // And it survives a save round trip.
  const r = S.deserialize(S.serialize(a.state));
  assert.equal(r.state.level.deployed[sp('Cowz')].cell, ca);
});

test('gather: a crew unit picks a target inside a nearby companion radius (deterministic)', () => {
  const run = () => {
    const s = S.newRun('br7');
    s.persist.shards = 1e9;
    const w = s._w;
    const stand = [...w.frontier].sort((a, b) => a - b).map((f) => { const [x, y, z] = coords(w, f); return idx(w, x, y, z + 1); }).find((j) => w.type[j] === 0 && w.reach[j]);
    assert.ok(S.placeCrew(s, 2, stand).ok);
    // A companion 11 blocks away: outside its 8-block radius, within 1.5× the search range.
    const [x, y, z] = coords(w, stand);
    const comp = [[11, 0], [-11, 0], [0, 11], [0, -11]].map(([dx, dy]) => idx(w, x + dx, y + dy, z)).find((c) => w.type[c] === 0 && w.reach[c]);
    assert.ok(comp !== undefined);
    s.level.deployed[sp('Cowz')] = { variant: 0, cell: comp };
    S.step(s, 1, {});
    const u = s.level.units[0];
    const [tx, ty, tz] = coords(w, u.target), [kx, ky, kz] = coords(w, comp);
    return { target: u.target, pos: u.pos, d2: (tx - kx) ** 2 + (ty - ky) ** 2 + (tz - kz) ** 2 };
  };
  const a = run();
  assert.ok(a.target >= 0);
  assert.ok(a.d2 <= BUFFS.radius ** 2, `target ${Math.sqrt(a.d2).toFixed(1)} blocks from the companion`);
  assert.deepEqual(a, run(), 'same target twice');
});

test('walk aura: crew within a companion radius walk ×1.5 (flat, no stacking)', () => {
  const s = S.newRun('br8'), w = s._w, c = center(w);
  assert.equal(S.inAura(s, c), false, 'no companions: no aura');
  s.level.deployed[sp('Cowz')] = { variant: 0, cell: c };
  s.level.deployed[sp('Hors')] = { variant: 0, cell: shift(w, c, 1) };
  assert.equal(BUFFS.walkMult, 1.5);
  assert.equal(S.inAura(s, shift(w, c, 8)), true);
  assert.equal(S.inAura(s, shift(w, c, -9)), false);
  // A unit in the aura walking into the next hole takes 1/1.5 of the time.
  const walk = (withComp) => {
    const t = S.newRun('br8b'), tw = t._w;
    t.persist.shards = 1e9;
    const stand = [...tw.frontier].sort((a, b) => a - b).map((f) => { const [x, y, z] = coords(tw, f); return idx(tw, x, y, z + 1); }).find((j) => tw.type[j] === 0 && tw.reach[j]);
    S.placeCrew(t, 2, stand);
    if (withComp) t.level.deployed[sp('Cowz')] = { variant: 0, cell: stand };
    let n = 0;
    for (let i = 0; i < 60 && n < 3; i++) { S.step(t, 1, {}); if (t.level.units[0].travel > 0) return t.level.units[0].travel; }
    return 0;
  };
  const slow = walk(false), fast = walk(true);
  assert.ok(slow > 0 && fast > 0 && fast < slow, `walk ${fast} < ${slow}`);
});
