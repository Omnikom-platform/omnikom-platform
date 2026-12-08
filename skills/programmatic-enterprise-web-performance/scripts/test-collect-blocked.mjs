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
    // Maps is not in the beta (its own lines are MB1-MB10 in test-position.mjs): this test exercises the maps machinery, so it reads a copy of the parts list with the beta keys of part maps taken off
    // (the same pattern as K in test-step-contracts.mjs); the scripts it spawns inherit PEWP_ENGINE_PARTS.
    const mapsOnParts = path.join(tmp, "engine-parts-maps-on.json");
    fs.writeFileSync(mapsOnParts, JSON.stringify(JSON.parse(fs.readFileSync(path.join(SKILL, "schemas", "engine-parts.json"), "utf8")).map((p) => { if (p.id !== "maps") return p; const { beta, betaWhy, ...rest } = p; return rest; })));
    process.env.PEWP_ENGINE_PARTS = mapsOnParts;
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

    const p4 = pewp("c4", INVENTED("Springfield, IL"));
    r = await run(CC, [p4, "--only", "maps"]);
    check("4 --only maps with a home that has the entry and no node_modules: exit 3, last stdout line BLOCKED ... npm ci ..., and no 'npm install'", r.code === 3 && LINE.test(lastOut(r)) && /unblocks: npm ci/.test(lastOut(r)) && !/npm install/.test(r.out), `exit ${r.code} stdout ${r.so.slice(-300)} stderr ${r.se.slice(-200)}`);

    // 5 the family run prints its seconds and leaves them in seo-run/collect-times.json; a second family's run keeps the first entry
    const timesFile = path.join(p4, "seo-run", "collect-times.json"), times = () => { try { return JSON.parse(fs.readFileSync(timesFile, "utf8")); } catch { return null; } };
    const whole = (e, code) => !!e && Number.isInteger(e.seconds) && e.seconds >= 0 && e.exit === code && typeof e.endedAt === "string" && new Date(e.endedAt).toISOString() === e.endedAt;
    const t1 = times();
    check("5a a --only maps run (blocked) prints 'collect maps: <n> s' on its own line and writes its entry {seconds, endedAt, exit} to seo-run/collect-times.json", /^collect maps: \d+ s$/m.test(r.so) && whole(t1?.maps, 3), `stdout ${r.so.slice(-200)} file ${JSON.stringify(t1)}`);
    const r2 = await run(CC, [p4, "--only", "trends"]);
    const t2 = times();
    check("5b a second family's run (trends) prints its line and adds its entry; the maps entry is kept unchanged", /^collect trends: \d+ s$/m.test(r2.so) && whole(t2?.trends, 3) && JSON.stringify(t2?.maps) === JSON.stringify(t1?.maps), `stdout ${r2.so.slice(-200)} file ${JSON.stringify(t2)}`);
    // 6 the two flag forms of the pipeline leave an entry too, and say nothing extra (BLOCKED stays the last line)
    const p6 = pewp("c6", INVENTED("Springfield, IL")), file6 = path.join(p6, "seo-run", "collect-times.json"), t6 = () => { try { return JSON.parse(fs.readFileSync(file6, "utf8")); } catch { return null; } };
    const r6 = await run(CC, [p6, "--directories-only"], { env: { OMNIFRAME_COLLECTOR_HOME: emptyHome } });
    check("6a --directories-only (collector entry missing, stub): exit 3, last line still BLOCKED, entry 'directories-only' {seconds, endedAt, exit 3} written", r6.code === 3 && LINE.test(lastOut(r6)) && whole(t6()?.["directories-only"], 3), `exit ${r6.code} stdout ${r6.so.slice(-200)} file ${JSON.stringify(t6())}`);
    const r7 = await run(CC, [pewp("c7", INVENTED("United States")), "--maps-only"], { env: { OMNIFRAME_COLLECTOR_HOME: depHome } });
    const t7 = (() => { try { return JSON.parse(fs.readFileSync(path.join(tmp, "c7", ".pewp", "seo-run", "collect-times.json"), "utf8")); } catch { return null; } })();
    check("6b --maps-only (national, blocked): exit 3, last line BLOCKED, entry 'maps-only' written", r7.code === 3 && LINE.test(lastOut(r7)) && whole(t7?.["maps-only"], 3), `exit ${r7.code} stdout ${r7.so.slice(-200)} file ${JSON.stringify(t7)}`);
    fs.mkdirSync(path.dirname(timesFile), { recursive: true }); fs.writeFileSync(timesFile, "{ not json");
    const r3 = await run(CC, [p4, "--only", "maps"]);
    const t3 = times();
    check("5c a broken collect-times.json is replaced, never a crash: the run keeps its exit 3 and the file holds the maps entry", r3.code === 3 && whole(t3?.maps, 3), `exit ${r3.code} file ${JSON.stringify(t3)}`);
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
  { name: "the family time is not written", patches: [{ file: CC, from: "fs.writeFileSync(file, JSON.stringify(all, null, 2) + '\\n');", to: "void all;" }], expect: [/^5/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-collect-blocked.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "COLLECT BLOCKED", scenarios, MUTANTS, scriptsDir, argv: A }));
}
