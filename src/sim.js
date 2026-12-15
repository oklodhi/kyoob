// Kyoob: game rules. Pure and deterministic. No page, no clock, no storage.
// The caller passes time (dt in seconds) and the real date (now, in ms) for records only.
import { GAME, ECONOMY, TOOLS, CREW, CHESTS, POTIONS, RARE_EVENTS, RARITY, VARIANTS, VARIANT_WEIGHTS, REWARDS } from './content.js';
import { MATERIALS, FAMILIES, BIOMES, COMPANIONS, CREW_QUIRKS, KEEPSAKES, ACH_TIERS, ACH_WORDS } from './data.js';
import { makeRng, cyrb53 } from './rng.js';
import { generateWorld, floodReach, isDiggable, coords, NEIGHBORS6, snapshotWorld, worldFromSnapshot } from './world.js';

export const SAVE_VERSION = 1;
export const RUN_LENGTH = BIOMES.length; // 66

// ---------- Run setup ----------

// Round-robin order: one biome from each family per round, families in tier order.
// Each family's biomes are shuffled by the seed. A family with no biomes left is skipped.
export function biomeOrder(seed) {
  const rng = makeRng(`${seed}:order`);
  const pools = FAMILIES.map((f) => rng.shuffle(BIOMES.map((b, i) => (b.family === f.id ? i : -1)).filter((i) => i >= 0)));
  const order = [];
  for (let r = 0; order.length < BIOMES.length; r++) {
    for (const pool of pools) if (r < pool.length) order.push(pool[r]);
  }
  return order;
}

export function newRun(seed = String(Date.now())) {
  const state = {
    v: SAVE_VERSION,
    seed,
    order: biomeOrder(seed),
    world: 1,
    persist: {
      shards: 0, gems: 0, lifetimeGems: 0,
      discovered: {},     // species index -> bitmask of variants
      unlocked: {},       // species index -> true
      scenes: {},         // rare event id -> bitmask of 5 scenes
      quirks: {},         // crew type -> bitmask of 4 quirks
      keepsakes: {},      // biome id -> true
      special: { kuchu: false, puchu: false, pair: false }, // named by the pair event
      discoveredAt: {},   // species -> date first found
      blocksFound: {},    // material name -> date the player first broke one
      claimed: {},        // achievement id -> true once its gems were taken
      ach: {},            // achievement id -> date earned (ms)
      stats: newStats(),
    },
    meta: { lastSeen: 0, settings: { sky: 'auto', sound: true, music: true, fps: '0', gfx: '', reduceMotion: false, haptics: true, textSize: '1' } },
    level: null,
  };
  startLevel(state);
  return state;
}

function newStats() {
  return {
    taps: 0, blocks: 0, dealt: 0, shardsLife: 0, worlds: 0, fullClears: 0,
    crewPlaced: 0, crewByType: Array(CREW.types.length).fill(0), crewLost: 0,
    guards: 0, chests: 0, chestByScenario: { potion: 0, collectible: 0, guarded: 0 },
    potions: 0, potionByKind: {}, deploys: 0, ambientSec: 0, playSec: 0,
    matBlocks: {}, caves: 0, structuresCleared: 0, villagers: { m: 0, f: 0 },
  };
}

export function biomeOf(state) { return BIOMES[state.order[(state.world - 1) % RUN_LENGTH]]; }
export function biomeIdOf(state) { return state.order[(state.world - 1) % RUN_LENGTH]; }

function startLevel(state, worldObj = null) {
  const biomeId = biomeIdOf(state);
  state.level = {
    world: state.world,
    time: 0, dealt: 0, secAcc: 0,
    units: [], nextUnit: 1,
    bought: Array(CREW.types.length).fill(0),
    tools: [0, 0, 0],     // shovel, pick, axe: one set for the player and every crew type
    hurt: {},             // cell -> [player damage, last player hit, crew damage, last crew hit]
    potions: [],          // { kind, left }
    guard: null,
    pair: null,           // { structure, scene }
    eventsDone: {},
    deployed: {},         // species -> { variant, cell }
    endOffered: false,
    offer: null,
    rewardTaken: null,
    lastTap: -1e9,
    broken: null, damaged: null, chestsOpened: null, // only used by saves
    rng: makeRng(`${state.seed}:level:${state.world}`).state(),
  };
  attachWorld(state, worldObj || generateWorld(state.seed, state.world, biomeId));
}

// The world object is derived state: regenerated from the seed, then saved changes apply.
function attachWorld(state, w) {
  Object.defineProperty(state, '_w', { value: w, writable: true, enumerable: false, configurable: true });
  const rng = makeRng('x');
  rng.setState(state.level.rng);
  Object.defineProperty(state, '_rng', { value: rng, writable: true, enumerable: false, configurable: true });
  if (!state.events) Object.defineProperty(state, 'events', { value: [], writable: true, enumerable: false, configurable: true });
  w.queue = new Int32Array(w.N);
  w.orig = { type: w.type.slice(), hp: w.hp.slice() }; // pristine copy for saves
  buildFrontier(w);
}

// Frontier: diggable cells next to reachable air. Crew picks long-range targets from it.
function buildFrontier(w) {
  w.frontier = new Set();
  for (let i = 0; i < w.N; i++) if (isDiggable(w.type[i]) && touchesReach(w, i)) w.frontier.add(i);
}

function touchesReach(w, i) {
  const [x, y, z] = coords(w, i), G = w.G;
  for (const [dx, dy, dz] of NEIGHBORS6) {
    const nx = x + dx, ny = y + dy, nz = z + dz;
    if (nx < 0 || ny < 0 || nz < 0 || nx >= G || ny >= G || nz >= G) return true;
    if (w.reach[nx + G * (ny + G * nz)]) return true;
  }
  return false;
}

function neighbors(w, i) {
  const [x, y, z] = coords(w, i), G = w.G, out = [];
  for (const [dx, dy, dz] of NEIGHBORS6) {
    const nx = x + dx, ny = y + dy, nz = z + dz;
    if (nx < 0 || ny < 0 || nz < 0 || nx >= G || ny >= G || nz >= G) continue;
    out.push(nx + G * (ny + G * nz));
  }
  return out;
}

// ---------- Derived values ----------

export function world(state) { return state._w; }
export function progress(state) { return state.level.dealt / state._w.totalHp; }
export function playerLevel(lifetimeGems) {
  let n = 0;
  while (lifetimeGems >= ECONOMY.levelGems(n + 1)) n++;
  return n;
}

export function effects(state) {
  const e = { crewRate: 1, crewDamage: 1, shards: 1, runSpeed: 1 };
  for (const p of state.level.potions) {
    const k = POTIONS.kinds.find((x) => x.id === p.kind);
    e[k.stat] *= k.mult;
  }
  return e;
}

