// The engine of `omnikom seo run | resume | status` (work order 41): every mechanical step of a client SEO audit, in the order SEO's manifest says.
// The manifest (lib/seo-manifest.mjs, the skill's one rule engine) is the only source of steps AND of every rule: what a step is, where its files are, what done means, what an exit code
// amounts to, what a stop is. This file adds no step, no rule, rewrites no reason a script gave and swallows no exit code, the same principle as commands/audit.mjs. What it adds is the
// order (a step runs after what it dependsOn is settled: RUN, SKIPPED, or PARTIAL with partialSettles), the pre-checks that never start a script (a missing dependency, key or input file is BLOCKED, by name), the two locks (a host is hit by
// one step at a time, heavy steps run one at a time through heavy.mjs), the spawning with its timeouts and tree kill, and the run log {pewp}/seo-run.json (the skill's lib-run.mjs reads and
// writes it), from which the coverage table is read.
// States: RUN (exit 0 AND every evidence glob holds a non-empty file written after the step started, no input is newer and the engine's notCurrent finds the evidence current: otherwise the step re-runs), SKIPPED (the manifest's rule skipWhen on a run whose run-key.json says site none, or exit 4, the script's own
// `SKIPPED: <reason>` line), BLOCKED (exit 3 with the script's `BLOCKED: <what> | unblocks: <what>` line, or a pre-check, or a stop), WAITING (an owner-browser, AI or person step: it never
// runs; it is WAITING with its brief until its outputs are written after the run began; a script that exits 3 with a NEEDS-INPUT line is WAITING too, for the owner's answers), PARTIAL (exit 0
// with `PARTIAL: <what is missing>` as the last line: what was read is kept, a resume runs the step again), FAILED (any other exit, a timeout, exit 0 without evidence). NOT RUN is the seventh
// label: a step no run has reached (filtered out by --only/--from/--module, or never started).
import { mkdirSync, readFileSync, writeFileSync, renameSync, rmSync, unlinkSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Usage } from './errors.mjs';
import { importRepo, repoPath } from './repo.mjs';
import { redact } from './redact.mjs';
import { isWaiting, makeVars, profileSlug, substitute, covers, resolveScript, globPaths, filesUnder, evidenceState, inputNewer, adoptStep, notCurrent, stepOutcome, outcomeState, runOrder, norm, SLACK_MS } from './seo-manifest.mjs';
const { readRun, writeRun } = await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-run.mjs');
const { plan: positionPlan, loadParts, PositionError, RULE_TEXT } = await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-position.mjs');   // the rules (site-none, profile-none, not-local) are lib-position.mjs's, never copied here
const NOT_GIVEN_LINE = 'POSITION: not given (site from the url; profile and reach unknown; every part ON; write it with position.mjs)';
const { wouldRunLine } = await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-run-writer.mjs');   // job 9: the "gather missing data" line
const { rulingCounts, SOURCE_RULED, buildSheet, sheetText, ruleStep, StationError } = await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-stations.mjs');   // the one test of "this ruling counts": the sheet (seo station) and this runner use the same; so is the sheet itself (writeSheet below)

export const STATES = ['RUN', 'SKIPPED', 'BLOCKED', 'WAITING', 'PARTIAL', 'FAILED'];
export const NOT_RUN = 'NOT RUN';
// CHAIN-1: a SOURCE step (time-sensitive, or an importer) that ends BLOCKED or FAILED is ruled "not gathered" by the runner itself, so it never stops the run; these steps never are.
export const AUTO_BY = 'rule, HEAD 2026-12-23';
const NEVER_RULED = new Set(['snapshot', 'checker', 'intake', 'approve-business', 'seeds', 'research', 'client-profile', 'analysis-judge', 'report-live', 'verify', 'client-copy']);
export const HELD = 'HELD';   // HOLDCOPY: a step whose manifest entry carries `hold`: never started, never a failure, finished; the row shows the hold's reason. Not in STATES (the counts line names it only when a step is held).
export const MAX_PARALLEL = 4;     // independent steps in flight at once
export const LOCK_WAIT_MIN = 120;    // HEAD 2026-12-23: two runs share the one machine lock, so a heavy step waits this long (heavy.mjs --wait-min); how long a job may HOLD it is heavy.mjs's own limit
export const LOCK_READ_RETRY_MS = 20000;   // CHAIN-1: the first wait after heavy.mjs could not read its own creation time (then twice and three times this, until the wait bound)
const LOCK_UNREAD = /^heavy: cannot read this process's creation time \(pwsh\), so the lock could not be checked; refusing to run$/m;
export const LOCK_SLACK_MS = 60000;  // heavy.mjs ends itself at the wait bound (exit 75); the runner stops it only this long after, if it is stuck
export const GRACE_MS = 15000;     // after a timeout kill, how long to wait for the process to be gone before naming it and going on
const MAX_LINE = 2000;
const WB_LIMIT_MS = 3 * 60000;     // each call of work-browser.mjs (status, open, close) is cut off after this long
const WB_NOT_OPEN = /the work browser is not open/;   // the line the skill's work-browser.mjs status prints (exit 3) when the browser is not open
const MAX_EVIDENCE = 50;           // evidence paths kept per step in the log (the count is kept whole)

const uniq = list => [...new Set(list)];
const iso = ms => new Date(ms).toISOString();
const lastLine = s => String(s || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean).at(-1) ?? null;
const clip = s => (s !== null && s.length > MAX_LINE ? s.slice(0, MAX_LINE) + ' [cut]' : s);

