// QoL Q19: the level-up toast names what the level gives, from the real data. A level gives the
// level achievements (ACH_TIERS.level, claimed in Discovery) and nothing else, so the toast names the
// one it opens ("Opens Rising Star · 💎N in Discovery") or the next one ("Next: … at level N").
// The Claim all summary (Q1) and the arrival card (Q12/Q13) add the opened achievement to "· Level N".
// Acceptance: level up → the toast text includes the unlocked thing.
// Usage: node test/browser/b7-q19.js   (screenshot to /tmp/engQ/q19.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engQ';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};

// Lifetime gems just under level n (so +1 gem reaches it).
const setup = (page) => page.evaluate(() => {
  const K = window.__kyoob;
  K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000);
  window.__shown = [];
  const show = K.ui.showToast.bind(K.ui);
  K.ui.showToast = (title, sub, icon, opts) => { window.__shown.push({ title, sub: sub || '' }); return show(title, sub, icon, opts); };
  window.__under = (n) => { let g = 0; while (K.S.playerLevel(g + 1) < n) g++; return g; };
  window.__data = (from, to) => K.S.levelRewards(from, to);
});

try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  await setup(page);
  // 1) Reaching the first level tier: the toast names that achievement and its gems (from the data).
  out.tier = await page.evaluate(async () => {
    const K = window.__kyoob, s = K.state, P = s.persist, at = K.S.levelRewards(0, 99).got[0].at;
    P.lifetimeGems = window.__under(at); window.__shown.length = 0;
    document.querySelectorAll('#toasts .toast').forEach((t) => t.remove());
    K.S.addGems(s, 1); K.drain();
    for (let i = 0; i < 60 && !window.__shown.some((x) => /^Level /.test(x.title)); i++) await new Promise((ok) => setTimeout(ok, 100));
    return { toast: window.__shown.find((x) => /^Level /.test(x.title)), data: window.__data(at - 1, at), at };
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/q19.png` });
  const g = out.tier.data.got[0];
  assert.equal(out.tier.toast.title, `Level ${out.tier.at}`);
  assert.equal(out.tier.toast.sub, `Opens ${g.name} · 💎${g.gems} in Discovery`, 'names the achievement it opens');
  assert.ok(!/collection grows/i.test(out.tier.toast.sub), 'not the old empty line');
  // 2) A level between tiers: names the next tier and its level.
  out.between = await page.evaluate(async () => {
    const K = window.__kyoob, s = K.state, P = s.persist, at = K.S.levelRewards(0, 99).got[0].at + 1;
    P.lifetimeGems = window.__under(at); window.__shown.length = 0;
    await new Promise((ok) => setTimeout(ok, 1500));
    window.__shown.length = 0;
    K.S.addGems(s, 1); K.drain();
    for (let i = 0; i < 60 && !window.__shown.some((x) => /^Level /.test(x.title)); i++) await new Promise((ok) => setTimeout(ok, 100));
    return { toast: window.__shown.find((x) => /^Level /.test(x.title)), data: window.__data(at - 1, at), at };
  });
  const n = out.between.data.next;
  assert.equal(out.between.toast.sub, `Next: ${n.name} at level ${n.at} · 💎${n.gems}`, 'names the next level achievement');
  assert.deepEqual(errors, []);
  await ctx.close();

  // 3) Claim all crosses the first tier: the summary names it after "Level N".
  {
    const { page, errors, ctx } = await open(browser, url + '/', PHONE);
    await setup(page);
    out.claimAll = await page.evaluate(async () => {
      const K = window.__kyoob, s = K.state, P = s.persist, at = K.S.levelRewards(0, 99).got[0].at;
      P.lifetimeGems = window.__under(at);
      const from = K.S.playerLevel(P.lifetimeGems);
      // Earned, unclaimed achievements worth enough gems to cross the tier.
      let sum = 0; for (const a of K.S.ACHIEVEMENTS) { if (sum > 40) break; if (a.id.startsWith('level-') || P.claimed[a.id]) continue; P.ach[a.id] = 1; sum += a.gems; }
      document.querySelectorAll('#toasts .toast').forEach((t) => t.remove());
      window.__shown.length = 0;
      K.ui.h.claimAll();
      await new Promise((ok) => setTimeout(ok, 400));
      const to = K.S.playerLevel(P.lifetimeGems);
      return { first: window.__shown[0] && window.__shown[0].title, from, to, data: window.__data(from, to) };
    });
    const c = out.claimAll;
    assert.ok(c.to >= c.data.got[0].at, `crossed the tier: ${JSON.stringify(c)}`);
    assert.match(c.first, new RegExp(`· Level ${c.to}: ${c.data.got.map((x) => x.name).join(', ')}$`), `Claim all names it: "${c.first}"`);
    assert.ok(c.first.length <= 60, `short line: ${c.first.length}`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
} catch (e) { fail = e; }
console.log(JSON.stringify(out, null, 1));
await browser.close();
server.close();
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('ok q19');
