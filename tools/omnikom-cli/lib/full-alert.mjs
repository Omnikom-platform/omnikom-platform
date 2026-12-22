// full-alert.mjs: the alert job of .github/workflows/full.yml (CI-DIET). A red full run first opens one GitHub issue per owning department (the "# owner:" lines of full.yml; labels nightly-red and
// dept:<slug>; an open one gets a comment; the failing line goes in only after the client-names check, else job name and link; no issue on a -fullproof ref; a failed write is a line), then mails ALERTS_TO with the run link, the red entries and the
// commit range since the last green full.yml run (gh run list --workflow full.yml --status success). It sends through Resend with the same three
// secrets as supabase/ops/alerts.mjs (RESEND_API_KEY, LEAD_ALERT_FROM, ALERTS_TO); a missing secret is a line, not a send. On a check/*/*-fullproof
// branch the subject is marked as a test. --dry-run prints the mail and sends nothing.
// --workflow <file> (restore-drill.yml, keepalive.yml) is the same alarm for one other workflow: owners and commit range read from that file,
// and one open issue per job of it and department (labels job-red:<name> + dept:<slug>), so it never lands in the nightly's issue.
// With --green (the same alert job after a green run on master) it closes that workflow's open issues with a comment, and sends nothing.
//   node tools/omnikom-cli/lib/full-alert.mjs [--workflow <file> [--green]] --repo <owner/name> --run <id> --sha <sha> [--ref <branch>] [--dry-run]
import { createHmac } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultGh } from './ghrun.mjs';
import { REPO } from './repo.mjs';   // the repository root; OMNIKOM_REPO_ROOT in a mutant copy (a relative path out of the CLI folder points at nothing there)

const FULL = 'full.yml';
const GUARD_JSON = join(REPO, 'skills', 'programmatic-enterprise-web-performance', 'scripts', 'client-names-guard.json');
const FALLBACK_OWNER = 'head-of-operations';   // a red job with no owner line goes to the head of operations
const short = s => String(s).slice(0, 12);

export async function alertRange({ gh, repo, sha, workflow = FULL }) {
  const r = await gh(['run', 'list', '--repo', repo, '--workflow', workflow, '--status', 'success', '--json', 'databaseId,headSha,conclusion,url', '--limit', '20']);
  let rows = [];
  try { rows = r && r.ok ? JSON.parse(r.out) : []; } catch { rows = []; }
  const last = (Array.isArray(rows) ? rows : []).find(x => x.conclusion === 'success' && x.headSha && x.headSha !== sha);
  if (!last) return { from: null, to: sha, commits: null, text: `no green ${workflow} run yet; up to ${short(sha)}` };
  // the commits landed in the range, through gh api compare (the alert job has no full checkout); a failed or unparsable call gives null
  let commits = null;
  try {
    const c = await gh(['api', `repos/${repo}/compare/${last.headSha}...${sha}`, '--jq', '[.commits[] | {sha: .sha, subject: (.commit.message | split("\n")[0])}]']);
    const j = c && c.ok ? JSON.parse(c.out) : null;
    if (Array.isArray(j) && j.every(x => x && typeof x.sha === 'string')) commits = j.map(x => ({ sha: x.sha, subject: String(x.subject ?? '') }));
  } catch { commits = null; }
  return { from: last.headSha, to: sha, commits, text: `${short(last.headSha)}..${short(sha)}` };
}

// the name of a job without the "full: " every job of full.yml carries on GitHub (a matrix entry's own name: line does not hold it)
const bare = n => String(n).replace(/^"?full: /, '').replace(/"$/, '');

// the owner of each job by the name GitHub shows, less "full: ": the "# owner: <slug>" comment inside a matrix entry or under a job key, paired with the next name: line
export function ownersByName(ymlText) {
  const map = new Map();
  let owner = null;
  for (const l of String(ymlText).split(/\r?\n/)) {
    const o = /^\s*# owner: (\S+)\s*$/.exec(l);
    if (o) { owner = o[1]; continue; }
    const n = /^\s*name:\s*(.+?)\s*$/.exec(l);
    if (n && owner && !n[1].includes('${{')) { map.set(bare(n[1]), owner); owner = null; }
  }
  return map;
}

// the failing line of a job log: the last ##[error] line and the line before it, timestamps cut. null when there is none.
export function failingLine(log) {
  const lines = String(log || '').split(/\r?\n/).map(l => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z\s?/, '')).filter(l => l.trim() !== '');
  const at = lines.map(l => l.startsWith('##[error]')).lastIndexOf(true);
  if (at < 0) return null;
  return (at > 0 ? [lines[at - 1], lines[at]] : [lines[at]]).join(' | ').slice(0, 300);
}

