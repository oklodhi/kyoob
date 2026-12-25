// QoL Q4 (Engineer B): located notices of one kind group into one card, and no notice covers an
// open sheet or the world-end prompt.
// Acceptance: 4 chest notices + open Discovery -> 1 grouped card, none overlaps the sheet header or
// the modal (bounding boxes).
// Also: a tap on the card goes to the oldest chest (its own chest, T2) and the count goes down; an
// opened chest leaves the card; located notices come back when the sheet / prompt closes; X1: the
// card counts as one of the 3 located notices, and a 4th sends it (each chest) to Waiting.
// Usage: node test/browser/b7-q4.js   (screenshots to /tmp/engB/q4*.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};

// Every visible toast's box against a layer's box: the overlaps (area > 0) by toast text.
const overlaps = (page, layerSel) => page.evaluate((sel) => {
  const L = document.querySelector(sel).getBoundingClientRect();
  const hit = [];
  for (const t of document.querySelectorAll('#toasts .toast')) {
    if (t.offsetParent === null) continue;
    const r = t.getBoundingClientRect();
    if (r.width && r.height && r.left < L.right && r.right > L.left && r.top < L.bottom && r.bottom > L.top) hit.push(`${t.textContent.trim().slice(0, 30)} [${Math.round(r.top)}..${Math.round(r.bottom)}] vs ${sel} [${Math.round(L.top)}..${Math.round(L.bottom)}]`);
  }
  return hit;
}, layerSel);
const cards = (page) => page.evaluate(() => [...document.querySelectorAll('#toasts .toast.sticky:not(.out)')].map((t) => ({ key: t.dataset.key, keys: t.dataset.keys || '', count: t.dataset.count || '1', text: t.textContent.replace(/\s+/g, ' ').trim(), shown: t.offsetParent !== null })));
const center = (page, sel) => page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.x + 30, r.y + r.height / 2]; }, sel);
const plainToasts = (page, n, tag) => page.evaluate(([n, tag]) => { for (let i = 0; i < n; i++) window.__kyoob.ui.showToast(`${tag} ${i}`, 'A plain toast'); }, [n, tag]);

