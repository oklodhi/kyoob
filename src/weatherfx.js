// Kyoob W2 (design-r7 item 18, row 29): weather on the blocks. A view-only overlay: snow caps,
// wet tops with puddles, settled ash, dust, petals, ember specks and motes, firefly glow, ember
// pulse and bubble shimmer, drawn by the block shader from
// one vec4 per face (render.js uCover). No sim change, no saved field: the amounts are a pure
// function of the sim's weather history (sim.js weatherKind) and level.time.
//
// Each cover channel rises while its weather falls on the face and falls when it stops, both
// linearly (design: rain wets in 20 s and dries in 60 s; snow caps in 2 min and melts in 3 min).
// Every rise and fall time is shorter than a weather period (GAME.weatherSec), so a whole period
// always ends a channel at 0 or 1: the amount now needs only this period's and the last period's
// kinds and the time into this period (coverAt). The same seed, world, face and time always give
// the same amounts, on load, after a catch-up, and on every device.
//
// While a forced weather shows (ambient weatherOverride: rare events, dev, tests), the amounts
// step with level.time toward the shown kind instead (stepLevel), and after it ends they step with
// the sim's kinds until they meet coverAt again (within one period), then follow it exactly.
//
// Newly exposed tops (a dug cell's floor, a fallen or placed block, a cave floor opened to the sky)
// start bare: CoverTrack.acc counts, per face and channel, the seconds of that weather in this
// session; render.js stamps each newly exposed top with acc at that moment (vertex attribute aWx),
// and the shader caps the top's amount at (acc now - stamp) / rise time. So old snow never jumps
// onto fresh ground, while snow falling now builds on it from bare.
import { GAME } from './content.js';
import { weatherKind, weatherPeriod } from './sim.js';

// Channels: 0 snow, 1 wet, 2 settled tint. Rise and fall times in seconds of world time.
export const COVER_RISE = [120, 20, 90];
export const COVER_FALL = [180, 60, 180];
// Effect kinds (uCover.w): what channel 2 draws. On tops: petals (pink speckles on grass and leaves),
// dust (sandy tint), ash (grey dusting), embers (black specks), motes (violet sparkle). On whole
// blocks: fireflies (grass and leaves glow at night), embers (lava and magma pulse brighter),
// bubbles (liquid surfaces shimmer more).
export const TINT_KIND = { petals: 1, dust: 2, ash: 3, embers: 4, motes: 5, starfall: 5, fireflies: 6, bubbles: 7 };
export function channelOf(kind) {
  if (kind === 'snow') return 0;
  if (kind === 'rain') return 1;
  return TINT_KIND[kind] ? 2 : -1;
}

// Amount after tau seconds from l0, while the channel's weather is on or off.
export function stepLevel(l0, on, tau, ch) {
  return on ? Math.min(1, l0 + tau / COVER_RISE[ch]) : Math.max(0, l0 - tau / COVER_FALL[ch]);
}

// The exact amounts on face f at world time t: out = [snow, wet, tint, tintKind]. kindOf(f, period)
// gives the weather kind (default: the sim's own, weatherKind).
export function coverAt(state, f, t, out = [0, 0, 0, 0], kindOf = (ff, p) => weatherKind(state, ff, p)) {
  const p = weatherPeriod(f, t), W = GAME.weatherSec;
  const tau = t - (p * W - f * W / 6);
  return coverFrom(kindOf(f, p - 1), kindOf(f, p), tau, out);
}
export function coverFrom(prev, cur, tau, out = [0, 0, 0, 0]) {
  const cp = channelOf(prev), cc = channelOf(cur);
  for (let ch = 0; ch < 3; ch++) out[ch] = stepLevel(cp === ch ? 1 : 0, cc === ch, tau, ch);
  out[3] = TINT_KIND[cur] || TINT_KIND[prev] || 0;
  return out;
}

// Per-frame tracker for the renderer (no allocation per frame).
export class CoverTrack {
  constructor() {
    this.v = new Float32Array(24);   // per face: snow, wet, tint, tint kind (render.js copies it to uCover)
    this.acc = new Float32Array(18); // per face: seconds of snow, rain, tint weather this session (only grows)
    this.state = null; this.t = NaN; this.free = false;
    this._p = new Float64Array(6).fill(NaN); this._cur = Array(6).fill('clear'); this._prev = Array(6).fill('clear');
    this._x = [0, 0, 0, 0];
  }
  // The sim's kind on face f now (cached per period: two rng draws when a period changes).
  _sim(state, f, t) {
    const p = weatherPeriod(f, t);
    if (p !== this._p[f]) {
      this._prev[f] = p === this._p[f] + 1 ? this._cur[f] : weatherKind(state, f, p - 1);
      this._cur[f] = weatherKind(state, f, p);
      this._p[f] = p;
    }
    return this._cur[f];
  }
  // override: the kind shown on every face (ambient.weatherOverride), or null for the sim's weather.
  update(state, override = null) {
    if (state !== this.state || (state && state._w !== this._w)) { this.state = state; this._w = state && state._w; this.t = NaN; this.free = false; this._p.fill(NaN); }
    if (!state) return this;
    const t = state.level.time;
    const dt = Number.isFinite(this.t) ? Math.max(0, t - this.t) : 0;
    this.t = t;
    if (override) this.free = true;
    const W = GAME.weatherSec, v = this.v, x = this._x;
    let near = true;
    for (let f = 0; f < 6; f++) {
      const sim = this._sim(state, f, t);
      const kind = override || sim, ch = channelOf(kind);
      if (ch >= 0) this.acc[f * 3 + ch] += dt;
      coverFrom(this._prev[f], sim, t - (this._p[f] * W - f * W / 6), x);
      if (!this.free) { v.set(x, f * 4); continue; }
      for (let c = 0; c < 3; c++) {
        v[f * 4 + c] = stepLevel(v[f * 4 + c], ch === c, dt, c);
        if (!override && Math.abs(v[f * 4 + c] - x[c]) > 0.01) near = false;
      }
      if (TINT_KIND[kind]) v[f * 4 + 3] = TINT_KIND[kind];
      else if (!override && v[f * 4 + 2] <= 0) v[f * 4 + 3] = x[3];
    }
    if (!override && this.free && near) { this.free = false; for (let f = 0; f < 6; f++) { coverFrom(this._prev[f], this._cur[f], t - (this._p[f] * W - f * W / 6), x); v.set(x, f * 4); } }
    return this;
  }
}
