// Usage: node test-google-typed.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// GOOGLE-TYPED-SEARCH: lib-google-typed.mjs types the query into google.com like a person. A fake CDP page records every Page.navigate, key event,
// click and sleep; the random source is injected so the delays are exact. No network, no browser.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);

// a fake Google: the home page has a box; Enter turns it into a results page whose box holds what the key events spelled (or shows boxOverride)
import { START_PAGE, EXPR_LOC as R_LOC, EXPR_BOX as R_BOX, EXPR_BOXVALUE as R_BOXVALUE, EXPR_RESULTS as R_RESULTS } from "./lib-reach-engine.mjs";
function fakePage(m, { boxOverride = null, noNext = false } = {}) {
  const log = [];            // ordered: {nav}, {key}, {click}, {sleep}, {eval}
  const st = { path: "/", typed: "", page: 1, phase: "blank", startTyped: "" };   // phase: the reach (start page, results list) before google.com is the page
  return {
    log, st,
    async send(method, p = {}) {
      if (method === "Page.navigate") { log.push({ nav: p.url }); st.path = /\/search/.test(p.url) ? "/search" : "/"; st.phase = p.url === START_PAGE ? "start" : "engine"; return {}; }
      if (method === "Runtime.evaluate" && String(p.expression || "") === R_LOC) return { result: { value: { href: st.phase === "start" ? START_PAGE : st.phase === "results" ? "https://www.bing.com/search" : "https://www.google.com/", host: st.phase === "start" ? "newtab" : st.phase === "results" ? "www.bing.com" : "www.google.com" } } };
      if (method === "Runtime.evaluate" && String(p.expression || "").startsWith('(function(){var a=document.querySelectorAll("a[href]")[')) return { result: { value: { x: 1, y: 1 } } };
      if (st.phase === "start" || st.phase === "results") {
        const e = String(p.expression || "");
        if (method === "Runtime.evaluate") { if (e === R_BOX) return { result: { value: { x: 1, y: 1 } } }; if (e === R_BOXVALUE) return { result: { value: st.startTyped } }; if (e === R_RESULTS) return { result: { value: st.phase === "results" ? [{ i: 0, host: "www.google.com", path: "/", ad: false, form: false }] : [] } }; }
        if (method === "Input.dispatchKeyEvent") { if (p.type === "keyDown" && p.key !== "Enter" && p.text) st.startTyped += p.text; if (p.type === "keyDown" && p.key === "Enter" && st.phase === "start") st.phase = "results"; return {}; }
        if (method === "Input.dispatchMouseEvent") { if (p.type === "mousePressed" && st.phase === "results") { st.phase = "engine"; st.path = "/"; } return {}; }
        return {};
      }
      if (method === "Input.dispatchKeyEvent") {
        log.push({ key: p.type, text: p.text, k: p.key });
        // the browser inserts the text of a keyDown AND the text of a char event (Enter is a key, not text)
        if ((p.type === "char" || p.type === "keyDown") && p.key !== "Enter" && p.text) st.typed += p.text;
        if (p.type === "keyDown" && p.key === "Enter") st.path = "/search";
        return {};
      }
      if (method === "Input.insertText") { log.push({ insert: p.text }); st.typed += p.text; return {}; }
      if (method === "Input.dispatchMouseEvent") { if (p.type === "mousePressed") { log.push({ click: [p.x, p.y] }); if (p.x === 900) { st.page++; } } return {}; }
      if (method === "Runtime.evaluate") {
        const e = String(p.expression || "");
        log.push({ eval: e.slice(0, 40) });
        if (e === m.EXPR_BOX) return { result: { value: st.path === "/" || st.path === "/search" ? { x: 400, y: 80 } : null } };
        if (e === m.EXPR_RESULTS) return { result: { value: { path: st.path, value: st.path === "/search" ? (boxOverride ?? st.typed) : st.typed } } };
        if (e === m.EXPR_NEXT) return { result: { value: noNext ? null : { x: 900, y: 700 } } };
        if (e === m.EXPR_HTML) return { result: { value: "<html>page " + st.page + " " + st.path + "</html>" } };
        return { result: { value: null } };
      }
      return {};
    },
  };
}
const QUERIES = ['"emergency plumber" Denver CO', 'roof repair "near me"', "Joe's Pizza Austin", "plain query"];

