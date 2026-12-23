// Usage: node test-web-read.mjs [--help]
// WEB-READ slice 1: lib-web-read.mjs (only the tool's own link list is evidence, the exact query, 6 at a time, 60 a run, 14 days of cache), web-read.mjs (the captures),
// the engine "web" in research-serp-import.mjs and after it (never a place, a rank or a share; only for a query with no held Google page). No real Claude call: a stand-in.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { W, J, mkTmp, rmTmp, checker } from "./lib-test-kit.mjs";

if (process.argv.includes("--help")) { console.log("Usage: node test-web-read.mjs [--help]"); process.exit(0); }
const here = path.dirname(fileURLToPath(import.meta.url));
const results = [], keepResult = checker(results), t0 = Date.now();
const check = (name, ok, detail) => { console.log((ok ? "ok   " : "FAIL ") + Math.round((Date.now() - t0) / 1000) + "s " + name + (ok ? "" : " :: " + String(detail || "").slice(0, 500))); keepResult(name, ok, detail); };
const imp = async (f) => { try { return await import(pathToFileURL(path.join(here, f)).href); } catch (e) { return { importError: String(e).slice(0, 200) }; } };
const R = await imp("lib-web-read.mjs"), WR = await imp("web-read.mjs"), SI = await imp("research-serp-import.mjs"), L = await imp("research-lib.mjs");
const CL = await imp("research-cluster.mjs"), RS = await imp("research.mjs"), MS = await imp("measure-sources.mjs");
const RC = await imp("research-competitors.mjs"), RW = await imp("research-winners.mjs"), RA = await imp("research-assets.mjs"), LP = await imp("lib-pipeline.mjs"), PC = await imp("phrases-check.mjs"), SH = await imp("lib-phrase-sheet.mjs");
const tmp = mkTmp("webread");
const NOW = Date.parse("2026-12-23T10:00:00Z"), DAY = 86400000;
const LIST = [{ title: "Alder Homes", url: "https://alderhomes.example/agents" }, { title: "Town guide", url: "https://guide.example/quillford" }];

// the stand-in for the claude command: the stream the CLI writes, one tool call, the tool's own list, then the model's words
const stream = (query, links, { words = "See https://invented.example for the best one.", input = {}, error = null } = {}) => [
  { type: "system", subtype: "init" },
  { type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "WebSearch", input: { query, mode: "standard", ...input } }] } },
  { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", ...(error ? { is_error: true, content: error } : { content: "Links: ..." }) }] }, ...(links ? { tool_use_result: { query, results: [{ tool_use_id: "s1", content: links }, words] } } : {}) },
  { type: "assistant", message: { content: [{ type: "text", text: words }] } },
  { type: "result", subtype: "success", is_error: false, result: words },
].map((x) => JSON.stringify(x)).join("\n");
const asked = (p) => String(p).split("\n")[0].replace(/^Query: /, "");
const stand = (make = (q) => stream(q, LIST)) => { const calls = []; let live = 0, peak = 0; const run = async (p, o) => { calls.push({ q: asked(p), o }); live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 5)); live--; return { code: 0, stdout: make(asked(p), calls.length), stderr: "" }; }; return { run, calls, peak: () => peak }; };

