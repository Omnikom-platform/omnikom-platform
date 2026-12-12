// Test of the country place in ai-oneshot.mjs THROUGH THE COMMAND on an INVENTED run on disk (Invented Staffing Co, invented-staffing.test; no real business):
// a business with no city that sells in the whole country is asked with the country ("In the United States, which ..."); a business with a city and a business
// with no place keep today's result; the count reads a reply about the country; the live report says "each naming the country".
// No network (netguard-import.mjs), no browser, no clipboard. The mutants break one rule at a time in a copy of the scripts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runner, J, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = "https://invented-staffing.test/", HOST = "invented-staffing.test", NAME = "Invented Staffing Co";
const BIZ = { name: NAME, domain: HOST, phone: "(555) 010-3000", kind: "staffing agency", market: { country: "US", language: "en" },
  locations: [{ name: "United States", serviceArea: ["United States"] }], vocabulary: ["temp staffing", "staffing agency", "hire warehouse workers"] };
BIZ.prep = { company: "Invented Group", audiences: [{ label: "employers", buy: "hire staff", sell: "find temp work" }], services: ["temp staffing"] };
const THE = [["US", "the United States"], ["GB", "the United Kingdom"], ["NL", "the Netherlands"], ["PH", "the Philippines"], ["AE", "the United Arab Emirates"], ["DO", "the Dominican Republic"],
  ["CA", "Canada"], ["AU", "Australia"], ["EG", "Egypt"], ["CZ", "Czechia"]];

const row = (r, name, co, why, url) => "| " + [r, name, co, why, url].join(" | ") + " |";
const table = (i) => ["| Rank | Name | Company | Why you recommend them | Source |", "|---|---|---|---|---|", row(1, "Alpha Staff " + i, "Alpha Group", "large pool", "https://alpha-staff.test/q" + i), row(2, "Beta Temps", "Beta Temps", "fast", "https://beta-temps.test/"), row(3, "Gamma Hire", "Gamma Hire", "local offices", "https://gamma-hire.test/")].join("\n");
const sites = "| Rank | Website | Full web address | What you take from it |\n|---|---|---|---|\n| 1 | Zeta Jobs | https://zeta-jobs.test/ | employer reviews |";
const part3 = ["## Part 3: how you answered", "| Item | Your answer |", "|---|---|", "| Searched the web for this reply, or answered from memory | Searched the web |", "| The place you understood each city to be (city, state, country) | United States |",
  "| Date of the newest source you used | 2026-11-01 |", "| The three things that weigh most when you recommend one staffing agency over another | reviews, speed, reach |", "| Anything you assumed | nothing |"].join("\n");
const REPLY = ["## Part 1: your recommendations", ...[1, 2, 3].flatMap((i) => ["### Q" + i, table(i)]), "## Part 2: where you look\n\n### the United States\n" + sites, part3].join("\n\n");

