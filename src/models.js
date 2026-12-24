// Kyoob: voxel models built from rounded boxes, drawn with instancing.
//
// Every part of every figure is one instance of ONE unit rounded box. The vertex shader
// stretches the box to the part's size and keeps the corner radius round (see ModelPool), so
// all figures on a planet cost 2 draw calls (lit parts + unlit glow parts), plus the shadow pass.
//
// Companions get one model per species. A model comes from a body plan (quadruped, bird, fish,
// squid, ...) with proportions, plus 1-3 signature parts from a shared addon library (horns,
// hump, mane, wool, shell bands, mushrooms, ...). How a figure moves (walk, hop, fly, swim,
// float) is separate: it comes from COMPANIONS[i].move and only picks the animation.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Part: { name, size [w,h,d], pos [x,y,z] (center), color, anim, pivot, rot [x,y,z] (static), round,
//         phase (0..1, 'swing': this part runs that much later in the swing and walk cycle; 'ring': its
//         place in the travel cycle) }
// Aimed parts (A3) point their pivot's +z at pose.aim and are drawn only while it is set:
//   'beamLen': stretched along +z to the aim (its z size is replaced by the length); 'ring': travels
//   from the pivot to the aim at pose.ringT (cycles), its layout kept around the travel axis.
// Color: a palette slot or a hex. Slots: p primary, s secondary, k dark (eyes, never tinted),
// w white, t tool head, h handle, hair, bow, glow (unlit, drawn in its own color).
// A hex that starts with '!' is unlit too (a glowing part with a fixed color).
// Model space: +y up, +z forward, feet at y = 0. One block = 1 unit.
const P = (name, size, pos, color, anim = null, pivot = null, o = {}) => ({ name, size, pos, color, anim, pivot: pivot || pos, rot: o.rot || null, round: o.round ?? 0.28, phase: o.phase || 0 });
// A mirrored pair: the left part at -x, the right at +x. anim may be [left, right].
const PAIR = (name, size, [x, y, z], color, anim = null, pivot = null, o = {}) => {
  const [aL, aR] = Array.isArray(anim) ? anim : [anim, anim];
  const piv = pivot || [x, y, z];
  const rot = o.rot;
  return [
    P(name + 'L', size, [-Math.abs(x), y, z], color, aL, [-Math.abs(piv[0]), piv[1], piv[2]], { ...o, rot: rot ? [rot[0], -rot[1], -rot[2]] : null }),
    P(name + 'R', size, [Math.abs(x), y, z], color, aR, [Math.abs(piv[0]), piv[1], piv[2]], { ...o, rot }),
  ];
};
const r3 = (v) => Math.round(v * 1000) / 1000;
const V3 = (a) => a.map(r3);

// Eyes on the front face of a box { pos, size }.
function eyesFront(b, o = {}) {
  const [hw, hh] = b.size, [x, y, z] = b.pos;
  const s = o.s ?? Math.min(hw, hh) * 0.17, gap = o.gap ?? hw * 0.26;
  const ey = y + hh * (o.y ?? 0.1), ez = z + b.size[2] / 2 + 0.005;
  return PAIR('eye', [s, s * (o.tall ?? 1.35), 0.02], [gap, r3(ey), r3(ez)], o.color || 'k', o.anim ?? 'head', o.pivot || null);
}
// Eyes on the two side faces of a box (horses, fish).
function eyesSide(b, o = {}) {
  const [hw, hh, hd] = b.size, [x, y, z] = b.pos;
  const s = o.s ?? Math.min(hh, hd) * 0.2;
  return PAIR('eye', [0.02, s * (o.tall ?? 1.2), s], [r3(hw / 2 + 0.005), r3(y + hh * (o.y ?? 0.12)), r3(z + hd * (o.z ?? 0.22))], o.color || 'k', o.anim ?? 'head', o.pivot || null);
}

// ---------- Body plans ----------
// Each returns { parts, ctx }. ctx holds anchor boxes for addons.

function quadruped(o) {
  const parts = [];
  const lt = o.legT ?? 0.1, lh = o.legH ?? 0.18;
  const [bw, bh, bd] = o.body;
  const by = lh + bh / 2 - 0.03;
  const lx = o.legX ?? (bw / 2 - lt / 2 - 0.02), lz = o.legZ ?? (bd / 2 - lt / 2 - 0.04);
  const lc = o.legColor || 'p', pairs = o.legPairs || 2;
  for (let i = 0; i < pairs; i++) {
    const z = r3(lz - (2 * lz * i) / (pairs - 1));
    parts.push(...PAIR(`leg${i}`, [lt, r3(lh + 0.03), lt], [lx, r3((lh + 0.03) / 2), z], lc, i % 2 ? ['legR', 'legL'] : ['legL', 'legR'], [lx, lh, z]));
  }
  const body = { pos: [0, r3(by), 0], size: o.body };
  parts.push(P('body', o.body, body.pos, o.bodyColor || 'p', 'body'));
  const [hw, hh, hd] = o.head;
  let head, pivot, neck = null;
  if (o.neck) {
    const { h: nh, w: nw, d: nd = nw, tilt = 0 } = o.neck;
    const nbz = bd / 2 - nd / 2 - (o.neck.back ?? 0.02), nby = by + bh / 2 - 0.06;
    pivot = [0, r3(nby), r3(nbz)];
    const ncy = nby + (Math.cos(tilt) * nh) / 2, ncz = nbz + (Math.sin(tilt) * nh) / 2;
    neck = { pos: [0, r3(ncy), r3(ncz)], size: [nw, nh, nd], tilt, top: [0, nby + Math.cos(tilt) * nh, nbz + Math.sin(tilt) * nh] };
    parts.push(P('neck', neck.size, neck.pos, o.neckColor || 'p', 'head', pivot, { rot: [tilt, 0, 0] }));
    const [tx, ty, tz] = neck.top;
    head = { pos: [0, r3(ty + hh / 2 - (o.headSink ?? 0.07)), r3(tz + hd / 2 - nd / 2 - (o.headBack ?? 0.02))], size: o.head };
  } else {
    head = { pos: [0, r3(by + bh / 2 - hh / 2 + (o.headLift ?? 0.08)), r3(bd / 2 + hd / 2 - (o.headInset ?? 0.08))], size: o.head };
    pivot = [0, r3(by), r3(bd / 2 - 0.05)];
  }
  parts.push(P('head', o.head, head.pos, o.headColor || 'p', 'head', pivot));
  const H = (name, size, pos, color, rot) => P(name, size, V3(pos), color, 'head', pivot, { rot });
  const [x, y, z] = head.pos, front = z + hd / 2;
  // Snout or muzzle on the front of the head; eyes above it.
  if (o.snout) {
    const [sw, sh, sd] = o.snout;
    const sy = y - hh / 2 + sh / 2 + (o.snoutY ?? 0.02);
    parts.push(H('snout', o.snout, [0, sy, front + sd / 2 - 0.02], o.snoutColor || 's'));
    if (o.nose) parts.push(H('nose', o.nose, [0, sy + sh / 2 - o.nose[1] / 2, front + sd - 0.02 + 0.004], o.noseColor || 'k'));
    if (o.nostrils) parts.push(...PAIR('nostril', [0.03, 0.035, 0.02], [0.035, r3(sy), r3(front + sd - 0.02 + 0.004)], o.nostrils, 'head', pivot));
  }
  if (o.eyes === 'side') parts.push(...eyesSide(head, { pivot, ...(o.eyeOpts || {}) }));
  else parts.push(...eyesFront(head, { pivot, y: o.snout ? 0.16 : 0.08, ...(o.eyeOpts || {}) }));
  // Ears.
  const ear = o.ears;
  if (ear) {
    const ec = ear.color || 'p', top = y + hh / 2;
    const ex = ear.x ?? hw * 0.32, ez = z + (ear.z ?? -hd * 0.15);
    const sz = ear.size;
    if (ear.kind === 'side') parts.push(...PAIR('ear', sz, [r3(hw / 2 + sz[0] / 2 - 0.02), r3(top - hh * 0.22), r3(ez)], ec, 'head', pivot, { rot: [0, 0, -(ear.droop ?? 0.25)] }));
    else if (ear.kind === 'droop') parts.push(...PAIR('ear', sz, [r3(hw / 2 + sz[0] / 2 - 0.03), r3(top - sz[1] / 2 - 0.02), r3(ez)], ec, 'head', pivot, { rot: [0, 0, 0.25] }));
    else parts.push(...PAIR('ear', sz, [r3(ex), r3(top + sz[1] / 2 - 0.02), r3(ez)], ec, 'head', pivot, { rot: [ear.tilt ?? 0, 0, -(ear.splay ?? 0)] }));
    if (ear.inner) parts.push(...PAIR('earIn', [sz[0] * 0.5, sz[1] * 0.6, 0.02], [r3(ex), r3(top + sz[1] / 2 - 0.03), r3(ez + sz[2] / 2 + 0.004)], ear.inner, 'head', pivot, { rot: [ear.tilt ?? 0, 0, -(ear.splay ?? 0)] }));
  }
  // Tail.
  const tl = o.tail;
  if (tl) {
    const tz = -bd / 2, ty = by + bh * (tl.y ?? 0.25);
    const [tw, th, td] = tl.size;
    const pv = [0, r3(ty), r3(tz + 0.02)];
    if (tl.kind === 'curl') {
      parts.push(P('tail', [0.05, 0.05, 0.06], V3([0, ty, tz - 0.02]), tl.color || 's', 'tail', pv));
      parts.push(P('tailTip', [0.05, 0.06, 0.05], V3([0.03, ty + 0.04, tz - 0.05]), tl.color || 's', 'tail', pv));
    } else if (tl.kind === 'hang') {
      parts.push(P('tail', tl.size, V3([0, ty - th / 2 + 0.03, tz - tw / 2]), tl.color || 's', 'tail', pv, { rot: [-(tl.angle ?? 0.25), 0, 0] }));
    } else {
      // A tail pointing back, raised (angle > 0) or lowered (angle < 0) at its far end.
      const a = tl.angle ?? 0;
      const cz = tz - (Math.cos(a) * td) / 2 + 0.03, cy = ty + (Math.sin(a) * td) / 2;
      parts.push(P('tail', tl.size, V3([0, cy, cz]), tl.color || 'p', 'tail', pv, { rot: [a, 0, 0] }));
      if (tl.tip) {
        const ez = tz - Math.cos(a) * td + 0.03, ey = ty + Math.sin(a) * td;
        parts.push(P('tailTip', [tw * 1.02, th * 1.02, td * 0.3], V3([0, ey - Math.sin(a) * td * 0.12, ez + Math.cos(a) * td * 0.12]), tl.tip, 'tail', pv, { rot: [a, 0, 0] }));
      }
    }
  }
  return { parts, ctx: { body, head, neck, pivot, legH: lh, legT: lt, legX: lx, legZ: lz, by } };
}

// Two-legged bird: chicken, parrot.
function bird(o) {
  const [bw, bh, bd] = o.body, lh = o.legH ?? 0.14;
  const by = lh + bh / 2 - 0.02;
  const parts = [
    ...PAIR('leg', [0.04, lh + 0.02, 0.04], [0.06, r3((lh + 0.02) / 2), 0.0], o.legColor || '#f5b82a', ['legL', 'legR'], [0.06, lh, 0]),
    ...PAIR('foot', [0.06, 0.02, 0.08], [0.06, 0.01, 0.03], o.legColor || '#f5b82a', ['legL', 'legR'], [0.06, lh, 0]),
    P('body', o.body, [0, r3(by), 0], 'p', 'body'),
  ];
  const [hw, hh, hd] = o.head;
  const head = { pos: [0, r3(by + bh / 2 + hh / 2 - (o.headSink ?? 0.06)), r3(bd / 2 - hd / 2 + (o.headFwd ?? 0.02))], size: o.head };
  const pivot = [0, r3(by + bh / 2 - 0.04), head.pos[2]];
  parts.push(P('head', o.head, head.pos, o.headColor || 'p', 'head', pivot));
  const [x, y, z] = head.pos, front = z + hd / 2;
  const H = (name, size, pos, color, rot) => P(name, size, V3(pos), color, 'head', pivot, { rot });
  parts.push(H('beak', o.beak || [0.08, 0.05, 0.08], [0, y - hh * 0.08, front + 0.03], o.beakColor || '#ffa02a'));
  if (o.hook) parts.push(H('hook', [0.06, 0.06, 0.04], [0, y - hh * 0.08 - 0.04, front + 0.06], o.beakColor || '#ffa02a'));
  parts.push(...eyesFront(head, { pivot, y: 0.2, gap: hw * 0.32, s: 0.035 }));
  if (o.comb) parts.push(H('comb', [0.04, 0.07, hd * 0.75], [0, y + hh / 2 + 0.03, z + 0.01], o.comb));
  if (o.wattle) parts.push(H('wattle', [0.05, 0.06, 0.03], [0, y - hh * 0.08 - 0.05, front + 0.01], o.wattle));
  if (o.crest) parts.push(H('crest', [0.05, 0.08, 0.1], [0, y + hh / 2 + 0.02, z - hd * 0.2], o.crest, [-0.5, 0, 0]));
  const wc = o.wingColor || 'p';
  parts.push(...PAIR('wing', [0.05, bh * 0.75, bd * 0.75], [bw / 2 + 0.015, r3(by + 0.01), -0.02], wc, ['wingL', 'wingR'], [bw / 2, by + bh * 0.35, 0]));
  const tc = o.tailColor || wc;
  const ta = o.tailAngle ?? 0.5;
  if (o.tail) parts.push(P('tail', o.tail, V3([0, by + (o.tailUp ?? 0.08), -bd / 2 - (o.tail[2] / 2) * Math.cos(ta) + 0.03]), tc, 'tail', [0, by, -bd / 2], { rot: [ta, 0, 0] }));
  return { parts, ctx: { body: { pos: [0, by, 0], size: o.body }, head, pivot } };
}

