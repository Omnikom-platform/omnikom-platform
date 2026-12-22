// T-Y2: kit profile-sync --enable / --status, and doctor FAIL profile-conflict. Fixture HOME only; the User env write and tasks.ps1 are recording stubs.
import { readFileSync, existsSync, mkdirSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { put } from './lib.mjs';

const git = (cwd, a, env) => spawnSync('git', ['-c', 'user.name=kit', '-c', 'user.email=kit@example.test', ...a], { cwd, env, encoding: 'utf8', timeout: 30000 });
// no -c: the identity git finds on its own, as the hourly sync does
const bare = (cwd, a, env) => spawnSync('git', a, { cwd, env, encoding: 'utf8', timeout: 30000 });
// git sees the fixture's files only: no system config, the global file inside `home`, no identity from this shell
function isolate(env, home) {
  const e = { ...env, HOME: home, USERPROFILE: home, GIT_CONFIG_GLOBAL: join(home, '.gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
    // no identity guessed from the computer's own user and host name: the same answer on every machine
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'user.useConfigOnly', GIT_CONFIG_VALUE_0: 'true', OMNIKOM_MACHINE_FILE: join(home, '.claude', 'machine.local.json') };
  for (const k of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL', 'GIT_DIR']) delete e[k];
  return e;
}
// a profile clone in <root>/<name>/.claude, its origin one commit ahead and itself one commit ahead: a pull --rebase has to commit.
// built once per test as <root>/seed (with seed.git and the second clone seed-other), copied for each name
function fixture(ctx, name) {
  const home = join(ctx.dir, name), prof = join(home, '.claude'), seed = join(ctx.dir, 'seed'), origin = seed + '.git', other = seed + '-other';
  mkdirSync(home);
  const env = isolate(ctx.env, home);
  if (!existsSync(seed)) {
    const add = (dir, file) => { put(join(dir, file), file + '\n'); git(dir, ['add', file], env); git(dir, ['commit', '-q', '-m', file], env); };
    git(ctx.dir, ['init', '-q', '--bare', origin], env);
    git(ctx.dir, ['clone', '-q', origin, other], env);
    add(other, 'a.txt'); git(other, ['push', '-q', 'origin', 'HEAD'], env);
    git(ctx.dir, ['clone', '-q', origin, seed], env);
    add(other, 'b.txt'); git(other, ['push', '-q', 'origin', 'HEAD'], env);
    add(seed, 'local.txt');
  }
  cpSync(seed, prof, { recursive: true });
  const read = p => existsSync(p) ? readFileSync(p, 'utf8') : null;
  const lines = [];
  const f = { home, prof, env, lines, stored: [],
    global: () => read(env.GIT_CONFIG_GLOBAL),
    local: () => read(join(prof, '.git', 'config')),
    get: (scope, key) => bare(prof, ['config', scope, '--get', key], env).stdout.trim(),
    run: async (flag, runProfileSync) => { lines.length = 0; const code = await runProfileSync([flag], env, l => lines.push(l), { home, setUserEnv: () => {}, runTasks: () => 0, storedVars: names => names.filter(n => f.stored.includes(n)) }); return { code, out: lines.join('|') }; },
  };
  return f;
}
const why = r => r.status === 0 ? '' : ' exit ' + r.status + ': ' + r.stderr.split(/\r?\n/).filter(l => /identity|fatal/i.test(l)).join(' / ');

export const tests = [
  { id: 'T-Y2', needs: ['git'], async run(ctx) {
    const home = ctx.dir, prof = join(home, '.claude'), origin = join(ctx.dir, 'origin.git');
    Object.assign(ctx.env, isolate(ctx.env, home));
    // this machine's person has an identity (T-Y3 covers the machine without one)
    put(ctx.env.GIT_CONFIG_GLOBAL, '[user]\n\tname = Person\n\temail = person@example.test\n');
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
  { id: 'T-Y3', needs: ['git'], async run(ctx) {
    const { runProfileSync } = await import('../profile-sync.mjs');
    const BROKEN = /^profile push off; conflict none; no git identity \(run kit profile-sync --enable\)$/;
    // a new machine: no identity anywhere. The clone's push URL already equals its fetch URL, as on a machine enabled before this fix
    const a = fixture(ctx, 'new');
    put(a.env.OMNIKOM_MACHINE_FILE, JSON.stringify({ kitDevice: 'FIX-PC-0a1b2c' }));
    const before = await a.run('--status', runProfileSync);
    let r = await a.run('--enable', runProfileSync);
    ctx.ok(r.code === 0, 'enable exit ' + r.code);
    const rebase = bare(a.prof, ['pull', '--rebase', '--quiet'], a.env);
    put(join(a.prof, 'c.txt'), 'c\n'); bare(a.prof, ['add', 'c.txt'], a.env);
    const commit = bare(a.prof, ['commit', '-q', '-m', 'c'], a.env);
    ctx.ok(rebase.status === 0 && commit.status === 0, 'no identity, after --enable: pull --rebase' + why(rebase) + ' | commit' + why(commit));
    ctx.ok(BROKEN.test(before.out), 'status before the identity: ' + before.out);
    ctx.eq([a.get('--local', 'user.name'), a.get('--local', 'user.email')], ['kit FIX-PC-0a1b2c', 'kit@fix-pc-0a1b2c.invalid'], 'the clone identity names the device');
    ctx.eq(a.global(), null, 'the global config is not written');
    r = await a.run('--status', runProfileSync);
    ctx.eq(r.out, 'profile push on; conflict none', 'status after --enable');
    // no kit device name: the computer name
    const b = fixture(ctx, 'noname');
    b.env.COMPUTERNAME = 'FIX_BOX 2';
    await b.run('--enable', runProfileSync);
    ctx.eq([b.get('--local', 'user.name'), b.get('--local', 'user.email')], ['kit FIX_BOX 2', 'kit@fix-box-2.invalid'], 'the clone identity names the computer');
    // a person's identity, global or local: both config files stay byte-equal
    for (const scope of ['--global', '--local']) {
      const p = fixture(ctx, 'person' + scope);
      for (const [k, v] of [['user.name', 'Person'], ['user.email', 'person@example.test']]) bare(p.prof, ['config', scope, k, v], p.env);
      bare(p.prof, ['remote', 'set-url', '--push', 'origin', bare(p.prof, ['remote', 'get-url', 'origin'], p.env).stdout.trim()], p.env);
      const was = [p.global(), p.local()];
      r = await p.run('--enable', runProfileSync);
      ctx.ok(r.code === 0, scope + ' identity: enable exit ' + r.code);
      ctx.eq([p.global(), p.local()], was, scope + ' identity: config files byte-equal');
      r = await p.run('--status', runProfileSync);
      ctx.eq(r.out, 'profile push on; conflict none', scope + ' identity: status');
    }
    // half an identity: the person's half stays, only the missing half is set, in the clone
    const h = fixture(ctx, 'half');
    bare(h.prof, ['config', '--global', 'user.name', 'Person'], h.env);
    const was = h.global();
    await h.run('--enable', runProfileSync);
    ctx.eq(h.global(), was, 'half identity: global byte-equal');
    ctx.eq([h.get('--local', 'user.name'), bare(h.prof, ['config', '--get', 'user.name'], h.env).stdout.trim()], ['', 'Person'], 'half identity: the name is still the person\'s');
    ctx.ok(h.get('--local', 'user.email').endsWith('.invalid'), 'half identity: email set in the clone: ' + h.get('--local', 'user.email'));
  } },
  { id: 'T-Y4', needs: ['git'], async run(ctx) {
    const { runProfileSync } = await import('../profile-sync.mjs');
    const ON = 'profile push on; conflict none', NONE = 'profile push off; conflict none; no git identity (run kit profile-sync --enable)';
    const works = f => { const c = bare(f.prof, ['commit', '-q', '--allow-empty', '-m', 'c'], f.env); const r = bare(f.prof, ['pull', '--rebase', '--quiet'], f.env); return c.status === 0 && r.status === 0 ? 'works' : why(c) + why(r); };
    const bad = [];
    const same = (got, want, m) => { if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(m + ': ' + JSON.stringify(got) + ' not ' + JSON.stringify(want)); };
    // a device name an address cannot carry: the address stays a valid one, the sync works
    for (const [i, [device, computer, address]] of [['  ', 'BOX 7', 'kit@box-7.invalid'], ['\u00c9\u00c0', 'x', 'kit@device.invalid'], ['(Zo\u00e9 <PC>)', 'x', 'kit@zo-pc.invalid']].entries()) {
      const f = fixture(ctx, 'dev' + i);
      put(f.env.OMNIKOM_MACHINE_FILE, JSON.stringify({ kitDevice: device })); f.env.COMPUTERNAME = computer;
      await f.run('--enable', runProfileSync);
      same([f.get('--local', 'user.email'), works(f)], [address, 'works'], 'device "' + device + '"');
      if (i === 0) same(f.get('--local', 'user.name'), 'kit BOX 7', 'blank device: name');
    }
    // identities git finds outside user.name and user.email of the config files: the sync works, so status is on and --enable writes nothing
    const VARS = { GIT_AUTHOR_NAME: 'Person', GIT_AUTHOR_EMAIL: 'p@example.test', GIT_COMMITTER_NAME: 'Person', GIT_COMMITTER_EMAIL: 'p@example.test' };
    const cases = {
      include: f => { put(join(f.home, 'me.inc'), '[user]\n\tname = Person\n\temail = p@example.test\n'); put(f.env.GIT_CONFIG_GLOBAL, '[include]\n\tpath = me.inc\n'); },
      roles: f => put(f.env.GIT_CONFIG_GLOBAL, '[author]\n\tname = Person\n\temail = p@example.test\n[committer]\n\tname = Person\n\temail = p@example.test\n'),
      stored: f => { Object.assign(f.env, VARS); f.stored = Object.keys(VARS); },
    };
    for (const [name, make] of Object.entries(cases)) {
      const f = fixture(ctx, name); make(f);
      bare(f.prof, ['remote', 'set-url', '--push', 'origin', bare(f.prof, ['remote', 'get-url', 'origin'], f.env).stdout.trim()], f.env);
      const was = [f.global(), f.local()];
      const s = await f.run('--status', runProfileSync);
      await f.run('--enable', runProfileSync);
      same([s.out, f.global() === was[0], f.local() === was[1], works(f)], [ON, true, true, 'works'], name + ' identity');
    }
    // GIT_* variables of this shell only: the hourly task has none of them
    const s = fixture(ctx, 'shell'); Object.assign(s.env, VARS);
    const before = await s.run('--status', runProfileSync);
    await s.run('--enable', runProfileSync);
    for (const k of Object.keys(VARS)) delete s.env[k];
    same([before.out, works(s)], [NONE, 'works'], 'shell-only identity');
    // a value git refuses is a person's: it stays, and --enable does not say "on"
    const x = fixture(ctx, 'refused');
    put(x.env.GIT_CONFIG_GLOBAL, '[user]\n\tname = ,:\n\temail = p@example.test\n');
    let err = null;
    try { await x.run('--enable', runProfileSync); } catch (e) { err = e; }
    same([x.lines, /git refuses/.test(String(err && err.message)), x.get('--global', 'user.name')], [[], true, ',:'], 'a name git refuses');
    // GIT_DIR in the shell (a git hook sets it): the other clone is not written
    const g = fixture(ctx, 'gitdir'), other = join(ctx.dir, 'seed-other', '.git');
    const was = readFileSync(join(other, 'config'), 'utf8');
    await g.run('--enable', runProfileSync).catch(() => {});
    g.env.GIT_DIR = other;
    await g.run('--enable', runProfileSync).catch(() => {});
    delete g.env.GIT_DIR;
    same([readFileSync(join(other, 'config'), 'utf8') === was, works(g)], [true, 'works'], 'GIT_DIR of another clone');
    ctx.ok(!bad.length, bad.join(' | '));
  } },
];
