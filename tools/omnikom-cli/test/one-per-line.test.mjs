// Tests for test/one-per-line.mjs: the transform that puts each suite call of run.mjs and each registry engine on its own line, and run.mjs --only.
// A suite of test/run.mjs (name: one-per-line.test), and a door of its own:
//   node tools/omnikom-cli/test/one-per-line.test.mjs      exit 0 = every check passed, 1 at the first FAIL
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

// the code under test is read from the test folder of CLI_ROOT (test/mutate.mjs runs this suite against a broken COPY of the CLI)
export async function onePerLineTests({ check, CLI_ROOT }) {
  const TEST_DIR = join(CLI_ROOT, 'test');
  const SCRIPT = join(TEST_DIR, 'one-per-line.mjs');
  const RUN = join(TEST_DIR, 'run.mjs');
  const { splitRun, splitRegistry, checkRunText, checkRegistryText } = await import(pathToFileURL(SCRIPT).href);
  const node = (args, opts = {}) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 180000, ...opts });

  const HEAD = 'const x = 1;\n';
  const TAIL = 'if (!onlyUnit) await database();\n';
  const ONE = HEAD + 'if (!onlyDb) { await a({ check }); await b(); await c(); }\n' + TAIL;
  const SPLIT = HEAD + 'if (!onlyDb) {\n  await a({ check });\n  await b();\n  await c();\n}\n' + TAIL;

  // the run.mjs block
  check('run: the one-line block splits into one call per line, in the same order', splitRun(ONE) === SPLIT, JSON.stringify(splitRun(ONE)));
  check('run: a second run changes nothing', splitRun(SPLIT) === SPLIT);
  const ADDED = HEAD + 'if (!onlyDb) { await a({ check }); await b(); await NEW({ check }); await c(); }\n' + TAIL;
  check('run: a call added on the old long line goes on its own line, in place', splitRun(ADDED) === HEAD + 'if (!onlyDb) {\n  await a({ check });\n  await b();\n  await NEW({ check });\n  await c();\n}\n' + TAIL);
  const ADDED2 = SPLIT.replace('  await b();\n', '  await b(); await NEW();\n');
  check('run: a call added beside a split line is put on its own line', splitRun(ADDED2) === SPLIT.replace('  await b();\n', '  await b();\n  await NEW();\n'));
  check('run: a semicolon inside parentheses or braces does not split', splitRun(HEAD + 'if (!onlyDb) { await a({ x: f(1; 2); y: 3 }); await b(); }\n').includes('  await a({ x: f(1; 2); y: 3 });\n  await b();\n'));
  check('run: a semicolon inside a string does not split', splitRun(HEAD + "if (!onlyDb) { await a('x;y'); await b(); }\n").includes("  await a('x;y');\n"));
  check('run: --check names the line with two calls', JSON.stringify(checkRunText(ONE)) === JSON.stringify([{ line: 2, problem: 'run.mjs:2 has 3 calls on one line' }]), JSON.stringify(checkRunText(ONE)));
  check('run: --check is clean on the split form', checkRunText(SPLIT).length === 0);

  // the MODULES table of run.mjs (the form since the --modules table): entries end in a comma
  const TONE = HEAD + 'const MODULES = {\n  a: () => a({ check }), b: () => b({ x: f(1, 2) }), c: () => c(),\n};\n' + TAIL;
  const TSPLIT = HEAD + 'const MODULES = {\n  a: () => a({ check }),\n  b: () => b({ x: f(1, 2) }),\n  c: () => c(),\n};\n' + TAIL;
  check('run: the MODULES table splits into one entry per line, a comma inside parentheses does not split', splitRun(TONE) === TSPLIT, JSON.stringify(splitRun(TONE)));
  check('run: the MODULES table, a second run changes nothing', splitRun(TSPLIT) === TSPLIT);
  check('run: --check names the MODULES line with three entries', JSON.stringify(checkRunText(TONE)) === JSON.stringify([{ line: 3, problem: 'run.mjs:3 has 3 calls on one line' }]), JSON.stringify(checkRunText(TONE)));
  check('run: --check is clean on the split MODULES table', checkRunText(TSPLIT).length === 0);

  // the registry engines
  const REG = '{ "schema": 1,\n  "note": "n; (x)",\n  "engines": ["b", "a","c"],\n  "commands": {\n    "q": { "script": "s" }\n  }\n}\n';
  const REGOUT = splitRegistry(REG);
  check('registry: the engines become one sorted name per line', REGOUT === '{ "schema": 1,\n  "note": "n; (x)",\n  "engines": [\n    "a",\n    "b",\n    "c"\n  ],\n  "commands": {\n    "q": { "script": "s" }\n  }\n}\n', JSON.stringify(REGOUT));
  check('registry: the JSON is equal before and after, apart from the order', JSON.stringify(JSON.parse(REGOUT).commands) === JSON.stringify(JSON.parse(REG).commands) && JSON.stringify(JSON.parse(REGOUT).engines) === '["a","b","c"]');
  check('registry: the rest of the file is byte for byte the same', REGOUT.split('"engines"')[0] === REG.split('"engines"')[0] && REGOUT.slice(REGOUT.indexOf('  "commands"')) === REG.slice(REG.indexOf('  "commands"')));
  check('registry: a second run changes nothing', splitRegistry(REGOUT) === REGOUT);
  check('registry: --check names the engines line', checkRegistryText(REG).length === 1 && /^registry.json:3 /.test(checkRegistryText(REG)[0].problem), JSON.stringify(checkRegistryText(REG)));
  check('registry: --check is clean on the split form', checkRegistryText(REGOUT).length === 0);

  // the script, as a child, over fixture files
  const dir = mkdtempSync(join(tmpdir(), 'opl-'));
  try {
    const runF = join(dir, 'run.mjs'), regF = join(dir, 'registry.json');
    writeFileSync(runF, ONE); writeFileSync(regF, REG);
    const args = ['--run', runF, '--registry', regF];
    const c1 = node([SCRIPT, '--check', ...args]);
    check('script: --check exits 1 on a file with two calls on one line and names the line', c1.status === 1 && /run\.mjs:2/.test(c1.stdout + c1.stderr), c1.status + ' ' + c1.stdout + c1.stderr);
    check('script: --check does not write', readFileSync(runF, 'utf8') === ONE && readFileSync(regF, 'utf8') === REG);
    const w1 = node([SCRIPT, ...args]);
    check('script: the first run writes both files', w1.status === 0 && readFileSync(runF, 'utf8') === SPLIT && readFileSync(regF, 'utf8') === REGOUT, w1.status + ' ' + w1.stdout + w1.stderr);
    const w2 = node([SCRIPT, ...args]);
    check('script: the second run says no change', w2.status === 0 && /no change/.test(w2.stdout), w2.stdout);
    const c2 = node([SCRIPT, '--check', ...args]);
    check('script: --check exits 0 on the split files', c2.status === 0, c2.stdout + c2.stderr);
  } finally { rmSync(dir, { recursive: true, force: true }); }

  // run.mjs --only
  const l1 = node([RUN, '--only', 'registry', '--list']);
  check('run --only registry --list names that one suite and runs nothing', l1.status === 0 && l1.stdout.trim() === 'registry', l1.status + ' ' + l1.stdout.slice(0, 200));
  const l2 = node([RUN, '--only', 'no-such-file']);
  check('run --only with an unknown name exits 2 and runs no check', l2.status === 2 && !/checks passed|^ok /m.test(l2.stdout), l2.status + ' ' + l2.stdout.slice(0, 200));
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  let total = 0;
  const check = (name, ok, detail = '') => {
    total++;
    if (ok) { console.log('ok   ' + name); return; }
    console.log('FAIL ' + name + (detail ? ' :: ' + detail : ''));
    process.exit(1);
  };
  await onePerLineTests({ check, CLI_ROOT: dirname(HERE) });
  console.log('\nOK: ' + total + ' of ' + total + ' checks passed');
}
