// Platform browser checks (engineer C): saves, slots, two tabs, offline catch-up, camera,
// service worker update path. Run after `node build.js`: node test/browser/c6-platform.mjs [filter]
import { serve, launch, open, PHONE, DESKTOP } from './harness.js';
import fs from 'node:fs';
import path from 'node:path';

const only = process.argv[2];
const results = [];
const assert = (c, m) => { if (!c) throw new Error(m); };
const K = (page, f, arg) => page.evaluate(f, arg);
async function t(name, fn) {
  if (only && !name.includes(only)) return;
  const t0 = Date.now();
  try { const note = await fn(); results.push({ name, ok: true }); console.log(`ok   ${name} (${Date.now() - t0} ms)${note ? ' · ' + note : ''}`); }
  catch (e) { results.push({ name, ok: false }); console.log(`FAIL ${name}: ${String(e.message || e).split('\n')[0]}`); }
}

const { server, url } = await serve('dist');
const browser = await launch();
try {
  await t('save cost: saveState time in the page', async () => {
    const { page, ctx } = await open(browser, url + '/', PHONE);
    const r = await K(page, () => {
      const k = window.__kyoob; k.saveState();
      const ms = [];
      for (let i = 0; i < 10; i++) { const t0 = performance.now(); k.saveState(); ms.push(performance.now() - t0); }
      ms.sort((a, b) => a - b);
      return { median: ms[5], max: ms[9], size: localStorage.getItem(k.KEY + 'save.A').length };
    });
    await ctx.close();
    assert(r.median < 30, `median ${r.median.toFixed(1)} ms`);
    return `median ${r.median.toFixed(1)} ms, max ${r.max.toFixed(1)} ms, ${Math.round(r.size / 1024)} KB`;
  });

  await t('slots: newer save in slot A, older in B: A is never written over', async () => {
    const ctx = await browser.newContext(PHONE);
    // Make a valid older save first, in a throwaway page.
    const p0 = await ctx.newPage();
    await p0.goto(url + '/'); await p0.waitForFunction(() => window.__kyoob && window.__kyoob.state);
    const older = await K(p0, () => window.__kyoob.S.serialize(window.__kyoob.state));
    await p0.close();
    const newer = older.replace(/^\{"v":1,/, '{"v":99,');
    await ctx.addInitScript(([o, n]) => {
      if (sessionStorage.getItem('c6') === 'done') return;
      sessionStorage.setItem('c6', 'done'); sessionStorage.setItem('kyoob.reloaded', '1');
      localStorage.clear();
      localStorage.setItem('kyoob.save.A', n); localStorage.setItem('kyoob.save.A.t', '200');
      localStorage.setItem('kyoob.save.B', o); localStorage.setItem('kyoob.save.B.t', '100');
      localStorage.setItem('kyoob.slot', 'A');
    }, [older, newer]);
    const page = await ctx.newPage();
    await page.goto(url + '/'); await page.waitForFunction(() => window.__kyoob && window.__kyoob.state);
    const r = await K(page, () => { const k = window.__kyoob; k.saveState(); k.saveState(); k.saveState(); return { a: localStorage.getItem('kyoob.save.A').slice(0, 8), blocked: k.saves.blocked, backups: Object.keys(localStorage).filter((x) => x.startsWith('kyoob.backup.')).length }; });
    await ctx.close();
    assert(r.a === '{"v":99,', `slot A now starts ${r.a}`);
    assert(r.blocked === 'newer', `blocked ${r.blocked}`);
    assert(r.backups <= 2, `${r.backups} backups`);
  });

  await t('two tabs: the second tab takes over, the first stops saving', async () => {
    const ctx = await browser.newContext(DESKTOP);
    const a = await ctx.newPage();
    await a.goto(url + '/'); await a.waitForFunction(() => window.__kyoob && window.__kyoob.state);
    await K(a, () => { window.__kyoob.state.persist.gems = 4242; });
    const b = await ctx.newPage();
    await b.goto(url + '/'); await b.waitForFunction(() => window.__kyoob && window.__kyoob.state);
    await b.waitForTimeout(800);
    const ra = await K(a, () => ({ owner: window.__kyoob.tabs.owner, blocked: window.__kyoob.saves.blocked, saved: window.__kyoob.saveState() }));
    const rb = await K(b, () => ({ owner: window.__kyoob.tabs.owner, gems: window.__kyoob.state.persist.gems, saved: window.__kyoob.saveState() }));
    await ctx.close();
    assert(!ra.owner && ra.blocked === 'tab' && ra.saved === false, `tab A ${JSON.stringify(ra)}`);
    assert(rb.owner && rb.saved === true, `tab B ${JSON.stringify(rb)}`);
    assert(rb.gems === 4242, `tab B did not take over A's progress: gems ${rb.gems}`);
  });

  await t('offline: 30 days away never blocks a frame for long; summary arrives', async () => {
    const { page, ctx, errors } = await open(browser, url + '/', PHONE);
    const r = await K(page, async () => {
      const k = window.__kyoob, s = k.state;
      s.persist.shards = 1e6;
      const f = [...s._w.frontier];
      for (let i = 0; i < 3; i++) { const c = f[i * 40]; const G = s._w.G; for (const d of [1, -1, G, -G, G * G, -G * G]) { if (s._w.type[c + d] === 0 && s._w.reach[c + d]) { k.S.placeCrew(s, 1, c + d); break; } } }
      k.drain();
      const seen = []; const toast0 = k.ui.toast.bind(k.ui); k.ui.toast = (a, ...r) => { seen.push(a); return toast0(a, ...r); };
      const aw0 = k.ui.awaySummary; if (aw0) k.ui.awaySummary = (ev) => { seen.push('Welcome back (ui)'); return aw0.call(k.ui, ev); };
      s.meta.lastSeen = Date.now() - 30 * 86400e3;
      const t0 = performance.now(); k.catchUp(); const first = performance.now() - t0;
      const t1 = performance.now();
      while (k.catching && performance.now() - t1 < 20000) await new Promise((ok) => requestAnimationFrame(ok));
      return { first, total: performance.now() - t1, done: !k.catching, blocks: s.persist.stats.blocks, toasts: seen.some((x) => String(x).startsWith('Welcome back')), seen, units: s.level.units.length };
    });
    await ctx.close();
    assert(r.done, 'catch-up did not finish');
    assert(r.first < 250, `first slice ${r.first.toFixed(0)} ms`);
    assert(r.toasts, `no welcome back summary: ${JSON.stringify(r)}`);
    assert(errors.length === 0, errors.join(' | '));
    return `first slice ${r.first.toFixed(0)} ms, rest over frames ${r.total.toFixed(0)} ms`;
  });

  await t('camera: wheel zooms toward the cursor, gently; the player\'s tilt stays; ambient keeps zoom and tilt', async () => {
    const { page, ctx } = await open(browser, url + '/', DESKTOP);
    await K(page, () => window.__kyoob.setLastInput(performance.now()));
    const rd = (f, a) => K(page, f, a);
    // Count notches from the whole planet to the near limit.
    const notches = await rd(async () => {
      const r = window.__kyoob.renderer; r.resetView();
      let n = 0; const near = r.nearDistance();
      while (r.dist > near + 0.01 && n < 60) { r.zoomBy(Math.exp(100 * 0.0025)); n++; }
      r.resetView(); return n;
    });
    assert(notches >= 9 && notches <= 20, `${notches} notches from full view to 2 blocks`);
    // The planet point under the cursor stays under it.
    const [cx, cy] = [900, 300];
    const before = await rd(([x, y]) => { const r = window.__kyoob.renderer; r.resetView(); r.zoomBy(2.5); const p = r.pick(x, y); return p && p.cell; }, [cx, cy]);
    await page.mouse.move(cx, cy);
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -100); await page.waitForTimeout(60); }
    await page.waitForTimeout(600);
    const after = await rd(([x, y, c0]) => {
      const r = window.__kyoob.renderer, p = r.pick(x, y), G = window.__kyoob.state._w.G;
      if (!p || p.cell < 0) return null;
      const xyz = (i) => [i % G, Math.floor(i / G) % G, Math.floor(i / (G * G))];
      const a = xyz(p.cell), b = xyz(c0);
      return { zoom: r.zoom, cells: Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) };
    }, [cx, cy, before]);
    assert(after && after.zoom > 1.2, `zoom ${after && after.zoom}`);
    const drift = after.cells;
    assert(drift <= 2.5, `the ground under the cursor moved ${drift.toFixed(1)} blocks`);
    // Tilt: roll the planet, then wait; the player's orientation stays (no auto-level).
    const tilt0 = await rd(() => { const r = window.__kyoob.renderer; r.rollBy(0.5); return r._levelAngle(); });
    await K(page, () => window.__kyoob.setLastInput(performance.now()));
    await page.waitForTimeout(5000);
    const tilt1 = await rd(() => window.__kyoob.renderer._levelAngle());
    assert(Math.abs(tilt0) > 0.3 && Math.abs(tilt1 - tilt0) < 0.02, `tilt ${tilt0.toFixed(2)} -> ${tilt1.toFixed(2)} (must stay)`);
    // Ambient mode starts from the player's tilt.
    const tiltA = await rd(() => { const k = window.__kyoob, r = k.renderer; k.setAmbient(true); const a = r._levelAngle(); k.setAmbient(false); return a; });
    assert(Math.abs(tiltA - tilt0) < 0.05, `ambient leveled the planet: ${tilt0.toFixed(2)} -> ${tiltA.toFixed(2)}`);
    // Ambient on and off: the zoom comes back; nothing springs back by itself.
    const z = await rd(async () => {
      const k = window.__kyoob, r = k.renderer; const z0 = r.zoom;
      k.setAmbient(true); await new Promise((ok) => setTimeout(ok, 300)); k.setAmbient(false);
      await new Promise((ok) => setTimeout(ok, 1500));
      return [z0, r.zoom];
    });
    await ctx.close();
    assert(Math.abs(z[1] / z[0] - 1) < 0.02, `zoom ${z[0].toFixed(2)} -> ${z[1].toFixed(2)} after ambient`);
    return `${notches} notches, drift ${drift.toFixed(1)} blocks, tilt ${tilt0.toFixed(2)} -> ${tilt1.toFixed(2)}`;
  });
} finally { await browser.close(); server.close(); }

