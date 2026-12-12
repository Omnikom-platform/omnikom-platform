// Usage: node test-reach-engine.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// BROWSE-LIKE-A-PERSON: lib-reach-engine.mjs reaches every engine like a person: the browser's own start page, the engine's name typed in the
// start page's search box, the engine's own result picked by its visible host, the query typed in the engine's own box one key event per
// character. A fake CDP page records every navigate, key, mouse event and sleep; random and sleep are injected. No network, no browser.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);

// a fake browser: the start page (a search box that answers on defaultHost), a results page with an ad, look-alike hosts and the real result,
// and an engine page. startMode "results" begins on a results page for direct tests of the click signals.
function fakePage(m, { noBox = false, defaultHost = "www.bing.com", startMode = "blank", spec = null } = {}) {
  const log = [];
  const st = { mode: startMode, href: startMode === "blank" ? "about:blank" : "https://" + defaultHost + "/search?q=x", host: startMode === "blank" ? "" : defaultHost, typed: "", sel: false, focus: false, phrase: null, query: null, clicked: [] };
  const itemsFor = () => {
    const h = spec ? spec.host : "www.example.org", p = spec && spec.path ? spec.path : "/";
    return [
      { i: 0, host: h, path: "/aclk", ad: true, form: false },
      { i: 1, host: h + ".evil.example", path: p, ad: false, form: false },
      { i: 2, host: "x" + h.replace(/^www\./, ""), path: p, ad: false, form: false },
      { i: 3, host: h, path: p, ad: false, form: false },
      { i: 4, host: "other.example", path: "/", ad: false, form: true },
    ].map((x) => ({ ...x, x: 100, y: 200 + x.i * 50 }));
  };
  const hostOf = (u) => { try { return new URL(u).host; } catch { return ""; } };
  return {
    log, st,
    async send(method, p = {}) {
      if (method === "Page.navigate") {
        log.push({ nav: p.url }); st.href = p.url;
        if (/^edge:\/\/newtab/.test(p.url)) { st.mode = "start"; st.host = "newtab"; } else { st.mode = "engine"; st.host = hostOf(p.url); }
        return {};
      }
      if (method === "Input.dispatchKeyEvent") {
        log.push({ key: p.type, text: p.text, k: p.key, mod: p.modifiers, ch: p.type === "char" });
        if (p.type === "keyDown" && p.key === "a" && (p.modifiers & 2)) { st.sel = true; return {}; }
        if (p.type === "keyDown" && p.key === "Backspace") { if (st.sel) { st.typed = ""; st.sel = false; } else st.typed = st.typed.slice(0, -1); return {}; }
        if ((p.type === "char" || p.type === "keyDown") && p.key !== "Enter" && p.text && st.focus) { if (st.sel) { st.typed = ""; st.sel = false; } st.typed += p.text; }
        if (p.type === "keyDown" && p.key === "Enter" && st.focus) {
          if (st.mode === "start") { st.phrase = st.typed; st.mode = "results"; st.host = defaultHost; st.href = "https://" + defaultHost + "/search?q=" + encodeURIComponent(st.typed); }
          else { st.query = st.typed; }
        }
        return {};
      }
      if (method === "Input.dispatchMouseEvent") {
        if (p.type === "mouseMoved") log.push({ move: [p.x, p.y] });
        if (p.type === "mouseWheel") log.push({ wheel: p.deltaY });
        if (p.type === "mousePressed") {
          if (p.y === 80) { log.push({ click: "box" }); st.focus = true; }
          else if (st.mode === "results") {
            const it = itemsFor().find((x) => x.y === p.y);
            if (it) { log.push({ click: it.i }); st.clicked.push(it.i); st.mode = "engine"; st.host = it.host; st.href = "https://" + it.host + (it.path || "/"); st.typed = ""; st.focus = false; }
          }
        }
        return {};
      }
      if (method === "Runtime.evaluate") {
        const e = String(p.expression || "");
        if (e === m.EXPR_LOC) return { result: { value: { href: st.href, host: st.host } } };
        if (e === m.EXPR_BOX) return { result: { value: st.mode === "start" && noBox ? null : st.mode === "blank" ? null : { x: 400, y: 80 } } };
        if (e === m.EXPR_BOXVALUE) return { result: { value: st.typed } };
        if (e === m.EXPR_RESULTS) return { result: { value: st.mode === "results" ? itemsFor().map(({ x, y, ...r }) => r) : [] } };
        const mm = /^REVEAL (\d+)/.exec(e);
        if (mm) { const it = itemsFor()[Number(mm[1])]; return { result: { value: it ? { x: it.x, y: it.y } : null } }; }
        return { result: { value: null } };
      }
      return {};
    },
  };
}

