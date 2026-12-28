// Kyoob: game rules. Pure and deterministic. No page, no clock, no storage.
// The caller passes time (dt in seconds) and the real date (now, in ms) for records only.
import { GAME, ECONOMY, TOOLS, CREW, CHESTS, POTIONS, RARE_EVENTS, RARITY, VARIANTS, VARIANT_WEIGHTS, REWARDS, BUFFS, LIGHTNING } from './content.js';
import { MATERIALS, MAT, FAMILIES, BIOMES, COMPANIONS, CREW_QUIRKS, KEEPSAKES, ACH_TIERS, ACH_WORDS, WEATHER } from './data.js';
import { makeRng, cyrb53, rngFirst } from './rng.js';
import { generateWorld, floodReach, isDiggable, coords, NEIGHBORS6, FACES, snapshotWorld, worldFromSnapshot, fromB64 } from './world.js';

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

export function newRun(seed = String(Date.now()), worldObj = null, worldNo = 1) { // worldObj, worldNo: save loading only
  const state = {
    v: SAVE_VERSION,
    seed,
    order: biomeOrder(seed),
    world: worldNo,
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
      // Block wallet (design-r7 item 1, owner decision): balance of a block kind =
      // stats.matBlocks[name] (lifetime dug, never goes down) − blockSpent[name] (spent on upgrades).
      // Only the spent side is stored, so the wallet can never drift from the lifetime count, and an
      // old save without this field starts with balance = lifetime. Nothing spends yet (release E2).
      blockSpent: {},     // material name -> blocks spent
    },
    meta: { lastSeen: 0, settings: { sky: 'auto', sound: true, music: true, fps: '0', gfx: '', reduceMotion: false, haptics: true, textSize: '1' } },
    level: null,
  };
  startLevel(state, worldObj);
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
    star: null,           // X2: Star Shower's star block { cell, gems }, gems not paid yet (tap or world end)
    eventsDone: {},
    deployed: {},         // species -> { variant, cell }
    endOffered: false,
    gifted: false,        // R1: companion gifts paid at this planet's gate (exactly once)
    companionGift: 0,     // R1: the gems those gifts paid (world-end summary)
    offer: null,
    rewardTaken: null,
    lastTap: -1e9,
    cavesOpened: {},      // real cave id -> true once it opened (one notice per cave)
    blockStart: null,     // tool group -> wallet balance at world start (E2 block prices); set below
    pendingGems: 0,       // E2.1: last world's reward gems not paid yet (10% per 10% of this world's dig)
    pendingTotal: 0,      // the reward gems this world started with
    rewardPending: 0,     // reward taken at this world's end, moved to the next world's pendingGems
    broken: null, damaged: null, chestsOpened: null, chestsFound: null, // only used by saves
    flowQ: [],            // L2: liquid cells to check for flow, in order (saved, so a load continues mid-flow)
    flowSide: {},         // L2: cell -> sideways moves this liquid made since it last fell (≤ FLOW.side)
    obsFormed: { n: 0, hp: 0 }, // L2: obsidian formed in this world (blocks, hit points): part of the totals, saved
    fallQ: [],            // L3: sand/gravel cells to check for a fall, in order (saved: a load continues mid-fall)
    fallWait: [],         // L3: falling blocks held above crew, chests or companions (re-checked each second)
    fallAcc: 0,           // L3: time toward the next fall tick (FALL.tick)
    scooped: [],          // R9-L: air cells a liquid was dug out of: no sideways inflow (saved), so a scoop stays a dent
    peakProgress: 0,      // L2: shown progress before obsidian raised the totals (the bar never goes down)
    rng: makeRng(`${state.seed}:level:${state.world}`).state(),
  };
  attachWorld(state, worldObj || generateWorld(state.seed, state.world, biomeId));
  state.level.blockStart = groupBalances(state);
}
// Wallet balance of each tool group: { shovel, pick, axe }.
export function groupBalances(state) {
  return Object.fromEntries(TOOLS.classes.map((g) => [g, groupBalance(state, g)]));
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
  w.groupCount = groupCounts(w.orig.type);             // tool block prices (derived, never saved)
  buildFrontier(w);
  buildVibe(w);
  Object.defineProperty(state, 'weather', { value: Array(6).fill('clear'), writable: true, enumerable: false, configurable: true });
  Object.defineProperty(state, '_wxPeriod', { value: Array(6).fill(NaN), writable: true, enumerable: false, configurable: true });
  updateWeather(state);
}

// ---------- Weather (W1) ----------
// Each face has its own weather, which changes every GAME.weatherSec of world time (level.time).
// Faces are staggered by weatherSec / 6, so they change at different times. The kind is a pure
// function of (seed, world, face, period) through WEATHER[family] weights, drawn from its own
// rng stream (`seed:weather:world:face:period`): no other stream moves, nothing is saved, and the
// 1 s steps and the coarse catch-up give the same timeline. Its one rule effect is lightning (W3, below).
// state.weather (6 kinds, never saved) is the current weather; the view reads it.
const _wxR = new Float64Array(4); // scratch draws (weatherKind, strikeOf)
export function weatherPeriod(face, time) { return Math.floor((time + face * GAME.weatherSec / 6) / GAME.weatherSec); }
export function weatherKind(state, face, period) {
  const list = WEATHER[state._w.family] || WEATHER[0];
  const r = rngFirst(`${state.seed}:weather:${state.world}:${face}:${period}`, 1, _wxR)[0]; // = makeRng(key)()
  return list[rngPickWeighted(list, r)][0];
}
function rngPickWeighted(list, r) {
  const tot = list.reduce((a, [, x]) => a + x, 0);
  let left = r * tot;
  for (let i = 0; i < list.length; i++) { left -= list[i][1]; if (left < 0) return i; }
  return list.length - 1;
}
export function weatherAt(state, face, time) { return weatherKind(state, face, weatherPeriod(face, time)); }
// Refresh state.weather for level.time; draws a new kind only when a face's period changes.
function updateWeather(state) {
  const t = state.level.time;
  for (let f = 0; f < 6; f++) {
    const p = weatherPeriod(f, t);
    if (p !== state._wxPeriod[f]) { state._wxPeriod[f] = p; state.weather[f] = weatherKind(state, f, p); }
  }
}

// ---------- Lightning (W3) ----------
// A rain storm (rain on a LIGHTNING family) gives each face period LIGHTNING.chance of one strike,
// at a whole second inside the period. Everything about the strike (if, when, where it aims) comes
// from its own stream `seed:weather:world:face:period:strike`: no other stream moves. The step
// runs the strikes whose time falls in (time before the step, time after], in time order, so a
// coarse catch-up gives the same strike times as 1 s steps (catchUp also ends a crew step at each
// strike; the cells may differ, as the coarse crew work is approximate), and a reload (level.time
// is saved) never repeats one. Nothing new is saved.
// Returns { t, a, b } (t: world time; a, b: the aim point on the face, -1..1) or null.
export function strikeOf(state, face, period) {
  if (!LIGHTNING.families.includes(state._w.family) || weatherKind(state, face, period) !== 'rain') return null;
  const r = rngFirst(`${state.seed}:weather:${state.world}:${face}:${period}:strike`, 4, _wxR); // = the first 4 of makeRng(key)
  if (r[0] >= LIGHTNING.chance) return null;
  const W = GAME.weatherSec;
  const t = period * W - face * W / 6 + 1 + Math.floor(r[1] * (W - 1)); // never on the period's first instant
  return { t, a: r[2] * 2 - 1, b: r[3] * 2 - 1 };
}
// Strikes with t0 < t <= t1, in time order (then face). Bounded: 6 faces × the periods in the span.
function strikesIn(state, t0, t1) {
  let out = null;
  for (let f = 0; f < 6; f++) {
    for (let p = weatherPeriod(f, t0), p1 = weatherPeriod(f, t1); p <= p1; p++) {
      const s = strikeOf(state, f, p);
      if (s && s.t > t0 && s.t <= t1) { s.face = f; (out || (out = [])).push(s); }
    }
  }
  if (out && out.length > 1) out.sort((x, y) => x.t - y.t || x.face - y.face);
  return out;
}
// Cells a strike must not hit or touch: crew, companions, closed chests, the pair, the guard and
// every structure's door. The pair's home cells are checked by structure id.
function strikeGuard(state) {
  const busy = w3Kept(state), L = state.level;
  for (const u of L.units) busy.add(u.pos);
  for (const v of Object.values(L.deployed)) if (v && v.cell >= 0) busy.add(v.cell);
  return busy;
}
// The W3 cells that are not crew or companions: closed chests, the pair, the guard and every door
// (guardedCell adds the pair's home walls).
function w3Kept(state) {
  const w = state._w, L = state.level, kept = new Set();
  for (const c of w.chests) if (!c.opened) kept.add(c.cell);
  if (L.pair && L.pair.cell >= 0) kept.add(L.pair.cell);
  if (L.guard && L.guard.cell >= 0) kept.add(L.guard.cell);
  if (L.guard) kept.add(L.guard.x + w.G * (L.guard.y + w.G * L.guard.z));
  for (const st of w.structures) if (st.door >= 0) kept.add(st.door);
  return kept;
}
// R3.1: a single crew placement (the player's tap) may not use a W3 kept cell. Crew and companions
// may still share a stand with a new unit, as before. placeCrewBatch (the tap's path) checks it;
// placeCrew stays as it is (the balance bot and older tests place through it).
// The pair's home rooms are air (only walls carry the structure id), so they are added here.
export function placeProtected(state, cell) {
  if (cell < 0 || cell >= state._w.N) return false;
  const home = pairHome(state);
  if (home >= 0 && state._w.structures.some((st) => st.id === home && st.room.includes(cell))) return true;
  return guardedCell(state, cell, w3Kept(state), home);
}
// The pair's home structure id, or -1.
function pairHome(state) { const p = state.level.pair; return p && !p.homeless && p.structure >= 0 ? p.structure : -1; }
// One cell of the W3 list: in busy (strikeGuard) or a room cell of the pair's home. Lightning must
// not hit or touch one; R3's batch fill never stands a unit in one.
function guardedCell(state, j, busy, home = pairHome(state)) {
  return busy.has(j) || (home >= 0 && state._w.struct[j] === home);
}
export function strikeAllowed(state, cell, busy = strikeGuard(state)) {
  const w = state._w, G = w.G, home = pairHome(state);
  const [x, y, z] = coords(w, cell);
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const nx = x + dx, ny = y + dy, nz = z + dz;
    if (nx < 0 || ny < 0 || nz < 0 || nx >= G || ny >= G || nz >= G) continue;
    if (guardedCell(state, nx + G * (ny + G * nz), busy, home)) return false;
  }
  return true;
}
const _sc = [0, 0, 0];
// The face of a cell: the axis of its largest offset from the planet center (as buildVibe).
function faceOfCell(w, i) {
  const [x, y, z] = coords(w, i), h = w.G / 2;
  const c0 = x - h + 0.5, c1 = y - h + 0.5, c2 = z - h + 0.5, a0 = Math.abs(c0), a1 = Math.abs(c1), a2 = Math.abs(c2);
  const ax = a0 >= a1 ? (a0 >= a2 ? 0 : 2) : (a1 >= a2 ? 1 : 2);
  return ax * 2 + ((ax === 0 ? c0 : ax === 1 ? c1 : c2) > 0 ? 1 : 0);
}
// The frontier cells of face f nearest the aim point (a, b), at most n: by distance across the face,
// then the highest first, then the cell index (the frontier's order never matters).
function strikeCandidates(state, f, a, b, n) {
  const w = state._w, F = FACES[f], G = w.G, h = G / 2, best = [];
  if (!w.cellFace) { w.cellFace = new Int8Array(w.N); for (let i = 0; i < w.N; i++) w.cellFace[i] = faceOfCell(w, i); } // derived, never saved
  const pa = a * h, pb = b * h, cf = w.cellFace, c = _sc;
  for (const i of w.frontier) {
    if (cf[i] !== f || isLiquid(w.type[i])) continue; // R9-L: lightning strikes solid blocks only
    c[0] = i % G; c[1] = ((i / G) | 0) % G; c[2] = (i / (G * G)) | 0;
    const du = c[F.u] - h + 0.5 - pa, dv = c[F.v] - h + 0.5 - pb;
    const d = du * du + dv * dv, ht = (c[F.axis] - h + 0.5) * F.sign;
    if (best.length === n) { const l = best[n - 1]; if (d > l.d || (d === l.d && (ht < l.ht || (ht === l.ht && i > l.i)))) continue; }
    let k = best.length < n ? best.length : n - 1;
    while (k > 0) { const q = best[k - 1]; if (q.d < d || (q.d === d && (q.ht > ht || (q.ht === ht && q.i < i)))) break; best[k] = q; k--; }
    best[k] = { d, ht, i };
  }
  return best.map((x) => x.i);
}
// One strike on face f aimed at (a, b): the first allowed candidate breaks; shards go to the player
// like a crumble (source 'weather'); it counts in Dug and progress, never as found by the player.
// t: the strike's time (for the event). Returns the cell, or -1 (no allowed cell: no strike).
function strike(state, f, a, b, t) {
  const w = state._w;
  const busy = strikeGuard(state);
  const cell = strikeCandidates(state, f, a, b, LIGHTNING.tries).find((c) => strikeAllowed(state, c, busy));
  if (cell === undefined) return -1;
  const mat = MATERIALS[w.type[cell]].name, s0 = state.persist.shards;
  const st = state.persist.stats;
  st.lightning = (st.lightning || 0) + 1;
  state.events.push({ kind: 'lightning', cell, face: f, mat, t, shards: 0 }); // t: the strike's own time (inside this step)
  const ev = state.events[state.events.length - 1];
  applyDamage(state, cell, w.hp[cell] + 1, 'weather');
  ev.shards = state.persist.shards - s0; // the struck block and any loose piece that fell with it
  return cell;
}
// The first strike time in (t0, t1], or -1. Scans in windows of 2 periods, so a long span stops
// at the first strike (cost: the periods up to it).
function nextStrikeTime(state, t0, t1) {
  if (!LIGHTNING.families.includes(state._w.family)) return -1;
  for (let a = t0; a < t1;) {
    const b = Math.min(t1, a + 2 * GAME.weatherSec);
    const list = strikesIn(state, a, b);
    if (list) return list[0].t;
    a = b;
  }
  return -1;
}
function stepLightning(state, t0, t1, env) {
  if (env.lightning === false || !(t1 > t0)) return;
  const list = strikesIn(state, t0, t1);
  if (!list) return;
  const stopAt = GAME.gate * state._w.totalHp; // offline, nothing digs past the world end (as the crew)
  for (const s of list) { if (!env.online && state.level.dealt >= stopAt) return; strike(state, s.face, s.a, s.b, s.t); }
}
// Dev and tests: a strike on face f now, aimed at (a, b) (default: the face center).
export function devStrike(state, f, a = 0, b = 0) { return strike(state, f, a, b, state.level.time); }

