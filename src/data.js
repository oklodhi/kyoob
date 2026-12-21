// Kyoob: named game lists. Numbers that change balance live in content.js.

// hp = crew hits with the first tool in world 1, tier 0. Dirt is the 5-hit anchor.
// value = shard multiplier per hit point. tool = the tool class that the block needs.
const M = (name, hp, tool, value = 1, extra = {}) => ({ name, hp, tool, value, ...extra });

export const MATERIALS = [
  M('air', 0, null, 0, { air: true }),
  M('grass', 5, 'shovel'), M('dirt', 5, 'shovel'), M('sand', 4, 'shovel', 1, { falls: true }), M('gravel', 7, 'shovel', 1, { falls: true }),
  M('snow', 4, 'shovel'), M('mud', 6, 'shovel'), M('clay', 8, 'shovel'), M('moss', 5, 'shovel'),
  M('stone', 15, 'pick'), M('sandstone', 12, 'pick'), M('terracotta', 14, 'pick'),
  M('ice', 12, 'pick'), M('packed ice', 18, 'pick'), M('deepslate', 30, 'pick'), M('sculk', 26, 'pick'),
  M('coal ore', 20, 'pick', 1.4, { ore: true }), M('iron ore', 26, 'pick', 1.6, { ore: true }),
  M('gold ore', 32, 'pick', 1.8, { ore: true }), M('diamond ore', 44, 'pick', 2.2, { ore: true }),
  M('emerald', 50, 'pick', 3, { gem: true }),
  M('netherrack', 10, 'pick'), M('soul soil', 8, 'shovel'), M('blackstone', 24, 'pick'),
  M('basalt', 28, 'pick'), M('magma', 22, 'pick'), M('quartz ore', 30, 'pick', 1.8, { ore: true }),
  M('end stone', 25, 'pick'), M('purpur', 30, 'pick'), M('obsidian', 60, 'pick'),
  M('void stone', 40, 'pick'), M('void crystal', 70, 'pick', 3, { gem: true }),
  M('log', 10, 'axe'), M('planks', 8, 'axe'), M('leaves', 2, 'axe'),
  M('cobble', 18, 'pick'), M('bricks', 20, 'pick'), M('glass', 3, 'pick'),
  M('water', 2, 'shovel', 1, { liquid: true }), M('lava', 6, 'shovel', 1, { liquid: true }),
  M('toxic', 3, 'shovel', 1, { liquid: true }), M('mushroom', 4, 'axe'), M('cactus', 4, 'axe'),
  M('core', 0, null, 0, { core: true }),
];
export const MAT = Object.fromEntries(MATERIALS.map((m, i) => [m.name, i]));