async function scenarios(dir) {
  const results = [], check = checker(results);
  const m = await import(pathToFileURL(path.join(dir, "lib-google-typed.mjs")).href + "?" + Math.random());
  const run = async (q, fakeOpts, opts = {}) => {
    const f = fakePage(m, fakeOpts);
    const sleeps = [];
    const sleep = async (ms) => { f.log.push({ sleep: ms }); sleeps.push(ms); };
    const r = await m.googleTyped(f, q, { rand: () => 0.5, sleep, settleMs: 0, ...opts }).catch((e) => ({ crash: String(e.message) }));
    return { f, r, sleeps };
  };
  const base = await run("plain query");
  const navs = base.f.log.filter((x) => x.nav !== undefined).map((x) => x.nav);
  check("navigate: the only Page.navigate is the browser's start page, Google is reached by its name typed there, never a link (m1)", navs.length === 1 && navs[0] === START_PAGE && base.f.st.startTyped === "google", JSON.stringify(navs));
  for (const q of QUERIES) {
    const { f, r } = await run(q);
    const chars = f.st.typed;
    check("typing: the search box holds exactly the query (each character lands once) for " + JSON.stringify(q) + ", and the read matches", chars === q && r.matched === true, JSON.stringify({ box: chars, r: r.crash || r.matched }));
  }
  const kinds = base.f.log.filter((x) => x.key);
  const keyCount = "plain query".length;
  check("typing: each character is a keyDown (with its text) and a keyUp, in that order (2 events per character, no char event)", kinds.slice(0, keyCount * 2).every((x, i) => x.key === ["keyDown", "keyUp"][i % 2]) && !kinds.some((x) => x.key === "char"), JSON.stringify(kinds.slice(0, 6)));
  check("typing: no Input.insertText and no value set by script (m3)", !base.f.log.some((x) => x.insert !== undefined) && !base.f.log.some((x) => x.eval && /\.value\s*=[^=]/.test(x.eval)), JSON.stringify(base.f.log.filter((x) => x.insert !== undefined)));
  const lastKeys = kinds.slice(-2);
  check("Enter is the last key pressed (keyDown then keyUp)", lastKeys[0]?.k === "Enter" && lastKeys[0].key === "keyDown" && lastKeys[1]?.k === "Enter", JSON.stringify(lastKeys));
  // delays: rand 0 and rand 0.999 bound each key delay; the pause before Enter is the sleep right before Enter keyDown
  for (const [label, rv] of [["low", 0], ["high", 0.999]]) {
    const { f, sleeps } = await run("abc", {}, { rand: () => rv });
    const idx = f.log.findIndex((x) => x.k === "Enter" && x.key === "keyDown");
    let j = idx - 1; while (j >= 0 && f.log[j].sleep === undefined) j--;
    const pause = f.log[j]?.sleep;
    const afterKey = f.log.map((x, i) => (x.key === "keyUp" && x.k !== "Enter" ? f.log[i + 1] : null)).filter(Boolean).map((x) => x.sleep);
    check("pace (" + label + "): each key delay is 90-220 ms and the pause before Enter is 400-1200 ms (m2)", afterKey.length === 3 && afterKey.every((d) => d >= 90 && d <= 220) && pause >= 400 && pause <= 1200, JSON.stringify({ afterKey, pause }));
  }
  const lo = await run("abc", {}, { rand: () => 0 }), hi = await run("abc", {}, { rand: () => 0.999 });
  check("pace: the delays come from the injected random source (low and high runs differ)", JSON.stringify(lo.sleeps) !== JSON.stringify(hi.sleeps), JSON.stringify([lo.sleeps, hi.sleeps]));
  const mis = await run("plain query", { boxOverride: "another query" });
  check("results check: a results box that holds another query gives matched=false (m4)", mis.r.matched === false && mis.r.boxValue === "another query", JSON.stringify(mis.r));
  const sp = await run("plain query", { boxOverride: "  plain query " });
  check("results check: the box value is compared after a whitespace trim", sp.r.matched === true, JSON.stringify(sp.r));
  const pg = await run("plain query", {}, { pages: 2 });
  const clicksAfter = pg.f.log.filter((x) => x.click && x.click[0] === 900).length;
  check("paging: page 2 is a click on the Next link (#pnnext), not a navigate", pg.r.pages === 2 && clicksAfter === 1 && pg.f.log.filter((x) => x.nav !== undefined).length === 1 && /page 2/.test(pg.r.html), JSON.stringify({ pages: pg.r.pages, clicksAfter }));
  const pm = await run("plain query", { boxOverride: "x" }, { pages: 2 });
  check("paging: the Next link is clicked only on a page whose box matched", !pm.f.log.some((x) => x.click && x.click[0] === 900), JSON.stringify(pm.r));
  // vantage footer proof: the fixed query is typed in the opened tab of its session
  const vm = await import(pathToFileURL(path.join(dir, "vantage.mjs")).href + "?" + Math.random());
  const ff = fakePage(m); const seen = [];
  const cdp = { send: (meth, p, sid) => { seen.push(sid); return ff.send(meth, p); } };
  const vr = await vm.typeFooterQuery(cdp, "S1", { rand: () => 0.5, sleep: async () => {}, settleMs: 0 }).catch((e) => ({ crash: String(e.message) }));
  const vchars = ff.st.typed;
  check("vantage footer proof: the fixed query is typed on its own session, not navigated to a /search URL", vchars === vm.FOOTER_QUERY && vr.matched === true && seen.every((s) => s === "S1") && !/\/search/.test(vm.FOOTER_URL) && !ff.log.some((x) => /\/search/.test(x.nav || "")), JSON.stringify({ vchars, vr: vr.crash || vr.matched, url: vm.FOOTER_URL }));
  return results;
}

