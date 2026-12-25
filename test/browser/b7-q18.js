// QoL Q18: in Crew, a price out of reach says "Need 💠X more" (crew costs shards), and every row
// subtitle fits in 2 lines on the phone ("N on planet · H hits/sec").
// Acceptance (browser phone): an unaffordable row shows "Need"; every row subtitle ≤ 2 lines.
// Also: X is the real gap (price − shards), affordable rows keep the plain price; desktop too;
// the name stays on one line.
// Usage: node test/browser/b7-q18.js   (screenshot to /tmp/engQ/q18.png)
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
  for (const [dname, dev] of [['phone', PHONE], ['desktop', DESKTOP], ['phone360', { ...PHONE, viewport: { width: 360, height: 780 } }]]) {
    const { page, errors, ctx } = await open(browser, url + '/', dev);
    const r = await page.evaluate(async () => {
      const K = window.__kyoob, s = K.state, P = s.persist;
      K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000);
      P.shards = 100; // Villager and Goalem in reach, the rest not
      K.ui.openSheet('crew'); K.ui.renderSheet();
      await new Promise((ok) => setTimeout(ok, 600));
      const lines = (el) => { const lh = parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.2; return Math.round(el.getBoundingClientRect().height / lh); };
      return [...document.querySelectorAll('#sheetBody .row')].map((row, k) => {
        const b = row.querySelector('button'), sub = row.querySelector('.tx span'), name = row.querySelector('.tx b');
        return { k, btn: [...b.childNodes].map((n) => n.textContent.trim()).filter(Boolean).join(' '), disabled: b.disabled, gem: !!b.querySelector('svg'), sub: sub.textContent, subLines: lines(sub), nameLines: lines(name), cost: K.S.crewCost(s, k), shards: P.shards };
      });
    });
    out[dname] = r;
    if (dname === 'phone') await page.screenshot({ path: `${OUT}/q18.png` });
    assert.equal(r.length, 8, 'eight crew rows');
    for (const x of r) {
      assert.ok(x.subLines <= 2, `${dname} row ${x.k}: subtitle ${x.subLines} lines "${x.sub}"`);
      assert.equal(x.nameLines, 1, `${dname} row ${x.k}: name on one line`);
      assert.match(x.sub, /^\d+ on planet · \d+ hits?\/sec$/, `${dname} row ${x.k}: subtitle keeps count and speed`);
      assert.ok(x.gem, `${dname} row ${x.k}: shard icon on the button`);
      if (x.cost > x.shards) {
        assert.ok(x.disabled, `${dname} row ${x.k}: disabled`);
        assert.match(x.btn, /^Need \S+ more$/, `${dname} row ${x.k}: "${x.btn}"`);
        // The number is the real gap (shown short: 9.5K).
        const m = x.btn.match(/([\d.]+)([KMBT]?)/), shown = +m[1] * ({ '': 1, K: 1e3, M: 1e6, B: 1e9, T: 1e12 })[m[2]], gap = x.cost - x.shards;
        assert.ok(Math.abs(shown - gap) <= Math.max(1, gap * 0.05), `${dname} row ${x.k}: gap ${gap}, shown "${x.btn}"`);
      } else {
        assert.ok(!x.disabled && /^\d/.test(x.btn), `${dname} row ${x.k}: affordable keeps the price "${x.btn}"`);
      }
    }
    assert.ok(r.some((x) => /^Need/.test(x.btn)), `${dname}: an unaffordable row shows Need`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
} catch (e) { fail = e; }
console.log(JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.map((x) => `${x.btn} | ${x.sub} (${x.subLines})`)])), null, 1));
await browser.close();
server.close();
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('ok q18');
