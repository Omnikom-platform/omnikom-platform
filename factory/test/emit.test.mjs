// EMIT: the factory writes one self-enclosed generator per client (job EMIT, requirements R1 to R6 of its brief).
// Needs SIGNAL_PACK (the client pack, read only) and the proof env of the kit's same-as-source test (SIGNAL_CONTRACTS_DIR, the older
// contracts export this pack validates against; SIGNAL_WORK, where this test writes). Without SIGNAL_PACK every test reports SKIPPED, never passed.
// Every build goes to a fresh folder under SIGNAL_WORK (default: the system temp folder); nothing in the repo is written.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REPO, scanEnclosure, checkGeneratorPaths } from '../lib/emit.mjs';
import { textFiles, wordRe, rel as relTo, lineOf } from '../kits/signal/lib/client-scan.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EMIT = path.join(HERE, '..', 'emit.mjs');
const TRACE = path.join(HERE, 'emit-fs-trace.mjs');
const PACK = process.env.SIGNAL_PACK;
const skip = PACK ? false : 'SKIPPED: set SIGNAL_PACK (and SIGNAL_CONTRACTS_DIR, SIGNAL_WORK)';
const WORK = path.join(process.env.SIGNAL_WORK || os.tmpdir(), 'emit-test');
fs.mkdirSync(WORK, { recursive: true });
const DATE = '2026-11-02';   // not today: the stamp date, not the clock, must date the build
const OWN = { name: 'own-teal', palette: { brand: '#0e7c86', ground: 'paper' }, type: 'hanken-grotesk', shape: 'pebble', depth: 'hairline-drop', density: 'comfortable' };   // the facets of recipe forest-lime
const fresh = (tag) => fs.mkdtempSync(path.join(WORK, tag + '-'));
const run = (args, o = {}) => spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 1 << 26, timeout: 900000, ...o });
const say = (r) => (r.stdout + r.stderr).slice(-1800);
const git = (...a) => spawnSync('git', ['-C', REPO, ...a], { encoding: 'utf8', timeout: 60000 }).stdout.trim();
const lookFile = (name, obj) => { const f = path.join(fresh('look'), name + '.json'); fs.writeFileSync(f, JSON.stringify(obj)); return f; };
const emitArgs = (out, extra = []) => [EMIT, '--kit', 'signal', '--pack', PACK, '--out', out, '--date', DATE, ...extra];
function emit(tag, extra = []) { const out = path.join(fresh(tag), 'gen'); const r = run(emitArgs(out, extra)); assert.equal(r.status, 0, 'emit stopped:\n' + say(r)); return out; }
function buildGen(gen, o = {}) { const out = path.join(fresh('site'), 'dist'); const r = run([path.join(gen, 'build.mjs'), '--out', out, ...(o.args || [])], { cwd: o.cwd, env: o.env }); return { r, out }; }
const listing = (dir) => { const out = []; (function walk(d) { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) walk(p); else out.push(path.relative(dir, p).split(path.sep).join('/')); } })(dir); return out.sort(); };
function same(a, b) {   // what diff -r reports: files in one only, files whose bytes differ
  const A = listing(a), B = listing(b), SA = new Set(A), SB = new Set(B), problems = [];
  for (const f of A) if (!SB.has(f)) problems.push('only in the factory build: ' + f);
  for (const f of B) if (!SA.has(f)) problems.push('only in the generator build: ' + f);
  for (const f of A) if (SB.has(f) && !fs.readFileSync(path.join(a, f)).equals(fs.readFileSync(path.join(b, f)))) problems.push('bytes differ: ' + f);
  return { files: A.length, problems };
}
const gen = {};   // generators shared by the tests below

// ---------------------------------------------------------------- R1
test('R1 emit writes the generator folder: kit code, looks, contracts, pack, GENERATOR.md, generator.json', { skip }, () => {
  gen.none = emit('none');
  for (const f of ['build.mjs', 'check.mjs', 'stamp.mjs', 'GENERATOR.md', 'generator.json', 'pack/pack.json', 'pack/rows.json', 'factory/kits/signal/build.mjs', 'factory/kits/signal/PACK.md', 'factory/kits/signal/lib/look.mjs', 'factory/looks/recipes.json', 'factory/looks/lib/look.mjs', 'contracts/validate.mjs', 'contracts/place.mjs'])
    assert.ok(fs.existsSync(path.join(gen.none, f)), f + ' is missing');
  for (const f of ['factory/kits/signal/test', 'factory/kits/signal/packs']) assert.ok(!fs.existsSync(path.join(gen.none, f)), f + ' must not be shipped');
  const st = JSON.parse(fs.readFileSync(path.join(gen.none, 'generator.json'), 'utf8'));
  assert.equal(st.kit, 'signal');
  assert.equal(st.factoryCommit, git('rev-parse', 'HEAD'));
  assert.equal(st.date, DATE);
  assert.equal(st.look, null, 'no look given and none in the pack: v4, stamped as null');
  // the pack is the client's, byte for byte (no look given)
  assert.ok(fs.readFileSync(path.join(PACK, 'pack.json')).equals(fs.readFileSync(path.join(gen.none, 'pack/pack.json'))));
});

