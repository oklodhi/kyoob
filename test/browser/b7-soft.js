// L4 (design-r7 item 4, row 19): soft-block effects. Leaves, glass and snow stay solid blocks but
// break with their own look: a leaf burst, glass shards (plus a quiet clink) and a snow puff, all in
// the ambient layer's pooled fx point slots (no new meshes). Checks, on the real break paths:
//  - leaves and glass broken by real player taps (main onTap): the burst starts, no box chips;
//  - snow at low quality: the burst uses half the points;
//  - reduce motion: a player tap on leaves starts no burst and shows the usual box chips;
//  - an off-screen break starts no burst;
//  - the rate cap holds when many bursts come at once, and every slot is free after the lifetime.
// A natural leaf block is used; the other soft blocks are placed on frontier cells near it
// (test fixture only). The per-second rate window is reset between cases so they stay independent.
// Usage: node test/browser/b7-soft.js   (screenshot to /tmp/engB/b7-soft.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const frames = (page, n = 2) => page.evaluate((n) => new Promise((ok) => { let k = 0; const f = () => (++k >= n ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
try {
  const { page, errors } = await open(browser, url + '/', PHONE);
  await page.evaluate(() => window.__kyoob.setLastInput(performance.now()));
  // Helpers in the page.
  await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer, A = R.ambient, M = K.MATERIALS;
    const T = window.__soft = {};
    T.id = (n) => M.findIndex((m) => m.name === n);
    T.kindId = { leaves: 1, glass: 2, snow: 3 };
    T.live = (mat) => Array.from(A.fx.kind).filter((k) => (mat ? k === T.kindId[mat] : k)).length;
    T.fresh = () => { A.fxWin = -1e9; A.fxWinN = 0; A.clearSoftFx(); A.chipList = []; };
    // A screen point whose real pick lands on cell (searched around its projection), or null.
    T.xy = (cell) => {
      const p = R.cellPos(cell).addScaledVector(K.life.upFor(cell), 0.5);
      const s = R.toScreen(R.toWorld(p));
      if (s.behind) return null;
      for (let r = 0; r <= 40; r += 3) for (let dy = -r; dy <= r; dy += 3) for (let dx = -r; dx <= r; dx += 3) {
        const x = Math.round(s.x + dx), y = Math.round(s.y + dy);
        if (x < 10 || y < 140 || x > innerWidth - 10 || y > innerHeight - 180) continue;
        const e = document.elementFromPoint(x, y);
        if (!e || e.tagName !== 'CANVAS') continue;
        const q = R.pick(x, y);
        if (q && q.cell === cell) return { x, y };
      }
      return null;
    };
    T.place = (cell, mat) => { const w = K.state._w; w.type[cell] = T.id(mat); w.hp[cell] = Math.max(1, M[T.id(mat)].hp); R.markCell(cell); };
    T.snap = (mat) => ({ n: A.softFx[mat], skipped: A.softFx.skipped, chips: A.chipList.length });
    // Real player taps (main onTap) until the cell breaks.
    T.tapBreak = (cell, mat) => {
      const w = K.state._w, b = T.snap(mat);
      let taps = 0;
      while (w.type[cell] && taps < 60) { const q = T.xy(cell); if (!q) break; K.onTap(q.x, q.y, false); taps++; }
      return { broke: w.type[cell] === 0, taps, before: b, after: T.snap(mat), live: T.live(mat) };
    };
    // Sim tap + event drain (for a cell that cannot be tapped on screen).
    T.simBreak = (cell, mat) => {
      const s = K.state, w = s._w, b = T.snap(mat);
      let taps = 0;
      while (w.type[cell] && taps < 500) { s.level.lastTap = -1e9; K.S.tap(s, cell); taps++; }
      K.drain();
      return { broke: w.type[cell] === 0, taps, before: b, after: T.snap(mat), live: T.live(mat) };
    };
  });
  // Pick cells: a tappable natural leaf block, then tappable frontier cells near it.
  const pick = await page.evaluate(async () => {
    const K = window.__kyoob, w = K.state._w, R = K.renderer, A = R.ambient, M = K.MATERIALS, T = window.__soft;
    for (const c of A.clouds || []) c.gone = 999;
    const raf = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const front = [...w.frontier].filter((i) => w.type[i] && !M[w.type[i]].liquid);
    const leaves = front.filter((i) => w.type[i] === T.id('leaves'));
    for (const leaf of leaves.slice(0, 40)) {
      const p0 = R.cellPos(leaf), up = K.life.upFor(leaf);
      R.focusOn(p0, { instant: true, px: 44, up });
      await raf();
      if (!T.xy(leaf)) continue;
      const near = front.filter((i) => i !== leaf && w.type[i] !== T.id('leaves') && R.cellPos(i).distanceTo(p0) < 7 && R.cellPos(i).distanceTo(p0) >= 1.5)
        .sort((a, b) => R.cellPos(a).distanceTo(p0) - R.cellPos(b).distanceTo(p0));
      const tappable = near.filter((i) => T.xy(i)).slice(0, 3);
      if (tappable.length < 3) continue;
      const far = front.find((i) => !A._onScreen(R.cellPos(i)) && w.type[i] !== T.id('leaves'));
      if (far === undefined) return { err: 'no off-screen frontier cell' };
      const cells = { leaves: leaf, glass: tappable[0], snow: tappable[1], rmLeaf: tappable[2], far };
      T.place(cells.glass, 'glass'); T.place(cells.snow, 'snow'); T.place(cells.rmLeaf, 'leaves'); T.place(far, 'snow');
      return { cells };
    }
    return { err: 'no tappable leaf with tappable neighbors' };
  });
  assert.ok(!pick.err, pick.err);
  await frames(page, 3);
  const C = pick.cells, out = {};

  // 1. Leaves and glass through real player taps: burst, no box chips (chipList cleared first).
  for (const mat of ['leaves', 'glass']) {
    const r = await page.evaluate(({ cell, mat }) => { window.__soft.fresh(); return window.__soft.tapBreak(cell, mat); }, { cell: C[mat], mat });
    assert.ok(r.broke, `${mat} broke by player taps (${r.taps})`);
    assert.equal(r.before.chips, 0, 'chipList cleared');
    if (mat === 'leaves') assert.ok(r.after.n - r.before.n >= 1 && r.after.n - r.before.n <= 4, `leaf bursts started, at most 4 for a crumbling canopy (${r.after.n - r.before.n})`);
    else assert.equal(r.after.n, r.before.n + 1, 'one glass burst');
    assert.ok(r.live >= 12, `${mat} burst points live (${r.live})`);
    assert.equal(r.after.chips, 0, `no box chips for a ${mat} break with a burst`);
    out[mat] = { taps: r.taps, live: r.live };
  }
  // Screenshot: freeze the bursts mid-flight while the slow software screenshot runs.
  await frames(page, 1);
  const drawn = await page.evaluate(() => {
    const A = window.__kyoob.renderer.ambient, o = A.FX0;
    let vis = 0; for (let i = 0; i < A.fx.kind.length; i++) if (A.size[o + i] > 0 && A.col[(o + i) * 4 + 3] > 0) vis++;
    A._stepSoftFx = () => {};
    return { vis, inBuffer: A.points.geometry.getAttribute('position').count === A.N };
  });
  assert.ok(drawn.vis > 10 && drawn.inBuffer, `fx points drawn in the one ambient Points buffer (${drawn.vis})`);
  await page.screenshot({ path: `${OUT}/b7-soft.png` });
  await page.evaluate(() => { delete window.__kyoob.renderer.ambient._stepSoftFx; });

  // 2. Snow at low quality: half the points (10 -> 5).
  const snow = await page.evaluate((cell) => {
    const K = window.__kyoob, T = window.__soft, g0 = K.state.meta.settings.gfx;
    K.ui.h.setting('gfx', 'low');
    T.fresh();
    const r = T.simBreak(cell, 'snow');
    K.ui.h.setting('gfx', g0);
    return r;
  }, C.snow);
  assert.ok(snow.broke, 'snow broke');
  assert.equal(snow.after.n, snow.before.n + 1, 'one snow burst');
  assert.equal(snow.live, 5, `low quality: half the snow points (${snow.live})`);

  // 3. Reduce motion: a player tap on leaves starts no burst and shows the box chips.
  const rm = await page.evaluate((cell) => {
    const K = window.__kyoob, T = window.__soft;
    K.ui.h.setting('reduceMotion', true);
    T.fresh();
    const r = T.tapBreak(cell, 'leaves');
    K.ui.h.setting('reduceMotion', false);
    return r;
  }, C.rmLeaf);
  assert.ok(rm.broke, 'reduce-motion leaf broke');
  assert.equal(rm.after.n, rm.before.n, 'reduce motion: no leaf burst');
  assert.equal(rm.live, 0, 'reduce motion: no fx points');
  assert.ok(rm.after.chips > 0, `reduce motion: box chips shown (${rm.after.chips})`);

  // 4. Off screen: no burst.
  const far = await page.evaluate((cell) => { const T = window.__soft; T.fresh(); return { on: window.__kyoob.renderer.ambient._onScreen(window.__kyoob.renderer.cellPos(cell)), ...T.simBreak(cell, 'snow') }; }, C.far);
  assert.ok(far.broke && !far.on, 'the off-screen snow broke');
  assert.equal(far.after.n, far.before.n, 'off screen: no burst');
  assert.ok(far.after.skipped >= far.before.skipped + 1, `off screen: counted as skipped ${JSON.stringify(far)}`);
  assert.equal(far.live, 0, 'off screen: no fx points');

  // 5. Rate cap: 60 bursts at once start at most 12; then every slot is free after the lifetime.
  const cap = await page.evaluate((cell) => {
    const K = window.__kyoob, A = K.renderer.ambient, T = window.__soft, p = K.renderer.cellPos(cell);
    T.fresh();
    const s0 = A.softFx.skipped;
    let started = 0; for (let k = 0; k < 60; k++) if (A.softBurst(p, ['leaves', 'glass', 'snow'][k % 3])) started++;
    return { started, skipped: A.softFx.skipped - s0, live: T.live(), notSoft: A.softBurst(p, 'stone') };
  }, C.leaves);
  assert.equal(cap.started, 12, `rate cap: 12 bursts a second (${cap.started})`);
  assert.equal(cap.skipped, 48, 'rate cap: the rest skipped');
  assert.ok(cap.live > 0, 'capped bursts are live');
  assert.equal(cap.notSoft, false, 'stone has no soft effect');
  // Longest life is 2.0 s of animation time (frames are slow on the software renderer, so wait on
  // the ambient clock); no new bursts may start meanwhile (window held full), so slots must free.
  const end = await page.evaluate(() => new Promise((ok) => {
    const A = window.__kyoob.renderer.ambient, o = A.FX0, a0 = A.time, t0 = performance.now();
    const f = () => {
      A.fxWin = A.time; A.fxWinN = 99; // hold the rate window full: crew breaks start nothing now
      if (A.time - a0 < 2.2 && performance.now() - t0 < 40000) { requestAnimationFrame(f); return; }
      let vis = 0, kind = 0; for (let i = 0; i < A.fx.kind.length; i++) { if (A.size[o + i] > 0) vis++; if (A.fx.kind[i]) kind++; }
      A.fxWin = -1e9; A.fxWinN = 0;
      ok({ live: A.fxLive, kind, vis, t: A.time });
    };
    f();
  }));
  assert.deepEqual({ live: end.live, kind: end.kind, vis: end.vis }, { live: 0, kind: 0, vis: 0 }, `slots free after the lifetime ${JSON.stringify(end)}`);
  assert.equal(errors.length, 0, `console errors: ${errors.join(' | ')}`);
  console.log('ok   b7-soft', JSON.stringify({ out, snow: snow.live, rmChips: rm.after.chips, cap, end }));
} catch (e) { fail = e; console.log('FAIL b7-soft:', e.message); }
await browser.close();
server.close();
if (fail) process.exit(1);
