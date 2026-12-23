// seo run <url or profile:<slug>> --client <slug> [--only id,id] [--from id] [--again id,id] [--module name] [--fresh] [--env-file <f>] [--json]   every mechanical step of a client SEO audit
// seo resume <url or profile:<slug>> [--only ..] [--from ..] [--module ..] [--env-file <f>] [--json]                                the same run, from its log (the client is read from it, nothing is redone)
// seo status <url or profile:<slug>> [--json]                                                                                       the coverage table from the run log; runs nothing
// seo station <url or profile:<slug>> [--station <id>] [--json]                                                              the sheet of the stations (only the steps an agent must judge): exit 0 every station CLOSED, 1 one is OPEN, 2 usage; writes {pewp}/stations/sheet.json and sheet.md
// seo rule <url or profile:<slug>> <step> --why <text> --by <who> [--json]                                                     records "not gathered" for one step in {pewp}/stations/rulings.json: exit 0 written, 1 REFUSED, 2 usage
// seo vantage status [--json] [--pewp <dir>]                                                                      SEO's vantage.mjs status, its output unchanged; its exit code too, except 4 (SKIPPED) comes back as 3
// seo ledger <repo root> [--with <root-b>] [--proof] [--checklist <dir>]                                         SEO's merge.mjs, its output and exit code unchanged (0, 2, 3)
// seo confirm-profile <pewp> --place <id> --answer yes|no|none [--link <url>] --by <name>                         SEO's confirm-profile.mjs, its output and exit code unchanged (0, 2): the staff answer to "is this the right profile?" for one place
// seo take [--once] --target staging [--worker <name>]                                                                  the laptop takes queued audit runs from staging (commands/take.mjs; beta only: the staging owner URL)
// seo google-crawl <pewp> [--urls a,b] [--port N]   SEO's google-crawl.mjs, its output and exit code unchanged (0, 2, 3, 4): does Googlebot get the real page (Rich Results Test, one tab, typed like a person)
// seo gsc-inspect <pewp> [--urls a,b]   SEO's gsc-inspect.mjs, its output and exit code unchanged (0, 2, 3, 4): the URL Inspection API for domains held in our Search Console
// seo proof-gates <cycle dir> [--verify] [--gates G1,G7] [--checklist <dir>] [--shipgate <dir>]                   SEO's proof-gates.mjs, its output and exit code unchanged (0, 1, 2)
// The steps come ONLY from SEO's manifest (skills/programmatic-enterprise-web-performance/pipeline.json, read from this repository, never from ~/.claude):
// lib/seo-manifest.mjs validates it (a bad manifest is exit 2 with every problem listed) and lib/seo-run.mjs runs it. This file adds no step, rewrites no
// reason and swallows no exit code, like commands/audit.mjs. Nothing here touches a client's site except what a manifest step does, and a run never
// calls `vantage start`. Exit: 0 when no step FAILED (a BLOCKED, WAITING or SKIPPED step is a state, not a failure), 1 when any step FAILED, 2 usage or an
// invalid manifest; seo vantage status returns the script's own lines and exit code (0 ok, 2 usage, 3 BLOCKED) except that its 4 (SKIPPED: no allowed US egress) comes
// back as 3, and a missing script is BLOCKED (3) naming it. seo run and seo resume run the skill check (commands/skill.mjs) first: a skill that is not the repository's copy is exit 2.
// ledger and proof-gates (not manifest steps) add no rule: paths become absolute against the caller's folder, a missing script is BLOCKED (3), a run past TOOL_MINUTES or with no exit code is exit 1 and one stderr line.
// In text mode (no --json) omnikom.mjs prints seoText() instead of the JSON object; vantage, ledger and proof-gates always print the script's own output.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Usage, Blocked } from '../lib/errors.mjs';
import { SLUG } from '../lib/args.mjs';
import { importRepo, repoPath } from '../lib/repo.mjs';
import { redact } from '../lib/redact.mjs';
import { result } from '../lib/ctx.mjs';
import { loadManifest as readManifest, validateManifest, hostOf, profileSlug, norm, describe, PipelineError, RUN_OPTIONS, makeVars } from '../lib/seo-manifest.mjs';
import { runSeo, statusSeo, writeSheet, STATES, NOT_RUN, HELD } from '../lib/seo-run.mjs';
import { skillCheck } from './skill.mjs';
import { takeVerb, openApprovals, approvalKind, approvalAnswersSql, approvedKinds } from './take.mjs';
import { uuidLit } from '../lib/sql.mjs';
import { defaultEnvIfThere } from '../lib/default-env.mjs';
// JOB-13 A12b2: the staff tool reads and writes the ONE run home lib-home.mjs names (the client's folder when one holds the site, else the engine's); two homes of one key = BLOCKED (3), never picked
const HOME = await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-home.mjs');
// JOB-13 A12b2d: a test hands its own skill folder (deps.seo.skillDir); with no workspace the data falls back to the engine folder, so it is told that folder. In the product skillDirOf(ctx) = <repo>/skills/<SKILL> = engineRoot of lib-home.mjs (path.resolve(<skill>/scripts, '..')): the same folder, no product path changes
export const dataOf = (url, env = process.env, skillDir) => {
  try { return HOME.runFolderOf(url, { env: skillDir && !env.PEWP_ENGINE_DIR ? { ...env, PEWP_ENGINE_DIR: skillDir } : env }).data; } catch (e) { if (e instanceof HOME.HomeError) throw new Blocked(e.message); throw e; }
};
// 'client' or 'engine': where the run of this address lies (two homes: BLOCKED in dataOf)
export const homeOfRun = (url, env, skillDir) => { dataOf(url, env, skillDir); return HOME.runFolderOf(url, { env: skillDir && !env.PEWP_ENGINE_DIR ? { ...env, PEWP_ENGINE_DIR: skillDir } : env }).home; };
import { makeRunSink } from '../lib/run-sink.mjs';
import { baselineMeasure } from '../lib/seo-month.mjs';

