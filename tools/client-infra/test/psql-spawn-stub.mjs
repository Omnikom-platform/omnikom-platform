// A child_process stand-in: a spawnSync of psql is written to the file named by PSQL_REC (argv, the PG*/PSQLVAR_* env, stdin text) and
// answers an empty success; nothing connects anywhere. Every other command passes through to the real child_process.
import { createRequire } from 'node:module';
import { appendFileSync } from 'node:fs';
const cp = createRequire(import.meta.url)('node:child_process');
export const { spawn, exec, execFile, execFileSync, execSync, fork } = cp;
export function spawnSync(cmd, args, opts = {}) {
  if (cmd !== 'psql') return cp.spawnSync(cmd, args, opts);
  const env = Object.fromEntries(Object.entries(opts.env || {}).filter(([k]) => /^(PG|PSQLVAR_)/.test(k)));
  appendFileSync(process.env.PSQL_REC, JSON.stringify({ argv: args, env, input: String(opts.input || '') }) + '\n');
  return { status: 0, signal: null, stdout: process.env.PSQL_OUT || '', stderr: '', pid: 0, output: [null, process.env.PSQL_OUT || '', ''] };
}
