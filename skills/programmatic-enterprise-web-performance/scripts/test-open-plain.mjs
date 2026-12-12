// Usage: node test-open-plain.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Test of the plain opener (AB-12): a script that drives the WORK BROWSER opens its tab plainly (work-browser.mjs: "no geolocation override"): Target.createTarget, Target.attachToTarget, Page.enable, Network.enable,
// Page.navigate and the wait for the load. No permission is granted and no location is set, so a reading is the work browser's own. vantage.mjs openPage keeps its old calls for the vantage tool's own
// captures (Sacramento location). NO browser and no network: a fake cdp records every method it is sent and answers what the opener needs. Watched-fail mutants: see lib-test-kit.mjs.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href);
const PLAIN = ["Target.createTarget", "Target.attachToTarget", "Page.enable", "Network.enable", "Page.navigate"];

// the fake: records { method, params, sessionId }; answers a target, a session, and fires Page.loadEventFired for that session after Page.navigate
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
const names = (c) => c.calls.map((x) => x.method);
const T = async (fn) => { try { return await fn(); } catch (e) { return [false, "threw: " + (e && e.message)]; } };

// O5's allowances (HEAD 18:34), each one line: lib-browse-guard.mjs's NAV_VERB pattern (it names openPage, never imports or calls it), and one openPage of vantage.IP_LOOKUP,
// the address read from vantage.mjs's own export (station-check.mjs reads the exit's IP class there), through a name bound to './vantage.mjs' in the same file. Every other openPage line is returned as file:line.
const OPEN_IP = /^\s*const \w+ = await (\w+)\.openPage\(\w+, \1\.IP_LOOKUP, \[new URL\(\1\.IP_LOOKUP\)\.origin\]\);\s*$/;
function openPageLeft(f, t, ipLookup) {
  const left = [];
  t.split("\n").forEach((l, i) => {
    if (!/\bopenPage\b/.test(l)) return;
    if (f === "lib-browse-guard.mjs" && /^export const NAV_VERB = /.test(l)) return;
    const m = OPEN_IP.exec(l);
    if (m && typeof ipLookup === "string" && ipLookup && new RegExp("\\b" + m[1] + " = [^\\n]*\\bimport\\('\\./vantage\\.mjs'\\)").test(t)) return;
    left.push(f + ":" + (i + 1));
  });
  return left;
}