test('R1 the stamp date is today when --date is not given; the look goes into the emitted pack, the stamp names it', { skip }, () => {
  const out = path.join(fresh('today'), 'gen');
  const r = run([EMIT, '--kit', 'signal', '--pack', PACK, '--out', out, '--recipe', 'brass-paper']);
  assert.equal(r.status, 0, say(r));
  const st = JSON.parse(fs.readFileSync(path.join(out, 'generator.json'), 'utf8'));
  assert.equal(st.date, new Date().toISOString().slice(0, 10));
  assert.deepEqual(st.look, { recipe: 'brass-paper' });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'pack/pack.json'), 'utf8')).look, { recipe: 'brass-paper' });
  assert.equal(JSON.parse(fs.readFileSync(path.join(PACK, 'pack.json'), 'utf8')).look, undefined, 'the client pack itself is not touched');
});

test('R1 in the emitted folder, node build.mjs --out <dir> with no other flag builds the site', { skip }, () => {
  const { r, out } = buildGen(gen.none);
  assert.equal(r.status, 0, 'the build stopped:\n' + say(r));
  assert.ok(fs.existsSync(path.join(out, 'index.html')) && fs.existsSync(path.join(out, 'sitemap.xml')));
  assert.ok(listing(out).length > 100, 'built ' + listing(out).length + ' files');
});

test('R1 --out inside the repo, inside the pack, or non-empty is refused; a bad look, an unknown kit and an unreadable pack are refused', { skip }, () => {
  const tries = [
    ['inside the repo', path.join(REPO, 'factory', 'zz-emit-refused', 'gen'), /repo/i],
    ['inside the pack', path.join(PACK, 'zz-emit-refused', 'gen'), /pack/i],
  ];
  for (const [what, out, re] of tries) {
    const r = run(emitArgs(out));
    assert.notEqual(r.status, 0, what + ' must be refused');
    assert.match(r.stderr, re, what + ': ' + r.stderr);
    assert.ok(!fs.existsSync(out) && !fs.existsSync(path.dirname(out)), what + ': nothing was written');
  }
  const full = fresh('full'); fs.writeFileSync(path.join(full, 'keep.txt'), 'x');
  const r2 = run(emitArgs(full));
  assert.notEqual(r2.status, 0); assert.match(r2.stderr, /not empty/i);
  assert.deepEqual(fs.readdirSync(full), ['keep.txt'], 'a non-empty folder is left as it was');
  const o3 = path.join(fresh('bad'), 'gen');
  for (const [args, re] of [[['--recipe', 'no-such-recipe'], /unknown recipe/i], [['--recipe', 'brass-paper', '--look', lookFile('own', OWN)], /--recipe or --look/]]) {
    const r = run(emitArgs(o3, args)); assert.notEqual(r.status, 0); assert.match(r.stderr, re, r.stderr); assert.ok(!fs.existsSync(o3), 'a refused look writes nothing');
  }
  const r4 = run([EMIT, '--kit', 'no-such-kit', '--pack', PACK, '--out', o3]); assert.notEqual(r4.status, 0); assert.match(r4.stderr, /kit/i);
  const r5 = run([EMIT, '--kit', 'signal', '--pack', path.join(WORK, 'no-such-pack'), '--out', o3]); assert.notEqual(r5.status, 0); assert.ok(!fs.existsSync(o3));
});

// ---------------------------------------------------------------- R2
test('R2 no file of the emitted generator imports a path outside its own folder (static scan)', { skip }, () => {
  assert.deepEqual(scanEnclosure(gen.none), []);
});

