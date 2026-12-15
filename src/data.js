// Kyoob: named game lists. Numbers that change balance live in content.js.

// hp = crew hits with the first tool in world 1, tier 0. Dirt is the 5-hit anchor.
// value = shard multiplier per hit point. tool = the tool class that the block needs.
const M = (name, hp, tool, value = 1, extra = {}) => ({ name, hp, tool, value, ...extra });

export const MATERIALS = [
  M('air', 0, null, 0, { air: true }),
  M('grass', 5, 'shovel'), M('dirt', 5, 'shovel'), M('sand', 4, 'shovel'), M('gravel', 7, 'shovel'),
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
  M('toxic', 3, 'shovel', 1, { liquid: true }), M('mushroom', 4, 'axe'),
  M('core', 0, null, 0, { core: true }),
];
export const MAT = Object.fromEntries(MATERIALS.map((m, i) => [m.name, i]));

// 9 families (tiers 0..8). Biome counts: 8, 9, 11, 13, 10, 4, 5, 5, 1 = 66.
export const FAMILIES = [
  { id: 0, name: 'Greenlands', top: 'grass', soil: 'dirt', stone: 'stone', deep: 'deepslate',
    ores: ['coal ore', 'iron ore'], liquid: 'water', wood: 'planks', wall: 'cobble', guard: 'Zombee',
    biomes: ['Playnes', 'Medoh', 'Forrist', 'Burch Woods', 'Flowr Forrist', 'Sunflowr Playnes', 'Beech', 'Rivr'] },
  { id: 1, name: 'Wildwoods', top: 'grass', soil: 'dirt', stone: 'stone', deep: 'deepslate',
    ores: ['coal ore', 'iron ore', 'gold ore'], liquid: 'water', wood: 'planks', wall: 'cobble', guard: 'Skelly',
    biomes: ['Tyga', 'Old Tyga', 'Dark Forrist', 'Swomp', 'Savana', 'Windswep Hills', 'Cherri Grove', 'Stoany Shore', 'Mushrum Fields'],
    tops: { 'Swomp': 'mud', 'Mushrum Fields': 'moss', 'Stoany Shore': 'gravel' } },
  { id: 2, name: 'Sunlands', top: 'sand', soil: 'sandstone', stone: 'terracotta', deep: 'deepslate',
    ores: ['iron ore', 'gold ore'], liquid: 'water', wood: 'planks', wall: 'sandstone', guard: 'Husker',
    biomes: ['Dezert', 'Badlandz', 'Eroded Badlandz', 'Wooded Badlandz', 'Jungel', 'Bambu Jungel', 'Sparse Jungel', 'Mangrov Swomp', 'Savana Plato', 'Windswep Savana', 'Warm Oshun'],
    tops: { 'Jungel': 'grass', 'Bambu Jungel': 'grass', 'Sparse Jungel': 'grass', 'Mangrov Swomp': 'mud' } },
  { id: 3, name: 'Frostlands', top: 'snow', soil: 'dirt', stone: 'packed ice', deep: 'deepslate',
    ores: ['iron ore', 'gold ore', 'diamond ore'], liquid: 'water', wood: 'planks', wall: 'packed ice', guard: 'Strai',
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
