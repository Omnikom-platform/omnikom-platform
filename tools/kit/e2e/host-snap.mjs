// host-snap.mjs: what the kit could ever change on a host, as JSON on stdout (plan sec. 6). Read only. HOST PASS = every field equal.
//   node tools/kit/e2e/host-snap.mjs > snap.json        compare(a, b) -> { pass, diffs[] }
import { readFileSync, readdirSync, lstatSync, existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const PROBE_FILE = 'E:\\kit-hostcheck-probe.txt';   // T-H1's two probes, nothing else is ever written
export const PROBE_REG = 'KIT_HOSTCHECK_PROBE';
const FIELDS = ['tasks', 'hashes', 'kitDir', 'hkcu', 'positionKitLines', 'tempPacks', 'remotes', 'eTop'];

const sha = p => { try { return createHash('sha256').update(readFileSync(p)).digest('hex'); } catch { return 'absent'; } };
const ps = script => {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 120000 });
  return r.status === 0 ? r.stdout.split(/\r?\n/).filter(Boolean) : ['ERROR ps exit ' + r.status];
};
const hkcu = name => {
  const r = spawnSync('reg', ['query', 'HKCU\\Environment', '/v', name], { encoding: 'utf8', timeout: 30000 });
  if (r.status !== 0) return 'absent';
  const m = /REG_\w+\s+(.*)$/m.exec(r.stdout); return m ? m[1].trim() : 'absent';
};

export function snap(env = process.env) {
  const home = env.USERPROFILE || homedir(), claude = join(home, '.claude');
  let ws = null;   // WS = machine.local.json workspaceDir; no guess (no machine file = the WS files are not hashed, POSITION count -1)
  try { ws = JSON.parse(readFileSync(env.OMNIKOM_MACHINE_FILE || join(claude, 'machine.local.json'), 'utf8')).workspaceDir || null; } catch { /* none */ }
  const files = [join(claude, 'machine.local.json'), join(claude, 'lean', 'lean-head.settings.json'), join(claude, 'state', 'sync-conflict.txt'),
    ...(ws ? [join(ws, 'resume', 'resume-head-new-device.cmd'), join(ws, 'head-of-operations', '.claude', 'RESUME-BRIEF.md')] : []), 'G:\\My Drive\\omnikom-kit\\head-pack.json.gz'];
  const hashes = {}; for (const f of files) hashes[f] = sha(f);
  const kitDir = []; const kd = join(home, '.omnikom-kit');
  const walk = (d, depth) => { let names = []; try { names = readdirSync(d); } catch { return; } for (const n of names.sort()) { const p = join(d, n); try { const s = lstatSync(p); kitDir.push(p + '|' + s.size + '|' + Math.round(s.mtimeMs)); if (s.isDirectory() && depth > 0) walk(p, depth - 1); } catch { /* gone */ } } };
  walk(kd, 4);
  let positionKitLines = 0; try { positionKitLines = readFileSync(join(ws, 'head-of-operations', '.claude', 'POSITION.md'), 'utf8').split(/\r?\n/).filter(l => l.includes('by kit resume')).length; } catch { positionKitLines = -1; }
  let tempPacks = []; try { tempPacks = readdirSync(env.TEMP || tmpdir()).filter(n => n.startsWith('kit-pack-')).sort(); } catch { /* none */ }
  const remotes = spawnSync('git', ['-C', claude, 'remote', '-v'], { encoding: 'utf8', timeout: 30000 }).stdout || 'none';
  let eTop = []; try { eTop = readdirSync('E:\\').sort(); } catch { eTop = ['absent']; }
  return {
    tasks: ps("Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\\Microsoft\\*' } | ForEach-Object { $_.TaskPath + $_.TaskName + '|' + (($_.Actions | ForEach-Object { $_.Execute + ' ' + $_.Arguments }) -join ';') + '|' + $_.Principal.UserId } | Sort-Object"),
    hashes, kitDir, hkcu: { Path: hkcu('Path'), CLAUDE_CODE_GIT_BASH_PATH: hkcu('CLAUDE_CODE_GIT_BASH_PATH'), CLAUDE_SYNC_SKIP: hkcu('CLAUDE_SYNC_SKIP'), [PROBE_REG]: hkcu(PROBE_REG) },
    positionKitLines, tempPacks, remotes, eTop,
  };
}

// -> { pass, diffs: ["field: +added -removed" | "field.key: a -> b"] }
export function compare(a, b) {
  const diffs = [];
  for (const f of FIELDS) {
    const x = a[f], y = b[f];
    if (JSON.stringify(x) === JSON.stringify(y)) continue;
    if (Array.isArray(x) && Array.isArray(y)) {
      const add = y.filter(v => !x.includes(v)), del = x.filter(v => !y.includes(v));
      diffs.push(f + ': ' + add.map(v => '+' + v).concat(del.map(v => '-' + v)).join(' '));
    } else if (x && y && typeof x === 'object') {
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (x[k] !== y[k]) diffs.push(f + '.' + k + ': ' + x[k] + ' -> ' + y[k]);
    } else diffs.push(f + ': ' + JSON.stringify(x) + ' -> ' + JSON.stringify(y));
  }
  return { pass: diffs.length === 0, diffs };
}

const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.stdout.write(JSON.stringify(snap()) + '\n');
