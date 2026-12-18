// CLI-REACH (B18, ENFORCE-NONE job 7): every tools/**/*.mjs that runs as a program is reached by an omnikom verb or listed in
// tools/standing-orders/cli-reach-allow.txt with a reason. "Reached" = in the import graph of tools/omnikom-cli (its verbs, libs and
// registry rows: a tools/...mjs path named in any of its non-test files counts as wired).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve, relative, sep } from 'node:path';

const SKIP_DIR = new Set(['node_modules', '.git', 'test', 'tests', 'fixtures']);
const CLI = 'tools/omnikom-cli';

export function listFiles(root, rel, out = []) {
  for (const e of readdirSync(join(root, rel), { withFileTypes: true })) {
    const r = rel + '/' + e.name;
    if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) listFiles(root, r, out); }
    else out.push(r);
  }
  return out;
}

const isTool = (p) => p.endsWith('.mjs') && !p.endsWith('.test.mjs');
// a test file is never a verb's file: a test list (lib/select.mjs) names tests, and what a test imports is not wired by that
export const isTestPath = (p) => /(^|\/)(test|tests|fixtures)\//.test(p) || /\.test\.mjs$/.test(p) || /(^|\/)test-[^/]*\.mjs$/.test(p);
// a path named in a comment is not a wire: drop comment lines and trailing " // " comments before reading paths
const code = (text) => text.split(/\r?\n/).filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l)).map((l) => l.replace(/(^|\s)\/\/\s.*$/, '')).join('\n');
// a program has a main: it reads the command line or tests whether it was run directly
export const hasMain = (text) => /process\.argv|import\.meta\.main|require\.main|import\.meta\.url\s*===|process\.argv\[1\]/.test(text);

function refs(raw, from, root) {
  const out = []; const text = code(raw);
  for (const m of text.matchAll(/(?:from\s*|import\s*\(\s*|import\s+)['"](\.{1,2}\/[^'"]+)['"]/g)) out.push(relative(root, resolve(root, dirname(from), m[1])).split(sep).join('/'));
  for (const m of text.matchAll(/tools\/[\w./-]+\.mjs/g)) out.push(m[0]);
  return out;
}

export function reached(root) {
  const seeds = listFiles(root, CLI).filter((p) => /\.(mjs|json)$/.test(p) && !isTestPath(p));
  const seen = new Set(seeds);
  const queue = [...seeds];
  while (queue.length) {
    const f = queue.pop();
    if (!/\.(mjs|json)$/.test(f) || !existsSync(join(root, f))) continue;
    for (const r of refs(readFileSync(join(root, f), 'utf8'), f, root)) {
      if (!seen.has(r) && !isTestPath(r) && existsSync(join(root, r))) { seen.add(r); queue.push(r); }
    }
  }
  return seen;
}

export function unreachedPrograms(root) {
  const hit = reached(root);
  return listFiles(root, 'tools').filter(isTool).filter((p) => !hit.has(p)).filter((p) => hasMain(readFileSync(join(root, p), 'utf8'))).sort();
}

// each line: <path> | <reason>; # starts a comment
export function parseAllow(text) {
  const entries = new Map(); const problems = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const [path, ...rest] = line.split('|');
    const reason = rest.join('|').trim();
    if (!reason) problems.push(`cli-reach-allow.txt line ${i + 1}: "${path.trim()}" has no reason (write: path | reason)`);
    entries.set(path.trim(), reason);
  });
  return { entries, problems };
}

export function checkReach(root, allowText) {
  const { entries, problems } = parseAllow(allowText);
  const open = unreachedPrograms(root);
  for (const p of entries.keys()) if (!open.includes(p)) problems.push(`${p}: stale line in cli-reach-allow.txt: the file is gone, has no main, or a verb now reaches it; remove the line`);
  for (const p of open) {
    if (!entries.has(p) || !entries.get(p)) problems.push(`${p}: runs as a program but no omnikom verb reaches it (B18); wire it thin into tools/omnikom-cli (a verb or a registry.json row) or add "${p} | <reason>" to tools/standing-orders/cli-reach-allow.txt`);
  }
  return problems;
}
