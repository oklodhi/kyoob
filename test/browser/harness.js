// Browser test harness: static server + Chrome with a software GPU.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
export function serve(root = 'dist') {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    // /dev/ serves the developer build, which lives outside dist/.
    const base = p.startsWith('/dev/') ? 'dev-build' : root;
    if (p.startsWith('/dev/')) p = p.slice(4);
    const f = path.join(base, p);
    if (!path.resolve(f).startsWith(path.resolve(base))) { res.writeHead(403); return res.end(); }
    fs.readFile(f, (err, data) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

export const PHONE = { viewport: { width: 402, height: 874 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
export const DESKTOP = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 };

export async function launch() {
  return chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--js-flags=--expose-gc', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
}

// Opens a page and records console errors, page errors and any non-local request.
export async function open(browser, url, device, opts = {}) {
  const ctx = await browser.newContext({ ...device, timezoneId: opts.tz || 'America/Chicago' });
  if (opts.clock) await ctx.addInitScript(`Date.now = ((n) => () => n() + ${opts.clock})(Date.now.bind(Date));`);
  const page = await ctx.newPage();
  const errors = [], external = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith('http://127.0.0.1') && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u); });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__kyoob && window.__kyoob.state, null, { timeout: 30000 });
  await page.waitForTimeout(opts.settle ?? 1500);
  return { ctx, page, errors, external };
}
