// Usage: node test-browse-readers.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// BROWSE-LIKE-A-PERSON B3C (owner 2026-12-12: "use the search boxes that are inside the browser ... use normal phrases, not links"): read-bing.mjs and local-grid.mjs
// reach the engine by its name, type the phrases of the sheet and wait for "sheet ok". Fakes only: a fake driver records every call; no browser, no network.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, W, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
const T = async (fn) => { try { return await fn(); } catch (e) { return [false, "threw: " + (e && e.message)]; } };
const PACE = { tabsAtOnce: 1, afterLoadSeconds: 3, gapSeconds: 45, maxPagesPerRun: 30 };
const DESC = { result: "li.b_algo", link: "h2 a", title: "h2" };
const HOST = "browse-readers.test";

// a sheet in a run folder: lines of { engine, phrase, place }; ok = write the "sheet ok" mark
async function sheet(dir, pewp, lines, ok) {
  const ps = await imp(dir, "lib-phrase-sheet.mjs"), tpl = ps.loadTemplates(path.join(dir, "phrase-templates.json"));
  const full = lines.map((l, i) => ({ engine: l.engine, kind: "query", template: "t" + i, phrase: l.phrase, audience: "buy", place: l.place || "", vars: { place: { value: l.place || "x", source: "answers.places[0]" } } }));
  const counts = Object.fromEntries(Object.keys(tpl.caps).map((e) => [e, full.filter((l) => l.engine === e).length]));
  ps.writeSheet(pewp, { lines: full, missing: [], dropped: [], counts, caps: tpl.caps, probe: {} });
  if (ok) ps.markOk(pewp, tpl);
}
const fixture = (tmp, n) => {
  const cwd = path.join(tmp, n), pewp = path.join(cwd, "site-checks", HOST, ".pewp");
  W(path.join(pewp, "business.json"), { name: "Browse Readers Realty", domain: HOST, market: { country: "US", language: "en" }, locations: [{ serviceArea: ["Tracy, CA"] }] });
  W(path.join(pewp, "captures", "local", "grid", "cities.json"), [{ city: "Tracy, CA", lat: 37.73, lng: -121.42, source: "a public map", readAt: "2026-12-01" }]);
  return { cwd, pewp, serp: path.join(pewp, "captures", "serp") };
};
const page = (n) => ({ href: "https://x.test/", title: "x", status: 200, bodyText: "results", blocks: [{ url: "https://site" + n + "-a.test/", title: "A" + n }], related: [], asks: [], footer: "Tracy" });

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("browse-readers");
  const mod = await imp(dir, "read-bing.mjs"), ace = await import(pathToFileURL(path.join(dir, "lib-ask-pace.mjs")).href), reach = await imp(dir, "lib-reach-engine.mjs");
  const pf = path.join(tmp, "pages.json"); W(pf, { pace: PACE, bing: { selectors: DESC } });
  async function drive(f) {
    const log = { opened: [], reached: [], typed: [], connects: 0, slept: [] }, lines = [];
    const saved = { ...mod.drv }, savedSleep = ace.io.sleep;
    mod.drv.workPort = async () => 9222;
    mod.drv.launch = async (o, work) => work(null, { port: 9222 });   // CHROME-SWAP: read-bing launches a warm Chrome of the pool (withWarmEdge); faked, so a test never leases a real profile or starts a browser
    mod.drv.connect = async () => { log.connects++; return { close() {}, send: async () => ({}), listeners: new Set() }; };
    mod.drv.openPlain = async (c, url) => { log.opened.push(url); return { sessionId: "s", targetId: "t" + log.opened.length }; };
    mod.drv.reach = async (c, tab, name) => { log.reached.push(name); return { ok: true, host: "www.bing.com" }; };
    mod.drv.type = async (c, tab, query) => { log.typed.push(query); return { ok: true, matched: true }; };
    mod.drv.evalIn = async () => page(log.typed.length);
    mod.drv.closePage = async () => {};
    mod.drv.recover = async (c, tab) => ({ outcome: { cleared: false }, tab });
    ace.io.sleep = async (ms) => { log.slept.push(ms); };   // records each wait read-bing ASKS for (R4), returns at once
    try { const r = await mod.run([HOST === "" ? "" : "https://" + HOST + "/", "--cwd", f.cwd, "--pages-file", pf], { out: (l) => lines.push(l) }); return { ...r, lines, last: lines[lines.length - 1] || "", log }; }
    finally { Object.assign(mod.drv, saved); ace.io.sleep = savedSleep; }
  }
  try {
    { const [ok, detail] = await T(async () => {
      const f = fixture(tmp, "b-nosheetok");
      await sheet(dir, f.pewp, [{ engine: "bing", phrase: "homes for sale tracy", place: "Tracy" }], false);
      const x = await drive(f);
      return [x.code === 3 && x.log.connects === 0 && x.log.opened.length === 0 && x.log.typed.length === 0 && /sheet not ok|no phrase sheet/.test(x.lines.join("\n")), JSON.stringify({ code: x.code, lines: x.lines, log: x.log })];
    }); check("R1: with no 'sheet ok' read-bing BLOCKS: exit 3, no browser connected, no tab, nothing typed", ok, detail); }

    { const [ok, detail] = await T(async () => {
      const f = fixture(tmp, "b-sheetok");
      const want = [{ engine: "bing", phrase: "homes for sale tracy", place: "Tracy" }, { engine: "bing", phrase: "realtor near tracy", place: "Tracy" }, { engine: "google", phrase: "google only phrase", place: "Tracy" }];
      await sheet(dir, f.pewp, want, true);
      const ps = await imp(dir, "lib-phrase-sheet.mjs");
      const sheetQ = ps.sheetPhrases(f.pewp, "bing").map((l) => l.phrase);
      const x = await drive(f);
      const bad = [];
      if (x.code !== 0) bad.push("exit " + x.code + " " + JSON.stringify(x.lines));
      if (JSON.stringify(x.log.typed) !== JSON.stringify(sheetQ) || sheetQ.length !== 2) bad.push("typed " + JSON.stringify(x.log.typed) + " vs sheet " + JSON.stringify(sheetQ));
      if (JSON.stringify(x.log.opened) !== JSON.stringify([reach.START_PAGE])) bad.push("the tab opened on " + JSON.stringify(x.log.opened));
      if (JSON.stringify(x.log.reached) !== JSON.stringify(["bing"])) bad.push("reached " + JSON.stringify(x.log.reached));
      if (x.log.opened.concat(x.log.typed).some((u) => /https?:\/\//.test(u))) bad.push("a link was used");
      return [bad.length === 0, bad.join(" | ")];
    }); check("R2: with 'sheet ok' read-bing opens the start page only, reaches bing by name once, and types exactly the bing phrases of the sheet", ok, detail); }

    { const [ok, detail] = await T(async () => {
      const f = fixture(tmp, "b-pace");
      await sheet(dir, f.pewp, [{ engine: "bing", phrase: "homes for sale tracy", place: "Tracy" }, { engine: "bing", phrase: "realtor near tracy", place: "Tracy" }], true);
      const x = await drive(f);
      // the order of read-bing.mjs: phrase 1 = after-load wait; phrase 2 = gap before the next load, then after-load wait (a stubbed io.sleep must still be ASKED for these)
      const want = [PACE.afterLoadSeconds * 1000, PACE.gapSeconds * 1000, PACE.afterLoadSeconds * 1000];
      return [x.code === 0 && JSON.stringify(x.log.slept) === JSON.stringify(want), "exit " + x.code + " asked for waits (ms) " + JSON.stringify(x.log.slept) + " vs wanted " + JSON.stringify(want)];
    }); check("R4: read-bing ASKS for its waits with the live values: afterLoad 3000 ms, then the 45000 ms gap and afterLoad 3000 ms again (the sleep stub records, never skips the ask)", ok, detail); }

    { const [ok, detail] = await T(async () => {
      const f = fixture(tmp, "b-nolink"), bad = [];
      const s = fs.readFileSync(path.join(dir, "read-bing.mjs"), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
      if (/bing\.com\/search|Page\.navigate|addressOf/.test(s)) bad.push("read-bing.mjs still builds or loads a Bing address");
      if (!/sheetPhrases\(/.test(s)) bad.push("read-bing.mjs does not read the sheet");
      return [bad.length === 0, bad.join(" | ")];
    }); check("R3: read-bing.mjs builds no Bing address, has no Page.navigate and reads the sheet", ok, detail); }

    { const [ok, detail] = await T(async () => {
      const f = fixture(tmp, "g-nosheetok"), g = await imp(dir, "local-grid.mjs");
      await sheet(dir, f.pewp, [{ engine: "maps", phrase: "homes near Tracy", place: "Tracy" }], false);
      const r = g.runGridPlan("https://" + HOST + "/", { cwd: f.cwd, log: () => {} });
      return [r.status === "blocked" && /sheet not ok|WAIT|BLOCKED/.test(JSON.stringify(r.blocked)), JSON.stringify(r).slice(0, 400)];
    }); check("L1: with no 'sheet ok' the grid plan is blocked, no request is made", ok, detail); }

    { const [ok, detail] = await T(async () => {
      const f = fixture(tmp, "g-sheetok"), g = await imp(dir, "local-grid.mjs"), ps = await imp(dir, "lib-phrase-sheet.mjs");
      await sheet(dir, f.pewp, [{ engine: "maps", phrase: "homes near Tracy", place: "Tracy" }, { engine: "maps", phrase: "realtor near Tracy", place: "Tracy" }, { engine: "bing", phrase: "bing only", place: "Tracy" }], true);
      const want = ps.sheetPhrases(f.pewp, "maps").map((l) => l.phrase);
      const r = g.runGridPlan("https://" + HOST + "/", { cwd: f.cwd, n: 1, log: () => {} });
      const got = [...new Set((r.plan?.requests || []).map((q) => q.query))];
      const bad = [];
      if (r.status !== "ok" || JSON.stringify(got) !== JSON.stringify(want) || want.length !== 2) bad.push("queries " + JSON.stringify(got) + " vs sheet " + JSON.stringify(want) + " status " + r.status);
      // owner 2026-12-12 16:52 restored the map grid at each point's own location (local-grid.mjs:76 mapsUrl = searchUrl(query, p.lat, p.lng, 14), exempt in lib-browse-guard): the one link a request may carry is that mapsUrl, with the point's @lat,lng,14z; no other field holds a link
      if ((r.plan?.requests || []).some((q) => { const { mapsUrl, ...rest } = q; return /https?:/.test(JSON.stringify(rest)) || typeof mapsUrl !== "string" || !mapsUrl.includes("@" + q.point.lat + "," + q.point.lng + ",14z"); })) bad.push("a request carries a link other than its own point's mapsUrl, or its mapsUrl lacks @lat,lng,14z");
      const s = fs.readFileSync(path.join(dir, "local-grid.mjs"), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
      if (/google\.com\/maps/.test(s)) bad.push("local-grid.mjs still builds a Maps address");
      return [bad.length === 0, bad.join(" | ")];
    }); check("L2: with 'sheet ok' the grid plan asks exactly the maps phrases of the sheet for the city, and the only link a request carries is its own point's map address", ok, detail); }
  } finally { rmTmp(tmp); }
  return results;
}

const MUTANTS = [
  { name: "m1 read-bing takes its queries from nowhere but the request file again", patches: [{ file: "read-bing.mjs", from: "lines = sheetPhrases(ctx.pewp, \"bing\");", to: "lines = [];" }], expect: [/^R2:/] },
  { name: "m2 read-bing opens a Bing link again", patches: [{ file: "read-bing.mjs", from: "tab = await drv.openPlain(cdp, START_PAGE);", to: "tab = await drv.openPlain(cdp, \"https://www.bing.com/\");" }], expect: [/^R2:/] },
  { name: "m3 the grid plan does not wait for sheet ok", patches: [{ file: "local-grid.mjs", from: "try { phrases = sheetPhrases(loc.pewp, \"maps\")", to: "try { phrases = [].concat([])" }], expect: [/^L1:|^L2:/] },
  { name: "m4 the grid request's map address loses its point (lat,lng dropped)", patches: [{ file: "local-grid.mjs", from: "mapsUrl: searchUrl(query, p.lat, p.lng, 14)", to: "mapsUrl: searchUrl(query)" }], expect: [/^L2:/] },
  { name: "m5 a second link rides on a grid request (the query field)", patches: [{ file: "local-grid.mjs", from: "language, location: fmtLoc(p.lat, p.lng, pc.city), mapsUrl:", to: "language, searchLink: \"https://www.google.com/search?q=x\", location: fmtLoc(p.lat, p.lng, pc.city), mapsUrl:" }], expect: [/^L2:/] },
  { name: "m6 read-bing stops asking for the gap wait before the next load", patches: [{ file: "read-bing.mjs", from: "if (i > 0) await pause(pace.gapSeconds, \"gap before the next load\");", to: "if (i > 0) { /* no gap */ }" }], expect: [/^R4:/] },
  { name: "m7 read-bing stops asking for the after-load wait", patches: [{ file: "read-bing.mjs", from: "await pause(pace.afterLoadSeconds, \"after load\");", to: "/* no after-load wait */" }], expect: [/^R4:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-browse-readers.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "BROWSE READERS (B3C)", scenarios, MUTANTS, scriptsDir, argv: A }));
}
