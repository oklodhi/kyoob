// Kyoob: the living sky and ground of each face. Weather, layered clouds, small life,
// and the particles that confirm each action. Each face has its own weather and life.
// Gravity on a face points into that face: everything falls along -normal.
import * as THREE from 'three';
import { GAME } from './content.js';
import { MATERIALS, MAT, MAT_COLORS, CLOUD_TINTS } from './data.js';
import { FACES, chimneyCell, structureLive } from './world.js';

const HALF = GAME.planet / 2;
export const CEIL_H = GAME.margin + 3;      // highest point for clouds, weather and flyers
const PER_FACE_WEATHER = 150;
const PER_FACE_LIFE = 36;                   // small life per face: kept low on purpose
// L4 soft-block effects: a fixed ring of point slots at the end of the one Points buffer. A burst
// takes the next slots and overwrites the oldest when full, so many breaks at once never cost more
// than FX_N points and nothing is allocated per break or per frame.
const FX_N = 144;
// X2 rare-scene glows (design-r7 item 14): GLOW_N fixed slots after the fx ring, one soft glow point
// per lantern (≤ 30) and one for the star block. life.js writes them each frame (glowBegin, glow).
export const GLOW_N = 32;
// W3 lightning bolt (design-r7 item 18): BOLT_N fixed slots after the glows, in the same Points
// draw. One bolt at a time (a new strike replaces it): a jagged line of glow points from the cloud
// line down to the struck block, flickering for BOLT_LIFE s. Shown with reduce motion too (no
// screen flash then; main.js). No allocation per strike or per frame.
export const BOLT_N = 48;
const BOLT_LIFE = 0.24, BOLT_KINKS = 7, BOLT_H = 11; // seconds; bends; height of the top over the block
const FX_BURSTS_PER_SEC = 12;               // more breaks than this in a second: the rest show no burst
// Which materials break with their own look. Visual only: keyed by material name (data.js MATERIALS),
// never by block id. n: points per burst (≤ 20, design-r7 item 4 budget); low quality halves it.
export const SOFT_FX = {
  leaves: { id: 1, n: 12, speed: 1.3, grav: 1.4, drag: 1.6, life: [1.3, 2.0], size: [0.11, 0.17], flutter: 1.1, grow: 0, alpha: 1 },
  glass: { id: 2, n: 14, speed: 3.4, grav: 9.8, drag: 0.2, life: [0.45, 0.75], size: [0.06, 0.1], flutter: 0, grow: 0, alpha: 0.95, glow: 1.35 },
  snow: { id: 3, n: 10, speed: 0.9, grav: 0.25, drag: 2.6, life: [0.8, 1.15], size: [0.18, 0.26], flutter: 0.25, grow: 0.9, alpha: 0.85 },
};
// A1 crew work effects (design-r7 item 2), in the same fx ring: a dust puff for each Goalem fist
// hit, sparks from a working Minecrate Drill. Own per-second cap (shared by all crew), skipped off
// screen; the caller skips them with reduce motion. A2-A4 add their kinds here (ids 6+).
// L4 soft bursts come first: a work effect only takes free slots (never a live one), and none starts
// while WORK_FX_MAX_LIVE or more of the ring is in use.
const WORK_FX_PER_SEC = 16;                 // more puffs/sprays than this in a second: the rest show nothing
const WORK_FX_MAX_LIVE = 0.5;               // share of the fx ring in use above which work effects skip
export const WORK_FX = {
  dust: { id: 4, n: 5, speed: 0.9, grav: 0.5, drag: 2.4, life: [0.45, 0.7], size: [0.12, 0.18], flutter: 0, grow: 1.1, alpha: 0.8 },
  spark: { id: 5, n: 4, speed: 2.6, grav: 5.5, drag: 0.6, life: [0.22, 0.38], size: [0.07, 0.11], flutter: 0, grow: 0, alpha: 1, glow: 1.6 },
  ember: { id: 8, n: 4, speed: 2.2, grav: 4.5, drag: 0.7, life: [0.3, 0.5], size: [0.07, 0.12], flutter: 0, grow: 0, alpha: 1, glow: 1.7 }, // A4: Netheright Bore
};
const SPARK_COLORS = ['#ffd27a', '#fff2c0', '#ff9a3a'];
// A2 TNT blast (design-r7 item 2), in the same fx ring under the A1 rule (free slots only, none while
// half the ring is in use). A full blast is one flash point and BLAST_CHIPS chips, at most
// BLAST_FULL_PER_SEC a second on the whole planet; more blasts in that second show BLAST_SMALL chips.
// No lights, no shadows, no camera shake; the caller drops the flash with reduce motion.
const BLAST_FULL_PER_SEC = 4, BLAST_CHIPS = 12, BLAST_SMALL = 3;
export const BLAST_FX = {
  chip: { id: 6, n: BLAST_CHIPS, speed: 3.8, grav: 7.5, drag: 0.4, life: [0.5, 0.85], size: [0.08, 0.14], flutter: 0, grow: 0, alpha: 1 },
  flash: { id: 7, n: 1, speed: 0, grav: 0, drag: 0, life: [0.16, 0.2], size: [1.2, 1.4], flutter: 0, grow: 0.9, alpha: 0.95, glow: 1.8 },
};
const BLAST_COLORS = ['#5a4a42', '#8a8580'], FLASH_COLORS = ['#fff2c0']; // [1]: the blasted block's color, set per blast
// A4 Netheright Bore and Void Engine (design-r7 item 2), under the A1 rule and the A1 per-second cap
// (free slots only, none while half the ring is in use, skipped off screen; the caller skips them with
// reduce motion). Ember (WORK_FX.ember): the Bore's drill sparks, from life.js _workFx. Void chips:
// when a Void Engine breaks its block, VOID_CHIPS pieces start inside the block and are pulled
// straight into the Void core (inward, not outward): each one's 'up' is set away from the core, so
// the ring's gravity step accelerates it toward the core, and its life ends before it gets there.
const EMBER_COLORS = ['#ff7a1a', '#ffd04a', '#ff3a1a'];
const VOID_CHIPS = 8, VOID_PULL = 7, VOID_V0 = 0.6, VOID_REACH = 0.85; // pull (blocks/s²), start speed, share of the way covered in its life
export const VOID_FX = { chip: { id: 9, n: VOID_CHIPS, speed: 0, grav: VOID_PULL, drag: 0, life: [0.3, 0.3], size: [0.08, 0.13], flutter: 0, grow: -0.6, alpha: 1, glow: 1.25 } };
const VOID_COLORS = ['#8a8580', '#b07aff']; // [0]: the broken block's color, set per break; 30% purple
const FX_BY_ID = [null, SOFT_FX.leaves, SOFT_FX.glass, SOFT_FX.snow, WORK_FX.dust, WORK_FX.spark, BLAST_FX.chip, BLAST_FX.flash, WORK_FX.ember, VOID_FX.chip];
export const softFxOf = (matName) => SOFT_FX[matName] || null;

