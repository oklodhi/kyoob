// A1 (design-r7 item 2, Goalem and Drill rows): crew hit animations. Visual only. Checks, with one
// working Iron Goalem and one working Minecrate Drill placed by the real sim (placeCrew):
//  - the Goalem's two fists alternate: read from the rendered instance matrices (arm angle about the
//    shoulder, relative to the body), the two arms are half a swing apart
//    (((aL + 2.2) / 2)^2 + ((aR + 2.2) / 2)^2 = 1 for the |sin| swing) and differ;
//  - the drill spins faster while working than at rest (rendered drill angle == pose.spin);
//  - one fist lands (a dust puff) per sim hit, at the unit's real sim rate (also with a Haste
//    potion), ±1 over the window; sparks from the drill; all in the pooled ambient fx ring, within
//    the per-second cap (also under a flood), none off screen, none with reduce motion;
//  - L4 soft bursts keep their slots while crews work (work effects take free slots only);
//  - the fx points are in the one ambient Points buffer, and the model pool draw calls do not grow.
// The render loop is paused and the life layer is stepped by hand inside one evaluate (the sim does
// not move meanwhile), so the numbers do not depend on the slow software renderer. The sim runs on
// between evaluates: a unit caught between two targets then gets a block next to it as its target
// (test fixture, as the sim would pick), so each check sees both units working.
// Screenshot (both figures mid-work, taken right after placement): /tmp/engB/b7-anim.png.
// Usage: node test/browser/b7-anim.js
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';
import { CREW, GAME } from '../../src/content.js';

