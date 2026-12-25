// QoL Q8 (Engineer B): the pick icon is redrawn (an upright pick, no "?" / "7" read), and block
// achievements show the block's own icon.
// Checks: the Tools pick icon is there with the new glyph (16 pixels, two points; the old one had 12, one point); every
// "mat-*" achievement row (earned and locked) shows its own block (svg data-block = the material);
// other achievements keep their glyph. Saves the pick and a block achievement at 40 px and 24 px.
// Usage: node test/browser/b7-q8.js   (screenshots /tmp/engB/q8-40.png, /tmp/engB/q8-24.png)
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
  await page.evaluate(() => { window.__kyoob.setLastInput(performance.now()); window.__kyoob.ui.openSheet('tools'); });
  await page.waitForTimeout(400);
  out.pick = await page.evaluate(() => {
    const svg = document.querySelector('.row.tool[data-tool="1"] .ic svg');
    return svg ? { px: svg.querySelectorAll('g[shape-rendering="crispEdges"] rect').length, w: svg.getAttribute('width'), html: svg.outerHTML } : null;
  });
  assert.ok(out.pick, 'the pick icon is in the Tools row');
  assert.equal(out.pick.px, 16, 'the new pick glyph (16 pixels: a two-point head and a handle)');

  // Earn two block achievements; the rest of them stay locked.
  out.rows = await page.evaluate(async () => {
    const K = window.__kyoob, P = K.state.persist;
    const mats = K.S.ACHIEVEMENTS.filter((a) => a.id.startsWith('mat-'));
    mats.slice(0, 2).forEach((a, i) => { P.ach[a.id] = Date.now() + i; });
    K.ui.tab = 'ach'; K.ui.openSheet('disc');
    await new Promise((ok) => setTimeout(ok, 400));
    const byName = new Map([...document.querySelectorAll('#sheetBody .row.ach')].map((r) => [r.querySelector('[data-name]')?.textContent, r]));
    const res = mats.map((a) => { const r = byName.get(a.name), svg = r && r.querySelector('.ic svg'); return { id: a.id, mat: a.id.split('-').slice(1, -1).join('-'), block: svg ? svg.getAttribute('data-block') : 'missing', earned: !!P.ach[a.id] }; });
    const other = K.S.ACHIEVEMENTS.filter((a) => !a.id.startsWith('mat-')).slice(0, 20).map((a) => byName.get(a.name)?.querySelector('.ic svg')?.getAttribute('data-block') ?? null);
    return { mats: res, other };
  });
  assert.ok(out.rows.mats.length > 0, 'there are block achievements');
  for (const m of out.rows.mats) assert.equal(m.block, m.mat, `${m.id} (${m.earned ? 'earned' : 'locked'}) shows its own block`);
  assert.ok(out.rows.other.every((b) => b === null), 'other achievements keep their own icon');

  // The pair at 40 px and 24 px: the pick, a block achievement (earned), on light and dark.
  await page.evaluate((pickHTML) => {
    const matHTML = document.querySelector('#sheetBody .row.ach .ic svg[data-block]').outerHTML;
    window.__kyoob.ui.closeSheet();
    let n = 0;
    // A copy with its own ids (gradients and filters are looked up by id in the page).
    const copy = (html, size) => { const sfx = `q${++n}`; return html.replace(/id="([^"]+)"/g, `id="$1${sfx}"`).replace(/url\(#([^)]+)\)/g, `url(#$1${sfx})`).replace(/width="\d+"/, `width="${size}"`).replace(/height="\d+"/, `height="${size}"`); };
    for (const size of [40, 24]) {
      const d = document.createElement('div');
      d.id = `q8-${size}`;
      d.style.cssText = `position:fixed;left:10px;top:${size === 40 ? 120 : 200}px;z-index:99;display:flex;gap:10px;padding:10px;background:#888;border-radius:8px`;
      for (const [html, bg] of [[pickHTML, '#fff'], [matHTML, '#fff'], [pickHTML, '#1a1630'], [matHTML, '#1a1630']]) d.insertAdjacentHTML('beforeend', `<span style="display:inline-flex;padding:4px;background:${bg};border-radius:6px">${copy(html, size)}</span>`);
      document.body.appendChild(d);
    }
  }, out.pick.html);
  // The tools sheet was closed: the pick svg came from it before closing.
  await page.waitForTimeout(200);
  for (const size of [40, 24]) await page.locator(`#q8-${size}`).screenshot({ path: `${OUT}/q8-${size}.png` });
  assert.deepEqual(errors, []);
  await ctx.close();
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify({ pick: out.pick && out.pick.px, mats: out.rows && out.rows.mats.length }));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
