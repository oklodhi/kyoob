// Kyoob: boot, frame loop, saves and the glue between the modules.
import * as S from './sim.js';
import * as THREE from 'three';
import { Renderer } from './render.js';
import { Life } from './life.js';
import { Ambient, FRAMES, softFxOf } from './ambient.js';
import { IconStudio } from './icons3d.js';
import { Audio } from './audio.js';
import { UI, fmt, tapWord, say } from './ui.js';
import { FlyLayer } from './fly.js';
import { Input } from './input.js';
import { createSaves, createTabLock } from './saves.js';
import { GAME, CREW, VARIANTS } from './content.js';
import { COMPANIONS, WEATHER, MATERIALS, MAT, FAMILIES, MAT_COLORS } from './data.js';
import { RARE_EVENTS, POTIONS } from './content.js';
import { achievementIcon, crewIcon, companionIcon, badge } from './art.js';

const DEV = __DEV__; // set by the build
const KEY = __DEV__ ? 'kyoob.dev.' : 'kyoob.';

// ---------- Saves: two rotating slots with a hash (src/saves.js) ----------
// Never write over a newer app's save; at most 2 backups; storage full is reported once.
let lsRef = null;
try { lsRef = window.localStorage; } catch { /* storage off */ }
const saves = createSaves({
  ls: lsRef, prefix: KEY, serialize: S.serialize, deserialize: S.deserialize, version: S.SAVE_VERSION,
  onEvent(ev) { if (state) { state.events.push(ev); if (booted) drain(); } },
});
let loadNote = null, booted = false, catching = null;
function loadState() { const st = saves.load(); loadNote = saves.note; return st; }
function saveState(st) {
  if (saves.blocked || tabs.waiting) return false;
  // While offline time is still being caught up, the rest of it stays owed.
  st.meta.lastSeen = Date.now() - (catching ? (catching.total - catching.done) * 1000 : 0);
  return saves.save(st);
}
// Save soon after an important action (debounced), so closing the app right after it loses nothing.
let saveTimer = 0;
function requestSave() { clearTimeout(saveTimer); saveTimer = setTimeout(() => saveState(state), 300); }
// The 5 s save waits for an idle moment (at most 2 s), so it never lands inside a busy frame.
let idlePending = false;
function idleSave() {
  if (idlePending) return;
  idlePending = true;
  const ric = window.requestIdleCallback || ((f) => setTimeout(f, 0));
  ric(() => { idlePending = false; saveState(state); }, { timeout: 2000 });
}
try { navigator.storage?.persist?.(); } catch { /* not supported */ }

// ---------- Boot ----------
const canvas = document.getElementById('view');
let state = loadState() || S.newRun(Math.random().toString(36).slice(2, 10));
const settings = state.meta.settings;
const isPhone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
// How the game runs: a home screen app, a phone browser tab, or a desktop browser.
const standalone = matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
document.body.classList.add(standalone ? 'standalone' : 'browser', isPhone ? 'phone' : matchMedia('(pointer: coarse)').matches ? 'tablet' : 'desktop');
if (!settings.gfx) settings.gfx = 'high'; // full screen resolution by default; Low and Mid save battery
if (settings.ambient === undefined) settings.ambient = '2';

const renderer = new Renderer(canvas, { preserve: DEV });
const ambientFx = new Ambient(renderer);
ambientFx.vibeSource = () => S.faceVibe(state); // read once a second by the ambient layer
ambientFx.weatherSource = () => state.weather;   // W1: the sim's weather per face, read each frame
renderer.ambient = ambientFx;
const life = new Life(renderer);
const audio = new Audio();
audio.sound = settings.sound; audio.music = settings.music;

let ambient = false, lastInput = performance.now(), sheetOpen = false, placing = null, lastTapCell = -1;
const chestOrder = []; // chest indexes in the order they were found (newest last)
let displayHz = 60, hzSamples = [], spin = { x: 0, y: 0 };
const now = () => performance.now();

const studio = new IconStudio(renderer.gl);
const ui = new UI(document.body, {
  icons: studio,
  sheetChanged(open) { sheetOpen = open; if (open) audio.ui('open'); },
  placeMode(kind, id) {
    placing = { kind, id, placed: 0 };
    ui.closeSheet();
    placeBar();
  },
  // R3: ×1/×5/×10 for crew, saved with the device settings (meta.settings.placeN).
  placeSize(n) { if (PLACE_SIZES.includes(n)) { settings.placeN = n; requestSave(); placeBar(); } },
  cancelPlace() { placing = null; ui.setPlacing(null); },
  buyTool(cls) { const r = S.buyTool(state, cls); audio.ui(r.ok ? 'upgrade' : 'deny'); drain(); },
  buyToolMax(cls) { const r = S.buyToolMax(state, cls); audio.ui(r.ok ? 'upgrade' : 'deny'); drain(); }, // Q11: one Q10 toast, first to last
  setting(k, v) { applySetting(k, v); },
  claim(id) { const r = S.claimAchievement(state, id); if (r.ok) { audio.ui('claim'); haptic(14); requestSave(); } drain(); return r; },
  // Q1: one summary toast. The level-ups these claims earned fold into it ("· Level 7"), and so do
  // the gem and level tiers they earned (claimed in the same tap), so no separate toasts queue up.
  claimAll() {
    const from = state.events.length, r = S.claimAll(state, Date.now());
    const folded = (e) => e.kind === 'levelUp' || (e.kind === 'achievement' && state.persist.claimed[e.id]);
    const ups = state.events.splice(from).filter((e) => { if (folded(e)) return e.kind === 'levelUp'; state.events.push(e); return false; });
    if (r.ok) {
      audio.ui(ups.length ? 'achievement' : 'claim'); haptic(14); requestSave();
      ui.toast(`+💎${r.gems} · ${r.k} claimed${ups.length ? ui.levelShort(ups[0].from ?? ups[0].level - 1, ups[ups.length - 1].level) : ''}`, '', '', { important: true });
    }
    drain(); return r;
  },
  press() { audio.ui('press'); },
  exportSave() {
    const text = S.serialize(state);
    (navigator.clipboard?.writeText(text) || Promise.reject()).then(() => ui.toast('Save copied'), () => { window.prompt('Copy your save', text); });
  },
  importSave() {
    const text = window.prompt('Paste a save');
    if (!text) return;
    const r = S.deserialize(text.trim());
    if (!r.ok) { ui.toast('That save did not load', 'It may be damaged or from a newer version'); return; }
    r.state.meta.settings = settings; // this device's settings stay, and stay live (D7)
    state = r.state; startWorld(); saveState(state); ui.toast('Save loaded');
  },
  newRun() { state = S.newRun(Math.random().toString(36).slice(2, 10)); state.meta.settings = settings; startWorld(); saveState(state); ui.toast('A new run begins'); },
  // Turn to a found chest that is still closed: the one asked for (an "A chest!" notice passes
  // its own chest, the C3 edge arrow the chest it points at), else the newest.
  focusChest(want) {
    const w = state._w;
    const only = typeof want === 'number' ? want : -1;
    let best = null;
    for (const p of life.pickables) if (p.kind === 'chest' && !p.badge && (only < 0 || p.idx === only) && w.chests[p.idx] && w.chests[p.idx].found && !w.chests[p.idx].opened && (!best || chestOrder.lastIndexOf(p.idx) > chestOrder.lastIndexOf(best.idx))) best = p;
    if (!best) return;
    spin.x = spin.y = 0;
    renderer.focusOn(best.pos, { up: life.upFor(w.chests[best.idx].cell), instant: !!settings.reduceMotion });
    life.mark(w.chests[best.idx].cell, { chest: best.idx });
  },
  // A located notice (a cave): turn the face with the cell to the screen center and mark it.
  focusPlace(cell, opts = {}) {
    if (!(cell >= 0)) return;
    spin.x = spin.y = 0;
    renderer.focusOn(renderer.cellPos(cell), { up: life.upFor(cell), instant: !!settings.reduceMotion });
    life.mark(cell, opts);
  },
  // A rare scene's Watch button: turn to the scene's own visuals (life.rareAnchor), met where
  // they will be when the 0.8 s turn ends. No marker: the scene itself is the thing to see.
  watchRare(fx) {
    const instant = !!settings.reduceMotion;
    const a = life.rareAnchor(fx, instant ? 0 : 0.8);
    lastWatch = a;
    if (!a) return;
    spin.x = spin.y = 0;
    renderer.focusOn(a.point, { up: a.up, px: a.px, instant });
  },
  takeAndGo(i) {
    if (!state.level.rewardTaken) { S.chooseReward(state, i); audio.ui('reward'); }
    S.nextWorld(state);
    drain();
    saveState(state);
  },
});
life.onRareEnd = (fx) => ui.endNotice(fx);
const fly = new FlyLayer(ui.$('cShards'), ui.$('cShards').querySelector('.gauge'));

