// Makes the app icons from a real planet render. Run after `node build.js`:
//   node tools/make-icon.mjs        (needs Google Chrome)
// 1. Renders a seeded first-world planet in the game renderer twice, on black and on white,
//    with the sky, clouds and stars hidden, and recovers a clean alpha matte from the pair.
// 2. Composes it on a saturated sky with a bold arched "kyoob" title in block materials.
// 3. Writes optimized PNGs to assets/icons/ (committed; build.js copies them to dist/icons/).
import { serve, launch } from '../test/browser/harness.js';
import sharp from 'sharp';
import fs from 'node:fs';

const OUT = 'assets/icons';
const S = 1024;

async function shootPlanet() {
  const { server, url } = await serve('dist');
  const browser = await launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: S, height: S }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      localStorage.clear();
      Math.random = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(424242);
    });
    await page.goto(url + '/dev/');
    await page.waitForFunction(() => window.__kyoob && window.__kyoob.state);
    await page.evaluate(() => {
      const k = window.__kyoob, s = k.state, r = k.renderer;
      k.ui.h.setting('sky', 'day');
      k.ui.h.setting('gfx', 'low'); // no bloom or tilt blur: a clean matte
      document.querySelectorAll('#top,#dock,#toasts,#devPanel,button').forEach((e) => { e.style.display = 'none'; });
      s.persist.shards = 1e6;
      for (let i = 0; i < 14; i++) k.S.placeCrew(s, 0, k.life.surfaceSpot());
      for (let i = 0; i < 40; i++) k.S.step(s, 0.25, { online: true });
      k.drain();
      for (const o of [r.sky, r.stars, r.halo, r.dustPts, r.meteor, r.ambient && r.ambient.group]) if (o) o.visible = false;
      r.rot.setFromEuler(new (r.planet.rotation.constructor)(0.55, -0.72, 0, 'XYZ'));
      r.planet.quaternion.copy(r.rot);
      r.dist = r.fitDistance() * 0.92; r.pan.set(0, 0); r._placeCamera();
    });
    await page.waitForTimeout(5000);
    const shots = [];
    for (const bg of ['#000000', '#ffffff']) {
      await page.evaluate((c) => {
        const k = window.__kyoob, r = k.renderer;
        r.scene.background = r.key.color.clone().set(c);
        k.pauseRender(false);
      }, bg);
      await page.waitForTimeout(700);
      await page.evaluate(() => window.__kyoob.pauseRender(true));
      shots.push(await page.screenshot());
    }
    return shots;
  } finally { await browser.close(); server.close(); }
}

// Alpha from a black and a white render of the same frame.
async function matte(black, white) {
  const b = await sharp(black).raw().toBuffer({ resolveWithObject: true });
  const w = await sharp(white).raw().toBuffer();
  const { width, height, channels } = b.info;
  const out = Buffer.alloc(width * height * 4);
  for (let i = 0, j = 0; i < width * height * channels; i += channels, j += 4) {
    const d = Math.max(w[i] - b.data[i], w[i + 1] - b.data[i + 1], w[i + 2] - b.data[i + 2]);
    const a = Math.max(0, Math.min(255, 255 - d));
    out[j + 3] = a < 6 ? 0 : a;
    for (let c = 0; c < 3; c++) out[j + c] = a ? Math.min(255, Math.round((b.data[i + c] * 255) / a)) : 0;
  }
  return sharp(out, { raw: { width, height, channels: 4 } }).trim({ threshold: 1 }).png().toBuffer();
}

