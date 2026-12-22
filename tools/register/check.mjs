// Register check: work/map/register.json is the map of the engine (one part, one row). It must not go stale in silence.
//   node tools/register/check.mjs [--root <dir>]    exit 1, one line per fault; a tracked file that no part holds is a NOTE, not a fault
// Node 20, no dependencies, no network, reads only.
import { readFileSync, existsSync, realpathSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

export const FILE = 'work/map/register.json';
const PARTS = 'work/map/parts.tsv';
export const STAGES = ['gather', 'analyse', 'report', 'page-plan', 'design', 'build', 'go-live', 'improve', 'dashboard', 'database', 'kit', 'build-tools'];
export const STATES = ['runs', 'by-hand', 'broken', 'never-ran', 'tests-only'];
export const VERDICTS = ['keep', 'merge', 'retire'];
const TEXT = ['name', 'what', 'stage', 'owner', 'state', 'verdict', 'why'];
const LISTS = ['aka', 'code', 'tests', 'reads', 'writes', 'calledBy', 'features'];
const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// a drive letter, or a home folder at the start of a path (an https:// address is neither); the head of operations' folder is outside this public repository
const PRIVATE_RE = /(?<![A-Za-z0-9])[A-Za-z]:(\\|\/(?!\/))|(^|[\s"'(=`])\/(Users|home)\/|head-of-operations\//;

export function gitOut(root, args) {
  const r = spawnSync('git', ['-C', root, '-c', 'core.quotePath=false', ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 120000 });
  if (r.error || r.status !== 0) throw new Error('git ' + args[0] + ' failed: ' + String((r.error && r.error.message) || r.stderr).trim());
  return r.stdout;
}

// * stays inside one folder, ** crosses folders, {a,b} is either
function globRe(g) {
  const s = g.replace(/\*\*\/|\*\*|\*|\{[^}]*\}|[.+?^$()|[\]\\{}]/g, t => {
    if (t === '**/') return '(?:.*/)?';
    if (t === '**') return '.*';
    if (t === '*') return '[^/]*';
    if (t.length > 1) return '(?:' + t.slice(1, -1).split(',').map(a => a.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')).join('|') + ')';
    return '\\' + t;
  });
  return new RegExp('^' + s + '$');
}

// the tracked files one listed path stands for
export function filesOf(path, tracked) {
  if (path.endsWith('/')) return tracked.filter(f => f.startsWith(path));
  if (/[*{]/.test(path)) { const re = globRe(path); return tracked.filter(f => re.test(f)); }
  return tracked.filter(f => f === path);
}

function strings(v, at, out) {
  if (typeof v === 'string') out.push([at, v]);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) strings(x, at ? at + '.' + k : k, out);
  return out;
}

export function checkRegister(root) {
  const faults = [], notes = [];
  let data;
  try { data = JSON.parse(readFileSync(join(root, FILE), 'utf8')); } catch (e) { return { faults: [`REGISTER: ${FILE} cannot be read: ${e.code || e.message}`], notes }; }
  if (!data || !Array.isArray(data.parts)) return { faults: [`REGISTER: ${FILE} has no list "parts"`], notes };
  const tracked = gitOut(root, ['ls-files', '-z']).split('\0').filter(Boolean);
  const map = join(root, PARTS);
  const features = new Set(existsSync(map) ? readFileSync(map, 'utf8').split(/\r?\n/).slice(1).map(l => l.split('\t')[0]).filter(Boolean) : []);
  const ids = new Set(data.parts.map(p => p && p.id));
  const seen = new Set(), holder = new Map();
  const fault = (who, text) => faults.push(`REGISTER ${who}: ${text}`);

  for (const [at, v] of strings(data, '', [])) {
    if (!PRIVATE_RE.test(v)) continue;
    const m = /^parts\.(\d+)\.(.*)$/.exec(at);
    fault(m ? data.parts[m[1]].id : 'file', `${m ? m[2] : at} holds a laptop path or the head of operations' folder (this repository is public)`);
  }
  data.parts.forEach((p, i) => {
    const who = (p && p.id) || `part number ${i + 1}`;
    for (const k of ['id', ...TEXT]) if (typeof p[k] !== 'string' || p[k].trim() === '') fault(who, `the field ${k} is missing`);
    if (p.run === undefined) fault(who, 'the field run is missing');
    for (const k of LISTS) if (!Array.isArray(p[k])) fault(who, `the field ${k} is missing or not a list`);
    const list = k => (Array.isArray(p[k]) ? p[k] : []);
    if (typeof p.id === 'string' && !ID_RE.test(p.id)) fault(who, 'the id is not small letters, digits and hyphens');
    if (seen.has(p.id)) fault(who, 'the id is used twice');
    seen.add(p.id);
    for (const [k, known] of [['stage', STAGES], ['state', STATES], ['verdict', VERDICTS]]) if (p[k] && !known.includes(p[k])) fault(who, `unknown ${k} "${p[k]}"`);
    if (p.verdict === 'merge' && (p.mergeInto === p.id || !ids.has(p.mergeInto))) fault(who, `verdict merge needs a mergeInto that is another part, not "${p.mergeInto || ''}"`);
    for (const f of list('features')) if (!features.has(f)) fault(who, `the feature ${f} is not in ${PARTS}`);
    for (const path of [...list('code'), ...list('tests')]) {
      const files = filesOf(path, tracked);
      if (!files.length) fault(who, `${path} is not tracked`);
      for (const f of files) {
        const first = holder.get(f);
        if (first === undefined) holder.set(f, { i, who });
        else if (first.i !== i) fault(who, `${f} is already in the part ${first.who}`);
      }
    }
  });
  const loose = tracked.filter(f => !holder.has(f));
  if (loose.length) notes.push(`NOTE: ${loose.length} tracked files are in no part, the first ten: ${loose.slice(0, 10).join(', ')}`);
  return { faults, notes, parts: data.parts.length };
}

// started through a junction the two spellings differ, so real paths are compared
const isMain = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (isMain()) {
  const args = process.argv.slice(2);
  if (args.length && !(args.length === 2 && args[0] === '--root')) { console.log('usage: node tools/register/check.mjs [--root <dir>]'); process.exit(2); }
  const { faults, notes, parts } = checkRegister(args[1] ? resolve(args[1]) : resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'));
  for (const l of [...faults, ...notes]) console.log(l);
  console.log(faults.length ? `register: ${faults.length} fault(s)` : `register: OK, ${parts} parts`);
  process.exitCode = faults.length ? 1 : 0;
}
