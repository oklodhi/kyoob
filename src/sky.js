// S1 (design-r7 item 11): each planet's space sky, inferred from its own blocks. No table.
// - Sky hue: the planet's main color = the first block with a real color (HSL saturation >= 0.15)
//   among its top block, soil, stone, deep layer and liquid. A grey top (gravel, basalt) hands
//   over to the next layer: Ashlands read as magma, Gravly Hills as sculk.
// - Nebula: the color that leads the planet's look. Its land (the sky's own block) weighs by the
//   share of the surface it covers; its liquid by the share the liquid covers (liquidShare, measured
//   on the generated world), halved when it does not glow, and x(1 + 10 x MAT_GLOW) when it does
//   (a glowing sea is a light source at night: a wide lava sea may lead, water never does).
//   Both weigh by their color's saturation. Of a material's two colors the more saturated one counts.
// - dark: a planet whose seas glow (lava, toxic) has a dark sky by day too, so it uses the dark UI
//   (main.js). Its day is a dusk: white UI text must stay readable over it.
// - Lightness is clamped, saturation too: night 0.06..0.12, light day 0.58..0.74, dark day 0.16..0.30.
//   A color is never brighter (WCAG luminance) than a grey of the same lightness: HSL lightness
//   is not brightness (a yellow at 30% is twice as bright as a red at 30%), and the UI text over
//   the sky reads by luminance. Such a color gets darker, down to its band's floor (SKY_FLOOR).
import { BIOMES, FAMILIES, MAT_COLORS, MAT_GLOW, MATERIALS } from './data.js';

// Share of the planet's visible surface (solid or liquid cells next to air) that is liquid.
// Once per world (render.js setWorld), never per frame.
export function liquidShare(w) {
  const G = w.G, t = w.type, GG = G * G;
  let liq = 0, all = 0;
  for (let z = 0; z < G; z++) for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const i = x + G * y + GG * z, m = t[i];
    if (!m) continue;
    if (x === 0 || y === 0 || z === 0 || x === G - 1 || y === G - 1 || z === G - 1 || !t[i - 1] || !t[i + 1] || !t[i - G] || !t[i + G] || !t[i - GG] || !t[i + GG]) {
      all++;
      if (MATERIALS[m].liquid) liq++;
    }
  }
  return all ? liq / all : 0;
}

export function hexToHsl(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn, l = (mx + mn) / 2;
  let h = 0;
  if (c) { h = mx === r ? ((g - b) / c) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4; h *= 60; if (h < 0) h += 360; }
  return { h, s: c ? c / (1 - Math.abs(2 * l - 1)) : 0, l };
}
export function hslToHex(h, s, l) {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))).toString(16).padStart(2, '0');
  return `#${f(0)}${f(8)}${f(4)}`;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export function luminance(hex) {
  const f = (i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(1) + 0.7152 * f(3) + 0.0722 * f(5);
}
// hsl(h, s, l), darkened (not below floor) until no brighter than grey at l.
function tone(h, s, l, floor) {
  const cap = luminance(hslToHex(0, 0, l));
  if (luminance(hslToHex(h, s, l)) <= cap) return hslToHex(h, s, l);
  let lo = floor, hi = l;
  for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (luminance(hslToHex(h, s, m)) > cap) hi = m; else lo = m; }
  return hslToHex(h, s, lo);
}
const vivid = (m) => { const [a, b] = MAT_COLORS[m]; return hexToHsl(a).s >= hexToHsl(b).s ? a : b; };

export const SKY_L = { night: [0.06, 0.12], day: [0.58, 0.74], dusk: [0.16, 0.3] };
export const SKY_FLOOR = { night: 0.055, day: 0.56, dusk: 0.1 }; // a little inside the bands: 8-bit rounding

export const GLOW_WEIGHT = 10, DIM_LIQUID = 0.5;
const cache = new Map();
// biomeId, share (liquidShare of the world) -> { hue, day: [top, horizon], night: [top, horizon],
// nebula, lead ('land' or 'liquid'), stars, dark, source }
export function skyFor(biomeId, share = 0) {
  const key = `${biomeId}:${Math.round(share * 1000)}`;
  if (cache.has(key)) return cache.get(key);
  const b = BIOMES[biomeId] || BIOMES[0], f = FAMILIES[b.family];
  const source = [b.top, f.soil, f.stone, f.deep, f.liquid].find((m) => hexToHsl(MAT_COLORS[m][0]).s >= 0.15) || f.liquid;
  const { h, s: s0 } = hexToHsl(MAT_COLORS[source][0]);
  const s = clamp(s0, 0.3, 0.62);
  const glow = MAT_GLOW[f.liquid] || 0, dark = glow > 0;
  const land = vivid(source), sea = vivid(f.liquid);
  const wLand = (1 - share) * hexToHsl(land).s;
  const wSea = share * hexToHsl(sea).s * (glow > 0 ? 1 + GLOW_WEIGHT * glow : DIM_LIQUID);
  const lead = wSea > wLand ? 'liquid' : 'land';
  const D = dark ? SKY_L.dusk : SKY_L.day, N = SKY_L.night, fD = SKY_FLOOR[dark ? 'dusk' : 'day'], fN = SKY_FLOOR.night;
  const neb = hexToHsl(lead === 'liquid' ? sea : land);
  const sky = {
    hue: h, source, dark, lead, share,
    // Top: the planet's color; horizon: the same hue, lighter and hazier.
    day: [tone(h, s, D[0], fD), tone(h, s * 0.7, D[1], fD)],
    night: [tone(h, s, N[0], fN), tone(h, s * 0.8, N[1], fN)],
    nebula: hslToHex(neb.h, clamp(neb.s, 0.4, 0.8), lead === 'liquid' ? 0.55 : 0.5),
    // Stars: white, leaning a little toward the sky's hue.
    stars: hslToHex(h, 0.45, 0.88),
  };
  cache.set(key, sky);
  return sky;
}