// R3: the place bar. Crew get the size toggle and the exact price of the next N (S.crewBatchCost).
const PLACE_SIZES = [1, 5, 10];
const placeSize = () => (PLACE_SIZES.includes(Number(settings.placeN)) ? Number(settings.placeN) : 1);
function placeBar() {
  if (!placing) { ui.setPlacing(null); return; }
  const { kind, id } = placing;
  if (kind !== 'crew') {
    const name = kind === 'pair' ? 'Kuchu Puchu' : COMPANIONS[id].name;
    ui.setPlacing(kind === 'move' ? `${tapWord()} the planet to move ${name} (free)` : `${tapWord()} the planet to place ${name}`);
    return;
  }
  const n = placeSize(), shards = state.persist.shards;
  const sizes = PLACE_SIZES.map((k) => { const cost = S.crewBatchCost(state, id, k); return { n: k, cost, ok: shards >= cost, on: k === n }; });
  const cur = sizes.find((z) => z.on);
  ui.setPlacing(`${tapWord()} the planet`, { name: CREW.types[id].name, n, cost: cur.cost, need: cur.ok ? 0 : cur.cost - shards, placed: placing.placed, shards, sizes });
}

function applySetting(k, v) {
  if (k === 'textSize') v = String(v);
  settings[k] = v;
  if (k === 'sound') audio.setSound(!!v);
  if (k === 'music') audio.setMusic(!!v);
  if (k === 'gfx') { renderer.setQuality(v === 'low' ? 'low' : v === 'mid' ? 'mid' : 'high'); resize(); }
  if (k === 'reduceMotion') document.body.classList.toggle('reduce-motion', !!v);
  if (k === 'textSize') document.documentElement.style.setProperty('--fs', v);
  if (k === 'sky') updateSky(true);
  if (k === 'ambientNow') { settings.ambientNow = undefined; ui.closeSheet(); setTimeout(() => setAmbient(true), 300); }
}

function startWorld() {
  chestOrder.length = 0;
  ui.chestArrow(null); // the old planet's chests are gone
  ui.clearStickyToasts();
  renderer.setWorld(state);
  life.setWorld(state);
  audio.setFamily(state._w.family);
  ui.blocksThisWorld = state.level.blocks || 0;
  placing = null; ui.setPlacing(null);
  ui.resetWorldEnd(); // a prompt for the old world must not stay up (another tab may have moved on)
  ambientFx.setWorld(state._w);
  updateSky(true);
  ui.update(state);
}

function isNight() {
  if (settings.sky === 'day') return false;
  if (settings.sky === 'night') return true;
  const h = new Date().getHours();
  return h < 6 || h >= 19;
}
function updateSky(force) {
  const n = isNight();
  if (force || n !== renderer.night) {
    renderer.setNight(n);
    life.night = n;
  }
  // Dark skies (night, or a planet whose seas glow: Nethr, Ashlands, End, Void; sky.js) use the dark UI.
  document.body.classList.toggle('night', n || !!(renderer.skyCols ? renderer.skyCols.dark : state._w.family >= 5));
  // The page behind the canvas wears the sky's lower color, so any strip the canvas cannot reach
  // (the iOS home screen app's short layout; style.css --fill-h) is sky, never a dark band.
  const edge = renderer.skyEdge && renderer.skyEdge();
  if (edge) document.documentElement.style.backgroundColor = edge;
}

// L4: a soft block broke. Points only (the ambient fx ring, capped); none with reduce motion, like
// the other action particles. Returns true if a burst started; the player's tap shows its usual box
// chips when it did not (reduce motion, rate cap, off screen). Glass adds a quiet clink on the
// player's own break or when its shards show, so off-screen crew work stays silent.
const _softP = new THREE.Vector3(), _blastP = new THREE.Vector3(), _blastU = new THREE.Vector3();
let lastWatch = null; // where the last Watch turned to: { point, up, px } (read by the browser tests)
let softShownCell = -1; // the last cell whose break started a burst (read by onTap after drain)
function softBreak(ev) {
  const shown = !settings.reduceMotion && ambientFx.softBurst(renderer.cellPos(ev.cell, _softP), ev.mat);
  if (shown) softShownCell = ev.cell;
  if (ev.mat === 'glass' && (shown || ev.source === 'player')) audio.ui('clink');
  return shown;
}

// W3: a lightning strike. The block breaks wherever it is (the sim). The bolt draws in the scene
// (the planet hides it on the far side). The sky flash, the thunder and the "+shards" chip come only
// when the struck block is visible: on screen, on the near side, and the view is drawing. No flash
// with reduce motion; no camera shake. Thunder at most once per THUNDER_GAP_MS. Counters for tests.
const THUNDER_GAP_MS = 6000;
const _ltP = new THREE.Vector3(), _ltU = new THREE.Vector3(), _ltW = new THREE.Vector3(), _ltC = new THREE.Vector3(), _ltN = new THREE.Vector3();
const lightningFx = { strikes: 0, bolts: 0, flashes: 0, thunders: 0, thunderSkipped: 0, chips: 0, hidden: 0, lastThunder: -1e9, last: null };
function lightning(ev) {
  lightningFx.strikes++;
  const p = renderer.cellPos(ev.cell, _ltP), up = life.upFor(ev.cell, _ltU);
  ambientFx.bolt(p, up); lightningFx.bolts++;
  // Visible: the block's top on screen and facing the camera (not on the far side).
  renderer.toWorld(_ltW.copy(p).addScaledVector(up, 0.5), _ltW);
  const sp = renderer.toScreen(_ltW);
  const toCam = _ltC.setFromMatrixPosition(renderer.camera.matrixWorld).sub(_ltW);
  const facing = toCam.dot(_ltN.copy(up).applyQuaternion(renderer.planet.quaternion)) > 0;
  const visible = !renderPaused && !document.hidden && facing && !sp.behind && sp.x > 0 && sp.y > 0 && sp.x < renderer.vw && sp.y < renderer.vh;
  let chip = false;
  if (visible) {
    if (!settings.reduceMotion && ui.skyFlash()) lightningFx.flashes++;
    const t = now();
    if (t - lightningFx.lastThunder >= THUNDER_GAP_MS) { lightningFx.lastThunder = t; audio.ui('thunder'); lightningFx.thunders++; } else lightningFx.thunderSkipped++;
    if (ev.shards > 0) chip = ui.boltChip(sp.x, sp.y, ev.shards);
  } else lightningFx.hidden++;
  if (chip) lightningFx.chips++;
  lightningFx.last = { cell: ev.cell, face: ev.face, shards: ev.shards, chip, visible };
}

