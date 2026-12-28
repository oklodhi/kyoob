// Kyoob: all sound is made with Web Audio. No files, no network.
const SOUND_OF = {
  soft: ['grass', 'dirt', 'mud', 'clay', 'moss', 'soul soil'],
  grain: ['sand', 'gravel', 'snow'],
  stone: ['stone', 'sandstone', 'terracotta', 'deepslate', 'sculk', 'netherrack', 'blackstone', 'basalt', 'end stone', 'purpur', 'obsidian', 'void stone', 'cobble', 'bricks', 'core'],
  ore: ['coal ore', 'iron ore', 'gold ore', 'diamond ore', 'quartz ore'],
  gem: ['emerald', 'void crystal'],
  glass: ['ice', 'packed ice', 'glass'],
  wood: ['log', 'planks', 'mushroom', 'cactus'],
  leaf: ['leaves'],
  water: ['water', 'toxic'],
  lava: ['lava', 'magma'],
};
const CATEGORY = {};
for (const [k, list] of Object.entries(SOUND_OF)) for (const m of list) CATEGORY[m] = k;
export const soundCategory = (mat) => CATEGORY[mat] || 'stone';

// Each material gets its own voice: its category sound, tuned by a pitch and a brightness
// from its name, so no two blocks sound the same. Some materials have hand-set voices.
const VOICE_SET = {
  grass: [1.0, 0.9], dirt: [0.85, 0.7], mud: [0.6, 0.5], snow: [1.3, 1.3], sand: [1.15, 1.2], gravel: [0.9, 1.0],
  stone: [1.0, 1.0], deepslate: [0.72, 0.8], obsidian: [0.55, 1.2], 'end stone': [1.2, 0.9], netherrack: [0.8, 0.7],
  ice: [1.25, 1.3], glass: [1.5, 1.5], water: [1.0, 1.0], lava: [0.7, 0.8], toxic: [1.3, 1.1], log: [0.85, 0.8], planks: [1.1, 1.0],
  'diamond ore': [1.5, 1.4], 'gold ore': [1.3, 1.2], 'iron ore': [1.1, 1.0], 'coal ore': [0.9, 0.8], emerald: [1.2, 1.3], 'void crystal': [0.8, 1.6],
};
export function voiceOf(mat) {
  if (VOICE_SET[mat]) return VOICE_SET[mat];
  let h = 7;
  for (const ch of mat) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return [0.75 + (h % 1000) / 1000 * 0.6, 0.8 + ((h >> 10) % 1000) / 1000 * 0.5];
}

