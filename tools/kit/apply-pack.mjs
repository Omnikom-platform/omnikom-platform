// kit apply-pack --file <f> --workspace <ws> [--force]: a head pack -> the files of a new machine. All compared first; nothing is written on a refusal.
// 3-way (plan 3.15): state.json keeps a base map (area:rel -> sha256 at this device's last apply or pack). Per file O local, B base, T pack:
// O==T nothing; O==B take T; T==B keep O; POSITION.md / talk.md with one a byte prefix of the other: the longer; else CONFLICT (exit 4, files in .omnikom-kit/conflicts/<stamp>/).
// kit apply-pack --workspace <ws> --resolve <rel> --take ours|theirs [--append-ours-tail] settles one conflict. No base for a file = the slice-1 rule (a differing file is refused).
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync, lstatSync, realpathSync, symlinkSync, copyFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, resolve, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { scriptMain, Usage, Blocked, Refused, parseFlags } from './lib/kit-errors.mjs';
import { wsKey } from './lib/pack-list.mjs';
import { setMissingIdentity, dropMadeUpIdentity } from './lib/git-identity.mjs';

const sha256 = b => createHash('sha256').update(b).digest('hex');
const same = (a, b) => resolve(a).toLowerCase() === resolve(b).toLowerCase();

const stampNow = () => new Date().toISOString().replace(/[:.]/g, '-');
const baseOf = (area, home, ws) => area === 'memory' ? join(home, '.claude', 'projects', wsKey(ws), 'memory') : area === 'lean' ? join(home, '.claude', 'lean') : ws;
const keyOf = it => it.area + ':' + it.rel;
const cname = (area, rel) => (area === 'ws' || area === 'tools' || area === 'agents' || area === 'jobs' ? '' : area + '/') + rel;   // conflict file name: REL, other areas prefixed
const isPrefix = (a, b) => a.length <= b.length && b.subarray(0, a.length).equals(a);
const PREFIX_FILES = /(^|\/)(POSITION|talk)\.md$/;

function atomicWrite(dest, buf) {
  mkdirSync(dirname(dest), { recursive: true });
  const tmp = dest + '.kit-tmp'; writeFileSync(tmp, buf); renameSync(tmp, dest);
}

