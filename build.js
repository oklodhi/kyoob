// Kyoob build: one self-contained HTML file for players, one for developers,
// plus the web app kit (manifest, service worker, icons) for GitHub Pages.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { appIconSVG } from './src/art.js';

const out = 'dist';
const devOut = 'dev-build'; // outside dist/, so the web host never publishes it
fs.rmSync(out, { recursive: true, force: true });
fs.rmSync(devOut, { recursive: true, force: true });
fs.mkdirSync(devOut, { recursive: true });
fs.mkdirSync(path.join(out, 'icons'), { recursive: true });

const css = fs.readFileSync('src/style.css', 'utf8');
const shell = fs.readFileSync('src/shell.html', 'utf8');

async function bundle(entry, dev) {
  const r = await esbuild.build({
    entryPoints: [entry], bundle: true, format: 'iife', minify: !dev, write: false, target: ['es2020', 'safari16'],
    define: { __DEV__: dev ? 'true' : 'false' }, legalComments: 'none', sourcemap: dev ? 'inline' : false,
  });
  return r.outputFiles[0].text;
}

const head = (dev) => dev ? '' : `<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" sizes="192x192" href="icons/icon-192.png">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">`;

function page(js, dev) {
  // Inline scripts must not contain a closing script tag.
  const safe = js.replace(/<\/script/gi, '<\\/script');
  return shell.replace('<!--HEAD-->', head(dev)).replace('/*CSS*/', css).replace('<script>/*JS*/</script>', () => `<script>${safe}</script>`);
}

const prodJs = await bundle('src/main.js', false);
const devJs = await bundle('src/dev-entry.js', true);

// Checks: both bundles parse; the player build has no developer tools or dev save keys.
for (const [name, js] of [['player', prodJs], ['dev', devJs]]) {
  try { new vm.Script(js); } catch (e) { console.error(`Syntax error in ${name} bundle:`, e.message); process.exit(1); }
}
for (const bad of ['kyoob.dev.', 'devPanel', 'Reset dev save']) {
  if (prodJs.includes(bad)) { console.error(`Player build contains developer code: ${bad}`); process.exit(1); }
}
for (const host of ['http://', 'https://']) {
  const hits = (prodJs.match(new RegExp(host.replace(/[/:]/g, '\\$&') + '[a-z0-9.-]+', 'gi')) || []).filter((u) => !/w3\.org|threejs\.org|github\.com\/mrdoob/.test(u));
  if (hits.length) console.warn('Note: URLs in the player bundle (not fetched at run time):', [...new Set(hits)].slice(0, 5));
}

const html = page(prodJs, false);
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(devOut, 'index.html'), page(devJs, true));

// Icons
// The icon art is rendered from a real planet by tools/make-icon.mjs and kept in assets/.
const svg = fs.existsSync('assets/icon-art.png') ? fs.readFileSync('assets/icon-art.png') : Buffer.from(appIconSVG());
for (const [file, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180], ['icon-1024.png', 1024]]) {
  await sharp(svg).resize(size, size).png().toFile(path.join(out, 'icons', file));
}
// Maskable: the art inside the safe circle.
await sharp({ create: { width: 512, height: 512, channels: 4, background: '#b8d4ff' } })
  .composite([{ input: await sharp(svg).resize(400, 400).png().toBuffer(), top: 56, left: 56 }]).png()
  .toFile(path.join(out, 'icons', 'icon-maskable-512.png'));

const manifest = {
  name: 'Kyoob', short_name: 'Kyoob', description: 'A calm voxel planet to dig, collect and watch.',
  start_url: './', scope: './', display: 'standalone', orientation: 'any', background_color: '#0d1030', theme_color: '#8ec9ff',
  icons: [
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};
fs.writeFileSync(path.join(out, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));

// Service worker: cache everything at install, serve from cache, update in the background.
const files = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/icon-maskable-512.png'];
const version = crypto.createHash('sha256').update(html).digest('hex').slice(0, 12);
fs.writeFileSync(path.join(out, 'sw.js'), `const CACHE = 'kyoob-${version}';
const FILES = ${JSON.stringify(files)};
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
`);
fs.writeFileSync(path.join(out, '.nojekyll'), '');

const kb = (f) => (fs.statSync(path.join(out, f)).size / 1024).toFixed(0);
console.log(`Built: dist/index.html ${kb('index.html')} KB, ${devOut}/index.html ${(fs.statSync(path.join(devOut, 'index.html')).size / 1024).toFixed(0)} KB, sw ${version}`);
