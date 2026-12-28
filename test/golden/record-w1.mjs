// Records w1.json from a build: node test/golden/record-w1.mjs <path to that build's src>
// (w1.json in this folder was recorded from the pre-W1 build, and again at R9-L 0.6.72: liquids are dug.)
import { writeFileSync } from 'node:fs';
import { scenario } from './w1-scenario.js';
const src = process.argv[2];
const S = await import(`${src}/sim.js`), Wd = await import(`${src}/world.js`), { cyrb53 } = await import(`${src}/rng.js`);
const out = scenario(S, Wd, cyrb53);
const file = process.argv[3] || new URL('./w1.json', import.meta.url);
writeFileSync(file, JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(out).slice(0, 300));
