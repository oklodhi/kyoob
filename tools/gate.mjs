// The release gate: npm run gate. Runs every suite in order and stops at the first failure.
//   1. node build.js
//   2. the node tests (test/*.test.js without the balance suite: npm run balance runs that)
//   3. test/browser/run.js
//   4. test/browser/ui6.test.mjs
//   5. every test/browser/b7-*.js, in name order
// One line per suite: ok/FAIL, name, time, and the suite's own summary line. Full output of each
// suite goes to /tmp/kyoob-gate/<suite>.log; on a failure the last lines are printed too.
// Usage: npm run gate            (all)
//        npm run gate -- b7-q1   (only the suites whose name contains "b7-q1", after the build)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
process.chdir(root);
const LOGS = '/tmp/kyoob-gate';
fs.mkdirSync(LOGS, { recursive: true });
const SUITE_TIMEOUT_MS = 45 * 60 * 1000; // a hung browser counts as a failure, not a hung gate (b7-sky alone takes ~15 min)
const only = process.argv[2];

const nodeTests = fs.readdirSync('test').filter((f) => f.endsWith('.test.js') && !f.includes('balance')).sort().map((f) => `test/${f}`);
const b7 = fs.readdirSync('test/browser').filter((f) => /^b7-.*\.js$/.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
const suites = [
  { name: 'build', cmd: ['build.js'] },
  { name: 'node tests', cmd: ['--test', ...nodeTests] },
  { name: 'browser run.js', cmd: ['test/browser/run.js'] },
  { name: 'ui6', cmd: ['test/browser/ui6.test.mjs'] },
  ...b7.map((f) => ({ name: f.replace(/\.js$/, ''), cmd: [`test/browser/${f}`] })),
].filter((s) => !only || s.name === 'build' || s.name.includes(only));

// The suite's own summary: the last line that reads like one.
function summary(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean).filter((l) => !l.startsWith('[agent-proxy]') && !l.startsWith('- ') && !/^(If a host|Allowed domains|Use the Read tool)/.test(l));
  const pass = lines.filter((l) => /^# (pass|fail|skipped) \d+/.test(l));
  if (pass.length) return pass.map((l) => l.slice(2)).join(', ');
  const m = [...lines].reverse().find((l) => /passed|^ok\b|^PASS|^Built:|^FAIL/.test(l));
  return (m || lines[lines.length - 1] || '').replace(/\s*[{[].*$/, '').slice(0, 100); // no JSON dump
}

function run(s) {
  return new Promise((done) => {
    const t0 = Date.now();
    const log = path.join(LOGS, `${s.name.replace(/[^\w.-]+/g, '_')}.log`);
    const out = fs.createWriteStream(log);
    let text = '';
    const p = spawn(process.execPath, s.cmd, { cwd: root, env: process.env });
    const take = (d) => { out.write(d); text += d; if (text.length > 2e6) text = text.slice(-1e6); };
    p.stdout.on('data', take); p.stderr.on('data', take);
    const timer = setTimeout(() => { take(`\n[gate] timed out after ${SUITE_TIMEOUT_MS / 60000} min\n`); p.kill('SIGKILL'); }, SUITE_TIMEOUT_MS);
    p.on('close', (code) => { clearTimeout(timer); out.end(); done({ ok: code === 0, code, ms: Date.now() - t0, text, log }); });
  });
}

const t0 = Date.now();
let n = 0;
for (const s of suites) {
  const r = await run(s);
  n++;
  const secs = (r.ms / 1000).toFixed(1).padStart(6);
  console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${s.name.padEnd(22)} ${secs} s  ${summary(r.text)}`);
  if (!r.ok) {
    const tail = r.text.split('\n').filter((l) => l.trim() && !l.startsWith('[agent-proxy]')).slice(-15).join('\n');
    console.log(`\n--- last lines (full log: ${r.log}) ---\n${tail}\n`);
    console.log(`gate FAILED at ${s.name} (${n} of ${suites.length} suites ran, ${((Date.now() - t0) / 60000).toFixed(1)} min)`);
    process.exit(1);
  }
}
console.log(`\ngate passed: ${n} suites in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
