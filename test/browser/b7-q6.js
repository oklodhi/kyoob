// QoL Q6 (Engineer B): Tools hides the block line and the block price when cost.blocks === 0.
// Acceptance: fresh run Tools shows no "/ 0" and no block part on the button. Also: the gem price
// stays, and a tier that does cost blocks still shows both.
// Usage: node test/browser/b7-q6.js   (screenshot to /tmp/engB/q6.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};
const read = (page) => page.evaluate(() => {
  const K = window.__kyoob, s = K.state;
  return [...document.querySelectorAll('#sheetBody .row.tool')].map((r) => {
    const ci = Number(r.dataset.tool), cost = K.S.toolCost(s, ci), b = r.querySelector('[data-act="tool"]');
    return { ci, blocks: cost.blocks, gems: cost.gems, text: r.innerText, prog: !!r.querySelector('.tprog'), parts: b ? [...b.children].map((x) => x.textContent.trim()) : null };
  });
});

try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  await page.evaluate(() => { window.__kyoob.setLastInput(performance.now()); window.__kyoob.ui.openSheet('tools'); });
  await page.waitForTimeout(500);
  out.fresh = await read(page);
  assert.ok(out.fresh.some((r) => r.blocks === 0), 'a fresh run has a tier that costs no blocks (the check means something)');
  for (const r of out.fresh) {
    if (r.blocks !== 0) continue;
    assert.ok(!/\/\s*0\b/.test(r.text), `tool ${r.ci}: no "/ 0" (${r.text.replace(/\n/g, ' | ')})`);
    assert.equal(r.prog, false, `tool ${r.ci}: no block line`);
    assert.deepEqual(r.parts, [String(r.gems)], `tool ${r.ci}: the button shows the gem price only`);
  }
  await page.screenshot({ path: `${OUT}/q6.png` });
  // Buy tier 1 of each tool; a later tier that costs blocks still shows its line and price.
  out.later = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state;
    s.persist.gems = 1e6;
    for (let ci = 0; ci < 3; ci++) for (let k = 0; k < 6 && K.S.toolCost(s, ci).blocks === 0; k++) if (!K.S.buyTool(s, ci).ok) break;
    K.drain(); K.ui.renderSheet();
    return [0, 1, 2].map((ci) => K.S.toolCost(s, ci).blocks);
  });
  await page.waitForTimeout(300);
  const rows = await read(page);
  const withB = rows.filter((r) => r.blocks > 0 && r.parts);
  assert.ok(withB.length > 0, `a tier with a block price: ${JSON.stringify(out.later)}`);
  for (const r of withB) {
    assert.equal(r.prog, true, `tool ${r.ci}: block line shown`);
    assert.equal(r.parts.length, 2, `tool ${r.ci}: gem and block prices`);
  }
  out.withB = withB.map((r) => ({ ci: r.ci, parts: r.parts }));
  assert.deepEqual(errors, []);
  await ctx.close();
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
