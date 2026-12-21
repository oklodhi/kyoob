// L3 (design-r7 item 4): sand and gravel fall. Finds a sand/gravel block A resting on a plain
// block B (B = the cell under A along its face gravity) with B open to the outside air on a side,
// turns the view to B, digs B with real taps (the real pick), then checks: A falls into B's cell
// ('fall' events seen by the view, cells marked), totals and progress do not drop, no chunk is
// left dirty, and a dust puff is spawned where it lands.
// Usage: node test/browser/b7-fall.js   (screenshot to /tmp/engB/b7-fall.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
// Find A over B, with B on screen at a point where the pick returns B.
const FIND = async () => {
  const K = window.__kyoob, R = K.renderer, S = K.S, w = K.state._w, G = w.G;
  for (const c of R.ambient.clouds || []) c.gone = 999;
  const D6 = [1, -1, G, -G, G * G, -G * G];
  const pairs = [];
  for (let A = 0; A < w.N && pairs.length < 300; A++) {
    if (!S.isFalling(w.type[A])) continue;
    const B = S.downOf(w, A), t = B >= 0 ? w.type[B] : 0;
    if (!t || S.isFalling(t) || S.isLiquid(t)) continue;
    if (w.struct[B] >= 0 || w.chests.some((c) => c.cell === B || c.cell === A)) continue;
    const dB = S.downOf(w, B);
    const side = D6.find((d) => { const j = B + d; return j !== A && j !== dB && j >= 0 && j < w.N && w.type[j] === 0 && w.reach[j]; });
    if (side !== undefined) pairs.push({ A, B, side: B + side });
  }
  if (!pairs.length) return { err: 'none' };
  const onCanvas = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.tagName === 'CANVAS'; };
  for (const p of pairs.filter((_, k) => k % Math.max(1, Math.floor(pairs.length / 24)) === 0)) {
    R.focusOn(R.cellPos(p.side), { instant: true, px: 48 });
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    for (let y = 140; y < innerHeight - 160; y += 6) for (let x = 20; x < innerWidth - 20; x += 6) {
      const k = R.pick(x, y);
      if (k && k.cell === p.B && onCanvas(x, y)) return { x, y, ...p, matA: w.type[p.A] };
    }
  }
  return { err: 'no sand-over-block spot on screen' };
};
try {
  let { page, errors, ctx } = await open(browser, url + '/', PHONE);
  let found = await page.evaluate(FIND);
  if (found.err) {
    // This random world has no such spot: load a known seed (world 1 has sand over open blocks).
    await page.evaluate(() => { const K = window.__kyoob; K.saves.save(K.S.newRun('b7f4')); K.saves.blocked = 'test'; });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__kyoob && window.__kyoob.state, null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    found = await page.evaluate(FIND);
  }
  assert.ok(!found.err, found.err);
  const cdp = await ctx.newCDPSession(page);
  const tap = async (x, y) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const before = await page.evaluate(({ A, B }) => {
    const K = window.__kyoob, R = K.renderer, w = K.state._w, S = K.S;
    window.__marks = [];
    const orig = R.markCell.bind(R);
    R.markCell = (i) => { window.__marks.push(i); return orig(i); };
    window.__falls = [];
    const on = K.life.onEvent.bind(K.life);
    K.life.onEvent = (ev) => { if (ev.kind === 'fall') window.__falls.push(ev); return on(ev); };
    const amb = R.ambient;
    window.__chips0 = amb && amb.chipList ? amb.chipList.length : -1;
    let n = 0; for (let i = 0; i < w.N; i++) if (S.isFalling(w.type[i])) n++;
    return { falling: n, totalHp: w.totalHp, blocks: w.blockCount, shown: S.shownProgress(K.state), tA: w.type[A], tB: w.type[B] };
  }, found);
  // Dig B with real taps.
  let taps = 0;
  for (; taps < 400; taps++) {
    const t = await page.evaluate(({ A, B }) => { const w = window.__kyoob.state._w; return window.__falls.length ? -1 : w.type[B]; }, found);
    if (t === 0 || t === -1) break;
    await page.evaluate(() => window.__kyoob.setLastInput(performance.now()));
    await tap(found.x, found.y);
    await page.waitForTimeout(60);
  }
  await page.waitForFunction((A) => window.__falls.some((e) => e.from === A), found.A, { timeout: 8000 });
  await page.waitForTimeout(1500); // let it come to rest and the view catch up
  const after = await page.evaluate(({ A, B }) => {
    const K = window.__kyoob, R = K.renderer, w = K.state._w, S = K.S;
    let n = 0; for (let i = 0; i < w.N; i++) if (S.isFalling(w.type[i])) n++;
    return { falling: n, totalHp: w.totalHp, blocks: w.blockCount, shown: S.shownProgress(K.state), tA: w.type[A], tB: w.type[B],
      falls: window.__falls.length, fromA: window.__falls.find((e) => e.from === A), lands: window.__falls.filter((e) => e.land).length,
      markedB: window.__marks.includes(B), markedA: window.__marks.includes(A), dirty: R.dirtyChunks.size, fallQ: K.state.level.fallQ.length };
  }, found);
  assert.equal(after.fromA.to, found.B, 'the block fell into the dug cell');
  assert.notEqual(after.tB, 0, 'the dug cell is filled (the block, or the next one of its column)');
  assert.ok(after.lands >= 1, 'it landed (dust puff event)');
  assert.equal(after.falling, before.falling, 'no sand or gravel lost or made: the same block moved');
  assert.equal(after.totalHp, before.totalHp, 'totals unchanged');
  assert.ok(after.shown >= before.shown, 'progress never shows lower');
  assert.ok(after.markedA && after.markedB, 'both cells marked for redraw');
  assert.equal(after.dirty, 0, 'no chunk left dirty');
  assert.equal(after.fallQ, 0, 'at rest');
  await page.screenshot({ path: `${OUT}/b7-fall.png` });
  assert.equal(errors.length, 0, `console errors: ${errors.join(' | ')}`);
  console.log('ok   b7-fall', JSON.stringify({ found, taps, before, after }));
} catch (e) { fail = e; console.log('FAIL b7-fall:', e.message); }
await browser.close();
server.close();
if (fail) process.exit(1);
