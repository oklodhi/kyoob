# Kyoob round 8: design (Product)

Owner decisions (round 8): (1) placing a companion costs gems again (spec-v1 M7: "deployed once on the world … only for a fee of some gems", one of each type active per planet); rebalance so companions stay worth having. (2) Approved: A++ text for all text, Place ×5/×10 at the same per-unit prices, E2.3.
Rules of design-r7 §0 hold: one release = one change, `npm test` + browser run, balance band 95–115 h, longest world ≤ 5 h, all balance guards (companion ratio ≥ 1.06×, neighbor rule, waits).

## Order

| # | Release | Acceptance (one line) |
| --- | --- | --- |
| R1 | Deploy fee returns + companion rebalance | balance: 5 seeds 95–115 h; s1 no-companions ≥ 1.06× normal; random spots ≤ 125 h; all other guards pass; node: deploy with gems < fee → `{ok:false, reason:'gems'}`, gems unchanged. |
| E2.3 | Tool gem price by the tool's share of the planet | balance: neighbor worlds ≤ 2.5× on all 5 seeds (fallback: ≥ 4 seeds ≤ 2.5× and worst < 3.25×, today's value); band and guards pass. |
| R2 | A++ scales all text | browser phone: at A++ every visible text node's computed font-size ≥ 1.25× its size at A, and no element overflows 402 px. |
| R3 | Place ×1/×5/×10 with price shown | node: placing ×5 costs exactly the sum of the next 5 single prices and gives the same state as 5 single places; browser: bar shows "×5 · 🔷N" and disables when shards < N. |

R1 goes first (owner's main ask). E2.3 follows R1 because decisions.md deferred it pending "a decision on companion unlock prices", which R1 makes. R2 and R3 change no numbers.

---

## R1. Deploy fee returns, companions stay worth it

### Behavior
- Placing an owned companion on a planet costs gems: **fee(r, w) = max(1, round(base[r] × (1 + 0.01 (w − 1))))**, `base = [1, 2, 3, 5, 8]` by rarity (common → legendary). The world growth matches the tool price growth (1%/world), so the fee never outruns gem income (`4 + 1.5w` per clear).
- One of each species active per planet (M7). Moving a placed companion is free; the fee is paid once per species per planet. Tools reset each world, and so do placed companions.
- **The Kuchu Puchu pair has no fee.** It arrives by its rare event; it is not placed.
- The companion card shows "Place 💎N"; the button is disabled with "Need N more gems" when short.

### Rebalance (lever)
History says what drags companions: B1 measured that **redeploy fees and unlock prices** cost about 20 h each; buff size and walk aura did not move the ratio (B1.1). So the lever is on the price side, and the fee comes back smaller than before (old `[2,4,8,16,32]`):
1. **Unlock prices halved again:** `[3,8,18,40,100]` → **`[2,4,9,20,50]`**. Companions are still bought with gems; the one-time price falls as the per-planet fee returns.
2. **Bot policy (models a real player, no rule change):** the bot places a companion only where ≥ 3 crew units stand inside its radius, and places at most `min(owned, 1 + floor(crew/25))` companions per planet, best buff first. A player does not pay to place a companion with nobody near it.
3. **scaleQ:** retune in **[1.95, 2.10]** to center 5 seeds near 105 h.
4. **Only if s1 is still < 1.06×:** hitPower bands ×1.5 (the buff that pays on hard blocks, where walking does not pace output). No other buff, radius or aura change.

### Code
- content.js `ECONOMY.companionDeploy = [1,2,3,5,8]`, `ECONOMY.deployGrowth = 0.01`; `ECONOMY.companionUnlock = [2,4,9,20,50]`.
- sim.js `companionDeployCost(species, world)`; `deployCompanion` takes the fee (reason `'gems'`); a move of an already placed companion is free.
- ui.js card and toast text ("Place 💎N").
- test/balance.js: the policy above; test/economy.test.js: fee formula, pair free, move free.

### Saves
No new field. An old save with a placed companion keeps it (already paid).

### Player check
"Place 💎2" next to a unlocked companion reads as a small, per-planet price. Risk: a player places a companion far from the crew and sees little gain; the ring and the "Crew near it walk ×2" line already explain the radius.

---

## E2.3. Tool gem price by the tool's share of the planet

From decisions.md: deferred because "the remaining spike is a companion unlock just before a tough two-tool world". R1 lowers unlock prices, so the spike should shrink; E2.3 then removes the rest.

- **`TOOLS.cost(t, w, share) = round((1 + 2t) × (1 + 0.01 (w − 1)) × clamp(share / 0.7, 0.25, 1))`**, where `share` = the tool group's non-liquid blocks / all non-liquid blocks of this pristine planet (`w.groupCount`). Pick (usually ≥ 0.7) keeps its price; a shovel on a rock-heavy planet costs as little as a quarter. Minimum price 1 gem.
- toolCost passes the share; the Tools sheet shows the price as today.
- Balance: band, waits and the companion ratio still pass; retune scaleQ only if out of band.
- Acceptance: see the table. If all 5 seeds still are not ≤ 2.5×, ship with the fallback check and record the worst seed and world in decisions.md.

---

## R2. A++ scales all text

- Every font-size in the CSS uses `calc(<base> * var(--fs))`; no fixed px for text (subtitles, tab labels, dock labels, toast sub-lines, "Next:" lines, chips, badges). `--fs`: A 1.0, A+ 1.15, A++ 1.3.
- Rows grow in height instead of clipping; tab labels may wrap to 2 lines; the dock keeps its height and shortens labels at A++ if needed.
- Acceptance: see the table, plus screenshot pair (A and A++) of Tools, Crew, Discovery and the world-end modal on the phone.

---

## R3. Place ×1/×5/×10 on the place bar

- The place bar gets a 3-way toggle **×1 · ×5 · ×10** and shows the price of the next batch: **sum of the next N single prices** (`cost × 1.40^k` ladder, no discount), e.g. "×5 · 🔷48K".
- One tap on the planet places N units on the N nearest free stands to the tap (sorted by distance, ties by cell index; deterministic). If fewer free stands exist, it places what fits and charges only for those.
- The toggle is disabled for a size the shards cannot pay; the bar text updates after every placement ("TNTeam ×5 · 🔷48K · 12 placed").
- No price change, no new unit cap (the ≤ 220 crew guard stays).
- Acceptance: see the table.
