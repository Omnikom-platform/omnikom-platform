// kit pack --out <file> [--json] [--publish]: the head's working files (PACK_LIST) -> one redacted, gitleaks-clean, sha-checked pack.
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, renameSync, statSync, existsSync, copyFileSync, readdirSync } from 'node:fs';
import { homedir, tmpdir, hostname } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { machinePath, machineFilePath } from '../omnikom-cli/lib/machine.mjs';
import { scriptMain, Usage, Blocked, Failed, parseFlags } from './lib/kit-errors.mjs';
import { listPackFiles, REQUIRED, MAX_FILE, MAX_TOTAL } from './lib/pack-list.mjs';
import { globalIdentity } from './lib/git-identity.mjs';

const sha256 = b => createHash('sha256').update(b).digest('hex');
const ALLOWED_DOMAIN = /^(omnikom\.io|omnikom\.ai|users\.noreply\.github\.com|anthropic\.com|example\.(com|org|net|test|invalid))$/i;
const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const PHONES = [/(?<![\w.])(\+?1[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(?![\w.])/g, /\+\d{1,3}([ .-]?\d){8,12}(?![\w.])/g];

export function redact(text) {
  let t = text.replace(EMAIL, (m, dom) => (ALLOWED_DOMAIN.test(dom) ? m : '[email]'));
  for (const re of PHONES) t = t.replace(re, '[phone]');
  return t;
}
// the kinds of contact data still in a text (no text returned)
export function leftovers(text) {
  const kinds = [];
  for (const m of text.matchAll(EMAIL)) if (!ALLOWED_DOMAIN.test(m[1])) { kinds.push('e-mail'); break; }
  if (PHONES.some(re => new RegExp(re.source, 'g').test(text))) kinds.push('phone');
  return kinds;
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
const KEEP_PACKS = 10;
// kitDevice of this machine (machine.local.json), or null: no value = the slice-1 publish result
function kitDeviceOf(env) {
  let v = null; try { v = JSON.parse(readFileSync(machineFilePath(env), 'utf8')).kitDevice; } catch { v = null; }
  if (typeof v !== 'string' || v === '') return null;
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(v)) throw new Blocked('pack: kitDevice "' + v + '" is not a plain name', 'correct kitDevice in machine.local.json');
  return v;
}
function readState(home) { try { return JSON.parse(readFileSync(join(home, '.omnikom-kit', 'state.json'), 'utf8')); } catch { return {}; } }
function atomic(dest, buf) { mkdirSync(dirname(dest), { recursive: true }); const t = dest + '.tmp'; writeFileSync(t, buf); renameSync(t, dest); }
const run = (cmd, args, opts) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024, ...opts });

// the stage of a run that was killed (a run lasts minutes, so 1 hour old = dead)
function sweepDeadStages() {
  for (const n of readdirSync(tmpdir()).filter(x => x.startsWith('kit-pack-'))) {
    const p = join(tmpdir(), n);
    try { if (Date.now() - statSync(p).mtimeMs > 3600000) rmSync(p, { recursive: true, force: true }); } catch { /* another run removed it */ }
  }
}

