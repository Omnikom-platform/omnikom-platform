// The one scan for "no client word in the repo": used by test/no-client-words.test.mjs and by factory/looks/test/cinema-look.test.mjs (R5),
// so the two tests read the same files with the same exemption list and can never differ.
import fs from 'node:fs';
import path from 'node:path';

export const TEXT = /\.(html|js|mjs|css|json|md|txt|svg|xml)$/i;

// The only exemption: site-measure.json lists CSS line numbers ("506,507-512"). A hit that is a bare number inside
// packs/<name>/site-measure.json is a line number, not a word of a client. Nothing else is exempt.
export const EXEMPT = [{ file: /^packs\/[^/]+\/site-measure\.json$/, hit: /^\d+$/ }];

export const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const rel = (root, p) => path.relative(root, p).split(path.sep).join('/');
export const lineOf = (text, i) => text.slice(0, i).split('\n').length;

// every text file under root (absolute paths)
export function textFiles(root) {
  const out = [];
  (function walk(d) { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) walk(p); else if (TEXT.test(n.name)) out.push(p); } })(root);
  return out;
}

// whole-word, case-insensitive regular expression of a word list
export const wordRe = (words) => new RegExp('(?<![A-Za-z0-9])(' + words.map(esc).join('|') + ')(?![A-Za-z0-9])', 'gi');

export const exempt = (relFile, hit) => EXEMPT.some((e) => e.file.test(relFile) && e.hit.test(hit));

// hits of re in every text file under root, as "relative/path:line "text"", minus the exemptions
export function scan(root, re) {
  const hits = [];
  for (const f of textFiles(root)) {
    const t = fs.readFileSync(f, 'utf8'), r = rel(root, f);
    for (const m of t.matchAll(re)) if (!exempt(r, m[0])) hits.push(r + ':' + lineOf(t, m.index) + ' "' + m[0] + '"');
  }
  return hits;
}
