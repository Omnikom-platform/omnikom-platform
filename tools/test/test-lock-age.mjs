// Proof for tools/test/lock-age.mjs: a fixture git repository (a master and a check branch) and a fake registry; never the net.
// Run: node tools/test/test-lock-age.mjs     LOCK_AGE_UNDER_TEST points at a mutated copy (tools/test/mutate-lock-age.mjs).
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SUT = process.env.LOCK_AGE_UNDER_TEST || join(HERE, 'lock-age.mjs');
const { main, checkAllow } = await import(pathToFileURL(SUT).href);
const { findLockfiles, isLockfile } = await import(pathToFileURL(join(dirname(SUT), '..', 'omnikom-cli', 'lib', 'lockfiles.mjs')).href);
let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ': ' + String(detail).slice(0, 700)}`); if (!ok) failed++; };

const DAY = 86400000;
const NOW = Date.parse('2026-12-20T12:00:00Z');
const ago = days => new Date(NOW - days * DAY).toISOString();

// ---- the fake registry: name@version -> days old (or a raw value for the time entry)
const AGES = {
  'lodash@4.17.21': 900, 'left@1.0.0': 30, 'kept@1.0.0': 40,
  'young@2.0.0': 6, 'deep@3.0.0': 1, 'edge@1.0.0': 7, 'edge@2.0.0': 6.99,
  '@anthropic-ai/sdk@9.9.9': 2, 'real-name@1.0.0': 3, 'oldalias@1.0.0': 100, 'old1@1.0.0': 100, 'old2@1.0.0': 100,
};
const RAW = { 'nodate@1.0.0': undefined, 'baddate@1.0.0': 'last Tuesday', 'baddate@2.0.0': 'January 1, 2020' };
const JSR = { '@std/path@1.0.0': 100, '@std/fs@2.0.0': 2 };
const tarball = (name, v) => `https://registry.npmjs.org/${name}/-/${name.split('/').pop()}-${v.split('+')[0]}.tgz`;
function answer(url) {
  const u = new URL(url);
  if (u.hostname === 'api.jsr.io' || u.pathname.startsWith('/scopes/')) {
    const m = /^\/scopes\/([^/]+)\/packages\/([^/]+)\/versions\/([^/]+)$/.exec(u.pathname);
    const id = m && `@${m[1]}/${m[2]}@${m[3]}`;
    return id && id in JSR ? { status: 200, body: { createdAt: ago(JSR[id]) } } : { status: 404, body: { code: 'notFound' } };
  }
  const name = decodeURIComponent(u.pathname.slice(1));
  const all = [...Object.keys(AGES), ...Object.keys(RAW)].filter(k => k.slice(0, k.lastIndexOf('@')) === name);
  if (!all.length) return { status: 404, body: { error: 'Not found' } };
  const time = {}, versions = {};
  for (const k of all) {
    const v = k.slice(k.lastIndexOf('@') + 1);
    versions[v] = { dist: { tarball: tarball(name, v) } };
    if (k in AGES) time[v] = ago(AGES[k]); else if (RAW[k] !== undefined) time[v] = RAW[k];
  }
  return { status: 200, body: { name, time, versions } };
}
const asked = [];
let script = null;   // (url, n) -> { status, body } | 'throw'
const fakeFetch = async url => {
  asked.push(String(url));
  const a = (script && script(String(url), asked.length)) || answer(String(url));
  if (a === 'throw') throw new Error('connect ETIMEDOUT');
  return { status: a.status, ok: a.status >= 200 && a.status < 300, headers: { get: () => null }, json: async () => { if (typeof a.body === 'string') return JSON.parse(a.body); return a.body; } };
};