const VERBS = ['run', 'resume', 'status', 'vantage', 'station', 'rule', 'ledger', 'proof-gates', 'confirm-profile', 'google-crawl', 'gsc-inspect', 'take'];
const VANTAGE_VERBS = ['status'];
const VANTAGE_MINUTES = 10;
// ledger and proof-gates: one script of the skill each. what = the folder the script takes first; flags: true = a switch, 'path' = resolved to absolute, 'text' = passed as written
export const TOOL_MINUTES = { ledger: 120, 'proof-gates': 360, 'confirm-profile': 1, 'google-crawl': 60, 'gsc-inspect': 10 };   // merge re-runs every check script (600 s each); gate G4 runs claude -p
const TOOLS = {
  ledger: { script: 'merge.mjs', what: 'the repo root', flags: { with: 'path', proof: true, checklist: 'path' } },
  'proof-gates': { script: 'proof-gates.mjs', what: 'the cycle folder', flags: { verify: true, gates: 'text', checklist: 'path', shipgate: 'path' } },
  'confirm-profile': { script: 'confirm-profile.mjs', what: 'the run folder (.pewp)', flags: { place: 'text', answer: 'text', link: 'text', by: 'text' } },
  'google-crawl': { script: 'google-crawl.mjs', what: 'the run folder (.pewp)', flags: { urls: 'text', port: 'text' } },   // the live Googlebot test (Rich Results Test), in the work browser
  'gsc-inspect': { script: 'gsc-inspect.mjs', what: 'the run folder (.pewp)', flags: { urls: 'text' } },   // Google's indexed view (URL Inspection API) for domains held in our Search Console
};
export const SKILL = ['skills', 'programmatic-enterprise-web-performance'];

// the skill folder of THIS repository (a test hands its own through deps.seo.skillDir)
export const skillDirOf = ctx => (ctx.seo && ctx.seo.skillDir ? resolve(ctx.seo.skillDir) : repoPath(...SKILL));

// the repo's own key file is the env file when --env-file is not given and the file exists (the test injects ctx.seo.defaultEnvFile)

export function loadManifest(ctx, skillDir) {
  const file = join(skillDir, 'pipeline.json');
  if (!existsSync(file)) throw new Usage(`the manifest is not at ${norm(file)} (SEO's skills/programmatic-enterprise-web-performance/pipeline.json, in this repository)`);
  const read = readManifest(file);
  const problems = (read.ok ? validateManifest(read.manifest, { skillDir, repoRoot: ctx.repo }) : read).problems.map(describe);
  if (problems.length) throw new Usage(`the manifest ${norm(file)} is invalid (${problems.length} problem${problems.length === 1 ? '' : 's'}):\n${problems.map(x => `- ${x}`).join('\n')}`);
  return read.manifest;
}

