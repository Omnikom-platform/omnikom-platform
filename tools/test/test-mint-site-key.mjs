// tools/mint-site-key.mjs puts no database URL, key, hash or other value in psql's argv and prints no key: the connection goes by PG* in the
// child's environment, each value by PSQLVAR_<name> read with \getenv. A stand-in child_process (tools/client-infra/test/psql-spawn-stub.mjs)
// records the psql call; no database is opened and nothing is written outside a temp folder. Made-up TEST connection only; the key is the
// script's own random one, read back from the recorded environment.   node tools/test/test-mint-site-key.mjs     exit 0 = every case passed.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const HOOK = pathToFileURL(join(HERE, '..', 'client-infra', 'test', 'psql-hook.mjs')).href;
const SCRIPT = process.env.MINT_UNDER_TEST || join(HERE, '..', 'mint-site-key.mjs');
let failed = 0, total = 0;
const check = (name, ok, detail = '') => { total++; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ': ' + String(detail).slice(0, 300)}`); };

const URL_ = 'postgresql://u:TESTPW@db.invalid:5432/x';
const SITE = '00000000-0000-4000-8000-000000000001';
const dir = mkdtempSync(join(tmpdir(), 'mint-key-'));
const sha = s => createHash('sha256').update(s).digest('hex');
function drive(name, args) {
  const rec = join(dir, name + '.jsonl'), envFile = join(dir, name + '.env');
  writeFileSync(envFile, '# TEST env file\n');
  const r = spawnSync(process.execPath, ['--import', HOOK, SCRIPT, ...args], { encoding: 'utf8', timeout: 60000, windowsHide: true,
    env: { ...process.env, PSQL_REC: rec, PSQL_OUT: '1', STAGING_DB_URL: URL_, OMNIKOM_ENV_FILE: envFile } });
  const calls = existsSync(rec) ? readFileSync(rec, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  return { r, calls, c: calls[0] || { argv: [], env: {}, input: '' }, envText: readFileSync(envFile, 'utf8') };
}
try {
  for (const [name, args, keyVar, hashVar] of [['site key', ['--site', SITE, '--slug', 'testsite', '--n', '1'], 'k', 'hash'], ['runner key', ['--runner'], null, 'hash']]) {
    const { r, calls, c, envText } = drive(name.replace(' ', '-'), args);
    check(name + ': its psql call was seen and the script succeeded', calls.length === 1 && r.status === 0, (r.stderr || r.stdout || '').slice(0, 300));
    const hash = c.env['PSQLVAR_' + hashVar];
    check(name + ': the hash is in the environment (PSQLVAR_' + hashVar + ')', /^[0-9a-f]{64}$/.test(hash || ''));
    const key = keyVar ? c.env['PSQLVAR_' + keyVar] : (/^RUNNER_KEY=(.+)$/m.exec(envText) || [])[1];
    check(name + ': the key is a 64-character hex and its sha256 is the hash', /^[0-9a-f]{64}$/.test(key || '') && sha(key) === hash);
    if (keyVar) check(name + ': the key is in the environment (PSQLVAR_k)', c.env.PSQLVAR_k === key);
    const argv = c.argv.join('\u0001'), shown = (r.stdout || '') + (r.stderr || '');
    for (const [what, v] of [['the key', key], ['the hash', hash], ['the password', 'TESTPW'], ['the host', 'db.invalid'], ['the URL', 'postgresql://']]) {
      if (!v) continue;
      check(name + ': argv holds not ' + what, !argv.includes(v));
      if (what === 'the key' || what === 'the hash' || what === 'the password') check(name + ': no output line holds ' + what, !shown.includes(v));
      if (what === 'the key' || what === 'the hash') check(name + ': the stdin text holds not ' + what, !c.input.includes(v));
    }
    check(name + ': argv has no -v but ON_ERROR_STOP=1', c.argv.every((a, i) => a !== '-v' || c.argv[i + 1] === 'ON_ERROR_STOP=1') && c.argv.every(a => !/^-v.+/.test(a)));
    check(name + ': the connection is in the environment', c.env.PGHOST === 'db.invalid' && c.env.PGPASSWORD === 'TESTPW' && c.env.PGUSER === 'u' && c.env.PGDATABASE === 'x');
    check(name + ': the stdin text reads each value with \\getenv', ['hash', 'label'].every(v => c.input.includes('\\getenv ' + v + ' PSQLVAR_' + v)) && (!keyVar || ['k', 'name', 'site'].every(v => c.input.includes('\\getenv ' + v + ' PSQLVAR_' + v))));
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(`${failed ? 'FAIL' : 'PASS'} mint-site-key: ${total - failed}/${total}`);
process.exit(failed ? 1 : 0);