export async function runApplyPack(argv, env = process.env, say = l => process.stdout.write(l + '\n')) {
  const f = parseFlags(argv, ['file', 'workspace', 'resolve', 'take'], ['force', 'append-ours-tail']);
  if (f.resolve) return resolveConflict(f, say);
  if (f.take || f['append-ours-tail']) throw new Usage('--take and --append-ours-tail go with --resolve');
  if (!f.file || !f.workspace) throw new Usage('apply-pack needs --file <pack> --workspace <ws>');
  const ws = resolve(f.workspace), home = homedir(), kitDir = join(home, '.omnikom-kit');
  let raw, pack;
  try { raw = readFileSync(f.file); pack = JSON.parse(gunzipSync(raw).toString('utf8')); } catch (e) { throw new Blocked('apply-pack: pack unreadable: ' + (e instanceof SyntaxError ? 'not JSON' : e.message), 'make a fresh pack with kit pack'); }
  if (!pack || pack.schema !== 1 || !Array.isArray(pack.files)) throw new Blocked('apply-pack: pack damaged (schema)', 'make a fresh pack with kit pack');
  const items = pack.files.map(x => {
    const buf = Buffer.from(String(x.b64), 'base64');
    if (sha256(buf) !== x.sha256) throw new Blocked('apply-pack: pack damaged: ' + x.rel, 'copy the pack again and check its .sha256');
    const base = baseOf(x.area, home, ws);
    const dest = resolve(base, x.rel);
    if (!dest.toLowerCase().startsWith(resolve(base).toLowerCase() + sep)) throw new Blocked('apply-pack: pack damaged: path ' + x.rel, 'make a fresh pack');
    return { area: x.area, rel: x.rel, buf, dest };
  });
  const packSha = sha256(raw);
  const statePath = join(kitDir, 'state.json');
  let state = {}; try { state = JSON.parse(readFileSync(statePath, 'utf8')); } catch { state = {}; }
  if (state.packSha256 === packSha) { say('pack already applied'); return 0; }

  // pass 1: compare everything
  const baseMap = state.base && typeof state.base === 'object' ? state.base : null;
  const nextBase = { ...(baseMap || {}) };
  const todo = [], diff = [], take = [], conflicts = []; let sameCount = 0, keptCount = 0;
  for (const it of items) {
    const k = keyOf(it), T = sha256(it.buf);
    if (!existsSync(it.dest)) {
      const B0 = baseMap ? baseMap[k] : undefined;
      if (!B0) { todo.push(it); nextBase[k] = T; }
      else if (T === B0) keptCount++;   // deleted here, unchanged in the pack: the delete stays
      else conflicts.push({ it, cur: null, B: B0 });   // deleted here, changed in the pack: no .ours file
      continue;
    }
    const cur = readFileSync(it.dest), O = sha256(cur);
    if (O === T) { sameCount++; nextBase[k] = T; continue; }
    const B = baseMap ? baseMap[k] : undefined;
    if (!B) { diff.push(it); nextBase[k] = T; }
    else if (O === B) { take.push(it); nextBase[k] = T; }
    else if (T === B) keptCount++;
    else if (PREFIX_FILES.test(it.rel) && isPrefix(cur, it.buf)) { take.push(it); nextBase[k] = T; }
    else if (PREFIX_FILES.test(it.rel) && isPrefix(it.buf, cur)) { keptCount++; nextBase[k] = T; }
    else conflicts.push({ it, cur, B });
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
  if (conflicts.length > 0 && f.force) { for (const c of conflicts) { (c.cur === null ? todo : diff).push(c.it); nextBase[keyOf(c.it)] = sha256(c.it.buf); } conflicts.length = 0; }
  if (diff.length > 0 && !f.force) throw new Refused(diff.length + ' file(s) differ from the pack; nothing written (use --force to replace, the old copy is backed up):\n' + diff.map(d => '  ' + d.area + ' ' + d.rel).join('\n'));

  // pass 2: write
  const bdir = join(kitDir, 'backup', new Date().toISOString().replace(/[:.]/g, '-'));
  for (const it of [...diff, ...take]) {
    const b = join(bdir, it.area, it.rel); mkdirSync(dirname(b), { recursive: true }); copyFileSync(it.dest, b);
    atomicWrite(it.dest, it.buf);
  }
  for (const it of todo) atomicWrite(it.dest, it.buf);
  if (makeLink) { mkdirSync(dirname(link), { recursive: true }); symlinkSync(target, link, 'junction'); }
  const identitySet = setMissingIdentity(pack.identity, env); // before the state is saved: a failed write is tried again
  dropMadeUpIdentity(join(home, '.claude'), env);
  const kitState = { ...state, base: nextBase, appliedAt: new Date().toISOString(), workspace: ws };
  if (conflicts.length === 0) { kitState.packSha256 = packSha; delete kitState.conflicts; delete kitState.pendingPack; }
  else {
    const cdir = join(kitDir, 'conflicts', stampNow()); const names = [];
    for (const c of conflicts) {
      const b = join(cdir, ...cname(c.it.area, c.it.rel).split('/'));
      if (c.cur !== null) atomicWrite(b + '.ours', c.cur);
      atomicWrite(b + '.theirs', c.it.buf); atomicWrite(b + '.base-sha', Buffer.from(c.B + '\n'));
      names.push(keyOf(c.it));
    }
    kitState.conflicts = [...new Set([...(state.conflicts || []), ...names])]; kitState.pendingPack = packSha; kitState.conflictsDir = cdir;
    kitState.packSha256 = state.packSha256;
    if (kitState.packSha256 === undefined) delete kitState.packSha256;
  }
  atomicWrite(statePath, Buffer.from(JSON.stringify(kitState, null, 2) + '\n'));
  say('written ' + todo.length + ', same ' + sameCount + ', replaced ' + (diff.length + take.length) + (keptCount ? ', kept local ' + keptCount : '') + (identitySet ? ', git identity set' : ''));
  if (conflicts.length > 0) throw new Refused(conflicts.length + ' file(s) changed on both sides; those files are untouched, the rest was applied. Both copies are in ' + kitState.conflictsDir + ' (.ours, .theirs, .base-sha); settle each with kit apply-pack --workspace <ws> --resolve <rel> --take ours|theirs [--append-ours-tail]:\n' + conflicts.map(c => '  ' + c.it.area + ' ' + c.it.rel).join('\n'));
  return 0;
}

function resolveConflict(f, say) {
  if (f.take !== 'ours' && f.take !== 'theirs') throw new Usage('--resolve needs --take ours|theirs');
  if (f['append-ours-tail'] && f.take !== 'theirs') throw new Usage('--append-ours-tail goes with --take theirs');
  if (!f.workspace) throw new Usage('--resolve needs --workspace <ws>');
  const ws = resolve(f.workspace), home = homedir(), kitDir = join(home, '.omnikom-kit'), statePath = join(kitDir, 'state.json');
  let state = {}; try { state = JSON.parse(readFileSync(statePath, 'utf8')); } catch { state = {}; }
  const pending = Array.isArray(state.conflicts) ? state.conflicts : [];
  const key = pending.find(k => { const i = k.indexOf(':'); return k.slice(i + 1) === f.resolve || cname(k.slice(0, i), k.slice(i + 1)) === f.resolve; });
  if (!key) throw new Usage('no open conflict named ' + f.resolve + (pending.length ? ' (open: ' + pending.join(', ') + ')' : ''));
  const area = key.slice(0, key.indexOf(':')), rel = key.slice(key.indexOf(':') + 1);
  const cb = join(state.conflictsDir, ...cname(area, rel).split('/'));
  let ours, theirs;
  try { theirs = readFileSync(cb + '.theirs'); ours = existsSync(cb + '.ours') ? readFileSync(cb + '.ours') : null; } catch { throw new Blocked('apply-pack: the conflict files of ' + f.resolve + ' are gone', 'run kit apply-pack --file <pack> again'); }
  const base = baseOf(area, home, ws), dest = resolve(base, rel);
  if (f.take === 'theirs') {
    let out = theirs;
    if (f['append-ours-tail'] && ours) {
      const o = ours.toString('utf8').split('\n'), t = theirs.toString('utf8').split('\n');
      let n = 0; while (n < o.length && n < t.length && o[n] === t[n]) n++;
      const tail = o.slice(n).join('\n');
      if (tail !== '') out = Buffer.from(theirs.toString('utf8') + (theirs.length && !theirs.toString('utf8').endsWith('\n') ? '\n' : '') + tail);
    }
    if (existsSync(dest)) { const b = join(kitDir, 'backup', stampNow(), area, rel); mkdirSync(dirname(b), { recursive: true }); copyFileSync(dest, b); }
    atomicWrite(dest, out);
  }
  for (const ext of ['.ours', '.theirs', '.base-sha']) if (existsSync(cb + ext)) renameSync(cb + ext, cb + ext + '.done');
  const st = { ...state, base: { ...(state.base || {}), [key]: sha256(theirs) }, conflicts: pending.filter(k => k !== key) };
  if (st.conflicts.length === 0) { if (st.pendingPack) st.packSha256 = st.pendingPack; delete st.conflicts; delete st.pendingPack; delete st.conflictsDir; }
  atomicWrite(statePath, Buffer.from(JSON.stringify(st, null, 2) + '\n'));
  say('resolved ' + f.resolve + ' (take ' + f.take + (f['append-ours-tail'] ? ', ours tail appended' : '') + '); ' + (st.conflicts ? st.conflicts.length + ' open' : 'none open'));
  return 0;
}
await scriptMain(import.meta.url, 'apply-pack', runApplyPack);