// Sky: deep blue to violet to warm pink, a soft glow behind the planet, a few sparkles.
const sky = (W, H, glow = true) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 1024 1024" preserveAspectRatio="none">
  <defs><linearGradient id="s" x1="0" y1="0" x2="0.25" y2="1"><stop offset="0" stop-color="#1f6bff"/><stop offset="0.5" stop-color="#6a4cff"/><stop offset="0.82" stop-color="#c24cd8"/><stop offset="1" stop-color="#ff7ab8"/></linearGradient>
  <radialGradient id="g" cx="0.5" cy="0.44" r="0.5"><stop offset="0" stop-color="#bfe6ff" stop-opacity="0.75"/><stop offset="0.55" stop-color="#9ab8ff" stop-opacity="0.22"/><stop offset="1" stop-color="#9ab8ff" stop-opacity="0"/></radialGradient></defs>
  <rect width="1024" height="1024" fill="url(#s)"/>${glow ? '<rect width="1024" height="1024" fill="url(#g)"/>' : ''}
  ${[[120, 140, 16], [880, 190, 22], [190, 560, 10], [900, 620, 12], [560, 70, 9], [760, 90, 7], [70, 330, 7]].map(([x, y, r]) => `<path d="M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r}Z" fill="#fff" opacity="0.9"/>`).join('')}
</svg>`);

// Title: "kyoob" in pixel letters, one block material per letter, arched, with a thick dark
// outline, a bevel (light top, dark extrusion), a drop shadow and sparkles.
const F = {
  k: ['##...', '##...', '##.##', '####.', '###..', '####.', '##.##', '.....'],
  y: ['.....', '.....', '##.##', '##.##', '##.##', '.####', '...##', '####.'],
  o: ['.....', '.....', '.###.', '##.##', '##.##', '##.##', '.###.', '.....'],
  b: ['##...', '##...', '####.', '##.##', '##.##', '##.##', '####.', '.....'],
};
// [face top, face bottom, extrusion, highlight]
const MATS = [['#8ee05a', '#4aa83a', '#2e6a22', '#d8ffb0'], ['#c8ccd4', '#8a909c', '#555a66', '#ffffff'], ['#ffe066', '#f0a820', '#9a5a10', '#fff8c8'],
  ['#8ff8f0', '#2ac8d8', '#137a8a', '#e8ffff'], ['#ff6a5a', '#d82a2a', '#7a1414', '#ffd0c8']];
function title(ps = 24) {
  const word = 'kyoob', gap = ps * 0.85, depth = ps * 0.55, ol = ps * 0.42;
  const lw = 5 * ps, total = word.length * lw + (word.length - 1) * gap;
  const x0 = (S - total) / 2, y0 = 0;
  let shadow = '', outline = '', ext = '', face = '', hi = '', defs = '';
  [...word].forEach((ch, i) => {
    const m = MATS[i], c = (i - 2) / 2;
    const dy = 34 * c * c, rot = c * 7;
    const lx = x0 + i * (lw + gap), cx = lx + lw / 2, cy = y0 + 4 * ps;
    const tr = `transform="translate(0 ${dy.toFixed(1)}) rotate(${rot.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})"`;
    defs += `<linearGradient id="f${i}" gradientUnits="userSpaceOnUse" x1="0" y1="${y0}" x2="0" y2="${y0 + 7 * ps}"><stop offset="0" stop-color="${m[0]}"/><stop offset="1" stop-color="${m[1]}"/></linearGradient>`;
    let so = '', oo = '', eo = '', fo = '', ho = '';
    F[ch].forEach((row, y) => [...row].forEach((v, x) => {
      if (v !== '#') return;
      const X = lx + x * ps, Y = y0 + y * ps;
      const above = y > 0 && F[ch][y - 1][x] === '#';
      so += `<rect x="${X - ol + 10}" y="${Y - ol + 18}" width="${ps + 2 * ol}" height="${ps + 2 * ol + depth}" rx="${ol}"/>`;
      oo += `<rect x="${X - ol}" y="${Y - ol}" width="${ps + 2 * ol}" height="${ps + 2 * ol + depth}" rx="${ol * 0.9}"/>`;
      eo += `<rect x="${X - 0.6}" y="${Y + depth - 0.6}" width="${ps + 1.2}" height="${ps + 1.2}"/>`;
      fo += `<rect x="${X - 0.6}" y="${Y - 0.6}" width="${ps + 1.2}" height="${ps + 1.2}"/>`;
      if (!above) ho += `<rect x="${X + 2}" y="${Y + 2}" width="${ps - 4}" height="${ps * 0.22}" rx="${ps * 0.1}"/>`;
    }));
    shadow += `<g ${tr}>${so}</g>`;
    outline += `<g ${tr}>${oo}</g>`;
    ext += `<g ${tr} fill="${m[2]}">${eo}</g>`;
    face += `<g ${tr} fill="url(#f${i})">${fo}</g>`;
    hi += `<g ${tr} fill="${m[3]}" opacity="0.85">${ho}</g>`;
  });
  const sp = (x, y, r) => `<path d="M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r}Z" fill="#fff"/>`;
  const H = 8 * ps + 80;
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${H}" viewBox="0 -30 ${S} ${H}"><defs>${defs}</defs>
    <g fill="#1a0e3a" opacity="0.35">${shadow}</g><g fill="#1e1040">${outline}</g>${ext}${face}${hi}
    ${sp(x0 + 18, 6, 26)}${sp(x0 + total - 30, 40, 20)}${sp(S / 2 + 40, -6, 14)}</svg>`, H };
}

