// Fills a template's tokens from a pack: @@dotted.key@@ (a value of pack.json), @@file:name@@ (a file of the pack's fragments/ folder)
// and __PK_dotted.key__ (a string value, for .js files). One implementation: lib/pack.mjs (the build) and lib/pack-check.mjs (the checker) both use it.
import fs from 'node:fs';
import path from 'node:path';

export function makeFill(dir, P) {
  const at = (rel) => path.join(dir, rel);
  const pick = (key) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), P);
  function fill(text) {
    return text
      .replace(/@@file:([\w.-]+)@@/g, (m, f) => fs.readFileSync(at(path.join('fragments', f)), 'utf8'))
      .replace(/@@([\w.]+)@@/g, (m, k) => { const v = pick(k); if (typeof v !== 'string' && typeof v !== 'number') throw new Error(`pack.json has no value for ${k}`); return String(v); })
      .replace(/__PK_(\w+)__/g, (m, k) => { const v = pick(k); if (typeof v !== 'string') throw new Error(`pack.json has no value for ${k}`); return v; });
  }
  const read = (file) => fill(fs.readFileSync(file, 'utf8'));
  // fs with every text read filled: the freshness hash of the markup is taken over the filled text
  const fillFs = (real) => ({ ...real, readFileSync: (f, enc) => (enc ? fill(real.readFileSync(f, enc)) : real.readFileSync(f)) });
  return { at, pick, fill, read, fillFs };
}
