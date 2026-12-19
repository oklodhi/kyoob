// C3 (Engineer B): a found, closed chest that no badge shows on screen gets a gold arrow at the
// screen edge pointing toward it. Reveals a chest, turns it to the far side of the planet, checks
// the arrow shows and points roughly toward the chest, taps it with a real tap, and expects the
// camera to fly there (the chest badge near the screen center) and the arrow to hide.
// Usage: node test/browser/b7-chest-arrow.js   (screenshot to /tmp/engB/b7-chest-arrow.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};
const arrow = (page) => page.evaluate(() => {
  const el = document.getElementById('chestArrow');
  if (!el || el.hidden || getComputedStyle(el).display === 'none') return { shown: false };
  const r = el.getBoundingClientRect();
  return { shown: true, x: r.left + r.width / 2, y: r.top + r.height / 2, ang: +el.dataset.ang, n: document.querySelectorAll('#chestArrow').length };
});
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
    const R = K.renderer;
    R.resetView();
    // Chest face toward the camera, then turned 120° about the screen's vertical axis: it sits on
    // a far face, to the right or left of the view.
    R.rot.setFromUnitVectors(K.life.upFor(c.cell), R.camera.position.clone().normalize());
    const yAxis = R.camera.position.clone().set(0, 1, 0).applyQuaternion(R.camera.quaternion).normalize();
    R.rot.premultiply(new (R.rot.constructor)().setFromAxisAngle(yAxis, 2.1));
    R.planet.quaternion.copy(R.rot); R.planet.updateMatrixWorld(); R.shadowDirty = true;
    for (const cl of R.ambient.clouds) cl.gone = 999;
    document.body.classList.add('reduce-motion');
  });
  await page.waitForTimeout(1500);
  await page.waitForFunction(() => { const el = document.getElementById('chestArrow'); return el && !el.hidden; }, null, { timeout: 4000 }).catch(() => {});
  out.far = await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer, w = K.state._w;
    const wp = R.toWorld(R.cellPos(w.chests[0].cell));
    // Where the chest is, seen from the camera: its offset from the planet center on screen axes.
    const right = R.camera.position.clone().set(1, 0, 0).applyQuaternion(R.camera.quaternion);
    const up = R.camera.position.clone().set(0, 1, 0).applyQuaternion(R.camera.quaternion);
    return { badge: K.life.badgePts.visible, dx: wp.dot(right), dy: -wp.dot(up), vw: innerWidth, vh: innerHeight };
  });
  assert.equal(out.far.badge, false, 'chest badge hidden: the chest is on a far face');
  out.arrow = await arrow(page);
  assert.ok(out.arrow.shown, 'edge arrow shown for the hidden chest');
  assert.equal(out.arrow.n, 1, 'one arrow element');
  const want = Math.atan2(out.far.dy, out.far.dx);
  let diff = Math.abs(out.arrow.ang - want); if (diff > Math.PI) diff = 2 * Math.PI - diff;
  out.angDiffDeg = Math.round(diff * 180 / Math.PI);
  assert.ok(diff < Math.PI / 4, `arrow points toward the chest (off by ${out.angDiffDeg}°)`);
  // It sits at the screen edge, on the chest's side.
  const ex = out.arrow.x - out.far.vw / 2;
  assert.ok(Math.sign(ex) === Math.sign(out.far.dx) && Math.abs(ex) > out.far.vw * 0.35, `arrow at the edge on the chest's side (x ${Math.round(out.arrow.x)})`);
  await page.screenshot({ path: `${OUT}/b7-chest-arrow.png` });
  // Hidden while a sheet is open.
  await page.evaluate(() => document.getElementById('dCrew').click());
  await page.waitForTimeout(600);
  out.sheet = (await arrow(page)).shown;
  assert.equal(out.sheet, false, 'arrow hidden under a sheet');
  await page.evaluate(() => document.getElementById('sheetClose').click());
  await page.waitForTimeout(600);
  await page.waitForFunction(() => { const el = document.getElementById('chestArrow'); return el && !el.hidden; }, null, { timeout: 4000 }).catch(() => {});
  const a2 = await arrow(page);
  out.a2 = a2;
  assert.ok(a2.shown, 'arrow back after the sheet closes');
  // A real tap on the arrow.
  await page.touchscreen.tap(a2.x, a2.y);
  await page.waitForTimeout(1200);
  await page.waitForFunction(() => window.__kyoob.life.badgePts.visible, null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(600);
  out.after = await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer;
    const b = K.life.pickables.find((q) => q.kind === 'chest' && q.badge && q.idx === 0);
    const sp = b ? R.toScreen(R.toWorld(b.pos)) : null;
    return { badge: K.life.badgePts.visible, sp, vw: innerWidth, vh: innerHeight };
  });
  assert.ok(out.after.badge && out.after.sp, 'chest badge visible after the tap');
  assert.ok(Math.abs(out.after.sp.x - out.after.vw / 2) < out.after.vw * 0.25 && Math.abs(out.after.sp.y - out.after.vh / 2) < out.after.vh * 0.25, `badge near the center (${Math.round(out.after.sp.x)}, ${Math.round(out.after.sp.y)})`);
  out.arrowAfter = (await arrow(page)).shown;
  assert.equal(out.arrowAfter, false, 'arrow hidden once the badge is on screen');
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