// ---- the fixture repository: master holds one lockfile (30 days ago); the check branch is one commit on top; a case writes the working tree
const scratch = mkdtempSync(join(tmpdir(), 'lock-age-'));
const gitEnv = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(scratch, 'gitconfig') };
for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'OMNIKOM_CI_BASE']) delete gitEnv[k];
writeFileSync(gitEnv.GIT_CONFIG_GLOBAL, '[user]\n\tname = t\n\temail = t@example.invalid\n[core]\n\tautocrlf = false\n');
const git = (repo, args, env = {}) => { const r = spawnSync('git', args, { cwd: repo, env: { ...gitEnv, ...env }, encoding: 'utf8', timeout: 60000 }); if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };
const put = (repo, file, text) => { mkdirSync(join(repo, dirname(file)), { recursive: true }); writeFileSync(join(repo, file), typeof text === 'string' ? text : JSON.stringify(text, null, 2)); };
const commit = (repo, msg, days) => { git(repo, ['add', '-A']); git(repo, ['commit', '-q', '--allow-empty', '-m', msg], { GIT_COMMITTER_DATE: ago(days), GIT_AUTHOR_DATE: ago(days) }); };
const entry = (name, version, extra = {}) => ({ version, resolved: tarball(name, version), ...extra });
const lock = (packages = {}) => ({ name: 'x', lockfileVersion: 3, requires: true, packages: { '': { name: 'x' }, ...packages } });
const BASE = { 'node_modules/lodash': entry('lodash', '4.17.21'), 'node_modules/kept': entry('kept', '1.0.0') };
const APP = 'app/package-lock.json';
const newRepo = () => { const repo = mkdtempSync(join(scratch, 'repo-')); git(repo, ['init', '-q', '-b', 'master']); return repo; };

const repo = newRepo();
put(repo, APP, lock(BASE));
put(repo, 'allow.json', []);
commit(repo, 'master', 30);
git(repo, ['update-ref', 'refs/remotes/origin/master', 'HEAD']);
git(repo, ['checkout', '-q', '-b', 'check/x']);
commit(repo, 'work', 0);

let extraFiles = [];
const reset = () => { for (const f of extraFiles) { git(repo, ['rm', '-q', '--cached', '-f', f]); rmSync(join(repo, f), { force: true }); } extraFiles = []; put(repo, APP, lock(BASE)); put(repo, 'allow.json', []); };
const add = (file, text) => { put(repo, file, text); git(repo, ['add', file]); extraFiles.push(file); };
const go = async (argv = [], at = repo, env = gitEnv) => {
  asked.length = 0;
  const out = [];
  const code = await main(['--root', at, '--allow', join(at, 'allow.json'), ...argv], { fetch: fakeFetch, now: NOW, log: l => out.push(l), sleep: async () => {}, env });
  return { code, out: out.join('\n'), asked: [...asked] };
};
const withPackages = async (packages, argv) => { reset(); put(repo, APP, lock({ ...BASE, ...packages })); const r = await go(argv); script = null; return r; };

// ---- unchanged asks nothing
reset();
let r = await go();
check('unchanged lockfile: exit 0 and the registry is asked nothing', r.code === 0 && r.asked.length === 0 && /0 new version/.test(r.out), `${r.code} ${r.asked} ${r.out}`);
r = await withPackages({ 'node_modules/left': entry('left', '1.0.0') });
check('a new version 30 days old: exit 0, only it is asked', r.code === 0 && r.asked.length === 1 && r.asked[0] === 'https://registry.npmjs.org/left' && /1 new version\(s\), 0 finding/.test(r.out), `${r.code} ${r.asked} ${r.out}`);
r = await withPackages({ 'node_modules/left/node_modules/kept': entry('kept', '1.0.0'), 'node_modules/kept': undefined });
check('the same version moved to another place in the tree is not new: nothing asked', r.code === 0 && r.asked.length === 0, `${r.code} ${r.asked} ${r.out}`);

