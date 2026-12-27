// Balance bot: plays a full run of 66 worlds with the real rules.
// Player model: taps 1 a second for the first 10 minutes of each world, then idles.
// The player is present for half of the worlds: then the player taps guards and opens found chests.
// Achievements (design-r7 item 10, release E1): claimed during play, as the toast tells a real
// player: every 5 s when present, every 10 min when away; and at world end.
// Gems and blocks: tools first (pick, then shovel; the shovel is skipped when its group has < 1000
// blocks on this planet; the axe only on a forest planet, after the pick is maxed, with gems above
// the ladder reserve). The bot places found companions (owned at once since R1) by the R1 policy
// (buyCompanions), only with gems above a reserve for this planet's and the next planet's tools.
import * as S from '../src/sim.js';
import { CREW, TOOLS, BUFFS } from '../src/content.js';
import { COMPANIONS, MATERIALS, BIOMES } from '../src/data.js';
import { makeRng } from '../src/rng.js';
import { coords } from '../src/world.js';
import { writeFileSync } from 'node:fs';

export function runBot(seed, opts = {}) {
  const worlds = opts.worlds || S.RUN_LENGTH;
  const tapSeconds = opts.tapSeconds ?? 600;
  const rng = makeRng(`bot:${seed}`);
  const state = S.newRun(seed);
  const rows = [];
  let softLocks = 0;
  const rare = {};
  const firstCrew = {};               // crew type index -> first world it was bought
  const firstTier = [{}, {}, {}];     // tool class -> tier -> first world it was bought
  for (let n = 0; n < worlds; n++) {
    const L = () => state.level;
    const w = () => state._w;
    let t = 0, lastDealt = 0, stall = 0, caveEvents = 0;
    const present = rng() < 0.5;
    const P = state.persist;
    const ctx = { group: pristineGroups(w()), spent: { tools: 0, companions: 0, blocks: [0, 0, 0] }, claimedLive: 0, blockWaits: 0, waitCls: [0, 0, 0], buys: [], t: 0, firstTier, world: state.world, companions: opts.companions || 'crew' };
    const gems0 = P.gems, life0 = P.lifetimeGems;
    while (!L().endOffered) {
      // Taps on a frontier cell near the planet's top face.
      if (t < tapSeconds) {
        const it = w().frontier.values().next();
        if (!it.done) S.tap(state, it.value);
      }
      if (L().guard && present) S.tapGuard(state);
      if (present) w().chests.forEach((c, k) => { if (c.found && !c.opened) S.openChestAt(state, k); });
      if (t % 5 === 0) {
        if (present || t % 600 === 0) for (const id of Object.keys(P.ach)) if (S.claimAchievement(state, id).ok) ctx.claimedLive++;
        ctx.t = t;
        buyAll(state, rng, ctx);
      }
      S.step(state, 1, { online: true, night: t % 1200 > 800 });
      for (const e of state.events) { if (e.kind === 'rare') rare[e.id] = (rare[e.id] || 0) + 1; else if (e.kind === 'cave') caveEvents++; }
      state.events.length = 0;
      t++;
      if (t % 600 === 0) {
        if (L().dealt - lastDealt < 1e-6) stall++; else stall = 0;
        lastDealt = L().dealt;
        if (stall >= 3 || t > 40 * 3600) { softLocks++; break; }
      }
    }
    L().bought.forEach((b, k) => { if (b > 0 && firstCrew[k] === undefined) firstCrew[k] = state.world; });
    rows.push({ world: state.world, family: state._w.family, sec: t, units: L().units.length,
      shards: P.shards, gems: P.gems, tools: Math.max(...L().tools), toolTiers: [...L().tools], maxTier: TOOLS.maxTier(state._w.family),
      types: L().bought.filter((b) => b > 0).length, present,
      gemsStart: gems0, gemsIn: P.lifetimeGems - life0, spentTools: ctx.spent.tools, spentCompanions: ctx.spent.companions,
      claimedLive: ctx.claimedLive, spentBlocks: ctx.spent.blocks, wallet: [0, 1, 2].map((c) => S.groupBalance(state, c)), blockWaits: ctx.blockWaits, waitCls: ctx.waitCls, blockStart: { ...L().blockStart }, toolBuys: ctx.buys, compPlaced: Object.keys(L().deployed).length, compFirst: ctx.compFirst ?? -1, caveEvents, caves: w().caves.length });
    if (!L().endOffered) break;
    for (const id of Object.keys(state.persist.ach)) S.claimAchievement(state, id);
    // A collector takes the convert reward on every third world, else an unlock.
    S.chooseReward(state, n % 3 === 2 ? 0 : 1);
    S.nextWorld(state);
    // Gem income of this world includes its end: world clear, end claims, the convert reward.
    rows[rows.length - 1].gemsIn = P.lifetimeGems - life0;
  }
  const hours = rows.reduce((a, r) => a + r.sec, 0) / 3600;
  return { seed, hours, softLocks, rows, state, rare, firstCrew, firstTier };
}