// 9 families (tiers 0..8). pondBed: block under each pond. pondTop: a frozen top layer on ponds.
// Every diggable material must appear in some family (test: sim.test.js 'every material'). Biome counts: 8, 9, 11, 13, 10, 4, 5, 5, 1 = 66.
export const FAMILIES = [
  { id: 0, name: 'Greenlands', top: 'grass', soil: 'dirt', stone: 'stone', deep: 'deepslate',
    ores: ['coal ore', 'iron ore'], liquid: 'water', wood: 'planks', wall: 'cobble', guard: 'Zombee', pondBed: 'clay',
    biomes: ['Playnes', 'Medoh', 'Forrist', 'Burch Woods', 'Flowr Forrist', 'Sunflowr Playnes', 'Beech', 'Rivr'] },
  { id: 1, name: 'Wildwoods', top: 'grass', soil: 'dirt', stone: 'stone', deep: 'deepslate',
    ores: ['coal ore', 'iron ore', 'gold ore'], liquid: 'water', wood: 'planks', wall: 'cobble', guard: 'Skelly', pondBed: 'clay',
    biomes: ['Tyga', 'Old Tyga', 'Dark Forrist', 'Swomp', 'Savana', 'Windswep Hills', 'Cherri Grove', 'Stoany Shore', 'Mushrum Fields'],
    tops: { 'Swomp': 'mud', 'Mushrum Fields': 'moss', 'Stoany Shore': 'gravel' } },
  { id: 2, name: 'Sunlands', top: 'sand', soil: 'sandstone', stone: 'terracotta', deep: 'deepslate',
    ores: ['iron ore', 'gold ore'], liquid: 'water', wood: 'planks', wall: 'sandstone', guard: 'Husker',
    biomes: ['Dezert', 'Badlandz', 'Eroded Badlandz', 'Wooded Badlandz', 'Jungel', 'Bambu Jungel', 'Sparse Jungel', 'Mangrov Swomp', 'Savana Plato', 'Windswep Savana', 'Warm Oshun'],
    tops: { 'Jungel': 'grass', 'Bambu Jungel': 'grass', 'Sparse Jungel': 'grass', 'Mangrov Swomp': 'mud' } },
  { id: 3, name: 'Frostlands', top: 'snow', soil: 'dirt', stone: 'packed ice', deep: 'deepslate',
    ores: ['iron ore', 'gold ore', 'diamond ore'], liquid: 'water', wood: 'planks', wall: 'packed ice', guard: 'Strai', pondTop: 'ice',
    biomes: ['Snoay Playnes', 'Ice Spykes', 'Snoay Tyga', 'Grov', 'Snoay Slopes', 'Frozn Peeks', 'Jagd Peeks', 'Stoany Peeks', 'Frozn Rivr', 'Snoay Beech', 'Cold Oshun', 'Frozn Oshun', 'Deep Frozn Oshun'] },
  { id: 4, name: 'Deeps', top: 'sand', soil: 'gravel', stone: 'stone', deep: 'sculk',
    ores: ['iron ore', 'gold ore', 'diamond ore'], liquid: 'water', wood: 'planks', wall: 'bricks', guard: 'Drownd',
    biomes: ['Oshun', 'Deep Oshun', 'Lukwarm Oshun', 'Deep Lukwarm Oshun', 'Deep Cold Oshun', 'Dripstoan Cayvs', 'Lush Cayvs', 'Deep Dahk', 'Payle Garden', 'Gravly Hills'],
    tops: { 'Lush Cayvs': 'moss', 'Payle Garden': 'moss', 'Gravly Hills': 'gravel' } },
  { id: 5, name: 'Nethr', top: 'netherrack', soil: 'soul soil', stone: 'netherrack', deep: 'blackstone',
    ores: ['quartz ore', 'gold ore'], liquid: 'lava', wood: 'planks', wall: 'blackstone', guard: 'Piglinn',
    biomes: ['Nethr Wastes', 'Krimson Forrist', 'Warpt Forrist', 'Soal Valley'] },
  { id: 6, name: 'Ashlands', top: 'basalt', soil: 'blackstone', stone: 'basalt', deep: 'magma',
    ores: ['quartz ore', 'diamond ore'], liquid: 'lava', wood: 'planks', wall: 'blackstone', guard: 'Blayz',
    biomes: ['Basalt Deltaz', 'Bastyon Halls', 'Fortriss Ruins', 'Lava Seez', 'Ashen Peeks'] },
  { id: 7, name: 'Endlands', top: 'end stone', soil: 'end stone', stone: 'purpur', deep: 'obsidian',
    ores: ['diamond ore'], liquid: 'toxic', wood: 'planks', wall: 'purpur', guard: 'Endrman',
    biomes: ['Teh End', 'End Hylands', 'End Midlands', 'Smol End Islands', 'End Barrins'] },
  { id: 8, name: 'Void', top: 'void stone', soil: 'void stone', stone: 'obsidian', deep: 'void stone',
    ores: ['diamond ore'], liquid: 'toxic', wood: 'planks', wall: 'obsidian', guard: 'Voidling',
    biomes: ['Teh Void'], gem: 'void crystal' },
];

// Flat biome list: index = biome id.
export const BIOMES = FAMILIES.flatMap((f) => f.biomes.map((name) => ({
  name, family: f.id, top: (f.tops && f.tops[name]) || f.top,
})));

// Structure templates. Each is a box with walls, a roof and a hollow room.
// w x d footprint, h height. hollow = the room inside is air. Settlers live in hollow ones.
export const STRUCTURES = [
  { id: 'hut', w: 5, d: 5, h: 4, hollow: true, kind: 'home' },
  { id: 'house', w: 6, d: 5, h: 5, hollow: true, kind: 'home' },
  { id: 'tower', w: 3, d: 3, h: 6, hollow: true, kind: 'tower' },
  { id: 'well', w: 3, d: 3, h: 2, hollow: false, kind: 'prop' },
  { id: 'shrine', w: 3, d: 3, h: 3, hollow: false, kind: 'prop' },
];