// Fish and other swimmers: body with fins. The whole body sways ('swim'); the tail beats.
function fish(o) {
  const [bw, bh, bd] = o.body, y = o.y ?? 0.3;
  const sw = [0, y, 0];
  const S = (name, size, pos, color, rot) => P(name, size, V3(pos), color, 'swim', sw, { rot });
  const body = { pos: [0, y, 0], size: o.body };
  const parts = [P('body', o.body, body.pos, 'p', 'swim', sw)];
  if (o.belly) parts.push(S('belly', [bw * 1.02, bh * 0.32, bd * 0.8], [0, y - bh * 0.34, 0.02], o.belly));
  if (o.dorsal) parts.push(S('fin', o.dorsal, [0, y + bh / 2 + o.dorsal[1] / 2 - 0.02, o.dorsalZ ?? -0.02], o.finColor || 's', o.dorsalRot ? [o.dorsalRot, 0, 0] : null));
  if (o.anal) parts.push(S('finLow', o.anal, [0, y - bh / 2 - o.anal[1] / 2 + 0.02, -0.04], o.finColor || 's'));
  if (o.pecs) parts.push(...PAIR('pec', o.pecs, [bw / 2 + o.pecs[0] / 2 - 0.01, r3(y - bh * 0.2), r3(bd * 0.12)], o.finColor || 's', 'swim', sw, { rot: [0, -0.6, 0.3] }));
  const tail = o.tail || [0.04, bh * 0.9, 0.14];
  parts.push(P('tail', tail, V3([0, y, -bd / 2 - tail[2] / 2 + 0.03]), o.tailColor || o.finColor || 's', 'tail', [0, y, -bd / 2 + 0.02]));
  if (o.lip) parts.push(S('lip', [bw * 0.55, 0.04, 0.03], [0, y - bh * 0.16, bd / 2 + 0.005], o.lip));
  if (o.rostrum) parts.push(S('rostrum', o.rostrum, [0, y - bh * 0.22, bd / 2 + o.rostrum[2] / 2 - 0.02], o.rostrumColor || 'p'));
  if (o.eyes === 'front') parts.push(...eyesFront(body, { anim: 'swim', pivot: sw, y: 0.12, ...(o.eyeOpts || {}) }));
  else parts.push(...eyesSide(body, { anim: 'swim', pivot: sw, z: 0.3, y: 0.1, s: 0.05, ...(o.eyeOpts || {}) }));
  return { parts, ctx: { body, pivot: sw, y } };
}

// Squid: a tall mantle over a ring of tentacles.
function squid(o) {
  const [mw, mh, md] = o.mantle, ty = 0.3, my = ty + mh / 2 - 0.02;
  const body = { pos: [0, r3(my), 0], size: o.mantle };
  const parts = [P('body', o.mantle, body.pos, 'p', 'float')];
  const n = o.tentacles || 8, r = mw * 0.34;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.PI / n;
    const x = r3(Math.sin(a) * r), z = r3(Math.cos(a) * r);
    parts.push(P(`t${i}`, [0.06, 0.34, 0.06], [x, 0.17 + 0.02, z], o.tentColor || 's', 'tentacle', [x, ty + 0.02, z]));
    if (o.tips) parts.push(P(`tip${i}`, [0.065, 0.05, 0.065], [x, 0.04, z], o.tips, 'tentacle', [x, ty + 0.02, z]));
  }
  parts.push(...eyesFront(body, { anim: 'float', pivot: body.pos, y: -0.12, s: 0.06, gap: mw * 0.26 }));
  return { parts, ctx: { body } };
}

// ---------- Addon library ----------
// Each addon takes (ctx, options) and returns parts. Head parts follow the head.
const onBody = (ctx, name, size, pos, color, rot) => P(name, size, V3(pos), color, 'body', null, { rot });
const onHead = (ctx, name, size, pos, color, rot) => P(name, size, V3(pos), color, 'head', ctx.pivot, { rot });
const top = (b) => b.pos[1] + b.size[1] / 2;
const ADDONS = {
  // Cow horns: short, out and up from the top corners of the head.
  hornsUp(ctx, o) {
    const h = ctx.head, [hw, hh] = h.size, [x, y, z] = h.pos;
    return [-1, 1].map((sx) => onHead(ctx, sx < 0 ? 'hornL' : 'hornR', o.size || [0.045, 0.09, 0.045], [sx * hw * 0.42, top(h) + 0.03, z - h.size[2] * 0.15], o.color || '#efe2c0', [0, 0, -sx * 0.45]));
  },
  // Goat horns: swept back.
  hornsBack(ctx, o) {
    const h = ctx.head, [hw] = h.size, [, , z] = h.pos;
    return [-1, 1].map((sx) => onHead(ctx, sx < 0 ? 'hornL' : 'hornR', o.size || [0.045, 0.16, 0.045], [sx * hw * 0.26, top(h) + 0.05, z - h.size[2] * 0.25], o.color || '#a8a092', [-0.7, 0, -sx * 0.15]));
  },
  // Tusks: up from the sides of the snout (hoglin).
  tusks(ctx, o) {
    const h = ctx.head, [hw, hh, hd] = h.size, [, y, z] = h.pos;
    return [-1, 1].map((sx) => onHead(ctx, sx < 0 ? 'tuskL' : 'tuskR', [0.045, 0.12, 0.045], [sx * hw * 0.36, y - hh * 0.1, z + hd / 2 + 0.02], o.color || '#f4ecd8', [0, 0, -sx * 0.2]));
  },
  // Patches on the body sides (cow spots, ocelot spots). spots: [side -1|1|0 (top), y frac, z frac, w, h]
  spots(ctx, o) {
    const b = ctx.body, [bw, bh, bd] = b.size, [, by] = b.pos;
    return o.spots.map(([sx, fy, fz, w, h], i) => sx === 0
      ? onBody(ctx, `spot${i}`, [w, 0.02, h], [fz * bw * 0.4, top(b) + 0.005, fy * bd * 0.4], o.color || 's')
      : onBody(ctx, `spot${i}`, [0.02, h, w], [sx * (bw / 2 + 0.005), by + fy * bh * 0.4, fz * bd * 0.4], o.color || 's'));
  },
  // Stripes over the back (cat, bee-like bands).
  stripes(ctx, o) {
    const b = ctx.body, [bw, bh, bd] = b.size, [, by] = b.pos;
    return o.at.map((fz, i) => onBody(ctx, `stripe${i}`, [bw + 0.012, o.h ?? bh * 0.5, o.w ?? 0.04], [0, by + bh * (o.y ?? 0.3), fz * bd * 0.5], o.color || 's'));
  },
  udder(ctx, o) {
    const b = ctx.body, [, bh, bd] = b.size, [, by] = b.pos;
    return [onBody(ctx, 'udder', [0.13, 0.06, 0.11], [0, by - bh / 2 - 0.02, -bd * 0.22], o.color || '#f2a0b4')];
  },
  // Wool: a fluffy coat a bit bigger than the body, and a cap on the head.
  wool(ctx, o) {
    const b = ctx.body, h = ctx.head;
    return [
      onBody(ctx, 'coat', b.size.map((v) => v + 0.06), b.pos, o.color || 'p'),
      onHead(ctx, 'woolCap', [h.size[0] + 0.03, 0.08, h.size[2] * 0.75], [0, top(h) - 0.01, h.pos[2] - h.size[2] * 0.12], o.color || 'p'),
    ];
  },
  // Mane: a strip along the back of the neck (horse) or along the spine (hoglin ridge).
  mane(ctx, o) {
    if (ctx.neck && !o.spine) {
      const n = ctx.neck, [nw, nh, nd] = n.size;
      const back = -nd / 2 - 0.015;
      const cy = n.pos[1] + Math.cos(n.tilt) * 0.02 - Math.sin(n.tilt) * back, cz = n.pos[2] + Math.cos(n.tilt) * back + Math.sin(n.tilt) * 0.02;
      return [onHead(ctx, 'mane', [nw * 0.5, nh + 0.08, 0.05], [0, cy + 0.03, cz], o.color || 's', [n.tilt, 0, 0])];
    }
    const b = ctx.body, [, , bd] = b.size;
    return [onBody(ctx, 'ridge', [0.07, o.h ?? 0.08, bd * (o.len ?? 0.8)], [0, top(b) + (o.h ?? 0.08) / 2 - 0.02, bd * 0.05], o.color || 's')];
  },
  hump(ctx, o) {
    const b = ctx.body;
    const [w, h, d] = o.size || [0.22, 0.14, 0.24];
    return [onBody(ctx, 'hump', [w, h, d], [0, top(b) + h / 2 - 0.03, -b.size[2] * 0.05], o.color || 'p'),
      onBody(ctx, 'humpTop', [w * 0.6, h * 0.5, d * 0.6], [0, top(b) + h - 0.03, -b.size[2] * 0.05], o.color || 'p')];
  },
  // A saddle blanket draped over the back (llama).
  blanket(ctx, o) {
    const b = ctx.body, [bw, bh, bd] = b.size, [, by] = b.pos;
    return [onBody(ctx, 'blanket', [bw + 0.03, 0.05, bd * 0.5], [0, top(b), -0.02], o.color || 's'),
      ...PAIR('drape', [0.03, bh * 0.55, bd * 0.5], [bw / 2 + 0.01, r3(top(b) - bh * 0.27), -0.02], o.color || 's', 'body'),
      onBody(ctx, 'trim', [bw + 0.035, 0.025, bd * 0.52], [0, top(b) - bh * 0.5, -0.02], o.trim || '#ffd45a')];
  },
  saddlebags(ctx, o) {
    const b = ctx.body, [bw, bh] = b.size, [, by] = b.pos;
    return [...PAIR('bag', [0.08, 0.13, 0.16], [bw / 2 + 0.035, r3(by + 0.01), -0.06], o.color || '#8a5a2a', 'body'),
      onBody(ctx, 'saddle', [bw + 0.02, 0.04, 0.2], [0, top(b), -0.06], o.color || '#8a5a2a')];
  },
  // Panda eye patches and black shoulders.
  panda(ctx, o) {
    const h = ctx.head, [hw, hh, hd] = h.size, [, y, z] = h.pos;
    const b = ctx.body, [bw, bh, bd] = b.size;
    return [...[-1, 1].map((sx) => onHead(ctx, sx < 0 ? 'patchL' : 'patchR', [0.09, 0.1, 0.02], [sx * hw * 0.26, y + hh * 0.15, z + hd / 2 + 0.002], o.color || 's')),
      onBody(ctx, 'shoulders', [bw + 0.02, bh + 0.02, 0.14], [0, b.pos[1], bd * 0.22], o.color || 's')];
  },
  // Mushrooms on the back and head (mooshroom).
  mushrooms(ctx, o) {
    const b = ctx.body, h = ctx.head, out = [];
    const spots = [[b, -0.09, 0.12, 'body'], [b, 0.1, -0.14, 'body'], [h, 0.0, -0.02, 'head']];
    spots.forEach(([box, x, fz, where], i) => {
      const y0 = top(box), z = box.pos[2] + fz * box.size[2];
      const mk = where === 'head' ? onHead : onBody;
      out.push(mk(ctx, `stalk${i}`, [0.045, 0.07, 0.045], [x, y0 + 0.03, z], '#f2efe8'));
      out.push(mk(ctx, `cap${i}`, [0.13, 0.055, 0.13], [x, y0 + 0.085, z], o.cap || '#ff3a32'));
      out.push(mk(ctx, `dot${i}`, [0.035, 0.02, 0.035], [x + 0.025, y0 + 0.115, z + 0.02], '#ffffff'));
    });
    return out;
  },
  beard(ctx, o) {
    const h = ctx.head, [, hh, hd] = h.size, [, y, z] = h.pos;
    return [onHead(ctx, 'beard', [0.07, 0.09, 0.05], [0, y - hh / 2 - 0.03, z + hd / 2 - 0.02], o.color || 'w')];
  },
  // Armadillo shell: banded plates over the back with small gaps.
  bands(ctx, o) {
    const b = ctx.body, [bw, bh, bd] = b.size, [, by] = b.pos;
    const n = o.n || 3, seg = (bd + 0.06) / n;
    return Array.from({ length: n }, (_, i) => onBody(ctx, `band${i}`, [bw + 0.06, bh * 0.75, seg - 0.025], [0, by + bh * 0.22, (bd + 0.06) / 2 - seg * (i + 0.5)], o.color || 's'));
  },
  // Moss tufts and a flower on the back (sniffer).
  moss(ctx, o) {
    const b = ctx.body, [bw, , bd] = b.size, t = top(b);
    return [
      onBody(ctx, 'moss0', [bw * 0.7, 0.06, bd * 0.5], [0, t + 0.02, -0.04], o.color || '#86c85a'),
      onBody(ctx, 'moss1', [0.12, 0.08, 0.12], [-0.12, t + 0.05, 0.12], o.color || '#86c85a'),
      onBody(ctx, 'moss2', [0.1, 0.07, 0.1], [0.13, t + 0.04, -0.16], o.color || '#86c85a'),
      onBody(ctx, 'stem', [0.025, 0.08, 0.025], [0.05, t + 0.08, 0.04], '#3a8a3a'),
      onBody(ctx, 'flower', [0.08, 0.04, 0.08], [0.05, t + 0.13, 0.04], o.flower || '#ffd23a'),
    ];
  },
  socks(ctx, o) {
    const out = [], lt = ctx.legT, h = ctx.legH * 0.45;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(P(`sock${sx}${sz}`, [lt + 0.01, h, lt + 0.01], V3([sx * ctx.legX, h / 2, sz * ctx.legZ]), o.color || '#2a2220', sz > 0 ? (sx < 0 ? 'legL' : 'legR') : (sx < 0 ? 'legR' : 'legL'), V3([sx * ctx.legX, ctx.legH, sz * ctx.legZ])));
    return out;
  },
  // Fish: pale speckles on the flanks; white bands around the body; glowing spots on a mantle.
  speckles(ctx) {
    const b = ctx.body, [bw, bh, bd] = b.size, [, y] = b.pos, sw = ctx.pivot;
    return [[0.06, 0.1], [-0.04, -0.05], [0.03, -0.18], [-0.05, 0.16]].flatMap(([fy, fz], i) => [-1, 1].map((sx) => P(`speck${i}${sx < 0 ? 'L' : 'R'}`, [0.02, 0.03, 0.03], V3([sx * (bw / 2 + 0.004), y + fy, fz]), '#d8c8a0', 'swim', sw)));
  },
  bandsFish(ctx, o) {
    const b = ctx.body, [bw, bh, bd] = b.size, [, y] = b.pos, sw = ctx.pivot;
    return o.at.map((fz, i) => P(`band${i}`, [bw + 0.012, bh + 0.012, 0.045], V3([0, y, fz * bd]), o.color || 'w', 'swim', sw));
  },
  glowSpots(ctx) {
    const b = ctx.body, [bw, bh, bd] = b.size, [, y] = b.pos;
    return [[-1, 0.12, 0.05], [1, -0.02, -0.06], [-1, -0.1, -0.08], [1, 0.14, 0.07]].map(([sx, fy, fz], i) => P(`glowSpot${i}`, [0.02, 0.05, 0.05], V3([sx * (bw / 2 + 0.004), y + fy, fz]), '!#c8fff4', 'float'))
      .concat([P('glowTop', [0.12, 0.02, 0.12], V3([0, y + bh / 2 + 0.004, 0]), '!#c8fff4', 'float')]);
  },
  chin(ctx, o) {
    const h = ctx.head, [hw, hh, hd] = h.size, [, y, z] = h.pos;
    return [onHead(ctx, 'chin', [hw * 0.7, hh * 0.3, 0.03], [0, y - hh * 0.32, z + hd / 2 + 0.006], o.color || 'w')];
  },
};


