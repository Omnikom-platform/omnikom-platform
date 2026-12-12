// Usage: node test-station-check.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// BROWSE-LIKE-A-PERSON live check: station-check.mjs runs one read per station through the stations' own entry points (reachEngine, typeQuery),
// records every Page.navigate and Target.createTarget URL, the key events, any wall, the exit and its IP class, and writes one markdown table.
// Fakes only: a fake CDP page, a fake wall detector, a fake IP lookup. No network, no browser.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);

// a compact fake browser: start page -> results page (an ad, a look-alike, the real result) -> engine page with its own box
function fakePage(m, spec) {
  const st = { mode: "blank", href: "about:blank", host: "", typed: "", sel: false, focus: false };
  const items = () => [
    { i: 0, host: spec.host, path: "/aclk", ad: true, form: false },
    { i: 1, host: spec.host + ".evil.example", path: spec.path || "/", ad: false, form: false },
    { i: 2, host: spec.host, path: spec.path || "/", ad: false, form: false },
  ].map((x) => ({ ...x, x: 100, y: 200 + x.i * 50 }));
  return {
    st,
    async send(method, p = {}) {
      if (method === "Page.navigate") { st.href = p.url; if (/^edge:\/\/newtab/.test(p.url)) { st.mode = "start"; st.host = "newtab"; } else { st.mode = "engine"; st.host = new URL(p.url).host; } return {}; }
      if (method === "Input.dispatchKeyEvent") {
        if (p.type === "keyDown" && p.key === "a" && (p.modifiers & 2)) { st.sel = true; return {}; }
        if (p.type === "keyDown" && p.key === "Backspace") { st.typed = st.sel ? "" : st.typed.slice(0, -1); st.sel = false; return {}; }
        if (p.type === "keyDown" && p.key !== "Enter" && p.text && st.focus) { if (st.sel) { st.typed = ""; st.sel = false; } st.typed += p.text; }
        if (p.type === "keyDown" && p.key === "Enter" && st.focus && st.mode === "start") { st.mode = "results"; st.host = "www.bing.com"; st.href = "https://www.bing.com/search?q=" + encodeURIComponent(st.typed); st.focus = false; }
        return {};
      }
      if (method === "Input.dispatchMouseEvent") {
        if (p.type === "mousePressed") {
          if (p.y === 80) { st.focus = true; st.typed = ""; }
          else if (st.mode === "results") { const it = items().find((x) => x.y === p.y); if (it) { st.mode = "engine"; st.host = it.host; st.href = "https://" + it.host + (it.path || "/"); st.focus = false; } }
        }
        return {};
      }
      if (method === "Runtime.evaluate") {
        const e = String(p.expression || "");
        try { new vm.Script(e); } catch { return { result: { value: null } }; }
        if (e === m.EXPR_LOC) return { result: { value: { href: st.href, host: st.host } } };
        if (e === m.EXPR_BOX) return { result: { value: st.mode === "blank" ? null : { x: 400, y: 80 } } };
        if (e === m.EXPR_BOXVALUE) return { result: { value: st.typed } };
        if (e === m.EXPR_RESULTS) return { result: { value: st.mode === "results" ? items().map(({ x, y, ...r }) => r) : [] } };
        const mm = /document\.querySelectorAll\("a\[href\]"\)\[(\d+)\]/.exec(e);
        if (mm) { const it = items()[Number(mm[1])]; return { result: { value: it ? { x: it.x, y: it.y } : null } }; }
        return { result: { value: null } };
      }
      return {};
    },
  };
}

