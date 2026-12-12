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
W(path.join(skill, "playbooks", "phrases.md"), "PLAYBOOK TEXT\n");
W(path.join(skill, "schemas", "models.json"), "MODELS TEXT\n");
W(path.join(skill, "collector", "src", "mapsList.mjs"), "MAPSLIST TEXT\n"); // k3: local-grid.mjs imports ../collector/src/mapsList.mjs
W(path.join(skill, "collector", "node_modules", "dep", "index.js"), "DEP\n"); // k3: never copied
const outside = path.join(tmpRoot, "outside.txt");
W(outside, "KEEP alpha\n");
const driver = path.join(root, "driver.mjs");
W(driver, [
  'import fs from "node:fs"; import path from "node:path";',
  'import { main } from ' + JSON.stringify(kitUrl) + ';',
  'const spec = JSON.parse(process.env.KITPATCH_SPEC);',
  'const MUTANTS = [{ name: "probe", patches: [spec], expect: [/^case 1:/] }];',
  'const scenarios = async (dir) => { if (process.env.KITPATCH_OUT && dir.includes("mutant")) fs.writeFileSync(process.env.KITPATCH_OUT, fs.existsSync(path.join(dir, "..", "playbooks", "phrases.md")) ? fs.readFileSync(path.join(dir, "..", "playbooks", "phrases.md"), "utf8") : "ABSENT"); if (process.env.KITPATCH_OUT2 && dir.includes("mutant")) fs.writeFileSync(process.env.KITPATCH_OUT2, fs.existsSync(path.join(dir, "..", "schemas", "models.json")) ? fs.readFileSync(path.join(dir, "..", "schemas", "models.json"), "utf8") : "ABSENT"); if (process.env.KITPATCH_OUT3 && dir.includes("mutant")) { const c = path.join(dir, "..", "collector"); fs.writeFileSync(process.env.KITPATCH_OUT3, JSON.stringify({ src: fs.existsSync(path.join(c, "src", "mapsList.mjs")) ? fs.readFileSync(path.join(c, "src", "mapsList.mjs"), "utf8") : "ABSENT", nm: fs.existsSync(path.join(c, "node_modules")) })); } return [{ name: "case 1: the manifest still lists alpha", ok: fs.readFileSync(path.join(dir, "..", "pipeline.json"), "utf8").includes("alpha") }]; };',
  'process.exit(await main({ label: "KIT PATCH", scenarios, MUTANTS, scriptsDir: process.env.KITPATCH_SCRIPTS, argv: process.argv.slice(2) }));',
].join("\n") + "\n");

