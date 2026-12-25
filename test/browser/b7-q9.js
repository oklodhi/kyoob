// QoL Q9 (Engineer B): touch targets of at least 44 x 44 px on the phone.
// The hit box of a control is measured as the page hits it: from the control's center, the exact
// distance (to 1/16 px) in each direction over which document.elementFromPoint still lands on it
// (an invisible ::before counts, padding counts). Checked in every state with controls: the top
// bar and dock, each sheet (Crew, Tools with the Q5 hint, Settings, Discovery's tabs with Claim,
// Claim all, Unlock, Bring), located notices (Watch, x), the world-end prompt, the place bar.
// Each control is first scrolled to the middle of its sheet (so the sheet's edge does not cut
// it), animations are let finish, then: every hit box >= 44 x 44, and no two hit boxes overlap.
// Usage: node test/browser/b7-q9.js
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = { small: [], overlap: [], counted: 0 };

const measure = (page, where) => page.evaluate(async (where) => {
  const settle = async () => {
    for (let i = 0; i < 100; i++) {
      if (!document.getAnimations().some((a) => a.playState === 'running' && a.effect && a.effect.getTiming().iterations !== Infinity)) return;
      await new Promise((ok) => setTimeout(ok, 50));
    }
  };
  const SEL = 'button, [role="button"], a[href], input, select';
  const body = document.querySelector('#sheetBody');
  const ctl = (n) => n && n.closest(SEL);
  const els = [...document.querySelectorAll(SEL)].filter((e) => e.getClientRects().length && !e.disabled && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).pointerEvents !== 'none');
  const res = [];
  for (const e of els) {
    const inSheet = body && body.contains(e);
    if (inSheet) { e.scrollIntoView({ block: 'center', inline: 'nearest' }); await settle(); } else await settle();
    const r = e.getBoundingClientRect();
    const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    const own = (x, y) => ctl(document.elementFromPoint(x, y)) === e;
    if (!own(cx, cy)) continue; // covered (another layer is on top): not a target now
    const ext = (dx, dy) => {
      let k = 0; while (k < 90 && own(cx + dx * (k + 1), cy + dy * (k + 1))) k++;
      let a = k, b = k + 1; for (let i = 0; i < 5; i++) { const m = (a + b) / 2; if (own(cx + dx * m, cy + dy * m)) a = m; else b = m; }
      return a;
    };
    const L = ext(-1, 0), R = ext(1, 0), U = ext(0, -1), D = ext(0, 1);
    const off = inSheet ? body.scrollTop : 0; // boxes in the sheet compared in its own (scrolling) space
    res.push({ where, name: `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${[...e.classList].map((c) => '.' + c).join('')}${e.dataset.act ? `[${e.dataset.act}${e.dataset.k !== undefined ? ':' + e.dataset.k : ''}]` : ''} "${(e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 18)}"`,
      group: inSheet ? 'sheet' : 'fixed', w: L + R, h: U + D, box: [cx - L, cy - U + off, cx + R, cy + D + off] });
  }
  return res;
}, where);

function check(list) {
  out.counted += list.length;
  for (const m of list) if (m.w < 44 - 0.07 || m.h < 44 - 0.07) out.small.push(`${m.where}: ${m.name} ${m.w.toFixed(1)}x${m.h.toFixed(1)}`);
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (a.group !== b.group) continue;
    const ix = Math.min(a.box[2], b.box[2]) - Math.max(a.box[0], b.box[0]), iy = Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1]);
    if (ix > 0.5 && iy > 0.5) out.overlap.push(`${a.where}: ${a.name} and ${b.name} (${ix.toFixed(1)} x ${iy.toFixed(1)})`);
  }
}

try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  const K = (f, a) => page.evaluate(f, a);
  await K(() => { const k = window.__kyoob, P = k.state.persist; k.setLastInput(performance.now()); setInterval(() => k.setLastInput(performance.now()), 1000);
    k.S.ACHIEVEMENTS.slice(0, 6).forEach((a, i) => { P.ach[a.id] = 1000 + i; }); P.discovered[0] = 1; P.discovered[1] = 1; P.unlocked[1] = true; P.special.pair = true; });
  check(await measure(page, 'main'));
  for (const sh of ['crew', 'tools', 'settings']) { await K((sh) => window.__kyoob.ui.openSheet(sh), sh); check(await measure(page, sh)); }
  for (const t of ['ach', 'comp', 'blocks']) { await K((t) => { const u = window.__kyoob.ui; u.tab = t; u.openSheet('disc'); }, t); check(await measure(page, `disc:${t}`)); }
  await page.screenshot({ path: `${OUT}/q9-disc.png` });
  await K(() => { const k = window.__kyoob, s = k.state, w = s._w; k.ui.closeSheet(); w.chests[0].found = true; s.events.push({ kind: 'chestFound', cell: w.chests[0].cell, idx: 0 });
    k.ui.showToast('Dragon Visit', 'A dragon flies by', '', { important: true, sticky: true, key: 'rare:dragon', action: 'Watch', fx: {}, onTap: () => {} }); k.drain(); });
  check(await measure(page, 'notices'));
  await page.screenshot({ path: `${OUT}/q9-notices.png` });
  await K(() => window.__kyoob.ui.h.placeMode('crew', 0));
  check(await measure(page, 'place bar'));
  await K(() => { const k = window.__kyoob; k.ui.h.cancelPlace(); k.S.devDigTo(k.state, 0.9); k.drain(); });
  await page.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: 10000 });
  check(await measure(page, 'world end'));
  await page.screenshot({ path: `${OUT}/q9-modal.png` });
  out.errors = errors;
  assert.deepEqual(errors, []);
  await ctx.close();
  assert.ok(out.counted > 60, `controls measured: ${out.counted}`);
  assert.deepEqual(out.small, [], 'every hit box is at least 44 x 44');
  assert.deepEqual(out.overlap, [], 'no two hit boxes overlap');
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
