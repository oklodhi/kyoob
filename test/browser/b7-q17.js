// QoL Q17 / R1: companion card verbs: Found → "Place 💎N". A found companion is owned at once (no
// unlock step); Place shows the per-planet fee and is disabled when the gems are short. The pair
// card says Place with no price (the pair has no fee).
// Acceptance (browser): no Unlock button; Place shows the fee; no "Bring" left in the Companions tab;
// a placed companion shows "On planet" and a free Move; from 75% dug Place says "No gift this planet".
// Also: Place starts placing (the fee is paid when it lands); phone buttons ≥ 44 px.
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
      // Three companions: found before R1 (no unlocked flag), found (not on the planet), on the planet. Plus the pair.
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
      const res = { a: info(card(a)), b: info(card(b)), c: info(card(c)), pair: info(pair), body: document.getElementById('sheetBody').innerText, ids: [a, b, c], fee: K.S.companionDeployCost(b, s.world) };
      // R1: short of the fee → Place is disabled and says how many gems are missing.
      P.gems = res.fee - 1; K.ui.renderSheet();
      res.short = { ...info(card(b)), label: btn(card(b)).getAttribute('aria-label') || '' };
      P.gems = 1000; K.ui.renderSheet();
      res.giftNote = card(b).innerText.includes('No gift this planet');
      // QA: from 75% dug, Place says the companion earns no gift on this planet.
      K.S.devDigTo(s, 0.8); K.ui.renderSheet();
      res.lateNote = card(b).innerText.includes('No gift this planet');
      res.lateBtn = info(card(b));
      return res;
    });
    const r = out[dname];
    assert.match(r.a.btn, /^Place \d+(\+\d+%)?$/, `found before R1: Place 💎N, no Unlock: "${r.a.btn}"`);
    assert.ok(r.a.gem && !r.a.disabled, 'Place shows the gem fee');
    assert.ok(!/\bUnlock\b/.test(r.body), 'no Unlock step left');
    assert.match(r.b.btn, new RegExp(`^Place ${r.fee}(\\+\\d+%)?$`), `owned: Place 💎N (the buff in small print only): "${r.b.btn}"`);
    assert.ok(r.b.gem && !r.b.disabled, 'Place: gem fee shown, enabled');
    assert.ok(r.short.disabled && r.short.gem, `Place disabled when short: ${JSON.stringify(r.short)}`);
    assert.match(r.short.label, /need 1 more/, 'says how many gems are missing');
    assert.equal(r.b.state, '', 'owned: no Found label');
    assert.equal(r.c.state, 'On planet', 'on the planet');
    assert.ok(r.c.btn === 'Move' && !r.c.disabled, `on the planet: Move (free): ${JSON.stringify(r.c)}`);
    assert.ok(!r.giftNote, 'before 75%: no "No gift" note');
    assert.ok(r.lateNote && /^Place \d+/.test(r.lateBtn.btn), `from 75%: "No gift this planet" under Place: ${JSON.stringify(r.lateBtn)}`);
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
    // Place starts placing (the fee is paid when it lands); the place bar says place.
    const gems0 = await page.evaluate(() => window.__kyoob.state.persist.gems);
    await page.locator(`#sheetBody .card[data-sp="${r.ids[1]}"] button`).evaluate((b) => b.click());
    await page.waitForTimeout(300);
    out[`${dname}Bar`] = await page.evaluate(() => ({ shown: !document.getElementById('placing').hidden, text: document.getElementById('placeText').textContent, gems: window.__kyoob.state.persist.gems }));
    assert.ok(out[`${dname}Bar`].shown, 'placing started');
    assert.match(out[`${dname}Bar`].text, dname === 'phone' ? /^Tap the planet to place / : /^Click the planet to place /, 'place bar wording');
    assert.equal(out[`${dname}Bar`].gems, gems0, 'starting to place costs no gems yet');
    // QA: Move starts a free move; the place bar says move.
    out[`${dname}Move`] = await page.evaluate((c) => {
      const K = window.__kyoob;
      K.ui.openSheet('disc'); K.ui.tab = 'comp'; K.ui.renderSheet();
      document.querySelector(`#sheetBody [data-act="move"][data-k="${c}"]`).click();
      const r = { shown: !document.getElementById('placing').hidden, text: document.getElementById('placeText').textContent };
      K.ui.h.cancelPlace();
      return r;
    }, r.ids[2]);
    assert.ok(out[`${dname}Move`].shown, 'move started');
    assert.match(out[`${dname}Move`].text, dname === 'phone' ? /^Tap the planet to move .+ \(free\)$/ : /^Click the planet to move .+ \(free\)$/, 'move bar wording');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
} catch (e) { fail = e; }
console.log(JSON.stringify(out, (k, v) => (k === 'body' ? undefined : v), 1));
await browser.close();
server.close();
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('ok q17');
