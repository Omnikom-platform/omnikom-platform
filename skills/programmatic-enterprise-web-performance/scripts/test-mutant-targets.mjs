// Usage: node test-mutant-targets.mjs [--real] [--scripts <dir>]
// The landing-time check of the skill's mutants (mutant-targets.mjs): a fault whose target text is no longer found exactly once in its file is
// RED in the plain run, not first in the nightly (2026-12-10, NIGHTLY-MUTANTS: train-17 moved about 12 targets and only full.yml saw it).
// Cases 1 to 3 run the check on a fake scripts folder (the real lib-test-kit.mjs beside a fake test and a fake list). --real runs it on this folder.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const sdir = args.includes("--scripts") ? path.resolve(args[args.indexOf("--scripts") + 1]) : here;
const results = [];
const check = (name, ok, detail = "") => { results.push(ok); console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "\n     " + String(detail).slice(0, 600))); };
const run = (dir) => { const r = spawnSync(process.execPath, [path.join(sdir, "mutant-targets.mjs"), "--scripts", dir], { encoding: "utf8", timeout: 240000 }); return { status: r.status, out: (r.stdout || "") + (r.stderr || "") }; };

if (args.includes("--real")) {
  const r = run(sdir);
  console.log(r.out.trim().split("\n").slice(-30).join("\n"));
  check("real: every skill mutant target is found exactly once", r.status === 0 && /^all \d+ skill mutant targets found$/m.test(r.out), r.status);
  process.exit(results.every(Boolean) ? 0 : 1);
}

const fake = (target) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "mutant-targets-"));
  fs.copyFileSync(path.join(sdir, "lib-test-kit.mjs"), path.join(d, "lib-test-kit.mjs"));
  fs.copyFileSync(path.join(sdir, "netguard-import.mjs"), path.join(d, "netguard-import.mjs"));   // TEST-PRELOAD: lib-test-kit imports the guard
  fs.writeFileSync(path.join(d, "thing.mjs"), "export const answer = () => 41 + 1;\n");
  fs.writeFileSync(path.join(d, "test-fake.mjs"), [
    'import path from "node:path"; import { fileURLToPath } from "node:url"; import { main } from "./lib-test-kit.mjs";',
    'const here = path.dirname(fileURLToPath(import.meta.url));',
    'const MUTANTS = [{ name: "the answer is wrong", patches: [{ file: "thing.mjs", from: ' + JSON.stringify(target) + ', to: "41 + 2" }], expect: [/^a:/] }];',
    'process.exit(await main({ label: "FAKE", scenarios: async () => [{ name: "a: it is 42", ok: true }], MUTANTS, scriptsDir: here, argv: process.argv.slice(2) }));',
  ].join("\n") + "\n");
  fs.writeFileSync(path.join(d, "ci-tests.json"), JSON.stringify([{ file: "test-fake.mjs", plain: [], mutants: ["--mutants"] }]));
  fs.writeFileSync(path.join(d, "ci-tests-long.json"), "[]");
  return d;
};
const gone = run(fake("41 + 1 // moved away"));
check("case 1: a target that is gone is exit 1 and names the mutant, the file and 0 times", gone.status === 1 && /MUTANT TARGET MISSING: the answer is wrong \(test-fake\.mjs\).*thing\.mjs.*0 times/.test(gone.out) && /^1 of 1 skill mutant targets missing$/m.test(gone.out), gone.status + " " + gone.out);
const there = run(fake("41 + 1"));
check("case 2: a target found once is exit 0 and prints all 1 skill mutant targets found", there.status === 0 && /^all 1 skill mutant targets found$/m.test(there.out), there.status + " " + there.out);
check("case 3: the check starts no scenario and no mutant", /skill mutant targets/.test(gone.out) && !/FAKE TEST|RED \(caught\)|PASS a:/.test(gone.out + there.out), gone.out + there.out);
// case 4 (HEAD 2026-12-10 20:04): the gap stays visible: every run prints how many fault files it read and names the ones it did not
const gapDir = fake("41 + 1");
fs.writeFileSync(path.join(gapDir, "test-other.mjs"), "// has its own mutant loop, no --targets-only\nconst MUTANTS = [];\n");
fs.writeFileSync(path.join(gapDir, "ci-tests.json"), JSON.stringify([{ file: "test-fake.mjs", plain: [], mutants: ["--mutants"] }, { file: "test-other.mjs", plain: [], mutants: [] }]));
const gap = run(gapDir);
check("case 4: it prints 'read 1 of 2 fault files; not read: test-other.mjs'", /^read 1 of 2 fault files; not read: test-other\.mjs$/m.test(gap.out), gap.out);
process.exit(results.every(Boolean) ? 0 : 1);