// Non-liquid blocks of each tool group in the freshly generated planet (item 1's pristineCount).
function pristineGroups(w) {
  const n = { shovel: 0, pick: 0, axe: 0 };
  const type = w.orig ? w.orig.type : w.type;
  for (let i = 0; i < w.N; i++) { const m = MATERIALS[type[i]]; if (m && m.tool && !m.liquid) n[m.tool]++; }
  return n;
}
const MIN_GROUP = 1000;
const MIN_WOOD = 500; // a forest planet: the axe is worth its gems only here
// Tools worth owning on this planet: the pick always, the shovel if its group is big enough.
const ladder = (ctx) => [1, 0].filter((cls) => cls === 1 || ctx.group[TOOLS.classes[cls]] >= MIN_GROUP);

function buyAll(state, rng, ctx) {
  const w = state._w;
  // Crew: buy the type with the most hits per shard, many times. There is no limit.
  for (let guard = 0; guard < 60; guard++) {
    let best = -1, score = 0;
    for (let k = 0; k < CREW.types.length; k++) {
      if (!S.crewUnlocked(state, k)) continue;
      const cost = S.crewCost(state, k);
      if (state.persist.shards < cost) continue;
      const sc = CREW.types[k].hitsPerSec / cost;
      if (sc > score) { score = sc; best = k; }
    }
    if (best < 0) break;
    const spot = randomStand(state, rng);
    if (spot < 0 || !S.placeCrew(state, best, spot).ok) break;
  }
  // Tools: one shared set. Pick first (most blocks are stone), then shovel; the axe only after the
  // pick is maxed. A tool whose group has < 1000 blocks here is skipped. Each upgrade costs gems
  // AND blocks from the tool group's wallet (E2); the bot waits until it has both.
  const max = TOOLS.maxTier(w.family);
  let waited = false;
  for (let guard = 0; guard < 10; guard++) {
    let bought = false;
    for (const cls of [1, 0, 2]) {
      if (state.level.tools[cls] >= max) continue;
      if (cls === 0 && ctx.group.shovel < MIN_GROUP) continue;
      // The axe digs little: bought only on a forest planet (>= 500 wood), after the pick is maxed,
      // with gems above the ladder reserve.
      if (cls === 2 && (ctx.group.axe < MIN_WOOD || state.level.tools[1] < max || state.persist.gems < S.toolCost(state, 2).gems + ladderReserve(state, ctx))) continue;
      const cost = S.toolCost(state, cls);
      if (state.persist.gems < cost.gems) continue;
      if (S.groupBalance(state, cls) < cost.blocks) { if (!waited) ctx.waitCls[cls]++; waited = true; continue; }
      const r = S.buyTool(state, cls);
      if (!r.ok) continue;
      ctx.spent.tools += cost.gems;
      ctx.spent.blocks[cls] += cost.blocks;
      ctx.buys.push([cls, r.tier, ctx.t]);
      if (ctx.firstTier[cls][r.tier] === undefined) ctx.firstTier[cls][r.tier] = ctx.world;
      bought = true; break;
    }
    if (!bought) break;
  }
  if (waited) ctx.blockWaits++; // checks (every 5 s) where gems were there but blocks were not
  buyCompanions(state, rng, ctx);
}

