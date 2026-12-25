# Kyoob round 7: design (Product)

Owner requests: docs/owner-requests-r7.md. Author: Product, with the play-tester's view (/tmp/user/report.md, report2.md).
The Lead owns items 3 (dock order, shipped), 8 (orientation, shipped), 7 (ambient shadows, shipping) and the counter-animation change (shipping). This doc skips them.
Items 15, 16 and 17 are process. They are covered by the "Player check" lines, the TL;DR per release, and the rule "one release = one change".

## 0. Rules for every release

- **One release = one change.** It ships alone. `npm test` (sim, models, save, balance) and `node test/browser/run.js` pass before the push.
- **Determinism.** Every rule change is in src/sim.js or src/world.js. Random numbers come only from `state._rng` or a seeded stream (`makeRng(\`${seed}:<name>:${world}\`)`). The view (life.js, ambient.js, render.js) may use `Math.random()` only for looks that never change the state.
- **Saves.** `SAVE_VERSION` stays 1. A new field has a default in `validate()`. An old save loads and keeps playing. Each release that adds a field adds one case to test/save.test.js ("old save without X loads; X = default").
- **Balance band.** 5 seeds: 95–115 h, longest world ≤ 5 h, 0 soft locks (test/balance.test.js). A release that touches rules runs the bot.
- **Phone budget (iPhone, 402×874 @3x).** Today: figures use 2 draw calls (ModelPool), weather and life use 1 points call. A release may add **at most 1 draw call** and **at most 300 points** in the worst case (200 crew, 10 companions). Frame time on the "phone" browser profile with 200 crew stays within +1 ms of the previous build (test/browser perf case). No new lights, no new shadow casters, no per-frame allocations in loops.
- **Release log (item 16).** Each release gets a GitHub release with the one-line TL;DR below, and a before/after screenshot pair from the browser harness when the change is visible (phone 402×874, night).
- **Text.** Short, plain words. A number with a unit. The desktop says "Click", the phone says "Tap".

---

## Item 1. Block counts and tool upgrades

> **OWNER DECISION (2026-12-19), overrides the "need, not a price" text below:** blocks are a
> **wallet that upgrades spend**. Each block kind (and each tool group total) has a balance =
> lifetime dug − spent on upgrades. Upgrades take gems AND blocks from the wallet. Discovery
> keeps showing a running counter for each block: the wallet balance (lifetime minus spent), and
> the lifetime total may be shown beside it. Product must re-derive the block prices so the
> wallet never blocks progress (the crew always refills it within a world) and keep the balance
> band. The wallet carries across worlds unless Product decides a reset with a reason.

### Behavior (decided)
- Discovery > Blocks: each found block tile shows **"Dug 12,480"**: the lifetime number of blocks of that kind broken by anyone (player, crew, crumble, lightning). It never goes down. We count blocks **dug** (broken), not single hits. A hit count would be in the millions and mean nothing to a player.
- The Blocks tab groups tiles by the tool that digs them: **Soft** (shovel: dirt, sand, snow…), **Rock** (pick: stone, ores…), **Wood** (axe: logs, planks, leaves…). Each group header shows "Dug on this planet: 312".
- Tool upgrades need **gems + blocks dug on this planet** of the tool's group. The blocks are a **need, not a price**: they are not taken away. Example row: **"Copr Pick · 💎7 · Rock 212/300"**. The button says "Dig 88 more rock" until the need is met, then "Upgrade 💎7".
- Need for tier t of group g: `need(t, g) = ceil(TOOLS.needShare × t × pristineCount(g))`, with `needShare = 0.01`. pristineCount is the number of non-liquid blocks of that group in the freshly generated planet. So tier 1 needs 1% of the planet's rock, tier 8 needs 8%. **This can never be impossible.** The crew digs past 8% of every group long before the 90% gate.
- The need resets with the tools at each new world (counts "on this planet" start at 0).

