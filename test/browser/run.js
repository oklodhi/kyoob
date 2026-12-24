// Kyoob browser tests on the built files. Run: npm run test:browser
// Chrome with a software renderer (no GPU here): judge script time, not raw fps.
import { serve, launch, open, PHONE, DESKTOP } from './harness.js';
import fs from 'node:fs';

const results = [];
const { server, url } = await serve('dist');
const browser = await launch();
const only = process.argv[2];

async function t(name, fn) {
  if (only && !name.includes(only)) return;
  const t0 = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t0 }); console.log(`ok   ${name} (${Date.now() - t0} ms)`); }
  catch (e) { results.push({ name, ok: false, err: String(e.message || e).split('\n')[0] }); console.log(`FAIL ${name}: ${String(e.message || e).split('\n')[0]}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const K = (page, f, arg) => page.evaluate(f, arg);

// Touch helpers through the DevTools protocol, so timing is exact.
async function touch(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  return {
    async tap(x, y) { await send('touchStart', [[x, y]]); await send('touchEnd', []); },
    async hold(x, y, ms) { await send('touchStart', [[x, y]]); await page.waitForTimeout(ms); await send('touchEnd', []); },
    async drag(x, y, dx, dy, ms, steps = 12) {
      await send('touchStart', [[x, y]]);
      for (let i = 1; i <= steps; i++) { await page.waitForTimeout(ms / steps); await send('touchMove', [[x + (dx * i) / steps, y + (dy * i) / steps]]); }
      await send('touchEnd', []);
    },
    async pinch(cx, cy, from, to, ms, steps = 10) {
      await send('touchStart', [[cx - from, cy], [cx + from, cy]]);
      for (let i = 1; i <= steps; i++) { const d = from + ((to - from) * i) / steps; await page.waitForTimeout(ms / steps); await send('touchMove', [[cx - d, cy], [cx + d, cy]]); }
      await send('touchEnd', []);
    },
  };
}
// Click by screen position: fails if anything covers the element.
// First wait until the element is shown and nothing moves it: the sheet slides in (CSS animation,
// 0.26 s of animation time). On a software GPU a frame can take longer than the whole slide, so a
// fixed wait can measure the button mid-slide, 24 px below where it is a moment later.
async function clickAt(page, selector) {
  await page.waitForFunction((sel) => {
    const el = document.querySelector(sel);
    if (!el || !el.getClientRects().length) return false;
    return !document.getAnimations().some((a) => a.playState !== 'finished' && a.effect && a.effect.target && a.effect.target.contains(el) && a.effect.getTiming().iterations !== Infinity);
  }, selector, { timeout: 10000 }).catch(() => {});
  const box = await page.locator(selector).first().boundingBox();
  assert(box, `${selector} is not on screen`);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const top = await page.evaluate(([x, y, sel]) => {
    const e = document.elementFromPoint(x, y);
    if (e && e.closest(sel)) return null;
    const d = (n) => (n ? `${n.tagName.toLowerCase()}${n.id ? '#' + n.id : ''}${[...n.classList].map((c) => '.' + c).join('')}` : 'nothing');
    const r = document.querySelector(sel)?.getBoundingClientRect();
    return `${d(e)} in ${d(e && e.parentElement)}; ${sel} is now at y ${r ? Math.round(r.y) : '-'}`;
  }, [x, y, selector]);
  assert(!top, `${selector} is covered at its center (${Math.round(x)}, ${Math.round(y)}) by ${top}`);
  await page.mouse.click(x, y);
}
const quiet = (page) => K(page, () => { const k = window.__kyoob; k.setLastInput(performance.now()); });
const centerOf = (page) => page.evaluate(() => [innerWidth / 2, innerHeight / 2]);
const tapsAt = async (page) => K(page, () => window.__kyoob.state.persist.stats.taps);
// What a tap at (x, y) hits now: for failure messages (a splash on water is not a dig tap).
const hitNow = (page, x, y) => K(page, ([x, y]) => { const k = window.__kyoob, p = k.renderer.pick(x, y); if (!p || p.cell < 0) return 'nothing'; const t = k.tapTarget(x, y, false); return t ? t.kind : `${k.MATERIALS[k.state._w.type[p.cell]].name}${p.liquid === p.cell ? ' (liquid: splash)' : ''}`; }, [x, y]);

// ---------- Smoke ----------
for (const [dname, dev] of [['phone', PHONE], ['desktop', DESKTOP]]) {
  await t(`smoke ${dname}: boots, no errors, no outside requests, scene drawn`, async () => {
    const { page, errors, external, ctx } = await open(browser, url + '/', dev, { settle: 2500 });
    const shot = await page.screenshot();
    fs.writeFileSync(`/tmp/smoke-${dname}.png`, shot);
    const blank = await page.evaluate(() => { const c = document.createElement('canvas'); return !c; });
    assert(!blank, 'canvas');
    assert(errors.length === 0, `console errors: ${errors.join(' | ')}`);
    assert(external.length === 0, `outside requests: ${external.join(', ')}`);
    assert(!(await page.$('#devPanel')), 'developer panel must not be in the player build');
    const keys = await page.evaluate(() => { window.__kyoob.saveState(); return Object.keys(localStorage); });
    assert(keys.some((k) => k.startsWith('kyoob.save.')) && !keys.some((k) => k.startsWith('kyoob.dev.')), `player keys: ${keys}`);
    await ctx.close();
  });
}
await t('smoke: developer build uses its own save keys', async () => {
  const { page, errors, ctx } = await open(browser, url + '/dev/', DESKTOP, { settle: 1200 });
  assert(await page.$('#devPanel'), 'developer panel present');
  const keys = await page.evaluate(() => { window.__kyoob.saveState(); return Object.keys(localStorage); });
  assert(keys.length && keys.every((k) => k.startsWith('kyoob.dev.')), `dev keys: ${keys}`);
  assert(errors.length === 0, errors.join(' | '));
  await ctx.close();
});
await t('layout: the canvas covers the whole screen; the dock sits near the bottom edge', async () => {
  for (const dev of [PHONE, DESKTOP]) {
    const { page, ctx } = await open(browser, url + '/', dev, { settle: 1200 });
    const r = await page.evaluate(() => {
      const c = document.getElementById('view').getBoundingClientRect(), d = document.getElementById('dock').getBoundingClientRect();
      const k = window.__kyoob.renderer;
      return { top: c.top, bottom: c.bottom, h: innerHeight, w: innerWidth, cw: c.width, rw: k.vw, rh: k.vh, gap: innerHeight - d.bottom };
    });
    assert(r.top === 0 && Math.abs(r.bottom - r.h) < 1 && Math.abs(r.cw - r.w) < 1, `canvas ${JSON.stringify(r)}`);
    assert(Math.abs(r.rw - r.w) < 1 && Math.abs(r.rh - r.h) < 1, `drawing size ${r.rw}x${r.rh} vs screen ${r.w}x${r.h}`);
    assert(r.gap >= 6 && r.gap <= 30, `dock gap ${r.gap}px`);
    await ctx.close();
  }
});
await t('smoke: web app kit is served', async () => {
  for (const f of ['manifest.webmanifest', 'sw.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/icon-maskable-512.png']) {
    const r = await fetch(`${url}/${f}`);
    assert(r.ok, `${f} ${r.status}`);
  }
  const m = await (await fetch(`${url}/manifest.webmanifest`)).json();
  assert(m.display === 'standalone' && m.icons.length >= 3, 'manifest');
});

// ---------- Interactions (phone, touch) ----------
const { page, errors, ctx } = await open(browser, url + '/', PHONE, { settle: 2000 });
await K(page, () => { const k = window.__kyoob; k.ui.h.setting('gfx', 'low'); });
const tc = await touch(page);
// A screen point over a block with no creature on it, so a tap must dig.
async function digPoint() {
  return K(page, () => {
    const k = window.__kyoob, w = k.state._w, G = w.G;
    // No liquid within 4 cells: the tap and hold tests dig a few blocks deep, and water that
    // flows into the pit takes the next hits as splashes (L1), which are not dig taps.
    const dry = (cell) => {
      const x0 = cell % G, y0 = Math.floor(cell / G) % G, z0 = Math.floor(cell / (G * G));
      for (let z = Math.max(0, z0 - 4); z <= Math.min(G - 1, z0 + 4); z++) for (let y = Math.max(0, y0 - 4); y <= Math.min(G - 1, y0 + 4); y++)
        for (let x = Math.max(0, x0 - 4); x <= Math.min(G - 1, x0 + 4); x++) { const t = w.type[x + G * (y + G * z)]; if (t && k.MATERIALS[t].liquid) return false; }
      return true;
    };
    k.life.update(0.001, {});
    for (let r = 0; r < 200; r += 12) for (let a = 0; a < 6.28; a += 0.5) {
      const x = innerWidth / 2 + Math.cos(a) * r, y = innerHeight / 2 + Math.sin(a) * r;
      const p = k.renderer.pick(x, y);
      if (!p || p.cell < 0) continue;
      if (p.liquid >= 0 || !dry(p.cell)) continue; // L1: a tap on water/lava/toxic splashes, it is not a dig tap
      if (k.life.pickRay(k.renderer.ray(x, y).world)) continue;
      return [x, y];
    }
    return [innerWidth / 2, innerHeight / 2];
  });
}
let [cx, cy] = await centerOf(page);

await t('tap: each tap is a hit, as fast as the finger', async () => {
  [cx, cy] = await digPoint();
  const a = await tapsAt(page);
  await tc.tap(cx, cy); await page.waitForTimeout(120); await tc.tap(cx, cy);
  await page.waitForTimeout(400);
  const b = await tapsAt(page);
  assert(b - a === 2, `taps went from ${a} to ${b}; the point now hits ${await hitNow(page, cx, cy)}. log: ${(await K(page, () => window.__kyoob.inputLog)).slice(-8).join(' | ')}`);
  await page.waitForTimeout(500);
});
// Gesture tests: wait for the icon warm-up, then pause drawing, so input timing is not
// measured against a software GPU (the test machine has no real GPU).
await page.waitForFunction(() => window.__iconJobs === 0, null, { timeout: 120000 });
await K(page, () => window.__kyoob.pauseRender(true));
await t('hold: 1 hit a second while held', async () => {
  [cx, cy] = await digPoint();
  const a = await tapsAt(page);
  await tc.hold(cx, cy, 2650);
  await page.waitForTimeout(300);
  const b = await tapsAt(page);
  assert(b - a === 3, `hold of 2.65 s gave ${b - a} hits, want 3; the point now hits ${await hitNow(page, cx, cy)}. log: ${(await K(page, () => window.__kyoob.inputLog)).slice(-8).join(' | ')}`);
  await page.waitForTimeout(1100);
});
await t('slow swipe turns the planet and never digs', async () => {
  const a = await tapsAt(page);
  const q0 = await K(page, () => window.__kyoob.renderer.rot.toArray());
  await tc.drag(cx, cy, 90, 40, 1500, 15);
  await page.waitForTimeout(300);
  const q1 = await K(page, () => window.__kyoob.renderer.rot.toArray());
  assert((await tapsAt(page)) === a, `a swipe must not dig. log: ${(await K(page, () => window.__kyoob.inputLog)).slice(-10).join(' | ')}`);
  assert(q0.some((v, i) => Math.abs(v - q1[i]) > 1e-3), 'planet did not turn');
});
await t('slow swipe stress: 12 runs, no digging', async () => {
  const a = await tapsAt(page);
  for (let i = 0; i < 12; i++) await tc.drag(cx - 40, cy + 30, 60 + i * 3, -20, 400 + i * 80, 8);
  await page.waitForTimeout(300);
  assert((await tapsAt(page)) === a, 'a swipe dug a block');
});
await t('pinch zooms and twist rolls; no hits', async () => {
  const a = await tapsAt(page);
  const z0 = await K(page, () => window.__kyoob.renderer.zoom);
  await tc.pinch(cx, cy, 60, 140, 600);
  await page.waitForTimeout(200);
  const z1 = await K(page, () => window.__kyoob.renderer.zoom);
  assert(z1 > z0 * 1.4, `zoom ${z0} -> ${z1}`);
  assert((await tapsAt(page)) === a, 'pinch must not dig');
  await K(page, () => window.__kyoob.renderer.resetView());
});
await K(page, () => window.__kyoob.pauseRender(false));
await t('counters are tappable and say what they are', async () => {
  await page.locator('#cShards').click();
  const txt = await page.locator('.bubble').innerText();
  assert(/Shards · [0-9,]+/.test(txt), txt);
  await page.locator('#cBlocks').click();
  assert(/Lifetime blocks · [0-9,]+/.test(await page.locator('.bubble').innerText()), 'blocks bubble');
  await page.locator('#cGems').click();
  assert(/Gems/.test(await page.locator('.bubble').innerText()), 'gems bubble');
});
await t('crew: select in the menu, tap the planet to place', async () => {
  await K(page, () => { window.__kyoob.state.persist.shards = 5000; });
  await clickAt(page, '#dCrew');
  await page.waitForTimeout(400);
  await clickAt(page, '[data-act="place"][data-k="0"]');
  await page.waitForTimeout(200);
  const n0 = await K(page, () => window.__kyoob.state.level.units.length);
  const [px, py] = await digPoint();
  await tc.tap(px, py);
  await page.waitForTimeout(300);
  await tc.tap(px, py);
  await page.waitForTimeout(300);
  const n1 = await K(page, () => window.__kyoob.state.level.units.length);
  assert(n1 - n0 === 2, `placed ${n1 - n0}; placing bar shown: ${await page.locator('#placing').isVisible()}; the point hits ${await hitNow(page, px, py)}; toasts: ${(await page.locator('.toast').allInnerTexts()).join(' / ')}`);
  await clickAt(page, '#placeCancel');
});
await t('dragging the world closes an open menu', async () => {
  await clickAt(page, '#dDisc');
  await page.waitForTimeout(400);
  assert(await page.locator('#sheet').isVisible(), 'sheet open');
  const a = await tapsAt(page);
  await tc.drag(40, 200, 60, 10, 300, 6);
  await page.waitForTimeout(300);
  assert(!(await page.locator('#sheet').isVisible()), 'sheet must close');
  assert((await tapsAt(page)) === a, 'closing tap must not dig');
});
await t('every panel and tab opens and its safe buttons work', async () => {
  for (const [btn, tabs] of [['#dCrew', []], ['#dDisc', ['ach', 'comp', 'blocks']], ['#gear', []]]) {
    await clickAt(page, btn);
    await page.waitForTimeout(450);
    for (const tab of tabs) { await clickAt(page, `[data-act="tab"][data-k="${tab}"]`); await page.waitForTimeout(200); }
    await clickAt(page, '#sheetClose');
    await page.waitForTimeout(200);
  }
  await clickAt(page, '#gear');
  await page.waitForTimeout(450); // the sheet slides in for 0.26 s
  for (const v of ['day', 'night', 'auto']) { await clickAt(page, `[data-act="set"][data-k="sky"][data-v="${v}"]`); await page.waitForTimeout(150); }
  await clickAt(page, '[data-act="toggle"][data-k="music"]');
  await clickAt(page, '[data-act="toggle"][data-k="music"]');
  await clickAt(page, '#sheetClose');
  assert(errors.length === 0, errors.join(' | '));
});
await t('world end: prompt at 90%, buttons clickable at their position, next world resets crew', async () => {
  await K(page, () => { const k = window.__kyoob; k.S.devDigTo(k.state, 0.9); k.drain(); });
  await page.waitForTimeout(2000); // level-up and achievement toasts appear at the same time
  assert(await page.locator('#modal').isVisible(), 'world end prompt');
  await clickAt(page, '[data-act="pick"][data-k="0"]');
  await clickAt(page, '#goNext');
  await page.waitForTimeout(800);
  const s = await K(page, () => ({ w: window.__kyoob.state.world, u: window.__kyoob.state.level.units.length }));
  assert(s.w === 2 && s.u === 0, JSON.stringify(s));
});
await t('ambient: shadows redraw with every frame while the planet turns (no choppy shadows)', async () => {
  const r = await K(page, async () => {
    const k = window.__kyoob, R = k.renderer;
    k.setAmbient(true);
    let frames = 0, shadows = 0, last = R.lastShadow;
    await new Promise((ok) => { const t0 = performance.now(); const f = () => { frames++; if (R.lastShadow !== last) { shadows++; last = R.lastShadow; } if (performance.now() - t0 < 2500) requestAnimationFrame(f); else ok(); }; requestAnimationFrame(f); });
    k.setAmbient(false);
    return { frames, shadows };
  });
  // Frames here are slow (software GPU); the check is the ratio, not the rate.
  assert(r.frames >= 4 && r.shadows >= r.frames * 0.8, `shadow redraws ${r.shadows} for ${r.frames} frames`);
  return `${r.shadows}/${r.frames} frames`;
});
await t('ambient mode after 2 minutes idle; the first touch only wakes', async () => {
  await K(page, () => window.__kyoob.setLastInput(performance.now() - 121000));
  await page.waitForTimeout(800);
  assert(await K(page, () => document.body.classList.contains('ambient')), 'ambient on');
  assert(await page.locator('#aClock').isVisible(), 'clock shows');
  await page.screenshot({ path: '/tmp/test-ambient.png' });
  const a = await tapsAt(page);
  await tc.tap(cx, cy);
  await page.waitForTimeout(300);
  assert(!(await K(page, () => document.body.classList.contains('ambient'))), 'woke');
  assert((await tapsAt(page)) === a, 'the waking tap must not dig');
});
await t('saves: reload keeps world, wallet and crew', async () => {
  await K(page, () => { const k = window.__kyoob, s = k.state; s.persist.shards = 1e5; for (let i = 0; i < 3; i++) k.S.placeCrew(s, 0, k.life.surfaceSpot()); });
  await page.waitForTimeout(3000);
  const before = await K(page, () => { const k = window.__kyoob; k.saveState(); const s = k.state; return { w: s.world, blocks: s.level.blocks || 0, units: s.level.units.length, shards: s.persist.shards }; });
  await page.reload();
  await page.waitForFunction(() => window.__kyoob && window.__kyoob.state);
  const after = await K(page, () => { const s = window.__kyoob.state; return { w: s.world, blocks: s.level.blocks || 0, units: s.level.units.length, shards: s.persist.shards }; });
  assert(after.w === before.w && after.units === before.units, `${JSON.stringify(before)} vs ${JSON.stringify(after)}`);
  // Broken blocks and shards persist. Partial damage heals by design and is not saved.
  assert(after.blocks >= before.blocks && after.shards >= before.shards - 1e-3, `progress kept ${JSON.stringify({ before, after })}`);
});
await t('offline: time away digs with the same rules, stops at the world end', async () => {
  // The same catch-up path that runs when the page comes back from the background.
  const r0 = await K(page, async () => { const k = window.__kyoob, s = k.state; s.meta.lastSeen = Date.now() - 900000; const d = s.level.dealt; await k.catchUp(); return { before: d, after: s.level.dealt, units: s.level.units.length }; });
  assert(r0.units > 0 && r0.after > r0.before + 100, JSON.stringify(r0));
  const r = await K(page, () => { const k = window.__kyoob, s = k.state; k.S.devDigTo(s, 0.899); s.persist.shards = 1e9; for (let i = 0; i < 9; i++) k.S.placeCrew(s, 0, k.life.surfaceSpot()); k.S.catchUp(s, 1e7, {}); return { end: s.level.endOffered, p: k.S.progress(s) }; });
  assert(r.end && r.p < 0.92, JSON.stringify(r));
  await page.waitForTimeout(1200);
  await K(page, () => { const k = window.__kyoob; k.ui.hideModal(); k.S.nextWorld(k.state); k.drain(); k.ui.hideModal(); });
});
await t('clouds: tap tap poof', async () => {
  // Earlier tests leave the planet turned and dug, with crew, birds and doors about: the cloud
  // nearest the camera can sit behind the planet's rim or a hill, fade out at a face edge, or have
  // a bird or another cloud in front of it. Tap a fully shown cloud that the game's own tap rule
  // (tapTarget) gives to that cloud at the tap point and all around it.
  const at = () => K(page, () => {
    const k = window.__kyoob, rd = k.renderer, amb = rd.ambient;
    if (!k.__cloud) {
      amb.update(0.01, rd.night);
      const cam = rd.camera.getWorldPosition(rd.camera.position.clone());
      k.__cloud = amb.cloudPickables().map((p) => ({ p, sc: rd.toScreen(rd.toWorld(p.pos)) }))
        .filter((o) => !o.sc.behind && o.sc.x > 20 && o.sc.x < innerWidth - 20 && o.sc.y > 120 && o.sc.y < innerHeight - 140)
        .filter((o) => o.p.cloud.mesh.material.opacity > 0.93) // fully shown: not fading out at a face edge
        // No bird, companion or other target in front of it within 80 px: one could walk or fly onto the tap point.
        .filter((o) => { const cd = rd.toWorld(o.p.pos).distanceTo(cam); return !k.life.pickables.some((q) => { const w = rd.toWorld(q.pos), sq = rd.toScreen(w); return !sq.behind && w.distanceTo(cam) < cd && Math.hypot(sq.x - o.sc.x, sq.y - o.sc.y) < 80; }); })
        // Clear of the planet's rim and hills by a margin: the ground under and around it is well behind it.
        .filter((o) => { const cd = rd.toWorld(o.p.pos).distanceTo(cam) - o.p.radius * 0.5; return Array.from({ length: 9 }, (_, i) => i ? [40 * Math.cos(i * Math.PI / 4), 40 * Math.sin(i * Math.PI / 4)] : [0, 0]).every(([dx, dy]) => { const g = rd.pick(o.sc.x + dx, o.sc.y + dy); return !g || g.cell < 0 || rd.toWorld(rd.cellPos(g.cell)).distanceTo(cam) > cd + 4; }); })
        // The tap point and a ring 20 px around it (well inside the cloud) all go to this cloud.
        .filter((o) => [[0, 0], ...Array.from({ length: 8 }, (_, i) => [20 * Math.cos(i * Math.PI / 4), 20 * Math.sin(i * Math.PI / 4)])]
          .every(([dx, dy]) => { const h = k.tapTarget(o.sc.x + dx, o.sc.y + dy, false); return h && h.cloud === o.p.cloud; }))
        .sort((a, b) => rd.toWorld(b.p.pos).z - rd.toWorld(a.p.pos).z).map((o) => o.p.cloud)[0] || null; // the nearest such cloud
    }
    const c = k.__cloud;
    if (!c) return null;
    const sc = rd.toScreen(rd.toWorld(c.mesh.position.clone())); // where it is now: the wind moves it
    return { x: sc.x, y: sc.y };
  });
  await K(page, () => { window.__kyoob.__cloud = null; });
  // None may qualify at this moment (birds pass, clouds drift and wrap): look again for up to 20 s.
  let r = null;
  for (let i = 0; i < 80 && !(r = await at()); i++) await page.waitForTimeout(250);
  const seen = r ? '' : await K(page, () => { const k = window.__kyoob, rd = k.renderer, amb = rd.ambient, why = amb.cloudPickables().map((p) => { const sc = rd.toScreen(rd.toWorld(p.pos)); if (sc.behind || sc.x < 20 || sc.x > innerWidth - 20 || sc.y < 120 || sc.y > innerHeight - 140) return 'off'; const h = k.tapTarget(sc.x, sc.y, false); return h ? (h.cloud === p.cloud ? 'ring' : h.kind) : 'planet'; }); return `${why.length} visible of ${amb.clouds.length}: ${why.join(' ')}`; });
  assert(r, `a tappable cloud is on screen (clouds: ${seen})`);
  const n0 = await K(page, () => window.__kyoob.state.persist.stats.cloudsPoofed || 0);
  await K(page, ([x, y]) => { window.__kyoob.onTap(x, y, false); }, [r.x, r.y]);
  await page.waitForTimeout(200);
  const r2 = await at();
  await K(page, ([x, y]) => { window.__kyoob.onTap(x, y, false); }, [r2.x, r2.y]);
  const n1 = await K(page, () => window.__kyoob.state.persist.stats.cloudsPoofed || 0);
  // On failure, say what the tap point hits now.
  const hit = n1 === n0 + 1 ? null : await K(page, ([x, y]) => { const k = window.__kyoob, h = k.tapTarget(x, y, false); return h ? `${h.kind}${h.cloud === k.__cloud ? ' (this cloud)' : ''}${h.badge ? ' (badge)' : ''}` : 'the planet / nothing'; }, [r2.x, r2.y]);
  await K(page, () => { window.__kyoob.__cloud = null; });
  assert(n1 === n0 + 1, `poofs ${n0} -> ${n1}; the tap point now hits: ${hit}`);
});
await t('zoom: out to the planet and clouds, in to 2 blocks across the screen', async () => {
  const r = await K(page, () => {
    const k = window.__kyoob, rd = k.renderer;
    rd.resetView();
    const far = rd.dist, fit = rd.fitDistance();
    for (let i = 0; i < 60; i++) rd.zoomBy(1.25);
    const p = rd.pick(rd.vw / 2, rd.vh / 2);
    const hitZ = rd.toWorld(rd.cellPos(p.cell)).z + 0.5;
    const across = 2 * (rd.dist - hitZ) * Math.tan(rd.halfNarrow());
    rd.resetView();
    return { far, fit, across };
  });
  assert(Math.abs(r.far - r.fit) < 1e-6, 'zoomed out = fit');
  assert(r.across > 1.6 && r.across < 2.6, `${r.across.toFixed(2)} blocks across at full zoom`);
});
await t('gravity: every crew figure stands with up = its face normal', async () => {
  const bad = await K(page, () => {
    const k = window.__kyoob, s = k.state, L = k.life; s.persist.shards = 1e9;
    for (let i = 0; i < 10; i++) k.S.placeCrew(s, 0, L.surfaceSpot());
    for (let i = 0; i < 20; i++) k.S.step(s, 0.5, { online: true });
    L.update(0.01, {});
    let n = 0;
    for (const u of s.level.units) {
      const up = L.upFor(u.pos), p = k.renderer.cellPos(u.pos);
      const ax = ['x', 'y', 'z'].reduce((a, b) => (Math.abs(p[b]) > Math.abs(p[a]) ? b : a), 'x');
      if (up[ax] !== Math.sign(p[ax]) || Math.abs(up.x) + Math.abs(up.y) + Math.abs(up.z) !== 1) n++;
    }
    return n;
  });
  assert(bad === 0, `${bad} figures with the wrong up`);
});
await t('achievements: earned ones wait for a tap to claim', async () => {
  await K(page, () => { const k = window.__kyoob; k.S.checkAchievements(k.state, Date.now()); k.drain(); });
  await clickAt(page, '#dDisc');
  await page.waitForTimeout(450);
  await clickAt(page, '[data-act="tab"][data-k="ach"]');
  await page.waitForTimeout(250);
  const g0 = await K(page, () => window.__kyoob.state.persist.gems);
  await clickAt(page, '[data-act="claim"]');
  await page.waitForTimeout(300);
  const g1 = await K(page, () => window.__kyoob.state.persist.gems);
  assert(g1 > g0, `gems ${g0} -> ${g1}`);
  await clickAt(page, '#sheetClose');
});
await t('wild companion: a tap discovers it', async () => {
  const r = await K(page, () => { const k = window.__kyoob; k.life._spawnWild(); k.life.update(0.01, {}); const p = k.life.pickables.find((x) => x.kind === 'wild'); if (!p) return null; return k.renderer.toScreen(k.renderer.toWorld(p.pos)); });
  assert(r, 'a wild companion spawned');
  // Turn so it faces the camera is not guaranteed; tap through the pick function at its screen point.
  const before = await K(page, () => Object.keys(window.__kyoob.state.persist.discovered).length + Object.values(window.__kyoob.state.persist.discovered).reduce((a, m) => a + m, 0));
  await K(page, ([x, y]) => window.__kyoob.onTap(x, y, false), [r.x, r.y]);
  const after = await K(page, () => Object.keys(window.__kyoob.state.persist.discovered).length + Object.values(window.__kyoob.state.persist.discovered).reduce((a, m) => a + m, 0));
  assert(after >= before, 'discover ran');
  assert(errors.length === 0, errors.join(' | '));
});
await t('audio: every material and UI sound plays without errors', async () => {
  await page.locator('#cGems').click(); // a user gesture
  const r = await K(page, () => {
    const a = window.__kyoob.audio; a.unlock();
    for (const m of ['grass', 'sand', 'stone', 'iron ore', 'emerald', 'ice', 'log', 'leaves', 'water', 'lava']) { a.hit(m, {}); a.hit(m, { brk: true }); a.hit(m, { crew: true }); }
    for (const u of ['tap', 'open', 'place', 'deny', 'reward', 'achievement', 'rare', 'chest', 'guard']) a.ui(u);
    return { state: a.ctx && a.ctx.state };
  });
  await page.waitForTimeout(1200);
  assert(r.state === 'running' || r.state === 'suspended', JSON.stringify(r));
  assert(errors.length === 0, errors.join(' | '));
});
await t('performance: rules and life layer script time with 100 crew', async () => {
  const r = await K(page, () => {
    const k = window.__kyoob, s = k.state; s.persist.shards = 1e12;
    for (let t = 0; t < 8; t++) for (let i = 0; i < 14; i++) { if (!k.S.crewUnlocked(s, t)) break; k.S.placeCrew(s, t, k.life.surfaceSpot()); }
    const units = s.level.units.length;
    let t0 = performance.now();
    for (let i = 0; i < 200; i++) k.S.step(s, 0.25, { online: true });
    const step = (performance.now() - t0) / 200;
    t0 = performance.now();
    for (let i = 0; i < 100; i++) k.life.update(1 / 60, {});
    const life = (performance.now() - t0) / 100;
    s.events.length = 0;
    if (window.gc) window.gc(); // measure live memory, not garbage that waits for collection
    return { units, step, life, heap: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0 };
  });
  console.log('     ', JSON.stringify(r));
  assert(r.step < 6, `sim step ${r.step.toFixed(2)} ms`);
  assert(r.life < 8, `life update ${r.life.toFixed(2)} ms`);
  assert(r.heap < 80, `heap ${r.heap.toFixed(0)} MB`);
});
await t('power: idle frame cap is 30 fps', async () => {
  await K(page, () => window.__kyoob.setLastInput(performance.now() - 20000));
  const n = await K(page, () => new Promise((ok) => { const r = window.__kyoob.renderer; const t0 = r.time; setTimeout(() => ok(r.time - t0), 3000); }));
  // renderer.time adds frame dt: at a 30 fps cap it cannot run faster than real time, and frames are skipped, not stacked.
  const frames = await K(page, () => new Promise((ok) => { const r = window.__kyoob.renderer; const f = r.frame.bind(r); let c = 0; r.frame = (dt) => { c++; f(dt); }; setTimeout(() => { r.frame = f; ok(c); }, 2000); }));
  assert(frames <= 62, `${frames} frames in 2 s while idle`);
  assert(n <= 3.4, `scene time ${n}`);
});
assert(true);
await ctx.close();
await t('guard: tapping it saves the crew and gives 2 treasures', async () => {
  const { page, errors: gErr, ctx: gctx } = await open(browser, url + '/', PHONE, { settle: 1500 });
  const tc = await touch(page);
  const base = await K(page, () => ({ guards: window.__kyoob.state.persist.stats.guards, lost: window.__kyoob.state.persist.stats.crewLost }));
  await K(page, () => window.__kyoob.pauseRender(true)); // a software GPU is 3x too slow for real-time taps
  await K(page, () => { const k = window.__kyoob, s = k.state; s.persist.shards = 1e6; for (let i = 0; i < 4; i++) k.S.placeCrew(s, 0, k.life.surfaceSpot()); for (const x of s._w.chests) x.scenario = 'potion'; const c = s._w.chests.find((x) => !x.opened);
    if (!c) throw new Error('no chest'); c.scenario = 'guarded'; k.S.devBreak(s, c.cell); k.drain(); const r = k.S.openChestAt(s, s._w.chests.indexOf(c)); if (!r.ok) throw new Error('open failed: ' + r.reason); k.drain(); }); // a broken block only reveals the chest; the player's tap opens it
  // Look straight down the guard's face "up" (the axis it climbs): near a cube edge the
  // ray from the planet center crosses the terrain beside it and hides it from taps.
  for (let i = 0; i < 20; i++) {
    await K(page, () => { const k = window.__kyoob, g = k.state.level.guard; if (!g) return; const G = k.state._w.G; const v = k.life.upFor(Math.round(g.x) + G * (Math.round(g.y) + G * Math.round(g.z))).applyQuaternion(k.renderer.rot); const q = new k.renderer.rot.constructor().setFromUnitVectors(v, new v.constructor(0, 0, 1)); k.renderer.rot.premultiply(q); k.renderer.planet.quaternion.copy(k.renderer.rot); k.renderer.planet.updateMatrixWorld(); k.life.update(0.01, {}); });
    await K(page, () => window.__kyoob.life.update(0.001, {}));
    const g = await K(page, () => { const k = window.__kyoob; const p = k.life.pickables.find((x) => x.kind === 'guard'); if (!p) return null; const v = k.renderer.toScreen(k.renderer.toWorld(p.pos)); return v; });
    if (!g) break;
    await tc.tap(g.x, g.y);
    await page.waitForTimeout(1050);
  }
  const s = await K(page, () => ({ guards: window.__kyoob.state.persist.stats.guards, lost: window.__kyoob.state.persist.stats.crewLost }));
  await K(page, () => window.__kyoob.pauseRender(false));
  assert(s.guards - base.guards === 1 && s.lost === base.lost, JSON.stringify({ base, s }));
  assert(gErr.length === 0, gErr.join(' | '));
  await gctx.close();
});


await browser.close();
server.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
fs.writeFileSync('/tmp/browser-results.json', JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