// ---- young
r = await withPackages({ 'node_modules/young': entry('young', '2.0.0') });
check('a planted young version: exit 1, named with its file, age and date', r.code === 1 && r.out.includes(`lock-age: ${APP} young@2.0.0 was published ${ago(6).slice(0, 10)}, 6.0 days ago`), `${r.code} ${r.out}`);
check('the red message says to send the case to HEAD by name and that there is no publisher exception', /send the case to HEAD by name/.test(r.out) && /no publisher exception/.test(r.out), r.out);
r = await withPackages({ 'node_modules/left': entry('left', '1.0.0'), 'node_modules/left/node_modules/kept/node_modules/deep': entry('deep', '3.0.0') });
check('a young version two levels down: exit 1', r.code === 1 && /deep@3\.0\.0 was published/.test(r.out), `${r.code} ${r.out}`);
r = await withPackages({ 'node_modules/@anthropic-ai/sdk': entry('@anthropic-ai/sdk', '9.9.9') });
check('a young version from a well-known publisher is red all the same (scoped name asked as @scope%2Fname)', r.code === 1 && /@anthropic-ai\/sdk@9\.9\.9 was published/.test(r.out) && r.asked[0] === 'https://registry.npmjs.org/@anthropic-ai%2Fsdk', `${r.code} ${r.asked} ${r.out}`);
r = await withPackages({ 'node_modules/edge': entry('edge', '1.0.0') });
check('exactly 7 days old passes', r.code === 0, `${r.code} ${r.out}`);
r = await withPackages({ 'node_modules/edge': entry('edge', '2.0.0') });
check('6.99 days old is red', r.code === 1, `${r.code} ${r.out}`);
r = await withPackages({ 'node_modules/lodash': entry('young', '2.0.0', { name: 'young' }) });
check('a new version in the place of an old one (an update) is asked', r.code === 1 && /young@2\.0\.0/.test(r.out), `${r.code} ${r.out}`);

// ---- dates that cannot be read
r = await withPackages({ 'node_modules/nodate': entry('nodate', '1.0.0') });
check('no date in the registry record: exit 1 and it says the date cannot be read', r.code === 1 && /nodate@1\.0\.0.*publish date cannot be read/.test(r.out), `${r.code} ${r.out}`);
r = await withPackages({ 'node_modules/baddate': entry('baddate', '1.0.0') });
check('a date that does not parse: exit 1, never a pass', r.code === 1 && /publish date cannot be read/.test(r.out), `${r.code} ${r.out}`);
r = await withPackages({ 'node_modules/left': entry('left', '1.0.1') });
check('a version the registry does not list: exit 1', r.code === 1 && /lists no version 1\.0\.1/.test(r.out), `${r.code} ${r.out}`);
r = await withPackages({ 'node_modules/ghost': entry('ghost', '1.0.0') });
check('a package the registry does not know (404): exit 1, asked once', r.code === 1 && r.asked.length === 1 && /ghost@1\.0\.0.*404/.test(r.out), `${r.code} ${r.asked.length} ${r.out}`);

r = await withPackages({ 'node_modules/baddate': entry('baddate', '2.0.0') });
check('a date not in the registry\'s own form is not read either', r.code === 1 && /publish date cannot be read/.test(r.out), `${r.code} ${r.out}`);

