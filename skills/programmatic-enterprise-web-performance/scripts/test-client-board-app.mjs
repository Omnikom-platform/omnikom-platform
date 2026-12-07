// Usage: node test-client-board-app.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of the page the local board app serves (CLIENT-BOARD-2): the rail, the two hero meters, the strip, the tiles, Gather, the detail, the condition, the scopes.
// Fixtures are invented (board-fixtures/); the page is read over loopback from board-server.mjs. No network beyond loopback, no browser.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const FX = path.join(here, "board-fixtures");
const get = (port, p) => new Promise((res) => { http.get({ host: "127.0.0.1", port, path: p, headers: { Host: "127.0.0.1:" + port }, timeout: 8000 }, (r) => { let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => res({ status: r.statusCode, body: b })); }).on("error", (e) => res({ status: 0, body: String(e.code || e.message) })); });
const tiles = (html) => [...html.matchAll(/<article class="tile"[^>]*data-family="([^"]+)"[^>]*data-state="([^"]+)"[^>]*>([\s\S]*?)<\/article>/g)].map((m) => ({ id: m[1], state: m[2], html: m[3] }));
const W = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof o === "string" ? o : JSON.stringify(o)); };

async function scenarios(dir) {
  const results = [], check = checker(results), tmp = mkTmp("board-app-"), closers = [];
  // JOB-13 A12b2c: the host list scans the workspace; point it at an empty fixture so no run reads the machine file or the real workspace
  fs.mkdirSync(path.join(tmp, "ws"), { recursive: true }); process.env.PEWP_WORKSPACE_DIR = path.join(tmp, "ws");
  try {
    let mod;
    try { mod = await import(pathToFileURL(path.join(dir, "board-server.mjs")).href + "?" + Math.random()); } catch (e) { check("1: board-server.mjs loads", false, e.message); return results; }
    const pj = JSON.parse(fs.readFileSync(path.join(here, "..", "pipeline.json"), "utf8")), sid = pj.steps.filter((x) => !x.onDemand).map((x) => x.id), N = sid.length;   // an onDemand step is never owed
    const root = path.join(tmp, "skill"), clients = path.join(tmp, "clients"), pw = (h) => path.join(root, "site-checks", h, ".pewp");
    fs.cpSync(path.join(FX, "sparse-shape", "pewp"), pw("sparse.example"), { recursive: true });
    fs.cpSync(path.join(FX, "rich", "pewp"), pw("rich.example"), { recursive: true });
    fs.cpSync(path.join(FX, "absent", "pewp"), pw("absent.example"), { recursive: true });
    W(path.join(pw("empty.example"), "business.json"), { name: "Empty Co", vocabulary: ["service one"] });
    fs.copyFileSync(path.join(here, "..", "pipeline.json"), path.join(root, "pipeline.json"));
    W(path.join(pw("sparse.example"), "seo-run.json"), { version: 1, steps: [...sid.slice(0, 5).map((id) => ({ id, state: "RUN" })), { id: sid[5], state: "PARTIAL" }, { id: sid[6], state: "PARTIAL" }, { id: sid[7], state: "BLOCKED" }] });
    W(path.join(pw("sparse.example"), "report.json"), { shortAnswer: "Short answer here", questions: [{ q: "Is the site found?", status: "not met", problems: ["problem one", "problem two"] }, { q: "Is it fast?", status: "met", problems: [] }] });
    W(path.join(clients, "fixture-one", "profile.md"), "# Fixture Co One\n");
    W(path.join(clients, "fixture-one", "board.local.json"), { builtSite: path.join(FX, "rich", "site") });
    const s = await mod.startBoardServer({ skillDir: root, clientsDir: clients, port: 0 }); closers.push(s);
    const pg = (p) => get(s.port, p);
    const sparse = (await pg("/client/sparse.example")).body, vt = tiles(sparse), by = (id) => vt.find((t) => t.id === id);

    check("2: the page has 14 tiles, one per family", vt.length === 14 && new Set(vt.map((t) => t.id)).size === 14, "tiles " + vt.length);
    // the rail: lowest score first, clients with no data last, a thin bar under each %
    const rail = [...sparse.matchAll(/data-rail="([^"]+)"[\s\S]*?class="pct">(\d+)%<\/span>\s*<i class="bar"><b style="width:([\d.]+)%/g)].map((m) => ({ host: m[1], pct: +m[2], w: +m[3] }));
    check("3a: the rail lists every client by its score, lowest first, the client with no data last", JSON.stringify(rail.map((x) => x.host + ":" + x.pct)) === JSON.stringify(["sparse.example:1", "absent.example:7", "rich.example:21", "empty.example:0"]), JSON.stringify(rail));
    check("3b: each rail bar is as wide as its %", rail.length === 4 && rail.every((x) => Math.abs(x.w - x.pct) <= 1), JSON.stringify(rail));
    check("3c: a phone picker holds the same clients as a select, and the service and city scopes are selects", (sparse.match(/<select class="picker"[\s\S]*?<\/select>/)?.[0].match(/<option/g) ?? []).length === 4 && /<select[^>]*name="service"[\s\S]*?<\/select>/.test(sparse) && (sparse.match(/<select[^>]*name="service"[\s\S]*?<\/select>/)?.[0].match(/<option/g) ?? []).length === 7 && /<select[^>]*name="city"/.test(sparse), "picker or scopes");
    // the header and the hero
    check("4a: the header names the client, the site, the stage and the last data date", /<h1>Fixture Co One<\/h1>/.test(sparse) && /sparse\.example/.test(sparse) && /data-head="stage"[^>]*>[^<]+/.test(sparse) && /data-head="read"/.test(sparse), "header");
    const meters = [...sparse.matchAll(/<div class="meter" data-meter="([^"]+)">([\s\S]*?)<\/div>/g)];
    check("4b: the hero has two labelled meters, data score and audit steps run, each with its own words and its own bar, and no third bar", meters.length === 2 && meters[0][1] === "data" && meters[1][1] === "steps" && meters.every((m) => /class="bar"/.test(m[2])) && (sparse.match(/<section class="hero"[\s\S]*?<\/section>/)?.[0].match(/class="bar"/g) ?? []).length === 2, "meters " + meters.length);
    check("4c: the data meter reads 1 % and 0 of 14 at floor", /1%/.test(meters[0]?.[2] ?? "") && /0 of 14 at floor/.test(meters[0]?.[2] ?? "") && /data-fill="0\.0119"/.test(meters[0]?.[2] ?? ""), meters[0]?.[2]);
    const pct5 = Math.round((5 / N) * 100);
    check("4d: the steps meter reads 5 of N, its %, and 2 partial", new RegExp("5 of " + N).test(meters[1]?.[2] ?? "") && new RegExp(">" + pct5 + "% of the audit steps ran").test(meters[1]?.[2] ?? "") && /2 partial/.test(meters[1]?.[2] ?? ""), meters[1]?.[2]);
    const rich = (await pg("/client/rich.example")).body;
    check("4e: a client with no run record shows no run yet", /no run yet/.test(rich.match(/data-meter="steps">[\s\S]*?<\/div>/)?.[0] ?? ""), "steps meter of rich");
    // 4f: N and n come from the root served: a second root with a 3-step pipeline and a run log of 2 RUN, 1 PARTIAL and 1 step the pipeline does not have
    const root2 = path.join(tmp, "skill2");
    fs.cpSync(path.join(FX, "sparse-shape", "pewp"), path.join(root2, "site-checks", "small.example", ".pewp"), { recursive: true });
    W(path.join(root2, "site-checks", "small.example", ".pewp", "seo-run.json"), { version: 1, steps: [{ id: "a", state: "RUN" }, { id: "b", state: "RUN" }, { id: "c", state: "PARTIAL" }, { id: "gone", state: "RUN" }] });
    W(path.join(root2, "pipeline.json"), { steps: [{ id: "a", station: "x" }, { id: "b", station: "x" }, { id: "c", station: "y" }] });
    const s2 = await mod.startBoardServer({ skillDir: root2, clientsDir: clients, port: 0 }); closers.push(s2);
    const m2 = (await get(s2.port, "/client/small.example")).body.match(/data-meter="steps"[\s\S]*?<\/div>/)?.[0] ?? "";
    check("4f: the steps meter reads N from the pipeline.json of the root served: 2 of 3, 67 %, 1 partial, bar at 2/3, a step the pipeline lacks not counted", /2 of 3/.test(m2) && />67% of the audit steps ran/.test(m2) && /1 partial/.test(m2) && /data-fill="0\.6667"/.test(m2), m2.slice(0, 300));
    check("4g: the steps bar is as full as n of N", new RegExp('data-fill="' + (Math.round((5 / N) * 10000) / 10000) + '"').test(meters[1]?.[2] ?? ""), meters[1]?.[2]);
    // the strip
    const stripN = (html, st) => { const m = new RegExp('data-strip-state="' + st + '"[^>]*>[^<]*<b>(\\d+)</b>').exec(html); return m ? +m[1] : null; };
    const states = ["ok", "gap", "not-collected", "not-built", "cannot-check"], tcount = (ts, st) => ts.filter((t) => t.state === st).length;
    check("5a: the strip counts equal the tile states: at floor 0, gap 4, not collected 9, not built 0, cannot check 1", JSON.stringify(states.map((x) => stripN(sparse, x))) === JSON.stringify([0, 4, 9, 0, 1]) && states.every((x) => stripN(sparse, x) === tcount(vt, x)), JSON.stringify(states.map((x) => [stripN(sparse, x), tcount(vt, x)])));
    const rt = tiles(rich);
    check("5b: the same for a client with a not built site; cannot check is left out when it is 0", JSON.stringify(states.slice(0, 4).map((x) => stripN(rich, x))) === JSON.stringify([3, 1, 9, 1]) && stripN(rich, "cannot-check") === null && states.slice(0, 4).every((x) => stripN(rich, x) === tcount(rt, x)), JSON.stringify(states.map((x) => [stripN(rich, x), tcount(rt, x)])));
    const gp = tiles((await pg("/client/sparse.example?state=gap")).body);
    check("5c: a strip count opens the tiles in that state: ?state=gap lists only the 4 gap tiles", gp.length === 4 && gp.every((t) => t.state === "gap"), JSON.stringify(gp.map((t) => t.id + ":" + t.state)));
    // the tile: state word, the lowest clause as the bar, Fixed by
    const dm = by("demand")?.html ?? "", dsum = dm.match(/<summary>[\s\S]*?<\/summary>/)?.[0] ?? "";
    check("6a: the demand tile's bar is its lowest clause: 1 of 6 services at floor, filled 1/6, not 73 of 150", /data-clause="perService"/.test(dsum) && /1 of 6 services at floor/.test(dsum) && /data-fill="0\.1667"/.test(dsum) && !/73 of 150/.test(dsum), dsum.slice(0, 400));
    check("6b: a tile shows its state word in sentence case and Fixed by its steps", /class="state[^"]*">Gap</.test(dsum) && !/GAP|NOT COLLECTED/.test(sparse.replace(/<style>[\s\S]*?<\/style>/, "")) && /Fixed by: autocomplete-import, demand-bing, search-console, capture-collect/.test(dsum), dsum.slice(0, 300));
    check("6c: Gap and Not collected share one accent class; Ok is neutral; Cannot check and Not built get the neutral mark", /class="state s-short"[^>]*>Gap</.test(sparse) && /class="state s-short"[^>]*>Not collected</.test(sparse) && /class="state s-cc"[^>]*>Cannot check</.test(sparse) && /class="state s-cc"[^>]*>Not built</.test(rich) && /class="state s-ok"[^>]*>At floor</.test(rich), "state classes");
    const au = by("authority")?.html.match(/<summary>[\s\S]*?<\/summary>/)?.[0] ?? "";
    check("6d: Authority with no file shows what it needs, '0 of every one found or planned', not a bare 0", /data-clause="domains">0 of every one found or planned</.test(au), au.slice(0, 300));
    // Gather
    const withG = (ts) => ts.filter((t) => /class="gather"/.test(t.html)).map((t) => t.state).filter((x, i, a) => a.indexOf(x) === i).sort().join(",");
    check("7a: Gather is drawn on every short tile and on no other", withG(vt) === "gap,not-collected" && vt.every((t) => (t.state === "gap" || t.state === "not-collected") === /class="gather"/.test(t.html)) && rt.every((t) => (t.state === "gap" || t.state === "not-collected") === /class="gather"/.test(t.html)), withG(vt));
    check("7b: the Gather label says what and how much from the contract row", />Gather trends: related or rising queries per service, 6 services need 10 each; 0 of 6 at floor</.test(by("trends")?.html ?? "") && />Gather ads: competitors read in both libraries, needs 5; has 0</.test(by("ads")?.html ?? ""), (by("trends")?.html.match(/class="gather"[^>]*>[^<]*/) ?? [""])[0]);
    check("7c: Gather is drawn, not wired: a button of type button with no handler, no link and no form", vt.filter((t) => /class="gather"/.test(t.html)).every((t) => /<button type="button" class="gather"[^>]*(aria-disabled="true"|data-gather="[a-z-]+")/.test(t.html) && !/onclick|<form|<a [^>]*gather/i.test(t.html.slice(t.html.indexOf('class="gather"') - 40))), "gather markup");
    // the detail: every item, the counts per service, the steps, the source, a filter and a count
    const dd = by("demand")?.html ?? "", rows = (h) => (h.match(/<tr data-item/g) ?? []).length;
    check("8a: the demand detail lists all 73 phrases, each with source kind, read date and service, and the count says 73", /data-count="73"/.test(dd) && rows(dd) === 73 && /<td[^>]*data-col="kind">[^<]+/.test(dd) && /<td[^>]*data-col="read">\d{4}-\d{2}-\d{2}/.test(dd) && /<td[^>]*data-col="service">service one/.test(dd), "rows " + rows(dd));
    check("8b: in every tile the rows shown equal the count it says", vt.every((t) => { const c = /data-count="(\d+)"/.exec(t.html); return c && rows(t.html) === +c[1]; }) && rt.every((t) => { const c = /data-count="(\d+)"/.exec(t.html); return c && rows(t.html) === +c[1]; }), vt.map((t) => t.id + ":" + (/data-count="(\d+)"/.exec(t.html)?.[1] ?? "-") + "/" + rows(t.html)).join(" "));
    check("8c: a long list has a filter box and a shown-of count, and is never cut off", /<input type="search"[^>]*data-filter/.test(dd) && /data-shown>73 of 73</.test(dd) && !/more rows|\.\.\. and \d+ more/.test(dd), "filter");
    check("8d: every service shows in the detail with its count against the floor, including the five at 0", (dd.match(/<tr data-service-row/g) ?? []).length === 6 && /data-service-row[^>]*>[\s\S]*?service one[\s\S]*?73/.test(dd) && /service six[\s\S]*?>0</.test(dd), "service rows " + (dd.match(/data-service-row/g) ?? []).length);
    check("8e: the detail names the steps that collected it and the source file by relative name, never a drive path", /Collected by:[^<]*autocomplete-import/.test(dd) && /research\/autocomplete\.json/.test(dd) && !/(?<![A-Za-z0-9])[A-Za-z]:[\\/](?![\\/])/.test(sparse), "steps or source");
    check("8f: every clause of the family shows with its count against its floor", ["distinct", "kinds", "perService"].every((c) => new RegExp('data-clause-row="' + c + '"').test(dd)), "clause rows");
    const css = sparse.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";
    // scopes
    const one = tiles((await pg("/client/sparse.example?service=" + encodeURIComponent("service one"))).body), two = tiles((await pg("/client/sparse.example?service=" + encodeURIComponent("service two"))).body);
    check("9a: picking service one filters the demand tile to its 73 phrases and its bar to that service", rows(one.find((t) => t.id === "demand").html) === 73 && /service one: 73 of 10/.test(one.find((t) => t.id === "demand").html), "scope one");
    check("9b: picking service two shows 0 rows and 0 of 10 in demand and trends", rows(two.find((t) => t.id === "demand").html) === 0 && /service two: 0 of 10/.test(two.find((t) => t.id === "demand").html) && rows(two.find((t) => t.id === "trends").html) === 0, "scope two");
    check("9c: picking a service moves the tile state and the strip with it (service one reaches its floor in demand, service two does not)", one.find((t) => t.id === "demand").state === "ok" && two.find((t) => t.id === "demand").state === "gap" && vt.find((t) => t.id === "demand").state === "gap", "states");
    // 53-56 (send-back): scopes move state, bar, rows and counts together. Fixture: rich plus a third service "gamma service" (4 phrases, all naming Tracy), phrases naming Tracy and Manteca, a 3-point grid, 5 competitors with notes, serp queries and 4 bing keywords with a volume.
    const sx = pw("scope.example"), WR = (p, o) => W(path.join(sx, p), o);
    fs.cpSync(path.join(FX, "rich", "pewp"), sx, { recursive: true });
    const bz = JSON.parse(fs.readFileSync(path.join(sx, "business.json"), "utf8")); bz.vocabulary = ["alpha service", "beta service", "gamma service"]; WR("business.json", bz);
    const acs = JSON.parse(fs.readFileSync(path.join(sx, "research", "autocomplete.json"), "utf8")), arows = [];
    for (let i = 1; i <= 6; i++) { arows.push({ seed: "alpha service", suggestion: "alpha service in tracy " + i, localized: true }); arows.push({ seed: "alpha service", suggestion: "alpha service in manteca " + i, localized: true }); }
    for (let i = 1; i <= 4; i++) { arows.push({ seed: "beta service", suggestion: "beta service in tracy " + i, localized: true }); arows.push({ seed: "gamma service", suggestion: "gamma service in tracy " + i, localized: true }); }
    for (let i = 1; i <= 3; i++) arows.push({ seed: "beta service", suggestion: "beta service plain " + i, localized: true });
    acs.rows = arows; acs.seeds = ["alpha service", "beta service", "gamma service"]; WR("research/autocomplete.json", acs);
    const sps = JSON.parse(fs.readFileSync(path.join(sx, "research", "serp.json"), "utf8")); sps.captures[0].query = "alpha service in tracy"; sps.captures[1].query = "beta service in manteca"; WR("research/serp.json", sps);
    WR("research/bing.json", { step: "bing", status: "ok", keywords: [["alpha service tracy", 50], ["alpha service manteca", 40], ["beta service tracy", 30], ["beta service", 20]].map(([q, v]) => ({ query: q, related: false, volume: { value: v } })) });
    WR("approved/competitors.json", { rows: [["Comp A", "pages in Tracy"], ["Comp B", "pages in Tracy and Manteca"], ["Comp C", "Manteca only"], ["Comp D", "no city"], ["Comp E", "none"]].map(([n, t], i) => ({ name: n, domain: "c" + i + ".example", note: t })) });
    WR("local/2026-11-28/grid.json", { status: "ok", date: "2026-11-28", plan: { captures: 3 }, summary: { localized: 3 }, points: [["Tracy, CA", "r1c1"], ["Manteca, CA", "r1c2"], ["Tracy, CA", "r2c1"]].map(([city, pointId]) => ({ query: "q", city, pointId, localized: true })) });
    const Q = async (q) => tiles((await pg("/client/scope.example" + (q ? "?" + q : ""))).body), pageOf = async (q) => (await pg("/client/scope.example" + (q ? "?" + q : ""))).body;
    const clauseOf = (t) => /data-clause="[^"]*"[^>]*>([^<]*)</.exec(t.html)?.[1] ?? "", fillOf = (t) => +(/data-fill="([\d.]+)"/.exec(t.html)?.[1] ?? NaN), rowsOf = (h) => (h.match(/<tr data-item/g) ?? []).length;
    const sv = (s) => "service=" + encodeURIComponent(s), cy = (s) => "city=" + encodeURIComponent(s);
    const base = await Q(""), gam = await Q(sv("gamma service")), alp = await Q(sv("alpha service"));
    const of = (ts, id) => ts.find((t) => t.id === id);
    check("53a: service gamma reads its own count against the floor in demand: 4 of 10, a gap, bar 0.4, 4 rows", of(gam, "demand").state === "gap" && clauseOf(of(gam, "demand")) === "4 of 10" && fillOf(of(gam, "demand")) === 0.4 && rowsOf(of(gam, "demand").html) === 4, clauseOf(of(gam, "demand")) + " " + of(gam, "demand").state);
    check("53b: service alpha reaches the floor in demand (its rows against 10), and trends for gamma is a gap at 0 of 1", of(alp, "demand").state === "ok" && clauseOf(of(alp, "demand")) === rowsOf(of(alp, "demand").html) + " of 10" && rowsOf(of(alp, "demand").html) >= 10 && of(gam, "trends").state === "gap" && clauseOf(of(gam, "trends")) === "0 of 1", clauseOf(of(alp, "demand")) + " / " + of(gam, "trends").state + " " + clauseOf(of(gam, "trends")));
    const stripOf = (h) => Object.fromEntries([...h.matchAll(/data-strip-state="([^"]+)"[^>]*>[^<]*<b>(\d+)/g)].map((m) => [m[1], +m[2]])), tally = (ts) => { const o = {}; for (const t of ts) o[t.state] = (o[t.state] ?? 0) + 1; return o; };
    const hg = await pageOf(sv("alpha service")), hb = await pageOf("");
    const moved = base.filter((t, i) => t.state !== alp[i].state).map((t) => t.id);
    check("53c: the strip counts the scoped states: service alpha moves demand from gap to at floor, the strip moves by exactly the tiles that moved, and equals its tiles", moved.includes("demand") && of(base, "demand").state === "gap" && of(alp, "demand").state === "ok" && stripOf(hg).ok === stripOf(hb).ok + moved.length && stripOf(hg).gap === stripOf(hb).gap - moved.length && stripOf(hg).ok === tally(alp).ok && stripOf(hg).gap === tally(alp).gap, JSON.stringify([stripOf(hb), stripOf(hg), moved]));
    const scopeOf = (t) => /<p class="scope">([^<]*)/.exec(t.html)?.[1] ?? "";
    check("53d: the scope line of a service tile reads that service's own count (gamma, third in the list: 4 of 10, not 0 of 10; alpha: its rows against 10), the same as the tile's clause", scopeOf(of(gam, "demand")) === "gamma service: 4 of 10" && scopeOf(of(alp, "demand")) === "alpha service: " + clauseOf(of(alp, "demand")), scopeOf(of(gam, "demand")) + " / " + scopeOf(of(alp, "demand")));
    // city
    const tr = await Q(cy("Tracy, CA")), ma = await Q(cy("Manteca, CA")), hTr = await pageOf(cy("Tracy, CA"));
    const dataRows = (t) => +(/data-rows="(\d+)"/.exec(t.html)?.[1] ?? NaN);
    check("54a: the city menu holds the cities of the grid and no more", JSON.stringify([...(hb.match(/<select[^>]*name="city"[\s\S]*?<\/select>/)?.[0].matchAll(/<option value="([^"]*)"/g) ?? [])].map((m) => m[1])) === JSON.stringify(["", "Tracy, CA", "Manteca, CA"]), "options");
    check("54b: Tracy filters every family that names a city: demand 14 (6 + 4 + 4), serp 1, bing 2, maps 2, competitors 2", [["demand", 14], ["serp", 1], ["bing", 2], ["maps", 2], ["competitors", 2]].every(([id, n]) => dataRows(of(tr, id)) === n && rowsOf(of(tr, id).html) === n), [...["demand", "serp", "bing", "maps", "competitors"]].map((id) => id + ":" + dataRows(of(tr, id))).join(" "));
    check("54c: Manteca filters the same families: demand 6, serp 1, bing 1, maps 1, competitors 2", [["demand", 6], ["serp", 1], ["bing", 1], ["maps", 1], ["competitors", 2]].every(([id, n]) => dataRows(of(ma, id)) === n && rowsOf(of(ma, id).html) === n), [...["demand", "serp", "bing", "maps", "competitors"]].map((id) => id + ":" + dataRows(of(ma, id))).join(" "));
    check("54d: a family that names no city is not filtered by a city (trends, reviews rows are the same with and without it)", ["trends", "reviews", "ai", "authority"].every((id) => rowsOf(of(tr, id).html) === rowsOf(of(base, id).html) && !/data-rows=/.test(of(tr, id).html)), "unfiltered families");
    check("54e: the city tile says its rows in the city and its bar is their share of the family's rows (demand 14 of the whole)", clauseOf(of(tr, "demand")) === "14 in Tracy, CA" && Math.abs(fillOf(of(tr, "demand")) - 14 / rowsOf(of(base, "demand").html)) < 0.001 && /<option value="Tracy, CA" selected>/.test(hTr), clauseOf(of(tr, "demand")) + " " + fillOf(of(tr, "demand")));
    // counts: for every menu choice, every count equals the rows shown
    let bad = [];
    for (const q of ["", sv("alpha service"), sv("gamma service"), cy("Tracy, CA"), cy("Manteca, CA"), sv("beta service") + "&" + cy("Tracy, CA"), sv("gamma service") + "&" + cy("Manteca, CA")]) {
      const h = await pageOf(q), ts = tiles(h);
      for (const t of ts) { const n = rowsOf(t.html), dc = +(/data-count="(\d+)"/.exec(t.html)?.[1] ?? NaN), sh = /data-shown>(\d+) of (\d+)</.exec(t.html), dr = /data-rows="(\d+)"/.exec(t.html); if (dc !== n || !sh || +sh[1] !== n || +sh[2] !== n || (dr && +dr[1] !== n) || (dr && clauseOf(t) !== n + " in " + decodeURIComponent(q.split(/[&=]/).slice(-1)[0]).replace(/\+/g, " "))) bad.push(q + " " + t.id + " rows " + n + " count " + dc + " shown " + (sh ? sh[0] : "none")); }
      const st = stripOf(h), tl = tally(ts); for (const k of Object.keys({ ...st, ...tl })) if ((st[k] ?? 0) !== (tl[k] ?? 0) && !(k === "cannot-check" && !st[k] && !tl[k])) bad.push(q + " strip " + k + " " + st[k] + " vs tiles " + tl[k]);
    }
    check("55: for every menu choice (none, service, city, both) each tile's count, its detail rows, its n-of-m and the strip agree", bad.length === 0, bad.slice(0, 4).join(" | "));
    check("55b: a service and a city together filter both: beta in Tracy has 4 demand rows and a city pick keeps the service-scoped state", dataRows(of(await Q(sv("beta service") + "&" + cy("Tracy, CA")), "demand")) === 4, "beta+tracy");
    const hBT = await pageOf(sv("beta service") + "&" + cy("Tracy, CA"));
    check("55c: a strip link keeps both menu choices, so the tiles it opens are the ones the counts counted", /data-strip-state="gap" href="[^"]*service=beta%20service[^"]*city=Tracy%2C%20CA[^"]*state=gap/.test(hBT), (/data-strip-state="gap" href="[^"]*"/.exec(hBT) ?? [""])[0]);
    // phone gather
    const sh = /<article[^>]*data-family="trends"[\s\S]*?<\/article>/.exec(hb)?.[0] ?? "";
    check("56a: a short tile holds a short Gather label and the full one; a tile at floor holds neither", /<button type="button" class="gather"[^>]*><span class="gs">Gather<\/span><span class="gf">Gather trends:/.test(of(gam, "trends").html) && !/class="gather"/.test(of(base, "serp").html), "gather spans");
    check("56b: at 700 px and below the Gather button of a closed tile is drawn (not hidden) inside the 64 px row, and opened it shows the full text", /@media\(max-width:700px\)[\s\S]*\.tile \.gather\{position:absolute/.test(css) && !/\.tile \.gather\{[^}]*display:none/.test(css) && /\.tile:has\(details\[open\]\) \.gather \.gf\{display:inline\}/.test(css), "css");
    // the condition
    const cond = sparse.match(/<details class="condition">[\s\S]*?<\/details>\s*<\/details>/)?.[0] ?? "";
    check("10: the condition opens into its verdict lines, each opens into the lines it is built from", (cond.match(/<details class="verdict"/g) ?? []).length === 2 && /problem one/.test(cond) && /problem two/.test(cond) && /Short answer here/.test(cond), cond.slice(0, 200));
    // the phone
    check("11: at 700 px and below a tile is one compact row of 64 px and the rail becomes the picker", /@media\(max-width:700px\)\{[\s\S]*min-height:64px/.test(css) && /\.rail\{display:none/.test(css), "css");
    check("12: the page is one plain HTML file with no script source and no build step", !/<script[^>]*src=/.test(sparse) && !/https?:\/\/[^"' ]*\.(js|css)/.test(sparse), "external asset");
  } finally { for (const c of closers) { try { await new Promise((r) => c.server.close(r)); } catch { /* closed */ } } rmTmp(tmp); }
  return results;
}

const one = (name, file, from, to, ...expect) => ({ name, patches: [{ file, from, to }], expect });
const MUTANTS = [
  one("the strip counts the other states", "board-app.mjs", "rows.filter((r) => r.state === s).length", "rows.filter((r) => r.state !== s).length", /^5a[a-z]?:/),
  one("the rail is sorted highest score first", "board-app.mjs", "|| a.value - b.value ||", "|| b.value - a.value ||", /^3a[a-z]?:/),
  one("a client with no data is not put last", "board-app.mjs", "Number(a.noData) - Number(b.noData) || ", "", /^3a[a-z]?:/),
  one("Gather is wired to something", "board-app.mjs", "<button type=\"button\" class=\"gather\"' + extra + '>", "<button type=\"button\" class=\"gather\" onclick=\"void 0\"' + extra + '>", /^7c[a-z]?:/),
  one("the bar shows the count, not the lowest clause", "board-app.mjs", "esc(clauseText)", "esc(row.got.count)", /^6a[a-z]?:/),
  one("partial steps are not shown", "board-app.mjs", "sr.partial + \" partial\"", "0 + \" partial\"", /^4d[a-z]?:/),
  one("the detail cuts the rows at 50", "board-app.mjs", "const items = d.items.map(", "const items = d.items.slice(0, 50).map(", /^8a[a-z]?:/, /^8b[a-z]?:/),
  one("a service pick is ignored", "board-app.mjs", "id: row.id, service, city, cov: c.cov", "id: row.id, service: null, city, cov: c.cov", /^9b[a-z]?:/),
  one("the filter box is missing", "board-app.mjs", "<input type=\"search\" data-filter", "<input type=\"text\" data-x", /^8c[a-z]?:/),
  one("not collected has no accent", "board-app.mjs", 's === "GAP" || s === "NOT COLLECTED" || s === "UNKNOWN" ? "s-short"', 's === "GAP" || s === "UNKNOWN" ? "s-short"', /^6c[a-z]?:/),
  one("the phone row is 96 px", "board-app.mjs", "min-height:64px", "min-height:96px", /^11[a-z]?:/),
  one("a strip link does not filter", "board-app.mjs", "!query.state || stateKey(r.state) === query.state", "true", /^5c[a-z]?:/),
  one("the steps meter reads N from the wrong pipeline.json", "board-app.mjs", 'readJson(path.join(skillDir, "pipeline.json")) ?? readJson(path.join(here, "..", "pipeline.json"))', 'readJson(path.join(here, "..", "pipeline.json"))', /^4f[a-z]?:/),
  one("the steps meter has N typed in", "board-app.mjs", 'sr.n + " of " + sr.N', 'sr.n + " of 47"', /^4f[a-z]?:/),
  one("the steps bar is filled against a typed N", "board-app.mjs", "bar(sr.n == null ? 0 : sr.n / sr.N)", "bar(sr.n == null ? 0 : sr.n / 47)", /^4f[a-z]?:/),
  one("the data bar shows the families at floor, not the score", "board-app.mjs", 'bar(sc.value)', 'bar(sc.atFloor / sc.of)', /^4c[a-z]?:/),
  one("the steps meter percent is against a typed N", "board-app.mjs", "pct(sr.n / sr.N)", "pct(sr.n / 47)", /^4f[a-z]?:/),
  one("cannot check shows at 0", "board-app.mjs", '!["CANNOT CHECK", "NOT APPLICABLE", "UNKNOWN"].includes(s) || cnt(s) > 0', '!["NOT APPLICABLE", "UNKNOWN"].includes(s) || cnt(s) > 0', /^5b[a-z]?:/),
  one("a service pick leaves the tile state as it was", "lib-board.mjs", 'state: low.value >= 1 ? "OK" : "GAP"', 'state: row.state', /^53[a-z]?:/),
  one("a service pick keeps the whole-client clause value", "lib-board.mjs", "value: clamp(h[0] / cl.floor) }", "value: cl.value }", /^53[a-z]?:/),
  one("a service pick reads the whole client's clauses too", "lib-board.mjs", 'const per = clauses.filter((cl) => cl.per === "service");', 'const per = clauses;', /^53[a-z]?:/),
  one("the strip counts the whole client, not the scoped states", "board-app.mjs", "const cnt = (s) => rows.filter(", "const cnt = (s) => c.cov.rows.filter(", /^53c:/),
  one("a city pick filters nothing", "lib-board.mjs", "kept.filter((x) => x.cities.includes(city))", "kept", /^54[a-z]?:/),
  one("a city pick reaches Maps only", "lib-board.mjs", 'new Set(["demand", "serp", "bing", "maps", "competitors"])', 'new Set(["maps"])', /^54b:/, /^54c:/),
  one("a city pick filters a family that names no city", "lib-board.mjs", 'new Set(["demand", "serp", "bing", "maps", "competitors"])', 'new Set(["demand", "serp", "bing", "maps", "competitors", "trends"])', /^54d:/),
  one("the city tile says the whole family's count", "board-app.mjs", 'd.items.length + " in " + city', 'all + " in " + city', /^54e:/, /^55:/),
  one("the city menu is not kept in the strip links", "board-app.mjs", '"city=" + encodeURIComponent(cy) : ""', '"" : ""', /^55c:/),
  one("the detail count is the unscoped count", "board-app.mjs", 'data-count="' + "' + d.items.length", 'data-count="' + "' + (all || d.items.length + 1)", /^55:/),
  one("the closed phone Gather is hidden", "board-app.mjs", ".tile .gather{position:absolute;", ".tile .gather{display:none;position:absolute;", /^56b:/),
  one("the scope line reads the service by its place in the whole list", "board-app.mjs", "per[0].have[per[0].have.length === 1 ? 0 : c.cov.services.indexOf(service)]", "per[0].have[c.cov.services.indexOf(service)]", /^53d:/),
  one("the short Gather label is missing", "board-app.mjs", '<span class="gs">Gather</span>', '', /^56a:/),
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-client-board-app.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "CLIENT BOARD APP", scenarios, MUTANTS, scriptsDir, argv: A }));
}
