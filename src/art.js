// Kyoob: icons as SVG. One style: an isometric voxel badge with a pixel glyph.
import { COMPANIONS, COMPANION_COLORS, MAT_COLORS, ACH_TIERS } from './data.js';
import { CREW_LOOKS } from './models.js';

// 7x7 pixel glyphs. '#' = main color, '+' = light, '.' = empty.
const G = {
  pick: ['.####..', '#..+#..', '...#...', '..#....', '.#.....', '#......', '.......'],
  block: ['.......', '.#####.', '.#+++#.', '.#+#+#.', '.#+++#.', '.#####.', '.......'],
  tap: ['..#....', '..#....', '..###..', '.######', '.######', '..####.', '..###..'],
  shard: ['...#...', '..#+#..', '.#+##.', '.##+#..', '..##...', '...#...', '.......'],
  gem: ['.......', '.#####.', '#+++++#', '.#+++#.', '..#+#..', '...#...', '.......'],
  globe: ['..###..', '.#+#+#.', '#+###+#', '###+###', '#+###+#', '.#+#+#.', '..###..'],
  star: ['...#...', '...#...', '#######', '.#####.', '..###..', '.##.##.', '.#...#.'],
  crew: ['..###..', '..#+#..', '..###..', '.#####.', '#.###.#', '..#.#..', '..#.#..'],
  ghost: ['.#####.', '#+++++#', '#+#+#+#', '#+++++#', '#+++++#', '#+#+#+#', '#.#.#.#'],
  shield: ['#######', '#+++++#', '#+++++#', '#++#++#', '.#+++#.', '..#+#..', '...#...'],
  chest: ['.......', '.#####.', '#+++++#', '###+###', '#+++++#', '#+++++#', '#######'],
  potion: ['..###..', '...#...', '..#+#..', '.#+++#.', '#+####', '#######', '.#####.'],
  paw: ['.#...#.', '.#.#.#.', '...#...', '.......', '..###..', '.#####.', '..###..'],
  palette: ['..####.', '.#+#+##', '#+++++#', '#+#+#+#', '#++++#.', '.####..', '.......'],
  house: ['...#...', '..###..', '.#####.', '#######', '.#+#+#.', '.#+#+#.', '.#####.'],
  spark: ['...#...', '.#.#.#.', '..###..', '#######', '..###..', '.#.#.#.', '...#...'],
  smile: ['.#####.', '#+++++#', '#+#+#+#', '#+++++#', '#+#+#+#', '#++#++#', '.#####.'],
  trophy: ['#######', '#+###+#', '.#####.', '..###..', '...#...', '..###..', '.#####.'],
  crown: ['#..#..#', '##.#.##', '#######', '#+#+#+#', '#######', '.......', '.......'],
  moon: ['..###..', '.##+...', '##+....', '##+....', '##+....', '.##+...', '..###..'],
  cave: ['.......', '.#####.', '##...##', '#.....#', '#.....#', '#.....#', '#######'],
  heart: ['.##.##.', '#++#++#', '#+++++#', '#+++++#', '.#+++#.', '..#+#..', '...#...'],
  flame: ['...#...', '..##...', '.#+##..', '.#++#..', '#+++##.', '#++++#.', '.####..'],
  leaf: ['....##.', '..##+#.', '.#++#..', '.#+#...', '#+#....', '##.....', '#......'],
  drill: ['.###...', '#+++#..', '#+++##.', '#+++###', '#+++##.', '#+++#..', '.###...'],
  tnt: ['...#...', '..#....', '#######', '#+#+#+#', '#######', '#+++++#', '#######'],
  beam: ['...#...', '...#...', '..#+#..', '..#+#..', '.#+++#.', '.#####.', '#######'],
  orb: ['..###..', '.#+++#.', '#+#+#+#', '#++#++#', '#+#+#+#', '.#+++#.', '..###..'],
  golem: ['.#####.', '.#+#+#.', '.##+##.', '#######', '#.###.#', '..###..', '..#.#..'],
  cart: ['.......', '#######', '#+++++#', '#+++++#', '#######', '.#...#.', '.......'],
  shovel: ['....##.', '....##.', '...#...', '..#....', '.###...', '####...', '.##....'],
  axe: ['..###..', '.####..', '.###...', '..#....', '.#.....', '#......', '.......'],
  cloud: ['.......', '..##...', '.####.#', '#######', '#######', '.#####.', '.......'],
};

