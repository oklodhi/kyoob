// Kyoob: the interface. Plain DOM over the canvas. Short words, few panels.
import { Ticker } from './fly.js';
import * as S from './sim.js';
import * as C from './content.js';
import { CREW, TOOLS, POTIONS, RARITY, VARIANTS, RARE_EVENTS, ECONOMY, GAME } from './content.js';
import { COMPANIONS, MATERIALS, BIOMES, CREW_QUIRKS, KEEPSAKES, FAMILIES } from './data.js';
import * as Art from './art.js';
import { SHARD_SVG, GEM_SVG, BLOCK_SVG, GEAR_SVG } from './art.js';

// A toast's key (as showToast makes it).
const key0 = (title, sub, opts) => (opts && opts.key) || title + (sub || '');

// Q7: one word for the player's pointer. A mouse or trackpad (a fine pointer and no coarse one)
// clicks; touch taps. tapWord() is for text written here; say() changes the word in instruction
// text from elsewhere (achievement lines, main.js notices). Names never change ("Tap Dancer" is a
// pun): they are marked data-name.
export const clicks = () => typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches && !matchMedia('(pointer: coarse)').matches;
export function tapWord(lower = false) { const w = clicks() ? 'Click' : 'Tap'; return lower ? w.toLowerCase() : w; }
const CLICK_FORMS = { tap: 'click', taps: 'clicks', tapped: 'clicked', tapping: 'clicking' };
export function say(text) {
  if (!clicks()) return text;
  return String(text).replace(/\b(tap|taps|tapped|tapping)\b/gi, (w) => { const c = CLICK_FORMS[w.toLowerCase()]; return w[0] === 'T' ? c[0].toUpperCase() + c.slice(1) : c; });
}

// Icons are cached by their arguments. art.js gives each SVG a fresh gradient id, so without
// the cache every sheet redraw (every 500 ms) made new HTML and re-patched hundreds of icons.
const iconCache = new Map();
const cached = (fn, name) => (...a) => { const k = name + JSON.stringify(a); let v = iconCache.get(k); if (v === undefined) { v = fn(...a); iconCache.set(k, v); } return v; };
const badge = cached(Art.badge, 'b'), achievementIcon = cached(Art.achievementIcon, 'a'), crewIcon = cached(Art.crewIcon, 'c');
const companionIcon = cached(Art.companionIcon, 'p'), blockIcon = cached(Art.blockIcon, 'k');

