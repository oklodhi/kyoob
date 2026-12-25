// X3: Dragon Visit, The Wanderer and Kuchu Puchu are seen on the planet (design-r7 item 14).
// Events are fired with the dev hook (S.fireEvent, as the dev panel does); the player's part is real
// input: tap Watch. Checks, per scene:
//  - dragon: it is drawn and its shadow uniform (render.js uShadow) is on; it is a direct-only tap
//    target; Watch turns to it and it stays drawn in view for at least 3 s of its own clock after
//    the turn, its shadow on the near side; turned away from it, it is not drawn;
//  - wanderer: the wanderer, llamas and campfire are drawn, the campfire glow uniform (uWarm) is on;
//    "Snacks for companions" draws a snack and a heart per llama; Watch shows them in view;
//    turned away, nothing is drawn (the glow uniform may stay: it lights blocks only);
//  - couple: the home has windows; hearts burst over its roof and its windows glow pink (counted
//    apart); Watch shows both in view;
//    turned away, nothing is drawn;
//  - all three: no new object in the scene graph (pooled parts and points: no new draw call);
//  - reduce motion: the dragon hovers (does not move), the fire does not flicker, the hearts hang
//    still; each scene is still drawn in view after Watch.
// Usage: node test/browser/b7-x3.js   (screenshots /tmp/engB/b7-x3*.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
const MAX_DEG = 4;   // the anchor must sit within this angle of the view center
const INSET = 0.08;  // a visual counts as in view inside the screen less this margin
const HOLD_S = 3;    // the dragon stays in view this long after Watch (its scene clock)
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};
try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  out.setup = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state;
    for (const cl of K.renderer.ambient.clouds) cl.gone = 999; // a cloud may drift over the view; not what we test
    K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000); // no idle ambient mode mid-test
    // The pair needs a male and a female villager and an undamaged home: place villagers.
    s.persist.shards += 1e9;
    for (let k = 0; k < 40; k++) {
      const u = s.level.units;
      if (u.some((x) => x.type === 0 && x.gender === 'm') && u.some((x) => x.type === 0 && x.gender === 'f')) break;
      const c = K.life.surfaceSpot();
      if (c >= 0) K.S.placeCrew(s, 0, c);
    }
    K.drain();
    return { villagers: s.level.units.filter((x) => x.type === 0).map((x) => x.gender).join(''), homes: s._w.structures.filter((x) => x.hollow && !x.damaged).length };
  });
  // Fire an event with one scene left locked, so the scene is known (fireEvent picks a locked one).
  const fire = (id, scene) => page.evaluate(([id, scene]) => {
    const K = window.__kyoob, s = K.state;
    s.level.eventsDone[id] = false;
    s.persist.scenes[id] = 31 & ~(1 << scene);
    K.S.fireEvent(s, { id });
    K.drain();
    const fx = K.life.fx.filter((f) => f.kind === id).pop();
    return { dur: fx.dur, scene: fx.scene, pair: !!s.level.pair, windows: fx.windows ? fx.windows.length : null, hearts: fx.hearts ? fx.hearts.length : null };
  }, [id, scene]);
  const frames = (n = 3) => page.evaluate((n) => new Promise((ok) => { let k = 0; const f = () => (++k >= n ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const notice = (id) => page.locator(`.toast.sticky[data-key="rare:${id}"]`);
  const objects = () => page.evaluate(() => { const o = []; window.__kyoob.renderer.scene.traverse((x) => o.push(`${x.type}:${x.name}:${x.parent && x.parent.type}`)); return o.sort().join('|'); });
  const away = () => page.evaluate(() => { const R = window.__kyoob.renderer; R.focusOn(R.cellPos(0), { instant: true }); });
  const taps = () => page.evaluate(() => window.__kyoob.state.persist.stats.taps);
  const endScene = async (id) => {
    await page.evaluate((id) => { for (const f of window.__kyoob.life.fx) if (f.kind === id) f.t = 1e6; }, id);
    await frames();
    await notice(id).locator('.toastX').click().catch(() => {});
  };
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
    assert.equal(await taps(), t0, `${id}: Watch did not dig`);
  };
  // The scene now: anchor angle from the view center, its visuals (rareVisuals) in view, what was
  // drawn this frame (fx.drawn), the dragon (its tap target, pushed only when drawn) and its
  // shadow center, and the two block uniforms.
  const view = (id) => page.evaluate(([id, inset]) => {
    const K = window.__kyoob, R = K.renderer, a = K.lastWatch, U = R.uniforms;
    const f = (R.vh / 2) / Math.tan((R.camera.fov * Math.PI) / 360);
    const inside = (v) => !v.behind && v.x > R.vw * inset && v.x < R.vw * (1 - inset) && v.y > R.vh * inset && v.y < R.vh * (1 - inset);
    const scr = (p) => R.toScreen(R.toWorld(p));
    const m = a && scr(a.point);
    const fx = K.life.fx.filter((x) => x.kind === id).pop();
    const vis = K.life.rareVisuals(fx).map(scr);
    const sh = U.uShadow.value, warm = U.uWarm.value;
    const r = { t: fx.t, deg: m ? (Math.atan(Math.hypot(m.x - R.vw / 2, m.y - R.vh / 2) / f) * 180) / Math.PI : null, behind: m ? m.behind : null,
      visuals: vis.length, inView: vis.filter(inside).length, drawn: fx.drawn || 0, heartsDrawn: fx.heartsDrawn || 0, windowsDrawn: fx.windowsDrawn || 0,
      shadow: +Math.hypot(sh.x, sh.y, sh.z).toFixed(3), shadowR: +sh.w.toFixed(2), warm: +warm.w.toFixed(2), glows: R.ambient.glowN };
    if (id === 'dragon') {
      const p = K.life.pickables.find((q) => q.kind === 'dragon');
      r.dragon = p ? (inside(scr(p.pos)) ? 'in' : 'out') : 'none';
      r.direct = p ? !!p.direct : null;
      r.pos = fx.pos.toArray().map((v) => +v.toFixed(3)).join(',');
      if (r.shadow > 0) { // the shadow's center: where the line from the planet center to the dragon meets the surface
        const d = fx.up.clone(), c = d.clone().multiplyScalar(16 / Math.max(Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)) + 2); // core half 16, ground a little above
        const s = scr(c);
        r.shadowIn = inside(s);
      }
    }
    if (id === 'pair') r.hearts = fx.hearts ? fx.hearts.map((h) => h.p.toArray().map((v) => +v.toFixed(3)).join(',')).join(';') : '';
    if (id === 'wanderer') r.glowA = +R.ambient.col[(R.ambient.GLOW0) * 4 + 3].toFixed(3);
    return r;
  }, [id, INSET]);
  // Turn the camera to the far side of a point: the scene is behind the planet.
  const turnAway = (id) => page.evaluate((id) => {
    const K = window.__kyoob, R = K.renderer, fx = K.life.fx.filter((x) => x.kind === id).pop();
    const p = id === 'dragon' ? fx.pos.clone() : id === 'wanderer' ? fx.at.clone() : fx.top.clone();
    const d = p.normalize().negate();
    R.focusOn(d.multiplyScalar(R.w.G / 2), { instant: true });
  }, id);

  await page.waitForTimeout(1500); await frames(); // the crew land first (their landing ring is made once)
  const obj0 = await objects();
  const noNewObjects = async (what) => {
    const now = (await objects()).split('|'), was = obj0.split('|');
    const add = now.filter((x) => { const i = was.indexOf(x); if (i < 0) return true; was.splice(i, 1); return false; });
    assert.deepEqual(add, [], `${what}: no new objects in the scene (pooled parts and points only)`);
  };

  // 1. Dragon Visit ("Dragon circles the planet").
  await away();
  const D = await fire('dragon', 0);
  assert.ok(D.dur >= 45 && D.scene === 0, `dragon fired: ${JSON.stringify(D)}`);
  await frames();
  const d0 = await view('dragon');
  out.dragonFire = d0;
  assert.ok(d0.shadow > 0 && d0.shadowR > 0, `the dragon's shadow uniform is on: ${JSON.stringify(d0)}`);
  await watch('dragon');
  const dw = await view('dragon');
  out.dragonWatch = dw;
  assert.ok(dw.deg !== null && !dw.behind && dw.deg < MAX_DEG, `Watch centers the dragon's anchor: ${JSON.stringify(dw)}`);
  assert.equal(dw.direct, true, 'the dragon takes direct hits only');
  // It flies on: drawn in view, its shadow on the near side, for HOLD_S s of its clock (and of wall time).
  const t0 = dw.t, w0 = Date.now(), samples = [];
  for (let k = 0; k < 400; k++) {
    const v = await view('dragon');
    samples.push(v);
    assert.ok(v.dragon === 'in', `the dragon stays in view after Watch (${(v.t - t0).toFixed(2)} s): ${JSON.stringify(v)}`);
    assert.ok(v.shadow > 0 && v.shadowIn, `its shadow is on the near side (${(v.t - t0).toFixed(2)} s): ${JSON.stringify(v)}`);
    if (v.t - t0 >= HOLD_S && Date.now() - w0 >= HOLD_S * 1000) break;
    await page.waitForTimeout(150);
  }
  const last = samples[samples.length - 1];
  out.dragonHold = { s: +(last.t - t0).toFixed(2), wall: Date.now() - w0, samples: samples.length, moved: samples[0].pos !== last.pos };
  assert.ok(out.dragonHold.s >= HOLD_S && out.dragonHold.moved, `the dragon flew in view ${HOLD_S} s: ${JSON.stringify(out.dragonHold)}`);
  await page.screenshot({ path: `${OUT}/b7-x3.png` });
  await noNewObjects('dragon');
  await turnAway('dragon'); await frames();
  out.dragonAway = await view('dragon');
  assert.equal(out.dragonAway.dragon, 'none', `the dragon is not drawn behind the planet: ${JSON.stringify(out.dragonAway)}`);
  await endScene('dragon');
  out.dragonEnd = await view('dragon').catch(() => null);
  assert.equal(await page.evaluate(() => window.__kyoob.renderer.uniforms.uShadow.value.length()), 0, 'no shadow after the scene');

  // 2. The Wanderer ("Snacks for companions").
  await away();
  const W = await fire('wanderer', 3);
  assert.ok(W.dur >= 45 && W.scene === 3, `wanderer fired: ${JSON.stringify(W)}`);
  await frames();
  assert.ok((await view('wanderer')).warm > 0, 'the campfire glow uniform is on');
  await watch('wanderer');
  await frames();
  const ww = await view('wanderer');
  out.wandererWatch = ww;
  assert.ok(ww.deg !== null && !ww.behind && ww.deg < MAX_DEG, `Watch centers the wanderer: ${JSON.stringify(ww)}`);
  assert.ok(ww.visuals === 2 && ww.inView === 2, `the wanderer and its campfire are in view: ${JSON.stringify(ww)}`);
  // biped 1 + llamas 2 + a snack and a heart per llama 4 + a snack in hand 1 + flame 2 = 10
  assert.equal(ww.drawn, 10, `the wanderer, llamas, snacks and campfire are drawn: ${JSON.stringify(ww)}`);
  assert.ok(ww.warm > 0 && ww.glows > 0, `the campfire lights the blocks and glows: ${JSON.stringify(ww)}`);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/b7-x3-wanderer.png` });
  await noNewObjects('wanderer');
  await turnAway('wanderer'); await frames();
  out.wandererAway = await view('wanderer');
  assert.equal(out.wandererAway.drawn, 0, `nothing of the wanderer drawn behind the planet: ${JSON.stringify(out.wandererAway)}`);
  await endScene('wanderer');
  assert.equal(await page.evaluate(() => window.__kyoob.renderer.uniforms.uWarm.value.w), 0, 'no campfire glow after the scene');

  // 3. Kuchu Puchu: hearts from the home, pink windows.
  await away();
  const P = await fire('pair', 0);
  out.pairFire = { ...P, setup: out.setup };
  assert.ok(P.pair && P.dur >= 45 && P.hearts > 0, `the pair moved in: ${JSON.stringify(out.pairFire)}`);
  assert.ok(P.windows > 0, `the couple's home has windows to glow: ${JSON.stringify(out.pairFire)}`);
  await watch('pair');
  await frames();
  const pw = await view('pair');
  out.pairWatch = { ...pw, hearts: undefined };
  assert.ok(pw.deg !== null && !pw.behind && pw.deg < MAX_DEG, `Watch centers the couple: ${JSON.stringify(out.pairWatch)}`);
  assert.ok(pw.visuals === 2 && pw.inView === 2, `the couple and the hearts over the roof are in view: ${JSON.stringify(out.pairWatch)}`);
  assert.ok(pw.heartsDrawn >= 3, `hearts are drawn over the roof: ${JSON.stringify(out.pairWatch)}`);
  assert.ok(pw.windowsDrawn > 0 && pw.glows >= pw.windowsDrawn, `the windows glow pink: ${JSON.stringify(out.pairWatch)}`);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/b7-x3-couple.png` });
  await noNewObjects('couple');
  await turnAway('pair'); await frames();
  out.pairAway = await view('pair');
  assert.equal(out.pairAway.drawn, 0, `nothing of the couple's scene drawn behind the planet: ${JSON.stringify({ ...out.pairAway, hearts: undefined })}`);
  out.pairAway.hearts = undefined;
  await endScene('pair');

  // 4. Reduce motion: no fast motion; each scene still drawn in view after Watch.
  await page.evaluate(() => window.__kyoob.ui.h.setting('reduceMotion', true));
  const holds = async (id, key) => { const a = await view(id); await page.waitForTimeout(1200); await frames(4); const b = await view(id); return { a, b, same: a[key] === b[key], dt: +(b.t - a.t).toFixed(2) }; };
  await away();
  await fire('dragon', 0);
  await watch('dragon');
  await frames();
  const rd = await holds('dragon', 'pos');
  out.reduceDragon = { same: rd.same, dt: rd.dt, dragon: rd.b.dragon, deg: rd.b.deg, shadow: rd.b.shadow };
  assert.ok(rd.same && rd.dt > 0, `the dragon hovers with reduce motion: ${JSON.stringify(out.reduceDragon)}`);
  assert.ok(rd.b.dragon === 'in' && rd.b.deg < MAX_DEG && rd.b.shadow > 0 && rd.b.shadowIn, `the dragon and its shadow stay in view with reduce motion: ${JSON.stringify(rd.b)}`);
  await page.screenshot({ path: `${OUT}/b7-x3-reduce-dragon.png` });
  await endScene('dragon');
  await away();
  await fire('wanderer', 0);
  await watch('wanderer');
  await frames();
  const rw = await holds('wanderer', 'glowA');
  out.reduceWanderer = { same: rw.same, glowA: rw.b.glowA, drawn: rw.b.drawn, inView: rw.b.inView, warm: rw.b.warm };
  assert.ok(rw.same && rw.b.glowA > 0, `the campfire does not flicker with reduce motion: ${JSON.stringify(out.reduceWanderer)}`);
  assert.ok(rw.b.drawn >= 5 && rw.b.inView === 2 && rw.b.warm > 0, `the wanderer and its fire stay visible with reduce motion: ${JSON.stringify(out.reduceWanderer)}`);
  await endScene('wanderer');
  await away();
  await fire('pair', 1);
  await watch('pair');
  await frames();
  const rp = await holds('pair', 'hearts');
  out.reducePair = { same: rp.same, hearts: rp.b.heartsDrawn, windows: rp.b.windowsDrawn, inView: rp.b.inView, deg: rp.b.deg };
  assert.ok(rp.same, `the hearts hang still with reduce motion: ${JSON.stringify(out.reducePair)}`);
  assert.ok(rp.b.heartsDrawn >= 3 && rp.b.windowsDrawn > 0 && rp.b.inView === 2 && rp.b.deg < MAX_DEG, `the couple's scene stays visible with reduce motion: ${JSON.stringify(out.reducePair)}`);
  await endScene('pair');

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
