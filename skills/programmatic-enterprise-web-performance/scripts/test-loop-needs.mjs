// Usage: node test-loop-needs.mjs [--scripts <dir>] [--no-mutants] [--mutants] [--json]
// Test of the loop's read of the Search Console export (job RETURN-LOOP): showings are added up by need and town before the 50 bar; what the business does
// not sell and what is no need are counted by reason; a town it does not serve is its own list; places 11 to 20 are "near the first page"; a group with no
// search volume is worth its showings; each raised need names its next step; the newest export that holds rows is read; planned phrases Google never showed
// are counted. Every business, town and phrase here is invented or a public town name. Offline: the network guard is on and its log must stay empty.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, checker, J, W } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const scriptsDir = path.resolve(argv.includes("--scripts") ? argv[argv.indexOf("--scripts") + 1] : here);
const FIX = path.join(here, "..", "fixtures");
const INDUSTRY = path.join(here, "..", "rules", "industries", "real-estate-agent.json");

const BIZ = {
  name: "Copper Creek Homes", domain: "copper-creek.test", kind: "real-estate-agent", industry: "real-estate-agent", offer: "residential real estate agent for buyers and sellers",
  notOffer: "not a cash home buyer, not a lender, not a property manager", market: { country: "US", language: "en" }, rankTracking: { locations: ["Elmford, CA", "Oakton, CA"] },
};
const cluster = (id, primaryQuery, o = {}) => ({ ...J(path.join(FIX, "pewp", "targets.json")).clusters[0], id, primaryQuery, queries: [primaryQuery], questions: [], intent: "informational", location: null, targetPage: "new", ...o });
const PLANNED = [cluster("c-pond", "koi pond care guide"), cluster("c-porch", "porch repair checklist"), cluster("c-roof", "roof age lookup")];
const PLACES5 = ["fresno", "visalia", "merced", "bakersfield", "redding"];
const PLACES10 = [...PLACES5, "chico", "eureka", "hanford", "porterville", "madera"];
const row = (q, impressions, position = 30, clicks = 0) => ({ keys: [q], impressions, clicks, ctr: clicks / impressions, position });
const gsc = (rows, pages = [], window = ["2026-11-07", "2026-12-04"]) => ({
  status: "ok", fetchedAt: "2026-12-07T06:00:00Z", windows: { current: { start: window[0], end: window[1] } },
  tables: { current: { query: rows, queryPage: pages.map(([q, p, impressions]) => ({ keys: [q, "https://copper-creek.test" + p], impressions, clicks: 0, ctr: 0, position: 20 })) } },
});
// the same export by day and device: each query on `seen` days, spread from the first to the last of `span` days, its last `mobile` days on a phone
const dayRows = (queries, { seen = 14, span = 20, mobile = 0, clicks = 0 } = {}) => queries.flatMap((q, k) => Array.from({ length: seen }, (_, i) => ({
  query: q, day: new Date(Date.UTC(2026, 10, 10) + Math.round((i * (span - 1)) / Math.max(1, seen - 1)) * 864e5).toISOString().slice(0, 10), device: i >= seen - mobile ? "MOBILE" : "DESKTOP", impressions: 1, clicks: k + i ? 0 : clicks })));
const dayFile = (rows, startDate = "2026-10-10") => ({ dimensions: ["query", "date", "device"], range: { startDate, endDate: "2026-12-21" }, rows: rows.map((r) => ({ keys: [r.query, r.day, r.device], impressions: r.impressions, clicks: r.clicks })) });
const DAYFILE = "measure/2026-12-22-phrase-day-device/query-date-device.json";
const NOTOWN = ["california", "northern california", "southern california", "central california"].map((p) => "sell house with no agent " + p); // places, but no town
const NOTOWN_ROWS = NOTOWN.map((q, i) => row(q, [60, 20, 9, 4][i], 15)); // counts that differ: totals alone do not catch them
const TEN = ["realtor elmford", "realtor in elmford", "elmford realtor", "real estate agent elmford", "elmford real estate agent", "real estate agents in elmford ca", "real estate broker elmford", "elmford broker", "realtors elmford ca", "agent elmford"];

