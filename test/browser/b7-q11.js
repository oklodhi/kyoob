// QoL Q11 (Engineer B): "Upgrade max" per tool buys tier after tier while gems and blocks allow.
// Acceptance: one tap -> the tool at the highest affordable tier. Also: shown only when 2 or more
// tiers are affordable; one Q10 toast with the first and last multiplier; a 44 px hit box on the phone.
// Usage: node test/browser/b7-q11.js   (screenshot to /tmp/engB/q11.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};

try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  // Blocks in every wallet (dig most of the planet), gems for many tiers; toasts of the dig cleared.
  out.setup = await page.evaluate(async () => {
    const K = window.__kyoob, s = K.state;
    K.setLastInput(performance.now());
    K.S.devDigTo(s, 0.6); K.drain();
    s.persist.gems = 1e6;
    if (!document.querySelector('#modal').hidden) K.ui.hideModal();
    await new Promise((ok) => setTimeout(ok, 1500)); // the world-end prompt opens 0.9 s after the event
    K.ui.hideModal();
    document.querySelectorAll('#toasts .toast').forEach((t) => t.remove());
    K.ui.openSheet('tools');
    return [0, 1, 2].map((ci) => ({ tier: s.level.tools[ci], can: K.S.toolTiersAffordable(s, ci) }));
  });
  await page.waitForTimeout(500);
  const shown = await page.evaluate(() => [0, 1, 2].map((ci) => !!document.querySelector(`.row.tool[data-tool="${ci}"] .tmax`)));
  out.shown = shown;
  out.setup.forEach((t, ci) => assert.equal(shown[ci], t.can >= 2, `tool ${ci}: Upgrade max shown iff 2+ tiers affordable (${t.can})`));
  const ci = out.setup.findIndex((t) => t.can >= 2);
  assert.ok(ci >= 0, `some tool can buy 2+ tiers: ${JSON.stringify(out.setup)}`);
  const sel = `.row.tool[data-tool="${ci}"] .tmax`;
  await page.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: 'center' }), sel);
  await page.waitForTimeout(300);
  // The hit box (Q9): from the center, how far up/down/left/right a tap still lands on it.
  out.hit = await page.evaluate((sel) => {
    const e = document.querySelector(sel), r = e.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    const own = (x, y) => document.elementFromPoint(x, y)?.closest('button') === e;
    const ext = (dx, dy) => { let k = 0; while (k < 90 && own(cx + dx * (k + 1), cy + dy * (k + 1))) k++; return k; };
    return { w: ext(-1, 0) + ext(1, 0) + 1, h: ext(0, -1) + ext(0, 1) + 1, label: e.textContent.trim(), from: e.closest('.row').querySelector('.tx b em').textContent.trim() };
  }, sel);
  assert.ok(out.hit.w >= 44 && out.hit.h >= 44, `hit box ${out.hit.w}x${out.hit.h}`);
  await page.screenshot({ path: `${OUT}/q11.png` });
  const [x, y] = await page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, sel);
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(500);
  out.after = await page.evaluate((ci) => {
    const K = window.__kyoob, s = K.state;
    return { tier: s.level.tools[ci], can: K.S.toolTiersAffordable(s, ci), button: !!document.querySelector(`.row.tool[data-tool="${ci}"] .tmax`),
      toasts: [...document.querySelectorAll('#toasts .toast:not(.out)')].map((t) => t.textContent.trim()).filter((t) => /→/.test(t)) };
  }, ci);
  const want = out.setup[ci].tier + out.setup[ci].can;
  assert.equal(out.after.tier, want, 'one tap: the highest affordable tier');
  assert.equal(out.after.can, 0, 'nothing more affordable');
  assert.equal(out.after.button, false, 'the button goes');
  assert.equal(out.after.toasts.length, 1, `one toast: ${out.after.toasts}`);
  const last = out.hit.label.match(/→ (×[\d.]+)$/)[1]; // the button said where it ends: "Upgrade max · N → ×M"
  assert.ok(out.after.toasts[0].includes(` · ${out.hit.from} → ${last}`) && out.after.toasts[0].endsWith(`${out.setup[ci].can} upgrades`), `first and last multiplier: ${out.after.toasts[0]} (from ${out.hit.from} to ${last})`);
  // One tier affordable (gems for one): no Upgrade max, the plain buy button stays.
  out.one = await page.evaluate(async (ci) => {
    const K = window.__kyoob, s = K.state, o = [0, 1, 2].find((c) => c !== ci && K.S.toolTiersAffordable(s, c) >= 2);
    s.persist.gems = K.S.toolCost(s, o).gems;
    K.ui.renderSheet();
    await new Promise((ok) => setTimeout(ok, 200));
    return { can: K.S.toolTiersAffordable(s, o), max: !!document.querySelector(`.row.tool[data-tool="${o}"] .tmax`), buy: !document.querySelector(`.row.tool[data-tool="${o}"] [data-act="tool"]`).disabled };
  }, ci);
  assert.deepEqual(out.one, { can: 1, max: false, buy: true }, 'one affordable tier: no Upgrade max');
  assert.deepEqual(errors, []);
  await ctx.close();
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