const run = (spec, extra = {}, scripts = path.join(skill, "scripts")) => {
  const c = spawnSync(process.execPath, [driver], { encoding: "utf8", timeout: 120000, windowsHide: true, env: { ...process.env, TEMP: tmpRoot, TMP: tmpRoot, TMPDIR: tmpRoot, KITPATCH_SPEC: JSON.stringify(spec), KITPATCH_SCRIPTS: scripts, ...extra } });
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

// k1 (2026-12-11): the mutant copy holds ../playbooks beside rules/ and pipeline.json, so a test that reads a playbook runs in the copy as on the real tree
const out = path.join(root, "k1-out.txt");
r = run({ file: "../pipeline.json", from: "alpha", to: "beta" }, { KITPATCH_OUT: out });
check("k1: the mutant copy holds playbooks/phrases.md with the real text", r.code === 0 && fs.existsSync(out) && fs.readFileSync(out, "utf8") === "PLAYBOOK TEXT\n", r.out + " copy saw: " + (fs.existsSync(out) ? JSON.stringify(fs.readFileSync(out, "utf8")) : "no file"));
// k1c (2026-12-11): the copy holds ../schemas too (verify-ai reads schemas/models.json; without it :73 and :75 of test-verify.mjs are red in every copy)
const out2 = path.join(root, "k1c-out.txt");
r = run({ file: "../pipeline.json", from: "alpha", to: "beta" }, { KITPATCH_OUT2: out2 });
check("k1c: the mutant copy holds schemas/models.json with the real text", r.code === 0 && fs.existsSync(out2) && fs.readFileSync(out2, "utf8") === "MODELS TEXT\n", r.out + " copy saw: " + (fs.existsSync(out2) ? JSON.stringify(fs.readFileSync(out2, "utf8")) : "no file"));
// k3 (JOIN6 2026-12-12): the copy holds ../collector/src (local-grid.mjs imports ../collector/src/mapsList.mjs; without it every mutant of test-step-contracts crashed on ENOENT and row 311 survived), never collector/node_modules
const out3 = path.join(root, "k3-out.txt");
r = run({ file: "../pipeline.json", from: "alpha", to: "beta" }, { KITPATCH_OUT3: out3 });
{ const seen = fs.existsSync(out3) ? JSON.parse(fs.readFileSync(out3, "utf8")) : null;
  check("k3: the mutant copy holds collector/src/mapsList.mjs with the real text and no collector/node_modules", r.code === 0 && seen && seen.src === "MAPSLIST TEXT\n" && seen.nm === false, r.out + " copy saw: " + JSON.stringify(seen)); }
// k1b: a skill folder with no playbooks/ fails loudly with the source path named, never copies nothing
const bare = path.join(root, "bare");
W(path.join(bare, "schemas", "models.json"), "{}\n"); // schemas present: only playbooks is missing
W(path.join(bare, "pipeline.json"), '{"steps": ["alpha"]}\n');
W(path.join(bare, "scripts", "probe.mjs"), "export const x = 1;\n");
r = run({ file: "../pipeline.json", from: "alpha", to: "beta" }, {}, path.join(bare, "scripts"));
check("k1b: no playbooks folder beside scripts/ fails with its path named, not a silent empty copy", r.code !== 0 && r.out.replace(/\\/g, "/").includes(path.join(bare, "playbooks").replace(/\\/g, "/")), r.out);

// k1d: a skill folder with playbooks/ but no schemas/ fails with the schemas path named
const bare2 = path.join(root, "bare2");
W(path.join(bare2, "playbooks", "p.md"), "x\n");
W(path.join(bare2, "pipeline.json"), '{"steps": ["alpha"]}\n');
W(path.join(bare2, "scripts", "probe.mjs"), "export const x = 1;\n");
r = run({ file: "../pipeline.json", from: "alpha", to: "beta" }, {}, path.join(bare2, "scripts"));
check("k1d: no schemas folder beside scripts/ fails with its path named", r.code !== 0 && r.out.replace(/\\/g, "/").includes(path.join(bare2, "schemas").replace(/\\/g, "/")), r.out);

// k1e (review 2026-12-11): a scripts folder that is not a skill (no pipeline.json beside it, as factory/advisor/engine) needs no playbooks/ or schemas/: its mutants run as before
const plainDriver = path.join(root, "driver-plain.mjs");
W(plainDriver, [
  'import fs from "node:fs"; import path from "node:path";',
  'import { main } from ' + JSON.stringify(kitUrl) + ';',
  'const MUTANTS = [{ name: "probe", patches: [{ file: "probe.mjs", from: "x = 1", to: "x = 2" }], expect: [/^case 1:/] }];',
  'const scenarios = async (dir) => [{ name: "case 1: probe still holds x = 1", ok: fs.readFileSync(path.join(dir, "probe.mjs"), "utf8").includes("x = 1") }];',
  'process.exit(await main({ label: "KIT PLAIN", scenarios, MUTANTS, scriptsDir: process.env.KITPATCH_SCRIPTS, argv: process.argv.slice(2) }));',
].join("\n") + "\n");
const plain = path.join(root, "plain");
W(path.join(plain, "engine", "probe.mjs"), "export const x = 1;\n");
{
  const c = spawnSync(process.execPath, [plainDriver], { encoding: "utf8", timeout: 120000, windowsHide: true, env: { ...process.env, TEMP: tmpRoot, TMP: tmpRoot, TMPDIR: tmpRoot, KITPATCH_SCRIPTS: path.join(plain, "engine") } });
  const o = (c.stdout || "") + (c.stderr || "");
  check("k1e: a scripts folder with no pipeline.json beside it (factory/advisor/engine) runs its mutants without playbooks/ or schemas/", c.status === 0 && /MUTANTS PASS: 1 of 1/.test(o), "exit " + c.status + " " + o);
}
// k1f (review 2026-12-11): a missing playbooks/ or schemas/ leaves no mutant copy behind in the temp folder
const left = fs.readdirSync(tmpRoot).filter((n) => n.startsWith("pewp-mutant-"));
check("k1f: the k1b and k1d failures leave no pewp-mutant-* folder in the temp folder", left.length === 0, JSON.stringify(left));

// k2 (2026-12-12): a mutant copy of scripts/ has no collector/ beside it (work-browser.mjs imports ../collector/src/exits.mjs): main() names the real exits.mjs in PEWP_EXITS once for every test, so no test needs its own line
const envDriver = path.join(root, "driver-env.mjs"), envOut = path.join(root, "k2-out.txt");
W(envDriver, [
  'import fs from "node:fs";',
  'import { main } from ' + JSON.stringify(kitUrl) + ';',
  'const MUTANTS = [{ name: "probe", patches: [{ file: "probe.mjs", from: "x = 1", to: "x = 2" }], expect: [/^case 1:/] }];',
  'const scenarios = async (dir) => { if (dir.includes("mutant")) fs.writeFileSync(process.env.KITENV_OUT, String(process.env.PEWP_EXITS)); return [{ name: "case 1: probe still holds x = 1", ok: fs.readFileSync(dir + "/probe.mjs", "utf8").includes("x = 1") }]; };',
  'process.exit(await main({ label: "KIT ENV", scenarios, MUTANTS, scriptsDir: process.env.KITPATCH_SCRIPTS, argv: process.argv.slice(2) }));',
].join("\n") + "\n");
{
  const env = { ...process.env, TEMP: tmpRoot, TMP: tmpRoot, TMPDIR: tmpRoot, KITPATCH_SCRIPTS: path.join(plain, "engine"), KITENV_OUT: envOut }; delete env.PEWP_EXITS;
  const c = spawnSync(process.execPath, [envDriver], { encoding: "utf8", timeout: 120000, windowsHide: true, env });
  const seen = fs.existsSync(envOut) ? fs.readFileSync(envOut, "utf8") : "no file";
  check("k2: the mutant copy sees PEWP_EXITS naming the real collector/src/exits.mjs when none is set", c.status === 0 && fs.existsSync(seen) && path.basename(seen) === "exits.mjs" && seen.replace(/\\/g, "/").endsWith("collector/src/exits.mjs"), "exit " + c.status + " saw " + seen + " " + (c.stdout || "") + (c.stderr || ""));
}

for (const x of results) console.log((x.ok ? "PASS " : "FAIL ") + x.name + (x.ok ? "" : "\n     " + x.detail));
const bad = results.filter((x) => !x.ok).length;
console.log(bad ? "KIT PATCH FILE TEST FAIL: " + bad + " of " + results.length : "KIT PATCH FILE TEST PASS: " + results.length + " of " + results.length);
process.exit(bad ? 1 : 0);
