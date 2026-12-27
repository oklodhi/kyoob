// E3 (Engineer B): the Tools sheet shows clear costs. Fresh run at a 360 px phone: each tool row
// shows the block wallet toward the price ("Soft 0 / 10" + bar) and "Dig N more soil"; the buy
// button is disabled. Then the player gets enough blocks (debug dig) and gems; the button enables,
// a tap buys (tier up, wallet and gems down by the price read at buy time).
// Usage: node test/browser/b7-tools.js   (screenshot to /tmp/engB/b7-tools.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const SMALL = { ...PHONE, viewport: { width: 360, height: 780 } };
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const num = (t) => Number(String(t).replace(/,/g, ''));
try {
  const { page, errors } = await open(browser, url + '/', SMALL);
  const r0 = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state, S = K.S;
    K.setLastInput(performance.now());
    return [0, 1, 2].map((c) => ({ have: S.groupBalance(s, c), cost: S.toolCost(s, c), gems: s.persist.gems, tier: s.level.tools[c] }));
  });
  await page.click('#dTools');
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#sheetTitle').innerText(), 'Tools');
  const words = ['soil', 'rock', 'wood'], groups = ['Soft', 'Rock', 'Wood'];
  for (let c = 0; c < 3; c++) {
    const row = page.locator(`#sheetBody .row.tool[data-tool="${c}"]`);
    if (r0[c].cost.blocks === 0) { // Q6: no block line and no block price for a tier that costs no blocks
      assert.equal(await row.locator('.tprog').count(), 0, 'no block line at 0 blocks');
      assert.equal(await row.locator('[data-act="tool"] > span').count(), 1, 'gem price only');
      assert.ok(await row.locator('.gi svg').count() === 1, 'gem icon in the button');
      assert.equal(await row.locator('[data-act="tool"]').isDisabled(), r0[c].gems < r0[c].cost.gems);
      continue;
    }
    const prog = await row.locator('.tprog .tval').innerText();
    const m = prog.match(/^(\w+) ([\d,]+) \/ ([\d,]+)$/);
    assert.ok(m, `progress text: ${prog}`);
    assert.equal(m[1], groups[c]);
    assert.equal(num(m[2]), r0[c].have);
    assert.equal(num(m[3]), r0[c].cost.blocks);
    const need = await row.locator('.tneed').innerText();
    const short = r0[c].cost.blocks - r0[c].have;
    if (short > 0) assert.match(need, new RegExp(`^Dig ${short.toLocaleString('en-US')} more ${words[c]}`), `need line: ${need}`);
    assert.ok(await row.locator('.gi svg').count() === 1, 'gem icon in the button');
    assert.equal(await row.locator('[data-act="tool"]').isDisabled(), short > 0 || r0[c].gems < r0[c].cost.gems);
  }
  // Gem icon is clearly visible: it sits on a white disc at full opacity.
  const gi = await page.$eval('#sheetBody .row.tool .gi', (e) => { const cs = getComputedStyle(e), b = getComputedStyle(e.closest('button')); return { bg: cs.backgroundColor, op: b.opacity }; });
  assert.equal(gi.bg, 'rgb(255, 255, 255)');
  assert.equal(gi.op, '1');
  // Nothing in the row spills past a 360 px screen.
  const over = await page.$$eval('#sheetBody .row.tool', (els) => els.map((e) => e.scrollWidth - e.clientWidth));
  assert.ok(over.every((x) => x <= 0), `rows overflow: ${over}`);
  await page.screenshot({ path: `${OUT}/b7-tools-before.png` });

  // Debug: dig until the Soft wallet covers the shovel price, and set gems to the price.
  const r1 = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state, S = K.S;
    const cost = S.toolCost(s, 0);
    for (let share = 0.05; share <= 1 && S.groupBalance(s, 0) < cost.blocks; share += 0.05) S.devDigTo(s, share);
    K.drain();
    s.persist.gems = Math.max(s.persist.gems, cost.gems);
    K.setLastInput(performance.now());
    K.ui.update(s); K.ui.renderSheet();
    return { cost, have: S.groupBalance(s, 0), gems: s.persist.gems, tier: s.level.tools[0] };
  });
  assert.ok(r1.have >= r1.cost.blocks, `wallet ${r1.have} < ${r1.cost.blocks}`);
  await page.waitForTimeout(300);
  const row0 = page.locator('#sheetBody .row.tool[data-tool="0"]');
  assert.equal(await row0.locator('.tneed').innerText(), 'Ready to upgrade');
  const btn = row0.locator('[data-act="tool"]');
  assert.ok(await btn.isEnabled(), 'buy enabled when both prices are met');
  await page.screenshot({ path: `${OUT}/b7-tools.png` });
  // The game runs while the test waits: a lightning strike (rain on a storm family) or a crumble can
  // add blocks, and a star can add gems, between two reads. So the price and the wallet are read at
  // buy time, inside the button's own handler, with no game step between "before" and "after".
  // E2.3: the gem price follows the shovel's share of this (random) planet, so it is never assumed.
  await page.evaluate(() => {
    const K = window.__kyoob, S = K.S, h = K.ui.h, buy = h.buyTool;
    const snap = (c) => { const s = K.state; return { have: S.groupBalance(s, c), gems: s.persist.gems, tier: s.level.tools[c] }; };
    h.buyTool = function (c) {
      const s = K.state, pre = { ...snap(c), cost: S.toolCost(s, c) };
      buy.call(this, c);
      window.__buy = { cls: c, pre, post: snap(c) };
    };
  });
  const shown = (await btn.innerText()).replace(/\s+/g, ' ').trim(); // the price on the button just before the tap
  await btn.tap();
  await page.waitForTimeout(300);
  const b = await page.evaluate(() => window.__buy);
  assert.ok(b && b.cls === 0, `the tap bought through the shovel button: ${JSON.stringify(b)}`);
  const { pre, post } = b;
  assert.equal(shown.split(' ')[0], pre.cost.gems.toLocaleString('en-US'), `button showed ${shown}, the buy priced ${pre.cost.gems} gems`);
  assert.equal(post.tier, pre.tier + 1, 'tier went up');
  assert.equal(pre.have - post.have, pre.cost.blocks, 'wallet went down by the block price');
  assert.equal(pre.gems - post.gems, pre.cost.gems, 'gems went down by the gem price');
  const r2 = await page.evaluate(() => { const K = window.__kyoob, s = K.state; return { have: K.S.groupBalance(s, 0), gems: s.persist.gems, tier: s.level.tools[0] }; });
  assert.equal(r2.tier, r1.tier + 1, 'still one tier up after the wait');
  const name = await row0.locator('.tx b').innerText();
  assert.ok(!/^Wud/.test(name), `row shows the new tool: ${name}`);
  assert.equal(errors.length, 0, `console errors: ${errors.join(' | ')}`);
  console.log('ok   b7-tools', JSON.stringify({ before: r0[0], buy: b, after: r2 }));
} catch (e) { fail = e; console.log('FAIL b7-tools:', e.message); }
await browser.close();
server.close();
if (fail) process.exit(1);
