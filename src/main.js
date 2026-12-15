// Kyoob: boot, frame loop, saves and the glue between the modules.
import * as S from './sim.js';
import { Renderer } from './render.js';
import { Life } from './life.js';
import { Audio } from './audio.js';
import { UI, fmt } from './ui.js';
import { Input } from './input.js';
import { GAME, CREW, VARIANTS } from './content.js';
import { COMPANIONS, WEATHER, MATERIALS, FAMILIES } from './data.js';
import { RARE_EVENTS } from './content.js';
import { achievementIcon, crewIcon, companionIcon, badge } from './art.js';

const DEV = __DEV__; // set by the build
const KEY = __DEV__ ? 'kyoob.dev.' : 'kyoob.';

// ---------- Saves: two rotating slots with a hash ----------
const store = {
  get(k) { try { return localStorage.getItem(KEY + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(KEY + k, v); return true; } catch { return false; } },
};
function loadState() {
  const slots = ['A', 'B'].map((n) => ({ n, raw: store.get(`save.${n}`), t: Number(store.get(`save.${n}.t`)) || 0 }))
    .filter((s) => s.raw).sort((a, b) => b.t - a.t);
  for (const s of slots) {
    const r = S.deserialize(s.raw);
    if (r.ok) return r.state;
  }
  return null;
}
let nextSlot = store.get('slot') === 'A' ? 'B' : 'A';
function saveState(state) {
  state.meta.lastSeen = Date.now();
  const text = S.serialize(state);
  if (store.set(`save.${nextSlot}`, text)) {
    store.set(`save.${nextSlot}.t`, String(Date.now()));
    store.set('slot', nextSlot);
    nextSlot = nextSlot === 'A' ? 'B' : 'A';
  }
}

// ---------- Boot ----------
const canvas = document.getElementById('view');
let state = loadState() || S.newRun(Math.random().toString(36).slice(2, 10));
const settings = state.meta.settings;
const isPhone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
if (!settings.gfx) settings.gfx = isPhone ? 'mid' : 'high';

const renderer = new Renderer(canvas, { preserve: DEV });
const life = new Life(renderer);
const audio = new Audio();
audio.sound = settings.sound; audio.music = settings.music;

let ambient = false, lastInput = performance.now(), sheetOpen = false, placing = null, lastTapCell = -1;
let weatherTimer = 0, displayHz = 60, hzSamples = [], spin = { x: 0, y: 0 };
const now = () => performance.now();

const ui = new UI(document.body, {
  sheetChanged(open) { sheetOpen = open; if (open) audio.ui('open'); },
  placeMode(kind, id) {
    placing = { kind, id };
    ui.closeSheet();
    const name = kind === 'crew' ? CREW.types[id].name : kind === 'pair' ? 'Kuchu Puchu' : COMPANIONS[id].name;
    ui.setPlacing(kind === 'crew' ? `Tap the planet to place a ${name}` : `Tap the planet to bring ${name}`);
  },
  cancelPlace() { placing = null; ui.setPlacing(null); },
  buyTool(hitter, cls) { const r = S.buyTool(state, hitter, cls); audio.ui(r.ok ? 'place' : 'deny'); drain(); },
  unlock(sp) { const r = S.unlockCompanion(state, sp); audio.ui(r.ok ? 'reward' : 'deny'); if (r.ok) ui.toast(`${COMPANIONS[sp].name} joined your friends`, 'Tap Bring to visit a planet', companionIcon(sp, 32)); drain(); },
  setting(k, v) { applySetting(k, v); },
  exportSave() {
    const text = S.serialize(state);
    (navigator.clipboard?.writeText(text) || Promise.reject()).then(() => ui.toast('Save copied'), () => { window.prompt('Copy your save', text); });
  },
  importSave() {
    const text = window.prompt('Paste a save');
    if (!text) return;
    const r = S.deserialize(text.trim());
    if (!r.ok) { ui.toast('That save did not load', 'It may be damaged or from a newer version'); return; }
    state = r.state; startWorld(); saveState(state); ui.toast('Save loaded');
  },
  newRun() { state = S.newRun(Math.random().toString(36).slice(2, 10)); state.meta.settings = settings; startWorld(); saveState(state); ui.toast('A new run begins'); },
  takeAndGo(i) {
    if (!state.level.rewardTaken) { S.chooseReward(state, i); audio.ui('reward'); }
    S.nextWorld(state);
    drain();
    saveState(state);
  },
});

function applySetting(k, v) {
  if (k === 'textSize') v = String(v);
  settings[k] = v;
  if (k === 'sound') audio.setSound(!!v);
  if (k === 'music') audio.setMusic(!!v);
  if (k === 'gfx') { renderer.setQuality(v === 'low' ? 'low' : v === 'mid' ? 'mid' : 'high'); resize(); }
  if (k === 'reduceMotion') document.body.classList.toggle('reduce-motion', !!v);
  if (k === 'textSize') document.documentElement.style.setProperty('--fs', v);
  if (k === 'sky') updateSky(true);
}

function startWorld() {
  renderer.setWorld(state);
  life.setWorld(state);
  audio.setFamily(state._w.family);
  ui.blocksThisWorld = state.level.blocks || 0;
  placing = null; ui.setPlacing(null);
  rollWeather();
  updateSky(true);
  ui.update(state);
}

function rollWeather() {
  const list = WEATHER[state._w.family];
  const tot = list.reduce((a, [, w]) => a + w, 0);
  let r = Math.random() * tot, pick = 'clear';
  for (const [k, w] of list) { if ((r -= w) < 0) { pick = k; break; } }
  if (pick === 'fireflies' && !renderer.night) pick = 'clear';
  life.weatherBase = pick;
  renderer.setWeather(pick);
  weatherTimer = 300;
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
  // Dark skies (night, or the Nethr, Ashlands, End and Void worlds) use the dark UI.
  document.body.classList.toggle('night', n || state._w.family >= 5);
}

// ---------- Events from the sim ----------
function drain() {
  const evs = state.events.splice(0);
  for (const ev of evs) {
    life.onEvent(ev);
    switch (ev.kind) {
      case 'break':
        renderer.markCell(ev.cell);
        if (ev.source === 'player') audio.hit(ev.mat, { brk: true });
        else if (ev.source === 'crew') audio.hit(ev.mat, { brk: true, crew: true });
        ui.blocksThisWorld = state.level.blocks || 0;
        break;
      case 'cave': for (const c of ev.cells) renderer.markCell(c); ui.toast('A hidden cave opens', '', badge('cave', '#6a6a7a', 32)); break;
      case 'chest': audio.ui('chest'); ui.toast('Treasure!', ev.scenario === 'guarded' ? 'Something guards it' : '', badge('chest', '#c8883a', 32)); break;
      case 'potion': { const name = ev.potion.charAt(0).toUpperCase() + ev.potion.slice(1); ui.toast(`${name} potion`, `Your crew feels it for ${ev.seconds} s`, badge('potion', '#ff6fa8', 32)); break; }
      case 'collectible': ui.toast(`${VARIANTS[ev.variant] === 'normal' ? '' : cap(VARIANTS[ev.variant]) + ' '}${COMPANIONS[ev.species].name} found`, 'See Discovery', companionIcon(ev.species, 32)); break;
      case 'guard': audio.ui('guard'); ui.toast(`A ${ev.name} wakes up`, 'Tap it before it reaches your crew', badge('shield', '#e8463c', 32)); haptic(30); break;
      case 'guardDefeated': audio.ui('reward'); ui.toast('Guard stopped', 'The chest gives two treasures', badge('shield', '#2bb866', 32)); break;
      case 'guardLeaves': ui.toast('The guard wandered off'); break;
      case 'crewLost': ui.toast(`A ${CREW.types[ev.type].name} was lost`, 'Gone for this world', crewIcon(ev.type, 32)); break;
      case 'rare': {
        const def = RARE_EVENTS.find((x) => x.id === ev.id);
        audio.ui('rare');
        ui.toast(`${def.name}`, `${def.scenes[ev.scene]}${ev.isNew ? ' · new scene' : ''}`, badge('spark', '#ffb02a', 32));
        break;
      }
      case 'pairLeaves': ui.toast('The couple moved out', 'Their home is gone'); break;
      case 'worldEnd': audio.ui('reward'); ui.toast('End of Time reached', 'Next world is ready', badge('globe', '#8a7aff', 32)); setTimeout(() => ui.showWorldEnd(), 900); break;
      case 'newWorld': startWorld(); ui.toast(`World ${ev.world}`, FAMILIES[state._w.family].name, badge('globe', '#4a8ef0', 32)); break;
      case 'levelUp': audio.ui('achievement'); ui.toast(`Level ${ev.level}`, 'Your collection grows', badge('crown', '#f5c83a', 32)); break;
      case 'achievement': {
        const a = S.ACHIEVEMENTS.find((x) => x.id === ev.id);
        audio.ui('achievement');
        ui.toast(a.name, `${a.desc} +${a.gems} gems`, achievementIcon(a.id, 32));
        break;
      }
      case 'special': {
        const t = { kuchu: ['Kuchu', 'A villager earned his name'], puchu: ['Puchu', 'A villager earned her name'], pair: ['Kuchu Puchu', 'Now in Discovery: bring them to any planet'] }[ev.id];
        ui.toast(t[0], t[1], badge('heart', '#ff7ab0', 32));
        break;
      }
      case 'deployPair': audio.ui('reward'); break;
      case 'crewPlaced': audio.ui('place'); break;
      case 'deploy': audio.ui('place'); break;
    }
  }
}

// ---------- Input ----------
let lastTapReal = -1e9;
function onTap(x, y, hold) {
  audio.unlock();
  const ray = renderer.ray(x, y).world;
  const p = renderer.pick(x, y);
  if (!placing) {
    let hit = life.pickRay(ray);
    // Birds are background life: they only take a tap that misses the planet.
    if (hit && hit.kind === 'bird' && p && p.cell >= 0) hit = null;
    // A hold is for digging: only a guard can take it.
    if (hit && hold && hit.kind !== 'guard') hit = null;
    // A creature behind the planet cannot be tapped through it.
    if (hit && p && p.cell >= 0) {
      const blockD = renderer.toWorld(renderer.cellPos(p.cell)).distanceTo(ray.origin);
      if (renderer.toWorld(hit.pos).distanceTo(ray.origin) > blockD + 0.8) hit = null;
    }
    if (hit && (hit.kind === 'guard')) { if (now() - lastTapReal < 950) return; lastTapReal = now(); }
    if (hit) {
      if (hit.kind === 'guard') { const r = S.tapGuard(state); if (r.ok) { audio.hit('planks', {}); haptic(12); } }
      else if (hit.kind === 'wild') {
        const r = life.tapWild(hit);
        if (r) { audio.ui('reward'); ui.toast(r.isNew ? `New: ${VARIANTS[r.variant] === 'normal' ? '' : cap(VARIANTS[r.variant]) + ' '}${COMPANIONS[r.species].name}` : `${COMPANIONS[r.species].name} says hi`, r.isNew ? 'Added to Discovery' : '', companionIcon(r.species, 32)); }
      } else if (hit.kind === 'bird') { life.tapBird(hit); audio.ui('tap'); }
      else if (hit.kind === 'dragon') { life.hearts.push({ pos: hit.pos.clone(), up: hit.pos.clone().normalize(), t: 0 }); audio.ui('tap'); }
      drain();
      return;
    }
  }
  if (!p) return;
  if (placing) {
    const spot = p.air;
    const r = placing.kind === 'crew' ? S.placeCrew(state, placing.id, spot) : placing.kind === 'pair' ? S.deployPair(state, spot) : S.deployCompanion(state, placing.id, spot);
    if (!r.ok) {
      audio.ui('deny');
      const why = { shards: 'Not enough shards', gems: 'Not enough gems', limit: 'This crew is full', 'bad-spot': 'Tap on open ground', active: 'Already on the planet', locked: 'Not open yet' }[r.reason] || 'Not here';
      ui.toast(why);
      if (r.reason !== 'bad-spot') { placing = null; ui.setPlacing(null); }
    } else if (placing.kind !== 'crew') { placing = null; ui.setPlacing(null); }
    else if (!S.crewUnlocked(state, placing.id) || state.level.bought[placing.id] >= S.crewLimit(state, placing.id) || state.persist.shards < S.crewCost(state, placing.id)) { placing = null; ui.setPlacing(null); }
    drain();
    return;
  }
  if (p.cell < 0) return;
  if (now() - lastTapReal < 950) return; // digging: 1 tap a second, on real time
  lastTapReal = now();
  const r = S.tap(state, p.cell);
  if (r.ok) {
    lastTapCell = p.cell;
    if (!r.broke) audio.hit(MATERIALS[state._w.type[p.cell]].name, {});
    haptic(8);
  }
  drain();
}

function haptic(ms) { if (settings.haptics && navigator.vibrate) try { navigator.vibrate(ms); } catch { /* not allowed */ } }

new Input(canvas, {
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
  zoom(f) { renderer.zoomBy(f); },
  pan(dx, dy) { renderer.panBy(dx, dy); },
  resetView() { renderer.resetView(); },
  escape() { if (placing) { placing = null; ui.setPlacing(null); } else if (!document.getElementById('modal').hidden) ui.hideModal(); else ui.closeSheet(); },
});

function setAmbient(on) {
  ambient = on;
  ui.setAmbient(on);
  if (on) { placing = null; ui.setPlacing(null); renderer.resetView(); }
}

// ---------- Resize and quality ----------
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const cap = settings.gfx === 'low' ? 1 : settings.gfx === 'mid' ? 1.5 : 2;
  const dpr = Math.min(window.devicePixelRatio || 1, ambient ? Math.min(cap, 1.5) : cap);
  renderer.resize(w, h, dpr);
}
window.addEventListener('resize', resize);
window.visualViewport?.addEventListener('resize', resize);