// ---- sources with no publish date
const noDate = async (packages, what) => { const x = await withPackages(packages); check(`${what}: exit 1, "no publish date", not asked`, x.code === 1 && /no publish date/.test(x.out) && x.asked.length === 0, `${x.code} ${x.asked} ${x.out}`); };
await noDate({ 'node_modules/g': { version: '1.0.0', resolved: 'git+ssh://git@github.com/a/g.git#0123456789' } }, 'a git source');
await noDate({ 'node_modules/t': { version: '1.0.0', resolved: 'https://example.invalid/t-1.0.0.tgz' } }, 'a tarball from another host');
await noDate({ 'node_modules/f': { version: '1.0.0', resolved: 'file:vendor/f-1.0.0.tgz' } }, 'a local tarball');
r = await withPackages({ 'node_modules/w': { resolved: 'packages/w', link: true }, 'packages/w': { name: 'w', version: '1.0.0' } });
check('a workspace folder and its link are this repository\'s own code: exit 0, nothing asked', r.code === 0 && r.asked.length === 0, `${r.code} ${r.asked} ${r.out}`);
r = await withPackages({ 'node_modules/left': { version: '1.0.0', resolved: 'https://registry.npmjs.org/young/-/young-2.0.0.tgz' } });
check('an entry whose tarball is not its own version\'s is red', r.code === 1 && /left@1\.0\.0.*tarball/.test(r.out), `${r.code} ${r.out}`);
r = await withPackages({ 'node_modules/kept': entry('kept', '1.0.0', { resolved: 'https://registry.npmjs.org/young/-/young-2.0.0.tgz' }) });
check('an old entry whose tarball address changed is looked at again', r.code === 1 && /kept@1\.0\.0.*tarball/.test(r.out), `${r.code} ${r.out}`);
r = await withPackages({ 'node_modules/left': { version: '1.0.0' } });
check('an entry with no resolved address is a registry version', r.code === 0 && r.asked.length === 1, `${r.code} ${r.asked} ${r.out}`);
r = await withPackages({ 'node_modules/alias': entry('real-name', '1.0.0', { name: 'real-name' }) });
check('an npm alias is dated by the package behind it', r.code === 1 && /real-name@1\.0\.0 was published/.test(r.out) && r.asked[0] === 'https://registry.npmjs.org/real-name', `${r.code} ${r.asked} ${r.out}`);
r = await withPackages({ 'node_modules/x': { inBundle: true, version: '1.0.0' } });
check('a bundled version is asked too', r.code === 1 && r.asked.length === 1, `${r.code} ${r.asked} ${r.out}`);
r = await withPackages({ 'node_modules/x': { resolved: tarball('x', '1.0.0') } });
check('an entry with no version is red', r.code !== 0 && /no version/.test(r.out), `${r.code} ${r.out}`);

// ---- a package-lock.json that says one thing in "packages" and another elsewhere, or is not in npm's shape
const withLock = async j => { reset(); put(repo, APP, j); return go(); };
r = await withLock({ ...lock(BASE), lockfileVersion: 2, dependencies: { young: { version: '2.0.0', resolved: tarball('young', '2.0.0') } } });
check('a version only the older "dependencies" list names is asked too', r.code === 1 && /young@2\.0\.0 was published/.test(r.out), `${r.code} ${r.out}`);
r = await withLock({ lockfileVersion: 2, packages: {}, dependencies: { young: { version: '2.0.0' } } });
check('an empty "packages" list does not hide the "dependencies" list', r.code === 1 && /young@2\.0\.0 was published/.test(r.out), `${r.code} ${r.out}`);
r = await withLock({ ...lock({ ...BASE, 'node_modules/w': { resolved: 'packages/w', link: true }, 'packages/w': { name: 'w', version: '1.0.0' } }), lockfileVersion: 2, dependencies: { w: { version: 'file:packages/w' }, kept: { version: '1.0.0', resolved: tarball('kept', '1.0.0') } } });
check('a version 2 lockfile that says the same in both lists: exit 0, nothing asked, a workspace link included', r.code === 0 && r.asked.length === 0, `${r.code} ${r.asked} ${r.out}`);
r = await withLock({ lockfileVersion: 3, packages: [] });
check('a "packages" that is not a list of names: exit 2', r.code === 2 && /packages/.test(r.out), `${r.code} ${r.out}`);
await noDate({ 'vendor/x': { version: '1.0.0', resolved: 'https://example.invalid/x-1.0.0.tgz' } }, 'a download outside node_modules');
await noDate({ 'node_modules/x': { version: '1.0.0', link: true, resolved: 'https://example.invalid/x-1.0.0.tgz' } }, 'a link that points at another host');

