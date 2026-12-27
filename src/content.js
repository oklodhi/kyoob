// Kyoob: every tunable number lives in this file.
// The developer build can edit these values live. The balance bot reads them.

export const GAME = {
  planet: 32,            // planet edge in blocks
  margin: 12,            // room above the 32-block core: terrain, trees, structures, then clouds
  coreDepth: 14,         // cells at this depth or deeper are the Core (never dug)
  gate: 0.90,            // world end prompt at this share of total hits
  playerTapsPerSec: 1,   // tap or hold: at most 1 tap a second
  playerHitsPerTap: 5,   // 1 tap = 5 hits (1 tap breaks dirt with the first tool)
  crewHitsPerSec: 1,     // base hit speed of the first crew type
  crewHealSec: 5,         // crew damage on a block heals this long after the last crew hit
  playerHealSec: 30,      // tap damage on a block heals this long after the last tap
  crewRunSpeed: 2,       // cells per second when a crew unit walks to a new block
  localSearch: 8,        // crew walks this many cells at most before a long search
  // Block strength (world.js blockScale, design-r7 item 10): (1 + (w-1)/scaleC)^scaleQ × min(1, refHp / meanBaseHp)^(1-hardKeep)
  //   × (TOOLS.mult[maxTier(family)] / TOOLS.mult[toolRefTier])^toolKeep.
  scaleC: 3.5,
  scaleQ: 2.04,           // B1: buffs within a radius, free deploys, unlock ÷4 (Product: retune within 2.00–2.08)
  refHp: 11,             // mean base hit points of a typical planet
  hardKeep: 0.25,        // share of a family's extra hardness that stays
  toolRefTier: 5,        // blocks × (best tool mult of the family / mult[toolRefTier])^toolKeep
  toolKeep: 0.85,        // (Product E2 review: the pick ceiling family+2 made low families slow)
  simStep: 0.25,         // seconds between rule steps
  idleAmbientSec: 120,   // no input for this long starts ambient mode (Settings can change it)
  weatherSec: 300,       // each face rolls new weather about every 5 minutes
  maxOfflineSec: 30 * 24 * 3600,
  rareEventLimitPerWorld: 1, // each rare event kind happens at most once per world
  vibeFloor: 0,          // lowest face ambience share: 0 = strictly in proportion (a fully dug face goes quiet)
  looseAnchorDepth: 2,   // a block linked to a cell this deep under the surface plane is held up
  looseMaxCells: 300,    // a loose piece bigger than this counts as held up (keeps the check cheap)
  cloudsPerFace: 3,      // clouds on a face at full vibe; fewer as the face is dug
};

// W3 lightning (design-r7 item 18): during a rain storm (rain on these families) each face's
// weather period has `chance` of one strike; it breaks one frontier cell of that face, trying the
// `tries` frontier cells nearest the strike point until one is clear of crew, companions, chests,
// doors and the pair's home.
export const LIGHTNING = { families: [0, 1, 4], chance: 0.25, tries: 20 };

// Shards: 1 per hit point dealt, times the material value.
// Gems: from world clears, shard conversion, achievements and Star Shower's star.
export const ECONOMY = {
  worldClearGems: (w) => 4 + Math.floor(w * 1.5),
  convertShare: 0.5,                         // share of banked shards that the convert reward uses
  shardsPerGem: (w) => Math.round(400 * Math.pow(1.13, w - 1)),
  levelGems: (n) => Math.round(25 * Math.pow(n, 1.6)), // lifetime gems needed for level n
  companionUnlock: [0, 0, 0, 0, 0],          // R1 (Lead): unlocks are free; a found companion is owned at once
  // R1 (owner, spec-v1 M7): placing an owned companion costs gems, once per species per planet;
  // moving a placed one is free. fee(r, w) = max(1, round(companionDeploy[r] × (1 + deployGrowth × (w − 1)))).
  companionDeploy: [1, 2, 3, 5, 8],          // by rarity rank (old fee was [2, 4, 8, 16, 32])
  deployGrowth: 0.01,                        // matches the tool price growth (1% per world)
  pairDeploy: 0,                             // the Kuchu Puchu pair has no fee (R1)
  // R1 option (b), Product: each companion still placed at the 90% gate gives back
  // ceil(companionGift × the fee it paid) gems, once per planet. The pair gives nothing back.
  companionGift: 1.5,
  giftBefore: 0.75,                          // QA: only a companion placed before 75% dug earns its gift
  // X2 (design-r7 item 14): Star Shower's star block pays these gems on a tap (S.claimStar), or at the
  // world end if nobody taps it. Set when the event fires and saved in level.star.
  starGems: (w) => 5 + w,
};

