// C2 (Engineer B): found chests carry a gold chest badge that reads at the DEFAULT zoom.
// Reveals a chest, turns it to the camera without zooming, finds the badge by its gold pixels
// above the chest's projected position, checks its size (>= 28 px), taps the BADGE with a real
// tap, and expects the chest to open.
// Usage: node test/browser/b7-chest-badge.js   (screenshot to /tmp/engB/b7-chest-badge.png)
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
    const R = K.renderer;
    R.resetView(); // default zoom
    R.rot.setFromUnitVectors(K.life.upFor(c.cell), R.camera.position.clone().normalize());
    R.planet.quaternion.copy(R.rot); R.planet.updateMatrixWorld(); R.shadowDirty = true;
    for (const cl of R.ambient.clouds) cl.gone = 999;
    document.body.classList.add('reduce-motion'); // still badge: a stable pixel search
  });
  await page.waitForTimeout(2000);
  const spot = await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer;
    const p = K.life.pickables.find((q) => q.kind === 'chest' && q.idx === 0 && !q.badge);
    if (!p) return null;
    const sp = R.toScreen(R.toWorld(p.pos));
    const b = K.life.badgePts;
    return { x: sp.x, y: sp.y, behind: sp.behind, badges: b && b.visible ? b.geometry.drawRange.count : 0, beacons: 'beacons' in R.ambient };
  });
  out.spot = spot;
  assert.ok(spot && !spot.behind, 'chest on the near side');
  assert.equal(spot.badges, 1, 'one badge drawn');
  assert.equal(spot.beacons, false, 'old fire-like light column removed');
  const png = await page.screenshot({ path: `${OUT}/b7-chest-badge.png` });
  // Find the badge's gold pixels in a box above the chest.
  const box = { x0: Math.round(spot.x - 60), x1: Math.round(spot.x + 60), y0: Math.round(spot.y - 130), y1: Math.round(spot.y - 12), cx: spot.x };
  out.badge = await page.evaluate(async ({ b64, box }) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
    const sx = img.width / innerWidth; // screenshot pixels per CSS pixel
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    let n = 0, mx = 0, my = 0, y0 = 1e9, y1 = -1, white = 0, wy0 = 1e9, wy1 = -1;
    for (let y = Math.max(0, box.y0); y < Math.min(innerHeight, box.y1); y++) for (let x = Math.max(0, box.x0); x < Math.min(innerWidth, box.x1); x++) {
      const i = (Math.round(y * sx) * cv.width + Math.round(x * sx)) * 4, r = d[i], gg = d[i + 1], bb = d[i + 2];
      if (r > 190 && gg > 110 && gg < 215 && r - bb > 100) { n++; mx += x; my += y; y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      if (r > 225 && gg > 225 && bb > 225 && Math.abs(r - bb) < 12) { white++; if (Math.abs(x - box.cx) < 22) { wy0 = Math.min(wy0, y); wy1 = Math.max(wy1, y); } }
    }
    return n ? { n, x: mx / n, y: my / n, goldH: y1 - y0 + 1, white, discH: wy1 - wy0 + 1 } : { n, white };
  }, { b64: png.toString('base64'), box });
  assert.ok(out.badge.n >= 60, `gold badge pixels above the chest: ${out.badge.n}`);
  assert.ok(out.badge.white >= 100, `white badge disc pixels: ${out.badge.white}`);
  assert.ok(out.badge.y < spot.y - 15, 'badge sits above the chest');
  // The badge is BADGE_PX (40) tall; its white disc alone must be >= 28 px on screen.
  assert.ok(out.badge.discH >= 28, `badge disc height ${out.badge.discH} px (>= 28 px)`);
  // Review fix: a chest on the far side of the planet shows no badge and cannot be tapped
  // through the planet. Turn the chest's face away from the camera, check, then turn it back.
  out.far = await page.evaluate(async () => {
    const K = window.__kyoob, R = K.renderer, keep = R.rot.clone();
    R.rot.premultiply(new (keep.constructor)().setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, Math.PI));
    R.planet.quaternion.copy(R.rot); R.planet.updateMatrixWorld();
    await new Promise((ok) => setTimeout(ok, 1200));
    const r = { badgeVisible: K.life.badgePts.visible, badgeTargets: K.life.pickables.filter((q) => q.badge).length };
    R.rot.copy(keep); R.planet.quaternion.copy(keep); R.planet.updateMatrixWorld();
    await new Promise((ok) => setTimeout(ok, 1200));
    return r;
  });
  assert.equal(out.far.badgeVisible, false, 'no badge for a chest behind the planet');
  assert.equal(out.far.badgeTargets, 0, 'no badge tap target behind the planet');
  // A real tap on the badge (not on the chest).
  await page.touchscreen.tap(out.badge.x, out.badge.y);
  await page.waitForTimeout(800);
  out.after = await page.evaluate(() => ({ opened: window.__kyoob.state._w.chests[0].opened, chests: window.__kyoob.state.persist.stats.chests, badge: window.__kyoob.life.badgePts.visible }));
  assert.equal(out.after.opened, true, 'tapping the badge opened the chest');
  assert.equal(out.after.chests, 1);
  assert.equal(out.after.badge, false, 'badge gone after opening');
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
