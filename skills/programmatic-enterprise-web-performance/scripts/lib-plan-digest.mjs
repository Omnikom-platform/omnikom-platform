// The plan folder's digest (PLAN-FOLDER-DIGEST): plan/digest.json lists every plan file with its sha256, sorted by path. The page-plan step
// (plan-site.mjs) writes it once, last; the person signs that one file; approve.mjs plan recomputes it and refuses when a file changed
// after it was written. planFiles is the one list the lock (approve.mjs) and the digest share, so the two cannot drift.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const DIGEST = "digest.json";
const EXCLUDE_PLAN = new Set(["programmatic-data.json"]); // data the builder fills after approval
const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

function walk(dir, base = dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out); else out.push(path.relative(base, p).split(path.sep).join("/"));
  }
  return out.sort();
}
export const planFiles = (dir) => walk(dir).filter((f) => !EXCLUDE_PLAN.has(f));

// the digest leaves itself out (it cannot hold its own hash); lock.json still hashes it, because planFiles lists it
export function planDigest(dir) {
  return { files: planFiles(dir).filter((f) => f !== DIGEST).map((f) => ({ path: f, sha256: sha256(fs.readFileSync(path.join(dir, f))) })) };
}
export function writePlanDigest(dir) {
  fs.writeFileSync(path.join(dir, DIGEST), JSON.stringify(planDigest(dir), null, 1) + "\n");
}

// what differs between plan/digest.json and the files now: one line per missing digest, changed, added or removed file
export function digestProblems(dir) {
  const f = path.join(dir, DIGEST);
  if (!fs.existsSync(f)) return [`plan/${DIGEST} is missing (run plan-site.mjs)`];
  let held; try { held = JSON.parse(fs.readFileSync(f, "utf8")).files; } catch { held = null; }
  if (!Array.isArray(held)) return [`plan/${DIGEST} is not a digest (run plan-site.mjs)`];
  const was = new Map(held.map((x) => [x.path, x.sha256])), now = planDigest(dir).files, out = [];
  for (const x of now) { if (!was.has(x.path)) out.push(`plan/${x.path}: added after plan/${DIGEST} was written`); else if (was.get(x.path) !== x.sha256) out.push(`plan/${x.path}: changed after plan/${DIGEST} was written`); }
  for (const p of was.keys()) if (!now.some((x) => x.path === p)) out.push(`plan/${p}: removed after plan/${DIGEST} was written`);
  return out;
}
