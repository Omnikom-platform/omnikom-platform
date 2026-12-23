#!/usr/bin/env node
// test-web-rivals.mjs: rival names from the titles and addresses of web-search links, a second ask per name, one candidates list with the rivals step's (WEB-READ 5b). No real Claude call: stand-ins.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { W, J, mkTmp, rmTmp, checker } from "./lib-test-kit.mjs";
import { spawnSync } from "node:child_process";

if (process.argv.includes("--help")) { console.log("Usage: node test-web-rivals.mjs [--help]"); process.exit(0); }
const here = path.dirname(fileURLToPath(import.meta.url)), skill = path.join(here, "..");
const results = [], keep = checker(results), t0 = Date.now();
const check = (name, ok, detail) => { console.log((ok ? "ok   " : "FAIL ") + Math.round((Date.now() - t0) / 1000) + "s " + name + (ok ? "" : " :: " + String(detail || "").slice(0, 500))); keep(name, ok, detail); };
const imp = async (f) => { try { return await import(pathToFileURL(path.join(here, f)).href); } catch (e) { return { importError: String(e).slice(0, 200) }; } };
const V = await imp("web-rivals.mjs"), D = await imp("competitors-discover.mjs"), R = await imp("rivals.mjs");
const tmp = mkTmp("webrivals");
const NOW = Date.parse("2026-12-23T10:00:00Z");
const BIZ = { name: "Alder Plumbing", domain: "alderplumbing.example", kind: "plumber" };
const L = (title, url) => ({ title, url });
const SEVEN = [
  L("10 best plumbers in Quillford", "https://www.angi.com/companylist/us/nc/quillford/plumbing.htm"),
  L("four seasons plumbing inc reviews 1", "https://angi.com/companylist/us/nc/quillford/four-seasons-plumbing-inc-reviews-1.htm"),
  L("business.google.com", "https://business.google.com/v/birch-plumbing-llc/0157426/3926/_"),
  L("Goodman Plumbing", "https://www.houzz.co.uk/pro/goodmanforthejob/goodman-plumbing"),
  L("Alder Plumbing", "https://www.yelp.com/biz/alder-plumbing-quillford"),
  L("Cedar Drain Co", "https://www.bbb.org/us/nc/quillford/profile/plumber/cedar-drain-co-0001-12345"),
  L("Write a Review", "https://www.houzz.com/pro/fourseasonsplumb"),
];
const OWN = L("Elmwood Rooter | Quillford plumbers", "https://www.elmwoodrooter.example/");
const QUERY = "plumbing company Quillford NC";

function fixture(label, links, { biz = BIZ, requested = "Quillford, NC", capturedAt = "2026-12-23T09:00:00Z", used = 1 } = {}) {
  const pewp = path.join(tmp, label, ".pewp");
  if (biz) { W(path.join(pewp, "business.json"), biz); W(path.join(pewp, "approved", "business.json"), biz); }
  W(path.join(pewp, "captures", "web", "q.json"), { query: QUERY, engine: "web", capturedAt, location: { requested }, organic: links });
  W(path.join(pewp, "research", "web-read.json"), { rows: Array.from({ length: used }, () => ({ fromCache: false })) });
  return { pewp, rdir: path.join(pewp, "research"), business: biz, market: null, domain: biz?.domain || null };
}
// the stand-in for the claude command (lib-web-read.mjs reads its stream)
function stand(answer = () => []) {
  const asked = [];
  const run = async (p) => { const query = String(p).split("\n")[0].replace(/^Query: /, ""); asked.push(query); const links = answer(query);
    return { code: 0, stderr: "", stdout: [
      { type: "system", subtype: "init" },
      { type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "WebSearch", input: { query } }] } },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "Links" }] }, tool_use_result: { results: [{ content: links.length ? links : [L("Nothing here", "https://nothing.example/")] }] } },
      { type: "result", subtype: "success", is_error: false, result: "DONE" },
    ].map((x) => JSON.stringify(x)).join("\n") }; };
  return { run, asked };
}
const go = async (ctx, s) => { try { return await V.run(ctx, { now: NOW, run: s.run }); } catch (e) { return { error: String(e.stack || e).slice(0, 400), rows: [] }; } };
const cand = (ctx) => { const f = path.join(ctx.rdir, "competitors-candidates.json"); return fs.existsSync(f) ? J(f).rows : []; };