export const full = (n) => Math.floor(n).toLocaleString('en-US');
// Q20: the version from package.json, put in by build.js (empty when run without the build).
const VERSION = typeof __VERSION__ !== 'undefined' ? __VERSION__ : '';
export const fmt = (n) => {
  n = Math.floor(n);
  if (n < 1000) return String(n);
  const u = ['K', 'M', 'B', 'T', 'Qa', 'Qi'];
  let i = -1;
  while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
  // Only trailing zeros after a decimal point go ("1.50K" -> "1.5K"); "500K" stays "500K".
  let t = n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2);
  // Rounding can reach the next unit (999999 -> "1000K"): step up ("1M").
  if (parseFloat(t) >= 1000 && i < u.length - 1) { i++; t = (parseFloat(t) / 1000).toFixed(2); }
  return (t.includes('.') ? t.replace(/\.?0+$/, '') : t) + u[i];
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const CLASS_NAMES = ['Shovel', 'Pick', 'Axe'];
const TOOL_GROUP = ['Soft', 'Rock', 'Wood'];
const TOOL_WORD = ['soil', 'rock', 'wood']; // plain word for "Dig N more ..." // block wallet group of each tool class (Blocks tab names)
const VARIANT_DOT = ['#d8d0c8', '#8a7a6a', '#a8d8ff', '#ff9a5a', '#ffd45a', '#6a5a8a'];
// UI timing. Local numbers (not game balance): how long the chest reward card stays.
const REWARD_CARD_MS = 2600;
const BANNER_MS = 1800; // the new world banner
// Toasts on screen at once, and how many important ones wait (in ambient mode or when full).
const TOAST_MAX = 4, STICKY_MAX = 3, MISSED_MAX = 12, TOAST_QUEUE_MAX = 6, TOAST_MS = 2800, TOAST_GAP_MS = 650;
// Companion buffs: the cap per type in percent, from content.js BUFFS (fallback 50).
const BUFF_CAP_PCT = C.BUFFS && C.BUFFS.capPerType ? Math.round(C.BUFFS.capPerType * 100) : 50;
const BUFF_NAME = C.BUFFS && C.BUFFS.names ? Object.fromEntries(Object.entries(C.BUFFS.names).map(([k, v]) => [k, v.toLowerCase()])) : { hitSpeed: 'hit speed', hitPower: 'hit power', shards: 'shard gain' };
// A companion's buff as { type, pct }. data.js may hold { type, pct } or [type, pct].
const buffOf = (c) => { const b = c && c.buff; if (!b) return null; return Array.isArray(b) ? { type: b[0], pct: b[1] } : b; };
const buffText = (b) => b ? `+${b.pct}% ${BUFF_NAME[b.type] || b.type}` : '';
// Buffs reach crew within a radius (design-r7 item 6): companions 8 blocks, the pair 10.
const BUFF_R = (C.BUFFS && C.BUFFS.radius) || 8, PAIR_R = (C.BUFFS && C.BUFFS.pairRadius) || 10;
const reach = (r) => ` · crew within ${r} blocks`;
const WALK = `Crew near it walk ×${(C.BUFFS && C.BUFFS.walkMult) || 1.5}`;
// What each potion does, in a few words. content.js POTIONS.kinds[i].desc wins when present.
const POTION_DESC = { haste: 'crew hits faster', might: 'crew hits harder', fortune: 'more shards', zoom: 'crew run faster' };
const POTION_COLOR = { haste: '#ffb02a', might: '#e8463c', fortune: '#b07aff', zoom: '#3ac8e8' };
const potionDesc = (k) => (k && k.desc) || POTION_DESC[k && k.id] || '';
const lowFirst = (t) => t ? t.charAt(0).toLowerCase() + t.slice(1) : t;
// A small potion bottle in one color.
const potionSVG = (c = '#ff6fa8', size = 16) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><rect x="9" y="2" width="6" height="3" rx="1" fill="#c8883a"/><path d="M10 5h4v4l4.5 6.5A4.5 4.5 0 0 1 14.8 22H9.2a4.5 4.5 0 0 1-3.7-6.5L10 9Z" fill="#ffffff" fill-opacity="0.85"/><path d="M6.4 15h11.2l.3.5A3.6 3.6 0 0 1 14.8 21H9.2a3.6 3.6 0 0 1-3.1-5.5Z" fill="${c}"/><circle cx="10.5" cy="17.5" r="1.1" fill="#fff" fill-opacity="0.8"/></svg>`;
// iOS share icon (a box with an arrow up) and the Add to Home Screen icon (a box with a plus).
const SHARE_SVG = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#2f7bf6" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 8.5H7a2 2 0 0 0-2 2V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8.5a2 2 0 0 0-2-2h-1.5"/><path d="M12 14V3M8.5 6.5 12 3l3.5 3.5"/></svg>`;
const ADDHOME_SVG = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/></svg>`;

// iPhone or iPad in a browser tab, not the home screen app. ?install=1 forces it for tests.
export function wantsInstallPrompt() {
  try { if (new URLSearchParams(location.search).get('install') === '1') return true; } catch { /* no location */ }
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const app = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches;
  const otherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
  return ios && !otherBrowser && !app;
}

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
      <div id="rareGlow" aria-hidden="true"></div>
      <div id="skyFlash" aria-hidden="true"></div>
      <div id="boltChip" aria-hidden="true"></div>
      <div id="toasts" aria-live="polite"></div>
      <div id="effects"></div>
      <div id="placing" class="glass" hidden><span id="placeText"></span><div id="placeN" class="seg" role="group" aria-label="How many to place" hidden>${[1, 5, 10].map((n) => `<button data-n="${n}" aria-pressed="false"><span class="pn">×${n}</span><span class="pneed" hidden></span></button>`).join('')}</div><button id="placeCancel">Done</button></div>
      <nav id="dock" class="glass">
        <div class="dprog" aria-label="World progress"><i><b id="dBar"></b><u style="left:${GAME.gate * 100}%"></u></i><span id="dPct">0%</span><em id="dGoal" hidden></em></div>
        <button id="dCrew">${badge('crew', '#4a8ef0', 26)}<span>Crew</span></button>
        <button id="dTools">${badge('pick', '#8f949c', 26, { tier: 2 })}<span>Tools</span></button>
        <button id="dDisc">${badge('spark', '#ffb02a', 26)}<span>Discovery</span></button>
        <button id="dNext" class="locked" aria-disabled="true">${badge('globe', '#8a7aff', 26)}<span>Next world</span></button>
      </nav>
      <section id="sheet" class="glass" hidden role="dialog" aria-modal="false"><header><h2 id="sheetTitle"></h2><button class="close" id="sheetClose" aria-label="Close">✕</button></header><div class="body" id="sheetBody"></div></section>
      <div id="modal" hidden><div class="box glass" id="modalBox"></div></div>
      <div id="hint" class="glass" hidden>${tapWord()} blocks to dig. Open Crew to add helpers.</div>
      <div id="banner" hidden aria-live="polite"></div>
      <div id="reward" class="glass" hidden role="status" aria-live="polite"></div>
      <div id="ambient" hidden><div class="vignette"></div><div class="clockwrap" id="aClockWrap"><div class="clock" id="aClock"></div><div class="date" id="aDate"></div></div><div class="afoot"><div class="bar"><i id="aBar"></i></div><div class="aworld"><span id="aWorld"></span><span id="aPct"></span></div></div></div>`);
    const $ = (id) => document.getElementById(id);
    this.$ = $;
    $('gear').onclick = () => this.toggleSheet('settings');
    $('dCrew').onclick = () => this.toggleSheet('crew');
    $('dTools').onclick = () => this.toggleSheet('tools');
    $('dDisc').onclick = () => this.toggleSheet('disc');
    $('dNext').onclick = (e) => {
      if (this.state && this.state.level.endOffered) this.showWorldEnd();
      else this.bubble(e.currentTarget, `Opens at 90% dug · now ${this.pctText()}`);
    };
    $('sheetClose').onclick = () => this.closeSheet();
    $('placeCancel').onclick = () => this.h.cancelPlace();
    $('placeN').onclick = (e) => { const b = e.target.closest('button[data-n]'); if (b && !b.disabled) { this.h.press(); this.h.placeSize(Number(b.dataset.n)); } };
    // Each counter shows at most 3 digits. A tap shows what it is and the full number.
    const value = { cBlocks: () => this.state.persist.stats.blocks, cShards: () => this.state.persist.shards, cGems: () => this.state.persist.gems };
    for (const id of ['cBlocks', 'cShards', 'cGems']) {
      $(id).onclick = (e) => { this.h.press(); this.bubble(e.currentTarget, `${e.currentTarget.dataset.what} · ${full(value[id]())}`); };
      // Mouse: the same bubble on hover, without a sound.
      $(id).addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && this.state) this.bubble(e.currentTarget, `${e.currentTarget.dataset.what} · ${full(value[id]())}`); });
      $(id).addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') document.querySelectorAll('.bubble').forEach((b) => b.remove()); });
    }
    // Every button press gets a sound. The CSS gives each a press animation.
    document.body.addEventListener('pointerdown', (e) => { if (e.target.closest('button') && !e.target.closest('#sheetBody,#modalBox')) this.h.press(); }, true);
    $('sheetBody').addEventListener('click', (e) => this.onSheetClick(e));
    $('modalBox').addEventListener('click', (e) => this.onModalClick(e));
    // Q4: a new viewport moves the sheet and the prompt; toasts refit to stay clear of them.
    const refit = () => requestAnimationFrame(() => this.fitToasts());
    window.addEventListener('resize', refit);
    window.addEventListener('orientationchange', refit);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', refit);
    // The install prompt also closes with a tap outside its box.
    $('modal').addEventListener('click', (e) => { if (e.target.id === 'modal' && this.modalKind === 'install') this.hideModal(); });
    $('reward').addEventListener('click', () => this.nextReward());
    // First-launch hint: the first tap anywhere puts it away for good (persist.hintShown).
    document.addEventListener('pointerdown', () => { if (!this.$('hint').hidden) this.hideHint(); }, true);
    this.rewards = [];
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

  // A short note at the top. opts.important: never pushed out; waits while ambient mode is on.
  // Toasts that arrive together are spaced out; a burst of more than 3 ends in one "more" note.
  toast(title, sub = '', icon = '', opts = {}) {
    if (this.arrival) {
      // Q13: after time away that crossed a world, Welcome back shows first, and alone; the banner
      // waits for it to leave (worldBanner, dropToast).
      if (opts && opts.lead && this.arrival.waitLead && !this.arrival.lead) { this.arrival.lead = key0(title, sub, opts); this.showToast(title, sub, icon, opts); return; }
      this.arrival.held.push([title, sub, icon, opts]); return; // Q12: the new-world banner shows alone first
    }
    if (document.body.classList.contains('ambient')) return this.showToast(title, sub, icon, opts); // kept or dropped there
    // A located notice (sticky: a rare scene, a chest, a cave) shows now: it never waits behind the
    // spacing of other toasts, which could hold it for many seconds (X2: a rare scene's Watch came
    // 7 s late behind a chest notice, a level-up and the pair's name toasts).
    if (opts && opts.sticky) return this.showToast(title, sub, icon, opts);
    const now = performance.now();
    this.burst = this.burst || [];
    if (this.burstTimer || now - (this.lastToastAt || 0) < TOAST_GAP_MS) {
      if (this.burst.length < 2 || (opts && opts.important)) this.burst.push([title, sub, icon, opts]);
      else { this.burstMore = (this.burstMore || 0) + 1; if (opts && opts.arrive === 'ach') this.burstMoreAch = (this.burstMoreAch || 0) + 1; }
      if (!this.burstTimer) this.burstTimer = setTimeout(() => this.drainBurst(), TOAST_GAP_MS);
      return;
    }
    this.lastToastAt = now;
    this.showToast(title, sub, icon, opts);
  }
  drainBurst() {
    this.burstTimer = null;
    const next = this.burst.shift();
    if (next) { this.lastToastAt = performance.now(); this.showToast(...next); }
    else if (this.burstMore) { const n = this.burstMore; this.burstMore = 0; this.burstMoreAch = 0; this.lastToastAt = performance.now(); this.showToast(n > 9 ? 'And more' : `And ${n} more`, 'See Discovery'); }
    if (this.burst.length || this.burstMore) this.burstTimer = setTimeout(() => this.drainBurst(), TOAST_GAP_MS);
  }
  showToast(title, sub = '', icon = '', opts = {}) {
    const important = !!(opts && opts.important);
    const box = this.$('toasts');
    const key = (opts && opts.key) || title + sub;
    if ([...box.children].some((c) => c.dataset.key === key || (c._members && c._members.some((m) => m.key === key)))) return; // no repeats on screen
    this.toastQ = this.toastQ || [];
    if (document.body.classList.contains('ambient')) {
      // Hidden now: keep the important ones for when the player is back.
      if (important && !this.toastQ.some((q) => q.key === key)) { this.toastQ.push({ title, sub, icon, key, opts }); if (this.toastQ.length > TOAST_QUEUE_MAX) this.toastQ.shift(); }
      return;
    }
    // Q4: a located notice of a kind already on screen (opts.group: chest, cave) joins that card
    // ("3 chests waiting") instead of taking a new place.
    if (opts.sticky && opts.group) {
      const g = [...box.children].find((c) => c._members && c._group === opts.group && !c.classList.contains('out'));
      if (g) { g._members.push({ title, sub, icon, key, opts }); this.groupRender(g); this.fitToasts(); return; }
    }
    if (opts.sticky) {
      // At most STICKY_MAX located notices stay; a newer one moves the oldest to the Discovery
      // Waiting tab, so it is not lost (design-r7 item 9).
      const st = [...box.children].filter((c) => c.dataset.sticky && !c.classList.contains('out'));
      for (const c of st.slice(0, Math.max(0, st.length - STICKY_MAX + 1))) { this.keepMissed(c); this.dropToast(c); }
    }
    if ([...box.children].filter((c) => !c.classList.contains('out')).length >= TOAST_MAX) {
      const plain = [...box.children].find((c) => !c.dataset.imp && !c.classList.contains('out'));
      // A located notice takes the place of an important plain toast if it must; that one waits
      // (first in line) instead of the notice, so neither is lost.
      const imp = !plain && opts.sticky && [...box.children].find((c) => !c.dataset.sticky && !c.classList.contains('out'));
      if (plain) plain.remove();
      else if (imp) { if (imp._toast) this.toastQ.unshift(imp._toast); imp.remove(); }
      else if (important) { this.toastQ.push({ title, sub, icon, key, opts }); if (this.toastQ.length > TOAST_QUEUE_MAX) this.toastQ.shift(); return; }
      else return;
    }
    const own = opts;
    if (opts.sticky && opts.group) opts = { ...opts, onTap: () => this.groupTap(t) }; // the card goes to its first member
    const t = el('div', `toast glass${important ? ' imp' : ''}`, `${icon}<div>${opts.name ? `<span data-name>${esc(title)}</span>` : esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>`);
    t.dataset.key = key;
    if (opts.sticky && opts.group) { t._group = opts.group; t._members = [{ title, sub, icon, key, opts: own }]; t.dataset.keys = key; }
    if (important) { t.dataset.imp = '1'; t._toast = { title, sub, icon, key, opts: own }; }
    if (opts.sticky) {
      // A located notice: stays until tapped (which goes there) or closed with its x.
      t.dataset.sticky = '1'; t.classList.add('sticky');
      t._notice = { title, sub, icon, key, opts: own };
      if (opts.action && opts.onTap) {
        // A named action (rare scenes: "Watch") is a real button; Enter and Space work on it.
        const a = el('button', 'toastGo', esc(opts.action));
        a.addEventListener('click', (e) => { e.stopPropagation(); if (t.classList.contains('out') || t._ended) return; opts.onTap(); this.dropToast(t); });
        t.appendChild(a);
      }
      const x = el('button', 'toastX', '×');
      x.setAttribute('aria-label', 'Close');
      x.addEventListener('click', (e) => { e.stopPropagation(); this.dropToast(t); });
      t.appendChild(x);
    }
    if (opts.onTap) {
      t.classList.add('tap');
      if (!opts.action) { t.setAttribute('role', 'button'); t.tabIndex = 0; } // with an action button, that button is the control
      const go = (e) => { e.stopPropagation(); if (t.classList.contains('out') || t._ended) return; opts.onTap(); if (opts.sticky && !(t._members && t._members.length)) this.dropToast(t); };
      t.addEventListener('click', go);
      t.addEventListener('keydown', (e) => { if (e.target !== t) return; /* Enter on the x closes */ if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); } });
    }
    box.appendChild(t);
    if (!opts.sticky) this.armToast(t, opts.onTap ? TOAST_MS + 3200 : important ? TOAST_MS + 800 : TOAST_MS); // a tappable one stays long enough to reach
    this.fitToasts(); // after the timer starts, so a toast tucked at once has it paused
  }
  // A toast's own timer. fitToasts pauses it while an important toast is tucked away (no room above
  // an open sheet or prompt) and runs the rest once it shows again, so it is never missed.
  armToast(t, ms) {
    clearTimeout(t._timer);
    t._left = ms; t._from = performance.now();
    t._timer = setTimeout(() => { t._timer = null; this.dropToast(t); }, ms);
  }
  pauseToast(t) {
    if (!t._timer) return;
    clearTimeout(t._timer); t._timer = null;
    t._left = Math.max(0, t._left - (performance.now() - t._from));
  }
  // A new world: located notices point at the old planet's caves and chests, so they go.
  clearStickyToasts() {
    if (this.arrival) this.arrival.held = this.arrival.held.filter((h) => !(h[3] && h[3].sticky)); // the old planet's places
    for (const c of [...this.$('toasts').children]) if (c.dataset.sticky) c.remove();
    if (this.toastQ) this.toastQ = this.toastQ.filter((q) => !(q.opts && q.opts.sticky));
    this.missed = [];
  }
  // A located notice pushed off the screen: keep it in Discovery, newest first. A grouped card
  // keeps each of its members (each goes to its own place).
  keepMissed(t) {
    if (t._ended) return; // an ended scene has nothing left to go to
    const list = t._members ? this.liveMembers(t) : t._notice ? [t._notice] : [];
    for (const n of list) {
      this.missed = (this.missed || []).filter((m) => m.key !== n.key);
      this.missed.unshift(n);
    }
    if (this.missed && this.missed.length > MISSED_MAX) this.missed.length = MISSED_MAX;
    if (list.length && this.sheet === 'disc') this.renderSheet();
  }
  // Q4 grouped notices. Members are in the order found; a tap goes to the oldest one still
  // there (a chest opened another way leaves: opts.alive), then the count goes down.
  liveMembers(t) { return t._members.filter((m) => !m.opts.alive || m.opts.alive()); }
  groupTap(t) {
    t._members = this.liveMembers(t);
    const m = t._members.shift();
    if (m) m.opts.onTap();
    if (t._members.length) this.groupRender(t);
  }
  groupRender(t) {
    const ms = t._members, n = ms.length, m = ms[0];
    if (!m) return;
    const title = n > 1 && m.opts.groupTitle ? m.opts.groupTitle(n) : m.title;
    const sub = n > 1 ? `${tapWord()} to go to the first one` : m.sub;
    const box = t.querySelector(':scope > div');
    if (box) box.innerHTML = `${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
    t.dataset.key = m.key;
    t.dataset.keys = ms.map((x) => x.key).join(' ');
    t.dataset.count = String(n);
    t._notice = m;
  }
  // Drop members that are gone (an opened chest); a card with none left goes. Called by update().
  pruneGroups() {
    for (const t of this.$('toasts').children) {
      if (!t._members || t.classList.contains('out')) continue;
      const live = this.liveMembers(t);
      if (live.length === t._members.length) continue;
      t._members = live;
      if (live.length) this.groupRender(t); else this.dropToast(t);
    }
  }
  // Q4: notices never cover an open sheet or the world-end prompt. Located notices hide while one
  // is open (CSS: body.sheet-open / body.modal-open) and come back after; plain toasts show only
  // while they fit above the sheet or the prompt's box; the rest are tucked away and show again if
  // room comes back before their time runs out.
  fitToasts() {
    const box = this.$('toasts');
    const kids = [...box.children];
    const was = new Set(kids.filter((c) => c.classList.contains('tuck')));
    for (const c of kids) c.classList.remove('tuck');
    let limit = Infinity;
    if (this.sheet) limit = Math.min(limit, this.$('sheet').offsetTop);
    if (!this.$('modal').hidden) limit = Math.min(limit, this.$('modalBox').offsetTop);
    let over = false;
    if (limit !== Infinity) {
      const top = box.getBoundingClientRect().top + 8; // and 8 px clear of the layer below
      for (const c of kids) {
        if (c.offsetParent === null) continue; // hidden (a located notice while a layer is open)
        if (!over && top + c.offsetTop + c.offsetHeight > limit) over = true;
        if (over) c.classList.add('tuck');
      }
    }
    // Important toasts: the timer waits while tucked, and runs again (at least 1.5 s) once shown.
    for (const c of kids) {
      if (!c.dataset.imp || c.dataset.sticky || c.classList.contains('out')) continue;
      const tucked = c.classList.contains('tuck');
      if (tucked) this.pauseToast(c);
      else if (was.has(c) && !c._timer) this.armToast(c, Math.max(1500, c._left || 0));
    }
  }
  missedHTML() {
    if (!this.missed || !this.missed.length) return '';
    return `<p class="lead">Notices that left the screen. ${tapWord()} to go there.</p><div class="missed">${this.missed.map((m, i) => `<div class="row missedRow"><div class="ic">${m.icon || ''}</div><div class="tx"><b>${esc(m.title)}</b>${m.sub ? `<span>${esc(m.sub)}</span>` : ''}</div>${m.opts.onTap ? `<button class="btn" data-act="missed" data-k="${i}">${esc(m.opts.action || 'Go')}</button>` : ''}</div>`).join('')}</div>`;
  }
  // A rare scene ended: its notice says so and loses Watch (the x still closes it); one waiting
  // in Discovery or in a queue expires or changes the same way. Nothing points at an empty spot.
  endNotice(fx) {
    const ENDED = 'Scene ended';
    const plain = (opts) => { const o = { ...opts }; delete o.action; delete o.onTap; delete o.fx; return o; };
    for (const t of this.$('toasts').children) {
      if (!t._notice || t._notice.opts.fx !== fx) continue;
      t._ended = true;
      t.classList.add('ended'); // stays a touch target, so a tap on it never falls through to the planet
      t.querySelector('.toastGo')?.remove();
      const box = t.querySelector('div');
      let small = box && box.querySelector('small');
      if (box && !small) { small = document.createElement('small'); box.appendChild(small); }
      if (small) small.textContent = ENDED;
      t._notice = { ...t._notice, sub: ENDED, opts: plain(t._notice.opts) };
    }
    if (this.toastQ) for (const q of this.toastQ) if (q.opts && q.opts.fx === fx) { q.sub = ENDED; q.opts = plain(q.opts); }
    if (this.burst) for (const b of this.burst) if (b[3] && b[3].fx === fx) { b[1] = ENDED; b[3] = plain(b[3]); }
    const n = this.missed ? this.missed.length : 0;
    if (n) { this.missed = this.missed.filter((m) => m.opts.fx !== fx); if (this.missed.length !== n && this.sheet === 'disc') this.renderSheet(); }
  }
  // A rare scene: a 2 s gold glow pulses at the screen edges. None with reduce motion.
  rarePulse() {
    const g = this.$('rareGlow');
    if (!g || document.body.classList.contains('reduce-motion')) return;
    g.classList.remove('pulse');
    void g.offsetWidth; // restart the animation
    g.classList.add('pulse');
    clearTimeout(this.glowTimer);
    this.glowTimer = setTimeout(() => g.classList.remove('pulse'), 2200);
  }
  // W3 lightning: a short white sky flash over the planet (none with reduce motion; the caller skips it).
  skyFlash() {
    const g = this.$('skyFlash');
    if (!g) return false;
    g.classList.remove('on');
    void g.offsetWidth; // restart the animation
    g.classList.add('on');
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => g.classList.remove('on'), 300);
    return true;
  }
  // W3 lightning: a tiny "+N shards" chip at the strike (screen x, y). One element, reused.
  boltChip(x, y, shards) {
    const c = this.$('boltChip');
    if (!c) return false;
    c.textContent = `+${fmt(shards)} shards`;
    c.style.left = `${Math.round(x)}px`; c.style.top = `${Math.round(y)}px`;
    c.classList.remove('on');
    void c.offsetWidth;
    c.classList.add('on');
    clearTimeout(this.chipTimer);
    this.chipTimer = setTimeout(() => c.classList.remove('on'), 1500);
    return true;
  }
  dropToast(t) {
    if (t.classList.contains('out')) return;
    t.classList.add('out');
    setTimeout(() => { t.remove(); if (this.arrival && this.arrival.lead && t.dataset.key === this.arrival.lead) this.leadDone(); this.fitToasts(); this.flushToasts(); }, 320);
  }
  // Show waiting important toasts, one at a time.
  flushToasts() {
    if (!this.toastQ || !this.toastQ.length || document.body.classList.contains('ambient')) return;
    if (this.$('toasts').children.length >= TOAST_MAX) return;
    const q = this.toastQ.shift();
    this.showToast(q.title, q.sub, q.icon, { ...q.opts, important: true });
    if (this.toastQ.length) setTimeout(() => this.flushToasts(), 450);
  }

  // ---------- HUD ----------
  update(state) {
    this.state = state;
    this.pruneGroups();
    // A new world: a short banner in the middle. A new run (world 1) or a loaded save shows none.
    if (this.shownWorld != null && state.world > this.shownWorld && state._w) this.worldBanner(state.world, FAMILIES[state._w.family] && FAMILIES[state._w.family].name);
    this.shownWorld = state.world;
    const L = state.level, P = state.persist;
    const pr = S.shownProgress(state);
    // Dock header: the real world progress, the same number and bar width as Settings and ambient
    // mode. The next world opens at the 90% mark; the line glows from there.
    // Q14: under 1% the number has two decimals and a near goal sits beside it.
    const gt = this.pctText(), bw = this.barWidth();
    if (this.$('dPct').textContent !== gt) { this.$('dPct').textContent = gt; this.$('aPct').textContent = gt; this.$('dock').classList.toggle('ready', pr >= GAME.gate); }
    if (this.$('dBar').style.width !== bw) { this.$('dBar').style.width = bw; this.$('aBar').style.width = bw; }
    const goal = pr < 0.01 ? this.nearGoal(state) : '';
    if (this.goalHTML !== goal) { this.goalHTML = goal; const g = this.$('dGoal'); g.innerHTML = goal; g.hidden = !goal; }
    // Tools: a dot when an upgrade can be bought now.
    const canTool = this.toolAffordable(state);
    const dt = this.$('dTools');
    if (dt.dataset.can !== String(canTool)) { dt.dataset.can = String(canTool); dt.querySelector('.dockdot')?.remove(); if (canTool) dt.insertAdjacentHTML('beforeend', '<i class="dockdot dot" aria-label="Upgrade ready"></i>'); }
    this.$('cShards').lastChild.textContent = fmt(P.shards);
    this.$('cGems').lastChild.textContent = fmt(P.gems);
    this.$('cBlocks').lastChild.textContent = fmt(P.stats.blocks);
    // A short animation on each counter when its value goes up.
    if (!this.tick) this.tick = { b: new Ticker(this.$('cBlocks'), 'tick-block', 300), g: new Ticker(this.$('cGems'), 'tick-gem', 500), s: new Ticker(this.$('cShards'), 'tick-shard', 350) };
    this.tick.b.set(P.stats.blocks); this.tick.g.set(P.gems); this.tick.s.set(P.shards);
    const c = this.counts(state), total = c.ach + c.comp + c.blocks + (this.missed ? this.missed.length : 0);
    const dd = this.$('dDisc');
    if (dd.dataset.n !== String(total)) { dd.dataset.n = String(total); dd.querySelector('.dockdot')?.remove(); if (total) dd.insertAdjacentHTML('beforeend', `<i class="dockdot">${total > 9 ? '9+' : total}</i>`); }
    const ready = L.endOffered;
    const nx = this.$('dNext');
    if (nx.classList.contains('next') !== ready) { nx.classList.toggle('next', ready); nx.classList.toggle('locked', !ready); nx.setAttribute('aria-disabled', String(!ready)); }
    const fx = this.$('effects');
    // Potion pills: icon, name, what it does, seconds left. "Haste · crew hits faster · 12s"
    const html = L.potions.map((p) => {
      const k = POTIONS.kinds.find((x) => x.id === p.kind) || { id: p.kind, name: cap(String(p.kind)) };
      const d = potionDesc(k);
      return `<div class="pill glass" data-k="${esc(k.id)}">${potionSVG(POTION_COLOR[k.id])}<b>${esc(k.name)}</b>${d ? `<span>· ${esc(lowFirst(d))}</span>` : ''}<em>· ${Math.ceil(p.left)}s</em></div>`;
    }).join('');
    if (this.lastFx !== html) { morph(fx, html); this.lastFx = html; }
    if (this.sheet && performance.now() - (this.lastSheetDraw || 0) > 500) this.renderSheet();
    // First-launch hint, once per save. A save that has dug already never shows it.
    if (!P.hintShown) {
      if (P.stats.taps > 0) P.hintShown = 1;
      else if (this.$('hint').hidden && this.$('modal').hidden && !document.body.classList.contains('ambient')) this.$('hint').hidden = false;
    }
    // Install prompt: once per page load, after the first frame, not in ambient mode.
    if (!this.installChecked && !document.body.classList.contains('ambient') && this.$('modal').hidden) {
      this.installChecked = true;
      if (wantsInstallPrompt()) requestAnimationFrame(() => this.showInstall());
    }
  }

  // Q13: achievement toasts not shown yet (spaced out, queued, held for a banner) leave; the
  // Welcome back summary counts them. Returns how many.
  takeWaitingAchievements() {
    const isAch = (o) => !!(o && o.arrive === 'ach');
    let n = 0;
    if (this.burst) { const k = this.burst.length; this.burst = this.burst.filter((b) => !isAch(b[3])); n += k - this.burst.length; }
    if (this.burstMoreAch) { n += this.burstMoreAch; this.burstMore = Math.max(0, (this.burstMore || 0) - this.burstMoreAch); this.burstMoreAch = 0; } // counted in an "And N more" note
    if (this.toastQ) { const k = this.toastQ.length; this.toastQ = this.toastQ.filter((q) => !isAch(q.opts)); n += k - this.toastQ.length; }
    if (this.arrival) { const k = this.arrival.held.length; this.arrival.held = this.arrival.held.filter((h) => !isAch(h[3])); n += k - this.arrival.held.length; }
    return n;
  }
  // Q13: the catch-up progress line, in the toast column but not a toast (null removes it).
  catchNote(text) {
    let el = this.$('toasts').querySelector('.catchnote');
    if (!text) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.className = 'catchnote glass'; el.setAttribute('role', 'status'); this.$('toasts').prepend(el); }
    el.textContent = text;
  }
  // Q12: arriving on a new world. The banner shows alone for BANNER_MS; notices that come meanwhile
  // wait. Then one card sums them up ("Arrived: 3 achievements, 1 chest · Level 4"); located
  // notices (chests: one Q4 card) and anything else follow in order. Nothing is dropped but the
  // achievement and level toasts the card names (the achievements wait in Discovery).
  // waitLead: a Welcome back summary comes in this drain or when the catch-up ends: it goes first.
  beginArrival(waitLead = false) {
    if (this.arrival) { if (waitLead) this.arrival.waitLead = true; return; }
    this.arrival = { held: [], waitLead };
    clearTimeout(this.arrivalTimer);
    this.arrivalTimer = setTimeout(() => this.endArrival(), BANNER_MS); // worldBanner restarts it when the banner shows
  }
  catchUpDone() { if (this.arrival && this.arrival.waitLead && !this.arrival.lead) this.leadDone(); }
  // Q13: Welcome back left (or none came): now the banner, then the arrival card (Q12).
  leadDone() {
    const a = this.arrival;
    if (!a || !a.waitLead || a.leadDone) return;
    a.leadDone = true;
    if (a.banner) this.worldBanner(...a.banner);
    else { clearTimeout(this.arrivalTimer); this.arrivalTimer = setTimeout(() => this.endArrival(), BANNER_MS); }
  }
  endArrival() {
    const a = this.arrival;
    this.arrival = null;
    if (!a) return;
    const ach = a.held.filter((h) => h[3] && h[3].arrive === 'ach').length;
    const chests = a.held.filter((h) => h[3] && h[3].arrive === 'chest').length;
    const levels = a.held.filter((h) => h[3] && h[3].arrive === 'level').map((h) => h[3].level);
    const froms = a.held.filter((h) => h[3] && h[3].arrive === 'level').map((h) => h[3].from ?? h[3].level - 1);
    const parts = [ach && `${ach} achievement${ach > 1 ? 's' : ''}`, chests && `${chests} chest${chests > 1 ? 's' : ''}`].filter(Boolean);
    const level = levels.length ? Math.max(...levels) : 0;
    const summed = parts.length > 0;
    for (const h of a.held) if (h[3] && h[3].lead) this.toast(...h); // Q13: Welcome back comes first
    if (summed) this.toast(`Arrived: ${parts.join(', ')}${level ? this.levelShort(Math.min(...froms), level) : ''}`, ach ? 'See Discovery' : '', badge('globe', '#4a8ef0', 32), { important: true });
    for (const h of a.held) {
      const k = h[3] && h[3].arrive;
      if ((h[3] && h[3].lead) || (summed && (k === 'ach' || k === 'level'))) continue;
      this.toast(...h);
    }
  }
  worldBanner(n, name = '') {
    // Q13: Welcome back is up (or still to come from the catch-up): the banner comes after it.
    if (this.arrival && this.arrival.waitLead && !this.arrival.leadDone) { this.arrival.banner = [n, name]; clearTimeout(this.arrivalTimer); return; }
    const b = this.$('banner');
    b.innerHTML = `<b>World ${n}</b>${name ? `<span>${esc(name)}</span>` : ''}`;
    b.hidden = false; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
    // Q12: the notices wait as long as the banner shows, counted from now: building the new planet
    // (before this, in the same drain) can take a while on a slow device.
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => { b.hidden = true; }, BANNER_MS);
    // (set after the banner's own timer, so at the same moment the banner goes first)
    if (this.arrival) { clearTimeout(this.arrivalTimer); this.arrivalTimer = setTimeout(() => this.endArrival(), BANNER_MS); }
  }
  // Q19: what a level-up gives, in words (sim.levelRewards: the level achievements; a level gives
  // no other reward). levelSub: the toast line. levelShort: " · Level N" plus what it opened, for
  // the one-line summaries (Claim all, the arrival card).
  levelSub(from, to) {
    const r = S.levelRewards(from ?? to - 1, to);
    if (r.got.length) return `Opens ${r.got.map((g) => `${g.name} · 💎${g.gems}`).join(', ')} in Discovery`;
    return r.next ? `Next: ${r.next.name} at level ${r.next.at} · 💎${r.next.gems}` : 'Every level achievement opened';
  }
  levelShort(from, to) {
    const r = S.levelRewards(from ?? to - 1, to);
    return ` · Level ${to}${r.got.length ? `: ${r.got.map((g) => g.name).join(', ')}` : ''}`;
  }
  hideHint() { this.$('hint').hidden = true; if (this.state) this.state.persist.hintShown = 1; }

  // One progress number for the dock, Settings, ambient mode and the Next bubble (Q14: two
  // decimals under 1%), and one bar width for every progress bar.
  pctText() { const p = S.shownProgress(this.state) * 100; return `${p.toFixed(p < 1 ? 2 : p < 10 ? 1 : 0)}%`; }
  barWidth() { return `${Math.min(100, S.shownProgress(this.state) * 100).toFixed(2)}%`; }
  // Q14: the nearest goal not yet in reach: the next crew type the player does not have yet
  // (shards), or the next tool tier (gems and blocks). Nearest = the larger share of its price.
  nearGoal(s) {
    if (!s._w) return '';
    const L = s.level, P = s.persist;
    let best = null;
    const k = CREW.types.findIndex((c, i) => !L.bought[i] && S.crewCost(s, i) > P.shards);
    if (k >= 0) { const cost = S.crewCost(s, k); best = { f: P.shards / cost, html: `next crew type at ${SHARD_SVG}${fmt(cost)}` }; }
    const max = TOOLS.maxTier(s._w.family);
    TOOLS.classes.forEach((c, ci) => {
      if (L.tools[ci] + 1 > max) return;
      const cost = S.toolCost(s, ci);
      const f = Math.min(cost.gems ? P.gems / cost.gems : 1, cost.blocks ? S.groupBalance(s, ci) / cost.blocks : 1);
      if (f < 1 && (!best || f > best.f)) best = { f, html: `next tool: ${esc(TOOLS.tierNames[L.tools[ci] + 1])} ${CLASS_NAMES[ci]}` };
    });
    return best ? best.html : '';
  }

  // batch (R3, crew only): { name, n, cost, need, placed, shards, sizes: [{ n, cost, ok, on }] }. The bar
  // reads "Tap the planet · Villager ×5 · 🔷48K · 12 placed", or "Need 🔷N more" when the shards
  // cannot pay the chosen size (its button is then disabled, as is every size they cannot pay).
  setPlacing(text, batch = null) {
    const bar = this.$('placing'), seg = this.$('placeN');
    bar.hidden = !text;
    bar.classList.toggle('batch', !!batch);
    seg.hidden = !batch;
    if (!text) return;
    if (!batch) { this.$('placeText').textContent = text; return; }
    const price = batch.need > 0 ? `Need ${SHARD_SVG}${fmt(Math.ceil(batch.need))} more` : `${SHARD_SVG}${fmt(batch.cost)}`;
    const html = `${esc(text)} · <b>${esc(batch.name)} ×${batch.n}</b> · <span class="pcost${batch.need > 0 ? ' need' : ''}">${price}</span>${batch.placed ? ` · ${batch.placed} placed` : ''}`;
    if (this.$('placeText').innerHTML !== html) this.$('placeText').innerHTML = html;
    for (const b of seg.children) {
      const z = batch.sizes.find((x) => x.n === Number(b.dataset.n));
      b.classList.toggle('on', z.on);
      b.setAttribute('aria-pressed', String(z.on));
      b.disabled = !z.ok;
      // Every size the shards cannot pay shows its own shortfall under its label.
      const need = z.ok ? 0 : Math.ceil(z.cost - batch.shards), sub = b.lastElementChild;
      sub.hidden = z.ok;
      const subHTML = z.ok ? '' : `need ${SHARD_SVG}${fmt(need)}`;
      if (sub.innerHTML !== subHTML) sub.innerHTML = subHTML;
      b.setAttribute('aria-label', `Place ${z.n}, ${fmt(z.cost)} shards${z.ok ? '' : `, need ${fmt(need)} more`}`);
      b.title = z.ok ? `${fmt(z.cost)} shards` : `Need ${fmt(need)} more shards`;
    }
  }

  // ---------- Sheets ----------
  toggleSheet(name) { if (this.sheet === name) this.closeSheet(); else this.openSheet(name); }
  openSheet(name) {
    if (this.sheet !== name) { this.freshView = null; this.fresh = null; }
    this.sheet = name;
    this.lastHTML = null;
    this.$('sheet').hidden = false;
    document.body.classList.add('sheet-open');
    this.$('dCrew').classList.toggle('on', name === 'crew');
    this.$('dTools').classList.toggle('on', name === 'tools');
    this.$('dDisc').classList.toggle('on', name === 'disc');
    this.renderSheet();
    // Q3: every sheet shares one scroll body, and renderSheet keeps its scroll for redraws, so an
    // opened sheet would start where the last one was left. Opening always starts at the top.
    this.$('sheetBody').scrollTop = 0;
    this.fitToasts();
    this.h.sheetChanged(true);
  }
  closeSheet() {
    if (!this.sheet) return;
    this.sheet = null;
    this.freshView = null; this.fresh = null; // the dots of this view are cleared
    this.$('sheet').hidden = true;
    document.body.classList.remove('sheet-open');
    this.$('dCrew').classList.remove('on');
    this.$('dTools').classList.remove('on');
    this.$('dDisc').classList.remove('on');
    this.fitToasts();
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
    if (this.sheet === 'tools') { title = 'Tools'; html = this.toolsHTML(s); }
    if (this.sheet === 'disc') { title = 'Discovery'; html = this.discHTML(s); }
    if (this.sheet === 'settings') { title = 'Settings'; html = this.settingsHTML(s); }
    this.$('sheetTitle').textContent = title;
    // Compare with the last string we wrote, then patch in place. Buttons keep their
    // identity, so a tap that lands during a redraw is never lost.
    if (this.lastHTML !== html) { morph(body, html); this.lastHTML = html; body.scrollTop = scroll; this.fitToasts(); } // the sheet's height may change
  }

  crewHTML(s) {
    const L = s.level, P = s.persist;
    let h = '';
    CREW.types.forEach((c, k) => {
      const n = L.bought[k], cost = S.crewCost(s, k);
      // Q18: a short subtitle (2 lines at most on the phone), and a price out of reach says what is
      // missing: "Need 💠X more" (crew is bought with shards).
      const sub = `${n} on planet · ${c.hitsPerSec} hit${c.hitsPerSec > 1 ? 's' : ''}/sec`;
      const need = cost - P.shards;
      const btn = need > 0
        ? `<button class="btn need" data-act="place" data-k="${k}" disabled aria-label="Costs ${fmt(cost)} shards, need ${fmt(Math.ceil(need))} more"><span>Need</span><span>${SHARD_SVG}${fmt(Math.ceil(need))} more</span></button>`
        : `<button class="btn" data-act="place" data-k="${k}">${SHARD_SVG}${fmt(cost)}</button>`;
      h += `<div class="row"><div class="ic model">${this.model(() => this.h.icons.crew(k), crewIcon(k, 44))}</div><div class="tx"><b>${esc(c.name)}</b><span>${sub}</span></div>${btn}</div>`;
    });
    return h;
  }

  // Tools: one set for you and the whole crew, bought with gems, reset at each new world.
  toolsHTML(s) {
    const L = s.level, P = s.persist;
    const max = TOOLS.maxTier(s._w.family);
    const waiting = this.unclaimedGems(s); // Q5: gems earned but not yet claimed
    let h = '<p class="lead">For you and your crew. Resets each world.</p>';
    TOOLS.classes.forEach((cls, ci) => {
      const t = L.tools[ci], next = t + 1;
      const name = `${TOOLS.tierNames[t]} ${CLASS_NAMES[ci]}`;
      const what = cls === 'shovel' ? 'soil and sand' : cls === 'pick' ? 'stone and ore' : 'wood and plants';
      const top = next > max;
      let mid, btn;
      if (top) {
        mid = '<span class="tneed max">Maxed for this planet</span>';
        btn = '<button class="btn soft tbuy" disabled>Maxed</button>';
      } else {
        // The block wallet toward the price, then one plain line saying what is missing.
        const cost = S.toolCost(s, ci), have = S.groupBalance(s, ci);
        const needB = Math.max(0, cost.blocks - have), needG = Math.max(0, cost.gems - P.gems);
        const pct = cost.blocks > 0 ? Math.min(100, (100 * have) / cost.blocks) : 100;
        // Q5: when the unclaimed achievement gems cover the missing gems, say where they are; the
        // hint is a button to Discovery > Achievements (Claim all at its top).
        const hint = needG && waiting >= needG ? `<button class="tclaim" data-act="claimhint">Claim ${GEM_SVG}${fmt(waiting)} in Discovery</button>` : '';
        const gemsTxt = `${fmt(needG)} more gem${needG === 1 ? '' : 's'}`;
        const need = hint ? (needB ? `Dig ${fmt(needB)} more ${TOOL_WORD[ci]} · ${hint}` : hint)
          : needB ? `Dig ${fmt(needB)} more ${TOOL_WORD[ci]}${needG ? ` · ${gemsTxt}` : ''}` : needG ? `Need ${gemsTxt}` : '';
        // Q6: a tier that costs no blocks shows no block line and no block price ("/ 0").
        const noB = cost.blocks === 0;
        mid = (noB ? '' : `<span class="tprog${needB ? '' : ' met'}"><span class="tval">${TOOL_GROUP[ci]} ${fmt(have)} / ${fmt(cost.blocks)}</span><i><u style="width:${pct.toFixed(1)}%"></u></i></span>`)
          + `<span class="tneed${need ? '' : ' ok'}">${need || 'Ready to upgrade'}</span>`
          + `<span class="next">Next: ${esc(TOOLS.tierNames[next])} ${CLASS_NAMES[ci]} ×${TOOLS.mult[next]}</span>`;
        // Q11: when the wallet buys 2 or more tiers in a row, one button buys them all (one by one).
        const can = S.toolTiersAffordable(s, ci);
        if (can >= 2) mid += `<button class="btn soft tmax" data-act="toolmax" data-c="${ci}" aria-label="Upgrade max: ${can} tiers, to ${esc(TOOLS.tierNames[t + can])} ×${TOOLS.mult[t + can]}">Upgrade max · ${can} → ×${TOOLS.mult[t + can]}</button>`;
        btn = `<button class="btn gem tbuy" data-act="tool" data-c="${ci}" ${needB || needG ? 'disabled' : ''}><span class="${needG ? 'short' : ''}"><i class="gi">${GEM_SVG}</i>${fmt(cost.gems)}</span>${noB ? '' : `<span class="${needB ? 'short' : ''}">${TOOL_GROUP[ci]} ${fmt(cost.blocks)}</span>`}</button>`;
      }
      h += `<div class="row tool" data-tool="${ci}"><div class="ic">${badge(['shovel', 'pick', 'axe'][ci], ['#c79b63', '#8f949c', '#8a6440'][ci], 40, { tier: t })}</div><div class="tx"><b>${esc(name)} <em>×${TOOLS.mult[t]}</em></b><span>Yours · on ${what}</span>${mid}</div>${btn}</div>`;
    });
    return h;
  }
  unclaimedGems(s) { const P = s.persist; return S.ACHIEVEMENTS.reduce((t, a) => t + (P.ach[a.id] && !P.claimed[a.id] ? a.gems : 0), 0); }
  toolAffordable(s) {
    if (!s._w) return false;
    const max = TOOLS.maxTier(s._w.family);
    return TOOLS.classes.some((c, ci) => {
      if (s.level.tools[ci] + 1 > max) return false;
      const cost = S.toolCost(s, ci);
      return s.persist.gems >= cost.gems && S.groupBalance(s, ci) >= cost.blocks;
    });
  }

  // Companion buffs now on this planet, per type, in whole percent, plus which types are at the cap.
  // sim's companionBuffs gives fractions (0.12 = +12%).
  buffTotals(s) {
    const t = { hitSpeed: 0, hitPower: 0, shards: 0, capped: {} };
    if (typeof S.companionBuffs === 'function') {
      try {
        const b = S.companionBuffs(s);
        for (const k of Object.keys(BUFF_NAME)) { t[k] = Math.round((b[k] || 0) * 100); t.capped[k] = !!(b.capped ? b.capped[k] : t[k] >= BUFF_CAP_PCT); }
        return t;
      } catch { /* fall back below */ }
    }
    for (const k of Object.keys(s.level.deployed || {})) { const b = buffOf(COMPANIONS[k]); if (b && b.type in BUFF_NAME) t[b.type] = Math.min(BUFF_CAP_PCT, t[b.type] + b.pct); }
    for (const k of Object.keys(BUFF_NAME)) t.capped[k] = t[k] >= BUFF_CAP_PCT;
    return t;
  }

  // ---------- New marks ----------
  // Every found thing has a key. Companions: "species:variant" and "pair". Blocks: the material name.
  itemKeys(s) {
    const P = s.persist, comp = [], blocks = Object.keys(P.blocksFound);
    for (const [i, mask] of Object.entries(P.discovered)) VARIANTS.forEach((v, k) => { if (mask & (1 << k)) comp.push(`${i}:${k}`); });
    if (P.special.pair) comp.push('pair');
    return { comp, blocks };
  }
  // The seen keys live in the save. An old save without them starts with all found things seen.
  seenItems(s) {
    const P = s.persist;
    if (!P.seenItems || typeof P.seenItems !== 'object') {
      const k = this.itemKeys(s), all = (a) => Object.fromEntries(a.map((x) => [x, 1]));
      P.seenItems = { comp: all(k.comp), blocks: all(k.blocks) };
    }
    P.seenItems.comp = P.seenItems.comp || {};
    P.seenItems.blocks = P.seenItems.blocks || {};
    return P.seenItems;
  }
  // New-item counts for the Discovery badges: found things not seen in their list yet.
  counts(s) {
    const seen = this.seenItems(s), k = this.itemKeys(s);
    const comp = k.comp.filter((x) => !seen.comp[x]).length, blocks = k.blocks.filter((x) => !seen.blocks[x]).length;
    return { ach: S.unclaimed(s), comp, blocks, compN: k.comp.length, blocksN: k.blocks.length };
  }
  // The list for `tab` is on screen: its unseen things get a red dot for this view and count as seen.
  markSeen(s, tab) {
    if (tab !== 'comp' && tab !== 'blocks') return;
    const seen = this.seenItems(s)[tab], view = `disc:${tab}`;
    if (this.freshView !== view) { this.freshView = view; this.fresh = new Set(); }
    for (const x of this.itemKeys(s)[tab]) if (!seen[x]) { seen[x] = 1; this.fresh.add(x); }
    const P = s.persist, c = this.itemKeys(s);
    P.seen = P.seen || {}; // the old count fields stay in step for older builds
    P.seen.comp = c.comp.length; P.seen.blocks = c.blocks.length;
  }
  isFresh(key) { return !!(this.fresh && this.fresh.has(key)); }

  discHTML(s) {
    // Located notices pushed off the screen wait in their own tab, shown only while it has some.
    const wait = this.missed ? this.missed.length : 0;
    if (this.tab === 'wait' && !wait) this.tab = 'ach';
    if (this.tab !== 'ach') this.markSeen(s, this.tab); else this.freshView = null;
    const n = this.counts(s);
    // Q21: short labels ("Awards", "Friends"), the same with 3 or 4 tabs, and the badge in line after
    // the label, so no label runs into its neighbor or its badge on a 360 px phone. The full name
    // stays as the accessible name.
    const tab = (k, label, short, c) => `<button data-act="tab" data-k="${k}" class="${this.tab === k ? 'on' : ''}" aria-label="${label}${c ? `, ${c} new` : ''}"><span class="tl">${short}</span>${c ? `<i class="tabdot" aria-hidden="true">${c > 9 ? '9+' : c}</i>` : ''}</button>`;
    let h = `<div class="tabs${wait ? ' four' : ''}">${tab('ach', 'Achievements', 'Awards', n.ach)}${tab('comp', 'Companions', 'Friends', n.comp)}${tab('blocks', 'Blocks', 'Blocks', n.blocks)}${wait ? tab('wait', 'Waiting', 'Waiting', wait) : ''}</div>`;
    return h + (this.tab === 'wait' ? this.missedHTML() : this.tab === 'ach' ? this.achHTML(s) : this.tab === 'comp' ? this.compHTML(s) : this.blocksHTML(s));
  }

  // All achievements: earned ones first by date (newest first), then the locked ones.
  // No dates. An earned one keeps its gems until the player taps to claim them.
  achHTML(s) {
    const P = s.persist;
    const got = S.earnedOrder(s);
    const locked = S.ACHIEVEMENTS.filter((x) => !P.ach[x.id]);
    // Claim all (Q1): one button at the top while any earned one waits; hidden when none does.
    // Always rendered (hidden, not removed), so morph keeps every node below it in place and
    // keyboard focus on a row or the heading is not moved to another node when it shows or hides.
    const open = got.filter((x) => !P.claimed[x.id]), sum = open.reduce((t, x) => t + x.gems, 0);
    let h = `<button class="btn claim claimall" data-act="claimall"${open.length ? '' : ' hidden'} aria-label="Claim all ${open.length} achievements, ${sum} gems">Claim all · ${GEM_SVG}${sum}</button>`;
    h += `<h3 id="achCount" tabindex="-1">${got.length} of ${S.ACHIEVEMENTS.length}</h3>`;
    h += got.map((x) => {
      const btn = P.claimed[x.id] ? `<span class="got">${GEM_SVG}${x.gems}</span>` : `<button class="btn gem claim" data-act="claim" data-k="${x.id}">Claim ${GEM_SVG}${x.gems}</button>`;
      return `<div class="row ach"><div class="ic">${achievementIcon(x.id, 44)}</div><div class="tx"><b data-name>${esc(x.name)}</b><span>${esc(say(x.desc))}</span></div>${btn}</div>`;
    }).join('');
    h += locked.map((x) => `<div class="row ach locked"><div class="ic">${achievementIcon(x.id, 44, true)}</div><div class="tx"><b data-name>${x.secret ? '???' : esc(x.name)}</b><span>${x.secret ? 'A secret. Keep watching your planet.' : esc(say(x.desc))}</span></div><span class="got">${GEM_SVG}${x.gems}</span></div>`).join('');
    return h;
  }

  // Companions: found ones by date found, then by name. The Kuchu Puchu pair joins the list once found.
  compHTML(s) {
    const P = s.persist, L = s.level;
    const known = COMPANIONS.map((c, i) => i).filter((i) => P.discovered[i]);
    known.sort((a, b) => ((P.discoveredAt[a] || 0) - (P.discoveredAt[b] || 0)) || COMPANIONS[a].name.localeCompare(COMPANIONS[b].name));
    const unknown = COMPANIONS.map((c, i) => i).filter((i) => !P.discovered[i]).sort((a, b) => COMPANIONS[a].name.localeCompare(COMPANIONS[b].name));
    let h = `<h3>${known.length + (P.special.pair ? 1 : 0)} of ${COMPANIONS.length + 1} found</h3>`;
    // What the companions on this planet give the whole crew.
    const tot = this.buffTotals(s), parts = Object.keys(BUFF_NAME).filter((k) => tot[k]).map((k) => `<b>+${tot[k]}%</b> ${BUFF_NAME[k]}${tot.capped[k] ? ' (max)' : ''}`);
    h += `<div class="buffs">${parts.length ? `Crew now: ${parts.join(' · ')} within ${BUFF_R} blocks · ${WALK}` : 'Place a friend on the planet: each one helps your crew.'}</div><div class="grid">`;
    if (P.special.pair) {
      const pairBtn = L.pair && !L.pair.homeless ? '<button class="btn soft" disabled>On planet</button>'
        : '<button class="btn" data-act="pair">Place</button>'; // Q17: the pair has no fee (R1): no price
      h += `<div class="card special${this.isFresh('pair') ? ' new' : ''}">${this.isFresh('pair') ? '<i class="newdot" aria-label="New"></i>' : ''}<div class="model big pair">${this.model(() => this.h.icons.crew(0), '', 52)}${this.model(() => this.h.icons.crew(0, true), '', 52)}</div><b>Kuchu Puchu</b><span class="rar">One pair per planet</span>${C.BUFFS && C.BUFFS.pair ? `<span class="buff bt-${C.BUFFS.pair[0]}">${buffText({ type: C.BUFFS.pair[0], pct: C.BUFFS.pair[1] })}${reach(PAIR_R)}</span><span class="buff">${WALK}</span>` : ''}${pairBtn}</div>`;
    }
    for (const i of known) {
      const c = COMPANIONS[i], mask = P.discovered[i];
      const first = VARIANTS.findIndex((v, k) => mask & (1 << k));
      const nLooks = VARIANTS.filter((v, k) => mask & (1 << k)).length;
      // Looks: a small model of each look. Found looks in color, the rest as shadows.
      const looks = VARIANTS.map((v, k) => {
        const got = mask & (1 << k);
        return `<span class="look ${got ? '' : 'off'}${this.isFresh(`${i}:${k}`) ? ' new' : ''}" title="${got ? v : '?'}">${this.model(() => this.h.icons.companion(i, got ? k : first), '', 26)}</span>`;
      }).join('');
      const bf = buffOf(c), capped = bf && tot.capped[bf.type] && !L.deployed[i];
      const bline = bf ? `<span class="buff ${capped ? 'max' : `bt-${bf.type}`}">${buffText(bf)}${capped ? ' · max reached' : reach(BUFF_R)}</span><span class="buff">${WALK}</span>` : '';
      const bsmall = bf ? `<small>${esc(buffText(bf).split(' ')[0])}</small>` : '';
      // Q17 / R1: Found → Place 💎N. A found companion is owned at once (no unlock step); Place shows
      // the per-planet fee (paid once per species per planet) and is disabled when the gems are short.
      let btn;
      // On the planet: Move (free, the fee was paid once for this planet).
      if (L.deployed[i]) btn = `<span class="cstate">On planet</span><button class="btn soft" data-act="move" data-k="${i}" aria-label="Move ${esc(c.name)}, free">Move</button>`;
      else {
        const fee = S.companionDeployCost(i, s.world), short = fee - P.gems;
        btn = short > 0
          ? `<button class="btn" data-act="deploy" data-k="${i}" disabled aria-label="Place costs ${fee} gems, need ${short} more" title="Need ${short} more gems">Place ${GEM_SVG}${fee}${bsmall}</button>`
          : `<button class="btn" data-act="deploy" data-k="${i}" aria-label="Place for ${fee} gems">Place ${GEM_SVG}${fee}${bsmall}</button>`;
        // QA: from 75% dug a companion placed now earns no gift at the world end; say so.
        if (!S.giftOpen(s)) btn += '<span class="cstate nogift">No gift this planet</span>';
      }
      const isNew = VARIANTS.some((v, k) => this.isFresh(`${i}:${k}`));
      h += `<div class="card${isNew ? ' new' : ''}" data-sp="${i}">${isNew ? '<i class="newdot" aria-label="New"></i>' : ''}<div class="model big">${this.model(() => this.h.icons.companion(i, first), companionIcon(i, 56), 64)}</div><b>${esc(c.name)}</b><span class="rar">${RARITY.names[c.rarity]} · ${nLooks} of 6 looks</span>${bline}<div class="looks">${looks}</div>${btn}</div>`;
    }
    for (const i of unknown) h += `<div class="card unknown"><div class="model big shadow">${this.model(() => this.h.icons.companion(i, 0), '', 64)}</div><b>???</b><span class="rar">${RARITY.names[COMPANIONS[i].rarity]}</span></div>`;
    return h + '</div>';
  }

  // Block collection: a block joins when your own tap breaks one. Tiles are grouped by the tool
  // that digs them. A found tile shows its wallet balance (lifetime dug − spent, see sim.js
  // blockBalance) big, and the lifetime total in its tooltip.
  blocksHTML(s) {
    const P = s.persist;
    const all = MATERIALS.filter((m) => !m.air && !m.core);
    const nGot = all.filter((m) => P.blocksFound[m.name]).length;
    let h = `<h3>${nGot} of ${all.length} collected · break one with a ${tapWord(true)}</h3>`;
    const groups = [['shovel', 'Soft', 'Shovel'], ['pick', 'Rock', 'Pick'], ['axe', 'Wood', 'Axe'], ['liquid', 'Liquid', '']];
    for (const [key, name, tool] of groups) {
      const ms = all.filter((m) => (m.liquid ? 'liquid' : m.tool) === key);
      if (!ms.length) continue;
      const got = ms.filter((m) => P.blocksFound[m.name]).sort((a, b) => (P.blocksFound[a.name] - P.blocksFound[b.name]) || a.name.localeCompare(b.name));
      const rest = ms.filter((m) => !P.blocksFound[m.name]).sort((a, b) => a.name.localeCompare(b.name));
      const tot = key === 'liquid' ? '' : `<span class="gbal">${fmt(S.groupBalance(s, key))} blocks</span>`;
      h += `<div class="bgroup" data-g="${key}"><b>${name}</b>${tool ? `<span>${tool}</span>` : ''}${tot}</div><div class="grid blocks">`;
      for (const m of got) {
        const bal = S.blockBalance(s, m.name), life = S.blockLifetime(s, m.name);
        // R9-L: a liquid is dug but never spent (no wallet, no tool): its tile shows "Dug N" only.
        const num = m.liquid ? `<span class="bal" aria-label="Dug ${full(life)}">${fmt(life)}</span><span class="rar">dug</span>`
          : `<span class="bal" aria-label="${full(bal)} blocks">${fmt(bal)}</span><span class="rar">blocks · dug ${fmt(life)}</span>`;
        h += `<div class="card${this.isFresh(m.name) ? ' new' : ''}" data-b="${esc(m.name)}" title="Dug ${full(life)} in total">${this.isFresh(m.name) ? '<i class="newdot" aria-label="New"></i>' : ''}${blockIcon(m.name, 52)}<b>${esc(cap(m.name))}</b>${num}</div>`;
      }
      for (const m of rest) h += `<div class="card unknown">${blockIcon(m.name, 52, true)}<b>???</b></div>`;
      h += '</div>';
    }
    return h;
  }

  settingsHTML(s) {
    const st = s.meta.settings;
    const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-act="set" data-k="${key}" data-v="${v}" class="${String(st[key]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const tog = (key) => `<button class="toggle ${st[key] ? 'on' : ''}" data-act="toggle" data-k="${key}" role="switch" aria-checked="${!!st[key]}"></button>`;
    const row = (name, ctl, sub = '') => `<div class="row"><div class="tx"><b>${name}</b>${sub ? `<span>${sub}</span>` : ''}</div>${ctl}</div>`;
    const eot = `<div class="eot"><div class="lbl"><b>End of Time</b><span>${this.pctText()}</span></div><div class="bar"><i style="width:${this.barWidth()}"></i><b></b></div><span>World ${s.world} · the next world opens at 90%</span></div>`;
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
      + `<div class="empty" id="version">Kyoob ${VERSION} · offline · no tracking</div>`;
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
      [fmt(st.blocks), 'Lifetime blocks'], [fmt(st.taps), say('Taps')], [fmt(st.shardsLife), 'Shards found'],
      [String(st.worlds), 'Worlds finished'], [fav ? cap(fav[0]) : '—', 'Favorite block'],
      [String(st.chests), 'Chests opened'], [String(st.guards), 'Guards stopped'], [String(st.caves), 'Caves opened'],
      [String(st.cloudsPoofed || 0), 'Clouds poofed'], [`${scenes} / 25`, 'Rare scenes'],
      [hours < 1 ? `${Math.round(hours * 60)} min` : `${hours.toFixed(1)} h`, 'Time with Kyoob'],
      [`${Object.keys(P.keepsakes).length} / ${KEEPSAKES.length}`, 'Keepsakes'],
    ];
    // Keepsakes from world ends, by name.
    const ks = Object.keys(P.keepsakes).map((k) => KEEPSAKES[k]).filter(Boolean);
    const keep = `<div class="keeps"><b>Keepsakes</b>${ks.length ? ks.map((n) => `<span class="keep">${badge('trophy', '#e8a03a', 18)}${esc(n)}</span>`).join('') : '<span class="none">None yet. Pick one at a world end.</span>'}</div>`;
    return `<div class="stats">${stats.map(([v, l]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>${keep}`;
  }

  onSheetClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    this.h.press();
    const k = b.dataset.k;
    switch (b.dataset.act) {
      case 'place': this.h.placeMode('crew', Number(k)); break;
      case 'tool': this.h.buyTool(Number(b.dataset.c)); this.renderSheet(); break;
      case 'toolmax': this.h.buyToolMax(Number(b.dataset.c)); this.renderSheet(); break;
      case 'claimhint': this.tab = 'ach'; this.openSheet('disc'); break; // opens at the top: Claim all shows
      case 'claim': { const r = this.h.claim(k); if (r && r.ok) this.flyGems(b, r.gems); this.renderSheet(); break; }
      case 'claimall': { // the button hides, so keyboard focus moves on purpose to the list heading
        const r = this.h.claimAll(); if (r && r.ok) this.flyGems(b, r.gems); this.renderSheet();
        if ((b.hidden && document.activeElement === b) || document.activeElement === document.body) this.$('sheetBody').querySelector('#achCount')?.focus({ preventScroll: true });
        break;
      }
      case 'missed': { // go to a notice kept in Discovery; it leaves the list
        const m = this.missed && this.missed[Number(k)];
        if (!m) break;
        this.missed.splice(Number(k), 1);
        this.closeSheet();
        m.opts.onTap();
        break;
      }
      case 'tab': if (this.tab !== k) { this.freshView = null; this.fresh = null; } this.tab = k; this.renderSheet(); this.$('sheetBody').scrollTop = 0; break;
      case 'deploy': this.h.placeMode('companion', Number(k)); break;
      case 'move': this.h.placeMode('move', Number(k)); break;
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
    b.textContent = `${tapWord()} again`;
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
    // Q2: the default is the first free card (left to right). The convert card is never
    // pre-selected: trading shards takes its own tap on it. With no free card, nothing is
    // selected and "Take and go" waits for a pick.
    this.pick = L.rewardTaken ? L.offer.findIndex((r) => r.kind === L.rewardTaken.kind && (r.biome ?? r.type) === (L.rewardTaken.biome ?? L.rewardTaken.type)) : L.offer.findIndex((r) => r.kind !== 'convert');
    this.modalKind = 'end';
    this.renderModal();
    this.$('modal').hidden = false;
    this.$('modal').className = '';
    document.body.classList.add('modal-open');
    this.fitToasts();
    this.h.sheetChanged(true);
  }

  // ---------- Install prompt (iPhone and iPad browser tabs) ----------
  showInstall() {
    if (!this.$('modal').hidden && this.modalKind === 'end') return; // the world end prompt comes first
    this.closeSheet();
    this.modalKind = 'install';
    this.$('modal').className = 'install';
    this.$('modalBox').innerHTML = `<h2>Get the Kyoob app</h2>
      <p>Add Kyoob to your Home Screen. It opens like an app, full screen, and your saves stay with the app.</p>
      <ol class="steps">
        <li><span class="sic">${SHARE_SVG}</span><span>${tapWord()} <b>Share</b> in the browser bar</span></li>
        <li><span class="sic">${ADDHOME_SVG}</span><span>${tapWord()} <b>Add to Home Screen</b></span></li>
      </ol>
      <p class="fine">The app keeps its own saves, apart from this browser.</p>
      <div class="actions"><button class="btn soft" data-act="notnow" id="installClose">Not now</button></div>`;
    this.$('modal').hidden = false;
    document.body.classList.add('modal-open');
    this.fitToasts();
    this.h.sheetChanged(true);
  }

  renderModal() {
    const s = this.state, L = s.level;
    const taken = !!L.rewardTaken;
    const card = (r, i) => {
      let icon, title, sub;
      if (r.kind === 'convert') { icon = badge('gem', '#2bb866', 40); title = `Shards to gems: ${S.convertGems(s)}`; sub = `Trades half your shards (${fmt(s.persist.shards / 2)}) · +${S.convertGems(s)} gems over the next world`; }
      else if (r.kind === 'keepsake') { icon = badge('trophy', '#e8a03a', 40); title = KEEPSAKES[r.biome]; sub = 'A keepsake for your collection'; }
      else if (r.kind === 'quirk') { icon = crewIcon(r.type, 40); title = CREW_QUIRKS[r.type][r.quirk]; sub = `A new habit for ${CREW.types[r.type].name}`; }
      else { icon = badge('gem', '#2bb866', 40); title = `${r.gems} gems`; sub = `A small gift · +${r.gems} gems over the next world`; }
      return `<button class="reward ${this.pick === i ? 'on' : ''}" data-act="pick" data-k="${i}" ${taken ? 'disabled' : ''}>${icon}<div><b>${esc(title)}</b><span>${esc(sub)}</span></div></button>`;
    };
    this.$('modalBox').innerHTML = `<h2>World ${s.world} complete</h2><p>${taken ? 'Reward taken. Ready when you are.' : 'Pick one reward.'} The rest of this planet stays behind.</p>
      ${L.companionGift > 0 ? `<p class="gift">Companion gifts +${GEM_SVG}${L.companionGift}</p>` : ''}<div class="rewards">${L.offer.map(card).join('')}</div>
      <div class="actions"><button class="btn soft" data-act="stay">Keep digging</button><button class="btn" data-act="go" id="goNext"${!taken && this.pick < 0 ? ' disabled' : ''}>${taken ? 'Next world' : 'Take and go'}</button></div>`;
  }

  onModalClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'notnow') { this.hideModal(); return; }
    if (b.dataset.act === 'pick') { this.pick = Number(b.dataset.k); this.renderModal(); }
    if (b.dataset.act === 'stay') this.hideModal();
    if (b.dataset.act === 'go') {
      const L = this.state.level;
      if (!L.endOffered || !L.offer) { this.hideModal(); return; } // a stale prompt: this world has no offer (anymore)
      if (b.disabled || (!L.rewardTaken && !L.offer[this.pick])) return;
      this.h.takeAndGo(this.pick); this.hideModal();
    }
  }
  hideModal() { this.$('modal').hidden = true; this.modalKind = null; document.body.classList.remove('modal-open'); this.fitToasts(); this.h.sheetChanged(false); }
  // A new world (or a loaded save, or another tab's): the old world-end prompt and its pick go.
  resetWorldEnd() { this.pick = -1; if (this.modalKind === 'end' && !this.$('modal').hidden) this.hideModal(); }

  // ---------- Chests ----------
  // A chest shows in the world when its block breaks. Only the player's tap opens it.
  // Tapping the toast turns the camera to the newest chest still waiting.
  // C3: one gold arrow at the screen edge pointing to an off-screen chest. a: { idx, x, y, ang } or null.
  // Called 4 times a second; writes only when something changed (no layout reads).
  chestArrow(a) {
    let el = this._arrow;
    if (!el) {
      if (!a) return;
      el = this._arrow = document.createElement('button');
      el.id = 'chestArrow'; el.className = 'glass'; el.hidden = true; el.setAttribute('aria-label', 'Go to the chest');
      el.innerHTML = `<i class="pt"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M5 4l15 8-15 8 4-8z" fill="#ffd23a" stroke="#7a4a10" stroke-width="1.4" stroke-linejoin="round"/></svg></i>${badge('chest', '#c8883a', 22)}`;
      el.onclick = () => { const i = this._arrowIdx; this.chestArrow(null); this._arrowQuiet = performance.now() + 1000; /* the camera flight */ if (this.h.focusChest) this.h.focusChest(i); };
      this.root.appendChild(el);
    }
    if (!a || performance.now() < (this._arrowQuiet || 0)) { if (!el.hidden) el.hidden = true; return; }
    this._arrowIdx = a.idx;
    const key = `${Math.round(a.x)},${Math.round(a.y)},${a.ang.toFixed(2)}`;
    if (key !== this._arrowKey) {
      this._arrowKey = key;
      el.style.transform = `translate(${Math.round(a.x)}px, ${Math.round(a.y)}px) translate(-50%, -50%)`;
      el.firstChild.style.transform = `rotate(${a.ang.toFixed(3)}rad) translateX(24px)`;
      el.dataset.ang = a.ang.toFixed(3);
    }
    if (el.hidden) el.hidden = false;
  }
  // Q10: a tool upgrade names the tool the player now has and its speed before and after:
  // "Copr Pick · ×1.4 → ×1.8". Several tiers bought at once (Q11) show one toast, first to last.
  // Shown at once (no toast spacing): it answers the player's own tap.
  toolUpgrade(cls, from, to) {
    const n = to - from;
    this.showToast(`${TOOLS.tierNames[to]} ${CLASS_NAMES[cls]} · ×${TOOLS.mult[from]} → ×${TOOLS.mult[to]}`, n > 1 ? `${n} upgrades` : '',
      badge(['shovel', 'pick', 'axe'][cls], ['#c79b63', '#8f949c', '#8a6440'][cls], 32, { tier: to }), { important: true, key: `tool${cls}:${to}` });
  }
  chestFound(ev) {
    this.toast('A chest!', `${tapWord()} it to open`, badge('chest', '#c8883a', 32), { important: true, sticky: true, key: `chest${ev.idx}`, onTap: () => this.h.focusChest && this.h.focusChest(ev.idx),
      group: 'chest', groupTitle: (n) => `${n} chests waiting`, arrive: 'chest', alive: () => { const c = this.state && this.state._w && this.state._w.chests[ev.idx]; return !!c && !c.opened; } });
  }
  // A real cave opened: a located notice; tapping it turns to the cave mouth and marks it.
  caveFound(ev) { this.toast(ev.n && ev.of ? `Hidden cave ${ev.n} of ${ev.of}` : 'A hidden cave opens', `A chest waits inside · ${tapWord(true)} to see where`, badge('cave', '#6a6a7a', 32), { important: true, sticky: true, key: `cave${ev.id}`, onTap: () => this.h.focusPlace && this.h.focusPlace(ev.mouth, { cave: ev.id }), group: 'cave', groupTitle: (n) => `${n} hidden caves open` }); }

  // What came out of a chest: a small card in the middle that goes away by itself or on a tap.
  chestReward(ev) {
    const r = (ev && ev.reward) || {};
    let icon, title, sub, cls = '';
    if (r.kind === 'potion') {
      const k = POTIONS.kinds.find((x) => x.id === r.id) || { id: r.id, name: r.name, desc: r.desc };
      const d = r.desc || potionDesc(k);
      icon = `<span class="potion">${potionSVG(POTION_COLOR[r.id], 44)}</span>`;
      title = `${r.name || k.name || 'Potion'} potion`;
      sub = `${d ? cap(d) : 'A potion'} · ${Math.round(r.seconds || 0)}s`;
    } else if (r.kind === 'collectible') {
      icon = this.model(() => this.h.icons.companion(r.species, r.variant || 0), companionIcon(r.species, 48), 56);
      const v = VARIANTS[r.variant] && VARIANTS[r.variant] !== 'normal' ? `${cap(VARIANTS[r.variant])} ` : '';
      title = r.name || `${v}${COMPANIONS[r.species] ? COMPANIONS[r.species].name : 'A friend'}`;
      sub = 'A new friend · see Discovery';
    } else if (r.kind === 'guard' || ev.scenario === 'guarded') {
      icon = this.model(() => this.h.icons.guard(), badge('shield', '#e8463c', 48), 56);
      title = 'A guard wakes up';
      sub = `${tapWord()} it before it reaches your crew.`;
      cls = 'warn';
    } else return;
    this.rewards.push({ icon, title, sub, cls });
    if (this.rewards.length > 3) this.rewards.splice(1, 1);
    if (this.$('reward').hidden && !document.body.classList.contains('ambient')) this.nextReward(true);
  }
  nextReward(first = false) {
    const box = this.$('reward');
    clearTimeout(this.rewardTimer);
    if (!first) this.rewards.shift();
    const r = this.rewards[0];
    if (!r) { box.hidden = true; return; }
    box.className = `glass ${r.cls}`;
    box.innerHTML = `<div class="chest">${badge('chest', '#c8883a', 40)}</div><div class="item">${r.icon}</div><b>${esc(r.title)}</b><span>${esc(r.sub)}</span>`;
    box.hidden = false;
    void box.offsetWidth; box.classList.add('show'); // restart the open animation
    this.rewardTimer = setTimeout(() => this.nextReward(), REWARD_CARD_MS);
  }

  // ---------- Ambient ----------
  setAmbient(on) {
    document.body.classList.toggle('ambient', on);
    this.$('ambient').hidden = !on;
    if (on) { this.closeSheet(); clearTimeout(this.rewardTimer); this.$('reward').hidden = true; }
    else {
      // Back from ambient mode: what happened while away shows now.
      setTimeout(() => { this.flushToasts(); if (this.rewards.length && this.$('reward').hidden) this.nextReward(true); }, 900);
    }
  }
  // The clock and date sit near the top safe area, the bar and world line near the bottom edge
  // (CSS places them). The y arguments from main are kept for the signature and not used.
  placeAmbient(topY, bottomY, worldLine = '') {
    const d = new Date();
    const set = (id, t) => { const e = this.$(id); if (e.textContent !== t) e.textContent = t; };
    set('aClock', d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
    set('aDate', d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }));
    set('aWorld', worldLine);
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