try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  // Four chests found, in this order (the sim's event, as main.js shows it).
  out.chests = await page.evaluate(() => {
    const K = window.__kyoob, s = K.state, w = s._w;
    K.ui.clearStickyToasts();
    const idx = w.chests.map((c, i) => i).filter((i) => !w.chests[i].opened).slice(0, 4);
    for (const i of idx) { w.chests[i].found = true; s.events.push({ kind: 'chestFound', cell: w.chests[i].cell, idx: i }); K.drain(); }
    K.setLastInput(performance.now());
    return idx.map((i) => ({ idx: i, cell: w.chests[i].cell }));
  });
  assert.equal(out.chests.length, 4);
  await page.waitForTimeout(500);
  let c = await cards(page);
  out.grouped = c;
  assert.equal(c.length, 1, `one grouped card: ${JSON.stringify(c)}`);
  assert.match(c[0].text, /^4 chests waiting ?Tap to go to the first one/, 'card text');
  assert.equal(c[0].keys, out.chests.map((x) => `chest${x.idx}`).join(' '), 'members in the order found');
  assert.equal(c[0].key, `chest${out.chests[0].idx}`, 'the card points at the oldest chest');
  await page.screenshot({ path: `${OUT}/q4-group.png` });

  // ---------- Open Discovery: nothing over the sheet; located notices hide, plain ones fit ----------
  await plainToasts(page, 3, 'Before');
  await page.touchscreen.tap(...(await center(page, '#dDisc')));
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__kyoob.pauseRender(true)); // a fast screenshot, while the plain toasts still show
  await plainToasts(page, 4, 'During');
  await page.waitForTimeout(300);
  out.sheet = { header: await overlaps(page, '#sheet header'), sheet: await overlaps(page, '#sheet'), cards: await cards(page), plain: await page.evaluate(() => [...document.querySelectorAll('#toasts .toast:not(.sticky)')].filter((t) => t.offsetParent !== null).length) };
  await page.screenshot({ path: `${OUT}/q4.png` });
  await page.evaluate(() => window.__kyoob.pauseRender(false));
  assert.ok(out.sheet.plain >= 1, 'plain toasts that fit still show above the sheet (the check is not empty)');
  assert.deepEqual(out.sheet.header, [], 'no notice over the sheet header');
  assert.deepEqual(out.sheet.sheet, [], 'no notice over the sheet');
  assert.equal(out.sheet.cards.length, 1, 'still one grouped card');
  assert.equal(out.sheet.cards[0].shown, false, 'the located card waits while the sheet is open');
  await page.touchscreen.tap(...(await center(page, '#sheetClose')));
  await page.waitForTimeout(400);
  c = await cards(page);
  assert.equal(c.length === 1 && c[0].shown, true, 'the card comes back after the sheet closes');

  // ---------- A tap goes to the oldest chest; the count goes down ----------
  await page.evaluate(() => document.querySelectorAll('#toasts .toast:not(.sticky)').forEach((t) => t.remove())); // plain toasts would move the card
  await page.waitForTimeout(200);
  await page.touchscreen.tap(...(await center(page, '#toasts .toast.sticky')));
  await page.waitForTimeout(400);
  out.tap1 = { marker: await page.evaluate(() => window.__kyoob.life.marker && window.__kyoob.life.marker.cell), cards: await cards(page) };
  assert.equal(out.tap1.marker, out.chests[0].cell, 'marked the oldest chest (its own chest)');
  assert.equal(out.tap1.cards.length, 1);
  assert.equal(out.tap1.cards[0].count, '3');
  assert.match(out.tap1.cards[0].text, /^3 chests waiting/);
  assert.equal(out.tap1.cards[0].key, `chest${out.chests[1].idx}`);
  // The next oldest is opened another way: it leaves the card, the next tap goes to the third.
  await page.evaluate((i) => { window.__kyoob.state._w.chests[i].opened = true; }, out.chests[1].idx);
  await page.waitForFunction(() => document.querySelector('#toasts .toast.sticky:not(.out)')?.dataset.count === '2', null, { timeout: 8000 }).catch(() => {}); // the HUD update (4 times a second of game time)
  out.pruned = await cards(page);
  assert.equal(out.pruned[0].count, '2', 'an opened chest leaves the card');
  assert.equal(out.pruned[0].key, `chest${out.chests[2].idx}`);
  await page.waitForFunction(() => !window.__kyoob.renderer._focus, null, { timeout: 8000 });
  await page.touchscreen.tap(...(await center(page, '#toasts .toast.sticky')));
  await page.waitForTimeout(400);
  out.tap2 = { marker: await page.evaluate(() => window.__kyoob.life.marker && window.__kyoob.life.marker.cell), cards: await cards(page) };
  assert.equal(out.tap2.marker, out.chests[2].cell, 'the second tap goes to the third chest');
  assert.equal(out.tap2.cards[0].text.startsWith('A chest!'), true, 'one left: the card reads as a single notice');

  // ---------- X1: the card is one of 3 located notices; a 4th sends it to Waiting ----------
  await page.evaluate(() => {
    const ui = window.__kyoob.ui;
    for (const id of ['dragon', 'wanderer', 'stars']) ui.showToast(id, 'A scene', '', { important: true, sticky: true, key: `rare:${id}`, action: 'Watch', fx: { id }, onTap: () => {} });
  });
  await page.waitForTimeout(500);
  out.x1 = { cards: (await cards(page)).map((x) => x.key), missed: await page.evaluate(() => (window.__kyoob.ui.missed || []).map((m) => m.key)) };
  assert.deepEqual(out.x1.cards, ['rare:dragon', 'rare:wanderer', 'rare:stars'], 'three located notices');
  assert.deepEqual(out.x1.missed, [`chest${out.chests[3].idx}`], 'the chest card went to Waiting with its chest');

  // ---------- The world-end prompt: nothing over its box ----------
  await page.evaluate(() => { const K = window.__kyoob; K.S.devDigTo(K.state, 0.9); K.drain(); });
  await page.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: 10000 });
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__kyoob.pauseRender(true));
  await plainToasts(page, 4, 'Modal');
  await page.waitForTimeout(300);
  out.modal = await overlaps(page, '#modalBox');
  out.modalPlain = await page.evaluate(() => [...document.querySelectorAll('#toasts .toast:not(.sticky)')].filter((t) => t.offsetParent !== null).length);
  await page.screenshot({ path: `${OUT}/q4-modal.png` });
  await page.evaluate(() => window.__kyoob.pauseRender(false));
  assert.deepEqual(out.modal, [], 'no notice over the world-end prompt');
  assert.ok(out.modalPlain >= 1, `a plain toast shows above the prompt (the check is not empty): ${out.modalPlain}`);
  assert.equal((await cards(page)).some((x) => x.shown), false, 'located notices wait while the prompt is open');
  await page.touchscreen.tap(...(await center(page, '[data-act="stay"]')));
  await page.waitForTimeout(400);
  assert.equal((await cards(page)).every((x) => x.shown), true, 'located notices come back after the prompt closes');
  assert.deepEqual(errors, []);
  await ctx.close();
  // ---------- Landscape, Discovery open: important toasts with no room wait, then show ----------
  {
    const { page, errors, ctx } = await open(browser, url + '/', { ...PHONE, viewport: { width: 874, height: 402 } });
    await page.evaluate(() => window.__kyoob.ui.openSheet('disc'));
    await page.waitForTimeout(500);
    await page.evaluate(async () => {
      const K = window.__kyoob, s = K.state;
      const P = s.persist; let n = 0; while (K.S.playerLevel(P.lifetimeGems + n) === K.S.playerLevel(P.lifetimeGems)) n++;
      K.S.addGems(s, n); K.drain(); // a real level-up event: an important toast
      await K.catchUp(10800);        // 3 h away: the important Welcome back toast
    });
    // Toasts that come together are spaced out (0.65 s): wait until both are on the page.
    await page.waitForFunction(() => { const tx = [...document.querySelectorAll('#toasts .toast:not(.out)')].map((t) => t.textContent); return tx.some((x) => /^Level \d/.test(x)) && tx.some((x) => /^Welcome back/.test(x)); }, null, { timeout: 10000 }).catch(() => {});
    const find = () => page.evaluate(() => [...document.querySelectorAll('#toasts .toast:not(.out)')].map((t) => ({ text: t.textContent.trim().slice(0, 24), shown: t.offsetParent !== null, imp: !!t.dataset.imp })));
    out.land = { start: await find() };
    const lv = (l) => l.find((x) => /^Level \d/.test(x.text)), wb = (l) => l.find((x) => /^Welcome back/.test(x.text));
    assert.ok(lv(out.land.start) && wb(out.land.start), `both toasts arrived: ${JSON.stringify(out.land.start)}`);
    assert.equal(lv(out.land.start).shown || wb(out.land.start).shown, false, 'no room above the sheet: both wait');
    await page.waitForTimeout(5000); // longer than an important toast's time (3.6 s)
    out.land.later = await find();
    assert.ok(lv(out.land.later) && wb(out.land.later), `both still waiting after 5 s: ${JSON.stringify(out.land.later)}`);
    await page.evaluate(() => window.__kyoob.ui.closeSheet());
    await page.waitForTimeout(400);
    out.land.closed = await find();
    assert.ok(lv(out.land.closed)?.shown && wb(out.land.closed)?.shown, `both show after the sheet closes: ${JSON.stringify(out.land.closed)}`);
    await page.screenshot({ path: `${OUT}/q4-landscape.png` });
    await page.waitForTimeout(5000);
    out.land.end = await find();
    assert.ok(!lv(out.land.end) && !wb(out.land.end), 'then they leave on their own time');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  // ---------- A smaller viewport with Discovery open: toasts refit, none over the sheet ----------
  {
    const { page, errors, ctx } = await open(browser, url + '/', PHONE);
    await page.evaluate(() => { window.__kyoob.ui.openSheet('disc'); window.__kyoob.pauseRender(true); });
    await page.waitForTimeout(500);
    await plainToasts(page, 3, 'Resize');
    await page.waitForTimeout(200);
    const before = await page.evaluate(() => [...document.querySelectorAll('#toasts .toast:not(.sticky)')].filter((t) => t.offsetParent !== null).length);
    await page.setViewportSize({ width: 402, height: 560 });
    await page.waitForTimeout(400);
    out.resize = { before, overlap: await overlaps(page, '#sheet'), shown: await page.evaluate(() => [...document.querySelectorAll('#toasts .toast:not(.sticky)')].filter((t) => t.offsetParent !== null).length) };
    assert.ok(before >= 2, `toasts showed before the resize: ${before}`);
    assert.deepEqual(out.resize.overlap, [], 'no toast over the sheet after the resize');
    assert.ok(out.resize.shown < before, 'some toasts tucked away for the smaller space');
    await page.setViewportSize(PHONE.viewport);
    await page.waitForTimeout(400);
    out.resize.back = await page.evaluate(() => [...document.querySelectorAll('#toasts .toast:not(.sticky)')].filter((t) => t.offsetParent !== null).length);
    assert.deepEqual(await overlaps(page, '#sheet'), []);
    assert.equal(out.resize.back, before, 'they show again when the space comes back');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