// 42 companions. fam = families where they spawn. move = how the model moves.
const C = (name, rarity, fam, move = 'walk') => ({ name, rarity, fam, move });
export const COMPANIONS = [
  C('Pug', 0, [0, 1]), C('Cowz', 0, [0, 1]), C('Shep', 0, [0, 1, 3]), C('Chikn', 0, [0, 1, 2]),
  C('Bunee', 0, [0, 2, 3], 'hop'), C('Hors', 1, [0, 1, 2]), C('Donkee', 1, [0, 2]), C('Mewl', 2, [0, 2]),
  C('Lama', 1, [1, 2, 3]), C('Kat', 1, [0, 2]), C('Wulf', 1, [1, 3]), C('Foks', 1, [1, 3]),
  C('Panduh', 2, [2]), C('Parrit', 2, [2], 'fly'), C('Ozelot', 2, [2]), C('Turtl', 1, [2, 4]),
  C('Dolfin', 2, [4], 'swim'), C('Axolotel', 3, [4], 'swim'), C('Frogg', 1, [1, 2], 'hop'), C('Goate', 1, [3]),
  C('Bea', 0, [0, 1], 'fly'), C('Polr Bair', 2, [3]), C('Mushmoo', 3, [1]), C('Kamel', 2, [2]),
  C('Snifr', 4, [1, 4]), C('Armadilo', 2, [2]), C('Alai', 3, [4], 'fly'), C('Glo Skwid', 3, [4], 'swim'),
  C('Skwid', 0, [4], 'swim'), C('Codd', 0, [4], 'swim'), C('Samon', 0, [4], 'swim'), C('Puffr', 1, [4], 'swim'),
  C('Tropi Fish', 1, [4], 'swim'), C('Batt', 0, [4, 5], 'fly'), C('Snoa Golem', 3, [3]), C('Stryder', 2, [5, 6]),
  C('Hogglin', 2, [5, 6]), C('Gast', 3, [5, 6], 'float'), C('Magmuh Cube', 1, [5, 6], 'hop'),
  C('Shulkr', 3, [7], 'float'), C('Endermite', 1, [7, 8]), C('Void Wisp', 4, [8], 'float'),
];

// Companion buffs (round 6, Product table; doubled in B1): [type, whole percent]. Types and bands in content.js BUFFS.
// Unique amount per type; each amount inside its rarity band (test: sim.test.js).
export const COMPANION_BUFFS = {
  'Bunee': ['hitSpeed', 14], 'Chikn': ['hitSpeed', 12], 'Bea': ['hitSpeed', 10], 'Batt': ['hitSpeed', 8],
  'Cowz': ['hitPower', 14], 'Pug': ['hitPower', 12], 'Shep': ['hitPower', 10],
  'Samon': ['shards', 12], 'Codd': ['shards', 10], 'Skwid': ['shards', 8],
  'Kat': ['hitSpeed', 24], 'Foks': ['hitSpeed', 22], 'Frogg': ['hitSpeed', 20], 'Endermite': ['hitSpeed', 18],
  'Hors': ['hitPower', 24], 'Goate': ['hitPower', 22], 'Donkee': ['hitPower', 20], 'Wulf': ['hitPower', 18], 'Magmuh Cube': ['hitPower', 16],
  'Tropi Fish': ['shards', 24], 'Puffr': ['shards', 22], 'Turtl': ['shards', 20], 'Lama': ['shards', 18],
  'Ozelot': ['hitSpeed', 36], 'Parrit': ['hitSpeed', 32],
  'Polr Bair': ['hitPower', 36], 'Hogglin': ['hitPower', 34], 'Panduh': ['hitPower', 32], 'Kamel': ['hitPower', 30], 'Mewl': ['hitPower', 28],
  'Dolfin': ['shards', 36], 'Armadilo': ['shards', 32], 'Stryder': ['shards', 28],
  'Alai': ['hitSpeed', 50], 'Gast': ['hitSpeed', 40],
  'Snoa Golem': ['hitPower', 48], 'Mushmoo': ['hitPower', 42],
  'Glo Skwid': ['shards', 52], 'Axolotel': ['shards', 46], 'Shulkr': ['shards', 42],
  'Snifr': ['hitPower', 70], 'Void Wisp': ['shards', 80],
};
for (const c of COMPANIONS) c.buff = COMPANION_BUFFS[c.name] || null;