// Gems for the rest of the pick and shovel ladder on this planet.
function ladderReserve(state, ctx) {
  const max = TOOLS.maxTier(state._w.family);
  let reserve = 0;
  for (const cls of ladder(ctx)) for (let t = state.level.tools[cls] + 1; t <= max; t++) reserve += TOOLS.cost(t, state.world, S.toolShare(state, cls));
  return reserve;
}

// Gems for the pick and shovel ladder of the next planet (tier 1 to its max tier, next world's prices;
// its shares are not known yet, so the full price: an upper bound since E2.3).
function nextLadder(state) {
  const b = BIOMES[state.order[state.world % S.RUN_LENGTH]];
  if (!b) return 0;
  let g = 0;
  for (let t = 1; t <= TOOLS.maxTier(b.family); t++) g += 2 * TOOLS.cost(t, state.world + 1);
  return g;
}

// opts.companions: 'crew' (default: where the most crew stand), 'random' (a random stand spot), 'none'.
// R1 policy (Product, models a real player): placing costs a per-planet fee, so the bot places a
// companion only where >= MIN_NEAR crew units stand inside its radius ('crew' mode), and places at
// most min(owned, 1 + floor(crew / CREW_PER_COMPANION)) companions per planet, best buff first.
const MIN_NEAR = 3;
const CREW_PER_COMPANION = 25;
function buyCompanions(state, rng, ctx) {
  if (ctx.companions === 'none') return;
  const P = state.persist, L = state.level;
  // Gems kept for tools: the rest of the pick and shovel ladder here and the whole pick and shovel
  // ladder of the next planet. Only gems above it place companions. R1: the fee is back
  // and is paid on every planet, so a player buys tools first (tools reset each world too).
  const reserve = ladderReserve(state, ctx) + nextLadder(state);
  for (let guard = 0; guard < 50; guard++) {
    const placed = Object.keys(L.deployed).length;
    if (placed >= 1 + Math.floor(L.units.length / CREW_PER_COMPANION)) break;
    const buffs = S.companionBuffs(state);
    let best = -1, bestPct = 0, bestCost = Infinity;
    for (let sp = 0; sp < COMPANIONS.length; sp++) {
      if (!P.discovered[sp] || L.deployed[sp]) continue; // R1: found = owned (no unlock price)
      const b = S.companionBuff(sp);
      if (!b || buffs[b.type] >= BUFFS.capPerType) continue;
      const cost = S.companionDeployCost(sp, state.world);
      if (P.gems < cost + reserve) continue;
      if (b.pct > bestPct || (b.pct === bestPct && cost < bestCost)) { bestPct = b.pct; bestCost = cost; best = sp; }
    }
    if (best < 0) break;
    let spot;
    if (ctx.companions === 'random') spot = randomStand(state, rng);
    else { const c = crewStand(state); if (c.n < MIN_NEAR) break; spot = c.cell; }
    if (spot < 0) break;
    const fee = S.companionDeployCost(best, state.world);
    if (!S.deployCompanion(state, best, spot).ok) break;
    ctx.spent.companions += fee;
    if (ctx.compFirst === undefined) ctx.compFirst = ctx.t;
  }
}

// Design-r7 item 6: the bot deploys a companion where the most crew stand within BUFFS.radius
// (a player puts the pet by the crew). Candidates: the cells the crew stand on.
// Returns { cell, n }: the best cell and the crew units within the radius of it.
function crewStand(state) {
  const w = state._w, units = state.level.units, r2 = BUFFS.radius * BUFFS.radius;
  const pts = units.map((u) => coords(w, u.pos));
  let best = -1, bn = 0;
  for (let i = 0; i < units.length; i++) {
    const c = units[i].pos;
    if (w.type[c] !== 0 || !w.reach[c]) continue;
    const [x, y, z] = pts[i];
    let n = 0;
    for (const [a, b, d] of pts) if ((a - x) ** 2 + (b - y) ** 2 + (d - z) ** 2 <= r2) n++;
    if (n > bn) { bn = n; best = c; }
  }
  return { cell: best, n: bn };
}

