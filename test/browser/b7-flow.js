// L2 (design-r7 item 4): liquids flow. Finds a pond cell with a diggable block beside it (same
// level, solid floor, open to the sky), turns the view to that block, digs it with real taps
// (the real pick), then checks: the water moves into the hole (cell types change, water count
// kept), 'flow' events mark the cells, and the chunk meshes of those cells are rebuilt.
// Usage: node test/browser/b7-flow.js   (screenshot to /tmp/engB/b7-flow.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  const cdp = await ctx.newCDPSession(page);
  const tap = async (x, y) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const found = await page.evaluate(async () => {
    const K = window.__kyoob, R = K.renderer, S = K.S, w = K.state._w, G = w.G;
    for (const c of R.ambient.clouds || []) c.gone = 999;
    const reachAir = (i) => [1, -1, G, -G, G * G, -G * G].some((d) => { const j = i + d; return j >= 0 && j < w.N && w.type[j] === 0 && w.reach[j]; });
    const solid = (j) => j >= 0 && w.type[j] !== 0 && !S.isLiquid(w.type[j]);
    // Pond cell W, block B beside it (perpendicular to W's gravity) with a solid floor, B open to the sky.
    const pairs = [];
    for (let W = 0; W < w.N && pairs.length < 200; W++) {
      if (!S.isLiquid(w.type[W])) continue;
      const dW = S.downOf(w, W);
      for (const d of [1, -1, G, -G, G * G, -G * G]) {
        const B = W + d;
        if (B < 0 || B >= w.N || Math.abs(d) === Math.abs(dW - W)) continue;
        if (!S.isLiquid(w.type[W]) || w.type[B] === 0 || S.isLiquid(w.type[B]) || !reachAir(B) || !solid(S.downOf(w, B))) continue;
        if (w.struct[B] >= 0 || w.chests.some((c) => c.cell === B)) continue;
        pairs.push({ W, B });
      }
    }
    if (!pairs.length) return { err: 'no pond edge block in this world' };
    const onCanvas = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.tagName === 'CANVAS'; };
    for (const p of pairs.filter((_, k) => k % Math.max(1, Math.floor(pairs.length / 16)) === 0)) {
      R.focusOn(R.cellPos(p.B), { instant: true, px: 48 });
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      for (let y = 140; y < innerHeight - 160; y += 7) for (let x = 20; x < innerWidth - 20; x += 7) {
        const k = R.pick(x, y);
        if (k && k.cell === p.B && onCanvas(x, y)) return { x, y, ...p, mat: w.type[p.W] };
      }
    }
    return { err: 'no pond edge block on screen' };
  });
  assert.ok(!found.err, found.err);
  // Watch the view: every markCell call and the chunk meshes of the two cells.
  const before = await page.evaluate(({ W, B, mat }) => {
    const K = window.__kyoob, R = K.renderer, w = K.state._w;
    window.__marks = [];
    const orig = R.markCell.bind(R);
    R.markCell = (i) => { window.__marks.push(i); return orig(i); };
    window.__flows = [];
    const on = K.life.onEvent.bind(K.life);
    K.life.onEvent = (ev) => { if (ev.kind === 'flow') window.__flows.push(ev); return on(ev); };
    const geo = () => [...R.chunks.values()].map((e) => e.liquid.geometry.attributes.position);
    window.__geo0 = geo();
    let n = 0; for (let i = 0; i < w.N; i++) if (w.type[i] === mat) n++;
    return { water: n, tW: w.type[W], tB: w.type[B] };
  }, found);
  // Dig the block with real taps (the pick decides the cell each time).
  let taps = 0;
  for (; taps < 400; taps++) {
    const t = await page.evaluate((B) => window.__kyoob.state._w.type[B], found.B);
    if (t === 0 || t === found.mat) break;
    await page.evaluate(() => window.__kyoob.setLastInput(performance.now()));
    await tap(found.x, found.y);
    await page.waitForTimeout(60);
  }
  // Flow: one cell per second; wait for the water to reach the hole and the view to catch up.
  await page.waitForFunction((B) => window.__flows.some((e) => e.to === B), found.B, { timeout: 8000 });
  await page.waitForTimeout(600);
  const after = await page.evaluate(({ W, B, mat }) => {
    const K = window.__kyoob, R = K.renderer, w = K.state._w;
    let n = 0; for (let i = 0; i < w.N; i++) if (w.type[i] === mat) n++;
    const now = [...R.chunks.values()].map((e) => e.liquid.geometry.attributes.position);
    const rebuilt = now.filter((p, k) => p !== window.__geo0[k]).length;
    return { water: n, tW: w.type[W], tB: w.type[B], marks: window.__marks.length, markedB: window.__marks.includes(B), dirty: R.dirtyChunks.size, rebuilt, flowQ: K.state.level.flowQ.length, flows: window.__flows.length, intoB: window.__flows.filter((e) => e.to === B).length };
  }, found);
  assert.ok(after.intoB > 0, 'water flowed into the dug cell (a flow event, seen by the view)');
  assert.ok(after.tB === 0 || after.tB === found.mat, 'the dug cell is water, or air again if the water moved on');
  assert.equal(after.water, before.water, 'water count kept (the liquid moved)');
  assert.ok(after.markedB, 'the filled cell was marked for redraw');
  assert.ok(after.rebuilt > 0, 'liquid chunk meshes were rebuilt');
  assert.equal(after.dirty, 0, 'no chunk left dirty');
  await page.screenshot({ path: `${OUT}/b7-flow.png` });
  assert.equal(errors.length, 0, `console errors: ${errors.join(' | ')}`);
  console.log('ok   b7-flow', JSON.stringify({ found, taps, before, after }));
} catch (e) { fail = e; console.log('FAIL b7-flow:', e.message); }
await browser.close();
server.close();
if (fail) process.exit(1);
