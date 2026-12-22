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

  const stage = mkdtempSync(join(tmpdir(), 'kit-pack-' + stamp() + '-'));
  const report = join(tmpdir(), 'kit-gitleaks-' + stamp() + '.json');
  try {
    const entries = [];
    for (const x of list) {
      const red = redact(readFileSync(x.abs, 'utf8'));
      const dest = join(stage, x.area, x.rel);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, red);
    }
    for (const x of list) {   // the stage, read back: the same patterns must find nothing
      const buf = readFileSync(join(stage, x.area, x.rel));
      const left = leftovers(buf.toString('utf8'));
      if (left.length) throw new Failed('unredacted ' + left[0] + ' in ' + x.rel);
      entries.push({ area: x.area, rel: x.rel, sha256: sha256(buf), size: buf.length, b64: buf.toString('base64') });
    }
    const g = run('gitleaks', ['dir', stage, '--no-banner', '--redact', '--exit-code', '1', '--report-format', 'json', '--report-path', report], { cwd: stage });
    if (g.status !== 0) {
      let hits = [];
      try { hits = JSON.parse(readFileSync(report, 'utf8')); } catch { hits = []; }
      if (!Array.isArray(hits) || hits.length === 0) throw new Blocked('pack: gitleaks failed to run (exit ' + g.status + ')', 'run gitleaks dir on a folder by hand and read its error');
      throw new Failed('gitleaks found ' + hits.length + ' hit(s): ' + hits.slice(0, 5).map(h => h.RuleID + ' in ' + String(h.File).replace(stage, '').replace(/^[\\/]+/, '').replace(/\\/g, '/')).join('; '));
    }
    const position = entries.find(e => e.rel === 'head-of-operations/.claude/POSITION.md');
    const lines = Buffer.from(position.b64, 'base64').toString('utf8').split('\n').map(l => l.trimEnd()).filter(Boolean);
    const device = f.publish ? kitDeviceOf(env) : null;   // a device = a versioned pack with parent + device (plan 3.15)
    const parent = device ? (readState(home).packSha256 || null) : undefined;
    const body = { schema: 1, made: new Date().toISOString(), from: hostname(), wsKey: wsKeyOf(ws), files: entries };
    if (device) { body.parent = parent; body.device = device; }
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
      else publishVersioned({ dir, out, digest, device, entries, ws, home });
    }
    const info = { file: out, files: entries.length, bytes: gz.length, sha256: digest, positionSha256: position.sha256, positionLastLine: lines[lines.length - 1] || '' };
    say(f.json ? JSON.stringify(info) : 'packed ' + info.files + ' files, ' + info.bytes + ' bytes, sha256 ' + digest + (f.publish ? ', published' : ''));
    return 0;
  } finally {
    rmSync(stage, { recursive: true, force: true }); rmSync(report, { force: true });
  }
}
// packs\STAMP-DEVICE.json.gz + .sha256, the newest 10 kept, the position archive copy, and this device's base map in state.json
function publishVersioned({ dir, out, digest, device, entries, ws, home }) {
  const packs = join(dir, 'packs'); mkdirSync(packs, { recursive: true });
  const name = stamp() + '-' + device + '.json.gz';
  copyFileSync(out, join(packs, name + '.tmp')); renameSync(join(packs, name + '.tmp'), join(packs, name));
  atomic(join(packs, name + '.sha256'), digest + '  ' + name + '\n');
  const all = readdirSync(packs).filter(n => n.endsWith('.json.gz') && n !== name).sort();   // the pack just written is always kept
  for (const old of all.slice(0, Math.max(0, all.length - (KEEP_PACKS - 1)))) for (const n of [old, old + '.sha256']) rmSync(join(packs, n), { force: true });
  const arcSrc = join(ws, 'head-of-operations', '.claude', 'position-archive');
  if (existsSync(arcSrc)) {
    const arcDst = join(dir, 'position-archive');
    for (const n of readdirSync(arcSrc).filter(x => x.endsWith('.md'))) {
      const buf = readFileSync(join(arcSrc, n)); const to = join(arcDst, n);
      let same = false; try { same = sha256(readFileSync(to)) === sha256(buf); } catch { same = false; }
      if (!same) atomic(to, buf);
    }
  }
  const st = readState(home), base = {};
  for (const e of entries) base[e.area + ':' + e.rel] = e.sha256;
  for (const k of Array.isArray(st.conflicts) ? st.conflicts : []) if (st.base && k in st.base) base[k] = st.base[k];   // an open conflict keeps its old base
  atomic(join(home, '.omnikom-kit', 'state.json'), Buffer.from(JSON.stringify({ ...st, packSha256: digest, base }, null, 2) + '\n'));
}
function wsKeyOf(ws) { return String(ws).replace(/[^A-Za-z0-9]/g, '-'); }
await scriptMain(import.meta.url, 'pack', runPack);
