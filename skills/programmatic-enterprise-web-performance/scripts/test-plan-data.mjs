// Usage: node test-plan-data.mjs [--scripts <dir>] [--no-mutants] [--json]
// Test of the plan's data rules (job PLAN-FROM-DATA slice 1; order briefs/ENGINE-TEAM-2026-12-22.md Job 2): lib-plan-data.mjs decides which keyword
// groups become pages. A page with real data behind it stays, also at volume 0; a group with nothing behind it goes, with its reason; one intent in one
// town is one page; a rival's name is never a page; too little for the first audience stops the plan and names the exact searches to gather.
// Every business, town and rival here is invented. No network, no browser, no files written.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, checker } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const scriptsDir = path.resolve(argv.includes("--scripts") ? argv[argv.indexOf("--scripts") + 1] : here);
const INDUSTRY = path.join(here, "..", "rules", "industries", "real-estate-agent.json");

const PLACES = ["Elmford", "Oakton"].map((city) => ({ city, state: "CA", label: city + ", CA" }));
const G = (id, primaryQuery, o = {}) => ({ id, primaryQuery, queries: [primaryQuery], location: /oakton/.test(primaryQuery) ? "Oakton, CA" : "Elmford, CA", targetPage: "new", priority: 5, volume: { value: null }, ...o });
const SUG = (...xs) => xs.map((suggestion) => ({ suggestion }));
const RES = (query, ...paths) => ({ query, organic: paths.map((p) => ({ url: "https://example.test/" + p })) });
const ids = (list) => list.map((x) => x.id).join(",");

