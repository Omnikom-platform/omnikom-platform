// Run every gate this repo has today, in order, and print one line each (the line a new team should see on their machine).
//   node docs/blueprint/specs/run-all-gates.mjs     exit 0 only if every gate passes
import { spawnSync } from 'node:child_process';
import { statfsSync } from 'node:fs';
import { tmpdir, freemem, totalmem } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// Each row is [name, script, part, ...args]. part: walls (the database walls, about 20 min), guard (the process guard, about 12 min), rest (everything else and the deno check),
// all (the leak check: it ends every part). GATE_PART=walls|guard|rest runs one part (ci.yml / full.yml run the three at once); no GATE_PART runs the whole list in order, as before.
// GATE_LIST=1 prints the gates the run would run ('GATE <part> <name>') and runs none.
const PARTS = ['walls', 'guard', 'rest'];
const GATES = [
  ['contract tests', 'contracts/test/run.mjs', 'rest'],
  ['contract mutants', 'contracts/test/mutate.mjs', 'rest'],
  ['industry run', 'contracts/industry-run/run.mjs', 'rest'],
  ['database walls + mutants', 'supabase/tests/run-local.mjs', 'walls'],
  ['publish-ready parity (SQL vs JS)', 'supabase/tests/publish-parity.mjs', 'rest'],   // slice 4.6: the SQL port of the REQUIRED rules agrees with contracts/validate.mjs on every item
  ['test cluster ports', 'supabase/tests/cluster-port.test.mjs', 'rest'],   // slice 5-PORT: every test cluster listens on a port of its block below 32768, pinned to 127.0.0.1, with the bind fallback; a fake pg_ctl, no Postgres, about 1 s (its mutants run inside the walls gate above)
  ['mutant lists', 'supabase/tests/mutant-lists.test.mjs', 'rest'],
  ['real migration failure named', 'supabase/tests/real-failure.test.mjs', 'rest'],   // a failing real migration is named by file, line and its whole database error on the gate's last lines (Clients' 37b, 2026-11-11); no Postgres, under 1 s   // run-local's lists: a missing comma, a mutant in the wrong list, a repeated name, and a run of none are FAILs (Clients' 37b, 2026-11-11); no Postgres, under 1 s
  ['test cluster port probe', 'supabase/tests/port-probe.mjs', 'rest'],   // slice 5-PORT: the Linux (and Windows) watched red/green of the port rules: a plain client socket holds 127.0.0.1:P, the old start is half-up, the pinned start fails loudly, the new start walks to P+1; picks --hold tw on Linux, est on Windows; has its own time limit (480 s), a few seconds on Linux
  ['head land-script gate (gate-lib)', 'factory/briefs/gate-lib.test.mjs', 'rest'],   // the head's land script stops at the first red step and never pushes after one (factory/briefs/gate-lib.sh)
  ['promote-check tests','supabase/ops/test/promote-check.test.mjs', 'rest'],   // slice 5-PORT: the promote script's own tests on a local cluster (ledger, dry run, read-only, function list, smoke judgement); no staging; it was run by no job before
  ['migration order proof (KNOWN-6) + mutants', 'supabase/ops/test/order-proof.test.mjs', 'rest', '--mutants'],   // KNOWN-6: staging applied 15, 18, 19, 17, 20, 16; both orders must give the same schema and data; promote-check excuses those rows only while this line is here
  ['inbox-state tests + mutants', 'supabase/ops/test/inbox-state.test.mjs', 'rest', '--mutants'],   // slice S1 (S1-B): the read-only state of one address on a local cluster; no staging
  ['bucket-clean tests + mutants', 'supabase/ops/test/bucket-clean.test.mjs', 'rest', '--mutants'],   // BUCKET-CLEAN (JOB-7 step 11): the TEST client's audit-bucket removal against a fake sql and a fake fetch; no network. The real Storage call is UNPROVEN until JOB-7 X1
  ['alerts tests', 'supabase/ops/test/alerts.test.mjs', 'rest'],   // slice S5 (E3): the alert queries, the function-errors alert and the sender (a fake Resend) on a local cluster; no network
  ['bring-up tests + mutants', 'supabase/ops/test/bring-up.test.mjs', 'rest', '--mutants'],   // slice S5 (E2): the production bring-up against local fakes; a second run changes nothing; no network
  ['test alert tests + mutants', 'supabase/ops/test/alerts-test-alert.test.mjs', 'rest', '--mutants'],   // P-MAIL: the one marked test mail of the alerts run against a fake Resend on 127.0.0.1, and the test step of the workflow file; no database, no network
  ['alert sender tools', 'tools/test/test-alert-sender.mjs', 'rest'],   // P-MAIL: the deploy tools and the secrets tool take the alert sender from supabase/auth-emails/emails.json, never from the environment; fakes only
  ['pgEnv clean on a malformed URL', 'tools/test/test-pgenv-clean.mjs', 'rest'],   // CLI-HARDEN H3: no password on screen from a bad URL; no database
  ['psql argv gate + mutants', 'tools/test/test-psql-argv.mjs', 'rest'],   // CLI-HARDEN H3: no psql spawn in tools/ passes a URL, password or -v value in argv; its mutants run inside the file; no database
  ['mint-site-key argv', 'tools/test/test-mint-site-key.mjs', 'rest'],   // CLI-HARDEN H3: the site and runner key and their hash reach psql by environment only, never argv or output; a stand-in child_process, no database
  ['function deploy tool', 'tools/test/test-deploy-functions.mjs', 'rest'],   // C15: tools/deploy-functions.mjs against a fake Supabase CLI: order, exit codes, names, scrub, temp env file; no network, about 1 minute (its mutants: --mutants, by hand)
  ['pages deploy argv', 'tools/test/test-pages-project.mjs', 'rest'],   // PAGES-PATH-SPACE: tools/pages-project.mjs starts wrangler with no shell, a folder with a space stays one argument; stub wrangler + local API stub, no network
  ['backup tests', 'supabase/ops/test/backup.test.mjs', 'rest'],   // slice S5 (E1): database, Vault and media copies, encrypted, to fake buckets on 127.0.0.1; a local cluster, no network
  ['restore drill tests', 'supabase/ops/test/6b-drill.test.mjs', 'rest'],   // slice S5 (E1): the drill's rules and two red drills of a tiny local database
  ['e2e cleanup + mutants', 'supabase/tests/e2e-cleanup.test.mjs', 'rest'],   // slice 5.2b: the staging e2e scripts remove the content rows they create (a thrown assertion included); no staging, about 2 s
  ['dashboard preview port', 'apps/dashboard/tests/preview-port.test.mjs', 'rest'],   // slice 5-PW (DECISIONS 50 (e)): the dashboard's Playwright web server takes a free port of 27000-27899 on 127.0.0.1, walks on a taken port (5 tries, a line each), 4173 is gone; plain node, no browser, no staging, 21 mutants (its own pass), about 20 s
  ['function tests (Deno)', 'supabase/functions/test/run.mjs', 'rest'],   // slice 4.2 harness: a local cluster + the Edge Functions under Deno, about 2 to 5 minutes; its mutants (mutate.mjs) are the slice gate, too long for here
  ['gate parts', 'docs/blueprint/specs/run-all-gates.test.mjs', 'rest'],   // CI-DIET-GATES: every row is in one part, the parts are the whole list, a part never runs another part's rows
  ['specs + traceability', 'docs/blueprint/specs/check-specs.mjs', 'rest'],
  ['specs: deployed-function rule', 'docs/blueprint/specs/check-specs.test.mjs', 'rest'],   // slice 5.2b: every deployed function has an operation; planted faults in a temp copy
  ['machine-call signature', 'supabase/functions/_shared/signature.test.mjs', 'rest'],
  ['no model in runtime (D38)', 'docs/blueprint/specs/check-no-model.test.mjs', 'rest'],   // DECISIONS 38 (1): planted tells, 10 mutants, then the real tree
  // the go-live pipeline's site tools (tools/golive/README.md): a --mutants run first runs every case, then its seeded faults; no network, no browser
  ['site manifest tests + mutants', 'tools/golive/site-manifest.test.mjs', 'rest', '--mutants'],
  ['search gate tests + mutants', 'tools/golive/search-gate.test.mjs', 'rest', '--mutants'],
  // the site signing tools (tools/site-sign/README.md): a --mutants run first runs every case, then its seeded faults; no network, about 1 to 4 minutes
  ['site sign tests + mutants', 'tools/site-sign/sign-site.test.mjs', 'rest', '--mutants'],
  ['site seal tests + mutants', 'tools/site-sign/seal-site.test.mjs', 'rest', '--mutants'],
  ['site deploy tests', 'tools/site-sign/deploy-signed.test.mjs', 'rest', '--mutants'],
  ['site project tests + mutants', 'tools/site-sign/project-api.test.mjs', 'rest', '--mutants'],
  // slice 5-H (after the 2026-11-01 restart: 1021 orphaned Edge processes, 40 Postgres): the guard's tests and mutants, then, LAST, no
  // process may still run from a temp folder of ours after every gate above has ended
  ['process guard tests', 'tools/proc-guard/test/run.mjs', 'guard'],
  ['process guard mutants', 'tools/proc-guard/test/mutate.mjs', 'guard'],
  ['no leaked browser or cluster', 'tools/proc-guard/check-leaks.mjs', 'all'],
];
// Per-gate time limit. The wall gate ran 161 mutants in about 12 minutes on a quiet machine (2026-10-30); with 214 mutants (slice 4.2) and
// other sessions loading the machine it passed 30 minutes twice on 2026-10-31, and this runner then printed the LAST STDOUT LINE (a "caught"
// mutant line) as if it were the failure, which read as a flaky wall. It was not: the wall passed alone every time. So: 60 minutes, and a
// timeout is reported as TIMEOUT with the seconds, never as the last line. GATE_TIMEOUT_MS overrides the limit (used to watch this red).
const TIMEOUT_MS = Number(process.env.GATE_TIMEOUT_MS) || 3600000;
const ONLY = process.env.GATE_ONLY || '';   // run the one gate whose name contains this (and skip the deno check): for watching one gate red
const PART = process.env.GATE_PART || '';
if (PART && !PARTS.includes(PART)) { console.error('GATE_PART takes one of: ' + PARTS.join(', ') + ' (got ' + PART + ')'); process.exit(2); }
const mine = ([name, , part]) => (!ONLY || name.includes(ONLY)) && (!PART || part === PART || part === 'all') && !(PART && name === 'function tests (Deno)');   // with a part, the Deno function tests are the functions job's, run once
const denoHere = !ONLY && (!PART || PART === 'rest');   // the deno type check belongs to the rest part
if (process.env.GATE_LIST) {
  for (const g of GATES.filter(mine)) console.log('GATE ' + g[2] + ' ' + g[0]);
  if (denoHere) console.log('GATE rest deno check');
  process.exit(0);
}
let bad = 0;
for (const [name, script, , ...args] of GATES.filter(mine)) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [resolve(ROOT, script), ...args], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT_MS });
  const secs = Math.round((Date.now() - t0) / 1000);
  const last = (r.stdout || '').trim().split('\n').filter(Boolean).pop() || (r.stderr || '').trim().split('\n').pop();
  const timedOut = r.status === null && (r.signal === 'SIGTERM' || (r.error && r.error.code === 'ETIMEDOUT'));
  if (r.status !== 0) bad++;
  if (timedOut) console.log(`FAIL ${name.padEnd(26)} TIMEOUT after ${secs} s (limit ${Math.round(TIMEOUT_MS / 1000)} s; not a test failure, the gate was killed; last line: ${last})`);
  else console.log(`${r.status === 0 ? 'PASS' : 'FAIL'} ${name.padEnd(26)} ${last}${r.status === 0 ? '' : `   (exit ${r.status}, ${secs} s)`}`);
  // A failed gate shows its own evidence: the tails of its stdout and stderr, and the free disk. On 2026-10-31 (CI run 41187071384,
  // attempt 1) two gates crashed and this runner had kept one stdout line of each, so the crash itself was never written anywhere.
  if (r.status !== 0) {
    const tail = (s, n) => (s || '').trim().split(/\r?\n/).filter(Boolean).slice(-n).map(l => `      ${l.slice(0, 300)}`).join('\n');
    if ((r.stdout || '').trim()) console.log(`    stdout (last 8 lines):\n${tail(r.stdout, 8)}`);
    if ((r.stderr || '').trim()) console.log(`    stderr (last 12 lines):\n${tail(r.stderr, 12)}`);
    if (r.error) console.log(`    spawn error: ${r.error.code || r.error.message}`);
    try { const f = statfsSync(tmpdir()); console.log(`    free disk in ${tmpdir()}: ${Math.round(f.bavail * f.bsize / 1048576)} MB`); } catch { /* not every platform reports it */ }
    console.log(`    free memory: ${Math.round(freemem() / 1048576)} of ${Math.round(totalmem() / 1048576)} MB`);
  }
}
// Deno type check of the shared function code (needs deno on PATH; reported, not hidden, when missing)
const dn = !denoHere ? null : spawnSync('deno', ['task', 'check'], { cwd: ROOT, encoding: 'utf8', timeout: 300000, shell: process.platform === 'win32' });
if (!dn) console.log('SKIP deno check               not in this run (GATE_ONLY or another part)');
else if (dn.error) console.log('SKIP deno check               deno not found on PATH (UNPROVEN on this machine)');
else { if (dn.status !== 0) bad++; console.log(`${dn.status === 0 ? 'PASS' : 'FAIL'} deno check                 ${(dn.stderr + dn.stdout).trim().split('\n').filter(l => /Check|error/i.test(l)).slice(-2).join(' | ')}`); }
console.log(bad ? `${bad} gate(s) failed` : 'all gates passed');
process.exit(bad ? 1 : 0);