try {
  check("lib-web-read.mjs exports webRead and webReadAll", !!R.webRead && !!R.webReadAll, R.importError);

  { const s = stand(), cacheDir = path.join(tmp, "c1");
    const r = await R.webRead?.({ query: "realtor in quillford ne", cacheDir, now: NOW, run: s.run });
    check("only the tool's own list is evidence: its links in order, not a site named in the words", r?.status === "ok" && r.links.map((x) => x.n + " " + x.url).join() === "1 " + LIST[0].url + ",2 " + LIST[1].url && !JSON.stringify(r).includes("invented"), JSON.stringify(r));
    const raw = r?.rawFile && fs.existsSync(r.rawFile) ? fs.readFileSync(r.rawFile, "utf8") : "";
    check("kept raw with the date and the exact query, without the model's words", raw.includes('"realtor in quillford ne"') && raw.includes("2026-12-23T10:00:00") && raw.includes(LIST[0].url) && !raw.includes("invented"), raw.slice(0, 200)); }

  { const s = stand((q) => stream(q.replace("realtor", "realtors"), LIST)), cacheDir = path.join(tmp, "c2");
    const r = await R.webRead?.({ query: "realtor in quillford ne", cacheDir, now: NOW, run: s.run });
    check("a changed query is asked twice, then refused, with no links and nothing kept", r?.status === "refused" && s.calls.length === 2 && r.links.length === 0 && r.rawFile === null && /realtors/.test(r.why) && !fs.existsSync(cacheDir), JSON.stringify([r, s.calls.length]));
    const s2 = stand((q, n) => stream(n === 1 ? q + " reviews" : q, LIST));
    const r2 = await R.webRead?.({ query: "plumber quillford", run: s2.run, now: NOW });
    check("the second ask with the exact query counts", r2?.status === "ok" && s2.calls.length === 2, JSON.stringify(r2)); }

  { const s = stand((q) => stream(q, LIST, { input: { allowed_domains: ["yelp.com"] } }));
    const r = await R.webRead?.({ query: "plumber quillford", now: NOW, run: s.run }), r2 = await R.webRead?.({ query: "plumber quillford", allowedDomains: ["yelp.com"], now: NOW, run: s.run });
    check("a domain limit that was not asked for is refused; the asked one is taken", r?.status === "refused" && r2?.status === "ok", JSON.stringify([r?.status, r2?.status])); }

  { const none = stand((q) => stream(q, null)), empty = stand((q) => stream(q, [])), tool = stand((q) => stream(q, null, { error: "domain not accessible" })), dead = async () => ({ code: 1, stdout: "", stderr: "boom" });
    const a = await R.webRead?.({ query: "a b", run: none.run }), b = await R.webRead?.({ query: "a b", run: empty.run }), c = await R.webRead?.({ query: "a b", allowedDomains: ["reddit.com"], run: stand((q) => stream(q, null, { error: "domain not accessible", input: { allowed_domains: ["reddit.com"] } })).run }), d = await R.webRead?.({ query: "a b", run: dead });
    check("no list, an empty list, the tool's error and a dead command are all no-answer with the reason", [a, b, c, d].every((r) => r?.status === "no-answer" && r.why && r.links.length === 0) && /domain not accessible/.test(c?.why), JSON.stringify([a?.why, b?.why, c?.why, d?.why])); }

  { const s = stand(), cacheDir = path.join(tmp, "c3"), ask = (now) => R.webRead({ query: "roofer quillford", cacheDir, now, run: s.run });
    if (R.webRead) { await ask(NOW); const d13 = await ask(NOW + 13 * DAY), n13 = s.calls.length, d15 = await ask(NOW + 15 * DAY);
      check("day 13 comes from the cache, day 15 is asked again", d13.fromCache === true && n13 === 1 && d13.askedAt.startsWith("2026-12-23") && d15.fromCache === false && s.calls.length === 2, JSON.stringify([d13, n13, s.calls.length]));
      const s2 = stand((q) => stream(q, LIST, { input: { allowed_domains: ["yelp.com"] } })), other = await R.webRead({ query: "roofer quillford", allowedDomains: ["yelp.com"], cacheDir, now: NOW, run: s2.run });
      check("the cache is by query and domains", other.status === "ok" && other.fromCache === false && s2.calls.length === 1, JSON.stringify([other, s2.calls.length])); }
    else check("day 13 comes from the cache, day 15 is asked again", false, "no webRead"); }

  { const s = stand(), rows = Array.from({ length: 70 }, (_, i) => ({ query: "q " + i }));
    const out = (await R.webReadAll?.(rows, { run: s.run, now: NOW, max: 500 })) || [];
    check("6 at a time, at most 60 searches a run, one result per row in the order asked", s.peak() === 6 && s.calls.length === 60 && out.length === 70 && out.every((r, i) => r.query === "q " + i) && out[59]?.status === "ok" && out[60]?.status === "no-answer" && /60/.test(out[60]?.why), JSON.stringify([s.peak(), s.calls.length, out.length, out[60]])); }

  // the real command line, with a stand-in for claude
  { const stub = path.join(tmp, "stub.cjs"), rec = path.join(tmp, "rec.json");
    W(stub, 'const fs=require("fs");let q="";process.stdin.on("data",(d)=>q+=d);process.stdin.on("end",()=>{fs.writeFileSync(' + JSON.stringify(rec) + ',JSON.stringify({argv:process.argv.slice(2),cwd:process.cwd(),files:fs.readdirSync("."),key:process.env.ANTHROPIC_API_KEY??null,bing:process.env.BING_WEBMASTER_KEY??null}));process.stdout.write(' + JSON.stringify(stream("roofer quillford", LIST)) + ');});');
    const keep = { ...process.env }; Object.assign(process.env, { PEWP_CLAUDE_CMD: stub, ANTHROPIC_API_KEY: "sk-fake", BING_WEBMASTER_KEY: "fake" });
    let r; try { r = await R.webRead?.({ query: "roofer quillford" }); } finally { for (const k of ["PEWP_CLAUDE_CMD", "ANTHROPIC_API_KEY", "BING_WEBMASTER_KEY"]) if (k in keep) process.env[k] = keep[k]; else delete process.env[k]; }
    const x = fs.existsSync(rec) ? J(rec) : { argv: [] }, after = (f) => x.argv[x.argv.indexOf(f) + 1];
    check("the session: WebSearch only, no Chrome, no MCP, the models.json row, the stream form, an empty folder, no key", r?.status === "ok" && after("--tools") === "WebSearch" && after("--allowedTools") === "WebSearch" && after("--model") === "claude-haiku-5-5" && after("--effort") === "low" && after("--output-format") === "stream-json"
      && ["--verbose", "--no-chrome", "--strict-mcp-config", "--restricted", "--disable-slash-commands"].every((f) => x.argv.includes(f)) && x.key === null && x.bing === null && x.files?.length === 0 && !!x.cwd && !fs.existsSync(x.cwd), JSON.stringify([r, x])); }

  // web-read.mjs: the captures
  const BIZ = { name: "Harbor Lane Realty", domain: "harborlane.example", industry: "real estate", market: { country: "US", language: "en" }, locations: [{ name: "Quillford, NE", serviceArea: [{ city: "Quillford", state: "NE" }] }] };
  const site = (name, biz = BIZ) => { const root = path.join(tmp, name), pewp = path.join(root, "site-checks", biz.domain, ".pewp"); W(path.join(pewp, "business.json"), biz); return { root, pewp, ctx: () => L.context("https://" + biz.domain + "/", { cwd: root }) }; };
  { const f = site("s1"), items = ["realtor in quillford ne", "sell my house quillford ne", "home value estimate"].flatMap((q) => ["google", "bing"].flatMap((engine) => ["mobile", "desktop"].map((device) => ({ query: q, engine, device }))));
    W(path.join(f.pewp, "research", "capture-requests.json"), { items });
    const s = stand(), r = WR.run ? await WR.run(f.ctx(), { run: s.run, now: NOW, max: 2 }) : null, dir = path.join(f.pewp, "captures", "web");
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [], c = files.length ? J(path.join(dir, files.find((x) => x.startsWith("realtor")) || files[0])) : {};
    check("web-read: one ask per distinct query, the plan's order, the cut at max is said", s.calls.map((x) => x.q).join("|") === "realtor in quillford ne|sell my house quillford ne" && r?.leftOut === 1 && files.length === 2 && files.every((x) => x.endsWith(".web.json")), JSON.stringify([s.calls.map((x) => x.q), r, files]));
    check("web-read: the capture the importer reads", c.engine === "web" && c.browser === "Claude web search tool" && c.device === "desktop" && c.deviceSource === "not a device: a search by Claude" && c.language === "en" && c.location?.requested === "Quillford, NE" && c.location?.basis === "words of the search" && c.organic?.[0]?.url === LIST[0].url && String(c.capturedAt).startsWith("2026-12-23") && SI.validateCapture(c).ok, JSON.stringify([c, SI.validateCapture(c)])); }
  { const f = site("s2"); W(path.join(f.pewp, "research", "capture-requests.json"), { items: [{ query: "roofer quillford ne" }] });
    const stub = path.join(tmp, "dead.cjs"); W(stub, "process.stderr.write('boom');process.exit(1);");
    const x = spawnSync(process.execPath, [path.join(here, "web-read.mjs"), "https://harborlane.example/", "--cwd", f.root], { encoding: "utf8", timeout: 60000, env: { ...process.env, PEWP_CLAUDE_CMD: stub } });
    const g = site("s3"), y = spawnSync(process.execPath, [path.join(here, "web-read.mjs"), "https://harborlane.example/", "--cwd", g.root], { encoding: "utf8", timeout: 60000 });
    check("web-read: a dead command and a missing request list are exit 0 with the reason", x.status === 0 && /not answered/.test(x.stdout) && /list: research\/capture-requests\.json/.test(x.stdout) && /boom/.test(x.stdout) && y.status === 0 && /capture-requests\.json/.test(y.stdout), x.status + " " + x.stdout + x.stderr + " / " + y.status + " " + y.stdout + y.stderr); }

  // the importer and after it
  const Q = "realtor in quillford ne";
  const webCap = (organic, q = Q) => ({ query: q, engine: "web", capturedAt: new Date(Date.now() - DAY).toISOString(), browser: "Claude web search tool", device: "desktop", deviceSource: "not a device: a search by Claude", language: "en", location: { requested: "Quillford, NE", basis: "words of the search" }, organic });
  const googleCap = (days) => ({ query: Q, engine: "google", capturedAt: new Date(Date.now() - days * DAY).toISOString(), browser: "Edge", device: "desktop", language: "en", location: { requested: "Quillford, NE", footer: "Quillford, NE" }, organic: [{ position: 1, url: "https://other.example/", title: "Other" }] });
  const OURS = [{ url: "https://harborlane.example/", title: "Harbor Lane Realty Quillford NE" }, ...LIST.map((x) => ({ ...x }))];
  const imported = async (name, caps, biz) => { const f = site(name, biz); caps.forEach((c, i) => W(path.join(f.pewp, "captures", c.engine === "web" ? "web" : "serp", i + (c.engine === "web" ? ".web" : "") + ".json"), c)); const ctx = f.ctx(); const doc = await SI.run(ctx); return { ctx, doc, f }; };
  const shape = (d) => JSON.stringify({ c: d.captures.map((c) => [c.engine, c.query, c.ourPosition?.value]), d: d.forDemand || [], a: d.setAsideNotLocalized || [], n: d.counts, r: d.rejected, notes: d.notes || [] });
  { const without = await imported("g59a", [googleCap(59)]), withWeb = await imported("g59b", [googleCap(59), webCap(OURS)]);
    check("a Google page of 59 days: the output is the same as without the web page", shape(without.doc) === shape(withWeb.doc), shape(without.doc) + " / " + shape(withWeb.doc));
    const old = await imported("g61", [googleCap(61), webCap(OURS)]);
    check("a Google page of 61 days: the web page counts, as demand, never as a captured rank", old.doc.counts.web === 1 && old.doc.forDemand?.some((c) => c.engine === "web") && old.doc.captures.every((c) => c.engine !== "web"), shape(old.doc)); }
  { const a = await imported("w1", [webCap(OURS)]), w = a.doc.forDemand?.[0];
    check("the importer takes engine web: no place setting, no position of ours, not one of the captured results pages", !!w && w.locationLabel === "web search: no place setting" && w.location.localized === false && !("ourPosition" in w) && w.deviceSource === "not a device: a search by Claude" && a.doc.captures.length === 0 && a.doc.counts.captures === 0 && a.doc.rejected.length === 0, shape(a.doc));
    const d = L.demandCaptures(a.doc, a.ctx.business)[0];
    check("after the importer a web row holds no position and never the client's own site", !!d && d.organic.length === 2 && d.organic.every((o) => o.position === null) && !JSON.stringify(d.organic).includes("harborlane"), JSON.stringify(d?.organic));
    // to the sheet: clusters, targets, the plain-words report
    const plan = async (x) => { const cl = await CL.run(x.ctx, {}); const built = RS.buildTargets(x.ctx, { clusters: cl.clusters, captures: L.demandCaptures(x.doc, x.ctx.business), portals: cl.portals || [], wikiDoc: null, forumsDoc: null, gscDoc: null, pages: [] });
      const why = Object.fromEntries(built.map((c) => [c.id, c._why])); const md = RS.reportMd(x.ctx, { serp: x.doc }, { clusters: built.map(({ _why, ...c }) => c) }, [], { items: [], autocompleteRequests: [] }, why); return { built, md }; };
    const p = await plan(a), b = await imported("w2", [webCap(OURS.slice(1))]), q = await plan(b);
    const clean = (x) => JSON.stringify(x.built.map(({ _why, ...c }) => [c.primaryQuery, c.competitorsTop3, c.difficulty, c.serpFeatures.source, c.winningFormat])) + x.md;
    check("the web page still serves: its sites are the ones to study", p.built[0]?.competitorsTop3.map((c) => c.domain).join() === "alderhomes.example,guide.example" && p.built[0].difficulty === null && /web search, \d{4}-\d{2}-\d{2}/.test(p.md), clean(p));
    check("the client being in the web list changes nothing on any sheet", clean(p) === clean(q), clean(p) + "\n---\n" + clean(q));
    const lines = p.md.split("\n").filter((l) => /web search|alderhomes|guide\.example/.test(l)).join("\n") + JSON.stringify(p.built[0].serpFeatures);
    check("no position, place or Google sentence comes out of a web row", lines.length > 0 && !/Google|position|\bplace \d|\brank|Top 3/i.test(lines) && !/BLOCKED: no captured/.test(p.md), lines); }
  { const rows = MS.rankingRowsFromCaptures([webCap(OURS.map((o, i) => ({ ...o, position: i + 1 })))], { domain: "harborlane.example" });
    check("measure makes no rank row from a web capture", rows.rows.length === 0 && rows.rejected.length === 0, JSON.stringify(rows)); }
  { const s = SI.validateCapture({ ...webCap(OURS), engine: "yahoo" });
    check("another engine name is still refused", !s.ok && /not google\|bing/.test(s.problems.join()), JSON.stringify(s)); }
  { const M = J(path.join(here, "..", "pipeline.json")), s = M.steps.find((x) => x.id === "web-read"), res = M.steps.find((x) => x.id === "research");
    check("pipeline: web-read after research-plan, before research, needs no person, research starts after it ends in any state", !!s && s.needsPerson === false && s.needsAi === false && s.dependsOn.join() === "research-plan" && res.after?.includes("web-read") && M.steps.indexOf(s) < M.steps.indexOf(res) && s.script === "scripts/web-read.mjs", JSON.stringify(s)); }

  // ---- review fixes (slice1-fix.md)
  const M = J(path.join(here, "..", "pipeline.json")), step = (id) => M.steps.find((s) => s.id === id);
  const vars = (f) => ({ pewp: f.pewp.split(path.sep).join("/") });
  const age = (file, days) => { const t = new Date(Date.now() - days * DAY); fs.utimesSync(file, t, t); };
  const put = (f, rel, o, days) => { const file = path.join(f.pewp, rel); W(file, o); age(file, days); return file; };
  const adopt = (f, id) => { const a = LP.adoptStep(step(id), { vars: vars(f) }); return a.ok ? "ADOPTED" : a.rule; };
  const requests = { items: [{ query: "realtor in quillford ne", engine: "google", device: "desktop" }] };

  // 1. own folder
  { const f = site("f1"); put(f, "business.json", BIZ, 50); put(f, "research/capture-requests.json", requests, 50); put(f, "captures/serp/a.google.json", googleCap(40), 40);
    const current = () => { const s = step("capture-collect"), e = LP.evidenceState(s, vars(f), { since: 0 }); return e.state === "done" ? LP.notCurrent(s, e.files)?.rule ?? "CURRENT" : JSON.stringify(e.problems); };
    const before = current(); await WR.run(f.ctx(), { run: stand().run });
    check("a web file does not make an old Google capture look fresh", before !== "CURRENT" && current() === before, before + " / " + current()); }
  { const f = site("f2"); put(f, "business.json", BIZ, 50); put(f, "research/capture-requests.json", requests, 50); await WR.run(f.ctx(), { run: stand().run });
    check("web files alone are never collect-serp done", adopt(f, "collect-serp") !== "ADOPTED", adopt(f, "collect-serp")); }
  { const sheetOf = (f, rows) => { fs.writeFileSync(path.join(f.pewp, "phrases.tsv"), rows.map(([engine, phrase]) => [engine, "query", "t", "", "Quillford, NE", phrase, "x=answers.name"].join("\t")).join("\n") + "\n"); SH.markOk(f.pewp); };
    const missing = async (name, web) => { const f = site(name); put(f, "business.json", BIZ, 1); sheetOf(f, [["google", "sell my house quillford ne"]]); put(f, "research/capture-requests.json", { items: [{ query: "sell my house quillford ne" }] }, 1); if (web) await WR.run(f.ctx(), { run: stand().run }); const r = await PC.checkPhrases(null, { pewp: f.pewp, bingRun: async () => ({ keywords: [] }) }); return r.missingKinds.join(); };
    const a = await missing("pc1", false), b = await missing("pc2", true);
    check("a web search is no captured results page for the phrase check", a === b && a.includes("sell"), a + " / " + b);

    // 7. an empty request list: the approved sheet's searches, most wanted first
    const seven = async (name, req, ok = true) => { const f = site(name, { ...BIZ, industry: "real-estate-agent", notOffer: "rentals" }); sheetOf(f, [["google", "rentals quillford ne"], ["google", "home value quillford ne"], ["claude", "sell my house quillford ne"], ["google", "sell my house quillford ne"], ["google", "realtor near me"]]); if (!ok) fs.rmSync(path.join(f.pewp, "sheet-ok.json")); put(f, "research/capture-requests.json", req, 1); const s = stand(), r = await WR.run(f.ctx(), { run: s.run }); return { asked: s.calls.map((x) => x.q), r, f }; };
    const e = await seven("sh1", { items: [], autocompleteRequests: [{ seed: "x" }] }), full = await seven("sh2", requests), no = await seven("sh3", { items: [] }, false);
    check("an empty request list: the approved sheet's searches, each once, most wanted first, none the client does not sell", e.asked.join("|") === "realtor near me|home value quillford ne|sell my house quillford ne" && /sheet/.test(e.r.list), JSON.stringify([e.asked, e.r.list]));
    check("a full request list is used as before and is named", full.asked.join() === "realtor in quillford ne" && /capture-requests/.test(full.r.list), JSON.stringify([full.asked, full.r.list]));
    check("a sheet with no ok mark is not read, and the reason is kept", no.asked.length === 0 && /sheet not ok/.test(no.r.why), JSON.stringify([no.asked, no.r])); }
  { const res = step("research"); check("research is stale on a new web file, which is none of its inputs", !!res.staleOn?.includes("{pewp}/captures/web/") && !res.inputs.includes("{pewp}/captures/web/"), JSON.stringify([res.staleOn, res.inputs])); }
  { const f = site("dir1"); put(f, "captures/web/a.web.json", webCap(OURS), 1); const serp = path.join(f.pewp, "captures", "other"); W(path.join(serp, "g.json"), googleCap(59));
    const doc = await SI.run(f.ctx(), { dir: serp }); check("with a capture folder of its own the importer still reads captures/web", doc.captures.length === 1 && doc.captures[0].engine === "google" && !doc.counts.web, shape(doc));
    W(path.join(serp, "g.json"), googleCap(61)); const d2 = await SI.run(f.ctx(), { dir: serp }); check("with a capture folder of its own the web row is taken", d2.counts.web === 1, shape(d2)); }

  // 2. directories are no rivals in a web list
  const DIRS = ["https://www.angi.com/calculator", "https://www.houzz.co.uk/calculator", "https://www.google.com/maps/calculator", "https://bbb.org/calculator", "https://www.yelp.com/calculator", "https://realrival.example/calculator",
    "https://match.angi.com/x", "https://library.superpages.com/x", "https://www.thumbtack.com/x", "https://www.thisoldhouse.com/x", "https://www.homeadvisor.com/x", "https://www.houzz.com/x", "https://business.google.com/x"].map((url) => ({ url, title: "Cost calculator " + url }));
  const planned = async (x) => { const cl = await CL.run(x.ctx, {}); const caps = L.demandCaptures(x.doc, x.ctx.business); const built = RS.buildTargets(x.ctx, { clusters: cl.clusters, captures: caps, portals: cl.portals || [], wikiDoc: null, forumsDoc: null, gscDoc: null, pages: [] });
    const why = Object.fromEntries(built.map((c) => [c.id, c._why])); return { cl, built, md: RS.reportMd(x.ctx, { serp: x.doc, clusters: cl }, { clusters: built.map(({ _why, ...c }) => c) }, [], { items: [], autocompleteRequests: [] }, why) }; };
  { const a = await imported("dirs", [webCap(DIRS)]), p = await planned(a);
    check("no directory or search engine of a web list is a rival", p.built[0]?.competitorsTop3.map((c) => c.domain).join() === "realrival.example" && RC.pickCompetitors(a.ctx).join() === "realrival.example", JSON.stringify([p.built[0]?.competitorsTop3.map((c) => c.domain), RC.pickCompetitors(a.ctx)])); }

  // 3. over 60 days
  { const old = (days) => ({ ...googleCap(days), organic: [{ position: 1, url: "https://oldgoogle.example/", title: "Old" }, { position: 2, url: "https://harborlane.example/", title: "us" }] });
    const a = await imported("old61", [old(61), webCap(OURS)]), p = await planned(a), head = p.cl.clusters.find((c) => c.head === Q)?.captureOfHead;
    check("61 days beside a web row: no position, no rival and no cluster head from the old page", a.doc.captures.length === 0 && a.doc.counts.captures === 0 && a.doc.setAsideOld?.length === 1 && head?.engine === "web" && !JSON.stringify([a.doc.captures, a.doc.forDemand]).includes("oldgoogle") && !RC.pickCompetitors(a.ctx).includes("oldgoogle.example") && !JSON.stringify(p.built).includes("oldgoogle"), JSON.stringify([a.doc.counts, head, RC.pickCompetitors(a.ctx)]));
    const b = await imported("old200", [old(200), webCap(OURS)].map((c) => (c.engine === "web" ? { ...c, capturedAt: new Date(Date.now() - 61 * DAY).toISOString() } : c)));
    check("a web search over 60 days does not count, and the old Google page stays as it was", !b.doc.counts.web && !b.doc.setAsideOld && b.doc.captures.length === 1 && !(b.doc.forDemand || []).length, shape(b.doc)); }

  // 4. nothing answered is not done
  { const f = site("none"); put(f, "research/capture-requests.json", requests, 1); const dead = async () => ({ code: 1, stdout: "", stderr: "not logged in" });
    await WR.run(f.ctx(), { run: dead }); const d = J(path.join(f.pewp, "research", "web-read.json"));
    check("0 answered is recorded blocked with the reason, and the step runs again", d.status === "blocked" && /not logged in/.test(d.blocked) && adopt(f, "web-read") !== "ADOPTED", JSON.stringify([d.status, d.blocked, adopt(f, "web-read")]));
    await WR.run(f.ctx(), { run: stand().run }); check("an answered run is done", adopt(f, "web-read") === "ADOPTED", adopt(f, "web-read")); }

  // 5. words
  { const a = await imported("words", [webCap(DIRS)]), p = await planned(a), day = webCap(DIRS).capturedAt.slice(0, 10);
    W(path.join(a.f.pewp, "research", "competitors.json"), { step: "competitors", status: "ok", sites: [{ domain: "realrival.example", page: { fetchedAt: new Date().toISOString(), title: "Cost calculator", h1: "Cost", h2: [], h3: [], li: [], words: 900, mainWords: 800, schemaTypes: [], faqQuestions: [] } }] });
    const words = async (o) => { const r = await RW.run(a.ctx, o); return r.clusters.flatMap((c) => [c.basis, c.wordRange?.source]).filter(Boolean); };
    const w = await words({}), ideas = (await RA.run(a.ctx)).ideas, texts = [...w, ...ideas.flatMap((i) => [i.title, i.why, ...i.evidence.map((x) => x.ref)])];
    check("winners and assets call a web row pages found by web search, with the date, never a rank word", w.length >= 1 && ideas.some((i) => i.type === "tool") && texts.some((t) => t.includes("found by web search, " + day)) && w.some((t) => t.includes("found by web search, " + day)) && ideas.filter((i) => i.type === "tool").every((i) => i.why.includes("found by web search, " + day) && i.evidence.every((x) => x.ref.includes("found by web search, " + day))) && !texts.some((t) => /top[- ]ranking|top pages|winning|winners|#|\brank|Google/i.test(t)), JSON.stringify(texts));
    check("a web head is not counted as a captured results page", /\b0 have a captured results page/.test(p.md), p.md.split("\n").find((l) => /captured results page/.test(l))); }

  // 6. the rivals step's start: the real sixth site, never five directories (HEAD 5:38 AM)
  { const RV = await imp("rivals.mjs"), organic = ["www.angi.com", "houzz.co.uk", "business.google.com", "match.angi.com", "bbb.org", "realrival.example", "yelp.com", "second.example"].map((d, i) => ({ position: i + 1, url: "https://" + d + "/x", domain: d, title: d }));
    const got = RV.webResults?.({ captures: [], forDemand: [{ engine: "web", query: "chimney sweep quillford ne", organic }] }, { domain: "client.example" }) || [];
    check("rivals starts from the businesses a web search shows, not from its directories", got.map((x) => x.domain).join() === "realrival.example,second.example", JSON.stringify(got));
    const g = RV.webResults?.({ captures: [{ engine: "google", query: "q", organic: organic.slice(0, 2) }], forDemand: [] }, { domain: "client.example" }) || [];
    check("a held results page gives what it gave before", g.length === 2, JSON.stringify(g)); }
} catch (e) { check("the test ran to its end", false, String(e.stack || e).slice(0, 800)); }
finally { rmTmp(tmp); }
const bad = results.filter((r) => !r.ok);
console.log((results.length - bad.length) + "/" + results.length + " passed");
process.exit(bad.length ? 1 : 0);
