// S1 planet skies (design-r7 item 11, row 27): each planet's space sky comes from its own blocks.
// Visits 10 planets (one per family; the Wildwoods and Deeps ones with their own top block; and the
// ocean Oshun) on an iPhone-size screen, and 3 of them on a 4K screen (1920x1080 CSS at 2x =
// 3840x2160), by day and by night. Checks, measured on the screenshots:
//  - the skies differ: every pair of planets with different inferred skies differs by >= 10 (RGB
//    distance, 0-255, lower sky) by day or by night, and the mean pair distance is >= 30;
//  - each sky relates to its planet: the day sky's hue (lower sky) is within 30 degrees of the hue
//    of the planet's own color block (sky.js source: the top block, or the next colored layer), and
//    that block is nearer in hue to its own sky than to the average other planet's sky;
//  - by night, every part of the sky carries the planet: the lower sky, the upper sky (deep space,
//    away from the planet and its dust), and the halo around the planet are within 35 degrees of
//    the sky hue (upper and halo: or of the nebula color, which a glowing sea may set); the nebula's own light (the frame minus the same frame with uNeb off, where the
//    band is strong) is within 40 degrees of the nebula color sky.js chose (the leading land, or a glowing sea). The Dezert night reads warm
//    (red above blue in all four);
//  - Lantern Night (X2 uTint) still warms the new sky: red minus blue rises by >= 20 on the
//    Frostlands sky, and the uniform goes back to 0 after it;
//  - the HUD reads: the shard counter digits and the dock percentage keep a WCAG contrast
//    ratio >= 4.5 against the pixels around them, day and night, on every planet and both screens;
//  - reduce motion: the sky holds still: two frames 1 s apart are identical at every sky point.
// Usage: node test/browser/b7-sky.js   (contact sheets /tmp/engB/b7-sky-phone.png, b7-sky-4k.png,
// and day and night shots per planet /tmp/engB/b7-sky-<planet>-day.png, -night.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { serve, launch, open, PHONE } from './harness.js';
import { BIOMES, MAT_COLORS } from '../../src/data.js';
import { skyFor, hexToHsl } from '../../src/sky.js';

const OUT = '/tmp/engB';
const UHD = { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 };
// SKY_PLANETS="Teh End,Teh Void" visits only those (a quick look while working).
const PLANETS = process.env.SKY_PLANETS ? process.env.SKY_PLANETS.split(',') : ['Playnes', 'Swomp', 'Dezert', 'Oshun', 'Snoay Playnes', 'Gravly Hills', 'Nethr Wastes', 'Basalt Deltaz', 'Teh End', 'Teh Void'];
// 4K frames take seconds each on the software GPU: there, the palest day sky, a dark-UI dusk and the Void.
const PLANETS_4K = ['Snoay Playnes', 'Teh End', 'Teh Void'];
const MIN_PAIR = 10, MIN_MEAN = 30, MAX_HUE = 30, MAX_HUE_NIGHT = 35, MAX_HUE_NEB = 40, MIN_CONTRAST = 4.5;
fs.mkdirSync(OUT, { recursive: true });

const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const rgbHue = (c) => hexToHsl(hex(c)).h;
const chroma = (c) => Math.max(...c) - Math.min(...c);
const median = (arr) => { const s = [...arr].sort((a, b) => a - b); return s[s.length >> 1]; };

