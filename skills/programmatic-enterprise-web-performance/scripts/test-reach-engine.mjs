// Usage: node test-reach-engine.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// BROWSE-LIKE-A-PERSON: lib-reach-engine.mjs reaches every engine like a person: the browser's own start page, the engine's name typed in the
// start page's search box, the engine's own result picked by its visible host, the query typed in the engine's own box one key event per
// character. A fake CDP page records every navigate, key, mouse event and sleep; random and sleep are injected. No network, no browser.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);

// a fake browser: the start page (a search box that answers on defaultHost), a results page with an ad, look-alike hosts and the real result,
// and an engine page. startMode "results" begins on a results page for direct tests of the click signals.
function fakePage(m, { noBox = false, defaultHost = "www.bing.com", startMode = "blank", spec = null, dom = null, loadPolls = 0, resultsLoad = null, navPolls = 0, enterIgnore = 0, needScroll = false, onlyPhrase = null, boxExtra = "", newTab = null, deadClicks = 0 } = {}) {
  const log = [];
  const st = { mode: startMode, href: startMode === "blank" ? "about:blank" : "https://" + defaultHost + "/search?q=x", host: startMode === "blank" ? "" : defaultHost, typed: "", sel: false, focus: false, phrase: null, query: null, clicked: [], polls: 0, ignored: 0, wheeled: false, loading: 0, early: 0, enters: 0, opened: (newTab && newTab.pre) ? [...newTab.pre] : [], closed: [], dead: 0 };
  const startLoad = (n = loadPolls) => { st.loading = n; };   // HUMANPACE: the page is loading for n readyState polls after each navigation, click and Enter
  const realOk = () => (!onlyPhrase || st.phrase === onlyPhrase) && (!needScroll || st.wheeled);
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
      if (method === "Target.getTargets") return { targetInfos: [{ targetId: "T1", type: "page", url: st.href }, ...st.opened] };
      if (method === "Target.getTargetInfo") return { targetInfo: { targetId: "T1", type: "page", url: st.href } };
      if (method === "Target.closeTarget") { st.closed.push(p.targetId); return { success: true }; }
      if (method === "Page.navigate") {
        log.push({ nav: p.url }); st.href = p.url; startLoad();
        if (/^chrome:\/\/newtab/.test(p.url)) { st.mode = "start"; st.host = "newtab"; } else { st.mode = "engine"; st.host = hostOf(p.url); }
        return {};
      }
      if (method === "Input.dispatchKeyEvent") {
        if (st.loading > 0 && p.type !== "keyUp") st.early++;   // the keyUp of the Enter that starts a load is part of that Enter
        log.push({ key: p.type, text: p.text, k: p.key, mod: p.modifiers, ch: p.type === "char" });
        if (p.type === "keyDown" && p.key === "a" && (p.modifiers & 2)) { st.sel = true; return {}; }
        if (p.type === "keyDown" && p.key === "Backspace") { if (st.sel) { st.typed = ""; st.sel = false; } else st.typed = st.typed.slice(0, -1); return {}; }
        if ((p.type === "char" || p.type === "keyDown") && p.key !== "Enter" && p.text && st.focus) { if (st.sel) { st.typed = ""; st.sel = false; } st.typed += p.text; }
        if (p.type === "keyDown" && p.key === "Enter" && st.focus) {
          st.enters++;
          if (st.mode === "start" && st.ignored < enterIgnore) { st.ignored++; }
          else if (st.mode === "start") { startLoad(resultsLoad ?? loadPolls); st.phrase = st.typed; st.mode = "results"; st.host = defaultHost; st.href = "https://" + defaultHost + "/search?q=" + encodeURIComponent(st.typed); }
          else { startLoad(); st.query = st.typed; if (st.mode === "results") st.phrase = st.typed; }
        }
        return {};
      }
      if (method === "Input.dispatchMouseEvent") {
        if (p.type === "mouseMoved") log.push({ move: [p.x, p.y] });
        if (p.type === "mouseWheel") { log.push({ wheel: p.deltaY }); st.wheeled = true; }
        if (p.type === "mousePressed") {
          if (st.loading > 0) st.early++;
          if (p.y === 80) { log.push({ click: "box" }); st.focus = true; }
          else if (st.mode === "results") {
            const it = itemsFor().find((x) => x.y === p.y);
            if (it && st.dead < deadClicks) { log.push({ click: it.i, dead: true }); st.dead++; }   // a click the page ignores (REACHFIX)
            else if (it && newTab) { log.push({ click: it.i }); st.clicked.push(it.i); if (newTab.open !== false) st.opened.push({ targetId: "T2", type: "page", url: newTab.url || ("https://" + it.host + (it.path || "/")), ...(newTab.opener === false ? {} : { openerId: "T1" }) }); }
            else if (it) { startLoad(); log.push({ click: it.i }); st.clicked.push(it.i); st.mode = "engine"; st.host = it.host; st.href = "https://" + it.host + (it.path || "/"); st.typed = ""; st.focus = false; }
          }
        }
        return {};
      }
      if (method === "Runtime.evaluate") {
        const e = String(p.expression || "");
        try { new vm.Script(e); } catch { return { result: { value: null } }; } // a real page runs only valid JavaScript
        if (m.EXPR_READY !== undefined && e === m.EXPR_READY) { if (st.loading > 0) { st.loading--; return { result: { value: false } }; } return { result: { value: true } }; }
        if (e === m.EXPR_LOC) return { result: { value: { href: st.href, host: st.host } } };
        if (dom && (e === m.EXPR_BOX || e === m.EXPR_BOXVALUE)) {
          if (st.mode === "blank") return { result: { value: null } };
          dom.st = st;
          return { result: { value: new Function("document", "return " + e)(dom.document) } };
        }
        if (e === m.EXPR_BOX) return { result: { value: st.mode === "start" && noBox ? null : st.mode === "blank" ? null : { x: 400, y: 80 } } };
        if (e === m.EXPR_BOXVALUE) return { result: { value: st.typed + boxExtra } };
        if (e === m.EXPR_RESULTS && st.mode === "results" && ++st.polls <= navPolls) return { result: { value: [{ i: 0, host: defaultHost, path: "/", ad: false, form: false }, { i: 1, host: defaultHost, path: "/images", ad: false, form: false }] } };
        if (e === m.EXPR_RESULTS && st.mode === "results" && !realOk()) return { result: { value: [{ i: 0, host: defaultHost, path: "/", ad: false, form: false }] } };
        if (e === m.EXPR_RESULTS) return { result: { value: st.mode === "results" ? itemsFor().map(({ x, y, ...r }) => r) : [] } };
        const mm = /document\.querySelectorAll\("a\[href\]"\)\[(\d+)\]/.exec(e);
        if (mm) { const it = itemsFor()[Number(mm[1])]; return { result: { value: it ? { x: it.x, y: it.y } : null } }; }
        return { result: { value: null } };
      }
      return {};
    },
  };
}

