// T-N1..T-N5: the name and address travel in the private pack (KIT2-S13c part 2). Made-up values only; the real git config is never read.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { makeSource, readPack, put } from './lib.mjs';

// a domain the pack's redaction would blank in a file, joined here so no line holds a whole address
const NAME = 'Fixture Head', MAIL = 'head' + '@' + 'fixture-mail.dev';
const cfg = (file, ...a) => spawnSync('git', ['config', '--file', file, ...a], { encoding: 'utf8', timeout: 30000 });
const get = (file, key) => (cfg(file, '--get', key).stdout || '').trim();
const person = (file, name, mail) => { if (name) cfg(file, 'user.name', name); if (mail) cfg(file, 'user.email', mail); };
// the env of one machine: its global config is a made-up file in its home
const machine = home => { mkdirSync(home, { recursive: true }); const file = join(home, 'global.gitconfig'); return { home, file, env: { GIT_CONFIG_GLOBAL: file, GIT_CONFIG_SYSTEM: join(home, 'system.gitconfig') } }; };
const PACK = ctx => join(ctx.dir, 'out', 'head-pack.json.gz');
function packOf(ctx, name, mail) {
  const s = makeSource(ctx.dir), m = machine(s.home);
  person(m.file, name, mail);
  put(join(s.mem, 'sub', 'note.md'), 'write to ' + MAIL + '\n');   // the same address inside a packed file is still redacted
  // repos with their own name where a careless read would find it: code/main and the folder the pack runs git in (TEMP = the test dir)
  for (const repo of [join(s.ws, 'code', 'main'), ctx.dir]) {
    mkdirSync(repo, { recursive: true }); spawnSync('git', ['init', '-q'], { cwd: repo, timeout: 30000 });
    person(join(repo, '.git', 'config'), 'Repo Local', 'local' + '@' + 'example.test');
  }
  const r = ctx.kit(['pack', '--out', PACK(ctx), '--json'], { home: s.home, env: m.env });
  ctx.ok(r.status === 0, 'pack exit ' + r.status + ': ' + r.out.slice(0, 300));
  ctx.ok(!r.out.includes(MAIL) && !r.out.includes(NAME), 'the pack printed the name or the address');
  const p = readPack(PACK(ctx)), note = p.files.find(x => x.rel === 'sub/note.md');
  const text = Buffer.from(note.b64, 'base64').toString('utf8');
  ctx.ok(text.startsWith('write to ') && !text.includes(MAIL), 'the address inside a packed file was not redacted');
  return p;
}
function apply(ctx, t) {
  const r = ctx.kit(['apply-pack', '--file', PACK(ctx), '--workspace', join(t.home, 'ws')], { home: t.home, env: t.env });
  ctx.ok(r.status === 0, 'apply exit ' + r.status + ': ' + r.out.slice(0, 300));
  ctx.ok(!r.out.includes(MAIL) && !r.out.includes(NAME), 'apply-pack printed the name or the address');
  return r;
}

