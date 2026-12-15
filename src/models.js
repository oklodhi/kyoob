// Kyoob: voxel models with rounded corners, drawn with instancing.
// One InstancedMesh per part per model kind, so 100+ figures cost few draw calls.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Part: [name, size [w,h,d], pos [x,y,z] (center), color slot or hex, anim, pivot [x,y,z]]
// Slots: p primary, s secondary, k dark (eyes), w white, t tool head, h handle.
// Model space: +y up, +z forward, feet at y = 0. One block = 1 unit.
const P = (name, size, pos, color, anim = null, pivot = null) => ({ name, size, pos, color, anim, pivot: pivot || pos });

const EYES = (y, z, gap = 0.07, s = 0.05) => [
  P('eyeL', [s, s * 1.4, 0.02], [-gap, y, z], 'k', 'head', [0, y - 0.1, 0]),
  P('eyeR', [s, s * 1.4, 0.02], [gap, y, z], 'k', 'head', [0, y - 0.1, 0]),
];

export const ARCHETYPES = {
  // Kuchu (m) and puchu (f) share a body. The puchu has a bow and a skirt.
  biped: { scale: 1.25, parts: [
    P('legL', [0.12, 0.2, 0.12], [-0.08, 0.1, 0], 's', 'legL', [-0.08, 0.2, 0]),
    P('legR', [0.12, 0.2, 0.12], [0.08, 0.1, 0], 's', 'legR', [0.08, 0.2, 0]),
    P('body', [0.32, 0.3, 0.2], [0, 0.35, 0], 'p', 'body'),
    P('armL', [0.1, 0.26, 0.1], [-0.22, 0.36, 0], 'p', 'armL', [-0.22, 0.48, 0]),
    P('armR', [0.1, 0.26, 0.1], [0.22, 0.36, 0], 'p', 'swing', [0.22, 0.48, 0]),
    P('handle', [0.05, 0.34, 0.05], [0.22, 0.3, 0.14], 'h', 'swing', [0.22, 0.48, 0]),
    P('toolHead', [0.24, 0.06, 0.06], [0.22, 0.46, 0.14], 't', 'swing', [0.22, 0.48, 0]),
    P('head', [0.42, 0.38, 0.36], [0, 0.69, 0], '#ffd9b8', 'head', [0, 0.5, 0]),
    P('hair', [0.44, 0.14, 0.38], [0, 0.86, -0.01], 'hair', 'head', [0, 0.5, 0]),
    ...EYES(0.7, 0.185),
    P('cheekL', [0.06, 0.03, 0.02], [-0.13, 0.62, 0.185], '#ff9eae', 'head', [0, 0.5, 0]),
    P('cheekR', [0.06, 0.03, 0.02], [0.13, 0.62, 0.185], '#ff9eae', 'head', [0, 0.5, 0]),
    P('bow', [0.18, 0.08, 0.06], [0.12, 0.93, 0], 'bow', 'head', [0, 0.5, 0]),
  ] },
  goalem: { scale: 1.3, parts: [
    P('legL', [0.18, 0.26, 0.18], [-0.12, 0.13, 0], 'p', 'legL', [-0.12, 0.26, 0]),
    P('legR', [0.18, 0.26, 0.18], [0.12, 0.13, 0], 'p', 'legR', [0.12, 0.26, 0]),
    P('body', [0.5, 0.4, 0.3], [0, 0.46, 0], 'p', 'body'),
    P('vine', [0.52, 0.06, 0.32], [0, 0.52, 0], '#5cb85a', 'body'),
    P('armL', [0.14, 0.5, 0.14], [-0.33, 0.4, 0], 'p', 'armL', [-0.33, 0.62, 0]),
    P('armR', [0.14, 0.5, 0.14], [0.33, 0.4, 0], 'p', 'swing', [0.33, 0.62, 0]),
    P('head', [0.3, 0.28, 0.26], [0, 0.8, 0.02], 'p', 'head', [0, 0.66, 0]),
    P('nose', [0.06, 0.12, 0.06], [0, 0.76, 0.17], 's', 'head', [0, 0.66, 0]),
    ...EYES(0.84, 0.155, 0.08, 0.05),
  ] },
  cart: { scale: 1.25, parts: [
    P('wheelFL', [0.1, 0.16, 0.16], [-0.24, 0.08, 0.16], 'k', 'wheel'), P('wheelFR', [0.1, 0.16, 0.16], [0.24, 0.08, 0.16], 'k', 'wheel'),
    P('wheelBL', [0.1, 0.16, 0.16], [-0.24, 0.08, -0.16], 'k', 'wheel'), P('wheelBR', [0.1, 0.16, 0.16], [0.24, 0.08, -0.16], 'k', 'wheel'),
    P('body', [0.46, 0.26, 0.5], [0, 0.26, 0], 'p', 'body'),
    P('rim', [0.5, 0.06, 0.54], [0, 0.4, 0], 's', 'body'),
    P('drill', [0.18, 0.18, 0.3], [0, 0.26, 0.38], 't', 'drill', [0, 0.26, 0.3]),
    P('lamp', [0.1, 0.1, 0.06], [0, 0.46, 0.26], '#fff2a8', 'body'),
  ] },
  tnt: { scale: 1.2, parts: [
    P('legL', [0.1, 0.16, 0.1], [-0.1, 0.08, 0], 'k', 'legL', [-0.1, 0.16, 0]),
    P('legR', [0.1, 0.16, 0.1], [0.1, 0.08, 0], 'k', 'legR', [0.1, 0.16, 0]),
    P('body', [0.42, 0.42, 0.42], [0, 0.37, 0], 'p', 'bounce'),
    P('band', [0.44, 0.12, 0.44], [0, 0.37, 0], 'w', 'bounce'),
    P('fuse', [0.04, 0.12, 0.04], [0, 0.64, 0], '#ffcf5a', 'fuse'),
    ...EYES(0.44, 0.215, 0.08, 0.05),
  ] },
  beacon: { scale: 1.25, parts: [
    P('base', [0.5, 0.14, 0.5], [0, 0.07, 0], 's', 'body'),
    P('pillar', [0.22, 0.4, 0.22], [0, 0.34, 0], 'p', 'body'),
    P('cap', [0.34, 0.1, 0.34], [0, 0.58, 0], 's', 'body'),
    P('beam', [0.06, 0.06, 0.6], [0, 0.34, 0.4], 'glow', 'beam', [0, 0.34, 0.1]),
  ] },
  sculk: { scale: 1.25, parts: [
    P('body', [0.5, 0.34, 0.46], [0, 0.17, 0], 'p', 'pulse'),
    P('top', [0.32, 0.16, 0.3], [0, 0.4, 0], 'p', 'pulse'),
    P('spot1', [0.08, 0.08, 0.02], [-0.12, 0.24, 0.235], 'glow', 'pulse'),
    P('spot2', [0.06, 0.06, 0.02], [0.1, 0.16, 0.235], 'glow', 'pulse'),
    P('horn', [0.06, 0.18, 0.06], [0, 0.56, 0], 'glow', 'pulse'),
  ] },
  bore: { scale: 1.3, parts: [
    P('treadL', [0.12, 0.14, 0.56], [-0.22, 0.07, 0], 'k', 'body'), P('treadR', [0.12, 0.14, 0.56], [0.22, 0.07, 0], 'k', 'body'),
    P('body', [0.38, 0.3, 0.46], [0, 0.29, -0.02], 'p', 'body'),
    P('vent', [0.2, 0.06, 0.2], [0, 0.47, -0.08], 'glow', 'body'),
    P('drill', [0.22, 0.22, 0.34], [0, 0.29, 0.38], 't', 'drill', [0, 0.29, 0.26]),
  ] },
  voidEngine: { scale: 1.25, parts: [
    P('core', [0.36, 0.36, 0.36], [0, 0.5, 0], 'p', 'spin', [0, 0.5, 0]),
    P('ringA', [0.7, 0.05, 0.05], [0, 0.5, 0], 'glow', 'orbit', [0, 0.5, 0]),
    P('ringB', [0.05, 0.05, 0.7], [0, 0.5, 0], 'glow', 'orbit', [0, 0.5, 0]),
    P('eye', [0.12, 0.12, 0.02], [0, 0.5, 0.19], 'w', 'spin', [0, 0.5, 0]),
  ] },
  quad: { scale: 1.1, parts: [
    P('legFL', [0.1, 0.18, 0.1], [-0.12, 0.09, 0.16], 'p', 'legL', [-0.12, 0.18, 0.16]),
    P('legFR', [0.1, 0.18, 0.1], [0.12, 0.09, 0.16], 'p', 'legR', [0.12, 0.18, 0.16]),
    P('legBL', [0.1, 0.18, 0.1], [-0.12, 0.09, -0.16], 'p', 'legR', [-0.12, 0.18, -0.16]),
    P('legBR', [0.1, 0.18, 0.1], [0.12, 0.09, -0.16], 'p', 'legL', [0.12, 0.18, -0.16]),
    P('body', [0.36, 0.26, 0.5], [0, 0.3, 0], 'p', 'body'),
    P('patch', [0.37, 0.12, 0.2], [0, 0.36, -0.06], 's', 'body'),
    P('head', [0.3, 0.28, 0.26], [0, 0.48, 0.3], 'p', 'head', [0, 0.4, 0.2]),
    P('snout', [0.16, 0.1, 0.06], [0, 0.42, 0.45], 's', 'head', [0, 0.4, 0.2]),
    P('earL', [0.06, 0.08, 0.04], [-0.1, 0.64, 0.28], 's', 'head', [0, 0.4, 0.2]),
    P('earR', [0.06, 0.08, 0.04], [0.1, 0.64, 0.28], 's', 'head', [0, 0.4, 0.2]),
    P('tail', [0.06, 0.06, 0.16], [0, 0.36, -0.3], 's', 'tail', [0, 0.36, -0.24]),
    ...EYES(0.52, 0.435, 0.08, 0.045),
  ] },
  hopper: { scale: 1.0, parts: [
    P('footL', [0.1, 0.06, 0.18], [-0.1, 0.03, 0.04], 's', 'body'), P('footR', [0.1, 0.06, 0.18], [0.1, 0.03, 0.04], 's', 'body'),
    P('body', [0.34, 0.3, 0.34], [0, 0.2, 0], 'p', 'body'),
    P('belly', [0.22, 0.2, 0.02], [0, 0.18, 0.17], 's', 'body'),
    P('head', [0.28, 0.24, 0.26], [0, 0.45, 0.06], 'p', 'head', [0, 0.35, 0]),
    P('earL', [0.06, 0.2, 0.04], [-0.07, 0.65, 0.02], 'p', 'head', [0, 0.35, 0]),
    P('earR', [0.06, 0.2, 0.04], [0.07, 0.65, 0.02], 'p', 'head', [0, 0.35, 0]),
    ...EYES(0.48, 0.195, 0.07, 0.045),
  ] },
  flyer: { scale: 0.9, parts: [
    P('body', [0.24, 0.24, 0.34], [0, 0.3, 0], 'p', 'body'),
    P('head', [0.22, 0.22, 0.2], [0, 0.44, 0.18], 'p', 'head', [0, 0.36, 0.1]),
    P('beak', [0.08, 0.06, 0.08], [0, 0.42, 0.32], '#ffb02a', 'head', [0, 0.36, 0.1]),
    P('wingL', [0.28, 0.04, 0.2], [-0.24, 0.34, 0], 's', 'wingL', [-0.12, 0.34, 0]),
    P('wingR', [0.28, 0.04, 0.2], [0.24, 0.34, 0], 's', 'wingR', [0.12, 0.34, 0]),
    P('tail', [0.14, 0.04, 0.14], [0, 0.3, -0.22], 's', 'tail', [0, 0.3, -0.16]),
    ...EYES(0.47, 0.285, 0.06, 0.04),
  ] },
  swimmer: { scale: 1.0, parts: [
    P('body', [0.2, 0.26, 0.46], [0, 0.3, 0], 'p', 'swim'),
    P('belly', [0.21, 0.08, 0.36], [0, 0.2, 0.02], 's', 'swim'),
    P('fin', [0.04, 0.14, 0.14], [0, 0.48, -0.02], 's', 'swim'),
    P('tail', [0.04, 0.24, 0.14], [0, 0.3, -0.3], 's', 'tail', [0, 0.3, -0.23]),
    ...EYES(0.34, 0.231, 0.07, 0.04),
  ] },
  floater: { scale: 1.1, parts: [
    P('body', [0.46, 0.42, 0.42], [0, 0.6, 0], 'p', 'float'),
    P('t1', [0.06, 0.26, 0.06], [-0.14, 0.27, 0], 's', 'tentacle', [-0.14, 0.39, 0]),
    P('t2', [0.06, 0.26, 0.06], [0, 0.25, 0.1], 's', 'tentacle', [0, 0.39, 0.1]),
    P('t3', [0.06, 0.26, 0.06], [0.14, 0.27, 0], 's', 'tentacle', [0.14, 0.39, 0]),
    ...EYES(0.64, 0.215, 0.1, 0.06),
  ] },
  dragon: { scale: 2.2, parts: [
    P('body', [0.34, 0.3, 0.8], [0, 0.4, 0], 'p', 'body'),
    P('neck', [0.18, 0.18, 0.3], [0, 0.52, 0.5], 'p', 'head', [0, 0.45, 0.4]),
    P('head', [0.28, 0.24, 0.34], [0, 0.6, 0.76], 'p', 'head', [0, 0.45, 0.4]),
    P('horn', [0.04, 0.14, 0.04], [0, 0.78, 0.7], 's', 'head', [0, 0.45, 0.4]),
    P('wingL', [0.7, 0.04, 0.44], [-0.5, 0.52, 0], 's', 'wingL', [-0.16, 0.52, 0]),
    P('wingR', [0.7, 0.04, 0.44], [0.5, 0.52, 0], 's', 'wingR', [0.16, 0.52, 0]),
    P('tail', [0.12, 0.12, 0.6], [0, 0.38, -0.66], 'p', 'tail', [0, 0.38, -0.38]),
    ...EYES(0.66, 0.935, 0.07, 0.05),
  ] },
  heart: { scale: 0.5, parts: [
    P('a', [0.22, 0.22, 0.1], [-0.08, 0.3, 0], '#ff5a8a', 'float'), P('b', [0.22, 0.22, 0.1], [0.08, 0.3, 0], '#ff5a8a', 'float'),
    P('c', [0.2, 0.2, 0.1], [0, 0.16, 0], '#ff5a8a', 'float'),
  ] },
  // A small square golden halo over a companion that the player brought to the planet.
  halo: { scale: 0.5, parts: [
    P('n', [0.5, 0.06, 0.08], [0, 0, 0.21], '#ffd45a', 'spin', [0, 0, 0]), P('s', [0.5, 0.06, 0.08], [0, 0, -0.21], '#ffd45a', 'spin', [0, 0, 0]),
    P('e', [0.08, 0.06, 0.5], [0.21, 0, 0], '#ffd45a', 'spin', [0, 0, 0]), P('w', [0.08, 0.06, 0.5], [-0.21, 0, 0], '#ffd45a', 'spin', [0, 0, 0]),
  ] },
  lantern: { scale: 0.4, parts: [P('box', [0.3, 0.36, 0.3], [0, 0.3, 0], '#ffcf6a', 'float'), P('cap', [0.34, 0.06, 0.34], [0, 0.5, 0], '#8a5a2a', 'float')] },
};