// ---------- Events from the sim ----------
const SAVE_ON = new Set(['crewPlaced', 'worldEnd', 'newWorld', 'deploy', 'moveCompanion', 'deployPair', 'chest', 'chestFound', 'rare', 'tool', 'levelUp', 'special', 'blockFound', 'discover', 'star']);
function drain() {
  const evs = state.events.splice(0);
  if (evs.some((e) => SAVE_ON.has(e.kind))) requestSave();
  // Q12: the banner first and alone; Q13: after time away (a summary in this drain, or a catch-up
  // still running), Welcome back first, then the banner.
  if (evs.some((e) => e.kind === 'newWorld')) ui.beginArrival(evs.some((e) => e.kind === 'away') || !!catching);
  let puffs = 0, softN = 0;
  const toolUps = new Map(); // Q10: tool tiers bought in this drain, per tool: one toast each (Q11 may buy several)
  for (const ev of evs) {
    life.onEvent(ev);
    switch (ev.kind) {
      case 'break': {
        renderer.markCell(ev.cell);
        const soft = softFxOf(ev.mat); // L4: leaves, glass and snow break with their own look
        const liq = MATERIALS[MAT[ev.mat]] && MATERIALS[MAT[ev.mat]].liquid;
        if (liq) { // R9-L: the last scoop: a bigger splash (the one pooled ring) and a slosh. A crew
          // scoop throws a few droplets sometimes (the ambient points, as crew chips); loose pieces nothing.
          const up = life.upFor(ev.cell), col = (MAT_COLORS[ev.mat] || ['#5ab0ff'])[0];
          if (ev.source === 'player') {
            life.splash(ev.cell, col);
            if (!settings.reduceMotion) ambientFx.chips(renderer.cellPos(ev.cell).addScaledVector(up, 0.5), up, col, 18, 2.2, 0.14);
            audio.ui('slosh');
          } else if (ev.source === 'crew' && !settings.reduceMotion && Math.random() < 0.25) ambientFx.chips(renderer.cellPos(ev.cell).addScaledVector(up, 0.5), up, col, 6, 2.2, 0.14);
        } else if (ev.source === 'player') audio.hit(ev.mat, { brk: true });
        // A4: a Void Engine's block goes into its core (life.onEvent: inward chips), never outward.
        else if (ev.source === 'crew') { audio.hit(ev.mat, { brk: true, crew: true }); if (!soft && life.swallowed !== ev.cell && Math.random() < 0.5) ambientFx.blockChips(ev.cell, life.upFor(ev.cell), ev.mat, false); }
        if (soft && softN < 4 && life.swallowed !== ev.cell && softBreak(ev)) softN++; // a crumbling canopy: at most 4 bursts per drain
        ui.blocksThisWorld = state.level.blocks || 0;
        break;
      }
      case 'splash': {
        // L1: a ripple ring on the liquid's surface, a few droplets (≤ 20 points) and a splash sound.
        const up = life.upFor(ev.cell), col = (MAT_COLORS[ev.mat] || ['#5ab0ff'])[0];
        life.splash(ev.cell, col);
        if (!settings.reduceMotion) ambientFx.chips(renderer.cellPos(ev.cell).addScaledVector(up, 0.5), up, col, 10, 1.6, 0.12);
        audio.ui('splash');
        break;
      }
      case 'blast': { // A2: TNT explosion: chips + one flash point in the ambient fx ring (capped there); no flash with reduce motion
        ambientFx.blastFx(renderer.cellPos(ev.cell, _blastP), life.upFor(ev.cell, _blastU), ev.mat, !settings.reduceMotion); // ev.mat: the target may have broken
        break;
      }
      case 'lightning': lightning(ev); break; // W3: bolt, sky flash, thunder, "+shards" chip (the break event follows)
      case 'caveAir': for (const c of ev.cells) renderer.markCell(c); break;
      case 'flow': renderer.markCell(ev.from); renderer.markCell(ev.to); break; // L2: a liquid moved one cell
      case 'obsidian': renderer.markCell(ev.cell); break;                       // L2: lava met water
      case 'fall':                                                                // L3: sand or gravel fell one cell
        renderer.markCell(ev.from); renderer.markCell(ev.to);
        // A small dust puff where it lands (pooled debris chips, at most 4 puffs per frame).
        if (ev.land && puffs++ < 4 && !settings.reduceMotion) {
          const up = life.upFor(ev.to);
          ambientFx.chips(renderer.cellPos(ev.to).addScaledVector(up, -0.45), up, (MAT_COLORS[ev.mat] || ['#cbb98a'])[0], 6, 1.1, 0.13);
        }
        break;
      case 'cave': if (ui.caveFound) ui.caveFound(ev); else ui.toast('A hidden cave opens', '', badge('cave', '#6a6a7a', 32)); break;
      case 'chestFound':
        chestOrder.push(ev.idx);
        audio.ui('found');
        { const up = life.upFor(ev.cell); ambientFx.chips(renderer.cellPos(ev.cell), up, '#ffd45a', 12, 1.6, 0.12); }
        // A cave chest (K2) comes with its cave's notice: no second sticky notice (the cap is 3);
        // its badge and edge arrow show it.
        if (ev.cave !== undefined) break;
        if (ui.chestFound) ui.chestFound(ev); else ui.toast('A chest!', `${tapWord()} it to open`, badge('chest', '#c8883a', 32));
        break;
      case 'chest': {
        audio.ui('chest');
        const up = life.upFor(ev.cell);
        ambientFx.chips(renderer.cellPos(ev.cell), up, '#ffd45a', 20, 2.4, 0.14);
        if (ui.chestReward) { ui.chestReward(ev); break; }
        const r = ev.reward || {};
        if (r.kind === 'potion') ui.toast(`${r.name} potion`, `${r.desc} · ${r.seconds} s`, badge('potion', '#ff6fa8', 32));
        else if (r.kind === 'collectible') ui.toast(`${r.name} found`, 'See Discovery', companionIcon(r.species, 32, true, VARIANTS[r.variant]));
        else ui.toast('Treasure!', r.name ? `A ${r.name} guards it` : 'Something guards it', badge('chest', '#c8883a', 32));
        break;
      }
      case 'potion': {
        if (ev.fromChest) break; // the chest event already showed it
        const k = POTIONS.kinds.find((x) => x.id === ev.potion) || { name: ev.potion, desc: 'Your crew feels it' };
        ui.toast(`${k.name} potion`, `${k.desc} · ${ev.seconds} s`, badge('potion', '#ff6fa8', 32)); break; }
      case 'collectible': if (ev.fromChest) break; ui.toast(`${VARIANTS[ev.variant] === 'normal' ? '' : cap(VARIANTS[ev.variant]) + ' '}${COMPANIONS[ev.species].name} found`, 'See Discovery', companionIcon(ev.species, 32, true, VARIANTS[ev.variant])); break;
      case 'guard': audio.ui('guard'); haptic(30); if (!ui.chestReward) ui.toast(`A ${ev.name} wakes up`, `${tapWord()} it before it reaches your crew`, badge('shield', '#e8463c', 32)); break; // the chest card already warns
      case 'guardDefeated': audio.ui('reward'); ui.toast('Guard stopped', 'The chest gives two treasures', badge('shield', '#2bb866', 32)); break;
      case 'guardLeaves': ui.toast('The guard wandered off'); break;
      case 'crewLost': ui.toast(`A ${CREW.types[ev.type].name} was lost`, 'Gone for this world', crewIcon(ev.type, 32)); break;
      case 'rare': {
        // X1 (design-r7 item 14): a located notice with Watch, a gold edge pulse, the music ducks
        // under the rare sting. life.onEvent above started the scene's visuals (at least 45 s).
        const def = RARE_EVENTS.find((x) => x.id === ev.id);
        let fx = null;
        for (let i = life.fx.length - 1; i >= 0 && !fx; i--) if (life.fx[i].kind === ev.id) fx = life.fx[i];
        audio.duck();
        audio.ui('rare');
        if (ev.id === 'dragon') audio.ui('roar'); // X3: the scene's own sound, after the sting
        if (ev.id === 'wanderer') audio.ui('flute');
        ui.rarePulse();
        // A scene with a place gets a located notice; one with nothing to show (the pair with no
        // home) keeps the plain notice. When the scene ends, life.onRareEnd updates it.
        const located = !!life.rareAnchor(fx);
        // X2: the notice says what to look for: how many lanterns rise, the star's gems.
        const star = ev.id === 'stars' && state.level.star && state.level.star.cell >= 0 ? state.level.star : null;
        const what = ev.id === 'lanterns' && fx && fx.items ? ` · ${fx.items.length} ${fx.items.length === 1 ? 'lantern' : 'lanterns'}` : star ? ` · ${tapWord(true)} the star for ${star.gems} gems` : '';
        ui.toast(`${def.name}`, `${def.scenes[ev.scene]}${what}${ev.isNew ? ' · new scene' : ''}`, badge('spark', '#ffb02a', 32),
          located ? { important: true, sticky: true, key: `rare:${ev.id}`, action: 'Watch', fx, onTap: () => ui.h.watchRare(fx) } : { important: true });
        break;
      }
      case 'star': // X2: the star's gems, paid once (a tap, or the world end / a new shower)
        if (!ev.auto) { audio.ui('reward'); haptic(20); }
        ui.toast(ev.auto ? `Star gems +${ev.gems}` : `Star caught · +${ev.gems} gems`, ev.auto ? 'The star you left paid out' : '', badge('spark', '#ffe27a', 32));
        break;
      case 'pairLeaves': ui.toast('The couple moved out', 'Their home is gone'); break;
      case 'worldEnd': audio.ui('reward'); ui.toast('End of Time reached', 'Next world is ready', badge('globe', '#8a7aff', 32), { important: true }); setTimeout(() => ui.showWorldEnd(), 900); break;
      case 'newWorld': startWorld(); if (!ui.worldBanner) ui.toast(`World ${ev.world}`, FAMILIES[state._w.family].name, badge('globe', '#4a8ef0', 32)); break; // A's banner names the world
      case 'levelUp': audio.ui('achievement'); ui.toast(`Level ${ev.level}`, ui.levelSub(ev.from, ev.level), badge('crown', '#f5c83a', 32), { important: true, arrive: 'level', level: ev.level, from: ev.from ?? ev.level - 1 }); break;
      case 'achievement': {
        const a = S.ACHIEVEMENTS.find((x) => x.id === ev.id);
        audio.ui('achievement');
        ui.toast(a.name, `${say(a.desc)} Claim ${a.gems} gems in Discovery.`, achievementIcon(a.id, 32), { name: true, arrive: 'ach' }); // a name: never reworded
        break;
      }
      case 'special': {
        const t = { kuchu: ['Kuchu', 'A villager earned his name'], puchu: ['Puchu', 'A villager earned her name'], pair: ['Kuchu Puchu', 'Now in Discovery: place them on any planet'] }[ev.id];
        ui.toast(t[0], t[1], badge('heart', '#ff7ab0', 32));
        break;
      }
      case 'deployPair': audio.ui('reward'); break;
      case 'crewPlaced': audio.ui('place'); break; // the dust puff and ring come when it lands (life.landings)
      case 'blockFound': ui.toast(`New block: ${cap(ev.mat)}`, 'Added to your block collection', badge('block', '#c79b63', 32)); audio.ui('found'); break;
      case 'heal': renderer.markCell(ev.cell); break;
      case 'knock': {
        audio.ui('knock');
        const up = life.upFor(ev.door), p = renderer.cellPos(ev.door);
        ambientFx.chips(p, up, ev.home ? '#ff7ab0' : '#ffe08a', 10, 1.3, 0.12);
        if (ev.home) { S.note(state, 'knockHome'); life.hearts.push({ pos: p.clone(), up, t: 0 }); ui.toast('Kuchu Puchu wave hello', ev.gift ? `+${ev.gift} gems` : '', badge('heart', '#ff7ab0', 32)); }
        else if (ev.gift) ui.toast('Knock knock', `A neighbor says thanks: +${ev.gift} gems`, badge('house', '#b5654e', 32));
        break;
      }
      case 'deploy': audio.ui('drop'); break;
      case 'moveCompanion': audio.ui('drop'); break;
      // Platform events (saves and offline time). The UI may show them its own way.
      case 'away':
        window.__lastAway = ev;
        if (ui.awaySummary) ui.awaySummary(ev);
        else if (ev.short) ui.toast(`${ev.achievements} new achievement${ev.achievements > 1 ? 's' : ''} to claim`, 'See Discovery', badge('crown', '#f5c83a', 32), { important: true, lead: true });
        else ui.toast(`Welcome back · ${awayTime(ev.seconds)} away`, awayText(ev), badge('shard', '#b07aff', 32), { important: true, lead: true }); // lead: first, also after a world's arrival banner (Q12)
        break;
      case 'saveFailed': if (ui.saveFailed) ui.saveFailed(ev); else ui.toast('Could not save', 'Storage on this device is full. Free some space to keep your progress.', badge('shield', '#e8463c', 32)); break;
      case 'saveBlocked': ui.toast('Saving paused', 'A newer Kyoob saved here. Close this and open Kyoob again.'); break;
      case 'tabYield': ui.toast('Kyoob is open in another tab', 'This tab no longer saves. Come back here to take over.'); break;
      case 'tool': { const u = toolUps.get(ev.cls); toolUps.set(ev.cls, { from: Math.min(u ? u.from : ev.tier - 1, ev.tier - 1), to: Math.max(u ? u.to : ev.tier, ev.tier) }); break; }
    }
  }
  for (const [cls, u] of toolUps) ui.toolUpgrade(cls, u.from, u.to);
}

