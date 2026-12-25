// QoL Q2 (Engineer B): the world-end default is the first free card, never the convert card.
// Acceptance: open the modal, tap "Take and go" at once -> shards unchanged, the free reward granted.
// Also: a tap on the convert card still trades shards; with no free card nothing is selected and
// "Take and go" is disabled until a pick. A prompt left up when another tab moves on closes.
// Usage: node test/browser/b7-q2.js   (screenshot to /tmp/engB/q2.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};

// Reach the world end with shards to trade, and wait for the modal (it opens 0.9 s after the event).
async function worldEnd(page) {
  await page.evaluate(() => { const K = window.__kyoob; K.state.persist.shards = 2e6; K.S.devDigTo(K.state, 0.9); K.drain(); K.setLastInput(performance.now()); });
  await page.waitForFunction(() => !document.querySelector('#modal').hidden && document.querySelector('#goNext'), null, { timeout: 10000 });
  await page.waitForTimeout(400); // the modal's own animation
}
const center = (page, sel) => page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, sel);
const snap = (page) => page.evaluate(() => {
  const K = window.__kyoob, s = K.state, L = s.level, P = s.persist;
  return { world: s.world, shards: P.shards, keepsakes: Object.keys(P.keepsakes).length, quirks: JSON.stringify(P.quirks), pending: L.pendingGems || 0, rewardPending: L.rewardPending || 0, taken: L.rewardTaken || null };
});

