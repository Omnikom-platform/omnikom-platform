// T-M6: kit memory dupes (near-duplicate note pairs by an injected embedder; rows added to the cleanup list, nothing moved or deleted).
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { put } from './lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const MEM = join(HERE, '..', 'memory.mjs');
const note = (name, vec, body = '') => '---\nname: ' + name + '\ndescription: VEC:' + vec + ' about ' + name + '\nmetadata:\n  type: user\n---\n\n' + body + '\n';
// fixed vectors: a and b have cosine 0.95, c is orthogonal to a
const VECS = { a: [1, 0], b: [0.95, Math.sqrt(1 - 0.95 * 0.95)], c: [0, 1] };
const fake = calls => async texts => { calls.push(...texts); return texts.map(t => VECS[/VEC:(\w)/.exec(t)[1]]); };
const rowsOf = p => existsSync(p) ? readFileSync(p, 'utf8').split('\n').filter(l => /\| dupes \|\s*$/.test(l)) : [];

export const tests = [
  { id: 'T-M6', async run(ctx) {
    const { runMemory } = await import(pathToFileURL(MEM).href);
    const d = join(ctx.dir, 'mem'), list = join(ctx.dir, 'cleanup.md');
    put(join(d, 'MEMORY.md'), '- [A](a.md) a\n');
    put(join(d, 'a.md'), note('alpha', 'a', 'x'.repeat(500) + 'TAIL')); put(join(d, 'b.md'), note('beta', 'b')); put(join(d, 'c.md'), note('gamma', 'c'));
    const before = readdirSync(d).sort().join();
    const env = { HOME: ctx.dir, USERPROFILE: ctx.dir };
    const run = async (args, calls = []) => { const out = []; const code = await runMemory(['dupes', '--dir', d, '--list', list, ...args], env, l => out.push(l), { embed: fake(calls) }); return { code, out: out.join('\n') }; };
    // near pair at the default 0.92: one pair, one row; the far note is in none
    const seen = [];
    let r = await run([], seen);
    const ta = seen.find(t => t.includes('VEC:a')) || '';
    ctx.ok(ta.startsWith('alpha. VEC:a about alpha. ') && ta.includes('x'.repeat(500)) && !ta.includes('TAIL'), 'embedded text = name + description + first 500 chars of the body: ' + ta.slice(0, 80) + '...' + ta.slice(-20));
    ctx.eq(r.code, 0, 'exit: ' + r.out);
    ctx.ok(/a\.md ~ b\.md.*0\.95/.test(r.out), 'near pair printed: ' + r.out);
    ctx.ok(!/c\.md ~|~ c\.md/.test(r.out), 'far note in no pair: ' + r.out);
    ctx.eq(rowsOf(list).length, 1, 'one row: ' + readFileSync(list, 'utf8'));
    ctx.ok(/a\.md ~ b\.md/.test(rowsOf(list)[0]), 'row names the pair');
    r = await run([]);
    ctx.eq(rowsOf(list).length, 1, 'a second run adds no duplicate row');
    ctx.eq(readdirSync(d).sort().join(), before, 'nothing moved or deleted');
    // threshold: the flag, line 1 of the list, then the default
    writeFileSync(list, '');
    r = await run(['--threshold', '0.96']);
    ctx.ok(!/a\.md ~ b\.md/.test(r.out) && rowsOf(list).length === 0, 'cosine 0.95 under 0.96: no pair: ' + r.out);
    writeFileSync(list, 'dupes threshold: 0.96 (S23 2026-12-20)\n');
    r = await run([]);
    ctx.eq(rowsOf(list).length, 0, 'line 1 sets the threshold 0.96');
    r = await run(['--threshold', '0.9']);
    ctx.eq(rowsOf(list).length, 1, 'the flag outranks line 1');
    ctx.ok(readFileSync(list, 'utf8').startsWith('dupes threshold: 0.96 (S23 2026-12-20)\n'), 'rows are added below what the list held: ' + readFileSync(list, 'utf8'));
    // the edge: cosine equal to the threshold is a pair (>=)
    writeFileSync(list, '');
    r = await run(['--threshold', '0.95']);
    ctx.ok(/a\.md ~ b\.md/.test(r.out) && rowsOf(list).length === 1, 'cosine 0.95 at threshold 0.95 is a pair: ' + r.out);
    // --new: only notes changed since the last run take part
    writeFileSync(list, '');
    let calls = [];
    put(join(ctx.dir, '.claude', 'state', 'memory-dupes.json'), '{}\n'); // no earlier run known: every note is new
    r = await run(['--new'], calls);
    ctx.eq(rowsOf(list).length, 1, 'first --new run: every note is new: ' + r.out);
    writeFileSync(list, '');
    r = await run(['--new'], calls);
    ctx.eq(rowsOf(list).length, 0, 'nothing changed: no pair: ' + r.out);
    put(join(d, 'b.md'), note('beta', 'b', 'edited'));
    r = await run(['--new'], calls);
    ctx.eq(rowsOf(list).length, 1, 'b changed: its pair with a is back: ' + r.out);
    // no transformers in the fixture HOME: exit 3 with the unblock line
    const k = ctx.kit(['memory', 'dupes', '--dir', d, '--list', list]);
    ctx.eq(k.status, 3, 'no embedder exit: ' + k.out);
    ctx.ok(k.out.includes('unblocks: bootstrap B7c (npm ci)'), 'unblock line: ' + k.out);
  } },
];
