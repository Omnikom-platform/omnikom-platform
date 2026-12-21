// T-K1, T-R1, T-D1: kit machine-keys, resume, doctor, on fixtures built at run time under the test's own dir.
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { join, resolve, delimiter } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { put } from './lib.mjs';

const sha = b => createHash('sha256').update(b).digest('hex');
const read = p => readFileSync(p, 'utf8');
const KEYS = ['workspaceDir', 'claudeExe', 'procExe', 'kitDevice'];
// a PATH with no claude on it (the system dir only), so the claudeExe lookup is the fallback under HOME
const BARE = { PATH: process.platform === 'win32' ? (process.env.SystemRoot || 'C:\\Windows') + '\\System32' : '/usr/bin:/bin' };

export const tests = [
  { id: 'T-K1', async run(ctx) {
    const home = ctx.dir, ws = join(ctx.dir, 'newws'), mf = join(home, '.claude', 'machine.local.json');
    const oldKeys = { workspaceDir: 'D:/old/place', reaperScript: 'D:/x/reap.mjs' };
    put(mf, JSON.stringify(oldKeys, null, 2) + '\n');
    put(join(home, '.local', 'bin', 'claude.exe'), 'stub');
    // the stand-in of build.cmd: counts its runs, makes proc.exe
    const counter = join(ctx.dir, 'proc-build-count.txt');
    const stub = join(ctx.dir, 'proc-build-stub.mjs');
    put(stub, "import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'; import { join } from 'node:path';\n" +
      "const d = join(process.env.USERPROFILE, '.claude', 'tools', 'proc'); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'proc.exe'), 'stub');\n" +
      "appendFileSync(" + JSON.stringify(counter) + ", 'x');\n");
    const env = { ...BARE, KIT_PROC_BUILD: stub, COMPUTERNAME: 'KITBOX' };
    let r = ctx.kit(['machine-keys', '--workspace', ws], { env });
    ctx.ok(r.status === 2, 'without --write exit ' + r.status);
    r = ctx.kit(['machine-keys', '--write', '--workspace', ws], { env });
    ctx.ok(r.status === 0, 'exit ' + r.status + ': ' + r.out.slice(0, 300));
    ctx.ok(/added: claudeExe, procExe, kitDevice/.test(r.out), 'added line: ' + r.out.slice(0, 200));
    const m = JSON.parse(read(mf));
    ctx.eq(m.workspaceDir, oldKeys.workspaceDir, 'workspaceDir kept');
    ctx.eq(m.reaperScript, oldKeys.reaperScript, 'reaperScript kept');
    ctx.eq(Object.keys(m).sort(), [...KEYS, 'reaperScript'].sort(), 'keys');
    ctx.eq(m.claudeExe.replace(/\\/g, '/'), join(home, '.local', 'bin', 'claude.exe').replace(/\\/g, '/'), 'claudeExe fallback under HOME');
    ctx.eq(m.procExe.replace(/\\/g, '/'), join(home, '.claude', 'tools', 'proc', 'proc.exe').replace(/\\/g, '/'), 'procExe');
    ctx.ok(/^KITBOX-[0-9a-f]{6}$/.test(m.kitDevice), 'kitDevice ' + m.kitDevice);
    ctx.eq(read(counter), 'x', 'proc build ran once');
    const before = read(mf);
    r = ctx.kit(['machine-keys', '--write', '--workspace', ws], { env });
    ctx.ok(r.status === 0 && /nothing to add/.test(r.out), 'second run: ' + r.status + ' ' + r.out.slice(0, 200));
    ctx.eq(read(mf), before, 'second run leaves the file byte-equal');
    ctx.eq(read(counter), 'x', 'proc build not run again');
    // a missing machine file: created with workspaceDir (slashes) from --workspace
    const home2 = join(ctx.dir, 'h2');
    put(join(home2, '.local', 'bin', 'claude.exe'), 'stub');
    r = ctx.kit(['machine-keys', '--write', '--workspace', ws], { home: home2, env: { ...env, USERPROFILE: home2, HOME: home2 } });
    ctx.ok(r.status === 0, 'fresh machine exit ' + r.status + ': ' + r.out.slice(0, 300));
    const m2 = JSON.parse(read(join(home2, '.claude', 'machine.local.json')));
    ctx.eq(m2.workspaceDir, resolve(ws).replace(/\\/g, '/'), 'workspaceDir with /');
    // no claude anywhere: BLOCKED
    const home3 = join(ctx.dir, 'h3');
    r = ctx.kit(['machine-keys', '--write', '--workspace', ws], { home: home3, env: { ...env, USERPROFILE: home3, HOME: home3 } });
    ctx.ok(r.status === 3 && /BLOCKED/.test(r.out), 'no claude exit ' + r.status + ': ' + r.out.slice(0, 200));
  } },

  { id: 'T-R1', async run(ctx) {
    const ws = join(ctx.dir, 'ws'), hoo = join(ws, 'head-of-operations'), pos = join(hoo, '.claude', 'POSITION.md');
    const lines = [];
    for (let i = 1; i <= 500; i++) {
      const head = i === 200 ? '## 2026-12-19 the last block header' : i === 100 ? '## 2026-12-01 an older block' : 'line ' + String(i).padStart(3, '0') + ' ';
      lines.push(head.padEnd(i <= 200 ? 104 : 129, i === 200 ? ' ' : 'x'));
    }
    lines[199] = lines[199].trimEnd();
    const body = lines.join('\n') + '\n';
    put(pos, body);
    ctx.ok(body.length > 50000, 'fixture is big: ' + body.length);
    const mf = join(ctx.dir, '.claude', 'machine.local.json');
    put(mf, JSON.stringify({ workspaceDir: ws, claudeExe: 'C:\\tools\\claude.exe', procExe: 'x', kitDevice: 'KITBOX-a1b2c3' }) + '\n');
    put(join(ctx.dir, '.omnikom-kit', 'state.json'), JSON.stringify({ packSha256: 'f'.repeat(64) }) + '\n');
    put(join(ctx.dir, '.claude', 'lean', 'lean-head.settings.json'), '{}\n');
    const { KINDS } = await import('../../omnikom-cli/commands/session.mjs');
    let r = ctx.kit(['resume', '--workspace', ws, '--no-launch']);
    ctx.ok(r.status === 0, 'exit ' + r.status + ': ' + r.out.slice(0, 300));
    const disk = read(pos);
    const dl = disk.split('\n'); if (dl[dl.length - 1] === '') dl.pop();
    const fresh = dl.filter(l => l.includes('HEAD: fresh start on'));
    ctx.eq(fresh.length, 1, 'one fresh-start line');
    ctx.ok(/^- \d{4}-\d{2}-\d{2} \d{1,2}:\d{2} (AM|PM) HEAD: fresh start on KITBOX-a1b2c3 by kit resume; no transcript travels; brief RESUME-BRIEF\.md$/.test(fresh[0]), 'line form: ' + fresh[0]);
    ctx.eq(dl.slice(0, 500), lines.map((l, i) => l), 'old lines untouched');
    // the brief
    const bf = join(hoo, '.claude', 'RESUME-BRIEF.md');
    const brief = read(bf), bl = brief.split('\n'); if (bl[bl.length - 1] === '') bl.pop();
    const expect = '# RESUME-BRIEF ';
    ctx.ok(bl[0].startsWith(expect) && bl[0].includes(' from POSITION.md (' + Buffer.byteLength(disk) + ' B, ' + dl.length + ' lines, sha256 ' + sha(disk) + ')'), 'brief line 1: ' + bl[0]);
    ctx.eq(bl[1], lines[199], 'brief line 2 = the last "## " line');
    ctx.eq(bl[2], '...', 'brief line 3');
    const tail = bl.slice(3);
    ctx.ok(tail.length <= 300 && tail.length > 0, 'tail lines ' + tail.length);
    ctx.ok(Buffer.byteLength(tail.join('\n') + '\n') <= 40000, 'tail bytes');
    ctx.eq(tail, dl.slice(dl.length - tail.length), 'tail is the last whole lines');
    ctx.eq(tail[tail.length - 1], fresh[0], 'brief ends with the POSITION last line');
    ctx.ok(Buffer.byteLength(brief) <= 41000, 'brief size ' + Buffer.byteLength(brief));
    // the launcher
    const lf = join(ws, 'resume', 'resume-head-new-device.cmd'), raw = read(lf);
    ctx.ok(raw.includes('\r\n') && !/[^\r]\n/.test(raw), 'launcher is CRLF');
    const ll = raw.split('\r\n');
    ctx.eq(ll[0], '@echo off', 'launcher line 1');
    ctx.ok(/^rem kit resume \d{4}-\d{2}-\d{2}T/.test(ll[1]), 'rem line ' + ll[1]);
    ctx.ok(ll.includes('set OMNIKOM_SESSION_KIND=head'), 'kind head');
    ctx.ok(!raw.includes('OMNIKOM_ROLE') && !raw.includes('--resume') && !raw.includes('HEAD-SESSION'), 'no --resume, OMNIKOM_ROLE or HEAD-SESSION');
    ctx.ok(ll.some(l => /^set CLAUDE_CODE_SESSION_ID=$/.test(l)), 'cleared markers');
    ctx.ok(ll.some(l => /^title HEAD-OF-OPERATIONS_[A-Z][A-Za-z0-9.-]*_\d{4}-\d{2}-\d{2}$/.test(l)), 'title');
    ctx.ok(ll.includes('cd /d "' + ws.replace(/\//g, '\\') + '"'), 'cd line: ' + ll.filter(l => l.startsWith('cd')));
    const cl = ll.find(l => l.startsWith('"C:\\tools\\claude.exe"'));
    ctx.ok(cl, 'claude line');
    ctx.ok(cl.includes(' --model ' + KINDS.head.model + ' ') && cl.includes(' --effort ' + KINDS.head.effort + ' ') && cl.includes(' --autocompact ' + KINDS.head.window + ' ') && cl.includes(' --remote-control ') && cl.includes(' --permission-mode ' + KINDS.head.permissionMode + ' '), 'claude flags: ' + cl);
    ctx.ok(cl.includes('--settings "' + join(ctx.dir, '.claude', 'lean', 'lean-head.settings.json').replace(/\//g, '\\') + '"'), 'settings when present');
    ctx.ok(cl.endsWith('"You are HEAD, the head of operations, starting fresh on KITBOX-a1b2c3; no transcript came with you. Read head-of-operations\\.claude\\RESUME-BRIEF.md whole first, then head-of-operations\\QUALITY-LOOP.md and head-of-operations\\drafts\\hive\\BOOT.md. Recreate the QUALITY LOOP cron as QUALITY-LOOP.md says, then continue the open work the brief names."'), 'BOOT text: ' + cl.slice(-200));
    // the second run: no new line (m6)
    const lens = read(pos);
    r = ctx.kit(['resume', '--workspace', ws, '--no-launch']);
    ctx.ok(r.status === 0, 'second exit ' + r.status);
    ctx.eq(read(pos), lens, 'POSITION.md unchanged by the second run');
    // no settings file: no --settings
    writeFileSync(join(ctx.dir, '.claude', 'lean', 'lean-head.settings.json'), '{}');
    spawnSync(process.execPath, ['-e', 'require("fs").unlinkSync(process.argv[1])', join(ctx.dir, '.claude', 'lean', 'lean-head.settings.json')], { timeout: 30000 });
    r = ctx.kit(['resume', '--workspace', ws, '--no-launch']);
    ctx.ok(r.status === 0 && !read(lf).includes('--settings'), 'no --settings without the file');
    // POSITION.md absent: 3
    const ws2 = join(ctx.dir, 'ws2');
    r = ctx.kit(['resume', '--workspace', ws2, '--no-launch']);
    ctx.ok(r.status === 3 && /apply-pack/.test(r.out), 'no POSITION exit ' + r.status + ': ' + r.out.slice(0, 200));
    // the 40,000 B cap (the fixture above meets the 300-line cap first): 100 lines of 1,000 B -> the last 40 whole lines.
    // state.json already holds resumeAt for this pack, so no line is appended to this POSITION.md.
    const ws3 = join(ctx.dir, 'ws3'), pos3 = join(ws3, 'head-of-operations', '.claude', 'POSITION.md');
    const big = []; for (let i = 1; i <= 100; i++) big.push((i === 10 ? '## big block ' : 'big ' + i + ' ').padEnd(999, 'y'));
    put(pos3, big.join('\n') + '\n');
    r = ctx.kit(['resume', '--workspace', ws3, '--no-launch']);
    ctx.ok(r.status === 0, 'byte cap exit ' + r.status + ': ' + r.out.slice(0, 200));
    const b3 = read(join(ws3, 'head-of-operations', '.claude', 'RESUME-BRIEF.md')).split('\n'); if (b3[b3.length - 1] === '') b3.pop();
    ctx.eq(b3[1], big[9], 'byte cap: line 2 = the last "## " line');
    ctx.eq(b3.length - 3, 40, 'byte cap: 40 tail lines of 1,000 B');
    ctx.ok(JSON.stringify(b3.slice(3)) === JSON.stringify(big.slice(60)), 'byte cap: the tail is the last 40 whole lines');
    // after a rotation: no "## " line left, a KIT-ROTATED pointer carries the heading -> brief line 2 = that heading
    const ws4 = join(ctx.dir, 'ws4'), pos4 = join(ws4, 'head-of-operations', '.claude', 'POSITION.md');
    put(pos4, 'HISTORY: x\n# Position\nKIT-ROTATED 2026-12-21T00:00:00.000Z: older lines, including those line 1 describes, are in .claude/position-archive/POSITION-2026-12.md; last heading: ## 2026-12-20 the rotated block\nplain tail line\n');
    r = ctx.kit(['resume', '--workspace', ws4, '--no-launch']);
    ctx.ok(r.status === 0, 'rotated exit ' + r.status + ': ' + r.out.slice(0, 200));
    const b4 = read(join(ws4, 'head-of-operations', '.claude', 'RESUME-BRIEF.md')).split('\n');
    ctx.eq(b4[1], '## 2026-12-20 the rotated block', 'rotated: line 2 = the pointer heading');
  } },

  { id: 'T-D1', needs: ['git'], async run(ctx) {
    const ws = join(ctx.dir, 'ws'), home = ctx.dir;
    const git = (cwd, a) => spawnSync('git', ['-c', 'user.name=kit', '-c', 'user.email=kit@example.test', ...a], { cwd, encoding: 'utf8', timeout: 30000 });
    put(join(ws, 'head-of-operations', '.claude', 'POSITION.md'), '# p\n');
    put(join(ws, 'code', 'main', '.git', 'HEAD'), 'ref: refs/heads/master\n');
    put(join(ws, 'code', 'main', 'apps', 'dashboard', 'node_modules', '.keep'), '');
    const prof = join(home, '.claude');
    put(join(prof, '.gitignore'), 'machine.local.json\n');
    const exe = join(ctx.dir, 'bin', 'claude.exe'), proc = join(ctx.dir, 'bin', 'proc.exe');
    put(exe, 'stub'); put(proc, 'stub');
    put(join(prof, 'machine.local.json'), JSON.stringify({ workspaceDir: ws.replace(/\\/g, '/'), claudeExe: exe, procExe: proc, kitDevice: 'KITBOX-a1b2c3' }) + '\n');
    put(join(home, '.omnikom-kit', 'state.json'), JSON.stringify({ packSha256: 'a'.repeat(64) }) + '\n');
    const hookOk = join(ctx.dir, 'hooks', 'ok.mjs'); put(hookOk, '');
    put(join(prof, 'settings.json'), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'node "' + hookOk.replace(/\\/g, '/') + '"' }, { type: 'command', command: 'node "' + join(ctx.dir, 'hooks', 'gone.mjs').replace(/\\/g, '/') + '"' }] }] } }));
    git(prof, ['init', '-q']); git(prof, ['add', '-A']); git(prof, ['commit', '-q', '-m', 'x']);
    const fake = join(ctx.dir, 'doctor-fake.json');
    put(fake, JSON.stringify({ versions: { node: '24.22.1', git: '2.56.1', gh: '2.92.0', gitleaks: '8.30.1', claude: '2.1.341' }, ghSignedIn: false, claudeSignedIn: true }));
    const env = { KIT_DOCTOR_FAKE: fake };
    let r = ctx.kit(['doctor', '--workspace', ws], { env });
    ctx.ok(r.status === 0, 'complete fixture exit ' + r.status + ': ' + r.out.slice(0, 600));
    const last = r.out.trim().split('\n').pop();
    ctx.ok(/^doctor: 0 fail, \d+ info$/.test(last), 'last line: ' + last);
    ctx.ok(/INFO hook-path-missing .*gone\.mjs/.test(r.out) && /INFO gh-signed-out/.test(r.out), 'INFO lines: ' + r.out.slice(0, 600));
    ctx.ok(!/INFO hook-path-missing .*ok\.mjs/.test(r.out), 'an existing hook path is not reported');
    // procExe removed
    spawnSync(process.execPath, ['-e', 'require("fs").unlinkSync(process.argv[1])', proc], { timeout: 30000 });
    r = ctx.kit(['doctor', '--workspace', ws], { env });
    ctx.ok(r.status === 1 && /FAIL machine-key procExe/.test(r.out) && /^doctor: 1 fail, /m.test(r.out), 'procExe removed: exit ' + r.status + ': ' + r.out.slice(0, 400));
    put(proc, 'stub');
    // an old tool
    put(fake, JSON.stringify({ versions: { node: '24.22.0', git: '2.56.1', gh: '2.92.0', gitleaks: '8.30.1', claude: '2.1.341' }, ghSignedIn: true, claudeSignedIn: true }));
    r = ctx.kit(['doctor', '--workspace', ws], { env });
    ctx.ok(r.status === 1 && /FAIL tool-old node/.test(r.out), 'old node: ' + r.status + ' ' + r.out.slice(0, 300));
    put(fake, JSON.stringify({ versions: { node: '24.22.1', git: '2.56.1', gh: '2.92.0', gitleaks: '8.30.1', claude: '2.1.341' }, ghSignedIn: true, claudeSignedIn: true }));
    // dirty profile, no pack applied, no POSITION
    put(join(prof, 'stray.txt'), 'x');
    spawnSync(process.execPath, ['-e', 'require("fs").unlinkSync(process.argv[1])', join(home, '.omnikom-kit', 'state.json')], { timeout: 30000 });
    spawnSync(process.execPath, ['-e', 'require("fs").unlinkSync(process.argv[1])', join(ws, 'head-of-operations', '.claude', 'POSITION.md')], { timeout: 30000 });
    r = ctx.kit(['doctor', '--workspace', ws], { env });
    ctx.ok(r.status === 1 && /FAIL profile-dirty/.test(r.out) && /FAIL pack-not-applied/.test(r.out) && /FAIL position-missing/.test(r.out) && /^doctor: 3 fail, /m.test(r.out), 'three fails: ' + r.out.slice(0, 500));
    // no profile clone and no code/main: profile-not-clone and main-missing (the .git folders moved aside)
    renameSync(join(prof, '.git'), join(prof, 'git-off'));
    renameSync(join(ws, 'code', 'main', '.git'), join(ws, 'code', 'main', 'git-off'));
    r = ctx.kit(['doctor', '--workspace', ws], { env });
    ctx.ok(r.status === 1 && /FAIL profile-not-clone/.test(r.out) && /FAIL main-missing/.test(r.out) && /^doctor: 4 fail, /m.test(r.out), 'no clone, no main: ' + r.out.slice(0, 500));
  } },
];
