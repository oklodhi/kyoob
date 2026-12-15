// Kyoob: the interface. Plain DOM over the canvas. Short words, few panels.
import { Ticker } from './fly.js';
import * as S from './sim.js';
import { CREW, TOOLS, POTIONS, RARITY, VARIANTS, RARE_EVENTS, ECONOMY, GAME } from './content.js';
import { COMPANIONS, MATERIALS, BIOMES, CREW_QUIRKS, KEEPSAKES } from './data.js';
import { badge, achievementIcon, crewIcon, companionIcon, blockIcon, SHARD_SVG, GEM_SVG, BLOCK_SVG, GEAR_SVG } from './art.js';

export const full = (n) => Math.floor(n).toLocaleString('en-US');
export const fmt = (n) => {
  n = Math.floor(n);
  if (n < 1000) return String(n);
  const u = ['K', 'M', 'B', 'T', 'Qa', 'Qi'];
  let i = -1;
  while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
  return (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)).replace(/\.?0+$/, '') + u[i];
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const CLASS_NAMES = ['Shovel', 'Pick', 'Axe'];
const VARIANT_DOT = ['#d8d0c8', '#8a7a6a', '#a8d8ff', '#ff9a5a', '#ffd45a', '#6a5a8a'];

export class UI {
  constructor(root, h) {
    this.root = root;
    this.h = h; // handlers from main
    this.sheet = null;
    this.tab = 'ach';
    this.toolHitter = 'p';
    this.build();
  }

  build() {
    const r = this.root;
    r.insertAdjacentHTML('beforeend', `
      <div id="top">
        <button class="round glass" id="gear" aria-label="Settings">${GEAR_SVG}</button>
        <div class="chips">
          <button class="chip glass" id="cBlocks" data-what="Lifetime blocks"><i class="gauge"></i><i class="glint"></i>${BLOCK_SVG}<span>0</span></button>
          <button class="chip glass" id="cShards" data-what="Shards"><i class="gauge"></i><i class="glint"></i>${SHARD_SVG}<span>0</span></button>
          <button class="chip glass" id="cGems" data-what="Gems"><i class="gauge"></i><i class="glint"></i>${GEM_SVG}<span>0</span></button>
        </div>
      </div>
      <div id="toasts" aria-live="polite"></div>
      <div id="effects"></div>
      <div id="placing" class="glass" hidden><span id="placeText"></span><button id="placeCancel">Done</button></div>
      <nav id="dock" class="glass">
        <div class="dprog" aria-label="World progress"><i><b id="dBar"></b></i><span id="dPct">0%</span></div>
        <button id="dCrew">${badge('crew', '#4a8ef0', 26)}<span>Crew</span></button>
        <button id="dNext" class="locked" aria-disabled="true">${badge('globe', '#8a7aff', 26)}<span>Next world</span></button>
        <button id="dDisc">${badge('spark', '#ffb02a', 26)}<span>Discovery</span></button>
      </nav>
      <section id="sheet" class="glass" hidden role="dialog" aria-modal="false"><header><h2 id="sheetTitle"></h2><button class="close" id="sheetClose" aria-label="Close">✕</button></header><div class="body" id="sheetBody"></div></section>
      <div id="modal" hidden><div class="box glass" id="modalBox"></div></div>
      <div id="ambient" hidden><div class="vignette"></div><div class="clockwrap" id="aClockWrap"><div class="clock" id="aClock"></div><div class="date" id="aDate"></div></div><div class="bar"><i id="aBar"></i></div><div class="aworld" id="aWorld"></div></div>`);
    const $ = (id) => document.getElementById(id);
    this.$ = $;
    $('gear').onclick = () => this.toggleSheet('settings');
    $('dCrew').onclick = () => this.toggleSheet('crew');
    $('dDisc').onclick = () => this.toggleSheet('disc');
    $('dNext').onclick = (e) => {
      if (this.state && this.state.level.endOffered) this.showWorldEnd();
      else this.bubble(e.currentTarget, `Opens at 90% End of Time · now ${this.pctText()}`);
    };
    $('sheetClose').onclick = () => this.closeSheet();
    $('placeCancel').onclick = () => this.h.cancelPlace();
    // Each counter shows at most 3 digits. A tap shows what it is and the full number.
    const value = { cBlocks: () => this.state.persist.stats.blocks, cShards: () => this.state.persist.shards, cGems: () => this.state.persist.gems };
    for (const id of ['cBlocks', 'cShards', 'cGems']) $(id).onclick = (e) => { this.h.press(); this.bubble(e.currentTarget, `${e.currentTarget.dataset.what} · ${full(value[id]())}`); };
    // Every button press gets a sound. The CSS gives each a press animation.
    document.body.addEventListener('pointerdown', (e) => { if (e.target.closest('button') && !e.target.closest('#sheetBody,#modalBox')) this.h.press(); }, true);
    $('sheetBody').addEventListener('click', (e) => this.onSheetClick(e));
    $('modalBox').addEventListener('click', (e) => this.onModalClick(e));
  }

