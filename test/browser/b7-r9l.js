// R9-L: liquids can be broken (owner request: "hitting water does not do anything"). On the built
// page: (1) real touches on a water cell found through the real pick, until it breaks; (2) a crew
// unit empties a small sealed pool (18 cells) through the game's own sim; (3) a world cleared to
// 100% has 0 liquid cells and the view draws no liquid faces.
// Usage: node test/browser/b7-r9l.js   (screenshots to /tmp/engB/b7-r9l-*.png)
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
  const frames = (n = 2) => page.evaluate((k) => new Promise((ok) => { let i = 0; const f = () => (++i >= k ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

  // 1. Tap water until it breaks.
  const found = await page.evaluate(async () => {
    const K = window.__kyoob, R = K.renderer, w = K.state._w, G = w.G;
    for (const c of R.ambient.clouds || []) c.gone = 999;
    const cells = [];
    for (let i = 0; i < w.N && cells.length < 400; i++) {
      if (w.type[i] !== K.MATERIALS.findIndex((m) => m.name === 'water')) continue;
      for (const d of [1, -1, G, -G, G * G, -G * G]) { const j = i + d; if (j >= 0 && j < w.N && w.type[j] === 0 && w.reach[j]) { cells.push(i); break; } }
    }
    if (!cells.length) return { err: 'no visible water' };
    const onCanvas = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.tagName === 'CANVAS'; };
    for (const cell of cells.filter((_, k) => k % Math.max(1, Math.floor(cells.length / 12)) === 0)) {
      R.focusOn(R.cellPos(cell), { instant: true, px: 48 });
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      for (let y = 140; y < innerHeight - 160; y += 9) for (let x = 20; x < innerWidth - 20; x += 9) {
        const p = R.pick(x, y);
        if (p && p.cell >= 0 && p.liquid === p.cell && onCanvas(x, y)) return { x, y, cell: p.cell, hp: w.hp[p.cell] };
      }
    }
    return { err: 'no water on screen' };
  });
  assert.ok(!found.err, found.err);
  await page.evaluate(() => window.__kyoob.setLastInput(performance.now()));
  const dug0 = await page.evaluate(() => window.__kyoob.state.persist.stats.matBlocks.water || 0);
  let taps = 0, dug = dug0;
  while (dug === dug0 && taps < 30) {
    await tap(found.x, found.y); taps++;
    await frames(2);
    dug = await page.evaluate(() => window.__kyoob.state.persist.stats.matBlocks.water || 0);
  }
  // User tester (WIP build): "water broke only after 30 clicks". Each click did break a cell, but
  // a 1-deep pond slid sideways into the hole within a second, so the clicked spot looked untouched.
  // A tap must break the water within the hits its hit points imply, and the dent must stay.
  const per = await page.evaluate(() => { const K = window.__kyoob; return K.S.toolMult(K.state, 'p', K.MATERIALS.findIndex((m) => m.name === 'water')); });
  const needReal = Math.ceil(found.hp / (5 * per) - 1e-9); // GAME.playerHitsPerTap = 5 hits a tap
  assert.equal(dug, dug0 + 1, `the water broke after ${taps} taps`);
  assert.ok(taps <= needReal, `broke in ${taps} taps; its hit points imply ${needReal}`);
  assert.equal(taps, 1, 'one tap scoops water in world 1');
  await page.waitForTimeout(2500); // flow ticks once a second: give the pond time to refill, if it would
  const cellNow = await page.evaluate((c) => window.__kyoob.state._w.type[c], found.cell);
  assert.equal(cellNow, 0, 'the tapped cell stays a dent (no sideways refill)');
  await page.screenshot({ path: `${OUT}/b7-r9l-tap.png` });

  // 2. A crew unit empties a small pool (the game's own sim, stepped in the page).
  const pool = await page.evaluate(() => {
    const K = window.__kyoob, S = K.S, s = K.state, w = s._w, G = w.G;
    const MAT = Object.fromEntries(K.MATERIALS.map((m, i) => [m.name, i]));
    const hi = w.m + w.P - 1, mid = w.m + (w.P >> 1);
    const F = (u, v, d) => (mid + u) + G * ((hi - 6 - d) + G * (mid + v)); // face +y
    // Crafted cells keep the world's totals honest: each set() swaps the old hit points for the new.
    const set = (i, t, hp) => { if (w.hp[i] > 0) { w.totalHp -= w.hp[i]; w.blockCount--; } w.type[i] = t; w.hp[i] = hp; if (hp > 0) { w.totalHp += hp; w.blockCount++; } };
    for (let u = -4; u <= 4; u++) for (let v = -4; v <= 4; v++) for (let d = -6; d <= 6; d++) { const i = F(u, v, d); set(i, MAT.core, 0); w.frontier.delete(i); }
    for (let d = -6 - w.m; d <= -7; d++) { const i = F(0, 0, d); if (w.type[i] && !K.MATERIALS[w.type[i]].core) S.devBreak(s, i); }
    const box = [];
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (let d = 1; d <= 2; d++) { const i = F(u, v, d); set(i, MAT.water, 2 * w.scale); box.push(i); }
    for (let d = -6; d <= 0; d++) set(F(0, 0, d), MAT.stone, K.MATERIALS[MAT.stone].hp * w.scale);
    for (let d = -6; d <= 0; d++) S.devBreak(s, F(0, 0, d)); // the shaft, opened from the sky down
    for (const i of box) K.renderer.markCell(i);
    const stand = F(0, 0, 0);
    s.persist.shards = Math.max(s.persist.shards, 1e9);
    const r = S.placeCrew(s, 0, stand);
    if (!r.ok) return { err: 'crew not placed: ' + r.reason + ' reach ' + w.reach[stand] };
    const water = () => { let n = 0; for (let u = -4; u <= 4; u++) for (let v = -4; v <= 4; v++) for (let d = -6; d <= 6; d++) if (w.type[F(u, v, d)] === MAT.water) n++; return n; };
    const w0 = water(), dug0 = s.persist.stats.matBlocks.water || 0;
    let t = 0, max = w0;
    while (water() > 0 && t < 3600) { S.step(s, 1, { online: true }); t++; max = Math.max(max, water()); }
    K.drain();
    return { w0, left: water(), sec: t, max, dug: (s.persist.stats.matBlocks.water || 0) - dug0, unit: s.level.units[0].type };
  });
  assert.ok(!pool.err, pool.err);
  assert.equal(pool.w0, 18, 'an 18-cell pool');
  assert.equal(pool.left, 0, `the villager emptied the pool in ${pool.sec} s`);
  assert.equal(pool.max, 18, 'the pool volume never rose');
  assert.equal(pool.dug, 18, 'exactly 18 water cells dug');
  await frames(4);
  await page.screenshot({ path: `${OUT}/b7-r9l-pool.png` });

  // 3. Clear the world to 100%: no liquid cell is left and no liquid face is drawn.
  const clear = await page.evaluate(async () => {
    const K = window.__kyoob, S = K.S, s = K.state, w = s._w;
    let liq0 = 0;
    for (let i = 0; i < w.N; i++) if (S.isLiquid(w.type[i])) liq0++;
    for (let k = 0; k < 400; k++) {
      S.devDigTo(s, 1.0);
      if (!s.level.flowQ.length && !s.level.fallQ.length) break;
      S.step(s, 1, { online: true });
    }
    S.devDigTo(s, 1.0);
    K.drain();
    const t0 = performance.now(); // the view rebuilds a few chunks a frame
    while ((K.renderer.dirtyChunks.size || performance.now() - t0 < 300) && performance.now() - t0 < 60000) await new Promise((ok) => requestAnimationFrame(ok));
    let liq = 0;
    for (let i = 0; i < w.N; i++) if (S.isLiquid(w.type[i])) liq++;
    const faces = [...K.renderer.chunks.values()].reduce((n, e) => n + (e.liquid.geometry.attributes.position ? e.liquid.geometry.attributes.position.count : 0), 0);
    return { liq0, liq, progress: S.progress(s), frontier: w.frontier.size, faces, dirty: K.renderer.dirtyChunks.size };
  });
  assert.ok(clear.liq0 > 0, 'the world had liquid');
  assert.equal(clear.liq, 0, 'no liquid cell left at 100%');
  assert.ok(clear.progress >= 1 - 1e-9, `progress ${clear.progress}`);
  assert.equal(clear.dirty, 0, 'the view caught up');
  assert.equal(clear.faces, 0, 'the view draws no liquid');
  await page.screenshot({ path: `${OUT}/b7-r9l-clear.png` });
  assert.equal(errors.length, 0, `console errors: ${errors.join(' | ')}`);
  console.log('ok   b7-r9l', JSON.stringify({ tap: { taps, cell: found.cell, after: cellNow }, pool, clear }));
} catch (e) { fail = e; console.log('FAIL b7-r9l:', e.message); }
await browser.close();
server.close();
if (fail) process.exit(1);
