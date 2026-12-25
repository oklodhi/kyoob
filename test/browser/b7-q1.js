// QoL Q1 (Engineer B): "Claim all" at the top of Discovery > Achievements.
// Acceptance: 45 unclaimed -> one tap -> 0 Claim buttons, gems += sum of rewards, badge hidden.
// Also: one summary toast "+💎N · K claimed", button >= 44 px tall on the phone, hidden when
// nothing is unclaimed, and on desktop it works from the keyboard (Enter) with focus kept in the sheet.
// Usage: node test/browser/b7-q1.js   (screenshot to /tmp/engB/q1.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE, DESKTOP } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};

// Earn n more achievements (unclaimed). The gem and level tiers are NOT pre-claimed: the claimed
// gems earn them, and Claim all must claim those too (no button or badge comes back).
const earn = (page, n) => page.evaluate((n) => {
  const K = window.__kyoob, P = K.state.persist;
  for (const id of Object.keys(P.ach)) P.claimed[id] = true; // the run's own earned ones: claimed
  K.S.ACHIEVEMENTS.filter((a) => !P.ach[a.id] && a.id !== 'complete').slice(0, n).forEach((a, i) => { P.ach[a.id] = 1000 + i; });
  K.ui.seenItems(K.state); K.ui.markSeen(K.state, 'comp'); K.ui.markSeen(K.state, 'blocks'); // only achievements count
  K.ui.missed = [];
  K.ui.tab = 'ach';
  K.setLastInput(performance.now());
}, n);
const stable = (page, sel) => page.waitForFunction((sel) => {
  const el = document.querySelector(sel);
  if (!el || !el.getClientRects().length) return false;
  return !document.getAnimations().some((a) => a.playState !== 'finished' && a.effect && a.effect.target && a.effect.target.contains(el) && a.effect.getTiming().iterations !== Infinity);
}, sel, { timeout: 10000 });
const dockBadge = (page) => page.evaluate(() => { const d = document.querySelector('#dDisc .dockdot'); return d ? d.textContent : null; });

