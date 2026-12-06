// Proves the question sheet's partner-module and logo refusals (questions-pdf.mjs), without network and without a browser.
// Usage: node test-questions-pdf.mjs               the checks, on this folder
//        node test-questions-pdf.mjs --mutants     each seeded fault on a scratch copy outside the repo: the checks must go red
//        node test-questions-pdf.mjs --dir <folder> the checks on another copy of this folder (used by --mutants)
// Every case starts the real script as a child; every refusal happens before anything is rendered. All names here are invented.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const DIR = argv.includes('--dir') ? path.resolve(argv[argv.indexOf('--dir') + 1]) : HERE;

// seeded faults: [name, file, from (must occur exactly once), to]
const MUTANTS = [
  ['partner check removed: an unset module is not refused', 'questions-pdf.mjs', 'if (!isFile(partnerPdf)) {', 'if (false) {'],
  ['env read dropped: OMNIKOM_PARTNER_PDF is ignored', 'questions-pdf.mjs', "|| process.env.OMNIKOM_PARTNER_PDF ||", "||"],
  ['flag read dropped: --partner-pdf is ignored', 'questions-pdf.mjs', "opt('partner-pdf') ||", "''  ||"],
  ['logo check removed: an unusable logo is not refused', 'questions-pdf.mjs', 'if (!isFile(logoFile)) {', 'if (false) {'],
  ['--check refuses too: the module is asked before the rules run', 'questions-pdf.mjs', "if (args.includes('--check')) {", "if (false) {"],
];

if (argv.includes('--mutants')) {
  let bad = 0;
  for (const [name, file, from, to] of MUTANTS) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qpdf-mutant-'));
    fs.cpSync(HERE, path.join(root, 'client-questions'), { recursive: true });
    const f = path.join(root, 'client-questions', file);
    const src = fs.readFileSync(f, 'utf8');
    const n = src.split(from).length - 1;
    if (n !== 1) { console.log(`FAIL  mutant "${name}": its from text occurs ${n} times (must be 1)`); bad++; continue; }
    fs.writeFileSync(f, src.replace(from, () => to));
    const r = spawnSync(process.execPath, [path.join(root, 'client-questions', 'test-questions-pdf.mjs'), '--dir', path.join(root, 'client-questions')], { encoding: 'utf8', timeout: 120000 });
    const red = r.status === 1;
    console.log(`${red ? 'PASS' : 'FAIL'}  mutant "${name}" turns the checks red (exit ${r.status})`);
    if (!red) bad++;
  }
  console.log(bad ? `RESULT: ${bad} MUTANTS NOT CAUGHT` : `RESULT: ALL ${MUTANTS.length} MUTANTS CAUGHT`);
  process.exit(bad ? 1 : 0);
}

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  <- ' + String(detail).slice(0, 200)}`); };
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'qpdf-test-'));
const md = path.join(scratch, 'q.md');
fs.writeFileSync(md, '# Questions\n\n1. What is the main phone number?\n   Why we ask: it goes on every page.\n', 'utf8');
const mod = path.join(scratch, 'partner.mjs');
fs.writeFileSync(mod, 'export const toHtml = () => "<html></html>";\n', 'utf8');
const logo = path.join(scratch, 'logo.png');
fs.writeFileSync(logo, 'x');
const home = path.join(scratch, 'home'); fs.mkdirSync(home);   // no machine.local.json there: a run that gets past the refusals stops at once
const run = (a, env = {}) => {
  const e = { ...process.env, USERPROFILE: home, HOME: home, ...env };
  for (const k of ['OMNIKOM_PARTNER_PDF', 'OMNIKOM_PARTNER_LOGO']) if (!(k in env)) delete e[k];
  const r = spawnSync(process.execPath, [path.join(DIR, 'questions-pdf.mjs'), ...a], { encoding: 'utf8', timeout: 25000, env: e, cwd: scratch });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
};
const base = ['--md', md, '--who', 'Sample Co'];
const oneLine = (s) => s.trim().split(/\r?\n/).length === 1;
const stray = () => fs.readdirSync(scratch).filter((f) => /\.(html|pdf)$/.test(f));

