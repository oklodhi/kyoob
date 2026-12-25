// W2 weather on the blocks (design-r7 item 18, row 29): every row of the design table (lines
// 386-398) on screen. Forces each kind on every face (renderer.setWeather, the dev and rare-event
// path) and moves the world clock with sim steps (the cover follows level.time: no real-time wait).
// Pixels are read at block-face centers that face the camera (picked: the ray enters through the
// block's up face) and compared with the bare state of the same planet, sky and points:
//  - snow: half cover is broken (10-90% of tops white), full cover >= 0.95 after 130 s, tops white
//    (luma +35, low chroma); a plus of 5 blocks dug under full snow leaves bare, newly open floors
//    (no snow, dark pixels) that build from bare while it snows; 190 s of clear melts it back;
//  - rain: tops darker (>= 60% of tops without a puddle lose 15% luma), a few scattered puddles
//    (3-30% of tops show the grey-blue sheen), no puddle sheen or wet look on side faces (<= 3%,
//    median change <= 6); per-point change >= 25; 70 s of clear dries them back;
//  - petals: pink speckles on grass and leaves tops (>= 8% of them gain red over green by 40);
//  - fireflies (night): grass and leaves glow (mean luma +8 over the bare night);
//  - dust: sandy tint (25 nearer a sand color, change >= 15);
//  - bubbles (Oshun): water surfaces shimmer more (pixel change between two clock times >= bare's + 6);
//  - motes: violet sparkle on tops (>= 8% of tops gain blue over green by 30);
//  - embers (Nethr Wastes): lava pulses brighter (luma +12) and black specks on tops (>= 8% of tops
//    lose 40% of their luma);
//  - ash (Nethr Wastes): grey dusting (change >= 20, chroma drops);
//  - clear: every cover goes back to 0 after each kind;
//  - work cells win: a swallowed and a drained cell under full snow show their effect, not snow;
//  - reduce motion: snow still builds; no new object in the scene graph; no console errors.
// Usage: node test/browser/b7-weather.js   (screenshots /tmp/engB/b7-weather-<row>.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { serve, launch, open, PHONE } from './harness.js';
import { BIOMES } from '../../src/data.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const chroma = (c) => Math.max(...c) - Math.min(...c);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const frac = (a, f) => a.filter(f).length / a.length;
const r1 = (x) => +x.toFixed(2);
try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  const dpr = PHONE.deviceScaleFactor;
  page.setDefaultTimeout(120000);
  const frames = (n = 4) => page.evaluate((n) => new Promise((ok) => { let k = 0; const f = () => (++k >= n ? ok() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  await page.evaluate(() => {
    const K = window.__kyoob;
    K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000);
    K.ui.h.setting('sky', 'day');
    K.renderer.resetView();
  });
  const sky = (v) => page.evaluate((v) => window.__kyoob.ui.h.setting('sky', v), v);
  const calm = () => page.evaluate(() => {
    const K = window.__kyoob;
    for (const cl of K.renderer.ambient.clouds) cl.gone = 999; // a cloud over a top is not weather
    document.querySelectorAll('#toasts .toast').forEach((t) => t.remove());
    const b = document.getElementById('banner'); if (b) b.hidden = true;
  });
  // Force a kind on every face and move the world clock sec seconds (sim steps; no crew placed).
  const weather = (kind, sec) => page.evaluate(([kind, sec]) => {
    const K = window.__kyoob, s = K.state;
    K.renderer.setWeather(kind);
    for (let k = 0; k < sec; k++) K.S.step(s, 1, { online: true });
    K.drain();
  }, [kind, sec]).then(() => frames(2));
  const cover = () => page.evaluate(() => { const R = window.__kyoob.renderer, f = R._wxFace; return [...R.uniforms.uCover.value[f].toArray()]; });
  const objects = () => page.evaluate(() => { let n = 0; window.__kyoob.renderer.scene.traverse(() => n++); return n; });
  const goTo = (name) => page.evaluate((id) => {
    const K = window.__kyoob, s = K.state;
    s.order[s.world % s.order.length] = id;
    K.S.devDigTo(s, 0.9); K.drain(); K.S.nextWorld(s); K.drain(); K.ui.hideModal();
    K.renderer.resetView();
    return s._w.biomeId;
  }, BIOMES.findIndex((b) => b.name === name));

  // Face centers that face the camera on the face whose up points most at the camera: solid tops
  // (with their material), and screen points on any liquid surface.
  const findPoints = () => page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer, w = R.w, G = w.G, M = K.MATERIALS, V = R.camera.position.constructor;
    let best = -2, f = 0;
    const cam = R.camera.position.clone().normalize(), n = new V();
    for (let k = 0; k < 6; k++) {
      n.set(0, 0, 0).setComponent(k >> 1, k & 1 ? 1 : -1).applyQuaternion(R.planet.quaternion);
      const d = n.dot(cam); if (d > best) { best = d; f = k; }
    }
    R._wxFace = f;
    const a = f >> 1, s = f & 1 ? 1 : -1, step = [1, G, G * G][a] * s;
    const tops = [], liquids = [], sides = [], seen = new Set();
    for (let y = innerHeight * 0.28; y < innerHeight * 0.72; y += 10) for (let x = innerWidth * 0.12; x < innerWidth * 0.88; x += 10) {
      const p = R.pick(x, y);
      if (p && p.liquid >= 0 && p.cell === p.liquid) { liquids.push({ cell: p.cell, x, y, mat: M[w.type[p.cell]].name }); continue; } // any visible liquid surface
      if (!p || p.cell < 0 || p.air < 0 || seen.has(p.cell)) continue;
      const ups = R._ups(p.cell % G, ((p.cell / G) | 0) % G, (p.cell / (G * G)) | 0), d = p.air - p.cell;
      const fa = Math.abs(d) === 1 ? 0 : Math.abs(d) === G ? 1 : Math.abs(d) === G * G ? 2 : -1, fs = Math.sign(d);
      if (fa < 0) continue;
      // Side faces: the ray enters a face that is not one of the cell's up faces (its gravity, sim.js downOf).
      if (!(ups & ((fs > 0 ? 1 : 2) << (2 * fa)))) {
        seen.add(p.cell);
        const c = R.cellPos(p.cell); c.setComponent(fa, c.getComponent(fa) + fs * 0.5);
        R.planet.localToWorld(c);
        const q = R.toScreen(c);
        if (R.pick(q.x, q.y)?.cell === p.cell) sides.push({ cell: p.cell, x: q.x, y: q.y, mat: M[w.type[p.cell]].name });
        continue;
      }
      if (p.air !== p.cell + step) continue; // tops of the face that faces the camera
      seen.add(p.cell);
      const c = R.cellPos(p.cell); c.setComponent(a, c.getComponent(a) + s * 0.5);
      R.planet.localToWorld(c);
      const q = R.toScreen(c);
      tops.push({ cell: p.cell, x: q.x, y: q.y, mat: M[w.type[p.cell]].name });
    }
    return { face: f, axis: a, sign: s, step, tops, liquids, sides };
  });

  const shot = async (name) => {
    await calm(); await frames(5);
    const buf = await page.screenshot();
    fs.writeFileSync(`${OUT}/b7-weather-${name}.png`, buf);
    const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return (x, y) => { // 3x3 device-pixel mean
      const c = [0, 0, 0];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const i = ((Math.round(y * dpr) + dy) * info.width + Math.round(x * dpr) + dx) * 3;
        c[0] += data[i] / 9; c[1] += data[i + 1] / 9; c[2] += data[i + 2] / 9;
      }
      return c;
    };
  };
  const look = (img, pts) => pts.map((p) => img(p.x, p.y));
  const stats = (cols) => ({ luma: r1(mean(cols.map(luma))), chroma: r1(mean(cols.map(chroma))), minCh: r1(mean(cols.map((c) => Math.min(...c)))) });
  const clearAll = async (sec = 200) => { await weather('clear', sec); const c = await cover(); assert.ok(c[0] === 0 && c[1] === 0 && c[2] === 0, `clear: covers fade out: ${c}`); };

  // ---------- A green planet (family 0): snow, rain, petals, fireflies, dust, bubbles, motes ----------
  const P = await findPoints();
  out.face = P.face;
  const tops = P.tops, sides = P.sides, greens = tops.filter((p) => p.mat === 'grass' || p.mat === 'leaves');
  out.points = { tops: tops.length, greens: greens.length, sides: sides.length };
  assert.ok(tops.length >= 30 && greens.length >= 12 && sides.length >= 10, `points in view: ${JSON.stringify(out.points)}`);
  const objs0 = await objects();

  await clearAll();
  const bareImg = await shot('bare');
  const bare = look(bareImg, tops), bareG = look(bareImg, greens), bareS = look(bareImg, sides);
  out.bare = stats(bare);

  // Snow: half cover is broken, full cover is white.
  await weather('snow', 60);
  const half = look(await shot('snow-half'), tops);
  const isWhite = (c) => Math.min(...c) >= 150 && chroma(c) <= 30;
  out.snowHalf = { white: r1(frac(half, isWhite)), cover: r1((await cover())[0]) };
  assert.ok(out.snowHalf.white >= 0.1 && out.snowHalf.white <= 0.9, `half snow is broken (blocks show through): ${JSON.stringify(out.snowHalf)}`);
  await weather('snow', 70);
  const cs = await cover();
  assert.ok(cs[0] >= 0.95, `snow cover after 130 s: ${cs}`);
  const snow = look(await shot('snow'), tops);
  out.snow = stats(snow);
  assert.ok(out.snow.luma >= out.bare.luma + 35, `tops whiten: ${JSON.stringify([out.bare, out.snow])}`);
  assert.ok(out.snow.minCh >= 135 && out.snow.chroma <= 25, `snow reads white: ${JSON.stringify(out.snow)}`);

  // Work cells win over snow: a swallowed and a drained top (marks injected each frame).
  const whiteTops = tops.filter((p, i) => isWhite(snow[i]) && dist(bare[i], snow[i]) >= 60); // snowy now, a colored block below
  whiteTops.sort((p, q) => Math.hypot(p.x - 201, p.y - 437) - Math.hypot(q.x - 201, q.y - 437));
  const [swc, drc] = [whiteTops[0], whiteTops.find((p) => Math.hypot(p.x - whiteTops[0].x, p.y - whiteTops[0].y) > 30)];
  await page.evaluate(([a, b]) => {
    const R = window.__kyoob.renderer, e0 = R.endWork;
    R._wxTestEnd = e0;
    R.endWork = function () { this.markWork(a, 'swallow', 0.5); this.markWork(b, 'drain', 0.9); e0.call(this); };
  }, [swc.cell, drc.cell]);
  const wImg = await shot('work-cells');
  await page.evaluate(() => { const R = window.__kyoob.renderer; R.endWork = R._wxTestEnd; });
  const sw = wImg(swc.x, swc.y), dr = wImg(drc.x, drc.y);
  const swSnow = snow[tops.indexOf(swc)], drSnow = snow[tops.indexOf(drc)];
  out.work = { at: [swc.x, swc.y, drc.x, drc.y].map(Math.round), swallow: sw.map(Math.round), swSnow: swSnow.map(Math.round), drain: dr.map(Math.round), drSnow: drSnow.map(Math.round) };
  assert.ok(isWhite(swSnow) && isWhite(drSnow), `both cells were snowy: ${JSON.stringify(out.work)}`);
  assert.ok(!isWhite(sw) && dist(sw, swSnow) >= 40, `a swallowed cell shows its block in the vortex, not snow: ${JSON.stringify(out.work)}`);
  assert.ok(!isWhite(dr) && dist(dr, drSnow) >= 40 && dr[2] >= dr[0], `a drained cell shows the teal drain, not snow: ${JSON.stringify(out.work)}`);

  // Dig a plus of 5 snowy tops away from liquids: the floors are newly open and bare.
  const dry = await page.evaluate((cells) => {
    const K = window.__kyoob, w = K.renderer.w, G = w.G;
    return cells.filter((c) => { const x = c % G, y = ((c / G) | 0) % G, z = (c / (G * G)) | 0;
      for (let dz = -3; dz <= 3; dz++) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const t = w.type[(x + dx) + G * ((y + dy) + G * (z + dz))]; if (t && K.MATERIALS[t].liquid) return false; }
      return true; });
  }, tops.map((p) => p.cell));
  // Candidates nearest the screen center; the first whose floor shows between the pit walls.
  const cands = tops.filter((p) => dry.includes(p.cell) && p.cell !== swc.cell && p.cell !== drc.cell).sort((p, q) => Math.hypot(p.x - 201, p.y - 437) - Math.hypot(q.x - 201, q.y - 437));
  const dugCells = [];
  let dug = null;
  for (const mid of cands.slice(0, 6)) {
    if (dugCells.some((c) => Math.abs(c - mid.cell) <= 2 * 56 * 56 + 2 * 56 + 2)) continue; // away from earlier pits
    dug = await digPlus(mid);
    dugCells.push(...dug.cells);
    if (dug.seen.length >= 3 && dug.belowOpen) break; // (a floor under a tree or ledge is not open to the sky)
  }
  async function digPlus(mid) { return page.evaluate(([cell, step, a, s]) => {
    const K = window.__kyoob, R = K.renderer, w = R.w, G = w.G, u = [1, G, G * G][(a + 1) % 3], v = [1, G, G * G][(a + 2) % 3];
    const cells = [cell, cell + u, cell - u, cell + v, cell - v].filter((c) => w.type[c] !== 0 && !K.MATERIALS[w.type[c]].liquid);
    for (const c of cells) K.S.devBreak(K.state, c);
    K.drain();
    R.rebuild(Infinity);
    const below = cell - step;
    const c = R.cellPos(below); c.setComponent(a, c.getComponent(a) + s * 0.5);
    R.planet.localToWorld(c);
    const q = R.toScreen(c);
    const seen = [];
    for (let y = q.y - 24; y <= q.y + 24; y += 2) for (let x = q.x - 24; x <= q.x + 24; x += 2) { const p = R.pick(x, y); if (p && p.cell === below && p.air === cell) seen.push([x, y]); }
    return { cells, air: cells.every((c) => w.type[c] === 0), below, belowType: w.type[below], floors: cells.map((c) => w.type[c - step] ? R.topCover(c - step, a, s)[0] : 0), belowOpen: !!(R.wxOpen[below] & (1 << a)), belowStamped: R.wxStamp.has(below * 3 + a), seen };
  }, [mid.cell, P.step, P.axis, P.sign]); }
  assert.ok(dug.air, 'the dug cells are air');
  assert.ok(dug.belowType !== 0 && dug.belowOpen && dug.belowStamped, `the floor is a newly open top: ${JSON.stringify(dug)}`);
  assert.ok(dug.floors.every((x) => x === 0), `no snow on any newly open floor: ${dug.floors}`);
  assert.ok(dug.seen.length >= 3, `the dug floor shows on screen: ${dug.seen.length} points`);
  const dImg = await shot('dug');
  const fls = dug.seen.map(([x, y]) => luma(dImg(x, y)));
  out.dug = { points: fls.length, floorLuma: r1(median(fls)) };
  assert.ok(out.dug.floorLuma <= out.snow.luma - 35, `the dug floor is not snow white: ${JSON.stringify(out.dug)}`);
  await weather('snow', 30);
  const fl = await page.evaluate(([b, a, s]) => window.__kyoob.renderer.topCover(b, a, s), [dug.below, P.axis, P.sign]);
  assert.ok(fl[0] > 0.2 && fl[0] < 0.7, `the floor builds snow from bare while it snows: ${fl}`);

  const gone = new Set([...dugCells, swc.cell, drc.cell]);
  const keepI = tops.map((p, i) => (gone.has(p.cell) ? -1 : i)).filter((i) => i >= 0);
  const kTops = keepI.map((i) => tops[i]), kBare = keepI.map((i) => bare[i]), kb = stats(kBare);
  await clearAll(190);
  out.melted = stats(look(await shot('melted'), kTops));
  assert.ok(Math.abs(out.melted.luma - kb.luma) <= 12, `tops return after melting: ${JSON.stringify([kb, out.melted])}`);

  // Rain: darker, with puddles and a wet shine.
  await weather('rain', 25);
  const cr = await cover();
  assert.ok(cr[1] >= 0.95 && cr[0] === 0, `wet cover after 25 s: ${cr}`);
  const rImg = await shot('rain');
  const rain = look(rImg, kTops);
  // A puddle point: grey-blue sky sheen over the block's own color (saturation drops by >= 0.25;
  // plain darkening keeps the hue and saturation).
  const sat = (c) => chroma(c) / Math.max(1, ...c);
  const pud = (c, b) => sat(b) - sat(c) >= 0.25;
  const kSides = sides.filter((p) => !gone.has(p.cell)), kBareS = kSides.map((p) => bareS[sides.indexOf(p)]);
  const rainS = look(rImg, kSides);
  out.rain = { ...stats(rain), dark: r1(frac(rain, (c, i) => luma(c) <= luma(kBare[i]) * 0.85)), puddles: r1(frac(rain, (c, i) => pud(c, kBare[i]))), change: r1(mean(rain.map((c, i) => dist(c, kBare[i])))),
    sides: kSides.length, sidePuddles: r1(frac(rainS, (c, i) => pud(c, kBareS[i]) || luma(c) >= luma(kBareS[i]) + 10)), sideChange: r1(median(rainS.map((c, i) => dist(c, kBareS[i])))) };
  assert.ok(out.rain.dark >= 0.6 * (1 - out.rain.puddles), `wet tops darken (>= 60% of the tops without a puddle lose >= 15% luma): ${JSON.stringify(out.rain)}`);
  assert.ok(out.rain.puddles >= 0.03 && out.rain.puddles < 0.3, `a few scattered puddles (3-30% of tops): ${JSON.stringify(out.rain)}`);
  assert.ok(out.rain.sidePuddles <= 0.03 && out.rain.sideChange <= 6, `no puddle sheen or wet look on side faces: ${JSON.stringify(out.rain)}`);
  assert.ok(out.rain.change >= 25, `rain reads at phone scale: ${JSON.stringify(out.rain)}`);
  await clearAll(70);
  out.dry = stats(look(await shot('dry'), kTops));
  assert.ok(Math.abs(out.dry.luma - kb.luma) <= 12, `tops dry: ${JSON.stringify([kb, out.dry])}`);

  // Petals: pink speckles on grass and leaves tops.
  const kGreens = greens.filter((p) => !gone.has(p.cell)), kBareG = kGreens.map((p) => bareG[greens.indexOf(p)]);
  await weather('petals', 100);
  const pet = look(await shot('petals'), kGreens);
  out.petals = { pink: r1(frac(pet, (c, i) => (c[0] - c[1]) - (kBareG[i][0] - kBareG[i][1]) >= 40)) };
  assert.ok(out.petals.pink >= 0.08, `petals speckle grass and leaves: ${JSON.stringify(out.petals)}`);
  await clearAll(190);

  // Fireflies: grass and leaves glow at night.
  await sky('night');
  const nightBare = look(await shot('night-bare'), kGreens);
  await weather('fireflies', 100);
  const ff = look(await shot('fireflies'), kGreens);
  out.fireflies = { bare: r1(mean(nightBare.map(luma))), glow: r1(mean(ff.map(luma))) };
  assert.ok(out.fireflies.glow >= out.fireflies.bare + 8, `fireflies: grass and leaves glow at night: ${JSON.stringify(out.fireflies)}`);
  await clearAll(190);
  await sky('day');

  // Dust: a sandy tint.
  await weather('dust', 100);
  const dust = look(await shot('dust'), kTops);
  const SAND = [215, 190, 140];
  out.dust = { toSand: r1(mean(kBare.map((c) => dist(c, SAND))) - mean(dust.map((c) => dist(c, SAND)))), change: r1(mean(dust.map((c, i) => dist(c, kBare[i])))) };
  assert.ok(out.dust.toSand >= 25 && out.dust.change >= 15, `dust tints the tops sandy: ${JSON.stringify(out.dust)}`);
  await clearAll(190);

  // Motes: violet sparkle on the tops.
  await weather('motes', 100);
  const mo = look(await shot('motes'), kTops);
  out.motes = { violet: r1(frac(mo, (c, i) => (c[2] - c[1]) - (kBare[i][2] - kBare[i][1]) >= 30)) };
  assert.ok(out.motes.violet >= 0.08, `motes sparkle violet on the tops: ${JSON.stringify(out.motes)}`);
  await clearAll(190);

  // Reduce motion: snow still builds.
  await page.evaluate(() => window.__kyoob.ui.h.setting('reduceMotion', true));
  await weather('snow', 130);
  const crm = await cover();
  assert.ok(crm[0] >= 0.95, `snow builds with reduce motion: ${crm}`);
  await shot('reduce-motion');
  await page.evaluate(() => window.__kyoob.ui.h.setting('reduceMotion', false));
  await clearAll(190);
  assert.equal(await objects(), objs0, 'no new object in the scene graph');

  // ---------- Oshun (an ocean, family 4): bubbles ----------
  // The water shimmers more (change between two times of the weather clock).
  assert.equal(await goTo('Oshun'), BIOMES.findIndex((b) => b.name === 'Oshun'));
  await page.evaluate(() => window.__kyoob.renderer.setWeather('clear'));
  await frames(4);
  let water = [];
  for (let k = 0; k < 4 && water.length < 12; k++) { // turn the planet until a face shows its sea
    if (k) { await page.evaluate(() => window.__kyoob.renderer.rotateBy(Math.PI / 2, 0, false)); await frames(4); }
    water = (await findPoints()).liquids.filter((p) => p.mat === 'water');
  }
  out.water = water.length;
  assert.ok(water.length >= 12, `water in view: ${water.length}`);
  await clearAll();
  const twoTimes = async (name) => {
    const A = look(await shot(`${name}-a`), water);
    await page.evaluate(() => { window.__kyoob.renderer.uniforms.uWxClock.value += 1.3; });
    const B = look(await shot(name), water);
    return r1(mean(A.map((c, i) => dist(c, B[i]))));
  };
  const calmWater = await twoTimes('water-bare');
  await weather('bubbles', 100);
  const bubbly = await twoTimes('bubbles');
  out.bubbles = { bare: calmWater, bubbles: bubbly };
  assert.ok(bubbly >= calmWater + 6, `bubbles: the water shimmers more: ${JSON.stringify(out.bubbles)}`);
  await clearAll(190);

  // ---------- Nethr Wastes (family 5): embers, ash ----------
  assert.equal(await goTo('Nethr Wastes'), BIOMES.findIndex((b) => b.name === 'Nethr Wastes'));
  await page.evaluate(() => window.__kyoob.renderer.setWeather('clear'));
  await frames(4);
  const N = await findPoints();
  const lava = N.liquids.filter((p) => p.mat === 'lava'), nTops = N.tops;
  out.nether = { tops: nTops.length, lava: lava.length };
  assert.ok(nTops.length >= 30 && lava.length >= 4, `nether points: ${JSON.stringify(out.nether)}`);
  await clearAll();
  const nImg = await shot('nether-bare');
  const nBare = look(nImg, nTops), lBare = look(nImg, lava);
  await weather('embers', 100);
  const eImg = await shot('embers');
  const eT = look(eImg, nTops), eL = look(eImg, lava);
  out.embers = { lavaBare: r1(mean(lBare.map(luma))), lava: r1(mean(eL.map(luma))), specks: r1(frac(eT, (c, i) => luma(c) <= luma(nBare[i]) * 0.6)) };
  assert.ok(out.embers.lava >= out.embers.lavaBare + 12, `embers: lava pulses brighter: ${JSON.stringify(out.embers)}`);
  assert.ok(out.embers.specks >= 0.08, `embers: black specks on the tops: ${JSON.stringify(out.embers)}`);
  await clearAll(190);
  await weather('ash', 100);
  const ca = await cover();
  assert.ok(ca[2] >= 0.95 && ca[3] === 3, `ash cover: ${ca}`);
  const ash = look(await shot('ash'), nTops);
  out.ash = { ...stats(ash), bareChroma: stats(nBare).chroma, change: r1(mean(ash.map((c, i) => dist(c, nBare[i])))) };
  assert.ok(out.ash.change >= 20 && out.ash.chroma < out.ash.bareChroma, `ash greys the tops: ${JSON.stringify(out.ash)}`);
  await clearAll(190);
  await page.evaluate(() => window.__kyoob.renderer.setWeather('restore'));

  assert.deepEqual(errors, [], 'console errors');
  await ctx.close();
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