try {
  // ---------- Phone: the acceptance line, with a real tap ----------
  {
    const { page, errors, ctx } = await open(browser, url + '/', PHONE);
    await earn(page, 45);
    await page.waitForFunction(() => document.querySelector('#dDisc .dockdot')?.textContent === '9+', null, { timeout: 5000 });
    out.badgeBefore = await dockBadge(page);
    await page.touchscreen.tap(...(await page.evaluate(() => { const r = document.querySelector('#dDisc').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })));
    await stable(page, '.claimall');
    const before = await page.evaluate(() => {
      const K = window.__kyoob, P = K.state.persist, b = document.querySelector('.claimall'), r = b.getBoundingClientRect();
      const sum = K.S.ACHIEVEMENTS.filter((a) => P.ach[a.id] && !P.claimed[a.id]).reduce((t, a) => t + a.gems, 0);
      const first = document.querySelector('#sheetBody > .tabs').nextElementSibling; // first under the tabs
      return { claims: document.querySelectorAll('#sheetBody [data-act="claim"]').length, gems: P.gems, sum, label: b.textContent, h: r.height, w: r.width, x: r.x + r.width / 2, y: r.y + r.height / 2, onTop: first === b, level: K.S.playerLevel(P.lifetimeGems) };
    });
    out.before = before;
    assert.equal(before.claims, 45, '45 Claim buttons');
    assert.equal(before.onTop, true, 'Claim all is the first thing in Achievements');
    assert.equal(before.label, `Claim all · ${before.sum}`, 'label shows the sum (gem icon + N)');
    assert.ok(before.h >= 44, `button height ${before.h} px >= 44 on the phone`);
    const cover = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e && e.closest('.claimall') ? null : (e ? e.className || e.tagName : 'nothing'); }, [before.x, before.y]);
    assert.equal(cover, null, `Claim all is covered by ${cover}`);
    await page.screenshot({ path: `${OUT}/q1-before.png` });
    // The 3D scene paused so a software-GPU screenshot comes fast enough to catch the summary toast.
    await page.evaluate(() => window.__kyoob.pauseRender(true));
    await page.touchscreen.tap(before.x, before.y);
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => {
      const K = window.__kyoob, P = K.state.persist;
      return {
        claims: document.querySelectorAll('#sheetBody [data-act="claim"]').length, claimAll: !document.querySelector('.claimall').hidden,
        gems: P.gems, unclaimed: K.S.unclaimed(K.state), level: K.S.playerLevel(P.lifetimeGems),
        // plain toasts: a located notice (a random rare scene, a chest) is not this change's
        toasts: [...document.querySelectorAll('#toasts .toast:not(.sticky)')].map((t) => t.textContent),
        tabdot: !!document.querySelector('.tabs [data-k="ach"] .tabdot'),
      };
    });
    out.after = after;
    await page.screenshot({ path: `${OUT}/q1.png` }); // with the summary toast
    await page.evaluate(() => window.__kyoob.pauseRender(false));
    assert.equal(after.claims, 0, '0 Claim buttons');
    assert.equal(after.claimAll, false, 'Claim all hidden when nothing is unclaimed');
    // gems += the sum of the 45 rewards plus the gem/level tiers those gems earned (claimed in the same tap).
    const m = /^\+💎(\d+) · (\d+) claimed · Level (\d+)(: .+)?$/.exec(after.toasts[0] || '');
    assert.ok(m, `summary toast: ${after.toasts}`);
    out.chain = { gems: +m[1], k: +m[2] };
    assert.equal(after.gems - before.gems, +m[1], 'gems += the toast sum');
    assert.ok(+m[2] > 45 && +m[1] > before.sum, 'the tiers earned by the claimed gems are in the same summary');
    assert.equal(after.unclaimed, 0);
    assert.equal(after.tabdot, false, 'Achievements tab dot cleared');
    // The level-ups fold into the one summary toast: no separate "Level N" toasts, now or later.
    assert.ok(after.level >= before.level + 2, `Claim all crosses 2+ levels (${before.level} -> ${after.level})`);
    assert.equal(after.toasts.length, 1, `exactly one toast: ${after.toasts}`);
    assert.equal(+m[3], after.level, 'the toast names the level reached');
    await page.waitForTimeout(1500); // past two toast gaps and several steps: nothing queued, nothing re-earned
    out.later = await page.evaluate(() => ({ toasts: [...document.querySelectorAll('#toasts .toast:not(.sticky)')].map((t) => t.textContent), unclaimed: window.__kyoob.S.unclaimed(window.__kyoob.state), claimAll: !document.querySelector('.claimall').hidden, claims: document.querySelectorAll('#sheetBody [data-act="claim"]').length }));
    assert.deepEqual(out.later.toasts, after.toasts, 'no Level or achievement toasts after the summary');
    assert.equal(out.later.unclaimed, 0, 'nothing unclaimed after the next achievement checks');
    assert.equal(out.later.claimAll, false, 'Claim all stays hidden');
    assert.equal(out.later.claims, 0, 'no Claim button comes back');
    // The dock badge clears (refreshed on the next HUD update).
    await page.waitForFunction(() => !document.querySelector('#dDisc .dockdot'), null, { timeout: 3000 }).catch(() => {});
    out.badgeAfter = await dockBadge(page);
    assert.equal(out.badgeAfter, null, 'dock badge hidden');
    // Saved: the claims are in the save.
    out.saved = await page.evaluate(() => { const K = window.__kyoob, r = K.S.deserialize(K.S.serialize(K.state)); return r.ok ? K.S.unclaimed(r.state) : 'no-load'; });
    assert.equal(out.saved, 0, 'the save keeps the claims');
    out.errors = errors;
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  // ---------- Desktop: keyboard ----------
  {
    const { page, errors, ctx } = await open(browser, url + '/', DESKTOP);
    await earn(page, 3);
    await page.evaluate(() => window.__kyoob.ui.openSheet('disc'));
    await stable(page, '.claimall');
    const g0 = await page.evaluate(() => window.__kyoob.state.persist.gems);
    await page.focus('.claimall');
    out.kbFocus = await page.evaluate(() => document.activeElement.classList.contains('claimall'));
    assert.equal(out.kbFocus, true, 'Claim all takes keyboard focus');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    out.kb = await page.evaluate(() => ({ unclaimed: window.__kyoob.S.unclaimed(window.__kyoob.state), gems: window.__kyoob.state.persist.gems, focus: document.activeElement.id, inSheet: !!document.activeElement.closest('#sheet') }));
    assert.equal(out.kb.unclaimed, 0, 'Enter claims all');
    assert.ok(out.kb.gems > g0);
    assert.equal(out.kb.focus, 'achCount', `focus moves to the list heading (now on #${out.kb.focus})`);
    // Focus survives the sheet's own redraws, and Claim all coming back (new earned ones) does not
    // replace the focused node (morph keeps the hidden button's slot).
    out.kb2 = await page.evaluate(async () => {
      const K = window.__kyoob, P = K.state.persist, h = document.activeElement;
      await new Promise((ok) => setTimeout(ok, 1200));
      const still = document.activeElement === h && h.isConnected;
      K.S.ACHIEVEMENTS.filter((a) => !P.ach[a.id] && a.id !== 'complete').slice(0, 2).forEach((a) => { P.ach[a.id] = Date.now(); });
      // The sheet redraws on a frame (at most every 500 ms). On the software GPU one frame can take
      // over a second, so a fixed 1.2 s wait sometimes ended before the redraw (flaky: the button
      // came 1.4-1.8 s later). Wait for the redraw itself, then for one more, then check focus.
      const t0 = performance.now();
      while (document.querySelector('.claimall').hidden && performance.now() - t0 < 8000) await new Promise((ok) => setTimeout(ok, 20));
      const d0 = K.ui.lastSheetDraw;
      while (K.ui.lastSheetDraw === d0 && performance.now() - t0 < 10000) await new Promise((ok) => setTimeout(ok, 20));
      return { still, back: !document.querySelector('.claimall').hidden, same: document.activeElement === h && h.isConnected };
    });
    assert.deepEqual(out.kb2, { still: true, back: true, same: true }, 'heading keeps focus through redraws and Claim all returning');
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
