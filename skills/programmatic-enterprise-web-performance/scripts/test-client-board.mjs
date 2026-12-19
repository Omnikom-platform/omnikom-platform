// Usage: node test-client-board.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of lib-board.mjs (CLIENT-BOARD): the coverage of one client's .pewp against the floors of client-board-contract.json.
// Fixtures are invented (board-fixtures/): they copy the SHAPE of a real client's files and none of its text. A missing fixture fails the run; nothing is skipped.
// No network, no browser. Real client data is never read here (the laptop-only acceptance test is test-client-board-acceptance.mjs).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { spawnSync } from "node:child_process";
import { checker, main, mkTmp, rmTmp, W, walk } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const FX = path.join(here, "board-fixtures");
const row = (cov, id) => cov.rows.find((r) => r.id === id);

async function scenarios(dir) {
  const results = [], check = checker(results);
  const need = ["sparse-shape/pewp/research/autocomplete.json", "sparse-shape/pewp/research/trends.json", "sparse-shape/pewp/research/serp.json", "absent/pewp/business.json", "rich/pewp/research/bing.json", "rich/site/alpha-service/index.html", "rich/site/beta-service/index.html"];
  for (const f of need) check("0: fixture present " + f, fs.existsSync(path.join(FX, f)), "missing fixture " + f);
  let lib;
  try { lib = await import(pathToFileURL(path.join(dir, "lib-board.mjs")).href + "?" + Math.random()); }
  catch (e) { check("1: lib-board.mjs loads", false, e.message); return results; }
  const contract = JSON.parse(fs.readFileSync(path.join(dir, "client-board-contract.json"), "utf8"));
  check("2: the contract has 14 rows, each with family, files, count, floor, reason", contract.rows.length === 14 && contract.rows.every((r) => r.family && r.files?.length && r.count && r.floor && r.reason), "rows " + contract.rows.length);

  // a client shaped like the one the owner saw: templates, one service's autocomplete, one trends row, results pages not localized
  const v = lib.buildCoverage({ pewp: path.join(FX, "sparse-shape", "pewp"), contract });
  const d = row(v, "demand");
  check("3: demand is a GAP and counts 73 phrases, not the 138 template seeds", d.state === "GAP" && d.got.count === 73, JSON.stringify([d.state, d.got]));
  check("4: demand names the services under 10 phrases", /service two/.test(d.detail) && /service six/.test(d.detail), d.detail);
  check("5: trends is a GAP with 1 row and 0 related queries", row(v, "trends").state === "GAP" && row(v, "trends").got.count === 1 && /0 related/.test(row(v, "trends").detail), JSON.stringify(row(v, "trends")));
  check("6: Google organic is a GAP: 15 pages, 15 not localized", row(v, "serp").state === "GAP" && /15 not localized/.test(row(v, "serp").detail), row(v, "serp").detail);
  check("7: the gap list holds demand phrases and trends by family name", v.gaps.includes("demand phrases") && v.gaps.includes("trends"), JSON.stringify(v.gaps));
  check("8: a family with no file is NOT COLLECTED, never 0", row(v, "ads").state === "NOT COLLECTED" && row(v, "ads").got.count === null, JSON.stringify(row(v, "ads")));
  check("9: every row names the contract floor and the source file", v.rows.length === 14 && v.rows.every((r) => r.needs === contract.rows[r.n - 1].floor && r.source.length > 0), "rows " + v.rows.length);
  check("10: no built site is NOT BUILT, not a gap", row(v, "site-phrases").state === "NOT BUILT" && !v.gaps.includes("phrases on the site"), JSON.stringify(row(v, "site-phrases")));
  const vs = lib.buildCoverage({ pewp: path.join(FX, "sparse-shape", "pewp"), contract, siteRoot: path.join(FX, "rich", "site") });
  check("11: demand below floor: row 14 says cannot check: demand below floor and names the demand row", row(vs, "site-phrases").state === "CANNOT CHECK" && /cannot check: demand below floor/.test(row(vs, "site-phrases").detail) && /demand phrases/.test(row(vs, "site-phrases").detail), row(vs, "site-phrases").detail);

  // one family file absent, a blocked file, a folder with nearly nothing
  const a = lib.buildCoverage({ pewp: path.join(FX, "absent", "pewp"), contract });
  check("12: with no demand files demand is NOT COLLECTED, not 0", row(a, "demand").state === "NOT COLLECTED" && row(a, "demand").got.count === null, JSON.stringify(row(a, "demand")));
  check("13: a blocked file shows its own text", /the token has expired/.test(row(a, "demand").detail), row(a, "demand").detail);
  check("14: a family that is read and under no floor is OK", row(a, "serp").state === "OK", JSON.stringify(row(a, "serp")));
  check("15: every row of an empty client is NOT COLLECTED or NOT BUILT", a.rows.filter((r) => !["serp"].includes(r.id)).every((r) => ["NOT COLLECTED", "NOT BUILT"].includes(r.state)), a.rows.map((r) => r.id + ":" + r.state).join(" "));

  // above the floor, then the built site
  const r = lib.buildCoverage({ pewp: path.join(FX, "rich", "pewp"), contract, siteRoot: path.join(FX, "rich", "site") });
  check("16: 160 phrases from 3 source kinds, 80 per service, is OK", row(r, "demand").state === "OK" && row(r, "demand").got.count === 160 && row(r, "demand").got.kinds === 3, JSON.stringify(row(r, "demand")));
  check("17: trends with a row and 10 related queries per service is OK", row(r, "trends").state === "OK", JSON.stringify(row(r, "trends")));
  const s = row(r, "site-phrases");
  check("18: the page with 3 of 10 phrases passes and the page with 2 of 10 is a GAP", s.state === "GAP" && /alpha service: 3 of 10/.test(s.detail) && /beta service: 2 of 10/.test(s.detail), s.detail);
  check("19: the gap list holds phrases on the site and not demand", r.gaps.includes("phrases on the site") && !r.gaps.includes("demand phrases"), JSON.stringify(r.gaps));
  check("20: an example phrase is shown for demand", typeof row(r, "demand").got.example === "string" && row(r, "demand").got.example.length > 0, JSON.stringify(row(r, "demand").got));

  // ---- reviewer additions: the floors come from the contract, the tie rule, templates never count, the board only reads
  const tmp = mkTmp("board"), P = (...p) => path.join(tmp, ...p);
  // JOB-13 A12b2c: a fixture workspace; every board.mjs spawn below inherits it, so no run reads the machine file or the real workspace
  // JOB-13 A12b2d: the main board runs read an EMPTY workspace (no host, so the gap list holds one client); the guard A12b2c has its own workspace with the canary host
  fs.mkdirSync(P("ws", "clients"), { recursive: true });
  fs.mkdirSync(P("ws2", "clients", "fixture-client", "site-checks", "canary.example.com", ".pewp"), { recursive: true });
  process.env.PEWP_WORKSPACE_DIR = P("ws");
  try {
    const clone = () => JSON.parse(JSON.stringify(contract)), rowOf = (c, id) => c.rows.find((x) => x.id === id);
    const richPewp = path.join(FX, "rich", "pewp"), richSite = path.join(FX, "rich", "site");
    const c1 = clone(); rowOf(c1, "demand").thresholds.perService = 100; rowOf(c1, "demand").floor = "ALT FLOOR TEXT";
    const r1 = lib.buildCoverage({ pewp: richPewp, contract: c1, siteRoot: richSite });
    check("21: a demand floor changed in the contract changes the row and its text", row(r1, "demand").state === "GAP" && row(r1, "demand").needs === "ALT FLOOR TEXT", JSON.stringify([row(r1, "demand").state, row(r1, "demand").needs]));
    const c2 = clone(); rowOf(c2, "site-phrases").thresholds.atLeast = 2;
    const r2 = lib.buildCoverage({ pewp: richPewp, contract: c2, siteRoot: richSite });
    check("22: a row 14 floor of 2 of 10 in the contract lets the 2-of-10 page pass", row(r2, "site-phrases").state === "OK", row(r2, "site-phrases").detail);

    // competitors, reviews and ads: 3 rows each; the floor is the contract's number
    W(P("f", "business.json"), { name: "Floor Co", vocabulary: ["alpha service"] });
    W(P("f", "approved", "competitors.json"), { rows: [1, 2, 3].map((i) => ({ name: "rival " + i, domain: "rival" + i + ".example" })) });
    W(P("f", "research", "reputation.json"), { rows: ["client", "r1", "r2"].flatMap((s) => ["google", "yelp"].map((site) => ({ subject: s, site, listed: true }))), summary: { subjects: ["client", "r1", "r2"].map((s) => ({ subject: s, sitesListed: 2, sitesChecked: 2, totalReviews: 4 })) } });
    W(P("f", "research", "ads.json"), { rows: ["client", "r1", "r2"].flatMap((s) => ["google-transparency", "meta-ad-library"].map((library) => ({ advertiser: s, library }))), summary: { advertisers: ["client", "r1", "r2"].map((s) => ({ advertiser: s, librariesChecked: 2 })) } });
    const f0 = lib.buildCoverage({ pewp: P("f"), contract });
    check("23a: 3 competitors, 3 rated subjects and 2 competitor ad libraries are GAPs at the contract floors", ["competitors", "reviews", "ads"].every((id) => row(f0, id).state === "GAP"), ["competitors", "reviews", "ads"].map((id) => id + ":" + row(f0, id).state).join(" "));
    const c3 = clone(); rowOf(c3, "competitors").thresholds = { atLeast: 3 }; rowOf(c3, "reviews").thresholds = { subjects: 3 }; rowOf(c3, "ads").thresholds = { others: 2 };
    const f1 = lib.buildCoverage({ pewp: P("f"), contract: c3 });
    check("23b: lowering those three floors in the contract turns them OK", ["competitors", "reviews", "ads"].every((id) => row(f1, id).state === "OK"), ["competitors", "reviews", "ads"].map((id) => id + ":" + row(f1, id).state).join(" "));

    // 28 and 29: reviews count per site and ads per library, as the floors say (client plus 5 others = 6 subjects)
    const six = ["client", "r1", "r2", "r3", "r4", "r5"];
    W(P("rg", "business.json"), { name: "Review Co", vocabulary: ["alpha service"] });
    W(P("rg", "research", "reputation.json"), { rows: six.map((s) => ({ subject: s, site: "google", listed: true })), summary: { subjects: six.map((s) => ({ subject: s, sitesChecked: 2, sitesListed: 1, totalReviews: 9 })) } });
    W(P("rb", "business.json"), { name: "Review Co", vocabulary: ["alpha service"] });
    W(P("rb", "research", "reputation.json"), { rows: six.flatMap((s) => ["google", "yelp"].map((site) => ({ subject: s, site, listed: true }))), summary: { subjects: six.map((s) => ({ subject: s, sitesChecked: 2, sitesListed: 2, totalReviews: 9 })) } });
    const rvG = row(lib.buildCoverage({ pewp: P("rg"), contract }), "reviews"), rvB = row(lib.buildCoverage({ pewp: P("rb"), contract }), "reviews");
    check("28: reviews with Google only for the client and 5 others is a GAP; Google plus a second site is OK", rvG.state === "GAP" && rvB.state === "OK", rvG.state + " | " + rvG.detail + " | " + rvB.state);
    W(P("ag", "business.json"), { name: "Ads Co", vocabulary: ["alpha service"] });
    W(P("ag", "research", "ads.json"), { rows: six.map((s) => ({ advertiser: s, library: "google-transparency" })), summary: { advertisers: six.map((s) => ({ advertiser: s, librariesChecked: 1 })) } });
    W(P("ab", "business.json"), { name: "Ads Co", vocabulary: ["alpha service"] });
    W(P("ab", "research", "ads.json"), { rows: six.flatMap((s) => ["google-transparency", "meta-ad-library"].map((library) => ({ advertiser: s, library }))), summary: { advertisers: six.map((s) => ({ advertiser: s, librariesChecked: 2 })) } });
    const adG = row(lib.buildCoverage({ pewp: P("ag"), contract }), "ads"), adB = row(lib.buildCoverage({ pewp: P("ab"), contract }), "ads");
    check("29: ads with one library only is a GAP; Google Ads Transparency and Meta Ad Library are OK", adG.state === "GAP" && adB.state === "OK", adG.state + " | " + adG.detail + " | " + adB.state);

    // 30: no laptop path on any line; only the path inside .pewp
    W(P("pa", "business.json"), { name: "Path Co", vocabulary: ["alpha service"] });
    W(P("pa", "local", "2026-01-01", "grid.json"), { status: "blocked", blocked: "no captures in E:\\Omnikom Platform\\x\\.pewp\\local\\2026-01-01 (C:\\Users\\someone\\tmp)" });
    const pc = lib.buildCoverage({ pewp: P("pa"), contract }), pt = JSON.stringify(pc.rows.map((r) => [r.detail, r.short, r.note, r.source, r.got.example]));
    check("30: no line shows a drive path; the maps line shows only the path inside .pewp", !/[A-Za-z]:[\\\/]/.test(pt.replace(/\\\\/g, "\\")) && /local\/2026-01-01/.test(row(pc, "maps").detail), row(pc, "maps").detail);

    // 30b and 30c: a URL is not a path (the drive-letter rule must not eat "https://"), and the data tables hide a path too
    W(P("pu", "business.json"), { name: "Url Co", vocabulary: ["alpha service"] });
    W(P("pu", "local", "2026-01-01", "grid.json"), { status: "blocked", blocked: "see https://example.test/some/page for the rule" });
    const pu = lib.buildCoverage({ pewp: P("pu"), contract });
    check("30b: a URL in a line is kept whole, only a drive path is cut", /https:\/\/example\.test\/some\/page/.test(row(pu, "maps").detail), row(pu, "maps").detail);
    const root2 = P("root2", "site-checks", "fixture-four.example", ".pewp");
    fs.cpSync(path.join(FX, "rich", "pewp"), root2, { recursive: true });
    W(path.join(root2, "research", "social.json"), { status: "ok", summary: { profilesRead: 1, blocked: 1 }, rows: [{ platform: "facebook", handle: "page-one", status: "blocked", blocked: "no capture in E:\\Omnikom Platform\\x\\.pewp\\research" }, { platform: "site", profileUrl: "https://example.test/profile", status: "read" }] });
    const bm = await import(pathToFileURL(path.join(dir, "board.mjs")).href + "?" + Math.random());
    const bh = bm.buildBoard({ skillDir: P("root2"), clientsDir: P("root2", "none") });
    check("30c: the whole page shows no drive path, and keeps its URLs", !/(?<![A-Za-z0-9])[A-Za-z]:[\\/](?![\\/])/.test(bh) && /https:\/\/example\.test\/profile/.test(bh), (bh.match(/.{20}(?<![A-Za-z0-9])[A-Za-z]:[\\/](?![\\/]).{30}/) || ["no leak, url missing"])[0]);

    // 2b: every contract row names the pipeline steps that collect it, and each is in pipeline.json
    const pj = JSON.parse(fs.readFileSync(path.join(here, "..", "pipeline.json"), "utf8")), ids = new Set((pj.steps ?? pj).map((x) => x.id));
    const badFix = contract.rows.filter((r) => !Array.isArray(r.fixedBy) || !r.fixedBy.length || r.fixedBy.some((id) => !ids.has(id))).map((r) => r.id);
    check("2b: every contract row names pipeline.json step ids in fixedBy", badFix.length === 0, "rows with a missing or unknown step: " + badFix.join(", "));

    // a phrase belongs to a service by the seed it came from first; only a phrase with no seed is tied by its own words
    W(P("t", "business.json"), { name: "Tie Co", vocabulary: ["alpha service", "beta service"] });
    W(P("t", "research", "autocomplete.json"), { rows: [{ seed: "alpha service", suggestion: "cheap quotes" }, { seed: "alpha service", suggestion: "beta service deals" }, { seed: "alpha service", suggestion: "alpha service near me" }] });
    W(P("t", "research", "gsc.json"), { rows: [{ query: "beta service near me" }] });
    const td = lib.demandOf(P("t"), ["alpha service", "beta service"]);
    check("24: a phrase is tied to a service by its seed first, then by its words when no seed names one", td.per["alpha service"].length === 3 && td.per["beta service"].length === 1, JSON.stringify(Object.fromEntries(Object.entries(td.per).map(([k, v]) => [k, v.map((x) => x.p)]))));

    // template seeds are not phrases a searcher typed
    W(P("s", "business.json"), { name: "Seed Co", vocabulary: ["alpha service"] });
    W(P("s", "research", "seeds.json"), { queries: Array.from({ length: 40 }, (_, i) => ({ query: "alpha service in town " + i, source: "template: service x place x pattern" })) });
    const sd = lib.buildCoverage({ pewp: P("s"), contract });
    check("25: a folder with only template seeds has demand NOT COLLECTED, not 40 phrases", row(sd, "demand").state === "NOT COLLECTED" && row(sd, "demand").got.count === null, JSON.stringify(row(sd, "demand")));

    // the contract holds the approved floors
    const by = (id) => rowOf(contract, id);
    check("26: the contract holds the approved floors: row 1 150, 3 kinds, 10 per service and the seed-first tie rule; row 14 3 of 10, NOT BUILT, cannot check",
      by("demand").thresholds.distinct === 150 && by("demand").thresholds.kinds === 3 && by("demand").thresholds.perService === 10 && /seed it was asked for/.test(by("demand").count) && /first/.test(by("demand").count) &&
      by("site-phrases").thresholds.atLeast === 3 && by("site-phrases").thresholds.top === 10 && /none = NOT BUILT/.test(by("site-phrases").count) && /cannot check: demand below floor/.test(by("site-phrases").count) && /board\.local\.json/.test(by("site-phrases").count) && !/board\.json/.test(by("site-phrases").count.replace(/board\.local\.json/g, "")),
      JSON.stringify([by("demand").thresholds, by("site-phrases").count]));

    // the board: only reads, writes only its own folder, shows the ledger first, reads the built site from board.local.json
    const root = P("root");
    fs.cpSync(richPewp, path.join(root, "site-checks", "fixture-three.example", ".pewp"), { recursive: true });
    W(path.join(root, "clients", "fixture-three", "profile.md"), "# Fixture Co Three\n");
    W(path.join(root, "clients", "fixture-three", "board.local.json"), { builtSite: richSite });
    fs.copyFileSync(path.join(here, "..", "pipeline.json"), path.join(root, "pipeline.json"));
    const snap = () => walk(root).map((f) => f.replace(/\\/g, "/") + "|" + fs.statSync(f).size + "|" + fs.statSync(f).mtimeMs).sort();
    const before = snap();
    const run = spawnSync(process.execPath, [path.join(dir, "board.mjs"), "--root", root, "--clients", path.join(root, "clients")], { encoding: "utf8", timeout: 120000, windowsHide: true });
    const after = snap(), added = after.filter((x) => !before.includes(x)).map((x) => x.split("|")[0].slice(root.length + 1));
    check("27a: the board writes one file under site-checks/_board and changes nothing else", run.status === 0 && added.length === 1 && added[0] === "site-checks/_board/board.html" && before.every((x) => after.includes(x)), "exit " + run.status + " added " + JSON.stringify(added) + " " + (run.stderr || "").slice(0, 300));
    const html = fs.existsSync(path.join(root, "site-checks", "_board", "board.html")) ? fs.readFileSync(path.join(root, "site-checks", "_board", "board.html"), "utf8") : "";
    check("27b: row 14 reads the built site from board.local.json", /alpha service<\/td>/.test(html) && /3 of 10 phrases in title, H1 or H2/.test(html) && /2 of 10 phrases in title, H1 or H2/.test(html), "html " + html.length);
    const i0 = html.indexOf("What we are not collecting"), i1 = html.indexOf("<h2>Condition</h2>"), i2 = html.indexOf("Data, family by family");
    check("27c: the page order is what we are not collecting, the condition, then the data; no raw JSON", i0 > 0 && i0 < i1 && i1 < i2 && /NOT COLLECTED/.test(html) && !/\{"[a-zA-Z]+":/.test(html), [i0, i1, i2].join(","));
    const iFirst = html.indexOf('class="row first"'), iFam = html.indexOf('<div class="row"><div class="fam">');
    const fixes = [...html.matchAll(/Fixed by: ([a-z-]+)/g)].map((m) => m[1]);
    check("28a: every gap row shows Fixed by: its pipeline step ids", fixes.length >= 3, "found " + fixes.length);
    const pipe = JSON.parse(fs.readFileSync(path.join(here, "..", "pipeline.json"), "utf8")), pidx = (pipe.steps ?? pipe).map((x) => x.id), rk = fixes.slice(0, html.indexOf("<h2>Condition</h2>") > 0 ? undefined : undefined).map((x) => pidx.indexOf(x));
    check("28b: First break is the first row of the gap list and the rows follow the pipeline's order", iFirst > 0 && iFirst < iFam && rk.slice(0, fixes.length).every((v, k, a) => k === 0 || a[k - 1] <= v || fixes[k - 1] === "autocomplete-import"), "first " + iFirst + " fam " + iFam + " ranks " + rk.join(","));
    // --help prints the usage and writes nothing; a root with no site-checks is one line and exit 1, not a stack
    const empty = P("empty"); fs.mkdirSync(empty, { recursive: true });
    const hp = spawnSync(process.execPath, [path.join(dir, "board.mjs"), "--help"], { cwd: empty, encoding: "utf8", timeout: 60000, windowsHide: true });
    const nr = spawnSync(process.execPath, [path.join(dir, "board.mjs"), "--root", empty, "--clients", empty, "--out", path.join(empty, "x.html")], { encoding: "utf8", timeout: 60000, windowsHide: true });
    const gOut = P("guard", "board.html"), gRun = spawnSync(process.execPath, [path.join(dir, "board.mjs"), "--root", root, "--clients", path.join(root, "clients"), "--out", gOut], { encoding: "utf8", timeout: 120000, windowsHide: true, env: { ...process.env, PEWP_WORKSPACE_DIR: P("ws2") } });
    const gHtml = fs.existsSync(gOut) ? fs.readFileSync(gOut, "utf8") : "";
    check("A12b2c: a board run that reads a workspace lists its hosts (canary.example.com is listed; the main runs read an empty one and do not list it)", gRun.status === 0 && gHtml.includes("canary.example.com") && !html.includes("canary.example.com"), "exit " + gRun.status + " guard html " + gHtml.length + " main html has canary " + html.includes("canary.example.com") + " " + (gRun.stderr || "").slice(0, 200));
    check("27d: --help prints the usage, exit 0, writes nothing; a root with no site-checks is one line and exit 1", hp.status === 0 && /usage/i.test(hp.stdout + hp.stderr) && fs.readdirSync(empty).length === 0 && nr.status === 1 && /^board: /m.test(nr.stderr) && !/node:fs/.test(nr.stderr), JSON.stringify([hp.status, (hp.stdout + hp.stderr).slice(0, 80), fs.readdirSync(empty), nr.status, nr.stderr.slice(0, 120)]));

    // CLIENT-BOARD-2: the completion score, the steps run, the detail of a tile
    const sOf = (cov, id) => row(cov, id)?.score;
    check("40: every contract row names score clauses, each with an id, a label and a floor that is a number, 'of' or a thresholds key",
      contract.rows.every((r) => Array.isArray(r.score) && r.score.length && r.score.every((c) => c.id && c.label && (typeof c.floor === "number" || c.floor === "of" || (/^thresholds\./.test(c.floor) && (r.thresholds ?? {})[c.floor.slice(11)] != null)))), contract.rows.filter((r) => !Array.isArray(r.score)).map((r) => r.id).join(","));
    // Sparse-shape by hand. demand: distinct 73 / 150 = 0.4867; kinds 1 / 3 = 0.3333; phrases per service: service one 73 and the five others 0, each min(1, n / 10),
    //   so (1 + 0 + 0 + 0 + 0 + 0) / 6 = 0.1667. The family is its lowest clause: 1/6.
    // trends: region rows 1 of 6 services = 0.1667, related queries 0 / 10 = 0, lowest 0. Google organic: (15 - 15 not localized) / 15 = 0. Bing: site: count not read = 0, so 0.
    // the 9 families with no file score 0 (NOT COLLECTED) and row 14 scores 0 (NOT BUILT). The mean of 14 families: (1/6 + 0 x 13) / 14 = 1/84 = 0.0119, 1 %, 0 of 14 at floor.
    check("41a: Sparse-shape demand scores its lowest clause, 1/6 (0.4867, 0.3333, 0.1667 worked by hand)", Math.abs((sOf(v, "demand")?.value ?? -1) - 1 / 6) < 1e-9 && JSON.stringify((sOf(v, "demand")?.clauses ?? []).map((c) => c.id + ":" + c.value.toFixed(4))) === JSON.stringify(["distinct:0.4867", "kinds:0.3333", "perService:0.1667"]), JSON.stringify(sOf(v, "demand")));
    check("41b: Sparse-shape trends, Google organic and Bing each score 0", ["trends", "serp", "bing"].every((id) => sOf(v, id)?.value === 0), JSON.stringify(["trends", "serp", "bing"].map((id) => sOf(v, id)?.value)));
    check("41c: Sparse-shape scores 1/84 = 1 %, 0 of 14 at floor", Math.abs((v.score?.value ?? -1) - 1 / 84) < 1e-9 && v.score?.pct === 1 && v.score?.atFloor === 0 && v.score?.of === 14, JSON.stringify(v.score));
    check("41d: NOT COLLECTED, NOT BUILT and CANNOT CHECK score 0 and keep their own name", sOf(v, "ads")?.value === 0 && sOf(v, "ads")?.named === "NOT COLLECTED" && sOf(v, "site-phrases")?.named === "NOT BUILT" && sOf(vs, "site-phrases")?.named === "CANNOT CHECK" && sOf(vs, "site-phrases")?.value === 0, JSON.stringify([sOf(v, "ads"), sOf(vs, "site-phrases")]));
    // rich: demand 160 / 150, 3 / 3, 80 / 10 per service, all 1. trends 2 of 2 rows and 10 related per service, 1. Google organic 2 captures, 0 not localized, 1. Bing 0 keywords with a volume, 0.
    // Row 14 with the built site: alpha service has 3 of 10 phrases (3 / 3 = 1), beta service 2 of 10 (2 / 3 = 0.6667): the mean is 5/6. The other 10 families score 0.
    // 3 at floor + 5/6 = 23/6; divided by 14 = 23/84 = 0.2738, 27 %, 3 of 14 at floor.
    check("41e: rich with its built site scores 23/84 = 27 %, 3 of 14 at floor", Math.abs((r.score?.value ?? -1) - 23 / 84) < 1e-9 && r.score?.pct === 27 && r.score?.atFloor === 3 && sOf(r, "demand")?.value === 1 && sOf(r, "bing")?.value === 0, JSON.stringify(r.score));
    check("41f: a family under one clause is not lifted by the others: Google organic at 1 with a not-localized page drops", (() => { const p3 = P("s3"); W(path.join(p3, "business.json"), { name: "S3", vocabulary: ["alpha service"] }); W(path.join(p3, "research", "serp.json"), { status: "ok", counts: { captures: 4, notLocalized: 1 }, captures: [] }); return Math.abs((sOf(lib.buildCoverage({ pewp: p3, contract }), "serp")?.value ?? -1) - 0.75) < 1e-9; })(), "4 pages, 1 not localized = 3/4");

    // steps run: N is read from the pipeline given, n from the run log in the client's .pewp
    const pj2 = JSON.parse(fs.readFileSync(path.join(here, "..", "pipeline.json"), "utf8")), sid = pj2.steps.filter((x) => !x.onDemand).map((x) => x.id);   // an onDemand step is never owed
    W(P("sr", "seo-run.json"), { version: 1, steps: [...sid.slice(0, 5).map((id) => ({ id, state: "RUN" })), { id: sid[0], state: "RUN" }, { id: sid[5], state: "RUN", adopted: true }, { id: sid[6], state: "BLOCKED" }, { id: sid[7], state: "PARTIAL" }, { id: sid[10], state: "PARTIAL" }, { id: "capture-old", state: "PARTIAL" }, { id: sid[8], state: "FAILED" }, { id: sid[9], state: "SKIPPED" }, { id: "capture-google", state: "RUN" }, { id: "collect-maps", state: "RUN" }] });
    const s1 = lib.stepsRun?.(P("sr"), pj2), s0 = lib.stepsRun?.(path.join(FX, "absent", "pewp"), pj2);
    check("42a: steps run counts RUN and adopted steps of the pipeline once each, not BLOCKED, PARTIAL, FAILED, SKIPPED or a step the pipeline no longer has", s1?.n === 6 && s1?.N === sid.length && s1?.text === "steps run: 6 of " + sid.length, JSON.stringify(s1));
    check("42b: N is read from the pipeline given, never typed in", lib.stepsRun?.(P("sr"), { steps: [{ id: sid[0] }, { id: sid[1] }, { id: "zz" }] })?.text === "steps run: 2 of 3", JSON.stringify(lib.stepsRun?.(P("sr"), { steps: [{ id: sid[0] }, { id: sid[1] }, { id: "zz" }] })));
    check("42c: a client with no run record shows no run yet, with N, and nothing is written", s0?.n === null && s0?.text === "no run yet" && s0?.N === sid.length && !fs.existsSync(path.join(FX, "absent", "pewp", "seo-run.json")), JSON.stringify(s0));

    // 6b: a tile's detail lists exactly the items its count says
    const dcount = (cov, pewp, siteRoot, service) => cov.rows.map((x) => { const dt = lib.detailOf?.({ pewp, contract, siteRoot, id: x.id, service }); return { id: x.id, want: service ? null : (x.got.count ?? 0), have: Array.isArray(dt?.items) ? dt.items.length : -1, claimed: dt?.count }; });
    for (const [nm, cov, pewp, sr] of [["Sparse-shape", v, path.join(FX, "sparse-shape", "pewp"), null], ["rich", r, richPewp, richSite]]) {
      const bad = dcount(cov, pewp, sr, null).filter((x) => x.want !== x.have || x.claimed !== x.have);
      check("43a: " + nm + ": every tile's detail has as many rows as its count, for all 14 families", bad.length === 0, JSON.stringify(bad.slice(0, 4)));
    }
    const sv = "alpha service", dd = lib.detailOf?.({ pewp: richPewp, contract, siteRoot: richSite, id: "demand", service: sv });
    check("43b: with a service picked, demand lists exactly that service's phrases, each with its kind, read date and service", dd?.items?.length === row(r, "demand")?.got?.perService?.[sv] && dd.items.every((x) => x.item && x.kind && "read" in x && x.services?.includes(sv)), JSON.stringify([dd?.items?.length, dd?.items?.[0]]));
    check("43c: a service scope never lists more than the whole, for any family", contract.rows.every((x) => (lib.detailOf?.({ pewp: richPewp, contract, siteRoot: richSite, id: x.id, service: sv })?.items?.length ?? 99999) <= (lib.detailOf?.({ pewp: richPewp, contract, siteRoot: richSite, id: x.id })?.items?.length ?? -1)), "scope wider than whole");

    // CLIENT-BOARD-2 round 2: the contract says how it scores, the bar is the lowest clause, the Gather label comes from the contract row, steps run shows partial, a full client scores 100 %
    check("44a: the contract writes the per-service mean and 'every service shows in the detail' into its text", /MEAN of min\(1, count \/ floor\) over the approved services/.test(contract.note) && /every service shows in the detail/.test(contract.note), contract.note.slice(-300));
    check("44b: the contract writes the steps-run rule: RUN steps only, adopted included, partial shown beside and never counted", /RUN steps only/.test(contract.stepsRun ?? "") && /adopted/.test(contract.stepsRun ?? "") && /n partial/.test(contract.stepsRun ?? "") && /never counted/.test(contract.stepsRun ?? ""), String(contract.stepsRun));
    check("44c: every clause has a label (the Gather button reads it)", contract.rows.every((x) => x.score.every((c) => typeof c.label === "string" && c.label.length > 2)), "label");
    // the approved clause floors, written out: a changed floor in the contract goes red here
    const SNAP = "demand:distinct=thresholds.distinct,kinds=thresholds.kinds,perService=thresholds.perService/service|trends:regionRow=1/service,related=thresholds.perService/service|serp:localized=of|bing:volume=of,siteCount=1|maps:localized=of,cities=of,pack=1|competitors:named=thresholds.atLeast|reviews:subjects=thresholds.subjects,client=1|ai:engines=2,answers=1|ads:others=thresholds.others,client=1|index:google=1,bing=1,services=of|social:unblocked=of,read=1|speed:mobile=1,desktop=1,crux=1|authority:domains=of|site-phrases:phrases=thresholds.atLeast/service";
    check("44d: the clause floors are the approved ones", contract.rows.map((x) => x.id + ":" + x.score.map((c) => c.id + "=" + c.floor + (c.per ? "/" + c.per : "")).join(",")).join("|") === SNAP, contract.rows.map((x) => x.id + ":" + x.score.map((c) => c.id + "=" + c.floor).join(",")).join("|").slice(0, 200));
    const dl = sOf(v, "demand")?.lowest, tl = sOf(v, "trends")?.lowest;
    check("45a: the tile's bar is the clause that sets the family's score: demand shows services at floor, 1 of 6, not 73 of 150", dl?.id === "perService" && dl?.text === "1 of 6 services at floor" && Math.abs((dl?.value ?? -1) - 1 / 6) < 1e-9, JSON.stringify(dl));
    check("45b: trends' lowest clause (a file with no related queries) is related queries at 0, and a NOT COLLECTED family still names its first clause at 0", tl?.id === "related" && tl?.value === 0 && sOf(v, "ads")?.lowest?.id === "others" && sOf(v, "ads")?.lowest?.value === 0, JSON.stringify([tl, sOf(v, "ads")?.lowest]));
    const gl = (cov, id) => lib.gatherOf?.(row(cov, id));
    check("46a: Gather says what and how much from the lowest clause's contract label: trends, related queries per service, 6 need 10 each, 0 at floor", gl(v, "trends") === "Gather trends: related or rising queries per service, 6 services need 10 each; 0 of 6 at floor", String(gl(v, "trends")));
    check("46b: Gather for a family with no file names its floor and 0", gl(v, "ads") === "Gather ads: competitors read in both libraries, needs 5; has 0", String(gl(v, "ads")));
    check("46c: a family that is OK, NOT BUILT or CANNOT CHECK has no Gather label", gl(r, "demand") === null && gl(v, "site-phrases") === null && gl(vs, "site-phrases") === null, JSON.stringify([gl(r, "demand"), gl(v, "site-phrases")]));
    check("47: steps run shows partial beside the count and never counts it", s1?.partial === 2 && s1?.n === 6 && s1?.text === "steps run: 6 of " + sid.length && s0?.partial === 0, JSON.stringify([s1, s0]));

    // a client with all 14 families at their floors: the hand number is 83/84 (13 families at 1, row 14: alpha 3 of 10 and beta 2 of 10 phrases, (1 + 2/3) / 2 = 5/6; (13 + 5/6) / 14 = 83/84)
    const full = P("full"); fs.cpSync(richPewp, full, { recursive: true });
    const LC = "local/2026-01-01/";
    const acf = JSON.parse(fs.readFileSync(path.join(full, "research", "autocomplete.json"), "utf8"));
    for (const sd of ["alpha service", "beta service"]) for (let i = 0; i < 40; i++) acf.rows.push({ seed: sd, suggestion: sd + " extra " + i, localized: true });
    W(path.join(full, "research", "autocomplete.json"), acf);
    W(path.join(full, "research", "gsc.json"), { rows: [{ query: "alpha service near me" }, { query: "beta service cost" }] });
    W(path.join(full, "research", "bing.json"), { status: "ok", keywords: [{ query: "alpha service x", related: true, relatedTo: "alpha service", volume: { value: 50 } }], skippedSeeds: [] });
    W(path.join(full, LC, "grid.json"), { status: "ok", plan: { captures: 4 }, summary: { localized: 4 }, points: [{ city: "Town A", localized: true }, { city: "Town A", localized: true }, { city: "Town B", localized: true }, { city: "Town B", localized: true }] });
    W(path.join(full, LC, "pack.json"), { status: "ok" });
    const six2 = ["client", "r1", "r2", "r3", "r4", "r5"];
    W(path.join(full, "approved", "competitors.json"), { rows: six2.slice(1).map((n) => ({ name: n, domain: n + ".example" })) });
    W(path.join(full, "research", "reputation.json"), { rows: six2.flatMap((s) => ["google", "yelp"].map((site) => ({ subject: s, site, listed: true }))), summary: { subjects: six2.map((s) => ({ subject: s, sitesChecked: 2, sitesListed: 2, totalReviews: 9 })) } });
    W(path.join(full, "research", "ai-oneshot.json"), { engines: [{ engine: "chatgpt", status: "read", counted: 3 }, { engine: "gemini", status: "read", counted: 3 }] });
    W(path.join(full, "research", "ads.json"), { rows: six2.flatMap((s) => ["google-transparency", "meta-ad-library"].map((library) => ({ advertiser: s, library }))), summary: { advertisers: six2.map((s) => ({ advertiser: s, running: true })) } });
    W(path.join(full, "research", "index.json"), { rows: [{ engine: "google", resultCount: 10 }, { engine: "bing", resultCount: 8 }], summary: { servicesListed: 2, servicesChecked: 2, servicesMissing: [] } });
    W(path.join(full, "research", "social.json"), { summary: { profilesRead: 2, blocked: 0 }, rows: [{ platform: "facebook", status: "read" }, { platform: "instagram", status: "read" }] });
    W(path.join(full, "psi", "2026-01-01.json"), { pages: [{ url: "https://x.example/", strategy: "mobile", medianOf: 3, performance: 90 }, { url: "https://x.example/", strategy: "desktop", medianOf: 3, performance: 95 }] });
    W(path.join(full, "crux", "origin.json"), { rows: [{ formFactor: "phone" }] });
    W(path.join(full, "authority.json"), { results: [{ domain: "a.example", inGraph: true }, { domain: "b.example", inGraph: true }], linkGap: [] });
    const fc = lib.buildCoverage({ pewp: full, contract, siteRoot: richSite });
    const notOne = fc.rows.filter((x) => x.id !== "site-phrases" && x.score.value !== 1).map((x) => x.id + ":" + x.score.value.toFixed(3) + ":" + x.score.lowest?.id);
    check("48a: a client with every family at its floor has 13 families at 1", notOne.length === 0, notOne.join(" | "));
    check("48b: and scores 83/84 = 99 %, 13 of 14 at floor", Math.abs((fc.score?.value ?? -1) - 83 / 84) < 1e-9 && fc.score?.pct === 99 && fc.score?.atFloor === 13, JSON.stringify(fc.score));
    // each clause, one at a time: a clause at half its floor puts the family at 0.5 and names that clause
    const half = [];
    for (const cr of contract.rows) for (const cl of cr.score) {
      const th = cr.thresholds ?? {}, fl = cl.floor === "of" ? 10 : typeof cl.floor === "string" ? th[cl.floor.slice(11)] : cl.floor, svc = ["a", "b"];
      const have = {}, of = {};
      for (const k of cr.score) { of[k.id] = 10; const f = k.floor === "of" ? 10 : typeof k.floor === "string" ? th[k.floor.slice(11)] : k.floor; have[k.id] = k.per ? [f, f] : f; }
      have[cl.id] = cl.per ? [fl, 0] : fl / 2;
      const sc = lib.scoreRow(cr, "GAP", have, of, svc, th);
      if (Math.abs(sc.value - 0.5) > 1e-9 || sc.lowest?.id !== cl.id) half.push(cr.id + "." + cl.id + "=" + sc.value);
    }
    check("49: every clause of every family, at half its floor, sets the family at 0.5 and is named as the lowest", half.length === 0, half.join(" "));
    check("49b: a family's score is its lowest clause, not the mean of the clauses", (() => { const cr = contract.rows[0], sc = lib.scoreRow(cr, "GAP", { distinct: 150, kinds: 3, perService: [10, 0] }, {}, ["a", "b"], cr.thresholds); return Math.abs(sc.value - 0.5) < 1e-9; })(), "");

    // reviewer round (CLIENT-BOARD-2): a family with no floor number still says "of" something, never a bare 0 (the Authority tile read "0")
    const shortText = [...v.rows, ...a.rows].filter((x) => x.score.lowest).map((x) => x.id + ": " + x.score.lowest.text);
    check("50a: every family with a lowest clause says 'N of ...' in its bar text, also when the floor is the size of a file it has not got", shortText.every((t) => / of /.test(t)), shortText.filter((t) => !/ of /.test(t)).join(" | "));
    check("50b: Sparse-shape Authority (no file) reads '0 of every one found or planned'", sOf(v, "authority")?.lowest?.text === "0 of every one found or planned", String(sOf(v, "authority")?.lowest?.text));
    check("50c: a clause with a floor number keeps it: demand reads '1 of 6 services at floor', ads reads '0 of 5'", sOf(v, "demand")?.lowest?.text === "1 of 6 services at floor" && sOf(v, "ads")?.lowest?.text === "0 of 5", JSON.stringify([sOf(v, "demand")?.lowest?.text, sOf(v, "ads")?.lowest?.text]));

    // a per-service clause is the MEAN of min(1, count / floor) over the services, not the share of services at floor: [5, 10, 0] against 10 is (0.5 + 1 + 0) / 3 = 0.5, not 1/3
    const dc = contract.rows[0], mean = lib.scoreRow(dc, "GAP", { distinct: 150, kinds: 3, perService: [5, 10, 0] }, {}, ["a", "b", "c"], dc.thresholds);
    check("52: a per-service clause scores the mean of min(1, count / floor): [5, 10, 0] against 10 is 0.5, and the bar says 1 of 3 services at floor", Math.abs(mean.value - 0.5) < 1e-9 && mean.lowest?.text === "1 of 3 services at floor" && Math.abs(lib.scoreRow(dc, "GAP", { distinct: 150, kinds: 3, perService: [25, 10, 5] }, {}, ["a", "b", "c"], dc.thresholds).value - 5 / 6) < 1e-9, JSON.stringify(mean));

    // every family's clauses on two partial clients, worked by hand. A is short in one way, B in the opposite way, so a clause read as always 1 or always 0 shows in one of them.
    // services = 2 (alpha service, beta service). Values below are min(1, have / floor), per-service clauses averaged over the 2 services.
    const mkPart = (name, over) => { const p = P(name); fs.cpSync(full, p, { recursive: true }); fs.rmSync(path.join(p, "crux"), { recursive: true, force: true }); over(p); return lib.buildCoverage({ pewp: p, contract, siteRoot: richSite }); };
    const tr = (n1, n2) => ({ step: "trends", status: "ok", rows: [["alpha service", n1], ["beta service", n2]].filter(([, n]) => n != null).map(([service, n]) => ({ service, stateRank: 1, metroRank: 1, related: Array.from({ length: n }, (_, i) => service + " r" + i) })) });
    const bizOf = (n) => ({ name: "Part Co", domain: "part.example", vocabulary: ["alpha service", "beta service"], locations: [{ serviceArea: Array.from({ length: n }, (_, i) => "City " + i) }] });
    const rev = (full3, g1) => { const sub = ["client", "r1", "r2", "r3", "r4", "r5"], two = new Set(full3); return { rows: sub.flatMap((s) => (two.has(s) ? ["google", "yelp"] : ["google"]).map((site) => ({ subject: s, site, listed: true }))), summary: { subjects: sub.map((s) => ({ subject: s, totalReviews: 9 })) } }; };
    const adv = (both, one) => { const lib2 = (x, libs) => libs.map((library) => ({ advertiser: x, library })); return { rows: [...both.flatMap((x) => lib2(x, ["google-transparency", "meta-ad-library"])), ...one.flatMap((x) => lib2(x, ["google-transparency"]))], summary: { advertisers: [...both, ...one].map((x) => ({ advertiser: x })) } }; };
    const partA = mkPart("partA", (p) => {
      W(path.join(p, "business.json"), bizOf(4)); W(path.join(p, "research", "trends.json"), tr(5, null));
      W(path.join(p, "research", "bing.json"), { status: "ok", keywords: [1, 2, 3].map((i) => ({ query: "k" + i, volume: { value: 10 } })), skippedSeeds: ["s1", "s2"] });
      W(path.join(p, LC, "grid.json"), { status: "ok", plan: { captures: 8 }, summary: { localized: 6 }, points: [{ city: "City 0" }, { city: "City 1" }] }); W(path.join(p, LC, "pack.json"), { status: "blocked", blocked: "not read" });
      W(path.join(p, "approved", "competitors.json"), { rows: ["c1", "c2", "c3"].map((n) => ({ name: n, domain: n + ".example" })) });
      W(path.join(p, "research", "reputation.json"), rev(["r1", "r2", "r3"]));
      W(path.join(p, "research", "ai-oneshot.json"), { engines: [{ engine: "chatgpt", status: "read", counted: 0 }] });
      W(path.join(p, "research", "ads.json"), adv(["r1", "r2"], ["client", "r3"]));
      W(path.join(p, "research", "index.json"), { rows: [{ engine: "google", resultCount: 10 }], summary: { servicesChecked: 4, servicesMissing: ["x"] } });
      W(path.join(p, "research", "social.json"), { summary: { profilesRead: 3, blocked: 1 }, rows: [{ platform: "facebook", status: "read" }] });
      W(path.join(p, "psi", "2026-01-01.json"), { pages: [{ url: "https://x.example/", strategy: "mobile", medianOf: 3, performance: 90 }, { url: "https://x.example/", strategy: "desktop", medianOf: 1, performance: 95 }] });
      W(path.join(p, "authority.json"), { results: [{ domain: "a.example" }, { domain: "b.example" }, { domain: "c.example" }, { domain: "d.example", inGraph: false }] });
    });
    const partB = mkPart("partB", (p) => {
      W(path.join(p, "business.json"), bizOf(2)); W(path.join(p, "research", "trends.json"), tr(10, 12));
      W(path.join(p, "research", "bing.json"), { status: "ok", keywords: [{ query: "k1", volume: { value: 10 } }], skippedSeeds: [] });
      W(path.join(p, LC, "grid.json"), { status: "ok", plan: { captures: 4 }, summary: { localized: 4 }, points: [{ city: "City 0" }, { city: "City 1" }] }); W(path.join(p, LC, "pack.json"), { status: "ok" });
      W(path.join(p, "approved", "competitors.json"), { rows: ["c1", "c2", "c3", "c4", "c5", "c6", "c7"].map((n) => ({ name: n, domain: n + ".example" })) });
      W(path.join(p, "research", "reputation.json"), rev(["client", "r1"]));
      W(path.join(p, "research", "ai-oneshot.json"), { engines: [{ engine: "chatgpt", status: "read", counted: 2 }, { engine: "gemini", status: "read", counted: 2 }] });
      W(path.join(p, "research", "ads.json"), adv(["client", "r1"], ["r2"]));
      W(path.join(p, "research", "index.json"), { rows: [{ engine: "google", resultCount: 0 }, { engine: "bing", resultCount: 8 }], summary: { servicesChecked: 2, servicesMissing: [] } });
      W(path.join(p, "research", "social.json"), { summary: { profilesRead: 0, blocked: 2 }, rows: [] });
      W(path.join(p, "psi", "2026-01-01.json"), { pages: [{ url: "https://x.example/", strategy: "mobile", medianOf: 1, performance: 90 }, { url: "https://x.example/", strategy: "desktop", medianOf: 3, performance: 95 }] });
      W(path.join(p, "crux", "origin.json"), { rows: [{ formFactor: "phone" }] });
      W(path.join(p, "authority.json"), { results: [{ domain: "a.example" }, { domain: "b.example" }] });
    });
    const WANT_A = "trends.regionRow=0.5 trends.related=0.25 bing.volume=0.6 bing.siteCount=0 maps.localized=0.75 maps.cities=0.5 maps.pack=0 competitors.named=0.6 reviews.subjects=0.5 reviews.client=0 ai.engines=0.5 ai.answers=0 ads.others=0.4 ads.client=0 index.google=1 index.bing=0 index.services=0.75 social.unblocked=0.75 social.read=1 speed.mobile=1 speed.desktop=0 speed.crux=0 authority.domains=0.75";
    const WANT_B = "trends.regionRow=1 trends.related=1 bing.volume=1 bing.siteCount=1 maps.localized=1 maps.cities=1 maps.pack=1 competitors.named=1 reviews.subjects=0.3333 reviews.client=1 ai.engines=1 ai.answers=1 ads.others=0.2 ads.client=1 index.google=0 index.bing=1 index.services=1 social.unblocked=0 social.read=0 speed.mobile=0 speed.desktop=1 speed.crux=1 authority.domains=1";
    const gotOf = (cov, want) => want.split(" ").map((kv) => kv.split("=")[0]).map((k) => { const [id, cl] = k.split("."), c = row(cov, id)?.score?.clauses?.find((x) => x.id === cl); return k + "=" + (c ? +c.value.toFixed(4) : "none"); }).join(" ");
    check("51a: partial client A, each clause of 11 families at the value worked by hand (trends 1 of 2 rows and 5 related queries of 10 per service, Bing 3 of 5 seeds, maps 6 of 8 captures and 2 of 4 cities, competitors 3 of 5, reviews 3 of 6, ads 2 of 5, index 3 of 4 services, social 3 of 4, authority 3 of 4)", gotOf(partA, WANT_A) === WANT_A, gotOf(partA, WANT_A));
    check("51b: partial client B, the same clauses short the opposite way (client rated, Bing site count read, pack read, CrUX read, social 0 of 2)", gotOf(partB, WANT_B) === WANT_B, gotOf(partB, WANT_B));
    check("51c: A's families are the lowest clause: bing 0, reviews 0, speed 0, trends 0.25; B's: reviews 0.3333, ads 0.2, social 0", ["bing:0", "reviews:0", "speed:0", "trends:0.25"].every((s) => +row(partA, s.split(":")[0]).score.value.toFixed(4) === +s.split(":")[1]) && ["reviews:0.3333", "ads:0.2", "social:0"].every((s) => +row(partB, s.split(":")[0]).score.value.toFixed(4) === +s.split(":")[1]), JSON.stringify(partA.rows.map((x) => x.id + ":" + x.score.value.toFixed(3))));

    // 6b on a client with all 14 families filled: every tile's detail lists exactly its count
    const fbad = fc.rows.map((x) => { const dt = lib.detailOf?.({ pewp: full, contract, siteRoot: richSite, id: x.id }); return { id: x.id, want: x.got.count ?? 0, have: Array.isArray(dt?.items) ? dt.items.length : -1 }; }).filter((x) => x.want !== x.have);
    check("43d: full client: all 14 tiles list as many items as their count", fbad.length === 0, JSON.stringify(fbad));
    const fs1 = lib.detailOf?.({ pewp: full, contract, siteRoot: richSite, id: "trends", service: "alpha service" });
    check("43e: with a service picked, trends lists that service's row only", fs1?.items?.length === 1 && fs1.items[0].services.includes("alpha service"), JSON.stringify(fs1?.items?.map((x) => x.item)));
    check("43f: every detail names its files by relative name and the steps that collect it", contract.rows.every((x) => { const dt = lib.detailOf?.({ pewp: full, contract, siteRoot: richSite, id: x.id }); return Array.isArray(dt?.files) && dt.files.every((f) => !/^[A-Za-z]:|^\//.test(f)) && JSON.stringify(dt?.steps) === JSON.stringify(x.fixedBy); }), "files or steps");
    // ---- OMNIKOM-IO-PROFILE (M392): board.json beside the record: NOT APPLICABLE, UNKNOWN and national readings
    const naFiles = (p, caps) => {
      W(path.join(p, "business.json"), { name: "Nat Co", vocabulary: ["alpha service", "beta service"] });
      W(path.join(p, "research", "serp.json"), { counts: { captures: caps, notLocalized: 0 }, captures: Array.from({ length: caps }, (_, i) => ({ query: "alpha service " + i, location: { localized: true } })) });
      W(path.join(p, "approved", "competitors.json"), { rows: [1, 2, 3].map((i) => ({ name: "rival " + i, domain: "rival" + i + ".example" })) });
    };
    naFiles(P("na"), 1); naFiles(P("na5"), 5);
    const naFacts = new Set(["F-GBP"]), naBase = lib.buildCoverage({ pewp: P("na"), contract });
    const naWith = (rows, pewp = P("na"), factIds = naFacts) => lib.buildCoverage({ pewp, contract, client: { rows, factIds } });
    const naOk = { applies: false, why: "national B2B, no service area", source: "M392" };
    const naC1 = naWith({ maps: naOk }), naM1 = row(naC1, "maps"), naRest = naC1.rows.filter((r) => r.id !== "maps");
    check("NA1: an accepted NA row is NOT APPLICABLE with its why and source, no Gather, still in the list of 14, not in the gap list", naM1.state === "NOT APPLICABLE" && naM1.detail === "NOT APPLICABLE: national B2B, no service area (M392)" && lib.gatherOf(naM1) === null && naC1.rows.length === 14 && !naC1.gaps.includes(naM1.family) && naM1.score.named === "NOT APPLICABLE", JSON.stringify([naM1.state, naM1.detail, naC1.gaps]));
    check("NA2: the NA row is neither met nor missing: label 'of 13 that apply; 1 not applicable', percent is the other rows over 13", naC1.score.of === 13 && naC1.score.na === 1 && naC1.score.text.endsWith("of 13 that apply; 1 not applicable") && naC1.score.pct === Math.round(naRest.reduce((a, r) => a + r.score.value, 0) / 13 * 100) && naC1.score.atFloor === naRest.filter((r) => r.score.value >= 1).length, JSON.stringify(naC1.score));
    for (const [tag, bad] of [["no source", { applies: false, why: "national B2B, no service area" }], ["no why", { applies: false, source: "M392" }], ["empty why", { applies: false, why: "  ", source: "M392" }]]) {
      const rb = naWith({ maps: bad }), mb = row(rb, "maps");
      check("NA3: NA with " + tag + " is refused and the row scores as before", mb.state === row(naBase, "maps").state && mb.naRefused === "NA refused: needs why and source" && mb.detail.includes("NA refused: needs why and source") && rb.score.of === 14 && rb.score.na === 0 && JSON.stringify(mb.score) === JSON.stringify(row(naBase, "maps").score), JSON.stringify([mb.state, mb.naRefused, rb.score.of]));
    }
    const naSrc = (s, ids = naFacts) => row(naWith({ maps: { applies: false, why: "w", source: s } }, P("na"), ids), "maps").state;
    check("NA4: the source is an M number or a facts row id that exists; any other text is refused", naSrc("M392") === "NOT APPLICABLE" && naSrc("F-GBP") === "NOT APPLICABLE" && naSrc("F-NOPE") !== "NOT APPLICABLE" && naSrc("see the owner") !== "NOT APPLICABLE" && naSrc("M") !== "NOT APPLICABLE" && naSrc("F-GBP", new Set()) !== "NOT APPLICABLE" && naSrc("F-GBP", null) !== "NOT APPLICABLE", [naSrc("M392"), naSrc("F-GBP"), naSrc("F-NOPE"), naSrc("see the owner"), naSrc("F-GBP", new Set())].join(" | "));
    const naRD = { reading: "national" }, naNt = naWith({ serp: naRD, competitors: naRD, demand: naRD, trends: naRD }), naNs = row(naNt, "serp"), naN5 = row(naWith({ serp: naRD }, P("na5")), "serp");
    check("NAT1: a national reading says US national, serp asks services x 1 (2 services: floor 2, a GAP at 1 page), competitors and demand and trends keep the contract numbers", /US national/.test(naNs.needs) && /services x 1/.test(naNs.needs) && naNs.score.clauses[0].floor === 2 && naNs.state === "GAP" && row(naBase, "serp").score.clauses[0].floor === 1 && ["demand", "trends", "competitors"].every((id) => /US national/.test(row(naNt, id).needs)) && row(naNt, "competitors").score.clauses[0].floor === 5 && row(naNt, "competitors").score.value === row(naBase, "competitors").score.value, JSON.stringify([naNs.needs, naNs.score.clauses[0], naNs.state]));
    check("NAT1b: the national floor never goes below the figure for one city: 5 pages for 2 services keep a floor of 5", naN5.score.clauses[0].floor === 5 && naN5.state === "OK" && /US national/.test(naN5.needs), JSON.stringify([naN5.state, naN5.score.clauses[0]]));
    const ns2 = naWith({ speed: naRD, maps: naRD }), naSp = row(ns2, "speed");
    check("NAT2: a reading on a row with no city term is refused and changes nothing", naSp.readingRefused === "reading refused: no city term" && naSp.needs === row(naBase, "speed").needs && JSON.stringify(naSp.score) === JSON.stringify(row(naBase, "speed").score) && row(ns2, "maps").readingRefused === "reading refused: no city term" && row(ns2, "maps").needs === row(naBase, "maps").needs, JSON.stringify([naSp.readingRefused, naSp.needs]));
    const naUn = naWith({ reviews: { applies: "unknown", why: "the Maps lookup could not run" } }), naUr = row(naUn, "reviews");
    check("UNK1: UNKNOWN shows its why, scores 0, stays in the gap list and is never NA", naUr.state === "UNKNOWN" && naUr.detail === "UNKNOWN: the Maps lookup could not run" && naUr.score.value === 0 && naUn.gaps.includes(naUr.family) && naUn.score.of === 14 && naUn.score.na === 0 && naUn.score.text.includes("of 14 at floor"), JSON.stringify([naUr.state, naUr.detail, naUn.score]));
    const naRegs = [["sparse-shape", null, "1% , 0 of 14 at floor"], ["rich", richSite, "27% , 3 of 14 at floor"]].map(([n, site, want]) => { const a = lib.buildCoverage({ pewp: path.join(FX, n, "pewp"), contract, siteRoot: site }), b = lib.buildCoverage({ pewp: path.join(FX, n, "pewp"), contract, siteRoot: site, client: { rows: {}, factIds: new Set() } }); return a.score.text === want && JSON.stringify(a) === JSON.stringify(b) && a.score.of === 14 && a.score.na === 0; });
    check("REG: a client with no board.json scores exactly as today (client shape 1%, 0 of 14; rich 27%, 3 of 14), and an empty board.json changes nothing", naRegs.every(Boolean), JSON.stringify(naRegs));
    // the naApp: board.json and facts.md are read beside the record; the NA tile is drawn grey with its why, no Gather, and the tile stays
    for (const rel of ["business.json", "research/serp.json", "approved/competitors.json"]) { W(path.join(P("sk", "site-checks", "nat.example", ".pewp"), rel), JSON.parse(fs.readFileSync(path.join(P("na"), rel), "utf8"))); }
    fs.mkdirSync(P("cl", "natco"), { recursive: true });
    fs.writeFileSync(P("cl", "natco", "profile.md"), "# Nat Co\n"); fs.writeFileSync(P("cl", "natco", "facts.md"), "| Fact | Value | Source | Verified on |\n|---|---|---|---|\n| F-GBP: Google Business Profile | one Maps search on 2026-12-03 for Nat Co returned a different company; no Nat Co profile seen | https://maps.example 2026-12-03 | 2026-12-03 |\n");
    W(P("cl", "natco", "board.json"), { rows: { maps: { applies: false, why: "no Google Business Profile found", source: "F-GBP" } } });
    const naApp = await import(pathToFileURL(path.join(dir, "board-app.mjs")).href + "?" + Math.random());
    const naHtml = naApp.renderApp({ skillDir: P("sk"), clientsDir: P("cl"), host: "nat.example" }) ?? "", naTile = (id) => (naHtml.split('<article class="tile"').find((x) => x.includes('data-family="' + id + '"')) ?? "").split("</article>")[0];
    check("NA1b: the app draws the NA tile grey with 'NOT APPLICABLE: why (source)' read from board.json and facts.md, no Gather button, and all 14 tiles stay", (naHtml.match(/data-family=/g) ?? []).length === 14 && naTile("maps").includes('data-state="not-applicable"') && naTile("maps").includes("NOT APPLICABLE: no Google Business Profile found (F-GBP)") && !naTile("maps").includes("gather") && naTile("maps").includes("s-na") && naTile("trends").includes("gather") && naHtml.includes("of 13 that apply; 1 not applicable"), String((naHtml.match(/data-family=/g) ?? []).length) + " " + naTile("maps").slice(0, 300));

    // ---- OMNIKOM-IO-PROFILE-FIX (M403): host to folder by board.json, every client listed, national serp, steps from state.json
    const bjIn = (slug, o, title) => { fs.mkdirSync(P("cl2", slug), { recursive: true }); W(P("cl2", slug, "board.json"), o); if (title) fs.writeFileSync(P("cl2", slug, "profile.md"), title + "\n"); };
    bjIn("omnikom-io", { host: "omnikom.io", rows: { maps: { applies: false, why: "national B2B, no service area", source: "M392" } } }, "# Omnikom (omnikom.io): profile");
    bjIn("norun", { host: "norun.example", rows: {} }, "# No Run Co");
    bjIn("TEMPLATE", { host: "tmpl.example", rows: {} }); bjIn("test", { host: "test.example", rows: {} }); bjIn("_old", { host: "old.example", rows: {} });
    bjIn("dupco", { host: "dup.example", rows: {} }, "# Dup Co");
    fs.mkdirSync(P("sk2", "site-checks", "omnikom.io", ".pewp"), { recursive: true });
    fs.mkdirSync(P("sk2", "site-checks", "dup.example", ".pewp"), { recursive: true });
    fs.mkdirSync(P("sk2", "site-checks", "amrit.example", ".pewp"), { recursive: true });
    const hfBoard = await import(pathToFileURL(path.join(dir, "board.mjs")).href + "?" + Math.random());
    const hfApp = await import(pathToFileURL(path.join(dir, "board-app.mjs")).href + "?" + Math.random());
    const hfC = hfBoard.readClient({ skillDir: P("sk2"), clientsDir: P("cl2"), host: "omnikom.io", contract });
    check("HF1: the host omnikom.io with no business.json reads clients/omnikom-io/board.json: maps NOT APPLICABLE, label 'of 13 that apply; 1 not applicable'", hfC.folder === "omnikom-io" && row(hfC.cov, "maps").state === "NOT APPLICABLE" && hfC.cov.score.text.endsWith("of 13 that apply; 1 not applicable"), JSON.stringify([hfC.folder, row(hfC.cov, "maps").state, hfC.cov.score.text]));
    // BOARD-HOME seam 1: a host whose run sits ONLY under <workspace>/clients/<c>/site-checks/<host> is read from there; two homes keep the repo path
    const bhRun = (ws) => path.join(ws, "clients", "fixture-client", "site-checks", "home-only.example", ".pewp");
    fs.mkdirSync(bhRun(P("ws4")), { recursive: true }); fs.writeFileSync(path.join(bhRun(P("ws4")), "business.json"), JSON.stringify({ name: "Home Only Co", vocabulary: ["alpha service"] }));
    fs.mkdirSync(P("sk4", "site-checks"), { recursive: true });
    const bhEnv = process.env.PEWP_WORKSPACE_DIR, bhEng = process.env.PEWP_ENGINE_DIR; process.env.PEWP_WORKSPACE_DIR = P("ws4");
    let bhC, bhErr = ""; try { bhC = hfBoard.readClient({ skillDir: P("sk4"), clientsDir: P("cl2"), host: "home-only.example", contract }); } catch (e) { bhErr = e.message; }
    fs.mkdirSync(path.join(P("sk4", "site-checks", "home-only.example"), ".pewp"), { recursive: true });
    process.env.PEWP_ENGINE_DIR = P("sk4");
    let bhTwo, bhTwoErr = ""; try { bhTwo = hfBoard.readClient({ skillDir: P("sk4"), clientsDir: P("cl2"), host: "home-only.example", contract }); } catch (e) { bhTwoErr = e.message; }
    process.env.PEWP_WORKSPACE_DIR = bhEnv; if (bhEng === undefined) delete process.env.PEWP_ENGINE_DIR; else process.env.PEWP_ENGINE_DIR = bhEng;
    if (bhEnv === undefined) delete process.env.PEWP_WORKSPACE_DIR;
    check("BH1: a host with a run only in the client home is read from there (pewp is that path, the business name comes from that run)", bhC?.pewp === bhRun(P("ws4")) && bhC?.business?.name === "Home Only Co", JSON.stringify([bhC?.pewp, bhC?.business?.name, bhErr]));
    check("BH2: a host with a run in both homes does not throw and keeps the repo path", bhTwoErr === "" && bhTwo?.pewp === P("sk4", "site-checks", "home-only.example", ".pewp"), JSON.stringify([bhTwo?.pewp, bhTwoErr]));
    fs.mkdirSync(P("cl3", "harbor-pine"), { recursive: true }); fs.mkdirSync(P("cl3", "paragon"), { recursive: true });
    fs.writeFileSync(P("cl3", "harbor-pine", "profile.md"), "# Harbor Pine Realty: profile\n"); fs.writeFileSync(P("cl3", "paragon", "profile.md"), "# Paragon Alt Cap\n");
    check("HF2: the old rules still find a folder by the profile title and by the host's first label", hfBoard.clientFolder(P("cl3"), "harborpinehomes.example", "Harbor Pine Realty") === "harbor-pine" && hfBoard.clientFolder(P("cl3"), "paragonaltcap.com", null) === "paragon" && hfBoard.clientFolder(P("cl3"), "www.unknown.example", null) === null, JSON.stringify([hfBoard.clientFolder(P("cl3"), "paragonaltcap.com", null)]));
    const hfList = hfApp.hostsOf(P("sk2"), P("cl2")), hfRail = hfApp.railOf({ skillDir: P("sk2"), clientsDir: P("cl2") }), hfHtml = hfBoard.buildBoard({ skillDir: P("sk2"), clientsDir: P("cl2") });
    const hfNr = hfBoard.readClient({ skillDir: P("sk2"), clientsDir: P("cl2"), host: "norun.example", contract });
    const hfNrApply = hfNr.cov.rows.filter((r) => r.id !== "site-phrases");
    check("ALL1: a board.json host with no .pewp is listed on the board and the rail; each applying row is NOT COLLECTED 'no run yet'; steps 'no run yet'", hfList.includes("norun.example") && hfRail.some((r) => r.host === "norun.example" && r.noData) && hfHtml.includes('id="norun-example"') && hfNrApply.every((r) => r.state === "NOT COLLECTED" && /no run yet/.test(r.detail)) && hfBoard.readClient({ skillDir: P("sk2"), clientsDir: P("cl2"), host: "norun.example", contract }).cov.score.pct === 0 && lib.stepsRun(hfNr.pewp, { steps: [{ id: "doctor" }] }).text === "no run yet", JSON.stringify([hfList, hfNrApply.map((r) => r.state + ":" + r.detail).slice(0, 3)]));
    check("ALL2: TEMPLATE, test and _-named folders are never listed, even with a board.json host", ["tmpl.example", "test.example", "old.example"].every((h) => !hfList.includes(h) && !hfRail.some((r) => r.host === h) && !hfHtml.includes('id="' + h.replace(".", "-") + '"')), JSON.stringify(hfList));
    check("ALL3: a host with a .pewp and a board.json host is listed once; the list is the union, sorted", hfList.filter((h) => h === "dup.example").length === 1 && hfList.filter((h) => h === "omnikom.io").length === 1 && JSON.stringify(hfList) === JSON.stringify([...hfList].sort()) && hfList.includes("amrit.example"), JSON.stringify(hfList));
    // national serp: the exact values OMNIFRAME writes
    const natCap = (q, over) => ({ query: q, status: "OK", location: { requested: "United States", scope: "national", localized: false, locationLabel: "NATIONAL (United States requested): United States" }, ...over });
    const natSerp = (caps) => ({ counts: { captures: caps.length, notLocalized: caps.length }, captures: caps });
    const natPewp = (tag, caps) => { const p = P(tag); naFiles(p, 1); W(path.join(p, "research", "serp.json"), natSerp(caps)); return p; };
    const natGood = [natCap("alpha service"), natCap("beta service")];
    const sNat3 = row(naWith({ serp: naRD }, natPewp("nat3", natGood)), "serp");
    check("NAT3: a national client with captures of exactly OMNIFRAME's values reaches the serp floor with no 'not localized' gap", sNat3.state === "OK" && !/[1-9]\d* not localized/.test(sNat3.detail) && sNat3.score.value === 1, JSON.stringify([sNat3.state, sNat3.detail, sNat3.score.value]));
    const bad = [["scope missing", { location: { requested: "United States", localized: false } }], ["requested Union City, CA", { location: { requested: "Union City, CA", scope: "national", localized: false } }], ["status BLOCKED", { status: "BLOCKED" }]];
    const natBad = bad.map(([tag, over], i) => { const r = row(naWith({ serp: naRD }, natPewp("nat4" + i, [natCap("alpha service", over), natCap("beta service")])), "serp"); return [tag, r.state, r.detail]; });
    check("NAT4: scope missing, requested 'Union City, CA' or status BLOCKED keeps that capture a GAP with its 'not localized' reason", natBad.every(([, s, d]) => s === "GAP" && /1 not localized/.test(d)), JSON.stringify(natBad));
    const sNat5 = row(naWith({}, natPewp("nat5", natGood)), "serp");
    check("NAT5: a local client (no national reading) with scope national captures stays GAP, 2 not localized", sNat5.state === "GAP" && /2 not localized/.test(sNat5.detail), JSON.stringify([sNat5.state, sNat5.detail]));
    // steps run from state.json when there is no seo-run.json
    const srP = P("sk2", "site-checks", "omnikom.io", ".pewp");
    W(path.join(srP, "state.json"), { stages: { doctor: { doneAt: "2026-12-03T10:00:00Z" }, snapshot: { doneAt: "2026-12-03T10:05:00Z" }, vantage: { doneAt: "2026-12-03T10:06:00Z", skipped: "no allowed US egress" }, psi: {} } });
    const srPipe = JSON.parse(fs.readFileSync(path.join(here, "..", "pipeline.json"), "utf8")), srS = lib.stepsRun(srP, srPipe);
    const srHtml = hfApp.renderApp({ skillDir: P("sk2"), clientsDir: P("cl2"), host: "omnikom.io" }) ?? "";
    check("SR1: state.json with doctor and snapshot done and vantage skipped gives steps run 2, and the header shows a last step, not 'no run yet'", srS.n === 2 && srS.text === "steps run: 2 of " + srPipe.steps.filter((x) => !x.onDemand).length &&   /* an onDemand step is never owed (gather-filter) */ /data-head="stage">Stage: [^<]*last step run snapshot/.test(srHtml) && /data-meter="steps"[^]*?<b class="big">2 of /.test(srHtml), JSON.stringify(srS) + " " + (/data-head="stage">[^<]*/.exec(srHtml)?.[0] ?? "no header"));
    // C2b: the records are read from <workspace>/clients/<client>/record/<slug>; none = exit 3 with the unblock line, never an empty board
    const bmC2 = await import(pathToFileURL(path.join(dir, "board.mjs")).href), wsR = P("wsrec");
    fs.mkdirSync(path.join(wsR, "clients", "folder-one", "record", "slug-one"), { recursive: true });
    const recs = bmC2.defaultRecords?.({ PEWP_WORKSPACE_DIR: wsR });
    check("REC1: the records list finds <ws>/clients/<c>/record/<slug>", recs instanceof Map && recs.get("slug-one") === path.join(wsR, "clients", "folder-one", "record", "slug-one"), JSON.stringify([...(recs ?? [])]));
    const wsE = P("wsempty"), outE = P("wsempty-out", "board.html"); fs.mkdirSync(path.join(wsE, "clients"), { recursive: true });
    const nrec = spawnSync(process.execPath, [path.join(dir, "board.mjs"), "--root", root, "--out", outE], { encoding: "utf8", timeout: 60000, windowsHide: true, env: { ...process.env, PEWP_WORKSPACE_DIR: wsE } });
    check("REC2: no record folder is exit 3 with the unblock line, never an empty board", nrec.status === 3 && /BLOCKED: no client records folder .*unblocks/.test(nrec.stderr) && !fs.existsSync(outE), JSON.stringify([nrec.status, nrec.stderr.slice(0, 200), fs.existsSync(outE)]));
    // B8: the local app (--serve) takes its records from the same place: no record folder is exit 3 with the unblock line, nothing serves
    const nsrv = spawnSync(process.execPath, [path.join(dir, "board.mjs"), "--serve", "--port", "0", "--root", root], { encoding: "utf8", timeout: 60000, windowsHide: true, env: { ...process.env, PEWP_WORKSPACE_DIR: wsE } });
    check("REC3: --serve with no record folder is exit 3 with the unblock line, never a server", nsrv.status === 3 && /BLOCKED: no client records folder .*unblocks/.test(nsrv.stderr) && !/http:\/\//.test(nsrv.stdout), JSON.stringify([nsrv.status, nsrv.stderr.slice(0, 200), nsrv.stdout.slice(0, 100)]));
  } finally { rmTmp(tmp); }
  return results;
}

const one = (name, file, from, to, ...expect) => ({ name, patches: [{ file, from, to }], expect });
const MUTANTS = [
  one("readClient ignores the client home", "board.mjs", 'if (f.home === "client") home = f.pewp;', 'if (false) home = f.pewp;', /^BH1:/),
  one("an absent family is read as 0", "lib-board.mjs", 'put(id, "NOT COLLECTED", null, noRun ?', 'put(id, "NOT COLLECTED", 0, noRun ?', /^8:/, /^12:/),
  one("the floor is taken from code, not the contract", "lib-board.mjs", "const T = (id) => contract.rows.find((r) => r.id === id).thresholds ?? {};", "const T = (id) => ({ distinct: 150, kinds: 3, perService: 10, top: 10, atLeast: 3 });", /^21:/, /^22:/),
  one("row 14 is checked while demand is below its floor", "lib-board.mjs", 'else if (demandRow.state !== "OK") put("site-phrases", "CANNOT CHECK"', 'else if (false) put("site-phrases", "CANNOT CHECK"', /^11:/),
  one("template seeds are counted as searcher phrases", "lib-board.mjs", 'const gs = read("research/gsc.json");', 'for (const r of read("research/seeds.json")?.queries ?? []) add("template", r.query, null);\n  const gs = read("research/gsc.json");', /^3:/, /^25:/),
  one("a phrase is tied by its words, not by its seed first", "lib-board.mjs", 'tie === "origin" && origin ?', 'false && origin ?', /^24:/),
  one("the board writes into a .pewp", "board.mjs", 'path.join(skillDir, "site-checks", "_board", "board.html")', 'path.join(skillDir, "site-checks", "fixture-three.example", ".pewp", "board.html")', /^27a:/),
  one("the workspace scan is dropped", "board.mjs", 'if (ws) for (const c of dirsOf(path.join(ws, "clients")))', 'if (false) for (const c of dirsOf(path.join(ws, "clients")))', /^A12b2c:/),
  one("the built site is read from board.json", "board.mjs", '"board.local.json"', '"board.json"', /^27b:/),
  one("no record folder gives an empty board, not exit 3", "board.mjs", "if (!map.size) throw", "if (false) throw", /^REC2:/),
  one("the local app turns a missing record folder into exit 1", "board.mjs", 'console.error(e.exitCode === 3 ? e.message : "board: " + e.message); process.exit(e.exitCode === 3 ? 3 : 1); });', 'console.error("board: " + e.message); process.exit(1); });', /^REC3:/),
  one("--help starts the build and writes", "board.mjs", 'A.includes("--help")', 'A.includes("--hxlp")', /^27d:/),
  one("a contract row names a step that is not in pipeline.json", "client-board-contract.json", '"trends-import"', '"trends-imp0rt"', /^2b:/),
  one("the board stops showing Fixed by", "board.mjs", '<span class=\\"fix\\">Fixed by: ', '<span class=\\"fix\\">Fixd: ', /^28a:/),
  one("the gap list goes back to contract order", "board.mjs", "rank(a) - rank(b) || a.n - b.n", "a.n - b.n", /^28b:/),
  one("a laptop path is shown whole", "lib-board.mjs", 'return i >= 0 ? k.slice(i + 6) : k.split("/").pop();', "return m;", /^30:/),
  one("reviews count any one site as enough", "lib-board.mjs", 'on.has("google") && on.size >= 2', "on.size >= 1", /^28:/),
  one("ads count any one library as enough", "lib-board.mjs", 'libs(x).has("google-transparency") && libs(x).has("meta-ad-library")', "libs(x).size > 0", /^29:/),
  one("a URL is cut as a path", "lib-board.mjs", "[A-Za-z]:[\\\\/](?![\\\\/])", "[A-Za-z]:[\\\\/]", /^30b:/),
  one("the data tables show a path whole", "board.mjs", "String(hidePaths(s ?? \"\"))", "String(s ?? \"\")", /^30c:/),
  one("the competitor floor is back in code", "lib-board.mjs", 'n >= T("competitors").atLeast', "n >= 5", /^23b:/),
  one("the lowest clause is replaced by the highest", "lib-board.mjs", "clauses.reduce((a, x) => (x.value < a.value ? x : a))", "clauses.reduce((a, x) => (x.value > a.value ? x : a))", /^41a[a-z]?:/, /^49[a-z]?:/),
  one("the per-service clause takes the best service, not the mean", "lib-board.mjs", "a + clamp(n0(h[i]) / f), 0) / services.length", "Math.max(a, clamp(n0(h[i]) / f)), 0) / 1", /^41a[a-z]?:/),
  one("a clause above its floor scores over 1", "lib-board.mjs", "Math.max(0, Math.min(1, x))", "Math.max(0, x)", /^41a[a-z]?:/),
  one("a floor of 'of' is read as 1", "lib-board.mjs", "if (def.floor === \"of\") return of;", "if (def.floor === \"of\") return 1;", /^49[a-z]?:/),
  one("the client score is the sum of the families, not the mean", "lib-board.mjs", "a + r.score.value, 0) / n, atFloor", "a + r.score.value, 0) / 1, atFloor", /^48b[a-z]?:/),
  one("a family at half counts as at floor", "lib-board.mjs", "r.score.value >= 1)", "r.score.value >= 0.5)", /^48b[a-z]?:/),
  one("a not-collected family scores 1", "lib-board.mjs", "return { value: 0, named: state", "return { value: 1, named: state", /^41c[a-z]?:/),
  one("steps run counts a partial step as run", "lib-board.mjs", "s.state === \"RUN\" && ids.has(s.id)", "(s.state === \"RUN\" || s.state === \"PARTIAL\") && ids.has(s.id)", /^42a[a-z]?:/, /^47[a-z]?:/),
  one("the partial count reads blocked steps", "lib-board.mjs", "s.state === \"PARTIAL\" && ids.has(s.id)", "s.state === \"BLOCKED\" && ids.has(s.id)", /^47[a-z]?:/),
  one("Gather is drawn for gap only", "lib-board.mjs", "[\"GAP\", \"NOT COLLECTED\"].includes(row.state)", "[\"GAP\"].includes(row.state)", /^46b[a-z]?:/),
  one("Gather is drawn for every state", "lib-board.mjs", "[\"GAP\", \"NOT COLLECTED\"].includes(row.state)", "[\"GAP\", \"NOT COLLECTED\", \"NOT BUILT\", \"CANNOT CHECK\"].includes(row.state)", /^46c[a-z]?:/),
  one("the detail cuts a long list at 50", "lib-board.mjs", "return { id, count: byCity.length, items: byCity,", "return { id, count: Math.min(byCity.length, 50), items: byCity.slice(0, 50),", /^43a[a-z]?:/),
  one("a service scope keeps every service's items", "lib-board.mjs", ": x.services.includes(service)) : items;", ": true) : items;", /^43b[a-z]?:/, /^43e[a-z]?:/),
  one("the detail drops the collecting steps", "lib-board.mjs", "steps: c?.fixedBy ?? []", "steps: []", /^43f[a-z]?:/),
  one("the contract loses its mean rule", "client-board-contract.json", "MEAN of min(1, count / floor)", "mean of count", /^44a[a-z]?:/),
  one("the contract loses its steps-run rule", "client-board-contract.json", "RUN steps only", "all steps", /^44b[a-z]?:/),
  one("steps run: N is typed in", "lib-board.mjs", "N = owed.length,", "N = 47,", /^42b[a-z]?:/),
  one("steps run: a BLOCKED step counts as run", "lib-board.mjs", "s.state === \"RUN\" && ids.has(s.id)", "(s.state === \"RUN\" || s.state === \"BLOCKED\") && ids.has(s.id)", /^42a[a-z]?:/),
  one("steps run: a FAILED step counts as run", "lib-board.mjs", "s.state === \"RUN\" && ids.has(s.id)", "(s.state === \"RUN\" || s.state === \"FAILED\") && ids.has(s.id)", /^42a[a-z]?:/),
  one("steps run: a SKIPPED step counts as run", "lib-board.mjs", "s.state === \"RUN\" && ids.has(s.id)", "(s.state === \"RUN\" || s.state === \"SKIPPED\") && ids.has(s.id)", /^42a[a-z]?:/),
  one("steps run: a step the pipeline no longer has counts", "lib-board.mjs", "s.state === \"RUN\" && ids.has(s.id)", "s.state === \"RUN\"", /^42a[a-z]?:/),
  one("steps run: a step logged twice counts twice", "lib-board.mjs", "const n = new Set(d.steps.filter((s) => s.state === \"RUN\" && ids.has(s.id)).map((s) => s.id)).size;", "const n = d.steps.filter((s) => s.state === \"RUN\" && ids.has(s.id)).length;", /^42a[a-z]?:/),
  one("steps run: an adopted step is not counted", "lib-board.mjs", "s.state === \"RUN\" && ids.has(s.id)", "s.state === \"RUN\" && !s.adopted && ids.has(s.id)", /^42a[a-z]?:/),
  one("steps run: no run record reads 0, not no run yet", "lib-board.mjs", "return { n: null, N, partial: 0, text: \"no run yet\" };", "return { n: 0, N, partial: 0, text: \"no run yet\" };", /^42c[a-z]?:/),
  one("steps run: partial counts a step the pipeline no longer has", "lib-board.mjs", "s.state === \"PARTIAL\" && ids.has(s.id)", "s.state === \"PARTIAL\"", /^47[a-z]?:/),
  one("score: a per-service clause counts services at floor, not the mean of the ratios", "lib-board.mjs", "a + clamp(n0(h[i]) / f), 0) / services.length", "a + (n0(h[i]) >= f ? 1 : 0), 0) / services.length", /^52[a-z]?:/),
  one("score: a per-service clause divides by one service too many", "lib-board.mjs", "a + clamp(n0(h[i]) / f), 0) / services.length", "a + clamp(n0(h[i]) / f), 0) / (services.length + 1)", /^52[a-z]?:/),
  one("score: a plain clause is 1 at floor and 0 below", "lib-board.mjs", ": clamp(n0(h) / f);", ": (n0(h) >= f ? 1 : 0);", /^49[a-z]?:/),
  one("score: a thresholds key is read one letter off", "lib-board.mjs", "th[def.floor.slice(11)]", "th[def.floor.slice(12)]", /^49[a-z]?:/),
  one("score: a plain clause reads its 'of' from another clause", "lib-board.mjs", "floorOf(def, th ?? {}, of?.[def.id])", "floorOf(def, th ?? {}, of?.volume)", /^51a[a-z]?:/),
  one("score: a floor with no number reads '0' with no 'of'", "lib-board.mjs", "cl.have + \" of \" + (cl.floor == null ? \"every one found or planned\" : cl.floor)", "cl.have + (cl.floor == null ? \"\" : \" of \" + cl.floor)", /^50a[a-z]?:/, /^50b[a-z]?:/),
  one("clause: demand distinct is read as 150", "lib-board.mjs", "have: { distinct, kinds: kindNames.length,", "have: { distinct: 150, kinds: kindNames.length,", /^41a[a-z]?:/),
  one("clause: demand kinds is read as 3", "lib-board.mjs", "have: { distinct, kinds: kindNames.length,", "have: { distinct, kinds: 3,", /^41a[a-z]?:/),
  one("clause: demand per service is read as 10 each", "lib-board.mjs", "perService: services.map((s) => dm.per[s].length) } });", "perService: services.map(() => 10) } });", /^41a[a-z]?:/),
  one("clause: trends region row is 1 for every service", "lib-board.mjs", "regionRow: services.map((s) => (have.includes(s) ? 1 : 0))", "regionRow: services.map(() => 1)", /^51a[a-z]?:/),
  one("clause: trends related queries is the total of all rows", "lib-board.mjs", "Math.max(0, ...rs.filter((r) => tiesTo(s, r.service) || lc(r.service) === lc(s)).map(rel))", "relTotal", /^51a[a-z]?:/),
  one("clause: Google organic has every page localized", "lib-board.mjs", "have: { localized: caps - nl }", "have: { localized: caps }", /^41f[a-z]?:/),
  one("clause: Google organic is out of one more page than asked", "lib-board.mjs", "of: { localized: caps } }", "of: { localized: caps + 1 } }", /^41f[a-z]?:/),
  one("clause: Bing counts the skipped seeds out of what was asked", "lib-board.mjs", "of: { volume: kw.length + skipped }", "of: { volume: kw.length }", /^51a[a-z]?:/),
  one("clause: Bing site count is always read", "lib-board.mjs", "siteCount: site == null ? 0 : 1", "siteCount: 1", /^51a[a-z]?:/),
  one("clause: maps planned is the localized count", "lib-board.mjs", "of: { localized: planned, cities:", "of: { localized: used, cities:", /^51a[a-z]?:/),
  one("clause: maps cities are out of the cities found", "lib-board.mjs", "cities: area.length || cities.size }", "cities: cities.size }", /^51a[a-z]?:/),
  one("clause: maps local pack is always read", "lib-board.mjs", "pack: packOk ? 1 : 0", "pack: 1", /^51a[a-z]?:/),
  one("clause: competitors are always 5", "lib-board.mjs", "have: { named: n }", "have: { named: 5 }", /^51a[a-z]?:/),
  one("clause: reviews client is always rated", "lib-board.mjs", "have: { subjects: full.length, client: clientOk ? 1 : 0 }", "have: { subjects: full.length, client: 1 }", /^51a[a-z]?:/),
  one("clause: reviews subjects are every subject", "lib-board.mjs", "have: { subjects: full.length, client:", "have: { subjects: subs.length, client:", /^51a[a-z]?:/),
  one("clause: AI engines are always 2", "lib-board.mjs", "engines: [\"chatgpt\", \"gemini\"].filter((n) => names.includes(n)).length", "engines: 2", /^51a[a-z]?:/),
  one("clause: AI replies are always counted", "lib-board.mjs", "answers: counted ? 1 : 0", "answers: 1", /^51a[a-z]?:/),
  one("clause: ads client is always read in both libraries", "lib-board.mjs", "have: { others, client: clientOk ? 1 : 0 }", "have: { others, client: 1 }", /^51a[a-z]?:/),
  one("clause: ads competitors include the client", "lib-board.mjs", "have: { others, client:", "have: { others: full.length, client:", /^51b[a-z]?:/),
  one("clause: index services ignore the missing ones", "lib-board.mjs", "services: Math.max(0, n0(d.summary?.servicesChecked) - miss)", "services: n0(d.summary?.servicesChecked)", /^51a[a-z]?:/),
  one("clause: index services are out of one more than checked", "lib-board.mjs", "of: { services: n0(d.summary?.servicesChecked) }", "of: { services: n0(d.summary?.servicesChecked) + 1 }", /^51a[a-z]?:/),
  one("clause: index Google count is always read", "lib-board.mjs", "google: n0(eng(\"google\")) > 0 ? 1 : 0", "google: 1", /^51b[a-z]?:/),
  one("clause: index Bing count is always read", "lib-board.mjs", "bing: n0(eng(\"bing\")) > 0 ? 1 : 0, services", "bing: 1, services", /^51a[a-z]?:/),
  one("clause: social blocked profiles are not counted out of the found ones", "lib-board.mjs", "of: { unblocked: read + blk }", "of: { unblocked: read }", /^51a[a-z]?:/),
  one("clause: social read is always 1", "lib-board.mjs", "have: { unblocked: read, read }", "have: { unblocked: read, read: 1 }", /^51b[a-z]?:/),
  one("clause: speed phone is always read", "lib-board.mjs", "mobile: strat(\"mobile\") ? 1 : 0", "mobile: 1", /^51b[a-z]?:/),
  one("clause: speed desktop is always read", "lib-board.mjs", "desktop: strat(\"desktop\") ? 1 : 0", "desktop: 1", /^51a[a-z]?:/),
  one("clause: speed CrUX is always read", "lib-board.mjs", "crux: cx ? 1 : 0", "crux: 1", /^51a[a-z]?:/),
  one("clause: authority domains are all of them", "lib-board.mjs", "have: { domains: inG.length }", "have: { domains: rs.length }", /^51a[a-z]?:/),
  one("clause: authority is out of the found ones", "lib-board.mjs", "of: { domains: rs.length }", "of: { domains: inG.length }", /^51a[a-z]?:/),
  one("clause: phrases on the site are always 3", "lib-board.mjs", "have: { phrases: res.map((r) => r.hit) }", "have: { phrases: res.map(() => 3) }", /^41e[a-z]?:/),
  // OMNIKOM-IO-PROFILE (M392): one mutant per rule of board.json
  one("NA: a not applicable row counts as met", "lib-board.mjs", "const value = app.reduce((a, r) => a + r.score.value, 0) / n,", 'const value = rows.reduce((a, r) => a + (r.state === "NOT APPLICABLE" ? 1 : r.score.value), 0) / n,', /^NA2:/),
  one("NA: a not applicable row is allowed without a valid source", "lib-board.mjs", "if (why && (/^M\\d+$/.test(source) ||", "if (why && (true ||", /^NA3:/, /^NA4:/),
  one("NA: the not applicable tile is hidden from the app", "board-app.mjs", "const shown = rows.filter((r) => !query.state || stateKey(r.state) === query.state);", 'const shown = rows.filter((r) => (!query.state || stateKey(r.state) === query.state) && r.state !== "NOT APPLICABLE");', /^NA1b:/),
  one("national: the reading lowers the results-page floor below one page per service", "lib-board.mjs", "Math.max(extra.of.localized, services.length)", "Math.max(extra.of.localized, services.length - 1)", /^NAT1:/),
  one("UNKNOWN: an unknown row leaves the denominator like a not applicable one", "lib-board.mjs", 'const app = rows.filter((r) => r.state !== "NOT APPLICABLE"),', 'const app = rows.filter((r) => r.state !== "NOT APPLICABLE" && r.state !== "UNKNOWN"),', /^UNK1:/),
  // OMNIKOM-IO-PROFILE-FIX (M403): one mutant per rule of the host list, the national serp and the state.json steps (CI runs them)
  one("board.json host match is off", "board.mjs", "!skipDir(d) && hostOfBoard(clientsDir, d) === nh(host)", "false && hostOfBoard(clientsDir, d) === nh(host)", /^HF1:/),
  one("the board.json hosts are not listed", "board.mjs", "if (h) out.add(h); }", "if (false) out.add(h); }", /^ALL1:/),
  one("TEMPLATE, test and _ names are listed", "board.mjs", "const h = skipDir(d) ? null : hostOfBoard(clientsDir, d);", "const h = hostOfBoard(clientsDir, d);", /^ALL2:/),
  one("a host with a .pewp and a board.json host is listed twice", "board.mjs", "out = new Set();", "out = { a: [], add(x) { this.a.push(x); }, [Symbol.iterator]() { return this.a[Symbol.iterator](); } };", /^ALL3:/),
  one("steps run: state.json stages are not read", "lib-board.mjs", "st && typeof st === \"object\" ? Object.entries", "false ? Object.entries", /^SR1:/),
  one("steps run: a skipped stage counts as run", "lib-board.mjs", "v && v.doneAt && !v.skipped", "v && v.doneAt", /^SR1:/),
  one("national serp: the scope check is off", "lib-board.mjs", "c.location?.scope === \"national\" && c.location?.requested", "c.location?.requested", /^NAT4:/),
  one("national serp: the requested check is off", "lib-board.mjs", " && c.location?.requested === \"United States\" && String", " && String", /^NAT4:/),
  one("national serp: a BLOCKED capture counts as national", "lib-board.mjs", "String(c.status ?? \"\").toUpperCase() !== \"BLOCKED\"", "true", /^NAT4:/),
  // one mutant per scoring clause of the contract: its floor changed (a number up by one, 'of' read as 1, a thresholds key as 9999), and the per-service flag dropped
  ...(() => { const txt = fs.readFileSync(path.join(here, "client-board-contract.json"), "utf8"), cj = JSON.parse(txt), out = [];
    for (const r of cj.rows) for (const c of r.score) {
      const lab = '"id": ' + JSON.stringify(c.id) + ',\n     "label": ' + JSON.stringify(c.label) + ',\n     "floor": ' + JSON.stringify(c.floor), to = typeof c.floor === "number" ? c.floor + 1 : c.floor === "of" ? 1 : 9999;
      out.push(one("the floor of " + r.id + "." + c.id + " is changed", "client-board-contract.json", lab, lab.replace(/"floor": .*$/, '"floor": ' + JSON.stringify(to)), /^44d:/));
      if (c.per) out.push(one("the clause " + r.id + "." + c.id + " is no longer per service", "client-board-contract.json", lab + ',\n     "per": "service"', lab, /^44d:/));
    }
    return out; })(),
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-client-board.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "CLIENT BOARD", scenarios, MUTANTS, scriptsDir, argv: A }));
}