async function scenarios(dir) {
  const results = [], check = checker(results);
  const sc = await import(pathToFileURL(path.join(dir, "station-check.mjs")).href + "?" + Math.random());
  const m = await import(pathToFileURL(path.join(dir, "lib-reach-engine.mjs")).href + "?" + Math.random());
  const sleep = async () => {};
  const base = { query: "emergency plumber", name: "Acme Plumbing Example", exit: "us-exit-1", rand: () => 0.5, sleep, signals: {} };
  const realRead = (st) => fakePage(m, m.ENGINES[st.engine]);
  const cells = (table) => table.split("\n").filter((l) => l.startsWith("|")).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));

  // 1 the whole sweep through the real reachEngine and typeQuery on the fake page: every station, no built link, no flag, 7 columns
  const ok = await sc.checkStations({ ...base, openConn: async (st) => realRead(st), detectWall: async () => null, ipClass: async () => "residential" }).catch((e) => ({ crash: String(e.message), rows: [], table: "", flags: -1 }));
  const t1 = cells(ok.table || "");
  check("case1 one row per station: 13 stations plus the header and the rule line", (ok.rows || []).length === 13 && t1.length === 15, JSON.stringify([(ok.rows || []).length, t1.length, ok.crash]));
  check("case1 header has the 7 columns in order", JSON.stringify(t1[0]) === JSON.stringify(["Station", "Reached how", "Typed", "Built link seen", "Wall", "Exit", "IP class"]), JSON.stringify(t1[0]));
  check("case1 the stations are the ones the owner named", ["Google web", "Google index", "Google Maps", "Google Trends", "Ads Transparency", "Bing", "Bing Maps", "Yelp", "BBB", "Trustpilot", "FB Ads Library", "ChatGPT", "Gemini"].every((n, i) => (ok.rows[i] || {}).station && ok.rows[i].station.startsWith(n)), JSON.stringify((ok.rows || []).map((r) => r.station)));
  check("case1 a clean fake sweep: built link none, wall none, no flag", (ok.rows || []).every((r) => r.built.length === 0 && r.wall === null && !r.flags.length) && ok.flags === 0, JSON.stringify((ok.rows || []).map((r) => r.flags)));
  check("case1 every row names the exit and the IP class", t1.slice(2).every((r) => r[5] === "us-exit-1" && r[6] === "residential"), JSON.stringify(t1.slice(2, 4)));
  check("case1 the built-link cell says none and the typed cell counts key events", t1[2] && t1[2][3] === "none" && /keys/.test(t1[2][2]), JSON.stringify(t1[2]));
  check("case1 the table carries the typed word and the picked host in reached how", t1[2] && /google/.test(t1[2][1]) && /www\.google\.com/.test(t1[2][1]), JSON.stringify(t1[2]));

  // 2 a built link: a station that navigates to a built URL, and one that opens a target on it
  const thenSend = (...call) => async (conn, st, o) => { const r = await sc.readStation(conn, st, o); await conn.send(...call); return r; };
  const bad = await sc.checkStations({ ...base, only: ["trends"], openConn: async (st) => realRead(st), readStation: thenSend("Page.navigate", { url: "https://www.example.org/search?q=built" }), detectWall: async () => null, ipClass: async () => "residential" }).catch((e) => ({ crash: String(e.message), rows: [], flags: -1 }));
  const bb = (bad.rows || [])[0] || { built: [], flags: [] };
  check("case2 a Page.navigate to a built link is listed and flagged", bb.built.some((u) => /search\?q=built/.test(u)) && bb.flags.includes("built link") && bad.flags === 1, JSON.stringify([bb.built, bb.flags, bad.crash]));
  const tg = await sc.checkStations({ ...base, only: ["yelp"], openConn: async (st) => realRead(st), readStation: thenSend("Target.createTarget", { url: "https://www.example.org/find?x=1" }), detectWall: async () => null, ipClass: async () => "residential" }).catch((e) => ({ rows: [], crash: String(e.message) }));
  check("case2 a Target.createTarget on a built link is listed and flagged", ((tg.rows || [])[0] || { built: [] }).built.some((u) => /example\.org\/find/.test(u)), JSON.stringify(tg.rows));
  const blank = await sc.checkStations({ ...base, only: ["bbb"], openConn: async (st) => realRead(st), readStation: thenSend("Target.createTarget", { url: "about:blank" }), detectWall: async () => null, ipClass: async () => "residential" }).catch((e) => ({ rows: [], crash: String(e.message) }));
  check("case2 the browser's own start page and about:blank are not built links", ((blank.rows || [])[0] || { built: ["x"] }).built.length === 0 && blank.rows[0].flags.length === 0, JSON.stringify(blank.rows));

  // 3 a missing key event: the phrase set by Input.insertText instead of one key event per character
  const noKeys = await sc.checkStations({ ...base, only: ["google"], openConn: async (st) => realRead(st), readStation: async (conn) => { await conn.send("Input.insertText", { text: "google" }); return { reach: { ok: true, host: "www.google.com" }, tq: { ok: true, matched: true }, phrase: "emergency plumber" }; }, detectWall: async () => null, ipClass: async () => "residential" }).catch((e) => ({ rows: [], crash: String(e.message) }));
  const nk = (noKeys.rows || [])[0] || { flags: [], typed: "" };
  check("case3 fewer key events than characters is flagged", nk.flags.includes("missing key event") && /MISSING KEY EVENTS \(0 of 23\)/.test(nk.typed), JSON.stringify([nk.flags, nk.typed, noKeys.crash]));

  // 4 a wall: held and cleared are both shown, and a held wall is flagged
  const wallRun = async (w) => sc.checkStations({ ...base, only: ["maps"], openConn: async (st) => realRead(st), detectWall: async () => w, ipClass: async () => "data-centre" }).catch((e) => ({ rows: [], crash: String(e.message) }));
  const held = await wallRun({ kind: "robot-check", cleared: false }), clr = await wallRun({ kind: "429", cleared: true });
  check("case4 a held wall is in the table and flagged", /robot-check held/.test(cells(held.table || "")[2]?.[4] || "") && held.rows[0].flags.includes("wall"), JSON.stringify(held.rows));
  check("case4 a cleared wall is in the table and not flagged", /429 cleared/.test(cells(clr.table || "")[2]?.[4] || "") && !clr.rows[0].flags.includes("wall"), JSON.stringify(clr.rows));
  check("case4 the IP class sits next to the wall", cells(held.table || "")[2]?.[6] === "data-centre", JSON.stringify(cells(held.table || "")[2]));

  // 5 IP class
  check("case5 classifyIp: a hosting org is a data-centre, a carrier is mobile, an ISP is residential", sc.classifyIp({ org: "AS16509 Amazon.com, Inc." }) === "data-centre" && sc.classifyIp({ org: "AS21928 T-Mobile USA, Inc." }) === "mobile" && sc.classifyIp({ org: "AS7922 Comcast Cable Communications" }) === "residential", JSON.stringify([sc.classifyIp({ org: "AS16509 Amazon.com, Inc." }), sc.classifyIp({ org: "AS21928 T-Mobile USA, Inc." }), sc.classifyIp({ org: "AS7922 Comcast Cable Communications" })]));
  check("case5 classifyIp: no answer is unknown", sc.classifyIp(null) === "unknown" && sc.classifyIp({}) === "unknown", "");
  const unk = await sc.checkStations({ ...base, only: ["trends"], openConn: async (st) => realRead(st), detectWall: async () => null, ipClass: async () => null }).catch((e) => ({ rows: [], crash: String(e.message) }));
  check("case5 an exit with no IP class shows unknown and is flagged", (unk.rows[0] || {}).ipClass === "unknown" && (unk.rows[0] || { flags: [] }).flags.includes("IP class"), JSON.stringify(unk.rows));

  // 6 a station that cannot be reached is shown with the reason, and a reader that throws does not stop the sweep
  const boom = await sc.checkStations({ ...base, only: ["bing", "yelp"], openConn: async (st) => { if (st.id === "bing") throw new Error("no tab"); return realRead(st); }, detectWall: async () => null, ipClass: async () => "residential" }).catch((e) => ({ rows: [], crash: String(e.message) }));
  check("case6 a thrown error is one flagged row and the next station still runs", boom.rows.length === 2 && /no tab/.test(boom.rows[0].reached) && boom.rows[0].flags.includes("not reached") && boom.rows[1].flags.length === 0, JSON.stringify(boom.rows));

  // 7 the script holds no built engine link and no browser launch
  const src = fs.readFileSync(path.join(dir, "station-check.mjs"), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l));
  const bad7 = src.filter((l) => /https?:\/\/(?!127\.0\.0\.1|localhost)/.test(l) && !/ipinfo\.io/.test(l));
  check("case7 the script has no URL line except the IP lookup", bad7.length === 0, JSON.stringify(bad7.slice(0, 3)));
  return results;
}

const SC = "station-check.mjs";
const MUTANTS = [
  { name: "s1 built-link detection off", patches: [{ file: SC, from: "const BUILT_ON = true;", to: "const BUILT_ON = false;" }], expect: [/^case2 a Page\.navigate/, /^case2 a Target\.createTarget/] },
  { name: "s2 IP class column missing", patches: [{ file: SC, from: "const IP_ON = true;", to: "const IP_ON = false;" }], expect: [/^case1 every row names the exit/, /^case1 header has the 7 columns/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-station-check.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "STATION CHECK", scenarios, MUTANTS, scriptsDir, argv: A }));
}