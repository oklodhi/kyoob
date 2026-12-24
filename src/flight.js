// Kyoob: where a visiting dragon may fly (X3, design-r7 item 14). Pure: reads the world's blocks
// only, so node tests can check it on generated worlds.
import { GAME } from './content.js';
//
// The dragon flies a great circle (start direction dir, turning about axis). dragonFloor samples
// that circle and gives, per sample, the least distance from the planet center its base may have
// along that direction so that no part of its body touches a block: the highest block whose center
// lies within DRAGON_REACH (plus half a cell diagonal) of the line, plus half a cell diagonal and
// DRAGON_CLEAR. No part of the body hangs below its base (life.js draws it with its up along the
// line), so the floor keeps every part clear. Each sample takes the max of its
// neighbors too, so a point between two samples is covered.

export const DRAGON_LOW = 7.5;     // the lowest it comes over the core (blocks), where the floor allows
export const DRAGON_SCALE = 1.6;   // life.js draws the dragon model this much bigger
export const DRAGON_REACH = 3.6;   // its widest reach from its up line (wings, head, tail; flapping), in blocks
export const DRAGON_CLEAR = 0.4;   // room kept between the lowest block corner and its base
export const FLOOR_N = 256;        // samples around the circle
const FLOOR_SLOPE = 0.4;           // most the floor changes from one sample to the next (blocks)
const CELL_R = 0.87;               // half a cell's diagonal

// Solid cells outside the core (terrain, trees, structures): centers, planet space. Liquids count.
function outerCells(w) {
  const G = w.G, h = G / 2, core = GAME.planet / 2;
  const out = [];
  for (let z = 0; z < G; z++) for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const cx = x - h + 0.5, cy = y - h + 0.5, cz = z - h + 0.5;
    if (Math.max(Math.abs(cx), Math.abs(cy), Math.abs(cz)) < core) continue;
    if (w.type[x + G * (y + G * z)] !== 0) out.push(cx, cy, cz);
  }
  return Float32Array.from(out);
}

// Rotate v about unit axis k by angle a (Rodrigues), into out (plain arrays).
function turn(v, k, a, out) {
  const c = Math.cos(a), s = Math.sin(a), d = v[0] * k[0] + v[1] * k[1] + v[2] * k[2];
  out[0] = v[0] * c + (k[1] * v[2] - k[2] * v[1]) * s + k[0] * d * (1 - c);
  out[1] = v[1] * c + (k[2] * v[0] - k[0] * v[2]) * s + k[1] * d * (1 - c);
  out[2] = v[2] * c + (k[0] * v[1] - k[1] * v[0]) * s + k[2] * d * (1 - c);
  const l = Math.hypot(out[0], out[1], out[2]);
  out[0] /= l; out[1] /= l; out[2] /= l;
  return out;
}

// dir, axis: {x, y, z} (axis at right angles to dir, both unit). Returns Float32Array(FLOOR_N).
export function dragonFloor(w, dir, axis, n = FLOOR_N) {
  const cells = outerCells(w), raw = new Float32Array(n), d = [0, 0, 0];
  const v = [dir.x, dir.y, dir.z], k = [axis.x, axis.y, axis.z];
  const r2 = (DRAGON_REACH + CELL_R) ** 2;
  for (let i = 0; i < n; i++) {
    turn(v, k, (i / n) * 2 * Math.PI, d);
    let f = 0;
    for (let j = 0; j < cells.length; j += 3) {
      const x = cells[j], y = cells[j + 1], z = cells[j + 2];
      const a = x * d[0] + y * d[1] + z * d[2];
      if (a <= 0 || x * x + y * y + z * z - a * a >= r2) continue;
      if (a + CELL_R + DRAGON_CLEAR > f) f = a + CELL_R + DRAGON_CLEAR;
    }
    raw[i] = f;
  }
  const floor = new Float32Array(n);
  for (let i = 0; i < n; i++) floor[i] = Math.max(raw[(i + n - 1) % n], raw[i], raw[(i + 1) % n]);
  // Climb and come down gently: never more than FLOOR_SLOPE blocks a sample (only ever raised).
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 2 * n; i++) {
    const a = i % n, b = (i + 1) % n, c = (2 * n - i) % n, e = (2 * n - i - 1 + n) % n;
    floor[b] = Math.max(floor[b], floor[a] - FLOOR_SLOPE);
    floor[e] = Math.max(floor[e], floor[c] - FLOOR_SLOPE);
  }
  return floor;
}

// The floor at angle ang round the circle: the larger of the two samples around it.
export function floorAt(floor, ang) {
  if (!floor) return 0;
  const n = floor.length, x = (((ang / (2 * Math.PI)) % 1) + 1) % 1 * n, i = Math.floor(x) % n;
  return Math.max(floor[i], floor[(i + 1) % n]);
}
