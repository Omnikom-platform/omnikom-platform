// kit apply-pack --file <f> --workspace <ws> [--force]: a head pack -> the files of a new machine. All compared first; nothing is written on a refusal.
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync, lstatSync, realpathSync, symlinkSync, copyFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, resolve, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { scriptMain, Usage, Blocked, Refused, parseFlags } from './lib/kit-errors.mjs';
import { wsKey } from './lib/pack-list.mjs';

const sha256 = b => createHash('sha256').update(b).digest('hex');
const same = (a, b) => resolve(a).toLowerCase() === resolve(b).toLowerCase();

function atomicWrite(dest, buf) {
  mkdirSync(dirname(dest), { recursive: true });
  const tmp = dest + '.kit-tmp'; writeFileSync(tmp, buf); renameSync(tmp, dest);
}

export async function runApplyPack(argv, env = process.env, say = l => process.stdout.write(l + '\n')) {
  const f = parseFlags(argv, ['file', 'workspace'], ['force']);
  if (!f.file || !f.workspace) throw new Usage('apply-pack needs --file <pack> --workspace <ws>');
  const ws = resolve(f.workspace), home = homedir(), kitDir = join(home, '.omnikom-kit');
  let raw, pack;
  try { raw = readFileSync(f.file); pack = JSON.parse(gunzipSync(raw).toString('utf8')); } catch (e) { throw new Blocked('apply-pack: pack unreadable: ' + e.message, 'make a fresh pack with kit pack'); }
  if (!pack || pack.schema !== 1 || !Array.isArray(pack.files)) throw new Blocked('apply-pack: pack damaged (schema)', 'make a fresh pack with kit pack');
  const items = pack.files.map(x => {
    const buf = Buffer.from(String(x.b64), 'base64');
    if (sha256(buf) !== x.sha256) throw new Blocked('apply-pack: pack damaged: ' + x.rel, 'copy the pack again and check its .sha256');
    const base = x.area === 'memory' ? join(home, '.claude', 'projects', wsKey(ws), 'memory') : x.area === 'lean' ? join(home, '.claude', 'lean') : ws;
    const dest = resolve(base, x.rel);
    if (!dest.toLowerCase().startsWith(resolve(base).toLowerCase() + sep)) throw new Blocked('apply-pack: pack damaged: path ' + x.rel, 'make a fresh pack');
    return { area: x.area, rel: x.rel, buf, dest };
  });
  const packSha = sha256(raw);
  const statePath = join(kitDir, 'state.json');
  let state = {}; try { state = JSON.parse(readFileSync(statePath, 'utf8')); } catch { state = {}; }
  if (state.packSha256 === packSha) { say('pack already applied'); return 0; }

  // pass 1: compare everything
  const todo = [], diff = []; let sameCount = 0;
  for (const it of items) {
    if (!existsSync(it.dest)) todo.push(it);
    else if (readFileSync(it.dest).equals(it.buf)) sameCount++;
    else diff.push(it);
  }
  const hasAgents = items.some(i => i.area === 'agents');
  const link = join(ws, '.claude', 'agents'), target = join(ws, 'head-of-operations', 'agents', 'definitions');
  let makeLink = false;
  if (hasAgents) {
    let st = null; try { st = lstatSync(link); } catch { st = null; }
    if (!st) makeLink = true;
    else {
      let real = null; try { real = realpathSync(link); } catch { real = null; }
      let want = target; try { want = realpathSync(target); } catch { /* not written yet */ }
      if (!real || !same(real, want)) throw new Refused('the agents junction ' + link + ' points elsewhere (' + (real || 'broken') + '); nothing written');
    }
  }
  if (diff.length > 0 && !f.force) throw new Refused(diff.length + ' file(s) differ from the pack; nothing written (use --force to replace, the old copy is backed up):\n' + diff.map(d => '  ' + d.area + ' ' + d.rel).join('\n'));

  // pass 2: write
  const bdir = join(kitDir, 'backup', new Date().toISOString().replace(/[:.]/g, '-'));
  for (const it of diff) {
    const b = join(bdir, it.area, it.rel); mkdirSync(dirname(b), { recursive: true }); copyFileSync(it.dest, b);
    atomicWrite(it.dest, it.buf);
  }
  for (const it of todo) atomicWrite(it.dest, it.buf);
  if (makeLink) { mkdirSync(dirname(link), { recursive: true }); symlinkSync(target, link, 'junction'); }
  atomicWrite(statePath, Buffer.from(JSON.stringify({ ...state, packSha256: packSha, appliedAt: new Date().toISOString(), workspace: ws }, null, 2) + '\n'));
  say('written ' + todo.length + ', same ' + sameCount + ', replaced ' + diff.length);
  return 0;
}
await scriptMain(import.meta.url, 'apply-pack', runApplyPack);
