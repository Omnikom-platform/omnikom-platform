#!/usr/bin/env node
// test-program-lines.mjs: the lines the program says itself on page 1 (lib-program-lines.mjs), from the counts. Invented businesses; every number is counted again from the links.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, W, J, mkTmp, rmTmp, checker } from "./lib-test-kit.mjs";

if (process.argv.includes("--help")) { console.log("Usage: node test-program-lines.mjs [--no-mutants] [--mutant NAME] [--json]"); process.exit(0); }
const here = path.dirname(fileURLToPath(import.meta.url));

const L = (title, url) => ({ title, url });
const A = { name: "Alder Plumbing", domain: "alderplumbing.example", kind: "plumbing company", locations: [{ name: "Quillford, NC", serviceArea: ["Quillford, NC"] }] };
const B = { name: "Marlow Tax Advisers", domain: "marlowtax.example", kind: "tax adviser", locations: [] };
const GOOGLE = L("Alder Plumbing", "https://business.google.com/v/alder-plumbing/015/39/_");
const YELP = L("Alder Plumbing - Quillford", "https://www.yelp.com/biz/alder-plumbing-quillford");
const BIRCH = L("Birch Plumbing LLC | Quillford", "https://www.birchplumbing.example/");
const OTHER = L("How to stop a drip", "https://www.homeadvice.example/drips");
const MARLOW = L("Marlow Tax Advisers", "https://www.marlowtax.example/");
// town searches first, then two that name no town
const A_SEARCHES = [[GOOGLE, BIRCH], [GOOGLE, OTHER], [GOOGLE, BIRCH], [OTHER], [YELP]];
const A_FAR = [[OTHER], [OTHER, GOOGLE]];
const B_SEARCHES = [[MARLOW], [OTHER], [OTHER, MARLOW], [OTHER], [OTHER], [OTHER]];
const FIRMS = [{ name: "Birch Plumbing", domain: "birchplumbing.example" }];
// firms with no own site: known only through their page on a directory
const CEDAR = L("Cedar Drain Co - Quillford", "https://www.yelp.com/biz/cedar-drain-co-quillford"), ELM = L("Elm Rooter", "https://www.yelp.com/biz/elm-rooter-quillford");
const DIR_SEARCHES = [[GOOGLE, BIRCH, CEDAR], [CEDAR, ELM], [GOOGLE, BIRCH, CEDAR], [OTHER], [YELP]];
const directoryOnly = (searches) => [["Cedar Drain Co", CEDAR], ["Elm Rooter", ELM]].map(([name, link]) => ({ name, directories: ["yelp.com"], searches: searches.filter((links) => links.includes(link)).length })).filter((f) => f.searches).sort((a, b) => b.searches - a.searches);