const list = (name, v) => {
  if (v === undefined) return undefined;
  const ids = String(v).split(',').map(s => s.trim()).filter(Boolean);
  if (ids.length === 0) throw new Usage(`--${name} needs at least one id`);
  return ids;
};

async function vantage(ctx, skillDir) {
  const f = ctx.flags;
  const verb = ctx.positionals[2];
  if (!VANTAGE_VERBS.includes(verb)) throw new Usage(`seo vantage takes ${VANTAGE_VERBS.join(' | ')}`);
  if (ctx.positionals.length > 3) throw new Usage(`seo vantage: unexpected argument '${ctx.positionals[3]}'`);
  for (const k of Object.keys(f)) if (!['json', 'pewp'].includes(k)) throw new Usage(`seo vantage takes only --json and --pewp <dir> (got --${k})`);
  if (f.pewp !== undefined && (f.pewp === true || f.pewp === '')) throw new Usage('--pewp needs a folder');
  const script = join(skillDir, 'scripts', 'vantage.mjs');
  if (!existsSync(script)) throw new Blocked(`vantage.mjs is not at ${norm(script)}`, "SEO's scripts/vantage.mjs (work order 43) being in the repository");
  const args = [script, verb, ...(f.json ? ['--json'] : []), ...(f.pewp !== undefined ? ['--pewp', String(f.pewp)] : [])];
  const guard = await importRepo('tools/proc-guard/index.mjs');
  const r = await guard.runLimited(process.execPath, args, { cwd: skillDir, env: ctx.env, timeout: VANTAGE_MINUTES * 60000 });
  const code = typeof r.status === 'number' ? r.status : 1;
  const exit = code === 4 ? 3 : code;   // the script's 4 (SKIPPED: no allowed US egress) is BLOCKED here: a caller sees 3, the script's lines stay as they are
  const stderr = r.status === null ? `${r.stderr || ''}${r.timedOut ? `seo vantage ${verb}: stopped after ${VANTAGE_MINUTES} minutes\n` : `seo vantage ${verb}: could not run: ${String((r.error && r.error.message) || r.signal || 'no exit code')}\n`}` : r.stderr || '';
  return result(exit === 0, exit === 0 ? 'ok' : `VANTAGE-${exit}`, { exit, stdout: r.stdout || '', stderr, raw: true });
}

// seo ledger and seo proof-gates: the command line is checked, then the skill's script runs in the skill folder and its output and exit code come back as they are
async function skillTool(ctx, skillDir, verb) {
  const f = ctx.flags, tool = TOOLS[verb], folder = ctx.positionals[2];
  if (!folder) throw new Usage(`seo ${verb} needs ${tool.what}`);
  if (ctx.positionals.length > 3) throw new Usage(`seo ${verb}: unexpected argument '${ctx.positionals[3]}'`);
  const flags = [];
  for (const [k, v] of Object.entries(f)) {
    const type = Object.hasOwn(tool.flags, k) ? tool.flags[k] : null;
    if (!type) throw new Usage(`seo ${verb} takes no --${k}`);
    if (type === true) { flags.push(`--${k}`); continue; }
    if (v === true || v === '') throw new Usage(`seo ${verb}: --${k} needs a value`);
    flags.push(`--${k}`, type === 'path' ? resolve(String(v)) : String(v));
  }
  const toolFile = join(skillDir, 'scripts', tool.script);
  if (!existsSync(toolFile)) throw new Blocked(`${tool.script} is not at ${norm(toolFile)}`, `SEO's scripts/${tool.script} being in the repository`);
  const minutes = (ctx.seo && ctx.seo.toolMinutes) || TOOL_MINUTES[verb];
  const guard = await importRepo('tools/proc-guard/index.mjs');
  const r = await guard.runLimited(process.execPath, [toolFile, resolve(folder), ...flags], { cwd: skillDir, env: ctx.env, timeout: minutes * 60000 });
  // a killed process has an exit code on Windows (1) and none elsewhere, so the limit is read from timedOut
  const lost = r.timedOut || typeof r.status !== 'number';
  const exit = lost ? 1 : r.status;
  const said = !lost ? '' : r.timedOut ? `seo ${verb}: stopped after ${minutes} minutes\n` : `seo ${verb}: could not run: ${String((r.error && r.error.message) || r.signal || 'no exit code')}\n`;
  return result(exit === 0, exit === 0 ? 'ok' : `${verb.toUpperCase()}-${exit}`, { exit, stdout: r.stdout || '', stderr: (r.stderr || '') + said, raw: true });
}

