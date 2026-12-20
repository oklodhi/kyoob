// P1 (Engineer B): landing ring. Opens Crew, chooses Villager, taps the planet with a real touch:
// the crew unit drops in, and the landing ring (one pooled mesh, 'landRing') shows at the tap cell
// and is gone within 1 s. Then a tap on the sky while placing says "Can't place here", and a tap
// on a spot that can't take crew shows the red ring.
// Usage: node test/browser/b7-place.js   (screenshot to /tmp/engB/b7-place.png)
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
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const top = await page.evaluate(([x, y, sel]) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest(sel)); }, [x, y, sel]);
  assert.ok(top, `${sel} not covered`);
  await page.mouse.click(x, y);
}
// Samples the ring each frame in the page until it has shown and gone (at most ms milliseconds).
// The software renderer on 2 cores draws only a few frames a second, so this waits generously.
const watchRing = (page, ms) => page.evaluate((ms) => new Promise((ok) => {
  const L = window.__kyoob.life, s = [], t0 = performance.now();
  let shown = false;
  const step = () => {
    const m = L.landMesh, t = performance.now() - t0, vis = !!(m && m.visible);
    s.push({ t, vis, cell: L.land ? L.land.cell : -1, ok: L.land ? L.land.ok : null, a: m ? m.material.opacity : 0, sc: m ? m.scale.x : 0 });
    shown = shown || vis;
    if (t < ms && !(shown && !vis)) requestAnimationFrame(step); else ok(s);
  };
  step();
}), ms);

