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
