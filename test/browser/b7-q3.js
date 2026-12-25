// QoL Q3 (Engineer B): every sheet opens scrolled to the top.
// Acceptance: scroll Settings to the bottom, open Crew -> Crew scrollTop === 0.
// Also: each Discovery tab starts at the top, a sheet re-opened after closing starts at the top,
// and the sheet's own redraws keep the scroll position while it is open.
// Usage: node test/browser/b7-q3.js   (screenshot to /tmp/engB/q3.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};

const tap = async (page, sel) => {
  const [x, y] = await page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, sel);
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(450); // the sheet slides in for 0.26 s
};
const body = (page) => page.evaluate(() => { const b = document.querySelector('#sheetBody'); return { top: Math.round(b.scrollTop), max: b.scrollHeight - b.clientHeight, title: document.querySelector('#sheetTitle').textContent }; });
const toBottom = (page) => page.evaluate(() => { const b = document.querySelector('#sheetBody'); b.scrollTop = b.scrollHeight; return Math.round(b.scrollTop); });

try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  // Enough to scroll in every sheet: many earned achievements, all crew types offered.
  await page.evaluate(() => { const K = window.__kyoob, P = K.state.persist; K.S.ACHIEVEMENTS.slice(0, 60).forEach((a, i) => { P.ach[a.id] = 1000 + i; P.claimed[a.id] = true; }); P.shards = 1e9; K.setLastInput(performance.now()); });

  // The acceptance line: Settings at the bottom, then Crew.
  await tap(page, '#gear');
  out.settings = await toBottom(page);
  assert.ok(out.settings > 100, `Settings scrolls (${out.settings})`);
  await tap(page, '#dCrew');
  out.crew = await body(page);
  assert.equal(out.crew.title, 'Crew');
  assert.ok(out.crew.max > 0, 'Crew can scroll (the check means something)');
  assert.equal(out.crew.top, 0, 'Crew opens at the top');
  await page.screenshot({ path: `${OUT}/q3.png` });

  // Every sheet from a scrolled one: each opens at the top.
  out.each = {};
  for (const sel of ['#dTools', '#dDisc', '#gear', '#dCrew']) {
    await toBottom(page);
    await tap(page, sel);
    const b = await body(page);
    out.each[b.title] = b.top;
    assert.equal(b.top, 0, `${b.title} opens at the top`);
  }
  // The same sheet closed and opened again: the top.
  await toBottom(page);
  await tap(page, '#dCrew'); // closes
  await tap(page, '#dCrew'); // opens
  out.reopen = (await body(page)).top;
  assert.equal(out.reopen, 0, 'a re-opened sheet starts at the top');

  // Discovery: each tab starts at the top.
  await tap(page, '#dDisc');
  out.tabs = {};
  // The tabs scroll with the list, so a real tap needs them on screen: scroll a little (they stay
  // visible) and tap. A click from the bottom of the list (no scrolling first) must also land at the top.
  for (const k of ['comp', 'blocks', 'ach']) {
    const hit = await page.evaluate((k) => { const b = document.querySelector('#sheetBody'); b.scrollTop = 10; const t = document.querySelector(`[data-act="tab"][data-k="${k}"]`), r = t.getBoundingClientRect(); return !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest(`[data-k="${k}"]`); }, k);
    assert.ok(hit, `tab ${k} is on screen to tap`);
    const was = (await body(page)).top;
    await tap(page, `[data-act="tab"][data-k="${k}"]`);
    out.tabs[k] = [was, (await body(page)).top];
    assert.ok(was > 0, `scrolled before the tap (${was})`);
    assert.equal(out.tabs[k][1], 0, `Discovery tab ${k} starts at the top`);
  }
  for (const k of ['blocks', 'comp', 'ach']) {
    await toBottom(page);
    const r = await page.evaluate((k) => { document.querySelector(`[data-act="tab"][data-k="${k}"]`).click(); return Math.round(document.querySelector('#sheetBody').scrollTop); }, k);
    await page.waitForTimeout(700); // icons load and the sheet redraws
    out.tabs[`${k}-click`] = [r, (await body(page)).top];
    assert.deepEqual(out.tabs[`${k}-click`], [0, 0], `Discovery tab ${k} from the bottom starts (and stays) at the top`);
  }
  // While open, the sheet's redraws (every 0.5 s) keep the player's scroll position.
  const kept = await page.evaluate(async () => { const b = document.querySelector('#sheetBody'); b.scrollTop = 300; const t = Math.round(b.scrollTop); window.__kyoob.ui.lastHTML = null; window.__kyoob.ui.renderSheet(); await new Promise((ok) => setTimeout(ok, 1200)); return [t, Math.round(b.scrollTop)]; });
  out.kept = kept;
  assert.ok(kept[0] > 0 && kept[1] === kept[0], `redraws keep the scroll (${kept})`);
  assert.deepEqual(errors, []);
  await ctx.close();
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