// Each figure kind maps to an archetype plus a palette.
export const CREW_LOOKS = [
  { arch: 'biped', p: '#4a8ef0', s: '#3a4a6a', t: '#c9ced6', h: '#8a6440', hair: '#6a4028', bow: '#4a8ef0' },   // kuchu (blue)
  { arch: 'goalem', p: '#d8d4cc', s: '#b06a4a' },
  { arch: 'cart', p: '#8a6440', s: '#5a5a63', t: '#c9ced6', k: '#2a2a2e' },
  { arch: 'tnt', p: '#e84a3c', w: '#f4f0e8', k: '#2a2a2e' },
  { arch: 'beacon', p: '#6ff0e6', s: '#3a3f4a', glow: '#bffcff' },
  { arch: 'sculk', p: '#1f4a56', glow: '#4af0ff' },
  { arch: 'bore', p: '#3a2e36', t: '#a8a2ff', glow: '#ff8a3a', k: '#1a1a1e' },
  { arch: 'voidEngine', p: '#3b2a6a', glow: '#c8a8ff', w: '#ffffff' },
];
export const PUCHU_LOOK = { arch: 'biped', p: '#ff8fb8', s: '#c85a8a', t: '#c9ced6', h: '#8a6440', hair: '#3a2418', bow: '#ff4a8a' };

