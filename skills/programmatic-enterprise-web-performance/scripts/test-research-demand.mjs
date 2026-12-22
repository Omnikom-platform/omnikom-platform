// Usage: node test-research-demand.mjs [--scripts <dir>] [--json]
// KEEP-GOOGLE-DATA (HEAD 2026-12-22): a local client's pages and suggestions read from outside the area reach the phrase groups, the rivals and the page type
// when their OWN text names a client town and no other place, and never become a claim about the client's rank or map place.
// FIXTURES ONLY, invented names, no network (a netguard refuses every request that is not to 127.0.0.1). Exit 0 = all pass.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { testTmp } from "./lib-test-kit.mjs";

const args = process.argv.slice(2);
const dir = path.resolve(args.includes("--scripts") ? args[args.indexOf("--scripts") + 1] : path.dirname(fileURLToPath(import.meta.url)));
const tmp = testTmp("pewp-demand-");
const results = [];
const check = (name, fn) => { let ok = false, detail = ""; try { const r = fn(); ok = r === true; detail = ok ? "" : String(r); } catch (e) { detail = e.message; } results.push({ name, ok, detail: detail.slice(0, 600) }); };
const w = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof s === "string" ? s : JSON.stringify(s, null, 1)); };
const J = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };
const read = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return ""; } };
const imp = (f) => import(pathToFileURL(path.join(dir, f)).href);
const guardFile = path.join(tmp, "netguard.mjs");
w(guardFile, 'const real = globalThis.fetch;\nglobalThis.fetch = (input, init) => {\n  const url = typeof input === "string" ? input : input?.url ?? String(input);\n  let host = ""; try { host = new URL(url).hostname; } catch {}\n  if (!/^(127\\.0\\.0\\.1|localhost)$/.test(host)) return Promise.reject(new Error("NETWORK GUARD: refused " + url));\n  return real(input, init);\n};\n');
const ENV = { ...process.env, NODE_OPTIONS: "--import " + pathToFileURL(guardFile).href, PEWP_TEST_GAP_MS: "0", BING_WEBMASTER_KEY: "" };
const node = (script, a) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(dir, script), ...a], { env: ENV });
  let out = ""; p.stdout.on("data", (c) => (out += c)); p.stderr.on("data", (c) => (out += c));
  const t = setTimeout(() => p.kill(), 120000);
  p.on("close", (status) => { clearTimeout(t); resolve({ status, out }); });
});

const HOST = "lumenkey.test";
const business = { name: "Lumen Key", domain: HOST, kind: "real-estate-agent", industry: null, offer: "Residential real estate in Quillford", audience: "Home buyers and sellers", goals: ["leads"], brand: { constraints: [] }, existing: { site: null, socials: [] }, launchState: "planned", market: { country: "US", language: "en" }, vocabulary: ["homes for sale"], competitors: [], locations: [{ name: "Quillford, CA", address: "1 Main St, Quillford, CA 94000", serviceArea: ["Quillford, CA"] }] };
const pewp = path.join(tmp, "site-checks", HOST, ".pewp");
w(path.join(pewp, "business.json"), business);
const FOOT = { requested: "Quillford, CA", footer: "Fremont, Nebraska" };
// the client's own site sits at position 2 of every page; the rivals' pages are listing pages
const organic = (titles) => Array.from({ length: 8 }, (_, i) => i === 1 ? { position: 2, url: "https://" + HOST + "/homes-for-sale", title: "Lumen Key homes" } : { position: i + 1, url: "https://rival" + i + ".test/homes-for-sale/quillford-ca", title: (titles && i < titles.length ? titles[i] : "Quillford homes for sale " + i) });
let n = 0;
const page = (query, extra = {}) => w(path.join(pewp, "captures", "serp", "c" + String(++n).padStart(2, "0") + ".google.json"), { query, engine: "google", capturedAt: new Date().toISOString(), browser: "fixture", device: "mobile", language: "en", location: FOOT, organic: organic(), localPack: [{ name: "Rival Pack Realty", rating: 5, reviews: 9 }], paa: [], aiOverview: { present: false, text: null, sources: [] }, ...extra });
const LEAKS = ["homes for sale cairo", "homes for sale quillford ohio", "homes for sale quillford de", "homes for sale quillford pa", "homes for sale quillford in", "homes for sale quillford ok 74000", "homes for sale brindle ca", "homes for sale quillford seattle", "homes for sale quillford on trent", "homes for sale quillford springs", "homes for sale quillford costa rica", "homes for sale quillford philippines", "gordon quillford net worth 2024"];
const GENERAL = ["home value", "homes for sale in florida"];
const KEPT = ["homes for sale quillford ca", "homes for sale quillford"];
page(KEPT[0], { paa: ["is quillford a good place to live", "is quillford safe from cairo"] });
page(KEPT[1]);
for (const q of [...LEAKS, ...GENERAL]) page(q);
page("homes for rent quillford", { organic: organic(["Quillford, NE homes", "Quillford NE rentals", "Nebraska rentals in Quillford", "Quillford, NE apartments", "Rent in Quillford, Nebraska", "Quillford Nebraska houses", "Nebraska homes"]) }); // 6 of 8 name Nebraska (position 2 is the client's)
page("robot quillford", { robotCheck: true, organic: [], localPack: [] });
page("no place quillford", { location: {} });
const SUGG = [...KEPT, ...LEAKS, ...GENERAL];
w(path.join(pewp, "captures", "autocomplete", "a.google.json"), { seed: "homes for sale quillford", engine: "google", capturedAt: new Date().toISOString(), browser: "fixture", language: "en", location: FOOT, suggestions: SUGG });

