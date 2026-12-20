// Helpers of the kit tests: fixture builders, the isolated environment, the host snapshot of the real paths.
import { mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync, lstatSync, utimesSync, chmodSync } from 'node:fs';
import { join, dirname, delimiter } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';

export const sha256 = b => createHash('sha256').update(b).digest('hex');
export const wsKeyOf = ws => ws.replace(/[^A-Za-z0-9]/g, '-');
export const norm = p => (p === undefined || p === null || p === '') ? null : String(p).replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase();

// the names whose real value a test must never see
export const GUARDED = ['USERPROFILE', 'HOME', 'LOCALAPPDATA', 'TEMP', 'TMP', 'OMNIKOM_MACHINE_FILE', 'KIT_DRIVE_DIR', 'KIT_BOOTSTRAP_TEST_PATH'];

// the real values (what the host really uses), read from the real environment
export function realPaths(env) {
  const home = env.USERPROFILE || env.HOME || homedir();
  return {
    USERPROFILE: home,
    HOME: env.HOME || home,
    LOCALAPPDATA: env.LOCALAPPDATA || join(home, 'AppData', 'Local'),
    TEMP: env.TEMP || tmpdir(),
    TMP: env.TMP || env.TEMP || tmpdir(),
    OMNIKOM_MACHINE_FILE: env.OMNIKOM_MACHINE_FILE || join(home, '.claude', 'machine.local.json'),
    KIT_DRIVE_DIR: env.KIT_DRIVE_DIR || 'G:\\My Drive',
    KIT_BOOTSTRAP_TEST_PATH: env.KIT_BOOTSTRAP_TEST_PATH || null,
  };
}

// the isolated environment of one test: every guarded name points into the fresh dir D
export function isolation(D, overrides = {}) {
  return {
    USERPROFILE: D, HOME: D, LOCALAPPDATA: join(D, 'AppData', 'Local'), TEMP: D, TMP: D,
    OMNIKOM_MACHINE_FILE: join(D, '.claude', 'machine.local.json'), KIT_DRIVE_DIR: join(D, 'drive'),
    KIT_BOOTSTRAP_TEST_PATH: join(D, 'stub'), CLAUDE_SYNC_SKIP: '1', ...overrides,
  };
}

export const put = (p, text) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
export const age = (p, days) => { const t = new Date(Date.now() - days * 86400000); utimesSync(p, t, t); };

// A stub dir first on PATH: a gh that leaves a marker (the pack must never start gh)
export function ghStub(D) {
  const dir = join(D, 'ghstub'); const marker = join(D, 'gh-was-started.txt');
  put(join(dir, 'gh.cmd'), '@echo off\r\necho started> "' + marker + '"\r\n');
  put(join(dir, 'gh'), '#!/bin/sh\necho started > "' + marker + '"\n');
  try { chmodSync(join(dir, 'gh'), 0o755); } catch { /* windows */ }
  return { dir, marker };
}

const git = (cwd, args) => spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 30000 });