// Face vibe: each face's top 3 ground layers and its structure blocks. As they break, the
// face's weather, life and clouds fade in proportion. Always built from the PRISTINE world
// (w.orig.type and the outside air of the generated world), never from the current cells:
// a loaded save applies its broken cells after this, and a snapshot world has no reach yet.
function buildVibe(w) {
  const G = w.G, N = w.N, h = G / 2;
  const type = w.orig ? w.orig.type : w.type;
  // Pristine outside air: flood from the grid border through air. Closed caves stay out.
  const air = new Uint8Array(N);
  const q = new Int32Array(N);
  let qh = 0, qt = 0;
  for (let i = 0; i < N; i++) {
    if (type[i] !== 0) continue;
    const [x, y, z] = coords(w, i);
    if (x === 0 || y === 0 || z === 0 || x === G - 1 || y === G - 1 || z === G - 1) { air[i] = 1; q[qt++] = i; }
  }
  while (qh < qt) {
    const i = q[qh++];
    for (const n of neighbors(w, i)) if (!air[n] && type[n] === 0) { air[n] = 1; q[qt++] = n; }
  }
  // Depth from the outside air: 1, 2, 3 are the top 3 ground layers.
  const dist = new Uint8Array(N).fill(255);
  qh = 0; qt = 0;
  for (let i = 0; i < N; i++) if (air[i]) { dist[i] = 0; q[qt++] = i; }
  while (qh < qt) {
    const i = q[qh++], d = dist[i];
    if (d >= 3) continue;
    for (const n of neighbors(w, i)) if (dist[n] === 255 && type[n] !== 0) { dist[n] = d + 1; q[qt++] = n; }
  }
  const cellFace = new Int8Array(N).fill(-1), total = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < N; i++) {
    const t = type[i];
    if (!t || MATERIALS[t].core || MATERIALS[t].liquid) continue;
    if (dist[i] > 3 && !(w.struct[i] >= 0)) continue;
    const [x, y, z] = coords(w, i);
    const c = [x - h + 0.5, y - h + 0.5, z - h + 0.5];
    const ax = Math.abs(c[0]) >= Math.abs(c[1]) ? (Math.abs(c[0]) >= Math.abs(c[2]) ? 0 : 2) : (Math.abs(c[1]) >= Math.abs(c[2]) ? 1 : 2);
    const f = ax * 2 + (c[ax] > 0 ? 1 : 0);
    cellFace[i] = f; total[f]++;
  }
  w.vibeCell = cellFace; w.vibeTotal = total; w.vibeLeft = null; // vibeLeft: counted from the live cells on first read
}

// Vibe per face, 0.1 to 1: intact / original. Derived from the world, so saves never hold it.
// Cheap after the first call: breakBlock keeps the counts up to date.
export function faceVibe(state) {
  const w = state._w;
  if (!w.vibeCell) buildVibe(w);
  if (!w.vibeLeft) {
    w.vibeLeft = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < w.N; i++) { const f = w.vibeCell[i]; if (f >= 0 && w.type[i] !== 0) w.vibeLeft[f]++; }
  }
  return w.vibeTotal.map((t, f) => (t ? Math.max(GAME.vibeFloor, w.vibeLeft[f] / t) : 1));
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
// The progress the player sees: never lower than before an obsidian block joined the totals (L2).
export function shownProgress(state) { return Math.max(progress(state), state.level.peakProgress || 0); }
export function playerLevel(lifetimeGems) {
  let n = 0;
  while (lifetimeGems >= ECONOMY.levelGems(n + 1)) n++;
  return n;
}

// Potions only: they apply to all crew.
function potionEffects(state) {
  const e = { crewRate: 1, crewDamage: 1, shards: 1, runSpeed: 1, crewShards: 1 };
  for (const p of state.level.potions) {
    const k = POTIONS.kinds.find((x) => x.id === p.kind);
    e[k.stat] *= k.mult;
  }
  return e;
}

// Effects for one crew unit: potions times the companion buffs within reach of the unit
// (design-r7 item 6). Without a unit: potions times the planet-wide sum (the most any unit can get).
export function effects(state, unit) {
  const e = potionEffects(state);
  const b = unit ? buffsAt(state, unit.pos) : companionBuffs(state);
  e.crewRate *= 1 + b.hitSpeed;
  e.crewDamage *= 1 + b.hitPower;
  e.crewShards *= 1 + b.shards; // shards from crew hits only
  return e;
}

// Buff of one companion: { type, pct } (pct in whole percent), or null.
export function companionBuff(species) {
  const b = COMPANIONS[species] && COMPANIONS[species].buff;
  return b ? { type: b[0], pct: b[1] } : null;
}

// Sum of buffs from the companions (and the Kuchu Puchu pair) on this planet, per type,
// as fractions (0.12 = +12%), each capped at BUFFS.capPerType. raw: the sums before the cap.
export function companionBuffs(state) {
  return capBuffs(sumBuffs(buffSources(state), null));
}

// Buff sources on this planet: { x, y, z, r2, type, frac } per deployed companion and the pair.
// A companion without a cell (old save) has none here; validate gives it one.
export function buffSources(state) {
  const L = state.level, w = state._w, out = [];
  const add = (cell, r, type, pct) => {
    if (!Number.isInteger(cell) || cell < 0 || cell >= w.N) return;
    const [x, y, z] = coords(w, cell);
    out.push({ x, y, z, r2: r * r, type, frac: pct / 100 });
  };
  for (const key of Object.keys(L.deployed || {}).sort((a, b) => a - b)) {
    const b = companionBuff(Number(key));
    if (b) add(L.deployed[key].cell, BUFFS.radius, b.type, b.pct);
  }
  if (L.pair && !L.pair.homeless) add(L.pair.cell, BUFFS.pairRadius, BUFFS.pair[0], BUFFS.pair[1]);
  return out;
}

// Raw sums per type from the sources that reach `cell` (all of them when cell is null).
function sumBuffs(src, w, cell) {
  const raw = { hitSpeed: 0, hitPower: 0, shards: 0 };
  let x = 0, y = 0, z = 0;
  if (cell != null) [x, y, z] = coords(w, cell);
  for (const s of src) {
    if (cell != null && (s.x - x) ** 2 + (s.y - y) ** 2 + (s.z - z) ** 2 > s.r2 + 1e-9) continue;
    raw[s.type] += s.frac;
  }
  return raw;
}

function capBuffs(raw) {
  const cap = BUFFS.capPerType;
  const out = { hitSpeed: Math.min(cap, raw.hitSpeed), hitPower: Math.min(cap, raw.hitPower), shards: Math.min(cap, raw.shards) };
  out.capped = { hitSpeed: raw.hitSpeed >= cap - 1e-9, hitPower: raw.hitPower >= cap - 1e-9, shards: raw.shards >= cap - 1e-9 };
  out.raw = raw;
  return out;
}

// Buffs a crew unit standing at `cell` gets: the sum of the companions within reach, capped per type.
export function buffsAt(state, cell, src = buffSources(state)) {
  return capBuffs(sumBuffs(src, state._w, cell));
}

// Crew effects for unit u from potion effects pe and the step's buff sources.
function crewEffects(state, u, pe, src) {
  const b = buffsAt(state, u.pos, src);
  return { crewRate: pe.crewRate * (1 + b.hitSpeed), crewDamage: pe.crewDamage * (1 + b.hitPower), crewShards: pe.crewShards * (1 + b.shards) };
}

// A deterministic stand cell for a companion with no cell (old saves): a reachable air cell
// next to the frontier, picked from the sorted frontier by the species number.
function fallbackCompanionCell(w, species) {
  const fr = [...w.frontier].sort((a, b) => a - b);
  for (let k = 0; k < fr.length; k++) {
    const f = fr[(species * 7919 + k) % fr.length];
    for (const n of neighbors(w, f)) if (w.type[n] === 0 && w.reach[n]) return n;
  }
  return -1;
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

// heals: false for a TNT blast: its damage stays until the block is dug (the 5 s crew heal would
// take back the overflow damage on a blast's neighbors; blasts keep the damage a second).
function applyDamage(state, cell, amount, source, crewShards = 1, heals = true) {
  const w = state._w, L = state.level;
  const before = w.hp[cell];
  const dealt = Math.min(amount, before);
  w.hp[cell] = before - dealt;
  if (inTotals(w, w.type[cell])) L.dealt += dealt; // R9-L: an older world's liquids are not in its totals
  if (source === 'player' || source === 'crew') {
    const h = heals ? L.hurt[cell] || (L.hurt[cell] = [0, 0, 0, 0]) : null;
    if (source === 'player') { if (h) { h[0] += dealt; h[1] = L.time; } } else {
      if (h) { h[2] += dealt; h[3] = L.time; }
      // Crew hits for the view (flying shards). Kept on the world object, so saves never hold it.
      const ch = w.crewHits || (w.crewHits = []);
      if (ch.length < 24) ch.push(cell);
    }
  }
  const st = state.persist.stats;
  st.dealt += dealt;
  const mat = MATERIALS[w.type[cell]];
  const shards = dealt * mat.value * potionEffects(state).shards * (source === 'crew' ? crewShards : 1);
  state.persist.shards += shards;
  st.shardsLife += shards;
  if (w.hp[cell] <= 1e-6) {
    breakBlock(state, cell, source);
    return true;
  }
  return false;
}

// R9-L: a block counts toward the world's progress (totalHp) unless it is a liquid in a world
// from an older save (w.liquidsCount false): that world keeps its saved totals.
function inTotals(w, t) { return w.liquidsCount || !MATERIALS[t].liquid; }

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
  // R9-L: a liquid is dug like any block (Dug, achievements). Its volume is gone: flow never
  // creates volume, so every body of liquid empties after as many breaks as it has cells.
  st.blocks++;
  L.blocks = (L.blocks || 0) + 1;
  st.matBlocks[name] = (st.matBlocks[name] || 0) + 1;
  if (MATERIALS[t].liquid) scoopMark(state, cell, true);
  state.events.push({ kind: 'break', cell, mat: name, source });
  if (L.flowSide && L.flowSide[cell] !== undefined) delete L.flowSide[cell];
  if (w._blastHurt) w._blastHurt.delete(cell);

  openAir(state, cell);
  // L2: liquid next to the new air may flow into it (checked by stepFlow, in queue order).
  for (const n of neighbors(w, cell)) if (isLiquid(w.type[n])) flowPush(state, n);
  pushAbove(state, cell); // L3: sand or gravel resting on this cell falls

  if (w.vibeLeft && w.vibeCell[cell] >= 0) w.vibeLeft[w.vibeCell[cell]]--;

  // Chest inside this block: it is found, not opened. Only the player's tap opens it.
  const idx = w.chests.findIndex((c) => c.cell === cell && !c.found && !c.opened);
  if (idx >= 0) { w.chests[idx].found = true; state.events.push({ kind: 'chestFound', cell, idx }); }

  // Loose blocks: a piece that lost its last link to the planet crumbles (see settle).
  if (source !== 'crumble') settle(state, cell);

  structCheck(state, cell);
}

// Structures: a pair leaves when its home has no blocks left. Counted once per structure
// (s.cleared, saved): sand that falls into a cleared structure's cell and is dug again does not
// clear it twice. moved: a block only fell out of the cell (L3): the home is not damaged by that.
function structCheck(state, cell, moved = false) {
  const w = state._w, L = state.level, st = state.persist.stats;
  const sid = w.struct[cell];
  if (sid >= 0) {
    const s = w.structures[sid];
    if (!moved) s.damaged = true;
    if (s.cleared) return;
    if (s.cells.every((c) => w.type[c] === 0 || isLiquid(w.type[c]))) { // L2: liquid that flowed in is not a block
      s.cleared = true;
      st.structuresCleared++;
      state.events.push({ kind: 'structureGone', structure: sid });
      if (L.pair && L.pair.structure === sid) { state.events.push({ kind: 'pairLeaves' }); L.pair.homeless = true; }
    }
  }
}

// Reach: a cell that just became air joins the outside air if it touches it. A cave opens with it.
function openAir(state, cell) {
  const w = state._w, L = state.level, st = state.persist.stats;
  if (touchesReach(w, cell)) {
    w.reach[cell] = 1;
    w.queue[0] = cell;
    const opened = [];
    const qt = floodReach(w, w.queue, 0, 1, opened);
    if (opened.length) {
      // Every newly reached cave cell is redrawn; only a real cave (w.caves) that has not
      // opened before gives a notice, once. Tiny pockets open silently.
      state.events.push({ kind: 'caveAir', cells: opened });
      const done = L.cavesOpened;
      for (const c of opened) {
        const id = w.caveId[c];
        if (id < 0 || done[id]) continue;
        done[id] = true;
        st.caves++;
        state.events.push({ kind: 'cave', id, mouth: cell, n: Object.keys(done).length, of: w.caves.length });
        // K2: the cave's chest is found with it (the badge shows; only the player's tap opens it).
        w.chests.forEach((ch, k) => {
          if (ch.cave !== id || ch.found || ch.opened) return;
          ch.found = true;
          state.events.push({ kind: 'chestFound', cell: ch.cell, idx: k, cave: id });
        });
      }
    }
    // All newly reached air makes its diggable neighbors part of the frontier.
    for (let k = 0; k < qt; k++) for (const n of neighbors(w, w.queue[k])) if (isDiggable(w.type[n])) w.frontier.add(n);
  }
}

// ---------- L2: liquids flow (design-r7 item 4) ----------
// When a cell next to a liquid becomes air, the liquid moves: first down (toward the core, along
// the gravity of its face: the cell's dominant axis, the same "down" the view and the cave chests
// use), else sideways into an air cell whose floor is solid. Volume is kept: the liquid cell moves
// and its old cell becomes air. One cell per liquid cell per second; at most FLOW.moves moves a
// second, the rest waits in the queue (queue order: deterministic). No grid scans.
// A liquid makes at most FLOW.side sideways moves before it falls again, so flat ground never
// keeps a liquid moving for ever. Lava next to water turns into obsidian: a normal diggable block
// that joins the world's totals (totalHp, blockCount).
export const FLOW = { moves: 64, checks: 512, side: 5 };

function flowPush(state, c) {
  const w = state._w, L = state.level;
  if (!w.flowIn) { w.flowIn = new Uint8Array(w.N); for (const q of L.flowQ) w.flowIn[q] = 1; }
  if (w.flowIn[c]) return;
  w.flowIn[c] = 1;
  L.flowQ.push(c);
}

// The cell under i along its face gravity (toward the planet center), or -1 outside the grid.
export function downOf(w, i) {
  const G = w.G, h = G / 2;
  const x = i % G, y = ((i / G) | 0) % G, z = (i / (G * G)) | 0;
  const c = [x - h + 0.5, y - h + 0.5, z - h + 0.5];
  const ax = Math.abs(c[0]) >= Math.abs(c[1]) ? (Math.abs(c[0]) >= Math.abs(c[2]) ? 0 : 2) : (Math.abs(c[1]) >= Math.abs(c[2]) ? 1 : 2);
  const p = [x, y, z]; p[ax] -= c[ax] > 0 ? 1 : -1;
  if (p[ax] < 0 || p[ax] >= G) return -1;
  return p[0] + G * (p[1] + G * p[2]);
}
// The 4 sideways neighbors of i (perpendicular to its gravity), in NEIGHBORS6 order.
function sideOf(w, i) {
  const d = downOf(w, i), G = w.G;
  const [x, y, z] = coords(w, i), out = [];
  const dAx = d < 0 ? -1 : (Math.abs(d - i) === 1 ? 0 : Math.abs(d - i) === G ? 1 : 2);
  NEIGHBORS6.forEach(([dx, dy, dz]) => {
    const ax = dx ? 0 : dy ? 1 : 2;
    if (ax === dAx) return;
    const nx = x + dx, ny = y + dy, nz = z + dz;
    if (nx < 0 || ny < 0 || nz < 0 || nx >= G || ny >= G || nz >= G) return;
    out.push(nx + G * (ny + G * nz));
  });
  return out;
}
const solidAt = (w, j) => j >= 0 && w.type[j] !== 0 && !MATERIALS[w.type[j]].liquid;

// Run the flow queue for one second. Only cells queued before this second move now.
// Returns the number of cell changes (moves and obsidian).
export function stepFlow(state) {
  const L = state.level, w = state._w, q = L.flowQ;
  if (!q.length) return 0;
  if (!w.flowIn) flowPush(state, q[0]); // builds the in-queue marks
  const busy = busyCells(state);        // liquid never flows onto crew, companions or a closed chest
  const n = q.length;
  let moves = 0, k = 0;
  while (k < n && k < FLOW.checks && moves < FLOW.moves) {
    const c = q[k++];
    w.flowIn[c] = 0;
    moves += flowCell(state, c, busy);
  }
  L.flowQ = q.slice(k);
  if (moves) state.persist.stats.flowMoves = (state.persist.stats.flowMoves || 0) + moves;
  return moves;
}

