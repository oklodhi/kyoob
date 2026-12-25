// QoL Q13 (Engineer B): after time away, the Welcome back summary is the first notice, and the
// achievement toasts it covers are not shown on their own (their count is in the summary).
// Acceptance (desktop, catchUp 10800): the first toast is Welcome back; no separate achievement
// toasts. The setup places crew, which earns achievements whose toasts are still waiting in the
// spacing queue when the player leaves: they fold into the summary too. The catch-up progress line
// is not a toast. Important notices (World end) still show after the summary.
// Usage: node test/browser/b7-q13.js   (screenshot to /tmp/engB/q13.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, DESKTOP } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};

try {
  const { page, errors, ctx } = await open(browser, url + '/', DESKTOP);
  out.setup = await page.evaluate(async () => {
    const K = window.__kyoob, s = K.state, U = K.ui;
    K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000);
    // Every toast from now on, in the order shown.
    window.__shown = [];
    const show = U.showToast.bind(U);
    U.showToast = (title, sub, icon, opts) => { window.__shown.push({ title, sub: sub || '', ach: !!(opts && opts.arrive === 'ach') }); return show(title, sub, icon, opts); };
    document.querySelectorAll('#toasts .toast').forEach((t) => t.remove());
    s.persist.shards = 1e7;
    for (let t = 0; t < 4; t++) for (let i = 0; i < 6; i++) { const c = K.life.surfaceSpot(); if (c >= 0) K.S.placeCrew(s, t, c); }
    K.drain();
    // The next steps earn the crew achievements: their toasts are spaced out, most still waiting.
    for (let i = 0; i < 100 && !((U.burst || []).length + (U.burstMoreAch || 0) >= 2); i++) await new Promise((ok) => setTimeout(ok, 50));
    // The player leaves now and comes back 3 h later (in the same task: no queued toast slips out between).
    const setup = { waiting: (U.burst || []).length + (U.burstMoreAch || 0), unclaimed: K.S.unclaimed(s) };
    window.__shown.length = 0;
    setup.away = await K.catchUp(10800);
    return setup;
  });
  out.away = out.setup.away; delete out.setup.away;
  assert.ok(out.setup.waiting > 0, `achievement toasts were waiting when the player left: ${JSON.stringify(out.setup)}`);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/q13.png` });
  await page.waitForTimeout(4000);
  out.shown = await page.evaluate(() => window.__shown);
  out.unclaimed = await page.evaluate(() => window.__kyoob.S.unclaimed(window.__kyoob.state));
  assert.ok(out.shown.length > 0, 'something showed');
  assert.match(out.shown[0].title, /^Welcome back/, `the first toast is Welcome back: ${out.shown.map((x) => x.title)}`);
  assert.deepEqual(out.shown.filter((x) => x.ach).map((x) => x.title), [], 'no separate achievement toasts');
  assert.ok(!out.shown.some((x) => /^And \d+ more|^And more/.test(x.title)), `no "And N more" for folded achievements: ${out.shown.map((x) => x.title)}`);
  assert.ok(!out.shown.some((x) => /^Catching up/.test(x.title)), 'the progress line is not a toast');
  // The summary counts the achievements: those waiting before plus those earned while away.
  const earnedAway = out.unclaimed - out.setup.unclaimed;
  assert.equal(out.away.achievements, out.setup.waiting + earnedAway, `summary count: ${out.away.achievements} = ${out.setup.waiting} waiting + ${earnedAway} earned away`);
  assert.deepEqual(errors, []);
  await ctx.close();
  // ---------- Time away that crossed a world: Welcome back, then the banner, then the arrival card ----------
  {
    const { page, errors, ctx } = await open(browser, url + '/', DESKTOP);
    await page.evaluate(() => { const K = window.__kyoob; K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000); K.S.devDigTo(K.state, 0.9); K.drain(); });
    await page.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: 10000 });
    await page.waitForTimeout(3000);
    out.cross = await page.evaluate(() => {
      const K = window.__kyoob, s = K.state, U = K.ui, P = s.persist;
      U.hideModal();
      document.querySelectorAll('#toasts .toast').forEach((t) => t.remove());
      U.burst = []; U.burstMore = 0; U.burstMoreAch = 0;
      // One timeline of what shows: toasts and the banner.
      window.__log = []; const t0 = performance.now(), at = () => Math.round(performance.now() - t0);
      const show = U.showToast.bind(U);
      U.showToast = (title, sub, icon, opts) => { window.__log.push({ t: at(), what: 'toast', title, important: !!(opts && opts.important) }); return show(title, sub, icon, opts); };
      new MutationObserver(() => window.__log.push({ t: at(), what: document.getElementById('banner').hidden ? 'banner off' : 'banner on' })).observe(document.getElementById('banner'), { attributes: true, attributeFilter: ['hidden'] });
      // Just under a level: the world-clear gems level up (an important notice, folded into the card).
      let g = P.lifetimeGems; const lv = K.S.playerLevel(g); while (K.S.playerLevel(g + 1) === lv) g++; P.lifetimeGems = g;
      K.S.chooseReward(s, 1); K.S.nextWorld(s);
      const w = s._w; for (const i of [0, 1]) { w.chests[i].found = true; s.events.push({ kind: 'chestFound', cell: w.chests[i].cell, idx: i }); }
      // The drain a catch-up makes (collapseAway): the summary first, then what it keeps.
      s.events.unshift({ kind: 'away', seconds: 10800, blocks: 1200, shards: 3400, gems: 0, achievements: 2, newBlocks: 0, chestsFound: 0, rare: 0, caves: 0, chestsWaiting: 0 });
      const ach = s.events.filter((e) => e.kind === 'achievement').length;
      K.drain();
      K.pauseRender(true); // page timers only from here; slow software frames would stretch them
      return { ach, world: s.world };
    });
    await page.waitForTimeout(8500);
    out.crossLog = await page.evaluate(() => { window.__kyoob.pauseRender(false); return window.__log; });
    const L = out.crossLog, i = (f) => L.findIndex(f);
    const wb = i((x) => x.what === 'toast' && /^Welcome back/.test(x.title));
    const bOn = i((x) => x.what === 'banner on'), bOff = i((x) => x.what === 'banner off');
    const card = i((x) => x.what === 'toast' && /^Arrived: /.test(x.title));
    assert.ok(wb === 0, `Welcome back is the first thing shown: ${JSON.stringify(L)}`);
    assert.ok(bOn > wb && L[bOn].t >= L[wb].t + 3000, `then the banner, after Welcome back left: ${JSON.stringify(L)}`);
    assert.ok(bOff > bOn && card > bOff - 1 && L[card].t >= L[bOn].t + 1700, `then the arrival card, after the banner: ${JSON.stringify(L)}`);
    assert.equal(L.filter((x) => x.what === 'toast').slice(0, 2).map((x) => x.title.split(':')[0].split(' ·')[0]).join(' | '), 'Welcome back | Arrived', 'nothing else in between');
    assert.match(L[card].title, new RegExp(`^Arrived: ${out.cross.ach} achievements?, 2 chests · Level \\d+(: .+)?$`), `the card keeps the level-up and counts: ${L[card].title}`);
    assert.ok(L.some((x) => x.what === 'toast' && /^2 chests waiting|^A chest!/.test(x.title)), 'the chests keep their located notice');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify({ cross: out.crossLog, setup: out.setup, away: out.away && { seconds: out.away.seconds, achievements: out.away.achievements }, shown: out.shown && out.shown.map((x) => x.title), unclaimed: out.unclaimed }));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