// ---------- Offline progress ----------
function catchUp() {
  const away = (Date.now() - (state.meta.lastSeen || Date.now())) / 1000;
  if (away < 5) return;
  const before = state.persist.shards, dealt = state.level.dealt;
  S.catchUp(state, away, { night: isNight(), now: Date.now() });
  const gained = state.persist.shards - before;
  state.events = state.events.filter((e) => e.kind !== 'break'); // the world is rebuilt below
  renderer.setWorld(state);
  drain();
  if (state.level.dealt > dealt + 1) ui.toast('While you were away', `Your crew found ${fmt(gained)} shards`, badge('shard', '#b07aff', 32));
  state.meta.lastSeen = Date.now();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { saveState(state); audio.suspend(true); }
  else { catchUp(); audio.suspend(false); lastInput = now(); }
});
window.addEventListener('pagehide', () => saveState(state));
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
  simAcc += since;
  while (simAcc >= GAME.simStep) {
    simAcc -= GAME.simStep;
    S.step(state, GAME.simStep, { online: true, night: renderer.night, ambient, now: Date.now() });
    drain();
  }
  saveAcc += dt;
  if (saveAcc > 10) { saveAcc = 0; saveState(state); }
  weatherTimer -= dt;
  if (weatherTimer <= 0) rollWeather();
  if (Math.floor(t / 30000) !== Math.floor((t - dt * 1000) / 30000)) updateSky(false);

  // Ambient after 2 minutes without input.
  if (!ambient && !sheetOpen && document.getElementById('modal').hidden && now() - lastInput > GAME.idleAmbientSec * 1000) setAmbient(true);
  if (ambient) renderer.rotateBy(dt * 0.035, 0);
  else if (Math.abs(spin.x) + Math.abs(spin.y) > 1e-4) { renderer.rotateBy(spin.x, spin.y); spin.x *= 0.92; spin.y *= 0.92; }

  // Cracks on blocks that are under work.
  const w = state._w, cr = [];
  for (const u of state.level.units) if (u.target >= 0 && w.type[u.target]) cr.push({ cell: u.target, stage: 1 - w.hp[u.target] / w.orig.hp[u.target] });
  if (lastTapCell >= 0 && w.type[lastTapCell] && w.hp[lastTapCell] < w.orig.hp[lastTapCell]) cr.push({ cell: lastTapCell, stage: 1 - w.hp[lastTapCell] / w.orig.hp[lastTapCell] });
  renderer.setCracks(cr);

  renderer.setQuality(ambient ? 'mid' : settings.gfx);
  if (!renderPaused) { life.update(dt, { night: renderer.night }); renderer.frame(dt); }
  if (ambient) {
    const half = GAME.planet / 2 * 1.45;
    const top = renderer.toScreen(renderer.camera.position.clone().set(0, half, 0)).y;
    const bot = renderer.toScreen(renderer.camera.position.clone().set(0, -half, 0)).y;
    ui.placeAmbient(top, bot);
  }
  uiAcc += dt;
  if (uiAcc > 0.25) { uiAcc = 0; ui.update(state); }
  fpsCount++;
  if (t - fpsT > 1000) { fps = fpsCount; fpsCount = 0; fpsT = t; if (fpsEl) fpsEl.textContent = `${fps} fps · cap ${cap} · ${displayHz} Hz`; }
}
let uiAcc = 0, fpsEl = null, renderPaused = false;

// ---------- Start ----------
applySetting('reduceMotion', settings.reduceMotion);
applySetting('textSize', settings.textSize);
renderer.setQuality(settings.gfx);
resize();
startWorld();
catchUp();
drain();
requestAnimationFrame(loop);
if (!DEV && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (!state.persist.stats.taps) setTimeout(() => ui.toast('Tap a block to dig', 'Drag to turn your planet'), 800);

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

// Hooks for the developer build and the browser tests.
window.__kyoob = {
  get state() { return state; }, S, renderer, life, ui, audio, drain, saveState: () => saveState(state), startWorld,
  setAmbient, onTap, KEY, catchUp, showFps(on) { if (on && !fpsEl) { fpsEl = document.createElement('div'); fpsEl.id = 'fps'; document.body.appendChild(fpsEl); } else if (!on && fpsEl) { fpsEl.remove(); fpsEl = null; } },
  setLastInput(v) { lastInput = v; },
  pauseRender(v) { renderPaused = v; },
};