const shade = (hex, k) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.max(0, Math.min(255, Math.round(c * k)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};

// Badge: a sky tile like the app icon, a soft voxel cube, a pixel glyph, and a frame
// whose color shows the tier: bronze, silver, gold, diamond, pink (rarest).
let uid = 0;
const FRAME = ['#d08a4a', '#c8d2e0', '#f5c83a', '#6ff0e6', '#ff7ab0'];
export function badge(glyph, color = '#7fa8ff', size = 48, opts = {}) {
  const id = `b${++uid}`;
  const g = G[glyph] || G.block;
  const tier = Math.max(0, Math.min(4, opts.tier ?? 1));
  const locked = !!opts.locked;
  const c = locked ? '#9aa0b0' : color;
  const gc = opts.glyphColor || '#ffffff';
  let px = '';
  const ps = 2.6, ox = 24 - 3.5 * ps, oy = 28.5 - 3.5 * ps;
  g.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.') return;
    const fill = ch === '#' ? gc : shade(gc, 0.82);
    px += `<rect x="${(ox + x * ps).toFixed(1)}" y="${(oy + y * ps).toFixed(1)}" width="${ps + 0.05}" height="${ps + 0.05}" rx="0.5" fill="${locked ? '#e8eaf0' : fill}"/>`;
  }));
  const spark = (x, y, r) => `<path d="M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r}Z" fill="#fff"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${size}" height="${size}">
    <defs><linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${locked ? '#c8ccd8' : '#8ec9ff'}"/><stop offset="0.6" stop-color="${locked ? '#b8bcc8' : '#c9b8ff'}"/><stop offset="1" stop-color="${locked ? '#a8acb8' : '#ffd9ec'}"/></linearGradient>
    <linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.55"/><stop offset="0.5" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    <rect x="1.5" y="1.5" width="45" height="45" rx="12" fill="url(#${id}s)" stroke="${locked ? '#9aa0b0' : FRAME[tier]}" stroke-width="2.6"/>
    <path d="M24 9 L39 17 L24 25 L9 17 Z" fill="${shade(c, 1.22)}"/>
    <path d="M9 17 L24 25 L24 42 L9 34 Z" fill="${shade(c, 0.86)}"/>
    <path d="M39 17 L24 25 L24 42 L39 34 Z" fill="${shade(c, 0.68)}"/>
    <path d="M24 9 L39 17 L39 34 L24 42 L9 34 L9 17 Z" fill="none" stroke="${shade(c, 0.5)}" stroke-width="1" stroke-linejoin="round" opacity="0.45"/>
    <g opacity="0.95">${px}</g>
    <rect x="1.5" y="1.5" width="45" height="22" rx="12" fill="url(#${id}g)"/>
    ${!locked && tier >= 2 ? spark(39, 9, 3) + (tier >= 3 ? spark(9, 40, 2.2) : '') : ''}</svg>`;
}

