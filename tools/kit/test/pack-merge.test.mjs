// T-V1: kit apply-pack 3-way merge by the base map, CONFLICT files, --resolve / --take / --append-ours-tail (plan 3.15).
import { existsSync, readFileSync, writeFileSync, readdirSync, mkdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { makeSource, sha256, ghStub } from './lib.mjs';

const POS = 'head-of-operations/.claude/POSITION.md', X = 'head-of-operations/README.md', Y = 'head-of-operations/drafts/hive/BOOT.md';

export const tests = [
  { id: 'T-V1', needs: ['git', 'gitleaks'], async run(ctx) {
    const s = makeSource(ctx.dir);
    const dstHome = join(ctx.dir, 'dst'), dstWs = join(dstHome, 'work space');
    const srcAt = rel => join(s.ws, rel), dstAt = rel => join(dstWs, rel);
    let n = 0;
    const mkPack = () => { const f = join(ctx.dir, 'out', 'p' + (++n) + '.json.gz'); const r = ctx.kit(['pack', '--out', f], { home: s.home }); ctx.ok(r.status === 0, 'pack exit ' + r.status + ': ' + r.out.slice(0, 200)); return f; };
    const apply = (f, extra = []) => ctx.kit(['apply-pack', '--file', f, '--workspace', dstWs, ...extra], { home: dstHome });
    const resolve = (rel, extra) => ctx.kit(['apply-pack', '--workspace', dstWs, '--resolve', rel, ...extra], { home: dstHome });
    const rd = p => readFileSync(p, 'utf8');
    const conflictsDir = () => { const d = join(dstHome, '.omnikom-kit', 'conflicts'); return existsSync(d) ? readdirSync(d).sort() : []; };

    let r = apply(mkPack());
    ctx.ok(r.status === 0, 'P1 apply: exit ' + r.status + ' ' + r.out.slice(0, 300));
    const readme0 = rd(dstAt(X)), pos0 = rd(dstAt(POS));

    // P2 changes y only; x was changed locally -> y taken, x kept
    writeFileSync(dstAt(X), 'local x\n');
    writeFileSync(srcAt(Y), 'boot two\n');
    r = apply(mkPack());
    ctx.ok(r.status === 0, 'P2 apply: exit ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.eq(rd(dstAt(Y)), 'boot two\n', 'y taken');
    ctx.eq(rd(dstAt(X)), 'local x\n', 'x kept');

    // P3 changes x too -> conflict, x untouched
    writeFileSync(srcAt(X), 'theirs x\n');
    const p3 = mkPack();
    r = apply(p3);
    ctx.ok(r.status === 4 && r.out.includes(X), 'P3 apply: exit ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.eq(rd(dstAt(X)), 'local x\n', 'conflicting file untouched');
    const cd = conflictsDir(); ctx.eq(cd.length, 1, 'one conflict stamp dir');
    const cbase = join(dstHome, '.omnikom-kit', 'conflicts', cd[0], ...X.split('/'));
    ctx.eq([rd(cbase + '.ours'), rd(cbase + '.theirs'), rd(cbase + '.base-sha').trim()], ['local x\n', 'theirs x\n', sha256(Buffer.from(readme0))], 'conflict files');
    // a second apply while the conflict is open: the first conflict files and the local file stay as they are
    writeFileSync(dstAt(X), 'local x2\n');
    r = apply(p3);
    ctx.ok(r.status === 4, 'P3 again during the open conflict: exit ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.eq([rd(cbase + '.ours'), rd(cbase + '.theirs')], ['local x\n', 'theirs x\n'], 'first conflict files unchanged by the second apply');
    ctx.eq(rd(dstAt(X)), 'local x2\n', 'local file untouched by the second apply');
    r = resolve(X, ['--take', 'ours']);
    ctx.ok(r.status === 0, 'resolve ours: exit ' + r.status + ' ' + r.out.slice(0, 200));
    ctx.eq(rd(dstAt(X)), 'local x2\n', 'take ours keeps the file');
    r = apply(p3);
    ctx.ok(r.status === 0 && /already applied/.test(r.out), 'P3 after the last resolve: exit ' + r.status + ' ' + r.out.slice(0, 200));

    // a local delete: a pack that leaves the file unchanged keeps it deleted; a pack that changes it is a conflict
    unlinkSync(dstAt(Y)); writeFileSync(srcAt('CLAUDE.md'), 'claude two\n');
    r = apply(mkPack());
    ctx.ok(r.status === 0, 'local delete, pack unchanged: exit ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.ok(!existsSync(dstAt(Y)), 'a local delete was undone by a pack that did not change the file');
    ctx.eq(rd(dstAt('CLAUDE.md')), 'claude two\n', 'the other change taken');
    writeFileSync(srcAt(Y), 'boot three\n');
    r = apply(mkPack());
    ctx.ok(r.status === 4 && r.out.includes(Y), 'local delete, pack changed: exit ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.ok(!existsSync(dstAt(Y)), 'the conflict wrote over a local delete');
    r = resolve(Y, ['--take', 'theirs']);
    ctx.ok(r.status === 0, 'resolve theirs after a local delete: exit ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.eq(rd(dstAt(Y)), 'boot three\n', 'take theirs writes the file again');

    // POSITION: one a byte prefix of the other -> the longer is taken
    writeFileSync(dstAt(POS), pos0 + 'L1\n');
    writeFileSync(srcAt(POS), pos0 + 'L1\nL2\n');
    r = apply(mkPack());
    ctx.ok(r.status === 0, 'POSITION prefix: exit ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.eq(rd(dstAt(POS)), pos0 + 'L1\nL2\n', 'the longer POSITION taken');
    // and the local one longer: kept
    writeFileSync(dstAt(POS), pos0 + 'L1\nL2\nL3\n');

    writeFileSync(srcAt(POS), pos0 + 'L1\n');
    r = apply(mkPack());
    ctx.ok(r.status === 0, 'POSITION local longer: exit ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.eq(rd(dstAt(POS)), pos0 + 'L1\nL2\nL3\n', 'the longer local POSITION kept');

    // rotated POSITION on the other side: no prefix -> conflict; then take theirs + append ours' tail
    const ours = rd(dstAt(POS)); writeFileSync(dstAt(POS), ours + 'dst new\n');
    writeFileSync(srcAt(POS), pos0 + 'KIT-ROTATED t: moved\nsrc new\n');
    r = apply(mkPack());
    ctx.ok(r.status === 4 && r.out.includes(POS), 'rotated POSITION: exit ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.eq(rd(dstAt(POS)), ours + 'dst new\n', 'POSITION untouched by the conflict');
    r = resolve(POS, ['--take', 'theirs', '--append-ours-tail']);
    ctx.ok(r.status === 0, 'resolve theirs + tail: exit ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.eq(rd(dstAt(POS)), pos0 + 'KIT-ROTATED t: moved\nsrc new\n' + 'L1\nL2\nL3\ndst new\n', 'theirs + ours new lines');
  } },

  // T-V2: a device that publishes while a conflict is open keeps that file's old base, so applying the other pack again is still a conflict
  { id: 'T-V2', needs: ['git', 'gitleaks'], async run(ctx) {
    const a = makeSource(ctx.dir, 'a'), b = makeSource(ctx.dir, 'b'), gh = ghStub(ctx.dir); mkdirSync(join(ctx.dir, 'drive'));
    const mk = JSON.parse(readFileSync(a.machineFile, 'utf8')); mk.kitDevice = 'KITA-a'; writeFileSync(a.machineFile, JSON.stringify(mk) + '\n');
    const pub = () => ctx.kit(['pack', '--out', join(ctx.dir, 'out', 'a.json.gz'), '--publish'], { home: a.home, path: gh.dir });
    let r = pub(); ctx.ok(r.status === 0, 'A publish: exit ' + r.status + ' ' + r.out.slice(0, 200));
    writeFileSync(join(a.ws, X), 'ours x\n'); writeFileSync(join(b.ws, X), 'theirs x\n');
    const pb = join(ctx.dir, 'out', 'b.json.gz'); r = ctx.kit(['pack', '--out', pb], { home: b.home }); ctx.ok(r.status === 0, 'B pack: exit ' + r.status);
    const apply = () => ctx.kit(['apply-pack', '--file', pb, '--workspace', a.ws], { home: a.home });
    r = apply(); ctx.ok(r.status === 4 && r.out.includes(X), 'A applies B: exit ' + r.status + ' ' + r.out.slice(0, 300));
    r = pub(); ctx.ok(r.status === 0, 'A publishes during the conflict: exit ' + r.status + ' ' + r.out.slice(0, 200));
    r = apply();
    ctx.ok(r.status === 4, 'A applies B again: exit ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.eq(readFileSync(join(a.ws, X), 'utf8'), 'ours x\n', 'the local edit after A applies B again');
  } },
];
