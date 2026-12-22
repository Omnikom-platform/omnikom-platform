// Watched-fail for tools/register: a COPY of the folder with ONE rule broken, test/run.mjs against it, must go red on a named check.
//   node tools/register/test/mutate.mjs             exit 0 = every mutant caught
//   node tools/register/test/mutate.mjs --targets   only count that every target text is found once; no mutation
import { readFileSync, writeFileSync, mkdtempSync, cpSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOLS = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MUTANTS = [
  ["an untracked path passes", "check.mjs", "if (!files.length) fault(", "if (false) fault("],
  ["* crosses folders", "check.mjs", "if (t === '*') return '[^/]*';", "if (t === '*') return '.*';"],
  ["{a,b} is read as text", "check.mjs", "if (t.length > 1) return '(?:'", "if (t.length > 99) return '(?:'"],
  ["a file in two parts passes", "check.mjs", "else if (first.i !== i) fault(", "else if (false) fault("],
  ["a repeated id passes", "check.mjs", "if (seen.has(p.id)) fault(", "if (false) fault("],
  ["a badly formed id passes", "check.mjs", "!ID_RE.test(p.id)) fault(", "false) fault("],
  ["an unknown stage, state or verdict passes", "check.mjs", "!known.includes(p[k])) fault(", "false) fault("],
  ["merge needs no target", "check.mjs", "(p.mergeInto === p.id || !ids.has(p.mergeInto))", "false"],
  ["a merge into itself passes", "check.mjs", "p.mergeInto === p.id || ", ""],
  ["an unknown feature id passes", "check.mjs", "if (!features.has(f)) fault(", "if (false) fault("],
  ["a missing text field passes", "check.mjs", "p[k].trim() === '') fault(", "false) fault("],
  ["a missing run field passes", "check.mjs", "if (p.run === undefined) fault(", "if (false) fault("],
  ["a missing list field passes", "check.mjs", "if (!Array.isArray(p[k])) fault(", "if (false) fault("],
  ["a private path passes", "check.mjs", "if (!PRIVATE_RE.test(v)) continue;", "continue;"],
  ["an https address is read as a drive", "check.mjs", "(?<![A-Za-z0-9])[A-Za-z]:", "[A-Za-z]:"],
  ["a missing register passes", "check.mjs", "{ return { faults: [`REGISTER: ${FILE} cannot be read: ${e.code || e.message}`], notes }; }", "{ return { faults: [], notes, parts: 0 }; }"],
  ["a loose file is a fault", "check.mjs", "if (loose.length) notes.push(", "if (loose.length) faults.push("],
  ["all loose names are listed", "check.mjs", "loose.slice(0, 10)", "loose"],
  ["a fault exits 0", "check.mjs", "process.exitCode = faults.length ? 1 : 0;", "process.exitCode = 0;"],
  ["an unknown flag of the check is accepted", "check.mjs", "process.exit(2); }", "}"],
  ["a part is left off the page", "page.mjs", "parts.filter(p => p.stage === stage);", "parts.filter(p => p.stage === stage).slice(0, 0);"],
  ["the stages follow the file order", "page.mjs", "new Set([...STAGES, ...parts.map(p => p.stage)])", "new Set(parts.map(p => p.stage).reverse())"],
  ["the never-ran list is empty", "page.mjs", "p.state === 'never-ran'", "false"],
  ["the other names are not shown", "page.mjs", "(p.aka.length ?", "(false ?"],
  ["a bar in a cell breaks the table", "page.mjs", ".replace(/\\|/g, '\\\\|')", ""],
  ["the last change is not from git", "page.mjs", ".sort().pop() || '-'", ".sort().pop() && '-'"],
  ["the work columns show without --work", "page.mjs", "...(work ? ['Open and running work', 'Last proven run'] : [])", "'Open and running work', 'Last proven run'"],
  ["finished work is shown", "page.mjs", "x.status === 'open' || x.status === 'running'", "x.status !== 'dropped'"],
  ["the last proven run is left out", "page.mjs", "w.lastRun ?", "false ?"],
];
const args = process.argv.slice(2);
if (args.length && args.join(' ') !== '--targets') { console.log('unknown flag ' + args.join(' ') + ' (flags: --targets)'); process.exit(2); }
let survived = 0, missing = 0;
for (const [name, file, find, repl] of MUTANTS) {
  const t = readFileSync(join(TOOLS, file), 'utf8');
  const n = t.split(find).length - 1;
  if (n !== 1) { missing++; console.log(`MISSING  ${name} (target text found ${n} times in ${file})`); continue; }
  if (args.length) continue;
  const dir = mkdtempSync(join(tmpdir(), 'omnikom-register-mut-'));
  try {
    cpSync(TOOLS, dir, { recursive: true });
    writeFileSync(join(dir, file), t.split(find).join(repl), 'utf8');
    const r = spawnSync(process.execPath, [join(dir, 'test', 'run.mjs')], { encoding: 'utf8', timeout: 180000, env: { ...process.env, OMNIKOM_REGISTER_TOOLS: dir } });
    const red = (r.stdout || '').match(/^FAIL .*$/gm) || [];
    // a crash or a timeout with no FAIL line is not a catch
    const caught = r.status !== 0 && red.length > 0;
    if (!caught) survived++;
    console.log(`${caught ? 'caught  ' : 'SURVIVED'} ${name}${caught ? ` (${red.length} red: ${red[0].slice(5, 80)})` : ` (exit ${r.status})`}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
console.log(args.length ? `\nregister mutant targets: ${MUTANTS.length - missing} found once, ${missing} target text missing (of ${MUTANTS.length})` : `\nregister mutants: ${MUTANTS.length - survived - missing} caught, ${survived} survived, ${missing} target missing (of ${MUTANTS.length})`);
process.exit(survived || missing ? 1 : 0);
