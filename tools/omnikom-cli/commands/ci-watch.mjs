// ci-watch poll [--once] | next --to <name> | --all [--max-hours 12] | install | stop | status   --state-dir <dir>
// One line per completed ci run of a check/ or land/ branch, to the department that owns it and to the head (PACE-WATCH). poll runs under the logon task: it reads
// gh api actions/runs every 60 s and appends to <dir>/ci-events.jsonl; next prints every unread line of one subscriber (cursor-<name>.json) and waits when there is none.
// The state dir holds ci-routes.tsv (<glob> TAB <session>, first match, '#' comments; the row `head` TAB <session> names the head: unmapped branches go there, no name is in this code), ci-state.json, ci-events.jsonl, ci-watch.log (500 lines), ci-watch.lock, cursor-*.json.
// Seams: ctx.gh (fake gh), ctx.now (seconds), ctx.sleep, ctx.alive (pid check), ctx.out (what next prints), ctx.spawn (powershell). Exit 0, 2 usage, 3 BLOCKED.
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, renameSync, existsSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hostname } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Usage, Blocked } from '../lib/errors.mjs';
import { result } from '../lib/ctx.mjs';
import { need } from '../lib/args.mjs';
import { redact } from '../lib/redact.mjs';
import { looksLikeNetworkFailure } from './land.mjs';

const REPO = 'Omnikom-platform/omnikom-platform';
const DAY = 86400, STALE_S = 600, LOCK_S = 300, GOOD = ['success', 'skipped', 'neutral'];
const iso = s => new Date(s * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const lines = f => (existsSync(f) ? readFileSync(f, 'utf8') : '').split('\n').filter(Boolean);
const first = t => String(t || '').split('\n')[0].trim().slice(0, 200);
const files = dir => ({ routes: join(dir, 'ci-routes.tsv'), state: join(dir, 'ci-state.json'), events: join(dir, 'ci-events.jsonl'), log: join(dir, 'ci-watch.log'), lock: join(dir, 'ci-watch.lock') });
const logLine = (ctx, p, text) => writeFileSync(p.log, [...lines(p.log), `${iso(ctx.now())} ${redact(text, ctx.env)}`].slice(-500).join('\n') + '\n');

// the head's session name: the row `head` of ci-routes.tsv; null when the file or the row is missing
const headOf = p => { for (const l of lines(p.routes)) { const [k, who] = l.split('\t'); if (k === 'head' && who && who.trim()) return who.trim(); } return null; };
const needHead = p => { if (!headOf(p)) throw new Blocked(`${p.routes} has no head row`, 'add a row: head TAB <the head\'s session name>'); };

function route(p, branch) {
  for (const l of lines(p.routes)) {
    const [glob, who] = l.split('\t');
    if (!l.startsWith('#') && glob !== 'head' && who && new RegExp('^' + glob.trim().split('*').map(s => s.replace(/[.+?^\${}()|[\]\\]/g, '\\$&')).join('.*') + '$').test(branch)) return { to: who.trim(), unmapped: false };
  }
  return { to: headOf(p), unmapped: true };
}

// the lock: created with 'wx' before gh is read; a live pid on this host with a beat under 5 min keeps it; a stale one is renamed aside and created again
function takeLock(ctx, p) {
  const alive = ctx.alive || (pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } });
  const mine = { pid: process.pid, host: hostname(), startedAt: iso(ctx.now()), beatAt: iso(ctx.now()) };
  const held = h => { const e = `ci-watch poll already runs (pid ${h.pid} since ${h.startedAt})`; logLine(ctx, p, 'BLOCKED: ' + e); return new Blocked(e); };
  let h = {};
  for (let i = 0; i < 2; i++) {
    try { writeFileSync(p.lock, JSON.stringify(mine), { flag: 'wx' }); return mine; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    const raw = existsSync(p.lock) ? readFileSync(p.lock, 'utf8') : '';
    h = readJson(p.lock, {});
    if (!raw && Date.now() - (() => { try { return statSync(p.lock).mtimeMs; } catch { return 0; } })() < 5000) throw held({ pid: '?', startedAt: 'just now' });   // created, not yet written: a live taker, not a stale lock
    if (h.host === hostname() && alive(h.pid) && ctx.now() - Date.parse(h.beatAt) / 1000 < LOCK_S) throw held(h);
    const aside = `${p.lock}.stale-${h.pid}`;
    try { renameSync(p.lock, aside); } catch { continue; }   // another taker moved it first
    if (readFileSync(aside, 'utf8') !== raw) { try { writeFileSync(p.lock, readFileSync(aside, 'utf8'), { flag: 'wx' }); } catch { /* taken again */ } throw held(readJson(p.lock, h)); }   // that was a live taker's new lock
    logLine(ctx, p, `stale lock of pid ${h.pid} taken over`);
  }
  throw held(h);
}

