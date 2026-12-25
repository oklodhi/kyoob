// X1: every rare scene gets a located notice with a Watch button (design-r7 item 14, item 9).
// Each event is fired with the dev hook (S.fireEvent, as the dev panel does); after that only real
// input: tap Watch, or press Enter or Space on it, tap the x. Checks:
//  - the sticky notice shows Watch; Watch turns the camera so the scene's anchor sits at the
//    screen center, and the scene's own visuals (life.rareVisuals: the dragon where it flies, the
//    lanterns, the wanderer, the landed star, the couple) are on screen after the turn;
//  - Space and Enter on a focused Watch press it and never dig the planet;
//  - the gold edge glow animates, and does not with reduce motion (the notice still comes);
//  - each scene lasts at least 45 s; when it ends its notice says "Scene ended" and loses Watch,
//    and a Waiting entry in Discovery expires;
//  - a 4th located notice moves the oldest into Discovery (Waiting tab), and Watch works there;
//  - the music ducks under the sting (fails if the duck is missing).
// Usage: node test/browser/b7-rare.js   (screenshots to /tmp/engB/)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
const MAX_DEG = 4;   // the anchor must sit within this angle of the view center
const INSET = 0.08;  // a visual counts as in view inside the screen less this margin
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = { watch: {} };
try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  out.setup = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state;
    for (const cl of K.renderer.ambient.clouds) cl.gone = 999; // a cloud may drift over the view; not what we test
    // The villagers dig while the test runs and can open a cave or find a chest. Their located
    // notices are real and take one of the 3 places, which moves a different notice to Waiting than
    // the checks below expect (a run saw "cave2" there before the lanterns). Not what we test:
    // silence those two notices (main.js calls ui.caveFound / ui.chestFound when they exist).
    K.ui.caveFound = K.ui.chestFound = () => {};
    K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000); // no idle ambient mode mid-test
    // The pair needs a male and a female villager and an undamaged home: place villagers.
    s.persist.shards += 1e9;
    for (let k = 0; k < 40; k++) {
      const u = s.level.units;
      if (u.some((x) => x.type === 0 && x.gender === 'm') && u.some((x) => x.type === 0 && x.gender === 'f')) break;
      const c = K.life.surfaceSpot();
      if (c >= 0) K.S.placeCrew(s, 0, c);
    }
    K.drain();
    return { villagers: s.level.units.filter((x) => x.type === 0).map((x) => x.gender).join(''), homes: s._w.structures.filter((x) => x.hollow && !x.damaged).length };
  });
  // The dev panel's "Event" button (dev.js): clear the once-per-world flag and fire. fireEvent
  // reads only the event's id.
  const fire = (id) => page.evaluate((id) => {
    const K = window.__kyoob, s = K.state;
    s.level.eventsDone[id] = false;
    K.S.fireEvent(s, { id });
    K.drain();
    const fx = K.life.fx.filter((f) => f.kind === id).pop();
    const g = document.getElementById('rareGlow');
    return { dur: fx && fx.dur, glow: g.getAnimations().length, pulse: g.classList.contains('pulse'), pair: !!s.level.pair };
  }, id);
  // Fast-forward a scene to its end (its visuals' clock; the next frame ends it).
  const endScene = (id) => page.evaluate((id) => { const fx = window.__kyoob.life.fx.filter((f) => f.kind === id).pop(); fx.t = fx.dur - 0.01; }, id);
  const notice = (id) => page.locator(`.toast.sticky[data-key="rare:${id}"]`);
  // The focus eases over 0.8 s of clock time, but software frames are slow: first wait for the
  // tap to land (a touch tap's click comes a little after the touch ends), then for the focus
  // to end. (Function predicates only: the page's CSP forbids eval.)
  const settled = async (landed, arg = null) => {
    await page.waitForFunction(landed, arg, { timeout: 8000 });
    await page.waitForFunction(() => !window.__kyoob.renderer._focus, null, { timeout: 8000 });
    await page.waitForTimeout(200);
  };
  // Where the anchor is on screen, and how many of the scene's visuals are in view.
  const view = (id) => page.evaluate(([id, inset]) => {
    const K = window.__kyoob, R = K.renderer, a = K.lastWatch;
    if (!a) return { anchor: null };
    const f = (R.vh / 2) / Math.tan((R.camera.fov * Math.PI) / 360); // pixels to the image plane
    const m = R.toScreen(R.toWorld(a.point));
    const deg = (Math.atan(Math.hypot(m.x - R.vw / 2, m.y - R.vh / 2) / f) * 180) / Math.PI;
    const fx = K.life.fx.filter((x) => x.kind === id).pop();
    const vis = K.life.rareVisuals(fx).map((p) => R.toScreen(R.toWorld(p)));
    const inView = vis.filter((v) => !v.behind && v.x > R.vw * inset && v.x < R.vw * (1 - inset) && v.y > R.vh * inset && v.y < R.vh * (1 - inset)).length;
    return { deg, behind: m.behind, visuals: vis.length, inView };
  }, [id, INSET]);
  // A real touch tap, once nothing can move the element: plain toasts (achievements) leave on a
  // timer and shift the notices below them, so first wait until only located notices are on
  // screen, then until the element holds still and is the one hit at its center.
  // (locator.tap hangs in this page; it waits on something the game loop never gives it.)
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
  const taps = () => page.evaluate(() => window.__kyoob.state.persist.stats.taps);
  const away = () => page.evaluate(() => { const R = window.__kyoob.renderer; R.focusOn(R.cellPos(0), { instant: true }); }); // start from elsewhere

  // 1. Each event: notice with Watch, the glow pulses, the scene lasts >= 45 s, Watch centers it
  // and its visuals are in view. Wanderer: Space on Watch; stars: Enter on Watch.
  const EVENTS = ['pair', 'lanterns', 'dragon', 'wanderer', 'stars'];
  for (const id of EVENTS) {
    await away();
    const f = await fire(id);
    if (id === 'pair') assert.ok(f.pair, `the pair moved in (setup ${JSON.stringify(out.setup)})`);
    assert.ok(f.dur >= 45, `${id}: scene lasts ${f.dur} s, want >= 45`);
    assert.ok(f.pulse && f.glow > 0, `${id}: the gold glow animates (${JSON.stringify(f)})`);
    const go = notice(id).locator('.toastGo');
    await go.waitFor({ state: 'visible', timeout: 8000 });
    assert.equal((await go.textContent()).trim(), 'Watch', `${id}: the button says Watch`);
    assert.equal(await go.evaluate((b) => b.tagName), 'BUTTON', `${id}: Watch is a button`);
    // The star lands at 4 s of the scene's clock (frame time, slow here): skip ahead to it.
    // Likewise the lanterns rise one by one, 0.8 s apart: skip ahead until all have risen.
    if (id === 'stars') await page.evaluate(() => { window.__kyoob.life.fx.filter((f) => f.kind === 'stars').pop().t = 4.5; });
    if (id === 'lanterns') await page.evaluate(() => { window.__kyoob.life.fx.filter((f) => f.kind === 'lanterns').pop().t = 12; });
    const t0 = await taps();
    if (id === 'wanderer' || id === 'stars') { await go.focus(); await page.keyboard.press(id === 'wanderer' ? ' ' : 'Enter'); }
    else await tapOn(go);
    await settled((id) => !document.querySelector(`.toast.sticky[data-key="rare:${id}"]:not(.out)`), id);
    const v = await view(id);
    out.watch[id] = v;
    assert.ok(v.anchor !== null && !v.behind && v.deg < MAX_DEG, `${id}: anchor ${v.deg && v.deg.toFixed(1)}° from the view center (max ${MAX_DEG}°): ${JSON.stringify(v)}`);
    assert.ok(v.visuals > 0 && v.inView > 0 && v.inView * 2 >= v.visuals, `${id}: the scene's visuals are in view after Watch (at least half): ${JSON.stringify(v)}`);
    assert.equal(await taps(), t0, `${id}: Watch did not dig the planet`);
    await notice(id).waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
    assert.equal(await notice(id).count(), 0, `${id}: the watched notice is gone`);
  }

  // 2. Four located notices: three stay, the oldest moves to Discovery's Waiting tab.
  await page.waitForTimeout(2300); // the last glow ends
  const FOUR = ['lanterns', 'dragon', 'wanderer', 'stars'];
  for (const id of FOUR) {
    await fire(id);
    await page.waitForTimeout(900); // toasts that come together are spaced out
  }
  for (const id of FOUR.slice(1)) await notice(id).waitFor({ state: 'visible', timeout: 8000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/b7-rare.png` });
  const st = await page.evaluate(() => ({
    sticky: [...document.querySelectorAll('#toasts .toast.sticky:not(.out)')].map((t) => t.dataset.key),
    missed: (window.__kyoob.ui.missed || []).map((m) => m.key),
  }));
  out.four = st;
  assert.equal(await page.evaluate(() => document.body.classList.contains('ambient')), false, 'not in ambient mode');
  assert.deepEqual(st.sticky, FOUR.slice(1).map((id) => `rare:${id}`), 'three newest notices on screen');
  assert.equal(st.missed[0], 'rare:lanterns', 'the oldest notice is kept in Discovery');
  await tapOn(page.locator('#dDisc'));
  const waitTab = page.locator('[data-act="tab"][data-k="wait"]');
  await waitTab.waitFor({ state: 'visible', timeout: 5000 });
  const waiting = await page.evaluate(() => (window.__kyoob.ui.missed || []).map((m) => m.key));
  assert.match(await waitTab.textContent(), /Waiting\s*1/, `Discovery has a Waiting tab with 1 (waiting: ${waiting.join(', ')})`);
  await tapOn(waitTab);
  const row = page.locator('.missedRow', { hasText: 'Lantern Night' });
  await row.waitFor({ state: 'visible', timeout: 5000 });
  assert.match(await row.textContent(), /Lantern Night/, 'Discovery lists the moved notice');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/b7-rare-waiting.png` });
  await away();
  await tapOn(row.locator('button'));
  await settled(() => !(window.__kyoob.ui.missed || []).length);
  const v2 = await view('lanterns');
  out.fromDiscovery = v2;
  assert.ok(v2.anchor !== null && !v2.behind && v2.deg < MAX_DEG && v2.inView > 0 && v2.inView * 2 >= v2.visuals, `Watch from Discovery shows the lanterns: ${JSON.stringify(v2)}`);

  // 3. A scene ends: its notice says so, loses Watch, a tap on it goes nowhere; the x closes it.
  await endScene('wanderer');
  await page.waitForFunction(() => /Scene ended/.test(document.querySelector('.toast.sticky[data-key="rare:wanderer"]')?.textContent || ''), null, { timeout: 8000 });
  assert.equal(await notice('wanderer').locator('.toastGo').count(), 0, 'an ended scene has no Watch');
  await away();
  const lw = await page.evaluate(() => JSON.stringify(window.__kyoob.lastWatch)), t1 = await taps();
  await tapOn(notice('wanderer').locator('small'));
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => JSON.stringify(window.__kyoob.lastWatch)), lw, 'a tap on an ended notice does not move the camera');
  assert.equal(await taps(), t1, 'a tap on an ended notice does not reach the planet');
  assert.equal(await notice('wanderer').count(), 1, 'an ended notice stays until closed');
  // The closed notice slides out and a 320 ms timer removes it; a busy main thread can delay
  // that timer past any fixed wait, so wait for it to go.
  await tapOn(notice('wanderer').locator('.toastX'));
  await notice('wanderer').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  assert.equal(await notice('wanderer').count(), 0, 'x closes the notice');

  // 4. An ended scene's Waiting entry expires: push the dragon out, then end it.
  await fire('lanterns'); await page.waitForTimeout(900);
  await fire('wanderer'); await page.waitForTimeout(900); // 4th: dragon goes to Waiting
  await page.waitForFunction(() => (window.__kyoob.ui.missed || []).some((m) => m.key === 'rare:dragon'), null, { timeout: 8000 });
  await endScene('dragon');
  await page.waitForFunction(() => !(window.__kyoob.ui.missed || []).length, null, { timeout: 8000 });
  for (const id of ['stars', 'lanterns', 'wanderer']) await tapOn(notice(id).locator('.toastX'));
  for (const id of ['stars', 'lanterns', 'wanderer']) await notice(id).waitFor({ state: 'detached', timeout: 5000 });

  // 5. Reduce motion: no glow pulse, the notice and its Watch still come.
  await page.evaluate(() => window.__kyoob.ui.h.setting('reduceMotion', true));
  await page.waitForTimeout(2300);
  const rm = await fire('wanderer');
  await page.waitForTimeout(300);
  const rm2 = await page.evaluate(() => {
    const g = document.getElementById('rareGlow');
    return { anim: g.getAnimations().length, pulse: g.classList.contains('pulse'), opacity: getComputedStyle(g).opacity };
  });
  out.reduceMotion = { ...rm, ...rm2 };
  assert.ok(!rm.pulse && rm.glow === 0 && rm2.anim === 0 && rm2.opacity === '0', `no glow with reduce motion: ${JSON.stringify(out.reduceMotion)}`);
  await notice('wanderer').locator('.toastGo').waitFor({ state: 'visible', timeout: 8000 });

  // 6. A rare event ducks the music under the sting. Timed on the audio clock, which can lag the
  // wall clock on a loaded machine. The page's audio must run (a tap unlocked it above).
  out.duck = await page.evaluate(async () => {
    const K = window.__kyoob, A = K.audio, wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    A.unlock();
    for (let k = 0; k < 30 && A.ctx && A.ctx.state !== 'running'; k++) await wait(100);
    if (!A.ctx || A.ctx.state !== 'running' || !A.duckG) return { missing: A.ctx ? A.ctx.state : 'no audio' };
    const t0 = A.ctx.currentTime;
    K.state.level.eventsDone.dragon = false; K.S.fireEvent(K.state, { id: 'dragon' }); K.drain();
    while (A.ctx.currentTime < t0 + 0.6) await wait(50); // the duck reaches its level at 0.25 s and holds 3.5 s
    return { gain: A.duckG.gain.value, at: +(A.ctx.currentTime - t0).toFixed(2) };
  });
  assert.ok(out.duck.gain !== undefined && out.duck.gain < 0.5 && out.duck.at < 3.5, `music ducks under the sting: ${JSON.stringify(out.duck)}`);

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
