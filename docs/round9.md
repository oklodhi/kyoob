# Kyoob round 9: design (Product)

Owner request (required): "hitting water does not do anything. it doesnt break the water blocks. so with a world fully destroyed, water or any other liquid stays."
This replaces design-r7 item 4's "Water, lava and toxic are not dug" (L1, v0.6.22). L2 flow stays.
The rules of design-r7 §0 hold: one release = one change, `npm test` + browser run, balance band 95–115 h, longest world ≤ 5 h, and every current balance guard.

QoL: ranked from /tmp/qol9/findings.md (20 findings, user tester, v0.6.71/72). ⚠ = touches economy or balance: such a release keeps every balance guard and gives no discount.

## Order

| # | Release | Acceptance (one line) |
| --- | --- | --- |
| R9-L | Liquids can be broken | node: a sealed 3×3×2 pond is emptied by breaking 18 liquid cells, liquid volume never rises, and a fresh world dug to 100% has 0 liquid cells; balance: 5 seeds in band and all guards pass. |
| Q1 | World end: "N chests still waiting · Open them first" line with a link to the first chest (finding 3). Text only, no auto-open | browser: end a world with 6 chests waiting → the modal shows the line; tap → camera goes to chest 1; shards unchanged until opened. |
| Q2 | Welcome back after the gate: "3 h away · planet dug after 26 min · crew waited 2 h 34 min" (2). Text only | node: catchUp(10800) that hits the gate at 1569 s → summary has dugAfter 1569, waited 9231; browser: the summary shows before the world-end modal. |
| Q3 | View resets on a new world and after Watch; "⤢" recenter button when zoomed past default (1, 9 camera part) | browser phone: zoom to a chest, Take and go → camera distance = default; zoom in → ⤢ visible, tap → default. |
| Q4 | Discovery opens on Awards when it has unclaimed items, else the last tab (5) | browser: close on Blocks, earn an achievement, open Discovery → Awards tab active. |
| Q5 | Notices: at most 2 cards, achievement toasts grouped ("2 achievements · 💎4"), no "Claim…" line while Discovery is open (6) | browser phone: 4 notices + 2 achievements → ≤ 2 notice cards and 1 achievement toast; with Discovery open no "Claim" text in toasts. |
| Q6 | Upgrade max shows the total: "6 tiers · 💎34 → ×4.4", toast with the total spent (7) | browser: tap Upgrade max → toast gems = gems before − gems after, row label had the same number. |
| Q7 | ⚠ "Rebuild last setup" on arrival: same crew counts and friends near the same spots, price = sum of single prices, fees included, shown before the tap; places what is affordable in list order (4) | node: rebuild cost === sum of the single buys and the same state as doing them one by one; balance: all guards pass (the bot already rebuilds by hand). |
| Q8 | "Upgrade all · 💎N" at the top of Tools (4, tools part) | node: equals Upgrade max per tool in pick, shovel, axe order; browser: one tap → all tools at highest affordable tier. |
| Q9 | Friends in Crew: a Friends section sorted by buff, "placed" mark, place bar stays open, toast "Axolotel placed · +46% shards for 4 crew" (8) | browser: Crew → Friends → place 2 friends without reopening the sheet; toast names the buff and crew count. |
| Q10 | Dock header "W31 · Nethr" (10) | browser: dock text matches /W\d+ · \w+/ on every world. |
| Q11 | One wording "Need N more" everywhere (14), short numbers on the convert card (16) | browser: no visible "need \d" lowercase; convert card uses K/M/B. |
| Q12 | Blocks tab: "4.55K in wallet · 4.56K dug ever"; liquids tile group; section total matches the chip (15) | browser: every tile has both labels; section total === HUD chip number. |
| Q13 | Crew sheet: best hits per shard first; types ≥ 1000× weaker folded under "Older crew" (12) | browser: world 31 Crew → first row is the newest owned-or-affordable type. |
| Q14 | Kuchu/Puchu achievements explained ("a villager in a blue shirt"); gender shown on the Villager row (20) | browser: the achievement text names the look; the Villager row shows ♂/♀ counts. |
| Q15 | Settings: Auto ambient Off/1/2/5 min, Achievement pop-ups On/Off, volume sliders (17). New persist fields with defaults | save: old save loads with ambient 2 min, pop-ups on, volume 1. |
| Q16 | Desktop default text scale A+ above 1000 px width (18) | browser desktop 1280: dock label ≥ 13 px computed. |
| Q17 | Clouds nearer than the planet surface fade out (19) | browser: zoom to a chest → no cloud mesh between camera and target (opacity 0). |
| Q18 | Watch payoff: end beat "new scene added" in Discovery, camera returns (9). Cosmetic, no gems | browser: Watch → at the end a toast names the scene; gems unchanged. |
| Q19 | Weather chip "🌧 Rain · lightning" and stronger particles at default zoom within the 300-point budget (11) | browser phone: chip names the weather; points ≤ budget in the perf case. |
| Q20 | Crew and friends readable at far zoom (size ×1.3 beyond default distance, or a soft outline) within the phone budget (13) | browser perf: +0 draw calls, frame time within +1 ms; screenshot pair at default zoom. |

