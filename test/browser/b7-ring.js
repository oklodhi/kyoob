// B2 (Engineer B): colored buff ring. Deploys Cowz (hit power) near a face center through the
// game API, turns it to the camera, and checks the ring mesh: one object, visible, radius =
// BUFFS.radius world units, hit-power orange, and the ring shows on screen (pixels along the
// ring shift toward orange when it is on vs off). Also: pulse still with reduce motion, faint
// in ambient mode, the card's buff text uses the same color class.
// Usage: node test/browser/b7-ring.js   (screenshot to /tmp/engB/b7-ring.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};
try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  out.deploy = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state, w = s._w, G = w.G, h = G / 2, S = K.S, p = s.persist;
    // Cowz = the companion whose buff is hit power +14 (data.js); find it by testing buffs.
    let sp = -1;
    for (let i = 0; i < 60 && sp < 0; i++) {
      const save = JSON.stringify(s.level.deployed);
      s.level.deployed = { [i]: { variant: 0, cell: 0 } };
      const src = S.buffSources(s);
      if (src.length === 1 && src[0].type === 'hitPower' && Math.abs(src[0].frac - 0.14) < 1e-9) sp = i;
      s.level.deployed = JSON.parse(save);
    }
    if (sp < 0) return { err: 'no hit-power companion' };
    // A surface spot near a face center, so the whole ring is on one face.
    let cell = -1;
    for (let k = 0; k < 4000 && cell < 0; k++) {
      const c = K.life.surfaceSpot(); if (c < 0) continue;
      const q = [c % G, ((c / G) | 0) % G, (c / (G * G)) | 0].map((x) => x - h + 0.5);
      const ax = [0, 1, 2].reduce((a, b) => (Math.abs(q[b]) > Math.abs(q[a]) ? b : a), 0);
      if ([0, 1, 2].every((i) => i === ax || Math.abs(q[i]) < 4)) cell = c;
    }
    if (cell < 0) return { err: 'no central spot' };
    p.unlocked[sp] = true; p.discovered[sp] = p.discovered[sp] || 1; p.gems = 1e6;
    s.level.deployed = {};
    const r = S.deployCompanion(s, sp, cell);
    K.drain();
    const R = K.renderer;
    R.resetView();
    R.rot.setFromUnitVectors(K.life.upFor(cell), R.camera.position.clone().normalize());
    R.planet.quaternion.copy(R.rot); R.planet.updateMatrixWorld(); R.shadowDirty = true;
    for (const cl of R.ambient.clouds) cl.gone = 999;
    document.body.classList.add('reduce-motion');
    return { sp, cell, ok: r.ok };
  });
  assert.ok(out.deploy.ok, `deploy: ${JSON.stringify(out.deploy)}`);
  await page.waitForTimeout(2500);
  out.ring = await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer, m = R.planet.getObjectByName('buffRings');
    if (!m) return null;
    const g = m.geometry, P = g.getAttribute('position'), ring = K.life.rings[0];
    // Mid-line radius from the geometry: mean distance of vertices from the ring center.
    let sum = 0;
    const v = new (ring.center.constructor)();
    for (let i = 0; i < P.count; i++) sum += v.fromBufferAttribute(P, i).distanceTo(ring.center);
    // Ring points on screen (CSS px) for the pixel check.
    const pts = [];
    const a = new (ring.center.constructor)(ring.up.y, ring.up.z, ring.up.x), b = new (ring.center.constructor)().crossVectors(ring.up, a);
    for (let k = 0; k < 24; k++) {
      const t = (k / 24) * Math.PI * 2;
      const p = ring.center.clone().addScaledVector(a, Math.cos(t) * ring.radius).addScaledVector(b, Math.sin(t) * ring.radius);
      const sp = R.toScreen(R.toWorld(p));
      if (!sp.behind && sp.x > 2 && sp.y > 2 && sp.x < innerWidth - 2 && sp.y < innerHeight - 2) pts.push([sp.x, sp.y]);
    }
    const c = R.toScreen(R.toWorld(ring.center));
    return { visible: m.visible && m.parent === R.planet, rings: K.life.rings.length, type: ring.type, radius: ring.radius, color: ring.color,
      meanR: sum / P.count, depthTest: m.material.depthTest, alpha: m.material.uniforms.uAlpha.value, pts, center: [c.x, c.y], buffRadius: 8 };
  });
  assert.ok(out.ring, 'ring mesh exists');
  assert.equal(out.ring.visible, true, 'ring visible');
  assert.equal(out.ring.rings, 1, 'one ring for one companion');
  assert.equal(out.ring.type, 'hitPower');
  assert.equal(out.ring.color, '#ff9330', 'hit power ring is orange');
  assert.ok(Math.abs(out.ring.radius - 8) < 1e-6, 'ring radius = BUFFS.radius (8 world units)');
  assert.ok(Math.abs(out.ring.meanR - 8) < 0.02, `geometry radius ${out.ring.meanR}`);
  assert.equal(out.ring.depthTest, false, 'reads on uneven ground');
  assert.ok(out.ring.pts.length >= 16, `ring points on screen: ${out.ring.pts.length}`);
  // Reduce motion: no pulse (alpha steady).
  const a1 = await page.evaluate(() => window.__kyoob.life.ringMesh.material.uniforms.uAlpha.value);
  await page.waitForTimeout(400);
  const a2 = await page.evaluate(() => window.__kyoob.life.ringMesh.material.uniforms.uAlpha.value);
  assert.equal(a1, a2, 'no pulse with reduce motion');
  // Pixels: ring on vs off at the ring points.
  const shot = async () => (await page.screenshot()).toString('base64');
  const on = await page.screenshot({ path: `${OUT}/b7-ring.png` });
  await page.evaluate(() => { window.__kyoob.life.ringMesh.visible = false; });
  await page.waitForTimeout(300);
  const off = await shot();
  await page.evaluate(() => { window.__kyoob.life.ringMesh.visible = true; });
  out.pix = await page.evaluate(async ({ on, off, pts }) => {
    const read = async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
      const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
      return { d: g.getImageData(0, 0, cv.width, cv.height).data, w: cv.width, s: img.width / innerWidth };
    };
    const A = await read(on), B = await read(off);
    let hit = 0;
    for (const [x, y] of pts) {
      // best pixel within 3 px of the point (the ring is thin)
      let best = -1e9;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const i = (Math.round((y + dy) * A.s) * A.w + Math.round((x + dx) * A.s)) * 4;
        const dr = A.d[i] - B.d[i], db = A.d[i + 2] - B.d[i + 2];
        best = Math.max(best, dr - db);
      }
      if (best > 25) hit++;
    }
    return { hit, of: pts.length };
  }, { on: on.toString('base64'), off, pts: out.ring.pts });
  assert.ok(out.pix.hit >= out.pix.of * 0.6, `ring shows orange on screen at ${out.pix.hit}/${out.pix.of} points`);
  // Ambient mode: kept, very faint.
  out.ambient = await page.evaluate(async () => {
    const K = window.__kyoob, m = K.life.ringMesh, a0 = m.material.uniforms.uAlpha.value;
    document.body.classList.add('ambient');
    await new Promise((ok) => setTimeout(ok, 300));
    const a = m.material.uniforms.uAlpha.value;
    document.body.classList.remove('ambient');
    return { a0, a, visible: m.visible };
  });
  assert.ok(out.ambient.visible && out.ambient.a > 0 && out.ambient.a < out.ambient.a0 * 0.5, 'faint in ambient mode');
  // Card text color matches (same class for the buff type).
  out.card = await page.evaluate(() => {
    const ui = window.__kyoob.ui;
    const el = document.createElement('div'); el.className = 'card'; document.body.appendChild(el);
    el.innerHTML = '<span class="buff bt-hitPower">x</span>';
    document.body.classList.add('night');
    const c = getComputedStyle(el.firstChild).color;
    document.body.classList.remove('night'); el.remove();
    return { c, ui: !!ui };
  });
  assert.equal(out.card.c, 'rgb(255, 147, 48)', 'night card buff text = ring color');
  // The ring surrounds the companion the player sees (center within 1.5 blocks of the drawn
  // model), for a normal companion and, after the pair moves into a home, for both.
  const near = () => page.evaluate((sp) => {
    const K = window.__kyoob, L = K.life;
    const comp = L.rings.find((r) => r.radius === 8), pair = L.rings.find((r) => r.radius === 10);
    return { comp: comp && L.compAt && L.compAt[sp] ? comp.center.distanceTo(L.compAt[sp]) : null,
      pair: pair && L.pairAt ? pair.center.distanceTo(L.pairAt) : null, rings: L.rings.length };
  }, out.deploy.sp);
  out.near = await near();
  assert.ok(out.near.comp !== null && out.near.comp <= 1.5, `ring center to companion: ${out.near.comp}`);
  out.pairDeploy = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state;
    s.persist.special.pair = true; s.persist.gems = 1e6;
    const r = K.S.deployPair(s, K.life.surfaceSpot()); K.drain(); return r;
  });
  assert.ok(out.pairDeploy.ok && out.pairDeploy.home, `pair deployed into a home: ${JSON.stringify(out.pairDeploy)}`);
  await page.waitForTimeout(1200);
  out.nearPair = await near();
  assert.equal(out.nearPair.rings, 2);
  assert.ok(out.nearPair.comp !== null && out.nearPair.comp <= 1.5, `with pair home, ring center to companion: ${out.nearPair.comp}`);
  assert.ok(out.nearPair.pair !== null && out.nearPair.pair <= 1.5, `pair ring center to pair: ${out.nearPair.pair}`);
  // Moving the companion rebuilds the ring at the new spot (checked within 0.25 s).
  out.move = await page.evaluate(async () => {
    const K = window.__kyoob, s = K.state, d = Object.values(s.level.deployed)[0], c0 = K.life.rings[0].cell;
    const G = s._w.G, up = K.life.upFor(d.cell);
    const side = [1, G, G * G][[up.x, up.y, up.z].findIndex((x) => x === 0)];
    if (s._w.type[d.cell + side] === 0) d.cell += side; else d.cell -= side;
    await new Promise((ok) => setTimeout(ok, 600));
    return { c0, c1: K.life.rings[0].cell, want: d.cell };
  });
  assert.equal(out.move.c1, out.move.want, 'ring follows a moved companion');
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
