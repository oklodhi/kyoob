// Kyoob: tiny shards that fly from a hit block to the shard counter, and the counter feedback.
// One 2D canvas above the game, no pointer events. Each shard is a small glowing diamond
// on a curved path. When it lands, the counter's gauge fills a little and glows.

const MAX = 160;           // shards in flight at most
const CREW_PER_SEC = 14;   // crew hits that may spawn a shard, per second

export class FlyLayer {
  constructor(target, gauge) {
    this.target = target;  // the shard counter element
    this.gauge = gauge;    // its fill element
    this.c = document.createElement('canvas');
    this.c.id = 'fly';
    document.body.appendChild(this.c);
    this.g = this.c.getContext('2d');
    this.p = [];
    this.fill = 0;         // gauge fill, 0..1; it drains slowly
    this.glow = 0;
    this.crewBudget = CREW_PER_SEC;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const d = Math.min(3, window.devicePixelRatio || 1);
    this.d = d;
    this.c.width = Math.round(innerWidth * d);
    // Its own box: in the home screen app it is taller than innerHeight (style.css --fill-h).
    this.c.height = Math.round((this.c.getBoundingClientRect().height || innerHeight) * d);
  }

  // n shards from screen point (x, y). Crew shards are fewer and dimmer.
  spawn(x, y, n, crew = false) {
    if (crew) {
      if (this.crewBudget < 1) return;
      this.crewBudget -= 1;
      n = 1;
    }
    const t = this.target.getBoundingClientRect();
    const tx = t.left + 18, ty = t.top + t.height / 2;
    for (let i = 0; i < n && this.p.length < MAX; i++) {
      const sx = x + (Math.random() - 0.5) * 14, sy = y + (Math.random() - 0.5) * 14;
            // A small bend only, so the shards fly almost straight to the counter.
      const side = (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 22);
      const mx = (sx + tx) / 2 + side, my = (sy + ty) / 2 + (Math.random() - 0.5) * 16;
      this.p.push({ sx, sy, mx, my, tx, ty, t: -i * 0.035, dur: 0.55 + Math.random() * 0.25, crew, spin: Math.random() * 6 });
    }
  }

  step(dt) {
    this.crewBudget = Math.min(CREW_PER_SEC, this.crewBudget + dt * CREW_PER_SEC);
    const g = this.g, d = this.d;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.c.width, this.c.height);
    let landed = 0;
    if (this.p.length) {
      g.setTransform(d, 0, 0, d, 0, 0);
      g.globalCompositeOperation = 'lighter';
      const keep = [];
      for (const q of this.p) {
        q.t += dt;
        if (q.t < 0) { keep.push(q); continue; }
        const u = Math.min(1, q.t / q.dur);
        if (u >= 1) { landed += q.crew ? 0.4 : 1; continue; }
        const e = u * u * (3 - 2 * u) * 0.35 + u * u * 0.65; // slow start, fast finish
        const a = 1 - e;
        const x = a * a * q.sx + 2 * a * e * q.mx + e * e * q.tx;
        const y = a * a * q.sy + 2 * a * e * q.my + e * e * q.ty;
        const s = (q.crew ? 1.6 : 2.2) * (1 - 0.35 * u);
        const al = (q.crew ? 0.55 : 0.95) * Math.min(1, q.t * 8);
        // Soft glow, then a tiny diamond core.
        g.fillStyle = `rgba(150,110,255,${al * 0.35})`;
        g.beginPath(); g.arc(x, y, s * 2.6, 0, 6.283); g.fill();
        g.save(); g.translate(x, y); g.rotate(q.spin + u * 4);
        g.fillStyle = `rgba(225,205,255,${al})`;
        g.beginPath(); g.moveTo(0, -s * 1.4); g.lineTo(s, 0); g.lineTo(0, s * 1.4); g.lineTo(-s, 0); g.closePath(); g.fill();
        g.restore();
        keep.push(q);
      }
      this.p = keep;
      g.globalCompositeOperation = 'source-over';
    }
    if (landed) {
      this.fill = Math.min(1, this.fill + landed * 0.035);
      this.glow = Math.min(1, this.glow + landed * 0.25);
    }
    this.fill = Math.max(0, this.fill - dt * 0.08);
    this.glow = Math.max(0, this.glow - dt * 2.2);
    this.gauge.style.transform = `scaleX(${this.fill.toFixed(3)})`;
    this.target.style.setProperty('--glow', this.glow.toFixed(3));
  }

  clear() { this.p = []; }
}

// A short animation on a counter each time its value goes up. Each counter animates at most
// once every `gap` ms, so a fast crew never makes it shake without end.
export class Ticker {
  constructor(el, cls, gap = 260) { this.el = el; this.cls = cls; this.gap = gap; this.last = -1e9; this.v = null; }
  set(v) {
    if (this.v !== null && v > this.v) {
      const now = performance.now();
      if (now - this.last > this.gap) {
        this.last = now;
        this.el.classList.remove(this.cls);
        void this.el.offsetWidth; // restart the animation
        this.el.classList.add(this.cls);
      }
    }
    this.v = v;
  }
}
