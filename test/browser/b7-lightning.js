// W3 lightning (design-r7 item 18, row 30) on screen, through the sim's own strike path:
//  - a storm world; the next scheduled strike on the face that faces the camera (S.strikeOf) is
//    reached with sim steps (1 s steps across the strike second), and the face has rain then;
//  - the struck frontier cell breaks; the bolt draws (all bolt points in the one Points draw, bright
//    pixels along its path vs. the same spots before); the "+N shards" chip shows near the block;
//  - the sky flash runs; no camera shake (camera matrix unchanged); no new scene objects and the
//    same draw calls while the bolt shows;
//  - a second strike with reduce motion: the bolt still draws, the chip shows, no screen flash;
//  - two strikes at once: one thunder (throttled); a far-side strike breaks its block with no
//    flash, thunder or chip;
//  - no console errors.
// Usage: node test/browser/b7-lightning.js   (screenshot /tmp/engB/b7-lightning.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { serve, launch, open, PHONE } from './harness.js';
import { BIOMES } from '../../src/data.js';
import { LIGHTNING } from '../../src/content.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  const dpr = PHONE.deviceScaleFactor;
  page.setDefaultTimeout(120000);
  const frames = (n = 4) => page.evaluate((n) => new Promise((ok) => { let k = 0; const f = () => (++k >= n ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  await page.waitForFunction(() => window.__kyoob && !window.__kyoob.catching);
  await page.evaluate(() => {
    const K = window.__kyoob;
    K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000);
    K.ui.h.setting('sky', 'day');
  });
  // A storm world (family 0 unless this world already storms).
  out.family = await page.evaluate(([fams, id]) => {
    const K = window.__kyoob, s = K.state;
    if (!fams.includes(s._w.family)) { s.order[s.world % s.order.length] = id; K.S.devDigTo(s, 0.9); K.drain(); K.S.nextWorld(s); K.drain(); K.ui.hideModal(); }
    K.renderer.resetView();
    return s._w.family;
  }, [LIGHTNING.families, BIOMES.findIndex((b) => b.family === 0)]);
  assert.ok(LIGHTNING.families.includes(out.family), `a storm family: ${out.family}`);
  await frames(4);

  const calm = () => page.evaluate(() => {
    const K = window.__kyoob;
    for (const cl of K.renderer.ambient.clouds) cl.gone = 999;
    document.querySelectorAll('#toasts .toast').forEach((t) => t.remove());
    const b = document.getElementById('banner'); if (b) b.hidden = true;
  });
  const objects = () => page.evaluate(() => { let n = 0; window.__kyoob.renderer.scene.traverse(() => n++); return n; });
  // The next strike on the face that faces the camera whose cell would show on screen. Two phases,
  // so the "before" pictures (draw calls, pixels) are taken just before the strike, not before a
  // jump of hours: such a jump can start a rare scene (lanterns, a star: glow parts, +1 draw call)
  // or change a face's weather, which made the bolt checks fail about 1 run in 4 (also on 0.6.71).
  // aim(): jump to LEAD s before a strike with no weather change and no other strike on any face
  // around it (strikes off for the jump). strikeNow(): 1 s steps with strikes on across it.
  const LEAD = 20;
  const aim = () => page.evaluate((LEAD) => {
    const K = window.__kyoob, S = K.S, s = K.state, R = K.renderer, L = s.level;
    const cam = R.camera.position.clone().normalize(), n = cam.clone();
    let f = 0, best = -2;
    for (let k = 0; k < 6; k++) { n.set(0, 0, 0).setComponent(k >> 1, k & 1 ? 1 : -1).applyQuaternion(R.planet.quaternion); const d = n.dot(cam); if (d > best) { best = d; f = k; } }
    // Face k's weather changes at p·W − k·W/6 (sim.js weatherPeriod): none in (t − LEAD − 2, t + 2].
    // No other strike on any face from LEAD s before to 15 s after: the page's own clock keeps
    // stepping the sim during the checks, and a second strike moves the chip and the counts.
    const calmWx = (t) => [0, 1, 2, 3, 4, 5].every((k) => {
      if (S.weatherPeriod(k, t - LEAD - 2) !== S.weatherPeriod(k, t + 2)) return false;
      for (let p = S.weatherPeriod(k, t - LEAD - 2); p <= S.weatherPeriod(k, t + 15); p++) { const o = S.strikeOf(s, k, p); if (o && o.t !== t && o.t > t - LEAD - 2 && o.t <= t + 15) return false; }
      return true;
    });
    let st = null;
    for (let p = S.weatherPeriod(f, L.time); !st; p++) { const q = S.strikeOf(s, f, p); if (q && q.t > L.time + LEAD + 2 && Math.abs(q.a) < 0.45 && Math.abs(q.b) < 0.45 && calmWx(q.t)) st = q; }
    S.step(s, st.t - LEAD - L.time, { online: true, lightning: false }); s.events.length = 0;
    K.drain();
    return { f, t: st.t };
  }, LEAD);
  const strikeNow = (st) => page.evaluate(({ f, t }) => {
    const K = window.__kyoob, S = K.S, s = K.state, R = K.renderer, L = s.level;
    if (L.time > t - 2) return { late: L.time - t }; // the page's own clock passed the strike (a very slow baseline)
    S.step(s, t - 2 - L.time, { online: true, lightning: false }); s.events.length = 0;
    const camM = R.camera.matrixWorld.toArray();
    const fx0 = { ...K.lightningFx }, bolts0 = R.ambient.boltCount;
    const evs = [];
    let broke = false;
    for (let k = 0; k < 3; k++) {
      S.step(s, 1, { online: true });
      for (const e of s.events) if (e.kind === 'lightning' && e.face === f) {
        evs.push(e);
        // Broken right after its step (sand above may fall into the hole a moment later: L3).
        broke = s._w.type[e.cell] === 0 && s.events.some((b) => b.kind === 'break' && b.cell === e.cell && b.source === 'weather');
      }
      K.drain();
      if (evs.length) {
        // Hold the sky flash now: its 120 ms animation and 300 ms wall-clock end raced the next
        // animation frame after this long task (the other flake: "the sky flash runs", ~1 in 4).
        const fl = document.getElementById('skyFlash');
        for (const a of fl.getAnimations()) { a.pause(); a.currentTime = 30; }
        clearTimeout(K.ui.flashTimer);
        break;
      }
    }
    // Hold the bolt where it is (view time only) so the checks and the screenshot see it on a slow
    // software renderer; the chip's animation pauses mid-show.
    const A = R.ambient;
    A._held = A.boltLife; A.boltLife = 1e9;
    for (const a of document.getElementById('boltChip').getAnimations()) { a.pause(); a.currentTime = 500; }
    clearTimeout(K.ui.chipTimer); // its 1.5 s wall-clock end would clear it before a slow screenshot
    const e = evs[0];
    return { face: f, t, wx: s.weather[f], wxAt: S.weatherAt(s, f, t), ev: e ? { cell: e.cell, t: e.t, shards: e.shards, mat: e.mat } : null,
      broke, camM, fx0, bolts0, fx: { ...K.lightningFx, last: { ...K.lightningFx.last } }, bolts: R.ambient.boltCount };
  }, st);
  const strikeNext = async () => { const st = await aim(); const r = await strikeNow(st); assert.ok(r.late === undefined, `the page clock passed the strike by ${r.late} s`); return r; };
  // Right after the strike's frame: what the bolt, the chip and the flash show.
  const look = () => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => {
    const K = window.__kyoob, R = K.renderer, A = R.ambient;
    const chip = document.getElementById('boltChip'), flash = document.getElementById('skyFlash');
    const pts = [];
    for (let i = 0; i < 48; i += 4) {
      const j = (A.BOLT0 + i) * 3;
      const v = R.toScreen(R.toWorld(new R.camera.position.constructor(A.pos[j], A.pos[j + 1], A.pos[j + 2])));
      pts.push([v.x, v.y, A.size[A.BOLT0 + i], A.col[(A.BOLT0 + i) * 4 + 3]]);
    }
    const r = chip.getBoundingClientRect();
    ok({ drawn: A.boltDrawn, pts, camM: R.camera.matrixWorld.toArray(),
      chip: { on: chip.classList.contains('on'), text: chip.textContent, x: r.x + r.width / 2, y: r.y + r.height, anims: chip.getAnimations().length },
      flash: { on: flash.classList.contains('on'), anims: flash.getAnimations().filter((a) => a.playState === 'running').length, opacity: +getComputedStyle(flash).opacity } });
  })));
  // Release the held bolt (it ends on the next frame) and the chip.
  const release = () => page.evaluate(() => {
    const A = window.__kyoob.renderer.ambient;
    A.boltLife = A._held || 0.24; A.boltT = A.boltLife;
    for (const a of document.getElementById('boltChip').getAnimations()) a.play();
    const fl = document.getElementById('skyFlash');
    for (const a of fl.getAnimations()) a.play();
    window.__kyoob.ui.flashTimer = setTimeout(() => fl.classList.remove('on'), 300);
    window.__kyoob.ui.chipTimer = setTimeout(() => document.getElementById('boltChip').classList.remove('on'), 1000);
  });
  const grab = async () => {
    const buf = await page.screenshot();
    const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return { buf, px: (x, y) => { const i = (Math.round(y * dpr) * info.width + Math.round(x * dpr)) * 3; return [data[i], data[i + 1], data[i + 2]]; } };
  };

  const objs0 = await objects();
  // Draw calls of one whole frame (as b7-tnt): every pass, shadows included.
  const calls = () => page.evaluate(() => { const R = window.__kyoob.renderer, i = R.gl.info; R.shadowDirty = true; i.autoReset = false; i.reset(); R.frame(0.0001); const n = i.render.calls; i.autoReset = true; return n; });
  // ---------- Strike 1: full effects ----------
  const aim1 = await aim();
  await calm(); await frames(2);
  const calls0 = await calls();
  const before = await grab();
  const s1 = await strikeNow(aim1);
  assert.ok(s1.late === undefined, `the page clock passed the strike by ${s1.late} s`);
  out.s1 = { face: s1.face, t: s1.t, wx: s1.wx, ev: s1.ev, broke: s1.broke };
  assert.equal(s1.wxAt, 'rain', 'a rain storm on the face at the strike');
  assert.ok(s1.ev, 'the strike happened');
  assert.equal(s1.ev.t, s1.t, 'at its scheduled time');
  assert.ok(s1.broke, 'the struck cell broke');
  assert.equal(s1.bolts, s1.bolts0 + 1, 'one bolt started');
  assert.equal(s1.fx.flashes, s1.fx0.flashes + 1, 'the sky flashed');
  assert.equal(s1.fx.thunders, s1.fx0.thunders + 1, 'thunder');
  assert.ok(s1.fx.last.chip, 'the chip showed');
  const l1 = await look();
  await frames(2);
  const held = await look();
  held.chipOpacity = await page.evaluate(() => +getComputedStyle(document.getElementById('boltChip')).opacity);
  held.calls = await calls();
  const shot = await grab();
  fs.writeFileSync(`${OUT}/b7-lightning.png`, shot.buf);
  await release();
  out.l1 = { drawn: l1.drawn, chip: l1.chip, flash: l1.flash, calls: [calls0, held.calls] };
  assert.equal(l1.drawn, 48, 'every bolt point draws');
  assert.equal(held.drawn, 48);
  assert.deepEqual(l1.camM, s1.camM, 'no camera shake');
  assert.ok(l1.flash.on && (l1.flash.anims > 0 || l1.flash.opacity > 0), `the sky flash runs: ${JSON.stringify(l1.flash)}`);
  assert.ok(l1.chip.on && new RegExp(`^\\+[\\d.,]+[kKmM]? shards$`).test(l1.chip.text), `the chip: ${JSON.stringify(l1.chip)}`);
  assert.ok(held.chipOpacity > 0.9, `the chip is visible in the screenshot: opacity ${held.chipOpacity}`);
  // Bolt pixels: brighter than the same spots before the strike (on screen points only).
  const on = held.pts.filter(([x, y, sz, a]) => sz > 0 && a > 0 && x > 2 && y > 2 && x < 400 && y < 872);
  const gain = on.map(([x, y]) => luma(shot.px(x, y)) - luma(before.px(x, y)));
  out.boltPx = { points: on.length, brighter: gain.filter((g) => g >= 25).length, gain: gain.map(Math.round) };
  assert.ok(on.length >= 8 && out.boltPx.brighter >= on.length * 0.7, `the bolt shows on screen: ${JSON.stringify(out.boltPx)}`);
  // The chip sits near the struck block's top.
  const near = held.pts[held.pts.length - 1];
  out.chipAt = [Math.round(l1.chip.x), Math.round(l1.chip.y), Math.round(near[0]), Math.round(near[1])];
  assert.ok(Math.hypot(l1.chip.x - near[0], l1.chip.y - near[1]) < 60, `chip near the strike: ${out.chipAt}`);
  await frames(6);
  const after = await page.evaluate(() => window.__kyoob.renderer.ambient.boltDrawn);
  assert.equal(after, 0, 'the bolt is gone after its life');
  // The bolt adds no draw call: the frame with the bolt held against the frame right after it ends.
  // (Not against calls0 alone: in the seconds between, a wild companion or a scene figure can walk
  // into view and its glow parts add the pooled glow draw, +1, about 1 run in 6.)
  const callsAfter = await calls();
  out.l1.calls.push(callsAfter);
  assert.ok(held.calls <= callsAfter, `no new draw calls while the bolt shows: ${held.calls} with the bolt, ${callsAfter} after it (${calls0} before)`);

  // ---------- Strike 2: reduce motion ----------
  await page.evaluate(() => window.__kyoob.ui.h.setting('reduceMotion', true));
  await frames(2);
  const s2 = await strikeNext();
  const l2 = await look();
  out.s2 = { face: s2.face, t: s2.t, ev: s2.ev, broke: s2.broke, drawn: l2.drawn, flash: l2.flash, chip: l2.chip.on, thunder: [s2.fx.thunders, s2.fx.thunderSkipped] };
  assert.ok(s2.ev && s2.broke, 'the second strike broke its cell');
  assert.equal(s2.bolts, s2.bolts0 + 1, 'reduce motion: the bolt still starts');
  assert.equal(l2.drawn, 48, 'reduce motion: the bolt draws');
  assert.equal(s2.fx.flashes, s2.fx0.flashes, 'reduce motion: no screen flash');
  assert.ok(!l2.flash.anims && l2.flash.opacity === 0, `reduce motion: the flash layer stays clear: ${JSON.stringify(l2.flash)}`);
  assert.ok(s2.fx.last.chip && l2.chip.on, 'reduce motion: the chip still shows');
  assert.deepEqual(l2.camM, s2.camM, 'reduce motion: no camera shake');
  await release();
  // Thunder throttle: two visible strikes in one moment give one thunder (wall-clock gap, so tested
  // in one go). A strike on the far side breaks its block but gives no flash, thunder or chip.
  out.thunder = await page.evaluate((f) => {
    const K = window.__kyoob, s = K.state, fx = K.lightningFx;
    fx.lastThunder = -1e9;
    const t0 = fx.thunders, k0 = fx.thunderSkipped;
    K.S.devStrike(s, f, 0.1, 0.1); K.S.devStrike(s, f, -0.15, 0.05); K.drain();
    return { played: fx.thunders - t0, skipped: fx.thunderSkipped - k0 };
  }, s2.face);
  assert.deepEqual(out.thunder, { played: 1, skipped: 1 }, 'thunder is throttled');
  await release();
  await page.evaluate(() => window.__kyoob.ui.h.setting('reduceMotion', false));
  out.far = await page.evaluate((f) => {
    const K = window.__kyoob, s = K.state, fx = K.lightningFx;
    fx.lastThunder = -1e9;
    const b = { ...fx };
    const cell = K.S.devStrike(s, f ^ 1, 0, 0); // the opposite face: behind the planet
    K.drain();
    return { cell, broke: cell >= 0 && s._w.type[cell] === 0, flashes: fx.flashes - b.flashes, thunders: fx.thunders - b.thunders, skipped: fx.thunderSkipped - b.thunderSkipped, chips: fx.chips - b.chips, hidden: fx.hidden - b.hidden, visible: fx.last.visible };
  }, s2.face);
  assert.ok(out.far.broke, `a far-side strike still breaks its block: ${JSON.stringify(out.far)}`);
  assert.deepEqual([out.far.flashes, out.far.thunders, out.far.skipped, out.far.chips, out.far.hidden, out.far.visible], [0, 0, 0, 0, 1, false], `far side: no flash, thunder or chip: ${JSON.stringify(out.far)}`);
  await release();
  await page.evaluate(() => window.__kyoob.ui.h.setting('reduceMotion', false));
  await frames(4);
  assert.equal(await objects(), objs0, 'no new object in the scene graph');

  assert.deepEqual(errors, [], 'console errors');
  await ctx.close();
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