async function scenarios(dir) {
  const R = [];
  const check = checker(R);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-needs-"));
  const netLog = path.join(root, "net.log");
  process.env.PEWP_NETGUARD_LOG = netLog;
  const It = await import(pathToFileURL(path.join(dir, "iterate.mjs")).href);
  let n = 0;
  const scene = ({ rows, pages, business = BIZ, clusters = PLANNED, files = {}, runDate = "2026-12-07", gscDoc } = {}) => {
    const pw = path.join(root, "s" + n++);
    W(path.join(pw, "business.json"), business);
    W(path.join(pw, "targets.json"), { ...J(path.join(FIX, "pewp", "targets.json")), clusters });
    const run = path.join(pw, "measure", runDate);
    W(path.join(run, "rankings.json"), { date: runDate, status: "ok", rankings: [] });
    W(path.join(run, "citations.json"), { date: runDate, status: "ok", citations: [] });
    if (rows || gscDoc) W(path.join(run, "gsc.json"), gscDoc || gsc(rows, pages));
    for (const [f, o] of Object.entries(files)) W(path.join(pw, f), o);
    const said = [];
    const code = It.run({ pewp: pw, today: "2026-12-22", fromWorking: true, log: (s) => said.push(s) });
    const ok = code === 0;
    if (!ok) check("the run ended 0 (scene " + (n - 1) + ")", false, said.join("\n"));
    const rep = ok ? J(path.join(pw, "iterate", "report.json")) : {};
    return {
      pw, rep, said, md: ok ? fs.readFileSync(path.join(pw, "iterate", "report.md"), "utf8") : "",
      needs: rep.needs || [], need: (need, town) => (rep.needs || []).find((x) => x.need === need && x.town === town),
      items: ok ? J(path.join(pw, "proposals", "plan", "priorities.json")).items : [],
      clusters: ok ? J(path.join(pw, "proposals", "targets.json")).clusters.filter((c) => !clusters.some((t) => t.id === c.id)) : [],
      reason: (re) => Object.entries(rep.skippedByReason || {}).filter(([k]) => re.test(k)).reduce((a, [, v]) => a + v.phrases, 0),
    };
  };
  const short = (s) => String(JSON.stringify(s)).slice(0, 700);

  // ---- adding up before the bar ----
  {
    const s = scene({ rows: [...TEN.map((q) => row(q, 8, 25)), row("realtor oakton", 8, 25)] });
    const g = s.need("agent", "Elmford, CA");
    check("A1: ten phrases of one need and town, 8 showings each, are raised once with 80", s.needs.length === 1 && g?.showings === 80 && g.phrases.length === 10, short(s.needs));
    check("A2: one phrase alone with 8 showings is not raised", !s.need("agent", "Oakton, CA") && s.clusters.length === 1, short(s.needs));
    check("A3: the group's value is its showings, marked showings and not searches, and it is never 0", g?.value === 80 && g.valueIs === "showings, not searches" && s.clusters[0]?.volume.value === 80 && /showings, not searches/.test(s.clusters[0].volume.source) && s.items[0]?.value === 80 && /80 showings, not searches/.test(s.md), short([g, s.items]));
  }
  // ---- the most specific need ----
  {
    const s = scene({ rows: [row("how much does a realtor cost in elmford", 60), row("first time home buyer elmford", 60), row("sell my house without an agent elmford", 60), row("what do realtors charge elmford", 55)] });
    check("B1: a phrase belongs to the most specific need whose words it holds", s.needs.map((x) => x.need).sort().join() === "agent-cost,first-time,sell-no-agent" && s.need("agent-cost", "Elmford, CA")?.showings === 115, short(s.needs.map((x) => [x.need, x.showings])));
  }
  // ---- what the business does not sell, and what is no need ----
  {
    const s = scene({ rows: [row("realtor jobs elmford", 90), row("123 oak street elmford", 90), row("oakton shopping center", 90), row("summer concerts in the park elmford", 90), row("we buy houses elmford", 90), row("homes for rent elmford", 90), row("mortgage lender elmford", 90), row("copper creek homes", 90), row("mortgage calculator elmford", 90)] });
    check("C1: jobs, renting, a lender and a cash buyer are not raised, each counted by reason", s.needs.map((x) => x.need).join() === "mortgage" && s.reason(/^not sold/) === 4, short(s.rep.skippedByReason));
    check("C2: addresses, shops and events are not raised, counted by reason", s.reason(/^address/) === 1 && s.reason(/^no need/) === 2, short(s.rep.skippedByReason));
    check("C3: the brand search is counted as such", s.reason(/^brand/) === 1 && s.rep.skippedQueries.branded === 1, short(s.rep.skippedByReason));
    const free = scene({ rows: [row("we buy houses elmford", 90)], business: { ...BIZ, notOffer: "not a lender" } });
    check("C4: a cash-buyer search counts for a business whose notOffer does not name it", free.need("cash-buyer", "Elmford, CA")?.showings === 90, short(free.needs));
  }
  // ---- towns ----
  {
    const s = scene({ rows: [row("selling a home in fresno", 40, 15), row("sell house fresno ca", 30, 15), row("sell my home elmford ohio", 70), row("homes for sale in oakton", 60)] });
    const un = s.rep.notServed || [];
    check("D1: a town the business does not serve is its own list, not a raised need", un.some((x) => x.town === "Fresno" && x.showings === 70) && !s.needs.some((x) => x.need === "sell"), short([un, s.needs]));
    check("D2: a served town's name in another state is not served", un.some((x) => /ohio|oh/i.test(x.town) && x.showings === 70), short(un));
    check("D3: the output names the town list used (the form here), and the towns not served are not added to it", /^form \(.*\), 2 towns$/.test(s.rep.towns?.label) && s.md.includes(s.rep.towns?.label) && !s.rep.towns?.list?.some((t) => /fresno/i.test(t)) && s.md.includes("Fresno"), short(s.rep.towns));
    check("D4: a search in a town not served is not listed as near the first page", !(s.rep.nearFirstPage || []).some((x) => /fresno/.test(x.phrase)), short(s.rep.nearFirstPage));
    const SITE = { at: "2026-12-10", source: "the site's town pages", towns: ["Elmford, CA", "Oakton, CA", "Fresno, CA", "Clovis, CA"] };
    const lock = { business: { approvedAt: "2026-12-01T00:00:00Z", approvedBy: "Test Owner", source: "business.json", files: {} } };
    const ctx = (at) => scene({ rows: [row("sell house fresno ca", 70)], files: { "site-towns.json": { ...SITE, at }, "approved/lock.json": lock } });
    const now = ctx("2026-12-10"), old = ctx("2026-11-01");
    check("D5: newer site data decides the towns (the third town is served) and is named", now.need("sell", "Fresno, CA")?.showings === 70 && /^current site \(.*2026-12-10\), 4 towns$/.test(now.rep.towns?.label), short([now.needs, now.rep.towns]));
    check("D6: site data older than the form's approval does not", !old.need("sell", "Fresno, CA") && /^form /.test(old.rep.towns?.label), short([old.needs, old.rep.towns]));
  }
  // ---- one matcher: the need, what is sold and the town come from lib-phrase-worth ----
  {
    const s = scene({ rows: [row("sell rental property with tenants elmford", 60), row("how much for a realtor elmford", 60), row("sell inherited house oakton", 60), row("sell my house in elmford and move to florida", 30)] });
    check("N1: a rented or inherited house on sale is a seller, a fee question is about the cost, and the far end of a move is not the place", s.need("sell", "Elmford, CA")?.showings === 90 && s.need("agent-cost", "Elmford, CA")?.showings === 60 && s.need("probate", "Oakton, CA")?.showings === 60 && !s.reason(/^not sold/) && !s.rep.notServed.length, short([s.needs, s.rep.skippedByReason, s.rep.notServed]));
    const p = scene({ rows: [row("we buy houses elmford", 90)], business: { ...BIZ, notOffer: "not a lender", related: [{ relation: "partner", name: "Invented Buyers", sells: ["cash-buyer"] }] } });
    check("N2: what a partner business sells is not raised, and is counted apart", !p.needs.length && p.reason(/^not sold: a partner business sells it/) === 1, short([p.needs, p.rep.skippedByReason]));
    const W2 = await import(pathToFileURL(path.join(dir, "lib-phrase-worth.mjs")).href), src = fs.readFileSync(path.join(dir, "lib-loop-needs.mjs"), "utf8");
    check("N3: the loop holds no matcher, town list or industry reader of its own", typeof W2.readPhrases === "function" && !/function (needOf|townList|townOfPhrase|notOfferItems)|const (needOf|townList|industryOf|notOfferItems) =/.test(src));
  }
  // ---- near the first page ----
  {
    const s = scene({ rows: [row("sell house elmford", 9, 10.0), row("sell home elmford", 7, 10.1), row("selling a house elmford", 6, 20.0), row("selling a home elmford", 5, 20.1), row("oakton park", 40, 12)], pages: [["sell home elmford", "/", 7]] });
    const near = s.rep.nearFirstPage || [];
    check("E1: places 10.0, 10.1, 20.0 and 20.1: exactly the middle two are near the first page", near.map((x) => x.phrase).join("|") === "sell home elmford|selling a house elmford", short(near));
    check("E2: each line holds the phrase, its showings, its place and the page Google showed, and the report says which days", near[0]?.showings === 7 && near[0].place === 10.1 && near[0].page === "/" && /## Near the first page/.test(s.md) && /2026-11-07 to 2026-12-04/.test(s.md) && /place 10\.1/.test(s.md), short(near));
  }
  // ---- the next step ----
  {
    const rows = [row("how much does a realtor cost", 60), row("mortgage calculator", 60), row("selling a house in elmford", 60), row("selling a home in oakton", 60), row("first time home buyer elmford", 60)];
    const pages = [["how much does a realtor cost", "/how-much-does-a-real-estate-agent-cost/", 60], ["selling a house in elmford", "/buy/elmford/", 60], ["selling a home in oakton", "/neighborhoods/oakton/", 60], ["first time home buyer elmford", "/", 60], ["mortgage calculator", "/", 60]];
    const s = scene({ rows, pages });
    const step = (need, town) => { const g = s.need(need, town); return g ? g.next.step + " " + (g.next.page || "-") : "missing"; };
    check("F1: a page Google already shows and that answers the need is improved", step("agent-cost", null) === "improve /how-much-does-a-real-estate-agent-cost/", step("agent-cost", null));
    check("F2: the town's own page Google shows is improved", step("sell", "Oakton, CA") === "improve /neighborhoods/oakton/", step("sell", "Oakton, CA"));
    check("F3: a page of another need, or the home page, answers nothing: plan a page", step("sell", "Elmford, CA") === "plan -" && step("first-time", "Elmford, CA") === "plan -" && step("mortgage", null) === "plan -", step("sell", "Elmford, CA") + " / " + step("first-time", "Elmford, CA"));
    check("F4: a new cluster only where a page must be planned; the pages to improve are actions", s.clusters.map((c) => c.primaryQuery).sort().join("|") === "first time home buyer elmford|mortgage calculator|selling a house in elmford" && s.items.some((x) => x.kind === "page-change" && x.ref === "/how-much-does-a-real-estate-agent-cost/") && /improve \/neighborhoods\/oakton\//.test(s.md), short([s.clusters.map((c) => c.primaryQuery), s.items]));
  }
  // ---- the newest export that holds rows ----
  {
    const blocked = { step: "gsc", status: "blocked", blocked: "the token has expired" };
    const s = scene({ runDate: "2026-12-09", gscDoc: { status: "blocked", blocked: { reason: "token expired" } }, files: { "research/gsc.json": blocked, "measure/2026-12-07/gsc.json": gsc([row("realtor elmford", 70)]) } });
    check("G1: a blocked read does not hide an export that holds rows, and its days are said", s.need("agent", "Elmford, CA")?.showings === 70 && s.rep.export?.source === "measure/2026-12-07/gsc.json" && s.rep.export.start === "2026-11-07" && s.rep.export.end === "2026-12-04" && s.md.includes("measure/2026-12-07/gsc.json, 2026-11-07 to 2026-12-04"), short(s.rep.export));
    const val = (v) => ({ value: v });
    const later = { property: "x", range: { start: "2026-11-15", end: "2026-12-12" }, rows: [{ query: "realtor oakton", page: "https://copper-creek.test/", position: val(12), averagePosition: val(12.4), impressions: val(40), clicks: val(1) }, { query: "realtor oakton", page: "https://copper-creek.test/", position: val(12), averagePosition: val(12.4), impressions: val(20), clicks: val(0) }] };
    const t = scene({ rows: [row("realtor elmford", 70)], files: { "research/gsc.json": later } });
    check("G2: a newer research export with rows wins, its rows added per query", t.need("agent", "Oakton, CA")?.showings === 60 && !t.need("agent", "Elmford, CA") && t.rep.export.source === "research/gsc.json" && t.rep.export.end === "2026-12-12", short([t.rep.export, t.needs]));
  }
  // ---- planned phrases Google never showed; a planned cluster's worth; the run's id ----
  {
    const s = scene({ rows: [row("porch repair checklist", 12)], files: { "run.json": { runId: "r-77", panelVersion: 3 } } });
    check("H1: planned phrases Google never showed are counted", s.rep.neverShown?.planned === 3 && s.rep.neverShown.neverShown === 2 && /2 of 3 planned phrases/.test(s.md), short(s.rep.neverShown));
    check("H2: the run's id and panel version are named when run.json exists", s.rep.run?.runId === "r-77" && /r-77/.test(s.md) && /panel version 3/.test(s.md), short(s.rep.run));
    check("H3: a cluster without a search volume is worth its showings; a search volume keeps its own scale", It.clusterValue({ volume: { value: "T1" } }, 80) === 80 && It.clusterValue({ volume: { value: 88, source: "Google Search Console: showings, not searches" } }) === 88 && It.clusterValue({ volume: { value: 1000 }, value: { value: 0.5 } }, 80) === 500, String(It.clusterValue({ volume: { value: "T1" } }, 80)));
  }
  // ---- showings that look automated ----
  {
    const A = await import(pathToFileURL(path.join(dir, "lib-machine-showings.mjs")).href);
    const family = (counts, clicks = []) => counts.map((n, i) => ({ query: "sell house with no agent " + PLACES10[i], impressions: n, clicks: clicks[i] || 0 }));
    const got = A.looksAutomated(family([40, 38, 37, 36, 35]));
    check("K1: the same wording over 4 or more places, no click, counts alike, is caught, with its places, counts and why", got.length === 1 && got[0].wording === "sell house with no agent" && got[0].places.length === 5 && got[0].counts.join() === "40,38,37,36,35" && got[0].showings === 186 && /^looks automated, not proven/.test(got[0].why) && got[0].basis === "totals only" && /weaker sign: totals only/.test(got[0].why) && /no click/.test(got[0].why) && A.MIN_PLACES === 4 && A.MIN_MIDDLE_SHOWINGS === 10 && A.ALIKE_SHARE === 2 / 3 && A.ALIKE_SPREAD === 0.25, short(got));
    const stray = A.looksAutomated(family([40, 38, 37, 36, 35, 34, 33, 5, 4, 3]));
    check("K7: the same family with one more stray count (7 of 10 alike) is still caught", stray.length === 1 && stray[0].places.length === 10 && stray[0].alike === 7, short(stray));
    check("K2: the same wording with counts that follow the size of the place is not", !A.looksAutomated(family([400, 90, 40, 12, 11])).length, short(A.looksAutomated(family([400, 90, 40, 12, 11]))));
    check("K3: one click anywhere frees it", !A.looksAutomated(family([40, 38, 37, 36, 35], [0, 0, 0, 0, 1])).length);
    check("K4: a single place, 3 places, or a middle count under 10 is never judged", !A.looksAutomated(family([40])).length && !A.looksAutomated(family([40, 40, 40])).length && !A.looksAutomated(family([9, 9, 9, 9, 9])).length);
    const rows = [...family([40, 38, 37, 36, 35]).map((r) => row(r.query, r.impressions, 15)), row("sell my house without an agent", 30, 15), row("for sale by owner steps", 30, 15)];
    const s = scene({ rows });
    check("K5: a need is raised only on what is left, and the family is its own list, not near, not a town not served", s.need("sell-no-agent", null)?.showings === 60 && s.rep.looksAutomated?.[0]?.showings === 186 && s.rep.nearFirstPage?.length === 2 && !s.rep.notServed?.length && /## Looks automated, not counted/.test(s.md) && /186 showings over 5 places/.test(s.md), short([s.needs, s.rep.looksAutomated, s.rep.notServed]));
    const only = scene({ rows: NOTOWN.map((q, i) => row(q, 40 - i, 15)) }); // they name no town, so nothing else keeps them out
    check("K6: the family alone raises nothing and proposes no page", !only.needs.length && !only.clusters.length && !only.items.length, short([only.needs, only.items]));
  }
  // ---- the same, by day and device ----
  {
    const A = await import(pathToFileURL(path.join(dir, "lib-machine-showings.mjs")).href);
    const rows = [400, 90, 40, 12].map((n, i) => ({ query: "sell house with no agent " + PLACES10[i], impressions: n, clicks: 0 })), qs = rows.map((r) => r.query);
    const by = (o, list = rows) => A.looksAutomated(list, { byDay: dayRows(list.map((r) => r.query), o) });
    const got = by({});
    check("L1: by day and device, 4 places, no click, all desktop, 14 of 20 days is caught though the counts differ", got.length === 1 && got[0].basis === "day and device" && got[0].showings === 542 && /^looks automated, not proven/.test(got[0].why) && /100% on desktop, seen on 14 of 20 days/.test(got[0].why) && !/weaker/.test(got[0].why) && A.DESKTOP_SHARE === 0.95 && A.DAYS_SHARE === 0.5 && A.MIN_DAYS_JUDGED === 14, short(got));
    check("L2: under 95% desktop is not", by({ seen: 20, mobile: 1 }).length === 1 && !by({ seen: 20, mobile: 2 }).length, short(by({ seen: 20, mobile: 2 })));
    check("L3: under half of the days is not", by({ seen: 10 }).length === 1 && !by({ seen: 9 }).length, short(by({ seen: 9 })));
    check("L4: a wording seen every day of one short week is not judged on that", by({ seen: 7, span: 7 }).length === 1 && !by({ seen: 6, span: 6 }).length, short(by({ seen: 6, span: 6 })));
    check("L5: 3 places, or one click on any day, is not", !by({}, rows.slice(0, 3)).length && !by({ clicks: 1 }).length);
    check("L6: where day and device are held they decide, not the counts", !A.looksAutomated(rows.map((r) => ({ ...r, impressions: 40 })), { byDay: dayRows(qs, { seen: 20, mobile: 10 }) }).length && A.looksAutomated(rows.map((r) => ({ ...r, impressions: 40 }))).length === 1);
    const all = [...NOTOWN_ROWS, row("for sale by owner steps", 55, 15)], file = dayFile(dayRows(NOTOWN));
    const s = scene({ rows: all, files: { [DAYFILE]: file } }), without = scene({ rows: all }), late = scene({ rows: all, files: { [DAYFILE]: dayFile(dayRows(NOTOWN), "2026-11-08") } });
    check("L7: the loop reads the day and device file held beside the export, and keeps the family apart", s.need("sell-no-agent", null)?.showings === 55 && s.rep.looksAutomated?.[0]?.basis === "day and device" && /seen on 14 of 20 days/.test(s.md) && without.need("sell-no-agent", null)?.showings === 148, short([s.needs, s.rep.looksAutomated]));
    check("L8: a day file that does not cover all the export's days is not used", late.need("sell-no-agent", null)?.showings === 148 && !late.rep.looksAutomated.length, short(late.needs));
    const planned = scene({ rows: NOTOWN_ROWS, clusters: [...PLANNED, cluster("c-noagent", NOTOWN[0])].map((c) => ({ ...c, volume: { ...c.volume, value: 0 } })), files: { [DAYFILE]: file } });
    const worth = J(path.join(planned.pw, "proposals", "targets.json")).clusters.find((c) => c.id === "c-noagent"), pond = J(path.join(planned.pw, "proposals", "targets.json")).clusters.find((c) => c.id === "c-pond");
    check("L9: such showings do not raise a planned page either", worth?.priority === pond?.priority, short([worth?.priority, pond?.priority]));
  }
  // ---- a mixed group, and small numbers: no order ----
  {
    const cost = "/how-much-does-a-real-estate-agent-cost/", fees = [row("find a realtor", 30), row("good real estate brokers", 28)];
    const none = (s) => !s.items.length && !s.clusters.length;
    const s = scene({ rows: fees, pages: [["find a realtor", cost, 29], ["good real estate brokers", cost, 26], ["good real estate brokers", "/", 3]] }), g = s.need("agent", null);
    check("M1: a mixed group is not sent to a page Google shows it 3 times: no order, and the report names both numbers", g?.showings === 58 && g.next.step === "wait" && g.next.page === null && none(s) && s.md.includes("no page work yet: Google shows the page that answers it (/) 3 times, under 50; it mostly shows " + cost + " (55 showings)"), short([s.needs, s.items]));
    const t = scene({ rows: fees, pages: [["find a realtor", cost, 30], ["good real estate brokers", cost, 28]] });
    check("M2: nor is a new page planned for a group known only by trade words that Google answers with another need's page", t.need("agent", null)?.next.step === "wait" && none(t), short([t.needs, t.clusters.map((c) => c.id)]));
    const u = scene({ rows: fees, pages: [["find a realtor", "/", 30], ["good real estate brokers", "/", 28]] }), v = scene({ rows: fees, pages: [["find a realtor", "/about/", 20], ["find a realtor", "/contact/", 10], ["good real estate brokers", cost, 28]] });
    check("M3: the same group mostly on its own page is improved; with no page of another need above half, a page is planned", u.need("agent", null)?.next.page === "/" && v.need("agent", null)?.next.step === "plan", short([u.needs, v.needs]));
    const w = scene({ rows: [row("selling a house in elmford", 60)], pages: [["selling a house in elmford", "/buy/elmford/", 49], ["selling a house in elmford", "/sell/elmford/", 11]] });
    check("M4: any need: a page shown under the bar is not ordered to change", w.need("sell", "Elmford, CA")?.next.step === "wait" && none(w) && /\(\/sell\/elmford\/\) 11 times, under 50/.test(w.md), short([w.needs, w.items]));
    const x = scene({ rows: [row("mortgage calculator", 60), row("selling a house in elmford", 70)], pages: [["mortgage calculator", "/mortgage-calculator/", 57]] });
    const proof = (kind) => x.items.find((i) => i.kind === kind)?.proof || "";
    check("M5: every order names the showings it rests on and their days", /^60 showings, not searches, .*2026-11-07 to 2026-12-04; .* for 57 of them$/.test(proof("page-change")) && /70 showings, not searches, over 1 phrase\(s\), 2026-11-07 to 2026-12-04/.test(proof("new-page")) && /the export names no page for it/.test(x.md), short(x.items));
  }
  // ---- the page plan and the monthly measure read the same way ----
  {
    const pw = path.join(root, "plan");
    fs.cpSync(path.join(FIX, "pewp"), pw, { recursive: true });
    const t = J(path.join(pw, "targets.json"));
    t.clusters.push({ ...t.clusters[1], id: "c-koi", primaryQuery: "koi pond gravel guide", queries: ["koi pond gravel guide"], questions: [], intent: "informational", location: null, targetPage: "new", volume: { ...t.clusters[1].volume, value: 0 } });
    t.clusters.push({ ...t.clusters.at(-1), id: "c-auto", primaryQuery: "boat lift permits redding", queries: ["boat lift permits redding"] });
    t.clusters.push({ ...t.clusters.at(-1), id: "c-dock", primaryQuery: "dock repair permits redding", queries: ["dock repair permits redding"] });
    W(path.join(pw, "targets.json"), t);
    const dock = PLACES5.map((p) => "dock repair permits " + p); // counts that differ: only the day and device file tells
    W(path.join(pw, DAYFILE), dayFile(dayRows([...dock, ...PLACES5.map((p) => "boat lift permits " + p)])));
    W(path.join(pw, "research", "gsc.json"), { step: "gsc", status: "blocked", blocked: "the token has expired" });
    W(path.join(pw, "measure", "2026-12-07", "gsc.json"), gsc([row("koi pond gravel guide", 3), ...PLACES5.map((p, i) => row("boat lift permits " + p, 40 - i)), ...dock.map((q, i) => row(q, [400, 90, 40, 12, 11][i]))]));
    const flags = (await import(pathToFileURL(path.join(FIX, "build-fixtures.mjs")).href)).PLAN_FLAGS;
    const r = spawnSync(process.execPath, [path.join(dir, "plan-site.mjs"), pw, ...flags], { encoding: "utf8", timeout: 120000 });
    const map = r.status === 0 ? J(path.join(pw, "plan", "sitemap.json")) : { pages: [] };
    const summary = r.status === 0 ? fs.readFileSync(path.join(pw, "plan", "summary.md"), "utf8") : "";
    check("I1: the page plan reads the newest export that holds rows (a measure export when research/gsc.json is blocked) and says its days", map.pages.some((p) => p.cluster === "c-koi") && summary.includes("Search Console rows: measure/2026-12-07/gsc.json, 2026-11-07 to 2026-12-04"), (r.stdout + r.stderr).slice(-600));
    check("I3: a search that looks automated stands behind no page", r.status === 0 && !map.pages.some((p) => p.cluster === "c-auto" || p.cluster === "c-dock"), JSON.stringify(map.pages.map((p) => p.cluster)));
    const M = await import(pathToFileURL(path.join(dir, "measure.mjs")).href);
    const loc = { pewp: path.join(root, "msr") };
    W(path.join(loc.pewp, "business.json"), BIZ);
    W(path.join(loc.pewp, DAYFILE), dayFile(dayRows(NOTOWN)));
    const blockedPart = { status: "blocked", blocked: { source: "x", reason: "x", unblock: "x" } };
    const cur = { gsc: { ...gsc([...TEN.map((q) => row(q, 8, 25)), ...NOTOWN_ROWS, row("realtor jobs elmford", 90), row("123 oak street elmford", 90)]), provenance: [] }, index: blockedPart, rankings: blockedPart, ai: blockedPart, bing: blockedPart, crux: blockedPart, authority: blockedPart, conversions: blockedPart };
    let got = [], err = "";
    try { got = M.evaluateRules(cur, null, {}, M.DEFAULT_CONFIG, { present: true, clusters: PLANNED, queries: PLANNED.map((c) => c.primaryQuery), pages: [], questions: [] }, loc, M.DEFAULT_CTR_CURVE).findings.filter((f) => f.rule === "MSR-003"); } catch (e) { err = e.stack; }
    check("I2: the monthly measure adds up the same way: one MSR-003 finding with 80, none for a job, an address or showings that look automated", got.length === 1 && got[0].evidence.impressions.value === 80 && /^Unplanned demand: "/.test(got[0].title), err || short(got));
  }
  check("Z: no network call was made", !fs.existsSync(netLog) || !fs.readFileSync(netLog, "utf8").trim(), fs.existsSync(netLog) ? fs.readFileSync(netLog, "utf8") : "");
  delete process.env.PEWP_NETGUARD_LOG;
  fs.rmSync(root, { recursive: true, force: true });
  return R;
}

const M = (name, file, from, to, expect) => ({ name, patches: [{ file, from, to }], expect: [expect] });
const L = "lib-loop-needs.mjs", PW = "lib-phrase-worth.mjs";
const MUTANTS = [
  M("showings are not added up", L, "g.showings += r.impressions || 0; g.clicks", "g.showings = r.impressions || 0; g.clicks", /^A1:/),
  M("no bar on a group", L, "needs: all.filter((g) => g.showings >= minShowings)", "needs: all", /^A2:/),
  M("a group is worth 0", "iterate.mjs", "value: g.showings, valueIs", "value: 0, valueIs", /^A3:/),
  M("the need is read from the cues alone", L, "let need = j.known;", 'let need = Object.entries(intents).find(([, v]) => (v.cues || []).some((c) => (" " + plain(r.query) + " ").includes(" " + c + " ")))?.[0] ?? null;', /^N1:/),
  M("what is not sold is raised", L, "if (refused) {", "if (false) {", /^C1:/),
  M("a partner's work is raised", L, 'if (!j.own.value.startsWith("no")) return null;', 'if (j.own.value !== "no") return null;', /^N2:/),
  M("an address is a need", L, "if (isAddress(r.query, need, trade))", "if (false)", /^C2:/),
  M("a shop is a need", L, "if (needWords.size && !trade)", "if (false)", /^C2:/),
  M("an unserved town is added", L, "if (j.elsewhere) {", "if (false) {", /^D1:/),
  M("another state is ours", PW, "const away = (s) => home.size > 0 && !home.has(s.code);", "const away = () => false;", /^D2:/),
  M("old site data wins", PW, "String(siteTowns.at).slice(0, 10) > String(formAt).slice(0, 10)", "true", /^D6:/),
  M("place 10 is near", L, "r.position > 10 && r.position <= 20", "r.position >= 10 && r.position <= 20", /^E1:/),
  M("place 20 is not near", L, "r.position > 10 && r.position <= 20", "r.position > 10 && r.position < 20", /^E1:/),
  M("another need's page answers", L, 'if (named && named !== "area") return named === g.need;', 'if (named && named !== "area") return true;', /^F3:/),
  M("the home page answers everything", L, 'return g.need === "agent" && page === "/";', 'return page === "/";', /^F3:/),
  M("no action for a page to improve", "iterate.mjs", 'if (n.next.step === "improve") items.push', "if (false) items.push", /^F4:/),
  M("a new cluster beside a page to improve", "iterate.mjs", 'if (next.step !== "plan") continue;', "", /^F4:/),
  M("a measure export is not read", L, "if (!q.length) continue;", "continue;", /^G1:/),
  M("the older export wins", L, "String(b.end).localeCompare(String(a.end)) || b.rank - a.rank", "b.rank - a.rank", /^G2:/),
  M("shown phrases counted as never shown", L, "list.filter((q) => !shown.has(q))", "list.filter((q) => shown.has(q))", /^H1:/),
  M("a cluster with no volume is worth 0", "iterate.mjs", "value.value : 0, 0.1) : shown;", "value.value : 0, 0.1) : 0;", /^H3:/),
  M("the page plan reads only research/gsc.json", "plan-site.mjs", "searchConsole: shownExport?.rows.filter(", 'searchConsole: (optJson("research/gsc.json")?.rows || []).filter(', /^I1:/),
  M("two places are a family", "lib-machine-showings.mjs", "MIN_PLACES = 4;", "MIN_PLACES = 2;", /^K4:/),
  M("tiny counts are judged", "lib-machine-showings.mjs", "MIN_MIDDLE_SHOWINGS = 10;", "MIN_MIDDLE_SHOWINGS = 1;", /^K4:/),
  M("counts need not be alike", "lib-machine-showings.mjs", "ALIKE_SHARE = 2 / 3;", "ALIKE_SHARE = 0;", /^K2:/),
  M("3 of 4 must be alike", "lib-machine-showings.mjs", "ALIKE_SHARE = 2 / 3;", "ALIKE_SHARE = 0.75;", /^K7:/),
  M("a click frees nothing", "lib-machine-showings.mjs", " || places.some((p) => p.clicks > 0)", "", /^K3:/),
  M("a phone search looks automated", "lib-machine-showings.mjs", "DESKTOP_SHARE = 0.95;", "DESKTOP_SHARE = 0;", /^L2:/),
  M("a few days are enough", "lib-machine-showings.mjs", "DAYS_SHARE = 0.5;", "DAYS_SHARE = 0;", /^L3:/),
  M("one short week is judged", "lib-machine-showings.mjs", "Math.max(MIN_DAYS_JUDGED, ", "Math.max(1, ", /^L4:/),
  M("a click by day frees nothing", "lib-machine-showings.mjs", " || d.clicks > 0", "", /^L5:/),
  M("the counts decide though days are held", "lib-machine-showings.mjs", "    if (daily) {", "    if (false) {", /^L6:/),
  M("the loop does not read the day file", "iterate.mjs", "minShowings: MI, byDay });", "minShowings: MI });", /^L7:/),
  M("a day file that covers part of the days is used", L, "g.range?.startDate <= x.start && ", "", /^L8:/),
  M("machine showings raise a planned page", "iterate.mjs", "automatedIn(shownExport?.rows, business, byDay)", "automatedIn(shownExport?.rows, business)", /^L9:/),
  M("the page plan does not read the day file", "plan-site.mjs", "business, byDayOf(pewp, shownExport)", "business", /^I3:/),
  M("the monthly measure does not read the day file", "measure.mjs", "byDay: byDayOf(loc.pewp, gsc.windows?.current)", "byDay: null", /^I2:/),
  M("a page shown a few times is ordered to change", L, "g.answering ? g.answeringShowings < minShowings :", "g.answering ? false :", /^M4:/),
  M("a mixed group gets a new page", L, ": Boolean(mixed);", ": false;", /^M2:/),
  M("every group on another need's page waits", L, "cues.every((w) => needWords.has(w)) &&", "", /^F3:/),
  M("less than half is mixed", L, "g.pages.get(g.shownPage) * 2 > g.showings", "true", /^M3:/),
  M("an order without its page's number", "iterate.mjs", " for ${n.pageShowings} of them`", "`", /^M5:/),
  M("machine showings are counted", L, "if (machine.has(r.query)) continue;", "", /^K5:/),
  M("machine showings alone raise a need", L, "if (machine.has(r.query)) continue;", "", /^K6:/),
  M("machine showings stand behind a page", "plan-site.mjs", "filter((r) => !machine.has(r.query))", "filter(() => true)", /^I3:/),
  M("the monthly measure judges one phrase at a time", "measure.mjs", "else if (industryOf(", "else if (false && industryOf(", /^I2:/),
];
process.exitCode = await main({ label: "LOOP NEEDS", scenarios, MUTANTS, scriptsDir, argv });