const png8 = (img) => img.png({ palette: true, quality: 92, effort: 10, dither: 0.6 });

const [black, white] = await shootPlanet();
const planet = await matte(black, white);
fs.mkdirSync(OUT, { recursive: true });

// Main art (1024): planet big and high, title over the lower quarter.
const pm = await sharp(planet).metadata();
const PW = 900, ph = Math.round((pm.height * PW) / pm.width);
const planetBig = await sharp(planet).resize(PW, ph).toBuffer();
const t = title(26);
const titleBuf = Buffer.from(t.svg);
const art = await sharp(sky(S, S)).composite([
  { input: planetBig, left: Math.round((S - PW) / 2), top: Math.max(0, Math.round(440 - ph / 2)) },
  { input: titleBuf, left: 0, top: S - t.H + 6 },
]).png().toBuffer();
await png8(sharp(art)).toFile(`${OUT}/icon-art.png`);
for (const [file, size] of [['icon-512.png', 512], ['icon-192.png', 192], ['apple-touch-icon.png', 180]]) {
  await png8(sharp(art).resize(size, size, { kernel: 'lanczos3' })).toFile(`${OUT}/${file}`);
}
// Maskable: full-bleed sky, planet and title inside the 80% safe circle.
const k = 0.78, MW = Math.round(PW * k), mh = Math.round(ph * k);
const tSmall = await sharp(titleBuf).resize(Math.round(S * k)).toBuffer(), tsh = Math.round(t.H * k);
const safe = await sharp(sky(S, S)).composite([
  { input: await sharp(planet).resize(MW, mh).toBuffer(), left: Math.round((S - MW) / 2), top: Math.round(470 - mh / 2) },
  { input: tSmall, left: Math.round((S - S * k) / 2), top: Math.round(S * (1 + k) / 2 - tsh + 4) },
]).png().toBuffer();
await png8(sharp(safe).resize(512, 512)).toFile(`${OUT}/icon-maskable-512.png`);
// Small (64 and 32): the planet alone, as big as it fits; a title is unreadable there.
const small = await sharp(sky(S, S)).composite([{ input: await sharp(planet).resize(940, 940, { fit: 'inside' }).toBuffer(), gravity: 'center' }]).png().toBuffer();
await png8(sharp(small).resize(64, 64, { kernel: 'lanczos3' })).toFile(`${OUT}/icon-64.png`);
await png8(sharp(small).resize(32, 32, { kernel: 'lanczos3' })).toFile(`${OUT}/favicon-32.png`);
for (const f of fs.readdirSync(OUT).filter((f) => f.endsWith('.png'))) console.log(f, (fs.statSync(`${OUT}/${f}`).size / 1024).toFixed(1), 'KB');
