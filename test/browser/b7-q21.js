// QoL Q21: the 4 Discovery tabs fit on a phone. The labels are short ("Awards", "Friends", "Blocks",
// "Waiting"; the same with 3 tabs) and each badge sits in line after its label.
// Acceptance (browser phone): no tab label overlaps its neighbor or its badge. Also: no label is
// cut (ellipsis), every badge stays inside its own tab, the hit areas stay ≥ 44 px (Q9), the full
// names stay as the accessible names; checked at 402 px and 360 px, with 4 tabs and with 3.
// Usage: node test/browser/b7-q21.js   (screenshots to /tmp/engQ/q21-*.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engQ';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};

const measure = (page, wait) => page.evaluate(async (wait) => {
  const K = window.__kyoob, s = K.state, P = s.persist;
  K.setLastInput(performance.now());
  // Badges on every tab, two-digit where possible ("9+"): earned achievements, new companions, new blocks.
  K.S.ACHIEVEMENTS.filter((a) => !P.ach[a.id]).slice(0, 14).forEach((a) => { P.ach[a.id] = 1; });
  for (const i of [1, 2, 3, 4]) { P.discovered[i] = 1; P.discoveredAt[i] = i; }
  for (const m of ['grass', 'dirt', 'stone']) P.blocksFound[m] = P.blocksFound[m] || 1;
  K.ui.missed = wait ? Array.from({ length: 12 }, (_, i) => ({ title: `Notice ${i}`, sub: '', icon: '', opts: {} })) : [];
  K.ui.openSheet('disc'); K.ui.tab = 'comp'; K.ui.renderSheet();
  await new Promise((ok) => setTimeout(ok, 700));
  const box = (r) => ({ l: r.left, r: r.right, t: r.top, b: r.bottom });
  const hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
  const bar = document.querySelector('#sheetBody .tabs');
  const tabs = [...bar.querySelectorAll('button')].map((b) => {
    const tl = b.querySelector('.tl'), dot = b.querySelector('.tabdot');
    const rng = document.createRange(); rng.selectNodeContents(tl);
    const r = b.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    const own = (dx, dy) => document.elementFromPoint(cx + dx, cy + dy)?.closest('button') === b;
    return {
      k: b.dataset.k, label: tl.textContent, aria: b.getAttribute('aria-label'), dot: dot ? dot.textContent : '',
      btn: box(r), text: box(rng.getBoundingClientRect()), badge: dot ? box(dot.getBoundingClientRect()) : null,
      cut: tl.scrollWidth > tl.clientWidth + 0.5,
      hit44: [[0, 0], [0, -21.9], [0, 21.9], [-21.9, 0], [21.9, 0]].every(([dx, dy]) => own(dx, dy)),
    };
  });
  const bad = [];
  tabs.forEach((a, i) => {
    if (a.cut) bad.push(`${a.k}: label cut`);
    if (!a.hit44) bad.push(`${a.k}: hit area under 44 px`);
    if (a.badge && hit(a.text, a.badge)) bad.push(`${a.k}: label overlaps its badge`);
    if (a.text.l < a.btn.l - 0.5 || a.text.r > a.btn.r + 0.5) bad.push(`${a.k}: label outside its tab`);
    if (a.badge && (a.badge.l < a.btn.l - 0.5 || a.badge.r > a.btn.r + 0.5)) bad.push(`${a.k}: badge outside its tab`);
    tabs.forEach((b, j) => {
      if (i === j) return;
      if (hit(a.text, b.text)) bad.push(`${a.k} label overlaps ${b.k} label`);
      if (b.badge && hit(a.text, b.badge)) bad.push(`${a.k} label overlaps ${b.k} badge`);
    });
  });
  const br = bar.getBoundingClientRect();
  if (br.right > innerWidth || br.left < 0) bad.push('the tab bar is wider than the screen');
  K.ui.closeSheet();
  return { tabs: tabs.map((t) => `${t.label}${t.dot ? ' ' + t.dot : ''} [${t.aria}] ${Math.round(t.btn.r - t.btn.l)}px`), bad };
}, wait);

try {
  for (const w of [402, 360]) {
    const { page, errors, ctx } = await open(browser, url + '/', { ...PHONE, viewport: { width: w, height: 800 } });
    for (const wait of [true, false]) {
      const key = `${w}-${wait ? 'four' : 'three'}`;
      out[key] = await measure(page, wait);
      if (wait) {
        await page.evaluate(() => { const K = window.__kyoob; K.ui.openSheet('disc'); K.ui.tab = 'comp'; K.ui.renderSheet(); });
        await page.waitForTimeout(700);
        await page.evaluate(() => { document.getElementById('sheetBody').scrollTop = 0; });
        await page.waitForTimeout(300);
        const b = await page.locator('#sheetBody .tabs').boundingBox();
        await page.screenshot({ path: `${OUT}/q21-${w}.png`, clip: { x: 0, y: Math.max(0, b.y - 20), width: w, height: b.height + 40 } });
        await page.evaluate(() => window.__kyoob.ui.closeSheet());
      }
      assert.deepEqual(out[key].bad, [], `${key}: ${out[key].tabs.join(' | ')}`);
      assert.equal(out[key].tabs.length, wait ? 4 : 3);
    }
    // The full names stay as the accessible names; the four-tab labels are the short ones.
    assert.ok(out[`${w}-four`].tabs[0].startsWith('Awards') && out[`${w}-four`].tabs[0].includes('[Achievements'), out[`${w}-four`].tabs[0]);
    assert.ok(out[`${w}-four`].tabs[1].startsWith('Friends') && out[`${w}-four`].tabs[1].includes('[Companions'), out[`${w}-four`].tabs[1]);
    assert.ok(out[`${w}-three`].tabs[0].startsWith('Awards'), 'the same labels with 3 tabs');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
} catch (e) { fail = e; }
console.log(JSON.stringify(out, null, 1));
await browser.close();
server.close();
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('ok q21');