// ---------- Species ----------
// One entry per companion name (data.js COMPANIONS). scale = size in the world, relative.
const Q = (spec) => ({ plan: quadruped, ...spec });
const horse = (o) => Q({ legH: 0.34, legT: 0.1, body: [0.32, 0.28, 0.58], neck: { h: 0.3, w: 0.14, tilt: 0.5 }, head: [0.16, 0.17, 0.3], headSink: 0.05,
  eyes: 'side', eyeOpts: { z: -0.05, y: 0.18 }, ears: { kind: 'up', size: [0.05, 0.08, 0.04], x: 0.05, z: -0.1 }, tail: { kind: 'hang', size: [0.08, 0.3, 0.08], color: 's' },
  addons: [['mane', {}]], ...o });

const SPECIES_SPECS = {
  Pug: Q({ scale: 1.0, legH: 0.12, legT: 0.11, body: [0.42, 0.3, 0.46], head: [0.32, 0.28, 0.26], headLift: 0.04, snout: [0.17, 0.11, 0.05], snoutY: 0.04, nostrils: '#a8506a', snoutColor: '#ffbccb',
    ears: { kind: 'droop', size: [0.08, 0.08, 0.06], color: 's', z: 0.02 }, tail: { kind: 'curl', y: 0.3, size: [0.05, 0.05, 0.05], color: 's' } }),
  Cowz: Q({ scale: 1.1, legH: 0.2, body: [0.42, 0.32, 0.56], head: [0.3, 0.26, 0.22], snout: [0.2, 0.1, 0.06], snoutColor: '#f0b8a8', nostrils: '#8a4a4a',
    ears: { kind: 'side', size: [0.09, 0.05, 0.04], color: 's' }, tail: { kind: 'hang', size: [0.04, 0.24, 0.04], color: 's' },
    addons: [['hornsUp', {}], ['spots', { spots: [[-1, 0.2, 0.25, 0.18, 0.14], [1, -0.1, -0.35, 0.2, 0.16], [0, 0.3, -0.2, 0.18, 0.16], [-1, -0.3, -0.5, 0.12, 0.1]] }], ['udder', {}]] }),
  Shep: Q({ scale: 1.05, legH: 0.18, legT: 0.09, legColor: '#d8c0a8', body: [0.42, 0.32, 0.48], head: [0.22, 0.22, 0.2], headColor: '#d8c0a8', headLift: 0.12,
    ears: { kind: 'side', size: [0.07, 0.04, 0.04], color: '#c8ac90' }, tail: { kind: 'stub', size: [0.08, 0.08, 0.06], y: 0.3 }, addons: [['wool', {}]] }),
  Chikn: { plan: bird, scale: 0.8, body: [0.24, 0.24, 0.3], head: [0.16, 0.2, 0.15], headSink: 0.04, comb: 's', wattle: 's', tail: [0.12, 0.12, 0.06], tailUp: 0.1, tailAngle: 0.2, wingColor: '#ece8e0' },
  Bunee: { plan: hopper, scale: 0.9, body: [0.3, 0.28, 0.34], head: [0.26, 0.22, 0.22], ears: [0.07, 0.22, 0.04], tail: 's', belly: 's' },
  Hors: horse({ scale: 1.35 }),
  Donkee: horse({ scale: 1.15, legH: 0.24, body: [0.3, 0.26, 0.5], neck: { h: 0.22, w: 0.13, tilt: 0.55 }, head: [0.15, 0.16, 0.26],
    ears: { kind: 'up', size: [0.05, 0.18, 0.04], x: 0.05, z: -0.1, splay: 0.15, inner: '#3a3530' }, snout: [0.13, 0.09, 0.03], snoutColor: '#d8d0c8', snoutY: 0, addons: [['mane', { color: 's' }]] }),
  Mewl: horse({ scale: 1.25, legH: 0.3, ears: { kind: 'up', size: [0.05, 0.12, 0.04], x: 0.05, z: -0.1, splay: 0.1 }, addons: [['mane', {}], ['saddlebags', {}]] }),
  Lama: Q({ scale: 1.25, legH: 0.3, legT: 0.1, body: [0.32, 0.3, 0.46], neck: { h: 0.36, w: 0.16, tilt: 0.08 }, head: [0.17, 0.17, 0.22], headSink: 0.06, headBack: 0.0,
    snout: [0.11, 0.09, 0.06], snoutColor: '#d8c8a8', ears: { kind: 'up', size: [0.05, 0.12, 0.04], x: 0.055, z: -0.06, splay: -0.15 },
    tail: { kind: 'stub', size: [0.08, 0.1, 0.06], y: 0.3 }, addons: [['blanket', {}]] }),
  Kat: Q({ scale: 0.85, legH: 0.15, legT: 0.07, body: [0.24, 0.2, 0.46], head: [0.24, 0.2, 0.2], headLift: 0.1, snout: [0.1, 0.06, 0.04], snoutColor: 's',
    ears: { kind: 'up', size: [0.07, 0.08, 0.04], x: 0.075, inner: '#ffb8a0' }, tail: { kind: 'long', size: [0.05, 0.05, 0.26], angle: 0.4, color: 'p', tip: '#c86a1e' },
    addons: [['stripes', { at: [0.4, 0.05, -0.35], color: '#c86a1e', h: 0.13, y: 0.2 }]] }),
  Wulf: Q({ scale: 1.1, legH: 0.2, legT: 0.09, body: [0.3, 0.26, 0.5], head: [0.26, 0.24, 0.22], snout: [0.13, 0.1, 0.13], snoutColor: 'p', nose: [0.06, 0.04, 0.03],
    ears: { kind: 'up', size: [0.07, 0.1, 0.04], x: 0.08, inner: 's' }, tail: { kind: 'long', size: [0.09, 0.09, 0.26], angle: -0.5, color: 'p', tip: 's' },
    addons: [['spots', { spots: [[0, 0.0, 0.0, 0.26, 0.3]], color: 's' }]] }),
  Foks: Q({ scale: 0.95, legH: 0.14, legT: 0.065, body: [0.26, 0.2, 0.42], head: [0.26, 0.2, 0.2], snout: [0.1, 0.07, 0.1], snoutColor: 'p', nose: [0.05, 0.035, 0.03],
    ears: { kind: 'up', size: [0.08, 0.11, 0.04], x: 0.085, inner: '#2a2220' }, tail: { kind: 'long', size: [0.11, 0.11, 0.28], angle: -0.2, color: 'p', tip: 's' },
    addons: [['socks', {}], ['chin', { color: 's' }]] }),
  Panduh: Q({ scale: 1.25, legH: 0.16, legT: 0.14, legColor: 's', body: [0.44, 0.36, 0.5], head: [0.32, 0.28, 0.24], snout: [0.14, 0.09, 0.05], snoutColor: 'p', nose: [0.06, 0.035, 0.03],
    eyeOpts: { color: 'w', s: 0.04, gap: 0.085, y: 0.18 }, ears: { kind: 'up', size: [0.09, 0.08, 0.05], x: 0.12, color: 's' }, tail: { kind: 'stub', size: [0.08, 0.08, 0.05] },
    addons: [['panda', {}]] }),
  Parrit: { plan: bird, scale: 0.75, legH: 0.08, legColor: '#5a5a5a', body: [0.18, 0.28, 0.18], head: [0.17, 0.16, 0.17], headSink: 0.03, headFwd: 0.0,
    beak: [0.07, 0.06, 0.06], hook: true, beakColor: '#3a3a3a', crest: 'p', wingColor: 's', tail: [0.08, 0.03, 0.26], tailUp: -0.05, tailAngle: -1.1, tailColor: '#ffd23a' },
  Ozelot: Q({ scale: 0.85, legH: 0.15, legT: 0.07, body: [0.24, 0.2, 0.46], head: [0.24, 0.2, 0.2], headLift: 0.1, snout: [0.1, 0.06, 0.04], snoutColor: '#f4e8c8',
    ears: { kind: 'up', size: [0.07, 0.08, 0.04], x: 0.075 }, tail: { kind: 'long', size: [0.05, 0.05, 0.26], angle: 0.4, color: 'p', tip: 's' },
    addons: [['spots', { spots: [[-1, 0.3, 0.3, 0.06, 0.06], [-1, -0.2, -0.2, 0.07, 0.06], [1, 0.25, -0.4, 0.06, 0.07], [1, -0.2, 0.25, 0.07, 0.06], [0, 0.4, 0.3, 0.06, 0.06], [0, -0.3, -0.4, 0.06, 0.07]] }]] }),
  Turtl: { plan: turtle, scale: 1.0 },
  Dolfin: { plan: fish, scale: 1.25, y: 0.3, body: [0.2, 0.2, 0.56], belly: 's', rostrum: [0.08, 0.06, 0.12], dorsal: [0.04, 0.14, 0.12], dorsalRot: -0.55, finColor: 'p', tailColor: 'p',
    tail: [0.28, 0.04, 0.12], pecs: [0.12, 0.03, 0.08], eyes: 'side' },
  Axolotel: { plan: axolotl, scale: 0.9 },
  Frogg: { plan: frog, scale: 0.85 },
  Goate: Q({ scale: 1.0, legH: 0.22, legT: 0.08, body: [0.3, 0.26, 0.44], head: [0.2, 0.22, 0.22], headLift: 0.12, snout: [0.12, 0.09, 0.06], snoutColor: 'p',
    ears: { kind: 'side', size: [0.08, 0.04, 0.04], color: 'p', droop: 0.35 }, tail: { kind: 'stub', size: [0.06, 0.08, 0.05], y: 0.35 },
    addons: [['hornsBack', {}], ['beard', {}]] }),
  Bea: { plan: bee, scale: 0.7 },
  'Polr Bair': Q({ scale: 1.45, legH: 0.17, legT: 0.14, body: [0.46, 0.38, 0.6], head: [0.3, 0.26, 0.24], headLift: 0.02, snout: [0.15, 0.11, 0.08], snoutColor: 'p', nose: [0.07, 0.04, 0.03],
    ears: { kind: 'up', size: [0.08, 0.07, 0.05], x: 0.11 }, tail: { kind: 'stub', size: [0.07, 0.07, 0.05] } }),
  Mushmoo: Q({ scale: 1.1, legH: 0.2, body: [0.42, 0.32, 0.56], head: [0.3, 0.26, 0.22], snout: [0.2, 0.1, 0.06], snoutColor: '#f0b8a8', nostrils: '#8a4a4a',
    ears: { kind: 'side', size: [0.09, 0.05, 0.04], color: 'p' }, tail: { kind: 'hang', size: [0.04, 0.24, 0.04], color: 'p' },
    addons: [['hornsUp', {}], ['spots', { spots: [[-1, 0.2, 0.25, 0.16, 0.12], [1, -0.1, -0.35, 0.18, 0.14]] }], ['mushrooms', {}]] }),
  Kamel: Q({ scale: 1.4, legH: 0.36, legT: 0.08, body: [0.3, 0.24, 0.48], neck: { h: 0.26, w: 0.11, tilt: 0.75 }, head: [0.14, 0.13, 0.24], headSink: 0.04,
    eyes: 'side', eyeOpts: { z: -0.1, y: 0.2 }, ears: { kind: 'up', size: [0.04, 0.05, 0.03], x: 0.045, z: -0.1 }, tail: { kind: 'hang', size: [0.04, 0.18, 0.04], color: 's' },
    addons: [['hump', {}]] }),
  Snifr: Q({ scale: 1.6, legPairs: 3, legH: 0.14, legT: 0.11, body: [0.48, 0.34, 0.66], head: [0.36, 0.24, 0.22], headLift: -0.02, snout: [0.26, 0.1, 0.14], snoutY: 0.0, snoutColor: '#f0c84a',
    nostrils: '#7a5a1a', ears: { kind: 'droop', size: [0.07, 0.12, 0.06], color: 's', z: 0.0 }, bodyColor: 's', headColor: 's', legColor: '#a8402a',
    addons: [['moss', { color: 'p' }]] }),
  Armadilo: Q({ scale: 0.85, legH: 0.08, legT: 0.07, body: [0.28, 0.2, 0.38], head: [0.16, 0.14, 0.14], headLift: 0.0, snout: [0.07, 0.06, 0.12], snoutColor: 'p',
    ears: { kind: 'up', size: [0.06, 0.09, 0.03], x: 0.055, splay: 0.3 }, tail: { kind: 'long', size: [0.05, 0.05, 0.18], angle: -0.3, color: 's' },
    addons: [['bands', { n: 3 }]] }),
  Alai: { plan: sprite, scale: 0.7 },
  'Glo Skwid': { plan: squid, scale: 1.0, mantle: [0.3, 0.42, 0.3], tips: '!#a8fff0', addons: [['glowSpots', {}]] },
  Skwid: { plan: squid, scale: 1.0, mantle: [0.3, 0.42, 0.3] },
  Codd: { plan: fish, scale: 0.8, y: 0.26, body: [0.16, 0.2, 0.42], belly: '#e8dcc0', dorsal: [0.03, 0.07, 0.16], finColor: 's', lip: '#f0e4cc', pecs: [0.06, 0.03, 0.06],
    addons: [['speckles', {}]] },
  Samon: { plan: fish, scale: 0.95, y: 0.26, body: [0.16, 0.2, 0.52], belly: '#ff9a7a', dorsal: [0.03, 0.08, 0.2], finColor: 's', tail: [0.04, 0.2, 0.14], pecs: [0.06, 0.03, 0.06] },
  Puffr: { plan: puffer, scale: 0.8 },
  'Tropi Fish': { plan: fish, scale: 0.75, y: 0.3, body: [0.12, 0.28, 0.3], dorsal: [0.03, 0.12, 0.2], anal: [0.03, 0.08, 0.14], finColor: 's', tail: [0.04, 0.22, 0.12], tailColor: 's', eyes: 'side',
    addons: [['bandsFish', { at: [0.2, -0.25] }]] },
  Batt: { plan: bat, scale: 0.75 },
  'Snoa Golem': { plan: snowGolem, scale: 1.3 },
  Stryder: { plan: strider, scale: 1.2 },
  Hogglin: Q({ scale: 1.35, legH: 0.18, legT: 0.13, body: [0.44, 0.34, 0.56], head: [0.34, 0.3, 0.3], headLift: 0.0, snout: [0.2, 0.12, 0.06], snoutColor: '#e8a890', nostrils: '#8a4a3a',
    ears: { kind: 'side', size: [0.1, 0.05, 0.05], color: 's', droop: 0.4 }, tail: { kind: 'hang', size: [0.04, 0.12, 0.04], color: 's' },
    addons: [['tusks', {}], ['mane', { spine: true, h: 0.1, len: 0.85 }]] }),
  Gast: { plan: ghast, scale: 1.6 },
  'Magmuh Cube': { plan: magmaCube, scale: 0.95, glow: '#ff8a2a' },
  Shulkr: { plan: shulker, scale: 1.0 },
  Endermite: { plan: mite, scale: 0.6 },
  'Void Wisp': { plan: wisp, scale: 1.0, glow: '#e2d0ff' },
};

