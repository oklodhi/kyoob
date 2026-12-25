// W1 golden scenario: sim-level outcomes for a fixed seed (crew hits, drops, chest and event rolls,
// the level rng stream). The golden file was recorded from the pre-W1 build (record-w1.mjs); the
// weather must not change any of it. Takes the sim and world modules, so the recorder can run it
// on any build. W3: lightning is a rule change (a strike breaks a block, so later crew work differs);
// the scenario runs with env.lightning = false (older builds ignore the flag), which shows that the
// strike stream moves no other stream. test/lightning.test.js covers the strikes themselves.
export function scenario(S, Wd, cyrb53) {
  const airNextTo = (s, cell) => {
    const w = s._w, [x, y, z] = Wd.coords(w, cell);
    for (const [dx, dy, dz] of Wd.NEIGHBORS6) {
      const j = (x + dx) + w.G * ((y + dy) + w.G * (z + dz));
      if (w.type[j] === 0 && w.reach[j]) return j;
    }
    return -1;
  };
  const start = () => {
    const s = S.newRun('w1-golden');
    s.persist.shards = 1e12;
    const f = [...s._w.frontier];
    [[0, 2], [1, 2], [2, 1]].forEach(([type, n], k) => { for (let i = 0; i < n; i++) S.placeCrew(s, type, airNextTo(s, f[(k * 97 + i * 53) % f.length])); });
    return s;
  };
  const sum = (s) => ({ rng: s.level.rng.slice(), dealt: +s.level.dealt.toFixed(6), shards: +s.persist.shards.toFixed(6), gems: s.persist.gems, stats: JSON.stringify(s.persist.stats), units: s.level.units.length });
  const out = {};
  // 10 min of 1 s steps (night half the time): every event (each break with its source, chests,
  // potions, rare events, gifts) is hashed per minute.
  const a = start();
  const mins = [];
  let ev = [];
  for (let k = 0; k < 600; k++) {
    S.step(a, 1, { online: true, night: k % 300 > 150, now: 1, lightning: false });
    ev.push(...a.events.map((e) => JSON.stringify(e))); a.events.length = 0;
    if (k % 60 === 59) { mins.push(cyrb53(ev.join('|'))); ev = []; }
  }
  out.steps = { minutes: mins, ...sum(a), next1000: cyrb53(Array.from({ length: 1000 }, () => a._rng()).join(',')) };
  // 6 h of offline catch-up (coarse steps) from the same start.
  const b = start();
  S.catchUp(b, 6 * 3600, { now: 1, lightning: false });
  out.catchUp = { ...sum(b), events: cyrb53(b.events.map((e) => JSON.stringify(e)).join('|')) };
  return out;
}