// ---------- Service worker: update and offline (a copy of dist, so other tests are not touched) ----------
if (!only || only === 'sw' || 'service worker'.includes(only)) {
  const dir = fs.mkdtempSync('/tmp/c6-sw-');
  fs.cpSync('dist', dir, { recursive: true });
  const sw = await serve(dir);
  const br = await launch();
  try {
    await t('sw: service worker installs, works offline, a new release replaces the old page', async () => {
      const ctx = await br.newContext(PHONE);
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(sw.url + '/?sw=1'); await page.waitForFunction(() => window.__kyoob && window.__kyoob.state);
      await page.waitForFunction(async () => (await navigator.serviceWorker.ready) && !!navigator.serviceWorker.controller, null, { timeout: 20000 }).catch(() => {});
      if (!(await K(page, () => !!navigator.serviceWorker.controller))) { await page.reload(); await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 }); }
      const v1 = await K(page, () => window.__kyoob.build);
      // Offline: the page still loads from the cache.
      await ctx.setOffline(true);
      await page.reload(); await page.waitForFunction(() => window.__kyoob && window.__kyoob.state, null, { timeout: 30000 });
      assert((await K(page, () => window.__kyoob.build)) === v1, 'offline page');
      await ctx.setOffline(false);
      // A new release: new build id in the page and the worker, and a marker in the page.
      const v2 = 'c6new000beef';
      for (const f of ['index.html', 'sw.js']) {
        const p = path.join(dir, f);
        let txt = fs.readFileSync(p, 'utf8').split(v1).join(v2);
        if (f === 'index.html') txt = txt.replace('</body>', '<!--c6-release-2--></body>');
        fs.writeFileSync(p, txt);
      }
      await page.reload(); await page.waitForFunction(() => window.__kyoob && window.__kyoob.state, null, { timeout: 30000 });
      const html = await K(page, () => document.documentElement.outerHTML.includes('c6-release-2'));
      assert(html, 'reload did not get the new page (network-first)');
      // The browser's update check (the page also runs it on each return to the app).
      const upd = await K(page, async () => { const r = await navigator.serviceWorker.getRegistration(); try { await r.update(); return 'ok'; } catch (e) { return String(e); } });
      if (upd !== 'ok') console.log('update:', upd);
      // The new worker takes over; the page already runs the new build, so it does not reload again.
      await page.waitForFunction(() => window.__swBuild === 'c6new000beef', null, { timeout: 20000 }).catch(() => {});
      const st = await K(page, async () => { const r = await navigator.serviceWorker.getRegistration(); return { build: window.__kyoob.build, sw: window.__swBuild, caches: await caches.keys(), inst: r.installing && r.installing.state, wait: r.waiting && r.waiting.state, check: typeof window.__swCheck }; });
      // And offline after the update: the new page comes from the cache.
      await ctx.setOffline(true);
      await page.reload(); await page.waitForFunction(() => window.__kyoob && window.__kyoob.state, null, { timeout: 30000 });
      const off2 = await K(page, () => document.documentElement.outerHTML.includes('c6-release-2'));
      await ctx.close();
      assert(st.build === v2, `page build ${st.build}`);
      assert(st.caches.length === 1 && st.caches[0] === 'kyoob-' + v2, `state ${JSON.stringify(st)}`);
      assert(off2, 'offline after update served the old page');
      assert(errors.length === 0, errors.join(' | '));
      return `worker ${st.sw}, caches ${st.caches.join(',')}`;
    });
  } finally { await br.close(); sw.server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const bad = results.filter((r) => !r.ok).length;
console.log(`${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