// ---------- Input ----------
let lastTapReal = -1e9;
// What a tap at screen point (x, y) would take: a creature, chest, door or cloud (pickable), or
// null when the tap goes to the planet. One rule for onTap and for the browser tests.
function tapTarget(x, y, hold, p = renderer.pick(x, y)) {
  const ray = renderer.ray(x, y).world;
  const overPlanet = p && p.cell >= 0;
  let hit = life.pickRay(ray, (c) =>
    // A hold is for digging: only a guard can take it.
    (!hold || c.kind === 'guard') &&
    // Birds are background life: they only take a tap that misses the planet.
    !(c.kind === 'bird' && overPlanet));
  // A creature behind the planet cannot be tapped through it. Small targets (chest, door,
  // figures) are tested along their OWN line of sight, not the finger's: the generous tap
  // radius can put the finger on the rim of the pit a chest sits in, which used to hide it.
  if (hit && p && p.cell >= 0) {
    if (hit.kind === 'cloud') {
      const blockD = renderer.toWorld(renderer.cellPos(p.cell)).distanceTo(ray.origin);
      if (renderer.toWorld(hit.pos).distanceTo(ray.origin) - hit.radius * 0.5 > blockD + 0.8) hit = null; // measure to its near side
    } else if (!hit.badge && !targetVisible(hit)) hit = null; // a chest badge draws over everything: always tappable
  }
  return hit;
}
function onTap(x, y, hold) {
  audio.unlock();
  const p = renderer.pick(x, y);
  if (!placing) {
    const hit = tapTarget(x, y, hold, p);
    if (hit) {
      if (hit.kind === 'chest') { const r = S.openChestAt(state, hit.idx); if (r.ok) haptic(20); }
      else if (hit.kind === 'door') { const r = S.knockDoor(state, hit.structure); if (r.ok) haptic(10); }
      else if (hit.kind === 'guard') { const r = S.tapGuard(state); if (r.ok) { audio.ui('guardHit'); haptic(12); ambientFx.chips(hit.pos.clone(), hit.pos.clone().normalize(), '#e8463c', 8, 2.2, 0.16); } }
      else if (hit.kind === 'wild') {
        const r = life.tapWild(hit);
        if (r) { if (!r.isNew) S.note(state, 'friendTaps'); audio.ui('reward'); ui.toast(r.isNew ? `New: ${VARIANTS[r.variant] === 'normal' ? '' : cap(VARIANTS[r.variant]) + ' '}${COMPANIONS[r.species].name}` : `${COMPANIONS[r.species].name} says hi`, r.isNew ? 'Added to Discovery' : '', companionIcon(r.species, 32, true, VARIANTS[r.variant])); }
      } else if (hit.kind === 'bird') { life.tapBird(hit); S.note(state, 'birds'); audio.ui('bird'); ambientFx.chips(hit.pos.clone(), hit.pos.clone().normalize(), '#ffffff', 6, 1.5, 0.12); }
      else if (hit.kind === 'cloud') {
        const r = ambientFx.tapCloud(hit.cloud);
        audio.ui(r === 'wobble' ? 'cloud' : 'poof');
        if (r === 'poof' || r === 'clear') S.note(state, 'cloudsPoofed');
        if (r === 'clear') { S.note(state, 'skiesCleared'); audio.ui('reward'); ui.toast('Blue sky!', 'Every cloud is gone. More will grow back.', badge('spark', '#5ab0ff', 32)); haptic(30); }
      }
      else if (hit.kind === 'lantern') { // X2: a lantern pops into sparkles (none with reduce motion)
        if (life.popLantern(hit)) {
          audio.ui('poof'); haptic(8);
          if (!settings.reduceMotion) { const up = hit.item.up; if (!ambientFx.workFx('spark', hit.pos, up, 'lantern')) ambientFx.chips(hit.pos.clone(), up.clone(), '#ffcf6a', 8, 1.6, 0.1); }
        }
      } else if (hit.kind === 'star') { // X2: the star block pays its gems once (S.claimStar)
        const st = state.level.star, at = hit.pos.clone(), up = st && st.cell >= 0 ? life.upFor(st.cell) : at.clone().normalize();
        if (S.claimStar(state).ok && !settings.reduceMotion) ambientFx.chips(at, up, '#fff2b0', 12, 2, 0.12);
      }
      else if (hit.kind === 'dragon') { S.note(state, 'dragonTaps'); life.hearts.push({ pos: hit.pos.clone(), up: hit.pos.clone().normalize(), t: 0 }); audio.ui('tap'); }
      drain();
      return;
    }
  }
  if (!p) { if (placing) placeFail(-1, false); return; }
  if (!placing) life.tapNear(p.cell);
  if (placing) {
    const spot = p.air, n = placing.kind === 'crew' ? placeSize() : 1;
    // R3: ×N crew go through S.placeCrewBatch: N single placeCrew calls on the N nearest free stands.
    const r = placing.kind === 'crew' ? S.placeCrewBatch(state, placing.id, spot, n) : placing.kind === 'pair' ? S.deployPair(state, spot)
      : placing.kind === 'move' ? S.moveCompanion(state, placing.id, spot) : S.deployCompanion(state, placing.id, spot);
    // P2: ease toward the landing spot, hold while placements keep coming, then back. Not with
    // reduce motion (ring only) and never in ambient mode.
    if (r.ok && !ambient && !settings.reduceMotion) renderer.placeZoom(renderer.cellPos(spot));
    if (!r.ok) {
      if (r.reason === 'bad-spot') placeFail(p.cell, true);
      else if (r.reason === 'room') { // R3: ×N needs N free stands near the tap; nothing placed or paid
        audio.ui('deny'); life.landRing(p.cell, false, false);
        ui.toast(`Room for ${r.fit} here, not ${n}`, `${tapWord()} a more open spot or pick a smaller size`);
      }
      else if (r.reason === 'shards' && n > 1 && state.persist.shards >= S.crewCost(state, placing.id)) {
        // ×N it cannot pay: nothing placed, placing stays open (×1 still works); the bar says the same.
        audio.ui('deny');
        ui.toast(`Need ${fmt(Math.ceil(r.need))} more shards for ×${n}`);
        placeBar();
      } else {
        audio.ui('deny');
        const why = { shards: 'Not enough shards', gems: 'Not enough gems', limit: 'This crew is full', active: 'Already on the planet', locked: 'Not open yet' }[r.reason] || 'Not here';
        ui.toast(why);
        placing = null; ui.setPlacing(null);
      }
    } else if (placing.kind !== 'crew') { placing = null; ui.setPlacing(null); }
    else {
      placing.placed += r.placed;
      // One toast for the whole batch (none for ×1, as before).
      if (n > 1) ui.toast(`${r.placed} ${CREW.types[placing.id].name} placed`, `${fmt(r.spent)} shards`);
      if (!S.crewUnlocked(state, placing.id) || state.level.bought[placing.id] >= S.crewLimit(state, placing.id) || state.persist.shards < S.crewCost(state, placing.id)) { placing = null; ui.setPlacing(null); }
      else placeBar();
    }
    drain();
    return;
  }
  if (p.cell < 0) return;
  const matName = MATERIALS[state._w.type[p.cell]].name;
  const r = S.tap(state, p.cell, p.air);
  if (r.ok && r.knock) { drain(); return; } // the knock event gives its own cue
  if (r.ok && r.splash) { haptic(r.broke ? 12 : 6); drain(); return; } // L1/R9-L: liquids splash on every hit (the splash and break events give the ring and sound)
  if (r.ok) {
    lastTapCell = p.cell;
    flyFrom(p.cell, Math.max(1, Math.min(6, Math.round(r.dealt || GAME.playerHitsPerTap))), false);
    // Cue: chips fly from the face that was hit. The break sound comes with the break event.
    const n = p.air >= 0 ? renderer.cellPos(p.air).sub(renderer.cellPos(p.cell)).normalize() : life.upFor(p.cell);
    // A soft break (L4) gets its burst from the break event in drain; box chips only if none started.
    const soft = r.broke && softFxOf(matName);
    if (!soft) ambientFx.blockChips(p.cell, n, matName, r.broke);
    if (!r.broke) audio.hit(matName, {});
    haptic(r.broke ? 16 : 8);
    if (soft) {
      softShownCell = -1;
      drain();
      if (softShownCell !== p.cell) ambientFx.blockChips(p.cell, n, matName, true);
      softShownCell = -1;
      return;
    }
  }
  drain();
}

