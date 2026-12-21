// T-U1, T-U3, T-U4, T-U5: kit update / selftest / hourly (PLAN-slice2 3.14, slice 2a). Fixture: a bare backup-gh and a clone under the test dir; the real kit dir is never touched.
import { existsSync, readFileSync, readdirSync, lstatSync, cpSync, utimesSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { put } from './lib.mjs';
import { runHourly, schtasksCreateArgs } from '../update.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const git = (cwd, a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'core.autocrlf=false', ...a], { cwd, encoding: 'utf8', timeout: 120000 }); if (r.status !== 0) throw new Error('git ' + a.join(' ') + ': ' + (r.stderr || '').slice(0, 300)); return (r.stdout || '').trim(); };

// a clone of the real kit paths in <D>/ws/code/main, pushed to a bare backup-gh; commit(name, edit, base) moves master (force) and returns the sha
function fixture(ctx) {
  const ws = join(ctx.dir, 'ws'), main = join(ws, 'code', 'main'), bare = join(ctx.dir, 'origin.git');
  git(ctx.dir, ['init', '-q', '--bare', bare]); git(ctx.dir, ['init', '-q', '-b', 'master', main]);
  for (const p of ['tools/kit', 'tools/omnikom-cli/lib', 'tools/omnikom-cli/commands/session.mjs', 'tools/omnikom-cli/sessions']) cpSync(join(REPO, p), join(main, p), { recursive: true, filter: s => !/[\\/]test$/.test(s) });
  git(main, ['remote', 'add', 'backup-gh', bare]);
  put(join(ctx.dir, '.claude', 'machine.local.json'), JSON.stringify({ workspaceDir: ws }) + '\n');
  let first = true;
  const commit = (name, edit, base) => {
    if (!first) git(main, ['checkout', '-q', '-B', 'master', base]);
    first = false; edit(main); git(main, ['add', '-A']); git(main, ['commit', '-q', '--allow-empty', '-m', name]);
    git(main, ['push', '-q', '-f', 'backup-gh', 'master']); return git(main, ['rev-parse', 'HEAD']);
  };
  return { ws, main, commit };
}
const kdir = ctx => join(ctx.dir, '.omnikom-kit');
const txt = p => { try { return readFileSync(p, 'utf8').trim(); } catch { return null; } };
const walk = d => { const o = []; const w = x => { for (const n of readdirSync(x).sort()) { const p = join(x, n), s = lstatSync(p); o.push(p + '|' + s.size + '|' + Math.round(s.mtimeMs)); if (s.isDirectory()) w(p); } }; try { w(d); } catch { /* absent */ } return o; };
// every file under d -> its sha256 (byte-equal proof; dir mtimes left out)
const hashes = d => { const o = {}; const w = x => { for (const n of readdirSync(x).sort()) { const p = join(x, n), s = lstatSync(p); if (s.isDirectory()) w(p); else o[relative(d, p).split(sep).join('/')] = createHash('sha256').update(readFileSync(p)).digest('hex'); } }; try { w(d); } catch { /* absent */ } return o; };
const bytes = p => { try { return readFileSync(p).toString('hex'); } catch { return null; } };
const names = (ctx, sha) => (txt(join(kdir(ctx), 'kit.cmd')) || '').includes(join(kdir(ctx), 'bin', sha));

// T-U3 helpers: every file the kit loads, walked from tools/kit/cli.mjs
const slotList = () => readFileSync(join(REPO, 'tools', 'kit', 'slot-paths.txt'), 'utf8').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'));
const inSlot = (rel, list) => list.some(p => rel === p || rel.startsWith(p + '/'));
export function walkKit(listing = slotList()) {
  const seen = new Map(), outside = [], notes = [], imported = new Set();
  const rel = abs => relative(REPO, abs).split(sep).join('/');
  const todo = [join(REPO, 'tools', 'kit', 'cli.mjs')];
  const texts = new Map();
  while (todo.length) {
    const f = todo.pop(); if (seen.has(f)) continue;
    let t; try { t = readFileSync(f, 'utf8'); } catch { continue; }
    seen.set(f, t); texts.set(f, t);
    const specs = [...t.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)'(\.{1,2}\/[^']+)'/g)].map(m => m[1]);
    for (const s of specs) { const a = resolve(dirname(f), s); todo.push(a); }
    for (const m of t.matchAll(/import\s*\{([^}]*)\}\s*from\s*'(\.{1,2}\/[^']+)'/g)) for (const n of m[1].split(',')) imported.add(rel(resolve(dirname(f), m[2])) + '#' + n.trim().split(/\s+as\s+/)[0]);
  }
  for (const f of seen.keys()) if (!inSlot(rel(f), listing)) outside.push(rel(f));
  for (const [f, t] of texts) for (const m of t.matchAll(/importRepo\(\s*'([^']+)'\s*\)/g)) {
    const before = t.slice(0, m.index), fn = [...before.matchAll(/^export (?:async )?function (\w+)/gm)].pop();
    const reach = !fn || imported.has(rel(f) + '#' + fn[1]) || !/^export /m.test(before);
    notes.push(rel(f) + ': importRepo(' + m[1] + ') in ' + (fn ? fn[1] : 'module level') + ' is ' + (reach ? 'REACHABLE' : 'unreachable from the kit'));
    if (reach && !inSlot(m[1], listing)) outside.push(m[1]);
  }
  return { files: [...seen.keys()].map(rel), outside, notes };
}

