// kit memory dupes [--dir d] [--new] [--threshold t] [--list f | --workspace ws]   near-duplicate note pairs (cortex embedder), rows to memory-cleanup-list.md; suggestion only, never a gate
// kit memory snapshot --dir <d>... [--file <f>...]   kit memory restore --snapshot <s> [--into <root>]   kit memory check [--dir <d>]
// snapshot: robocopy every dir and copy every file into %USERPROFILE%\.omnikom-kit\backup\memory-<UTC stamp>\, sha256.tsv (rel, sha256, size), counts both sides.
// restore: FIRST the live dirs go to backup\pre-restore-<stamp>\, then the snapshot is mirrored back and re-hashed; --into <root> restores into <root> only.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, statSync, copyFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, basename, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { scriptMain, Usage, Blocked, Failed } from './lib/kit-errors.mjs';
import { lintMemory } from './lib/memory-lint.mjs';

const sha = b => createHash('sha256').update(b).digest('hex');
const stampNow = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

// flags that may repeat: dir, file; the others take one value
function parse(argv, repeat, single) {
  const out = {}; for (const k of repeat) out[k] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]; if (!a.startsWith('--')) throw new Usage('unexpected argument ' + a);
    const name = a.slice(2);
    if (!repeat.includes(name) && !single.includes(name)) throw new Usage('unknown flag ' + a);
    if (i + 1 >= argv.length) throw new Usage('--' + name + ' needs a value');
    const v = argv[++i]; if (repeat.includes(name)) out[name].push(v); else out[name] = v;
  }
  return out;
}
// every file under p -> { 'rel/with/slashes': { sha, size } }
function walk(p, prefix = '', out = {}) {
  if (!existsSync(p)) return out;
  for (const e of readdirSync(p, { withFileTypes: true })) {
    const rel = prefix ? prefix + '/' + e.name : e.name;
    if (e.isDirectory()) walk(join(p, e.name), rel, out);
    else { const b = readFileSync(join(p, e.name)); out[rel] = { sha: sha(b), size: b.length }; }
  }
  return out;
}
function robocopy(src, dst, mirror) {
  if (process.platform !== 'win32') throw new Blocked('memory: robocopy needs Windows', 'run it on the Windows laptop');
  const r = spawnSync('robocopy', [src, dst, mirror ? '/MIR' : '/E', '/COPY:DAT', '/DCOPY:T', '/R:1', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'], { encoding: 'utf8', timeout: 600000, windowsHide: true });
  if (r.error) throw new Failed('robocopy did not start: ' + r.error.message);
  if (r.status >= 8) throw new Failed('robocopy ' + src + ' -> ' + dst + ' exit ' + r.status);
}
const backupRoot = () => join(homedir(), '.omnikom-kit', 'backup');
const tsv = files => Object.keys(files).sort().map(k => k + '\t' + files[k].sha + '\t' + files[k].size).join('\n') + '\n';
const readTsv = p => { const o = {}; for (const l of readFileSync(p, 'utf8').split('\n')) { if (!l) continue; const [k, s, z] = l.split('\t'); o[k] = { sha: s, size: Number(z) }; } return o; };
const sameSet = (a, b) => { const bad = []; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!a[k] || !b[k] || a[k].sha !== b[k].sha) bad.push(k); return bad; };

// the items of a snapshot: d0, d1 ... (dirs) and f0 ... (files); meta.json maps each to the live path
function snapshot(f, say) {
  if (!f.dir.length && !f.file.length) throw new Usage('memory snapshot --dir <d> [--dir ...] [--file <f> ...]');
  const snap = join(backupRoot(), 'memory-' + stampNow()); const items = {};
  mkdirSync(snap, { recursive: true });
  f.dir.forEach((d, i) => { const src = resolve(d); if (!existsSync(src)) throw new Blocked('memory: ' + src + ' is absent', 'give an existing --dir'); items['d' + i] = { kind: 'dir', path: src }; robocopy(src, join(snap, 'd' + i), false); });
  f.file.forEach((p, i) => { const src = resolve(p); if (!existsSync(src)) throw new Blocked('memory: ' + src + ' is absent', 'give an existing --file'); items['f' + i] = { kind: 'file', path: src }; mkdirSync(join(snap, 'f' + i), { recursive: true }); copyFileSync(src, join(snap, 'f' + i, basename(src))); });
  const live = {}, got = walk(snap);
  for (const [k, it] of Object.entries(items)) {
    if (it.kind === 'dir') for (const [r, v] of Object.entries(walk(it.path))) live[k + '/' + r] = v;
    else live[k + '/' + basename(it.path)] = { sha: sha(readFileSync(it.path)), size: statSync(it.path).size };
  }
  const bad = sameSet(live, got); delete bad.meta;
  if (bad.length || Object.keys(live).length !== Object.keys(got).length) throw new Failed('snapshot differs from the live files: ' + bad.slice(0, 10).join(', '));
  writeFileSync(join(snap, 'sha256.tsv'), tsv(got)); writeFileSync(join(snap, 'meta.json'), JSON.stringify(items, null, 2) + '\n');
  say('snapshot: ' + snap); say('files: ' + Object.keys(got).length);
}

function restore(f, say) {
  if (!f.snapshot) throw new Usage('memory restore --snapshot <s> [--into <root>]');
  const snap = resolve(f.snapshot);
  if (!existsSync(join(snap, 'meta.json')) || !existsSync(join(snap, 'sha256.tsv'))) throw new Blocked('memory: ' + snap + ' is not a snapshot', 'give the folder snapshot printed');
  const items = JSON.parse(readFileSync(join(snap, 'meta.json'), 'utf8')), want = readTsv(join(snap, 'sha256.tsv'));
  const into = f.into ? resolve(f.into) : null;
  let pre = null;
  if (!into) {
    pre = join(backupRoot(), 'pre-restore-' + stampNow());
    for (const [k, it] of Object.entries(items)) {
      if (it.kind === 'dir') { if (existsSync(it.path)) robocopy(it.path, join(pre, k), false); }
      else if (existsSync(it.path)) { mkdirSync(join(pre, k), { recursive: true }); copyFileSync(it.path, join(pre, k, basename(it.path))); }
    }
    say('pre-restore: ' + pre);
  }
  const target = k => into ? join(into, k) : items[k].path;
  const removed = [];
  for (const [k, it] of Object.entries(items)) {
    if (it.kind === 'dir') {
      for (const r of Object.keys(walk(target(k)))) if (!want[k + '/' + r]) removed.push(k + '/' + r);
      mkdirSync(target(k), { recursive: true }); robocopy(join(snap, k), target(k), true);
    } else {
      const dst = into ? join(into, k, basename(it.path)) : it.path;
      mkdirSync(dirname(dst), { recursive: true }); copyFileSync(join(snap, k, basename(it.path)), dst);
    }
  }
  for (const r of removed) say('removed: ' + r);
  const now = {};
  for (const [k, it] of Object.entries(items)) {
    if (it.kind === 'dir') for (const [r, v] of Object.entries(walk(target(k)))) now[k + '/' + r] = v;
    else { const dst = into ? join(into, k, basename(it.path)) : it.path; now[k + '/' + basename(it.path)] = { sha: sha(readFileSync(dst)), size: statSync(dst).size }; }
  }
  const bad = sameSet(want, now);
  if (bad.length) throw new Failed('restored files differ from the snapshot: ' + bad.slice(0, 20).join(', '));
  say('restored: ' + Object.keys(now).length + ' files, every sha equal');
}

function check(f, say) {
  const dir = resolve(f.dir || '.');
  if (!existsSync(dir)) throw new Blocked('memory: ' + dir + ' is absent', 'give an existing --dir');
  const notes = {}; let index = null;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isFile() || !e.name.endsWith('.md')) continue;
    const text = readFileSync(join(dir, e.name), 'utf8');
    if (e.name === 'MEMORY.md') index = text; else notes[e.name] = text;
  }
  const faults = lintMemory(notes, index);
  for (const x of faults) say(x.file + ': ' + x.kind + ' ' + x.detail);
  say('memory check: ' + faults.length + ' fault(s) in ' + (Object.keys(notes).length + (index === null ? 0 : 1)) + ' file(s)');
  return faults.length ? 1 : 0;
}

