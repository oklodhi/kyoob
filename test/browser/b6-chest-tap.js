// Round 6 fix (Engineer B): a found chest is visible and opens with a real tap at default zoom.
// Reveals a chest by breaking its block (and a shaft to the sky), turns the planet so the chest
// faces the camera WITHOUT zooming, finds it on screen by projection, checks its size and its
// light column by pixels, then taps it with the touch screen and expects the reward event.
// Usage: node test/browser/b6-chest-tap.js   (screenshots to /tmp/engB/)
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
  await page.evaluate(() => {
    const K = window.__kyoob, s = K.state, w = s._w, G = w.G, h = G / 2;
    const c = w.chests[0];
    c.scenario = 'potion';
    const p = [c.cell % G, ((c.cell / G) | 0) % G, (c.cell / (G * G)) | 0];
    const q = p.map((x) => x - h + 0.5);
    const ax = [0, 1, 2].reduce((a, b) => (Math.abs(q[b]) > Math.abs(q[a]) ? b : a), 0), st = Math.sign(q[ax]);
    const r = p.slice();
    for (let k = 0; k < G; k++) { r[ax] += st; if (r[ax] < 0 || r[ax] >= G) break; const i = r[0] + G * (r[1] + G * r[2]); if (w.type[i] === 0) break; K.S.devBreak(s, i); }
    K.S.devBreak(s, c.cell);
    K.drain();
    // Turn the planet so the chest's face looks at the camera (no zoom: the default view).
    const R = K.renderer;
    R.resetView();
    R.rot.setFromUnitVectors(K.life.upFor(c.cell), R.camera.position.clone().normalize());
    R.planet.quaternion.copy(R.rot); R.planet.updateMatrixWorld(); R.shadowDirty = true;
    for (const cl of R.ambient.clouds) cl.gone = 999; // a cloud may drift over it; not what we test
    window.__evs = [];
    K.state.events.push = function (...a) { window.__evs.push(...a.map((e) => e.kind)); return Array.prototype.push.apply(this, a); };
    const sp = K.state.events.splice; // the chest event is inserted with splice (before its items)
    K.state.events.splice = function (i, n, ...a) { window.__evs.push(...a.map((e) => e.kind)); return sp.call(this, i, n, ...a); };
  });
  await page.waitForTimeout(2500);
  const spot = await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer;
    const p = K.life.pickables.find((q) => q.kind === 'chest' && q.idx === 0);
    if (!p) return null;
    const up = K.life.upFor(K.state._w.chests[0].cell);
    const side = up.clone().set(up.y, up.z, up.x);
    const a = R.toScreen(R.toWorld(p.pos.clone().addScaledVector(side, 0.5)));
    const b = R.toScreen(R.toWorld(p.pos.clone().addScaledVector(side, -0.5)));
    const sp = R.toScreen(R.toWorld(p.pos));
    return { x: sp.x, y: sp.y, behind: sp.behind, widthPx: Math.hypot(a.x - b.x, a.y - b.y) };
  });
  out.spot = spot;
  assert.ok(spot && !spot.behind, 'chest pickable on the near side');
  await page.screenshot({ path: `${OUT}/b6-tap-default-zoom.png` });
  // Pixels: the chest and its light column read as warm gold/brown against the ground.
  const clip = { x: Math.max(0, spot.x - 40), y: Math.max(0, spot.y - 90), width: 80, height: 120 };
  const png = await page.screenshot({ clip });
  fs.writeFileSync(`${OUT}/b6-tap-chest-crop.png`, png);
  out.warmPx = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, cv.width, cv.height).data; let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 170 && d[i + 1] > 120 && d[i + 2] < 140 && d[i] > d[i + 2] + 60) n++;
    return n;
  }, png.toString('base64'));
  // A real tap a little off center (a finger is not exact): 10 px to the side.
  await page.touchscreen.tap(spot.x + 10, spot.y + 6);
  await page.waitForTimeout(800);
  out.after = await page.evaluate(() => ({ chests: window.__kyoob.state.persist.stats.chests, opened: window.__kyoob.state._w.chests[0].opened, evs: window.__evs.filter((k) => k === 'chest' || k === 'potion'), potions: window.__kyoob.state.level.potions.map((p) => p.kind) }));
  await page.screenshot({ path: `${OUT}/b6-tap-reward.png` });
  out.errors = errors;
  assert.ok(spot.widthPx >= 6, `chest is ${spot.widthPx.toFixed(1)} px wide at default zoom`);
  assert.ok(out.warmPx >= 20, `warm chest/beacon pixels: ${out.warmPx}`);
  assert.equal(out.after.opened, true, 'the tap opened the chest');
  assert.equal(out.after.chests, 1, 'chest counted as opened');
  assert.ok(out.after.evs.includes('chest'), 'chest reward event');
  assert.ok(out.after.evs.includes('potion') && out.after.potions.length === 1, 'reward given (potion event)');
  assert.deepEqual(errors, []);
  await ctx.close();
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
