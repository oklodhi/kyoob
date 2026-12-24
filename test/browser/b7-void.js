// A4 (design-r7 item 2, Netheright Bore and Void Engine rows): Bore lunge, Void swallow. Visual only.
// With one Bore and one Void Engine placed by the real sim (placeCrew), each working on its block:
//  - the Bore spins its drill with ember sparks while it works; when its block breaks (the real
//    sim break, S.step), it lunges toward the hole (drawn body, read from the model pool) by about
//    LUNGE_DIST with an overshoot, and comes back to its rest spot after LUNGE_DUR;
//  - the Void's target holds a swallow work cell (render.js uWork, kind 3); its strength follows the
//    block's spent hp, so the shrink scale (render.js swallowScale) goes down as progress rises
//    (2 hp levels);
//  - when the Void's block breaks, the pieces (ambient fx ring, kind 9) start inside the block and
//    every one gets closer to the Void core each step until it ends; no outward chips (blockChips)
//    for that break;
//  - caps: work cells ≤ 16 with 20 Voids at work; void bursts only in free slots, never above half
//    the fx ring, ≤ 16 crew work effects a second; the pool is still 2 instanced meshes and the scene
//    gets no new objects (0 new draw calls); off screen: no lunge, no chips, no swallow mark;
//  - reduce motion: the lunge does not overshoot, the swallow does not turn (uWorkSwirl 0), no chips.
// The render loop is paused and life is stepped by hand inside one evaluate (as b7-beam.js).
// Screenshot (Void mid-swallow, Bore mid-lunge): /tmp/engB/b7-void.png.
// Usage: node test/browser/b7-void.js
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
const BORE = 6, VOID = 7, WORK_MAX = 16;
const LUNGE_DIST = 0.42, LUNGE_DUR = 0.45, SWALLOW_MIN = 0.22; // as life.js / render.js
const FX_N = 144, VOID_ID = 9;
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
try {
  const { page, errors } = await open(browser, url + '/', PHONE);
  await page.evaluate(() => { const K = window.__kyoob; K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000); });

  await page.evaluate(({ LUNGE_DIST }) => {
    const K = window.__kyoob, R = K.renderer, A = R.ambient, life = K.life, pool = life.pool, M = K.MATERIALS;
    // The sim keeps running between evaluates (only the render is paused): the test units stay
    // 'walking' (u.travel = FROZEN, fixture) so they dig nothing then; breakNow lets one hit.
    const T = window.__void = { cur: null, chipsOut: [], FROZEN: 1e9 };
    const unit = (id) => K.state.level.units.find((u) => u.id === id);
    T.unit = unit;
    const V3 = R.camera.position.constructor;
    // Body pushes of the bore and the void: where each is drawn (the base matrix translation).
    const push0 = pool.push;
    pool.push = function (m, b, pal, pose, scale, tint, aimedOnly) {
      push0.call(this, m, b, pal, pose, scale, tint, aimedOnly);
      const model = typeof m === 'string' ? m : m.name;
      if (T.cur && !aimedOnly && (model === 'bore' || model === 'voidEngine')) T.cur.push({ model, seed: pose.seed, at: new V3().setFromMatrixPosition(b), spin: pose.spin, work: pose.work });
    };
    // Outward chips (main.js drain: ambientFx.blockChips) per broken cell.
    const bc0 = A.blockChips;
    A.blockChips = function (cell, ...rest) { T.chipsOut.push(cell); return bc0.call(this, cell, ...rest); };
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
        A._stepSoftFx(dt);
        const W = R.uniforms.uWork.value;
        out.push({ pushes: T.cur, workN: R.uniforms.uWorkN.value, work: W.slice(0, R.uniforms.uWorkN.value).map((v) => v.toArray()), swirl: R.uniforms.uWorkSwirl.value });
        T.cur = null;
      }
      return out;
    };
    // The closest solid block within 3 of the unit's cell becomes its target (fixture).
    const SOFT = new Set(['leaves', 'glass', 'snow']); // main.js: soft blocks never get outward chips
    T.retarget = (u, hard = false) => {
      const w = K.state._w, G = w.G;
      let best = -1, bd = Infinity;
      const x0 = u.pos % G, y0 = ((u.pos / G) | 0) % G, z0 = (u.pos / (G * G)) | 0;
      for (let dz = -3; dz <= 3; dz++) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const x = x0 + dx, y = y0 + dy, z = z0 + dz, d = dx * dx + dy * dy + dz * dz;
        if (x < 0 || y < 0 || z < 0 || x >= G || y >= G || z >= G || d >= bd) continue;
        const c = x + G * (y + G * z);
        if (w.type[c] && !M[w.type[c]].liquid && !(hard && SOFT.has(M[w.type[c]].name))) { best = c; bd = d; }
      }
      if (best < 0) throw new Error(`unit ${u.id} (type ${u.type}, pos ${u.pos}) has no block near it`);
      u.target = best; u.travel = T.FROZEN;
    };
    // Each unit at its cell, working, no lunge in progress.
    T.settle = (ids) => {
      const w = K.state._w, us = ids.map(unit);
      for (const u of us) { u.travel = T.FROZEN; if (!(u.target >= 0 && w.type[u.target])) T.retarget(u); }
      for (let i = 0; i < 100 && !us.every((u) => { const v = life.units.get(u.id); return v && v.t >= v.dur && v.drop === undefined; }); i++) T.step(1, 0.02);
      T.step(30, 0.02); // pose.work eases in, a lunge ends
      for (let i = 0; i < 100 && !us.every((u) => (life.units.get(u.id) || {}).swing >= 0); i++) T.step(1, 0.02); // a habit ends
      for (let i = 0; i < 40 && !us.every((u) => (life.units.get(u.id) || {}).lungeT < 0); i++) T.step(1, 0.02);
    };
    // The real sim breaks unit id's block: its hp goes to almost 0, then one short sim step and the
    // event drain (main.js), as in play. Then every listed unit goes back to its cell with a new
    // target (fixture: the sim walks it into the hole), so the view sees only the effect.
    // pin: Math.random returns 0.25 meanwhile, so main.js's 50% outward chips always show if allowed.
    T.breakNow = (id, ids, pin = false) => {
      const rnd = Math.random;
      if (pin) Math.random = () => 0.25;
      try { return T._breakNow(id, ids); } finally { Math.random = rnd; }
    };
    // A hard (not soft) block as the unit's target, and the view sees it at work on it.
    T.hard = (id) => {
      const u = unit(id);
      if (u.target >= 0 && w0().type[u.target] && !SOFT.has(M[w0().type[u.target]].name)) return;
      T.retarget(u, true);
      for (let i = 0; i < 20 && life.units.get(id).tgt !== u.target; i++) T.step(1, 0.02);
    };
    const w0 = () => K.state._w;
    T._breakNow = (id, ids) => {
      const s = K.state, w = s._w, u = unit(id), us = ids.map(unit), keep = us.map((x) => x.pos);
      const cell = u.target, vis = life.units.get(id);
      if (vis.tgt !== cell) throw new Error(`unit ${id} did not work on ${cell} last frame (${vis.tgt})`);
      w.hp[cell] = 1e-6;
      u.travel = 0;
      for (let i = 0; i < 100 && w.type[cell]; i++) K.S.step(s, 0.004, { online: true }); // until the unit has a hit to spend
      const broke = w.type[cell] === 0;
      K.drain();
      us.forEach((x, i) => { x.pos = keep[i]; x.travel = T.FROZEN; if (x === u || !(x.target >= 0 && w.type[x.target])) T.retarget(x); });
      return { cell, broke };
    };
    T.lungeDist = LUNGE_DIST;
    // Scene objects (type:name), to see that the effects add none (0 new draw calls).
    T.objs = () => { const o = []; R.scene.traverse((x) => o.push(`${x.type}:${x.name}`)); return o; };
    T.newObjs = (before) => { const a = T.objs(), left = before.slice(); return a.filter((x) => { const i = left.indexOf(x); if (i < 0) return true; left.splice(i, 1); return false; }); };
    // Every void burst: the ring's live count before it, and whether it started.
    const vf0 = A.voidFx; T.vfx = [];
    A.voidFx = function (...args) { const live = this.fxLive, ok = vf0.apply(this, args); T.vfx.push({ live, ok }); return ok; };
  }, { LUNGE_DIST });

  // 1. One Bore and one Void on one face, 3-4 cells apart (placeCrew), each on its target.
  const placed = await page.evaluate(({ BORE, VOID }) => {
    const K = window.__kyoob, T = window.__void, s = K.state, w = s._w, G = w.G, M = K.MATERIALS, R = K.renderer;
    for (const c of R.ambient.clouds || []) c.gone = 999;
    R.setWeather('clear');
    const toasts = document.getElementById('toasts'); if (toasts) toasts.hidden = true;
    s.persist.shards += 1e12;
    const above = (c) => { const up = K.life.upFor(c); return c + up.x + G * (up.y + G * up.z); };
    // No liquid within 4 (a dug cell next to water fills with it: L2 flow).
    const dry = T.dry = (c) => { const x0 = c % G, y0 = ((c / G) | 0) % G, z0 = (c / (G * G)) | 0; for (let dz = -4; dz <= 4; dz++) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = x0 + dx, y = y0 + dy, z = z0 + dz; if (x < 0 || y < 0 || z < 0 || x >= G || y >= G || z >= G) continue; const t = w.type[x + G * (y + G * z)]; if (t && M[t].liquid) return false; } return true; };
    // Ground, not a tree top or a roof: at least 50 of the 125 cells within 2 are solid (a flat ground has 50-75).
    T.ground = (c) => { const x0 = c % G, y0 = ((c / G) | 0) % G, z0 = (c / (G * G)) | 0; let n = 0; for (let dz = -2; dz <= 2; dz++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const x = x0 + dx, y = y0 + dy, z = z0 + dz; if (x < 0 || y < 0 || z < 0 || x >= G || y >= G || z >= G) continue; const t = w.type[x + G * (y + G * z)]; if (t && !M[t].liquid) n++; } return n >= 50; };
    const ok = (c) => w.type[c] && !M[w.type[c]].liquid && w.type[above(c)] === 0 && w.reach[above(c)] && dry(c) && T.ground(c);
    const front = [...w.frontier].filter(ok);
    let pair = null;
    for (const a of front.slice(0, 300)) {
      const pa = R.cellPos(a), ua = K.life.upFor(a);
      const b = front.find((c) => c !== a && K.life.upFor(c).equals(ua) && R.cellPos(c).distanceTo(pa) >= 3 && R.cellPos(c).distanceTo(pa) <= 4);
      if (b !== undefined) { pair = [a, b]; break; }
    }
    if (!pair) return { err: 'no two frontier cells on one face' };
    const b = K.S.placeCrew(s, BORE, above(pair[0])), v = K.S.placeCrew(s, VOID, above(pair[1]));
    if (!b.ok || !v.ok) return { err: `placeCrew ${b.reason} ${v.reason}` };
    K.drain();
    b.unit.target = pair[0]; v.unit.target = pair[1]; b.unit.travel = v.unit.travel = T.FROZEN;
    T.bore = b.unit.id; T.void = v.unit.id; T.pair = pair; T.ids = [T.bore, T.void];
    K.pauseRender(true);
    T.focus(pair, 84, 0.15);
    T.settle(T.ids);
    return { pair, ids: T.ids };
  }, { BORE, VOID });
  assert.ok(!placed.err, placed.err);

  // 2. Bore at work: the drill spins fast, ember sparks. Then a break: lunge into the hole and back.
  const lunge = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__void, R = K.renderer, A = R.ambient, life = K.life;
    T.settle(T.ids);
    T.objs0 = T.objs();
    const e0 = A.workCount.ember;
    const work = T.step(50, 0.02);
    const embers = A.workCount.ember - e0;
    const spins = work.map((st) => st.pushes.find((p) => p.model === 'bore')).filter(Boolean).map((p) => p.spin);
    let turn = 0;
    for (let i = 1; i < spins.length; i++) turn += ((spins[i] - spins[i - 1]) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    // Rest spot: drawn with no lunge, standing still.
    const bv = life.units.get(T.bore), rest = T.step(1, 0.02)[0].pushes.find((p) => p.model === 'bore' && p.seed === bv.seed).at.clone();
    const brk = T.breakNow(T.bore, T.ids);
    const dir = R.cellPos(brk.cell).sub(bv.to).normalize();
    const track = T.step(35, 0.02).map((st) => {
      const p = st.pushes.find((q) => q.model === 'bore' && q.seed === bv.seed);
      const d = p.at.clone().sub(rest);
      return { along: d.dot(dir), off: d.clone().addScaledVector(dir, -d.dot(dir)).length(), lungeOff: bv.lungeOff };
    });
    return { embers, turnPerSec: turn / (spins.length * 0.02), broke: brk.broke, track };
  });
  assert.ok(lunge.embers >= 3, `ember sparks while the bore works (${lunge.embers} in 1 s)`);
  assert.ok(lunge.turnPerSec > 15, `the drill spins fast while it works (${lunge.turnPerSec.toFixed(1)} rad/s)`);
  assert.ok(lunge.broke, 'the sim broke the bore\'s block');
  const peak = Math.max(...lunge.track.map((t) => t.along));
  const peakAt = lunge.track.findIndex((t) => t.along === peak);
  assert.ok(peak > LUNGE_DIST * 0.95 && peak < LUNGE_DIST * 1.25, `the bore lunges toward the hole (${peak.toFixed(3)} blocks)`);
  assert.ok(peak > LUNGE_DIST * 1.02, `the lunge overshoots (${peak.toFixed(3)} > ${LUNGE_DIST})`);
  assert.ok(peakAt * 0.02 < LUNGE_DUR * 0.5, `it goes in fast (peak at ${(peakAt * 0.02).toFixed(2)} s)`);
  assert.ok(lunge.track.every((t) => t.off < 0.02), 'the lunge is straight at the hole');
  const end = lunge.track.slice(Math.ceil(LUNGE_DUR / 0.02) + 1);
  assert.ok(end.length > 5 && end.every((t) => Math.abs(t.along) < 1e-3 && t.lungeOff === 0), `the bore comes back to its spot ${JSON.stringify(end[0])}`);

  // 3. Void swallow: the mark's strength follows the spent hp (2 levels), so its scale goes down.
  const swallow = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__void, R = K.renderer, w = K.state._w, life = K.life;
    T.settle(T.ids);
    const u = T.unit(T.void), t = u.target, hp0 = w.hp[t], c = R.cellPos(t), out = [];
    for (const left of [0.8, 0.3]) {
      w.hp[t] = w.orig.hp[t] * left;
      const st = T.step(2, 0.02)[1];
      const v = st.work.find((x) => Math.floor(x[3]) === 3 && Math.abs(x[0] - c.x) < 1e-4 && Math.abs(x[1] - c.y) < 1e-4 && Math.abs(x[2] - c.z) < 1e-4);
      out.push({ spent: 1 - left, k: v ? v[3] - 3 : -1, work: life.units.get(T.void).work, swirl: st.swirl, n: st.workN });
    }
    w.hp[t] = hp0;
    return out;
  });
  const scaleOf = (k) => 1 - (1 - SWALLOW_MIN) * k;
  for (const s of swallow) {
    assert.ok(s.k >= 0, `the void's target holds a swallow mark ${JSON.stringify(s)}`);
    assert.ok(Math.abs(s.k - s.spent) < 0.02, `swallow strength follows the block's hp ${JSON.stringify(s)}`);
    assert.equal(s.swirl, 1, 'the swallow turns');
  }
  const sc = swallow.map((s) => scaleOf(s.k));
  assert.ok(sc[1] < sc[0] - 0.3, `the block shrinks as progress rises (scale ${sc[0].toFixed(3)} -> ${sc[1].toFixed(3)})`);

  // 4. The Void breaks its block: pieces pulled into its core, every step closer; no outward chips.
  const pull = await page.evaluate(({ VOID_ID }) => {
    const K = window.__kyoob, T = window.__void, R = K.renderer, A = R.ambient, F = A.fx, life = K.life;
    const runs = [];
    for (let r = 0; r < 5; r++) {
      T.settle(T.ids);
      A.clearSoftFx(); A._stepSoftFx(0.001); A.workWinN = 0;
      // Control first: a hard block the Bore breaks, with Math.random pinned, gets outward chips (so
      // the Void check below would see them if they came).
      T.hard(T.bore); T.chipsOut.length = 0;
      const ctl = T.breakNow(T.bore, T.ids, true);
      const ctlOut = T.chipsOut.includes(ctl.cell);
      T.settle(T.ids); T.hard(T.void);
      A.clearSoftFx(); A._stepSoftFx(0.001); A.workWinN = 0;
      const vv = life.units.get(T.void), core = vv.core.clone();
      T.chipsOut.length = 0;
      const hardMat = K.MATERIALS[K.state._w.type[T.unit(T.void).target]].name;
      const brk = T.breakNow(T.void, T.ids, true);
      const out = T.chipsOut.includes(brk.cell);
      const slots = []; for (let i = 0; i < F.kind.length; i++) if (F.kind[i] === VOID_ID) slots.push(i);
      const c = R.cellPos(brk.cell);
      const start = slots.map((i) => Math.max(Math.abs(F.p[i * 3] - c.x), Math.abs(F.p[i * 3 + 1] - c.y), Math.abs(F.p[i * 3 + 2] - c.z)));
      const dist = (i) => Math.hypot(F.p[i * 3] - core.x, F.p[i * 3 + 1] - core.y, F.p[i * 3 + 2] - core.z);
      const d0 = slots.map(dist), last = d0.slice(), alive = slots.map(() => true);
      let steps = 0, closer = 0, away = 0, minRatio = 1;
      for (let s = 0; s < 120 && alive.some(Boolean); s++) {
        A._stepSoftFx(0.016);
        slots.forEach((i, j) => {
          if (!alive[j]) return;
          if (F.kind[i] !== VOID_ID) { alive[j] = false; return; }
          const d = dist(i);
          steps++; if (d < last[j] - 1e-6) closer++; else away++;
          minRatio = Math.min(minRatio, d / d0[j]);
          last[j] = d;
        });
      }
      runs.push({ ctlOut, hardMat, broke: brk.broke, out, n: slots.length, start: Math.max(...start), d0: Math.min(...d0), steps, closer, away, minRatio, done: !alive.some(Boolean) });
    }
    return runs;
  }, { VOID_ID });
  for (const p of pull) {
    assert.ok(p.broke, 'the sim broke the void\'s block');
    assert.ok(p.ctlOut, 'control: a hard block the bore breaks gets outward chips (Math.random pinned)');
    assert.ok(!['leaves', 'glass', 'snow'].includes(p.hardMat), `the void's block is hard (${p.hardMat})`);
    assert.ok(!p.out, `no outward chips for a hard block the void broke (${p.hardMat})`);
    assert.ok(p.n >= 4 && p.n <= 8, `pieces start at the break (${p.n})`);
    assert.ok(p.start <= 0.45, `the pieces start inside the block (${p.start.toFixed(3)})`);
    assert.ok(p.steps > 10 && p.away === 0 && p.closer === p.steps, `every piece moves toward the void core ${JSON.stringify(p)}`);
    assert.ok(p.minRatio < 0.4 && p.minRatio > 0, `the pieces get close to the core, never past it (${p.minRatio.toFixed(3)})`);
    assert.ok(p.done, 'the pieces end');
  }

  // 4b. A quirk habit plays during the break (it pauses the pose, the sim digs on): the swallow
  // mark stays, the Void's pieces still go inward (no outward chips), the Bore still lunges.
  const habit = await page.evaluate(({ BORE, VOID }) => {
    const K = window.__kyoob, T = window.__void, R = K.renderer, A = R.ambient, life = K.life, P = K.state.persist;
    const q0 = P.quirks; P.quirks = { ...(q0 || {}), [BORE]: 2, [VOID]: 2 }; // habit 1: turn around (fixture)
    const play = () => { for (const id of T.ids) Object.assign(life.units.get(id), { habit: { j: 1, t: 0, dur: 2.6 } }); };
    try {
      T.settle(T.ids); T.hard(T.void); T.hard(T.bore);
      play();
      const st = T.step(2, 0.02)[1];
      const vv = life.units.get(T.void), bv = life.units.get(T.bore), c = R.cellPos(T.unit(T.void).target);
      const posed = { voidSwing: vv.swing, boreSwing: bv.swing, inHabit: !!vv.habit && !!bv.habit };
      const mark = st.work.some((x) => Math.floor(x[3]) === 3 && Math.abs(x[0] - c.x) < 1e-4 && Math.abs(x[1] - c.y) < 1e-4 && Math.abs(x[2] - c.z) < 1e-4);
      A.clearSoftFx(); A._stepSoftFx(0.001); A.workWinN = 0;
      const v0 = A.workCount.void;
      T.chipsOut.length = 0;
      const vb = T.breakNow(T.void, T.ids, true);
      const chips = A.workCount.void - v0, out = T.chipsOut.includes(vb.cell);
      play(); T.step(1, 0.02);
      const bb = T.breakNow(T.bore, T.ids, true);
      const lungeT = bv.lungeT, inHabit2 = !!bv.habit;
      const offs = []; for (let i = 0; i < 10; i++) { T.step(1, 0.02); offs.push(bv.lungeOff); }
      return { posed, mark, vb: vb.broke, chips, out, bb: bb.broke, lungeT, inHabit2, peak: Math.max(...offs) };
    } finally { P.quirks = q0; for (const id of T.ids) life.units.get(id).habit = null; }
  }, { BORE, VOID });
  assert.ok(habit.posed.inHabit && habit.posed.voidSwing < 0 && habit.posed.boreSwing < 0, `a habit plays (the pose pauses) ${JSON.stringify(habit)}`);
  assert.ok(habit.mark, 'habit: the swallow mark stays on the sim target');
  assert.ok(habit.vb && habit.chips === 1 && !habit.out, `habit: the void's pieces go inward, none outward ${JSON.stringify(habit)}`);
  assert.ok(habit.bb && habit.inHabit2 && habit.lungeT >= 0 && habit.peak > 0.5, `habit: the bore lunges ${JSON.stringify(habit)}`);

  // Screenshot: Void mid-swallow, Bore mid-lunge.
  await page.evaluate(() => {
    const K = window.__kyoob, T = window.__void, R = K.renderer, w = K.state._w;
    T.settle(T.ids);
    T.focus(T.pair, 0, 0.6);
    T.settle(T.ids);
    const t = T.unit(T.void).target;
    w.hp[t] = w.orig.hp[t] * 0.35;
    T.breakNow(T.bore, T.ids);
    w.hp[T.unit(T.void).target] = w.orig.hp[T.unit(T.void).target] * 0.35;
    T.step(6, 0.02);
    R.frame(0.0001);
  });
  await page.screenshot({ path: `${OUT}/b7-void.png` });

  // 5. Reduce motion: no overshoot, no swirl, no chips.
  const rm = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__void, R = K.renderer, A = R.ambient, life = K.life;
    T.focus(T.pair, 84, 0.15);
    T.settle(T.ids);
    K.ui.h.setting('reduceMotion', true);
    T.step(2, 0.02);
    const swirl = R.uniforms.uWorkSwirl.value, marks = R.uniforms.uWork.value.slice(0, R.uniforms.uWorkN.value).filter((v) => Math.floor(v.w) === 3).length;
    T.breakNow(T.bore, T.ids);
    const offs = []; for (let i = 0; i < 30; i++) { T.step(1, 0.02); offs.push(life.units.get(T.bore).lungeOff); }
    T.settle(T.ids);
    const v0 = A.workCount.void;
    T.breakNow(T.void, T.ids);
    const chips = A.workCount.void - v0;
    K.ui.h.setting('reduceMotion', false);
    return { swirl, marks, peak: Math.max(...offs), moved: offs.some((o) => o > 0.5), chips };
  });
  assert.equal(rm.swirl, 0, 'reduce motion: the swallow does not turn');
  assert.equal(rm.marks, 1, 'reduce motion: the swallow (shrink) mark stays');
  assert.ok(rm.moved && rm.peak <= 1 + 1e-9, `reduce motion: the lunge goes in without overshoot (${rm.peak.toFixed(4)})`);
  assert.equal(rm.chips, 0, 'reduce motion: no inward chips');

  // 6. Off screen (camera on another face): no lunge, no chips, no swallow mark.
  const off = await page.evaluate(() => {
    const K = window.__kyoob, T = window.__void, R = K.renderer, A = R.ambient, w = K.state._w, life = K.life;
    T.settle(T.ids);
    const ub = life.upFor(T.pair[0]);
    const far = [...w.frontier].find((c) => life.upFor(c).dot(ub) < -0.5);
    T.focus([far], 84);
    const st = T.step(3, 0.02);
    const v0 = A.workCount.void;
    T.breakNow(T.bore, T.ids);
    const lt = life.units.get(T.bore).lungeT; let lunged = lt >= 0;
    for (let i = 0; i < 3; i++) { T.step(1, 0.02); lunged = lunged || life.units.get(T.bore).lungeOff !== 0; }
    T.breakNow(T.void, T.ids);
    const chips = A.workCount.void - v0;
    T.focus(T.pair, 84, 0.15);
    return { marks: st.map((s) => s.workN), lunged, chips, added: T.newObjs(T.objs0) };
  });
  assert.ok(off.marks.every((n) => n === 0), `off screen: no swallow mark (${off.marks})`);
  assert.equal(off.lunged, false, 'off screen: no lunge');
  assert.equal(off.chips, 0, 'off screen: no chips');
  assert.deepEqual(off.added, [], 'lunge, swallow and chips add no scene objects');

  // 7. Caps: 20 Voids at work on one face: 16 work cells; rapid void breaks never fill more than
  // half the fx ring or start more than 16 effects a second; 0 new draw calls.
  const caps = await page.evaluate(({ VOID, FX_N }) => {
    const K = window.__kyoob, T = window.__void, s = K.state, w = s._w, G = w.G, M = K.MATERIALS, R = K.renderer, A = R.ambient, life = K.life;
    const above = (c) => { const up = life.upFor(c); return c + up.x + G * (up.y + G * up.z); };
    const ub = life.upFor(T.pair[0]), p0 = R.cellPos(T.pair[0]);
    const taken = new Set(s.level.units.map((u) => u.pos));
    const spots = [...w.frontier].filter((c) => w.type[c] && !M[w.type[c]].liquid && life.upFor(c).equals(ub) && w.type[above(c)] === 0 && w.reach[above(c)] && !taken.has(above(c)) && T.dry(c) && T.ground(c))
      .sort((a, b) => R.cellPos(a).distanceTo(p0) - R.cellPos(b).distanceTo(p0)).slice(0, 20);
    const ids = [];
    for (const c of spots) {
      s.persist.shards = Math.max(s.persist.shards, K.S.crewCost(s, VOID) * 2); // fixture: the cost grows with each one
      const r = K.S.placeCrew(s, VOID, above(c));
      if (r.ok) { r.unit.target = c; r.unit.travel = T.FROZEN; ids.push(r.unit.id); }
    }
    K.drain();
    T.focus(spots.slice(0, 12), 18, 0.2);
    const all = [...ids, ...T.ids];
    T.settle(all);
    const st = T.step(3, 0.02);
    const marks = st.map((x) => x.workN), swallowMarks = st[2].work.filter((v) => Math.floor(v[3]) === 3).length;
    const working = ids.filter((id) => { const u = T.unit(id), v = life.units.get(id); return u.target >= 0 && w.type[u.target] && v && v.swing >= 0 && A._onScreen(R.cellPos(u.target)); }).length;
    // Rapid breaks: every void breaks its block, 3 rounds 0.05 s apart (about 60 breaks in 0.15 s).
    A.clearSoftFx(); A._stepSoftFx(0.001);
    const objs1 = T.objs();
    const v0 = A.workCount.void;
    T.vfx.length = 0;
    let maxLive = 0, maxWin = 0;
    let breaks = 0;
    for (let r = 0; r < 3; r++) {
      for (const id of ids) {
        const v = life.units.get(id), u = T.unit(id);
        if (!v || v.tgt !== u.target || !w.type[u.target]) continue;
        try { T.breakNow(id, [id]); breaks++; } catch (e) { /* its spot is dug out: it takes no more part */ }
      }
      maxWin = Math.max(maxWin, A.workWinN);
      T.step(1, 0.05);
    }
    // Live void chips at most half the ring; a burst started only with room under that half.
    const voidLive = () => { let n = 0; for (let i = 0; i < A.fx.kind.length; i++) if (A.fx.kind[i] === 9) n++; return n; };
    maxLive = voidLive();
    const badStart = T.vfx.filter((x) => x.ok && x.live + 8 > FX_N * 0.5).length;
    const bursts = A.workCount.void - v0;
    let meshes = 0; R.scene.traverse((o) => { if (o.name === 'kyoobParts' || o.name === 'kyoobGlow') meshes++; });
    return { breaks, placed: ids.length, working, marks, swallowMarks, bursts, maxLive, badStart, calls: T.vfx.length, maxWin, meshes, added: T.newObjs(objs1) };
  }, { VOID, FX_N });
  assert.ok(caps.placed >= 18 && caps.working > WORK_MAX, `enough Voids at work on screen ${JSON.stringify(caps)}`);
  assert.ok(caps.marks.every((n) => n === WORK_MAX), `${WORK_MAX} work cells in every frame (${caps.marks})`);
  assert.equal(caps.swallowMarks, WORK_MAX, 'all marks are swallow marks');
  assert.ok(caps.breaks > 16, `more than 16 void breaks in the window (${caps.breaks})`);
  assert.ok(caps.bursts >= 4 && caps.bursts <= 16, `void bursts capped at 16 a second (${caps.bursts})`);
  assert.ok(caps.maxWin <= 16, `crew work effects per second ≤ 16 (${caps.maxWin})`);
  assert.ok(caps.maxLive <= FX_N * 0.5, `void chips never fill more than half the fx ring (${caps.maxLive})`);
  assert.equal(caps.badStart, 0, `void bursts start only with room under half the ring ${JSON.stringify(caps)}`);
  assert.equal(caps.meshes, 2, 'the model pool is still two instanced meshes');
  assert.deepEqual(caps.added, [], 'no new scene objects');

  await page.evaluate(() => window.__kyoob.pauseRender(false));
  await page.waitForTimeout(300);
  assert.equal(errors.length, 0, `console errors: ${errors.join(' | ')}`);
  console.log('ok   b7-void', JSON.stringify({ habit: { chips: habit.chips, peak: +habit.peak.toFixed(2) }, embers: lunge.embers, spin: +lunge.turnPerSec.toFixed(1), peak: +peak.toFixed(3), swallow: swallow.map((s) => +s.k.toFixed(3)), scale: sc.map((x) => +x.toFixed(3)), pull: pull.map((p) => [p.n, +p.minRatio.toFixed(2)]), rm, caps: { working: caps.working, bursts: caps.bursts, maxLive: caps.maxLive, maxWin: caps.maxWin } }));
} catch (e) { fail = e; console.log('FAIL b7-void:', e.message); }
await browser.close();
server.close();
if (fail) process.exit(1);