// One tool set for everyone. The hitter argument stays for callers; it does not change the result.
export function toolMult(state, hitter, matIndex) {
  const cls = TOOLS.classes.indexOf(MATERIALS[matIndex].tool);
  return TOOLS.mult[state.level.tools[cls]];
}

export function crewLimit() { return Infinity; } // no limit: each unit costs more than the one before
// Fixed prices: shard income grows with block strength, so a later world buys a bigger crew.
export function crewCost(state, type) {
  return Math.round(CREW.types[type].cost * Math.pow(CREW.costGrowth, state.level.bought[type]));
}
// Every crew type is open from the start: the price is the only gate.
export function crewUnlocked() { return true; }

// ---------- Damage ----------

function applyDamage(state, cell, amount, source) {
  const w = state._w, L = state.level;
  const before = w.hp[cell];
  const dealt = Math.min(amount, before);
  w.hp[cell] = before - dealt;
  L.dealt += dealt;
  if (source === 'player' || source === 'crew') {
    const h = L.hurt[cell] || (L.hurt[cell] = [0, 0, 0, 0]);
    if (source === 'player') { h[0] += dealt; h[1] = L.time; } else {
      h[2] += dealt; h[3] = L.time;
      // Crew hits for the view (flying shards). Kept on the world object, so saves never hold it.
      const ch = w.crewHits || (w.crewHits = []);
      if (ch.length < 24) ch.push(cell);
    }
  }
  const st = state.persist.stats;
  st.dealt += dealt;
  const mat = MATERIALS[w.type[cell]];
  const shards = dealt * mat.value * effects(state).shards;
  state.persist.shards += shards;
  st.shardsLife += shards;
  if (w.hp[cell] <= 1e-6) {
    breakBlock(state, cell, source);
    return true;
  }
  return false;
}

function breakBlock(state, cell, source) {
  const w = state._w, L = state.level, st = state.persist.stats;
  const t = w.type[cell];
  const name = MATERIALS[t].name;
  w.hp[cell] = 0;
  w.type[cell] = 0;
  w.frontier.delete(cell);
  delete L.hurt[cell];
  // Block collection: the player's own tap must break the block.
  if (source === 'player' && !state.persist.blocksFound[name]) {
    state.persist.blocksFound[name] = state.now || 1;
    state.events.push({ kind: 'blockFound', mat: name });
  }
  st.blocks++;
  L.blocks = (L.blocks || 0) + 1;
  st.matBlocks[name] = (st.matBlocks[name] || 0) + 1;
  state.events.push({ kind: 'break', cell, mat: name, source });

  // Reach: the new air joins the outside air if it touches it. A cave opens with it.
  if (touchesReach(w, cell)) {
    w.reach[cell] = 1;
    w.queue[0] = cell;
    const opened = [];
    const qt = floodReach(w, w.queue, 0, 1, opened);
    if (opened.length) { st.caves++; state.events.push({ kind: 'cave', cells: opened }); }
    // All newly reached air makes its diggable neighbors part of the frontier.
    for (let k = 0; k < qt; k++) for (const n of neighbors(w, w.queue[k])) if (isDiggable(w.type[n])) w.frontier.add(n);
  }

  // Chest inside this block
  const chest = w.chests.find((c) => c.cell === cell && !c.opened);
  if (chest) openChest(state, chest);

  // Structures: a pair leaves when its home has no blocks left.
  const sid = w.struct[cell];
  if (sid >= 0) {
    const s = w.structures[sid];
    s.damaged = true;
    if (s.cells.every((c) => w.type[c] === 0)) {
      st.structuresCleared++;
      state.events.push({ kind: 'structureGone', structure: sid });
      if (L.pair && L.pair.structure === sid) { state.events.push({ kind: 'pairLeaves' }); L.pair.homeless = true; }
    }
  }
}

// ---------- Player actions ----------

// Returns a result object. ok=false gives a reason, so the UI can react.
export function tap(state, cell) {
  const w = state._w, L = state.level;
  if (cell < 0 || cell >= w.N || !isDiggable(w.type[cell])) return { ok: false, reason: 'not-a-block' };
  if (!touchesReach(w, cell)) return { ok: false, reason: 'hidden' };
  // Taps hit as fast as the player taps. (A hold repeats at its own rate in the input layer.)
  // Knock on a door: a tap on a wall block next to a door knocks instead of digging.
  const sid = w.struct[cell];
  if (sid >= 0) {
    const st = w.structures[sid];
    if (st && st.door >= 0 && neighbors(w, cell).includes(st.door)) return knock(state, st);
  }
  L.lastTap = L.time;
  state.persist.stats.taps++;
  const dmg = GAME.playerHitsPerTap * toolMult(state, 'p', w.type[cell]);
  const broke = applyDamage(state, cell, dmg, 'player');
  checkGate(state);
  return { ok: true, broke };
}

// Knock on a structure's door. The first knock on each structure in a world gives a small gift.
function knock(state, st) {
  const P = state.persist, L = state.level;
  P.stats.knocks = (P.stats.knocks || 0) + 1;
  P.knocked = P.knocked || {};
  P.knocked[st.tpl] = true;
  L.knockedHere = L.knockedHere || {};
  let gift = 0;
  if (!L.knockedHere[st.id]) { L.knockedHere[st.id] = true; gift = 1 + Math.floor(state._rng() * 3); addGems(state, gift); }
  const home = L.pair && !L.pair.homeless && L.pair.structure === st.id;
  state.events.push({ kind: 'knock', structure: st.id, door: st.door, gift, home });
  return { ok: true, knock: true, gift, home };
}

// Small interactions that only count toward achievements (birds, clouds, friends, dragons).
export function note(state, what) {
  const st = state.persist.stats;
  st[what] = (st[what] || 0) + 1;
}

export function tapGuard(state) {
  const g = state.level.guard, L = state.level;
  if (!g) return { ok: false, reason: 'no-guard' };
  L.lastTap = L.time;
  state.persist.stats.taps++;
  g.taps--;
  if (g.taps > 0) return { ok: true, defeated: false, left: g.taps };
  state.level.guard = null;
  state.persist.stats.guards++;
  grantItem(state, 'potion');
  grantItem(state, 'collectible');
  state.events.push({ kind: 'guardDefeated' });
  return { ok: true, defeated: true };
}

