// X2: Lantern Night and Star Shower are seen on the planet (design-r7 item 14, acceptance line).
// Events are fired with the dev hook (S.fireEvent, as the dev panel does); the player's part is real
// input: tap Watch, tap a lantern, tap the star. Checks:
//  - lanterns: one per crew unit (12 crew: 12), at most 30 (34 crew: 30); the sky tint uniform is
//    > 0 during Lantern Night and back to 0 after it; Watch centers the lanterns and they are drawn
//    on screen; a tap pops one (no dig); a block tap beside a lantern still digs (lanterns take
//    direct hits only); lanterns off screen or behind the planet are not drawn;
//    the scene adds no object to the scene graph (pooled parts and points: no new draw call);
//  - star: level.star is set when the shower fires; the streaks run (render.js meteor shower); the
//    star block lands; Watch centers it and it is drawn on screen; after a save and a reload it is
//    still there; a tap pays its gems once; after another save and reload it is gone and pays
//    nothing more;
//  - reduce motion: lanterns hang still (no drift), no streaks, no starfall; both stay visible.
// Usage: node test/browser/b7-x2.js   (screenshot /tmp/engB/b7-x2.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
const MAX_DEG = 4;   // the anchor must sit within this angle of the view center
const INSET = 0.08;  // a visual counts as in view inside the screen less this margin
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};
try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  const prep = () => page.evaluate(() => {
    const K = window.__kyoob;
    for (const cl of K.renderer.ambient.clouds) cl.gone = 999; // a cloud may drift over the view; not what we test
    K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000); // no idle ambient mode mid-test
  });
  await prep();
  const crewTo = (n) => page.evaluate((n) => {
    const K = window.__kyoob, s = K.state;
    s.persist.shards += 1e12;
    for (let k = 0; k < 400 && s.level.units.length < n; k++) { const c = K.life.surfaceSpot(); if (c >= 0) K.S.placeCrew(s, 1, c); }
    K.drain();
    return s.level.units.length;
  }, n);
  const fire = (id) => page.evaluate((id) => {
    const K = window.__kyoob, s = K.state;
    s.level.eventsDone[id] = false;
    K.S.fireEvent(s, { id });
    K.drain();
    const fx = K.life.fx.filter((f) => f.kind === id).pop();
    return { dur: fx.dur, items: fx.items ? fx.items.length : 0, star: s.level.star, landed: fx.landed };
  }, id);
  const fxSet = (id, t) => page.evaluate(([id, t]) => { window.__kyoob.life.fx.filter((f) => f.kind === id).pop().t = t; }, [id, t]);
  const frames = (n = 3) => page.evaluate((n) => new Promise((ok) => { let k = 0; const f = () => (++k >= n ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const notice = (id) => page.locator(`.toast.sticky[data-key="rare:${id}"]`);
  const objects = () => page.evaluate(() => { const o = []; window.__kyoob.renderer.scene.traverse((x) => o.push(`${x.type}:${x.name}:${x.parent && x.parent.type}`)); return o.sort().join('|'); });
  const away = () => page.evaluate(() => { const R = window.__kyoob.renderer; R.focusOn(R.cellPos(0), { instant: true }); });
  const taps = () => page.evaluate(() => window.__kyoob.state.persist.stats.taps);
  // A real touch tap once the element holds still and is the one hit at its center (as b7-rare).
  const tapOn = async (loc) => {
    await page.waitForFunction(() => [...document.querySelectorAll('#toasts .toast')].every((t) => t.dataset.sticky && !t.classList.contains('out')), null, { timeout: 15000 }).catch(() => {});
    let prev = null;
    for (let k = 0; k < 80; k++) {
      const b = await loc.boundingBox();
      const hit = b && await loc.evaluate((e, [x, y]) => e.contains(document.elementFromPoint(x, y)), [b.x + b.width / 2, b.y + b.height / 2]);
      if (b && hit && prev && Math.abs(prev.x - b.x) < 0.5 && Math.abs(prev.y - b.y) < 0.5) return page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      prev = b;
      await page.waitForTimeout(120);
    }
    throw new Error('element never held still for a tap');
  };
  const watch = async (id) => {
    const go = notice(id).locator('.toastGo');
    await go.waitFor({ state: 'visible', timeout: 15000 });
    assert.equal((await go.textContent()).trim(), 'Watch', `${id}: the notice has Watch`);
    const t0 = await taps();
    await tapOn(go);
    await page.waitForFunction((id) => !document.querySelector(`.toast.sticky[data-key="rare:${id}"]:not(.out)`), id, { timeout: 8000 });
    await page.waitForFunction(() => !window.__kyoob.renderer._focus, null, { timeout: 8000 });
    await page.waitForTimeout(200);
    assert.equal(await taps(), t0, `${id}: Watch did not dig`);
  };
  // Anchor angle from the view center; the scene's visuals in view; what life drew this frame.
  const view = (id) => page.evaluate(([id, inset]) => {
    const K = window.__kyoob, R = K.renderer, a = K.lastWatch;
    const f = (R.vh / 2) / Math.tan((R.camera.fov * Math.PI) / 360);
    const inside = (v) => !v.behind && v.x > R.vw * inset && v.x < R.vw * (1 - inset) && v.y > R.vh * inset && v.y < R.vh * (1 - inset);
    const m = a && R.toScreen(R.toWorld(a.point));
    const fx = K.life.fx.filter((x) => x.kind === id).pop();
    const vis = K.life.rareVisuals(fx).map((p) => R.toScreen(R.toWorld(p)));
    const kind = id === 'lanterns' ? 'lantern' : 'star';
    const drawn = K.life.pickables.filter((p) => p.kind === kind).map((p) => R.toScreen(R.toWorld(p.pos)));
    return { deg: m ? (Math.atan(Math.hypot(m.x - R.vw / 2, m.y - R.vh / 2) / f) * 180) / Math.PI : null, behind: m ? m.behind : null,
      visuals: vis.length, inView: vis.filter(inside).length, drawn: drawn.length, drawnInView: drawn.filter(inside).length };
  }, [id, INSET]);
  const tint = () => page.evaluate(() => window.__kyoob.renderer.skyMat.uniforms.uTint.value);

  // 1. Lanterns: one per crew unit.
  const n12 = await crewTo(12);
  await page.waitForTimeout(1500); await frames(); // the crew land first (their landing ring is made once, on the first landing)
  const obj0 = await objects();
  await away();
  const L1 = await fire('lanterns');
  out.lanterns12 = { crew: n12, lanterns: L1.items, dur: L1.dur };
  assert.ok(L1.items >= 1 && L1.items === Math.min(30, n12), `one lantern per crew unit: ${JSON.stringify(out.lanterns12)}`);
  assert.ok(L1.dur >= 45, 'the scene lasts at least 45 s');
  await frames();
  out.tintDuring = await tint();
  assert.ok(out.tintDuring > 0, `sky tint uniform > 0 during Lantern Night: ${out.tintDuring}`);
  assert.match(await notice('lanterns').textContent(), /12 lanterns/, 'the notice says how many lanterns rise');
  await fxSet('lanterns', 12); // all have risen (they rise one after another over 10 s)
  await watch('lanterns');
  const v1 = await view('lanterns');
  out.watchLanterns = v1;
  assert.ok(v1.deg !== null && !v1.behind && v1.deg < MAX_DEG, `Watch centers the lanterns: ${JSON.stringify(v1)}`);
  assert.ok(v1.visuals > 0 && v1.inView * 2 >= v1.visuals, `the lantern group is in view: ${JSON.stringify(v1)}`);
  assert.ok(v1.drawn > 0 && v1.drawnInView > 0, `lanterns are drawn on screen: ${JSON.stringify(v1)}`);
  { const now = (await objects()).split('|'), was = obj0.split('|'); const add = now.filter((x) => { const i = was.indexOf(x); if (i < 0) return true; was.splice(i, 1); return false; });
    assert.deepEqual(add, [], 'no new objects in the scene (pooled parts and points only)'); }
  await page.screenshot({ path: `${OUT}/b7-x2.png` });

  // A tap on a lantern pops it: the game's own tap rule must give it the tap there.
  const target = await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer;
    for (const p of K.life.pickables) {
      if (p.kind !== 'lantern') continue;
      const s = R.toScreen(R.toWorld(p.pos));
      const hit = !s.behind && K.tapTarget(s.x, s.y, false);
      if (hit && hit.kind === 'lantern' && hit.item === p.item) return { x: s.x, y: s.y, i: K.life.fx.filter((f) => f.kind === 'lanterns').pop().items.indexOf(p.item) };
    }
    return null;
  });
  assert.ok(target, 'a lantern can be tapped');
  const t0 = await taps();
  await page.touchscreen.tap(target.x, target.y);
  await page.waitForFunction((i) => window.__kyoob.life.fx.filter((f) => f.kind === 'lanterns').pop().items[i].popped, target.i, { timeout: 5000 });
  assert.equal(await taps(), t0, 'popping a lantern does not dig');

  // A block tap still digs with lanterns on screen: tap the planet just beside a drawn lantern
  // (inside the old 28 px enlarged radius, outside the lantern itself). Lanterns take direct hits only.
  const beside = await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer;
    for (const p of K.life.pickables) {
      if (p.kind !== 'lantern') continue;
      const s = R.toScreen(R.toWorld(p.pos));
      if (s.behind) continue;
      for (const [dx, dy] of [[18, 0], [-18, 0], [0, 18], [0, -18], [14, 14], [-14, -14], [22, 8], [-22, -8]]) {
        const x = s.x + dx, y = s.y + dy;
        // On screen, clear of the HUD and toasts: the canvas itself is under the finger.
        if (x < 30 || x > R.vw - 30 || y < R.vh * 0.25 || y > R.vh * 0.75 || document.elementFromPoint(x, y) !== R.gl.domElement) continue;
        const q = R.pick(x, y);
        if (q && q.cell >= 0 && !K.tapTarget(x, y, false) && !K.MATERIALS[K.state._w.type[q.cell]].liquid) return { x, y, lanterns: K.life.pickables.filter((o) => o.kind === 'lantern').length };
      }
    }
    return null;
  });
  assert.ok(beside && beside.lanterns > 0, `a planet spot beside a drawn lantern: ${JSON.stringify(beside)}`);
  const tb = await taps();
  await page.touchscreen.tap(beside.x, beside.y);
  await page.waitForFunction((tb) => window.__kyoob.state.persist.stats.taps > tb, tb, { timeout: 5000 }).catch(() => {});
  out.digBeside = { ...beside, taps: (await taps()) - tb };
  assert.equal(out.digBeside.taps, 1, `a block tap beside a lantern digs: ${JSON.stringify(out.digBeside)}`);

  // Off screen or behind the planet: not drawn.
  await away();
  await frames();
  out.awayLanterns = await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer, A = R.ambient, fx = K.life.fx.filter((f) => f.kind === 'lanterns').pop();
    const drawn = K.life.pickables.filter((p) => p.kind === 'lantern');
    const up = fx.items.filter((it) => !it.popped);
    return { risen: up.length, drawn: drawn.length, drawnOff: drawn.filter((p) => !A._onScreen(p.pos)).length, hiddenOff: up.filter((it) => !A._onScreen(it.p)).length };
  });
  assert.equal(out.awayLanterns.drawnOff, 0, `no lantern drawn off screen: ${JSON.stringify(out.awayLanterns)}`);
  assert.ok(out.awayLanterns.drawn < out.awayLanterns.risen, `lanterns out of view are hidden: ${JSON.stringify(out.awayLanterns)}`);

  // The scene ends: the sky tint goes back to 0.
  await fxSet('lanterns', 1e6);
  await frames();
  out.tintAfter = await tint();
  assert.equal(out.tintAfter, 0, 'sky tint back to 0 after the scene');
  await notice('lanterns').locator('.toastX').click().catch(() => {});

  // Up to 30: 34 crew still give 30 lanterns.
  const n34 = await crewTo(34);
  const L2 = await fire('lanterns');
  out.lanterns34 = { crew: n34, lanterns: L2.items };
  assert.ok(n34 >= 34 && L2.items === 30, `at most 30 lanterns: ${JSON.stringify(out.lanterns34)}`);
  await fxSet('lanterns', 1e6); await frames();
  await notice('lanterns').locator('.toastX').click().catch(() => {});

  // 2. Star Shower: the star is set at fire time, the streaks run, it lands; Watch shows it.
  await away();
  const st = await fire('stars');
  out.star = st;
  assert.ok(st.star && st.star.cell >= 0 && st.star.gems > 0 && st.landed === st.star.cell, `level.star set: ${JSON.stringify(st)}`);
  out.shower = await page.evaluate(() => ({ burst: window.__kyoob.renderer.meteorBurst, weather: window.__kyoob.renderer.weather }));
  assert.ok(out.shower.burst > 0 && out.shower.weather === 'starfall', `the shooting stars start: ${JSON.stringify(out.shower)}`);
  await page.waitForFunction(() => window.__kyoob.renderer.meteorBurst < 12 && window.__kyoob.renderer.meteor.material.opacity > 0, null, { timeout: 10000 });
  assert.match(await notice('stars').textContent(), new RegExp(`tap the star for ${st.star.gems} gems`), 'the notice says what the star gives');
  await fxSet('stars', 4.5); // lands at 4 s of the scene's clock
  await watch('stars');
  const v2 = await view('stars');
  out.watchStar = v2;
  assert.ok(v2.deg !== null && !v2.behind && v2.deg < MAX_DEG, `Watch centers the star: ${JSON.stringify(v2)}`);
  assert.ok(v2.visuals === 1 && v2.inView === 1 && v2.drawn === 1 && v2.drawnInView === 1, `the star is drawn on screen: ${JSON.stringify(v2)}`);
  await page.screenshot({ path: `${OUT}/b7-x2-star.png` });

  // Save and reload before the tap: the star is still there, and still pays.
  const reload = async () => {
    await page.evaluate(() => window.__kyoob.saveState());
    await page.reload();
    await page.waitForFunction(() => window.__kyoob && window.__kyoob.state, null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    await prep();
  };
  const gems = () => page.evaluate(() => window.__kyoob.state.persist.gems);
  await reload();
  const g0 = await gems();
  const reloaded = await page.evaluate(() => window.__kyoob.state.level.star);
  assert.deepEqual(reloaded, st.star, 'the star survives a save and a reload');
  // Turn to it (no scene after a reload, so no Watch) and tap it for real.
  const starTap = () => page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer, s = K.state, c = s.level.star ? s.level.star.cell : K.__starCell;
    K.__starCell = c;
    R.focusOn(R.cellPos(c), { up: K.life.upFor(c), instant: true });
    return c;
  });
  await starTap(); await frames(4);
  const sp = await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer, p = K.life.pickables.find((q) => q.kind === 'star');
    if (!p) return null;
    const s = R.toScreen(R.toWorld(p.pos)), hit = K.tapTarget(s.x, s.y, false);
    return { x: s.x, y: s.y, kind: hit && hit.kind };
  });
  assert.ok(sp && sp.kind === 'star', `the reloaded star is drawn and takes the tap: ${JSON.stringify(sp)}`);
  await page.touchscreen.tap(sp.x, sp.y);
  await page.waitForFunction(() => !window.__kyoob.state.level.star, null, { timeout: 5000 });
  const g1 = await gems();
  out.pay = { before: g0, after: g1, gems: st.star.gems };
  assert.equal(g1 - g0, st.star.gems, `the tap pays the star's gems: ${JSON.stringify(out.pay)}`);
  await page.touchscreen.tap(sp.x, sp.y); // again: nothing there now
  await page.waitForTimeout(500);
  assert.equal(await gems(), g1, 'a second tap pays nothing');
  await reload();
  out.afterReload = await page.evaluate(() => ({ star: window.__kyoob.state.level.star, gems: window.__kyoob.state.persist.gems }));
  assert.equal(out.afterReload.star, null, 'still paid after a reload');
  assert.equal(out.afterReload.gems, g1, 'gems kept, not paid twice');
  await frames(4);
  assert.equal(await page.evaluate(() => window.__kyoob.life.pickables.filter((p) => p.kind === 'star').length), 0, 'no star drawn after it paid');

  // 3. Reduce motion: lanterns hang still, no streaks, no starfall; the scene stays visible.
  await page.evaluate(() => window.__kyoob.ui.h.setting('reduceMotion', true));
  await away();
  await fire('lanterns');
  await watch('lanterns');
  const still = async () => page.evaluate(() => window.__kyoob.life.fx.filter((f) => f.kind === 'lanterns').pop().items.map((it) => it.p.toArray().map((v) => +v.toFixed(4)).join(',')));
  const p1 = await still(); await page.waitForTimeout(1200); await frames(4); const p2 = await still();
  const vr = await view('lanterns');
  out.reduceLanterns = { ...vr, tint: await tint(), moved: p1.filter((p, i) => p !== p2[i]).length };
  assert.equal(out.reduceLanterns.moved, 0, 'no lantern drifts with reduce motion');
  assert.ok(vr.deg < MAX_DEG && vr.drawnInView > 0 && out.reduceLanterns.tint > 0, `lanterns still shown with reduce motion: ${JSON.stringify(out.reduceLanterns)}`);
  await fxSet('lanterns', 1e6); await frames();
  await away();
  const rs = await fire('stars');
  await frames(4);
  out.reduceStars = await page.evaluate(() => ({ burst: window.__kyoob.renderer.meteorBurst, opacity: window.__kyoob.renderer.meteor.material.opacity, weather: window.__kyoob.renderer.weather }));
  assert.ok(out.reduceStars.burst === 0 && out.reduceStars.opacity === 0 && out.reduceStars.weather !== 'starfall', `no streaks with reduce motion: ${JSON.stringify(out.reduceStars)}`);
  await watch('stars');
  const vs = await view('stars');
  out.reduceStar = vs;
  assert.ok(rs.star && vs.deg < MAX_DEG && vs.drawnInView === 1, `the star shows with reduce motion: ${JSON.stringify(vs)}`);

  // 4. A located notice never waits behind other toasts (b7-rare's pair notice once came after 8 s):
  // three chest notices, a level-up, plain toasts and the pair's names queued first.
  out.noticeWait = await page.evaluate(async () => {
    const U = window.__kyoob.ui;
    for (let i = 0; i < 3; i++) U.toast('A chest!', 'Tap it to open', '', { important: true, sticky: true, key: 'qchest' + i, onTap: () => {} });
    U.toast('Level 2', 'x', '', { important: true });
    for (let i = 0; i < 5; i++) U.toast('Ach ' + i, 'plain');
    for (const n of ['Kuchu', 'Puchu', 'Kuchu Puchu']) U.toast(n, 'name');
    const t0 = performance.now();
    U.toast('Scene', 'test', '', { important: true, sticky: true, key: 'rare:qtest', action: 'Watch', onTap: () => {} });
    for (let i = 0; i < 200; i++) { if (document.querySelector('.toast[data-key="rare:qtest"] .toastGo')) break; await new Promise((ok) => setTimeout(ok, 25)); }
    const ms = Math.round(performance.now() - t0);
    for (let i = 0; i < 60 && !document.querySelector('.toast[data-key="Level 2x"]'); i++) await new Promise((ok) => setTimeout(ok, 100));
    return { ms, levelUpShown: !!document.querySelector('.toast[data-key="Level 2x"]') || (U.toastQ || []).some((q) => q.key === 'Level 2x') };
  });
  assert.ok(out.noticeWait.ms < 500 && out.noticeWait.levelUpShown, `a located notice shows at once and the toast it displaced is kept: ${JSON.stringify(out.noticeWait)}`);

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
