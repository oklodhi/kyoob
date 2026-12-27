// Kyoob: 3D renderer. three.js on WebGL 2.
// The planet group turns; the camera and the lights stay fixed, so each face
// that the player sees gets the same soft key light, fill and rim light.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { MATERIALS, MAT_COLORS, MAT_GLOW, SKIES } from './data.js';
import { skyFor, liquidShare } from './sky.js';
import { CEIL_H } from './ambient.js';
import { GAME } from './content.js';
import { isDiggable } from './world.js';
import { CoverTrack, COVER_RISE } from './weatherfx.js';

const CHUNK = 8;
// Texture pattern per material: 0 pixels, 1 grass, 2 stone, 3 planks, 4 log, 5 bricks, 6 cobble, 7 leaves, 8 fine grain.
const PATTERN = {
  grass: 1, moss: 1, mushroom: 7, stone: 2, deepslate: 2, sculk: 2, terracotta: 2, sandstone: 2, blackstone: 2, basalt: 2, 'end stone': 2, purpur: 5,
  netherrack: 2, obsidian: 2, 'void stone': 2, 'packed ice': 2, planks: 3, log: 4, cactus: 4, bricks: 5, cobble: 6, gravel: 6, leaves: 7,
  sand: 8, snow: 8, 'soul soil': 8, clay: 8, dirt: 0, mud: 0, ice: 8, glass: 8, magma: 2,
};
export { CEIL_H } from './ambient.js';
// Work cells (A3, design-r7 item 2): crew effects on the block a unit works on, drawn by the block
// shader itself (no extra mesh, no rebuild). Each frame life.js marks up to WORK_MAX cells with a
// kind and a strength k (0..1): beginWork(), markWork(cell, kind, k), endWork(). Packed in one vec4
// uniform array: xyz = cell center (planet space), w = kind + min(k, 0.999). The vertex shader finds
// the face's own cell center (kyC, from the corner and aEdge), matches it against the marks and
// passes the strength per kind to the fragment shader. Kinds: 1 drain (Sculk: darkens toward teal),
// 2 glow (Beeken: the face glows), 3 swallow (A4, Void Engine: the block shrinks and swirls into a
// small purple vortex). Swallow is drawn in the fragment shader on each visible face of the cell: the
// face's texture shrinks to swallowScale(k) of the face and turns (uWorkSwirl: 0 with reduce motion,
// a plain shrink), and the rest of the face becomes the vortex. The geometry stays, so no gap opens
// into the hidden faces around the cell.
export const WORK_MAX = 16;
export const WORK_KIND = { drain: 1, glow: 2, swallow: 3 };
export const SWALLOW_MIN = 0.22;                                   // the block's size at k = 1
export const swallowScale = (k) => 1 - (1 - SWALLOW_MIN) * k;      // as the block shader (SWALLOW_MIN)
const SWALLOW_TURNS = 1.5, SWALLOW_SPIN = 4.0;                      // turns over k = 0..1, then rad/s

