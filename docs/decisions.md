# Kyoob v1: Lead decisions (round 6)

These decisions settle points that the Product review raised. A newer owner request overrides them.

## Spec rows dropped or deferred

The owner's changes (spec M7 and later rounds) moved the game to an idle, collection-first design. The rows below are not part of v1.

| Spec item | Decision | Reason |
| --- | --- | --- |
| Daily streak, daily quests | Dropped | The owner wants a calm idle game with no daily pressure (M7). |
| Stars at 95% and 100% | Dropped | Replaced by the 90% "End of Time" gate and world-end rewards (M7, round 1). |
| Crew milestones, pep talk | Dropped | Replaced by crew habits from world-end rewards (M7). |
| Pickups, lucky blocks | Dropped | Replaced by chests (potion, collectible, guarded) (round 1). |
| Snapshot (photo) feature | Deferred | It is not in any owner request. Candidate for v1.1. |
| Hostile mobs | Dropped | The owner removed combat. Guards from chests are the only threat (M7, round 1). |
| Sea and gas worlds | Deferred | The 9 families cover the 66-world loop. Candidate for v1.1. |
| Boss fights, skill tree, forge, armory | Dropped | The owner removed them (M7). |
| Electron desktop app, Capacitor store builds | Dropped | Web app only (round 1). |

## Scope that Product flagged

- Door knocks give 1 to 3 gems once per structure per world. Kept: the owner asked for knock reactions and rewards (round 4). The amount is small.
- Default graphics run at up to 3x pixel density on phones. Kept: the owner asked to use the full iPhone 18 Pro resolution (round 4). The "Graphics" setting lowers it to save battery.

## Round 6 decisions

- Tools: a 4th dock button, "Tools", shows a dot when an upgrade is affordable (Product, option A).
- Companion buffs: three types: hit speed, hit power and shard gain (crew shards only). Move speed is dropped. Each type has a cap of +50%, and the amounts are unique per type. The table is in data.js.
- One progress number everywhere: the real world progress, with the gate at 90%.
- Face vibe follows intact blocks in strict proportion, with no floor.
- Smoke stops on the first broken block of its structure.
- Decisions that cannot be undone (for example, publishing to a new place) still go to the owner.

## Round 7 economy decisions

- E2.2: the tool ladder is ramp × (B0 + 0.003·G), where B0 is the block wallet at world start. Product's first formula, ramp × (0.9·B0 + 0.01·G), removed all waits and pushed hours out of band. Product approved the change.
- E2.3 (shipped after R1): TOOLS.cost(t, w, share) = round((1 + 2t)(1 + 0.01(w − 1)) × clamp(share / 0.7, 0.25, 1)), min 1 gem; share = the tool group's non-liquid blocks / all non-liquid blocks of the pristine planet. Design constants kept. After R1 the neighbor rule already held on all 5 seeds (worst 2.01×, s5 w45→w46); with E2.3 it still does, so the balance test is strict: all 5 seeds ≤ 2.5×. Hours 101.7–103.9; s1 companion ratio 1.08×; mean waits ≤ 1.75%.
- E2.3 history: it was first deferred. No variant brought all 5 seeds within 2.5× for neighbor worlds: the remaining spike is a companion unlock just before a tough two-tool world. Worst case today: 3.25× on one seed, inside the 3.7× cap and better than the 3.6× before economy v2. Revisit with a decision on companion unlock prices.
- B1 (v0.6.18): buffs within 8 blocks (pair 10); crew gather around companions and walk ×1.5 inside the radius; buff bands ×2, cap +100% per type; deploying an owned companion is free; unlock prices ÷4. Seed s1: 104.7 h with companions, 113.3 h without (1.08×). The test guards at least 1.04×.
- B1.1 (walk aura ×2, to reach 1.15×) was tried and not shipped: s1 gave 1.065×, no better than ×1.5. With gathering, walks are already short. Measurement showed that redeploy prices and unlock prices were the real drags. Any further companion value needs a new lever, for example stronger buffs on hard blocks. Product decides.