try {
  // ---------- 1. The acceptance line: Take and go at once ----------
  {
    const { page, errors, ctx } = await open(browser, url + '/', PHONE);
    await worldEnd(page);
    const m = await page.evaluate(() => {
      const L = window.__kyoob.state.level;
      return { offer: L.offer.map((r) => r.kind), on: [...document.querySelectorAll('.reward')].map((b) => b.classList.contains('on')), goDisabled: document.querySelector('#goNext').disabled };
    });
    out.modal = m;
    const free = m.offer.findIndex((k) => k !== 'convert');
    assert.equal(m.offer[0], 'convert', 'the convert card is first in the deck (no number or deck change)');
    assert.ok(free > 0, 'a free card is offered');
    assert.equal(m.on[0], false, 'convert card not pre-selected');
    assert.deepEqual(m.on, m.offer.map((_, i) => i === free), 'the first free card is the only one selected');
    assert.equal(m.goDisabled, false);
    await page.screenshot({ path: `${OUT}/q2.png` });
    const before = await snap(page);
    const offered = await page.evaluate((i) => window.__kyoob.state.level.offer[i], free);
    await page.touchscreen.tap(...(await center(page, '#goNext')));
    await page.waitForFunction((w) => window.__kyoob.state.world === w + 1, before.world, { timeout: 5000 });
    const after = await snap(page);
    out.one = { offered, before, after };
    assert.equal(after.shards, before.shards, 'shards unchanged');
    if (offered.kind === 'keepsake') assert.equal(after.keepsakes, before.keepsakes + 1, 'keepsake granted');
    else if (offered.kind === 'quirk') assert.notEqual(after.quirks, before.quirks, 'habit granted');
    else assert.equal(after.pending - before.pending, offered.gems, 'gift gems pending over the next world');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  // ---------- 2. Trading shards takes its own tap on the convert card ----------
  {
    const { page, errors, ctx } = await open(browser, url + '/', PHONE);
    await worldEnd(page);
    const before = await snap(page);
    const gems = await page.evaluate(() => window.__kyoob.S.convertGems(window.__kyoob.state));
    await page.touchscreen.tap(...(await center(page, '.reward[data-k="0"]')));
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => document.querySelector('.reward[data-k="0"]').classList.contains('on')), true, 'tap selects convert');
    await page.touchscreen.tap(...(await center(page, '#goNext')));
    await page.waitForFunction((w) => window.__kyoob.state.world === w + 1, before.world, { timeout: 5000 });
    const after = await snap(page);
    out.two = { gems, before: before.shards, after: after.shards, pending: after.pending };
    assert.ok(gems > 0 && after.shards < before.shards, 'convert trades shards');
    assert.equal(after.pending - before.pending, gems, 'converted gems pending over the next world');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  // ---------- 3. No free card: nothing selected, Take and go disabled until a pick ----------
  {
    const { page, errors, ctx } = await open(browser, url + '/', PHONE);
    await worldEnd(page);
    await page.evaluate(() => { const K = window.__kyoob; K.state.level.offer = K.state.level.offer.filter((r) => r.kind === 'convert'); K.ui.hideModal(); K.ui.showWorldEnd(); });
    await page.waitForTimeout(300);
    const before = await snap(page);
    out.three = await page.evaluate(() => ({ on: document.querySelectorAll('.reward.on').length, go: document.querySelector('#goNext').disabled }));
    assert.deepEqual(out.three, { on: 0, go: true }, 'no selection, Take and go disabled');
    await page.touchscreen.tap(...(await center(page, '#goNext')));
    await page.waitForTimeout(300);
    assert.deepEqual(await snap(page), before, 'a tap on the disabled button does nothing');
    await page.touchscreen.tap(...(await center(page, '.reward[data-k="0"]')));
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => document.querySelector('#goNext').disabled), false, 'a pick enables Take and go');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  // ---------- 4. Another tab moves to the next world while this tab's prompt is up ----------
  {
    const { page: a, errors, ctx } = await open(browser, url + '/', PHONE);
    await worldEnd(a);
    await a.evaluate(() => window.__kyoob.saveState());
    const b = await ctx.newPage(); // the second tab takes over and finishes the world
    const bErr = []; b.on('pageerror', (e) => bErr.push(String(e)));
    await b.goto(url + '/'); await b.waitForFunction(() => window.__kyoob && window.__kyoob.state && window.__kyoob.tabs.owner, null, { timeout: 30000 });
    out.fourB = await b.evaluate(() => { const K = window.__kyoob, s = K.state; K.ui.hideModal(); K.S.chooseReward(s, 1); K.S.nextWorld(s); K.drain(); return { world: s.world, saved: K.saveState() }; });
    assert.deepEqual(out.fourB, { world: 2, saved: true }, 'tab B advanced and saved');
    // Back in tab A: it takes over again and reloads B's save.
    await a.bringToFront();
    await a.evaluate(() => window.__kyoob.tabs.claim());
    await a.waitForFunction(() => window.__kyoob.state.world === 2, null, { timeout: 5000 });
    await a.waitForTimeout(300);
    out.fourA = await a.evaluate(() => ({ world: window.__kyoob.state.world, modal: !document.querySelector('#modal').hidden, pick: window.__kyoob.ui.pick }));
    assert.deepEqual(out.fourA, { world: 2, modal: false, pick: -1 }, 'the stale prompt closed and its pick reset');
    // The guard on its own: a prompt still up with no offer closes on "Take and go", no error.
    await a.evaluate(() => { const K = window.__kyoob, L = K.state.level; L.endOffered = true; L.offer = [{ kind: 'gems', gems: 1 }]; K.ui.showWorldEnd(); L.offer = null; });
    await a.waitForTimeout(400);
    const w = await a.evaluate(() => window.__kyoob.state.world);
    await a.click('#goNext');
    await a.waitForTimeout(300);
    out.fourGuard = await a.evaluate(() => ({ modal: !document.querySelector('#modal').hidden, world: window.__kyoob.state.world }));
    assert.deepEqual(out.fourGuard, { modal: false, world: w }, 'null offer: the prompt closes, nothing else happens');
    assert.deepEqual(errors, [], 'no error in tab A');
    assert.deepEqual(bErr, [], 'no error in tab B');
    await ctx.close();
  }
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
