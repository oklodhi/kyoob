// Tapping the "A chest!" toast turns the camera to the found chest, near the screen center, close
// enough to see it. Setup reveals a chest with devBreak (and a shaft to the sky); after that only
// real input: tap the toast, find the chest by its pixels near the center, tap it there, and
// expect the reward card.
// Usage: node test/browser/b6-chest-focus.js   (screenshots to /tmp/engB/)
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
    // An open pit over it, three blocks wide, like the crew digs (a one-wide shaft hides it
    // from any angle but straight above).
    const [u, v] = [0, 1, 2].filter((a) => a !== ax);
    for (let du = -1; du <= 1; du++) for (let dv = -1; dv <= 1; dv++) {
      const r = p.slice(); r[u] += du; r[v] += dv;
      if (Math.min(...r) < 0 || Math.max(...r) >= G) continue;
      for (let k = 0; k < G; k++) { r[ax] += st; if (r[ax] < 0 || r[ax] >= G) break; const i = r[0] + G * (r[1] + G * r[2]); if (w.type[i] !== 0) K.S.devBreak(s, i); }
    }
    K.S.devBreak(s, c.cell);
    K.drain();
    for (const cl of K.renderer.ambient.clouds) cl.gone = 999; // a cloud may drift over it; not what we test
  });
  // Real input from here on.
  const toast = page.locator('.toast.tap', { hasText: 'A chest!' });
  await toast.waitFor({ state: 'visible', timeout: 8000 });
  const tb = await toast.boundingBox(); // tap where it is on screen (it is still easing in)
  await page.touchscreen.tap(tb.x + 24, tb.y + tb.height / 2); // on the chest marker
  await page.waitForTimeout(1800); // 0.8 s ease plus slow software frames
  const vw = 402, vh = 874, R = 150;
  const clip = { x: vw / 2 - R, y: vh / 2 - R, width: 2 * R, height: 2 * R };
  const png = await page.screenshot({ clip, scale: 'css' });
  fs.writeFileSync(`${OUT}/b6-focus-center.png`, png);
  const found = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    let n = 0, sx = 0, sy = 0, y0 = 1e9, y1 = -1; // gold beacon and chest wood, not sand
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] > 150 && d[i + 1] > 90 && d[i] - d[i + 2] > 110 && d[i + 1] - d[i + 2] > 60) {
        const x = (i / 4) % cv.width, y = ((i / 4) / cv.width) | 0;
        n++; sx += x; sy += y; y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
    return { n, x: n ? sx / n : 0, y1, tall: y1 - y0 + 1, w: cv.width };
  }, png.toString('base64'));
  const k = found.w / (2 * R); // screenshot pixels per CSS pixel
  // The light column rises from the chest: tap near the bottom of the gold, not its middle.
  out.found = { n: found.n, x: clip.x + found.x / k, y: clip.y + (found.y1 - Math.min(found.tall / 2, 20 * k)) / k, tallPx: found.tall / k };
  assert.ok(found.n >= 30, `warm chest/beacon pixels near the center: ${found.n}`);
  const off = Math.hypot(out.found.x - vw / 2, out.found.y - vh / 2);
  out.offCenter = off;
  assert.ok(off < 90, `chest ${off.toFixed(0)} px from the center`);
  // Watch the reward card from the moment of the tap (it closes by itself after a few seconds,
  // and software frames here are slow).
  await page.evaluate(() => {
    const box = document.getElementById('reward');
    window.__card = null;
    new MutationObserver(() => { if (!box.hidden && !window.__card) window.__card = box.textContent.trim().replace(/\s+/g, ' '); }).observe(box, { attributes: true, childList: true });
  });
  await page.touchscreen.tap(out.found.x, out.found.y);
  await page.waitForFunction(() => window.__card, null, { timeout: 5000 });
  out.card = await page.evaluate(() => window.__card);
  await page.screenshot({ path: `${OUT}/b6-focus-reward.png` });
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
