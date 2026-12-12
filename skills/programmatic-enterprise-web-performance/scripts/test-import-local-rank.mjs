// Usage: node test-import-local-rank.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of the step import-local-rank (scripts/import-local-rank.mjs) and of the local-ranking section of the client copy's data (client-copy-data.mjs chooseLocalRank).
// L1 the importer turns captures/local/rank/ files (the shape the collector writes: query, city, count, err, myRank, top5, engine, capturedAt, capturedIn) into one row per
//    seed with the Google and the Bing position (or "not found", or "blocked"); L2 the copy's data takes its local ranking from the importer's result first; L3 falls back to
//    the grid when only the grid exists; L4 with neither there is NO section and no gap line in the copy: the reason is returned for the internal run log only.
// Invented names only. No network (netguard), no browser. Mutants: a patch to a copy of the scripts folder must turn the named case red.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { runner, J, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const SITE = "https://alder-bay-roofing.test/";
const ago = (d) => new Date(Date.now() - d * 86400000).toISOString();
const base = { city: "Alder Bay, WA", capturedAt: ago(1), capturedIn: "omnikom collector (plain request, US exit)" };
const FILES = {
  "google-roof-repair-alder-bay.json": { ...base, engine: "google", query: "roof repair Alder Bay", count: 14, err: null, myRank: 3, top5: [{ rank: 1, name: "Ridge Roofs" }, { rank: 2, name: "Harbor Gutters" }, { rank: 3, name: "Alder Bay Roofing" }] },
  "bing-roof-repair-alder-bay.json": { ...base, engine: "bing", query: "roof repair Alder Bay", count: 9, err: null, myRank: 5, top5: [{ rank: 1, name: "Ridge Roofs" }] },
  "google-gutter-installation-alder-bay.json": { ...base, engine: "google", query: "gutter installation Alder Bay", count: 11, err: null, myRank: null, top5: [{ rank: 1, name: "Harbor Gutters" }] },
  "bing-gutter-installation-alder-bay.json": { ...base, engine: "bing", query: "gutter installation Alder Bay", count: 0, err: "robot check", myRank: null, top5: [] },
  "own-profile.json": { ...base, engine: "google", name: "Alder Bay Roofing", reviews: { rating: 4.8, count: 61 } },
};

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("local-rank"), home = path.join(tmp, "home"), netLog = path.join(tmp, "net.log");
  fs.mkdirSync(home);
  const run = runner(dir, home, netLog);
  let n = 0;
  const world = (files, { rank = true } = {}) => {
    const cwd = path.join(tmp, "w" + n++), pewp = path.join(cwd, "site-checks", "alder-bay-roofing.test", ".pewp");
    W(path.join(pewp, "business.json"), { name: "Alder Bay Roofing", domain: "alder-bay-roofing.test", market: { country: "US", language: "en" } });
    if (rank) for (const [f, body] of Object.entries(files)) W(path.join(pewp, "captures", "local", "rank", f), body);
    return { cwd, pewp, out: path.join(pewp, "research", "local-rank.json"), go: () => run("import-local-rank.mjs", [SITE, "--cwd", cwd]) };
  };
  try {
    // L1
    let w = world(FILES), r = await w.go();
    const d = r.code === 0 && fs.existsSync(w.out) ? J(w.out) : null;
    const seed = (q) => d?.summary?.seeds?.find((s) => s.query === q);
    const roof = seed("roof repair Alder Bay"), gutter = seed("gutter installation Alder Bay");
    check("L1: the importer exits 0 and writes research/local-rank.json with one seed per query (2) from the 4 ranking files; the own-profile file is no ranking row", d && d.step === "local-rank" && d.summary.seeds.length === 2 && d.rows.length === 4, `${r.code} ${r.so} ${r.se} ${JSON.stringify(d?.summary)}`);
    check("L1: a seed holds the Google position and the Bing position (roof repair: Google 3, Bing 5)", roof?.google?.position === 3 && roof?.google?.status === "ranked" && roof?.bing?.position === 5 && roof?.bing?.status === "ranked", JSON.stringify(roof));
    check("L1: not in the list is 'not found' with no position (gutter on Google); a read that failed is 'blocked' with its reason (gutter on Bing)", gutter?.google?.position === null && gutter?.google?.status === "not found" && gutter?.bing?.position === null && gutter?.bing?.status === "blocked" && /robot check/.test(gutter?.bing?.reason || ""), JSON.stringify(gutter));
    check("L1: the summary counts the seeds ranked on each engine (Google 1, Bing 1)", d?.summary?.googleRanked === 1 && d?.summary?.bingRanked === 1, JSON.stringify(d?.summary));
    w = world({}, { rank: false }); r = await w.go();
    check("L1: no ranking files is BLOCKED (exit 3), the result file says blocked", r.code === 3 && /^BLOCKED: /m.test(r.so) && fs.existsSync(w.out) && J(w.out).status === "blocked", `${r.code} ${r.so}`);

    // L2 to L4: the data layer's choice
    const mod = await import(pathToFileURL(path.join(dir, "client-copy-data.mjs")).href + "?v=" + n);
    const choose = mod.chooseLocalRank;
    const wOk = world(FILES); await wOk.go();
    const c2 = typeof choose === "function" ? choose(wOk.pewp, true) : null;
    check("L2: with the importer's result present (and the grid too) the section comes from import-local-rank: 2 seeds, each with Google and Bing", c2?.source === "import-local-rank" && c2.seeds?.length === 2 && c2.seeds.every((s) => s.google && s.bing), JSON.stringify(c2));
    const wNo = world({}, { rank: false });
    const c3 = choose(wNo.pewp, true);
    check("L3: with only the grid the section falls back to the grid", c3?.source === "grid", JSON.stringify(c3));
    let c4, thrown = null;
    try { c4 = choose(wNo.pewp, false); } catch (e) { thrown = e; }
    check("L4: with neither the data layer does not stop: no section (source null) and the reason is returned for the internal log", !thrown && c4?.source === null && /import-local-rank/.test(c4.reason || "") && /grid/.test(c4.reason || ""), String(thrown || JSON.stringify(c4)));
    const wBl = world({}, { rank: false }); W(wBl.out, { step: "local-rank", status: "blocked", blocked: "no capture files" });
    const c5 = choose(wBl.pewp, false);
    check("L4: a blocked importer result counts as no result: no section, no stop", c5?.source === null, JSON.stringify(c5));
    const src = fs.readFileSync(path.join(dir, "client-copy-data.mjs"), "utf8");
    check("L4: the data layer no longer stops the whole copy for a missing grid (no 'has no steps[id=local-grid-import].evidence' stop) and collect() calls chooseLocalRank", !/has no steps\[id=local-grid-import\]\.evidence/.test(src) && /chooseLocalRank\(pewp, hasGrid\)/.test(src), "source check");
  } catch (e) { check("scenarios ran to the end", false, e.stack || e); }
  rmTmp(tmp);
  return results;
}

export const MUTANTS = [
  { name: "importer drops Bing", patches: [{ file: "import-local-rank.mjs", from: 'const ENGINES = ["google", "bing"];', to: 'const ENGINES = ["google"];' }], expect: [/^L1: a seed holds the Google position and the Bing position/] },
  { name: "client-copy-data ignores import-local-rank", patches: [{ file: "client-copy-data.mjs", from: "if (seeds.length) return { source: \"import-local-rank\"", to: "if (false) return { source: \"import-local-rank\"" }], expect: [/^L2: with the importer's result present/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-import-local-rank.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "IMPORT-LOCAL-RANK", scenarios, MUTANTS, scriptsDir, argv: A }));
}
