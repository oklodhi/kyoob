// Round 6 visual check (Engineer B): found chest model + tap to open, face vibe, smoke.
// Usage: node test/browser/b6-chest-vibe.js   (screenshots to /tmp/engB/)
import fs from 'node:fs';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
const out = {};
try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  // Break every surface chest's block; keep the ones that face the camera.
  out.found = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state, w = s._w;
    let n = 0;
    const G = w.G, h = G / 2;
    w.chests.forEach((c) => {
      c.scenario = 'potion';
      // Open a shaft from the chest to the sky along the face normal, then break the chest block.
      const p = [c.cell % G, ((c.cell / G) | 0) % G, (c.cell / (G * G)) | 0];
      const q = p.map((x) => x - h + 0.5);
      const ax = [0, 1, 2].reduce((a, b) => (Math.abs(q[b]) > Math.abs(q[a]) ? b : a), 0), st = Math.sign(q[ax]);
      const r = p.slice();
      for (let k = 0; k < G; k++) { r[ax] += st; if (r[ax] < 0 || r[ax] >= G) break; const i = r[0] + G * (r[1] + G * r[2]); if (w.type[i] === 0) break; K.S.devBreak(s, i); }
      K.S.devBreak(s, c.cell); n++;
    });
    K.drain();
    return { surface: n, found: w.chests.filter((c) => c.found).length, total: w.chests.length };
  });
  await page.waitForTimeout(800);
  // Turn the planet so chest 0 faces the camera, zoom in, then find its screen spot.
  await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer, c = K.state._w.chests[0];
    const up = K.life.upFor(c.cell);
    const cam = R.camera.position.clone().normalize();
    R.rot.setFromUnitVectors(up, cam); R.planet.quaternion.copy(R.rot); R.planet.updateMatrixWorld();
    R.zoomBy(2.2);
    const cp = R.toWorld(R.cellPos(c.cell));
    R.pan.set(cp.x, cp.y); R._placeCamera();
  });
  await page.waitForTimeout(1500);
  const spot = await page.evaluate(() => {
    const K = window.__kyoob;
    const picks = K.life.pickables.filter((p) => p.kind === 'chest' && p.idx === 0);
    for (const p of picks) {
      const sp = K.renderer.toScreen(K.renderer.toWorld(p.pos));
      if (!sp.behind) return { idx: p.idx, x: sp.x, y: sp.y, n: picks.length };
    }
    return { n: picks.length };
  });
  out.spot = spot;
  await page.screenshot({ path: `${OUT}/b6-chest-found.png` });
  if (spot.x !== undefined) {
    await page.screenshot({ path: `${OUT}/b6-chest-zoom.png`, clip: { x: Math.max(0, spot.x - 80), y: Math.max(0, spot.y - 80), width: 160, height: 160 } });
    out.tap = await page.evaluate(({ x, y, idx }) => {
      const K = window.__kyoob, s = K.state;
      for (const c of K.renderer.ambient.clouds) c.gone = 999; // clouds out of the way for this check
      const before = s.persist.stats.chests;
      const ray = K.renderer.ray(x, y).world, hit = K.life.pickRay(ray), pk = K.renderer.pick(x, y);
      const dbg = { hit: hit && hit.kind, pick: pk && pk.cell, chestCell: s._w.chests[idx].cell,
        hitD: hit ? K.renderer.toWorld(hit.pos).distanceTo(ray.origin) : null, blockD: pk && pk.cell >= 0 ? K.renderer.toWorld(K.renderer.cellPos(pk.cell)).distanceTo(ray.origin) : null };
      K.onTap(x, y, false);
      return { dbg, opened: s._w.chests[idx].opened, chestsStat: s.persist.stats.chests - before, potions: s.level.potions.map((p) => p.kind) };
    }, spot);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/b6-chest-opened.png` });
  }
  // Chest gravity: break the block under chest 1; its model must drop to the next solid block.
  out.fall = await page.evaluate(async () => {
    const K = window.__kyoob, s = K.state, w = s._w, c = w.chests[1];
    if (!c || c.opened) return null;
    const up = K.life.upFor(c.cell), G = w.G;
    const p = [c.cell % G, ((c.cell / G) | 0) % G, (c.cell / (G * G)) | 0];
    const below = (p[0] - up.x) + G * ((p[1] - up.y) + G * (p[2] - up.z));
    const pk = () => K.life.pickables.find((q) => q.kind === 'chest' && q.idx === 1);
    const h0 = pk() ? pk().pos.dot(up) : null;
    K.S.devBreak(s, below); K.drain();
    await new Promise((r) => setTimeout(r, 2500));
    const h1 = pk() ? pk().pos.dot(up) : null;
    return { h0, h1, dropped: h0 !== null && h1 !== null && h0 - h1 > 0.5 };
  });
  // Crew habits: unlock all habits of the villager, place villagers, see one play.
  out.habits = await page.evaluate(async () => {
    const K = window.__kyoob, s = K.state;
    s.persist.quirks[0] = 15; s.persist.shards += 1e6;
    const w = s._w, f = [...w.frontier].slice(0, 400);
    let placed = 0;
    for (const c of f) { const up = K.life.upFor(c); const G = w.G; const a = c + up.x + G * (up.y + G * up.z); if (w.type[a] === 0 && w.reach[a] && K.S.placeCrew(s, 0, a).ok) placed++; if (placed >= 6) break; }
    K.drain();
    await new Promise((r) => setTimeout(r, 1500));
    for (const v of K.life.units.values()) v.habitT = 0.3; // skip the first wait for this check
    const t0 = K.life.habitsPlayed || 0;
    await new Promise((r) => setTimeout(r, 6000));
    return { placed, played: (K.life.habitsPlayed || 0) - t0 };
  });
  // Vibe: dig most of the camera-facing face, then look at the sky.
  out.vibe = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state, w = s._w;
    const before = K.S.faceVibe(s).map((v) => +v.toFixed(2));
    const counts = [0, 0, 0, 0, 0, 0];
    for (const c of w.frontier) if (w.vibeCell[c] >= 0) counts[w.vibeCell[c]]++;
    // Dig all six faces' counted cells for 3000 breaks, round-robin from the frontier.
    for (let k = 0; k < 6000; k++) {
      let cell = -1;
      for (const c of w.frontier) if (w.vibeCell[c] >= 0) { cell = c; break; }
      if (cell < 0) break;
      K.S.devBreak(s, cell);
    }
    K.drain();
    const homes = w.structures.filter((x) => x.kind === 'home').length;
    return { before, after: K.S.faceVibe(s).map((v) => +v.toFixed(2)), homes };
  });
  await page.waitForFunction(() => window.__kyoob.renderer.ambient.faceVibe.some((v) => v < 0.9), null, { timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(3000);
  out.after = await page.evaluate(() => {
    const A = window.__kyoob.renderer.ambient;
    return { vibe: A.faceVibe.map((v) => +v.toFixed(2)), clouds: A.clouds.filter((c) => !c.held).length, held: A.clouds.filter((c) => c.held).length,
      smoke: A.emit.map((e) => e.smoke.length), smokeAll: A.emit.map((e) => e.smokeAll.length) };
  });
  await page.screenshot({ path: `${OUT}/b6-vibe-dug.png` });
  out.errors = errors;
  await ctx.close();
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out, null, 1));
