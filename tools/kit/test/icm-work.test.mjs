// T-I1, T-I2: tools/kit/icm-clutter.mjs counts old work folders and unarchived drafts; tools/kit/archive-drafts.mjs moves a signed list of drafts.
// T-I3: no tracked file outside archive/ still points into a work/NN-* folder that moved to archive/work-icm-2026-11/ (a path as text or as join segments).
import { join } from 'node:path';
import { existsSync, readFileSync, readdirSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { put, sha256 } from './lib.mjs';

const KIT = join(fileURLToPath(import.meta.url), '..', '..');
const run = (script, args) => { const r = spawnSync(process.execPath, [join(KIT, script), ...args], { encoding: 'utf8', timeout: 60000 }); return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }; };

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
  { id: 'T-I3', async run(ctx) {
    const REPO = join(KIT, '..', '..');
    const moved = readdirSync(join(REPO, 'archive', 'work-icm-2026-11')).filter(n => /^\d\d-/.test(n));
    ctx.ok(moved.length >= 38, 'archived work folders: ' + moved.length);
    const alt = moved.map(n => n.replace(/\./g, '\\.')).join('|'), q = '[\'"`]', sp = '[[:space:]]*';
    const pat = '(^|[^-/A-Za-z0-9_])work/(' + alt + ')([^-A-Za-z0-9_.]|$)|work' + q + sp + ',' + sp + q + '(' + alt + ')' + q;
    const r = spawnSync('git', ['-C', REPO, 'grep', '-nE', pat, '--', '.', ':!archive'], { encoding: 'utf8', timeout: 60000 });
    ctx.ok(r.status === 1, 'a reader outside archive/ still points into a moved work folder (git grep exit ' + r.status + '):\n' + (r.stdout || '') + (r.stderr || ''));
  } },
];
