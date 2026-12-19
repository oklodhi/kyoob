// Welcome back (engineer C): move the clock forward and return the way a player does.
// node test/browser/c6-away.mjs   (after node build.js)
import { serve, launch, PHONE } from './harness.js';
const assert = (c, m) => { if (!c) throw new Error(m); };
const { server, url } = await serve('dist');
const browser = await launch();
let bad = 0;
try {
  const ctx = await browser.newContext(PHONE);
  // A clock the test can move: Date.now() + the offset in sessionStorage (kept across reloads).
  await ctx.addInitScript(() => {
    // The offset is read once per page load: the old page's unload save keeps the old time.
    const real = Date.now.bind(Date);
    let off = Number(sessionStorage.getItem('c6clock')) || 0;
    Date.now = () => real() + off;
    window.__c6set = (o) => { off = o; sessionStorage.setItem('c6clock', String(o)); };
    // Record every toast title and sub, from the start of the page.
    window.__toasts = [];
    const hook = () => { const u = window.__kyoob && window.__kyoob.ui; if (!u) return setTimeout(hook, 5); const t = u.toast.bind(u); u.toast = (a, b, ...r) => { window.__toasts.push(`${a} | ${b}`); return t(a, b, ...r); }; };
    hook();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const boot = async () => { await page.waitForFunction(() => window.__kyoob && window.__kyoob.state); await page.waitForFunction(() => !window.__kyoob.catching, null, { timeout: 30000 }); await page.waitForTimeout(400); };
  await page.goto(url + '/'); await boot();
  // A small crew, so time away digs.
  await page.evaluate(() => { const k = window.__kyoob, s = k.state; s.persist.shards = 1e5; for (let i = 0; i < 4; i++) k.S.placeCrew(s, 1, k.life.surfaceSpot()); k.drain(); k.saveState(); });
  let offset = 0;
  const cases = [['reload', 40 * 60], ['visibility', 2 * 3600], ['reload', 8 * 3600], ['visibility', 40 * 60]];
  for (const [how, sec] of cases) {
    try {
      offset += sec * 1000;
      await page.evaluate(() => { window.__toasts = window.__toasts || []; window.__toasts.length = 0; window.__lastAway = null; });
      if (how === 'reload') {
        await page.evaluate((o) => { window.__kyoob.saveState(); sessionStorage.setItem('c6clock', String(o)); }, offset);
        await page.reload(); await boot();
      } else {
        await page.evaluate((o) => {
          const k = window.__kyoob; k.saveState();
          window.__c6set(o);
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
          document.dispatchEvent(new Event('visibilitychange'));
        }, offset);
        await page.waitForFunction(() => !window.__kyoob.catching, null, { timeout: 30000 });
        await page.waitForTimeout(400);
      }
      const r = await page.evaluate(() => ({ ev: window.__lastAway, toasts: window.__toasts.slice() }));
      const welcome = r.toasts.filter((x) => x.startsWith('Welcome back'));
      const more = r.toasts.filter((x) => /^And \d+ more/.test(x));
      assert(r.ev && Math.abs(r.ev.seconds - sec) < 120, `no away event (${JSON.stringify(r.ev)})`);
      assert(welcome.length === 1, `welcome toasts: ${JSON.stringify(r.toasts)}`);
      assert(/blocks dug/.test(welcome[0]) && /shards/.test(welcome[0]), `no numbers: ${welcome[0]}`);
      assert(!more.some((x) => Number(x.match(/\d+/)[0]) > 3), `flood: ${more}`);
      console.log(`ok   ${how} after ${sec / 60} min: ${welcome[0]} (${r.toasts.length} toasts)`);
    } catch (e) { bad++; console.log(`FAIL ${how} after ${sec / 60} min: ${e.message}`); }
  }
  // The test hook advances the game by the seconds given, through the same path.
  try {
    const r = await page.evaluate(async () => { const k = window.__kyoob, s = k.state; const d = s.level.dealt, b = s.persist.stats.blocks; const ev = await k.catchUp(3600); return { dealt: s.level.dealt - d, blocks: s.persist.stats.blocks - b, ev }; });
    assert(r.ev && r.ev.seconds === 3600 && (r.dealt > 0 || r.ev.worldEnd), `catchUp(3600): ${JSON.stringify(r)}`);
    console.log(`ok   __kyoob.catchUp(3600): ${r.blocks} blocks, summary ${r.ev.seconds} s`);
  } catch (e) { bad++; console.log(`FAIL hook: ${e.message}`); }
  if (errors.length) { bad++; console.log('FAIL page errors:', errors.join(' | ')); }
  await ctx.close();
} finally { await browser.close(); server.close(); }
process.exit(bad ? 1 : 0);
