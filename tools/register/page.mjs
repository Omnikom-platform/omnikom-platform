// Register page: work/map/register.json as a page a person can read. Made on demand, never tracked.
//   node tools/register/page.mjs [--out <file>] [--work <file>] [--root <dir>]
// --work reads the private register and adds each part's open and running work and its last proven run.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FILE, STAGES, STATES, VERDICTS, filesOf, gitOut } from './check.mjs';

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i += 2) {
  if (!['--out', '--work', '--root'].includes(args[i]) || args[i + 1] === undefined) { console.log('usage: node tools/register/page.mjs [--out <file>] [--work <file>] [--root <dir>]'); process.exit(2); }
  opt[args[i].slice(2)] = args[i + 1];
}
const root = opt.root ? resolve(opt.root) : resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const parts = JSON.parse(readFileSync(join(root, FILE), 'utf8')).parts;
const work = opt.work ? new Map(JSON.parse(readFileSync(resolve(opt.work), 'utf8')).parts.map(p => [p.id, p])) : null;

// one walk of the history, newest first: the first date seen for a file is its last change
const changed = new Map();
let date = '';
for (const line of gitOut(root, ['log', '--format=%x01%cs', '--name-only', '--no-renames']).split('\n')) {
  if (line.startsWith('\x01')) date = line.slice(1);
  else if (line && !changed.has(line)) changed.set(line, date);
}
const tracked = gitOut(root, ['ls-files', '-z']).split('\0').filter(Boolean);
const lastChange = p => p.code.flatMap(c => filesOf(c, tracked)).map(f => changed.get(f) || '').sort().pop() || '-';

const cell = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\|/g, '\\|').replace(/\s*\r?\n\s*/g, ' ');
const byId = new Map(parts.map(p => [p.id, p]));
const count = (key, values) => values.map(v => `${v} ${parts.filter(p => p[key] === v).length}`).join(', ');
const listed = (title, rows) => [`## ${title} (${rows.length})`, '', ...(rows.length ? rows.map(r => '- ' + cell(r)) : ['- none']), ''];
const HEAD = ['Name', 'What it does', 'State', 'Keep, merge or retire', 'How it starts', 'Owner', 'Last change', ...(work ? ['Open and running work', 'Last proven run'] : [])];

function row(p) {
  const name = cell(p.name) + (p.aka.length ? `<br><sub>${cell(p.aka.join(', '))}</sub>` : '');
  const verdict = p.verdict === 'merge' ? `merge into ${(byId.get(p.mergeInto) || {}).name || p.mergeInto}` : p.verdict;
  const cells = [name, ...[p.what, p.state, verdict, p.run || '-', p.owner, lastChange(p)].map(cell)];
  if (work) {
    const w = work.get(p.id) || {};
    const open = (w.work || []).filter(x => x.status === 'open' || x.status === 'running').map(x => `${x.status}: ${x.what}`);
    cells.push(cell(open.join('; ') || '-'), cell(w.lastRun ? `${w.lastRun.date}: ${w.lastRun.what}` : '-'));
  }
  return `| ${cells.join(' | ')} |`;
}

const L = ['# The parts of the engine', '', `${parts.length} parts.`, '', `State: ${count('state', STATES)}.`, '', `Verdict: ${count('verdict', VERDICTS)}.`, '',
  ...listed('Broken', parts.filter(p => p.state === 'broken').map(p => p.name)),
  ...listed('Never ran', parts.filter(p => p.state === 'never-ran').map(p => p.name)),
  ...listed('Merges', parts.filter(p => p.verdict === 'merge').map(p => `${p.name} into ${(byId.get(p.mergeInto) || {}).name || p.mergeInto}`)),
  ...listed('Retires', parts.filter(p => p.verdict === 'retire').map(p => p.name))];
for (const stage of new Set([...STAGES, ...parts.map(p => p.stage)])) {
  const of = parts.filter(p => p.stage === stage);
  if (of.length) L.push(`## Stage: ${stage} (${of.length})`, '', `| ${HEAD.join(' | ')} |`, `|${HEAD.map(() => '---').join('|')}|`, ...of.map(row), '');
}
const text = L.join('\n');
if (opt.out) { writeFileSync(resolve(opt.out), text); console.log(`wrote ${resolve(opt.out)} (${parts.length} parts)`); }
else process.stdout.write(text);
