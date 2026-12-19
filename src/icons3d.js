// Kyoob: isometric icons of the real 3D models, cached as images.
//
// The normal look of every model icon is baked once into a committed atlas
// (assets/icons/models.webp, index in assets/icons/models.json; tools/bake-icons.mjs makes both).
// The page uses the atlas when its hash matches the model sources (atlasHash below), and falls
// back to rendering with the main WebGL renderer when the atlas is missing or stale.
// Variant looks are tinted from the baked icon; only 'spotted' (it changes a color slot) renders.
import * as THREE from 'three';
import { ModelPool, ARCHETYPES, CREW_LOOKS, PUCHU_LOOK, guardLook, speciesModel, speciesPalette, resolveModel } from './models.js';
import { COMPANIONS, COMPANION_COLORS, VARIANT_TINTS } from './data.js';
import { VARIANTS } from './content.js';
import { setModelIcons } from './art.js';
import ATLAS from '../assets/icons/models.json' with { type: 'json' };

export const ICON_SIZE = 128;
const STUDIO = {
  v: 3, size: ICON_SIZE, cam: [2.2, 1.9, 3.2], look: [0, 0.35, 0], fill: 0.88,
  lights: [['hemi', 0xffffff, 0x9a88c8, 1.3], ['dir', 0xfff2e0, 2.2, [-3, 5, 4]], ['dir', 0xc8d8ff, 1.0, [4, 2, -4]]],
  pose: { t: 0.4, walk: 0, swing: -1, seed: 0.1 },
};

// Every icon of the atlas: key -> [model, palette]. Order = atlas cell order.
export function iconEntries() {
  const out = [];
  COMPANIONS.forEach((c, i) => out.push([`c${i}`, speciesModel(c.name), speciesPalette(c.name, COMPANION_COLORS[c.name], 'normal')]));
  CREW_LOOKS.forEach((look, k) => out.push([`w${k}`, look.arch, look]));
  out.push(['w0f', PUCHU_LOOK.arch, PUCHU_LOOK]);
  out.push(['guard', 'guard', guardLook(0)]);
  out.push(['pair', 'heart', {}]);
  out.push(['chest', 'chest', { p: '#a8703a', s: '#5a3a22', k: '#2a1a10', glow: '#ffd45a' }]);
  return out;
}