// dupes: embed name + description + first 500 chars of the body of every note; cosine >= threshold = a pair (rows in the cleanup list, nothing moved)
const homeOf = env => env.USERPROFILE || env.HOME || homedir();
async function loadEmbedder(home) {
  const dir = join(home, '.claude', 'node_modules', '@huggingface', 'transformers', 'dist', 'transformers.node.mjs');
  if (!existsSync(dir)) throw new Blocked('memory dupes: the embedder (transformers) is absent under ' + home, 'bootstrap B7c (npm ci)');
  const { pipeline, env } = await import(pathToFileURL(dir).href);
  env.cacheDir = join(home, '.claude', 'cortex', '.models');
  const pipe = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8' });
  return async texts => { const out = []; for (const t of texts) out.push(Array.from((await pipe(t, { pooling: 'mean', normalize: true })).data)); return out; };
}
const cosine = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const field = (text, k) => { const m = new RegExp('^' + k + ':\\s*(.*)$', 'm').exec(text); return m ? m[1].trim() : ''; };
async function dupes(f, say, env, deps) {
  const dir = resolve(f.dir || '.');
  if (!existsSync(dir)) throw new Blocked('memory: ' + dir + ' is absent', 'give an existing --dir');
  const home = homeOf(env);
  const list = f.list ? resolve(f.list) : f.workspace ? join(resolve(f.workspace), 'head-of-operations', 'memory-cleanup-list.md') : null;
  const listText = list && existsSync(list) ? readFileSync(list, 'utf8') : '';
  let t = 0.92;
  const m1 = /^dupes threshold:\s*([0-9.]+)/.exec(listText.split('\n')[0] || '');
  if (m1) t = Number(m1[1]);
  if (f.threshold !== undefined) { t = Number(f.threshold); if (!(t > 0 && t <= 1)) throw new Usage('--threshold is a number above 0 and up to 1'); }
  const embed = deps.embed || await loadEmbedder(home);
  const notes = {};
  for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isFile() && e.name.endsWith('.md') && e.name !== 'MEMORY.md') notes[e.name] = readFileSync(join(dir, e.name), 'utf8');
  const names = Object.keys(notes).sort();
  const statePath = join(home, '.claude', 'state', 'memory-dupes.json');
  let old = {}; if (f.new && existsSync(statePath)) { try { old = JSON.parse(readFileSync(statePath, 'utf8')); } catch { old = {}; } }
  const now = {}; for (const n of names) now[n] = sha(notes[n]);
  const changed = new Set(f.new ? names.filter(n => old[n] !== now[n]) : names);
  const vecs = names.length ? await embed(names.map(n => [field(notes[n], 'name'), field(notes[n], 'description'), notes[n].replace(/^---[\s\S]*?\n---\s*/, '').slice(0, 500)].join('. '))) : [];
  const pairs = [];
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    if (!changed.has(names[i]) && !changed.has(names[j])) continue;
    const c = cosine(vecs[i], vecs[j]);
    if (c >= t) pairs.push({ a: names[i], b: names[j], c });
  }
  const day = new Date().toISOString().slice(0, 10); const add = [];
  for (const p of pairs) {
    const pair = p.a + ' ~ ' + p.b;
    say(pair + ' ' + p.c.toFixed(2));
    if (list && !listText.includes('| ' + pair + ' |')) add.push('| ' + day + ' | ' + pair + ' | near-duplicate (cosine ' + p.c.toFixed(2) + ' >= ' + t + ') | dupes |');
  }
  if (add.length) { mkdirSync(dirname(list), { recursive: true }); writeFileSync(list, listText + (listText && !listText.endsWith('\n') ? '\n' : '') + add.join('\n') + '\n'); }
  mkdirSync(dirname(statePath), { recursive: true }); writeFileSync(statePath, JSON.stringify(now, null, 2) + '\n');
  say('memory dupes: ' + pairs.length + ' pair(s) at ' + t + ', ' + add.length + ' new row(s)' + (list ? '' : ' (no --list or --workspace: no rows written)'));
  return 0;
}

export async function runMemory(argv, env = process.env, say = l => process.stdout.write(l + '\n'), deps = {}) {
  const [sub, ...rest] = argv;
  if (sub === 'snapshot') { snapshot(parse(rest, ['dir', 'file'], []), say); return 0; }
  if (sub === 'restore') { restore(parse(rest, [], ['snapshot', 'into']), say); return 0; }
  if (sub === 'check') return check(parse(rest, [], ['dir']), say);
  if (sub === 'dupes') {
    const f = {}; for (let i = 0; i < rest.length; i++) {
      const a = rest[i]; if (!a.startsWith('--')) throw new Usage('unexpected argument ' + a);
      const n = a.slice(2);
      if (n === 'new') f.new = true;
      else if (['dir', 'list', 'workspace', 'threshold'].includes(n)) { if (i + 1 >= rest.length) throw new Usage('--' + n + ' needs a value'); f[n] = rest[++i]; }
      else throw new Usage('unknown flag ' + a);
    }
    return dupes(f, say, env, deps);
  }
  throw new Usage('memory <snapshot|restore|check|dupes> [flags]; dupes: suggestion only, never a gate');
}
await scriptMain(import.meta.url, 'memory', runMemory);
