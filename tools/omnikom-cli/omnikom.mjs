// omnikom: the platform CLI (docs/blueprint/26-PLATFORM-CLI.md). One Node program (20+), no dependencies, psql on the path.
//   node tools/omnikom-cli/omnikom.mjs <command> [--target staging|local|production] [--as <identity>] [--expect <code>] [--json]
// Every command prints ONE JSON object. Exit codes: 0 the result matched (ok, or the --expect code), 1 it did not,
// 2 usage (the command line is wrong), 3 BLOCKED (a key is missing by name, or the target refused the command).
// Nothing that leaves this program is unredacted (lib/redact.mjs); production runs only `status` and `apply --i-mean-production`.
import { realpathSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isatty } from 'node:tty';
import { parseArgs } from './lib/args.mjs';
import { Usage, Blocked } from './lib/errors.mjs';
import { guardProduction, TARGET_NAMES } from './lib/target.mjs';
import { makeCtx } from './lib/ctx.mjs';
import { render, redact, clearRuntimeSecrets } from './lib/redact.mjs';
import { status } from './commands/status.mjs';
import { apply, testGroup } from './commands/apply.mjs';
import { seedGroup } from './commands/seed.mjs';
import { keyGroup } from './commands/key.mjs';
import { contractGroup } from './commands/contract.mjs';
import { leadGroup } from './commands/lead.mjs';
import { privacyGroup } from './commands/privacy.mjs';
import { contentGroup } from './commands/content.mjs';
import { publish, jobGroup } from './commands/publish.mjs';
import { verify } from './commands/verify.mjs';
import { mfaGroup } from './commands/mfa.mjs';
import { staffGroup } from './commands/staff.mjs';
import { audit, gate, AuditCrash, textOutput } from './commands/audit.mjs';
import { toolsGroup } from './commands/tools.mjs';
import { ci, ciText } from './commands/ci.mjs';
import { impact, impactText } from './commands/impact.mjs';
import { land, landText } from './commands/land.mjs';
import { train, trainText } from './commands/train.mjs';
import { hooksGroup, hooksText } from './commands/hooks.mjs';
import { journeyText } from './commands/journey.mjs';
import { seoGroup, seoText } from './commands/seo.mjs';
import { usageGroup } from './commands/usage.mjs';
import { skillGroup } from './commands/skill.mjs';
import { sessionGroup } from './commands/session.mjs';
import { helperGroup } from './commands/helper.mjs';
import { tunnelsGroup, tunnelsText } from './commands/tunnels.mjs';
import { heavyRemote } from './lib/heavy-remote.mjs';
import { truth, truthText } from './commands/truth.mjs';
import { entities } from './commands/entities.mjs';
import { checkTargetsCommand, checkTargetsText } from './commands/check-targets.mjs';
import { stagingGroup, stagingText } from './commands/staging.mjs';
import { ciWatchGroup, ciWatchText } from './commands/ci-watch.mjs';
import { probe, probeText } from './commands/probe.mjs';
import { push, pushText } from './commands/push.mjs';
import { importGroup, importText } from './commands/import.mjs';
import { setupGroup } from './lib/collector-deps.mjs';
import { loadRegistry, findRow, runWrapped, helpText } from './lib/wrap.mjs';
import { done, doneText } from './commands/done.mjs';