test('R2 watched-fail: the scan names an import that points at the repo, an absolute path and a package', { skip }, () => {
  const copy = path.join(fresh('planted'), 'gen'); fs.cpSync(gen.none, copy, { recursive: true });
  const f = path.join(copy, 'factory/kits/signal/lib/look.mjs'), t = fs.readFileSync(f, 'utf8');
  assert.ok(t.includes("'../../../looks/lib/look.mjs'"), 'the patch target exists');
  fs.writeFileSync(f, t.replace("'../../../looks/lib/look.mjs'", JSON.stringify(pathToFileURL(path.join(REPO, 'factory/looks/lib/look.mjs')).href)));
  assert.ok(scanEnclosure(copy).some((p) => /look\.mjs/.test(p) && /outside|absolute/i.test(p)), 'an import of the repo must be found: ' + scanEnclosure(copy).join(' | '));
  fs.writeFileSync(f, t.replace("'../../../looks/lib/look.mjs'", "'../../../../../looks/lib/look.mjs'"));
  assert.ok(scanEnclosure(copy).some((p) => /look\.mjs/.test(p) && /outside/i.test(p)), 'a relative import that leaves the folder must be found');
  fs.writeFileSync(f, t + "\nconst x = 'C:/somewhere/else/file.json';\nvoid x;\n");
  assert.ok(scanEnclosure(copy).some((p) => /absolute/i.test(p)), 'an absolute path in code must be found');
  fs.writeFileSync(f, "import 'left-pad';\n" + t);
  assert.ok(scanEnclosure(copy).some((p) => /left-pad/.test(p)), 'a package import must be found');
});

// the build run with every fs call recorded (test/emit-fs-trace.mjs): each path it touched must be in the folder, --out or --meta
function tracedBuild(genDir, extra = {}) {
  const log = path.join(fresh('trace'), 'fs.log');
  const out = path.join(fresh('site'), 'dist'), meta = out + '-meta';
  const env = { ...process.env, EMIT_FS_TRACE: log }; delete env.SIGNAL_PACK; delete env.SIGNAL_PACK_DIR; delete env.SIGNAL_CONTRACTS_DIR; delete env.SIGNAL_BASELINE_CLIENT; delete env.SIGNAL_BASELINE_LAUNCH;
  const r = run(['--import', pathToFileURL(TRACE).href, path.join(genDir, 'build.mjs'), '--out', out], { cwd: os.tmpdir(), env });
  const seen = fs.existsSync(log) ? [...new Set(fs.readFileSync(log, 'utf8').split('\n').filter(Boolean))] : [];
  const inside = (p, d) => { const r2 = path.relative(d, p); return r2 === '' || (!r2.startsWith('..') && !path.isAbsolute(r2)); };
  const outside = seen.map((l) => l.split('\t')[1]).filter((p) => ![genDir, out, meta].some((d) => inside(path.resolve(p), path.resolve(d))));
  return { r, out, seen, outside, ...extra };
}

test('R2 the generator moved to another place builds the site there, run from another working directory, touching nothing outside itself', { skip }, () => {
  const parent = fresh('moved'), moved = path.join(parent, 'elsewhere', 'deep', 'client-generator');
  fs.mkdirSync(path.dirname(moved), { recursive: true });
  fs.renameSync(gen.none, moved); gen.none = moved;   // moved, not copied: the old place is gone
  const t = tracedBuild(moved);
  assert.equal(t.r.status, 0, 'the build of the moved generator stopped:\n' + say(t.r));
  assert.ok(fs.existsSync(path.join(t.out, 'index.html')));
  assert.ok(t.seen.length > 300 && t.seen.some((l) => l.endsWith('pack.json')), 'the trace saw ' + t.seen.length + ' paths');
  assert.deepEqual(t.outside, [], 'paths outside the folder:\n' + t.outside.slice(0, 20).join('\n'));
});

test('R2 watched-fail: the trace names a read of a file in the repo', { skip }, () => {
  const copy = path.join(fresh('planted'), 'gen'); fs.cpSync(gen.none, copy, { recursive: true });
  const f = path.join(copy, 'factory/kits/signal/build.mjs');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace("import fs from 'node:fs';", "import fs from 'node:fs';\nfs.readFileSync(" + JSON.stringify(path.join(REPO, 'factory/looks/recipes.json')) + ');'));
  const t = tracedBuild(copy);
  assert.ok(t.outside.some((p) => /recipes\.json$/.test(p) && p.includes(path.basename(REPO))), 'the read of the repo must be reported: ' + t.outside.join(' | '));
});