// Crew personality animations, unlocked as world end rewards. Not wearable.
export const CREW_QUIRKS = [
  ['Whistles a tune', 'Stretches after a block', 'Waves at birds', 'Naps on a ledge'],
  ['Pats flowers', 'Lifts a buddy', 'Polishes its fist', 'Gives a slow nod'],
  ['Toots its horn', 'Spins its wheels', 'Leaves a spark trail', 'Parks in a neat row'],
  ['Juggles fuses', 'Ducks before a blast', 'High-fives a kuchu', 'Counts down out loud'],
  ['Hums with light', 'Draws a smiley with its beam', 'Blinks in rhythm', 'Tracks a firefly'],
  ['Pulses with sound', 'Grows tiny sculk flowers', 'Listens to the ground', 'Hums at night'],
  ['Puffs a smoke ring', 'Glows when warm', 'Shakes off ash', 'Hums a low drone'],
  ['Folds space for a nap', 'Floats a pebble', 'Sparkles at night', 'Opens a tiny portal'],
];

// One keepsake per biome: the completionist reward at world end.
export const KEEPSAKES = BIOMES.map((b) => `${b.name} Keepsake`);

// Achievement families. The builder in sim.js expands them into single achievements.
export const ACH_TIERS = {
  blocks: [100, 1e3, 1e4, 5e4, 1e5, 5e5, 1e6, 5e6],
  taps: [10, 100, 1e3, 1e4, 5e4, 1e5],
  shards: [1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12],
  gems: [10, 100, 500, 1e3, 5e3, 1e4, 5e4],
  worlds: [1, 3, 5, 10, 20, 33, 50, 66],
  fullClears: [1, 5, 10, 25, 66],
  crewPlaced: [1, 10, 100, 500, 1e3, 5e3],
  crewLost: [1, 10, 50],
  guards: [1, 10, 50, 100],
  chests: [1, 10, 50, 100, 250],
  potions: [1, 10, 50, 100],
  species: [1, 5, 10, 20, 30, 42],
  variants: [6, 25, 50, 100, 200, 252],
  deploys: [1, 10, 50],
  scenes: [1, 5, 10, 25],
  quirks: [1, 10, 32],
  keepsakes: [1, 10, 33, 66],
  level: [5, 10, 20, 30, 40, 50],
  ambientHours: [1, 10, 100],
  materialBlocks: [100, 5000],
};

export const ACH_WORDS = {
  blocks: ['Pebble Pusher', 'Block Buster', 'Dig Deal', 'Hole Lotta Love', 'Crater Maker', 'Planet Nibbler', 'World Eater', 'The Big Dig'],
  taps: ['First Poke', 'Tap Dancer', 'Busy Fingers', 'Tap Master', 'Finger of Fate', 'The Tapper'],
  shards: ['Pocket Change', 'Shiny Bag', 'Shard Pile', 'Shard Hill', 'Shard Mountain', 'Shard Sky', 'Shard Moon', 'Shard Sun', 'Shard Galaxy', 'Shard Everything'],
  gems: ['First Sparkle', 'Gem Jar', 'Gem Chest', 'Gem Vault', 'Gem Dragon', 'Gem Hoard', 'Gem Legend'],
  worlds: ['First Steps', 'Explorer', 'Wanderer', 'Voyager', 'Pathfinder', 'Halfway Home', 'Star Hopper', 'End of Time'],
  fullClears: ['Clean Plate', 'Tidy Miner', 'Spotless', 'Perfectionist', 'Nothing Left'],
  crewPlaced: ['Hello Friend', 'Small Team', 'Big Team', 'Crew Town', 'Crew City', 'Crew Nation'],
  crewLost: ['Ouch', 'Brave Crew', 'Heroes Remembered'],
  guards: ['Shoo!', 'Guard Breaker', 'Night Watch', 'Chest Keeper'],
  chests: ['Treasure!', 'Chest Hunter', 'Loot Goblin', 'Pirate Heart', 'Chest Whisperer'],
  potions: ['First Sip', 'Bubbly', 'Potion Pro', 'Brew Legend'],
  species: ['New Friend', 'Little Zoo', 'Big Zoo', 'Wild Heart', 'Beast Book', 'Every Creature'],
  variants: ['Spot the Difference', 'Color Collector', 'Look Hunter', 'Rainbow Keeper', 'Shade Seeker', 'Every Look'],
  deploys: ['Come Say Hi', 'Planet Pals', 'Party Planet'],
  scenes: ['Something Rare', 'Lucky Witness', 'Storybook', 'Every Moment'],
  quirks: ['Little Habits', 'Big Personalities', 'Everyone Is Unique'],
  keepsakes: ['Souvenir', 'Shelf of Memories', 'Museum Wing', 'Keeper of Worlds'],
  level: ['Rising Star', 'Seasoned', 'Veteran', 'Elder', 'Sage', 'Legend'],
  ambientHours: ['Quiet Hour', 'Long Gaze', 'Planet Watcher'],
};

