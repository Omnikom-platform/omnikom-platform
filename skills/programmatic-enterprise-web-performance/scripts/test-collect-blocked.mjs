// Usage: node test-collect-blocked.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof that capture-collect.mjs ends every exit 3 with one stdout line "BLOCKED: <what> | unblocks: <what>" (the run log reads BLOCKED, never FAILED):
// the collector entry missing, the collector dependencies not installed, a national business on the --maps-only form, and the --only form's dependency line (npm ci, never npm install).
// Fixtures: an invented business (Invented Staffing Co, invented-staffing.test) in a temp tree that holds a copy of scripts/ and of the collector's src/ (no node_modules); no network, no browser.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { runner, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const SKILL = path.resolve(here, "..");
const CC = "capture-collect.mjs";
const LINE = /^BLOCKED: .+ \| unblocks: .+/;
const lastOut = (r) => r.so.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() || "";
const INVENTED = (locName) => ({ name: "Invented Staffing Co", domain: "invented-staffing.test", industry: "staffing", market: { country: "US", language: "en" }, vocabulary: ["temp staffing"], locations: [{ name: locName }] });

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("collect-blocked"), home = path.join(tmp, "home"), netLog = path.join(tmp, "net.log");
  try {
    fs.mkdirSync(home);
    // the script runs from a temp skill tree: scripts/ (the copy under test, or a mutant copy), collector/src (no node_modules), rules/ and schemas/
    const tree = path.join(tmp, "skill"), sc = path.join(tree, "scripts");
    fs.cpSync(dir, sc, { recursive: true });
    fs.cpSync(path.join(SKILL, "collector", "src"), path.join(tree, "collector", "src"), { recursive: true });
    for (const d of ["rules", "schemas"]) if (fs.existsSync(path.join(SKILL, d))) fs.cpSync(path.join(SKILL, d), path.join(tree, d), { recursive: true });
    const run = runner(sc, home, netLog, ["OMNIFRAME_COLLECTOR_HOME"]);
    const pewp = (name, biz) => { const d = path.join(tmp, name, ".pewp"); fs.mkdirSync(d, { recursive: true }); if (biz) W(path.join(d, "business.json"), biz); return d; };

    const emptyHome = path.join(tmp, "empty-home"); fs.mkdirSync(emptyHome);
    let r = await run(CC, [pewp("c1")], { env: { OMNIFRAME_COLLECTOR_HOME: emptyHome } });
    check("1 a home with no collector entry: exit 3 and the last stdout line is 'BLOCKED: the collector entry ... | unblocks: ...'", r.code === 3 && LINE.test(lastOut(r)) && /collector entry not found/.test(lastOut(r)) && !/npm install/.test(lastOut(r)), `exit ${r.code} stdout ${r.so.slice(-300)} stderr ${r.se.slice(-200)}`);

    const depHome = path.join(tmp, "dep-home"); W(path.join(depHome, "src", "collect-amrit.mjs"), "// stub: never runs\n");
    r = await run(CC, [pewp("c2")], { env: { OMNIFRAME_COLLECTOR_HOME: depHome } });
    check("2 a home with the entry and no node_modules: exit 3, last stdout line 'BLOCKED: ... dependencies ... | unblocks: npm ci ...'", r.code === 3 && LINE.test(lastOut(r)) && /dependencies/.test(lastOut(r)) && /unblocks: npm ci/.test(lastOut(r)) && !/npm install/.test(lastOut(r)), `exit ${r.code} stdout ${r.so.slice(-300)} stderr ${r.se.slice(-200)}`);

    r = await run(CC, [pewp("c3", INVENTED("United States")), "--maps-only"], { env: { OMNIFRAME_COLLECTOR_HOME: depHome } });
    check("3 --maps-only for a national business (no city in business.json): exit 3, last stdout line 'BLOCKED: national business ... | unblocks: ...'", r.code === 3 && LINE.test(lastOut(r)) && /national business/.test(lastOut(r)) && !/npm install/.test(lastOut(r)), `exit ${r.code} stdout ${r.so.slice(-300)} stderr ${r.se.slice(-200)}`);

    r = await run(CC, [pewp("c4", INVENTED("Springfield, IL")), "--only", "maps"]);
    check("4 --only maps with a home that has the entry and no node_modules: exit 3, last stdout line BLOCKED ... npm ci ..., and no 'npm install'", r.code === 3 && LINE.test(lastOut(r)) && /unblocks: npm ci/.test(lastOut(r)) && !/npm install/.test(r.out), `exit ${r.code} stdout ${r.so.slice(-300)} stderr ${r.se.slice(-200)}`);
  } finally { rmTmp(tmp); }
  return results;
}

// the old form of each exit: the same words on stderr, no BLOCKED form
const OLD = "((w, u) => { console.error(w + ' (' + u + ')'); return 3; })(";
const MUTANTS = [
  { name: "the entry-missing exit prints the old stderr line", patches: [{ file: CC, from: "process.exit(blockedLine('collector entry not found: '", to: "process.exit(" + OLD + "'collector entry not found: '" }], expect: [/^1 /] },
  { name: "the dependencies exit prints the old stderr line", patches: [{ file: CC, from: "process.exit(blockedLine('collector dependencies not installed at '", to: "process.exit(" + OLD + "'collector dependencies not installed at '" }], expect: [/^2 /] },
  { name: "the national --maps-only exit prints to stderr", patches: [{ file: CC, from: "process.exit(blockedLine('national business or whole states only (no city in business.json): ' +", to: "process.exit(" + OLD + "'national business or whole states only (no city in business.json): ' +" }], expect: [/^3 /] },
  { name: "the --only dependency line says npm install", patches: [{ file: CC, from: "'npm ci in that folder (it installs what package-lock.json pins) through the heavy lock, then ' + again", to: "'npm install there through the heavy lock, then ' + again" }], expect: [/^4 /] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-collect-blocked.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "COLLECT BLOCKED", scenarios, MUTANTS, scriptsDir, argv: A }));
}
