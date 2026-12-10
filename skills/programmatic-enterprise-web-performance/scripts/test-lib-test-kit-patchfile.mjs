// Usage: node test-lib-test-kit-patchfile.mjs
// Test of lib-test-kit.mjs main(): where a mutant patch file may point. A patch file is read from the mutant copy (scripts/ plus pipeline.json,
// rules/ beside it), so "../pipeline.json" is allowed; a file that leaves the copy (".." out of it, or an absolute path) is refused, counted FAIL, never written.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";
import { W, checker, testTmp } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const kitUrl = pathToFileURL(path.join(here, "lib-test-kit.mjs")).href;
const results = [], check = checker(results);

// --targets-only (mutant-targets.mjs, the landing-time check, 2026-12-10): this test holds no fault of its own (the MUTANTS in its driver are built per case), so it answers 0 mutants and starts nothing
if (process.argv.includes("--targets-only")) {
  console.log("TARGETS-ONLY " + path.basename(process.argv[1]) + ": 0 mutants, 0 missing");
  process.exit(0);
}

// one fake skill folder: scripts/probe.mjs, pipeline.json beside it, and OUTSIDE.txt in the folder that holds the mutant copies
const root = testTmp("pewp-kitpatch-");
const skill = path.join(root, "skill"), tmpRoot = path.join(root, "tmp");
W(path.join(skill, "pipeline.json"), '{"steps": ["alpha"]}\n');
W(path.join(skill, "scripts", "probe.mjs"), "export const x = 1;\n");
const outside = path.join(tmpRoot, "outside.txt");
W(outside, "KEEP alpha\n");
const driver = path.join(root, "driver.mjs");
W(driver, [
  'import fs from "node:fs"; import path from "node:path";',
  'import { main } from ' + JSON.stringify(kitUrl) + ';',
  'const spec = JSON.parse(process.env.KITPATCH_SPEC);',
  'const MUTANTS = [{ name: "probe", patches: [spec], expect: [/^case 1:/] }];',
  'const scenarios = async (dir) => [{ name: "case 1: the manifest still lists alpha", ok: fs.readFileSync(path.join(dir, "..", "pipeline.json"), "utf8").includes("alpha") }];',
  'process.exit(await main({ label: "KIT PATCH", scenarios, MUTANTS, scriptsDir: ' + JSON.stringify(path.join(skill, "scripts")) + ', argv: process.argv.slice(2) }));',
].join("\n") + "\n");

const run = (spec) => {
  const c = spawnSync(process.execPath, [driver], { encoding: "utf8", timeout: 120000, windowsHide: true, env: { ...process.env, TEMP: tmpRoot, TMP: tmpRoot, TMPDIR: tmpRoot, KITPATCH_SPEC: JSON.stringify(spec) } });
  return { code: c.status, out: (c.stdout || "") + (c.stderr || "") };
};
const kept = () => fs.readFileSync(outside, "utf8") === "KEEP alpha\n";

let r = run({ file: "../pipeline.json", from: "alpha", to: "beta" });
check("a: a patch on ../pipeline.json runs and is caught", r.code === 0 && /RED \(caught\) probe/.test(r.out) && /MUTANTS PASS: 1 of 1/.test(r.out), r.out);
r = run({ file: "../pipeline.json", from: "no such text", to: "x" });
check("b: a wrong from says the target was found 0 times in ../pipeline.json", r.code === 1 && /patch target found 0 times in \.\.\/pipeline\.json/.test(r.out), r.out);
r = run({ file: "../../outside.txt", from: "alpha", to: "beta" });
check("c: a patch file that leaves the copy is refused, counted FAIL, never written", r.code === 1 && /FAIL mutant "probe": patch file \.\.\/\.\.\/outside\.txt leaves the mutant copy/.test(r.out) && kept(), r.out + " kept=" + kept());
r = run({ file: outside, from: "alpha", to: "beta" });
check("d: an absolute patch file is refused the same way and never written", r.code === 1 && /leaves the mutant copy/.test(r.out) && kept(), r.out + " kept=" + kept());

for (const x of results) console.log((x.ok ? "PASS " : "FAIL ") + x.name + (x.ok ? "" : "\n     " + x.detail));
const bad = results.filter((x) => !x.ok).length;
console.log(bad ? "KIT PATCH FILE TEST FAIL: " + bad + " of " + results.length : "KIT PATCH FILE TEST PASS: " + results.length + " of " + results.length);
process.exit(bad ? 1 : 0);
