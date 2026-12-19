// Tests for 'omnikom staging probe anon-exec | function SCHEMA.NAME' (commands/staging.mjs): the two read-only staging probes, five fixed SQL texts, never a name put into SQL unchecked.
//   node tools/omnikom-cli/test/staging-probe.mjs [--bail]      exit 0 = every check passed
// A fake ctx.spawn records every psql call. One case runs the real psql against a closed local port (no database is reached).
import { realpathSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export async function stagingProbeTests({ check, cli }) {
  const pw = randomBytes(6).toString('hex');
  const URL_ = 'postgresql://probe:' + pw + '@db-' + pw + '.invalid:5432/postgres';
  const env = { STAGING_DB_URL_DIRECT: URL_ };
  const make = (o = {}) => {
    const calls = [];
    const spawn = (cmd, args, opts = {}) => {
      calls.push({ cmd, args, env: opts.env || {} });
      if (o.ok) return { status: 0, stdout: o.ok, stderr: '' };
      if (o.stderr) return { status: 2, stdout: '', stderr: o.stderr };
      if (o.fail) return { status: 1, stdout: 'out ' + URL_, stderr: 'FATAL could not connect to ' + URL_ };
      return { status: 0, stdout: 'public.f(a text)  owner=x ' + URL_ + '\n', stderr: '' };
    };
    return { calls, spawn };
  };
  const sqlOf = c => c.args[c.args.indexOf('-c') + 1];
  const run = async (argv, o = {}, e = env) => { const f = make(o); const r = await cli(argv, e, { spawn: f.spawn }); return { ...r, calls: f.calls, lines: (r.stdout + r.stderr).split('\n').filter(Boolean) }; };
  const { ANON_SQL, ANON_ACL_SQL, FN_SQL } = await import(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'commands', 'staging.mjs')).href);
  const fixed = n => [ANON_SQL, ANON_ACL_SQL, FN_SQL.acl(n), FN_SQL.triggers(n), FN_SQL.definition(n)];

  { const r = await run(['staging', 'probe', 'anon-exec']);
    check('staging probe anon-exec: exit 0 and two psql calls', r.exit === 0 && r.calls.length === 2, r.stdout.slice(0, 200));
    check('staging probe anon-exec: every sent SQL is one of the fixed texts and holds no ;', r.calls.every(c => fixed('a.b').includes(sqlOf(c)) && !sqlOf(c).includes(';')), r.calls.map(sqlOf).join('|').slice(0, 300));
    check('staging probe anon-exec: every call has PGOPTIONS default_transaction_read_only=on', r.calls.every(c => /default_transaction_read_only=on/.test(c.env.PGOPTIONS || '')), JSON.stringify(r.calls.map(c => c.env.PGOPTIONS)));
    check('staging probe anon-exec: no psql argv holds the URL, the password or the host; the connection goes by PG* variables (CLI-HARDEN H3)', r.calls.every(c => c.args.every(a => !a.includes(URL_) && !a.includes(pw)) && c.env.PGPASSWORD === pw && c.env.PGHOST === 'db-' + pw + '.invalid'), JSON.stringify(r.calls.map(c => c.args.length)));
    check('staging probe anon-exec: the URL is in no output line', r.lines.every(l => !l.includes(URL_) && !l.includes(pw)), r.stdout.slice(0, 300)); }
  { const r = await run(['staging', 'probe', 'function', 'public.rls_auto_enable']);
    check('staging probe function: exit 0 and three psql calls, each a fixed text for that name', r.exit === 0 && r.calls.length === 3 && r.calls.every(c => fixed('public.rls_auto_enable').includes(sqlOf(c)) && !sqlOf(c).includes(';')), r.stdout.slice(0, 200));
    check('staging probe function: every call has PGOPTIONS default_transaction_read_only=on', r.calls.every(c => /default_transaction_read_only=on/.test(c.env.PGOPTIONS || '')), JSON.stringify(r.calls.map(c => c.env.PGOPTIONS)));
    check('staging probe function: no psql argv holds the URL, the password or the host; the connection goes by PG* variables (CLI-HARDEN H3)', r.calls.every(c => c.args.every(a => !a.includes(URL_) && !a.includes(pw)) && c.env.PGPASSWORD === pw && c.env.PGHOST === 'db-' + pw + '.invalid'), JSON.stringify(r.calls.map(c => c.args.length)));
    check('staging probe function: the URL is in no output line', r.lines.every(l => !l.includes(URL_) && !l.includes(pw)), r.stdout.slice(0, 300)); }
  for (const bad of ["public.x'; drop table t; --", 'public.a b', 'nodot', "public.x'y", 'a.b.c', 'public.', '.name', 'public.x;']) {
    const r = await run(['staging', 'probe', 'function', bad]);
    check('staging probe function: the name ' + JSON.stringify(bad) + ' exits 2 before any call', r.exit === 2 && r.calls.length === 0, r.exit + ' ' + r.calls.length); }
  { const r = await run(['staging', 'probe', 'function']);
    check('staging probe function: no name exits 2 before any call', r.exit === 2 && r.calls.length === 0, String(r.exit)); }
  { const r = await run(['staging', 'probe', 'nothing']);
    check('staging probe: an unknown probe exits 2 before any call', r.exit === 2 && r.calls.length === 0, String(r.exit)); }
  { const r = await run(['staging', 'probe', 'anon-exec'], { fail: true });
    check('staging probe: a failing psql exits 1 and its URL is in no output line', r.exit === 1 && r.lines.length > 0 && r.lines.every(l => !l.includes(URL_) && !l.includes(pw)), r.stdout.slice(0, 300) + r.stderr.slice(0, 200)); }
  { // psql's own errors name the HOST alone (and the pooler user holds the project ref): neither is printed
    const ref = 'ref' + pw, host = 'db.' + ref + '.example.test', u2 = 'postgresql://postgres.' + ref + ':' + pw + '@' + host + ':5432/postgres';
    for (const err of ['psql: error: could not translate host name "' + host + '" to address: Name or service not known', 'connection to server at "' + host + '" (10.0.0.1), port 5432 failed: FATAL: password authentication failed for user "postgres.' + ref + '"']) {
      const r = await run(['staging', 'probe', 'anon-exec'], { stderr: err }, { STAGING_DB_URL_DIRECT: u2 });
      check('staging probe: an error naming only the host or the project ref prints neither', r.exit === 1 && r.lines.length > 0 && r.lines.every(l => !l.includes(host) && !l.includes(ref) && !l.includes(pw)), r.stdout.slice(0, 300)); } }
  { // the scrub must not eat the words a probe exists to show (the role postgres in an ACL)
    const ref = 'ref' + pw, u2 = 'postgresql://postgres.' + ref + ':' + pw + '@db.' + ref + '.example.test:5432/postgres';
    const r = await run(['staging', 'probe', 'function', 'public.f'], { ok: '{postgres=X/postgres,service_role=X/postgres}' }, { STAGING_DB_URL_DIRECT: u2 });
    check('staging probe: the role name postgres in an ACL is printed, not cut as part of the URL', r.lines.some(l => l.includes('{postgres=X/postgres,service_role=X/postgres}')) && r.lines.every(l => !l.includes(ref)), r.stdout.slice(0, 200)); }
  { // staging 2026-12-05: "char" columns joined with || are an error on the server (operator is not unique); both texts cast them
    check('staging probe: the "char" columns in the two joined texts are cast to text', /defaclobjtype::text/.test(ANON_ACL_SQL) && /evtenabled::text/.test(FN_SQL.triggers('a.b')), ANON_ACL_SQL.slice(0, 160) + ' | ' + FN_SQL.triggers('a.b').slice(0, 120)); }
  { const r = await run(['staging', 'probe', 'function', 'public.f'], { fail: true });
    check('staging probe function: a failing psql prints no URL', r.lines.every(l => !l.includes(URL_) && !l.includes(pw)), r.stdout.slice(0, 300)); }
  { const r = await run(['staging', 'probe', 'anon-exec'], {}, {});
    check('staging probe: no URL variable is BLOCKED (exit 3), names the variable and calls nothing', r.exit === 3 && r.calls.length === 0 && /STAGING_DB_URL_DIRECT/.test(r.all), r.exit + ' ' + r.all.slice(0, 200)); }
  { // the real psql, a closed local port: the seam to the real tool, no database is reached
    const real = 'postgresql://probe:' + pw + '@127.0.0.1:1/postgres';
    const r = await cli(['staging', 'probe', 'anon-exec'], { STAGING_DB_URL_DIRECT: real, PGCONNECT_TIMEOUT: '5' }, {});
    check('staging probe: the real psql on a closed port exits 1 and prints no URL or password', r.exit === 1 && !r.all.includes(real) && !r.all.includes(pw), r.exit + ' ' + r.all.slice(0, 300)); }
}

const isMain = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const here = dirname(fileURLToPath(import.meta.url));
  const cliDir = process.env.OMNIKOM_CLI_DIR ? resolve(process.env.OMNIKOM_CLI_DIR) : resolve(here, '..');
  process.env.OMNIKOM_CLI_DIR = cliDir;
  const at = f => import(pathToFileURL(join(cliDir, f)).href);
  const { cli } = await at('test/harness.mjs');
  const { makeCheck } = await at('test/mutate-run.mjs');
  const { check, counts } = makeCheck({ bail: process.argv.includes('--bail') });
  await stagingProbeTests({ check, cli });
  const c = counts();
  console.log(c.total - c.failed + ' of ' + c.total + ' checks passed, ' + c.failed + ' FAILED');
  process.exit(c.failed ? 1 : 0);
}