// a PipelineError of the engine (a url that is not a url, a placeholder with no value) is a wrong command line: exit 2
export const seoGroup = async ctx => {
  try { return await seoVerb(ctx); } catch (e) { throw e instanceof PipelineError ? new Usage(e.message) : e; }
};
const seoVerb = async ctx => {
  const f = ctx.flags;
  const verb = ctx.positionals[1];
  if (!VERBS.includes(verb)) throw new Usage(`seo takes ${VERBS.join(' | ')}`);
  const skillDir = skillDirOf(ctx);
  if (verb === 'vantage') return vantage(ctx, skillDir);
  if (verb === 'take') return takeVerb(ctx, (slug, key) => makeVars({ url: key, client: slug, skillDir, data: dataOf(key, ctx.env, skillDir) }).pewp);   // beta: the laptop takes queued runs from staging (commands/take.mjs)
  if (Object.hasOwn(TOOLS, verb)) return skillTool(ctx, skillDir, verb);
  if (ctx.positionals.length < 3) throw new Usage(`seo ${verb} needs the site's url (or profile:<slug> for a client with no site)`);
  if (verb === 'rule' && ctx.positionals.length < 4) throw new Usage('seo rule needs the site\'s url (or profile:<slug>) and the step id');
  if (ctx.positionals.length > (verb === 'rule' ? 4 : 3)) throw new Usage(`seo ${verb}: unexpected argument '${ctx.positionals[verb === 'rule' ? 4 : 3]}'`);
  const url = ctx.positionals[2];
  if (profileSlug(url) === null) hostOf(url);   // the third word is a run key: a url, or profile:<slug> (a malformed one is the engine's PipelineError, exit 2)
  if (f.expect !== undefined) throw new Usage('seo takes no --expect: a run that can be told to match a failure is not a coverage table');
  const allowed = { run: RUN_OPTIONS, resume: ['only', 'from', 'module', 'env-file', 'json', 'client'], status: ['json'], station: ['json', 'station'], rule: ['json', 'why', 'by'] }[verb];
  // --again is this CLI's own option of seo run; the engine's RUN_OPTIONS (skill) is not changed here
  for (const k of Object.keys(f)) if (!allowed.concat(verb === 'run' ? ['again'] : []).includes(k)) throw new Usage(`seo ${verb} takes no --${k}${k === 'fresh' ? ' (a resume redoes nothing; use seo run --fresh)' : ''}`);
  if (verb === 'run' && (f.client === undefined || f.client === true || f.client === '')) throw new Usage('--client <slug> is required');
  if (f.client !== undefined && !SLUG.test(String(f.client))) throw new Usage('--client must be a slug (lowercase words joined by hyphens)');
  for (const k of ['from', 'module', 'env-file']) if (f[k] !== undefined && (f[k] === true || f[k] === '')) throw new Usage(`--${k} needs a value`);
  if (verb === 'run' || verb === 'resume') {
    const sc = ((ctx.seo && ctx.seo.skillCheck) || (() => skillCheck({ repo: ctx.repo, skillsDir: ctx.env.OMNIKOM_SKILLS_DIR || join(homedir(), '.claude', 'skills') })))();
    if (!sc.ok) throw new Usage(`skill check pewp failed: ${sc.problems.join('; ')}`);
  }
  const manifest = loadManifest(ctx, skillDir);
  if (verb === 'status') return fromData(statusSeo({ manifest, skillDir, data: dataOf(url, ctx.env, skillDir), url, client: undefined }));
  if (verb === 'station' || verb === 'rule') return stations(ctx, verb, manifest, skillDir, url);
  const held = await runWriter(ctx, manifest, skillDir, url, verb);
  const work = runSeo({
    writer: held && held.writer, manifest, skillDir, data: dataOf(url, ctx.env, skillDir), repoRoot: ctx.repo, url, client: f.client, resume: verb === 'resume', only: list('only', f.only), again: list('again', f.again), from: f.from, module: f.module,
    fresh: Boolean(f.fresh), envFile: f['env-file'] !== undefined ? resolve(f['env-file']) : defaultEnvIfThere(ctx), env: ctx.env,
    heavyScript: (ctx.seo && ctx.seo.heavyScript) || join(homedir(), '.claude', 'scripts', 'heavy.mjs'),
    kill: ctx.seo && ctx.seo.killTree, listProcs: ctx.seo && ctx.seo.listProcs, graceMs: ctx.seo && ctx.seo.graceMs,   // tests only: a killer that does nothing, a short grace
    lockWaitMin: ctx.seo && ctx.seo.lockWaitMin, lockSlackMs: ctx.seo && ctx.seo.lockSlackMs, lockReadRetryMs: ctx.seo && ctx.seo.lockReadRetryMs,   // tests only: a short wait for the machine lock
  });
  const data = held ? await held.finish(work) : await work;
  // MONTHLY-RUN: the end of a client's first full run measures once, the baseline omnikom improve is compared with (a run that waits or failed has not ended)
  if (!f.only && !f.from && !f.module && data.failed === 0 && !data.steps.some(s => s.state === 'WAITING')) {
    const dir = dataOf(url, ctx.env, skillDir), pewp = makeVars({ url, client: f.client || 'client', skillDir, data: dir }).pewp;
    const baseline = await baselineMeasure(ctx, { skillDir, url, data: dir, pewp, envFile: f['env-file'] !== undefined ? resolve(f['env-file']) : defaultEnvIfThere(ctx) });
    if (baseline) data.baseline = baseline;
  }
  return fromData(data);
};
// job 5a-2: the ONE place the run writer is built: only when OMNIKOM_RUN_ID is set (the taker's child); a local seo run writes nothing, makes no sink and no outbox file.
// The sink is the run sink (staging only); a test hands its own in ctx.seo.makeSink.
// RESUME-TAKE: a resume with a run id first claims that run for its own worker (service.run_claim, migration 71) and goes on only if the claim is granted: a refusal is one BLOCKED line (exit 3)
// before any step starts. 'held' = the taker's child (the run is already running under this worker; the taker ends it). 'claimed' = this command took it, so it also beats and ends the run.
// seo run with a run id is not claimed here: the taker's child is its only caller.
async function runWriter(ctx, manifest, skillDir, url, verb) {
  const id = ctx.env.OMNIKOM_RUN_ID;
  if (!id) return undefined;
  const { createWriter } = await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-run-writer.mjs');
  const worker = ctx.env.OMNIKOM_RUN_WORKER || (verb === 'resume' ? `resume-${hostname()}`.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80) : null);   // a resume by hand: its own worker name, never the taker's take-<host>, so a run the taker holds is refused, not 'held'
  const sink = ((ctx.seo && ctx.seo.makeSink) || makeRunSink)({ env: ctx.env, runId: id, worker });
  const pewp = dirname(statusSeo({ manifest, skillDir, data: dataOf(url, ctx.env, skillDir), url, client: undefined }).logFile);
  let claimed = false;
  if (verb === 'resume') {
    // an approval still open in the database stops the resume before the claim: nothing is claimed, no step runs (the rule is take.mjs's openApprovals)
    let steps, answers;
    try {
      steps = await sink.rows(`select step, state, detail from public.audit_run_steps where run_id = ${uuidLit(id)}`);
      answers = await sink.rows(approvalAnswersSql({ run: id }));
    } catch (e) { throw new Blocked(redact(`could not read the approvals of run ${id}: ${String((e && e.message) || e).split(/\r?\n/)[0]}`, ctx.env).slice(0, 300), 'check STAGING_DB_URL, then resume again'); }
    const { signed, changed } = approvedKinds(answers, pewp);   // the file check is take.mjs's: an approved answer whose file changed since is not signed
    const open = openApprovals(steps, signed);
    if (open.length) {
      const k = approvalKind(open[0].step);
      if (changed.has(k)) throw new Blocked(`approval ${k} is open on run ${id}: the file changed since it was approved; confirm it again, then resume`, 'confirm the approval again on the run page, then resume the run');
      throw new Blocked(`approval ${k} is open on run ${id}: confirm it first, then resume`, 'confirm the approval on the run page, then resume the run');
    }
    try { claimed = (await sink.call('run_claim', { p_run: id, p_worker: worker })) === 'claimed'; }
    catch (e) { throw new Blocked(redact(`the database refused the claim of run ${id} for worker ${worker}: ${String((e && e.message) || e).split(/\r?\n/)[0]}`, ctx.env).slice(0, 300), 'resume the run from its page (the taker claims it), or wait until its holder ends it'); }
  }
  const writer = createWriter({ sink, pewp, run: id, worker, env: ctx.env, log: line => process.stderr.write(line + '\n') });
  const end = async (state, error) => { try { await sink.call('run_end', { p_run: id, p_worker: worker, p_state: state, ...(error ? { p_error: error } : {}) }); } catch (e) { process.stderr.write(`DB: run ${id} not ended: ${String((e && e.message) || e).split(/\r?\n/)[0]}\n`); } };
  const finish = async work => {
    if (!claimed) return work;
    const timer = setInterval(() => { Promise.resolve(sink.call('run_beat', { p_run: id, p_worker: worker })).catch(() => {}); }, Number(ctx.env.OMNIKOM_TAKE_BEAT_MS) || 60000);
    timer.unref();
    let data;
    try { data = await work; } catch (e) { clearInterval(timer); await end('failed', `seo resume: ${String((e && e.message) || e).split(/\r?\n/)[0]}`.slice(0, 300)); throw e; }
    clearInterval(timer);
    await end(data.failed === 0 ? 'done' : 'failed', data.failed === 0 ? null : `seo resume: ${data.failed} steps failed`);
    return data;
  };
  return { writer, finish };
}
// station and rule: thin. The rows are statusSeo's; the sheet, its text and the rulings are lib-stations.mjs (the skill's, loaded here only when a station verb runs); this writes the files and picks the exit.
async function stations(ctx, verb, manifest, skillDir, url) {
  const f = ctx.flags;
  const L = await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-stations.mjs');
  if (L.stationsOf(manifest).length === 0) throw new Usage('the manifest declares no stations');
  if (f.station !== undefined && (f.station === true || f.station === '')) throw new Usage('--station needs a station id');
  const data = statusSeo({ manifest, skillDir, data: dataOf(url, ctx.env, skillDir), url, client: undefined });
  const dir = join(dirname(data.logFile), 'stations'), rulingsFile = join(dir, 'rulings.json');
  let rulings = {};
  if (existsSync(rulingsFile)) {
    try { rulings = JSON.parse(readFileSync(rulingsFile, 'utf8')); } catch { throw new Usage(`${norm(rulingsFile)} is not JSON`); }
    if (rulings === null || typeof rulings !== 'object' || Array.isArray(rulings)) throw new Usage(`${norm(rulingsFile)} is not an object of step id to ruling`);
  }
  const say = (ok, code, text, more = {}) => result(ok, code, { text, ...more });
  try {
    if (verb === 'rule') {
      const step = ctx.positionals[3], text = x => (x === undefined || x === true ? '' : String(x));
      const next = L.ruleStep(manifest, data.steps, rulings, { step, why: text(f.why), by: text(f.by), now: new Date().toISOString() });
      mkdirSync(dir, { recursive: true });
      writeFileSync(rulingsFile, JSON.stringify(next, null, 1) + '\n');
      return say(true, 'ok', `ruled ${step}: not gathered (${next[step].why})`, { step, ruling: next[step], file: norm(rulingsFile) });
    }
    const { sheet, text, files } = writeSheet({ manifest, rows: data.steps, rulings, pewp: dirname(data.logFile), station: f.station });   // the one function the runner uses too (VE-3a)
    return say(sheet.ok, sheet.ok ? 'ok' : 'SEO-STATION-OPEN', text, { ...sheet, files: files.map(norm) });
  } catch (e) {
    if (!(e instanceof L.StationError)) throw e;
    if (e.exit === 2) throw new Usage(e.message);
    return say(false, 'SEO-RULE-REFUSED', e.message);   // REFUSED: nothing was written
  }
}
const fromData = d => result(d.failed === 0, d.failed === 0 ? 'ok' : 'SEO-FAILED', d);