// Cells nothing may move into: crew, companions, closed chests, the pair and the guard.
function busyCells(state) {
  const L = state.level, w = state._w, busy = new Set();
  for (const u of L.units) busy.add(u.pos);
  for (const v of Object.values(L.deployed)) if (v && v.cell >= 0) busy.add(v.cell);
  for (const c of w.chests) if (!c.opened) busy.add(c.cell);
  if (L.pair && L.pair.cell >= 0) busy.add(L.pair.cell);
  if (L.guard && L.guard.cell >= 0) busy.add(L.guard.cell);
  return busy;
}

function flowCell(state, c, busy) {
  const w = state._w, L = state.level, t = w.type[c];
  if (!isLiquid(t)) return 0;
  let moves = solidify(state, c);
  if (w.type[c] !== t) return moves;
  const free = (j) => j >= 0 && w.type[j] === 0 && !busy.has(j);
  const d = downOf(w, c);
  let to = -1, side = false;
  if (free(d)) to = d;
  else if ((L.flowSide[c] || 0) < FLOW.side) {
    // R9-L: never sideways into a scooped cell: a tap on a pond leaves a dent where it hit, instead
    // of the pond sliding over and the dent showing up at its far edge.
    for (const s of sideOf(w, c)) if (free(s) && !scooped(state, s) && solidAt(w, downOf(w, s))) { to = s; side = true; break; }
  }
  if (to < 0) return moves;
  const used = side ? (L.flowSide[c] || 0) + 1 : 0;
  delete L.flowSide[c];
  if (used) L.flowSide[to] = used;
  // R9-L: the liquid keeps its hit points and damage as it moves (like a falling block, L3): a
  // half-scooped cell stays half-scooped, so a hit can never make or lose volume.
  w.type[to] = t; w.hp[to] = w.hp[c]; w.reach[to] = 0;
  w.type[c] = 0; w.hp[c] = 0;
  moveDamage(state, c, to);
  scoopMark(state, to, false); // filled from above: no longer a dent
  w.frontier.delete(c);
  if (w.vibeLeft) {   // live non-air cells per face (faceVibe): a liquid that moves on and is dug later counts once
    if (w.vibeCell[c] >= 0) w.vibeLeft[w.vibeCell[c]]--;
    if (w.vibeCell[to] >= 0) w.vibeLeft[w.vibeCell[to]]++;
  }
  state.events.push({ kind: 'flow', from: c, to, mat: MATERIALS[t].name });
  // Blocks that only touched the filled cell's air leave the frontier; the liquid joins it.
  for (const nb of neighbors(w, to)) if (w.frontier.has(nb) && !touchesReach(w, nb)) w.frontier.delete(nb);
  openAir(state, c);
  if (touchesReach(w, to)) w.frontier.add(to);
  flowPush(state, to);
  for (const nb of neighbors(w, c)) if (isLiquid(w.type[nb])) flowPush(state, nb);
  pushAbove(state, c); // L3: sand that rested on the liquid's old cell falls
  return moves + 1 + solidify(state, to);
}

// R9-L: scooped cells (L.scooped, saved; w.scoopIn: derived marks). on: mark, else clear.
function scooped(state, c) {
  const w = state._w, L = state.level;
  if (!L.scooped.length) return false;
  if (!w.scoopIn) { w.scoopIn = new Uint8Array(w.N); for (const q of L.scooped) w.scoopIn[q] = 1; }
  return w.scoopIn[c] === 1;
}
function scoopMark(state, c, on) {
  const w = state._w, L = state.level;
  if (on === scooped(state, c)) return;
  if (!w.scoopIn) w.scoopIn = new Uint8Array(w.N);
  w.scoopIn[c] = on ? 1 : 0;
  if (on) L.scooped.push(c); else L.scooped.splice(L.scooped.indexOf(c), 1);
}
// Full hit points of the block in a cell (the view's crack stage). 0 for air.
export function blockMaxHp(state, cell) { const w = state._w; return w.type[cell] ? maxHp(w, cell) : 0; }

// R9-L: a block's damage (heal record and saved blast damage) moves from cell a to cell b.
function moveDamage(state, a, b) {
  const L = state.level, w = state._w;
  if (L.hurt[a]) { L.hurt[b] = L.hurt[a]; delete L.hurt[a]; } else delete L.hurt[b];
  if (w._blastHurt) { const had = w._blastHurt.delete(a); if (had) w._blastHurt.add(b); else w._blastHurt.delete(b); }
}
// R9-L: crew target liquids like any block, flowing or not. A liquid keeps its damage when it
// moves (moveDamage), so a unit whose target flowed away only picks again (the cell is air) and no
// hit is lost or doubled. No flow-queue rule: catch-up defers flow ticks to the end of a coarse
// step, so a "skip queued liquid" rule would make offline crews dig fewer liquids than online.

// ---------- L3: sand and gravel fall (design-r7 item 4) ----------
// A block whose material has `falls` (sand, gravel) falls when the cell under it (face gravity,
// downOf) is air or liquid: one cell per FALL.tick, then it rests on the first solid cell.
// It is the same block: its hit points and damage move with it; totals, progress and block
// counts do not change. Falling into liquid swaps them: the liquid takes the block's old cell
// (volume kept) and flows on from there. A falling block never enters a busy cell (crew,
// companion, closed chest, pair, guard): it waits above it (L.fallWait, re-checked each second)
// and falls when the cell is free. A block that holds a hidden chest stays put.
// Queue order and the per-tick budget are deterministic, like the flow queue. No grid scans.
export const FALL = { tick: 0.5, moves: 32, checks: 256, sealMax: 512 };
export function isFalling(t) { return t > 0 && t < MATERIALS.length && !!MATERIALS[t].falls; }
const openBelow = (w, d) => d >= 0 && (w.type[d] === 0 || isLiquid(w.type[d]));

function fallPush(state, c) {
  const w = state._w, L = state.level;
  if (!w.fallIn) { w.fallIn = new Uint8Array(w.N); for (const q of L.fallQ) w.fallIn[q] = 1; }
  if (w.fallIn[c]) return;
  w.fallIn[c] = 1;
  L.fallQ.push(c);
}
// Every falling block that rests on cell c (its down is c) is queued.
function pushAbove(state, c) {
  const w = state._w;
  for (const n of neighbors(w, c)) if (isFalling(w.type[n]) && downOf(w, n) === c) fallPush(state, n);
}
function fallWait(state, c) {
  const L = state.level;
  if (!L.fallWait.includes(c)) L.fallWait.push(c);
}

// One fall tick: only cells queued before this tick move now. Returns the moves made.
export function stepFall(state) {
  const L = state.level, w = state._w, q = L.fallQ;
  if (!q.length) return 0;
  if (!w.fallIn) fallPush(state, q[0]); // builds the in-queue marks
  const busy = busyCells(state);
  const n = q.length;
  let moves = 0, k = 0;
  while (k < n && k < FALL.checks && moves < FALL.moves) {
    const c = q[k++];
    w.fallIn[c] = 0;
    moves += fallCell(state, c, busy);
  }
  L.fallQ = q.slice(k);
  if (moves) state.persist.stats.fallMoves = (state.persist.stats.fallMoves || 0) + moves;
  return moves;
}

// Held blocks whose cell below is free again join the queue (once a second).
function wakeFalls(state) {
  const L = state.level, w = state._w;
  if (!L.fallWait.length) return;
  const busy = busyCells(state), keep = [];
  for (const c of L.fallWait) {
    if (!isFalling(w.type[c])) continue;
    const d = downOf(w, c);
    if (!openBelow(w, d)) continue;
    if (busy.has(d)) keep.push(c); else fallPush(state, c);
  }
  L.fallWait = keep;
}

function fallCell(state, c, busy) {
  const w = state._w, L = state.level, t = w.type[c];
  if (!isFalling(t)) return 0;
  const d = downOf(w, c);
  if (!openBelow(w, d)) return 0;                  // rests on a solid block
  if (busy.has(d)) { fallWait(state, c); return 0; } // never onto crew or a chest
  if (w.chests.some((ch) => ch.cell === c && !ch.opened)) return 0; // a hidden chest holds its block
  const lt = w.type[d];                            // air or the liquid it falls into
  const lhp = w.hp[d];                             // R9-L: the liquid keeps its hit points and damage
  const hc = L.hurt[c], hd = L.hurt[d];
  const bc = w._blastHurt ? w._blastHurt.has(c) : false, bd = w._blastHurt ? w._blastHurt.has(d) : false;
  w.type[d] = t; w.hp[d] = w.hp[c]; w.reach[d] = 0;
  w.type[c] = lt; w.hp[c] = lt ? lhp : 0;
  scoopMark(state, d, false);                      // R9-L: a block filled the dent
  delete L.hurt[c]; delete L.hurt[d];
  if (hc) L.hurt[d] = hc;
  if (hd && lt) L.hurt[c] = hd;
  if (w._blastHurt) { w._blastHurt.delete(c); w._blastHurt.delete(d); if (bc) w._blastHurt.add(d); if (bd && lt) w._blastHurt.add(c); }
  if (w.vibeLeft) {                                // live non-air cells per face (faceVibe)
    if (!lt && w.vibeCell[c] >= 0) w.vibeLeft[w.vibeCell[c]]--;
    if (!lt && w.vibeCell[d] >= 0) w.vibeLeft[w.vibeCell[d]]++;
  }
  w.frontier.delete(c);
  if (lt) {
    if (L.flowSide[d] !== undefined) { L.flowSide[c] = L.flowSide[d]; delete L.flowSide[d]; }
    flowPush(state, c);
    if (touchesReach(w, c)) w.frontier.add(c);     // R9-L: the liquid is a target again
  } else openAir(state, c);
  // Blocks that only touched the filled cell's air leave the frontier; the block joins it.
  for (const nb of neighbors(w, d)) if (w.frontier.has(nb) && !touchesReach(w, nb)) w.frontier.delete(nb);
  if (touchesReach(w, d)) w.frontier.add(d);
  const d2 = downOf(w, d);
  const land = !openBelow(w, d2) || busy.has(d2);
  state.events.push({ kind: 'fall', from: c, to: d, mat: MATERIALS[t].name, land });
  if (!openBelow(w, d2)) { /* rests */ } else if (busy.has(d2)) fallWait(state, d); else fallPush(state, d);
  if (land && !lt) sealCheck(state, d);            // landing in reached air may close a pocket
  pushAbove(state, c);                             // the next block of a column follows
  structCheck(state, c, true);
  // Loose blocks (round 6 rule): a piece that hung only on this block crumbles, as after a dig.
  // The falling block itself is skipped: it is in flight (or resting on its new floor).
  settle(state, c, d);
  return 1;
}

// A block that landed in reached air at d may cut a pocket off from the outside air. Each reached
// air neighbor of d is flooded (through reached air) until it finds the sky: a cell outside the
// planet cube or on the grid border. A pocket that cannot find it is no longer reached: its cells
// lose reach and blocks that only touched it leave the frontier, so crew never target them.
// Bounded: a search stops at FALL.sealMax cells and then counts as open (big caves stay reached).
// Runs only when the block lands and d touches 2 or more reached air cells (one cannot be split
// off). A block in flight does not run it: when it moves on, openAir re-floods its old cell.
function sealCheck(state, d) {
  const w = state._w, G = w.G, lo = w.m, hi = w.m + w.P - 1;
  const nb = neighbors(w, d).filter((n) => w.type[n] === 0 && w.reach[n]);
  if (nb.length < 2) return;
  if (!w.sealMark || w.sealMark.length !== w.N) { w.sealMark = new Int32Array(w.N); w.sealGen = 0; }
  const mark = w.sealMark, gen = ++w.sealGen;
  for (const start of nb) {
    if (mark[start] === gen) continue;
    const seen = [start];
    mark[start] = gen;
    let open = false;
    for (let h = 0; h < seen.length && !open; h++) {
      const i = seen[h];
      const x = i % G, y = ((i / G) | 0) % G, z = (i / (G * G)) | 0;
      if (x < lo || y < lo || z < lo || x > hi || y > hi || z > hi || x === 0 || y === 0 || z === 0 || x === G - 1 || y === G - 1 || z === G - 1) { open = true; break; }
      if (seen.length > FALL.sealMax) { open = true; break; }
      for (const j of neighbors(w, i)) if (mark[j] !== gen && w.type[j] === 0 && w.reach[j]) { mark[j] = gen; seen.push(j); }
    }
    if (open) continue;
    for (const i of seen) w.reach[i] = 0;
    for (const i of seen) for (const j of neighbors(w, i)) if (w.frontier.has(j) && !touchesReach(w, j)) w.frontier.delete(j);
    state.events.push({ kind: 'sealed', cells: seen.length });
  }
}

// Lava next to water: the lava cell turns into obsidian. Returns the number of cells changed.
function solidify(state, c) {
  const w = state._w, t = w.type[c];
  if (t === MAT.lava) {
    for (const nb of neighbors(w, c)) if (w.type[nb] === MAT.water) { toObsidian(state, c); return 1; }
    return 0;
  }
  if (t !== MAT.water) return 0;
  let n = 0;
  for (const nb of neighbors(w, c)) if (w.type[nb] === MAT.lava) { toObsidian(state, nb); n++; }
  return n;
}
function toObsidian(state, i) {
  const w = state._w, L = state.level;
  const hp = MATERIALS[MAT.obsidian].hp * w.scale;
  L.peakProgress = Math.max(L.peakProgress || 0, progress(state)); // the bar holds while the total grows
  // R9-L: in a world that counts liquids, the lava cell's hit points still to dig leave the totals
  // (its dug part stays dug), so 100% stays reachable. The obsidian joins them as before.
  const lavaLeft = inTotals(w, MAT.lava) ? w.hp[i] : 0, lavaN = inTotals(w, MAT.lava) ? 1 : 0;
  w.type[i] = MAT.obsidian; w.hp[i] = hp; w.reach[i] = 0;
  w.totalHp += hp - lavaLeft; w.blockCount += 1 - lavaN;
  const of = L.obsFormed || (L.obsFormed = { n: 0, hp: 0 });
  of.n++; of.hp += hp - lavaLeft;      // saved: the totals keep it after the block is dug
  if (lavaN) of.lava = (of.lava || 0) + 1;
  delete L.hurt[i];
  if (w._blastHurt) w._blastHurt.delete(i);
  delete L.flowSide[i];
  if (touchesReach(w, i)) w.frontier.add(i);
  state.persist.stats.obsidian = (state.persist.stats.obsidian || 0) + 1;
  state.events.push({ kind: 'obsidian', cell: i });
}

// Full hit points of the block in a cell: its generated value, or a new block's (obsidian).
function maxHp(w, cell) {
  return w.type[cell] === w.orig.type[cell] ? w.orig.hp[cell] : MATERIALS[w.type[cell]].hp * w.scale;
}