// A block as an isometric voxel with its own colors and a pixel pattern.
export function blockIcon(name, size = 48, locked = false) {
  const [a, b] = MAT_COLORS[name] || ['#999999', '#777777'];
  const base = locked ? '#9aa0b0' : a, acc = locked ? '#8a90a0' : b;
  let dots = '';
  let seed = name.length * 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 9; k++) {
    const u = rnd(), v = rnd();
    dots += `<path d="M${24 + (u - v) * 13} ${12 + (u + v) * 6.5} l2.2 1.1 l-2.2 1.1 l-2.2 -1.1z" fill="${acc}" opacity="0.9"/>`;
  }
  const id = `k${++uid}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${size}" height="${size}">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    <path d="M24 5 L42 14 L24 23 L6 14 Z" fill="${shade(base, 1.15)}"/>
    ${dots}
    <path d="M6 14 L24 23 L24 44 L6 35 Z" fill="${shade(base, 0.85)}"/>
    <path d="M42 14 L24 23 L24 44 L42 35 Z" fill="${shade(base, 0.68)}"/>
    <path d="M10 22 l4 2 v4 l-4 -2z M17 30 l3 1.5 v3 l-3 -1.5z M32 25 l3 -1.5 v3 l-3 1.5z M36 31 l3 -1.5 v3 l-3 1.5z" fill="${shade(acc, 0.8)}" opacity="0.8"/>
    <path d="M24 5 L42 14 L24 23 L6 14 Z" fill="url(#${id})"/>
    <path d="M24 5 L42 14 L42 35 L24 44 L6 35 L6 14 Z" fill="none" stroke="${shade(base, 0.45)}" stroke-width="1" stroke-linejoin="round" opacity="0.5"/>
    ${locked ? '<text x="24" y="33" text-anchor="middle" font-size="14" font-weight="800" fill="#fff" font-family="system-ui">?</text>' : ''}</svg>`;
}

// Achievement icon from its id prefix.
const ACH_STYLE = {
  blocks: ['block', '#c79b63'], taps: ['tap', '#ff9eae'], shards: ['shard', '#b07aff'], gems: ['gem', '#3fd17a'],
  worlds: ['globe', '#4a8ef0'], fullClears: ['star', '#f5c83a'], crewPlaced: ['crew', '#4a8ef0'], crewLost: ['ghost', '#9aa0b8'],
  guards: ['shield', '#e8463c'], chests: ['chest', '#c8883a'], potions: ['potion', '#ff6fa8'], species: ['paw', '#ec7a32'],
  variants: ['palette', '#c87aff'], deploys: ['house', '#5cb85a'], scenes: ['spark', '#ffb02a'], quirks: ['smile', '#ffcf5a'],
  keepsakes: ['trophy', '#e8a03a'], level: ['crown', '#f5c83a'], ambientHours: ['moon', '#6a6aff'], mat: ['pick', '#8f949c'],
  crew: ['crew', '#4a8ef0'], sp: ['paw', '#ec7a32'], ev: ['spark', '#ff7ab0'], potion: ['potion', '#ff6fa8'], fam: ['globe', '#3ab8a8'],
  caves: ['cave', '#6a6a7a'], struct: ['house', '#b5654e'], complete: ['trophy', '#ffd45a'], bfound: ['block', '#c79b63'], villager: ['crew', '#4a8ef0'],
};
function achTier(id) {
  const parts = id.split('-');
  const key = parts[0], k = Number(parts[parts.length - 1]);
  if (ACH_TIERS[key] && Number.isFinite(k)) return Math.round((k / Math.max(1, ACH_TIERS[key].length - 1)) * 4);
  if (key === 'mat') return k ? 2 : 0;
  if (key === 'bfound') return Math.min(4, Number.isFinite(k) ? k : 3);
  if (key === 'sp') { const r = COMPANIONS[Number(parts[1])]?.rarity || 0; return id.endsWith('-gold') ? 3 : id.endsWith('-shadow') ? 4 : Math.min(4, r); }
  if (key === 'ev') return id.endsWith('-all') ? 4 : 3;
  if (['complete', 'kuchu', 'puchu', 'kuchupuchu'].includes(key)) return 4;
  return 1;
}
export function achievementIcon(id, size = 40, locked = false) {
  const key = id.split('-')[0];
  let [glyph, color] = ACH_STYLE[key] || ['star', '#7fa8ff'];
  if (id.endsWith('-gold')) color = '#f5c83a';
  if (id.endsWith('-shadow')) color = '#6a5a8a';
  if (key === 'sp') { const sp = Number(id.split('-')[1]); const cc = COMPANION_COLORS[COMPANIONS[sp]?.name]; if (cc && !id.endsWith('-gold') && !id.endsWith('-shadow')) color = cc[0] === '#ffffff' || cc[0] === '#f4f4f4' ? cc[1] : cc[0]; }
  if (['kuchu', 'puchu', 'kuchupuchu'].includes(key)) { glyph = key === 'kuchu' ? 'crew' : 'heart'; color = key === 'kuchu' ? '#4a8ef0' : '#ff7ab0'; }
  return badge(glyph, color, size, { tier: achTier(id), locked });
}

