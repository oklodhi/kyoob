// QoL Q7 (Engineer B): desktop says "Click", touch says "Tap", everywhere.
// Acceptance: desktop: no visible text matches /\bTap\b/i; phone: none matches /\bClick\b/i.
// Visits every sheet and Discovery tab and triggers the main notices on both: the first hint,
// the place bar, chest and cave notices (one and grouped), the guard card, the Bring toast,
// achievement toasts and lines (names are proper names: kept, and left out), Waiting, New run's confirm, Welcome back, the install steps.
// Usage: node test/browser/b7-q7.js   (screenshots to /tmp/engB/q7-*.png)
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { serve, launch, open, PHONE, DESKTOP } from './harness.js';

const OUT = '/tmp/engB';
fs.mkdirSync(OUT, { recursive: true });
const { server, url } = await serve();
const browser = await launch();
let fail = null;
const out = {};

async function sweep(dev, name, bad, good) {
  const { page, errors, ctx } = await open(browser, url + '/', dev);
  const seen = new Set(), hits = [], names = new Set();
  // Every line of visible text now (innerText leaves out hidden elements). Names (data-name:
  // achievement names such as "Tap Dancer") are proper names, the same on every device: left out.
  const look = async (where) => {
    const lines = await page.evaluate(() => {
      const st = document.createElement('style'); st.textContent = '[data-name] { display: none !important; }';
      document.head.appendChild(st);
      const t = document.body.innerText;
      st.remove();
      return t.split('\n').map((x) => x.trim()).filter(Boolean);
    });
    for (const l of lines) { seen.add(l); if (bad.test(l)) hits.push(`${where}: ${l}`); }
    for (const n of await page.evaluate(() => [...document.querySelectorAll('[data-name]')].filter((e) => e.offsetParent !== null).map((e) => e.textContent))) names.add(n);
  };
  const K = (f, a) => page.evaluate(f, a);
  await K(() => { const k = window.__kyoob; k.setLastInput(performance.now()); document.getElementById('hint').hidden = false; });
  await look('hint');
  // Sheets and Discovery tabs, with earned achievements whose names and lines say the word.
  await K(() => { const k = window.__kyoob, P = k.state.persist; for (const id of ['taps-0', 'taps-1', 'dragonpet-0']) P.ach[id] = Date.now(); });
  for (const sh of ['crew', 'tools', 'settings']) { await K((sh) => window.__kyoob.ui.openSheet(sh), sh); await page.waitForTimeout(300); await look(sh); }
  for (const tab of ['ach', 'comp', 'blocks']) { await K((tab) => { const u = window.__kyoob.ui; u.tab = tab; u.openSheet('disc'); }, tab); await page.waitForTimeout(300); await look(`disc:${tab}`); }
  // New run's confirm (armed for 3 s; it does not start a run with one press).
  await K(() => window.__kyoob.ui.openSheet('settings'));
  await page.waitForTimeout(300);
  await K(() => document.querySelector('[data-act="newrun"]').click());
  await look('new run confirm');
  await K(() => window.__kyoob.ui.closeSheet());
  // Notices: chests (one, then grouped), a cave, the guard card, achievements, the Bring toast.
  await K(() => {
    const k = window.__kyoob, s = k.state, w = s._w, P = s.persist;
    w.chests[0].found = true; s.events.push({ kind: 'chestFound', cell: w.chests[0].cell, idx: 0 }); k.drain();
  });
  await page.waitForTimeout(300); await look('chest');
  await K(() => {
    const k = window.__kyoob, s = k.state, w = s._w, P = s.persist;
    w.chests[1].found = true; s.events.push({ kind: 'chestFound', cell: w.chests[1].cell, idx: 1 }); k.drain();
    k.ui.caveFound({ id: 9, mouth: w.chests[0].cell, n: 1, of: 3 });
    s.events.push({ kind: 'achievement', id: 'dragonpet-0' }, { kind: 'achievement', id: 'taps-1' }); k.drain();
    if (k.ui.chestReward) k.ui.chestReward({ reward: { kind: 'guard' }, scenario: 'guarded', cell: w.chests[0].cell });
    P.discovered[0] = P.discovered[0] || 1; P.gems = 1e6; k.ui.h.unlock(0);
  });
  for (let i = 0; i < 6; i++) { await page.waitForTimeout(500); await look(`notices ${i}`); }
  await page.screenshot({ path: `${OUT}/q7-${name}.png` });
  // Waiting: a 4th located notice moves the oldest into Discovery.
  await K(() => { const u = window.__kyoob.ui; for (const id of ['a', 'b', 'c']) u.showToast(id, 'A scene', '', { important: true, sticky: true, key: `rare:${id}`, action: 'Watch', fx: { id }, onTap: () => {} }); u.tab = 'wait'; u.openSheet('disc'); });
  await page.waitForTimeout(300); await look('waiting');
  await K(() => window.__kyoob.ui.closeSheet());
  // The place bar.
  await K(() => window.__kyoob.ui.h.placeMode('crew', 0));
  await page.waitForTimeout(200); await look('place bar');
  await K(() => window.__kyoob.ui.h.cancelPlace());
  // Welcome back after 3 h (with found chests still closed: "waiting to be ...").
  await K(() => window.__kyoob.catchUp(10800));
  for (let i = 0; i < 4; i++) { await page.waitForTimeout(500); await look(`away ${i}`); }
  // The install steps (iPhone tabs; the words still follow the pointer).
  await K(() => window.__kyoob.ui.showInstall());
  await page.waitForTimeout(300); await look('install');
  await K(() => window.__kyoob.ui.hideModal());
  const any = [...seen].filter((l) => good.test(l));
  assert.deepEqual(errors, []);
  await ctx.close();
  return { hits, good: any, lines: seen.size, names: [...names] };
}

try {
  out.desktop = await sweep(DESKTOP, 'desktop', /\bTap\b/i, /\bClick\b/i);
  out.phone = await sweep(PHONE, 'phone', /\bClick\b/i, /\bTap\b/i);
  assert.deepEqual(out.desktop.hits, [], 'desktop: no "Tap"');
  assert.deepEqual(out.phone.hits, [], 'phone: no "Click"');
  for (const dev of ['desktop', 'phone']) for (const n of ['Tap Dancer', 'Dragon Tamer']) assert.ok(out[dev].names.includes(n), `${dev}: the name "${n}" is kept`);
  assert.ok(out.desktop.good.some((l) => /^Click 100 times\./.test(l)), 'desktop: an achievement line says Click');
  // The sweep saw the words it changes (it is not empty): the hint, place bar, chest, guard, Bring.
  for (const [dev, word] of [['desktop', 'Click'], ['phone', 'Tap']]) {
    const g = out[dev].good.join(' | ');
    for (const want of [`${word} blocks to dig`, `${word} the planet to place`, `${word} it to open`, `${word} to go to the first one`, `${word} again`, `${word} Bring to visit`, `${word} to go there`]) assert.ok(g.includes(want), `${dev}: saw "${want}" (${g})`);
  }
} catch (e) { fail = e; } finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify({ desktop: { hits: out.desktop?.hits, lines: out.desktop?.lines, good: out.desktop?.good }, phone: { hits: out.phone?.hits, lines: out.phone?.lines } }));
if (fail) { console.error('FAIL', fail.message); process.exit(1); }
console.log('PASS');
