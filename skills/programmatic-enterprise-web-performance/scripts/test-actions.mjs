// Test of REPORT-ONE-PASS report-facts (23 Dec 2026): the list of what to get done is written by code from the plan and the facts. Invented firms in two trades; no model, no network.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)), skill = path.join(here, "..");
let failed = 0;
const ok = (name, fn) => { try { if (!fn()) throw new Error("not true"); console.log("ok " + name); } catch (e) { failed++; console.log("FAIL " + name + ": " + String(e.message).slice(0, 300)); } };
const put = (dir, file, json) => { const p = path.join(dir, file); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof json === "string" ? json : JSON.stringify(json)); };
const L = await import(pathToFileURL(path.join(here, "lib-actions.mjs")).href);
const FIXES = JSON.parse(fs.readFileSync(path.join(skill, "client-copy", "fixes.json"), "utf8"));
const count = (value, of) => ({ value, of });
// review-chain-2: firms the lines were not written for: no website, a shop, a clinic read on two days, a plan changed after its signature
{ const G = await import(pathToFileURL(path.join(here, "lib-program-lines.mjs")).href), R = await import(pathToFileURL(path.join(here, "web-rivals.mjs")).href), A = await import(pathToFileURL(path.join(here, "actions.mjs")).href);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "actions-firms-")), lines = (name, files) => { const pewp = path.join(root, name, ".pewp"); for (const [f, j] of Object.entries(files)) put(pewp, f, j); return G.programLines({ pewp, profile: {} }); };
  const cap = (day) => ({ query: "eye test", capturedAt: day + "T09:00:00Z", location: { requested: "United States" }, organic: [{ url: "https://other.example/", title: "Other" }] });
  const plan = { business: { services: [{ id: "s-a", name: "tyre fitting" }] }, pages: [{ address: "/", kept: false, kind: "home" }, { address: "/tyre-fitting/", kept: false, kind: "service", service: "s-a" }] };
  ok("firm with no website: its website is not said to be missing from the searches", () => R.showingOf([cap("2026-12-23")], { name: "Tyre Van" }, []).ownSite === null);
  ok("firm with no website: no line and no reason says what its website lacks", () => { const x = L.actionsOf({ report: { questions: [{ n: 1, facts: {} }] }, site: plan, signed: true, fixes: FIXES }).actions.find((y) => y.id === "new-pages"); return lines("nosite", { "plan/site.json": plan }).summary === null && x.do === "Build a page for tyre fitting" && x.why === "The website we draft holds a page for it"; });
  ok("clinic: searches of two days are not said to be of the newest day; one day keeps its date", () => R.showingOf([cap("2026-11-20"), cap("2026-12-23")], { name: "Eye Clinic", domain: "eye.example" }, []).date === null && R.showingOf([cap("2026-12-23")], { name: "Eye Clinic", domain: "eye.example" }, []).date === "2026-12-23");
  const showing = { searches: 10, townSearches: 0, ownSite: 1, date: "2026-12-23", firms: [], named: [] }, rival = (searchesOf) => ({ rows: [{ name: "Rival", domain: "rival.example", searches: 3, searchesOf }] });
  const said = (name, of) => lines(name, { "research/web-rivals.json": { showing }, "approved/business.json": { kind: "clinic" }, "approved/competitors.json": rival(of) }).whoComesUp[0].text;
  ok("firm with no town: a rival's count of an earlier run is not put beside today's", () => !said("oldcount", 12).includes("Rival") && said("samecount", 10).includes("Rival came up in 3 of the 10"));
  ok("shop: no line says it does flower work", () => !/work/.test(lines("shop", { "research/web-rivals.json": { showing: { ...showing, townSearches: 4 } }, "approved/business.json": { kind: "flower shop" } }).whoComesUp[0].text));
  ok("one robot is one robot", () => L.actionsOf({ report: { questions: [{ n: 1, facts: { aiCrawlersBlocked: { value: ["GPTBot"] } } }] }, fixes: FIXES }).actions.find((x) => x.id === "ai-robots").why.startsWith("Your site tells 1 robot of "));
  const P = path.join(root, "signed", ".pewp"), go = () => { try { return A.main(["https://signed.example", "--cwd", root]); } catch { return "threw"; } };
  const loc = (await import(pathToFileURL(path.join(here, "state.mjs")).href)).locate("https://signed.example", { cwd: root }).pewp;
  put(loc, "report.json", { questions: [{ n: 1, facts: { pagesChecked: { value: 6 } } }] }); put(loc, "plan/site.json", plan); put(loc, "approved/plan/digest.json", { a: 1 });
  const named = () => JSON.parse(fs.readFileSync(path.join(loc, "actions.json"), "utf8")).actions?.some((x) => x.id === "new-pages");
  ok("a plan made again after the signature is not signed; the signed one is", () => { put(loc, "plan/digest.json", { a: 1 }); go(); const same = named(); put(loc, "plan/digest.json", { a: 2 }); go(); return same === true && named() === false; });
  ok("a stop in the middle leaves no older list", () => { put(loc, "authority/opportunities.json", { opportunities: {} }); put(loc, "report.json", { questions: [{ n: 1, facts: { pagesChecked: { value: 6 } } }, { n: 4, facts: { inGraph: { value: false } } }] }); return go() === "threw" && fs.readFileSync(path.join(loc, "actions.json"), "utf8").trim() === "{}"; });
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch { /* the temp folder */ }
}
const report = (facts) => ({ questions: [{ n: 1, facts: { pagesChecked: { value: 6 }, ...facts } }] });
const audit = (score, ms, key = "overallSavingsMs") => ({ score, ...(key === "metric" ? { metricSavings: { LCP: ms, FCP: 0 } } : { details: { overallSavingsMs: ms } }) });
const page = (service, kept, kind = "service", address = "/" + service + "/") => ({ address, kept, kind, service, role: "x" });