// ---------- Plans for one-of-a-kind shapes ----------
function hopper(o) {
  const [bw, bh, bd] = o.body;
  const by = 0.05 + bh / 2;
  const body = { pos: [0, r3(by), 0], size: o.body };
  const [hw, hh, hd] = o.head;
  const head = { pos: [0, r3(by + bh / 2 + hh / 2 - 0.06), r3(bd / 2 - hd / 2 + 0.05)], size: o.head };
  const pivot = [0, r3(by + bh / 2 - 0.05), head.pos[2]];
  const ht = head.pos[1] + hh / 2;
  return { parts: [
    ...PAIR('foot', [0.1, 0.06, 0.2], [0.1, 0.03, 0.03], 'p', ['legL', 'legR'], [0.1, 0.06, -0.05]),
    ...PAIR('paw', [0.06, 0.08, 0.06], [0.07, 0.05, r3(bd / 2 - 0.03)], 'p', ['legR', 'legL'], [0.07, 0.1, bd / 2 - 0.03]),
    P('body', o.body, body.pos, 'p', 'body'),
    P('belly', [bw * 0.6, bh * 0.6, 0.02], [0, r3(by - 0.02), r3(bd / 2 + 0.004)], o.belly, 'body'),
    P('tail', [0.1, 0.1, 0.08], [0, r3(by + 0.02), r3(-bd / 2 - 0.02)], o.tail, 'tail', [0, by, -bd / 2]),
    P('head', o.head, head.pos, 'p', 'head', pivot),
    P('muzzle', [0.1, 0.06, 0.03], V3([0, head.pos[1] - hh * 0.22, head.pos[2] + hd / 2 + 0.01]), o.belly, 'head', pivot),
    P('nose', [0.04, 0.03, 0.02], V3([0, head.pos[1] - hh * 0.12, head.pos[2] + hd / 2 + 0.024]), '#ff9eae', 'head', pivot),
    ...eyesFront(head, { pivot, y: 0.12, gap: hw * 0.28 }),
    ...PAIR('ear', o.ears, [0.06, r3(ht + o.ears[1] / 2 - 0.03), r3(head.pos[2] - 0.03)], 'p', 'head', pivot, { rot: [-0.15, 0, -0.12] }),
    ...PAIR('earIn', [0.035, o.ears[1] * 0.7, 0.02], [0.06, r3(ht + o.ears[1] / 2 - 0.03), r3(head.pos[2] - 0.03 + 0.025)], '#ffb8c8', 'head', pivot, { rot: [-0.15, 0, -0.12] }),
  ] };
}

function turtle() {
  const parts = [
    P('plastron', [0.44, 0.06, 0.46], [0, 0.07, 0], 's', 'body'),
    P('body', [0.5, 0.14, 0.5], [0, 0.16, 0], 'p', 'body'),
    P('dome', [0.38, 0.08, 0.38], [0, 0.26, -0.01], 'p', 'body'),
    P('ridge', [0.2, 0.05, 0.22], [0, 0.31, -0.01], '#3a8a5a', 'body'),
    P('rim', [0.52, 0.04, 0.52], [0, 0.1, 0], '#3a8a5a', 'body'),
  ];
  const head = { pos: [0, 0.15, 0.3], size: [0.16, 0.13, 0.16] };
  const pivot = [0, 0.14, 0.22];
  parts.push(P('head', head.size, head.pos, '#8ad09a', 'head', pivot), ...eyesFront(head, { pivot, y: 0.12, gap: 0.045, s: 0.03 }));
  for (const [sx, sz, a] of [[-1, 1, 'legL'], [1, 1, 'legR'], [-1, -1, 'legR'], [1, -1, 'legL']]) {
    parts.push(P(`flipper${sx}${sz}`, [0.14, 0.05, 0.1], [sx * 0.26, 0.025, sz * 0.2], '#8ad09a', a, [sx * 0.2, 0.05, sz * 0.2], { rot: [0, -sx * sz * 0.5, 0] }));
  }
  parts.push(P('tail', [0.05, 0.04, 0.07], [0, 0.09, -0.27], '#8ad09a', 'tail', [0, 0.09, -0.24]));
  return { parts };
}

function axolotl() {
  const body = { pos: [0, 0.12, -0.04], size: [0.2, 0.13, 0.36] };
  const head = { pos: [0, 0.13, 0.2], size: [0.27, 0.15, 0.16] };
  const pivot = [0, 0.12, 0.12];
  const parts = [
    P('body', body.size, body.pos, 'p', 'swim', [0, 0.12, 0]),
    P('head', head.size, head.pos, 'p', 'head', pivot),
    P('tail', [0.04, 0.12, 0.24], [0, 0.13, -0.32], 'p', 'tail', [0, 0.13, -0.22]),
    P('tailFin', [0.02, 0.16, 0.18], [0, 0.13, -0.36], 's', 'tail', [0, 0.13, -0.22]),
    P('mouth', [0.1, 0.02, 0.02], [0, 0.085, 0.285], '#c8507a', 'head', pivot),
    ...eyesFront(head, { pivot, y: 0.12, gap: 0.075, s: 0.035 }),
  ];
  for (const [sx, sz, a] of [[-1, 1, 'legL'], [1, 1, 'legR'], [-1, -1, 'legR'], [1, -1, 'legL']]) {
    parts.push(P(`leg${sx}${sz}`, [0.06, 0.07, 0.06], [sx * 0.12, 0.04, -0.04 + sz * 0.11], 'p', a, [sx * 0.12, 0.07, -0.04 + sz * 0.11]));
  }
  // Three gill fronds per side, fanned out.
  for (const sx of [-1, 1]) [[0.2, 0.06, -0.5], [0.24, 0.0, 0], [0.2, -0.06, 0.5]].forEach(([y, dz, tilt], i) => {
    parts.push(P(`gill${sx < 0 ? 'L' : 'R'}${i}`, [0.035, 0.12, 0.025], V3([sx * 0.15, y, 0.2 + dz]), 's', 'head', pivot, { rot: [tilt * 0.6, 0, -sx * 0.6] }));
  });
  return { parts };
}

function frog() {
  const body = { pos: [0, 0.13, -0.05], size: [0.3, 0.16, 0.3] };
  const head = { pos: [0, 0.17, 0.13], size: [0.34, 0.14, 0.2] };
  const pivot = [0, 0.15, 0.05];
  const parts = [
    P('body', body.size, body.pos, 'p', 'body'),
    P('belly', [0.24, 0.04, 0.34], [0, 0.065, 0.02], 's', 'body'),
    P('head', head.size, head.pos, 'p', 'head', pivot),
    P('mouth', [0.26, 0.02, 0.02], [0, 0.13, 0.235], '#3a5a2a', 'head', pivot),
    ...PAIR('bulge', [0.09, 0.08, 0.09], [0.1, 0.26, 0.14], 'p', 'head', pivot),
    ...PAIR('eye', [0.045, 0.05, 0.02], [0.1, 0.27, 0.19], 'k', 'head', pivot),
    // Big folded back legs and small front legs.
    ...PAIR('thigh', [0.09, 0.1, 0.2], [0.17, 0.08, -0.1], 'p', ['legL', 'legR'], [0.17, 0.1, -0.05]),
    ...PAIR('foot', [0.11, 0.03, 0.12], [0.18, 0.015, 0.0], 'p', ['legL', 'legR'], [0.17, 0.1, -0.05]),
    ...PAIR('arm', [0.05, 0.1, 0.05], [0.11, 0.05, 0.14], 'p', ['legR', 'legL'], [0.11, 0.1, 0.14]),
  ];
  return { parts };
}

function bee() {
  const body = { pos: [0, 0.32, 0], size: [0.26, 0.24, 0.32] };
  const parts = [
    P('body', body.size, body.pos, 'p', 'body'),
    P('stripe0', [0.27, 0.25, 0.05], [0, 0.32, -0.02], 's', 'body'),
    P('stripe1', [0.27, 0.25, 0.05], [0, 0.32, -0.11], 's', 'body'),
    P('stinger', [0.04, 0.04, 0.07], [0, 0.3, -0.19], 's', 'body'),
    ...eyesFront(body, { anim: 'body', pivot: body.pos, y: 0.05, gap: 0.07, s: 0.045 }),
    ...PAIR('antenna', [0.025, 0.09, 0.025], [0.05, 0.47, 0.12], 's', 'body', null, { rot: [0.4, 0, -0.2] }),
    ...PAIR('wing', [0.14, 0.03, 0.12], [0.08, 0.455, -0.03], '!#eaf6ff', ['wingL', 'wingR'], [0.03, 0.44, -0.03], { rot: [0, 0, 0.35] }),
    ...PAIR('leg', [0.03, 0.08, 0.03], [0.06, 0.18, 0.05], 's', 'body'),
  ];
  return { parts, float: true };
}

function bat() {
  const body = { pos: [0, 0.3, 0], size: [0.16, 0.2, 0.14] };
  const head = { pos: [0, 0.46, 0.01], size: [0.17, 0.14, 0.14] };
  const pivot = [0, 0.4, 0];
  const parts = [
    P('body', body.size, body.pos, 'p', 'body'),
    P('head', head.size, head.pos, 'p', 'head', pivot),
    ...eyesFront(head, { pivot, y: 0.1, gap: 0.04, s: 0.03, color: '!#ffd84a' }),
    P('snout', [0.06, 0.04, 0.03], [0, 0.43, 0.085], 's', 'head', pivot),
    ...PAIR('ear', [0.045, 0.08, 0.03], [0.05, 0.56, 0.0], 'p', 'head', pivot, { rot: [0, 0, -0.25] }),
    ...PAIR('wing', [0.22, 0.02, 0.18], [0.17, 0.38, -0.01], 's', ['wingL', 'wingR'], [0.08, 0.34, 0], { rot: [0, 0, 0.35] }),
    ...PAIR('wingTip', [0.16, 0.02, 0.12], [0.33, 0.43, -0.03], 's', ['wingL', 'wingR'], [0.08, 0.34, 0], { rot: [0, 0, 0.15] }),
    ...PAIR('finger', [0.03, 0.03, 0.16], [0.27, 0.42, 0.01], 'p', ['wingL', 'wingR'], [0.08, 0.34, 0], { rot: [0, 0, 0.3] }),
    ...PAIR('foot', [0.03, 0.06, 0.03], [0.04, 0.18, 0], 's', 'body'),
  ];
  return { parts, float: true };
}

