// Usage: node test-google-typed-guard.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// GOOGLE-TYPED-SEARCH: the repo guard of CLAUDE.md rule 4 ("Google is read like a person; never load a built /search URL", owner 2026-12-12 02:23).
// Greps every non-test .mjs under skills/ and tools/ for google.com/search; a hit outside the allow list fails. No network, no browser.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp, W as writeFile } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const repoRoot = path.resolve(here, "..", "..", "..");   // skills/<skill>/scripts -> the repository root (the real tree, also for a mutant copy)

async function scenarios(dir) {
  const results = [], check = checker(results);
  const g = await import(pathToFileURL(path.join(dir, "lib-google-guard.mjs")).href + "?" + Math.random());
  const real = g.findViolations(repoRoot);
  check("the repo: no .mjs under skills/ or tools/ builds a google.com/search URL outside the allow list", real.length === 0, JSON.stringify(real.slice(0, 4)));
  check("the allow list holds the Maps read with its reason (plain HTTP request, no page, has not walled)", g.ALLOW.some((a) => /google-local\.mjs$/.test(a.file) && /plain HTTP request/.test(a.reason) && /has not walled/.test(a.reason)), JSON.stringify(g.ALLOW.map((a) => a.file)));
  check("the allowed files exist (a renamed file must not leave a stale allow entry)", g.ALLOW.every((a) => fs.existsSync(path.join(repoRoot, a.file))), JSON.stringify(g.ALLOW.filter((a) => !fs.existsSync(path.join(repoRoot, a.file))).map((a) => a.file)));
  // a scratch tree: one bad file, one allowed, one test file
  const t = mkTmp("gtguard");
  try {
    writeFile(path.join(t, "skills/x/collector/src/bad.mjs"), "await page.goto('https://www.google.com/search?q=' + encodeURIComponent(q));\n");
    writeFile(path.join(t, "tools/y/ok.mjs"), "const fine = 'https://www.google.com/';\n");
    writeFile(path.join(t, "skills/x/collector/src/note.mjs"), "// the old way was https://www.google.com/search?q=x, never again\n");
    writeFile(path.join(t, "skills/x/scripts/test-thing.mjs"), "const url = 'https://www.google.com/search?q=x';\n");
    const v = g.findViolations(t, []);
    check("a scratch copy with a navigate to a /search?q= URL is flagged (file and line); a comment, a test file and a home-page URL are not", v.length === 1 && v[0].file === "skills/x/collector/src/bad.mjs" && v[0].line === 1, JSON.stringify(v));
    const v2 = g.findViolations(t, [{ file: "skills/x/collector/src/bad.mjs", reason: "r" }]);
    check("an allow-listed file is not flagged", v2.length === 0, JSON.stringify(v2));
  } finally { rmTmp(t); }
  // CLAUDE.md rule 4 carries the dated line that names this test
  const claude = fs.existsSync(path.join(repoRoot, "CLAUDE.md")) ? fs.readFileSync(path.join(repoRoot, "CLAUDE.md"), "utf8") : "";
  check("CLAUDE.md rule 4 has the dated line (owner 2026-12-12 02:23) that names test-google-typed-guard.mjs", /Google is read like a person[^\n]*owner 2026-12-12 02:23[^\n]*test-google-typed-guard\.mjs/.test(claude.replace(/\n\s+/g, " ")), claude.length ? "line not found" : "CLAUDE.md missing");
  return results;
}

const GG = "lib-google-guard.mjs";
const MUTANTS = [
  { name: "g1 the scan finds nothing", patches: [{ file: GG, from: "if (PATTERN.test(t)) found.push(", to: "if (false) found.push(" }], expect: [/^a scratch copy with a navigate/] },
  { name: "g2 test files are not skipped and the allow list is ignored", patches: [{ file: GG, from: "if (isTestFile(rel) || ok.has(rel)) continue;", to: "if (false) continue;" }], expect: [/^a scratch copy with a navigate|^an allow-listed file|^the repo/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-google-typed-guard.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "GOOGLE TYPED GUARD", scenarios, MUTANTS, scriptsDir, argv: A }));
}
