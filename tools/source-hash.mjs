// Hash of the source files that decide how the baked model icons look (models, the icon studio).
// The data hash in src/icons3d.js (atlasHash) misses code changes such as corner rounding,
// materials or the render setup; this one catches them. Node only (the page cannot read sources).
import fs from 'node:fs';

export const ICON_SOURCES = ['src/models.js', 'src/icons3d.js'];

export function sourceHash(root = new URL('..', import.meta.url)) {
  let h = 0x811c9dc5;
  for (const f of ICON_SOURCES) {
    const text = fs.readFileSync(new URL(f, root), 'utf8').replace(/\r\n/g, '\n');
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  }
  return h.toString(16).padStart(8, '0');
}