// (a) neither flag nor env: exit 2, one plain line naming both, nothing written
const a = run([...base, '--html', path.join(scratch, 'a.html'), '--out', path.join(scratch, 'a.pdf')]);
check('a: partner module unset -> exit 2, one line naming --partner-pdf and OMNIKOM_PARTNER_PDF', a.code === 2 && /--partner-pdf/.test(a.out) && /OMNIKOM_PARTNER_PDF/.test(a.out) && oneLine(a.out), `exit ${a.code} ${JSON.stringify(a.out)}`);
check('a: nothing written', stray().length === 0, stray().join());
// (b) a path that is not a file (missing, or a folder), by flag and by env
for (const [label, argsX, env] of [['missing file by flag', ['--partner-pdf', path.join(scratch, 'none.mjs')], {}], ['folder by flag', ['--partner-pdf', scratch], {}], ['missing file by env', [], { OMNIKOM_PARTNER_PDF: path.join(scratch, 'none.mjs') }]]) {
  const b = run([...base, ...argsX, '--html', path.join(scratch, 'b.html')], env);
  check(`b: ${label} -> exit 2, one plain line naming the flag and the variable`, b.code === 2 && /--partner-pdf/.test(b.out) && /OMNIKOM_PARTNER_PDF/.test(b.out) && oneLine(b.out), `exit ${b.code} ${JSON.stringify(b.out)}`);
}
check('b: nothing written', stray().length === 0, stray().join());
// (c) --check needs neither
const c = run([...base, '--check']);
check('c: --check works with neither flag nor variable', c.code === 0 && /SHEET OK/.test(c.out), `exit ${c.code} ${JSON.stringify(c.out)}`);
// (d) the logo: a path that is not a file is refused naming --logo and OMNIKOM_PARTNER_LOGO
const d = run([...base, '--partner-pdf', mod, '--logo', path.join(scratch, 'none.png')]);
check('d: logo path not a file -> exit 2, one line naming --logo and OMNIKOM_PARTNER_LOGO', d.code === 2 && /--logo/.test(d.out) && /OMNIKOM_PARTNER_LOGO/.test(d.out) && oneLine(d.out), `exit ${d.code} ${JSON.stringify(d.out)}`);
// (e) a usable module and logo, by flags or by variables, get past the refusals (the run then stops at the missing browser setup, not at a refusal)
const h1 = path.join(scratch, 'e1.html'), h2 = path.join(scratch, 'e2.html');
const e1 = run([...base, '--partner-pdf', mod, '--logo', logo, '--html', h1]);
check('e: flags -> past the refusals, the sheet is drawn', !/OMNIKOM_PARTNER/.test(e1.out) && fs.existsSync(h1), `exit ${e1.code} ${JSON.stringify(e1.out.slice(0, 200))}`);
const e2 = run([...base, '--html', h2], { OMNIKOM_PARTNER_PDF: mod, OMNIKOM_PARTNER_LOGO: logo });
check('e: variables -> past the refusals, the sheet is drawn', !/OMNIKOM_PARTNER/.test(e2.out) && fs.existsSync(h2), `exit ${e2.code} ${JSON.stringify(e2.out.slice(0, 200))}`);
// (f) no client place in the script
const srcText = fs.readFileSync(path.join(DIR, 'questions-pdf.mjs'), 'utf8');
check('f: the script names no drive path', !/(^|[^A-Za-z])[A-Za-z]:(\\|\/(?!\/))/.test(srcText), 'a drive path is in questions-pdf.mjs');

fs.rmSync(scratch, { recursive: true, force: true });
const failed = results.filter((x) => !x).length;
console.log(failed ? `RESULT: ${failed} FAILED` : `RESULT: ALL PASS (${results.length} checks)`);
process.exit(failed ? 1 : 0);
