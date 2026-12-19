// test/one-per-line.mjs: puts each suite call of the "if (!onlyDb) {" block of run.mjs (or, since the MODULES table, each entry of "const MODULES = {"), and each engine of registry.json, on its own line.
// Two suites that change the same long line, or two engines added at once, then merge as two lines and not as one conflict.
//   node tools/omnikom-cli/test/one-per-line.mjs [--check] [--run <file>] [--registry <file>]
// With no flag it rewrites the two files and prints "no change" when they are already in that form (a second run writes nothing).
// --check writes nothing: exit 1 and one line per problem (file:line), exit 0 when both files are in the form.
// test/registry.mjs imports checkForm, so the form is held by the registry suite and there is no second copy of the rule.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';

// the two forms of run.mjs: a block of calls ending in a semicolon, or the MODULES table (entries ending in a comma)
const FORMS = [{ header: 'if (!onlyDb) {', sep: ';' }, { header: 'const MODULES = {', sep: ',' }];

// the end of a quoted string that starts at i
function skipString(s, i) {
  const q = s[i];
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (s[j] === q) return j;
  }
  return s.length - 1;
}

// -> [{ text, at }] the statements of s, split at a semicolon outside every (), {}, [] and string; at = offset of the statement's first character
export function splitStatements(s, sep = ';') {
  const out = [];
  let depth = 0, start = 0;
  const push = end => {
    const raw = s.slice(start, end);
    const text = raw.trim();
    if (text) out.push({ text, at: start + raw.length - raw.trimStart().length });
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'" || c === '"' || c === '`') { i = skipString(s, i); continue; }
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') depth--;
    else if (c === sep && depth === 0) { push(sep === ';' ? i + 1 : i); start = i + 1; }
  }
  push(s.length);
  return out;
}

// -> { open, close } offsets of the block's "{" and its matching "}", or null
function findBlock(text) {
  const form = FORMS.find(f => text.includes(f.header));
  if (!form) return null;
  const HEADER = form.header, h = text.indexOf(HEADER);
  const open = h + HEADER.length - 1;
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === "'" || c === '"' || c === '`') { i = skipString(text, i); continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return { open, close: i, sep: form.sep }; }
  }
  return null;
}

const lineOf = (text, at) => text.slice(0, at).split('\n').length;

export function splitRun(text) {
  const b = findBlock(text);
  if (!b) return text;
  const stmts = splitStatements(text.slice(b.open + 1, b.close), b.sep);
  return text.slice(0, b.open + 1) + '\n' + stmts.map(s => '  ' + s.text + (b.sep === ',' ? ',' : '') + '\n').join('') + text.slice(b.close);
}

// -> [{ line, problem }]
export function checkRunText(text) {
  const b = findBlock(text);
  if (!b) return [{ line: 0, problem: "run.mjs: the block '" + FORMS.map(f => f.header).join("' or '") + "' was not found" }];
  const headerLine = lineOf(text, b.open);
  const perLine = new Map();
  for (const s of splitStatements(text.slice(b.open + 1, b.close), b.sep)) {
    const l = lineOf(text, b.open + 1 + s.at);
    perLine.set(l, (perLine.get(l) || 0) + 1);
  }
  const problems = [];
  for (const [line, n] of perLine) {
    if (n > 1 || line === headerLine) problems.push({ line, problem: 'run.mjs:' + line + ' has ' + n + ' calls on one line' });
  }
  return problems;
}

const ENGINES = /^(\s*)"engines": \[([^\]]*)\](,?)/m;

function enginesText(m) {
  const names = JSON.parse('[' + m[2] + ']').sort();
  const ind = m[1];
  return ind + '"engines": [\n' + names.map((n, i) => ind + '  ' + JSON.stringify(n) + (i < names.length - 1 ? ',' : '') + '\n').join('') + ind + ']' + m[3];
}

export function splitRegistry(text) {
  const m = ENGINES.exec(text);
  if (!m) return text;
  return text.slice(0, m.index) + enginesText(m) + text.slice(m.index + m[0].length);
}

export function checkRegistryText(text) {
  const m = ENGINES.exec(text);
  if (!m) return [{ line: 0, problem: 'registry.json: no engines list was found' }];
  if (enginesText(m) === m[0]) return [];
  const line = lineOf(text, m.index);
  return [{ line, problem: 'registry.json:' + line + ' engines are not one sorted name per line' }];
}

// -> [{ line, problem }] for the two real files of a CLI folder (test/run.mjs and registry.json)
export function checkForm(cliRoot, files = {}) {
  const run = files.run || join(cliRoot, 'test', 'run.mjs'), reg = files.registry || join(cliRoot, 'registry.json');
  return [...checkRunText(readFileSync(run, 'utf8')), ...checkRegistryText(readFileSync(reg, 'utf8'))];
}

function main(argv) {
  const here = dirname(fileURLToPath(import.meta.url));
  const arg = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const files = { run: arg('--run') || join(here, 'run.mjs'), registry: arg('--registry') || join(here, '..', 'registry.json') };
  if (argv.includes('--check')) {
    const problems = checkForm(null, files);
    for (const p of problems) console.log(p.problem);
    if (!problems.length) console.log('one-per-line: ok');
    return problems.length ? 1 : 0;
  }
  let changed = 0;
  for (const [f, fn] of [[files.run, splitRun], [files.registry, splitRegistry]]) {
    const before = readFileSync(f, 'utf8'), after = fn(before);
    if (after !== before) { writeFileSync(f, after); console.log('wrote ' + f); changed++; }
  }
  if (!changed) console.log('no change');
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exit(main(process.argv.slice(2)));