// ---- lockfiles new as a whole, old formats, deno.lock
reset();
add('other/deep/package-lock.json', lock({ 'node_modules/kept': entry('kept', '1.0.0'), 'node_modules/young': entry('young', '2.0.0') }));
r = await go();
check('a lockfile that is new as a whole: every version in it is asked, and the finder finds it by itself', r.code === 1 && r.asked.length === 2 && /other\/deep\/package-lock\.json young@2\.0\.0/.test(r.out), `${r.code} ${r.asked} ${r.out}`);
reset();
add('v1/npm-shrinkwrap.json', { lockfileVersion: 1, dependencies: { lodash: { version: '4.17.21', resolved: tarball('lodash', '4.17.21'), dependencies: { deep: { version: '3.0.0', resolved: tarball('deep', '3.0.0') } } }, al: { version: 'npm:real-name@1.0.0' }, gg: { version: 'git+https://github.com/a/g.git#abc' } } });
r = await go();
check('a version 1 lockfile: nested, alias and git entries are each judged', r.code === 1 && /deep@3\.0\.0 was published/.test(r.out) && /real-name@1\.0\.0 was published/.test(r.out) && /gg.*no publish date/.test(r.out) && !/lodash@4\.17\.21 was/.test(r.out), `${r.code} ${r.out}`);
reset();
add('deno.lock', { version: '5', specifiers: {}, npm: { 'young@2.0.0_peer@1.0.0': { integrity: 'sha512-a' }, 'left@1.0.0': {} }, jsr: { '@std/path@1.0.0': { integrity: 'a' }, '@std/fs@2.0.0': { integrity: 'b' } }, remote: { 'https://esm.sh/x@1.0.0': 'abc' } });
r = await go();
check('deno.lock: young npm and young jsr versions are red, old ones pass, an https import has no publish date', r.code === 1 && /deno\.lock young@2\.0\.0 was published/.test(r.out) && /deno\.lock jsr:@std\/fs@2\.0\.0 was published/.test(r.out) && /esm\.sh\/x@1\.0\.0.*no publish date/.test(r.out) && !/@std\/path@1\.0\.0 was|left@1\.0\.0 was/.test(r.out) && r.asked.includes('https://api.jsr.io/scopes/std/packages/fs/versions/2.0.0'), `${r.code} ${r.asked} ${r.out}`);
reset();
add('deno.lock', { version: '99', npm: {} });
r = await go();
check('a deno.lock of an unknown version cannot be read: exit 2', r.code === 2 && /deno\.lock/.test(r.out), `${r.code} ${r.out}`);
reset();
put(repo, APP, '{ not json');
r = await go();
check('a lockfile that does not parse: exit 2', r.code === 2 && /app\/package-lock\.json.*not JSON/.test(r.out), `${r.code} ${r.out}`);
reset();
put(repo, APP, { lockfileVersion: 3 });
r = await go();
check('a lockfile with no packages and no dependencies list: exit 2', r.code === 2, `${r.code} ${r.out}`);
reset();
add('web/yarn.lock', '# yarn lockfile v1\n');
r = await go();
check('a changed lockfile of a kind it cannot read is red and says so', r.code === 2 && /web\/yarn\.lock.*no reader/.test(r.out), `${r.code} ${r.out}`);

