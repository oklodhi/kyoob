# Kyoob

Kyoob is a calm idle game on a voxel cube planet. You dig the planet block by block, place a crew that digs for you, and collect companions, rare scenes and achievements. The game works offline, has no tracking and no ads, and runs as a web app on a computer, an iPhone or an Android phone.

## Play

- Tap a block to hit it. Hold to hit 1 time each second.
- Drag with 1 finger to turn the planet. Pinch to zoom. Move 2 fingers to pan. Twist 2 fingers to roll.
- Tap a cloud two times to make it poof.
- Open **Crew**, select a crew type, then tap the planet to place it. There is no limit; each unit costs more. Each Villager is a random male or female.
- One tool set (shovel, pick, axe) serves you and the whole crew. Tools reset at each new world.
- Damage heals: a block that the crew stops hitting heals after 5 seconds. Tap damage heals after 30 seconds.
- Break a block with your own tap to add its kind to your block collection (Discovery > Blocks).
- In a rain storm, lightning now and then breaks a surface block. It never hits crew, companions, chests, doors or the couple's home. Its shards go to you.
- Earned achievements wait in Discovery. Tap **Claim** to take their gems.
- At 90% of End of Time, the **Next world** button opens. Pick a reward, then go to the next world.
- After 2 minutes without input, the game goes into ambient mode: a clock above the planet and a progress bar below it. The first touch wakes the game and does not dig. Settings > Ambient mode sets the delay or turns it off.

## Install on an iPhone

1. Open the game URL in Safari.
2. Tap Share, then **Add to Home Screen**.
3. Open Kyoob from the Home Screen. It runs full screen and works offline.

## Publish on GitHub Pages

The workflow in `.github/workflows/pages.yml` tests and builds the game on each push to `main`. Then it publishes the `dist/` folder.

1. Push this folder to `github.com/oklodhi/kyoob`.
2. In the repository, open **Settings > Pages**. Set **Source** to **GitHub Actions**.
3. Push to `main`. The site opens at `https://oklodhi.github.io/kyoob/`.

Do not publish `dev-build/`. It holds the developer build. The build script writes it outside `dist/` for this reason.

## Build and test

You need Node.js 22 and Google Chrome (the browser tests drive it with a software renderer).

```
npm install
npm run build            # dist/ (player build) and dev-build/ (developer build)
npm run gate             # the release gate (below)
npm run balance          # the balance suite: the 66-world bot on 5 seeds (slow; not in the gate)
npm run balance:report s1,s2   # a balance report per world for the given seeds
```

### The release gate

`npm run gate` runs every suite in this order and stops at the first failure:

1. `node build.js`
2. the node tests: every `test/*.test.js` except the balance suite
3. `test/browser/run.js` (the main browser tests)
4. `test/browser/ui6.test.mjs` (UI layout and wording)
5. every `test/browser/b7-*.js` (one script per feature or QoL release)

It prints one line per suite: ok or FAIL, the time, and the suite's own summary. The full output of each suite is in `/tmp/kyoob-gate/`. On a failure it prints the last lines of that suite. `npm run gate -- b7-q1` builds and then runs only the suites whose name contains `b7-q1`. A full run takes more than an hour on a machine without a GPU.

Run `npm run balance` as well when a change touches block strength, crew rates, prices, rewards or terrain.

### Version and release log

`package.json` holds the version. The build puts it in the Settings label, and `test/version.test.js` checks it. The release log is `CHANGELOG.md` (one row per release) plus the notes in `docs/releases/`. The ship script writes both in the release repository; a work folder without them skips the CHANGELOG check.

## Change the game

All tunable numbers are in `src/content.js`. All named lists (blocks, biomes, companions, colors, weather) are in `src/data.js`. If you change block strength, crew rates, prices or terrain, run `npm run balance`. The full run must stay between 50 and 200 hours with zero soft locks.

The developer build (`dev-build/index.html`) has a **DEV** panel: dig to 90%, give shards and gems, jump worlds, start each rare event, open guarded chests, switch day and night, change the weather, start a lightning strike and show an FPS counter. It uses its own save keys (`kyoob.dev.*`), so the player save stays safe.

## Files

| File | Job |
| --- | --- |
| `src/content.js` | Tunable numbers: world size, hits, crew, tools, chests, potions, rare events, terrain |
| `src/data.js` | Lists: 42 block materials, 66 biomes in 9 families, 42 companions, colors, weather |
| `src/world.js` | World generation: core, terrain height maps, ponds, beaches, caves, features, structures, chests |
| `src/sim.js` | All rules. Pure and deterministic. Saves, offline progress and 352 achievements |
| `src/render.js` | three.js renderer: chunked voxel meshes, soft edges, light, sky, sun and moon, halo, camera, post effects, picking |
| `src/ambient.js` | Per-face weather, boxy clouds, small life (smoke, fish, leaves, butterflies, fireflies), action particles |
| `src/models.js` | Rounded voxel models, drawn with instancing |
| `src/life.js` | Crew figures, companions, guards, birds, the Kuchu Puchu pair, rare event scenes |
| `src/ui.js`, `src/style.css` | Interface |
| `src/input.js` | Touch, mouse and keyboard gestures |
| `src/audio.js` | Synthesized block sounds and lofi music |
| `src/main.js` | Boot, frame loop, saves, offline catch-up |
| `src/dev.js` | Developer panel (developer build only) |
| `build.js` | Bundles one self-contained HTML file, the web app kit and the icons |
| `tools/make-icon.mjs`, `assets/icon-art.png` | Renders the app icon from a real planet and adds the title (needs Chrome) |

## Known limits

- This build was tested in Chrome with a software renderer, because the build machine has no GPU. Test the frame rate and battery use on your own devices.
- An iPhone home screen web app can run at 60 fps or 120 fps. Reports do not agree on which one iOS gives. The game uses the rate that the screen reports.
- After world 66, the biome order repeats and blocks keep getting stronger. A real endgame is still an open decision.
- The 25 rare scenes play as short scenes with the models in the game. They are not hand-animated.

## Screen layout per device

- Home screen app (iPhone): the canvas fills the full screen. The dock sits just above the home indicator.
- Phone browser tab: the browser bars hold the edges. The dock keeps the safe-area inset plus 10 px.
- Desktop browser: the canvas fills the window at full pixel density. The dock keeps an 18 px margin.
- The renderer reads its size from the canvas box. A resize observer updates it when the screen or orientation changes.
