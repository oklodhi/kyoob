// B7 full bleed: the game covers the WHOLE screen, the home indicator strip included, and the
// dock sits exactly the home indicator inset (--sab) above the real bottom edge.
// The bug (0.6.70, iPhone with Dynamic Island, home screen app): WebKit laid the standalone page
// out about 60 pt short of the screen (100%, inset 0, innerHeight), so a strip of the html
// background showed under the canvas and the dock floated above it (WebKit 254868 / 313800).
// Chromium cannot reproduce that short layout, so this guards the CSS contract instead:
//   - with a forced env(safe-area-inset-*) (CDP Emulation.setSafeAreaInsetsOverride: 62 top,
//     34 bottom) in a simulated iPhone home screen app (navigator.standalone), Safari tab,
//     landscape app and desktop: the canvas box is the full viewport; the dock bottom is
//     innerHeight - 34 (app), - 40 (tab: inset + 6), - 21 (landscape app), - 12 (desktop);
//   - the bottom row of the screen is the game (elementFromPoint lands on the canvas), in the
//     game, the world-end modal (the backdrop covers it to the edge) and ambient mode;
//   - the full-screen layers in the app size from max(100%, 100vh) and the bottom-anchored ones
//     drop by min(0px, 100% - 100vh): the tokens that make the iOS fix (style.css --fill-h);
//   - the html background is the sky's lower color, not the #050614 that showed as the strip.
// Usage: node test/browser/b7-fullbleed.js
import assert from 'node:assert/strict';
import { serve, launch, PHONE, DESKTOP } from './harness.js';

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const { server, url } = await serve('dist');
const browser = await launch();
let fails = 0;
async function t(name, fn) {
  const t0 = Date.now();
  try { await fn(); console.log(`ok   ${name} (${Date.now() - t0} ms)`); }
  catch (e) { fails++; console.log(`FAIL ${name}: ${String(e.message || e).split('\n')[0]}`); }
}

async function openAs({ device, app, insets, ua }) {
  const ctx = await browser.newContext({ ...device, ...(ua ? { userAgent: ua } : {}), timezoneId: 'America/Chicago' });
  if (app) await ctx.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { get: () => true }); });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  if (insets) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
  }
  await page.goto(url + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__kyoob && window.__kyoob.state, null, { timeout: 30000 });
  await page.waitForTimeout(1200);
  return { ctx, page, errors };
}

// The geometry the owner's screenshots got wrong.
const geo = (page) => page.evaluate(() => {
  const r = (s) => { const e = document.querySelector(s); if (!e || e.hidden) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, bottom: b.bottom }; };
  const bottomRow = [0.05, 0.25, 0.5, 0.75, 0.95].map((f) => { const e = document.elementFromPoint(innerWidth * f, innerHeight - 1); const m = e && e.closest('#modal'); return m ? '#modal' : e ? (e.id ? '#' + e.id : e.tagName.toLowerCase()) : 'nothing'; });
  const cs = getComputedStyle(document.body);
  return {
    vw: innerWidth, vh: innerHeight, canvas: r('canvas#view'), dock: r('#dock'), body: r('body'), fly: r('#fly'), modal: r('#modal'), ambient: r('#ambient'),
    sab: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sab')) || 0,
    fillH: cs.getPropertyValue('--fill-h').trim(), lift: cs.getPropertyValue('--lift').trim(),
    htmlBg: getComputedStyle(document.documentElement).backgroundColor, skyEdge: window.__kyoob.renderer.skyEdge(),
    bottomRow,
  };
});
const hex = (rgb) => '#' + rgb.match(/\d+/g).slice(0, 3).map((n) => (+n).toString(16).padStart(2, '0')).join('');
const near = (a, b, m) => assert.ok(Math.abs(a - b) <= 1, `${m}: ${a} vs ${b}`);
function fullScreen(g, el, name) {
  assert.ok(g[el], `${name} is shown`);
  near(g[el].x, 0, `${name} left`); near(g[el].y, 0, `${name} top`);
  near(g[el].w, g.vw, `${name} width`); near(g[el].bottom, g.vh, `${name} bottom (no strip under it)`);
}

const CASES = [
  ['iPhone home screen app, portrait', { device: PHONE, app: true, ua: IPHONE_UA, insets: { top: 62, bottom: 34, left: 0, right: 0 } }, 34],
  ['iPhone Safari tab, portrait', { device: PHONE, app: false, ua: IPHONE_UA, insets: { top: 62, bottom: 34, left: 0, right: 0 } }, 40],
  ['iPhone home screen app, landscape', { device: { ...PHONE, viewport: { width: 874, height: 402 } }, app: true, ua: IPHONE_UA, insets: { top: 0, bottom: 21, left: 62, right: 62 } }, 21],
  ['desktop', { device: DESKTOP, app: false }, 12],
];

for (const [name, opts, gap] of CASES) {
  const { ctx, page, errors } = await openAs(opts);
  await page.evaluate(() => window.__kyoob.ui.hideModal()); // the install prompt in a tab
  await t(`${name}: canvas covers the full viewport, dock ${gap}px above the bottom edge`, async () => {
    const g = await geo(page);
    if (opts.insets) near(g.sab, opts.insets.bottom, 'forced env(safe-area-inset-bottom)');
    fullScreen(g, 'canvas', 'canvas'); fullScreen(g, 'fly', 'shard layer'); fullScreen(g, 'body', 'body');
    near(g.vh - g.dock.bottom, gap, 'dock bottom gap');
    assert.ok(g.bottomRow.every((e) => e === '#view'), `bottom row is the game: ${g.bottomRow}`);
    assert.equal(hex(g.htmlBg), g.skyEdge, 'html background is the sky edge color');
    assert.notEqual(hex(g.htmlBg), '#050614', 'not the old strip color');
    if (opts.app) {
      assert.match(g.fillH, /max\(\s*100%,\s*100vh\s*\)/, `--fill-h ${g.fillH}`);
      assert.match(g.lift, /min\(\s*0px,\s*100%\s*-\s*100vh\s*\)/, `--lift ${g.lift}`);
    } else {
      assert.equal(g.fillH, '100%'); assert.equal(g.lift, '0px'); // tabs and desktop: unchanged
    }
  });
  if (opts.app || name === 'desktop') {
    await t(`${name}: ambient mode covers the full screen`, async () => {
      await page.evaluate(() => window.__kyoob.setAmbient(true));
      await page.waitForTimeout(1000);
      const g = await geo(page);
      fullScreen(g, 'ambient', 'ambient layer'); fullScreen(g, 'canvas', 'canvas');
      assert.ok(g.bottomRow.every((e) => e === '#view'), `bottom row is the game: ${g.bottomRow}`);
      await page.evaluate(() => window.__kyoob.setAmbient(false));
    });
    await t(`${name}: world-end modal backdrop reaches the bottom edge`, async () => {
      await page.evaluate(() => { const k = window.__kyoob; k.S.devDigTo(k.state, 0.9); k.drain(); });
      await page.waitForFunction(() => !document.querySelector('#modal').hidden, null, { timeout: 15000 });
      const g = await geo(page);
      fullScreen(g, 'modal', 'modal backdrop');
      assert.ok(g.bottomRow.every((e) => e === '#modal'), `bottom row is the backdrop: ${g.bottomRow}`);
      await page.evaluate(() => window.__kyoob.ui.hideModal());
    });
  }
  await t(`${name}: no page errors`, async () => assert.deepEqual(errors, []));
  await ctx.close();
}

await browser.close();
server.close();
console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
