// kit resume --workspace <ws> [--no-launch]: a fresh HEAD from the POSITION tail. No transcript, never --resume, never HEAD-SESSION.txt, never OMNIKOM_ROLE.
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync, appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { machineFilePath } from '../omnikom-cli/lib/machine.mjs';
import { KINDS, CLEARED, nameOf, localStamp } from '../omnikom-cli/commands/session.mjs';
import { scriptMain, Usage, Blocked, parseFlags } from './lib/kit-errors.mjs';

const MAX_LINES = 300, MAX_BYTES = 40000;
const atomic = (p, text) => { mkdirSync(dirname(p), { recursive: true }); const t = p + '.kit-tmp'; writeFileSync(t, text); renameSync(t, p); };
const back = p => p.replace(/\//g, '\\');
const clock = d => { const h = d.getHours(); return (h % 12 || 12) + ':' + String(d.getMinutes()).padStart(2, '0') + ' ' + (h < 12 ? 'AM' : 'PM'); };

export async function runResume(argv, env = process.env, say = l => process.stdout.write(l + '\n')) {
  const f = parseFlags(argv, ['workspace'], ['no-launch']);
  if (!f.workspace) throw new Usage('resume --workspace <ws> [--no-launch]');
  const ws = resolve(f.workspace), home = homedir();
  const pos = join(ws, 'head-of-operations', '.claude', 'POSITION.md');
  // (a)
  if (!existsSync(pos)) throw new Blocked('resume: ' + pos + ' is absent', 'run apply-pack');
  let mk = {};
  try { mk = JSON.parse(readFileSync(machineFilePath(env), 'utf8')); } catch { mk = {}; }
  for (const key of ['claudeExe', 'kitDevice']) if (typeof mk[key] !== 'string' || mk[key] === '') throw new Blocked('resume: machine.local.json has no ' + key, 'run kit machine-keys --write --workspace ' + ws);
  const statePath = join(home, '.omnikom-kit', 'state.json');
  let state = {}; try { state = JSON.parse(readFileSync(statePath, 'utf8')); } catch { state = {}; }
  const packKey = state.packSha256 || 'none';
  const now = new Date();
  // (b) once per pack (m6)
  if (!(state.resumeAt && state.resumeAt.packSha256 === packKey)) {
    const cur = readFileSync(pos, 'utf8');
    const st = localStamp(now.getTime() / 1000);
    appendFileSync(pos, (cur === '' || cur.endsWith('\n') ? '' : '\n') + '- ' + st.date + ' ' + clock(now) + ' HEAD: fresh start on ' + mk.kitDevice + ' by kit resume; no transcript travels; brief RESUME-BRIEF.md\n');
    atomic(statePath, JSON.stringify({ ...state, resumeAt: { packSha256: packKey, at: now.toISOString() } }, null, 2) + '\n');
  }
  // (c)
  const buf = readFileSync(pos);
  const text = buf.toString('utf8');
  const all = text.split('\n'); if (all[all.length - 1] === '') all.pop();
  const rotated = [...all].reverse().find(l => l.startsWith('KIT-ROTATED ') && l.includes('last heading: '));
  const heading = [...all].reverse().find(l => l.startsWith('## ')) || (rotated ? rotated.slice(rotated.lastIndexOf('last heading: ') + 14) : '(no ## line in POSITION.md)');
  const tail = []; let bytes = 0;
  for (let i = all.length - 1; i >= 0 && tail.length < MAX_LINES; i--) {
    const b = Buffer.byteLength(all[i]) + 1;
    if (bytes + b > MAX_BYTES) break;
    bytes += b; tail.unshift(all[i]);
  }
  const briefPath = join(ws, 'head-of-operations', '.claude', 'RESUME-BRIEF.md');
  atomic(briefPath, ['# RESUME-BRIEF ' + now.toISOString() + ' from POSITION.md (' + buf.length + ' B, ' + all.length + ' lines, sha256 ' + createHash('sha256').update(buf).digest('hex') + ')', heading, '...', ...tail, ''].join('\n'));
  // (d)
  const k = KINDS.head;
  const word = k.model.split('-')[1];
  const name = nameOf('head', { Model: word[0].toUpperCase() + word.slice(1), date: localStamp(now.getTime() / 1000).date });
  const lean = join(home, '.claude', 'lean', 'lean-head.settings.json');
  const boot = 'You are HEAD, the head of operations, starting fresh on ' + mk.kitDevice + '; no transcript came with you. Read head-of-operations\\.claude\\RESUME-BRIEF.md whole first, then head-of-operations\\QUALITY-LOOP.md and head-of-operations\\drafts\\hive\\BOOT.md. Recreate the QUALITY LOOP cron as QUALITY-LOOP.md says, then continue the open work the brief names.';
  const claude = '"' + mk.claudeExe + '" --name ' + name + ' --model ' + k.model + ' --effort ' + k.effort + ' --autocompact ' + k.window + (k.remoteControl ? ' --remote-control' : '') +
    ' --permission-mode ' + k.permissionMode + (existsSync(lean) ? ' --settings "' + back(lean) + '"' : '') + ' "' + boot + '"';
  const launcher = join(ws, 'resume', 'resume-head-new-device.cmd');
  atomic(launcher, ['@echo off', 'rem kit resume ' + now.toISOString(), ...CLEARED.map(m => 'set ' + m + '='), 'set OMNIKOM_SESSION_KIND=head', 'title ' + name, 'cd /d "' + back(ws) + '"', claude, ''].join('\r\n'));
  say('resume: brief ' + briefPath + ' (' + tail.length + ' tail lines), launcher ' + launcher);
  // (e)
  if (f['no-launch']) { say('resume: not launched (--no-launch)'); return 0; }
  const r = spawnSync('cmd', ['/c', 'start "' + name + '" cmd /k "' + launcher + '"'], { windowsVerbatimArguments: true, windowsHide: false, timeout: 60000 });
  if (r.error || r.status !== 0) throw new Blocked('resume: the window did not open (' + (r.error ? r.error.message : 'exit ' + r.status) + ')', 'start ' + launcher + ' by hand');
  say('resume: launched ' + name);
  return 0;
}
await scriptMain(import.meta.url, 'resume', runResume);
