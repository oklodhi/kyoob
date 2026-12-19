// Bakes the normal look of every model icon into one committed atlas:
//   assets/icons/models.webp  (8 columns of 128 px cells, alpha)
//   assets/icons/models.json  (cell order, and the hash of the model sources it was baked from)
// Run after changing models, palettes or the icon studio: node tools/bake-icons.mjs
// test/models.test.js fails while the hash is stale. Needs Google Chrome.
import * as esbuild from 'esbuild';
import sharp from 'sharp';
import fs from 'node:fs';
import { launch } from '../test/browser/harness.js';
import { atlasHash, iconEntries, ICON_SIZE } from '../src/icons3d.js';
import { sourceHash } from './source-hash.mjs';

const COLS = 8, OUT = 'assets/icons';
const entry = `
import * as THREE from 'three';
import { IconStudio, iconEntries } from './src/icons3d.js';
window.bake = () => {
  const canvas = document.createElement('canvas');
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  const st = new IconStudio(gl, { atlas: false });
  return iconEntries().map(([key, model, pal]) => st.render(key, model, pal));
};`;
const r = await esbuild.build({ stdin: { contents: entry, resolveDir: process.cwd(), loader: 'js' }, bundle: true, format: 'iife', write: false, logLevel: 'error' });
const browser = await launch();
let urls;
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => { throw e; });
  await page.setContent('<html><body></body></html>');
  await page.addScriptTag({ content: r.outputFiles[0].text });
  urls = await page.evaluate(() => window.bake());
} finally { await browser.close(); }

const keys = iconEntries().map(([k]) => k), S = ICON_SIZE, rows = Math.ceil(keys.length / COLS);
const atlas = sharp({ create: { width: COLS * S, height: rows * S, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite(urls.map((u, i) => ({ input: Buffer.from(u.split(',')[1], 'base64'), left: (i % COLS) * S, top: Math.floor(i / COLS) * S })));
fs.mkdirSync(OUT, { recursive: true });
await sharp(await atlas.png().toBuffer()).webp({ quality: 82, alphaQuality: 90, effort: 6, smartSubsample: true }).toFile(`${OUT}/models.webp`);
const index = { file: 'icons/models.webp', cols: COLS, cell: S, hash: atlasHash(), sourceHash: sourceHash(), keys };
fs.writeFileSync(`${OUT}/models.json`, JSON.stringify(index, null, 1) + '\n');
console.log(`baked ${keys.length} icons, ${(fs.statSync(`${OUT}/models.webp`).size / 1024).toFixed(1)} KB, hash ${index.hash}`);