export function placeCrew(state, type, airCell) {
  const w = state._w, L = state.level;
  if (!crewUnlocked(state, type)) return { ok: false, reason: 'locked' };
  if (airCell < 0 || airCell >= w.N || w.type[airCell] !== 0 || !w.reach[airCell]) return { ok: false, reason: 'bad-spot' };
  const cost = crewCost(state, type);
  if (state.persist.shards < cost) return { ok: false, reason: 'shards' };
  state.persist.shards -= cost;
  L.bought[type]++;
  const unit = { id: L.nextUnit++, type, pos: airCell, target: -1, travel: 0, budget: 0 };
  if (type === 0) {
    unit.gender = state._rng() < 0.5 ? 'm' : 'f'; // each villager is a random male or female
    const v = state.persist.stats.villagers || (state.persist.stats.villagers = { m: 0, f: 0 });
    v[unit.gender]++;
  }
  L.units.push(unit);
  const st = state.persist.stats;
  st.crewPlaced++;
  st.crewByType[type]++;
  state.events.push({ kind: 'crewPlaced', unit: unit.id, type, gender: unit.gender });
  return { ok: true, unit };
}

export function toolCost(state, cls) { return TOOLS.cost(state.level.tools[cls] + 1, state.world); }
export function buyTool(state, cls) {
  const L = state.level;
  const tiers = L.tools;
  if (!(cls >= 0 && cls < 3)) return { ok: false, reason: 'bad-class' };
  const next = tiers[cls] + 1;
  if (next > TOOLS.maxTier(state._w.family)) return { ok: false, reason: 'max' };
  const cost = TOOLS.cost(next, state.world);
  if (state.persist.gems < cost) return { ok: false, reason: 'gems' };
  state.persist.gems -= cost;
  tiers[cls] = next;
  state.events.push({ kind: 'tool', cls, tier: next });
  return { ok: true, tier: next };
}

// Discovery comes from a player tap on a spawned companion, or from a chest.
export function discover(state, species, variant) {
  const d = state.persist.discovered;
  const bit = 1 << variant;
  const isNew = !(d[species] & bit);
  if (!d[species]) state.persist.discoveredAt[species] = state.now || 1;
  d[species] = (d[species] || 0) | bit;
  if (isNew) state.events.push({ kind: 'discover', species, variant });
  return { ok: true, isNew };
}

export function companionUnlockCost(species) { return ECONOMY.companionUnlock[COMPANIONS[species].rarity]; }
export function companionDeployCost(species) { return ECONOMY.companionDeploy[COMPANIONS[species].rarity]; }

export function unlockCompanion(state, species) {
  const p = state.persist;
  if (!p.discovered[species]) return { ok: false, reason: 'undiscovered' };
  if (p.unlocked[species]) return { ok: false, reason: 'owned' };
  const cost = companionUnlockCost(species);
  if (p.gems < cost) return { ok: false, reason: 'gems' };
  p.gems -= cost;
  p.unlocked[species] = true;
  return { ok: true };
}

export function deployCompanion(state, species, airCell) {
  const p = state.persist, L = state.level, w = state._w;
  if (!p.unlocked[species]) return { ok: false, reason: 'locked' };
  if (L.deployed[species]) return { ok: false, reason: 'active' };
  if (airCell < 0 || airCell >= w.N || w.type[airCell] !== 0 || !w.reach[airCell]) return { ok: false, reason: 'bad-spot' };
  const cost = companionDeployCost(species);
  if (p.gems < cost) return { ok: false, reason: 'gems' };
  p.gems -= cost;
  const mask = p.discovered[species];
  const owned = VARIANTS.map((_, v) => v).filter((v) => mask & (1 << v));
  const variant = owned[Math.floor(state._rng() * owned.length)];
  L.deployed[species] = { variant, cell: airCell };
  p.stats.deploys++;
  state.events.push({ kind: 'deploy', species, variant, cell: airCell });
  return { ok: true, variant };
}

// The Kuchu Puchu pair: after the pair event, the player can bring them to any planet.
// One pair per planet. They move into the nearest hollow home with no damage, if there is one.
export function deployPair(state, airCell) {
  const P = state.persist, L = state.level, w = state._w;
  if (!P.special.pair) return { ok: false, reason: 'locked' };
  if (L.pair && !L.pair.homeless) return { ok: false, reason: 'active' };
  if (airCell < 0 || airCell >= w.N || w.type[airCell] !== 0 || !w.reach[airCell]) return { ok: false, reason: 'bad-spot' };
  if (P.gems < ECONOMY.pairDeploy) return { ok: false, reason: 'gems' };
  P.gems -= ECONOMY.pairDeploy;
  const [x, y, z] = coords(w, airCell);
  let home = null, bd = Infinity;
  for (const st of w.structures) {
    if (!st.hollow || st.damaged || !st.room.length) continue;
    const [hx, hy, hz] = coords(w, st.room[0]);
    const d = (hx - x) ** 2 + (hy - y) ** 2 + (hz - z) ** 2;
    if (d < bd) { bd = d; home = st; }
  }
  const mask = P.scenes.pair || 1;
  const scenes = [0, 1, 2, 3, 4].filter((k) => mask & (1 << k));
  L.pair = { structure: home ? home.id : -1, cell: home ? home.room[0] : airCell, scene: scenes[Math.floor(state._rng() * scenes.length)], deployed: true };
  P.stats.deploys++;
  state.events.push({ kind: 'deployPair', cell: L.pair.cell });
  return { ok: true, home: !!home };
}

// ---------- Chests, items, potions ----------

function openChest(state, chest) {
  chest.opened = true;
  const st = state.persist.stats;
  st.chests++;
  st.chestByScenario[chest.scenario]++;
  state.events.push({ kind: 'chest', cell: chest.cell, scenario: chest.scenario });
  if (chest.scenario === 'potion') grantItem(state, 'potion');
  else if (chest.scenario === 'collectible') grantItem(state, 'collectible');
  else spawnGuard(state, chest.cell);
}

function grantItem(state, kind) {
  const rng = state._rng;
  if (kind === 'potion') {
    const k = POTIONS.kinds[Math.floor(rng() * POTIONS.kinds.length)];
    const dur = POTIONS.durations[rng.weighted(POTIONS.durationWeights)];
    applyPotion(state, k.id, dur);
  } else {
    const fam = state._w.family;
    const pool = COMPANIONS.map((c, i) => i).filter((i) => COMPANIONS[i].fam.includes(fam));
    const species = pool[rng.weighted(pool.map((i) => RARITY.spawnWeight[COMPANIONS[i].rarity]))];
    const variant = rng.weighted(VARIANT_WEIGHTS);
    discover(state, species, variant);
    state.events.push({ kind: 'collectible', species, variant });
  }
}

export function applyPotion(state, kind, seconds) {
  const L = state.level;
  const st = state.persist.stats;
  st.potions++;
  st.potionByKind[kind] = (st.potionByKind[kind] || 0) + 1;
  const same = L.potions.find((p) => p.kind === kind);
  if (same) same.left += seconds; // the same potion adds its time
  else L.potions.push({ kind, left: seconds });
  state.events.push({ kind: 'potion', potion: kind, seconds });
}

