// T-I1, T-I2: tools/kit/icm-clutter.mjs counts old work folders and unarchived drafts; tools/kit/archive-drafts.mjs moves a signed list of drafts.
// T-I4: archive-drafts is BLOCKED across volumes (rename only). T-I5: no tracked file outside archive/ names a drafts entry that moves.
// T-I3: no tracked file outside archive/ still points into a work/NN-* folder that moved to archive/work-icm-2026-11/ (a path as text or as join segments).
import { join, resolve } from 'node:path';
import { existsSync, readFileSync, readdirSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { put, sha256 } from './lib.mjs';

const KIT = join(fileURLToPath(import.meta.url), '..', '..');
const run = (script, args) => { const r = spawnSync(process.execPath, [join(KIT, script), ...args], { encoding: 'utf8', timeout: 60000 }); return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }; };

// the signed list of refactor-era drafts (E:/Omnikom Platform/head-of-operations/drafts/hive/PLATFORM/jobs/KIT2-S25b/archive-list.txt): T-I5 keeps every reader off them
const ARCHIVED_DRAFTS = ["RULINGS-1-REVIEW-FINAL-2.md","RULINGS-1-REVIEW-FINAL.md","RULINGS-1-REVIEW.md","RULINGS-1.md","RULINGS-2-REVIEW-1.md","RULINGS-2-REVIEW-2.md","RULINGS-2.md","rulings-1-round10.rows.txt","rulings-1-round11.rows.txt","rulings-1-round12.rows.txt","rulings-1-round13.rows.txt","rulings-1-round3.rows.txt","rulings-1-round4.rows.txt","rulings-1-round5.rows.txt","rulings-1-round6.rows.txt","rulings-1-round7.rows.txt","rulings-1-round8.rows.txt","rulings-1-round9.rows.txt","rulings-1-round2.rows.txt","rulings-1-round2.mjs","rulings-2-apply-1.mjs","map","p2.11","p2.9","p3.1","p3.10","p3.2","p3.3","p3.4","p3.5-p3.6","p3.7","p3.8","p3.9","p4.2","p6","reaper-fix"];