// True if nothing solid stands between the camera and the target's own point.
function targetVisible(hit) {
  const wp = renderer.toWorld(hit.pos);
  const sp = renderer.toScreen(wp);
  if (sp.behind) return false;
  const q = renderer.pick(sp.x, sp.y);
  if (!q || q.cell < 0) return true;
  const eye = renderer.ray(sp.x, sp.y).world.origin;
  const blockD = renderer.toWorld(renderer.cellPos(q.cell)).distanceTo(eye);
  return wp.distanceTo(eye) <= blockD + 1.0; // the block right behind or under it is fine
}

function flyFrom(cell, n, crew) {
  if (settings.reduceMotion) return;
  const p = renderer.toScreen(renderer.toWorld(renderer.cellPos(cell)));
  if (p.behind || p.x < -40 || p.y < -40 || p.x > renderer.vw + 40 || p.y > renderer.vh + 40) return;
  fly.spawn(p.x, p.y, n, crew);
}

// P1: a placement tap on a spot that can't take it (sky, solid rock, a sealed cave): a short red
// ring on the tapped block when there is one, and a plain message. Placing stays open.
function placeFail(cell, solid) {
  audio.ui('deny');
  if (cell >= 0) life.landRing(cell, false, solid);
  ui.toast("Can't place here");
}
function haptic(ms) { if (settings.haptics && navigator.vibrate) try { navigator.vibrate(ms); } catch { /* not allowed */ } }

