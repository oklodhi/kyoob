// R3 (Engineer): Place ×1/×5/×10 on the place bar.
// Phone: Crew > Villager shows the ×1 · ×5 · ×10 toggle (×1 on by default, every hit box ≥ 44 px,
// no overlap). A real tap on ×5: the bar reads "Villager ×5 · <sum of the next 5 prices>" and ×10
// is disabled (shards < its price) and shows its shortfall. One real tap on the planet places 5 villagers on the 5 nearest
// free stands, in order, each paying its single price, with ONE notice for the batch. Then shards
// short of ×5 (but enough for ×1): the bar says "Need N more", ×5 is disabled, a planet tap places
// nothing. Desktop: the toggle works with the keyboard (Tab focus + Enter), the bar says Click,
// Space on the planet places ×10, and the size is saved (a reload keeps ×10).
// R3.1: a ×1 tap on a found closed chest or a doorway places nothing ("Can't place here").
// Usage: node test/browser/b7-r3.js   (screenshots to /tmp/engB/)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE, DESKTOP } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};

// A copy of the game's number format (ui.js fmt): 1234 → 1.23K.
const fmtK = (n) => {
  n = Math.floor(n);
  if (n < 1000) return String(n);
  const u = ['K', 'M', 'B', 'T', 'Qa', 'Qi'];
  let i = -1;
  while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
  let t = n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2);
  if (parseFloat(t) >= 1000 && i < u.length - 1) { i++; t = (parseFloat(t) / 1000).toFixed(2); }
  return (t.includes('.') ? t.replace(/\.?0+$/, '') : t) + u[i];
};
async function clickAt(page, sel) {
  const box = await page.locator(sel).first().boundingBox();
  assert.ok(box, `${sel} on screen`);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const top = await page.evaluate(([x, y, sel]) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest(sel)); }, [x, y, sel]);
  assert.ok(top, `${sel} not covered`);
  await page.mouse.click(x, y);
}
// Crew > Villager > Place, waiting for each step (the software renderer can be slow).
async function openPlace(page) {
  await clickAt(page, '#dCrew');
  await page.locator('#sheetBody [data-act="place"][data-k="0"]').waitFor({ state: 'visible', timeout: 8000 });
  await page.waitForTimeout(450); // the sheet slides in
  await clickAt(page, '[data-act="place"][data-k="0"]');
  await page.locator('#placing').waitFor({ state: 'visible', timeout: 8000 });
  await page.waitForTimeout(150);
}
const bar = (page) => page.evaluate(() => ({
  shown: !document.getElementById('placing').hidden,
  text: document.getElementById('placeText').textContent,
  btn: [...document.querySelectorAll('#placeN button')].map((b) => ({ n: Number(b.dataset.n), on: b.getAttribute('aria-pressed') === 'true', dis: b.disabled, need: b.querySelector('.pneed').hidden ? '' : b.querySelector('.pneed').textContent })),
}));
// Records each crewPlaced as it is pushed (synchronous with placeCrew): the cell and the shards
// right after its price was paid. Also counts notices added to #toasts.
const arm = (page) => page.evaluate(() => {
  const K = window.__kyoob, s = K.state;
  window.__log = [];
  const push = s.events.push;
  s.events.push = function (...a) {
    for (const e of a) if (e.kind === 'crewPlaced') window.__log.push({ unit: e.unit, pos: s.level.units.find((u) => u.id === e.unit).pos, shards: s.persist.shards, bought: s.level.bought[e.type] });
    return push.apply(this, a);
  };
  window.__toasts = [];
  window.__obs && window.__obs.disconnect();
  window.__obs = new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList && n.classList.contains('toast')) window.__toasts.push(n.textContent); });
  window.__obs.observe(document.getElementById('toasts'), { childList: true });
});
// Open ground near the center, on the canvas, with at least `need` free stands around it.
const findSpot = (page, need) => page.evaluate((need) => {
  const K = window.__kyoob, R = K.renderer, w = K.state._w;
  for (const c of R.ambient.clouds || []) c.gone = 999;
  const onCanvas = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.tagName === 'CANVAS'; };
  const cx = innerWidth / 2, cy = innerHeight / 2 - 40;
  for (let r = 0; r < 220; r += 6) for (let a = 0; a < 12; a++) {
    const x = cx + r * Math.cos(a / 12 * Math.PI * 2), y = cy + r * Math.sin(a / 12 * Math.PI * 2);
    const p = R.pick(x, y);
    if (p && p.air >= 0 && w.type[p.air] === 0 && w.reach[p.air] && onCanvas(x, y) && K.S.crewBatchSpots(K.state, p.air, need).length === need) return { x, y, cell: p.air };
  }
  return null;
}, need);

