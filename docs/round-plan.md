# Kyoob round plan (for team review)

Game: Kyoob, a voxel cube-planet idle game (web app, iPhone home screen app, desktop browser).
Source: /home/claude/kyoob (src/*.js). Build: `node build.js` → dist/index.html. Tests: `npm test`, `node test/browser/run.js`.

## Requests from the owner, and the proposed design

1. **Edge alignment.** In game and in ambient mode, the top UI hugs the top edge and the bottom UI (dock with progress header) hugs the bottom edge, on every device.
   - Proposal: ambient clock and date pinned near the top safe area (not placed relative to the planet). Ambient bar and world line pinned near the bottom edge. Tighter edge gaps: home screen app dock = max(6px, inset − 16px); phone browser = inset + 6px; desktop = 12px.

2. **Install prompt on iPhone Safari.** On every visit in iPhone Safari (not the home screen app), show a modal: tap Share, then "Add to Home Screen", to open Kyoob like an app. Close button. Not shown in the home screen app or on desktop.

3. **"New" markers.** New companions and new blocks get a red badge on the Discovery tabs (exists for counts). In addition, each new companion card and each new block card shows a red dot the first time the player opens that list. After that view, the dots clear.

4. **Smoke.** Chimney smoke of a structure stops when the structure is destroyed (top block broken or all blocks gone).

5. **Tools are hard to find** (now at the bottom of the Crew sheet).
   - Proposal A: a 4th dock button "Tools" (Crew | Tools | Next world | Discovery) with a dot when an upgrade is affordable.
   - Proposal B: Crew sheet gets two tabs at the top: Crew | Tools, plus the dot on the dock Crew button.
   - Proposal C: a tool chip in the top bar next to the counters.
   - Lean: A.

6. **Chests and potions feedback.** Today a chest opens silently when its block breaks (by anyone), and a potion pill shows only the name and the timer.
   - Proposal: a chest inside a block becomes visible when its block breaks (a small chest model in that cell with a soft glint and a bob). Toast: "A chest! Tap it to open." Only the player's tap opens it. Crew ignore it. Opening shows a reward card: potion name + what it does + duration, or the companion found, or the guard warning.
   - Potion pills show an icon, the effect and the time: "Haste · crew hit 50% faster · 28s".

7. **Model QA.** All 42 companions share 8 body shapes (every four-legged animal is the same box with other colors). Crew models are also off.
   - Proposal: one model per species (proportions + signature parts: horns, long necks, humps, shells, manes, wool, beaks, combs, long ears, trunks, fins, tentacles). Crew models redone to match their names (Villager, Goalem = iron-golem-like, Cart = mine cart with drill, TNT walker, Beeken = beacon, Sculk, Bore = tunnel borer, Void engine). A chest model added. An art agent does this with a contact sheet for QA.

8. **Companion buffs.** Each companion gives one buff to all crew while deployed on the planet. Buff types can repeat; amounts must differ.
   - Types: Hit speed (crew hits per second), Hit power (damage per hit), Shard gain, Move speed.
   - Amount grows with rarity: common 4–7%, uncommon 8–12%, rare 13–18%, epic 19–26%, legendary 30–40%. No two companions with the same type share an amount.
   - Theme: strong animals → Hit power; small, quick ones → Hit speed; swimmers and shiny ones → Shard gain; fliers and floaters → Move speed.
   - Several deployed companions add up per type. Shown on the companion card and on the deploy button.

9. **Face vibe decays with damage.** As the top 3 ground layers and the structure blocks of a face are destroyed, that face's weather, small life (birds, butterflies, fish, smoke, fireflies) and clouds decrease in proportion. Formula: vibe = intact cells / original cells (top 3 layers + structures), floor 0.1. Clouds per face, particle rates and life counts scale with vibe.

10. **Icon QA, then freeze.** QA every icon (UI badges, crew/companion model icons, app icon). When the team is satisfied, bake them into committed image files so they are not generated again. Random parts of the game (worlds, terrain, events) stay generated.

11. **Team review.** From now on, every change goes to the review team. The team approves before a push.

## Constraints

- Phone (iPhone 18 Pro, 402×874 pt at DPR 3) and 4K desktop.
- Saves must not break: new fields need defaults; old saves load.
- Balance bot: about 100–110 h total, longest world ≤ 5 h. Buffs must keep it in band.
- No external network requests (CSP connect-src 'self').
