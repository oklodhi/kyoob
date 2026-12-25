// QoL Q10 (Engineer B): a tool upgrade shows a toast with the tool and both multipliers.
// Acceptance: buy a tier -> within 300 ms a toast "Stoan Pick · ×1 → ×1.4" (the real names and
// multipliers). Also: several tiers in one go (Q11's Upgrade max) give one toast, first to last.
// Usage: node test/browser/b7-q10.js   (screenshot to /tmp/engB/q10.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};
const toasts = (page) => page.evaluate(() => [...document.querySelectorAll('#toasts .toast:not(.out)')].filter((t) => t.offsetParent !== null).map((t) => t.textContent.trim()));

try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  await page.evaluate(() => {
    const K = window.__kyoob;
    K.setLastInput(performance.now());
    K.state.persist.gems = 1000;
    K.ui.openSheet('tools');
    // Times: the buy (the button's click, where the game buys; the software GPU here can hold a
    // touch's click back for a slow frame, which is not the game's time) and the first toast
    // that names a multiplier.
    window.__q10 = { tap: 0, toast: 0, text: '' };
    document.addEventListener('click', (e) => { if (e.target.closest('[data-act="tool"]')) window.__q10.tap = performance.now(); }, true);
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (!window.__q10.toast && n.classList && n.classList.contains('toast') && /×.*→.*×/.test(n.textContent)) { window.__q10.toast = performance.now(); window.__q10.text = n.textContent.trim(); } })
      .observe(document.getElementById('toasts'), { childList: true });
  });
  await page.waitForTimeout(500);
  const want = await page.evaluate(() => { const K = window.__kyoob; return { tier: K.state.level.tools[1] }; });
  const [x, y] = await page.evaluate(() => { const r = document.querySelector('.row.tool[data-tool="1"] [data-act="tool"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(400);
  out.one = await page.evaluate(() => ({ ...window.__q10, ms: window.__q10.toast - window.__q10.tap, tier: window.__kyoob.state.level.tools[1] }));
  assert.equal(out.one.tier, want.tier + 1, 'the tap bought a tier');
  assert.ok(out.one.toast > 0, 'a toast came');
  assert.equal(out.one.text, 'Stoan Pick · ×1 → ×1.4', 'names the tool and both multipliers');
  assert.ok(out.one.ms >= 0 && out.one.ms <= 300, `within 300 ms of the tap: ${out.one.ms.toFixed(0)} ms`);
  assert.ok((await toasts(page)).includes('Stoan Pick · ×1 → ×1.4'), 'the toast is on screen (not tucked under the sheet)');
  await page.screenshot({ path: `${OUT}/q10.png` });

  // Two tiers of the shovel in one drain (as Upgrade max will send them): one toast, first to last.
  out.two = await page.evaluate(async () => {
    const K = window.__kyoob, s = K.state;
    s.events.push({ kind: 'tool', cls: 0, tier: 1, gems: 0, blocks: 0, group: 'shovel' }, { kind: 'tool', cls: 0, tier: 2, gems: 0, blocks: 0, group: 'shovel' });
    K.drain();
    await new Promise((ok) => setTimeout(ok, 200));
    return [...document.querySelectorAll('#toasts .toast:not(.out)')].map((t) => t.textContent.trim()).filter((t) => /Shovel/.test(t));
  });
  assert.deepEqual(out.two, ['Copr Shovel · ×1 → ×1.82 upgrades'], `one toast for two tiers: ${out.two}`);
  assert.deepEqual(errors, []);
  await ctx.close();
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