// Face frame in planet space: normal n, tangents t1 and t2 (match world.js FACES order).
export const FRAMES = FACES.map((F) => {
  const n = new THREE.Vector3(); n.setComponent(F.axis, F.sign);
  const t1 = new THREE.Vector3(); t1.setComponent(F.u, 1);
  const t2 = new THREE.Vector3(); t2.setComponent(F.v, 1);
  return { n, t1, t2 };
});
// Point over face f: tangent coords a, b in -HALF..HALF, height h above the core surface.
export function facePoint(f, a, b, h, out = new THREE.Vector3()) {
  const { n, t1, t2 } = FRAMES[f];
  return out.copy(n).multiplyScalar(HALF + h).addScaledVector(t1, a).addScaledVector(t2, b);
}

const WEATHER_LOOK = {
  clear: { color: '#ffffff', size: 0, speed: 0 },
  rain: { color: '#9ad0ff', size: 0.16, speed: 10, alpha: 0.7 },
  snow: { color: '#ffffff', size: 0.24, speed: 1.3, drift: 0.6 },
  petals: { color: '#ffb3d1', size: 0.22, speed: 0.9, drift: 1.0 },
  fireflies: { color: '#fff27a', size: 0.2, speed: 0, glow: 1 },
  dust: { color: '#e8d2a0', size: 0.14, speed: 0.4, drift: 1.4 },
  bubbles: { color: '#cff4ff', size: 0.18, speed: -0.9 },
  embers: { color: '#ff8a3a', size: 0.17, speed: -1.2, glow: 1 },
  ash: { color: '#9a9aa0', size: 0.18, speed: 0.6, drift: 0.5 },
  motes: { color: '#d8b8ff', size: 0.16, speed: 0, glow: 1 },
  starfall: { color: '#ffffff', size: 0.22, speed: 15, glow: 1 },
};