export const tests = [
  { id: 'T-N1', needs: ['git', 'gitleaks'], async run(ctx) {
    const p = packOf(ctx, NAME, MAIL);
    ctx.eq(p.identity || null, { name: NAME, email: MAIL }, 'the pack carries the global name and address, unredacted');
  } },

  { id: 'T-N2', needs: ['git', 'gitleaks'], async run(ctx) {
    packOf(ctx, NAME, MAIL);
    const fresh = machine(join(ctx.dir, 'new'));
    apply(ctx, fresh);
    ctx.eq([get(fresh.file, 'user.name'), get(fresh.file, 'user.email')], [NAME, MAIL], 'a machine with no identity gets the pack one');
    const repo = join(fresh.home, 'repo'); mkdirSync(repo);
    const git = (...a) => spawnSync('git', a, { cwd: repo, encoding: 'utf8', timeout: 30000, env: { ...ctx.env, HOME: fresh.home, USERPROFILE: fresh.home, ...fresh.env } });
    git('init', '-q');
    const c = git('commit', '-q', '--allow-empty', '-m', 'first');
    ctx.ok(c.status === 0, 'commit on the new machine: ' + c.stderr);
    ctx.eq(git('log', '-1', '--format=%an|%ae|%cn|%ce').stdout.trim(), [NAME, MAIL, NAME, MAIL].join('|'), 'commit author and committer');
    const own = machine(join(ctx.dir, 'own'));
    put(own.file, '[user]\n\tname = Someone Else\n\temail = else@example.test\n');
    const before = readFileSync(own.file);
    apply(ctx, own);
    ctx.ok(readFileSync(own.file).equals(before), 'an identity a person set was changed');
  } },

  { id: 'T-N3', needs: ['git'], async run(ctx) {
    const m = machine(join(ctx.dir, 'new'));
    const fake = join(ctx.dir, 'fake.json'); writeFileSync(fake, JSON.stringify({ versions: {}, ghSignedIn: true, claudeSignedIn: true }));
    const warns = () => ctx.kit(['doctor', '--workspace', join(ctx.dir, 'ws')], { home: m.home, env: { ...m.env, KIT_DOCTOR_FAKE: fake } })
      .stdout.split('\n').filter(l => l.startsWith('WARN '));
    const missing = () => { const w = warns(); ctx.ok(w.length === 1 && /git-identity-missing/.test(w[0]) && /git config --global user\.name/.test(w[0]) && /git config --global user\.email/.test(w[0]), 'want one WARN naming the fix, got ' + JSON.stringify(w)); };
    missing();
    person(m.file, NAME);
    missing();
    person(m.file, null, MAIL);
    ctx.eq(warns(), [], 'an identity is set: no line');
  } },

  { id: 'T-N4', async run(ctx) {
    const r = ctx.kit(['memory']);
    ctx.ok(r.status === 2 && /dupes[^\n]*suggestion only, never a gate/.test(r.out), 'usage: exit ' + r.status + ' ' + r.out.slice(0, 200));
  } },

  // what apply-pack may write, on a small hand-made pack; every case runs, the failed ones are listed together
  { id: 'T-N5', needs: ['git'], async run(ctx) {
    const bad = [], same = (got, want, what) => { if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(what + ': ' + JSON.stringify(got)); };
    mkdirSync(join(ctx.dir, 'out'));
    writeFileSync(PACK(ctx), gzipSync(JSON.stringify({ schema: 1, files: [], identity: { name: NAME, email: MAIL } })));
    const kept = (home, text) => { const m = machine(join(ctx.dir, home)); put(m.file, text); return m; };
    const both = file => [get(file, 'user.name'), get(file, 'user.email')];
    // half an identity is a person's: this laptop's other half would make a person who does not exist. doctor names the gap (T-N3)
    for (const [home, line] of [['name-only', 'name = Someone Else'], ['mail-only', 'email = else@example.test']]) {
      const text = '[user]\n\t' + line + '\n', m = kept(home, text);
      apply(ctx, m); same(readFileSync(m.file, 'utf8') === text, true, home + ' was changed');
    }
    // the half an interrupted apply left is the pack's own: finished
    const cut = kept('cut', '[user]\n\tname = ' + NAME + '\n');
    apply(ctx, cut); same(both(cut.file), [NAME, MAIL], 'an interrupted apply is not finished');
    // set for the whole machine: a global one would outrank it
    const sys = machine(join(ctx.dir, 'sys'));
    person(sys.env.GIT_CONFIG_SYSTEM, 'Someone Else', 'else@example.test');
    apply(ctx, sys); same(existsSync(sys.file), false, 'a system identity was outranked');
    // a config git cannot read is not an empty one
    const text = '[include]\n\tpath = broken.inc\n', broken = kept('broken', text);
    put(join(broken.home, 'broken.inc'), '[user]\n\tname = Someone Else\n[oops\n');
    const run = m => ctx.kit(['apply-pack', '--file', PACK(ctx), '--workspace', join(m.home, 'ws')], { home: m.home, env: m.env });
    const b = run(broken);
    same([b.status, readFileSync(broken.file, 'utf8') === text, /Someone Else|Fixture Head|fixture-mail/.test(b.out)], [3, true, false], 'an unreadable config');
    const fake = join(ctx.dir, 'fake.json'); writeFileSync(fake, JSON.stringify({ versions: {}, ghSignedIn: true, claudeSignedIn: true }));
    const d = ctx.kit(['doctor', '--workspace', join(ctx.dir, 'ws')], { home: broken.home, env: { ...broken.env, KIT_DOCTOR_FAKE: fake } });
    same(d.stdout.split('\n').filter(l => l.startsWith('WARN ')).map(l => l.trim().split(' ')[1]), ['git-identity-unread'], 'doctor calls an unreadable config missing');
    // ~/.claude enabled before the pack came: the made-up identity goes, one a person set in that clone stays
    const clone = (home, name, mail) => { const m = machine(join(ctx.dir, home)), prof = join(m.home, '.claude'); mkdirSync(prof); spawnSync('git', ['init', '-q', prof], { timeout: 30000 }); person(join(prof, '.git', 'config'), name, mail); return { ...m, local: join(prof, '.git', 'config') }; };
    const early = clone('early', 'kit FIX-PC', 'kit@fix-pc.invalid');
    apply(ctx, early); same([both(early.local), both(early.file)], [['', ''], [NAME, MAIL]], 'the made-up identity stays in the profile clone');
    const own = clone('own-clone', 'kit Someone', 'else@example.test');
    apply(ctx, own); same(both(own.local), ['kit Someone', 'else@example.test'], 'a person\'s clone identity was changed');
    // the same after a person set a global identity by hand: the next --enable drops the made-up one
    const late = clone('late', 'kit FIX-PC', 'kit@fix-pc.invalid');
    person(late.file, 'Someone Else', 'else@example.test');
    spawnSync('git', ['-C', join(late.home, '.claude'), 'remote', 'add', 'origin', join(ctx.dir, 'none.git')], { timeout: 30000 });
    const { runProfileSync } = await import('../profile-sync.mjs');
    await runProfileSync(['--enable'], { ...ctx.env, HOME: late.home, USERPROFILE: late.home, ...late.env }, () => {}, { home: late.home, setUserEnv() {}, storedVars: () => [], runTasks: () => 0 });
    same(both(late.local), ['', ''], '--enable keeps the made-up identity over a real one');
    // node quotes the text around a JSON error
    writeFileSync(PACK(ctx), gzipSync('["' + MAIL + '",x]'));
    const j = run(machine(join(ctx.dir, 'json')));
    same([j.status, /mail\.dev/.test(j.out)], [3, false], 'a damaged pack prints part of the address');
    ctx.ok(bad.length === 0, bad.join(' | '));
  } },
];