export async function scenarios(dir) {
  const results = [], check = checker(results);
  const imp = async (f) => { try { return await import(pathToFileURL(path.join(dir, f)).href); } catch (e) { return { importError: String(e).slice(0, 300) }; } };
  const M = await imp("lib-program-lines.mjs"), V = await imp("web-rivals.mjs"), G = await imp("client-copy-gates.mjs");
  if (M.importError) { check("lib-program-lines.mjs loads", false, M.importError); return results; }
  const tmp = mkTmp("programlines");
  const captures = (town, far) => [...town.map((organic) => ({ query: "q", capturedAt: "2026-12-23T09:00:00Z", location: { requested: "Quillford, NC" }, organic })),
    ...far.map((organic) => ({ query: "q", capturedAt: "2026-12-23T09:00:00Z", location: { requested: "United States" }, organic }))];
  function fixture(label, { biz = A, town = A_SEARCHES, far = A_FAR, firms = FIRMS, signed = [], showing, nap, stations, files = {} } = {}) {
    const pewp = path.join(tmp, label, ".pewp");
    W(path.join(pewp, "approved", "business.json"), biz);
    W(path.join(pewp, "approved", "competitors.json"), { rows: signed });
    const s = showing === undefined ? { ...V.showingOf(captures(town, far), biz, firms), named: directoryOnly(town) } : showing;
    W(path.join(pewp, "research", "web-rivals.json"), { step: "web-rivals", ...(s ? { showing: s } : {}) });
    for (const [day, addresses] of Object.entries(nap || {})) W(path.join(pewp, "local", day, "nap.json"), { status: "ok", site: { pages: 6, pagesWithAddress: 2, pagesWithPhone: 6, addresses } });
    for (const [f, doc] of Object.entries(files)) W(path.join(pewp, f), doc);
    return { pewp, profile: { stations: stations || [] } };
  }
  const run = (f) => M.programLines(f);
  const text = (list) => (list || []).map((x) => x.text).join(" | ");
  const at = (doc, p) => p.split(/[.[\]]+/).filter(Boolean).reduce((x, k) => x?.[k], doc);
  // every value a line names stands in its file at its path, and every number of the line is one of them
  const proven = (f, list) => (list || []).every((line) => line.values.length && line.values.every((v) => JSON.stringify(at(J(path.join(f.pewp, v.file)), v.path)) === JSON.stringify(v.value)));
  const host = (l) => new URL(l.url).hostname.replace(/^www\./, "");
  const n = (lists, test) => lists.filter((links) => links.some(test)).length;
  try {
    { const f = fixture("a", { signed: FIRMS }), out = run(f), t = text(out.whoComesUp);
      const all = [...A_SEARCHES, ...A_FAR], own = n(all, (l) => host(l) === A.domain), google = n(A_SEARCHES, (l) => host(l).endsWith("google.com")), birch = n(A_SEARCHES, (l) => host(l) === "birchplumbing.example");
      check("a town trade: the searches, the trade and the day", own === 0 && t.startsWith("We ran " + all.length + " web searches for plumbing work on 23 December."), t);
      check("a town trade: the own website came up in none", /Your own website came up in none of them\./.test(t), t);
      check("a town trade: the listing and the signed rival, counted from the links, with the town", t.includes("Your Google listing came up in " + google + " of the " + A_SEARCHES.length + " that named Quillford, and Birch Plumbing's own website in " + birch + "."), google + " " + birch + " " + t);
      check("every value of every line stands in its file", proven(f, out.whoComesUp), JSON.stringify(out.whoComesUp));
      check("never on Google, never a place or rank, never cannot find", !/on google|rank|position|\bplace\b|first page|cannot find|can't find/i.test(t), t);
      check("no line holds a word in capitals, a file name or a status word", out.whoComesUp.every((x) => !G.gapWord(x.text)), t); }

    { const out = run(fixture("unsigned", { signed: [{ name: "Cedar Drain", domain: "cedar.example" }] })), t = text(out.whoComesUp);
      check("a firm whose own site comes up is named, signed or not", t.includes("and Birch Plumbing's own website in 2."), t); }

    { const signed = [...FIRMS, { name: "Cedar Drain Co" }], f = fixture("directory", { town: DIR_SEARCHES, signed }), out = run(f), t = text(out.whoComesUp);
      const cedar = n(DIR_SEARCHES, (l) => l.url === CEDAR.url);
      check("a signed firm with no own site is named with its count, through a directory page", t.endsWith("and Birch Plumbing's own website in 2. | Cedar Drain Co came up in " + cedar + " of the " + DIR_SEARCHES.length + ", through a directory page."), cedar + " " + t);
      check("two firms at most, and the values stand in their files", !/Elm Rooter/.test(t) && proven(f, out.whoComesUp) && !/on google|compare|more than|than you/i.test(t), t);
      const u = text(run(fixture("directory-unsigned", { town: DIR_SEARCHES })).whoComesUp);
      check("an unsigned firm with no own site is not named either", u.endsWith("A second firm came up in 3 of the 5, through a directory page.") && !/Cedar|Elm/.test(u) && u.includes("Birch Plumbing"), u);
      const alone = text(run(fixture("directory-alone", { town: [[CEDAR], [OTHER]], far: [], firms: [], signed })).whoComesUp);
      check("a directory firm alone: the searches and the town are said with it", alone.endsWith("Cedar Drain Co came up in 1 of the 2 searches that named Quillford, through a directory page."), alone); }

    { const t = text(run(fixture("nofirm", { firms: [] })).whoComesUp);
      check("no firm with an own site: that half is left out", t.endsWith("Your Google listing came up in 3 of the 5 that named Quillford."), t); }

    { const t = text(run(fixture("dirlisting", { town: [[YELP], [OTHER]], far: [], firms: [] })).whoComesUp);
      check("a listing that is not Google's is not called Google's", t.endsWith("A listing of your business came up in 1 of the 2 that named Quillford.") && !/Google/.test(t), t); }

    { const t = text(run(fixture("nolisting", { town: [[BIRCH], [OTHER]], far: [], signed: FIRMS })).whoComesUp);
      check("no listing came up: the rival is still counted and no 0 is printed", t.endsWith("Of the 2 searches that named Quillford, Birch Plumbing's own website came up in 1.") && !/\b0\b/.test(t), t); }

    { const biz = { ...A, locations: [{ name: "Quillford, NC", serviceArea: ["Quillford, NC", "Elm Fork, NC"] }] }, t = text(run(fixture("towns", { biz, signed: FIRMS })).whoComesUp);
      check("two towns: no single town is named", t.includes("of the 5 that named a town you serve") && !/named Quillford/.test(t), t); }

    { const f = fixture("b", { biz: B, town: [], far: B_SEARCHES, firms: [] }), out = run(f), t = text(out.whoComesUp);
      const own = n(B_SEARCHES, (l) => host(l) === B.domain);
      check("a trade with no town: one plain sentence with the own count", t === "Your own website came up in " + own + " of the " + B_SEARCHES.length + " web searches we ran on 23 December.", t);
      check("the no-town values stand in their files", proven(f, out.whoComesUp), JSON.stringify(out.whoComesUp)); }

    { const t = text(run(fixture("allown", { biz: B, town: [], far: [[MARLOW], [MARLOW]], firms: [] })).whoComesUp);
      check("the own website in all of them", t === "Your own website came up in all 2 web searches we ran on 23 December.", t); }

    { const showing = { source: "Claude's web search", date: "2026-12-23", searches: 20, townSearches: 0, ownSite: 0, firms: [], named: [] };
      const signed = [{ name: "Quiet Books", domain: "quietbooks.example", searches: 0, searchesOf: 20 }, { name: "Ledger Lane", domain: "ledgerlane.example", searches: 5, searchesOf: 20 }];
      const f = fixture("country", { biz: B, showing, signed }), out = run(f), t = text(out.whoComesUp);
      check("no town: the first signed rival that comes up stands beside the own count, with its own total", t === "Your own website came up in none of the 20 web searches we ran on 23 December; Ledger Lane came up in 5 of the 20." && proven(f, out.whoComesUp), t);
      const q = text(run(fixture("country-quiet", { biz: B, showing, signed: [signed[0]] })).whoComesUp);
      check("no town, no signed rival came up: the own count alone", q === "Your own website came up in none of the 20 web searches we ran on 23 December.", q);
      check("a US business gets the month first", text(run(fixture("country-us", { biz: { ...B, market: { country: "US" } }, showing })).whoComesUp).includes("we ran on December 23."), ""); }

    // ---- summary: the facts for page 1, by code; each row with 0, few and many
    const BING = { national: [], notOnPages: [{ words: "fixed fee", pagesRead: 9 }, { words: "payroll run", pagesRead: 9 }], missingWords: [] };
    const TYPEDROWS = [{ word: "audit", query: "tax audit help", impressions: 812, impressionsWithTheWord: 900, engine: "Bing", area: "the United States", days: 90, pagesRead: 9 }, { word: "sweep", query: "chimney sweeps near me", impressions: 12640, impressionsWithTheWord: 13100, engine: "Bing", area: "the United States", days: 90, shareOfImpressions: 0.51, pagesRead: 9 }];
    const AUTH = { fetchedAt: "2026-12-23T01:00:00Z", release: "cc-main-2026-aug-sep-oct", target: B.domain, scan: { linesRead: 1 }, results: [{ domain: B.domain, inGraph: false }, { domain: "a.example", role: "competitor", inGraph: true, linkingDomains: 207 }, { domain: "b.example", role: "competitor", inGraph: true, linkingDomains: 730 }, { domain: "c.example", role: "competitor", inGraph: false }] };
    const PLAN = { business: { services: [{ id: "s1", name: "payroll" }, { id: "s2", name: "bookkeeping" }, { id: "s3", name: "tax returns" }] }, pages: [{ kept: true, kind: "home", service: "s1" }, { kept: true, kind: "service", service: "s3" }, { kept: false, kind: "service", service: "s1" }, { kept: false, kind: "service", service: "s2" }, { kept: false, kind: "city-landing", service: "s3" }, { kept: false, kind: "pricing", service: null }] };
    const rep = (facts) => ({ questions: [{ n: 1, facts }] }), fact = (value, of, source = "rendered pages") => ({ value, ...(of ? { of } : {}), source });
    const REPORT = rep({ pagesWithoutDescription: fact(4, 9), pagesWithoutStructuredData: fact(9, 9), lcpMedianMs: fact(3916, null, "9 pages, real Chrome"), tbtMedianMs: fact(100) });
    const NAP = { "2026-12-23": [{ said: "12 Mill Road", pages: ["/"] }, { said: "12 N Mill Road", pages: ["/contact/"] }] };
    const psi = (ms, url = "https://marlowtax.example", strategy = "mobile") => ({ "psi/2026-12-23.json": { pages: [{ url: url + "/pricing", strategy, lcpMs: 9000 }, { url, strategy: "desktop", lcpMs: 8000 }, { url, strategy, lcpMs: ms }] } });
    const summed = (label, files, extra = {}) => { const f = fixture(label, { biz: B, town: [], far: B_SEARCHES, firms: [], files, ...extra }); return { f, list: run(f).summary }; };
    { const { f, list } = summed("sum-all", { "authority.json": AUTH, "research/bing.json": BING, "plan/site.json": PLAN, "report.json": REPORT }, { nap: NAP });
      check("three facts at most, in the fixed order: who comes up, the links, then what is left; words with no count are not said at all", text(list) === "Your own website came up in 2 of the 6 web searches we ran on 23 December. | Your site is not in the public link data of August to October 2026; the 2 firms we looked up have between 207 and 730. | Payroll and bookkeeping have no page of their own on your website." && proven(f, list), text(list)); }
    { const rare = { missingWords: [], notOnPages: [{ words: "tax", impressions: 40, engine: "Bing", area: "the United States", days: 90, pagesRead: 14 }, { words: "tax audit", impressions: 70, engine: "Bing", area: "the United States", days: 90, pagesRead: 14 }] }, often = { missingWords: [], notOnPages: [rare.notOnPages[0], { ...rare.notOnPages[1], impressions: 500 }] };
      const heads = (n, b) => summed(n, { "authority.json": AUTH, "research/bing.json": b }).list.map((x) => x.headline), few = summed("sum-rare", { "authority.json": AUTH, "research/bing.json": rare }).list[2];
      check("words typed under 500 times stand behind who comes up and the links, and the proof is the number of his pages; at 500 they lead with the count", heads("o1", rare)[2] === 'Your website never says "tax audit".' && few.figure.value === "0 of 14" && few.figure.label === 'pages of your website that say "tax audit".' && !("leads" in few) && heads("o2", often)[0] === 'People type "tax audit". Your website never says it.', JSON.stringify([heads("o1", rare), few, heads("o2", often)])); }
    { const { f, list } = summed("sum-typed", { "research/bing.json": { ...BING, missingWords: TYPEDROWS } }, { showing: null }), t = text(list);
      check("the most typed missing word comes first, about, rounded, with the days and the area", t === "People on Bing in the US typed \"sweep\" about 13,000 times in 90 days, by Bing's estimate. The word is on none of the 9 pages of your website we read." && list[0].detail === "It was typed about 13,000 times in 90 days on Bing in the US, by Bing's estimate." && list[0].headline === "People type \"sweep\". Your website never says it." && list[0].figure.value === "about 13,000" && list[0].figure.label === "times in 90 days on Bing in the US, by Bing's estimate. The word stands on none of the 9 pages of your website we read." && proven(f, list), JSON.stringify(list[0])); }
    { const { f, list } = summed("sum-pages", { "plan/site.json": PLAN, "report.json": REPORT, ...psi(3916) }, { nap: NAP, showing: null });
      check("then the services with no page, the phone test and the pages without a description", text(list) === "Payroll and bookkeeping have no page of their own on your website. | In Google's phone test, your home page took 3.9 s to show its main content; the limit is 2.5 s. | Of the 9 pages we read, 4 have no description for search results and 9 have no company details that search engines can read." && proven(f, list), text(list)); }
    { const zero = rep({ pagesWithoutDescription: fact(0, 9), pagesWithoutStructuredData: fact(2, 9), lcpMedianMs: fact(1500, null, "measured on 1 of 9 pages, real Chrome"), tbtMedianMs: fact(408, null, "same pages and runs"), lcpWorst: fact(1500, null, "https://marlowtax.example/") });
      const { list } = summed("sum-zero", { "report.json": zero }, { nap: NAP, showing: null }), t = text(list);
      check("a zero is left out, two spellings come last", t === "2 of the 9 pages we read have no company details that search engines can read. | Your website writes your address in 2 ways: \"12 Mill Road\" and \"12 N Mill Road\".", t); }
    { const loaded = rep({ lcpMedianMs: fact(3916), tbtMedianMs: fact(765), labSpeedTrust: { value: { trusted: false } } });
      const { list } = summed("sum-untrusted", { "report.json": loaded, "research/bing.json": { missingWords: [{ word: "audit", query: "tax audit help", pagesRead: 9 }], notOnPages: [{ words: "audit", impressions: null, pagesRead: 9 }] } }, { showing: null });
      check("our own lab's numbers are never quoted; a word with no count is not said", list === null, JSON.stringify(list)); }
    { const linked = { ...AUTH, results: [{ domain: B.domain, role: "target", inGraph: true, linkingDomains: 3 }] }, half = { target: B.domain, results: [{ domain: B.domain, inGraph: false }] };
      const skipped = summed("sum-skipped", { "authority.json": AUTH }, { showing: null, stations: [{ id: "rivals", steps: [{ id: "authority", bucket: "not gathered" }] }] }).list;
      const out = [summed("sum-linked", { "authority.json": linked }, { showing: null }).list, summed("sum-half", { "authority.json": half }, { showing: null }).list, skipped, summed("sum-none", {}, { showing: null }).list];
      check("the link fact only from a finished look-up that found none; nothing held is no summary", out.every((x) => x === null), JSON.stringify(out)); }
    { const front = (x) => (x ? [x.headline, x.figure?.value, x.figure?.label].join(" # ") : "none");
      const one = (label, files) => summed(label, files, { showing: null }).list?.[0];
      const word = (share) => ({ missingWords: [{ word: "sweep", impressionsWithTheWord: 940, shareOfImpressions: share, area: "the United States", days: 90, pagesRead: 6 }] });
      const phrase = { ...word(0.34), notOnPages: [{ words: "chimney sweep", impressions: 12640, area: "the United States", days: 90, pagesRead: 6 }] };
      const w = [one("w0", { "research/bing.json": { missingWords: [], notOnPages: [] } }), one("w1", { "research/bing.json": word(0.1), "report.json": rep({ pagesChecked: fact(6) }) }), one("w2", { "research/bing.json": phrase })];
      check("words: none; the count and whose estimate it is, never a share; a phrase keeps its own count", w[0] === undefined && w[1].text === "People on Bing in the US typed \"sweep\" about 940 times in 90 days, by Bing's estimate. The word is on none of your 6 pages." && w[2].text.startsWith("People on Bing in the US typed \"sweep\" about 940 times") && front(w[2]) === "People type \"chimney sweep\". Your website never says it. # about 13,000 # times in 90 days on Bing in the US, by Bing's estimate. The words stand on none of the 6 pages of your website we read.", JSON.stringify(w));
      const show = (ownSite) => ({ showing: { source: "s", date: "2026-12-23", searches: 29, townSearches: 16, ownSite, firms: [{ name: "Birch Plumbing", domain: "birchplumbing.example", searches: 7 }], named: [] } });
      const h = [0, 5, 20].map((n) => summed("h" + n, {}, show(n)).list[0]);
      check("who: none, few, many", front(h[0]) === "Your own website did not come up in our web searches. # 0 of 29 # web searches we ran on 23 December. Birch Plumbing came up in 7 of the 16 that named a town you serve." && h[1].headline === "Your own website came up in few of our web searches." && h[1].figure.value === "5 of 29" && h[2].headline === null && h[2].figure === null, JSON.stringify(h));
      const names = ["chimney cleaning", "chimney repair", "chimney inspection", "chimney caps", "chimney liners"];
      const planOf = (n) => ({ business: { services: names.map((name, i) => ({ id: "c" + i, name })) }, pages: names.slice(0, n).map((x, i) => ({ kept: false, kind: "service", service: "c" + i })) });
      const s = [0, 1, 3, 5].map((n) => one("s" + n, { "plan/site.json": planOf(n), "report.json": rep({ pagesChecked: fact(6) }) }));
      check("services: none, one, three, many", s[0] === undefined && front(s[1]) === "One thing you sell has no page of its own. # 1 # Chimney cleaning." && front(s[2]) === "Three things you sell have no page of their own. # 3 # Chimney cleaning, repair and inspection." && front(s[3]) === "Five things you sell have no page of their own. # 5 # Chimney cleaning, repair, inspection, caps and 1 more.", JSON.stringify(s.map(front)));
      const d = [0, 3, 5, 6].map((n) => one("d" + n, { "report.json": rep({ pagesWithoutDescription: fact(n, 6) }) }));
      check("pages: none, few, most, all", d[0] === undefined && d[1].headline === null && d[2].headline === "Most of your pages give search engines no description." && front(d[3]) === "Search engines get no description of your pages. # 6 of 6 # pages we read have none.", JSON.stringify(d.map(front)));
      const p = [1500, 4900].map((ms) => one("p" + ms, psi(ms)));
      check("phone: under the limit, over it, the home page on a phone only", p[0] === undefined && front(p[1]) === "Your home page is slow on a phone. # 4.9 s # to show its main content in Google's phone test. The limit is 2.5 s." && p[1].values[0].path === "pages[2].lcpMs", JSON.stringify(p));
      const l = [3, 0].map((n) => one("l" + n, { "authority.json": { ...AUTH, results: [{ domain: B.domain, role: "target", inGraph: true, linkingDomains: n }, ...AUTH.results.slice(1)] } }));
      check("links: some, none", l[0] === undefined && front(l[1]) === "No site that links to yours is in the public link data of August to October 2026. # 207 to 730 # websites link to each of the 2 firms we looked up." && !JSON.stringify(l[1]).includes('"0"'), JSON.stringify(l));
      const at = (n) => summed("a" + n, {}, { showing: null, nap: { "2026-12-23": NAP["2026-12-23"].slice(0, n) } }).list?.[0];
      check("address: one spelling, two", !at(1) && front(at(2)) === "Your website writes your address in 2 ways. # 2 # spellings, on 2 of 6 pages.", JSON.stringify([at(1), at(2)])); }
    { const lone = summed("sum-lone", { "authority.json": { ...AUTH, results: [AUTH.results[0]] } }, { showing: null }).list;
      check("no rival looked up: the link fact stands alone", text(lone) === "Your site is not in the public link data of August to October 2026." && lone[0].headline === null, text(lone)); }
    { const f = fixture("sum-town", { town: DIR_SEARCHES, signed: [{ name: "Cedar Drain Co" }] }), list = run(f).summary;
      check("with a town, the short form names the one firm that comes up most", list[0].text === "Of the 5 web searches we ran on 23 December that named Quillford, your own website came up in none; Cedar Drain Co came up in 3, through a directory page." && list[0].headline === "Searches that name Quillford do not show your website." && list[0].figure.value === "0 of 5" && list[0].detail === "Cedar Drain Co came up in 3 of the 5, through a directory page." && proven(f, list), list?.[0]?.text); }

    { const typed = { missingWords: [], notOnPages: [{ words: "tax audit", impressions: 9000, engine: "Bing", area: "the United States", days: 90, pagesRead: 14 }] }, showing = { source: "s", date: "2026-12-23", searches: 29, townSearches: 13, ownSite: 0, ownSiteTown: 0, googleListing: 13, listing: 13, firms: [{ name: "Birch Plumbing", domain: "birchplumbing.example", searches: 7 }], named: [] };
      const f = fixture("town-leads", { showing, files: { "research/bing.json": typed } }), out = run(f);
      check("a business with a town: the town leads, the count of the whole country is not on page 1, his listing is what he has", /^Of the 13 /.test(out.summary[0].text) && !JSON.stringify(out.summary).includes("tax audit") && /^Your Google listing came up in 13 of the 13 web searches that named/.test(out.have[0].text) && proven(f, out.summary) && proven(f, out.have) && out.summary.every((x) => typeof x.detail === "string" || x.headline === null), JSON.stringify([out.summary, out.have])); }
    { const none = run(fixture("noshowing", { showing: null })), zero = run(fixture("zero", { town: [], far: [] }));
      check("no showing, or 0 searches: nothing, never a 0", none.whoComesUp === null && zero.whoComesUp === null, JSON.stringify([none.whoComesUp, zero.whoComesUp])); }

    { const two = [{ said: "12 Mill Road, Quillford, NC 27000", pages: ["/", "/about/"] }, { said: "12 N Mill Road, Quillford, NC 27000", pages: ["/contact/index.html"] }];
      const f = fixture("nap2", { nap: { "2026-12-01": [two[0]], "2026-12-23": two } }), out = run(f), t = text(out.address);
      check("two spellings: both, with their pages", t === "Your own website writes your address in 2 ways. | 12 Mill Road, Quillford, NC 27000: on the home page and /about/. | 12 N Mill Road, Quillford, NC 27000: on /contact/.", t);
      check("the address values stand in the newest file", proven(f, out.address) && out.address.every((x) => x.values.every((v) => v.file === "local/2026-12-23/nap.json")), JSON.stringify(out.address));
      const one = run(fixture("nap1", { nap: { "2026-12-01": two, "2026-12-23": [two[0]] } })), bare = run(fixture("nap0"));
      check("one spelling, or no file: nothing", one.address === null && bare.address === null, JSON.stringify([one.address, bare.address])); }

    { const gathered = (id, file) => ({ id, steps: [{ id: id + "-read", bucket: "gathered", jsonFiles: [file] }] });
      const f = fixture("notread", { stations: [gathered("site", "a.json"), gathered("search", "b.json"), gathered("rivals", "c.json"), { id: "local", steps: [{ id: "grid", bucket: "not gathered", why: "SKIPPED: not read by a program" }] }], files: { "a.json": { rows: [1] }, "b.json": { rows: [] }, "c.json": { rows: [1] } } }), out = run(f), t = text(out.notRead);
      check("one line says what the report does not hold, in the owner's words", out.notRead?.length === 1 && t.startsWith("This report does not hold: ") && t.includes("where you rank on Google and Bing") && t.includes("how your business shows on the map near you") && t.includes("a comparison with other firms") && t.includes("your review ratings") && !t.includes("the pages of your website") && t.endsWith("."), t);
      const kindOf = (kind) => text(run(fixture("notread-" + kind.replace(/ /g, "-"), { stations: [gathered("site", "a.json"), gathered("demand", "b.json")], files: { "a.json": { rows: [1] }, "b.json": { rows: [] }, "approved/business.json": { kind } } })).notRead);
      check("a shop sells things, a repair shop does work", kindOf("flower shop").includes("each thing you sell") && !kindOf("flower shop").includes("work you do") && kindOf("auto repair shop").includes("each kind of work you do"), kindOf("flower shop"));
      check("no inside reason and no word in capitals", t && !/skip|gathered|\bsteps?\b|program|approved|blocked|no rival|\b[A-Z]{2,}\b/.test(t) && !G.gapWord(t), t);
      const all = ["site", "demand", "search", "assistants", "local", "rivals", "standing"].map((id) => gathered(id, "a.json"));
      all.push({ id: "standing2", steps: [{ id: "r", bucket: "gathered", jsonFiles: ["research/reputation.json"] }] });
      const full = run(fixture("full", { stations: all, signed: FIRMS, files: { "a.json": { rows: [1] }, "research/reputation.json": { rows: [{ listed: true, rating: 4.5, reviewCount: 3 }] } } }));
      check("everything held, or no profile stations: no line", full.notRead === null && run({ pewp: f.pewp, profile: {} }).notRead === null, JSON.stringify(full.notRead)); }
  } catch (e) { check("the test ran to its end", false, e.stack); }
  finally { rmTmp(tmp); }
  return results;
}

const P = "lib-program-lines.mjs";
export const MUTANTS = [
  { name: "a zero of searches is printed", patches: [{ file: P, from: "if (!(s?.searches > 0)) return null;", to: "if (!s) return null;" }], expect: [/never a 0/] },
  { name: "a firm of the own-site list is left unnamed", patches: [{ file: P, from: "firmSite = firm.name", to: "firmSite = \"one other firm\"" }], expect: [/signed or not/] },
  { name: "one town is named where the business has two", patches: [{ file: P, from: "towns.length === 1 ? towns[0] : null", to: "towns[0] || null" }], expect: [/two towns/] },
  { name: "one spelling is said too", patches: [{ file: P, from: "return said.length < 2 ? null", to: "return !said.length ? null" }], expect: [/one spelling/] },
  { name: "a held topic is called not held", patches: [{ file: P, from: "const left = reportTopics(pewp, profile).left", to: "const left = [{ topic: \"site\" }, ...reportTopics(pewp, profile).left]" }], expect: [/does not hold/] },
  { name: "an unsigned directory firm is named", patches: [{ file: P, from: "const signedName = isSigned(", to: "const signedName = true || isSigned(" }], expect: [/not named either/] },
  { name: "the typed count is printed to the last digit", patches: [{ file: P, from: "Number(n.toPrecision(2))", to: "n" }], expect: [/about, rounded/] },
  { name: "a claim of all pages is made of a few", patches: [{ file: P, from: "f.value * 2 > f.of", to: "f.value > 0" }], expect: [/none, few, most, all/] },
  { name: "a headline is made of many searches", patches: [{ file: P, from: "s.ownSite * 3 < n", to: "s.ownSite < n" }], expect: [/who: none, few, many/] },
  { name: "a rival that never came up is named", patches: [{ file: P, from: "r.searches > 0 && r.searchesOf > 0", to: "r.searchesOf > 0" }], expect: [/first signed rival/] },
  { name: "a fourth fact is printed", patches: [{ file: P, from: "facts.slice(0, 3)", to: "facts.slice(0, 4)" }], expect: [/three facts at most/] },
  { name: "a zero of pages is printed", patches: [{ file: P, from: "f?.value > 0 && f.of > 0", to: "f?.value >= 0 && f.of > 0" }], expect: [/a zero is left out/] },
  { name: "the desktop number is taken for the phone's", patches: [{ file: P, from: "p?.strategy === \"mobile\" && ", to: "" }], expect: [/on a phone only/] },
  { name: "the link fact stands with no finished look-up", patches: [{ file: P, from: "!doc?.scan ||", to: "!doc ||" }], expect: [/finished look-up/] },
  { name: "the fewest is named, not the most", patches: [{ file: P, from: "(b.searches > a.searches ? b : a)", to: "(b.searches > a.searches ? a : b)" }], expect: [/comes up most/] },
  { name: "another listing is called Google's", patches: [{ file: P, from: "s.googleListing > 0 ? \"googleListing\"", to: "s.listing > 0 ? \"googleListing\"" }], expect: [/not called Google's/] },
];

process.exit(await main({ label: "PROGRAM LINES", scenarios, MUTANTS, scriptsDir: here, argv: process.argv.slice(2) }));