// ---------- helpers ----------
const colorCache = new Map();
function matColors(name) {
  if (!colorCache.has(name)) {
    const [a, b] = MAT_COLORS[name] || ['#ff00ff', '#ff00ff'];
    colorCache.set(name, [new THREE.Color(a), new THREE.Color(b)]);
  }
  return colorCache.get(name);
}
function hash3(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Distance from the center to the cube surface along a direction, for a cube of half-size h.
export function cubeDist(dir, half) {
  return half / Math.max(Math.abs(dir.x), Math.abs(dir.y), Math.abs(dir.z));
}

export class Renderer {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false, preserveDrawingBuffer: !!opts.preserve });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.05;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.gl.shadowMap.autoUpdate = false;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.5, 900);
    this.planet = new THREE.Group();
    this.scene.add(this.planet);
    this.time = 0;
    this.quality = 'high';
    this.night = false;
    this.dist = 0;          // camera distance; 0 = fit the planet and clouds
    this.pan = new THREE.Vector2();
    this.rot = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.42, -0.62, 0, 'XYZ'));
    this.planet.quaternion.copy(this.rot);
    this.dirtyChunks = new Set();
    this.chunks = new Map();
    this.shadowDirty = true;
    this.lastShadow = 0;
    this.uniforms = { uTime: { value: 0 }, uGlow: { value: 0.4 }, uNight: { value: 0 },
      uWorkN: { value: 0 }, uWork: { value: Array.from({ length: WORK_MAX }, () => new THREE.Vector4()) }, uWorkSwirl: { value: 1 },
      // X3 rare-scene light on the blocks (design-r7 item 14), set by life.js every frame (setRareLight):
      // uShadow: the dragon's shadow, a soft dark blob straight under it (xyz: direction from the planet
      // center, its length the darkness 0..1; w: radius in blocks). uWarm: a campfire glow (xyz: center,
      // planet space; w: radius in blocks, 0 = off). Not real lights: no new draw call or light.
      uShadow: { value: new THREE.Vector4() }, uWarm: { value: new THREE.Vector4() },
      // W2 weather on the blocks (design-r7 item 18; weatherfx.js): per planet face, uCover = snow,
      // wet, settled tint amount (0..1) and tint kind; uWxAcc = that face's weather seconds per
      // channel this session, against each newly exposed top's stamp (aWx), so fresh ground starts bare.
      uCover: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, uWxClock: { value: 0 }, uWxAcc: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) } };
    this._workN = 0;
    this.cover = new CoverTrack();
    this._setupLights();
    this._setupSky();
    this._setupMaterials();
    this._setupCracks();
    this._setupSkyExtras();
    this._setupPost();
  }

  // ---------- setup ----------
  _setupLights() {
    this.hemi = new THREE.HemisphereLight(0xdfe8ff, 0x8a7aa8, 0.7);
    this.scene.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xfff0dc, 3.4);
    // Sun and moon light: from the upper left, low toward the horizon (about 24 degrees up).
    this.key.position.set(-78, 38, 42);
    this.key.castShadow = true;
    const s = this.key.shadow;
    s.mapSize.set(2048, 2048);
    s.camera.left = -36; s.camera.right = 36; s.camera.top = 36; s.camera.bottom = -36;
    s.camera.near = 10; s.camera.far = 180;
    s.bias = -0.0006; s.normalBias = 0.04; s.radius = 3;
    this.scene.add(this.key);
    this.rim = new THREE.DirectionalLight(0xb8c8ff, 1.1);
    this.rim.position.set(45, 10, -60);
    this.scene.add(this.rim);
  }

  _setupSky() {
    const geo = new THREE.SphereGeometry(500, 32, 16);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { top: { value: new THREE.Color() }, bottom: { value: new THREE.Color() }, uRes: { value: new THREE.Vector2(1, 1) }, uNight: { value: 0 }, uTint: { value: 0 }, uNeb: { value: new THREE.Color('#8a72e6') }, uTime: { value: 0 } },
      vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      // Layers: gradient, a warm band near the bottom, soft haze bands, and the sun or moon
      // where the key light comes from (top left), so light and sky agree.
      // uTint (0..1, X2 Lantern Night): the sky warms: darker, like a night sky, with an amber glow
      // rising from the horizon.
      // S1: top, bottom and uNeb come from the planet's own blocks (sky.js). The nebula is a soft,
      // still band in screen space (aspect-corrected, so a phone and a 4K screen show the same shape),
      // faded out under the top HUD; the haze bands take its color. Deep space above is the planet's
      // hue too (top at full saturation, kept dark: brightest channel 0.045 by day, 0.016 by night).
      // uTime is the sky's own clock: it stops with reduce motion (frame()).
      fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform vec2 uRes; uniform float uNight; uniform float uTint; uniform float uTime; uniform vec3 uNeb;
        void main(){ vec2 q = gl_FragCoord.xy / uRes;
          // Deep space above, the biome's sky in the middle, a soft glow at the horizon.
          vec3 space = top / max(max(top.r, top.g), max(top.b, 1e-5)) * mix(0.045, 0.016, uNight);
          vec3 c = mix(bottom, top, smoothstep(0.0, 0.45, q.y));
          c = mix(c, space, smoothstep(0.3, 0.95, q.y) * 0.94);
          float band = sin(q.y * 7.0 + sin(q.x * 2.5 + uTime * 0.015) * 0.8) * 0.5 + 0.5;
          c += uNeb * band * 0.035 * smoothstep(0.2, 0.8, q.y);
          vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
          float d = p.y - 0.16 - p.x * 0.35;
          float neb = exp(-d * d * 22.0) * (0.55 + 0.45 * sin(p.x * 7.0 + p.y * 11.0) * sin(p.x * 3.0 - p.y * 5.0));
          c += uNeb * neb * (1.0 - smoothstep(0.82, 0.97, q.y)) * mix(0.05, 0.13, uNight);
          vec3 warm = c * mix(0.35, 0.8, uNight) + vec3(1.0, 0.52, 0.18) * (0.3 * (1.0 - smoothstep(0.0, 0.7, q.y)) + 0.035);
          c = mix(c, warm, uTint);
          gl_FragColor = vec4(c, 1.0); }`,
    });
    this.sky = new THREE.Mesh(geo, this.skyMat);
    this.scene.add(this.sky);
    const n = 900, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(420);
      pos.set([v.x, v.y, v.z], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.85, depthWrite: false }));
    this.scene.add(this.stars);
  }

  _setupMaterials() {
    const U = this.uniforms;
    const patch = (shader, liquid) => {
      Object.assign(shader.uniforms, U);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec2 aEdge; attribute float aAO; attribute vec3 aAccent; attribute float aSeed; attribute float aKind; attribute float aGlow; attribute float aPat;
          varying vec2 vEdge; varying float vAO; varying vec3 vAccent; varying float vSeed; varying float vKind; varying float vGlow; varying float vPat;
          uniform int uWorkN; uniform vec4 uWork[${WORK_MAX}]; varying vec3 vWork; varying vec3 vKyP;
          varying vec4 vCover; varying vec2 vFx; uniform vec4 uCover[6];${liquid ? '' : ' attribute vec3 aWx; uniform vec3 uWxAcc[6];'}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vEdge = aEdge; vAO = aAO; vAccent = aAccent; vSeed = aSeed; vKind = aKind; vGlow = aGlow; vPat = aPat;
          vWork = vec3(0.0); vKyP = position;
          vCover = vec4(0.0); vFx = vec2(0.0);
          ${liquid ? '' : `{ // W2: this face's planet face from its normal (0 -x, 1 +x, 2 -y, 3 +y, 4 -z, 5 +z), as world.js FACES.
            // Only sky-open tops carry a real stamp in aWx (others: 1e9, so the cap is 0).
            int kyF = int(dot(abs(normal), vec3(0.0, 2.0, 4.0)) + step(0.0, normal.x + normal.y + normal.z) + 0.5);
            vec4 kyC = uCover[kyF];
            vec3 kyCap = clamp((uWxAcc[kyF] - aWx) * vec3(${COVER_RISE.map((r) => (1 / r).toFixed(6)).join(', ')}), 0.0, 1.0);
            vCover = vec4(min(kyC.xyz, kyCap), kyC.w);
          }`}
          {
            // This face's cell center: the face plane half a block in, then back from the corner.
            vec3 kyN = abs(normal);
            vec3 kyC = position - normal * 0.5 + (0.5 - aEdge.x) * kyN.zxy + (0.5 - aEdge.y) * kyN.yzx;
            for (int i = 0; i < ${WORK_MAX}; i++) {
              if (i >= uWorkN) break;
              vec3 d = abs(kyC - uWork[i].xyz);
              if (max(max(d.x, d.y), d.z) > 0.25) continue;
              float kind = floor(uWork[i].w), k = uWork[i].w - kind;
              if (kind < 1.5) vWork.x = max(vWork.x, k);
              else if (kind < 2.5) vWork.y = max(vWork.y, k);
              else vWork.z = max(vWork.z, max(k, 0.001)); // swallow: > 0 marks the cell even at k = 0
            }
            // W2: whole-block weather effects (fireflies glow, ember pulse, bubble shimmer) follow the
            // cell's own planet face (its center's farthest axis), on every face of the block.
            vec3 kyA = abs(kyC); float kyM = max(max(kyA.x, kyA.y), kyA.z);
            int kyPF = kyA.x >= kyM ? (kyC.x > 0.0 ? 1 : 0) : kyA.y >= kyM ? (kyC.y > 0.0 ? 3 : 2) : (kyC.z > 0.0 ? 5 : 4);
            vFx = uCover[kyPF].zw;
          }`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uTime; uniform float uGlow; uniform float uNight; uniform float uWorkSwirl;
          uniform vec4 uShadow; uniform vec4 uWarm; varying vec3 vKyP;
          varying vec2 vEdge; varying float vAO; varying vec3 vAccent; varying float vSeed; varying float vKind; varying float vGlow; varying float vPat;
          varying vec3 vWork; varying vec4 vCover; varying vec2 vFx; uniform float uWxClock;
          float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
          // W2: smooth value noise (4 hashes): soft, irregular puddle and snow patches.
          float kyVn(vec2 q){ vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
          // Height of the texture at a texel (0..1): each material has its own pattern.
          float texH(vec2 uv, float pat, float seed) {
            vec2 c = floor(uv * 8.0);
            float n = h21(c + seed * 97.0);
            if (pat < 0.5) return n;                                                    // default: pixels
            if (pat < 1.5) return mix(n, 1.0, step(0.72, n)) * 0.8 + 0.2 * step(0.85, h21(c + 7.0)); // grass: tufts
            if (pat < 2.5) { float crack = step(0.93, h21(vec2(c.x + c.y, seed * 13.0))) + step(0.95, h21(vec2(c.x - c.y, seed * 29.0))); return clamp(0.6 + 0.4 * n - crack, 0.0, 1.0); } // stone: cracks
            if (pat < 3.5) { float seam = step(fract(uv.y * 4.0), 0.1); float nail = step(0.96, n) * step(fract(uv.x * 2.0), 0.15); return 0.75 + 0.2 * n - 0.6 * seam - 0.3 * nail; } // planks
            if (pat < 4.5) { float bark = step(0.5, fract(uv.x * 5.0 + h21(vec2(c.x, 1.0)) * 0.4)); return 0.5 + 0.3 * bark + 0.2 * n; } // log
            if (pat < 5.5) { float row = floor(uv.y * 4.0); float off = mod(row, 2.0) * 0.25; float mort = step(fract(uv.y * 4.0), 0.12) + step(fract(uv.x * 2.0 + off), 0.06); return clamp(0.85 + 0.15 * n - mort, 0.0, 1.0); } // bricks
            if (pat < 6.5) { vec2 g = uv * 3.0; vec2 f = fract(g) - 0.5; float d = length(f + (vec2(h21(floor(g)), h21(floor(g) + 3.0)) - 0.5) * 0.4); return clamp(1.0 - d * 1.6 + n * 0.15, 0.0, 1.0); } // cobble
            if (pat < 7.5) return step(0.22, n) * (0.6 + 0.4 * n);                    // leaves: holes
            return 0.7 + 0.3 * h21(floor(uv * 16.0) + seed * 31.0);                      // sand, snow: fine grain
          }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          // Swallow (A4): kyE is this texel's place on the shrunk, turned block face; outside it, the vortex.
          vec2 kyE = vEdge; float kyVortex = 0.0; float kyWet = 0.0, kyPud = 0.0, kyMote = 0.0, kySnow = 0.0;
          // W2: work cells (A3 drain, A4 swallow) win over the weather: their cell drops its cover.
          float kyFree = (1.0 - vWork.x) * (1.0 - step(0.0001, vWork.z));
          vec4 kyCv = vec4(vCover.xyz * kyFree, vCover.w);
          float kyFx = vFx.x * kyFree, kyFk = vFx.y;
          if (vWork.z > 0.0) {
            float kyS = 1.0 - ${(1 - SWALLOW_MIN).toFixed(3)} * vWork.z;
            float kyA = uWorkSwirl * (vWork.z * ${(SWALLOW_TURNS * 2 * Math.PI).toFixed(3)} + uTime * ${SWALLOW_SPIN.toFixed(2)});
            vec2 kyP = vEdge - 0.5, kyQ = mat2(cos(kyA), sin(kyA), -sin(kyA), cos(kyA)) * kyP / kyS;
            kyE = kyQ + 0.5;
            kyVortex = step(0.5, max(abs(kyQ.x), abs(kyQ.y)));
          }
          {
            vec2 cell = floor(kyE * 8.0);
            float r = h21(cell + vSeed * 97.0);
            vec3 base = diffuseColor.rgb;
            float th = texH(kyE, vPat, vSeed);
            float tn = texH(kyE + vec2(-0.125, 0.125), vPat, vSeed);                // neighbor texel toward the light
            if (vKind > 1.5) { diffuseColor.rgb = r > 0.74 ? vAccent : base; th = r > 0.74 ? 1.0 : th; } // ore speckles
            else { diffuseColor.rgb = mix(base, vAccent, (1.0 - th) * 0.75); }
            diffuseColor.rgb *= 0.82 + 0.22 * th + (th - tn) * 0.16;                  // emboss: texels look raised
            // Raised tile: light on the top and left rims, shade on the bottom and right rims.
            float rimL = 1.0 - smoothstep(0.0, 0.09, kyE.x), rimR = 1.0 - smoothstep(0.0, 0.09, 1.0 - kyE.x);
            float rimT = 1.0 - smoothstep(0.0, 0.09, 1.0 - kyE.y), rimB = 1.0 - smoothstep(0.0, 0.09, kyE.y);
            diffuseColor.rgb *= 1.0 + 0.1 * max(rimL, rimT) - 0.16 * max(rimR, rimB);
            ${liquid ? `diffuseColor.rgb *= 0.93 + 0.07 * sin(uTime * 0.9 + kyE.y * 6.0 + sin(kyE.x * 4.0 + uTime * 0.5) + vSeed * 6.0);
            { // W2 bubbles: the surface shimmers more (stronger, faster ripples on the weather clock).
              float kyB = kyFx * step(abs(kyFk - 7.0), 0.5);
              diffuseColor.rgb *= 1.0 + kyB * 0.3 * sin(uWxClock * 2.6 + kyE.x * 9.0 + sin(kyE.y * 7.0 + uWxClock * 1.3) * 2.0 + vSeed * 6.0);
              kyMote = kyB * step(0.9, h21(floor(kyE * 8.0) + vSeed * 13.0 + floor(uWxClock * 1.5)));
            }` : ''}
            float e = min(min(kyE.x, 1.0 - kyE.x), min(kyE.y, 1.0 - kyE.y));
            float bevel = smoothstep(0.0, 0.07, e);                                   // rounded edge look
            diffuseColor.rgb *= mix(0.8, 1.0, bevel);
            diffuseColor.rgb += (1.0 - smoothstep(0.02, 0.06, e)) * 0.035;            // soft highlight on the rim
            ${liquid ? '' : `if (kyCv.x + kyCv.y + kyCv.z > 0.002) {
              // W2 weather on the top: wet darkens with puddles, settled tints, then the snow cap.
              float kyG = h21(cell + vSeed * 53.0 + 11.0);          // per texel (speckles, dustings)
              float kyN = h21(vec2(vSeed * 71.0, 5.0));              // per cell
              float kyW = kyCv.y;
              diffuseColor.rgb *= 1.0 - 0.66 * kyW;
              // A puddle on about 1 top in 5 (chosen by the cell's position hash): a soft, irregular
              // patch inside the block, darker and glossier with a faint sky sheen (emissive below).
              float kyPs = kyVn(kyE * 3.0 + vSeed * 17.0) * 0.6 + (0.45 - length(kyE - 0.5)) * 1.4;
              kyPud = kyW * step(0.8, kyN) * smoothstep(0.35, 0.6, kyPs);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.14, 0.2), kyPud * 0.6);
              kyWet = kyW;
              float kyT = kyCv.z, kyK = kyCv.w;
              if (kyT > 0.0 && kyK < 5.5) {
                float kyD = clamp(kyT * 1.5 - kyG * 0.5, 0.0, 1.0);                 // a dusting: patchy, then even
                float kySp = step(1.0 - 0.3 * kyT, h21(cell * 1.7 + vSeed * 31.0)); // speckles: more as it settles
                if (kyK < 1.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.5, 0.75), step(1.0 - 0.42 * kyT, h21(cell * 1.7 + vSeed * 31.0)) * (step(abs(vPat - 1.0), 0.5) + step(abs(vPat - 7.0), 0.5))); // petals: grass, leaves
                else if (kyK < 2.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.72, 0.4) * (0.9 + 0.1 * th), kyD * 0.7); // dust: sandy
                else if (kyK < 3.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.43, 0.42, 0.44) * (0.85 + 0.15 * th), kyD * 0.7); // ash: grey
                else if (kyK < 4.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.02, 0.02), step(1.0 - 0.42 * kyT, h21(floor(kyE * 4.0 + 0.5) * 2.3 + vSeed * 41.0))); // embers: black specks (coarse: they read on dark rock)
                else { kyMote = kySp; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.5, 1.0), kySp * 0.6); } // motes: violet sparkle
              }
              // Snow: thin cover is broken by cell and texel noise and thins at the block edges, so
              // the block shows through; at full cover nearly solid.
              float kyS1 = 1.0 - kyCv.x;
              float kySg = kyVn(kyE * 4.0 + vSeed * 31.0);           // patches about 1/4 block
              float kySn = clamp((kyCv.x * 1.3 - (kySg * 0.6 + kyN * 0.4) * 0.8 - (1.0 - smoothstep(0.0, 0.18, e)) * 0.6 * kyS1) * 2.5, 0.0, 1.0);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.94, 1.0) * (0.9 + 0.06 * th + 0.04 * kyN), kySn);
              kyWet *= 1.0 - kySn; kyPud *= 1.0 - kySn; kySnow = kySn;
            }`}
            diffuseColor.rgb *= vAO;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.07, 0.085), vWork.x * 0.8); // drain: toward dark sculk teal
            { // X3: the dragon's shadow, straight under it (along its direction from the planet center)
              float kyS = length(uShadow.xyz);
              if (kyS > 0.0 && uShadow.w > 0.0) {
                vec3 kyD = uShadow.xyz / kyS;
                float kyA = dot(vKyP, kyD);
                float kyR = length(vKyP - kyD * kyA);
                diffuseColor.rgb *= 1.0 - kyS * step(0.0, kyA) * (1.0 - smoothstep(uShadow.w * 0.45, uShadow.w, kyR));
              }
            }
            if (vWork.z > 0.0) {
              // Swallow: the shrinking block takes on purple; around it a dark vortex with spiral arms.
              vec2 kyP = vEdge - 0.5;
              float kyR = length(kyP), kyT = atan(kyP.y, kyP.x);
              float kyArm = 0.5 + 0.5 * sin(kyT * 3.0 + kyR * 22.0 - uWorkSwirl * uTime * 7.0);
              vec3 kyV = mix(vec3(0.03, 0.0, 0.07), vec3(0.42, 0.16, 0.78), kyArm * (1.0 - smoothstep(0.1, 0.72, kyR)));
              diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(0.3, 0.12, 0.5), vWork.z * 0.5), kyV, kyVortex);
            }
          }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          // W2: wet tops shine (lower roughness), with glossier puddle patches on the flat top.
          roughnessFactor = mix(roughnessFactor, 0.35, kyWet); roughnessFactor = mix(roughnessFactor, 0.15, kyPud);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * vGlow * uGlow;
          { // W2 weather light (after the work-cell mask kyFree): motes and bubble glints sparkle; snow is lit
            // by the sky; wet tops get a faint sheen and puddles a faint sky-colored one; fireflies make grass
            // and leaves glow at night; embers make lava and magma pulse brighter.
            totalEmissiveRadiance += vec3(0.5, 0.35, 0.95) * kyMote * (0.5 + 0.5 * uNight) + vec3(0.1, 0.11, 0.13) * kySnow * vAO;
            float kySky = 0.6 + 0.4 * h21(floor(kyE * vec2(2.0, 8.0)) + vSeed * 7.0);           // streaky sheen
            totalEmissiveRadiance += vec3(0.012, 0.015, 0.02) * (kyWet - kyPud) * kySky * (1.0 - 0.6 * uNight) + vec3(0.07, 0.09, 0.12) * kyPud * (1.0 - 0.6 * uNight);
            float kyFF = kyFx * step(abs(kyFk - 6.0), 0.5) * uNight * (step(abs(vPat - 1.0), 0.5) + step(abs(vPat - 7.0), 0.5));
            totalEmissiveRadiance += vec3(0.1, 0.14, 0.025) * kyFF * (0.35 + 4.0 * step(0.92, h21(floor(kyE * 8.0) + vSeed * 23.0)));
            totalEmissiveRadiance += diffuseColor.rgb * vGlow * max(uGlow, 0.6) * kyFx * step(abs(kyFk - 4.0), 0.5) * (0.9 + 0.5 * sin(uWxClock * 2.5 + vSeed * 6.28));
          }
          if (uWarm.w > 0.0) { // X3: a campfire's warm glow on the blocks around it
            float kyW = 1.0 - smoothstep(0.0, uWarm.w, length(vKyP - uWarm.xyz));
            totalEmissiveRadiance += (diffuseColor.rgb * 0.9 + vec3(0.5, 0.2, 0.04)) * vec3(1.0, 0.55, 0.22) * kyW * kyW;
          }
          totalEmissiveRadiance += vec3(0.0, 0.1, 0.12) * vWork.x + (diffuseColor.rgb * 0.5 + vec3(0.1, 0.26, 0.3)) * vWork.y; // work cells: drain, glow
          totalEmissiveRadiance += (diffuseColor.rgb * 0.6 + vec3(0.05, 0.0, 0.1)) * kyVortex + vec3(0.06, 0.02, 0.12) * vWork.z; // swallow: the vortex glows
          ${liquid ? `{ totalEmissiveRadiance += diffuseColor.rgb * (0.1 - 0.04 * uNight); }` : ''}`);
    };
    this.solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
    this.solidMat.onBeforeCompile = (s) => patch(s, false);
    // Liquids: Phong with a strong specular, so sun and moon light glint on water and lava.
    this.liquidMat = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x9fb8cc, shininess: 55, transparent: true, opacity: 0.82, depthWrite: false });
    this.liquidMat.onBeforeCompile = (s) => patch(s, true);
  }

  _setupCracks() {
    // Atlas of 10 crack stages, drawn once.
    const c = document.createElement('canvas');
    c.width = 640; c.height = 64;
    const g = c.getContext('2d');
    const lines = [];
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 18; k++) {
      let x = 32, y = 32; const pts = [[x, y]]; const a = rnd() * Math.PI * 2;
      for (let s = 0; s < 4; s++) { x += Math.cos(a + (rnd() - 0.5)) * 9; y += Math.sin(a + (rnd() - 0.5)) * 9; pts.push([x, y]); }
      lines.push(pts);
    }
    for (let st = 0; st < 10; st++) {
      g.save(); g.translate(st * 64, 0);
      g.strokeStyle = 'rgba(20,16,30,0.85)'; g.lineWidth = 2.2; g.lineCap = 'round'; g.lineJoin = 'round';
      const n = Math.round(((st + 1) / 10) * lines.length);
      for (let k = 0; k < n; k++) { g.beginPath(); lines[k].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
      g.restore();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.LinearFilter;
    const geo = new THREE.BoxGeometry(1.012, 1.012, 1.012);
    geo.setAttribute('aStage', new THREE.InstancedBufferAttribute(new Float32Array(256), 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      uniforms: { map: { value: tex } },
      vertexShader: `attribute float aStage; varying vec2 vUv; varying float vStage;
        void main(){ vUv = uv; vStage = aStage; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying float vStage;
        void main(){ vec4 c = texture2D(map, vec2((vUv.x + floor(vStage)) / 10.0, vUv.y)); if (c.a < 0.05) discard; gl_FragColor = c; }`,
    });
    this.cracks = new THREE.InstancedMesh(geo, mat, 256);
    this.cracks.count = 0;
    this.cracks.frustumCulled = false;
    this.planet.add(this.cracks);
  }

  _setupSkyExtras() {
    // Atmosphere: a soft rim of light around the planet.
    const hm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color('#9ad0ff') } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 uColor; varying vec2 vP; void main(){ float r = length(vP);
        float a = smoothstep(36.0, 24.0, r) * 0.07 + smoothstep(29.0, 24.0, r) * 0.05; gl_FragColor = vec4(uColor * a, 1.0); }`,
    });
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(100, 100), hm);
    this.halo.renderOrder = -1;
    this.scene.add(this.halo);
    // Magic dust: slow, twinkling sparkles around the planet.
    const dn = 140, dp = new Float32Array(dn * 3);
    this.dust = Array.from({ length: dn }, () => ({ d: new THREE.Vector3().randomDirection(), r: 24 + Math.random() * 14, s: Math.random() }));
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    this.dustPts = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xffe8ff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.dustPts.frustumCulled = false;
    this.scene.add(this.dustPts);
    this.far = [];
    // Shooting stars at night.
    this.meteor = new THREE.Mesh(new THREE.BoxGeometry(14, 0.35, 0.35), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.meteor.position.z = -300;
    this.scene.add(this.meteor);
    this.meteorT = 6;
    this.meteorBurst = 0;
  }

  _stepSkyExtras(dt, still) {
    this.dustPts.visible = this.quality !== 'low';
    if (!still) this._stepDust(dt);
    this._stepMeteor(dt, still);
  }
  _stepDust(dt) {
    const dp = this.dustPts.geometry.getAttribute('position');
    this.dust.forEach((p, i) => {
      p.d.applyAxisAngle(_axisY, dt * 0.01 * (0.5 + p.s));
      const r = p.r + Math.sin(this.time * 0.3 + p.s * 20) * 1.2;
      dp.array[i * 3] = p.d.x * r; dp.array[i * 3 + 1] = p.d.y * r; dp.array[i * 3 + 2] = p.d.z * r;
    });
    dp.needsUpdate = true;
    this.dustPts.material.opacity = 0.45 + 0.25 * Math.sin(this.time * 0.7);
  }
  _stepMeteor(dt, still) {
    this.meteorT -= dt;
    const m = this.meteor, M = m.userData;
    if (still) { this.meteorBurst = 0; M.t = undefined; }
    // A shower (X2): a streak every 0.8 s, each 0.7 s long and faster. Else one now and then at night.
    const burst = this.meteorBurst > 0;
    if ((burst || this.night) && !still && this.meteorT <= 0) {
      if (burst) this.meteorBurst--;
      this.meteorT = burst ? 0.8 : 9 + Math.random() * 14;
      M.t = 0; M.dur = burst ? 0.7 : 1.2; M.x = -150 + Math.random() * 300; M.y = 60 + Math.random() * 120;
    }
    if (M.t !== undefined && M.t < M.dur) {
      M.t += dt;
      const k = M.t, v = 1.2 / M.dur;
      m.position.set(M.x + k * 160 * v, M.y - k * 70 * v, -300);
      m.rotation.z = -0.41;
      m.material.opacity = Math.sin(Math.min(1, k / M.dur) * Math.PI) * 0.9;
    } else m.material.opacity = 0;
  }

  _setupPost() {
    this.composer = new EffectComposer(this.gl);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.28, 0.5, 0.92);
    this.composer.addPass(this.bloom);
    // Tilt-shift: soft blur at the top and bottom gives a small diorama feel.
    this.tilt = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, res: { value: new THREE.Vector2(1, 1) }, amount: { value: 1.0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 res; uniform float amount; varying vec2 vUv;
        void main(){ float d = smoothstep(0.22, 0.55, abs(vUv.y - 0.5)) * amount; vec4 c = vec4(0.0); float tot = 0.0;
          for (int i=-2;i<=2;i++){ for (int j=-2;j<=2;j++){ vec2 o = vec2(float(i), float(j)) * d * 2.2 / res; float w = 1.0/(1.0+float(i*i+j*j)); c += texture2D(tDiffuse, vUv+o)*w; tot += w; } }
          vec4 col = c/tot; float vig = smoothstep(1.15, 0.35, length(vUv-0.5)); col.rgb *= mix(0.82, 1.0, vig); gl_FragColor = col; }`,
    });
    this.composer.addPass(this.tilt);
    this.composer.addPass(new OutputPass());
  }

  // ---------- world ----------
  setWorld(state) {
    this._focus = null; this._focusPan = 0; // a focus animation never carries into a new world
    this.state = state;
    const w = state._w;
    this.w = w;
    for (const m of this.chunks.values()) { this.planet.remove(m.solid); this.planet.remove(m.liquid); m.solid.geometry.dispose(); m.liquid.geometry.dispose(); }
    this.chunks.clear();
    this.half = w.G / 2;
    this.nC = Math.ceil(w.G / CHUNK);
    for (let cz = 0; cz < this.nC; cz++) for (let cy = 0; cy < this.nC; cy++) for (let cx = 0; cx < this.nC; cx++) this.dirtyChunks.add(cx + this.nC * (cy + this.nC * cz));
    // W2: which tops are open to the sky (3 bits per cell: one per axis), and the stamp of each top
    // exposed since the world was shown (key cell * 3 + axis). The first build marks every top old.
    this.wxOpen = new Uint8Array(w.N); this.wxStamp = new Map(); this._wxFirst = true;
    this.cover.update(state, this.ambient ? this.ambient.weatherOverride : null);
    this.rebuild(Infinity);
    this._wxFirst = false;
    this.clearWork(); // marks belong to the old world
    const fam = w.family;
    // S1: the sky from the planet's own blocks; SKIES stays as the fallback (no biome id).
    this.skyCols = w.biomeId != null ? skyFor(w.biomeId, liquidShare(w)) : null;
    this.palette = SKIES[fam];
    this.applySky();
    this.shadowDirty = true;
  }

  applySky() {
    const p = this.palette || SKIES[0], S = this.skyCols;
    const n = this.night;
    const g = S ? (n ? S.night : S.day) : (n ? [p[2], p[3]] : [p[0], p[1]]);
    this.skyMat.uniforms.top.value.set(g[0]);
    this.skyMat.uniforms.bottom.value.set(g[1]);
    this.skyMat.uniforms.uNeb.value.set(S ? S.nebula : '#8a72e6');
    this.stars.material.color.set(S ? S.stars : 0xffffff);
    this.stars.visible = true;
    this._starsBase = n ? 0.9 : 0.35; // faint stars by day: the planet floats in space
    this.stars.material.opacity = this._starsBase + (0.9 - this._starsBase) * this.skyMat.uniforms.uTint.value;
    this.hemi.intensity = n ? 0.7 : 0.62;
    this.hemi.color.set(n ? 0xa8b4ff : 0xdfe8ff);
    this.hemi.groundColor.set(n ? 0x5a4a8a : 0x9a88b8);
    this.key.color.set(n ? 0xc8d0ff : 0xfff0dc);
    this.key.intensity = n ? 2.1 : 3.6;
    this.rim.intensity = n ? 0.9 : 0.9;
    this.uniforms.uGlow.value = n ? 1.4 : 0.35;
    this.uniforms.uNight.value = n ? 1 : 0;
    this.skyMat.uniforms.uNight.value = n ? 1 : 0;
    const halo = S ? g[n ? 1 : 0] : this.palette ? (n ? this.palette[3] : this.palette[0]) : '#9ad0ff';
    // The halo: the sky's color, half way to the planet's light (its star tint).
    this.halo.material.uniforms.uColor.value.set(halo).lerp(_haloC.set(S ? S.stars : n ? '#b8a8ff' : '#cfe6ff'), 0.5);
    this.shadowDirty = true;
  }

  // X3: the rare scenes' light on the blocks (see uShadow, uWarm). life.js sets both every frame.
  setRareLight(shadow, warm) { this.uniforms.uShadow.value.copy(shadow); this.uniforms.uWarm.value.copy(warm); }
  // The sky's lower color as CSS (main.js paints the page behind the canvas with it).
  skyEdge() { return '#' + this.skyMat.uniforms.bottom.value.getHexString(); }
  setNight(n) { if (n !== this.night) { this.night = n; this.applySky(); } }
  // X2 Lantern Night: warm the sky (k 0..1; life.js sets it every frame). The stars come out too.
  setSkyTint(k) {
    const u = this.skyMat.uniforms.uTint;
    if (u.value === k) return;
    u.value = k;
    this.stars.material.opacity = (this._starsBase ?? 0.35) + (0.9 - (this._starsBase ?? 0.35)) * k;
  }
  // X2 Star Shower: n shooting stars, one after another at a faster rate (the same meteor mesh:
  // no new draw call). still (reduce motion): none, and no ordinary meteors either.
  meteorShower(n) { this.meteorBurst = n; this.meteorT = Math.min(this.meteorT, 0.3); }

  cellPos(i, out = new THREE.Vector3()) {
    const G = this.w.G;
    return out.set((i % G) - this.half + 0.5, (((i / G) | 0) % G) - this.half + 0.5, ((i / (G * G)) | 0) - this.half + 0.5);
  }

  // Work cells (see WORK_MAX). Marks live for one frame: life.js marks them again every frame.
  // swirl: false with reduce motion (a swallow cell shrinks without turning).
  beginWork(swirl = true) { this._workN = 0; this.uniforms.uWorkSwirl.value = swirl ? 1 : 0; }
  markWork(cell, kind, k) {
    const kd = typeof kind === 'number' ? kind : WORK_KIND[kind];
    if (!this.w || cell < 0 || !kd || this._workN >= WORK_MAX) return false;
    this.cellPos(cell, _tmpV);
    this.uniforms.uWork.value[this._workN++].set(_tmpV.x, _tmpV.y, _tmpV.z, kd + Math.min(0.999, Math.max(0, k)));
    return true;
  }
  endWork() {
    const W = this.uniforms.uWork.value;
    for (let i = this._workN; i < WORK_MAX; i++) W[i].set(0, 0, 0, 0);
    this.uniforms.uWorkN.value = this._workN;
  }
  clearWork() { this._workN = 0; this.endWork(); }

  markCell(i) {
    const G = this.w.G;
    const x = i % G, y = ((i / G) | 0) % G, z = (i / (G * G)) | 0;
    for (const dz of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) {
      const cx = Math.floor((x + dx) / CHUNK), cy = Math.floor((y + dy) / CHUNK), cz = Math.floor((z + dz) / CHUNK);
      if (cx < 0 || cy < 0 || cz < 0 || cx >= this.nC || cy >= this.nC || cz >= this.nC) continue;
      this.dirtyChunks.add(cx + this.nC * (cy + this.nC * cz));
    }
    // W2: the first block under this cell (inward on each of its up axes) may open to the sky or
    // lose it: rebuild its chunk too, so its top starts bare or loses its cover.
    const c = [x, y, z], up = this._ups(x, y, z);
    for (let a = 0; a < 3; a++) {
      if (!(up & (3 << (a * 2)))) continue;
      const s = up & (1 << (a * 2)) ? 1 : -1, q = [x, y, z];
      for (let k = 0; k < G; k++) {
        q[a] -= s;
        if (q[a] < 0 || q[a] >= G) break;
        const j = q[0] + G * (q[1] + G * q[2]);
        if (this.w.type[j] === 0 && !(this.w.cave[j] && !this.w.reach[j])) continue;
        if (Math.abs(q[a] - c[a]) > 1) this.dirtyChunks.add(Math.floor(q[0] / CHUNK) + this.nC * (Math.floor(q[1] / CHUNK) + this.nC * Math.floor(q[2] / CHUNK)));
        break;
      }
    }
    this.shadowDirty = true;
  }

  // W2: a cell's up directions: the axes where its center is farthest from the planet center
  // (ties on the planet's edges and corners give two or three). Bits per axis a: 1 << 2a for +,
  // 2 << 2a for -.
  _ups(x, y, z) {
    const h = this.half, c0 = x + 0.5 - h, c1 = y + 0.5 - h, c2 = z + 0.5 - h;
    const m = Math.max(Math.abs(c0), Math.abs(c1), Math.abs(c2));
    let r = 0;
    if (Math.abs(c0) === m) r |= c0 > 0 ? 1 : 2;
    if (Math.abs(c1) === m) r |= c1 > 0 ? 4 : 8;
    if (Math.abs(c2) === m) r |= c2 > 0 ? 16 : 32;
    return r;
  }
  // W2: the cover cap stamp of the top of cell i on axis a (aWx): open tops seen since the first
  // build carry the face's weather seconds at the moment they opened; old open tops -1e9 (no cap);
  // tops that are not open to the sky 1e9 (no cover).
  _wxTop(i, x, y, z, a, s) {
    const w = this.w, G = w.G, bit = 1 << a, q = [x, y, z]; // (a, s) is an up face of the cell: the caller checks
    let open = true; // open to the sky: only outside air (no block, liquid or hidden cave) above it
    for (q[a] += s; q[a] >= 0 && q[a] < G; q[a] += s) {
      const j = q[0] + G * (q[1] + G * q[2]);
      if (w.type[j] !== 0 || (w.cave[j] && !w.reach[j])) { open = false; break; }
    }
    const key = i * 3 + a;
    if (!open) { this.wxOpen[i] &= ~bit; this.wxStamp.delete(key); return null; }
    if (!(this.wxOpen[i] & bit)) {
      this.wxOpen[i] |= bit;
      if (!this._wxFirst) { const f = a * 2 + (s > 0 ? 1 : 0), A = this.cover.acc; this.wxStamp.set(key, [A[f * 3], A[f * 3 + 1], A[f * 3 + 2]]); }
    }
    return this.wxStamp.get(key) || WX_OLD;
  }

  rebuild(maxChunks = 6) {
    let n = 0;
    for (const id of this.dirtyChunks) {
      if (n++ >= maxChunks) break;
      this.dirtyChunks.delete(id);
      this._buildChunk(id);
    }
  }

  _buildChunk(id) {
    const w = this.w, G = w.G, nC = this.nC;
    const cx = id % nC, cy = ((id / nC) | 0) % nC, cz = (id / (nC * nC)) | 0;
    const type = w.type, cave = w.cave, reach = w.reach;
    const at = (x, y, z) => x + G * (y + G * z);
    const inG = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < G && y < G && z < G;
    // Opaque for culling: a block, or air in a hidden cave.
    const opaque = (x, y, z) => {
      if (!inG(x, y, z)) return false;
      const i = at(x, y, z), t = type[i];
      if (t === 0) return cave[i] && !reach[i];
      return !MATERIALS[t].liquid;
    };
    const solidB = { pos: [], nor: [], col: [], acc: [], edge: [], ao: [], seed: [], kind: [], glow: [], pat: [], idx: [], wx: [] };
    const liqB = { pos: [], nor: [], col: [], acc: [], edge: [], ao: [], seed: [], kind: [], glow: [], pat: [], idx: [] };
    const h = this.half;
    for (let z = cz * CHUNK; z < Math.min(G, cz * CHUNK + CHUNK); z++)
      for (let y = cy * CHUNK; y < Math.min(G, cy * CHUNK + CHUNK); y++)
        for (let x = cx * CHUNK; x < Math.min(G, cx * CHUNK + CHUNK); x++) {
          const i = at(x, y, z), t = type[i];
          if (t === 0 || MATERIALS[t].liquid) { if (this.wxOpen[i]) { this.wxOpen[i] = 0; for (let a = 0; a < 3; a++) this.wxStamp.delete(i * 3 + a); } }
          if (t === 0) continue;
          const m = MATERIALS[t];
          const liquid = !!m.liquid;
          const B = liquid ? liqB : solidB;
          const [c0, c1] = matColors(m.name);
          const seed = hash3(x, y, z);
          const tint = 0.93 + seed * 0.1;
          const kind = m.ore || m.gem ? 2 : 1;
          const glow = MAT_GLOW[m.name] || 0;
          const pat = PATTERN[m.name] ?? 0;
          const ups = liquid ? 0 : this._ups(x, y, z);
          for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
            const isUp = ups & ((s > 0 ? 1 : 2) << (a * 2));
            const p = [x, y, z]; p[a] += s;
            if (liquid) {
              if (!inG(p[0], p[1], p[2])) continue;
              const nt = type[at(p[0], p[1], p[2])];
              if (nt !== 0 || opaque(p[0], p[1], p[2])) continue;
            } else if (opaque(p[0], p[1], p[2])) { if (isUp && this.wxOpen[i] & (1 << a)) this._wxTop(i, x, y, z, a, s); continue; }
            else if (inG(p[0], p[1], p[2])) {
              const nt = type[at(p[0], p[1], p[2])];
              if (nt !== 0 && !MATERIALS[nt].liquid) { if (isUp && this.wxOpen[i] & (1 << a)) this._wxTop(i, x, y, z, a, s); continue; }
            }
            const wx = liquid ? null : isUp ? this._wxTop(i, x, y, z, a, s) || WX_NONE : WX_NONE;
            const u = (a + 1) % 3, v = (a + 2) % 3;
            const corners = s > 0 ? [[0, 0], [1, 0], [1, 1], [0, 1]] : [[0, 0], [0, 1], [1, 1], [1, 0]];
            const base = B.pos.length / 3;
            const aos = [];
            for (const [cu, cv] of corners) {
              const q = [x, y, z];
              q[a] += s > 0 ? 1 : 0; q[u] += cu; q[v] += cv;
              B.pos.push(q[0] - h, q[1] - h, q[2] - h);
              const nn = [0, 0, 0]; nn[a] = s; B.nor.push(nn[0], nn[1], nn[2]);
              // Ambient occlusion from the 3 cells around this corner, in the outward layer.
              const o = [x, y, z]; o[a] += s;
              const su = [...o]; su[u] += cu ? 1 : -1;
              const sv = [...o]; sv[v] += cv ? 1 : -1;
              const sc = [...o]; sc[u] += cu ? 1 : -1; sc[v] += cv ? 1 : -1;
              const s1 = opaque(...su) ? 1 : 0, s2 = opaque(...sv) ? 1 : 0, s3 = opaque(...sc) ? 1 : 0;
              const occ = s1 && s2 ? 3 : s1 + s2 + s3;
              const ao = [1, 0.84, 0.7, 0.58][occ];
              aos.push(ao);
              B.ao.push(ao);
              B.col.push(c0.r * tint, c0.g * tint, c0.b * tint);
              B.acc.push(c1.r, c1.g, c1.b);
              B.edge.push(cu, cv);
              B.seed.push(seed); B.kind.push(kind); B.glow.push(glow); B.pat.push(pat);
              if (wx) B.wx.push(wx[0], wx[1], wx[2]);
            }
            // Flip the diagonal to follow the occlusion, so dark corners do not streak.
            if (aos[0] + aos[2] > aos[1] + aos[3]) B.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
            else B.idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
          }
        }
    let entry = this.chunks.get(id);
    if (!entry) {
      entry = { solid: new THREE.Mesh(new THREE.BufferGeometry(), this.solidMat), liquid: new THREE.Mesh(new THREE.BufferGeometry(), this.liquidMat) };
      entry.solid.castShadow = true; entry.solid.receiveShadow = true;
      entry.liquid.receiveShadow = true; entry.liquid.renderOrder = 2;
      this.planet.add(entry.solid); this.planet.add(entry.liquid);
      this.chunks.set(id, entry);
    }
    const fill = (mesh, B) => {
      const g = new THREE.BufferGeometry();
      if (B.idx.length) {
        g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(B.nor, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(B.col, 3));
        g.setAttribute('aAccent', new THREE.Float32BufferAttribute(B.acc, 3));
        g.setAttribute('aEdge', new THREE.Float32BufferAttribute(B.edge, 2));
        g.setAttribute('aAO', new THREE.Float32BufferAttribute(B.ao, 1));
        g.setAttribute('aSeed', new THREE.Float32BufferAttribute(B.seed, 1));
        g.setAttribute('aKind', new THREE.Float32BufferAttribute(B.kind, 1));
        g.setAttribute('aGlow', new THREE.Float32BufferAttribute(B.glow, 1));
        g.setAttribute('aPat', new THREE.Float32BufferAttribute(B.pat, 1));
        if (B.wx) g.setAttribute('aWx', new THREE.Float32BufferAttribute(B.wx, 3));
        g.setIndex(B.idx);
        g.computeBoundingSphere();
      }
      mesh.geometry.dispose();
      mesh.geometry = g;
      mesh.visible = B.idx.length > 0;
    };
    fill(entry.solid, solidB);
    fill(entry.liquid, liqB);
  }

  // ---------- camera ----------
  resize(w, h, dpr) {
    this.vw = w; this.vh = h;
    this.dpr = dpr;
    this.gl.setPixelRatio(dpr);
    this.gl.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w * dpr / 2, h * dpr / 2);
    this.tilt.uniforms.res.value.set(w * dpr, h * dpr);
    this.skyMat.uniforms.uRes.value.set(w * dpr, h * dpr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.pointScale = (h * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this._placeCamera();
  }

  // Far limit: the planet and its clouds fit the narrow side of the screen, edge to edge.
  fitDistance() {
    const R = GAME.planet / 2 + CEIL_H + 1.5;
    return R / Math.tan(this.halfNarrow()) + R * 0.12;
  }
  halfNarrow() {
    const vf = THREE.MathUtils.degToRad(this.camera.fov / 2);
    return Math.min(vf, Math.atan(Math.tan(vf) * this.camera.aspect));
  }
  // Height of the ground under the screen center (world z of the block top), or the planet surface.
  groundZ() {
    if (this.w && this.vw) {
      const p = this.pick(this.vw / 2, this.vh / 2);
      if (p && p.cell >= 0) return this.toWorld(this.cellPos(p.cell)).z + 0.5;
    }
    return GAME.planet / 2;
  }
  // Near limit: 2 blocks fill the narrow side of the screen, measured to the ground under the center.
  nearDistance() { return this.groundZ() + 1 / Math.tan(this.halfNarrow()); }
  get zoom() { return this.fitDistance() / (this.dist || this.fitDistance()); }

  // How far the view may pan off the planet's middle at camera distance d: none when zoomed out.
  _panLimit(d) {
    const far = this.fitDistance();
    const t = Math.max(0, Math.min(1, (far - d) / Math.max(1, far - GAME.planet)));
    return t * (GAME.planet / 2 + 2);
  }
  // The farthest camera distance whose pan limit reaches `pan` (the inverse of _panLimit).
  _panDistance(pan) {
    const far = this.fitDistance();
    return far - Math.min(1, pan / (GAME.planet / 2 + 2)) * Math.max(1, far - GAME.planet);
  }
  _placeCamera() {
    if (!this.dist) this.dist = this.fitDistance();
    const far = this.fitDistance();
    this.dist = Math.min(this.dist, far);
    // A focus on a point beyond the pan limit (high above a face's edge) may pan that far, until
    // the player moves the camera.
    const lim = Math.max(this._panLimit(this.dist), this._focusPan || 0);
    this.pan.clampScalar(-lim, lim);
    this.camera.position.set(this.pan.x, this.pan.y, this.dist);
    this.camera.lookAt(this.pan.x, this.pan.y, 0);
    this.shadowDirty = true;
  }

  // Camera rules (platform):
  // - Zoom works on a log scale of the height above the planet surface, so one wheel notch or a
  //   pinch ratio changes what you see by the same factor at every zoom level.
  // - Zoom keeps the point under the cursor or between the fingers where it is.
  // - A drag turns the planet less when zoomed in, so the ground follows the finger.
  // - The planet keeps the orientation the player gives it. Nothing rolls it back by itself
  //   (owner request, round 7). Only the reset-view key levels it on purpose.
  // - The camera only moves out by itself when it would clip into terrain.
  _userCam() { this._camAt = this._userAt = performance.now(); this._focus = null; this._focusPan = 0; }
  _height() { return Math.max(0.05, (this.dist || this.fitDistance()) - GAME.planet / 2); }
  rotateBy(dx, dy, user = true) {
    if (user) {
      this._userCam();
      const k = THREE.MathUtils.clamp(this._height() / Math.max(1, this.fitDistance() - GAME.planet / 2), 0.04, 1);
      dx *= k; dy *= k;
    }
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(dy, dx, 0, 'XYZ'));
    this.rot.premultiply(q).normalize();
    this.planet.quaternion.copy(this.rot);
    this.shadowDirty = true;
  }
  rollBy(a, user = true) {
    if (user) this._userCam();
    this.rot.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a)).normalize();
    this.planet.quaternion.copy(this.rot);
    this.shadowDirty = true;
  }
  // f > 1 zooms in. (px, py): the screen point that stays put. smooth: ease there over a few frames.
  zoomBy(f, px, py, smooth = false) {
    if (!(f > 0) || f === 1) return;
    this._userCam();
    if (smooth) { this._zoomGoal = (this._zoomGoal || 0) + Math.log(f); this._zoomAt = px === undefined ? null : [px, py]; return; }
    this.planet.updateMatrixWorld();
    const far = this.fitDistance(), near = Math.min(this.nearDistance(), far), ref = GAME.planet / 2;
    const d0 = this.dist || far;
    const d = THREE.MathUtils.clamp(ref + this._height() / f, near, far);
    if (px !== undefined && this.vw) {
      const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const nx = (px / this.vw) * 2 - 1, ny = 1 - (py / this.vh) * 2;
      this.pan.x += (d0 - d) * nx * tv * this.camera.aspect;
      this.pan.y += (d0 - d) * ny * tv;
    }
    this.dist = d;
    this._placeCamera();
  }
  panBy(dx, dy) {
    this._userCam();
    const k = this.dist / this.vh * 0.9;
    this.pan.x -= dx * k; this.pan.y += dy * k;
    this._placeCamera();
  }
  // Roll angle that levels the planet: the face axis that points most up goes to screen up.
  _levelAngle() {
    const v = new THREE.Vector3();
    let best = null, by = -Infinity;
    for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      v.set(x, y, z).applyQuaternion(this.rot);
      if (v.y > by) { by = v.y; best = v.clone(); }
    }
    if (Math.hypot(best.x, best.y) < 0.2) return 0; // looking straight along it: nothing to level
    return Math.atan2(best.x, best.y);
  }
  // opts.level: also roll the planet level (the reset-view key). Ambient mode keeps the roll.
  resetView(opts = { level: true }) {
    this._focus = null; this._focusPan = 0;
    this.dist = this.fitDistance(); this.pan.set(0, 0); this._zoomGoal = 0;
    const a = opts.level ? this._levelAngle() : 0;
    if (a) this.rollBy(a, false);
    this._placeCamera();
  }
  // Turn, pan and zoom so a planet-space point sits at the screen center, seen straight down its face.
  // opts: { up: planet-space direction to look down (default: the point's direction),
  //         px: pixels one block should span on screen (default 56), instant: jump (reduce motion) }.
  // Eases over about 0.8 s; any camera input by the player cancels it.
  focusOn(point, opts = {}) {
    this.planet.updateMatrixWorld();
    const up = (opts.up ? opts.up.clone() : point.clone()).normalize();
    const cur = up.clone().applyQuaternion(this.rot);
    // Seen a little from the side, so a chest's light column rises up the screen instead of
    // pointing at the lens and hiding the chest. A deep, narrow pit would hide it at an angle:
    // then steeper, down to straight above.
    // The pan limit (_placeCamera) also bounds the tilt: a tilted view pans the point off the
    // planet's middle, and a pan past the limit at the goal zoom would leave the point off
    // center. Take the most tilted view that is clear and fits; else the first clear one.
    const tilts = opts.tilt !== undefined ? [opts.tilt] : [0.45, 0.3, 0.15, 0];
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const px = opts.px || 48;
    const far = this.fitDistance();
    let fit = null, clear = null, last = null;
    const clears = [];
    for (const tilt of tilts) {
      const q = this._facing(cur, tilt);
      // Where the point lands once turned: pan to it, and measure the zoom from its height.
      const p = point.clone().applyQuaternion(q), r = p.z;
      // Never closer than the zoom limit, so the next wheel or pinch does not jump.
      const dMin = Math.min(Math.max(r + 2.5, this.nearDistance()), far);
      const d = THREE.MathUtils.clamp(r + (this.vh || 800) / (2 * tv * px), dMin, far);
      last = { q, p, d, dMin };
      if (!this._clearAbove(point, new THREE.Vector3(0, 0, 1).applyQuaternion(q.clone().invert()))) continue;
      if (!clear) clear = last;
      clears.push(last);
      if (Math.max(Math.abs(p.x), Math.abs(p.y)) <= this._panLimit(d) + 1e-3) { fit = last; break; }
    }
    // No clear view fits at the asked zoom (a point high above a face's edge): come closer, to a
    // zoom whose pan limit reaches the point (with half a block to spare), on the most tilted
    // clear view the zoom limit allows.
    for (const c of fit ? [] : clears) {
      const need = Math.max(Math.abs(c.p.x), Math.abs(c.p.y)) + 0.5;
      if (need > this._panLimit(-Infinity)) continue; // beyond the limit even fully zoomed in
      const d = this._panDistance(need);
      if (d >= c.dMin) { fit = { ...c, d: Math.min(d, c.d) }; break; }
    }
    const { q: q1, p: p1, d: d1 } = fit || clear || last; // none clear: straight above, as before
    // Nothing fits even up close: allow this focus the pan it needs, so the point is centered.
    this._focusPan = fit ? 0 : Math.max(Math.abs(p1.x), Math.abs(p1.y));
    this._zoomGoal = 0; this._place = null; // a focus (chest, notice) takes over the placing zoom
    this._focus = { q0: this.rot.clone(), q1, d0: this.dist || far, d1, p0: this.pan.clone(), p1: new THREE.Vector2(p1.x, p1.y), t0: performance.now(), dur: 800 };
    if (opts.instant) this._stepFocus(Infinity);
  }
  // Planet rotation that turns direction cur (screen space now) to look at the camera from
  // tilt radians below, spun about the view line so a face axis points straight up the screen
  // (the idle auto-level then has nothing to do and cannot roll the target off the center).
  _facing(cur, tilt) {
    const view = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt));
    const q = new THREE.Quaternion().setFromUnitVectors(cur, view).multiply(this.rot).normalize();
    const e2 = new THREE.Vector3(0, view.z, -view.y), ax = new THREE.Vector3();
    let best = -Infinity, ang = 0;
    for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      ax.set(x, y, z).applyQuaternion(q);
      if (Math.abs(ax.dot(view)) > 0.5) continue; // the face's own axis (and its opposite)
      const v = ax.dot(e2);
      if (v > best) { best = v; ang = Math.PI / 2 - Math.atan2(v, ax.x); }
    }
    return q.premultiply(new THREE.Quaternion().setFromAxisAngle(view, ang)).normalize();
  }
  // True if no solid block stands on the line from a planet-space point along dir.
  _clearAbove(point, dir) {
    if (!this.w) return true;
    const w = this.w, G = w.G, h = this.half, p = point.clone().addScalar(h);
    for (let t = 0.4; t < G * 2; t += 0.25) {
      const x = Math.floor(p.x + dir.x * t), y = Math.floor(p.y + dir.y * t), z = Math.floor(p.z + dir.z * t);
      if (x < 0 || y < 0 || z < 0 || x >= G || y >= G || z >= G) return true;
      const ty = w.type[x + G * (y + G * z)];
      if (ty !== 0) return false; // water hides it too
    }
    return true;
  }
  _stepFocus(t) {
    const f = this._focus;
    const k = Math.min(1, (t - f.t0) / f.dur), e = k * k * (3 - 2 * k);
    if (!f.keepRot) { this.rot.slerpQuaternions(f.q0, f.q1, e); this.planet.quaternion.copy(this.rot); }
    this.dist = f.d0 + (f.d1 - f.d0) * e;
    this.pan.lerpVectors(f.p0, f.p1, e);
    this._camAt = performance.now(); // no auto-level fight while it moves
    this._placeCamera();
    if (k >= 1) this._focus = null;
  }
  // P2: placing zoom. A successful placement eases pan and zoom toward the landing point (the
  // planet's rotation is the player's and is never touched), holds while placements keep coming
  // (each one pushes the hold to `hold` ms after it), then eases back to the player's zoom and pan.
  // Only zooms in when the view is farther than the placing zoom (px: pixels per block). Camera
  // input by the player ends it: their camera wins and nothing eases back.
  placeZoom(point, opts = {}) {
    const now = performance.now(), hold = opts.hold ?? 2500;
    let z = this._place;
    if (z && this._userAt > z.at) z = this._place = null;
    if (z && !z.back) { z.until = now + hold; return true; }
    this.planet.updateMatrixWorld();
    const p1 = point.clone().applyQuaternion(this.rot), r = p1.z;
    if (r <= 0) return false; // far side: nothing to zoom to
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const far = this.fitDistance(), d0 = this.dist || far;
    const d1 = THREE.MathUtils.clamp(r + (this.vh || 800) / (2 * tv * (opts.px || 30)), Math.min(Math.max(r + 2.5, this.nearDistance()), far), far);
    if (!z && d0 <= d1 * 1.1) return false; // already close: keep the player's view
    const view = z ? z.view : { dist: d0, pan: this.pan.clone() };
    this._place = z = { view, at: now, until: now + hold, back: false };
    this._zoomGoal = 0;
    this._focus = { keepRot: true, d0, d1, p0: this.pan.clone(), p1: new THREE.Vector2(p1.x, p1.y), t0: now, dur: opts.dur || 800 };
    return true;
  }
  // Ease back (dur ms), or jump back at once (0). Called by the hold timer, and by ambient mode.
  placeZoomEnd(dur = 600) {
    const z = this._place;
    if (!z) return;
    if (this._userAt > z.at) { this._place = null; return; }
    z.back = true;
    this._focus = { keepRot: true, d0: this.dist, d1: z.view.dist, p0: this.pan.clone(), p1: z.view.pan.clone(), t0: performance.now(), dur: Math.max(1, dur) };
    if (!dur) this._stepFocus(Infinity);
  }
  _stepPlace(t) {
    const z = this._place;
    if (!z) return;
    if (this._userAt > z.at) { this._place = null; return; }
    if (!z.back && t >= z.until) this.placeZoomEnd();
    else if (z.back && !this._focus) this._place = null;
  }
  // Keep and give back the player's zoom and pan (ambient mode uses its own view).
  saveView() { if (!this._saved) this._saved = { dist: this.dist, pan: this.pan.clone() }; }
  restoreView() {
    if (!this._saved) return;
    this.dist = this._saved.dist; this.pan.copy(this._saved.pan); this._saved = null;
    this._placeCamera();
  }
  // Called once a frame: eased wheel zoom and focus, push out of terrain.
  // Real time, not the capped frame dt: the camera is presentation, and a slow device must ease
  // at the same speed.
  _stepCamera() {
    const t = performance.now(), dt = Math.min(0.25, (t - (this._camT || t)) / 1000);
    this._camT = t;
    if (this._focus) this._stepFocus(t);
    this._stepPlace(t);
    if (this._zoomGoal) {
      let part = this._zoomGoal * Math.min(1, dt * 14);
      if (Math.abs(this._zoomGoal - part) < 1e-3) part = this._zoomGoal;
      this._zoomGoal -= part;
      const at = this._zoomAt, at0 = this._camAt;
      this.zoomBy(Math.exp(part), at ? at[0] : undefined, at ? at[1] : undefined);
      this._camAt = at0; // easing is not new input
    }
    // Clip guard: the near plane must stay above the ground under the center.
    if (this.dist && this.w && (this._nearT = (this._nearT || 0) + dt) > 0.1) {
      this._nearT = 0;
      const min = this.groundZ() + 1.0;
      if (this.dist < min) { this.dist += (min + 0.2 - this.dist) * 0.5; this._placeCamera(); }
    }
  }

  // ---------- picking ----------
  // Returns { cell, air, liquid } for the first block on the ray, or null.
  ray(px, py) {
    const ndc = new THREE.Vector2((px / this.vw) * 2 - 1, -(py / this.vh) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, this.camera);
    const inv = new THREE.Matrix4().copy(this.planet.matrixWorld).invert();
    const o = rc.ray.origin.clone().applyMatrix4(inv);
    const d = rc.ray.direction.clone().transformDirection(inv);
    return { origin: o, dir: d, world: rc.ray };
  }

  pick(px, py) {
    if (!this.w) return null;
    const { origin, dir } = this.ray(px, py);
    const w = this.w, G = w.G, h = this.half;
    // Move to the grid box, then step with DDA.
    const p = origin.clone().addScalar(h);
    const t0 = this._boxEnter(p, dir, G);
    if (t0 === null) return null;
    p.addScaledVector(dir, t0 + 1e-4);
    let x = Math.floor(p.x), y = Math.floor(p.y), z = Math.floor(p.z);
    const sx = Math.sign(dir.x), sy = Math.sign(dir.y), sz = Math.sign(dir.z);
    const tdx = Math.abs(1 / dir.x), tdy = Math.abs(1 / dir.y), tdz = Math.abs(1 / dir.z);
    let tmx = sx > 0 ? (x + 1 - p.x) * tdx : (p.x - x) * tdx;
    let tmy = sy > 0 ? (y + 1 - p.y) * tdy : (p.y - y) * tdy;
    let tmz = sz > 0 ? (z + 1 - p.z) * tdz : (p.z - z) * tdz;
    let prev = -1, liquid = -1;
    for (let k = 0; k < G * 3; k++) {
      if (x < 0 || y < 0 || z < 0 || x >= G || y >= G || z >= G) return null;
      const i = x + G * (y + G * z);
      const t = w.type[i];
      if (t !== 0) {
        const m = MATERIALS[t];
        // Water, lava and other liquids are blocks too: a tap on a pond hits the liquid.
        if (m.liquid) return { cell: i, air: prev, liquid: i, core: false };
        if (isDiggable(t) || m.core) return { cell: i, air: prev, liquid, core: !!m.core };
      } else if (w.cave[i] && !w.reach[i]) {
        // Hidden cave air looks like rock: the ray stops at the rock face in front of it.
        return { cell: -1, air: prev, liquid };
      }
      if (t === 0) prev = i; // the last air cell: a tap on water places things on the air above it
      if (tmx < tmy && tmx < tmz) { x += sx; tmx += tdx; } else if (tmy < tmz) { y += sy; tmy += tdy; } else { z += sz; tmz += tdz; }
    }
    return null;
  }

  _boxEnter(p, d, G) {
    let tmin = 0, tmax = Infinity;
    for (const a of ['x', 'y', 'z']) {
      if (Math.abs(d[a]) < 1e-9) { if (p[a] < 0 || p[a] > G) return null; continue; }
      let t1 = (0 - p[a]) / d[a], t2 = (G - p[a]) / d[a];
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    }
    return tmax >= tmin ? tmin : null;
  }

  // World position of a planet-space point.
  toWorld(v, out = new THREE.Vector3()) { return out.copy(v).applyMatrix4(this.planet.matrixWorld); }
  toScreen(worldV) {
    const v = worldV.clone().project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.vw, y: (-v.y * 0.5 + 0.5) * this.vh, behind: v.z > 1 };
  }

  // ---------- per frame ----------
  // Ambient mode: the clock casts a shadow on the planet. An invisible plane with the time
  // as an alpha mask floats between the sun and the planet. Only the shadow pass sees it.
  // o: { text }, or null to hide. The shadow lands on the middle of the face that best faces
  // both the sun and the camera, so it stays sharp and readable while the planet turns.
  setClockShadow(o) {
    if (!o) { if (this.clockCaster && this.clockCaster.visible) { this.clockCaster.visible = false; this.shadowDirty = true; } return; }
    if (!this.clockCaster) {
      const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 320;
      const tex = new THREE.CanvasTexture(cv);
      // three.js copies map and alphaTest from this material into its shadow material,
      // so the time itself (not the whole plane) casts the shadow.
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));
      m.castShadow = true; m.frustumCulled = false; m.renderOrder = -1;
      this.scene.add(m);
      this.clockCaster = m; this.clockCv = cv; this.clockTex = tex; this.clockText = ''; this.clockAim = null;
    }
    const m = this.clockCaster;
    if (o.text !== this.clockText) {
      this.clockText = o.text;
      const g = this.clockCv.getContext('2d');
      g.clearRect(0, 0, 1024, 320);
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '700 230px system-ui, -apple-system, "Segoe UI", sans-serif';
      g.fillText(o.text, 512, 165, 1000);
      this.clockTex.needsUpdate = true;
      this.shadowDirty = true;
    }
    const toLight = this.key.position.clone().normalize();
    const toCam = this.camera.position.clone().normalize();
    let best = null, bs = -1e9;
    for (const n of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const v = new THREE.Vector3(...n).applyQuaternion(this.planet.quaternion);
      const a = v.dot(toLight), c = v.dot(toCam);
      const sc = Math.min(a, c) + 0.3 * (a + c); // both sides must be good
      if (sc > bs) { bs = sc; best = v; }
    }
    const aim = best.multiplyScalar(GAME.planet / 2 + 2).add(this.planet.position);
    this.clockAim = this.clockAim ? this.clockAim.lerp(aim, 0.04) : aim.clone();
    const pos = this.clockAim.clone().addScaledVector(toLight, 14);
    if (!m.visible || pos.distanceToSquared(m.position) > 1e-4) {
      m.visible = true;
      m.position.copy(pos);
      m.lookAt(pos.clone().add(toLight));
      m.scale.set(22, 22 * 320 / 1024, 1);
      this.shadowDirty = true;
    }
  }

  setCracks(list) {
    const m = new THREE.Matrix4();
    const attr = this.cracks.geometry.getAttribute('aStage');
    let n = 0;
    for (const { cell, stage } of list) {
      if (n >= 256) break;
      const p = this.cellPos(cell);
      m.makeTranslation(p.x, p.y, p.z);
      this.cracks.setMatrixAt(n, m);
      attr.array[n] = Math.min(9, Math.max(0, Math.floor(stage * 10)));
      n++;
    }
    this.cracks.count = n;
    this.cracks.instanceMatrix.needsUpdate = true;
    attr.needsUpdate = true;
  }

  // A quick pop of light on a block that was hit. big: the block broke.
  popBlock(cell, big) {
    if (!this.pops) {
      this.pops = [];
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
      this.popMesh = new THREE.InstancedMesh(new RoundedBoxGeometry(1, 1, 1, 2, 0.12), mat, 16);
      this.popMesh.count = 0; this.popMesh.frustumCulled = false;
      this.planet.add(this.popMesh);
    }
    if (this.pops.length >= 16) this.pops.shift();
    this.pops.push({ p: this.cellPos(cell), t: 0, big });
    if (big && !this.reduceMotion) this.shake = 0.16;
  }
  _stepPops(dt) {
    if (!this.pops) return;
    const m = new THREE.Matrix4();
    this.pops = this.pops.filter((p) => (p.t += dt) < 0.22);
    this.pops.forEach((p, i) => {
      const k = p.t / 0.22, s = 1.0 + (p.big ? 0.35 : 0.14) * Math.sin(k * Math.PI);
      m.makeScale(s, s, s).setPosition(p.p);
      this.popMesh.setMatrixAt(i, m);
    });
    this.popMesh.count = this.pops.length;
    this.popMesh.material.opacity = 0.35;
    this.popMesh.instanceMatrix.needsUpdate = true;
    if (this.shake > 0) {
      this.shake -= dt;
      const a = Math.max(0, this.shake) * 0.9;
      this.camera.position.set(this.pan.x + (Math.random() - 0.5) * a, this.pan.y + (Math.random() - 0.5) * a, this.dist);
      if (this.shake <= 0) this._placeCamera();
    }
  }

  setQuality(q) { if (q !== this.quality) { this.quality = q; this.shadowDirty = true; } }
  // Weather on every face at once (rare events). 'restore' gives each face its own (sim) weather again.
  setWeather(kind) {
    if (!this.ambient) return;
    if (kind === 'restore') this.ambient.clearWeatherOverride();
    else this.ambient.setFaceWeatherAll(kind);
    this.weather = kind;
  }

  // W2: the weather cover per face, from the sim's weather and level.time (weatherfx.js), into the
  // block uniforms. Not motion, so it runs with reduce motion too. No allocation.
  _stepCover() {
    if (!this.state) return;
    const C = this.cover.update(this.state, this.ambient ? this.ambient.weatherOverride : null), U = this.uniforms;
    for (let f = 0; f < 6; f++) {
      U.uCover.value[f].fromArray(C.v, f * 4);
      U.uWxAcc.value[f].fromArray(C.acc, f * 3);
    }
  }
  // W2 (tests, dev): the cover on the top of cell i facing axis a, sign s, as the shader draws it.
  topCover(i, a, s) {
    const G = this.w.G, x = i % G, y = ((i / G) | 0) % G, z = (i / (G * G)) | 0;
    const f = a * 2 + (s > 0 ? 1 : 0), C = this.cover, key = i * 3 + a;
    const open = (this.wxOpen[i] & (1 << a)) && (this._ups(x, y, z) & ((s > 0 ? 1 : 2) << (a * 2)));
    const st = open ? this.wxStamp.get(key) || WX_OLD : WX_NONE;
    return [0, 1, 2].map((c) => Math.min(C.v[f * 4 + c], Math.min(1, Math.max(0, (C.acc[f * 3 + c] - st[c]) / COVER_RISE[c]))));
  }

  frame(dt) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    this.rebuild(this.quality === 'low' ? 2 : 6);
    if (this.ambient) this.ambient.update(dt, this.night);
    this._stepCover();
    this._stepPops(dt);
    // Reduce motion: the sky holds still (its clock, the stars, the dust; no meteors).
    const still = typeof document !== 'undefined' && document.body.classList.contains('reduce-motion');
    if (!still) this.skyMat.uniforms.uTime.value = this.time;
    if (!still) this.uniforms.uWxClock.value += dt; // W2 pulse, shimmer and glints: hold still with reduce motion
    this._stepSkyExtras(dt, still);
    if (!still) this.stars.rotation.y += dt * 0.004;
    this.planet.updateMatrixWorld();
    this._stepCamera(dt);
    // Shadows: whenever something changed, else 20 (high) or 10 (mid) times a second for drifting
    // clouds and life. Ambient mode turns the planet all the time, so its shadows (clouds, objects,
    // the clock) redraw every frame; main.js caps ambient mode at 30 fps, which bounds the cost.
    // (A 4-per-second cap here made ambient shadows jump: owner report, round 7.)
    const now = this.time;
    const since = now - this.lastShadow;
    const due = this.ambientMode || this.shadowDirty || since > (this.quality === 'high' ? 0.05 : 0.1);
    if (due) {
      this.gl.shadowMap.needsUpdate = true;
      this.shadowDirty = false;
      this.lastShadow = now;
    }
    if (this.quality === 'low') {
      this.gl.render(this.scene, this.camera);
    } else {
      this.bloom.enabled = true;
      this.tilt.enabled = this.quality === 'high';
      this.composer.render(dt);
    }
  }
}
const _axisY = new THREE.Vector3(0, 1, 0);
const _haloC = new THREE.Color();
const _tmpV = new THREE.Vector3();
const WX_OLD = [-1e9, -1e9, -1e9], WX_NONE = [1e9, 1e9, 1e9]; // W2 aWx: open since the world was shown; not an open top
