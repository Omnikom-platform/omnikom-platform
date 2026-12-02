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
  const need = ["vtv-shape/pewp/research/autocomplete.json", "vtv-shape/pewp/research/trends.json", "vtv-shape/pewp/research/serp.json", "absent/pewp/business.json", "rich/pewp/research/bing.json", "rich/site/alpha-service/index.html", "rich/site/beta-service/index.html"];
  for (const f of need) check("0: fixture present " + f, fs.existsSync(path.join(FX, f)), "missing fixture " + f);
  let lib;
  try { lib = await import(pathToFileURL(path.join(dir, "lib-board.mjs")).href + "?" + Math.random()); }
  catch (e) { check("1: lib-board.mjs loads", false, e.message); return results; }
  const contract = JSON.parse(fs.readFileSync(path.join(dir, "client-board-contract.json"), "utf8"));
  check("2: the contract has 14 rows, each with family, files, count, floor, reason", contract.rows.length === 14 && contract.rows.every((r) => r.family && r.files?.length && r.count && r.floor && r.reason), "rows " + contract.rows.length);

  // a client shaped like the one the owner saw: templates, one service's autocomplete, one trends row, results pages not localized
  const v = lib.buildCoverage({ pewp: path.join(FX, "vtv-shape", "pewp"), contract });
  const d = row(v, "demand");
  check("3: demand is a GAP and counts 73 phrases, not the 138 template seeds", d.state === "GAP" && d.got.count === 73, JSON.stringify([d.state, d.got]));
  check("4: demand names the services under 10 phrases", /service two/.test(d.detail) && /service six/.test(d.detail), d.detail);
  check("5: trends is a GAP with 1 row and 0 related queries", row(v, "trends").state === "GAP" && row(v, "trends").got.count === 1 && /0 related/.test(row(v, "trends").detail), JSON.stringify(row(v, "trends")));
  check("6: Google organic is a GAP: 15 pages, 15 not localized", row(v, "serp").state === "GAP" && /15 not localized/.test(row(v, "serp").detail), row(v, "serp").detail);
  check("7: the gap list holds demand phrases and trends by family name", v.gaps.includes("demand phrases") && v.gaps.includes("trends"), JSON.stringify(v.gaps));
  check("8: a family with no file is NOT COLLECTED, never 0", row(v, "ads").state === "NOT COLLECTED" && row(v, "ads").got.count === null, JSON.stringify(row(v, "ads")));
  check("9: every row names the contract floor and the source file", v.rows.length === 14 && v.rows.every((r) => r.needs === contract.rows[r.n - 1].floor && r.source.length > 0), "rows " + v.rows.length);
  check("10: no built site is NOT BUILT, not a gap", row(v, "site-phrases").state === "NOT BUILT" && !v.gaps.includes("phrases on the site"), JSON.stringify(row(v, "site-phrases")));
  const vs = lib.buildCoverage({ pewp: path.join(FX, "vtv-shape", "pewp"), contract, siteRoot: path.join(FX, "rich", "site") });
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
    const nr = spawnSync(process.execPath, [path.join(dir, "board.mjs"), "--root", empty, "--out", path.join(empty, "x.html")], { encoding: "utf8", timeout: 60000, windowsHide: true });
    check("27d: --help prints the usage, exit 0, writes nothing; a root with no site-checks is one line and exit 1", hp.status === 0 && /usage/i.test(hp.stdout + hp.stderr) && fs.readdirSync(empty).length === 0 && nr.status === 1 && /^board: /m.test(nr.stderr) && !/node:fs/.test(nr.stderr), JSON.stringify([hp.status, (hp.stdout + hp.stderr).slice(0, 80), fs.readdirSync(empty), nr.status, nr.stderr.slice(0, 120)]));
  } finally { rmTmp(tmp); }
  return results;
}

const one = (name, file, from, to, ...expect) => ({ name, patches: [{ file, from, to }], expect });
const MUTANTS = [
  one("an absent family is read as 0", "lib-board.mjs", 'put(id, "NOT COLLECTED", null, why,', 'put(id, "NOT COLLECTED", 0, why,', /^8:/, /^12:/),
  one("the floor is taken from code, not the contract", "lib-board.mjs", "const T = (id) => contract.rows.find((r) => r.id === id).thresholds ?? {};", "const T = (id) => ({ distinct: 150, kinds: 3, perService: 10, top: 10, atLeast: 3 });", /^21:/, /^22:/),
  one("row 14 is checked while demand is below its floor", "lib-board.mjs", 'else if (demandRow.state !== "OK") put("site-phrases", "CANNOT CHECK"', 'else if (false) put("site-phrases", "CANNOT CHECK"', /^11:/),
  one("template seeds are counted as searcher phrases", "lib-board.mjs", 'const gs = read("research/gsc.json");', 'for (const r of read("research/seeds.json")?.queries ?? []) add("template", r.query, null);\n  const gs = read("research/gsc.json");', /^3:/, /^25:/),
  one("a phrase is tied by its words, not by its seed first", "lib-board.mjs", 'tie === "origin" && origin ?', 'false && origin ?', /^24:/),
  one("the board writes into a .pewp", "board.mjs", 'path.join(skillDir, "site-checks", "_board", "board.html")', 'path.join(skillDir, "site-checks", "fixture-three.example", ".pewp", "board.html")', /^27a:/),
  one("the built site is read from board.json", "board.mjs", '"board.local.json"', '"board.json"', /^27b:/),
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
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-client-board.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "CLIENT BOARD", scenarios, MUTANTS, scriptsDir, argv: A }));
}
