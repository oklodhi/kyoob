// Kyoob: icons as SVG. One style: an isometric voxel badge with a pixel glyph.
import { COMPANIONS, COMPANION_COLORS } from './data.js';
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
};

const shade = (hex, k) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.max(0, Math.min(255, Math.round(c * k)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};

// Badge: an isometric cube with soft faces, the glyph on its front.
export function badge(glyph, color = '#7fa8ff', size = 48, opts = {}) {
  const g = G[glyph] || G.block;
  const c = color;
  let px = '';
  const ps = 3.2, ox = 24 - 3.5 * ps, oy = 25 - 3.5 * ps;
  g.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.') return;
    const fill = ch === '#' ? (opts.glyphColor || '#ffffff') : shade(opts.glyphColor || '#ffffff', 0.85);
    px += `<rect x="${(ox + x * ps).toFixed(1)}" y="${(oy + y * ps).toFixed(1)}" width="${ps + 0.05}" height="${ps + 0.05}" rx="0.6" fill="${fill}"/>`;
  }));
  const dim = opts.locked ? ' opacity="0.35"' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${size}" height="${size}"${dim}>

    <path d="M24 3 L43 13 L24 23 L5 13 Z" fill="${shade(c, 1.18)}"/>
    <path d="M5 13 L24 23 L24 45 L5 35 Z" fill="${shade(c, 0.82)}"/>
    <path d="M43 13 L24 23 L24 45 L43 35 Z" fill="${shade(c, 0.66)}"/>
    <path d="M24 3 L43 13 L43 35 L24 45 L5 35 L5 13 Z" fill="none" stroke="${shade(c, 0.5)}" stroke-width="1.2" stroke-linejoin="round" opacity="0.5"/>
    <g transform="translate(0,4) scale(1)">${px}</g></svg>`;
}

// Achievement icon from its id prefix.
const ACH_STYLE = {
  blocks: ['block', '#c79b63'], taps: ['tap', '#ff9eae'], shards: ['shard', '#b07aff'], gems: ['gem', '#3fd17a'],
  worlds: ['globe', '#4a8ef0'], fullClears: ['star', '#f5c83a'], crewPlaced: ['crew', '#4a8ef0'], crewLost: ['ghost', '#9aa0b8'],
  guards: ['shield', '#e8463c'], chests: ['chest', '#c8883a'], potions: ['potion', '#ff6fa8'], species: ['paw', '#ec7a32'],
  variants: ['palette', '#c87aff'], deploys: ['house', '#5cb85a'], scenes: ['spark', '#ffb02a'], quirks: ['smile', '#ffcf5a'],
  keepsakes: ['trophy', '#e8a03a'], level: ['crown', '#f5c83a'], ambientHours: ['moon', '#6a6aff'], mat: ['pick', '#8f949c'],
  crew: ['crew', '#4a8ef0'], sp: ['paw', '#ec7a32'], ev: ['spark', '#ff7ab0'], potion: ['potion', '#ff6fa8'], fam: ['globe', '#3ab8a8'],
  caves: ['cave', '#6a6a7a'], struct: ['house', '#b5654e'], complete: ['trophy', '#ffd45a'],
};
export function achievementIcon(id, size = 40) {
  const key = id.split('-')[0];
  let [glyph, color] = ACH_STYLE[key] || ['star', '#7fa8ff'];
  if (id.endsWith('-gold')) color = '#f5c83a';
  if (id.endsWith('-shadow')) color = '#6a5a8a';
  if (key === 'sp') { const sp = Number(id.split('-')[1]); const cc = COMPANION_COLORS[COMPANIONS[sp]?.name]; if (cc && !id.endsWith('-gold') && !id.endsWith('-shadow')) color = cc[0] === '#ffffff' || cc[0] === '#f4f4f4' ? cc[1] : cc[0]; }
  return badge(glyph, color, size);
}

const CREW_GLYPH = ['crew', 'golem', 'cart', 'tnt', 'beam', 'orb', 'drill', 'orb'];
export function crewIcon(type, size = 44, locked = false) {
  const look = CREW_LOOKS[type];
  return badge(CREW_GLYPH[type], look.p, size, { locked });
}

export function companionIcon(sp, size = 44, known = true) {
  const c = COMPANIONS[sp];
  const [p] = COMPANION_COLORS[c.name] || ['#cccccc'];
  if (!known) return badge('paw', '#8a8a9a', size, { locked: true });
  const glyph = { fly: 'leaf', swim: 'drill', float: 'orb', hop: 'paw', walk: 'paw' }[c.move] || 'paw';
  const col = p === '#ffffff' || p === '#f4f4f4' || p === '#f7f4ee' || p === '#f2f2f2' || p === '#f0ece4' ? '#c8c8d8' : p;
  return badge(glyph, col, size);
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
