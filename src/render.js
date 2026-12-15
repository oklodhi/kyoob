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
import { CEIL_H } from './ambient.js';
import { GAME } from './content.js';
import { isDiggable } from './world.js';

const CHUNK = 8;
export { CEIL_H } from './ambient.js';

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
    this.uniforms = { uTime: { value: 0 }, uGlow: { value: 0.4 }, uNight: { value: 0 } };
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
    this.key.position.set(-40, 55, 60);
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
      uniforms: { top: { value: new THREE.Color() }, bottom: { value: new THREE.Color() }, uRes: { value: new THREE.Vector2(1, 1) }, uNight: { value: 0 }, uTime: this.uniforms.uTime },
      vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      // Layers: gradient, a warm band near the bottom, soft haze bands, and the sun or moon
      // where the key light comes from (top left), so light and sky agree.
      fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform vec2 uRes; uniform float uNight; uniform float uTime;
        float hh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        void main(){ vec2 q = gl_FragCoord.xy / uRes; float asp = uRes.x / uRes.y;
          vec3 c = mix(bottom, top, smoothstep(0.0, 1.0, q.y));
          c = mix(c, bottom * 1.12, (1.0 - smoothstep(0.0, 0.35, q.y)) * 0.35);
          float band = sin(q.y * 9.0 + sin(q.x * 3.0 + uTime * 0.02) * 0.6) * 0.5 + 0.5;
          c += vec3(1.0) * band * 0.025 * (1.0 - q.y);
          vec2 sp = vec2(0.16, 0.9); vec2 d = (q - sp) * vec2(asp, 1.0); float r = length(d);
          if (uNight < 0.5) {
            c += vec3(1.0, 0.86, 0.66) * exp(-r * 6.0) * 0.22 + vec3(1.0, 0.95, 0.85) * exp(-r * 22.0) * 0.25;
            c = mix(c, vec3(1.0, 0.95, 0.82) * 0.97, smoothstep(0.04, 0.034, r));
          } else {
            c += vec3(0.75, 0.8, 1.0) * exp(-r * 7.0) * 0.25;
            float moon = smoothstep(0.04, 0.034, r);
            float crater = smoothstep(0.012, 0.008, length(d - vec2(0.01, 0.006))) * 0.12 + smoothstep(0.008, 0.005, length(d + vec2(0.012, -0.004))) * 0.1;
            c = mix(c, vec3(0.93, 0.94, 1.0) - crater, moon);
          }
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
          attribute vec2 aEdge; attribute float aAO; attribute vec3 aAccent; attribute float aSeed; attribute float aKind; attribute float aGlow;
          varying vec2 vEdge; varying float vAO; varying vec3 vAccent; varying float vSeed; varying float vKind; varying float vGlow;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vEdge = aEdge; vAO = aAO; vAccent = aAccent; vSeed = aSeed; vKind = aKind; vGlow = aGlow;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uTime; uniform float uGlow; uniform float uNight;
          varying vec2 vEdge; varying float vAO; varying vec3 vAccent; varying float vSeed; varying float vKind; varying float vGlow;
          float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            vec2 cell = floor(vEdge * 6.0);
            float r = h21(cell + vSeed * 97.0);
            vec3 base = diffuseColor.rgb;
            if (vKind > 1.5) { diffuseColor.rgb = r > 0.74 ? vAccent : base; }          // ore speckles
            else { diffuseColor.rgb = mix(base, vAccent, step(0.55, r) * 0.7); }       // soft pixel texture
            ${liquid ? 'diffuseColor.rgb *= 0.9 + 0.1 * sin(uTime*1.7 + (vEdge.x+vEdge.y)*9.0 + vSeed*6.0);' : ''}
            float e = min(min(vEdge.x, 1.0 - vEdge.x), min(vEdge.y, 1.0 - vEdge.y));
            float bevel = smoothstep(0.0, 0.07, e);                                   // rounded edge look
            diffuseColor.rgb *= mix(0.8, 1.0, bevel);
            diffuseColor.rgb += (1.0 - smoothstep(0.02, 0.06, e)) * 0.035;            // soft highlight on the rim
            diffuseColor.rgb *= vAO;
          }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * vGlow * uGlow;
          ${liquid ? `{ vec2 gp = floor(vEdge * 5.0) + vSeed * 31.0; float tw = sin(uTime * 2.3 + h21(gp) * 40.0);
            totalEmissiveRadiance += vec3(1.0) * smoothstep(0.996, 1.0, tw) * (0.5 - 0.25 * uNight);
            totalEmissiveRadiance += diffuseColor.rgb * (0.32 - 0.12 * uNight); }` : ''}`);
    };
    this.solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
    this.solidMat.onBeforeCompile = (s) => patch(s, false);
    // Liquids: Phong with a strong specular, so sun and moon light glint on water and lava.
    this.liquidMat = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0xffffff, shininess: 120, transparent: true, opacity: 0.86, depthWrite: false });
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
    // Far planets: small voxel worlds in the distance.
    this.far = [];
    const specs = [[-170, 95, -360, 9, '#e8d2a0', '#c27a52'], [230, -70, -420, 6, '#b88ac7', '#e8e6b0'], [130, 170, -480, 13, '#8fbbe8', '#f4f8ff'], [-260, -140, -520, 7, '#8a3a3a', '#ff8a2a']];
    for (const [x, y, z, size, a, b] of specs) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(new RoundedBoxGeometry(size, size, size, 2, size * 0.08), new THREE.MeshStandardMaterial({ color: a, roughness: 0.9 }));
      const cap = new THREE.Mesh(new RoundedBoxGeometry(size * 1.02, size * 0.25, size * 1.02, 2, size * 0.05), new THREE.MeshStandardMaterial({ color: b, roughness: 0.9 }));
      cap.position.y = size * 0.4;
      g.add(core, cap);
      g.position.set(x, y, z);
      g.rotation.set(Math.random(), Math.random(), 0);
      this.scene.add(g);
      this.far.push(g);
    }
    // Shooting stars at night.
    this.meteor = new THREE.Mesh(new THREE.BoxGeometry(14, 0.35, 0.35), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.meteor.position.z = -300;
    this.scene.add(this.meteor);
    this.meteorT = 6;
  }

  _stepSkyExtras(dt) {
    for (const g of this.far) { g.rotation.y += dt * 0.02; g.rotation.x += dt * 0.007; g.visible = this.quality !== 'low'; }
    this.meteorT -= dt;
    const m = this.meteor;
    if (this.night && this.meteorT <= 0) { this.meteorT = 9 + Math.random() * 14; m.userData = { t: 0, x: -150 + Math.random() * 300, y: 60 + Math.random() * 120 }; }
    if (m.userData.t !== undefined && m.userData.t < 1.2) {
      m.userData.t += dt;
      const k = m.userData.t;
      m.position.set(m.userData.x + k * 160, m.userData.y - k * 70, -300);
      m.rotation.z = -0.41;
      m.material.opacity = Math.sin(Math.min(1, k / 1.2) * Math.PI) * 0.9;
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
    this.state = state;
    const w = state._w;
    this.w = w;
    for (const m of this.chunks.values()) { this.planet.remove(m.solid); this.planet.remove(m.liquid); m.solid.geometry.dispose(); m.liquid.geometry.dispose(); }
    this.chunks.clear();
    this.half = w.G / 2;
    this.nC = Math.ceil(w.G / CHUNK);
    for (let cz = 0; cz < this.nC; cz++) for (let cy = 0; cy < this.nC; cy++) for (let cx = 0; cx < this.nC; cx++) this.dirtyChunks.add(cx + this.nC * (cy + this.nC * cz));
    this.rebuild(Infinity);
    const fam = w.family;
    this.palette = SKIES[fam];
    this.applySky();
    this.shadowDirty = true;
  }

  applySky() {
    const p = this.palette || SKIES[0];
    const n = this.night;
    this.skyMat.uniforms.top.value.set(n ? p[2] : p[0]);
    this.skyMat.uniforms.bottom.value.set(n ? p[3] : p[1]);
    this.stars.visible = n || (this.w && this.w.family >= 5);
    this.hemi.intensity = n ? 0.7 : 0.62;
    this.hemi.color.set(n ? 0xa8b4ff : 0xdfe8ff);
    this.hemi.groundColor.set(n ? 0x5a4a8a : 0x9a88b8);
    this.key.color.set(n ? 0xc8d0ff : 0xfff0dc);
    this.key.intensity = n ? 2.1 : 3.6;
    this.rim.intensity = n ? 0.9 : 0.9;
    this.uniforms.uGlow.value = n ? 1.4 : 0.35;
    this.uniforms.uNight.value = n ? 1 : 0;
    this.skyMat.uniforms.uNight.value = n ? 1 : 0;
    const halo = this.palette ? (n ? this.palette[3] : this.palette[0]) : '#9ad0ff';
    this.halo.material.uniforms.uColor.value.set(halo).lerp(new THREE.Color(n ? '#b8a8ff' : '#cfe6ff'), 0.5);
    this.shadowDirty = true;
    this.shadowDirty = true;
  }

  setNight(n) { if (n !== this.night) { this.night = n; this.applySky(); } }

  cellPos(i, out = new THREE.Vector3()) {
    const G = this.w.G;
    return out.set((i % G) - this.half + 0.5, (((i / G) | 0) % G) - this.half + 0.5, ((i / (G * G)) | 0) - this.half + 0.5);
  }

  markCell(i) {
    const G = this.w.G;
    const x = i % G, y = ((i / G) | 0) % G, z = (i / (G * G)) | 0;
    for (const dz of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) {
      const cx = Math.floor((x + dx) / CHUNK), cy = Math.floor((y + dy) / CHUNK), cz = Math.floor((z + dz) / CHUNK);
      if (cx < 0 || cy < 0 || cz < 0 || cx >= this.nC || cy >= this.nC || cz >= this.nC) continue;
      this.dirtyChunks.add(cx + this.nC * (cy + this.nC * cz));
    }
    this.shadowDirty = true;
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
    const solidB = { pos: [], nor: [], col: [], acc: [], edge: [], ao: [], seed: [], kind: [], glow: [], idx: [] };
    const liqB = { pos: [], nor: [], col: [], acc: [], edge: [], ao: [], seed: [], kind: [], glow: [], idx: [] };
    const h = this.half;
    for (let z = cz * CHUNK; z < Math.min(G, cz * CHUNK + CHUNK); z++)
      for (let y = cy * CHUNK; y < Math.min(G, cy * CHUNK + CHUNK); y++)
        for (let x = cx * CHUNK; x < Math.min(G, cx * CHUNK + CHUNK); x++) {
          const i = at(x, y, z), t = type[i];
          if (t === 0) continue;
          const m = MATERIALS[t];
          const liquid = !!m.liquid;
          const B = liquid ? liqB : solidB;
          const [c0, c1] = matColors(m.name);
          const seed = hash3(x, y, z);
          const tint = 0.93 + seed * 0.1;
          const kind = m.ore || m.gem ? 2 : 1;
          const glow = MAT_GLOW[m.name] || 0;
          for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
            const p = [x, y, z]; p[a] += s;
            if (liquid) {
              if (!inG(p[0], p[1], p[2])) continue;
              const nt = type[at(p[0], p[1], p[2])];
              if (nt !== 0 || opaque(p[0], p[1], p[2])) continue;
            } else if (opaque(p[0], p[1], p[2])) continue;
            else if (inG(p[0], p[1], p[2])) {
              const nt = type[at(p[0], p[1], p[2])];
              if (nt !== 0 && !MATERIALS[nt].liquid) continue;
            }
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
              B.seed.push(seed); B.kind.push(kind); B.glow.push(glow);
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
  // Near limit: 2 blocks fill the narrow side of the screen, measured to the ground under the center.
  nearDistance() {
    let hitZ = GAME.planet / 2;
    if (this.w && this.vw) {
      const p = this.pick(this.vw / 2, this.vh / 2);
      if (p && p.cell >= 0) hitZ = this.toWorld(this.cellPos(p.cell)).z + 0.5;
    }
    return hitZ + 1 / Math.tan(this.halfNarrow());
  }
  get zoom() { return this.fitDistance() / (this.dist || this.fitDistance()); }

  _placeCamera() {
    if (!this.dist) this.dist = this.fitDistance();
    const far = this.fitDistance();
    this.dist = Math.min(this.dist, far);
    const t = Math.max(0, Math.min(1, (far - this.dist) / Math.max(1, far - GAME.planet)));
    const lim = t * (GAME.planet / 2 + 2);
    this.pan.clampScalar(-lim, lim);
    this.camera.position.set(this.pan.x, this.pan.y, this.dist);
    this.camera.lookAt(this.pan.x, this.pan.y, 0);
    this.shadowDirty = true;
  }

  rotateBy(dx, dy) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(dy, dx, 0, 'XYZ'));
    this.rot.premultiply(q).normalize();
    this.planet.quaternion.copy(this.rot);
    this.shadowDirty = true;
  }
  rollBy(a) {
    this.rot.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a)).normalize();
    this.planet.quaternion.copy(this.rot);
    this.shadowDirty = true;
  }
  zoomBy(f) {
    this.planet.updateMatrixWorld();
    const near = this.nearDistance(), far = this.fitDistance();
    this.dist = THREE.MathUtils.clamp((this.dist || far) / f, Math.min(near, far), far);
    this._placeCamera();
  }
  panBy(dx, dy) {
    const k = this.dist / this.vh * 0.9;
    this.pan.x -= dx * k; this.pan.y += dy * k;
    this._placeCamera();
  }
  resetView() { this.dist = this.fitDistance(); this.pan.set(0, 0); this._placeCamera(); }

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

  setQuality(q) { if (q !== this.quality) { this.quality = q; this.shadowDirty = true; } }
  // Weather on every face at once (rare events). 'restore' gives each face its own weather again.
  setWeather(kind) {
    if (!this.ambient) return;
    if (kind === 'restore') for (let f = 0; f < 6; f++) this.ambient.rollFace(f);
    else this.ambient.setFaceWeatherAll(kind);
    this.weather = kind;
  }

  frame(dt) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    this.rebuild(this.quality === 'low' ? 2 : 6);
    if (this.ambient) this.ambient.update(dt, this.night);
    this._stepSkyExtras(dt);
    this.stars.rotation.y += dt * 0.004;
    this.planet.updateMatrixWorld();
    if (this.dist && this.w && this.dist < this.fitDistance() * 0.6 && (this._nearT = (this._nearT || 0) + dt) > 0.1) {
      this._nearT = 0;
      const near = this.nearDistance();
      if (this.dist < near) { this.dist += (near - this.dist) * 0.5; this._placeCamera(); }
    }
    // Shadows only when something changed, and at most 20 times a second when idle.
    const now = this.time;
    if (this.shadowDirty || now - this.lastShadow > (this.quality === 'high' ? 0.05 : 0.25)) {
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
const _tmpV = new THREE.Vector3();
