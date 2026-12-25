// QoL Q16: the new-world banner shows the world name in title case as written ("World 6" over
// "Nethr"), with no CSS upper-case transform on any part. No owner rule on the banner style
// (checked owner-requests*.md and spec-v1.md).
// Acceptance (DOM): banner text is not upper-case-transformed; the shown text equals the source text.
// Usage: node test/browser/b7-q16.js   (screenshot to /tmp/engQ/q16.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engQ';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};

try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  await page.evaluate(() => { const K = window.__kyoob; K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000); });
  // A real arrival: dig to the gate, take a reward, go to the next world.
  await page.evaluate(() => { const K = window.__kyoob, s = K.state; K.S.devDigTo(s, 0.9); K.drain(); K.ui.hideModal(); K.S.chooseReward(s, 1); K.S.nextWorld(s); K.drain(); });
  // As soon as it shows, hold it fully shown (frames are slow on the software GPU: its 1.8 s can be
  // over before the next step runs).
  await page.waitForFunction(() => {
    const K = window.__kyoob, b = document.getElementById('banner');
    if (b.hidden || !b.textContent) return false;
    clearTimeout(K.ui.bannerTimer);
    for (const a of b.getAnimations()) { a.pause(); a.currentTime = 900; }
    return true;
  }, null, { timeout: 10000, polling: 16 });
  out.banner = await page.evaluate(() => {
    const K = window.__kyoob, b = document.getElementById('banner');
    const parts = [...b.querySelectorAll('b, span')].map((e) => ({ src: e.textContent, shown: e.innerText, tt: getComputedStyle(e).textTransform, onScreen: e.getClientRects().length > 0 && +getComputedStyle(b).opacity > 0.9 }));
    return { world: K.state.world, family: K.state._w && window.__kyoob.state._w.family, parts, tt: getComputedStyle(b).textTransform };
  });
  await page.screenshot({ path: `${OUT}/q16.png` });
  const p = out.banner.parts;
  assert.equal(p[0].src, `World ${out.banner.world}`, 'world line');
  assert.ok(p.length === 2 && p[1].src.length > 0, 'name line');
  assert.match(p[1].src, /^[A-Z][a-z]/, `name in title case: "${p[1].src}"`);
  for (const x of [...p, { tt: out.banner.tt, src: '', shown: '' }]) assert.equal(x.tt, 'none', `no text-transform: ${JSON.stringify(x)}`);
  for (const x of p) { assert.ok(x.onScreen, `on screen: ${JSON.stringify(x)}`); assert.equal(x.shown, x.src, `shown as written: ${JSON.stringify(x)}`); }
  assert.notEqual(p[1].shown, p[1].shown.toUpperCase(), 'not shown in capitals');
  assert.deepEqual(errors, []);
  await ctx.close();
} catch (e) { fail = e; }
console.log(JSON.stringify(out, null, 1));
await browser.close();
server.close();
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('ok q16');