async function scenarios(dir) {
  const results = [], check = checker(results), tmp = mkTmp("oneshot-country"), home = path.join(tmp, "home");
  fs.mkdirSync(home);
  const run = runner(dir, home, path.join(tmp, "net.log"));
  let n = 0;
  const world = (biz, position) => { const cwd = path.join(tmp, "w" + n++), pewp = path.join(cwd, "site-checks", HOST, ".pewp"); W(path.join(pewp, "business.json"), biz); if (position) W(path.join(pewp, "position.json"), { position }); return { cwd, pewp }; };
  const cmd = (w, c, ...rest) => run("ai-oneshot.mjs", [c, SITE, ...rest, "--cwd", w.cwd]);
  const jr = (p) => (fs.existsSync(p) ? J(p) : null), d = (r) => "exit " + r.code + " | " + String(r.out).slice(0, 400);
  const prompt = (w) => jr(path.join(w.pewp, "research", "ai-oneshot-prompt.json")) || {};
  try {
    const A = world(BIZ), a = await cmd(A, "build"), da = prompt(A);
    check("case 1: a country-only business (no position.json) is asked with the country: message 1 holds \"In the United States, which\", no BLOCKED", a.code === 0 && !/BLOCKED/.test(a.out) && (da.text1 || "").includes("In the United States, which") && da.placesNamed === "country" && da.places?.[0]?.city === null, d(a) + " | " + (da.questions || []).map((q) => q.text).join(" / "));
    const B = world({ ...BIZ, locations: [] }, { reach: "online" }), b = await cmd(B, "build"), db = prompt(B);
    check("case 2: reach online with no location gives the same country question", b.code === 0 && (db.text1 || "").includes("In the United States, which") && db.placesNamed === "country", d(b));
    const C = world({ ...BIZ, locations: [{ name: "Springfield, IL", serviceArea: ["Springfield, IL"] }] }), c = await cmd(C, "build"), dc = prompt(C);
    check("case 3: a business with a city keeps today's text: \"In Springfield, IL, United States, which\" and no country place", c.code === 0 && (dc.text1 || "").includes("In Springfield, IL, United States, which") && !(dc.text1 || "").includes("In the United States") && !dc.places?.[0]?.country, d(c));
    const D = world({ ...BIZ, locations: [] }, { reach: "local" }), e = await cmd(D, "build");
    check("case 4: no place and no country reach (reach local) is BLOCKED \"names no place\" (exit 3) and writes no prompt", e.code === 3 && /names no place/.test(e.out) && !fs.existsSync(path.join(D.pewp, "research", "ai-oneshot-prompt.json")), d(e));
    const bad = [];
    for (const [code, phrase] of THE) {
      const w = world({ ...BIZ, market: { country: code, language: "en" }, locations: [] }, { reach: "country" });
      const r = await cmd(w, "build"), t = prompt(w).text1 || "";
      if (r.code !== 0 || !t.includes("In " + phrase + ", which")) bad.push(code + ": " + d(r) + " | " + (t.match(/In [^,]*, which/) || [""])[0]);
    }
    check("case 5: the \"the\" rule over ten countries (the United States, the United Kingdom, the Netherlands, the Philippines, the United Arab Emirates, the Dominican Republic; Canada, Australia, Egypt, Czechia)", bad.length === 0, bad.join(" ; "));

    const L = await cmd(A, "lock", "--by", "test"), boxF = path.join(tmp, "box.txt"), ansF = path.join(tmp, "reply.txt");
    W(boxF, da.text1 || ""); const bx = await cmd(A, "box", "chatgpt", "1", "--file", boxF);
    W(ansF, REPLY); const sv = await cmd(A, "save", "chatgpt", "1", "--file", ansF);
    const k = await cmd(A, "count"), res = jr(path.join(A.pewp, "research", "ai-oneshot.json")) || {}, g = (res.engines || []).find((x) => x.engine === "chatgpt") || {};
    const site0 = (g.sites || [])[0] || {};
    check("case 6: count on a reply about the country: every question reads not listed (never other place), the site rows sit under the one place \"the United States\"",
      L.code === 0 && bx.code === 0 && sv.code === 0 && k.code === 0 && JSON.stringify(g.classes) === JSON.stringify({ "not listed": 3 }) && (g.sites || []).length === 1 && site0.place === "the United States" && (site0.rows || []).length === 1 && res.placesNamed === "country",
      [L, bx, sv, k].map(d).join(" || ") + " | " + JSON.stringify(g.classes) + " | " + JSON.stringify(g.sites));

    const im = await run("import-ai.mjs", [SITE, "--cwd", A.cwd]);
    const R = { cwd: path.join(tmp, "wr") }, rpewp = path.join(R.cwd, "site-checks", HOST, ".pewp"), sd = path.join(R.cwd, "site-checks", HOST, "snapshots", "2026-10-24");
    if (fs.existsSync(path.join(A.pewp, "research"))) fs.cpSync(path.join(A.pewp, "research"), path.join(rpewp, "research"), { recursive: true });
    if (fs.existsSync(path.join(A.pewp, "captures"))) fs.cpSync(path.join(A.pewp, "captures"), path.join(rpewp, "captures"), { recursive: true });
    W(path.join(rpewp, "business.json"), BIZ);
    const pg = { measuredAt: "2026-10-24T10:00:00Z", vitals: { lcpMs: 1500, cls: 0.01, tbtMs: 100 }, totals: { bytes: 1024000, requests: 20 }, page: { canonical: SITE, metaDescription: "d", h1Count: 1, structuredData: [{ ok: true, types: ["WebPage"] }], og: { "og:title": "t" }, robotsMeta: [] } };
    W(path.join(sd, "_site.json"), { finishedAt: "2026-10-24T10:00:00Z", runs: 1, stoppedEarly: null, machineLoad: null, pages: [{ url: SITE, slug: "home", status: 200 }] });
    W(path.join(sd, "site/robots.json"), { status: 200, groups: [{ agents: ["*"], rules: [] }] }); W(path.join(sd, "site/sitemaps.json"), { urlCount: 3 }); W(path.join(sd, "site/probes.json"), { notFound: { finalStatus: 404 } });
    W(path.join(sd, "pages", "home", "browser-mobile.json"), { url: SITE, ...pg }); W(path.join(sd, "pages", "home", "response.json"), { headers: {} });
    const rr = await run("report-live.mjs", [SITE, "--cwd", R.cwd, "--snapshot", sd], { env: { GSC_TOKEN_FILE: "", GSC_SERVICE_ACCOUNT_FILE: "", GSC_SERVICE_ACCOUNT_JSON_B64: "", GOOGLE_SERVICE_ACCOUNT_JSON: "" } });
    const rf = path.join(rpewp, "report.md"), sec = ((fs.existsSync(rf) ? fs.readFileSync(rf, "utf8") : "").split("### AI answers")[1] || "").split("\n### ")[0], first = sec.split("\n").find((l) => l.startsWith("- Each assistant was asked once")) || "";
    check("case 7: the live report says \"each naming the country\" for a country-only run, never \"city, state and country\"", im.code === 0 && rr.code === 0 && /each naming the country, then one follow-up/.test(first) && !/city, state/.test(first), "exit " + rr.code + " | " + first + " | " + rr.out.slice(-300) + " | " + (fs.existsSync(rf) ? fs.readFileSync(rf, "utf8").split("\n").filter((l) => /AI |assistant/.test(l)).join(" ## ").slice(0, 400) : "no report.md"));
  } catch (e) {
    check("the test ran to its end", false, e.stack || e);
  }
  rmTmp(tmp);
  return results;
}