### Deferred / rejected (round 9 QoL)
- ⚠ **Pay for time away after the gate** ("rest bonus", finding 2): rejected for now. The band assumes the planet ends at the gate; paying idle time past it changes hours and the gem curve. Q2 makes it visible. Revisit only as its own balance release with all guards.
- ⚠ **Auto-open chests on Take and go** (3): rejected. Chest rewards are tuned for a present player (the bot opens them only when present); Q1 warns instead.
- ⚠ **Early rare events / Discovery 9+ in the first minute** (6, note): rare rates and early achievement density are balance numbers; watch in round 10 data, no change now.
- ⚠ **Rebuild with a bulk discount**: never; Q7 charges the sum of single prices.

---

## R9-L. Liquids can be broken

### Tap
- A liquid cell is dug like any block. The player "scoops" it, and the crew digs it too. It uses the hp already in data.js: **water 2, toxic 3, lava 6**. These are crew hits in world 1, scaled by `blockScale` like every block. The player's tap strength is 5× a crew hit, as with every block: one tap scoops water in world 1.
- Each hit splashes, using the L1 ring. The last hit gives a bigger splash and a "slosh" sound, and the cell becomes air.
- Tool: the **shovel** (data.js already says so), so the shovel multiplier applies.
- Liquids stay **outside the E2 block wallet and tool groups** (`!m.liquid` in groupCounts, the wallet and the E2.3 share). Tool prices and block prices do not move.

### Crew
- **All crew types** dig liquids. `isDiggable` is true for liquids.
- Crew target liquid cells like any block, **flowing or not** (no `w.flowQ` rule). Reason: catch-up runs flow ticks at the end of a coarse step, so a "skip queued liquid" rule made offline crews dig about 30% fewer liquid cells than online play.
- **Damage moves with the liquid.** When a damaged liquid cell flows (or swaps with a falling block), its hit points, heal record and saved blast damage move with it, as with falling sand (L3). A hit can never make or lose volume. A unit whose target flowed away sees air and picks again.
- The player's tap also hits a flowing cell (Lead change: a tap on any liquid must do something).

### Shards and drops
- Shards follow the normal rule: 1 per hit point × value. Value stays 1 for all three liquids.
- No chests and no drops. Each liquid counts in `stats.matBlocks` like any block, which drives Discovery and the achievements.

### Flow (L2)
- **Breaking a liquid cell removes 1 unit of volume.** The cell becomes air, and that volume is gone.
- Flow only moves volume and never creates it. There are no source blocks.
- Total liquid volume therefore **strictly drops by 1 per break and never rises**. Any body of liquid empties after exactly as many breaks as it has cells, wherever the neighbors flow.
- The cells next to a broken cell are queued in `w.flowQ` as today, still at ≤ 64 moves per second.
- **A scoop leaves a dent.** A cell that a liquid was dug out of takes no sideways flow (`level.scooped`, saved). Liquid can still fall into it from above. Without this, a 1-deep pond slid sideways into each scooped cell within a second and the hole showed up at the pond's far edge, so taps looked like they did nothing (User tester, v0.6.72 WIP).
- A liquid in a loose piece that breaks off crumbles with it, like any block (shards, Dug). It no longer "spills" away for nothing.
- Lava that turns into obsidian leaves the totals with its undug hit points, and the obsidian joins them. 100% stays reachable.

