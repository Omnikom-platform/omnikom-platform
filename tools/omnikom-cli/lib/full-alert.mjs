// full-alert.mjs: the alert job of .github/workflows/full.yml (CI-DIET). A red full run mails ALERTS_TO with the run link, the red entries and the
// commit range since the last green full.yml run (gh run list --workflow full.yml --status success). It sends through Resend with the same three
// secrets as supabase/ops/alerts.mjs (RESEND_API_KEY, LEAD_ALERT_FROM, ALERTS_TO); a missing secret is a line, not a send. On a check/*/*-fullproof
// branch the subject is marked as a test. --dry-run prints the mail and sends nothing.
//   node tools/omnikom-cli/lib/full-alert.mjs --repo <owner/name> --run <id> --sha <sha> [--ref <branch>] [--dry-run]
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defaultGh } from './ghrun.mjs';

const short = s => String(s).slice(0, 12);

export async function alertRange({ gh, repo, sha }) {
  const r = await gh(['run', 'list', '--repo', repo, '--workflow', 'full.yml', '--status', 'success', '--json', 'databaseId,headSha,conclusion,url', '--limit', '20']);
  let rows = [];
  try { rows = r && r.ok ? JSON.parse(r.out) : []; } catch { rows = []; }
  const last = (Array.isArray(rows) ? rows : []).find(x => x.conclusion === 'success' && x.headSha && x.headSha !== sha);
  if (!last) return { from: null, to: sha, commits: null, text: `no green full.yml run yet; up to ${short(sha)}` };
  // the commits landed in the range, through gh api compare (the alert job has no full checkout); a failed or unparsable call gives null
  let commits = null;
  try {
    const c = await gh(['api', `repos/${repo}/compare/${last.headSha}...${sha}`, '--jq', '[.commits[] | {sha: .sha, subject: (.commit.message | split("\n")[0])}]']);
    const j = c && c.ok ? JSON.parse(c.out) : null;
    if (Array.isArray(j) && j.every(x => x && typeof x.sha === 'string')) commits = j.map(x => ({ sha: x.sha, subject: String(x.subject ?? '') }));
  } catch { commits = null; }
  return { from: last.headSha, to: sha, commits, text: `${short(last.headSha)}..${short(sha)}` };
}

const LIST_MAX = 30;
function commitLines(range) {
  if (!range.from) return [];
  if (!Array.isArray(range.commits)) return ['commit list not read'];
  const lines = range.commits.slice(0, LIST_MAX).map(c => `- ${short(c.sha)} ${c.subject}`);
  if (range.commits.length > LIST_MAX) lines.push(`and ${range.commits.length - LIST_MAX} more`);
  return lines;
}

export function alertMail({ runUrl, red, range, test = false }) {
  const subject = `${test ? 'TEST Omnikom check - please ignore ' : ''}[full.yml red] ${red.length} entr${red.length === 1 ? 'y' : 'ies'} red, commits ${range.text}`;
  const text = [`The full sweep (.github/workflows/full.yml) is red: ${runUrl}`, '', 'Red entries:', ...red.map(n => `- ${n}`), '',
    `Commits since the last green full run: ${range.text}${range.from ? ` (git log ${range.from}..${range.to})` : ''}`, ...commitLines(range).flatMap((l, i, a) => i === 0 ? ['', l] : [l]), '', 'The landing department fixes it before its next land.'].join('\n');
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

export async function main(argv, { gh = defaultGh, env = process.env, log = console.log } = {}) {
  const arg = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const repo = arg('--repo'), run = arg('--run'), sha = arg('--sha'), ref = arg('--ref') || '';
  if (!repo || !run || !sha) { log('usage: full-alert.mjs --repo <owner/name> --run <id> --sha <sha> [--ref <branch>] [--dry-run]'); return 2; }
  const v = await gh(['run', 'view', String(run), '--repo', repo, '--json', 'jobs']);
  let jobs = [];
  try { jobs = JSON.parse(v.out).jobs || []; } catch { jobs = []; }
  const red = jobs.filter(j => j.conclusion && !['success', 'skipped'].includes(j.conclusion)).map(j => `${j.name} (${j.conclusion})`);
  const range = await alertRange({ gh, repo, sha });
  const mail = alertMail({ runUrl: `https://github.com/${repo}/actions/runs/${run}`, red, range, test: /-fullproof$/.test(ref) });
  log(mail.subject); log(mail.text);
  const s = await sendAlert(mail, { env, dryRun: argv.includes('--dry-run') });
  log(s.line);
  return s.sent || argv.includes('--dry-run') ? 0 : 1;
}

const isMain = (() => { try { return process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exitCode = await main(process.argv.slice(2));
