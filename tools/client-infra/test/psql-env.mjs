// The 5 psql spawns of tools/client-infra (live, offboard-live, onboard-live, proof-offboard, proof-staging) pass no database URL, host,
// password or variable value in argv: the connection goes by PG* environment variables, each value by PSQLVAR_<name> read with \getenv.
// A stand-in child_process (psql-spawn-stub.mjs) records each psql call; no database is opened. Made-up TEST values only.
//   node tools/client-infra/test/psql-env.mjs     exit 0 = every case passed.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveTarget } from '../../omnikom-cli/lib/target.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
let failed = 0, total = 0;
const check = (name, ok, detail = '') => { total++; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ': ' + String(detail).slice(0, 400)}`); };

const ver = spawnSync('psql', ['--version'], { encoding: 'utf8' });   // no-timeout: instant
console.log(`psql --version: ${(ver.stdout || ver.error?.message || '').trim()}`);
const major = Number(/(\d+)\./.exec(ver.stdout || '')?.[1] || 0);
check('psql is 15 or newer (\\getenv)', major >= 15, ver.stdout);

const URL_ = 'postgresql://u:TESTPW@db.invalid:5432/x';
const secretKey = resolveTarget('staging', {}, { needDb: false }).vars.secretKey;
const dir = mkdtempSync(join(tmpdir(), 'psql-env-'));
const SCRIPTS = {
  live: ['TESTTARGET', 'TESTHOST.invalid'],
  onboard: ['TESTSLUG'],
  offboard: [],
  'proof-offboard': [],
  'proof-staging': [],
};
try {
  for (const [name, values] of Object.entries(SCRIPTS)) {
    const rec = join(dir, name + '.jsonl');
    const r = spawnSync(process.execPath, ['--import', pathToFileURL(join(HERE, 'psql-hook.mjs')).href, join(HERE, 'psql-drive.mjs'), name], {
      encoding: 'utf8', timeout: 60000, windowsHide: true,
      env: { ...process.env, PSQL_REC: rec, STAGING_DB_URL: URL_, CLOUDFLARE_PAGES_TOKEN: 'TESTTOKEN', CLOUDFLARE_ACCOUNT_ID: 'TESTACCOUNT', STAGING_SUPABASE_REF: 'testref', [secretKey]: 'TESTSECRET' },
    });
    const calls = existsSync(rec) ? readFileSync(rec, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
    check(`${name}: its psql call was seen`, calls.length >= 1, (r.stderr || '').slice(0, 300));
    const argv = calls.flatMap((c) => c.argv).join('\u0001');
    for (const bad of ['TESTPW', 'db.invalid', 'postgresql://', ...values]) check(`${name}: argv holds no ${bad.replace('TESTPW', 'password')}`, !argv.includes(bad));
    check(`${name}: argv has no -v but ON_ERROR_STOP=1`, calls.every((c) => c.argv.every((a, i) => a !== '-v' || c.argv[i + 1] === 'ON_ERROR_STOP=1') && c.argv.every((a) => !/^-v.+/.test(a))));
    check(`${name}: the connection is in the child's environment`, calls.length > 0 && calls.every((c) => c.env.PGHOST === 'db.invalid' && c.env.PGPASSWORD === 'TESTPW' && c.env.PGUSER === 'u' && c.env.PGDATABASE === 'x' && c.env.PGPORT === '5432'));
    for (const v of values) {
      check(`${name}: ${v} travels in PSQLVAR_ and is read with \\getenv`, calls.some((c) => Object.values(c.env).includes(v) && Object.entries(c.env).some(([k, x]) => x === v && k.startsWith('PSQLVAR_') && c.input.includes(`\\getenv ${k.slice(8)} ${k}`))));
    }
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(`${failed ? 'FAIL' : 'PASS'} psql-env: ${total - failed}/${total}`);
process.exit(failed ? 1 : 0);