// both tables are looked up by a word the user typed, so they inherit nothing: constructor, toString or __proto__ is an unknown command, not a hit
const COMMANDS = { __proto__: null, status, apply, probe, test: testGroup, seed: seedGroup, key: keyGroup, contract: contractGroup, lead: leadGroup, privacy: privacyGroup, content: contentGroup, publish, job: jobGroup, verify, mfa: mfaGroup, staff: staffGroup, audit, gate, tools: toolsGroup, ci, impact, land, train, hooks: hooksGroup, seo: seoGroup, usage: usageGroup, skill: skillGroup, session: sessionGroup, tunnels: tunnelsGroup, 'ci-watch': ciWatchGroup, push, setup: setupGroup, helper: helperGroup, truth, import: importGroup, entities, 'check-targets': checkTargetsCommand, staging: stagingGroup, done };
export const COMMAND_NAMES = Object.keys(COMMANDS);
// the commands that print text lines by default (with --json: the result object), and the ones that talk to no target
const RAW_SEO = new Set(['vantage', 'ledger', 'proof-gates', 'google-crawl', 'gsc-inspect']);   // these print their script's output
const TEXT = { __proto__: null, impact: impactText, land: landText, train: trainText, hooks: hooksText, seo: seoText, truth: truthText, tunnels: tunnelsText, 'ci-watch': ciWatchText, probe: probeText, push: pushText, import: importText, 'check-targets': checkTargetsText, staging: stagingText, done: doneText };
const NO_TARGET = new Set(['impact', 'land', 'train', 'hooks', 'seo', 'usage', 'skill', 'session', 'helper', 'tunnels', 'ci-watch', 'probe', 'push', 'entities', 'setup', 'check-targets', 'staging', 'done']);
export const USAGE = [
  'done "<words>" [--also "<other name>"]... [--json]   (before a job is ordered or started: what the register, git (every branch and tag), job folders, STATE, LOG, position, owner\'s words and client commits already hold; at most 20 lines, the owner\'s words first, a line to paste into the brief, then where it looked and what it could not read; never says done; no target; exit 0 it ran, 2 usage, 3 BLOCKED no workspace)',
  'heavy-remote <words>   (department heads only: runs the machine\'s heavyRemoteScript with the words unchanged and ends with its own exit code; BLOCKED when the machine file has no "heavyRemoteScript")',
  'probe --from SHA --label LABEL [--setup node-only|node-pg] [--runs-on ubuntu-NN.NN] -- node PATH ARGS...   (run one node test on the GitHub ubuntu runner from a throwaway probe/LABEL branch)',
  'test --changed [--base <ref>] [--list] [--json]   (what this change reaches: the fast steps of lib/select.mjs, one line per step PASS | FAIL | SKIP <step> <seconds>, then a total; exit 0 all pass, 1 a step failed or a code file is UNMAPPED, 2 usage; --list runs nothing; the land run on CI is this one command)',
  'status | apply [--dry-run] | test walls | verify --only lead|walls|people | mfa enroll-staff | staff add <email> --pair <code>   (the head writes a staff row\'s factor: the login\'s one verified totp factor, the code is the first 8 hex of sha256 of its factor id; refuses, writing nothing, on no login, no or two factors, a wrong code, or a row that already has a factor)',
  'seed test [--alert-to <email>] [--clean] | seed workspace --slug --name --industry --deploy-target --preview-host (--contract <file> | --plan <dir> --entities <file>)',
  'key mint --site <slug> | key list [--site <slug>] | key revoke --id <uuid>',
  'contract validate --file <f> | contract place --file <f> --rows <f>',
  'entities --plan <dir> --position <file> --workspace <slug> [--industry <x>] [--table <id>]   (the plan\'s entities.json and entities-open.json from its sitemap.json; --industry wins over position.industry and the result names the one used; no target)',
  'lead send --site <slug> [--form contact] [--fixture <f>] [--retry] [--key <uuid>] | lead list|get|update|add|delete --as <person> ...',
  'privacy open --as <person> --workspace <uuid> --kind <access|delete|correct|opt-out> --subject <email or number> [--note <t>] | privacy list --as <person> [--workspace <uuid>] [--state <s>] | privacy move --as <person> --request <uuid> --to <state> [--note <t>]',
  'content save|get|history --as <person> ... | publish --as <person> --site <slug> --rows <ids> | job get|wait|set --job <id>',
  'audit --dir <built site folder> [--only <rule ids>] [--target preview|production] | gate --dir <built site folder> [--target preview|production]   (text lines by default; --target is the build\'s target, not a database; exit 0 pass, 1 FAIL, 2 usage or crash)',
  'check-targets [--list]   (both seeded-fault target checkers, the CLI list and the audit list: the missing targets printed per list file; the lists no checker reads as a count and the first 3 names, --list names all, one per line; exit 0 none missing, 1 any missing; push runs the same check; no target)',
  'staging probe anon-exec | staging probe function SCHEMA.NAME   (read-only probes of the staging database: five fixed SQL texts, psql with default_transaction_read_only=on, the name checked as letters, digits and _ before any call, the URL read from STAGING_DB_URL_DIRECT by name and never printed; no target; exit 0 ok, 1 psql failed, 2 usage, 3 BLOCKED no URL)',
  'push [--replace <sha>]   (the reviewer\'s checked push of a check/<department>/<slug> branch to backup-gh, then its ci run; no target)',
  'tools ensure [--only a,b] | tools list   (the binaries the checks need, from tools.json, into the git-ignored .tools/; no target)',
  'ci [--job <id>] [--root <dir>] [--install]   (every job of .github/workflows/ci.yml, locally, with those binaries; text lines by default; exit 0 all PASS, 1 FAIL, 2 usage)',
  'impact <files...> | --staged | --commit <sha>   (every tracked file that imports, reads or copies the changed files, with its owner and the gates that cover it; text lines, exit 0)',
  'land check/<department>/<slug> [--remote backup-gh] [--wait-minutes 60] [--lock-wait-minutes 30]   (waits for GitHub\'s ci run of that branch\'s commit without the land lock, refuses on any red job, then takes the lock for seconds: a master that moved is refused with "rebase", otherwise it fast-forwards master and pushes and brings this checkout\'s local master along when that is safe; no target; exit 0 landed, 1 refused, 2 usage, 3 blocked)',
  'train check/<department>/<slug>... [--remote backup-gh] [--stop-at-conflict]   (builds land/train-<UTC stamp> from master: each slice green on its own ci run, its commits cherry-picked in the order given, the -U0 patch-ids over everything but icm/ compared with the reviewed commits, the icm index generated and checked at the tip in a temp dir, nothing committed, then pushed; land accepts that branch and runs its own full ci; nothing is landed or deleted; exit 0 pushed, 1 refused, 2 usage, 3 blocked)',
  'hooks install | uninstall | status   (the pre-push hook: master takes only a commit with a green GitHub ci run, check/** branches are allowed)   |   ci --staged | --commit <sha> [--job <id>] [--install]   (ci on that exact tree, to reproduce a red GitHub job; no stamp)',
  'test journey --target staging [--only J4,J5] [--out <dir>] [--alert-to <our own email>]   (the test site end to end on staging, looked at in a browser: one line per step PASS | FAIL | BLOCKED | NOT BUILT YET | SKIPPED, then a summary; exit 0 only when no step failed; J5 and J6 send a real alert, so --alert-to is required for them; J13 runs the Settings tests and e2e-settings without SETTINGS_INVITE_EMAIL, so it sends no mail; J14 runs e2e-site-audit --job on the publish J3 made (it never publishes; no job id kept is BLOCKED); never looped)',
  'seo run <url or profile:<slug>> --client <slug> [--only id,id] [--from id] [--module name] [--fresh] [--env-file <f>] | seo resume <url or profile:<slug>> | seo status <url or profile:<slug>>   (every mechanical step of a client SEO audit, from SEO\'s manifest skills/programmatic-enterprise-web-performance/pipeline.json; a coverage table of RUN | SKIPPED | BLOCKED | WAITING | PARTIAL | FAILED per step, from the run log {pewp}/seo-run.json; exit 0 no FAILED step, 1 a FAILED step, 2 usage or an invalid manifest; no target; do not wrap seo run in heavy.mjs: it takes the machine lock itself, once per heavy step)',
  'seo station <url or profile:<slug>> [--station <id>] | seo rule <url or profile:<slug>> <step> --why <text> --by <who>   (the stations of the audit: station writes {pewp}/stations/sheet.json and sheet.md, listing only the steps an agent must judge, exit 0 every station CLOSED, 1 one is OPEN; rule records "not gathered" for one such step, exit 0 written, 1 REFUSED; 2 usage)',
  'seo vantage status [--json] [--pewp <dir>]   (SEO\'s scripts/vantage.mjs status: its output unchanged; its exit code too, except 4 (SKIPPED: no allowed US egress), which comes back as 3; a missing script is BLOCKED, exit 3; a seo run never calls start)',
  'seo ledger <repo root> [--with <root-b>] [--proof] [--checklist <dir>]   (SEO\'s scripts/merge.mjs: its output and its exit code unchanged, 0, 2 or 3; past 120 minutes exit 1; a missing script is BLOCKED, exit 3; 2 usage; no target)',
  'seo proof-gates <cycle dir> [--verify] [--gates G1,G7] [--checklist <dir>] [--shipgate <dir>]   (SEO\'s scripts/proof-gates.mjs: its output and its exit code unchanged, 0, 1 or 2; past 360 minutes exit 1; a missing script is BLOCKED, exit 3; 2 usage; no target)',
  'setup collector   (the collector dependencies: each locked package is checked at its locked version; a missing one runs npm ci --ignore-scripts --no-audit --no-fund once from the committed lock, an edited lock is refused; no target; exit 0 ok, 3 BLOCKED)',
  'seo google-crawl <pewp> [--urls a,b] [--port N]   (SEO\'s scripts/google-crawl.mjs: its output and its exit code unchanged, 0, 2, 3 or 4; past 60 minutes exit 1; a missing script is BLOCKED, exit 3; 2 usage; no target)',
  'seo gsc-inspect <pewp> [--urls a,b]   (SEO\'s scripts/gsc-inspect.mjs, the URL Inspection API for domains held in our Search Console: its output and its exit code unchanged, 0, 2, 3 or 4; past 10 minutes exit 1; a missing script is BLOCKED, exit 3; 2 usage; no target)',
  'seo take [--once] --target staging [--worker <name>]   (the laptop takes queued audit runs: service.run_take on the staging owner URL, beta only, any other target is BLOCKED (exit 3); each run: its position to {pewp}/position.json, seo run profile:<slug> --client <slug>, a heartbeat every minute, then done or failed; --once takes at most one; exit 0 no run failed, 1 a run failed, 2 usage, 3 BLOCKED)',
  'usage rate | usage fit --windows <file>   (the weekly meter: exit 0 inside the pace, 1 over it, 3 BLOCKED on a stale reading or no rate yet; the fit: points per list dollar per model from 3 or more windows; no target)',
  'skill check pewp   (is the machine\'s skill a junction to this repository\'s copy, with no change in it, at backup-gh/master? exit 0 yes, 1 no; no target)',
  'session start head|lane [--area <a>] [--resume <session id>] [--dry-run] | helper run <job-id> --model <id> --effort <level> --goal <exit test> [--brief <file>] [--dry-run]   (a head or lane: writes its CRLF launcher and opens it in a window; a headless helper: claude -p for one job row, waited for; --dry-run starts nothing; no target)',
  'ci-watch poll [--once] | next --to <name> | --all [--max-hours 12] | install | stop | status   --state-dir <dir>   (one line per completed ci run of a check/ or land/ branch, from GitHub, to the department that owns the branch and the head: poll runs under the logon task "Omnikom\\CI watch"; next prints every unread line for one subscriber and waits when there is none; no target; exit 0 ok, 2 usage, 3 BLOCKED)',
  'tunnels on | off | status [--at-logon]   (the SOCKS tunnels to our US machines, ports 127.0.0.1:1081-1085, one port per machine us-vantage-N at 1080+N: on = list the machines with gcloud, start one hidden keeper per RUNNING machine through proc.exe keep tunnel-<port> (machine file key procExe; the keeper outlives the session; no proc.exe = BLOCKED) (a stopped machine is skipped by name, never started), the keeper reopens a dropped tunnel within 5 s, then prove each port with the Cloudflare trace: one line "<port> <machine> ip=<address> loc=US", or "FAILED <port> <reason>" and that tunnel is closed again; running it twice starts nothing new. off = stop every keeper and every ssh on those ports. status = one line per port. --at-logon: on also registers the logon task "Omnikom\\US tunnels" (runs `tunnels on` when you log on, replaced, never doubled); off --at-logon deletes it. Needs gcloudCmd (absolute path of gcloud.cmd) in the machine file, gcloud signed in as the omnikom-universal service account, and the ssh key ~/.ssh/omnikom-us-vantage. No target; exit 0 ok, 1 FAILED, 2 usage, 3 BLOCKED)',
  'import <home> --workspace <uuid> [--write] [--target staging|local]   (the held data of a client home, as its import record lists it, into that workspace\'s entries: a dry run prints the plan (kind, file:line, date, sha prefix, never a cell); --write sends service.import_entry once per row; a second --write adds 0 new; exit 0 ok, 1 refused (a sha differs, a file is missing, nothing listed), 2 usage; no --as)',
  'truth [--json]   (the books, the environment names, staging and the worktrees against the code: one line per indicator OK | DRIFT | BLOCKED; exit 0 no drift, 1 drift, 3 BLOCKED; staging only)',
  'flags: --target staging|local|production  --as <identity>  --expect <code>  --json  --fixture <file>  --real',
];
// the global help: the lines above, then one line per tool in registry.json (its usage and its summary)
const usageWith = registry => [...USAGE, ...Object.values(registry.commands).map(r => `${r.usage}   (${r.summary})`)];