// FNV-1a hash of everything that decides how the icons look.
export function atlasHash() {
  const src = JSON.stringify({ STUDIO, icons: iconEntries().map(([key, model, pal]) => [key, model, pal, ARCHETYPES[model]]) });
  let h = 0x811c9dc5;
  for (let i = 0; i < src.length; i++) { h ^= src.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

export class IconStudio {
  // opts.atlas: false to always render (the bake tool), or an image URL.
  constructor(gl, opts = {}) {
    this.gl = gl;
    this.cache = new Map();
    this.scene = new THREE.Scene();
    for (const [kind, a, b, c] of STUDIO.lights) {
      if (kind === 'hemi') this.scene.add(new THREE.HemisphereLight(a, b, c));
      else { const l = new THREE.DirectionalLight(a, b); l.position.set(...c); this.scene.add(l); }
    }
    this.camera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 30);
    this.camera.position.set(...STUDIO.cam);
    this.camera.lookAt(...STUDIO.look);
    this.camera.updateMatrixWorld();
    this.target = new THREE.WebGLRenderTarget(ICON_SIZE, ICON_SIZE, { samples: 4 });
    this.pool = new ModelPool(this.scene, 256);
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = ICON_SIZE;
    this.ctx2d = this.canvas.getContext('2d', { willReadFrequently: true });
    this.pixels = new Uint8Array(ICON_SIZE * ICON_SIZE * 4);
    this.index = new Map(iconEntries().map(([key, model, pal], i) => [key, { i, model, pal }]));
    this.atlas = null;
    this.atlasState = 'none';
    if (opts.atlas !== false && ATLAS.hash && ATLAS.hash === atlasHash() && typeof Image !== 'undefined') {
      this.atlasState = 'loading';
      const img = new Image();
      img.onload = () => { this.atlas = img; this.atlasState = 'ready'; };
      img.onerror = () => { this.atlasState = 'missing'; };
      img.src = opts.atlas || ATLAS.file;
    } else if (ATLAS.hash) this.atlasState = 'stale';
    setModelIcons((key, variant) => (variant && key[0] === 'c' ? this.companion(Number(key.slice(1)), Math.max(0, VARIANTS.indexOf(variant))) : this.byKey(key)));
  }

  // Render one model to an image. Returns a data URL (cached by key). The camera fits the
  // model's bounds, so every model fills the tile the same way.
  render(key, model, palette, tint = null) {
    if (this.cache.has(key)) return this.cache.get(key);
    const m = resolveModel(model);
    this.pool.begin();
    this.pool.push(m, new THREE.Matrix4().makeRotationY(m.iconYaw), palette, STUDIO.pose, 1 / m.scale, tint);
    this.pool.end();
    this.fit(m);
    const gl = this.gl;
    const prevTarget = gl.getRenderTarget();
    gl.setRenderTarget(this.target);
    gl.setClearColor(0x000000, 0);
    gl.clear();
    gl.render(this.scene, this.camera);
    gl.readRenderTargetPixels(this.target, 0, 0, ICON_SIZE, ICON_SIZE, this.pixels);
    gl.setRenderTarget(prevTarget);
    // Flip rows (WebGL reads bottom-up) and convert linear to sRGB for the page.
    const S = ICON_SIZE, img = this.ctx2d.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const si = ((S - 1 - y) * S + x) * 4, di = (y * S + x) * 4;
      for (let c = 0; c < 3; c++) img.data[di + c] = Math.round(255 * Math.pow(this.pixels[si + c] / 255, 1 / 2.2));
      img.data[di + 3] = this.pixels[si + 3];
    }
    this.ctx2d.putImageData(img, 0, 0);
    const url = this.canvas.toDataURL('image/png');
    this.cache.set(key, url);
    return url;
  }

  // Fit the orthographic camera to the drawn parts (their box corners, in camera space).
  fit() {
    const cam = this.camera, inv = cam.matrixWorldInverse, v = new THREE.Vector3(), M = new THREE.Matrix4();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const mesh of this.pool.meshes) {
      const size = mesh.geometry.attributes.iSize;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, M);
        for (let c = 0; c < 8; c++) {
          v.set((c & 1 ? 0.5 : -0.5) * size.getX(i), (c & 2 ? 0.5 : -0.5) * size.getY(i), (c & 4 ? 0.5 : -0.5) * size.getZ(i)).applyMatrix4(M).applyMatrix4(inv);
          x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
        }
      }
    }
    const half = Math.max(x1 - x0, y1 - y0) / 2 / STUDIO.fill, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    cam.left = cx - half; cam.right = cx + half; cam.top = cy + half; cam.bottom = cy - half;
    cam.updateProjectionMatrix();
  }

  // One atlas cell as a data URL, tinted toward a variant color (dark pixels keep their color).
  fromAtlas(key, entry, tint) {
    if (this.cache.has(key)) return this.cache.get(key);
    const S = ICON_SIZE, cols = ATLAS.cols, c = this.ctx2d;
    c.clearRect(0, 0, S, S);
    c.drawImage(this.atlas, (entry.i % cols) * S, Math.floor(entry.i / cols) * S, S, S, 0, 0, S, S);
    if (tint) {
      const t = new THREE.Color(tint), tr = t.r * 255, tg = t.g * 255, tb = t.b * 255;
      const img = c.getImageData(0, 0, S, S), d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        if (!d[i + 3]) continue;
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (lum < 46) continue;
        const shade = Math.min(1.15, Math.max(0.35, lum / 175));
        d[i] += (tr * shade - d[i]) * 0.45; d[i + 1] += (tg * shade - d[i + 1]) * 0.45; d[i + 2] += (tb * shade - d[i + 2]) * 0.45;
      }
      c.putImageData(img, 0, 0);
    }
    const url = this.canvas.toDataURL('image/png');
    this.cache.set(key, url);
    return url;
  }

  // An icon by atlas key (c<species>, w<type>, w0f, guard, pair, chest), with an optional tint.
  byKey(key, tint = null, cacheKey = key) {
    const e = this.index.get(key);
    if (!e) return null;
    if (this.atlas) return this.fromAtlas(cacheKey, e, tint);
    return this.render(cacheKey, e.model, e.pal, tint);
  }

  companion(sp, variant = 0) {
    const c = COMPANIONS[sp];
    const v = VARIANTS[variant] || 'normal';
    if (v === 'spotted') return this.render(`c${sp}-${variant}`, speciesModel(c.name), speciesPalette(c.name, COMPANION_COLORS[c.name], v));
    return this.byKey(`c${sp}`, VARIANT_TINTS[v], `c${sp}-${variant}`);
  }

  crew(type, female = false) { return this.byKey(type === 0 && female ? 'w0f' : `w${type}`); }
  guard() { return this.byKey('guard'); }
  chest() { return this.byKey('chest'); }
  pair() { return this.byKey('pair'); }
}
