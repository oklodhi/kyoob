// QoL Q17: companion card verbs: "Found" (not yours yet) → "Unlock 💎N" → "Place" (bringing an
// owned companion is free since B1, so Place shows no gem price). The pair card says Place too.
// Acceptance (browser): card states read Found/Unlock/Place; no gem price on Place; no "Bring"
// left in the Companions tab. Also: Place starts placing and costs nothing; phone buttons ≥ 44 px.
// Usage: node test/browser/b7-q17.js   (screenshot to /tmp/engQ/q17.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE, DESKTOP } from './harness.js';

const OUT = '/tmp/engQ';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};

try {
  for (const [dname, dev] of [['phone', PHONE], ['desktop', DESKTOP]]) {
    const { page, errors, ctx } = await open(browser, url + '/', dev);
    out[dname] = await page.evaluate(() => {
      const K = window.__kyoob, s = K.state, P = s.persist, L = s.level;
      K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000);
      // Three companions, one per state: found (locked), owned (not on the planet), on the planet. Plus the pair.
      const [a, b, c] = [3, 5, 7];
      for (const i of [a, b, c]) { P.discovered[i] = 1; P.discoveredAt[i] = 1 + i; }
      delete P.unlocked[a]; P.unlocked[b] = true; P.unlocked[c] = true;
      delete L.deployed[a]; delete L.deployed[b]; L.deployed[c] = { variant: 0, cell: -1 };
      P.special.pair = 1; L.pair = null;
      P.gems = 1000;
      K.ui.openSheet('disc'); K.ui.tab = 'comp'; K.ui.renderSheet();
      const card = (i) => document.querySelector(`#sheetBody .card[data-sp="${i}"]`);
      const btn = (el) => el && el.querySelector('button');
      const info = (el) => ({ state: el.querySelector('.cstate') ? el.querySelector('.cstate').textContent : '', btn: btn(el).textContent.trim(), gem: !!btn(el).querySelector('.gi, svg'), disabled: btn(el).disabled });
      const pair = document.querySelector('#sheetBody .card.special');
      return { a: info(card(a)), b: info(card(b)), c: info(card(c)), pair: info(pair), body: document.getElementById('sheetBody').innerText, ids: [a, b, c] };
    });
    const r = out[dname];
    assert.equal(r.a.state, 'Found', 'not yours yet: Found');
    assert.match(r.a.btn, /^Unlock \d+$/, `Unlock 💎N: "${r.a.btn}"`);
    assert.ok(r.a.gem, 'Unlock shows the gem icon');
    assert.match(r.b.btn, /^Place(\+\d+%)?$/, `owned: Place (the buff in small print only): "${r.b.btn}"`);
    assert.ok(!r.b.gem && !r.b.disabled, 'Place: no gem price, enabled');
    assert.equal(r.b.state, '', 'owned: no Found label');
    assert.equal(r.c.btn, 'On planet', 'on the planet');
    assert.equal(r.pair.btn, 'Place', 'pair: Place');
    assert.ok(!r.pair.gem, 'pair: no gem price');
    assert.ok(!/\bBring\b/i.test(r.body), `no "Bring" in the Companions tab: ${r.body.replace(/\n/g, ' | ')}`);
    if (dname === 'phone') {
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${OUT}/q17.png` });
      // Q9: every enabled button in the tab has a hit area of at least 44 × 44 px (the ::before may
      // grow it): the points 21.9 px from its center in each direction still land on it.
      const small = await page.evaluate(() => [...document.querySelectorAll('#sheetBody .card button:not([disabled])')].filter((b) => {
        b.scrollIntoView({ block: 'center' });
        const r = b.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height / 2;
        return ![[0, 0], [-21.9, 0], [21.9, 0], [0, -21.9], [0, 21.9]].every(([dx, dy]) => document.elementFromPoint(cx + dx, cy + dy)?.closest('button') === b);
      }).map((b) => b.textContent.trim()));
      assert.deepEqual(small, [], 'hit areas ≥ 44 px');
    }
    // Place starts placing and costs nothing; the place bar says place.
    const gems0 = await page.evaluate(() => window.__kyoob.state.persist.gems);
    await page.locator(`#sheetBody .card[data-sp="${r.ids[1]}"] button`).evaluate((b) => b.click());
    await page.waitForTimeout(300);
    out[`${dname}Bar`] = await page.evaluate(() => ({ shown: !document.getElementById('placing').hidden, text: document.getElementById('placeText').textContent, gems: window.__kyoob.state.persist.gems }));
    assert.ok(out[`${dname}Bar`].shown, 'placing started');
    assert.match(out[`${dname}Bar`].text, dname === 'phone' ? /^Tap the planet to place / : /^Click the planet to place /, 'place bar wording');
    assert.equal(out[`${dname}Bar`].gems, gems0, 'Place costs no gems');
    // The unlock toast names the Place button.
    out[`${dname}Unlock`] = await page.evaluate(async (a) => {
      const K = window.__kyoob;
      document.querySelectorAll('#toasts .toast').forEach((t) => t.remove());
      K.ui.h.cancelPlace && K.ui.h.cancelPlace();
      K.ui.openSheet('disc'); K.ui.tab = 'comp'; K.ui.renderSheet();
      document.querySelector(`#sheetBody [data-act="unlock"][data-k="${a}"]`).click();
      await new Promise((ok) => setTimeout(ok, 600));
      return document.getElementById('toasts').innerText;
    }, r.ids[0]);
    assert.match(out[`${dname}Unlock`], dname === 'phone' ? /Tap Place to add them to the planet/ : /Click Place to add them to the planet/, 'unlock toast names Place');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
} catch (e) { fail = e; }
console.log(JSON.stringify(out, (k, v) => (k === 'body' ? undefined : v), 1));
await browser.close();
server.close();
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('ok q17');
