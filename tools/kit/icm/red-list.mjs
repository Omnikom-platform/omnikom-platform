// kit icm red-list: every reader of icm/ or work/NN- (file, line, text, kind ci|cli|doc, ci-red).
//   node tools/kit/icm/red-list.mjs --out <file.tsv> [--root <repo>] [--ci-red <file of red commands, one per line>]
// ci rows = lines inside a run:/command: scalar (inline or block) of .github/workflows/*.yml; cli = code files; doc = the rest.
// ci-red: yes when the row's text holds a command of the --ci-red file, no for other ci rows, n/a for cli and doc rows, unknown without --ci-red.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { scriptMain, Usage, Failed, parseFlags } from '../lib/kit-errors.mjs';

// a path named whole (icm/, work/NN-) or built by segments (join(.., 'tools', 'icm', ..), join(.., 'work', 'NN-x'))
const READER = /icm\/|work\/[0-9][0-9]-|['"]icm['"]|['"]work['"][[:space:]]*,[[:space:]]*['"][0-9][0-9]-/;
const CODE = /\.(mjs|cjs|js|ts|tsx|mts|json|sh|ps1|cmd|toml)$/;
// the generated map, its tools, and this verb with its test are the thing itself, never a reader
const SKIP = /^(icm\/|tools\/icm\/|tools\/kit\/icm\/|tools\/kit\/test\/icm\.test\.mjs$)/;

// line numbers (1-based) of a workflow that sit inside a run:/command: scalar
export function runLines(text) {
  const out = new Set(); const lines = text.split('\n'); let block = null;
  lines.forEach((ln, i) => {
    const indent = ln.length - ln.trimStart().length;
    if (block !== null) {
      if (ln.trim() === '' || indent > block) { out.add(i + 1); return; }
      block = null;
    }
    const m = /^(\s*)(-\s+)?(run|command):\s*(.*)$/.exec(ln);
    if (!m) return;
    // a block header is | or > with its chomping and indent indicators in either order and an optional comment;
    // its lines sit deeper than the key's own column, which is past the dash of "- run: |"
    if (/^[|>][0-9+-]*\s*(#.*)?$/.test(m[4])) block = m[1].length + (m[2] ? m[2].length : 0); else if (m[4] !== '') out.add(i + 1);
  });
  return out;
}

export function redList(root, redCommands = null) {
  const g = spawnSync('git', ['grep', '-n', '-I', '-E', READER.source, '--', '.'], { cwd: root, encoding: 'utf8', timeout: 120000, maxBuffer: 256 * 1024 * 1024 });
  if (g.status !== 0 && g.status !== 1) throw new Failed('git grep: ' + (g.stderr || g.status));
  const rows = []; const wf = new Map();
  for (const l of (g.stdout || '').split('\n')) {
    const m = /^(.+?):(\d+):(.*)$/.exec(l);
    if (!m || SKIP.test(m[1])) continue;
    const [, file, no, text] = m; const line = +no;
    let kind;
    if (/^\.github\/workflows\/[^/]+\.ya?ml$/.test(file)) {
      if (!wf.has(file)) wf.set(file, runLines(readFileSync(join(root, file), 'utf8')));
      if (!wf.get(file).has(line)) continue;
      kind = 'ci';
    } else kind = CODE.test(file) ? 'cli' : 'doc';
    const t = text.trim().replace(/\t/g, ' ');
    const ciRed = kind !== 'ci' ? 'n/a' : redCommands === null ? 'unknown' : redCommands.some(c => t.includes(c)) ? 'yes' : 'no';
    rows.push({ file, line, text: t, kind, ciRed });
  }
  return rows;
}

export const toTsv = rows => ['file\tline\ttext\tkind\tci-red', ...rows.map(r => [r.file, r.line, r.text, r.kind, r.ciRed].join('\t'))].join('\n') + '\n';

export async function runRedList(argv) {
  const f = parseFlags(argv, ['out', 'root', 'ci-red'], []);
  if (!f.out) throw new Usage('icm red-list --out <file.tsv> [--root <repo>] [--ci-red <file>]');
  const red = f['ci-red'] ? readFileSync(resolve(f['ci-red']), 'utf8').split('\n').map(s => s.trim()).filter(Boolean) : null;
  const rows = redList(resolve(f.root || '.'), red);
  writeFileSync(resolve(f.out), toTsv(rows));
  process.stdout.write('icm red-list: ' + rows.length + ' rows (' + ['ci', 'cli', 'doc'].map(k => k + ' ' + rows.filter(r => r.kind === k).length).join(', ') + ')\n');
  return 0;
}
await scriptMain(import.meta.url, 'icm-red-list', runRedList);
