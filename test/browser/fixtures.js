// Shared page fixtures for the crew browser tests (b7-anim, b7-beam).
import assert from 'node:assert/strict';

// window.__fixture.hold(u): keeps crew unit u where it is in the sim. pauseRender only stops the
// drawing: the rules (main.js loop: S.step 4 times a second) run on between evaluates, so a test
// unit digs on, steps into its holes, climbs trees (step 1 of chooseTarget prefers cells nearest
// the surface, so trunks and canopies first), shares a target with another unit or walks to a
// far frontier cell, often onto another face, off screen. Each evaluate then found it somewhere
// else: "no block near it", no beam or rings, one work cell for two units (b7-beam). A held unit
// is 'walking' in the sim (u.travel = FROZEN, as b7-void): the sim spends its steps on the walk
// and digs nothing; the view (life.js) does not read travel, so it draws the unit at work on its
// target. Ground spots (below) still matter: they keep liquids (L2) and loose blocks away.

// Installs window.__fixture.ground(c) in the page: true if cell c is a ground spot for a crew test.
// The first frontier cells are often a tree top, a roof or a pillar (under 30 of the 125 cells
// within 2 solid): a unit there digs through it and is left in the air with no block next to it,
// so a test's settle step throws "no block near it". Ground: at least 50 of those 125 cells solid
// (not liquid), and no liquid within 4 (a dug cell next to water fills: L2).
export async function installGroundFixture(page) {
  const ok = await page.evaluate(() => {
    const K = window.__kyoob, M = K.MATERIALS;
    const around = (c, r, f) => {
      const w = K.state._w, G = w.G, x0 = c % G, y0 = ((c / G) | 0) % G, z0 = (c / (G * G)) | 0;
      let n = 0;
      for (let dz = -r; dz <= r; dz++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const x = x0 + dx, y = y0 + dy, z = z0 + dz;
        if (x < 0 || y < 0 || z < 0 || x >= G || y >= G || z >= G) continue;
        if (f(w.type[x + G * (y + G * z)])) n++;
      }
      return n;
    };
    const ground = (c) => around(c, 2, (t) => t && !M[t].liquid) >= 50 && around(c, 4, (t) => t && M[t].liquid) === 0;
    const FROZEN = 1e9;
    const hold = (u) => { u.travel = FROZEN; return u; };
    window.__fixture = { around, ground, hold, FROZEN };
    return true;
  });
  assert.ok(ok, 'ground fixture installed');
}