const input = new Input(canvas, {
  activity(press) {
    lastInput = now();
    if (ambient) { setAmbient(false); return press ? 'wake' : undefined; }
    if (press && sheetOpen && ui.sheet) { ui.closeSheet(); return 'closed'; }
    if (press) audio.unlock();
    return undefined;
  },
  tap: onTap,
  rotate(dx, dy) { renderer.rotateBy(dx, dy); spin.x = spin.y = 0; },
  fling(vx, vy) { if (!settings.reduceMotion) { spin.x = vx; spin.y = vy; } },
  roll(a) { renderer.rollBy(a); },
  zoom(f, x, y, smooth) { renderer.zoomBy(f, x, y, smooth); },
  pan(dx, dy) { renderer.panBy(dx, dy); },
  resetView() { renderer.resetView(); },
  escape() { if (placing) { placing = null; ui.setPlacing(null); } else if (!document.getElementById('modal').hidden) ui.hideModal(); else ui.closeSheet(); },
});

function setAmbient(on) {
  ambient = on;
  renderer.ambientMode = on; // caps shadow redraws in ambient mode
  ui.setAmbient(on);
  if (on) { placing = null; ui.setPlacing(null); renderer.placeZoomEnd(0); renderer.saveView(); renderer.resetView({ level: false }); } // ambient turns on from the player's own orientation
  else renderer.restoreView(); // the player's zoom comes back after ambient mode
}

// ---------- Resize and quality ----------
// Size from the canvas's real box, so the drawing always covers the whole screen.
function resize() {
  const box = canvas.getBoundingClientRect();
  const w = Math.round(box.width) || window.innerWidth, h = Math.round(box.height) || window.innerHeight;
  const cap = settings.gfx === 'low' ? 1.25 : settings.gfx === 'mid' ? 2 : 3; // High: the full screen resolution (iPhone Pro: 3x)
  const dpr = Math.min(window.devicePixelRatio || 1, ambient ? Math.min(cap, 1.5) : cap);
  renderer.resize(w, h, dpr);
}
window.addEventListener('resize', resize);
if (window.ResizeObserver) new ResizeObserver(() => resize()).observe(canvas);
window.addEventListener('orientationchange', () => setTimeout(resize, 250));
window.visualViewport?.addEventListener('resize', resize);

// ---------- Offline progress ----------
// The sim catches up in steps; here it runs in slices of a few ms per frame, so a long absence
// never blocks the page. The result does not depend on the slicing (see S.catchUp).
// sec (tests and the dev panel): catch up exactly this many seconds, through the same path.
function catchUp(sec) {
  if (catching) return;
  const away = sec > 0 ? sec : (Date.now() - (state.meta.lastSeen || Date.now())) / 1000;
  if (away < 5) return;
  ui.chestArrow(null); // no arrow while catching up
  // Q13: achievement toasts still waiting to show are folded into the summary (counted there).
  catching = { total: Math.min(away, GAME.maxOfflineSec), done: 0, track: {}, blocks0: state.persist.stats.blocks, world0: state.world, t0: now(), preAch: ui.takeWaitingAchievements() };
  if (!stepCatchUp(60)) catchUpTick();
}
// Slices of 25 ms on a timer, not only in frames: a slow or busy renderer must not stretch
// the catch-up (and delay the summary). Input still runs between slices.
function catchUpTick() { setTimeout(() => { if (catching && !stepCatchUp(25)) catchUpTick(); }, 0); }
function stepCatchUp(budgetMs) {
  const c = catching;
  if (!c) return true;
  const t0 = now();
  do c.done += S.catchUp(state, c.total - c.done, { night: isNight(), now: Date.now() }, { maxSteps: 1, track: c.track });
  while (!c.track.finished && now() - t0 < budgetMs);
  if (!c.track.finished) {
    // Q13: a progress line, not a toast: the Welcome back summary is the first notice.
    if (!c.shown && now() - c.t0 > 400) { c.shown = true; ui.catchNote(`Catching up on ${awayTime(c.total)} away · your summary comes in a moment`); }
    return false;
  }
  catching = null;
  ui.catchNote(null);
  state.events = collapseAway(state.events.splice(0), c);
  if (state.persist.stats.blocks !== c.blocks0 || state.world !== c.world0) renderer.setWorld(state);
  state.meta.lastSeen = Date.now();
  drain();
  ui.catchUpDone(); // Q13: an arrival that waited for a summary that did not come goes on
  return true;
}
// Time away gives one summary, not a toast per event: achievements, new blocks, chests and rare
// scenes are counted into the 'away' event. World end and level up still speak for themselves.
const AWAY_KEEP = new Set(['worldEnd', 'newWorld', 'levelUp', 'saveFailed', 'saveBlocked', 'tabYield']);
function collapseAway(evs, c) {
  const n = { achievements: c.preAch || 0, newBlocks: 0, chestsFound: 0, rare: 0, caves: 0 };
  const keep = [];
  let away = null;
  for (const e of evs) {
    if (e.kind === 'away') away = e;
    else if (e.kind === 'achievement') n.achievements++;
    else if (e.kind === 'blockFound') n.newBlocks++;
    else if (e.kind === 'chestFound') n.chestsFound++;
    else if (e.kind === 'cave') n.caves++;
    else if (e.kind === 'rare') n.rare++;
    else if (e.kind === 'crewLost') life.onEvent(e); // quietly: counted in crewLost
    else if (AWAY_KEEP.has(e.kind)) keep.push(e);
  }
  if (away) {
    Object.assign(away, n, { chestsWaiting: state._w.chests.filter((ch) => ch.found && !ch.opened).length });
    keep.unshift(away);
  } else if (n.achievements) keep.unshift({ kind: 'away', short: true, seconds: Math.round(c.total), ...n });
  return keep;
}
function awayText(ev) {
  const part = [];
  if (!ev.short) part.push(`${fmt(ev.blocks)} blocks dug`, `+${fmt(ev.shards)} shards`);
  if (ev.gems > 0) part.push(`+${fmt(ev.gems)} gems`);
  if (ev.caves) part.push(`${ev.caves} cave${ev.caves > 1 ? 's' : ''} opened`);
  if (ev.chestsWaiting) part.push(`${ev.chestsWaiting} chest${ev.chestsWaiting > 1 ? 's' : ''} waiting to be ${say('tapped')}`);
  if (ev.achievements) part.push(`${ev.achievements} new achievement${ev.achievements > 1 ? 's' : ''} to claim`);
  if (ev.crewLost) part.push(`${ev.crewLost} crew lost`);
  if (ev.worldEnd) part.push('End of Time reached');
  return part.join(' · ');
}
function awayTime(sec) {
  const m = Math.round(sec / 60);
  return m < 60 ? `${Math.max(1, m)} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`;
}