function spawnGuard(state, cell) {
  const w = state._w;
  // A guard climbs out to open air above its chest, where the player can see and tap it.
  let [x, y, z] = coords(w, cell);
  const h = w.G / 2;
  const c = [x - h + 0.5, y - h + 0.5, z - h + 0.5];
  const ax = [0, 1, 2].reduce((a, b) => (Math.abs(c[b]) > Math.abs(c[a]) ? b : a), 0);
  const step = Math.sign(c[ax]) || 1;
  const p = [x, y, z];
  for (let k = 0; k < w.G && !(w.type[p[0] + w.G * (p[1] + w.G * p[2])] === 0 && w.reach[p[0] + w.G * (p[1] + w.G * p[2])]); k++) {
    p[ax] += step;
    if (p[ax] < 0 || p[ax] >= w.G) { p[ax] -= step; break; }
  }
  [x, y, z] = p;
  state.level.guard = {
    x, y, z, taps: CHESTS.guardTaps(w.family), life: CHESTS.guardLifeSec,
    windup: CHESTS.guardWindup(w.family), // the guard rises first, so the player has time
    name: FAMILIES[w.family].guard, cell,
  };
  state.events.push({ kind: 'guard', cell, name: FAMILIES[w.family].guard });
}

function stepGuard(state, dt) {
  const g = state.level.guard;
  if (!g) return;
  const L = state.level, w = state._w;
  if (g.windup > 0) { g.windup -= dt; return; }
  if (!L.units.length) {
    g.life -= dt;
    if (g.life <= 0) { L.guard = null; grantItem(state, state._rng() < 0.5 ? 'potion' : 'collectible'); state.events.push({ kind: 'guardLeaves' }); }
    return;
  }
  // Walk to the nearest crew unit. On arrival the unit is lost for this world.
  let best = null, bd = Infinity;
  for (const u of L.units) {
    const [ux, uy, uz] = coords(w, u.pos);
    const d = Math.hypot(ux - g.x, uy - g.y, uz - g.z);
    if (d < bd) { bd = d; best = { u, ux, uy, uz }; }
  }
  const stepLen = CHESTS.guardSpeed * dt;
  if (bd <= stepLen + 0.5) {
    L.units = L.units.filter((u) => u !== best.u);
    state.persist.stats.crewLost++;
    L.guard = null;
    // Without the player's help the chest gives only 1 item.
    grantItem(state, state._rng() < 0.5 ? 'potion' : 'collectible');
    state.events.push({ kind: 'crewLost', unit: best.u.id, type: best.u.type });
    return;
  }
  g.x += ((best.ux - g.x) / bd) * stepLen;
  g.y += ((best.uy - g.y) / bd) * stepLen;
  g.z += ((best.uz - g.z) / bd) * stepLen;
}

// ---------- Crew ----------

function protectedCell(state, i) {
  const p = state.level.pair;
  return p && !p.homeless && p.structure >= 0 && state._w.struct[i] === p.structure;
}

function chooseTarget(state, u, allowProtected) {
  const w = state._w, rng = state._rng;
  // 1. The 6 cells around the unit.
  const local = neighbors(w, u.pos).filter((n) => isDiggable(w.type[n]) && (allowProtected || !protectedCell(state, n)));
  if (local.length) {
    // Of the 6 neighbors, prefer the one nearest the surface: the crew widens its crater
    // layer by layer and stays in view, instead of tunneling straight down.
    let best = Infinity, pool = [];
    for (const n of local) {
      const d = surfaceDepth(w, n);
      if (d < best) { best = d; pool = [n]; } else if (d === best) pool.push(n);
    }
    u.target = pool[Math.floor(rng() * pool.length)];
    return true;
  }
  // 2. Walk through reachable air, up to localSearch cells, to the first cell next to a block.
  const seen = new Map([[u.pos, 0]]);
  const q = [u.pos];
  for (let h = 0; h < q.length; h++) {
    const c = q[h], d = seen.get(c);
    if (d >= GAME.localSearch) break;
    for (const n of neighbors(w, c)) {
      if (seen.has(n)) continue;
      if (w.type[n] === 0 && w.reach[n]) { seen.set(n, d + 1); q.push(n); continue; }
      if (isDiggable(w.type[n]) && (allowProtected || !protectedCell(state, n)) && c !== u.pos) {
        walkTo(state, u, c, d);
        u.target = n;
        return true;
      }
    }
  }
  // 3. The nearest frontier cell on the whole planet.
  const [ux, uy, uz] = coords(w, u.pos);
  let best = -1, bd = Infinity;
  for (const f of w.frontier) {
    if (!allowProtected && protectedCell(state, f)) continue;
    const [fx, fy, fz] = coords(w, f);
    const d = (fx - ux) ** 2 + (fy - uy) ** 2 + (fz - uz) ** 2;
    if (d < bd) { bd = d; best = f; }
  }
  if (best < 0) return allowProtected ? false : chooseTarget(state, u, true); // the pair's home is last
  const stand = neighbors(w, best).find((n) => w.type[n] === 0 && w.reach[n]);
  if (stand === undefined) { w.frontier.delete(best); return false; }
  walkTo(state, u, stand, Math.sqrt(bd));
  u.target = best;
  return true;
}

// Depth below the planet surface (negative outside the planet: trees and structures).
function surfaceDepth(w, i) {
  const [x, y, z] = coords(w, i);
  const lo = w.m, hi = w.m + w.P - 1;
  return Math.min(x - lo, hi - x, y - lo, hi - y, z - lo, hi - z);
}

function walkTo(state, u, cell, dist) {
  u.pos = cell;
  u.travel += dist / (GAME.crewRunSpeed * effects(state).runSpeed);
}

function stepCrew(state, dt) {
  const L = state.level, w = state._w;
  const e = effects(state);
  for (const u of L.units) {
    let t = dt;
    if (u.travel > 0) {
      const used = Math.min(u.travel, t);
      u.travel -= used; t -= used;
      if (t <= 0) continue;
    }
    const rate = CREW.types[u.type].hitsPerSec * GAME.crewHitsPerSec * e.crewRate;
    u.budget = Math.min(u.budget + rate * t, Math.max(2, rate * 2));
    let guard = 0;
    while (u.budget >= 1 && u.travel <= 0 && guard++ < 64) {
      const valid = u.target >= 0 && isDiggable(w.type[u.target]) && (!protectedCell(state, u.target) || onlyProtectedLeft(state));
      if (!valid) {
        u.target = -1;
        if (!chooseTarget(state, u, false)) { u.budget = Math.min(u.budget, 1); break; }
        if (u.travel > 0) break;
      }
      const cell = u.target;
      const dmg = toolMult(state, u.type, w.type[cell]) * e.crewDamage;
      const need = Math.max(1, Math.ceil(w.hp[cell] / dmg - 1e-9));
      const use = Math.min(Math.floor(u.budget), need);
      u.budget -= use;
      if (applyDamage(state, cell, use * dmg, 'crew')) {
        // Step into the hole. The next block is one of its 6 neighbors.
        walkTo(state, u, cell, 1);
        u.target = -1;
      }
    }
  }
}