try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  const cdp = await ctx.newCDPSession(page);
  const tap = async (x, y) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  // Open ground near the screen center, a solid/unreachable spot, and a sky spot (all over the canvas).
  out.spots = await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer, w = K.state._w;
    K.state.persist.shards = 1e6;
    for (const c of R.ambient.clouds || []) c.gone = 999;
    const onCanvas = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.tagName === 'CANVAS'; };
    const cx = innerWidth / 2, cy = innerHeight / 2;
    let good = null, sky = null;
    for (let r = 0; r < 200 && !good; r += 6) for (let a = 0; a < 12 && !good; a++) {
      const x = cx + r * Math.cos(a / 12 * Math.PI * 2), y = cy + r * Math.sin(a / 12 * Math.PI * 2);
      const p = R.pick(x, y);
      if (p && p.air >= 0 && w.type[p.air] === 0 && w.reach[p.air] && onCanvas(x, y)) good = { x, y, cell: p.air };
    }
    for (let y = 120; y < innerHeight - 120 && !sky; y += 20) for (const x of [12, innerWidth - 12]) {
      if (!sky && !R.pick(x, y) && onCanvas(x, y)) sky = { x, y };
    }
    return { good, sky };
  });
  assert.ok(out.spots.good, 'found open ground on screen');
  assert.ok(out.spots.sky, 'found sky on screen');

  // Crew sheet → Villager → placing banner.
  await clickAt(page, '#dCrew');
  await page.waitForTimeout(450);
  await clickAt(page, '[data-act="place"][data-k="0"]');
  await page.waitForTimeout(250);
  assert.equal(await page.locator('#placing').isVisible(), true, 'placing banner shows');
  const n0 = await page.evaluate(() => window.__kyoob.state.level.units.length);

  const { x, y, cell } = out.spots.good;
  const watch = watchRing(page, 8000); // samples every frame in the page from before the tap
  await tap(x, y);
  // The new unit, read right after the tap (crew walk off to work soon after).
  out.unit = await page.evaluate((cell) => {
    const K = window.__kyoob, L = K.state.level, u = L.units.find((v) => v.id === L.nextUnit - 1), m = K.life.landMesh;
    return { n: L.units.length, here: !!u && u.type === 0 && u.pos === cell, pos: u && u.pos };
  }, cell);
  const samples = await watch;
  const shown = samples.filter((s) => s.vis);
  assert.ok(shown.length > 0, `landing ring became visible: ${samples.length} frames, last ${JSON.stringify(samples.at(-1))}`);
  const seen = shown[0];
  Object.assign(out.unit, await page.evaluate(() => { const K = window.__kyoob, m = K.life.landMesh; return { draws: m.parent === K.renderer.planet, name: m.name }; }));
  const gone = samples.find((s) => !s.vis && s.t > seen.t);
  out.ring = { seen, frames: shown.length, life: gone ? gone.t - seen.t : null, peak: Math.max(...shown.map((s) => s.a)) };
  assert.equal(seen.cell, cell, 'ring at the tap cell');
  assert.equal(seen.ok, true, 'gold ring for a good placement');
  assert.equal(out.unit.n - n0, 1, 'one crew unit placed');
  assert.ok(out.unit.here, `a villager at the tap cell (${out.unit.pos} vs ${cell})`);
  assert.equal(out.unit.name, 'landRing');
  assert.ok(out.unit.draws, 'ring is one pooled mesh on the planet');
  assert.ok(gone && gone.t - seen.t < 1000, `ring gone within 1 s (${out.ring.life} ms after it showed)`);
  const shrinkFree = samples.filter((s) => s.vis);
  for (let i = 1; i < shrinkFree.length; i++) assert.ok(shrinkFree[i].a <= shrinkFree[i - 1].a + 1e-6, 'ring fades (alpha never rises)');

  // Screenshot mid-animation: a second real tap, and the ring is held at 0.25 s of its 0.6 s while
  // the (slow, software) screenshot is taken.
  await tap(x, y);
  await page.waitForFunction(() => { const m = window.__kyoob.life.landMesh; return m && m.visible; }, null, { timeout: 3000, polling: 'raf' });
  await page.evaluate(() => { const L = window.__kyoob.life; window.__hold = true; Object.defineProperty(L.land, 't0', { get: () => performance.now() - (window.__hold ? 250 : 1e4) }); });
  await page.waitForTimeout(900); // a few slow frames, so the held ring is drawn
  out.shot = await page.evaluate(() => { const L = window.__kyoob.life, m = L.landMesh; return { vis: m.visible, a: m.material.opacity, sc: m.scale.x }; });
  await page.screenshot({ path: `${OUT}/b7-place.png` });
  await page.evaluate(() => { window.__hold = false; });
  await page.waitForFunction(() => !window.__kyoob.life.landMesh.visible, null, { timeout: 2000 });
  out.unit.n = await page.evaluate(() => window.__kyoob.state.level.units.length);

  // Sky tap while placing: message, placing stays open, nothing placed.
  await tap(out.spots.sky.x, out.spots.sky.y);
  await page.waitForTimeout(300);
  out.sky = await page.evaluate(() => ({ toast: document.getElementById('toasts').textContent, n: window.__kyoob.state.level.units.length, placing: !document.getElementById('placing').hidden }));
  assert.ok(out.sky.toast.includes("Can't place here"), `sky tap message: ${out.sky.toast}`);
  assert.equal(out.sky.n, out.unit.n, 'sky tap places nothing');
  assert.equal(out.sky.placing, true, 'placing stays open');

  // A spot that can't take crew (the game's own handler, a sealed cell): red ring on it.
  out.red = await page.evaluate(async () => {
    const K = window.__kyoob, L = K.life;
    let c = -1; const w = K.state._w;
    for (let i = 0; i < w.N && c < 0; i++) if (w.type[i] !== 0) { const up = L.upFor(i); const G = w.G; const a = i + up.x + G * (up.y + G * up.z); if (a >= 0 && a < w.N && w.type[a] === 0 && w.reach[a]) c = i; }
    L.landRing(c, false, true);
    await new Promise((ok) => requestAnimationFrame(() => ok()));
    return { vis: L.landMesh.visible, ok: L.land.ok, color: '#' + L.landMesh.material.color.getHexString() };
  });
  assert.equal(out.red.vis, true);
  assert.equal(out.red.ok, false);
  assert.equal(out.red.color, '#ff3b30', 'failed placement ring is red');

  // Reduce motion: still ring (full size, steady alpha), still gone within 1 s.
  out.still = await page.evaluate(async () => {
    const K = window.__kyoob, L = K.life;
    document.body.classList.add('reduce-motion');
    L.landRing(L.land ? L.land.cell : K.state.level.units[0].pos, true);
    const a = [];
    for (let k = 0; k < 6; k++) { await new Promise((ok) => requestAnimationFrame(ok)); if (L.land && L.land.t < 0.55) a.push([L.landMesh.material.opacity, L.landMesh.scale.x]); }
    await new Promise((ok) => setTimeout(ok, 700));
    document.body.classList.remove('reduce-motion');
    return { a, after: L.landMesh.visible };
  });
  assert.ok(out.still.a.length > 0 && out.still.a.every(([o, s]) => o === out.still.a[0][0] && s === 1), `still ring: ${JSON.stringify(out.still.a)}`);
  assert.equal(out.still.after, false, 'still ring goes away');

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
