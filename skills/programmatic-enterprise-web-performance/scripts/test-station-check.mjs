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
      if (method === "Page.navigate") { st.href = p.url; if (/^chrome:\/\/newtab/.test(p.url)) { st.mode = "start"; st.host = "newtab"; } else { st.mode = "engine"; st.host = new URL(p.url).host; } return {}; }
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
  check("case2 the table cell of a built link names it after BUILT LINK", /^BUILT LINK: .*search\?q=built/.test(cells(bad.table || "")[2]?.[3] || ""), JSON.stringify(cells(bad.table || "")[2]));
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

  // 5 IP class: the cell names its source (the lookup's org name); an org name outside the known class lists is marked a guess
  const ipc = [sc.classifyIp({ org: "AS16509 Amazon.com, Inc." }), sc.classifyIp({ org: "AS21928 T-Mobile USA, Inc." }), sc.classifyIp({ org: "AS7922 Comcast Cable Communications" }), sc.classifyIp({ org: "AS64500 Example Regional Telecom" })];
  check("case5 classifyIp: a hosting org is a data-centre, a carrier is mobile, a known ISP is residential, each with the org name", /^data-centre \(.*Amazon/.test(ipc[0]) && /^mobile \(.*T-Mobile/.test(ipc[1]) && /^residential \(.*Comcast/.test(ipc[2]) && !/guess/.test(ipc[0] + ipc[1] + ipc[2]), JSON.stringify(ipc));
  check("case5 classifyIp: an org that matches no known class says guess and still names the org", /guess/.test(ipc[3]) && /Example Regional Telecom/.test(ipc[3]), JSON.stringify(ipc[3]));
  check("case5 classifyIp: no answer is unknown", sc.classifyIp(null) === "unknown" && sc.classifyIp({}) === "unknown", "");
  const unk = await sc.checkStations({ ...base, only: ["trends"], openConn: async (st) => realRead(st), detectWall: async () => null, ipClass: async () => null }).catch((e) => ({ rows: [], crash: String(e.message) }));
  check("case5 an exit with no IP class shows unknown and is flagged", (unk.rows[0] || {}).ipClass === "unknown" && (unk.rows[0] || { flags: [] }).flags.includes("IP class"), JSON.stringify(unk.rows));


  // 5b the lookup's own flags are named as the source, and a carrier / hosting org name wins over a flag-less lookup
  const fl = [sc.classifyIp({ mobile: true, org: "Example" }), sc.classifyIp({ hosting: true, org: "AS7922 Comcast Cable" }), sc.classifyIp({ org: "AS64501 Example Wireless Services" }), sc.classifyIp({ org: "AS64502 Example Hosting Inc" })];
  check("case5 classifyIp: the lookup's own flags are named as the source", /^mobile \(lookup mobile flag\)$/.test(fl[0]) && /^data-centre \(lookup hosting flag\)$/.test(fl[1]), JSON.stringify(fl));
  check("case5 classifyIp: an org name with a carrier word is mobile, with a hosting word a data-centre", /^mobile \(.*Wireless/.test(fl[2]) && /^data-centre \(.*Hosting/.test(fl[3]), JSON.stringify(fl));
  const ipc2 = [sc.classifyIp({ org: "AS20115 Charter Communications" }), sc.classifyIp({ org: "AS701 Verizon Business" })];
  check("case5 classifyIp: other known ISPs are residential", ipc2.every((x) => /^residential \(/.test(x)), JSON.stringify(ipc2));

  // 3b a box that does not hold the query is shown and flagged
  const mm3 = await sc.checkStations({ ...base, only: ["google"], openConn: async (st) => realRead(st), readStation: async (conn, st, o) => { const r = await sc.readStation(conn, st, o); return { ...r, tq: { ok: true, matched: false } }; }, detectWall: async () => null, ipClass: async () => "residential" }).catch((e) => ({ rows: [], crash: String(e.message) }));
  check("case3 a box that does not hold the query shows BOX MISMATCH and is flagged", /BOX MISMATCH/.test((mm3.rows[0] || {}).typed || "") && (mm3.rows[0] || { flags: [] }).flags.includes("box mismatch"), JSON.stringify([mm3.rows, mm3.crash]));

  // 6 a station that cannot be reached is shown with the reason, and a reader that throws does not stop the sweep
  const boom = await sc.checkStations({ ...base, only: ["bing", "yelp"], openConn: async (st) => { if (st.id === "bing") throw new Error("no tab"); return realRead(st); }, detectWall: async () => null, ipClass: async () => "residential" }).catch((e) => ({ rows: [], crash: String(e.message) }));
  check("case6 a thrown error is one flagged row and the next station still runs", boom.rows.length === 2 && /no tab/.test(boom.rows[0].reached) && boom.rows[0].flags.includes("not reached") && boom.rows[1].flags.length === 0, JSON.stringify(boom.rows));

  // 8 the default wall detector is the collector's own ladder (recoverWall): a wall is looked at, recovered the sanctioned way, and its kind and result are shown
  const wallPage = (m, spec, cfg) => {
    const base = fakePage(m, spec), s = { up: true, clicks: 0, reloads: 0, restarts: 0, ...cfg };
    return { s, async send(method, p = {}) {
      if (method === "Input.dispatchMouseEvent" && p.y >= 700) { if (p.type === "mousePressed") { s.clicks++; if (s.clearOn === "click" && s.box) s.up = false; } return {}; }
      if (method === "Page.reload") { s.reloads++; if (s.clearOn === "reload") s.up = false; return {}; }
      if (method === "Runtime.evaluate") {
        const e = String(p.expression || "");
        if (/responseStatus/.test(e)) return { result: { value: s.up ? s.status || 200 : 200 } };
        if (/bframe/.test(e)) return { result: { value: s.up && s.image ? true : false } };
        if (/querySelector\('iframe/.test(e)) return { result: { value: s.up && s.box ? s.box : null } };
        if (/document\.body \? document\.body\.innerText\.slice\(0,2000\)/.test(e)) return { result: { value: s.up ? s.text : "Search results" } };
      }
      return base.send(method, p);
    } };
  };
  const wallOnly = async (cfg, id = "maps") => { let pg; const r = await sc.checkStations({ ...base, only: [id], openConn: async (st) => (pg = wallPage(m, m.ENGINES[st.engine], cfg)), ipClass: async () => "residential" }).catch((e) => ({ rows: [], table: "", crash: String(e.message) })); return { r, row: (r.rows || [])[0] || { wall: "x", flags: [] }, s: pg && pg.s, cell: cells(r.table || "")[2]?.[4] || "" }; };
  const box = { x: 400, y: 700, width: 300, height: 70, w: 300, h: 70 };
  const w1 = await wallOnly({ text: "Verify you are human", box, clearOn: "click" });
  check("case8 a checkbox wall the click clears shows 'checkbox cleared', one click, no flag", w1.cell === "checkbox cleared" && w1.s.clicks === 1 && !w1.row.flags.includes("wall"), JSON.stringify([w1.cell, w1.s, w1.row.flags, w1.r.crash]));
  const w2 = await wallOnly({ text: "Verify you are human", image: true, box, clearOn: "click" });
  check("case8 an image grid shows 'image grid held', is flagged, and is never clicked or reloaded", w2.cell === "image grid held" && w2.s.clicks === 0 && w2.s.reloads === 0 && w2.row.flags.includes("wall"), JSON.stringify([w2.cell, w2.s, w2.row.flags, w2.r.crash]));
  const w3 = await wallOnly({ text: "Too many requests", status: 429, clearOn: "reload" });
  check("case8 a 429 the hard reload clears shows '429 cleared'", w3.cell === "429 cleared" && w3.s.reloads === 1 && w3.s.clicks === 0 && !w3.row.flags.includes("wall"), JSON.stringify([w3.cell, w3.s, w3.row.flags, w3.r.crash]));
  const w4 = await wallOnly({ text: "Just a moment...", clearOn: "never" });
  check("case8 a wall with no checkbox shows 'no-checkbox held' and no click", w4.cell === "no-checkbox held" && w4.s.clicks === 0 && w4.row.flags.includes("wall"), JSON.stringify([w4.cell, w4.s, w4.row.flags, w4.r.crash]));
  const w5 = await wallOnly({ up: false, text: "", clearOn: "never" });
  check("case8 a clean page shows wall none and no reload", w5.cell === "none" && w5.row.wall === null && w5.s.reloads === 0 && w5.s.clicks === 0, JSON.stringify([w5.cell, w5.s, w5.r.crash]));
  const w6 = await wallOnly({ text: "Verify you are human", box, clearOn: "never" });
  check("case8 a checkbox wall that stays shows 'checkbox held' after at most 2 clicks", w6.cell === "checkbox held" && w6.s.clicks === 2 && w6.row.flags.includes("wall"), JSON.stringify([w6.cell, w6.s, w6.r.crash]));


  // 9 BROWSE-STATIONHANG: a station that never ends is one TIMEOUT row naming the step; the next station still runs; each row is printed when it ends
  const hangConn = (st, hangOn) => { const pg = realRead(st); return { async send(method, p) { if (method === hangOn) return new Promise(() => {}); return pg.send(method, p); } }; };
  const firing = (id) => (ms, st) => (st.id === id ? new Promise((r) => setTimeout(r, 30)) : new Promise(() => {}));
  const noEnd = new Promise((r) => setTimeout(() => r({ rows: [], table: "", crash: "the sweep never ended (3 s)" }), 3000));
  const hung = await Promise.race([sc.checkStations({ ...base, only: ["google", "bing"], capMs: 90000, capTimer: firing("google"), openConn: async (st) => (st.id === "google" ? hangConn(st, "Input.dispatchMouseEvent") : realRead(st)), detectWall: async () => null, ipClass: async () => "residential" }).catch((e) => ({ rows: [], table: "", crash: String(e.message) })), noEnd]);
  check("case9 a station that never ends is a TIMEOUT row naming the cap and the step", /^TIMEOUT after 90 s at .*Input\.dispatchMouseEvent/.test((hung.rows[0] || {}).reached || "") && (hung.rows[0] || { flags: [] }).flags.includes("timeout"), JSON.stringify([hung.rows[0], hung.crash]));
  check("case9 the next station still runs after a TIMEOUT row and is clean", hung.rows.length === 2 && hung.rows[1].flags.length === 0 && /bing/i.test(hung.rows[1].station), JSON.stringify([hung.rows.map((r) => r.flags), hung.crash]));
  check("case9 the TIMEOUT row shows in the table", /TIMEOUT after 90 s/.test(cells(hung.table || "")[2]?.[1] || ""), JSON.stringify(cells(hung.table || "")[2]));
  const ev = [];
  await sc.checkStations({ ...base, only: ["google", "bing"], onRow: (r) => ev.push("row:" + r.id), openConn: async (st) => { ev.push("open:" + st.id); return realRead(st); }, detectWall: async () => null, ipClass: async () => "residential" }).catch(() => {});
  check("case9 each row is handed out when its station ends, before the next station opens", JSON.stringify(ev) === JSON.stringify(["open:google", "row:google", "open:bing", "row:bing"]), JSON.stringify(ev));
  const tr = [];
  await sc.checkStations({ ...base, only: ["yelp"], trace: (l) => tr.push(l), openConn: async (st) => realRead(st), detectWall: async () => null, ipClass: async () => "residential" }).catch(() => {});
  check("case9 the trace names the station and each CDP step", tr.length > 10 && tr.every((l) => /^yelp /.test(l)) && tr.some((l) => /Input\.dispatchKeyEvent/.test(l)) && tr.some((l) => /phase reach/.test(l)), JSON.stringify(tr.slice(0, 4)));

  // 7 the script holds no built engine link and no browser launch
  const src = fs.readFileSync(path.join(dir, "station-check.mjs"), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l));
  const bad7 = src.filter((l) => /https?:\/\/(?!127\.0\.0\.1|localhost)/.test(l) && !/ipinfo\.io/.test(l));
  check("case7 the script has no URL line except the IP lookup", bad7.length === 0, JSON.stringify(bad7.slice(0, 3)));
  return results;
}

const SC = "station-check.mjs";
const MUTANTS = [
  { name: "s1 built-link filter drops nothing", patches: [{ file: SC, from: "[...rec.navs, ...rec.targets].filter((u) => !OWN_PAGES.test(u) && u !== START_PAGE)", to: "[...rec.navs, ...rec.targets].filter(() => false)" }], expect: [/^case2 a Page\.navigate/, /^case2 a Target\.createTarget/] },
  { name: "s1b own pages counted as built links", patches: [{ file: SC, from: "filter((u) => !OWN_PAGES.test(u) && u !== START_PAGE)", to: "filter((u) => u !== START_PAGE)" }], expect: [/^case2 the browser's own start page/] },
  { name: "s2 IP class column missing from rows", patches: [{ file: SC, from: "r.exit, r.ipClass];", to: "r.exit];" }], expect: [/^case1 every row names the exit/] },
  { name: "s2b IP class column missing from header", patches: [{ file: SC, from: "'Exit', 'IP class'];", to: "'Exit'];" }], expect: [/^case1 header has the 7 columns/] },
  { name: "s3 wall detector back to the stub (any wall held)", patches: [{ file: SC, from: "(o.detectWall || defaultWall)", to: "(o.detectWall || (async () => ({ kind: 'robot-check', cleared: false })))" }], expect: [/^case8 a clean page/, /^case8 a checkbox wall the click clears/, /^case8 a 429/] },
  { name: "s4 image grid probe off (the ladder would click a grid)", patches: [{ file: SC, from: "const evalJS = async (expr) => {\n", to: "const evalJS = async (expr) => {\n    if (/bframe|hcaptcha/.test(String(expr))) return null;\n" }], expect: [/^case8 an image grid/] },
  { name: "s5 ISP list never matches (a known ISP is a guess)", patches: [{ file: SC, from: "const ISP = /comcast|", to: "const ISP = /nomatchisp|" }], expect: [/^case5 classifyIp: a hosting org/] },
  { name: "s5b guess marker off", patches: [{ file: SC, from: "if (ISP.test(org)) return", to: "if (true) return" }], expect: [/^case5 classifyIp: an org that matches no known class/] },
  { name: "s6 lookup mobile flag ignored", patches: [{ file: SC, from: "info.mobile === true", to: "false" }], expect: [/^case5 classifyIp: the lookup's own flags/] },
  { name: "s6b lookup hosting flag ignored", patches: [{ file: SC, from: "info.hosting === true", to: "false" }], expect: [/^case5 classifyIp: the lookup's own flags/] },
  { name: "s7 carrier name not read as mobile", patches: [{ file: SC, from: "/mobile|wireless|cellular|lte|verizon wireless|at&t mobility/i.test(org)", to: "false" }], expect: [/^case5 classifyIp: a hosting org/] },
  { name: "s7b hosting org not read as data-centre", patches: [{ file: SC, from: "/amazon|aws|", to: "/nomatchhost|" }], expect: [/^case5 classifyIp: a hosting org/] },
  { name: "s8 missing key events not checked", patches: [{ file: SC, from: "rec.keys < expected", to: "rec.keys < 0" }], expect: [/^case3 fewer key events/] },
  { name: "s9 box mismatch not shown", patches: [{ file: SC, from: "run.tq && run.tq.ok && !run.tq.matched", to: "false" }], expect: [/^case3 a box that does not hold the query/] },
  { name: "s10 built-link cell always none", patches: [{ file: SC, from: "r.built.length ? 'BUILT LINK: '", to: "false ? 'BUILT LINK: '" }], expect: [/^case2 the table cell of a built link/] },
  { name: "s11 wall cell always held", patches: [{ file: SC, from: "const wall = r.wall ? r.wall.kind + (r.wall.cleared ? ' cleared' : ' held')", to: "const wall = r.wall ? r.wall.kind + ' held'" }], expect: [/^case4 a cleared wall/] },
  { name: "s12 held wall not flagged", patches: [{ file: SC, from: "row.wall && !row.wall.cleared", to: "false" }], expect: [/^case4 a held wall/] },
  { name: "s13 no per-station cap (the hang is not cut)", patches: [{ file: SC, from: "const cap = o.capMs === 0 ? 0 : (o.capMs || 120000);", to: "const cap = 0;" }], expect: [/^case9 a station that never ends/] },
  { name: "s14 rows only handed out at the end", patches: [{ file: SC, from: "if (o.onRow) o.onRow(row);", to: "" }], expect: [/^case9 each row is handed out/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-station-check.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "STATION CHECK", scenarios, MUTANTS, scriptsDir, argv: A }));
}