function onlyProtectedLeft(state) {
  for (const f of state._w.frontier) if (!protectedCell(state, f)) return false;
  return true;
}

// ---------- Rare events ----------

function eventEligible(state, ev, env) {
  const L = state.level;
  if (L.eventsDone[ev.id]) return false;
  switch (ev.needs) {
    case 'pair': return !L.pair && pairCandidate(state) !== null;
    case 'nightCrew3': return env.night && L.units.length >= 3;
    case 'crew1': return L.units.length >= 1;
    case 'night': return !!env.night;
    default: return true;
  }
}

// A pair needs a kuchu, a puchu, and a hollow structure with no damage.
function pairCandidate(state) {
  const L = state.level, w = state._w;
  const m = L.units.find((u) => u.type === 0 && u.gender === 'm');
  const f = L.units.find((u) => u.type === 0 && u.gender === 'f');
  if (!m || !f) return null;
  const home = w.structures.find((s) => s.hollow && !s.damaged);
  return home ? { m, f, home } : null;
}

function rollEvents(state, seconds, env) {
  if (seconds <= 0) return;
  const q = 1 / state._w.totalHp;                 // chance each playable second
  const p = 1 - Math.pow(1 - q, seconds);          // chance over this many seconds
  for (const ev of RARE_EVENTS) {
    if (!eventEligible(state, ev, env)) continue;
    if (state._rng() < p) fireEvent(state, ev);
  }
}

export function fireEvent(state, ev) {
  const L = state.level, P = state.persist;
  L.eventsDone[ev.id] = true;
  const mask = P.scenes[ev.id] || 0;
  const locked = [0, 1, 2, 3, 4].filter((k) => !(mask & (1 << k)));
  const scene = locked.length ? locked[Math.floor(state._rng() * locked.length)] : Math.floor(state._rng() * 5);
  P.scenes[ev.id] = mask | (1 << scene);
  if (ev.id === 'pair') {
    const c = pairCandidate(state);
    if (c) {
      L.units = L.units.filter((u) => u !== c.m && u !== c.f); // they leave the crew and move in
      L.pair = { structure: c.home.id, cell: c.home.room[0], scene };
    }
    // The two villagers get their names: Kuchu and Puchu. Both, and the pair, become collectibles.
    const sp = P.special;
    for (const k of ['kuchu', 'puchu', 'pair']) if (!sp[k]) { sp[k] = true; state.events.push({ kind: 'special', id: k }); }
  }
  state.events.push({ kind: 'rare', id: ev.id, scene, isNew: locked.length > 0 });
}

// ---------- World end ----------

// Damage heals: crew damage 5 s after the last crew hit, player damage 30 s after the last tap.
function healDamage(state) {
  const L = state.level, w = state._w;
  for (const key of Object.keys(L.hurt)) {
    const cell = Number(key), h = L.hurt[key];
    if (!w.type[cell]) { delete L.hurt[key]; continue; }
    let heal = 0;
    if (h[2] > 0 && L.time - h[3] >= GAME.crewHealSec) { heal += h[2]; h[2] = 0; }
    if (h[0] > 0 && L.time - h[1] >= GAME.playerHealSec) { heal += h[0]; h[0] = 0; }
    if (heal > 0) {
      const max = w.orig.hp[cell];
      const real = Math.min(heal, max - w.hp[cell]);
      w.hp[cell] += real;
      L.dealt = Math.max(0, L.dealt - real);
      state.persist.stats.healsSeen = (state.persist.stats.healsSeen || 0) + 1;
      state.events.push({ kind: 'heal', cell });
    }
    if (!h[0] && !h[2]) delete L.hurt[key];
  }
}

function checkGate(state) {
  const L = state.level;
  if (L.endOffered || progress(state) < GAME.gate) return;
  L.endOffered = true;
  L.offer = buildOffer(state);
  state.events.push({ kind: 'worldEnd' });
}

function buildOffer(state) {
  const P = state.persist, rng = state._rng;
  const pool = [];
  const bid = biomeIdOf(state);
  if (!P.keepsakes[bid]) pool.push({ kind: 'keepsake', biome: bid });
  CREW_QUIRKS.forEach((list, t) => list.forEach((_, j) => {
    if (!((P.quirks[t] || 0) & (1 << j))) pool.push({ kind: 'quirk', type: t, quirk: j });
  }));
  rng.shuffle(pool);
  const offer = [{ kind: 'convert', gems: convertGems(state) }];
  while (offer.length < REWARDS.offerCount && pool.length) offer.push(pool.pop());
  while (offer.length < REWARDS.offerCount) offer.push({ kind: 'gems', gems: 5 + state.world });
  return offer;
}

export function convertGems(state) {
  return Math.floor((state.persist.shards * ECONOMY.convertShare) / ECONOMY.shardsPerGem(state.world));
}

export function chooseReward(state, index) {
  const L = state.level, P = state.persist;
  if (!L.endOffered || L.rewardTaken) return { ok: false, reason: 'not-ready' };
  const r = L.offer[index];
  if (!r) return { ok: false, reason: 'bad-index' };
  if (r.kind === 'convert') {
    const gems = convertGems(state); // value at the time of the choice
    P.shards -= gems * ECONOMY.shardsPerGem(state.world);
    addGems(state, gems);
  } else if (r.kind === 'keepsake') P.keepsakes[r.biome] = true;
  else if (r.kind === 'quirk') P.quirks[r.type] = (P.quirks[r.type] || 0) | (1 << r.quirk);
  else if (r.kind === 'gems') addGems(state, r.gems);
  L.rewardTaken = r;
  return { ok: true, reward: r };
}

export function nextWorld(state) {
  const L = state.level;
  if (!L.endOffered) return { ok: false, reason: 'not-ready' };
  const st = state.persist.stats;
  st.worlds++;
  if (progress(state) >= 0.999) st.fullClears++;
  addGems(state, ECONOMY.worldClearGems(state.world));
  state.world++;
  startLevel(state); // crew, tools and potions reset. Shards and gems carry over.
  state.events.push({ kind: 'newWorld', world: state.world });
  checkAchievements(state, 0);
  return { ok: true };
}

