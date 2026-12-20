// Usage: node test-ci-tests-list.mjs [--runner <ci-tests.mjs>] [--mutants]
// Test of the --list long option of ci-tests.mjs: the list becomes <dir>/ci-tests-long.json, the same checks run on it, and a test file named
// in both lists is a STOP (exit 1, no test started). Every case writes STUB tests and lists in a temporary folder and starts the runner on it
// with --scripts; each stub appends its own name to a marker file, so a case can tell which tests were started.
// --mutants: watched-fail. Copies the runner, breaks one thing at a time, runs this test against the copy (--runner) and requires it red.
// Exit 0 = all pass.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const runner = path.resolve(args.includes("--runner") ? args[args.indexOf("--runner") + 1] : path.join(here, "ci-tests.mjs"));

if (args.includes("--mutants")) {
  const src = fs.readFileSync(path.join(here, "ci-tests.mjs"), "utf8");
  const MUT = [
    { id: "both-lists-stop-removed", from: "if (other.has(e.file)) stop(", to: "if (false) stop(" },
    { id: "long-reads-short-list", from: 'listName = "ci-tests-long.json"; i++;', to: 'listName = "ci-tests.json"; i++;' },
  ];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ci-list-mut-"));
  // the runner starts each test with --import <its own folder>/netguard-import.mjs: every copy needs it beside it, or no test starts (case 1 red)
  fs.copyFileSync(path.join(here, "netguard-import.mjs"), path.join(tmp, "netguard-import.mjs"));
  // a crash is never a catch (HEAD 13:00, as test-run-home.mjs): a run that does not end on its own summary line "test-ci-tests-list: ok/n"
  // with a FAIL line crashed (no result) and counts as survived. A copy of the runner with no change must be green first.
  const ranTo = (r) => { const out = String(r.stdout || ""); return r.status !== null && /^test-ci-tests-list: \d+\/\d+$/m.test(out) ? out : null; };
  { const cp = path.join(tmp, "ci-tests-unchanged.mjs"); fs.writeFileSync(cp, src);
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--runner", cp], { encoding: "utf8", timeout: 300000 });
    if (r.status !== 0 || !ranTo(r)) { console.log("test-ci-tests-list: the unchanged copy of the runner is not green (exit " + r.status + "): " + String((r.stdout || "") + (r.stderr || "")).trim().split("\n").slice(-3).join(" | ")); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(1); } }
  let bad = 0;
  for (const m of MUT) {
    if (src.split(m.from).length !== 2) { console.log("MUTANT NOT APPLIED " + m.id + " (from text found " + (src.split(m.from).length - 1) + " times)"); bad++; continue; }
    const cp = path.join(tmp, "ci-tests-" + m.id + ".mjs");
    fs.writeFileSync(cp, src.replace(m.from, () => m.to));
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--runner", cp], { encoding: "utf8", timeout: 300000 });
    const out = ranTo(r), crashed = !out;
    const caught = r.status !== 0 && !crashed && /^FAIL /m.test(out);
    console.log((caught ? "MUTANT KILLED " : "MUTANT SURVIVED ") + m.id + (crashed ? " (CRASHED: no result, exit " + r.status + ")" : ""));
    if (!caught) bad++;
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(bad ? "test-ci-tests-list: " + bad + " mutant(s) not caught" : "test-ci-tests-list: all mutants caught");
  process.exit(bad ? 1 : 0);
}

let ok = 0, n = 0;
const check = (name, cond, detail) => { n++; if (cond) { ok++; console.log("PASS " + name); } else console.log("FAIL " + name + (detail ? ": " + detail : "")); };
const mk = (short, long) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "ci-list-"));
  const files = new Set([...(short || []), ...(long || [])].map((e) => e.file));
  for (const f of files) fs.writeFileSync(path.join(d, f), "import fs from 'node:fs'; fs.appendFileSync(" + JSON.stringify(path.join(d, "marker.txt")) + ", " + JSON.stringify(f + "\n") + ");\n");
  if (short) fs.writeFileSync(path.join(d, "ci-tests.json"), JSON.stringify(short));
  if (long) fs.writeFileSync(path.join(d, "ci-tests-long.json"), JSON.stringify(long));
  return d;
};
const row = (file) => ({ file, plain: [], mutants: [] });
const run = (d, ...a) => {
  fs.rmSync(path.join(d, "marker.txt"), { force: true });
  const r = spawnSync(process.execPath, [runner, "--scripts", d, ...a], { encoding: "utf8", timeout: 60000 });
  const mp = path.join(d, "marker.txt");
  return { status: r.status, out: (r.stdout || "") + (r.stderr || ""), started: fs.existsSync(mp) ? fs.readFileSync(mp, "utf8").trim().split("\n") : [] };
};

{ // case 1: --list long starts the long list only
  const d = mk([row("test-short.mjs")], [row("test-long.mjs")]);
  const r = run(d, "--list", "long");
  check("case 1: --list long starts the long tests only", r.status === 0 && r.started.join() === "test-long.mjs", r.status + " " + r.started.join());
  const s = run(d);
  check("case 1: no --list starts the short tests only", s.status === 0 && s.started.join() === "test-short.mjs", s.status + " " + s.started.join());
}
{ // case 2: a file in both lists is a STOP, no test started
  const d = mk([row("test-a.mjs"), row("test-both.mjs")], [row("test-both.mjs")]);
  const r = run(d, "--list", "long");
  check("case 2: both lists, --list long: STOP, nothing started", r.status === 1 && /STOP/.test(r.out) && r.started.length === 0, r.status + " " + r.out.trim().split("\n").pop());
  const s = run(d);
  check("case 2: both lists, short list: STOP, nothing started", s.status === 1 && /STOP/.test(s.out) && s.started.length === 0, s.status + " " + s.out.trim().split("\n").pop());
}
{ // case 3: the same checks on the long list
  const d = mk([row("test-a.mjs")], [row("test-x.mjs"), row("test-x.mjs")]);
  const r = run(d, "--list", "long");
  check("case 3: a repeated name in the long list is a STOP", r.status === 1 && /listed twice/.test(r.out) && r.started.length === 0, r.status);
  const d2 = mk([row("test-a.mjs")], null);
  const r2 = run(d2, "--list", "long");
  check("case 3: no ci-tests-long.json is a STOP", r2.status === 1 && /ci-tests-long\.json is missing/.test(r2.out), r2.status + " " + r2.out.trim());
  const d3 = mk([row("test-a.mjs")], [row("test-gone.mjs")]);
  fs.rmSync(path.join(d3, "test-gone.mjs"));
  const r3 = run(d3, "--list", "long");
  check("case 3: a listed file that is not there is a STOP", r3.status === 1 && /not in/.test(r3.out), r3.status + " " + r3.out.trim());
}
{ // case 4: a wrong --list value is exit 2
  const d = mk([row("test-a.mjs")], [row("test-b.mjs")]);
  const r = run(d, "--list", "huge");
  check("case 4: --list huge is exit 2, nothing started", r.status === 2 && r.started.length === 0, r.status);
  const r2 = run(d, "--list");
  check("case 4: --list with no value is exit 2", r2.status === 2, r2.status);
}
console.log("test-ci-tests-list: " + ok + "/" + n);
process.exit(ok === n ? 0 : 1);
