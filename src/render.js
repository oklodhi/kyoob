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
import { MATERIALS, MAT_COLORS, MAT_GLOW, SKIES, CLOUD_TINTS } from './data.js';
import { GAME } from './content.js';
import { isDiggable } from './world.js';

const CHUNK = 8;
export const CEIL_H = GAME.margin + 3; // above the highest terrain: clouds, weather and flyers stay under it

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
    this.zoom = 1;          // 1 = fit planet to screen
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
    this._setupClouds();
    this._setupWeather();
    this._setupPost();
  }

  // ---------- setup ----------
  _setupLights() {
    this.hemi = new THREE.HemisphereLight(0xdfe8ff, 0x8a7aa8, 1.0);
    this.scene.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xfff0dc, 2.4);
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
      uniforms: { top: { value: new THREE.Color() }, bottom: { value: new THREE.Color() }, uRes: { value: new THREE.Vector2(1, 1) } },
      vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform vec2 uRes;
        void main(){ vec2 q = gl_FragCoord.xy / uRes; float h = q.y; vec3 c = mix(bottom, top, smoothstep(0.0, 1.0, h));
        float g = exp(-6.0 * distance(q, vec2(0.18, 0.92))); c += vec3(1.0, 0.92, 0.85) * g * 0.35;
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
            ${liquid ? 'diffuseColor.rgb *= 0.92 + 0.08 * sin(uTime*1.7 + (vEdge.x+vEdge.y)*9.0 + vSeed*6.0);' : ''}
            float e = min(min(vEdge.x, 1.0 - vEdge.x), min(vEdge.y, 1.0 - vEdge.y));
            float bevel = smoothstep(0.0, 0.07, e);                                   // rounded edge look
            diffuseColor.rgb *= mix(0.8, 1.0, bevel);
            diffuseColor.rgb += (1.0 - smoothstep(0.02, 0.06, e)) * 0.035;            // soft highlight on the rim
            diffuseColor.rgb *= vAO;
          }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * vGlow * uGlow;`);
    };
    this.solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 });
    this.solidMat.onBeforeCompile = (s) => patch(s, false);
    this.liquidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15, metalness: 0, transparent: true, opacity: 0.78, depthWrite: false });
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

  _setupClouds() {
    this.cloudGroup = new THREE.Group();
    this.planet.add(this.cloudGroup);
    this.cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.92, emissive: 0xffffff, emissiveIntensity: 0.18 });
    this.clouds = [];
    const puff = new RoundedBoxGeometry(1, 1, 1, 3, 0.45);
    for (let i = 0; i < 14; i++) {
      const g = new THREE.Group();
      const n = 3 + (i % 4);
      for (let k = 0; k < n; k++) {
        const m = new THREE.Mesh(puff, g.userData.mat || (g.userData.mat = this.cloudMat.clone()));
        const s = 1.4 + ((i * 7 + k * 3) % 5) * 0.35;
        m.scale.set(s * 1.5, s * 0.8, s);
        m.position.set((k - n / 2) * 1.3, ((k * 5) % 3) * 0.3, ((k * 3) % 4) * 0.5 - 0.7);
        g.add(m);
      }
      const dir = new THREE.Vector3().randomDirection();
      this.clouds.push({ g, dir, axis: new THREE.Vector3().randomDirection(), speed: 0.006 + Math.random() * 0.01, h: CEIL_H - 2.5 + Math.random() * 2 });
      this.cloudGroup.add(g);
    }
  }

  _setupWeather() {
    this.weatherN = 700;
    const pos = new Float32Array(this.weatherN * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.weatherMat = new THREE.PointsMaterial({ size: 0.18, transparent: true, opacity: 0.9, depthWrite: false, color: 0xffffff });
    this.weatherPts = new THREE.Points(geo, this.weatherMat);
    this.weatherPts.frustumCulled = false;
    this.planet.add(this.weatherPts);
    this.wDirs = Array.from({ length: this.weatherN }, () => new THREE.Vector3().randomDirection());
    this.wH = new Float32Array(this.weatherN).map(() => Math.random() * CEIL_H);
    this.weather = 'clear';
  }

  _setupPost() {
    this.composer = new EffectComposer(this.gl);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.55, 0.82);
    this.composer.addPass(this.bloom);
    // Tilt-shift: soft blur at the top and bottom gives a small diorama feel.
    this.tilt = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, res: { value: new THREE.Vector2(1, 1) }, amount: { value: 1.0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 res; uniform float amount; varying vec2 vUv;
        void main(){ float d = smoothstep(0.22, 0.55, abs(vUv.y - 0.5)) * amount; vec4 c = vec4(0.0); float tot = 0.0;
          for (int i=-3;i<=3;i++){ for (int j=-3;j<=3;j++){ vec2 o = vec2(float(i), float(j)) * d * 2.2 / res; float w = 1.0/(1.0+float(i*i+j*j)); c += texture2D(tDiffuse, vUv+o)*w; tot += w; } }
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
    this.hemi.intensity = n ? 0.95 : 1.0;
    this.hemi.color.set(n ? 0xa8b4ff : 0xdfe8ff);
    this.hemi.groundColor.set(n ? 0x5a4a8a : 0x9a88b8);
    this.key.color.set(n ? 0xc8d0ff : 0xfff0dc);
    this.key.intensity = n ? 1.5 : 2.4;
    this.rim.intensity = n ? 0.7 : 1.1;
    this.uniforms.uGlow.value = n ? 1.4 : 0.35;
    this.uniforms.uNight.value = n ? 1 : 0;
    const tint = CLOUD_TINTS[this.w ? this.w.family : 0][n ? 1 : 0];
    for (const c of this.clouds || []) { const m = c.g.userData.mat; m.color.set(tint); m.emissive.set(tint); m.emissiveIntensity = n ? 0.08 : 0.18; }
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
    this._placeCamera();
  }

  fitDistance() {
    const R = (GAME.planet / 2) * 1.8 + 2; // the planet with trees fits the narrow side
    const vf = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const hf = Math.atan(Math.tan(vf) * this.camera.aspect);
    return R / Math.sin(Math.min(vf, hf));
  }

  _placeCamera() {
    const d = this.fitDistance() / this.zoom;
    this.camera.position.set(this.pan.x, this.pan.y, d);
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
    this.zoom = THREE.MathUtils.clamp(this.zoom * f, 0.75, 2.4);
    const lim = 12 * (this.zoom - 0.75);
    this.pan.clampScalar(-lim, lim);
    this._placeCamera();
  }
  panBy(dx, dy) {
    const k = this.fitDistance() / this.zoom / this.vh * 0.8;
    this.pan.x -= dx * k; this.pan.y += dy * k;
    const lim = 12 * (this.zoom - 0.75);
    this.pan.clampScalar(-lim, lim);
    this._placeCamera();
  }
  resetView() { this.zoom = 1; this.pan.set(0, 0); this._placeCamera(); }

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

  setWeather(kind) {
    this.weather = kind;
    const look = {
      clear: [0xffffff, 0], rain: [0x9ad0ff, 0.16], snow: [0xffffff, 0.24], petals: [0xffb3d1, 0.22], fireflies: [0xfff27a, 0.16],
      dust: [0xe8d2a0, 0.14], bubbles: [0xcff4ff, 0.18], embers: [0xff8a3a, 0.16], ash: [0x9a9aa0, 0.18], motes: [0xd8b8ff, 0.16], starfall: [0xffffff, 0.2],
    }[kind] || [0xffffff, 0];
    this.weatherMat.color.set(look[0]);
    this.weatherMat.size = look[1];
    this.weatherPts.visible = kind !== 'clear';
  }

  _stepWeather(dt) {
    if (!this.weatherPts.visible) return;
    const arr = this.weatherPts.geometry.getAttribute('position').array;
    const half = GAME.planet / 2;
    const k = this.weather;
    const speed = { rain: 9, snow: 1.2, petals: 0.9, fireflies: 0, dust: 0.5, bubbles: -0.8, embers: -1.1, ash: 0.6, motes: 0, starfall: 14 }[k] ?? 1;
    for (let i = 0; i < this.weatherN; i++) {
      const d = this.wDirs[i];
      this.wH[i] -= speed * dt;
      if (speed === 0) d.applyAxisAngle(_axisY, dt * 0.05 * ((i % 3) - 1));
      // Everything stays between the ground and the cloud ceiling.
      if (this.wH[i] < 0.3) this.wH[i] = CEIL_H;
      if (this.wH[i] > CEIL_H) this.wH[i] = 0.4;
      const r = cubeDist(d, half) + this.wH[i] + (speed === 0 ? Math.sin(this.time * 1.3 + i) * 0.2 : 0);
      arr[i * 3] = d.x * r; arr[i * 3 + 1] = d.y * r; arr[i * 3 + 2] = d.z * r;
    }
    this.weatherPts.geometry.getAttribute('position').needsUpdate = true;
  }

  _stepClouds(dt) {
    const half = GAME.planet / 2;
    for (const c of this.clouds) {
      c.dir.applyAxisAngle(c.axis, c.speed * dt).normalize();
      const r = cubeDist(c.dir, half) + c.h;
      c.g.position.copy(c.dir).multiplyScalar(r);
      c.g.lookAt(0, 0, 0);
      // Fade clouds that come close to the camera, so a deep zoom never sits inside one.
      const wp = c.g.getWorldPosition(_tmpV);
      const d = wp.distanceTo(this.camera.position);
      const m = c.g.userData.mat;
      m.opacity = 0.92 * Math.min(1, Math.max(0, (d - 8) / 14));
      c.g.visible = m.opacity > 0.02;
    }
  }

  setQuality(q) { this.quality = q; this.shadowDirty = true; }

  frame(dt) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    this.rebuild(this.quality === 'low' ? 2 : 6);
    this._stepClouds(dt);
    this._stepWeather(dt);
    this.stars.rotation.y += dt * 0.004;
    this.planet.updateMatrixWorld();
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
