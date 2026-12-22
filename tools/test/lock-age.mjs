// The 7-day rule on lockfiles (LOCK-AGE, HEAD 2026-12-22): every version that is NEW in a tracked lockfile against master was published
// 7 days ago or more. The rule looked only at the package we name; poisoned versions come in through the packages behind it.
//   node tools/test/lock-age.mjs [--root <dir>] [--base <commit>] [--all] [--allow <file>] [--registry <url>] [--jsr <url>]
// Exit 0 = nothing new is young; 1 = something new may not enter (young, no publish date, not its own tarball); 2 = the check could not be trusted.
// master: the base lib/ci-base.mjs gives (OMNIKOM_CI_BASE, else the merge base with origin/master or backup-gh/master). When that is HEAD
// itself (the run is on master), it is master as it was 7 days ago: a version still young today can only have come in since then.
// --all: compare with nothing, ask about every version. An unchanged lockfile asks the registry nothing.
// NO publisher exception (HEAD: "No publisher exception in LOCK-AGE"). The one way through is a security fix on the owner's yes:
// tools/test/lock-age-allow.json, [{ "package", "version", "yes": his words, "date": "YYYY-MM-DD", "until": "YYYY-MM-DD" }], empty today.
// Tests: tools/test/test-lock-age.mjs (a fake registry); mutants: tools/test/mutate-lock-age.mjs.
import { readFileSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findLockfiles } from '../omnikom-cli/lib/lockfiles.mjs';
import { changedSinceBase } from '../omnikom-cli/lib/ci-base.mjs';

export const MIN_AGE_DAYS = 7;
const DAY_MS = 86400000;
const TRIES = 3;
const PARALLEL = 6;
const NPM = 'https://registry.npmjs.org';
const validDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

export function checkAllow(allow) {
  if (!Array.isArray(allow)) return { ok: false, reason: 'the allow file must be a JSON array' };
  for (const [i, e] of allow.entries()) {
    const at = `allow entry ${i + 1}`;
    if (!e || typeof e !== 'object') return { ok: false, reason: `${at} is not an object` };
    for (const k of ['package', 'version', 'yes']) if (typeof e[k] !== 'string' || !e[k].trim()) return { ok: false, reason: `${at} has no ${k}` };
    for (const k of ['date', 'until']) if (!validDate(e[k])) return { ok: false, reason: `${at} has no ${k} as YYYY-MM-DD` };
  }
  return { ok: true, entries: allow };
}

// ---- reading a lockfile -> [{ key, name, version, kind: 'npm' | 'jsr' | 'none', resolved?, why? }]; key is what makes a version "new"
const standardTarball = (name, version) => `${NPM}/${name}/-/${name.split('/').pop()}-${String(version).split('+')[0]}.tgz`;
const noDate = (name, source) => ({ key: `none ${name} ${source}`, name, kind: 'none', why: `comes from ${source}, not from a registry: there is no publish date` });
function npmEntry(name, version, resolved) {
  if (resolved !== undefined && typeof resolved !== 'string') resolved = String(resolved);
  const url = resolved && resolved.replace(/^http:/, 'https:');
  if (url && !url.startsWith(`${NPM}/`)) return noDate(name, resolved);
  if (typeof version !== 'string' || !version) return { key: `none ${name}`, name, kind: 'none', why: 'has no version in the lockfile: there is no publish date to read' };
  // the registry's own address is the same as none; any other address stays in the key, so it is checked against the registry's
  const odd = url && url !== standardTarball(name, version) ? url : undefined;
  return { key: `npm ${name}@${version}${odd ? ` ${odd}` : ''}`, name, version, kind: 'npm', resolved: odd };
}

function fromPackageLock(j) {
  const out = [], links = new Set();
  const inPackages = j.packages !== undefined;
  if (inPackages && (!j.packages || typeof j.packages !== 'object' || Array.isArray(j.packages))) return { ok: false, reason: 'has a "packages" that is not a list of names' };
  if (!inPackages && j.lockfileVersion !== 1) return { ok: false, reason: 'has no "packages" list' };
  for (const [path, e] of Object.entries(j.packages || {})) {
    const at = path.lastIndexOf('node_modules/');
    const name = e.name || (at < 0 ? path : path.slice(at + 'node_modules/'.length));
    if (at < 0 || e.link === true) {   // the root, a workspace folder of this repository, and the link to one: a path, never an address
      if (e.link === true) links.add(`file:${e.resolved}`);
      if (/^[a-z][a-z+]+:/i.test(e.resolved || '')) out.push(noDate(name, e.resolved));
      continue;
    }
    out.push(npmEntry(name, e.version, e.resolved));
  }
  // the list of versions 1 and 2; a version 2 lockfile says the same in both, so what only this one names is judged too
  const walk = deps => {
    for (const [key, e] of Object.entries(deps || {})) {
      let name = key, version = e.version;
      const alias = /^npm:(.+)@([^@]+)$/.exec(version || '');
      if (alias) [, name, version] = alias;
      if (!links.has(version)) out.push(/^[a-z+]+:/i.test(version || '') ? noDate(name, version) : npmEntry(name, version, e.resolved));
      walk(e.dependencies);
    }
  };
  walk(j.dependencies);
  return { ok: true, entries: out };
}

