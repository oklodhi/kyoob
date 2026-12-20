// P2 (Engineer B): placing zoom. From the default full-planet view, Crew > Villager, one real tap:
// the camera eases in (distance drops), the landing cell sits near the screen center during the
// hold, then the camera eases back to the player's distance (±5%) and pan, with the planet's
// rotation (roll) untouched. Then 3 quick taps in a row: one zoom-in/out cycle, not three.
// Usage: node test/browser/b7-place-zoom.js   (screenshot to /tmp/engB/b7-place-zoom.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};

async function clickAt(page, sel) {
  const box = await page.locator(sel).first().boundingBox();
  assert.ok(box, `${sel} on screen`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

// Records the camera each frame in the page: distance, pan, rotation, and the screen spot of a cell.
const startTrace = (page, cell) => page.evaluate((cell) => {
  const K = window.__kyoob, R = K.renderer, tr = window.__trace = [], t0 = performance.now();
  window.__tracing = true;
  const step = () => {
    const s = cell >= 0 ? R.toScreen(R.toWorld(R.cellPos(cell))) : null;
    tr.push({ t: performance.now() - t0, d: R.dist, px: R.pan.x, py: R.pan.y, q: R.rot.toArray(), sx: s && s.x, sy: s && s.y, z: !!R._place, back: !!(R._place && R._place.back) });
    if (window.__tracing) requestAnimationFrame(step);
  };
  step();
}, cell);
const stopTrace = (page) => page.evaluate(() => { window.__tracing = false; return window.__trace; });
// Zoom cycles in a trace: count the times the distance went below 80% of the start and came back.
const cycles = (tr, d0) => { let n = 0, inside = false; for (const s of tr) { if (!inside && s.d < d0 * 0.8) { inside = true; n++; } else if (inside && s.d > d0 * 0.95) inside = false; } return n; };
const qdiff = (a, b) => 1 - Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);

try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  const cdp = await ctx.newCDPSession(page);
  const tap = async (x, y) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  // Open ground a little off center (so the zoom has to pan to it), on the canvas.
  const findSpots = () => page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer, w = K.state._w;
    const onCanvas = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.tagName === 'CANVAS'; };
    const cx = innerWidth / 2, cy = innerHeight / 2, spots = [];
    for (let r = 40; r < 200 && spots.length < 3; r += 8) for (let a = 0; a < 12 && spots.length < 3; a++) {
      const x = cx + r * Math.cos(a / 12 * Math.PI * 2), y = cy + r * Math.sin(a / 12 * Math.PI * 2);
      const p = R.pick(x, y);
      if (p && p.air >= 0 && w.type[p.air] === 0 && w.reach[p.air] && onCanvas(x, y) && !spots.some((s) => s.cell === p.air)) spots.push({ x, y, cell: p.air });
    }
    return spots;
  });
  out.view0 = await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer;
    K.state.persist.shards = 1e6;
    for (const c of R.ambient.clouds || []) c.gone = 999;
    return { d: R.dist, far: R.fitDistance(), pan: [R.pan.x, R.pan.y], q: R.rot.toArray(), w: innerWidth, h: innerHeight };
  });
  assert.ok(Math.abs(out.view0.d - out.view0.far) / out.view0.far < 0.02, 'starts at the full-planet view');
  const spots = await findSpots();
  assert.ok(spots.length >= 1, 'found open ground on screen');

  await clickAt(page, '#dCrew');
  await page.waitForTimeout(450);
  await clickAt(page, '[data-act="place"][data-k="0"]');
  await page.waitForTimeout(250);
  assert.equal(await page.locator('#placing').isVisible(), true, 'placing banner shows');

  // --- One placement ---
  const s0 = spots[0];
  await startTrace(page, s0.cell);
  await tap(s0.x, s0.y);
  const tapAt = await page.evaluate(() => performance.now());
  out.placed = await page.evaluate((cell) => { const L = window.__kyoob.state.level, u = L.units.find((v) => v.id === L.nextUnit - 1); return !!u && u.pos === cell; }, s0.cell);
  assert.ok(out.placed, 'a villager at the tap cell');
  // During the hold (eased in, not yet going back): screenshot.
  await page.waitForFunction((d0) => { const R = window.__kyoob.renderer; if (R._place && !R._place.back && !R._focus && R.dist < d0 * 0.8) { R._place.until = Infinity; return true; } return false; }, out.view0.d, { timeout: 4000, polling: 'raf' });
  out.hold = await page.evaluate((cell) => { const R = window.__kyoob.renderer, s = R.toScreen(R.toWorld(R.cellPos(cell))); return { d: R.dist, sx: s.x, sy: s.y, back: R._place.back }; }, s0.cell);
  // The (slow, software) screenshot can outlast the hold: the wait above holds it open (until =
  // Infinity) while the screenshot is taken; then it ends.
  await page.waitForTimeout(1200); // a few slow frames, so the zoomed view is drawn
  await page.screenshot({ path: `${OUT}/b7-place-zoom.png` });
  await page.evaluate(() => { window.__kyoob.renderer._place.until = performance.now(); });
  await page.waitForFunction(() => !window.__kyoob.renderer._place, null, { timeout: 6000, polling: 'raf' });
  const tr1 = await stopTrace(page);
  const hold = tr1.filter((s) => s.z && !s.back), back = tr1.filter((s) => s.back), end = tr1.at(-1);
  const minD = Math.min(...tr1.map((s) => s.d));
  out.one = {
    minD, ratio: minD / out.view0.d, hold: out.hold,
    center: [Math.abs(out.hold.sx - out.view0.w / 2) / out.view0.w, Math.abs(out.hold.sy - out.view0.h / 2) / out.view0.h],
    backMs: back.length ? (tr1.find((s) => s.t >= back[0].t && Math.abs(s.d - out.view0.d) / out.view0.d <= 0.05) || end).t - back[0].t : 0, backT: back.map((s) => [Math.round(s.t), Math.round(s.d)]), endD: end.d, endPan: [end.px, end.py], rot: Math.max(...tr1.map((s) => qdiff(s.q, out.view0.q))),
    cycles: cycles(tr1, out.view0.d), holdMs: hold.length ? hold.at(-1).t - hold[0].t : 0,
  };
  assert.ok(out.one.ratio < 0.8, `zoomed in (min distance ${out.one.ratio.toFixed(2)} of start)`);
  assert.equal(out.hold.back, false, 'measured during the hold');
  assert.ok(out.one.center[0] < 0.2 && out.one.center[1] < 0.2, `landing cell near the screen center during the hold (${out.one.center.map((v) => v.toFixed(2))})`);
  assert.ok(out.one.backMs > 0 && out.one.backMs < 1200, `eased back within ~1 s of the hold (${Math.round(out.one.backMs)} ms)`);
  assert.ok(Math.abs(end.d - out.view0.d) / out.view0.d <= 0.05, `distance back to the start ±5% (${end.d.toFixed(2)} vs ${out.view0.d.toFixed(2)})`);
  assert.ok(Math.hypot(end.px - out.view0.pan[0], end.py - out.view0.pan[1]) < 0.3, 'pan back to the start');
  assert.ok(out.one.rot < 1e-6, `planet rotation (roll) untouched (${out.one.rot})`);
  assert.equal(out.one.cycles, 1, 'one zoom cycle');

  // --- Three in a row, quickly: one zoom in, one zoom out ---
  await page.waitForTimeout(300);
  const spots3 = await findSpots();
  assert.ok(spots3.length >= 3, 'three open spots');
  const v1 = await page.evaluate(() => { const R = window.__kyoob.renderer; return { d: R.dist, q: R.rot.toArray() }; });
  const n0 = await page.evaluate(() => window.__kyoob.state.level.units.length);
  await startTrace(page, -1);
  // Tap 1: a real touch at the full view. Taps 2 and 3 follow 0.6 s apart. This machine draws a
  // frame only every ~0.5-0.8 s, and each DevTools round trip waits for one, so they are sent as
  // pointer events from the page (same input handler), each aimed at its cell as it is on screen then.
  await tap(spots3[0].x, spots3[0].y);
  out.taps23 = await page.evaluate(async ([cells, cx, cy]) => {
    const R = window.__kyoob.renderer, cv = document.querySelector('canvas'), done = [];
    cv.setPointerCapture = () => {}; // synthetic pointer ids cannot be captured
    for (const cell of cells) {
      await new Promise((ok) => setTimeout(ok, 600));
      const s = R.toScreen(R.toWorld(R.cellPos(cell)));
      const e = document.elementFromPoint(s.x, s.y), p = R.pick(s.x, s.y);
      const [x, y] = e === cv && p && p.air >= 0 ? [s.x, s.y] : [cx, cy];
      const o = { pointerId: 9, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true };
      cv.dispatchEvent(new PointerEvent('pointerdown', o));
      cv.dispatchEvent(new PointerEvent('pointerup', o));
      done.push(Math.round(performance.now()));
    }
    delete cv.setPointerCapture;
    return done;
  }, [[spots3[1].cell, spots3[2].cell], out.view0.w / 2, out.view0.h / 2]);
  const n3 = await page.evaluate(() => window.__kyoob.state.level.units.length);
  await page.waitForFunction(() => !window.__kyoob.renderer._place, null, { timeout: 8000, polling: 'raf' });
  const tr3 = await stopTrace(page);
  out.three = { placed: n3 - n0, cycles: cycles(tr3, v1.d), endD: tr3.at(-1).d, d0: v1.d, rot: Math.max(...tr3.map((s) => qdiff(s.q, v1.q))) };
  assert.equal(out.three.placed, 3, 'three villagers placed');
  assert.equal(out.three.cycles, 1, `one zoom-in/out cycle for three taps (${out.three.cycles})`);
  assert.ok(Math.abs(out.three.endD - v1.d) / v1.d <= 0.05, 'back to the start distance');
  assert.ok(out.three.rot < 1e-6, 'rotation untouched');

  out.errors = errors;
  assert.deepEqual(errors, []);
  await ctx.close();
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