export async function runPack(argv, env = process.env, say = l => process.stdout.write(l + '\n')) {
  const f = parseFlags(argv, ['out'], ['json', 'publish']);
  if (!f.out) throw new Usage('pack needs --out <file>');
  const ws = machinePath('workspaceDir', 'dir', env);
  const home = homedir();
  const list = listPackFiles(ws, home);
  for (const r of REQUIRED) if (!list.some(x => x.area + ':' + x.rel === r)) throw new Blocked('pack: ' + r + ' is missing', 'restore the file, or run the pack on the head machine');
  let total = 0;
  for (const x of list) {
    const size = statSync(x.abs).size; x.size = size; total += size;
    if (size > MAX_FILE) throw new Blocked('pack: ' + x.rel + ' ' + size + ' over 8 MB', 'POSITION rotation (Later)');
  }
  if (total > MAX_TOTAL) throw new Blocked('pack: total ' + total + ' over 32 MB', 'POSITION rotation (Later)');
  if (run('gitleaks', ['version']).error) throw new Blocked('pack: gitleaks is not on PATH', 'install gitleaks 8.30.1 and put it on PATH');

  const device = f.publish ? kitDeviceOf(env) : null;   // a device = a versioned pack with parent + device (plan 3.15)
  // only a device publish copies the position archive to the Drive; its files go through the same redaction and gitleaks stage as the pack
  const arcSrc = join(ws, 'head-of-operations', '.claude', 'position-archive');
  const archive = device && existsSync(arcSrc) ? readdirSync(arcSrc).filter(n => n.endsWith('.md')).map(n => ({ area: '', rel: 'position-archive/' + n, name: n, abs: join(arcSrc, n) })) : [];
  sweepDeadStages();
  const stage = mkdtempSync(join(tmpdir(), 'kit-pack-' + stamp() + '-'));
  const report = join(tmpdir(), 'kit-gitleaks-' + stamp() + '.json');
  try {
    const entries = [];
    for (const x of [...list, ...archive]) {
      const raw = readFileSync(x.abs, 'utf8');
      if (archive.includes(x) && raw.includes('\0')) throw new Failed(x.rel + ' is not UTF-8 text: the secret scan cannot read it');   // UTF-16 or binary
      const red = redact(raw);
      const dest = join(stage, x.area, x.rel);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, red);
    }
    for (const x of [...list, ...archive]) {   // the stage, read back: the same patterns must find nothing
      const buf = readFileSync(join(stage, x.area, x.rel));
      const left = leftovers(buf.toString('utf8'));
      if (left.length) throw new Failed('unredacted ' + left[0] + ' in ' + x.rel);
      x.clean = buf;
    }
    for (const x of list) entries.push({ area: x.area, rel: x.rel, sha256: sha256(x.clean), size: x.clean.length, b64: x.clean.toString('base64') });
    const g = run('gitleaks', ['dir', stage, '--no-banner', '--redact', '--ignore-gitleaks-allow', '--log-level', 'debug', '--no-color', '--exit-code', '1', '--report-format', 'json', '--report-path', report], { cwd: stage });
    if (g.status !== 0) {
      let hits = [];
      try { hits = JSON.parse(readFileSync(report, 'utf8')); } catch { hits = []; }
      if (!Array.isArray(hits) || hits.length === 0) throw new Blocked('pack: gitleaks failed to run (exit ' + g.status + ')', 'run gitleaks dir on a folder by hand and read its error');
      throw new Failed('gitleaks found ' + hits.length + ' hit(s): ' + hits.slice(0, 5).map(h => h.RuleID + ' in ' + String(h.File).replace(stage, '').replace(/^[\\/]+/, '').replace(/\\/g, '/')).join('; '));
    }
    // gitleaks passes over a file it takes for a binary and still exits 0; only its debug log says so
    const skipped = String(g.stderr).split('\n').filter(l => /skipping (binary )?file/i.test(l));
    const unread = archive.find(x => skipped.some(l => l.replace(/\\+/g, '/').includes(x.rel)));
    if (unread) throw new Failed('gitleaks did not scan ' + unread.rel + ' (it takes the file for a binary)');
    const position = entries.find(e => e.rel === 'head-of-operations/.claude/POSITION.md');
    const lines = Buffer.from(position.b64, 'base64').toString('utf8').split('\n').map(l => l.trimEnd()).filter(Boolean);
    const parent = device ? (readState(home).packSha256 || null) : undefined;
    const body = { schema: 1, made: new Date().toISOString(), from: hostname(), wsKey: wsKeyOf(ws), files: entries };
    if (device) { body.parent = parent; body.device = device; }
    // this machine's name and address: in the private pack only, past the redaction (it is not a file), never printed
    const id = globalIdentity(env); if (id.name || id.email) body.identity = id;
    const gz = gzipSync(JSON.stringify(body));
    const out = resolve(f.out); mkdirSync(dirname(out), { recursive: true });
    const tmp = out + '.tmp'; writeFileSync(tmp, gz); renameSync(tmp, out);
    const digest = sha256(gz);
    if (f.publish) {
      const drive = env.KIT_DRIVE_DIR || 'G:\\My Drive';
      if (!existsSync(drive)) throw new Blocked('pack: ' + drive + ' absent', 'Google Drive for desktop, work account');
      const dir = join(drive, 'omnikom-kit'); mkdirSync(dir, { recursive: true });
      const dest = join(dir, 'head-pack.json.gz');
      copyFileSync(out, dest + '.tmp'); renameSync(dest + '.tmp', dest);
      writeFileSync(dest + '.sha256.tmp', digest + '  head-pack.json.gz\n'); renameSync(dest + '.sha256.tmp', dest + '.sha256');
      if (!device) say('versioned pack skipped: no kitDevice (kit enrol, slice 2b)');
      else publishVersioned({ dir, out, digest, device, entries, archive, home });
    }
    const info = { file: out, files: entries.length, bytes: gz.length, sha256: digest, positionSha256: position.sha256, positionLastLine: lines[lines.length - 1] || '' };
    say(f.json ? JSON.stringify(info) : 'packed ' + info.files + ' files, ' + info.bytes + ' bytes, sha256 ' + digest + (f.publish ? ', published' : ''));
    return 0;
  } finally {
    rmSync(stage, { recursive: true, force: true }); rmSync(report, { force: true });
  }
}
// packs\STAMP-DEVICE.json.gz + .sha256, the newest 10 kept, the position archive copy, and this device's base map in state.json
function publishVersioned({ dir, out, digest, device, entries, archive, home }) {
  const packs = join(dir, 'packs'); mkdirSync(packs, { recursive: true });
  const name = stamp() + '-' + device + '.json.gz';
  copyFileSync(out, join(packs, name + '.tmp')); renameSync(join(packs, name + '.tmp'), join(packs, name));
  atomic(join(packs, name + '.sha256'), digest + '  ' + name + '\n');
  const all = readdirSync(packs).filter(n => n.endsWith('.json.gz') && n !== name).sort();   // the pack just written is always kept
  for (const old of all.slice(0, Math.max(0, all.length - (KEEP_PACKS - 1)))) for (const n of [old, old + '.sha256']) rmSync(join(packs, n), { force: true });
  for (const { name, clean } of archive) {   // the staged (redacted, scanned) bytes, never the source file
    const to = join(dir, 'position-archive', name);
    let same = false; try { same = sha256(readFileSync(to)) === sha256(clean); } catch { same = false; }
    if (!same) atomic(to, clean);
  }
  const st = readState(home), base = {};
  for (const e of entries) base[e.area + ':' + e.rel] = e.sha256;
  for (const k of Array.isArray(st.conflicts) ? st.conflicts : []) if (st.base && k in st.base) base[k] = st.base[k];   // an open conflict keeps its old base
  atomic(join(home, '.omnikom-kit', 'state.json'), Buffer.from(JSON.stringify({ ...st, packSha256: digest, base }, null, 2) + '\n'));
}
function wsKeyOf(ws) { return String(ws).replace(/[^A-Za-z0-9]/g, '-'); }
await scriptMain(import.meta.url, 'pack', runPack);