async function scenarios(dir) {
  const R = [];
  const check = checker(R);
  const L = await import(pathToFileURL(path.join(dir, "lib-plan-data.mjs")).href);
  const intents = JSON.parse(fs.readFileSync(INDUSTRY, "utf8")).intents;
  const run = (groups, data = {}, o = {}) => L.planFromData({ groups, data, places: PLACES, intents, audience: "home buyers", ...o });

  // ---- titles ----
  const title = (q, location = "Elmford, CA", places = PLACES) => L.pageTitle({ primaryQuery: q, location }, places);
  const T = [
    ["D1", "broker near elmford", "Broker in Elmford, CA"],
    ["D2", "houses for sale in elmford, ca", "Houses for Sale in Elmford, CA"],
    ["D3", "first time home buyer agent elmford, ca", "First Time Home Buyer Agent in Elmford, CA"],
    ["D4", "realtor in elmford", "Realtor in Elmford, CA"],
    ["D5", "homes for sale elmford california", "Homes for Sale in Elmford, CA"],
    ["D6", "elmford realtor", "Realtor in Elmford, CA"],
    ["D7", "how to buy a home in elmford", "How to Buy a Home in Elmford, CA"],
    ["D13", "best sell my house in elmford", "Sell My House in Elmford, CA"],
    ["D14", "best realtor in elmford", "Best Realtor in Elmford, CA"],
    ["D15", "what is my home worth elmford", "What Is My Home Worth in Elmford, CA?"],
    ["D16", "best how to sell a house elmford", "How to Sell a House in Elmford, CA"],
    ["D12", "broker near elmford for first time buyers", "Broker for First Time Buyers in Elmford, CA"],
  ];
  for (const [n, q, want] of T) check(n + ": the title of \"" + q + "\"", title(q) === want, title(q));
  check("D8: a lower-case place label gives the same title", title("broker near elmford, ca", "elmford, ca") === "Broker in Elmford, CA", title("broker near elmford, ca", "elmford, ca"));
  check("D9: no location on the group: the town the search names is still written once, with its state", title("homes for sale elmford ca", null) === "Homes for Sale in Elmford, CA", title("homes for sale elmford ca", null));
  const long = title("first time home buyer agent for military veterans and their families elmford ca");
  check("D10: a long search gives a title of 60 characters at most that keeps the town", long.length <= 60 && long.endsWith(" in Elmford, CA") && long.startsWith("First Time Home Buyer"), long.length + " " + long);
  check("D11: a search that names no town keeps its words", title("how to sell a house", null) === "How to Sell a House", title("how to sell a house", null));

  // ---- dropped, kept, unmeasured (requirement 1) ----
  const a = run(
    [G("k", "sell my house elmford ca"), G("d1", "cheap house deals elmford ca"), G("d2", "house flipping classes elmford ca"), G("d3", "best mansion elmford ca"), G("nm", "home staging ideas elmford ca"),
      G("home", "example realty", { targetPage: "/" }), G("about", "about example realty", { targetPage: "/about/" })],
    { kept: [{ phrase: "sell my house elmford ca" }], dropped: [{ phrase: "cheap house deals elmford ca" }, { phrase: "house flipping classes elmford ca" }, { phrase: "best mansion elmford ca" }], notMeasured: [{ phrase: "home staging ideas elmford ca", why: "over the cap" }] },
  );
  check("S1: 3 dropped, 1 kept, 1 unmeasured: only the supported groups (and home, about) are pages", ids(a.pages) === "k,home,about", ids(a.pages));
  check("S2: each dropped group is listed as left out because its phrase was dropped", ["d1", "d2", "d3"].every((id) => a.leftOut.some((x) => x.id === id && x.kind === "dropped" && /dropped/.test(x.reason))), JSON.stringify(a.leftOut));
  check("S3: a not-measured phrase is listed as unmeasured, not as dropped", a.leftOut.some((x) => x.id === "nm" && x.kind === "unmeasured" && /over the cap/.test(x.reason)) && a.unmeasured.length === 1 && a.unmeasured[0].phrase === "home staging ideas elmford ca", JSON.stringify([a.leftOut, a.unmeasured]));

  // ---- what counts as support (requirements 2 and 7) ----
  const one = (data, o = {}, q = "condo tours elmford ca") => run([G("x", q, o)], data);
  const stays = (r, word) => r.pages.length === 1 && r.pages[0].support.join().includes(word);
  for (const [n, name, data, o, word] of [
    ["U1", "a measured volume above 0", {}, { volume: { value: 40 } }, "volume"],
    ["U2", "a volume range above 0", {}, { volume: { value: [10, 100] } }, "volume"],
    ["U3", "a suggestion row", { suggestions: SUG("condo tours elmford ca open today") }, {}, "suggestion"],
    ["U4", "a results page", { results: [RES("condo tours elmford ca", "a")] }, {}, "results page"],
    ["U5", "a Search Console row", { searchConsole: [{ query: "Condo Tours Elmford, CA" }] }, {}, "search console"],
    ["U6", "a row of the business read", { readRows: ["We run condo tours in Elmford, CA every week"] }, {}, "business read"],
    ["U7", "a sourced fact about the town", { townFacts: [{ town: "Elmford", source: "https://example.test/city" }] }, {}, "town facts"],
    ["U8", "an existing page on the client's site", {}, { targetPage: "/condo-tours/" }, "existing page"],
  ]) { const r = one(data, o); check(n + ": " + name + " keeps the page", stays(r, word), JSON.stringify([r.pages.map((p) => p.support), r.leftOut])); }
  const DOM = (query, n = 6) => ({ query, organic: Array.from({ length: n }, (_, i) => ({ domain: "site" + i + ".test", title: "A result" })) });
  const u9 = one({ results: [DOM("condo tours elmford ca")] });
  check("U9: a results page that was read keeps the page, also when its rows hold a domain and a title and no address", stays(u9, "results page"), JSON.stringify([u9.pages, u9.leftOut]));
  for (const [n, name, data, o] of [
    ["N1", "volume 0", {}, { volume: { value: 0 } }],
    ["N2", "a volume of [0, 0] and a text volume", {}, { volume: { value: [0, 0] } }],
    ["N3", "a volume that is only a label", {}, { volume: { value: "T1 (autocomplete suggestion)" } }],
    ["N4", "a blocked results page", { results: [{ ...RES("condo tours elmford ca", "a"), blocked: true }] }, {}],
    ["N5", "a suggestion for other words", { suggestions: SUG("condo tours elmford cafe", "condo elmford ca") }, {}],
    ["N6", "a fact with no source", { townFacts: [{ town: "Elmford", source: "" }] }, {}],
    ["N7", "a fact about another town", { townFacts: [{ town: "Oakton", source: "https://example.test/city" }] }, {}],
  ]) { const r = one(data, o); check(n + ": " + name + " is no data: left out, with its reason", r.pages.length === 0 && r.leftOut.length === 1 && r.leftOut[0].kind === "no-data" && /no data/.test(r.leftOut[0].reason), JSON.stringify([r.pages, r.leftOut])); }
  const town = [G("small", "realtor oakton ca", { volume: { value: 0 } })];
  check("H1: a small town at volume 0 with one suggestion row stays", ids(run(town, { suggestions: SUG("realtor oakton ca") }).pages) === "small", JSON.stringify(run(town, { suggestions: SUG("realtor oakton ca") })));
  check("H2: the same town with no data is listed as left out", ids(run(town).leftOut) === "small" && run(town).pages.length === 0, JSON.stringify(run(town)));
  const kp = run([G("p", "condo tours elmford ca", { targetPage: "new-or-mapped" })], {}, { keepPaths: ["new-or-mapped"] });
  check("H3: a page a signed prompt-map row names stays", ids(kp.pages) === "p", JSON.stringify(kp));

  // ---- one page per intent and town (requirement 4) ----
  const vol = { volume: { value: 30 } };
  const m = run([G("b1", "buy a home elmford ca", vol), G("b2", "homes for sale elmford ca", { ...vol, priority: 9 }), G("b3", "houses for sale in elmford, ca", vol), G("s", "sell my house elmford ca", vol), G("o", "homes for sale oakton ca", vol),
    G("v", "home value elmford ca", vol), G("j", "join a real estate brokerage elmford ca", vol)]);
  check("M1: three buying phrases in one town are one page; selling, value, joining and the other town stay their own", ids(m.pages) === "b2,s,o,v,j", ids(m.pages));
  const host = m.pages.find((p) => p.id === "b2");
  check("M2: the others are the page's secondary phrases", !!host && (host.secondaryPhrases || []).join("|") === "buy a home elmford ca|houses for sale in elmford, ca", JSON.stringify(host && host.secondaryPhrases));
  check("M3: each merged group is listed with the page it went into and why", ids(m.merged) === "b1,b3" && m.merged.every((x) => x.into === "b2" && x.reason), JSON.stringify(m.merged));
  const ex = run([G("n", "homes for sale elmford ca", { ...vol, priority: 9 }), G("e", "houses for sale elmford ca", { targetPage: "/houses/", priority: 1 })]);
  check("M4: an existing page is never merged away: the new group goes into it", ids(ex.pages) === "e" && ids(ex.merged) === "n", JSON.stringify([ids(ex.pages), ex.merged]));
  const two = run([G("e1", "homes for sale elmford ca", { targetPage: "/a/" }), G("e2", "houses for sale elmford ca", { targetPage: "/b/" })]);
  check("M5: two existing pages both stay", ids(two.pages) === "e1,e2", ids(two.pages));
  const same = run([G("c1", "broker near elmford", vol), G("c2", "broker elmford ca", vol)]);
  check("M6: the same words with or without \"near\" and the state are one page", same.pages.length === 1, ids(same.pages));
  const over = (n, qa = "condo tours elmford ca", qb = "townhouse viewing elmford ca") => run([G("p1", qa), G("p2", qb)], { results: [RES(qa, "1", "2", "3", "4", "5", "6"), RES(qb, ...["1", "2", "3", "4", "5", "6"].slice(0, n), "x", "y")] });
  check("M7: groups whose results pages share 4 pages are one page", over(4).pages.length === 1 && /results/.test(over(4).merged[0]?.reason), JSON.stringify(over(4).merged));
  check("M8: groups that share 3 results stay two", over(3).pages.length === 2, ids(over(3).pages));
  check("M9: shared results never join buying and selling", over(6, "homes for sale elmford ca", "sell my house elmford ca").pages.length === 2, "merged");
  check("M10: shared results never join two towns", over(6, "condo tours elmford ca", "condo tours oakton ca").pages.length === 2, "merged");
  const none = run([G("b1", "homes for sale elmford ca", vol), G("b2", "houses for sale elmford ca", vol)], {}, { intents: undefined });
  check("M11: an industry with no intents merges on shared results only", none.pages.length === 2, ids(none.pages));
  const bare = run([G("c1", "broker near elmford", vol), G("c2", "broker elmford ca", vol)], {}, { intents: undefined });
  check("M13: with no intents the same words alone do not merge two groups", bare.pages.length === 2, ids(bare.pages));

  // a trade with no file of its own: a service of the signed record keeps its page whatever its results page shares (HEAD, 2026-12-23 8:35 AM)
  const four = ["drain sweep elmford ca", "drain cleaning elmford ca", "drain repair elmford ca", "drain repair pipes elmford ca"], serviceOf = (q) => (/cleaning/.test(q) ? "drain cleaning" : /repair elm/.test(q) ? "drain repair" : /sweep/.test(q) ? "" : null);
  const town4 = (o) => run(four.map((q, i) => G("s" + i, q, { priority: 9 - i })), { results: four.map((q) => RES(q, "1", "2", "3", "4", "5", "6")) }, { intents: undefined, ...o }), apart4 = town4({ serviceOf }), one4 = town4({});
  check("address: a new page's address says the town without the word near; near me stays", L.pageWords("Drain cleaning near Elmford") === "drain cleaning elmford" && L.pageWords("open house near me") === "open house near me", L.pageWords("Drain cleaning near Elmford"));
  check("M15: two services, and the trade itself, stay three pages though their results pages are the same; another search joins the page whose words are nearest", ids(apart4.pages) === "s0,s1,s2" && apart4.merged.length === 1 && apart4.merged[0].id === "s3" && apart4.merged[0].into === "s2" && one4.pages.length === 1, JSON.stringify([ids(apart4.pages), apart4.merged, ids(one4.pages)]));

  // ---- rivals (requirement 5) ----
  const rivals = [{ domain: "exampleacme.com", name: "Blue Harbor Group" }, { domain: "www.realtor.com" }, { domain: "homes.com" }];
  const rv = run([G("r1", "exampleacme", vol), G("r2", "blue harbor group elmford ca", vol), G("r3", "exampleacme.com reviews", vol), G("r4", "example acme elmford ca", vol), G("ok1", "realtor elmford ca", vol), G("ok2", "homes elmford ca", vol)], {}, { rivals });
  check("R1: a rival's name, domain or domain stem is never a page", ["r1", "r2", "r3", "r4"].every((id) => rv.leftOut.some((x) => x.id === id && x.kind === "rival")), JSON.stringify(rv.leftOut));
  check("R2: a rival whose domain is the trade's own word does not remove the trade's pages", ids(rv.pages) === "ok1,ok2", ids(rv.pages));

  // ---- the stop (requirements 3 and 8) ----
  const AGENTS = "real estate agents looking for a brokerage and a mentor";
  const failed = Array.from({ length: 8 }, (_, i) => ({ query: "failed " + i, blocked: true, organic: [] }));
  const st = run([G("j", "join a real estate brokerage elmford ca"), G("b", "homes for sale elmford ca", vol), G("home", "example realty", { targetPage: "/" })], { results: failed }, { audience: AGENTS });
  const msg = st.blocked?.message || "";
  check("B1: no supported page for the first audience: the plan stops", !!st.blocked && /BLOCKED/.test(msg) && msg.includes(AGENTS), JSON.stringify(st.blocked));
  check("B2: the stop names what is missing and the failed captures", /no results page for joining a brokerage: 8 captures failed/.test(msg), msg);
  const lines = msg.split("\n").filter((l) => l.startsWith("search: "));
  check("B3: the stop names the exact searches, one per line, for each town", lines.includes("search: join a real estate brokerage elmford ca") && lines.includes("search: join a real estate brokerage oakton ca"), msg);
  check("B4: only the first audience's searches are asked for", lines.length > 0 && !lines.some((l) => /homes|houses|sell|value/.test(l)) && new Set(lines).size === lines.length, msg);
  const need = (groups) => run(groups, {}, { audience: "home sellers" }).blocked;
  const sv = [G("s", "sell my house elmford ca", vol), G("v", "home value elmford ca", vol)];
  check("B5: one supported page for the first audience is not enough; two are", L.MIN_AUDIENCE_PAGES === 2 && !!need(sv.slice(0, 1)) && need(sv) === null, JSON.stringify([need(sv.slice(0, 1)), need(sv)]));
  check("B6: home and about do not count for the audience", !!run([G("h", "example realty", { targetPage: "/" }), G("a", "about us", { targetPage: "/about/" }), sv[0]], {}, { audience: "people", intents: undefined }).blocked, "not blocked");
  const only = run([G("j", "join a real estate brokerage elmford ca", vol)], { results: failed }, { audience: AGENTS }).blocked;
  check("B8: an intent that has a page is never called missing: the stop asks for the other towns", !!only && !/no results page|no data for/.test(only.message) && /8 captures failed/.test(only.message) && only.searches.includes("join a real estate brokerage oakton ca") && !only.searches.some((s) => s.includes("elmford")), JSON.stringify(only));
  const nourl = run([G("p1", "condo tours elmford ca"), G("p2", "townhouse viewing elmford ca")], { results: ["condo tours elmford ca", "townhouse viewing elmford ca"].map((query) => ({ query, organic: [...RES(query, "1", "2", "3").organic, {}] })) });
  check("M12: a results row with no address is not a shared page", nourl.pages.length === 2, ids(nourl.pages));
  const doms = run([G("p1", "condo tours elmford ca"), G("p2", "townhouse viewing elmford ca")], { results: [DOM("condo tours elmford ca"), DOM("townhouse viewing elmford ca")] });
  check("M15: the same bare domains on two results pages never merge two groups; both are pages", ids(doms.pages) === "p1,p2" && doms.merged.length === 0, JSON.stringify([doms.pages, doms.merged, doms.leftOut]));
  check("B7: with no intent for the audience every supported page counts", run(sv, {}, { audience: "people", intents: undefined }).blocked === null, "blocked");

  // ---- the business read's short audience words, and the audiences the business serves (slice 2) ----
  const buys = [G("b", "homes for sale elmford ca", vol), G("o", "homes for sale oakton ca", vol), G("j", "join a real estate brokerage elmford ca")];
  const short = run(buys, { results: failed }, { audience: "real estate agents" }).blocked;
  check("A1: \"real estate agents\" (the read's own words) asks for joining pages, so buyers' pages do not count", !!short && /joining a brokerage/.test(short.message), JSON.stringify(short));
  for (const [who, groups] of [["home sellers", sv], ["homeowners", sv], ["home buyers", buys.slice(0, 2)]]) {
    const ok = run(groups, {}, { audience: who }), bad = run(who === "home buyers" ? sv : buys.slice(0, 2), {}, { audience: who });
    check("A2: \"" + who + "\" counts its own pages and no other", ok.blocked === null && !!bad.blocked, JSON.stringify([ok.blocked, bad.blocked]));
  }
  const odd = run(sv, {}, { audience: "people relocating" });
  check("A3: an audience no intent matches is said, never passed silently", (odd.unmatched || []).join() === "people relocating" && run(sv, {}, { audience: "home sellers" }).unmatched?.length === 0, JSON.stringify(odd.unmatched));
  // buying or selling something else is not buying or selling a home; words that only say when or how do not name another thing
  const wants = (who) => { const r = run(sv, {}, { audience: who, served: [who] }); return [r.unmatched.length, r.blocked ? "stop" : "plan", r.pages.filter((p) => p.audienceUnsure).length].join(); };
  for (const who of ["people who buy bread", "shops selling used cars"]) check("A9: \"" + who + "\" names no home: no intent is taken for it, that is said, the plan is not stopped for home searches and no page is marked", wants(who) === "1,plan,0", wants(who));
  for (const [who, want] of [["people who want to sell fast", "0,plan,0"], ["owners selling their first condo in Elmford", "0,plan,0"], ["families buying a new home", "0,stop,0"], ["people ready to buy in Elmford", "0,stop,0"]]) check("A10: \"" + who + "\" is still a home audience", wants(who) === want, wants(who));
  const office = [G("j", "join a real estate brokerage elmford ca", vol), G("jo", "join a real estate brokerage oakton ca", vol), G("b", "homes for sale elmford ca", vol), G("s", "sell my house elmford ca", vol), G("x", "condo tours elmford ca", vol), G("e", "houses for sale oakton ca", { targetPage: "/houses/" }), G("p", "home value elmford ca", vol)];
  const off = run(office, {}, { audience: "real estate agents", served: ["real estate agents"], keep: ["p"] });
  const gone = off.leftOut.filter((x) => x.kind === "audience");
  check("A4: with a business read, an intent none of its audiences want makes no page and says so; existing, signed and unmatched-intent pages stay", ids(gone) === "b,s" && gone.every((x) => /not for the audiences this business serves/.test(x.reason)) && ids(off.pages) === "j,jo,x,e,p", JSON.stringify([ids(off.pages), off.leftOut]));
  const two2 = run(office, {}, { audience: "real estate agents", served: ["real estate agents", "home buyers"] });
  check("A5: the second audience's pages stay", ids(two2.pages).includes("b") && two2.leftOut.some((x) => x.id === "s" && x.kind === "audience"), JSON.stringify([ids(two2.pages), two2.leftOut]));
  const un = run(office, {}, { audience: "real estate agents", served: ["real estate agents"], unsure: true });
  const mark = (id) => un.pages.find((p) => p.id === id)?.audienceUnsure === true;
  check("A6: an unsure second audience leaves nothing out; the pages outside the first audience are marked", ids(un.pages) === "j,jo,b,s,x,e,p" && mark("b") && mark("s") && !mark("j") && !mark("x"), JSON.stringify(un.pages.map((p) => [p.id, p.audienceUnsure])));
  const noread = run(office, {}, { audience: "real estate agents" });
  check("A7: with no business read nothing is left out for the audience", ids(noread.pages) === "j,jo,b,s,x,e,p" && !noread.pages.some((p) => p.audienceUnsure), ids(noread.pages));
  const vague = run(office, {}, { audience: "real estate agents", served: ["real estate agents", "people relocating"] });
  check("A8: a served audience no intent matches leaves nothing out, marks the pages and says so", ids(vague.pages) === "j,jo,b,s,x,e,p" && (vague.unmatched || []).join() === "people relocating" && vague.pages.some((p) => p.audienceUnsure), JSON.stringify([ids(vague.pages), vague.unmatched]));

  // ---- a suggestion for the same search is data, with or without the state, and in words the industry file calls the same ----
  const sug = (q, s) => run([G("p", q)], { suggestions: SUG(s) }).pages.length === 1;
  check("N10: a suggestion row without the state stands behind the same search", sug("realtor in elmford, ca", "realtor in elmford"), "left out");
  check("N11: a suggestion in words that mean the same, in the same town, stands behind it", sug("realtor elmford ca", "real estate agents in elmford california"), "left out");
  check("N12: another service or another town is not the same search", !sug("realtor elmford ca", "real estate agent jobs in elmford") && !sug("realtor elmford ca", "realtor in oakton") && !sug("realtor elmford ca", "realtor"), "kept");

  const bt = run([G("a", "real estate agent in elmford ca", { ...vol, priority: 9 }), G("b", "best real estate agent in elmford ca", vol), G("c", "top realtors in elmford ca", vol)]);
  check("M14: \"best\" or \"top\" before the same words is the same page", ids(bt.pages) === "a" && ids(bt.merged) === "b,c", JSON.stringify([ids(bt.pages), bt.merged]));
  return R;
}