// Tools. Each hitter (the player and each crew type) owns one tool per class.
// Tools reset at the start of each world.
export const TOOLS = {
  classes: ['shovel', 'pick', 'axe'],
  tierNames: ['Wud', 'Stoan', 'Copr', 'Ironn', 'Goald', 'Dimond', 'Netheright', 'Glimmersteel', 'Voidheart'],
  mult: [1, 1.4, 1.8, 2.3, 2.9, 3.6, 4.4, 5.3, 6.4], // tiers are bought every world, so each step is small
  // Gem cost of tier t. One tool set serves the player and every crew type. It grows a little with
  // the world (1%/world). E2.3: it also follows the tool's share of the planet, share = the tool
  // group's non-liquid blocks / all non-liquid blocks of the pristine planet: a share of shareFull
  // or more pays the full price (usually the pick), a small group as little as shareMin of it.
  // Minimum 1 gem. Without a share the price is full.
  shareFull: 0.7,
  shareMin: 0.25,
  cost: (t, world = 1, share = TOOLS.shareFull) => Math.max(1, Math.round((1 + 2 * t) * (1 + 0.01 * (world - 1))
    * Math.min(1, Math.max(TOOLS.shareMin, share / TOOLS.shareFull)))),
  // Block cost of tier t (owner decision, design-r7 item 1; carry drain from Product's E2 review):
  // blocks are a wallet that upgrades spend. The whole ladder of one tool, tier 1 to this planet's
  // max tier m, costs ramp × (carryKeep × B0 + digShare × G): B0 is the group's wallet at world start
  // (level.blockStart) and G this planet's pristine blocks of the tool's group (shovel: Soft, pick:
  // Rock, axe: Wood). Tier t takes t / (1 + 2 + … + m) of it. So the carry is spent, and the top
  // tiers wait for the crew to dig a little more (about digShare × G − (1 − carryKeep) × B0). The
  // ladder never exceeds B0 + 0.85 G, and the 90% gate digs about 0.9 G, so it is always affordable
  // before the gate. The first worlds ramp up: world w pays min(1, (w / rampWorlds)²).
  carryKeep: 1,
  // E2.2: Product's 0.9·B0 + 0.01·G never made the bot wait (0% of worlds) and ran 117–126 h; with the
  // whole carry and a smaller dig part the wait is only for the first few rock of the world (≤ 9%).
  // R1: companion gifts leave more gems, so tools wait on blocks more; 0.0025 → 0.0008 keeps waits ≤ 2%.
  digShare: 0.0008,
  rampWorlds: 6,
  blockMin: 10,
  // B1 (Product): tier 1 costs at most tier1Cap × B0, so the first upgrade of each world is instant.
  blocks: (t, groupCount, maxTier, world = 1, b0 = 0) => {
    const p = Math.max(TOOLS.blockMin, Math.ceil(t / (maxTier * (maxTier + 1) / 2)
      * Math.min(1, (world / TOOLS.rampWorlds) ** 2) * (TOOLS.carryKeep * b0 + TOOLS.digShare * groupCount)));
    return t === 1 ? Math.min(p, Math.floor(TOOLS.tier1Cap * b0)) : p;
  },
  tier1Cap: 0.5,
  maxTier: (family) => Math.min(8, family + 2),
};

// Crew types. Unit n of a type costs cost * costGrowth^n shards.
// The next type opens only when the type before it is at its limit.
export const CREW = {
  costGrowth: 1.40, // fewer, stronger units
  // Every type is open from the start. Unit n costs cost * costGrowth^n. Base prices strictly increase.
  // Base cost = 20 × hitsPerSec × 2^k (k = index), rounded: each type gives half the hits per shard
  // of the type before it (design-r7 item 10), a clean ladder with no trap.
  types: [
    { id: 'villager', name: 'Villager',       hitsPerSec: 1,   cost: 20,    opens: 1 },
    { id: 'goalem',  name: 'Iron Goalem',     hitsPerSec: 2,   cost: 80,    opens: 1 },
    { id: 'cart',    name: 'Minecrate Drill', hitsPerSec: 5,   cost: 400,   opens: 3 },
    { id: 'tnt',     name: 'TNTeam',          hitsPerSec: 12,  cost: 1900,  opens: 7 },
    { id: 'beeken',  name: 'Beeken Laser',    hitsPerSec: 30,  cost: 9600,  opens: 13 },
    { id: 'sculk',   name: 'Sculk Siphon',    hitsPerSec: 75,  cost: 48000, opens: 21 },
    { id: 'bore',    name: 'Netheright Bore', hitsPerSec: 180, cost: 230000, opens: 31 },
    { id: 'void',    name: 'Void Engine',     hitsPerSec: 450, cost: 1150000, opens: 43 },
  ],
  // TNT blasts (design-r7 item 2): a unit of type `type` saves its hits and lets them go as one
  // blast every max(min, base − step × (n − 1)) s, n = units of that type on the planet. The blast
  // hits the target and its up to 6 face neighbors (a 3D plus). Same hits per second as any unit.
  blast: { type: 'tnt', base: 3.0, step: 0.1, min: 1.2 },
};