async function pollOnce(ctx, p) {
  const now = ctx.now(), st = readJson(p.state, null), seen = new Set(st && st.seen);
  const save = at => writeFileSync(p.state, JSON.stringify({ lastPollAt: at, seen: [...seen].slice(-2000) }));
  const ask = async args => { const r = await ctx.gh(args); if (!r || !r.ok) throw new Error(`gh failed${looksLikeNetworkFailure(r && r.err) ? ' (network, unknown)' : ''}: ${first(r && (r.err || r.out)) || 'no answer'}`); return r.out; };
  try {
    const since = iso((st ? st.lastPollAt : now) - DAY);
    const runs = (await ask(['api', `repos/${REPO}/actions/runs?created=%3E%3D${since}&per_page=100`, '--paginate', '--jq', '.workflow_runs[]'])).split('\n').filter(Boolean).map(l => JSON.parse(l))
      .filter(r => ((r.name === 'ci' && /^(check|land)\//.test(r.head_branch)) || (r.name === 'full' && (r.head_branch === 'master' || /^check\/.+-fullproof$/.test(r.head_branch)))) && r.status === 'completed')
      .sort((a, b) => (a.updated_at < b.updated_at ? -1 : a.updated_at > b.updated_at ? 1 : 0));
    for (const r of runs) {
      const key = `${r.id}:${r.run_attempt}`;
      if (seen.has(key)) continue;
      if (st) {
        const jobs = JSON.parse(await ask(['api', `repos/${REPO}/actions/runs/${r.id}/attempts/${r.run_attempt}/jobs`, '--jq', '.jobs']));
        const ok = j => GOOD.includes(j.conclusion), bad = jobs.filter(j => ['failure', 'timed_out', 'startup_failure', 'action_required'].includes(j.conclusion)).map(j => j.name);
        const kind = r.conclusion === 'success' || (GOOD.includes(r.conclusion) && jobs.every(ok)) ? 'GREEN' : r.conclusion === 'cancelled' ? 'CANCELLED' : 'RED';
        const { to, unmapped } = route(p, r.head_branch), green = jobs.filter(ok).length;
        const line = `CI ${kind} ${r.name === 'full' ? 'full ' : ''}${r.head_branch} run ${r.id} attempt ${r.run_attempt} sha ${String(r.head_sha).slice(0, 8)} ${green}/${jobs.length} green${bad.length ? `, failed: ${bad.slice(0, 3).join(', ')}${bad.length > 3 ? ` +${bad.length - 3} more` : ''}` : ''} to=${to}${unmapped ? ' UNMAPPED' : ''}`;
        appendFileSync(p.events, JSON.stringify({ at: iso(ctx.now()), to, kind, workflow: r.name, branch: r.head_branch, run: r.id, attempt: r.run_attempt, sha: r.head_sha, green, total: jobs.length, failed: bad, updated: r.updated_at, line }) + '\n');
      }
      seen.add(key);
      save(st ? st.lastPollAt : now);   // after the append; lastPollAt moves only when the whole poll worked
    }
    save(now);
    return true;
  } catch (e) { logLine(ctx, p, e.message); return false; }
}

async function poll(ctx, p) {
  const once = ctx.flags.once === true;
  needHead(p);
  takeLock(ctx, p);
  const release = () => rmSync(p.lock, { force: true });
  if (!once) for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => { release(); process.exit(0); });
  let ok;
  try {
    for (;;) {
      ok = await pollOnce(ctx, p);
      writeFileSync(p.lock, JSON.stringify({ ...readJson(p.lock, {}), beatAt: iso(ctx.now()) }));
      if (once) break;
      await ctx.sleep(60000);
    }
  } finally { release(); }
  return result(true, 'ok', { lines: [ok ? 'polled' : 'poll failed (see ci-watch.log)'] });
}

// every unread line of one subscriber at once; the cursor (lines of ci-events.jsonl already read) is written only after they are printed
async function next(ctx, p, dir) {
  const all = ctx.flags.all === true, who = all ? 'ALL' : need(ctx.flags, 'to');
  if (!/^[\w.-]+$/.test(who)) throw new Usage('--to is a session name');
  const cf = join(dir, `cursor-${who}.json`), t0 = ctx.now(), hours = Number(ctx.flags['max-hours'] || 12);
  const out = ctx.out || (t => new Promise(r => process.stdout.write(t, r)));
  for (;;) {
    const cur = readJson(cf, { n: 0, stale: false }), now = ctx.now(), polled = readJson(p.state, {}).lastPollAt;
    const stale = polled !== undefined && now - polled > STALE_S, evs = lines(p.events);
    const says = stale && !cur.stale ? [`CI-WATCH STALE: no good poll since ${iso(polled)} (${Math.floor((now - polled) / 60)} min); last error: ${(lines(p.log).pop() || '(none)').replace(/^\S+ /, '')}`] : [];
    const text = says.length ? says : [...(cur.stale && !stale ? ['CI-WATCH BACK'] : []), ...evs.slice(cur.n).map(l => JSON.parse(l)).filter(e => all || e.to === who).map(e => e.line)];
    if (text.length) {
      await out(text.join('\n') + '\n');
      writeFileSync(cf + '.tmp', JSON.stringify({ n: says.length ? cur.n : evs.length, stale }));
      renameSync(cf + '.tmp', cf);
      return result(true, 'ok', { lines: [] });
    }
    if (stale !== cur.stale || evs.length !== cur.n) writeFileSync(cf, JSON.stringify({ n: evs.length, stale }));
    if (now - t0 >= hours * 3600) return result(true, 'ok', { lines: [`CI-WATCH QUIET ${hours} h`] });
    await ctx.sleep(15000);
  }
}

const TASK = "-TaskPath '\\Omnikom\\' -TaskName 'CI watch'";
const ps = (ctx, text) => ctx.spawn('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(text, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true, timeout: 60000 });

export async function ciWatchGroup(ctx) {
  const verb = ctx.positionals[1];
  if (!['poll', 'next', 'install', 'stop', 'status'].includes(verb)) throw new Usage('ci-watch poll [--once] | next --to <name> | --all [--max-hours 12] | install | stop | status   --state-dir <dir>');
  const dir = resolve(need(ctx.flags, 'state-dir')), p = files(dir);
  mkdirSync(dir, { recursive: true });
  if (verb === 'poll') return poll(ctx, p);
  if (verb === 'next') return next(ctx, p, dir);
  if (verb === 'install') {
    if (!existsSync(p.routes)) throw new Blocked(`${p.routes} is missing`, 'write ci-routes.tsv (<glob> TAB <session> per line, and the row: head TAB <session>) first');
    needHead(p);
    const args = `--headless "${process.execPath}" "${fileURLToPath(new URL('../omnikom.mjs', import.meta.url))}" ci-watch poll --state-dir "${dir}"`.replace(/'/g, "''");
    // Register-ScheduledTask, not schtasks /create (Access is denied unelevated); conhost --headless so no window opens; restarts 3 times, 1 min apart, no time limit
    const r = ps(ctx, `$a=New-ScheduledTaskAction -Execute 'conhost.exe' -Argument '${args}';$t=New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME;$s=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1);Register-ScheduledTask ${TASK} -Action $a -Trigger $t -Settings $s -Force|Out-Null`);
    if (r.status !== 0) throw new Blocked('the logon task was not registered: ' + first(r.stderr || r.stdout), 'run it as the logged-on user');
    return result(true, 'ok', { lines: ['logon task registered: Omnikom\\CI watch'] });
  }
  if (verb === 'stop') { ps(ctx, `Stop-ScheduledTask ${TASK}`); return result(true, 'ok', { lines: ['stopped: Omnikom\\CI watch'] }); }
  const polled = readJson(p.state, {}).lastPollAt, lock = readJson(p.lock, null);
  return result(true, 'ok', { lines: [
    'task: ' + (first(ps(ctx, `(Get-ScheduledTask ${TASK}).State`).stdout) || 'not installed'),
    'last good poll: ' + (polled ? `${iso(polled)} (${Math.floor((ctx.now() - polled) / 60)} min ago)` : 'none'),
    'lock: ' + (lock ? `pid ${lock.pid} since ${lock.startedAt}, beat ${ctx.now() - Math.floor(Date.parse(lock.beatAt) / 1000)} s ago` : 'none'),
    'last log: ' + (lines(p.log).pop() || '(none)')] });
}

export const ciWatchText = o => (o.data ? o.data.lines.join('\n') + (o.data.lines.length ? '\n' : '') : o.code === 'BLOCKED' ? `BLOCKED: ${o.error}\n${o.unblock ? `  to unblock: ${o.unblock}\n` : ''}` : `ERROR ${o.error || o.code}\n`);