### Code
- sim.js `breakBlock`: add `L.dug = { shovel, pick, axe }` (+1 for the block's tool group; liquids do not count). `stats.matBlocks` already holds the lifetime count; keep it.
- sim.js `attachWorld`: compute `w.groupCount` from `w.orig.type` (derived, not saved).
- sim.js `buyTool`: new reason `'dig'` when `L.dug[g] < toolNeed(state, cls)`. Export `toolNeed(state, cls)`.
- content.js `TOOLS.needShare = 0.01`.
- ui.js Blocks tab (around line 468): "Dug N" under each tile, group headers. Tools sheet: the need text and the button state.
- test/balance.js: the bot respects the need (it calls `S.buyTool` and gets `'dig'`).

### Must not change
Old saves: `L.dug` is missing → default `{shovel:0, pick:0, axe:0}`. A mid-world old save then needs fresh digging for the next tier. That is acceptable: the crew keeps digging, nothing locks.

### Acceptance
- node: break 10 stone and 3 dirt → `L.dug.pick === 10`, `L.dug.shovel === 3`; `stats.matBlocks.stone` grows by 10.
- node: `buyTool` with enough gems but `L.dug.pick < need` → `{ok:false, reason:'dig'}`; after enough digging → ok. Gems are taken, `L.dug` is unchanged.
- node: for every family, `need(maxTier, g) ≤ 0.1 × pristineCount(g)`.
- node: old save without `level.dug` loads.
- browser: Tools sheet shows "Rock 0/N" at a world start; after `devDigTo(0.2)` the button is enabled. The Blocks tile shows "Dug" with the stats number.

### Player check
A first-time player reads "Rock 212/300" as a crafting need, like Minecraft. Risk: they may think the blocks are spent. The button text "Dig 88 more rock" and the unchanged "Dug" count answer that. Risk: "Rock" vs block names: the group header lists 3 example blocks.

---

## Item 2. Crew hit animations per crew type

### Behavior (decided)
| Crew | What the player sees | Rules |
| --- | --- | --- |
| Villager, Kuchu, Puchu | Pickaxe swing (exists). Both looks hold the pick. | unchanged |
| Iron Goalem | No tool. Both fists smash down in turn. A small dust puff on each hit. | unchanged |
| Minecrate Drill | The front drill spins fast only while working, with sparks. Idle: slow spin. | unchanged |
| **TNTeam** | No swing. It drops a lit TNT on the target, steps back, and the TNT blows up with a flash and debris. | **Blast** (below) |
| Beeken Laser | A thin glowing beam from its core to the target block while it hits. The block face glows. | unchanged |
| Sculk Siphon | Sonic rings (2 thin squares) travel from its body to the block. The block darkens toward sculk teal as it is drained. | unchanged |
| Netheright Bore | Its big drill spins with ember sparks. On each break it lunges into the hole. | unchanged |
| Void Engine | The target block shrinks and swirls into a small purple vortex, then the pieces are pulled into its core (inward chips, not outward). | unchanged |

**TNT blast rule (decided: plus shape, target first; Product change in A2).** A TNTeam unit saves its hits and lets them go as one blast every `blastSec`. The blast hits the target block and its up to 6 face neighbors (a 3D plus shape: it reads clearly on voxels and never digs a deep pit). The saved hits go to the target first, until it breaks. Any overflow goes in equal shares to the eligible neighbors, in the fixed order +x, −x, +y, −y, +z, −z (deterministic). A neighbor that needs less than its share breaks, and the rest is shared again over the others. Hits left when every cell broke carry to the next blast (at most one blast's worth). So neighbors take damage only when there is overflow. Damage per second stays the same as a unit of the same hits a second:
- the unit keeps saving hits while it walks (at most one blast's worth);
- on soft blocks the blast goes off early, as soon as the saved hits break every eligible cell, so no hit is wasted;
- blast damage does not heal (the crew heal would take back the overflow on the neighbors).
`blastSec = max(1.2, 3.0 − 0.1 × (n − 1))`, with n = TNTeam units on this planet. One TNTeam blasts every 3 s, 19 or more blast every 1.2 s. More TNTeam means faster, livelier blasts: that is "speed fits the unlock and level".
A blast never hits a cell with a chest, the pair's home before the end, or a cell with a crew unit or companion in it. Those cells are skipped and get no share.

### Code
- models.js: new part anims (`fists`, `beamLen`, `ring`), and `pose.work` (0..1) next to `pose.swing`. Goalem arms use `swing` on both arms with a half-phase offset. Beam = one stretched glow box part in the beeken model, length set per instance (no new mesh).
- life.js crew loop (line ~176): set `pose` per type. Beam length = distance to `u.target`. Void and sculk block effects: life.js passes `u.target` + progress to `renderer.markWork(cell, kind, k)`; render.js tints/scales that cell in the existing block shader via a small uniform array (max 16 cells).
- sim.js `stepCrew` and `stepCrewCoarse`: TNT path: `u.blast` timer, `blastCells(state, cell)`. Event `{kind:'blast', cell, n, dealt}` for the view (n: cells hit; dealt: the blast's own damage). Saves keep `u.blastT` and `u.blastHits`.
- main.js drain: `blast` → explosion FX (ambient.js chips + one flash point).

### Budgets
- Beams: ≤ 40 drawn (closest first), inside ModelPool: 0 new draw calls.
- Explosions: at most 4 full FX per second on the whole planet (flash + ≤ 12 chips each). More blasts in that second show 3 chips only. 0 lights, 0 shadow changes, no camera shake. Reduce motion: no flash.
- Work-cell uniforms: 16 cells max.

### Acceptance
- node: one TNTeam on a flat test area: over 30 s it deals the same total damage ±5% as a 12 hits/s unit, in ≥ 9 blasts of up to 7 cells (the hits still saved at 30 s count). A chest cell next to the target keeps its hp. Neighbors take damage only when there is overflow.
- node: catch-up of 1 h with TNTeam gives the same blocks ±3% as 1 s steps (existing catch-up parity test, with TNT added).
- node: blastSec = 3.0 for 1 unit, 1.2 for 19+.
- browser: 200 crew mix (incl. 40 TNTeam, 40 Beeken): perf case passes; screenshot contact sheet of the 8 crew types mid-hit for review.

### Player check
A player sees "who digs how" at a glance, and the crew sheet now feels like a real choice. Risk: TNT blasts near the player's own dig look like damage to "their" hole. They are crew work, as before. Risk: too many flashes at night: the 4/s cap keeps it calm.

---

## Item 4. Liquids and other non-solid blocks

### Behavior (decided)
- **Water, lava and toxic are not dug.** A tap on a liquid makes a splash ring and a sound, no damage, no shards. Crew never target liquids.
- **Liquids flow.** When a cell next to a liquid becomes air, the liquid moves: first **down** (toward the planet core, along the face gravity of that cell), else **sideways** into an air cell whose floor is solid. Volume is kept: the liquid cell moves, its old cell becomes air. A pond dug at its edge drains into the hole; a pond with nowhere to go stays.
- Flow speed: 1 cell per liquid cell per second (it looks like a slow pour, not a teleport).
- **Lava meets water:** the lava cell turns into obsidian (a solid block, diggable, like Minecraft). Rare and fun.
- **Sand and gravel fall** when the block under them breaks (down only, 1 cell per 0.5 s), then rest.
- **Leaves, glass, snow** stay solid blocks but get their own break looks: leaves pop with a leaf burst, glass shatters with shards and a ring sound, snow puffs.
- Progress: liquids are not part of "End of Time". `totalHp` and `blockCount` skip liquids.

### Code
- data.js: liquids keep `liquid: true`. world.js `isDiggable`: false for liquids. world.js and `fromSnapshot` totals skip liquids.
- sim.js `tap`: liquid → `{ok:true, splash:true}` (event `splash`). `chooseTarget` already uses `isDiggable`.
- sim.js new `stepFlow(state)` called in `step()` once per whole second (with `rollEvents`), and a bounded loop in catch-up: a queue `w.flowQ` of cells to check, fed by `breakBlock` (the 6 neighbors). At most **64 moves per second**; the rest waits in the queue. Order: queue order (deterministic).
- Saves: cell types are already saved as broken/changed cells. A liquid that moved writes its new type in the snapshot. Check world.js snapshot keeps non-air changes (moved liquid = a changed cell, the old cell = broken). If the snapshot only knows "broken", add a `moved` list (cell, type); default empty.
- render.js: `markCell` for moved cells (existing path). Liquid mesh is the existing liquid material.
- life.js/ambient.js: splash ring, leaf burst, glass shatter, snow puff (points only).

### Must not change
Old saves load. Their progress may rise by up to 4% (liquid share of a planet) because liquids leave the total. If that crosses 90%, the world-end card shows: acceptable and tested.

### Budgets
Flow: ≤ 64 cell moves per second, each re-meshes one chunk at most (existing chunk dirty path). FX: ≤ 20 points per splash.

### Acceptance
- node: a 3×3 pond, dig the block under its middle → after 3 s the water is in the hole, the total water cell count is the same.
- node: water next to lava → obsidian; count of lava −1.
- node: sand over a dug cell falls 1 cell; never floats.
- node: `totalHp` of a world excludes liquids; progress after load of an old save is ≤ old + 0.04.
- node: flow is deterministic: two runs with the same seed and actions give identical `w.type`.
- browser: tap on water → no shards change, splash event.

### Player check
Water now acts like water, so the world feels alive and less "every cube is the same". Risk: a player taps a pond to "dig" it and nothing breaks. The splash and a one-time hint "Water flows: dig next to it" answer that.

---

## Item 5. Placing crew and companions: clear feedback

### Behavior (decided)
- On the **first** successful placement of a placing session, the camera eases toward the tap point to about 45% of the current distance (never past the closest zoom) in 400 ms, and stays there while the placing bar is open. Later placements do not re-zoom. When the player taps Done (or placing ends), the camera eases back to the view it had before, in 500 ms.
- Each placement: the figure drops from 3 cells up and lands with a dust puff, and a **landing ring** (a flat glowing square ring, 1.5 blocks wide) grows and fades in 0.6 s. A short "+1 Villager" label floats up from the spot.
- Companions: the same zoom, plus their existing drop-in and halo.
- Reduce motion: no zoom, ring only. A drag or pinch by the player during placing cancels the zoom (their camera wins).

### Code
- main.js `onTap` placing branch: on first ok → `renderer.focusOn(point, { dist: 0.45 × dist, dur: 400, keepUserOrbit: true })`; save the prior view; on `setPlacing(null)` → `renderer.restoreView(saved, 500)`.
- render.js: `restoreView()` next to `focusOn()`.
- life.js: drop offset for new units (like companion drops); ring via the ModelPool `halo`-like flat part.

### Budgets
1 ring part per placement, alive 0.6 s. 0 new draw calls.

### Acceptance
- browser: select Villager, tap the planet → within 500 ms the camera distance is 40–50% of before, and the placed unit's screen position is within 20% of the screen center. Done → distance back to ±2% of before. Second tap: no extra zoom.
- browser: reduce motion on → distance unchanged.

### Player check
The tester said placed villagers are "2 to 3 pixels tall". After this they see each one land. Risk: zoom when the player wants to place many crew across the planet: they can still drag to move around, and the zoom does not repeat.

---

## Item 6. Companion buffs work within a radius

### Behavior (decided)
- A companion's buff reaches crew within **6 blocks** of it (straight-line distance, center to center). The Kuchu Puchu pair reaches **8 blocks** around their home.
- The cap of +50% per buff type now applies **per crew unit** (sum of the companions near that unit).
- **Marker:** keep the golden halo (mine vs wild). Add a **buff ring**: a dotted ring of 24 small glowing dots on the ground at 6 blocks around the companion, in the buff's color (hit speed = cyan, hit power = orange, shard gain = violet). The ring is faint (alpha 0.25) all the time, and bright for 5 s after the companion lands, while the Discovery > Companions sheet is open, and while placing a companion (preview ring follows the finger's hit point).
- Crew inside a ring show a tiny spark of the buff color now and then (1 per unit per 4 s), so the player sees who gets it.
- Card text: "Hit power +12% · crew within 6 blocks".

### Code
- sim.js `companionBuffs(state)` → `buffsAt(state, cell)`; `effects(state, unit)` takes the unit. `stepCrew` / `stepCrewCoarse` compute effects per unit. Cache per step: for each unit, the sum over deployed companions (≤ 43) by distance: ≤ 250 × 43 checks a step.
- content.js `BUFFS.radius = 6`, `BUFFS.pairRadius = 8`.
- Potions still apply to all crew.
- life.js: ring dots through ambient points (the points pool), each dot placed at `feet()` of the surface cell at that angle, recomputed every 2 s (not per frame).
- ui.js card text. test/balance.js: the bot deploys a companion at the cell with the most crew within 6 blocks (not a random spot).

### Budgets
24 dots × up to 10 companions = 240 points, 0 new draw calls. Ring recompute every 2 s.

### Acceptance
- node: a unit 5 blocks from Cowz gets +7% hit power; a unit 7 blocks away gets 0.
- node: cap per unit: 6 hit-power companions around one unit → +50%.
- node: catch-up parity test still passes.
- balance: 5 seeds stay in band (expected +2–4 h; if out, tune `ECONOMY.scaleQ`, not the buff table).
- browser: after deploy, 24 ring dots exist near the companion for 5 s at alpha ≥ 0.8, then ≤ 0.3.

### Player check
Now "where I put my pet" matters, and the ring tells why. Risk: the player thinks the halo is the range. The ring color matches the buff icon on the card; the halo stays gold for all companions.

---

## Item 9. Important notifications stay; tap takes you there

### Behavior (decided)
- **Located notices** (a hidden cave opened, a chest found, a rare scene) stay on screen until the player taps or swipes them away. At most 3 stay; a 4th pushes the oldest located notice into the Discovery list (not lost). Notices without a place (level up, achievements) keep their timer.
- **Tap:** the planet turns to the face nearest the target and zooms so about 12 blocks fit across, with the target in the screen center (800 ms, the existing `focusOn`). A **marker** appears: a bouncing golden arrow pointing down at the target cell, plus a pulsing ring on it. The marker stays 30 s, or until the target is reached (cave: the player or crew breaks into it; chest: opened).
- If the target is behind other blocks (inside a cave), the camera still centers on the closest open surface cell above it, and the arrow points into the ground with a label "Dig here".
- Zoom must be reliable from any start: any face, any zoom level, during ambient spin.

### Code
- ui.js `toast(…, {sticky: true, target: {cell}})`: no timeout; swipe to dismiss; `onTap` → `h.focusTarget(cell)`.
- main.js `focusTarget(cell)`: picks the nearest open surface cell (reach), calls `renderer.focusOn(point, {dist: fitBlocks(12)})`, sets `life.marker = {cell, t: 30}`.
- render.js: `focusOn` must clamp distance to the zoom bounds, end the ambient spin, and keep the player's orbit afterward (item 8 rule).
- life.js: marker arrow + ring in the ModelPool.

### Acceptance (browser, the item's tests)
- From each of 6 faces and 3 zoom levels (far, default, near), `focusTarget(cell)` on a cell on the opposite face → after 900 ms the cell projects within the central 30% of the screen, the pick ray from the screen center hits the cell or its open neighbor, and the distance is within the zoom bounds. 18 cases.
- During ambient spin → the spin stops and the same check passes.
- A user drag during the focus cancels it; the orientation stays where the user left it.
- A sticky toast stays ≥ 60 s; a swipe removes it; 4 located notices → 3 on screen + 1 in Discovery.

### Player check
The tester's top complaint: "I am told a chest is waiting, but I can't find it." After this, one tap shows it. Risk: notices pile up during long play. The cap of 3 and swipe keep the screen clean.

---

## Item 10. Balance across 66 planets

### What the bot shows today (seed s1, current code)
| Finding | Number | Why it hurts |
| --- | --- | --- |
| Units placed per world | 120 → **360** | Real players will not tap 360 times per world. The band is tuned on a bot that does. A normal player is far slower: "stuck" feeling. |
| Tools owned at world end | tier 1–2 of max 2–8 | Tool prices `9 × 2.2^(t−1)` grow faster than gem income (~4 + 1.5w per world). Tiers 4–8 are never affordable. The Tools sheet always shows a price far above the wallet: "not enough". |
| Crew types | Void Engine **never** bought; Sculk first w32, Bore w40 | Sculk's hits per shard is worse than Beeken and Bore: a trap. Void is out of reach for a spend-as-you-go player. |
| World 1 | 48 min (21 min when the bot claims achievements during play) | The first-time player waits too long for the first upgrade. |
| Family spikes | Ashlands, Endlands, Void worlds take 2–3× their neighbors | Their blocks are 2.5–4.5× harder AND `tierGrowth 1.18^family` adds more. Double counted. |
| Late worlds | power grows only with log(shards) after the last crew type | Time per world grows exponentially at the end. |

### Target curves (decided)
- **Time per world:** from ~30 min (worlds 1–9), to ~1 h (world 20), ~1.5–2 h (world 50), ≤ 3.5 h (world 66). Smooth: neighbor worlds differ by < 2×, no family spike. Total 95–115 h.
- **Crew types first affordable (first bought by the bot):** Villager, Goalem, Drill, TNTeam, Beeken: world 1. Sculk: world 3. Bore: world 7. Void: about world 20. Every type is used in a full run.
- **Crew placed per world:** ≤ 200 at the end of the run (down from 360), ~65 in world 1.
- **Tools:** the pick (70–100% of all block strength) reaches the family's max tier in the first loop (worlds 1–9). Later, the player ends a world at about 60–70% of the max pick tier on average, and must choose between pick, shovel and companions. No tool price is above about 1.5 worlds of gem income.
- **Gems per world:** world clear `4 + 1.5w` + achievements (big in early worlds) + the convert reward. Spend: the pick ladder `≈ m(m+2) × (1 + 0.01(w−1))` gems for max tier m (48–80 at w1, 70–110 at w40), plus companion deploys.

### Formula changes (exact)
| Where | Today | New |
| --- | --- | --- |
| content.js `CREW.types[].cost` | 40, 300, 2e3, 1.2e4, 8e4, 5e5, 9e5, 2e6 | **`20 × hitsPerSec × 2^k`** (k = type index), rounded: 20, 80, 400, 1900, 9600, 48000, 230000, 1150000. Each type gives half the hits per shard of the type before it: a clean ladder, no trap. |
| content.js `CREW.costGrowth` | 1.10 | **1.40** (fewer, stronger units) |
| content.js `TOOLS.mult` | 1, 1.8, 3.2, 5.6, 9.5, 16, 27, 45, 75 | **1, 1.4, 1.8, 2.3, 2.9, 3.6, 4.4, 5.3, 6.4** (tiers are bought every world now, so each step is smaller) |
| content.js `TOOLS.cost(t, w)` | `9 × 2.2^(t−1) × (1 + 0.02(w−1))` | **`(1 + 2t) × (1 + 0.01(w−1))`**, rounded |
| content.js `TOOLS.needShare` | – | **0.01** (item 1) |
| world.js `blockScale` | `worldGrowth^(w−1) × tierGrowth^family` | **`(1 + (w−1)/scaleC)^scaleQ × (refHp / meanBaseHp)^(1 − hardKeep)`**, with `scaleC = 3.5`, `scaleQ = 2.12`, `refHp = 11`, `hardKeep = 0.25`. meanBaseHp = mean `MATERIALS.hp` over the diggable cells of this generated planet (one pass in step 6 of `generateWorld`). Polynomial growth keeps late worlds possible; the hardness term keeps only a quarter of a family's extra hardness (Endlands still feel tougher, not 3×). `worldGrowth`/`tierGrowth` are removed. |
| test/balance.js bot | claims achievements at world end; dumps gems into companion unlocks at second 0 | claims every 5 s when present (every 10 min when away), as the toast tells a real player; keeps a gem reserve for the pick and shovel ladder before unlocking companions; buys the axe only after the pick is maxed; skips a tool whose group has < 1000 blocks. |

### Measured with these changes (my copy of the code, /tmp/product/bot3.mjs, params /tmp/product/S.params)
| Seed | Hours | Longest | Max crew per world | First world of Sculk / Bore / Void |
| --- | --- | --- | --- | --- |
| s1 | 98.7 | 3.38 h | 194 | 3 / 7 / 20 |
| s3 | 108.2 | 3.20 h | 195 | 3 / 7 / 20 |
| s2 (scaleQ 2.15) | 104.8 | 3.32 h | 194 | 2 / 7 / 21 |

Per world, s1: w1 35 min · w2 25 · w5 25 · w9 26 · w10 52 · w15 66 · w20 84 · w25 39 · w33 69 · w40 68 · w45 136 · w50 126 · w60 103 · w66 156. Pick at world end (of max): w1–9 max; w20 3/4; w33 4/8; w50 3/6; w66 4/5.
The engineer tunes only `scaleQ` in [2.10, 2.15] to center 5 seeds near 105 h.

### Must not change
- Saves: the world snapshot keeps its own `scale` (world.js snapshot), so a world in progress keeps its block strength; new worlds use the new curve. Crew prices apply at once (bought counts are kept). Owned tool tiers above the new max price are kept.
- The 90% gate, shard rule (1 per hit point × value), and gem sources stay.

### Acceptance
- balance.test.js: 5 seeds in band; longest ≤ 5 h; every crew type used (now all 8: change `CREW.types.length − 1` to `CREW.types.length`); add: max crew per world ≤ 220; no two neighbor worlds differ by more than 2.5× in time; mean pick tier at world end ≥ 50% of max.
- node: crew base prices strictly increase and hits-per-shard strictly decrease along the list.
- node: `TOOLS.cost(maxTier, 66) ≤ 30`.
- save test: an old save mid-world keeps its `scale` and totalHp.

### Player check
The player now buys tens of strong crew instead of hundreds of villagers, sees the next crew type arrive every few worlds, and can always afford the next pick tier within a world. Risk: Sculk and Bore arrive earlier than today, so the "wow" of a new type comes sooner; the Void Engine stays a mid-game goal (~world 20). Risk: lower tool multipliers feel weaker per tier; the Tools sheet shows "×2.3 → ×2.9" so each step is still visible.

---

## Item 11. Space background matches each planet

### Behavior (decided)
- Each biome gets its own sky, inferred from its own blocks (no hand-made table): the hue comes from the biome's top block color and its liquid color (data.js `MAT_COLORS`, `BIOMES[].top`, `FAMILIES[].liquid`).
  - Night: deep space tinted with that hue (lightness 6–12%), a soft nebula band in the liquid color (low alpha), stars tinted slightly toward it.
  - Day: the same hue, light (lightness 55–75%), like a hazy sky of that planet.
- Examples: Greenlands → deep teal-green night; Dezert → warm amber dusk; Frostlands → icy blue; Nethr → dark red; Endlands → pale violet-yellow; Void → near-black with a violet nebula.
- The UI stays readable: the existing day-contrast checks must pass for all 66 biomes.

### Code
- render.js `applySky()`: replace `SKIES[family]` with `skyFor(biome)` (new small function in art.js or render.js): HSL from the two colors, clamped lightness and saturation. Nebula: one more uniform in the existing sky shader (no new mesh). Stars: material color.
- data.js `SKIES` stays as a fallback only.

### Budget
0 new draw calls. Sky shader +1 uniform, +~6 ALU.

### Acceptance
- node: `skyFor` for all 66 biomes: night lightness in [0.05, 0.13], day in [0.55, 0.78]; two biomes of different families differ in hue by ≥ 20° on average.
- browser: day and night screenshots of 9 biomes (one per family) for review; dock % and counter contrast ratio ≥ 4.5 on all of them (existing contrast test, run per biome).

### Player check
Each new world now looks like a new place, which helps the "next world" moment the tester missed ("no banner naming the new biome"). Risk: a very bright day sky behind white text: the contrast test covers it.

---

## Item 12. Chests: tap the toast, see the chest

### Behavior (decided)
- "A chest! Tap to open it" is a **located sticky notice** (item 9). Tap → the zoom to the chest, the marker arrow on it.
- **New chest marker** (replaces the fire-like light column): above every found chest floats a **gold chest icon** in a white circle ("chest badge"), always facing the camera, sized to stay **≥ 28 px** on screen at any zoom, bobbing slowly. The chest lid sits slightly open with gold light spilling out, and a soft gold square ring pulses on the ground around it. Nothing else in the game uses this badge, so it means "chest".
- When a found chest is off screen, a small gold chest arrow sits at the screen edge pointing to it. Tap the arrow = tap the notice.

### Code
- life.js chest block (line ~287): remove `beacons` (and ambient.js beacon points); add the billboard badge (one ModelPool part with a camera-facing matrix) and the ground ring; lid pose open 0.25.
- ui.js: edge arrows: one DOM element per found chest (max 5), positioned from `renderer.project()` each frame, hidden when on screen.
- main.js `chestFound` → sticky notice with target.

### Budgets
Per chest: 2 parts (badge, ring). ≤ 5 DOM arrows. Remove the beacon points (frees up to `BEACON_PTS × BEACON_MAX` points).

### Acceptance
- browser: a found chest at default zoom: badge ≥ 28 px tall on screen; at max zoom-out still ≥ 28 px.
- browser: tap the chest notice → chest in the central 30% after 900 ms; tap the chest → reward card (existing).
- browser: rotate the chest off screen → 1 edge arrow; tap it → focus.

### Player check
The tester could not find a chest in 12 hours. With the badge and the arrow, a first-time player finds it without zooming. Risk: the badge hides small blocks behind it: it is semi-transparent below 40 px from the chest.

---

## Item 13. Hidden caves: one notice per real cave, and you can find it

### Behavior (decided)
- **What is a cave:** a connected group of closed cave air cells of **12 or more cells** (worm tunnels and caverns). Tiny pockets (1–11 cells, `pocketRate`) open silently. Today every pocket fires "A hidden cave opens", which is why many crew make the notice repeat.
- Each cave is announced **once**, when it first opens (by anyone). The notice says **"Hidden cave 2 of 6"** (opened caves of this planet / caves of this planet). Located sticky notice (item 9): tap → the cave mouth, marker "Explore here".
- **Each cave holds one chest** on its floor (found = visible when the cave opens). So a cave is worth exploring.
- At most one cave notice per 10 s; more go to the queue.
- Discovery stats: "Caves opened" counts real caves only.

### Code
- world.js `generateWorld`: after carving, label cave cells by flood fill into `w.caveId` (Int16Array, −1 = none) and `w.caves = [{id, size, floorCell}]` for size ≥ 12. Cave chests from a separate stream `makeRng(\`${seed}:caves:${world}\`)`, so existing chest placement and the rest of generation stay identical.
- world.js snapshot: `caveId` is derived from the pristine world (regenerated), not saved; cave chests are part of `w.chests` and saved like the others. New field `level.cavesOpened = {}` (id → true), default `{}`; for old saves, a cave whose cells are already reached counts as opened (no notice flood after load).
- sim.js `breakBlock`: from the `opened` cells, take the distinct `caveId`s with size ≥ 12 not yet opened → one `{kind:'cave', id, mouth: cell, n, of}` event each. Cave chests in that cave: `found = true`.
- main.js: notice text and target.

### Acceptance
- node: across 20 generated worlds, every world has 3–10 caves of size ≥ 12; each has exactly one chest; existing chest cells are unchanged vs the old generator.
- node: digging into a 3-cell pocket → no cave event; into a cave → one event; digging a second hole into the same cave → none.
- node: a full bot run on 1 seed: cave events per world ≤ number of caves.
- node: old save load → no cave events for caves already reached.
- browser: cave notice tap → mouth cell centered, marker shown.

### Player check
"2 of 6" tells the player there are more to find and that this one counts. Risk: crew open most caves while the player is away; the welcome-back summary should say "3 caves opened · 2 chests waiting" (add to `away` event; tiny change in the same release as K2).

---

## Item 14. Rare scenes stand out

### Behavior (decided)
- Every rare scene: a located sticky notice with a **"Watch"** button → camera to the scene; a 2 s gold vignette pulse at the screen edges; the music ducks and plays the rare sting; the scene lasts at least 45 s.
- Per event (visible on the planet):
  - **Lantern Night:** the sky warms (night sky + amber tint, 45 s). One lantern rises from each crew unit (max 30), drifting up to the cloud line, glowing. Tapping a lantern pops it into sparkles.
  - **Star Shower:** 12 shooting stars streak across the sky (existing shooting-star code, faster rate); one lands as a glowing star block on the surface; tapping it gives the event gems (the gems move from the event to the tap, so the player does something).
  - **Dragon Visit:** the dragon's shadow sweeps across the faces (a dark soft blob on the block shader, 1 uniform), the dragon circles closer and lower, roar sound.
  - **The Wanderer:** a campfire glow next to the wanderer (warm point light through the block shader uniform, not a real light), a flute motif.
  - **Kuchu Puchu:** hearts burst from the home, the home's windows glow pink for the scene.
- Discovery > Achievements already lists scenes; the scene card says what happened ("Lanterns rise · 30 lanterns").

### Code
- main.js `rare` case: sticky notice with target (scene location from life.js fx), vignette (CSS), audio duck.
- life.js `_drawFx`: lantern count from crew, tap targets (`pickables` kind `lantern`, `star`); star landing; dragon shadow uniform; window glow.
- render.js block shader: 2 uniforms (shadow blob center/radius, warm glow center/radius); sky tint uniform.
- sim.js: star gems paid on `S.claimStar(state)` (event stays deterministic: the gem amount is set at fire time and saved in `level.star = {cell, gems}`; default null). If the player never taps, the gems are paid at world end (never lost).

### Budgets
≤ 30 lanterns + 12 streaks = ≤ 42 parts/points; 0 new draw calls; effects last ≤ 60 s.

### Acceptance
- browser (dev fire): each of the 5 events shows its effect: lanterns ≥ 1 per crew up to 30; sky tint uniform > 0 during Lantern Night; star block appears and a tap pays the gems once; notice "Watch" centers the scene.
- node: `level.star` gems are paid exactly once (tap or world end); old save without `level.star` loads.

### Player check
"Secret Lantern did nothing visible" becomes a moment worth watching. Risk: a player in ambient mode misses it: the sticky notice waits for them (item 9).

---

## Item 18. Weather changes the planet

### Behavior (decided, per weather kind in data.js `WEATHER`)
| Weather (families) | What the blocks show | Rules |
| --- | --- | --- |
| rain (0, 1, 2, 4) | Top faces of exposed blocks darken and get a wet shine, building over 20 s; dries over 60 s after the rain. Small puddle shine on flat tops. | none |
| **rain storm**: rain on families 0, 1, 4 | as rain, plus lightning flashes | **Lightning** (below) |
| snow (3) | A white snow cap grows on top faces over 2 min (cover 0 → 1). Melts over 3 min when clear. | none |
| petals (0) | Pink speckles settle on grass and leaves tops. | none |
| fireflies (1) | Leaves and grass glow faintly at night where fireflies are. | none |
| dust (2) | Top faces get a sandy tint. | none |
| bubbles (4) | Liquid surfaces shimmer more. | none |
| embers (5, 6) | Lava and magma pulse brighter; black ember specks on tops. | none |
| ash (5, 6) | A grey ash dusting on top faces. | none |
| motes (7, 8), starfall (8) | Faint violet sparkle on end stone / void stone tops. | none |
| clear | covers fade out | none |

**Lightning (the only rule change).** During a rain storm on a face, each 5-minute weather period has a **25% chance of 1 strike**, at a time inside the period. The strike breaks one exposed surface block of that face (a cell in the frontier on that face). Shards go to the player like a crumble (source `'weather'`); it counts in "Dug" and in progress; it never counts as "found by the player" (no new block toast). A strike **never** hits a cell that holds or touches a crew unit, a companion, a chest, a door, or the pair's home; if the chosen cell is not allowed, it tries the next frontier cell on that face (max 20 tries), else no strike. So lightning never hurts crew. Expected: ~2 strikes per hour on a stormy family: rare and harmless to balance (< 0.1% of a world).

**Determinism.** Today the view picks weather with `Math.random()` (ambient.js line ~108). Weather moves into the sim: `weatherAt(state, face, time)` = a hash of (seed, world, face, period = floor(time / weatherSec)) through `WEATHER[family]` weights. No saved field. The view reads it. Strikes come from the same hash, so catch-up gives the same strike times; cells may differ in catch-up.

### Code
- sim.js: `weatherAt`, and in `step()` per whole second: if a strike time falls in this second → `strike(state, face)`, event `{kind:'lightning', cell}`. Catch-up coarse steps loop over the periods inside the step (bounded: ≤ 6 faces × periods).
- ambient.js: use `S.weatherAt` instead of its own roll (same look as today).
- render.js block material (`solidMat` patch at line ~183): uniform array `uCover[6]` (vec4 per face: snow, wet, tint amount, kind) eased in JS each frame toward the target. In the fragment shader: if the fragment normal points along the face's up (top face) and the block is exposed, mix toward snow white / darken + shine / tint. No new meshes, no textures.
- main.js: `lightning` → a white flash (CSS overlay 80 ms, skipped with reduce motion), a jagged bolt (one glow part, 0.2 s), thunder sound 0.5 s later, chips.

### Budgets
0 new draw calls; 1 uniform array (6 vec4); +~10 ALU in the block fragment shader; bolt = 1 part for 0.2 s.

### Acceptance
- node: `weatherAt` is the same for the same seed/world/face/time on two runs; weights follow `WEATHER` (10,000 samples within ±3%).
- node: over 10 simulated hours on a family-0 world: strikes ≤ 30 and ≥ 5; no strike ever on a cell touching a unit, companion, chest, door or the pair's home; strikes add shards and `matBlocks`, not `blocksFound`.
- node: catch-up of 2 h and 1 s steps give the same strike times and count; cells may differ in catch-up (coarse crew work is approximate by design).
- browser: dev weather "snow" on a face → after 120 s the cover uniform for that face ≥ 0.95; "clear" → it falls. Screenshot before/after for the release log.
- browser perf case: unchanged ±1 ms.

### Player check
Each planet now feels like a place with its own weather, and a storm is a small event to watch. Risk: a player sees lightning break "their" block and feels robbed: strikes never touch crew or treasure, and the shards go to the player (a tiny "+shards" chip on the strike).

---

## Release list (build order)

Each line is one release: one engineer, ≤ ~30 minutes. The TL;DR is the release log line.

| # | Release | Item | TL;DR |
| --- | --- | --- | --- |
| 1 | E1 bot realism | 10 | Balance bot claims achievements as it plays and saves gems for tools (test only, no game change). |
| 2 | K1 caves once | 13 | "A hidden cave opens" now shows once per real cave, never for tiny pockets. |
| 3 | N1 sticky located notices + focus + marker | 9 | Cave and chest notices stay until tapped; tapping turns the planet to the spot and marks it. |
| 4 | N2 focus tests | 9 | Zoom-to-target works from every face and zoom level (18 browser checks). |
| 5 | C1 chest notice → chest | 12 | Tapping "A chest!" now zooms to the chest. |
| 6 | C2 chest badge | 12 | Found chests show a gold chest badge you can see from far away (replaces the fire glow). |
| 7 | C3 chest edge arrow | 12 | An arrow at the screen edge points to a chest you can't see. |
| 8 | K2 cave chests + "2 of 6" | 13 | Every hidden cave holds a chest, and the notice says which cave of how many. |
| 9 | B0 block counts | 1 | Discovery > Blocks shows how many of each block you have dug. |
| 10 | E2 economy v2 + tool needs | 10, 1 | New prices across all 66 worlds: fewer, stronger crew; tools you can afford each world, unlocked by digging. |
| 11 | E3 tools sheet needs | 1 | The Tools sheet shows "Rock 212/300" and "Dig 88 more rock". |
| 12 | B1 buff radius (rules) | 6 | Companion buffs now reach crew within 6 blocks. |
| 13 | B2 buff ring | 6 | A colored ring shows how far each companion's buff reaches. |
| 14 | P1 landing ring | 5 | Each crew or companion you place drops in with a landing ring. |
| 15 | P2 placing zoom | 5 | The camera zooms to where you place crew, and back when you're done. |
| 16 | L1 liquids not dug | 4 | Water, lava and toxic splash instead of breaking; End of Time ignores them. |
| 17 | L2 liquids flow | 4 | Liquids pour into holes next to them; lava meeting water turns to obsidian. |
| 18 | L3 falling sand | 4 | Sand and gravel fall when you dig under them. |
| 19 | L4 soft-block effects | 4 | Leaves pop, glass shatters, snow puffs. |
| 20 | A1 golem fists, drill spin | 2 | Golems smash with their fists, Minecrate Drills spin their drill. |
| 21 | A2 TNT blasts | 2 | TNTeam blows blocks up in a plus shape; more TNTeam, faster blasts. |
| 22 | A3 Beeken beam, Sculk rings | 2 | Beeken fires a laser beam; Sculk Siphon drains blocks with sound rings. |
| 23 | A4 Bore lunge, Void swallow | 2 | Netheright Bore drills and lunges; Void Engine swallows blocks into a vortex. |
| 24 | X1 rare scene notice + Watch | 14 | Rare scenes stay on screen with a Watch button and a gold flash. |
| 25 | X2 lanterns + star shower | 14 | Lantern Night fills the sky with lanterns; a landed star gives gems on tap. |
| 26 | X3 dragon, wanderer, pair | 14 | The dragon's shadow sweeps the planet; the Wanderer lights a campfire; the couple's windows glow. |
| 27 | S1 planet skies | 11 | Every planet gets a space sky that matches its colors. |
| 28 | W1 weather in the sim | 18 | Weather is now part of the game rules (same look; groundwork). |
| 29 | W2 weather on blocks | 18 | Snow piles up, rain makes blocks wet, ash and dust settle on the planet. |
| 30 | W3 lightning | 18 | Storms bring rare lightning that breaks a block (never your crew or chests). |

Order reason: the play-tester's blockers first (caves, notices, chests), then the economy before the features that touch balance (buff radius), then the look-and-feel items.

## Open question for the owner
Item 1: block counts are a **need** ("Rock 212/300"), not a price that is spent. Spending would empty the Discovery counts and confuse players. Confirm this matches the intent.
