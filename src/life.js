// Kyoob: the living layer. Crew, companions, guards, birds, rare events.
// Reads sim state. Changes sim state only through sim actions (discover).
import * as THREE from 'three';
import { ModelPool, CREW_LOOKS, PUCHU_LOOK, guardLook, speciesModel, speciesPalette, baseMatrix, resolveModel } from './models.js';
import { cubeDist, CEIL_H, WORK_MAX } from './render.js';
import { GLOW_N } from './ambient.js';
import { CREW, RARITY, VARIANTS, VARIANT_WEIGHTS, GAME, BUFFS } from './content.js';
import { COMPANIONS, COMPANION_COLORS, VARIANT_TINTS, FAMILIES, MATERIALS } from './data.js';
import { isDiggable, NEIGHBORS6 } from './world.js';
import * as S from './sim.js';
import { DRAGON_LOW, DRAGON_SCALE, dragonFloor, floorAt } from './flight.js';

// Each species has its own model (models.js speciesModel); its move type only picks the motion.
const DRAGON_COLORS = [['#5cb85a', '#f5d23a'], ['#3a8a4a', '#c8a07a'], ['#e8a03a', '#ff5a3a'], ['#e8f4ff', '#8ac8ff'], ['#3a8ac8', '#bff4ff'],
  ['#c83a2a', '#ffb02a'], ['#3a3a42', '#ff7a2a'], ['#6a3a9a', '#e8c8ff'], ['#1a1430', '#b48cff']];

const V = () => new THREE.Vector3();
// Smallest tap target on screen, in CSS pixels, per kind (the phone needs at least 28 px).
const DRAGON_TURN = 0.35; // a visiting dragon's turn rate around the planet, radians a second
const LANTERN_GROUP_R = 5; // lanterns that start this close (blocks) are watched as one group
const RARE_MIN_S = 45; // every rare scene shows at least this long (design-r7 item 14)
// X2 (design-r7 item 14). Lantern Night: one lantern rises from each crew unit (LANTERN_MAX at
// most; a few from the ground with no crew), the first to the last within LANTERN_SPREAD s, rising
// LANTERN_RISE blocks a second to the cloud line, each with a soft glow point (ambient glow slots).
// The sky warms while it lasts. Reduce motion: they all hang still LANTERN_STILL_H blocks up.
// Star Shower: STAR_STREAKS shooting stars (render.js meteor); the star falls for STAR_FALL s and
// lands at STAR_LAND s, a glowing block (lantern + halo parts and a glow point) that stays until
// tapped (sim level.star: it pays once). Reduce motion: no streaks, the star just appears.
// Both: pooled parts and points only (no new draw call), skipped off screen, no allocation a frame.
const LANTERN_MAX = 30, LANTERN_SPREAD = 10, LANTERN_RISE = 0.45, LANTERN_STILL_H = 3.5, LANTERN_SCALE = 3.6;
const STAR_STREAKS = 12, STAR_LAND = 4, STAR_FALL = 1.5;
const LANTERN_GLOW = new THREE.Color('#ffb347').multiplyScalar(1.4), STAR_GLOW = new THREE.Color('#fff2b0').multiplyScalar(1.6);
// X3 (design-r7 item 14). Dragon Visit: the dragon circles the planet on a great circle, coming
// down from DRAGON_HIGH to DRAGON_LOW blocks over the core in DRAGON_DESCEND s (and climbing back
// at the end); its shadow (render.js uShadow, one uniform) is a soft dark blob straight under it,
// darker and smaller the lower it flies; low, it slows to DRAGON_SLOW so Watch can come closer.
// It never flies lower than the blocks under its path allow (flight.js dragonFloor, sampled once
// when it comes: the sim only removes blocks, so the floor stays safe).
// Reduce motion: it hovers still, low, wings still.
// The Wanderer: a campfire beside the wanderer (lantern parts and a glow point) lights the blocks
// around it (render.js uWarm); in "Snacks for companions" a snack lies before each llama and a
// heart floats over it. Kuchu Puchu: COUPLE_HEARTS hearts burst from the home's roof and its
// windows glow pink (glow points) for the scene. Reduce motion: no flicker, hearts hang still.
// All: pooled parts and glow points (no new draw call), skipped off screen, no allocation a frame.
const DRAGON_HIGH = CEIL_H - 1.5, DRAGON_DESCEND = 8, SHADOW_DARK = 0.7;
const DRAGON_SLOW = 0.12; // its turn rate (rad/s) once low (DRAGON_TURN high up)
const FIRE_R = 4.5, COUPLE_HEARTS = 10, HEART_RISE = 3.2, HEART_LOOP = 3;
const SNACKS = ['#e8453c', '#ff9a2a', '#8ad04a'];
const FIRE_GLOW = new THREE.Color('#ff8a2a').multiplyScalar(1.5), WINDOW_GLOW = new THREE.Color('#ff7ac0').multiplyScalar(1.5);
const DRAGON_PALS = DRAGON_COLORS.map(([p, s]) => ({ p, s, k: '#111' })), NO_PAL = {};
const WANDERER_PAL = { p: '#5a3a8a', s: '#3a2a5a', t: '#8a6440', h: '#8a6440', hair: '#e8e8e8', k: '#1e1a22' }, LAMA_PAL = { p: '#e9dcc2', s: '#5a3a8a', k: '#1e1a22' };
const _shadow = new THREE.Vector4(), _warm = new THREE.Vector4(), _xa = new THREE.Vector3(), _xb = new THREE.Vector3();
const _fxPose = { t: 0, walk: 0, swing: -1, seed: 0 }, _drawPose = { t: 0, walk: 1, swing: -1, seed: 0.3 }, _gp = new THREE.Vector3(), _sp = new THREE.Vector3(), _su = new THREE.Vector3(), _sf = new THREE.Vector3();
const MIN_TAP_PX = { chest: 36, guard: 32, wild: 28, door: 28, dragon: 28, bird: 24, star: 36 };
const TAP_PRIORITY = { chest: 0, guard: 0, star: 0, door: 1, wild: 1, dragon: 1, lantern: 1, bird: 2, cloud: 3 };
const CHEST_SCALE = 2.0; // the chest model is half a block: drawn one block big
const tmpM = new THREE.Matrix4();
const MARK_S = 30, MARK_NEAR = 3, MARK_PX = 60; // place marker: seconds, tap radius in blocks, height on screen
// Chest badge (C2): a gold chest icon in a white round badge over every found chest. Fixed size on
// screen (BADGE_PX CSS px at any zoom), lifted BADGE_LIFT px above the chest in screen space, so its
// tail always points down at it. All badges are one Points draw call. Nothing else uses this icon.
const BADGE_PX = 44, BADGE_LIFT = 28, BADGE_MAX = 32;
// Buff rings (B2): a thin ring on the face plane around each buff source (deployed companions
// and the pair) at its buff radius, in its buff type's color. All rings are one mesh (1 draw
// call), rebuilt only when the sources change (checked every RING_CHECK s) or the world changes.
const RING_SEG = 72, RING_W = 0.22, RING_LIFT = 0.06, RING_CHECK = 0.25;
const RING_ALPHA = 0.42, RING_AMBIENT = 0.35; // base alpha; ambient mode keeps it very faint (x0.35)
// Landing ring (P1): a flat glowing square ring, 1.5 blocks wide, at the cell where a crew unit or
// companion lands (gold) or where a placement failed (red). One pooled mesh (1 draw call), alive
// LAND_DUR s: grows and fades; with reduce motion it stays still at full size, then goes.
const SPLASH_DUR = 0.7;
const LAND_DUR = 0.6, LAND_HALF = 0.75, LAND_W = 0.16, LAND_LIFT = 0.07, CREW_DROP = 3, CREW_DROP_T = 0.3;
// Crew work look (A1, design-r7 item 2). pose.work eases to 1 while a unit hits (WORK_EASE per s);
// pose.spin turns at SPIN_IDLE..SPIN_WORK rad/s with it (Minecrate drill). A model whose arms swing
// in turn (models.js hands > 1, the Goalem) lands one fist per sim hit, left and right in turn, at
// the unit's real sim hit rate (crew type × potions × companion buffs, read every RATE_EVERY s),
// capped at SWING_MAX landings a second like every swing; each landing makes a dust puff. A model
// with a workAt point (the drill) sprays sparks there every SPARK_EVERY s while it works. Effects go
// to the ambient fx ring (capped there; none with reduce motion). FIST_SIDE: fist offset from center.
const WORK_EASE = 6, SPIN_IDLE = 1.5, SPIN_WORK = 26, SPARK_EVERY = 0.25, FIST_SIDE = 0.2, TAU = Math.PI * 2;
const SWING_MAX = 3, RATE_EVERY = 1;
const _wp = new THREE.Vector3(), _wd = new THREE.Vector3();
// TNTeam (A2, design-r7 item 2): no swing. CHARGE_AT s after its last blast (sim u.blastT goes back
// to 0) it drops a lit TNT (models.js tntCharge) on its target, falling CHARGE_DROP blocks in
// CHARGE_FALL s, then steps back BACK_DIST blocks; the sim's blast event blows it up (main.js FX).
// Reduce motion: the charge just appears, the unit stays put. Pooled instances only; no allocation.
const CHARGE_AT = 0.25, CHARGE_FALL = 0.18, CHARGE_DROP = 0.45, CHARGE_SIDE = 0.42, BACK_DIST = 0.35, BACK_EASE = 9;
const CHARGE_LOOK = { p: '#e84a3c', w: '#f4f0e8', k: '#2a2a2e', glow: '#ffd23a' };
const _chargePose = { t: 0, walk: 0, swing: -1, seed: 0 };
const _tf = new THREE.Vector3(), _tp = new THREE.Vector3(), _tM = new THREE.Matrix4();
// Beeken beam and Sculk rings (A3, design-r7 item 2). A model with aimed parts (models.js m.aim)
// points them at its target while it works: aim = where the line from the aim pivot enters the
// target block. Beeken: a beam (models.js 'beamLen', stretched per instance) and the hit face glows
// (work cell 'glow'). Sculk: 2 rings travel to the block (RING_HZ cycles a second) and the block
// darkens toward teal as it is drained (work cell 'drain', k from the block's hp). Only visible work
// counts (on screen, on a face toward the camera). The crew loop gathers the visible candidates;
// after it, the AIM_MAX nearest to the camera per model get their aimed parts (pool.push aimedOnly)
// and the render.js WORK_MAX nearest get a work cell, chosen from this frame's distances (NearestN).
// Reduce motion: a still beam, no rings; the tint stays. All in the one model pool. Candidate slots
// grow with the crew and are reused: nothing allocated per frame once the crew stands.
const AIM_MAX = 40, RING_HZ = 1.4;
const WORK_MARK = { beacon: 'glow', sculk: 'drain', voidEngine: 'swallow' };
// Netheright Bore and Void Engine (A4, design-r7 item 2). Bore: its drill spins with work (pose.spin,
// as the Minecrate) and throws ember sparks (WORK_SPARK); on each break of the block it works on, it
// lunges LUNGE_DIST blocks toward the hole and comes back, LUNGE_DUR s in all (LUNGE_OUT of it going
// in, with an overshoot). Void: its block shrinks and swirls (work cell 'swallow', k = the share of
// the block's hp spent); when it breaks, the pieces are pulled into the Void core
// (ambient.js voidFx: inward chips). The sim's break event has no unit: the view finds the breaker
// as the unit whose sim target was that cell last frame (vis.tgt; also during a habit, which pauses
// only the pose while the sim digs on). The swallow mark also keys off the sim target. Reduce motion: the lunge goes in without
// overshoot, the swallow does not turn, no chips. A lunge or chips start only for a unit on screen,
// on a face toward the camera.
const WORK_SPARK = { bore: 'ember' };
const LUNGE_DIST = 0.42, LUNGE_DUR = 0.45, LUNGE_OUT = 0.35, BACK_C = 1.70158;
const BORE_TYPE = CREW.types.findIndex((t) => t.id === 'bore'), VOID_TYPE = CREW.types.findIndex((t) => t.id === 'void');
// Lunge offset (share of LUNGE_DIST) at t s after the break: out (eased; back-eased past 1 unless
// still), then home by LUNGE_DUR. 0 outside the lunge.
export function lungeAt(t, still) {
  const x = t / LUNGE_DUR;
  if (x <= 0 || x >= 1) return 0;
  if (x < LUNGE_OUT) {
    const a = x / LUNGE_OUT - 1;
    return still ? 1 - a * a : 1 + (BACK_C + 1) * a * a * a + BACK_C * a * a;
  }
  const b = (x - LUNGE_OUT) / (1 - LUNGE_OUT);
  return 1 - b * b * (3 - 2 * b);
}
let voidCore = null; // the Void core's center (model units): read once from the voidEngine model
const _vp = new THREE.Vector3();
const _ao = new THREE.Vector3(), _ah = new THREE.Vector3(), _camL = new THREE.Vector3(), _camU = new THREE.Vector3(0, 1, 0), _camQ = new THREE.Quaternion();
const _aimPose = { t: 0, walk: 0, swing: -1, seed: 0, aim: null, ringT: -1, still: false };
// Ray from o toward the cube center c (one axis): the fraction of the way where it enters the slab.
const enterT = (o, c) => (Math.abs(c - o) > 1e-6 ? (c - Math.sign(c - o) * 0.5 - o) / (c - o) : 0);
// The n nearest of this frame: a fixed n-slot array kept sorted by insertion (idx: candidate slot).
class NearestN {
  constructor(n) { this.n = n; this.d = new Float64Array(n); this.idx = new Int32Array(n); this.c = 0; }
  reset() { this.c = 0; }
  offer(i, x) {
    const d = this.d, idx = this.idx;
    if (this.c === this.n && x >= d[this.n - 1]) return;
    let j = this.c < this.n ? this.c++ : this.n - 1;
    while (j > 0 && d[j - 1] > x) { d[j] = d[j - 1]; idx[j] = idx[j - 1]; j--; }
    d[j] = x; idx[j] = i;
  }
}