// ---- the registry: few tries, then red that says so
let n = 0;
script = url => (++n < 3 ? { status: n === 1 ? 429 : 503, body: {} } : null);
r = await withPackages({ 'node_modules/left': entry('left', '1.0.0') });
check('limited, then failing, then answering: green on the third try', r.code === 0 && r.asked.length === 3, `${r.code} ${r.asked.length} ${r.out}`);
script = () => 'throw';
r = await withPackages({ 'node_modules/left': entry('left', '1.0.0') });
check('a registry that does not answer: three tries, then exit 2 with that reason', r.code === 2 && r.asked.length === 3 && /left@1\.0\.0.*did not answer after 3 tries \(connect ETIMEDOUT\)/.test(r.out), `${r.code} ${r.asked.length} ${r.out}`);
reset();
const many = {}; for (let i = 0; i < 30; i++) many[`node_modules/p${i}`] = entry(`p${i}`, '1.0.0');
script = () => ({ status: 500, body: {} });
r = await withPackages(many);
check('once the registry has stopped answering, the rest are not asked and are named as not asked', r.code === 2 && r.asked.length <= 18 && /not asked/.test(r.out) && /30 new version\(s\)/.test(r.out), `${r.code} ${r.asked.length} ${r.out.slice(-300)}`);
script = () => ({ status: 200, body: '<html>' });
r = await withPackages({ 'node_modules/left': entry('left', '1.0.0') });
check('an answer that is not JSON is red', r.code === 2 && /not JSON/.test(r.out), `${r.code} ${r.out}`);
r = await withPackages({ 'node_modules/old1': entry('old1', '1.0.0'), 'node_modules/a/node_modules/old1': entry('old1', '1.0.0') });
check('one version in two places is one question', r.asked.length === 1 && /1 new version/.test(r.out), `${r.asked} ${r.out}`);

// ---- the owner's dated yeses
const yes = (over = {}) => ({ package: 'young', version: '2.0.0', yes: 'yes, take the security fix', date: '2026-12-19', until: '2026-12-25', ...over });
const allowRun = async entries => { reset(); put(repo, APP, lock({ ...BASE, 'node_modules/young': entry('young', '2.0.0') })); put(repo, 'allow.json', entries); return go(); };
r = await allowRun([yes()]);
check('a young version with a current yes passes and the line says so', r.code === 0 && /young@2\.0\.0 .*allowed until 2026-12-25 \(the owner, 2026-12-19\)/.test(r.out), `${r.code} ${r.out}`);
r = await allowRun([yes({ until: '2026-12-20' })]);
check('a yes whose end date is today still allows', r.code === 0, `${r.code} ${r.out}`);
r = await allowRun([yes({ until: '2026-12-19', date: '2026-12-18' })]);
check('a yes whose end date has passed does not allow, and is printed expired', r.code === 1 && /allow entry young@2\.0\.0 expired 2026-12-19/.test(r.out), `${r.code} ${r.out}`);
r = await allowRun([yes({ version: '2.0.1' })]);
check('a yes for another version does not allow', r.code === 1, `${r.code} ${r.out}`);
r = await allowRun([yes({ package: 'other' })]);
check('a yes for another package does not allow', r.code === 1, `${r.code} ${r.out}`);
for (const [field, bad] of [['package', ''], ['version', ''], ['yes', ''], ['date', 'soon'], ['until', '2026-13-45'], ['until', undefined]]) {
  const x = checkAllow([yes({ [field]: bad })]);
  check(`an allow entry with ${field} = ${bad} is refused`, x.ok === false && x.reason.includes(field), JSON.stringify(x));
}
r = await allowRun({ package: 'young' });
check('an allow file that is not a list: exit 2', r.code === 2 && /allow file/.test(r.out), `${r.code} ${r.out}`);
reset(); rmSync(join(repo, 'allow.json'));
r = await go();
check('a missing allow file: exit 2', r.code === 2 && /allow file/.test(r.out), `${r.code} ${r.out}`);
check('the committed allow file is valid (the owner\'s yes for one version can be added without a change to this test)', checkAllow(JSON.parse(readFileSync(join(HERE, 'lock-age-allow.json'), 'utf8'))).ok);

// ---- --all (the one real run): every version is asked, whatever master holds
reset();
r = await go(['--all']);
check('--all asks for every version of every tracked lockfile', r.code === 0 && r.asked.length === 2, `${r.code} ${r.asked} ${r.out}`);

