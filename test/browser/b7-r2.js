// R2 (Engineer B): the Settings text size (A, A+, A++) scales ALL UI text, and at every size
// nothing clips, overlaps or leaves the screen.
// At each text size (the real Settings path: handlers.setting('textSize', v)) and each viewport
// (phone 402 x 874, phone 360 x 780, desktop 1280 x 800) every UI state is opened: the HUD with
// notices, potion pills and a chip bubble, each sheet (Crew, Tools, Settings, Discovery's four
// tabs), the world-end prompt, the install prompt, the place bar, the first-launch hint, the
// new-world banner with a chest reward card, and ambient mode (clock, date, world line).
// In each state, for every visible text node:
//   - its font size is the A size times the text size (it scales);
//   - no line of it leaves the screen, its control (button, chip, pill, notice, card), or a
//     clipping box (a scroll box clips it only across, it scrolls the other way);
//   - its element does not cut it (no ellipsis, no scrollWidth past clientWidth);
//   - no line overlaps a line of another text node (text under the world-end backdrop is skipped).
// Also: no horizontal scroll (the page and every scroll box), the sheet stays clear of the top
// bar and the dock, and on the phones every control's hit area is at least 44 x 44 px (Q9; the
// hit box reaches out from the center as far as document.elementFromPoint lands on the control,
// to 1/32 px, as b7-q9).
// Screenshots: /tmp/engB/r2-<viewport>-<size>-<state>.png
// Usage: node test/browser/b7-r2.js
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE, DESKTOP } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const VIEWS = [
  ['p402', PHONE],
  ['p360', { ...PHONE, viewport: { width: 360, height: 780 } }],
  ['desk', DESKTOP],
];
const SIZES = [['A', '1'], ['A+', '1.15'], ['A++', '1.3']];
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = { states: 0, texts: 0, targets: 0, bad: [] };