function sprite() {
  const head = { pos: [0, 0.52, 0], size: [0.22, 0.2, 0.2] };
  const pivot = [0, 0.42, 0];
  const parts = [
    P('body', [0.12, 0.16, 0.1], [0, 0.34, 0], 'p', 'body'),
    P('skirt', [0.15, 0.06, 0.12], [0, 0.26, 0], 's', 'body'),
    P('head', head.size, head.pos, 'p', 'head', pivot),
    P('shine', [0.1, 0.04, 0.02], [-0.04, 0.6, 0.104], 's', 'head', pivot),
    ...eyesFront(head, { pivot, y: -0.02, gap: 0.05, s: 0.04 }),
    ...PAIR('arm', [0.04, 0.12, 0.04], [0.085, 0.34, 0.0], 'p', ['armL', 'swing'], [0.085, 0.4, 0], { rot: [0, 0, -0.3] }),
    ...PAIR('wing', [0.02, 0.15, 0.1], [0.06, 0.42, -0.08], '!#e4fbff', ['wingL', 'wingR'], [0.03, 0.4, -0.05], { rot: [0, 0.6, -0.35] }),
  ];
  return { parts, float: true };
}

function puffer() {
  const body = { pos: [0, 0.32, 0], size: [0.32, 0.3, 0.32] };
  const sw = [0, 0.32, 0];
  const parts = [
    P('body', body.size, body.pos, 'p', 'swim', sw),
    P('belly', [0.3, 0.08, 0.28], [0, 0.18, 0.01], '#fff4c8', 'swim', sw),
    P('mouth', [0.08, 0.04, 0.02], [0, 0.27, 0.165], '#c87a3a', 'swim', sw),
    ...eyesFront(body, { anim: 'swim', pivot: sw, y: 0.12, gap: 0.08, s: 0.05 }),
    P('tail', [0.04, 0.12, 0.08], [0, 0.34, -0.19], 's', 'tail', [0, 0.34, -0.16]),
    ...PAIR('pec', [0.04, 0.06, 0.06], [0.17, 0.3, 0.04], 's', 'swim', sw),
  ];
  // Spike nubs on every face.
  const sp = [[0, 0.48, 0.06, [0.04, 0.06, 0.04]], [0, 0.48, -0.08, [0.04, 0.06, 0.04]], [-0.17, 0.4, -0.04, [0.06, 0.04, 0.04]], [0.17, 0.4, -0.04, [0.06, 0.04, 0.04]],
    [-0.17, 0.24, -0.1, [0.06, 0.04, 0.04]], [0.17, 0.24, -0.1, [0.06, 0.04, 0.04]], [-0.1, 0.42, 0.17, [0.04, 0.04, 0.05]], [0.1, 0.42, 0.17, [0.04, 0.04, 0.05]],
    [0, 0.16, -0.06, [0.04, 0.05, 0.04]], [0, 0.4, -0.17, [0.04, 0.04, 0.05]]];
  sp.forEach(([x, y, z, s], i) => parts.push(P(`spike${i}`, s, [x, y, z], 's', 'swim', sw)));
  return { parts, float: true };
}

function snowGolem() {
  const head = { pos: [0, 0.68, 0], size: [0.28, 0.26, 0.28] };
  const pivot = [0, 0.56, 0];
  return { parts: [
    P('base', [0.34, 0.3, 0.32], [0, 0.15, 0], 'p', 'body'),
    P('body', [0.28, 0.25, 0.26], [0, 0.41, 0], 'p', 'body'),
    P('head', head.size, head.pos, 's', 'head', pivot),
    P('stem', [0.05, 0.07, 0.05], [0, 0.83, 0], '#4a7a2a', 'head', pivot),
    ...PAIR('eye', [0.06, 0.06, 0.02], [0.065, 0.72, 0.145], '!#ffd23a', 'head', pivot),
    P('mouth', [0.16, 0.035, 0.02], [0, 0.62, 0.145], '!#ffd23a', 'head', pivot),
    P('tooth', [0.04, 0.03, 0.02], [0, 0.645, 0.145], '!#ffd23a', 'head', pivot),
    ...PAIR('arm', [0.03, 0.24, 0.03], [0.21, 0.47, 0], '#6a4a2a', ['armL', 'swing'], [0.13, 0.42, 0], { rot: [0, 0, -0.9] }),
    ...PAIR('twig', [0.025, 0.08, 0.025], [0.29, 0.56, 0], '#6a4a2a', ['armL', 'swing'], [0.13, 0.42, 0], { rot: [0, 0, 0.2] }),
    P('button0', [0.04, 0.04, 0.02], [0, 0.44, 0.13], '#3a3a42', 'body'),
    P('button1', [0.04, 0.04, 0.02], [0, 0.36, 0.13], '#3a3a42', 'body'),
  ] };
}

function strider() {
  const body = { pos: [0, 0.6, 0], size: [0.42, 0.32, 0.36] };
  const parts = [
    ...PAIR('leg', [0.08, 0.46, 0.08], [0.12, 0.23, 0], 's', ['legL', 'legR'], [0.12, 0.45, 0]),
    P('body', body.size, body.pos, 'p', 'bounce'),
    P('mouth', [0.28, 0.05, 0.02], [0, 0.52, 0.185], '#2a1010', 'bounce'),
    ...eyesFront(body, { anim: 'bounce', pivot: body.pos, y: 0.15, gap: 0.1, s: 0.05 }),
  ];
  [[-0.14, 0.12], [-0.05, 0.16], [0.05, 0.14], [0.14, 0.11], [0, 0.1]].forEach(([x, h], i) => parts.push(P(`hair${i}`, [0.035, h, 0.035], [x, r3(0.76 + h / 2 - 0.01), i === 4 ? -0.1 : 0.05], '#e8c8a0', 'tentacle', [x, 0.76, 0])));
  return { parts };
}

function ghast() {
  const body = { pos: [0, 0.72, 0], size: [0.5, 0.48, 0.5] };
  const parts = [P('body', body.size, body.pos, 'p', 'float')];
  parts.push(...eyesFront(body, { anim: 'float', pivot: body.pos, y: 0.08, gap: 0.12, s: 0.07, tall: 0.5 }));
  parts.push(...PAIR('tear', [0.035, 0.1, 0.02], [0.12, 0.69, 0.255], '#8ad0ff', 'float'));
  parts.push(P('mouth', [0.12, 0.08, 0.02], [0, 0.6, 0.255], '#5a5a62', 'float'));
  for (let i = 0; i < 9; i++) {
    const x = r3(((i % 3) - 1) * 0.15), z = r3((Math.floor(i / 3) - 1) * 0.15), h = [0.3, 0.38, 0.26, 0.36, 0.42, 0.32, 0.28, 0.34, 0.3][i];
    parts.push(P(`t${i}`, [0.06, h, 0.06], [x, r3(0.5 - h / 2), z], 's', 'tentacle', [x, 0.5, z]));
  }
  return { parts, float: true };
}

function wisp() {
  const body = { pos: [0, 0.62, 0], size: [0.3, 0.3, 0.3] };
  const parts = [
    P('body', body.size, body.pos, 'glow', 'float'),
    P('core', [0.32, 0.12, 0.32], [0, 0.62, 0], 'p', 'float'),
    ...eyesFront(body, { anim: 'float', pivot: body.pos, y: 0.1, gap: 0.07, s: 0.05 }),
    P('trail0', [0.2, 0.1, 0.2], [0, 0.44, -0.02], 'p', 'tentacle', [0, 0.48, 0]),
    P('trail1', [0.13, 0.1, 0.13], [0, 0.35, -0.05], 'glow', 'tentacle', [0, 0.48, 0]),
    P('trail2', [0.07, 0.1, 0.07], [0, 0.26, -0.08], 'p', 'tentacle', [0, 0.48, 0]),
    P('spark0', [0.06, 0.06, 0.06], [0.24, 0.72, 0], '!#ffffff', 'orbit', [0, 0.62, 0]),
    P('spark1', [0.05, 0.05, 0.05], [-0.22, 0.54, 0.06], '!#ffe8ff', 'orbit', [0, 0.62, 0]),
  ];
  return { parts, float: true, loose: ['spark0', 'spark1'] };
}

function magmaCube() {
  const body = { pos: [0, 0.21, 0], size: [0.42, 0.42, 0.42] };
  const parts = [
    P('body', body.size, body.pos, 'p', 'bounce'),
    P('core', [0.43, 0.07, 0.43], [0, 0.2, 0], 'glow', 'bounce'),
    P('layer0', [0.43, 0.035, 0.43], [0, 0.31, 0], '#3a1a0e', 'bounce'),
    P('layer1', [0.43, 0.035, 0.43], [0, 0.09, 0], '#3a1a0e', 'bounce'),
    P('crack0', [0.08, 0.03, 0.02], [-0.11, 0.35, 0.212], 'glow', 'bounce'),
    P('crack1', [0.06, 0.03, 0.02], [0.13, 0.12, 0.212], 'glow', 'bounce'),
    ...eyesFront(body, { anim: 'bounce', pivot: body.pos, y: 0.28, gap: 0.09, s: 0.07, tall: 0.6, color: '!#ffe23a' }),
  ];
  return { parts, round: 0.14 };
}

function shulker() {
  const head = { pos: [0, 0.27, 0], size: [0.22, 0.2, 0.22] };
  const lid = [0, 0.33, -0.2];
  return { parts: [
    P('base', [0.4, 0.2, 0.4], [0, 0.1, 0], 'p', 'body'),
    P('head', head.size, head.pos, 's', 'head', [0, 0.2, 0]),
    ...eyesFront(head, { pivot: [0, 0.2, 0], y: 0.0, gap: 0.05, s: 0.04 }),
    P('lid', [0.42, 0.16, 0.42], [0, 0.44, 0], 'p', 'lid', lid),
    P('lidRim', [0.36, 0.04, 0.36], [0, 0.35, 0], '#8a5a9a', 'lid', lid),
    P('lidTop', [0.24, 0.03, 0.24], [0, 0.53, 0], '#d8b0e8', 'lid', lid),
  ], round: 0.12 };
}

function mite() {
  const head = { pos: [0, 0.07, 0.15], size: [0.1, 0.09, 0.08] };
  const pivot = [0, 0.07, 0.1];
  const parts = [
    P('head', head.size, head.pos, 'p', 'head', pivot),
    ...eyesFront(head, { pivot, y: 0.08, gap: 0.025, s: 0.022, color: '!#e070ff' }),
    ...PAIR('antenna', [0.015, 0.06, 0.015], [0.025, 0.13, 0.17], 'p', 'head', pivot, { rot: [0.5, 0, -0.3] }),
  ];
  [[0.13, 0.11, 0.07, 'p'], [0.14, 0.12, 0.08, 's'], [0.12, 0.1, 0.07, 'p'], [0.09, 0.08, 0.06, 's']].forEach(([w, h, d], i) => {
    const z = 0.08 - i * 0.075;
    parts.push(P(i === 0 ? 'body' : `seg${i}`, [w, h, d + 0.01], [0, r3(h / 2 + 0.02), r3(z)], i % 2 ? 's' : 'p', 'swim', [0, 0.06, 0.12]));
  });
  for (const i of [0, 1, 2]) parts.push(...PAIR(`leg${i}`, [0.07, 0.025, 0.025], [0.08, 0.015, r3(0.08 - i * 0.075)], 'k', i % 2 ? ['legR', 'legL'] : ['legL', 'legR'], [0.06, 0.03, 0.08 - i * 0.075]));
  return { parts };
}

// ---------- Crew and other figures ----------
const HUMAN = (o = {}) => {
  const head = { pos: [0, 0.69, 0], size: [0.42, 0.38, 0.36] };
  const hp = [0, 0.5, 0];
  return { head, hp, parts: [
    ...PAIR('leg', [0.12, 0.2, 0.12], [0.08, 0.1, 0], 's', ['legL', 'legR'], [0.08, 0.2, 0]),
    P('body', [0.32, 0.3, 0.2], [0, 0.35, 0], 'p', 'body'),
    P('armL', [0.1, 0.26, 0.1], [-0.22, 0.36, 0], 'p', 'armL', [-0.22, 0.48, 0]),
    P('armR', [0.1, 0.26, 0.1], [0.22, 0.36, 0], 'p', 'swing', [0.22, 0.48, 0]),
    P('head', head.size, head.pos, '#ffd9b8', 'head', hp),
    ...eyesFront(head, { pivot: hp, y: 0.03, gap: 0.07, s: 0.05 }),
    ...PAIR('cheek', [0.06, 0.03, 0.02], [0.13, 0.62, 0.185], '#ff9eae', 'head', hp),
  ] };
};
// A pick in the right hand: a handle and a curved head of two angled slabs.
// The head lies in the swing plane (along z) and bends down at both ends.
const PICK = [
  P('handle', [0.05, 0.36, 0.05], [0.22, 0.31, 0.14], 'h', 'swing', [0.22, 0.48, 0]),
  P('pickA', [0.05, 0.06, 0.16], [0.22, 0.475, 0.21], 't', 'swing', [0.22, 0.48, 0], { rot: [0.4, 0, 0] }),
  P('pickB', [0.05, 0.06, 0.16], [0.22, 0.475, 0.07], 't', 'swing', [0.22, 0.48, 0], { rot: [-0.4, 0, 0] }),
];