// Loose blocks (round 6 rule): when a block breaks, each solid neighbor must still be linked,
// through solid blocks (6-neighbors), to the planet body: a cell 2 or more blocks under the
// planet's surface plane (or the core). A small piece with no link (a tree top, a roof, a
// pillar cut at its foot) crumbles at once into shards for the player, like a dug block.
// Deterministic and cheap: each search stops at GAME.looseMaxCells cells (a bigger piece
// counts as linked) or at the first anchor.
function settle(state, cell, skip = -1) {
  const w = state._w;
  const lim = GAME.looseMaxCells;
  if (!w.looseMark || w.looseMark.length !== w.N) { w.looseMark = new Int32Array(w.N); w.looseGen = 0; }
  for (const n of neighbors(w, cell)) {
    if (n === skip || w.type[n] === 0 || MATERIALS[w.type[n]].core) continue;
    const gen = ++w.looseGen, mark = w.looseMark;
    const piece = [n];
    mark[n] = gen;
    let linked = false;
    for (let h = 0; h < piece.length && !linked; h++) {
      const c = piece[h];
      if (MATERIALS[w.type[c]].core || surfaceDepth(w, c) >= GAME.looseAnchorDepth) { linked = true; break; }
      if (piece.length > lim) { linked = true; break; }
      for (const m of neighbors(w, c)) if (mark[m] !== gen && w.type[m] !== 0) { mark[m] = gen; piece.push(m); }
    }
    if (linked) continue;
    // R9-L: liquid in a cut-off piece crumbles with it, like any block (its volume is gone).
    for (const c of piece) if (isDiggable(w.type[c])) { state.persist.stats.crumbled = (state.persist.stats.crumbled || 0) + 1; applyDamage(state, c, w.hp[c] + 1, 'crumble'); }
  }
}

// ---------- Player actions ----------

// Returns a result object. ok=false gives a reason, so the UI can react.
// air: the open cell on the side of the block that the tap hit (from the renderer's pick).
// L1: water, lava and toxic are liquids: never dug.
export function isLiquid(t) { return t > 0 && t < MATERIALS.length && !!MATERIALS[t].liquid; }

export function tap(state, cell, air = -1) {
  const w = state._w, L = state.level;
  // R9-L: a liquid takes the tap like any block (shovel, its data.js hp), and every hit splashes
  // (L1 ring). A flowing cell takes hits too: its damage moves with it (flowCell), so no volume is
  // made or lost. The first splash still collects the liquid (Discovery and "Splash Collector").
  const liq = cell >= 0 && cell < w.N && isLiquid(w.type[cell]);
  if (liq) {
    const name = MATERIALS[w.type[cell]].name;
    if (!state.persist.blocksFound[name]) { state.persist.blocksFound[name] = state.now || 1; state.events.push({ kind: 'blockFound', mat: name }); }
    state.events.push({ kind: 'splash', cell, mat: name });
    if (!touchesReach(w, cell)) return { ok: true, splash: true, broke: false };
  }
  if (cell < 0 || cell >= w.N || !isDiggable(w.type[cell])) return { ok: false, reason: 'not-a-block' };
  if (!touchesReach(w, cell)) return { ok: false, reason: 'hidden' };
  // Taps hit as fast as the player taps. (A hold repeats at its own rate in the input layer.)
  // Knock on a door: only a tap into the door opening itself (the hit face looks into the door
  // cell) knocks. Wall blocks beside the door dig like any other block.
  if (air >= 0 && w.type[air] === 0) {
    const st = w.structures.find((x) => x.door === air);
    if (st && neighbors(w, cell).includes(air)) return knock(state, st);
  }
  L.lastTap = L.time;
  state.persist.stats.taps++;
  const dmg = GAME.playerHitsPerTap * toolMult(state, 'p', w.type[cell]);
  const broke = applyDamage(state, cell, dmg, 'player');
  checkGate(state);
  return liq ? { ok: true, splash: true, broke } : { ok: true, broke };
}

// Knock on a structure's door by tapping the door itself (its lantern marks it).
export function knockDoor(state, sid) {
  const w = state._w, st = w.structures[sid];
  if (!st || st.door < 0 || w.type[st.door] !== 0) return { ok: false, reason: 'no-door' };
  if (!neighbors(w, st.door).some((n) => w.struct[n] === sid && w.type[n] !== 0)) return { ok: false, reason: 'no-door' };
  return knock(state, st);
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
  if (type === TNT_TYPE) { unit.blastT = 0; unit.blastHits = 0; } // TNT blasts (saved)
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

// R3: place ×N. The price of the next n units is the exact sum of their single prices (the
// costGrowth ladder, each rounded as crewCost rounds it; no discount).
export function crewBatchCost(state, type, n) {
  const b = state.level.bought[type], base = CREW.types[type].cost;
  let sum = 0;
  for (let k = 0; k < n; k++) sum += Math.round(base * Math.pow(CREW.costGrowth, b + k));
  return sum;
}
// The n nearest free stands to airCell: reachable air cells with a solid face neighbor that are not
// on the W3 protected list (guardedCell: crew, companions, closed chests, the pair, the guard,
// doors, the pair's home walls) or a room of the pair's home, sorted by distance (squared, in cells), ties by cell index. A
// cube of radius r holds every cell within distance r, so the search grows r until n cells fit.
const BATCH_REACH = 8;
export function crewBatchSpots(state, airCell, n) {
  const w = state._w, G = w.G;
  if (airCell < 0 || airCell >= w.N || n <= 0) return [];
  const [x0, y0, z0] = coords(w, airCell);
  const busy = strikeGuard(state), home = pairHome(state);
  const rooms = new Set(home >= 0 ? (w.structures.find((st) => st.id === home) || { room: [] }).room : []); // air: no struct id
  const stand = (i) => {
    if (w.type[i] !== 0 || !w.reach[i] || guardedCell(state, i, busy, home) || rooms.has(i)) return false;
    for (const m of neighbors(w, i)) { const t = w.type[m]; if (t !== 0 && !MATERIALS[t].liquid) return true; }
    return false;
  };
  for (let r = 1; ; r++) {
    const out = [];
    for (let z = Math.max(0, z0 - r); z <= Math.min(G - 1, z0 + r); z++)
      for (let y = Math.max(0, y0 - r); y <= Math.min(G - 1, y0 + r); y++)
        for (let x = Math.max(0, x0 - r); x <= Math.min(G - 1, x0 + r); x++) {
          const d = (x - x0) ** 2 + (y - y0) ** 2 + (z - z0) ** 2, i = x + G * (y + G * z);
          if (d <= r * r && stand(i)) out.push([d, i]);
        }
    if (out.length >= n || r >= BATCH_REACH) return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, n).map((e) => e[1]);
  }
}
// One tap with ×n: n single placeCrew calls on crewBatchSpots, in order (same prices, same RNG
// draws, same events as n single taps on those cells). The tap does exactly what the bar shows
// (n units for crewBatchCost(n)) or nothing: shards short → reason 'shards' (the bar says "Need N
// more"); fewer than n free stands near the tap → reason 'room' with fit (nothing placed, nothing
// paid; the player taps a roomier spot or a smaller size).
export function placeCrewBatch(state, type, airCell, n) {
  if (n <= 1) {
    if (placeProtected(state, airCell)) return { ok: false, reason: 'bad-spot' }; // R3.1: the tap's ×1
    const c = crewCost(state, type), r = placeCrew(state, type, airCell); return r.ok ? { ok: true, placed: 1, spent: c, units: [r.unit], spots: [airCell] } : r; }
  if (!crewUnlocked(state, type)) return { ok: false, reason: 'locked' };
  const w = state._w;
  if (airCell < 0 || airCell >= w.N || w.type[airCell] !== 0 || !w.reach[airCell]) return { ok: false, reason: 'bad-spot' };
  const cost = crewBatchCost(state, type, n);
  if (state.persist.shards < cost) return { ok: false, reason: 'shards', need: cost - state.persist.shards };
  const spots = crewBatchSpots(state, airCell, n);
  if (spots.length < n) return { ok: false, reason: 'room', fit: spots.length };
  const units = [];
  for (const c of spots) units.push(placeCrew(state, type, c).unit);
  return { ok: true, placed: units.length, spent: cost, units, spots };
}

// Block wallet (see persist.blockSpent). mat: material name or index. toolClass: 'shovel' | 'pick'
// | 'axe' or its index 0..2. Liquids never count toward a group.
export function blockLifetime(state, mat) {
  const name = typeof mat === 'number' ? MATERIALS[mat].name : mat;
  return state.persist.stats.matBlocks[name] || 0;
}
export function blockBalance(state, mat) {
  const name = typeof mat === 'number' ? MATERIALS[mat].name : mat;
  return Math.max(0, blockLifetime(state, name) - (state.persist.blockSpent[name] || 0));
}
export function groupBalance(state, toolClass) {
  const cls = typeof toolClass === 'number' ? TOOLS.classes[toolClass] : toolClass;
  let n = 0;
  for (const m of MATERIALS) if (m.tool === cls && !m.liquid && !m.air) n += blockBalance(state, m.name);
  return n;
}

// Non-liquid blocks of each tool group in a pristine planet: { shovel, pick, axe }.
export function groupCounts(type) {
  const n = { shovel: 0, pick: 0, axe: 0 };
  for (let i = 0; i < type.length; i++) { const m = MATERIALS[type[i]]; if (m.tool && !m.liquid && !m.air) n[m.tool]++; }
  return n;
}

// E2.3: the tool group's share of the pristine planet's non-liquid blocks (0..1); prices gems.
export function toolShare(state, cls) {
  const w = state._w;
  const gc = w.groupCount || (w.groupCount = groupCounts(w.orig ? w.orig.type : w.type));
  const all = gc.shovel + gc.pick + gc.axe;
  return all > 0 ? gc[TOOLS.classes[cls]] / all : 1;
}

// Price of the next tier of tool class cls: gems AND blocks from the wallet of the tool's group
// (shovel: Soft, pick: Rock, axe: Wood). Callers check the family's max tier themselves.
export function toolCost(state, cls) { return toolCostAt(state, cls, state.level.tools[cls] + 1); }
// The price of tier `next` of a tool (the same formula toolCost uses for the next tier).
function toolCostAt(state, cls, next) {
  const group = TOOLS.classes[cls];
  const w = state._w;
  const gc = w.groupCount || (w.groupCount = groupCounts(w.orig ? w.orig.type : w.type));
  const b0 = (state.level.blockStart || {})[group] || 0;
  return { gems: TOOLS.cost(next, state.world, toolShare(state, cls)), blocks: TOOLS.blocks(next, gc[group], TOOLS.maxTier(state._w.family), state.world, b0), group };
}
export function buyTool(state, cls) {
  const L = state.level, P = state.persist;
  const tiers = L.tools;
  if (!(cls >= 0 && cls < 3)) return { ok: false, reason: 'bad-class' };
  const next = tiers[cls] + 1;
  if (next > TOOLS.maxTier(state._w.family)) return { ok: false, reason: 'max' };
  const cost = toolCost(state, cls);
  if (P.gems < cost.gems) return { ok: false, reason: 'gems' };
  if (groupBalance(state, cost.group) < cost.blocks) return { ok: false, reason: 'blocks' };
  P.gems -= cost.gems;
  spendBlocks(state, cost.group, cost.blocks);
  tiers[cls] = next;
  state.events.push({ kind: 'tool', cls, tier: next, gems: cost.gems, blocks: cost.blocks, group: cost.group });
  return { ok: true, tier: next };
}
// Q11: how many tiers in a row the wallet buys now (gems and blocks, each tier at its own price).
// Reads only; the same prices and wallet as buying them one by one with buyTool.
export function toolTiersAffordable(state, cls) {
  if (!(cls >= 0 && cls < 3)) return 0;
  const max = TOOLS.maxTier(state._w.family);
  let gems = state.persist.gems, blocks = groupBalance(state, cls), n = 0;
  for (let next = state.level.tools[cls] + 1; next <= max; next++) {
    const c = toolCostAt(state, cls, next);
    if (gems < c.gems || blocks < c.blocks) break;
    gems -= c.gems; blocks -= c.blocks; n++;
  }
  return n;
}
// Q11 "Upgrade max": buyTool again and again while the wallet allows. Same costs, wallet and
// order as tapping the buy button that many times (it is that). Returns the tiers bought.
export function buyToolMax(state, cls) {
  const from = state.level.tools[cls];
  let n = 0;
  while (n < 64 && buyTool(state, cls).ok) n++;
  return { ok: n > 0, n, from, to: from + n };
}
// Takes n blocks of a group from the wallet: the most-held kinds first (ties: material order), so
// the order is deterministic and rare kinds last longest. Lifetime counts never change.
function spendBlocks(state, group, n) {
  const kinds = MATERIALS.map((m, i) => ({ m, i, b: (m.tool === group && !m.liquid && !m.air) ? blockBalance(state, m.name) : 0 }))
    .filter((k) => k.b > 0).sort((a, b) => b.b - a.b || a.i - b.i);
  const spent = state.persist.blockSpent;
  for (const k of kinds) {
    if (n <= 0) break;
    const take = Math.min(n, k.b);
    spent[k.m.name] = (spent[k.m.name] || 0) + take;
    n -= take;
  }
}

// Discovery comes from a player tap on a spawned companion, or from a chest.
export function discover(state, species, variant) {
  const d = state.persist.discovered;
  const bit = 1 << variant;
  const isNew = !(d[species] & bit);
  if (!d[species]) state.persist.discoveredAt[species] = state.now || 1;
  d[species] = (d[species] || 0) | bit;
  state.persist.unlocked[species] = true; // R1: a found companion is owned at once (no unlock price)
  if (isNew) state.events.push({ kind: 'discover', species, variant });
  return { ok: true, isNew };
}

export function companionUnlockCost(species) { return ECONOMY.companionUnlock[COMPANIONS[species].rarity]; }
// R1: gems to place an owned companion on world `world` (paid once per species per planet).
export function companionDeployCost(species, world = 1) {
  return Math.max(1, Math.round(ECONOMY.companionDeploy[COMPANIONS[species].rarity] * (1 + ECONOMY.deployGrowth * (world - 1))));
}

// R1: unlocks are free and automatic (discover owns the companion). Kept for old callers.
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
  if (!p.discovered[species]) return { ok: false, reason: 'locked' }; // R1: found = owned
  if (L.deployed[species]) return { ok: false, reason: 'active' };
  if (airCell < 0 || airCell >= w.N || w.type[airCell] !== 0 || !w.reach[airCell]) return { ok: false, reason: 'bad-spot' };
  const cost = companionDeployCost(species, state.world);
  if (p.gems < cost) return { ok: false, reason: 'gems' };
  p.gems -= cost;
  const mask = p.discovered[species];
  const owned = VARIANTS.map((_, v) => v).filter((v) => mask & (1 << v));
  const variant = owned[Math.floor(state._rng() * owned.length)];
  // fee: paid here; at: dig progress when placed (a gift needs at < giftBefore, see companionGiftGems).
  L.deployed[species] = { variant, cell: airCell, fee: cost, at: progress(state) };
  p.stats.deploys++;
  state.events.push({ kind: 'deploy', species, variant, cell: airCell });
  return { ok: true, variant };
}

