// N1: a located notice ("A hidden cave opens") stays until tapped. Tapping it turns the planet so
// the cave mouth sits near the screen center and puts a marker there. Its x closes it.
// Setup opens two real caves with devBreak (a shaft from the surface down into each); after that
// only real input: wait, tap the first notice, check the camera and the marker, close the second.
// Usage: node test/browser/b7-notice-place.js   (screenshots to /tmp/engB/)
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
  out.caves = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state, w = s._w, G = w.G, h = G / 2;
    const at = (i) => [i % G, ((i / G) | 0) % G, (i / (G * G)) | 0];
    const idx = (p) => p[0] + G * (p[1] + G * p[2]);
    // For each closed cave: its cell nearest the surface, and the straight shaft above it.
    // A clean shaft is all diggable (no other air or cave on the way, and no water, lava or core:
    // devBreak cannot break those, so the shaft would never reach the cave and no notice comes).
    const best = new Map();
    for (let i = 0; i < w.N; i++) {
      const id = w.caveId[i];
      if (id < 0 || !w.caves[id] || s.level.cavesOpened[id] || w.reach[i]) continue;
      const p = at(i), q = p.map((x) => x - h + 0.5);
      const ax = [0, 1, 2].reduce((a, b) => (Math.abs(q[b]) > Math.abs(q[a]) ? b : a), 0), st = Math.sign(q[ax]);
      const shaft = [];
      let ok = true;
      for (const r = p.slice(); ;) {
        r[ax] += st;
        if (r[ax] < 0 || r[ax] >= G) break;
        const j = idx(r);
        if (w.type[j] === 0 && w.reach[j]) break; // open sky
        const m = K.MATERIALS[w.type[j]];
        if (w.type[j] === 0 || w.caveId[j] >= 0 || m.liquid || m.core) { ok = false; break; }
        shaft.push(j);
      }
      if (!ok || !shaft.length) continue;
      if (!best.has(id) || shaft.length < best.get(id).length) best.set(id, shaft);
    }
    const ids = [...best.keys()].sort((a, b) => best.get(a).length - best.get(b).length).slice(0, 2);
    const evs = [];
    for (const id of ids) {
      for (const j of best.get(id).reverse()) K.S.devBreak(s, j); // outside in: the mouth touches the cave
      evs.push(...s.events.filter((e) => e.kind === 'cave'));
      K.drain();
    }
    for (const cl of K.renderer.ambient.clouds) cl.gone = 999; // a cloud may drift over it; not what we test
    return evs.map((e) => ({ id: e.id, mouth: e.mouth }));
  });
  assert.equal(out.caves.length, 2, `two caves opened: ${JSON.stringify(out.caves)}`);
  const [A, B] = out.caves;
  // Q4: both caves share one grouped card ("2 hidden caves open"); data-keys lists its caves in
  // the order found, and a tap goes to the first one.
  const notice = (c) => page.locator(`.toast.sticky[data-keys~="cave${c.id}"]`);
  await notice(A).waitFor({ state: 'visible', timeout: 8000 });
  await notice(B).waitFor({ state: 'visible', timeout: 8000 });
  await page.waitForTimeout(8000);
  assert.equal(await notice(A).count(), 1, 'first cave notice still there after 8 s');
  assert.equal(await notice(B).count(), 1, 'second cave notice still there after 8 s');
  assert.equal(await page.locator('.toast.sticky').count(), 1, 'one grouped card for both caves');
  assert.equal(await notice(A).getAttribute('data-keys'), `cave${A.id} cave${B.id}`, 'caves in the order found');
  await page.screenshot({ path: `${OUT}/b7-notices.png` });

  // A tap at a measured spot, once nothing can move it: plain toasts (achievements) leave on a
  // timer and shift the notices below them, so wait until only located notices are on screen,
  // then until the element holds still and is the one hit there.
  const tapAt = async (loc, dx = null) => {
    await page.waitForFunction(() => [...document.querySelectorAll('#toasts .toast')].every((t) => t.dataset.sticky && !t.classList.contains('out')), null, { timeout: 10000 }).catch(() => {});
    let prev = null;
    for (let k = 0; k < 80; k++) {
      const b = await loc.boundingBox();
      const x = b && (dx === null ? b.x + b.width / 2 : b.x + dx), y = b && b.y + b.height / 2;
      const hit = b && await loc.evaluate((e, [x, y]) => e.contains(document.elementFromPoint(x, y)), [x, y]);
      if (hit && prev && Math.abs(prev.x - b.x) < 0.5 && Math.abs(prev.y - b.y) < 0.5) return page.touchscreen.tap(x, y);
      prev = b;
      await page.waitForTimeout(120);
    }
    throw new Error('element never held still for a tap');
  };
  // Tap the first notice (on its text, not its x). Then wait for the tap to land (the click comes
  // a little after the touch) and for the 0.8 s focus to end: software frames are slow.
  await tapAt(notice(A), 24);
  await page.waitForFunction((id) => !document.querySelector(`.toast.sticky[data-keys~="cave${id}"]:not(.out)`), A.id, { timeout: 8000 });
  await page.waitForFunction(() => !window.__kyoob.renderer._focus, null, { timeout: 8000 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/b7-focus.png` });
  const r = await page.evaluate((mouth) => {
    const K = window.__kyoob, R = K.renderer, L = K.life;
    const m = R.toScreen(R.toWorld(R.cellPos(mouth)));
    const sp = L.markSprite;
    const mk = sp && sp.visible ? R.toScreen(R.toWorld(sp.position)) : null;
    return { vw: innerWidth, vh: innerHeight, m, mk, marker: L.marker && L.marker.cell, inScene: !!(sp && sp.parent) };
  }, A.mouth);
  out.focus = r;
  assert.ok(!r.m.behind && Math.abs(r.m.x - r.vw / 2) < 0.15 * r.vw && Math.abs(r.m.y - r.vh / 2) < 0.15 * r.vh,
    `cave mouth at ${r.m.x.toFixed(0)},${r.m.y.toFixed(0)}: not in the central 30%`);
  assert.equal(r.marker, A.mouth, 'marker on the cave mouth');
  assert.ok(r.inScene && r.mk && !r.mk.behind && r.mk.x > 0 && r.mk.x < r.vw && r.mk.y > 0 && r.mk.y < r.vh, `marker visible on screen: ${JSON.stringify(r.mk)}`);
  await notice(A).waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
  assert.equal(await notice(A).count(), 0, 'the tapped cave left the card');
  assert.equal(await notice(B).count(), 1, 'the card stays for the second cave');

  // Close the second notice with its x.
  // A closed notice slides out and is removed by a 320 ms timer, which a busy main thread (slow
  // software frames) can delay well past a fixed wait: wait for it to go.
  await tapAt(notice(B).locator('.toastX'));
  await notice(B).waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  assert.equal(await notice(B).count(), 0, 'closed notice is gone');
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
