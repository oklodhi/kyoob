// Balance bot: plays a full run of 66 worlds with the real rules.
// Player model: taps 1 a second for the first 10 minutes of each world, then idles.
// The player is present for half of the guard events.
import * as S from '../src/sim.js';
import { CREW, TOOLS } from '../src/content.js';
import { makeRng } from '../src/rng.js';
import { coords } from '../src/world.js';

export function runBot(seed, opts = {}) {
  const worlds = opts.worlds || S.RUN_LENGTH;
  const tapSeconds = opts.tapSeconds ?? 600;
  const rng = makeRng(`bot:${seed}`);
  const state = S.newRun(seed);
  const rows = [];
  let softLocks = 0;
  for (let n = 0; n < worlds; n++) {
    const L = () => state.level;
    const w = () => state._w;
    let t = 0, lastDealt = 0, stall = 0;
    const present = rng() < 0.5;
    while (!L().endOffered) {
      // Taps on a frontier cell near the planet's top face.
      if (t < tapSeconds) {
        const it = w().frontier.values().next();
        if (!it.done) S.tap(state, it.value);
      }
      if (L().guard && present) S.tapGuard(state);
      if (t % 5 === 0) buyAll(state, rng);
      S.step(state, 1, { online: true, night: t % 1200 > 800 });
      state.events.length = 0;
      t++;
      if (t % 600 === 0) {
        if (L().dealt - lastDealt < 1e-6) stall++; else stall = 0;
        lastDealt = L().dealt;
        if (stall >= 3 || t > 40 * 3600) { softLocks++; break; }
      }
    }
    rows.push({ world: state.world, family: state._w.family, sec: t, units: L().units.length,
      shards: state.persist.shards, gems: state.persist.gems, tools: Math.max(...L().tools), types: L().bought.filter((b) => b > 0).length });
    if (!L().endOffered) break;
    for (const id of Object.keys(state.persist.ach)) S.claimAchievement(state, id);
    // A collector takes the convert reward on every third world, else an unlock.
    S.chooseReward(state, n % 3 === 2 ? 0 : 1);
    S.nextWorld(state);
  }
  const hours = rows.reduce((a, r) => a + r.sec, 0) / 3600;
  return { seed, hours, softLocks, rows, state };
}

function buyAll(state, rng) {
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
  // Tools: one shared set. Pick first (most blocks are stone), then shovel, then axe.
  for (let guard = 0; guard < 10; guard++) {
    let bought = false;
    for (const cls of [1, 0, 2]) {
      if (state.level.tools[cls] >= TOOLS.maxTier(w.family)) continue;
      if (state.persist.gems >= S.toolCost(state, cls)) { S.buyTool(state, cls); bought = true; break; }
    }
    if (!bought) break;
  }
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
  for (const seed of seeds) {
    const t0 = Date.now();
    const r = runBot(seed, { worlds });
    console.log(`seed ${seed}: ${r.hours.toFixed(1)} h, soft locks ${r.softLocks}, ${((Date.now() - t0) / 1000).toFixed(0)} s real`);
    for (const row of r.rows) if (row.world <= 3 || row.world % 6 === 0 || row.world === worlds)
      console.log(`  w${row.world} f${row.family} ${(row.sec / 60).toFixed(0)} min units ${row.units} shards ${row.shards.toExponential(1)} gems ${row.gems} kuchuTool ${row.tools} types ${row.types}`);
  }
}
