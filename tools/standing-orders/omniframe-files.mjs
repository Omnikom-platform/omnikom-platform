// D4 (STANDING-ORDERS.md): OMNIFRAME owns how data is pulled. A range that changes a protected
// request file needs a commit message with "OMNIFRAME: yes <time>" (case-insensitive, anywhere).
import { spawnSync } from "node:child_process";

const DIR = "skills/programmatic-enterprise-web-performance/collector/src/";
export const PROTECTED = [
  "google-local.mjs", "bing-local.mjs", "sources.mjs", "sources-extra.mjs",
  "stream-collect.mjs", "mapsList.mjs", "local-requests.mjs",
].map((f) => DIR + f);

// "yes" and a time later on the same line, so "OMNIFRAME: yes 2026-12-12 18:29" also counts (OMNIFRAME 18:29: loose).
export const MARKER = /OMNIFRAME:\s*yes\b[^\n\0]*?\b\d{1,2}[:.]\d{2}\b/i;

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 60000 });
  if (r.status !== 0) throw new Error("git " + args.join(" ") + " failed: " + (r.stderr || "").trim());
  return r.stdout;
}

export function resolveBase(cwd, env = process.env) {
  const cands = [env.OMNIFRAME_BASE, "origin/master", "backup-gh/master"].filter(Boolean);
  for (const c of cands) {
    const r = spawnSync("git", ["rev-parse", "--verify", "--quiet", c + "^{commit}"], { cwd, encoding: "utf8", timeout: 60000 });
    if (r.status === 0) return c;
  }
  // In CI a missing base must fail, never skip: a skip would mean the guard never runs.
  if (env.CI) throw new Error("standing order D4: no base ref (OMNIFRAME_BASE, origin/master, backup-gh/master) in this CI checkout, so the OMNIFRAME files check cannot run. Fetch master (fetch-depth: 0) or set OMNIFRAME_BASE.");
  return null;
}

// Returns { touched, marked, ok, message }.
export function checkRange(cwd, base) {
  const files = git(cwd, ["diff", "--name-only", "--no-renames", base + "...HEAD"]).split(/\r?\n/).filter(Boolean);
  const touched = files.filter((f) => PROTECTED.includes(f));
  const msgs = git(cwd, ["log", "--format=%B%x00", base + "..HEAD"]);
  const marked = MARKER.test(msgs);
  const ok = touched.length === 0 || marked;
  const message = ok ? "" :
    "standing order D4: this range changes " + touched.join(", ") +
    " but no commit message carries \"OMNIFRAME: yes <time>\" (for example \"OMNIFRAME: yes 18:29\"). Add that line to any commit of the range.";
  return { touched, marked, ok, message };
}