### Lava and hazards
- No damage to the crew or the player; Kyoob has no hurt mechanic.
- **The obsidian rule is unchanged:** lava that touches water by flow becomes obsidian, a pick block with hp 60.
- Breaking a water cell next to lava makes no obsidian. Only a move makes it.
- Toxic: the same rules as water. It never makes obsidian.

### Progress and the 90% gate
- **New worlds:** liquids join `totalHp` and `blockCount` with their scaled hp. The 90% gate is unchanged, and **100% means no liquid cell is left**.
- Liquids are 4% or less of a planet's cells at low hp, so they add about 1% or less to `totalHp`.
- **A world in progress from an old save** keeps its saved totals, so its progress never jumps back. Its liquids can be broken, but they don't count toward that world's progress.
  - New snapshot field `liquidsCount` (default `false` for old saves; `true` for new worlds).
  - One save case: an old save without the field loads, its progress is unchanged, and a tap on water breaks it.

### Achievements
- Turn on the per-material achievements that L1 skipped: **Water, Lava and Toxic Fan/Expert**. They use the same thresholds and gem rewards as other materials.
- **Completionist** (every material broken at least once) now includes the three liquids.
- An old save whose Completionist is already claimed keeps it. It is not taken back.
- The new achievements are claimable at once if the lifetime counts already qualify. Old saves have 0 liquid counts, so in practice they are not.

### Balance impact
- About +1% `totalHp` per world, plus more shards from liquids, so the hours move by about ±1%. Tool and block prices don't change, because liquids are outside the groups.
- The new achievements add about 6 × the per-material gem reward over a run.
- **Guards, all unchanged and all must pass:** 5 seeds in 95–115 h, longest world ≤ 5 h, 0 soft locks, neighbor worlds ≤ 2.5×, companion ratio ≥ 1.06×, waits ≤ 10% per world (one world per seed ≤ 12%) and mean ≤ 2%, crew ≤ 220 per planet.
- If the hours leave the band, retune only scaleQ.

### Code
- world.js:
  - `isDiggable` is true for liquids.
  - `totalHp` and `blockCount` include liquids when `w.liquidsCount`.
  - Snapshot: `liquidsCount`.
- sim.js:
  - `tap` and `breakBlock`: liquids take damage and break, with a `splash` event per hit and `slosh` on the break.
  - `chooseTarget` treats liquids like any block (no `w.flowQ` rule).
  - `flowCell` and `fallCell` move a liquid's hit points and damage with it; `flowCell` never moves sideways into a scooped cell.
  - `groupCounts`, the wallet and the E2.3 share still skip liquids.
- content.js and achievements: liquid materials get Fan/Expert. Completionist covers every diggable material.
- ui.js: the Blocks tab shows the liquid tiles with "Dug N" in a 4th group, "Liquid", with no tool line.

### Acceptance
- node: in a sealed pond of 18 cells, break the cells in any order. After 18 breaks there is 0 liquid, and volume never rose between steps.
- node: `devDigTo(1.0)` on 3 seeds, including a lava family, leaves 0 liquid cells, and progress is 100%.
- node: water flowing onto lava gives obsidian. Breaking water next to lava gives no obsidian.
- node: `groupCounts` and the tool and block prices are the same before and after R9-L for 5 seeds.
- node: a tap on a flowing cell hits it, and its damage moves with it. A tap on a 1-deep pond leaves a dent that stays.
- node: determinism. The same seed and actions give an identical `w.type`.
- save: an old save without `liquidsCount` loads with progress unchanged, and a tap on water breaks it.
- browser: a tap on water in world 1 breaks it in 1 tap, and the shards rise by 2 × scale.
- balance: all guards above pass.

### Player check
Water now acts like Minecraft's bucket: it can be cleared, so a fully dug planet ends empty. A tester saw that hits on water "do nothing" today, and they'll now see the water drop and drain. Risk: a player scoops a pond edge and the water flows into the hole. That is expected, and each scoop still removes water.
