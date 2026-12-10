// Usage: node mutant-targets.mjs [--scripts <dir>]
// The landing-time check of the skill's mutants (2026-12-10, NIGHTLY-MUTANTS): every seeded fault patches a text in a script; when a later change moves
// that text the fault patches nothing and the nightly full.yml goes red, which no pull request run saw. This check starts each test file that
// holds faults with --targets-only (the file counts each patch's "from" in its file, exactly as its own mutant loop does, and starts no case and no
// fault) and fails on any target that is not found exactly once. Exit 0 = all found, 1 = a miss or a file that did not answer, 2 = cannot read the lists.
// Files it reads: every file of ci-tests.json and ci-tests-long.json that (a) calls main() of lib-test-kit.mjs, or (b) is one of
// OWN: test-pipeline.mjs, test-copy-steps.mjs, test-gather-filter.mjs, and test-research-mut-N.mjs (all six hold mutants-research.mjs rows: one read).
// Every other fault file has its own loop and is named "not read" in the last lines (the count it prints is of the files it read).
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = args.includes("--scripts") ? path.resolve(args[args.indexOf("--scripts") + 1]) : here;
const OWN = new Set(["test-pipeline.mjs", "test-copy-steps.mjs", "test-gather-filter.mjs"]);
const RESEARCH = /^test-research-mut-\d+\.mjs$/;
let entries = [];
try { for (const l of ["ci-tests.json", "ci-tests-long.json"]) entries.push(...JSON.parse(fs.readFileSync(path.join(dir, l), "utf8"))); } catch (e) { console.log("cannot read the lists in " + dir + ": " + e.message); process.exit(2); }
const withMutants = entries; // a list row with mutants: [] still runs its faults when the test's own default is to run them (the kit's main does): read every file
const readers = new Map(), notRead = [];
for (const e of withMutants) {
  if (e.file === "test-mutant-targets.mjs") continue; // this check's own test: no fault of its own, and --real would call this check again
  const text = fs.readFileSync(path.join(dir, e.file), "utf8");
  const target = RESEARCH.test(e.file) ? "mutants-research.mjs" : OWN.has(e.file) || (/from "\.\/lib-test-kit\.mjs"/.test(text) && /\bmain\(\{/.test(text)) ? e.file : null;
  if (target) readers.set(target, e.file); else if (/mutant/i.test(text)) notRead.push(e.file);
}
let total = 0, missed = 0;
for (const file of readers.keys()) {
  const r = spawnSync(process.execPath, [path.join(dir, file), "--targets-only"], { encoding: "utf8", timeout: 120000, cwd: dir });
  const out = (r.stdout || "") + (r.stderr || "");
  const line = /^TARGETS-ONLY \S+: (\d+) mutants, (\d+) missing$/m.exec(out);
  for (const l of out.split("\n")) if (l.startsWith("MUTANT TARGET MISSING:")) console.log(l);
  if (!line) { console.log("MUTANT TARGET MISSING: " + file + " did not answer --targets-only (exit " + r.status + "): " + out.trim().split("\n").slice(-2).join(" | ").slice(0, 200)); missed++; continue; }
  total += Number(line[1]); missed += Number(line[2]);
}
console.log(missed ? missed + " of " + total + " skill mutant targets missing" : "all " + total + " skill mutant targets found");
console.log("read " + readers.size + " of " + (readers.size + notRead.length) + " fault files; not read: " + (notRead.join(", ") || "none"));
process.exit(missed ? 1 : 0);