// a fake DOM for the page expressions: elements with attributes, an optional open shadow root, a rect; the root answers querySelectorAll("*")
// with its own descendants only (never through a shadow root), like the real one. The box value is the fake page's typed text.
function fakeDom(shadowDepth, { decoys = true } = {}) {
  const sel = (e, s) => s.split(",").some((part) => {
    const mm = /^([a-z]*)((?:\[[^\]]+\])*)$/.exec(part.trim()); if (!mm) return false;
    if (mm[1] && mm[1] !== e.tag) return false;
    return [...mm[2].matchAll(/\[([a-z-]+)(?:=([^\]]+))?\]/g)].every((a) => a[2] === undefined ? e.attrs[a[1]] !== undefined : e.attrs[a[1]] === a[2]);
  });
  const mkRoot = (kids) => {
    const all = []; const walk = (k) => { for (const c of k) { all.push(c); walk(c.kids); } }; walk(kids);
    return { querySelectorAll: () => all, querySelector: (s) => all.find((c) => sel(c, s)) || null };
  };
  const ctx = { st: null };
  const mkEl = (tag, attrs, kids = [], shadowKids = null) => {
    const e = { tag, tagName: tag.toUpperCase(), attrs, kids, matches: (s) => sel(e, s), getBoundingClientRect: () => ({ x: 300, y: 70, width: 200, height: 20 }), shadowRoot: shadowKids ? mkRoot(shadowKids) : null };
    e.shadowKids = shadowKids;
    if (tag === "input") Object.defineProperty(e, "value", { get: () => (ctx.st ? ctx.st.typed : "") });
    return e;
  };
  // the box sits shadowDepth shadow roots down; decoys: a hidden input#q in the light DOM, a button#q and a text-less div#q inside the first shadow root
  let inner = [mkEl("input", { id: "q", type: "search", placeholder: "Search the web" })];
  let box = inner[0];
  const hosts = [];
  for (let d = 0; d < shadowDepth; d++) { const h = mkEl("div", { id: "h" + d }, [], decoys && d === 0 ? [mkEl("button", { id: "q" }), mkEl("div", { id: "q" }), ...inner] : inner); hosts.push(h); inner = [h]; }
  const top = decoys ? [mkEl("input", { id: "q", type: "hidden" }), ...inner] : inner;
  const doc = mkRoot(top);
  // rebuild so a shadow host's shadowRoot sees its own shadowKids (mkEl builds roots from shadowKids; nested hosts are inside them)
  const walkAll = (rootKids) => { for (const c of rootKids) { if (c.shadowKids) { c.shadowRoot = mkRoot(c.shadowKids); walkAll(c.shadowKids); } walkAll(c.kids); } };
  walkAll(top);
  const find = (kids, id, found = []) => { for (const c of kids) { if (c === box) found.push(c); find(c.kids, id, found); if (c.shadowKids) find(c.shadowKids, id, found); } return found; };
  // activeElement: the outermost shadow host while the box is focused (like a browser), the host's shadowRoot.activeElement leads down to the box
  const chain = []; { let k = top; for (let d = 0; d < shadowDepth; d++) { const h = k.find((c) => c.shadowKids); chain.push(h); k = h.shadowKids.filter((c) => c.shadowKids || c === box); } }
  const wire = (i) => { if (i >= chain.length) return; chain[i].shadowRoot.activeElement = i + 1 < chain.length ? chain[i + 1] : box; wire(i + 1); };
  wire(0);
  doc.querySelectorAll = ((orig) => orig)(doc.querySelectorAll);
  Object.defineProperty(doc, "activeElement", { get: () => (ctx.st && ctx.st.focus ? (chain[0] || box) : null) });
  return { document: doc, box, set st(v) { ctx.st = v; } };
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
  check("case1 google: the only Page.navigate is the start page, never an engine URL", JSON.stringify(navs(g.f)) === JSON.stringify([m.START_PAGE]) && m.START_PAGE === "chrome://newtab/", JSON.stringify(navs(g.f)) + " " + (g.r.crash || ""));
  check("case1 google: the word 'google' is typed in the start-page box, one keyDown and one keyUp per character, no char event", typedKeys(g.f) === "google" && kd === 6 && ku === 6 && !g.f.log.some((x) => x.ch), JSON.stringify({ typed: typedKeys(g.f), kd, ku }));
  check("case1 google: the www.google.com result is clicked, not the ad above it and not a look-alike host", JSON.stringify(g.f.st.clicked) === "[3]" && g.r.ok === true && g.r.host === "www.google.com", JSON.stringify({ clicked: g.f.st.clicked, r: g.r }));
  for (const name of Object.keys(m.ENGINES || {})) {
    const e = name === "bing" ? null : await reach(name);
    if (!e) continue;
    check("case1 table " + name + ": types " + JSON.stringify(m.ENGINES[name].type) + " and ends on " + m.ENGINES[name].host + (m.ENGINES[name].path || ""), e.r.ok === true && typedKeys(e.f) === m.ENGINES[name].type && JSON.stringify(e.f.st.clicked) === "[3]", JSON.stringify({ r: e.r, typed: typedKeys(e.f) }));
  }
  check("case1 table: the engines of the brief exist (google maps trends adstransparency bing bingmaps chatgpt gemini yelp bbb trustpilot fbadslibrary)", ["google", "maps", "trends", "adstransparency", "bing", "bingmaps", "chatgpt", "gemini", "yelp", "bbb", "trustpilot", "fbadslibrary"].every((n) => m.ENGINES && m.ENGINES[n]), JSON.stringify(Object.keys(m.ENGINES || {})));
  check("case1 table: Perplexity is not an engine (not asked live, M332)", !!m.ENGINES && !("perplexity" in m.ENGINES) && !Object.values(m.ENGINES).some((v) => /perplexity/i.test(JSON.stringify(v))), JSON.stringify(Object.keys(m.ENGINES || {})));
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
  check("case6 rhythm off: one 80-220 ms delay per character and nothing else", off.sleeps.length === 5 && off.sleeps.every((d) => d >= 80 && d <= 220), JSON.stringify(off.sleeps));
  const on = await tp("ab cd", { rhythm: true }, 0.5);
  check("case6 rhythm on: 80-220 ms per key and one 200-600 ms pause after the space", on.sleeps.length === 6 && on.sleeps.filter((d) => d >= 200 && d <= 600).length >= 1 && on.sleeps.every((d) => d >= 80 && d <= 600), JSON.stringify(on.sleeps));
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
  // 8: the box inside nested open shadow roots (Edge's start page: input#q, 4 deep), found by its type and role, never by id alone
  const sh = fakeDom(4);
  const s1 = await reach("google", { dom: sh });
  check("case8 shadow: the box 4 shadow roots deep is found and clicked, the word 'google' typed, the result picked", s1.r.ok === true && typedKeys(s1.f) === "google" && s1.f.log.some((x) => x.click === "box") && JSON.stringify(s1.f.st.clicked) === "[3]", JSON.stringify({ r: s1.r, typed: typedKeys(s1.f) }));
  const sq = mk({ startMode: "results", dom: fakeDom(4) });
  const q8 = "emergency plumber Denver CO";
  const r8 = await m.typeQuery(sq.f, q8, { rand: () => 0.5, sleep: sq.sleep }).catch((e) => ({ crash: e.message }));
  check("case8 shadow: the box value is read through the shadow roots and equals the typed text", r8.ok === true && r8.matched === true && r8.boxValue === q8, JSON.stringify(r8));
  const nd = await reach("google", { dom: fakeDom(4, { decoys: false }) });
  check("case8 shadow: no decoys needed, still found without hidden or id-only look-alikes", nd.r.ok === true, JSON.stringify(nd.r));
  const idOnly = fakeDom(1); idOnly.box.attrs = { id: "q" };
  const io = await reach("google", { dom: idOnly });
  check("case8 shadow: an element with id q and no search type, name or role is not the box (no match by id alone)", io.r.ok === false && /no start-page search box/.test(io.r.blocked || ""), JSON.stringify(io.r));
  const deep = await reach("google", { dom: fakeDom(10, { decoys: false }) });
  check("case8 shadow: the walk is bounded in depth (a box 10 shadow roots down is not reached)", deep.r.ok === false && /no start-page search box/.test(deep.r.blocked || ""), JSON.stringify(deep.r));
  // 9: more engines
  const cg = await reach("chatgpt", { spec: { host: "chat.openai.com" } });
  check("case9 chatgpt: a result on chat.openai.com is accepted as the same engine", cg.r.ok === true && JSON.stringify(cg.f.st.clicked) === "[3]" && cg.r.host === "chat.openai.com", JSON.stringify(cg.r));
  const cp = await reach("copilot"), dd = await reach("duckduckgo");
  check("case9 copilot: types 'copilot' and picks copilot.microsoft.com", cp.r.ok === true && typedKeys(cp.f) === "copilot" && cp.r.host === "copilot.microsoft.com", JSON.stringify(cp.r));
  check("case9 duckduckgo: types 'duckduckgo' and picks duckduckgo.com", dd.r.ok === true && typedKeys(dd.f) === "duckduckgo" && dd.r.host === "duckduckgo.com", JSON.stringify(dd.r));
  // 10: the results list first holds only the start engine's own links; the wait is for the engine's host, not for any list
  const late = await reach("google", { navPolls: 3 });
  check("case10 late results: the first lists hold only the start engine's nav links, the engine's host appears on a later poll and is picked", late.r.ok === true && JSON.stringify(late.f.st.clicked) === "[3]" && late.r.host === "www.google.com", JSON.stringify({ r: late.r, clicked: late.f.st.clicked }));
  const never = await reach("google", { navPolls: 1e9 });
  check("case10 never: a list that never holds the host fails after resultsMs with 'no result with the host'", never.r.ok === false && /no result with the host www\.google\.com/.test(never.r.blocked || "") && never.f.st.clicked.length === 0, JSON.stringify(never.r));
  // 11: every expression sent to the page is valid JavaScript as sent; the reveal is recognised by its body
  const exprs = Object.entries(m).filter(([k, v]) => /^EXPR_/.test(k) && typeof v === "string").map(([k, v]) => [k, v]);
  for (const [k, v] of Object.entries(m)) if (/^expr[A-Z]/.test(k) && typeof v === "function") exprs.push([k + "(27)", v(27)]);
  const synt = exprs.map(([k, v]) => { try { new vm.Script(v); return null; } catch (e) { return k + ": " + e.message; } }).filter(Boolean);
  check("case11 (g) every exported EXPR_* string and every expr*(i) output compiles as JavaScript (" + exprs.length + " checked)", exprs.length >= 5 && synt.length === 0, JSON.stringify(synt));
  const rv = mk({ startMode: "results", spec: { host: "www.example.org" } });
  const rvAt = await rv.f.send("Runtime.evaluate", { expression: m.exprReveal(3), returnByValue: true });
  check("case11 (h) the fake page evaluates the reveal expression by its body and returns the point of link 3", rvAt.result.value && rvAt.result.value.x === 100 && rvAt.result.value.y === 350, JSON.stringify(rvAt));
  // isEngineHost: one host check for every script (TOOLS 15:09), so cdp.mjs holds no list
  const ieh = typeof m.isEngineHost === "function" ? m.isEngineHost : () => "missing";
  const hostsAll = [...new Set(Object.values(m.ENGINES).flatMap((e) => [e.host, ...(e.alt || [])]))];
  const missT = hostsAll.filter((h) => ieh("https://" + h + "/") !== true);
  check("case12 isEngineHost: every ENGINES host and alt is an engine (" + hostsAll.length + " checked)", hostsAll.length >= 15 && missT.length === 0, JSON.stringify(missT));
  const yes = ["https://images.google.com/", "https://news.google.com/x?y=1", "https://www.google.co.uk/", "https://google.de/", "https://www.google.com.eg/search", "https://www.google.com./", "https://WWW.Google.COM/", "view-source:https://www.bing.com/", "https://chat.openai.com/", "https://us.chatgpt.com/c/1", "https://sub.duckduckgo.com/", "https://www.bing.com./"];
  const yesBad = yes.filter((u) => ieh(u) !== true);
  check("case12 isEngineHost: every country ending, subdomain, trailing dot, case and wrapped URL is an engine", yesBad.length === 0, JSON.stringify(yesBad));
  const no = ["https://google.com.evil.example/", "https://notgoogle.com/", "https://example.com/", "not a url", "", "https://bing.com.evil.example/", "https://evilbing.com/", "https://google.evil/", "https://example.com/?u=https://www.google.com/"];
  const noBad = no.filter((u) => ieh(u) !== false);
  check("case12 isEngineHost: look-alikes, other hosts and a bad URL are not engines", noBad.length === 0, JSON.stringify(noBad));
  check("case12 isEngineHost: no URL at all (undefined, null) is false, never a throw", (() => { try { return ieh(undefined) === false && ieh(null) === false; } catch { return false; } })());
  // 13: FX5 the start page and the results are given time and a second try (TOOLS 15:18: Enter that never left, a results page without the host)
  const e1 = await reach("google", { enterIgnore: 1 });
  check("case13a the first Enter does nothing, the box holds the name, Enter once more searches: reach succeeds with 2 Enters", e1.r.ok === true && e1.f.st.enters === 2 && JSON.stringify(e1.f.st.clicked) === "[3]", JSON.stringify({ r: e1.r, enters: e1.f.st.enters }));
  const e2 = await reach("google", { enterIgnore: 9 });
  check("case13a Enter never searches: fails plainly 'start page did not search' after exactly 2 Enters, nothing clicked", e2.r.ok === false && /start page did not search/.test(e2.r.blocked || "") && e2.f.st.enters === 2 && e2.f.st.clicked.length === 0, JSON.stringify({ r: e2.r, enters: e2.f.st.enters }));
  const p3 = await reach("google", { navPolls: 2 });
  check("case13b the host appears only on the third poll: reach succeeds", p3.r.ok === true && JSON.stringify(p3.f.st.clicked) === "[3]", JSON.stringify(p3.r));
  const sc = await reach("google", { needScroll: true });
  check("case13c the host appears only after one scroll: reach succeeds, exactly one wheel event", sc.r.ok === true && JSON.stringify(sc.f.st.clicked) === "[3]" && sc.f.log.filter((x) => x.wheel !== undefined).length === 1, JSON.stringify({ r: sc.r, wheels: sc.f.log.filter((x) => x.wheel !== undefined).length }));
  const n2 = await reach("adstransparency", { onlyPhrase: "ads transparency center" });
  check("case13d the first name has no result, the second name does: reach succeeds, the second name typed on the results page box", n2.r.ok === true && JSON.stringify(n2.f.st.clicked) === "[3]" && n2.f.st.query === "ads transparency center" && n2.r.host === "adstransparency.google.com", JSON.stringify({ r: n2.r, q: n2.f.st.query }));
  const n0 = await reach("adstransparency", { onlyPhrase: "no such phrase" });
  check("case13e no name gives a result: fails naming both names tried", n0.r.ok === false && /no result with the host adstransparency\.google\.com/.test(n0.r.blocked || "") && /google ads transparency center/.test(n0.r.blocked || "") && /ads transparency center/.test(String(n0.r.blocked).replace("google ads transparency center", "")), JSON.stringify(n0.r));
  check("case13 no engine host is navigated to by the retries", [e1, e2, p3, sc, n2, n0].every((x) => navs(x.f).every((u) => u === m.START_PAGE)), JSON.stringify([e1, n2, n0].map((x) => navs(x.f))));
  // 14: FX7 (review REV-REACH) the box holds something else than the engine name: one Enter only; the click never opens an engine link or an ad
  const bx = await reach("google", { enterIgnore: 9, boxExtra: " maps" });
  check("case14a the box holds a suggestion, not the name: exactly 1 Enter, fails 'start page did not search', nothing clicked", bx.r.ok === false && /start page did not search/.test(bx.r.blocked || "") && bx.f.st.enters === 1 && bx.f.st.clicked.length === 0, JSON.stringify({ r: bx.r, enters: bx.f.st.enters }));
  const clickItems = [{ i: 0, host: "www.bing.com", path: "/", ad: false, form: false }, { i: 1, host: "www.google.de", path: "/imghp", ad: false, form: false }, { i: 2, host: "www.example.org", path: "/aclk", ad: true, form: false }, { i: 3, host: "www.example.org", path: "/plumber", ad: false, form: false }];
  let revealed = null;
  const cc = { async send(method, p = {}) {
    if (method === "Runtime.evaluate") {
      if (p.expression === m.EXPR_RESULTS) return { result: { value: clickItems } };
      const rm = /querySelectorAll\("a\[href\]"\)\[(\d+)\]/.exec(p.expression); if (rm) { revealed = Number(rm[1]); return { result: { value: { x: 100, y: 100 + 50 * revealed } } }; }
    }
    return { result: { value: null } };
  } };
  const ck = await m.maybeClickResult(cc, { rand: () => 0, sleep: async () => {}, signals: { click: true }, allowHost: "www.bing.com" }).catch((e) => ({ crash: e.message }));
  check("case14b the click skips the engine's own links (bing.com, a google country host, even when allowHost names it) and the ad: opens the organic result", ck.clicked === true && ck.host === "www.example.org" && revealed === 3, JSON.stringify({ ck, revealed }));
  // 15: FX7B (review REV-FIX-A) sign-in and account links on a results page are never clicked
  const signItems = [{ i: 0, host: "login.live.com", path: "/", ad: false, form: false }, { i: 1, host: "account.microsoft.com", path: "/", ad: false, form: false }, { i: 2, host: "login.microsoftonline.com", path: "/common", ad: false, form: false }, { i: 3, host: "accounts.google.com", path: "/ServiceLogin", ad: false, form: false }, { i: 4, host: "www.example.org", path: "/signin", ad: false, form: false }, { i: 5, host: "www.example.org", path: "/plumber", ad: false, form: false }];
  let rev2 = null;
  const sc2 = { async send(method, p = {}) {
    if (method === "Runtime.evaluate") {
      if (p.expression === m.EXPR_RESULTS) return { result: { value: signItems } };
      const rm = /querySelectorAll\("a\[href\]"\)\[(\d+)\]/.exec(p.expression); if (rm) { rev2 = Number(rm[1]); return { result: { value: { x: 100, y: 100 + 50 * rev2 } } }; }
    }
    return { result: { value: null } };
  } };
  const sk = await m.maybeClickResult(sc2, { rand: () => 0, sleep: async () => {}, signals: { click: true } }).catch((e) => ({ crash: e.message }));
  check("case15 the click skips sign-in and account links (live.com, a microsoft account host, accounts.google.com, a /signin path): opens the organic result", sk.clicked === true && sk.host === "www.example.org" && rev2 === 5, JSON.stringify({ sk, rev2 }));

  // REACH-ADOPT (HEAD 20:27, OMNIFRAME 20:28): a result click that opens a NEW tab is adopted; the old tab is closed; never a random tab
  const tab2 = (t) => { const s = { typed: "", focus: false }; return { s, async send(method, p = {}) {
    if (method === "Input.dispatchKeyEvent") { if (p.type === "keyDown" && p.key !== "Enter" && p.text && s.focus) s.typed += p.text; return {}; }
    if (method === "Input.dispatchMouseEvent") { if (p.type === "mousePressed") s.focus = true; return {}; }
    if (method === "Runtime.evaluate") { const e = String(p.expression || ""); if (e === m.EXPR_LOC) return { result: { value: { href: t.url, host: new URL(t.url).host } } }; if (e === m.EXPR_BOX) return { result: { value: { x: 400, y: 80 } } }; if (e === m.EXPR_BOXVALUE) return { result: { value: s.typed } }; }
    return { result: { value: null } };
  } }; };
  const reachTab = async (name, newTab, { adoptThrows = false } = {}) => {
    const spec = m.ENGINES[name];
    const { f, sleep } = mk({ spec, newTab });
    const calls = [], made = {};
    const adopt = async ({ targetId }) => { calls.push(targetId); if (adoptThrows) throw new Error("adopt broke"); const c = tab2(f.st.opened.find((x) => x.targetId === targetId)); made[targetId] = c; return { sessionId: "S-" + targetId, conn: c }; };
    const r = await m.reachEngine(f, name, { rand: () => 0.5, sleep, signals: {}, adopt }).catch((e) => ({ crash: String(e.message) }));
    return { f, r, calls, made, sleep };
  };
  for (const [tag, nt] of [["A1 opener", {}], ["A2 no openerId, newest on the picked host", { opener: false }]]) {
    const a = await reachTab("google", nt);
    const before = a.f.st.typed;
    const q = a.r.conn ? await m.typeQuery(a.r.conn, "plumber near me", { rand: () => 0.5, sleep: a.sleep }).catch((e) => ({ crash: e.message })) : null;
    check(tag + ": the lane adopts the tab the click opened: targetId T2, sessionId S-T2, its own conn", a.r.ok === true && a.r.targetId === "T2" && a.r.sessionId === "S-T2" && a.r.conn === a.made.T2 && a.r.host === "www.google.com", JSON.stringify({ r: a.r, calls: a.calls }));
    check(tag + ": the query is typed in the NEW tab (matched), the old tab gets no key after the click, the old tab is closed and the new one is not", !!q && q.matched === true && a.made.T2.s.typed === "plumber near me" && a.f.st.typed === before && a.f.st.closed.includes("T1") && !a.f.st.closed.includes("T2"), JSON.stringify({ q, typed2: a.made.T2 && a.made.T2.s.typed, old: a.f.st.typed, closed: a.f.st.closed }));
  }
  const a3a = await reachTab("google", { open: false, pre: [{ targetId: "T7", type: "page", url: "https://www.google.com/" }] });
  check("A3 no tab opened, an older tab on the picked host exists: NOT REACHED 'no new tab', nothing adopted, nothing typed, nothing closed", a3a.r.ok === false && /no new tab/.test(a3a.r.blocked || "") && a3a.calls.length === 0 && a3a.f.st.closed.length === 0, JSON.stringify({ r: a3a.r, calls: a3a.calls, closed: a3a.f.st.closed }));
  const a3b = await reachTab("google", { opener: false, url: "https://other.example/" });
  check("A3 a new tab with no opener on another host is never taken: NOT REACHED, nothing adopted, nothing closed", a3b.r.ok === false && a3b.calls.length === 0 && a3b.f.st.closed.length === 0, JSON.stringify({ r: a3b.r, calls: a3b.calls, closed: a3b.f.st.closed }));
  const a4 = await reachTab("google", { url: "https://other.example/" });
  check("A4 the opened tab is on another host: NOT REACHED 'the new tab is not <host>', nothing adopted or typed, the stray tab closed, the old tab kept", a4.r.ok === false && /the new tab is not www\.google\.com/.test(a4.r.blocked || "") && a4.calls.length === 0 && a4.f.st.closed.includes("T2") && !a4.f.st.closed.includes("T1"), JSON.stringify({ r: a4.r, calls: a4.calls, closed: a4.f.st.closed }));
  const a5 = await reachTab("google", {}, { adoptThrows: true });
  check("A5 a lane that throws after the click leaves no tab open (both the old and the new tab are closed in a finally)", /adopt broke/.test(a5.r.crash || "") && a5.f.st.closed.includes("T1") && a5.f.st.closed.includes("T2"), JSON.stringify({ r: a5.r, closed: a5.f.st.closed }));
  check("A6 reachedConn(result, conn) is the adopted conn when there is one, else the conn given", typeof m.reachedConn === "function" && m.reachedConn({ conn: "N" }, "O") === "N" && m.reachedConn({ ok: true }, "O") === "O" && m.reachedConn(null, "O") === "O", typeof m.reachedConn);
  {
    const bad = []; let seen = 0;
    for (const d of [dir, path.join(dir, "..", "collector", "src")]) for (const fn of fs.existsSync(d) ? fs.readdirSync(d) : []) {
      if (!/\.mjs$/.test(fn) || /^test-|\.test\./.test(fn) || fn === "lib-reach-engine.mjs") continue;
      const code = fs.readFileSync(path.join(d, fn), "utf8").split("\n").map((l) => l.replace(/\/\/.*$/, "")).filter((l) => !/^\s*import\b/.test(l)).join("\n");
      if (!/\breachEngine\b/.test(code)) continue;
      seen++;
      if (!/\breachedConn\(/.test(code)) bad.push(fn);
    }
    check("A6 repo guard: every caller of reachEngine uses its returned handle (reachedConn), none keeps the pre-click conn", seen >= 3 && bad.length === 0, JSON.stringify({ seen, bad }));
  }
  // REACHFIX (HEAD 21:10): the three live faults on the warm profile
  const mkEl = (tag, attrs, rect, extra = {}) => { const e = { tag, tagName: tag.toUpperCase(), attrs, rect, ...extra }; e.matches = (s) => s.split(",").some((part) => { const mm = /^([a-z]*)((?:\[[^\]]+\])*)$/.exec(part.trim()); if (!mm) return false; if (mm[1] && mm[1] !== e.tag) return false; return [...mm[2].matchAll(/\[([a-z-]+)(?:=([^\]]+))?\]/g)].every((a) => a[2] === undefined ? e.attrs[a[1]] !== undefined : e.attrs[a[1]] === a[2]); }); e.getBoundingClientRect = () => ({ x: rect[0], y: rect[1], width: rect[2], height: rect[3] }); e.shadowRoot = null; return e; };
  // a page of flat elements; a click focuses the sized element under the point; a key appends to the focused one (value for INPUT, text for a contenteditable)
  const flatPage = (els) => { const st = { focus: null }; const doc = { querySelectorAll: () => els, get activeElement() { return st.focus; } };
    return { st, async send(method, p = {}) {
      if (method === "Input.dispatchMouseEvent") { if (p.type === "mousePressed") st.focus = els.find((e) => e.rect[2] && p.x >= e.rect[0] && p.x <= e.rect[0] + e.rect[2] && p.y >= e.rect[1] && p.y <= e.rect[1] + e.rect[3]) || null; return {}; }
      if (method === "Input.dispatchKeyEvent") { const f = st.focus; if (f && p.type === "keyDown" && p.key !== "Enter" && p.text && p.key !== "Backspace") { if (f.tag === "input" || f.tag === "textarea") f.value = (f.value || "") + p.text; else if (f.attrs.role === "textbox") f.textContent = (f.textContent || "") + p.text; } return {}; }
      if (method === "Runtime.evaluate") { const e = String(p.expression || ""); if (e === m.EXPR_BOX || e === m.EXPR_BOXVALUE) return { result: { value: new Function("document", "return " + e)(doc) } }; }
      return { result: { value: null } };
    } }; };
  const trendsEls = [mkEl("input", { type: "text" }, [0, 0, 0, 0], { value: "" }), mkEl("div", { role: "combobox", "aria-label": "Select country" }, [899, 4, 200, 56]), mkEl("input", { type: "text", "aria-label": "Search" }, [555, 248, 345, 30], { value: "" })];
  const trp = flatPage(trendsEls);
  const trq = await m.typeQuery(trp, "website design company", { rand: () => 0.5, sleep: async () => {}, submit: false }).catch((e) => ({ crash: e.message }));
  check("RF1 trends: a sized combobox DIV (Select country) comes before the real Search input in the page: the query goes into the input, the box check matches", trq.ok === true && trq.matched === true && trendsEls[2].value === "website design company" && !trendsEls[1].textContent, JSON.stringify({ trq, v: trendsEls[2].value }));
  const gemEls = [mkEl("input", { type: "file" }, [0, 0, 0, 0], { value: "" }), mkEl("div", { role: "textbox", contenteditable: "true", "aria-label": "Enter a prompt for Gemini" }, [508, 336, 438, 24], { textContent: "" }), mkEl("div", { contenteditable: "true" }, [-99492, 348, 0, 1], { textContent: "" })];
  const gmp = flatPage(gemEls);
  const gmq = await m.typeQuery(gmp, "website design company", { rand: () => 0.5, sleep: async () => {}, submit: false }).catch((e) => ({ crash: e.message }));
  check("RF2 gemini: the prompt box is a contenteditable DIV role=textbox: it is found, the whole query is typed in it and the box check reads its text back equal", gmq.ok === true && gmq.matched === true && gemEls[1].textContent === "website design company", JSON.stringify({ gmq, t: gemEls[1].textContent }));
  const rg = mk({ spec: m.ENGINES.google, deadClicks: 1 });
  const rr1 = await m.reachEngine(rg.f, "google", { rand: () => 0.5, sleep: rg.sleep, signals: {} }).catch((e) => ({ crash: e.message }));
  check("RF3 google: the first click on the picked result did nothing: one more click on the same result after a pause, then the tab is on the engine host", rr1.ok === true && rg.f.log.filter((x) => x.click === 3).length === 2, JSON.stringify({ rr1, clicks: rg.f.log.filter((x) => x.click !== undefined) }));
  const rg2 = mk({ spec: m.ENGINES.google, deadClicks: 99 });
  const rr2 = await m.reachEngine(rg2.f, "google", { rand: () => 0.5, sleep: rg2.sleep, signals: {} }).catch((e) => ({ crash: e.message }));
  check("RF3 google: a page that ignores every click gets exactly one more click, never more: NOT REACHED", rr2.ok === false && rg2.f.log.filter((x) => x.click === 3).length === 2, JSON.stringify({ rr2, n: rg2.f.log.filter((x) => x.click === 3).length }));

  // HUMANPACE (head 03:35, owner 03:33): the speed of a person. (a) nothing is done on a page that is still loading, (b) three pauses of 1.5-4 s,
  // (c) 80-220 ms between keys, (d) after Enter the wait for the load runs up to the reader's own timeout, no 10 s cap
  const hpNames = Object.keys(m.ENGINES);
  const hpBefore = (log, i) => { let j = i - 1; while (j >= 0 && log[j].move) j--; return j >= 0 && log[j].sleep !== undefined ? log[j].sleep : null; };
  const hpMin = 1500, hpMax = 4000;
  const hpLow = () => 0, hpHigh = () => 0.999999;
  for (const name of hpNames) {
    const x = await reach(name, { loadPolls: 3 });
    check("HP-a " + name + ": no key and no click while the page is loading (after the start page, Enter and the result click)", x.r.ok === true && x.f.st.early === 0 && x.f.st.loading === 0, JSON.stringify({ early: x.f.st.early, loading: x.f.st.loading, r: x.r }));   // loading 0: it returns only when the page it stands on has loaded
  }
  {
    const ta = mk({ startMode: "results" }); ta.f.st.loading = 3;
    const tar = await m.typeQuery(ta.f, "emergency plumber Denver CO", { rand: () => 0.5, sleep: ta.sleep }).catch((e) => ({ crash: e.message }));
    check("HP-a typeQuery: no key and no click while the engine page is loading, and it returns only when the result page has loaded", tar.ok === true && ta.f.st.early === 0 && ta.f.st.loading === 0, JSON.stringify({ early: ta.f.st.early, loading: ta.f.st.loading, tar }));
  }
  for (const name of hpNames) {
    for (const [lab, rv, rf] of [["min", hpMin, hpLow], ["max", hpMax, hpHigh]]) {
      const okAt = (v) => v !== null && (lab === "min" ? v === rv : v > rv - 10 && v <= rv);
      const x = await reach(name, {}, { rand: rf }), L = x.f.log;
      const ei = L.findIndex((e) => e.key === "keyDown" && e.k === "Enter"), pe = hpBefore(L, ei);
      check("HP-b " + name + " " + lab + ": a pause of " + rv + " ms sits right before Enter on the start page", okAt(pe), JSON.stringify({ pe }));
      const bi = L.findIndex((e) => e.click === "box"), pb = hpBefore(L, bi);
      check("HP-b " + name + " " + lab + ": a pause of " + rv + " ms sits right before the click into the start-page box", okAt(pb), JSON.stringify({ pb }));
      if (!m.ENGINES[name].stay) {
        const ci = L.findIndex((e) => e.click !== undefined && e.click !== "box"), pc = hpBefore(L, ci);
        check("HP-b " + name + " " + lab + ": a pause of " + rv + " ms sits right before the click on the engine result", ci >= 0 && okAt(pc), JSON.stringify({ ci, pc }));
      }
      const q = mk({ startMode: "results" });
      await m.typeQuery(q.f, "emergency plumber Denver CO", { rand: rf, sleep: q.sleep });
      const Q = q.f.log, qb = Q.findIndex((e) => e.click === "box"), qe = Q.findIndex((e) => e.key === "keyDown" && e.k === "Enter");
      check("HP-b " + name + " " + lab + ": engine box: a pause of " + rv + " ms before the click into the box", okAt(hpBefore(Q, qb)), JSON.stringify({ p: hpBefore(Q, qb) }));
      check("HP-b " + name + " " + lab + ": engine box: a pause of " + rv + " ms between the last key and Enter", okAt(hpBefore(Q, qe)), JSON.stringify({ p: hpBefore(Q, qe) }));
    }
  }
  for (const [lab, rv, rf] of [["min", 80, hpLow], ["max", 220, hpHigh]]) {
    const x = await reach("google", {}, { rand: rf }), L = x.f.log, end = L.findIndex((e) => e.key === "keyDown" && e.k === "Enter");
    const gaps = []; let prev = -1;
    for (let i = 0; i < end; i++) if (L[i].key === "keyDown" && L[i].text) { if (prev >= 0) gaps.push(L.slice(prev + 1, i).filter((e) => e.sleep !== undefined).reduce((a, e) => a + e.sleep, 0)); prev = i; }
    check("HP-c " + lab + ": the gap between two keys is " + rv + " ms at the " + lab + " random", gaps.length === 5 && gaps.every((g) => lab === "min" ? g === rv : g > rv - 1 && g <= rv), JSON.stringify(gaps));
  }
  {
    const x = await reach("google", { resultsLoad: 30 }, { resultsMs: 15000 });
    check("HP-d after Enter a result page that loads in 12 s is waited for (no 10 s cap): nothing acted on while loading, engine reached", x.r.ok === true && x.f.st.early === 0, JSON.stringify({ early: x.f.st.early, r: x.r }));
    const n = await reach("google", { resultsLoad: 1e9 }, { resultsMs: 2000 });
    check("HP-d a result page that never finishes loading within the reader's own timeout: blocked, no click", n.r.ok === false && /did not finish loading/.test(n.r.blocked || "") && n.f.st.early === 0 && n.f.st.clicked.length === 0, JSON.stringify({ r: n.r, early: n.f.st.early }));
    const tq = mk({ startMode: "results", loadPolls: 30 });
    const tr = await m.typeQuery(tq.f, "emergency plumber Denver CO", { rand: () => 0.5, sleep: tq.sleep, resultsMs: 15000 }).catch((e) => ({ crash: e.message }));
    check("HP-d typeQuery: after Enter the load is waited for up to the reader's own timeout (12 s load, 15 s timeout)", tr.ok === true && tq.f.st.loading === 0, JSON.stringify({ tr, loading: tq.f.st.loading }));
  }
  // HP-c rhythm (review): the rhythm signal is ON by default in live runs (lib-signals.mjs); its gap between two keys keeps the 80-220 ms of HEAD 03:35
  for (const [lab, rv] of [["min", 0.06], ["max", 0.999999]]) {
    const x = await reach("google", {}, { rand: () => rv, signals: { rhythm: true } }), L = x.f.log, end = L.findIndex((e) => e.key === "keyDown" && e.k === "Enter");
    const gaps = []; let prev = -1;
    for (let i = 0; i < end; i++) if (L[i].key === "keyDown" && L[i].text) { if (prev >= 0) gaps.push(L.slice(prev + 1, i).filter((e) => e.sleep !== undefined).reduce((a, e) => a + e.sleep, 0)); prev = i; }
    check("HP-c rhythm on " + lab + ": the gap between two keys is 80-220 ms", gaps.length === 5 && gaps.every((g) => g >= 80 && g <= 220), JSON.stringify(gaps));
  }
  // HP-e (review): a readyState read that throws (the page is changing: Execution context was destroyed) or answers an exception is still loading
  for (const kind of ["throws", "answers an exception"]) {
    const x = mk({ spec: m.ENGINES.google, loadPolls: 3 }), f = x.f;
    const conn = { send: async (meth, p) => {
      if (meth === "Runtime.evaluate" && p && p.expression === m.EXPR_READY && f.st.loading > 0) {
        f.st.loading--;
        if (kind === "throws") throw new Error("Execution context was destroyed.");
        return { result: { type: "object", subtype: "error" }, exceptionDetails: { text: "Uncaught" } };
      }
      return f.send(meth, p);
    } };
    const r = await m.reachEngine(conn, "google", { rand: () => 0.5, sleep: x.sleep, signals: {} }).catch((e) => ({ crash: String(e.message) }));
    check("HP-e google: a readyState read that " + kind + " is still loading: no key and no click until it answers true", r.ok === true && f.st.early === 0 && f.st.loading === 0, JSON.stringify({ early: f.st.early, loading: f.st.loading, r }));
  }
  return results;
}