const run = await node("research.mjs", ["https://" + HOST + "/", "--cwd", tmp, "--yes", "--service", "homes for sale"]);
const R = (f) => J(path.join(pewp, "research", f + ".json"));
const serp = R("serp"), ac = R("autocomplete"), tg = J(path.join(pewp, "targets.json")), report = read(path.join(pewp, "research", "report.md"));
const clusters = tg?.clusters || [], hold = (q) => clusters.find((c) => c.queries.includes(q));
const all = clusters.flatMap((c) => [c.primaryQuery, ...c.queries]);

check("run: research.mjs finishes offline (exit 0, targets.json written)", () => (run.status === 0 && !!tg) || run.status + " " + run.out.split("\n").filter((l) => /FAIL|Error|error|cannibal|BLOCKED: n/.test(l)).join(" / ").slice(0, 500));
check("reach: a page whose query names the town, foreign footer, gives its group rivals and a winning page type", () => { const c = hold(KEPT[0]); return (!!c && c.competitorsTop3.length === 3 && c.winningFormat === "listing page" && !!c.winningPageType) || JSON.stringify(c || all); });
check("reach: the bare town search and its suggestion reach a target too", () => !!hold(KEPT[1]) || JSON.stringify(all));
check("reach: the page's question reaches the group, a question that belongs to another place does not", () => { const q = clusters.flatMap((c) => c.questions); return (q.includes("is quillford a good place to live") && !q.some((x) => /cairo/.test(x))) || JSON.stringify(q); });
check("places: no search of another place or a general one reaches a target (cairo, ohio, de, pa, in, ok + ZIP, an inferred town, seattle, on trent, springs, costa rica, philippines, a person)", () => { const bad = all.filter((q) => LEAKS.includes(q) || GENERAL.includes(q)); return (!!tg && !bad.length) || JSON.stringify(bad); });
const reasonOf = (q) => serp.setAsideNotLocalized.find((c) => c.query === q)?.setAsideReason;
check("state: a page whose results are mostly about another state is set aside with that reason, though the query names the town", () => reasonOf("homes for rent quillford") === "results about another state (nebraska)" || String(reasonOf("homes for rent quillford")));
check("set aside: the general searches are their own group 'state or national', counted", () => (serp.counts.setAsideReasons["state or national"] === 2 && GENERAL.every((q) => reasonOf(q) === "state or national")) || JSON.stringify(serp.counts));
check("counts: kept + set aside + blocked + rejected = files read, each set-aside row has a reason", () => { const k = serp.counts, sum = serp.captures.filter((c) => c.status !== "BLOCKED").length + serp.forDemand.length + serp.setAsideNotLocalized.length + k.blocked + k.rejected + k.duplicates; return (sum === k.files && k.forDemand === 2 && Object.values(k.setAsideReasons).reduce((a, b) => a + b, 0) === serp.setAsideNotLocalized.length && serp.setAsideNotLocalized.every((c) => c.setAsideReason)) || JSON.stringify([sum, k]); });
check("suggestions: the kept rows stay in rows as demand (localized false); kept + dropped = all rows, every drop counted by reason", () => { const dropped = Object.values(ac.setAsideReasons || {}).reduce((a, b) => a + b, 0); return (ac.rows.map((r) => r.suggestion).sort().join("|") === [...KEPT].sort().join("|") && ac.rows.every((r) => r.use === "demand" && r.localized === false) && dropped === ac.setAsideNotLocalized && ac.rows.length + dropped === SUGG.length && ac.setAsideReasons["state or national"] === 2) || JSON.stringify([ac.rows.map((r) => r.suggestion), ac.setAsideReasons]); });
check("safe: serp.captures holds no page read from outside; serp.forDemand holds no position and says localized false", () => (serp.captures.every((c) => c.status === "BLOCKED") && serp.forDemand.length === 2 && serp.forDemand.every((c) => !("ourPosition" in c) && c.location.localized === false)) || JSON.stringify(serp.forDemand?.map((c) => Object.keys(c))));
check("no claim: targets carry no own result, no map pack, no feature from a demand page", () => { const c = hold(KEPT[0]); return (!!c && !JSON.stringify(tg).includes(HOST + "/homes-for-sale") && clusters.every((x) => !(x.serpFeatures.value || []).length) && /^FEATURES NOT CAPTURED/.test(c.serpFeatures.source)) || JSON.stringify(c?.serpFeatures); });
check("no claim: report.md names the pages as read from outside and states no position, map pack or searches that show the business", () => (/read from outside your area/.test(report) && /\| homes for sale near quillford \|.*not used/.test(report) && !/show a map pack|local_pack|local pack|searches that show|position \d|you rank|we rank at|BLOCKED: no captured results pages/i.test(report)) || report.split("## 2.")[1]?.slice(0, 500));
const lib = await imp("research-lib.mjs"), win = await imp("research-winners.mjs"), cmp = await imp("research-competitors.mjs"), ctx = lib.context("https://" + HOST + "/", { cwd: tmp });
check("door: demandCaptures gives no position, no map pack, no own result", () => { const d = lib.demandCaptures(serp, business).filter((c) => c.use === "demand"); return (d.length === 2 && d.every((c) => !c.ourPosition && !c.localPack.length && !c.features.length && !c.organic.some((o) => o.domain === HOST) && c.organic.length === 7)) || JSON.stringify(d[0]); });
check("rivals: the audit's competitor pick and the winner-page plan read the demand pages, never the client", () => { const p = cmp.pickCompetitors(ctx, { max: 20 }), u = win.plannedWinnerUrls(ctx) || []; return (p.some((d) => /^rival/.test(d)) && !p.includes(HOST) && u.some((x) => /rival/.test(x)) && !u.some((x) => x.includes(HOST))) || JSON.stringify([p, u]); });
check("assets: the ideas step counts the demand pages", () => R("assets")?.inputs?.captures === 3 || JSON.stringify(R("assets")?.inputs));
const cl = await imp("research-cluster.mjs"), PL = ["Quillford", "Marrow Bay"].map((c) => ({ city: c, state: "CA", label: c + ", CA" }));
const groups = (use, qs, title) => cl.clusterQueries({ universe: qs.map((q, i) => ({ query: q, volume: null, order: i, sources: [] })), places: PL, captures: qs.map((q, i) => ({ id: "k" + i, query: q, engine: "google", device: "mobile", capturedAt: "2026-12-01", status: "CAPTURED", ...(use ? { use } : {}), organic: [0, 1, 2, 3, 4].map((n) => ({ position: n + 1, domain: "p" + n + ".test", url: "https://p" + n + ".test/", title: title(i, n) })) })) }).length;
check("groups: results read from outside never merge two towns, and a bare home address is told apart by its title; localized pages group as before", () => { const two = ["homes for sale quillford", "homes for sale marrow bay"], one = ["homes for sale quillford", "sell my home quillford"], same = (i, n) => "t" + n, own = (i, n) => "t" + i + n; const got = [groups("demand", two, same), groups("demand", one, own), groups("demand", one, same), groups(null, two, own)]; return got.join() === "2,2,1,1" || got.join(); });
// review 2026-12-22: the town test, and the join on mixed captures
const at = (label, country = "US") => ({ ...business, market: { country, language: "en" }, locations: [], rankTracking: { locations: [label] } });
const town = (q, b) => lib.placeInQuery(q, lib.knownPlaces(b))?.label || null;
check("abroad: a client outside the US keeps its own country, city and country code; another country stays out", () => { const got = [["estate agent london uk", at("London, UK", "GB")], ["estate agent london england", at("London, UK", "GB")], ["homes for sale cairo egypt", at("Cairo", "EG")], ["realtor toronto canada", at("Toronto, ON", "CA")], ["wohnung kaufen berlin de", at("Berlin", "DE")]].filter(([q, b]) => !town(q, b) || lib.demandRefusal(q, b)).map(([q]) => q); return (!got.length && !town("homes for sale cairo philippines", at("Cairo", "EG")) && !town("estate agent london canada", at("London, UK", "GB"))) || got.join(" | "); });
check("states: a state named before the town, or a state whose name holds the town's, is another place; the client's own state is not", () => { const bad = [["ohio homes for sale quillford", business], ["nebraska quillford homes", business], ["homes for sale new york", at("York, PA")]].filter(([q, b]) => lib.demandRefusal(q, b) !== "another place"), good = [["california homes for sale quillford", business], ["homes for sale york pa", at("York, PA")], ["homes for sale kansas city mo", at("Kansas City, MO")], ["homes for sale new york", at("New York, NY")], ["homes washington dc", at("Washington, DC")]].filter(([q, b]) => lib.demandRefusal(q, b) !== null); return (!bad.length && !good.length) || JSON.stringify([bad.map((x) => x[0]), good.map((x) => x[0])]); });
check("words: a big city of the client's own state and a country name that is a common word do not take the town away", () => { const got = [["realtor pasadena los angeles", at("Pasadena, CA")], ["homes for sale aurora denver", at("Aurora, CO")], ["family reunion hall quillford", business], ["turkey farm quillford", business]].filter(([q, b]) => !town(q, b)).map(([q]) => q); return (!got.length && !town("homes for sale pasadena houston", at("Pasadena, CA")) && !town("homes for sale quillford turkey", business)) || got.join(" | "); });
const PQ = [{ city: "Quillford", state: "CA", label: "Quillford, CA" }], U = (query, order, x = {}) => ({ query, volume: null, order, sources: [], ...x });
const pg = (query, id, use, at0 = "2026-12-01") => ({ id, file: id + ".json", query, engine: "google", device: "mobile", capturedAt: at0, browser: "fixture", language: "en", status: "CAPTURED", locationLabel: id, features: use ? [] : ["local_pack"], paa: [], ...(use ? { use } : {}), organic: [1, 2, 3, 4, 5].map((k) => ({ position: k, domain: id + k + ".test", url: "https://" + id + k + ".test/p", title: id })) });
const sets = (universe, captures) => cl.clusterQueries({ universe, captures, places: PQ });
const SEED = [U("homes for sale near quillford", 0, { seed: true, service: "homes for sale", location: "Quillford, CA" }), U("homes for sale quillford", 1)];
check("join: a client with no page or suggestion from outside keeps the groups it had; one kept page or suggestion from outside turns the join on", () => { const got = [sets(SEED, [pg("homes for sale near quillford", "here")]).length, sets(SEED, [pg("homes for sale quillford", "far", "demand")]).length, sets([SEED[0], { ...SEED[1], demand: true }], []).length]; return got.join() === "2,1,1" || got.join(); });
check("join: buying, selling and renting in one town never become one group, and the run accepts them as two searches", () => { const pairs = [["how much does it cost to sell a house quillford", "how much does it cost to buy a house quillford"], ["best real estate agent for buyers quillford", "best real estate agent for sellers quillford"], ["buy a home quillford", "sell my home quillford"], ["home value quillford", "sell my home quillford"], ["pet friendly homes with pool for rent quillford", "pet friendly homes with pool for sale quillford"]]; const got = pairs.filter((p) => { const g = sets(p.map(U), p.map((q, i) => pg(q, "far" + i, "demand"))); return g.length !== 2; }).map((p) => p[0]); return (!got.length && lib.otherDeal(...pairs[0]) && !lib.otherDeal("homes for sale quillford", "buy homes for sale quillford")) || got.join(" | "); });
const mixed = [pg("homes for sale quillford", "here", null, "2026-12-01"), pg("homes for sale quillford", "far", "demand", "2026-12-05"), pg("homes for sale quillford ca", "farca", "demand")];
check("localized first: a page read in the town stands for its group, also beside a newer page read from outside", () => { const a = sets([U("homes for sale quillford", 0)], mixed)[0], b = sets([{ ...SEED[0], query: "homes for sale quillford ca", volume: { value: 9 } }, { ...SEED[0], query: "best homes for sale quillford", order: 1 }], [mixed[2], pg("best homes for sale quillford", "best")])[0]; return (a.captureOfHead.file === "here.json" && b.queries.length === 2 && b.captureOfHead.file === "best.json") || JSON.stringify([a.captureOfHead, b.captureOfHead]); });
const rs = await imp("research.mjs");
check("counts: the features line counts only the pages read in the town", () => { const clusters = sets([U("homes for sale quillford", 0), U("homes for sale quillford ca", 1)], mixed), t = rs.buildTargets(ctx, { clusters, captures: mixed, portals: [], wikiDoc: null, forumsDoc: null, gscDoc: null, pages: [] }), f = (t.targets || t)[0].serpFeatures; return (f.value.join() === "local_pack" && /, 1 capture\(s\) of this cluster/.test(f.source)) || JSON.stringify(f); });
check("join: the target check accepts buying and selling as two searches, and still refuses one search twice", () => { const errs = (a, b) => rs.checkTargets({ market: { country: "US", language: "en" }, clusters: [a, b].map((q) => ({ id: "c-x", primaryQuery: q, queries: [q], location: "Quillford, CA" })) }).filter((e) => /cannibalisation/.test(e)).length; const got = [errs("how much does it cost to sell a house quillford", "how much does it cost to buy a house quillford"), errs("homes for sale quillford", "quillford homes for sale")]; return got.join() === "0,1" || got.join(); });
w(path.join(tmp, "site-checks", "ask.test", ".pewp", "business.json"), { ...business, domain: "ask.test" });
const ask = lib.context("https://ask.test/", { cwd: tmp }), sug = (seed, engine, x) => ({ seed, engine, suggestion: seed + " ca", position: 1, stale: false, ...x }), OUTSIDE = "sell my home quillford", INSIDE = "homes for sale quillford";
lib.writeStep(ask, "clusters", { clusters: [{ head: OUTSIDE }, { head: INSIDE }] });
lib.writeStep(ask, "autocomplete", { rows: ["google", "bing"].flatMap((e) => [sug(OUTSIDE, e, { localized: false, use: "demand" }), sug(INSIDE, e, { localized: true })]) });
check("asked: a seed with only a suggestion read from outside is still asked for on both engines; one with a suggestion read in the town is not", () => { const got = rs.captureRequests(ask, {}, {}).autocompleteRequests.map((r) => r.engine + "|" + r.seed).sort(); return got.join() === "bing|" + OUTSIDE + ",google|" + OUTSIDE || JSON.stringify(got); });
check("question: a question about another state does not pass the door", () => { const d = lib.demandCaptures({ captures: [], forDemand: [{ query: "homes for sale quillford", paa: ["is ohio cheaper than quillford", "is quillford a good place to live"], organic: [] }] }, business)[0].paa; return d.length === 1 || d.join(" | "); });
check("one door: only the door, the importer and the report's count name serp.forDemand (client copy, board, phrase map and AI read serp.captures alone)", () => { const named = fs.readdirSync(dir).filter((f) => f.endsWith(".mjs") && !/^(test-|mutants-)/.test(f) && /\bforDemand\b/.test(read(path.join(dir, f)))).sort(); return named.join() === "research-lib.mjs,research-serp-import.mjs,research.mjs" || named.join(); });

for (const x of results) console.log((x.ok ? "PASS " : "FAIL ") + x.name + (x.ok ? "" : "\n     " + x.detail));
const failed = results.filter((x) => !x.ok).map((x) => x.name);
console.log(failed.length ? failed.length + " of " + results.length + " FAILED" : "ALL " + results.length + " PASSED");
if (args.includes("--json")) console.log(JSON.stringify({ passed: results.length - failed.length, failed }));
process.stdout.write("", () => process.exit(failed.length ? 1 : 0));