const tmpM = new THREE.Matrix4(), tmpA = new THREE.Matrix4(), tmpB = new THREE.Matrix4(), tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3(), tmpE = new THREE.Euler();
const geoCache = new Map();
function partGeo(size) {
  const key = size.join(',');
  if (!geoCache.has(key)) {
    const r = Math.min(...size) * 0.28;
    geoCache.set(key, new RoundedBoxGeometry(size[0], size[1], size[2], 2, r));
  }
  return geoCache.get(key);
}

// Joint angles for one part. pose: { t, walk (0..1), swing (0..1 phase), seed }
function animAngle(anim, pose) {
  const t = pose.t + pose.seed * 7.3;
  const w = pose.walk || 0;
  switch (anim) {
    case 'legL': return [Math.sin(t * 9) * 0.6 * w, 0, 0];
    case 'legR': return [-Math.sin(t * 9) * 0.6 * w, 0, 0];
    case 'armL': return [-Math.sin(t * 9) * 0.5 * w, 0, 0];
    case 'swing': return pose.swing >= 0 ? [-2.2 + Math.abs(Math.sin(pose.swing * Math.PI)) * 2.0, 0, 0] : [Math.sin(t * 9) * 0.5 * w, 0, 0];
    case 'head': return [Math.sin(t * 0.9) * 0.08, Math.sin(t * 0.6) * 0.25, 0];
    case 'tail': return [0, Math.sin(t * 5) * 0.5, 0];
    case 'wingL': return [0, 0, Math.sin(t * 8) * 0.7];
    case 'wingR': return [0, 0, -Math.sin(t * 8) * 0.7];
    case 'drill': return [0, 0, t * 18];
    case 'wheel': return [t * 4 * w, 0, 0];
    case 'spin': return [0, t * 0.8, 0];
    case 'orbit': return [t * 1.5, t * 1.1, 0];
    case 'tentacle': return [Math.sin(t * 3) * 0.3, 0, Math.cos(t * 2.5) * 0.2];
    case 'swim': return [0, Math.sin(t * 4) * 0.12, 0];
    case 'beam': return [0, 0, t * 3];
    case 'fuse': return [0, 0, Math.sin(t * 20) * 0.2];
    default: return null;
  }
}
function animOffset(anim, pose) {
  const t = pose.t + pose.seed * 7.3;
  if (anim === 'bounce' || anim === 'body') return pose.walk ? Math.abs(Math.sin(t * 9)) * 0.04 : 0;
  if (anim === 'float') return Math.sin(t * 1.6) * 0.05;
  if (anim === 'pulse') return Math.sin(t * 3) * 0.01;
  return 0;
}