function kuchu() {
  const h = HUMAN();
  const hp = h.hp, [x, y, z] = h.head.pos;
  return [...h.parts, ...PICK,
    P('hair', [0.44, 0.12, 0.38], [0, 0.86, -0.01], 'hair', 'head', hp),
    P('fringe', [0.3, 0.06, 0.04], [-0.05, 0.8, 0.18], 'hair', 'head', hp),
    P('hairBack', [0.44, 0.2, 0.06], [0, 0.74, -0.17], 'hair', 'head', hp),
  ];
}
function puchu() {
  const h = HUMAN();
  const hp = h.hp;
  return [...h.parts, ...PICK,
    P('hair', [0.44, 0.12, 0.38], [0, 0.86, -0.01], 'hair', 'head', hp),
    P('fringe', [0.36, 0.06, 0.04], [0, 0.8, 0.18], 'hair', 'head', hp),
    P('hairBack', [0.44, 0.32, 0.08], [0, 0.66, -0.17], 'hair', 'head', hp),
    ...PAIR('lock', [0.05, 0.24, 0.1], [0.22, 0.66, -0.06], 'hair', 'head', hp),
    // The bow sits on top, toward the front, so the icon camera sees it.
    P('bowL', [0.1, 0.09, 0.05], [-0.1, 0.94, 0.06], 'bow', 'head', hp, { rot: [0, 0, 0.3] }),
    P('bowR', [0.1, 0.09, 0.05], [0.04, 0.94, 0.06], 'bow', 'head', hp, { rot: [0, 0, -0.3] }),
    P('bowKnot', [0.05, 0.06, 0.06], [-0.03, 0.935, 0.065], 'bowDark', 'head', hp),
    P('skirt', [0.38, 0.1, 0.26], [0, 0.21, 0], 's', 'body'),
    P('skirtHem', [0.42, 0.04, 0.3], [0, 0.17, 0], 's', 'body'),
    ...PAIR('lash', [0.03, 0.02, 0.02], [0.105, 0.755, 0.185], 'k', 'head', hp),
  ];
}
function guard() {
  const head = { pos: [0, 0.69, 0], size: [0.38, 0.34, 0.34] };
  const hp = [0, 0.5, 0];
  return [
    ...PAIR('leg', [0.13, 0.2, 0.13], [0.09, 0.1, 0], 's', ['legL', 'legR'], [0.09, 0.2, 0]),
    P('body', [0.36, 0.3, 0.22], [0, 0.35, 0], 'p', 'body'),
    P('belt', [0.37, 0.05, 0.23], [0, 0.22, 0], '#3a2a1a', 'body'),
    ...PAIR('shoulder', [0.14, 0.08, 0.16], [0.22, 0.49, 0], 'armor', 'body'),
    P('armL', [0.1, 0.26, 0.1], [-0.24, 0.36, 0], 'p', 'armL', [-0.24, 0.48, 0]),
    P('armR', [0.1, 0.26, 0.1], [0.24, 0.36, 0], 'p', 'swing', [0.24, 0.48, 0]),
    P('shield', [0.04, 0.28, 0.22], [-0.31, 0.34, 0.04], 'armor', 'armL', [-0.24, 0.48, 0]),
    P('shieldBoss', [0.02, 0.08, 0.08], [-0.335, 0.34, 0.04], 'k', 'armL', [-0.24, 0.48, 0]),
    P('hilt', [0.045, 0.1, 0.045], [0.24, 0.22, 0.12], '#3a2a1a', 'swing', [0.24, 0.48, 0]),
    P('crossguard', [0.16, 0.045, 0.06], [0.24, 0.285, 0.12], '#f5c83a', 'swing', [0.24, 0.48, 0]),
    P('blade', [0.06, 0.34, 0.03], [0.24, 0.47, 0.12], '#e4ebf4', 'swing', [0.24, 0.48, 0]),
    P('bladeTip', [0.035, 0.06, 0.03], [0.24, 0.655, 0.12], '#e4ebf4', 'swing', [0.24, 0.48, 0]),
    P('head', head.size, head.pos, 'skin', 'head', hp),
    ...eyesFront(head, { pivot: hp, y: 0.0, gap: 0.07, s: 0.05, tall: 0.8, color: '!#ff2a2a' }),
    P('helmet', [0.42, 0.18, 0.38], [0, 0.82, 0], 'armor', 'head', hp),
    P('visor', [0.42, 0.05, 0.04], [0, 0.745, 0.18], 'armor', 'head', hp),
    P('crest', [0.05, 0.1, 0.26], [0, 0.94, -0.02], 'p', 'head', hp),
  ];
}

// The figure kinds that are not species. Glow parts have their own unlit color.
const FIGURES = {
  biped: { scale: 1.25, parts: kuchu() },
  puchu: { scale: 1.25, parts: puchu() },
  guard: { scale: 1.25, parts: guard() },
  goalem: { scale: 1.3, parts: [
    P('legL', [0.18, 0.26, 0.18], [-0.12, 0.13, 0], 'p', 'legL', [-0.12, 0.26, 0]),
    P('legR', [0.18, 0.26, 0.18], [0.12, 0.13, 0], 'p', 'legR', [0.12, 0.26, 0]),
    P('body', [0.56, 0.4, 0.3], [0, 0.46, 0], 'p', 'body'),
    P('vine', [0.58, 0.06, 0.32], [0, 0.52, 0], '#5cb85a', 'body'),
    P('vine2', [0.06, 0.16, 0.32], [-0.16, 0.42, 0], '#5cb85a', 'body'),
    P('flower', [0.07, 0.07, 0.03], [-0.16, 0.56, 0.165], '#ff4a4a', 'body'),
    // No tool: both fists smash down in turn (the left arm half a swing behind the right).
    P('armL', [0.14, 0.52, 0.14], [-0.35, 0.4, 0], 'p', 'swing', [-0.35, 0.62, 0], { phase: 0.5 }),
    P('armR', [0.14, 0.52, 0.14], [0.35, 0.4, 0], 'p', 'swing', [0.35, 0.62, 0]),
    P('head', [0.3, 0.28, 0.26], [0, 0.8, 0.02], 'p', 'head', [0, 0.66, 0]),
    P('brow', [0.3, 0.05, 0.04], [0, 0.88, 0.15], 's', 'head', [0, 0.66, 0]),
    P('nose', [0.06, 0.12, 0.06], [0, 0.76, 0.17], 's', 'head', [0, 0.66, 0]),
    ...eyesFront({ pos: [0, 0.8, 0.02], size: [0.3, 0.28, 0.26] }, { pivot: [0, 0.66, 0], y: 0.12, gap: 0.08, s: 0.05, tall: 1 }),
  ] },
  // workAt: where its work effects start (model units, before scale): the drill tip.
  cart: { scale: 1.25, workAt: [0, 0.25, 0.49], parts: [
    ...PAIR('wheelF', [0.08, 0.16, 0.16], [0.24, 0.08, 0.16], 'k', 'wheel'), ...PAIR('wheelB', [0.08, 0.16, 0.16], [0.24, 0.08, -0.16], 'k', 'wheel'),
    ...PAIR('hubF', [0.02, 0.06, 0.06], [0.285, 0.08, 0.16], 's', 'wheel'), ...PAIR('hubB', [0.02, 0.06, 0.06], [0.285, 0.08, -0.16], 's', 'wheel'),
    P('body', [0.44, 0.24, 0.5], [0, 0.25, 0], 'p', 'body'),
    P('rim', [0.52, 0.06, 0.58], [0, 0.39, 0], 's', 'body'),
    P('load', [0.38, 0.06, 0.44], [0, 0.4, 0], '#8a6440', 'body'),
    P('ore', [0.1, 0.08, 0.1], [-0.08, 0.45, -0.06], '#6ff0e6', 'body'),
    P('ore2', [0.09, 0.07, 0.09], [0.1, 0.45, 0.08], '#f5cf4a', 'body'),
    // Spins fast only while working, slowly at rest (pose.spin, see animAngle).
    P('drillA', [0.22, 0.22, 0.08], [0, 0.25, 0.29], 't', 'drillWork', [0, 0.25, 0.25]),
    P('drillB', [0.15, 0.15, 0.09], [0, 0.25, 0.37], 't', 'drillWork', [0, 0.25, 0.25]),
    P('drillC', [0.08, 0.08, 0.09], [0, 0.25, 0.44], 'tip', 'drillWork', [0, 0.25, 0.25]),
    P('lamp', [0.1, 0.08, 0.04], [0.14, 0.39, 0.3], '!#fff2a8', 'body'),
  ] },
  tnt: { scale: 1.2, parts: [
    P('legL', [0.1, 0.16, 0.1], [-0.1, 0.08, 0], 'k', 'legL', [-0.1, 0.16, 0]),
    P('legR', [0.1, 0.16, 0.1], [0.1, 0.08, 0], 'k', 'legR', [0.1, 0.16, 0]),
    P('body', [0.42, 0.42, 0.42], [0, 0.37, 0], 'p', 'bounce', null, { round: 0.1 }),
    P('band', [0.44, 0.13, 0.44], [0, 0.37, 0], 'w', 'bounce', null, { round: 0.1 }),
    // T N T in dark pixels on the band.
    P('t1a', [0.07, 0.022, 0.01], [-0.12, 0.415, 0.222], 'k', 'bounce', null, { round: 0.05 }), P('t1b', [0.022, 0.07, 0.01], [-0.12, 0.37, 0.222], 'k', 'bounce', null, { round: 0.05 }),
    P('n1', [0.022, 0.09, 0.01], [-0.03, 0.37, 0.222], 'k', 'bounce', null, { round: 0.05 }), P('n2', [0.022, 0.09, 0.01], [0.03, 0.37, 0.222], 'k', 'bounce', null, { round: 0.05 }),
    P('n3', [0.022, 0.08, 0.01], [0, 0.37, 0.222], 'k', 'bounce', null, { rot: [0, 0, 0.6], round: 0.05 }),
    P('t2a', [0.07, 0.022, 0.01], [0.12, 0.415, 0.222], 'k', 'bounce', null, { round: 0.05 }), P('t2b', [0.022, 0.07, 0.01], [0.12, 0.37, 0.222], 'k', 'bounce', null, { round: 0.05 }),
    P('fuse', [0.04, 0.12, 0.04], [0, 0.63, 0], '#5a4a3a', 'fuse', [0, 0.58, 0]),
    P('spark', [0.07, 0.07, 0.07], [0, 0.7, 0], 'glow', 'fuse', [0, 0.58, 0]),
    ...eyesFront({ pos: [0, 0.37, 0], size: [0.44, 0.42, 0.44] }, { anim: 'bounce', pivot: [0, 0.37, 0], y: 0.3, gap: 0.08, s: 0.05 }).map((e) => ({ ...e, pos: [e.pos[0], 0.505, 0.215] })),
  ] },
  // A2: the lit TNT a TNTeam drops on its target (drawn by life.js until the blast; not an icon).
  tntCharge: { scale: 1, parts: [
    P('body', [0.26, 0.26, 0.26], [0, 0.13, 0], 'p', null, null, { round: 0.1 }),
    P('band', [0.27, 0.08, 0.27], [0, 0.13, 0], 'w', null, null, { round: 0.1 }),
    P('fuse', [0.03, 0.1, 0.03], [0, 0.31, 0], '#5a4a3a', 'fuse', [0, 0.26, 0]),
    P('spark', [0.06, 0.06, 0.06], [0, 0.37, 0], 'glow', 'fuse', [0, 0.26, 0]),
  ] },
  beacon: { scale: 1.25, parts: [
    P('base', [0.5, 0.08, 0.5], [0, 0.04, 0], 's', 'body'),
    P('base2', [0.42, 0.07, 0.42], [0, 0.11, 0], 's', 'body'),
    P('core', [0.24, 0.24, 0.24], [0, 0.32, 0], 'glow', 'pulse'),
    // Glass frame: 4 posts and 2 square rings, the core shows through.
    ...PAIR('postF', [0.06, 0.38, 0.06], [0.17, 0.33, 0.17], 'p', 'body'), ...PAIR('postB', [0.06, 0.38, 0.06], [0.17, 0.33, -0.17], 'p', 'body'),
    P('ringTopF', [0.4, 0.06, 0.06], [0, 0.5, 0.17], 'p', 'body'), P('ringTopB', [0.4, 0.06, 0.06], [0, 0.5, -0.17], 'p', 'body'),
    ...PAIR('ringTopS', [0.06, 0.06, 0.4], [0.17, 0.5, 0], 'p', 'body'),
    P('ringLowF', [0.4, 0.05, 0.06], [0, 0.16, 0.17], 'p', 'body'), P('ringLowB', [0.4, 0.05, 0.06], [0, 0.16, -0.17], 'p', 'body'),
    ...PAIR('ringLowS', [0.06, 0.05, 0.4], [0.17, 0.16, 0], 'p', 'body'),
    P('beam', [0.09, 0.42, 0.09], [0, 0.64, 0], 'glow', 'pulse'),
    // A3: the work laser, from the core to the target block. Drawn only while it hits (pose.aim):
    // stretched per instance to the aim length (see ModelPool.push); never in a rest pose or icon.
    P('laser', [0.05, 0.05, 0.2], [0, 0.32, 0.1], 'glow', 'beamLen', [0, 0.32, 0]),
    // Little bee wings: it is a Bee-ken.
    ...PAIR('wing', [0.16, 0.03, 0.12], [0.26, 0.5, -0.04], '!#f4fbff', ['wingL', 'wingR'], [0.2, 0.5, -0.04], { rot: [0, 0, 0.3] }),
  ] },
  sculk: { scale: 1.25, parts: [
    P('body', [0.5, 0.32, 0.46], [0, 0.16, 0], 'p', 'pulse'),
    P('top', [0.34, 0.14, 0.32], [0, 0.37, 0], 'p', 'pulse'),
    P('rim', [0.52, 0.04, 0.48], [0, 0.3, 0], '#0e2a32', 'pulse'),
    P('spot1', [0.09, 0.09, 0.02], [-0.12, 0.17, 0.235], 'glow', 'pulse'),
    P('spot2', [0.06, 0.06, 0.02], [0.12, 0.12, 0.235], 'glow', 'pulse'),
    P('spot3', [0.02, 0.07, 0.07], [0.255, 0.16, 0.05], 'glow', 'pulse'),
    P('spot4', [0.1, 0.02, 0.1], [0.0, 0.445, 0.02], 'glow', 'pulse'),
    ...[[-0.12, 0.08, 0.2], [0.12, 0.08, 0.24], [-0.1, -0.1, 0.18], [0.11, -0.09, 0.22]].flatMap(([x, z, h], i) => [
      P(`tendril${i}`, [0.04, h, 0.04], V3([x, 0.42 + h / 2, z]), '#0e2a32', 'tentacle', [x, 0.42, z]),
      P(`tendrilTip${i}`, [0.055, 0.055, 0.055], V3([x, 0.42 + h, z]), 'glow', 'tentacle', [x, 0.42, z]),
    ]),
    // A3: two sonic rings (thin squares, 4 bars each, half a cycle apart) that travel from the body
    // front to the target block while it drains (pose.aim, pose.ringT). Hidden at rest and in icons.
    // Rest layout: a square in the x/y plane around the pivot; the travel axis is the pivot's +z.
    ...[0, 0.5].flatMap((ph, n) => {
      const r = 0.15, t = 0.025, c = [0, 0.2, 0.24], o = { phase: ph };
      return [P(`sonic${n}0`, [2 * r + t, t, t], [0, c[1] + r, c[2]], 'glow', 'ring', c, o), P(`sonic${n}1`, [2 * r + t, t, t], [0, c[1] - r, c[2]], 'glow', 'ring', c, o),
        P(`sonic${n}2`, [t, 2 * r + t, t], [r, c[1], c[2]], 'glow', 'ring', c, o), P(`sonic${n}3`, [t, 2 * r + t, t], [-r, c[1], c[2]], 'glow', 'ring', c, o)];
    }),
  ] },
  // A4: the big drill spins fast only while working (pose.spin), with ember sparks at workAt (its tip).
  bore: { scale: 1.3, workAt: [0, 0.29, 0.47], parts: [
    ...PAIR('tread', [0.12, 0.14, 0.56], [0.22, 0.07, 0], 'k', 'body'),
    ...PAIR('wheel', [0.13, 0.08, 0.08], [0.22, 0.07, 0.22], '#4a4a52', 'body'),
    P('body', [0.38, 0.3, 0.46], [0, 0.29, -0.02], 'p', 'body'),
    P('trim', [0.4, 0.04, 0.48], [0, 0.4, -0.02], '#f5c83a', 'body'),
    P('trimLow', [0.4, 0.03, 0.48], [0, 0.18, -0.02], '#f5c83a', 'body'),
    P('vent', [0.2, 0.06, 0.2], [0, 0.46, -0.08], 'glow', 'body'),
    P('window', [0.18, 0.08, 0.02], [0, 0.32, 0.215], 'glow', 'body'),
    P('drillA', [0.26, 0.26, 0.1], [0, 0.29, 0.25], 't', 'drillWork', [0, 0.29, 0.22]),
    P('drillB', [0.18, 0.18, 0.1], [0, 0.29, 0.34], 't', 'drillWork', [0, 0.29, 0.22]),
    P('drillC', [0.1, 0.1, 0.1], [0, 0.29, 0.42], 'tip', 'drillWork', [0, 0.29, 0.22]),
  ] },
  voidEngine: { scale: 1.25, float: true, parts: [
    P('core', [0.32, 0.32, 0.32], [0, 0.5, 0], 'p', 'spin', [0, 0.5, 0]),
    P('eye', [0.13, 0.13, 0.02], [0, 0.5, 0.17], 'glow', 'spin', [0, 0.5, 0]),
    P('pupil', [0.05, 0.05, 0.02], [0, 0.5, 0.18], 'k', 'spin', [0, 0.5, 0]),
    // Two square ring loops, 4 bars each, that orbit the core.
    ...[['A', 'orbit'], ['B', 'orbit2']].flatMap(([n, a]) => {
      const r = n === 'A' ? 0.3 : 0.25, t = 0.045, piv = [0, 0.5, 0];
      return n === 'A'
        ? [P(`ring${n}0`, [2 * r + t, t, t], [0, 0.5, r], 'glow', a, piv), P(`ring${n}1`, [2 * r + t, t, t], [0, 0.5, -r], 'glow', a, piv),
          P(`ring${n}2`, [t, t, 2 * r + t], [r, 0.5, 0], 'glow', a, piv), P(`ring${n}3`, [t, t, 2 * r + t], [-r, 0.5, 0], 'glow', a, piv)]
        : [P(`ring${n}0`, [2 * r + t, t, t], [0, 0.5 + r, 0], 'glow2', a, piv), P(`ring${n}1`, [2 * r + t, t, t], [0, 0.5 - r, 0], 'glow2', a, piv),
          P(`ring${n}2`, [t, 2 * r + t, t], [r, 0.5, 0], 'glow2', a, piv), P(`ring${n}3`, [t, 2 * r + t, t], [-r, 0.5, 0], 'glow2', a, piv)];
    }),
  ], loose: ['ringA0', 'ringA1', 'ringA2', 'ringA3', 'ringB0', 'ringB1', 'ringB2', 'ringB3'] },
  chest: { scale: 1.0, parts: [
    P('base', [0.5, 0.28, 0.34], [0, 0.14, 0], 'p'),
    P('band', [0.52, 0.05, 0.36], [0, 0.22, 0], 's'),
    ...PAIR('corner', [0.05, 0.28, 0.05], [0.24, 0.14, 0.16], 's'),
    P('lid', [0.52, 0.14, 0.36], [0, 0.35, 0], 'p', 'lid', [0, 0.28, -0.18]),
    P('lidTop', [0.44, 0.04, 0.28], [0, 0.43, 0], 's', 'lid', [0, 0.28, -0.18]),
    P('latch', [0.1, 0.12, 0.03], [0, 0.28, 0.185], '#f5c83a'),
    P('keyhole', [0.03, 0.04, 0.02], [0, 0.26, 0.205], 'k'),
    P('glint', [0.04, 0.03, 0.02], [0, 0.31, 0.205], 'glow'),
  ] },
  // A pixel heart: two lobes, two rows, a tip, and a shine.
  heart: { scale: 0.5, float: true, iconYaw: 0.6, parts: [
    P('lobeL', [0.16, 0.12, 0.1], [-0.1, 0.42, 0], '#ff5a8a', 'float', null, { round: 0.2 }), P('lobeR', [0.16, 0.12, 0.1], [0.1, 0.42, 0], '#ff5a8a', 'float', null, { round: 0.2 }),
    P('mid', [0.38, 0.12, 0.1], [0, 0.32, 0], '#ff5a8a', 'float', null, { round: 0.2 }),
    P('low', [0.26, 0.1, 0.1], [0, 0.22, 0], '#ff5a8a', 'float', null, { round: 0.2 }),
    P('tip', [0.12, 0.09, 0.1], [0, 0.14, 0], '#ff5a8a', 'float', null, { round: 0.2 }),
    P('shine', [0.05, 0.05, 0.02], [-0.11, 0.43, 0.055], '#ffd0e0', 'float'),
  ] },
  // A small square golden halo over a companion that the player brought to the planet.
  halo: { scale: 0.5, float: true, parts: [
    P('n', [0.5, 0.06, 0.08], [0, 0, 0.21], '!#ffd45a', 'spin', [0, 0, 0]), P('s', [0.5, 0.06, 0.08], [0, 0, -0.21], '!#ffd45a', 'spin', [0, 0, 0]),
    P('e', [0.08, 0.06, 0.5], [0.21, 0, 0], '!#ffd45a', 'spin', [0, 0, 0]), P('w', [0.08, 0.06, 0.5], [-0.21, 0, 0], '!#ffd45a', 'spin', [0, 0, 0]),
  ] },
  lantern: { scale: 0.4, float: true, parts: [P('box', [0.3, 0.36, 0.3], [0, 0.3, 0], '#ffcf6a', 'float'), P('cap', [0.34, 0.06, 0.34], [0, 0.5, 0], '#8a5a2a', 'float')] },
  // The sky birds over the planet: a small gull.
  skybird: { scale: 0.9, float: true, parts: [
    P('body', [0.2, 0.18, 0.34], [0, 0.3, 0], 'p', 'body'),
    P('head', [0.16, 0.16, 0.16], [0, 0.4, 0.18], 'p', 'head', [0, 0.36, 0.1]),
    P('beak', [0.05, 0.04, 0.07], [0, 0.39, 0.28], '#ffb02a', 'head', [0, 0.36, 0.1]),
    ...PAIR('wing', [0.3, 0.03, 0.16], [0.24, 0.34, 0], 's', ['wingL', 'wingR'], [0.1, 0.34, 0]),
    P('tail', [0.12, 0.03, 0.12], [0, 0.31, -0.2], 's', 'tail', [0, 0.3, -0.16]),
    ...eyesFront({ pos: [0, 0.4, 0.18], size: [0.16, 0.16, 0.16] }, { pivot: [0, 0.36, 0.1], y: 0.15, gap: 0.045, s: 0.03 }),
  ] },
  dragon: { scale: 2.2, float: true, parts: [
    P('body', [0.34, 0.3, 0.8], [0, 0.4, 0], 'p', 'body'),
    P('neck', [0.18, 0.18, 0.3], [0, 0.52, 0.5], 'p', 'head', [0, 0.45, 0.4]),
    P('head', [0.28, 0.24, 0.34], [0, 0.6, 0.76], 'p', 'head', [0, 0.45, 0.4]),
    P('horn', [0.04, 0.14, 0.04], [0, 0.78, 0.7], 's', 'head', [0, 0.45, 0.4]),
    P('wingL', [0.7, 0.04, 0.44], [-0.5, 0.52, 0], 's', 'wingL', [-0.16, 0.52, 0]),
    P('wingR', [0.7, 0.04, 0.44], [0.5, 0.52, 0], 's', 'wingR', [0.16, 0.52, 0]),
    P('tail', [0.12, 0.12, 0.6], [0, 0.38, -0.66], 'p', 'tail', [0, 0.38, -0.38]),
    ...eyesFront({ pos: [0, 0.6, 0.76], size: [0.28, 0.24, 0.34] }, { pivot: [0, 0.45, 0.4], y: 0.25, gap: 0.07, s: 0.05 }),
  ] },
};

