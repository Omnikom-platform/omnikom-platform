// Usage: node test-browse-scripts.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// BROWSE-LIKE-A-PERSON B3 (owner 2026-12-12: "use the search boxes that are inside the browser ... use normal phrases, not links"): the scripts that open a tab,
// index a site or hand out capture work no longer load a built link on an engine. Fakes only: a fake cdp records every call; no browser, no network.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
const T = async (fn) => { try { return await fn(); } catch (e) { return [false, "threw: " + (e && e.message)]; } };
const src = (dir, f) => fs.readFileSync(path.join(dir, f), "utf8");

function fakeCdp() {
  const calls = [], listeners = new Set();
  const send = async (method, params = {}, sessionId) => {
    calls.push({ method, params, sessionId });
    if (method === "Target.createTarget") return { targetId: "T1" };
    if (method === "Target.attachToTarget") return { sessionId: "S1" };
    if (method === "Page.navigate") setTimeout(() => { for (const l of [...listeners]) l({ sessionId: "S1", method: "Page.loadEventFired" }); }, 0);
    return {};
  };
  return { calls, listeners, send };
}

async function scenarios(dir) {
  const results = [], check = checker(results);
  const v = await imp(dir, "vantage.mjs");
  const nap = async () => {};

  { const [ok, detail] = await T(async () => {
    const bad = [];
    for (const u of ["https://www.google.com/search?q=x", "https://www.bing.com/", "https://chatgpt.com/", "https://gemini.google.com/app", "https://www.perplexity.ai/", "https://www.google.com/maps/search/x", "https://copilot.microsoft.com/"]) {
      for (const [name, fn] of [["openPlain", (c) => v.openPlain(c, u, { sleep: nap })], ["openPage", (c) => v.openPage(c, u)]]) {
        const c = fakeCdp(); let err = null;
        try { await fn(c); } catch (e) { err = e; }
        if (!err || !/engine/i.test(err.message)) bad.push(name + " " + u + " did not refuse");
        if (c.calls.some((x) => x.method === "Page.navigate")) bad.push(name + " " + u + " navigated");
      }
    }
    return [bad.length === 0, bad.slice(0, 3).join(" | ")];
  }); check("V1: the choke point openTab refuses an engine address (openPlain and openPage) and sends no Page.navigate", ok, detail); }

  { const [ok, detail] = await T(async () => {
    const bad = [];
    for (const u of ["chrome://newtab/", "https://ipinfo.io/json", "https://example.test/page"]) {
      const c = fakeCdp(); await v.openPlain(c, u, { sleep: nap });
      const nav = c.calls.find((x) => x.method === "Page.navigate");
      if (!nav || nav.params.url !== u) bad.push("did not open " + u);
    }
    return [bad.length === 0, bad.join(" | ")];
  }); check("V2: the start page chrome://newtab/ and a non-engine address still open", ok, detail); }

  { const [ok, detail] = await T(async () => {
    const bad = [], seen = [];
    const cdp = { send: async (m, p, sid) => { seen.push({ m, p, sid }); return {}; } };
    const stub = async (conn, name, opts) => { await conn.send("Runtime.evaluate", { expression: "1" }); seen.push({ name, signals: opts.signals }); return { ok: true, host: "www.google.com", defaultSearchHost: "www.bing.com" }; };
    const r = await v.reachInTab(cdp, "S9", "google", { reach: stub, env: {} });
    if (!r || r.defaultSearchHost !== "www.bing.com") bad.push("result not returned " + JSON.stringify(r));
    if (!seen.find((x) => x.sid === "S9" && x.m === "Runtime.evaluate")) bad.push("conn does not carry the session id");
    const s = seen.find((x) => x.name === "google");
    if (!s || !s.signals || !(s.signals.rhythm && s.signals.dwell && s.signals.click && s.signals.idle)) bad.push("signals not ON by default " + JSON.stringify(s));
    return [bad.length === 0, bad.join(" | ")];
  }); check("V3: reachInTab reaches an engine by NAME through reachEngine on the tab's own session, signals ON by default", ok, detail); }

  { const [ok, detail] = await T(async () => {
    const bad = [], vs = src(dir, "vantage.mjs");
    if (v.FOOTER_URL !== "chrome://newtab/") bad.push("the footer proof opens " + v.FOOTER_URL + ", not the start page");
    if (!/defaultSearchHost/.test(vs)) bad.push("the probe does not record defaultSearchHost");
    if (/ORIGINS\s*=\s*\[\s*["'\x60]https?:\/\//.test(vs) || /GOOGLE_HOME\s*=\s*["'\x60]https?:/.test(vs)) bad.push("an engine address is still written as a literal");
    return [bad.length === 0, bad.join(" | ")];
  }); check("V4: the vantage probe starts on START_PAGE, records defaultSearchHost and holds no engine URL literal", ok, detail); }

  { const [ok, detail] = await T(async () => {
    const bad = [], S = await imp(dir, "lib-signals.mjs");
    const all = S.signalsFromEnv({}), none = S.signalsFromEnv({ PEWP_SIGNALS: "none" }), two = S.signalsFromEnv({ PEWP_SIGNALS: "rhythm, click" });
    if (!(all.rhythm && all.dwell && all.click && all.idle)) bad.push("default " + JSON.stringify(all));
    if (none.rhythm || none.dwell || none.click || none.idle) bad.push("none " + JSON.stringify(none));
    if (!(two.rhythm && two.click && !two.dwell && !two.idle)) bad.push("list " + JSON.stringify(two));
    return [bad.length === 0, bad.join(" | ")];
  }); check("G1: PEWP_SIGNALS: all four ON by default, 'none' switches all off, a comma list switches on only those", ok, detail); }

  { const [ok, detail] = await T(async () => {
    const bad = [], I = await imp(dir, "import-index.mjs"), d = I.def;
    const good = { engine: "google", query: "Sample Valley Realty", matchedHost: "samplevalley.test", listedUrls: ["https://samplevalley.test/"], serviceChecks: [{ service: "loans", listed: true }] };
    const r = d.check(good);
    if (r.errors.length) bad.push("a name phrase with a matched host was rejected: " + r.errors.join("; "));
    else if (r.row.resultCount !== null || !/indexed count not measured/.test(String(r.row.countText))) bad.push("row " + JSON.stringify(r.row));
    if (!d.check({ ...good, query: "site:samplevalley.test" }).errors.length) bad.push("a site: query was accepted");
    if (!d.check({ ...good, matchedHost: undefined }).errors.length) bad.push("no matchedHost was accepted");
    if (!d.check({ ...good, query: "https://samplevalley.test/" }).errors.length) bad.push("a URL query was accepted");
    return [bad.length === 0, bad.join(" | ")];
  }); check("I1: import-index takes the business name as a phrase with a matched host, marks 'indexed count not measured', refuses a site: or URL query", ok, detail); }

  { const [ok, detail] = await T(async () => {
    const bad = [], s = src(dir, "local-grid.mjs"), m = /const INSTRUCTIONS = (.*)\n/.exec(s);
    if (!m) return [false, "no INSTRUCTIONS line"];
    if (/mapsUrl|https?:\/\//.test(m[1])) bad.push("the instruction names a mapsUrl or an address");
    if (!/type/i.test(m[1]) || !/Google/.test(m[1])) bad.push("the instruction does not say to open Maps from Google and type");
    if (/\$\{r\.mapsUrl\}/.test(s)) bad.push("requests.md still prints a mapsUrl");
    return [bad.length === 0, bad.join(" | ")];
  }); check("L1: local-grid's instruction says open Maps from Google and type the query; requests.md prints no address", ok, detail); }

  { const [ok, detail] = await T(async () => {
    const bad = [];
    for (const f of ["work-browser.mjs", "clean-browser.mjs", "direct-browser.mjs"]) {
      const m = /const BROWSER_ARGS = \[([\s\S]*?)\];/.exec(src(dir, f));
      if (!m || !/START_PAGE\s*\]?\s*$/.test(m[1].trim()) || /about:blank/.test(m[1])) bad.push(f + " does not start on START_PAGE");
    }
    return [bad.length === 0, bad.join(" | ")];
  }); check("B1: the three launchers start the browser on START_PAGE, not about:blank", ok, detail); }

  { const [ok, detail] = await T(async () => {
    const bad = [], a = src(dir, "ai-ask-engine.mjs"), cfg = JSON.parse(src(dir, "work-browser-engines.json"));
    if (/Input\.insertText/.test(a)) bad.push("the composer is filled by Input.insertText");
    if (!/key\('v',86,2\)/.test(a)) bad.push("the paste is not a real Ctrl+V key event");
    if (/entry==='paste'/.test(a)) bad.push("one engine still has a different entry path than the Ctrl+V paste");
    if (!/reachEngine\(/.test(a)) bad.push("the engine is not reached by reachEngine");
    if (/Page\.navigate/.test(a) || /\bC\.base\b/.test(a)) bad.push("the engine page is still loaded by a link (Page.navigate or C.base)");
    if (!/START_PAGE/.test(a)) bad.push("the tab does not open on START_PAGE");
    for (const k of ["chatgpt", "gemini", "perplexity"]) for (const f of ["base", "origin", "url"]) if (cfg[k] && Object.prototype.hasOwnProperty.call(cfg[k], f)) bad.push(k + "." + f + " (a link) is still in work-browser-engines.json");
    for (const k of ["chatgpt", "gemini"]) if (!cfg[k] || !cfg[k].match) bad.push(k + " has no match host");
    return [bad.length === 0, bad.join(" | ")];
  }); check("A1: ai-ask opens START_PAGE, reaches the engine by name, pastes with a real Ctrl+V key event (owner design: ai-oneshot pastes, never types; never Input.insertText); the engines file keeps match hosts, no link", ok, detail); }

  return results;
}

const MUTANTS = [
  { name: "m1 openTab does not refuse an engine", patches: [{ file: "vantage.mjs", from: "if (isEngineAddress(url)) throw", to: "if (false) throw" }], expect: [/^V1:/] },
  { name: "m2 signals default off", patches: [{ file: "lib-signals.mjs", from: "if (v === undefined || v === \"\") return { ...ALL };", to: "if (v === undefined || v === \"\") return { rhythm: false, dwell: false, click: false, idle: false };" }], expect: [/^G1:/, /^V3:/] },
  { name: "m4 ai-ask sets the text by insertText instead of Ctrl+V", patches: [{ file: "ai-ask-engine.mjs", from: "await key('v',86,2);", to: "await cmd('Input.insertText',{text:txt});" }], expect: [/^A1:/] },
  { name: "m3 import-index takes a site: query", patches: [{ file: "import-index.mjs", from: "try { checkQuery(j.query); } catch (err) { e.push(String(err.message)); }", to: "" }], expect: [/^I1:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-browse-scripts.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "BROWSE SCRIPTS (B3)", scenarios, MUTANTS, scriptsDir, argv: A }));
}
