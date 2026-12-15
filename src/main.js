// Kyoob: boot, frame loop, saves and the glue between the modules.
import * as S from './sim.js';
import { Renderer } from './render.js';
import { Life } from './life.js';
import { Ambient, FRAMES } from './ambient.js';
import { IconStudio } from './icons3d.js';
import { Audio } from './audio.js';
import { UI, fmt } from './ui.js';
import { FlyLayer } from './fly.js';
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
// Load the newest save that passes its hash and checks. If saves exist but none loads,
// keep a copy of them and never write over them: a newer app version may need them.
let saveBlocked = false, loadNote = null;
function loadState() {
  const slots = ['A', 'B'].map((n) => ({ n, raw: store.get(`save.${n}`), t: Number(store.get(`save.${n}.t`)) || 0 }))
    .filter((s) => s.raw).sort((a, b) => b.t - a.t);
  const reasons = [];
  for (const s of slots) {
    const r = S.deserialize(s.raw);
    if (r.ok) return r.state;
    reasons.push(r.reason);
  }
  if (slots.length) {
    const t = Date.now();
    slots.forEach((s) => store.set(`backup.${t}.${s.n}`, s.raw));
    if (reasons.includes('newer')) { saveBlocked = true; loadNote = 'newer'; }
    else loadNote = 'broken';
  }
  return null;
}
let nextSlot = store.get('slot') === 'A' ? 'B' : 'A';
function saveState(st) {
  if (saveBlocked) return false;
  st.meta.lastSeen = Date.now();
  let text;
  try { text = S.serialize(st); } catch { return false; }
  if (store.set(`save.${nextSlot}`, text)) {
    store.set(`save.${nextSlot}.t`, String(Date.now()));
    store.set('slot', nextSlot);
    nextSlot = nextSlot === 'A' ? 'B' : 'A';
    return true;
  }
  return false;
}
// Save soon after an important action (debounced), so closing the app right after it loses nothing.
let saveTimer = 0;
function requestSave() { clearTimeout(saveTimer); saveTimer = setTimeout(() => saveState(state), 300); }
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
renderer.ambient = ambientFx;
const life = new Life(renderer);
const audio = new Audio();
audio.sound = settings.sound; audio.music = settings.music;

let ambient = false, lastInput = performance.now(), sheetOpen = false, placing = null, lastTapCell = -1;
let displayHz = 60, hzSamples = [], spin = { x: 0, y: 0 };
const now = () => performance.now();