// ---------- The model table ----------
// MODELS: every drawable model by name. Species models are named 'sp:<companion name>'.
export const SPECIES_MODELS = {};
for (const [name, spec] of Object.entries(SPECIES_SPECS)) {
  const res = spec.plan(spec);
  const parts = res.parts;
  for (const [addon, opt] of spec.addons || []) parts.push(...ADDONS[addon](res.ctx || {}, opt || {}));
  if (res.round) for (const p of parts) if (p.round === 0.28) p.round = res.round;
  SPECIES_MODELS[name] = { scale: spec.scale || 1, parts, glow: spec.glow || null, float: !!(res.float || spec.plan === fish || spec.plan === squid), loose: res.loose || [] };
}

export const ARCHETYPES = { ...FIGURES };
for (const [name, m] of Object.entries(SPECIES_MODELS)) ARCHETYPES['sp:' + name] = m;
export const MODELS = ARCHETYPES;
export const speciesModel = (name) => (ARCHETYPES['sp:' + name] ? 'sp:' + name : 'sp:Pug');

// Each crew kind maps to a model plus a palette.
export const CREW_LOOKS = [
  { arch: 'biped', p: '#4a8ef0', s: '#3a4a6a', t: '#c9ced6', h: '#8a6440', hair: '#6a4028' },   // kuchu (blue)
  { arch: 'goalem', p: '#d8d4cc', s: '#b06a4a' },
  { arch: 'cart', p: '#8a8f9a', s: '#5a5a63', t: '#c9ced6', tip: '#f0f4f8', k: '#2a2a2e' },
  { arch: 'tnt', p: '#e84a3c', w: '#f4f0e8', k: '#2a2a2e', glow: '#ffd23a' },
  { arch: 'beacon', p: '#8ff4ff', s: '#2a2540', glow: '#7ffcff' },
  { arch: 'sculk', p: '#1f4a56', glow: '#4af0ff' },
  { arch: 'bore', p: '#3a2e36', t: '#5a5060', tip: '#f5c83a', glow: '#ff8a3a', k: '#1a1a1e' },
  { arch: 'voidEngine', p: '#3b2a6a', glow: '#c8a8ff', glow2: '#ff8af0', w: '#ffffff', k: '#120a20' },
];
export const PUCHU_LOOK = { arch: 'puchu', p: '#ff8fb8', s: '#c85a8a', t: '#c9ced6', h: '#8a6440', hair: '#3a2418', bow: '#ff4a8a', bowDark: '#c8285a' };
// The chest guard: family color body, iron armor, red eyes. guardLook(familyColor).
// One look per family guard: Zombee, Skelly, Husker, Strai, Drownd, Piglinn, Blayz, Endrman, Voidling.
const GUARD_LOOKS = [
  ['#3a6ab0', '#7ab85a', '#9aa2ae'], ['#6a6a72', '#e8e4d8', '#b8bcc4'], ['#8a6a3a', '#c8a86a', '#c8a050'], ['#4a6a7a', '#b8d0d8', '#9ab8c8'],
  ['#2a6a6a', '#5aa8a0', '#7aa8a8'], ['#8a3a2a', '#f0a890', '#f5c83a'], ['#c8601a', '#f5c83a', '#3a3a42'], ['#2a2a32', '#3a3440', '#6a4a9a'],
  ['#3a2a6a', '#8a6ad8', '#2a2040'],
];
export const guardLook = (family) => {
  const [p, skin, armor] = GUARD_LOOKS[family] || GUARD_LOOKS[0];
  return { arch: 'guard', p, s: '#2e2e3a', armor, skin, k: '#1a1a22' };
};
// A companion's palette from its colors. variant: VARIANTS name. glow comes from the species.
export function speciesPalette(name, colors, variant) {
  const [p, s] = colors || ['#cccccc', '#999999'];
  const m = SPECIES_MODELS[name];
  return { p, s: variant === 'spotted' ? '#3a3030' : s, k: '#1e1a22', w: '#ffffff', glow: (m && m.glow) || s };
}