try {
  // ---------------- Phone ----------------
  {
    const { page, errors, ctx } = await open(browser, url + '/', PHONE);
    const cdp = await ctx.newCDPSession(page);
    const tap = async (x, y) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const tapEl = async (sel) => { const b = await page.locator(sel).boundingBox(); assert.ok(b, `${sel} on screen`); await tap(b.x + b.width / 2, b.y + b.height / 2); };
    // Shards for ×5 but not ×10.
    out.price = await page.evaluate(() => {
      const K = window.__kyoob, s = K.state;
      const p5 = K.S.crewBatchCost(s, 0, 5), p10 = K.S.crewBatchCost(s, 0, 10);
      s.persist.shards = p5 + Math.floor((p10 - p5) / 2);
      return { p1: K.S.crewCost(s, 0), p5, p10, shards: s.persist.shards, placeN: s.meta.settings.placeN ?? null };
    });
    await openPlace(page);
    out.bar1 = await bar(page);
    assert.ok(out.bar1.shown, 'place bar shows');
    assert.deepEqual(out.bar1.btn.map((b) => [b.n, b.on]), [[1, true], [5, false], [10, false]], '×1 on by default');
    assert.match(out.bar1.text, /^Tap the planet · Villager ×1 · /, out.bar1.text);
    assert.equal(out.bar1.btn[2].dis, true, '×10 disabled: shards < its price');
    assert.equal(out.bar1.btn[1].dis, false, '×5 open');
    // A disabled size that is not selected shows its own shortfall under its label.
    assert.equal(out.bar1.btn[2].need, `need ${fmtK(out.price.p10 - out.price.shards)}`, 'shortfall on ×10');
    assert.equal(out.bar1.btn[1].need, '', 'no shortfall on an open size');

    // Hit boxes of the toggle and Done: ≥ 44 x 44 (to 1/16 px) and no overlap.
    out.hit = await page.evaluate(() => [...document.querySelectorAll('#placeN button, #placeCancel')].map((b) => {
      const r = b.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height / 2;
      const reach = (dx, dy) => { let lo = 0, hi = 80; while (hi - lo > 1 / 16) { const m = (lo + hi) / 2; if (document.elementFromPoint(cx + dx * m, cy + dy * m)?.closest('button') === b) lo = m; else hi = m; } return lo; };
      return { t: b.textContent, w: reach(-1, 0) + reach(1, 0), h: reach(0, -1) + reach(0, 1), box: [cx - reach(-1, 0), cy - reach(0, -1), cx + reach(1, 0), cy + reach(0, 1)] };
    }));
    for (const h of out.hit) assert.ok(h.w >= 44 - 1 / 8 && h.h >= 44 - 1 / 8, `hit box ≥ 44: ${JSON.stringify(h)}`);
    for (let i = 0; i < out.hit.length; i++) for (let j = i + 1; j < out.hit.length; j++) {
      const a = out.hit[i].box, b = out.hit[j].box;
      assert.ok(a[2] <= b[0] + 0.5 || b[2] <= a[0] + 0.5 || a[3] <= b[1] + 0.5 || b[3] <= a[1] + 0.5, `no overlap ${out.hit[i].t} / ${out.hit[j].t}`);
    }

    // A real tap on ×5.
    await tapEl('#placeN button[data-n="5"]');
    await page.waitForTimeout(200);
    out.bar5 = await bar(page);
    out.shownPrice = await page.evaluate(() => document.querySelector('#placeText .pcost').textContent);
    assert.match(out.bar5.text, /Villager ×5 · /, out.bar5.text);
    assert.equal(out.shownPrice, fmtK(out.price.p5), 'the bar shows the ×5 price');
    assert.deepEqual(out.bar5.btn.map((b) => b.on), [false, true, false], '×5 on');
    assert.equal(await page.evaluate(() => window.__kyoob.state.meta.settings.placeN), 5, 'size saved in settings');

    // One real tap on the planet: 5 villagers, nearest free stands in order, single prices, one notice.
    const spot = await findSpot(page, 5);
    assert.ok(spot, 'open ground with 5 free stands');
    out.expect = await page.evaluate((cell) => { const K = window.__kyoob, s = K.state; return { spots: K.S.crewBatchSpots(s, cell, 5), b: s.level.bought[0], n: s.level.units.length, shards: s.persist.shards }; }, spot.cell);
    await arm(page);
    await tap(spot.x, spot.y);
    out.after = await page.evaluate(() => { const s = window.__kyoob.state; return { log: window.__log, n: s.level.units.length, b: s.level.bought[0] }; });
    assert.equal(out.after.n - out.expect.n, 5, 'five units placed');
    assert.equal(out.after.b - out.expect.b, 5, 'bought +5');
    assert.deepEqual(out.after.log.map((e) => e.pos), out.expect.spots, 'on the 5 nearest free stands, in order');
    const prices = await page.evaluate((b) => { const S = window.__kyoob.S; return [0, 1, 2, 3, 4].map((k) => S.crewCost({ level: { bought: [b + k] } }, 0)); }, out.expect.b);
    for (let k = 1; k < 5; k++) assert.equal(out.after.log[k - 1].shards - out.after.log[k].shards, prices[k], `unit ${k + 1} paid its single price`);
    assert.equal(prices.reduce((a, b) => a + b, 0), out.price.p5, 'the shown ×5 price is the sum of the 5 single prices');
    await page.waitForTimeout(1200);
    out.toasts = await page.evaluate(() => window.__toasts);
    const placedToasts = out.toasts.filter((t) => /placed/.test(t));
    assert.equal(placedToasts.length, 1, `one notice for the batch: ${JSON.stringify(out.toasts)}`);
    assert.match(placedToasts[0], /^5 Villager placed/, placedToasts[0]);
    out.bar5b = await bar(page);
    assert.ok(out.bar5b.shown, 'placing stays open');
    assert.match(out.bar5b.text, / · 5 placed$/, out.bar5b.text);
    await page.screenshot({ path: `${OUT}/b7-r3-phone.png` });

    // Short of ×5, enough for ×1: "Need N more", ×5 disabled, a planet tap places nothing.
    out.short = await page.evaluate(() => { const K = window.__kyoob, s = K.state; const p5 = K.S.crewBatchCost(s, 0, 5); const p1 = K.S.crewCost(s, 0); s.persist.shards = Math.floor((p1 + p5) / 2); return { p5, p1, shards: s.persist.shards }; });
    assert.ok(out.short.p1 < out.short.shards && out.short.shards < out.short.p5);
    // The bar refreshes with the HUD (4 times a second; the software renderer draws slowly).
    await page.waitForFunction(() => /Need/.test(document.getElementById('placeText').textContent), null, { timeout: 8000 });
    out.barShort = await bar(page);
    assert.match(out.barShort.text, /Villager ×5 · Need .*more/, out.barShort.text);
    assert.deepEqual(out.barShort.btn.map((b) => b.dis), [false, true, true], 'only ×1 open');
    assert.ok(out.barShort.btn[1].need.startsWith('need ') && out.barShort.btn[2].need.startsWith('need '), 'each disabled size shows its shortfall');
    const spot2 = await findSpot(page, 5);
    const n0 = await page.evaluate(() => window.__kyoob.state.level.units.length);
    await arm(page);
    await tap(spot2.x, spot2.y);
    await page.waitForTimeout(400);
    out.shortTap = await page.evaluate(() => ({ n: window.__kyoob.state.level.units.length, toasts: window.__toasts, placing: !document.getElementById('placing').hidden }));
    assert.equal(out.shortTap.n, n0, 'nothing placed');
    assert.ok(out.shortTap.toasts.some((t) => /^Need .*more shards for ×5/.test(t)), JSON.stringify(out.shortTap.toasts));
    assert.ok(out.shortTap.placing, 'placing stays open: ×1 still works');
    await page.screenshot({ path: `${OUT}/b7-r3-short.png` });
    // ×1 from there: one villager, the old path.
    await tapEl('#placeN button[data-n="1"]');
    await page.waitForTimeout(150);
    await tap(spot2.x, spot2.y);
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => window.__kyoob.state.level.units.length), n0 + 1, '×1 places one');
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  // ---------------- R3.1: ×1 on a kept cell, through the real tap ----------------
  // A found closed chest (its block broken) and a doorway: the planet turns to each, a screen point
  // whose pick lands on that air cell is found, and a real touch tap with Villager ×1 places
  // nothing and says "Can't place here"; placing stays open.
  {
    const { page, errors, ctx } = await open(browser, url + '/', PHONE);
    const cdp = await ctx.newCDPSession(page);
    const tap = async (x, y) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    out.kept = await page.evaluate(() => {
      const K = window.__kyoob, s = K.state, w = s._w;
      s.persist.shards = 1e9;
      // The shallowest surface chest: break the straight shaft above it (outside in), then its block.
      const G = w.G, h = G / 2, at = (i) => [i % G, ((i / G) | 0) % G, (i / (G * G)) | 0];
      const shaftOf = (cell) => {
        const p = at(cell), q = p.map((x) => x - h + 0.5), ax = [0, 1, 2].reduce((a, b) => (Math.abs(q[b]) > Math.abs(q[a]) ? b : a), 0), sg = Math.sign(q[ax]), out = [];
        for (const r = p.slice(); ;) {
          r[ax] += sg;
          if (r[ax] < 0 || r[ax] >= G) return out;
          const j = r[0] + G * (r[1] + G * r[2]);
          if (w.type[j] === 0 && w.reach[j]) return out;
          const m = K.MATERIALS[w.type[j]];
          if (w.type[j] === 0 || m.liquid || m.core || w.struct[j] >= 0) return null;
          out.push(j);
        }
      };
      let chest = -1;
      const cand = w.chests.filter((c) => c.cave === undefined && !c.opened).map((c) => ({ c, sh: shaftOf(c.cell) })).filter((x) => x.sh).sort((a, b) => a.sh.length - b.sh.length);
      for (const { c, sh } of cand) {
        for (const j of sh.reverse()) K.S.devBreak(s, j);
        K.S.devBreak(s, c.cell);
        if (w.type[c.cell] === 0 && w.reach[c.cell] && c.found) { chest = c.cell; break; }
      }
      K.drain();
      const st = w.structures.find((x) => x.door >= 0 && w.reach[x.door]);
      return { chest, door: st ? st.door : -1 };
    });
    assert.ok(out.kept.chest >= 0 && out.kept.door >= 0, `kept cells: ${JSON.stringify(out.kept)}`);
    await openPlace(page);
    await page.evaluate(() => window.__kyoob.ui.h.placeSize(1));
    out.keptTaps = {};
    for (const [name, cell] of Object.entries(out.kept)) {
      // Turn the planet to the cell, then find a canvas point whose pick's air is that cell.
      // A doorway sits under its wall: from straight above no ray reaches it, so tilt the view.
      let pt = null;
      for (const [tx, ty] of [[0, 0], [0, 0.3], [0, -0.3], [0.3, 0], [-0.3, 0], [0.3, 0.3], [-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3]]) {
      await page.evaluate(([cell, tx, ty]) => { const K = window.__kyoob, R = K.renderer; R.focusOn(R.cellPos(cell), { up: K.life.upFor(cell), instant: true }); R.rotateBy(tx, ty); for (const c of R.ambient.clouds || []) c.gone = 999; }, [cell, tx, ty]);
      await page.waitForTimeout(400);
      pt = await page.evaluate((cell) => {
        const K = window.__kyoob, R = K.renderer;
        const onCanvas = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.tagName === 'CANVAS'; };
        // The middle of the hits (a 3 px grid over the screen), so the finger is well inside.
        const hits = [];
        for (let y = 80; y < innerHeight - 80; y += 3) for (let x = 0; x < innerWidth; x += 3) { const p = R.pick(x, y); if (p && p.air === cell && onCanvas(x, y)) hits.push({ x, y }); }
        if (!hits.length) return null;
        const mx = hits.reduce((a, h) => a + h.x, 0) / hits.length, my = hits.reduce((a, h) => a + h.y, 0) / hits.length;
        return hits.reduce((b, h) => ((h.x - mx) ** 2 + (h.y - my) ** 2 < (b.x - mx) ** 2 + (b.y - my) ** 2 ? h : b));
      }, cell);
      if (pt) break;
      }
      assert.ok(pt, `a screen point that picks the ${name} cell`);
      const n0 = await page.evaluate(() => window.__kyoob.state.level.units.length);
      await arm(page);
      await page.evaluate(() => { window.__ring = null; const L = window.__kyoob.life, f = L.landRing; L.landRing = function (cell, ok, solid) { window.__ring = { cell, ok }; return f.call(this, cell, ok, solid); }; });
      await tap(pt.x, pt.y);
      await page.waitForFunction(() => window.__ring, null, { timeout: 3000 }).catch(() => {});
      const ring = await page.evaluate(() => (window.__ring ? window.__ring.ok : null));
      await page.waitForTimeout(400);
      const r = await page.evaluate(() => ({ n: window.__kyoob.state.level.units.length, toasts: window.__toasts, placing: !document.getElementById('placing').hidden }));
      r.ring = ring;
      out.keptTaps[name] = r;
      assert.equal(r.n, n0, `nothing placed on the ${name}`);
      assert.ok(r.toasts.some((t) => /Can't place here/.test(t)), `${name}: ${JSON.stringify(r.toasts)}`);
      assert.ok(r.placing, 'placing stays open');
      assert.equal(r.ring, false, 'red ring');
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  }

  // ---------------- Desktop: keyboard, wording, saved ----------------
  {
    const { page, errors, ctx } = await open(browser, url + '/', DESKTOP);
    await page.evaluate(() => { window.__kyoob.state.persist.shards = 1e9; });
    await openPlace(page);
    out.dBar = await bar(page);
    assert.match(out.dBar.text, /^Click the planet · Villager ×1 · /, out.dBar.text);
    // Keyboard: Tab through the bar's controls until ×10 has focus, then Enter.
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    let found = false;
    for (let i = 0; i < 40 && !found; i++) {
      await page.keyboard.press('Tab');
      found = await page.evaluate(() => document.activeElement?.dataset?.n === '10');
    }
    assert.ok(found, '×10 reachable with Tab');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    out.dBar10 = await bar(page);
    assert.deepEqual(out.dBar10.btn.map((b) => b.on), [false, false, true], 'Enter picks ×10');
    assert.match(out.dBar10.text, /Villager ×10 · /);
    // Space on the planet (focus off the bar): places ×10 at the screen center.
    const center = await page.evaluate(() => { const K = window.__kyoob, p = K.renderer.pick(innerWidth / 2, innerHeight / 2); return p && p.air >= 0 ? { cell: p.air, free: K.S.crewBatchSpots(K.state, p.air, 10).length, n: K.state.level.units.length } : null; });
    assert.ok(center && center.free === 10, `the center has 10 free stands: ${JSON.stringify(center)}`);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await arm(page);
    await page.keyboard.press(' ');
    await page.waitForTimeout(1200);
    out.dSpace = await page.evaluate(() => ({ n: window.__kyoob.state.level.units.length, toasts: window.__toasts }));
    assert.equal(out.dSpace.n - center.n, 10, 'Space placed 10');
    assert.equal(out.dSpace.toasts.filter((t) => /placed/.test(t)).length, 1, 'one notice');
    await page.screenshot({ path: `${OUT}/b7-r3-desk.png` });
    // Saved: a reload keeps ×10.
    await page.evaluate(() => window.__kyoob.saveState());
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__kyoob && window.__kyoob.state, null, { timeout: 30000 });
    await page.waitForTimeout(1200);
    await page.evaluate(() => { window.__kyoob.state.persist.shards = 1e9; window.__kyoob.ui.h.placeMode('crew', 0); });
    await page.waitForTimeout(150);
    out.dReload = await bar(page);
    assert.deepEqual(out.dReload.btn.map((b) => b.on), [false, false, true], '×10 kept after reload');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