export function addGems(state, n) {
  const P = state.persist;
  const before = playerLevel(P.lifetimeGems);
  P.gems += n;
  P.lifetimeGems += n;
  const after = playerLevel(P.lifetimeGems);
  if (after > before) state.events.push({ kind: 'levelUp', level: after });
}

// ---------- Step ----------

// env: { night: bool, online: bool, ambient: bool, now: ms }
export function step(state, dt, env = {}) {
  const L = state.level;
  if (env.now) state.now = env.now;
  if (!env.online && L.endOffered) return; // idle digging stops at the world end
  L.time += dt;
  state.persist.stats.playSec += dt;
  if (env.ambient) state.persist.stats.ambientSec += dt;
  for (const p of L.potions) p.left -= dt;
  L.potions = L.potions.filter((p) => p.left > 0);
  stepCrew(state, dt);
  stepGuard(state, dt);
  L.secAcc += dt;
  const whole = Math.floor(L.secAcc);
  if (whole >= 1) {
    L.secAcc -= whole;
    rollEvents(state, whole, env);
    healDamage(state);
    checkAchievements(state, env.now || 0);
  }
  checkGate(state);
  L.rng = state._rng.state();
}

// Offline catch-up: the same rules as online play, in 1 s steps, up to the world end.
export function catchUp(state, seconds, env = {}) {
  const total = Math.min(Math.max(0, seconds), GAME.maxOfflineSec);
  let done = 0;
  const e = { ...env, online: false };
  while (done < total && !state.level.endOffered) {
    const dt = Math.min(1, total - done);
    step(state, dt, e);
    done += dt;
  }
  return done;
}

// ---------- Achievements ----------

export const ACHIEVEMENTS = buildAchievements();

