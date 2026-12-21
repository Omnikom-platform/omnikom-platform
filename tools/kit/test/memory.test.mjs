// T-M3 (memory-lint, kit memory check, doctor memory-lint-drift) and T-M8 (kit memory snapshot / restore with robocopy; Windows only).
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { put } from './lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const LINT = join(HERE, '..', 'lib', 'memory-lint.mjs');
const sha = b => createHash('sha256').update(b).digest('hex');
const note = (name, desc, type, extra = '') => '---\nname: ' + name + '\ndescription: ' + desc + '\nmetadata:\n  type: ' + type + '\n---\n\n' + extra + '\n';
const tree = d => { const out = {}; const walk = (p, rel) => { for (const e of readdirSync(p, { withFileTypes: true })) { const r = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) walk(join(p, e.name), r); else out[r] = sha(readFileSync(join(p, e.name))); } }; walk(d, ''); return out; };

export const tests = [
  { id: 'T-M3', async run(ctx) {
    const bad = join(ctx.dir, 'bad'), good = join(ctx.dir, 'good');
    // faults: long (one 160-char line), index-lines (61 lines), index-bytes (> 8000 B), untyped, wrong type, big, near-dup
    const lines = []; for (let i = 0; i < 60; i++) lines.push('- [Note ' + i + '](n' + i + '.md) ' + 'x'.repeat(125));
    lines.push('- long ' + 'y'.repeat(160));
    put(join(bad, 'MEMORY.md'), lines.join('\n') + '\n');
    put(join(bad, 'untyped.md'), '# no front matter\n');
    put(join(bad, 'badtype.md'), note('badtype', 'a note with a wrong type', 'idea'));
    put(join(bad, 'big.md'), note('big', 'a big note about something else', 'project', 'z'.repeat(3100)));
    put(join(bad, 'dup-a.md'), note('alpha fix', 'standing rule about the alpha fix and where it lives', 'feedback'));
    put(join(bad, 'dup-b.md'), note('alpha fix', 'standing rule about the alpha fix and where it lives', 'feedback'));
    let r = ctx.kit(['memory', 'check', '--dir', bad]);
    ctx.eq(r.status, 1, 'bad fixture exit: ' + r.out.slice(0, 300));
    for (const want of ['MEMORY.md: long', 'MEMORY.md: index-lines', 'MEMORY.md: index-bytes', 'untyped.md: untyped', 'badtype.md: untyped', 'big.md: big', 'dup-b.md: near-dup'])
      ctx.ok(r.out.includes(want), 'missing "' + want + '" in: ' + r.out.slice(0, 700));
    ctx.ok(!/dup-a\.md: near-dup/.test(r.out), 'the earlier note is not the dup');
    put(join(good, 'MEMORY.md'), '- [A](a.md) first\n- [B](b.md) second\n');
    put(join(good, 'a.md'), note('first note', 'about builds and tests', 'project'));
    put(join(good, 'b.md'), note('second note', 'something entirely different', 'user'));
    r = ctx.kit(['memory', 'check', '--dir', good]);
    ctx.eq(r.status, 0, 'clean fixture exit: ' + r.out.slice(0, 300));
    // each limit exactly = clean, one over = named; untyped needs name AND description AND metadata.type; near-dup reads name+description
    const { lintMemory } = await import(pathToFileURL(LINT).href);
    const kinds = (notes, index = null) => lintMemory(notes, index).map(x => x.file + ':' + x.kind).sort();
    const idx = last => ['- ' + 'a'.repeat(148), ...Array(58).fill('- ' + 'b'.repeat(130)), '- ' + 'c'.repeat(last)].join('\n') + '\n';
    ctx.eq(Buffer.byteLength(idx(132)), 8000, 'fixture: index at 8,000 B');
    ctx.eq(kinds({}, idx(132)), [], 'index at 60 lines, 8,000 B, a 150-char line');
    ctx.eq(kinds({}, idx(133)), ['MEMORY.md:index-bytes'], 'index at 8,001 B');
    ctx.eq(kinds({}, '- ' + 'a'.repeat(149) + '\n'), ['MEMORY.md:long'], 'a 151-char line');
    ctx.eq(kinds({}, '- x\n'.repeat(61)), ['MEMORY.md:index-lines'], 'index at 61 lines');
    const sized = (n, size) => { const head = note(n, 'a note of ' + size + ' bytes', 'user', ''); return note(n, 'a note of ' + size + ' bytes', 'user', 'z'.repeat(size - Buffer.byteLength(head))); };
    ctx.eq(Buffer.byteLength(sized('s', 3000)), 3000, 'fixture: note at 3,000 B');
    ctx.eq(kinds({ 's.md': sized('s', 3000) }), [], 'note at 3,000 B');
    ctx.eq(kinds({ 's.md': sized('s', 3001) }), ['s.md:big'], 'note at 3,001 B');
    ctx.eq(kinds({ 'n.md': '---\ndescription: d\nmetadata:\n  type: user\n---\n', 'd.md': '---\nname: dd\nmetadata:\n  type: user\n---\n',
      't.md': '---\nname: tt\ndescription: e\ntype: user\n---\n', 'o.md': '---\nname: oo\ndescription: f\nother:\n  type: user\n---\n' }),
      ['d.md:untyped', 'n.md:untyped', 'o.md:untyped', 't.md:untyped'], 'no name, no description, type outside metadata');
    ctx.eq(kinds({ 'a.md': note('alpha beta', 'gamma delta epsilon', 'user'), 'b.md': note('alpha beta', 'gamma delta', 'user') }), ['b.md:near-dup'], 'Jaccard 4/5 = 0.8');
    ctx.eq(kinds({ 'a.md': note('alpha beta', 'gamma delta epsilon', 'user'), 'b.md': note('alpha beta', 'gamma delta zeta', 'user') }), [], 'Jaccard 4/6');
    ctx.eq(kinds({ 'a.md': note('alpha', 'one two three four', 'user'), 'b.md': note('alpha', 'five six seven eight', 'user') }), [], 'same name, other description');
    // doctor: memory-lint-drift
    const ws = join(ctx.dir, 'ws'); put(join(ws, 'head-of-operations', '.claude', 'POSITION.md'), '# p\n');
    const fake = join(ctx.dir, 'fake.json');
    put(fake, JSON.stringify({ versions: { node: '24.22.1', git: '2.56.1', gh: '2.92.0', gitleaks: '8.30.1', claude: '2.1.341' }, ghSignedIn: true, claudeSignedIn: true }));
    const env = { KIT_DOCTOR_FAKE: fake };
    const copy = join(ctx.dir, '.claude', 'hooks', 'lib', 'memory-lint.mjs');
    r = ctx.kit(['doctor', '--workspace', ws], { env });
    ctx.ok(!/memory-lint-drift/.test(r.out), 'copy absent: no line: ' + r.out.slice(0, 300));
    mkdirSync(dirname(copy), { recursive: true }); copyFileSync(LINT, copy);
    r = ctx.kit(['doctor', '--workspace', ws], { env });
    ctx.ok(!/memory-lint-drift/.test(r.out), 'equal copy: no line: ' + r.out.slice(0, 300));
    writeFileSync(copy, readFileSync(copy, 'utf8') + '\n');
    r = ctx.kit(['doctor', '--workspace', ws], { env });
    ctx.ok(/FAIL memory-lint-drift/.test(r.out), 'one byte more: FAIL line: ' + r.out.slice(0, 300));
    ctx.eq(r.status, 1, 'drift exit');
  } },

  { id: 'T-M8', async run(ctx) {
    if (process.platform !== 'win32') { console.log('SKIP windows-only T-M8 (robocopy)'); return; }
    const live = join(ctx.dir, 'live', 'memory'), extra = join(ctx.dir, 'live', 'f.md');
    put(join(live, 'MEMORY.md'), '- one\n'); put(join(live, 'a.md'), note('a', 'first', 'user')); put(join(live, 'sub', 'b.md'), 'bee\n'); put(extra, 'solo\n');
    const before = tree(live), beforeF = sha(readFileSync(extra));
    let r = ctx.kit(['memory', 'snapshot', '--dir', live, '--file', extra]);
    ctx.eq(r.status, 0, 'snapshot exit: ' + r.out.slice(0, 400));
    const snap = (/^snapshot: (.+)$/m.exec(r.out) || [])[1];
    ctx.ok(snap && existsSync(join(snap, 'sha256.tsv')), 'snapshot line and tsv: ' + r.out.slice(0, 300));
    // change one, add one
    writeFileSync(join(live, 'a.md'), 'changed\n'); put(join(live, 'added.md'), 'new\n'); writeFileSync(extra, 'changed too\n');
    r = ctx.kit(['memory', 'restore', '--snapshot', snap]);
    ctx.eq(r.status, 0, 'restore exit: ' + r.out.slice(0, 500));
    ctx.eq(tree(live), before, 'every sha equal after restore');
    ctx.eq(sha(readFileSync(extra)), beforeF, 'the file is back');
    ctx.ok(/^removed: d0\/added\.md\r?$/m.test(r.out), 'removed line, rel as in sha256.tsv: ' + r.out.slice(0, 500));
    const pre = (/^pre-restore: (.+)$/m.exec(r.out) || [])[1];
    ctx.ok(pre && JSON.stringify(tree(pre)).includes('added.md'), 'the added file is kept in pre-restore: ' + pre);
    // --into: live untouched
    writeFileSync(join(live, 'a.md'), 'live edit\n'); const liveNow = tree(live);
    const root = join(ctx.dir, 'into');
    r = ctx.kit(['memory', 'restore', '--snapshot', snap, '--into', root]);
    ctx.eq(r.status, 0, 'into exit: ' + r.out.slice(0, 500));
    ctx.eq(tree(live), liveNow, 'live dir untouched by --into');
    const t = tree(root); ctx.ok(Object.values(t).length >= 4, 'into root holds the snapshot: ' + JSON.stringify(t));
    for (const [k, v] of Object.entries(before)) ctx.ok(Object.values(t).includes(v), 'sha of ' + k + ' present under --into');
    ctx.eq(tree(join(root, 'd0')), before, 'the dir restored into <root>\\d0');
    ctx.eq(sha(readFileSync(join(root, 'f0', 'f.md'))), beforeF, 'the file restored into <root>\\f0');
  } },
];
