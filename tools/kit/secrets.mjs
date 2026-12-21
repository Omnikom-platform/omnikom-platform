// kit secrets export --to <dir> --device <kitDevice> | import --file <f>   Exit: 0 ok | 2 usage | 3 BLOCKED | 4 refused
// The two D8 files (names only, relative to the workspace) travel encrypted to ONE named device on a removable drive.
// AES-256-GCM, scrypt key, valid 24 h. There is NO environment switch here (defect 13): the CLI needs the owner at a keyboard
// (stdin is a TTY); the passphrase is read hidden. Output = names and counts, never a value.
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync, unlinkSync, readSync } from 'node:fs';
import { join, dirname, resolve, parse as parsePath } from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { machineFilePath } from '../omnikom-cli/lib/machine.mjs';
import { scriptMain, Usage, Blocked, Failed, Refused, parseFlags } from './lib/kit-errors.mjs';

export const D8_NAMES = ['code/main/.secrets/api-keys.env', 'code/main/creds and accounts login/.env'];
const KDF = { N: 131072, r: 8, p: 1, maxmem: 268435456 };
const HOURS_24 = 24 * 3600 * 1000;
const key = (pass, salt) => scryptSync(pass, salt, 32, KDF);
const stamp = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
// the header is GCM's additional data: a changed notAfter, device or name fails the tag like a changed byte
const aad = h => Buffer.from(JSON.stringify([h.v, h.kdf, h.N, h.r, h.p, h.maxmem, h.salt, h.iv, h.notAfter, h.device, h.names]), 'utf8');

function checkNames(names) {
  for (const n of names) if (!D8_NAMES.includes(n)) throw new Blocked('secrets: ' + n + ' is not on the D8 list', 'only ' + D8_NAMES.join(' and ') + ' travel');
}