async function scenarios(dir) {
  const results = [], check = checker(results);
  const m = await import(pathToFileURL(path.join(dir, "lib-reach-engine.mjs")).href + "?" + Math.random());
  const mk = (extra = {}) => {
    const f = fakePage(m, extra);
    const sleeps = [];
    const sleep = async (ms) => { f.log.push({ sleep: ms }); sleeps.push(ms); };
    return { f, sleeps, sleep };
  };
  const reach = async (name, extra = {}, opts = {}) => {
    const spec = m.ENGINES[name];
    const { f, sleeps, sleep } = mk({ spec, ...extra });
    const r = await m.reachEngine(f, name, { rand: () => 0.5, sleep, signals: {}, ...opts }).catch((e) => ({ crash: String(e.message) }));
    return { f, r, sleeps, spec };
  };
  const typedKeys = (f) => f.log.filter((x) => x.key === "keyDown" && x.k !== "Enter" && x.text).map((x) => x.text).join("");
  const navs = (f) => f.log.filter((x) => x.nav !== undefined).map((x) => x.nav);

  // 1: google
  const g = await reach("google");
  const kd = g.f.log.filter((x) => x.key === "keyDown" && x.k !== "Enter").length, ku = g.f.log.filter((x) => x.key === "keyUp" && x.k !== "Enter").length;
  check("case1 google: the only Page.navigate is the start page, never an engine URL", JSON.stringify(navs(g.f)) === JSON.stringify([m.START_PAGE]) && m.START_PAGE === "edge://newtab/", JSON.stringify(navs(g.f)) + " " + (g.r.crash || ""));
  check("case1 google: the word 'google' is typed in the start-page box, one keyDown and one keyUp per character, no char event", typedKeys(g.f) === "google" && kd === 6 && ku === 6 && !g.f.log.some((x) => x.ch), JSON.stringify({ typed: typedKeys(g.f), kd, ku }));
  check("case1 google: the www.google.com result is clicked, not the ad above it and not a look-alike host", JSON.stringify(g.f.st.clicked) === "[3]" && g.r.ok === true && g.r.host === "www.google.com", JSON.stringify({ clicked: g.f.st.clicked, r: g.r }));
  for (const name of Object.keys(m.ENGINES || {})) {
    const e = name === "bing" ? null : await reach(name);
    if (!e) continue;
    check("case1 table " + name + ": types " + JSON.stringify(m.ENGINES[name].type) + " and ends on " + m.ENGINES[name].host + (m.ENGINES[name].path || ""), e.r.ok === true && typedKeys(e.f) === m.ENGINES[name].type && JSON.stringify(e.f.st.clicked) === "[3]", JSON.stringify({ r: e.r, typed: typedKeys(e.f) }));
  }
  check("case1 table: the engines of the brief exist (google maps trends adstransparency bing bingmaps chatgpt gemini perplexity yelp bbb trustpilot fbadslibrary)", ["google", "maps", "trends", "adstransparency", "bing", "bingmaps", "chatgpt", "gemini", "perplexity", "yelp", "bbb", "trustpilot", "fbadslibrary"].every((n) => m.ENGINES && m.ENGINES[n]), JSON.stringify(Object.keys(m.ENGINES || {})));
  const un = await m.reachEngine(mk().f, "nosuch", {}).then(() => "ok", () => "threw");
  check("case1 table: an unknown engine name throws", un === "threw", un);
  // 2: bing stays
  const b = await reach("bing");
  check("case2 bing: types 'bing', clicks no result and stays on the start page's result (host bing.com)", b.r.ok === true && b.f.st.clicked.length === 0 && /bing\.com$/.test(b.r.host || "") && typedKeys(b.f) === "bing", JSON.stringify({ r: b.r, clicked: b.f.st.clicked }));
  // 3: no box
  const nb = await reach("google", { noBox: true });
  check("case3 no box: blocked, no key event, no navigate but the start page", nb.r.ok === false && /no start-page search box/.test(nb.r.blocked || "") && !nb.f.log.some((x) => x.key) && navs(nb.f).every((u) => u === m.START_PAGE), JSON.stringify(nb.r));
  // 4: operators and urls
  const bad = ["site:example.com plumber", "inurl:contact plumber", "intitle:plumber denver", "filetype:pdf plumber", "related:example.com", "cache:example.com", '"emergency plumber" Denver', "plumber -cheap Denver", "https://example.com/", "http://example.com", "www.example.com", "example.com", "example.com/contact"];
  const good = ["emergency plumber Denver CO", "Joe's Pizza St. Louis", "24-hour plumber Denver", "plumber 3.5 stars"];
  for (const q of bad) {
    const x = mk({ startMode: "results" });
    const out = await m.typeQuery(x.f, q, { rand: () => 0.5, sleep: x.sleep }).then(() => "accepted", () => "refused");
    check("case4 refused: " + JSON.stringify(q), out === "refused" && !x.f.log.some((e) => e.key), out);
  }
  for (const q of good) {
    const x = mk({ startMode: "results" });
    const out = await m.typeQuery(x.f, q, { rand: () => 0.5, sleep: x.sleep }).then((r) => r, (e) => ({ crash: e.message }));
    check("case4 allowed: " + JSON.stringify(q), !out.crash && x.f.st.query === q, JSON.stringify(out));
  }
  // 5: no doubling, a stale box is cleared
  const q5 = "emergency plumber Denver CO";
  const g5 = mk({ startMode: "results" }); g5.f.st.typed = "bing"; g5.f.st.focus = false;
  const r5 = await m.typeQuery(g5.f, q5, { rand: () => 0.5, sleep: g5.sleep }).catch((e) => ({ crash: e.message }));
  check("case5 the box holds exactly the query: a stale value is cleared with select-all and Backspace, no character lands twice", g5.f.st.typed === q5 && g5.f.st.query === q5 && r5.matched === true && !g5.f.log.some((x) => x.ch) && g5.f.log.some((x) => x.k === "Backspace"), JSON.stringify({ typed: g5.f.st.typed, r5 }));
  const keysQ = g5.f.log.filter((x) => x.key === "keyDown" && x.k !== "Enter" && x.k !== "Backspace" && x.text).length;
  check("case5 each character of the query is one keyDown (with text)", keysQ === q5.length, String(keysQ));
  // 6: signals
  const tp = async (text, signals, rv) => { const x = mk({ startMode: "results" }); x.f.st.focus = true; await m.typePhrase(x.f, text, { rand: () => rv, sleep: x.sleep, signals }); return x; };
  const off = await tp("ab cd", {}, 0.5);
  check("case6 rhythm off: one 90-220 ms delay per character and nothing else", off.sleeps.length === 5 && off.sleeps.every((d) => d >= 90 && d <= 220), JSON.stringify(off.sleeps));
  const on = await tp("ab cd", { rhythm: true }, 0.5);
  check("case6 rhythm on: 60-220 ms per key and one 200-600 ms pause after the space", on.sleeps.length === 6 && on.sleeps.filter((d) => d >= 200 && d <= 600).length >= 1 && on.sleeps.every((d) => d >= 60 && d <= 600), JSON.stringify(on.sleeps));
  const lo = await tp("ab cd", { rhythm: true }, 0), hi = await tp("ab cd", { rhythm: true }, 0.999);
  check("case6 rhythm on: now and then a 0.8-1.5 s pause (low random yes, high random no)", lo.sleeps.some((d) => d >= 800 && d <= 1500) && !hi.sleeps.some((d) => d >= 800), JSON.stringify([lo.sleeps, hi.sleeps]));
  const dOff = mk({ startMode: "results" }); await m.dwell(dOff.f, { rand: () => 0.5, sleep: dOff.sleep, signals: {} });
  check("case6 dwell off: no wheel event, no wait", !dOff.f.log.some((x) => x.wheel !== undefined) && dOff.sleeps.length === 0, JSON.stringify(dOff.f.log));
  for (const rv of [0, 0.999]) {
    const d = mk({ startMode: "results" }); await m.dwell(d.f, { rand: () => rv, sleep: d.sleep, signals: { dwell: true } });
    const wheels = d.f.log.filter((x) => x.wheel !== undefined).length, tot = d.sleeps.reduce((a, b) => a + b, 0);
    check("case6 dwell on (random " + rv + "): 2-5 wheel scrolls over 5-15 s", wheels >= 2 && wheels <= 5 && tot >= 5000 && tot <= 15000, JSON.stringify({ wheels, tot }));
  }
  const cOff = mk({ startMode: "results", spec: { host: "www.example.org" } }); await m.maybeClickResult(cOff.f, { rand: () => 0, sleep: cOff.sleep, signals: {} });
  check("case6 click off: no click, no wait", !cOff.f.log.some((x) => x.click !== undefined) && cOff.sleeps.length === 0, JSON.stringify(cOff.f.log));
  const cOn = mk({ startMode: "results", spec: { host: "www.example.org" } }); const cr = await m.maybeClickResult(cOn.f, { rand: () => 0, sleep: cOn.sleep, signals: { click: true } }).catch((e) => ({ crash: e.message }));
  const stay = cOn.sleeps.find((d) => d >= 8000 && d <= 12000);
  check("case6 click on (1 in 5 rolled): one organic result clicked (never the ad, never a form), 8-12 s stay, back by Alt+Left key events", JSON.stringify(cOn.f.st.clicked) === "[1]" || JSON.stringify(cOn.f.st.clicked) === "[2]" || JSON.stringify(cOn.f.st.clicked) === "[3]" ? stay !== undefined && cOn.f.log.some((x) => x.k === "ArrowLeft" && x.mod === 1) : false, JSON.stringify({ clicked: cOn.f.st.clicked, cr, sleeps: cOn.sleeps }));
  const cNo = mk({ startMode: "results", spec: { host: "www.example.org" } }); await m.maybeClickResult(cNo.f, { rand: () => 0.99, sleep: cNo.sleep, signals: { click: true } });
  check("case6 click on, roll not hit (4 in 5): nothing", !cNo.f.log.some((x) => x.click !== undefined) && cNo.sleeps.length === 0, JSON.stringify(cNo.f.log));
  const iOff = await reach("google", {}, { signals: {} });
  check("case6 idle off: no wait of 20 s or more", !iOff.sleeps.some((d) => d >= 20000), JSON.stringify(iOff.sleeps));
  const iconn = mk(); const spec = m.ENGINES.google; iconn.f.send = ((orig) => orig)(iconn.f.send);
  const first = await m.reachEngine(iconn.f, "google", { rand: () => 0.5, sleep: iconn.sleep, signals: { idle: true } });
  const idleN = iconn.sleeps.filter((d) => d >= 20000 && d <= 60000).length;
  const before = iconn.sleeps.length; iconn.f.st.mode = "blank";
  await m.reachEngine(iconn.f, "google", { rand: () => 0.5, sleep: iconn.sleep, signals: { idle: true } });
  const idleAfter = iconn.sleeps.slice(before).filter((d) => d >= 20000).length;
  check("case6 idle on: 20-60 s on the first reach of a tab, none on the second", first && idleN === 1 && idleAfter === 0, JSON.stringify({ idleN, idleAfter }));
  // 7: default search host
  const d1 = await reach("google"), d2 = await reach("google", { defaultHost: "duckduckgo.com" }), d3 = await reach("bing", { defaultHost: "duckduckgo.com" });
  check("case7 defaultSearchHost is returned (bing.com and another host)", d1.r.defaultSearchHost === "www.bing.com" && d2.r.defaultSearchHost === "duckduckgo.com", JSON.stringify([d1.r, d2.r]));
  check("case7 bing on a start page whose search is not bing: not ok, the host is recorded, no setting touched", d3.r.ok === false && d3.r.defaultSearchHost === "duckduckgo.com", JSON.stringify(d3.r));
  return results;
}

const LR = "lib-reach-engine.mjs";
const MUTANTS = [
  { name: "r1 reachEngine navigates to the engine URL", patches: [{ file: LR, from: "await conn.send('Page.navigate', { url: START_PAGE });", to: "await conn.send('Page.navigate', { url: 'https://' + spec.host + '/' });" }], expect: [/^case1 google: the only Page\.navigate/] },
  { name: "r2 typePhrase sends a char event", patches: [{ file: LR, from: "await typeKey(conn, ch);", to: "await typeKey(conn, ch); await conn.send('Input.dispatchKeyEvent', { type: 'char', key: ch, text: ch });" }], expect: [/^case1 google: the word/, /^case5/] },
  { name: "r3 typeQuery accepts site:", patches: [{ file: LR, from: "checkQuery(query);", to: "if (false) checkQuery(query);" }], expect: [/^case4 refused/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-reach-engine.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "REACH ENGINE", scenarios, MUTANTS, scriptsDir, argv: A }));
}