export const tests = [
  { id: 'T-U1', needs: ['git'], async run(ctx) {
    const fx = fixture(ctx), kd = kdir(ctx), ws = fx.ws;
    const A = fx.commit('A', () => {});
    let r = ctx.kit(['update']);
    ctx.ok(r.status === 0 && names(ctx, A) && txt(join(kd, 'current.txt')) === A && existsSync(join(kd, 'bin', A, 'tools', 'kit', 'cli.mjs')), 'first update to A: ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.ok(txt(join(kd, 'previous.txt')) === null, 'previous.txt after the first install');
    const cmdA = txt(join(kd, 'kit.cmd'));
    const snapA = { cmd: bytes(join(kd, 'kit.cmd')), cur: bytes(join(kd, 'current.txt')), slot: hashes(join(kd, 'bin', A)) };
    // a broken import: stays at A, exit 1, no slot left, doctor FAIL code-pinned-behind
    const Bbad = fx.commit('Bbad', m => put(join(m, 'tools', 'kit', 'zz-broken.mjs'), "import './nope.mjs';\n"), A);
    r = ctx.kit(['update']);
    ctx.ok(r.status === 1 && /selftest FAIL/.test(r.out), 'broken B: ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.eq(txt(join(kd, 'kit.cmd')), cmdA, 'kit.cmd changed by a failed selftest');
    ctx.ok(!existsSync(join(kd, 'bin', Bbad)) && !existsSync(join(kd, 'bin', Bbad + '.part')), 'the failed slot is still there');
    ctx.ok(bytes(join(kd, 'kit.cmd')) === snapA.cmd && bytes(join(kd, 'current.txt')) === snapA.cur && txt(join(kd, 'previous.txt')) === null, 'a failed selftest changed kit.cmd, current.txt or previous.txt');
    ctx.eq(readdirSync(join(kd, 'bin')), [A], 'bin after a failed selftest');
    ctx.eq(hashes(join(kd, 'bin', A)), snapA.slot, 'slot A changed by a failed selftest');
    r = ctx.kit(['doctor', '--workspace', ws]);
    ctx.ok(r.out.includes('FAIL code-pinned-behind ' + Bbad), 'doctor lacks code-pinned-behind: ' + r.out.slice(0, 600));
    // B good: slot B, previous A, doctor line gone
    const B = fx.commit('B', m => put(join(m, 'tools', 'kit', 'NOTE.txt'), 'b\n'), A);
    r = ctx.kit(['update']);
    ctx.ok(r.status === 0 && names(ctx, B) && txt(join(kd, 'previous.txt')) === A, 'update to B: ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.ok(!ctx.kit(['doctor', '--workspace', ws]).out.includes('code-pinned-behind'), 'code-pinned-behind after a PASS');
    // rollback: A again, hold = B
    r = ctx.kit(['update', '--rollback']);
    ctx.ok(r.status === 0 && names(ctx, A) && txt(join(kd, 'hold.txt')) === B, 'rollback: ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.ok(bytes(join(kd, 'kit.cmd')) === snapA.cmd && bytes(join(kd, 'current.txt')) === snapA.cur, 'rollback: kit.cmd or current.txt not byte-equal to the A state');
    ctx.eq(hashes(join(kd, 'bin', A)), snapA.slot, 'rollback: slot A not byte-equal');
    // a second --rollback has no older slot to go to: refused, and the hold on B stays (else B came back at the next hourly)
    r = ctx.kit(['update', '--rollback']);
    ctx.ok(r.status === 1 && txt(join(kd, 'hold.txt')) === B && bytes(join(kd, 'kit.cmd')) === snapA.cmd, 'a second rollback: exit ' + r.status + ', hold ' + txt(join(kd, 'hold.txt')) + ' ' + r.out.slice(0, 200));
    ctx.ok(ctx.kit(['doctor', '--workspace', ws]).out.includes('INFO kit-held ' + B), 'doctor lacks INFO kit-held');
    r = ctx.kit(['hourly']);
    ctx.ok(r.status === 0 && r.out.includes('held ' + B) && names(ctx, A), 'hourly on a held sha: ' + r.status + ' ' + r.out.slice(0, 300));
    // master moves to C: slot C, hold cleared
    const C = fx.commit('C', m => put(join(m, 'tools', 'kit', 'NOTE.txt'), 'c\n'), B);
    r = ctx.kit(['update']);
    ctx.ok(r.status === 0 && names(ctx, C) && !existsSync(join(kd, 'hold.txt')), 'update to C: ' + r.status + ' ' + r.out.slice(0, 300));
    // --ref must be 40-hex
    r = ctx.kit(['update', '--ref', 'master']); ctx.ok(r.status === 2, '--ref master: exit ' + r.status);
    // --ref = the HEAD of the fixture checkout (a commit that is not master)
    const D = fx.commit('D', m => put(join(m, 'tools', 'kit', 'NOTE.txt'), 'd\n'), C);
    git(fx.main, ['push', '-q', '-f', 'backup-gh', C + ':refs/heads/master']);
    ctx.eq(git(fx.main, ['rev-parse', 'HEAD']), D, 'fixture checkout HEAD');
    r = ctx.kit(['update', '--ref', git(fx.main, ['rev-parse', 'HEAD'])]);
    ctx.ok(r.status === 0 && names(ctx, D) && existsSync(join(kd, 'bin', D)), '--ref D: ' + r.status + ' ' + r.out.slice(0, 300));
    // KIT_UPDATE_SLOT_PATHS: a path outside the list = exit 2; a removal = selftest FAIL (the slot cannot import its lib)
    const E = fx.commit('E', m => put(join(m, 'tools', 'kit', 'NOTE.txt'), 'e\n'), C);
    r = ctx.kit(['update', '--ref', E], { env: { KIT_UPDATE_SLOT_PATHS: 'tools/kit,tools/not-listed' } });
    ctx.ok(r.status === 2, 'a path outside slot-paths.txt: exit ' + r.status + ' ' + r.out.slice(0, 200));
    r = ctx.kit(['update', '--ref', E], { env: { KIT_UPDATE_SLOT_PATHS: 'tools/kit' } });
    ctx.ok(r.status === 1 && /selftest FAIL/.test(r.out) && names(ctx, D), 'a removed lib path: ' + r.status + ' ' + r.out.slice(0, 300));
  } },

  { id: 'T-U3', needs: [], async run(ctx) {
    const list = slotList();
    const w = walkKit(list);
    console.log('T-U3 walked ' + w.files.length + ' files; ' + (w.notes.join(' | ') || 'no importRepo literal'));
    ctx.ok(w.files.length > 10 && w.files.includes('tools/kit/cli.mjs') && w.files.includes('tools/omnikom-cli/lib/machine.mjs'), 'the walk found too little: ' + w.files.length);
    ctx.ok(w.notes.some(n => n.includes('tools/proc-guard/index.mjs')) , 'the machine.mjs importRepo literal was not seen: ' + w.notes.join(' | '));
    ctx.eq([...new Set(w.outside)], [], 'files the kit loads outside slot-paths.txt');
  } },

  { id: 'T-U4', needs: ['git'], async run(ctx) {
    const kd = kdir(ctx);
    // a fresh hold: exit 0, nothing written (no machine file here: an update would be BLOCKED, exit 3)
    put(join(kd, 'e2e-hold'), new Date().toISOString());
    put(join(kd, 'current.txt'), 'a'.repeat(40) + '\n');
    const before = walk(kd);
    let r = ctx.kit(['hourly']);
    ctx.ok(r.status === 0, 'hourly under a fresh hold: exit ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.eq(walk(kd), before, 'the kit dir changed under a hold');
    // a 3 h old hold: the update runs
    const fx = fixture(ctx); const A = fx.commit('A', () => {});
    const old = new Date(Date.now() - 3 * 3600 * 1000);
    put(join(kd, 'e2e-hold'), old.toISOString()); utimesSync(join(kd, 'e2e-hold'), old, old);
    // a fresh hold whose text reads as an old date (V8: 'sandbox run 3' = 2001, '01/12/2026' = 12 Jan) still holds: the newer of stamp and mtime counts
    for (const stamp of ['sandbox run 3', '01/12/2026 13:00:00', '1']) {
      put(join(kd, 'e2e-hold'), stamp); const b = walk(kd);
      const h = ctx.kit(['hourly']);
      ctx.ok(h.status === 0 && /e2e-hold/.test(h.out), 'hourly under a fresh hold stamped ' + JSON.stringify(stamp) + ': exit ' + h.status + ' ' + h.out.slice(0, 200));
      ctx.eq(walk(kd), b, 'the kit dir changed under a fresh hold stamped ' + JSON.stringify(stamp));
    }
    put(join(kd, 'e2e-hold'), old.toISOString()); utimesSync(join(kd, 'e2e-hold'), old, old);
    r = ctx.kit(['hourly']);
    ctx.ok(r.status === 0 && names(ctx, A), 'hourly under a 3 h old hold: ' + r.status + ' ' + r.out.slice(0, 300));
  } },

  // the second-run lines of B12 (Y8), asserted where the code runs: bootstrap skips B12 under KIT_BOOTSTRAP_TEST_PATH
  { id: 'T-U5', needs: ['git'], async run(ctx) {
    const kd = kdir(ctx); const out = []; const say = l => out.push(l);
    const tasks = new Map(); const deps = { task: { query: n => tasks.has(n) ? tasks.get(n) : null, create: (n, a) => tasks.set(n, a) } };
    ctx.eq(await runHourly(['--register'], ctx.env, say, deps), 0, 'register 1');
    ctx.eq(out, ['task omnikom-kit-hourly installed'], 'first register line');
    out.length = 0;
    ctx.eq(await runHourly(['--register'], ctx.env, say, deps), 0, 'register 2');
    ctx.eq(out, ['task omnikom-kit-hourly present'], 'second register line');
    const args = schtasksCreateArgs('omnikom-kit-hourly', 'x');
    ctx.ok(args.includes('HOURLY') && args.includes('00:20') && !args.includes('/RU') && !args.includes('/RL'), 'schtasks args: ' + args.join(' '));
    const fx = fixture(ctx); const A = fx.commit('A', () => {});
    let r = ctx.kit(['update']); ctx.ok(r.status === 0, 'update 1: ' + r.out.slice(0, 200));
    // bootstrap B5 writes kit.cmd to the working tree again; the second update says current and names the slot again
    put(join(kd, 'kit.cmd'), '@node "x\\tools\\kit\\cli.mjs" %*\r\n');
    r = ctx.kit(['update']);
    ctx.ok(r.status === 0 && r.out.includes('kit current ' + A) && !/installed/.test(r.out) && names(ctx, A), 'update 2: ' + r.status + ' ' + r.out.slice(0, 300));
  } },
// a failed fetch writes nothing; --ref is fetched by sha from backup-gh, and a sha backup-gh does not have is refused with nothing written
  { id: 'T-U6', needs: ['git'], async run(ctx) {
    const fx = fixture(ctx), kd = kdir(ctx);
    const A = fx.commit('A', () => {});
    let r = ctx.kit(['update']); ctx.ok(r.status === 0 && names(ctx, A), 'update to A: ' + r.status + ' ' + r.out.slice(0, 200));
    const before = hashes(kd), bare = join(ctx.dir, 'origin.git');
    git(fx.main, ['remote', 'set-url', 'backup-gh', join(ctx.dir, 'no-such-origin.git')]);
    r = ctx.kit(['update']);
    ctx.ok(r.status === 3 && /fetch/.test(r.out), 'a failed fetch: exit ' + r.status + ' ' + r.out.slice(0, 200));
    ctx.eq(hashes(kd), before, 'the kit dir changed after a failed fetch');
    git(fx.main, ['remote', 'set-url', 'backup-gh', bare]);
    r = ctx.kit(['update', '--ref', '0123456789abcdef0123456789abcdef01234567']);
    ctx.ok(r.status === 1 && /not on GitHub/.test(r.out), 'a sha backup-gh lacks: exit ' + r.status + ' ' + r.out.slice(0, 200));
    ctx.eq(hashes(kd), before, 'the kit dir changed after a refused --ref');
    // S: pushed by another clone to a side branch; the workspace clone does not have it until update fetches it by sha
    const other = join(ctx.dir, 'other'); git(ctx.dir, ['clone', '-q', bare, other]);
    put(join(other, 'tools', 'kit', 'NOTE.txt'), 's\n'); git(other, ['add', '-A']); git(other, ['commit', '-q', '-m', 'S']);
    git(other, ['push', '-q', 'origin', 'HEAD:refs/heads/train']); const S = git(other, ['rev-parse', 'HEAD']);
    ctx.ok(spawnSync('git', ['-C', fx.main, 'cat-file', '-e', S + '^{commit}'], { timeout: 60000 }).status !== 0, 'the workspace clone already had S');
    r = ctx.kit(['update', '--ref', S]);
    ctx.ok(r.status === 0 && names(ctx, S) && existsSync(join(kd, 'bin', S)), '--ref S fetched by sha: ' + r.status + ' ' + r.out.slice(0, 300));
    // L: a commit made only in the workspace clone; backup-gh does not have it, so --ref L is refused with nothing written (KIT2-S15b)
    put(join(fx.main, 'tools', 'kit', 'NOTE.txt'), 'local only\n'); git(fx.main, ['add', '-A']); git(fx.main, ['commit', '-q', '-m', 'L']);
    const L = git(fx.main, ['rev-parse', 'HEAD']), kept = hashes(kd);
    r = ctx.kit(['update', '--ref', L]);
    ctx.ok(r.status === 1 && /not on GitHub/.test(r.out), 'a local-only sha: exit ' + r.status + ' ' + r.out.slice(0, 200));
    ctx.eq(hashes(kd), kept, 'the kit dir changed after a refused local-only --ref');
    ctx.ok(!existsSync(join(kd, 'bin', L)), 'a slot was made for the local-only sha');
    r = ctx.kit(['update', '--ref', S]);
    ctx.ok(r.status === 0, '--ref S again (the remote has it): ' + r.status + ' ' + r.out.slice(0, 200));
  } },

  // selftest lists the pack of the live workspace (nothing written): a pack the type rule refuses is a selftest FAIL
  { id: 'T-U7', needs: ['git'], async run(ctx) {
    const ws = join(ctx.dir, 'ws'); put(join(ws, 'CLAUDE.md'), 'x\n');
    put(join(ctx.dir, '.claude', 'machine.local.json'), JSON.stringify({ workspaceDir: ws }) + '\n');
    const mem = join(ctx.dir, '.claude', 'projects', ws.replace(/[^A-Za-z0-9]/g, '-'), 'memory');
    put(join(mem, 'MEMORY.md'), '- a\n'); put(join(mem, 'keys.env.md'), 'x\n');
    const before = hashes(ctx.dir);
    let r = ctx.kit(['selftest']);
    ctx.ok(r.status === 1 && /^selftest FAIL pack list: refused name keys\.env\.md/m.test(r.out), 'selftest with a refused pack name: ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.eq(hashes(ctx.dir), before, 'selftest wrote under the test dir');
    rmSync(join(mem, 'keys.env.md'));
    r = ctx.kit(['selftest']);
    ctx.ok(r.status === 0 && /^selftest PASS$/m.test(r.out), 'selftest PASS: ' + r.status + ' ' + r.out.slice(0, 300));
  } },
];