const RING_VS = `
attribute vec3 aColor; attribute vec3 aUp; attribute float aEdge;
varying vec3 vColor; varying vec3 vLocal; varying vec3 vUp; varying float vEdge; varying float vFace;
void main() {
  vColor = aColor; vLocal = position; vUp = aUp; vEdge = aEdge;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * aUp);
  vFace = smoothstep(0.02, 0.25, dot(n, normalize(cameraPosition - wp.xyz)));
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const RING_FS = `
uniform float uAlpha; uniform float uHalf;
varying vec3 vColor; varying vec3 vLocal; varying vec3 vUp; varying float vEdge; varying float vFace;
void main() {
  vec3 a = abs(vLocal) * (1.0 - abs(vUp));            // stay on this face: no ring in the air past its edge
  if (max(a.x, max(a.y, a.z)) > uHalf) discard;
  float soft = 1.0 - vEdge * vEdge;
  gl_FragColor = vec4(vColor, uAlpha * soft * vFace);
}`;

// The badge picture (deep golds: the ACES output pass washes bright yellow out): white disc, gold rim, gold chest, a small tail at the bottom.
function chestBadgeTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  g.lineJoin = 'round';
  // tail
  g.fillStyle = '#ffffff'; g.strokeStyle = '#8a5a0a'; g.lineWidth = 6;
  g.beginPath(); g.moveTo(46, 100); g.lineTo(64, 126); g.lineTo(82, 100); g.closePath(); g.fill(); g.stroke();
  // disc
  g.beginPath(); g.arc(64, 58, 52, 0, Math.PI * 2); g.fillStyle = '#ffffff'; g.fill();
  g.lineWidth = 9; g.strokeStyle = '#c06a00'; g.stroke();
  g.beginPath(); g.arc(64, 58, 56, 0, Math.PI * 2); g.lineWidth = 3; g.strokeStyle = '#6a4208'; g.stroke();
  g.fillStyle = '#ffffff'; g.fillRect(50, 96, 28, 8); // join tail and disc
  // chest: body, lid (slightly open, gold light), band, lock
  g.strokeStyle = '#5a3606'; g.lineWidth = 5;
  g.fillStyle = '#e07c00'; g.fillRect(34, 56, 60, 34); g.strokeRect(34, 56, 60, 34);
  g.fillStyle = '#ffd000'; g.beginPath(); g.moveTo(36, 54); g.lineTo(92, 54); g.lineTo(88, 46); g.lineTo(40, 46); g.closePath(); g.fill();
  g.fillStyle = '#d06c00'; g.beginPath(); g.moveTo(32, 44); g.quadraticCurveTo(64, 14, 96, 44); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#a05a00'; g.fillRect(34, 64, 60, 6);
  g.fillStyle = '#5a3606'; g.fillRect(58, 62, 12, 14);
  g.fillStyle = '#ffe680'; g.fillRect(61, 66, 6, 6);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Life {
  constructor(renderer) {
    this.r = renderer;
    const g = renderer.planet;
    // Every figure on the planet is drawn by one pool: 2 draw calls (lit + glow parts).
    this.pool = new ModelPool(g, 4096);
    this.units = new Map();   // unit id -> visual state
    this.wild = [];           // wild companions on the planet
    this.birds = [];
    this.hearts = [];         // { pos, up, t }
    this.fx = [];             // rare event visuals: { kind, t, dur, ... }
    this.starPick = { kind: 'star', pos: V(), radius: 0.7 }; // X2: the star block's tap target (one, reused)
    this.skyTint = 0;         // X2: Lantern Night's sky warmth this frame (render.js uTint)
    this.pickables = [];
    this.chestVis = new Map();
    this.landings = [];       // P1: { pos, up, cell, crew } figures that just landed (main.js plays the cue)
    this.land = null;         // P1: the live landing ring { cell, ok, t, still }
    this.time = 0;
    this.spawnTimer = 3;
    this.aimCand = []; this.aimN = 0;     // A3: visible working units this frame (reused slots)
    this.aimSel = new Map();              // A3: model name -> NearestN(AIM_MAX): beams, rings
    this.aimSels = [];                    // the same selectors as a list (iterated without an iterator)
    this.markSel = new NearestN(WORK_MAX); // A3: work cells (render.js WORK_MAX)
  }

  setWorld(state) {
    this.state = state;
    this.w = state._w;
    this.units.clear();
    this.swallowed = -1;
    this.wild = [];
    this.hearts = [];
    this.fx = [];
    this.landings = []; this.land = null; if (this.landMesh) this.landMesh.visible = false;
    this.splashFx = null; if (this.splashMesh) this.splashMesh.visible = false;
    this.chestVis = new Map();
    this.birds = Array.from({ length: 7 }, (_, i) => ({
      dir: V().randomDirection(), axis: V().randomDirection(), speed: 0.12 + Math.random() * 0.1, h: CEIL_H - 3 - Math.random() * 2,
      scatter: 0, seed: i,
    }));
    this.fam = this.w.family;
    this._ringKey = null; this._ringT = 0;
    this.marker = null;
    if (this.markSprite) this.markSprite.visible = false;
  }

  // ---------- Place marker (presentation only) ----------
  // A tapped located notice marks its spot: a golden "dig here" arrow that bobs above the cell,
  // always the same size on screen. One sprite (1 draw call). Clears when someone digs at the
  // cave (or opens the chest), when the player taps near it, or after MARK_S seconds.
  mark(cell, opts = {}) {
    if (!this.w || cell < 0) return;
    if (!this.markSprite) {
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 96;
      const g = cv.getContext('2d');
      g.fillStyle = '#ffd23a'; g.strokeStyle = '#5a3a10'; g.lineWidth = 5; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(20, 6); g.lineTo(44, 6); g.lineTo(44, 50); g.lineTo(60, 50); g.lineTo(32, 88); g.lineTo(4, 50); g.lineTo(20, 50); g.closePath();
      g.stroke(); g.fill();
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      // depthTest off: the mouth can sit deep in a shaft or behind a ridge; the marker shows through.
      const m = new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthWrite: false, depthTest: false, transparent: true, toneMapped: false, fog: false });
      this.markSprite = new THREE.Sprite(m);
      this.markSprite.center.set(0.5, 0); // the arrow tip sits on the point
      this.markSprite.renderOrder = 10;
      this.markSprite.name = 'placeMarker';
      this.r.planet.add(this.markSprite);
    }
    this.marker = { cell, cave: opts.cave ?? -1, chest: opts.chest ?? -1, t: 0, up: this.upFor(cell), at: this.r.cellPos(cell) };
    this.markSprite.visible = true;
  }
  clearMark() { this.marker = null; if (this.markSprite) this.markSprite.visible = false; }
  // A tap on the planet within MARK_NEAR blocks of the marker: the player found it.
  tapNear(cell) {
    const m = this.marker;
    if (m && cell >= 0 && this.r.cellPos(cell).distanceTo(m.at) <= MARK_NEAR) this.clearMark();
  }
  _drawMark(dt) {
    const m = this.marker, sp = this.markSprite;
    if (!m || !sp) return;
    m.t += dt;
    const w = this.w;
    if (m.t > MARK_S || (m.chest >= 0 && (!w.chests[m.chest] || w.chests[m.chest].opened))) { this.clearMark(); return; }
    const still = typeof document !== 'undefined' && document.body.classList.contains('reduce-motion');
    const bob = still ? 0.3 : 0.3 + 0.35 * Math.abs(Math.sin(m.t * 3.2));
    sp.position.copy(m.at).addScaledVector(m.up, 0.5 + bob);
    // Constant size on screen: MARK_PX tall (sizeAttenuation off: scale is in view-height units).
    const cam = this.r.camera, vh = this.r.vh || 800;
    const k = (2 * MARK_PX) / (vh * cam.projectionMatrix.elements[5]);
    sp.scale.set(k * 0.66, k, 1);
  }

  // ---------- Chest badges (presentation only) ----------
  // One Points cloud (1 draw call, depthTest off: a chest down a shaft still shows its badge).
  // Each badge sits BADGE_LIFT px above its chest along the screen's up, bobbing gently (still
  // with reduce motion). Each badge is also a tap target for its chest.
  _drawBadges(list) {
    if (typeof document === 'undefined') return;
    if (!this.badgePts) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BADGE_MAX * 3), 3));
      const mat = new THREE.PointsMaterial({ map: chestBadgeTexture(), size: BADGE_PX, sizeAttenuation: false, transparent: true,
        alphaTest: 0.05, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
      this.badgePts = new THREE.Points(geo, mat);
      this.badgePts.frustumCulled = false;
      this.badgePts.renderOrder = 9;
      this.badgePts.name = 'chestBadges';
      this.r.planet.add(this.badgePts);
    }
    this.chestSpots = list; // found, closed chests (planet space): the C3 edge arrow reads these
    const pts = this.badgePts, attr = pts.geometry.getAttribute('position');
    const cam = this.r.camera, planet = this.r.planet;
    // Device limit on point size (some low-end GPUs cap it): keep the badge whole and its tap
    // target the same size as what is drawn.
    if (this._badgePx === undefined) {
      let maxPt = 256;
      try { const g = this.r.gl.getContext(); maxPt = g.getParameter(g.ALIASED_POINT_SIZE_RANGE)[1] || 256; } catch (e) { /* keep the default */ }
      this._badgePx = Math.min(BADGE_PX, maxPt / Math.max(1, this.r.gl.getPixelRatio ? this.r.gl.getPixelRatio() : 1));
      pts.material.size = this._badgePx;
    }
    const bpx = this._badgePx;
    const still = document.body.classList.contains('reduce-motion');
    const perPx = 2 * Math.tan((cam.fov * Math.PI) / 360) / Math.max(1, this.r.vh || 800);
    const camUp = V().set(0, 1, 0).applyQuaternion(cam.quaternion);
    const camPos = V().setFromMatrixPosition(cam.matrixWorld);
    const wp = V(), upW = V(), toCam = V();
    let n = 0;
    for (const b of list) {
      if (n >= BADGE_MAX) break;
      this.r.toWorld(b.p, wp);
      // A chest on a face turned away from the camera is behind the planet: no badge, no tap
      // (depthTest is off, so it would float over the near side and open through the planet).
      if (b.up) {
        upW.copy(b.up).applyQuaternion(planet.quaternion);
        if (upW.dot(toCam.copy(camPos).sub(wp).normalize()) < 0.05) continue;
      }
      const i = n++;
      const lift = BADGE_LIFT + bpx / 2 + (still ? 0 : 4 * Math.sin(this.time * 2 + b.idx * 1.7));
      wp.addScaledVector(camUp, lift * perPx * wp.distanceTo(camPos));
      planet.worldToLocal(wp);
      attr.setXYZ(i, wp.x, wp.y, wp.z);
      this.pickables.push({ kind: 'chest', idx: b.idx, pos: wp.clone(), radius: 0.3, minPx: bpx / 2 + 4, badge: true });
    }
    pts.visible = n > 0;
    pts.geometry.setDrawRange(0, n);
    attr.needsUpdate = true;
  }

  // Gravity points into the face that a cell is over: up is that face's outward normal.
  // out: an optional vector to write (no allocation).
  upFor(cell, out = V()) {
    const w = this.w, G = w.G, h = G / 2;
    const cx = cell % G - h + 0.5, cy = ((cell / G) | 0) % G - h + 0.5, cz = ((cell / (G * G)) | 0) - h + 0.5;
    const ax = Math.abs(cx), ay = Math.abs(cy), az = Math.abs(cz);
    // The largest axis wins; ties go to the first (x, then y), as before.
    if (ax >= ay && ax >= az) return out.set(Math.sign(cx) || 1, 0, 0);
    if (ay >= az) return out.set(0, Math.sign(cy) || 1, 0);
    return out.set(0, 0, Math.sign(cz) || 1);
  }

  // Feet position: on top of the first solid block below the cell, along -up (gravity).
  feet(cell, up, maxDrop = 8, out = undefined) {
    const w = this.w, G = w.G;
    let x = cell % G, y = ((cell / G) | 0) % G, z = (cell / (G * G)) | 0, drop = 0;
    for (let k = 0; k < maxDrop; k++) {
      const nx = x - up.x, ny = y - up.y, nz = z - up.z;
      if (nx < 0 || ny < 0 || nz < 0 || nx >= G || ny >= G || nz >= G) break;
      const t = w.type[nx + G * (ny + G * nz)];
      if (t !== 0 && !MATERIALS[t].liquid) break;
      x = nx; y = ny; z = nz; drop++;
      if (t !== 0) break; // stand on the water surface
    }
    return this.r.cellPos(cell, out).addScaledVector(up, -0.5 - drop);
  }

  // A random air cell on the surface where something can stand.
  surfaceSpot(rng = Math.random) {
    const w = this.w;
    const fr = w.frontier;
    if (!fr.size) return -1;
    const arr = this._frArr && this._frArrSize === fr.size ? this._frArr : (this._frArr = [...fr], this._frArrSize = fr.size, this._frArr);
    for (let k = 0; k < 30; k++) {
      const f = arr[Math.floor(rng() * arr.length)];
      if (!isDiggable(w.type[f]) || MATERIALS[w.type[f]].liquid) continue;
      const up = this.upFor(f);
      const G = w.G;
      const x = f % G, y = ((f / G) | 0) % G, z = (f / (G * G)) | 0;
      const ax = x + up.x, ay = y + up.y, az = z + up.z;
      const a = ax + G * (ay + G * az);
      if (w.type[a] === 0 && w.reach[a]) return a;
    }
    return -1;
  }

  onEvent(ev) {
    // Someone digs at the marked cave (any cell next to one of its cells): it is reached.
    if (ev.kind === 'break' && this.marker && this.marker.cave >= 0 && ev.cell !== this.marker.cell && this.w.caveId) {
      const G = this.w.G, c = ev.cell, x = c % G, y = ((c / G) | 0) % G, z = (c / (G * G)) | 0;
      for (const [dx, dy, dz] of NEIGHBORS6) {
        const nx = x + dx, ny = y + dy, nz = z + dz;
        if (nx < 0 || ny < 0 || nz < 0 || nx >= G || ny >= G || nz >= G) continue;
        if (this.w.caveId[nx + G * (ny + G * nz)] === this.marker.cave) { this.clearMark(); break; }
      }
    }
    if (ev.kind === 'break' && ev.source === 'crew') this._crewBreak(ev);
    if (ev.kind === 'rare') this.startRare(ev);
    if (ev.kind === 'deploy') { this.drops = this.drops || {}; this.drops[ev.species] = { t: 0, landed: false }; }
    if (ev.kind === 'crewLost') this.units.delete(ev.unit);
    if (ev.kind === 'crewPlaced') (this._dropIn || (this._dropIn = new Set())).add(ev.unit);
  }

  // A4: a crew unit broke ev.cell. The units that worked on it last frame react: a Bore lunges into
  // the hole, a Void Engine pulls the pieces into its core (one burst). swallowed: the last cell a
  // Void broke (main.js then shows no outward chips for it). No allocation.
  _crewBreak(ev) {
    const us = this.state && this.state.level.units;
    if (!us) return;
    const A = this.r.ambient, still = typeof document !== 'undefined' && document.body.classList.contains('reduce-motion');
    const cam = !!this.r.camera;
    let chips = false;
    for (let i = 0; i < us.length; i++) {
      const u = us[i];
      if (u.type !== BORE_TYPE && u.type !== VOID_TYPE) continue;
      const vis = this.units.get(u.id);
      if (!vis || vis.tgt !== ev.cell) continue;
      // Seen: on a face toward the camera (as _aimCandidate; _camL is from the last update) and on screen.
      const shown = (!cam || vis.up.x * (_camL.x - vis.to.x) + vis.up.y * (_camL.y - vis.to.y) + vis.up.z * (_camL.z - vis.to.z) >= 0) && (!A || A._onScreen(vis.to));
      if (u.type === VOID_TYPE) {
        this.swallowed = ev.cell;
        if (!chips && !still && shown && A && vis.core) { chips = true; A.voidFx(this.r.cellPos(ev.cell, _vp), vis.core, ev.mat); }
      } else if (vis.lungeT < 0 && shown) {
        vis.lungeDir = (vis.lungeDir || V()).copy(this.r.cellPos(ev.cell, _vp)).sub(vis.to).normalize();
        vis.lungeT = 0;
      }
    }
  }

  // ---------- Landing ring (P1, presentation only) ----------
  // Shows the ring at an air cell (its feet) or, with solid = true, on top of a solid cell.
  landRing(cell, ok = true, solid = false) {
    if (typeof document === 'undefined' || !this.w || cell < 0) return;
    if (!this.landMesh) {
      // Square ring in the unit XZ plane: outer half-size LAND_HALF, band LAND_W.
      const o = LAND_HALF, i = LAND_HALF - LAND_W, P = [], idx = [];
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (const [x, z] of corners) P.push(x * o, 0, z * o, x * i, 0, z * i);
      for (let k = 0; k < 4; k++) { const a = k * 2, b = ((k + 1) % 4) * 2; idx.push(a, a + 1, b, b, a + 1, b + 1); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setIndex(idx);
      const mat = new THREE.MeshBasicMaterial({ color: '#ffd45a', transparent: true, opacity: 0, depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      this.landMesh = new THREE.Mesh(geo, mat);
      this.landMesh.name = 'landRing'; this.landMesh.renderOrder = 5; this.landMesh.visible = false; this.landMesh.frustumCulled = false;
      this.r.planet.add(this.landMesh);
    }
    const up = this.upFor(cell);
    const at = solid ? this.r.cellPos(cell).addScaledVector(up, 0.5) : this.feet(cell, up);
    const m = this.landMesh;
    m.position.copy(at).addScaledVector(up, LAND_LIFT);
    m.quaternion.setFromUnitVectors(V().set(0, 1, 0), up);
    m.material.color.set(ok ? '#ffd45a' : '#ff3b30');
    m.visible = true;
    // Wall-clock time, not the capped frame step: the ring lasts LAND_DUR s even on a slow frame.
    this.land = { cell, ok, t0: performance.now(), t: 0, still: document.body.classList.contains('reduce-motion') };
    this._landStep();
  }

  _landStep() {
    const L = this.land, m = this.landMesh;
    if (!L || !m) return;
    L.t = (performance.now() - L.t0) / 1000;
    const k = Math.min(1, L.t / LAND_DUR);
    if (k >= 1) { m.visible = false; m.material.opacity = 0; this.land = null; return; }
    if (L.still) { m.scale.setScalar(1); m.material.opacity = 0.85; }
    else { m.scale.setScalar(0.45 + 0.55 * easeOut(k)); m.material.opacity = 0.95 * (1 - k * k); }
  }

  // L1: splash ripple on a tapped liquid. One pooled round ring on the liquid's top face, in the
  // liquid's color; grows and fades over SPLASH_DUR s (wall clock). Presentation only.
  splash(cell, color = '#5ab0ff') {
    if (typeof document === 'undefined' || !this.w || cell < 0) return;
    if (!this.splashMesh) {
      const geo = new THREE.RingGeometry(0.34, 0.46, 24);
      geo.rotateX(-Math.PI / 2); // into the XZ plane (up = +Y)
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      this.splashMesh = new THREE.Mesh(geo, mat);
      this.splashMesh.name = 'splashRing'; this.splashMesh.renderOrder = 4; this.splashMesh.visible = false; this.splashMesh.frustumCulled = false;
      this.r.planet.add(this.splashMesh);
    }
    const up = this.upFor(cell), m = this.splashMesh;
    m.position.copy(this.r.cellPos(cell)).addScaledVector(up, 0.5 + LAND_LIFT);
    m.quaternion.setFromUnitVectors(V().set(0, 1, 0), up);
    m.material.color.set(color).lerp(new THREE.Color('#ffffff'), 0.45);
    m.visible = true;
    this.splashes = (this.splashes || 0) + 1;
    this.splashFx = { cell, t0: performance.now(), t: 0, still: document.body.classList.contains('reduce-motion') };
    this._splashStep();
  }

  _splashStep() {
    const L = this.splashFx, m = this.splashMesh;
    if (!L || !m) return;
    L.t = (performance.now() - L.t0) / 1000;
    const k = Math.min(1, L.t / SPLASH_DUR);
    if (k >= 1) { m.visible = false; m.material.opacity = 0; this.splashFx = null; return; }
    if (L.still) { m.scale.setScalar(1); m.material.opacity = 0.8; }
    else { m.scale.setScalar(0.6 + 1.6 * easeOut(k)); m.material.opacity = 0.9 * (1 - k); }
  }

  // A rare scene's visuals. Every scene lasts at least RARE_MIN_S (design-r7 item 14), so the
  // player has time to tap Watch. Visual only: the sim fires the event in one step.
  startRare(ev) {
    const dur = Math.max(RARE_MIN_S, { wanderer: 60 }[ev.id] || 0);
    const fx = { kind: ev.id, scene: ev.scene, t: 0, dur };
    if (ev.id === 'lanterns') {
      fx.items = [];
      const us = this.state.level.units, n = us.length;
      const count = n ? Math.min(LANTERN_MAX, n) : 8;
      const gap = Math.min(0.8, LANTERN_SPREAD / count);
      for (let k = 0; k < count; k++) {
        const u = n ? us[Math.floor((k * n) / count)] : null; // more crew than lanterns: spread over them
        const cell = u ? u.pos : this.surfaceSpot();
        if (cell < 0) continue;
        const up = this.upFor(cell);
        const it = { start: this.feet(cell, up), up, side: V().set(up.y, up.z, up.x), delay: k * gap, drift: V().randomDirection().multiplyScalar(0.4), p: V(), popped: false };
        it.pick = { kind: 'lantern', item: it, pos: it.p, radius: 0.45, direct: true }; // reused every frame; direct: no enlarged radius
        fx.items.push(it);
      }
    }
    if (ev.id === 'wanderer') this._startWanderer(fx);
    if (ev.id === 'dragon') this._startDragon(fx);
    if (ev.id === 'pair') this._startCouple(fx);
    if (ev.id === 'stars') {
      // The sim chose where the star lands (level.star); it lands at STAR_LAND s. Known now, for Watch.
      const st = this.state.level.star;
      fx.landed = st && st.cell >= 0 ? st.cell : -1;
      if (!this._isStill()) { this.r.setWeather('starfall'); fx.restore = true; if (this.r.meteorShower) this.r.meteorShower(STAR_STREAKS); }
    }
    this.fx.push(fx);
    return fx;
  }

  // X3: the dragon flies a great circle (axis at right angles to its start direction); fx.ang is
  // how far round it has come (it does not advance while it naps or with reduce motion). The nap
  // spot is known now, for Watch.
  _startDragon(fx) {
    fx.dir = V().randomDirection();
    fx.axis = V().randomDirection();
    fx.axis.addScaledVector(fx.dir, -fx.axis.dot(fx.dir));
    if (fx.axis.lengthSq() < 1e-6) fx.axis.set(fx.dir.y, fx.dir.z, fx.dir.x);
    fx.axis.normalize();
    fx.ang = 0; fx.pos = V(); fx.up = V(); fx.fw = V();
    fx.floor = this.w ? dragonFloor(this.w, fx.dir, fx.axis) : null; // clear of every block on its path
    fx.pick = { kind: 'dragon', pos: V(), radius: 2.2 * DRAGON_SCALE, direct: true }; // reused every frame; direct: no enlarged radius
    if (fx.scene === 1) {
      fx.nap = this.surfaceSpot();
      if (fx.nap >= 0) { fx.napUp = this.upFor(fx.nap); fx.napAt = V(); this._napSpot(fx); }
    }
    this._dragonAt(fx, 0, 0, fx.pos, fx.up);
  }
  // Where it naps, on the ground as it is now (dug away: it lies lower; filled by sand or a liquid:
  // it lies on top). Into fx.napAt, no allocation.
  _napSpot(fx) {
    const w = this.w, G = w.G, u = fx.napUp, step = u.x + G * (u.y + G * u.z);
    let c = fx.nap;
    for (let k = 0; k < 8 && w.type[c] !== 0; k++) { const n = c + step; if (n < 0 || n >= w.N) break; c = n; }
    return this.feet(c, u, 8, fx.napAt);
  }
  // Blocks over the core the dragon flies at scene time t: down from DRAGON_HIGH to DRAGON_LOW and
  // back up at the end. Reduce motion: low all the time (no climb or dive).
  _dragonAlt(fx, t) {
    if (this._isStill()) return DRAGON_LOW;
    const k = Math.max(0, Math.min(1, t / DRAGON_DESCEND, (fx.dur - t) / DRAGON_DESCEND));
    return DRAGON_HIGH + (DRAGON_LOW - DRAGON_HIGH) * k * k * (3 - 2 * k);
  }
  // How low it is (0 high up .. 1 low) for its speed: linear in time, so its angle has a closed
  // form (_dragonTurned).
  _dragonLowK(fx, t) { return Math.max(0, Math.min(1, t / DRAGON_DESCEND, (fx.dur - t) / DRAGON_DESCEND)); }
  // Its turn rate at scene time t: DRAGON_TURN high up, DRAGON_SLOW low.
  _dragonRate(fx, t) { return DRAGON_SLOW + (DRAGON_TURN - DRAGON_SLOW) * (1 - this._dragonLowK(fx, t)); }
  // How far it turns from scene time 0 to t in flight: the integral of _dragonRate.
  _dragonTurned(fx, t) {
    const D = Math.min(DRAGON_DESCEND, fx.dur / 2), tt = Math.max(0, Math.min(fx.dur, t));
    if (tt <= D) return dragonPart(tt, D);
    if (tt <= fx.dur - D) return dragonPart(D, D) + DRAGON_SLOW * (tt - D);
    return 2 * dragonPart(D, D) + DRAGON_SLOW * (fx.dur - 2 * D) - dragonPart(fx.dur - tt, D);
  }
  // The dragon in flight at angle ang and scene time t: its position and up (no allocation).
  _dragonAt(fx, ang, t, pos, up) {
    up.copy(fx.dir).applyAxisAngle(fx.axis, ang).normalize();
    return pos.copy(up).multiplyScalar(Math.max(cubeDist(up, GAME.planet / 2) + this._dragonAlt(fx, t), floorAt(fx.floor, ang)));
  }
  // X3: the wanderer stands on its cell; the campfire goes on the open neighbor cell (on the side
  // away from the llamas first) whose ground is at most a block higher or lower.
  _startWanderer(fx) {
    const c = this.surfaceSpot();
    fx.cell = c; fx.up = c >= 0 ? this.upFor(c) : V().set(0, 1, 0);
    if (c < 0) return;
    const up = fx.up, w = this.w, G = w.G;
    fx.at = this.feet(c, up);
    fx.side = V().set(up.y, up.z, up.x);
    fx.fw = V().crossVectors(fx.side, up);
    fx.fire = null; fx.fireCell = -1;
    for (const d of [fx.side.clone().negate(), fx.fw, fx.fw.clone().negate(), fx.side]) {
      const n = c + d.x + G * (d.y + G * d.z);
      if (n < 0 || n >= w.N || w.type[n] !== 0) continue;
      const f = this.feet(n, up);
      if (Math.abs(f.clone().sub(fx.at).dot(up)) <= 1.01) { fx.fire = f; fx.fireCell = n; break; }
    }
    if (!fx.fire) fx.fire = fx.at.clone().addScaledVector(fx.side, -1);
  }
  // X3: the couple's home: its roof top (the hearts burst from there) and its windows (they glow
  // pink), from the structure as it is now. Nothing if the pair has no home.
  _startCouple(fx) {
    const P = this.state.level.pair, w = this.w;
    const home = P && !P.homeless && P.structure >= 0 ? w.structures[P.structure] : null;
    const door = P ? (P.cell ?? (home && home.room[0])) : -1;
    if (!home || !(door >= 0) || !home.cells.length) return;
    const up = this.upFor(door), c = V(), q = V();
    for (const i of home.cells) c.add(this.r.cellPos(i, q));
    c.multiplyScalar(1 / home.cells.length);
    let top = -Infinity;
    for (const i of home.cells) top = Math.max(top, this.r.cellPos(i, q).dot(up));
    fx.home = home; fx.up = up;
    fx.side = V().set(up.y, up.z, up.x); fx.fw = V().crossVectors(fx.side, up);
    fx.top = c.clone().addScaledVector(up, top - c.dot(up) + 0.6);
    fx.windows = [];
    for (const i of home.cells) {
      if (MATERIALS[w.type[i]].name !== 'glass') continue;
      const p = this.r.cellPos(i), d = p.clone().sub(c);
      d.addScaledVector(up, -d.dot(up));
      const ax = Math.abs(d.x) >= Math.abs(d.y) && Math.abs(d.x) >= Math.abs(d.z) ? 0 : Math.abs(d.y) >= Math.abs(d.z) ? 1 : 2;
      const out = V().setComponent(ax, Math.sign(d.getComponent(ax)) || 1);
      fx.windows.push(p.addScaledVector(out, 0.56));
    }
    fx.hearts = Array.from({ length: COUPLE_HEARTS }, (_, k) => ({ phase: k / COUPLE_HEARTS, a: k * 2.39996, p: V() }));
  }
  // A lantern's position at scene time t (as drawn by _drawFx).
  // Reduce motion: still, LANTERN_STILL_H blocks over its crew unit.
  _lanternAt(it, t, out = V()) {
    if (this._isStill()) return out.copy(it.start).addScaledVector(it.up, LANTERN_STILL_H);
    const k = Math.max(0, t - it.delay);
    return out.copy(it.start).addScaledVector(it.up, Math.min(CEIL_H - 1, k * LANTERN_RISE)).addScaledVector(it.drift, Math.sin(k * 0.7));
  }
  // A lantern is in the sky: risen (all at once with reduce motion) and not popped.
  _lanternUp(it, t, still = this._isStill()) { return !it.popped && (t > it.delay || still); }
  _isStill() { return typeof document !== 'undefined' && document.body.classList.contains('reduce-motion'); }
  // Drawn only on screen and not behind the planet (its inscribed ball, so nothing seen is hidden).
  _shown(p) {
    if (!this.r.camera) return true;
    const cl = _camL.length();
    if (cl > 1e-6) {
      const along = (p.x * _camL.x + p.y * _camL.y + p.z * _camL.z) / cl;
      if (along < 0 && p.lengthSq() - along * along < (GAME.planet / 2) ** 2) return false;
    }
    return !this.r.ambient || this.r.ambient._onScreen(p);
  }
  // Where the star block sits (on its cell's floor), or null if there is none to draw now.
  // At STAR_LAND s of its scene it lands, falling for STAR_FALL s before (not with reduce motion).
  _starAt(out) {
    const st = this.state && this.state.level.star;
    if (!st || !(st.cell >= 0)) return null;
    const up = this.upFor(st.cell, _su);
    this.r.cellPos(st.cell, out).addScaledVector(up, -0.5);
    for (let i = 0; i < this.fx.length; i++) {
      const fx = this.fx[i];
      if (fx.kind !== 'stars' || fx.landed !== st.cell || fx.t >= STAR_LAND) continue;
      if (this._isStill() || fx.t < STAR_LAND - STAR_FALL) return null;
      out.addScaledVector(up, ((STAR_LAND - fx.t) / STAR_FALL) * (CEIL_H - 1));
    }
    return out;
  }
  _drawStar() {
    const p = this._starAt(_sp);
    if (!p || !this._shown(p)) return;
    const up = _su, still = this._isStill();
    baseMatrix(tmpM, p, up, _sf.set(up.y, up.z, up.x));
    _fxPose.t = still ? 0 : this.time; _fxPose.seed = 1;
    this.pool.push('lantern', tmpM, {}, _fxPose, 3.4, '#fff6c8');
    baseMatrix(tmpM, _gp.copy(p).addScaledVector(up, 0.45), up, _sf);
    this.pool.push('halo', tmpM, {}, _fxPose, 1.8);
    if (this.r.ambient && this._glowI < GLOW_N) this.r.ambient.glow(this._glowI++, _gp.copy(p).addScaledVector(up, 0.35), STAR_GLOW, 1.6, still ? 0.7 : 0.55 + 0.2 * Math.sin(this.time * 3));
    this.starPick.pos.copy(p).addScaledVector(up, 0.35);
    this.pickables.push(this.starPick);
  }
  // The player tapped a lantern: it pops (main.js adds the sparkles).
  popLantern(p) { if (p.item && !p.item.popped) { p.item.popped = true; return true; } return false; }
  // The biggest group of lanterns that rise close together (same face, starts within
  // LANTERN_GROUP_R blocks): one group the camera can show whole.
  _lanternGroup(fx) {
    let best = [];
    const items = fx.items.filter((b) => !b.popped);
    for (const a of items) {
      const g = items.filter((b) => b.up.equals(a.up) && b.start.distanceTo(a.start) <= LANTERN_GROUP_R);
      if (g.length > best.length) best = g;
    }
    return best;
  }
  _dragonNap(fx, t) { return fx.scene === 1 && t > 10 && t < 35 && fx.nap >= 0; }
  // What a rare scene draws now, as planet-space points (the tests check these are in view).
  rareVisuals(fx) {
    if (!fx || fx.ended || !this.w) return [];
    switch (fx.kind) {
      case 'dragon': return fx.pos ? [fx.pos.clone()] : [];
      case 'lanterns': return this._lanternGroup(fx).filter((it) => this._lanternUp(it, fx.t)).map((it) => this._lanternAt(it, fx.t));
      case 'wanderer': return fx.cell >= 0 ? [fx.at.clone().addScaledVector(fx.up, 0.8), fx.fire.clone().addScaledVector(fx.up, 0.4)] : [];
      case 'stars': return this._starAt(_sp) ? [_sp.clone()] : [];
      case 'pair': { // the couple at their door, and the hearts bursting over the roof
        const a = this.rareAnchor(fx);
        if (!a || !this.pairAt) return [];
        const v = [this.pairAt.clone().addScaledVector(a.up, 0.6)];
        if (fx.top) v.push(fx.top.clone().addScaledVector(fx.up, HEART_RISE / 2));
        return v;
      }
    }
    return [];
  }
  // Where Watch turns the camera: { point, up, px } in planet space, or null when the scene has
  // nothing to show (it ended, or has no place). lead: seconds until the camera arrives, so a
  // moving scene is met where it will be.
  rareAnchor(fx, lead = 0) {
    if (!fx || fx.ended || !this.w) return null;
    const L = this.state.level, t = fx.t + lead;
    switch (fx.kind) {
      case 'wanderer': return fx.cell >= 0 ? { point: fx.at.clone().addScaledVector(fx.up, 0.8), up: fx.up.clone() } : null;
      case 'stars': { // the star where it is now (the sim moves it if its ground goes), else where it landed
        const st = L.star, c = st && st.cell >= 0 ? st.cell : fx.landed;
        if (!(c >= 0)) return null;
        const up = this.upFor(c);
        return { point: this.r.cellPos(c).addScaledVector(up, -0.15), up };
      }
      case 'pair': {
        const P = L.pair, home = P && P.structure >= 0 ? this.w.structures[P.structure] : null;
        const door = P ? (P.cell ?? (home && home.room[0])) : -1;
        if (!P || P.homeless || !(door >= 0)) return null;
        const up = this.upFor(door);
        // X3: a little out, so the hearts over the roof are in view too.
        return { point: this.feet(door, up).addScaledVector(up, 0.6), up, px: fx.top ? 30 : undefined };
      }
      case 'lanterns': { // the middle of the biggest group of lanterns, where they will be
        const g = this._lanternGroup(fx);
        if (!g.length) return null;
        const c = V(), q = V();
        for (const it of g) c.add(this._lanternAt(it, t, q));
        return { point: c.multiplyScalar(1 / g.length), up: g[0].up.clone(), px: 26 };
      }
      case 'dragon': {
        if (this._dragonNap(fx, t)) return { point: this._napSpot(fx).clone(), up: fx.napUp.clone(), px: 30 };
        // Centered a little ahead of it, so it flies through the middle of the view for several
        // seconds. Reduce motion: it hovers where it is.
        // Slow and low, come closer (px 16); fast high up, the whole near side (px 6).
        const still = this._isStill(), up = V(), point = V();
        const ahead = still ? 0 : this._dragonTurned(fx, t + 1) - this._dragonTurned(fx, fx.t);
        this._dragonAt(fx, fx.ang + ahead, still ? fx.t : t + 1, point, up);
        const rate = still ? DRAGON_SLOW : this._dragonRate(fx, t);
        return { point, up, px: 6 + (10 * (DRAGON_TURN - rate)) / (DRAGON_TURN - DRAGON_SLOW) };
      }
    }
    return null;
  }

  // Hit test for taps. Returns the nearest pickable on the ray, or null.
  // accept(p) can skip targets (for example birds over the planet), so the next one can take the tap.
  // Each pickable's tap radius is at least minPx screen pixels (MIN_TAP_PX), so small figures
  // are easy to hit at the default zoom. Chests and guards win over life, life over clouds.
  // A target hit only through its enlarged tap radius never beats a target that is really under
  // the finger and nearer to the camera (a door below a cloud must not take the cloud's tap).
  pickRay(ray, accept = null) {
    let best = null, bd = Infinity, bp = 9, bestExact = false;
    let near = null, nd = Infinity; // the nearest target that is really under the finger
    const wp = V();
    const all = this.r.ambient ? this.pickables.concat(this.r.ambient.cloudPickables()) : this.pickables;
    const cam = this.r.camera;
    const perPx = cam && cam.isPerspectiveCamera ? 2 * Math.tan((cam.fov * Math.PI) / 360) / Math.max(1, this.r.vh || 800) : 0;
    for (const p of all) {
      if (accept && !accept(p)) continue;
      this.r.toWorld(p.pos, wp);
      const along = wp.clone().sub(ray.origin).dot(ray.direction);
      if (along <= 0) continue;
      const d2 = ray.distanceSqToPoint(wp);
      const r = p.direct ? p.radius : Math.max(p.radius, (p.minPx || MIN_TAP_PX[p.kind] || 0) * perPx * along);
      if (d2 >= r * r) continue;
      const exact = d2 < p.radius * p.radius;
      // A direct-only target (a sky lantern) never beats a target the finger took by its enlarged
      // radius (a chest keeps its tap, C2): it only takes taps that hit it and nothing else.
      if (exact && !p.direct && along < nd) { nd = along; near = p; }
      const pri = TAP_PRIORITY[p.kind] ?? 2;
      if (pri < bp || (pri === bp && along < bd)) { bp = pri; bd = along; best = p; bestExact = exact; }
    }
    if (best && !bestExact && near && nd < bd) return near;
    return best;
  }

  // The player tapped a wild companion: discover it.
  tapWild(p) {
    const c = this.wild[p.index];
    if (!c || c.found) return null;
    const res = S.discover(this.state, c.species, c.variant);
    c.found = true;
    c.leave = 4;
    this.hearts.push({ pos: c.pos.clone(), up: c.up.clone(), t: 0 });
    return { species: c.species, variant: c.variant, isNew: res.isNew };
  }

  tapBird(p) { const b = this.birds[p.index]; if (b) b.scatter = 3; }

  update(dt, env) {
    this.time += dt;
    const st = this.state, L = st.level, w = this.w;
    this.pickables.length = 0;
    this.pool.begin();
    const pose = { t: this.time, walk: 0, swing: -1, seed: 0, work: 0, spin: undefined };
    const up = V(), fw = V(), pos = V();
    const still = typeof document !== 'undefined' && document.body.classList.contains('reduce-motion');
    this.aimN = 0;
    if (this.r.camera) {
      _camL.setFromMatrixPosition(this.r.camera.matrixWorld); this.r.planet.worldToLocal(_camL);
      // X3: the screen's up in planet space, so hearts can face the camera upright.
      _camU.setFromMatrixColumn(this.r.camera.matrixWorld, 1).applyQuaternion(this.r.planet.getWorldQuaternion(_camQ).invert()).normalize();
    }

    // --- Crew ---
    const seen = new Set();
    for (const u of L.units) {
      seen.add(u.id);
      let vis = this.units.get(u.id);
      const cellP = this.r.cellPos(u.pos);
      if (!vis) {
        const upv = this.upFor(u.pos);
        vis = { cell: u.pos, from: this.feet(u.pos, upv), to: this.feet(u.pos, upv), t: 1, dur: 0.01, up: upv, seed: Math.random(), spawn: 0,
          swing: -1, work: 0, spin: Math.random() * TAU, ph: Math.random(), land: 0, rate: 0, rateT: 0, rateCell: -1, fxT: 0,
          bT: u.blastT || 0, since: CHARGE_AT, back: 0, tgt: -1, lungeT: -1, lungeOff: 0 };
        // Just placed by the player: drops in from CREW_DROP cells up (P1).
        if (this._dropIn && this._dropIn.delete(u.id)) vis.drop = 0;
        this.units.set(u.id, vis);
      }
      if (vis.cell !== u.pos) {
        const upv = this.upFor(u.pos);
        vis.from = vis.from.clone().lerp(vis.to, Math.min(1, vis.t / vis.dur));
        vis.to = this.feet(u.pos, upv);
        vis.up.lerp(upv, 1).normalize();
        vis.t = 0;
        vis.dur = Math.max(0.15, u.travel || 0.4);
        vis.cell = u.pos;
      }
      vis.t += dt;
      vis.spawn = Math.min(1, vis.spawn + dt * 3);
      const k = Math.min(1, vis.t / vis.dur);
      pos.copy(vis.from).lerp(vis.to, k);
      up.copy(vis.up);
      if (vis.drop !== undefined) {
        const still = document.body.classList.contains('reduce-motion');
        vis.drop = still ? CREW_DROP_T : vis.drop + dt;
        const d = Math.min(1, vis.drop / CREW_DROP_T);
        pos.addScaledVector(up, CREW_DROP * (1 - d * d));
        if (d >= 1) { vis.drop = undefined; this.landings.push({ pos: pos.clone(), up: up.clone(), cell: u.pos, crew: true }); }
      }
      if (u.target >= 0 && k >= 1) fw.copy(this.r.cellPos(u.target)).sub(cellP);
      else fw.copy(vis.to).sub(vis.from);
      if (fw.lengthSq() < 1e-6) fw.set(up.y, up.z, up.x);
      const hitRate = CREW.types[u.type].hitsPerSec;
      pose.walk = k < 1 ? 1 : 0;
      pose.swing = k >= 1 && u.target >= 0 ? (this.time * Math.min(SWING_MAX, hitRate) + vis.seed) % 1 : -1;
      pose.seed = vis.seed;
      const look = u.type === 0 && u.gender === 'f' ? PUCHU_LOOK : CREW_LOOKS[u.type];
      const model = resolveModel(look.arch);
      vis.land = 0;
      if (model.hands > 1 && pose.swing >= 0) {
        // Arms in turn: the swing phase runs at (hits a second) / hands, so one fist lands per sim
        // hit: the right one (phase 0) as the phase passes 0.5, the left (phase 0.5) as it wraps.
        if ((vis.rateT -= dt) <= 0 || vis.rateCell !== u.pos) {
          vis.rate = hitRate * GAME.crewHitsPerSec * S.effects(st, u).crewRate; // as sim stepCrew
          vis.rateT = RATE_EVERY; vis.rateCell = u.pos;
        }
        const prev = vis.ph;
        vis.ph = (prev + dt * Math.min(SWING_MAX, vis.rate) / model.hands) % 1;
        vis.land = vis.ph < prev ? -1 : prev < 0.5 && vis.ph >= 0.5 ? 1 : 0; // -1 left, 1 right
        pose.swing = vis.ph;
      }
      const sc = this._habit(u, vis, k, dt, pos, up, fw, pose, look);
      const working = pose.swing >= 0; // after habits: a habit pauses the work
      if (u.type === S.TNT_TYPE) pose.swing = -1; // TNTeam: no swing, it drops a lit TNT (_tnt)
      vis.work += ((working ? 1 : 0) - vis.work) * Math.min(1, dt * WORK_EASE);
      vis.spin = (vis.spin + dt * (SPIN_IDLE + (SPIN_WORK - SPIN_IDLE) * vis.work)) % TAU;
      vis.swing = pose.swing;
      // A4: the sim's work target (it digs on through a habit, which only pauses the pose): who broke
      // a cell (onEvent 'break': lunge, inward chips) and the swallow mark key off it.
      const simWork = k >= 1 && u.target >= 0;
      vis.tgt = simWork ? u.target : -1;
      pose.work = vis.work; pose.spin = vis.spin;
      if (u.type === S.TNT_TYPE) this._tnt(u, vis, pos, up, fw, dt, still, working && k >= 1);
      if (vis.lungeT >= 0) { // A4: Bore lunge into the hole
        vis.lungeT += dt;
        vis.lungeOff = lungeAt(vis.lungeT, still);
        if (vis.lungeT >= LUNGE_DUR) { vis.lungeT = -1; vis.lungeOff = 0; }
        pos.addScaledVector(vis.lungeDir, LUNGE_DIST * vis.lungeOff);
      }
      baseMatrix(tmpM, pos, up, fw);
      const scale = (0.6 + 0.4 * easeOut(vis.spawn)) * sc;
      if (u.type === VOID_TYPE) { // A4: where the Void's chips go (its core, as drawn this frame)
        if (!voidCore) voidCore = model.parts.find((p) => p.name === 'core').pos;
        (vis.core || (vis.core = V())).fromArray(voidCore).multiplyScalar(model.scale * scale).applyMatrix4(tmpM);
      }
      if (working) this._workFx(u, vis, model, pos, up, tmpM, scale, dt, still);
      if (working ? model.aim || WORK_MARK[look.arch] : simWork && WORK_MARK[look.arch] === 'swallow') this._aimCandidate(u, vis, model, look, tmpM, scale, up, dt);
      this.pool.push(model, tmpM, look, pose, scale);
    }
    pose.work = 0; pose.spin = undefined; // the figures below do not work
    this._aimDraw(still);
    for (const id of this.units.keys()) if (!seen.has(id)) this.units.delete(id);

    // --- Pair at home ---
    if (L.pair && !L.pair.homeless) this._drawPair(L.pair, dt, env);

    // --- Deployed companions ---
    for (const [key, d] of Object.entries(L.deployed)) {
      const sp = Number(key);
      if (w.type[d.cell] !== 0) continue;
      const c = COMPANIONS[sp];
      // Drawn at its sim cell (B2): the buff and its ring come from where the player sees it.
      const cell = d.cell;
      const upv = this.upFor(cell);
      pos.copy(this.feet(cell, upv));
      pos.addScaledVector(V().set(Math.sin(this.time * 0.3 + sp), 0, Math.cos(this.time * 0.3 + sp)).projectOnPlane(upv), 0.25);
      // Drop-in: the companion falls from the sky, then lands with a burst.
      const drop = this.drops && this.drops[sp];
      if (drop && drop.t < 0.7) {
        drop.t += dt;
        const k = Math.min(1, drop.t / 0.7);
        pos.addScaledVector(upv, 7 * (1 - k * k));
        if (k >= 1 && !drop.landed) { drop.landed = true; this.landings.push({ pos: pos.clone(), up: upv.clone(), cell, crew: false }); }
      }
      baseMatrix(tmpM, pos, upv, V().set(Math.cos(this.time * 0.3 + sp), 0, -Math.sin(this.time * 0.3 + sp)));
      pose.walk = 0.3; pose.swing = -1; pose.seed = sp * 0.13;
      this._drawCompanion(c, sp, d.variant, tmpM, pose);
      (this.compAt || (this.compAt = {}))[sp] = (this.compAt[sp] || V()).copy(pos); // drawn spot (tests)
      // A golden halo marks a companion that the player brought here.
      const hp = pos.clone().addScaledVector(upv, 1.25 + Math.sin(this.time * 2 + sp) * 0.06);
      baseMatrix(tmpM, hp, upv, V().set(1, 0, 0).applyAxisAngle(upv, this.time * 0.8));
      this.pool.push('halo', tmpM, {}, { t: this.time, seed: sp }, 1);
      if (L.pair && !L.pair.homeless && Math.random() < dt * 0.05) this.hearts.push({ pos: pos.clone(), up: upv.clone(), t: 0 });
    }

    // --- Wild companions: spawn, wander, leave ---
    this.spawnTimer -= dt;
    const life = this._faceLife();
    if (this.spawnTimer <= 0 && this.wild.length < 5 && life > 0.15) {
      this.spawnTimer = 15 + Math.random() * 25;
      this._spawnWild();
    }
    this.wild = this.wild.filter((c) => (c.life -= dt) > 0 && (!c.leave || (c.leave -= dt) > 0));
    this.wild.forEach((c, i) => {
      if (w.type[c.cell] !== 0) { c.life = 0; return; }
      c.step -= dt;
      if (c.step <= 0) {
        c.step = 2 + Math.random() * 4;
        const next = this._wanderFrom(c.cell);
        if (next >= 0) { c.from = c.pos.clone(); c.cell = next; c.up = this.upFor(next); c.to = this.feet(next, c.up); c.k = 0; }
      }
      c.k = Math.min(1, c.k + dt / 1.2);
      c.pos.copy(c.from).lerp(c.to, c.k);
      fw.copy(c.to).sub(c.from);
      if (fw.lengthSq() < 1e-6) fw.set(c.up.y, c.up.z, c.up.x);
      baseMatrix(tmpM, c.pos, c.up, fw);
      pose.walk = c.k < 1 ? 1 : 0; pose.swing = -1; pose.seed = c.seed;
      const fly = COMPANIONS[c.species].move === 'fly' || COMPANIONS[c.species].move === 'float';
      if (fly) tmpM.multiply(new THREE.Matrix4().makeTranslation(0, 0.6 + Math.sin(this.time * 2 + c.seed * 9) * 0.15, 0));
      this._drawCompanion(COMPANIONS[c.species], c.species, c.variant, tmpM, pose, c.leave ? Math.max(0, c.leave / 4) : 1);
      if (!c.found) this.pickables.push({ kind: 'wild', index: i, pos: c.pos.clone().addScaledVector(c.up, 0.4), radius: 0.9 });
    });

    // --- Guard ---
    if (L.guard) {
      const g = L.guard, h = w.G / 2;
      pos.set(g.x - h + 0.5, g.y - h + 0.5, g.z - h + 0.5);
      const cell = Math.round(g.x) + w.G * (Math.round(g.y) + w.G * Math.round(g.z));
      const upv = this.upFor(Math.max(0, Math.min(w.N - 1, cell)));
      pos.addScaledVector(upv, -0.5);
      const rise = g.windup > 0 ? Math.max(0, 1 - g.windup / 3) : 1;
      const target = L.units[0] ? this.r.cellPos(L.units[0].pos) : V();
      baseMatrix(tmpM, pos, upv, target.clone().sub(pos));
      pose.walk = g.windup > 0 ? 0 : 1; pose.swing = -1; pose.seed = 0.7;
      this.pool.push('guard', tmpM, guardLook(this.fam), pose, 0.6 + 0.6 * rise);
      this.pickables.push({ kind: 'guard', pos: pos.clone().addScaledVector(upv, 0.6), radius: 1.3 });
    }

    // --- Found chests: they wait in their cell for the player's tap. Crew never open them.
    // Drawn one block big, with a gold chest badge above it and a generous tap target. ---
    const badges = [];
    w.chests.forEach((ch, idx) => {
      if (!ch.found || ch.opened) return;
      const upv = this.upFor(ch.cell);
      // Gravity: the chest rests on the first solid block below it, toward the face. When
      // that block breaks, it falls (smoothly) to the next one. It never floats.
      const rest = this.feet(ch.cell, upv, w.G);
      const cv = this.chestVis.get(idx) || (this.chestVis.set(idx, {}), this.chestVis.get(idx)); // view-only state
      if (!cv.at) cv.at = rest.clone();
      else if (cv.at.distanceToSquared(rest) > 1e-4) {
        const d = cv.at.clone().sub(rest), along = d.dot(upv);
        if (along > 0) { cv.v = (cv.v || 0) + 18 * dt; cv.at.addScaledVector(upv, -Math.min(along, cv.v * dt)); }
        else cv.at.copy(rest); // the floor rose (a heal): stand on it
        if (cv.at.distanceToSquared(rest) <= 1e-4) cv.v = 0;
      }
      pos.copy(cv.at);
      const bob = 0.06 + Math.sin(this.time * 2.2 + idx) * 0.06;
      pos.addScaledVector(upv, bob);
      fw.set(upv.y, upv.z, upv.x).applyAxisAngle(upv, idx * 1.3 + Math.sin(this.time * 0.8 + idx) * 0.15);
      baseMatrix(tmpM, pos, upv, fw);
      const glint = 0.5 + 0.5 * Math.sin(this.time * 3 + idx * 2);
      this.pool.push('chest', tmpM, { p: '#c0843e', s: '#5a3a22', k: '#2a1a10', glow: glint > 0.8 ? '#fff6c0' : '#ffd45a' }, { t: this.time, walk: 0, swing: -1, seed: idx }, CHEST_SCALE);
      badges.push({ idx, p: pos.clone().addScaledVector(upv, 0.5), up: upv.clone() });
      // A soft glint: a few sparkles now and then.
      cv.g = (cv.g || 0) - dt;
      if (cv.g <= 0 && this.r.ambient) { cv.g = 1.2 + Math.random() * 1.4; this.r.ambient.chips(pos.clone().addScaledVector(upv, 0.5), upv, '#fff2a8', 2, 0.7, 0.07); }
      this.pickables.push({ kind: 'chest', idx, pos: pos.clone().addScaledVector(upv, 0.45), radius: 1.2, minPx: MIN_TAP_PX.chest });
    });
    this._drawBadges(badges);

    // --- Doors: a warm lantern hangs beside each door that still stands; the door is a tap
    // target (knock). A damaged structure loses its lantern, like its chimney smoke. ---
    for (const st of w.structures) {
      if (st.door < 0 || st.damaged || w.type[st.door] !== 0) continue;
      const d = this._doorFrame(st);
      if (!d) continue;
      pos.copy(d.p).addScaledVector(d.out, 0.62).addScaledVector(d.up, 0.55).addScaledVector(d.side, 0.42);
      baseMatrix(tmpM, pos, d.up, d.out);
      const flick = 0.9 + 0.1 * Math.sin(this.time * 7 + st.id * 3);
      this.pool.push('lantern', tmpM, {}, { t: this.time, seed: st.id }, 2.6 * flick, this.night ? '#ffcf6a' : '#ffd890');
      this.pickables.push({ kind: 'door', structure: st.id, pos: d.p.clone().addScaledVector(d.out, 0.4), radius: 0.7, minPx: MIN_TAP_PX.door });
    }

    // --- Birds above the faces, under the ceiling. Each bird shows only while the face
    // under it has vibe above its own share, so a dug face has fewer birds. ---
    const half = GAME.planet / 2;
    const vibe = this._vibe();
    if (life > 0.1) this.birds.forEach((b, i) => {
      b.dir.applyAxisAngle(b.axis, b.speed * dt * (b.scatter > 0 ? 3 : 1)).normalize();
      if ((i + 0.5) / this.birds.length >= vibe[faceOfDir(b.dir)]) return;
      b.scatter = Math.max(0, b.scatter - dt);
      const r = cubeDist(b.dir, half) + b.h + (b.scatter > 0 ? 1.2 : 0);
      pos.copy(b.dir).multiplyScalar(r);
      fw.copy(b.axis).cross(b.dir);
      baseMatrix(tmpM, pos, b.dir, fw);
      pose.walk = 1; pose.swing = -1; pose.seed = b.seed;
      const pal = { p: this.night ? '#3a3a5a' : '#f4f4f8', s: this.night ? '#2a2a3a' : '#d8dce8', k: '#222' };
      this.pool.push('skybird', tmpM, pal, pose, 0.7);
      this.pickables.push({ kind: 'bird', index: i, pos: pos.clone(), radius: 1.0 });
    });

    // --- Rare event visuals ---
    this.skyTint = 0; this._glowI = 0;
    _shadow.set(0, 0, 0, 0); _warm.set(0, 0, 0, 0); // X3: the dragon's shadow, the campfire glow (none unless a scene sets them)
    if (this.r.ambient) this.r.ambient.glowBegin();
    this.fx = this.fx.filter((fx) => {
      fx.t += dt;
      this._drawFx(fx, dt);
      if (fx.t >= fx.dur && fx.restore) this.r.setWeather('restore');
      if (fx.t < fx.dur) return true;
      fx.ended = true;
      if (this.onRareEnd) this.onRareEnd(fx); // its notice says the scene ended
      return false;
    });
    if (w) this._drawStar(); // X2: the landed star stays until tapped, also after a reload
    if (this.r.setSkyTint) this.r.setSkyTint(this.skyTint);
    if (this.r.setRareLight) this.r.setRareLight(_shadow, _warm);

    // --- Hearts ---
    this.hearts = this.hearts.filter((hh) => (hh.t += dt) < 2.2);
    for (const hh of this.hearts) {
      pos.copy(hh.pos).addScaledVector(hh.up, 0.8 + hh.t * 0.6);
      baseMatrix(tmpM, pos, hh.up, V().set(hh.up.y, hh.up.z, hh.up.x));
      pose.walk = 0; pose.seed = hh.t;
      this.pool.push('heart', tmpM, {}, pose, Math.sin(Math.min(1, hh.t / 2.2) * Math.PI));
    }

    this.pool.end();
    this._drawMark(dt);
    this._drawRings(dt);
    this._landStep();
    this._splashStep();
  }

  // ---------- Buff rings (B2, presentation only) ----------
  // The ring shows where a source's buff reaches (sim.js buffSources: straight-line distance
  // between cells). It lies flat on the face plane through the source's feet, so it may pass
  // through small terrain steps: depthTest is off and the face test in the shader hides rings
  // on faces turned away. Gentle pulse; still with reduce motion; very faint in ambient mode.
  _drawRings(dt) {
    if (typeof document === 'undefined' || !this.state) return;
    this._ringT -= dt;
    if (this._ringT <= 0) {
      this._ringT = RING_CHECK;
      const src = S.buffSources(this.state);
      let key = '';
      const G = this.w.G, f = V();
      // Ground height under each source too: digging under a companion lowers its ring.
      for (const q of src) { const c = q.x + G * (q.y + G * q.z); key += `${c},${q.r2},${q.type},${this.feet(c, this.upFor(c)).sub(this.r.cellPos(c, f)).lengthSq()};`; }
      key += this.w.N;
      if (key !== this._ringKey) { this._ringKey = key; this._buildRings(src); }
    }
    const m = this.ringMesh;
    if (!m || !m.visible) return;
    const body = document.body.classList;
    const pulse = body.contains('reduce-motion') ? 1 : 0.8 + 0.2 * Math.sin(this.time * 2.4);
    m.material.uniforms.uAlpha.value = RING_ALPHA * pulse * (body.contains('ambient') ? RING_AMBIENT : 1);
  }

  _buildRings(src) {
    const w = this.w, G = w.G, colors = BUFFS.colors || {};
    if (!this.ringMesh) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: RING_VS, fragmentShader: RING_FS, transparent: true, depthTest: false, depthWrite: false,
        side: THREE.DoubleSide, uniforms: { uAlpha: { value: RING_ALPHA }, uHalf: { value: G / 2 } },
      });
      this.ringMesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      this.ringMesh.frustumCulled = false;
      this.ringMesh.renderOrder = 4;
      this.ringMesh.name = 'buffRings';
      this.r.planet.add(this.ringMesh);
    }
    this.ringMesh.material.uniforms.uHalf.value = G / 2;
    this.rings = [];
    const nv = src.length * RING_SEG * 2;
    const P = new Float32Array(nv * 3), C = new Float32Array(nv * 3), U = new Float32Array(nv * 3), E = new Float32Array(nv);
    const idx = [], col = new THREE.Color(), a = V(), b = V(), p = V();
    let v = 0;
    for (const q of src) {
      const cell = q.x + G * (q.y + G * q.z), up = this.upFor(cell), r = Math.sqrt(q.r2);
      const center = this.feet(cell, up).addScaledVector(up, RING_LIFT);
      a.set(up.y, up.z, up.x); b.crossVectors(up, a);
      col.set(colors[q.type] || '#ffffff');
      this.rings.push({ cell, type: q.type, radius: r, color: '#' + col.getHexString(), center: center.clone(), up: up.clone() });
      const v0 = v;
      for (let k = 0; k < RING_SEG; k++) {
        const t = (k / RING_SEG) * Math.PI * 2, c = Math.cos(t), sn = Math.sin(t);
        for (const e of [-1, 1]) {
          p.copy(center).addScaledVector(a, c * (r + e * RING_W / 2)).addScaledVector(b, sn * (r + e * RING_W / 2));
          P.set([p.x, p.y, p.z], v * 3); C.set([col.r, col.g, col.b], v * 3); U.set([up.x, up.y, up.z], v * 3); E[v] = e;
          v++;
        }
        const i0 = v0 + k * 2, i1 = v0 + ((k + 1) % RING_SEG) * 2;
        idx.push(i0, i0 + 1, i1, i1, i0 + 1, i1 + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(C, 3));
    geo.setAttribute('aUp', new THREE.BufferAttribute(U, 3));
    geo.setAttribute('aEdge', new THREE.BufferAttribute(E, 1));
    geo.setIndex(idx);
    this.ringMesh.geometry.dispose();
    this.ringMesh.geometry = geo;
    this.ringMesh.visible = src.length > 0;
  }

  // Work effects of one hitting unit (A1). Arms in turn (vis.land set by the crew loop): a dust puff
  // on the target's face toward the unit, on the landing fist's side. A workAt point (drill tip): a
  // spark spray every SPARK_EVERY s once it has spun up. m: resolved model; base: the unit's base
  // matrix (column 0 = its right); scale: its draw scale. Nothing allocated; nothing with reduce motion.
  _workFx(u, vis, m, pos, up, base, scale, dt, still) {
    const A = this.r.ambient;
    if (!A || still || u.target < 0) return;
    if (vis.land) {
      this._faceToward(u.target, pos);
      const e = base.elements, side = vis.land * FIST_SIDE;
      _wp.x += e[0] * side; _wp.y += e[1] * side; _wp.z += e[2] * side;
      A.workFx('dust', _wp, up, MATERIALS[this.w.type[u.target]]?.name);
    }
    if (m.workAt) {
      vis.fxT += dt;
      if (vis.fxT < SPARK_EVERY) return;
      vis.fxT %= SPARK_EVERY;
      if (vis.work < 0.5) return;
      _wp.fromArray(m.workAt).multiplyScalar(m.scale * scale).applyMatrix4(base);
      A.workFx(WORK_SPARK[m.name] || 'spark', _wp, up);
    }
  }
  // One working unit (A3): if its work is visible (on screen, on a face toward the camera), keep it
  // as a candidate for a beam / rings and a work cell. Its slot copies what _aimDraw needs.
  _aimCandidate(u, vis, m, look, base, scale, up, dt) {
    const w = this.w, t = u.target;
    if (t < 0 || !w.type[t]) return;
    vis.ringT = ((vis.ringT || 0) + dt * RING_HZ) % 1;
    const c = this.r.cellPos(t, _ah);
    const near = c.distanceToSquared(_camL);
    // From the aim pivot (or the feet) to where that line enters the target's cube.
    if (m.aim) _ao.fromArray(m.aim).multiplyScalar(m.scale * scale).applyMatrix4(base);
    else _ao.setFromMatrixPosition(base);
    const te = Math.max(0, enterT(_ao.x, c.x), enterT(_ao.y, c.y), enterT(_ao.z, c.z));
    _ah.lerpVectors(_ao, c, Math.min(1, te)); // c is _ah: lerpVectors reads it before it writes
    const A = this.r.ambient;
    if (A && !A._onScreen(_ao) && !A._onScreen(_ah)) return;
    if (this.r.camera && up.x * (_camL.x - _ao.x) + up.y * (_camL.y - _ao.y) + up.z * (_camL.z - _ao.z) < 0) return;
    let k = this.aimN++, o = this.aimCand[k];
    if (!o) o = this.aimCand[k] = { base: new THREE.Matrix4(), aim: new THREE.Vector3() }; // grows with the crew only
    o.base.copy(base); o.aim.copy(_ah);
    o.model = m; o.look = look; o.scale = scale; o.seed = vis.seed; o.ringT = vis.ringT; o.d = near; o.cell = t;
    const kind = WORK_MARK[look.arch];
    o.kind = kind || null;
    const spent = Math.max(0, 1 - w.hp[t] / (w.orig.hp[t] || 1));
    o.k = kind === 'drain' ? (0.1 + 0.9 * spent) * vis.work : kind === 'swallow' ? spent : vis.work; // swallow: the block's own state
  }
  // After the crew loop: the nearest AIM_MAX candidates per model draw their aimed parts, the nearest
  // WORK_MAX marked ones get a work cell (both from this frame's distances).
  _aimDraw(still) {
    const C = this.aimCand, n = this.aimN;
    const S = this.aimSels;
    for (let j = 0; j < S.length; j++) S[j].reset();
    this.markSel.reset();
    for (let i = 0; i < n; i++) {
      const o = C[i];
      if (o.model.aim) {
        let sel = this.aimSel.get(o.model.name);
        if (!sel) { this.aimSel.set(o.model.name, sel = new NearestN(AIM_MAX)); S.push(sel); } // once per model
        sel.offer(i, o.d);
      }
      if (o.kind) this.markSel.offer(i, o.d);
    }
    const P = _aimPose;
    P.t = this.time; P.still = still;
    for (let s = 0; s < S.length; s++) for (let j = 0; j < S[s].c; j++) {
      const o = C[S[s].idx[j]];
      P.seed = o.seed; P.aim = o.aim; P.ringT = still ? -1 : o.ringT;
      this.pool.push(o.model, o.base, o.look, P, o.scale, null, true);
    }
    P.aim = null;
    const R = this.r;
    if (!R.beginWork) return;
    R.beginWork(!still);
    for (let j = 0; j < this.markSel.c; j++) { const o = C[this.markSel.idx[j]]; R.markWork(o.cell, o.kind, o.k); }
    R.endWork();
  }

  // TNTeam look (A2): the lit charge on the target and the step back. pos (feet) moves back in place;
  // fw: toward the target. working: at its block, not walking or in a habit.
  _tnt(u, vis, pos, up, fw, dt, still, working) {
    const bT = u.blastT || 0;
    if (bT < vis.bT - 1e-9) vis.since = 0; // the sim blasted since the last frame
    vis.bT = bT;
    vis.since += dt;
    const lit = working && u.target >= 0 && this.w.type[u.target] !== 0 && vis.since >= CHARGE_AT;
    // Sideways direction toward the target (fw without its up part); straight down: any side.
    _tf.copy(fw).addScaledVector(up, -fw.dot(up));
    const side = _tf.lengthSq() > 0.01;
    if (side) _tf.normalize(); else _tf.set(up.y, up.z, up.x);
    vis.back += ((lit && !still ? 1 : 0) - vis.back) * Math.min(1, dt * BACK_EASE);
    if (lit) {
      const d = still ? 1 : Math.min(1, (vis.since - CHARGE_AT) / CHARGE_FALL);
      _tp.copy(pos).addScaledVector(_tf, side ? CHARGE_SIDE : 0).addScaledVector(up, CHARGE_DROP * (1 - d * d));
      baseMatrix(_tM, _tp, up, _tf);
      _chargePose.t = this.time; _chargePose.seed = vis.seed;
      this.pool.push('tntCharge', _tM, CHARGE_LOOK, _chargePose, 1);
    }
    if (vis.back > 1e-3) pos.addScaledVector(_tf, -BACK_DIST * vis.back);
  }

  // _wp = the face of block cell toward point p (planet space).
  _faceToward(cell, p) {
    this.r.cellPos(cell, _wp);
    _wd.copy(p).sub(_wp);
    const d = _wd.length();
    if (d > 1e-6) _wp.addScaledVector(_wd, 0.5 / d);
    return _wp;
  }

  // Crew habits (world-end rewards): a unit whose type has unlocked habits plays one now and
  // then (every 25-75 s, at rest). Habit j of a type uses move j: 0 hop, 1 turn around,
  // 2 sparkle, 3 slow nod/rest. Changes pos, fw and pose in place; returns a scale factor.
  _habit(u, vis, k, dt, pos, up, fw, pose, look) {
    const mask = (this.state.persist.quirks || {})[u.type] || 0;
    if (!mask) { vis.habit = null; return 1; }
    if (!vis.habit) {
      vis.habitT = (vis.habitT ?? 8 + Math.random() * 30) - dt;
      if (vis.habitT > 0 || k < 1) return 1;
      const owned = [0, 1, 2, 3].filter((j) => mask & (1 << j));
      vis.habit = { j: owned[Math.floor(Math.random() * owned.length)], t: 0, dur: 2.6 };
      vis.habitT = 25 + Math.random() * 50;
      this.habitsPlayed = (this.habitsPlayed || 0) + 1;
    }
    const h = vis.habit;
    h.t += dt;
    const a = Math.min(1, h.t / h.dur), env = Math.sin(Math.PI * a);
    pose.swing = -1; pose.walk = 0;
    let sc = 1;
    if (h.j === 0) { pos.addScaledVector(up, Math.abs(Math.sin(h.t * 7)) * 0.28 * env); }
    else if (h.j === 1) { fw.applyAxisAngle(up, a * Math.PI * 2); }
    else if (h.j === 2) {
      if (this.r.ambient && Math.random() < dt * 4) this.r.ambient.chips(pos.clone().addScaledVector(up, 0.8), up, look.glow || look.p || '#fff2a8', 1, 0.8, 0.07);
      sc = 1 + 0.06 * env * Math.sin(h.t * 10);
    } else { pos.addScaledVector(up, -0.06 * env); sc = 1 - 0.08 * env; }
    if (h.t >= h.dur) vis.habit = null;
    return sc;
  }

  // Door geometry (cached per structure): door cell center p, its up, the outward direction
  // (from the room cell behind the door to the door), and a side vector along the wall.
  _doorFrame(st) {
    this._doors = this._doors && this._doorsW === this.w ? this._doors : (this._doorsW = this.w, new Map());
    if (this._doors.has(st.id)) return this._doors.get(st.id);
    const w = this.w, G = w.G, door = st.door;
    const inner = st.room.find((c) => c !== door && [1, -1, G, -G, G * G, -G * G].some((k) => c + k === door));
    let f = null;
    if (inner !== undefined) {
      const p = this.r.cellPos(door), up = this.upFor(door);
      const out = p.clone().sub(this.r.cellPos(inner)).normalize();
      f = { p, up, out, side: V().crossVectors(up, out).normalize() };
    }
    this._doors.set(st.id, f);
    return f;
  }

  // Face vibe from the ambient layer's per-second cache (never computed per frame here).
  _vibe() { return (this.r.ambient && this.r.ambient.faceVibe) || ONES; }

  _faceLife() {
    // Share of the planet that is still there: life leaves as the planet is dug.
    return 1 - S.progress(this.state);
  }

  _spawnWild() {
    const pool = COMPANIONS.map((c, i) => i).filter((i) => COMPANIONS[i].fam.includes(this.fam));
    if (!pool.length) return;
    const weights = pool.map((i) => RARITY.spawnWeight[COMPANIONS[i].rarity]);
    let r = Math.random() * weights.reduce((a, b) => a + b, 0), k = 0;
    while ((r -= weights[k]) > 0) k++;
    const species = pool[Math.min(k, pool.length - 1)];
    let vr = Math.random() * VARIANT_WEIGHTS.reduce((a, b) => a + b, 0), variant = 0;
    while ((vr -= VARIANT_WEIGHTS[variant]) > 0) variant++;
    const cell = this.surfaceSpot();
    if (cell < 0) return;
    const up = this.upFor(cell);
    // Fewer visitors on a dug face: the spawn passes in proportion to its vibe.
    if (Math.random() >= this._vibe()[faceOfDir(up)]) return;
    const p = this.feet(cell, up);
    this.wild.push({ species, variant: Math.min(variant, 5), cell, up, pos: p.clone(), from: p.clone(), to: p.clone(), k: 1, step: 1, life: 120 + Math.random() * 90, seed: Math.random(), found: false });
  }

  _wanderFrom(cell) {
    const w = this.w, G = w.G;
    const x = cell % G, y = ((cell / G) | 0) % G, z = (cell / (G * G)) | 0;
    const opts = [];
    for (const [dx, dy, dz] of NEIGHBORS6) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (nx < 1 || ny < 1 || nz < 1 || nx >= G - 1 || ny >= G - 1 || nz >= G - 1) continue;
      const n = nx + G * (ny + G * nz);
      if (w.type[n] !== 0 || !w.reach[n]) continue;
      const up = this.upFor(n);
      const bx = nx - up.x, by = ny - up.y, bz = nz - up.z;
      const below = w.type[bx + G * (by + G * bz)];
      if (below && !MATERIALS[below].liquid) opts.push(n);
    }
    return opts.length ? opts[Math.floor(Math.random() * opts.length)] : -1;
  }

  _drawCompanion(c, species, variant, base, pose, scale = 1) {
    const vname = VARIANTS[variant];
    const pal = speciesPalette(c.name, COMPANION_COLORS[c.name], vname);
    pose.hop = c.move === 'hop';
    this.pool.push(speciesModel(c.name), base, pal, pose, (0.85 + c.rarity * 0.08) * scale, VARIANT_TINTS[vname]);
    pose.hop = false;
  }

  _drawPair(pair, dt, env) {
    const w = this.w;
    const home = pair.structure >= 0 ? w.structures[pair.structure] : null;
    if (home && !home.room.length) return;
    // Scenes play now and then from the unlocked set.
    pair.clock = (pair.clock || 0) + dt;
    const mask = this.state.persist.scenes.pair || 1;
    const scenes = [0, 1, 2, 3, 4].filter((k) => mask & (1 << k));
    const scene = scenes[Math.floor(pair.clock / 20) % scenes.length];
    const door = pair.cell ?? home.room[0];
    if (w.type[door] !== 0) return;
    const up = this.upFor(door);
    const p = this.feet(door, up);
    this.pairAt = (this.pairAt || V()).copy(p); // drawn spot (tests)
    const side = V().set(up.y, up.z, up.x).normalize();
    const out = V().crossVectors(side, up);
    const pose = { t: this.time, walk: 0, swing: -1, seed: 0.2 };
    const apart = scene === 0 ? 0.22 : 0.34;
    const dance = scene === 4 ? Math.sin(this.time * 3) * 0.3 : 0;
    for (const [k, look] of [[-1, CREW_LOOKS[0]], [1, PUCHU_LOOK]]) {
      const q = p.clone().addScaledVector(side, k * apart);
      if (scene === 3 && home) q.addScaledVector(up, 4);
      if (scene === 4) q.addScaledVector(up, Math.abs(Math.sin(this.time * 6 + k)) * 0.12);
      const face = out.clone().applyAxisAngle(up, k * (0.35 + dance));
      baseMatrix(tmpM, q, up, face);
      pose.swing = scene === 2 && k === 1 ? (this.time * 1.5) % 1 : -1;
      pose.seed = k > 0 ? 0.5 : 0.1;
      this.pool.push(look.arch, tmpM, look, pose, 1);
    }
    if (scene === 1) { // the shared apple
      baseMatrix(tmpM, p.clone().addScaledVector(up, 0.45), up, out);
      this.pool.push('lantern', tmpM, {}, { t: this.time, seed: 0 }, 0.4, '#ff3a3a');
    }
    if (Math.random() < dt * 0.4) this.hearts.push({ pos: p.clone(), up: up.clone(), t: 0 });
  }

  // X3: the wanderer, its llamas, its campfire (and the snacks in "Snacks for companions").
  // fx.drawn counts the parts drawn this frame (tests).
  _drawWanderer(fx, fade) {
    const up = fx.up, still = this._isStill(), A = this.r.ambient, t = this.time;
    const flick = still ? 1 : 0.85 + 0.1 * Math.sin(t * 13) + 0.05 * Math.sin(t * 31);
    fx.drawn = 0;
    // On the ground as it is now (the crew may dig under them).
    this.feet(fx.cell, up, 8, fx.at);
    if (fx.fireCell >= 0) this.feet(fx.fireCell, up, 8, fx.fire);
    _fxPose.t = still ? 0 : t; _fxPose.walk = 0; _fxPose.swing = -1; _fxPose.seed = 0.3;
    // The campfire lights the blocks around it (a uniform, also just off screen: the glow reaches in).
    _gp.copy(fx.fire).addScaledVector(up, 0.4);
    _warm.set(_gp.x, _gp.y, _gp.z, FIRE_R * fade * (still ? 1 : 0.94 + 0.06 * flick));
    if (this._shown(fx.at)) {
      _fxPose.swing = fx.scene === 1 && !still ? t % 1 : -1;
      baseMatrix(tmpM, fx.at, up, fx.fw);
      this.pool.push('biped', tmpM, WANDERER_PAL, _fxPose, fade);
      _fxPose.swing = -1;
      fx.drawn++;
      for (let k = 1; k <= 2; k++) {
        _xa.copy(fx.at).addScaledVector(fx.side, k * 0.9);
        baseMatrix(tmpM, _xa, up, fx.fw);
        _fxPose.seed = k;
        this.pool.push('sp:Lama', tmpM, LAMA_PAL, _fxPose, fade); // the wanderer's llamas
        fx.drawn++;
        if (fx.scene !== 3) continue;
        // Snacks for companions: a snack before each llama, a heart over it.
        _xb.copy(_xa).addScaledVector(fx.fw, 0.55);
        baseMatrix(tmpM, _xb, up, fx.side);
        this.pool.push('lantern', tmpM, NO_PAL, _fxPose, 1.1 * fade, SNACKS[k]);
        _xb.copy(_xa).addScaledVector(up, 1.3 + (still ? 0 : 0.15 * Math.sin(t * 2 + k)));
        baseMatrix(tmpM, _xb, _camU, _sf.copy(_camL).sub(_xb)); // faces the camera, upright on screen
        this.pool.push('heart', tmpM, NO_PAL, _fxPose, 0.9 * fade);
        fx.drawn += 2;
      }
      if (fx.scene === 3) { // and one in the wanderer's hand
        _xb.copy(fx.at).addScaledVector(fx.side, 0.3).addScaledVector(up, 0.55).addScaledVector(fx.fw, 0.2);
        baseMatrix(tmpM, _xb, up, fx.side);
        this.pool.push('lantern', tmpM, NO_PAL, _fxPose, 0.9 * fade, SNACKS[0]);
        fx.drawn++;
      }
    }
    if (this._shown(_gp)) { // the fire: an orange flame with a yellow heart, and a soft glow
      _fxPose.seed = 0.7;
      baseMatrix(tmpM, fx.fire, up, fx.side);
      this.pool.push('lantern', tmpM, NO_PAL, _fxPose, 2.4 * fade * flick, '#ff5a1a');
      _xb.copy(fx.fire).addScaledVector(up, 0.12);
      baseMatrix(tmpM, _xb, up, fx.fw);
      this.pool.push('lantern', tmpM, NO_PAL, _fxPose, 1.4 * fade * (2 - flick), '#ffe04a');
      if (A && this._glowI < GLOW_N) A.glow(this._glowI++, _gp, FIRE_GLOW, 2.6, 0.6 * fade * flick);
      fx.drawn += 2;
    }
  }
  // X3: Kuchu Puchu: hearts burst from the roof, rising and spreading on a HEART_LOOP s loop (with
  // reduce motion they hang still around the roof), and the windows glow pink. Gone with the home.
  _drawCouple(fx, fade) {
    fx.drawn = fx.heartsDrawn = fx.windowsDrawn = 0; // parts drawn this frame (tests)
    const L = this.state.level, P = L.pair;
    if (!P || P.homeless || fx.home.damaged || this.w.structures[P.structure] !== fx.home) return;
    const up = fx.up, still = this._isStill(), A = this.r.ambient, t = this.time;
    _fxPose.t = still ? 0 : t; _fxPose.walk = 0; _fxPose.swing = -1;
    for (let i = 0; i < fx.hearts.length; i++) {
      const h = fx.hearts[i];
      const u = still ? 0.25 + 0.5 * h.phase : (fx.t / HEART_LOOP + h.phase) % 1;
      const r = 0.4 + 1.8 * u;
      h.p.copy(fx.top).addScaledVector(up, 0.2 + u * HEART_RISE)
        .addScaledVector(fx.side, Math.cos(h.a) * r).addScaledVector(fx.fw, Math.sin(h.a) * r);
      if (!this._shown(h.p)) continue;
      baseMatrix(tmpM, h.p, _camU, _sf.copy(_camL).sub(h.p)); // faces the camera, upright on screen
      _fxPose.seed = h.phase;
      this.pool.push('heart', tmpM, NO_PAL, _fxPose, (still ? 1.6 : 2.2 * Math.sin(u * Math.PI)) * fade);
      fx.drawn++; fx.heartsDrawn++;
    }
    const pulse = still ? 0.75 : 0.65 + 0.15 * Math.sin(t * 2.5);
    for (let i = 0; i < fx.windows.length; i++) {
      const p = fx.windows[i];
      if (!A || this._glowI >= GLOW_N || !this._shown(p)) continue;
      A.glow(this._glowI++, p, WINDOW_GLOW, 1.7, pulse * fade);
      fx.drawn++; fx.windowsDrawn++;
    }
  }

  _drawFx(fx, dt) {
    const pose = _drawPose;
    pose.t = this.time; pose.walk = 1; pose.swing = -1; pose.seed = 0.3;
    const fade = Math.min(1, fx.t / 2, (fx.dur - fx.t) / 2);
    if (fx.kind === 'dragon') {
      const still = this._isStill(), pos = fx.pos, up = fx.up;
      if (this._dragonNap(fx, fx.t)) { // naps on a peak: no shadow
        pos.copy(this._napSpot(fx)); up.copy(fx.napUp); fx.fw.set(up.y, up.z, up.x); pose.walk = 0;
      } else {
        if (!still) fx.ang += this._dragonTurned(fx, fx.t) - this._dragonTurned(fx, fx.t - dt);
        this._dragonAt(fx, fx.ang, fx.t, pos, up);
        fx.fw.crossVectors(fx.axis, up);
        // X3: its shadow straight under it: darker and tighter the lower it flies.
        const low = (DRAGON_HIGH - this._dragonAlt(fx, fx.t)) / (DRAGON_HIGH - DRAGON_LOW);
        const dark = SHADOW_DARK * (0.55 + 0.45 * low) * fade;
        _shadow.set(up.x * dark, up.y * dark, up.z * dark, 7 - low);
      }
      fx.drawn = 0;
      if (this._shown(pos)) { // off screen or behind the planet: not drawn, not tappable
        if (still) pose.t = 0;
        baseMatrix(tmpM, pos, up, fx.fw);
        this.pool.push('dragon', tmpM, DRAGON_PALS[this.fam], pose, DRAGON_SCALE * fade);
        fx.pick.pos.copy(pos);
        this.pickables.push(fx.pick);
        fx.drawn = 1;
      }
      if (fx.scene === 4 && Math.random() < dt * 2) this.hearts.push({ pos: pos.clone(), up: up.clone(), t: 0 });
    } else if (fx.kind === 'lanterns') {
      this.skyTint = Math.max(this.skyTint, fade);
      const A = this.r.ambient, still = this._isStill();
      for (let i = 0; i < fx.items.length; i++) {
        const it = fx.items[i];
        if (!this._lanternUp(it, fx.t, still)) continue;
        const p = this._lanternAt(it, fx.t, it.p);
        if (!this._shown(p)) continue; // off screen or behind the planet: not drawn, not tappable
        baseMatrix(tmpM, p, it.up, it.side);
        _fxPose.t = still ? 0 : this.time; _fxPose.seed = it.delay;
        this.pool.push('lantern', tmpM, {}, _fxPose, LANTERN_SCALE * fade, '#ffb347');
        if (A && this._glowI < GLOW_N) A.glow(this._glowI++, _gp.copy(p).addScaledVector(it.up, 0.2), LANTERN_GLOW, 1.8, 0.5 * fade);
        this.pickables.push(it.pick);
      }
    } else if (fx.kind === 'wanderer' && fx.cell >= 0) {
      this._drawWanderer(fx, fade);
    } else if (fx.kind === 'pair' && fx.top) {
      this._drawCouple(fx, fade);
    }
    // Star Shower: the streaks are render.js meteors; the star block is drawn from level.star (_drawStar).
  }
}

const ONES = [1, 1, 1, 1, 1, 1];
// Face index (world.js FACES order) of the face a direction points at.
function faceOfDir(d) {
  const ax = Math.abs(d.x) >= Math.abs(d.y) ? (Math.abs(d.x) >= Math.abs(d.z) ? 0 : 2) : (Math.abs(d.y) >= Math.abs(d.z) ? 1 : 2);
  return ax * 2 + (d.getComponent(ax) > 0 ? 1 : 0);
}
// The dragon's turn over the first x <= D s of its scene (rate DRAGON_TURN down to DRAGON_SLOW).
function dragonPart(x, D) { return DRAGON_SLOW * x + (DRAGON_TURN - DRAGON_SLOW) * (x - (x * x) / (2 * D)); }
function easeOut(x) { return 1 - (1 - x) * (1 - x); }