const studio = new IconStudio(renderer.gl);
const ui = new UI(document.body, {
  icons: studio,
  sheetChanged(open) { sheetOpen = open; if (open) audio.ui('open'); },
  placeMode(kind, id) {
    placing = { kind, id };
    ui.closeSheet();
    const name = kind === 'crew' ? CREW.types[id].name : kind === 'pair' ? 'Kuchu Puchu' : COMPANIONS[id].name;
    ui.setPlacing(kind === 'crew' ? `Tap the planet to place a ${name}` : `Tap the planet to bring ${name}`);
  },
  cancelPlace() { placing = null; ui.setPlacing(null); },
  buyTool(cls) { const r = S.buyTool(state, cls); audio.ui(r.ok ? 'upgrade' : 'deny'); drain(); },
  unlock(sp) { const r = S.unlockCompanion(state, sp); audio.ui(r.ok ? 'reward' : 'deny'); if (r.ok) requestSave(); if (r.ok) ui.toast(`${COMPANIONS[sp].name} joined your friends`, 'Tap Bring to visit a planet', companionIcon(sp, 32)); drain(); },
  setting(k, v) { applySetting(k, v); },
  claim(id) { const r = S.claimAchievement(state, id); if (r.ok) { audio.ui('claim'); haptic(14); requestSave(); } drain(); return r; },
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
const fly = new FlyLayer(ui.$('cShards'), ui.$('cShards').querySelector('.gauge'));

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
  renderer.setWorld(state);
  life.setWorld(state);
  audio.setFamily(state._w.family);
  ui.blocksThisWorld = state.level.blocks || 0;
  placing = null; ui.setPlacing(null);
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
  // Dark skies (night, or the Nethr, Ashlands, End and Void worlds) use the dark UI.
  document.body.classList.toggle('night', n || state._w.family >= 5);
}

// ---------- Events from the sim ----------
const SAVE_ON = new Set(['crewPlaced', 'worldEnd', 'newWorld', 'deploy', 'deployPair', 'chest', 'rare', 'tool', 'levelUp', 'special', 'blockFound', 'discover']);
function drain() {
  const evs = state.events.splice(0);
  if (evs.some((e) => SAVE_ON.has(e.kind))) requestSave();
  for (const ev of evs) {
    life.onEvent(ev);
    switch (ev.kind) {
      case 'break':
        renderer.markCell(ev.cell);
        if (ev.source === 'player') audio.hit(ev.mat, { brk: true });
        else if (ev.source === 'crew') { audio.hit(ev.mat, { brk: true, crew: true }); if (Math.random() < 0.5) ambientFx.blockChips(ev.cell, life.upFor(ev.cell), ev.mat, false); }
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
      case 'crewPlaced': { audio.ui('place'); const u = state.level.units.find((x) => x.id === ev.unit); if (u) { const up = life.upFor(u.pos); ambientFx.chips(life.feet(u.pos, up), up, '#e8dcc8', 10, 1.4, 0.12); } break; }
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
    const overPlanet = p && p.cell >= 0;
    let hit = life.pickRay(ray, (c) =>
      // A hold is for digging: only a guard can take it.
      (!hold || c.kind === 'guard') &&
      // Birds are background life: they only take a tap that misses the planet.
      !(c.kind === 'bird' && overPlanet));
    // A creature behind the planet cannot be tapped through it.
    if (hit && p && p.cell >= 0) {
      const blockD = renderer.toWorld(renderer.cellPos(p.cell)).distanceTo(ray.origin);
      const reach = hit.kind === 'cloud' ? hit.radius * 0.5 : 0; // a big cloud: measure to its near side
      if (renderer.toWorld(hit.pos).distanceTo(ray.origin) - reach > blockD + 0.8) hit = null;
    }
    if (hit) {
      if (hit.kind === 'guard') { const r = S.tapGuard(state); if (r.ok) { audio.ui('guardHit'); haptic(12); ambientFx.chips(hit.pos.clone(), hit.pos.clone().normalize(), '#e8463c', 8, 2.2, 0.16); } }
      else if (hit.kind === 'wild') {
        const r = life.tapWild(hit);
        if (r) { if (!r.isNew) S.note(state, 'friendTaps'); audio.ui('reward'); ui.toast(r.isNew ? `New: ${VARIANTS[r.variant] === 'normal' ? '' : cap(VARIANTS[r.variant]) + ' '}${COMPANIONS[r.species].name}` : `${COMPANIONS[r.species].name} says hi`, r.isNew ? 'Added to Discovery' : '', companionIcon(r.species, 32)); }
      } else if (hit.kind === 'bird') { life.tapBird(hit); S.note(state, 'birds'); audio.ui('bird'); ambientFx.chips(hit.pos.clone(), hit.pos.clone().normalize(), '#ffffff', 6, 1.5, 0.12); }
      else if (hit.kind === 'cloud') {
        const r = ambientFx.tapCloud(hit.cloud);
        audio.ui(r === 'wobble' ? 'cloud' : 'poof');
        if (r === 'poof' || r === 'clear') S.note(state, 'cloudsPoofed');
        if (r === 'clear') { S.note(state, 'skiesCleared'); audio.ui('reward'); ui.toast('Blue sky!', 'Every cloud is gone. More will grow back.', badge('spark', '#5ab0ff', 32)); haptic(30); }
      }
      else if (hit.kind === 'dragon') { S.note(state, 'dragonTaps'); life.hearts.push({ pos: hit.pos.clone(), up: hit.pos.clone().normalize(), t: 0 }); audio.ui('tap'); }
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
  const matName = MATERIALS[state._w.type[p.cell]].name;
  const r = S.tap(state, p.cell);
  if (r.ok && r.knock) { drain(); return; } // the knock event gives its own cue
  if (r.ok) {
    lastTapCell = p.cell;
    flyFrom(p.cell, Math.max(1, Math.min(6, Math.round(r.dealt || GAME.playerHitsPerTap))), false);
    // Cue: chips fly from the face that was hit. The break sound comes with the break event.
    const n = p.air >= 0 ? renderer.cellPos(p.air).sub(renderer.cellPos(p.cell)).normalize() : life.upFor(p.cell);
    ambientFx.blockChips(p.cell, n, matName, r.broke);
    if (!r.broke) audio.hit(matName, {});
    haptic(r.broke ? 16 : 8);
  }
  drain();
}

function flyFrom(cell, n, crew) {
  if (settings.reduceMotion) return;
  const p = renderer.toScreen(renderer.toWorld(renderer.cellPos(cell)));
  if (p.behind || p.x < -40 || p.y < -40 || p.x > renderer.vw + 40 || p.y > renderer.vh + 40) return;
  fly.spawn(p.x, p.y, n, crew);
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
  simAcc += since;
  while (simAcc >= GAME.simStep) {
    simAcc -= GAME.simStep;
    S.step(state, GAME.simStep, { online: true, night: renderer.night, ambient, now: Date.now() });
    drain();
  }
  saveAcc += dt;
  if (saveAcc > 5) { saveAcc = 0; saveState(state); }
  if (Math.floor(t / 30000) !== Math.floor((t - dt * 1000) / 30000)) updateSky(false);

  // Ambient after 2 minutes without input.
  const idleMin = GAME.idleAmbientSec / 60; // ambient mode starts quietly after 2 minutes with no touch
  if (idleMin && !ambient && !sheetOpen && document.getElementById('modal').hidden && now() - lastInput > idleMin * 60000) setAmbient(true);
  if (ambient) {
    renderer.rotateBy(dt * 0.03, Math.sin(t / 9000) * dt * 0.006);
    renderer.dist = renderer.fitDistance() * (0.9 + 0.06 * Math.sin(t / 7000)); // slow breathing zoom
    renderer._placeCamera();
  }
  else if (Math.abs(spin.x) + Math.abs(spin.y) > 1e-4) { renderer.rotateBy(spin.x, spin.y); spin.x *= 0.92; spin.y *= 0.92; }

  // Cracks on blocks that are under work.
  const w = state._w, cr = [];
  for (const u of state.level.units) if (u.target >= 0 && w.type[u.target]) cr.push({ cell: u.target, stage: 1 - w.hp[u.target] / w.orig.hp[u.target] });
  if (lastTapCell >= 0 && w.type[lastTapCell] && w.hp[lastTapCell] < w.orig.hp[lastTapCell]) cr.push({ cell: lastTapCell, stage: 1 - w.hp[lastTapCell] / w.orig.hp[lastTapCell] });
  renderer.setCracks(cr);

  if (life.landed) { const l = life.landed; life.landed = null; ambientFx.chips(l.pos, l.up, '#ffd45a', 18, 2.4, 0.14); audio.ui('land'); haptic(20); }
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
// Render the model icons a few at a time while the page is idle, so panels open fast.
(() => {
  const jobs = [...CREW.types.map((_, k) => () => studio.crew(k)), () => studio.crew(0, true), ...COMPANIONS.map((_, i) => () => studio.companion(i, 0))];
  const ric = window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 8 }), 50));
  // At least one icon per callback, and a deadline, so a busy device still finishes the warm-up.
  const run = (d) => { do { jobs.shift()(); } while (jobs.length && d.timeRemaining() > 4); window.__iconJobs = jobs.length; if (jobs.length) ric(run, { timeout: 1000 }); };
  window.__iconJobs = jobs.length;
  setTimeout(() => ric(run, { timeout: 1000 }), 2500);
})();
if (!DEV && 'serviceWorker' in navigator && location.protocol === 'https:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => reg.update()).catch(() => {});
  // A new version took over: save with this version, then reload into the new one at once.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || window.__reloading) return;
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
if (!state.persist.stats.taps) setTimeout(() => ui.toast('Tap a block to dig', 'Drag to turn your planet'), 800);

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

// Hooks for the developer build and the browser tests.
window.__kyoob = {
  get state() { return state; }, S, renderer, life, ui, audio, drain, saveState: () => saveState(state), startWorld,
  setAmbient, onTap, KEY, catchUp, showFps(on) { if (on && !fpsEl) { fpsEl = document.createElement('div'); fpsEl.id = 'fps'; document.body.appendChild(fpsEl); } else if (!on && fpsEl) { fpsEl.remove(); fpsEl = null; } },
  setLastInput(v) { lastInput = v; },
  get inputLog() { return input.log; },
  requestSave,
  pauseRender(v) { renderPaused = v; },
};