function randomStand(state, rng) {
  const w = state._w;
  const arr = [...w.frontier];
  for (let tries = 0; tries < 20; tries++) {
    const f = arr[Math.floor(rng() * arr.length)];
    const [x, y, z] = coords(w, f);
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const j = (x + dx) + w.G * ((y + dy) + w.G * (z + dz));
      if (w.type[j] === 0 && w.reach[j]) return j;
    }
  }
  return -1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const seeds = (process.argv[2] || 's1').split(',');
  const worlds = Number(process.argv[3]) || S.RUN_LENGTH;
  const sum = (a, f) => a.reduce((x, r) => x + f(r), 0);
  for (const seed of seeds) {
    const t0 = Date.now();
    const r = runBot(seed, { worlds });
    if (process.env.BALANCE_JSON) writeFileSync(`${process.env.BALANCE_JSON}-${seed}.json`, JSON.stringify({ hours: r.hours, rows: r.rows, firstCrew: r.firstCrew, firstTier: r.firstTier, rare: r.rare }));
    const longest = r.rows.reduce((a, x) => (x.sec > a.sec ? x : a));
    console.log(`seed ${seed}: ${r.hours.toFixed(1)} h, longest w${longest.world} ${(longest.sec / 3600).toFixed(2)} h, soft locks ${r.softLocks}, max crew ${Math.max(...r.rows.map((x) => x.units))}, rare ${JSON.stringify(r.rare)}, deploys ${r.state.persist.stats.deploys}, chests ${r.state.persist.stats.chests}, ${((Date.now() - t0) / 1000).toFixed(0)} s real`);
    const fams = {};
    for (const row of r.rows) (fams[row.family] ||= []).push(row);
    console.log('  per family (worlds, total h, mean min/world): ' + Object.entries(fams).map(([f, a]) => `f${f} ${a.length}w ${(sum(a, (x) => x.sec) / 3600).toFixed(1)}h ${(sum(a, (x) => x.sec) / 60 / a.length).toFixed(0)}m`).join(' · '));
    console.log('  first world bought, crew: ' + CREW.types.map((c, k) => `${c.id} ${r.firstCrew[k] ?? '-'}`).join(' · '));
    console.log('  first world bought, tool tiers: ' + TOOLS.classes.map((c, k) => `${c} ` + (Object.entries(r.firstTier[k]).map(([t, wd]) => `t${t}:w${wd}`).join(',') || '-')).join(' | '));
    console.log(`  gems: in ${sum(r.rows, (x) => x.gemsIn)}, tools ${sum(r.rows, (x) => x.spentTools)}, companions ${sum(r.rows, (x) => x.spentCompanions)}, end wallet ${r.state.persist.gems}; claims during play ${sum(r.rows, (x) => x.claimedLive)}`);
    const endShare = sum(r.rows, (x) => x.toolTiers[1] / x.maxTier) / r.rows.length;
    console.log(`  pick at world end: mean ${(endShare * 100).toFixed(0)}% of max`);
    for (const row of r.rows) if (row.world <= 3 || row.world % 6 === 0 || row.world === worlds)
      console.log(`  w${row.world} f${row.family} ${(row.sec / 60).toFixed(0)} min units ${row.units} tools ${row.toolTiers.join('')}/${row.maxTier} gems start ${row.gemsStart} in ${row.gemsIn} tools ${row.spentTools} comp ${row.spentCompanions} types ${row.types} blocks spent ${row.spentBlocks.join('/')} wallet ${row.wallet.join('/')} block waits ${row.blockWaits}`);
  }
}
