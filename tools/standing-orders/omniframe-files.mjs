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

// Returns { touched, unsigned, ok, message }. OMNIFRAME (b), 19:17: each commit that touches a protected file
// (renames and deletes included; a merge counts for what it changes itself, --cc) must carry the marker in its
// own message. A marker in another commit of the range does not sign it.
export function checkRange(cwd, base) {
  const shas = git(cwd, ["rev-list", base + "..HEAD"]).split(/\r?\n/).filter(Boolean);
  const touched = new Set();
  const unsigned = [];
  for (const sha of shas) {
    const files = git(cwd, ["diff-tree", "-r", "--root", "--no-commit-id", "--name-only", "--no-renames", "--cc", sha])
      .split(/\r?\n/).filter(Boolean);
    const hit = files.filter((f) => PROTECTED.includes(f));
    if (hit.length === 0) continue;
    hit.forEach((f) => touched.add(f));
    const msg = git(cwd, ["log", "-1", "--format=%B", sha]);
    if (!MARKER.test(msg)) unsigned.push({ sha, subject: msg.split(/\r?\n/)[0], files: hit });
  }
  const ok = unsigned.length === 0;
  const message = ok ? "" :
    "standing order D4: these commits change a protected request file without \"OMNIFRAME: yes <time>\" in their own message " +
    "(for example \"OMNIFRAME: yes 18:29\"; a marker in another commit does not count): " +
    unsigned.map((u) => u.sha.slice(0, 8) + " \"" + u.subject + "\" (" + u.files.join(", ") + ")").join("; ") +
    ". Reword each of those commits.";
  return { touched: [...touched].sort(), unsigned, ok, message };
}
