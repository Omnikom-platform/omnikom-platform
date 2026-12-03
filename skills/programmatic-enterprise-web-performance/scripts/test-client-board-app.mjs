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
  try {
    let mod;
    try { mod = await import(pathToFileURL(path.join(dir, "board-server.mjs")).href + "?" + Math.random()); } catch (e) { check("1: board-server.mjs loads", false, e.message); return results; }
    const pj = JSON.parse(fs.readFileSync(path.join(here, "..", "pipeline.json"), "utf8")), sid = pj.steps.map((x) => x.id), N = sid.length;
    const root = path.join(tmp, "skill"), clients = path.join(tmp, "clients"), pw = (h) => path.join(root, "site-checks", h, ".pewp");
    fs.cpSync(path.join(FX, "vtv-shape", "pewp"), pw("vtv.example"), { recursive: true });
    fs.cpSync(path.join(FX, "rich", "pewp"), pw("rich.example"), { recursive: true });
    fs.cpSync(path.join(FX, "absent", "pewp"), pw("absent.example"), { recursive: true });
    W(path.join(pw("empty.example"), "business.json"), { name: "Empty Co", vocabulary: ["service one"] });
    fs.copyFileSync(path.join(here, "..", "pipeline.json"), path.join(root, "pipeline.json"));
    W(path.join(pw("vtv.example"), "seo-run.json"), { version: 1, steps: [...sid.slice(0, 5).map((id) => ({ id, state: "RUN" })), { id: sid[5], state: "PARTIAL" }, { id: sid[6], state: "PARTIAL" }, { id: sid[7], state: "BLOCKED" }] });
    W(path.join(pw("vtv.example"), "report.json"), { shortAnswer: "Short answer here", questions: [{ q: "Is the site found?", status: "not met", problems: ["problem one", "problem two"] }, { q: "Is it fast?", status: "met", problems: [] }] });
    W(path.join(clients, "fixture-one", "profile.md"), "# Fixture Co One\n");
    W(path.join(clients, "fixture-one", "board.local.json"), { builtSite: path.join(FX, "rich", "site") });
    const s = await mod.startBoardServer({ skillDir: root, clientsDir: clients, port: 0 }); closers.push(s);
    const pg = (p) => get(s.port, p);
    const vtv = (await pg("/client/vtv.example")).body, vt = tiles(vtv), by = (id) => vt.find((t) => t.id === id);

    check("2: the page has 14 tiles, one per family", vt.length === 14 && new Set(vt.map((t) => t.id)).size === 14, "tiles " + vt.length);
    // the rail: lowest score first, clients with no data last, a thin bar under each %
    const rail = [...vtv.matchAll(/data-rail="([^"]+)"[\s\S]*?class="pct">(\d+)%<\/span>\s*<i class="bar"><b style="width:([\d.]+)%/g)].map((m) => ({ host: m[1], pct: +m[2], w: +m[3] }));
    check("3a: the rail lists every client by its score, lowest first, the client with no data last", JSON.stringify(rail.map((x) => x.host + ":" + x.pct)) === JSON.stringify(["vtv.example:1", "absent.example:7", "rich.example:21", "empty.example:0"]), JSON.stringify(rail));
    check("3b: each rail bar is as wide as its %", rail.length === 4 && rail.every((x) => Math.abs(x.w - x.pct) <= 1), JSON.stringify(rail));
    check("3c: a phone picker holds the same clients as a select, and the service and city scopes are selects", (vtv.match(/<select class="picker"[\s\S]*?<\/select>/)?.[0].match(/<option/g) ?? []).length === 4 && /<select[^>]*name="service"[\s\S]*?<\/select>/.test(vtv) && (vtv.match(/<select[^>]*name="service"[\s\S]*?<\/select>/)?.[0].match(/<option/g) ?? []).length === 7 && /<select[^>]*name="city"/.test(vtv), "picker or scopes");
    // the header and the hero
    check("4a: the header names the client, the site, the stage and the last data date", /<h1>Fixture Co One<\/h1>/.test(vtv) && /vtv\.example/.test(vtv) && /data-head="stage"[^>]*>[^<]+/.test(vtv) && /data-head="read"/.test(vtv), "header");
    const meters = [...vtv.matchAll(/<div class="meter" data-meter="([^"]+)">([\s\S]*?)<\/div>/g)];
    check("4b: the hero has two labelled meters, data score and audit steps run, each with its own words and its own bar, and no third bar", meters.length === 2 && meters[0][1] === "data" && meters[1][1] === "steps" && meters.every((m) => /class="bar"/.test(m[2])) && (vtv.match(/<section class="hero"[\s\S]*?<\/section>/)?.[0].match(/class="bar"/g) ?? []).length === 2, "meters " + meters.length);
    check("4c: the data meter reads 1 % and 0 of 14 at floor", /1%/.test(meters[0]?.[2] ?? "") && /0 of 14 at floor/.test(meters[0]?.[2] ?? "") && /data-fill="0\.0119"/.test(meters[0]?.[2] ?? ""), meters[0]?.[2]);
    const pct5 = Math.round((5 / N) * 100);
    check("4d: the steps meter reads 5 of N, its %, and 2 partial", new RegExp("5 of " + N).test(meters[1]?.[2] ?? "") && new RegExp(">" + pct5 + "% of the audit steps ran").test(meters[1]?.[2] ?? "") && /2 partial/.test(meters[1]?.[2] ?? ""), meters[1]?.[2]);
    const rich = (await pg("/client/rich.example")).body;
    check("4e: a client with no run record shows no run yet", /no run yet/.test(rich.match(/data-meter="steps">[\s\S]*?<\/div>/)?.[0] ?? ""), "steps meter of rich");
    // 4f: N and n come from the root served: a second root with a 3-step pipeline and a run log of 2 RUN, 1 PARTIAL and 1 step the pipeline does not have
    const root2 = path.join(tmp, "skill2");
    fs.cpSync(path.join(FX, "vtv-shape", "pewp"), path.join(root2, "site-checks", "small.example", ".pewp"), { recursive: true });
    W(path.join(root2, "site-checks", "small.example", ".pewp", "seo-run.json"), { version: 1, steps: [{ id: "a", state: "RUN" }, { id: "b", state: "RUN" }, { id: "c", state: "PARTIAL" }, { id: "gone", state: "RUN" }] });
    W(path.join(root2, "pipeline.json"), { steps: [{ id: "a", station: "x" }, { id: "b", station: "x" }, { id: "c", station: "y" }] });
    const s2 = await mod.startBoardServer({ skillDir: root2, clientsDir: clients, port: 0 }); closers.push(s2);
    const m2 = (await get(s2.port, "/client/small.example")).body.match(/data-meter="steps"[\s\S]*?<\/div>/)?.[0] ?? "";
    check("4f: the steps meter reads N from the pipeline.json of the root served: 2 of 3, 67 %, 1 partial, bar at 2/3, a step the pipeline lacks not counted", /2 of 3/.test(m2) && />67% of the audit steps ran/.test(m2) && /1 partial/.test(m2) && /data-fill="0\.6667"/.test(m2), m2.slice(0, 300));
    check("4g: the steps bar is as full as n of N", new RegExp('data-fill="' + (Math.round((5 / N) * 10000) / 10000) + '"').test(meters[1]?.[2] ?? ""), meters[1]?.[2]);
    // the strip
    const stripN = (html, st) => { const m = new RegExp('data-strip-state="' + st + '"[^>]*>[^<]*<b>(\\d+)</b>').exec(html); return m ? +m[1] : null; };
    const states = ["ok", "gap", "not-collected", "not-built", "cannot-check"], tcount = (ts, st) => ts.filter((t) => t.state === st).length;
    check("5a: the strip counts equal the tile states: at floor 0, gap 4, not collected 9, not built 0, cannot check 1", JSON.stringify(states.map((x) => stripN(vtv, x))) === JSON.stringify([0, 4, 9, 0, 1]) && states.every((x) => stripN(vtv, x) === tcount(vt, x)), JSON.stringify(states.map((x) => [stripN(vtv, x), tcount(vt, x)])));
    const rt = tiles(rich);
    check("5b: the same for a client with a not built site; cannot check is left out when it is 0", JSON.stringify(states.slice(0, 4).map((x) => stripN(rich, x))) === JSON.stringify([3, 1, 9, 1]) && stripN(rich, "cannot-check") === null && states.slice(0, 4).every((x) => stripN(rich, x) === tcount(rt, x)), JSON.stringify(states.map((x) => [stripN(rich, x), tcount(rt, x)])));
    const gp = tiles((await pg("/client/vtv.example?state=gap")).body);
    check("5c: a strip count opens the tiles in that state: ?state=gap lists only the 4 gap tiles", gp.length === 4 && gp.every((t) => t.state === "gap"), JSON.stringify(gp.map((t) => t.id + ":" + t.state)));
    // the tile: state word, the lowest clause as the bar, Fixed by
    const dm = by("demand")?.html ?? "", dsum = dm.match(/<summary>[\s\S]*?<\/summary>/)?.[0] ?? "";
    check("6a: the demand tile's bar is its lowest clause: 1 of 6 services at floor, filled 1/6, not 73 of 150", /data-clause="perService"/.test(dsum) && /1 of 6 services at floor/.test(dsum) && /data-fill="0\.1667"/.test(dsum) && !/73 of 150/.test(dsum), dsum.slice(0, 400));
    check("6b: a tile shows its state word in sentence case and Fixed by its steps", /class="state[^"]*">Gap</.test(dsum) && !/GAP|NOT COLLECTED/.test(vtv.replace(/<style>[\s\S]*?<\/style>/, "")) && /Fixed by: autocomplete-import, demand-bing, search-console, capture-collect/.test(dsum), dsum.slice(0, 300));
    check("6c: Gap and Not collected share one accent class; Ok is neutral; Cannot check and Not built get the neutral mark", /class="state s-short"[^>]*>Gap</.test(vtv) && /class="state s-short"[^>]*>Not collected</.test(vtv) && /class="state s-cc"[^>]*>Cannot check</.test(vtv) && /class="state s-cc"[^>]*>Not built</.test(rich) && /class="state s-ok"[^>]*>At floor</.test(rich), "state classes");
    const au = by("authority")?.html.match(/<summary>[\s\S]*?<\/summary>/)?.[0] ?? "";
    check("6d: Authority with no file shows what it needs, '0 of every one found or planned', not a bare 0", /data-clause="domains">0 of every one found or planned</.test(au), au.slice(0, 300));
    // Gather
    const withG = (ts) => ts.filter((t) => /class="gather"/.test(t.html)).map((t) => t.state).filter((x, i, a) => a.indexOf(x) === i).sort().join(",");
    check("7a: Gather is drawn on every short tile and on no other", withG(vt) === "gap,not-collected" && vt.every((t) => (t.state === "gap" || t.state === "not-collected") === /class="gather"/.test(t.html)) && rt.every((t) => (t.state === "gap" || t.state === "not-collected") === /class="gather"/.test(t.html)), withG(vt));
    check("7b: the Gather label says what and how much from the contract row", />Gather trends: related or rising queries per service, 6 services need 10 each; 0 of 6 at floor</.test(by("trends")?.html ?? "") && />Gather ads: competitors read in both libraries, needs 5; has 0</.test(by("ads")?.html ?? ""), (by("trends")?.html.match(/class="gather"[^>]*>[^<]*/) ?? [""])[0]);
    check("7c: Gather is drawn, not wired: a button of type button with no handler, no link and no form", vt.filter((t) => /class="gather"/.test(t.html)).every((t) => /<button type="button" class="gather"[^>]*aria-disabled="true"/.test(t.html) && !/onclick|<form|<a [^>]*gather/i.test(t.html.slice(t.html.indexOf('class="gather"') - 40))), "gather markup");
    // the detail: every item, the counts per service, the steps, the source, a filter and a count
    const dd = by("demand")?.html ?? "", rows = (h) => (h.match(/<tr data-item/g) ?? []).length;
    check("8a: the demand detail lists all 73 phrases, each with source kind, read date and service, and the count says 73", /data-count="73"/.test(dd) && rows(dd) === 73 && /<td[^>]*data-col="kind">[^<]+/.test(dd) && /<td[^>]*data-col="read">\d{4}-\d{2}-\d{2}/.test(dd) && /<td[^>]*data-col="service">service one/.test(dd), "rows " + rows(dd));
    check("8b: in every tile the rows shown equal the count it says", vt.every((t) => { const c = /data-count="(\d+)"/.exec(t.html); return c && rows(t.html) === +c[1]; }) && rt.every((t) => { const c = /data-count="(\d+)"/.exec(t.html); return c && rows(t.html) === +c[1]; }), vt.map((t) => t.id + ":" + (/data-count="(\d+)"/.exec(t.html)?.[1] ?? "-") + "/" + rows(t.html)).join(" "));
    check("8c: a long list has a filter box and a shown-of count, and is never cut off", /<input type="search"[^>]*data-filter/.test(dd) && /data-shown>73 of 73</.test(dd) && !/more rows|\.\.\. and \d+ more/.test(dd), "filter");
    check("8d: every service shows in the detail with its count against the floor, including the five at 0", (dd.match(/<tr data-service-row/g) ?? []).length === 6 && /data-service-row[^>]*>[\s\S]*?service one[\s\S]*?73/.test(dd) && /service six[\s\S]*?>0</.test(dd), "service rows " + (dd.match(/data-service-row/g) ?? []).length);
    check("8e: the detail names the steps that collected it and the source file by relative name, never a drive path", /Collected by:[^<]*autocomplete-import/.test(dd) && /research\/autocomplete\.json/.test(dd) && !/(?<![A-Za-z0-9])[A-Za-z]:[\\/](?![\\/])/.test(vtv), "steps or source");
    check("8f: every clause of the family shows with its count against its floor", ["distinct", "kinds", "perService"].every((c) => new RegExp('data-clause-row="' + c + '"').test(dd)), "clause rows");
    // scopes
    const one = tiles((await pg("/client/vtv.example?service=" + encodeURIComponent("service one"))).body), two = tiles((await pg("/client/vtv.example?service=" + encodeURIComponent("service two"))).body);
    check("9a: picking service one filters the demand tile to its 73 phrases and its bar to that service", rows(one.find((t) => t.id === "demand").html) === 73 && /service one: 73 of 10/.test(one.find((t) => t.id === "demand").html), "scope one");
    check("9b: picking service two shows 0 rows and 0 of 10 in demand and trends", rows(two.find((t) => t.id === "demand").html) === 0 && /service two: 0 of 10/.test(two.find((t) => t.id === "demand").html) && rows(two.find((t) => t.id === "trends").html) === 0, "scope two");
    check("9c: the scope never changes the tile states or the strip", two.map((t) => t.id + t.state).join() === vt.map((t) => t.id + t.state).join(), "states moved");
    // the condition
    const cond = vtv.match(/<details class="condition">[\s\S]*?<\/details>\s*<\/details>/)?.[0] ?? "";
    check("10: the condition opens into its verdict lines, each opens into the lines it is built from", (cond.match(/<details class="verdict"/g) ?? []).length === 2 && /problem one/.test(cond) && /problem two/.test(cond) && /Short answer here/.test(cond), cond.slice(0, 200));
    // the phone
    const css = vtv.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";
    check("11: at 700 px and below a tile is one compact row of 64 px and the rail becomes the picker", /@media\(max-width:700px\)\{[\s\S]*min-height:64px/.test(css) && /\.rail\{display:none/.test(css), "css");
    check("12: the page is one plain HTML file with no script source and no build step", !/<script[^>]*src=/.test(vtv) && !/https?:\/\/[^"' ]*\.(js|css)/.test(vtv), "external asset");
  } finally { for (const c of closers) { try { await new Promise((r) => c.server.close(r)); } catch { /* closed */ } } rmTmp(tmp); }
  return results;
}

const one = (name, file, from, to, ...expect) => ({ name, patches: [{ file, from, to }], expect });
const MUTANTS = [
  one("the strip counts the other states", "board-app.mjs", "rows.filter((r) => r.state === s).length", "rows.filter((r) => r.state !== s).length", /^5a[a-z]?:/),
  one("the rail is sorted highest score first", "board-app.mjs", "|| a.value - b.value ||", "|| b.value - a.value ||", /^3a[a-z]?:/),
  one("a client with no data is not put last", "board-app.mjs", "Number(a.noData) - Number(b.noData) || ", "", /^3a[a-z]?:/),
  one("Gather is drawn on every tile", "board-app.mjs", "(g ? '<button type=\"button\"", "(true ? '<button type=\"button\"", /^7a[a-z]?:/),
  one("Gather is wired to something", "board-app.mjs", "class=\"gather\" aria-disabled=\"true\">", "class=\"gather\" aria-disabled=\"true\" onclick=\"void 0\">", /^7c[a-z]?:/),
  one("the bar shows the count, not the lowest clause", "board-app.mjs", "esc(lo ? lo.text : \"\")", "esc(row.got.count)", /^6a[a-z]?:/),
  one("partial steps are not shown", "board-app.mjs", "sr.partial + \" partial\"", "0 + \" partial\"", /^4d[a-z]?:/),
  one("the detail cuts the rows at 50", "board-app.mjs", "const items = d.items.map(", "const items = d.items.slice(0, 50).map(", /^8a[a-z]?:/, /^8b[a-z]?:/),
  one("a service pick is ignored", "board-app.mjs", "id: row.id, service, cov: c.cov", "id: row.id, service: null, cov: c.cov", /^9b[a-z]?:/),
  one("the filter box is missing", "board-app.mjs", "<input type=\"search\" data-filter", "<input type=\"text\" data-x", /^8c[a-z]?:/),
  one("not collected has no accent", "board-app.mjs", "s === \"GAP\" || s === \"NOT COLLECTED\" ? \"s-short\"", "s === \"GAP\" ? \"s-short\"", /^6c[a-z]?:/),
  one("the phone row is 96 px", "board-app.mjs", "min-height:64px", "min-height:96px", /^11[a-z]?:/),
  one("a strip link does not filter", "board-app.mjs", "!query.state || stateKey(r.state) === query.state", "true", /^5c[a-z]?:/),
  one("the steps meter reads N from the wrong pipeline.json", "board-app.mjs", 'readJson(path.join(skillDir, "pipeline.json")) ?? readJson(path.join(here, "..", "pipeline.json"))', 'readJson(path.join(here, "..", "pipeline.json"))', /^4f[a-z]?:/),
  one("the steps meter has N typed in", "board-app.mjs", 'sr.n + " of " + sr.N', 'sr.n + " of 47"', /^4f[a-z]?:/),
  one("the steps bar is filled against a typed N", "board-app.mjs", "bar(sr.n == null ? 0 : sr.n / sr.N)", "bar(sr.n == null ? 0 : sr.n / 47)", /^4f[a-z]?:/),
  one("the data bar shows the families at floor, not the score", "board-app.mjs", 'bar(sc.value)', 'bar(sc.atFloor / sc.of)', /^4c[a-z]?:/),
  one("the steps meter percent is against a typed N", "board-app.mjs", "pct(sr.n / sr.N)", "pct(sr.n / 47)", /^4f[a-z]?:/),
  one("cannot check shows at 0", "board-app.mjs", "s !== \"CANNOT CHECK\" || cnt(s) > 0", "true", /^5b[a-z]?:/),
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-client-board-app.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "CLIENT BOARD APP", scenarios, MUTANTS, scriptsDir, argv: A }));
}