function fromDenoLock(j) {
  if (!['3', '4', '5'].includes(j.version)) return { ok: false, reason: `is a deno.lock of version ${j.version}, which this check does not know` };
  const out = [];
  for (const [key, e] of Object.entries(j.npm || j.packages?.npm || {})) {
    const m = /^(@[^/@]+\/[^@]+|[^@]+)@([^_@]+)/.exec(key);   // name@version, an optional _peer suffix is dropped
    if (!m) return { ok: false, reason: `has the npm entry '${key}', which is not name@version` };
    out.push(npmEntry(m[1], m[2], e?.tarball));
  }
  for (const key of Object.keys(j.jsr || j.packages?.jsr || {})) {
    const m = /^@([^/@]+)\/([^/@]+)@([^@]+)$/.exec(key);
    if (!m) return { ok: false, reason: `has the jsr entry '${key}', which is not @scope/name@version` };
    out.push({ key: `jsr ${key}`, name: `jsr:@${m[1]}/${m[2]}`, version: m[3], kind: 'jsr', scope: m[1], pkg: m[2] });
  }
  for (const [url, hash] of Object.entries(j.remote || {})) out.push({ ...noDate(url, url), key: `none ${url} ${hash}` });
  return { ok: true, entries: out };
}

export function readLock(file, text) {
  const base = file.split('/').pop();
  if (!['package-lock.json', 'npm-shrinkwrap.json', 'deno.lock'].includes(base)) return { ok: false, reason: 'is a kind of lockfile this check has no reader for' };
  let j;
  try { j = JSON.parse(text); } catch { return { ok: false, reason: 'is not JSON' }; }
  if (!j || typeof j !== 'object') return { ok: false, reason: 'is not a JSON object' };
  return base === 'deno.lock' ? fromDenoLock(j) : fromPackageLock(j);
}

// ---- the registry: a few tries, then a reason; once one question got no answer at all, no further one is asked
function makeRegistry({ fetch, sleep }) {
  const cache = new Map();
  let down = '';
  const ask = async url => {
    if (down) return { ok: false, silent: true, reason: `not asked, the registry did not answer for ${down}` };
    let last = '';
    for (let n = 1; n <= TRIES; n++) {
      try {
        const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'omnikom-lock-age' }, signal: AbortSignal.timeout(120000) });
        if (res.status === 429 || res.status >= 500) last = `HTTP ${res.status}`;
        else if (!res.ok) return { ok: false, reason: `the registry answered ${res.status}` };
        else {
          try { return { ok: true, json: await res.json() }; } catch (e) {
            if (e instanceof SyntaxError) return { ok: false, silent: true, reason: 'the registry\'s answer is not JSON' };
            last = e.message;
          }
        }
        if (n < TRIES) await sleep(Math.min(Number(res.headers.get('retry-after')) * 1000 || n * 2000, 30000));
      } catch (e) {
        last = String(e.cause?.code || e.message).slice(0, 80);
        if (n < TRIES) await sleep(n * 2000);
      }
    }
    down = down || url;
    return { ok: false, silent: true, reason: `the registry did not answer after ${TRIES} tries (${last})` };
  };
  return url => cache.get(url) || cache.set(url, ask(url)).get(url);
}

// one new version -> { published } or { reason, silent? }
async function publishedAt(e, get, urls) {
  if (e.kind === 'jsr') {
    const a = await get(`${urls.jsr}/scopes/${encodeURIComponent(e.scope)}/packages/${encodeURIComponent(e.pkg)}/versions/${encodeURIComponent(e.version)}`);
    return a.ok ? readDate(a.json?.createdAt) : a;
  }
  const a = await get(`${urls.npm}/${e.name.startsWith('@') ? '@' : ''}${encodeURIComponent(e.name.replace(/^@/, ''))}`);
  if (!a.ok) return a;
  const v = a.json?.versions?.[e.version];
  if (!v) return { reason: `the registry lists no version ${e.version}: its publish date cannot be read` };
  if (e.resolved && e.resolved !== v.dist?.tarball) return { reason: `the lockfile takes its tarball from ${e.resolved}, which is not the registry's tarball of this version` };
  return readDate(a.json.time?.[e.version]);
}
const readDate = s => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(s) && !Number.isNaN(Date.parse(s))
  ? { published: Date.parse(s) } : { reason: `its publish date cannot be read (the registry says ${JSON.stringify(s) ?? 'nothing'})` });