// ---------- Drawing ----------
const tmpM = new THREE.Matrix4(), tmpA = new THREE.Matrix4(), tmpB = new THREE.Matrix4(), tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3(), tmpR = new THREE.Vector3(), tmpE = new THREE.Euler();
const tmpColor = new THREE.Color();

// Joint angles for one part. pose: { t, walk (0..1), swing (0..1 phase, -1 = not hitting), seed,
//   work (0..1, optional): how hard the figure works now, eased by the caller (0 at rest),
//   spin (radians, optional): a work-driven rotation the caller integrates over time from work, so
//   the speed can change without a jump. Parts with 'drillWork' use it; without it they spin as 'drill'.
//   aim (Vector3, optional, same space as base): the work target point; aimed parts show only with it.
//   ringT (cycles, optional): travel phase of 'ring' parts; unset or < 0 hides them (reduce motion).
//   still (optional): no pulse on aimed parts (reduce motion). }
// A static pose (icons: swing -1, walk 0, no work) is the rest pose for every part.
function animAngle(anim, pose, part) {
  const t = pose.t + pose.seed * 7.3;
  const w = pose.walk || 0;
  switch (anim) {
    case 'legL': return [Math.sin(t * 9) * 0.6 * w, 0, 0];
    case 'legR': return [-Math.sin(t * 9) * 0.6 * w, 0, 0];
    case 'armL': return [-Math.sin(t * 9) * 0.5 * w, 0, 0];
    case 'swing': {
      const ph = part.phase || 0; // 0.5: the other arm of a pair, so the two hit in turn and swing apart in a walk
      return pose.swing >= 0 ? [-2.2 + Math.abs(Math.sin((pose.swing + ph) * Math.PI)) * 2.0, 0, 0] : [Math.sin(t * 9 + ph * 2 * Math.PI) * 0.5 * w, 0, 0];
    }
    case 'head': return [Math.sin(t * 0.9) * 0.08, Math.sin(t * 0.6) * 0.25, 0];
    case 'tail': return [0, Math.sin(t * 5) * 0.5, 0];
    case 'wingL': return [0, 0, Math.sin(t * 8) * 0.7];
    case 'wingR': return [0, 0, -Math.sin(t * 8) * 0.7];
    case 'drill': return [0, 0, t * 18];
    case 'drillWork': return [0, 0, pose.spin !== undefined ? pose.spin : t * 18];
    case 'wheel': return [t * 4 * w, 0, 0];
    case 'spin': return [0, t * 0.8, 0];
    case 'orbit': return [t * 1.5, t * 1.1, 0];
    case 'orbit2': return [0, -t * 1.3, t * 0.9];
    case 'tentacle': return [Math.sin(t * 3) * 0.3, 0, Math.cos(t * 2.5) * 0.2];
    case 'swim': return [0, Math.sin(t * 4) * 0.12, 0];
    case 'fuse': return [0, 0, Math.sin(t * 20) * 0.2];
    case 'lid': return [-Math.max(0, Math.sin(t * 0.7)) * 0.35, 0, 0];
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

// Unit rounded box: corners of radius R0. The shader moves each vertex to
// sign * (size/2 - r) + normal * r, with r = min(size) * round, so any size keeps round corners.
const R0 = 0.25;
let unitGeo = null;
const SHAPE_VERT = `float kyR = min(min(iSize.x, iSize.y), iSize.z) * iSize.w;
vec3 transformed = sign(position - normal * ${R0.toFixed(2)}) * max(iSize.xyz * 0.5 - vec3(kyR), vec3(0.0)) + normal * kyR;`;
function shaped(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 iSize;').replace('#include <begin_vertex>', SHAPE_VERT);
  };
  mat.customProgramCacheKey = () => 'kyoobShape';
  return mat;
}

// Resolved model: static part matrices, colors and flags, computed once per model.
const resolved = new Map();
const AIMED = new Set(['beamLen', 'ring']);
const BEAM_PULSE = 0.3, RING_GROW = 0.5;
const _aimInv = new THREE.Matrix4(), _aimD = new THREE.Vector3(), _aimO = new THREE.Vector3(), _aimQ = new THREE.Quaternion(), _zAxis = new THREE.Vector3(0, 0, 1);
export function resolveModel(name) {
  if (typeof name === 'object') return name;
  let r = resolved.get(name);
  if (r) return r;
  const m = ARCHETYPES[name];
  if (!m) throw new Error(`unknown model ${name}`);
  // hands: how many arms swing in turn (distinct 'swing' phases): 2 for the Goalem's fists, so each
  // one lands once per two hits. 0 for a model that does not swing.
  const hands = new Set(m.parts.filter((p) => p.anim === 'swing').map((p) => p.phase || 0)).size;
  // aim: where aimed parts start (model units, before scale): the first aimed part's pivot, or null.
  const aimed = m.parts.find((p) => AIMED.has(p.anim));
  r = { name, scale: m.scale, float: !!m.float, iconYaw: m.iconYaw || 0, workAt: m.workAt || null, hands, aim: aimed ? aimed.pivot.slice() : null, parts: m.parts.map((p) => {
    const mat = new THREE.Matrix4().makeTranslation(p.pos[0], p.pos[1], p.pos[2]);
    if (p.rot) mat.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(p.rot[0], p.rot[1], p.rot[2])));
    const fixed = p.color.startsWith('#') || p.color.startsWith('!');
    const glow = p.color.startsWith('!') || p.color.startsWith('glow');
    return { ...p, mat, glow, hex: fixed ? p.color.replace('!', '') : null, slot: fixed ? null : p.color };
  }) };
  resolved.set(name, r);
  return r;
}

// Model bounds in model units (before scale), from every part's 8 corners.
export function modelBounds(name) {
  const m = resolveModel(name), b = new THREE.Box3();
  for (const p of m.parts) for (let i = 0; i < 8; i++) {
    tmpV.set((i & 1 ? 0.5 : -0.5) * p.size[0], (i & 2 ? 0.5 : -0.5) * p.size[1], (i & 4 ? 0.5 : -0.5) * p.size[2]).applyMatrix4(p.mat);
    b.expandByPoint(tmpV);
  }
  return b;
}

// All figures of a scene: one InstancedMesh for lit parts, one for glow parts.
export class ModelPool {
  constructor(parent, capacity = 2048) {
    this.parent = parent;
    this.cap = [0, 0];
    this.n = [0, 0];
    this.meshes = [null, null];
    this.want = [capacity, Math.max(256, capacity >> 3)];
    this._alloc();
    this.color = new THREE.Color();
  }
  _alloc() {
    if (!unitGeo) unitGeo = new RoundedBoxGeometry(1, 1, 1, 2, R0);
    for (const g of [0, 1]) {
      if (this.meshes[g] && this.cap[g] >= this.want[g]) continue;
      const old = this.meshes[g];
      const cap = this.want[g];
      const geo = new THREE.BufferGeometry();
      for (const k of ['position', 'normal', 'uv']) geo.setAttribute(k, unitGeo.getAttribute(k));
      const size = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      size.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('iSize', size);
      const mat = g === 0 ? shaped(new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0 })) : shaped(new THREE.MeshBasicMaterial());
      const mesh = new THREE.InstancedMesh(geo, mat, cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, this.color || new THREE.Color());
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = g === 0;
      if (g === 0) mesh.customDepthMaterial = shaped(new THREE.MeshDepthMaterial());
      mesh.count = 0;
      mesh.name = g ? 'kyoobGlow' : 'kyoobParts';
      if (old) { this.parent.remove(old); old.geometry.dispose(); old.material.dispose(); old.dispose(); }
      this.parent.add(mesh);
      this.meshes[g] = mesh;
      this.cap[g] = cap;
    }
  }
  begin() { this.n[0] = this.n[1] = 0; }
  // model: name or resolved model. base: Matrix4 (position, orientation). palette: slot -> hex.
  // aimedOnly: push only the aimed parts (A3: drawn after the caller picked which figures get them).
  push(model, base, palette, pose, scale = 1, tint = null, aimedOnly = false) {
    const m = resolveModel(model);
    const s = m.scale * scale;
    if (s <= 1e-4) return;
    const hop = pose.hop && pose.walk ? Math.abs(Math.sin((pose.t + pose.seed * 7.3) * 6)) * 0.12 : 0;
    // Aim (A3): the target in model units, as a length and a turn of +z from the aim pivot.
    let aimLen = 0;
    if (m.aim && pose.aim) {
      _aimInv.copy(base).invert();
      _aimD.copy(pose.aim).applyMatrix4(_aimInv).divideScalar(s).sub(_aimO.fromArray(m.aim));
      aimLen = _aimD.length();
      if (aimLen > 1e-3) _aimQ.setFromUnitVectors(_zAxis, _aimD.divideScalar(aimLen));
      else aimLen = 0;
    }
    for (const part of m.parts) {
      const g = part.glow ? 1 : 0;
      if (aimedOnly && !AIMED.has(part.anim)) continue;
      if (AIMED.has(part.anim)) {
        if (!aimLen || (part.anim === 'ring' && !(pose.ringT >= 0))) continue; // hidden: no instance
        const k = this.n[g]++, mesh = this.meshes[g];
        if (k >= this.cap[g]) continue;
        this._aimed(mesh, k, part, pose, aimLen, s, base, palette, tint);
        continue;
      }
      const k = this.n[g]++, mesh = this.meshes[g];
      if (k >= this.cap[g]) continue; // grows at end(): drawn from the next frame on
      const ang = part.anim ? animAngle(part.anim, pose, part) : null;
      const off = (part.anim ? animOffset(part.anim, pose) : 0) + hop;
      tmpM.copy(part.mat);
      if (off) tmpM.elements[13] += off;
      if (ang) {
        tmpQ.setFromEuler(tmpE.set(ang[0], ang[1], ang[2]));
        const [px, py, pz] = part.pivot;
        tmpA.makeTranslation(px, py + off, pz).multiply(tmpB.makeRotationFromQuaternion(tmpQ)).multiply(tmpB.makeTranslation(-px, -py - off, -pz));
        tmpM.premultiply(tmpA);
      }
      tmpM.premultiply(tmpA.makeScale(s, s, s)).premultiply(base);
      mesh.setMatrixAt(k, tmpM);
      mesh.geometry.attributes.iSize.setXYZW(k, part.size[0], part.size[1], part.size[2], part.round);
      this._color(mesh, k, part, palette, tint);
    }
  }
  _color(mesh, k, part, palette, tint) {
    const hex = part.hex || palette[part.slot] || (part.slot === 'glow2' && palette.glow) || (part.slot === 'k' ? '#1e1a22' : part.slot === 'w' ? '#ffffff' : palette.p) || '#ffffff';
    this.color.set(hex);
    if (tint && part.slot !== 'k') this.color.lerp(tmpColor.set(tint), 0.45);
    mesh.setColorAt(k, this.color);
  }
  // One aimed part (A3), in the aim frame: pivot, then +z turned to the aim (_aimQ). 'beamLen': a box
  // from the pivot to the aim, its width pulsing unless pose.still. 'ring': its rest layout around
  // the axis, at (ringT + phase) of the way, growing as it goes and closing at both ends.
  _aimed(mesh, k, part, pose, len, s, base, palette, tint) {
    const [px, py, pz] = part.pivot;
    tmpM.makeRotationFromQuaternion(_aimQ).setPosition(px, py, pz);
    if (part.anim === 'beamLen') {
      const w = pose.still ? 1 : 1 + BEAM_PULSE * Math.sin((pose.t + pose.seed * 7.3) * 24);
      tmpM.multiply(tmpA.makeTranslation(0, 0, len / 2));
      mesh.geometry.attributes.iSize.setXYZW(k, part.size[0] * w, part.size[1] * w, len, part.round);
    } else {
      const f = ((pose.ringT + (part.phase || 0)) % 1 + 1) % 1;
      const g = (1 - RING_GROW + RING_GROW * f) * Math.min(1, f * 8, (1 - f) * 8);
      tmpM.multiply(tmpA.makeTranslation(0, 0, len * f)).multiply(tmpA.makeScale(g, g, g))
        .multiply(tmpA.makeTranslation(part.pos[0] - px, part.pos[1] - py, part.pos[2] - pz));
      mesh.geometry.attributes.iSize.setXYZW(k, part.size[0], part.size[1], part.size[2], part.round);
    }
    tmpM.premultiply(tmpA.makeScale(s, s, s)).premultiply(base);
    mesh.setMatrixAt(k, tmpM);
    this._color(mesh, k, part, palette, tint);
  }
  end() {
    for (const g of [0, 1]) if (this.n[g] > this.cap[g]) this.want[g] = Math.ceil(this.n[g] * 1.5);
    if (this.want[0] > this.cap[0] || this.want[1] > this.cap[1]) this._alloc();
    for (const g of [0, 1]) {
      const m = this.meshes[g], n = Math.min(this.n[g], this.cap[g]);
      m.count = n;
      if (!n) continue;
      for (const [attr, w] of [[m.instanceMatrix, 16], [m.instanceColor, 3], [m.geometry.attributes.iSize, 4]]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, n * w);
        attr.needsUpdate = true;
      }
    }
  }
  setVisible(v) { for (const m of this.meshes) m.visible = v; }
  get drawn() { return Math.min(this.n[0], this.cap[0]) + Math.min(this.n[1], this.cap[1]); }
}

// Build a base matrix: position p, up vector u, forward f (any; made orthogonal to u).
export function baseMatrix(out, p, u, f) {
  const up = tmpV.copy(u).normalize();
  const fw = tmpS.copy(f).addScaledVector(up, -f.dot(up));
  if (fw.lengthSq() < 1e-6) fw.set(up.y, up.z, up.x).addScaledVector(up, -0.0);
  fw.normalize();
  const rt = tmpR.crossVectors(up, fw); // scratch: no allocation per figure
  out.makeBasis(rt, up, fw);
  out.setPosition(p);
  return out;
}