const LG = "lib-google-typed.mjs";
const MUTANTS = [
  { name: "m1 navigate straight to the search URL", patches: [{ file: LG, from: "const rr = await reachEngine(conn, 'google', { rand, sleep, settleMs });", to: "await conn.send('Page.navigate', { url: 'https://www.google.com/' + 'search?q=' + encodeURIComponent(query) }); const rr = { ok: true };" }], expect: [/^navigate:/] },
  { name: "m2 no pause before Enter", patches: [{ file: LG, from: "await sleep(enterPause(rand));", to: "" }], expect: [/^pace/] },
  { name: "m3 type by insertText", patches: [{ file: LG, from: "for (const ch of String(query)) { await typeKey(conn, ch); await sleep(keyDelay(rand)); }", to: "await conn.send('Input.insertText', { text: String(query) }); await sleep(keyDelay(rand));" }], expect: [/^typing: no Input\.insertText/] },
  { name: "m5 send the char event again", patches: [{ file: LG, from: "await conn.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });", to: "await conn.send('Input.dispatchKeyEvent', { type: 'char', key: ch, text: ch, unmodifiedText: ch });\n  await conn.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });" }], expect: [/^typing: the search box holds/] },
  { name: "m4 drop the results check", patches: [{ file: LG, from: "let matched = boxValue != null && String(boxValue).trim() === want;", to: "let matched = true;" }], expect: [/^results check: a results box/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-google-typed.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "GOOGLE TYPED", scenarios, MUTANTS, scriptsDir, argv: A }));
}