  bubble(anchor, text) {
    document.querySelectorAll('.bubble').forEach((b) => b.remove());
    const b = el('div', 'bubble glass', esc(text));
    document.body.appendChild(b);
    const r = anchor.getBoundingClientRect();
    // Below the anchor, or above it when there is no room below (the dock).
    const below = r.bottom + 8 + b.offsetHeight < window.innerHeight - 8;
    b.style.top = `${below ? r.bottom + 8 : r.top - 8 - b.offsetHeight}px`;
    b.style.left = `${Math.max(8, Math.min(window.innerWidth - b.offsetWidth - 8, r.left + r.width / 2 - b.offsetWidth / 2))}px`;
    setTimeout(() => b.remove(), 1800);
  }

  toast(title, sub = '', icon = '') {
    const box = this.$('toasts');
    const key = title + sub;
    if ([...box.children].some((c) => c.dataset.key === key)) return; // no repeats on screen
    while (box.children.length >= 3) box.firstChild.remove();
    const t = el('div', 'toast glass', `${icon}<div>${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>`);
    t.dataset.key = key;
    box.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, 2800);
  }

  // ---------- HUD ----------
  update(state) {
    this.state = state;
    const L = state.level, P = state.persist;
    const pr = S.progress(state);
    this.$('aBar').style.width = `${Math.min(100, pr * 100)}%`;
    // Dock header: progress toward the 90% world gate, shown as 0 to 100%.
    const gp = Math.min(1, pr / GAME.gate), gt = `${Math.floor(gp * 100)}%`;
    if (this.$('dPct').textContent !== gt) { this.$('dPct').textContent = gt; this.$('dBar').style.width = `${(gp * 100).toFixed(1)}%`; this.$('dock').classList.toggle('ready', gp >= 1); }
    this.$('cShards').lastChild.textContent = fmt(P.shards);
    this.$('cGems').lastChild.textContent = fmt(P.gems);
    this.$('cBlocks').lastChild.textContent = fmt(P.stats.blocks);
    // A short animation on each counter when its value goes up.
    if (!this.tick) this.tick = { b: new Ticker(this.$('cBlocks'), 'tick-block', 300), g: new Ticker(this.$('cGems'), 'tick-gem', 500), s: new Ticker(this.$('cShards'), 'tick-shard', 350) };
    this.tick.b.set(P.stats.blocks); this.tick.g.set(P.gems); this.tick.s.set(P.shards);
    const c = this.counts(state), total = c.ach + c.comp + c.blocks;
    const dd = this.$('dDisc');
    if (dd.dataset.n !== String(total)) { dd.dataset.n = String(total); dd.querySelector('.dockdot')?.remove(); if (total) dd.insertAdjacentHTML('beforeend', `<i class="dockdot">${total > 99 ? '99+' : total}</i>`); }
    const ready = L.endOffered;
    const nx = this.$('dNext');
    if (nx.classList.contains('next') !== ready) { nx.classList.toggle('next', ready); nx.classList.toggle('locked', !ready); nx.setAttribute('aria-disabled', String(!ready)); }
    const fx = this.$('effects');
    const html = L.potions.map((p) => {
      const k = POTIONS.kinds.find((x) => x.id === p.kind);
      return `<div class="pill glass">${esc(k.name)} ${Math.ceil(p.left)}s</div>`;
    }).join('');
    if (this.lastFx !== html) { morph(fx, html); this.lastFx = html; }
    if (this.sheet && performance.now() - (this.lastSheetDraw || 0) > 500) this.renderSheet();
  }

  pctText() { const p = S.progress(this.state) * 100; return `${p.toFixed(p < 10 ? 1 : 0)}%`; }

  setPlacing(text) {
    this.$('placing').hidden = !text;
    if (text) this.$('placeText').textContent = text;
  }

  // ---------- Sheets ----------
  toggleSheet(name) { if (this.sheet === name) this.closeSheet(); else this.openSheet(name); }
  openSheet(name) {
    this.sheet = name;
    this.lastHTML = null;
    this.$('sheet').hidden = false;
    this.$('dCrew').classList.toggle('on', name === 'crew');
    this.$('dDisc').classList.toggle('on', name === 'disc');
    this.renderSheet();
    this.h.sheetChanged(true);
  }
  closeSheet() {
    if (!this.sheet) return;
    this.sheet = null;
    this.$('sheet').hidden = true;
    this.$('dCrew').classList.remove('on');
    this.$('dDisc').classList.remove('on');
    this.h.sheetChanged(false);
  }
  isOpen() { return !!this.sheet || !this.$('modal').hidden; }

  renderSheet() {
    const s = this.state;
    if (!s || !this.sheet) return;
    this.lastSheetDraw = performance.now();
    const body = this.$('sheetBody');
    const scroll = body.scrollTop;
    let title = '', html = '';
    if (this.sheet === 'crew') { title = 'Crew'; html = this.crewHTML(s); }
    if (this.sheet === 'disc') { title = 'Discovery'; html = this.discHTML(s); }
    if (this.sheet === 'settings') { title = 'Settings'; html = this.settingsHTML(s); }
    this.$('sheetTitle').textContent = title;
    // Compare with the last string we wrote, then patch in place. Buttons keep their
    // identity, so a tap that lands during a redraw is never lost.
    if (this.lastHTML !== html) { morph(body, html); this.lastHTML = html; body.scrollTop = scroll; }
  }

  crewHTML(s) {
    const L = s.level, P = s.persist;
    let h = '';
    CREW.types.forEach((c, k) => {
      const n = L.bought[k], cost = S.crewCost(s, k);
      const sub = `${n} on this planet · ${c.hitsPerSec} hit${c.hitsPerSec > 1 ? 's' : ''} a second`;
      const btn = `<button class="btn" data-act="place" data-k="${k}" ${P.shards < cost ? 'disabled' : ''}>${SHARD_SVG}${fmt(cost)}</button>`;
      h += `<div class="row"><div class="ic model">${this.model(() => this.h.icons.crew(k), crewIcon(k, 44))}</div><div class="tx"><b>${esc(c.name)}</b><span>${sub}</span></div>${btn}</div>`;
    });
    // One tool set for you and the whole crew. It resets at each new world.
    h += `<h3>Tools · you and your crew · this world</h3>`;
    const max = TOOLS.maxTier(s._w.family);
    TOOLS.classes.forEach((cls, ci) => {
      const t = L.tools[ci], next = t + 1, cost = TOOLS.cost(next);
      const name = `${TOOLS.tierNames[t]} ${CLASS_NAMES[ci]}`;
      const btn = next > max ? '<button class="btn soft" disabled>Best here</button>'
        : `<button class="btn gem" data-act="tool" data-c="${ci}" ${P.gems < cost ? 'disabled' : ''}>${GEM_SVG}${fmt(cost)}</button>`;
      h += `<div class="row"><div class="ic">${badge(['shovel', 'pick', 'axe'][ci], ['#c79b63', '#8f949c', '#8a6440'][ci], 40, { tier: t })}</div><div class="tx"><b>${esc(name)}</b><span>×${TOOLS.mult[t]} on ${cls === 'shovel' ? 'soil and sand' : cls === 'pick' ? 'stone and ore' : 'wood and plants'}</span></div>${btn}</div>`;
    });
    return h;
  }

  // New-item counts for the Discovery badges.
  counts(s) {
    const P = s.persist, seen = P.seen || {};
    const comp = Object.keys(P.discovered).length + (P.special.pair ? 1 : 0);
    const blocks = Object.keys(P.blocksFound).length;
    return { ach: S.unclaimed(s), comp: Math.max(0, comp - (seen.comp || 0)), blocks: Math.max(0, blocks - (seen.blocks || 0)), compN: comp, blocksN: blocks };
  }
  markSeen(s, tab) {
    const P = s.persist, c = this.counts(s);
    P.seen = P.seen || {};
    if (tab === 'comp') P.seen.comp = c.compN;
    if (tab === 'blocks') P.seen.blocks = c.blocksN;
  }

  discHTML(s) {
    if (this.tab !== 'ach') this.markSeen(s, this.tab);
    const n = this.counts(s);
    const tab = (k, label, c) => `<button data-act="tab" data-k="${k}" class="${this.tab === k ? 'on' : ''}">${label}${c ? `<i class="tabdot">${c > 99 ? '99+' : c}</i>` : ''}</button>`;
    let h = `<div class="tabs">${tab('ach', 'Achievements', n.ach)}${tab('comp', 'Companions', n.comp)}${tab('blocks', 'Blocks', n.blocks)}</div>`;
    return h + (this.tab === 'ach' ? this.achHTML(s) : this.tab === 'comp' ? this.compHTML(s) : this.blocksHTML(s));
  }

  // All achievements: earned ones first by date (newest first), then the locked ones.
  // No dates. An earned one keeps its gems until the player taps to claim them.
  achHTML(s) {
    const P = s.persist;
    const got = S.ACHIEVEMENTS.filter((x) => P.ach[x.id]).sort((x, y) => (P.ach[y.id] - P.ach[x.id]) || x.name.localeCompare(y.name));
    const locked = S.ACHIEVEMENTS.filter((x) => !P.ach[x.id]);
    let h = `<h3>${got.length} of ${S.ACHIEVEMENTS.length}</h3>`;
    h += got.map((x) => {
      const btn = P.claimed[x.id] ? `<span class="got">${GEM_SVG}${x.gems}</span>` : `<button class="btn gem claim" data-act="claim" data-k="${x.id}">Claim ${GEM_SVG}${x.gems}</button>`;
      return `<div class="row ach"><div class="ic">${achievementIcon(x.id, 44)}</div><div class="tx"><b>${esc(x.name)}</b><span>${esc(x.desc)}</span></div>${btn}</div>`;
    }).join('');
    h += locked.map((x) => `<div class="row ach locked"><div class="ic">${achievementIcon(x.id, 44, true)}</div><div class="tx"><b>${x.secret ? '???' : esc(x.name)}</b><span>${x.secret ? 'A secret. Keep watching your planet.' : esc(x.desc)}</span></div><span class="got">${GEM_SVG}${x.gems}</span></div>`).join('');
    return h;
  }

  // Companions: found ones by date found, then by name. The Kuchu Puchu pair joins the list once found.
  compHTML(s) {
    const P = s.persist, L = s.level;
    const known = COMPANIONS.map((c, i) => i).filter((i) => P.discovered[i]);
    known.sort((a, b) => ((P.discoveredAt[a] || 0) - (P.discoveredAt[b] || 0)) || COMPANIONS[a].name.localeCompare(COMPANIONS[b].name));
    const unknown = COMPANIONS.map((c, i) => i).filter((i) => !P.discovered[i]).sort((a, b) => COMPANIONS[a].name.localeCompare(COMPANIONS[b].name));
    let h = `<h3>${known.length + (P.special.pair ? 1 : 0)} of ${COMPANIONS.length + 1} found</h3><div class="grid">`;
    if (P.special.pair) {
      const pairBtn = L.pair && !L.pair.homeless ? '<button class="btn soft" disabled>On planet</button>'
        : `<button class="btn" data-act="pair" ${P.gems < ECONOMY.pairDeploy ? 'disabled' : ''}>Bring ${GEM_SVG}${ECONOMY.pairDeploy}</button>`;
      h += `<div class="card special"><div class="model big pair">${this.model(() => this.h.icons.crew(0), '', 52)}${this.model(() => this.h.icons.crew(0, true), '', 52)}</div><b>Kuchu Puchu</b><span class="rar">One pair per planet</span>${pairBtn}</div>`;
    }
    for (const i of known) {
      const c = COMPANIONS[i], mask = P.discovered[i];
      const first = VARIANTS.findIndex((v, k) => mask & (1 << k));
      const nLooks = VARIANTS.filter((v, k) => mask & (1 << k)).length;
      // Looks: a small model of each look. Found looks in color, the rest as shadows.
      const looks = VARIANTS.map((v, k) => {
        const got = mask & (1 << k);
        return `<span class="look ${got ? '' : 'off'}" title="${got ? v : '?'}">${this.model(() => this.h.icons.companion(i, got ? k : first), '', 26)}</span>`;
      }).join('');
      let btn;
      if (!P.unlocked[i]) btn = `<button class="btn gem" data-act="unlock" data-k="${i}" ${P.gems < S.companionUnlockCost(i) ? 'disabled' : ''}>${GEM_SVG}${S.companionUnlockCost(i)}</button>`;
      else if (L.deployed[i]) btn = '<button class="btn soft" disabled>On planet</button>';
      else btn = `<button class="btn" data-act="deploy" data-k="${i}" ${P.gems < S.companionDeployCost(i) ? 'disabled' : ''}>Bring ${GEM_SVG}${S.companionDeployCost(i)}</button>`;
      h += `<div class="card"><div class="model big">${this.model(() => this.h.icons.companion(i, first), companionIcon(i, 56), 64)}</div><b>${esc(c.name)}</b><span class="rar">${RARITY.names[c.rarity]} · ${nLooks} of 6 looks</span><div class="looks">${looks}</div>${btn}</div>`;
    }
    for (const i of unknown) h += `<div class="card unknown"><div class="model big shadow">${this.model(() => this.h.icons.companion(i, 0), '', 64)}</div><b>???</b><span class="rar">${RARITY.names[COMPANIONS[i].rarity]}</span></div>`;
    return h + '</div>';
  }

  // Block collection: a block joins when your own tap breaks one.
  blocksHTML(s) {
    const P = s.persist;
    const all = MATERIALS.filter((m) => !m.air && !m.core);
    const got = all.filter((m) => P.blocksFound[m.name]).sort((a, b) => (P.blocksFound[a.name] - P.blocksFound[b.name]) || a.name.localeCompare(b.name));
    const rest = all.filter((m) => !P.blocksFound[m.name]).sort((a, b) => a.name.localeCompare(b.name));
    let h = `<h3>${got.length} of ${all.length} collected · break one with a tap</h3><div class="grid blocks">`;
    for (const m of got) h += `<div class="card">${blockIcon(m.name, 52)}<b>${esc(cap(m.name))}</b></div>`;
    for (const m of rest) h += `<div class="card unknown">${blockIcon(m.name, 52, true)}<b>???</b></div>`;
    return h + '</div>';
  }

  settingsHTML(s) {
    const st = s.meta.settings;
    const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-act="set" data-k="${key}" data-v="${v}" class="${String(st[key]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const tog = (key) => `<button class="toggle ${st[key] ? 'on' : ''}" data-act="toggle" data-k="${key}" role="switch" aria-checked="${!!st[key]}"></button>`;
    const row = (name, ctl, sub = '') => `<div class="row"><div class="tx"><b>${name}</b>${sub ? `<span>${sub}</span>` : ''}</div>${ctl}</div>`;
    const pr = Math.min(100, S.progress(s) * 100);
    const eot = `<div class="eot"><div class="lbl"><b>End of Time</b><span>${this.pctText()}</span></div><div class="bar"><i style="width:${pr.toFixed(1)}%"></i><b></b></div><span>World ${s.world} · the next world opens at 90%</span></div>`;
    return eot
      + row('Ambient mode', '<button class="btn soft" data-act="set" data-k="ambientNow" data-v="1">Start</button>', 'A living wallpaper. Touch to return')
      + row('Sky', seg('sky', [['auto', 'Auto'], ['day', 'Day'], ['night', 'Night']]), 'Auto follows your clock')
      + row('Sound', tog('sound')) + row('Music', tog('music'))
      + row('Frame rate', seg('fps', [['30', '30'], ['60', '60'], ['0', 'Max']]), 'Max uses your screen rate')
      + row('Graphics', seg('gfx', [['low', 'Low'], ['mid', 'Mid'], ['high', 'High']]), 'High uses the full screen resolution')
      + row('Reduce motion', tog('reduceMotion')) + row('Haptics', tog('haptics'))
      + row('Text size', seg('textSize', [['1', 'A'], ['1.15', 'A+'], ['1.3', 'A++']]))
      + '<h3>Your stats</h3>' + this.statsHTML(s)
      + '<h3>Save</h3>'
      + row('Export', '<button class="btn soft" data-act="export">Copy</button>', 'Copies your save as text')
      + row('Import', '<button class="btn soft" data-act="import">Paste</button>', 'Loads a save from text')
      + row('New run', '<button class="btn soft" data-act="newrun">Start</button>', 'Starts again from world 1')
      + `<div class="empty" style="font-size:12px">Kyoob 1.1 · offline · no tracking</div>`;
  }

  statsHTML(s) {
    const P = s.persist, st = P.stats;
    const lvl = S.playerLevel(P.lifetimeGems);
    const a = ECONOMY.levelGems(lvl), b = ECONOMY.levelGems(lvl + 1);
    const fav = Object.entries(st.matBlocks).sort((x, y) => y[1] - x[1])[0];
    const scenes = Object.values(P.scenes).reduce((t, m) => t + popcount(m), 0);
    const hours = st.playSec / 3600;
    const stats = [
      [`Level ${lvl}`, `${fmt(P.lifetimeGems - a)} / ${fmt(b - a)} gems to next`],
      [fmt(st.blocks), 'Lifetime blocks'], [fmt(st.taps), 'Taps'], [fmt(st.shardsLife), 'Shards found'],
      [String(st.worlds), 'Worlds finished'], [fav ? cap(fav[0]) : '—', 'Favorite block'],
      [String(st.chests), 'Chests opened'], [String(st.guards), 'Guards stopped'], [String(st.caves), 'Caves found'],
      [String(st.cloudsPoofed || 0), 'Clouds poofed'], [`${scenes} / 25`, 'Rare scenes'],
      [hours < 1 ? `${Math.round(hours * 60)} min` : `${hours.toFixed(1)} h`, 'Time with Kyoob'],
      [`${Object.keys(P.keepsakes).length} / ${KEEPSAKES.length}`, 'Keepsakes'],
    ];
    return `<div class="stats">${stats.map(([v, l]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>`;
  }

  onSheetClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    this.h.press();
    const k = b.dataset.k;
    switch (b.dataset.act) {
      case 'place': this.h.placeMode('crew', Number(k)); break;
      case 'tool': this.h.buyTool(Number(b.dataset.c)); this.renderSheet(); break;
      case 'claim': { const r = this.h.claim(k); if (r && r.ok) this.flyGems(b, r.gems); this.renderSheet(); break; }
      case 'tab': this.tab = k; this.renderSheet(); this.$('sheetBody').scrollTop = 0; break;
      case 'unlock': this.h.unlock(Number(k)); this.renderSheet(); break;
      case 'deploy': this.h.placeMode('companion', Number(k)); break;
      case 'pair': this.h.placeMode('pair', 0); break;
      case 'set': this.h.setting(k, b.dataset.v); this.renderSheet(); break;
      case 'toggle': this.h.setting(k, !this.state.meta.settings[k]); this.renderSheet(); break;
      case 'export': this.h.exportSave(); break;
      case 'import': this.h.importSave(); break;
      case 'newrun': this.confirmNewRun(b); break;
    }
  }

  confirmNewRun(b) {
    if (b.dataset.armed) { this.h.newRun(); this.closeSheet(); return; }
    b.dataset.armed = '1';
    b.textContent = 'Tap again';
    setTimeout(() => { delete b.dataset.armed; b.textContent = 'Start'; }, 3000);
  }

  flyGems(from, n) {
    const a = from.getBoundingClientRect(), t = this.$('cGems').getBoundingClientRect();
    for (let i = 0; i < Math.min(8, 2 + Math.floor(n / 4)); i++) {
      const g = el('div', 'flygem', GEM_SVG);
      g.style.left = `${a.left + a.width / 2}px`; g.style.top = `${a.top + a.height / 2}px`;
      document.body.appendChild(g);
      requestAnimationFrame(() => { g.style.transitionDelay = `${i * 50}ms`; g.style.transform = `translate(${t.left - a.left - a.width / 2 + 8}px, ${t.top - a.top - a.height / 2 + 6}px) scale(0.7)`; g.style.opacity = '0.2'; });
      setTimeout(() => g.remove(), 900 + i * 50);
    }
    this.$('cGems').classList.add('bump');
    setTimeout(() => this.$('cGems').classList.remove('bump'), 700);
  }

  // A 3D model icon as an image. Falls back to the flat badge if rendering is not ready.
  model(fn, fallback = '', size = 44) {
    let url = null;
    try { url = this.h.icons ? fn() : null; } catch { url = null; }
    return url ? `<img src="${url}" width="${size}" height="${size}" alt="" draggable="false">` : fallback;
  }

  // ---------- World end ----------
  showWorldEnd() {
    const s = this.state, L = s.level;
    if (!L.endOffered) return;
    this.closeSheet();
    this.pick = L.rewardTaken ? L.offer.findIndex((r) => r.kind === L.rewardTaken.kind && (r.biome ?? r.type) === (L.rewardTaken.biome ?? L.rewardTaken.type)) : 0;
    this.renderModal();
    this.$('modal').hidden = false;
    this.h.sheetChanged(true);
  }

  renderModal() {
    const s = this.state, L = s.level;
    const taken = !!L.rewardTaken;
    const card = (r, i) => {
      let icon, title, sub;
      if (r.kind === 'convert') { icon = badge('gem', '#2bb866', 40); title = `Shards to gems: ${S.convertGems(s)}`; sub = `Trades half your shards (${fmt(s.persist.shards / 2)})`; }
      else if (r.kind === 'keepsake') { icon = badge('trophy', '#e8a03a', 40); title = KEEPSAKES[r.biome]; sub = 'A keepsake for your collection'; }
      else if (r.kind === 'quirk') { icon = crewIcon(r.type, 40); title = CREW_QUIRKS[r.type][r.quirk]; sub = `A new habit for ${CREW.types[r.type].name}`; }
      else { icon = badge('gem', '#2bb866', 40); title = `${r.gems} gems`; sub = 'A small gift'; }
      return `<button class="reward ${this.pick === i ? 'on' : ''}" data-act="pick" data-k="${i}" ${taken ? 'disabled' : ''}>${icon}<div><b>${esc(title)}</b><span>${esc(sub)}</span></div></button>`;
    };
    this.$('modalBox').innerHTML = `<h2>World ${s.world} complete</h2><p>${taken ? 'Reward taken. Ready when you are.' : 'Pick one reward.'} The rest of this planet stays behind.</p>
      <div class="rewards">${L.offer.map(card).join('')}</div>
      <div class="actions"><button class="btn soft" data-act="stay">Keep digging</button><button class="btn" data-act="go" id="goNext">${taken ? 'Next world' : 'Take and go'}</button></div>`;
  }

  onModalClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'pick') { this.pick = Number(b.dataset.k); this.renderModal(); }
    if (b.dataset.act === 'stay') this.hideModal();
    if (b.dataset.act === 'go') { this.h.takeAndGo(this.pick); this.hideModal(); }
  }
  hideModal() { this.$('modal').hidden = true; this.h.sheetChanged(false); }

  // ---------- Ambient ----------
  setAmbient(on) {
    document.body.classList.toggle('ambient', on);
    this.$('ambient').hidden = !on;
    if (on) this.closeSheet();
  }
  placeAmbient(topY, bottomY, worldLine = '') {
    const d = new Date();
    this.$('aClock').textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    this.$('aDate').textContent = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    this.$('aWorld').textContent = worldLine;
    const wrap = this.$('aClockWrap'), bar = this.$('ambient').querySelector('.bar');
    wrap.style.top = `${Math.max(24, topY - wrap.offsetHeight - 30)}px`;
    const by = Math.min(window.innerHeight - 60, bottomY + 30);
    bar.style.top = `${by}px`;
    this.$('aWorld').style.top = `${by + 16}px`;
  }

}

function popcount(m) { let c = 0; while (m) { c += m & 1; m >>>= 1; } return c; }
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

// Patch the children of `target` to match `html`. Same tag: keep the node, sync
// attributes and recurse. Text: update the value. Otherwise: replace the node.
export function morph(target, html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  patchChildren(target, tpl.content);
}
function patchChildren(a, b) {
  const an = [...a.childNodes], bn = [...b.childNodes];
  for (let i = 0; i < bn.length; i++) {
    const x = an[i], y = bn[i];
    if (!x) { a.appendChild(y); continue; }
    if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName) { a.replaceChild(y, x); continue; }
    if (x.nodeType === 3 || x.nodeType === 8) { if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue; continue; }
    for (const at of [...x.attributes]) if (!y.hasAttribute(at.name)) x.removeAttribute(at.name);
    for (const at of [...y.attributes]) if (x.getAttribute(at.name) !== at.value) x.setAttribute(at.name, at.value);
    if ('disabled' in x) x.disabled = y.hasAttribute('disabled');
    patchChildren(x, y);
  }
  for (let i = an.length - 1; i >= bn.length; i--) an[i].remove();
}
