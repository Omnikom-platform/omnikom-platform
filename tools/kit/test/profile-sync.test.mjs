// T-Y2: kit profile-sync --enable / --status, and doctor FAIL profile-conflict. Fixture HOME only; the User env write and tasks.ps1 are recording stubs.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { put } from './lib.mjs';

const git = (cwd, a) => spawnSync('git', ['-c', 'user.name=kit', '-c', 'user.email=kit@example.test', ...a], { cwd, encoding: 'utf8', timeout: 30000 });

export const tests = [
  { id: 'T-Y2', needs: ['git'], async run(ctx) {
    const home = ctx.dir, prof = join(home, '.claude'), origin = join(ctx.dir, 'origin.git');
    git(ctx.dir, ['init', '-q', '--bare', origin]);
    git(ctx.dir, ['clone', '-q', origin, prof]);
    put(join(prof, 'a.txt'), 'x\n'); git(prof, ['add', '-A']); git(prof, ['commit', '-q', '-m', 'x']);
    git(prof, ['remote', 'set-url', '--push', 'origin', 'no-push-kit-slice1']);
    const url = (kind) => git(prof, ['remote', 'get-url', ...(kind ? ['--push'] : []), 'origin']).stdout.trim();
    const { runProfileSync } = await import('../profile-sync.mjs');
    const calls = { env: [], tasks: 0 }, lines = [];
    const deps = { home, setUserEnv: (n, v) => calls.env.push([n, v]), runTasks: () => { calls.tasks++; return 0; } };
    // status before: push off
    let code = await runProfileSync(['--status'], ctx.env, l => lines.push(l), deps);
    ctx.ok(code === 0 && lines.join('|') === 'profile push off; conflict none', 'status off: ' + lines.join('|'));
    // enable
    lines.length = 0;
    code = await runProfileSync(['--enable'], ctx.env, l => lines.push(l), deps);
    ctx.ok(code === 0, 'enable exit ' + code);
    ctx.eq(url(true), url(false), 'push url = fetch url');
    ctx.ok(url(false).endsWith('origin.git'), 'fetch url kept: ' + url(false));
    ctx.eq(calls.env, [['CLAUDE_SYNC_SKIP', null]], 'User env CLAUDE_SYNC_SKIP cleared once');
    ctx.eq(calls.tasks, 1, 'tasks.ps1 run once');
    ctx.ok(lines.includes('profile push on'), 'prints profile push on: ' + lines.join('|'));
    // status after, via the CLI child
    let r = ctx.kit(['profile-sync', '--status']);
    ctx.ok(r.status === 0 && /profile push on; conflict none/.test(r.out), 'cli status: ' + r.status + ' ' + r.out.slice(0, 200));
    // no flag: usage
    r = ctx.kit(['profile-sync']);
    ctx.eq(r.status, 2, 'no flag exits 2');
    // conflict file: status names the paths, doctor fails
    // the one line sync-push.mjs writes: <ISO time> <path> <path> (the time is not a path)
    put(join(prof, 'state', 'sync-conflict.txt'), '2026-12-21T07:00:00.000Z skills/a.md memory/b.md\n');
    r = ctx.kit(['profile-sync', '--status']);
    ctx.ok(/conflict skills\/a\.md, memory\/b\.md(\r?\n|$)/.test(r.out), 'status names paths: ' + r.out.slice(0, 200));
    const ws = join(ctx.dir, 'ws');
    const fake = join(ctx.dir, 'doctor-fake.json');
    put(fake, JSON.stringify({ versions: { node: '24.22.1', git: '2.56.1', gh: '2.92.0', gitleaks: '8.30.1', claude: '2.1.341' }, ghSignedIn: true, claudeSignedIn: true }));
    r = ctx.kit(['doctor', '--workspace', ws], { env: { KIT_DOCTOR_FAKE: fake } });
    ctx.ok(/FAIL profile-conflict skills\/a\.md, memory\/b\.md(\r?\n|$)/.test(r.out), 'doctor names profile-conflict: ' + r.out.slice(0, 400));
    // a conflict whose paths the sync could not read: the file holds the time only, still a conflict
    put(join(prof, 'state', 'sync-conflict.txt'), '2026-12-21T07:00:00.000Z \n');
    r = ctx.kit(['profile-sync', '--status']);
    ctx.ok(/conflict \(paths unknown\)/.test(r.out), 'status, time only: ' + r.out.slice(0, 200));
    r = ctx.kit(['doctor', '--workspace', ws], { env: { KIT_DOCTOR_FAKE: fake } });
    ctx.ok(/FAIL profile-conflict \(paths unknown\)/.test(r.out), 'doctor, time only: ' + r.out.slice(0, 400));
    spawnSync(process.execPath, ['-e', 'require("fs").unlinkSync(process.argv[1])', join(prof, 'state', 'sync-conflict.txt')], { timeout: 30000 });
    r = ctx.kit(['doctor', '--workspace', ws], { env: { KIT_DOCTOR_FAKE: fake } });
    ctx.ok(!/profile-conflict/.test(r.out), 'absent file: no line');
    r = ctx.kit(['profile-sync', '--status']);
    ctx.ok(/conflict none/.test(r.out), 'absent: conflict none');
    // the first line of cli.mjs lists every verb its VERBS table dispatches, in table order (the S13b review: profile-sync was missing)
    const cliText = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'cli.mjs'), 'utf8');
    const listed = ((cliText.split(/\r?\n/)[0].match(/verbs: ([^.]*)\./) || [])[1] || '').split(', ');
    const table = [...cliText.slice(cliText.indexOf('const VERBS = {')).split('};')[0].matchAll(/^\s+'([a-z-]+)': async/gm)].map(m => m[1]);
    ctx.eq(listed, table, 'cli.mjs first-line verbs = the VERBS keys');
  } },
];