async function decode(buf) { const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, w: info.width, h: info.height }; }
const px = (img, x, y) => { const i = (Math.min(img.h - 1, Math.max(0, y | 0)) * img.w + Math.min(img.w - 1, Math.max(0, x | 0))) * 3; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
// Median sky color at CSS points pts (device scale dpr).
const skyMedian = (img, pts, dpr) => { const c = pts.map(([x, y]) => px(img, x * dpr, y * dpr)); return [0, 1, 2].map((k) => median(c.map((v) => v[k]))); };
// Text contrast in a box: the background is the median pixel, the text is the pixel with the
// highest contrast to it (antialiased glyphs reach the full text color at their core).
function boxContrast(img, b, dpr) {
  const all = [];
  for (let y = Math.ceil(b.y * dpr); y < (b.y + b.height) * dpr; y++) for (let x = Math.ceil(b.x * dpr); x < (b.x + b.width) * dpr; x++) all.push(px(img, x, y));
  const lums = all.map(lum), ml = median(lums), bg = all[lums.indexOf(ml)];
  let best = 1, tx = bg;
  for (const c of all) { const r = contrast(c, bg); if (r > best) { best = r; tx = c; } }
  return { ratio: +best.toFixed(2), bg: hex(bg), text: hex(tx) };
}

const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = { planets: {}, contrast: [] };
const sheets = { phone: [], '4k': [] };
try {
  // SKY_ONLY=phone skips the 4K pass (a quick look while working; the gate runs both).
  for (const [dname, dev] of [['phone', PHONE], ['4k', UHD]].filter(([d]) => !process.env.SKY_ONLY || d === process.env.SKY_ONLY)) {
    const { page, errors, ctx } = await open(browser, url + '/', dev);
    const dpr = dev.deviceScaleFactor;
    page.setDefaultTimeout(180000); // a 4K frame takes many seconds on the software GPU; a screenshot waits for one
    await page.evaluate(() => { const K = window.__kyoob; K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000); });
    const frames = (n = 3) => page.evaluate((n) => new Promise((ok) => { let k = 0; const f = () => (++k >= n ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
    // Go to the planet with this biome: the next world in the run order is set to it.
    const goTo = (id) => page.evaluate((id) => {
      const K = window.__kyoob, s = K.state;
      s.order[s.world % s.order.length] = id;
      K.S.devDigTo(s, 0.9); K.drain(); K.S.nextWorld(s); K.drain(); K.ui.hideModal();
      K.renderer.resetView();
      const S = K.renderer.skyCols;
      return { biome: s._w.biomeId, source: S && S.source, hue: S && S.hue, nebula: S && S.nebula, lead: S && S.lead, key: S && S.day.join() + S.night.join() };
    }, id);
    const calm = () => page.evaluate(() => {
      const K = window.__kyoob;
      for (const cl of K.renderer.ambient.clouds) cl.gone = 999; // clouds are not the sky
      document.querySelectorAll('#toasts .toast').forEach((t) => t.remove());
      const b = document.getElementById('banner'); if (b) b.hidden = true; // the world banner is not the sky
    });
    // Sky points (CSS px), by part of the sky:
    //  lower: the lower sky (where the gradient shows), clear of the planet by 40 px and of the dock;
    //  upper: deep space above, between the top bar and 45% of the height;
    //  neb: where the nebula band is strong (render.js: weight exp(-22 d^2) x its fade under the HUD
    //    >= 0.3, d = p.y - 0.16 - 0.35 p.x);
    //  halo: just outside the planet, inside the halo ring (24..36 units from the planet center).
    // far: the point's view ray passes > 44 units from the planet center: beyond the dust, the
    // clouds' and weather's ceiling and the halo.
    const skyPoints = () => page.evaluate(() => {
      const K = window.__kyoob, R = K.renderer, W = innerWidth, H = innerHeight;
      const dock = document.getElementById('dock').getBoundingClientRect(), top = document.getElementById('top').getBoundingClientRect();
      const hit = (x, y) => { const p = R.pick(x, y); return p && p.cell >= 0; };
      const rd = (x, y) => { const { origin: o, dir: d } = R.ray(x, y); return o.clone().cross(d).length() / d.length(); };
      const clear = (x, y, m) => ![[0, 0], [m, 0], [-m, 0], [0, m], [0, -m], [m * 0.7, m * 0.7], [-m * 0.7, m * 0.7], [m * 0.7, -m * 0.7], [-m * 0.7, -m * 0.7]].some(([dx, dy]) => hit(x + dx, y + dy));
      const P = { lower: [], upper: [], neb: [], halo: [] };
      const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
      for (let y = top.bottom + 16; y < dock.top - 12; y += H / 90) for (let x = W * 0.02; x < W * 0.98; x += W / 60) {
        if (y > dock.top - 30 && x > dock.left - 20 && x < dock.right + 20) continue;
        const r = rd(x, y);
        if (r >= 24 && r <= 36 && clear(x, y, 8)) P.halo.push([x, y]);
        if (r <= 44 || !clear(x, y, 40)) continue;
        if (y >= H * 0.56) P.lower.push([x, y]);
        if (y <= H * 0.45) P.upper.push([x, y]);
        const px = (x - W / 2) / H, py = (H / 2 - y) / H, qy = 1 - y / H, d = py - 0.16 - 0.35 * px;
        if (Math.exp(-22 * d * d) * (1 - ss(0.82, 0.97, qy)) >= 0.3) P.neb.push([x, y]);
      }
      return P;
    });
    const hud = () => page.evaluate(() => ['#cShards > span', '#dPct'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { s, x: r.x, y: r.y, width: r.width, height: r.height }; }));
    const shot = async () => { await frames(4); const buf = await page.screenshot(); return { buf, img: await decode(buf) }; };

    for (const name of dname === 'phone' ? PLANETS : PLANETS_4K) {
      const id = BIOMES.findIndex((b) => b.name === name);
      assert.ok(id >= 0, name);
      const want = skyFor(id);
      const at = await goTo(id);
      assert.equal(at.biome, id, `${name}: on the planet`);
      assert.equal(at.source, want.source, `${name}: the renderer uses the inferred sky`);
      const rec = (out.planets[name] ||= { source: want.source, sourceHue: Math.round(hexToHsl(MAT_COLORS[want.source][0]).h), lead: at.lead, nebula: at.nebula, key: at.key });
      for (const sky of ['day', 'night']) {
        await page.evaluate((v) => window.__kyoob.ui.h.setting('sky', v), sky);
        await calm();
        await page.waitForTimeout(300);
        const t0 = Date.now();
        const { buf, img } = await shot();
        if (dname === 'phone') fs.writeFileSync(`${OUT}/b7-sky-${name.toLowerCase().replace(/ /g, '-')}-${sky}.png`, buf);
        const P = await skyPoints();
        const n = Object.fromEntries(Object.entries(P).map(([k, v]) => [k, v.length]));
        for (const [k, min] of [['lower', 12], ['upper', 12], ['halo', 6], ['neb', 6]]) assert.ok(n[k] >= min, `${dname} ${name} ${sky}: ${n[k]} ${k} points (${JSON.stringify(n)})`);
        const m = skyMedian(img, P.lower, dpr);
        if (sky === 'night') {
          // Every part of the night sky carries the planet.
          const up = skyMedian(img, P.upper, dpr), halo = skyMedian(img, P.halo, dpr);
          await page.evaluate(() => window.__kyoob.renderer.skyMat.uniforms.uNeb.value.setRGB(0, 0, 0));
          const bare = (await shot()).img;
          await page.evaluate(() => window.__kyoob.renderer.applySky());
          const on = skyMedian(img, P.neb, dpr), off = skyMedian(bare, P.neb, dpr), neb = on.map((v, i) => Math.max(0, v - off[i]));
          const parts = { lower: m, upper: up, halo, nebula: neb };
          const r = (rec[`${dname}-nightParts`] = Object.fromEntries(Object.entries(parts).map(([k, c]) => [k, `${hex(c)} h${Math.round(rgbHue(c))}`])));
          for (const [k, c] of Object.entries(parts)) {
            // The nebula's light must have the nebula color; the other parts the sky hue, or the
            // nebula's where a glowing sea leads it (its light shows over deep space and the halo).
            const nh = hexToHsl(at.nebula).h, wantHue = k === 'nebula' || (k !== 'lower' && hueDist(rgbHue(c), nh) < hueDist(rgbHue(c), at.hue)) ? nh : at.hue;
            const tol = k === 'nebula' ? MAX_HUE_NEB : MAX_HUE_NIGHT;
            assert.ok(chroma(c) >= 3, `${dname} ${name} night ${k}: tinted (${JSON.stringify(r)})`);
            assert.ok(hueDist(rgbHue(c), wantHue) <= tol, `${dname} ${name} night ${k}: hue ${Math.round(rgbHue(c))} vs ${Math.round(wantHue)} (${JSON.stringify(r)})`);
            if (name === 'Dezert') assert.ok(c[0] > c[2], `Dezert night ${k} reads warm: ${hex(c)}`);
          }
        }
        rec[`${dname}-${sky}`] = hex(m);
        if (dname === 'phone') rec[`${sky}Rgb`] = m;
        for (const b of await hud()) {
          const c = boxContrast(img, b, dpr);
          out.contrast.push({ dname, name, sky, el: b.s, ...c });
          assert.ok(c.ratio >= MIN_CONTRAST, `${dname} ${name} ${sky}: ${b.s} contrast ${JSON.stringify(c)}`);
        }
        sheets[dname].push(await sharp(buf).resize({ height: dname === 'phone' ? 520 : 300 }).png().toBuffer());
        console.error(`${dname} ${name} ${sky}: ${hex(m)} (${Date.now() - t0} ms)`);
      }
    }

    if (dname === 'phone') {
      // The skies differ between planets, and each relates to its planet's color block.
      const names = Object.keys(out.planets), pairs = [];
      for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
        const a = out.planets[names[i]], b = out.planets[names[j]];
        if (a.key === b.key) continue; // the same blocks, the same sky (Dezert and Oshun: sand under water)
        const d = Math.max(dist(a.dayRgb, b.dayRgb), dist(a.nightRgb, b.nightRgb));
        pairs.push(d);
        assert.ok(d >= MIN_PAIR, `${names[i]} vs ${names[j]}: skies differ by ${d.toFixed(1)}`);
      }
      out.meanPair = +(pairs.reduce((a, b) => a + b, 0) / pairs.length).toFixed(1);
      assert.ok(out.meanPair >= MIN_MEAN, `mean sky difference ${out.meanPair}`);
      const dayHue = Object.fromEntries(names.map((n) => [n, hexToHsl(hex(out.planets[n].dayRgb)).h]));
      for (const n of names) {
        const p = out.planets[n], own = hueDist(dayHue[n], p.sourceHue);
        const others = names.filter((o) => o !== n).map((o) => hueDist(dayHue[o], p.sourceHue));
        p.hueOff = Math.round(own);
        assert.ok(own <= MAX_HUE, `${n}: day sky hue ${dayHue[n].toFixed(0)} vs its ${p.source} ${p.sourceHue}`);
        assert.ok(own < others.reduce((a, b) => a + b, 0) / others.length, `${n}: its own sky is nearer its ${p.source} than the others`);
        delete p.dayRgb; delete p.nightRgb; delete p.key;
      }

      // Lantern Night (X2) warms the new sky: Frostlands, by night, before and during.
      await goTo(BIOMES.findIndex((b) => b.name === 'Snoay Playnes'));
      await page.evaluate(() => window.__kyoob.ui.h.setting('sky', 'night'));
      await calm();
      const pts = (await skyPoints()).lower;
      const before = skyMedian((await shot()).img, pts, dpr);
      await page.evaluate(() => {
        const K = window.__kyoob, s = K.state; s.persist.shards += 1e12;
        for (let k = 0; k < 200 && s.level.units.length < 6; k++) { const c = K.life.surfaceSpot(); if (c >= 0) K.S.placeCrew(s, 1, c); }
        s.level.eventsDone.lanterns = false; K.S.fireEvent(s, { id: 'lanterns' }); K.drain();
        K.life.fx.filter((f) => f.kind === 'lanterns').pop().t = 12;
        K.renderer.resetView();
      });
      await calm();
      const during = skyMedian((await shot()).img, pts, dpr);
      const tint = await page.evaluate(() => window.__kyoob.renderer.skyMat.uniforms.uTint.value);
      fs.writeFileSync(`${OUT}/b7-sky-lantern.png`, await page.screenshot());
      out.lantern = { before: hex(before), during: hex(during), tint: +tint.toFixed(2), warmUp: (during[0] - during[2]) - (before[0] - before[2]) };
      assert.ok(tint > 0.5, `uTint during Lantern Night: ${tint}`);
      assert.ok(out.lantern.warmUp >= 20, `Lantern Night warms the planet sky: ${JSON.stringify(out.lantern)}`);
      await page.evaluate(() => { window.__kyoob.life.fx.filter((f) => f.kind === 'lanterns').pop().t = 1e6; });
      await frames(4);
      assert.equal(await page.evaluate(() => window.__kyoob.renderer.skyMat.uniforms.uTint.value), 0, 'uTint back to 0 after Lantern Night');

      // Reduce motion: the sky holds still. A fresh planet (no crew walking), clear weather; two
      // frames 1 s apart must be identical at every far sky point (upper, lower, nebula).
      await goTo(BIOMES.findIndex((b) => b.name === 'Dezert'));
      await page.evaluate(() => { const K = window.__kyoob; K.ui.h.setting('reduceMotion', true); K.renderer.setWeather('clear'); });
      await calm();
      await page.waitForTimeout(500);
      const SP = await skyPoints(), far = [...SP.upper, ...SP.lower, ...SP.neb];
      const t0 = await page.evaluate(() => window.__kyoob.renderer.skyMat.uniforms.uTime.value);
      const A = (await shot()).img;
      await page.waitForTimeout(1000);
      const B = (await shot()).img;
      const t1 = await page.evaluate(() => window.__kyoob.renderer.skyMat.uniforms.uTime.value);
      const diff = far.filter(([x, y]) => px(A, x * dpr, y * dpr).some((v, i) => v !== px(B, x * dpr, y * dpr)[i]));
      out.still = { points: far.length, changed: diff.length, skyTime: [t0, t1] };
      assert.equal(t1, t0, 'the sky clock stops with reduce motion');
      assert.ok(far.length >= 30 && diff.length === 0, `the sky is identical 1 s apart with reduce motion: ${JSON.stringify(out.still)}`);
      await page.evaluate(() => { const K = window.__kyoob; K.ui.h.setting('reduceMotion', false); K.renderer.setWeather('restore'); });
      await frames(3);
      assert.ok(await page.evaluate(() => window.__kyoob.renderer.skyMat.uniforms.uTime.value) > t1, 'the sky clock runs again');
    }
    assert.deepEqual(errors, [], `${dname}: console errors`);
    await ctx.close();
  }
  // Contact sheets: day above night, one column per planet.
  for (const [dname, tiles] of Object.entries(sheets).filter(([, t]) => t.length)) {
    const metas = await Promise.all(tiles.map((t) => sharp(t).metadata()));
    const tw = Math.max(...metas.map((m) => m.width)), th = Math.max(...metas.map((m) => m.height));
    const comp = tiles.map((t, i) => ({ input: t, left: Math.floor(i / 2) * tw, top: (i % 2) * th }));
    await sharp({ create: { width: tw * Math.ceil(tiles.length / 2), height: th * 2, channels: 3, background: '#000' } }).composite(comp).png().toFile(`${OUT}/b7-sky-${dname}.png`);
  }
  const minC = out.contrast.reduce((a, c) => (c.ratio < a.ratio ? c : a));
  out.minContrast = minC;
  out.contrastChecks = out.contrast.length;
  delete out.contrast;
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
