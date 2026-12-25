// N2 (design-r7 item 9): zoom-to-target from a sticky notice. A tap on a located notice calls
// renderer.focusOn through main.js: focusPlace (cave), focusChest (chest), watchRare (rare scene).
// Checks:
//  - each notice type (cave, chest, rare scene), from the opposite face at 3 start zooms (far,
//    default, near): after the turn the target is within MAX_DEG of the view center, and the
//    camera distance is inside the zoom clamp [near limit, fit distance]. The default-zoom case of
//    each type is a real touch tap on the notice (or its Watch button); the others call the same
//    handler the notice calls;
//  - a chest notice turns to its own chest, also when another chest was found after it;
//  - a target at a face edge (and one at a face corner) is centered, from far and from near;
//  - focusing while already zoomed in: the distance never dips below where it started or ended
//    during the turn, ends at or past the near limit there, and the next pinch step does not jump;
//  - a drag during the focus cancels it: no focus left, the planet holds still while the finger
//    holds still (no fight), and stays where the player left it after the finger lifts;
//  - a world change during the focus clears the focus and the marker; the camera then holds still.
// Usage: node test/browser/b7-focus.js   (screenshots to /tmp/engB/)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
const MAX_DEG = 3; // the target must end within this angle of the view center
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = { cases: [] };
try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);

  // Setup: helpers on window.__focus; open one real cave (a shaft from the surface, as the crew
  // would dig) and reveal one chest (a 3-wide pit to the sky, as b6-chest-focus).
  out.setup = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state, w = s._w, G = w.G, h = G / 2, R = K.renderer;
    K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000); // no idle ambient mode mid-test
    for (const cl of R.ambient.clouds) cl.gone = 999; // a cloud may drift over the view; not what we test
    const at = (i) => [i % G, ((i / G) | 0) % G, (i / (G * G)) | 0];
    const idx = (p) => p[0] + G * (p[1] + G * p[2]);
    const axisOf = (p) => { const q = p.map((x) => x - h + 0.5); const ax = [0, 1, 2].reduce((a, b) => (Math.abs(q[b]) > Math.abs(q[a]) ? b : a), 0); return [ax, Math.sign(q[ax])]; };
    const F = window.__focus = { defaultDist: R.dist };
    // Angle of a planet-space point from the view center, and where the camera stands.
    F.view = (point) => {
      R.planet.updateMatrixWorld(); R.camera.updateMatrixWorld();
      const f = (R.vh / 2) / Math.tan((R.camera.fov * Math.PI) / 360);
      const m = R.toScreen(R.toWorld(point));
      const deg = (Math.atan(Math.hypot(m.x - R.vw / 2, m.y - R.vh / 2) / f) * 180) / Math.PI;
      const far = R.fitDistance(), near = Math.min(R.nearDistance(), far);
      return { deg, behind: !!m.behind, dist: R.dist, near, far };
    };
    // Start view: the planet turned to the face opposite the point, at a start zoom.
    F.start = (point, zoom) => {
      R.focusOn(point.clone().negate(), { instant: true });
      R._focusPan = 0; R.pan.set(0, 0);
      R.planet.updateMatrixWorld(); R.camera.updateMatrixWorld();
      const far = R.fitDistance();
      R.dist = zoom === 'far' ? far : zoom === 'near' ? Math.min(R.nearDistance(), far) : Math.min(F.defaultDist, far);
      R._placeCamera(); R.planet.updateMatrixWorld(); R.camera.updateMatrixWorld();
      return { dist: R.dist, behind: R.toWorld(point).z < 0 }; // on the planet's far half from the camera
    };
    // The target of each type in planet space, now (the chest bobs a little; the scene is fixed).
    const wanderer = () => K.life.fx.filter((f) => f.kind === 'wanderer').pop();
    F.target = (kind, S) => {
      if (kind === 'cave') return R.cellPos(S.cave.mouth);
      if (kind === 'chest') { const p = K.life.pickables.find((q) => q.kind === 'chest' && !q.badge && q.idx === S.chest.idx); return p ? p.pos.clone() : R.cellPos(S.chest.cell); }
      if (kind === 'rare') return K.life.rareAnchor(wanderer()).point;
      return R.cellPos(S[kind].cell);
    };
    // The handler the notice of that type calls (ui.js caveFound / chestFound, main.js rare Watch).
    F.go = (kind, S) => {
      const hd = K.ui.h;
      if (kind === 'cave') hd.focusPlace(S.cave.mouth, { cave: S.cave.id });
      else if (kind === 'chest') hd.focusChest(S.chest.idx);
      else if (kind === 'rare') hd.watchRare(wanderer());
      else hd.focusPlace(S[kind].cell);
    };
    // Record the camera distance every frame while a focus runs (for the near-limit check).
    F.trace = null;
    // The point the last focus aimed at (for failure messages: how far the target moved since).
    const focus0 = R.focusOn.bind(R);
    R.focusOn = (point, o) => { F.aimed = point.clone(); return focus0(point, o); };
    const step0 = R._stepFocus.bind(R);
    R._stepFocus = (t) => { step0(t); if (F.trace) F.trace.push(R.dist); };

    // A chest: an open pit over chest 0, then the chest cell itself.
    const c = w.chests[0], p = at(c.cell), [ax, st] = axisOf(p), [u, v] = [0, 1, 2].filter((a) => a !== ax);
    for (let du = -1; du <= 1; du++) for (let dv = -1; dv <= 1; dv++) {
      const r = p.slice(); r[u] += du; r[v] += dv;
      if (Math.min(...r) < 0 || Math.max(...r) >= G) continue;
      for (let k = 0; k < G; k++) { r[ax] += st; if (r[ax] < 0 || r[ax] >= G) break; const i = idx(r); if (w.type[i] !== 0) K.S.devBreak(s, i); }
    }
    K.drain();
    // The pit may open a cave on its way: drop those notices, so the 3 under test all fit on
    // screen (a 4th located notice would push the oldest into Discovery).
    K.ui.clearStickyToasts();
    K.S.devBreak(s, c.cell);
    K.drain();
    // A cave: the closed cave whose straight shaft to the sky is shortest and all diggable.
    const best = new Map();
    for (let i = 0; i < w.N; i++) {
      const id = w.caveId[i];
      if (id < 0 || !w.caves[id] || s.level.cavesOpened[id] || w.reach[i]) continue;
      const p = at(i), [ax, st] = axisOf(p), shaft = [];
      let ok = true;
      for (const r = p.slice(); ;) {
        r[ax] += st;
        if (r[ax] < 0 || r[ax] >= G) break;
        const j = idx(r);
        if (w.type[j] === 0 && w.reach[j]) break;
        const m = K.MATERIALS[w.type[j]];
        if (w.type[j] === 0 || w.caveId[j] >= 0 || m.liquid || m.core) { ok = false; break; }
        shaft.push(j);
      }
      if (!ok || !shaft.length) continue;
      if (!best.has(id) || shaft.length < best.get(id).length) best.set(id, shaft);
    }
    const caveId = [...best.keys()].sort((a, b) => best.get(a).length - best.get(b).length)[0];
    let cave = null;
    if (caveId !== undefined) {
      for (const j of best.get(caveId).reverse()) K.S.devBreak(s, j);
      const ev = s.events.filter((e) => e.kind === 'cave').pop();
      if (ev) cave = { id: ev.id, mouth: ev.mouth };
      K.drain();
    }
    // Face edge and face corner targets: open surface cells (frontier, sky above) as far from
    // their face's middle as the planet has, on one minor axis (edge) and on both (corner).
    const edgeOf = (i) => { const q = at(i).map((x) => x - h + 0.5), [a] = axisOf(at(i)); const o = [0, 1, 2].filter((k) => k !== a).map((k) => Math.abs(q[k])); return { hi: Math.max(...o), lo: Math.min(...o), top: Math.abs(q[a]) }; };
    const front = [...w.frontier].filter((i) => w.type[i] && !K.MATERIALS[w.type[i]].liquid);
    const edge = front.reduce((b, i) => (edgeOf(i).hi - 0.01 * edgeOf(i).lo > edgeOf(b).hi - 0.01 * edgeOf(b).lo ? i : b), front[0]);
    const corner = front.reduce((b, i) => (edgeOf(i).lo > edgeOf(b).lo ? i : b), front[0]);
    return { cave, chest: { idx: 0, cell: c.cell }, edge: { cell: edge, ...edgeOf(edge) }, corner: { cell: corner, ...edgeOf(corner) }, half: h, defaultDist: F.defaultDist };
  });
  assert.ok(out.setup.cave, 'a cave was opened');
  assert.ok(out.setup.edge.hi > out.setup.edge.top - 2 && out.setup.corner.lo > out.setup.corner.top - 3, `edge and corner targets exist ${JSON.stringify(out.setup)}`);

  // Fire the wanderer (dev hook, as the dev panel does): a rare scene with a fixed spot.
  out.rare = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state;
    s.level.eventsDone.wanderer = false;
    K.S.fireEvent(s, { id: 'wanderer' });
    K.drain();
    const fx = K.life.fx.filter((f) => f.kind === 'wanderer').pop();
    return { ok: !!(fx && K.life.rareAnchor(fx)) };
  });
  assert.ok(out.rare.ok, 'the wanderer scene has a place');

  // Tap helper (as b7-rare): wait until only located notices are on screen and the element holds
  // still, then a real touch tap on its center.
  const tapOn = async (loc) => {
    await page.waitForFunction(() => [...document.querySelectorAll('#toasts .toast')].every((t) => t.dataset.sticky && !t.classList.contains('out')), null, { timeout: 10000 }).catch(() => {});
    let prev = null;
    for (let k = 0; k < 80; k++) {
      const b = await loc.boundingBox();
      const hit = b && await loc.evaluate((e, [x, y]) => e.contains(document.elementFromPoint(x, y)), [b.x + b.width / 2, b.y + b.height / 2]);
      if (b && hit && prev && Math.abs(prev.x - b.x) < 0.5 && Math.abs(prev.y - b.y) < 0.5) return page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      prev = b;
      await page.waitForTimeout(120);
    }
    throw new Error('element never held still for a tap');
  };
  const focusStarted = () => page.waitForFunction(() => !!window.__kyoob.renderer._focus, null, { timeout: 8000 });
  const focusDone = async () => { await page.waitForFunction(() => !window.__kyoob.renderer._focus, null, { timeout: 8000 }); await page.waitForTimeout(150); };

  const NOTICE = { cave: () => page.locator(`.toast.sticky[data-key="cave${out.setup.cave.id}"]`), chest: () => page.locator('.toast.sticky[data-key="chest0"]'), rare: () => page.locator('.toast.sticky[data-key="rare:wanderer"] .toastGo') };

  const runCase = async (kind, zoom, tap) => {
    const st = await page.evaluate(([kind, zoom, S]) => { const F = window.__focus; return F.start(F.target(kind, S), zoom); }, [kind, zoom, out.setup]);
    await page.evaluate(() => { window.__focus.trace = []; });
    if (tap) await tapOn(NOTICE[kind]());
    else await page.evaluate(([kind, S]) => window.__focus.go(kind, S), [kind, out.setup]);
    await focusStarted().catch(() => {});
    await focusDone();
    const r = await page.evaluate(([kind, S]) => {
      const K = window.__kyoob, F = window.__focus, R = K.renderer;
      const tp = F.target(kind, S), v = F.view(tp), moved = F.aimed ? F.aimed.distanceTo(tp) : -1;
      const trace = F.trace; F.trace = null;
      // The next pinch step from here: a tiny zoom in must move the camera a tiny bit, not jump.
      const d0 = R.dist; R.zoomBy(1.001, R.vw / 2, R.vh / 2); const jump = R.dist - d0; R.dist = d0; R._placeCamera();
      return { ...v, moved, jump, frames: trace.length, minTrace: trace.length ? Math.min(...trace) : R.dist, marker: K.life.marker ? K.life.marker.cell : -1 };
    }, [kind, out.setup]);
    const rec = { kind, zoom, tap: !!tap, start: +st.dist.toFixed(2), startBehind: st.behind, deg: +r.deg.toFixed(2), moved: +r.moved.toFixed(2), dist: +r.dist.toFixed(2), near: +r.near.toFixed(2), far: +r.far.toFixed(2), jump: +r.jump.toFixed(4), minTrace: +r.minTrace.toFixed(2), frames: r.frames };
    out.cases.push(rec);
    const tag = `${kind} from ${zoom}${tap ? ' (tap)' : ''}`;
    assert.ok(st.behind, `${tag}: the target starts on the far side ${JSON.stringify(rec)}`);
    assert.ok(r.frames > 0, `${tag}: the focus animated ${JSON.stringify(rec)}`);
    assert.ok(!r.behind && r.deg < MAX_DEG, `${tag}: target ${r.deg.toFixed(2)}° from the view center (max ${MAX_DEG}°) ${JSON.stringify(rec)}`);
    assert.ok(r.dist >= r.near - 0.02 && r.dist <= r.far + 0.02, `${tag}: distance ${r.dist.toFixed(2)} inside the zoom clamp [${r.near.toFixed(2)}, ${r.far.toFixed(2)}]`);
    assert.ok(r.minTrace >= Math.min(st.dist, r.dist) - 0.02, `${tag}: the zoom dipped to ${r.minTrace.toFixed(2)} during the turn (start ${st.dist.toFixed(2)}, end ${r.dist.toFixed(2)})`);
    assert.ok(Math.abs(r.jump) < 0.05, `${tag}: the next pinch step jumps ${r.jump.toFixed(3)}`);
    if (kind === 'cave' || kind === 'chest') assert.ok(r.marker >= 0, `${tag}: the spot is marked`);
    return rec;
  };

  // 1. Each notice type from the opposite face at 3 start zooms. The default zoom is a real tap.
  for (const kind of ['cave', 'chest', 'rare']) {
    await NOTICE[kind]().waitFor({ state: 'visible', timeout: 8000 });
    await runCase(kind, 'default', true);
    if (kind === 'cave') await page.screenshot({ path: `${OUT}/b7-focus-cave.png` });
    await runCase(kind, 'far');
    await runCase(kind, 'near');
  }
  // 1b. A chest notice goes to its own chest, also when another chest was found after it (a cave
  // chest found later is the newest). Chest 0's notice comes back (ui.chestFound, as main.js calls
  // it); then chest k is found (fixture: its event, as sim.js sends it). Q4: both chests share one
  // grouped card ("2 chests waiting") whose first member is chest 0; a real tap on it must go to
  // chest 0, not to the newest chest k.
  const two = await page.evaluate((S) => {
    const K = window.__kyoob, s = K.state, w = s._w, R = K.renderer;
    const p0 = R.cellPos(S.chest.cell);
    const k = w.chests.map((c, i) => i).filter((i) => i !== S.chest.idx && !w.chests[i].found && !w.chests[i].opened)
      .sort((a, b) => R.cellPos(w.chests[b].cell).distanceTo(p0) - R.cellPos(w.chests[a].cell).distanceTo(p0))[0];
    if (k === undefined) return { err: 'no second chest' };
    K.ui.clearStickyToasts();
    K.ui.chestFound({ idx: S.chest.idx, cell: S.chest.cell });
    w.chests[k].found = true;
    s.events.push({ kind: 'chestFound', cell: w.chests[k].cell, idx: k });
    K.drain();
    return { k, apart: R.cellPos(w.chests[k].cell).distanceTo(p0) };
  }, out.setup);
  assert.ok(!two.err, two.err);
  out.twoChests = two;
  await NOTICE.chest().waitFor({ state: 'visible', timeout: 8000 });
  out.twoChests.rec = await runCase('chest', 'default', true);

  // 2. Face edge and corner targets, from far and from near.
  for (const kind of ['edge', 'corner']) {
    await runCase(kind, 'far');
    await runCase(kind, 'near');
  }
  await page.screenshot({ path: `${OUT}/b7-focus-corner.png` });

  // 3. Already zoomed in on the same face: zoom fully in near the cave, then focus on the cave.
  const zin = await page.evaluate((S) => {
    const K = window.__kyoob, R = K.renderer;
    const p = R.cellPos(S.cave.mouth);
    R.focusOn(p, { instant: true, up: K.life.upFor(S.cave.mouth) });
    R.planet.updateMatrixWorld(); R.camera.updateMatrixWorld();
    for (let i = 0; i < 40; i++) R.zoomBy(1.5, R.vw / 2, R.vh * 0.3); // zoom in hard, off center
    R.rotateBy(0.04, 0.03); // and turn a little
    R.planet.updateMatrixWorld(); R.camera.updateMatrixWorld();
    window.__focus.trace = [];
    const d0 = R.dist, near0 = Math.min(R.nearDistance(), R.fitDistance());
    K.ui.h.focusPlace(S.cave.mouth, { cave: S.cave.id });
    return { d0, near0 };
  }, out.setup);
  await focusDone();
  const zr = await page.evaluate((S) => {
    const K = window.__kyoob, F = window.__focus, R = K.renderer;
    const v = F.view(R.cellPos(S.cave.mouth)), trace = F.trace; F.trace = null;
    const d0 = R.dist; R.zoomBy(1.001, R.vw / 2, R.vh / 2); const jump = R.dist - d0; R.dist = d0; R._placeCamera();
    return { ...v, jump, minTrace: Math.min(...trace), frames: trace.length };
  }, out.setup);
  out.zoomedIn = { ...zin, ...zr };
  assert.ok(zin.d0 <= zin.near0 + 0.05, `start zoomed fully in (${zin.d0.toFixed(2)} vs near ${zin.near0.toFixed(2)})`);
  assert.ok(!zr.behind && zr.deg < MAX_DEG, `zoomed in: cave ${zr.deg.toFixed(2)}° from center`);
  assert.ok(zr.dist >= zr.near - 0.02 && zr.dist <= zr.far + 0.02, `zoomed in: distance ${zr.dist.toFixed(2)} inside [${zr.near.toFixed(2)}, ${zr.far.toFixed(2)}]`);
  assert.ok(zr.minTrace >= Math.min(zin.d0, zr.dist) - 0.02, `zoomed in: no dip past the near limit during the turn (${zr.minTrace.toFixed(2)})`);
  assert.ok(Math.abs(zr.jump) < 0.05, `zoomed in: the next pinch step jumps ${zr.jump.toFixed(3)}`);

  // 4. A drag during the focus cancels it, with no fight: real touch input through CDP.
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const rot = () => page.evaluate(() => window.__kyoob.renderer.rot.toArray());
  const angle = (a, b) => (2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * 180) / Math.PI;
  const q1 = await page.evaluate((S) => {
    const K = window.__kyoob, R = K.renderer, F = window.__focus;
    F.start(R.cellPos(S.cave.mouth), 'default');
    K.ui.h.focusPlace(S.cave.mouth, { cave: S.cave.id });
    // Slow the turn down for this check (20 s): software frames here can take 400 ms, and the
    // drag must land mid-turn.
    R._focus.dur = 20000;
    return R._focus.q1.toArray();
  }, out.setup);
  await page.waitForTimeout(400);
  const [cx, cy] = [201, 520];
  await touch('touchStart', [[cx, cy]]);
  const mid = await page.evaluate(() => !!window.__kyoob.renderer._focus);
  for (let i = 1; i <= 10; i++) { await touch('touchMove', [[cx + 9 * i, cy + 4 * i]]); await page.waitForTimeout(30); }
  const afterMove = await page.evaluate(() => ({ focus: !!window.__kyoob.renderer._focus }));
  const h0 = await rot();
  await page.waitForTimeout(700); // the finger holds still: nothing may turn the planet
  const h1 = await rot();
  await touch('touchEnd', []);
  await page.waitForTimeout(1500); // any fling momentum dies out
  const e0 = await rot();
  await page.waitForTimeout(800);
  const e1 = await rot();
  out.drag = { mid, focusAfter: afterMove.focus, holdDeg: +angle(h0, h1).toFixed(3), restDeg: +angle(e0, e1).toFixed(3), offGoalDeg: +angle(e1, q1).toFixed(2) };
  assert.ok(mid, 'the drag began while the focus was running');
  assert.equal(afterMove.focus, false, 'the drag cancelled the focus');
  assert.ok(out.drag.holdDeg < 0.05, `no fight: the planet turned ${out.drag.holdDeg}° while the finger held still`);
  assert.ok(out.drag.restDeg < 0.05, `the planet stays where the player left it (${out.drag.restDeg}° drift)`);
  assert.ok(out.drag.offGoalDeg > 2, `the focus did not finish after the drag (${out.drag.offGoalDeg}° from its goal)`);

  // 5. A world change during the focus clears it and the marker.
  const wc = await page.evaluate((S) => {
    const K = window.__kyoob, R = K.renderer, F = window.__focus, s = K.state;
    F.start(R.cellPos(S.cave.mouth), 'far');
    K.ui.h.focusPlace(S.cave.mouth, { cave: S.cave.id });
    R._focus.dur = 20000; // as in 4: surely still running when the world changes
    return { focus: !!R._focus, marker: !!K.life.marker, world: s.world };
  }, out.setup);
  await page.waitForTimeout(400);
  const wc2 = await page.evaluate(() => {
    const K = window.__kyoob, R = K.renderer, s = K.state;
    const during = !!R._focus;
    // To the world end as the dev panel does (b7-sky), then the next world.
    K.S.devDigTo(s, 0.9); K.drain();
    const next = K.S.nextWorld(s); K.drain(); K.ui.hideModal();
    return { next: next.ok, world: s.world, during, focus: !!R._focus, focusPan: R._focusPan, marker: K.life.marker, sprite: !!(K.life.markSprite && K.life.markSprite.visible), rot: R.rot.toArray(), dist: R.dist };
  });
  await page.waitForTimeout(1000);
  const wc3 = await page.evaluate(() => { const R = window.__kyoob.renderer; return { focus: !!R._focus, rot: R.rot.toArray(), dist: R.dist, far: R.fitDistance() }; });
  out.world = { ...wc, next: wc2.next, world2: wc2.world, during: wc2.during, focus: wc2.focus, marker: wc2.marker && wc2.marker.cell, sprite: wc2.sprite, moveDeg: +angle(wc2.rot, wc3.rot).toFixed(3), dist: [+wc2.dist.toFixed(2), +wc3.dist.toFixed(2)] };
  assert.ok(wc.focus && wc.marker && wc2.during, `the focus ran when the world changed ${JSON.stringify(out.world)}`);
  assert.ok(wc2.next && wc2.world === wc.world + 1, `the world changed ${JSON.stringify(out.world)}`);
  assert.equal(wc2.focus, false, 'world change: focus cleared');
  assert.equal(wc2.focusPan, 0, 'world change: focus pan cleared');
  assert.equal(wc2.marker, null, 'world change: marker cleared');
  assert.equal(wc2.sprite, false, 'world change: marker hidden');
  assert.equal(wc3.focus, false, 'world change: no focus comes back');
  assert.ok(out.world.moveDeg < 0.05 && Math.abs(wc3.dist - wc2.dist) < 0.05, `world change: the camera holds still after (${out.world.moveDeg}°, ${out.world.dist})`);
  assert.ok(wc3.dist <= wc3.far + 0.02, 'world change: distance inside the clamp');

  out.errors = errors;
  assert.deepEqual(errors, []);
  await ctx.close();
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
if (fail) { console.error('FAIL b7-focus:', fail.message); process.exit(1); }
console.log('PASS b7-focus');
