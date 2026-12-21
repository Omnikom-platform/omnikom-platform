// T-I0: tools/kit/icm/red-list.mjs lists every reader of icm/ and work/NN- on a fixture git repo (the 6 reader lines of the live tree, their real text).
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { put } from './lib.mjs';

// a file whose line n is text and whose other lines are filler without a reader
const at = (lines) => { const max = Math.max(...Object.keys(lines).map(Number)); const out = []; for (let i = 1; i <= max; i++) out.push(lines[i] ?? '// filler ' + i); return out.join('\n') + '\n'; };
const git = (d, a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: d, encoding: 'utf8', timeout: 60000 });

export const tests = [
  { id: 'T-I0', needs: ['git'], async run(ctx) {
    const d = join(ctx.dir, 'fix');
    const yml = {}; for (let i = 1; i <= 160; i++) yml[i] = '# filler ' + i;
    yml[45] = '            run: node tools/icm/index.mjs --check';
    yml[158] = '        run: |';
    yml[159] = '              node tools/icm/test/run.mjs';
    yml[160] = '              node tools/icm/test/mutate.mjs';
    put(join(d, '.github', 'workflows', 'full.yml'), at(yml));
    put(join(d, 'tools', 'omnikom-cli', 'commands', 'ci.mjs'), at({ 445: "const S = ['gates: node tools/icm/index.mjs --check'];" }));
    put(join(d, 'tools', 'omnikom-cli', 'commands', 'train.mjs'), at({ 104: "    if (existsSync(join(tree, 'tools', 'icm', 'index.mjs'))) {" }));
    put(join(d, 'tools', 'omnikom-cli', 'commands', 'truth.mjs'), at({ 41: "  const script = join(ctx.repo, 'tools', 'icm', 'index.mjs');" }));
    put(join(d, 'icm', 'own.md'), 'icm/ itself is not a reader\n');
    put(join(d, 'tools', 'icm', 'own.mjs'), "// icm/ itself\n");
    for (const a of [['init', '-q'], ['add', '-A'], ['commit', '-q', '-m', 'x']]) { const r = git(d, a); ctx.ok(r.status === 0, 'git ' + a[0] + ': ' + r.stderr); }
    const out = join(ctx.dir, 'red.tsv');
    const { redList } = await import('../icm/red-list.mjs');
    const rows = redList(d);
    const key = r => r.file + ':' + r.line;
    ctx.eq(rows.map(key).sort(), ['.github/workflows/full.yml:159', '.github/workflows/full.yml:160', '.github/workflows/full.yml:45', 'tools/omnikom-cli/commands/ci.mjs:445', 'tools/omnikom-cli/commands/train.mjs:104', 'tools/omnikom-cli/commands/truth.mjs:41'].sort(), 'the 6 readers');
    const kind = Object.fromEntries(rows.map(r => [key(r), r.kind]));
    ctx.eq(kind['.github/workflows/full.yml:160'], 'ci', 'block scalar line is ci');
    ctx.eq(kind['tools/omnikom-cli/commands/ci.mjs:445'], 'cli', 'code is cli');
    // the CLI: --out writes the tsv, --ci-red marks the rows whose text holds a red command
    const redFile = join(ctx.dir, 'red-steps.txt'); put(redFile, 'node tools/icm/test/mutate.mjs\n');
    const r = spawnSync(process.execPath, [join(ctx.runner, '..', '..', 'icm', 'red-list.mjs'), '--root', d, '--out', out, '--ci-red', redFile], { encoding: 'utf8', timeout: 60000 });
    ctx.ok(r.status === 0, 'cli exit ' + r.status + ' ' + r.stderr);
    const { readFileSync } = await import('node:fs');
    const lines = readFileSync(out, 'utf8').trim().split('\n');
    ctx.eq(lines[0], 'file\tline\ttext\tkind\tci-red', 'header');
    ctx.eq(lines.length, 7, 'header + 6');
    const cell = (f, l) => lines.find(x => x.startsWith(f + '\t' + l + '\t')).split('\t')[4];
    ctx.eq(cell('.github/workflows/full.yml', 160), 'yes', 'red step marked');
    ctx.eq(cell('.github/workflows/full.yml', 159), 'no', 'other ci step not red');
    ctx.eq(cell('tools/omnikom-cli/commands/ci.mjs', 445), 'n/a', 'non-ci row');
  } },
  { id: 'T-I0b', async run(ctx) {
    // a block scalar of "- run: |" ends at a sibling key of the step; a header with a comment or an indent indicator is still a block
    const { runLines } = await import('../icm/red-list.mjs');
    const y = ['jobs:', '  a:', '    steps:', '      - run: |', '          node tools/icm/a.mjs', '        name: icm/ step', '      - run: | # one', '          node tools/icm/b.mjs', '      - name: c', '        run: >-2', '          node tools/icm/c.mjs'].join('\n');
    ctx.eq([...runLines(y)].sort((a, b) => a - b), [5, 8, 11], 'only the lines inside a run: block');
  } },
  { id: 'T-I0c', needs: ['git'], async run(ctx) {
    // a work/NN- path built by join segments is a reader (the form of contracts/examples/crm-lists/build.mjs:11 before S25b; the folder 99-never-a-folder never existed, so T-I3 finds no stale path here)
    const d = join(ctx.dir, 'fixc');
    put(join(d, 'contracts', 'examples', 'crm-lists', 'build.mjs'), at({ 11: "const SEO = join(HERE, '..', '..', '..', 'work', '99-never-a-folder');", 12: "const W = join(dir, 'work');" }));
    for (const a of [['init', '-q'], ['add', '-A'], ['commit', '-q', '-m', 'x']]) { const r = git(d, a); ctx.ok(r.status === 0, 'git ' + a[0] + ': ' + r.stderr); }
    const { redList } = await import('../icm/red-list.mjs');
    ctx.eq(redList(d).map(r => r.file + ':' + r.line + ':' + r.kind), ['contracts/examples/crm-lists/build.mjs:11:cli'], 'the segment reader only');
  } },
];
