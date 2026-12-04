// The ONE place a standing browser or tunnel of this skill is started: through `proc keep` (C:\Users\<user>\.claude\tools\proc\proc.exe, laptop only, not in the repo).
// WHY: a Claude session on this laptop runs in a Windows job object, and Windows kills every descendant when it ends. A node spawn with detached: true plus unref() does
// NOT leave the job (libuv sets no CREATE_BREAKAWAY_FROM_JOB), so a standing browser started that way died with the session. `proc keep <name> [--why <text>] -- <cmd...>`
// starts the command through WMI, outside every job, with this folder and environment, and records it; it prints `kept <name> pid <N>` and exits 0. It exits 2 when the
// name is already a live keep ("refused: <name> is already kept") or on a usage error. `proc stop <name>` kills that keep; `proc kept` lists them.
// NO fallback: when proc.exe is missing or the keep fails, this throws a KeepError that says what unblocks it. The spawn that leaves the job is never replaced by one that does not.
// io.run (spawnSync's shape) and io.exists are the test seams: test-browser-keeps.mjs runs no proc.exe.
import nodeFs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const procExe = () => path.join(os.homedir(), ".claude", "tools", "proc", "proc.exe");
const buildCmd = () => path.join(path.dirname(procExe()), "build.cmd");

export class KeepError extends Error {
  constructor(what, unblocks) { super(what); this.what = what; this.unblocks = unblocks; }
}

/** Start `exe args` as the keep `name`. Returns { pid, already: false }, or { pid: null, already: true } when that name is already a live keep. Throws KeepError otherwise. */
export function keepProcess({ name, why, exe, args = [] }, io = {}) {
  const proc = procExe();
  if (!(io.exists || nodeFs.existsSync)(proc)) throw new KeepError(`proc.exe is missing: ${proc}`, `build ${buildCmd()}`);
  const r = (io.run || spawnSync)(proc, ["keep", name, "--why", why, "--", exe, ...args], { encoding: "utf8", windowsHide: true, timeout: 60_000 });
  if (r.error) throw new KeepError(`proc keep ${name} did not run: ${r.error.message}`, `build ${buildCmd()}`);
  const out = String(r.stdout || ""), err = String(r.stderr || "").trim();
  if (r.status === 0) {
    const line = out.split(/\r?\n/).find((l) => l.startsWith(`kept ${name} pid `));
    const pid = line ? Number(line.slice(`kept ${name} pid `.length).trim()) : NaN;
    if (Number.isInteger(pid)) return { pid, already: false };
    throw new KeepError(`proc keep ${name} exited 0 without a "kept ${name} pid <N>" line: ${out.trim()}`, `build ${buildCmd()} (proc.exe may be an old build)`);
  }
  if (r.status === 2 && err.includes(`${name} is already kept`)) return { pid: null, already: true };
  throw new KeepError(`proc keep ${name} exited ${r.status}: ${err}`, `fix what proc printed above; proc kept lists the live keeps, proc stop ${name} ends one`);
}