// Hidden chests. Three scenarios with equal weight.
export const CHESTS = {
  perWorld: [2, 5],
  surfaceShare: 0.35,
  scenarios: [
    { id: 'potion', weight: 1 },
    { id: 'collectible', weight: 1 },
    { id: 'guarded', weight: 1 }, // 2 items, only if the player defeats the guard
  ],
  guardTaps: (family) => 5 + family,
  guardWindup: (family) => 5 + family + 4, // seconds before the guard walks: taps needed + 4 s to react
  guardSpeed: 1.2,       // cells per second
  guardLifeSec: 90,      // the guard leaves after this time if it has no target
};

// Potions are the only consumable. A potion starts when the player opens its chest.
// desc must match the real mult (UI shows it on the reward card and the potion pill).
export const POTIONS = {
  durations: [10, 15, 30, 60],
  durationWeights: [40, 30, 20, 10],
  kinds: [
    { id: 'haste',   name: 'Haste',   stat: 'crewRate',  mult: 1.5, desc: 'Crew hit 50% faster' },
    { id: 'might',   name: 'Might',   stat: 'crewDamage', mult: 1.5, desc: 'Crew hit 50% harder' },
    { id: 'fortune', name: 'Fortune', stat: 'shards',    mult: 1.5, desc: '50% more shards' },
    { id: 'zoom',    name: 'Zoom',    stat: 'runSpeed',  mult: 2, desc: 'Crew run twice as fast' },
  ],
};

// Rare events. Chance each playable second = rate / (block count of the planet); rate defaults to 1.
// Each event has 5 scenes. Each time an event happens, one locked scene unlocks.
export const RARE_EVENTS = [
  // rate: chance multiplier. The pair can only happen while a home is undamaged and a kuchu and a
  // puchu are on the crew (early in a world), so its chance per eligible second is higher.
  { id: 'pair', name: 'Kuchu Puchu', needs: 'pair', rate: 5,
    scenes: ['Hold hands', 'Share an apple', 'Wave from the door', 'Watch the sunset from the roof', 'Dance in the rain'] },
  { id: 'lanterns', name: 'Lantern Night', needs: 'nightCrew3', rate: 2, // night only: twice the chance
    scenes: ['Lanterns rise', 'Crew circle', 'A lantern lands on a cloud', 'Firefly catch', 'Bow to the moon'] },
  { id: 'dragon', name: 'Dragon Visit', needs: 'none',
    scenes: ['Dragon circles the planet', 'Dragon naps on a peak', 'Dragon lights the lamps', 'Dragon gives a ride', 'Dragon drops a scale'] },
  { id: 'wanderer', name: 'The Wanderer', needs: 'crew1',
    scenes: ['A story by the fire', 'A flute song', 'A new sapling', 'Snacks for companions', 'Goodbye from a cloud'] },
  { id: 'stars', name: 'Star Shower', needs: 'night', rate: 2, // night only: twice the chance
    scenes: ['A star lands', 'Stardust harvest', 'Spark chase', 'Sky writing', 'Aurora wrap'] },
];

// Companion buffs: each companion gives all crew one buff while it is on the planet.
// The table (type and whole percent per companion) is COMPANION_BUFFS in data.js.
export const BUFFS = {
  types: ['hitSpeed', 'hitPower', 'shards'],      // crew hit speed, crew hit power, shards from crew hits
  names: { hitSpeed: 'Hit speed', hitPower: 'Hit power', shards: 'Shard gain' },
  bands: [[8, 14], [16, 24], [26, 36], [38, 52], [60, 80]], // whole percents by rarity rank (×2 in B1)
  capPerType: 1.0,                                 // sum per type for one crew unit (the companions near it)
  pair: ['hitSpeed', 30],                          // the Kuchu Puchu pair while they live on the planet
  radius: 8,                                       // a companion's buff reaches crew within 8 blocks (straight line, center to center)
  walkMult: 2.0,                                   // crew within any companion's radius walk ×2 (C1; flat, no stacking)
  pairRadius: 10,                                  // the pair's buff reaches crew within 10 blocks of their home
  // B2 (view only): buff ring and card text colors per type (design-r7 item 6: cyan, orange, violet).
  colors: { hitSpeed: '#36d6ff', hitPower: '#ff9330', shards: '#b77bff' },
};

