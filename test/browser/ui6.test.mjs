// Round 6 UI checks: edge alignment, install prompt, new marks, chest cards, potion pills.
// Run: node build.js && node test/browser/ui6.test.mjs   Screenshots: /tmp/engA/
import { serve, launch, open, PHONE, DESKTOP } from './harness.js';
import fs from 'node:fs';

const OUT = '/tmp/engA';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const { server, url } = await serve('dist');
const browser = await launch();
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const ONLY = process.env.ONLY;
async function t(name, fn) {
  if (ONLY && !name.includes(ONLY)) return;
  const t0 = Date.now();
  try { await fn(); results.push({ name, ok: true }); console.log(`ok   ${name} (${Date.now() - t0} ms)`); }
  catch (e) { results.push({ name, ok: false }); console.log(`FAIL ${name}: ${String(e.message || e).split('\n').filter((l) => l.trim()).slice(0, 3).join(' / ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const rect = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, bottom: innerHeight - r.bottom, left: r.left, right: innerWidth - r.right, w: r.width, h: r.height, cx: r.left + r.width / 2 - innerWidth / 2 }; }, sel);
// Click by position (the software GPU keeps frames slow, so Playwright's "stable" wait can time out).
async function clickSel(page, sel) { const loc = page.locator(sel).first(); await loc.waitFor({ state: 'visible', timeout: 10000 }); const b = await loc.boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); }
const quiet = (page) => page.evaluate(() => window.__kyoob.setLastInput(performance.now()));

for (const [dname, dev, gap] of [['phone', PHONE, 6], ['desktop', DESKTOP, 12]]) {
  const { page, ctx, errors, external } = await open(browser, url + '/', dev, { settle: 1500 });
  await t(`${dname}: top bar and dock hug the edges (${gap}px)`, async () => {
    const top = await rect(page, '#top'), dock = await rect(page, '#dock');
    assert(Math.abs(dock.bottom - gap) <= 1, `dock bottom gap ${dock.bottom}`);
    assert(Math.abs(top.top - gap) <= 1, `top bar gap ${top.top}`);
    assert(Math.abs(dock.cx) <= 1, `dock centered ${dock.cx}`);
    console.log(`     ${dname}: top gap ${top.top}px, dock gap ${dock.bottom}px, dock ${dock.w}x${dock.h}`);
    await page.screenshot({ path: `${OUT}/${dname}-game.png` });
  });
  await t(`${dname}: first-launch hint shows once and the first tap puts it away`, async () => {
    assert(await page.locator('#hint').isVisible(), 'hint on a new save');
    await page.screenshot({ path: `${OUT}/${dname}-hint.png` });
    await page.mouse.click(5, 300);
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => ({ hid: document.getElementById('hint').hidden, flag: window.__kyoob.state.persist.hintShown }));
    assert(r.hid && r.flag, JSON.stringify(r));
  });
  if (dname === 'desktop') await t('desktop: counters show their name on hover', async () => {
    await page.locator('#cShards').hover();
    await page.waitForTimeout(200);
    assert(/Shards ·/.test(await page.locator('.bubble').innerText()), 'hover bubble');
  });
  await t(`${dname}: no install prompt outside iOS`, async () => {
    assert(await page.locator('#modal').isHidden(), 'modal must stay hidden');
  });
  await t(`${dname}: potion pills show icon, name, effect, time`, async () => {
    await quiet(page);
    await page.evaluate(() => { const k = window.__kyoob; k.state.level.potions.push({ kind: 'haste', left: 12 }, { kind: 'fortune', left: 30 }); k.ui.update(k.state); });
    const txt = await page.locator('#effects .pill').allInnerTexts();
    assert(txt.length === 2 && /Haste\s*·\s*\S.*faster\s*·\s*\d+s/is.test(txt[0]), JSON.stringify(txt));
    assert(await page.locator('#effects .pill svg').count() === 2, 'potion icons');
    const eff = await rect(page, '#effects'), dock = await rect(page, '#dock');
    assert(eff.bottom >= dock.bottom + dock.h + 4, `pills must sit above the dock: ${eff.bottom} vs ${dock.bottom + dock.h}`);
    await page.screenshot({ path: `${OUT}/${dname}-potions.png` });
    await page.evaluate(() => { window.__kyoob.state.level.potions.length = 0; });
  });
  await t(`${dname}: chest toast and reward cards`, async () => {
    await quiet(page);
    await page.evaluate(() => window.__kyoob.ui.chestFound({ kind: 'chestFound', cell: 0 }));
    assert((await page.locator('#toasts').innerText()).includes('A chest!'), 'chest toast');
    // Software rendering makes screenshots slow, so the texts are read at once and taps are sent by script.
    const seq = await page.evaluate(() => {
      const ui = window.__kyoob.ui, box = document.getElementById('reward'), out = [];
      ui.chestReward({ kind: 'chest', scenario: 'potion', reward: { kind: 'potion', id: 'might', name: 'Might', seconds: 30 } });
      ui.chestReward({ kind: 'chest', scenario: 'collectible', reward: { kind: 'collectible', species: 3, variant: 0, name: 'Test Friend' } });
      ui.chestReward({ kind: 'chest', scenario: 'guarded', reward: { kind: 'guard', name: 'Skeleton' } });
      out.push(box.innerText); box.click(); out.push(box.innerText); box.click(); out.push(box.innerText);
      return out;
    });
    assert(/Might potion/.test(seq[0]) && /harder · 30s/i.test(seq[0]), seq[0]);
    assert(/Test Friend/.test(seq[1]), seq[1]);
    assert(/guard wakes up/.test(seq[2]), seq[2]);
    await page.screenshot({ path: `${OUT}/${dname}-chest-guard.png` });
    await page.evaluate(() => { const k = window.__kyoob.ui; k.rewards.length = 0; document.getElementById('reward').hidden = true;
      k.chestReward({ kind: 'chest', scenario: 'collectible', reward: { kind: 'collectible', species: 3, variant: 0, name: 'Test Friend' } }); });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/${dname}-chest-friend.png` });
    await page.evaluate(() => { const k = window.__kyoob.ui; k.rewards.length = 0; document.getElementById('reward').hidden = true;
      k.chestReward({ kind: 'chest', scenario: 'potion', reward: { kind: 'potion', id: 'might', name: 'Might', seconds: 30 } }); });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/${dname}-chest-potion.png` });
    await page.waitForTimeout(3000);
    assert(await page.locator('#reward').isHidden(), 'card goes away by itself');
  });
  await t(`${dname}: new marks show once per list, old saves start seen`, async () => {
    await quiet(page);
    const r0 = await page.evaluate(() => {
      const k = window.__kyoob, P = k.state.persist;
      P.blocksFound.grass = 1; P.discovered[2] = 1;
      delete P.seenItems; // an old save
      const c = k.ui.counts(k.state);
      // Now new things arrive.
      P.blocksFound.dirt = 2; P.blocksFound.stone = 3; P.discovered[5] = 1 | 4;
      const c2 = k.ui.counts(k.state);
      return { c, c2 };
    });
    assert(r0.c.comp === 0 && r0.c.blocks === 0, `old save floods: ${JSON.stringify(r0.c)}`);
    assert(r0.c2.blocks === 2 && r0.c2.comp === 2, `new counts: ${JSON.stringify(r0.c2)}`);
    await clickSel(page, '#dDisc');
    await clickSel(page, '[data-act="tab"][data-k="blocks"]');
    await page.waitForTimeout(800); // re-renders keep the dots during this view
    const nb = await page.locator('#sheetBody .card.new .newdot').count();
    assert(nb === 2, `block dots ${nb}`);
    await page.screenshot({ path: `${OUT}/${dname}-new-blocks.png` });
    await clickSel(page, '[data-act="tab"][data-k="comp"]');
    await page.waitForTimeout(400);
    const nc = await page.locator('#sheetBody .card.new').count();
    assert(nc === 1, `companion dots ${nc}`);
    await page.screenshot({ path: `${OUT}/${dname}-new-comp.png` });
    await clickSel(page, '[data-act="tab"][data-k="blocks"]');
    await page.waitForTimeout(300);
    assert(await page.locator('#sheetBody .newdot').count() === 0, 'dots clear after the view');
    const c3 = await page.evaluate(() => window.__kyoob.ui.counts(window.__kyoob.state));
    assert(c3.comp === 0 && c3.blocks === 0, JSON.stringify(c3));
    await clickSel(page, '#sheetClose');
  });
  await t(`${dname}: crew prices are real numbers; buttons match the wallet`, async () => {
    await quiet(page);
    const r = await page.evaluate(() => {
      const k = window.__kyoob, s = k.state; s.persist.shards = 115000; k.ui.openSheet('crew'); k.ui.renderSheet();
      return [...document.querySelectorAll('#sheetBody [data-act="place"]')].map((b) => ({ txt: b.textContent, dis: b.disabled, cost: k.S.crewCost(s, Number(b.dataset.k)) }));
    });
    for (const b of r) {
      assert(b.dis === (b.cost > 115000), `enabled state wrong: ${JSON.stringify(b)}`);
      // Q18: a price out of reach shows the gap: "Need 💠X more", X = price − shards.
      const m = b.txt.match(/([\d.]+)([KMB]?)/), n = parseFloat(m[1]) * ({ K: 1e3, M: 1e6, B: 1e9 }[m[2]] || 1);
      const want = b.dis ? b.cost - 115000 : b.cost;
      assert(!b.dis || /^Need.*more$/.test(b.txt), `need text: ${b.txt}`);
      assert(Math.abs(n - want) / want < 0.01, `shown ${b.txt} for ${want}`);
    }
    await page.screenshot({ path: `${OUT}/${dname}-crew.png` });
  });
  await t(`${dname}: an open sheet sits above the dock; dock stays usable`, async () => {
    const sh = await rect(page, '#sheet'), dock = await rect(page, '#dock');
    assert(sh.bottom >= dock.bottom + dock.h, `sheet bottom ${sh.bottom}, dock top ${dock.bottom + dock.h}`);
    await clickSel(page, '#dDisc'); // switches the sheet directly
    assert(await page.locator('#sheetTitle').innerText() === 'Discovery', 'dock usable with a sheet open');
    await clickSel(page, '#sheetClose');
  });
  await t(`${dname}: Tools button, dot when affordable, price from the rules (world 10)`, async () => {
    await quiet(page);
    const r = await page.evaluate(() => {
      const k = window.__kyoob, s = k.state;
      s.world = 10; s.persist.gems = 0; k.ui.update(s);
      const dot0 = !!document.querySelector('#dTools .dockdot');
      const cost = k.S.toolCost(s, 0); s.persist.gems = cost.gems; const mb = s.persist.stats.matBlocks; mb.dirt = (mb.dirt || 0) + cost.blocks; k.ui.update(s); // economy v2: gems and soft blocks
      return { dot0, dot1: !!document.querySelector('#dTools .dockdot'), cost };
    });
    assert(!r.dot0 && r.dot1, `dot ${JSON.stringify(r)}`);
    await clickSel(page, '#dTools');
    await page.waitForTimeout(300);
    assert(await page.locator('#sheetTitle').innerText() === 'Tools', 'tools sheet');
    const row = await page.locator('#sheetBody .row.tool').first().innerText();
    assert(/Yours/.test(row) && /Next:/.test(row) && /upgrade/i.test(row), row);
    assert(await page.locator('#sheetBody [data-act="tool"][data-c="0"]').isEnabled(), 'buy enabled at the real price');
    await page.screenshot({ path: `${OUT}/${dname}-tools.png` });
    const before = await page.evaluate(() => window.__kyoob.state.persist.gems);
    await clickSel(page, '#sheetBody [data-act="tool"][data-c="0"]');
    const after = await page.evaluate(() => window.__kyoob.state.persist.gems);
    assert(before - after === r.cost.gems, `paid ${before - after}, shown ${r.cost.gems}`);
    await clickSel(page, '#sheetClose'); // the open sheet sits over the dock
    await clickSel(page, '#dCrew');
    await page.waitForTimeout(300);
    assert(await page.locator('#sheetBody [data-act="tool"]').count() === 0, 'no tools in the Crew sheet');
    await clickSel(page, '#sheetClose');
  });
  // Q14: one number (two decimals under 1%, with a near goal in the dock) and one bar width.
  await t(`${dname}: one progress number in the dock, Settings and ambient`, async () => {
    const r = await page.evaluate(() => {
      const k = window.__kyoob; k.ui.update(k.state);
      const set = document.createElement('div'); set.innerHTML = k.ui.settingsHTML(k.state);
      return { dock: document.getElementById('dPct').textContent, set: set.querySelector('.eot .lbl span').textContent, amb: document.getElementById('aPct').textContent,
        raw: k.S.shownProgress(k.state), w: document.getElementById('dBar').style.width, aw: document.getElementById('aBar').style.width, sw: set.querySelector('.eot .bar i').style.width,
        goal: document.getElementById('dGoal').hidden ? '' : document.getElementById('dGoal').textContent };
    });
    assert(r.dock === r.set && r.dock === r.amb, `number: ${JSON.stringify(r)}`);
    assert(r.w === r.aw && r.w === r.sw && Math.abs(parseFloat(r.w) - r.raw * 100) < 0.01, `bar width: ${JSON.stringify(r)}`);
    if (r.raw < 0.01) assert(/^\d\.\d\d%$/.test(r.dock) && /^next (crew type at|tool:)/.test(r.goal), `under 1%: ${JSON.stringify(r)}`);
    else assert(r.goal === '', `no goal from 1%: ${JSON.stringify(r)}`);
  });
  await t(`${dname}: companion buff line; important toasts wait through ambient mode`, async () => {
    await clickSel(page, '#dDisc');
    await clickSel(page, '[data-act="tab"][data-k="comp"]');
    await page.waitForTimeout(300);
    assert(await page.locator('#sheetBody .buffs').count() === 1, 'buff total line');
    // B1: a companion's buff reaches crew within its radius. Place a crew unit on the surface, then
    // the companion by rule on a real air cell next to it; the total line shows the buff in percent.
    const bt = await page.evaluate(() => {
      const k = window.__kyoob, s = k.state, w = s._w, P = s.persist, G = w.G, sp = 2;
      P.shards += 1e6;
      let unit = null;
      for (let i = 0; i < 50 && !unit; i++) { const c = k.life.surfaceSpot(); if (c >= 0 && k.S.placeCrew(s, 0, c).ok) unit = s.level.units[s.level.units.length - 1]; }
      if (!unit) return 'no crew spot';
      P.discovered[sp] = P.discovered[sp] || 1; P.unlocked[sp] = true; delete s.level.deployed[sp];
      P.gems += k.S.companionDeployCost(sp, s.world); // R1: placing costs its gem fee
      const x0 = unit.pos % G, y0 = ((unit.pos / G) | 0) % G, z0 = (unit.pos / (G * G)) | 0;
      let cell = -1;
      for (let d = 1; d <= 3 && cell < 0; d++) for (let dz = -d; dz <= d && cell < 0; dz++) for (let dy = -d; dy <= d && cell < 0; dy++) for (let dx = -d; dx <= d && cell < 0; dx++) {
        const x = x0 + dx, y = y0 + dy, z = z0 + dz;
        if (x < 0 || y < 0 || z < 0 || x >= G || y >= G || z >= G) continue;
        const c = x + y * G + z * G * G;
        if (c !== unit.pos && w.type[c] === 0 && w.reach[c] && !s.level.units.some((u) => u.pos === c)) cell = c;
      }
      if (cell < 0) return 'no companion spot';
      const r = k.S.deployCompanion(s, sp, cell);
      if (!r.ok) return `deploy: ${r.reason}`;
      k.drain();
      const reach = k.S.buffsAt(s, unit.pos);
      k.ui.renderSheet();
      return `${document.querySelector('#sheetBody .buffs').textContent} | crew gets ${JSON.stringify({ hitSpeed: reach.hitSpeed, hitPower: reach.hitPower, shards: reach.shards })}`;
    });
    console.log('     buffs: ' + bt);
    assert(/^Crew now: \+\d{1,3}% (Hit|Shard|hit|shard)/.test(bt) && !/\+0%/.test(bt), bt);
    assert(/crew gets .*:0\.[1-9]/.test(bt), `the placed crew is within reach: ${bt}`);
    await clickSel(page, '#sheetClose');
    await page.evaluate(() => { const k = window.__kyoob; k.setAmbient(true); k.ui.toast('Level 9', 'test', '', { important: true }); k.ui.toast('Plain', 'dropped'); });
    assert(!(await page.locator('#toasts').innerText()).includes('Level 9'), 'not shown in ambient');
    await page.evaluate(() => window.__kyoob.setAmbient(false));
    await page.waitForFunction(() => document.getElementById('toasts').textContent.includes('Level 9'), null, { timeout: 8000 }).catch(() => {});
    const txt = await page.locator('#toasts').innerText();
    assert(txt.includes('Level 9') && !txt.includes('Plain'), `after ambient: "${txt}"`);
    // A burst: shown one after another; important ones are never lost, extra plain ones merge.
    await page.waitForTimeout(800);
    await page.evaluate(() => { const u = window.__kyoob.ui; for (let i = 0; i < 4; i++) u.toast('Plain ' + i); u.toast('Late', '', '', { important: true }); });
    const n0 = await page.locator('#toasts .toast', { hasText: /Plain|Late/ }).count();
    let seen = '';
    // The burst drains one toast per 650 ms gap; on the software GPU a frame can hold the timers for
    // a second, so sample until both have shown (up to 15 s), not for a fixed 4 s.
    for (let i = 0; i < 30 && !(/Late/.test(seen) && /And \d more/.test(seen)); i++) { await page.waitForTimeout(500); seen += await page.locator('#toasts').innerText(); }
    assert(/Late/.test(seen) && /And \d more/.test(seen), `burst: ${seen.replace(/\n/g, ' ')}`);
    assert(n0 <= 2, `toasts at once ${n0}`);
  });
  await t(`${dname}: keepsakes by name in Stats; day sky HUD screenshot`, async () => {
    await quiet(page);
    const r = await page.evaluate(() => { const k = window.__kyoob; k.state.persist.keepsakes[0] = true; k.ui.openSheet('settings'); k.ui.renderSheet(); return document.querySelector('#sheetBody .keeps').textContent; });
    assert(/Keepsakes/.test(r) && !/None yet/.test(r), r);
    await page.evaluate(() => { const k = window.__kyoob; k.ui.closeSheet(); k.ui.h.setting('sky', 'day'); });
    await page.waitForTimeout(1500);
    const night = await page.evaluate(() => document.body.classList.contains('night'));
    const col = await page.evaluate(() => getComputedStyle(document.getElementById('dPct')).color);
    await page.screenshot({ path: `${OUT}/${dname}-day.png` });
    await page.evaluate(() => window.__kyoob.ui.h.setting('sky', 'auto'));
    assert(night || !/255, 255, 255/.test(col), `day % color ${col}`);
  });
  await t(`${dname}: new world banner; place verb; hint wording`, async () => {
    const r = await page.evaluate(() => { const k = window.__kyoob, s = k.state; const w = s.world; s.world = w + 1; k.ui.update(s); const b = document.getElementById('banner'); const out = { vis: !b.hidden, txt: b.textContent, pe: getComputedStyle(b).pointerEvents }; s.world = w; k.ui.update(s); return out; });
    assert(r.vis && /World \d+/.test(r.txt) && r.pe === 'none', JSON.stringify(r));
    const hint = await page.evaluate(() => document.getElementById('hint').textContent);
    assert(hint.startsWith(dname === 'desktop' ? 'Click' : 'Tap'), hint);
    // R1: a found companion is owned at once: its verb is Place 💎N (no Unlock step).
    const u = await page.evaluate(() => { const k = window.__kyoob, P = k.state.persist; P.discovered[7] = 1; delete P.unlocked[7]; delete k.state.level.deployed[7]; k.ui.openSheet('disc'); k.ui.tab = 'comp'; k.ui.renderSheet(); const b = document.querySelector('#sheetBody [data-act="deploy"][data-k="7"]'); const t = b && b.textContent; k.ui.closeSheet(); return t; });
    assert(u && /^Place \d+/.test(u), String(u));
  });
  await t(`${dname}: ambient clock near the top, bar near the bottom`, async () => {
    await page.evaluate(() => window.__kyoob.setAmbient(true));
    await page.waitForTimeout(1200);
    const c = await rect(page, '#aClockWrap'), f = await rect(page, '#ambient .afoot');
    const wt = await page.locator('#aWorld').textContent(), ct = await page.locator('#aClock').textContent();
    const weight = await page.evaluate(() => getComputedStyle(document.getElementById('aClock')).fontWeight);
    console.log(`     ${dname} ambient: clock top ${c.top}px, foot bottom ${f.bottom}px, "${ct}" "${wt}"`);
    assert(c.top >= gap && c.top <= gap + 40, `clock top ${c.top}`);
    assert(f.bottom >= gap && f.bottom <= gap + 30, `foot bottom ${f.bottom}`);
    assert(Math.abs(c.cx) <= 1 && Math.abs(f.cx) <= 1, 'centered');
    assert(Number(weight) >= 700, `clock weight ${weight}`);
    assert(/World \d/.test(wt) && ct.length > 2, 'texts');
    await page.screenshot({ path: `${OUT}/${dname}-ambient.png` });
    await page.evaluate(() => window.__kyoob.setAmbient(false));
  });
  await t(`${dname}: showInstall() opens the prompt; Not now closes it`, async () => {
    await page.evaluate(() => window.__kyoob?.ui.showInstall());
    assert(await page.locator('#modal.install').isVisible(), 'install modal');
    assert(await page.locator('#modal .steps li').count() === 2, 'two steps');
    await page.screenshot({ path: `${OUT}/${dname}-install.png` });
    await clickSel(page, '#installClose');
    assert(await page.locator('#modal').isHidden(), 'closed');
  });
  await t(`${dname}: no errors, no outside requests`, async () => {
    assert(errors.length === 0, errors.join(' | '));
    assert(external.length === 0, external.join(', '));
  });
  await ctx.close();
}

await t('iPhone Safari tab: the install prompt shows by itself once', async () => {
  const { page, ctx, errors } = await open(browser, url + '/', { ...PHONE, userAgent: IPHONE_UA }, { settle: 1500 });
  assert(await page.locator('#modal.install').isVisible(), 'shown on iPhone Safari');
  await page.screenshot({ path: `${OUT}/iphone-install.png` });
  await clickSel(page, '#installClose');
  await page.waitForTimeout(800);
  assert(await page.locator('#modal').isHidden(), 'stays closed for this page load');
  assert(errors.length === 0, errors.join(' | '));
  await ctx.close();
});
await t('iPhone home screen app: no install prompt', async () => {
  const ctx = await browser.newContext({ ...PHONE, userAgent: IPHONE_UA });
  await ctx.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { get: () => true }); });
  const page = await ctx.newPage();
  await page.goto(url + '/');
  await page.waitForFunction(() => window.__kyoob && window.__kyoob.state, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  assert(await page.locator('#modal').isHidden(), 'hidden in the app');
  assert(await page.evaluate(() => document.body.classList.contains('standalone')), 'standalone class');
  await ctx.close();
});
await t('360 px phone: 4 dock buttons fit with 8 px margins', async () => {
  const { page, ctx } = await open(browser, url + '/', { ...PHONE, viewport: { width: 360, height: 780 } }, { settle: 1000 });
  await page.evaluate(() => document.documentElement.style.setProperty('--fs', '1.3')); // A++
  const d = await rect(page, '#dock');
  const clip = await page.evaluate(() => [...document.querySelectorAll('#dock button span')].some((e) => e.scrollWidth > e.parentElement.clientWidth));
  console.log(`     360: dock ${d.w}px, left ${d.left}, right ${d.right}`);
  assert(d.left >= 8 && d.right >= 8 && !clip, JSON.stringify(d));
  await page.screenshot({ path: `${OUT}/phone360-dock.png` });
  await ctx.close();
});
await t('?install=1 forces the prompt on desktop', async () => {
  const { page, ctx } = await open(browser, url + '/?install=1', DESKTOP, { settle: 1200 });
  assert(await page.locator('#modal.install').isVisible(), 'forced');
  await ctx.close();
});

await browser.close();
server.close();
const bad = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - bad} of ${results.length} passed`);
process.exit(bad ? 1 : 0);