const CREW_GLYPH = ['crew', 'golem', 'cart', 'tnt', 'beam', 'orb', 'drill', 'orb'];
export function crewIcon(type, size = 44, locked = false) {
  const look = CREW_LOOKS[type];
  return badge(CREW_GLYPH[type], look.p, size, { locked, tier: Math.min(4, Math.floor(type / 2)) });
}

// A companion as a voxel face portrait on a sky tile.
export function companionIcon(sp, size = 44, known = true) {
  const c = COMPANIONS[sp];
  let [p, q] = COMPANION_COLORS[c.name] || ['#cccccc', '#999999'];
  const id = `c${++uid}`;
  if (!known) { p = '#6a6e80'; q = '#5a5e70'; }
  const ears = c.move === 'hop' ? `<rect x="15" y="4" width="5" height="12" rx="2" fill="${shade(p, 0.9)}"/><rect x="28" y="4" width="5" height="12" rx="2" fill="${shade(p, 0.9)}"/>`
    : c.move === 'fly' ? `<path d="M10 26 l-6 -4 l6 -2z M38 26 l6 -4 l-6 -2z" fill="${q}"/>`
    : c.move === 'swim' ? `<path d="M24 10 l4 -5 l2 6z" fill="${q}"/>`
    : `<rect x="11" y="10" width="7" height="6" rx="2" fill="${q}"/><rect x="30" y="10" width="7" height="6" rx="2" fill="${q}"/>`;
  const face = known ? `<rect x="14" y="22" width="5" height="6" rx="1.4" fill="#1e1a22"/><rect x="29" y="22" width="5" height="6" rx="1.4" fill="#1e1a22"/>
    <rect x="15" y="22.6" width="2" height="2" fill="#fff"/><rect x="30" y="22.6" width="2" height="2" fill="#fff"/>
    <rect x="19" y="29" width="10" height="7" rx="2.5" fill="${q}"/><rect x="21.5" y="30.5" width="2" height="2" fill="${shade(q, 0.6)}"/><rect x="25" y="30.5" width="2" height="2" fill="${shade(q, 0.6)}"/>
    <rect x="11" y="29" width="4" height="2.4" rx="1.2" fill="#ff9eae" opacity="0.7"/><rect x="33" y="29" width="4" height="2.4" rx="1.2" fill="#ff9eae" opacity="0.7"/>`
    : `<text x="24" y="33" text-anchor="middle" font-size="15" font-weight="800" fill="#e8eaf0" font-family="system-ui">?</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${size}" height="${size}">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${known ? '#8ec9ff' : '#b8bcc8'}"/><stop offset="1" stop-color="${known ? '#ffd9ec' : '#a0a4b0'}"/></linearGradient></defs>
    <rect x="1.5" y="1.5" width="45" height="45" rx="12" fill="url(#${id})" stroke="${known ? FRAME[Math.min(4, c.rarity)] : '#9aa0b0'}" stroke-width="2.6"/>
    ${ears}
    <rect x="8" y="13" width="32" height="28" rx="7" fill="${p}" stroke="${shade(p, 0.7)}" stroke-width="1"/>
    <rect x="8" y="13" width="32" height="9" rx="7" fill="#fff" opacity="0.18"/>
    ${face}</svg>`;
}

