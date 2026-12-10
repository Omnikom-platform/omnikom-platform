// probe --from SHA --label LABEL [--setup node-only|node-pg] [--runs-on ubuntu-NN.NN] [--remote backup-gh] -- node PATH ARGS...   (LINUX-PROBE)
// Runs ONE named node test on GitHub's ubuntu runner from a throwaway probe/LABEL branch; all the work is in lib/probe.mjs.
import { spawnSync } from 'node:child_process';
import { Usage } from '../lib/errors.mjs';
import { repoFromUrl } from '../lib/ghrun.mjs';
import { runProbe } from '../lib/probe.mjs';
import { redact } from '../lib/redact.mjs';

export async function probe(ctx) {
  const f = ctx.flags, remote = typeof f.remote === 'string' ? f.remote : 'backup-gh';
  if (typeof f.from !== 'string' || typeof f.label !== 'string') throw new Usage('probe needs --from SHA --label LABEL -- node PATH [ARGS...]');
  const env = { ...ctx.env, GIT_TERMINAL_PROMPT: '0' };
  const git = (args, o = {}) => {
    const r = spawnSync('git', args, { cwd: ctx.repo, encoding: 'utf8', input: o.input, timeout: o.timeout || 300000, env: { ...env, ...(o.extraEnv || {}) }, windowsHide: true });
    return { ok: r.status === 0, out: String(r.stdout || '').replace(/\r?\n$/, ''), err: String(r.stderr || ''), status: r.status };
  };
  const gitleaks = args => { const r = spawnSync('gitleaks', args, { cwd: ctx.repo, encoding: 'utf8', timeout: 900000, windowsHide: true }); return { ok: r.status === 0, status: r.status === null ? 1 : r.status, out: String(r.stdout || '') + String(r.stderr || '') }; };
  let repo = ctx.ghRepo;
  if (!repo) { const u = git(['remote', 'get-url', remote]); repo = u.ok ? repoFromUrl(u.out) : null; }
  const io = { git, gh: ctx.gh, gitleaks: ctx.gitleaks || gitleaks, sleep: ctx.sleep, now: ctx.now, remote, repo };
  const state = {};
  const r = await runProbe(io, { from: f.from, label: f.label, command: ctx.probeCommand || [], runsOn: typeof f['runs-on'] === 'string' ? f['runs-on'] : undefined, nodeOnly: f.setup === 'node-only' ? true : f.setup === 'node-pg' ? 'node-pg' : false }, state);
  return { ok: r.exit === 0, code: 'probe', exit: r.exit, data: { lines: r.lines } };
}
export const probeText = (obj, env) => {
  if (obj.error || !obj.data) return redact('ERROR ' + (obj.error || obj.code), env) + '\n';
  return obj.data.lines.map(l => redact(l, env)).join('\n') + '\n';
};