// A source head: workspace + home with every area of PACK_LIST and the decoys that must stay out.
export function makeSource(D, name = 'src') {
  const home = join(D, name), ws = join(home, 'ws'), key = wsKeyOf(ws), hoo = join(ws, 'head-of-operations');
  const want = [];
  const add = (area, rel, abs, text) => { put(abs, text); want.push(area + ':' + rel); };
  add('ws', 'CLAUDE.md', join(ws, 'CLAUDE.md'), '# rules\n');
  add('ws', 'head-of-operations/QUALITY-LOOP.md', join(hoo, 'QUALITY-LOOP.md'), '# loop\n');
  add('ws', 'head-of-operations/README.md', join(hoo, 'README.md'), 'readme\n');
  add('ws', 'head-of-operations/.claude/POSITION.md', join(hoo, '.claude', 'POSITION.md'), '# position\n## 2026-12-20 block\nline one\n');
  add('ws', 'head-of-operations/drafts/hive/BOOT.md', join(hoo, 'drafts', 'hive', 'BOOT.md'), '# boot\n');
  add('ws', 'head-of-operations/drafts/hive/RULES.md', join(hoo, 'drafts', 'hive', 'RULES.md'), 'rules\n');
  add('ws', 'head-of-operations/drafts/p4/order.tsv', join(hoo, 'drafts', 'p4', 'order.tsv'), 'a\tb\n');
  add('ws', 'head-of-operations/drafts/p5/HAND-OVER.md', join(hoo, 'drafts', 'p5', 'HAND-OVER.md'), 'hand over\n');
  const mem = join(home, '.claude', 'projects', key, 'memory');
  add('memory', 'MEMORY.md', join(mem, 'MEMORY.md'), '# memory index\n');
  add('memory', 'sub/note.md', join(mem, 'sub', 'note.md'), 'a note\n');
  add('memory', 'cloudflare-admin-token.md', join(mem, 'cloudflare-admin-token.md'), 'where the token lives (by name)\n');
  add('memory', 'cloudflare-io-admin-token.md', join(mem, 'cloudflare-io-admin-token.md'), 'the io account token (by name)\n');
  add('lean', 'lean-head.settings.json', join(home, '.claude', 'lean', 'lean-head.settings.json'), '{}\n');
  add('agents', 'head-of-operations/agents/definitions/dept-role.md', join(hoo, 'agents', 'definitions', 'dept-role.md'), '# agent\n');
  // tracked tools (a git repo in head-of-operations)
  put(join(hoo, 'tools', 'x.mjs'), 'export {};\n'); want.push('tools:head-of-operations/tools/x.mjs');
  put(join(hoo, 'tools', 'head-scratch', 's.mjs'), 'export {};\n');
  git(hoo, ['init', '-q']); git(hoo, ['add', 'tools']);
  // jobs: a fresh talk.md + an aged brief.md (active), a fully aged job, results
  const jobs = join(hoo, 'drafts', 'hive', 'PLATFORM', 'jobs');
  const live = join(jobs, 'JOB-LIVE'), old = join(jobs, 'JOB-OLD');
  for (const [f, t] of [['talk.md', 'talk\n'], ['brief.md', 'brief\n'], ['Brief-extra.MD', 'more\n']]) put(join(live, f), t);
  age(join(live, 'brief.md'), 20);
  want.push('jobs:head-of-operations/drafts/hive/PLATFORM/jobs/JOB-LIVE/talk.md', 'jobs:head-of-operations/drafts/hive/PLATFORM/jobs/JOB-LIVE/brief.md', 'jobs:head-of-operations/drafts/hive/PLATFORM/jobs/JOB-LIVE/Brief-extra.MD');
  put(join(live, 'result.txt'), 'result\n');
  for (const f of ['talk.md', 'brief.md']) { put(join(old, f), 'old\n'); age(join(old, f), 20); }
  // decoys outside the list
  put(join(ws, 'clients', 'x.md'), 'client\n'); put(join(ws, 'departments', 'y.md'), 'dept\n');
  put(join(home, '.claude', 'projects', key + '-clients-z', 'memory', 'n.md'), 'client memory\n');
  put(join(mem, 'a.jsonl'), '{}\n'); put(join(hoo, 'settings.local.json'), '{}\n'); put(join(hoo, 'k.env'), 'A=1\n'); put(join(hoo, 'k.pem'), 'x\n');
  put(join(hoo, '.credentials.json'), '{}\n'); put(join(hoo, 'drafts', 'hive', 'deep', 'deeper.md'), 'deep\n');
  const machineFile = join(home, '.claude', 'machine.local.json');
  put(machineFile, JSON.stringify({ workspaceDir: ws.replace(/\\/g, '/') }) + '\n');
  return { home, ws, hoo, key, mem, machineFile, want: want.sort() };
}

export function readPack(file) { return JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')); }
export const packText = (pack, area, rel) => { const f = pack.files.find(x => x.area === area && x.rel === rel); return f ? Buffer.from(f.b64, 'base64').toString('utf8') : null; };

// The host snapshot of what the kit could ever touch on the real machine: existence, size, mtime. Read only (lstat).
export function hostSnap(env) {
  const r = realPaths(env); const out = {};
  const stat = p => { try { const s = lstatSync(p); return [s.isDirectory() ? 'd' : s.isSymbolicLink() ? 'l' : 'f', s.size, Math.round(s.mtimeMs)].join(':'); } catch { return 'absent'; } };
  const tree = (p, depth = 3) => { const s = stat(p); const o = { [p]: s }; if (s.startsWith('d') && depth > 0) { try { for (const n of readdirSync(p)) Object.assign(o, tree(join(p, n), depth - 1)); } catch { /* unreadable */ } } return o; };
  Object.assign(out, tree(join(r.USERPROFILE, '.omnikom-kit')), tree(join(r.USERPROFILE, '.claude', 'lean'), 1));
  out[r.OMNIKOM_MACHINE_FILE] = stat(r.OMNIKOM_MACHINE_FILE);
  out[r.KIT_DRIVE_DIR + '/omnikom-kit'] = stat(join(r.KIT_DRIVE_DIR, 'omnikom-kit'));
  try { const ws = JSON.parse(readFileSync(r.OMNIKOM_MACHINE_FILE, 'utf8')).workspaceDir; if (ws) out[ws + '/.claude/agents'] = stat(join(ws, '.claude', 'agents')); } catch { /* no machine file */ }
  return sha256(JSON.stringify(Object.entries(out).sort()));
}

export { existsSync, delimiter };