const OUT = '/tmp/engB';
const CAP = 16; // ambient.js WORK_FX_PER_SEC
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
try {
  const { page, errors } = await open(browser, url + '/', PHONE);
  // Keep the game out of ambient mode (2 min without input): it turns the planet and the camera,
  // which would move the units off screen between the steps of this test.
  await page.evaluate(() => { const K = window.__kyoob; K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000); });

  // Helpers in the page: camera on both units, hand stepping, rendered angles from the pool.
  await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer, A = R.ambient, life = K.life, pool = life.pool, M = K.MATERIALS;
    const T = window.__anim = { ids: null };
    const unit = (id) => K.state.level.units.find((u) => u.id === id);
    T.focus = () => {
      if (R.ambientMode) throw new Error('ambient mode is on');
      const g = unit(T.ids.goalem), d = unit(T.ids.drill);
      const p = R.cellPos(g.pos).add(R.cellPos(d.pos)).multiplyScalar(0.5);
      R.focusOn(p, { instant: true, px: T.px || 64, up: life.upFor(g.pos), tilt: T.tilt });
      // No frame is drawn while paused: bring the matrices that the on-screen test reads up to date.
      R.planet.updateMatrixWorld(); R.camera.updateMatrixWorld();
    };
    const M4 = pool.meshes[0].matrix.constructor, a = new M4(), b = new M4();
    const near = (x, y) => Math.abs(x - y) < 1e-4;
    // Instance index of the part with this size inside [start, end) of the lit mesh.
    const find = (start, end, size, nth = 0) => {
      const s = pool.meshes[0].geometry.attributes.iSize;
      for (let k = start; k < end; k++) if (near(s.getX(k), size[0]) && near(s.getY(k), size[1]) && near(s.getZ(k), size[2]) && nth-- === 0) return k;
      return -1;
    };
    // Rotation of part k relative to the body instance kb: x angle (arms) or z angle (drill).
    const rel = (k, kb) => {
      pool.meshes[0].getMatrixAt(kb, a); pool.meshes[0].getMatrixAt(k, b);
      const e = a.invert().multiply(b).elements;
      return { x: Math.atan2(e[6], e[5]), z: Math.atan2(e[1], e[0]) };
    };
    // Wrap pool.push: after each goalem / cart push, read its arm and drill angles.
    const push0 = pool.push;
    pool.push = function (m, base, pal, pose, ...rest) {
      const start = this.n[0], model = typeof m === 'string' ? m : m.name;
      push0.call(this, m, base, pal, pose, ...rest);
      if (model === 'goalem') {
        const kb = find(start, this.n[0], [0.56, 0.4, 0.3]);
        const kl = find(start, this.n[0], [0.14, 0.52, 0.14], 0), kr = find(start, this.n[0], [0.14, 0.52, 0.14], 1);
        T.cur.goalem = { l: rel(kl, kb).x, r: rel(kr, kb).x, swing: pose.swing };
      } else if (model === 'cart') {
        const kb = find(start, this.n[0], [0.44, 0.24, 0.5]), kd = find(start, this.n[0], [0.22, 0.22, 0.08]);
        T.cur.cart = { z: rel(kd, kb).z, spin: pose.spin, work: pose.work };
      }
    };
    // Step life (and the ambient clock, which the per-second fx window uses) by hand.
    T.step = (n, dt) => {
      const out = [];
      for (let i = 0; i < n; i++) {
        T.cur = {};
        A.time += dt; A._stepSoftFx(dt);
        life.update(dt, { night: R.night });
        out.push({ ...T.cur, t: life.time, fx: { ...A.workCount }, win: A.workWinN, winT: A.workWin, live: Array.from(A.fx.kind).filter((k) => k === 4 || k === 5).length, liveD: Array.from(A.fx.kind).filter((k) => k === 4).length, liveS: Array.from(A.fx.kind).filter((k) => k === 5).length });
      }
      return out;
    };
    T.unit = unit;
    // Inside one evaluate the sim stands still. A unit between two targets (walking, or its block
    // just broke) gets a diggable block next to it as its target (fixture). Then the camera turns on
    // both and the view is stepped until both figures stand at their cell, working.
    T.settle = () => {
      const w = K.state._w, G = w.G;
      const us = [unit(T.ids.goalem), unit(T.ids.drill)];
      for (const u of us) {
        if (u.target >= 0 && w.type[u.target] && u.travel <= 0) continue;
        const near = [1, -1, G, -G, G * G, -G * G].map((k) => u.pos + k).filter((c) => w.type[c] && !M[w.type[c]].liquid);
        if (!near.length) throw new Error(`unit ${u.id} has no block next to it`);
        u.target = near[0]; u.travel = 0;
      }
      T.focus();
      for (let i = 0; i < 100 && !us.every((u) => { const v = life.units.get(u.id); return v && v.t >= v.dur && v.drop === undefined; }); i++) T.step(1, 0.02);
      T.step(30, 0.02); // the drill spins up
      A.workWin = -1e9; A.workWinN = 0;
    };
  });

  // 1. Place a Goalem (type 1) and a Drill (type 2) on the same face, 3-4 cells apart, through the
  // real sim (placeCrew), each on a block that becomes its target. In the same evaluate: pause the
  // render, step to a moment where a fist is down and points are live, draw one frame. The paused
  // canvas keeps that frame for the slow screenshot.
  const shot = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__anim, s = K.state, w = s._w, G = w.G, M = K.MATERIALS, R = K.renderer, A = R.ambient;
    for (const c of A.clouds || []) c.gone = 999;
    R.setWeather('clear');
    const toasts = document.getElementById('toasts'); if (toasts) toasts.hidden = true; // the notices would cover the figures
    s.persist.shards += 1e7;
    const above = (c) => { const up = K.life.upFor(c); return c + up.x + G * (up.y + G * up.z); };
    // Ground spots only. The first frontier cells are often a tree top, a roof or a pillar (under 30
    // of the 125 cells within 2 solid): a unit there digs through it and is left in the air with no
    // block next to it (settle threw). Also no liquid within 4: a dug cell next to water fills (L2).
    const around = (c, r, f) => { const x0 = c % G, y0 = ((c / G) | 0) % G, z0 = (c / (G * G)) | 0; let n = 0; for (let dz = -r; dz <= r; dz++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const x = x0 + dx, y = y0 + dy, z = z0 + dz; if (x < 0 || y < 0 || z < 0 || x >= G || y >= G || z >= G) continue; if (f(w.type[x + G * (y + G * z)])) n++; } return n; };
    const ground = (c) => around(c, 2, (t) => t && !M[t].liquid) >= 50 && around(c, 4, (t) => t && M[t].liquid) === 0;
    const ok = (c) => w.type[c] && !M[w.type[c]].liquid && w.type[above(c)] === 0 && w.reach[above(c)] && ground(c);
    const front = [...w.frontier].filter(ok);
    let pair = null;
    for (const a of front.slice(0, 300)) {
      const pa = R.cellPos(a), ua = K.life.upFor(a);
      const b = front.find((c) => c !== a && K.life.upFor(c).equals(ua) && R.cellPos(c).distanceTo(pa) >= 3 && R.cellPos(c).distanceTo(pa) <= 4);
      if (b !== undefined) { pair = [a, b]; break; }
    }
    if (!pair) return { err: 'no two frontier cells on one face' };
    const g = K.S.placeCrew(s, 1, above(pair[0])), d = K.S.placeCrew(s, 2, above(pair[1]));
    if (!g.ok || !d.ok) return { err: `placeCrew ${g.reason} ${d.reason}` };
    K.drain();
    g.unit.target = pair[0]; d.unit.target = pair[1];
    T.ids = { goalem: g.unit.id, drill: d.unit.id };
    K.pauseRender(true);
    T.px = 84; T.tilt = 0.15; // nearly straight down: one figure does not hide the other
    T.settle();
    T.px = 0; T.tilt = undefined;
    let st = null, i = 0;
    for (; i < 300; i++) {
      st = T.step(1, 0.02)[0];
      if (i > 10 && st.goalem && st.goalem.swing >= 0 && (st.goalem.l > -0.6 || st.goalem.r > -0.6) && st.liveD >= 3 && st.liveS >= 3 && st.cart && st.cart.work > 0.9) break;
    }
    R.frame(0.0001);
    const o = A.FX0; let vis = 0;
    for (let k = 0; k < A.fx.kind.length; k++) if ((A.fx.kind[k] === 4 || A.fx.kind[k] === 5) && A.size[o + k] > 0 && A.col[(o + k) * 4 + 3] > 0) vis++;
    return { vis, liveD: st.liveD, liveS: st.liveS, inBuffer: A.points.geometry.getAttribute('position').count === A.N, i, apart: +R.cellPos(g.unit.pos).distanceTo(R.cellPos(d.unit.pos)).toFixed(2) };
  });
  assert.ok(!shot.err, shot.err);
  assert.ok(shot.vis > 0 && shot.liveD > 0 && shot.liveS > 0 && shot.inBuffer, `dust / spark points drawn in the one ambient Points buffer (${JSON.stringify(shot)})`);
  assert.ok(shot.apart >= 3, `both figures apart in the screenshot (${shot.apart})`);
  await page.screenshot({ path: `${OUT}/b7-anim.png` });
  const placed = await page.evaluate(() => window.__anim.ids);

  // 2. Working: 3 s of life time in 20 ms steps.
  // crewRate: the sim's own effects for the goalem now (potions × companion buffs), as stepCrew uses.
  const runWork = () => page.evaluate((ids) => {
    const T = window.__anim, K = window.__kyoob;
    T.settle();
    T.step(60, 0.02); // over 1 s: the view has read the unit's current sim rate
    const crewRate = K.S.effects(K.state, T.unit(ids.goalem)).crewRate;
    return { crewRate, s: T.step(150, 0.02) };
  }, placed);
  // One fist lands (one dust puff) per sim hit: sim hits = hitsPerSec × crewHitsPerSec × crewRate,
  // capped at 3 a second like every swing. ±1 for where the window starts in the swing.
  const goalemType = CREW.types.findIndex((c) => c.id === 'goalem');
  const checkCadence = (r, label) => {
    const w0 = r.s[0], w1 = r.s[r.s.length - 1], secs = w1.t - w0.t;
    const hits = Math.min(3, CREW.types[goalemType].hitsPerSec * GAME.crewHitsPerSec * r.crewRate) * secs;
    const puffs = w1.fx.dust - w0.fx.dust;
    assert.equal(w1.fx.skipped, w0.fx.skipped, `${label}: no puff skipped ${JSON.stringify([w0.fx, w1.fx])}`);
    assert.ok(Math.abs(puffs - hits) <= 1, `${label}: dust puffs ${puffs} match the sim hits ${hits.toFixed(2)} over ${secs.toFixed(2)} s (crewRate ${r.crewRate})`);
    return { puffs, hits: +hits.toFixed(2) };
  };
  const workR = await runWork();
  const work = workR.s;
  const cadence = checkCadence(workR, 'no buff');
  // Fists alternate (rendered): every sample has both arms, half a swing apart.
  const gs = work.filter((x) => x.goalem && x.goalem.swing >= 0).map((x) => x.goalem);
  assert.ok(gs.length > 140, `goalem worked in the samples (${gs.length})`);
  let apart = 0;
  for (const g of gs) {
    const ql = (g.l + 2.2) / 2, qr = (g.r + 2.2) / 2;
    assert.ok(Math.abs(ql * ql + qr * qr - 1) < 0.02, `arms half a swing apart: l ${g.l.toFixed(3)} r ${g.r.toFixed(3)}`);
    if (Math.abs(g.l - g.r) > 0.5) apart++;
  }
  assert.ok(apart > gs.length * 0.5, `the arms differ most of the time (${apart}/${gs.length})`);
  // Each arm reaches the bottom (hit) and the top in turn.
  const lowL = gs.filter((g) => g.l > -0.35).length, lowR = gs.filter((g) => g.r > -0.35).length;
  assert.ok(lowL > 0 && lowR > 0 && gs.every((g) => !(g.l > -0.35 && g.r > -0.35)), `fists land in turn (L ${lowL}, R ${lowR})`);
  // Drill: rendered angle follows pose.spin; working rate.
  const cs = work.filter((x) => x.cart).map((x) => ({ ...x.cart, t: x.t }));
  const wrap = (d) => Math.atan2(Math.sin(d), Math.cos(d));
  for (const c of cs) assert.ok(Math.abs(wrap(c.z - c.spin)) < 1e-3, `drill drawn at pose.spin (${c.z} vs ${c.spin})`);
  const rate = (xs) => { let a = 0; for (let i = 1; i < xs.length; i++) a += wrap(xs[i].spin - xs[i - 1].spin); return a / (xs[xs.length - 1].t - xs[0].t); };
  const workRate = rate(cs.slice(-50));
  // Effects while working: dust puffs (one per fist hit) and sparks, within the cap in every window.
  const f0 = work[0].fx, f1 = work[work.length - 1].fx;
  const dust = f1.dust - f0.dust, spark = f1.spark - f0.spark;
  assert.equal(f1.skipped, f0.skipped, `both units on screen: no effect skipped ${JSON.stringify({ f0, f1 })}`);
  assert.ok(spark >= 8 && spark <= 13, `drill spark sprays over 3 s (${spark})`);
  assert.ok(work.every((x) => x.win <= CAP), 'per-second cap holds while working');
  assert.ok(Math.max(...work.map((x) => x.live)) > 0, 'dust / spark points live in the fx ring');

  // A Haste potion (crewRate × 1.5, fixture: removed after): the fists follow the faster sim rate.
  await page.evaluate(() => { const K = window.__kyoob; K.S.applyPotion(K.state, 'haste', 600); });
  const hasteR = await runWork();
  await page.evaluate(() => { const L = window.__kyoob.state.level; L.potions = L.potions.filter((p) => p.kind !== 'haste'); });
  assert.ok(hasteR.crewRate > workR.crewRate * 1.4, `haste raised the sim rate (${workR.crewRate} -> ${hasteR.crewRate})`);
  const haste = checkCadence(hasteR, 'haste');
  assert.ok(haste.puffs > cadence.puffs, `more puffs with haste (${cadence.puffs} -> ${haste.puffs})`);

  // L4 bursts keep their slots: a leaf burst, then 2 working crews (and a flood of work effects at
  // the per-second cap) for the burst's whole lifetime: every burst slot lives its full life.
  const guard = await page.evaluate((ids) => {
    const K = window.__kyoob, T = window.__anim, R = K.renderer, A = R.ambient, F = A.fx;
    T.settle();
    A.clearSoftFx(); A._stepSoftFx(0.001);
    const u = T.unit(ids.goalem), p = R.cellPos(u.pos), up = K.life.upFor(u.pos);
    A.fxWin = -1e9; A.fxWinN = 0;
    if (!A.softBurst(p, 'leaves')) return { err: 'no leaf burst' };
    const slots = [];
    for (let i = 0; i < F.kind.length; i++) if (F.kind[i] === 1) slots.push({ i, life: F.life[i] });
    const longest = Math.max(...slots.map((x) => x.life));
    const c0 = { ...A.workCount };
    let t = 0, lost = 0, work = 0;
    while (t < longest + 0.05) {
      const st = T.step(1, 0.02)[0];
      for (let k = 0; k < 4; k++) A.workFx(k % 2 ? 'spark' : 'dust', p, up, 'stone');
      t += 0.02;
      if (st.goalem && st.goalem.swing >= 0 && st.cart && st.cart.work > 0.5) work++;
      for (const x of slots) if (t < x.life - 0.021 && (F.kind[x.i] !== 1 || Math.abs(F.t[x.i] - t) > 1e-3)) lost++;
    }
    const end = slots.filter((x) => F.kind[x.i] === 1).length;
    return { n: slots.length, longest, lost, end, work, steps: Math.round(t / 0.02), started: (A.workCount.dust + A.workCount.spark) - (c0.dust + c0.spark), full: A.workCount.full - c0.full };
  }, placed);
  assert.ok(!guard.err, guard.err);
  assert.ok(guard.n >= 6 && guard.longest >= 1, `leaf burst started (${JSON.stringify(guard)})`);
  assert.ok(guard.work >= guard.steps - 2, `both crews worked throughout (${guard.work}/${guard.steps})`);
  assert.ok(guard.started > 16, `work effects ran meanwhile (${guard.started})`);
  assert.equal(guard.lost, 0, `no burst slot taken before its life ended ${JSON.stringify(guard)}`);
  assert.equal(guard.end, 0, 'burst slots free after their lifetime');

  // 3. Idle drill: no target (fixture only, restored after), the spin eases down to the slow rate.
  const idle = await page.evaluate((ids) => {
    const T = window.__anim;
    T.settle();
    const u = T.unit(ids.drill), tg = u.target;
    u.target = -1;
    T.step(60, 0.02); // ease out
    const s = T.step(50, 0.02);
    u.target = tg;
    return s.map((x) => ({ ...x.cart, t: x.t, fx: x.fx }));
  }, placed);
  const idleRate = rate(idle);
  assert.ok(idle.every((c) => c.work < 0.05), 'idle: pose.work eased to 0');
  assert.equal(idle[idle.length - 1].fx.spark, idle[0].fx.spark, 'idle: no sparks');
  assert.ok(workRate > 20 && idleRate > 0.5 && idleRate < 3, `spin rates: work ${workRate.toFixed(2)}, idle ${idleRate.toFixed(2)} rad/s`);
  assert.ok(workRate > idleRate * 5, 'the drill spins much faster while working');

  // 4. Caps: a flood of 60 effects in one window starts at most CAP; off screen starts none.
  const cap = await page.evaluate((ids) => {
    const K = window.__kyoob, R = K.renderer, A = R.ambient, T = window.__anim;
    T.settle(); // the camera on both units: p below is on screen
    const u = T.unit(ids.goalem), p = R.cellPos(u.pos), up = K.life.upFor(u.pos);
    A.workWin = -1e9; A.workWinN = 0;
    A.clearSoftFx(); A._stepSoftFx(0.001); // an empty ring: 16 sprays of 4 points stay under the busy-ring guard
    const s0 = { ...A.workCount };
    let started = 0; for (let k = 0; k < 60; k++) if (A.workFx('spark', p, up)) started++;
    A.workWin = -1e9; A.workWinN = 0;
    const far = [...K.state._w.frontier].find((i) => !A._onScreen(R.cellPos(i)));
    const offShown = far === undefined ? null : A.workFx('dust', R.cellPos(far), K.life.upFor(far), 'stone');
    return { started, skipped: A.workCount.skipped - s0.skipped, offShown, bad: A.workFx('nope', p, up) };
  }, placed);
  assert.equal(cap.started, CAP, `flood: ${CAP} effects a second (${cap.started})`);
  assert.equal(cap.offShown, false, 'off screen: no effect');
  assert.equal(cap.bad, false, 'unknown kind: no effect');

  // 5. Reduce motion: the fists and drill still move, no particles.
  const rm = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__anim, A = K.renderer.ambient;
    T.settle();
    K.ui.h.setting('reduceMotion', true);
    A.clearSoftFx(); A._stepSoftFx(0.01);
    A.workWin = -1e9; A.workWinN = 0;
    const s = T.step(100, 0.02);
    K.ui.h.setting('reduceMotion', false);
    return { d: s[s.length - 1].fx.dust - s[0].fx.dust, sp: s[s.length - 1].fx.spark - s[0].fx.spark, live: Math.max(...s.map((x) => x.live)), moved: new Set(s.map((x) => x.goalem && x.goalem.swing >= 0 && x.goalem.r.toFixed(2))).size };
  });
  assert.deepEqual({ d: rm.d, sp: rm.sp, live: rm.live }, { d: 0, sp: 0, live: 0 }, `reduce motion: no particles ${JSON.stringify(rm)}`);
  assert.ok(rm.moved > 5, 'reduce motion: the arms still move');

  // Model pool: still exactly two instanced meshes (lit + glow) for every figure.
  const meshes = await page.evaluate(() => { let n = 0; window.__kyoob.renderer.scene.traverse((o) => { if (o.name === 'kyoobParts' || o.name === 'kyoobGlow') n++; }); return n; });
  assert.equal(meshes, 2, 'the model pool is still two instanced meshes');
  await page.evaluate(() => window.__kyoob.pauseRender(false));
  assert.equal(errors.length, 0, `console errors: ${errors.join(' | ')}`);
  console.log('ok   b7-anim', JSON.stringify({ cadence, haste, guard, samples: gs.length, apart, lowL, lowR, workRate: +workRate.toFixed(2), idleRate: +idleRate.toFixed(2), dust, spark, cap, rm, shotFx: shot.vis }));
} catch (e) { fail = e; console.log('FAIL b7-anim:', e.message); }
await browser.close();
server.close();
if (fail) process.exit(1);
