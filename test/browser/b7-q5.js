// QoL Q5 (Engineer B): Tools says "Claim 💎N in Discovery" when unclaimed gems cover the missing gems.
// Acceptance: fresh run, 0 gems (2 before E2.3), 9 unclaimed -> Tools row shows the hint; a tap opens Discovery >
// Achievements. Also: Claim all is on screen there; with too few unclaimed gems the old text stays.
// Usage: node test/browser/b7-q5.js   (screenshot to /tmp/engB/q5.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};

// Earn the n achievements with the most gems (or, with small, the n with the fewest), unclaimed.
// E2.3: tier 1 can cost 1–3 gems by the tool's share of the planet, so the default is 0 gems (the
// minimum price is 1): every tool is short of gems.
const setup = (page, n, small, gems = 0, tier = 0) => page.evaluate(([n, small, gems, tier]) => {
  const K = window.__kyoob, s = K.state, P = s.persist;
  for (let ci = 0; ci < 3; ci++) s.level.tools[ci] = tier;
  for (const id of Object.keys(P.ach)) P.claimed[id] = true; // the run's own: claimed
  const pool = K.S.ACHIEVEMENTS.filter((a) => !P.ach[a.id] && !/^(gems|level)-/.test(a.id) && a.id !== 'complete').sort((a, b) => small ? a.gems - b.gems : b.gems - a.gems).slice(0, n);
  pool.forEach((a, i) => { P.ach[a.id] = 1000 + i; });
  P.gems = gems;
  K.setLastInput(performance.now());
  const need = [0, 1, 2].map((ci) => Math.max(0, K.S.toolCost(s, ci).gems - P.gems));
  return { sum: pool.reduce((t, a) => t + a.gems, 0), need, n: pool.length };
}, [n, small, gems, tier]);
const rows = (page) => page.evaluate(() => [...document.querySelectorAll('.row.tool')].map((r) => ({ need: r.querySelector('.tneed')?.textContent.trim(), hint: !!r.querySelector('.tclaim'), h: r.querySelector('.tclaim')?.getBoundingClientRect().height || 0 })));
const tapSel = async (page, sel) => {
  const [x, y] = await page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, sel);
  const hit = await page.evaluate(([x, y, sel]) => !!document.elementFromPoint(x, y)?.closest(sel), [x, y, sel]);
  assert.ok(hit, `${sel} is not covered`);
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(500);
};

try {
  // ---------- Enough unclaimed gems: the hint, and its tap ----------
  {
    const { page, errors, ctx } = await open(browser, url + '/', PHONE);
    out.enough = await setup(page, 9, false);
    assert.equal(out.enough.n, 9);
    await page.evaluate(() => window.__kyoob.ui.openSheet('tools'));
    await page.waitForTimeout(500);
    out.rows = await rows(page);
    const covered = out.enough.need.map((g) => g > 0 && out.enough.sum >= g);
    assert.ok(covered.some(Boolean), `the 9 unclaimed (${out.enough.sum}) cover a tool's missing gems ${out.enough.need}`);
    out.rows.forEach((r, ci) => {
      assert.equal(r.hint, covered[ci], `tool ${ci}: hint ${r.hint}, want ${covered[ci]} (${r.need})`);
      if (covered[ci]) assert.match(r.need, new RegExp(`Claim ${out.enough.sum} in Discovery$`), `tool ${ci} text`);
    });
    await page.screenshot({ path: `${OUT}/q5.png` });
    await tapSel(page, '.row.tool .tclaim');
    out.after = await page.evaluate(() => {
      const b = document.querySelector('.claimall'), r = b && b.getBoundingClientRect();
      return { title: document.querySelector('#sheetTitle').textContent, tab: document.querySelector('.tabs .on')?.dataset.k, claimAll: !!b && !b.hidden && r.top >= 0 && r.bottom <= innerHeight, label: b && b.textContent, top: document.querySelector('#sheetBody').scrollTop };
    });
    assert.deepEqual({ title: out.after.title, tab: out.after.tab, claimAll: out.after.claimAll, top: out.after.top }, { title: 'Discovery', tab: 'ach', claimAll: true, top: 0 }, `Discovery > Achievements with Claim all on screen: ${JSON.stringify(out.after)}`);
    assert.equal(out.after.label, `Claim all · ${out.enough.sum}`, 'the same gems as the hint');
    await page.screenshot({ path: `${OUT}/q5-disc.png` });
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  // ---------- Too few unclaimed gems: the old text ----------
  {
    const { page, errors, ctx } = await open(browser, url + '/', PHONE);
    // 0 gems and every tool at tier 1: the smallest reward (2) does not cover tier 2 of the planet's
    // main tool. E2.3: a small-share tool can cost 1–2 gems; there the hint is right, so each row
    // is checked against its own price.
    out.few = await setup(page, 1, true, 0, 1);
    await page.evaluate(() => window.__kyoob.ui.openSheet('tools'));
    await page.waitForTimeout(500);
    out.fewRows = await rows(page);
    assert.ok(out.few.need.some((g) => g > out.few.sum), `setup: ${out.few.sum} leaves a tool short (${out.few.need})`);
    out.fewRows.forEach((r, ci) => {
      const g = out.few.need[ci], covered = g > 0 && out.few.sum >= g;
      assert.equal(r.hint, covered, `tool ${ci}: hint ${r.hint}, want ${covered} (${r.need})`);
      if (g > 0 && !covered) assert.match(r.need, new RegExp(`${g} more gems?$`), `tool ${ci}: the old text (${r.need})`);
    });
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
