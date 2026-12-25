// Kyoob: icons as SVG. One style: a sky tile in a metal tier frame. The subject is either the
// 3D model icon of a creature or object (species, crew, chest, guard), or, for an abstract
// subject, a soft voxel cube with a big outlined pixel glyph.
import { COMPANIONS, COMPANION_COLORS, MAT_COLORS, ACH_TIERS } from './data.js';
import { CREW_LOOKS } from './models.js';

// Model icons (3D renders, from the baked atlas when present). IconStudio registers itself here,
// so toasts and badges can show the same look as Discovery. key: c<species>, w<type>, w0f, guard, pair, chest.
// variant: a VARIANTS name for a tinted companion look (golden, shadow, ...).
let modelIconFn = null;
export function setModelIcons(fn) { modelIconFn = fn; }
export function modelIcon(key, variant = null) { try { return modelIconFn ? modelIconFn(key, variant) : null; } catch { return null; } }

// 7x7 pixel glyphs. '#' = main color, '+' = light, '.' = empty.
const G = {
  // Q8: a pick like the emoji: a curved head (white) over the top right, its two points turned
  // in, and a light handle down to the bottom left. The old one, a hook on a slanted stem with
  // one point, read as "?" or "7".
  pick: ['..###..', '.#..##.', '....+##', '...+..#', '..+...#', '.+...#.', '+......'],
  block: ['.......', '.#####.', '.#+++#.', '.#+#+#.', '.#+++#.', '.#####.', '.......'],
  tap: ['..#....', '..#....', '..###..', '.######', '.######', '..####.', '..###..'],
  shard: ['...#...', '..#+#..', '.#++##.', '.#+###.', '.#+###.', '..###..', '...#...'],
  gem: ['.......', '.#####.', '#+++++#', '.#+++#.', '..#+#..', '...#...', '.......'],
  globe: ['..###..', '.#+#+#.', '#+###+#', '###+###', '#+###+#', '.#+#+#.', '..###..'],
  star: ['...#...', '...#...', '#######', '.#####.', '..###..', '.##.##.', '.#...#.'],
  crew: ['..###..', '..#+#..', '..###..', '.#####.', '#.###.#', '..#.#..', '..#.#..'],
  ghost: ['.#####.', '#+++++#', '#+#+#+#', '#+++++#', '#+++++#', '#+#+#+#', '#.#.#.#'],
  shield: ['#######', '#+++++#', '#+++++#', '#++#++#', '.#+++#.', '..#+#..', '...#...'],
  chest: ['.......', '.#####.', '#+++++#', '###+###', '#+++++#', '#+++++#', '#######'],
  potion: ['..###..', '...#...', '..#+#..', '.#+++#.', '#+#####', '#######', '.#####.'],
  paw: ['..#.#..', '#.#.#.#', '#.....#', '..###..', '.#####.', '.#####.', '..#.#..'],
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

// Tier frames: bronze, silver, gold, diamond, pink (rarest). [light, dark] for a metal gradient.
let uid = 0;
const FRAME = ['#d08a4a', '#c8d2e0', '#f5c83a', '#6ff0e6', '#ff7ab0'];
const METAL = [['#f4c08a', '#8a4a1e'], ['#ffffff', '#7a869a'], ['#fff3a0', '#c0880e'], ['#e0fffc', '#1fa8b8'], ['#ffe0f2', '#c8307a']];
const LOCKED = ['#d8dce6', '#8a90a0'];
const spark = (x, y, r, fill = '#fff') => `<path d="M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r}Z" fill="${fill}"/>`;
const star = (x, y, r, fill) => {
  let d = '';
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.45 : r; d += `${i ? 'L' : 'M'}${(x + Math.cos(a) * q).toFixed(2)} ${(y + Math.sin(a) * q).toFixed(2)}`; }
  return `<path d="${d}Z" fill="${fill}" stroke="#5a3a10" stroke-width="0.6" stroke-linejoin="round"/>`;
};
// The tile and frame that every badge shares. inner: the subject.
function tile(id, inner, tier, locked, size) {
  const [lt, dk] = locked ? LOCKED : METAL[tier];
  const deco = locked ? '' : tier >= 3
    ? `<path d="M10 41 H38 L36 46.5 H12 Z" fill="${dk}" stroke="${shade(dk, 0.6)}" stroke-width="0.8"/>${Array.from({ length: tier - 1 }, (_, i) => star(24 + (i - (tier - 2) / 2) * 7, 43.6, 2.9, '#ffe27a')).join('')}${spark(40, 8, 3.2)}`
    : tier === 2 ? spark(40, 8, 3.2) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${size}" height="${size}">
    <defs><linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${locked ? '#c8ccd8' : '#8ec9ff'}"/><stop offset="0.6" stop-color="${locked ? '#b8bcc8' : '#c9b8ff'}"/><stop offset="1" stop-color="${locked ? '#a8acb8' : '#ffd9ec'}"/></linearGradient>
    <linearGradient id="${id}f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${lt}"/><stop offset="0.5" stop-color="${shade(lt, 0.92)}"/><stop offset="1" stop-color="${dk}"/></linearGradient>
    <linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.5"/><stop offset="0.5" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <filter id="${id}x"><feColorMatrix type="matrix" values="0.2 0.2 0.2 0 0.25  0.2 0.2 0.2 0 0.26  0.2 0.2 0.2 0 0.3  0 0 0 0.85 0"/></filter></defs>
    <rect x="2" y="2" width="44" height="44" rx="11.5" fill="url(#${id}s)"/>
    ${inner}
    <rect x="2" y="2" width="44" height="20" rx="11.5" fill="url(#${id}g)"/>
    <rect x="2" y="2" width="44" height="44" rx="11.5" fill="none" stroke="url(#${id}f)" stroke-width="3.4"/>
    <rect x="3.9" y="3.9" width="40.2" height="40.2" rx="9.8" fill="none" stroke="#fff" stroke-opacity="${locked ? 0.2 : 0.45}" stroke-width="0.8"/>
    ${deco}</svg>`;
}

// A light pastel of a color, for the second glyph shade: clearly not white, clearly not the cube.
const tint = (hex) => { const n = parseInt(hex.slice(1), 16); const f = (c) => Math.round(c * 0.45 + 255 * 0.55); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };

// Badge: a soft voxel cube with a big pixel glyph (white, dark outline), or a model icon when
// opts.model is an image URL. The frame color and its stars show the tier.
export function badge(glyph, color = '#7fa8ff', size = 48, opts = {}) {
  const id = `b${++uid}`;
  const tier = Math.max(0, Math.min(4, opts.tier ?? 1));
  const locked = !!opts.locked;
  if (opts.model) {
    const img = `<image href="${opts.model}" x="4" y="${tier >= 3 && !locked ? 2 : 4}" width="40" height="40"${locked ? ` filter="url(#${id}x)"` : ''}/>`;
    return tile(id, img, tier, locked, size);
  }
  const g = G[glyph] || G.block;
  const c = locked ? '#9aa0b0' : color;
  const gc = opts.glyphColor || '#ffffff';
  const ps = 3.5, ox = 24 - 3.5 * ps, oy = 26.5 - 3.5 * ps, ol = 1.25;
  let back = '', front = '';
  g.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.') return;
    const X = ox + x * ps, Y = oy + y * ps;
    back += `<rect x="${(X - ol).toFixed(2)}" y="${(Y - ol).toFixed(2)}" width="${(ps + 2 * ol).toFixed(2)}" height="${(ps + 2 * ol).toFixed(2)}" rx="1.2"/>`;
    front += `<rect x="${(X - 0.2).toFixed(2)}" y="${(Y - 0.2).toFixed(2)}" width="${ps + 0.4}" height="${ps + 0.4}" fill="${locked ? '#eef0f4' : ch === '#' ? gc : tint(c)}"/>`;
  }));
  const cube = `<path d="M24 8.5 L40 17 L24 25.5 L8 17 Z" fill="${shade(c, 1.22)}"/>
    <path d="M8 17 L24 25.5 L24 43 L8 34.5 Z" fill="${shade(c, 0.86)}"/>
    <path d="M40 17 L24 25.5 L24 43 L40 34.5 Z" fill="${shade(c, 0.68)}"/>
    <path d="M24 8.5 L40 17 L40 34.5 L24 43 L8 34.5 L8 17 Z" fill="none" stroke="${shade(c, 0.5)}" stroke-width="1" stroke-linejoin="round" opacity="0.5"/>
    <g fill="${locked ? '#7a8090' : shade(c, 0.32)}">${back}</g><g shape-rendering="crispEdges">${front}</g>`;
  return tile(id, cube, tier, locked, size);
}

// A block as an isometric voxel with its own colors and a pixel pattern.
export function blockIcon(name, size = 48, locked = false) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${size}" height="${size}">${blockCube(name, locked, `k${++uid}`)}
    ${locked ? '<text x="24" y="33" text-anchor="middle" font-size="14" font-weight="800" fill="#fff" font-family="system-ui">?</text>' : ''}</svg>`;
}
// The block voxel itself (48 x 48 units), shared by blockIcon and the block achievements (Q8).
function blockCube(name, locked, id) {
  const [a, b] = MAT_COLORS[name] || ['#999999', '#777777'];
  const base = locked ? '#9aa0b0' : a, acc = locked ? '#8a90a0' : b;
  let dots = '';
  let seed = name.length * 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 9; k++) {
    const u = rnd(), v = rnd();
    dots += `<path d="M${24 + (u - v) * 13} ${12 + (u + v) * 6.5} l2.2 1.1 l-2.2 1.1 l-2.2 -1.1z" fill="${acc}" opacity="0.9"/>`;
  }
  return `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    <path d="M24 5 L42 14 L24 23 L6 14 Z" fill="${shade(base, 1.15)}"/>
    ${dots}
    <path d="M6 14 L24 23 L24 44 L6 35 Z" fill="${shade(base, 0.85)}"/>
    <path d="M42 14 L24 23 L24 44 L42 35 Z" fill="${shade(base, 0.68)}"/>
    <path d="M10 22 l4 2 v4 l-4 -2z M17 30 l3 1.5 v3 l-3 -1.5z M32 25 l3 -1.5 v3 l-3 1.5z M36 31 l3 -1.5 v3 l-3 1.5z" fill="${shade(acc, 0.8)}" opacity="0.8"/>
    <path d="M24 5 L42 14 L24 23 L6 14 Z" fill="url(#${id})"/>
    <path d="M24 5 L42 14 L42 35 L24 44 L6 35 L6 14 Z" fill="none" stroke="${shade(base, 0.45)}" stroke-width="1" stroke-linejoin="round" opacity="0.5"/>`;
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
  // Q8: a block achievement ("Break 1K granite blocks") shows that block's own voxel in the tile.
  if (key === 'mat') {
    const name = id.split('-').slice(1, -1).join('-');
    if (MAT_COLORS[name]) {
      const bid = `a${++uid}`;
      return tile(bid, `<g transform="translate(24 25.5) scale(0.74) translate(-24 -24.5)">${blockCube(name, locked, `${bid}k`)}</g>`, achTier(id), locked, size).replace('<svg ', `<svg data-block="${name}" `);
    }
  }
  return badge(glyph, color, size, { tier: achTier(id), locked, model: subjectModel(id) });
}

