// Usage: node run-group.mjs <ms> <command line>. Runs the line under sh in its own process group; at <ms> the whole group
// is killed (SIGKILL) and this exits 124. Otherwise it exits with the child's status (128 + signal number when signalled).
// POSIX only. Needs no coreutils timeout program.
import { spawn } from "node:child_process";
import os from "node:os";

const ms = Math.max(1, Number(process.argv[2]) || 1);
const cmd = process.argv[3] || "";
const child = spawn("sh", ["-c", cmd], { detached: true, stdio: "inherit" });
const killGroup = () => { try { process.kill(-child.pid, "SIGKILL"); } catch { try { process.kill(child.pid, "SIGKILL"); } catch {} } };
const timer = setTimeout(() => {
  killGroup();
  process.stderr.write("PEWP-SUPERVISOR: timed out after " + Math.round(ms / 1000) + " s; the whole process group was stopped\n");
  process.exit(124);
}, ms);
child.on("error", () => { clearTimeout(timer); process.exit(127); });
child.on("exit", (code, signal) => {
  clearTimeout(timer);
  process.exit(code ?? 128 + (os.constants.signals[signal] || 0));
});
