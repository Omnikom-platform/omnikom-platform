// omnikom improve <host> [--yes] [--env-file <f>] [--json]   the monthly run of a live client: the same questions measured again, two months compared, the
// result handed to the return loop. Without --yes it says what it will ask, how many requests and how many minutes, and does nothing: no sign-off, no request.
// With --yes: a new dated AI sitting for the same locked questions, the monthly steps (lib/seo-month.mjs MONTHLY) in the client's own folder, measure, iterate.
// No step here decides who the client is, its questions, its rivals or its plan, and none reads a results page; what a person looks up is listed as waiting.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Usage, Blocked } from '../lib/errors.mjs';
import { result } from '../lib/ctx.mjs';
import { redact } from '../lib/redact.mjs';
import { hostOf, makeVars } from '../lib/seo-manifest.mjs';
import { runSeo } from '../lib/seo-run.mjs';
import { defaultEnvIfThere } from '../lib/default-env.mjs';
import { skillCheck } from './skill.mjs';
import { skillDirOf, loadManifest, dataOf, homeOfRun } from './seo.mjs';
import { MONTHLY, planMonth, planLines, runTool, waiting, repliesIn, measureAndIterate, startMonth, monthlyManifest, plainEnd, partsOf } from '../lib/seo-month.mjs';

const json = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };

export const improve = async ctx => {
  const f = ctx.flags, word = ctx.positionals[1];
  if (!word) throw new Usage("improve needs the site's host, e.g. omnikom improve example.com");
  if (ctx.positionals.length > 2) throw new Usage(`improve: unexpected argument '${ctx.positionals[2]}'`);
  for (const k of Object.keys(f)) if (!['yes', 'json', 'env-file'].includes(k)) throw new Usage(`improve takes only --yes, --env-file <f> and --json (got --${k})`);
  if (f['env-file'] === true || f['env-file'] === '') throw new Usage('--env-file needs a value');
  const asked = /^https?:\/\//i.test(word) ? word : `https://${word}/`;
  try { hostOf(asked); } catch (e) { throw new Usage(e.message); }
  // only the client's own folder: the engine's folder is never a monthly client
  if (homeOfRun(asked, ctx.env, skillDirOf(ctx)) !== 'client') throw new Blocked(`no client folder holds a run of ${word}`, `a first full run: omnikom seo run ${asked} --client <slug>`);
  const skillDir = skillDirOf(ctx), manifest = loadManifest(ctx, skillDir), data = dataOf(asked, ctx.env, skillDir);
  const pewp = makeVars({ url: asked, client: 'client', skillDir, data }).pewp;
  const log = json(join(pewp, 'seo-run.json'));
  if (!log || !log.url || !log.client) throw new Blocked(`no full run of ${word} is on file`, `a first full run: omnikom seo run ${asked} --client <slug>`);
  if (hostOf(log.url) !== hostOf(asked)) throw new Blocked(`the run on file was made for ${log.url}, not for ${word}`, 'name the host the run was made for');
  const plan = planMonth({ manifest, pewp, root: dirname(pewp), log });
  if (!f.yes) return result(true, 'PLAN', { lines: [...planLines(plan, log.url), `To run it: omnikom improve ${word} --yes`], plan, ran: false });

  const sc = ((ctx.seo && ctx.seo.skillCheck) || (() => skillCheck({ repo: ctx.repo, skillsDir: ctx.env.OMNIKOM_SKILLS_DIR || join(homedir(), '.claude', 'skills') })))();
  if (!sc.ok) throw new Usage(`skill check pewp failed: ${sc.problems.join('; ')}`);
  const envFile = f['env-file'] !== undefined ? resolve(f['env-file']) : defaultEnvIfThere(ctx);
  const open = [], done = [], record = startMonth(pewp);
  // 1. the sitting first: the runner fills the {sitting} of its paths when it starts
  if (plan.aiLocked) {
    const s = await runTool(ctx, skillDir, 'ai-oneshot.mjs', ['lock', log.url, '--new-sitting', '--cwd', data], null, 2);
    if (s.exit === 0) done.push(s.out.split(/\r?\n/)[0]); else open.push(`AI sitting not opened: ${s.out}`);
  }
  // 2. the monthly steps, redone, in the client's own folder
  const only = MONTHLY.filter(id => manifest.steps.some(s => s.id === id));
  const run = await runSeo({
    manifest: monthlyManifest(manifest), skillDir, data, repoRoot: ctx.repo, url: log.url, client: log.client, resume: true, only, again: only, envFile, env: ctx.env,
    heavyScript: (ctx.seo && ctx.seo.heavyScript) || join(homedir(), '.claude', 'scripts', 'heavy.mjs'),
  }).catch(e => { record(); throw e; });
  const mine = run.steps.filter(x => only.includes(x.id));
  for (const r of mine) if (r.state === 'RUN' || r.state === 'SKIPPED') done.push(`${r.id}: ${r.state}`); else open.push(`${r.id}: ${r.state} ${r.detail || r.line || ''}`);
  // 3. what a person already saved is counted (no request), then the measure and the return loop
  if (repliesIn(pewp) && existsSync(join(skillDir, 'scripts', 'ai-oneshot.mjs'))) {
    const c = await runTool(ctx, skillDir, 'ai-oneshot.mjs', ['count', log.url, '--cwd', data], null, 5);
    if (c.exit !== 0) open.push(`AI replies not counted: ${c.out}`);
  }
  const m = await measureAndIterate(ctx, { skillDir, url: log.url, data, pewp, envFile });
  for (const [name, r] of [['measure', m.measure], ['iterate', m.iterate]]) if (r) (r.exit === 0 ? done : open).push(`${name}: ${r.exit === 0 ? '' : `exit ${r.exit} `}${r.line}`);
  if (!m.iterate && m.measure.exit === 0) open.push('iterate: not run, it needs two measure runs');
  record();
  const person = waiting(pewp, plan);
  open.push(...m.open, ...person);
  const end = plainEnd({ ran: mine.map(x => ({ id: x.id, state: x.state })), parts: m.measure.exit === 0 ? partsOf(pewp) : {}, sitting: person.some(x => x.startsWith('AI:')), searches: plan.searches.length, measured: m.measure.exit === 0, iterated: m.iterate?.exit === 0 });
  const failed = m.measure.exit !== 0 || (m.iterate && m.iterate.exit === 1) || mine.some(x => x.state === 'FAILED');
  const lines = [`improve ${log.url}: ran`, ...done.map(x => `  done  ${x}`), ...(m.note ? [m.note] : []), 'Still open:', ...(open.length ? open.map(x => `  ${x}`) : ['  nothing']), ...end];
  return result(!failed, failed ? 'IMPROVE-FAILED' : 'ok', { lines, plan, ran: true, done, open, questions: m.note });
};

export const improveText = (obj, env) => {
  const d = obj.data;
  if (!d || !d.lines) return `ERROR ${redact(obj.error || obj.code, env)}${obj.unblock ? `\nunblocks: ${redact(obj.unblock, env)}` : ''}\n`;
  return d.lines.map(l => redact(l, env)).join('\n') + '\n';
};