function buildAchievements() {
  const list = [];
  const add = (id, name, desc, test, gems) => list.push({ id, name, desc, test, gems, secret: ['kuchu', 'puchu', 'kuchupuchu', 'ev-pair', 'ev-pair-all'].includes(id) });
  const tierGems = (k) => 2 + 3 * k;
  const fmt = (n) => (n >= 1e12 ? `${n / 1e12}T` : n >= 1e9 ? `${n / 1e9}B` : n >= 1e6 ? `${n / 1e6}M` : n >= 1e3 ? `${n / 1e3}K` : `${n}`);
  const fam = (key, value, desc) => ACH_TIERS[key].forEach((n, k) =>
    add(`${key}-${k}`, ACH_WORDS[key][k], desc(fmt(n), n), (s) => value(s) >= n, tierGems(k)));
  const st = (s) => s.persist.stats;
  fam('blocks', (s) => st(s).blocks, (t) => `Break ${t} blocks.`);
  fam('taps', (s) => st(s).taps, (t) => `Tap ${t} times.`);
  fam('shards', (s) => st(s).shardsLife, (t) => `Collect ${t} shards.`);
  fam('gems', (s) => s.persist.lifetimeGems, (t) => `Collect ${t} gems.`);
  fam('worlds', (s) => st(s).worlds, (t) => `Finish ${t} worlds.`);
  fam('fullClears', (s) => st(s).fullClears, (t) => `Clear ${t} worlds to the last block.`);
  fam('crewPlaced', (s) => st(s).crewPlaced, (t) => `Place ${t} crew.`);
  fam('crewLost', (s) => st(s).crewLost, (t) => `Lose ${t} crew to guards.`);
  fam('guards', (s) => st(s).guards, (t) => `Defeat ${t} guards.`);
  fam('chests', (s) => st(s).chests, (t) => `Open ${t} chests.`);
  fam('potions', (s) => st(s).potions, (t) => `Drink ${t} potions.`);
  fam('species', (s) => Object.keys(s.persist.discovered).length, (t) => `Discover ${t} kinds of companions.`);
  fam('variants', (s) => Object.values(s.persist.discovered).reduce((a, m) => a + popcount(m), 0), (t) => `Discover ${t} companion looks.`);
  fam('deploys', (s) => st(s).deploys, (t) => `Bring companions to a planet ${t} times.`);
  fam('scenes', (s) => Object.values(s.persist.scenes).reduce((a, m) => a + popcount(m), 0), (t) => `See ${t} rare scenes.`);
  fam('quirks', (s) => Object.values(s.persist.quirks).reduce((a, m) => a + popcount(m), 0), (t) => `Unlock ${t} crew habits.`);
  fam('keepsakes', (s) => Object.keys(s.persist.keepsakes).length, (t) => `Keep ${t} keepsakes.`);
  fam('level', (s) => playerLevel(s.persist.lifetimeGems), (t) => `Reach level ${t}.`);
  fam('ambientHours', (s) => st(s).ambientSec / 3600, (t) => `Watch your planet for ${t} hours.`);
  // One per material: break 100 and 5000 of it.
  MATERIALS.forEach((m) => {
    if (m.air || m.core) return;
    ACH_TIERS.materialBlocks.forEach((n, k) =>
      add(`mat-${m.name}-${k}`, `${cap(m.name)} ${k ? 'Expert' : 'Fan'}`, `Break ${fmt(n)} ${m.name} blocks.`,
        (s) => (st(s).matBlocks[m.name] || 0) >= n, tierGems(k + 1)));
  });
  // One per crew type: place your first.
  CREW.types.forEach((c, k) => add(`crew-${c.id}`, `Meet the ${c.name}`, `Place your first ${c.name}.`, (s) => st(s).crewByType[k] > 0, 3 + 2 * k));
  // One per companion, one golden and one shadow look each.
  COMPANIONS.forEach((c, i) => {
    add(`sp-${i}`, `Hi, ${c.name}!`, `Discover a ${c.name}.`, (s) => !!s.persist.discovered[i], 2 + 2 * c.rarity);
    add(`sp-${i}-gold`, `Golden ${c.name}`, `Discover a golden ${c.name}.`, (s) => !!((s.persist.discovered[i] || 0) & 16), 6 + 3 * c.rarity);
    add(`sp-${i}-shadow`, `Shadow ${c.name}`, `Discover a shadow ${c.name}.`, (s) => !!((s.persist.discovered[i] || 0) & 32), 8 + 3 * c.rarity);
  });
  // Rare events: the first time, and all 5 scenes.
  RARE_EVENTS.forEach((ev) => {
    add(`ev-${ev.id}`, ev.name, `See ${ev.name}.`, (s) => !!s.persist.scenes[ev.id], 10);
    add(`ev-${ev.id}-all`, `${ev.name}: Complete`, `See all 5 ${ev.name} scenes.`, (s) => (s.persist.scenes[ev.id] || 0) === 31, 40);
  });
  // Potions: one of each kind.
  POTIONS.kinds.forEach((k) => add(`potion-${k.id}`, `${k.name} Taster`, `Drink a ${k.name} potion.`, (s) => (st(s).potionByKind[k.id] || 0) > 0, 3));
  // Families: finish a world in each.
  FAMILIES.forEach((f) => add(`fam-${f.id}`, `${f.name} Visitor`, `Reach a ${f.name} world.`, (s) => s.order.slice(0, s.world).some((b) => BIOMES[b].family === f.id), 4 + f.id));
  const blockKinds = MATERIALS.filter((m) => !m.air && !m.core).length;
  [[1, 'First Find'], [5, 'Pocket Museum'], [10, 'Block Binder'], [20, 'Rock Collector'], [30, 'Curator'], [blockKinds, 'Every Block']].forEach(([n, name], k) =>
    add(`bfound-${k}`, name, n === blockKinds ? 'Collect every kind of block.' : n === 1 ? 'Collect your first block.' : `Collect ${n} kinds of blocks.`, (s) => Object.keys(s.persist.blocksFound).length >= n, 3 + 4 * k));
  add('bfound-ores', 'Ore Hunter', 'Collect every ore.', (s) => MATERIALS.filter((m) => m.ore).every((m) => s.persist.blocksFound[m.name]), 20);
  add('bfound-liquids', 'Splash Collector', 'Collect every liquid.', (s) => MATERIALS.filter((m) => m.liquid).every((m) => s.persist.blocksFound[m.name]), 15);
  add('bfound-gems', 'Gem Keeper', 'Collect every gem block.', (s) => MATERIALS.filter((m) => m.gem).every((m) => s.persist.blocksFound[m.name]), 20);
  add('kuchu', 'Kuchu in Love', 'A male villager earns the name Kuchu.', (s) => !!s.persist.special.kuchu, 15);
  add('puchu', 'Puchu in Love', 'A female villager earns the name Puchu.', (s) => !!s.persist.special.puchu, 15);
  add('kuchupuchu', 'Kuchu Puchu', 'Find the Kuchu Puchu easter egg.', (s) => !!s.persist.special.pair, 30);
  add('villager-m', 'Kuchu', 'Place a male villager.', (s) => (s.persist.stats.villagers || {}).m > 0, 2);
  add('villager-f', 'Puchu', 'Place a female villager.', (s) => (s.persist.stats.villagers || {}).f > 0, 2);
  const tier = (key, stat, list) => list.forEach(([n, name, desc], k) => add(`${key}-${k}`, name, desc, (s) => (s.persist.stats[stat] || 0) >= n, 2 + 3 * k));
  tier('knock', 'knocks', [[1, 'Knock Knock', 'Knock on a door.'], [10, 'Good Neighbor', 'Knock on 10 doors.'], [50, 'Door to Door', 'Knock on 50 doors.'], [200, 'Town Crier', 'Knock on 200 doors.']]);
  for (const [tpl, nm] of [['hut', 'Hut'], ['house', 'House'], ['tower', 'Tower']]) add(`knock-${tpl}`, `${nm} Visit`, `Knock on a ${tpl} door.`, (s) => !!(s.persist.knocked || {})[tpl], 4);
  add('knock-home', 'Anyone Home?', 'Knock on the Kuchu Puchu home.', (s) => (s.persist.stats.knockHome || 0) > 0, 10);
  tier('cloud', 'cloudsPoofed', [[1, 'Poof!', 'Poof a cloud.'], [10, 'Cloud Popper', 'Poof 10 clouds.'], [50, 'Clear Skies', 'Poof 50 clouds.'], [150, 'Weather Maker', 'Poof 150 clouds.']]);
  tier('skyclear', 'skiesCleared', [[1, 'Blue Sky', 'Poof every cloud on the planet at once.'], [5, 'Sky Sweeper', 'Clear the whole sky 5 times.']]);
  tier('bird', 'birds', [[1, 'Shoo, Bird', 'Startle a bird.'], [25, 'Bird Watcher', 'Startle 25 birds.'], [100, 'Flock Friend', 'Startle 100 birds.']]);
  tier('hi', 'friendTaps', [[5, 'Friendly', 'Say hi to companions 5 times.'], [50, 'Best Friends', 'Say hi to companions 50 times.']]);
  tier('dragonpet', 'dragonTaps', [[1, 'Dragon Tamer', 'Tap a visiting dragon.']]);
  tier('heal', 'healsSeen', [[1, 'It Grew Back', 'Watch a block heal itself.']]);
  add('caves-1', 'Hollow Earth', 'Open a hidden cave.', (s) => st(s).caves > 0, 3);
  add('caves-50', 'Cave Diver', 'Open 50 hidden caves.', (s) => st(s).caves >= 50, 12);
  add('struct-1', 'Demolition Day', 'Remove a whole structure.', (s) => st(s).structuresCleared > 0, 4);
  add('struct-100', 'Builder in Reverse', 'Remove 100 structures.', (s) => st(s).structuresCleared >= 100, 20);
  add('complete', 'Completionist', 'Earn every other achievement.', (s) => list.every((a) => a.id === 'complete' || s.persist.ach[a.id]), 500);
  return list;
}

export function claimAchievement(state, id) {
  const P = state.persist;
  const a = ACHIEVEMENTS.find((x) => x.id === id);
  if (!a || !P.ach[id]) return { ok: false, reason: 'not-earned' };
  if (P.claimed[id]) return { ok: false, reason: 'claimed' };
  P.claimed[id] = true;
  addGems(state, a.gems);
  return { ok: true, gems: a.gems };
}
export function unclaimed(state) { return Object.keys(state.persist.ach).filter((id) => !state.persist.claimed[id]).length; }

function popcount(m) { let c = 0; while (m) { c += m & 1; m >>>= 1; } return c; }
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

export function checkAchievements(state, now) {
  const got = state.persist.ach;
  for (const a of ACHIEVEMENTS) {
    if (got[a.id]) continue;
    if (a.test(state)) {
      got[a.id] = now || state.now || 1;   // earned; the gems wait for a tap
      state.events.push({ kind: 'achievement', id: a.id });
    }
  }
}

// ---------- Saves ----------

// The world is regenerated from the seed. Only changes are stored:
// a bitset of broken cells, partial damage, and opened chests.
export function serialize(state) {
  const w = state._w;
  const gen = w.orig;
  const bits = new Uint8Array(Math.ceil(w.N / 8));
  const damaged = [];
  for (let i = 0; i < w.N; i++) {
    if (gen.type[i] !== 0 && w.type[i] === 0) bits[i >> 3] |= 1 << (i & 7);
    // Partial damage is not saved: it heals within 30 s anyway.
  }
  const level = { ...state.level, broken: b64(bits), damaged, chestsOpened: w.chests.map((c) => (c.opened ? 1 : 0)),
    structDamaged: w.structures.map((s) => (s.damaged ? 1 : 0)), snap: snapshotWorld(w) };
  const body = JSON.stringify({ ...state, level });
  return JSON.stringify({ v: SAVE_VERSION, hash: cyrb53(body), body });
}