// The model icon for an achievement whose subject is a creature or an object, else null.
const CREW_IDS = ['villager', 'goalem', 'cart', 'tnt', 'beeken', 'sculk', 'bore', 'void'];
function subjectModel(id) {
  const parts = id.split('-'), key = parts[0];
  if (key === 'sp') return modelIcon(`c${parts[1]}`, parts[2] === 'gold' ? 'golden' : parts[2] === 'shadow' ? 'shadow' : null);
  if (key === 'crew') { const k = CREW_IDS.indexOf(parts[1]); return k >= 0 ? modelIcon(`w${k}`) : null; }
  if (key === 'kuchu' || id === 'villager-m') return modelIcon('w0');
  if (key === 'puchu' || id === 'villager-f') return modelIcon('w0f');
  if (key === 'kuchupuchu') return modelIcon('pair');
  if (key === 'chests') return modelIcon('chest');
  if (key === 'guards') return modelIcon('guard');
  return null;
}

const CREW_GLYPH = ['crew', 'golem', 'cart', 'tnt', 'beam', 'orb', 'drill', 'orb'];
export function crewIcon(type, size = 44, locked = false) {
  const look = CREW_LOOKS[type];
  return badge(CREW_GLYPH[type], look.p, size, { locked, tier: Math.min(4, Math.floor(type / 2)), model: modelIcon(`w${type}`) });
}

// A companion as a voxel face portrait on a sky tile.
// variant: a VARIANTS name (golden, shadow, ...) for that look's model icon.
export function companionIcon(sp, size = 44, known = true, variant = null) {
  const c = COMPANIONS[sp];
  const model = known ? modelIcon(`c${sp}`, variant && variant !== 'normal' ? variant : null) : null;
  if (model) return badge('paw', '#ec7a32', size, { tier: Math.min(4, c.rarity), model });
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