// A bank draws many figures of one archetype. Colors are per instance, so one
// bank serves every palette (all companions share the quad bank, for example).
export class ModelBank {
  constructor(scene, archName, capacity = 64) {
    this.arch = ARCHETYPES[archName];
    this.capacity = capacity;
    this.count = 0;
    this.meshes = this.arch.parts.map((part) => {
      const glow = part.color === 'glow';
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.0, emissive: glow ? 0xffffff : 0x000000, emissiveIntensity: glow ? 0.9 : 0 });
      const mesh = new THREE.InstancedMesh(partGeo(part.size), mat, capacity);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
      return mesh;
    });
    this.color = new THREE.Color();
  }
  begin() { this.count = 0; }
  // base: Matrix4 (position, orientation). palette: slot -> hex. pose: animation state.
  push(base, palette, pose, scale = 1, tint = null) {
    if (this.count >= this.capacity) return;
    const k = this.count++;
    const s = this.arch.scale * scale;
    this.arch.parts.forEach((part, i) => {
      const mesh = this.meshes[i];
      const ang = part.anim ? animAngle(part.anim, pose) : null;
      const off = part.anim ? animOffset(part.anim, pose) : 0;
      tmpM.makeTranslation(part.pos[0], part.pos[1] + off, part.pos[2]);
      if (ang) {
        tmpQ.setFromEuler(tmpE.set(ang[0], ang[1], ang[2]));
        const [px, py, pz] = part.pivot;
        tmpA.makeTranslation(px, py + off, pz).multiply(tmpB.makeRotationFromQuaternion(tmpQ)).multiply(tmpB.makeTranslation(-px, -py - off, -pz));
        tmpM.premultiply(tmpA);
      }
      tmpM.premultiply(tmpA.makeScale(s, s, s)).premultiply(base);
      mesh.setMatrixAt(k, tmpM);
      let hex = part.color.startsWith('#') ? part.color : (palette[part.color] || palette.p || '#ffffff');
      if (part.name === 'bow' && !palette.showBow) hex = palette.hair || hex;
      this.color.set(hex);
      if (tint && part.color !== 'k') this.color.lerp(tmpColor.set(tint), 0.45);
      mesh.setColorAt(k, this.color);
    });
  }
  end() {
    for (const m of this.meshes) {
      m.count = this.count;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
  setVisible(v) { for (const m of this.meshes) m.visible = v; }
}
const tmpColor = new THREE.Color();

// Build a base matrix: position p, up vector u, forward f (any; made orthogonal to u).
export function baseMatrix(out, p, u, f) {
  const up = tmpV.copy(u).normalize();
  const fw = tmpS.copy(f).addScaledVector(up, -f.dot(up));
  if (fw.lengthSq() < 1e-6) fw.set(up.y, up.z, up.x).addScaledVector(up, -0.0);
  fw.normalize();
  const rt = new THREE.Vector3().crossVectors(up, fw);
  out.makeBasis(rt, up, fw);
  out.setPosition(p);
  return out;
}
