// The memory schema and its fault kinds (kit plan 3.8). Pure: no import, no file read. A byte copy lives in ~/.claude/hooks/lib/memory-lint.mjs.
//   long        MEMORY.md line longer than 150 chars        untyped  note lacking front matter name, description, metadata.type in TYPES
//   big         note larger than 3,000 B                    index-lines  MEMORY.md over 60 lines    index-bytes  MEMORY.md over 8,000 B
//   near-dup    name+description word set, Jaccard >= 0.8 with an earlier note (files in name order)
export const TYPES = ['user', 'feedback', 'project', 'reference'];
export const LIMITS = { longLine: 150, bigNote: 3000, indexLines: 60, indexBytes: 8000, jaccard: 0.8 };
const bytes = s => new TextEncoder().encode(s).length;

// text of a note -> { name, description, type } (each '' when absent)
export function frontMatter(text) {
  const out = { name: '', description: '', type: '' };
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(String(text).replace(/^\uFEFF/, ''));
  if (!m) return out;
  let inMeta = false;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^(\s*)([A-Za-z_]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const [, ind, key, val] = kv;
    if (!ind) { inMeta = key === 'metadata'; if (key === 'name' || key === 'description') out[key] = val.trim(); }
    else if (inMeta && key === 'type') out.type = val.trim();
  }
  return out;
}

const words = s => new Set(String(s).toLowerCase().match(/[a-z0-9]+/g) || []);
export function jaccard(a, b) {
  if (!a.size && !b.size) return 0;
  let n = 0; for (const w of a) if (b.has(w)) n++;
  return n / (a.size + b.size - n);
}

// notes: { 'a.md': text, ... }, index: text of MEMORY.md or null -> [{ file, kind, detail }]
export function lintMemory(notes, index) {
  const faults = [];
  if (index !== null && index !== undefined) {
    const lines = String(index).split('\n'); if (lines[lines.length - 1] === '') lines.pop();
    const n = lines.filter(l => l.replace(/\r$/, '').length > LIMITS.longLine).length;
    if (n) faults.push({ file: 'MEMORY.md', kind: 'long', detail: n + ' line(s) over ' + LIMITS.longLine + ' chars' });
    if (lines.length > LIMITS.indexLines) faults.push({ file: 'MEMORY.md', kind: 'index-lines', detail: lines.length + ' > ' + LIMITS.indexLines });
    if (bytes(index) > LIMITS.indexBytes) faults.push({ file: 'MEMORY.md', kind: 'index-bytes', detail: bytes(index) + ' > ' + LIMITS.indexBytes });
  }
  const seen = [];
  for (const file of Object.keys(notes).sort()) {
    const text = notes[file], fm = frontMatter(text);
    if (!fm.name || !fm.description || !TYPES.includes(fm.type)) faults.push({ file, kind: 'untyped', detail: 'needs name, description, metadata.type in ' + TYPES.join('|') });
    if (bytes(text) > LIMITS.bigNote) faults.push({ file, kind: 'big', detail: bytes(text) + ' B > ' + LIMITS.bigNote });
    const w = words(fm.name + ' ' + fm.description);
    const twin = seen.find(s => jaccard(w, s.w) >= LIMITS.jaccard);
    if (twin && w.size) faults.push({ file, kind: 'near-dup', detail: 'like ' + twin.file });
    seen.push({ file, w });
  }
  return faults;
}