// Runs in the page: every check for the state now on screen. Returns a list of problems.
const check = (page, opts) => page.evaluate(async ({ fs, touch, where, expect }) => {
  const bad = [];
  const settle = async () => {
    for (let i = 0; i < 100; i++) {
      if (!document.getAnimations().some((a) => a.playState === 'running' && a.effect && a.effect.getTiming().iterations !== Infinity)) return;
      await new Promise((ok) => setTimeout(ok, 50));
    }
  };
  await settle();
  const W = innerWidth, H = innerHeight, T = 1; // 1 px tolerance for rounding
  const shown = (e) => {
    for (let n = e; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false;
    }
    return e.getClientRects().length > 0;
  };
  const modalOpen = !document.getElementById('modal').hidden;
  const sheet = document.getElementById('sheet');
  const sheetOpen = !sheet.hidden;
  // Every text scales: its size now is its size with --fs at 1 (A) times the text size.
  const root = document.documentElement;
  const sizeAt = (els, v) => { root.style.setProperty('--fs', v); return els.map((e) => parseFloat(getComputedStyle(e).fontSize)); };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (t) => (t.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
  const texts = [];
  for (let t; (t = walker.nextNode());) {
    const e = t.parentElement;
    if (!e || e.closest('svg, script, style, #fps') || !shown(e)) continue;
    if (modalOpen && !e.closest('#modal')) continue; // under the backdrop
    texts.push(t);
  }
  const els = texts.map((t) => t.parentElement);
  const now = getComputedStyle(root).getPropertyValue('--fs').trim() || '1';
  const base = sizeAt(els, '1'), cur = sizeAt(els, now);
  root.style.setProperty('--fs', now);
  const name = (e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${[...e.classList].slice(0, 2).map((c) => '.' + c).join('')}`;
  const lines = [];
  texts.forEach((t, i) => {
    const e = t.parentElement, label = `${name(e)} "${t.nodeValue.trim().slice(0, 20)}"`;
    if (Math.abs(cur[i] - base[i] * fs) > 0.6) bad.push(`${label}: font ${cur[i].toFixed(1)}px, not ${base[i].toFixed(1)} x ${fs}`);
    const rg = document.createRange(); rg.selectNodeContents(t);
    const rs = [...rg.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
    // Cut by its own element (ellipsis or a hidden overflow).
    const cs = getComputedStyle(e);
    if ((cs.overflowX !== 'visible' || cs.textOverflow === 'ellipsis') && e.scrollWidth > e.clientWidth + T && !/auto|scroll/.test(cs.overflowX)) bad.push(`${label}: cut by its box (${e.scrollWidth} > ${e.clientWidth})`);
    // Boxes it must stay in: the screen, its control, and every clipping ancestor.
    const ctl = e.closest('button, .chip, .pill, .toast, .catchnote, .card, .stat, .reward, .keep, .bubble, #placing, #hint, .seg, .tabs');
    const clips = [];
    let scroller = false;
    for (let n = e; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      const sx = s.overflowX !== 'visible', sy = s.overflowY !== 'visible';
      if (/auto|scroll/.test(s.overflowY)) scroller = true; // a scroll box, and the boxes above it, see it scroll
      if (sx || sy) clips.push({ n, x: sx, y: sy && !scroller });
    }
    for (const r of rs) {
      lines.push({ t, e, r, label, layer: e.closest('#modal, #sheet, #dock, #top, #toasts, #effects, #placing, #hint, #banner, #reward, #ambient, .bubble') });
      if (!scroller && (r.left < -T || r.right > W + T || r.top < -T || r.bottom > H + T)) bad.push(`${label}: off screen [${r.left | 0},${r.top | 0},${r.right | 0},${r.bottom | 0}]`);
      if (scroller && (r.left < -T || r.right > W + T)) bad.push(`${label}: off screen across`);
      if (ctl && ctl !== e.closest('.seg, .tabs')) {
        const c = ctl.getBoundingClientRect();
        if (r.left < c.left - T || r.right > c.right + T || r.top < c.top - 2 || r.bottom > c.bottom + 2) bad.push(`${label}: outside its ${name(ctl)}`);
      }
      for (const k of clips) {
        const c = k.n.getBoundingClientRect();
        if (k.x && (r.left < c.left - T || r.right > c.right + T)) bad.push(`${label}: clipped across by ${name(k.n)}`);
        if (k.y && (r.top < c.top - 2 || r.bottom > c.bottom + 2)) bad.push(`${label}: clipped by ${name(k.n)}`);
      }
    }
  });
  // No two text lines overlap (only the part of a sheet line that its scroll box shows counts).
  const sb = sheetOpen ? document.getElementById('sheetBody').getBoundingClientRect() : null;
  const vis = lines.map((l) => {
    if (!(sb && l.e.closest('#sheetBody'))) return l;
    const top = Math.max(l.r.top, sb.top), bottom = Math.min(l.r.bottom, sb.bottom); // what the scroll box shows
    return bottom - top > 1 ? { ...l, r: { left: l.r.left, right: l.r.right, top, bottom } } : null;
  }).filter(Boolean);
  for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
    const a = vis[i], b = vis[j];
    if (a.t === b.t) continue;
    if ((a.layer && a.layer.classList.contains('bubble')) !== (b.layer && b.layer.classList.contains('bubble'))) continue; // the chip bubble is a popover over the rest
    const ix = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), iy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (ix > 1 && iy > 1.5) bad.push(`overlap: ${a.label} and ${b.label}`);
  }
  // Layers: the sheet clear of the top bar and the dock; the main boxes on screen.
  const box = (id) => { const e = document.getElementById(id); return e && shown(e) ? e.getBoundingClientRect() : null; };
  const hit = (a, b) => a && b && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
  if (hit(box('sheet'), box('dock'))) bad.push('the sheet overlaps the dock');
  if (hit(box('sheet'), document.querySelector('#top .chips')?.getBoundingClientRect()) || hit(box('sheet'), box('gear'))) bad.push('the sheet overlaps the top bar');
  for (const id of ['sheet', 'dock', 'top', 'modalBox', 'placing', 'hint', 'reward', 'aClockWrap']) {
    const r = box(id);
    if (r && (r.left < -T || r.right > W + T || r.top < -T || r.bottom > H + T)) bad.push(`#${id} leaves the screen`);
  }
  // No horizontal scroll: the page, and every scroll box (the sheet body; .who is a chip row that
  // scrolls across on purpose).
  if (document.documentElement.scrollWidth > W + T || document.body.scrollWidth > W + T) bad.push(`page scrolls across (${document.documentElement.scrollWidth} > ${W})`);
  for (const e of document.querySelectorAll('body *')) if (/auto|scroll/.test(getComputedStyle(e).overflowX) && !e.matches('.who') && shown(e) && e.scrollWidth > e.clientWidth + T) bad.push(`${name(e)} scrolls across (${e.scrollWidth} > ${e.clientWidth})`);
  // Sheets scroll: the body's content fits or it scrolls (overflow-y auto) inside the sheet.
  if (sheetOpen && getComputedStyle(document.getElementById('sheetBody')).overflowY !== 'auto') bad.push('the sheet body does not scroll');
  // Touch targets (phones): at least 44 x 44 from the center, as the page hits it.
  let targets = 0;
  if (touch) {
    const SEL = 'button, [role="button"], a[href], input, select';
    const body = document.getElementById('sheetBody');
    const ctls = [...document.querySelectorAll(SEL)].filter((e) => shown(e) && !e.disabled && getComputedStyle(e).pointerEvents !== 'none');
    for (const e of ctls) {
      if (body && body.contains(e)) { e.scrollIntoView({ block: 'center', inline: 'nearest' }); await settle(); }
      const r = e.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height / 2;
      const own = (dx, dy) => document.elementFromPoint(cx + dx, cy + dy)?.closest(SEL) === e;
      if (!own(0, 0)) continue; // covered: not a target now
      targets++;
      // As b7-q9: the hit box reaches out from the center as far as the page still hits the control.
      const ext = (dx, dy) => {
        let k = 0; while (k < 60 && own(dx * (k + 1), dy * (k + 1))) k++;
        let a = k, b = k + 1; for (let i = 0; i < 5; i++) { const m = (a + b) / 2; if (own(dx * m, dy * m)) a = m; else b = m; }
        return a;
      };
      const w = ext(-1, 0) + ext(1, 0), h = ext(0, -1) + ext(0, 1);
      if (w < 44 - 0.07 || h < 44 - 0.07) bad.push(`target under 44 px: ${name(e)} "${(e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 16)}" hit ${w}x${h}`);
    }
    if (body) body.scrollTop = 0;
  }
  // The state is really on screen: its key text is among the visible texts.
  for (const x of expect || []) if (!texts.some((t) => t.nodeValue.includes(x))) bad.push(`"${x}" is not on screen`);
  return { bad: bad.map((b) => `${where}: ${b}`), texts: texts.length, targets };
}, opts);

try {
  const only = process.env.R2_ONLY; // e.g. R2_ONLY=p360:A++ while working
  for (const [vn, dev] of VIEWS) {
    const touch = !!dev.hasTouch;
    for (const [sn, fs] of SIZES) {
      if (only && only !== `${vn}:${sn}`) continue;
      const { page, errors, ctx } = await open(browser, url + '/', dev);
      const K = (f, a) => page.evaluate(f, a);
      const shot = (st) => page.screenshot({ path: `${OUT}/r2-${vn}-${sn.replace(/\+/g, 'p')}-${st}.png` });
      const run = async (st, opts = {}) => {
        // Animations finish, then the screenshot, then the checks.
        await page.evaluate(async () => {
          for (let i = 0; i < 100; i++) {
            if (!document.getAnimations().some((a) => a.playState === 'running' && a.effect && a.effect.getTiming().iterations !== Infinity)) return;
            await new Promise((ok) => setTimeout(ok, 50));
          }
        });
        await shot(st);
        const r = await check(page, { fs: Number(fs), touch: touch && !opts.noTargets, where: `${vn} ${sn} ${st}`, expect: opts.expect });
        out.states++; out.texts += r.texts; out.targets += r.targets; out.bad.push(...r.bad);
      };
      // The real Settings path, the way a tap on A / A+ / A++ sets it; awards, friends and blocks to show.
      await K((fs) => {
        const k = window.__kyoob, s = k.state, P = s.persist;
        k.setLastInput(performance.now()); window.__r2keep = setInterval(() => k.setLastInput(performance.now()), 1000);
        k.ui.h.setting('textSize', fs);
        P.hintShown = 1; document.getElementById('hint').hidden = true;
        k.S.ACHIEVEMENTS.slice(0, 8).forEach((a, i) => { P.ach[a.id] = 1000 + i; });
        for (const i of [0, 1, 2, 3]) { P.discovered[i] = 1; P.discoveredAt[i] = i; }
        P.unlocked[1] = true;
        for (const m of ['grass', 'dirt', 'stone', 'sand']) P.blocksFound[m] = P.blocksFound[m] || 1;
        P.shards = 123456; P.gems = 4321; P.stats.blocks = 98765;
        k.drain();
      }, fs);
      assert.equal(await K(() => getComputedStyle(document.documentElement).getPropertyValue('--fs').trim()), fs, 'the setting sets --fs');
      // HUD: chips, dock, a plain notice, a located notice with Watch and x, two potion pills.
      await K(() => {
        const k = window.__kyoob, s = k.state;
        s.level.potions.push({ kind: 'haste', left: 42 }, { kind: 'fortune', left: 17 });
        k.ui.showToast('Level 7', 'Opens the Sunflower Field · +25 gems', '');
        k.ui.showToast('Dragon Visit', 'A dragon flies by · tap to watch', '', { important: true, sticky: true, key: 'rare:dragon', action: 'Watch', fx: {}, onTap: () => {} });
        k.drain();
      });
      await page.waitForTimeout(600);
      await run('hud', { expect: ['Dragon Visit', 'Watch', 'Haste', 'Crew', 'Next world'] });
      // A chip bubble, kept up for the checks (a copy: the 1.8 s timer removes the first one).
      await K(() => { document.getElementById('cGems').click(); const b = document.querySelector('.bubble'); b.replaceWith(b.cloneNode(true)); });
      await run('bubble', { noTargets: true, expect: ['Gems ·'] });
      await K(() => { const k = window.__kyoob; document.querySelectorAll('.bubble').forEach((b) => b.remove()); k.ui.clearStickyToasts(); document.querySelectorAll('#toasts .toast').forEach((t) => t.remove()); k.state.level.potions.length = 0; k.drain(); });
      // Every sheet.
      for (const sh of ['crew', 'tools', 'settings']) { await K((sh) => window.__kyoob.ui.openSheet(sh), sh); await run(sh, { expect: [{ crew: 'Villager', tools: 'Resets each world', settings: 'Text size' }[sh]] }); }
      for (const t of ['ach', 'comp', 'blocks', 'missed']) {
        await K((t) => {
          const u = window.__kyoob.ui;
          u.missed = Array.from({ length: 4 }, (_, i) => ({ title: `A hidden cave ${i + 1} of 4`, sub: 'A chest waits inside', icon: '', opts: { key: `m${i}` } }));
          u.tab = t; u.openSheet('disc'); u.tab = t; u.renderSheet();
        }, t);
        await run(`disc-${t}`, { expect: ['Awards', 'Waiting'] });
      }
      await K(() => { const u = window.__kyoob.ui; u.missed = []; u.closeSheet(); });
      // The place bar.
      await K(() => window.__kyoob.ui.h.placeMode('crew', 0));
      await run('place', { expect: ['Done'] });
      await K(() => window.__kyoob.ui.h.cancelPlace());
      // The first-launch hint.
      await K(() => { document.getElementById('hint').hidden = false; });
      await run('hint', { noTargets: true, expect: ['Open Crew'] });
      await K(() => { document.getElementById('hint').hidden = true; });
      // The install prompt.
      await K(() => window.__kyoob.ui.showInstall());
      await run('install', { expect: ['Get the Kyoob app', 'Not now'] });
      await K(() => window.__kyoob.ui.hideModal());
      // The world-end prompt (dug to 90%).
      await K(() => { const k = window.__kyoob; k.S.devDigTo(k.state, 0.9); k.drain(); });
      await page.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: 15000 });
      await run('modal', { expect: ['complete', 'Keep digging'] });
      await K(() => window.__kyoob.ui.hideModal());
      // The new-world banner and a chest reward card, held mid-animation.
      await K(() => {
        const u = window.__kyoob.ui;
        document.querySelectorAll('#toasts .toast').forEach((t) => t.remove());
        u.worldBanner(12, 'Sunflower Field');
        clearTimeout(u.bannerTimer); // kept up for the checks
        for (const a of document.getAnimations()) if (a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('#banner')) { a.pause(); a.currentTime = 700; }
      });
      await run('banner', { noTargets: true, expect: ['World 12', 'Sunflower Field'] });
      await K(() => {
        const u = window.__kyoob.ui;
        document.getElementById('banner').hidden = true;
        u.chestReward({ reward: { kind: 'potion', id: 'fortune', name: 'Fortune', seconds: 60 } });
        clearTimeout(u.rewardTimer); // kept up for the checks
      });
      await run('reward', { expect: ['Fortune potion'] });
      await K(() => { const u = window.__kyoob.ui; u.rewards = []; document.getElementById('reward').hidden = true; });
      // Ambient mode: the clock, the date, the world line.
      await K(() => window.__kyoob.setAmbient(true));
      await page.waitForTimeout(1200);
      await run('ambient', { noTargets: true, expect: ['M'] });
      await K(() => { window.__kyoob.setAmbient(false); clearInterval(window.__r2keep); });
      out.bad.push(...errors.map((e) => `${vn} ${sn}: page error ${e}`));
      await ctx.close();
      console.log(`  ${vn} ${sn}: ${out.bad.length} problems so far`);
    }
  }
  if (!only) assert.ok(out.states >= 3 * 3 * 16, `states checked: ${out.states}`);
  if (!only) assert.ok(out.texts > 3000 && out.targets > 300, `texts ${out.texts}, targets ${out.targets}`);
  assert.deepEqual(out.bad, [], 'no text cut, off screen or overlapping; no horizontal scroll; 44 px targets');
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify({ ...out, bad: process.env.R2_ALL ? out.bad : out.bad.slice(0, 80), badCount: out.bad.length }, null, 1));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