// ---------- Visual content ----------

// Block colors: [base, accent]. glow > 0 makes a block shine at night.
export const MAT_COLORS = {
  grass: ['#7fc46a', '#6aaa52'], dirt: ['#9a6b47', '#86593a'], sand: ['#ead9a0', '#dcc888'], gravel: ['#9b9590', '#85807b'],
  snow: ['#eaf2fc', '#c8d8ee'], mud: ['#5e4a3c', '#4e3d31'], clay: ['#a8adc0', '#9499ac'], moss: ['#5f9a4a', '#4f863d'],
  stone: ['#8f949c', '#7d828a'], sandstone: ['#dcc38a', '#c9ae73'], terracotta: ['#c27a52', '#a8653f'],
  ice: ['#a9d8ff', '#8cc4f2'], 'packed ice': ['#8fbbe8', '#79a6d6'], deepslate: ['#4b4e57', '#3f424a'], sculk: ['#1f3a44', '#15303a'],
  'coal ore': ['#8f949c', '#2b2b2e'], 'iron ore': ['#8f949c', '#d8a888'], 'gold ore': ['#8f949c', '#f5cf4a'],
  'diamond ore': ['#7d828a', '#6ff0e6'], emerald: ['#3fd17a', '#2bb866'],
  netherrack: ['#8a3a3a', '#743030'], 'soul soil': ['#5a4638', '#4a392d'], blackstone: ['#2e2a33', '#25212a'],
  basalt: ['#5a5a63', '#4a4a52'], magma: ['#9a3b1e', '#ff8a2a'], 'quartz ore': ['#8a3a3a', '#f3ece4'],
  'end stone': ['#e8e6b0', '#d6d49a'], purpur: ['#b88ac7', '#a477b4'], obsidian: ['#2a1f3d', '#3a2b55'],
  'void stone': ['#2b2440', '#3b3258'], 'void crystal': ['#b48cff', '#e1d0ff'],
  log: ['#8a6440', '#6f4f31'], planks: ['#c79b63', '#b3874f'], leaves: ['#5cb85a', '#4aa448'], cobble: ['#8e8e93', '#77777d'],
  bricks: ['#b5654e', '#9c5240'], glass: ['#cfeaff', '#b8dcf7'], water: ['#4aa6dc', '#3d92c8'], lava: ['#ff7a1a', '#ffb347'],
  toxic: ['#7dff6a', '#55e04a'], mushroom: ['#d9534f', '#f2efe8'], cactus: ['#4f9a4a', '#6fc06a'], core: ['#ffd27a', '#ffb347'],
};
export const MAT_GLOW = { 'diamond ore': 0.35, emerald: 0.3, 'void crystal': 0.7, magma: 0.6, lava: 1.0, toxic: 0.6, 'quartz ore': 0.15, core: 1 };

// Sky gradients per family: [day top, day horizon, night top, night horizon].
export const SKIES = [
  ['#7cbcff', '#ffe3f0', '#2a2a6a', '#6a4a8a'], ['#7ab8ef', '#fde3c8', '#24305e', '#5a4a7a'],
  ['#8ecbff', '#ffe2b0', '#2a2658', '#6a4a72'], ['#5f9ae8', '#c8dcf8', '#1e2c5a', '#4a6a8a'],
  ['#5fb2e8', '#c9f0ff', '#14305a', '#2a6a8a'], ['#3a1414', '#c25a3a', '#1a0606', '#5a1a14'],
  ['#2a2226', '#8a5a4a', '#120c0e', '#4a2a24'], ['#1a1430', '#6a4a8a', '#0a0818', '#3a2a5a'],
  ['#0a0614', '#3a2a5a', '#04020a', '#241a3a'],
];

