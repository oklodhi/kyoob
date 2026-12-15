// Kyoob: isometric icons rendered from the real 3D models, cached as images.
// Uses the main WebGL renderer and a small offscreen target, so no second context.
import * as THREE from 'three';
import { ModelBank, ARCHETYPES, CREW_LOOKS, PUCHU_LOOK } from './models.js';
import { COMPANIONS, COMPANION_COLORS, VARIANT_TINTS } from './data.js';
import { VARIANTS } from './content.js';

const MOVE_ARCH = { walk: 'quad', hop: 'hopper', fly: 'flyer', swim: 'swimmer', float: 'floater' };
const SIZE = 128;

export class IconStudio {
  constructor(gl) {
    this.gl = gl;
    this.cache = new Map();
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x9a88c8, 1.3));
    const key = new THREE.DirectionalLight(0xfff2e0, 2.2);
    key.position.set(-3, 5, 4);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xc8d8ff, 1.0);
    rim.position.set(4, 2, -4);
    this.scene.add(rim);
    this.camera = new THREE.OrthographicCamera(-0.47, 0.47, 0.47, -0.47, 0.1, 20);
    // Isometric view: from front-right, above.
    this.camera.position.set(2.2, 1.9, 3.2);
    this.camera.lookAt(0, 0.35, 0);
    this.target = new THREE.WebGLRenderTarget(SIZE, SIZE, { samples: 4 });
    this.banks = {};
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = SIZE;
    this.ctx2d = this.canvas.getContext('2d');
    this.pixels = new Uint8Array(SIZE * SIZE * 4);
  }

  bank(arch) {
    if (!this.banks[arch]) this.banks[arch] = new ModelBank(this.scene, arch, 1);
    return this.banks[arch];
  }

  // Render one model to an image. Returns a data URL (cached by key).
  render(key, arch, palette, tint = null, fit = 1) {
    if (this.cache.has(key)) return this.cache.get(key);
    for (const b of Object.values(this.banks)) { b.begin(); b.end(); }
    const bank = this.bank(arch);
    bank.begin();
    const s = 0.9 / (ARCHETYPES[arch].scale * fit);
    bank.push(new THREE.Matrix4(), palette, { t: 0.4, walk: 0, swing: -1, seed: 0.1 }, s, tint);
    bank.end();
    const gl = this.gl;
    const prevTarget = gl.getRenderTarget();
    const prevTone = gl.toneMapping;
    gl.setRenderTarget(this.target);
    gl.setClearColor(0x000000, 0);
    gl.clear();
    gl.render(this.scene, this.camera);
    gl.readRenderTargetPixels(this.target, 0, 0, SIZE, SIZE, this.pixels);
    gl.setRenderTarget(prevTarget);
    gl.toneMapping = prevTone;
    // Flip rows (WebGL reads bottom-up) and convert linear to sRGB for the page.
    const img = this.ctx2d.createImageData(SIZE, SIZE);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const si = ((SIZE - 1 - y) * SIZE + x) * 4, di = (y * SIZE + x) * 4;
      for (let c = 0; c < 3; c++) img.data[di + c] = Math.round(255 * Math.pow(this.pixels[si + c] / 255, 1 / 2.2));
      img.data[di + 3] = this.pixels[si + 3];
    }
    this.ctx2d.putImageData(img, 0, 0);
    const url = this.canvas.toDataURL('image/png');
    this.cache.set(key, url);
    return url;
  }

  companion(sp, variant = 0) {
    const c = COMPANIONS[sp];
    const [p, s] = COMPANION_COLORS[c.name] || ['#cccccc', '#999999'];
    const v = VARIANTS[variant];
    const pal = { p, s: v === 'spotted' ? '#3a3030' : s, k: '#1e1a22', w: '#ffffff' };
    return this.render(`c${sp}-${variant}`, MOVE_ARCH[c.move] || 'quad', pal, VARIANT_TINTS[v], 1.0);
  }

  crew(type, female = false) {
    const look = type === 0 && female ? { ...PUCHU_LOOK, showBow: true } : CREW_LOOKS[type];
    return this.render(`w${type}${female ? 'f' : ''}`, look.arch, look, null, 1.05);
  }

  pair() { return this.render('pair', 'heart', {}, null, 0.6); }
}