// ---------------------------------------------------------------- R3
const factoryBuild = (tag, extra) => { const out = path.join(fresh(tag), 'dist'); const r = run([path.join(REPO, 'factory/kits/signal/build.mjs'), '--pack', PACK, '--out', out, '--meta', out + '-meta', '--launch-date', DATE, ...extra]); assert.equal(r.status, 0, 'the factory build stopped:\n' + say(r)); return out; };
for (const [name, emitExtra, buildExtra] of [
  ['no look', [], () => []],
  ['--recipe brass-paper', ['--recipe', 'brass-paper'], () => ['--recipe', 'brass-paper']],
  ['an own look (brand #0e7c86, ground paper, the facets of forest-lime)', ['--look', '@own'], (f) => ['--look', f]],
]) {
  test('R3 the emitted generator builds the same site as the factory: ' + name + ', byte for byte', { skip }, () => {
    const f = lookFile('own', { own: OWN });
    const g = emit('same', emitExtra.map((x) => (x === '@own' ? f : x)));
    const b = buildGen(g, { args: ['--meta', path.join(fresh('meta'), 'm')] });
    assert.equal(b.r.status, 0, 'the generator build stopped:\n' + say(b.r));
    const factory = factoryBuild('factory', buildExtra(f));
    const { files, problems } = same(factory, b.out);
    assert.ok(files > 100, 'the factory build holds ' + files + ' files');
    assert.deepEqual(problems, [], problems.length + ' difference(s) of ' + files + ' files:\n' + problems.slice(0, 20).join('\n'));
    if (name !== 'no look') { const home = fs.readFileSync(path.join(b.out, 'index.html'), 'utf8'); assert.match(home, /data-look="/, 'the look is worn'); }
  });
}

// ---------------------------------------------------------------- R4
test('R4 GENERATOR.md: one place per kind of change, the rule, the commands, then the kit\'s PACK.md; every path it names is in the folder', { skip }, () => {
  const md = fs.readFileSync(path.join(gen.none, 'GENERATOR.md'), 'utf8');
  assert.match(md, /A built page is never edited: change the generator, run the check, rebuild\./);
  for (const need of ['pack/rows.json', 'pack/pack.json', 'the key `look`', 'factory/kits/signal/build.mjs', 'factory/kits/signal/src/v4/partials', 'node check.mjs', 'node build.mjs --out', 'node stamp.mjs', 'factory/looks/recipes.json', '--launch', 'generator.json'])
    assert.ok(md.includes(need), 'GENERATOR.md does not say ' + need);
  const packMd = fs.readFileSync(path.join(gen.none, 'factory/kits/signal/PACK.md'), 'utf8');
  assert.ok(md.endsWith(packMd), 'GENERATOR.md ends with the kit\'s PACK.md, word for word');
  assert.ok(!/@@|\{\{[A-Z_]+\}\}/.test(md.slice(0, md.length - packMd.length)), 'no template placeholder is left');
  assert.deepEqual(checkGeneratorPaths(md, gen.none), []);
});

test('R4 watched-fail: the path check fails when GENERATOR.md names a path that is not in the folder', { skip }, () => {
  const md = fs.readFileSync(path.join(gen.none, 'GENERATOR.md'), 'utf8');
  assert.ok(checkGeneratorPaths(md.replace('pack/rows.json', 'pack/rows-gone.json'), gen.none).some((p) => /rows-gone\.json/.test(p)));
  assert.ok(checkGeneratorPaths(md.replace('factory/kits/signal/build.mjs', 'kit/build.mjs'), gen.none).some((p) => /kit\/build\.mjs/.test(p)));
  assert.ok(checkGeneratorPaths(md.replace('node check.mjs', 'node checkit.mjs'), gen.none).some((p) => /checkit\.mjs/.test(p)));
});

// ---------------------------------------------------------------- R5
test('R5 an edit, proven: a sentence in the pack, the look, one change in the generator code; each rebuilt; the kit untouched', { skip }, () => {
  const kitState = () => git('status', '--porcelain', '--', 'factory/kits', 'factory/looks', 'contracts') + git('diff', '--', 'factory/kits', 'factory/looks', 'contracts');   // the status and the content of every change
  const before = kitState();   // taken before the emit: a step that wrote into the kit would show
  const g = emit('edit');
  const base = buildGen(g); assert.equal(base.r.status, 0, say(base.r));
  const htmlOf = (d) => listing(d).filter((x) => /\.html$/.test(x)), baseFiles = htmlOf(base.out), page = (d, f) => fs.readFileSync(path.join(d, f), 'utf8');
  const span = (a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++; return a.length + ' -> ' + b.length + ' bytes, one changed run of ' + (a.length - i - j) + ' -> ' + (b.length - i - j) + ' bytes'; };
  const sizes = [];
  const rebuild = (what) => { const b = buildGen(g); assert.equal(b.r.status, 0, what + ': the build stopped:\n' + say(b.r)); assert.deepEqual(htmlOf(b.out), baseFiles, what + ': the same pages are built'); return b.out; };
  // 1. one sentence in the pack
  const rowsFile = path.join(g, 'pack/rows.json'), rows0 = fs.readFileSync(rowsFile, 'utf8'), rows = JSON.parse(rows0);
  const home = rows.find((r) => r.id === 'page:/'), was = home.data.sections['closing-cta'].lead, now = 'This closing sentence was changed in the pack and nowhere else.';
  assert.ok(page(base.out, 'index.html').includes(was.replace(/&/g, '&amp;')) || page(base.out, 'index.html').includes(was), 'the old sentence is on the home page');
  const oldLit = JSON.stringify(was);
  assert.equal(rows0.split(oldLit).length - 1, 1, 'the old sentence is in rows.json exactly once, so a text edit is one place');
  const rows1 = rows0.replace(oldLit, () => JSON.stringify(now));   // an edit in the text, the way a person or an AI would make it: the rest of the file is not rewritten
  fs.writeFileSync(rowsFile, rows1); sizes.push('pack/rows.json: ' + span(rows0, rows1));
  const o1 = rebuild('pack sentence');
  assert.ok(page(o1, 'index.html').includes(now) && !page(o1, 'index.html').includes(was), 'the home page shows the new sentence, not the old');
  // 2. the look
  const pj = path.join(g, 'pack/pack.json'), pj0 = fs.readFileSync(pj, 'utf8'), P = JSON.parse(pj0);
  assert.equal(P.look, undefined, 'the client pack sets no look');
  assert.equal(pj0.split('{').length > 1 && pj0.indexOf('{'), pj0.search(/\S/), 'pack.json starts with {');
  fs.writeFileSync(pj, pj0.replace('{', () => '{' + (pj0.includes('\n') ? '\n  ' : '') + '"look":' + (pj0.includes('\n') ? ' ' : '') + '{"recipe":"forest-lime"},')); sizes.push('pack/pack.json look: ' + span(pj0, fs.readFileSync(pj, 'utf8')));
  const o2 = rebuild('look');
  assert.match(page(o2, 'index.html'), /data-look="forest-lime"/); assert.doesNotMatch(page(o1, 'index.html'), /data-look=/, 'the build before had no look');
  assert.ok(page(o2, 'index.html').includes(now), 'the pack edit is still there');
  // 3. one change in the generator's own code: the home page loses its trust section
  const bf = path.join(g, 'factory/kits/signal/build.mjs'), b0 = fs.readFileSync(bf, 'utf8'), cut = "trust: () => block('trust', hctx),";
  assert.ok(b0.includes(cut), 'the patch target exists in the emitted build.mjs');
  assert.ok(page(o2, 'index.html').includes('<section id="trust"'), 'the trust section is on the home page before the change');
  fs.writeFileSync(bf, b0.replace(cut, () => "trust: () => '',")); sizes.push('factory/kits/signal/build.mjs: ' + span(b0, fs.readFileSync(bf, 'utf8')));
  const o3 = rebuild('code');
  assert.ok(!page(o3, 'index.html').includes('<section id="trust"'), 'the home page lost the trust section');
  for (const f of baseFiles.filter((x) => x !== 'index.html')) assert.equal(page(o3, f), page(o2, f), f + ' is the same as before the code change');
  assert.equal(kitState(), before, 'git status of the worktree: the kit, the looks and the contracts are untouched');
  console.log('R5 SIZES\n  ' + sizes.join('\n  '));
});

// ---------------------------------------------------------------- R6
test('R6 no client word in factory/emit*, the template, the root scripts or this test', { skip }, () => {
  const words = JSON.parse(fs.readFileSync(path.join(PACK, 'pack.json'), 'utf8')).clientWords;
  assert.ok(Array.isArray(words) && words.length > 20);
  const re = wordRe(words), hits = [];
  const files = [path.join(HERE, '..', 'emit.mjs'), path.join(HERE, '..', 'lib', 'emit.mjs'), TRACE, fileURLToPath(import.meta.url), ...textFiles(path.join(HERE, '..', 'emit'))];
  assert.ok(files.length >= 8, 'scanned ' + files.length + ' files');
  for (const f of files) { const t = fs.readFileSync(f, 'utf8'); for (const m of t.matchAll(re)) hits.push(relTo(REPO, f) + ':' + lineOf(t, m.index) + ' "' + m[0] + '"'); }
  assert.deepEqual(hits, []);
});