// opts: { ws, to, device, names? }   deps: { isRemovable(dir), readPass(prompt), now() }
export function exportSecrets(opts, deps) {
  if (!opts.to || !opts.device || !opts.ws) throw new Usage('secrets export needs --to and --device');
  const names = opts.names || D8_NAMES.filter(n => existsSync(join(opts.ws, n)));
  checkNames(names);
  if (!names.length) throw new Blocked('secrets: none of the D8 files exists in ' + opts.ws, 'nothing to export');
  if (!deps.isRemovable(resolve(opts.to))) throw new Blocked('secrets: ' + opts.to + ' is not a removable drive', 'plug in the removable drive and name a folder on it');
  const pass = deps.readPass('Passphrase: '), again = deps.readPass('Passphrase again: ');
  if (!pass || pass !== again) throw new Blocked('secrets: the two passphrases differ or are empty', 'run the export again');
  const files = names.map(n => ({ name: n, b64: readFileSync(join(opts.ws, n)).toString('base64') }));
  const salt = randomBytes(16), iv = randomBytes(12), now = deps.now();
  const head = { v: 1, kdf: 'scrypt', ...KDF, salt: salt.toString('base64'), iv: iv.toString('base64'),
    notAfter: new Date(now.getTime() + HOURS_24).toISOString(), device: opts.device, names };
  const c = createCipheriv('aes-256-gcm', key(pass, salt), iv, { authTagLength: 16 });
  c.setAAD(aad(head));
  const ct = Buffer.concat([c.update(JSON.stringify(files), 'utf8'), c.final()]);
  const doc = { ...head, tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
  mkdirSync(opts.to, { recursive: true });
  const file = join(opts.to, 'secrets-' + opts.device + '-' + stamp(now) + '.enc');
  writeFileSync(file + '.tmp', JSON.stringify(doc)); renameSync(file + '.tmp', file);
  return { file, names, count: names.length };
}

// opts: { ws, file, force? }   deps: { readPass(prompt), device, now() }
export function importSecrets(opts, deps) {
  if (!opts.file || !opts.ws) throw new Usage('secrets import needs --file');
  let doc;
  try { doc = JSON.parse(readFileSync(opts.file, 'utf8')); } catch { throw new Blocked('secrets: ' + opts.file + ' is not a secrets file', 'check the file'); }
  if (!doc || doc.v !== 1 || doc.kdf !== 'scrypt') throw new Blocked('secrets: unknown file format', 'export again with this kit');
  if (doc.device !== deps.device) throw new Blocked('secrets: this file is for another device', 'export again for ' + deps.device);
  if (!(Date.parse(doc.notAfter) > deps.now().getTime())) throw new Blocked('secrets: the file has expired (24 h)', 'export again');
  let files;
  try {
    const d = createDecipheriv('aes-256-gcm', key(deps.readPass('Passphrase: '), Buffer.from(doc.salt, 'base64')), Buffer.from(doc.iv, 'base64'), { authTagLength: 16 });
    d.setAAD(aad(doc));
    d.setAuthTag(Buffer.from(doc.tag, 'base64'));
    files = JSON.parse(Buffer.concat([d.update(Buffer.from(doc.ct, 'base64')), d.final()]).toString('utf8'));
  } catch { throw new Blocked('secrets: wrong passphrase or the file was changed', 'check the passphrase; export again if the file is damaged'); }
  checkNames(files.map(f => f.name));
  const plan = files.map(f => ({ path: join(opts.ws, f.name), bytes: Buffer.from(f.b64, 'base64'), name: f.name }));
  if (!opts.force) for (const p of plan) if (existsSync(p.path) && !readFileSync(p.path).equals(p.bytes)) throw new Refused('secrets: ' + p.name + ' exists and differs; --force replaces it');
  for (const p of plan) { mkdirSync(dirname(p.path), { recursive: true }); writeFileSync(p.path + '.tmp', p.bytes); renameSync(p.path + '.tmp', p.path); }
  unlinkSync(opts.file);
  return { names: plan.map(p => p.name), count: plan.length };
}

// the real removable check: Windows drive type 2 of the target's drive letter; any other system: false
function realIsRemovable(dir) {
  if (process.platform !== 'win32') return false;
  const root = parsePath(dir).root.replace(/[\\/]+$/, '');
  if (!/^[A-Za-z]:$/.test(root)) return false;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', "(Get-CimInstance Win32_LogicalDisk -Filter \"DeviceID='" + root.toUpperCase() + "'\").DriveType"], { encoding: 'utf8', timeout: 30000 });
  return r.status === 0 && r.stdout.trim() === '2';
}

// a hidden prompt: no echo, until Enter
export function readHidden(prompt) {
  process.stderr.write(prompt);
  const buf = Buffer.alloc(1); let out = '';
  process.stdin.setRawMode(true);
  try {
    for (;;) {
      const n = readSync(0, buf, 0, 1, null); if (!n) break;
      const ch = buf.toString('utf8');
      if (ch === '\r' || ch === '\n') break;
      if (ch === '\u0003') { process.stdin.setRawMode(false); process.stderr.write('\n'); throw new Blocked('secrets: cancelled', 'run it again'); }
      if (ch === '\b' || ch === '\x7f') out = out.slice(0, -1); else out += ch;
    }
  } finally { process.stdin.setRawMode(false); process.stderr.write('\n'); }
  return out;
}

// io: { isTTY, readPass, now } only the keyboard side is injectable; the removable check and the device are always real
export const HELP = [
  'kit secrets export --to <dir> --device <kitDevice> | import --file <f> [--force]',
  'the two D8 files travel encrypted to one named device, valid 24 h; the passphrase is read hidden',
  'the keyboard check is not proof a person is present; the owner word per device is the guard',
];

export async function runSecrets(argv, env = process.env, io = {}, say = l => process.stdout.write(l + '\n')) {
  if (argv.includes('--help') || argv[0] === 'help') { for (const l of HELP) say(l); return 0; }
  const [sub, ...rest] = argv;
  if (sub !== 'export' && sub !== 'import') throw new Usage('secrets <export --to <dir> --device <kitDevice> | import --file <f> [--force]>');
  const f = parseFlags(rest, ['to', 'device', 'file'], ['force']);
  const isTTY = io.isTTY === undefined ? !!process.stdin.isTTY : io.isTTY;
  if (!isTTY) throw new Blocked('secrets need the owner at the keyboard', 'run it in a terminal you type in');
  let mk = {};
  try { mk = JSON.parse(readFileSync(machineFilePath(env), 'utf8')); } catch { /* no machine file */ }
  if (!mk.workspaceDir) throw new Blocked('secrets: machine.local.json has no workspaceDir', 'run kit machine-keys --write --workspace <ws>');
  const readPass = io.readPass || readHidden, now = io.now || (() => new Date());
  if (sub === 'export') {
    if (!f.to || !f.device) throw new Usage('secrets export --to <dir> --device <kitDevice>');
    const r = exportSecrets({ ws: mk.workspaceDir, to: f.to, device: f.device }, { isRemovable: realIsRemovable, readPass, now });
    say('exported ' + r.count + ' files for ' + f.device + ': ' + r.names.join(', ') + ' -> ' + r.file);
  } else {
    if (!f.file) throw new Usage('secrets import --file <f>');
    if (!mk.kitDevice) throw new Blocked('secrets: machine.local.json has no kitDevice', 'run kit machine-keys --write --workspace <ws>');
    const r = importSecrets({ ws: mk.workspaceDir, file: f.file, force: !!f.force }, { readPass, device: mk.kitDevice, now });
    say('imported ' + r.count + ' files: ' + r.names.join(', ') + '; the .enc file is deleted');
  }
  return 0;
}

await scriptMain(import.meta.url, 'secrets', (argv, env) => runSecrets(argv, env));
