// Usage: node test-temp-leaks.mjs [--only <case name part>]
// Proof that the named test makers leave no folder of their prefix in %TEMP% when a run ends (STEP7 7c).
// Each case runs one maker once, with TMP and TEMP (and TMPDIR) set to a fresh folder, then lists what is left in that folder.
// Red = a maker leaks; green = 0 folders of the prefixes the case names. Every child has a clock; a child that hits it is a FAIL
// (a killed run never reaches its exit handler, so it would leak for the wrong reason). A child that exits non-zero is a FAIL too:
// a maker that crashed at start would show 0 left over and prove nothing.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const A = process.argv.slice(2);
const only = A.includes("--only") ? A[A.indexOf("--only") + 1] : null;
const MIN = 60_000;

// name, script, args (the quickest mode that still makes the folders), the prefixes it must not leave, the clock
export const CASES = [
  { name: "test-start", script: "test-start.mjs", args: ["--no-mutants"], prefixes: ["pewp-start-"], limit: 10 * MIN },
  { name: "test-start mutant", script: "test-start.mjs", args: ["--mutant", "stale detection disabled"], prefixes: ["pewp-mutant-"], limit: 15 * MIN },
  { name: "test-reports", script: "test-reports.mjs", args: ["--no-mutants"], prefixes: ["pewp-reports-"], limit: 10 * MIN },
  { name: "test-measure mutants", script: "test-measure.mjs", args: ["--mutants", "--only", "error-status-cached", "--quiet"], prefixes: ["pewp-mut-"], limit: 10 * MIN },
  { name: "test-sitemap --help", script: "test-sitemap.mjs", args: ["--help"], prefixes: ["pewp-sm-home-"], limit: 2 * MIN }, // its home folder is made at import, before the usage line
  { name: "test-sitemap", script: "test-sitemap.mjs", args: ["--no-mutants"], prefixes: ["pewp-sm-home-"], limit: 10 * MIN },
  { name: "mutants-research", script: "mutants-research.mjs", args: ["--only", "lib: overlap threshold 0.8 -> 0.5", "--jobs", "1"], prefixes: ["pewp-mut-"], limit: 20 * MIN },
];

function stopTree(pid) { spawnSync("taskkill", ["/T", "/F", "/PID", String(pid)], { stdio: "ignore", windowsHide: true, timeout: 15000 }); }

function runCase(c) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-leakcheck-"));
  return new Promise((resolve) => {
    const env = { ...process.env, TMP: tmp, TEMP: tmp, TMPDIR: tmp, NODE_OPTIONS: "" };
    const t0 = Date.now();
    const p = spawn(process.execPath, [path.join(here, c.script), ...c.args], { stdio: ["ignore", "pipe", "pipe"], env, windowsHide: true });
    let out = "", timedOut = false;
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
    const timer = setTimeout(() => { timedOut = true; stopTree(p.pid); }, c.limit);
    let done = false;
    const end = (code) => {
      if (done) return; done = true; clearTimeout(timer);
      const left = fs.readdirSync(tmp);
      const mine = left.filter((n) => c.prefixes.some((x) => n.startsWith(x)));
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
      resolve({ code, timedOut, left, mine, ms: Date.now() - t0, tail: out.trim().split("\n").slice(-2).join(" | ").slice(0, 300) });
    };
    p.on("close", end);
    p.on("exit", (code) => setTimeout(() => end(code), 2000));
  });
}

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-temp-leaks.mjs [--only <case name part>]"); process.exit(0); }
  let bad = 0;
  for (const c of CASES.filter((x) => !only || x.name.includes(only))) {
    const r = await runCase(c);
    const why = r.timedOut ? `TIMED OUT after ${c.limit / 1000} s` : r.code !== 0 ? `the maker exited ${r.code} (${r.tail})` : r.mine.length ? `${r.mine.length} folder(s) left: ${r.mine.slice(0, 3).join(" ")}${r.mine.length > 3 ? " ..." : ""}` : "";
    const ok = !why;
    if (!ok) bad++;
    console.log(`${ok ? "PASS" : "FAIL"} ${c.name}: ${c.prefixes.join(",")} left ${r.mine.length}, all folders left ${r.left.length} (${Math.round(r.ms / 1000)} s)${why ? `\n     ${why}` : ""}`);
  }
  console.log(bad ? `TEMP LEAKS FAIL: ${bad}` : "TEMP LEAKS PASS");
  process.exit(bad ? 1 : 0);
}
