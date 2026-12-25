// QoL Q15 (changed by the owner decision): the bar stays "End of Time" (owner-requests.md:14);
// only the Next bubble explains the gate in plain words: "Opens at 90% dug · now X%" with the Q14
// number. Checks: the bubble text; "End of Time" stays as the Settings card title, the world-end
// toast and the 8th worlds achievement name.
// Usage: node test/browser/b7-q15.js   (screenshots to /tmp/engQ/q15-*.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE, DESKTOP } from './harness.js';

const OUT = '/tmp/engQ';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};
// Everything on screen now: visible text plus aria labels and titles.
const visible = (page) => page.evaluate(() => {
  const txt = document.body.innerText;
  const attrs = [...document.querySelectorAll('[aria-label],[title]')].filter((e) => e.getClientRects().length).map((e) => `${e.getAttribute('aria-label') || ''} ${e.getAttribute('title') || ''}`);
  return `${txt}\n${attrs.join('\n')}`;
});
async function clickSel(page, sel) { const loc = page.locator(sel).first(); await loc.waitFor({ state: 'visible', timeout: 10000 }); const b = await loc.boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(350); }

try {
  for (const [dname, dev] of [['phone', PHONE], ['desktop', DESKTOP]]) {
    const { page, errors, ctx } = await open(browser, url + '/', dev);
    await page.evaluate(() => { const K = window.__kyoob; K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000); });
    // The Next bubble: the Q14 number, the new words.
    await clickSel(page, '#dNext');
    const bubble = await visible(page);
    const pct = await page.evaluate(() => window.__kyoob.ui.pctText());
    out[`${dname}Bubble`] = bubble.split('\n').find((l) => /Opens at/.test(l));
    assert.equal(out[`${dname}Bubble`], `Opens at 90% dug · now ${pct}`, 'Next bubble text');
    assert.match(pct, /^\d\.\d\d%$/, 'the Q14 number (two decimals under 1%)');
    // Settings card.
    await clickSel(page, '#gear');
    out[`${dname}Settings`] = await page.locator('#sheetBody .eot .lbl').innerText();
    assert.match(out[`${dname}Settings`], /^End of Time\s+\d\.\d\d%$/, 'Settings card keeps the title End of Time, same number');
    if (dname === 'phone') await page.screenshot({ path: `${OUT}/q15-settings.png` });
    await clickSel(page, '#sheetClose');
    // The 8th worlds achievement keeps its name (locked achievements show names in Discovery).
    await clickSel(page, '#dDisc');
    await clickSel(page, '#sheetBody [data-act="tab"][data-k="ach"]');
    out[`${dname}Ach`] = await page.locator('#sheetBody .row.ach b', { hasText: 'End of Time' }).count();
    assert.equal(out[`${dname}Ach`], 1, 'the End of Time achievement is listed by name');
    await clickSel(page, '#sheetClose');
    // The 90% gate: the world-end toast and the modal.
    await page.evaluate(() => { const K = window.__kyoob; K.S.devDigTo(K.state, 0.9); K.drain(); });
    await page.waitForTimeout(400);
    out[`${dname}Toast`] = await page.locator('#toasts').innerText();
    assert.match(out[`${dname}Toast`], /End of Time reached/, 'world-end toast keeps End of Time');
    await page.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: 10000 });
    await page.waitForTimeout(500);
    if (dname === 'phone') await page.screenshot({ path: `${OUT}/q15-gate.png` });
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  // The old bubble wording is gone from the build.
  assert.ok(!fs.readFileSync(new URL('../../dist/index.html', import.meta.url), 'utf8').includes('Opens at 90% End of Time'), 'old bubble text gone');
} catch (e) { fail = e; }
console.log(JSON.stringify(out, null, 1));
await browser.close();
server.close();
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('ok q15');