export const tests = [
  { id: 'T-I1', async run(ctx) {
    const R = join(ctx.dir, 'repo'), D = join(ctx.dir, 'drafts'), L = join(ctx.dir, 'list.txt');
    for (const n of ['01-a', '02-b', '29-c']) put(join(R, 'work', n, 'CONTEXT.md'), '# ' + n + '\n');
    put(join(R, 'work', 'STATE.md'), 's\n'); put(join(R, 'work', 'README.md'), 'r\n'); put(join(R, 'work', 'map', 'owner.tsv'), 'x\n'); put(join(R, 'work', 'dns-omnikom-ai.tsv'), 'x\n');
    put(join(D, 'p3', 'sub', 'deep.md'), 'd\n'); put(join(D, 'p3', 'top.md'), 't\n');
    put(L, '# signed list\np3/top.md\np3/sub/deep.md\n');
    const args = ['--root', R, '--list', L, '--drafts', D];
    let r = run('icm-clutter.mjs', args);
    ctx.ok(r.status === 1, 'exit with clutter ' + r.status + ': ' + r.out);
    ctx.ok(/^work-folders 3$/m.test(r.out) && /^drafts 2$/m.test(r.out), 'counts 3 and 2: ' + r.out);
    // one nested entry left: counted too
    rmSync(join(D, 'p3', 'top.md'));
    r = run('icm-clutter.mjs', args);
    ctx.ok(/^drafts 1$/m.test(r.out) && r.status === 1, 'nested entry counted: ' + r.out);
    // no list: drafts not counted, work folders still are
    r = run('icm-clutter.mjs', ['--root', R]);
    ctx.ok(/^work-folders 3$/m.test(r.out) && /^drafts 0$/m.test(r.out) && r.status === 1, 'no list: ' + r.out);
    // after the move
    mkdirSync(join(R, 'archive', 'work-icm-2026-11'), { recursive: true });
    for (const n of ['01-a', '02-b', '29-c']) renameSync(join(R, 'work', n), join(R, 'archive', 'work-icm-2026-11', n));
    rmSync(join(D, 'p3', 'sub'), { recursive: true });
    r = run('icm-clutter.mjs', args);
    ctx.ok(r.status === 0 && /^work-folders 0$/m.test(r.out) && /^drafts 0$/m.test(r.out), 'clean: ' + r.status + ' ' + r.out);
    ctx.ok(existsSync(join(R, 'work', 'STATE.md')) && existsSync(join(R, 'work', 'map')), 'kept files untouched');
  } },
  { id: 'T-I2', async run(ctx) {
    const D = join(ctx.dir, 'drafts'), T = join(ctx.dir, 'ARCH');
    put(join(D, 'p1', 'a.md'), 'aaa\n'); put(join(D, 'p2', 'b.md'), 'bbb\n'); put(join(D, 'p2', 'c.md'), 'ccc\n'); put(join(D, 'p3', 'sub', 'd.md'), 'ddd\n');
    put(join(D, 'p4', 'order.tsv'), 'o\n'); put(join(D, 'p5', 'HAND-OVER.md'), 'h\n'); put(join(D, 'hive', 'x.md'), 'x\n');
    const L = join(ctx.dir, 'list.txt');
    const go = (lines, extra = []) => { put(L, lines.join('\n') + '\n'); return run('archive-drafts.mjs', ['--list', L, '--to', T, '--drafts', D, ...extra]); };
    // the protected paths and escapes are refused with exit 2, nothing moves
    for (const bad of ['p4/order.tsv', 'p5/HAND-OVER.md', 'p4\\order.tsv', 'hive/x.md', 'hive', 'p4', '../outside.md']) {
      const r = go(['p1/a.md', bad]);
      ctx.ok(r.status === 2, 'refused ' + bad + ': exit ' + r.status + ' ' + r.out);
      ctx.ok(existsSync(join(D, 'p1', 'a.md')) && !existsSync(T), 'nothing moved for ' + bad);
    }
    // a missing entry: exit 1, nothing moved
    let r = go(['p1/a.md', 'p9/none.md']);
    ctx.ok(r.status === 1 && existsSync(join(D, 'p1', 'a.md')) && !existsSync(join(T, 'p1')), 'missing entry: ' + r.status + ' ' + r.out);
    // a good list: a file, a nested file and a folder move; the count is equal; content is the same
    r = go(['# signed', 'p1/a.md', 'p3/sub/d.md', 'p2']);
    ctx.ok(r.status === 0, 'move exit ' + r.status + ' ' + r.out);
    ctx.ok(/moved 3 of 3/.test(r.out), 'count line: ' + r.out);
    for (const s of ['p1/a.md', 'p3/sub/d.md', 'p2']) ctx.ok(!existsSync(join(D, s)), 'source gone: ' + s);
    ctx.eq(sha256(readFileSync(join(T, 'p1', 'a.md'))), sha256('aaa\n'), 'a.md content');
    ctx.eq(sha256(readFileSync(join(T, 'p2', 'c.md'))), sha256('ccc\n'), 'folder content');
    ctx.ok(existsSync(join(T, 'p3', 'sub', 'd.md')), 'nested kept its path');
    const rec = readFileSync(join(T, 'ARCHIVED.txt'), 'utf8');
    ctx.ok(/p1\/a\.md/.test(rec) && /p2/.test(rec) && /3/.test(rec), 'ARCHIVED.txt: ' + rec);
    ctx.ok(['p4/order.tsv', 'p5/HAND-OVER.md', 'hive/x.md'].every(p => existsSync(join(D, p))), 'protected files stay');
  } },
  { id: 'T-I6', async run(ctx) {
    // KIT2-MIG1: a landed migration file is never moved or edited by a tool; archive-drafts refuses any source or target in or above supabase/migrations
    const R = join(ctx.dir, 'repo'), T = join(ctx.dir, 'ARCH'), L = join(ctx.dir, 'list.txt'), M = join(R, 'supabase', 'migrations'), f = join(M, '1_a.sql');
    put(f, 'select 1;\n'); put(join(R, 'supabase', 'seed.sql'), 's\n');
    const go = (drafts, entry, to = T) => { put(L, entry + '\n'); return run('archive-drafts.mjs', ['--list', L, '--to', to, '--drafts', drafts]); };
    for (const [drafts, entry, to] of [[R, 'supabase/migrations/1_a.sql'], [R, 'Supabase\\Migrations\\1_a.sql'], [R, 'supabase/migrations'], [R, 'supabase'], [ctx.dir, 'repo'], [join(R, 'supabase'), 'migrations/1_a.sql'], [M, '1_a.sql'], [R, 'supabase/seed.sql', M]]) {
      const r = go(drafts, entry, to);
      ctx.ok(r.status === 2 && /supabase\/migrations/.test(r.out), 'refused ' + entry + ' from ' + drafts + ': exit ' + r.status + ' ' + r.out);
      ctx.ok(existsSync(f) && existsSync(join(R, 'supabase', 'seed.sql')) && !existsSync(T), 'nothing moved for ' + entry);
    }
    const r = go(R, 'supabase/seed.sql');
    ctx.ok(r.status === 0 && existsSync(f), 'a neighbour of the folder still moves: ' + r.status + ' ' + r.out);
  } },
  { id: 'T-I3', async run(ctx) {
    const REPO = join(KIT, '..', '..');
    const moved = readdirSync(join(REPO, 'archive', 'work-icm-2026-11')).filter(n => /^\d\d-/.test(n));
    ctx.ok(moved.length >= 38, 'archived work folders: ' + moved.length);
    const alt = moved.map(n => n.replace(/\./g, '\\.')).join('|'), q = '[\'"`]', sp = '[[:space:]]*';
    const pat = '(^|[^-/A-Za-z0-9_])work/(' + alt + ')([^-A-Za-z0-9_.]|$)|work' + q + sp + ',' + sp + q + '(' + alt + ')' + q;
    // ':!supabase/migrations': a landed migration is never edited (KIT2-MIG1), so a comment of it may name an old path for ever; this check is what made KIT2-S25b rewrite migration 26
    const r = spawnSync('git', ['-C', REPO, 'grep', '-nE', pat, '--', '.', ':!archive', ':!supabase/migrations'], { encoding: 'utf8', timeout: 60000 });
    ctx.ok(r.status === 1, 'a reader outside archive/ still points into a moved work folder (git grep exit ' + r.status + '):\n' + (r.stdout || '') + (r.stderr || ''));
  } },
  { id: 'T-I4', async run(ctx) {
    // archive-drafts renames only: a source and an archive on different volumes is BLOCKED (exit 3), before anything moves; no copy-then-delete
    const { runArchiveDrafts } = await import(pathToFileURL(join(KIT, 'archive-drafts.mjs')).href);
    const D = join(ctx.dir, 'drafts'), T = join(ctx.dir, 'ARCH'), L = join(ctx.dir, 'list.txt');
    put(join(D, 'p1', 'a.md'), 'aaa\n'); put(join(D, 'p2', 'b.md'), 'bbb\n'); put(L, 'p1/a.md\np2\n');
    const args = ['--list', L, '--to', T, '--drafts', D];
    const lines = [], say = l => lines.push(l);
    const blocked = async (deps, why) => {
      let err = null; try { await runArchiveDrafts(args, {}, say, deps); } catch (e) { err = e; }
      ctx.ok(err && err.name === 'Blocked' && /volume/i.test(err.message), why + ': expected Blocked about the volume, got ' + (err && err.name + ' ' + err.message));
      ctx.ok(existsSync(join(D, 'p1', 'a.md')) && existsSync(join(D, 'p2', 'b.md')), why + ': sources stay');
      ctx.ok(!existsSync(join(T, 'p1', 'a.md')) && !existsSync(join(T, 'p2', 'b.md')) && !existsSync(join(T, 'ARCHIVED.txt')), why + ': no file copied to the archive');
    };
    // 1. the volumes differ (checked before the first move)
    await blocked({ volumeOf: p => (resolve(p).startsWith(resolve(D)) ? 'V1' : 'V2') }, 'different volumes');
    // 2. the volumes look equal but the rename itself says EXDEV: still no copy, still BLOCKED, sources stay
    await blocked({ volumeOf: () => 'V1', rename: () => { const e = new Error('cross-device'); e.code = 'EXDEV'; throw e; } }, 'EXDEV from rename');
    // 3. one volume: the move runs
    const r = await runArchiveDrafts(args, {}, say, { volumeOf: () => 'V1' });
    ctx.ok(r === 0 && existsSync(join(T, 'p1', 'a.md')) && !existsSync(join(D, 'p1', 'a.md')) && lines.some(l => /moved 2 of 2/.test(l)), 'same volume moves: ' + r + ' ' + lines.join('|'));
  } },
  { id: 'T-I5', async run(ctx) {
    // no tracked file outside archive/ points into a refactor-era drafts folder or file that archive-drafts moves (written "drafts/<x>" or join segments 'drafts', '<x>')
    const REPO = join(KIT, '..', '..');
    const alt = ARCHIVED_DRAFTS.map(n => n.replace(/\./g, '\\.')).join('|'), q = '[\'"`]', sp = '[[:space:]]*';
    const endOf = '([^-A-Za-z0-9_.]|\\.([^A-Za-z0-9]|$)|$)';
    const pat = 'drafts[/\\\\]+(' + alt + ')' + endOf + '|' + q + 'drafts' + q + sp + ',' + sp + q + '(' + alt + ')' + q;
    // the pattern itself: 5 forms it must catch, 4 it must leave (a longer name, a neighbour, other folders)
    const DR = 'dra' + 'fts', S = join(ctx.dir, 'probe');
    put(join(S, 'hit.txt'), [DR + '/p3.1/x.md', DR + '\\p6', "join(H, '" + DR + "', 'RULINGS-1.md')", 'see ' + DR + '/map.', DR + '/reaper-fix/'].join('\n') + '\n');
    put(join(S, 'miss.txt'), [DR + '/p3.10x', DR + '/p4/order.tsv', DR + '/hive/BOOT.md', DR + '/RULINGS-1-REVIEW-FINAL-3.md', 'p3.1 alone'].join('\n') + '\n');
    const hit = spawnSync('git', ['-C', S, 'grep', '--no-index', '-cE', pat, '--', 'hit.txt'], { encoding: 'utf8', timeout: 60000 });
    ctx.eq((hit.stdout || '').trim(), 'hit.txt:5', 'the pattern catches the 5 forms: ' + hit.stdout + hit.stderr);
    const miss = spawnSync('git', ['-C', S, 'grep', '--no-index', '-nE', pat, '--', 'miss.txt'], { encoding: 'utf8', timeout: 60000 });
    ctx.ok(miss.status === 1, 'the pattern leaves the 5 other lines: ' + miss.stdout);
    const r = spawnSync('git', ['-C', REPO, 'grep', '--untracked', '-nE', pat, '--', '.', ':!archive'], { encoding: 'utf8', timeout: 60000 });
    ctx.ok(r.status === 1, 'a file outside archive/ still points into a drafts entry that moves to the archive (git grep exit ' + r.status + '):\n' + (r.stdout || '') + (r.stderr || ''));
  } },
];