// R1: move a companion already placed on this planet to another air cell. Free: its fee was paid
// when it was placed (once per species per planet). Same spot rule as deployCompanion.
export function moveCompanion(state, species, airCell) {
  const L = state.level, w = state._w;
  const d = L.deployed[species];
  if (!d) return { ok: false, reason: 'not-placed' };
  if (airCell < 0 || airCell >= w.N || w.type[airCell] !== 0 || !w.reach[airCell]) return { ok: false, reason: 'bad-spot' };
  d.cell = airCell;
  state.events.push({ kind: 'moveCompanion', species, cell: airCell });
  return { ok: true };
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

// The player taps a found chest. Fails if the chest is still buried or already open.
export function openChestAt(state, idx) {
  const chest = state._w.chests[idx];
  if (!chest) return { ok: false, reason: 'no-chest' };
  if (chest.opened) return { ok: false, reason: 'opened' };
  if (!chest.found) return { ok: false, reason: 'hidden' };
  state.level.lastTap = state.level.time;
  const reward = openChest(state, chest);
  return { ok: true, scenario: chest.scenario, reward };
}

function openChest(state, chest) {
  chest.opened = true;
  chest.found = true;
  const st = state.persist.stats;
  st.chests++;
  st.chestByScenario[chest.scenario]++;
  const at = state.events.length;
  let reward;
  if (chest.scenario === 'potion') reward = grantItem(state, 'potion', true);
  else if (chest.scenario === 'collectible') reward = grantItem(state, 'collectible', true);
  else { spawnGuard(state, chest.cell); reward = { kind: 'guard', name: FAMILIES[state._w.family].guard }; }
  // The chest event comes before the item events it caused.
  state.events.splice(at, 0, { kind: 'chest', cell: chest.cell, scenario: chest.scenario, reward });
  return reward;
}

// Gives a random potion or companion. Returns what was given, for the reward card.
function grantItem(state, kind, fromChest = false) {
  const rng = state._rng;
  if (kind === 'potion') {
    const k = POTIONS.kinds[Math.floor(rng() * POTIONS.kinds.length)];
    const dur = POTIONS.durations[rng.weighted(POTIONS.durationWeights)];
    applyPotion(state, k.id, dur, fromChest);
    return { kind: 'potion', id: k.id, name: k.name, desc: k.desc, seconds: dur };
  }
  const fam = state._w.family;
  const pool = COMPANIONS.map((c, i) => i).filter((i) => COMPANIONS[i].fam.includes(fam));
  const species = pool[rng.weighted(pool.map((i) => RARITY.spawnWeight[COMPANIONS[i].rarity]))];
  const variant = rng.weighted(VARIANT_WEIGHTS);
  discover(state, species, variant);
  state.events.push({ kind: 'collectible', species, variant, fromChest });
  const look = VARIANTS[variant];
  return { kind: 'collectible', species, variant, name: `${look === 'normal' ? '' : cap(look) + ' '}${COMPANIONS[species].name}` };
}

export function applyPotion(state, kind, seconds, fromChest = false) {
  const L = state.level;
  const st = state.persist.stats;
  st.potions++;
  st.potionByKind[kind] = (st.potionByKind[kind] || 0) + 1;
  const same = L.potions.find((p) => p.kind === kind);
  if (same) same.left += seconds; // the same potion adds its time
  else L.potions.push({ kind, left: seconds });
  state.events.push({ kind: 'potion', potion: kind, seconds, fromChest });
}

function spawnGuard(state, cell) {
  const w = state._w;
  // A guard climbs out to open air above its chest, where the player can see and tap it.
  let [x, y, z] = coords(w, cell);
  const h = w.G / 2;
  const c = [x - h + 0.5, y - h + 0.5, z - h + 0.5];
  const ax = [0, 1, 2].reduce((a, b) => (Math.abs(c[b]) > Math.abs(c[a]) ? b : a), 0);
  const step = Math.sign(c[ax]) || 1;
  // Open sky: the first air cell with only air beyond it along "up" (the face axis, as the
  // view and the crew use it). Reachable air alone is not enough: under leaves or an
  // overhang the guard would be hidden and the player's taps on it rejected.
  const p = [x, y, z];
  const at = () => p[0] + w.G * (p[1] + w.G * p[2]);
  let sky = -1;
  for (; p[ax] >= 0 && p[ax] < w.G; p[ax] += step) {
    if (w.type[at()] !== 0) sky = -1;
    else if (sky < 0) sky = p[ax];
  }
  p[ax] = sky >= 0 ? sky : p[ax] - step; // no open sky: the outermost cell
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

// B1 (Product): crew gather around companions. Candidates: frontier cells inside any companion's
// buff radius (cached, rebuilt every GATHER_SEC of sim time or when companions change). A unit takes
// the nearest candidate within 1.5× its normal search range (straight-line, like the planet-wide
// search), ties by cell index. No randomness.
const GATHER_SEC = 5;
const sphereCache = new Map();
function sphereOffsets(r) {
  let o = sphereCache.get(r);
  if (!o) {
    o = [];
    const R = Math.floor(r);
    for (let dz = -R; dz <= R; dz++) for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy + dz * dz <= r * r + 1e-9) o.push([dx, dy, dz]);
    sphereCache.set(r, o);
  }
  return o;
}
function gatherCells(state, src) {
  const w = state._w, L = state.level;
  const sig = src.map((s) => `${s.x},${s.y},${s.z},${s.r2}`).join(';');
  const c = w._gather;
  if (c && c.sig === sig && L.time - c.t < GATHER_SEC && L.time >= c.t) return c.list;
  const set = new Set();
  for (const s of src) for (const [dx, dy, dz] of sphereOffsets(Math.sqrt(s.r2))) {
    const x = s.x + dx, y = s.y + dy, z = s.z + dz;
    if (x < 0 || y < 0 || z < 0 || x >= w.G || y >= w.G || z >= w.G) continue;
    const i = x + w.G * (y + w.G * z);
    if (w.frontier.has(i)) set.add(i);
  }
  const list = [...set].sort((a, b) => a - b).map((i) => { const [x, y, z] = coords(w, i); return { i, x, y, z }; });
  w._gather = { sig, t: L.time, list }; // never saved
  return list;
}
function gatherTarget(state, u, allowProtected, src) {
  if (!src.length) return false;
  const w = state._w, list = gatherCells(state, src);
  if (!list.length) return false;
  const range = 1.5 * GAME.localSearch, r2 = range * range;
  const [ux, uy, uz] = coords(w, u.pos);
  let best = -1, bd = Infinity;
  for (const c of list) {
    const d = (c.x - ux) ** 2 + (c.y - uy) ** 2 + (c.z - uz) ** 2;
    if (d > r2 || d >= bd) continue; // list is sorted by index: the first at a distance wins ties
    if (!isDiggable(w.type[c.i]) || !w.frontier.has(c.i) || (!allowProtected && protectedCell(state, c.i))) continue;
    best = c.i; bd = d;
  }
  if (best < 0) return false;
  if (d1(w, best, u.pos)) { u.target = best; return true; } // next to the unit: no walk
  const stand = neighbors(w, best).find((n) => w.type[n] === 0 && w.reach[n]);
  if (stand === undefined) return false;
  walkTo(state, u, stand, Math.sqrt(bd));
  u.target = best;
  return true;
}
function d1(w, a, b) { for (const n of neighbors(w, b)) if (n === a) return true; return false; }

function chooseTarget(state, u, allowProtected) {
  const w = state._w, rng = state._rng;
  // 0. Gather around companions (B1).
  if (gatherTarget(state, u, allowProtected, w._buffSrc || buffSources(state))) return true;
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

// B1 (Product): a unit that starts a walk within any companion's radius walks BUFFS.walkMult
// faster (flat aura: no stacking, no type cap).
function walkTo(state, u, cell, dist) {
  const aura = inAura(state, u.pos) ? BUFFS.walkMult : 1;
  u.pos = cell;
  const w = state._w;
  if (w._occOn) w._occ[cell] = w._occOn; // TNT occupancy marks (see occBegin)
  u.travel += dist / (GAME.crewRunSpeed * potionEffects(state).runSpeed * aura);
}
export function inAura(state, cell) {
  const w = state._w, src = w._buffSrc || buffSources(state);
  if (!src.length) return false;
  const [x, y, z] = coords(w, cell);
  for (const s of src) if ((s.x - x) ** 2 + (s.y - y) ** 2 + (s.z - z) ** 2 <= s.r2 + 1e-9) return true;
  return false;
}

function stepCrew(state, dt) {
  const L = state.level, w = state._w;
  // Buffs per unit by distance, once a step and again when the unit moves (not per hit).
  const pe = potionEffects(state), src = buffSources(state);
  w._buffSrc = src; // companion cells for this step (crew targets); never saved
  const tnt = tntCount(state), sec = blastSec(tnt);
  if (tnt) occBegin(state);
  for (const u of L.units) {
    let e = crewEffects(state, u, pe, src), at = u.pos;
    if (u.type === TNT_TYPE) { stepTnt(state, u, dt, e, pe, src, sec, Infinity); continue; }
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
      if (u.pos !== at) { e = crewEffects(state, u, pe, src); at = u.pos; }
      const dmg = toolMult(state, u.type, w.type[cell]) * e.crewDamage;
      const need = Math.max(1, Math.ceil(w.hp[cell] / dmg - 1e-9));
      const use = Math.min(Math.floor(u.budget), need);
      u.budget -= use;
      if (applyDamage(state, cell, use * dmg, 'crew', e.crewShards)) {
        // Step into the hole. The next block is one of its 6 neighbors.
        walkTo(state, u, cell, 1);
        u.target = -1;
      }
    }
  }
}

// ---------- TNT blasts (design-r7 item 2) ----------
// A TNTeam unit saves its hits (u.blastHits) while its blast timer (u.blastT) runs, and lets them go
// as one blast every blastSec over the target and its face neighbors (see stepTnt, blast). Both are
// saved with the unit. Blast damage does not heal (applyDamage heals = false): the crew heal would
// take back overflow damage on the neighbors, and blasts keep the damage a second.
export const TNT_TYPE = CREW.types.findIndex((t) => t.id === CREW.blast.type);
export function blastSec(n) {
  const B = CREW.blast;
  return Math.max(B.min, B.base - B.step * (Math.max(1, n) - 1));
}
export function tntCount(state) {
  let n = 0;
  for (const u of state.level.units) if (u.type === TNT_TYPE) n++;
  return n;
}

// Occupancy marks for blast skips (never saved): during a crew step w._occ[c] === w._occOn for every
// cell that held a crew unit, a companion or the pair at the step start or that a unit walked into
// since (walkTo). A superset of the occupied cells, so an unmarked cell is free; a marked one is
// checked against the live positions. Outside a crew step (_occOn 0) every cell is checked.
let occStamp = 0;
function occBegin(state) {
  const w = state._w, L = state.level;
  if (!w._occ) w._occ = new Int32Array(w.N);
  occStamp = (occStamp % 0x7ffffffe) + 1;
  if (occStamp === 1) w._occ.fill(0);
  const m = w._occ, k = occStamp;
  for (const u of L.units) m[u.pos] = k;
  for (const key in L.deployed) { const v = L.deployed[key]; if (v && v.cell >= 0) m[v.cell] = k; }
  if (L.pair && L.pair.cell >= 0) m[L.pair.cell] = k;
  w._occOn = k;
}
function occupied(state, n) {
  const w = state._w, L = state.level;
  if (w._occOn && w._occ[n] !== w._occOn) return false;
  if (L.pair && L.pair.cell === n) return true;
  for (const u of L.units) if (u.pos === n) return true;
  for (const key in L.deployed) { const v = L.deployed[key]; if (v && v.cell === n) return true; }
  return false;
}

// The plan of a blast at u.target by unit u (e: its crew effects): the target first, then its
// diggable face neighbors (a 3D plus) in the fixed order +x, −x, +y, −y, +z, −z. Per cell: whether it
// can take hits (ok: the target, and neighbors that are not kept whole: a chest, the pair's home
// before the end, a cell with a crew unit, a companion or the pair in it), the hits that break it
// (need) and its damage per hit; total: the hits that break every cell that can take hits.
// One reused plan, no allocation.
const PLAN = { m: 0, cells: new Int32Array(7), ok: new Uint8Array(7), need: new Float64Array(7), dmg: new Float64Array(7), give: new Float64Array(7), total: 0 };
function fillPlan(state, cell) {
  const w = state._w, G = w.G, P = PLAN;
  const x = cell % G, y = ((cell / G) | 0) % G, z = (cell / (G * G)) | 0;
  P.cells[0] = cell; P.ok[0] = 1; P.m = 1;
  let onlyHome = -1;
  for (let d = 0; d < 6; d++) {
    const [dx, dy, dz] = NEIGHBORS6[d];
    const nx = x + dx, ny = y + dy, nz = z + dz;
    if (nx < 0 || ny < 0 || nz < 0 || nx >= G || ny >= G || nz >= G) continue;
    const n = nx + G * (ny + G * nz);
    if (!isDiggable(w.type[n])) continue;
    let keep = false;
    for (let c = 0; c < w.chests.length; c++) if (w.chests[c].cell === n && !w.chests[c].opened) { keep = true; break; }
    if (!keep && protectedCell(state, n)) { if (onlyHome < 0) onlyHome = onlyProtectedLeft(state) ? 1 : 0; keep = !onlyHome; }
    if (!keep) keep = occupied(state, n);
    P.cells[P.m] = n; P.ok[P.m] = keep ? 0 : 1; P.m++;
  }
  return P;
}
function planBlast(state, u, e) {
  const w = state._w, P = fillPlan(state, u.target);
  P.total = 0;
  for (let k = 0; k < P.m; k++) {
    const c = P.cells[k];
    P.dmg[k] = toolMult(state, u.type, w.type[c]) * e.crewDamage;
    P.need[k] = P.ok[k] ? w.hp[c] / P.dmg[k] : 0;
    P.total += P.need[k];
  }
  return P;
}
// The cells of a blast at `cell` and the neighbors kept whole (for tests and tools; allocates).
export function blastCells(state, cell) {
  const P = fillPlan(state, cell), cells = [], skip = new Set();
  for (let k = 0; k < P.m; k++) { cells.push(P.cells[k]); if (!P.ok[k]) skip.add(P.cells[k]); }
  return { cells, skip };
}

// One blast of unit u at its target, target first (Product, A2): the saved hits go to the target
// until it breaks; the overflow goes in equal shares to the neighbors that can take hits (in the
// plan's fixed order). A neighbor that needs less than its share breaks, and the rest is shared
// again over the others. Hits left when every cell broke carry to the next blast (at most one
// blast's worth). Neighbors take damage only when there is overflow.
// P: the unit's plan, made by the caller just before (nothing changed since).
function blast(state, u, e, rate, sec, P) {
  const w = state._w, cell = u.target, m = P.m, give = P.give;
  const mat = MATERIALS[w.type[cell]].name; // the view colors the chips (the target may break now)
  let H = u.blastHits, W = 0;
  give[0] = Math.min(H, P.need[0]); H -= give[0];
  for (let k = 1; k < m; k++) { give[k] = P.ok[k] ? -1 : 0; W += P.ok[k]; }
  for (let pass = 0; pass < m && W > 0 && H > 1e-12; pass++) { // water-fill: at most m passes
    const share = H / W;
    let broke = false;
    for (let k = 1; k < m; k++) if (give[k] < 0 && P.need[k] <= share) { give[k] = P.need[k]; H -= P.need[k]; W--; broke = true; }
    if (!broke) { for (let k = 1; k < m; k++) if (give[k] < 0) { give[k] = share; H -= share; } W = 0; }
  }
  let left = Math.max(0, H), n = 0, dealt = 0, hitTarget = false;
  // Neighbors first, the target last: its break moves the unit into the hole.
  for (let k = m - 1; k >= 0; k--) {
    const c = P.cells[k], h = give[k];
    if (!(h > 0)) continue;
    if (!isDiggable(w.type[c])) { left += h; continue; } // crumbled by an earlier cell of this blast
    n++;
    dealt += Math.min(w.hp[c], h * P.dmg[k]);
    if (applyDamage(state, c, h * P.dmg[k], 'crew', e.crewShards, false)) { if (k === 0) hitTarget = true; }
    else (w._blastHurt || (w._blastHurt = new Set())).add(c); // blast damage is saved (serialize)
  }
  u.blastT = 0;
  u.blastHits = Math.min(left, rate * sec);
  state.events.push({ kind: 'blast', cell, mat, n, dealt }); // n: cells hit; dealt: the blast's own damage (not loose blocks that crumble)
  if (hitTarget) { walkTo(state, u, cell, 1); u.target = -1; }
}

// TNT unit work for t seconds, the same on both step paths (the 1 s steps and the coarse catch-up
// steps). The unit saves rate hits a second and the blast timer runs while it has work, also while
// it walks (it steps back from the lit TNT and into the hole), so it keeps its full hits a second;
// on a walk it saves at most one blast's worth. The blast goes off after blastSec, or earlier once
// the saved hits break every cell of the plus (soft blocks: no hit is wasted). Returns false when
// it stopped at stopAt (dealt; the coarse path's world-end gate).
function stepTnt(state, u, t, e, pe, src, sec, stopAt) {
  const L = state.level, w = state._w;
  if (!(u.blastT >= 0)) u.blastT = 0;
  if (!(u.blastHits >= 0)) u.blastHits = 0;
  let at = u.pos, guard = 0;
  u.budget = 0;
  while (t > 1e-9 && guard++ < 100000) {
    if (L.dealt >= stopAt) return false;
    if (u.pos !== at) { e = crewEffects(state, u, pe, src); at = u.pos; }
    const rate = CREW.types[u.type].hitsPerSec * GAME.crewHitsPerSec * e.crewRate;
    if (u.travel > 0) {
      const used = Math.min(u.travel, t);
      u.travel -= used; t -= used;
      u.blastT = Math.min(sec, u.blastT + used);
      if (u.blastHits < rate * sec) u.blastHits = Math.min(rate * sec, u.blastHits + rate * used);
      continue;
    }
    const valid = u.target >= 0 && isDiggable(w.type[u.target]) && (!protectedCell(state, u.target) || onlyProtectedLeft(state));
    if (!valid) {
      u.target = -1;
      if (!chooseTarget(state, u, false)) break;
      if (u.travel > 0) continue;
    }
    const P = planBlast(state, u, e);
    const full = Math.max(0, (P.total - u.blastHits) / rate); // time until the saved hits clear the plus
    const dtb = Math.min(t, Math.max(0, sec - u.blastT), full);
    u.blastT += dtb; u.blastHits += rate * dtb; t -= dtb;
    if (u.blastT >= sec - 1e-9 || dtb >= full - 1e-9) blast(state, u, e, rate, sec, P);
  }
  return true;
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
  const q = 1 / state._w.blockCount;              // chance each playable second: about once per planet's block count
  for (const ev of RARE_EVENTS) {
    if (!eventEligible(state, ev, env)) continue;
    const p = 1 - Math.pow(1 - Math.min(1, q * (ev.rate || 1)), seconds); // chance over this many seconds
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
  if (ev.id === 'stars') {
    // X2 (design-r7 item 14): one star lands as a block; its gems are set now and wait for a tap.
    // A star still waiting (a second shower in a world, dev fire) pays first: gems are never lost.
    payStar(state, true);
    const cell = starCell(state);
    L.star = { cell, gems: ECONOMY.starGems(state.world) };
    if (cell < 0) payStar(state, true); // nowhere to land: paid at once
  }
  state.events.push({ kind: 'rare', id: ev.id, scene, isNew: locked.length > 0 });
}

// A cell the star can rest in: open air (reached from outside) on solid ground, not liquid.
function starSeatOk(w, i) {
  if (!(i >= 0) || w.type[i] !== 0 || !w.reach[i]) return false;
  const d = downOf(w, i);
  return d >= 0 && w.type[d] > 0 && !isLiquid(w.type[d]);
}
// Where the star lands: a seat (starSeatOk) that no crew unit, companion, closed chest, the pair or
// the guard holds. Deterministic and draws nothing from the rng (the event stream stays as it
// was): the scan starts at a cell hashed from the world time. -1 if the planet has no such cell.
function starCell(state, skip = -1) {
  const w = state._w, N = w.N, L = state.level;
  const busy = busyCells(state);
  if (L.guard) busy.add(L.guard.x + w.G * (L.guard.y + w.G * L.guard.z)); // where the guard stands
  const start = (Math.imul(Math.floor(L.time * 4) + 1, 0x9e3779b1) ^ Math.imul(state.world, 0x85ebca6b)) >>> 0;
  for (let k = 0; k < N; k++) {
    const i = (start + k) % N;
    if (i !== skip && starSeatOk(w, i) && !busy.has(i)) return i;
  }
  return -1;
}
// The star's cell lost its ground (dug, fell) or was filled (liquid, sand, obsidian): it moves to a
// new seat, chosen as when it landed. Its gems stay the same and still pay once. After every step.
function seatStar(state) {
  const st = state.level.star;
  if (!st || st.cell < 0 || starSeatOk(state._w, st.cell)) return;
  st.cell = starCell(state, st.cell);
  state.events.push({ kind: 'starMoved', cell: st.cell });
}

// Pay the star's gems once and clear it. auto: paid by the world end (or a new shower), not a tap.
function payStar(state, auto) {
  const st = state.level.star;
  if (!st) return 0;
  state.level.star = null;
  addGems(state, st.gems);
  state.events.push({ kind: 'star', gems: st.gems, cell: st.cell, auto });
  return st.gems;
}

// The player tapped the star block: its gems, exactly once.
export function claimStar(state) {
  if (!state.level.star) return { ok: false, reason: 'none' };
  return { ok: true, gems: payStar(state, false) };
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
      const max = maxHp(w, cell);
      const real = Math.min(heal, max - w.hp[cell]);
      w.hp[cell] += real;
      if (inTotals(w, w.type[cell])) L.dealt = Math.max(0, L.dealt - real);
      state.persist.stats.healsSeen = (state.persist.stats.healsSeen || 0) + 1;
      state.events.push({ kind: 'heal', cell });
    }
    if (!h[0] && !h[2]) delete L.hurt[key];
  }
}

