// A3 (design-r7 item 2, Beeken and Sculk rows): Beeken beam, Sculk rings, work cells. Visual only.
// With one working Beeken Laser and one working Sculk Siphon placed by the real sim (placeCrew):
//  - the beam is one glow instance of the beeken model (read from the rendered pool); its length
//    matches the distance from the core to where that line enters the target block (±5%), and its
//    far end lies on the target's surface;
//  - the sculk's 2 rings travel from its body to the block (rendered ring centers along the line);
//  - the work-cell uniform (render.js uWork) holds the beeken target (kind 2, glow) and the sculk
//    target (kind 1, drain) while they work, and is cleared after the work ends and on a new world;
//  - reduce motion: a still beam (no pulse), no rings, the drain mark stays;
//  - off screen (camera on another face): no beam, no rings;
//  - 50 working Beekens on one face: at most 40 beams, the closest to the camera; the pool is still
//    2 instanced meshes (0 new draw calls).
// The render loop is paused and life is stepped by hand inside one evaluate (as b7-anim.js).
// Screenshot (beam and rings mid-work): /tmp/engB/b7-beam.png.
// Usage: node test/browser/b7-beam.js
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';
import { installGroundFixture } from './fixtures.js';

const OUT = '/tmp/engB';
const BEEKEN = 4, SCULK = 5, AIM_MAX = 40;
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
try {
  const { page, errors } = await open(browser, url + '/', PHONE);
  await installGroundFixture(page);
  await page.evaluate(() => { const K = window.__kyoob; K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000); });

  await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer, A = R.ambient, life = K.life, pool = life.pool, M = K.MATERIALS;
    const T = window.__beam = { ids: [], cur: null };
    const unit = (id) => K.state.level.units.find((u) => u.id === id);
    T.unit = unit;
    const G1 = pool.meshes[1], M4 = G1.matrix.constructor, mat = new M4(), V3 = R.camera.position.constructor;
    // Glow parts of a model without its aimed parts: the baseline count per push.
    const base = {};
    // Wrap pool.push: per beacon / sculk push, which glow instances it added.
    const push0 = pool.push;
    pool.push = function (m, b, pal, pose, scale, tint, aimedOnly) {
      const s1 = this.n[1], model = typeof m === 'string' ? m : m.name;
      push0.call(this, m, b, pal, pose, scale, tint, aimedOnly);
      if (T.cur && (model === 'beacon' || model === 'sculk')) T.cur.push({ model, s1, e1: this.n[1], aim: pose.aim ? pose.aim.clone() : null, seed: pose.seed, aimedOnly: !!aimedOnly });
    };
    T.at = (k, out = new V3()) => { G1.getMatrixAt(k, mat); return out.setFromMatrixPosition(mat); };
    T.inst = (k) => {
      G1.getMatrixAt(k, mat);
      const s = G1.geometry.attributes.iSize, e = mat.elements;
      const zl = Math.hypot(e[8], e[9], e[10]);
      const c = new V3().setFromMatrixPosition(mat), zd = new V3(e[8], e[9], e[10]).normalize();
      const len = s.getZ(k) * zl;
      return { size: [s.getX(k), s.getY(k), s.getZ(k)], c, a: c.clone().addScaledVector(zd, -len / 2), b: c.clone().addScaledVector(zd, len / 2), len, w: s.getX(k) };
    };
    // One push read out: the core (beacon), the laser, the ring bars (sculk).
    T.read = (p) => {
      const out = { model: p.model, n: p.e1 - p.s1, laser: null, core: null, rings: [] };
      for (let k = p.s1; k < p.e1; k++) {
        const s = G1.geometry.attributes.iSize, sx = s.getX(k), sy = s.getY(k), sz = s.getZ(k);
        if (p.model === 'beacon' && Math.abs(sx - 0.24) < 1e-4 && Math.abs(sz - 0.24) < 1e-4) out.core = T.at(k);
        if (p.model === 'beacon' && sx < 0.08 && Math.abs(sx - sy) < 1e-6) out.laser = T.inst(k);
      }
      // Ring bars: the 8 glow instances of a sculk aimed-parts push (ring 0, then ring 1).
      if (p.model === 'sculk' && p.aimedOnly && out.n === 8) {
        for (let r = 0; r < 2; r++) {
          const c = new V3();
          for (let j = 0; j < 4; j++) c.add(T.at(p.s1 + r * 4 + j));
          out.rings.push(c.multiplyScalar(0.25));
        }
      }
      return out;
    };
    T.base = base;
    T.focus = (cells, px = 64, tilt) => {
      const p = new V3();
      for (const c of cells) p.add(R.cellPos(c));
      p.multiplyScalar(1 / cells.length);
      R.focusOn(p, { instant: true, px, up: life.upFor(cells[0]), tilt });
      R.planet.updateMatrixWorld(); R.camera.updateMatrixWorld();
    };
    T.step = (n, dt) => {
      const out = [];
      for (let i = 0; i < n; i++) {
        T.cur = [];
        A.time += dt;
        life.update(dt, { night: R.night });
        const W = R.uniforms.uWork.value;
        // One record per figure: its body push, with the laser / rings / aim of its aimed-parts push.
        const recs = T.cur.filter((p) => !p.aimedOnly).map((p) => ({ ...T.read(p), aim: null, seed: p.seed }));
        for (const p of T.cur.filter((q) => q.aimedOnly)) {
          const r = recs.find((x) => x.seed === p.seed && x.model === p.model), a = T.read(p);
          if (r) { r.laser = a.laser; r.rings = a.rings; r.aim = p.aim; r.aimN = a.n; }
        }
        out.push({ pushes: recs, workN: R.uniforms.uWorkN.value, work: W.map((v) => v.toArray()) });
        T.cur = null;
      }
      return out;
    };
    // The units are held in the sim (fixtures.js hold: the sim runs on between evaluates and would
    // move them). A unit whose block is gone (a lightning strike, W3) gets the closest block within 2
    // as its target (fixture); then step until each stands at its cell, working.
    T.settle = (ids) => {
      const w = K.state._w, G = w.G;
      const us = ids.map(unit);
      for (const u of us) {
        window.__fixture.hold(u);
        if (u.target >= 0 && w.type[u.target]) continue;
        let best = -1, bd = Infinity;
        const x0 = u.pos % G, y0 = ((u.pos / G) | 0) % G, z0 = (u.pos / (G * G)) | 0;
        for (let dz = -2; dz <= 2; dz++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const x = x0 + dx, y = y0 + dy, z = z0 + dz, d = dx * dx + dy * dy + dz * dz;
          if (x < 0 || y < 0 || z < 0 || x >= G || y >= G || z >= G || d >= bd) continue;
          const c = x + G * (y + G * z);
          if (w.type[c] && !M[w.type[c]].liquid) { best = c; bd = d; }
        }
        if (best < 0) throw new Error(`unit ${u.id} has no block near it`);
        u.target = best;
      }
      for (let i = 0; i < 100 && !us.every((u) => { const v = life.units.get(u.id); return v && v.t >= v.dur && v.drop === undefined; }); i++) T.step(1, 0.02);
      T.step(30, 0.02); // pose.work eases in
      for (let i = 0; i < 100 && !us.every((u) => (life.units.get(u.id) || {}).swing >= 0); i++) T.step(1, 0.02); // a habit ends
    };
  });

  // 1. One Beeken and one Sculk on one face, 3-4 cells apart (placeCrew), each on its target.
  const placed = await page.evaluate(({ BEEKEN, SCULK }) => {
    const K = window.__kyoob, T = window.__beam, s = K.state, w = s._w, G = w.G, M = K.MATERIALS, R = K.renderer;
    for (const c of R.ambient.clouds || []) c.gone = 999;
    R.setWeather('clear');
    const toasts = document.getElementById('toasts'); if (toasts) toasts.hidden = true;
    s.persist.shards += 1e9;
    const above = (c) => { const up = K.life.upFor(c); return c + up.x + G * (up.y + G * up.z); };
    // Ground spots only (fixtures.js, as b7-anim): not a tree top, roof or pillar, and no liquid near.
    const ground = window.__fixture.ground;
    const ok = (c) => w.type[c] && !M[w.type[c]].liquid && w.type[above(c)] === 0 && w.reach[above(c)] && ground(c);
    const front = [...w.frontier].filter(ok);
    let pair = null;
    for (const a of front.slice(0, 300)) {
      const pa = R.cellPos(a), ua = K.life.upFor(a);
      const b = front.find((c) => c !== a && K.life.upFor(c).equals(ua) && R.cellPos(c).distanceTo(pa) >= 3 && R.cellPos(c).distanceTo(pa) <= 4);
      if (b !== undefined) { pair = [a, b]; break; }
    }
    if (!pair) return { err: 'no two frontier cells on one face' };
    const b = K.S.placeCrew(s, BEEKEN, above(pair[0])), c = K.S.placeCrew(s, SCULK, above(pair[1]));
    if (!b.ok || !c.ok) return { err: `placeCrew ${b.reason} ${c.reason}` };
    K.drain();
    b.unit.target = pair[0]; c.unit.target = pair[1];
    window.__fixture.hold(b.unit); window.__fixture.hold(c.unit); // the sim runs on between evaluates
    T.beeken = b.unit.id; T.sculk = c.unit.id; T.pair = pair;
    K.pauseRender(true);
    // Baseline glow instances per push (no aim): read from a rest pose.
    const pool = K.life.pool, m4 = new (pool.meshes[0].matrix.constructor)();
    for (const name of ['beacon', 'sculk']) { pool.begin(); pool.push(name, m4, {}, { t: 0, walk: 0, swing: -1, seed: 0 }); T.base[name] = pool.n[1]; }
    T.focus(pair, 84, 0.15);
    T.settle([T.beeken, T.sculk]);
    return { pair, ids: [T.beeken, T.sculk], base: T.base, webgl2: R.gl.capabilities.isWebGL2 };
  }, { BEEKEN, SCULK });
  assert.ok(!placed.err, placed.err);
  assert.ok(placed.webgl2, 'WebGL2 renderer');

  // 2. Working: beam length, rings travel, work-cell uniforms. 1.5 s in 20 ms steps.
  const work = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__beam, R = K.renderer, w = K.state._w;
    T.settle([T.beeken, T.sculk]);
    const steps = T.step(75, 0.02);
    const bu = T.unit(T.beeken), su = T.unit(T.sculk);
    const out = { beam: [], ring: [], marks: [], widths: [] };
    for (const st of steps) {
      const bp = st.pushes.find((p) => p.model === 'beacon'), sp = st.pushes.find((p) => p.model === 'sculk');
      if (bp && bp.laser && bp.core) {
        // Expected: from the core center to where the line core -> target center enters the cube.
        const c = R.cellPos(bu.target), o = bp.core, d = c.clone().sub(o);
        let te = 0;
        for (const a of ['x', 'y', 'z']) if (Math.abs(d[a]) > 1e-6) te = Math.max(te, (c[a] - Math.sign(d[a]) * 0.5 - o[a]) / d[a]);
        const want = d.length() * te;
        const far = bp.laser.b.clone().sub(c);
        out.beam.push({ len: bp.laser.len, want, start: bp.laser.a.distanceTo(o), surf: Math.max(Math.abs(far.x), Math.abs(far.y), Math.abs(far.z)) });
        out.widths.push(bp.laser.w);
      } else out.beam.push(null);
      if (sp && sp.rings.length === 2 && sp.aim) {
        out.ring.push(sp.rings.map((r) => r.toArray()).concat([sp.aim.toArray()]));
      } else out.ring.push(null);
      const find = (cell, kind) => { const p = R.cellPos(cell); return st.work.slice(0, st.workN).some((v) => Math.abs(v[0] - p.x) < 1e-4 && Math.abs(v[1] - p.y) < 1e-4 && Math.abs(v[2] - p.z) < 1e-4 && Math.floor(v[3]) === kind && v[3] - kind > 0); };
      out.marks.push({ n: st.workN, glow: find(bu.target, 2), drain: find(su.target, 1), drainK: (st.work.slice(0, st.workN).find((v) => Math.floor(v[3]) === 1) || [0, 0, 0, 1])[3] - 1 });
    }
    const hp = 1 - w.hp[su.target] / w.orig.hp[su.target];
    return { ...out, hp };
  });
  const beams = work.beam.filter(Boolean);
  assert.ok(beams.length >= 70, `beam drawn while working (${beams.length}/75)`);
  for (const b of beams) {
    assert.ok(Math.abs(b.len - b.want) <= 0.05 * b.want, `beam length ${b.len.toFixed(3)} vs distance ${b.want.toFixed(3)}`);
    assert.ok(b.start < 0.02, `beam starts at the core (${b.start.toFixed(3)})`);
    assert.ok(Math.abs(b.surf - 0.5) < 0.03, `beam ends on the target block's surface (${b.surf.toFixed(3)})`);
  }
  assert.ok(Math.max(...work.widths) - Math.min(...work.widths) > 0.01, 'the beam pulses');
  // Rings: each ring center gets closer to the block (the aim point) from frame to frame, except
  // where it wraps back to the body.
  const rs = work.ring.filter(Boolean);
  assert.ok(rs.length >= 70, `rings drawn while working (${rs.length}/75)`);
  const aim = rs[0][2];
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const dist = (r) => Math.hypot(...sub(r, aim)); // distance from the ring center to the block
  let fwd = 0, back = 0;
  for (let i = 1; i < rs.length; i++) for (const r of [0, 1]) {
    const d0 = dist(rs[i - 1][r]), d1 = dist(rs[i][r]);
    if (d1 < d0 - 1e-5) fwd++; else if (d1 > d0 + 0.05) back++; // back: wrapped to the body again
  }
  const ds = rs.map((x) => dist(x[0]));
  const travel = Math.max(...ds) - Math.min(...ds);
  assert.ok(fwd > 2 * (rs.length - 1) * 0.85, `rings travel toward the block (${fwd} forward steps)`);
  assert.ok(back >= 2 && back <= 6, `rings start again at the body each cycle (${back})`);
  // A ring shows from 1/8 to 7/8 of the way (it opens and closes at the ends): it covers 3/4 of it.
  assert.ok(Math.max(...ds) > 0.2 && travel > 0.6 * Math.max(...ds), `rings cover the way to the block (${travel.toFixed(2)} of ${Math.max(...ds).toFixed(2)})`);
  const ringGap = Math.abs(dist(rs[10][0]) - dist(rs[10][1]));
  assert.ok(ringGap > 0.1, `the 2 rings are apart (${ringGap.toFixed(2)})`);
  // Work cells: both marked while working, the drain mark from the block's hp.
  assert.ok(work.marks.every((m) => m.glow && m.drain && m.n === 2), `work cells marked while working ${JSON.stringify(work.marks.slice(-1))}`);
  // Drain strength at two hp levels of the sculk's block (fixture: hp set by hand, restored after).
  const drain = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__beam, R = K.renderer, w = K.state._w;
    T.settle([T.beeken, T.sculk]);
    const t = T.unit(T.sculk).target, hp0 = w.hp[t], out = [];
    for (const left of [0.8, 0.3]) {
      w.hp[t] = w.orig.hp[t] * left;
      T.step(2, 0.02);
      const v = R.uniforms.uWork.value.slice(0, R.uniforms.uWorkN.value).find((x) => Math.floor(x.w) === 1);
      out.push({ spent: 1 - left, k: v ? v.w - 1 : -1, work: K.life.units.get(T.sculk).work });
    }
    w.hp[t] = hp0;
    return out;
  });
  for (const d of drain) assert.ok(Math.abs(d.k - (0.1 + 0.9 * d.spent) * d.work) < 0.02, `drain strength follows the block's hp ${JSON.stringify(d)}`);
  assert.ok(drain[1].k > drain[0].k + 0.3, `the block darkens as it is drained (${drain[0].k.toFixed(3)} -> ${drain[1].k.toFixed(3)})`);
  const dk = drain[1].k;

  // Screenshot: settle, step to rings mid-way, draw one frame.
  await page.evaluate(() => {
    const K = window.__kyoob, T = window.__beam, R = K.renderer;
    T.settle([T.beeken, T.sculk]);
    T.focus(T.pair, 0, 0.6);
    for (let i = 0; i < 60; i++) { const v = K.life.units.get(T.sculk); T.step(1, 0.02); if (v && Math.abs(v.ringT - 0.3) < 0.02) break; }
    R.frame(0.0001);
  });
  await page.screenshot({ path: `${OUT}/b7-beam.png` });

  // 3. Reduce motion: still beam, no rings, the drain mark stays.
  const rm = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__beam;
    T.focus(T.pair, 84, 0.15);
    T.settle([T.beeken, T.sculk]);
    K.ui.h.setting('reduceMotion', true);
    const s = T.step(40, 0.02);
    K.ui.h.setting('reduceMotion', false);
    const lasers = s.map((st) => st.pushes.find((p) => p.model === 'beacon')?.laser).filter(Boolean);
    const sc = s.map((st) => st.pushes.find((p) => p.model === 'sculk')).filter(Boolean);
    return { beams: lasers.length, widths: [...new Set(lasers.map((l) => l.w.toFixed(6)))], rings: sc.filter((p) => p.rings.length).length, drain: s.every((st) => st.work.slice(0, st.workN).some((v) => Math.floor(v[3]) === 1)), n: s.length };
  });
  assert.equal(rm.beams, rm.n, 'reduce motion: the beam still shows');
  assert.equal(rm.widths.length, 1, `reduce motion: no pulse (${rm.widths})`);
  assert.equal(rm.rings, 0, 'reduce motion: no traveling rings');
  assert.ok(rm.drain, 'reduce motion: the drain tint stays');

  // 4. Off screen: the camera close up on a cell of another face: no beam, no rings.
  const off = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__beam, R = K.renderer, w = K.state._w, life = K.life;
    T.settle([T.beeken, T.sculk]);
    const ub = life.upFor(T.pair[0]);
    const far = [...w.frontier].find((c) => life.upFor(c).dot(ub) < -0.5);
    T.focus([far], 84);
    const s = T.step(5, 0.02);
    const r = s.map((st) => st.pushes.map((p) => ({ model: p.model, laser: !!p.laser, rings: p.rings.length, aim: !!p.aim })));
    T.focus(T.pair, 84, 0.15);
    return { r, shown: s.map((st) => st.pushes.find((p) => p.model === 'beacon')).filter(Boolean).length };
  });
  assert.ok(off.shown > 0, 'the beeken is still drawn');
  assert.ok(off.r.every((ps) => ps.every((p) => !p.laser && !p.aim && (p.model !== 'sculk' || !p.rings))), `off screen: no beam, no rings ${JSON.stringify(off.r[0])}`);

  // 5. The work ends (no target: fixture, restored after): marks cleared; a new world clears them too.
  const clear = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__beam, R = K.renderer;
    T.settle([T.beeken, T.sculk]);
    const before = R.uniforms.uWorkN.value;
    const ub = T.unit(T.beeken), us = T.unit(T.sculk), tb = ub.target, ts = us.target;
    ub.target = -1; us.target = -1;
    const s = T.step(3, 0.02);
    const after = { n: R.uniforms.uWorkN.value, zero: R.uniforms.uWork.value.every((v) => v.x === 0 && v.y === 0 && v.z === 0 && v.w === 0), beams: s[2].pushes.filter((p) => p.laser).length };
    ub.target = tb; us.target = ts;
    T.settle([T.beeken, T.sculk]);
    const again = R.uniforms.uWorkN.value;
    R.setWorld(K.state); // a world change (same state: rebuilds the planet view)
    const world = { n: R.uniforms.uWorkN.value, zero: R.uniforms.uWork.value.every((v) => v.w === 0) };
    R.frame(0.0001); // the block shader draws with 0 marks
    return { before, after, again, world };
  });
  assert.equal(clear.before, 2, `two cells marked while working ${JSON.stringify(clear)}`);
  assert.deepEqual(clear.after, { n: 0, zero: true, beams: 0 }, 'work ended: marks cleared, no beam');
  assert.equal(clear.again, 2, 'marked again when the work resumes');
  assert.deepEqual(clear.world, { n: 0, zero: true }, 'world change: marks cleared');

  // 6. 50 working Beekens on one face (around the first pair), camera out to see them: at most 40
  // beams, and the drawn ones are the closest to the camera.
  const many = await page.evaluate(({ BEEKEN }) => {
    const K = window.__kyoob, T = window.__beam, s = K.state, w = s._w, G = w.G, M = K.MATERIALS, R = K.renderer, A = R.ambient, life = K.life;
    const above = (c) => { const up = life.upFor(c); return c + up.x + G * (up.y + G * up.z); };
    const ub = life.upFor(T.pair[0]), p0 = R.cellPos(T.pair[0]);
    const taken = new Set(s.level.units.map((u) => u.pos));
    const spots = [...w.frontier].filter((c) => w.type[c] && !M[w.type[c]].liquid && life.upFor(c).equals(ub) && w.type[above(c)] === 0 && w.reach[above(c)] && !taken.has(above(c)) && window.__fixture.ground(c))
      .sort((a, b) => R.cellPos(a).distanceTo(p0) - R.cellPos(b).distanceTo(p0)).slice(0, 50);
    const ids = [];
    const why = {};
    for (const c of spots) {
      s.persist.shards = Math.max(s.persist.shards, K.S.crewCost(s, BEEKEN) * 2); // fixture: the cost grows with each one
      const r = K.S.placeCrew(s, BEEKEN, above(c));
      if (r.ok) { r.unit.target = c; window.__fixture.hold(r.unit); ids.push(r.unit.id); } else why[r.reason] = (why[r.reason] || 0) + 1;
    }
    K.drain();
    T.focus(spots.slice(0, 20), 18, 0.2);
    T.manyIds = [...ids, T.beeken, T.sculk];
    T.settle(T.manyIds);
    const st = T.step(3, 0.02);
    const last = st[2];
    const cam = R.planet.worldToLocal(R.camera.getWorldPosition(R.camera.position.clone()));
    const bs = last.pushes.filter((p) => p.model === 'beacon');
    // Eligible: working, aim on screen and on a face toward the camera (all on this face).
    // Distance to the camera of each unit's target block (the unit found by its pose seed).
    const bySeed = new Map([...ids, T.beeken].map((id) => [life.units.get(id).seed, T.unit(id)]));
    const rows = bs.map((p) => ({ beam: !!p.laser, d: R.cellPos(bySeed.get(p.seed).target).distanceTo(cam) }));
    const working = [...ids, T.beeken].filter((id) => { const u = T.unit(id), v = life.units.get(id); return u.target >= 0 && w.type[u.target] && v && v.swing >= 0 && A._onScreen(R.cellPos(u.target)); }).length;
    const drawn = rows.filter((r) => r.beam);
    const maxDrawn = Math.max(...drawn.map((r) => r.d)), minHidden = Math.min(...rows.filter((r) => !r.beam).map((r) => r.d));
    let meshes = 0; R.scene.traverse((o) => { if (o.name === 'kyoobParts' || o.name === 'kyoobGlow') meshes++; });
    return { spots: spots.length, why, placed: ids.length, beacons: bs.length, beams: drawn.length, working, maxDrawn, minHidden, meshes, perFrame: st.map((x) => x.pushes.filter((p) => p.laser).length) };
  }, { BEEKEN });
  assert.ok(many.placed >= 45 && many.working > AIM_MAX, `enough Beekens at work on screen (${JSON.stringify(many)})`);
  assert.ok(many.perFrame.every((n) => n <= AIM_MAX), `at most ${AIM_MAX} beams in every frame (${many.perFrame})`);
  assert.equal(many.beams, AIM_MAX, `${AIM_MAX} beams drawn (${JSON.stringify(many)})`);
  assert.ok(many.maxDrawn <= many.minHidden + 1e-6, `the ones with the closest targets have the beams (${many.maxDrawn.toFixed(2)} <= ${many.minHidden.toFixed(2)})`);
  assert.equal(many.meshes, 2, 'the model pool is still two instanced meshes');

  // 7. The camera zooms out 5% a frame for 10 frames (> 40 beams and > 16 marked cells eligible):
  // 40 beams and 16 work cells stay shown in every frame (chosen from each frame's own distances).
  const zoom = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__beam, R = K.renderer, life = K.life, w = K.state._w, A = R.ambient;
    const out = [];
    T.focus(T.pair, 18, 0.2);
    T.settle(T.manyIds);
    for (let i = 0; i < 10; i++) {
      R.dist *= 1.05; R._placeCamera(); R.camera.updateMatrixWorld();
      const st = T.step(1, 0.02)[0];
      const marked = [...life.units.keys()].filter((id) => { const u = T.unit(id), v = life.units.get(id); return u && (u.type === 4 || u.type === 5) && u.target >= 0 && w.type[u.target] && v.swing >= 0 && A._onScreen(R.cellPos(u.target)); }).length;
      out.push({ beams: st.pushes.filter((p) => p.laser).length, marks: st.workN, eligible: marked, dist: +R.dist.toFixed(2) });
    }
    return out;
  });
  assert.ok(zoom.every((z) => z.eligible > 41), `more than 40 beams and 16 marks eligible while zooming ${JSON.stringify(zoom)}`);
  assert.ok(zoom.every((z) => z.beams === AIM_MAX && z.marks === 16), `zoom out: 40 beams and 16 marks in every frame ${JSON.stringify(zoom)}`);

  await page.evaluate(() => window.__kyoob.pauseRender(false));
  await page.waitForTimeout(300);
  assert.equal(errors.length, 0, `console errors: ${errors.join(' | ')}`);
  console.log('ok   b7-beam', JSON.stringify({ beams: beams.length, len: beams.slice(-1)[0], rings: rs.length, fwd, back, travel: +travel.toFixed(2), way: +Math.max(...ds).toFixed(2), drainK: +dk.toFixed(3), rm, many: { placed: many.placed, working: many.working, beams: many.beams, perFrame: many.perFrame }, zoom: zoom.map((z) => [z.beams, z.marks]) }));
} catch (e) { fail = e; console.log('FAIL b7-beam:', e.message); }
await browser.close();
server.close();
if (fail) process.exit(1);