// Square points, voxel style. Size in world units; color and alpha per point.
function pointsMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uScale: { value: 400 } },
    vertexShader: `uniform float uScale; attribute float aSize; attribute vec4 aCol; varying vec4 vCol;
      void main(){ vCol = aCol; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
    // Round, soft particles: weather reads as drops, flakes and motes, not boxes.
    fragmentShader: `varying vec4 vCol; void main(){ float d = length(gl_PointCoord - 0.5); if (vCol.a < 0.01 || d > 0.5) discard;
      float edge = smoothstep(0.5, 0.18, d); gl_FragColor = vec4(vCol.rgb * (0.95 + 0.15 * (1.0 - d * 2.0)), vCol.a * edge); }`,
  });
}

export class Ambient {
  constructor(renderer) {
    this.r = renderer;
    this.group = new THREE.Group();
    renderer.planet.add(this.group);
    this.time = 0;
    // Points: weather + life in one draw call.
    this.FX0 = PER_FACE_WEATHER * 6 + PER_FACE_LIFE * 6; // first soft-block fx slot
    this.GLOW0 = this.FX0 + FX_N;    // first rare-scene glow slot (X2)
    this.BOLT0 = this.GLOW0 + GLOW_N; // first lightning bolt slot (W3)
    this.N = this.BOLT0 + BOLT_N;
    this.glowN = 0;
    this.boltT = 0; this.boltLife = 0;   // a bolt shows while boltT < boltLife
    this.boltKink = new Float32Array((BOLT_KINKS + 1) * 2); // tangent offsets of the bends (0 at both ends)
    this.boltCount = 0;                  // bolts started (tests)
    this.boltDrawn = 0;                  // bolt points drawn in the last frame (tests)
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.N * 3);
    this.size = new Float32Array(this.N);
    this.col = new Float32Array(this.N * 4);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4));
    this.ptsMat = pointsMaterial();
    this.points = new THREE.Points(geo, this.ptsMat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.group.add(this.points);
    this.wp = Array.from({ length: PER_FACE_WEATHER * 6 }, (_, i) => ({ f: Math.floor(i / PER_FACE_WEATHER), a: 0, b: 0, h: Math.random() * CEIL_H, s: Math.random() }));
    this.lp = Array.from({ length: PER_FACE_LIFE * 6 }, (_, i) => ({ f: Math.floor(i / PER_FACE_LIFE), kind: null, t: Math.random() * 5, life: 0 }));
    this.faceWeather = Array(6).fill('clear'); // what each face shows: the sim's weather (W1), or an override
    // W1: the weather is part of the sim (sim.js weatherAt, staggered per face). main sets
    // weatherSource to a function returning the sim's 6 kinds; read every frame (an array read).
    this.weatherSource = null;
    this.weatherOverride = null; // a rare event (or dev) shows one kind on every face until cleared
    this.night = false;
    this._setupDebris();
    this._setupSoftFx();
    this.clouds = [];
    // Face vibe (0.1..1): main sets vibeSource; read once a second, never per particle.
    this.vibeSource = null;
    this.faceVibe = [1, 1, 1, 1, 1, 1];
    this._vibeT = 0;
    this.cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.95, vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0.14 });
  }

  // ---------- world ----------
  setWorld(w) {
    this.w = w;
    this.fam = w.family;
    this.clearSoftFx(); // a new world: no bursts from the old one
    if (this.boltLife > 0) this.boltT = this.boltLife; // nor its bolt (cleared on the next frame)
    for (const p of this.wp) { this._discSpot(p); p.h = Math.random() * CEIL_H; }
    this.weatherOverride = null; this._readWeather(); // a new world shows its own weather (as the old re-roll did)
    this._vibeT = 0; this._readVibe();
    this._buildEmitters();
    this._buildClouds();
  }

  // A random spot on a round area of the face (uniform over the disc).
  _discSpot(p) {
    const r = HALF * 1.05 * Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2;
    p.a = Math.cos(a) * r; p.b = Math.sin(a) * r;
  }

  // The shown weather per face: the override (shown as is, day or night), else the sim's kind.
  // The sim's fireflies show only at night (the view's day/night; the sim's kind stays 'fireflies').
  _readWeather() {
    const src = this.weatherSource ? this.weatherSource() : null;
    for (let f = 0; f < 6; f++) {
      if (this.weatherOverride) { this.faceWeather[f] = this.weatherOverride; continue; }
      const k = (src && src[f]) || 'clear';
      this.faceWeather[f] = k === 'fireflies' && !this.night ? 'clear' : k;
    }
  }
  setFaceWeatherAll(kind) { this.weatherOverride = kind; this._readWeather(); }
  clearWeatherOverride() { this.weatherOverride = null; this._readWeather(); }

  // Ground height (above the core surface) under tangent coords a, b on face f.
  groundAt(f, a, b) {
    const P = GAME.planet;
    const u = Math.max(0, Math.min(P - 1, Math.floor(a + HALF))), v = Math.max(0, Math.min(P - 1, Math.floor(b + HALF)));
    const h = this.w.heights ? this.w.heights[f][u * P + v] : 0;
    return Math.max(0, h) + 1;
  }

  // Vibe per face, cached: refreshed at most once a second. Also drops dead chimneys.
  _readVibe() {
    const v = this.vibeSource ? this.vibeSource() : null;
    this.faceVibe = Array.isArray(v) && v.length === 6 ? v.slice() : [1, 1, 1, 1, 1, 1];
    if (this.emit) for (const e of this.emit) if (e.smokeAll) e.smoke = e.smokeAll.filter((k) => structureLive(this.w, k.s)).map((k) => k.p);
  }

  // Small life per face, from places in the world: chimneys, ponds, trees and open ground.
  _buildEmitters() {
    const w = this.w, P = GAME.planet;
    this.emit = Array.from({ length: 6 }, () => ({ smoke: [], smokeAll: [], pond: [], tree: [], ground: [] }));
    // Chimney smoke: one emitter per home. It stops when the chimney block breaks (see _readVibe).
    for (const s of w.structures) {
      const top = chimneyCell(w, s);
      if (top < 0) continue;
      const p = this.r.cellPos(top).add(FRAMES[s.face].n.clone().multiplyScalar(0.8));
      this.emit[s.face].smokeAll.push({ s, p });
    }
    for (const e of this.emit) e.smoke = e.smokeAll.filter((k) => structureLive(w, k.s)).map((k) => k.p);
    for (let f = 0; f < 6; f++) {
      const H = w.heights[f];
      for (let k = 0; k < 400; k++) {
        const u = Math.floor(Math.random() * P), v = Math.floor(Math.random() * P), h = H[u * P + v];
        const a = u - HALF + 0.5, b = v - HALF + 0.5;
        if (h < 0 && this.emit[f].pond.length < 6) this.emit[f].pond.push({ a, b, h: 0.5 });
        else if (h >= 0 && this.emit[f].ground.length < 8) this.emit[f].ground.push({ a, b, h: h + 1.2 });
      }
    }
    for (let i = 0; i < w.N && i < 400000; i += 7) {
      if (w.type[i] !== MAT.leaves && w.type[i] !== MAT.mushroom) continue;
      const p = this.r.cellPos(i);
      const ax = Math.abs(p.x) > Math.abs(p.y) ? (Math.abs(p.x) > Math.abs(p.z) ? 0 : 2) : (Math.abs(p.y) > Math.abs(p.z) ? 1 : 2);
      const f = ax * 2 + (p.getComponent(ax) > 0 ? 1 : 0);
      if (this.emit[f].tree.length < 6) this.emit[f].tree.push(p);
    }
  }

  // Life kinds per family. Each face spawns from its own emitters.
  _lifeKind(f) {
    const e = this.emit[f], fam = this.fam, n = this.night;
    const opts = [];
    if (e.smoke.length) opts.push('smoke');
    if (e.pond.length) opts.push(fam >= 5 ? 'ember' : 'fish', fam >= 5 ? 'ember' : 'sparkle');
    if (e.tree.length && fam <= 4) opts.push('leaf');
    if (e.ground.length) opts.push(n ? 'firefly' : fam <= 2 ? 'butterfly' : fam === 3 ? 'snowpuff' : fam >= 7 ? 'mote' : 'dust');
    return opts.length ? opts[Math.floor(Math.random() * opts.length)] : null;
  }

  // ---------- clouds: boxy, per face, tap tap poof ----------
  _buildClouds() {
    for (const c of this.clouds) { this.group.remove(c.mesh); c.mesh.geometry.dispose(); c.mesh.material.dispose(); } // each cloud owns a cloned material
    this.clouds = [];
    const tint = CLOUD_TINTS[this.fam][this.night ? 1 : 0];
    this.cloudMat.color.set(tint); this.cloudMat.emissive.set(tint);
    for (let f = 0; f < 6; f++) for (let k = 0; k < GAME.cloudsPerFace; k++) { const c = this._makeCloud(f); c.k = k; this.clouds.push(c); }
  }

  _tintClouds() {
    const tint = CLOUD_TINTS[this.fam][this.night ? 1 : 0];
    for (const c of this.clouds) { c.mesh.material.color.set(tint); c.mesh.material.emissive.set(tint); c.mesh.material.emissiveIntensity = this.night ? 0.05 : 0.12; }
  }

  _makeCloud(f) {
    // A soft, layered cloud in the block style: a wide flat base from a few overlapping
    // ovals, then smaller tiers on top. Each row of cells is one long slab, so the cloud
    // reads as one body, not a heap of cubes. Bevels stay small. Shading is lighter on top.
    const cs = 1.0;
    const W = 9 + Math.floor(Math.random() * 6), D = 5 + Math.floor(Math.random() * 3);
    const blobs = [];
    const nb = 2 + Math.floor(Math.random() * 3);
    for (let k = 0; k < nb; k++) blobs.push({ x: (Math.random() - 0.5) * W * 0.55, z: (Math.random() - 0.5) * D * 0.4, rx: W * (0.28 + Math.random() * 0.22), rz: D * (0.32 + Math.random() * 0.2) });
    const inside = (x, z, shrink) => blobs.some((o) => ((x - o.x) / Math.max(0.5, o.rx - shrink)) ** 2 + ((z - o.z) / Math.max(0.5, o.rz - shrink)) ** 2 <= 1);
    // Three tiers stacked flush. Only outer faces are drawn, so the cloud is one solid
    // body with a stepped outline: no grooves between rows, no rounded corners.
    const tiers = [
      { shrink: 0, y0: 0, y1: 0.8 },
      { shrink: 1.4 + Math.random() * 0.6, y0: 0.8, y1: 1.45 },
      { shrink: 3 + Math.random() * 0.8, y0: 1.45, y1: 1.95 },
    ];
    const RW = Math.ceil(W) + 1, RD = Math.ceil(D) + 1;
    const mask = tiers.map((t) => {
      const m = new Set();
      for (let j = -RD; j <= RD; j++) for (let i = -RW; i <= RW; i++) if (inside(i * cs, j * cs, t.shrink)) m.add(i + ',' + j);
      return m;
    });
    const P = [], N = [];
    const quad = (v, n) => { // v: 4 corners, counter-clockwise seen from n
      for (const k of [0, 1, 2, 0, 2, 3]) { P.push(...v[k]); N.push(...n); }
    };
    tiers.forEach((t, ti) => {
      const m = mask[ti], above = mask[ti + 1], below = mask[ti - 1];
      for (const key of m) {
        const [i, j] = key.split(',').map(Number);
        const x0 = (i - 0.5) * cs, x1 = (i + 0.5) * cs, z0 = (j - 0.5) * cs, z1 = (j + 0.5) * cs, y0 = t.y0, y1 = t.y1;
        if (!above || !above.has(key)) quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0]);
        if (!below || !below.has(key)) quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]);
        if (!m.has(i + 1 + ',' + j)) quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0]);
        if (!m.has(i - 1 + ',' + j)) quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]);
        if (!m.has(i + ',' + (j + 1))) quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]);
        if (!m.has(i + ',' + (j - 1))) quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1]);
      }
    });
    if (!P.length) quad([[-1, 0.8, 1], [1, 0.8, 1], [1, 0.8, -1], [-1, 0.8, -1]], [0, 1, 0]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    geo.translate(0, -0.6, 0);
    // Vertex shading: a cool, darker belly and a bright top.
    const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const y = Math.min(1, Math.max(0, (pos.getY(i) + 0.6) / 2.0));
      const k = 0.74 + 0.26 * Math.pow(y, 0.7);
      col[i * 3] = k * 0.97; col[i * 3 + 1] = k * 0.98; col[i * 3 + 2] = Math.min(1, k * 1.04);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mesh = new THREE.Mesh(geo, this.cloudMat.clone());
    mesh.castShadow = true;
    this.group.add(mesh);
    const wind = new THREE.Vector2(Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(0.2 + Math.random() * 0.15);
    return { f, mesh, a: (Math.random() * 2 - 1) * HALF, b: (Math.random() * 2 - 1) * HALF, h: CEIL_H - 1.6 - Math.random() * 1.2, wind, taps: 0, tapT: 0, gone: 0, wobble: 0, fade: 1, r: Math.max(W, D) * 0.55, spin: Math.random() * Math.PI * 2 };
  }

  // A popped cloud comes back at a random time. Faces with wet or busy weather grow clouds
  // sooner (30 to 90 s). Clear faces take 2 to 4 minutes.
  // A dug face (low vibe) grows its clouds back more slowly.
  _respawnSec(f) {
    const wx = this.faceWeather[f];
    const slow = 1 / Math.max(0.1, this.faceVibe[f]);
    if (wx === 'rain' || wx === 'snow' || wx === 'ash' || wx === 'bubbles') return (30 + Math.random() * 60) * slow;
    if (wx === 'clear') return (120 + Math.random() * 120) * slow;
    return (60 + Math.random() * 90) * slow;
  }

  // Clouds a face may hold at its vibe: round(cloudsPerFace * vibe). The rest stay away
  // (held) until the face recovers, so a dug face has fewer clouds.
  _cloudHeld(c) { return c.k >= Math.round(GAME.cloudsPerFace * this.faceVibe[c.f]); }

  // Tap 1: the cloud wobbles. Tap 2 within 2 s: poof.
  tapCloud(c) {
    if (c.gone > 0) return 'none';
    if (c.taps && this.time - c.tapT < 2) {
      c.taps = 0; c.gone = this._respawnSec(c.f);
      const p = c.mesh.position.clone();
      this.chips(p, FRAMES[c.f].n, new THREE.Color(c.mesh.material.color), 22, 3.2, 0.45);
      // Every cloud on the planet gone at the same time: the sky is clear. Clouds that a dug
      // face cannot hold (held) do not count, so Blue Sky still works with fewer clouds.
      return this.clouds.every((k) => k.gone > 0 || k.held) ? 'clear' : 'poof';
    }
    c.taps = 1; c.tapT = this.time; c.wobble = 1;
    this.chips(c.mesh.position.clone(), FRAMES[c.f].n, new THREE.Color(c.mesh.material.color), 5, 1.2, 0.3);
    return 'wobble';
  }

  _stepClouds(dt) {
    const camZ = this.r.camera.position;
    for (const c of this.clouds) {
      // A held cloud fades out and stays away while the face's vibe is too low for it.
      if (this._cloudHeld(c)) {
        if (!c.held && c.gone <= 0 && c.mesh.visible && c.fade > 0.02) { c.fade = Math.max(0, c.fade - dt * 0.5); c.mesh.material.opacity = 0.94 * c.fade; continue; }
        c.held = true; c.mesh.visible = false; c.taps = 0; c.fade = 0; continue;
      }
      c.held = false;
      if (c.gone > 0) { c.gone -= dt; c.mesh.visible = false; if (c.gone <= 0) { c.a = -c.wind.x * (HALF + 4) * 1.2; c.b = -c.wind.y * (HALF + 4) * 1.2; c.fade = 0; } continue; }
      c.a += c.wind.x * dt; c.b += c.wind.y * dt;
      // Leave the face, then come back from the other side.
      const lim = HALF + 3;
      if (Math.abs(c.a) > lim || Math.abs(c.b) > lim) { c.a = -Math.sign(c.a) * Math.min(lim, Math.abs(c.a)) * 0.98; c.b = -Math.sign(c.b) * Math.min(lim, Math.abs(c.b)) * 0.98; c.fade = 0; }
      c.fade = Math.min(1, c.fade + dt * 0.4);
      const edge = Math.min(1, (lim - Math.max(Math.abs(c.a), Math.abs(c.b))) / 3);
      facePoint(c.f, c.a, c.b, c.h, c.mesh.position);
      const F = FRAMES[c.f];
      c.mesh.quaternion.setFromUnitVectors(_up, F.n);
      c.mesh.rotateY(c.spin); // each cloud keeps its own heading on the face
      c.wobble = Math.max(0, c.wobble - dt * 1.5);
      const s = 1 + Math.sin(this.time * 18) * 0.08 * c.wobble;
      c.mesh.scale.set(s, 1 / s, s);
      // Fade near the camera, so a deep zoom never sits inside a cloud.
      const wp = c.mesh.getWorldPosition(_v1);
      const near = Math.min(1, Math.max(0, (wp.distanceTo(camZ) - 6) / 10));
      c.mesh.material.opacity = 0.94 * c.fade * Math.max(0, edge) * near;
      c.mesh.visible = c.mesh.material.opacity > 0.02;
    }
  }

  // ---------- action particles ----------
  _setupDebris() {
    this.DN = 260;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.7 });
    this.debris = new THREE.InstancedMesh(geo, mat, this.DN);
    this.debris.count = 0;
    this.debris.frustumCulled = false;
    this.debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.debris);
    this.chipList = [];
  }

  // n chips fly out from p along the face normal n0, then fall back into the face.
  chips(p, n0, color, n = 8, speed = 2.2, size = 0.2) {
    for (let i = 0; i < n; i++) {
      if (this.chipList.length >= this.DN) this.chipList.shift();
      const v = new THREE.Vector3().randomDirection().multiplyScalar(speed * (0.4 + Math.random() * 0.6));
      v.addScaledVector(n0, speed * 0.9);
      const c = new THREE.Color(color).offsetHSL(0, 0, (Math.random() - 0.5) * 0.12);
      this.chipList.push({ p: p.clone(), v, n: n0.clone(), c, t: 0, life: 0.6 + Math.random() * 0.4, s: size * (0.6 + Math.random() * 0.6), spin: Math.random() * 6 });
    }
  }
  blockChips(cell, faceN, matName, big) {
    const col = (MAT_COLORS[matName] || ['#999999'])[0];
    const p = this.r.cellPos(cell).addScaledVector(faceN, 0.5);
    this.chips(p, faceN, col, big ? 16 : 6, big ? 3.2 : 2.0, big ? 0.24 : 0.17);
  }

  _stepDebris(dt) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    this.chipList = this.chipList.filter((c) => (c.t += dt) < c.life);
    let k = 0;
    for (const c of this.chipList) {
      c.v.addScaledVector(c.n, -9.8 * dt);      // gravity into the face
      c.p.addScaledVector(c.v, dt);
      const fade = 1 - c.t / c.life;
      q.setFromEuler(_e.set(c.spin * c.t, c.spin * 0.7 * c.t, 0));
      s.setScalar(c.s * Math.max(0.05, fade));
      m.compose(c.p, q, s);
      this.debris.setMatrixAt(k, m);
      this.debris.setColorAt(k, c.c);
      k++;
    }
    this.debris.count = k;
    this.debris.instanceMatrix.needsUpdate = true;
    if (this.debris.instanceColor) this.debris.instanceColor.needsUpdate = true;
  }

  // ---------- L4 soft-block bursts (points only) ----------
  _setupSoftFx() {
    const n = FX_N;
    this.fx = {
      kind: new Uint8Array(n), t: new Float32Array(n), life: new Float32Array(n), size: new Float32Array(n), seed: new Float32Array(n),
      p: new Float32Array(n * 3), v: new Float32Array(n * 3), up: new Float32Array(n * 3), tan: new Float32Array(n * 3), c: new Float32Array(n * 3),
    };
    this.fxHead = 0; this.fxLive = 0; this.fxDirty = false;
    this.fxWin = 0; this.fxWinN = 0;              // bursts started in the current 1 s window
    this.softFx = { leaves: 0, glass: 0, snow: 0, skipped: 0 }; // counters for the tests
    this.workWin = 0; this.workWinN = 0;          // crew work effects started in the current 1 s window
    this.workHead = 0;                            // where work effects look for free slots
    this.workCount = { dust: 0, spark: 0, ember: 0, void: 0, skipped: 0, full: 0 }; // counters for the tests (full: skipped for a busy ring)
    this.blastWin = 0; this.blastWinN = 0;        // full blasts started in the current 1 s window
    this.spawnIdx = new Int16Array(32); this.spawnN = 0; // A4: the slots the last _spawnFx filled
    this.blastCount = { full: 0, small: 0, flash: 0, skipped: 0, busy: 0, maxPerSec: 0, mat: null, color: null }; // counters for the tests
  }

  // A burst for a broken soft block. p: block center (planet space; its largest axis gives the
  // face's up, as life.upFor does), matName: material name. Returns true if a burst started. Skips: not a soft material, the rate
  // cap, or the block is off screen / behind the camera (no work for what nobody sees).
  softBurst(p, matName) {
    const L = SOFT_FX[matName];
    if (!L) return false;
    if (this.time - this.fxWin >= 1) { this.fxWin = this.time; this.fxWinN = 0; }
    if (this.fxWinN >= FX_BURSTS_PER_SEC || !this._onScreen(p)) { this.softFx.skipped++; return false; }
    this.fxWinN++;
    const n = this.r.quality === 'low' ? L.n >> 1 : L.n;
    // The face's up: an axis unit along the largest axis of p.
    const ax = Math.abs(p.x), ay = Math.abs(p.y), az = Math.abs(p.z);
    const ux = ax >= ay && ax >= az ? Math.sign(p.x) || 1 : 0, uy = !ux && ay >= az ? Math.sign(p.y) || 1 : 0, uz = !ux && !uy ? Math.sign(p.z) || 1 : 0;
    // Start inside the top half of the block.
    this._spawnFx(L, n, p.x + ux * 0.3, p.y + uy * 0.3, p.z + uz * 0.3, ux, uy, uz, 0.3, MAT_COLORS[matName] || WHITE);
    this.softFx[matName]++;
    return true;
  }

  // n points of look L from (x, y, z): random directions within r, flying out biased along the axis
  // unit up (ux, uy, uz), which is also the direction gravity pulls against. col: hex list; 70% take
  // the first color. Slots: the next ring slots (the oldest are overwritten when full), or with
  // freeOnly only free slots, searched from workHead (fewer points if the ring has no more). No allocation.
  _spawnFx(L, n, x, y, z, ux, uy, uz, r, col, freeOnly = false) {
    const F = this.fx;
    // A tangent to the face: up is an axis unit, so swap two components.
    const tx = Math.abs(ux) > 0.5 ? 0 : 1, ty = Math.abs(ux) > 0.5 ? 1 : 0, tz = 0;
    this.spawnN = 0;
    for (let k = 0; k < n; k++) {
      let i;
      if (freeOnly) {
        let h = this.workHead, m = 0;
        while (F.kind[h] && m++ < FX_N) h = (h + 1) % FX_N;
        if (F.kind[h]) break;
        i = h; this.workHead = (h + 1) % FX_N;
      } else { i = this.fxHead; this.fxHead = (i + 1) % FX_N; }
      if (!F.kind[i]) this.fxLive++;
      if (this.spawnN < this.spawnIdx.length) this.spawnIdx[this.spawnN++] = i;
      F.kind[i] = L.id; F.t[i] = 0;
      F.life[i] = L.life[0] + Math.random() * (L.life[1] - L.life[0]);
      F.size[i] = L.size[0] + Math.random() * (L.size[1] - L.size[0]);
      F.seed[i] = Math.random() * 10;
      let dx = Math.random() * 2 - 1, dy = Math.random() * 2 - 1, dz = Math.random() * 2 - 1;
      const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
      const sp = L.speed * (0.5 + Math.random() * 0.5);
      const j = i * 3;
      F.p[j] = x + dx * r; F.p[j + 1] = y + dy * r; F.p[j + 2] = z + dz * r;
      F.v[j] = dx * sp + ux * sp * 0.8; F.v[j + 1] = dy * sp + uy * sp * 0.8; F.v[j + 2] = dz * sp + uz * sp * 0.8;
      F.up[j] = ux; F.up[j + 1] = uy; F.up[j + 2] = uz;
      F.tan[j] = tx; F.tan[j + 1] = ty; F.tan[j + 2] = tz;
      _fxC.set(col[Math.random() < 0.7 ? 0 : col.length - 1]);
      const g = (L.glow || 1) * (0.92 + Math.random() * 0.16);
      F.c[j] = _fxC.r * g; F.c[j + 1] = _fxC.g * g; F.c[j + 2] = _fxC.b * g;
    }
    this.fxDirty = true;
  }

  // A1: one crew work effect at p (planet space: the hit face of the target block). kind: 'dust'
  // (Goalem fist hit, colored like the block matName) or 'spark' (drill). up: the unit's up (any
  // vector; its largest axis is used). Returns true if it started. Skips: the per-second cap, p off
  // screen / behind the camera, or a busy ring (L4 bursts keep their slots). The caller skips it with
  // reduce motion.
  workFx(kind, p, up, matName) {
    const L = WORK_FX[kind];
    if (!L) return false;
    if (this.time - this.workWin >= 1) { this.workWin = this.time; this.workWinN = 0; }
    if (this.workWinN >= WORK_FX_PER_SEC || !this._onScreen(p)) { this.workCount.skipped++; return false; }
    const n = this.r.quality === 'low' ? Math.max(2, L.n >> 1) : L.n;
    if (this.fxLive + n > FX_N * WORK_FX_MAX_LIVE) { this.workCount.skipped++; this.workCount.full++; return false; }
    this.workWinN++;
    const ax = Math.abs(up.x), ay = Math.abs(up.y), az = Math.abs(up.z);
    const ux = ax >= ay && ax >= az ? Math.sign(up.x) || 1 : 0, uy = !ux && ay >= az ? Math.sign(up.y) || 1 : 0, uz = !ux && !uy ? Math.sign(up.z) || 1 : 0;
    // Dust: mostly light dust (reads on any block), some in the block's own color.
    if (kind === 'dust') DUST_COLORS[1] = (MAT_COLORS[matName] || DUST_COLORS)[0];
    this._spawnFx(L, n, p.x, p.y, p.z, ux, uy, uz, 0.12, kind === 'spark' ? SPARK_COLORS : kind === 'ember' ? EMBER_COLORS : DUST_COLORS, true);
    this.workCount[kind]++;
    return true;
  }

  // A4: a Void Engine broke the block at p (planet space: its center). VOID_CHIPS pieces start inside
  // the block and are pulled into core (planet space: the Void core). Same caps and skips as workFx.
  // matName: the broken block (chip color). Returns true if it started. No allocation.
  voidFx(p, core, matName) {
    if (this.time - this.workWin >= 1) { this.workWin = this.time; this.workWinN = 0; }
    if (this.workWinN >= WORK_FX_PER_SEC || !this._onScreen(p)) { this.workCount.skipped++; return false; }
    const L = VOID_FX.chip, n = this.r.quality === 'low' ? L.n >> 1 : L.n;
    if (this.fxLive + n > FX_N * WORK_FX_MAX_LIVE) { this.workCount.skipped++; this.workCount.full++; return false; }
    this.workWinN++;
    VOID_COLORS[0] = (MAT_COLORS[matName] || VOID_COLORS)[0];
    this._spawnFx(L, n, p.x, p.y, p.z, 1, 0, 0, 0.4, VOID_COLORS, true);
    // Aim each piece at the core: start speed VOID_V0 toward it, pulled by VOID_PULL; its life ends
    // after VOID_REACH of the way (d = v0 t + a t² / 2), so it never passes the core.
    const F = this.fx;
    for (let k = 0; k < this.spawnN; k++) {
      const j = this.spawnIdx[k] * 3;
      let dx = core.x - F.p[j], dy = core.y - F.p[j + 1], dz = core.z - F.p[j + 2];
      const d = Math.hypot(dx, dy, dz) || 1e-3; dx /= d; dy /= d; dz /= d;
      F.v[j] = dx * VOID_V0; F.v[j + 1] = dy * VOID_V0; F.v[j + 2] = dz * VOID_V0;
      F.up[j] = -dx; F.up[j + 1] = -dy; F.up[j + 2] = -dz; // gravity pulls against 'up': toward the core
      const s = VOID_REACH * d;
      F.life[this.spawnIdx[k]] = (-VOID_V0 + Math.sqrt(VOID_V0 * VOID_V0 + 2 * VOID_PULL * s)) / VOID_PULL;
    }
    this.workCount.void++;
    return true;
  }

  // A2: one TNT blast at p (planet space: the target block's center). up: the unit's up (largest axis
  // used); matName: the blasted block (chip color); flash: false with reduce motion. Returns 2 for a
  // full blast, 1 for a small one (the per-second cap), 0 if skipped (off screen, busy ring).
  blastFx(p, up, matName, flash = true) {
    if (this.time - this.blastWin >= 1) { this.blastWin = this.time; this.blastWinN = 0; }
    if (!this._onScreen(p)) { this.blastCount.skipped++; return 0; }
    const full = this.blastWinN < BLAST_FULL_PER_SEC, low = this.r.quality === 'low';
    const n = full ? (low ? BLAST_CHIPS >> 1 : BLAST_CHIPS) : BLAST_SMALL;
    if (this.fxLive + n + (full && flash ? 1 : 0) > FX_N * WORK_FX_MAX_LIVE) { this.blastCount.skipped++; this.blastCount.busy++; return 0; }
    const ax = Math.abs(up.x), ay = Math.abs(up.y), az = Math.abs(up.z);
    const ux = ax >= ay && ax >= az ? Math.sign(up.x) || 1 : 0, uy = !ux && ay >= az ? Math.sign(up.y) || 1 : 0, uz = !ux && !uy ? Math.sign(up.z) || 1 : 0;
    BLAST_COLORS[1] = (MAT_COLORS[matName] || BLAST_COLORS)[0];
    this.blastCount.mat = matName; this.blastCount.color = BLAST_COLORS[1]; // for the tests
    this._spawnFx(BLAST_FX.chip, n, p.x + ux * 0.3, p.y + uy * 0.3, p.z + uz * 0.3, ux, uy, uz, 0.35, BLAST_COLORS, true);
    if (!full) { this.blastCount.small++; return 1; }
    this.blastWinN++;
    this.blastCount.full++;
    this.blastCount.maxPerSec = Math.max(this.blastCount.maxPerSec, this.blastWinN);
    if (flash) { this._spawnFx(BLAST_FX.flash, 1, p.x + ux * 0.5, p.y + uy * 0.5, p.z + uz * 0.5, ux, uy, uz, 0, FLASH_COLORS, true); this.blastCount.flash++; }
    return 2;
  }

  _onScreen(p) {
    if (!this.r.camera || !this.r.planet) return true;
    _fxV.copy(p).applyMatrix4(this.r.planet.matrixWorld).project(this.r.camera);
    return _fxV.z < 1 && Math.abs(_fxV.x) < 1.1 && Math.abs(_fxV.y) < 1.1;
  }

  // Moves live bursts and writes their slots. Nothing to do when no burst is alive.
  _stepSoftFx(dt) {
    if (!this.fxLive && !this.fxDirty) return;
    const F = this.fx, pos = this.pos, size = this.size, col = this.col, o = this.FX0;
    let live = 0;
    for (let i = 0; i < FX_N; i++) {
      const k = o + i;
      const id = F.kind[i];
      if (!id) { size[k] = 0; col[k * 4 + 3] = 0; continue; }
      const t = (F.t[i] += dt), life = F.life[i];
      if (t >= life) { F.kind[i] = 0; size[k] = 0; col[k * 4 + 3] = 0; continue; }
      live++;
      const L = FX_BY_ID[id], j = i * 3, damp = Math.max(0, 1 - L.drag * dt);
      for (let a = 0; a < 3; a++) {
        F.v[j + a] = F.v[j + a] * damp - F.up[j + a] * L.grav * dt; // gravity into the face
        F.p[j + a] += F.v[j + a] * dt;
      }
      const u = t / life;
      // Leaves flutter side to side as they fall; snow drifts a little.
      const fl = L.flutter ? Math.sin(t * 4.2 + F.seed[i]) * L.flutter * 0.25 : 0;
      pos[k * 3] = F.p[j] + F.tan[j] * fl; pos[k * 3 + 1] = F.p[j + 1] + F.tan[j + 1] * fl; pos[k * 3 + 2] = F.p[j + 2] + F.tan[j + 2] * fl;
      // Glass glints as it tumbles; all fade out over their life.
      const glint = id === 2 ? 0.75 + 0.25 * Math.sin(t * 30 + F.seed[i] * 7) : 1;
      col[k * 4] = F.c[j] * glint; col[k * 4 + 1] = F.c[j + 1] * glint; col[k * 4 + 2] = F.c[j + 2] * glint;
      col[k * 4 + 3] = L.alpha * (1 - u) * (u < 0.08 ? u / 0.08 : 1);
      size[k] = F.size[i] * (1 + L.grow * u);
    }
    this.fxLive = live;
    this.fxDirty = live > 0; // one more pass after the last burst ends clears its slots
  }
  // X2: rare-scene glows. glowBegin hides last frame's; glow(i, p, color, size, alpha) shows slot i
  // at p (planet space). No allocation.
  glowBegin() {
    const o = this.GLOW0;
    for (let i = 0; i < this.glowN; i++) { this.size[o + i] = 0; this.col[(o + i) * 4 + 3] = 0; }
    this.glowN = 0;
  }
  glow(i, p, color, size, alpha) {
    if (i < 0 || i >= GLOW_N) return;
    const k = this.GLOW0 + i;
    this.pos[k * 3] = p.x; this.pos[k * 3 + 1] = p.y; this.pos[k * 3 + 2] = p.z;
    this.col[k * 4] = color.r; this.col[k * 4 + 1] = color.g; this.col[k * 4 + 2] = color.b; this.col[k * 4 + 3] = alpha;
    this.size[k] = size;
    if (i >= this.glowN) this.glowN = i + 1;
  }
  // W3: a lightning bolt onto the block at p (planet space: its center), from BOLT_H above it along
  // up (the face's up, an axis unit; its largest axis is used). Replaces a bolt still showing.
  bolt(p, up) {
    const ax = Math.abs(up.x), ay = Math.abs(up.y), az = Math.abs(up.z);
    const axis = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2, sign = (axis === 0 ? up.x : axis === 1 ? up.y : up.z) >= 0 ? 1 : -1;
    const F = FRAMES[axis * 2 + (sign > 0 ? 1 : 0)];
    const K = this.boltKink;
    for (let k = 0; k <= BOLT_KINKS; k++) {
      const edge = k === 0 || k === BOLT_KINKS ? 0 : 1, spread = 0.35 + 0.9 * (k / BOLT_KINKS); // wider near the ground
      K[k * 2] = edge * (Math.random() * 2 - 1) * spread; K[k * 2 + 1] = edge * (Math.random() * 2 - 1) * spread;
    }
    const pos = this.pos, o = this.BOLT0;
    for (let i = 0; i < BOLT_N; i++) {
      const s = i / (BOLT_N - 1), seg = s * BOLT_KINKS, k = Math.min(BOLT_KINKS - 1, Math.floor(seg)), f = seg - k;
      const a = K[k * 2] + (K[k * 2 + 2] - K[k * 2]) * f, b = K[k * 2 + 1] + (K[k * 2 + 3] - K[k * 2 + 1]) * f;
      const h = (1 - s) * BOLT_H + 0.45; // ends on the block's top
      const j = (o + i) * 3;
      pos[j] = p.x + F.n.x * h + F.t1.x * a + F.t2.x * b;
      pos[j + 1] = p.y + F.n.y * h + F.t1.y * a + F.t2.y * b;
      pos[j + 2] = p.z + F.n.z * h + F.t1.z * a + F.t2.z * b;
    }
    this.boltT = 0; this.boltLife = BOLT_LIFE;
    this.boltCount++;
  }
  _stepBolt(dt) {
    const o = this.BOLT0, size = this.size, col = this.col;
    if (this.boltLife <= 0) return;
    this.boltT += dt;
    const t = this.boltT, live = t < this.boltLife;
    // Bright at once, one flicker, then fade.
    const a = !live ? 0 : (t < 0.05 ? 1 : t < 0.09 ? 0.35 : 1) * (1 - t / this.boltLife * 0.7);
    this.boltDrawn = live ? BOLT_N : 0;
    for (let i = 0; i < BOLT_N; i++) {
      const k = o + i;
      col[k * 4] = 1.6; col[k * 4 + 1] = 1.7; col[k * 4 + 2] = 2; col[k * 4 + 3] = a;
      size[k] = live ? (i === BOLT_N - 1 ? 1.3 : 0.42 + 0.18 * (i / BOLT_N)) : 0; // a glow where it hits
    }
    if (!live) this.boltLife = 0;
  }
  clearSoftFx() { if (this.fx) { this.fx.kind.fill(0); this.fxLive = 0; this.fxDirty = true; } }

  // ---------- per frame ----------
  update(dt, night) {
    if (!this.w) return;
    this.time += dt;
    if (night !== this.night) { this.night = night; this._tintClouds(); } // recolor only: clouds keep their places
    const pos = this.pos, size = this.size, col = this.col;
    const tmp = _v2;
    const c = new THREE.Color();
    // Weather per face, from the sim (changes every few minutes, faces staggered).
    this._readWeather();
    this._vibeT -= dt;
    if (this._vibeT <= 0) { this._vibeT = 1; this._readVibe(); }
    const vibe = this.faceVibe;
    this.wp.forEach((p, i) => {
      const look = WEATHER_LOOK[this.faceWeather[p.f]] || WEATHER_LOOK.clear;
      // Weather rate follows the face's vibe: particle p.s (0..1) shows only below it.
      if (!look.size || p.s >= vibe[p.f]) { size[i] = 0; col[i * 4 + 3] = 0; return; }
      p.h -= look.speed * dt;
      if (look.drift) { p.a += Math.sin(this.time * 0.7 + p.s * 9) * look.drift * dt; p.b += Math.cos(this.time * 0.5 + p.s * 7) * look.drift * dt; }
      if (look.speed === 0) { p.a += Math.sin(this.time + p.s * 20) * 0.3 * dt; p.b += Math.cos(this.time * 0.8 + p.s * 13) * 0.3 * dt; }
      const ground = this.groundAt(p.f, p.a, p.b);
      if (p.h < ground) { p.h = CEIL_H - Math.random() * 2; this._discSpot(p); }
      if (p.h > CEIL_H) { p.h = ground + 0.2; this._discSpot(p); }
      if (p.a * p.a + p.b * p.b > HALF * HALF * 1.1) this._discSpot(p);
      const hh = look.speed === 0 ? Math.min(p.h, ground + 3 + p.s * 3) : p.h;
      facePoint(p.f, p.a, p.b, hh, tmp);
      pos[i * 3] = tmp.x; pos[i * 3 + 1] = tmp.y; pos[i * 3 + 2] = tmp.z;
      c.set(look.color);
      const tw = look.glow ? 0.55 + 0.45 * Math.sin(this.time * 3 + p.s * 30) : 1;
      col.set([c.r * (look.glow ? 1.6 : 1), c.g * (look.glow ? 1.6 : 1), c.b * (look.glow ? 1.6 : 1), (look.alpha || 0.9) * tw], i * 4);
      size[i] = look.size;
    });
    // Small life per face.
    const off = PER_FACE_WEATHER * 6;
    this.lp.forEach((p, j) => {
      const i = off + j;
      p.life -= dt;
      if (p.life <= 0) {
        // Small life spawns in proportion to the face's vibe: a skipped turn leaves a gap.
        p.kind = Math.random() < vibe[p.f] ? this._lifeKind(p.f) : null;
        p.life = 3 + Math.random() * 6;
        p.t = 0;
        const e = this.emit[p.f];
        const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
        if (p.kind === 'smoke') { p.em = pick(e.smoke); p.o = p.em.clone(); }
        else if (p.kind === 'fish' || p.kind === 'sparkle' || p.kind === 'ember') { const q = pick(e.pond); p.o = facePoint(p.f, q.a, q.b, q.h); p.life = p.kind === 'fish' ? 1.4 : 2.5; }
        else if (p.kind === 'leaf') p.o = pick(e.tree).clone();
        else if (p.kind) { const q = pick(e.ground); p.o = facePoint(p.f, q.a + (Math.random() - 0.5) * 3, q.b + (Math.random() - 0.5) * 3, q.h + Math.random()); }
        p.seed = Math.random();
      }
      p.t += dt;
      // A puff from a chimney that just broke fades out at once.
      if (p.kind === 'smoke' && p.o && !this.emit[p.f].smoke.includes(p.em)) p.life = Math.min(p.life, 0.4);
      if (!p.kind || !p.o) { size[i] = 0; col[i * 4 + 3] = 0; return; }
      const F = FRAMES[p.f], k = p.t / (p.t + p.life);
      tmp.copy(p.o);
      let sz = 0.14, a = 1;
      switch (p.kind) {
        case 'smoke': tmp.addScaledVector(F.n, p.t * 0.7).addScaledVector(F.t1, Math.sin(p.t * 0.8 + p.seed * 5) * 0.4); sz = 0.25 + p.t * 0.09; c.set('#e8e8ee'); a = Math.max(0, 0.6 - p.t * 0.08); break;
        case 'fish': { const u = p.t / 1.4; tmp.addScaledVector(F.n, Math.sin(Math.PI * Math.min(1, u)) * 1.1).addScaledVector(F.t1, (u - 0.5) * 1.6); sz = 0.2; c.set('#c8e0ff'); break; }
        case 'sparkle': sz = 0.12 + 0.1 * Math.max(0, Math.sin(this.time * 9 + p.seed * 40)); tmp.addScaledVector(F.n, 0.05); c.set('#ffffff'); a = 0.9; break;
        case 'ember': tmp.addScaledVector(F.n, p.t * 0.9).addScaledVector(F.t2, Math.sin(p.t * 2 + p.seed) * 0.3); c.set('#ffa040'); sz = 0.14; a = Math.max(0, 1 - p.t / 2.5); break;
        case 'leaf': tmp.addScaledVector(F.n, -p.t * 0.6).addScaledVector(F.t1, Math.sin(p.t * 2 + p.seed * 6) * 0.5); c.set(p.seed < 0.3 ? '#e8a03a' : '#6fc06a'); sz = 0.16; a = Math.max(0, 1 - p.t / 6); break;
        case 'butterfly': tmp.addScaledVector(F.t1, Math.sin(p.t * 0.9 + p.seed * 9) * 1.2).addScaledVector(F.t2, Math.cos(p.t * 0.7 + p.seed * 5) * 1.2).addScaledVector(F.n, Math.sin(p.t * 3) * 0.2); c.set(['#ff8fb8', '#ffd45a', '#8ac8ff'][Math.floor(p.seed * 3)]); sz = 0.12 + 0.08 * Math.abs(Math.sin(this.time * 14 + p.seed * 9)); break;
        case 'firefly': tmp.addScaledVector(F.t1, Math.sin(p.t * 0.5 + p.seed * 9)).addScaledVector(F.t2, Math.cos(p.t * 0.4 + p.seed * 5)).addScaledVector(F.n, Math.sin(p.t * 0.8) * 0.4); c.set('#fff27a').multiplyScalar(1.8); sz = 0.13; a = 0.5 + 0.5 * Math.sin(this.time * 4 + p.seed * 30); break;
        case 'snowpuff': tmp.addScaledVector(F.n, Math.abs(Math.sin(p.t * 2)) * 0.3); c.set('#ffffff'); sz = 0.18; a = Math.max(0, 1 - p.t / 3); break;
        case 'mote': tmp.addScaledVector(F.n, p.t * 0.3).addScaledVector(F.t1, Math.sin(p.t + p.seed * 9) * 0.6); c.set('#d8b8ff').multiplyScalar(1.5); sz = 0.12; break;
        default: tmp.addScaledVector(F.t1, p.t * 0.5); c.set('#d8c8a0'); sz = 0.1; a = 0.6;
      }
      pos[i * 3] = tmp.x; pos[i * 3 + 1] = tmp.y; pos[i * 3 + 2] = tmp.z;
      col.set([c.r, c.g, c.b, a], i * 4);
      size[i] = sz;
    });
    this._stepSoftFx(dt);
    this._stepBolt(dt);
    const g = this.points.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.getAttribute('aSize').needsUpdate = true;
    g.getAttribute('aCol').needsUpdate = true;
    this.ptsMat.uniforms.uScale.value = this.r.pointScale || 400;
    this._stepClouds(dt);
    this._stepDebris(dt);
  }

  // Pickable clouds for the tap test in main.js.
  cloudPickables() {
    return this.clouds.filter((c) => c.gone <= 0 && c.mesh.visible).map((c) => ({ kind: 'cloud', cloud: c, pos: c.mesh.position.clone(), radius: c.r }));
  }
}
const _fxC = new THREE.Color(), _fxV = new THREE.Vector3();
const WHITE = ['#ffffff'], DUST_COLORS = ['#e8dcc8', '#e8dcc8']; // [1]: the hit block's color, set per puff
const _up = new THREE.Vector3(0, 1, 0), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _e = new THREE.Euler();