try {
  const claudeRow = (name, domain) => ({ name, domain, handle: null, platform: "web", kind: "agency", evidenceUrl: "https://" + (domain || "x.example") + "/", closeness: 4, note: "from the map pack" });
  check("web-rivals.mjs exports run", !!V.run, V.importError);

  { const ctx = fixture("a", [...SEVEN, OWN]), s = stand(), r = await go(ctx, s), names = cand(ctx).map((x) => x.name.toLowerCase()).sort();
    check("names come from titles and addresses of 7 directory links and 1 own site; the list title, the client's own name and 'Write a Review' give none", names.join("|") === "birch plumbing llc|cedar drain co|elmwood rooter|four seasons plumbing inc|goodman plumbing", JSON.stringify([names, r.error]));
    const el = cand(ctx).find((x) => /elmwood/i.test(x.name)), four = cand(ctx).find((x) => /four/i.test(x.name));
    check("a link on a domain that carries the name is its own site and is not asked again", el?.domain === "elmwoodrooter.example" && !s.asked.some((q) => /elmwood/i.test(q)), JSON.stringify([el, s.asked]));
    check("no own site found: domain null, still in the file, the directory link as evidence, marked web search and the date", four && four.domain === null && /no own site found/.test(four.note) && /web search, 2026-12-23/.test(four.note) && four.evidenceUrl === SEVEN[1].url && four.platform === "web", JSON.stringify(four));
    check("the second ask is the name and the town", s.asked.length === 4 && s.asked.some((q) => /^four seasons plumbing inc Quillford NC$/i.test(q)), JSON.stringify(s.asked));
    const rec = J(path.join(ctx.rdir, "web-rivals.json"));
    check("which directory names which rival is kept", rec?.directories?.some((d) => d.directory === "angi.com" && /four seasons/i.test(d.rival)) && rec.directories.some((d) => d.directory === "houzz.co.uk"), JSON.stringify(rec?.directories)); }

  { const ctx = fixture("svc", [L("Drain Plumbing Unit Install", "https://www.homeadvisor.com/tloc/Quillford-NC/Drain-Plumbing-Unit-Install"), L("www.thumbtack.com", "https://www.thumbtack.com/nc/quillford/plumbing/scenic-brook-plumbing-co/service/42212898"), L("Find top-rated Pros in your area", "https://angi.com/companylist/us/nc/quillford/french%27s-plumbing-works-reviews-462087.htm")]), s = stand(); await go(ctx, s);
    const names = cand(ctx).map((x) => x.name.toLowerCase()).sort().join("|");
    check("a directory's page of one service is no name; a thumbtack business page and a name with an apostrophe are", names === "french's plumbing works|scenic brook plumbing co", names);
    const sent = R.buildPrompt("p", BIZ, null, [], [], R.webNames?.(ctx.pewp) || []);
    check("the rivals step is given the names the directories hold", /"directoryNames"/.test(sent) && /scenic brook plumbing co/i.test(sent) && !/directoryNames/.test(R.buildPrompt("p", BIZ, null, [], [])), sent.slice(0, 300)); }

  { const ctx = fixture("where", [L("drain cleaning", "https://www.angi.com/drain-cleaning"), L("Harbor Plumbing LLC", "https://angi.com/companylist/us/nc/otherton/harbor-plumbing-llc-reviews-1.htm"), L("Mesa Plumbing Co", "https://mapquest.com/us/georgia/mesa-plumbing-co-356462754"), L("Alders Plumbing", "https://angi.com/companylist/us/nc/quillford/alders-plumbing-reviews-3.htm"), L("Birch Plumbing LLC", "https://angi.com/companylist/us/nc/quillford/birch-plumbing-llc-reviews-2.htm")], { biz: { ...BIZ, name: "Alder", domain: "aldersplumbing.example" } }), s = stand((q) => (/birch/i.test(q) ? [L("Birch Plumbing | Quillford, NC", "https://birchplumbing.example/")] : [])); await go(ctx, s);
    const rows = cand(ctx);
    check("a service page, a firm of another town or state and the client under a longer name are no rivals", rows.map((x) => x.name).join("|") === "Birch Plumbing LLC", JSON.stringify(rows));
    check("a rival with its own site is proven by that site, not by the directory page", rows[0]?.evidenceUrl === "https://birchplumbing.example/", JSON.stringify(rows[0])); }

  { const ctx = fixture("notown", [L("what creosote", "https://www.angi.com/articles/what-creosote.htm"), L("whats price chimney sweep chicago", "https://www.yelp.com/biz/whats-price-chimney-sweep-chicago"), L("Birch Plumbing LLC", "https://angi.com/companylist/us/il/chicago/birch-plumbing-llc-reviews-2.htm")], { requested: null }), s = stand(), r = await go(ctx, s);
    check("a search that names no town gives no name from a directory (Rock City, 23 article titles)", !r.error && cand(ctx).length === 0 && s.asked.length === 0, JSON.stringify([r.error, cand(ctx).map((x) => x.name)])); }

  { const trade = (label, queries, links, biz) => { const c = fixture(label, links, { biz }); fs.rmSync(path.join(c.pewp, "captures"), { recursive: true }); queries.forEach((query, i) => W(path.join(c.pewp, "captures", "web", i + ".json"), { query, engine: "web", capturedAt: "2026-12-23T09:00:00Z", location: { requested: "Quillford, NC" }, organic: i ? [] : links })); return c; };
    const page = (n) => L(n, "https://angi.com/companylist/us/nc/quillford/" + n.toLowerCase().replace(/[^a-z]+/g, "-") + "-reviews-7.htm"), firms = [page("Daher Cleaning Service"), page("Birch Chimney LLC")];
    const a = trade("tr1", ["chimney cleaning quillford nc", "chimney repair quillford nc", "chimney sweep quillford nc", "fireplace repair quillford nc"], firms), b = trade("tr2", ["house cleaning quillford nc", "office cleaning quillford nc", "cleaning company quillford nc"], firms);
    await go(a, stand()); await go(b, stand());
    check("the name or its listing must hold the trade: a cleaner is no chimney firm, and is one for a cleaner", cand(a).map((x) => x.name).join() === "Birch Chimney LLC" && cand(b).map((x) => x.name).join() === "Daher Cleaning Service", JSON.stringify([cand(a), cand(b)].map((x) => x.map((y) => y.name))));
    const o = trade("tr3", ["chimney sweep quillford nc"], [L("Harbor Appliance", "https://harborappliance.example/"), L("Mesa Hearth | Chimney sweeps", "https://mesahearth.example/")]); await go(o, stand());
    check("the same for a firm's own site: its title or address says the trade", cand(o).map((x) => x.name).join() === "Mesa Hearth", JSON.stringify(cand(o).map((x) => x.name))); }

  { // Rock City, 23 December: the strongest rival, its own site in 7 of 16 town searches, was left out because its address holds no trade word
    const queries = ["chimney sweep quillford nc", "chimney repair quillford nc", "chimney inspection quillford nc"], SOOT = L("Sootking Chimney Sweep Quillford NC", "https://www.sootking.example/?p=9797"), biz = { name: "Alder Chimney", domain: "alderchimney.example" };
    const c = fixture("soot", [], { biz }), put = (i, query, requested, organic) => W(path.join(c.pewp, "captures", "web", (i ? i : "q") + ".json"), { query, engine: "web", capturedAt: "2026-12-23T09:00:00Z", location: { requested }, organic });
    put(0, queries[0], "Quillford, NC", [SOOT, L("Select Page", "https://sootking.example/?p=2"), L("business.google.com", "https://business.google.com/v/alder-chimney-llc/015/39/_"), L("Alder Chimney", "https://angi.com/companylist/us/nc/quillford/alder-chimney-reviews-4.htm")]);
    put(1, queries[1], "Quillford, NC", [L("Select Page", "https://sootking.example/?p=3"), L("business.google.com", "https://business.google.com/v/alder-chimney-llc/015/39/_")]);
    put(2, queries[2], "Quillford, NC", [L("chimney inspection", "https://www.angi.com/companylist/us/nc/quillford/chimney-inspection.htm")]);
    put(3, "what is creosote", null, [L("What is creosote", "https://articles.example/creosote")]);
    const s = stand(), r = await go(c, s), soot = cand(c).find((x) => /sootking/i.test(x.name));
    check("a firm's own site counts when its title says name, trade and town, though its address says no trade", soot?.name === "Sootking Chimney Sweep" && soot.domain === "sootking.example" && s.asked.length === 0, JSON.stringify([cand(c), s.asked]));
    const w = J(path.join(c.rdir, "web-rivals.json"))?.showing;
    { const n = fixture("named", [], { biz }), page = L("quill river chimney fireplace co", "https://www.thumbtack.com/nc/quillford/chimney/quill-river-chimney-fireplace-co/service/42212898"), at = (i, organic) => W(path.join(n.pewp, "captures", "web", (i ? i : "q") + ".json"), { query: queries[i], engine: "web", capturedAt: "2026-12-23T09:00:00Z", location: { requested: "Quillford, NC" }, organic });
      at(0, [page]); at(1, [L("www.thumbtack.com", page.url)]); at(2, [SOOT]); await go(n, stand());
      const sh = J(path.join(n.rdir, "web-rivals.json"))?.showing;
      check("a firm only directories name is counted over their pages too, and its name has capitals", JSON.stringify(sh?.named) === JSON.stringify([{ name: "Quill River Chimney Fireplace Co", directories: ["thumbtack.com"], searches: 2 }]) && sh.firms.length === 1, JSON.stringify(sh)); }
    check("who comes up is counted: searches, town searches, own site, listing, each firm's own site; directories apart", JSON.stringify(w && [w.searches, w.townSearches, w.ownSite, w.listing, w.googleListing, w.firms.map(({ townPage, ...f }) => f), w.directoriesOnly]) === JSON.stringify([4, 3, 0, 2, 2, [{ name: "Sootking Chimney Sweep", domain: "sootking.example", searches: 2 }], 1]) && r.showing?.source === "Claude's web search" && /Quillford/i.test(w.firms[0].townPage?.title || ""), JSON.stringify(w));
    const h = fixture("hotel", [L("Four Seasons Hotel Quillford NC", "https://fourseasons.example/quillford"), L("Four Seasons Plumbing", "https://angi.com/companylist/us/nc/quillford/four-seasons-plumbing-reviews-1.htm")]); await go(h, stand());
    check("a namesake of another trade stays out", cand(h).length === 1 && cand(h)[0].domain === null, JSON.stringify(cand(h))); }

  { // Rock City, 23 December: "Chattanooga Chimney & Fireplace" was given an online shop's site, whose address holds only the trade
    const c = fixture("shop", [], { biz: { name: "Alder Chimney", domain: "alderchimney.example" } }), qs = ["fireplace repair quillford nc", "chimney sweep quillford nc", "wood stove quillford nc"];
    qs.forEach((query, i) => W(path.join(c.pewp, "captures", "web", (i ? i : "q") + ".json"), { query, engine: "web", capturedAt: "2026-12-23T09:00:00Z", location: { requested: "Quillford, NC" }, organic: [L("Quillford Chimney & Fireplace", "https://mapquest.com/us/north-carolina/quillford-chimney-fireplace-388372088"), L("Shop wood stoves", "https://www.efireplacestore.example/stoves"), L("Shop", "https://www.echimneyshop.example/")] }));
    await go(c, stand(() => [L("Fireplace store, ships to Quillford NC", "https://www.efireplacestore.example/")]));
    const sh = J(path.join(c.rdir, "web-rivals.json"))?.showing;
    check("a site whose address holds only trade words is never a firm's own", cand(c).length === 1 && cand(c)[0].domain === null && sh.firms.length === 0 && sh.named[0]?.searches === 3, JSON.stringify([cand(c), sh])); }

  { const c = fixture("mirror", [], { biz: { name: "Alder Chimney", domain: "alderchimney.example" } });
    [["chimney sweep quillford nc", L("Quillford Chimney & Fireplace", "https://startpage.mapquest.com/us/north-carolina/quillford-chimney-fireplace-388372088")], ["chimney repair quillford nc", L("quillford chimney fireplace 388372088", "https://phoenix-0af34b1.aws.mapquest.com/us/north-carolina/quillford-chimney-fireplace-388372088")]].forEach(([query, link], i) => W(path.join(c.pewp, "captures", "web", (i ? i : "q") + ".json"), { query, engine: "web", capturedAt: "2026-12-23T09:00:00Z", location: { requested: "Quillford, NC" }, organic: [link] }));
    await go(c, stand()); const nm = J(path.join(c.rdir, "web-rivals.json"))?.showing.named;
    check("a listing number at the end of a title is no part of the name, and a directory's mirror is that directory", JSON.stringify(nm?.map((x) => [x.name, x.directories, x.searches])) === JSON.stringify([["Quillford Chimney & Fireplace", ["mapquest.com"], 2]]), JSON.stringify(nm)); }

  { // omnikom.io, 23 December: a business that sells everywhere had no "who comes up", because only searches with a town were counted
    const c = fixture("nation", [], { biz: { name: "Alder Leads", domain: "alderleads.example" }, requested: null }), put = (i, hosts) => W(path.join(c.pewp, "captures", "web", (i ? i : "q") + ".json"), { query: "lead calling service " + i, engine: "web", capturedAt: "2026-12-23T09:00:00Z", location: { requested: "United States" }, organic: hosts.map((h) => L(h, "https://" + h + "/x")) });
    put(0, ["callhouse.example", "www.callhouse.example", "yelp.com", "one.example"]); put(1, ["callhouse.example", "alderleads.example"]); put(2, ["callhouse.example", "reddit.com", "google.com"]);
    W(path.join(c.pewp, "approved", "competitors.json"), { rows: [{ name: "Call House", domain: "callhouse.example" }, { name: "Zed", domain: "www.zed.example" }, { name: "No site", domain: null }] });
    await go(c, stand()); const w = J(path.join(c.rdir, "web-rivals.json"))?.showing;
    check("no town: every site that is no directory is counted over all searches, once per search, the client apart", JSON.stringify(w?.sites) === JSON.stringify([{ domain: "callhouse.example", searches: 3 }, { domain: "one.example", searches: 1 }]) && w.ownSite === 1, JSON.stringify(w));
    check("an approved rival has its number, also 0; a site in 3 or more that nobody approved is to be judged", JSON.stringify(V.rivalsShowing?.(w, [{ name: "Call House", domain: "callhouse.example" }, { name: "Zed", domain: "www.zed.example" }, { name: "No site", domain: null }])) === JSON.stringify({ rivals: [{ name: "Call House", domain: "callhouse.example", searches: 3 }, { name: "Zed", domain: "www.zed.example", searches: 0 }], toJudge: [] }) && V.rivalsShowing?.(w, []).toJudge[0]?.domain === "callhouse.example" && w.approved?.rivals.length === 2, JSON.stringify(w)); }


  { // HEAD, 23 December: a firm whose own site comes up in 3 searches or more is a candidate; the list is ordered by that number, a rival in no search goes to the end
    const c = fixture("rule", [], { biz: { name: "Alder Leads", domain: "alderleads.example" }, requested: null }), put = (i, links) => W(path.join(c.pewp, "captures", "web", (i ? i : "q") + ".json"), { query: "lead calling " + i, engine: "web", capturedAt: "2026-12-23T09:00:00Z", location: { requested: "United States" }, organic: links.map(([t, h]) => L(t, "https://" + h + "/x")) });
    put(0, [["Call House | outbound calls", "callhouse.example"], ["Old Geeks", "old.geeks.example"], ["Geeks", "geeks.example"]]); put(1, [["Contact Us", "callhouse.example"], ["Geeks", "geeks.example"]]); put(2, [["Contact Us", "callhouse.example"]]);
    await go(c, stand()); const web = J(path.join(c.rdir, "web-rivals.json"));
    check("a site's own subdomain is the same site, once per search; a site in 3 or more stands in often, with its titles", web.showing.sites.find((x) => x.domain === "geeks.example")?.searches === 2 && JSON.stringify(web.showing.often) === JSON.stringify([{ domain: "callhouse.example", searches: 3, titles: ["Contact Us", "Call House | outbound calls"] }]), JSON.stringify(web.showing));
    const sent = R.buildPrompt("p", BIZ, null, [], [], [], web.showing.often);
    check("the rivals session is asked to judge each of them", /"oftenShown"/.test(sent) && /callhouse\.example/.test(sent) && /oftenShown/.test(fs.readFileSync(path.join(skill, "playbooks", "rivals.md"), "utf8")), sent.slice(0, 200));
    const rows = R.bySearches?.([claudeRow("Zed", "zed.example"), claudeRow("Geeks", "www.geeks.example"), claudeRow("Call House", "callhouse.example")], web);
    check("each candidate carries its number, most first, 0 last; with no count on file nothing changes", JSON.stringify(rows?.map((x) => [x.name, x.searches, x.searchesOf])) === JSON.stringify([["Call House", 3, 3], ["Geeks", 2, 3], ["Zed", 0, 3]]) && JSON.stringify(R.bySearches?.([claudeRow("Zed", "zed.example")], null)) === JSON.stringify([claudeRow("Zed", "zed.example")]), JSON.stringify(rows)); }

  { // HEAD, 23 December: a rival is a firm the same buyer would pay INSTEAD to get the same result: bought leads yes; a photo firm, a website maker, a CRM no
    const a = R.parseAnswer(JSON.stringify({ rows: [{ ...claudeRow("Call House", "callhouse.example"), sells: "booked appointments", paidInstead: "yes" }, { ...claudeRow("Photo Works", "photo.example"), sells: "property photos", paidInstead: "no" }, { ...claudeRow("Big List", "biglist.example"), kind: "marketplace", sells: "leads", paidInstead: "no" }, claudeRow("Old Answer", "old.example")] }), BIZ);
    check("a firm nobody would pay instead is left out by name, with what it sells; a marketplace stays for its own list", a.rows?.map((x) => x.name).join() === "Call House,Big List,Old Answer" && a.left[0]?.name === "Photo Works" && /sells property photos: no buyer would pay it instead for the same result/.test(a.left[0].why), JSON.stringify(a));
    const n = D.normaliseCandidate(R.bySearches(a.rows, { showing: { searches: 4, sites: [], named: [] } })[0]).row;
    check("the row says what the firm sells, up to the list that is signed", a.rows?.[0].sells === "booked appointments" && n.sells === "booked appointments" && !("sells" in D.normaliseCandidate(a.rows[2]).row), JSON.stringify([a.rows?.[0], n])); }

  { const words = ["Birch", "Cedar", "Dogwood", "Elm", "Fir", "Ginkgo", "Hazel", "Ivy", "Juniper", "Larch"];
    const ctx = fixture("b", words.map((w) => L(w + " Plumbing LLC", "https://angi.com/companylist/us/nc/quillford/" + w.toLowerCase() + "-plumbing-llc-reviews-1.htm"))), s = stand(), r = await go(ctx, s);
    check("at most 8 second asks: the ninth name is not asked and not said to have no site", s.asked.length === 8 && !s.asked.some((q) => /^(juniper|larch)/i.test(q)) && cand(ctx).length === 8 && r.leftOut?.length === 2, JSON.stringify([s.asked.length, r.leftOut, r.error])); }

  { const ctx = fixture("c", [SEVEN[1]], { used: 58 }), s = stand(), ctx2 = fixture("c2", words3(), { used: 58 }), s2 = stand(); await go(ctx, s); await go(ctx2, s2);
    check("inside the 60 of the run: 58 already asked leaves 2", s.asked.length === 1 && s2.asked.length === 2, JSON.stringify([s.asked, s2.asked])); }

  { const ctx = fixture("d", [SEVEN[1]]), s = stand(() => [L("Four Seasons Plumbing - Springfield, MO", "https://fourseasonsplumbing.example/springfield-mo"), L("Four Seasons Hotel Quillford NC", "https://fourseasons.example/quillford")]); await go(ctx, s);
    check("a namesake of another town is not taken, nor a domain that lacks the trade word", cand(ctx)[0]?.domain === null, JSON.stringify(cand(ctx)));
    const ctx2 = fixture("d2", [SEVEN[1]]), s2 = stand(() => [L("Four seasons plumbing - Angi", "https://angi.com/x-quillford"), L("Four Seasons Plumbing | Quillford, NC", "https://www.fourseasonsplumb.example/")]); await go(ctx2, s2);
    check("the town's own site is taken on the second ask, never the directory", cand(ctx2)[0]?.domain === "fourseasonsplumb.example", JSON.stringify(cand(ctx2))); }

  { const ctx = fixture("e", SEVEN, { biz: null }), s = stand(), r = await go(ctx, s);
    check("no approved business.json: no name is taken, and it says so", s.asked.length === 0 && r.rows.length === 0 && /business/.test(r.why || "") && !fs.existsSync(path.join(ctx.rdir, "competitors-candidates.json")), JSON.stringify([r.why, r.error]));
    const old = fixture("e2", SEVEN, { capturedAt: "2026-10-01T09:00:00Z" }), s2 = stand(), r2 = await go(old, s2);
    check("a web capture over 60 days gives no name", s2.asked.length === 0 && r2.rows.length === 0, JSON.stringify(r2)); }

  // ---- one list with the rivals step's
  { const ctx = fixture("f", SEVEN);
    W(path.join(ctx.rdir, "competitors-candidates.json"), { by: "claude", model: "m", rows: [claudeRow("Goodman Plumbing LLC", "goodman.example"), claudeRow("Zed Drains", "zed.example")] });
    await go(ctx, stand()); await go(ctx, stand());
    const rows = cand(ctx), good = rows.filter((x) => /goodman/i.test(x.name));
    check("the rivals step's rows stay; a rival named by both stands once, also after a second run", rows.length === 5 && good.length === 1 && good[0].domain === "goodman.example" && good[0].note.split("also named by web search").length === 2 && J(path.join(ctx.rdir, "competitors-candidates.json")).by === "claude", JSON.stringify(rows.map((x) => x.name + " " + x.domain + " " + x.note)));
    const stub = path.join(tmp, "stub.cjs"), answer = JSON.stringify({ rows: [claudeRow("Birch Plumbing", "birchplumbing.example"), claudeRow("Zed Drains", "zed.example")] });
    fs.writeFileSync(stub, 'process.stdin.resume(); process.stdin.on("end", () => process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: process.env.STUB_RESULT })));\n');
    const st = await R.runClaudeStep({ mark: { playbook: "playbooks/rivals.md", modelKey: "rivals" }, skillDir: skill, pewp: ctx.pewp, env: { ...process.env, PEWP_CLAUDE_CMD: stub, STUB_RESULT: answer }, timeoutMs: 30000 });
    const after = cand(ctx), birch = after.filter((x) => /birch/i.test(x.name));
    check("the rivals step, run later, keeps the web search's rivals and lists one named by both once", st.state === "RUN" && birch.length === 1 && birch[0].domain === "birchplumbing.example" && after.some((x) => /cedar drain/i.test(x.name)) && after.some((x) => /four seasons/i.test(x.name)) && after.length === 5, JSON.stringify([st.line, after.map((x) => x.name)])); }

  { const ctx = fixture("g", [SEVEN[1], OWN]); await go(ctx, stand());
    const r = D.run(ctx, {});
    check("competitors-discover: a rival with no site is listed apart with its name, never dropped, and the rows stay approvable", r.doc.noSite?.length === 1 && /four seasons/i.test(r.doc.noSite[0].name) && r.doc.rows.length === 1 && r.doc.rows[0].domain === "elmwoodrooter.example" && !r.doc.dropped.length && /no own site found[^]*four seasons/i.test(fs.readFileSync(r.files[1], "utf8")), JSON.stringify(r.doc)); }

  { const cwd = path.join(tmp, "bare"); fs.mkdirSync(cwd, { recursive: true });
    const p = spawnSync(process.execPath, [path.join(here, "web-rivals.mjs"), "https://bare.example", "--cwd", cwd], { encoding: "utf8", timeout: 60000 }), last = String(p.stdout).trim().split("\n").pop();
    check("on a bare folder the command is BLOCKED (exit 3) and says what unblocks it", p.status === 3 && /^BLOCKED: [^|]+ \| unblocks: /.test(last), p.status + " " + last + " " + p.stderr); }

  { const LP = await imp("lib-pipeline.mjs"), f = fixture("adopt", SEVEN), rv = J(path.join(skill, "pipeline.json")).steps.find((x) => x.id === "rivals"); await go(f, stand());
    const a = LP.adoptStep(rv, { vars: { pewp: f.pewp } });
    check("the names alone never count as the rivals step done; it runs after them", cand(f).length > 0 && !a.ok && rv.after.includes("web-rivals"), JSON.stringify([a.ok, a.rule, rv.after])); }

  { const man = J(path.join(skill, "pipeline.json")), ids = man.steps.map((s) => s.id), s = man.steps.find((x) => x.id === "web-rivals");
    check("one step web-rivals, after web-read, no person", s && s.script === "scripts/web-rivals.mjs" && s.dependsOn.includes("web-read") && s.needsPerson === false && ids.indexOf("web-rivals") === ids.indexOf("web-read") + 1, JSON.stringify(s)); }
} catch (e) { check("the test ran to its end", false, e.stack); }
finally { rmTmp(tmp); }
const bad = results.filter((r) => !r.ok).length;
console.log(bad ? "FAIL " + bad + " of " + results.length : "OK " + results.length + " checks");
process.exit(bad ? 1 : 0);
function words3() { return ["Birch", "Cedar", "Fir"].map((w) => L(w + " Plumbing LLC", "https://angi.com/companylist/us/nc/quillford/" + w.toLowerCase() + "-plumbing-llc-reviews-1.htm")); }