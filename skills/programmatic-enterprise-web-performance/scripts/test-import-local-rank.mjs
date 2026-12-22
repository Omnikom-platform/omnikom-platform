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
  "google-roof-repair-alder-bay.json": { ...base, engine: "google", query: "roof repair Alder Bay", count: 14, err: null, myRank: 3, own: { name: "Alder Bay Roofing", by: ["name", "phone"] }, top5: [{ rank: 1, name: "Ridge Roofs" }, { rank: 2, name: "Harbor Gutters" }, { rank: 3, name: "Alder Bay Roofing" }] },
  "bing-roof-repair-alder-bay.json": { ...base, engine: "bing", query: "roof repair Alder Bay", count: 9, err: null, myRank: 5, own: { name: "Alder Bay Roofing", by: ["name", "phone"] }, top5: [{ rank: 1, name: "Ridge Roofs" }] },
  "google-gutter-installation-alder-bay.json": { ...base, engine: "google", query: "gutter installation Alder Bay", count: 11, err: null, myRank: null, own: null, top5: [{ rank: 1, name: "Harbor Gutters" }] },
  "bing-gutter-installation-alder-bay.json": { ...base, engine: "bing", query: "gutter installation Alder Bay", count: 0, err: "robot check", myRank: null, own: null, top5: [] },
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
    // L5: a rank is taken only from a row that says what it matched and names a town (OWN-RANK)
    const q = (name) => ({ ...base, engine: "google", query: name, count: 8, err: null, top5: [] });
    const wOld = world({
      "google-a.json": { ...q("a old ranked"), myRank: 2 },
      "google-b.json": { ...q("b old absent"), myRank: null },
      "google-c.json": { ...q("c no town"), myRank: 2, city: null, own: { name: "Alder Bay Roofing", by: ["name", "phone"] }, },
      "google-d.json": { ...q("d primary"), myRank: 2, city: "(primary)", own: { name: "Alder Bay Roofing", by: ["name", "phone"] }, },
      "google-e.json": { ...q("e name alone"), myRank: 2, own: { name: "Alder Bay Roofing", by: ["name"] } },
      "google-f.json": { ...q("f unsure"), myRank: null, own: null, notSure: { name: "Alder Bay Roofers", by: ["phone"] } },
      "google-g.json": { ...q("g no town absent"), myRank: null, city: null, own: null },
      "google-h.json": { ...q("h no listing"), count: 0, myRank: null, own: null },
    });
    await wOld.go();
    const old = J(wOld.out), st = old.summary.seeds.map((s) => [s.query[0], s.google.status, s.google.position]);
    check("L5: a row with no listing read is 'not read', never 'not found'", JSON.stringify(st.filter((x) => x[0] === "h")) === JSON.stringify([["h", "not read", null]]), JSON.stringify(st));
    check("L5: a row that does not say what it matched, names no town, or matched the name alone is 'not proven': never ranked, never 'not found'", JSON.stringify(st.filter((x) => x[0] !== "f" && x[0] !== "h")) === JSON.stringify(["a", "b", "c", "d", "e", "g"].map((k) => [k, "not proven", null])), JSON.stringify(st));
    check("L5: the reason says to read again", old.rows.filter((x) => x.status === "not proven").length === 6 && old.rows.filter((x) => x.status === "not proven").every((x) => /rank not proven, read again/.test(x.reason || "")), JSON.stringify(old.rows.map((x) => x.reason)));
    const f = old.summary.seeds.find((s) => s.query === "f unsure")?.google;
    check("L5: a 'not sure' row stays 'not sure' with the listing's name and what agreed, and no position", f?.status === "not sure" && f.position === null && /Alder Bay Roofers/.test(f.reason) && /phone/.test(f.reason), JSON.stringify(f));
    check("L5: neither kind is counted as ranked", old.summary.googleRanked === 0, JSON.stringify(old.summary.googleRanked));
    // L6: two points of one search are two rows; the search never gets one point's position as its own
    const p = (engine, query, pt, myRank) => ({ ...base, engine, query, count: 8, err: null, top5: [], myRank, own: { name: "Alder Bay Roofing", by: ["name", "phone"] }, ...(pt ? { lat: pt[0], lng: pt[1] } : {}) });
    const A1 = [47.1, -122.1], A2 = [47.2, -122.2];
    const wPt = world({
      "google-siding_47.1_-122.1.json": p("google", "siding", A1, 2), "google-siding_47.2_-122.2.json": p("google", "siding", A2, 7),
      "bing-siding_47.1_-122.1.json": p("bing", "siding", A1, 4), "bing-siding_47.2_-122.2.json": p("bing", "siding", A2, 4),
      "google-siding.json": { ...p("google", "siding", null, 1), own: undefined },
      "google-decks.json": p("google", "decks", null, 6),
      ...Object.fromEntries([A1, A2].flatMap((a) => ["google", "bing"].map((e) => [`${e}-gables_${a[0]}_${a[1]}.json`, p(e, "gables", a, 4)]))),
    });
    await wPt.go();
    const pt = J(wPt.out), sd = pt.summary.seeds.find((s) => s.query === "siding"), dk = pt.summary.seeds.find((s) => s.query === "decks"), gb = pt.summary.seeds.find((s) => s.query === "gables");
    check("L6: a row carries the point of its search; a file without one is read and has null", pt.rows.length === 10 && pt.rows.every((x) => "lat" in x && "lng" in x) && pt.rows.filter((x) => x.lat === null && x.lng === null).length === 2 && pt.rows.filter((x) => x.lat === 47.2 && x.lng === -122.2).length === 4, JSON.stringify(pt.rows.map((x) => [x.file, x.lat, x.lng])));
    const seen = sd?.points?.map((x) => [x.lat, x.google.status, x.google.position, x.bing.position]).sort();
    check("L6: the summary lists each point of a search with its own positions, without the internal reason", JSON.stringify(seen) === JSON.stringify([[47.1, "ranked", 2, 4], [47.2, "ranked", 7, 4], [null, "not proven", null, null]].sort()) && !JSON.stringify(sd.points).includes("reason"), JSON.stringify(sd));
    check("L6: points that differ give no position to the search ('by point'); points that agree give theirs, and a file without a point does not speak over them", sd?.google?.status === "by point" && sd.google.position === null && gb?.google?.position === 4 && gb.bing.position === 4 && dk?.google?.position === 6 && pt.summary.googleRanked === 2, JSON.stringify(pt.summary));
    check("L6: a search 'by point' on one engine is 'by point' on both, so the copy never counts it as not listed", sd?.bing?.status === "by point" && sd.bing.position === null && pt.summary.bingRanked === 1, JSON.stringify(sd));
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
  { name: "importer trusts a row without 'own'", patches: [{ file: "import-local-rank.mjs", from: '"own" in j && ', to: "" }], expect: [/^L5: a row that does not say what it matched/] },
  { name: "importer mixes the points of a search", patches: [{ file: "import-local-rank.mjs", from: 's[engine] = same ? judged[0][engine] : { position: null, status: "by point" };', to: "s[engine] = judged[0][engine];" }], expect: [/^L6: points that differ give no position/] },
  { name: "importer drops Bing", patches: [{ file: "import-local-rank.mjs", from: 'const ENGINES = ["google", "bing"];', to: 'const ENGINES = ["google"];' }], expect: [/^L1: a seed holds the Google position and the Bing position/] },
  { name: "client-copy-data ignores import-local-rank", patches: [{ file: "client-copy-data.mjs", from: "if (seeds.length) return { source: \"import-local-rank\"", to: "if (false) return { source: \"import-local-rank\"" }], expect: [/^L2: with the importer's result present/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-import-local-rank.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "IMPORT-LOCAL-RANK", scenarios, MUTANTS, scriptsDir, argv: A }));
}