export const MIGRATIONS = {
  // 1: (data) => data  — add a function here when SAVE_VERSION goes up.
};

export function deserialize(text) {
  let wrap;
  try { wrap = JSON.parse(text); } catch { return { ok: false, reason: 'parse' }; }
  if (!wrap || typeof wrap.body !== 'string') return { ok: false, reason: 'shape' };
  if (cyrb53(wrap.body) !== wrap.hash) return { ok: false, reason: 'hash' };
  let data;
  try { data = JSON.parse(wrap.body); } catch { return { ok: false, reason: 'parse' }; }
  for (let v = data.v; v < SAVE_VERSION; v++) {
    if (!MIGRATIONS[v]) return { ok: false, reason: 'no-migration' };
    data = MIGRATIONS[v](data);
  }
  if (data.v > SAVE_VERSION) return { ok: false, reason: 'newer' };
  const state = validate(data);
  if (!state) return { ok: false, reason: 'invalid' };
  return { ok: true, state };
}

// Repair or reject bad fields. Returns a live state or null.
function validate(d) {
  const num = (x, def = 0) => (Number.isFinite(x) && x >= 0 ? x : def);
  if (typeof d.seed !== 'string' || !Number.isInteger(d.world) || d.world < 1) return null;
  const fresh = newRun(d.seed);
  const state = fresh;
  state.world = d.world;
  const P = d.persist || {};
  Object.assign(state.persist, {
    shards: num(P.shards), gems: num(P.gems), lifetimeGems: num(P.lifetimeGems),
    discovered: obj(P.discovered), unlocked: obj(P.unlocked), scenes: obj(P.scenes),
    quirks: obj(P.quirks), keepsakes: obj(P.keepsakes), ach: obj(P.ach),
    special: { kuchu: false, puchu: false, pair: false, ...obj(P.special) },
    discoveredAt: obj(P.discoveredAt), blocksFound: obj(P.blocksFound), claimed: obj(P.claimed),
    stats: { ...newStats(), ...obj(P.stats) },
  });
  if (d.meta && d.meta.settings) Object.assign(state.meta.settings, d.meta.settings);
  if (d.meta && Number.isFinite(d.meta.lastSeen)) state.meta.lastSeen = d.meta.lastSeen;
  const L = d.level;
  // The planet comes from the save's snapshot, so a newer generator cannot change it.
  const snapWorld = L && L.snap ? worldFromSnapshot(L.snap, d.seed) : null;
  startLevel(state, snapWorld);
  if (!L || L.world !== d.world) return state; // a bad level starts the world again
  state.restoredFrom = snapWorld ? 'snapshot' : 'seed';
  const w = state._w;
  const keep = ['blocks', 'time', 'secAcc', 'nextUnit', 'potions', 'guard', 'pair', 'eventsDone', 'deployed', 'endOffered', 'offer', 'rewardTaken', 'lastTap'];
  for (const k of keep) if (L[k] !== undefined) state.level[k] = L[k];
  if (Array.isArray(L.bought) && L.bought.length === CREW.types.length) state.level.bought = L.bought.map((x) => num(x));
  if (Array.isArray(L.tools) && L.tools.length === 3) state.level.tools = L.tools.map((t) => Math.min(8, Math.floor(num(t))));
  if (Array.isArray(L.rng) && L.rng.length === 4) { state.level.rng = L.rng; state._rng.setState(L.rng); }
  // Apply broken cells and damage.
  const bits = unb64(L.broken || '');
  for (let i = 0; i < w.N; i++) if (bits[i >> 3] & (1 << (i & 7))) { w.type[i] = 0; w.hp[i] = 0; }
  const dmg = Array.isArray(L.damaged) ? L.damaged : [];
  for (let k = 0; k + 1 < dmg.length; k += 2) {
    const i = dmg[k], h = dmg[k + 1];
    if (Number.isInteger(i) && i >= 0 && i < w.N && w.type[i] && Number.isFinite(h) && h > 0) w.hp[i] = Math.min(w.hp[i], h);
  }
  (L.chestsOpened || []).forEach((o, k) => { if (w.chests[k]) w.chests[k].opened = !!o; });
  (L.structDamaged || []).forEach((o, k) => { if (w.structures[k]) w.structures[k].damaged = !!o; });
  // Rebuild reach from the outside, then the frontier.
  w.reach.fill(0);
  let qt = 0;
  const G = w.G;
  for (let i = 0; i < w.N; i++) {
    if (w.type[i] !== 0) continue;
    const [x, y, z] = coords(w, i);
    if (x === 0 || y === 0 || z === 0 || x === G - 1 || y === G - 1 || z === G - 1) { w.reach[i] = 1; w.queue[qt++] = i; }
  }
  floodReach(w, w.queue, 0, qt);
  buildFrontier(w);
  // Units: keep the ones that stand in reachable air.
  state.level.units = (Array.isArray(L.units) ? L.units : []).filter((u) =>
    u && Number.isInteger(u.type) && u.type >= 0 && u.type < CREW.types.length &&
    Number.isInteger(u.pos) && u.pos >= 0 && u.pos < w.N && w.type[u.pos] === 0)
    .map((u) => ({ id: u.id, type: u.type, gender: u.gender, pos: u.pos, target: -1, travel: num(u.travel), budget: 0 }));
  // dealt must match the world. Recount it from hp.
  let left = 0;
  for (let i = 0; i < w.N; i++) left += w.hp[i];
  state.level.dealt = Math.max(0, w.totalHp - left);
  return state;
}

function obj(x) { return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; }
function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return typeof btoa === 'function' ? btoa(s) : Buffer.from(bytes).toString('base64');
}
function unb64(str) {
  if (typeof atob === 'function') { const s = atob(str); const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
  return new Uint8Array(Buffer.from(str, 'base64'));
}

// ---------- Developer tools (also used by tests) ----------

// Dig frontier blocks until progress reaches share. Pays shards like normal digging.
export function devDigTo(state, share) {
  const w = state._w;
  let guard = 0;
  while (progress(state) < share && w.frontier.size && guard++ < w.N) {
    const cell = w.frontier.values().next().value;
    applyDamage(state, cell, w.hp[cell] + 1, 'dev');
  }
  checkGate(state);
}

export function devBreak(state, cell) {
  const w = state._w;
  if (isDiggable(w.type[cell])) applyDamage(state, cell, w.hp[cell] + 1, 'dev');
}