// Music: one key and mood per family.
const FAMILY_MUSIC = [
  { root: 60, scale: [0, 2, 4, 7, 9], prog: [0, 5, 3, 4], tempo: 78 },  // Greenlands: bright pentatonic
  { root: 57, scale: [0, 2, 4, 7, 9], prog: [0, 3, 5, 4], tempo: 74 },
  { root: 62, scale: [0, 2, 4, 7, 9], prog: [0, 4, 5, 3], tempo: 82 },
  { root: 64, scale: [0, 2, 4, 7, 11], prog: [0, 5, 3, 4], tempo: 70 }, // Frostlands: airy
  { root: 55, scale: [0, 2, 3, 7, 9], prog: [0, 3, 4, 5], tempo: 68 },  // Deeps: dorian
  { root: 52, scale: [0, 3, 5, 7, 10], prog: [0, 5, 3, 6], tempo: 72 }, // Nethr: minor
  { root: 50, scale: [0, 1, 5, 7, 10], prog: [0, 6, 5, 3], tempo: 70 },
  { root: 59, scale: [0, 2, 5, 7, 11], prog: [0, 4, 2, 5], tempo: 64 }, // Endlands: dreamy
  { root: 48, scale: [0, 3, 7, 10, 14], prog: [0, 0, 5, 3], tempo: 58 }, // Void: sparse
];
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export class Audio {
  constructor() {
    this.ctx = null;
    this.sound = true;
    this.music = true;
    this.family = 0;
    this.lastHit = 0;
  }

  // Browsers need a user gesture before sound starts.
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = 0.8; this.master.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.gain.value = this.sound ? 0.55 : 0; this.sfx.connect(this.master);
    this.mus = c.createGain(); this.mus.gain.value = this.music ? 0.22 : 0;
    // The duck gain sits after the music volume, so ducking never fights the music setting.
    this.duckG = c.createGain(); this.duckG.gain.value = 1;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
    this.mus.connect(this.duckG); this.duckG.connect(lp); lp.connect(this.master);
    // A short noise buffer for every noisy sound.
    const len = c.sampleRate;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this._startMusic();
  }

  // Lower the music for a moment (a rare scene's sting plays over it), then bring it back.
  duck(sec = 3.5, level = 0.25) {
    if (!this.ctx || !this.duckG) return;
    const g = this.duckG.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(level, t + 0.25);
    g.setValueAtTime(level, t + sec);
    g.linearRampToValueAtTime(1, t + sec + 1.2);
  }

  setSound(on) { this.sound = on; if (this.sfx) this.sfx.gain.value = on ? 0.55 : 0; }
  setMusic(on) { this.music = on; if (this.mus) this.mus.gain.value = on ? 0.22 : 0; }
  setFamily(f) { this.family = f; this.bar = 0; }
  suspend(yes) { if (!this.ctx) return; if (yes) this.ctx.suspend(); else this.ctx.resume(); }

  _noise(t, dur, freq, q, gain, type = 'bandpass', dest = this.sfx) {
    const c = this.ctx, src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true; // the buffer is 1 s: a longer sound (the dragon's 2.2 s breath) loops it, never cut short
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
  }

  _tone(t, dur, f0, f1, gain, type = 'sine', dest = this.sfx) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.02);
  }

  // A hit or a break on a material. Crew hits are quieter and rate-limited.
  hit(mat, opts = {}) {
    if (!this.ctx || !this.sound) return;
    const c = this.ctx, t = c.currentTime;
    if (opts.crew) { if (t - this.lastHit < 0.09) return; this.lastHit = t; }
    const v = (opts.crew ? 0.35 : 1) * (opts.brk ? 1.3 : 1);
    const [pitch, bright] = voiceOf(mat);
    const p = pitch * (0.96 + Math.random() * 0.08);
    switch (soundCategory(mat)) {
      case 'soft': this._noise(t, 0.12, 380 * p * bright, 1.2, 0.5 * v, 'lowpass'); this._tone(t, 0.08, 140 * p, 90, 0.25 * v); break;
      case 'grain': for (let k = 0; k < 3; k++) this._noise(t + k * 0.025, 0.05, 2200 * p * bright, 1.5, 0.22 * v); break;
      case 'stone': this._noise(t, 0.07, 1500 * p * bright, 2, 0.4 * v); this._tone(t, 0.05, 420 * p, 260, 0.2 * v, 'triangle'); break;
      case 'ore': this._noise(t, 0.06, 1500 * p, 2, 0.35 * v); this._tone(t, 0.35, 1320 * p, 1320 * p, 0.12 * v, 'sine'); break;
      case 'gem': this._tone(t, 0.5, 1760 * p, 1760 * p, 0.14 * v); this._tone(t + 0.04, 0.4, 2637 * p, 2637 * p, 0.08 * v); break;
      case 'glass': this._tone(t, 0.25, 2093 * p, 1900 * p, 0.12 * v, 'triangle'); this._noise(t, 0.05, 5000, 3, 0.18 * v); break;
      case 'wood': this._tone(t, 0.1, 230 * p, 180 * p, 0.35 * v, 'triangle'); this._noise(t, 0.05, 900 * p, 4, 0.25 * v); break;
      case 'leaf': this._noise(t, 0.16, 4200 * p, 0.8, 0.22 * v, 'highpass'); break;
      case 'water': this._tone(t, 0.14, 300 * p, 900 * p, 0.25 * v); this._noise(t + 0.02, 0.2, 1800, 0.7, 0.18 * v); break;
      case 'lava': this._noise(t, 0.35, 6000, 0.6, 0.12 * v, 'highpass'); this._tone(t, 0.12, 90, 60, 0.3 * v); break;
    }
    if (opts.brk) this._noise(t + 0.03, 0.22, 600 * p, 0.8, 0.25 * v, 'lowpass');
  }

  ui(kind) {
    if (!this.ctx || !this.sound) return;
    const t = this.ctx.currentTime;
    if (kind === 'tap') this._tone(t, 0.06, 880, 660, 0.08);
    else if (kind === 'open') this._noise(t, 0.18, 1200, 0.5, 0.08, 'bandpass');
    else if (kind === 'place') { this._tone(t, 0.1, 523, 784, 0.12); this._tone(t + 0.07, 0.12, 784, 784, 0.1); }
    else if (kind === 'deny') this._tone(t, 0.12, 220, 180, 0.12, 'triangle');
    else if (kind === 'reward') [523, 659, 784, 1047].forEach((f, i) => this._tone(t + i * 0.08, 0.3, f, f, 0.1));
    else if (kind === 'achievement') [784, 988, 1175].forEach((f, i) => this._tone(t + i * 0.07, 0.35, f, f, 0.09, 'triangle'));
    else if (kind === 'rare') [392, 523, 659, 784, 1047, 1319].forEach((f, i) => this._tone(t + i * 0.12, 0.8, f, f, 0.07));
    else if (kind === 'chest') { this._noise(t, 0.2, 700, 1, 0.2); [659, 880, 1175].forEach((f, i) => this._tone(t + 0.1 + i * 0.06, 0.3, f, f, 0.1)); }
    else if (kind === 'guard') this._tone(t, 0.4, 140, 90, 0.2, 'sawtooth');
    else if (kind === 'knock') { for (const k of [0, 0.16]) { this._tone(t + k, 0.07, 190, 150, 0.3, 'triangle'); this._noise(t + k, 0.05, 900, 3, 0.25); } }
    else if (kind === 'drop') { this._tone(t, 0.6, 1400, 300, 0.07); this._noise(t, 0.5, 3000, 0.6, 0.05, 'highpass'); }
    else if (kind === 'land') { this._tone(t, 0.18, 120, 60, 0.28); this._noise(t, 0.2, 500, 0.8, 0.2, 'lowpass'); [784, 1175, 1568].forEach((f, i) => this._tone(t + 0.05 + i * 0.05, 0.3, f, f, 0.06)); }
    else if (kind === 'landSoft') { this._tone(t, 0.12, 150, 80, 0.16); this._noise(t, 0.14, 420, 0.8, 0.12, 'lowpass'); }
    else if (kind === 'press') this._tone(t, 0.04, 1200, 900, 0.05, 'triangle');
    else if (kind === 'bird') { this._tone(t, 0.08, 2400, 3200, 0.05); this._tone(t + 0.09, 0.07, 2600, 3400, 0.04); this._noise(t, 0.15, 3000, 1, 0.05); }
    else if (kind === 'cloud') { this._noise(t, 0.25, 900, 0.7, 0.12, 'lowpass'); this._tone(t, 0.12, 300, 420, 0.05); }
    else if (kind === 'poof') { this._noise(t, 0.45, 1400, 0.5, 0.22, 'lowpass'); this._tone(t, 0.18, 600, 200, 0.08); [880, 1320].forEach((f, i) => this._tone(t + 0.08 + i * 0.06, 0.2, f, f, 0.05)); }
    else if (kind === 'guardHit') { this._noise(t, 0.08, 700, 2, 0.3); this._tone(t, 0.12, 220, 150, 0.15, 'square'); }
    else if (kind === 'claim') [659, 880, 1175, 1568].forEach((f, i) => this._tone(t + i * 0.05, 0.25, f, f, 0.08));
    else if (kind === 'found') [523, 784, 1047].forEach((f, i) => this._tone(t + i * 0.06, 0.3, f, f, 0.08, 'triangle'));
    else if (kind === 'splash') { this._noise(t, 0.28, 1800, 0.8, 0.14, 'bandpass'); this._tone(t, 0.14, 520, 260, 0.05); this._tone(t + 0.08, 0.1, 900, 1300, 0.03); }
    else if (kind === 'slosh') { this._noise(t, 0.45, 900, 0.7, 0.2, 'lowpass'); this._tone(t, 0.22, 330, 140, 0.08); this._noise(t + 0.1, 0.3, 2200, 0.8, 0.08, 'bandpass'); } // R9-L: a liquid cell scooped away
    else if (kind === 'clink') {
      // L4: a glass block shatters. A short, quiet high ring; at most one per 0.12 s.
      if (t - (this.lastClink || 0) < 0.12) return;
      this.lastClink = t;
      this._tone(t, 0.32, 2637, 2600, 0.035, 'sine'); this._tone(t + 0.03, 0.22, 3951, 3900, 0.02, 'sine'); this._noise(t, 0.05, 6500, 2, 0.04, 'highpass');
    }
    // X3 (design-r7 item 14): the dragon's roar (a low growl rising and falling, with breath), the
    // wanderer's flute motif (a soft pentatonic phrase, after the rare sting).
    else if (kind === 'roar') { this._tone(t + 1, 1.3, 90, 150, 0.18, 'sawtooth'); this._tone(t + 2.3, 0.9, 150, 70, 0.14, 'sawtooth'); this._noise(t + 1, 2.2, 380, 0.7, 0.16, 'lowpass'); }
    else if (kind === 'flute') [784, 880, 1047, 880, 784, 659, 784].forEach((f, i) => this._tone(t + 1 + i * 0.32, i === 6 ? 0.9 : 0.36, f, f * 1.003, 0.05, 'triangle'));
    // W3: thunder after a lightning strike: a crack 0.5 s later, then a low rolling rumble (main.js
    // throttles it: at most one per THUNDER_GAP).
    else if (kind === 'thunder') {
      this._noise(t + 0.5, 0.18, 2400, 0.7, 0.16, 'bandpass');
      this._noise(t + 0.55, 2.4, 160, 0.6, 0.3, 'lowpass');
      this._tone(t + 0.55, 1.6, 70, 40, 0.12, 'sine');
    }
    else if (kind === 'upgrade') { this._tone(t, 0.3, 330, 990, 0.1, 'triangle'); this._noise(t + 0.1, 0.2, 5000, 2, 0.06); }
  }

  // Generative lofi: soft piano chords, a bass note, a gentle beat and vinyl hiss.
  _startMusic() {
    this.bar = 0;
    this.nextBeat = this.ctx.currentTime + 0.2;
    this.beat = 0;
    const hiss = this.ctx.createBufferSource();
    hiss.buffer = this.noise; hiss.loop = true;
    const hf = this.ctx.createBiquadFilter(); hf.type = 'bandpass'; hf.frequency.value = 3000; hf.Q.value = 0.4;
    const hg = this.ctx.createGain(); hg.gain.value = 0.02;
    hiss.connect(hf); hf.connect(hg); hg.connect(this.mus); hiss.start();
    this.timer = setInterval(() => this._schedule(), 120);
  }

  _schedule() {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const m = FAMILY_MUSIC[this.family] || FAMILY_MUSIC[0];
    const spb = 60 / m.tempo / 2; // eighth notes
    while (this.nextBeat < c.currentTime + 0.5) {
      const t = this.nextBeat, b = this.beat % 16;
      const chordDeg = m.prog[Math.floor(this.beat / 16) % m.prog.length];
      const chord = [0, 2, 4].map((k) => m.root + m.scale[(chordDeg + k) % 5] + 12 * Math.floor((chordDeg + k) / 5));
      if (b === 0) {
        chord.forEach((n, i) => this._pad(t + i * 0.03, spb * 15, midi(n), 0.05));
        this._tone(t, spb * 7, midi(chord[0] - 24), midi(chord[0] - 24), 0.16, 'sine', this.mus);
      }
      if (b === 8) this._tone(t, spb * 7, midi(chord[0] - 24 + 7), midi(chord[0] - 24 + 7), 0.12, 'sine', this.mus);
      // Melody: sparse notes from the scale, in a seeded but changing pattern.
      if ((b % 3 === 0 || b === 10) && Math.random() < 0.55) {
        const n = m.root + 12 + m.scale[Math.floor(Math.random() * 5)];
        this._pad(t + (b % 2 ? spb * 0.12 : 0), spb * 2.5, midi(n), 0.045);
      }
      // Beat: soft kick on 1 and 3, a closed hat on off-beats (swung).
      if (this.family !== 8) {
        if (b === 0 || b === 8 || b === 11) this._tone(t, 0.18, 110, 45, 0.2, 'sine', this.mus);
        if (b === 4 || b === 12) this._noise(t, 0.12, 1800, 0.6, 0.06, 'bandpass', this.mus);
        if (b % 2 === 1) this._noise(t + spb * 0.16, 0.03, 8000, 1, 0.025, 'highpass', this.mus);
      }
      this.nextBeat += spb;
      this.beat++;
    }
  }

  _pad(t, dur, f, gain) {
    const c = this.ctx;
    const o1 = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain();
    o1.type = 'sine'; o2.type = 'triangle';
    o1.frequency.value = f; o2.frequency.value = f * 2.003;
    const g2 = c.createGain(); g2.gain.value = 0.25;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o1.connect(g); o2.connect(g2); g2.connect(g); g.connect(this.mus);
    o1.start(t); o2.start(t); o1.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }
}