// ---------- Two tabs: only one saves ----------
// The newest tab (or the one the player comes back to) owns the saves. The other one saves first,
// then stops saving; the new owner reloads that save, so nothing is lost either way.
const tabs = createTabLock({
  channel: typeof BroadcastChannel === 'function' ? new BroadcastChannel(KEY + 'tabs') : null,
  id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  onYield() { saveState(state); if (!saves.blocked) saves.blocked = 'tab'; state.events.push({ kind: 'tabYield' }); drain(); },
  onTakeover() {
    if (saves.blocked === 'tab') saves.blocked = null;
    const st = loadState();
    if (!st) return;
    Object.assign(settings, st.meta.settings); st.meta.settings = settings;
    state = st; startWorld(); catchUp();
  },
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { saveState(state); audio.suspend(true); }
  else { if (!tabs.owner) tabs.claim(); catchUp(); audio.suspend(false); lastInput = now(); }
});
window.addEventListener('pagehide', () => saveState(state));
window.addEventListener('beforeunload', () => saveState(state));
document.addEventListener('freeze', () => saveState(state));
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); ui.toast('Graphics paused', 'Restoring…'); });
canvas.addEventListener('webglcontextrestored', () => { renderer.setWorld(state); });

// ---------- Frame loop ----------
let last = now(), simAcc = 0, saveAcc = 0, fpsCount = 0, fpsT = now(), fps = 0;
function frameCap() {
  const idle = now() - lastInput > 10000;
  if (ambient) return 30;
  if (settings.gfx === 'low') return 30;
  if (idle) return 30;
  const want = Number(settings.fps) || 0;
  return want ? Math.min(want, displayHz) : displayHz;
}

let prevRaf = 0;
function loop(t) {
  requestAnimationFrame(loop);
  const raf = (t - prevRaf) / 1000;
  prevRaf = t;
  if (hzSamples.length < 90 && raf > 0.002 && raf < 0.05) {
    hzSamples.push(raf);
    if (hzSamples.length === 90) {
      const med = hzSamples.sort((a, b) => a - b)[45];
      displayHz = [30, 60, 90, 120, 144, 165, 240].reduce((best, hz) => (Math.abs(1 / hz - med) < Math.abs(1 / best - med) ? hz : best), 60);
    }
  }
  const cap = renderPaused ? 30 : frameCap();
  const since = (t - last) / 1000;        // time since the last drawn frame
  if (since < 1 / cap - 0.002) return;    // skip this frame: power saving
  last = t;
  if (since > 5) { catchUp(); return; }   // the page slept: use offline rules
  const dt = Math.min(0.1, since);       // animation step only: capped for smooth motion

  // Rules: 4 steps a second, on real time (a slow device must not slow the game clock).
  // Offline rules first. The view is stale until the catch-up is done, so frames skip drawing and
  // give the time to the catch-up (about a second on a phone for hours of crew work).
  if (catching) { simAcc = 0; stepCatchUp(30); return; }
  simAcc += since;
  while (simAcc >= GAME.simStep) {
    simAcc -= GAME.simStep;
    S.step(state, GAME.simStep, { online: true, night: renderer.night, ambient, now: Date.now() });
    drain();
  }
  saveAcc += dt;
  if (saveAcc > 5) { saveAcc = 0; idleSave(); }
  if (Math.floor(t / 30000) !== Math.floor((t - dt * 1000) / 30000)) updateSky(false);

  // Ambient after 2 minutes without input.
  const idleMin = GAME.idleAmbientSec / 60; // ambient mode starts quietly after 2 minutes with no touch
  if (idleMin && !ambient && !sheetOpen && document.getElementById('modal').hidden && now() - lastInput > idleMin * 60000) setAmbient(true);
  if (ambient) {
    renderer.rotateBy(dt * 0.03, Math.sin(t / 9000) * dt * 0.006, false);
    renderer.dist = renderer.fitDistance() * (0.9 + 0.06 * Math.sin(t / 7000)); // slow breathing zoom
    renderer._placeCamera();
  }
  else if (Math.abs(spin.x) + Math.abs(spin.y) > 1e-4) { renderer.rotateBy(spin.x, spin.y); spin.x *= 0.92; spin.y *= 0.92; }

  // Cracks on blocks that are under work.
  const w = state._w, cr = [];
  // R9-L: full hit points from the sim (a moved block or liquid has none in orig); liquids show no cracks.
  const crack = (c) => { if (!w.type[c] || MATERIALS[w.type[c]].liquid) return; const m = S.blockMaxHp(state, c); if (m > 0 && w.hp[c] < m) cr.push({ cell: c, stage: 1 - w.hp[c] / m }); };
  for (const u of state.level.units) if (u.target >= 0 && w.type[u.target]) { const m = S.blockMaxHp(state, u.target); if (m > 0 && !MATERIALS[w.type[u.target]].liquid) cr.push({ cell: u.target, stage: 1 - w.hp[u.target] / m }); }
  if (lastTapCell >= 0) crack(lastTapCell);
  renderer.setCracks(cr);

  // P1: a crew unit or companion lands: landing ring + dust puff, a soft thud, a light buzz.
  for (const l of life.landings) {
    life.landRing(l.cell, true);
    if (l.crew) { ambientFx.chips(l.pos, l.up, '#e8dcc8', 10, 1.4, 0.12); audio.ui('landSoft'); haptic(8); }
    else { ambientFx.chips(l.pos, l.up, '#ffd45a', 18, 2.4, 0.14); audio.ui('land'); haptic(20); }
  }
  life.landings.length = 0;
  renderer.setQuality(ambient ? 'mid' : settings.gfx);
  if (!renderPaused) { life.update(dt, { night: renderer.night }); renderer.frame(dt); }
  if (ambient) {
    const half = GAME.planet / 2 * 1.45;
    const top = renderer.toScreen(renderer.camera.position.clone().set(0, half, 0)).y;
    const bot = renderer.toScreen(renderer.camera.position.clone().set(0, -half, 0)).y;
    ui.placeAmbient(top, bot, `World ${state.world} · ${FAMILIES[state._w.family].name}`);
    renderer.setClockShadow({ text: ui.$('aClock').textContent });
  } else renderer.setClockShadow(null);
  // Shards fly from hit blocks to the counter.
  const ch = state._w.crewHits;
  if (ch && ch.length) { if (!ambient && !document.hidden) for (const c of ch) flyFrom(c, 1, true); ch.length = 0; }
  if (ambient) fly.clear();
  fly.step(dt);
  uiAcc += dt;
  if (uiAcc > 0.25) { uiAcc = 0; ui.update(state); chestArrow(); if (placing && placing.kind === 'crew') placeBar(); } // R3: sizes open up as shards come in
  fpsCount++;
  if (t - fpsT > 1000) { fps = fpsCount; fpsCount = 0; fpsT = t; if (fpsEl) fpsEl.textContent = `${fps} fps · cap ${cap} · ${displayHz} Hz`; }
}
let uiAcc = 0, fpsEl = null, renderPaused = false;

