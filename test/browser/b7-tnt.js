// A2 (design-r7 item 2, TNTeam row): TNT blasts. Visual checks with one TNTeam placed by the real
// sim (placeCrew), the sim stepped by hand (S.step + drain, 0.25 s like the page) and the life layer
// stepped by hand inside one evaluate (the render loop is paused), so the numbers do not depend on
// the slow software renderer:
//  - TNTeam has no swing: it drops a lit TNT (the pooled tntCharge figure) on its target and steps
//    back; the sim's blast event blows it up: one flash point and chips start in the ambient fx ring;
//  - the FX cap: at most 4 full blasts (flash + ≤ 12 chips) a second on the planet, then 3 chips
//    only; the A1 rule: free slots only (an L4 burst keeps its slots) and none while the ring is over
//    half full; none off screen;
//  - reduce motion: chips, no flash;
//  - 0 lights added, the model pool is still 2 instanced meshes, the fx points are in the one ambient
//    Points buffer, and a frame with a blast and a charge has the same draw calls as one without.
// Screenshot (the blast's flash and chips, the TNTeam stepped back): /tmp/engB/b7-tnt.png.
// Usage: node test/browser/b7-tnt.js
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';
import { MAT_COLORS } from '../../src/data.js';

const OUT = '/tmp/engB';
const FULL = 4, CHIPS = 12, SMALL = 3; // ambient.js BLAST_FULL_PER_SEC, BLAST_CHIPS, BLAST_SMALL
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
try {
  const { page, errors } = await open(browser, url + '/', PHONE);
  await page.evaluate(() => { const K = window.__kyoob; K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000); });

  await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer, A = R.ambient, life = K.life, pool = life.pool, M = K.MATERIALS;
    const T = window.__tnt = { id: -1 };
    const unit = () => K.state.level.units.find((u) => u.id === T.id);
    const kinds = (id) => { let n = 0; for (const k of A.fx.kind) if (k === id) n++; return n; };
    // Count the figures pushed per frame: the TNTeam and its charge.
    const push0 = pool.push;
    pool.push = function (m, base, pal, pose, ...rest) {
      const model = typeof m === 'string' ? m : m.name;
      if (model === 'tntCharge') { T.cur.charge = (T.cur.charge || 0) + 1; T.cur.chargeY = base.elements[13]; }
      if (model === 'tnt') { T.cur.tnt = { x: base.elements[12], y: base.elements[13], z: base.elements[14], swing: pose.swing }; }
      return push0.call(this, m, base, pal, pose, ...rest);
    };
    T.focus = () => {
      const u = unit();
      R.focusOn(R.cellPos(u.pos), { instant: true, px: 90, up: life.upFor(u.pos), tilt: 0.35 });
      R.planet.updateMatrixWorld(); R.camera.updateMatrixWorld();
    };
    // One frame of view time dt (no sim).
    T.view = (dt) => { T.cur = {}; A.time += dt; A._stepSoftFx(dt); life.update(dt, { night: R.night }); return T.cur; };
    // Sim and view together: each 0.25 s sim step (and its drain) is followed by 10 view frames.
    // Stops after the frame that follows the first blast when stopAtBlast is set.
    T.run = (sec, stopAtBlast = false) => {
      const out = [];
      for (let s = 0; s < sec / 0.25; s++) {
        if (T.fixTarget) T.fixTarget();
        const ev0 = K.state.events.length;
        K.S.step(K.state, 0.25, { online: true });
        const blasts = K.state.events.slice(ev0).filter((e) => e.kind === 'blast');
        const full0 = A.blastCount.full;
        K.drain();
        for (let f = 0; f < 10; f++) {
          const c = T.view(0.025), u = unit(), v = life.units.get(T.id);
          out.push({ t: life.time, blast: f === 0 ? blasts.length : 0, fullNew: f === 0 ? A.blastCount.full - full0 : 0, charge: c.charge || 0, swing: c.tnt ? c.tnt.swing : null,
            back: v ? v.back : 0, chips: kinds(6), flash: kinds(7), win: A.blastWinN, blastT: u.blastT });
          if (stopAtBlast && blasts.length && f === 1) return out;
        }
      }
      return out;
    };
    // The sim moves between evaluates: a unit whose block broke gets a block next to it (fixture, as
    // the sim would pick), so each check sees it working. Hard blocks: one blast never breaks the
    // target, so blasts come on the 3 s timer and the unit stays put.
    T.fixTarget = () => {
      const w = K.state._w, G = w.G, u = unit();
      if (u.target >= 0 && w.type[u.target] && u.travel <= 0) return;
      const near = [1, -1, G, -G, G * G, -G * G].map((k) => u.pos + k).filter((c) => w.type[c] && !M[w.type[c]].liquid);
      if (!near.length) throw new Error('the TNTeam has no block next to it');
      u.target = near[0]; u.travel = 0;
    };
    window.__tntFix = T.fixTarget;
    T.hard = () => { if (T.fixTarget) T.fixTarget(); const w = K.state._w, u = unit(), G = w.G; for (const k of [0, 1, -1, G, -G, G * G, -G * G]) { const c = u.target + k; if (w.type[c] && !M[w.type[c]].liquid) w.hp[c] = 1e7; } };
    T.unit = unit; T.kinds = kinds;
  });

  // 1. Place one TNTeam on a frontier block (its target) through the real sim; pause the render.
  // Run sim + view until the first blast: the charge is down and the unit stepped back before it.
  const first = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__tnt, s = K.state, w = s._w, G = w.G, M = K.MATERIALS, R = K.renderer, A = R.ambient;
    for (const c of A.clouds || []) c.gone = 999;
    R.setWeather('clear');
    const toasts = document.getElementById('toasts'); if (toasts) toasts.hidden = true;
    s.persist.shards += 1e7;
    const above = (c) => { const up = K.life.upFor(c); return c + up.x + G * (up.y + G * up.z); };
    const ok = (c) => w.type[c] && !M[w.type[c]].liquid && w.type[above(c)] === 0 && w.reach[above(c)];
    const cell = [...w.frontier].find(ok);
    const r = K.S.placeCrew(s, 3, above(cell));
    if (!r.ok) return { err: r.reason };
    K.drain();
    r.unit.target = cell;
    T.id = r.unit.id;
    K.pauseRender(true);
    T.hard();
    T.focus();
    const lights0 = []; R.scene.traverse((o) => { if (o.isLight) lights0.push(o.uuid); });
    T.lights0 = lights0.length;
    A.clearSoftFx(); A._stepSoftFx(0.001);
    A.blastWin = -1e9; A.blastWinN = 0;
    const out = T.run(4, true);
    const pre = out.filter((x) => !x.blast).slice(-12, -2); // the frames just before the blast
    const at = out.find((x) => x.blast);
    const after = out[out.length - 1];
    return { pre, at, after, n: out.length, maxBack: Math.max(...out.map((x) => x.back)), swings: [...new Set(out.map((x) => x.swing))] };
  });
  assert.ok(!first.err, first.err);
  assert.ok(first.at, `a blast within 4 s (${first.n} frames)`);
  assert.ok(first.pre.every((x) => x.charge === 1), `the lit charge is down before the blast ${JSON.stringify(first.pre.map((x) => x.charge))}`);
  assert.ok(first.maxBack > 0.8, `the TNTeam stepped back (${first.maxBack.toFixed(2)})`);
  assert.equal(first.at.fullNew, 1, 'the blast started one full FX');
  assert.ok(first.after.flash === 1 && first.after.chips >= 6 && first.after.chips <= CHIPS, `flash and chips started: ${JSON.stringify(first.after)}`);
  assert.equal(first.after.charge, 0, 'the charge is gone after the blast');

  // 2. Screenshot: right after a blast (flash and chips live), one frame drawn while paused.
  const shot = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__tnt, R = K.renderer, A = R.ambient;
    // Every pass of one frame, with the shadow pass forced (it runs only some frames).
    const calls = () => { const i = R.gl.info; R.shadowDirty = true; i.autoReset = false; i.reset(); R.frame(0.0001); const n = i.render.calls; i.autoReset = true; return n; };
    T.focus();
    const quiet = calls();
    const out = T.run(4, true);
    T.view(0.01);
    const busy = calls();
    const o = A.FX0; let vis = 0, flashVis = 0;
    for (let k = 0; k < A.fx.kind.length; k++) if ((A.fx.kind[k] === 6 || A.fx.kind[k] === 7) && A.size[o + k] > 0 && A.col[(o + k) * 4 + 3] > 0) { vis++; if (A.fx.kind[k] === 7) flashVis++; }
    let lights = 0; R.scene.traverse((x) => { if (x.isLight) lights++; });
    return { blasted: out.some((x) => x.blast), vis, flashVis, quiet, busy, lights, lights0: T.lights0, inBuffer: A.points.geometry.getAttribute('position').count === A.N, onScreen: A._onScreen(R.cellPos(T.unit().target)) };
  });
  assert.ok(shot.blasted && shot.onScreen, `second blast, on screen ${JSON.stringify(shot)}`);
  assert.ok(shot.vis >= 6 && shot.flashVis === 1 && shot.inBuffer, `flash and chips drawn in the one ambient Points buffer ${JSON.stringify(shot)}`);
  assert.equal(shot.busy, shot.quiet, `no new draw calls for a blast and a charge (${shot.quiet} -> ${shot.busy})`);
  assert.equal(shot.lights, shot.lights0, 'no lights added');
  await page.screenshot({ path: `${OUT}/b7-tnt.png` });

  // 2b. A blast that breaks its target: the chips take the target's color from the event (the cell
  // is already air when the page drains it), not the fallback.
  const brk = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__tnt, R = K.renderer, A = R.ambient, w = K.state._w, M = K.MATERIALS;
    T.focus();
    T.hard();
    const u = T.unit(), c = u.target, mat = M[w.type[c]].name;
    w.hp[c] = 1e-3; // the next blast breaks it
    A.clearSoftFx(); A._stepSoftFx(0.001);
    A.blastWin = -1e9; A.blastWinN = 0;
    T.fixTarget = null; // keep this target
    const out = T.run(4, true);
    T.fixTarget = window.__tntFix;
    return { blasted: out.some((x) => x.blast), broke: w.type[c] === 0, mat, got: A.blastCount.mat, color: A.blastCount.color, chips: T.kinds(6) };
  });
  assert.ok(brk.blasted && brk.broke, `the blast broke its target ${JSON.stringify(brk)}`);
  assert.equal(brk.got, brk.mat, 'the blast FX got the target material from the event');
  assert.equal(brk.color, (MAT_COLORS[brk.mat] || [])[0], `chip color of ${brk.mat}`);
  assert.ok(brk.chips > 0, 'chips started');

  // 3. Blasts on the timer for 10 s: one every blastSec (3 s for one TNTeam), no swing ever, the
  // charge is down before each blast.
  const timer = await page.evaluate(() => {
    const T = window.__tnt, K = window.__kyoob;
    T.hard();
    const out = T.run(10);
    const at = out.filter((x) => x.blast).map((x) => x.t);
    let chargedBefore = 0;
    out.forEach((x, i) => { if (x.blast && i > 0 && out[i - 1].charge === 1) chargedBefore++; });
    return { at, sec: K.S.blastSec(K.S.tntCount(K.state)), chargedBefore, maxWin: Math.max(...out.map((x) => x.win)) };
  });
  assert.equal(timer.sec, 3);
  assert.ok(timer.at.length === 3 || timer.at.length === 4, `blasts in 10 s: ${timer.at.length}`);
  for (let i = 1; i < timer.at.length; i++) assert.ok(Math.abs(timer.at[i] - timer.at[i - 1] - 3) < 0.26, `blast every 3 s (${timer.at.map((x) => x.toFixed(2))})`);
  assert.equal(timer.chargedBefore, timer.at.length, 'a lit charge before every blast');
  assert.equal(first.swings.length, 1, `no swing: one pose.swing value for the TNTeam (${first.swings})`);

  // 4. The cap: a flood of 30 blasts in one second on screen (empty ring): exactly 4 full (flash +
  // 12 chips), the rest 3 chips, until the ring is half full; then none. Off screen: none.
  const cap = await page.evaluate(([FULL, CHIPS, SMALL]) => {
    const K = window.__kyoob, T = window.__tnt, R = K.renderer, A = R.ambient;
    T.focus();
    const c = T.unit().target, p = R.cellPos(c), up = K.life.upFor(c);
    A.clearSoftFx(); A._stepSoftFx(0.001);
    A.blastWin = -1e9; A.blastWinN = 0;
    const c0 = { ...A.blastCount }, res = [];
    for (let k = 0; k < 30; k++) {
      const before = [T.kinds(6), T.kinds(7)];
      const r = A.blastFx(p, up, 'stone', true);
      res.push({ r, chips: T.kinds(6) - before[0], flash: T.kinds(7) - before[1] });
    }
    const full = res.filter((x) => x.r === 2), small = res.filter((x) => x.r === 1), skip = res.filter((x) => x.r === 0);
    const live = T.kinds(6) + T.kinds(7);
    // A new second: full blasts again.
    A.time += 1.01;
    A.clearSoftFx(); A._stepSoftFx(0.001);
    const again = A.blastFx(p, up, 'stone', true);
    A.blastWin = -1e9; A.blastWinN = 0;
    const far = [...K.state._w.frontier].find((i) => !A._onScreen(R.cellPos(i)));
    const off = far === undefined ? null : A.blastFx(R.cellPos(far), K.life.upFor(far), 'stone', true);
    return { full: full.length, fullOk: full.every((x) => x.flash === 1 && x.chips === CHIPS), small: small.length, smallOk: small.every((x) => x.flash === 0 && x.chips === SMALL),
      skip: skip.length, live, half: A.fx.kind.length / 2, again, off, busy: A.blastCount.busy - c0.busy };
  }, [FULL, CHIPS, SMALL]);
  assert.equal(cap.full, FULL, `4 full blasts a second (${JSON.stringify(cap)})`);
  assert.ok(cap.fullOk, 'a full blast: one flash + 12 chips');
  assert.ok(cap.small > 0 && cap.smallOk, `more blasts in that second: 3 chips only (${cap.small})`);
  assert.ok(cap.skip > 0 && cap.busy === cap.skip && cap.live <= cap.half, `none once the ring is half full (${cap.live} live of ${cap.half * 2})`);
  assert.equal(cap.again, 2, 'a new second: full again');
  assert.equal(cap.off, 0, 'off screen: none');

  // 5. A1 rule: an L4 leaf burst keeps its slots while blasts flood in (free slots only).
  const guard = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__tnt, R = K.renderer, A = R.ambient, F = A.fx;
    T.focus();
    const c = T.unit().target, p = R.cellPos(c), up = K.life.upFor(c);
    A.clearSoftFx(); A._stepSoftFx(0.001);
    A.fxWin = -1e9; A.fxWinN = 0;
    if (!A.softBurst(p, 'leaves')) return { err: 'no leaf burst' };
    const slots = [];
    for (let i = 0; i < F.kind.length; i++) if (F.kind[i] === 1) slots.push(i);
    let lost = 0, started = 0;
    for (let k = 0; k < 40; k++) {
      A.blastWin = -1e9; A.blastWinN = 0;
      if (A.blastFx(p, up, 'stone', true)) started++;
      for (const i of slots) if (F.kind[i] !== 1) lost++;
      T.view(0.02);
    }
    return { n: slots.length, lost, started };
  });
  assert.ok(!guard.err, guard.err);
  assert.ok(guard.n >= 6 && guard.started > 4, `burst and blasts (${JSON.stringify(guard)})`);
  assert.equal(guard.lost, 0, 'no burst slot taken by a blast');

  // 6. Reduce motion (through the page's own drain): chips, no flash. The charge still shows.
  const rm = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__tnt, A = K.renderer.ambient;
    T.focus();
    K.ui.h.setting('reduceMotion', true);
    A.clearSoftFx(); A._stepSoftFx(0.001);
    A.blastWin = -1e9; A.blastWinN = 0;
    T.hard();
    const out = T.run(4);
    K.ui.h.setting('reduceMotion', false);
    // After 1 s: the step back from before reduce motion has eased out.
    return { blasted: out.some((x) => x.blast), flash: Math.max(...out.map((x) => x.flash)), chips: Math.max(...out.map((x) => x.chips)), charge: out.filter((x) => x.charge).length, maxBack: Math.max(...out.slice(40).map((x) => x.back)) };
  });
  assert.ok(rm.blasted && rm.chips > 0, `reduce motion: chips (${JSON.stringify(rm)})`);
  assert.equal(rm.flash, 0, 'reduce motion: no flash');
  assert.ok(rm.charge > 0 && rm.maxBack < 0.05, 'reduce motion: the charge shows, the unit stays put');

  const meshes = await page.evaluate(() => { let n = 0; window.__kyoob.renderer.scene.traverse((o) => { if (o.name === 'kyoobParts' || o.name === 'kyoobGlow') n++; }); return n; });
  assert.equal(meshes, 2, 'the model pool is still two instanced meshes');
  await page.evaluate(() => window.__kyoob.pauseRender(false));
  assert.equal(errors.length, 0, `console errors: ${errors.join(' | ')}`);
  console.log('ok   b7-tnt', JSON.stringify({ first: { maxBack: +first.maxBack.toFixed(2), after: first.after }, shot, timer, cap, guard, rm }));
} catch (e) { fail = e; console.log('FAIL b7-tnt:', e.message); }
await browser.close();
server.close();
if (fail) process.exit(1);
