// Deterministic random numbers. The same seed string gives the same stream.

export function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

// sfc32 generator. State is 4 uint32 values, so a save can store it.
export function makeRng(key) {
  const h = cyrb53(String(key));
  const s = [h >>> 0, (h / 4294967296) >>> 0, cyrb53(String(key), 1) >>> 0, 1];
  const rng = () => {
    let [a, b, c, d] = s;
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    const t = (a + b | 0) + d | 0;
    d = d + 1 | 0;
    a = b ^ b >>> 9;
    b = c + (c << 3) | 0;
    c = c << 21 | c >>> 11;
    c = c + t | 0;
    s[0] = a; s[1] = b; s[2] = c; s[3] = d;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i++) rng();
  rng.state = () => s.slice();
  rng.setState = (v) => { for (let i = 0; i < 4; i++) s[i] = v[i] >>> 0; };
  rng.int = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
  rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
  rng.weighted = (weights) => {
    let total = 0;
    for (const w of weights) total += w;
    let r = rng() * total;
    for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r < 0) return i; }
    return weights.length - 1;
  };
  rng.shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };
  return rng;
}

// The first n values of makeRng(key), written to out (no closures, no arrays): the same numbers,
// for hot paths that only need a few draws from many short streams (W3 lightning in a long catch-up).
export function rngFirst(key, n, out) {
  const str = String(key), h = cyrb53(str);
  let a = h >>> 0, b = (h / 4294967296) >>> 0, c = cyrb53(str, 1) >>> 0, d = 1;
  for (let i = 0; i < 12 + n; i++) {
    const t = (a + b | 0) + d | 0;
    d = d + 1 | 0;
    a = (b ^ b >>> 9) >>> 0;
    b = (c + (c << 3) | 0) >>> 0;
    c = c << 21 | c >>> 11;
    c = (c + t | 0) >>> 0;
    if (i >= 12) out[i - 12] = (t >>> 0) / 4294967296;
  }
  return out;
}
