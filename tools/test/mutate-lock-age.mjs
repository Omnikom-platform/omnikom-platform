// Mutants for tools/test/lock-age.mjs and its finder tools/omnikom-cli/lib/lockfiles.mjs: each removes or inverts one rule in a copy; test-lock-age.mjs must go
// red for every one. Run: node tools/test/mutate-lock-age.mjs     (exit 0 = every mutant caught; a target text that is not in its file exactly once fails the run)
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const AGE = 'test/lock-age.mjs', FIND = 'omnikom-cli/lib/lockfiles.mjs';
const src = { [AGE]: readFileSync(join(HERE, '..', AGE), 'utf8'), [FIND]: readFileSync(join(HERE, '..', FIND), 'utf8') };
const mutants = [
  ['a young version passes', AGE, "if (age >= MIN_AGE_DAYS) continue;", "continue;"],
  ['the limit is 6 days', AGE, "export const MIN_AGE_DAYS = 7;", "export const MIN_AGE_DAYS = 6;"],
  ['a finding does not fail the run', AGE, "return errors ? 2 : findings ? 1 : 0;", "return errors ? 2 : 0;"],
  ['a run that could not be trusted passes', AGE, "return errors ? 2 : findings ? 1 : 0;", "return findings ? 1 : 0;"],
  ['a date that cannot be read is a pass', AGE, "if (r.published === undefined) {", "if (r.published === undefined) { continue;"],
  ['any date text is read', AGE, "/^\\d{4}-\\d{2}-\\d{2}T/.test(s) && ", ""],
  ['a version the registry does not list is dated anyway', AGE, "if (!v) return {", "if (false) return {"],
  ['a lapsed yes still allows', AGE, "&& a.version === e.version && a.until >= today", "&& a.version === e.version"],
  ['a yes for any version allows', AGE, "&& a.version === e.version && a.until >= today", "&& a.until >= today"],
  ['a yes for any package allows', AGE, "a.package === e.name && a.version", "a.version"],
  ['a lapsed yes is not printed', AGE, "if (e.until < today) log(", "if (false) log("],
  ['an allow entry needs no words of the yes', AGE, "for (const k of ['package', 'version', 'yes'])", "for (const k of ['package', 'version'])"],
  ['an allow entry needs no valid dates', AGE, "if (!validDate(e[k])) return", "if (false) return"],
  ['a bad allow file is an empty one', AGE, "if (!allow.ok) return error(", "if (!allow.ok) allow.entries = []; if (false) return error("],
  ['another host is read as the npm registry', AGE, "if (url && !url.startsWith(`${NPM}/`)) return noDate(name, resolved);", ""],
  ['another tarball of the registry passes', AGE, "if (e.resolved && e.resolved !== v.dist?.tarball) return", "if (false) return"],
  ['a changed tarball address is not new', AGE, "${odd ? ` ${odd}` : ''}`, name, version, kind: 'npm'", "`, name, version, kind: 'npm'"],
  ['an entry with no version is left out', AGE, "if (typeof version !== 'string' || !version) return {", "if (typeof version !== 'string' || !version) return { key: 'x', kind: 'npm', name, version: 'x' }; if (false) return {"],
  ['an alias is dated by its alias', AGE, "const name = e.name || (", "const name = ("],
  ['a link is judged like a download', AGE, "if (at < 0 || e.link === true) {", "if (at < 0) {"],
  ['the nested entries of a version 1 lockfile are not read', AGE, "walk(e.dependencies);", ""],
  ['a version 1 alias keeps its alias name', AGE, "if (alias) [, name, version] = alias;", ""],
  ['a lockfile with no list is an empty one', AGE, "if (!inPackages && j.lockfileVersion !== 1) return", "if (false) return"],
  ['a "packages" of another shape is an empty one', AGE, "|| Array.isArray(j.packages))) return", ")) return"],
  ['a download outside node_modules, or a link to one, is left out', AGE, "if (/^[a-z][a-z+]+:/i.test(e.resolved || '')) out.push(", "if (false) out.push("],
  ['the "dependencies" list is read only when there is no "packages"', AGE, "walk(j.dependencies);", "if (!inPackages) walk(j.dependencies);"],
  ['a workspace link of a version 2 lockfile is judged like a download', AGE, "if (!links.has(version)) out.push(", "out.push("],
  ['any deno.lock version is read', AGE, "if (!['3', '4', '5'].includes(j.version)) return", "if (false) return"],
  ['deno npm entries are not read', AGE, "Object.entries(j.npm || j.packages?.npm || {})", "Object.entries({})"],
  ['deno jsr entries are not read', AGE, "Object.keys(j.jsr || j.packages?.jsr || {})", "Object.keys({})"],
  ['deno https imports are not read', AGE, "Object.entries(j.remote || {})", "Object.entries({})"],
  ['a lockfile with no reader passes', AGE, "return { ok: false, reason: 'is a kind of lockfile this check has no reader for' };", "return { ok: true, entries: [] };"],
  ['an unreadable lockfile passes', AGE, "if (!now_.ok) { errors++;", "if (!now_.ok) { "],
  ['every version counts as new', AGE, "if (!had.has(e.key))", "if (true)"],
  ['one version in two places is asked twice', AGE, "had.add(e.key); fresh.push", "fresh.push"],
  ['a limited registry is not asked again', AGE, "if (res.status === 429 || res.status >= 500) last", "if (res.status >= 999) last"],
  ['one try is all', AGE, "const TRIES = 3;", "const TRIES = 1;"],
  ['the run goes on asking a silent registry', AGE, "down = down || url;", ""],
  ['on master it compares with HEAD itself', AGE, "if (base === git(['rev-parse', 'HEAD']).stdout.trim()) {", "if (false) {"],
  ['no master means nothing is new', AGE, "if (!b.ok) return error(", "if (!b.ok) return 0; if (false) return error("],
  ['--all still compares with master', AGE, "if (argv.includes('--all')) log(", "if (false) log("],
  ['no tracked lockfile is a pass', AGE, "if (!found.files.length) return error(", "if (false) return error("],
  ['the finder reads only the root lockfiles', FIND, "/(^|\\/)(package-lock", "/(^)(package-lock"],
  ['the finder does not know npm-shrinkwrap', FIND, "npm-shrinkwrap\\.json|", ""],
  ['a failed git ls-files is an empty list', FIND, "if (r.status !== 0) return", "if (false) return"],
  ['the main-module check never runs main', AGE, "if (direct) main(", "if (false) main("],
];
const dir = mkdtempSync(join(tmpdir(), 'lock-age-mutants-'));
let caught = 0, missing = 0;
for (const [name, file, a, b] of mutants) {
  const hits = src[file].split(a).length - 1;
  if (hits !== 1) { console.log(`FAIL mutant target text occurs ${hits} times, not once: ${name}`); missing++; continue; }
  // a copy of the two files and of what they import, in the same folder shape
  const sub = mkdtempSync(join(dir, 'm-'));
  mkdirSync(join(sub, 'test'));
  mkdirSync(join(sub, 'omnikom-cli', 'lib'), { recursive: true });
  for (const f of ['ci-base.mjs', 'git.mjs']) copyFileSync(join(HERE, '..', 'omnikom-cli', 'lib', f), join(sub, 'omnikom-cli', 'lib', f));
  copyFileSync(join(HERE, 'lock-age-allow.json'), join(sub, 'test', 'lock-age-allow.json'));
  for (const f of [AGE, FIND]) writeFileSync(join(sub, f), f === file ? src[f].split(a).join(b) : src[f], 'utf8');
  const r = spawnSync(process.execPath, [join(HERE, 'test-lock-age.mjs')], { encoding: 'utf8', timeout: 180000, env: { ...process.env, LOCK_AGE_UNDER_TEST: join(sub, AGE) } });
  const red = r.status !== 0 && /^FAIL /m.test(r.stdout);
  console.log(`${red ? 'caught  ' : 'SURVIVED'} ${name}`);
  if (red) caught++;
}
rmSync(dir, { recursive: true, force: true });
const survived = mutants.length - missing - caught;
console.log(`${mutants.length} mutants, ${caught} caught, ${survived} survived, ${missing} target text missing`);
process.exitCode = caught === mutants.length ? 0 : 1;
