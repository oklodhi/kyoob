// Renders the app icon art from a real planet in the game renderer, then adds the title.
// Run: node tools/make-icon.mjs   (needs Google Chrome). Output: assets/icon-art.png
import { serve, launch } from '../test/browser/harness.js';
import sharp from 'sharp';
import fs from 'node:fs';

const { server, url } = await serve('dist');
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1024, height: 1024 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.addInitScript(() => {
  // A fixed seed with a pretty first world, day light, no HUD.
  localStorage.clear();
  Math.random = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(424242);
});
await page.goto(url + '/dev/');
await page.waitForFunction(() => window.__kyoob && window.__kyoob.state);
await page.evaluate(() => {
  const k = window.__kyoob, s = k.state;
  k.ui.h.setting('sky', 'day');
  k.ui.h.setting('gfx', 'high');
  document.querySelectorAll('#top,#dock,#toasts,#devPanel,button').forEach((e) => { e.style.display = 'none'; });
  s.persist.shards = 1e6;
  for (let i = 0; i < 14; i++) k.S.placeCrew(s, 0, k.life.surfaceSpot());
  for (let i = 0; i < 40; i++) k.S.step(s, 0.25, { online: true });
  k.drain();
  const r = k.renderer;
  r.rot.setFromEuler(new (r.planet.rotation.constructor)(0.55, -0.72, 0, 'XYZ'));
  r.planet.quaternion.copy(r.rot);
  r.dist = r.fitDistance() * 1.0; r.pan.set(0, -7); r._placeCamera();
});
await page.waitForTimeout(6000);
const shot = await page.screenshot();
await browser.close(); server.close();

// Title: chunky block letters, white with a deep purple outline and a 3D drop.
const F = {
  k: ['##...', '##...', '##.##', '####.', '###..', '####.', '##.##', '.....'],
  y: ['.....', '.....', '##.##', '##.##', '##.##', '.####', '...##', '####.'],
  o: ['.....', '.....', '.###.', '##.##', '##.##', '##.##', '.###.', '.....'],
  b: ['##...', '##...', '####.', '##.##', '##.##', '##.##', '####.', '.....'],
};
const word = 'kyoob', ps = 27, gap = 24, depth = 12, ol = 9;
const w = word.length * (5 * ps + gap) - gap, x0 = (1024 - w) / 2, y0 = 1024 - 8 * ps - 46;
let back = '', mid = '', front = '';
[...word].forEach((ch, i) => F[ch].forEach((row, y) => [...row].forEach((c, x) => {
  if (c !== '#') return;
  const X = x0 + i * (5 * ps + gap) + x * ps, Y = y0 + y * ps;
  back += `<rect x="${X - ol}" y="${Y - ol}" width="${ps + 2 * ol}" height="${ps + 2 * ol + depth}" rx="10" fill="#2e1a5e"/>`;
  mid += `<rect x="${X - 0.5}" y="${Y + depth - 0.5}" width="${ps + 1}" height="${ps + 1}" fill="#7a5cf0"/>`;
  front += `<rect x="${X - 0.5}" y="${Y - 0.5}" width="${ps + 1}" height="${ps + 1}" fill="url(#tg)"/>`;
})));
const title = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">
  <defs><linearGradient id="tg" gradientUnits="userSpaceOnUse" x1="0" y1="${y0}" x2="0" y2="${y0 + 7 * ps}"><stop offset="0" stop-color="#ffffff"/><stop offset="0.55" stop-color="#f3f0ff"/><stop offset="1" stop-color="#ffd2ec"/></linearGradient></defs>
  <g>${back}</g><g>${mid}</g><g>${front}</g></svg>`);
fs.mkdirSync('assets', { recursive: true });
await sharp(shot).composite([{ input: title }]).png().toFile('assets/icon-art.png');
console.log('wrote assets/icon-art.png');