// One step's process, with a limit that cannot hang the run. stdout and stderr are kept apart. At `timeout` the tree is killed (`kill`, proc-guard's killTree); then
// we wait at most `graceMs` for the exit. A process still alive then is NAMED (its pid and its children's), killed once more, and the step settles anyway.
// `lock` (a heavy step, run through heavy.mjs; VE-2): { heldPattern, maxWaitMs }. The limit does not start with the process but when heavy.mjs says on stderr that it
// holds the machine lock (a line matching heldPattern): the wait for another job's lock is never on the step's clock. The wait has its own bound: heavy.mjs ends 75 by itself,
// and if no such line has come by maxWaitMs the tree is killed and the result says waitedOut (the step never ran).
// -> { status, signal, stdout, stderr, timedOut, waitedOut, error, leftover: [pid] } (leftover is empty unless the tree did not exit after the kill)
export function runStep(guard, argv, { cwd, env, timeout, graceMs, kill, listProcs, maxBuffer = 64 * 1024 * 1024, lock }) {
  return new Promise(resolve => {
    const out = [], err = [], timers = [];
    let child, size = 0, timedOut = false, waitedOut = false, settled = false, overflow = false, error = null, seen = '', gate = null;
    const finish = (status, signal, leftover = []) => {
      if (settled) return;
      settled = true;
      for (const t of timers) clearTimeout(t);
      resolve({ status: overflow ? null : status, signal, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8'), timedOut, waitedOut, error, leftover });
    };
    try { child = spawn(argv[0], argv.slice(1), { cwd, env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { error = e; finish(null, null); return; }
    const take = list => d => { size += d.length; if (size > maxBuffer) { if (!overflow) { overflow = true; error = new Error('the step printed more than 64 MB'); kill(child.pid); } return; } list.push(d); };   // killed once; its exit code is no answer (Windows ends a killed child with 1): status is null, the error says why
    const takeErr = take(err);
    const stop = () => {
      kill(child.pid);
      timers.push(setTimeout(() => {
        let left = [];
        try {
          if (guard.isAlive(child.pid)) {
            const procs = (listProcs || guard.listProcs)(child.pid);   // a test hands a fake list: the real one is a PowerShell call (netguard refuses it)
            left = [child.pid];
            for (let grew = true; grew;) { grew = false; for (const p of procs) if (!left.includes(p.pid) && left.includes(p.ppid)) { left.push(p.pid); grew = true; } }
          }
        } catch { left = guard.isAlive(child.pid) ? [child.pid] : []; }
        for (const pid of left) { try { guard.killTree(pid); } catch { /* named below; nothing more to do */ } }
        finish(null, null, left);
      }, graceMs));
    };
    // the clock is read late when this process itself was held up (a busy laptop): a step that had ended by then ended in time. One turn of the loop lets its exit in before the step is judged
    // (2026-12-23 7:43: approve-seeds had signed after 3 s, was called FAILED two minutes later, and the searches, the rivals and the plan behind it were BLOCKED)
    const armLimit = () => { timers.push(setTimeout(() => setImmediate(() => { if (settled || child.exitCode !== null || child.signalCode !== null) return; timedOut = true; stop(); }), timeout)); };
    child.stdout.on('data', take(out));
    child.stderr.on('data', d => {
      takeErr(d);
      if (gate) { seen = (seen + d.toString('utf8')).slice(-2000); if (lock.heldPattern.test(seen)) { clearTimeout(gate); gate = null; armLimit(); } }
    });
    if (lock) { gate = setTimeout(() => { gate = null; waitedOut = true; stop(); }, lock.maxWaitMs); timers.push(gate); } else armLimit();
    child.on('error', e => { error = e; finish(null, null); });
    child.on('exit', (code, signal) => { timers.push(setTimeout(() => finish(code, signal), 5000)); });   // a survivor holding a pipe must not hold the run: 5 s after the exit we go on
    child.on('close', (code, signal) => finish(code, signal));
  });
}

// ---- the non-empty files a path or glob names (a folder is read to the bottom)
const liveFiles = pattern => globPaths(pattern).flatMap(p => filesUnder(p));

// ---- the manifest's steps in the engine's run order, with their paths filled in (the engine's functions take these steps: their evidence, inputs, outputs and engines are all they read)
function prepare(manifest, vars, named = []) {
  return runOrder(manifest).steps.filter(s => !s.onDemand || named.includes(s.id)).map(s => ({   // an onDemand step is part of a run only when --only or --from names it
    id: s.id, module: s.module, what: s.what, script: s.script, waiting: isWaiting(s), heavy: s.heavy, hits: s.hits,
    needsKeys: s.needsKeys, optionalKeys: s.optionalKeys ?? [], dependsOn: s.dependsOn, after: Array.isArray(s.after) ? s.after : [], timeoutMinutes: s.timeoutMinutes, maxAgeDays: s.maxAgeDays, partialSettles: s.partialSettles === true, skipPassesOn: s.skipPassesOn === true, skipWithoutKey: typeof s.skipWithoutKey === 'string' ? s.skipWithoutKey : null,
    work: s.needsBrowser === 'work', needsBrowser: s.needsBrowser, needsAi: s.needsAi, needsPerson: s.needsPerson, engines: Array.isArray(s.engines) ? s.engines : [], hold: typeof s.hold === 'string' && s.hold.trim() ? s.hold : null, skipWhen: s.skipWhen ?? null, skipWhenPartOff: s.skipWhenPartOff ?? null, unlessSkipped: s.unlessSkipped ?? {},
    args: substitute(s.args, vars),
    inputs: substitute(s.inputs, vars), outputs: substitute(s.outputs, vars), staleOn: substitute(s.staleOn ?? [], vars),
    brief: s.brief ? substitute(s.brief, vars) : null,
    evidence: substitute(s.evidence, vars),
    rawInputs: s.inputs, rawOutputs: s.outputs,
  }));
}

// the line the table says is missing when the engine calls an exit 3 or 4 a failure (the engine decides; this is only the sentence)
const CONTRACT_LINE = { 3: 'BLOCKED: <what> | unblocks: <what>', 4: 'SKIPPED: <reason>' };
// The head's ruling (NOSITE-2-SKIP 8): a script's own BLOCKED line is from OUTSIDE only when it ENDS with ` | outside: key`, ` | outside: stop` or ` | outside: source` (after its `unblocks:` part); every other line, every other word after `outside:` and the marker anywhere but the end is INSIDE. A claim is never decided from prose.
const OUTSIDE = / \| outside: (?:key|stop|source)$/;
export const outsideLine = line => OUTSIDE.test(String(line ?? ''));
// the state a logged exit code and last line amount to (the evidence is looked at separately)
const exitState = (step, e) => outcomeState(stepOutcome(step, { code: e.exit, lastLine: e.line ?? '', output: '', evidence: null }));

function envFileVars(file) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch { throw new Usage(`--env-file is not readable: ${norm(file)}`); }
  const out = {};
  for (const l of text.split(/\r?\n/)) { const m = l.match(/^([A-Z][A-Z0-9_]*)=(.*)$/); if (m) out[m[1]] = m[2]; }
  return out;
}

// the state of the steps a filter keeps: --only (ids), --from (the step and everything that depends on it), --module; all of them must hold
export function selectSteps(steps, { only, from, module, again }) {
  const ids = steps.map(s => s.id);
  for (const id of only || []) if (!ids.includes(id)) throw new Usage(`--only: there is no step '${id}' (the steps: ${ids.join(', ')})`);
  if (from !== undefined && !ids.includes(from)) throw new Usage(`--from: there is no step '${from}' (the steps: ${ids.join(', ')})`);
  const modules = uniq(steps.map(s => s.module));
  if (module !== undefined && !modules.includes(module)) throw new Usage(`--module: there is no module '${module}' (the modules: ${modules.join(', ')})`);
  const down = new Set(from !== undefined ? [from] : []);
  for (let grew = from !== undefined; grew;) {
    grew = false;
    for (const s of steps) if (!down.has(s.id) && s.dependsOn.some(d => down.has(d))) { down.add(s.id); grew = true; }
  }
  const picked = steps.filter(s => (!only || only.includes(s.id)) && (from === undefined || down.has(s.id)) && (module === undefined || s.module === module));
  if (picked.length === 0) throw new Usage('--only, --from and --module together select no step');
  const kept = new Set(picked.map(s => s.id));
  for (const id of again || []) if (!kept.has(id)) throw new Usage(`--again: '${id}' is not one of the selected steps (the selection: ${[...kept].join(', ')})`);
  return kept;
}

// ---- the sheet of the stations (VE-3a A1): ONE function writes {pewp}/stations/sheet.json and sheet.md, for `omnikom seo station` (commands/seo.mjs) and for this runner (execute, before a step that reads the sheet starts).
// rows: the table rows (statusSeo's, or the ones made from the log entries); throws the skill's StationError for an unknown `station`. -> { sheet, text, files: [json path, md path] }
export const SHEET_INPUT = '{pewp}/stations/sheet.json';
export function writeSheet({ manifest, rows, rulings, pewp, station }) {
  const sheet = buildSheet(manifest, rows, rulings, { station }), text = sheetText(sheet), dir = `${pewp}/stations`;
  mkdirSync(dir, { recursive: true });
  putFile(`${dir}/sheet.json`, JSON.stringify(sheet, null, 1) + '\n');   // temp file + rename: a step that reads the sheet while the runner makes it again never sees half of it
  putFile(`${dir}/sheet.md`, text + '\n');
  return { sheet, text, files: [`${dir}/sheet.json`, `${dir}/sheet.md`] };
}
function putFile(file, body) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, body);
  for (let n = 0; ; n++) {
    try { return renameSync(tmp, file); } catch (e) {   // Windows: a reader that has the old file open can refuse the rename for a moment; after 400 ms the file is written in place (the run goes on; the reader still sees a whole file or the old one)
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e && e.code)) throw e;
      if (n >= 40) { writeFileSync(file, body); try { unlinkSync(tmp); } catch { /* gone */ } return; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
}

// ---- VE-3a (A3): an input of a step is written by a step's output, or it is in this short table of what is written OUTSIDE the manifest (writer file, the text that file must hold, and why).
// The test (test/seo-sheet-age.mjs) proves every input of the real manifest has a writer, and that each file named here holds `names`. Exactly these two; a third needs a reason a person signed. (research/competitors-proposed.json is no entry: the step rivals-check writes it, so a table entry would be a second writer.)
export const WRITTEN_OUTSIDE = [
  { input: SHEET_INPUT, writer: 'tools/omnikom-cli/lib/seo-run.mjs', names: 'stations/sheet.json', why: 'the runner writes it (writeSheet, the function seo station uses) after a step that reads it is saved as RUNNING and before it starts: the sheet is made from the run log, so no script of the manifest can' },
  { input: '{pewp}/phrases.tsv', writer: 'skills/programmatic-enterprise-web-performance/scripts/phrase-sheet.mjs', names: 'phrases.tsv', why: 'deliberate: a person reads and may edit the phrase sheet, so no step makes it on its own: node phrase-sheet.mjs build writes it, then the person reads it and says "sheet ok" (the prep step before phrases)' },
];
// -> [{ step, input }]: every input (as the manifest writes it) that no OTHER step's output covers (either way: the input is a file under an output folder or the other way round) and the table does not list
export function inputsWithoutWriter(manifest, table = WRITTEN_OUTSIDE) {
  const steps = manifest.steps, lone = [];
  for (const s of steps) for (const raw of s.inputs || []) {
    const written = steps.some(t => t.id !== s.id && (t.outputs || []).some(x => covers(x, raw) || covers(raw, x)));
    if (!written && !table.some(e => e.input === raw)) lone.push({ step: s.id, input: raw });
  }
  return lone;
}

// ---- the rulings (AB-11): {pewp}/stations/rulings.json, which `omnikom seo rule` writes, and the runner itself for a dead source step (CHAIN-1, ruleDeadSource). A file that is missing is no rulings; one that is not the shape `seo rule` writes
// (not JSON, or not an object of step id to ruling) is no rulings too, with a one-line problem for the log. Reading never throws.
export function readRulings(pewp) {
  const file = `${pewp}/stations/rulings.json`;
  if (!existsSync(file)) return { rulings: {}, problem: null };
  let v;
  try { v = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { return { rulings: {}, problem: `stations/rulings.json is not JSON (${String(e && e.message).split(/\r?\n/)[0].slice(0, 120)}): no ruling is used` }; }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return { rulings: {}, problem: 'stations/rulings.json is not an object of step id to ruling: no ruling is used' };
  return { rulings: v, problem: null };
}
const rulingOf = (rulings, id) => (Object.hasOwn(rulings, id) ? rulings[id] : undefined);
const failedOf = (rows, rulings) => rows.filter(r => r.state === 'FAILED' && !(r.ruling && rulingOf(rulings, r.id)?.by === AUTO_BY)).length;   // HEAD, 2026-12-23 3:36 AM: a broken source ruled "not gathered" by the written rule does not fail the run (it stays FAILED on the sheet); a ruling a person or agent wrote closes the station and does not undo the failure

// ---- VE-3a (B1): a step whose evidence was adopted and not run now says so, with the age of the evidence against the step's limit: "adopted, 3.0 days old (limit 7)". The age is read when the table is made (now minus the
// evidence date the log keeps as evidenceAt); the limit is the manifest's maxAgeDays, never changed here. A step that ran now has no `adopted` in its entry and says nothing. A log entry written before evidenceAt existed says what it said before.
const adoptedWords = (entry, step, how) => {
  if (!entry.adopted || !entry.evidenceAt || !(how === undefined || how === 'adopted' || how === 'already done')) return null;
  const days = (Math.floor(Math.max(0, Date.now() - Date.parse(entry.evidenceAt)) / 8640000) / 10).toFixed(1);
  return `adopted, ${days} days old (${typeof step.maxAgeDays === 'number' ? `limit ${step.maxAgeDays}` : 'no limit'})`;
};

// ---- one row of the table, from a step and its log entry (shared by run and status); `ruling` is this step's entry of rulings.json
const where = (skillDir, p) => { const r = relative(skillDir, p).split(sep).join('/'); return r.startsWith('..') ? norm(p) : r; };
export function rowOf(step, entry, skillDir, how, ruling, stateOf) {
  const base = { id: step.id, module: step.module };
  if (!entry) return { ...base, state: NOT_RUN, detail: 'not run yet', more: [] };
  const ev = (entry.evidence || []).map(p => where(skillDir, p));
  let state = entry.state, detail = '', more = [];
  if (state === 'RUNNING') { state = 'FAILED'; detail = `interrupted: started ${entry.startedAt}, no end was recorded; resume runs it again`; }
  else if (state === 'RUN') { const said = adoptedWords(entry, step, how) || how; detail = `${ev[0] || '(no evidence recorded)'}${(entry.evidenceCount || ev.length) > 1 ? ` (+${(entry.evidenceCount || ev.length) - 1} more)` : ''}${said ? ` [${said}]` : ''}`; }
  else if (state === 'WAITING') {
    const w = entry.waiting;
    detail = `needs ${w.who.join(' and ')}`;
    more = [`do: ${w.brief}`];
    if (w.outputs.length) more.push(`reads: ${w.inputs.length ? w.inputs.map(p => where(skillDir, p)).join(', ') : '(nothing)'}`, `write: ${w.outputs.map(p => where(skillDir, p)).join(', ')}`,
      `done when: ${w.evidence.map(p => where(skillDir, p)).join(', ')} hold non-empty files written after ${w.runStartedAt}`);
  } else if (state === 'PARTIAL') detail = `exit ${entry.exit}: ${entry.line ?? '(no output)'}`;
  else if (state === 'FAILED') detail = entry.timedOut ? `${entry.reason}${entry.line ? `; last line: ${entry.line}` : ''}` : entry.exit !== undefined && entry.exit !== null ? `exit ${entry.exit}${entry.line === null && entry.reason ? '' : `: ${entry.line ?? '(no output)'}`}${entry.reason ? ` [${entry.reason}]` : ''}` : (entry.reason || 'failed');
  else detail = entry.line ?? entry.reason ?? '';   // SKIPPED, BLOCKED: the script's own line, else the pre-check's sentence
  if (how && state !== 'RUN') detail += ` [${how}]`;   // why evidence was not taken
  const ruled = rulingCounts(ruling, { state, detail, rule: entry.rule }, step, stateOf);   // a ruling counts only for the row it was made for, and never for an approval or a row that only waits
  return { ...base, state, detail, more, ...(ruled ? { ruling: 'not gathered' } : {}), ...(entry.rule ? { rule: entry.rule } : {}), ...(Array.isArray(entry.withoutInputs) && entry.withoutInputs.length ? { withoutInputs: entry.withoutInputs } : {}), ...(entry.outside ? { outside: true } : {}), exit: entry.exit, line: entry.line ?? null, reason: entry.reason ?? null, evidence: ev, evidenceCount: entry.evidenceCount ?? ev.length, startedAt: entry.startedAt, endedAt: entry.endedAt, ...(entry.leftover ? { leftover: entry.leftover } : {}), logFile: entry.logFile ? where(skillDir, entry.logFile) : undefined, ...(entry.waiting ? { waiting: { ...entry.waiting, inputs: entry.waiting.inputs.map(p => where(skillDir, p)), outputs: entry.waiting.outputs.map(p => where(skillDir, p)) } } : {}), ...(how ? { how } : {}) };
}

export function summarize(steps, rows) {
  const counts = Object.fromEntries([...STATES, NOT_RUN].map(s => [s, 0]));
  const modules = {};
  for (const r of rows) {
    counts[r.state] = (counts[r.state] || 0) + 1;
    const m = (modules[r.module] ||= { total: 0, ...Object.fromEntries([...STATES, NOT_RUN].map(s => [s, 0])) });
    m.total++; m[r.state] = (m[r.state] || 0) + 1;
  }
  const ruledOf = state => rows.filter(r => r.state === state && r.ruling).length;
  const notGathered = rows.filter(r => r.ruling).length + rows.filter(r => r.state === 'SKIPPED' && r.rule === SOURCE_RULED).length;   // ruled not gathered, or skipped because every source was
  const skippedBy = { rule: rows.filter(r => r.state === 'SKIPPED' && r.rule).length, script: rows.filter(r => r.state === 'SKIPPED' && !r.rule).length };
  const insideBlocked = rows.filter(r => r.state === 'BLOCKED' && !r.outside && !r.ruling).length;   // the BLOCKED that is not from outside is open (a ruled step is not open); the states in the counts line's order
  const open = ['BLOCKED', 'WAITING', 'PARTIAL', 'FAILED', NOT_RUN].map(s => [s, s === 'BLOCKED' ? insideBlocked : counts[s] - ruledOf(s)]).filter(([, n]) => n > 0);
  return { counts, modules, total: rows.length, skippedBy, notGathered, finished: { done: open.length === 0, blockedOutside: rows.filter(r => r.state === 'BLOCKED' && r.outside && !r.ruling).length, open: open.map(([s, n]) => `${n} ${s}`) } };
}

// ---- status: the table from the run log, runs nothing
export function statusSeo({ manifest, skillDir, data, url, client }) {
  const vars = makeVars({ url, client: client || '', skillDir, data });
  const steps = prepare(manifest, vars);
  const logFile = `${vars.pewp}/seo-run.json`;
  const { run: log, error } = readRun(logFile);
  if (error) throw new Usage(error);
  const entries = new Map((log ? log.steps : []).map(e => [e.id, e]));
  const { rulings, problem } = readRulings(vars.pewp);
  const rows = steps.map(s => rowOf(s, entries.get(s.id), skillDir, undefined, rulingOf(rulings, s.id), id => entries.get(id)?.state ?? NOT_RUN));
  return { url, client: log ? log.client : null, host: vars.host, runStartedAt: log ? log.runStartedAt : null, updatedAt: log ? log.updatedAt : null, logFile, hasLog: Boolean(log), order: steps.map(s => s.id), steps: rows, ...summarize(steps, rows), failed: failedOf(rows, rulings), ...(problem ? { rulingsProblem: problem } : {}) };
}

// ---- run and resume
// o: { manifest, skillDir, data, repoRoot, url, client, resume, only, from, module, fresh, envFile, env, heavyScript }
export async function runSeo(o) {
  const { skillDir, data, url } = o;
  const env = o.env || process.env;
  const logFile0 = makeVars({ url, client: 'x', skillDir, data }).pewp + '/seo-run.json';
  const read = readRun(logFile0);
  if (read.error && !o.fresh) throw new Usage(read.error);
  let prior = read.run;
  let client = o.client;
  if (o.resume) {
    if (!prior) throw new Usage(`there is no run log for ${url} (${norm(logFile0)}); start with: omnikom seo run ${url} --client <slug>`);
    if (client !== undefined && client !== prior.client) throw new Usage(`--client ${client} is not the client of this run (${prior.client})`);
    client = prior.client;
  } else if (prior && prior.client !== client && !o.fresh) throw new Usage(`the run log of ${url} belongs to client '${prior.client}', not '${client}' (run with --fresh to start a new run)`);
  const slug = profileSlug(url);
  if (slug && client !== slug) throw new Usage(`the key ${url} belongs to client '${slug}', not '${client}'`);   // the key names the client: nothing is written before this
  const vars = makeVars({ url, client, skillDir, data });
  const own = (() => { try { return JSON.parse(readFileSync(`${vars.pewp}/run-key.json`, 'utf8')).key === url; } catch { return false; } })();   // this folder already holds this key's own run
  if (slug && existsSync(vars.runDir) && !own) throw new Usage(`${norm(vars.runDir)} already exists and is not the run of ${url} (it has no run-key.json for it): choose another slug, or put the folder's run-key.json back`);   // ruling 4: a slug never takes over a site's folder; nothing is written before this
  const steps = prepare(o.manifest, vars, [...(o.only || []), o.from]);
  const asleep = o.manifest.steps.filter(s => s.onDemand && !steps.some(t => t.id === s.id)).map(s => s.id);   // the onDemand steps this run does not name: their records stay in the log
  const byId = new Map(steps.map(s => [s.id, s]));
  const selected = selectSteps(steps, o);
  const wholeFresh = o.fresh && !o.only && o.from === undefined && o.module === undefined;
  // the mode (owner 2026-11-11): RESUME by default (an existing run is finished, never restarted); FRESH only with --fresh, saying what it discards
  const mode = wholeFresh ? 'FRESH' : 'RESUME';
  const discarded = wholeFresh ? steps.filter(s => (prior && prior.steps.some(e => e.id === s.id && e.state === 'RUN')) || evidenceState(s, vars, { since: 0 }).state === 'done').map(s => s.id) : [];
  if (wholeFresh) prior = null;
  // the monthly snapshot opened no browser: outside the monthly run its missing lab speed is read again
  const noLab = () => { try { return JSON.parse(readFileSync(join(JSON.parse(readFileSync(`${vars.runDir}/snapshots/latest.json`, 'utf8')).dir, '_site.json'), 'utf8')).neverBrowser === true; } catch { return false; } };
  const forcedFor = id => Boolean(o.fresh || o.from !== undefined || (o.again || []).includes(id) || (id === 'snapshot' && (!inMonth || (o.only || []).includes(id)) && noLab()));   // --again: only the named steps are redone
  const fileVars = o.envFile ? envFileVars(o.envFile) : {};
  const secrets = { ...env, ...fileVars };   // for redaction only: a value of the env file is masked like one of the environment
  const keyPresent = n => { const v = Object.hasOwn(fileVars, n) ? fileVars[n] : env[n]; return typeof v === 'string' && v !== ''; };
  // ---- the business position (BETA-POSITION): position.json is the one home and plan() (lib-position.mjs) is the one reader; run-key.json "site: none" is read only by an old folder that has no position.json
  const readJson = (f, what) => { if (!existsSync(f)) return null; try { return JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch (e) { throw new Usage(`${what} (${norm(f)}) cannot be read: ${e.message}`); } };
  const posPath = `${vars.pewp}/position.json`, posFile = readJson(posPath, 'position.json'), keyFile = readJson(`${vars.pewp}/run-key.json`, 'run-key.json');
  const oldNone = Boolean(keyFile) && keyFile.site === 'none' && keyFile.key === url;   // ruling 10: the old fact holds only for the key its run-key.json is for
  const given = posFile && typeof posFile === 'object' ? (posFile.position !== undefined ? posFile.position : posFile) : null;
  if (given && typeof given === 'object' && (slug || oldNone) && given.site !== 'none') throw new Usage(`${slug ? `the key ${url} says there is no site` : 'run-key.json says site "none"'} but position.json says ${given.site === undefined ? 'no site' : 'site ' + JSON.stringify(given.site)} (${norm(posPath)}): neither wins silently; make them agree`);
  const switches = readJson(`${vars.pewp}/switches.json`, 'switches.json') ?? [];
  const newSlug = Boolean(slug) && !o.resume && !posFile;   // a new slug run with no site writes position.json {site none} below; it is the position of this run
  const posSource = posFile ? 'position.json' : (newSlug ? 'position.json' : (oldNone ? 'run-key.json' : null));
  const position = posFile ? given : (posSource ? { site: 'none' } : null);
  const plan = (() => { try { return positionPlan(position, switches, { steps }, loadParts()); } catch (e) { if (e instanceof PositionError) throw new Usage(`position.json or switches.json in ${norm(vars.pewp)} is refused: ${e.message}`); throw e; } })();
  const planRows = new Map(plan.steps.map(r => [r.id, r])), offIds = new Set(plan.steps.filter(r => r.mode === 'OFF').map(r => r.id));
  const positionLine = !posSource ? NOT_GIVEN_LINE : posSource === 'run-key.json' ? 'POSITION: site: none, read from run-key.json (old run folder); profile and reach unknown; the rule site-none fires; write position.json with position.mjs'
    : `POSITION: given from position.json (rules fired: ${plan.fired.join(', ') || 'none'}${plan.notes.length ? '; ' + plan.notes.join(', ') : ''}${Array.isArray(switches) && switches.length ? `; ${switches.length} manager switch${switches.length === 1 ? '' : 'es'}` : ''})`;
  const positionData = { state: posSource ? 'given' : 'not given', source: posSource, fired: plan.fired, notes: plan.notes, findings: plan.findings, line: positionLine };
  const pewp = vars.pewp, logFile = `${pewp}/seo-run.json`;
  mkdirSync(`${pewp}/seo-run`, { recursive: true });
  mkdirSync(vars.work, { recursive: true });
  if (slug && !o.resume) writeFileSync(`${pewp}/run-key.json`, JSON.stringify({ key: url, client }, null, 1) + '\n');   // the key only (a resume finds it there; without it the folder is refused above); that the business has no site is position.json's
  if (newSlug) writeFileSync(posPath, JSON.stringify({ position: { site: 'none' }, answers: [] }, null, 1) + '\n');   // a new run for a client with no site: the same file position.mjs writes, never a "site" in run-key.json
  // MONTHLY-RUN: a whole full run is a new gather, so it ends what month.json holds back (lib/seo-month.mjs); a resume, and a run of named steps, leaves it
  const monthFile = `${pewp}/month.json`;
  if (!o.resume && !o.only && o.from === undefined && o.module === undefined) rmSync(monthFile, { force: true });
  const inMonth = existsSync(monthFile);
  const runStartMs = prior && Date.parse(prior.runStartedAt) ? Date.parse(prior.runStartedAt) : Date.now();
  const entries = new Map((prior ? prior.steps : []).map(e => [e.id, e]));
  const { rulings, problem: rulingsProblem } = readRulings(pewp);   // once, here: what a ruling does to the run is decided by these, never by a file read later
  const log = { version: 1, url, client, host: vars.host, runStartedAt: iso(runStartMs), updatedAt: iso(Date.now()), position: positionLine, ...(rulingsProblem ? { rulingsProblem } : {}), steps: [] };
  const readers = new Set();   // VE-3a: ids of the steps RUNNING that read the sheet; while any is, every save of the log makes the sheet again (rows and time both true), so the sheet is never stale for a reader (client-profile.mjs:62-63)
  const remakeSheet = () => writeSheet({ manifest: o.manifest, rows: steps.map(s => rowOf(s, entries.get(s.id), skillDir, undefined, rulingOf(rulings, s.id), id => entries.get(id)?.state ?? NOT_RUN)), rulings, pewp });
  // A step that reads the sheet checks it after its own start (client-profile.mjs:62-63: sheet mtime < log updatedAt blocks). Steps in flight save the log meanwhile, so each save of the log makes the sheet again, AFTER the log is written:
  // the sheet is never older than the log, and its rows show every step that ended (no file time is set by hand; that would make an old snapshot look new).
  const save = () => { log.updatedAt = iso(Date.now()); log.steps = [...steps.map(s => s.id), ...asleep].filter(id => entries.has(id)).map(id => entries.get(id)); writeRun(logFile, log); if (readers.size) remakeSheet(); };
  const guard = await importRepo('tools/proc-guard/index.mjs');
  const withEnv = repoPath('tools', 'with-env.mjs');
  const listProcs = o.listProcs;                              // tests only: a fake process list (it gets the step's pid); the real one is proc-guard's
  const kill = o.kill || guard.killTree;                      // a test hands one that does nothing, to stand for a process that survives the kill
  const graceMs = o.graceMs === undefined ? GRACE_MS : o.graceMs;
  const lockWaitMin = o.lockWaitMin === undefined ? LOCK_WAIT_MIN : o.lockWaitMin;   // how long a heavy step waits for the machine lock (heavy.mjs --wait-min); the step's own limit starts after it
  const lockSlackMs = o.lockSlackMs === undefined ? LOCK_SLACK_MS : o.lockSlackMs;
  const settled = new Map();   // id -> { entry, how }
  const why = new Map();       // id -> why existing evidence was not taken, shown on its row
  const stateOf = id => (settled.get(id).entry ? settled.get(id).entry.state : NOT_RUN);
  const rowFor = id => { const s = byId.get(id), f = settled.get(id); return rowOf(s, f.entry, skillDir, f.how || why.get(id), rulingOf(rulings, id), stateOf); };
  // a settled dependency whose ruling counts (the same test as the sheet's); the automatic ruling of a script's own skip only closes its station: the steps behind it go on as they do after any SKIPPED step
  const isRuled = id => rowFor(id).ruling === 'not gathered' && !(stateOf(id) === 'SKIPPED' && rulingOf(rulings, id).by === AUTO_BY);
  // an input that only a ruled source could have written does not hold a step back: the path is an output (the same path, or one inside an output folder) of a step that in THIS run is ruled not gathered
  // or skipped because its sources were, and of no step that RAN (that step should have written it)
  const passedOn = id => settled.has(id) && stateOf(id) === 'SKIPPED' && settled.get(id).entry.passesOn === true;   // skipPassesOn: the script itself said there is nothing to do, and its readers are owed nothing
  const owedByRuling = id => settled.has(id) && (isRuled(id) || (stateOf(id) === 'SKIPPED' && (settled.get(id).entry.rule === SOURCE_RULED || settled.get(id).entry.rule === 'no-key' || passedOn(id))));
  const ranOwed = id => settled.has(id) && stateOf(id) === 'RUN';
  const barred = id => offIds.has(id) && planRows.get(id)?.rule === 'beta';   // a reader that is not run by a program for now (engine-parts.json betaSteps)
  const fromBarred = id => barred(id) || settled.get(id)?.entry?.held === 'nothing';   // ... or a step that had nothing to read because of one
  // CHAIN-1: every input of the step could only have come from a barred reader and none is there: nothing held, so it is skipped, never blocked (a capture a person or the web reader put there is used)
  const nothingHeld = step => step.inputs.length > 0 && step.inputs.every((p, i) => { const w = writersOf(step.rawInputs[i]).filter(id => id !== step.id); return liveFiles(p).length === 0 && !runnerWrites(step, p) && w.some(fromBarred) && w.every(id => fromBarred(id) || owedByRuling(id)); });
  // "nothing but ruled sources could have put anything there": every output that is the path, lies under it or lies INSIDE it (the input is a parent folder of the output) belongs to a ruled or skipped-by-D step, there is at least one,
  // and no step that RAN has such an output (the two ran-guards say it twice on purpose: a step that ran should have made the file)
  const writesUnder = (t, raw) => t.rawOutputs.some(x => covers(x, raw));
  const writesInside = (t, raw) => t.rawOutputs.some(x => covers(raw, x));
  const waivable = (step, raw) => {
    const others = steps.filter(t => t.id !== step.id), w = others.filter(t => writesUnder(t, raw) || writesInside(t, raw)).map(t => t.id);
    const ranUnder = others.some(t => ranOwed(t.id) && writesUnder(t, raw)), ranInside = others.some(t => ranOwed(t.id) && writesInside(t, raw));
    return w.length > 0 && w.every(id => owedByRuling(id) || barred(id)) && !ranUnder && !ranInside;
  };

  const related = (a, b) => covers(a, b) || covers(b, a);
  const writersOf = raw => steps.filter(t => t.rawOutputs.some(x => related(x, raw))).map(t => t.id);
  const sheetPath = substitute(SHEET_INPUT, vars);
  const runnerWrites = (step, p) => !step.waiting && p === sheetPath;   // VE-3a (A1): the runner itself writes the sheet just before it starts a step that reads it (execute), so its absence now is not a missing input
  const offWritten = (step, raw) => { const w = writersOf(raw).filter(id => id !== step.id); return w.length > 0 && w.every(id => offIds.has(id) && planRows.get(id)?.rule === 'beta'); };   // RL-BETA-SKIP: an input whose every writer is OFF by beta (engine-parts.json betaSteps) does not block its reader; a writer OFF by a skipWhen rule still blocks unless unlessSkipped waives it
  const inputsMissing = step => step.inputs.map((p, i) => ({ p, raw: step.rawInputs[i] })).filter(({ p, raw }) => liveFiles(p).length === 0 && !offIds.has(step.unlessSkipped[raw]) && !runnerWrites(step, p) && !offWritten(step, raw));

  // a runnable step that an earlier run finished: exit 0 in the log AND the evidence, still current
  function doneBefore(step) {
    const e = entries.get(step.id);
    if (!e || e.state !== 'RUN') return null;
    if (!e.adopted && (!e.startedAt || exitState(step, e) !== 'RUN')) return null;
    const ev = evidenceState(step, vars, { since: e.adopted ? 0 : Date.parse(e.startedAt), allFresh: e.adopted && step.waiting });   // an adopted step never started: its evidence counts at any age
    const nc = ev.state === 'done' ? notCurrent(step, ev.files) : null;   // too old, or only BLOCKED records (SKILL-ADOPT-1)
    if (nc) { why.set(step.id, nc.message); return null; }
    return ev.state === 'done' && !inputNewer(step, vars, ev.files) ? ev : null;
  }
  // a waiting step whose outputs and evidence were all written after the run began
  function waitingDone(step) {
    for (const out of step.outputs) if (!liveFiles(out).some(f => f.mtimeMs >= runStartMs - SLACK_MS)) return null;
    const ev = evidenceState(step, vars, { since: runStartMs, allFresh: true });
    return ev.state === 'done' ? ev : null;
  }
  // a step the log does not know whose outputs and evidence are already there and not older than its inputs: adopted, not run again
  function adoptable(step) {
    if (entries.has(step.id)) return null;   // the log knows it (a failure stays a failure)
    const mf = o.manifest.steps.find(x => x.id === step.id);   // the prepared step does not carry datedBy: read it from the manifest as claudeMarkOf does
    const a = adoptStep(mf && typeof mf.datedBy === 'string' ? { ...step, datedBy: mf.datedBy } : step, { vars });
    if (a.notCurrent) why.set(step.id, a.reason);
    return a.ok ? { ev: evidenceState(step, vars, { since: 0 }), at: a.at } : null;
  }
  const evidenceOf = ev => uniq(ev.files.map(f => f.path));
  const runEntry = (step, ev, extra = {}) => { const all = evidenceOf(ev); return { ...extra, id: step.id, module: step.module, state: 'RUN', evidence: all.slice(0, MAX_EVIDENCE), evidenceCount: all.length }; };
  const blocked = (step, reason, outside = false) => ({ id: step.id, module: step.module, state: 'BLOCKED', exit: undefined, line: /^BLOCKED:/.test(String(reason)) ? reason : `BLOCKED: ${reason}`, reason, outside, endedAt: iso(Date.now()) });   // outside (ruling 3): a key, an engine stop, or a wait only on steps that are; a missing input file, a missing tool, a step that is not done are inside
  const skipped = (step, pr) => {   // the plan turns it off: never started; the row says why, and {pewp}/skipped/<id>.json is the fact the client copy reads (it reads files, never the log)
    const rule = pr.rule || 'manager';   // a part the manager turned OFF has no rule: rule manager, the manager's own reason
    const source = !pr.rule ? 'switches.json' : rule === 'beta' ? 'engine-parts.json' : (rule === 'site-none' && posSource === 'run-key.json' ? 'run-key.json' : 'position.json');
    const reason = !pr.rule ? pr.reason : (rule === 'site-none' ? 'the client has no site' : pr.reason);   // site-none keeps the sentence the client copy has always read
    mkdirSync(`${pewp}/skipped`, { recursive: true });
    writeFileSync(`${pewp}/skipped/${step.id}.json`, JSON.stringify({ id: step.id, rule, reason, key: url, source }, null, 1) + '\n');
    return { id: step.id, module: step.module, state: 'SKIPPED', rule, line: `SKIPPED: ${reason}${pr.rule ? ` (${source})` : ''}`, endedAt: iso(Date.now()) };
  };

  // PHRASES: a step with the mark "runsClaude" (and needsAi) is started by this runner itself, not waited for; the mark is read from the manifest (prepare() does not carry it)
  const claudeMarkOf = id => { const m = o.manifest.steps.find(x => x.id === id); return m && m.needsAi === true && m.runsClaude ? m.runsClaude : null; };
  // the decision for a step whose dependencies are all settled: { final: { entry, how, store } } or { launch: true }
  function decide(step) {
    const pr = planRows.get(step.id);   // lib-position.mjs plan(): ON, OFF (a rule or the manager) or BLOCKED (the manager turned a part ON and its fact is missing)
    if (pr && pr.mode === 'OFF') return { final: { entry: skipped(step, pr), how: null, store: true } };   // before the selection, adoption and --fresh: nothing beats the rule
    const halfOff = pr && pr.mode === 'ON' && step.skipWhenPartOff ? (pr.halves || []).find(h => h.part === step.skipWhenPartOff) : null;   // a step that is only the work of one part (capture-maps: the grid): that part off = nothing to do, SKIPPED with the part's reason, never started
    if (halfOff) return { final: { entry: skipped(step, { rule: halfOff.rule, reason: halfOff.reason }), how: null, store: true } };
    if (pr && pr.mode === 'BLOCKED') return { final: { entry: blocked(step, pr.reason), how: null, store: true } };   // nothing runs on a guessed fact; the row names the question
    if (!selected.has(step.id)) return { final: { entry: entries.get(step.id) || null, how: null, store: false } };   // not selected: neither run nor judged; the table says what the run log says, and the log is not touched
    if (step.hold) return { final: { entry: { id: step.id, module: step.module, state: HELD, line: step.hold, endedAt: iso(Date.now()) }, how: null, store: true } };   // HOLDCOPY: before any evidence, adoption or run: a held step is never started, --only and --fresh do not lift it; taking `hold` off the manifest step does
    // MONTHLY-RUN: once a client is on the monthly run, a resume never asks the AI assistants on its own: the answer of the full run stays, else a person's turn (--only or --again names the step to run it)
    if (step.hits === 'third-party:ai-engines' && inMonth && !(o.only || []).includes(step.id) && o.module === undefined && !forcedFor(step.id)) {
      const e = entries.get(step.id);
      if (e && e.state === 'RUN') return { final: { entry: e, how: 'already done', store: false } };
      const waiting = { who: ['a person'], brief: 'the monthly run asks no assistant: a person asks the two locked questions', inputs: step.inputs, outputs: step.outputs, evidence: step.evidence, runStartedAt: iso(runStartMs) };
      return { final: { entry: { id: step.id, module: step.module, state: 'WAITING', waiting, endedAt: iso(Date.now()) }, how: null, store: true } };
    }
    if (step.waiting) {
      const ev = waitingDone(step);
      if (ev) return { final: { entry: runEntry(step, ev, { startedAt: iso(runStartMs), endedAt: iso(Date.now()) }), how: 'outputs written', store: true } };
      const kept = forcedFor(step.id) ? null : doneBefore(step);   // a waiting step a run adopted stays done while it is current (SKILL-ADOPT-1 R5)
      if (kept) return { final: { entry: runEntry(step, kept, entries.get(step.id)), how: 'already done', store: false } };
    } else if (!forcedFor(step.id)) {
      const ev = doneBefore(step);
      if (ev) return { final: { entry: runEntry(step, ev, entries.get(step.id)), how: 'already done', store: false } };
    }
    if (!forcedFor(step.id)) {
      const ad = adoptable(step);
      if (ad) return { final: { entry: runEntry(step, ad.ev, { adopted: true, adoptedAt: iso(Date.now()), evidenceAt: ad.at }), how: 'adopted', store: true } };
    }
    // AB-11: a source ruled not gathered settles for its dependents; a step whose every source is ruled has nothing to work on and is skipped by rule (a RUN or SKIPPED source among them: it runs, and its script says what it can do without the rest)
    if (step.dependsOn.length > 0 && step.dependsOn.every(isRuled)) return { final: { entry: { id: step.id, module: step.module, state: 'SKIPPED', rule: SOURCE_RULED, line: `SKIPPED: its source ${step.dependsOn.join(', ')} was ruled not gathered`, endedAt: iso(Date.now()) }, how: null, store: true } };
    if (step.dependsOn.length > 0 && step.dependsOn.every(passedOn)) return { final: { entry: { id: step.id, module: step.module, state: 'SKIPPED', passesOn: true, line: `SKIPPED: nothing to work on, ${step.dependsOn.join(', ')} was skipped`, endedAt: iso(Date.now()) }, how: null, store: true } };
    const notRun = step.dependsOn.filter(d => !isRuled(d) && !(stateOf(d) === 'PARTIAL' && byId.get(d).partialSettles) && stateOf(d) !== 'RUN' && stateOf(d) !== 'SKIPPED' && !(stateOf(d) === 'BLOCKED' && claudeMarkOf(d)));   // a SKIPPED step is settled: its dependents run (what they need from it is checked as an input); so is a PARTIAL one whose manifest step says partialSettles
    if (notRun.length) {
      const what = notRun.map(d => `${d} (${stateOf(d)})`).join(', ');
      return { final: { entry: blocked(step, `BLOCKED: waits for ${what} | unblocks: ${notRun.join(', ')} reaching RUN`, notRun.every(d => settled.get(d).entry?.outside === true)), store: true } };
    }
    if (!step.waiting) {
      const lacking = step.needsKeys.filter(k => !keyPresent(k));
      if (lacking.length && step.skipWithoutKey) return { final: { entry: { id: step.id, module: step.module, state: 'SKIPPED', rule: 'no-key', line: `SKIPPED: ${lacking.length === 1 ? 'key' : 'keys'} ${lacking.join(', ')} not set; ${step.skipWithoutKey}`, endedAt: iso(Date.now()) }, how: null, store: true } };
      if (lacking.length) return { final: { entry: blocked(step, `BLOCKED: ${lacking.length === 1 ? 'key' : 'keys'} ${lacking.join(', ')} not set | unblocks: set ${lacking.length === 1 ? 'it' : 'them'} in the environment or pass --env-file with ${lacking.length === 1 ? 'it' : 'them'}`, true), store: true } };
    }
    if (nothingHeld(step)) return { final: { entry: { id: step.id, module: step.module, state: 'SKIPPED', rule: SOURCE_RULED, held: 'nothing', line: `SKIPPED: nothing held: ${step.inputs.map(p => where(skillDir, p)).join(', ')} comes from a reader that is not run by a program for now, and nobody put it there`, endedAt: iso(Date.now()) }, how: null, store: true } };
    let without = null;   // the inputs of a ruled source this step starts without (listed on its row)
    const missing = inputsMissing(step), waived = missing.filter(({ raw }) => waivable(step, raw)), gone = missing.filter(g => !waived.includes(g));
    if (waived.length) without = waived.map(({ raw }) => raw);
    if (gone.length) {
      const text = gone.map(({ p, raw }) => { const w = writersOf(raw).filter(id => id !== step.id); return `${where(skillDir, p)} (${w.length ? `written by ${w.join(', ')}` : 'no step of the manifest writes it'})`; }).join('; ');
      const unblock = uniq(gone.flatMap(({ raw }) => writersOf(raw)).filter(id => id !== step.id));
      return { final: { entry: blocked(step, `BLOCKED: missing input ${text} | unblocks: ${unblock.length ? `${unblock.join(', ')} writing it` : 'the file being put there'}`), store: true } };
    }
    if (step.waiting) {
      if (claudeMarkOf(step.id)) return { launch: true, without };   // the runner starts Claude for this step (runClaude); a failed session is BLOCKED and the steps after it still run
      const who = [step.needsBrowser === 'owner' && "the owner's browser", step.needsAi && 'an AI agent', step.needsPerson && 'a person'].filter(Boolean);
      const waiting = { who, brief: step.brief, inputs: step.inputs, outputs: step.outputs, evidence: step.evidence, runStartedAt: iso(runStartMs) };
      return { final: { entry: { id: step.id, module: step.module, state: 'WAITING', waiting, ...(without ? { withoutInputs: without } : {}), endedAt: iso(Date.now()) }, store: true } };
    }
    if (step.heavy && !existsSync(o.heavyScript)) return { final: { entry: blocked(step, `BLOCKED: heavy steps run through heavy.mjs, which is not at ${norm(o.heavyScript)} | unblocks: install it there`), store: true } };
    return { launch: true, without };
  }

  // run the script; -> the entry
  const CLAUDE_RUNNERS = { phrases: 'phrases-check.mjs', rivals: 'rivals.mjs', verify: 'verify-ai.mjs', 'business-read': 'business-read.mjs' };   // mark.runner (a name) -> the script in scripts/ that exports runClaudeStep; no runner = phrases
  // the Claude session of a runsClaude step (phrases-check.mjs or rivals.mjs runClaudeStep): while it runs the row says waiting for Claude; every failure is BLOCKED with the line the session gave
  async function runClaude(step, mark) {
    const startMs = Date.now(), base = { id: step.id, module: step.module, startedAt: iso(startMs), timeoutMinutes: step.timeoutMinutes };
    entries.set(step.id, { ...base, state: 'RUNNING', line: 'waiting for Claude' });
    save();
    const runner = mark.runner ?? 'phrases', runnerFile = Object.hasOwn(CLAUDE_RUNNERS, runner) ? CLAUDE_RUNNERS[runner] : null;   // the mark names the runner; the file comes from the table, never from manifest text
    if (!runnerFile) return { ...base, endedAt: iso(Date.now()), state: 'BLOCKED', exit: null, line: clip(`BLOCKED: the step names the Claude runner '${runner}', which the runner does not know | unblocks: use one of ${Object.keys(CLAUDE_RUNNERS).join(', ')}`), reason: 'unknown Claude runner', outside: false };
    const { runClaudeStep } = await import(pathToFileURL(join(skillDir, 'scripts', runnerFile)).href);
    const r = await runClaudeStep({ mark, skillDir, pewp, env, timeoutMs: Math.round(step.timeoutMinutes * 60000), kill });
    const done = { ...base, endedAt: iso(Date.now()) };
    if (r.state === 'WAITING') return { ...done, state: 'WAITING', line: r.line, waiting: { who: ['a Claude session'], brief: r.line, inputs: step.inputs, outputs: step.outputs, evidence: step.evidence, runStartedAt: iso(runStartMs) } };
    if (r.state === 'BLOCKED') return { ...done, state: 'BLOCKED', exit: null, line: clip(r.line), reason: clip(r.line), outside: false };
    const ev = evidenceState(step, vars, { since: startMs });
    if (ev.state !== 'done') return { ...done, state: 'FAILED', exit: 0, line: clip(r.line), reason: 'the session ended without the evidence the manifest names' };
    return { ...runEntry(step, ev, done), exit: 0, line: clip(r.line) };
  }

  async function execute(step) {
    { const mark = step.waiting ? claudeMarkOf(step.id) : null; if (mark) return runClaude(step, mark); }
    const script = resolveScript(step.script, { skillDir, repoRoot: o.repoRoot });
    let argv = [process.execPath, script, ...step.args];
    const childEnv = { ...env };
    if (barred('capture-collect')) childEnv.PEWP_NO_REAL_EDGE = '1';   // HEAD 2026-12-23: while the barred readers are off, a refusal is recorded and that is the end; no step knocks a second time through a browser
    if (o.envFile && (step.needsKeys.length || step.optionalKeys.length)) { argv = [process.execPath, withEnv, o.envFile, '--', ...argv]; childEnv.WITH_ENV_TIMEOUT_MIN = '0'; }   // the env file reaches only the steps that name a key; with-env loads the whole file into those (the per-key filter is the follow-up job); the limit is ours
    if (step.heavy) argv = [process.execPath, o.heavyScript, '--wait-min', String(lockWaitMin), '--label', `SEO run ${client}: ${step.id}`, '--', ...argv];
    const lock = step.heavy ? { heldPattern: /^heavy: running /m, maxWaitMs: Math.round(lockWaitMin * 60000) + lockSlackMs } : undefined;   // VE-2: a heavy step's clock starts when heavy.mjs holds the lock
    const startMs = Date.now();
    const base = { id: step.id, module: step.module, startedAt: iso(startMs), timeoutMinutes: step.timeoutMinutes };
    entries.set(step.id, { ...base, state: 'RUNNING' });
    save();
    const readsSheet = step.inputs.some(p => runnerWrites(step, p));
    if (readsSheet) { readers.add(step.id); remakeSheet(); }   // VE-3a (A1): after the RUNNING save, so the sheet is never older than the run log (client-profile.mjs blocks on that); an OPEN station is the step's own matter (A2)
    const logPath = `${pewp}/seo-run/${step.id}.log`, cmdLine = `$ ${argv.map(a => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}\n`;
    // CHAIN-1: a busy laptop can keep heavy.mjs from reading its own creation time (exit 75, nothing ran): wait and try this same step again, one log line per try, up to the wait bound. No other end is tried again.
    const tries = [];
    let r, unread = false;
    for (let n = 1; ; n++) {
      r = await runStep(guard, argv, { cwd: skillDir, env: childEnv, timeout: Math.round(step.timeoutMinutes * 60000), graceMs, kill, listProcs, lock });
      if (!(step.heavy && r.status === 75 && LOCK_UNREAD.test(r.stderr || ''))) break;
      const wait = (o.lockReadRetryMs === undefined ? LOCK_READ_RETRY_MS : o.lockReadRetryMs) * Math.min(n, 3);
      unread = Date.now() - startMs + wait > lockWaitMin * 60000;
      tries.push(`try ${n}: heavy.mjs could not read its creation time (pwsh), nothing ran; ${unread ? 'the wait bound is reached' : `again in ${wait / 1000} s`}\n`);
      writeFileSync(logPath, cmdLine + tries.join(''));
      if (unread) break;
      await new Promise(res => setTimeout(res, wait));
    }
    readers.delete(step.id);   // the reader has ended: later saves leave the sheet as it is
    const out = redact(r.stdout || '', secrets), err = redact(r.stderr || '', secrets);
    writeFileSync(logPath, `${cmdLine}${tries.join('')}--- stdout\n${out}\n--- stderr\n${err}\n`);
    const done = { ...base, endedAt: iso(Date.now()), logFile: logPath };
    // the machine lock was not free within the wait bound (heavy.mjs ended 75 saying so, or never spoke and the runner stopped it): the step never ran. A state the run can be resumed from, not a failure.
    const ramRefused = r.status === 75 && /^heavy: refused: .*Nothing was run\.$/m.test(err);   // heavy.mjs "refused:" is the RAM wait that ran out (it holds the lock then), not a lock wait
    const gaveUp = r.waitedOut || ramRefused || (r.status === 75 && /^heavy: gave up after .*Nothing was run\.$/m.test(err));
    if (gaveUp) {
      const secs = Math.round((Date.now() - startMs) / 1000), said = (lastLine(err) || '').replace(/^heavy: /, '');
      // waitedOut: heavy.mjs never printed its "running" line, so the step may well have started (the wording may have changed): the report must not say it was not run
      const what = r.waitedOut ? `waited ${secs} s for the machine lock; heavy.mjs never said it held the machine lock within ${lockWaitMin} min, so the step was stopped (it may have started; see its log)` : ramRefused ? `waited ${secs} s for free RAM and the step was not run (${said})` : `waited ${secs} s for the machine lock and the step was not run (${said})`;
      return { ...done, state: 'BLOCKED', exit: r.status, line: null, reason: `BLOCKED: ${what} | unblocks: the machine being free; run seo resume again`, outside: false, lockWait: true };
    }
    if (unread) return { ...done, state: 'BLOCKED', exit: r.status, line: null, reason: `BLOCKED: waited ${Math.round((Date.now() - startMs) / 1000)} s: heavy.mjs could not read this process's creation time (pwsh) in ${tries.length} tries, so the lock was not checked and the step was not run | unblocks: the machine being free; run seo resume again`, outside: false, lockWait: true };
    if (r.error && r.status === null && !r.timedOut) return { ...done, state: 'FAILED', exit: null, line: null, reason: `could not run: ${redact(String(r.error.message || r.error), secrets).slice(0, 300)}` };
    if (r.timedOut) return { ...done, state: 'FAILED', exit: r.status, timedOut: true, line: clip(redact(lastLine(err) || lastLine(out) || '', secrets) || null), ...(r.leftover.length ? { leftover: r.leftover } : {}), reason: r.leftover.length ? `timeout after ${step.timeoutMinutes} min; the process tree did not exit after the kill (pids ${r.leftover.join(', ')})` : `timeout after ${step.timeoutMinutes} min, the process tree was stopped` };
    const code = r.status === null ? -1 : r.status;
    const ev = code === 0 ? evidenceState(step, vars, { since: startMs }) : null;
    const oc = stepOutcome(step, { code, lastLine: [lastLine(err), lastLine(out)].filter(Boolean), output: `${out}\n${err}`, evidence: ev });
    const state = outcomeState(oc), line = clip(oc.line);
    if (state === 'RUN') return { ...runEntry(step, ev, done), exit: code, line };
    if (state === 'PARTIAL' || state === 'BLOCKED' || state === 'SKIPPED') return { ...done, state, exit: code, line, ...(state === 'BLOCKED' ? { outside: outsideLine(oc.line) } : {}), ...(state === 'SKIPPED' ? { skippedBy: 'script', ...(step.skipPassesOn ? { passesOn: true } : {}) } : {}) };
    // exit 3 and the owner's answers: the step is WAITING for them (the script runs again on the next resume)
    if (state === 'WAITING') return { ...done, state, exit: code, line, waiting: { who: ["the owner's answers"], brief: oc.message, inputs: [], outputs: [], evidence: [], runStartedAt: iso(runStartMs) } };
    // a failure the engine named: exit 3 or 4 without its prefix line breaks the contract, and the table names the line that is missing (never a made-up reason)
    const miss = CONTRACT_LINE[code];
    if (miss) return { ...done, state, exit: code, line: null, reason: `contract break: exit ${code} (${miss.split(':')[0]}) without a '${miss}' line` };
    return { ...done, state, exit: code, line, reason: code === 0 ? oc.message : code === 2 ? 'usage' : undefined };
  }

  // ---- the work browser (AB-9): a step with needsBrowser "work" drives it by its script. The run opens it ONCE, before the first such step starts, directly (never through heavy.mjs, no retry),
  // and closes it at the end of the run ONLY when this run opened it: one that was already open is left open and untouched. status, open and close are the skill's own work-browser.mjs;
  // its exit codes and lines are read from its header: status 0 = open, status 3 with "the work browser is not open" = closed; any other answer of status is not a closed browser and
  // blocks the work steps (the browser may be someone else's: nothing is opened or closed then).
  const wbScript = join(skillDir, 'scripts', 'work-browser.mjs');
  const wb = { openedByRun: false, opened: null, closed: null, blocked: null };
  async function wbCall(cmd) {
    const r = await runStep(guard, [process.execPath, wbScript, cmd], { cwd: skillDir, env: { ...env }, timeout: WB_LIMIT_MS, graceMs, kill });
    const line = clip(redact(lastLine(r.stdout) || lastLine(r.stderr) || (r.error ? String(r.error.message || r.error) : ''), secrets)) || '(no output)';
    return { code: r.status === null ? -1 : r.status, line };
  }
  let wbReady = null;   // the one opening of this run: a promise of true (the steps may run) or false (they are BLOCKED)
  const wbEnsure = () => (wbReady ||= (async () => {
    log.workBrowser = wb;
    const st = await wbCall('status');
    const closed = st.code === 3 && WB_NOT_OPEN.test(st.line);
    if (!closed && st.code !== 0) { wb.blocked = `BLOCKED: the work browser could not be opened (${st.line}) | unblocks: node work-browser.mjs open`; return false; }
    if (!closed) return true;   // already open: left as it is
    const op = await wbCall('open');
    if (op.code !== 0) { wb.blocked = `BLOCKED: the work browser could not be opened (${op.line}) | unblocks: node work-browser.mjs open`; return false; }
    wb.openedByRun = true;
    wb.opened = iso(Date.now());
    return true;
  })());
  async function launchWork(step) {
    if (!(await wbEnsure())) return blocked(step, wb.blocked);
    return execute(step);
  }
  let signalsDoc = [];   // sent to the board only when this run wrote it, never an older run's
  async function wbClose() {
    if (wb.openedByRun) {
      const c = await wbCall('close');
      if (c.code === 0) wb.closed = iso(Date.now()); else wb.closeFailed = c.line;
    }
    save();
  }

  // ---- the scheduler: topological, independent steps in parallel, one step per host, one heavy step at a time, one work-browser step at a time
  process.stderr.write(wouldRunLine({ steps: steps.filter(s => selected.has(s.id)), planRows, isHeld: s => !forcedFor(s.id) && !!(s.waiting ? doneBefore(s) : (doneBefore(s) || adoptable(s))), fresh: Boolean(o.fresh || o.from !== undefined) }).line + '\n');   // job 9: what a run without --fresh would run; parts off by position or manager are in neither count
  const pending = new Set(steps.map(s => s.id));
  const flying = new Map();   // id -> promise
  const hostsBusy = new Set();
  let heavyBusy = false, workBusy = false;
  const hostKey = s => (s.hits === 'none' ? null : s.hits);
  // the one writer of the automatic rulings. The file is read again first: `seo rule` may have written meanwhile; one that cannot be read is left as it is.
  const writeRuling = (id, ruling) => {
    const put = v => { if (ruling) v[id] = ruling; else delete v[id]; return v; };
    put(rulings);
    const now = readRulings(pewp);
    if (now.problem) return;
    mkdirSync(`${pewp}/stations`, { recursive: true });
    writeFileSync(`${pewp}/stations/rulings.json`, JSON.stringify(put(now.rulings), null, 1) + '\n');
  };
  // CHAIN-1: a dead source never stops the run. A ruling that already counts stands (a person's too); a later run that gathers the step takes the automatic one away.
  const ruleDeadSource = (step, entry) => {
    const mine = rulingOf(rulings, step.id);
    if (entry.state === 'RUN') { if (mine?.by === AUTO_BY) writeRuling(step.id, null); return; }
    const def = o.manifest.steps.find(x => x.id === step.id);
    // a step whose own script said SKIPPED (exit 4: no rival to compare, no property to ask) has nothing to judge either, whatever its kind (HEAD, 2026-12-23 6:00 AM)
    const bySelf = entry.state === 'SKIPPED' && !entry.rule;
    if (entry.lockWait || (entry.state !== 'BLOCKED' && entry.state !== 'FAILED' && !bySelf) || NEVER_RULED.has(step.id) || !(bySelf || def?.kind === 'time-sensitive' || /-import$/.test(step.id)) || planRows.get(step.id)?.mode === 'BLOCKED') return;   // BLOCKED by the plan = a question for a person, not a dead source
    const rows = steps.filter(s => settled.has(s.id)).map(s => rowFor(s.id)), row = rows.find(r => r.id === step.id);
    if (rulingCounts(mine, row, def, stateOf)) return;
    try {
      writeRuling(step.id, ruleStep(o.manifest, rows, rulings, { step: step.id, why: `${entry.state === 'FAILED' ? 'broken: ' : ''}${row.detail}`, by: AUTO_BY })[step.id]);
    } catch (e) { if (!(e instanceof StationError)) throw e; }   // it only waits for another step, or it is an approval
  };
  const settle = (step, final) => {
    settled.set(step.id, final);
    if (final.store && final.entry) entries.set(step.id, final.entry);
    pending.delete(step.id);
    if (final.entry && (final.store || final.how === 'already done')) ruleDeadSource(step, final.entry);
    if (o.writer) o.writer.settle(step, final.how === 'already done' ? { ...final.entry, kept: true } : final.entry);   // job 5a: the one place every step ends goes to the board too (the writer queues, never throws)
    save();
  };
  save();
  try {
  while (pending.size || flying.size) {
    let progressed = false;
    for (const step of steps) {
      if (!pending.has(step.id) || flying.has(step.id) || !step.dependsOn.every(d => settled.has(d)) || !step.after.every(a => !selected.has(a) || settled.has(a))) continue;   // after: wait until each selected listed step has ENDED in any state; a step this run does not select is never waited on
      const d = decide(step);
      if (d.final) { settle(step, d.final); progressed = true; continue; }
      const key = hostKey(step);
      if (flying.size >= MAX_PARALLEL || (key && hostsBusy.has(key)) || (step.heavy && heavyBusy) || (step.work && workBusy)) continue;
      if (key) hostsBusy.add(key);
      if (step.heavy) heavyBusy = true;
      if (step.work) workBusy = true;
      const p = (step.work ? launchWork(step) : execute(step)).catch(e => ({ id: step.id, module: step.module, state: 'FAILED', exit: null, line: null, reason: `the runner failed: ${String(e && e.message || e).slice(0, 300)}` })).then(entry => {
        if (key) hostsBusy.delete(key);
        if (step.heavy) heavyBusy = false;
        if (step.work) workBusy = false;
        flying.delete(step.id);
        settle(step, { entry: d.without ? { ...entry, withoutInputs: d.without } : entry, how: null, store: true });
      });
      flying.set(step.id, p);
      progressed = true;
    }
    if (progressed) continue;
    if (flying.size) await Promise.race(flying.values());
    else break;   // nothing can start and nothing is running: the validator rules out a cycle, so this never happens
  }
  for (const id of pending) settle(byId.get(id), { entry: { id, module: byId.get(id).module, state: 'FAILED', reason: 'the runner could not schedule this step' }, how: null, store: true });
  } finally {
    await wbClose();   // also when a step failed or the runner threw
    // AUDIT-7AM: the one file that says for every axis gathered | walled | missing, at the end of every run; it never fails a run
    try { (await importRepo('skills/programmatic-enterprise-web-performance/scripts/signals.mjs')).writeSignals(pewp); signalsDoc = ['signals.json']; }
    catch (e) { process.stderr.write(`signals.json not written: ${String(e && e.message || e).slice(0, 200)}\n`); }
  }
  let dbLine = null;   // job 5a: run-level files, then the flush; a call left in the outbox fails the run (the taker ends it failed with this line)
  if (o.writer) { await o.writer.runDocuments(['seo-run.json', 'position.json', ...signalsDoc]); dbLine = (await o.writer.finish()).line; }
  const rows = steps.map(s => rowFor(s.id));
  return { mode, discarded, url, client, host: vars.host, runStartedAt: log.runStartedAt, updatedAt: log.updatedAt, logFile, hasLog: true, order: steps.map(s => s.id), steps: rows, ...summarize(steps, rows), failed: failedOf(rows, rulings) + (dbLine ? 1 : 0), ...(dbLine ? { dbOutbox: dbLine } : {}), position: positionData, ...(rulingsProblem ? { rulingsProblem } : {}) };
}