async function scenarios(dir) {
  const results = [], check = checker(results);
  const v = await T(() => imp(dir, "vantage.mjs")).then((x) => (Array.isArray(x) ? {} : x));
  const nap = async () => {};   // openPlain takes its settle wait from the caller: the test does not wait the real 2 seconds

  { const [ok, detail] = await T(async () => {
    const c = fakeCdp(), r = await v.openPlain(c, "https://x.test/", { sleep: nap }), bad = [];
    if (names(c).join() !== PLAIN.join()) bad.push("methods " + names(c).join());
    if (names(c).some((m) => /^(Emulation\.|Browser\.)/.test(m))) bad.push("an Emulation or Browser call was sent");
    const p = (m) => c.calls.find((x) => x.method === m) || {};
    if (JSON.stringify(p("Target.createTarget").params) !== '{"url":"about:blank"}' || JSON.stringify(p("Target.attachToTarget").params) !== '{"targetId":"T1","flatten":true}' || p("Page.enable").sessionId !== "S1" || p("Page.navigate").sessionId !== "S1" || p("Page.navigate").params.url !== "https://x.test/") bad.push("params " + JSON.stringify(c.calls));
    if (r.sessionId !== "S1" || r.targetId !== "T1" || r.loaded !== true) bad.push("returned " + JSON.stringify(r));
    if (c.listeners.size !== 1) bad.push("expected only the status-tracker listener left after load, got " + c.listeners.size);
    if (typeof r.detach !== "function") bad.push("no detach"); else { r.detach(); if (c.listeners.size !== 0) bad.push("detach did not remove the status listener"); }
    return [bad.length === 0, bad.join(" | ")];
  }); check("O1: openPlain sends exactly Target.createTarget, Target.attachToTarget, Page.enable, Page.navigate in that order, no Emulation. and no Browser.grantPermissions, and returns { sessionId, targetId, loaded: true }", ok, detail); }

  { const [ok, detail] = await T(async () => {
    const c = fakeCdp(), r = await v.openPage(c, "https://x.test/", ["https://extra.test"]), bad = [];   // takes the real 2 seconds of its settle: openPage keeps grant + location and now reads HTTP status (Network.enable) too
    const want = ["Browser.grantPermissions", "Target.createTarget", "Target.attachToTarget", "Page.enable", "Network.enable", "Emulation.setGeolocationOverride", "Page.navigate"];
    if (names(c).join() !== want.join()) bad.push("methods " + names(c).join());
    const g = c.calls.find((x) => x.method === "Browser.grantPermissions"), e = c.calls.find((x) => x.method === "Emulation.setGeolocationOverride");
    if (!g || JSON.stringify(g.params) !== JSON.stringify({ origins: [...v.ORIGINS, "https://extra.test"], permissions: ["geolocation"] })) bad.push("grant " + JSON.stringify(g));
    if (!e || e.sessionId !== "S1" || JSON.stringify(e.params) !== JSON.stringify({ latitude: v.GEO.lat, longitude: v.GEO.lon, accuracy: v.GEO.accuracy })) bad.push("location " + JSON.stringify(e));
    if (r.sessionId !== "S1" || r.targetId !== "T1" || r.loaded !== true) bad.push("returned " + JSON.stringify(r));
    return [bad.length === 0, bad.join(" | ")];
  }); check("O2: openPage on the same fake still sends Browser.grantPermissions first and the Sacramento Emulation.setGeolocationOverride before Page.navigate (its old calls, in its old order)", ok, detail); }

  { const [ok, detail] = await T(async () => {
    const bad = [], ra = fs.readFileSync(path.join(dir, "read-bing.mjs"), "utf8");
    for (const [name, text] of [["read-bing.mjs", ra]]) {
      if (/\bopenPage\b/.test(text)) bad.push(name + " mentions openPage");
      if (/grantPermissions|setGeolocationOverride/.test(text)) bad.push(name + " grants a permission or sets a location");
      if (!/\bopenPlain\b/.test(text)) bad.push(name + " does not use openPlain");
    }
    if (/Emulation\./.test(ra)) bad.push("read-bing.mjs has Emulation.");
    return [bad.length === 0, bad.join(" | ")];
  }); check("O3: the text of read-bing.mjs holds no openPage, no grantPermissions, no location override, uses openPlain, and no Emulation call of any kind (ai-ask-engine.mjs's no-grant/no-override is covered by O5's blanket scan)", ok, detail); }

  { const [ok, detail] = await T(async () => {
    const mod = await imp(dir, "read-bing.mjs"), c = fakeCdp(), bad = [];
    if (typeof mod.drv.openPlain !== "function" || mod.drv.openPage !== undefined) bad.push("the driver's opener is not openPlain: " + Object.keys(mod.drv).join());
    else await mod.drv.openPlain(c, "https://x.test/", { sleep: nap });
    if (names(c).join() !== PLAIN.join() || names(c).some((m) => /^(Emulation\.|Browser\.)/.test(m))) bad.push("methods " + names(c).join());
    return [bad.length === 0, bad.join(" | ")];
  }); check("O4: read-bing.mjs's real driver object opens with openPlain: on the fake, no Emulation and no grant", ok, detail); }
  // O5: the work browser's rule as a check: over every script that is not a test, the location override and the permission grant stand in vantage.mjs ONLY, and nothing else uses openPage
  { const [ok, detail] = await T(async () => {
    const bad = [], files = fs.readdirSync(dir).filter((f) => /\.mjs$/.test(f) && !/^(test-|mutants-)/.test(f)), text = (f) => fs.readFileSync(path.join(dir, f), "utf8");
    if (!files.includes("vantage.mjs") || !/Emulation\.setGeolocationOverride/.test(text("vantage.mjs")) || !/Browser\.grantPermissions/.test(text("vantage.mjs"))) bad.push("vantage.mjs lost its own override or grant");
    for (const f of files.filter((x) => x !== "vantage.mjs")) {
      const t = text(f);
      if (/Emulation\.setGeolocationOverride/.test(t)) bad.push(f + " sets a location override");
      if (/Browser\.grantPermissions/.test(t)) bad.push(f + " grants a permission");
      for (const at of openPageLeft(f, t, v.IP_LOOKUP)) bad.push(at + " imports or calls openPage");
    }
    // HEAD 18:34: a second host is refused. Fakes: openPage of another host, of the lookup address copied as a string, or through a module that is not vantage.mjs, each stays flagged
    const IPL = String(v.IP_LOOKUP || ""), V = "const vantage = await import('./vantage.mjs');\n";
    if (!/^https:\/\/[^/]+\//.test(IPL)) bad.push("vantage.mjs exports no IP_LOOKUP address");
    for (const [label, src] of [["another host", V + "      const ip = await vantage.openPage(cdp, 'https://other-host.test/json', [new URL('https://other-host.test/json').origin]);"],
      ["the lookup address copied as a string", V + "      const ip = await vantage.openPage(cdp, '" + IPL + "', [new URL('" + IPL + "').origin]);"],
      ["IP_LOOKUP of a module that is not vantage.mjs", "const vantage = await import('./other.mjs');\n      const ip = await vantage.openPage(cdp, vantage.IP_LOOKUP, [new URL(vantage.IP_LOOKUP).origin]);"]])
      if (openPageLeft("fake.mjs", src, IPL).length !== 1) bad.push("a fake source that opens " + label + " is not refused");
    return [bad.length === 0, bad.join(" | ") + " (" + files.length + " scripts looked at)"];
  }); check("O5: over every script of scripts/ that is not a test: Emulation.setGeolocationOverride and Browser.grantPermissions stand in vantage.mjs only, and no other file imports or calls openPage except the guard's NAV_VERB line and one openPage of vantage.IP_LOOKUP (imported from vantage.mjs); a fake opening any other host is refused", ok, detail); }

  // O6: the engine key "focus": "emulated" (default) | "front"; any other value is exit 2 before any page is loaded, the key named
  { const [ok, detail] = await T(async () => {
    const ace = await imp(dir, "lib-ask-pace.mjs"), bad = [];
    if (ace.focusOf("chatgpt", {}) !== "emulated" || ace.focusOf("chatgpt", { focus: "emulated" }) !== "emulated" || ace.focusOf("chatgpt", { focus: "front" }) !== "front" || ace.focusOf("chatgpt", undefined) !== "emulated") bad.push("the good values");
    for (const v of ["back", "", "Front", 1, null, true, ["front"]]) { try { ace.focusOf("chatgpt", { focus: v }); bad.push("focus " + JSON.stringify(v) + " is accepted"); } catch (e) { if (!/chatgpt/.test(e.message) || !/focus/.test(e.message)) bad.push("the refusal of " + JSON.stringify(v) + " does not name the engine and the key: " + e.message); } }
    // ask-assistants.mjs is gone (replaced by ai-ask-engine.mjs, which has no focus key): focusOf (lib-ask-pace.mjs, imported by read-bing.mjs) is the one gate
    return [bad.length === 0, bad.join(" | ")];
  }); check("O6: the engine key focus is \"emulated\" (absent means emulated) or \"front\"; any other value is refused naming the engine and the key (lib-ask-pace.mjs focusOf, imported by read-bing.mjs)", ok, detail); }

  // O7: the rule in words, where the next reader looks
  { const [ok, detail] = await T(async () => {
    const bad = [], rd = (f) => fs.readFileSync(path.join(dir, f), "utf8");
    if (!rd("work-browser.mjs").includes("no location override and no permission grant, ever")) bad.push("work-browser.mjs");
    for (const f of ["read-bing.mjs", "ai-ask-engine.mjs"]) if (!rd(f).includes("no location override and no permission grant")) bad.push(f);
    return [bad.length === 0, "the words are missing in " + bad.join(", ")];
  }); check("O7: work-browser.mjs says \"no location override and no permission grant, ever\" and the what-is-NOT-done sentences of read-bing.mjs and ai-ask-engine.mjs say it too", ok, detail); }
  // O8: the shipped engines file holds the perplexity page description measured on the real page (2026-11-23)
  { const [ok, detail] = await T(async () => {
    const real = JSON.parse(fs.readFileSync(path.join(dir, "work-browser-engines.json"), "utf8"));
    const EXPECTED = JSON.parse('{"mode":"incognito","signedIn":true,"freshContext":false,"composer":"[contenteditable=\\"true\\"]","send":"button[aria-label=\\"Submit\\"]","reply":"div.prose","modeProof":"button[aria-label=\\"Exit incognito\\"]","modeSteps":["button[aria-label^=\\"Use incognito\\"]"],"capSeconds":180,"quietSeconds":8,"humanCheck":"ring"}');
    return [JSON.stringify(real.perplexity) === JSON.stringify(EXPECTED), "the perplexity object differs: " + JSON.stringify(real.perplexity)];
  }); check("O8: the shipped work-browser-engines.json holds the perplexity page description measured on the real page 2026-11-23", ok, detail); }
  return results;
}

const VA = "vantage.mjs", RB = "read-bing.mjs";
const MUTANTS = [
  { name: "openPlain sets the location", patches: [{ file: VA, from: 'if (!plain) await cdp.send("Emulation.setGeolocationOverride"', to: 'if (true) await cdp.send("Emulation.setGeolocationOverride"' }], expect: [/^O1:/, /^O4:/] },
  { name: "openPlain grants the permission", patches: [{ file: VA, from: 'if (!plain) await cdp.send("Browser.grantPermissions"', to: 'if (true) await cdp.send("Browser.grantPermissions"' }], expect: [/^O1:/, /^O4:/] },
  { name: "read-bing opens with openPage again", patches: [{ file: RB, from: "import { connect, openPlain, evalIn,", to: "import { connect, openPage, openPlain, evalIn," }, { file: RB, from: "connect, openPlain, evalIn, closePage, reach: reachBing,", to: "connect, openPlain: openPage, evalIn, closePage, reach: reachBing," }], expect: [/^O3:/, /^O4:/] },
  { name: "a second script gains a location override", patches: [{ file: "lib-ask-pace.mjs", from: "export const pause = (seconds, why)", to: 'const LOC = "Emulation.setGeolocationOverride"; export const pause = (seconds, why)' }], expect: [/^O5:/] },
  { name: "the guard file imports openPage", patches: [{ file: "lib-browse-guard.mjs", from: "export const SCAN_DIRS", to: "const OP = openPage; export const SCAN_DIRS" }], expect: [/^O5:/] },
  { name: "a bad focus value is accepted", patches: [{ file: "lib-ask-pace.mjs", from: "if (!FOCUS_MODES.has(v)) throw new Error(", to: "if (false) throw new Error(" }], expect: [/^O6:/] },
  { name: "openPage no longer sets the location", patches: [{ file: VA, from: 'if (!plain) await cdp.send("Emulation.setGeolocationOverride"', to: 'if (false) await cdp.send("Emulation.setGeolocationOverride"' }], expect: [/^O2:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-open-plain.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "OPEN PLAIN", scenarios, MUTANTS, scriptsDir, argv: A }));
}
