// The heavy-remote adapter: runs node on the machine file's "heavyRemoteScript" with the caller's words unchanged and returns the script's own exit code
// (0, 3, 75, 76, 124 or any other: never mapped). The script holds every real limit; the one ceiling here only stops a script that never ends, through
// proc-guard's runLimited so that its whole tree ends. `run` and `ceilingMs` are the tests' seams.
import { Blocked } from './errors.mjs';
import { importRepo } from './repo.mjs';
import { machinePath } from './machine.mjs';

export const HEAVY_REMOTE_CEILING_MS = 120 * 60 * 1000;   // 30 minutes of --wait-min, 6 files of 10 minutes, slack

export async function heavyRemote(words, { env = process.env, ceilingMs = HEAVY_REMOTE_CEILING_MS, run } = {}) {
  let script;
  try { script = machinePath('heavyRemoteScript', 'file', env); } catch (e) {
    if (e instanceof Blocked) return { exit: 3, stdout: '', stderr: `BLOCKED: ${e.message}\n  to unblock: ${e.unblock}\n` };
    throw e;
  }
  const runner = run || (await importRepo('tools/proc-guard/index.mjs')).runLimited;
  const r = await runner(process.execPath, [script, ...words], { env, timeout: ceilingMs });
  if (r.timedOut) return { exit: 124, stdout: r.stdout || '', stderr: (r.stderr || '') + `heavy-remote: stopped after ${Math.round(ceilingMs / 60000 * 100) / 100} minutes\n` };
  if (typeof r.status !== 'number') return { exit: 1, stdout: r.stdout || '', stderr: (r.stderr || '') + `heavy-remote: the script did not run: ${r.error ? r.error.message : 'no exit code'}\n` };
  return { exit: r.status, stdout: r.stdout, stderr: r.stderr };
}