const M = (name, from, to, expect) => ({ name, patches: [{ file: "lib-plan-data.mjs", from, to }], expect: [expect] });
const MUTANTS = [
  M("the in/near before the town is kept in the title", '"(^| )(?:(?:in|near|around|at) )?"', '"(^| )"', /^D12:/),
  M("the state after the town is kept in the title", 'const state = code ? "(?: (?:" + code + "|" + name + "))?" : "";', 'const state = "";', /^D2:/),
  M("no title length limit", "> TITLE_MAX) {", "> 999) {", /^D10:/),
  M("a group with no data still makes a page", "else if (!d.protected && !d.support.length)", "else if (false)", /^S1:/),
  M("volume 0 counts as data", "volumeOf(g) > 0 &&", "volumeOf(g) >= 0 &&", /^N1:/),
  M("a suggestion that only starts like the phrase counts", 'plain(s.raw).startsWith(p + " ")', "plain(s.raw).startsWith(p)", /^N5:/),
  M("best makes it another search", 'w !== "best" && w !== "top"', "true", /^M14:/),
  M("a suggestion with the same meaning no longer counts", "|| (!!d.meaning && s.meaning === d.meaning && s.town === d.town)", "", /^N11:/),
  M("a blocked results page counts", "!r.blocked && !r.robotCheck && ", "", /^N4:/),
  M("a fact with no source counts", ' && String(f.source || "").trim()', "", /^N6:/),
  M("an existing page is not protected", "isUtility(g) || isExisting(g) || kept.has(g.id);", "isUtility(g) || kept.has(g.id);", /^M4:/),
  M("two towns are merged", "if (a.town !== b.town) return null;", "", /^M10:/),
  M("the same meaning no longer merges", 'if (a.meaning && a.meaning === b.meaning) return "the words mean the same thing";', "", /^M1:/),
  M("shared results join buying and selling", "if (a.intent && b.intent && a.intent !== b.intent) return null;", "", /^M9:/),
  M("one shared result is enough", "n >= MIN_SHARED_RESULTS ?", "n >= 1 ?", /^M8:/),
  M("a rival's name makes a page", "if (!d.protected && rival(d))", "if (false)", /^R1:/),
  M("the trade's own word is read as a rival", "stem.length >= 4 && own(stem)", "stem.length >= 4", /^R2:/),
  M("the plan never stops", "if (counted.length >= MIN_AUDIENCE_PAGES) return null;", "return null;", /^B1:/),
  M("an intent with a page is called missing", "lacking.length ? lacking.map(", "wanted.length ? wanted.map(", /^B8:/),
  M("results rows with no address count as shared pages", ".map((o) => o.url).filter(Boolean).map(", ".map((o) => o.url).map(", /^M12:/),
  M("a read results page with bare domains is no data", 'phrases.some((p) => ix.results.has(p)) && "results page"', 'd.urls.size > 0 && "results page"', /^U9:/),
  M("a bare domain counts as a shared page", ".map((o) => o.url).filter(Boolean).map(", ".map((o) => o.url || o.domain).filter(Boolean).map(", /^M15:/),
  M("the address keeps the word near", "(?!me\\b|my\\b|you\\b|an?\\b|the\\b)/", "(?!\\w)/", /^address:/),
  M("two services become one page", "const apart = (h, d) => (d.service ?", "const apart = (h, d) => (false ?", /^M15:/),
  M("the same words merge without any intents", "byWords && a.key", "a.key", /^M13:/),
  M("home and about count for the audience", "!isUtility(d.g) && (", "(", /^B6:/),
  M("searches are asked for every intent", "const asked = wanted.flatMap(", "const asked = Object.keys(intents).flatMap(", /^B4:/),
  M("a short audience word matches no intent", "(KEY_INTENTS[audienceKey(t)] || [])", "[]", /^A1:/),
  M("a buyer of anything is a home buyer", "if (!things.length) return text;", "return text;", /^A9:/),
  M("a word that says when or how is read as another thing", ".filter((w) => w && !NO_THING.test(w))", ".filter(Boolean)", /^A10:/),
  M("pages are marked though the first audience is unknown", " && !unmatched.includes(read[0]) &&", " &&", /^A9:/),
  M("an audience no intent matches passes silently", "!intentsFor(w, intents).length))]", "false))]", /^A3:/),
  M("a page for nobody the business serves is made", "else if (!d.protected && narrow && outside(d))", "else if (false)", /^A4:/),
  M("an unsure audience still removes pages", "const narrow = !unsure &&", "const narrow =", /^A6:/),
  M("an unmatched audience still removes pages", " && !read.some((w) => unmatched.includes(w));", ";", /^A8:/),
  M("audiences leave pages out without a read", "read.length > 0 && !unmatched", "!unmatched", /^A7:/),
  M("best stays before a verb", "const BEST_VERB = /^best (?=", "const BEST_VERB = /^never (?=", /^D13:/),
];

process.exitCode = await main({ label: "PLAN DATA", scenarios, MUTANTS, scriptsDir, argv });
