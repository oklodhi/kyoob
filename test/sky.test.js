// S1 planet skies (design-r7 item 11): skyFor infers each biome's sky from its own blocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BIOMES, FAMILIES, MAT_COLORS, MAT_GLOW } from '../src/data.js';
import { skyFor, hexToHsl, hslToHex, luminance, liquidShare, SKY_L, SKY_FLOOR } from '../src/sky.js';
import { generateWorld } from '../src/world.js';

const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
const L = (hex) => hexToHsl(hex).l;

test('sky: hsl round trip', () => {
  for (const hex of ['#7fc46a', '#2b2440', '#ead9a0', '#ff7a1a']) {
    const { h, s, l } = hexToHsl(hex), back = hslToHex(h, s, l);
    for (let i = 1; i < 7; i += 2) assert.ok(Math.abs(parseInt(hex.slice(i, i + 2), 16) - parseInt(back.slice(i, i + 2), 16)) <= 1, `${hex} -> ${back}`);
  }
});

test('sky: lightness bands for all 66 biomes', () => {
  assert.equal(BIOMES.length, 66);
  BIOMES.forEach((b, id) => {
    const s = skyFor(id);
    for (const c of s.night) assert.ok(L(c) >= 0.05 && L(c) <= 0.13, `${b.name} night ${c} L ${L(c)}`);
    const hi = (s.dark ? SKY_L.dusk : SKY_L.day)[1], lo = SKY_FLOOR[s.dark ? 'dusk' : 'day'];
    for (const c of s.day) assert.ok(L(c) >= lo - 0.01 && L(c) <= hi + 0.01, `${b.name} day ${c}`);
    if (!s.dark) for (const c of s.day) assert.ok(L(c) >= 0.55 && L(c) <= 0.78, `${b.name} light day ${c}`);
  });
});

test('sky: no sky color is brighter than a grey of its band\'s lightness (white UI text on dark-UI worlds)', () => {
  BIOMES.forEach((b, id) => {
    const s = skyFor(id), D = s.dark ? SKY_L.dusk : SKY_L.day, fD = SKY_FLOOR[s.dark ? 'dusk' : 'day'];
    const ok = (c, l, floor) => luminance(c) <= luminance(hslToHex(0, 0, l)) + 0.004 || L(c) <= floor + 0.01; // brighter only when held at the floor
    for (const [c, l] of [[s.day[0], D[0]], [s.day[1], D[1]]]) assert.ok(ok(c, l, fD), `${b.name} day ${c}`);
    for (const [c, l] of [[s.night[0], SKY_L.night[0]], [s.night[1], SKY_L.night[1]]]) assert.ok(ok(c, l, SKY_FLOOR.night), `${b.name} night ${c}`);
    // The dark-UI worlds' dusk is never held at the floor: white text always gets the cap.
    if (s.dark) for (const [c, l] of [[s.day[0], D[0]], [s.day[1], D[1]]]) assert.ok(luminance(c) <= luminance(hslToHex(0, 0, l)) + 0.004, `${b.name} dusk ${c}`);
  });
});

test('sky: the hue is the planet\'s own color (from its blocks, not a table)', () => {
  BIOMES.forEach((b, id) => {
    const s = skyFor(id), f = FAMILIES[b.family];
    assert.ok([b.top, f.soil, f.stone, f.deep, f.liquid].includes(s.source), `${b.name} source ${s.source}`);
    const src = hexToHsl(MAT_COLORS[s.source][0]);
    for (const c of [...s.day, ...s.night]) assert.ok(hueDist(hexToHsl(c).h, src.h) < 6, `${b.name} ${c} vs ${s.source}`);
    // A top block with a real color sets the hue itself.
    if (hexToHsl(MAT_COLORS[b.top][0]).s >= 0.15) assert.equal(s.source, b.top);
    assert.equal(s.dark, (MAT_GLOW[f.liquid] || 0) > 0);
  });
});

test('sky: different families differ in hue by >= 20 degrees on average', () => {
  let sum = 0, n = 0;
  for (let a = 0; a < BIOMES.length; a++) for (let b = a + 1; b < BIOMES.length; b++) {
    if (BIOMES[a].family === BIOMES[b].family) continue;
    sum += hueDist(skyFor(a).hue, skyFor(b).hue); n++;
  }
  assert.ok(sum / n >= 20, `average ${sum / n}`);
});

test('sky: the dark UI worlds are the ones with glowing seas (same as the old family >= 5 rule)', () => {
  BIOMES.forEach((b, id) => assert.equal(skyFor(id).dark, b.family >= 5, b.name));
});

test('sky: examples from the design read as intended', () => {
  const by = (name) => skyFor(BIOMES.findIndex((b) => b.name === name));
  const h = (name) => by(name).hue;
  assert.ok(h('Playnes') > 80 && h('Playnes') < 160, 'Greenlands green');
  assert.ok(h('Dezert') > 25 && h('Dezert') < 60, 'Dezert amber');
  assert.ok(h('Snoay Playnes') > 190 && h('Snoay Playnes') < 235, 'Frostlands icy blue');
  assert.ok(hueDist(h('Nethr Wastes'), 0) < 15, 'Nethr red');
  assert.ok(h('Teh Void') > 240 && h('Teh Void') < 290 && hueDist(hexToHsl(by('Teh Void').nebula).h, 265) < 25, 'Void violet, violet nebula');
});

test('sky: the nebula follows what leads the planet: land, or a glowing sea; never a water sea', () => {
  const seen = {};
  BIOMES.forEach((b, id) => {
    const w = generateWorld('sky-test', 3, id), share = liquidShare(w);
    assert.ok(share > 0 && share < 0.5, `${b.name} liquid share ${share}`);
    const s = skyFor(id, share), f = FAMILIES[b.family], glow = MAT_GLOW[f.liquid] || 0;
    if (!glow) assert.equal(s.lead, 'land', `${b.name}: water never leads (share ${share.toFixed(3)})`);
    if (s.lead === 'land') assert.ok(hueDist(hexToHsl(s.nebula).h, s.hue) < 20, `${b.name}: land nebula ${s.nebula} has the sky hue`);
    seen[b.name] = s;
  });
  const nh = hexToHsl(seen['Nethr Wastes'].nebula).h;
  assert.ok(hueDist(nh, 0) < 35, `Nethr nebula red or lava orange: ${seen['Nethr Wastes'].nebula}`);
  const dz = hexToHsl(seen['Dezert'].nebula).h;
  assert.ok(dz > 20 && dz < 70, `Dezert nebula warm: ${seen['Dezert'].nebula}`);
});
