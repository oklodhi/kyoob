// QoL Q20: one version number. package.json is the source; build.js puts it in the Settings label
// (__VERSION__); the CHANGELOG's top entry names the same version. The CHANGELOG is written by the
// ship script in the release checkout, so it is checked only where the file exists.
// Needs a build first (node build.js), like the browser tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
const pkg = JSON.parse(fs.readFileSync(new URL('package.json', root), 'utf8')).version;
// The label in a built page: "Kyoob ${X} · offline", and the constant X the build baked in.
const label = (file) => {
  const html = fs.readFileSync(new URL(file, root), 'utf8');
  const v = /Kyoob \$\{([\w$]+)\} (?:·|\\xB7) offline/.exec(html);
  if (!v) return null;
  const m = new RegExp(`(?:\\b|var |,)${v[1].replace(/\$/g, '\\$')}\\s*=\\s*(?:true \\? )?"([^"]+)"`).exec(html);
  return m && m[1];
};

test('version: package.json is a release version', () => {
  assert.match(pkg, /^\d+\.\d+\.\d+$/);
});

test('version: the Settings label equals package.json (built page and dev page)', () => {
  assert.equal(label('dist/index.html'), pkg, 'dist/index.html (run node build.js first)');
  assert.equal(label('dev-build/index.html'), pkg, 'dev-build/index.html');
});

test('version: Settings renders the label with the version (source)', async () => {
  globalThis.__VERSION__ = pkg; // what build.js defines
  const { UI } = await import('../src/ui.js');
  const S = await import('../src/sim.js');
  const s = S.newRun('q20');
  const fake = Object.assign(Object.create(UI.prototype), { state: s });
  const html = UI.prototype.settingsHTML.call(fake, s);
  assert.match(html, new RegExp(`id="version"[^>]*>Kyoob ${pkg.replace(/\./g, '\\.')} · offline`));
});

const changelog = new URL('CHANGELOG.md', root);
test('version: the CHANGELOG top entry equals package.json', { skip: !fs.existsSync(changelog) && 'no CHANGELOG.md in this checkout' }, () => {
  // CHANGELOG.md is a table, newest row first: | [v0.6.62](docs/releases/v0.6.62.md) | date | TL;DR |
  const m = /^\|\s*\[v(\d+\.\d+\.\d+)\]/m.exec(fs.readFileSync(changelog, 'utf8'));
  assert.ok(m, 'a version row in CHANGELOG.md');
  assert.equal(m[1], pkg, 'the top CHANGELOG entry');
});