// ---- which master it compares with
reset();
git(repo, ['checkout', '-q', 'master']);
put(repo, APP, lock({ ...BASE, 'node_modules/young': entry('young', '2.0.0') }));
commit(repo, 'landed yesterday', 1);
git(repo, ['update-ref', 'refs/remotes/origin/master', 'HEAD']);
r = await go();
check('on master itself it compares with master as it was 7 days ago: a young version that landed yesterday is red', r.code === 1 && /young@2\.0\.0 was published/.test(r.out) && r.asked.length === 1, `${r.code} ${r.asked} ${r.out}`);
git(repo, ['checkout', '-q', 'check/x']);
r = await go();
check('on a check branch it compares with the merge base: what master got after the branch left is not asked', r.code === 0 && r.asked.length === 0, `${r.code} ${r.asked} ${r.out}`);
r = await go(['--base', 'nothing-here']);
check('a --base that is no commit: exit 2', r.code === 2, `${r.code} ${r.out}`);
const young = newRepo();
put(young, APP, lock(BASE)); put(young, 'allow.json', []);
commit(young, 'first', 1);
r = await go([], young);
check('no master to compare with: exit 2 and it says so', r.code === 2 && /master/.test(r.out) && r.asked.length === 0, `${r.code} ${r.out}`);
git(young, ['update-ref', 'refs/remotes/origin/master', 'HEAD']);
r = await go([], young);
check('on a master with no commit older than 7 days, every version is asked', r.code === 0 && r.asked.length === 2, `${r.code} ${r.asked} ${r.out}`);
const none = newRepo();
put(none, 'allow.json', []); commit(none, 'first', 30); git(none, ['update-ref', 'refs/remotes/origin/master', 'HEAD']);
r = await go([], none);
check('a repository with no tracked lockfile: exit 2, never a pass', r.code === 2 && /no tracked lockfile/.test(r.out), `${r.code} ${r.out}`);

// ---- the finder
check('the finder knows every lockfile name and nothing else', ['package-lock.json', 'a/npm-shrinkwrap.json', 'a/b/deno.lock', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'x/bun.lockb'].every(isLockfile) && !['package.json', 'a/not-package-lock.json', 'deno.lock.md'].some(isLockfile));
const found = findLockfiles(young);
check('the finder lists the tracked lockfiles (git ls-files)', found.ok && JSON.stringify(found.files) === JSON.stringify([APP]), JSON.stringify(found));
check('the finder fails where there is no repository', findLockfiles(scratch).ok === false);

// ---- the script itself, against a fake registry on this machine
const server = createServer((req, res) => { const a = answer('http://fake' + req.url); res.writeHead(a.status, { 'content-type': 'application/json' }); res.end(JSON.stringify(a.body)); });
await new Promise(done => server.listen(0, '127.0.0.1', done));
const at = `http://127.0.0.1:${server.address().port}`;
const real = args => new Promise(done => {
  const p = spawn(process.execPath, [SUT, ...args], { env: gitEnv, timeout: 90000 });
  let out = '';
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  p.on('close', code => done({ code, out }));
});
const own = newRepo();
put(own, APP, lock(BASE)); put(own, 'allow.json', []);
commit(own, 'first', 30);
git(own, ['update-ref', 'refs/remotes/origin/master', 'HEAD']);
git(own, ['checkout', '-q', '-b', 'check/y']);
put(own, APP, lock({ ...BASE, 'node_modules/fresh': entry('fresh', '1.0.0') }));
AGES['fresh@1.0.0'] = (NOW - Date.now()) / DAY + 1;   // one day old by the real clock
commit(own, 'fresh', 0);
let s = await real(['--root', own, '--allow', join(own, 'allow.json'), '--registry', at]);
check('the script, run as a command: a young version is exit 1', s.code === 1 && /fresh@1\.0\.0 was published/.test(s.out), `${s.code} ${s.out}`);
server.close();

rmSync(scratch, { recursive: true, force: true });
console.log(failed ? `FAIL ${failed}` : 'PASS lock-age');
process.exitCode = failed ? 1 : 0;