function checkGate(state) {
  const L = state.level;
  releasePending(state);
  if (L.endOffered || progress(state) < GAME.gate) return;
  L.endOffered = true;
  releasePending(state, true); // the world ended early: nothing is lost
  payStar(state, true);        // a star nobody tapped pays at the world end (X2)
  payCompanionGifts(state);    // R1: placed companions give their fee back with a bonus
  L.offer = buildOffer(state);
  state.events.push({ kind: 'worldEnd' });
}

// R1 option (b): at the gate, each companion still placed gives back ceil(1.5 × the fee it paid),
// if it was placed before the planet reached ECONOMY.giftBefore (75%) dug (QA: no farm by placing
// every companion just before the gate). Placed companions cannot leave, so placed before 75% and
// on the planet at 90% is the whole rule. Exactly once per planet: level.gifted is saved, so a
// reload, a catch-up or a gate offered again (validate drops a bad offer) never pays twice.
// Placements without a saved fee and progress (older saves) give nothing back; nor does the pair.
export function giftEligible(v) {
  return !!v && v.fee > 0 && Number.isFinite(v.at) && v.at >= 0 && v.at < ECONOMY.giftBefore;
}
export function companionGiftGems(state) {
  let n = 0;
  for (const v of Object.values(state.level.deployed || {})) if (giftEligible(v)) n += Math.ceil(ECONOMY.companionGift * v.fee);
  return n;
}
// True while a companion placed now would still earn its gift on this planet.
export function giftOpen(state) { return progress(state) < ECONOMY.giftBefore; }
function payCompanionGifts(state) {
  const L = state.level;
  if (L.gifted) return 0;
  const n = companionGiftGems(state);
  L.gifted = true;
  L.companionGift = n;
  if (n > 0) { addGems(state, n); state.events.push({ kind: 'companionGift', gems: n }); }
  return n;
}

function buildOffer(state) {
  const P = state.persist, rng = state._rng;
  const pool = [];
  const bid = biomeIdOf(state);
  if (!P.keepsakes[bid]) pool.push({ kind: 'keepsake', biome: bid });
  // Habits only for crew types the player has placed at least once (a habit of a crew you
  // never owned would show nothing).
  CREW_QUIRKS.forEach((list, t) => list.forEach((_, j) => {
    if (!(P.stats.crewByType[t] > 0)) return;
    if (!((P.quirks[t] || 0) & (1 << j))) pool.push({ kind: 'quirk', type: t, quirk: j });
  }));
  rng.shuffle(pool);
  const offer = [{ kind: 'convert', gems: convertGems(state) }];
  while (offer.length < REWARDS.offerCount && pool.length) offer.push(pool.pop());
  while (offer.length < REWARDS.offerCount) offer.push({ kind: 'gems', gems: 5 + state.world });
  return offer;
}

// E2.1 gem lumps: the world-end reward is paid over the next world, 10% of it for each 10% of
// that world's dig progress; the rest at that world's end. Deterministic: depends only on progress.
function releasePending(state, all = false) {
  const L = state.level;
  if (!(L.pendingGems > 0)) return;
  const steps = all ? 10 : Math.min(10, Math.floor(progress(state) * 10 + 1e-9));
  const due = Math.floor(L.pendingTotal * steps / 10);
  const pay = Math.min(L.pendingGems, Math.max(0, due - (L.pendingTotal - L.pendingGems)));
  if (all ? L.pendingGems > 0 : pay > 0) {
    const n = all ? L.pendingGems : pay;
    L.pendingGems -= n;
    addGems(state, n);
    state.events.push({ kind: 'pendingGems', gems: n, left: L.pendingGems });
  }
}
// Reward gems waiting to be paid: the ones of this world plus a reward taken at its end.
export function pendingGems(state) { return state.level.pendingGems + (state.level.rewardPending || 0); }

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
    L.rewardPending = (L.rewardPending || 0) + gems; // paid over the next world (E2.1)
  } else if (r.kind === 'keepsake') P.keepsakes[r.biome] = true;
  else if (r.kind === 'quirk') P.quirks[r.type] = (P.quirks[r.type] || 0) | (1 << r.quirk);
  else if (r.kind === 'gems') L.rewardPending = (L.rewardPending || 0) + r.gems;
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
  payStar(state, true); // a star that landed after the gate
  // Anything still pending (the gate pays the rest, so normally 0) plus the reward just taken.
  const carry = (L.pendingGems || 0) + (L.rewardPending || 0);
  state.world++;
  startLevel(state); // crew, tools and potions reset. Shards and gems carry over.
  state.level.pendingGems = state.level.pendingTotal = carry;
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
  if (after > before) state.events.push({ kind: 'levelUp', level: after, from: before });
}

// ---------- Step ----------

// env: { night: bool, online: bool, ambient: bool, now: ms }
export function step(state, dt, env = {}) {
  const L = state.level;
  if (env.now) state.now = env.now;
  if (!env.online && L.endOffered) return; // idle digging stops at the world end
  const t0 = L.time;
  L.time += dt;
  state.persist.stats.playSec += dt;
  if (env.ambient) state.persist.stats.ambientSec += dt;
  for (const p of L.potions) p.left -= dt;
  L.potions = L.potions.filter((p) => p.left > 0);
  const fallsBefore = L.fallQ.length > 0;
  if (env.coarse) stepCrewCoarse(state, dt); else stepCrew(state, dt); // coarse: offline catch-up only
  state._w._occOn = 0; // the TNT occupancy marks hold only during the crew step
  stepGuard(state, dt);
  // L3: falling blocks queued before this step move one cell per FALL.tick.
  if (fallsBefore) {
    L.fallAcc += dt;
    while (L.fallAcc >= FALL.tick - 1e-9 && L.fallQ.length) { L.fallAcc -= FALL.tick; stepFall(state); }
  }
  if (!L.fallQ.length) L.fallAcc = 0;
  L.secAcc += dt;
  const whole = Math.floor(L.secAcc);
  if (whole >= 1) {
    L.secAcc -= whole;
    rollEvents(state, whole, env);
    for (let k = 0; k < whole && L.flowQ.length; k++) stepFlow(state); // L2: one flow tick per whole second
    wakeFalls(state); // L3: held sand falls once the cell under it is free
    healDamage(state);
    checkAchievements(state, env.now || 0);
  }
  stepLightning(state, t0, L.time, env); // W3: strikes in (t0, time], after the crew (same order on both step paths)
  seatStar(state); // X2: never floating or buried
  checkGate(state);
  updateWeather(state); // W1: a pure function of level.time
  L.rng = state._rng.state();
}

// Offline catch-up: the same rules as online play, up to the world end.
// Short absences (up to EXACT_SEC) run in 1 s steps, exactly like before. Longer ones run in
// coarse steps: each crew unit spends its whole step in continuous time (travel, then hits at
// its rate), so the totals stay close to the 1 s path at a small fraction of the cost.
// With no crew and no guard, time jumps in one step (events roll in closed form).
// opts.maxSteps: stop after this many steps (the caller continues later with the rest; the
//   result does not depend on how the work is split, because each step depends only on the state
//   and the seconds left). opts.track: an object kept across those calls; when the catch-up is
//   finished it gets finished = true and one { kind: 'away', seconds, blocks, shards, gems } event
//   is pushed (for absences of AWAY_MIN_SEC or more).
// Returns the seconds done in this call.
const CATCHUP = { exactSec: 600, minStep: 30, maxStep: 3600, targetSteps: 1500, hitsPerStep: 1000, awayMinSec: 60 };
export function catchUp(state, seconds, env = {}, opts = {}) {
  const total = Math.min(Math.max(0, seconds), GAME.maxOfflineSec);
  const track = opts.track || {};
  if (!track.base) {
    const P = state.persist;
    track.base = { blocks: P.stats.blocks, shards: P.shards, gems: P.gems, chests: P.stats.chests, potions: P.stats.potions, crewLost: P.stats.crewLost };
    track.seconds = 0;
    track.total = track.total ?? total;
  }
  const maxSteps = opts.maxSteps > 0 ? opts.maxSteps : Infinity;
  const exact = track.total <= CATCHUP.exactSec;
  let done = 0, steps = 0;
  const e = { ...env, online: false };
  const ec = { ...e, coarse: true };
  while (done < total - 1e-9 && !state.level.endOffered && steps < maxSteps) {
    const left = total - done, L = state.level;
    let dt, coarse = false;
    // L2: while liquid is flowing, run 1 s steps (the same path as online play), so the crew's digs
    // and the flow ticks interleave exactly as they would online.
    if (exact || L.guard || L.flowQ.length || L.fallQ.length) dt = Math.min(1, left); // L3: falls too
    else {
      coarse = true;
      // Step size from the whole absence, so a split catch-up takes the same steps.
      dt = L.units.length ? Math.min(CATCHUP.maxStep, Math.max(CATCHUP.minStep, Math.floor(track.total / CATCHUP.targetSteps))) : left;
      // At most about HITS_PER_STEP crew hits a step, so one step is always a small piece of work
      // (a strong crew digs a lot per second). Depends only on the state: still deterministic.
      if (L.units.length) {
        const rate = L.units.reduce((a, u) => a + CREW.types[u.type].hitsPerSec, 0) * GAME.crewHitsPerSec * effects(state).crewRate;
        dt = Math.min(dt, Math.max(CATCHUP.minStep, Math.floor(CATCHUP.hitsPerStep / rate)));
      }
      // A potion ends inside a step: end the step there, so its effect is not stretched.
      for (const p of L.potions) if (p.left > 0) dt = Math.min(dt, Math.max(1, Math.ceil(p.left)));
      dt = Math.min(dt, left);
      // W3: with crew, a step ends at the next lightning strike, so the crew's work before it and
      // the strike apply in time order (as on the 1 s path) and the gate check sees them in order.
      // The strike times and count match the 1 s path; the cells may still differ (the crew's coarse
      // work is approximate). Without crew nothing moves between strikes: one step keeps them all.
      if (L.units.length && env.lightning !== false) {
        const ts = nextStrikeTime(state, L.time, L.time + dt);
        if (ts > 0) dt = ts - L.time;
      }
    }
    step(state, dt, coarse ? ec : e);
    done += dt; steps++;
  }
  track.seconds += done;
  track.steps = (track.steps || 0) + steps; // for tests: work done is bounded by steps, not wall time
  if (done >= total - 1e-9 || state.level.endOffered) {
    track.finished = true;
    const P = state.persist, b = track.base;
    if (track.seconds >= CATCHUP.awayMinSec) {
      state.events.push({ kind: 'away', seconds: Math.round(track.seconds), blocks: P.stats.blocks - b.blocks, shards: P.shards - b.shards, gems: P.gems - b.gems,
        chests: P.stats.chests - b.chests, potions: P.stats.potions - b.potions, crewLost: P.stats.crewLost - b.crewLost, worldEnd: !!state.level.endOffered });
    }
  }
  return done;
}