export const RARITY = {
  names: ['common', 'uncommon', 'rare', 'epic', 'legendary'],
  spawnWeight: [60, 25, 10, 4, 1],
};

export const VARIANTS = ['normal', 'spotted', 'frost', 'ember', 'golden', 'shadow'];
export const VARIANT_WEIGHTS = [50, 22, 12, 10, 4, 2];

// World end reward deck: the convert reward always shows, plus 2 unlockables.
export const REWARDS = {
  offerCount: 3,
};

export const WORLD_GEN = {
  soilDepth: 3,          // depth 1..3 is soil
  deepDepth: 9,          // depth 9 and more is deep rock
  oreRate: 0.06,
  gemRate: 0.014,
  structuresPerFace: [1, 2],
  // Terrain per family. amp: highest hill. depth: deepest pond. water: noise level below which
  // ground turns to ponds (smaller = more water). sharp: peak shape. cap: height where caps start. shore: beach block.
  // ravine: chance of 1-2 ravines on a face. ravineFloor: a liquid floor in the ravine.
  terrain: [
    { amp: 5, depth: 2, water: 0.55, sharp: 1.0, freq: 0.11, cap: 4, capMat: 'stone', shore: 'sand', trees: [4, 7], features: [1, 3], kinds: ['boulder', 'boulder', 'arch'], ravine: 0.35, ravineFloor: true },
    { amp: 5, depth: 2, water: 0.6, sharp: 1.1, freq: 0.12, cap: 5, capMat: 'snow', shore: 'gravel', trees: [5, 9], features: [1, 3], kinds: ['boulder', 'arch'], ravine: 0.5, ravineFloor: true },
    { amp: 3, depth: 2, water: 0.7, sharp: 0.9, freq: 0.09, cap: 9, capMat: null, shore: 'sand', trees: [2, 5], features: [2, 4], kinds: ['cactus', 'cactus', 'boulder', 'arch'], ravine: 0.45, ravineFloor: false },
    { amp: 6, depth: 2, water: 0.66, sharp: 1.3, freq: 0.12, cap: 3, capMat: 'snow', shore: 'gravel', trees: [2, 4], features: [2, 4], kinds: ['spike', 'spike', 'boulder'], ravine: 0.6, ravineFloor: false },
    { amp: 3, depth: 2, water: 0.4, sharp: 1.0, freq: 0.1, cap: 9, capMat: null, shore: 'sand', trees: [1, 3], features: [1, 3], kinds: ['boulder', 'arch'], ravine: 0.3, ravineFloor: true },
    { amp: 5, depth: 2, water: 0.6, sharp: 1.2, freq: 0.13, cap: 9, capMat: null, shore: 'soul soil', trees: [2, 4], features: [2, 4], kinds: ['pillar', 'boulder'], ravine: 0.6, ravineFloor: true },
    { amp: 6, depth: 2, water: 0.66, sharp: 1.4, freq: 0.14, cap: 9, capMat: null, shore: 'blackstone', trees: [0, 2], features: [3, 5], kinds: ['pillar', 'pillar', 'arch'], ravine: 0.7, ravineFloor: true },
    { amp: 4, depth: 1, water: 0.75, sharp: 0.8, freq: 0.1, cap: 9, capMat: null, shore: null, terrace: 2, trees: [0, 0], features: [3, 5], kinds: ['chorus', 'chorus', 'pillar'], ravine: 0.4, ravineFloor: false },
    { amp: 3, depth: 1, water: 0.85, sharp: 0.8, freq: 0.12, cap: 9, capMat: null, shore: null, terrace: 1, trees: [0, 0], features: [1, 3], kinds: ['pillar'], ravine: 0.3, ravineFloor: false },
  ],
  worms: [3, 6],
  wormSteps: [16, 34],
  caverns: [1, 2],
  cavernRadius: [2.2, 3.4],
  pocketRate: 0.012,
  caveMinCells: 12,
  minCaves: 3,          // a planet with fewer real caves gets small closed caverns to reach this
  fillCaveRadius: 2.2,     // a closed group of cave air this big is a real cave (one notice); smaller pockets open silently
};
