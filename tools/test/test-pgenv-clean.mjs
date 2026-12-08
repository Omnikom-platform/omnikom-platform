// A malformed database URL must not put its password on screen: pgEnv (tools/omnikom-cli/lib/sql.mjs) throws a plain error without the URL, and
// check-platform-keys keeps its FAILED line. Made-up TEST URL; pgEnv throws before psql, so no database and no network.
//   node tools/test/test-pgenv-clean.mjs     exit 0 = every case passed.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url));
const { pgEnv } = await import(pathToFileURL(join(HERE, '..', 'omnikom-cli', 'lib', 'sql.mjs')).href);
let failed = 0, total = 0;
const check = (name, ok, detail = '') => { total++; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ': ' + String(detail).slice(0, 300)}`); };
const BAD = 'post gres://u:TESTPW9@h:xx/d';
let err = null; try { pgEnv(BAD); } catch (e) { err = e; }
check('pgEnv throws on a malformed URL', !!err);
check('the error shows no part of the URL', !!err && !JSON.stringify(err, Object.getOwnPropertyNames(err)).includes('TESTPW9') && !String(err.input || '').includes('TESTPW9'), err && JSON.stringify(err, Object.getOwnPropertyNames(err)));
const dir = mkdtempSync(join(tmpdir(), 'pgenv-clean-'));
try {
  const envFile = join(dir, 'x.env'); writeFileSync(envFile, 'STAGING_DB_URL=' + BAD + '\n');
  const run = (script, ...a) => { const r = spawnSync(process.execPath, [join(HERE, '..', script), ...a], { encoding: 'utf8', timeout: 60000, windowsHide: true, env: { ...process.env, STAGING_DB_URL: BAD, STAGING_DB_URL_DIRECT: BAD } }); return { r, all: (r.stdout || '') + (r.stderr || '') }; };
  const a = run('check-platform-keys.mjs', envFile);
  check('check-platform-keys prints its FAILED line', /^STAGING_DB_URL connect: FAILED/m.test(a.all), a.all.slice(-300));
  check('check-platform-keys shows no password', !a.all.includes('TESTPW9'), a.all.slice(-300));
  for (const s of ['test/probe-db.mjs', 'test/probe-function.mjs', 'staging-extensions.mjs']) { const b = run(s, 'public.x'); check(s + ': no password on screen', !b.all.includes('TESTPW9'), b.all.slice(-300)); }
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(`${failed ? 'FAIL' : 'PASS'} pgenv-clean: ${total - failed}/${total}`);
process.exit(failed ? 1 : 0);
