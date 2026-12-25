// Records w3.json from a build: node test/golden/record-w3.mjs <path to that build's src>
import { writeFileSync } from 'node:fs';
import { scenarioW3 } from './w3-scenario.js';
const src = process.argv[2];
const S = await import(`${src}/sim.js`), Wd = await import(`${src}/world.js`), { cyrb53 } = await import(`${src}/rng.js`);
const out = scenarioW3(S, Wd, cyrb53);
writeFileSync(process.argv[3] || new URL('./w3.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(out.steps.strikes.length, 'strikes in 10 min;', out.catchUp.strikes.length, 'in 6 h catch-up');