// main never touches process.exit or the console, so a test can call it directly: it returns what would be printed.
export async function main(argv, deps = {}) {
  const env = deps.env || process.env;
  clearRuntimeSecrets();
  if (argv[0] === 'heavy-remote') return heavyRemote(argv.slice(1), { env });   // the words go as they are: no flag parsing, no exit mapping
  let out;
  let wrapped = false;   // true once a registry row is taken: its own errors always print as the JSON object
  let parsed = { positionals: [], flags: {} };
  const name = () => [parsed.positionals[0], parsed.positionals[1]].filter(Boolean).join(' ');
  try {
    let probeCommand;
    if (argv[0] === 'probe' && argv.includes('--')) { const k = argv.indexOf('--'); probeCommand = argv.slice(k + 1); argv = argv.slice(0, k); }
    // the registry path (lib/wrap.mjs): a tool in registry.json is run as it is, but a row is taken only when its first word is no engine command (an engine command always wins; checkRegistry calls such a row a NAME problem)
    const words = [];
    for (const a of argv) { if (a.startsWith('--')) break; words.push(a); }
    const registry = loadRegistry(deps);
    if (words[0] === 'help') {
      // help alone is the global help, as --help is; help <words> is an engine's global help, else a row's help, else an unknown name
      if (words.length === 1) {
        parsed = parseArgs(argv.slice(1));
        return finish({ ok: true, command: 'help', code: 'ok', exit: 0, usage: usageWith(registry) });
      }
      if (!COMMANDS[words[1]]) {
        const helped = findRow(registry, words.slice(1));
        if (!helped) throw new Usage(`unknown command '${words.slice(1).join(' ')}'`);
        return { exit: 0, stdout: redact(helpText(helped.name, helped.row), env), stderr: '' };
      }
      return finish({ ok: true, command: 'help', code: 'ok', exit: 0, usage: usageWith(registry) });
    }
    const hit = findRow(registry, words);
    if (hit && !COMMANDS[words[0]]) {
      wrapped = true;
      parsed = parseArgs(argv, hit.row.flags || {});
      if (parsed.flags.help) return { exit: 0, stdout: redact(helpText(hit.name, hit.row), env), stderr: '' };
      // only the three names reach the guard, and only local and staging reach a script: no other spelling (PRODUCTION, a padded value, a switch) is passed on
      const target = parsed.flags.target;
      if (target !== undefined && !TARGET_NAMES.includes(target)) throw new Usage('--target must be one of ' + TARGET_NAMES.join(', '));
      guardProduction(parsed.flags.target, hit.name, parsed.flags);
      const res = await runWrapped(hit.name, hit.row, argv.slice(hit.used), { env, repo: deps.repo });
      return { exit: res.data.exit, stdout: redact(res.data.stdout, env), stderr: redact(res.data.stderr, env) };
    }
    parsed = parseArgs(argv);
    const { positionals, flags } = parsed;
    if (flags.help || positionals.length === 0) return finish({ ok: true, command: 'help', code: 'ok', exit: 0, usage: usageWith(registry) });
    const command = positionals[0];
    const run = COMMANDS[command];
    if (!run) throw new Usage(`unknown command '${command}'`);
    guardProduction(flags.target, command, flags);
    const ctx = makeCtx({ command, positionals, flags, deps });
    if (command === 'probe') ctx.probeCommand = probeCommand;
    if (NO_TARGET.has(command)) ctx.targetName = 'none';
    if (command === 'hooks' && positionals[1] === 'pre-push' && ctx.stdin === undefined) ctx.stdin = readStdin();
    if (deps.auditLib) ctx.auditLib = deps.auditLib;   // a test hands audit/gate a library that throws
    const res = await run(ctx);
    const expect = flags.expect === undefined || flags.expect === true ? null : String(flags.expect);
    const matched = expect !== null ? res.code === expect : res.ok;
    out = { ok: res.ok, command: name(), target: ['local', 'staging', 'production'].includes(ctx.targetName) && ctxUsesTarget(command) && command !== 'tools' && command !== 'ci' ? ctx.targetName : undefined, code: res.code, ...(expect !== null ? { expect, matched } : {}), exit: typeof res.exit === 'number' ? res.exit : matched ? 0 : 1, data: res.data, ...(ctx.warnings.length ? { warnings: ctx.warnings } : {}) };
  } catch (e) {
    if (e instanceof Usage) out = { ok: false, command: name(), code: 'USAGE', exit: 2, error: e.message };
    else if (e instanceof AuditCrash) out = { ok: false, command: name(), code: 'AUDIT-CRASH', exit: 2, error: e.message };
    else if (e instanceof Blocked) out = { ok: false, command: name(), code: 'BLOCKED', exit: 3, error: e.message, ...(e.unblock ? { unblock: e.unblock } : {}) };
    else out = { ok: false, command: name(), code: 'INTERNAL', exit: 1, error: String(e && e.message || e).slice(0, 300) };
  }
  return finish(out);

  function finish(obj) {
    if (wrapped) return { exit: obj.exit, stdout: render(obj, { compact: Boolean(parsed.flags.json), env }), stderr: '' };
    // audit and gate print their lines, not the JSON object (unless --json); a usage error or a crash is one ERROR line
    const first = parsed.positionals[0] || argv.find(a => !a.startsWith('--'));
    if (first === 'ci' && obj.command !== 'help' && !parsed.flags.json && !argv.includes('--json')) return { exit: obj.exit, stdout: ciText(obj, env), stderr: '' };
    if ((first === 'audit' || first === 'gate') && obj.command !== 'help' && !parsed.flags.json && !argv.includes('--json')) return { exit: obj.exit, stdout: textOutput(first, obj, env), stderr: '' };
    if (first === 'seo' && RAW_SEO.has(parsed.positionals[1]) && obj.data && obj.data.raw) return { exit: obj.data.exit, stdout: redact(obj.data.stdout, env), stderr: redact(obj.data.stderr, env) };   // the script's own output and exit code, never the JSON object
    if (first === 'test' && parsed.flags.changed === true && obj.data && Array.isArray(obj.data.lines) && !parsed.flags.json) return { exit: obj.exit, stdout: redact(obj.data.lines.join('\n'), env) + '\n', stderr: '' };
    if (first === 'test' && parsed.positionals[1] === 'journey' && obj.data && obj.data.steps && !parsed.flags.json && !argv.includes('--json')) return { exit: obj.exit, stdout: journeyText(obj, env), stderr: '' };
    if (TEXT[first] && obj.command !== 'help' && !parsed.flags.json && !argv.includes('--json')) return { exit: obj.exit, stdout: TEXT[first](obj, env), stderr: '' };
    const lines = obj.data && Array.isArray(obj.data.lines) && obj.command === 'verify' ? obj.data.lines.map(l => redact(l, env)).join('\n') + '\n' : '';
    return { exit: obj.exit, stdout: render(obj, { compact: Boolean(parsed.flags.json), env }), stderr: lines };
  }
}

// what git sends a pre-push hook on stdin (nothing when a person runs it by hand in a terminal)
function readStdin() {
  if (isatty(0)) return '';
  try { return readFileSync(0, 'utf8'); } catch { return ''; }
}

// only commands that talk to a target show one in their result
const ctxUsesTarget = command => !['contract', 'audit', 'gate', 'entities'].includes(command);

const isMain = (() => { try { return process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) {
  const r = await main(process.argv.slice(2));
  process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  process.exitCode = r.exit;
}