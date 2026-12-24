// Kyoob: input. Touch first, then pen, mouse and keyboard.
// One finger: tap = 1 hit, hold = 1 hit a second, drag = turn the planet.
// Two fingers: pinch = zoom, move = pan, twist = roll the planet.
const DEAD_ZONE = 10;     // px before a press becomes a drag
const HOLD_MS = 300;      // press time before a hold arms
const HOLD_GRACE = 160;   // the first hold hit waits this long, so late move events can still cancel it
const ROT_PER_PX = 0.0065; // at full view; the renderer scales it down when zoomed in
const WHEEL_ZOOM = 0.0025; // per wheel pixel (one notch is about 100 px: x1.28)

export class Input {
  constructor(el, h) {
    this.el = el;
    this.h = h;
    this.ptrs = new Map();
    this.mode = 'none';   // none | pending | hold | rotate | multi | pan | blocked
    this.vel = { x: 0, y: 0 };
    this.log = [];  // last 40 input decisions, for tests and bug reports
    el.addEventListener('pointerdown', (e) => this.down(e));
    el.addEventListener('pointermove', (e) => this.move(e));
    el.addEventListener('pointerup', (e) => this.up(e));
    el.addEventListener('pointercancel', (e) => this.cancel(e));
    el.addEventListener('lostpointercapture', (e) => this.cancel(e));
    el.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.key(e));
  }

  // Wheel: about 13 notches from the whole planet to 2 blocks across, eased, toward the cursor.
  // Ctrl + wheel is a trackpad pinch: small deltas, so a larger factor.
  wheel(e) {
    e.preventDefault();
    if (this.h.activity(true) === 'wake') return;
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    const dy = Math.max(-120, Math.min(120, e.deltaY * unit));
    this.h.zoom(Math.exp(-dy * (e.ctrlKey ? 0.01 : WHEEL_ZOOM)), e.clientX, e.clientY, true);
  }

  note(what, e) { this.log.push(`${Math.round(e ? e.timeStamp : performance.now())} ${what} ${this.mode}`); if (this.log.length > 40) this.log.shift(); }

  down(e) {
    this.note('down', e);
    this.el.setPointerCapture?.(e.pointerId);
    const p = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: e.timeStamp, button: e.button };
    this.ptrs.set(e.pointerId, p);
    this.vel.x = this.vel.y = 0;
    const consumed = this.h.activity(true); // true: the press may only wake the game or close a menu
    if (this.ptrs.size === 1) {
      if (consumed === 'wake') { this.mode = 'blocked'; return; }
      if (e.pointerType === 'mouse' && (e.button === 2 || e.button === 1 || e.shiftKey)) { this.mode = 'pan'; return; }
      this.mode = consumed === 'closed' ? 'closed' : 'pending';
      clearTimeout(this.holdTimer);
      if (this.mode === 'pending') this.holdTimer = setTimeout(() => this.startHold(), HOLD_MS);
    } else if (this.ptrs.size === 2) {
      this.stopHold();
      this.mode = 'multi';
      this.multi = this.measure();
    }
  }

  // Hold: arms at HOLD_MS, hits after a short grace. A busy frame can deliver a move
  // event late; the grace period and the event-time check below catch it.
  startHold() {
    if (this.mode !== 'pending' || this.ptrs.size !== 1) return;
    this.mode = 'holdArmed';
    this.holdTimer = setTimeout(() => {
      if (this.mode !== 'holdArmed' || this.ptrs.size !== 1) return;
      const p = [...this.ptrs.values()][0];
      this.mode = 'hold';
      this.note('holdTap');
      this.h.tap(p.x, p.y, true);
      this.holdTimer = setInterval(() => {
        const q = [...this.ptrs.values()][0];
        if (q && this.mode === 'hold') this.h.tap(q.x, q.y, true);
      }, 1000);
    }, HOLD_GRACE);
  }
  stopHold() { clearTimeout(this.holdTimer); clearInterval(this.holdTimer); }

  measure() {
    const [a, b] = [...this.ptrs.values()];
    return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, ang: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  move(e) {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (this.mode === 'blocked') return;
    if (this.mode === 'multi' && this.ptrs.size >= 2) {
      const m = this.measure(), o = this.multi;
      this.h.zoom(m.d / o.d, m.cx, m.cy); // proportional: the content scales with the fingers
      this.h.pan(m.cx - o.cx, m.cy - o.cy);
      let da = m.ang - o.ang;
      if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      this.h.roll(-da);
      this.multi = m;
      this.h.activity();
      return;
    }
    if (this.mode === 'pan') { this.h.pan(dx, dy); this.h.activity(); return; }
    if (this.mode === 'pending' || this.mode === 'closed' || this.mode === 'holdArmed' || this.mode === 'hold') {
      if (Math.hypot(p.x - p.sx, p.y - p.sy) < DEAD_ZONE) return;
      // Judge by event time: a hold that already hits only turns into a drag
      // for big moves; before the first hit, any move past the dead zone is a drag.
      if (this.mode === 'hold' && Math.hypot(p.x - p.sx, p.y - p.sy) < DEAD_ZONE * 3) return;
      this.stopHold();
      this.note('toRotate', e);
      this.mode = 'rotate';
    }
    if (this.mode === 'rotate') {
      this.h.rotate(dx * ROT_PER_PX, dy * ROT_PER_PX);
      this.vel.x = dx * ROT_PER_PX; this.vel.y = dy * ROT_PER_PX;
      this.lastMove = e.timeStamp;
      this.h.activity();
    }
  }

  up(e) {
    this.note('up', e);
    const p = this.ptrs.get(e.pointerId);
    this.ptrs.delete(e.pointerId);
    if (!p) return;
    if (this.ptrs.size === 0) {
      this.stopHold();
      if (this.mode === 'pending' || this.mode === 'holdArmed') { this.note('tap', e); this.h.tap(p.x, p.y, false); }
      if (this.mode === 'rotate' && e.timeStamp - (this.lastMove || 0) < 80) this.h.fling(this.vel.x, this.vel.y);
      this.mode = 'none';
    } else if (this.mode === 'multi') {
      this.mode = 'blocked'; // the remaining finger does nothing until all fingers lift
    }
  }

  cancel(e) {
    if (!this.ptrs.has(e.pointerId)) return;
    this.ptrs.delete(e.pointerId);
    this.stopHold();
    if (this.ptrs.size === 0) this.mode = 'none';
  }

  key(e) {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    // Space and Enter on a focused control (a notice's Watch or x, a menu button) belong to that
    // control: the browser clicks it. They never reach the planet (Space would dig at the center).
    if ((e.key === ' ' || e.key === 'Enter') && e.target && e.target.closest && e.target.closest('button, a[href], select, summary, [role="button"], [role="switch"], [role="tab"]')) return;
    const h = this.h, k = e.key;
    const map = {
      ArrowLeft: () => h.rotate(-0.12, 0), ArrowRight: () => h.rotate(0.12, 0), ArrowUp: () => h.rotate(0, -0.12), ArrowDown: () => h.rotate(0, 0.12),
      '+': () => h.zoom(1.12), '=': () => h.zoom(1.12), '-': () => h.zoom(1 / 1.12), q: () => h.roll(0.12), e: () => h.roll(-0.12),
      Escape: () => h.escape(), ' ': () => h.tap(window.innerWidth / 2, window.innerHeight / 2, false), '0': () => h.resetView(),
    };
    if (map[k]) { e.preventDefault(); if (h.activity(true) === 'wake') return; map[k](); }
  }
}