export async function main(argv, deps = {}) {
  const { fetch = globalThis.fetch, now = Date.now(), log = l => console.log(l), sleep = ms => new Promise(r => setTimeout(r, ms)), env = process.env } = deps;
  const opt = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const root = resolve(opt('--root') || join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
  const urls = { npm: opt('--registry') || NPM, jsr: opt('--jsr') || 'https://api.jsr.io' };
  const today = new Date(now).toISOString().slice(0, 10);
  const error = reason => { log(`lock-age: ERROR ${reason}`); return 2; };
  const git = args => spawnSync('git', args, { cwd: root, env, encoding: 'utf8', timeout: 60000, maxBuffer: 256 * 1024 * 1024, windowsHide: true });

  let allow;
  const allowFile = resolve(opt('--allow') || join(root, 'tools', 'test', 'lock-age-allow.json'));
  try { allow = checkAllow(JSON.parse(readFileSync(allowFile, 'utf8'))); } catch (e) { allow = { ok: false, reason: `${allowFile} is not readable JSON (${String(e.message).slice(0, 80)})` }; }
  if (!allow.ok) return error(`allow file: ${allow.reason}`);
  for (const e of allow.entries) if (e.until < today) log(`lock-age: allow entry ${e.package}@${e.version} expired ${e.until}`);

  const found = findLockfiles(root);
  if (!found.ok) return error(found.reason);
  if (!found.files.length) return error('no tracked lockfile was found');

  let base = null;   // null: compare with nothing
  if (argv.includes('--all')) log('lock-age: --all, every version is asked about');
  else {
    const b = changedSinceBase({ repo: root, env: opt('--base') ? { ...env, OMNIKOM_CI_BASE: opt('--base') } : env });
    if (!b.ok) return error(`cannot tell what is new against master: ${b.reason}`);
    base = b.base;
    let what = 'master';
    if (base === git(['rev-parse', 'HEAD']).stdout.trim()) {
      const cut = new Date(now - MIN_AGE_DAYS * DAY_MS).toISOString();
      const old = git(['rev-list', '-1', '--first-parent', `--before=${cut}`, 'HEAD']);
      if (old.status !== 0) return error('git rev-list failed, cannot find master as it was 7 days ago');
      base = old.stdout.trim() || null;
      what = `master as it was ${MIN_AGE_DAYS} days ago`;
    }
    log(`lock-age: comparing with ${what}${base ? ` (${base.slice(0, 10)})` : ': there is no such commit, every version is new'}`);
  }
  const atBase = file => {
    if (!base) return null;
    const there = git(['ls-tree', '--name-only', base, '--', file]);
    if (there.status !== 0) throw new Error(`git ls-tree ${base} failed`);
    if (!there.stdout.trim()) return null;
    const r = git(['show', `${base}:${file}`]);
    if (r.status !== 0) throw new Error(`git show ${base}:${file} failed`);
    return r.stdout;
  };

  let errors = 0, findings = 0, changed = 0;
  const fresh = [];   // { file, e }
  const lf = s => s.replace(/\r\n/g, '\n');
  for (const file of found.files) {
    let text, before;
    try { text = readFileSync(join(root, file), 'utf8'); before = atBase(file); } catch (e) { errors++; log(`lock-age: ${file} ERROR cannot be read (${String(e.message).slice(0, 100)})`); continue; }
    if (before !== null && lf(before) === lf(text)) continue;
    changed++;
    const now_ = readLock(file, text);
    if (!now_.ok) { errors++; log(`lock-age: ${file} ERROR ${now_.reason}`); continue; }
    const was = before === null ? null : readLock(file, before);
    const had = new Set(was?.ok ? was.entries.map(e => e.key) : []);   // an unreadable old file: everything in the new one counts as new
    for (const e of now_.entries) if (!had.has(e.key)) { had.add(e.key); fresh.push({ file, e }); }
  }

  const get = makeRegistry({ fetch, sleep });
  const results = new Array(fresh.length);
  let next = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let i = next++; i < fresh.length; i = next++) results[i] = fresh[i].e.kind === 'none' ? { reason: fresh[i].e.why } : await publishedAt(fresh[i].e, get, urls);
  }));
  for (const [i, { file, e }] of fresh.entries()) {
    const r = results[i];
    const at = `lock-age: ${file} ${e.name}${e.version ? `@${e.version}` : ''}`;
    if (r.published === undefined) { if (r.silent) errors++; else findings++; log(`${at} ${r.reason}`); continue; }
    const age = (now - r.published) / DAY_MS;
    if (age >= MIN_AGE_DAYS) continue;
    const said = `${at} was published ${new Date(r.published).toISOString().slice(0, 10)}, ${age.toFixed(1)} days ago`;
    const yes = allow.entries.find(a => a.package === e.name && a.version === e.version && a.until >= today);
    if (yes) { log(`${said}: allowed until ${yes.until} (the owner, ${yes.date})`); continue; }
    findings++;
    log(`${said}: under ${MIN_AGE_DAYS} days. There is no publisher exception. For a security fix only, send the case to HEAD by name`);
  }
  log(`lock-age: ${found.files.length} lockfile(s), ${changed} changed, ${fresh.length} new version(s), ${findings} finding(s), ${errors} error(s)`);
  return errors ? 2 : findings ? 1 : 0;
}

// main only when run directly; realpaths, because a junction or symlink would make a plain compare false and the script would exit 0 silently
const direct = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return resolve(process.argv[1] || '').toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })();
if (direct) main(process.argv.slice(2)).then(code => { process.exitCode = code; });