// the client-names check for one line (the public repo): the words of the line, each HMAC-SHA256 with CLIENT_NAMES_GUARD_KEY, looked up in client-names-guard.json,
// the way skills/programmatic-enterprise-web-performance/scripts/test-client-names.mjs does it. No key (the alert job has none), an unreadable list or a key that does not
// match the list is { ok: false }: fail closed.
export async function defaultNamesCheck(line, { env = process.env, guardPath = GUARD_JSON } = {}) {
  const key = env.CLIENT_NAMES_GUARD_KEY;
  if (!key) return { ok: false, reason: 'no key' };
  try {
    const g = JSON.parse(readFileSync(guardPath, 'utf8'));
    const hm = w => createHmac('sha256', key).update(w).digest('hex');
    if (hm('guardcheckword') !== g.check) return { ok: false, reason: 'key does not match the list' };
    const names = new Set(g.names || []);
    const hit = (String(line).toLowerCase().match(/\p{L}{3,}/gu) || []).some(w => names.has(hm(w)));
    return { ok: !hit, reason: hit ? 'listed name' : '' };
  } catch (e) { return { ok: false, reason: 'list not read' }; }
}

const jobLabel = workflow => (workflow === FULL ? 'nightly-red' : 'job-red:' + workflow.replace(/\.yml$/, ''));

// -> [{ dept, title, body, labels }]: one per owning department. red: [{ name, url, line }] (line: the failing line already cleared, '' for none, null for an unreadable log)
export function alertIssues({ red, owners, runUrl, runId, workflow = FULL }) {
  const by = new Map();
  for (const j of red) { const d = owners.get(bare(j.name)) || FALLBACK_OWNER; if (!by.has(d)) by.set(d, []); by.get(d).push(j); }
  const full = workflow === FULL;
  return [...by].sort(([a], [b]) => a.localeCompare(b)).map(([dept, jobs]) => ({
    dept, labels: [jobLabel(workflow), 'dept:' + dept], title: workflow + ' red: ' + jobs.length + ' job' + (jobs.length === 1 ? '' : 's') + ' of ' + dept + ', run ' + runId,
    body: [(full ? 'The nightly full sweep is red: ' : workflow + ' is red: ') + runUrl, '', 'Red jobs of ' + dept + ':', ...jobs.map(j => '- ' + j.name + ': ' + (j.url || runUrl) + (j.line === null ? ' (log not read)' : j.line ? '\n  ' + j.line : '')), '',
      full ? "Fix it before the department's next land." : "The job's log says why. The next green run on master closes this issue."].join('\n'),
  }));
}

const LIST_MAX = 30;
function commitLines(range) {
  if (!range.from) return [];
  if (!Array.isArray(range.commits)) return ['commit list not read'];
  const lines = range.commits.slice(0, LIST_MAX).map(c => `- ${short(c.sha)} ${c.subject}`);
  if (range.commits.length > LIST_MAX) lines.push(`and ${range.commits.length - LIST_MAX} more`);
  return lines;
}

export function alertMail({ runUrl, red, range, test = false, workflow = FULL }) {
  const full = workflow === FULL;
  const subject = `${test ? 'TEST Omnikom check - please ignore ' : ''}[${workflow} red] ${red.length} entr${red.length === 1 ? 'y' : 'ies'} red, commits ${range.text}`;
  const text = [`${full ? 'The full sweep (.github/workflows/full.yml)' : `The run of .github/workflows/${workflow}`} is red: ${runUrl}`, '', 'Red entries:', ...red.map(n => `- ${n}`), '',
    `Commits since the last green ${full ? 'full run' : `${workflow} run`}: ${range.text}${range.from ? ` (git log ${range.from}..${range.to})` : ''}`, ...commitLines(range).flatMap((l, i, a) => i === 0 ? ['', l] : [l]), '', full ? 'The landing department fixes it before its next land.' : "The job's log says why."].join('\n');
  return { subject: test ? subject : subject.replace(/^/, ''), text };
}