const one = (name, from, to, ...expect) => ({ name, patches: [{ file: "ai-oneshot.mjs", from, to }], expect });
const MUTANTS = [
  one("the country place is never used", "if (!wholeCountry) throw new Blocked(", "if (true) throw new Blocked(", /^case 1:/),
  one("reach online no longer takes the country place", '(reach === "country" || reach === "online")', 'reach === "country"', /^case 2:/),
  one("the list of countries that take the is empty", 'new Set(["netherlands", "philippines", "bahamas", "gambia", "maldives", "seychelles", "comoros"])', "new Set([])", /^case 5:/),
  one("the site list per place reads the city again", "norm(placeKey(x))", "norm(x.city)", /^case 6:/),
  one("the place check of a reply reads the city again", "norm(placeKey(place))", "norm(place.city)", /^case 6:/),
  one("the count does not record how the places are named", 'placesNamed: lock.placesNamed || "city"', 'placesNamed: "city"', /^case 7:/),
  { name: "the report always says city, state and country", patches: [{ file: "report-live.mjs", from: 'o.placesNamed === "country" ? "country"', to: 'false ? "country"' }], expect: [/^case 7:/] },
];

process.exit(await main({ label: "ONESHOT COUNTRY", scenarios, MUTANTS, scriptsDir: here, argv: process.argv.slice(2) }));