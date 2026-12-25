// QoL Q12 (Engineer B): arriving on a new world, the banner shows first and alone (1.8 s), then
// one card sums up what came with it: "Arrived: N achievements, M chests".
// Acceptance: next world -> at most 2 notices visible in the first 3 s. Also: none while the banner
// shows; the card counts the achievements and chests (and names the level reached); the chests
// keep their located notice (one Q4 card); the achievements wait in Discovery (not lost).
// Usage: node test/browser/b7-q12.js   (screenshot to /tmp/engB/q12.png)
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
  await page.evaluate(() => { const K = window.__kyoob; K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000); K.S.devDigTo(K.state, 0.9); K.drain(); });
  await page.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: 10000 });
  await page.waitForTimeout(3000); // the world-end toasts leave
  out.go = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state, P = s.persist;
    K.ui.hideModal();
    document.querySelectorAll('#toasts .toast').forEach((t) => t.remove());
    // Just under a level, so the world-clear gems level up on arrival (as main.js takeAndGo).
    let lv = K.S.playerLevel(P.lifetimeGems), g = P.lifetimeGems; while (K.S.playerLevel(g + 1) === lv) g++;
    P.lifetimeGems = g;
    K.S.chooseReward(s, 1); K.S.nextWorld(s);
    // Two chests in sight on the new planet (the event the sim sends when one is found).
    const w = s._w; for (const i of [0, 1]) { w.chests[i].found = true; s.events.push({ kind: 'chestFound', cell: w.chests[i].cell, idx: i }); }
    const ach = s.events.filter((e) => e.kind === 'achievement').length, level = s.events.filter((e) => e.kind === 'levelUp').map((e) => e.level).pop();
    // Sample in the page every 50 ms (a test round trip is slow on the software GPU).
    window.__t0 = performance.now(); window.__samples = [];
    const look = () => ({ t: Math.round(performance.now() - window.__t0), banner: !document.getElementById('banner').hidden, toasts: [...document.querySelectorAll('#toasts .toast:not(.out)')].filter((t) => t.offsetParent !== null).map((t) => t.textContent.trim().replace(/\s+/g, ' ')) });
    K.drain();
    // The banner and the notices run on page timers; the 3D frames (slow on the software GPU) would
    // only starve this sampling, so they pause while it runs. t0: the banner is up.
    K.pauseRender(true);
    window.__t0 = performance.now();
    window.__samples.push(look());
    const iv = setInterval(() => { window.__samples.push(look()); if (performance.now() - window.__t0 > 3300) clearInterval(iv); }, 50);
    return { world: s.world, ach, level };
  });
  assert.ok(out.go.ach > 0 && out.go.level > 0, `arrival brings achievements and a level-up: ${JSON.stringify(out.go)}`);
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `${OUT}/q12.png` });
  await page.waitForFunction(() => performance.now() - window.__t0 > 3400, null, { timeout: 15000 });
  const samples = await page.evaluate(() => { window.__kyoob.pauseRender(false); return window.__samples; });
  out.samples = samples.filter((x, i) => i === 0 || JSON.stringify(x.toasts) !== JSON.stringify(samples[i - 1].toasts) || x.banner !== samples[i - 1].banner);
  const first3 = samples.filter((x) => x.t <= 3000);
  assert.ok(first3.every((x) => x.toasts.length <= 2), `at most 2 notices in the first 3 s: ${JSON.stringify(out.samples)}`);
  assert.ok(samples.filter((x) => x.t < 1700).every((x) => x.toasts.length === 0), 'the banner shows alone first');
  assert.ok(samples.some((x) => x.banner), 'the banner showed');
  const later = samples.filter((x) => x.t >= 2000 && x.t <= 3000).flatMap((x) => x.toasts);
  const want = `Arrived: ${out.go.ach} achievement${out.go.ach > 1 ? 's' : ''}, 2 chests · Level ${out.go.level}`;
  assert.ok(later.some((x) => x.startsWith(want)), `the summary card "${want}": ${[...new Set(later)]}`);
  assert.ok(later.some((x) => x.startsWith('2 chests waiting')), 'the chests keep their located notice');
  assert.ok(!samples.flatMap((x) => x.toasts).some((x) => /^Level \d/.test(x)), 'no separate level toast');
  out.unclaimed = await page.evaluate(() => window.__kyoob.S.unclaimed(window.__kyoob.state));
  assert.ok(out.unclaimed >= out.go.ach, 'the achievements wait in Discovery');
  assert.deepEqual(errors, []);
  await ctx.close();
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