const LR = "lib-reach-engine.mjs";
const MUTANTS = [
  { name: "r1 reachEngine navigates to the engine URL", patches: [{ file: LR, from: "await conn.send('Page.navigate', { url: START_PAGE });", to: "await conn.send('Page.navigate', { url: 'https://' + spec.host + '/' });" }], expect: [/^case1 google: the only Page\.navigate/] },
  { name: "r2 typePhrase sends a char event", patches: [{ file: LR, from: "await typeKey(conn, ch);", to: "await typeKey(conn, ch); await conn.send('Input.dispatchKeyEvent', { type: 'char', key: ch, text: ch });" }], expect: [/^case1 google: the word/, /^case5/] },
  { name: "f1 the shadow walk is removed", patches: [{ file: LR, from: 'if(x.shadowRoot&&c[1]<8)q.push([x.shadowRoot,c[1]+1])', to: '' }], expect: [/^case8 shadow: the box 4 shadow roots deep/, /^case8 shadow: the box value/] },
  { name: "f3 the results wait takes the first non-empty list", patches: [{ file: LR, from: "(v) => Array.isArray(v) && pickResult(v, spec)", to: "(v) => Array.isArray(v) && v.length > 0" }], expect: [/^case10 late results/] },
  { name: "f4 the REVEAL marker is put back in front of the expression", patches: [{ file: LR, from: "export const exprReveal = (i) => '(function(){var a=", to: "export const exprReveal = (i) => 'REVEAL ' + Number(i) + ' ' + '(function(){var a=" }], expect: [/^case11 \(g\)/] },
  { name: "h1 isEngineHost keeps the trailing dot", patches: [{ file: LR, from: "host = host.toLowerCase().replace(/\\.+$/, '');", to: "host = host.toLowerCase();" }], expect: [/^case12 isEngineHost: every country ending/] },
  { name: "h2 isEngineHost matches the exact host only", patches: [{ file: LR, from: " || host.endsWith('.' + e))", to: ")" }], expect: [/^case12 isEngineHost: every country ending/] },
  { name: "h3 isEngineHost matches a look-alike suffix", patches: [{ file: LR, from: "host === e || host.endsWith('.' + e)", to: "host === e || host.endsWith(e)" }], expect: [/^case12 isEngineHost: look-alikes/] },
  { name: "r3 typeQuery accepts site:", patches: [{ file: LR, from: "checkQuery(query);", to: "if (false) checkQuery(query);" }], expect: [/^case4 refused/] },

  { name: "x1 no second Enter on the start page", patches: [{ file: LR, from: "    await pause(rand, sleep);   // P4b\n    await pressEnter(conn);\n    res = await", to: "    res = await" }], expect: [/^case13a the first Enter/] },
  { name: "x2 one read of the results, no polling", patches: [{ file: LR, from: "let v = await waitValue(conn, EXPR_RESULTS, hasHost, resultsMs, sleep);", to: "let v = await evalValue(conn, EXPR_RESULTS); if (!hasHost(v)) v = null;" }, { file: LR, from: "return waitValue(conn, EXPR_RESULTS, hasHost, scrollMs, sleep);", to: "const w = await evalValue(conn, EXPR_RESULTS); return hasHost(w) ? w : null;" }], expect: [/^case13b/] },
  { name: "x3 no scroll", patches: [{ file: LR, from: "await conn.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 400, y: 400, deltaX: 0, deltaY: 400 });", to: "" }], expect: [/^case13c/] },
  { name: "x4 no second name", patches: [{ file: LR, from: "if (!items && spec.type2) {", to: "if (false) {" }], expect: [/^case13d/] },
  { name: "x5 names tried not told", patches: [{ file: LR, from: " + ' (names tried: ' + tried.map((n) => JSON.stringify(n)).join(', ') + ')'", to: "" }], expect: [/^case13e/] },
  { name: "y1 the box check after the first Enter is removed", patches: [{ file: LR, from: "if (held == null || String(held).trim() !== spec.type) return {", to: "if (false) return {" }], expect: [/^case14a/] },
  { name: "z1 the click may open a sign-in or account link", patches: [{ file: LR, from: "&& !isAccountLink(x) &&", to: "&&" }], expect: [/^case15/] },
  { name: "ra1 no adopt: the lane stays on the old tab", patches: [{ file: LR, from: "cand = (opn.length ? opn : onHost).slice(-1)[0] || null;", to: "cand = null;" }], expect: [/^A1 opener/, /^A2 no openerId/] },
  { name: "ra2 a failed lane leaves its tabs open (no close in the catch)", patches: [{ file: LR, from: "    await closeTab(ownId);\n    throw e;", to: "    throw e;" }], expect: [/^A5/] },
  { name: "ra3 the old tab is not closed after the adoption", patches: [{ file: LR, from: "if (success && adoptedTab) await closeTab(ownId);", to: "" }], expect: [/^A1 opener: the query is typed/] },
  { name: "ra4 any new tab is taken, whatever its host", patches: [{ file: LR, from: "const onHost = fresh.filter((x) => urlOnSpec(x.url, spec));", to: "const onHost = fresh;" }], expect: [/^A3 a new tab with no opener/] },
  { name: "ra5 the opener tab is adopted before its host is checked", patches: [{ file: LR, from: "const opn = mine.filter((x) => urlOnSpec(x.url, spec));", to: "const opn = mine;" }], expect: [/^A4/] },
  { name: "ra6 station-check types in the pre-click conn", patches: [{ file: "station-check.mjs", from: "typeQuery(reachedConn(reach, conn), phrase, o)", to: "typeQuery(conn, phrase, o)" }], expect: [/^A6 repo guard/] },
  { name: "rf1 an input no longer wins over a role element", patches: [{ file: LR, from: "if(/^(INPUT|TEXTAREA)$/.test(x.tagName))return x;if(!alt)alt=x", to: "return x" }], expect: [/^RF1/] },
  { name: "rf2 role=textbox is not a box", patches: [{ file: LR, from: ", [role=combobox], [role=textbox]'", to: ", [role=combobox]'" }], expect: [/^RF2/] },
  { name: "rf2b the box value reads .value only", patches: [{ file: LR, from: "e?(e.value!==undefined?e.value:(e.innerText||e.textContent||\"\")):null", to: "e?e.value:null" }], expect: [/^RF2/] },
  { name: "rf3 no second click", patches: [{ file: LR, from: "if (t >= reclickMs && !reclicked", to: "if (false && !reclicked" }], expect: [/^RF3 google: the first click/] },
  { name: "rf3b the second click repeats without bound", patches: [{ file: LR, from: "reclicked = true; const at2", to: "const at2" }], expect: [/^RF3 google: a page that ignores/] },
  { name: "hp1 no pause before the click on the engine result", patches: [{ file: LR, from: "  await pause(rand, sleep);   // P1 before the click on the engine's result\n", to: "" }], expect: [/^HP-b google (min|max): a pause of \d+ ms sits right before the click on the engine result/] },
  { name: "hp2 no pause before the click into the engine box", patches: [{ file: LR, from: "  await pause(rand, sleep);   // P2 before the click into the engine box\n", to: "" }], expect: [/^HP-b google (min|max): engine box: a pause of \d+ ms before the click/] },
  { name: "hp3 no pause between the last key and Enter in the engine box", patches: [{ file: LR, from: "    await pause(rand, sleep);   // P3 between the last key and Enter\n", to: "" }], expect: [/^HP-b google (min|max): engine box: a pause of \d+ ms between the last key and Enter/] },
  { name: "hp4 no pause before Enter on the start page", patches: [{ file: LR, from: "  await pause(rand, sleep);   // P4 between the last key and Enter on the start page\n", to: "" }], expect: [/^HP-b google (min|max): a pause of \d+ ms sits right before Enter on the start page/] },
  { name: "hp5 no pause before the click into the start-page box", patches: [{ file: LR, from: "  await pause(rand, sleep);   // P0 before the click into the start-page box\n", to: "" }], expect: [/^HP-b google (min|max): a pause of \d+ ms sits right before the click into the start-page box/] },
  { name: "hp6 the pause minimum is 400 ms", patches: [{ file: LR, from: "PAUSE_MIN_MS = 1500;", to: "PAUSE_MIN_MS = 400;" }], expect: [/^HP-b google min/] },
  { name: "hp7 the pause maximum is 9 s", patches: [{ file: LR, from: "PAUSE_MAX_MS = 4000;", to: "PAUSE_MAX_MS = 9000;" }], expect: [/^HP-b google max/] },
  { name: "hp8 the key gap minimum is 90 ms", patches: [{ file: LR, from: "KEY_GAP_MIN_MS = 80;", to: "KEY_GAP_MIN_MS = 90;" }], expect: [/^HP-c min/] },
  { name: "hp9 the key gap maximum is 900 ms", patches: [{ file: LR, from: "KEY_GAP_MAX_MS = 220;", to: "KEY_GAP_MAX_MS = 900;" }], expect: [/^HP-c max/] },
  { name: "hp10 no load wait after the start page opens", patches: [{ file: LR, from: "  if (!await waitLoaded(conn, resultsMs, sleep)) return { ok: false, blocked: 'start page did not finish loading'", to: "  if (false) return { ok: false, blocked: 'start page did not finish loading'" }], expect: [/^HP-a google/] },
  { name: "hp11 no load wait after Enter on the start page", patches: [{ file: LR, from: "  if (!await waitLoaded(conn, resultsMs, sleep, true)) return { ok: false, blocked: 'the result page did not finish loading', host: res.host", to: "  if (false) return { ok: false, blocked: 'the result page did not finish loading', host: res.host" }], expect: [/^HP-a bing/] },
  { name: "hp12 no load wait on the engine page after the click", patches: [{ file: LR, from: "    if (land) { if (!await waitLoaded(conn, resultsMs, sleep, true)) return", to: "    if (land) { if (false) return" }], expect: [/^HP-a google/] },
  { name: "hp13 typeQuery does not wait for the page before its box", patches: [{ file: LR, from: "  if (!await waitLoaded(conn, resultsMs, sleep)) return { ok: false, matched: false, blocked: 'page did not finish loading' };", to: "" }], expect: [/^HP-a typeQuery/] },
  { name: "hp14 typeQuery does not wait for the result page after Enter", patches: [{ file: LR, from: "    if (!await waitLoaded(conn, resultsMs, sleep, true)) return { ok: false, matched:", to: "    if (false) return { ok: false, matched:" }], expect: [/^HP-d typeQuery/] },
  { name: "hp15 the load wait after Enter is capped at 10 s", patches: [{ file: LR, from: "  if (!await waitLoaded(conn, resultsMs, sleep, true)) return { ok: false, blocked: 'the result page did not finish loading', host: res.host", to: "  if (!await waitLoaded(conn, Math.min(resultsMs, 10000), sleep, true)) return { ok: false, blocked: 'the result page did not finish loading', host: res.host" }], expect: [/^HP-d after Enter a result page that loads/] },
  { name: "hp16 a page that never loads is acted on anyway", patches: [{ file: LR, from: "    await sleep(400);\n  }\n  return false;\n}", to: "    await sleep(400);\n  }\n  return true;\n}" }], expect: [/^HP-d a result page that never finishes/] },
  { name: "hp17 the rhythm key gap is 60-220 ms", patches: [{ file: LR, from: "      await sleep(keyGap(rand));\n      if (ch === ' ')", to: "      await sleep(60 + rand() * 160);\n      if (ch === ' ')" }], expect: [/^HP-c rhythm on min/] },
  { name: "hp18 a readyState read that throws counts as loaded", patches: [{ file: LR, from: "} catch { /* the page is changing: still loading */ }", to: "} catch { return true; }" }], expect: [/^HP-e google: a readyState read that throws/] },
  { name: "hp19 a readyState read that answers an exception counts as loaded", patches: [{ file: LR, from: "if (!(r && r.exceptionDetails)) {", to: "if (true) {" }], expect: [/^HP-e google: a readyState read that answers an exception/] },
  { name: "y2 the click may open an engine host", patches: [{ file: LR, from: "x && !x.ad && !x.form && !isEngineHost(x.host) &&", to: "x && !x.ad && !x.form &&" }], expect: [/^case14b/] },
];
if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-reach-engine.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "REACH ENGINE", scenarios, MUTANTS, scriptsDir, argv: A }));
}