// Crew work over a long step (offline only): the same targets, damage, tools and travel as
// stepCrew, in continuous time. Stops digging at the world-end gate.
function stepCrewCoarse(state, dt) {
  const L = state.level, w = state._w;
  const pe = potionEffects(state), src = buffSources(state);
  w._buffSrc = src;
  const stopAt = GAME.gate * w.totalHp;
  const tnt = tntCount(state), sec = blastSec(tnt);
  if (tnt) occBegin(state);
  for (const u of L.units) {
    let t = dt, guard = 0;
    let e = crewEffects(state, u, pe, src), at = u.pos;
    if (u.type === TNT_TYPE) { if (!stepTnt(state, u, dt, e, pe, src, sec, stopAt)) return; continue; }
    let rate = CREW.types[u.type].hitsPerSec * GAME.crewHitsPerSec * e.crewRate;
    while (t > 1e-9 && guard++ < 100000) {
      if (L.dealt >= stopAt) return;
      if (u.travel > 0) { const used = Math.min(u.travel, t); u.travel -= used; t -= used; continue; }
      const valid = u.target >= 0 && isDiggable(w.type[u.target]) && (!protectedCell(state, u.target) || onlyProtectedLeft(state));
      if (!valid) {
        u.target = -1;
        if (!chooseTarget(state, u, false)) { t = 0; u.budget = Math.min(u.budget, 1); break; }
        if (u.travel > 0) continue;
      }
      const cell = u.target;
      if (u.pos !== at) { e = crewEffects(state, u, pe, src); at = u.pos; rate = CREW.types[u.type].hitsPerSec * GAME.crewHitsPerSec * e.crewRate; }
      const dmg = toolMult(state, u.type, w.type[cell]) * e.crewDamage;
      const need = Math.max(1, Math.ceil(w.hp[cell] / dmg - 1e-9));
      const can = Math.floor(u.budget + rate * t + 1e-9);
      if (can < 1) { u.budget += rate * t; t = 0; break; }
      const use = Math.min(can, need);
      const tUsed = Math.min(t, Math.max(0, (use - u.budget) / rate));
      u.budget = Math.max(0, u.budget + rate * tUsed - use);
      t -= tUsed;
      if (applyDamage(state, cell, use * dmg, 'crew', e.crewShards)) { walkTo(state, u, cell, 1); u.target = -1; }
    }
    u.budget = Math.min(u.budget, Math.max(2, rate * 2));
  }
}

// ---------- Achievements ----------

// Easter eggs stay secret until earned: every rare event (ev-*), the Kuchu Puchu names,
// the knock on their home and the dragon tap.
const SECRET_IDS = new Set(['kuchu', 'puchu', 'kuchupuchu', 'knock-home', 'dragonpet-0']);
export const ACHIEVEMENTS = buildAchievements();

// Q19: what reaching a level gives, from the real data: the level achievements (ACH_TIERS.level)
// whose level lies in (from, to], and the next one after `to` (null past the last tier).
// A level gives nothing else (no bonus): the toast names these and nothing more.
export function levelRewards(from, to) {
  const tiers = ACH_TIERS.level.map((at, k) => ({ at, ach: ACHIEVEMENTS.find((a) => a.id === `level-${k}`) })).filter((t) => t.ach);
  const pick = (t) => ({ id: t.ach.id, name: t.ach.name, gems: t.ach.gems, at: t.at });
  const next = tiers.find((t) => t.at > to);
  return { got: tiers.filter((t) => t.at > from && t.at <= to).map(pick), next: next ? pick(next) : null };
}

function buildAchievements() {
  const list = [];
  const add = (id, name, desc, test, gems) => list.push({ id, name, desc, test, gems, secret: SECRET_IDS.has(id) || id.startsWith('ev-') });
  const tierGems = (k) => 2 + 3 * k;
  const fmt = (n) => (n >= 1e12 ? `${n / 1e12}T` : n >= 1e9 ? `${n / 1e9}B` : n >= 1e6 ? `${n / 1e6}M` : n >= 1e3 ? `${n / 1e3}K` : `${n}`);
  const fam = (key, value, desc) => ACH_TIERS[key].forEach((n, k) =>
    add(`${key}-${k}`, ACH_WORDS[key][k], desc(fmt(n), n), (s) => value(s) >= n, tierGems(k)));
  const st = (s) => s.persist.stats;
  fam('blocks', (s) => st(s).blocks, (t, n) => `Break ${t} ${pl(n, 'block', 'blocks')}.`);
  fam('taps', (s) => st(s).taps, (t, n) => (n === 1 ? 'Tap once.' : `Tap ${t} times.`));
  fam('shards', (s) => st(s).shardsLife, (t, n) => `Collect ${t} ${pl(n, 'shard', 'shards')}.`);
  fam('gems', (s) => s.persist.lifetimeGems, (t, n) => `Collect ${t} ${pl(n, 'gem', 'gems')}.`);
  fam('worlds', (s) => st(s).worlds, (t, n) => `Finish ${t} ${pl(n, 'world', 'worlds')}.`);
  fam('fullClears', (s) => st(s).fullClears, (t, n) => `Clear ${t} ${pl(n, 'world', 'worlds')} to the last block.`);
  fam('crewPlaced', (s) => st(s).crewPlaced, (t) => `Place ${t} crew.`);
  fam('crewLost', (s) => st(s).crewLost, (t, n) => `Lose ${t} crew to ${pl(n, 'a guard', 'guards')}.`);
  fam('guards', (s) => st(s).guards, (t, n) => `Defeat ${t} ${pl(n, 'guard', 'guards')}.`);
  fam('chests', (s) => st(s).chests, (t, n) => `Open ${t} ${pl(n, 'chest', 'chests')}.`);
  fam('potions', (s) => st(s).potions, (t, n) => `Drink ${t} ${pl(n, 'potion', 'potions')}.`);
  fam('species', (s) => Object.keys(s.persist.discovered).length, (t, n) => `Discover ${t} ${pl(n, 'kind of companion', 'kinds of companions')}.`);
  fam('variants', (s) => Object.values(s.persist.discovered).reduce((a, m) => a + popcount(m), 0), (t, n) => `Discover ${t} ${pl(n, 'companion look', 'companion looks')}.`);
  fam('deploys', (s) => st(s).deploys, (t, n) => (n === 1 ? 'Place a companion on a planet.' : `Place companions on a planet ${t} times.`));
  fam('scenes', (s) => Object.values(s.persist.scenes).reduce((a, m) => a + popcount(m), 0), (t, n) => `See ${t} ${pl(n, 'rare scene', 'rare scenes')}.`);
  fam('quirks', (s) => Object.values(s.persist.quirks).reduce((a, m) => a + popcount(m), 0), (t, n) => `Unlock ${t} ${pl(n, 'crew habit', 'crew habits')}.`);
  fam('keepsakes', (s) => Object.keys(s.persist.keepsakes).length, (t, n) => `Keep ${t} ${pl(n, 'keepsake', 'keepsakes')}.`);
  fam('level', (s) => playerLevel(s.persist.lifetimeGems), (t) => `Reach level ${t}.`);
  fam('ambientHours', (s) => st(s).ambientSec / 3600, (t, n) => `Watch your planet for ${t} ${pl(n, 'hour', 'hours')}.`);
  // One per material: break 100 and 5000 of it. R9-L: liquids are dug, so they have theirs too
  // (Water, Lava and Toxic Fan/Expert), and Completionist covers them.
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
    add(`sp-${i}`, `Hi, ${c.name}!`, `Discover ${an(c.name)} ${c.name}.`, (s) => !!s.persist.discovered[i], 2 + 2 * c.rarity);
    add(`sp-${i}-gold`, `Golden ${c.name}`, `Discover a golden ${c.name}.`, (s) => !!((s.persist.discovered[i] || 0) & 16), 6 + 3 * c.rarity);
    add(`sp-${i}-shadow`, `Shadow ${c.name}`, `Discover a shadow ${c.name}.`, (s) => !!((s.persist.discovered[i] || 0) & 32), 8 + 3 * c.rarity);
  });
  // Rare events: the first time, and all 5 scenes.
  RARE_EVENTS.forEach((ev) => {
    add(`ev-${ev.id}`, ev.name, `See ${ev.name}.`, (s) => !!s.persist.scenes[ev.id], 10);
    add(`ev-${ev.id}-all`, `${ev.name}: Complete`, `See all 5 ${ev.name} scenes.`, (s) => (s.persist.scenes[ev.id] || 0) === 31, 40);
  });
  // Potions: one of each kind.
  POTIONS.kinds.forEach((k) => add(`potion-${k.id}`, `${k.name} Taster`, `Drink ${an(k.name)} ${k.name} potion.`, (s) => (st(s).potionByKind[k.id] || 0) > 0, 3));
  // Families: finish a world in each.
  FAMILIES.forEach((f) => add(`fam-${f.id}`, `${f.name} Visitor`, `Reach ${an(f.name)} ${f.name} world.`, (s) => s.order.slice(0, s.world).some((b) => BIOMES[b].family === f.id), 4 + f.id));
  const blockKinds = MATERIALS.filter((m) => !m.air && !m.core).length;
  [[1, 'First Find'], [5, 'Pocket Museum'], [10, 'Block Binder'], [20, 'Rock Collector'], [30, 'Curator'], [blockKinds, 'Every Block']].forEach(([n, name], k) =>
    add(`bfound-${k}`, name, n === blockKinds ? 'Collect every kind of block.' : n === 1 ? 'Collect your first block.' : `Collect ${n} kinds of blocks.`, (s) => Object.keys(s.persist.blocksFound).length >= n, 3 + 4 * k));
  add('bfound-ores', 'Ore Hunter', 'Collect every ore.', (s) => MATERIALS.filter((m) => m.ore).every((m) => s.persist.blocksFound[m.name]), 20);
  add('bfound-liquids', 'Splash Collector', 'Splash in every liquid.', (s) => MATERIALS.filter((m) => m.liquid).every((m) => s.persist.blocksFound[m.name]), 15);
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
// Earned achievements in the Discovery list order: newest first, then by name.
export function earnedOrder(state) {
  const P = state.persist;
  return ACHIEVEMENTS.filter((x) => P.ach[x.id]).sort((x, y) => (P.ach[y.id] - P.ach[x.id]) || x.name.localeCompare(y.name));
}
// Claim all (QoL Q1): every unclaimed one in list order, each through claimAchievement, so the
// gems and level-ups are the same as tapping each Claim button in turn. The claimed gems can earn
// gem and level tiers, so it checks again and claims those too until none is left (at most
// CLAIM_ALL_PASSES rounds; the tiers are finite, the cap only guards against a loop).
export const CLAIM_ALL_PASSES = 32;
export function claimAll(state, now) {
  let gems = 0, k = 0;
  for (let pass = 0; pass < CLAIM_ALL_PASSES; pass++) {
    if (pass) checkAchievements(state, now);
    let n = 0;
    for (const a of earnedOrder(state)) { const r = claimAchievement(state, a.id); if (r.ok) { gems += r.gems; k++; n++; } }
    if (!n) break;
  }
  return { ok: k > 0, gems, k };
}

function popcount(m) { let c = 0; while (m) { c += m & 1; m >>>= 1; } return c; }
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function pl(n, one, many) { return n === 1 ? one : many; }
// Article for a name: 'an' before a vowel sound (Axolotel, Ashlands, Endermite), else 'a'.
function an(word) { return /^[aeiou]/i.test(word) ? 'an' : 'a'; }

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
  const damaged = [], moved = [];
  for (let i = 0; i < w.N; i++) {
    if (gen.type[i] !== 0 && w.type[i] === 0) bits[i >> 3] |= 1 << (i & 7);
    else if (w.type[i] !== 0 && w.type[i] !== gen.type[i]) moved.push(i, w.type[i]); // L2: flowed liquid, obsidian
    // Partial damage is not saved: it heals within 30 s anyway (TNT blast damage is, below).
  }
  // A2: TNT blast damage does not heal, so it is saved: cell, hp (plus any damage that would still
  // heal, so that part is not kept for good). Cells that broke or were healed drop out.
  // R9-L: the heal records (level.hurt) are kept too (hurtKept), so blast cells save their real hp
  // and other cells under heal-able damage save theirs (hurtHp): a reload continues exactly.
  if (w._blastHurt) for (const c of w._blastHurt) {
    const max = maxHp(w, c);
    const hp = w.type[c] ? w.hp[c] : max;
    if (hp < max - 1e-9) damaged.push(c, hp); else w._blastHurt.delete(c);
  }
  const hurtHp = [], hurt = {};
  for (const k of Object.keys(state.level.hurt)) {
    const c = Number(k);
    if (!w.type[c]) continue;
    hurt[k] = state.level.hurt[k];
    if (!(w._blastHurt && w._blastHurt.has(c)) && w.hp[c] < maxHp(w, c) - 1e-9) hurtHp.push(c, w.hp[c]);
  }
  const level = { ...state.level, hurt, hurtKept: 1, hurtHp, broken: b64(bits), damaged, moved, chestsOpened: w.chests.map((c) => (c.opened ? 1 : 0)), chestsFound: w.chests.map((c) => (c.found ? 1 : 0)),
    structDamaged: w.structures.map((s) => (s.damaged ? 1 : 0)), structCleared: w.structures.map((s) => (s.cleared ? 1 : 0)), snap: worldSnapshot(w) };
  const body = JSON.stringify({ ...state, level });
  return JSON.stringify({ v: SAVE_VERSION, hash: cyrb53(body), body });
}

// The planet snapshot is the pristine world: it never changes within a world, so it is built
// once per world object and reused by every save (it was most of the save cost). Its per-structure
// damaged flags and per-chest opened/found flags can be stale: the level's structDamaged,
// chestsOpened and chestsFound arrays are saved on every save and win on load.
function worldSnapshot(w) {
  if (!w._snap) Object.defineProperty(w, '_snap', { value: snapshotWorld(w), writable: true, enumerable: false, configurable: true });
  return w._snap;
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
  updateWeather(state); // W1: weather is derived from level.time (old saves have no weather fields)
  return { ok: true, state };
}

