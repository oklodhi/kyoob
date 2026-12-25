// QoL Q14: under 1% progress the dock shows two decimals and a near goal ("next crew type at …"
// or the next tool). The same number shows in the dock, Settings and ambient mode; the dock and
// ambient bars have the same width.
// Acceptance: fresh run, 40 taps -> the dock shows a non-zero value. Also: the goal is shown and
// fits the dock on the phone; Settings and ambient show the dock's number and bar width.
// Usage: node test/browser/b7-q14.js   (screenshot to /tmp/engQ/q14.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE } from './harness.js';

const OUT = '/tmp/engQ';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};
const read = (page) => page.evaluate(() => {
  const K = window.__kyoob, $ = (id) => document.getElementById(id);
  K.ui.update(K.state);
  const set = document.createElement('div'); set.innerHTML = K.ui.settingsHTML(K.state);
  const dock = $('dock').getBoundingClientRect(), goal = $('dGoal').getBoundingClientRect(), pct = $('dPct').getBoundingClientRect();
  return {
    raw: K.S.shownProgress(K.state), dock: $('dPct').textContent, set: set.querySelector('.eot .lbl span').textContent, amb: $('aPct').textContent,
    w: $('dBar').style.width, aw: $('aBar').style.width, sw: set.querySelector('.eot .bar i').style.width,
    goal: $('dGoal').hidden ? '' : $('dGoal').textContent.trim(),
    fits: goal.right <= dock.right + 0.5 && goal.left >= pct.right - 0.5 && $('dGoal').scrollWidth <= $('dGoal').clientWidth + 1,
  };
});

try {
  const { page, errors, ctx } = await open(browser, url + '/', PHONE);
  await page.evaluate(() => { const K = window.__kyoob; K.setLastInput(performance.now()); setInterval(() => K.setLastInput(performance.now()), 1000); });
  out.fresh = await read(page);
  assert.equal(out.fresh.dock, '0.00%', 'a fresh run starts at 0.00%');
  await page.mouse.click(5, 300); // the first tap puts the hint away
  await page.waitForTimeout(300);
  const vp = page.viewportSize();
  // 40 taps, each on a solid block near the middle (a creature or a fresh hole can sit at the center).
  const spot = () => page.evaluate(({ w, h }) => {
    const K = window.__kyoob, W = K.state._w;
    for (let r = 0; r < 160; r += 8) for (let a = 0; a < 360; a += r ? 30 : 360) {
      const x = w / 2 + r * Math.cos(a * Math.PI / 180), y = h / 2 + r * Math.sin(a * Math.PI / 180);
      const p = K.renderer.pick(x, y);
      if (p && p.cell >= 0 && W.type[p.cell] && !K.MATERIALS[W.type[p.cell]].liquid && !K.tapTarget(x, y, false)) return { x, y };
    }
    return { x: w / 2, y: h / 2 };
  }, { w: vp.width, h: vp.height });
  for (let i = 0; i < 40; i++) { const q = await spot(); await page.mouse.click(q.x, q.y); await page.waitForTimeout(120); }
  out.taps = await page.evaluate(() => window.__kyoob.state.persist.stats.taps);
  await page.waitForTimeout(800);
  out.after = await read(page);
  await page.screenshot({ path: `${OUT}/q14.png` });
  const a = out.after;
  assert.ok(a.raw > 0 && a.raw < 0.01, `under 1% after 40 taps: ${a.raw}`);
  assert.match(a.dock, /^0\.\d\d%$/, 'two decimals under 1%');
  assert.notEqual(a.dock, '0.00%', 'the dock shows a non-zero value');
  assert.match(a.goal, /^next (crew type at \S+|tool: \S+ \S+)$/, `a near goal beside the number: "${a.goal}"`);
  assert.ok(a.fits, 'the goal fits in the dock');
  assert.equal(a.set, a.dock, 'Settings shows the dock number');
  assert.equal(a.amb, a.dock, 'ambient shows the dock number');
  assert.equal(a.aw, a.w, 'dock and ambient bars have the same width');
  assert.equal(a.sw, a.w, 'Settings bar has the same width');
  // Ambient mode: the number is on screen.
  await page.evaluate(() => window.__kyoob.setAmbient(true));
  out.ambient = await page.locator('#ambient .aworld').innerText();
  assert.ok(out.ambient.includes(a.dock), `ambient line shows ${a.dock}: "${out.ambient}"`);
  await page.evaluate(() => window.__kyoob.setAmbient(false));
  // From 1% on: no decimals beyond one, no goal.
  await page.evaluate(() => { const K = window.__kyoob; K.S.devDigTo(K.state, 0.02); K.drain(); });
  out.later = await read(page);
  assert.match(out.later.dock, /^\d\.\d%$/, 'one decimal from 1%');
  assert.equal(out.later.goal, '', 'no near goal from 1%');
  assert.equal(out.later.aw, out.later.w);
  assert.deepEqual(errors, []);
  await ctx.close();
} catch (e) { fail = e; }
console.log(JSON.stringify(out, null, 1));
await browser.close();
server.close();
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('ok q14');