// ---------- C3: screen-edge arrow to an off-screen chest ----------
// 4 times a second (with ui.update). Shown when found, closed chests exist but no chest badge is
// on screen; points at the chest nearest the view. Hidden in ambient mode and under a sheet or modal.
const _aw = new THREE.Vector3(), _ac = new THREE.Vector3(), _au = new THREE.Vector3(), _ar = new THREE.Vector3(), _aq = new THREE.Vector3();
function chestArrow() {
  const spots = life.chestSpots;
  if (ambient || sheetOpen || renderPaused || !document.getElementById('modal').hidden || !spots || !spots.length) { ui.chestArrow(null); return; }
  const R = renderer, cam = R.camera, planet = R.planet, vw = R.vw, vh = R.vh;
  const camPos = _ac.setFromMatrixPosition(cam.matrixWorld), center = _aq.setFromMatrixPosition(planet.matrixWorld);
  const view = camPos.clone().sub(center).normalize();
  let best = null, bestDot = -2;
  for (const b of spots) {
    R.toWorld(b.p, _aw);
    const up = _au.copy(b.up).applyQuaternion(planet.quaternion);
    const facing = up.dot(camPos.clone().sub(_aw).normalize()) >= 0.05; // same test as the badge
    const sp = R.toScreen(_aw);
    if (facing && !sp.behind && sp.x > 0 && sp.x < vw && sp.y > 0 && sp.y < vh) { ui.chestArrow(null); return; } // a badge is on screen
    const d = _aw.clone().sub(center).normalize().dot(view);
    if (d > bestDot) { bestDot = d; best = { b, sp, facing, wp: _aw.clone() }; }
  }
  // Direction on screen: from the center toward the chest's projection when it is on the near
  // side; otherwise toward where the planet must turn (the chest's offset from the planet center).
  let dx, dy;
  if (best.facing && !best.sp.behind) { dx = best.sp.x - vw / 2; dy = best.sp.y - vh / 2; }
  else {
    const off = best.wp.sub(center);
    _ar.set(1, 0, 0).applyQuaternion(cam.quaternion); _au.set(0, 1, 0).applyQuaternion(cam.quaternion);
    dx = off.dot(_ar); dy = -off.dot(_au);
  }
  if (Math.hypot(dx, dy) < 1e-3) { dx = 0; dy = 1; } // straight behind: point down
  const ang = Math.atan2(dy, dx);
  // Place it on an inset box along that ray: clear of the real top bar and dock (their rects, so
  // safe-area insets and every device layout count) and of the side insets (landscape notch).
  const AR = 26; // half the arrow plus a margin
  const topEl = document.getElementById('top'), dockEl = document.getElementById('dock');
  const css = getComputedStyle(document.documentElement);
  const sal = parseFloat(css.getPropertyValue('--sal')) || 0, sar = parseFloat(css.getPropertyValue('--sar')) || 0;
  const top = (topEl ? topEl.getBoundingClientRect().bottom : 60) + AR + 8;
  const bot = (dockEl ? dockEl.getBoundingClientRect().top : vh - 110) - AR - 8;
  const left = sal + AR + 10, right = vw - sar - AR - 10, cx = vw / 2, cy = (top + bot) / 2;
  const c = Math.cos(ang), s = Math.sin(ang);
  const t = Math.min(c > 0 ? (right - cx) / c : c < 0 ? (left - cx) / c : 1e9, s > 0 ? (bot - cy) / s : s < 0 ? (top - cy) / s : 1e9);
  ui.chestArrow({ idx: best.b.idx, x: cx + c * t, y: cy + s * t, ang });
}

// ---------- Start ----------
applySetting('reduceMotion', settings.reduceMotion);
applySetting('textSize', settings.textSize);
renderer.setQuality(settings.gfx);
resize();
startWorld();
tabs.claim();
catchUp();
drain();
booted = true;
requestAnimationFrame(loop);
// Render the model icons a few at a time while the page is idle, so panels open fast.
(() => {
  const jobs = [...CREW.types.map((_, k) => () => studio.crew(k)), () => studio.crew(0, true), ...COMPANIONS.map((_, i) => () => studio.companion(i, 0))];
  const ric = window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 8 }), 50));
  // At least one icon per callback, and a deadline, so a busy device still finishes the warm-up.
  const run = (d) => { do { jobs.shift()(); } while (jobs.length && d.timeRemaining() > 4); window.__iconJobs = jobs.length; if (jobs.length) ric(run, { timeout: 1000 }); };
  window.__iconJobs = jobs.length;
  setTimeout(() => ric(run, { timeout: 1000 }), 2500);
})();
// Service worker: offline play and updates. (On a local test server only with ?sw=1.)
const swOn = location.protocol === 'https:' || (/^(127\.0\.0\.1|localhost)$/.test(location.hostname) && /[?&]sw=1/.test(location.search));
if (!DEV && 'serviceWorker' in navigator && swOn) {
  const hadController = !!navigator.serviceWorker.controller;
  let swReg = null, swChecked = 0;
  const swCheck = () => { if (swReg && Date.now() - swChecked > 60000) { swChecked = Date.now(); swReg.update().catch(() => {}); } };
  navigator.serviceWorker.register('sw.js').then((reg) => { swReg = reg; swCheck(); }).catch(() => {});
  // A home screen app can stay open for days: look for a new release on each return to it.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) swCheck(); });
  window.__swCheck = () => { swChecked = 0; swCheck(); };
  // Ask a worker which build it serves (null if it does not answer).
  const workerBuild = (w) => new Promise((ok) => {
    if (!w) return ok(null);
    const ch = new MessageChannel();
    const t = setTimeout(() => ok(null), 1500);
    ch.port1.onmessage = (e) => { clearTimeout(t); ok(e.data); };
    w.postMessage('version', [ch.port2]);
  });
  // A new worker took over. The page itself is network-first, so it is often already the new
  // build: reload only when the worker serves another build (save first, with this version).
  navigator.serviceWorker.addEventListener('controllerchange', async () => {
    if (!hadController || window.__reloading) return;
    const v = await workerBuild(navigator.serviceWorker.controller);
    window.__swBuild = v;
    if (v === __BUILD__ || window.__reloading) return;
    window.__reloading = true;
    saveState(state);
    location.reload();
  });
}
if (loadNote === 'newer') {
  // Reload once to get the newer app. Saving stays off, so the newer save is never overwritten.
  let tried = false;
  try { tried = sessionStorage.getItem('kyoob.reloaded') === '1'; sessionStorage.setItem('kyoob.reloaded', '1'); } catch { /* private mode */ }
  ui.toast('Updating Kyoob', tried ? 'Close and open the app to finish the update' : 'Your save is from a newer version');
  if (!tried) setTimeout(() => location.reload(), 1500);
}
else if (loadNote === 'broken') ui.toast('Your last save could not be read', 'A copy is kept on this device');
else if (state.restoredFrom === 'restart') ui.toast('This world started again', 'Your collection, shards and gems are all kept');

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

// Hooks for the developer build and the browser tests.
window.__kyoob = {
  get state() { return state; }, S, renderer, life, ui, audio, drain, saveState: () => saveState(state), startWorld,
  setAmbient, onTap, tapTarget, KEY, saves, MATERIALS,
  // Advance the game by sec seconds of time away, through the same path as a real return.
  async catchUp(sec) { window.__lastAway = null; catchUp(sec); while (catching) { stepCatchUp(50); await new Promise((ok) => setTimeout(ok, 0)); } return window.__lastAway || null; }, tabs, build: __BUILD__, get catching() { return catching; }, showFps(on) { if (on && !fpsEl) { fpsEl = document.createElement('div'); fpsEl.id = 'fps'; document.body.appendChild(fpsEl); } else if (!on && fpsEl) { fpsEl.remove(); fpsEl = null; } },
  setLastInput(v) { lastInput = v; },
  get inputLog() { return input.log; },
  requestSave,
  pauseRender(v) { renderPaused = v; },
  get lastWatch() { return lastWatch; },
  lightningFx,
};
