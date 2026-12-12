// PROFILE-WARM phase A test (written red first). Usage: node --import <netguard-import.mjs url> test-google-warm-guard.mjs [--scripts <dir>] [--no-mutants]
// Stub launchers throw; nothing here reaches Edge or the internet.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp, W as writeFile } from "./lib-test-kit.mjs";
const A = process.argv.slice(2);
if (A.includes("--help")) { console.log("usage: node test-google-warm-guard.mjs [--scripts <dir>] [--no-mutants]"); process.exit(0); }
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
const fail = async (p) => { try { await p; return null; } catch (e) { return e; } };
const readJ = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };

const repoRoot = path.resolve(here, "..", "..", "..");
async function scenarios(dir) {
  const results = [], check = checker(results);
  const g = await imp(dir, "lib-google-warm-guard.mjs");
  const real = g.findViolations(repoRoot);
  check("the repo: no .mjs starts a browser for a google.com page outside the warm launcher and the allow list", real.length === 0, JSON.stringify(real.slice(0, 6)));
  check("every allow entry has a reason (g2 shape) and names an existing file", g.ALLOW.every((a) => a.reason && a.reason.length > 10 && fs.existsSync(path.join(repoRoot, a.file))), JSON.stringify(g.ALLOW.map((a) => a.file)));
  check("gemini.google.com is named out of scope with a reason; the two old advisor scripts are allowed with the reason 'not part of the engine, never run by a job'", (g.OUT_OF_SCOPE || []).some((o) => /gemini\.google\.com/.test(o.host) && o.reason) && g.ALLOW.filter((a) => /docs\/advisor\/r[12]\//.test(a.file) && /not part of the engine, never run by a job/.test(a.reason)).length === 2, JSON.stringify({ o: g.OUT_OF_SCOPE, a: g.ALLOW.map((a) => a.file) }));
  const t = mkTmp("gwguard");
  try {
    writeFile(path.join(t, "skills/x/scripts/vantage.mjs"), "import { spawn } from 'node:child_process';\nspawn('msedge', ['https://www.google.com/']);\n");
    writeFile(path.join(t, "skills/x/collector/src/us-browser-reader.mjs"), "import { spawn } from 'node:child_process';\nconst HOME = 'https://www.google.com/';\nspawn('msedge', []);\n");
    writeFile(path.join(t, "skills/x/collector/src/engine.mjs"), "import { chromium } from 'patchright';\nawait page.goto('https://www.google.com/?hl=en');\n");
    writeFile(path.join(t, "skills/x/scripts/ai.mjs"), "import { spawn } from 'node:child_process';\nspawn('msedge', ['https://gemini.google.com/app']);\n");
    writeFile(path.join(t, "skills/x/scripts/plain.mjs"), "const s = 'https://www.google.com/';\n");
    writeFile(path.join(t, "skills/x/scripts/test-thing.mjs"), "import { spawn } from 'node:child_process';\nspawn('msedge', ['https://www.google.com/']);\n");
    const launcher = "skills/x/collector/src/us-browser-reader.mjs";
    const v = g.findViolations(t, [], { launcher });
    const files = v.map((x) => x.file).sort();
    check("(g1) a scratch vantage.mjs that spawns its own Edge for google.com is flagged; the launcher, a gemini file, a plain URL and a test file are not", files.includes("skills/x/scripts/vantage.mjs") && !files.includes(launcher) && !files.includes("skills/x/scripts/ai.mjs") && !files.includes("skills/x/scripts/plain.mjs") && !files.includes("skills/x/scripts/test-thing.mjs"), JSON.stringify(files));
    check("(g1) a patchright file that opens a google.com page is flagged (engine.mjs rule: no google.com page)", files.includes("skills/x/collector/src/engine.mjs"), JSON.stringify(files));
    const v2 = g.findViolations(t, [{ file: "skills/x/scripts/vantage.mjs", reason: "r long enough to count" }], { launcher });
    check("an allow-listed file is not flagged", !v2.map((x) => x.file).includes("skills/x/scripts/vantage.mjs"), JSON.stringify(v2));
    const bad = g.checkAllow([{ file: "skills/x/scripts/vantage.mjs", reason: "" }, { file: "skills/x/scripts/plain.mjs" }]);
    const short = g.checkAllow([{ file: "a.mjs", reason: "short" }, { file: "b.mjs", reason: "a reason that is long enough" }]);
    check("(g2) an allow entry with no reason is a problem; one with a short reason too; a good one is not", Array.isArray(bad) && bad.length === 2 && short.length === 1 && short[0].file === "a.mjs" && g.checkAllow([]).length === 0, JSON.stringify({ bad, short }));
  } finally { rmTmp(t); }
  return results;
}

const MUTANTS = [
  { name: "g1: the guard no longer sees a browser start", patches: [{ file: "lib-google-warm-guard.mjs", from: "const BROWSER_START = (c) => /child_process/.test(c) && ", to: "const BROWSER_START = (c) => false && " }], expect: [/^\(g1\) a scratch vantage/] },
  { name: "g2: the guard no longer checks that an allow entry has a reason", patches: [{ file: "lib-google-warm-guard.mjs", from: "if (!a || !a.file || !a.reason || String(a.reason).length <= 10) bad.push", to: "if (false) bad.push" }], expect: [/^\(g2\)/] },
];
if (isMain(import.meta.url)) process.exit(await main({ label: "GOOGLE WARM GUARD", scenarios, MUTANTS, scriptsDir, argv: A }));