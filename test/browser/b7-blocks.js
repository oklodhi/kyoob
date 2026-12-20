// B0 (Engineer B): Discovery > Blocks tiles show the block wallet count after digging.
// Taps one block until it breaks (the player's own break collects it), digs more of the planet,
// opens Discovery > Blocks, and checks that the tile shows the sim's balance (HUD format).
// Usage: node test/browser/b7-blocks.js   (screenshot to /tmp/engB/b7-blocks.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
try {
  const { page, errors } = await open(browser, url + '/', PHONE);
  const dug = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state, w = s._w, S = K.S;
    const cell = [...w.frontier][0];
    for (let k = 0; k < 500 && w.type[cell]; k++) { s.level.lastTap = -1e9; S.tap(s, cell); }
    S.devDigTo(s, 0.05);
    K.drain();
    const mats = Object.keys(s.persist.blocksFound);
    return { mats, bal: mats.map((m) => [m, S.blockBalance(s, m)]) };
  });
  assert.ok(dug.mats.length >= 1, 'a block was collected');
  await page.click('#dDisc');
  await page.click('[data-act="tab"][data-k="blocks"]');
  await page.waitForTimeout(600);
  const tiles = await page.$$eval('#sheetBody .card[data-b]', (els) => els.map((e) => ({ b: e.dataset.b, bal: e.querySelector('.bal')?.textContent, title: e.title })));
  const groups = await page.$$eval('#sheetBody .bgroup b', (els) => els.map((e) => e.textContent));
  for (const [m, n] of dug.bal) {
    const tile = tiles.find((x) => x.b === m);
    assert.ok(tile, `tile for ${m}`);
    assert.ok(/^\d+(\.\d+)?[KMBT]?$/.test(tile.bal || ''), `${m} shows a number: ${tile.bal}`);
    assert.ok(n >= 1, `${m} balance ${n}`);
    assert.ok(/^Dug [\d,]+ in total$/.test(tile.title), `${m} tooltip: ${tile.title}`);
  }
  assert.deepEqual(groups.slice(0, 3), ['Soft', 'Rock', 'Wood']);
  await page.evaluate(() => document.querySelector('#sheetBody .card[data-b]').scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/b7-blocks.png` });
  assert.equal(errors.length, 0, `console errors: ${errors.join(' | ')}`);
  console.log('ok   b7-blocks', JSON.stringify(tiles));
} catch (e) { fail = e; console.log('FAIL b7-blocks:', e.message); }
await browser.close();
server.close();
if (fail) process.exit(1);
