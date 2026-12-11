// The pid-tree reader of the three browser scripts (clean-browser.mjs, direct-browser.mjs, work-browser.mjs; KILL-NARROW, owner 2026-12-11).
// A script ends only processes in the tree of a pid IT started: a record { pid, created } written at its own spawn, then every descendant by the ParentProcessId chain.
// The process table holds ProcessId, ParentProcessId and the start time (CreationDate) and nothing else: a process that merely looks like ours
// (the same program file, the same profile folder in its arguments) is never picked. Windows: Get-CimInstance Win32_Process. Elsewhere (CI): ps -o pid=,ppid=,lstart=.
import { spawnSync } from "node:child_process";

export const TOLERANCE_MS = 3000; // ps counts whole seconds and its start time can move by one between two reads

/** ps -e -o pid=,ppid=,lstart= text -> [{ pid, ppid, created }]; lines that do not parse are skipped. */
export function parsePs(text) {
  const out = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d{4})\s*$/.exec(line);
    if (!m) continue;
    const created = new Date(m[3]).getTime();
    if (Number.isFinite(created)) out.push({ pid: Number(m[1]), ppid: Number(m[2]), created });
  }
  return out;
}

/** Every process of the machine as [{ pid, ppid, created }] (created = ms since 1970). [] when the lister fails. */
export function listProcs(run = spawnSync, platform = process.platform) {
  if (platform === "win32") {
    const r = run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,@{n='CreationDate';e={[int64]([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds()}} | ConvertTo-Json -Compress"], { encoding: "utf8", timeout: 60_000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    let j = null; try { j = JSON.parse(r.stdout || "null"); } catch { /* none */ }
    return (Array.isArray(j) ? j : j ? [j] : []).filter((x) => Number.isInteger(x.ProcessId)).map((x) => ({ pid: x.ProcessId, ppid: x.ParentProcessId, created: Number(x.CreationDate) }));
  }
  const r = run("ps", ["-e", "-o", "pid=,ppid=,lstart="], { encoding: "utf8", timeout: 30_000, env: { ...process.env, LC_ALL: "C" }, maxBuffer: 64 * 1024 * 1024 });
  return parsePs(r.stdout);
}

/** The record of one pid from a table: { pid, created }, or null when it is not there. Written at the spawn of a browser this script started. */
export function rootOf(table, pid) {
  const p = (table || []).find((x) => x.pid === pid);
  return p && Number.isFinite(p.created) ? { pid: p.pid, created: p.created } : null;
}

/** The pids of the trees of the recorded roots, root first, then children and grandchildren. A root counts only when a process with its pid started when the record says (a reused pid does not);
 *  a child counts only when it did not start before its parent. A record with no start time, or no roots, picks nothing. */
export function pidTree(table, roots) { return treeProcs(table, roots).map((p) => p.pid); }

/** The same walk as pidTree, as table rows ({ pid, ppid, created }): what closeRecorded keeps from BEFORE the first kill. */
export function treeProcs(table, roots) {
  const procs = table || [], picked = [];
  for (const root of roots || []) {
    if (!root || !Number.isInteger(root.pid) || !Number.isFinite(root.created)) continue;
    const me = procs.find((p) => p.pid === root.pid);
    if (!me || !(Math.abs(me.created - root.created) <= TOLERANCE_MS)) continue;
    const seen = new Map([[me.pid, me]]), queue = [me.pid];
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i];
      for (const p of procs) if (p.ppid === cur && !seen.has(p.pid) && p.created >= seen.get(cur).created - TOLERANCE_MS) { seen.set(p.pid, p); queue.push(p.pid); }
    }
    for (const pid of queue) if (!picked.some((p) => p.pid === pid)) picked.push(seen.get(pid));
  }
  return picked;
}

/** End one process. Windows: taskkill /PID (/F when force), no /T: the tree was read by pidTree. Elsewhere: SIGTERM or SIGKILL. */
export function killPid(pid, force, run = spawnSync, platform = process.platform) {
  if (platform === "win32") { run("taskkill", force ? ["/PID", String(pid), "/F"] : ["/PID", String(pid)], { stdio: "ignore", timeout: 15_000, windowsHide: true }); return; }
  try { process.kill(pid, force ? "SIGKILL" : "SIGTERM"); } catch { /* gone */ }
}

const waitFor = async (io, ms, test) => { const end = io.now() + ms; for (;;) { if (await test()) return true; if (io.now() >= end) return false; await io.sleep(500); } };

/** Close the browser a script recorded at its own spawn: the root politely first, every process of its tree by force after waitMs. io: listProcs, kill(pid, force), now, sleep, log.
 *  Returns "none" when the record names no live process of ours (nothing is touched), else "closed". With no record it says so in one line. */
export async function closeRecorded(io, rec, { waitMs, what }) {
  const root = rec && Number.isInteger(rec.pid) && Number.isFinite(rec.created) ? { pid: rec.pid, created: rec.created } : null;
  if (!root) { io.log(what + ": no record of an earlier browser of this script (pid and start time), nothing closed"); return "none"; }
  // The tree is read ONCE, before the first kill: when the root ends, its children move to init (pid 1 on Linux) and no walk from the root finds them any more.
  const tree = treeProcs(await io.listProcs(), [root]);
  if (tree.length === 0) return "none"; // the recorded browser is gone, or its pid belongs to something else now
  // a member still counts only with the start time it had when read (a pid taken by a later process is not ours)
  const left = async () => { const now = await io.listProcs(); return tree.filter((m) => now.some((p) => p.pid === m.pid && Math.abs(p.created - m.created) <= TOLERANCE_MS)); };
  await io.kill(root.pid, false);
  const gone = await waitFor(io, waitMs, async () => (await left()).length === 0);
  if (!gone) { for (const m of (await left()).reverse()) await io.kill(m.pid, true); io.log("closed by force: pid " + root.pid); }
  return "closed";
}

/** True when nothing of the recorded tree is left. With no usable record there is nothing to wait for: true. */
export async function treeGone(io, rec) {
  const root = rec && Number.isInteger(rec.pid) && Number.isFinite(rec.created) ? { pid: rec.pid, created: rec.created } : null;
  return !root || pidTree(await io.listProcs(), [root]).length === 0;
}
