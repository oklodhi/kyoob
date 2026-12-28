// L1 (design-r7 item 4) + R9-L: liquids can be broken. Turns the view to a pond, finds a water cell
// on screen through the real pick, taps it with a real touch, and checks: one tap scoops the water
// in world 1 (it breaks: Dug +1, a dig tap, progress and shards +2 × scale), and every hit still
// splashes (the pooled 'splashRing' at that cell, droplets in the ambient debris).
// Usage: node test/browser/b7-liquid.js   (screenshot to /tmp/engB/b7-liquid.png)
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
    const K = window.__kyoob, R = K.renderer;
    for (const c of R.ambient.clouds || []) c.gone = 999;
    // Visible liquid cells: liquid with open, reached air on some side. Tested via the material
    // table the renderer uses (a liquid gets the liquid mesh).
    const liquidCells = () => {
      const w = K.state._w, out = [];
      const G = w.G;
      for (let i = 0; i < w.N && out.length < 400; i++) {
        const t = w.type[i];
        if (!t || !K.S.isLiquid(t)) continue;
        for (const d of [1, -1, G, -G, G * G, -G * G]) { const j = i + d; if (j >= 0 && j < w.N && w.type[j] === 0 && w.reach[j]) { out.push(i); break; } }
      }
      return out;
    };
    const cells = liquidCells();
    if (!cells.length) return { err: 'no visible liquid in this world' };
    const onCanvas = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.tagName === 'CANVAS'; };
    for (const cell of cells.filter((_, k) => k % Math.max(1, Math.floor(cells.length / 12)) === 0)) {
      R.focusOn(R.cellPos(cell), { instant: true, px: 48 });
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      // Scan the screen for a point whose real pick lands on a liquid.
      for (let y = 140; y < innerHeight - 160; y += 9) for (let x = 20; x < innerWidth - 20; x += 9) {
        const p = R.pick(x, y);
        if (p && p.cell >= 0 && p.liquid === p.cell && onCanvas(x, y)) {
          const w = K.state._w;
          return { x, y, cell: p.cell, type: w.type[p.cell], hp: w.hp[p.cell] };
        }
      }
    }
    return { err: 'no liquid on screen' };
  });
  assert.ok(!found.err, found.err);
  await page.evaluate(() => window.__kyoob.setLastInput(performance.now()));
  const before = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state;
    return { dealt: s.level.dealt, shards: s.persist.shards, taps: s.persist.stats.taps, blocks: s.persist.stats.blocks, water: s.persist.stats.matBlocks.water || 0, splashes: K.life.splashes || 0, chips: K.renderer.ambient.chipList.length, scale: s._w.scale, units: s.level.units.length };
  });
  // Watch the splash ring from before the tap, every frame.
  const watch = page.evaluate(() => new Promise((ok) => {
    const L = window.__kyoob.life, t0 = performance.now(), s = [];
    const step = () => {
      const m = L.splashMesh, vis = !!(m && m.visible);
      s.push({ t: performance.now() - t0, vis, cell: L.splashFx ? L.splashFx.cell : -1, a: m ? m.material.opacity : 0 });
      if (performance.now() - t0 < 4000 && !(s.some((x) => x.vis) && !vis)) requestAnimationFrame(step); else ok(s);
    };
    step();
  }));
  await tap(found.x, found.y);
  const after = await page.evaluate((cell) => {
    const K = window.__kyoob, s = K.state, w = s._w;
    return { type: w.type[cell], hp: w.hp[cell], dealt: s.level.dealt, shards: s.persist.shards, taps: s.persist.stats.taps, blocks: s.persist.stats.blocks, water: s.persist.stats.matBlocks.water || 0, splashes: K.life.splashes || 0, chips: K.renderer.ambient.chipList.length };
  }, found.cell);
  const samples = await watch;
  const shown = samples.filter((x) => x.vis);
  const hp = 2 * before.scale; // water hp 2 × the world's block scale; one tap (5 hits) scoops it
  assert.equal(before.units, 0, 'no crew yet (shards come from the tap only)');
  assert.equal(after.water, before.water + 1, 'the water broke: Dug water +1');
  assert.equal(after.blocks, before.blocks + 1, 'one block dug');
  assert.equal(after.taps, before.taps + 1, 'a dig tap');
  assert.ok(Math.abs(after.dealt - before.dealt - hp) < 1e-6, `progress +${after.dealt - before.dealt} = 2 × scale`);
  assert.ok(Math.abs(after.shards - before.shards - hp) < 1e-6, `shards +${after.shards - before.shards} = 2 × scale`);
  assert.ok(after.type === 0 || after.hp > hp - 1e-6, 'the cell is air (or full water that flowed in)');
  assert.ok(after.splashes >= before.splashes + 2, 'the hit splashes and the break splashes again (bigger)');
  assert.ok(after.chips > before.chips || shown.length > 0, 'droplets or ring shown');
  assert.ok(shown.length > 0, `splash ring became visible (${samples.length} frames)`);
  assert.equal(shown[0].cell, found.cell, 'splash ring at the tapped cell');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/b7-liquid.png` });
  assert.equal(errors.length, 0, `console errors: ${errors.join(' | ')}`);
  console.log('ok   b7-liquid', JSON.stringify({ found, before, after, ring: { frames: shown.length, first: shown[0] } }));
} catch (e) { fail = e; console.log('FAIL b7-liquid:', e.message); }
await browser.close();
server.close();
if (fail) process.exit(1);