// Repair or reject bad fields. Returns a live state or null.
function validate(d) {
  const num = (x, def = 0) => (Number.isFinite(x) && x >= 0 ? x : def);
  if (!d || typeof d !== 'object' || typeof d.seed !== 'string' || !Number.isInteger(d.world) || d.world < 1) return null;
  const L = obj(d.level);
  const hasLevel = d.level && L.world === d.world;
  // The planet comes from the save's snapshot, so a newer generator cannot change it.
  // A snapshot whose cell lists do not add up to the grid was edited or damaged: reject the save.
  let snapWorld = null;
  if (hasLevel && L.snap) {
    if (!snapOk(L.snap)) return null;
    snapWorld = worldFromSnapshot(L.snap, d.seed);
    if (!snapWorld) return null;
  }
  const state = newRun(d.seed, snapWorld, d.world); // attaches the world once
  // Persist: every field the save has is kept (also fields added by newer code, such as
  // knocked, seen and seenItems). A field that the fresh run also has must have its type.
  state.persist = like(state.persist, obj(d.persist));
  for (const k of ['shards', 'gems', 'lifetimeGems']) state.persist[k] = num(state.persist[k]);
  const st = state.persist.stats;
  st.matBlocks = numMap(st.matBlocks);
  state.persist.blockSpent = numMap(state.persist.blockSpent);
  if (!Array.isArray(st.crewByType) || st.crewByType.length !== CREW.types.length) st.crewByType = CREW.types.map((_, k) => num((st.crewByType || [])[k]));
  // Block prices use the wallet at world start; an old save without it starts from the balance now.
  state.level.blockStart = groupBalances(state);
  if (d.meta && typeof d.meta === 'object') state.meta = like(state.meta, d.meta);
  state.meta.lastSeen = Number.isFinite(state.meta.lastSeen) ? state.meta.lastSeen : 0;
  if (!hasLevel) return state; // a bad level starts the world again
  // A save with no planet snapshot (older builds) cannot be rebuilt: the world generator changed,
  // so its broken-cell bits would land on a different planet. Keep every counter (persist), and
  // start the current world again, cleanly. The caller shows a one-line note.
  if (!snapWorld) {
    state.restoredFrom = 'restart';
    // Reward gems still pending carry into the restarted world (E2.1: nothing is lost).
    state.level.pendingGems = state.level.pendingTotal = Math.floor(num(L.pendingGems)) + Math.floor(num(L.rewardPending)) + starGemsOf(L.star);
    return state;
  }
  state.restoredFrom = 'snapshot';
  const w = state._w;
  // Level: unknown fields pass through (for example knockedHere); known ones keep their type.
  const SAVE_ONLY = new Set(['broken', 'damaged', 'moved', 'flowQ', 'flowSide', 'fallQ', 'fallWait', 'fallAcc', 'scooped', 'obsFormed', 'peakProgress', 'chestsOpened', 'chestsFound', 'structDamaged', 'structCleared', 'snap', 'units', 'dealt', 'world', 'rng', 'bought', 'tools', 'hurt', 'blockStart', 'hurtKept', 'hurtHp', 'pendingGems', 'pendingTotal', 'rewardPending', 'star']);
  const lv = state.level;
  for (const k of Object.keys(L)) {
    if (SAVE_ONLY.has(k) || L[k] === undefined) continue;
    lv[k] = k in lv ? likeValue(lv[k], L[k]) : L[k];
  }
  for (const k of ['blocks', 'time', 'secAcc', 'nextUnit']) lv[k] = num(lv[k]);
  if (!Number.isFinite(lv.lastTap)) lv.lastTap = -1e9;
  lv.guard = guardOk(L.guard, w) ? L.guard : null;
  lv.pair = L.pair && typeof L.pair === 'object' && Number.isInteger(L.pair.structure) && Number.isInteger(L.pair.cell) && L.pair.cell >= 0 && L.pair.cell < w.N && Number.isInteger(L.pair.scene) ? L.pair : null;
  lv.potions = (Array.isArray(L.potions) ? L.potions : []).filter((p) => p && POTIONS.kinds.some((k) => k.id === p.kind) && Number.isFinite(p.left) && p.left > 0);
  lv.deployed = {};
  // Old saves: a companion without a valid cell gets a deterministic one (its buff needs a place).
  for (const [k, v] of Object.entries(obj(L.deployed))) {
    if (!COMPANIONS[Number(k)] || !v || !Number.isInteger(v.variant)) continue;
    if (!Number.isInteger(v.cell) || v.cell < 0 || v.cell >= w.N) v.cell = -1; // placed below, once reach is rebuilt
    if (v.fee !== undefined && !(Number.isInteger(v.fee) && v.fee > 0 && v.fee <= 1000)) delete v.fee; // R1: a bad fee gives no gift
    if (v.at !== undefined && !(Number.isFinite(v.at) && v.at >= 0 && v.at <= 1)) delete v.at; // QA: no valid progress, no gift
    lv.deployed[k] = v;
  }
  lv.eventsDone = obj(L.eventsDone);
  lv.endOffered = L.endOffered === true;
  lv.gifted = L.gifted === true; // R1: old saves have none: a gate still to come pays the gifts
  lv.companionGift = lv.gifted ? Math.max(0, Math.floor(num(L.companionGift))) : 0;
  const offerOk = Array.isArray(L.offer) && L.offer.length > 0 && L.offer.every((r) => r && typeof r.kind === 'string');
  if (!offerOk) { lv.offer = null; lv.endOffered = false; } // the gate offers the rewards again
  lv.rewardTaken = L.rewardTaken && typeof L.rewardTaken === 'object' ? L.rewardTaken : null;
  if (Array.isArray(L.bought) && L.bought.length === CREW.types.length) lv.bought = L.bought.map((x) => num(x));
  lv.pendingGems = Math.floor(num(L.pendingGems));
  lv.pendingTotal = Math.max(lv.pendingGems, Math.floor(num(L.pendingTotal)));
  lv.rewardPending = Math.floor(num(L.rewardPending));
  // X2: a star not yet paid. Old saves have none; a bad cell keeps the gems (paid at the world end).
  const sg = starGemsOf(L.star);
  lv.star = sg > 0 ? { cell: Number.isInteger(L.star.cell) && L.star.cell >= 0 && L.star.cell < w.N ? L.star.cell : -1, gems: sg } : null;
  const bs = obj(L.blockStart);
  if (TOOLS.classes.every((g) => Number.isFinite(bs[g]) && bs[g] >= 0)) lv.blockStart = Object.fromEntries(TOOLS.classes.map((g) => [g, bs[g]]));
  if (Array.isArray(L.tools) && L.tools.length === 3) lv.tools = L.tools.map((t) => Math.min(8, Math.floor(num(t))));
  if (Array.isArray(L.rng) && L.rng.length === 4 && L.rng.every(Number.isFinite)) { lv.rng = L.rng; state._rng.setState(L.rng); }
  // Apply broken cells and damage.
  const bits = unb64(typeof L.broken === 'string' ? L.broken : '');
  for (let i = 0; i < w.N; i++) if (bits[i >> 3] & (1 << (i & 7))) { w.type[i] = 0; w.hp[i] = 0; }
  // L2: cells that changed to another non-air type (flowed liquid, obsidian). Old saves: none.
  const mv = Array.isArray(L.moved) ? L.moved : [];
  for (let k = 0; k + 1 < mv.length; k += 2) {
    const i = mv[k], t = mv[k + 1];
    if (!Number.isInteger(i) || i < 0 || i >= w.N || !Number.isInteger(t) || t <= 0 || t >= MATERIALS.length || MATERIALS[t].core || MATERIALS[t].air) continue;
    if (w.type[i] === t) continue;
    w.type[i] = t;
    w.hp[i] = isDiggable(t) ? MATERIALS[t].hp * w.scale : 0;
  }
  // Obsidian formed in this world joins the totals, whether it still stands or was dug (L2).
  const of = obj(L.obsFormed);
  lv.obsFormed = { n: Number.isInteger(of.n) && of.n > 0 ? of.n : 0, hp: Number.isFinite(of.hp) && of.hp > 0 ? of.hp : 0 };
  if (w.liquidsCount && Number.isInteger(of.lava) && of.lava > 0) lv.obsFormed.lava = Math.min(of.lava, lv.obsFormed.n); // R9-L: lava cells that left the totals
  w.totalHp += lv.obsFormed.hp; w.blockCount += lv.obsFormed.n - (lv.obsFormed.lava || 0);
  lv.peakProgress = Number.isFinite(L.peakProgress) ? Math.min(1, Math.max(0, L.peakProgress)) : 0;
  // L2: the flow queue and sideways counts continue where the save left them. Old saves: empty.
  const fq = [], seenQ = new Set();
  for (const c of (Array.isArray(L.flowQ) ? L.flowQ : [])) if (Number.isInteger(c) && c >= 0 && c < w.N && !seenQ.has(c)) { seenQ.add(c); fq.push(c); }
  lv.flowQ = fq;
  lv.flowSide = {};
  for (const [k, v] of Object.entries(obj(L.flowSide))) { const c = Number(k); if (Number.isInteger(c) && c >= 0 && c < w.N && Number.isInteger(v) && v > 0) lv.flowSide[c] = Math.min(FLOW.side, v); }
  w.flowIn = null;
  // L3: falls continue where the save left them. Old saves: none.
  const cellList = (x) => { const out = [], seen = new Set(); for (const c of (Array.isArray(x) ? x : [])) if (Number.isInteger(c) && c >= 0 && c < w.N && !seen.has(c)) { seen.add(c); out.push(c); } return out; };
  lv.fallQ = cellList(L.fallQ);
  lv.fallWait = cellList(L.fallWait);
  lv.scooped = cellList(L.scooped).filter((c) => w.type[c] === 0); // R9-L. Old saves: none
  w.scoopIn = null;
  lv.fallAcc = Number.isFinite(L.fallAcc) ? Math.min(FALL.tick, Math.max(0, L.fallAcc)) : 0;
  w.fallIn = null;
  const dmg = Array.isArray(L.damaged) ? L.damaged : [];
  for (let k = 0; k + 1 < dmg.length; k += 2) {
    const i = dmg[k], h = dmg[k + 1];
    if (Number.isInteger(i) && i >= 0 && i < w.N && w.type[i] && Number.isFinite(h) && h > 0 && h < w.hp[i]) {
      w.hp[i] = h;
      (w._blastHurt || (w._blastHurt = new Set())).add(i); // A2: only blast damage is saved; keep saving it
    }
  }
  // R9-L: heal records and heal-able damage (saves since 0.6.72). Older saves: the damage healed.
  if (L.hurtKept === 1) {
    const hh = Array.isArray(L.hurtHp) ? L.hurtHp : [];
    for (let k = 0; k + 1 < hh.length; k += 2) {
      const i = hh[k], h = hh[k + 1];
      if (Number.isInteger(i) && i >= 0 && i < w.N && w.type[i] && Number.isFinite(h) && h > 0 && h < w.hp[i]) w.hp[i] = h;
    }
    for (const [k, h] of Object.entries(obj(L.hurt))) {
      const c = Number(k);
      if (Number.isInteger(c) && c >= 0 && c < w.N && w.type[c] && Array.isArray(h) && h.length === 4 && h.every(Number.isFinite)) lv.hurt[c] = h.map((x) => Math.max(-1e12, Math.min(1e12, x)));
    }
  }
  const arr = (x) => (Array.isArray(x) ? x : []);
  arr(L.chestsOpened).forEach((o, k) => { if (w.chests[k]) w.chests[k].opened = !!o; });
  // Found: saved since round 6. In an older save, a chest whose block is broken counts as found.
  const foundBits = arr(L.chestsFound);
  // A cave chest (K2) stands in cave air: it counts as found once its cave opened (below).
  w.chests.forEach((c, k) => { c.found = !!foundBits[k] || !!c.opened || (!Number.isInteger(c.cave) && w.type[c.cell] === 0); });
  arr(L.structDamaged).forEach((o, k) => { if (w.structures[k]) w.structures[k].damaged = !!o; });
  // L3: cleared once (counted). Old saves: a structure whose cells are all empty was counted.
  const clr = arr(L.structCleared);
  w.structures.forEach((s, k) => { s.cleared = !!clr[k] || s.cells.every((c) => w.type[c] === 0 || isLiquid(w.type[c])); });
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
  // Opened caves: valid ids from the save, plus any real cave already reached (an older save
  // has no cavesOpened; this also stops a notice flood after load).
  const co = {};
  for (const [k, v] of Object.entries(obj(L.cavesOpened))) if (v === true && w.caves[Number(k)]) co[Number(k)] = true;
  for (let i = 0; i < w.N; i++) if (w.reach[i] && w.caveId[i] >= 0) co[w.caveId[i]] = true;
  lv.cavesOpened = co;
  w.chests.forEach((c) => { if (Number.isInteger(c.cave) && co[c.cave]) c.found = true; });
  // Units: keep the ones that stand in reachable air.
  state.level.units = (Array.isArray(L.units) ? L.units : []).filter((u) =>
    u && Number.isInteger(u.type) && u.type >= 0 && u.type < CREW.types.length &&
    Number.isInteger(u.pos) && u.pos >= 0 && u.pos < w.N && w.type[u.pos] === 0)
    .map((u) => {
      // R9-L: the target and hit budget continue (a reload replays exactly); a bad target is dropped.
      const tg = Number.isInteger(u.target) && u.target >= 0 && u.target < w.N && isDiggable(w.type[u.target]) ? u.target : -1;
      const v = { id: u.id, type: u.type, gender: u.gender, pos: u.pos, target: tg, travel: num(u.travel), budget: Math.min(64, num(u.budget)) };
      // TNT blasts: the timer and the saved hits continue. Old saves: none (0). Bounded, so an
      // edited save cannot fire a huge blast.
      if (u.type === TNT_TYPE) {
        v.blastT = Math.min(CREW.blast.base, num(u.blastT));
        v.blastHits = Math.min(CREW.types[TNT_TYPE].hitsPerSec * GAME.crewHitsPerSec * CREW.blast.base * 8, num(u.blastHits));
      }
      return v;
    });
  // Old saves: companions without a cell get a deterministic stand cell (reach and frontier are ready).
  for (const k of Object.keys(lv.deployed).sort((a, b) => a - b)) {
    if (lv.deployed[k].cell >= 0) continue;
    const c = fallbackCompanionCell(w, Number(k));
    if (c < 0) delete lv.deployed[k]; else lv.deployed[k].cell = c;
  }
  // dealt must match the world. Recount it from hp.
  let left = 0;
  for (let i = 0; i < w.N; i++) if (w.hp[i] && inTotals(w, w.type[i])) left += w.hp[i]; // R9-L: an older world's liquids are not in its totals
  state.level.dealt = Math.max(0, w.totalHp - left);
  return state;
}


// The gems of a saved level.star (0 when missing or bad).
function starGemsOf(st) { return st && typeof st === 'object' && Number.isInteger(st.gems) && st.gems > 0 ? st.gems : 0; }
// Save helpers. like(def, val): val with the shape of def. A field that def has keeps def's
// type (else def's value is used); a field that def lacks is kept as it is.
function like(def, val) {
  const out = { ...def };
  for (const k of Object.keys(val)) {
    if (val[k] === undefined) continue;
    out[k] = k in def ? likeValue(def[k], val[k]) : val[k];
  }
  return out;
}
function likeValue(def, v) {
  if (def === null || def === undefined) return v;
  if (Array.isArray(def)) return Array.isArray(v) ? v : def;
  if (typeof def === 'object') return v && typeof v === 'object' && !Array.isArray(v) ? like(def, v) : def;
  if (typeof def === 'number') return Number.isFinite(v) ? v : def;
  return typeof v === typeof def ? v : def;
}
// The snapshot's run-length lists must each cover the grid exactly.
function snapOk(snap) {
  if (!snap || typeof snap !== 'object' || !(snap.G > 0) || snap.N !== snap.G ** 3) return false;
  for (const k of ['orig', 'cave', 'struct']) {
    if (typeof snap[k] !== 'string') return false;
    let b;
    try { b = fromB64(snap[k]); } catch { return false; }
    if (b.length % 3) return false;
    let n = 0;
    for (let i = 0; i + 2 < b.length; i += 3) n += b[i + 1] | (b[i + 2] << 8);
    if (n !== snap.N) return false;
  }
  return Array.isArray(snap.heights) && Array.isArray(snap.structures) && Array.isArray(snap.chests);
}
function guardOk(g, w) {
  if (!g || typeof g !== 'object' || Array.isArray(g)) return false;
  return ['x', 'y', 'z', 'taps', 'life', 'windup'].every((k) => Number.isFinite(g[k])) && Number.isInteger(g.cell) && g.cell >= 0 && g.cell < w.N;
}
// A { name: count } map with only finite, non-negative counts.
function numMap(x) {
  const out = {};
  for (const [k, v] of Object.entries(obj(x))) if (Number.isFinite(v) && v >= 0) out[k] = v;
  return out;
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