export const SHARD_SVG = `<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 2 L19 9 L12 22 L5 9 Z" fill="#b07aff"/><path d="M12 2 L19 9 L12 11 Z" fill="#d9b8ff"/><path d="M5 9 L12 11 L12 22 Z" fill="#8a52e0"/></svg>`;
export const GEM_SVG = `<svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 4 H18 L22 9 L12 21 L2 9 Z" fill="#2bb866"/><path d="M6 4 H18 L22 9 H2 Z" fill="#6ff0a8"/><path d="M2 9 H22 L12 21 Z" fill="#1f9a52" opacity="0.6"/></svg>`;
export const BLOCK_SVG = `<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 2 L21 7 L12 12 L3 7 Z" fill="#9ad06a"/><path d="M3 7 L12 12 V22 L3 17 Z" fill="#9a6b47"/><path d="M21 7 L12 12 V22 L21 17 Z" fill="#7a5235"/></svg>`;
export const GEAR_SVG = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/></svg>`;

// App icon: a rounded voxel planet with a tree and a tiny house, on a dreamy sky.
export function appIconSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8ec9ff"/><stop offset="0.65" stop-color="#c9b8ff"/><stop offset="1" stop-color="#ffd9ec"/></linearGradient>
    <linearGradient id="top" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a8e07a"/><stop offset="1" stop-color="#6fbf5a"/></linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.42" r="0.55"><stop offset="0" stop-color="#fff" stop-opacity="0.55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="1024" height="1024" fill="url(#sky)"/>
  <circle cx="512" cy="450" r="420" fill="url(#glow)"/>
  <g transform="translate(512,560)">
    <path d="M0 -300 L260 -150 L0 0 L-260 -150 Z" fill="url(#top)" stroke="#5aa04a" stroke-width="10" stroke-linejoin="round"/>
    <path d="M-260 -150 L0 0 L0 300 L-260 150 Z" fill="#a8774f" stroke="#86593a" stroke-width="10" stroke-linejoin="round"/>
    <path d="M260 -150 L0 0 L0 300 L260 150 Z" fill="#86593a" stroke="#6a4630" stroke-width="10" stroke-linejoin="round"/>
    <path d="M-260 -150 L0 0 L0 40 L-260 -110 Z" fill="#7fc46a"/>
    <path d="M260 -150 L0 0 L0 40 L260 -110 Z" fill="#6aaa52"/>
    <rect x="-150" y="40" width="46" height="46" rx="10" fill="#f5cf4a" transform="skewY(30)"/>
    <rect x="80" y="-30" width="40" height="40" rx="10" fill="#6ff0e6" transform="skewY(-30)"/>
    <g transform="translate(-70,-250)"><rect x="-14" y="0" width="28" height="70" rx="8" fill="#8a6440"/><rect x="-70" y="-90" width="140" height="100" rx="34" fill="#5cb85a"/><rect x="-46" y="-130" width="92" height="70" rx="28" fill="#79cc6a"/></g>
    <g transform="translate(95,-190)"><rect x="-55" y="-40" width="110" height="80" rx="14" fill="#f2e8d8"/><path d="M-70 -36 L0 -96 L70 -36 Z" fill="#e87a5a" stroke="#c85a3a" stroke-width="8" stroke-linejoin="round"/><rect x="-14" y="0" width="28" height="40" rx="6" fill="#8a6440"/><circle cx="34" cy="-8" r="10" fill="#ffd45a"/></g>
  </g>
  <g fill="#fff" opacity="0.95"><rect x="160" y="170" width="150" height="60" rx="30"/><rect x="200" y="140" width="80" height="60" rx="30"/><rect x="720" y="240" width="140" height="54" rx="27"/></g>
</svg>`;
}