export async function sendAlert(mail, { env = process.env, dryRun = false, fetchImpl = fetch } = {}) {
  const missing = ['RESEND_API_KEY', 'LEAD_ALERT_FROM', 'ALERTS_TO'].filter(n => !env[n]);
  if (dryRun) return { sent: false, line: 'dry run: nothing sent' };
  if (missing.length) return { sent: false, line: `alert NOT sent: these secrets are not set: ${missing.join(' ')}` };
  const res = await fetchImpl('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.LEAD_ALERT_FROM, to: [env.ALERTS_TO], subject: mail.subject, text: mail.text }), signal: AbortSignal.timeout(10000) });
  return res.ok ? { sent: true, line: 'alert sent to ALERTS_TO' } : { sent: false, line: `FAILED send: resend ${res.status}` };
}

export async function main(argv, { gh = defaultGh, env = process.env, log = console.log, ymlText, namesCheck, fetchImpl = fetch } = {}) {
  const arg = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const repo = arg('--repo'), run = arg('--run'), sha = arg('--sha'), ref = arg('--ref') || '';
  const workflow = arg('--workflow') || FULL;
  if (!repo || !run || !sha || !/^[a-z0-9-]+\.yml$/.test(workflow)) { log('usage: full-alert.mjs [--workflow <file.yml>] --repo <owner/name> --run <id> --sha <sha> [--ref <branch>] [--dry-run]'); return 2; }
  const dry = argv.includes('--dry-run');
  if (argv.includes('--green')) {
    if (workflow === FULL) { log('--green is for a --workflow other than full.yml: the nightly issues are closed by hand'); return 2; }
    return closeIssues({ gh, repo, run, workflow, dry, log });
  }
  const v = await gh(['run', 'view', String(run), '--repo', repo, '--json', 'jobs']);
  let jobs = [];
  try { jobs = JSON.parse(v.out).jobs || []; } catch { jobs = []; }
  const redJobs = jobs.filter(j => j.conclusion && !['success', 'skipped'].includes(j.conclusion));
  const red = redJobs.map(j => `${j.name} (${j.conclusion})`);
  const range = await alertRange({ gh, repo, sha, workflow });
  const test = /-fullproof$/.test(ref);
  const runUrl = `https://github.com/${repo}/actions/runs/${run}`;
  const mail = alertMail({ runUrl, red, range, test, workflow });
  log(mail.subject); log(mail.text);
  // the issues first, never fatal: a failed write prints one line and the mail still goes
  try { await writeIssues({ gh, repo, run, runUrl, redJobs, test, dry, env, log, ymlText, namesCheck, workflow }); } catch (e) { log(`issue write FAILED: ${String(e && e.message).slice(0, 120)}`); }
  const s = await sendAlert(mail, { env, dryRun: dry, fetchImpl });
  log(s.line);
  return s.sent || dry ? 0 : 1;
}

// a green run: the open issues of this workflow are closed with the run's address (every department's: all its jobs are green). Exit 1 when one stays open
async function closeIssues({ gh, repo, run, workflow, dry, log }) {
  const found = await gh(['issue', 'list', '--repo', repo, '--label', jobLabel(workflow), '--state', 'open', '--json', 'number']);
  let open = null;
  try { open = found.ok ? JSON.parse(found.out) : null; } catch { open = null; }
  if (!Array.isArray(open)) { log('issue read FAILED: ' + String(found.err).slice(0, 100)); return 1; }
  let failed = 0;
  for (const { number } of open) {
    if (dry) { log('close (dry run) #' + number); continue; }
    const c = await gh(['issue', 'close', String(number), '--repo', repo, '--comment', workflow + ' is green again: https://github.com/' + repo + '/actions/runs/' + run]);
    if (!c.ok) failed++;
    log(c.ok ? 'closed #' + number : 'issue close FAILED (#' + number + '): ' + String(c.err).slice(0, 100));
  }
  return failed ? 1 : 0;
}

async function writeIssues({ gh, repo, run, runUrl, redJobs, test, dry, env, log, ymlText, namesCheck, workflow }) {
  if (test) { log('test run, no issue'); return; }
  if (!redJobs.length) return;
  let yml = ymlText;
  if (yml === undefined) { try { yml = readFileSync(join(REPO, '.github', 'workflows', workflow), 'utf8'); } catch { yml = ''; } }
  const owners = ownersByName(yml);
  const check = namesCheck || (line => defaultNamesCheck(line, { env }));
  const red = [];
  for (const j of redJobs) {
    let line = null;   // null: the log was not read
    try {
      const r = await gh(['api', `repos/${repo}/actions/jobs/${j.databaseId}/logs`]);
      if (r && r.ok) { const l = failingLine(r.out); line = l === null ? '' : ((await check(l)).ok ? l : ''); }   // a line the names check refuses, or cannot check, is dropped: job name and link only
    } catch { line = null; }
    red.push({ name: j.name, url: j.url, line });
  }
  for (const it of alertIssues({ red, owners, runUrl, runId: run, workflow })) {
    try {
      const found = await gh(['issue', 'list', '--repo', repo, '--label', it.labels[1], '--label', it.labels[0], '--state', 'open', '--json', 'number']);
      let open = [];
      try { open = found.ok ? JSON.parse(found.out) : []; } catch { open = []; }
      if (open.length) {
        if (dry) { log(`comment (dry run) on #${open[0].number}: ${it.title}`); continue; }
        const c = await gh(['issue', 'comment', String(open[0].number), '--repo', repo, '--body', it.body]);
        if (!c.ok) log(`issue write FAILED (comment on #${open[0].number}): ${String(c.err).slice(0, 100)}`);
        continue;
      }
      if (dry) { log(`issue (dry run): ${it.title} [${it.labels.join(', ')}]`); continue; }
      for (const lb of it.labels) await gh(['label', 'create', lb, '--repo', repo, '--force']);
      const c = await gh(['issue', 'create', '--repo', repo, '--title', it.title, '--body', it.body, ...it.labels.flatMap(lb => ['--label', lb])]);
      if (!c.ok) log(`issue write FAILED (${it.dept}): ${String(c.err).slice(0, 100)}`);
    } catch (e) { log(`issue write FAILED (${it.dept}): ${String(e && e.message).slice(0, 100)}`); }
  }
}

const isMain = (() => { try { return process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exitCode = await main(process.argv.slice(2));