// What text mode prints (instead of the JSON object); every line passes through redact (section 5 rule 1):
//   POSITION: ...        (run and resume only, the first line: where the business position came from, which rules fire, or that it was not given)
//   seo <run|status>: <url>  client <slug>  host <host>
//   run began <time>, log <path>
//   STATE  STEP  MODULE  DETAIL            one row per step of the manifest, in its order; a WAITING row has its brief, inputs and outputs under it
//   counts: RUN n, SKIPPED n, BLOCKED n, WAITING n, PARTIAL n, FAILED n, NOT RUN n (of N steps)   then, when a rule skipped a step, SKIPPED by rule n, SKIPPED by script n   then one line per module   then, for run and resume, "not gathered by ruling n" when n > 0, then, for seo status only, the last line: finished: yes | finished: yes, n blocked from outside | finished: yes, n not gathered by ruling | finished: no (<the count by state>)
//   an error or a stop before any table: one line   ERROR <message>   (and `unblocks: ...` for a BLOCKED)
export function seoText(obj, env) {
  const d = obj.data;
  const out = [];
  if (obj.error || !d) {
    out.push(`ERROR ${obj.error || obj.code}`);
    if (obj.unblock) out.push(`unblocks: ${obj.unblock}`);
  } else if (obj.command === 'seo station' || obj.command === 'seo rule' || obj.command === 'seo take') {
    out.push(d.text);
  } else if (d.raw) {   // seo confirm-profile: the script's own line
    out.push(String(d.stdout || '').trimEnd());
  } else {
    const idw = Math.max(4, ...d.steps.map(r => r.id.length)), mw = Math.max(6, ...d.steps.map(r => r.module.length));
    if (d.position && d.position.line) out.push(d.position.line);   // the business position (lib-position.mjs), said first in a run: given, or not given and why every part is ON
    if (d.mode === 'RESUME') out.push('mode RESUME: finishing the existing run for this client (steps already done are adopted; only missing or stale steps run)');
    if (d.mode === 'FRESH') out.push(`mode FRESH: starting over (--fresh); discarded ${d.discarded.length} step(s) done before${d.discarded.length ? `: ${d.discarded.join(', ')}` : ''}`);
    out.push(`seo ${obj.command.split(' ')[1]}: ${d.url}  client ${d.client || '(no run yet)'}  host ${d.host}`);
    out.push(d.hasLog ? `run began ${d.runStartedAt}, last written ${d.updatedAt}, log ${norm(d.logFile)}` : `no run log yet (${norm(d.logFile)})`);
    out.push(`${'STATE'.padEnd(8)} ${'STEP'.padEnd(idw)} ${'MODULE'.padEnd(mw)} DETAIL`);
    for (const r of d.steps) {
      out.push(`${r.state.padEnd(8)} ${r.id.padEnd(idw)} ${r.module.padEnd(mw)} ${r.detail}${r.ruling ? ' (ruled not gathered)' : ''}${r.withoutInputs ? ` (without ${r.withoutInputs.length} input(s) of a ruled source)` : ''}`);
      for (const m of r.more) out.push(`${' '.repeat(8 + 1 + idw + 1 + mw + 1)}${m}`);
    }
    out.push(`counts: ${[...STATES, NOT_RUN, ...(d.counts[HELD] ? [HELD] : [])].map(s => `${s} ${d.counts[s]}`).join(', ')} (of ${d.total} steps)`);
    const broken = d.steps.filter(r => r.state === 'FAILED' && r.ruling).map(r => r.id);   // CHAIN-1: the run went on past a broken program; nobody takes it for missing data
    if (broken.length) out.push(`broken (a program failed, this is not missing data): ${broken.join(', ')}`);
    if (obj.command !== 'seo status' && d.notGathered > 0) out.push(`not gathered by ruling ${d.notGathered}`);   // AB-11: ruled not gathered, or skipped because every source was
    if (d.skippedBy && d.skippedBy.rule > 0) out.push(`SKIPPED by rule ${d.skippedBy.rule}, SKIPPED by script ${d.skippedBy.script}`);
    for (const [name, m] of Object.entries(d.modules)) out.push(`module ${name}: ${[...STATES, NOT_RUN, HELD].filter(s => m[s]).map(s => `${m[s]} ${s}`).join(', ')} (of ${m.total})`);
    if (obj.command === 'seo status') out.push(d.finished.done ? `finished: yes${d.finished.blockedOutside ? `, ${d.finished.blockedOutside} blocked from outside` : ''}${d.notGathered ? `, ${d.notGathered} not gathered by ruling` : ''}` : `finished: no (${d.finished.open.join(', ')})`);   // ruling 5: the last line of seo status, for every key; seo run prints none
  }
  return redact(out.join('\n'), env) + '\n';
}