for (const [trade, a, b, c] of [["roofing", "roof repair", "gutter cleaning", "roof inspection"], ["dog grooming", "bath and brush", "nail trimming", "puppy groom"]]) {
  const site = { business: { services: [a, b, c].map((n) => ({ id: "s-" + n.replace(/ /g, "-"), name: n })) }, pages: [page(null, true, "home", "/"), page("s-" + a.replace(/ /g, "-"), false), page("s-" + b.replace(/ /g, "-"), true), page("s-" + c.replace(/ /g, "-"), false)] };
  const facts = { pagesWithoutDescription: count(6, 6), pagesWithoutCanonical: count(5, 6), pagesWithoutStructuredData: count(5, 6), aiCrawlersBlocked: { value: [] }, lcpMedianMs: { value: 4900 }, tbtMedianMs: { value: 3700 } };
  const loads = [{ "image-delivery-insight": audit(1, 0, "metric"), "unused-javascript": audit(0, 350), "unused-css-rules": audit(0, 150) }];
  const google = { lcpMs: 4900, tbtMs: 3700, audits: loads[0] };
  const get = (over = {}) => L.actionsOf({ report: report(facts), site, signed: true, google, fixes: FIXES, ...over });
  const doc = get(), by = (id) => doc.actions.find((x) => x.id === id);
  ok(trade + " 1: the services with no page of their own stand first, named one by one", () => doc.actions[0].id === "new-pages" && doc.actions[0].do === "Build a page each for " + a + " and " + c && doc.actions[0].required && !doc.actions[0].do.includes(b));
  ok(trade + " the reason is the business's own count", () => doc.actions[0].why === "2 of your 3 services have no page of their own");
  ok(trade + " a finding about links has an action", () => { const r = report(facts); r.questions.push({ n: 4, facts: { inGraph: { value: false }, referringDomains: { value: null } } }); const x = get({ report: r }).actions.find((y) => y.id === "links"); return x?.required && x.do === "Get other websites to link to yours" && /^Your site is not in the public link data/.test(x.why) && !doc.actions.some((y) => y.id === "links"); });
  ok(trade + " a service that a page already shows is put on that page, never built again", () => { const s = { business: { services: [{ id: "s-x", name: a + " cost" }] }, pages: [{ address: "/pricing/", kept: true, kind: "pricing", service: null }, { address: "/x/", kept: false, kind: "service", service: "s-x" }] }; const d = get({ site: s }).actions; return !d.some((y) => y.id === "new-pages") && d.find((y) => y.id === "on-page")?.do === "Put " + a + " cost on your page /pricing/"; });
  ok(trade + " each serious cause of the site checker has its own row, a low one none, a missing list is no fault", () => { const causes = [{ id: "C1", level: "critical", sentence: "Two pages cannot be read by search engines", count: 2, of: 6 }, { id: "C2", level: "low", sentence: "A header is missing", count: 1, of: 6 }, { id: "C3", level: "high", sentence: "6 pages have no description", count: 6, of: 6 }]; const a = get({ causes }).actions, x = a.find((y) => y.id === "cause-C1"); return x?.required && x.do === "Fix this: two pages cannot be read by search engines" && x.why === "2 of 6 pages" && !a.some((y) => y.id === "cause-C2" || y.id === "cause-C3") && !get().actions.some((y) => y.id.startsWith("cause-")); });
  const sp = (phrase, kept, kind = "service", source = "searches people make (bing)") => ({ address: "/" + phrase.replace(/ /g, "-") + "/", kept, kind, service: null, search: { phrase, source } });
  ok(trade + " A: new pages for searches stand in one row that names them all, with no count of a part", () => { const d = get({ site: { business: { services: [] }, pages: [sp(a + " price", false), sp("how to pick " + b, false, "guide"), sp(c, true), sp("a question", false, "comparison", "a question people ask the assistants")] } }).actions[0]; return d.id === "new-searches" && d.do === 'Build a page each for these searches: "' + a + ' price", "how to pick ' + b + '"' && d.why === "Your website has no page for any of them"; });
  const sells = { business: { services: [] }, pages: [page(null, true, "home", "/"), page(null, true, "service", "/for-teams/"), page(null, true, "service", "/" + a.replace(/ /g, "-") + "/"), page(null, true, "legal", "/privacy/"), page(null, true, "service", "/long/")] };
  const own = { rows: [{ path: "/", words: 40 }, { path: "/for-teams/", words: 118 }, { path: "/" + a.replace(/ /g, "-") + "/", words: 90 }, { path: "/privacy/", words: 50 }, { path: "/long/", words: 600 }] };
  ok(trade + " B: the short pages that sell something are named with their true word counts; no count file, no row", () => { const x = get({ site: sells, ownPages: own }).actions.find((y) => y.id === "short-pages"); return x?.required && x.do === "Say more on your pages for teams and " + a && x.why === "They hold 118 and 90 words" && !get({ site: sells }).actions.some((y) => y.id === "short-pages"); });
  ok(trade + " C: the links row names whom to ask first: sites that link to 3 or more rivals, never a directory", () => { const r = report(facts); r.questions.push({ n: 4, facts: { inGraph: { value: false } } }); const link = (domain, type, n) => ({ domain, type, competitors: Array.from({ length: n }, (_, i) => "r" + i) }); const x = get({ report: r, opportunities: { opportunities: [link("tool.example", "software-vendor", 4), link("dir.example", "directory", 5), link("mag.example", "publisher", 3), link("two.example", "publisher", 2)] } }).actions.find((y) => y.id === "links"); return x.do === "Get other websites to link to yours: ask tool.example and mag.example first" && x.why === "Your site is not in the public link data; tool.example links to 4 of your rivals, mag.example to 3"; });
  ok(trade + " missing company details are one thing and profiles another: profiles only when a fact about profiles is held", () => { if (by("card") || !doc.dropped.includes("card")) return false; const held = { ...site, business: { ...site.business, social: [{ name: "facebook", url: "https://facebook.example/x" }] } };
    const all = get({ site: held, report: report({ ...facts, pagesWithoutStructuredData: count(6, 6) }) }).actions.find((x) => x.id === "card");
    return all?.required && all.why === "No page of your website names your profile on facebook for Google" && !get({ site: held }).actions.some((x) => x.id === "card"); });
  ok(trade + " no action says most", () => !doc.actions.some((x) => /\bmost\b/i.test((x.do || "") + " " + (x.why || ""))));
  ok(trade + " 1: without a signed plan there is no such action", () => !get({ signed: false }).actions.some((x) => x.id === "new-pages"));
  ok(trade + " 14: every finding has an action, with the number of pages, and Add where nothing stands", () => by("descriptions").do === "Add a short description to the 6 pages that have none" && by("page-addresses").do === "Add the right web address to the 5 pages that name none" && by("details").do === "Put your company details on the 5 pages that lack them" && !doc.actions.some((x) => /^Correct/.test(x.do || "")));
  ok(trade + " 2: a count of pages is said with how many were read", () => by("descriptions").why.includes("6 of 6 pages") && by("page-addresses").why.includes("5 of 6 pages") && by("details").why.includes("5 of 6 pages"));
  ok(trade + " 2: one page is one page", () => L.actionsOf({ report: report({ pagesWithoutDescription: count(1, 6) }), site, signed: true, google: null, fixes: FIXES }).actions.find((x) => x.id === "descriptions").do === "Add a short description to the page that has none");
  ok(trade + " 16: the biggest saving comes first and a saving of nothing is never advised", () => { const t = by("speed").do; return t === "Load less code when a page opens, and let the page show before its style files are all loaded" && !/picture/i.test(t); });
  ok(trade + " 16: pictures lead when the test says so", () => /^Make the pictures smaller/.test(get({ google: { ...google, audits: { "image-delivery-insight": audit(0, 950, "metric"), "unused-javascript": audit(0, 150) } } }).actions.find((x) => x.id === "speed").do));
  ok(trade + " 16: with no saving measured no part is named", () => get({ google: { ...google, audits: null } }).actions.find((x) => x.id === "speed").do === "Make your pages open faster on a phone");
  ok(trade + " 4: the frozen time is a fact, from Google's test", () => doc.facts.phoneFrozen === "3.7 seconds in Google's phone test" && by("speed").why.startsWith("In Google's phone test") && by("speed").why.includes("frozen for 3.7 seconds"));
  ok(trade + " 4: under the limit there is no frozen fact and no speed action", () => { const d = get({ google: { ...google, lcpMs: 1200, tbtMs: 100 } }); return !("phoneFrozen" in d.facts) && !d.actions.some((x) => x.id === "speed") && d.dropped.includes("speed"); });
  ok(trade + " a build row that names no page, service or search is not on the list", () => !doc.actions.some((x) => x.id === "top-page") && !get({ signed: false }).actions.some((x) => x.id === "top-page"));
  ok(trade + " a slow lab and a good Google test give no speed action and no frozen time", () => [{ ...google, lcpMs: 1500, tbtMs: 800 }, null].every((g) => { const d = get({ google: g }); return !("phoneFrozen" in d.facts) && !d.actions.some((x) => x.id === "speed") && d.dropped.includes("speed"); }));
  ok(trade + " 1: a fix with a false fact is not on the list", () => ["site", "other-pages", "ai-robots"].every((id) => doc.dropped.includes(id) && !doc.actions.some((x) => x.id === id)));
  ok(trade + " 1: a fix with no fact of its own may be chosen, and is not forced", () => by("reviews").required === false && by("reviews").fix === "reviews");
  ok(trade + " 1: each action says where its fact stands, and they are numbered in order", () => doc.actions.every((x, i) => x.order === i + 1 && (!x.required || (x.fact && x.why))));
  ok(trade + " the writer's line names the file", () => L.writerLines(doc).join(" ").includes("actions.json") && L.writerLines(null).length === 0);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "actions-")), pewp = path.join(root, "site-checks", "a.example.test", ".pewp");
  put(pewp, "report.json", report(facts)); put(pewp, "plan/site.json", site); put(pewp, "approved/plan/digest.json", {}); put(pewp, "site-causes.json", [{ id: "C1", level: "high", sentence: "A link leads nowhere", count: 1, of: 6 }]);
  put(pewp, "cache/psi/one.json", { text: JSON.stringify({ lighthouseResult: { audits: loads[0] } }) });
  put(pewp, "psi/2026-12-23.json", { pages: [{ url: "https://a.example.test/", strategy: "mobile", lcpMs: 4900, tbtMs: 3700, cacheFile: "cache/psi/one.json" }] });
  const run = () => spawnSync(process.execPath, [path.join(here, "actions.mjs"), "https://a.example.test/", "--cwd", root], { encoding: "utf8", timeout: 60000 });
  const r = run();
  ok(trade + " the step writes actions.json from the run's files", () => { if (r.status !== 0) throw new Error(r.status + " " + r.stdout + r.stderr); const d = JSON.parse(fs.readFileSync(path.join(pewp, "actions.json"), "utf8")); return d.actions[0].id === "new-pages" && !d.actions.some((x) => x.id === "cause-C1") && !fs.readFileSync(path.join(pewp, "site-causes.json"), "utf8").includes("C1") /* an older list is never read: the step writes its own first */ && d.actions.find((x) => x.id === "speed").do.startsWith("Load less code"); });
  fs.rmSync(path.join(pewp, "report.json"));
  const n = run();
  ok(trade + " with no report the step is BLOCKED and leaves no list", () => n.status === 3 && /^BLOCKED: /m.test(n.stdout) && JSON.parse(fs.readFileSync(path.join(pewp, "actions.json"), "utf8")).actions === undefined);
}
const P = JSON.parse(fs.readFileSync(path.join(skill, "pipeline.json"), "utf8")), step = (id) => P.steps.find((s) => s.id === id);
ok("the step stands after the signed plan and before the writer", () => step("actions").after.includes("approve-plan") && step("audit-writer").after.includes("actions"));
for (const [id, text] of [["page-addresses", "Tell Google which web address is the right one for each page."], ["card", "Let your site tell Google that your social media and other profiles are yours."]]) {
  const f = FIXES.find((x) => x.id === id);
  ok("7 and 8: " + id + " is said in an owner's words and rests on the site only", () => f.fix === text && f.evidence.join() === "site");
}
console.log(failed ? failed + " FAILED" : "ALL PASS");
// the first real lists (both untouched runs, 2026-12-23): the words people type first; no page for a search Bing counted as 0; nobody is told to ask a site that is not classified
{ const sp = (phrase) => ({ address: "/" + phrase.replace(/ /g, "-") + "/", kept: false, kind: "guide", service: null, search: { phrase, source: "searches people make (bing)" } });
  const typed = { notOnPages: [{ words: "tin liner", impressions: 40, days: 90, area: "the United States", pagesRead: 6 }, { words: "roof mender", impressions: 12960, days: 90, area: "the United States", pagesRead: 6 }, { words: "roof cost", impressions: null, pagesRead: 6 }], counted0: ["Yearly Roof Capacity"] };
  const r = report({}); r.questions.push({ n: 4, facts: { inGraph: { value: false } } });
  const d = L.actionsOf({ report: r, site: { business: { services: [] }, pages: [sp("yearly roof capacity"), sp("roof repair or replace")] }, signed: true, fixes: FIXES, typed, spellings: [{ said: "1 Mill Road", pages: ["/"] }, { said: "1 N Mill Road", pages: ["/x/"] }], opportunities: { opportunities: [{ domain: "giant.example", type: "unclassified", competitors: ["a", "b", "c"] }] } }).actions, by = (id) => d.find((x) => x.id === id);
  ok("the words people type and no page says stand first, the most typed first, with its own count", () => d[0].id === "typed-words" && d[0].do === 'Say on your pages what people search for: "roof mender" and "tin liner"' && d[0].why === 'They stand on none of the 6 pages we read; "roof mender": about 13,000 searches in 90 days in the US, by Bing\'s estimate');
  ok("a search counted 0 gets no new page", () => by("new-searches").do.includes("roof repair or replace") && !by("new-searches").do.includes("capacity"));
  ok("two spellings of the address are one action", () => /1 Mill Road.*1 N Mill Road/.test(by("one-address").why) && !by("address"));
  ok("a site nobody classified is never named as one to ask", () => by("links").do === "Get other websites to link to yours"); }
{ const s = (id, name) => ({ id, name }), n = (service) => ({ address: "/" + service + "/", kept: false, kind: "service", service });
  const d = L.actionsOf({ report: report({}), site: { business: { services: [s("t", "roof service"), s("a", "roof repair"), s("b", "roof cleaning"), s("c", "gutters")] }, pages: [{ address: "/", kept: true, kind: "home", service: "t" }, { address: "/gutters/", kept: true, kind: "service", service: "c" }, n("a"), n("b")] }, signed: true, fixes: FIXES }).actions[0];
  ok("the trade as a whole on the home page is none of the services counted", () => d.why === "2 of your 3 services have no page of their own" && d.do === "Build a page each for roof repair and roof cleaning"); }
process.exit(failed ? 1 : 0);
