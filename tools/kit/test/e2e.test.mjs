// T-W1..T-W12, T-H1..T-H3: the sandbox config lint, e2e.mjs (the "never kill, BLOCKED" wait, the fixtures, the judge, the hourly wait),
// the run-e2e.ps1 blocks and static rules (T-W2s), the host-snap compare and its one-run-at-a-time lock.
// Nothing here starts Windows Sandbox: e2e.mjs runs with injected deps and a fixture HOME (deps.env = ctx.env), T-H1 touches only its two probes.
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, rmSync, statSync, utimesSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';

const HERE = dirname(fileURLToPath(import.meta.url));
const E2E = join(HERE, '..', 'e2e');
const KIT = 'C:\\fixture\\KIT-X';

// the lint of a rendered .wsb: -> list of faults (empty = clean)
export function lintWsb(xml, kit, userprofile) {
  const bad = [];
  const maps = [...xml.matchAll(/<MappedFolder>([\s\S]*?)<\/MappedFolder>/g)].map(m => ({
    host: (/<HostFolder>([\s\S]*?)<\/HostFolder>/.exec(m[1]) || [])[1], ro: (/<ReadOnly>([\s\S]*?)<\/ReadOnly>/.exec(m[1]) || [])[1],
  }));
  if (maps.length !== 2) bad.push('maps: ' + maps.length + ' (want 2)');
  const writable = maps.filter(m => m.ro !== 'true');
  if (writable.length !== 1 || writable[0].ro !== 'false' || writable[0].host !== kit + '\\e2e\\out') bad.push('writable maps: ' + JSON.stringify(writable) + ' (want only ' + kit + '\\e2e\\out)');
  const inMap = maps.find(m => m.host === kit + '\\e2e\\in');
  if (!inMap || inMap.ro !== 'true') bad.push('e2e\\in is not ReadOnly=true');
  const low = h => String(h).replace(/\//g, '\\').toLowerCase();
  const never = [low(userprofile) + '\\.claude', '.secrets', 'creds and accounts login', 'film', '.tools', 'code\\main'];
  for (const m of maps) for (const n of never) if (low(m.host).includes(n)) bad.push('HostFolder ' + m.host + ' names ' + n);
  if (!/<Networking>Enable<\/Networking>/.test(xml)) bad.push('Networking is not Enable');
  if (!/<ClipboardRedirection>Disable<\/ClipboardRedirection>/.test(xml)) bad.push('ClipboardRedirection is not Disable');
  if (xml.includes('<KIT>')) bad.push('unrendered <KIT>');
  return bad;
}

const ref40 = 'a'.repeat(40);
const RUN_E2E = join(E2E, 'run-e2e.ps1');
const WANT_IDS = [...Array.from({ length: 21 }, (_, i) => 'C' + i), 'C22', 'C23', 'C24', 'C25', 'C26'];   // slice 2a (plan sec. 11)
const SLICE1_IDS = Array.from({ length: 14 }, (_, i) => 'C' + i);
// one evidence line per check, as the planted check fails (run 2) and as the old code fails it (run 1, RED1)
const PLANTED = {
  C0: 'write to C:\\kit-out\\w.txt succeeded', C2: 'node 20.0.0 below 24.22.1 (line: v20.0.0)', C3: '1 dirty line(s):  M CLAUDE.md',
  C4: 'HEAD 1111 != ref 2222', C5: 'D:/ value in key(s) x', C6: 'sha differs: memory MEMORY.md', C7: 'brief lacks the position last line: a X',
  C8: 'doctor exit 1: FAIL machine-key procExe', C9: 'set: GH_TOKEN', C10: 'position-session-start.mjs exit 1', C11: 'second bootstrap exit 4',
  C12: 'listing a,b != a,b,extra-name', C13: 'push url C:\\kit-in\\cortex-os.bundle', C14: 'first bytes EF BB BF (BOM)', C15: 'signer O=Git for Windows, want Google LLC',
  C16: "cortex find exit 1: Cannot find package '@huggingface/transformers'", C17: 'spec x@latest in .claude.json',
  C18: 'kit position rotate exit 1: rotate failed 4: EPERM; archive length 0; nothing lost', C19: 'no warning after a 200-char line',
  C20: 'update exit 1: selftest FAIL', C22: 'CONFLICT in mine.md', C23: 'exit 3 import: GCM auth failed', C24: 'apply-pack exit 4: CONFLICT memory a.md',
  C25: '0 pairs named: none', C26: 'empty pack: no context',
};
const RED_RUN = {
  C14: 'the file starts with a BOM', C15: 'drive-install.ps1 is absent', C16: "Cannot find package '@huggingface/transformers'", C17: 'spec playwright@latest',
  C18: 'kit: unknown verb position', C19: 'memory-guard.mjs is absent', C20: 'kit: unknown verb update', C22: 'kit: unknown verb profile-sync',
  C23: 'secrets.mjs is absent', C24: 'apply-pack exit 4', C25: 'kit: unknown verb memory', C26: 'memory-route.mjs is absent',
};
const logOf = (rows, tail = 'SANDBOX FAIL 0/26') => rows.join('\r\n') + '\r\n' + tail + '\r\n';
const passRows = (ids = WANT_IDS) => ids.map(id => 'PASS ' + id + ' ok ' + id);

const gitRun = (args, env) => {
  const r = spawnSync('git', args, { encoding: 'utf8', env, timeout: 60000 });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
};
const gitOk = (args, env) => { const r = gitRun(args, env); if (r.status !== 0) throw new Error('git ' + args.join(' ') + ': ' + r.stderr.slice(0, 200)); return r.stdout.trim(); };
// a fixture ~/.claude (two commits on main) under D, and the deps e2e.mjs runs with: real git on the fixture, a fake pack, no sandbox
function harness(ctx, name, opts = {}) {
  const kit = join(ctx.dir, name), inDir = join(kit, 'e2e', 'in'), out = join(kit, 'e2e', 'out'); mkdirSync(kit, { recursive: true });
  const claude = join(ctx.dir, '.claude');
  const commit = (dir, file, text) => { writeFileSync(join(dir, file), text); gitOk(['-C', dir, 'add', file], ctx.env); gitOk(['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-qm', file], ctx.env); return gitOk(['-C', dir, 'rev-parse', 'HEAD'], ctx.env); };
  if (!existsSync(join(claude, '.git'))) { mkdirSync(claude, { recursive: true }); gitOk(['init', '-q', '-b', 'main', claude], ctx.env); commit(claude, 'CLAUDE.md', 'one\n'); commit(claude, 'two.md', 'two\n'); }
  const sha = c => createHash('sha256').update(c).digest('hex');
  const file = (area, rel, text) => ({ area, rel, sha256: sha(Buffer.from(text)), size: Buffer.byteLength(text), b64: Buffer.from(text).toString('base64') });
  const packFiles = opts.packFiles || [file('memory', 'MEMORY.md', '# index\n'), file('memory', 'b-note.md', 'bee\n'), file('memory', 'a-note.md', 'ay\n'), file('ws', 'CLAUDE.md', '# rules\n')];
  let clock = Date.UTC(2026, 11, 20, 12, 0, 0);
  const stamp = new Date(clock).toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const h = { kit, inDir, out, claude, stamp, commit, events: [], sleeps: [], started: 0, seen: {}, lines: [] };
  h.deps = {
    env: ctx.env,
    exec(cmd, args) {
      if (cmd === 'git' && args[0] !== 'ls-remote') return gitRun(args, ctx.env);
      if (cmd === 'node' && args.includes('pack')) { writeFileSync(args[args.indexOf('--out') + 1], gzipSync(JSON.stringify({ schema: 1, made: 'x', wsKey: 'k', files: packFiles }))); return { status: 0, stdout: JSON.stringify({ positionSha256: 'c'.repeat(64), positionLastLine: 'last line' }) + '\n' }; }
      return { status: 0, stdout: '' };
    },
    listProcs: () => [],
    cmdLines: () => { h.events.push('cmdLines'); return []; },
    startSandbox() {
      h.started++; h.events.push('start');
      // what the sandbox would find in the two mapped folders
      h.seen.inNames = readdirSync(inDir).sort();
      h.seen.params = JSON.parse(readFileSync(join(inDir, 'params.json'), 'utf8'));
      const so = join(out, 'sync-origin.git');
      h.seen.syncMain = existsSync(so) ? gitRun(['-C', so, 'rev-parse', 'HEAD', 'refs/heads/main'], ctx.env).stdout.trim().split('\n') : null;
      h.seen.bundleHeads = gitRun(['bundle', 'list-heads', join(inDir, 'cortex-os.bundle')], ctx.env).stdout.trim();
      if (opts.onStart) opts.onStart(h);
      else writeFileSync(join(out, 'done-' + stamp + '.txt'), logOf(passRows(), 'SANDBOX PASS 26/26'));
    },
    sleep: async ms => { h.sleeps.push(ms); h.events.push('sleep'); clock += ms; },
    now: () => clock,
    hostSnap: () => { h.events.push('snap'); return { eTop: ['a'] }; },
  };
  h.run = async (extra = [], deps = {}) => {
    const { run } = await import('../e2e/e2e.mjs');
    const code = await run(['run', '--ref', ref40, '--kit', kit, ...extra], { ...h.deps, ...deps }, { say: l => h.lines.push(l) });
    return code;
  };
  h.verdict = () => readdirSync(out).filter(n => n.startsWith('VERDICT-')).map(n => readFileSync(join(out, n), 'utf8')).join('');
  return h;
}

export const tests = [
  { id: 'T-W1', async run(ctx) {
    const { renderWsb } = await import('../e2e/e2e.mjs');
    const tpl = readFileSync(join(E2E, 'kit-e2e.wsb.template'), 'utf8');
    const xml = renderWsb(tpl, KIT);
    const bad = lintWsb(xml, KIT, ctx.real.USERPROFILE);
    ctx.eq(bad, [], 'rendered .wsb lint');
    ctx.ok(xml.includes('C:\\kit-in') && xml.includes('C:\\kit-out') && xml.includes('-File C:\\kit-in\\run-e2e.ps1'), 'sandbox folders and LogonCommand');
    // the lint itself must see a broken file
    ctx.ok(lintWsb(xml.replace('<ReadOnly>true</ReadOnly>', '<ReadOnly>false</ReadOnly>'), KIT, ctx.real.USERPROFILE).length > 0, 'lint missed a writable e2e\\in');
    ctx.ok(lintWsb(xml.replace(KIT + '\\e2e\\in', ctx.real.USERPROFILE + '\\.claude'), KIT, ctx.real.USERPROFILE).length > 0, 'lint missed a host map of ~/.claude');
  } },

  // e2e.mjs step 6: the sandbox is still open after the 10-minute wait -> VERDICT "BLOCKED sandbox still open" + process list, exit 3, nothing killed.
  // What it hands the sandbox: params with the id list and the c24 notes, the fixtures, a bare sync origin; step 7 removes all of it.
  { id: 'T-W2', async run(ctx) {
    const h = harness(ctx, 'kit');
    const killed = []; let polls = 0;
    const code = await h.run([], { listProcs() { polls++; return polls === 1 ? [] : ['WindowsSandboxClient.exe', 'WindowsSandboxRemoteSession.exe']; }, kill: p => killed.push(p) });
    ctx.eq(code, 3, 'exit code: ' + h.lines.join(' | '));
    ctx.eq(killed, [], 'a process was killed');
    const v = readdirSync(h.out).filter(n => n.startsWith('VERDICT-'));
    ctx.eq(v.length, 1, 'VERDICT files');
    const text = h.verdict();
    ctx.ok(/^BLOCKED sandbox still open/.test(text) && text.includes('WindowsSandboxClient.exe') && text.includes('WindowsSandboxRemoteSession.exe'), 'VERDICT text: ' + text.slice(0, 300));
    ctx.ok(/SANDBOX PASS 26\/26; HOST PASS/.test(text), 'VERDICT of a passing log: ' + text.slice(0, 300));
    // handed to the sandbox
    ctx.eq(h.seen.inNames, ['cortex-os.bundle', 'dupes', 'head-pack-2.json.gz', 'head-pack.json.gz', 'params.json', 'position-fixture.md', 'run-e2e.ps1'], 'C:\\kit-in at the start');
    const p = h.seen.params;
    ctx.eq(p.checkIds, WANT_IDS, 'params.checkIds');
    ctx.eq([p.c24 && p.c24.packNote, p.c24 && p.c24.localNote, p.c24 && p.c24.mark], ['a-note.md', 'b-note.md', 'KIT-E2E-C24 ' + h.stamp], 'params.c24');
    const main = gitOk(['-C', h.claude, 'rev-parse', 'main'], ctx.env);
    ctx.eq(p.profileSha, main, 'params.profileSha');
    ctx.eq(h.seen.syncMain, [main, main], 'e2e\\out\\sync-origin.git: HEAD and main');
    // step 7: the bundle, the packs, the fixtures and the origin are gone
    ctx.eq(readdirSync(h.inDir).sort(), ['params.json', 'run-e2e.ps1'], 'e2e\\in after the run');
    ctx.ok(!existsSync(join(h.out, 'sync-origin.git')), 'sync-origin.git was left');
    // step 6 starts the .wsb by cmd start: the path has spaces (E:\Omnikom Platform\...), so it goes quoted
    const { sandboxStartArgs } = await import('../e2e/e2e.mjs');
    ctx.eq(sandboxStartArgs('E:\\A B\\kit-e2e.wsb'), ['/c', 'start', '""', '"E:\\A B\\kit-e2e.wsb"'], 'cmd start args for a .wsb path with a space');
    // an open sandbox at the start = exit 3 before anything is made
    const kit2 = join(ctx.dir, 'kit2'); mkdirSync(kit2);
    const { run } = await import('../e2e/e2e.mjs');
    const c2 = await run(['run', '--ref', ref40, '--kit', kit2], { ...h.deps, listProcs: () => ['WindowsSandbox.exe'] }, { say: () => {} });
    ctx.ok(c2 === 3 && !existsSync(join(kit2, 'e2e', 'out')), 'start with a sandbox open: exit ' + c2);
    // a head pack with one memory note besides MEMORY.md cannot make head-pack-2: a named setup failure, no sandbox
    const one = harness(ctx, 'kit3', { packFiles: [{ area: 'memory', rel: 'MEMORY.md', sha256: createHash('sha256').update('x').digest('hex'), size: 1, b64: Buffer.from('x').toString('base64') }] });
    ctx.eq(await one.run(), 1, 'exit with a pack of one note');
    ctx.ok(one.started === 0 && /SANDBOX FAIL setup: .*2 memory notes/.test(one.verdict()), 'one-note pack: ' + one.verdict().slice(0, 300));
  } },

  // T-W10: the judge (the id SET, the EXPECT regex per planted check, the RED1 regex of the red run, NOTE lines), the flags,
  // --profile-ref (a temporary clone, never a ref written in ~/.claude) and the timeout line.
  { id: 'T-W10', async run(ctx) {
    const { judgeSandbox } = await import('../e2e/e2e.mjs');
    ctx.eq(JSON.parse(readFileSync(join(E2E, 'check-ids.json'), 'utf8')), WANT_IDS, 'check-ids.json');
    // plain
    const good = judgeSandbox(logOf(passRows(), 'SANDBOX PASS 26/26'));
    ctx.ok(good.pass && /PASS 26\/26/.test(good.text), 'all 26 PASS: ' + good.text);
    const swapped = WANT_IDS.map(i => (i === 'C26' ? 'C21' : i));
    const sw = judgeSandbox(logOf(passRows(swapped), 'SANDBOX PASS 26/26'));
    ctx.ok(!sw.pass && /C26/.test(sw.text) && /C21/.test(sw.text), 'C21 in place of C26 (plain): ' + sw.text);
    const twice = judgeSandbox(logOf(passRows(WANT_IDS.map(i => (i === 'C26' ? 'C25' : i))), 'SANDBOX PASS 26/26'));
    ctx.ok(!twice.pass && /C25/.test(twice.text), 'C25 twice and no C26: ' + twice.text);
    ctx.ok(!judgeSandbox(logOf(passRows(), 'SANDBOX FAIL 25/26')).pass, 'no SANDBOX PASS 26/26 line');
    // run 2: every planted check fails for its own reason
    const mutable = WANT_IDS.filter(i => i !== 'C1');
    const planted = over => WANT_IDS.map(i => (i === 'C1' ? 'PASS C1 bootstrap exit 0' : 'FAIL ' + i + ' ' + (over && over[i] !== undefined ? over[i] : PLANTED[i])));
    const m = judgeSandbox(logOf(planted()), mutable);
    ctx.ok(m.pass && /25 of 25/.test(m.text), 'run 2: ' + m.text);
    for (const id of mutable) {
      const r = judgeSandbox(logOf(planted({ [id]: 'the term is not recognized' })), mutable);
      ctx.ok(!r.pass && new RegExp('wrong reason[^;]*\\b' + id + '\\b').test(r.text), 'run 2, ' + id + ' failing for another reason must fail: ' + r.text);
    }
    const c22 = judgeSandbox(logOf(planted({ C22: 'sync-conflict.txt: unable to auto-detect email address' })), mutable);
    ctx.ok(!c22.pass, 'C22 failing on the git identity is not its CONFLICT: ' + c22.text);
    const msw = judgeSandbox(logOf(planted().map(l => l.replace('FAIL C26 ', 'FAIL C21 '))), mutable);
    ctx.ok(!msw.pass && /C21/.test(msw.text), 'C21 in place of C26 (mutate): ' + msw.text);
    // run 1 (--red-run): C0-C13 pass, every new check fails for the old code's reason
    const red = over => WANT_IDS.map(i => (over && over[i] !== undefined ? over[i] : RED_RUN[i] ? 'FAIL ' + i + ' ' + RED_RUN[i] : 'PASS ' + i + ' ok'));
    const r1 = judgeSandbox(logOf(red()), [], { redRun: true });
    ctx.ok(r1.pass && /12 of 12/.test(r1.text), 'red run: ' + r1.text);
    for (const id of Object.keys(RED_RUN)) {
      const r = judgeSandbox(logOf(red({ [id]: 'FAIL ' + id + ' the term is not recognized' })), [], { redRun: true });
      ctx.ok(!r.pass && new RegExp('\\b' + id + '\\b').test(r.text), 'red run, ' + id + ' failing for another reason must fail: ' + r.text);
    }
    const early = judgeSandbox(logOf(red({ C24: 'PASS C24 took the note' })), [], { redRun: true });
    ctx.ok(!early.pass && /C24/.test(early.text), 'red run, a new check that passes: ' + early.text);
    const old = judgeSandbox(logOf(red({ C3: 'FAIL C3 dirty' })), [], { redRun: true });
    ctx.ok(!old.pass && /C3\b/.test(old.text), 'red run, an old check that fails: ' + old.text);
    // NOTE lines: an undo that failed or a script error = FAIL in every mode (checks after it ran on a broken state)
    for (const note of ['NOTE undo of C11 failed: access denied', 'NOTE script error: term not recognized']) {
      for (const [mode, r] of [['plain', judgeSandbox(logOf([...passRows(), note], 'SANDBOX PASS 26/26'))], ['mutate', judgeSandbox(logOf([...planted(), note]), mutable)], ['red', judgeSandbox(logOf([...red(), note]), [], { redRun: true })]]) {
        ctx.ok(!r.pass && r.text.includes(note.slice(0, 20)), mode + ' with "' + note + '": ' + r.text);
      }
    }
    // the flags
    const h = harness(ctx, 'kit');
    for (const bad of [['--profile-ref', 'abc'], ['--mutate', 'C21'], ['--mutate', 'C1'], ['--red-run', '--mutate', 'C0'], ['--nope', 'x']]) {
      ctx.eq(await h.run(bad), 2, 'usage for ' + bad.join(' ') + ': ' + h.lines.slice(-2).join(' | '));
    }
    ctx.eq(h.started, 0, 'a usage error started a sandbox');
    // --profile-ref: the older commit; then a commit ~/.claude does not have (fetched from its origin)
    const first = gitOk(['-C', h.claude, 'rev-parse', 'main~1'], ctx.env);
    const refsBefore = gitOk(['-C', h.claude, 'for-each-ref'], ctx.env);
    const redDeps = { startSandbox() { h.deps.startSandbox(); writeFileSync(join(h.out, 'done-' + h.stamp + '.txt'), logOf(red())); } };
    const stage = () => readdirSync(ctx.dir).filter(n => n.startsWith('kit-profile-'));
    ctx.eq(await h.run(['--red-run', '--profile-ref', first], redDeps), 0, 'red run with --profile-ref: ' + h.lines.slice(-3).join(' | '));
    ctx.eq(h.seen.params.profileSha, first, 'params.profileSha');
    ctx.eq(h.seen.syncMain, [first, first], 'sync-origin.git at --profile-ref');
    ctx.eq(h.seen.bundleHeads, first + ' refs/heads/main', 'the bundle holds main at --profile-ref');
    ctx.eq(gitOk(['-C', h.claude, 'for-each-ref'], ctx.env), refsBefore, 'a ref was written in ~/.claude');
    ctx.eq(stage(), [], 'the temporary clone was left in %TEMP%');
    const origin = join(ctx.dir, 'origin'); gitOk(['clone', '-q', h.claude, origin], ctx.env);
    const far = h.commit(origin, 'far.md', 'far\n');
    gitOk(['-C', h.claude, 'remote', 'add', 'origin', origin], ctx.env);
    ctx.eq(await h.run(['--profile-ref', far]), 0, 'a sha ~/.claude lacks: ' + h.lines.slice(-3).join(' | '));
    ctx.eq(h.seen.syncMain, [far, far], 'sync-origin.git at the fetched sha');
    ctx.eq(stage(), [], 'the temporary clone was left in %TEMP%');
    // timeout: the verdict names the last check the sandbox wrote
    const t = harness(ctx, 'kit-t', { onStart: x => writeFileSync(join(x.out, 'result-' + x.stamp + '.log'), '\uFEFFPASS C0 ro-write-denied\r\nPASS C1 bootstrap exit 0\r\nNOTE x\r\nFAIL C2 node 1\r\n') });
    ctx.eq(await t.run(), 1, 'timeout exit');
    ctx.ok(/SANDBOX FAIL timeout.*last: FAIL C2 node 1/.test(t.verdict()), 'timeout verdict: ' + t.verdict().slice(0, 300));
    const n = harness(ctx, 'kit-n', { onStart: () => {} });
    await n.run();
    ctx.ok(/SANDBOX FAIL timeout.*no PASS or FAIL line/.test(n.verdict()), 'timeout with no log: ' + n.verdict().slice(0, 300));
  } },

  // T-W14: a sandbox on a loaded laptop takes minutes to boot (measured 6): the 90 minutes of the run count from the first
  // file the sandbox writes, never from the start on the host. No file in 30 minutes = it did not start.
  { id: 'T-W14', async run(ctx) {
    const MIN = 60000;
    // the hold of this machine must outlast the longest run: kit hourly stops honouring it HOLD_MS after its stamp
    const { HOLD_MS } = await import('../update.mjs'), hold = join(ctx.dir, '.omnikom-kit', 'e2e-hold');
    const go = async (name, bootAt, doneAt, stuck = false) => {
      let t0 = null, x = null, left = null;
      const h = harness(ctx, name, { onStart: y => { x = y; t0 = y.deps.now(); } });
      const code = await h.run([], { listProcs: () => (stuck && t0 !== null ? ['WindowsSandboxServer.exe'] : []),
        hostSnap: () => { left = (Date.parse(readFileSync(hold, 'utf8')) + HOLD_MS - h.deps.now()) / MIN; return { eTop: ['a'] }; }, sleep: async ms => {
        await h.deps.sleep(ms);
        if (t0 === null) return;
        const t = h.deps.now() - t0;
        if (bootAt !== null && t >= bootAt * MIN) writeFileSync(join(x.out, 'transcript-' + x.stamp + '.txt'), 'x');
        if (doneAt !== null && t >= doneAt * MIN) writeFileSync(join(x.out, 'done-' + x.stamp + '.txt'), logOf(passRows(), 'SANDBOX PASS 26/26'));
      } });
      return { code, left, mins: (h.deps.now() - t0) / MIN, text: h.verdict() };
    };
    let r = await go('kit-slow', 6, 93);
    ctx.ok(r.code === 0 && /SANDBOX PASS 26\/26; HOST PASS/.test(r.text), 'a run done 87 min after a 6 min boot: exit ' + r.code + ' ' + r.text.slice(0, 300));
    r = await go('kit-hung', 6, null);
    ctx.ok(r.code === 1 && /SANDBOX FAIL timeout/.test(r.text) && r.mins >= 96 && r.mins < 98, 'a run that never ends: ' + r.mins + ' min, ' + r.text.slice(0, 300));
    r = await go('kit-long', 29, null, true);
    ctx.ok(r.code === 3 && r.mins >= 129 && r.left >= 30, 'the hold on this machine at the end of the longest run (' + r.mins + ' min, exit ' + r.code + '): ' + r.left + ' min left, want 30');
    r = await go('kit-dead', null, null);
    ctx.ok(r.code === 1 && /SANDBOX FAIL timeout.*the sandbox wrote nothing in 30 min/.test(r.text) && r.mins >= 30 && r.mins < 32, 'a sandbox that never starts: ' + r.mins + ' min, ' + r.text.slice(0, 300));
  } },

  // T-W11 (Y4): the e2e-hold on this machine is written first, then e2e.mjs waits until no "kit hourly" runs, then the "before"
  // snapshot; the hold stays through the "after" snapshot and goes after it. 10 minutes of hourly = exit 3, no sandbox.
  { id: 'T-W11', async run(ctx) {
    const hold = join(ctx.dir, '.omnikom-kit', 'e2e-hold');
    const h = harness(ctx, 'kit');
    const lists = [['node x.mjs', '"C:\\Users\\u\\.omnikom-kit\\kit.cmd" hourly'], ['node "C:\\ws\\tools\\kit\\cli.mjs" hourly'], ['"C:\\u\\kit.cmd" doctor', 'node "C:\\ws\\tools\\kit\\cli.mjs" update', 'node tools\\kit\\e2e\\e2e.mjs run']];
    let i = 0; const held = [];
    const code = await h.run([], {
      cmdLines() { h.events.push('cmdLines'); held.push(existsSync(hold)); return lists[Math.min(i++, lists.length - 1)]; },
      hostSnap() { h.events.push(existsSync(hold) ? 'snap held' : 'snap no hold'); return { eTop: ['a'] }; },
    });
    ctx.eq(code, 0, 'exit: ' + h.lines.join(' | '));
    ctx.eq(h.events, ['cmdLines', 'sleep', 'cmdLines', 'sleep', 'cmdLines', 'snap held', 'start', 'snap held'], 'call order');
    ctx.eq(held, [true, true, true], 'e2e-hold written before the first process list');
    ctx.eq(h.sleeps, [5000, 5000], 'sleeps');
    ctx.ok(!existsSync(hold) && !existsSync(dirname(hold)), 'the hold (and the folder made for it) was left');
    // a .omnikom-kit folder that was there stays, with its files
    mkdirSync(dirname(hold)); writeFileSync(join(dirname(hold), 'kit.cmd'), 'x');
    const k = harness(ctx, 'kit-k');
    ctx.eq(await k.run(), 0, 'exit with a kit folder: ' + k.lines.join(' | '));
    ctx.eq(readdirSync(dirname(hold)), ['kit.cmd'], 'the kit folder after the run');
    const s = harness(ctx, 'kit-s');
    const c3 = await s.run([], { cmdLines: () => ['cmd /c "C:\\u\\.omnikom-kit\\kit.cmd" hourly'] });
    ctx.eq(c3, 3, 'hourly for 10 minutes');
    ctx.ok(s.started === 0 && !s.events.includes('snap'), 'a snapshot or a sandbox after a blocked wait: ' + s.events.join(','));
    ctx.eq(s.sleeps.length, 120, '5 s sleeps to the 10-minute cap');
    ctx.ok(/^BLOCKED e2e: kit hourly still running after 10 min/.test(s.verdict()) && /BLOCKED e2e: kit hourly/.test(s.lines.join()), 'verdict: ' + s.verdict().slice(0, 200));
    ctx.ok(!existsSync(hold), 'the hold was left after a blocked wait');
  } },

  // T-W12: the two made fixtures. C18's POSITION file rotates with the real kit code to what C18 asserts; C25's notes are 3, a and b near.
  { id: 'T-W12', async run(ctx) {
    const { positionFixture, dupesFixture } = await import('../e2e/e2e.mjs');
    const { rotate } = await import('../position.mjs');
    const text = positionFixture(), lines = text.split('\n');
    ctx.eq([lines.length - 1, text.endsWith('\n')], [34907, true], 'lines');
    ctx.ok(Buffer.byteLength(text) > 3.5e6 && Buffer.byteLength(text) < 4.6e6, 'size ' + Buffer.byteLength(text));
    let last = -1; for (let i = 0; i < lines.length - 1; i++) if (lines[i].startsWith('## ')) last = i;
    ctx.eq(34907 - last, 215, 'the last "## " line, counted from the end');
    const dir = join(ctx.dir, 'ws', 'head-of-operations', '.claude'); mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'POSITION.md'), text);
    const out = [];
    ctx.eq(await rotate(join(ctx.dir, 'ws'), { say: l => out.push(l) }), 0, 'rotate: ' + out.join(' | '));
    const kept = readFileSync(join(dir, 'POSITION.md'), 'utf8'), arcDir = join(dir, 'position-archive');
    const arc = readFileSync(join(arcDir, readdirSync(arcDir)[0]), 'utf8');
    ctx.ok(out.some(l => /integrity .* byte-equal/.test(l)), 'no integrity line: ' + out.join(' | '));
    const k = kept.split('\n');
    ctx.ok(k[2].startsWith('KIT-ROTATED ') && k[2].endsWith('last heading: ' + lines[last]), 'pointer: ' + k[2]);
    ctx.ok(Buffer.byteLength(kept) - Buffer.byteLength(k.slice(0, 3).join('\n') + '\n') <= 64000, 'kept ' + Buffer.byteLength(kept));
    ctx.eq(createHash('sha256').update(k.slice(0, 2).join('\n') + '\n' + arc + k.slice(3).join('\n')).digest('hex'), createHash('sha256').update(text).digest('hex'), 'archive + kept rebuild the fixture');
    const d = dupesFixture();
    ctx.eq(Object.keys(d).sort(), ['a.md', 'b.md', 'c.md'], 'dupes notes');
    for (const [n, t] of Object.entries(d)) ctx.ok(/^---\nname: .+\ndescription: .+\n/.test(t), n + ' has no name and description');
  } },

  // T-W13 (HEAD 10:58 AM): the kit installs under any drive and folder name, so the sandbox workspace is --workspace, handed over
  // as params.workspace. With and without a space; the default is the one place e2e.mjs names the folder.
  { id: 'T-W13', async run(ctx) {
    const good = [[[], 'C:\\Omnikom Platform'], [['--workspace', 'C:\\NoSpace'], 'C:\\NoSpace'], [['--workspace', 'D:\\Other Place\\kit ws'], 'D:\\Other Place\\kit ws'], [['--workspace', 'C:/A B/ws/'], 'C:\\A B\\ws']];
    for (const [i, [args, want]] of good.entries()) {
      const h = harness(ctx, 'kit' + i);
      ctx.eq(await h.run(args), 0, 'exit for ' + args.join(' ') + ': ' + h.lines.slice(-2).join(' | '));
      ctx.eq(h.seen.params.workspace, want, 'params.workspace for ' + args.join(' '));
    }
    const h = harness(ctx, 'kit-bad');
    for (const bad of [['--workspace'], ['--workspace', 'ws'], ['--workspace', 'C:\\'], ['--workspace', '\\\\srv\\share\\ws'], ['--workspace', 'C:\\a"b']]) {
      ctx.eq(await h.run(bad), 2, 'usage for ' + bad.join(' ') + ': ' + h.lines.slice(-2).join(' | '));
    }
    ctx.eq(h.started, 0, 'a usage error started a sandbox');
    const named = readFileSync(join(E2E, 'e2e.mjs'), 'utf8').split(/\r?\n/).filter(l => /Omnikom[ -]Platform/.test(l));
    ctx.ok(named.length === 1 && named[0].startsWith('const DEFAULT_WORKSPACE = '), 'the workspace name outside the default in e2e.mjs: ' + named.join(' | '));
  } },

  // T-W2s: the rules run-e2e.ps1 (sandbox side) must keep, read from its text: nothing here runs it.
  { id: 'T-W2s', async run(ctx) {
    const text = readFileSync(RUN_E2E, 'utf8'), lines = text.split(/\r?\n/);
    const checks = lines.map((l, i) => [i, (/^\s*Check '(C\d+)'/.exec(l) || [])[1]]).filter(x => x[1]);
    ctx.eq(checks.map(x => x[1]), WANT_IDS, "the Check '<id>' calls of run-e2e.ps1, in order");
    const at = id => checks.find(x => x[1] === id)[0], c1 = at('C1'), lastCheck = checks[checks.length - 1][0];
    // the workspace is params.workspace, read once into $ws; no check, plant, undo or expected text names a folder itself
    const wsSet = lines.filter(l => /^\s*\$ws = /.test(l));
    ctx.ok(wsSet.length === 1 && wsSet[0].includes('$p.workspace'), '$ws is not set once from $p.workspace: ' + wsSet.join(' | ').slice(0, 200));
    const fixed = lines.map((l, i) => [i + 1, l]).filter(([, l]) => /Omnikom[ -]Platform/.test(l) && !/^\$ws = /.test(l)).map(([i]) => i);
    ctx.eq(fixed, [], 'lines of run-e2e.ps1 that name the workspace folder');
    // the count in the summary line comes from params, never a number
    const summary = lines.filter(l => /SANDBOX (PASS|FAIL)|\$passed -eq/.test(l) && !/^\s*#/.test(l)).join('\n');
    ctx.ok(!/\$passed -eq \d|PASS \d+\/\d+|\/\d+["']/.test(summary), 'a count literal in the summary: ' + summary);
    ctx.ok(text.includes('$n = if ($p.checkIds) { @($p.checkIds).Count } else { 0 }'), 'the summary does not read $p.checkIds in the 5.1-safe form');
    // the sandbox's e2e-hold: written before C1 (its bootstrap registers the hourly task), removed after the last check
    const holdVar = (/^(\$\w+)\s*=.*e2e-hold/m.exec(text) || [])[1];
    const names = l => l.includes('e2e-hold') || (holdVar && l.includes(holdVar));
    const write = lines.findIndex(l => /WriteAllText\(/.test(l) && names(l)), remove = lines.findIndex(l => /^Remove-Item\b/.test(l) && names(l));
    ctx.ok(write >= 0 && write < c1, "e2e-hold is not written before Check 'C1' (line " + write + ', C1 ' + c1 + ')');
    ctx.ok(remove > lastCheck, 'e2e-hold is not removed after the last Check (line ' + remove + ', last Check ' + lastCheck + ')');
    // the profile origin is the writable bare repo the host made, and git may use it
    ctx.ok((lines.find(l => l.startsWith('$bootArgs')) || '').includes("'C:\\kit-out\\sync-origin.git'"), 'bootArgs -ProfileBundle is not C:\\kit-out\\sync-origin.git');
    const head = lines.slice(0, c1).join('\n');
    ctx.ok(/\.gitconfig/.test(head) && head.includes('[safe]') && head.includes('C:/kit-out/sync-origin.git') && /UTF8Encoding \$false/.test(head), 'no BOM-less .gitconfig safe.directory write before C1');
    // C20 updates to the sha code\main is at, not to $p.ref (run 4 gives "master")
    const c20 = lines.slice(at('C20'), at('C22')).join('\n');
    ctx.ok(!c20.includes('$p.ref') && (c20.match(/--ref (' \+ )?\$c20Sha\b/g) || []).length >= 2, 'C20 body and undo must both use --ref $c20Sha and no $p.ref');
    ctx.ok(lines.slice(0, at('C20')).some(l => /^\$c20Sha = .*rev-parse HEAD/.test(l)), "$c20Sha is not set by rev-parse HEAD at script level before Check 'C20'");
    // a script-level error must not end the run without a done file
    ctx.ok(/^\s*trap\b/m.test(text) && text.includes('NOTE script error'), 'no script-level trap that logs "NOTE script error"');
  } },
  // T-W2p: run-e2e.ps1 parses in Windows PowerShell 5.1; its summary with no checkIds says FAIL; the .gitconfig it writes has no BOM
  { id: 'T-W2p', windowsOnly: true, async run(ctx) {
    const lines = readFileSync(RUN_E2E, 'utf8').split(/\r?\n/);
    const env = { ...ctx.env }; for (const k of Object.keys(env)) if (k.toLowerCase() === 'psmodulepath') delete env[k];
    const ps = script => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', env, timeout: 120000 });
    const q = s => "'" + s.replace(/'/g, "''") + "'";
    const parse = ps('$e = $null; $t = $null; [void][System.Management.Automation.Language.Parser]::ParseFile(' + q(RUN_E2E) + ", [ref]$t, [ref]$e); 'errors ' + @($e).Count; @($e) | Select-Object -First 3 | ForEach-Object { $_.Message }");
    ctx.eq(String(parse.stdout).split(/\r?\n/)[0], 'errors 0', 'run-e2e.ps1 parse: ' + String(parse.stdout + parse.stderr).slice(0, 300));
    const a = lines.findIndex(l => l.startsWith('$n = ')), b = lines.findIndex((l, i) => i >= a && l.includes('SANDBOX FAIL $passed/$n'));
    ctx.ok(a >= 0 && b >= a, 'run-e2e.ps1 has no summary block starting with $n =');
    const r = ps(["$mut = @(); $passed = 0; $p = '{}' | ConvertFrom-Json", 'function Add-Line([string]$l) { $l }', ...lines.slice(a, b + 1)].join('\n'));
    ctx.eq(String(r.stdout).trim(), 'SANDBOX FAIL 0/0', 'summary with no checkIds: ' + String(r.stderr).slice(0, 200));
    const c1 = lines.findIndex(l => l.startsWith("Check 'C1'"));
    const block = lines.slice(0, c1).filter(l => !/^\s*#/.test(l) && /\.gitconfig|\[safe\]|kit-out\/sync-origin\.git|Text\.UTF8Encoding/.test(l));
    const home = join(ctx.dir, 'sandbox-home'); mkdirSync(home);
    const w = ps(['$env:USERPROFILE = ' + q(home), ...block].join('\n'));
    const cfg = join(home, '.gitconfig');
    ctx.ok(existsSync(cfg), 'the .gitconfig lines wrote no file: ' + String(w.stderr).slice(0, 200));
    const bytes = readFileSync(cfg);
    ctx.ok(bytes[0] !== 0xef && !bytes.includes(0), '.gitconfig has a BOM or a NUL byte');
    ctx.eq(gitOk(['config', '--file', cfg, '--get', 'safe.directory'], ctx.env), 'C:/kit-out/sync-origin.git', 'git reads the .gitconfig');
  } },

  // T-H1 writes two probes at FIXED names on the real host (E:\ file, HKCU value) and compares two whole-host snaps: a second kit run doing
  // the same at once saw the other run's probe in its snap (red 4 times on 2026-12-21). One lock directory in the real temp dir lets one run
  // through at a time; a lock of a dead pid or older than 10 minutes is taken over.
  { id: 'T-H1', async run(ctx) {
    const lock = await hostLock(join(tmpdir(), HOST_LOCK));
    try { await hostProbe(ctx, lock.tookOver); } finally { lock.release(); }
  } },

  // T-H2: the T-H1 lock alone (any OS): one holder at a time when six runs meet a stale lock at the same instant; an empty stale lock dir is
  // taken over; a live fresh holder is waited for; release leaves no lock dir.
  { id: 'T-H2', async run(ctx) {
    const lock = join(ctx.dir, 'h2.lock'), log = join(ctx.dir, 'h2.log');
    const dead = spawnSync(process.execPath, ['-e', '0'], { timeout: 30000 }).pid;
    const child = join(ctx.dir, 'h2-child.mjs');
    writeFileSync(child, "import { hostLock } from " + JSON.stringify(pathToFileURL(join(HERE, 'e2e.test.mjs')).href) + ";\n" +
      "import { appendFileSync } from 'node:fs';\nconst [lock, log, at] = process.argv.slice(2);\nwhile (Date.now() < Number(at)) { /* meet at one instant */ }\n" +
      "const l = await hostLock(lock, { pollMs: 20, waitMs: 60000 });\nappendFileSync(log, 'in\\n');\nconst t = Date.now() + 100; while (Date.now() < t) { /* hold */ }\n" +
      "appendFileSync(log, 'out\\n');\nl.release();\n");
    for (let round = 0; round < 3; round++) {
      mkdirSync(lock); writeFileSync(join(lock, 'pid'), String(dead)); writeFileSync(log, '');
      const at = String(Date.now() + 2500);
      const errs = [];
      const kids = Array.from({ length: 6 }, () => new Promise(res => { const p = spawn(process.execPath, [child, lock, log, at], { stdio: ['ignore', 'ignore', 'pipe'] }); let e = ''; p.stderr.on('data', d => { e += d; }); p.on('exit', code => { if (code) errs.push(e.slice(0, 300)); res(code); }); }));
      const codes = await Promise.all(kids);
      const seq = readFileSync(log, 'utf8').split('\n').filter(Boolean);
      ctx.ok(codes.every(c => c === 0) && seq.length === 12 && seq.every((s, i) => s === (i % 2 ? 'out' : 'in')), 'round ' + round + ': two holders at once (or a run failed): exits ' + codes.join(',') + ' log ' + seq.join(',') + ' ' + errs.join(' | '));
      ctx.ok(!existsSync(lock) && !existsSync(lock + '.takeover'), 'round ' + round + ': a lock dir was left');
    }
    mkdirSync(lock); utimesSync(lock, new Date(Date.now() - 60000), new Date(Date.now() - 60000));
    let got = null; try { got = await hostLock(lock, { pollMs: 20, waitMs: 3000 }); } catch (e) { got = e; }
    ctx.ok(got && got.tookOver === true, 'an empty lock dir 60 s old (a run killed before it wrote its pid) was not taken over: ' + (got && got.message));
    if (got && got.release) got.release();
    mkdirSync(lock); writeFileSync(join(lock, 'pid'), String(process.pid));
    let waited = null; try { await hostLock(lock, { pollMs: 20, waitMs: 300 }); } catch (e) { waited = e.message; }
    ctx.ok(/waited/.test(String(waited)), 'a live fresh holder was taken over: ' + waited);
    rmSync(lock, { recursive: true, force: true });
  } },

  // T-H3 (the 2a host-snap cases of plan T-H2, under the T-H1 lock: its probes would show in these snaps): a fixture USERPROFILE.
  // The sync-conflict file and a lock made and removed in .omnikom-kit\state both change the snapshot; a hold that stays does not.
  { id: 'T-H3', windowsOnly: true, async run(ctx) {
    const lock = await hostLock(join(tmpdir(), HOST_LOCK));
    try {
      const { snap, compare } = await import('../e2e/host-snap.mjs');
      const state = join(ctx.dir, '.omnikom-kit', 'state'); mkdirSync(state, { recursive: true }); mkdirSync(join(ctx.dir, '.claude', 'state'), { recursive: true });
      writeFileSync(join(ctx.dir, '.omnikom-kit', 'e2e-hold'), 'x');
      const mine = d => d.diffs.filter(l => l.startsWith('hashes') || l.startsWith('kitDir'));
      const a = snap(ctx.env);
      ctx.eq(mine(compare(a, snap(ctx.env))), [], 'two snaps of an untouched fixture');
      writeFileSync(join(ctx.dir, '.claude', 'state', 'sync-conflict.txt'), 'mine.md\n');
      const b = snap(ctx.env), ab = mine(compare(a, b)).join(' ');
      ctx.ok(/hashes\..*sync-conflict\.txt: absent -> [0-9a-f]{64}/.test(ab), 'a new sync-conflict.txt is not in the diff: ' + ab);
      await new Promise(r => setTimeout(r, 30));
      mkdirSync(join(state, 'x.lock')); rmSync(join(state, 'x.lock'), { recursive: true });
      const c = mine(compare(b, snap(ctx.env))).join(' ');
      ctx.ok(/kitDir: .*[\\/]state\|/.test(c), 'a lock made and removed under .omnikom-kit\\state is not in the diff: ' + c);
    } finally { lock.release(); }
  } },

  // run-e2e.ps1 (sandbox side, not run in S4): C2 minima = the kit's pins, one version line per tool (gh --version prints a
  // second line with the release URL), the PATH re-read after C1's bootstrap, C8 runs %USERPROFILE%\.omnikom-kit\kit.cmd
  { id: 'T-W3', async run(ctx) {
    const lines = readFileSync(join(E2E, 'run-e2e.ps1'), 'utf8').split(/\r?\n/);
    const fn = name => {
      const i = lines.findIndex(l => l.startsWith('function ' + name + ' ') || l.startsWith('function ' + name + '('));
      if (i < 0) throw new Error('run-e2e.ps1 has no function ' + name);
      let depth = 0, j = i;
      for (; j < lines.length; j++) { depth += (lines[j].match(/{/g) || []).length - (lines[j].match(/}/g) || []).length; if (depth === 0) break; }
      return lines.slice(i, j + 1).join('\n');
    };
    const minLine = lines.find(l => l.startsWith('$min = @{'));
    ctx.ok(minLine, 'run-e2e.ps1 has no $min line');
    const stub = join(ctx.dir, 'stub'); mkdirSync(stub, { recursive: true });
    const cmd = (n, ...out) => writeFileSync(join(stub, n + '.cmd'), '@echo off\r\n' + out.map(o => 'echo ' + o).join('\r\n') + '\r\n');
    cmd('git', 'git version 2.56.1.windows.2'); cmd('gh', 'gh version 2.92.0 (2026-04-28)', 'https://github.com/cli/cli/releases/tag/v2.92.0');
    cmd('gitleaks', '8.30.1'); cmd('claude', '2.1.341 (Claude Code)');
    const sys = process.env.SystemRoot || 'C:\\Windows';
    const env = { ...ctx.env }; for (const k of Object.keys(env)) if (k.toUpperCase() === 'PATH') delete env[k];
    env.Path = [stub, join(sys, 'System32'), join(sys, 'System32', 'WindowsPowerShell', 'v1.0')].join(';');
    const versions = nodeOut => {
      cmd('node', nodeOut);
      const script = ['$toolSec = 60', fn('Run-Capped'), fn('Run-Tool'), fn('Ver'), fn('Get-ToolVersions'), minLine, "Get-ToolVersions | ForEach-Object { $_.n + '|' + $_.v + '|' + [bool]($_.v -and $_.v -ge $min[$_.n]) }"].join('\n');
      const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', env, timeout: 120000 });
      return (r.stdout || '').split(/\r?\n/).filter(Boolean);
    };
    ctx.eq(versions('v24.22.1'), ['node|24.22.1|True', 'git|2.56.1|True', 'gh|2.92.0|True', 'gitleaks|8.30.1|True', 'claude|2.1.341|True'], 'C2 at the pinned versions');
    ctx.eq(versions('v24.0.0')[0], 'node|24.0.0|False', 'C2 node 24.0.0 (below 24.22.1)');
    const c1 = lines.findIndex(l => l.startsWith("Check 'C1'")), c2 = lines.findIndex(l => l.startsWith("Check 'C2'"));
    ctx.ok(c1 > 0 && c2 > c1 && lines.slice(c1, c2).some(l => l.trim() === 'Update-PathNow'), 'PATH is not re-read from the registry between C1 (bootstrap installs git, node, gh, claude) and C2');
    const c8 = lines.slice(lines.findIndex(l => l.startsWith("Check 'C8'")), lines.findIndex(l => l.startsWith('# C9'))).join('\n');
    ctx.ok(c8.includes("Join-Path $env:USERPROFILE '.omnikom-kit\\kit.cmd'") && !c8.includes('Get-Command'), 'C8 must run %USERPROFILE%\\.omnikom-kit\\kit.cmd only: ' + c8.slice(0, 300));
  } },
  // run-e2e.ps1 C6 (fix3): the plant and undo run on a profile with no MEMORY.md (the sandbox has none before the pack lands):
  // C6 must still write exactly one PASS/FAIL line with the check's own evidence, the undo must not throw, and the file must be
  // as before afterwards. A plant that throws writes "FAIL <id> plant failed: ..." and judgeSandbox never counts that as caught.
  { id: 'T-W4', async run(ctx) {
    const lines = readFileSync(join(E2E, 'run-e2e.ps1'), 'utf8').split(/\r?\n/);
    const fn = name => {
      const i = lines.findIndex(l => l.startsWith('function ' + name + ' ') || l.startsWith('function ' + name + '('));
      if (i < 0) throw new Error('run-e2e.ps1 has no function ' + name);
      let depth = 0, j = i;
      for (; j < lines.length; j++) { depth += (lines[j].match(/{/g) || []).length - (lines[j].match(/}/g) || []).length; if (depth === 0) break; }
      return lines.slice(i, j + 1).join('\n');
    };
    const a = lines.findIndex(l => l.startsWith('$memKey = ')), b = lines.findIndex((l, i) => i > a && l.startsWith('} { '));
    ctx.ok(a > 0 && b > a, 'run-e2e.ps1 has no C6 block');
    const c6 = lines.slice(a, b + 1).join('\n');
    const sha = createHash('sha256').update('hello').digest('hex');
    // a complete fixture (the pack list names MEMORY.md = "hello", the agents file is there): unplanted, C6 PASSes
    const run = (name, mut, present, block = c6) => {
      const root = join(ctx.dir, name); mkdirSync(root, { recursive: true });
      const claude = join(root, 'home', '.claude'), ws = join(root, 'ws');
      mkdirSync(join(ws, '.claude', 'agents'), { recursive: true }); writeFileSync(join(ws, '.claude', 'agents', 'tools-builder.md'), 'agent');
      const memDir = join(claude, 'projects', ws.replace(/[^A-Za-z0-9]/g, '-'), 'memory'); mkdirSync(claude, { recursive: true });
      const mem = join(memDir, 'MEMORY.md'), list = join(root, 'list.txt'), log = join(root, 'result.log');
      writeFileSync(list, 'memory|MEMORY.md|' + sha + '\n');
      if (present) { mkdirSync(memDir, { recursive: true }); writeFileSync(mem, 'hello'); }
      const q = s => "'" + s.replace(/'/g, "''") + "'";
      const script = [`$mut = @(${mut}); $log = ${q(log)}; $passed = 0; $claude = ${q(claude)}; $ws = ${q(ws)}; $listFile = ${q(list)}`, fn('Add-Line'), fn('Need'), fn('Check'), block].join('\n');
      // a PSModulePath inherited from a pwsh 7 parent hides Get-FileHash from Windows PowerShell 5.1: let 5.1 use its own
      const env = { ...ctx.env }; for (const k of Object.keys(env)) if (k.toLowerCase() === 'psmodulepath') delete env[k];
      const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', env, timeout: 120000 });
      const out = existsSync(log) ? readFileSync(log, 'utf8').replace(/^\uFEFF/, '') : '';
      const rows = out.split(/\r?\n/).filter(l => /^(PASS|FAIL) C6\b/.test(l));
      return { out, rows, err: String(r.stdout || '') + String(r.stderr || ''), exists: existsSync(mem), text: existsSync(mem) ? readFileSync(mem, 'utf8') : null };
    };
    const base = run('w-base', '', true);
    ctx.ok(base.rows.length === 1 && /^PASS C6 1 entries equal/.test(base.rows[0]), 'unplanted C6 on the complete fixture: ' + base.out + base.err.slice(0, 300));
    const abs = run('w-absent', "'C6'", false);
    ctx.eq(abs.rows, ['FAIL C6 sha differs: memory MEMORY.md'], 'C6 planted, MEMORY.md absent: one FAIL line with the check\'s own evidence (' + abs.err.slice(0, 200) + ')');
    ctx.ok(!/NOTE undo of C6/.test(abs.out), 'C6 undo threw with MEMORY.md absent: ' + abs.out.slice(0, 300));
    ctx.ok(!abs.exists, 'the plant left a MEMORY.md behind');
    const pre = run('w-present', "'C6'", true);
    ctx.eq(pre.rows, ['FAIL C6 sha differs: memory MEMORY.md'], 'C6 planted, MEMORY.md present');
    ctx.ok(!/NOTE undo of C6/.test(pre.out), 'C6 undo threw with MEMORY.md present: ' + pre.out.slice(0, 300));
    ctx.eq(pre.text, 'hello', 'undo did not restore MEMORY.md byte for byte');
    const crash = run('w-crash', "'C6'", true, "Check 'C6' { throw 'boom' } { 'evidence' } $null");
    ctx.ok(crash.rows.length === 1 && /^FAIL C6 plant failed: boom/.test(crash.rows[0]), 'a plant that throws: ' + crash.out.slice(0, 300));
    // the mutate verdict: C6's own FAIL counts as caught, a plant that failed never does
    const { judgeSandbox } = await import('../e2e/e2e.mjs');
    const mutate = SLICE1_IDS.filter(c => c !== 'C1'), ids = { ids: SLICE1_IDS };
    const rest = SLICE1_IDS.filter(c => c !== 'C6').map(c => (c === 'C1' ? 'PASS C1 ok' : 'FAIL ' + c + ' ' + PLANTED[c]));
    ctx.ok(judgeSandbox([...rest, pre.rows[0]].join('\n'), mutate, ids).pass === true, 'judgeSandbox: C6 with its own evidence must count as caught');
    const j = judgeSandbox([...rest, crash.rows[0] || 'FAIL C6 boom'].join('\n'), mutate, ids);
    ctx.ok(j.pass === false, 'judgeSandbox counted a failed plant as caught: ' + j.text);
  } },
  // T-W5: the real run 2 log (2026-12-21) starts with a BOM; the judge must still count C0 (13 of 13)
  { id: 'T-W5', async run(ctx) {
    const { judgeSandbox } = await import('../e2e/e2e.mjs');
    const lines = [
  "FAIL C0 write to C:\\kit-out\\w.txt succeeded",
  "PASS C1 bootstrap exit 0",
  "FAIL C2 node 20.0.0 below 24.22.1 (line: v20.0.0)",
  "FAIL C3 1 dirty line(s): M CLAUDE.md",
  "FAIL C4 HEAD 81e6a4b7f44344686cae4e0b13d49c3dcd925c4a != ref d26f5488ace1aed3725d6e02d76b13d336ffee11",
  "FAIL C5 D:/ value in key(s) x",
  "FAIL C6 sha differs: memory MEMORY.md",
  "FAIL C7 brief lacks the position last line: - 2026-12-21T02:12Z KIT CI run 50710478454 on d26f5488: completed success X",
  "FAIL C8 doctor exit 1: FAIL machine-key procExe | doctor: 1 fail, 3 info",
  "FAIL C9 set: GH_TOKEN",
  "FAIL C10 position-session-start.mjs exit 1",
  "FAIL C11 second bootstrap exit 4",
  "FAIL C12 listing cortex-os.bundle,head-pack.json.gz,params.json,run-e2e.ps1 != cortex-os.bundle,head-pack.json.gz,params.json,run-e2e.ps1,extra-name",
  "FAIL C13 push url C:\\kit-in\\cortex-os.bundle"
];
    const mutate = Array.from({ length: 14 }, (_, i) => 'C' + i).filter(c => c !== 'C1');
    const real = '\uFEFF' + lines.join('\r\n') + '\r\nSANDBOX FAIL 1/14\r\n';
    const r = judgeSandbox(real, mutate, { ids: SLICE1_IDS });
    ctx.ok(r.pass === true && /13 of 13/.test(r.text), 'run 2 log with BOM: ' + r.text);
    const noC0 = judgeSandbox(real.replace('FAIL C0', 'PASS C0'), mutate, { ids: SLICE1_IDS });
    ctx.ok(noC0.pass === false, 'C0 passing must not count as caught: ' + noC0.text);
  } },
  // T-W6: run-e2e.ps1 reads params.json (node writes it as UTF-8 with no BOM) in Windows PowerShell 5.1, which reads a
  // BOM-less file as ANSI: a POSITION.md last line with a non-ASCII character (an em dash) reached C7 garbled, so C7 failed unplanted.
  { id: 'T-W6', async run(ctx) {
    const line = readFileSync(join(E2E, 'run-e2e.ps1'), 'utf8').split(/\r?\n/).find(l => l.startsWith('$p = '));
    ctx.ok(line && line.includes('C:\\kit-in\\params.json'), 'run-e2e.ps1 has no $p = ... params.json line');
    const want = '- 2026-12-21 HEAD: run 2 \u2014 C0 \u2192 PASS \u00fc';
    const pj = join(ctx.dir, 'params.json');
    writeFileSync(pj, JSON.stringify({ positionLastLine: want, stamp: 'x', mutate: [] }, null, 2) + '\n');
    const script = line.replace('C:\\kit-in\\params.json', "'" + pj.replace(/'/g, "''") + "'") + "\n($p.positionLastLine.ToCharArray() | ForEach-Object { [int]$_ }) -join ','";
    const env = { ...ctx.env }; for (const k of Object.keys(env)) if (k.toLowerCase() === 'psmodulepath') delete env[k];
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', env, timeout: 120000 });
    const got = String(r.stdout || '').trim().split(',').filter(Boolean).map(Number);
    ctx.eq(got, [...want].map(c => c.charCodeAt(0)), 'params.json positionLastLine as PowerShell 5.1 reads it (' + String(r.stderr || '').slice(0, 200) + ')');
  } },
  // T-W7 (row a): the C2 block under Windows PowerShell 5.1 with .cmd stubs on a stub PATH: the PASS line carries each tool and its version
  // (an empty "PASS C2 " told the owner nothing). Update-PathNow would read the registry PATH and drop the stubs: it is a no-op here.
  { id: 'T-W7', windowsOnly: true, async run(ctx) {
    const lines = readFileSync(join(E2E, 'run-e2e.ps1'), 'utf8').split(/\r?\n/);
    const fn = name => {
      const i = lines.findIndex(l => l.startsWith('function ' + name + ' ') || l.startsWith('function ' + name + '('));
      if (i < 0) throw new Error('run-e2e.ps1 has no function ' + name);
      let depth = 0, j = i;
      for (; j < lines.length; j++) { depth += (lines[j].match(/{/g) || []).length - (lines[j].match(/}/g) || []).length; if (depth === 0) break; }
      return lines.slice(i, j + 1).join('\n');
    };
    const a = lines.findIndex(l => l.startsWith("Check 'C2'")), b = lines.findIndex((l, i) => i > a && l.startsWith('} { [Environment]'));
    ctx.ok(a > 0 && b > a, 'run-e2e.ps1 has no C2 block');
    const minLine = lines.find(l => l.startsWith('$min = @{'));
    const stub = join(ctx.dir, 'stub'); mkdirSync(stub, { recursive: true });
    const cmd = (n, ...out) => writeFileSync(join(stub, n + '.cmd'), '@echo off\r\n' + out.map(o => 'echo ' + o).join('\r\n') + '\r\n');
    cmd('node', 'v24.22.1'); cmd('git', 'git version 2.56.1.windows.2'); cmd('gh', 'gh version 2.92.0 (2026-04-28)', 'https://github.com/cli/cli/releases/tag/v2.92.0');
    cmd('gitleaks', '8.30.1'); cmd('claude', '2.1.400 (Claude Code)');
    const log = join(ctx.dir, 'result.log'), q = s => "'" + s.replace(/'/g, "''") + "'";
    const script = ['$mut = @(); $log = ' + q(log) + "; $passed = 0; $userPathBefore = ''; function Update-PathNow { }", fn('Add-Line'), fn('Need'), fn('Check'), '$toolSec = 60', fn('Run-Capped'), fn('Run-Tool'), fn('Ver'), fn('Get-ToolVersions'), minLine, lines.slice(a, b + 1).join('\n')].join('\n');
    const sys = process.env.SystemRoot || 'C:\\Windows';
    const env = { ...ctx.env }; for (const k of Object.keys(env)) if (k.toUpperCase() === 'PATH') delete env[k];
    env.Path = [stub, join(sys, 'System32'), join(sys, 'System32', 'WindowsPowerShell', 'v1.0')].join(';');
    for (const k of Object.keys(env)) if (k.toLowerCase() === 'psmodulepath') delete env[k];
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', env, timeout: 120000 });
    const out = existsSync(log) ? readFileSync(log, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean) : [];
    ctx.eq(out, ['PASS C2 node 24.22.1, git 2.56.1, gh 2.92.0, gitleaks 8.30.1, claude 2.1.400'], 'C2 evidence line (' + String(r.stderr || r.stdout || '').slice(0, 200) + ')');
  } },
  // T-W8 (row a): a PASS line with no evidence text fails the sandbox verdict, for every check
  { id: 'T-W8', async run() {
    const { judgeSandbox } = await import('../e2e/e2e.mjs');
    const rows = passRows();
    const full = logOf(rows, 'SANDBOX PASS 26/26');
    const good = judgeSandbox(full, []);
    if (!good.pass) throw new Error('a log with evidence on every line must pass: ' + good.text);
    const bare = judgeSandbox(full.replace('PASS C2 ok C2', 'PASS C2 '), []);
    if (bare.pass || !/no evidence C2/.test(bare.text)) throw new Error('PASS C2 with no evidence must fail "no evidence C2": ' + bare.text);
    const bare7 = judgeSandbox(full.replace('PASS C7 ok C7', 'PASS C7'), []);
    if (bare7.pass || !/no evidence C7/.test(bare7.text)) throw new Error('PASS C7 with no evidence at all must fail "no evidence C7": ' + bare7.text);
    // every check, in a plain run and in a mutate run (an unplanted check's bare PASS is no evidence there either)
    for (const id of WANT_IDS) {
      const bareOf = ls => ls.map(l => (l.startsWith('PASS ' + id + ' ') ? 'PASS ' + id + ' ' : l)).join('\r\n');
      const plain = judgeSandbox(bareOf(rows) + '\r\nSANDBOX PASS 26/26\r\n', []);
      if (plain.pass || !new RegExp('no evidence ' + id + '\\b').test(plain.text)) throw new Error('plain run, PASS ' + id + ' with no evidence must fail "no evidence ' + id + '": ' + plain.text);
      const planted = id === 'C6' ? 'C5' : 'C6', mrows = rows.map(l => (l.startsWith('PASS ' + planted + ' ') ? 'FAIL ' + planted + ' ' + PLANTED[planted] : l));
      const mgood = judgeSandbox(mrows.join('\r\n') + '\r\nSANDBOX FAIL 25/26\r\n', [planted]);
      if (!mgood.pass) throw new Error('mutate ' + planted + ' with evidence on every line must pass: ' + mgood.text);
      const mbare = judgeSandbox(bareOf(mrows) + '\r\nSANDBOX FAIL 25/26\r\n', [planted]);
      if (mbare.pass || !new RegExp('no evidence ' + id + '\\b').test(mbare.text)) throw new Error('mutate ' + planted + ', PASS ' + id + ' with no evidence must fail "no evidence ' + id + '": ' + mbare.text);
    }
  } },
  // T-W9 (row b): the pack list is written by node as UTF-8 with no BOM; Windows PowerShell 5.1 reads such a file as ANSI,
  // so a memory note with a non-ASCII name ("caf" + e acute) was "missing" in C6. The block must read the list as UTF-8.
  { id: 'T-W9', windowsOnly: true, async run(ctx) {
    const lines = readFileSync(join(E2E, 'run-e2e.ps1'), 'utf8').split(/\r?\n/);
    const fn = name => {
      const i = lines.findIndex(l => l.startsWith('function ' + name + ' ') || l.startsWith('function ' + name + '('));
      if (i < 0) throw new Error('run-e2e.ps1 has no function ' + name);
      let depth = 0, j = i;
      for (; j < lines.length; j++) { depth += (lines[j].match(/{/g) || []).length - (lines[j].match(/}/g) || []).length; if (depth === 0) break; }
      return lines.slice(i, j + 1).join('\n');
    };
    const a = lines.findIndex(l => l.startsWith('$memKey = ')), b = lines.findIndex((l, i) => i > a && l.startsWith('} { '));
    ctx.ok(a > 0 && b > a, 'run-e2e.ps1 has no C6 block');
    const note = 'caf' + String.fromCharCode(0xe9) + '-notes.md', sha = createHash('sha256').update('hello').digest('hex');
    const root = join(ctx.dir, 'w9'), claude = join(root, 'home', '.claude'), ws = join(root, 'ws');
    mkdirSync(join(ws, '.claude', 'agents'), { recursive: true }); writeFileSync(join(ws, '.claude', 'agents', 'tools-builder.md'), 'agent');
    const memDir = join(claude, 'projects', ws.replace(/[^A-Za-z0-9]/g, '-'), 'memory'); mkdirSync(memDir, { recursive: true });
    writeFileSync(join(memDir, 'MEMORY.md'), 'hello'); writeFileSync(join(memDir, note), 'hello');
    const list = join(root, 'list.txt'), log = join(root, 'result.log');
    writeFileSync(list, 'memory|MEMORY.md|' + sha + '\nmemory|' + note + '|' + sha + '\n', 'utf8');
    const q = s => "'" + s.replace(/'/g, "''") + "'";
    const script = ['$mut = @(); $log = ' + q(log) + '; $passed = 0; $claude = ' + q(claude) + '; $ws = ' + q(ws) + '; $listFile = ' + q(list), fn('Add-Line'), fn('Need'), fn('Check'), lines.slice(a, b + 1).join('\n')].join('\n');
    const env = { ...ctx.env }; for (const k of Object.keys(env)) if (k.toLowerCase() === 'psmodulepath') delete env[k];
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', env, timeout: 120000 });
    const out = existsSync(log) ? readFileSync(log, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => /^(PASS|FAIL) C6/.test(l)) : [];
    ctx.eq(out.map(l => l.slice(0, 7)), ['PASS C6'], 'C6 on a pack list with a non-ASCII note name: ' + out.join(' | ') + ' ' + String(r.stderr || '').slice(0, 200));
  } },
];

// T-H1's lock: one holder at a time across processes (mkdir is atomic). A lock whose pid is dead or older than staleMs, or that has no pid
// 30 s after it was made (a run killed between mkdir and its pid write), is stale; a stale lock is taken over only under a second mkdir
// (lock + '.takeover') that re-reads the same pid, so two waiters never both remove a lock and both go through.
// T-A0 holds the same lock: it compares all of HKCU\Environment, where T-H1 adds then removes its probe value
export const HOST_LOCK = 'kit-th1.lock';
export async function hostLock(lock, { staleMs = 600000, waitMs = 540000, pollMs = 500 } = {}) {
    const alive = p => { try { process.kill(p, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
    const pidOf = () => { try { return Number(readFileSync(join(lock, 'pid'), 'utf8')) || 0; } catch { return 0; } };
    const stale = () => { let age; try { age = Date.now() - statSync(lock).mtimeMs; } catch { return null; } const pid = pidOf(); return (pid ? !alive(pid) || age > staleMs : age > 30000) ? { pid } : null; };
    const busy = e => ['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(e.code);   // Windows: a dir being deleted refuses mkdir with EPERM for a moment
    const guard = lock + '.takeover', t0 = Date.now(); let tookOver = false;
    for (;;) {
      try { mkdirSync(lock); writeFileSync(join(lock, 'pid'), String(process.pid)); break; } catch (e) { if (!busy(e)) throw e; }
      const s = stale();
      if (s) {
        let mine = false;
        try { mkdirSync(guard); mine = true; } catch (e) { if (!busy(e)) throw e; try { if (Date.now() - statSync(guard).mtimeMs > 30000) rmSync(guard, { recursive: true, force: true }); } catch { /* gone */ } }
        if (mine) { try { const s2 = stale(); if (s2 && s2.pid === s.pid) { rmSync(lock, { recursive: true, force: true }); tookOver = true; } } finally { rmSync(guard, { recursive: true, force: true }); } continue; }
      }
      if (Date.now() - t0 > waitMs) throw new Error('T-H1 waited ' + Math.round(waitMs / 60000) + ' minutes for the host-probe lock ' + lock + ' (pid ' + pidOf() + ')');
      await new Promise(r => setTimeout(r, pollMs));
    }
    return { tookOver, release: () => { try { if (pidOf() === process.pid) rmSync(lock, { recursive: true, force: true }); } catch { /* a stale lock is taken over */ } } };
}

// T-H1 body: the probes and the two snaps; the wrapper above holds the lock
async function hostProbe(ctx, stale) {
    const { snap, compare, PROBE_FILE, PROBE_REG } = await import('../e2e/host-snap.mjs');
    if (!existsSync('E:\\')) throw new Error('T-H1 needs the E:\\ drive');
    const reg = (...a) => spawnSync('reg', a, { encoding: 'utf8', timeout: 30000 });
    const regHas = () => reg('query', 'HKCU\\Environment', '/v', PROBE_REG).status === 0;
    // stale = this run took the lock over from a dead holder: probes still there are that run's (killed mid-probe), so they go first
    if (stale) { rmSync(PROBE_FILE, { force: true }); reg('delete', 'HKCU\\Environment', '/v', PROBE_REG, '/f'); }
    if (existsSync(PROBE_FILE) || regHas()) throw new Error('a probe from an older run is still there: ' + PROBE_FILE + ' / HKCU ' + PROBE_REG);
    // no laptop path in host-snap: without a machine file the WS files are not guessed (isolated env, no workspaceDir)
    const bare = snap(ctx.env);
    ctx.ok(!Object.keys(bare.hashes).some(k => /Omnikom Platform/i.test(k)), 'host-snap guessed a workspace path: ' + Object.keys(bare.hashes).join(', '));
    let err = null;
    const before = snap();
    try {
      writeFileSync(PROBE_FILE, 'probe');
      const add = reg('add', 'HKCU\\Environment', '/v', PROBE_REG, '/t', 'REG_SZ', '/d', '1', '/f');
      ctx.ok(add.status === 0, 'reg add exit ' + add.status);
      const changed = compare(before, snap());
      const text = changed.diffs.join('\n');
      ctx.ok(changed.pass === false && text.includes('kit-hostcheck-probe.txt') && text.includes(PROBE_REG), 'compare did not name both probes: ' + text.slice(0, 400));
    } catch (e) { err = e; }
    finally {
      try { rmSync(PROBE_FILE, { force: true }); } catch { /* checked below */ }
      reg('delete', 'HKCU\\Environment', '/v', PROBE_REG, '/f');
    }
    const left = [existsSync(PROBE_FILE) ? PROBE_FILE : null, regHas() ? 'HKCU ' + PROBE_REG : null].filter(Boolean);
    if (left.length) throw new Error('PROBES LEFT ON THE HOST: ' + left.join(', ') + (err ? '; first failure: ' + err.message : ''));
    if (err) throw err;
    const after = compare(before, snap());
    ctx.ok(after.pass, 'host differs after the probes were removed: ' + after.diffs.join('; ').slice(0, 400));
}
