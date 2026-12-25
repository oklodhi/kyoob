// W3 golden scenario: the W1 scenario's start (seed w1-golden, a family-0 storm world, 5 crew) with
// lightning ON: 10 min of 1 s steps, then 6 h of offline catch-up. Records every strike (time, face,
// cell, shards) and the end sums, so any change to when or where lightning strikes, or to what a
// strike does to the rest of the run, shows here. (That strikes consume no other stream is checked
// directly in test/lightning.test.js: the same run with and without strikes, no crew.)
export function scenarioW3(S, Wd, cyrb53) {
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
  const sum = (s) => ({ rng: s.level.rng.slice(), dealt: +s.level.dealt.toFixed(6), shards: +s.persist.shards.toFixed(6), blocks: s.persist.stats.blocks, lightning: s.persist.stats.lightning || 0, units: s.level.units.length });
  const strikesOf = (evs) => evs.filter((e) => e.kind === 'lightning').map((e) => [e.t, e.face, e.cell, +e.shards.toFixed(6)]);
  const out = {};
  const a = start();
  let evs = [], ev = [];
  const mins = []; // hashed per minute exactly as the W1 scenario: equal to w1.json's until the first strike
  for (let k = 0; k < 600; k++) {
    S.step(a, 1, { online: true, night: k % 300 > 150, now: 1 });
    evs.push(...a.events); ev.push(...a.events.map((e) => JSON.stringify(e))); a.events.length = 0;
    if (k % 60 === 59) { mins.push(cyrb53(ev.join('|'))); ev = []; }
  }
  out.steps = { strikes: strikesOf(evs), minutes: mins, events: cyrb53(evs.map((e) => JSON.stringify(e)).join('|')), ...sum(a) };
  const b = start();
  S.catchUp(b, 6 * 3600, { now: 1 });
  out.catchUp = { strikes: strikesOf(b.events), events: cyrb53(b.events.map((e) => JSON.stringify(e)).join('|')), ...sum(b) };
  return out;
}