// Companion colors by name: [primary, secondary].
export const COMPANION_COLORS = {
  Pug: ['#f5a7b8', '#e8869c'], Cowz: ['#f2f2f2', '#3a3030'], Shep: ['#f7f4ee', '#e8d9c8'], Chikn: ['#ffffff', '#e8463c'],
  Bunee: ['#b98b62', '#f4e6d4'], Hors: ['#9a6a42', '#3d2a1c'], Donkee: ['#8f8a84', '#5c5853'], Mewl: ['#6e4f36', '#3a2a1e'],
  Lama: ['#e9dcc2', '#c84e4e'], Kat: ['#f0a04a', '#fff3e0'], Wulf: ['#d8d8d8', '#8a8a8a'], Foks: ['#ec7a32', '#ffffff'],
  Panduh: ['#ffffff', '#2a2a2a'], Parrit: ['#e8363c', '#3a8cff'], Ozelot: ['#e8c25a', '#6a4a22'], Turtl: ['#4aa86a', '#c8b48a'],
  Dolfin: ['#8fa6c0', '#dfe8f0'], Axolotel: ['#ffb3d1', '#ff6fa8'], Frogg: ['#7ab85a', '#e8d27a'], Goate: ['#f0ece4', '#a8a092'],
  Bea: ['#ffd23a', '#2a2a2a'], 'Polr Bair': ['#ffffff', '#e8e8f0'], Mushmoo: ['#d9534f', '#f2efe8'], Kamel: ['#d9b27a', '#b58a52'],
  Snifr: ['#5a8a4a', '#e85a3a'], Armadilo: ['#c48a7a', '#8a5a4a'], Alai: ['#7ad8ff', '#ffffff'], 'Glo Skwid': ['#3ad8c8', '#a8fff0'],
  Skwid: ['#2a4a6a', '#5a7aa0'], Codd: ['#b8a07a', '#8a7454'], Samon: ['#c84a3a', '#5a7a5a'], Puffr: ['#f5d23a', '#c8a020'],
  'Tropi Fish': ['#ff8a3a', '#3ad8ff'], Batt: ['#4a3a2a', '#2a2018'], 'Snoa Golem': ['#ffffff', '#ff9a3a'], Stryder: ['#a83a3a', '#5a2a2a'],
  Hogglin: ['#c88a6a', '#8a5a3a'], Gast: ['#f4f4f4', '#d8d8d8'], 'Magmuh Cube': ['#5a2a14', '#ff8a2a'], Shulkr: ['#b88ac7', '#f2e8a8'],
  Endermite: ['#3a2a4a', '#8a6aba'], 'Void Wisp': ['#b48cff', '#ffffff'],
};

// Look tints: multiply (normal = none). golden and ember also glow.
export const VARIANT_TINTS = {
  normal: null, spotted: null, frost: '#cfe8ff', ember: '#ff9a5a', golden: '#ffd45a', shadow: '#6a5a8a',
};

// Weather per family: [kind, weight]. Each world rolls weather every 5 minutes.
export const WEATHER = [
  [['clear', 5], ['rain', 2], ['petals', 2]], [['clear', 4], ['rain', 3], ['fireflies', 2]],
  [['clear', 6], ['dust', 2], ['rain', 1]], [['clear', 3], ['snow', 5]], [['clear', 4], ['bubbles', 3], ['rain', 2]],
  [['clear', 3], ['embers', 4], ['ash', 2]], [['clear', 2], ['ash', 4], ['embers', 2]], [['clear', 4], ['motes', 4]],
  [['motes', 3], ['starfall', 2], ['clear', 2]],
];

// Cloud tint per family: [day, night]. Hot and far worlds get smoke, mist and void haze.
export const CLOUD_TINTS = [
  ['#ffffff', '#b0a8e0'], ['#ffffff', '#b0a8e0'], ['#fff8ee', '#b8a8d8'], ['#f4f8ff', '#a8b8e8'], ['#f0fbff', '#98b8d8'],
  ['#c89a9a', '#7a4a5a'], ['#9a9098', '#5a4a52'], ['#d8c8f0', '#7a68a8'], ['#5a4a8a', '#3a2a6a'],
];
