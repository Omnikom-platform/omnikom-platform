// PACK_LIST of the head pack (plan v4.1 sec. 3): what travels from the head's working files to a new machine, and the name rule.
// WS = the machine key workspaceDir; WSKEY = WS with each char not in [A-Za-z0-9] replaced by "-".
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Blocked } from '../../omnikom-cli/lib/errors.mjs';
import { Failed } from './kit-errors.mjs';

export const ACTIVE_DAYS = 14;
export const MAX_FILE = 8 * 1024 * 1024;
export const MAX_TOTAL = 32 * 1024 * 1024;
// the files without which a head cannot start (area:rel)
export const REQUIRED = ['ws:CLAUDE.md', 'ws:head-of-operations/.claude/POSITION.md', 'ws:head-of-operations/drafts/hive/BOOT.md', 'ws:head-of-operations/QUALITY-LOOP.md', 'memory:MEMORY.md'];
// never packed, by area of the workspace (they are not in any list below; kept as the written rule)
export const NEVER = ['clients/', 'departments/', 'code/main/creds and accounts login', 'code/main/.secrets', 'code/main/film', 'code/main/.tools'];

export const wsKey = ws => String(ws).replace(/[^A-Za-z0-9]/g, '-');

// the type rule, on the BASE NAME only; a word like "token" in a name is fine (content safety is gitleaks' job)
export const NAME_RULES = [/^\.credentials/, /^settings\.local\.json/, /\.env(\..*)?$/, /\.(pem|key|pfx|p12|jsonl)$/i];
export const refusedName = rel => { const base = rel.split('/').pop(); return NAME_RULES.some(re => re.test(base)); };

const files = d => { try { return readdirSync(d, { withFileTypes: true }).filter(e => e.isFile()).map(e => e.name); } catch { return []; } };
const dirs = d => { try { return readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch { return []; } };
const walk = (d, rel = '') => { const o = []; try { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) o.push(...walk(join(d, e.name), rel + e.name + '/')); else if (e.isFile()) o.push(rel + e.name); } } catch { /* absent */ } return o; };

// -> [{ area, rel, abs }] sorted; throws Failed("refused name <rel>") on a base name the type rule refuses
export function listPackFiles(ws, home, { now = Date.now() } = {}) {
  const out = [];
  const add = (area, rel, abs) => { if (existsSync(abs)) out.push({ area, rel, abs }); };
  const hoo = join(ws, 'head-of-operations');
  add('ws', 'CLAUDE.md', join(ws, 'CLAUDE.md'));
  for (const n of files(hoo)) if (/\.md$/i.test(n)) add('ws', 'head-of-operations/' + n, join(hoo, n));
  add('ws', 'head-of-operations/.claude/POSITION.md', join(hoo, '.claude', 'POSITION.md'));
  for (const n of files(join(hoo, 'drafts', 'hive'))) if (/\.md$/i.test(n)) add('ws', 'head-of-operations/drafts/hive/' + n, join(hoo, 'drafts', 'hive', n));
  add('ws', 'head-of-operations/drafts/p4/order.tsv', join(hoo, 'drafts', 'p4', 'order.tsv'));
  add('ws', 'head-of-operations/drafts/p5/HAND-OVER.md', join(hoo, 'drafts', 'p5', 'HAND-OVER.md'));
  const mem = join(home, '.claude', 'projects', wsKey(ws), 'memory');
  for (const rel of walk(mem)) if (/\.md$/i.test(rel)) add('memory', rel, join(mem, rel));
  add('lean', 'lean-head.settings.json', join(home, '.claude', 'lean', 'lean-head.settings.json'));
  const defs = join(hoo, 'agents', 'definitions');
  for (const n of files(defs)) if (/\.md$/i.test(n)) add('agents', 'head-of-operations/agents/definitions/' + n, join(defs, n));
  if (existsSync(hoo)) {
    const g = spawnSync('git', ['-C', hoo, 'ls-files', '-z', 'tools'], { encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024 });
    if (g.error || g.status !== 0) throw new Blocked('pack: git ls-files tools failed in ' + hoo, 'make head-of-operations a git repository with git on PATH');
    for (const rel of g.stdout.split('\0').filter(Boolean)) if (!rel.startsWith('tools/head-scratch/')) add('tools', 'head-of-operations/' + rel, join(hoo, rel));
  }
  const since = now - ACTIVE_DAYS * 86400000;
  const hive = join(hoo, 'drafts', 'hive');
  for (const dept of dirs(hive)) for (const job of dirs(join(hive, dept, 'jobs'))) {
    const dir = join(hive, dept, 'jobs', job);
    const mine = files(dir).filter(n => /^talk\.md$/i.test(n) || /^brief.*\.md$/i.test(n));
    if (!mine.some(n => statSync(join(dir, n)).mtimeMs >= since)) continue;
    for (const n of mine) add('jobs', 'head-of-operations/drafts/hive/' + dept + '/jobs/' + job + '/' + n, join(dir, n));
  }
  const seen = new Set();
  const list = out.filter(f => { const k = f.area + ':' + f.rel; if (seen.has(k)) return false; seen.add(k); return true; });
  for (const f of list) if (refusedName(f.rel)) throw new Failed('refused name ' + f.rel);
  return list.sort((a, b) => (a.area + ':' + a.rel < b.area + ':' + b.rel ? -1 : 1));
}
